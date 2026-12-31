'use client';

import React, { useId } from 'react';
import { PAY_METHODS, type PayMethod } from '../expense-labels';

export const FIELD =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3 py-2.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) disabled:opacity-60';
export const PRIMARY =
  'inline-flex items-center justify-center gap-1.5 rounded-xl bg-(--accent-primary) px-4 py-2 text-xs font-bold text-(--accent-primary-fg) hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
export const SECONDARY =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-(--border-subtle) px-4 py-2 text-xs font-semibold text-(--text-main) hover:border-(--accent-primary) disabled:opacity-50 cursor-pointer';

export function Labelled({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold text-(--text-muted)">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p role="alert" className="text-[11px] font-semibold text-rose-600">
          {error}
        </p>
      ) : (
        hint && <p className="text-[11px] text-(--text-muted)">{hint}</p>
      )}
    </div>
  );
}

export function AmountField({
  label,
  value,
  onChange,
  currencyLabel,
  hint,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  currencyLabel: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <Labelled label={`${label} (${currencyLabel})`} hint={hint} error={error}>
      {(id) => (
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          onChange={(e) => onChange(e.target.value)}
          className={FIELD}
        />
      )}
    </Labelled>
  );
}

export function MethodField({
  value,
  onChange,
  isAr,
}: {
  value: PayMethod;
  onChange: (value: PayMethod) => void;
  isAr: boolean;
}) {
  return (
    <Labelled label={isAr ? 'طريقة الدفع' : 'Payment method'}>
      {(id) => (
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value as PayMethod)}
          className={FIELD}
        >
          {PAY_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {isAr ? m.ar : m.en}
            </option>
          ))}
        </select>
      )}
    </Labelled>
  );
}
