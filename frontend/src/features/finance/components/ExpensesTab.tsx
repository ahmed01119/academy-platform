'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PlusCircle } from 'lucide-react';
import {
  EXPENSE_PARTIES,
  type ExpenseItem,
  type ExpenseListResponse,
  type ExpenseParty,
  type ExpenseStatus,
} from '@academy/shared';
import { apiClient } from '@/api/client';
import { ErrorState } from '@/components/ui/ErrorState';
import { PromptModal } from '@/components/ui/PromptModal';
import { useToast } from '@/components/ui/Toast';
import { getErrorMessage } from '@/lib/http/api-error';
import { expenseStatus, partyLabel, requireReason } from '../expense-labels';
import { ExpenseList } from './ExpenseList';
import { FIELD, PRIMARY, SECONDARY } from './fields';
import { RecordExpenseModal, type ExpensePeople } from './RecordExpenseModal';

const PAGE = 50;
const STATUSES: ExpenseStatus[] = ['PENDING', 'COMPLETED', 'REJECTED', 'REVERSED'];
const CARD = 'rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-5 shadow-xs';

interface Filters {
  from: string;
  to: string;
  party: '' | ExpenseParty;
  status: '' | ExpenseStatus;
}
const NO_FILTERS: Filters = { from: '', to: '', party: '', status: '' };

