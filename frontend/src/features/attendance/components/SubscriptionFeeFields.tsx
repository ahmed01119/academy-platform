'use client';

import React from 'react';
import type { QuickRosterResponse } from '@academy/shared';
import { EXEMPT, parseAmount, UNIFIED, type FeeChoice } from '../quick-roster';

const PERIOD = {
  MONTHLY: { ar: 'كل شهر', en: 'monthly' },
  QUARTERLY: { ar: 'كل 3 شهور', en: 'every 3 months' },
  ANNUAL: { ar: 'كل سنة', en: 'yearly' },
};

interface SubscriptionFeeFieldsProps {
  idPrefix: string;
  plans: NonNullable<QuickRosterResponse['plans']>;
  /** The academy's unified monthly fee, when set: one of the choices. */
  unifiedFee?: number | null;
  value: FeeChoice;
  onChange: (value: FeeChoice) => void;
  isAr: boolean;
  currencyLabel: string;
  disabled?: boolean;
}

/** A player's subscription: the unified one, one of the plans, an amount of his own, or exempt (owner decisions 2026-12-30). */
export function SubscriptionFeeFields({
  idPrefix,
  plans,
  unifiedFee,
  value,
  onChange,
  isAr,
  currencyLabel,
  disabled,
}: SubscriptionFeeFieldsProps) {
  const invalid = !value.planId && value.text.trim() !== '' && parseAmount(value.text) === null;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <select
        id={`${idPrefix}-plan`}
        value={value.planId}
        disabled={disabled}
        onChange={(e) => onChange({ planId: e.target.value, text: value.text })}
        aria-label={isAr ? 'خطة الاشتراك' : 'Subscription plan'}
        className="min-w-0 flex-1 basis-40 rounded-lg border border-(--border-subtle) bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-(--text-main) outline-none"
      >
        {Boolean(unifiedFee) && (
          <option value={UNIFIED}>
            {isAr ? 'الاشتراك الموحّد' : 'Unified subscription'} · {unifiedFee!.toLocaleString()}{' '}
            {currencyLabel}
          </option>
        )}
        <option value="">{isAr ? 'اشتراك خاص بمبلغ أكتبه' : 'An amount of his own'}</option>
        {plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.feeAmount.toLocaleString()} {currencyLabel}{' '}
            {isAr ? PERIOD[p.billingPeriod].ar : PERIOD[p.billingPeriod].en}
          </option>
        ))}
        <option value={EXEMPT}>{isAr ? 'معفي من الاشتراك' : 'Exempt (pays nothing)'}</option>
      </select>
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
          placeholder={isAr ? `اشتراكه الشهري (${currencyLabel})` : `Monthly (${currencyLabel})`}
          className={`min-w-0 flex-1 basis-28 rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) ${
            invalid ? 'border-rose-500' : 'border-(--border-subtle)'
          }`}
        />
      )}
    </div>
  );
}
