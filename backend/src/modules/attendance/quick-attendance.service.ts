import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { FamilyNotificationsService } from '../notifications/family-notifications.service';
import {
  ACTIVE_TENANT_ROLES,
  ErrorCode,
  hasPermission,
  Permission,
  type CreatePlayerRequest,
  type GroupOccurrence,
  type QuickAddPlayerRequest,
  type QuickAttendanceFinishRequest,
  type QuickAttendanceFinishResponse,
  type QuickAttendanceStatus,
  type QuickPaymentRequest,
  type QuickPaymentResponse,
  type QuickPlayerMoney,
  type QuickRosterPlayer,
  type QuickRosterResponse,
  type QuickScanRequest,
  type QuickScanResponse,
  type QuickSubscriptionRequest,
  type QuickSubscriptionResponse,
  type TenantContext,
} from '@academy/shared';
import type { Prisma, TenantTransactionClient } from '@academy/database';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PlayersService } from '../players/players.service';
import { GroupsService } from '../groups/groups.service';
import { FinanceService } from '../finance/finance.service';
import {
  describeSubscriptions,
  SubscriptionSettingsService,
} from '../finance/subscription-settings.service';
import {
  groupByPlayer,
  RENEWAL_SELECT,
  renewSubscriptions,
  SUBSCRIPTION_ORDER,
} from '../finance/subscription-renewal';
import { chargesOwed } from '../finance/player-charges';
import { money } from '../../common/money';
import { isCoachContext } from '../../common/coach-scope';
import {
  buildGroupCalendar,
  formatDay,
  TIMETABLE_CHANGE_SELECT,
  WEEKLY_SLOT_SELECT,
} from '../groups/group-calendar';
import {
  attendanceWindow,
  attendanceWindowState,
  closedByStaff,
  offlineFinishTime,
  todayIn,
  zonedInstant,
} from './attendance-window';

