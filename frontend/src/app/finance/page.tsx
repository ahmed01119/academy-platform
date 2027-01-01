'use client';

import { OnlineCollectionsCard } from '@/components/payments/OnlineCollectionsCard';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { Permission } from '@academy/shared';
import type { AccessRule } from '@/lib/auth/access-rules';
import { canAny } from '@/lib/auth/permissions';
import { useLocale } from '@/contexts/locale-context';
import { AppShell } from '../../components/layout/AppShell';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Button } from '../../components/ui/Button';
import { Tabs, TabList, TabTrigger, TabContent } from '../../components/ui/Tabs';
import {
  translateDataString,
  translatePaymentMethod,
  translateStatus,
  translateTransactionType,
} from '@/utils/data-translator';
import { downloadCsv } from '@/utils/csv';
import { apiClient } from '@/api/client';
import type {
  AcademyFinancialDashboardMetrics,
  FinancialTransactionItem,
  PlayerSubscriptionItem,
  PlayerSubscriptionPlanItem,
  TenantSubscriptionItem,
} from '@academy/shared';
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  Receipt,
  AlertCircle,
  PlusCircle,
  Clock,
  XCircle,
  Users,
  Layers,
  HandCoins,
  ShieldCheck,
  Printer,
  Download,
} from 'lucide-react';

import {
  CollectPaymentModal,
  ReversalModal,
  CreateSubscriptionModal,
  CreatePlanModal,
  OverviewTab,
  UnpaidBalancesCard,
  SubscriptionsTab,
  SubscriptionSettingsPanel,
  PlansTab,
} from '@/components/finance';
import { ExpensesTab } from '@/features/finance/components/ExpensesTab';
import { StaffAccountsTab } from '@/features/finance/components/StaffAccountsTab';

type FinanceTab = 'OVERVIEW' | 'EXPENSES' | 'STAFF' | 'SETTINGS' | 'SUBSCRIPTIONS' | 'PLANS';

/** Tabs a link can open: /finance?tab=expenses (the approval notification) and ?tab=staff. */
const LINKED_TABS: Record<string, FinanceTab> = { expenses: 'EXPENSES', staff: 'STAFF' };

/** Who may open this page (permission matrix; the API enforces the same permissions). */
// Every panel on this page is loaded from payments.read endpoints (a coach's session expenses live on the session page).
// An admin has only the subscriptions part of it (owner decision 2026-12-30).
const PAGE_ACCESS: AccessRule = {
  anyOf: [Permission.PAYMENTS_READ, Permission.SUBSCRIPTIONS_MANAGE],
};

export default function FinancePage() {
  return (
    <Suspense fallback={null}>
      <FinanceContent />
    </Suspense>
  );
}

function FinanceContent() {
  const { user, activeTenant, isLoading } = useAuth();
  // Ensure authorized staff
  useAccessGuard(PAGE_ACCESS);
  const isAdminView =
    !isLoading &&
    !canAny(user, activeTenant, [Permission.PAYMENTS_READ]) &&
    canAny(user, activeTenant, [Permission.SUBSCRIPTIONS_MANAGE]);
  return isAdminView ? <SubscriptionsOnly /> : <FinanceDashboard />;
}

function SubscriptionsOnly() {
  const { locale, t } = useLocale();
  const isAr = locale === 'ar';
  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          icon={Wallet}
          breadcrumbs={[
            { label: t('nav.dashboard', 'لوحة التحكم'), href: '/dashboard' },
            { label: isAr ? 'الاشتراكات' : 'Subscriptions' },
          ]}
          title={isAr ? 'اشتراكات اللاعيبة' : 'Player subscriptions'}
          description={
            isAr
              ? 'حدد الاشتراك الموحّد، وعدّل اشتراك أي لاعب، وشوف مين عليه فلوس.'
              : 'Set the unified subscription, edit any player, and see who owes.'
          }
        />
        <SubscriptionSettingsPanel />
      </div>
    </AppShell>
  );
}

