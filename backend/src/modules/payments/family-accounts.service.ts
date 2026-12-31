import { Inject, Injectable } from '@nestjs/common';
import {
  FAMILY_PAYMENTS_SHOWN,
  type FamilyAccount,
  type FamilyAccountState,
  type PaymentDueItem,
  type PlayerChargeItem,
} from '@academy/shared';
import { money } from '../../common/money';
import { todayIn } from '../attendance/attendance-window';
import { PrismaService } from '../database/prisma.service';
import { PLAYER_CHARGE_WHERE, REPAYMENTS, toPlayerCharge } from '../finance/player-charges';
import { netFee, SUBSCRIPTION_ORDER } from '../finance/subscription-renewal';
import { describeSubscriptions } from '../finance/subscription-settings.service';
import type { PaymobClient } from './paymob.client';
import { PAYMOB_CLIENT } from './payments.service';

/** Periods a family is never asked to pay. */
const NOT_PAYABLE = new Set(['EXEMPT', 'PAUSED', 'EXPIRED']);
/** What a family pays the academy; its own expenses and corrections are not theirs to see. */
const FAMILY_PAYMENT_TYPES = ['MEMBERSHIP_FEE', 'REGISTRATION_FEE', 'EXPENSE_REPAYMENT'] as const;
const PLAN_SELECT = {
  id: true,
  name: true,
  billingPeriod: true,
  isDefault: true,
  feeAmount: true,
} as const;

const day = (date: Date) => date.toISOString().slice(0, 10);

