import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { QuickPlayerMoney } from '@academy/shared';
import { QuickPaymentRow } from './QuickPaymentRow';

const owing = (
  outstanding: number,
  over: Partial<NonNullable<QuickPlayerMoney['subscription']>> = {},
): QuickPlayerMoney => ({
  outstanding,
  paidToday: 0,
  subscription: {
    feeAmount: 600,
    unpaidCount: outstanding > 0 ? 1 : 0,
    partlyPaid: 0,
    unpaidSince: outstanding > 0 ? '2026-12-10' : null,
    nextDueDate: '2027-01-10',
    canEditFee: false,
    ...over,
  },
});

const row = (
  text: string,
  money: QuickPlayerMoney,
  isSaving = false,
  isAr = false,
  unifiedFee: number | null = null,
) =>
  renderToStaticMarkup(
    <QuickPaymentRow
      playerId="p1"
      playerName="Omar"
      money={money}
      plans={[]}
      unifiedFee={unifiedFee}
      isAr={isAr}
      currencyLabel="EGP"
      entry={{ text, method: 'CASH' }}
      isSaving={isSaving}
      onChange={() => undefined}
      onSave={() => undefined}
      onSetFee={() => Promise.resolve(true)}
    />,
  );
const submitDisabled = (html: string) => /<button type="submit" disabled=""/.test(html);

describe('QuickPaymentRow (owner decisions 2026-12-29 and 2026-12-30)', () => {
  it('is optional, and records an amount up to what he owes', () => {
    expect(submitDisabled(row('', owing(600)))).toBe(true);
    expect(submitDisabled(row('abc', owing(600)))).toBe(true);
    expect(submitDisabled(row('600', owing(600)))).toBe(false);
    expect(submitDisabled(row('601', owing(600)))).toBe(true);
    expect(row('601', owing(600))).toContain('More than he owes (600 EGP)');
    expect(submitDisabled(row('600', owing(600), true))).toBe(true);
  });

  it('closes recording once he is paid up, and says when the next one is due', () => {
    const html = row('', owing(0));
    expect(html).toContain('Subscription paid');
    expect(html).toContain('2027-01-10');
    expect(html).toMatch(/<input[^>]*disabled=""/);
    expect(submitDisabled(html)).toBe(true);
  });

  it('shows what is left of a partly paid one, and how many months add up', () => {
    expect(row('', owing(250, { partlyPaid: 350 }))).toContain('Paid 350 EGP, 250 EGP left');
    expect(row('', owing(1200, { unpaidCount: 2 }), false, true)).toContain('عليه اشتراكين');
    expect(row('', owing(1800, { unpaidCount: 3 }), false, true)).toContain('عليه 3 اشتراكات');
  });

  const none: QuickPlayerMoney = { outstanding: 0, paidToday: 0, subscription: null };

  it('offers to edit the subscription of a player who has none, without asking for an amount', () => {
    const html = row('', none);
    expect(html).toContain('No subscription yet');
    expect(html).toContain('Edit subscription');
    expect(html).not.toContain('<input');
  });

  it('takes the unified subscription from a player at his first training (2026-12-30)', () => {
    const html = row('400', none, false, false, 400);
    expect(html).toContain('400 EGP a month, from his first session');
    expect(submitDisabled(html)).toBe(false);
    expect(submitDisabled(row('401', none, false, false, 400))).toBe(true);
  });

  it('asks an exempt player for nothing but what he owed before (2026-12-30)', () => {
    const exempt = { isUnified: false, exemptFrom: '2026-12-30', nextDueDate: null, feeAmount: 0 };
    const html = row('', owing(0, exempt), false, false, 400);
    expect(html).toContain('Exempt since 2026-12-30');
    expect(html).toContain('Edit subscription');
    expect(html).not.toContain('<input');
    const owes = row('400', owing(400, exempt), false, false, 400);
    expect(owes).toContain('Exempt since');
    expect(owes).not.toContain('Special');
    expect(submitDisabled(owes)).toBe(false);
  });

  it('marks a player on a subscription of his own, and shows a fee that changes next month', () => {
    const special = owing(0, { isUnified: false, nextFeeAmount: 1000, canEditFee: true });
    const html = row('', special, false, false, 400);
    expect(html).toContain('Special');
    expect(html).toContain('Next month 1,000 EGP');
    expect(html).toContain('Edit subscription');
  });
});
