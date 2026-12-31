import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  accountNotifications,
  ErrorCode,
  EXPENSE_PARTIES,
  EXPENSE_PARTY_ROLE,
  isStaffParty,
  type ApproveExpenseRequest,
  type ExpenseItem,
  type ExpenseListResponse,
  type ExpenseParty,
  type FinancialTransactionItem,
  type PlayerChargesResponse,
  type RejectExpenseRequest,
  type TenantContext,
} from '@academy/shared';
import type {
  ExpenseQuerySchema,
  RecordExpenseRequestSchema,
  RepayExpenseRequestSchema,
} from '@academy/shared';
import type { z } from 'zod';
import type { Prisma, TenantTransactionClient } from '@academy/database';
import { money } from '../../common/money';
import { zonedInstant } from '../attendance/attendance-window';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { FamilyNotificationsService } from '../notifications/family-notifications.service';
import { NotificationsService } from '../notifications/notifications.service';
import { academyCurrency, FinanceService, generateReceiptNumber } from './finance.service';
import {
  chargesOwed,
  PLAYER_CHARGE_WHERE,
  REPAYMENTS,
  repaidOf,
  toPlayerCharge,
} from './player-charges';

type RecordExpense = z.output<typeof RecordExpenseRequestSchema>;
type RepayExpense = z.output<typeof RepayExpenseRequestSchema>;
type ExpenseFilter = z.output<typeof ExpenseQuerySchema>;

const EXPENSE_INCLUDE = {
  branch: { select: { name: true } },
  player: { select: { firstName: true, lastName: true, userId: true } },
  staffUser: { select: { name: true } },
  recordedByUser: { select: { name: true } },
  approvedByUser: { select: { name: true } },
  repayments: REPAYMENTS,
} satisfies Prisma.AcademyFinancialTransactionInclude;
type ExpenseRow = Prisma.AcademyFinancialTransactionGetPayload<{ include: typeof EXPENSE_INCLUDE }>;

/** Where a person reads his own account. */
const MY_ACCOUNT = '/account/statement';

/**
 * Expenses and who they are for (owner decisions 2026-12-31), recorded from quick attendance or the finance page. The
 * owner's and the admins' count at once; a coach's waits for the owner and counts nowhere until then. An expense for a
 * player is his debt until he pays it back; for staff, whoever records it says whether it is taken from their pay.
 */
@Injectable()
export class ExpensesService {
  private readonly logger = new Logger(ExpensesService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(FinanceService) private readonly finance: FinanceService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
    @Optional()
    @Inject(FamilyNotificationsService)
    private readonly family?: FamilyNotificationsService,
  ) {}