function FinanceDashboard() {
  const { user, activeTenant, isLoading: authLoading } = useAuth();
  const { t, locale } = useLocale();
  const { label: currencyLabel } = useAcademyCurrency();
  const isAr = locale === 'ar';

  // Active Tab
  const linkedTab = LINKED_TABS[useSearchParams().get('tab') ?? ''];
  const [activeTab, setActiveTab] = useState<FinanceTab>(linkedTab ?? 'OVERVIEW');
  useEffect(() => {
    if (linkedTab) setActiveTab(linkedTab);
  }, [linkedTab]);

  // Dashboard Data State
  const [metrics, setMetrics] = useState<AcademyFinancialDashboardMetrics | null>(null);
  const [tenantSub, setTenantSub] = useState<TenantSubscriptionItem | null>(null);
  const [subscriptions, setSubscriptions] = useState<PlayerSubscriptionItem[]>([]);
  const [unpaid, setUnpaid] = useState<PlayerSubscriptionItem[]>([]);
  const [plans, setPlans] = useState<PlayerSubscriptionPlanItem[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);

  // Modals state
  const [isCollectPaymentOpen, setIsCollectPaymentOpen] = useState(false);
  const [selectedSubForPayment, setSelectedSubForPayment] = useState<PlayerSubscriptionItem | null>(
    null,
  );
  const [reversalTx, setReversalTx] = useState<FinancialTransactionItem | null>(null);
  const [isCreateSubOpen, setIsCreateSubOpen] = useState(false);
  const [isCreatePlanOpen, setIsCreatePlanOpen] = useState(false);

  const canManageStaffAccounts = canAny(user, activeTenant, [Permission.STAFF_ACCOUNTS_MANAGE]);
  const canManageSubscriptions = canAny(user, activeTenant, [Permission.SUBSCRIPTIONS_MANAGE]);

  /** `quiet` keeps the page on screen while the numbers behind a saved change are refreshed. */
  const loadFinancialData = useCallback(async (quiet = false) => {
    if (!quiet) setIsLoadingData(true);
    try {
      const [metricsData, tenantSubData, subsData, unpaidData, plansData] = await Promise.all([
        apiClient.finance.getDashboardMetrics(),
        apiClient.finance.getTenantSubscription().catch(() => null),
        apiClient.finance.listPlayerSubscriptions({ limit: 100 }),
        apiClient.finance.listPlayerSubscriptions({ unpaid: true, limit: 100 }),
        apiClient.finance.listPlayerPlans(),
      ]);

      setMetrics(metricsData);
      setTenantSub(tenantSubData);
      setSubscriptions(subsData);
      setUnpaid(unpaidData);
      setPlans(plansData);
    } catch (err) {
      console.error('Failed to load financial data:', err);
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading) {
      if (user && activeTenant) {
        void loadFinancialData();
      } else if (user && !activeTenant) {
        setIsLoadingData(false);
      }
    }
  }, [user, activeTenant, authLoading, loadFinancialData]);
  useApiUpdates(
    [
      '/finance/dashboard',
      '/finance/subscription',
      '/finance/player-subscriptions',
      '/finance/player-plans',
    ],
    () => void loadFinancialData(true),
  );

  const handleOpenPaymentModal = (sub: PlayerSubscriptionItem) => {
    setSelectedSubForPayment(sub);
    setIsCollectPaymentOpen(true);
  };

  const handleExportCsv = () => {
    if (!metrics?.recentTransactions?.length) return;
    const headers = isAr
      ? [
          'رقم الإيصال',
          'التاريخ',
          'المستفيد / اللاعب',
          'الفرع',
          'النوع',
          `المبلغ (${currencyLabel})`,
          'طريقة الدفع',
          'الحالة',
          'ملاحظات',
        ]
      : [
          'Receipt No',
          'Date',
          'Beneficiary / Athlete',
          'Branch',
          'Type',
          'Amount',
          'Payment Method',
          'Status',
          'Notes',
        ];
    const lang = isAr ? 'ar' : 'en';
    const rows = metrics.recentTransactions.map((tx) => [
      tx.receiptNumber || tx.id.slice(0, 8),
      new Date(tx.createdAt).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US'),
      tx.playerName || tx.staffName || (isAr ? 'مصروف عام' : 'General expense'),
      tx.branchName || (isAr ? 'الفرع الرئيسي' : 'Main Branch'),
      translateTransactionType(tx.type, lang),
      tx.amount,
      translatePaymentMethod(tx.paymentMethod, lang),
      translateStatus(tx.status, lang),
      tx.notes || '',
    ]);

    // Quoted, formula-safe CSV as a Blob (a data: URI cut the file at the first "#").
    downloadCsv(`financial-statement-${new Date().toISOString().slice(0, 10)}.csv`, [
      headers,
      ...rows,
    ]);
  };

  const handlePrint = () => {
    window.print();
  };

  if (authLoading || isLoadingData) {
    return (
      <AppShell>
        <PageSkeleton hasStats statsCount={4} variant="table" hasFilters />
      </AppShell>
    );
  }

  // Super Admin / platform-level users have no academy tenant — show a clear message
  if (user && !activeTenant) {
    return (
      <AppShell>
        <div className="flex h-[60vh] flex-col items-center justify-center gap-4 text-center px-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-(--accent-primary)/10 border border-(--accent-primary)/20">
            <ShieldCheck className="h-8 w-8 text-(--accent-primary)" />
          </div>
          <div className="space-y-2 max-w-sm">
            <h2 className="text-xl font-bold text-(--text-main)">
              {isAr ? 'لوحة الإدارة المركزية' : 'Central Platform Administration'}
            </h2>
            <p className="text-sm text-(--text-muted) leading-relaxed">
              {t(
                'finance.platform_admin_desc',
                isAr
                  ? 'صفحة العمليات المالية مخصصة للأكاديميات. كمدير المنصة، يمكنك مراجعة التقارير المالية الإجمالية من لوحة تحكم المنصة.'
                  : 'Financial operations are dedicated to tenant academies. As platform super-admin, you can audit overall financial metrics from Platform Hub.',
              )}
            </p>
          </div>
          <a
            href="/platform"
            className="mt-2 flex items-center gap-2 rounded-xl bg-(--accent-primary) px-5 py-2.5 text-sm font-semibold text-(--accent-primary-fg) hover:brightness-110 transition-all"
          >
            <Layers className="h-4 w-4" />
            {isAr ? 'الذهاب إلى لوحة إدارة المنصة' : 'Go to Platform Admin'}
          </a>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Official Printable Header (Visible only when printing to PDF / paper) */}
        <div className="hidden print:block p-4 border-b-2 border-black space-y-1 mb-4">
          <div className="flex justify-between items-center">
            <div>
              <h1 className="text-xl font-extrabold text-black">
                {translateDataString(
                  activeTenant?.tenantName || (isAr ? 'الأكاديمية الرياضية' : 'Sports Academy'),
                  locale,
                )}
              </h1>
              <p className="text-xs text-black">
                {isAr
                  ? 'التقرير المالي وكشف الحساب الرسمي — منصة سبورتكسس'
                  : 'Official Financial Statement & Ledger — Sportexus'}
              </p>
            </div>
            <div className="text-left rtl:text-left text-xs text-black">
              <p>
                {isAr ? 'تاريخ الطباعة: ' : 'Print Date: '}
                {new Date().toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US')}
              </p>
              <p>
                {isAr ? 'الوقت: ' : 'Time: '}
                {new Date().toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US')}
              </p>
            </div>
          </div>
        </div>

        <PageHeader
          icon={Wallet}
          breadcrumbs={[
            { label: t('nav.dashboard', 'لوحة التحكم'), href: '/dashboard' },
            { label: t('finance.title', 'العمليات المالية والاشتراكات') },
          ]}
          title={t('finance.title', 'العمليات المالية والاشتراكات')}
          description={t(
            'finance.subtitle',
            'متابعة تحصيلات الاشتراكات، تسوية الصناديق، والأرصدة المستحقة للأكاديمية.',
          )}
          actions={
            <div className="flex flex-wrap items-center gap-2.5 print:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePrint}
                startIcon={<Printer className="h-4 w-4 text-(--accent-primary)" />}
              >
                {isAr ? 'طباعة تقرير مالي (PDF)' : 'Print Report (PDF)'}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                startIcon={<Download className="h-4 w-4 text-(--accent-primary)" />}
              >
                {isAr ? 'تصدير كشف الحساب' : 'Export Statement'}
              </Button>

              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setIsCreateSubOpen(true)}
                startIcon={<PlusCircle className="h-4 w-4" />}
              >
                {isAr ? 'إضافة اشتراك لاعب' : 'New Subscription'}
              </Button>
            </div>
          }
        />

        {/* 6 TOP FINANCIAL KPI CARDS */}
        {metrics && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
              <div className="flex items-center justify-between text-(--text-muted) mb-1">
                <span className="text-[11px] font-semibold">
                  {isAr ? 'تحصيلات اليوم' : "Today's Collections"}
                </span>
                <Clock className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                {metrics.todayCollections.toLocaleString()}{' '}
                <span className="text-xs font-normal">{currencyLabel}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
              <div className="flex items-center justify-between text-(--text-muted) mb-1">
                <span className="text-[11px] font-semibold">
                  {isAr ? 'تحصيلات الحصص' : 'Session Fees'}
                </span>
                <Wallet className="h-4 w-4 text-blue-500" />
              </div>
              <div className="text-xl font-extrabold text-blue-600 dark:text-blue-400">
                {metrics.sessionCollections.toLocaleString()}{' '}
                <span className="text-xs font-normal">{currencyLabel}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
              <div className="flex items-center justify-between text-(--text-muted) mb-1">
                <span className="text-[11px] font-semibold">
                  {isAr ? 'إيرادات الشهر' : 'Monthly Revenue'}
                </span>
                <TrendingUp className="h-4 w-4 text-(--accent-primary)" />
              </div>
              <div className="text-xl font-extrabold text-(--text-main)">
                {metrics.monthlyRevenue.toLocaleString()}{' '}
                <span className="text-xs font-normal">{currencyLabel}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
              <div className="flex items-center justify-between text-(--text-muted) mb-1">
                <span className="text-[11px] font-semibold">
                  {isAr ? 'الأرصدة المستحقة' : 'Outstanding Receivables'}
                </span>
                <AlertCircle className="h-4 w-4 text-amber-500" />
              </div>
              <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400">
                {metrics.outstandingPlayerBalances.toLocaleString()}{' '}
                <span className="text-xs font-normal">{currencyLabel}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
              <div className="flex items-center justify-between text-(--text-muted) mb-1">
                <span className="text-[11px] font-semibold">
                  {isAr ? 'اشتراكات متأخرة' : 'Overdue Subscriptions'}
                </span>
                <XCircle className="h-4 w-4 text-rose-500" />
              </div>
              <div className="text-xl font-extrabold text-rose-600 dark:text-rose-400">
                {metrics.overdueSubscriptionsCount}{' '}
                <span className="text-xs font-normal">{isAr ? 'اشتراك' : 'subscriptions'}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4 shadow-xs">
              <div className="flex items-center justify-between text-(--text-muted) mb-1">
                <span className="text-[11px] font-semibold">
                  {isAr ? 'صافي الحركة النقدية' : 'Net Cash Movement'}
                </span>
                <Receipt className="h-4 w-4 text-violet-500" />
              </div>
              <div className="text-xl font-extrabold text-violet-600 dark:text-violet-400">
                {metrics.netCashMovement.toLocaleString()}{' '}
                <span className="text-xs font-normal">{currencyLabel}</span>
              </div>
            </div>
          </div>
        )}

        {/* TABS NAVIGATION */}
        <Tabs value={activeTab} onValueChange={(val: string) => setActiveTab(val as FinanceTab)}>
          <TabList className="mb-6">
            <TabTrigger value="OVERVIEW" icon={<Receipt className="h-4 w-4" />}>
              {isAr ? 'سجل العمليات والتحصيلات' : 'Transactions & Ledger'}
            </TabTrigger>
            <TabTrigger value="EXPENSES" icon={<TrendingDown className="h-4 w-4" />}>
              {isAr ? 'المصروفات' : 'Expenses'}
            </TabTrigger>
            <TabTrigger value="STAFF" icon={<HandCoins className="h-4 w-4" />}>
              {isAr ? 'القبض والحسابات' : 'Pay & Accounts'}
            </TabTrigger>
            {canManageSubscriptions && (
              <TabTrigger value="SETTINGS" icon={<Wallet className="h-4 w-4" />}>
                {isAr ? 'تحديد الاشتراكات' : 'Set Subscriptions'}
              </TabTrigger>
            )}
            <TabTrigger
              value="SUBSCRIPTIONS"
              icon={<Users className="h-4 w-4" />}
              badge={subscriptions.length}
            >
              {isAr ? 'عضويات واشتراكات اللاعبين' : 'Athlete Subscriptions'}
            </TabTrigger>
            <TabTrigger value="PLANS" icon={<Layers className="h-4 w-4" />}>
              {isAr ? 'باقات التدريب وعقد الأكاديمية' : 'Training Plans & SaaS Tier'}
            </TabTrigger>
          </TabList>

          <TabContent value="OVERVIEW">
            <div className="space-y-6">
              <UnpaidBalancesCard
                subscriptions={unpaid}
                total={metrics?.outstandingPlayerBalances ?? 0}
                onCollectPayment={handleOpenPaymentModal}
              />
              <OnlineCollectionsCard />
              <OverviewTab metrics={metrics} onReverseTransaction={setReversalTx} />
            </div>
          </TabContent>

          <TabContent value="EXPENSES">
            <ExpensesTab
              isAr={isAr}
              currencyLabel={currencyLabel}
              onChanged={() => void loadFinancialData(true)}
            />
          </TabContent>
          <TabContent value="STAFF">
            <StaffAccountsTab
              isAr={isAr}
              currencyLabel={currencyLabel}
              canManage={canManageStaffAccounts}
              onChanged={() => void loadFinancialData(true)}
            />
          </TabContent>

          {canManageSubscriptions && (
            <TabContent value="SETTINGS">
              <SubscriptionSettingsPanel onChanged={() => void loadFinancialData(true)} />
            </TabContent>
          )}

          <TabContent value="SUBSCRIPTIONS">
            <SubscriptionsTab
              subscriptions={subscriptions}
              onCollectPayment={handleOpenPaymentModal}
            />
          </TabContent>

          <TabContent value="PLANS">
            <PlansTab
              tenantSub={tenantSub}
              plans={plans}
              onOpenCreatePlan={() => setIsCreatePlanOpen(true)}
            />
          </TabContent>
        </Tabs>
      </div>

      {/* MODALS */}
      <CollectPaymentModal
        isOpen={isCollectPaymentOpen}
        onClose={() => setIsCollectPaymentOpen(false)}
        subscription={selectedSubForPayment}
        branchId={activeTenant?.branchId || undefined}
        onSuccess={loadFinancialData}
      />

      <ReversalModal
        transaction={reversalTx}
        onClose={() => setReversalTx(null)}
        onSuccess={loadFinancialData}
      />

      <CreateSubscriptionModal
        isOpen={isCreateSubOpen}
        onClose={() => setIsCreateSubOpen(false)}
        plans={plans}
        onSuccess={loadFinancialData}
      />

      <CreatePlanModal
        isOpen={isCreatePlanOpen}
        onClose={() => setIsCreatePlanOpen(false)}
        onSuccess={loadFinancialData}
      />
    </AppShell>
  );
}
