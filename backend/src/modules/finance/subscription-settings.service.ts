import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ErrorCode,
  type PlayerSubscriptionState,
  type SetPlayerSubscriptionRequest,
  type SetPlayerSubscriptionResponse,
  type SetUnifiedSubscriptionRequest,
  type SubscriptionPlanChoice,
  type SubscriptionSettings,
  type TenantContext,
} from '@academy/shared';
import type { TenantTransactionClient } from '@academy/database';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { money } from '../../common/money';
import { todayIn } from '../attendance/attendance-window';
import {
  academyToday,
  applyEarlierPayments,
  groupByPlayer,
  lockRenewal,
  netFee,
  nextPeriodStart,
  nextTerms,
  RENEWAL_INCLUDE,
  RENEWAL_SELECT,
  renewSubscriptions,
  SUBSCRIPTION_ORDER,
  takeAdvance,
  type RenewableSubscription,
} from './subscription-renewal';

const day = (date: Date) => date.toISOString().slice(0, 10);

/** A player's subscriptions in one line, for the finance page and quick attendance. */
export function describeSubscriptions(rowsByStart: RenewableSubscription[]) {
  const latest = rowsByStart.at(-1);
  const unpaid = rowsByStart.filter((s) => money(s.outstandingBalance) > 0);
  const nextStart = nextPeriodStart(rowsByStart);
  const next = nextStart && latest ? nextTerms(latest) : null;
  return {
    latest,
    // What he goes on with: a saved change counts before it starts.
    isUnified: Boolean(next ? next.plan?.isDefault : latest?.plan?.isDefault),
    exemptFrom: latest?.status === 'EXEMPT' ? day(latest.startDate) : null,
    feeAmount: latest ? netFee(latest) : null,
    outstanding: money(unpaid.reduce((n, s) => n + money(s.outstandingBalance), 0)),
    partlyPaid: money(unpaid.reduce((n, s) => n + money(s.paidAmount), 0)),
    unpaidCount: unpaid.length,
    unpaidSince: unpaid[0] ? day(unpaid[0].startDate) : null,
    next: next ? { date: day(nextStart!), feeAmount: netFee(next) } : null,
  };
}

/**
 * The academy's subscriptions (owner decisions 2026-12-30): one unified monthly fee for every player, changed at any
 * time from each player's next month, and a different subscription for a player who needs one (private training).
 * For the owner and the admins; never platform staff.
 */
