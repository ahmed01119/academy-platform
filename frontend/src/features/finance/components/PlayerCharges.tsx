'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayerChargeItem, PlayerChargesResponse } from '@academy/shared';
import { apiClient } from '@/api/client';
import { useToast } from '@/components/ui/Toast';
import { parseAmount, saveAttempt, type SaveAttempt } from '@/features/attendance/quick-roster';
import { getErrorMessage } from '@/lib/http/api-error';
import { shortDate } from '../expense-labels';
import { PRIMARY } from './fields';

/** The expenses on a player's account, each paid back in full or in part (owner and admins, 2026-12-31). */
export function PlayerCharges({
  playerId,
  isAr,
  currencyLabel,
  onChanged,
}: {
  playerId: string;
  isAr: boolean;
  currencyLabel: string;
  onChanged?: (charges: PlayerChargesResponse) => void;
}) {
  const [charges, setCharges] = useState<PlayerChargesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setCharges(await apiClient.finance.getPlayerCharges(playerId));
    } catch (err) {
      setError(getErrorMessage(err, isAr ? 'تعذر تحميل المصروفات' : 'Could not load the expenses'));
    }
  }, [playerId, isAr]);
  useEffect(() => void load(), [load]);

  if (error) {
    return (
      <p role="alert" className="text-xs font-semibold text-rose-600">
        {error}{' '}
        <button type="button" onClick={() => void load()} className="underline">
          {isAr ? 'جرّب تاني' : 'Try again'}
        </button>
      </p>
    );
  }
  if (!charges) {
    return <p className="text-xs text-(--text-muted)">{isAr ? 'بيحمّل...' : 'Loading...'}</p>;
  }
  if (charges.items.length === 0) {
    return (
      <p className="text-xs text-(--text-muted)">
        {isAr ? 'مفيش مصروفات على حسابه.' : 'No expenses on his account.'}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-(--text-main)">
        {isAr ? 'الباقي عليه: ' : 'He still owes: '}
        {charges.outstanding.toLocaleString()} {currencyLabel}
      </p>
      <ul className="divide-y divide-(--border-subtle)">
        {charges.items.map((item) => (
          <ChargeRow
            key={item.id}
            item={item}
            isAr={isAr}
            currencyLabel={currencyLabel}
            onRepaid={(next) => {
              setCharges(next);
              onChanged?.(next);
            }}
          />
        ))}
      </ul>
    </div>
  );
}

function ChargeRow({
  item,
  isAr,
  currencyLabel,
  onRepaid,
}: {
  item: PlayerChargeItem;
  isAr: boolean;
  currencyLabel: string;
  onRepaid: (charges: PlayerChargesResponse) => void;
}) {
  const { toast } = useToast();
  const [text, setText] = useState(String(item.outstanding));
  const [isSaving, setIsSaving] = useState(false);
  const attempt = useRef<SaveAttempt | null>(null);
  useEffect(() => setText(String(item.outstanding)), [item.outstanding]);

  const amount = parseAmount(text);
  const isValid = amount !== null && amount <= item.outstanding;

  const repay = async () => {
    if (!isValid || isSaving) return;
    attempt.current = saveAttempt(attempt.current, JSON.stringify([amount, item.repaid]), () =>
      crypto.randomUUID(),
    );
    setIsSaving(true);
    try {
      const next = await apiClient.finance.repayExpense(item.id, {
        amount,
        idempotencyKey: attempt.current.key,
      });
      toast.success(isAr ? 'الدفعة اتسجلت' : 'Payment recorded');
      onRepaid(next);
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر تسجيل الدفعة' : 'Could not record the payment'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <li className="space-y-2 py-3 text-xs" data-charge-id={item.id}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-bold text-(--text-main) break-words">{item.description}</div>
          <div className="text-(--text-muted)">{shortDate(item.date, isAr)}</div>
        </div>
        <div className="shrink-0 text-end">
          <div className="font-bold text-(--text-main)">
            {item.amount.toLocaleString()} {currencyLabel}
          </div>
          {item.outstanding === 0 ? (
            <div className="font-semibold text-emerald-600">{isAr ? 'اتدفع' : 'Paid back'}</div>
          ) : (
            item.repaid > 0 && (
              <div className="text-(--text-muted)">
                {isAr
                  ? `دفع ${item.repaid.toLocaleString()}، باقي ${item.outstanding.toLocaleString()}`
                  : `${item.repaid.toLocaleString()} paid, ${item.outstanding.toLocaleString()} left`}
              </div>
            )
          )}
        </div>
      </div>
      {item.outstanding > 0 && (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void repay();
          }}
        >
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            disabled={isSaving}
            aria-invalid={!isValid}
            aria-label={isAr ? `المدفوع من: ${item.description}` : `Paid for: ${item.description}`}
            onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-(--border-subtle) bg-(--bg-surface-subtle) px-2.5 py-1.5 text-sm text-(--text-main) outline-none focus:border-(--accent-primary) aria-invalid:border-rose-500"
          />
          <button type="submit" disabled={!isValid || isSaving} className={PRIMARY}>
            {isAr ? 'دفع كاش' : 'Paid in cash'}
          </button>
        </form>
      )}
    </li>
  );
}
