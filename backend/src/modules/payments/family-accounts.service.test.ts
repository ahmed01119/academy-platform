import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FamilyAccountsService } from './family-accounts.service';

const TENANT = '22222222-2222-4222-8222-222222222222';
const USER = '99999999-9999-4999-8999-999999999999';
const daysFromNow = (n: number) =>
  new Date(new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10));

const subscription = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  playerId: 'p1',
  planId: 'plan-1',
  nextPlanId: null,
  nextFeeAmount: null,
  status: 'ACTIVE',
  startDate: daysFromNow(-5),
  dueDate: daysFromNow(-5),
  renewalDate: null,
  feeAmount: 500,
  discountAmount: 0,
  paidAmount: 500,
  outstandingBalance: 0,
  notes: 'staff only',
  ...over,
});
const player = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  tenantId: TENANT,
  firstName: 'Adam',
  lastName: 'Mahmoud',
  status: 'ACTIVE',
  tenant: { name: 'Stars', currency: 'EGP', timezone: 'Africa/Cairo' },
  subscriptions: [subscription()],
  financialTransactions: [],
  ...over,
});

describe('FamilyAccountsService', () => {
  let players: any[];
  let charges: any[];
  let portalTx: any;
  let tenantTx: any;
  let prisma: any;
  let service: FamilyAccountsService;

  beforeEach(() => {
    players = [player()];
    charges = [];
    portalTx = {
      player: { findMany: vi.fn(async () => players) },
      academyFinancialTransaction: { findMany: vi.fn(async () => charges) },
    };
    tenantTx = {
      playerSubscriptionPlan: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'plan-1',
            name: 'Unified',
            billingPeriod: 'MONTHLY',
            isDefault: true,
            feeAmount: 600,
          },
        ]),
      },
    };
    prisma = {
      withPortalUserTransaction: vi.fn((_o: any, cb: any) => cb(portalTx)),
      withTenantTransaction: vi.fn((_o: any, cb: any) => cb(tenantTx)),
    };
    service = new FamilyAccountsService(prisma, { isConfigured: true, currency: 'EGP' } as any);
  });

  it("reads only the user's own record and children, in active academies, as the portal user", async () => {
    await service.listAccounts(USER);
    expect(prisma.withPortalUserTransaction.mock.calls[0][0]).toEqual({ actorUserId: USER });
    const query = portalTx.player.findMany.mock.calls[0][0];
    expect(query.where).toEqual({
      tenant: { status: 'ACTIVE' },
      OR: [{ userId: USER }, { guardians: { some: { userId: USER } } }],
    });
    expect(query.select.financialTransactions.where).toEqual({
      type: { in: ['MEMBERSHIP_FEE', 'REGISTRATION_FEE', 'EXPENSE_REPAYMENT'] },
      status: { in: ['COMPLETED', 'REVERSED'] },
    });
    // In the academy's context: only the plans those subscriptions name.
    expect(tenantTx.playerSubscriptionPlan.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      id: { in: ['plan-1'] },
    });
  });

  it('shows a player who owes nothing, his price and the renewal at the current unified fee', async () => {
    const [account] = await service.listAccounts(USER);
    expect(account).toMatchObject({
      state: 'PAID',
      outstanding: 0,
      dues: [],
      subscription: { isUnified: true, billingPeriod: 'MONTHLY', netAmount: 500 },
      next: { amount: 600 },
    });
    expect(JSON.stringify(account)).not.toContain('staff only');
  });

  it('an expense on his account is due until it is paid back (2026-12-31)', async () => {
    const charge = (id: string, repaid: number) => ({
      id,
      playerId: players[0].id,
      createdAt: new Date('2026-12-31T10:00:00Z'),
      notes: 'Kit',
      amount: 200,
      repayments: repaid ? [{ amount: repaid }] : [],
    });
    charges = [charge('c1', 50), charge('c2', 200)];
    const [account] = await service.listAccounts(USER);
    expect(account).toMatchObject({ state: 'OWES', outstanding: 0, dues: [] });
    expect(account!.charges).toMatchObject([{ id: 'c1', description: 'Kit', outstanding: 150 }]);
    // Approved expenses on the account only: not the ones still waiting, nor what the academy bore.
    expect(portalTx.academyFinancialTransaction.findMany.mock.calls[0][0].where).toMatchObject({
      type: 'SESSION_EXPENSE',
      status: 'COMPLETED',
      chargedToPerson: true,
    });
  });

  it('adds up the unpaid months, oldest first, with the discount', async () => {
    players[0].subscriptions = [
      subscription({
        id: 's1',
        startDate: daysFromNow(-40),
        dueDate: daysFromNow(-40),
        outstandingBalance: 150.5,
      }),
      subscription({ id: 's2', status: 'OVERDUE', discountAmount: 100, outstandingBalance: 400 }),
    ];
    const [account] = await service.listAccounts(USER);
    expect(account).toMatchObject({
      state: 'OWES',
      outstanding: 550.5,
      subscription: { feeAmount: 500, discountAmount: 100, netAmount: 400 },
    });
    expect(account!.dues.map((d) => d.subscriptionId)).toEqual(['s1', 's2']);
    expect((await service.listDues(USER)).map((d) => d.subscriptionId)).toEqual(['s1', 's2']);
    expect(account!.dues[0]).toMatchObject({ planName: 'Unified', canPayOnline: true });
  });

  it('an exemption counts from its first day, and what he owed before stays due', async () => {
    const exempt = (startDate: Date) =>
      subscription({
        id: 's2',
        planId: null,
        status: 'EXEMPT',
        startDate,
        feeAmount: 0,
        paidAmount: 0,
      });
    players[0].subscriptions = [
      subscription({ startDate: daysFromNow(-40) }),
      exempt(daysFromNow(-3)),
    ];
    expect((await service.listAccounts(USER))[0]).toMatchObject({ state: 'EXEMPT', next: null });

    players[0].subscriptions = [subscription(), exempt(daysFromNow(20))];
    expect((await service.listAccounts(USER))[0]).toMatchObject({
      state: 'PAID',
      exemptFrom: daysFromNow(20).toISOString().slice(0, 10),
      subscription: { netAmount: 500 },
    });

    players[0].subscriptions[0].outstandingBalance = 200;
    expect((await service.listAccounts(USER))[0]).toMatchObject({
      state: 'OWES',
      outstanding: 200,
    });
  });

  it('a player without a subscription, a stopped one, and one who left do not renew', async () => {
    players = [
      player({ subscriptions: [] }),
      player({ subscriptions: [subscription({ status: 'PAUSED', outstandingBalance: 90 })] }),
      player({ status: 'INACTIVE' }),
    ];
    const accounts = await service.listAccounts(USER);
    expect(accounts.map((a) => [a.state, a.next, a.outstanding])).toEqual([
      ['NONE', null, 0],
      ['STOPPED', null, 0],
      ['PAID', null, 0],
    ]);
  });

  it('marks a cancelled payment, and offers online payment only when it is available', async () => {
    players[0].subscriptions = [subscription({ outstandingBalance: 100 })];
    players[0].tenant = { name: 'Stars', currency: 'SAR', timezone: 'Asia/Riyadh' };
    players[0].financialTransactions = [
      {
        id: 't1',
        amount: 250,
        paymentMethod: 'CASH',
        receiptNumber: 'R-1',
        status: 'REVERSED',
        createdAt: new Date('2026-12-01T10:00:00Z'),
      },
    ];
    const [account] = await service.listAccounts(USER);
    expect(account!.payments).toEqual([
      {
        id: 't1',
        paidAt: '2026-12-01T10:00:00.000Z',
        amount: 250,
        method: 'CASH',
        receiptNumber: 'R-1',
        isReversed: true,
      },
    ]);
    expect(account!.dues[0]!.canPayOnline).toBe(false);
  });
});
