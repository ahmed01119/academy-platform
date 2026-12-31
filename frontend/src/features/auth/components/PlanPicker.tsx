'use client';

import React from 'react';
import type { PublicPlan } from '@academy/shared';
import { CURRENCY_ARABIC_SYMBOLS } from '@/contexts/locale-context';

export function planPriceText(plan: PublicPlan, isAr: boolean): string {
  if (plan.priceMonthly === 0) return isAr ? 'حسب الاتفاق' : 'By agreement';
  const amount = plan.priceMonthly.toLocaleString('en-US');
  return isAr
    ? `${amount} ${CURRENCY_ARABIC_SYMBOLS[plan.currency] ?? plan.currency} في الشهر`
    : `${amount} ${plan.currency} a month`;
}

/** The plan an academy would like while registering (owner request 2026-12-31). Optional: `null` leaves it for later. */
export function PlanPicker({
  plans,
  value,
  onChange,
  isAr,
  disabled,
}: {
  plans: PublicPlan[];
  value: string | null;
  onChange: (code: string | null) => void;
  isAr: boolean;
  disabled?: boolean;
}) {
  if (plans.length === 0) return null;
  const options = [
    ...plans.map((plan) => ({
      code: plan.code as string | null,
      name: plan.name,
      detail: planPriceText(plan, isAr),
      limits:
        plan.priceMonthly === 0
          ? null
          : isAr
            ? `لحد ${plan.maxPlayers.toLocaleString('en-US')} لاعب`
            : `Up to ${plan.maxPlayers.toLocaleString('en-US')} players`,
    })),
    {
      code: null,
      name: isAr ? 'أقرر بعدين' : 'Decide later',
      detail: isAr ? 'هنتفق عليها وقت المراجعة' : 'We will agree on it at review',
      limits: null,
    },
  ];

  return (
    <fieldset disabled={disabled} data-testid="register-plan">
      <legend className="mb-1.5 block text-xs font-semibold text-(--text-sub)">
        {isAr ? 'الباقة (اختياري)' : 'Plan (optional)'}
      </legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.code ?? 'later'}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-(--border-app) bg-(--bg-surface) p-3 has-checked:border-(--accent-primary) has-checked:ring-1 has-checked:ring-(--accent-primary) has-focus-visible:ring-2 has-focus-visible:ring-(--accent-primary)"
          >
            <input
              type="radio"
              name="plan"
              value={option.code ?? ''}
              checked={value === option.code}
              onChange={() => onChange(option.code)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-(--accent-primary)"
            />
            <span className="min-w-0 text-xs">
              <span className="block text-sm font-bold text-(--text-main)">{option.name}</span>
              <span className="block font-semibold text-(--accent-primary)">{option.detail}</span>
              {option.limits && <span className="block text-(--text-muted)">{option.limits}</span>}
            </span>
          </label>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-(--text-muted)">
        {isAr
          ? 'مش هتدفع حاجة دلوقتي. إدارة المنصة هتأكد الباقة معاك وقت اعتماد الأكاديمية.'
          : 'Nothing to pay now. The platform confirms the plan with you when it approves your academy.'}
      </p>
    </fieldset>
  );
}
