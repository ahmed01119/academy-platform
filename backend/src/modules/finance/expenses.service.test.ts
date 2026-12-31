import { describe, expect, it, vi } from 'vitest';
import {
  PayStaffRequestSchema,
  RecordExpenseRequestSchema,
  RepayExpenseRequestSchema,
  type TenantContext,
} from '@academy/shared';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../database/prisma.service';
import type { FamilyNotificationsService } from '../notifications/family-notifications.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { ExpensesService } from './expenses.service';
import type { FinanceService } from './finance.service';
import { StaffAccountsService } from './staff-accounts.service';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [TENANT, OWNER, COACH, PLAYER, BRANCH, OTHER_BRANCH, KEY] = [1, 2, 3, 4, 5, 6, 7].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const as = (role: TenantContext['role'], actorUserId = OWNER): TenantContext => ({
  tenantId: TENANT,
  actorUserId,
  role,
  locale: 'ar',
});

function setup() {
  const saved = (data: Record<string, unknown>) => ({
    id: id(99),
    createdAt: new Date('2026-12-31T10:00:00Z'),
    branch: { name: 'Main' },
    player: data.playerId ? { firstName: 'Omar', lastName: 'Ali', userId: null } : null,
    staffUser: data.staffUserId ? { name: 'Coach' } : null,
    recordedByUser: { name: 'Recorder' },
    approvedByUser: null,
    rejectionReason: null,
    repayments: [],
    ...data,
  });
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn().mockResolvedValue([]),
    tenant: {
      findUnique: vi.fn().mockResolvedValue({ currency: 'EGP', timezone: 'Africa/Cairo' }),
    },
    branch: {
      findMany: vi.fn().mockResolvedValue([{ id: BRANCH }, { id: OTHER_BRANCH }]),
      findFirst: vi.fn().mockResolvedValue({ id: BRANCH }),
    },
    player: {
      findFirst: vi.fn().mockResolvedValue({ enrollments: [{ branchId: OTHER_BRANCH }] }),
    },
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue({
        role: 'COACH',
        branchId: OTHER_BRANCH,
        user: { name: 'Coach' },
      }),
      findMany: vi.fn().mockResolvedValue([{ userId: OWNER }]),
    },
    academyFinancialTransaction: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve(saved(data))),
    },
    staffAccountEntry: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      createMany: vi.fn().mockResolvedValue({}),
    },
    staffSalary: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  const prisma = { withTenantTransaction: vi.fn((_c, fn) => fn(tx)) } as unknown as PrismaService;
  const audit = { logEvent: vi.fn() } as unknown as AuditService;
  const createNotification = vi.fn().mockResolvedValue({ id: 'n' });
  const notifications = { createNotification } as unknown as NotificationsService;
  const tell = vi.fn().mockResolvedValue(1);
  const expenses = new ExpensesService(prisma, audit, {} as FinanceService, notifications, {
    tell,
  } as unknown as FamilyNotificationsService);
  const accounts = new StaffAccountsService(prisma, audit, expenses, notifications);
  return { tx, expenses, accounts, createNotification, tell };
}
const expense = (over: Record<string, unknown>) =>
  RecordExpenseRequestSchema.parse({ amount: 200, notes: 'Kit', idempotencyKey: KEY, ...over });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('recording an expense (owner decisions 2026-12-31)', () => {
  it("counts at once for the owner and the admins; a player's is his debt, in his branch, and his family hears", async () => {
    for (const role of ['OWNER', 'MANAGER'] as const) {
      const { tx, expenses, tell } = setup();
      const item = await expenses.record(
        as(role),
        expense({ party: 'PLAYER', playerId: PLAYER, chargedToPerson: false }),
      );
      expect(tx.academyFinancialTransaction.create.mock.calls[0]![0].data).toMatchObject({
        type: 'SESSION_EXPENSE',
        status: 'COMPLETED',
        expenseParty: 'PLAYER',
        chargedToPerson: true,
        branchId: OTHER_BRANCH,
        approvedByUserId: OWNER,
      });
      expect(item).toMatchObject({ personName: 'Omar Ali', outstanding: 200, repaid: 0 });
      await flush();
      expect(tell).toHaveBeenCalledTimes(1);
    }
  });

  it("a coach's waits for the owner: the owner is told, the person is not yet", async () => {
    const { tx, expenses, createNotification, tell } = setup();
    const item = await expenses.record(
      as('COACH', COACH),
      expense({ party: 'PLAYER', playerId: PLAYER }),
    );
    expect(tx.academyFinancialTransaction.create.mock.calls[0]![0].data).toMatchObject({
      status: 'PENDING',
      approvedByUserId: null,
    });
    expect(item.outstanding).toBe(0);
    await flush();
    expect(createNotification.mock.calls.map(([n]) => [n.userId, n.href])).toEqual([
      [OWNER, '/finance?tab=expenses'],
    ]);
    expect(tell).not.toHaveBeenCalled();
  });

  it('for staff it follows the choice made, and the person is told which', async () => {
    for (const [chargedToPerson, title] of [
      [true, 'Expense on your account'],
      [false, 'Expense recorded for you'],
    ] as const) {
      const { tx, expenses, createNotification } = setup();
      await expenses.record(
        as('MANAGER'),
        expense({ party: 'COACH', staffUserId: COACH, chargedToPerson }),
      );
      expect(tx.academyFinancialTransaction.create.mock.calls[0]![0].data).toMatchObject({
        chargedToPerson,
        staffUserId: COACH,
      });
      await flush();
      expect(createNotification.mock.calls[0]![0]).toMatchObject({ userId: COACH, title });
    }
  });

  it('refuses a person who is not in the academy with that role, and a foreign branch', async () => {
    const { tx, expenses } = setup();
    tx.tenantMembership.findFirst.mockResolvedValue(null);
    await expect(
      expenses.record(
        as('OWNER'),
        expense({ party: 'ADMIN', staffUserId: COACH, chargedToPerson: true }),
      ),
    ).rejects.toThrow(/does not work in this academy/);
    await expect(
      expenses.record(as('OWNER'), expense({ party: 'GENERAL', branchId: id(66) })),
    ).rejects.toThrow(/not an active branch/);
    expect(tx.academyFinancialTransaction.create).not.toHaveBeenCalled();
  });

  it('a repeated request returns the first expense and tells nobody again', async () => {
    const { tx, expenses, createNotification } = setup();
    const first = await expenses.record(as('OWNER'), expense({ party: 'GENERAL' }));
    const row = await tx.academyFinancialTransaction.create.mock.results[0]!.value;
    tx.academyFinancialTransaction.findFirst.mockResolvedValue(row);
    expect(await expenses.record(as('OWNER'), expense({ party: 'GENERAL' }))).toEqual(first);
    expect(tx.academyFinancialTransaction.create).toHaveBeenCalledTimes(1);
    await expect(
      expenses.record(as('OWNER'), expense({ party: 'GENERAL', amount: 5 })),
    ).rejects.toThrow(/idempotency/);
    await flush();
    expect(createNotification).not.toHaveBeenCalled();
  });

  it.each([
    [{ party: 'PLAYER' }],
    [{ party: 'GENERAL', playerId: PLAYER }],
    [{ party: 'COACH', chargedToPerson: true }],
    [{ party: 'COACH', staffUserId: COACH }],
    [{ party: 'GENERAL', amount: 0 }],
    [{ party: 'GENERAL', amount: 1.005 }],
    [{ party: 'GENERAL', notes: ' ' }],
  ])('refuses %j', (over) => {
    const body = { amount: 200, notes: 'Kit', idempotencyKey: KEY, ...over };
    expect(RecordExpenseRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe('a player paying an expense back', () => {
  const repay = (amount: number) =>
    RepayExpenseRequestSchema.parse({ amount, idempotencyKey: KEY });
  const charge = {
    id: id(99),
    playerId: PLAYER,
    branchId: BRANCH,
    currency: 'EGP',
    notes: 'Kit',
    amount: 200,
    createdAt: new Date('2026-12-31T10:00:00Z'),
    repayments: [{ amount: 150 }],
  };

  it('records what he pays, never above what is left', async () => {
    const { tx, expenses } = setup();
    const find = tx.academyFinancialTransaction.findFirst;
    find.mockResolvedValueOnce(charge).mockResolvedValueOnce(null);
    await expect(expenses.repay(as('MANAGER'), charge.id, repay(50.01))).rejects.toThrow(/50/);
    find.mockResolvedValueOnce(charge).mockResolvedValueOnce(null);
    await expenses.repay(as('MANAGER'), charge.id, repay(50));
    expect(tx.academyFinancialTransaction.create).toHaveBeenCalledTimes(1);
    expect(tx.academyFinancialTransaction.create.mock.calls[0]![0].data).toMatchObject({
      type: 'EXPENSE_REPAYMENT',
      settlesTransactionId: charge.id,
      playerId: PLAYER,
      amount: 50,
    });
  });

  it('a repeated request records nothing', async () => {
    const { tx, expenses } = setup();
    tx.academyFinancialTransaction.findFirst
      .mockResolvedValueOnce(charge)
      .mockResolvedValueOnce({ settlesTransactionId: charge.id });
    await expenses.repay(as('OWNER'), charge.id, repay(50));
    expect(tx.academyFinancialTransaction.create).not.toHaveBeenCalled();
  });
});

describe('pay day', () => {
  const pay = (over: Record<string, unknown>) =>
    PayStaffRequestSchema.parse({ month: '2026-12', idempotencyKey: KEY, ...over });
  const owed = (tx: ReturnType<typeof setup>['tx'], amount: number) =>
    tx.staffAccountEntry.findMany.mockResolvedValue([
      {
        id: 'e',
        kind: 'SALARY',
        amount,
        month: new Date('2026-12-01T00:00:00Z'),
        note: null,
        createdAt: new Date('2026-12-31T10:00:00Z'),
        recordedBy: null,
      },
    ]);

  it('records the salary and the money handed over, and tells him', async () => {
    const { tx, accounts, createNotification } = setup();
    owed(tx, 5000);
    await accounts.pay(as('OWNER'), COACH, pay({ salary: 5000, paid: 4000 }));
    expect(tx.staffAccountEntry.createMany.mock.calls[0]![0].data).toMatchObject([
      { kind: 'SALARY', amount: 5000, userId: COACH },
    ]);
    expect(tx.academyFinancialTransaction.create.mock.calls[0]![0].data).toMatchObject({
      type: 'STAFF_PAYMENT',
      staffUserId: COACH,
      expenseParty: 'COACH',
      amount: 4000,
    });
    expect(createNotification.mock.calls[0]![0]).toMatchObject({
      userId: COACH,
      href: '/account/statement',
    });
  });

  it('refuses more than he is owed, and the same month twice', async () => {
    const { tx, accounts } = setup();
    owed(tx, 5000);
    await expect(
      accounts.pay(as('OWNER'), COACH, pay({ salary: 5000, paid: 5000.01 })),
    ).rejects.toThrow(/5000/);
    tx.staffAccountEntry.count.mockResolvedValue(1);
    await expect(accounts.pay(as('OWNER'), COACH, pay({ salary: 5000 }))).rejects.toThrow(
      /already recorded/,
    );
    expect(tx.academyFinancialTransaction.create).not.toHaveBeenCalled();
  });

  it('a repeated request pays nobody twice', async () => {
    const { tx, accounts, createNotification } = setup();
    tx.academyFinancialTransaction.findFirst.mockResolvedValue({ staffUserId: COACH });
    await accounts.pay(as('OWNER'), COACH, pay({ paid: 100 }));
    expect(tx.academyFinancialTransaction.create).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });

  it('needs something to record', () => {
    expect(PayStaffRequestSchema.safeParse({ month: '2026-12', idempotencyKey: KEY }).success).toBe(
      false,
    );
  });

  it("platform staff have no account of their own inside someone's academy", async () => {
    const { accounts } = setup();
    await expect(accounts.mine({ ...as('MANAGER'), platformView: true }, {})).rejects.toThrow(
      /Only the staff/,
    );
  });
});