/** What a player, or a guardian of his, sees of his subscription and payments. */
@Injectable()
export class FamilyAccountsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PAYMOB_CLIENT) private readonly paymob: PaymobClient,
  ) {}

  /** Every unpaid period the user can pay, oldest first. */
  async listDues(userId: string): Promise<PaymentDueItem[]> {
    const accounts = await this.listAccounts(userId);
    return accounts.flatMap((a) => a.dues).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  /** The user's own player record and the children they are guardian of, in active academies only (K3). */
  async listAccounts(userId: string): Promise<FamilyAccount[]> {
    const players = await this.readPlayers(userId);
    const charges = await this.readCharges(
      userId,
      players.map((p) => p.id),
    );
    const plans = await this.readPlans(userId, players);
    return players.map((player) => {
      const rows = player.subscriptions.map((s) => ({
        ...s,
        plan: plans.get(s.planId ?? '') ?? null,
        nextPlan: plans.get(s.nextPlanId ?? '') ?? null,
      }));
      const playerName = `${player.firstName} ${player.lastName}`.trim();
      const { currency, name: academyName } = player.tenant;
      const dues = rows
        .filter((s) => money(s.outstandingBalance) > 0 && !NOT_PAYABLE.has(s.status))
        .map((s) => ({
          subscriptionId: s.id,
          tenantId: player.tenantId,
          academyName,
          playerId: player.id,
          playerName,
          planName: s.plan?.name ?? null,
          dueDate: day(s.dueDate),
          outstandingBalance: money(s.outstandingBalance),
          currency,
          canPayOnline: this.paymob.isConfigured && this.paymob.currency === currency.toUpperCase(),
        }));
      const outstanding = money(dues.reduce((sum, d) => sum + d.outstandingBalance, 0));
      const { exemptFrom, next } = describeSubscriptions(rows);
      const ownCharges = charges.get(player.id) ?? [];
      // A change still to come (an exemption from next month) does not count yet.
      const today = todayIn(player.tenant.timezone);
      const current = rows.filter((s) => day(s.startDate) <= today).at(-1) ?? rows.at(-1);
      // An exemption is a row without a price: the subscription shown is the one he had before it.
      const priced = rows.filter((s) => s.status !== 'EXEMPT').at(-1);
      return {
        playerId: player.id,
        playerName,
        tenantId: player.tenantId,
        academyName,
        currency,
        state: accountState(current?.status, outstanding > 0 || ownCharges.length > 0),
        subscription: priced
          ? {
              planName: priced.plan?.name ?? null,
              isUnified: Boolean(priced.plan?.isDefault),
              billingPeriod: priced.plan?.billingPeriod ?? 'MONTHLY',
              feeAmount: money(priced.feeAmount),
              discountAmount: money(priced.discountAmount),
              netAmount: netFee(priced),
            }
          : null,
        exemptFrom,
        // Only active players renew.
        next:
          next && player.status === 'ACTIVE' ? { date: next.date, amount: next.feeAmount } : null,
        outstanding,
        dues,
        charges: ownCharges,
        payments: player.financialTransactions.map((t) => ({
          id: t.id,
          paidAt: t.createdAt.toISOString(),
          amount: money(t.amount),
          method: t.paymentMethod,
          receiptNumber: t.receiptNumber,
          isReversed: t.status === 'REVERSED',
        })),
      };
    });
  }

  private readPlayers(userId: string) {
    return this.prisma.withPortalUserTransaction({ actorUserId: userId }, (tx) =>
      tx.player.findMany({
        where: {
          tenant: { status: 'ACTIVE' },
          OR: [{ userId }, { guardians: { some: { userId } } }],
        },
        select: {
          id: true,
          tenantId: true,
          firstName: true,
          lastName: true,
          status: true,
          tenant: { select: { name: true, currency: true, timezone: true } },
          subscriptions: { orderBy: SUBSCRIPTION_ORDER },
          financialTransactions: {
            where: {
              type: { in: [...FAMILY_PAYMENT_TYPES] },
              status: { in: ['COMPLETED', 'REVERSED'] },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: FAMILY_PAYMENTS_SHOWN,
            select: {
              id: true,
              amount: true,
              paymentMethod: true,
              receiptNumber: true,
              status: true,
              createdAt: true,
            },
          },
        },
        orderBy: [{ firstName: 'asc' }, { id: 'asc' }],
      }),
    );
  }

  /** Expenses put on the players' accounts that are not fully paid back, oldest first. */
  private async readCharges(
    userId: string,
    playerIds: string[],
  ): Promise<Map<string, PlayerChargeItem[]>> {
    const out = new Map<string, PlayerChargeItem[]>();
    if (playerIds.length === 0) return out;
    const rows = await this.prisma.withPortalUserTransaction({ actorUserId: userId }, (tx) =>
      tx.academyFinancialTransaction.findMany({
        where: { ...PLAYER_CHARGE_WHERE, playerId: { in: playerIds } },
        select: {
          id: true,
          playerId: true,
          createdAt: true,
          notes: true,
          amount: true,
          repayments: REPAYMENTS,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
    for (const row of rows) {
      const charge = toPlayerCharge(row);
      if (charge.outstanding > 0)
        out.set(row.playerId!, [...(out.get(row.playerId!) ?? []), charge]);
    }
    return out;
  }

  /**
   * The plans of those subscriptions, by id. Portal accounts cannot read an academy's plans (RLS), so they are read in
   * the academy's own context, and only the ones the user's own subscriptions name.
   */
  private async readPlans(
    userId: string,
    players: Awaited<ReturnType<FamilyAccountsService['readPlayers']>>,
  ) {
    const idsByTenant = new Map<string, Set<string>>();
    for (const { tenantId, subscriptions } of players) {
      for (const id of subscriptions.flatMap((s) => [s.planId, s.nextPlanId])) {
        if (id) idsByTenant.set(tenantId, (idsByTenant.get(tenantId) ?? new Set()).add(id));
      }
    }
    const plans = await Promise.all(
      [...idsByTenant].map(([tenantId, ids]) =>
        this.prisma.withTenantTransaction({ tenantId, actorUserId: userId }, (tx) =>
          tx.playerSubscriptionPlan.findMany({
            where: { tenantId, id: { in: [...ids] } },
            select: PLAN_SELECT,
          }),
        ),
      ),
    );
    return new Map(plans.flat().map((p) => [p.id, p]));
  }
}

function accountState(status: string | undefined, owes: boolean): FamilyAccountState {
  if (owes) return 'OWES';
  if (!status) return 'NONE';
  if (status === 'EXEMPT') return 'EXEMPT';
  return NOT_PAYABLE.has(status) ? 'STOPPED' : 'PAID';
}
