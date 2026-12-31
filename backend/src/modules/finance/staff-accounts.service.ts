import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  accountNotifications,
  ErrorCode,
  EXPENSE_PARTY_ROLE,
  type MyAccountResponse,
  type PayStaffRequestSchema,
  type SetStaffSalaryRequest,
  type StaffAccountItem,
  type StaffAccountsResponse,
  type StaffExpenseParty,
  type StaffStatement,
  type StatementQuery,
  type TenantContext,
  type TenantRole,
  type VoidStaffEntryRequest,
} from '@academy/shared';
import type { z } from 'zod';
import type { TenantTransactionClient } from '@academy/database';
import { money, moneyOrNull } from '../../common/money';
import { todayIn } from '../attendance/attendance-window';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { assertAcademyMember, badRequest, ExpensesService, lock } from './expenses.service';
import { academyCurrency, generateReceiptNumber } from './finance.service';
import { staffLines, statementPeriod } from './staff-statement';

type PayStaff = z.output<typeof PayStaffRequestSchema>;

const ON_ACCOUNT = {
  status: 'COMPLETED' as const,
  OR: [{ type: 'STAFF_PAYMENT' as const }, { type: 'SESSION_EXPENSE' as const }],
};

/**
 * Staff accounts (owner decision 2026-12-31): the salary of a month, bonuses and deductions, expenses on the person's
 * account, and the money he received. The owner records and sees everyone's; everybody else sees only his own, which
 * the database enforces for salaries too. The balance is always added up from the rows.
 */