const TAKES_ATTENDANCE = new Set(['SCHEDULED', 'RESCHEDULED', 'EXTRA']);
const MARKED = new Set(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']);
/** Length given to the session of a group that has no timetable slot today (owner decision 2026-12-28). */
const UNSCHEDULED_SESSION_MINUTES = 90;

type Occurrence = Pick<GroupOccurrence, 'startTime' | 'endTime' | 'status'>;

/**
 * The context used on this screen: academy-wide, so a coach (normally pinned to his branch) can register and mark
 * players of every branch here, and only here (owner decision 2026-12-28).
 */
export function academyWideContext(tenantContext: TenantContext): TenantContext {
  const { branchId: _branchId, ...rest } = tenantContext;
  return rest;
}

/** HH:MM now in the academy's time zone. */
export function clockNow(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

/** HH:MM plus minutes, never past 23:59 (a quick session stays on its day). */
export function addMinutesSameDay(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Today's slot a group's quick attendance belongs to: the one whose attendance window is open now, else the one whose
 * start is nearest to now. Null when the group has no slot today.
 */
export function pickOccurrence<T extends Occurrence>(
  occurrences: T[],
  today: string,
  timeZone: string,
  now: Date = new Date(),
): T | null {
  const usable = occurrences.filter((o) => TAKES_ATTENDANCE.has(o.status));
  if (usable.length === 0) return null;
  const open = usable.find(
    (o) =>
      attendanceWindowState(attendanceWindow(today, o.startTime, o.endTime, timeZone), now) ===
      'OPEN',
  );
  if (open) return open;
  const distance = (o: T) =>
    Math.abs(
      attendanceWindow(today, o.startTime, o.endTime, timeZone).opensAt.getTime() - now.getTime(),
    );
  return [...usable].sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

/**
 * The timetable slot of another session on the same day (2026-12-30): one that has opened and has no closed session
 * yet. Never a slot still to come, which keeps its own attendance.
 */
export function pickNewSessionSlot<T extends Occurrence>(
  occurrences: T[],
  closedStartTimes: Set<string>,
  today: string,
  timeZone: string,
  now: Date = new Date(),
): T | null {
  return pickOccurrence(
    occurrences.filter(
      (o) =>
        !closedStartTimes.has(o.startTime) &&
        attendanceWindowState(attendanceWindow(today, o.startTime, o.endTime, timeZone), now) !==
          'UPCOMING',
    ),
    today,
    timeZone,
    now,
  );
}

/** Who sees balances and records payments on this screen: owner and admin, never a coach or platform staff (2026-12-29). */
export function canRecordQuickPayments(tenantContext: TenantContext): boolean {
  return (
    !tenantContext.platformView &&
    Boolean(tenantContext.role) &&
    hasPermission(tenantContext.role!, Permission.PAYMENTS_QUICK_RECORD)
  );
}

/** Who records expenses on this screen (2026-12-31): everyone who takes attendance; a coach's wait for the owner. */
export function expenseRecording(tenantContext: TenantContext): 'NO' | 'NEEDS_APPROVAL' | 'YES' {
  if (tenantContext.platformView || !tenantContext.role) return 'NO';
  if (!hasPermission(tenantContext.role, Permission.EXPENSES_RECORD)) return 'NO';
  return tenantContext.role === 'COACH' ? 'NEEDS_APPROVAL' : 'YES';
}

/**
 * How a payment is spread over a player's unpaid subscriptions: the oldest debt first. It never exceeds the whole
 * balance (checked before).
 */
export function allocatePayment(
  amount: number,
  unpaid: Array<{ id: string; outstanding: number }>,
): Array<{ subscriptionId: string; amount: number }> {
  const parts: Array<{ subscriptionId: string; amount: number }> = [];
  let rest = amount;
  for (const sub of unpaid) {
    if (rest <= 0) break;
    const part = Math.min(rest, sub.outstanding);
    parts.push({ subscriptionId: sub.id, amount: money(part) });
    rest = money(rest - part);
  }
  return parts;
}

/**
 * Academy-wide quick attendance (owner decisions 2026-12-28): every player of every branch on one list, for everyone
 * who takes attendance (a coach too, beyond his own branch on this screen only); finishing saves ONE session (a sheet,
 * owner decision 2026-12-29) with a section per group: the group's row of today (the timetable slot's time, else the
 * one already held today, else the time it was taken). A group's members who were not marked are recorded absent. A player is recorded only in a group
 * of a branch he is enrolled in. Available any time today on this screen; the per-session sheet keeps its 15-minute
 * window. Another session may be started the same day after finishing, even for the same groups (2026-12-30); the
 * closed one is untouched. A new player may be registered here by anyone who takes attendance (coaches nowhere else).
 */
@Injectable()
export class QuickAttendanceService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(PlayersService) private readonly playersService: PlayersService,
    @Inject(GroupsService) private readonly groupsService: GroupsService,
    @Inject(FinanceService) private readonly financeService: FinanceService,
    @Inject(SubscriptionSettingsService)
    private readonly subscriptionSettings: SubscriptionSettingsService,
    @Optional()
    @Inject(FamilyNotificationsService)
    private readonly familyNotifications?: FamilyNotificationsService,
  ) {}

  async roster(tenantContext: TenantContext): Promise<QuickRosterResponse> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const timeZone = await this.timeZone(tx, tenantId);
        const today = todayIn(timeZone);
        const day = new Date(`${today}T00:00:00Z`);

        const branches = await tx.branch.findMany({
          where: { tenantId, status: 'ACTIVE' },
          select: { id: true, name: true },
          orderBy: { createdAt: 'asc' },
        });
        const branchIds = branches.map((b) => b.id);

        // Enrollments and memberships are read on their own and joined here: nested under each player they were
        // looked up player by player, which took most of the time in a large academy.
        const [groups, players, enrollments, memberships, sessions] = await Promise.all([
          tx.trainingGroup.findMany({
            where: { tenantId, branchId: { in: branchIds }, status: 'ACTIVE' },
            select: {
              id: true,
              name: true,
              branchId: true,
              schedules: { select: WEEKLY_SLOT_SELECT },
            },
            orderBy: { name: 'asc' },
          }),
          tx.player.findMany({
            where: {
              tenantId,
              status: 'ACTIVE',
              enrollments: { some: { branchId: { in: branchIds }, status: 'ACTIVE' } },
            },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              photoUrl: true,
            },
            orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
          }),
          tx.playerEnrollment.findMany({
            where: { tenantId, status: 'ACTIVE', branchId: { in: branchIds } },
            select: { playerId: true, branchId: true },
          }),
          tx.groupMember.findMany({
            where: { tenantId, status: 'ACTIVE', group: { status: 'ACTIVE' } },
            select: { playerId: true, groupId: true },
          }),
          tx.attendanceSession.findMany({
            where: { tenantId, sessionDate: day, groupId: { not: null } },
            select: {
              id: true,
              groupId: true,
              status: true,
              startTime: true,
              createdAt: true,
              updatedAt: true,
              records: { select: { playerId: true, status: true, updatedAt: true } },
            },
          }),
        ]);

        const enrollmentsOf = groupByPlayer(enrollments);
        const membershipsOf = groupByPlayer(memberships);
        const branchOfGroup = new Map(groups.map((g) => [g.id, g.branchId]));

        const occurrences = await this.todayOccurrences(tx, tenantId, groups, today);
        const expenses = expenseRecording(tenantContext);
        const staff =
          expenses === 'NO'
            ? []
            : await tx.tenantMembership.findMany({
                where: {
                  tenantId,
                  status: 'ACTIVE',
                  role: { in: [...ACTIVE_TENANT_ROLES] },
                },
                select: { userId: true, role: true, user: { select: { name: true } } },
                orderBy: { createdAt: 'asc' },
              });
        const canRecordPayments = canRecordQuickPayments(tenantContext);
        if (canRecordPayments) await renewSubscriptions(tx, tenantId);
        const moneyOf = canRecordPayments
          ? await this.playersMoney(tx, tenantContext, zonedInstant(today, '00:00', timeZone))
          : null;
        const choices = canRecordPayments
          ? await this.subscriptionSettings.readChoices(tx, tenantId)
          : null;

        // The latest mark of each player today, so the screen resumes where it was left.
        const todayMark = new Map<
          string,
          {
            groupId: string;
            sessionId: string;
            status: QuickAttendanceStatus;
            locked: boolean;
            at: number;
          }
        >();
        for (const s of sessions) {
          for (const r of s.records) {
            if (!MARKED.has(r.status) || !s.groupId) continue;
            const at = r.updatedAt.getTime();
            const prev = todayMark.get(r.playerId);
            if (!prev || prev.at < at) {
              todayMark.set(r.playerId, {
                groupId: s.groupId,
                sessionId: s.id,
                status: r.status as QuickAttendanceStatus,
                locked: s.status === 'CLOSED',
                at,
              });
            }
          }
        }
        // The session finishing would use for each group (its slot's, else the latest of today): closed or not.
        const now = new Date();
        const sessionsByGroup = new Map<string, typeof sessions>();
        for (const s of sessions) {
          const own = sessionsByGroup.get(s.groupId!);
          if (own) own.push(s);
          else sessionsByGroup.set(s.groupId!, [s]);
        }
        const closedSessionOf = (groupId: string): string | null => {
          const slot = pickOccurrence(occurrences.get(groupId) ?? [], today, timeZone, now);
          const own = (sessionsByGroup.get(groupId) ?? []).sort(
            (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
          );
          const session = slot ? own.find((s) => s.startTime === slot.startTime) : own[0];
          return session?.status === 'CLOSED' ? session.id : null;
        };

        const ownMembership =
          tenantContext.role === 'COACH'
            ? await tx.tenantMembership.findFirst({
                where: {
                  tenantId,
                  userId: tenantContext.actorUserId,
                  status: 'ACTIVE',
                  role: 'COACH',
                },
                select: { canCorrectAttendance: true },
              })
            : null;
        return {
          date: today,
          // Owner, admins and a coach given the permission change closed sessions directly (2026-12-28).
          canCorrectDirectly:
            tenantContext.role === 'OWNER' ||
            tenantContext.role === 'MANAGER' ||
            Boolean(ownMembership?.canCorrectAttendance),
          canRecordPayments,
          expenses,
          staff: staff.map((m) => ({ userId: m.userId, name: m.user.name, role: m.role })),
          ...(choices ? { plans: choices.plans, unifiedFee: choices.unifiedFee } : {}),
          branches,
          groups: groups.map((g) => {
            const slots = occurrences.get(g.id) ?? [];
            const closedSessionId = closedSessionOf(g.id);
            return {
              id: g.id,
              name: g.name,
              branchId: g.branchId,
              trainsToday: slots.length > 0,
              todayTimes: slots.map((o) => `${o.startTime}-${o.endTime}`),
              closedToday: closedSessionId !== null,
              closedSessionId,
            };
          }),
          players: players.map((p): QuickRosterPlayer => {
            const mark = todayMark.get(p.id);
            const enrolledIn = new Set((enrollmentsOf.get(p.id) ?? []).map((e) => e.branchId));
            return {
              id: p.id,
              name: `${p.firstName} ${p.lastName}`.trim(),
              photoUrl: p.photoUrl,
              branchIds: [...enrolledIn],
              // Only groups of branches he is enrolled in can take his marks.
              groupIds: (membershipsOf.get(p.id) ?? [])
                .filter((m) => enrolledIn.has(branchOfGroup.get(m.groupId) ?? ''))
                .map((m) => m.groupId),
              today: mark
                ? {
                    groupId: mark.groupId,
                    sessionId: mark.sessionId,
                    status: mark.status,
                    locked: mark.locked,
                  }
                : null,
              ...(moneyOf ? { money: moneyOf(p.id) } : {}),
            };
          }),
        };
      },
    );
  }

  /**
   * Registers a new player from the quick attendance screen: the regular registration (guardian, branch enrollment,
   * audit) in the chosen group's branch, followed by joining the group. Everyone who takes attendance may do it here,
   * in any branch (owner decision 2026-12-28); coaches nowhere else.
   */
  async addPlayer(
    tenantContext: TenantContext,
    dto: QuickAddPlayerRequest,
  ): Promise<QuickRosterPlayer> {
    const academyWide = academyWideContext(tenantContext);

    // Check the group before creating anything, so a full or foreign group never leaves a player without a group.
    const group = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const g = await tx.trainingGroup.findUnique({
          where: { tenantId_id: { tenantId: tenantContext.tenantId, id: dto.groupId } },
          select: {
            id: true,
            branchId: true,
            status: true,
            sport: true,
            capacity: true,
            _count: { select: { members: { where: { status: 'ACTIVE' } } } },
          },
        });
        if (!g || g.status !== 'ACTIVE') {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Training group not found or inactive',
          });
        }
        if (g.capacity !== null && g._count.members >= g.capacity) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message:
              'بلغت المجموعة طاقتها الاستيعابية القصوى (Training group has reached maximum capacity)',
          });
        }
        return g;
      },
    );

    const [guardianFirst, ...guardianRest] = dto.guardianName.trim().split(/\s+/);
    const created = await this.playersService.createPlayer(academyWide, {
      firstName: dto.firstName,
      lastName: dto.lastName,
      gender: dto.gender,
      birthYear: dto.birthYear ?? null,
      jerseyNumber: dto.jerseyNumber ?? null,
      emergencyContactName: dto.guardianName,
      emergencyContactPhone: dto.guardianPhone,
      primaryGuardian: {
        firstName: guardianFirst ?? dto.guardianName,
        lastName: guardianRest.join(' ') || dto.lastName,
        relationship: 'FATHER',
        phone: dto.guardianPhone,
        isPrimary: true,
      },
      initialBranchId: group.branchId,
      sport: group.sport as CreatePlayerRequest['sport'],
    });

    await this.groupsService.assignPlayer(academyWide, group.id, { playerId: created.id });

    return {
      id: created.id,
      name: `${created.firstName} ${created.lastName}`.trim(),
      photoUrl: created.photoUrl ?? null,
      branchIds: [group.branchId],
      groupIds: [group.id],
      today: null,
      ...(canRecordQuickPayments(tenantContext)
        ? { money: { outstanding: 0, paidToday: 0, subscription: null } }
        : {}),
    };
  }

  /**
   * Records what a player paid while attendance is taken (owner decision 2026-12-29): optional, any amount, saved at
   * once and independent of finishing the attendance. The oldest unpaid subscription is settled first, and nothing is
   * taken above what he owes: once paid, he pays again when his next period starts (2026-12-30). Ledger rows are
   * the same as the owner's desk collections, so they show in the finance page and can be reversed there.
   */
  async recordPayment(
    tenantContext: TenantContext,
    dto: QuickPaymentRequest,
  ): Promise<QuickPaymentResponse> {
    if (!canRecordQuickPayments(tenantContext)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Only the owner and the admins record payments on quick attendance',
      });
    }
    const { response, receipts } = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        // One payment of a player at a time: a double tap, or two admins at once, never misreads his balance.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payment|${tenantId}|${dto.playerId}`}))`;

        const timeZone = await this.timeZone(tx, tenantId);
        const since = zonedInstant(todayIn(timeZone), '00:00', timeZone);
        const respond = async (receiptNumbers: string[]): Promise<QuickPaymentResponse> => ({
          playerId: dto.playerId,
          amount: dto.amount,
          receiptNumbers,
          money: (await this.playersMoney(tx, tenantContext, since, dto.playerId))(dto.playerId),
        });

        const already = await tx.academyFinancialTransaction.findMany({
          where: { tenantId, idempotencyKey: dto.idempotencyKey },
          select: { receiptNumber: true, playerId: true },
        });
        if (already.length > 0) {
          if (already.some((t) => t.playerId !== dto.playerId)) {
            throw new BadRequestException({
              code: ErrorCode.VALIDATION_FAILED,
              message: 'This idempotency key was used for another payment',
            });
          }
          return {
            response: await respond(already.map((t) => t.receiptNumber ?? '')),
            receipts: [],
          };
        }

        const enrollments = await tx.playerEnrollment.findMany({
          where: { tenantId, playerId: dto.playerId, status: 'ACTIVE' },
          select: { branchId: true },
          orderBy: { createdAt: 'asc' },
        });
        const branchId = dto.branchId ?? enrollments[0]?.branchId;
        if (!branchId || !enrollments.some((e) => e.branchId === branchId)) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message:
              'اللاعب غير مسجل بنشاط في هذا الفرع (Player is not actively enrolled in this branch)',
          });
        }

        await renewSubscriptions(tx, tenantId, dto.playerId);
        const readSubscriptions = () =>
          tx.playerSubscription.findMany({
            where: { tenantId, playerId: dto.playerId },
            select: { id: true, outstandingBalance: true },
            orderBy: SUBSCRIPTION_ORDER,
          });
        let subscriptions = await readSubscriptions();
        if (
          subscriptions.length === 0 &&
          (await this.subscriptionSettings.readChoices(tx, tenantId)).unifiedFee
        ) {
          // Paying at his first training, before the attendance is saved: the unified subscription starts today.
          await this.subscriptionSettings.setPlayerSubscriptionInTx(
            tx,
            tenantContext,
            dto.playerId,
            { unified: true },
            'QUICK_ATTENDANCE',
          );
          subscriptions = await readSubscriptions();
        }
        if (subscriptions.length === 0) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message:
              'حدد قيمة اشتراك اللاعب الأول (Set the player subscription before recording a payment)',
          });
        }
        const unpaid = subscriptions
          .map((s) => ({ id: s.id, outstanding: money(s.outstandingBalance) }))
          .filter((s) => s.outstanding > 0);
        const owed = money(unpaid.reduce((n, s) => n + s.outstanding, 0));
        if (money(dto.amount) > owed) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message:
              owed > 0
                ? `المبلغ أكبر من المتبقي على اللاعب: ${owed} (The amount is more than the player owes)`
                : 'اللاعب مسدد اشتراكه ومفيش حاجة عليه (The player owes nothing)',
            details: { outstanding: owed },
          });
        }
        const parts = allocatePayment(money(dto.amount), unpaid);

        const sessionId = dto.sessionId
          ? await this.payableSession(tx, tenantId, dto.sessionId, dto.playerId)
          : undefined;
        const recorded = [];
        for (const part of parts) {
          recorded.push(
            await this.financeService.recordPaymentInTx(
              tx,
              tenantContext,
              {
                playerId: dto.playerId,
                branchId,
                sessionId,
                subscriptionId: part.subscriptionId,
                amount: part.amount,
                paymentMethod: dto.paymentMethod ?? 'CASH',
                notes: 'Training payment (quick attendance)',
              },
              { idempotencyKey: dto.idempotencyKey },
            ),
          );
        }
        return {
          response: await respond(recorded.map((r) => r.item.receiptNumber ?? '')),
          receipts: recorded.map((r) => r.receipt),
        };
      },
    );
    for (const receipt of receipts) this.financeService.dispatchReceipt(receipt);
    return response;
  }

  /**
   * The session a payment made after finishing is counted in: one the player is recorded in. Undefined once its cashier
   * is closed (a closed cashier is final); the payment is still recorded in the ledger.
   */
  private async payableSession(
    tx: TenantTransactionClient,
    tenantId: string,
    sessionId: string,
    playerId: string,
  ): Promise<string | undefined> {
    const session = await tx.attendanceSession.findFirst({
      where: { tenantId, id: sessionId, records: { some: { playerId } } },
      select: { id: true, cashierClosing: { select: { id: true } } },
    });
    if (!session) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'The player is not recorded in this session',
      });
    }
    return session.cashierClosing ? undefined : session.id;
  }

  /** Gives a player his subscription or changes it, as the finance page does (owner decisions 2026-12-30). */
  async setSubscription(
    tenantContext: TenantContext,
    dto: QuickSubscriptionRequest,
  ): Promise<QuickSubscriptionResponse> {
    if (!canRecordQuickPayments(tenantContext)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Only the owner and the admins set a subscription on quick attendance',
      });
    }
    const { playerId, ...choice } = dto;
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const startDate = await this.subscriptionSettings.setPlayerSubscriptionInTx(
          tx,
          tenantContext,
          playerId,
          choice,
          'QUICK_ATTENDANCE',
        );
        const timeZone = await this.timeZone(tx, tenantContext.tenantId);
        const since = zonedInstant(todayIn(timeZone), '00:00', timeZone);
        const moneyOf = await this.playersMoney(tx, tenantContext, since, playerId);
        return { playerId, startDate, money: moneyOf(playerId) };
      },
    );
  }

  /** What each player owes over all his subscriptions, their state, and what was paid since `since`. */
  private async playersMoney(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    since: Date,
    playerId?: string,
  ): Promise<(playerId: string) => QuickPlayerMoney> {
    const tenantId = tenantContext.tenantId;
    const [subscriptions, payments, charges] = await Promise.all([
      tx.playerSubscription.findMany({
        where: { tenantId, ...(playerId ? { playerId } : {}) },
        select: RENEWAL_SELECT,
        orderBy: SUBSCRIPTION_ORDER,
      }),
      tx.academyFinancialTransaction.groupBy({
        by: ['playerId'],
        where: {
          tenantId,
          playerId: playerId ?? { not: null },
          status: 'COMPLETED',
          type: { in: ['MEMBERSHIP_FEE', 'REGISTRATION_FEE'] },
          createdAt: { gte: since },
        },
        _sum: { amount: true },
      }),
      chargesOwed(tx, tenantId, playerId),
    ]);
    const byPlayer = groupByPlayer(subscriptions);
    const paid = new Map(payments.map((p) => [p.playerId, money(p._sum.amount)]));
    return (id) => {
      const state = describeSubscriptions(byPlayer.get(id) ?? []);
      return {
        outstanding: state.outstanding,
        paidToday: paid.get(id) ?? 0,
        charges: charges.get(id) ?? 0,
        subscription: state.latest
          ? {
              feeAmount: state.feeAmount!,
              isUnified: state.isUnified,
              exemptFrom: state.exemptFrom,
              nextFeeAmount:
                state.next && state.next.feeAmount !== state.feeAmount
                  ? state.next.feeAmount
                  : null,
              unpaidCount: state.unpaidCount,
              partlyPaid: state.partlyPaid,
              unpaidSince: state.unpaidSince,
              nextDueDate: state.next?.date ?? null,
              canEditFee: true,
            }
          : null,
      };
    };
  }

  async finish(
    tenantContext: TenantContext,
    dto: QuickAttendanceFinishRequest,
  ): Promise<QuickAttendanceFinishResponse> {
    const saved = await this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const timeZone = await this.timeZone(tx, tenantId);
        const now = dto.takenAt ? offlineFinishTime(dto.takenAt, timeZone) : new Date();
        const today = todayIn(timeZone, now);
        // Finished offline: the day is the one it was taken on, whatever day the device wrote.
        if (!dto.takenAt && dto.date !== today) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Quick attendance can only be saved for today',
          });
        }
        const day = new Date(`${today}T00:00:00Z`);

        // One mark per player: the last one sent wins.
        const marks = new Map<string, { groupId: string; status: QuickAttendanceStatus }>();
        for (const m of dto.marks) marks.set(m.playerId, { groupId: m.groupId, status: m.status });

        const groupIds = [...new Set([...marks.values()].map((m) => m.groupId))];
        const groups = await tx.trainingGroup.findMany({
          where: { tenantId, id: { in: groupIds }, status: 'ACTIVE' },
          include: {
            branch: { select: { name: true, status: true } },
            schedules: true,
            coaches: { select: { coachUserId: true, isHeadCoach: true } },
            members: { where: { status: 'ACTIVE' }, select: { playerId: true } },
          },
        });
        if (groups.length !== groupIds.length || groups.some((g) => g.branch.status !== 'ACTIVE')) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'Every mark needs an active group of an active branch',
          });
        }

        // A player is recorded only in a group of a branch he is enrolled in (reports and fees follow the branch).
        const branchOfGroup = new Map(groups.map((g) => [g.id, g.branchId]));
        const playerIds = [...marks.keys()];
        const enrolled = await tx.playerEnrollment.findMany({
          where: { tenantId, status: 'ACTIVE', playerId: { in: playerIds } },
          select: { playerId: true, branchId: true },
        });
        const enrolledPairs = new Set(enrolled.map((e) => `${e.playerId}|${e.branchId}`));
        const outside = playerIds.filter(
          (id) => !enrolledPairs.has(`${id}|${branchOfGroup.get(marks.get(id)!.groupId)}`),
        );
        if (outside.length > 0) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message:
              'اللاعب غير مسجل بنشاط في فرع هذه المجموعة (Player is not actively enrolled in the group branch)',
            details: { playerIds: outside },
          });
        }

        // One finish is one session for the academy; each group below is a section of it (owner decision 2026-12-29).
        const sheetId = dto.sheetId ?? randomUUID();
        if (dto.sheetId) {
          // The answer of the first attempt was lost: return what it saved instead of saving a second session.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sheet|${tenantId}|${sheetId}`}))`;
          const saved = await this.savedSheet(tx, tenantContext, sheetId);
          if (saved.length > 0) return { date: today, sheetId, sessions: saved };
        }

        const occurrences = await this.todayOccurrences(tx, tenantId, groups, today);
        const dayStart = zonedInstant(today, '00:00', timeZone);
        const result: QuickAttendanceFinishResponse['sessions'] = [];

        for (const group of groups) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`attendance|${tenantId}|${group.id}|${today}|quick`}))`;

          const slots = occurrences.get(group.id) ?? [];
          const closedStartTimes = new Set(
            dto.newSession
              ? (
                  await tx.attendanceSession.findMany({
                    where: { tenantId, groupId: group.id, sessionDate: day, status: 'CLOSED' },
                    select: { startTime: true },
                  })
                ).map((s) => s.startTime)
              : [],
          );
          const slot = dto.newSession
            ? pickNewSessionSlot(slots, closedStartTimes, today, timeZone, now)
            : pickOccurrence(slots, today, timeZone, now);
          // The group's session of today: the one of its timetable slot, else the one already used today. A new session
          // never touches a closed one, nor takes over the open session of another slot.
          const otherSlots = slots
            .filter((o) => !slot || o.startTime !== slot.startTime)
            .map((o) => o.startTime);
          let session = slot
            ? await tx.attendanceSession.findFirst({
                where: {
                  tenantId,
                  groupId: group.id,
                  sessionDate: day,
                  startTime: slot.startTime,
                  ...(dto.newSession ? { status: { not: 'CLOSED' as const } } : {}),
                },
              })
            : await tx.attendanceSession.findFirst({
                where: {
                  tenantId,
                  groupId: group.id,
                  sessionDate: day,
                  ...(dto.newSession
                    ? { status: { not: 'CLOSED' as const }, startTime: { notIn: otherSlots } }
                    : {}),
                },
                orderBy: { createdAt: 'desc' },
              });
          // A closed session is final (owner decision 2026-12-28): changes go through a change request.
          // One that only ended by itself still takes what was marked offline (owner decision 2026-11-29).
          if (session && session.status === 'CLOSED' && (!dto.takenAt || closedByStaff(session))) {
            throw new BadRequestException({
              code: ErrorCode.ATTENDANCE_CLOSED,
              message: `The session of ${group.name} is closed; send a change request instead`,
              details: { groupId: group.id, sessionId: session.id },
            });
          }

          const created = !session;
          if (!session) {
            const startTime = slot?.startTime ?? clockNow(timeZone, now);
            const isGroupCoach = group.coaches.some(
              (c) => c.coachUserId === tenantContext.actorUserId,
            );
            const headCoach =
              group.coaches.find((c) => c.isHeadCoach)?.coachUserId ??
              group.coaches[0]?.coachUserId;
            session = await tx.attendanceSession.create({
              data: {
                tenantId,
                branchId: group.branchId,
                groupId: group.id,
                coachUserId:
                  isCoachContext(tenantContext) || isGroupCoach
                    ? tenantContext.actorUserId
                    : (headCoach ?? null),
                sport: group.sport,
                groupName: group.name,
                sessionDate: day,
                startTime,
                endTime: slot?.endTime ?? addMinutesSameDay(startTime, UNSCHEDULED_SESSION_MINUTES),
                status: 'SCHEDULED',
              },
            });
          }

          // Roster: the group's active members plus whoever was marked into it today. A member of two groups who was
          // marked with his other group trained today, so he is not added here (nor recorded absent).
          const marked = [...marks.entries()].filter(([, m]) => m.groupId === group.id);
          const markedElsewhere = (playerId: string) => {
            const m = marks.get(playerId);
            return Boolean(m && m.groupId !== group.id);
          };
          const rosterIds = new Set([
            ...group.members.map((m) => m.playerId).filter((id) => !markedElsewhere(id)),
            ...marked.map(([id]) => id),
          ]);
          const existing = await tx.attendanceRecord.findMany({
            where: { sessionId: session.id },
          });
          const byPlayer = new Map(existing.map((r) => [r.playerId, r]));
          const missing = [...rosterIds].filter((id) => !byPlayer.has(id));
          if (missing.length > 0) {
            await tx.attendanceRecord.createMany({
              data: missing.map((playerId) => ({
                tenantId,
                sessionId: session!.id,
                playerId,
                status: 'UNMARKED' as const,
                version: 1,
              })),
            });
            const fresh = await tx.attendanceRecord.findMany({
              where: { sessionId: session.id, playerId: { in: missing } },
            });
            for (const r of fresh) byPlayer.set(r.playerId, r);
          }

          // Marked players get their mark; members left unmarked are recorded absent (owner decision 2026-12-28).
          // Written together: one update per kind of change, not one per player.
          const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
          const changes = new Map<
            string,
            { status: QuickAttendanceStatus; checkInTime?: Date | null; recordIds: string[] }
          >();
          const events: Prisma.AttendanceEventCreateManyInput[] = [];
          for (const [playerId, record] of byPlayer) {
            const mark = marks.get(playerId);
            if (record.status === 'UNMARKED' && markedElsewhere(playerId)) continue;
            const target =
              mark && mark.groupId === group.id
                ? mark.status
                : record.status === 'UNMARKED'
                  ? 'ABSENT'
                  : (record.status as QuickAttendanceStatus);
            if (target in counts) counts[target as keyof typeof counts] += 1;
            if (target === record.status) continue;
            const isPresentOrLate = target === 'PRESENT' || target === 'LATE';
            // An arrival time already recorded is kept.
            const keepsTime = isPresentOrLate && Boolean(record.checkInTime);
            const key = `${target}|${keepsTime}`;
            const change = changes.get(key) ?? {
              status: target,
              ...(keepsTime ? {} : { checkInTime: isPresentOrLate ? now : null }),
              recordIds: [],
            };
            change.recordIds.push(record.id);
            changes.set(key, change);
            events.push({
              tenantId,
              recordId: record.id,
              sessionId: session.id,
              playerId,
              actorUserId: tenantContext.actorUserId,
              previousStatus: record.status,
              newStatus: target,
              source: 'BULK_MARK',
              reason: mark ? 'Quick attendance' : 'Quick attendance: not marked, recorded absent',
            });
          }
          for (const { recordIds, ...data } of changes.values()) {
            await tx.attendanceRecord.updateMany({
              where: { tenantId, id: { in: recordIds } },
              data: {
                ...data,
                version: { increment: 1 },
                markedByUserId: tenantContext.actorUserId,
              },
            });
          }
          if (events.length > 0) await tx.attendanceEvent.createMany({ data: events });

          // Finishing closes the session for good (owner decision 2026-12-28).
          await tx.attendanceSession.update({
            where: { id: session.id },
            data: {
              status: 'CLOSED',
              sheetId,
              closedAt: new Date(),
              closedByUserId: tenantContext.actorUserId,
              qrCodeSecret: null,
              qrCodeExpiresAt: null,
            },
          });

          // What these players paid on this screen today and is in no session yet belongs to this one (2026-12-30), so
          // the session's cashier shows it. Only quick payments carry an idempotency key on a fee. A closed cashier is
          // final, so nothing is added to it.
          const cashierClosed =
            !created &&
            (await tx.sessionCashierClosing.count({ where: { sessionId: session.id } })) > 0;
          if (!cashierClosed) {
            await tx.academyFinancialTransaction.updateMany({
              where: {
                tenantId,
                playerId: { in: [...byPlayer.keys()].filter((id) => !markedElsewhere(id)) },
                sessionId: null,
                idempotencyKey: { not: null },
                type: { in: ['MEMBERSHIP_FEE', 'REGISTRATION_FEE'] },
                createdAt: { gte: dayStart },
              },
              data: { sessionId: session.id },
            });
          }

          await this.auditService.logEvent(
            {
              tenantId,
              actorUserId: tenantContext.actorUserId,
              action: created ? 'ATTENDANCE_SESSION_CREATED' : 'ATTENDANCE_QUICK_RECORDED',
              resourceType: 'AttendanceSession',
              resourceId: session.id,
              metadata: {
                source: 'QUICK_BRANCH',
                sheetId,
                groupId: group.id,
                sessionDate: today,
                startTime: session.startTime,
                marked: marked.length,
                closed: true,
                ...(dto.takenAt ? { takenOfflineAt: now.toISOString() } : {}),
                ...counts,
              },
            },
            tx,
          );

          result.push({
            sessionId: session.id,
            groupId: group.id,
            groupName: group.name,
            branchName: group.branch.name,
            startTime: session.startTime,
            endTime: session.endTime,
            created,
            canOpenSheet: !tenantContext.branchId || tenantContext.branchId === group.branchId,
            present: counts.PRESENT,
            late: counts.LATE,
            absent: counts.ABSENT,
            excused: counts.EXCUSED,
          });
        }

        result.sort(
          (a, b) =>
            a.startTime.localeCompare(b.startTime) || a.groupName.localeCompare(b.groupName),
        );
        return { date: today, sheetId, sessions: result };
      },
    );
    // Saved: the guardians are told in the background, the coach does not wait for it (owner decision 2026-12-31).
    void this.familyNotifications?.attendanceClosed(
      tenantContext,
      saved.sessions.map((s) => s.sessionId),
    );
    return saved;
  }

  /** The sections already saved under a sheet id, as finishing returned them. */
  private async savedSheet(
    tx: TenantTransactionClient,
    tenantContext: TenantContext,
    sheetId: string,
  ): Promise<QuickAttendanceFinishResponse['sessions']> {
    const rows = await tx.attendanceSession.findMany({
      where: { tenantId: tenantContext.tenantId, sheetId, groupId: { not: null } },
      include: { branch: { select: { name: true } }, records: { select: { status: true } } },
      orderBy: [{ startTime: 'asc' }, { groupName: 'asc' }],
    });
    return rows.map((s) => {
      const count = (status: string) => s.records.filter((r) => r.status === status).length;
      return {
        sessionId: s.id,
        groupId: s.groupId!,
        groupName: s.groupName,
        branchName: s.branch.name,
        startTime: s.startTime,
        endTime: s.endTime,
        created: false,
        canOpenSheet: !tenantContext.branchId || tenantContext.branchId === s.branchId,
        present: count('PRESENT'),
        late: count('LATE'),
        absent: count('ABSENT'),
        excused: count('EXCUSED'),
      };
    });
  }

  /**
   * A player card scanned on the quick attendance screen (QR merged into it, owner decision 2026-12-28): who it is and
   * whether he is late (past the academy's grace minutes after the start of his group that trains today). Nothing is
   * saved here; the mark is saved with the others on finish.
   */
  async scan(tenantContext: TenantContext, dto: QuickScanRequest): Promise<QuickScanResponse> {
    return this.prisma.withTenantTransaction(
      { tenantId: tenantContext.tenantId, actorUserId: tenantContext.actorUserId },
      async (tx) => {
        const tenantId = tenantContext.tenantId;
        const player = await tx.player.findFirst({
          where: { tenantId, qrCardCode: dto.qrCardCode.trim() },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            status: true,
            qrCardRevokedAt: true,
            enrollments: { where: { status: 'ACTIVE' }, select: { branchId: true } },
            groupMemberships: {
              where: { status: 'ACTIVE', group: { status: 'ACTIVE' } },
              select: { group: { select: { id: true, branchId: true, schedules: true } } },
            },
          },
        });
        if (!player) {
          throw new NotFoundException({
            code: ErrorCode.NOT_FOUND,
            message: 'بطاقة غير صالحة أو غير مسجلة (Invalid or unregistered QR card)',
          });
        }
        if (player.qrCardRevokedAt) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message:
              'هذه البطاقة ملغاة أو تم استبدالها (This QR card has been revoked or replaced)',
          });
        }
        if (player.status !== 'ACTIVE' || player.enrollments.length === 0) {
          throw new BadRequestException({
            code: ErrorCode.VALIDATION_FAILED,
            message: 'اللاعب غير نشط في الأكاديمية (Player is inactive or suspended)',
          });
        }

        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { timezone: true, latenessGraceMinutes: true },
        });
        const timeZone = tenant?.timezone || 'Africa/Cairo';
        const grace = tenant?.latenessGraceMinutes ?? 15;
        const today = todayIn(timeZone);
        const enrolled = new Set(player.enrollments.map((e) => e.branchId));
        const groups = player.groupMemberships
          .map((m) => m.group)
          .filter((g) => enrolled.has(g.branchId));
        const occurrences = await this.todayOccurrences(tx, tenantId, groups, today);
        const training = groups.filter((g) => (occurrences.get(g.id) ?? []).length > 0);
        const now = new Date();
        let latenessMinutes = 0;
        if (training.length === 1) {
          const slot = pickOccurrence(occurrences.get(training[0]!.id) ?? [], today, timeZone, now);
          if (slot) {
            const startsAt = zonedInstant(today, slot.startTime, timeZone).getTime();
            latenessMinutes = Math.max(0, Math.floor((now.getTime() - startsAt) / 60000));
          }
        }
        return {
          playerId: player.id,
          name: `${player.firstName} ${player.lastName}`.trim(),
          status: latenessMinutes > grace ? 'LATE' : 'PRESENT',
          latenessMinutes: latenessMinutes > grace ? latenessMinutes : 0,
        };
      },
    );
  }

  /** Today's timetable occurrences (one-off changes applied) of each group. */
  private async todayOccurrences(
    tx: TenantTransactionClient,
    tenantId: string,
    groups: Array<{
      id: string;
      schedules: Array<{
        id: string;
        dayOfWeek: number;
        startTime: string;
        endTime: string;
        location: string | null;
        status: string;
      }>;
    }>,
    today: string,
  ): Promise<Map<string, GroupOccurrence[]>> {
    const day = new Date(`${today}T00:00:00Z`);
    const changes = groups.length
      ? await tx.scheduleException.findMany({
          where: {
            tenantId,
            groupId: { in: groups.map((g) => g.id) },
            OR: [{ originalDate: day }, { sessionDate: day }],
          },
          select: TIMETABLE_CHANGE_SELECT,
        })
      : [];
    const out = new Map<string, GroupOccurrence[]>();
    for (const g of groups) {
      out.set(
        g.id,
        buildGroupCalendar(
          g.schedules.map((s) => ({ ...s, status: s.status as 'ACTIVE' | 'INACTIVE' })),
          changes
            .filter((c) => c.groupId === g.id)
            .map((c) => ({
              id: c.id,
              kind: c.kind,
              scheduleId: c.scheduleId,
              originalDate: c.originalDate ? formatDay(c.originalDate.getTime()) : null,
              sessionDate: c.sessionDate ? formatDay(c.sessionDate.getTime()) : null,
              startTime: c.startTime,
              endTime: c.endTime,
              location: c.location,
              reason: c.reason,
            })),
          today,
          today,
        ).filter((o) => TAKES_ATTENDANCE.has(o.status)),
      );
    }
    return out;
  }

  private async timeZone(tx: TenantTransactionClient, tenantId: string): Promise<string> {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    return tenant?.timezone || 'Africa/Cairo';
  }
}
