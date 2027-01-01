'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HandCoins } from 'lucide-react';
import type { MyAccountResponse, StatementQuery } from '@academy/shared';
import { apiClient } from '@/api/client';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { ExpenseList } from '@/features/finance/components/ExpenseList';
import { StaffStatementView } from '@/features/finance/components/StaffStatementView';
import { NOTIFICATIONS_CHANGED_EVENT } from '@/features/realtime/realtime-events';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { getErrorMessage } from '@/lib/http/api-error';

/**
 * A member of staff's own account (owner decision 2026-12-31): pay, expenses and the balance. A new entry sends a
 * notification, so the open page follows it at once.
 */
export default function MyStatementPage() {
  const { user, activeTenant, isLoading } = useAuth();
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { label: currencyLabel } = useAcademyCurrency();
  useAccessGuard('authenticated');

  const [period, setPeriod] = useState<StatementQuery>({});
  const [account, setAccount] = useState<MyAccountResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const isMember = Boolean(user && activeTenant);

  const load = useCallback(async () => {
    if (!isMember) return;
    const turn = ++latest.current;
    try {
      const next = await apiClient.finance.getMyAccount(period);
      if (turn !== latest.current) return;
      setAccount(next);
      setError(null);
    } catch (err) {
      if (turn === latest.current)
        setError(getErrorMessage(err, isAr ? 'تعذر تحميل حسابك' : 'Could not load your account'));
    }
  }, [isMember, period, isAr]);

  useEffect(() => void load(), [load]);
  useEffect(() => {
    const refresh = () => void load();
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
  }, [load]);

  if (isLoading || (isMember && !account && !error)) {
    return (
      <AppShell>
        <PageSkeleton variant="detail" />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="print:hidden">
          <PageHeader
            icon={HandCoins}
            title={isAr ? 'حسابي المالي' : 'My account'}
            description={
              isAr
                ? 'قبضك ومصروفاتك، والباقي ليك أو عليك.'
                : 'Your pay, your expenses, and what is left.'
            }
          />
        </div>
        {error && <ErrorState message={error} onRetry={() => void load()} />}
        {!isMember && (
          <p className="text-sm text-(--text-muted)">
            {isAr
              ? 'الصفحة دي للي شغالين في أكاديمية.'
              : 'This page is for people who work in an academy.'}
          </p>
        )}
        {account && (
          <>
            <StaffStatementView
              statement={account.statement}
              period={period}
              onPeriodChange={setPeriod}
              isAr={isAr}
              currencyLabel={currencyLabel}
            />
            <section className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-5 shadow-xs print:hidden">
              <h2 className="text-sm font-bold text-(--text-main)">
                {isAr ? 'المصروفات اللي سجلتها' : 'Expenses you recorded'}
              </h2>
              {account.recordedExpenses.length === 0 ? (
                <p className="pt-3 text-xs text-(--text-muted)">
                  {isAr ? 'لسه مسجلتش مصروفات.' : 'You have not recorded any expenses yet.'}
                </p>
              ) : (
                <ExpenseList
                  items={account.recordedExpenses}
                  isAr={isAr}
                  currencyLabel={currencyLabel}
                />
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
