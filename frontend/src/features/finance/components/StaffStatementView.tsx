'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import type { StaffStatement, StaffStatementLine, StatementQuery } from '@academy/shared';
import { translatePaymentMethod } from '@/utils/data-translator';
import { balanceText, lineLabel, monthName, shortDate, staffRoleLabel } from '../expense-labels';
import { SECONDARY } from './fields';

const DATE =
  'rounded-lg border border-(--border-subtle) bg-(--bg-surface-subtle) px-2 py-1.5 text-xs text-(--text-main) outline-none focus:border-(--accent-primary)';

/** An account statement: what was earned, what was taken and what was received, with the balance after each line. */
export function StaffStatementView({
  statement,
  period,
  onPeriodChange,
  isAr,
  currencyLabel,
  lineAction,
}: {
  statement: StaffStatement;
  period: StatementQuery;
  onPeriodChange: (period: StatementQuery) => void;
  isAr: boolean;
  currencyLabel: string;
  /** The owner's corrections, next to a line. */
  lineAction?: (line: StaffStatementLine) => React.ReactNode;
}) {
  const amount = (n: number) => `${n.toLocaleString()} ${currencyLabel}`;
  const { totals } = statement;
  const facts = [
    { label: isAr ? 'المرتب الشهري' : 'Monthly salary', value: statement.monthlySalary },
    { label: isAr ? 'استحق' : 'Earned', value: totals.earned },
    { label: isAr ? 'خصومات' : 'Deductions', value: totals.deducted },
    { label: isAr ? 'مصروفات على حسابه' : 'Expenses on the account', value: totals.expenses },
    { label: isAr ? 'استلم' : 'Received', value: totals.received },
  ];

  return (
    <section
      aria-label={isAr ? 'كشف الحساب' : 'Account statement'}
      className="print-area rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-5 shadow-xs space-y-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-(--text-main)">
            <bdi>{statement.name}</bdi>
          </h2>
          <p className="text-xs text-(--text-muted)">{staffRoleLabel(statement.role, isAr)}</p>
        </div>
        <div className="text-end" data-testid="statement-balance">
          <div className="text-xs font-semibold text-(--text-muted)">
            {balanceText(statement.balance, isAr)}
          </div>
          <div
            className={`text-xl font-extrabold ${
              statement.balance < 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {amount(Math.abs(statement.balance))}
          </div>
        </div>
      </header>

      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
        {facts.map((f) => (
          <div key={f.label} className="rounded-xl bg-(--bg-surface-subtle) p-3">
            <dt className="text-(--text-muted)">{f.label}</dt>
            <dd className="font-bold text-(--text-main)">
              {f.value === null ? (isAr ? 'مش متحدد' : 'Not set') : amount(f.value)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-2 text-xs print:hidden">
        <label className="flex items-center gap-1.5 text-(--text-muted)">
          {isAr ? 'من' : 'From'}
          <input
            type="date"
            className={DATE}
            value={period.from ?? ''}
            max={period.to}
            onChange={(e) => onPeriodChange({ ...period, from: e.target.value || undefined })}
          />
        </label>
        <label className="flex items-center gap-1.5 text-(--text-muted)">
          {isAr ? 'لحد' : 'To'}
          <input
            type="date"
            className={DATE}
            value={period.to ?? ''}
            min={period.from}
            onChange={(e) => onPeriodChange({ ...period, to: e.target.value || undefined })}
          />
        </label>
        {(period.from || period.to) && (
          <button
            type="button"
            onClick={() => onPeriodChange({})}
            className="font-semibold text-(--accent-primary)"
          >
            {isAr ? 'كل المدة' : 'All time'}
          </button>
        )}
        <button type="button" onClick={() => window.print()} className={`${SECONDARY} ms-auto`}>
          <Printer className="h-3.5 w-3.5" />
          {isAr ? 'طباعة' : 'Print'}
        </button>
      </div>

      {statement.lines.length === 0 ? (
        <p className="py-8 text-center text-xs text-(--text-muted)">
          {isAr ? 'مفيش معاملات في المدة دي.' : 'Nothing recorded in this period.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-start text-xs">
            <thead>
              <tr className="border-b border-(--border-subtle) text-(--text-muted)">
                <Th>{isAr ? 'التاريخ' : 'Date'}</Th>
                <Th>{isAr ? 'البيان' : 'Details'}</Th>
                <Th>{isAr ? 'المبلغ' : 'Amount'}</Th>
                <Th>{isAr ? 'الرصيد' : 'Balance'}</Th>
                {lineAction && <Th className="print:hidden">{isAr ? 'إجراء' : 'Action'}</Th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-(--border-subtle)">
              {statement.lines.map((l) => (
                <tr key={l.id} data-line-kind={l.kind}>
                  <td className="py-2.5 pe-3 whitespace-nowrap text-(--text-muted)">
                    {shortDate(l.date, isAr)}
                  </td>
                  <td className="py-2.5 pe-3">
                    <div className="font-bold text-(--text-main)">
                      {lineLabel(l.kind, isAr)}
                      {l.month && ` ${monthName(l.month, isAr)}`}
                    </div>
                    <div className="text-(--text-muted)">
                      {[
                        l.note,
                        l.paymentMethod &&
                          translatePaymentMethod(l.paymentMethod, isAr ? 'ar' : 'en'),
                        l.recordedByName &&
                          (isAr ? `سجّله ${l.recordedByName}` : `by ${l.recordedByName}`),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </td>
                  <td
                    className={`py-2.5 pe-3 whitespace-nowrap font-bold ${
                      l.effect > 0
                        ? 'text-emerald-600'
                        : l.effect < 0
                          ? 'text-rose-600'
                          : 'text-(--text-muted)'
                    }`}
                  >
                    <bdi>
                      {l.effect > 0 ? '+' : l.effect < 0 ? '-' : ''}
                      {l.amount.toLocaleString()}
                    </bdi>
                  </td>
                  <td className="py-2.5 pe-3 whitespace-nowrap text-(--text-main)">
                    <bdi>{l.balance.toLocaleString()}</bdi>
                  </td>
                  {lineAction && <td className="py-2.5 print:hidden">{lineAction(l)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {statement.from && (
            <p className="pt-2 text-xs text-(--text-muted)">
              {isAr ? 'الرصيد قبل المدة: ' : 'Balance before the period: '}
              <bdi>{statement.opening.toLocaleString()}</bdi>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Th({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <th scope="col" className={`py-2 pe-3 text-start font-semibold ${className}`}>
      {children}
    </th>
  );
}
