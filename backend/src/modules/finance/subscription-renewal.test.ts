import { describe, expect, it, vi } from 'vitest';
import type { TenantTransactionClient } from '@academy/database';
import {
  addMonths,
  nextPeriodStart,
  renewSubscriptions,
  resumeRenewal,
  spreadPayment,
  summarizeSubscriptions,
  type RenewableSubscription,
} from './subscription-renewal';

const d = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

const sub = (start: string, over: Partial<RenewableSubscription> = {}): RenewableSubscription => ({
  id: start,
  playerId: 'p',
  planId: null,
  plan: null,
  status: 'ACTIVE',
  startDate: d(start),
  dueDate: d(start),
  renewalDate: null,
  feeAmount: 600,
  discountAmount: 0,
  paidAmount: 600,
  outstandingBalance: 0,
  ...over,
});

const unifiedAt = (feeAmount: number) => ({
  id: 'unified',
  billingPeriod: 'MONTHLY',
  isDefault: true,
  feeAmount,
});

/** An in-memory `player_subscriptions` for one active player. */
const store = (
  rows: RenewableSubscription[],
  unified: ReturnType<typeof unifiedAt> | null = null,
  toEnroll: Array<{ player_id: string; first_day: Date }> = [],
) => {
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve(rows.length > 0 ? [] : toEnroll)),
    playerSubscriptionPlan: { findFirst: vi.fn().mockResolvedValue(unified) },
    academyFinancialTransaction: { findMany: vi.fn().mockResolvedValue([]) },
    $executeRaw: vi.fn(),
    tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo' }) },
    playerSubscription: {
      // Like the database, skips a player who has a subscription starting after `none.startDate.gt`.
      findMany: vi.fn(({ where }) => {
        const after: Date | undefined = where.player?.subscriptions?.none?.startDate.gt;
        const running = after !== undefined && rows.some((r) => r.startDate > after);
        return Promise.resolve(
          running ? [] : [...rows].sort((a, b) => a.startDate.getTime() - b.startDate.getTime()),
        );
      }),
      createMany: vi.fn(({ data }) => {
        for (const d of data) {
          rows.push({ ...d, plan: d.planId === 'unified' ? unified : (rows[0]?.plan ?? null) });
        }
        return Promise.resolve({ count: data.length });
      }),
      update: vi.fn(({ where, data }) => {
        Object.assign(
          rows.find((r) => r.id === where.id)!,
          data,
        );
        return Promise.resolve({});
      }),
    },
  };
  return tx as unknown as TenantTransactionClient;
};
// 10:00 in Cairo.
const at = (day: string) => new Date(`${day}T08:00:00Z`);