/** The owner's view of every expense (2026-12-31): who it was for, who spent it, and the ones waiting for a decision. */
export function ExpensesTab({
  isAr,
  currencyLabel,
  onChanged,
}: {
  isAr: boolean;
  currencyLabel: string;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<ExpenseListResponse | null>(null);
  const [pending, setPending] = useState<ExpenseItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<ExpensePeople | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ item: ExpenseItem; to: 'reject' | 'reverse' } | null>(
    null,
  );
  const latest = useRef(0);

  const load = useCallback(async () => {
    // Filters change faster than answers come back: only the last request is shown.
    const turn = ++latest.current;
    setError(null);
    try {
      const [list, waiting] = await Promise.all([
        apiClient.finance.listExpenses({
          from: filters.from || undefined,
          to: filters.to || undefined,
          party: filters.party || undefined,
          status: filters.status || undefined,
          limit,
        }),
        apiClient.finance.listExpenses({ status: 'PENDING', limit: 200 }),
      ]);
      if (turn !== latest.current) return;
      setData(list);
      setPending(waiting.items);
    } catch (err) {
      if (turn === latest.current)
        setError(
          getErrorMessage(err, isAr ? 'تعذر تحميل المصروفات' : 'Could not load the expenses'),
        );
    }
  }, [filters, limit, isAr]);
  useEffect(() => void load(), [load]);

  const changed = () => {
    void load();
    onChanged();
  };

  const openRecord = async () => {
    setIsOpening(true);
    try {
      setPeople(await apiClient.attendance.quickRoster());
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر تحميل الأسماء' : 'Could not load the names'));
    } finally {
      setIsOpening(false);
    }
  };

  const approve = async (item: ExpenseItem) => {
    setBusyId(item.id);
    try {
      await apiClient.finance.approveSessionExpense(item.id);
      toast.success(isAr ? 'اتوافق على المصروف' : 'Expense approved');
      changed();
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر تنفيذ الموافقة' : 'Could not approve it'));
      void load();
    } finally {
      setBusyId(null);
    }
  };

  const confirmAsked = async (reason?: string) => {
    if (!asking) return;
    const why = requireReason(reason, isAr);
    if (asking.to === 'reject') {
      await apiClient.finance.rejectSessionExpense(asking.item.id, { reason: why });
      toast.success(isAr ? 'اترفض المصروف' : 'Expense rejected');
    } else {
      await apiClient.finance.reverseTransaction(asking.item.id, { reason: why });
      toast.success(isAr ? 'المصروف اتلغى' : 'Expense cancelled');
    }
    changed();
  };

  const filter = (change: Partial<Filters>) => {
    setLimit(PAGE);
    setFilters((prev) => ({ ...prev, ...change }));
  };
  const isFiltered = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-(--text-muted)">
          {isAr
            ? 'كل مصروف: اتصرف في إيه، على مين، ومين اللي صرفه.'
            : 'Every expense: what for, for whom, and who spent it.'}
        </p>
        <button
          type="button"
          id="btn-record-expense"
          disabled={isOpening}
          onClick={() => void openRecord()}
          className={PRIMARY}
        >
          <PlusCircle className="h-4 w-4" />
          {isAr ? 'سجّل مصروف' : 'Record expense'}
        </button>
      </div>

      {pending.length > 0 && (
        <section
          aria-labelledby="pending-expenses"
          className="rounded-2xl border border-amber-500/50 bg-amber-500/5 p-5"
        >
          <h2 id="pending-expenses" className="text-sm font-bold text-(--text-main)">
            {isAr
              ? `مستني موافقتك (${pending.length})`
              : `Waiting for your approval (${pending.length})`}
          </h2>
          <ExpenseList
            items={pending}
            isAr={isAr}
            currencyLabel={currencyLabel}
            actions={(item) => (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void approve(item)}
                  className={PRIMARY}
                >
                  {isAr ? 'موافق' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => setAsking({ item, to: 'reject' })}
                  className={SECONDARY}
                >
                  {isAr ? 'رفض' : 'Reject'}
                </button>
              </div>
            )}
          />
        </section>
      )}

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {data && (
        <>
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <Total
              label={isAr ? 'إجمالي المصروفات' : 'Total expenses'}
              value={data.total}
              currencyLabel={currencyLabel}
            />
            {EXPENSE_PARTIES.map((p) => (
              <Total
                key={p}
                label={partyLabel(p, isAr)}
                value={data.totals[p]}
                currencyLabel={currencyLabel}
              />
            ))}
            <Total
              label={isAr ? 'لسه على اللاعيبة' : 'Still owed by players'}
              value={data.owedByPlayers}
              currencyLabel={currencyLabel}
            />
          </dl>

          <section className={CARD} aria-label={isAr ? 'المصروفات' : 'Expenses'}>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <select
                aria-label={isAr ? 'يخص مين' : 'For whom'}
                value={filters.party}
                onChange={(e) => filter({ party: e.target.value as Filters['party'] })}
                className={FIELD}
              >
                <option value="">{isAr ? 'يخص أي حد' : 'For anyone'}</option>
                {EXPENSE_PARTIES.map((p) => (
                  <option key={p} value={p}>
                    {partyLabel(p, isAr)}
                  </option>
                ))}
              </select>
              <select
                aria-label={isAr ? 'الحالة' : 'Status'}
                value={filters.status}
                onChange={(e) => filter({ status: e.target.value as Filters['status'] })}
                className={FIELD}
              >
                <option value="">{isAr ? 'كل الحالات' : 'Any status'}</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {expenseStatus(s, isAr).label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label={isAr ? 'من تاريخ' : 'From'}
                value={filters.from}
                max={filters.to || undefined}
                onChange={(e) => filter({ from: e.target.value })}
                className={FIELD}
              />
              <input
                type="date"
                aria-label={isAr ? 'لحد تاريخ' : 'To'}
                value={filters.to}
                min={filters.from || undefined}
                onChange={(e) => filter({ to: e.target.value })}
                className={FIELD}
              />
            </div>
            {data.items.length === 0 ? (
              <p className="py-8 text-center text-xs text-(--text-muted)">
                {isFiltered
                  ? isAr
                    ? 'مفيش مصروفات بالاختيارات دي.'
                    : 'No expenses match.'
                  : isAr
                    ? 'لسه مفيش مصروفات متسجلة.'
                    : 'No expenses recorded yet.'}
              </p>
            ) : (
              <ExpenseList
                items={data.items}
                isAr={isAr}
                currencyLabel={currencyLabel}
                actions={(item) =>
                  // Cancelling is refused while the player has paid part of it back.
                  item.status === 'COMPLETED' && item.repaid === 0 ? (
                    <button
                      type="button"
                      onClick={() => setAsking({ item, to: 'reverse' })}
                      className="text-[11px] font-semibold text-rose-600 hover:underline print:hidden"
                    >
                      {isAr ? 'إلغاء المصروف' : 'Cancel this expense'}
                    </button>
                  ) : null
                }
              />
            )}
            {data.items.length < data.count && limit < 200 && (
              <button
                type="button"
                onClick={() => setLimit((n) => Math.min(200, n + PAGE))}
                className={`${SECONDARY} mt-3 w-full`}
              >
                {isAr ? 'اعرض أكتر' : 'Show more'}
              </button>
            )}
          </section>
        </>
      )}

      {people && (
        <RecordExpenseModal
          isOpen
          onClose={() => setPeople(null)}
          people={people}
          isAr={isAr}
          currencyLabel={currencyLabel}
          onRecorded={changed}
        />
      )}
      <PromptModal
        isOpen={asking !== null}
        onClose={() => setAsking(null)}
        title={
          asking?.to === 'reject'
            ? isAr
              ? 'رفض المصروف'
              : 'Reject the expense'
            : isAr
              ? 'إلغاء المصروف'
              : 'Cancel the expense'
        }
        description={
          asking
            ? `${asking.item.amount.toLocaleString()} ${currencyLabel}: ${asking.item.notes ?? ''}`
            : undefined
        }
        inputLabel={isAr ? 'السبب' : 'Reason'}
        requireInput
        isDestructive
        confirmText={
          asking?.to === 'reject' ? (isAr ? 'ارفض' : 'Reject') : isAr ? 'الغي المصروف' : 'Cancel it'
        }
        cancelText={isAr ? 'رجوع' : 'Back'}
        onConfirm={confirmAsked}
      />
    </div>
  );
}

function Total({
  label,
  value,
  currencyLabel,
}: {
  label: string;
  value: number;
  currencyLabel: string;
}) {
  return (
    <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
      <dt className="text-[11px] font-semibold text-(--text-muted)">{label}</dt>
      <dd className="text-lg font-extrabold text-(--text-main)">
        {value.toLocaleString()} <span className="text-xs font-normal">{currencyLabel}</span>
      </dd>
    </div>
  );
}
