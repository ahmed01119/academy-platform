import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { TenantContext } from '@academy/shared';
import type { PrismaService } from '../database/prisma.service';
import type { AuditService } from '../audit/audit.service';
import { SubscriptionSettingsService } from './subscription-settings.service';

const P1 = '00000000-0000-4000-8000-000000000001';
const admin: TenantContext = { tenantId: 't', actorUserId: 'u', role: 'MANAGER', locale: 'ar' };
const d = (day: string) => new Date(`${day}T00:00:00Z`);

const PLAN = {
  id: 'unified',
  name: 'Unified',
  billingPeriod: 'MONTHLY',
  feeAmount: 400,
  isDefault: true,
  createdAt: d('2026-10-01'),
};
const row = (
  id: string,
  start: string,
  paid: number,
  fee = 400,
  plan: typeof PLAN | null = PLAN,
) => ({
  id,
  playerId: P1,
  planId: plan?.id ?? null,
  plan,
  nextPlanId: null,
  nextFeeAmount: null,
  nextPlan: null,
  status: paid === fee ? 'ACTIVE' : 'OVERDUE',
  startDate: d(start),
  dueDate: d(start),
  renewalDate: null,
  feeAmount: fee,
  discountAmount: 0,
  paidAmount: paid,
  outstandingBalance: fee - paid,
});

