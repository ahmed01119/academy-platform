'use client';

import React from 'react';
import type { ExpenseItem } from '@academy/shared';
import { translatePaymentMethod } from '@/utils/data-translator';
import { expenseStatus, partyLabel, shortDate } from '../expense-labels';

/** Expenses: what it was for, for whom, who spent it, and what became of it. */
export function ExpenseList({
  items,
  isAr,
  currencyLabel,
  actions,
}: {
  items: ExpenseItem[];
  isAr: boolean;
  currencyLabel: string;
  actions?: (item: ExpenseItem) => React.ReactNode;
}) {
  return (
    <ul className="divide-y divide-(--border-subtle)">
      {items.map((e) => {
        const status = expenseStatus(e.status, isAr);
        const isVoid = e.status === 'REJECTED' || e.status === 'REVERSED';
        return (
          <li key={e.id} data-expense-id={e.id} className="space-y-1.5 py-3 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-bold text-(--text-main) break-words">{e.notes}</div>
                <div className="text-(--text-main)">
                  <span className="rounded-md bg-(--badge-bg) px-1.5 py-0.5 font-semibold text-(--accent-primary)">
                    {partyLabel(e.party, isAr)}
                  </span>{' '}
                  {e.personName && <bdi className="font-semibold">{e.personName}</bdi>}
                  {e.personName && (
                    <span className="text-(--text-muted)">
                      {' · '}
                      {e.chargedToPerson
                        ? e.party === 'PLAYER'
                          ? isAr
                            ? 'مطلوب منه'
                            : 'he owes it'
                          : isAr
                            ? 'يتخصم من قبضه'
                            : 'taken from his pay'
                        : isAr
                          ? 'على الأكاديمية'
                          : 'paid by the academy'}
                    </span>
                  )}
                </div>
                <div className="text-(--text-muted)">
                  {isAr ? 'صرفه ' : 'Spent by '}
                  <bdi>{e.recordedByName}</bdi>
                  {' · '}
                  {shortDate(e.createdAt, isAr)}
                  {' · '}
                  {translatePaymentMethod(e.paymentMethod, isAr ? 'ar' : 'en')}
                  {e.branchName && <> · {e.branchName}</>}
                </div>
                {e.rejectionReason && (
                  <div className="text-rose-600">
                    {isAr ? 'سبب الرفض: ' : 'Rejected because: '}
                    {e.rejectionReason}
                  </div>
                )}
              </div>
              <div className="shrink-0 text-end">
                <div
                  className={`text-sm font-extrabold ${isVoid ? 'line-through text-(--text-muted)' : 'text-(--text-main)'}`}
                >
                  {e.amount.toLocaleString()} {currencyLabel}
                </div>
                <div className={`font-semibold ${status.style}`}>{status.label}</div>
                {e.outstanding > 0 && (
                  <div className="text-amber-600">
                    {isAr
                      ? `باقي ${e.outstanding.toLocaleString()}`
                      : `${e.outstanding.toLocaleString()} left`}
                  </div>
                )}
              </div>
            </div>
            {actions?.(e)}
          </li>
        );
      })}
    </ul>
  );
}
