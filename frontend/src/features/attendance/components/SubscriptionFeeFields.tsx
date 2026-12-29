'use client';

import React from 'react';
import type { QuickRosterResponse } from '@academy/shared';
import { parseAmount, type FeeChoice } from '../quick-roster';

const PERIOD = {
  MONTHLY: { ar: 'كل شهر', en: 'monthly' },
  QUARTERLY: { ar: 'كل 3 شهور', en: 'every 3 months' },
  ANNUAL: { ar: 'كل سنة', en: 'yearly' },
};

interface SubscriptionFeeFieldsProps {
  idPrefix: string;
  plans: NonNullable<QuickRosterResponse['plans']>;
  value: FeeChoice;
  onChange: (value: FeeChoice) => void;
  isAr: boolean;
  currencyLabel: string;
  disabled?: boolean;
}

/** A player's subscription: one of the academy's plans, or a monthly amount (owner decision 2026-12-30). */
export function SubscriptionFeeFields({
  idPrefix,
  plans,
  value,
  onChange,
  isAr,
  currencyLabel,
  disabled,
}: SubscriptionFeeFieldsProps) {
  const invalid = !value.planId && value.text.trim() !== '' && parseAmount(value.text) === null;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      {plans.length > 0 && (
        <select
          id={`${idPrefix}-plan`}
          value={value.planId}
          disabled={disabled}
          onChange={(e) => onChange({ planId: e.target.value, text: value.text })}
          aria-label={isAr ? 'خطة الاشتراك' : 'Subscription plan'}
          className="min-w-0 flex-1 basis-40 rounded-lg border border-(--border-subtle) bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-(--text-main) outline-none"
        >
          <option value="">{isAr ? 'مبلغ شهري أكتبه' : 'A monthly amount'}</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.feeAmount.toLocaleString()} {currencyLabel}{' '}
              {isAr ? PERIOD[p.billingPeriod].ar : PERIOD[p.billingPeriod].en}
            </option>
          ))}
        </select>
      )}
      {!value.planId && (
        <input
          id={`${idPrefix}-fee`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value.text}
          disabled={disabled}
          onChange={(e) => onChange({ planId: '', text: e.target.value })}
          aria-label={isAr ? 'قيمة الاشتراك الشهري' : 'Monthly fee'}
          aria-invalid={invalid}
          placeholder={isAr ? 'قيمة الشهر كام؟' : 'Monthly fee'}
          className={`min-w-0 flex-1 basis-28 rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) ${
            invalid ? 'border-rose-500' : 'border-(--border-subtle)'
          }`}
        />
      )}
    </div>
  );
}
