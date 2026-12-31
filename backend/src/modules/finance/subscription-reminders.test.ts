import { describe, expect, it } from 'vitest';
import type { RenewableSubscription } from './subscription-renewal';
import { renewalWithin } from './subscription-reminders';

const d = (v: string) => new Date(`${v}T00:00:00Z`);
const sub = (over: Partial<RenewableSubscription> = {}): RenewableSubscription => ({
  id: 's',
  playerId: 'p',
  planId: 'plan',
  status: 'ACTIVE',
  startDate: d('2026-12-05'),
  dueDate: d('2026-12-05'),
  renewalDate: d('2027-01-05'),
  feeAmount: 600,
  discountAmount: 0,
  paidAmount: 600,
  outstandingBalance: 0,
  plan: { billingPeriod: 'MONTHLY' },
  ...over,
});

describe('renewalWithin', () => {
  it('reminds from three days before the new period, not earlier and not on the day', () => {
    expect(renewalWithin([sub()], d('2027-01-01'))).toBeNull();
    expect(renewalWithin([sub()], d('2027-01-02'))).toEqual({
      start: d('2027-01-05'),
      amount: 600,
    });
    expect(renewalWithin([sub()], d('2027-01-04'))?.amount).toBe(600);
    expect(renewalWithin([sub()], d('2027-01-05'))).toBeNull();
  });

  it('asks for the fee the new period will have, less what was paid in advance', () => {
    const today = d('2027-01-03');
    const unified = { billingPeriod: 'MONTHLY', isDefault: true, feeAmount: 700 };
    expect(renewalWithin([sub({ plan: unified })], today)?.amount).toBe(700);
    expect(renewalWithin([sub({ nextFeeAmount: 450, nextPlan: null })], today)?.amount).toBe(450);
    expect(renewalWithin([sub({ paidAmount: 800 })], today)?.amount).toBe(400);
    expect(renewalWithin([sub({ paidAmount: 1200 })], today)).toBeNull();
  });

  it('says nothing about a subscription that does not renew', () => {
    const today = d('2027-01-03');
    for (const status of ['EXEMPT', 'PAUSED', 'EXPIRED']) {
      expect(renewalWithin([sub({ status })], today)).toBeNull();
    }
    expect(renewalWithin([], today)).toBeNull();
  });
});
