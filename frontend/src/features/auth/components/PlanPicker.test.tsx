import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicPlan } from '@academy/shared';
import { PlanPicker } from './PlanPicker';

const plan = (code: string, priceMonthly: number): PublicPlan => ({
  code,
  name: `Plan ${code}`,
  description: null,
  priceMonthly,
  priceYearly: 0,
  currency: 'EGP',
  maxBranches: 1,
  maxPlayers: 1200,
  maxCoaches: 5,
});
const show = (plans: PublicPlan[], value: string | null) =>
  renderToStaticMarkup(<PlanPicker plans={plans} value={value} onChange={() => {}} isAr />);

describe('PlanPicker', () => {
  it('marks the chosen plan and shows its monthly price', () => {
    const html = show([plan('PRO', 1500), plan('ENTERPRISE', 0)], 'PRO');
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="PRO"|value="PRO"[^>]*checked=""/);
    expect(html).toContain('1,500 ج.م في الشهر');
    expect(html).toContain('حسب الاتفاق');
  });

  it('is left for later by default and hidden when no plan is on sale', () => {
    expect(show([plan('PRO', 1500)], null)).toMatch(/checked="" value=""|value=""[^>]*checked=""/);
    expect(show([], null)).toBe('');
  });
});
