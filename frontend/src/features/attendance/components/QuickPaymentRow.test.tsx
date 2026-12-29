import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { QuickPaymentRow } from './QuickPaymentRow';

const row = (text: string, money = { outstanding: 0, paidToday: 0 }, isSaving = false) =>
  renderToStaticMarkup(
    <QuickPaymentRow
      playerId="p1"
      playerName="Omar"
      money={money}
      isAr={false}
      currencyLabel="EGP"
      entry={{ text, method: 'CASH' }}
      isSaving={isSaving}
      onChange={() => undefined}
      onSave={() => undefined}
    />,
  );
const submitDisabled = (html: string) => /<button type="submit" disabled=""/.test(html);

describe('QuickPaymentRow (owner decision 2026-12-29)', () => {
  it('is optional: only a valid amount can be recorded', () => {
    expect(submitDisabled(row(''))).toBe(true);
    expect(submitDisabled(row('abc'))).toBe(true);
    expect(row('abc')).toContain('aria-invalid="true"');
    expect(submitDisabled(row('150'))).toBe(false);
    expect(submitDisabled(row('150', undefined, true))).toBe(true);
  });

  it('shows what he owes and what he paid today, and nothing when there is neither', () => {
    const html = row('', { outstanding: 300, paidToday: 50 });
    expect(html).toContain('Owes 300 EGP');
    expect(html).toContain('Paid today 50 EGP');
    expect(row('')).not.toContain('Owes');
  });
});