describe('subscription renewal (owner decision 2026-12-30)', () => {
  it('renews on the same day of the month, and goes back to it after a short month', async () => {
    expect(iso(addMonths(d('2027-01-31'), 1))).toBe('2027-02-28');
    const rows = [sub('2026-12-31')];
    await renewSubscriptions(store(rows), 't', undefined, at('2027-04-30'));
    expect(rows.map((r) => iso(r.startDate))).toEqual([
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    expect(iso(nextPeriodStart(rows))).toBe('2027-05-31');
  });

  it('adds every month that passed, once', async () => {
    const rows = [sub('2026-10-10')];
    const tx = store(rows);
    expect(await renewSubscriptions(tx, 't', undefined, at('2026-12-30'))).toBe(2);
    expect(await renewSubscriptions(tx, 't', undefined, at('2026-12-30'))).toBe(0);
    expect(summarizeSubscriptions(rows).outstanding).toBe(1200);
    expect(rows.at(-1)).toMatchObject({ status: 'OVERDUE', outstandingBalance: 600 });
  });

  it('is never due within the 28 days the first check skips, whatever the start day', () => {
    for (let i = 0; i < 366 * 4; i++) {
      const start = new Date(d('2027-01-01').getTime() + i * 86_400_000);
      const next = nextPeriodStart([sub(iso(start)!)])!;
      expect((next.getTime() - start.getTime()) / 86_400_000).toBeGreaterThanOrEqual(28);
    }
  });

  it('renews on the 28th day after the last day of January', async () => {
    const rows = [sub('2027-01-31')];
    expect(await renewSubscriptions(store(rows), 't', undefined, at('2027-02-27'))).toBe(0);
    expect(await renewSubscriptions(store(rows), 't', undefined, at('2027-02-28'))).toBe(1);
  });

  it('starts nothing before the day it is due, in the academy time zone', async () => {
    const rows = [sub('2026-11-30')];
    expect(await renewSubscriptions(store(rows), 't', undefined, at('2026-12-29'))).toBe(0);
    // 22:30 UTC on the 29th is the 30th in Cairo.
    const night = new Date('2026-12-29T22:30:00Z');
    expect(await renewSubscriptions(store(rows), 't', undefined, night)).toBe(1);
  });

  it('follows the plan length, never before the written renewal date, and some never renew', () => {
    const next = (over: Partial<RenewableSubscription>) =>
      iso(nextPeriodStart([sub('2026-10-19', over)]));
    expect(next({ dueDate: d('2026-12-13') })).toBe('2026-12-13');
    expect(next({ dueDate: d('2026-10-25') })).toBe('2026-11-19');
    expect(next({ plan: { billingPeriod: 'QUARTERLY' } })).toBe('2027-01-19');
    expect(next({ plan: { billingPeriod: 'PER_SESSION' } })).toBeNull();
    expect(next({ status: 'EXEMPT' })).toBeNull();
    expect(next({ discountAmount: 600 })).toBeNull();
  });

  it('uses what was paid in advance month after month until it is finished', async () => {
    const rows = [sub('2026-10-30', { paidAmount: 1400 })];
    await renewSubscriptions(store(rows), 't', undefined, at('2026-12-30'));
    expect(rows.map((r) => [r.paidAmount, r.outstandingBalance, r.status])).toEqual([
      [600, 0, 'ACTIVE'],
      [600, 0, 'ACTIVE'],
      [200, 400, 'PARTIAL'],
    ]);
  });

  it('renews the unified subscription with its current fee; a past month keeps its own', async () => {
    const rows = [sub('2026-11-30', { planId: 'unified', plan: unifiedAt(700) })];
    await renewSubscriptions(store(rows, unifiedAt(700)), 't', undefined, at('2026-12-30'));
    expect(rows.map((r) => r.feeAmount)).toEqual([600, 700]);
    expect(rows[1]).toMatchObject({ planId: 'unified', outstandingBalance: 700 });
  });

  it('starts a saved change with the next period, once', async () => {
    const rows = [sub('2026-10-30', { nextPlanId: null, nextFeeAmount: 1000, discountAmount: 50 })];
    await renewSubscriptions(store(rows), 't', undefined, at('2026-12-30'));
    expect(rows.map((r) => [r.feeAmount, r.discountAmount])).toEqual([
      [600, 50],
      [1000, 0],
      [1000, 0],
    ]);
  });

  it('gives the unified subscription to a player who attended without any, from that session', async () => {
    const attended = [{ player_id: 'p', first_day: d('2026-11-15') }];
    const rows: RenewableSubscription[] = [];
    const tx = store(rows, unifiedAt(400), attended);
    expect(await renewSubscriptions(tx, 't', undefined, at('2026-12-30'))).toBe(2);
    expect(rows.map((r) => [iso(r.startDate), r.outstandingBalance])).toEqual([
      ['2026-11-15', 400],
      ['2026-12-15', 400],
    ]);
    // Without a unified one nobody is enrolled.
    const none: RenewableSubscription[] = [];
    expect(await renewSubscriptions(store(none, null, attended), 't')).toBe(0);
  });

  it('does not charge the time a player was stopped', async () => {
    const rows = [sub('2026-08-10')];
    const tx = store(rows);
    await resumeRenewal(tx, 't', 'p', at('2026-12-30'));
    expect(await renewSubscriptions(tx, 't', undefined, at('2026-12-30'))).toBe(1);
    expect(iso(rows[1]!.startDate)).toBe('2026-12-30');
  });

  it('spreads a payment: the given one first, then the oldest; the rest stays in advance', () => {
    const rows = [
      { id: 'a', outstandingBalance: 100 },
      { id: 'b', outstandingBalance: 100 },
    ];
    expect(spreadPayment(150, rows)).toEqual([
      { id: 'a', amount: 100 },
      { id: 'b', amount: 50 },
    ]);
    expect(spreadPayment(150, rows, 'b')).toEqual([
      { id: 'b', amount: 100 },
      { id: 'a', amount: 50 },
    ]);
    expect(spreadPayment(250, rows)).toEqual([
      { id: 'a', amount: 100 },
      { id: 'b', amount: 150 },
    ]);
    expect(spreadPayment(50, [{ id: 'a', outstandingBalance: 0 }])).toEqual([
      { id: 'a', amount: 50 },
    ]);
    expect(spreadPayment(50, [])).toEqual([]);
  });
});