describe('SubscriptionSettingsService (owner decisions 2026-12-30)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T08:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = (rows: ReturnType<typeof row>[], plan: typeof PLAN | null = PLAN) => {
    const tx = {
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn().mockResolvedValue([]),
      tenant: {
        findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo', currency: 'EGP' }),
      },
      player: {
        findFirst: vi.fn().mockResolvedValue({ id: P1 }),
        findMany: vi.fn().mockResolvedValue([{ id: P1, firstName: 'Omar', lastName: 'Ali' }]),
      },
      attendanceSession: { findFirst: vi.fn().mockResolvedValue(null) },
      academyFinancialTransaction: { findMany: vi.fn().mockResolvedValue([]) },
      playerSubscriptionPlan: {
        findFirst: vi.fn().mockResolvedValue(plan),
        findMany: vi.fn().mockResolvedValue(plan ? [plan] : []),
        create: vi.fn().mockResolvedValue(PLAN),
        update: vi.fn().mockResolvedValue({}),
      },
      playerSubscription: {
        findMany: vi.fn().mockResolvedValue(rows),
        create: vi.fn().mockResolvedValue({}),
        createMany: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new SubscriptionSettingsService(
      { withTenantTransaction: vi.fn((_c, fn) => fn(tx)) } as unknown as PrismaService,
      { logEvent: vi.fn() } as unknown as AuditService,
    );
    return { tx, service };
  };

  it('the first unified fee takes in players already on that amount, and leaves the others', async () => {
    const other = { ...row('b', '2026-12-05', 0, 1000, null), playerId: 'p2' };
    const { tx, service } = setup([row('a', '2026-12-01', 400, 400, null), other], null);
    await service.setUnifiedFee(admin, { feeAmount: 400 });
    expect(tx.playerSubscriptionPlan.create.mock.calls[0]![0].data).toMatchObject({
      feeAmount: 400,
      billingPeriod: 'MONTHLY',
      isDefault: true,
    });
    expect(tx.playerSubscription.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.playerSubscription.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 't', id: { in: ['a'] } },
      data: { planId: 'unified' },
    });
  });

  it('a later change touches no existing month; on its first day it corrects the unpaid ones', async () => {
    const later = setup([row('a', '2026-12-01', 0)]);
    await later.service.setUnifiedFee(admin, { feeAmount: 500 });
    expect(later.tx.playerSubscriptionPlan.update.mock.calls[0]![0].data).toEqual({
      feeAmount: 500,
    });
    expect(later.tx.playerSubscription.updateMany).not.toHaveBeenCalled();

    const sameDay = setup([row('a', '2026-12-01', 0)], {
      ...PLAN,
      createdAt: new Date('2026-12-30T07:00:00Z'),
    });
    await sameDay.service.setUnifiedFee(admin, { feeAmount: 500 });
    expect(sameDay.tx.playerSubscription.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { planId: 'unified', paidAmount: 0 },
      data: { feeAmount: 500, outstandingBalance: 500 },
    });
  });

  it('refuses platform staff, and the unified subscription before it is set', async () => {
    const { service } = setup([], null);
    await expect(
      service.setUnifiedFee({ ...admin, platformView: true }, { feeAmount: 400 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.setPlayerSubscription(admin, P1, { unified: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('corrects every month of a player who paid nothing', async () => {
    const { tx, service } = setup([row('a', '2026-11-10', 0), row('b', '2026-12-10', 0)]);
    const res = await service.setPlayerSubscription(admin, P1, { feeAmount: 1000 });
    expect(res.startDate).toBe('2026-11-10');
    expect(tx.playerSubscription.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { id: { in: ['a', 'b'] } },
      data: { planId: null, feeAmount: 1000, outstandingBalance: 1000 },
    });
  });

  it('changes the current month when nothing was paid of it, else starts with the next one', async () => {
    const unpaid = setup([row('a', '2026-11-10', 400), row('b', '2026-12-10', 0)]);
    const now = await unpaid.service.setPlayerSubscription(admin, P1, { feeAmount: 1000 });
    expect(now.startDate).toBe('2026-12-10');
    expect(unpaid.tx.playerSubscription.updateMany.mock.calls[0]![0].where.id).toEqual({
      in: ['b'],
    });

    const paid = setup([row('b', '2026-12-10', 400)]);
    const next = await paid.service.setPlayerSubscription(admin, P1, { feeAmount: 1000 });
    expect(next.startDate).toBe('2027-01-10');
    expect(paid.tx.playerSubscription.updateMany).not.toHaveBeenCalled();
    expect(paid.tx.playerSubscription.update.mock.calls[0]![0]).toEqual({
      where: { id: 'b' },
      data: { nextPlanId: null, nextFeeAmount: 1000 },
    });
  });

  describe('exemption', () => {
    const marker = (start: string) => ({ ...row('x', start, 0, 0, null), status: 'EXEMPT' });

    it('clears what a player who never paid owes, and keeps older months of one who paid', async () => {
      const never = setup([row('a', '2026-11-10', 0), row('b', '2026-12-10', 0)]);
      await never.service.setPlayerSubscription(admin, P1, { exempt: true });
      expect(never.tx.playerSubscription.updateMany.mock.calls[0]![0]).toMatchObject({
        where: { id: { in: ['a', 'b'] } },
        data: { status: 'EXEMPT', feeAmount: 0, outstandingBalance: 0 },
      });
      const paid = setup([
        row('a', '2026-10-10', 400),
        row('b', '2026-11-10', 0),
        row('c', '2026-12-10', 0),
      ]);
      await paid.service.setPlayerSubscription(admin, P1, { exempt: true });
      expect(paid.tx.playerSubscription.updateMany.mock.calls[0]![0].where.id).toEqual({
        in: ['c'],
      });
    });

    it('starts after a month already paid, and leaves that month untouched', async () => {
      const { tx, service } = setup([row('b', '2026-12-10', 400)]);
      const res = await service.setPlayerSubscription(admin, P1, { exempt: true });
      expect(res.startDate).toBe('2027-01-10');
      expect(tx.playerSubscription.create.mock.calls[0]![0].data).toMatchObject({
        status: 'EXEMPT',
        feeAmount: 0,
        startDate: d('2027-01-10'),
      });
      expect(tx.playerSubscription.update).not.toHaveBeenCalled();
    });

    it('covers a player without a subscription, who is then never given the unified one', async () => {
      const { tx, service } = setup([]);
      await service.setPlayerSubscription(admin, P1, { exempt: true });
      expect(tx.playerSubscription.create.mock.calls[0]![0].data).toMatchObject({
        status: 'EXEMPT',
        outstandingBalance: 0,
        startDate: d('2026-12-30'),
      });
    });

    it('ends with a new choice: from today, or by dropping an exemption still to come', async () => {
      const now = setup([marker('2026-11-10')]);
      expect(
        (await now.service.setPlayerSubscription(admin, P1, { unified: true })).startDate,
      ).toBe('2026-12-30');
      expect(now.tx.playerSubscription.create.mock.calls[0]![0].data).toMatchObject({
        planId: 'unified',
        outstandingBalance: 400,
        status: 'OVERDUE',
      });
      const later = setup([row('b', '2026-12-10', 400), marker('2027-01-10')]);
      await later.service.setPlayerSubscription(admin, P1, { unified: true });
      expect(later.tx.playerSubscription.delete).toHaveBeenCalledWith({ where: { id: 'x' } });
      // The paid month goes on: he is not charged for it again.
      expect(later.tx.playerSubscription.create).not.toHaveBeenCalled();
    });

    it('is shown with its first day', async () => {
      const { service } = setup([row('b', '2026-12-10', 400), marker('2027-01-10')]);
      expect((await service.getSettings(admin)).players[0]).toMatchObject({
        kind: 'EXEMPT',
        exemptFrom: '2027-01-10',
        outstanding: 0,
        next: null,
      });
    });
  });

  it('shows who is on the unified subscription, and the fee of the next month', async () => {
    const changed = { ...row('a', '2026-12-10', 400), nextFeeAmount: 1000 as never };
    expect((await setup([changed]).service.getSettings(admin)).players[0]).toMatchObject({
      kind: 'SPECIAL',
      feeAmount: 400,
      next: { date: '2027-01-10', feeAmount: 1000 },
    });
    expect((await setup([]).service.getSettings(admin)).players[0]!.kind).toBe('NONE');
    expect(
      (await setup([row('a', '2026-12-10', 0)]).service.getSettings(admin)).players[0],
    ).toMatchObject({ kind: 'UNIFIED', outstanding: 400, unpaidCount: 1 });
  });
});
