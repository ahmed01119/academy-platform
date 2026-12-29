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

/** An in-memory `player_subscriptions` for one active player. */
const store = (rows: RenewableSubscription[]) => {
  const tx = {
    $executeRaw: vi.fn(),
    tenant: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Africa/Cairo' }) },
    playerSubscription: {
      findMany: vi.fn(() =>
        Promise.resolve([...rows].sort((a, b) => a.startDate.getTime() - b.startDate.getTime())),
      ),
      create: vi.fn(({ data }) => {
        const row = { ...data, id: `new-${rows.length}`, plan: rows[0]!.plan };
        rows.push(row);
        return Promise.resolve({ ...row });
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
