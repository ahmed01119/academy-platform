'use client';

import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { PlayerSubscriptionItem } from '@academy/shared';
import { useLocale } from '@/contexts/locale-context';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';
import { localDateString } from '@/lib/dates';

export interface UnpaidBalancesCardProps {
  /** Subscriptions with an unpaid balance, the longest overdue first. */
  subscriptions: PlayerSubscriptionItem[];
  /** The whole unpaid amount of the academy (the list may be only its first page). */
  total: number;
  onCollectPayment: (sub: PlayerSubscriptionItem) => void;
}

/**
 * Money players still owe, next to the transactions (owner decision 2026-12-29): paying is never required to take
 * attendance, so what is not paid shows up here.
 */
export function UnpaidBalancesCard({
  subscriptions,
  total,
  onCollectPayment,
}: UnpaidBalancesCardProps) {
  const { locale } = useLocale();
  const { label: currencyLabel } = useAcademyCurrency();
  const isAr = locale === 'ar';
  const today = localDateString();

  return (
    <section
      aria-labelledby="unpaid-balances-title"
      className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-5 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id="unpaid-balances-title"
          className="flex items-center gap-2 text-sm font-bold text-(--text-main)"
        >
          <AlertCircle className="h-4 w-4 text-amber-500" />
          {isAr ? 'فلوس لسه على اللاعيبة' : 'Unpaid by players'}
        </h3>
        <span className="text-sm font-extrabold text-amber-600 dark:text-amber-400">
          {total.toLocaleString()} {currencyLabel}
        </span>
      </div>
      {subscriptions.length === 0 ? (
        <p className="py-4 text-center text-xs text-(--text-muted)">
          {isAr ? 'مفيش فلوس متأخرة على حد.' : 'Nobody owes anything.'}
        </p>
      ) : (
        <ul className="max-h-80 divide-y divide-(--border-subtle) overflow-y-auto">
          {subscriptions.map((sub) => {
            const dueDate = String(sub.dueDate).slice(0, 10);
            const overdue = dueDate < today;
            return (
              <li key={sub.id} className="flex items-center gap-3 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold text-(--text-main)">{sub.playerName}</div>
                  <div className={overdue ? 'text-rose-600' : 'text-(--text-muted)'}>
                    {overdue
                      ? isAr
                        ? `متأخر من ${dueDate}`
                        : `Overdue since ${dueDate}`
                      : isAr
                        ? `ميعاده ${dueDate}`
                        : `Due ${dueDate}`}
                  </div>
                </div>
                <span className="shrink-0 font-extrabold text-amber-600 dark:text-amber-400">
                  {sub.outstandingBalance.toLocaleString()} {currencyLabel}
                </span>
                <button
                  type="button"
                  onClick={() => onCollectPayment(sub)}
                  className="shrink-0 rounded-lg border border-(--border-subtle) px-2.5 py-1.5 font-semibold text-(--accent-primary) hover:border-(--accent-primary) print:hidden"
                >
                  {isAr ? 'تحصيل' : 'Collect'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
