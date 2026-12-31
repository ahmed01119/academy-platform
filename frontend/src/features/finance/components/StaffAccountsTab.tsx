'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type {
  StaffAccountsResponse,
  StaffStatement,
  StaffStatementLine,
  StatementQuery,
} from '@academy/shared';
import { apiClient } from '@/api/client';
import { ErrorState } from '@/components/ui/ErrorState';
import { PromptModal } from '@/components/ui/PromptModal';
import { useToast } from '@/components/ui/Toast';
import { parseAmount } from '@/features/attendance/quick-roster';
import { getErrorMessage } from '@/lib/http/api-error';
import {
  balanceText,
  lineLabel,
  monthName,
  requireReason,
  shortDate,
  staffRoleLabel,
} from '../expense-labels';
import { PRIMARY, SECONDARY } from './fields';
import { PayStaffModal } from './PayStaffModal';
import { StaffStatementView } from './StaffStatementView';

/** The owner's view of everyone's pay (2026-12-31): the salary, pay day, and each person's statement. */
export function StaffAccountsTab({
  isAr,
  currencyLabel,
  canManage,
  onChanged,
}: {
  isAr: boolean;
  currencyLabel: string;
  /** Sets salaries and records pay; platform staff only look. */
  canManage: boolean;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [accounts, setAccounts] = useState<StaffAccountsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [period, setPeriod] = useState<StatementQuery>({});
  const [statement, setStatement] = useState<StaffStatement | null>(null);
  /** The whole statement: pay day needs every recorded salary, whatever period is on screen. */
  const [paying, setPaying] = useState<StaffStatement | null>(null);
  const [isEditingSalary, setIsEditingSalary] = useState(false);
  const [correcting, setCorrecting] = useState<StaffStatementLine | null>(null);
  const latest = useRef(0);

  const loadList = useCallback(async () => {
    try {
      setAccounts(await apiClient.finance.listStaffAccounts());
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, isAr ? 'تعذر تحميل الحسابات' : 'Could not load the accounts'));
    }
  }, [isAr]);
  useEffect(() => void loadList(), [loadList]);

  const loadStatement = useCallback(async () => {
    if (!openId) return;
    const turn = ++latest.current;
    try {
      const next = await apiClient.finance.getStaffStatement(openId, period);
      if (turn !== latest.current) return;
      setStatement(next);
      setError(null);
    } catch (err) {
      if (turn === latest.current)
        setError(
          getErrorMessage(err, isAr ? 'تعذر تحميل كشف الحساب' : 'Could not load the statement'),
        );
    }
  }, [openId, period, isAr]);
  useEffect(() => void loadStatement(), [loadStatement]);

  const open = (userId: string | null) => {
    latest.current++;
    setOpenId(userId);
    setStatement(null);
    setPeriod({});
    setError(null);
  };
  const changed = () => {
    void loadList();
    void loadStatement();
    onChanged();
  };

  const openPay = async (userId: string) => {
    try {
      setPaying(await apiClient.finance.getStaffStatement(userId));
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر فتح القبض' : 'Could not open pay day'));
    }
  };

  const saveSalary = async (text = '') => {
    if (!openId) return;
    const salary = text === '' ? null : parseAmount(text);
    if (text !== '' && salary === null)
      throw new Error(isAr ? 'اكتب مبلغ صحيح' : 'Not a valid amount');
    await apiClient.finance.setStaffSalary(openId, { monthlySalary: salary });
    toast.success(isAr ? 'المرتب اتحفظ' : 'Salary saved');
    changed();
  };

  const correct = async (text?: string) => {
    if (!correcting) return;
    const reason = requireReason(text, isAr);
    // Money and expenses are reversed in the ledger; a salary, bonus or deduction is voided.
    if (correcting.kind === 'PAYMENT' || isExpense(correcting))
      await apiClient.finance.reverseTransaction(correcting.id, { reason });
    else await apiClient.finance.voidStaffEntry(correcting.id, { reason });
    toast.success(isAr ? 'المعاملة اتلغت' : 'Entry cancelled');
    changed();
  };

  return (
    <div className="space-y-4">
      {error && (
        <ErrorState
          message={error}
          onRetry={() => (openId ? void loadStatement() : void loadList())}
        />
      )}

      {openId ? (
        <>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button type="button" onClick={() => open(null)} className={SECONDARY}>
              <ArrowRight className="h-3.5 w-3.5 ltr:rotate-180" />
              {isAr ? 'كل الحسابات' : 'All accounts'}
            </button>
            {canManage && statement && (
              <>
                <button
                  type="button"
                  onClick={() => setIsEditingSalary(true)}
                  className={SECONDARY}
                >
                  {isAr ? 'تحديد المرتب' : 'Set salary'}
                </button>
                <button type="button" onClick={() => void openPay(openId)} className={PRIMARY}>
                  {isAr ? 'تسجيل قبض' : 'Record pay'}
                </button>
              </>
            )}
          </div>
          {statement ? (
            <StaffStatementView
              statement={statement}
              period={period}
              onPeriodChange={setPeriod}
              isAr={isAr}
              currencyLabel={currencyLabel}
              lineAction={
                canManage
                  ? (line) => (
                      <button
                        type="button"
                        onClick={() => setCorrecting(line)}
                        aria-label={
                          isAr
                            ? `إلغاء ${lineLabel(line.kind, isAr)}`
                            : `Cancel ${lineLabel(line.kind, isAr)}`
                        }
                        className="font-semibold text-rose-600 hover:underline"
                      >
                        {isAr ? 'إلغاء' : 'Cancel'}
                      </button>
                    )
                  : undefined
              }
            />
          ) : (
            !error && <Loading isAr={isAr} />
          )}
        </>
      ) : accounts ? (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {accounts.items.map((a) => (
            <li
              key={a.userId}
              data-staff-id={a.userId}
              className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs space-y-3 text-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-(--text-main)">
                    <bdi>{a.name}</bdi>
                  </div>
                  <div className="text-(--text-muted)">
                    {staffRoleLabel(a.role, isAr)}
                    {!a.isActive && (isAr ? ' · حسابه موقوف' : ' · inactive')}
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <div className="text-(--text-muted)">{balanceText(a.balance, isAr)}</div>
                  {a.balance !== 0 && (
                    <div
                      className={`text-sm font-extrabold ${
                        a.balance < 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {Math.abs(a.balance).toLocaleString()} {currencyLabel}
                    </div>
                  )}
                </div>
              </div>
              <div className="text-(--text-muted)">
                {isAr ? 'المرتب: ' : 'Salary: '}
                {a.monthlySalary
                  ? `${a.monthlySalary.toLocaleString()} ${currencyLabel}`
                  : isAr
                    ? 'مش متحدد'
                    : 'not set'}
                {a.lastSalaryMonth &&
                  ` · ${isAr ? 'آخر مرتب ' : 'last salary '}${monthName(a.lastSalaryMonth, isAr)}`}
                {a.lastPaidAt &&
                  ` · ${isAr ? 'آخر قبض ' : 'last paid '}${shortDate(a.lastPaidAt, isAr)}`}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => open(a.userId)} className={SECONDARY}>
                  {isAr ? 'كشف الحساب' : 'Statement'}
                </button>
                {canManage && (
                  <button type="button" onClick={() => void openPay(a.userId)} className={PRIMARY}>
                    {isAr ? 'تسجيل قبض' : 'Record pay'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        !error && <Loading isAr={isAr} />
      )}

      {paying && accounts && (
        <PayStaffModal
          statement={paying}
          currentMonth={accounts.currentMonth}
          isAr={isAr}
          currencyLabel={currencyLabel}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            changed();
          }}
        />
      )}
      <PromptModal
        isOpen={isEditingSalary}
        onClose={() => setIsEditingSalary(false)}
        title={isAr ? 'المرتب الشهري' : 'Monthly salary'}
        description={
          isAr
            ? 'بيظهر جاهز وقت تسجيل القبض. سيبه فاضي لو ملوش مرتب ثابت.'
            : 'Filled in for you on pay day. Leave it empty for no fixed salary.'
        }
        inputLabel={`${isAr ? 'المبلغ' : 'Amount'} (${currencyLabel})`}
        defaultValue={statement?.monthlySalary ? String(statement.monthlySalary) : ''}
        confirmText={isAr ? 'احفظ' : 'Save'}
        cancelText={isAr ? 'رجوع' : 'Back'}
        onConfirm={saveSalary}
      />
      <PromptModal
        isOpen={correcting !== null}
        onClose={() => setCorrecting(null)}
        title={isAr ? 'إلغاء المعاملة' : 'Cancel this entry'}
        description={
          correcting
            ? `${lineLabel(correcting.kind, isAr)}: ${correcting.amount.toLocaleString()} ${currencyLabel}`
            : undefined
        }
        inputLabel={isAr ? 'السبب' : 'Reason'}
        requireInput
        isDestructive
        confirmText={isAr ? 'الغي المعاملة' : 'Cancel entry'}
        cancelText={isAr ? 'رجوع' : 'Back'}
        onConfirm={correct}
      />
    </div>
  );
}

const isExpense = (line: StaffStatementLine) =>
  line.kind === 'EXPENSE' || line.kind === 'ACADEMY_EXPENSE';

function Loading({ isAr }: { isAr: boolean }) {
  return (
    <p role="status" className="py-8 text-center text-xs text-(--text-muted)">
      {isAr ? 'بيحمّل...' : 'Loading...'}
    </p>
  );
}
