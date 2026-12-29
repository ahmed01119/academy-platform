'use client';

import React, { useState } from 'react';
import { CheckCircle2, Wallet } from 'lucide-react';
import type { QuickPlayerMoney, QuickRosterResponse } from '@academy/shared';
import {
  EMPTY_FEE,
  paymentProblem,
  readFee,
  type FeeChoice,
  type PaymentEntry,
  type PaymentMethod,
} from '../quick-roster';
import { SubscriptionFeeFields } from './SubscriptionFeeFields';

interface QuickPaymentRowProps {
  playerId: string;
  playerName: string;
  money: QuickPlayerMoney;
  plans: NonNullable<QuickRosterResponse['plans']>;
  isAr: boolean;
  currencyLabel: string;
  /** What is typed lives in the page: filtering the list never loses it, and finishing records it. */
  entry: PaymentEntry;
  isSaving: boolean;
  onChange: (entry: PaymentEntry) => void;
  onSave: () => void;
  /** Saves the player's subscription; resolves to false when it was not saved. */
  onSetFee: (fee: NonNullable<ReturnType<typeof readFee>>) => Promise<boolean>;
}

const METHODS: Array<{ value: PaymentMethod; ar: string; en: string }> = [
  { value: 'CASH', ar: 'كاش', en: 'Cash' },
  { value: 'BANK_TRANSFER', ar: 'تحويل', en: 'Transfer' },
  { value: 'CARD', ar: 'كارت', en: 'Card' },
  { value: 'POS', ar: 'ماكينة', en: 'POS' },
];

const SAVE_BUTTON =
  'shrink-0 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40 disabled:cursor-not-allowed';

function unpaidLabel(count: number, isAr: boolean): string {
  if (!isAr) return `${count} unpaid subscriptions`;
  if (count === 2) return 'عليه اشتراكين';
  return `عليه ${count} ${count <= 10 ? 'اشتراكات' : 'اشتراك'}`;
}

/**
 * A player's subscription next to his name while attendance is taken (owner decisions 2026-12-29 and 2026-12-30): paid,
 * partly paid with what is left, or several unpaid months added up. Never required. Recording is closed once he owes
 * nothing and opens again when his next period starts. "Record" saves at once; an amount left typed is recorded when
 * the attendance is finished.
 */