  async record(ctx: TenantContext, dto: RecordExpense): Promise<ExpenseItem> {
    const needsApproval = ctx.role === 'COACH';
    const { row, created } = await this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      await lock(tx, `expense|${tenantId}|${dto.idempotencyKey}`);
      const already = await tx.academyFinancialTransaction.findFirst({
        where: { tenantId, idempotencyKey: dto.idempotencyKey },
        include: EXPENSE_INCLUDE,
      });
      if (already) {
        // The answer of the first attempt was lost: the same expense, never a second one.
        const same =
          already.type === 'SESSION_EXPENSE' &&
          already.recordedByUserId === ctx.actorUserId &&
          money(already.amount) === money(dto.amount);
        if (!same) throw badRequest('This idempotency key was used for something else');
        return { row: already, created: false };
      }

      const personBranch = await this.checkPerson(tx, tenantId, dto);
      const branchId = await this.expenseBranch(
        tx,
        tenantId,
        dto.branchId,
        personBranch ?? ctx.branchId,
      );
      const now = new Date();
      const saved = await tx.academyFinancialTransaction.create({
        data: {
          tenantId,
          branchId,
          recordedByUserId: ctx.actorUserId,
          type: 'SESSION_EXPENSE',
          expenseParty: dto.party,
          playerId: dto.playerId ?? null,
          staffUserId: dto.staffUserId ?? null,
          chargedToPerson:
            dto.party === 'PLAYER' || (isStaffParty(dto.party) && Boolean(dto.chargedToPerson)),
          amount: money(dto.amount),
          currency: await academyCurrency(tx, tenantId),
          paymentMethod: dto.paymentMethod,
          status: needsApproval ? 'PENDING' : 'COMPLETED',
          approvedByUserId: needsApproval ? null : ctx.actorUserId,
          approvedAt: needsApproval ? null : now,
          receiptNumber: generateReceiptNumber('EXP', now),
          notes: dto.notes,
          idempotencyKey: dto.idempotencyKey,
        },
        include: EXPENSE_INCLUDE,
      });
      await this.audit.logEvent(
        {
          tenantId,
          actorUserId: ctx.actorUserId,
          action: needsApproval ? 'EXPENSE_SUBMITTED' : 'EXPENSE_RECORDED',
          resourceType: 'AcademyFinancialTransaction',
          resourceId: saved.id,
          metadata: {
            party: dto.party,
            playerId: dto.playerId,
            staffUserId: dto.staffUserId,
            chargedToPerson: saved.chargedToPerson,
            amount: money(dto.amount),
            reason: dto.notes,
          },
        },
        tx,
      );
      return { row: saved, created: true };
    });
    if (created) void (needsApproval ? this.tellOwners(ctx, row) : this.tellPerson(ctx, row));
    return toExpenseItem(row);
  }

  async list(ctx: TenantContext, filter: ExpenseFilter): Promise<ExpenseListResponse> {
    return this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { timezone: true, currency: true },
      });
      const timeZone = tenant?.timezone || 'Africa/Cairo';
      const createdAt = {
        ...(filter.from ? { gte: zonedInstant(filter.from, '00:00', timeZone) } : {}),
        ...(filter.to ? { lt: zonedInstant(nextDay(filter.to), '00:00', timeZone) } : {}),
      };
      const base = { tenantId, type: 'SESSION_EXPENSE' as const };
      const where: Prisma.AcademyFinancialTransactionWhereInput = {
        ...base,
        createdAt,
        ...partyFilter(filter.party),
        ...(filter.status ? { status: filter.status } : {}),
      };
      const [rows, count, sums, pendingCount, owed] = await Promise.all([
        tx.academyFinancialTransaction.findMany({
          where,
          include: EXPENSE_INCLUDE,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: filter.limit,
          skip: filter.offset,
        }),
        tx.academyFinancialTransaction.count({ where }),
        tx.academyFinancialTransaction.groupBy({
          by: ['expenseParty'],
          where: { ...base, createdAt, status: 'COMPLETED' },
          _sum: { amount: true },
        }),
        tx.academyFinancialTransaction.count({ where: { ...base, status: 'PENDING' } }),
        chargesOwed(tx, tenantId),
      ]);
      const totals = Object.fromEntries(EXPENSE_PARTIES.map((p) => [p, 0])) as Record<
        ExpenseParty,
        number
      >;
      for (const s of sums) {
        const party = s.expenseParty ?? 'GENERAL';
        totals[party] = money(totals[party] + money(s._sum.amount));
      }
      return {
        currency: tenant?.currency ?? 'EGP',
        items: rows.map(toExpenseItem),
        count,
        totals,
        total: money(Object.values(totals).reduce((a, b) => a + b, 0)),
        pendingCount,
        owedByPlayers: money([...owed.values()].reduce((a, b) => a + b, 0)),
      };
    });
  }

  /** The latest expenses a person recorded, whatever became of them. */
  async recordedBy(tx: TenantTransactionClient, ctx: TenantContext): Promise<ExpenseItem[]> {
    const rows = await tx.academyFinancialTransaction.findMany({
      where: {
        tenantId: ctx.tenantId,
        type: 'SESSION_EXPENSE',
        recordedByUserId: ctx.actorUserId,
      },
      include: EXPENSE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return rows.map(toExpenseItem);
  }

  async approve(
    ctx: TenantContext,
    id: string,
    dto: ApproveExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    const item = await this.finance.approveSessionExpense(ctx, id, dto);
    // Only now does it count on the person's account.
    if (item.expenseParty) void this.tellPersonOf(ctx, id);
    return item;
  }

  reject(
    ctx: TenantContext,
    id: string,
    dto: RejectExpenseRequest,
  ): Promise<FinancialTransactionItem> {
    return this.finance.rejectSessionExpense(ctx, id, dto);
  }

  /** The expenses on a player's account, newest first. */
  async playerCharges(ctx: TenantContext, playerId: string): Promise<PlayerChargesResponse> {
    return this.inAcademy(ctx, (tx) => this.readCharges(tx, ctx.tenantId, playerId));
  }

  /** A player pays back (part of) an expense on his account; never more than what is left of it. */
  async repay(ctx: TenantContext, id: string, dto: RepayExpense): Promise<PlayerChargesResponse> {
    return this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      await lock(tx, `expense|${tenantId}|${id}`);
      const expense = await tx.academyFinancialTransaction.findFirst({
        where: { ...PLAYER_CHARGE_WHERE, tenantId, id, playerId: { not: null } },
        include: { repayments: REPAYMENTS },
      });
      if (!expense?.playerId) {
        throw new NotFoundException({
          code: ErrorCode.NOT_FOUND,
          message: 'No approved player expense with this id',
        });
      }
      const already = await tx.academyFinancialTransaction.findFirst({
        where: { tenantId, idempotencyKey: dto.idempotencyKey },
        select: { settlesTransactionId: true },
      });
      if (already) {
        if (already.settlesTransactionId !== id)
          throw badRequest('This idempotency key was used for something else');
        return this.readCharges(tx, tenantId, expense.playerId);
      }
      const left = toPlayerCharge(expense).outstanding;
      if (money(dto.amount) > left) {
        throw badRequest(
          `المبلغ أكبر من الباقي: ${left} (The amount is more than what is left of this expense)`,
          { outstanding: left },
        );
      }
      const now = new Date();
      const saved = await tx.academyFinancialTransaction.create({
        data: {
          tenantId,
          branchId: expense.branchId,
          playerId: expense.playerId,
          recordedByUserId: ctx.actorUserId,
          type: 'EXPENSE_REPAYMENT',
          settlesTransactionId: id,
          amount: money(dto.amount),
          currency: expense.currency,
          paymentMethod: dto.paymentMethod,
          status: 'COMPLETED',
          receiptNumber: generateReceiptNumber('REC', now),
          notes: expense.notes,
          idempotencyKey: dto.idempotencyKey,
        },
      });
      await this.audit.logEvent(
        {
          tenantId,
          actorUserId: ctx.actorUserId,
          action: 'EXPENSE_REPAID',
          resourceType: 'AcademyFinancialTransaction',
          resourceId: saved.id,
          metadata: { expenseId: id, playerId: expense.playerId, amount: money(dto.amount) },
        },
        tx,
      );
      return this.readCharges(tx, tenantId, expense.playerId);
    });
  }

  private async readCharges(
    tx: TenantTransactionClient,
    tenantId: string,
    playerId: string,
  ): Promise<PlayerChargesResponse> {
    const rows = await tx.academyFinancialTransaction.findMany({
      where: { ...PLAYER_CHARGE_WHERE, tenantId, playerId },
      include: { repayments: REPAYMENTS },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    const items = rows.map(toPlayerCharge);
    return {
      playerId,
      currency: await academyCurrency(tx, tenantId),
      outstanding: money(items.reduce((n, i) => n + i.outstanding, 0)),
      items,
    };
  }

  /** The person belongs to this academy, in the role chosen. Returns his branch, if he has one. */
  private async checkPerson(
    tx: TenantTransactionClient,
    tenantId: string,
    dto: RecordExpense,
  ): Promise<string | null> {
    if (dto.party === 'PLAYER') {
      const player = await tx.player.findFirst({
        where: { tenantId, id: dto.playerId },
        select: {
          enrollments: {
            orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
            take: 1,
            select: { branchId: true },
          },
        },
      });
      if (!player) {
        throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Player not found' });
      }
      return player.enrollments[0]?.branchId ?? null;
    }
    if (!isStaffParty(dto.party)) return null;
    const member = await tx.tenantMembership.findFirst({
      where: {
        tenantId,
        userId: dto.staffUserId,
        status: 'ACTIVE',
        role: EXPENSE_PARTY_ROLE[dto.party],
      },
      select: { branchId: true },
    });
    if (!member) {
      throw badRequest('The person chosen does not work in this academy with that role');
    }
    return member.branchId;
  }

  /** The branch chosen, else the person's (or the recorder's), else the academy's first. */
  private async expenseBranch(
    tx: TenantTransactionClient,
    tenantId: string,
    chosen: string | undefined,
    fallback: string | null | undefined,
  ): Promise<string> {
    const branches = await tx.branch.findMany({
      where: { tenantId, status: 'ACTIVE' },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (chosen && !branches.some((b) => b.id === chosen)) {
      throw badRequest('The branch is not an active branch of this academy');
    }
    const id = chosen ?? branches.find((b) => b.id === fallback)?.id ?? branches[0]?.id;
    if (!id) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'The academy has no active branch to record the expense in',
      });
    }
    return id;
  }

  private async tellPersonOf(ctx: TenantContext, id: string): Promise<void> {
    try {
      const row = await this.inAcademy(ctx, (tx) =>
        tx.academyFinancialTransaction.findFirst({
          where: { tenantId: ctx.tenantId, id },
          include: EXPENSE_INCLUDE,
        }),
      );
      if (row) await this.tellPerson(ctx, row);
    } catch (err) {
      this.logger.warn(`Expense notification failed: ${(err as Error)?.message}`);
    }
  }

  /** It shows on the person's account at once, and he is told (owner request 2026-12-31). Never fails the expense. */
  private async tellPerson(ctx: TenantContext, row: ExpenseRow): Promise<void> {
    const value = { amount: money(row.amount), currency: row.currency, notes: row.notes ?? '' };
    if (row.staffUserId) {
      if (row.staffUserId === ctx.actorUserId) return;
      const text = row.chargedToPerson
        ? accountNotifications.charged(value)
        : accountNotifications.forYou(value);
      await this.notify(ctx, row.staffUserId, text, MY_ACCOUNT);
      return;
    }
    if (!row.playerId || !row.player) return;
    const text = accountNotifications.playerCharged({
      ...value,
      playerName: `${row.player.firstName} ${row.player.lastName}`.trim(),
    });
    await this.family?.tell(ctx, 'player expense', () =>
      Promise.resolve([
        { playerId: row.playerId!, type: 'SUBSCRIPTION', key: `expense:${row.id}`, ...text },
      ]),
    );
    if (row.player.userId) await this.notify(ctx, row.player.userId, text, '/player');
  }

  private async tellOwners(ctx: TenantContext, row: ExpenseRow): Promise<void> {
    try {
      const owners = await this.inAcademy(ctx, (tx) =>
        tx.tenantMembership.findMany({
          where: { tenantId: ctx.tenantId, role: 'OWNER', status: 'ACTIVE' },
          select: { userId: true },
        }),
      );
      const text = accountNotifications.pending({
        amount: money(row.amount),
        currency: row.currency,
        notes: row.notes ?? '',
        by: row.recordedByUser.name,
      });
      for (const { userId } of owners)
        await this.notify(ctx, userId, text, '/finance?tab=expenses');
    } catch (err) {
      this.logger.warn(`Expense notification failed: ${(err as Error)?.message}`);
    }
  }

  private async notify(
    ctx: TenantContext,
    userId: string,
    text: { title: string; body: string },
    href: string,
  ): Promise<void> {
    try {
      await this.notifications?.createNotification({
        userId,
        senderUserId: ctx.actorUserId,
        tenantId: ctx.tenantId,
        type: 'EXPENSE_APPROVAL',
        ...text,
        href,
      });
    } catch (err) {
      this.logger.warn(`Expense notification failed: ${(err as Error)?.message}`);
    }
  }

  private inAcademy<T>(
    ctx: TenantContext,
    work: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.withTenantTransaction(
      { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId },
      work,
    );
  }
}

