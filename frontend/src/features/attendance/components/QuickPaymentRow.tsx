'use client';

import React from 'react';
import { Wallet } from 'lucide-react';
import type { QuickRosterPlayer } from '@academy/shared';
import { parseAmount, type PaymentEntry, type PaymentMethod } from '../quick-roster';

interface QuickPaymentRowProps {
  playerId: string;
  playerName: string;
  money: NonNullable<QuickRosterPlayer['money']>;
  isAr: boolean;
  currencyLabel: string;
  /** What is typed lives in the page: filtering the list never loses it, and finishing records it. */
  entry: PaymentEntry;
  isSaving: boolean;
  onChange: (entry: PaymentEntry) => void;
  onSave: () => void;
}

const METHODS: Array<{ value: PaymentMethod; ar: string; en: string }> = [
  { value: 'CASH', ar: 'كاش', en: 'Cash' },
  { value: 'BANK_TRANSFER', ar: 'تحويل', en: 'Transfer' },
  { value: 'CARD', ar: 'كارت', en: 'Card' },
  { value: 'POS', ar: 'ماكينة', en: 'POS' },
];

/**
 * What a player pays, typed next to his name while attendance is taken (owner decision 2026-12-29). Optional: leaving
 * it empty records nothing, and what he owes stays in the finance page. "Record" saves it at once; an amount left
 * typed is recorded when the attendance is finished (2026-12-30).
 */
export function QuickPaymentRow({
  playerId,
  playerName,
  money,
  isAr,
  currencyLabel,
  entry,
  isSaving,
  onChange,
  onSave,
}: QuickPaymentRowProps) {
  const { text, method } = entry;
  const amount = parseAmount(text);
  const invalid = text.trim() !== '' && amount === null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (amount !== null && !isSaving) onSave();
      }}
      data-testid={`quick-payment-${playerId}`}
      className="mt-2 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-2"
    >
      <div className="flex items-center gap-1.5">
        <Wallet className="h-4 w-4 shrink-0 text-(--text-muted)" aria-hidden />
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          disabled={isSaving}
          onChange={(e) => onChange({ text: e.target.value, method })}
          aria-label={isAr ? `المبلغ المدفوع من ${playerName}` : `Amount paid by ${playerName}`}
          aria-invalid={invalid}
          placeholder={isAr ? 'دفع كام؟ (اختياري)' : 'Paid (optional)'}
          className={`min-w-0 flex-1 rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) ${
            invalid ? 'border-rose-500' : 'border-(--border-subtle)'
          }`}
        />
        <select
          value={method}
          disabled={isSaving}
          onChange={(e) => onChange({ text, method: e.target.value as PaymentMethod })}
          aria-label={isAr ? 'طريقة الدفع' : 'Payment method'}
          className="shrink-0 rounded-lg border border-(--border-subtle) bg-[var(--bg-surface)] px-1.5 py-1.5 text-xs text-(--text-main) outline-none"
        >
          {METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {isAr ? m.ar : m.en}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={amount === null || isSaving}
          className="shrink-0 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
        >
          {isSaving ? (isAr ? 'بيتسجل...' : 'Saving...') : isAr ? 'سجّل' : 'Record'}
        </button>
      </div>
      {(money.outstanding > 0 || money.paidToday > 0) && (
        <p className="mt-1.5 flex flex-wrap gap-x-3 text-[11px] font-semibold">
          {money.outstanding > 0 && (
            <button
              type="button"
              onClick={() => onChange({ text: String(money.outstanding), method })}
              title={isAr ? 'اكتب المبلغ كله' : 'Fill in the whole balance'}
              className="text-amber-600 hover:underline"
            >
              {isAr
                ? `عليه ${money.outstanding.toLocaleString()} ${currencyLabel}`
                : `Owes ${money.outstanding.toLocaleString()} ${currencyLabel}`}
            </button>
          )}
          {money.paidToday > 0 && (
            <span className="text-emerald-600">
              {isAr
                ? `دفع النهارده ${money.paidToday.toLocaleString()} ${currencyLabel}`
                : `Paid today ${money.paidToday.toLocaleString()} ${currencyLabel}`}
            </span>
          )}
        </p>
      )}
    </form>
  );
}
