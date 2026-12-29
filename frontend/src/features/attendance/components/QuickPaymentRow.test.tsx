import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: {} }) }));
vi.mock('@/api/client', () => ({ apiClient: { attendance: {} } }));

import { QuickPaymentRow } from './QuickPaymentRow';

const row = (text: string, money = { outstanding: 0, paidToday: 0 }) =>
  renderToStaticMarkup(
    <QuickPaymentRow
      playerId="p1"
      playerName="Omar"
      money={money}
      isAr={false}
      currencyLabel="EGP"
      text={text}
      onTextChange={() => undefined}
      onPaid={() => undefined}
    />,
  );
const submitDisabled = (html: string) => /<button type="submit" disabled=""/.test(html);

describe('QuickPaymentRow (owner decision 2026-12-29)', () => {
  it('is optional: only a valid amount can be recorded', () => {
    expect(submitDisabled(row(''))).toBe(true);
    expect(submitDisabled(row('abc'))).toBe(true);
    expect(row('abc')).toContain('aria-invalid="true"');
    expect(submitDisabled(row('150'))).toBe(false);
  });

  it('shows what he owes and what he paid today, and nothing when there is neither', () => {
    const html = row('', { outstanding: 300, paidToday: 50 });
    expect(html).toContain('Owes 300 EGP');
    expect(html).toContain('Paid today 50 EGP');
    expect(row('')).not.toContain('Owes');
  });
});