export function assertAcademyMember(ctx: TenantContext): void {
  if (ctx.platformView || !ctx.role) {
    throw new ForbiddenException({
      code: ErrorCode.FORBIDDEN,
      message: 'Only the staff of an academy have an account in it',
    });
  }
}

export async function lock(tx: TenantTransactionClient, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}

export function badRequest(
  message: string,
  details?: Record<string, unknown>,
): BadRequestException {
  return new BadRequestException({ code: ErrorCode.VALIDATION_FAILED, message, details });
}

/** Expenses from before 2026-12-31 name nobody: they are general ones. */
function partyFilter(
  party: ExpenseParty | undefined,
): Prisma.AcademyFinancialTransactionWhereInput {
  if (!party) return {};
  return party === 'GENERAL'
    ? { OR: [{ expenseParty: 'GENERAL' }, { expenseParty: null }] }
    : { expenseParty: party };
}

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function toExpenseItem(t: ExpenseRow): ExpenseItem {
  const onPlayer = Boolean(t.playerId) && t.chargedToPerson;
  const repaid = onPlayer ? repaidOf(t) : 0;
  return {
    id: t.id,
    createdAt: t.createdAt.toISOString(),
    party: t.expenseParty ?? 'GENERAL',
    playerId: t.playerId,
    staffUserId: t.staffUserId,
    personName: t.player
      ? `${t.player.firstName} ${t.player.lastName}`.trim()
      : (t.staffUser?.name ?? null),
    chargedToPerson: t.chargedToPerson,
    amount: money(t.amount),
    currency: t.currency,
    paymentMethod: t.paymentMethod,
    status: t.status,
    notes: t.notes,
    receiptNumber: t.receiptNumber,
    branchName: t.branch.name,
    recordedByUserId: t.recordedByUserId,
    recordedByName: t.recordedByUser.name,
    approvedByName: t.approvedByUser?.name ?? null,
    rejectionReason: t.rejectionReason,
    repaid,
    outstanding:
      onPlayer && t.status === 'COMPLETED' ? money(Math.max(0, money(t.amount) - repaid)) : 0,
  };
}
