import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FamilyAccount } from '@academy/shared';
import { FamilyAccountCard } from './FamilyAccountCard';

const account: FamilyAccount = {
  playerId: 'p1',
  playerName: 'آدم محمود',
  tenantId: 't1',
  academyName: 'أكاديمية النجوم',
  currency: 'EGP',
  state: 'PAID',
  subscription: {
    planName: null,
    isUnified: true,
    billingPeriod: 'MONTHLY',
    feeAmount: 500,
    discountAmount: 0,
    netAmount: 500,
  },
  exemptFrom: null,
  next: { date: '2027-01-15', amount: 600 },
  outstanding: 0,
  dues: [],
  payments: [],
};
const render = (over: Partial<FamilyAccount>, locale: 'ar' | 'en' = 'en') =>
  renderToStaticMarkup(
    <FamilyAccountCard
      account={{ ...account, ...over }}
      locale={locale}
      payingId={null}
      onPay={vi.fn()}
    />,
  );

describe('FamilyAccountCard', () => {
  it('says clearly that nothing is due, with the price and the next renewal', () => {
    const html = render({});
    for (const text of ['Paid up', '0 EGP', '500 EGP', '15 January 2027', 'For 600 EGP']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('No payments recorded yet.');
    expect(render({}, 'ar')).toContain('مسدد');
  });

  it('adds the expenses on his account to what is due (2026-12-31)', () => {
    const charge = {
      id: 'c1',
      date: '2026-12-31T10:00:00Z',
      description: 'Training kit',
      amount: 200,
      repaid: 50,
      outstanding: 150,
    };
    const html = render({ state: 'OWES', outstanding: 100, charges: [charge] });
    for (const text of ['Payment due', '250 EGP', 'Training kit', 'paid 50 EGP of 200 EGP']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('Pay now');
  });

  it('lists every unpaid period, with online payment only where it is available', () => {
    const due = {
      subscriptionId: 's1',
      tenantId: 't1',
      academyName: 'Stars',
      playerId: 'p1',
      playerName: 'Adam',
      planName: null,
      dueDate: '2026-11-01',
      outstandingBalance: 150.5,
      currency: 'EGP',
      canPayOnline: true,
    };
    const html = render({
      state: 'OWES',
      outstanding: 650.5,
      dues: [due, { ...due, subscriptionId: 's2', outstandingBalance: 500, canPayOnline: false }],
    });
    for (const text of ['Payment due', '650.5 EGP', '150.5 EGP', '1 November 2026']) {
      expect(html).toContain(text);
    }
    expect(html.match(/Pay now/g)).toHaveLength(1);
    expect(html.match(/Pay at the academy/g)).toHaveLength(1);
  });

  it('shows the discount, the receipts and a cancelled payment', () => {
    const html = render({
      subscription: { ...account.subscription!, discountAmount: 100, netAmount: 400 },
      payments: [
        {
          id: 'a',
          paidAt: '2026-12-01T10:00:00Z',
          amount: 400,
          method: 'CASH',
          receiptNumber: 'REC-7',
          isReversed: true,
        },
      ],
    });
    expect(html).toContain('After a discount of 100 EGP from 500 EGP');
    expect(html).toContain('REC-7');
    expect(html).toContain('Cancelled by the academy');
  });

  it('shows an exemption without a price', () => {
    const html = render({ state: 'EXEMPT', exemptFrom: '2026-12-01', next: null }, 'ar');
    expect(html).toContain('معفي من الاشتراك');
    expect(html).not.toContain('الاشتراك الموحّد');
  });
});
