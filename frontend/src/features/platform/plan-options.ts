import type { SaaSPlanItem } from '@academy/shared';

export interface PlanOption {
  value: string;
  label: string;
  description: string;
}

/**
 * Plans an academy can be put on: the active ones, plus the academy's current plan even when it was disabled since
 * (owner decision 2026-11-29: disabling a plan never moves the academies already on it).
 */
export function selectablePlans(
  plans: SaaSPlanItem[],
  locale: 'ar' | 'en',
  currentCode?: string | null,
): PlanOption[] {
  const isAr = locale === 'ar';
  return plans
    .filter((p) => p.isActive || p.code === currentCode)
    .map((p) => ({
      value: p.code,
      label: `${p.name} (${p.code})${p.isActive ? '' : isAr ? '، معطّلة' : ', disabled'}`,
      description: isAr
        ? `${p.maxBranches} فرع، ${p.maxPlayers} لاعب، ${p.maxCoaches} مدرب`
        : `${p.maxBranches} branches, ${p.maxPlayers} players, ${p.maxCoaches} coaches`,
    }));
}

/** The plan an application's approval starts with: the one the academy chose while it is still on sale, else PRO. */
export function initialPlanFor(plans: SaaSPlanItem[], requested?: string | null): string {
  return plans.some((p) => p.isActive && p.code === requested) ? requested! : 'PRO';
}