@Injectable()
export class SubscriptionSettingsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async getSettings(tenantContext: TenantContext): Promise<SubscriptionSettings> {
    return this.inTenant(tenantContext, async (tx) => {
      await renewSubscriptions(tx, tenantContext.tenantId);
      return this.readSettings(tx, tenantContext.tenantId);
    });
  }

  /**
   * Sets the unified fee. The first time, players without a subscription get it (from the first session each attended)
   * and those who already pay that amount monthly join it; anyone on another amount keeps his own. Changing it later
   * starts with each player's next month. On the day it was first set, changing it is a correction: the unpaid months
   * it has just been given to follow it, so a mistyped amount does not stay on the whole academy.
   */
  async setUnifiedFee(
    tenantContext: TenantContext,
    dto: SetUnifiedSubscriptionRequest,
  ): Promise<SubscriptionSettings> {
    this.refusePlatformStaff(tenantContext);
    const { tenantId } = tenantContext;
    const fee = money(dto.feeAmount);
    return this.inTenant(tenantContext, async (tx) => {
      await lockRenewal(tx, tenantId);
      // The months already due are owed at the fee of their time.
      await renewSubscriptions(tx, tenantId);
      const current = await tx.playerSubscriptionPlan.findFirst({
        where: { tenantId, isDefault: true },
      });
      let corrected = 0;
      if (!current) {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { currency: true },
        });
        const plan = await tx.playerSubscriptionPlan.create({
          data: {
            tenantId,
            name: 'الاشتراك الموحّد',
            billingPeriod: 'MONTHLY',
            feeAmount: fee,
            currency: tenant?.currency ?? 'EGP',
            isDefault: true,
          },
        });
        await this.joinSameFee(tx, tenantId, plan.id, fee);
      } else if (money(current.feeAmount) !== fee) {
        await tx.playerSubscriptionPlan.update({
          where: { id: current.id },
          data: { feeAmount: fee },
        });
        if (await this.isSetToday(tx, tenantId, current.createdAt)) {
          corrected = (
            await tx.playerSubscription.updateMany({
              where: {
                tenantId,
                planId: current.id,
                paidAmount: 0,
                outstandingBalance: { gt: 0 },
                discountAmount: 0,
                // Not the months of a player who was already paying that amount before.
                createdAt: { gte: current.createdAt },
              },
              data: { feeAmount: fee, outstandingBalance: fee },
            })
          ).count;
        }
      }
      const added = await renewSubscriptions(tx, tenantId);
      await this.auditService.logEvent(
        {
          tenantId,
          actorUserId: tenantContext.actorUserId,
          action: 'UNIFIED_SUBSCRIPTION_SET',
          resourceType: 'Tenant',
          resourceId: tenantId,
          metadata: {
            feeAmount: fee,
            previousFee: current ? money(current.feeAmount) : null,
            periodsAdded: added,
            periodsCorrected: corrected,
          },
        },
        tx,
      );
      return this.readSettings(tx, tenantId);
    });
  }

  async setPlayerSubscription(
    tenantContext: TenantContext,
    playerId: string,
    dto: SetPlayerSubscriptionRequest,
  ): Promise<SetPlayerSubscriptionResponse> {
    return this.inTenant(tenantContext, async (tx) => {
      const startDate = await this.setPlayerSubscriptionInTx(tx, tenantContext, playerId, dto);
      const [player] = await this.readPlayers(tx, tenantContext.tenantId, playerId);
      return { startDate, player: player! };
    });
  }

  /**
   * Gives a player his subscription, or changes the one he has. A first one counts from the first session he attended
   * (today when he has none yet), less what he paid before. A change is a correction of every unpaid month while he has
   * paid nothing at all; after that it starts with the current period when nothing was paid of it, else with the next
   * one, so a paid month is never reopened. An exemption (owner request 2026-12-30) follows the same rule: a row with
   * no fee and status EXEMPT, which does not renew. Returns the day it counts from.
   */
  async setPlayerSubscriptionInTx(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    playerId: string,
    dto: SetPlayerSubscriptionRequest,
    source = 'FINANCE',
  ): Promise<string> {
    this.refusePlatformStaff(tenantContext);
    const { tenantId } = tenantContext;
    // The same lock as his payments: a payment and a change of fee never cross.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payment|${tenantId}|${playerId}`}))`;
    const player = await tx.player.findFirst({
      where: { tenantId, id: playerId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!player) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Player not found' });
    }
    const plan =
      dto.unified || dto.planId
        ? await tx.playerSubscriptionPlan.findFirst({
            where: {
              tenantId,
              ...(dto.unified ? { isDefault: true } : { id: dto.planId }),
              isActive: true,
              billingPeriod: { not: 'PER_SESSION' },
            },
          })
        : null;
    const exempt = Boolean(dto.exempt);
    const fee = exempt ? 0 : money(plan?.feeAmount ?? dto.feeAmount);
    if (!exempt && ((!plan && dto.feeAmount === undefined) || fee <= 0)) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: dto.unified
          ? 'الاشتراك الموحّد لسه متحددش (The unified subscription is not set yet)'
          : 'Choose an active plan with a fee, or enter the monthly amount',
      });
    }
    const terms = { planId: plan?.id ?? null, feeAmount: fee };
    const period = plan?.billingPeriod ?? 'MONTHLY';

    const read = () =>
      tx.playerSubscription.findMany({
        where: { tenantId, playerId },
        include: RENEWAL_INCLUDE,
        orderBy: SUBSCRIPTION_ORDER,
      });
    let rows = await read();
    // Not renewed when he has none: that would first give him the unified one.
    if (rows.length > 0 && (await renewSubscriptions(tx, tenantId, playerId)) > 0) {
      rows = await read();
    }
    const previous = describeSubscriptions(rows);
    const today = await academyToday(tx, tenantId);
    // An exemption still to come is only a marker: a new choice replaces it, and the month he is in goes on.
    const upcoming = rows.at(-1);
    if (upcoming?.status === 'EXEMPT' && upcoming.startDate > today) {
      if (exempt) return day(upcoming.startDate);
      await tx.playerSubscription.delete({ where: { id: upcoming.id } });
      rows = rows.slice(0, -1);
    }
    const latest = rows.at(-1);
    if (exempt && latest?.status === 'EXEMPT') return day(latest.startDate);
    const nextStart = nextPeriodStart(rows);
    const samePeriod = (s: RenewableSubscription) =>
      (s.plan?.billingPeriod ?? 'MONTHLY') === period;

    let startDate: Date;
    if (!latest || !nextStart) {
      startDate =
        latest || exempt ? today : await this.firstAttendedDay(tx, tenantId, playerId, today);
      const credit = latest ? await takeAdvance(tx, rows, fee) : 0;
      const outstanding = money(fee - credit);
      await tx.playerSubscription.create({
        data: {
          tenantId,
          playerId,
          ...terms,
          status: exempt
            ? 'EXEMPT'
            : outstanding === 0
              ? 'ACTIVE'
              : credit > 0
                ? 'PARTIAL'
                : 'OVERDUE',
          startDate,
          dueDate: startDate,
          discountAmount: 0,
          paidAmount: credit,
          outstandingBalance: outstanding,
          notes: source === 'FINANCE' ? 'Set by the academy' : 'Set on quick attendance',
        },
      });
      await renewSubscriptions(tx, tenantId, playerId);
      if (!latest && !exempt) await applyEarlierPayments(tx, tenantId, playerId);
    } else {
      const paidNothing = rows.every((s) => money(s.paidAmount) === 0);
      const corrected =
        paidNothing && (exempt || rows.length === 1 || rows.every(samePeriod))
          ? rows
          : money(latest.paidAmount) === 0 && (exempt || samePeriod(latest))
            ? [latest]
            : [];
      if (corrected.length > 0) {
        startDate = corrected[0]!.startDate;
        await tx.playerSubscription.updateMany({
          where: { tenantId, id: { in: corrected.map((s) => s.id) } },
          data: {
            ...terms,
            discountAmount: 0,
            discountReason: null,
            outstandingBalance: fee,
            status: exempt ? 'EXEMPT' : 'OVERDUE',
            nextPlanId: null,
            nextFeeAmount: null,
            // Another length: the next period follows it, not the date written for the old one.
            ...(samePeriod(latest) ? {} : { dueDate: latest.startDate, renewalDate: null }),
          },
        });
      } else if (exempt) {
        startDate = nextStart;
        await tx.playerSubscription.create({
          data: {
            tenantId,
            playerId,
            ...terms,
            status: 'EXEMPT',
            startDate,
            dueDate: startDate,
            notes: 'Exempt from the subscription',
          },
        });
      } else {
        startDate = nextStart;
        await tx.playerSubscription.update({
          where: { id: latest.id },
          data: { nextPlanId: terms.planId, nextFeeAmount: fee },
        });
      }
    }

    await this.auditService.logEvent(
      {
        tenantId,
        actorUserId: tenantContext.actorUserId,
        action: latest ? 'PLAYER_SUBSCRIPTION_CHANGED' : 'PLAYER_SUBSCRIPTION_ENROLLED',
        resourceType: 'Player',
        resourceId: playerId,
        metadata: {
          source,
          ...terms,
          unified: Boolean(plan?.isDefault),
          exempt,
          previousFee: previous.feeAmount,
          previousOutstanding: previous.outstanding,
          startDate: day(startDate),
        },
      },
      tx,
    );
    return day(startDate);
  }

  /** The unified fee and the plans a player may be given instead. */
  async readChoices(
    tx: TenantTransactionClient,
    tenantId: string,
  ): Promise<{
    unifiedFee: number | null;
    unifiedSince: Date | null;
    plans: SubscriptionPlanChoice[];
  }> {
    const plans = await tx.playerSubscriptionPlan.findMany({
      where: {
        tenantId,
        isActive: true,
        feeAmount: { gt: 0 },
        billingPeriod: { not: 'PER_SESSION' },
      },
      select: {
        id: true,
        name: true,
        billingPeriod: true,
        feeAmount: true,
        isDefault: true,
        createdAt: true,
      },
      orderBy: { name: 'asc' },
    });
    const unified = plans.find((p) => p.isDefault);
    return {
      unifiedFee: unified ? money(unified.feeAmount) : null,
      unifiedSince: unified?.createdAt ?? null,
      plans: plans
        .filter((p) => !p.isDefault)
        .map((p) => ({
          id: p.id,
          name: p.name,
          billingPeriod: p.billingPeriod as SubscriptionPlanChoice['billingPeriod'],
          feeAmount: money(p.feeAmount),
        })),
    };
  }

  private async readSettings(
    tx: TenantTransactionClient,
    tenantId: string,
  ): Promise<SubscriptionSettings> {
    const { unifiedFee, unifiedSince, plans } = await this.readChoices(tx, tenantId);
    return {
      unifiedFee,
      canCorrectUnpaid: unifiedSince ? await this.isSetToday(tx, tenantId, unifiedSince) : false,
      plans,
      players: await this.readPlayers(tx, tenantId),
    };
  }

  private async readPlayers(
    tx: TenantTransactionClient,
    tenantId: string,
    playerId?: string,
  ): Promise<PlayerSubscriptionState[]> {
    const [players, subscriptions] = await Promise.all([
      tx.player.findMany({
        where: { tenantId, status: 'ACTIVE', ...(playerId ? { id: playerId } : {}) },
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      tx.playerSubscription.findMany({
        where: { tenantId, ...(playerId ? { playerId } : { player: { status: 'ACTIVE' } }) },
        select: RENEWAL_SELECT,
        orderBy: SUBSCRIPTION_ORDER,
      }),
    ]);
    const byPlayer = groupByPlayer(subscriptions);
    return players.map((p) => {
      const state = describeSubscriptions(byPlayer.get(p.id) ?? []);
      return {
        playerId: p.id,
        playerName: `${p.firstName} ${p.lastName}`.trim(),
        kind: !state.latest
          ? 'NONE'
          : state.exemptFrom
            ? 'EXEMPT'
            : state.isUnified
              ? 'UNIFIED'
              : 'SPECIAL',
        exemptFrom: state.exemptFrom,
        feeAmount: state.feeAmount,
        billingPeriod: state.latest
          ? ((state.latest.plan?.billingPeriod ??
              'MONTHLY') as PlayerSubscriptionState['billingPeriod'])
          : null,
        outstanding: state.outstanding,
        unpaidCount: state.unpaidCount,
        unpaidSince: state.unpaidSince,
        next: state.next,
      };
    });
  }

  /** Players already paying the unified amount every month join it; the others keep their own (owner decision). */
  private async joinSameFee(
    tx: TenantTransactionClient,
    tenantId: string,
    planId: string,
    fee: number,
  ): Promise<void> {
    const rows = await tx.playerSubscription.findMany({
      where: { tenantId },
      include: RENEWAL_INCLUDE,
      orderBy: SUBSCRIPTION_ORDER,
    });
    const same = [...groupByPlayer(rows).values()]
      .map((own) => own.at(-1)!)
      .filter(
        (s) =>
          (s.plan?.billingPeriod ?? 'MONTHLY') === 'MONTHLY' &&
          money(s.feeAmount) === fee &&
          money(s.discountAmount) === 0,
      );
    if (same.length === 0) return;
    await tx.playerSubscription.updateMany({
      where: { tenantId, id: { in: same.map((s) => s.id) } },
      data: { planId },
    });
  }

  private async firstAttendedDay(
    tx: TenantTransactionClient,
    tenantId: string,
    playerId: string,
    today: Date,
  ): Promise<Date> {
    const first = await tx.attendanceSession.findFirst({
      where: {
        tenantId,
        records: { some: { playerId, status: { in: ['PRESENT', 'LATE'] } } },
      },
      orderBy: { sessionDate: 'asc' },
      select: { sessionDate: true },
    });
    return first?.sessionDate ?? today;
  }

  private async isSetToday(
    tx: TenantTransactionClient,
    tenantId: string,
    at: Date,
  ): Promise<boolean> {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return todayIn(tenant?.timezone, at) === todayIn(tenant?.timezone);
  }

  private refusePlatformStaff(tenantContext: TenantContext): void {
    if (tenantContext.platformView) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Only the owner and the admins set subscriptions',
      });
    }
  }

  private inTenant<T>(
    tenantContext: TenantContext,
    work: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      work,
    );
  }
}