@Injectable()
export class StaffAccountsService {
  private readonly logger = new Logger(StaffAccountsService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ExpensesService) private readonly expenses: ExpensesService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
  ) {}

  async list(ctx: TenantContext): Promise<StaffAccountsResponse> {
    return this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      const [tenant, members, salaries, entries, lastSalaries, ledger] = await Promise.all([
        tx.tenant.findUnique({
          where: { id: tenantId },
          select: { currency: true, timezone: true },
        }),
        tx.tenantMembership.findMany({
          where: { tenantId, status: { not: 'INVITED' } },
          select: { userId: true, role: true, status: true, user: { select: { name: true } } },
        }),
        tx.staffSalary.findMany({ where: { tenantId } }),
        tx.staffAccountEntry.groupBy({
          by: ['userId', 'kind'],
          where: { tenantId, voidedAt: null },
          _sum: { amount: true },
        }),
        tx.staffAccountEntry.groupBy({
          by: ['userId'],
          where: { tenantId, voidedAt: null, kind: 'SALARY' },
          _max: { month: true },
        }),
        tx.academyFinancialTransaction.groupBy({
          by: ['staffUserId', 'type'],
          where: {
            tenantId,
            status: 'COMPLETED',
            staffUserId: { not: null },
            OR: [{ type: 'STAFF_PAYMENT' }, { type: 'SESSION_EXPENSE', chargedToPerson: true }],
          },
          _sum: { amount: true },
          _max: { createdAt: true },
        }),
      ]);
      const balances = new Map<string, number>();
      const add = (id: string, amount: number) =>
        balances.set(id, money((balances.get(id) ?? 0) + amount));
      for (const e of entries) {
        add(e.userId, (e.kind === 'DEDUCTION' ? -1 : 1) * money(e._sum.amount));
      }
      for (const t of ledger) add(t.staffUserId!, -money(t._sum.amount));
      const salaryOf = new Map(salaries.map((s) => [s.userId, money(s.monthlyAmount)]));
      const monthOf = new Map(lastSalaries.map((s) => [s.userId, s._max.month]));
      const paidAt = new Map(
        ledger
          .filter((t) => t.type === 'STAFF_PAYMENT')
          .map((t) => [t.staffUserId!, t._max.createdAt]),
      );
      const items = members
        // Someone who left stays listed while something is still open between them.
        .filter((m) => m.status === 'ACTIVE' || (balances.get(m.userId) ?? 0) !== 0)
        .map((m): StaffAccountItem => ({
          userId: m.userId,
          name: m.user.name,
          role: m.role as TenantRole,
          isActive: m.status === 'ACTIVE',
          monthlySalary: salaryOf.get(m.userId) ?? null,
          balance: balances.get(m.userId) ?? 0,
          lastSalaryMonth: monthOf.get(m.userId)?.toISOString().slice(0, 7) ?? null,
          lastPaidAt: paidAt.get(m.userId)?.toISOString() ?? null,
        }))
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
      return {
        currency: tenant?.currency ?? 'EGP',
        currentMonth: todayIn(tenant?.timezone).slice(0, 7),
        items,
      };
    });
  }

  async statement(
    ctx: TenantContext,
    userId: string,
    period: StatementQuery = {},
  ): Promise<StaffStatement> {
    return this.inAcademy(ctx, (tx) => this.readStatement(tx, ctx.tenantId, userId, period));
  }

  /** The signed-in member's own account: no permission is needed, and no other account can be asked for. */
  async mine(ctx: TenantContext, period: StatementQuery): Promise<MyAccountResponse> {
    assertAcademyMember(ctx);
    return this.inAcademy(ctx, async (tx) => ({
      statement: await this.readStatement(tx, ctx.tenantId, ctx.actorUserId, period),
      recordedExpenses: await this.expenses.recordedBy(tx, ctx),
    }));
  }

  async setSalary(
    ctx: TenantContext,
    userId: string,
    { monthlySalary }: SetStaffSalaryRequest,
  ): Promise<StaffStatement> {
    return this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      await this.member(tx, tenantId, userId);
      if (monthlySalary === null) {
        await tx.staffSalary.deleteMany({ where: { tenantId, userId } });
      } else {
        const data = { monthlyAmount: money(monthlySalary), updatedByUserId: ctx.actorUserId };
        await tx.staffSalary.upsert({
          where: { tenantId_userId: { tenantId, userId } },
          create: { tenantId, userId, ...data },
          update: data,
        });
      }
      await this.log(tx, ctx, 'STAFF_SALARY_SET', userId, { monthlySalary });
      return this.readStatement(tx, tenantId, userId);
    });
  }

  /** Pay day. Nobody is paid more than the academy owes him; money given in advance is an expense on his account. */
  async pay(ctx: TenantContext, userId: string, dto: PayStaff): Promise<StaffStatement> {
    const { statement, currency, isNew } = await this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      const member = await this.member(tx, tenantId, userId);
      await lock(tx, `staff|${tenantId}|${userId}`);
      const key = { tenantId, idempotencyKey: dto.idempotencyKey };
      const [entry, payment] = await Promise.all([
        tx.staffAccountEntry.findFirst({ where: key, select: { userId: true } }),
        tx.academyFinancialTransaction.findFirst({ where: key, select: { staffUserId: true } }),
      ]);
      const currencyCode = await academyCurrency(tx, tenantId);
      if (entry || payment) {
        if ((entry?.userId ?? payment?.staffUserId) !== userId)
          throw badRequest('This idempotency key was used for something else');
        return {
          statement: await this.readStatement(tx, tenantId, userId),
          currency: currencyCode,
          isNew: false,
        };
      }

      const month = new Date(`${dto.month}-01T00:00:00Z`);
      if (dto.salary > 0) {
        const recorded = await tx.staffAccountEntry.count({
          where: { tenantId, userId, month, kind: 'SALARY', voidedAt: null },
        });
        if (recorded > 0) {
          throw new ConflictException({
            code: ErrorCode.CONFLICT,
            message: `مرتب شهر ${dto.month} متسجل قبل كده (The salary of ${dto.month} is already recorded)`,
          });
        }
      }
      const accruals = (
        [
          ['SALARY', dto.salary],
          ['BONUS', dto.bonus],
          ['DEDUCTION', dto.deduction],
        ] as const
      ).filter(([, amount]) => amount > 0);
      if (accruals.length > 0) {
        await tx.staffAccountEntry.createMany({
          data: accruals.map(([kind, amount]) => ({
            tenantId,
            userId,
            kind,
            amount: money(amount),
            month,
            note: dto.note || null,
            recordedByUserId: ctx.actorUserId,
            idempotencyKey: dto.idempotencyKey,
          })),
        });
      }
      if (dto.paid > 0) {
        const owed = (await this.readStatement(tx, tenantId, userId)).balance;
        if (money(dto.paid) > owed) {
          throw badRequest(
            `المبلغ أكبر من المستحق: ${Math.max(0, owed)}. لو سلفة، سجّلها مصروف على حسابه (More than he is owed; record an advance as an expense on his account)`,
            { balance: owed },
          );
        }
        await tx.academyFinancialTransaction.create({
          data: {
            tenantId,
            branchId: await this.payBranch(tx, tenantId, member.branchId),
            staffUserId: userId,
            expenseParty: partyOf(member.role as TenantRole),
            recordedByUserId: ctx.actorUserId,
            type: 'STAFF_PAYMENT',
            amount: money(dto.paid),
            currency: currencyCode,
            paymentMethod: dto.paymentMethod,
            status: 'COMPLETED',
            receiptNumber: generateReceiptNumber('EXP'),
            notes: dto.note || null,
            idempotencyKey: dto.idempotencyKey,
          },
        });
      }
      await this.log(tx, ctx, 'STAFF_PAY_RECORDED', userId, {
        month: dto.month,
        salary: dto.salary,
        bonus: dto.bonus,
        deduction: dto.deduction,
        paid: dto.paid,
      });
      return {
        statement: await this.readStatement(tx, tenantId, userId),
        currency: currencyCode,
        isNew: true,
      };
    });
    if (isNew && dto.paid > 0 && userId !== ctx.actorUserId) {
      void this.notifications
        ?.createNotification({
          userId,
          senderUserId: ctx.actorUserId,
          tenantId: ctx.tenantId,
          type: 'EXPENSE_APPROVAL',
          ...accountNotifications.paid({ amount: money(dto.paid), currency }),
          href: '/account/statement',
        })
        .catch((err: unknown) =>
          this.logger.warn(`Pay notification failed: ${(err as Error)?.message}`),
        );
    }
    return statement;
  }

  /** A salary, bonus or deduction recorded by mistake. Money already handed over is reversed in the ledger. */
  async voidEntry(
    ctx: TenantContext,
    entryId: string,
    dto: VoidStaffEntryRequest,
  ): Promise<StaffStatement> {
    return this.inAcademy(ctx, async (tx) => {
      const tenantId = ctx.tenantId;
      const entry = await tx.staffAccountEntry.findFirst({
        where: { tenantId, id: entryId, voidedAt: null },
        select: { userId: true, kind: true, amount: true },
      });
      if (!entry) {
        throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Entry not found' });
      }
      await tx.staffAccountEntry.updateMany({
        where: { tenantId, id: entryId, voidedAt: null },
        data: { voidedAt: new Date(), voidedByUserId: ctx.actorUserId, voidReason: dto.reason },
      });
      await this.log(tx, ctx, 'STAFF_ENTRY_VOIDED', entry.userId, {
        entryId,
        kind: entry.kind,
        amount: money(entry.amount),
        reason: dto.reason,
      });
      return this.readStatement(tx, tenantId, entry.userId);
    });
  }

  private async readStatement(
    tx: TenantTransactionClient,
    tenantId: string,
    userId: string,
    period: StatementQuery = {},
  ): Promise<StaffStatement> {
    const member = await this.member(tx, tenantId, userId);
    const [tenant, salary, entries, ledger] = await Promise.all([
      tx.tenant.findUnique({
        where: { id: tenantId },
        select: { currency: true, timezone: true },
      }),
      tx.staffSalary.findUnique({ where: { tenantId_userId: { tenantId, userId } } }),
      tx.staffAccountEntry.findMany({
        where: { tenantId, userId, voidedAt: null },
        select: {
          id: true,
          kind: true,
          amount: true,
          month: true,
          note: true,
          createdAt: true,
          recordedBy: { select: { name: true } },
        },
      }),
      tx.academyFinancialTransaction.findMany({
        where: { tenantId, staffUserId: userId, ...ON_ACCOUNT },
        select: {
          id: true,
          type: true,
          chargedToPerson: true,
          amount: true,
          notes: true,
          paymentMethod: true,
          receiptNumber: true,
          createdAt: true,
          recordedByUser: { select: { name: true } },
        },
      }),
    ]);
    return {
      userId,
      name: member.user.name,
      role: member.role as TenantRole,
      currency: tenant?.currency ?? 'EGP',
      monthlySalary: moneyOrNull(salary?.monthlyAmount),
      ...statementPeriod(staffLines(entries, ledger), period, (iso) =>
        todayIn(tenant?.timezone, new Date(iso)),
      ),
    };
  }

  /** The person's membership; one who left keeps his account, so what is owed to him can still be paid. */
  private async member(tx: TenantTransactionClient, tenantId: string, userId: string) {
    const member = await tx.tenantMembership.findFirst({
      where: { tenantId, userId, status: { not: 'INVITED' } },
      select: { role: true, branchId: true, user: { select: { name: true } } },
    });
    if (!member) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Member not found' });
    }
    return member;
  }

  private async payBranch(
    tx: TenantTransactionClient,
    tenantId: string,
    own: string | null,
  ): Promise<string> {
    if (own) return own;
    const first = await tx.branch.findFirst({
      where: { tenantId },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    if (!first) throw badRequest('The academy has no branch to record the payment in');
    return first.id;
  }

  private log(
    tx: TenantTransactionClient,
    ctx: TenantContext,
    action: string,
    userId: string,
    metadata: Record<string, unknown>,
  ): Promise<unknown> {
    return this.audit.logEvent(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.actorUserId,
        action,
        resourceType: 'StaffAccount',
        resourceId: userId,
        metadata,
      },
      tx,
    );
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

function partyOf(role: TenantRole): StaffExpenseParty {
  const found = Object.entries(EXPENSE_PARTY_ROLE).find(([, r]) => r === role);
  return (found?.[0] as StaffExpenseParty | undefined) ?? 'ADMIN';
}
