'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { APPLICATIONS_CHANGED_EVENT } from '@/features/realtime/realtime-events';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { useLocale } from '@/contexts/locale-context';
import { apiClient, clearApiCache } from '@/api/client';
import { AppShell } from '../../components/layout/AppShell';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatCard } from '../../components/ui/StatCard';
import { PageSkeleton, StatCardsGridSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { useToast } from '../../components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { Building2, Users, Activity, RefreshCw, DollarSign } from 'lucide-react';
import dynamic from 'next/dynamic';
import type {
  PlatformAcademyItem,
  PlatformAuditLogItem,
  PlatformOverviewMetrics,
  PlatformSecurityEvent,
  PlatformUserItem,
  SaaSPlanItem,
  AcademyApplicationItem,
} from '@academy/shared';

const TabLoadingFallback = () => <TableSkeleton rows={8} cols={5} />;

const ApplicationsTab = dynamic(
  () => import('../../components/platform/ApplicationsTab').then((m) => m.ApplicationsTab),
  { loading: TabLoadingFallback },
);

const PlatformPayoutsTab = dynamic(
  () => import('../../components/platform/PlatformPayoutsTab').then((m) => m.PlatformPayoutsTab),
  { loading: TabLoadingFallback },
);
const StorageTab = dynamic(
  () => import('../../components/platform/StorageTab').then((m) => m.StorageTab),
  { loading: TabLoadingFallback },
);

const GovernanceTab = dynamic(
  () => import('../../components/platform/GovernanceTab').then((m) => m.GovernanceTab),
  { loading: TabLoadingFallback },
);

const CoOwnerTab = dynamic(
  () => import('../../components/platform/CoOwnerTab').then((m) => m.CoOwnerTab),
  { loading: TabLoadingFallback },
);

import {
  PlatformAcademiesTab,
  PlatformUsersTab,
  PlatformPlansTab,
  PlatformAnnouncementsTab,
  PlatformSecurityTab,
  PlatformAuditTab,
  ChangePlanModal,
  CreateAcademyModal,
  EraseAccountModal,
} from '@/components/platform';
import { getErrorMessage } from '@/lib/http/api-error';

import { translateStatus } from '@/utils/data-translator';
import { PromptModal, type PromptModalConfig } from '../../components/ui/PromptModal';

const PLATFORM_TABS = [
  'academies',
  'applications',
  'users',
  'plans',
  'announcements',
  'payouts',
  'storage',
  'governance',
  'coowner',
  'security',
  'audit',
] as const;
type PlatformTab = (typeof PLATFORM_TABS)[number];

function isPlatformTab(value: string | null): value is PlatformTab {
  return value !== null && (PLATFORM_TABS as readonly string[]).includes(value);
}

/** The page's data sources; each tab shows as soon as the ones it needs have arrived. */
type PlatformDataKey =
  'metrics' | 'academies' | 'applications' | 'users' | 'plans' | 'audit' | 'security';

function PlatformSuperAdminContent() {
  const { user, switchTenant } = useAuth();
  const router = useRouter();
  const { t, locale, formatCurrency } = useLocale();
  const { toast } = useToast();
  const requestConfirmation = useConfirm();
  const searchParams = useSearchParams();

  // The tab comes straight from the address (?tab=…): reading it during render avoids a first paint of the
  // Academies tab before an effect switched to the requested one.
  const tabParam = searchParams.get('tab');
  const activeTab: PlatformTab = isPlatformTab(tabParam) ? tabParam : 'academies';

  const [metrics, setMetrics] = useState<PlatformOverviewMetrics | null>(null);
  const [academies, setAcademies] = useState<PlatformAcademyItem[]>([]);
  const [applications, setApplications] = useState<AcademyApplicationItem[]>([]);
  const [usersList, setUsersList] = useState<PlatformUserItem[]>([]);
  const [plans, setPlans] = useState<SaaSPlanItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<PlatformAuditLogItem[]>([]);
  const [securityEvents, setSecurityEvents] = useState<PlatformSecurityEvent[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loaded, setLoaded] = useState<ReadonlySet<PlatformDataKey>>(() => new Set());
  const markLoaded = useCallback((key: PlatformDataKey) => {
    setLoaded((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
  }, []);
  const isReady = (...keys: PlatformDataKey[]) => keys.every((key) => loaded.has(key));
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Prompt / Confirmation accessible dialog state
  const [promptConfig, setPromptConfig] = useState<PromptModalConfig | null>(null);

  // Selected academy for plan modification modal
  const [editingAcademy, setEditingAcademy] = useState<PlatformAcademyItem | null>(null);
  const [isCreatingAcademy, setIsCreatingAcademy] = useState(false);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>('PRO');

  const isPlatformStaff = Boolean(user?.isPlatformSuperAdmin || user?.isPlatformOwner);

  useAccessGuard('platform-staff');

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        clearApiCache();
      }
      setIsLoading(true);
      setFeedbackMessage(null);
      try {
        // Each source fills its own tab as it arrives instead of every tab waiting for the slowest one.
        const track = <T,>(
          key: PlatformDataKey,
          request: Promise<T>,
          fallback: T,
          apply: (v: T) => void,
        ) =>
          request
            .catch(() => fallback)
            .then((value) => {
              apply(value);
              markLoaded(key);
            });
        await Promise.all([
          track('metrics', apiClient.platform.getMetrics(), null, setMetrics),
          track('academies', apiClient.platform.listAcademies(), [], setAcademies),
          track('applications', apiClient.platform.listAcademyApplications(), [], setApplications),
          track('users', apiClient.platform.listUsers({ limit: 50 }), [], setUsersList),
          track('plans', apiClient.platform.listSaaSPlans(), [], setPlans),
          track('audit', apiClient.platform.listAuditLogs({ limit: 50 }), [], setAuditLogs),
          track('security', apiClient.platform.getSecurityEvents(), [], setSecurityEvents),
        ]);
      } catch (err: unknown) {
        setFeedbackMessage({
          type: 'error',
          text:
            (err as Error)?.message ||
            (locale === 'ar' ? 'فشل تحميل بيانات المنصة' : 'Failed to load platform data'),
        });
      } finally {
        setIsLoading(false);
      }
    },
    [locale, markLoaded],
  );

  useEffect(() => {
    if (isPlatformStaff) {
      void loadData();
    }
  }, [isPlatformStaff, loadData]);

  // A new, reviewed or answered application shows for every platform admin at once (owner decision 2026-11-29):
  // the applications, the academies (an approval adds one) and the counters reload quietly.
  useEffect(() => {
    if (!isPlatformStaff) return;
    const onChange = () => {
      clearApiCache();
      void Promise.all([
        apiClient.platform.listAcademyApplications(undefined, { fresh: true }),
        apiClient.platform.listAcademies(),
        apiClient.platform.getMetrics(),
      ])
        .then(([apps, list, m]) => {
          setApplications(apps);
          setAcademies(list);
          setMetrics(m);
        })
        .catch(() => undefined);
    };
    window.addEventListener(APPLICATIONS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(APPLICATIONS_CHANGED_EVENT, onChange);
  }, [isPlatformStaff]);

  // Handle Suspend / Reactivate Academy with accessible Modal
  const handleToggleStatus = (academy: PlatformAcademyItem) => {
    const newStatus = academy.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const actionName =
      newStatus === 'SUSPENDED'
        ? locale === 'ar'
          ? 'إيقاف وتجميد'
          : 'Suspend'
        : locale === 'ar'
          ? 'إعادة تفعيل'
          : 'Reactivate';

    setPromptConfig({
      isOpen: true,
      title:
        locale === 'ar'
          ? `${actionName} الأكاديمية: ${academy.name}`
          : `${actionName} Academy: ${academy.name}`,
      description:
        newStatus === 'SUSPENDED'
          ? locale === 'ar'
            ? 'سيتم تجميد بيئة العمل ولن يتمكن موظفو الأكاديمية من الدخول حتى إعادة التفعيل.'
            : 'Suspending this tenant prevents all staff from accessing the workspace.'
          : locale === 'ar'
            ? 'سيتم استعادة صلاحيات العمل لكافة مستخدمي الأكاديمية فوراً.'
            : 'Reactivating this tenant restores access immediately.',
      inputLabel: locale === 'ar' ? 'سبب الإجراء (للتوثيق الإداري)' : 'Reason (for audit trail)',
      defaultValue: locale === 'ar' ? 'قرار إداري من المنصة' : 'Platform administrative decision',
      requireInput: true,
      isDestructive: newStatus === 'SUSPENDED',
      confirmText: actionName,
      onConfirm: async (reason) => {
        setActionLoading(academy.id);
        try {
          await apiClient.platform.updateAcademyStatus(academy.id, {
            status: newStatus,
            reason: reason || 'Administrative decision',
          });
          toast.success(
            locale === 'ar'
              ? `تم ${actionName} الأكاديمية بنجاح.`
              : `Academy ${actionName} successful.`,
          );
          await loadData();
        } catch (err: unknown) {
          toast.error((err as Error)?.message || 'Failed');
        } finally {
          setActionLoading(null);
        }
      },
      onClose: () => setPromptConfig(null),
    });
  };

  // Handle Support Access with accessible Modal
  // Opens the academy to work inside it, as the academy switcher does (the switch is recorded in the audit log).
  const handleOpenAcademy = async (academy: PlatformAcademyItem) => {
    setActionLoading(academy.id);
    try {
      await switchTenant(academy.id);
      router.push('/dashboard');
    } catch (err: unknown) {
      toast.error(
        (err as Error)?.message ||
          (locale === 'ar' ? 'معرفناش نفتح الأكاديمية' : 'Could not open the academy'),
      );
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Change SaaS Plan for Academy
  const handleSaveAcademyPlan = async () => {
    if (!editingAcademy) return;
    setActionLoading('plan-modal');
    try {
      await apiClient.platform.updateTenantSubscription(editingAcademy.id, {
        planCode: selectedPlanCode,
        reason: 'Super Admin updated commercial plan',
      });
      setFeedbackMessage({
        type: 'success',
        text:
          locale === 'ar'
            ? 'تم تحديث خطة اشتراك الأكاديمية بنجاح'
            : 'Academy subscription plan updated successfully',
      });
      setEditingAcademy(null);
      await loadData();
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: (err as Error)?.message || 'Failed to update subscription',
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Erase an account for good (platform owner only, owner decision 2026-12-28).
  const [eraseTarget, setEraseTarget] = useState<PlatformUserItem | null>(null);
  const handleEraseUser = async (
    target: PlatformUserItem,
    reason: string,
    confirmEmail: string,
  ) => {
    setActionLoading(`user-erase-${target.id}`);
    try {
      await apiClient.platform.eraseUser(target.id, { reason, confirmEmail });
      setEraseTarget(null);
      // Reload first (fresh, past the GET cache): loading clears the feedback line, so the message comes after it.
      await loadData(true);
      setFeedbackMessage({
        type: 'success',
        text: locale === 'ar' ? 'اتمسح الحساب نهائياً.' : 'The account was erased.',
      });
    } catch (err: unknown) {
      throw new Error(
        getErrorMessage(err, locale === 'ar' ? 'تعذر مسح الحساب' : 'Could not erase the account'),
      );
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Force Logout for User
  const handleForceLogout = async (targetUser: PlatformUserItem) => {
    const confirmMsg =
      locale === 'ar'
        ? `هل أنت متأكد من إنهاء كافة الجلسات النشطة للمستخدم (${targetUser.email})؟ سيتم تسجيل خروجه فوراً من جميع الأجهزة.`
        : `Force logout all active sessions for ${targetUser.email}?`;
    if (!(await requestConfirmation({ message: confirmMsg, isDestructive: true }))) return;

    setActionLoading(`user-logout-${targetUser.id}`);
    try {
      const res = await apiClient.platform.revokeUserSessions(targetUser.id);
      setFeedbackMessage({
        type: 'success',
        text:
          locale === 'ar'
            ? `تم إنهاء ${res.revokedCount} جلسة نشطة بنجاح.`
            : `Revoked ${res.revokedCount} active sessions.`,
      });
      await loadData();
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: (err as Error)?.message || 'Failed to revoke sessions',
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Toggle Require Password Reset
  const handleTogglePasswordReset = async (targetUser: PlatformUserItem) => {
    const nextState = !targetUser.mustResetPassword;
    setActionLoading(`user-pwd-${targetUser.id}`);
    try {
      await apiClient.platform.updateUserSecurityPolicy(targetUser.id, {
        mustResetPassword: nextState,
      });
      setFeedbackMessage({
        type: 'success',
        text: nextState
          ? locale === 'ar'
            ? 'سيُطلب من المستخدم تعيين كلمة مرور جديدة فور تسجيل دخوله القادم.'
            : 'User will be required to reset password upon next sign-in.'
          : locale === 'ar'
            ? 'تم إلغاء شرط إعادة تعيين كلمة المرور.'
            : 'Password reset requirement cleared.',
      });
      await loadData();
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: (err as Error)?.message || 'Failed to update security policy',
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Handle Toggle User Suspension with accessible Modal
  const handleToggleUserSuspension = (targetUser: PlatformUserItem) => {
    const nextState = !targetUser.isSuspended;
    setPromptConfig({
      isOpen: true,
      title: nextState
        ? locale === 'ar'
          ? `تجميد حساب المستخدم (${targetUser.email})`
          : `Suspend User Account (${targetUser.email})`
        : locale === 'ar'
          ? `إعادة تفعيل الحساب (${targetUser.email})`
          : `Reactivate Account (${targetUser.email})`,
      description: nextState
        ? locale === 'ar'
          ? 'سيتم حظر المستخدم فوراً وإنهاء جميع جلساته وأجهزته النشطة.'
          : 'User will be immediately blocked and all active sessions revoked.'
        : undefined,
      inputLabel: locale === 'ar' ? 'سبب الإجراء (للتوثيق)' : 'Reason (for audit)',
      defaultValue: 'Super Admin policy update',
      isDestructive: nextState,
      confirmText: nextState
        ? locale === 'ar'
          ? 'تجميد الحساب'
          : 'Suspend User'
        : locale === 'ar'
          ? 'تفعيل الحساب'
          : 'Reactivate',
      onConfirm: async (reason) => {
        setActionLoading(`user-suspend-${targetUser.id}`);
        try {
          await apiClient.platform.updateUserSecurityPolicy(targetUser.id, {
            isSuspended: nextState,
            reason: reason || 'Policy update',
          });
          toast.success(
            nextState
              ? locale === 'ar'
                ? 'تم تجميد حساب المستخدم وإنهاء جلساته بنجاح.'
                : 'User account suspended and sessions revoked.'
              : locale === 'ar'
                ? 'تمت إعادة تفعيل حساب المستخدم بنجاح.'
                : 'User account reactivated.',
          );
          await loadData();
        } catch (err: unknown) {
          toast.error((err as Error)?.message || 'Failed to update user status');
        } finally {
          setActionLoading(null);
        }
      },
      onClose: () => setPromptConfig(null),
    });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          icon={Building2}
          breadcrumbs={[
            { label: t('nav.dashboard', 'لوحة التحكم'), href: '/dashboard' },
            { label: t('platform.title', 'إدارة المنصة المركزية') },
          ]}
          title={t('platform.title', 'إدارة المنصة المركزية')}
          description={t(
            'platform.subtitle',
            'مراقبة الأكاديميات، الموارد، جلسات المستخدمين، وحوكمة النظام المركزي.',
          )}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadData(true)}
                disabled={isLoading}
                className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[var(--bg-surface-elevated)] border border-(--border-subtle) text-(--text-main) hover:bg-(--bg-surface-subtle) disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                {t('common.refresh', 'تحديث البيانات')}
              </button>
            </div>
          }
        />

        {feedbackMessage && (
          <div
            className={`p-4 rounded-xl border text-sm font-medium flex items-center justify-between ${
              feedbackMessage.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
            }`}
          >
            <span>{feedbackMessage.text}</span>
            <button
              onClick={() => setFeedbackMessage(null)}
              className="text-xs underline hover:opacity-80"
            >
              {locale === 'ar' ? 'إغلاق' : 'Dismiss'}
            </button>
          </div>
        )}

        {/* Global KPI Stat Cards - Displayed on overview (Academies) tab only */}
        {activeTab === 'academies' && !isReady('metrics') && <StatCardsGridSkeleton count={4} />}
        {activeTab === 'academies' && isReady('metrics') && (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard
              label={locale === 'ar' ? 'إجمالي الأكاديميات' : 'Total Academies'}
              value={metrics?.totalAcademies ?? academies.length}
              icon={Building2}
              trend={{
                value: `${metrics?.activeAcademies ?? academies.filter((a) => a.status === 'ACTIVE').length} ${locale === 'ar' ? 'نشطة حالياً' : 'active'}`,
                isPositive: true,
              }}
            />
            <StatCard
              label={locale === 'ar' ? 'إجمالي المستخدمين' : 'Total System Users'}
              value={metrics?.totalUsers ?? usersList.length}
              icon={Users}
              trend={{
                value: `${usersList.reduce((acc, u) => acc + u.activeSessionsCount, 0)} ${locale === 'ar' ? 'جلسة نشطة' : 'active sessions'}`,
                isPositive: true,
              }}
            />
            <StatCard
              label={locale === 'ar' ? 'إجمالي الإيرادات السحابية' : 'Platform SaaS MRR'}
              value={formatCurrency(metrics?.mrr ?? 0, PLATFORM_CURRENCY)}
              icon={DollarSign}
              trend={{
                value: `${plans.length} ${locale === 'ar' ? 'باقات تجارية متاحة' : 'plans'}`,
                isPositive: true,
              }}
            />
            <StatCard
              label={locale === 'ar' ? 'حالة النظام المركزي' : 'System Health'}
              value={translateStatus(metrics?.systemHealth ?? 'HEALTHY', locale)}
              icon={Activity}
              trend={{
                value:
                  metrics?.systemHealth === 'HEALTHY'
                    ? locale === 'ar'
                      ? 'اعتماديات متصلة'
                      : 'Dependencies reachable'
                    : metrics?.systemHealth === 'DEGRADED'
                      ? locale === 'ar'
                        ? 'تدهور جزئي'
                        : 'Partial degradation'
                      : locale === 'ar'
                        ? 'غير متوفر'
                        : 'Unavailable',
                isPositive: metrics?.systemHealth === 'HEALTHY',
              }}
            />
          </div>
        )}

        {/* Tab 1: Academies */}
        {activeTab === 'academies' && (
          <PlatformAcademiesTab
            academies={academies}
            isLoading={!isReady('academies')}
            actionLoading={actionLoading}
            onToggleStatus={handleToggleStatus}
            onOpenAcademy={(academy) => void handleOpenAcademy(academy)}
            onEditPlan={(academy) => {
              setEditingAcademy(academy);
              setSelectedPlanCode(academy.planCode || 'PRO');
            }}
            onCreateAcademy={() => setIsCreatingAcademy(true)}
          />
        )}

        {/* Tab 2: Users & Sessions Administration */}
        {activeTab === 'users' && !isReady('users') && <TabLoadingFallback />}
        {activeTab === 'users' && isReady('users') && (
          <PlatformUsersTab
            users={usersList}
            actionLoading={actionLoading}
            onForceLogout={handleForceLogout}
            onTogglePasswordReset={handleTogglePasswordReset}
            onToggleUserSuspension={handleToggleUserSuspension}
            canErase={Boolean(user?.isPlatformOwner)}
            currentUserId={user?.id}
            onEraseUser={setEraseTarget}
          />
        )}
        <EraseAccountModal
          user={eraseTarget}
          locale={locale === 'ar' ? 'ar' : 'en'}
          onClose={() => setEraseTarget(null)}
          onConfirm={handleEraseUser}
        />

        {/* Tab 3: SaaS Plans Configuration */}
        {activeTab === 'plans' &&
          (isReady('plans') ? (
            <PlatformPlansTab plans={plans} onReload={loadData} />
          ) : (
            <TabLoadingFallback />
          ))}

        {activeTab === 'announcements' && <PlatformAnnouncementsTab />}

        {/* Tab 4: Security Operations & Incidents */}
        {activeTab === 'security' &&
          (isReady('security') ? (
            <PlatformSecurityTab securityEvents={securityEvents} />
          ) : (
            <TabLoadingFallback />
          ))}

        {/* Tab 5: Centralized Audit Trail */}
        {activeTab === 'audit' &&
          (isReady('audit') ? <PlatformAuditTab auditLogs={auditLogs} /> : <TabLoadingFallback />)}

        {/* Tab: Applications */}
        {activeTab === 'applications' && !isReady('applications', 'plans') && (
          <TabLoadingFallback />
        )}
        {activeTab === 'applications' && isReady('applications', 'plans') && (
          <ApplicationsTab
            plans={plans}
            applications={applications}
            onRefresh={loadData}
            isLoading={isLoading}
          />
        )}

        {/* Tab: Platform Co-Owners */}
        {activeTab === 'coowner' && <CoOwnerTab />}

        {/* Tab: Storage & Lifecycle */}
        {activeTab === 'payouts' && <PlatformPayoutsTab />}
        {activeTab === 'storage' && <StorageTab />}

        {/* Tab: Governance & Sovereign Roles */}
        {activeTab === 'governance' && !isReady('users', 'academies') && <TabLoadingFallback />}
        {activeTab === 'governance' && isReady('users', 'academies') && (
          <GovernanceTab
            users={usersList}
            academies={academies}
            onRefresh={loadData}
            isLoading={isLoading}
          />
        )}

        {/* Change Plan Modal */}
        <ChangePlanModal
          academy={editingAcademy}
          plans={plans}
          selectedPlanCode={selectedPlanCode}
          onPlanCodeChange={setSelectedPlanCode}
          onSave={handleSaveAcademyPlan}
          onClose={() => setEditingAcademy(null)}
          isLoading={actionLoading === 'plan-modal'}
        />

        <CreateAcademyModal
          isOpen={isCreatingAcademy}
          plans={plans}
          onClose={() => setIsCreatingAcademy(false)}
          onCreated={loadData}
        />

        {/* Accessible Prompt / Confirmation Dialog */}
        {promptConfig && <PromptModal {...promptConfig} />}
      </div>
    </AppShell>
  );
}

/** Currency of SaaS plan prices (saas_plans.currency default). */
const PLATFORM_CURRENCY = 'EGP';

export default function PlatformSuperAdminPage() {
  return (
    <React.Suspense
      fallback={
        <AppShell>
          <PageSkeleton hasStats variant="table" hasFilters={false} />
        </AppShell>
      }
    >
      <PlatformSuperAdminContent />
    </React.Suspense>
  );
}
