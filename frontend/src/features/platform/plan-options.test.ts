import { describe, expect, it } from 'vitest';
import type { SaaSPlanItem } from '@academy/shared';
import { initialPlanFor, selectablePlans } from './plan-options';

const plan = (code: string, isActive: boolean): SaaSPlanItem => ({
  id: `00000000-0000-4000-8000-${code.length.toString().padStart(12, '0')}`,
  code,
  name: code.toLowerCase(),
  description: null,
  priceMonthly: 100,
  priceYearly: 1000,
  currency: 'EGP',
  maxBranches: 2,
  maxPlayers: 80,
  maxCoaches: 4,
  features: {},
  isActive,
});

describe('plans an academy can be put on (owner decision 2026-11-29)', () => {
  const plans = [plan('STARTER', true), plan('OLD', false), plan('SCHOOL', true)];

  it('offers the active plans only, new ones included', () => {
    expect(selectablePlans(plans, 'en').map((o) => o.value)).toEqual(['STARTER', 'SCHOOL']);
  });

  it("keeps the academy's current plan even when it was disabled", () => {
    const options = selectablePlans(plans, 'ar', 'OLD');
    expect(options.map((o) => o.value)).toEqual(['STARTER', 'OLD', 'SCHOOL']);
    expect(options[1]?.label).toContain('معطّلة');
  });

  it('starts an approval from the plan chosen at registration while it is on sale', () => {
    expect(initialPlanFor(plans, 'SCHOOL')).toBe('SCHOOL');
    expect(initialPlanFor(plans, 'OLD')).toBe('PRO');
    expect(initialPlanFor(plans, null)).toBe('PRO');
  });
});