export function QuickPaymentRow({
  playerId,
  playerName,
  money,
  plans,
  isAr,
  currencyLabel,
  entry,
  isSaving,
  onChange,
  onSave,
  onSetFee,
}: QuickPaymentRowProps) {
  const [isEditingFee, setIsEditingFee] = useState(false);
  const [fee, setFee] = useState<FeeChoice>(EMPTY_FEE);
  const [isSavingFee, setIsSavingFee] = useState(false);
  const { subscription, outstanding } = money;
  const amountOf = (n: number) => `${n.toLocaleString()} ${currencyLabel}`;

  if (!subscription || isEditingFee) {
    const chosen = readFee(fee);
    const save = async () => {
      if (!chosen || isSavingFee) return;
      setIsSavingFee(true);
      const saved = await onSetFee(chosen);
      setIsSavingFee(false);
      if (!saved) return;
      setIsEditingFee(false);
      setFee(EMPTY_FEE);
    };
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        data-testid={`quick-fee-${playerId}`}
        className="mt-2 space-y-1.5 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-2"
      >
        <p className="text-[11px] font-semibold text-(--text-muted)">
          {subscription
            ? isAr
              ? 'تعديل قيمة الاشتراك'
              : 'Correct the subscription fee'
            : isAr
              ? 'مالوش اشتراك متسجل. حدد اشتراكه، وهيتحسب من أول حصة حضرها.'
              : 'No subscription yet. Set it; it counts from his first attended session.'}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <SubscriptionFeeFields
            idPrefix={`quick-fee-${playerId}`}
            plans={plans}
            value={fee}
            onChange={setFee}
            isAr={isAr}
            currencyLabel={currencyLabel}
            disabled={isSavingFee}
          />
          <button type="submit" disabled={!chosen || isSavingFee} className={SAVE_BUTTON}>
            {isSavingFee ? (isAr ? 'بيتحفظ...' : 'Saving...') : isAr ? 'احفظ الاشتراك' : 'Save'}
          </button>
          {subscription && (
            <button
              type="button"
              onClick={() => setIsEditingFee(false)}
              className="px-1 text-xs font-semibold text-(--text-muted)"
            >
              {isAr ? 'رجوع' : 'Back'}
            </button>
          )}
        </div>
      </form>
    );
  }

  const { text, method } = entry;
  const isPaid = outstanding <= 0;
  const problem = paymentProblem(text, outstanding);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() !== '' && !problem && !isPaid && !isSaving) onSave();
      }}
      data-testid={`quick-payment-${playerId}`}
      data-paid={isPaid}
      className="mt-2 rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) p-2"
    >
      <p className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-semibold">
        {isPaid ? (
          <span className="inline-flex items-center gap-1 text-emerald-600">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            {isAr ? 'دافع الاشتراك' : 'Subscription paid'}
            {subscription.nextDueDate &&
              (isAr
                ? ` · الجديد يوم ${subscription.nextDueDate}`
                : ` · next due ${subscription.nextDueDate}`)}
          </span>
        ) : (
          <>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => onChange({ text: String(outstanding), method })}
              title={isAr ? 'اكتب المبلغ كله' : 'Fill in the whole balance'}
              className="text-amber-600 hover:underline"
            >
              {subscription.partlyPaid > 0
                ? isAr
                  ? `دفع ${amountOf(subscription.partlyPaid)} ومتبقي ${amountOf(outstanding)}`
                  : `Paid ${amountOf(subscription.partlyPaid)}, ${amountOf(outstanding)} left`
                : isAr
                  ? `مدفعش: عليه ${amountOf(outstanding)}`
                  : `Not paid: owes ${amountOf(outstanding)}`}
            </button>
            {subscription.unpaidCount > 1 && (
              <span className="rounded-md bg-rose-500/10 px-1.5 py-0.5 text-rose-600">
                {unpaidLabel(subscription.unpaidCount, isAr)}
              </span>
            )}
            {subscription.unpaidSince && (
              <span className="text-(--text-muted)">
                {isAr ? `من ${subscription.unpaidSince}` : `since ${subscription.unpaidSince}`}
              </span>
            )}
          </>
        )}
        {money.paidToday > 0 && (
          <span className="text-emerald-600">
            {isAr
              ? `دفع النهارده ${amountOf(money.paidToday)}`
              : `Paid today ${amountOf(money.paidToday)}`}
          </span>
        )}
        {subscription.canEditFee && (
          <button
            type="button"
            onClick={() => setIsEditingFee(true)}
            className="text-(--accent-primary) hover:underline"
          >
            {isAr ? 'تعديل القيمة' : 'Edit fee'}
          </button>
        )}
      </p>
      <div className="flex items-center gap-1.5">
        <Wallet className="h-4 w-4 shrink-0 text-(--text-muted)" aria-hidden />
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          disabled={isSaving || (isPaid && text === '')}
          onChange={(e) => onChange({ text: e.target.value, method })}
          aria-label={isAr ? `المبلغ المدفوع من ${playerName}` : `Amount paid by ${playerName}`}
          aria-invalid={Boolean(problem)}
          placeholder={
            isPaid
              ? isAr
                ? 'مفيش حاجة عليه'
                : 'Nothing owed'
              : isAr
                ? 'دفع كام؟ (اختياري)'
                : 'Paid (optional)'
          }
          className={`min-w-0 flex-1 rounded-lg border bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) disabled:opacity-60 ${
            problem ? 'border-rose-500' : 'border-(--border-subtle)'
          }`}
        />
        <select
          value={method}
          disabled={isSaving || isPaid}
          onChange={(e) => onChange({ text, method: e.target.value as PaymentMethod })}
          aria-label={isAr ? 'طريقة الدفع' : 'Payment method'}
          className="shrink-0 rounded-lg border border-(--border-subtle) bg-[var(--bg-surface)] px-1.5 py-1.5 text-xs text-(--text-main) outline-none disabled:opacity-60"
        >
          {METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {isAr ? m.ar : m.en}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={isPaid || text.trim() === '' || Boolean(problem) || isSaving}
          className={SAVE_BUTTON}
        >
          {isSaving ? (isAr ? 'بيتسجل...' : 'Saving...') : isAr ? 'سجّل' : 'Record'}
        </button>
      </div>
      {problem === 'TOO_MUCH' && (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600">
          {isPaid
            ? isAr
              ? 'مسدد كل اللي عليه: امسح المبلغ'
              : 'He owes nothing: clear the amount'
            : isAr
              ? `أكتر من اللي عليه (${amountOf(outstanding)})`
              : `More than he owes (${amountOf(outstanding)})`}
        </p>
      )}
    </form>
  );
}
