'use client';

import React, { useRef, useState } from 'react';
import { Wallet } from 'lucide-react';
import type { QuickPaymentRequest, QuickRosterPlayer } from '@academy/shared';
import { apiClient } from '@/api/client';
import { useToast } from '@/components/ui/Toast';
import { getErrorMessage } from '@/lib/http/api-error';
import { parseAmount, paymentAttempt, type PaymentAttempt } from '../quick-roster';

type PlayerMoney = NonNullable<QuickRosterPlayer['money']>;
type Method = NonNullable<QuickPaymentRequest['paymentMethod']>;

interface QuickPaymentRowProps {
  playerId: string;
  playerName: string;
  money: PlayerMoney;
  /** The branch of the group he trains with, when known (the server uses his first branch otherwise). */
  branchId?: string;
  isAr: boolean;
  currencyLabel: string;
  /** The typed text lives in the page, so filtering the list never loses it. */
  text: string;
  onTextChange: (text: string) => void;
  onPaid: (money: PlayerMoney) => void;
}

const METHODS: Array<{ value: Method; ar: string; en: string }> = [
  { value: 'CASH', ar: 'كاش', en: 'Cash' },
  { value: 'BANK_TRANSFER', ar: 'تحويل', en: 'Transfer' },
  { value: 'CARD', ar: 'كارت', en: 'Card' },
  { value: 'POS', ar: 'ماكينة', en: 'POS' },
];

/**
 * What a player pays, typed next to his name while attendance is taken (owner decision 2026-12-29). Optional: leaving
 * it empty records nothing, and what he owes stays in the finance page. Saved at once, apart from the attendance.
 */
export function QuickPaymentRow({
  playerId,
  playerName,
  money,
  branchId,
  isAr,
  currencyLabel,
  text,
  onTextChange,
  onPaid,
}: QuickPaymentRowProps) {
  const { toast } = useToast();
  const [method, setMethod] = useState<Method>('CASH');
  const [isSaving, setIsSaving] = useState(false);
  // Kept while the same payment is retried, so a lost answer never records it twice.
  const attempt = useRef<PaymentAttempt | null>(null);

  const amount = parseAmount(text);
  const invalid = text.trim() !== '' && amount === null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amount === null || isSaving) return;
    const current = paymentAttempt(attempt.current, `${amount}|${method}|${branchId ?? ''}`, () =>
      crypto.randomUUID(),
    );
    attempt.current = current;
    setIsSaving(true);
    try {
      const res = await apiClient.attendance.quickPayment({
        playerId,
        amount,
        paymentMethod: method,
        branchId,
        idempotencyKey: current.key,
      });
      attempt.current = null;
      onPaid(res.money);
      onTextChange('');
      toast.success(
        isAr
          ? `اتسجل ${res.amount.toLocaleString()} ${currencyLabel} من ${playerName}`
          : `${res.amount.toLocaleString()} ${currencyLabel} recorded from ${playerName}`,
      );
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر تسجيل المبلغ' : 'Could not record the payment'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void save(e)}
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
          onChange={(e) => onTextChange(e.target.value)}
          aria-label={isAr ? `المبلغ المدفوع من ${playerName}` : `Amount paid by ${playerName}`}
          aria-invalid={invalid}
          placeholder={isAr ? 'دفع كام؟ (اختياري)' : 'Paid (optional)'}
          className={`min-w-0 flex-1 rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) ${
            invalid ? 'border-rose-500' : 'border-(--border-subtle)'
          }`}
        />
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value as Method)}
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
              onClick={() => onTextChange(String(money.outstanding))}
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
