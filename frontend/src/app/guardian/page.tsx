'use client';

import React, { useEffect, useState } from 'react';
import { usePortalAcademy } from '@/features/branding/brand-context';
import { FamilyAccounts } from '@/features/payments/components/FamilyAccounts';
import { useAuth } from '@/contexts/auth-context';
import { PushNotificationsCard } from '@/features/notifications/PushNotificationsCard';
import { MyJoinRequests } from '@/features/portal/components/MyJoinRequests';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { useLocale } from '@/contexts/locale-context';
import { GuardianLinkByEmail } from '@/features/portal/components/GuardianLinkByEmail';
import { UpcomingSessionsList } from '@/features/portal/components/UpcomingSessionsList';
import { translateDataString } from '@/utils/data-translator';
import { apiClient } from '@/api/client';
import { AppShell } from '../../components/layout/AppShell';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageSkeleton } from '@/components/ui/skeleton';
import {
  HeartHandshake,
  Award,
  CalendarCheck,
  CheckCircle2,
  RefreshCw,
  PlusCircle,
  X,
} from 'lucide-react';
import type { GuardianPortalData } from '@academy/shared';

function getStoredGuardianCache(cacheKey: string): GuardianPortalData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(cacheKey);
    return raw ? (JSON.parse(raw) as GuardianPortalData) : null;
  } catch {
    return null;
  }
}

export default function GuardianPortalPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { locale } = useLocale();
  const ar = locale === 'ar';

  const cacheKey = user ? `sportexus_guardian_${user.id}` : 'sportexus_guardian';
  // Client-safe state initialization to prevent React hydration mismatch (#418)
  const [cachedData, setCachedData] = useState<GuardianPortalData | null>(null);
  const [guardianData, setGuardianData] = useState<GuardianPortalData | null>(null);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

  // The whole app carries the academy of the child on screen: menu, tab and colours.
  usePortalAcademy(
    guardianData?.children.find((c) => c.playerId === selectedChildId) ?? guardianData?.children[0],
    'GUARDIAN',
  );

  // Hydrate cache on client mount
  useEffect(() => {
    const cached = getStoredGuardianCache(cacheKey);
    if (cached) {
      setCachedData(cached);
      setGuardianData(cached);
      if (cached.children?.[0]?.playerId) {
        setSelectedChildId(cached.children[0].playerId);
      }
      setIsLoading(false);
    }
  }, [cacheKey]);

  // Claim account state
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false);
  const [claimTokenInput, setClaimTokenInput] = useState('');
  const [claimStatus, setClaimStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);

  const loadGuardianData = React.useCallback(async () => {
    if (!cachedData) {
      setIsLoading(true);
    }
    try {
      const data = await apiClient.portal.getGuardianProfile();
      setGuardianData(data);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(data));
        } catch {
          // Ignore
        }
      }
      if (data.children.length > 0 && !selectedChildId) {
        setSelectedChildId(data.children[0]!.playerId);
      }
    } catch {
      if (!cachedData) {
        setGuardianData(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, [cacheKey, cachedData, selectedChildId]);

  useAccessGuard('authenticated');

  useEffect(() => {
    if (user) {
      void loadGuardianData();
    }
  }, [user, authLoading, loadGuardianData]);

  const handleClaimChild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimTokenInput.trim()) return;

    setIsClaiming(true);
    setClaimStatus(null);
    try {
      const res = await apiClient.portal.redeemClaimToken(claimTokenInput.trim());
      setClaimStatus({
        type: 'success',
        text:
          res.message ||
          (ar
            ? 'تم ربط حساب اللاعب بحساب ولي الأمر بنجاح!'
            : 'Child profile linked to guardian account!'),
      });
      setClaimTokenInput('');
      await loadGuardianData();
    } catch (err: unknown) {
      setClaimStatus({
        type: 'error',
        text:
          (err as Error)?.message ||
          (ar ? 'رمز المطالبة غير صالح أو منتهي الصلاحية' : 'Invalid or expired claim token'),
      });
    } finally {
      setIsClaiming(false);
    }
  };

  // Skeleton only until the first data arrives; reloads (e.g. after linking a child) keep the page on screen.
  if (authLoading || (isLoading && !guardianData)) {
    return (
      <AppShell>
        <PageSkeleton variant="cards" />
      </AppShell>
    );
  }

  // If user does not have a linked guardian profile yet, prompt to claim child
  if (!guardianData || guardianData.children.length === 0) {
    return (
      <AppShell>
        <div className="py-8">
          <div className="mx-auto max-w-xl rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-8 text-center space-y-6 shadow-sm">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-(--guardian-accent)/10 border border-(--guardian-accent)/30 text-(--guardian-accent-text)">
              <HeartHandshake className="h-8 w-8" />
            </div>

            <div>
              <h1 className="text-2xl font-bold text-(--text-main)">
                {ar ? 'بوابة ولي الأمر' : 'Guardian Portal'}
              </h1>
              <p className="text-sm text-(--text-muted) mt-2 leading-relaxed">
                {ar
                  ? 'لم يتم ربط أي أبناء بحسابك حتى الآن. أدخل رمز الربط الذي أعطته لك الأكاديمية، أو اطلب الربط ببريد ابنك إن كان له حساب لاعب.'
                  : 'No players are currently linked to your guardian account. Please enter the claim code provided by the academy administration to track attendance and evaluations.'}
              </p>
            </div>

            {claimStatus && (
              <div
                className={`p-4 rounded-xl border text-xs text-start ${
                  claimStatus.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                }`}
              >
                {claimStatus.text}
              </div>
            )}

            <form onSubmit={handleClaimChild} className="space-y-4 text-start">
              <div>
                <label className="block text-xs font-semibold text-(--text-muted) mb-1.5">
                  {ar ? 'رمز المطالبة:' : 'Claim Token / Code:'}
                </label>
                <input
                  type="text"
                  required
                  placeholder="ACAD-XXXXXXXXXX"
                  value={claimTokenInput}
                  onChange={(e) => setClaimTokenInput(e.target.value)}
                  className="w-full font-mono text-center tracking-widest text-lg font-bold rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-4 py-3 text-(--text-main) placeholder:text-(--text-muted) focus:border-(--guardian-accent) focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isClaiming}
                className="w-full rounded-xl bg-(--guardian-accent) py-3 text-sm font-bold text-(--guardian-accent-fg) hover:brightness-110 transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isClaiming ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>{ar ? 'تأكيد وربط الابن بالحساب' : 'Claim & Link Child Profile'}</span>
              </button>
            </form>

            <p className="text-xs text-(--text-muted)">
              {ar
                ? 'رمز المطالبة يوفره المشرف أو المدرب لتأكيد صلة القرابة برقم الهوية أو الجوال.'
                : 'The token is supplied by the coaching staff or admin desk to verify guardianship.'}
            </p>

            <div className="flex items-center gap-3 text-[11px] text-(--text-muted)">
              <span className="h-px flex-1 bg-(--border-subtle)" />
              <span>{ar ? 'أو بالبريد الإلكتروني لابنك' : "or with your child's e-mail"}</span>
              <span className="h-px flex-1 bg-(--border-subtle)" />
            </div>
            <GuardianLinkByEmail locale={ar ? 'ar' : 'en'} />
          </div>
        </div>
      </AppShell>
    );
  }

  const selectedChild =
    guardianData.children.find((c) => c.playerId === selectedChildId) || guardianData.children[0]!;
  // Published evaluations come with the portal data (no staff endpoint; private coach notes are never sent).
  const childEvaluations = selectedChild.recentEvaluations ?? [];

  return (
    <AppShell>
      <div className="space-y-8">
        <PageHeader
          icon={HeartHandshake}
          breadcrumbs={[
            { label: ar ? 'لوحة التحكم' : 'Dashboard', href: '/dashboard' },
            { label: ar ? 'بوابة ولي الأمر' : 'Guardian Portal' },
          ]}
          title={ar ? `أهلاً بك، ${guardianData.name}` : `Welcome, ${guardianData.name}`}
          description={
            ar
              ? 'متابعة حضور وتطور وملاحظات المدربين لأبنائك المسجلين في الأكاديميات الرياضية.'
              : 'Track attendance, skill evaluations, and personalized coach feedback for your children.'
          }
          actions={
            <button
              type="button"
              onClick={() => setIsClaimModalOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-(--guardian-accent)/30 bg-(--guardian-accent)/10 px-4 py-2 text-xs font-bold text-(--guardian-accent-text) hover:bg-(--guardian-accent)/20 transition-all cursor-pointer"
            >
              <PlusCircle className="h-4 w-4" />
              <span>{ar ? 'ربط ابن آخر' : 'Link Another Child'}</span>
            </button>
          }
        />

        <PushNotificationsCard ar={ar} />

        {/* Subscription, what is due (with online payment) and the payments made */}
        <FamilyAccounts />

        {/* K6: requests for more children (another child or academy) and their status */}
        <MyJoinRequests ar={ar} requesterType="GUARDIAN" />

        {/* Multi-Child Selector Tabs */}
        {guardianData.children.length > 1 && (
          <div className="flex items-center gap-3 overflow-x-auto pb-2">
            <span className="text-xs text-(--text-muted) font-medium flex-shrink-0">
              {ar ? 'اختيار الابن:' : 'Select Child:'}
            </span>
            {guardianData.children.map((child) => (
              <button
                key={child.playerId}
                type="button"
                onClick={() => setSelectedChildId(child.playerId)}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-all flex-shrink-0 cursor-pointer ${
                  child.playerId === selectedChildId
                    ? 'bg-(--guardian-accent) text-(--guardian-accent-fg) shadow-sm'
                    : 'bg-[var(--bg-surface)] text-(--text-muted) border border-(--border-subtle) hover:text-(--text-main)'
                }`}
              >
                <span>
                  {child.firstName} {child.lastName}
                </span>
                <span className="text-[10px] opacity-80">({child.tenantName})</span>
              </button>
            ))}
          </div>
        )}

        {/* Selected Child Summary Overview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Child Identity Card */}
          <div className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 space-y-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="h-14 w-14 rounded-xl bg-(--guardian-accent) text-(--guardian-accent-fg) flex items-center justify-center text-xl font-black shadow-md">
                {selectedChild.firstName.charAt(0)}
              </div>
              <div>
                <h3 className="font-bold text-lg text-(--text-main)">
                  {selectedChild.firstName} {selectedChild.lastName}
                </h3>
                <span className="text-xs text-(--text-muted) block">
                  {selectedChild.tenantName}
                  {ar ? '، ' : ' · '}
                  {selectedChild.branchName
                    ? locale === 'en'
                      ? translateDataString(selectedChild.branchName, 'en')
                      : selectedChild.branchName
                    : ar
                      ? 'الفرع لسه مش متحدد'
                      : 'Branch not set yet'}
                </span>
              </div>
            </div>

            <div className="space-y-2 text-xs border-t border-(--border-subtle) pt-3 text-(--text-muted)">
              <div className="flex justify-between">
                <span>{ar ? 'المجموعة:' : 'Group:'}</span>
                <span className="text-(--text-main) font-semibold text-end">
                  {(selectedChild.groups && selectedChild.groups.length > 0
                    ? selectedChild.groups.map(
                        (g) =>
                          `${locale === 'en' ? translateDataString(g.name, 'en') : g.name}${
                            g.headCoachName ? ` (${g.headCoachName})` : ''
                          }`,
                      )
                    : selectedChild.groupName
                      ? [
                          locale === 'en'
                            ? translateDataString(selectedChild.groupName, 'en')
                            : selectedChild.groupName,
                        ]
                      : [ar ? 'لسه مش في مجموعة' : 'Not in a group yet']
                  ).join(ar ? '، ' : ', ')}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{ar ? 'صلة القرابة:' : 'Relationship:'}</span>
                <span className="text-(--text-main) font-semibold">
                  {selectedChild.relationship === 'FATHER'
                    ? ar
                      ? 'الوالد'
                      : 'Father'
                    : ar
                      ? 'ولي الأمر'
                      : 'Guardian'}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{ar ? 'تاريخ الميلاد:' : 'Date of Birth:'}</span>
                <span className="text-(--text-main) font-semibold">
                  {selectedChild.dateOfBirth
                    ? new Date(selectedChild.dateOfBirth).toLocaleDateString(
                        ar ? 'ar-EG-u-nu-latn' : 'en-US',
                      )
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Attendance Rate Card */}
          <div className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 flex flex-col justify-between shadow-sm">
            <div>
              <span className="text-xs text-(--text-muted) flex items-center gap-1.5 mb-1">
                <CalendarCheck className="h-4 w-4 text-[var(--accent-primary)]" />
                {ar ? 'نسبة الالتزام بالحضور' : 'Attendance Compliance Rate'}
              </span>
              <div className="text-3xl font-black text-[var(--accent-primary)] mt-2">
                {selectedChild.attendanceRate}%
              </div>
            </div>
            <p className="text-xs text-(--text-muted) mt-4 leading-relaxed">
              {ar
                ? 'المواظبة على التدريبات الأسبوعية تعزز من لياقة وانضباط اللاعب وتطوره الفني داخل الملعب.'
                : 'Consistent weekly training check-ins reinforce player stamina, discipline, and tactical growth.'}
            </p>
          </div>

          {/* Performance Score Card */}
          <div className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 flex flex-col justify-between shadow-sm">
            <div>
              <span className="text-xs text-(--text-muted) flex items-center gap-1.5 mb-1">
                <Award className="h-4 w-4 text-amber-500" />
                {ar ? 'آخر تقييم أداء مسجل' : 'Latest Overall Rating'}
              </span>
              <div className="text-3xl font-black text-amber-500 mt-2">
                <span dir="ltr">
                  {selectedChild.latestScore ? `${selectedChild.latestScore.toFixed(1)} / 10` : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <UpcomingSessionsList
          sessions={selectedChild.upcomingSessions ?? []}
          locale={ar ? 'ar' : 'en'}
        />

        {/* Coach Feedback Specifically Directed to Guardian */}
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-(--text-main) flex items-center gap-2">
            <HeartHandshake className="h-5 w-5 text-(--guardian-accent-text)" />
            <span>{ar ? 'توجيهات وملاحظات المدربين لولي الأمر' : 'Coach Guidance & Feedback'}</span>
          </h2>

          {childEvaluations.length === 0 ? (
            <div className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-8 text-center text-(--text-muted) shadow-sm">
              <Award className="h-10 w-10 text-(--guardian-accent-text) mx-auto mb-2 opacity-50" />
              <div className="font-semibold text-(--text-main)">
                {ar ? 'لا توجد ملاحظات منشورة حتى الآن' : 'No Feedback Published Yet'}
              </div>
              <p className="text-xs mt-1">
                {ar
                  ? 'ستظهر هنا رسائل المدرب الخاصة بولي الأمر فور اعتماد تقييم التدريب القادم.'
                  : 'Coach evaluation notes will be shown here upon review completion.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {childEvaluations.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-5 space-y-4 hover:border-(--guardian-accent)/30 transition-colors shadow-sm"
                >
                  <div className="flex items-center justify-between border-b border-(--border-subtle) pb-3">
                    <div>
                      <span className="text-xs text-(--text-muted)">
                        {ar ? 'تاريخ الحصة: ' : 'Session Date: '}
                        {item.evaluationDate}
                      </span>
                      <div className="text-xs font-semibold text-(--text-main) mt-0.5">
                        {ar ? 'المدرب المقيّم: ' : 'Evaluator: '}
                        {item.evaluatorName}
                      </div>
                    </div>
                    <div className="text-end">
                      <span className="text-xs text-(--text-muted)">
                        {ar ? 'التقييم العام:' : 'Overall Score:'}
                      </span>
                      <div className="text-lg font-black text-[var(--accent-primary)]">
                        <span dir="ltr">{item.overallScore.toFixed(1)} / 10</span>
                      </div>
                    </div>
                  </div>

                  {item.guardianFeedback && (
                    <div className="rounded-lg bg-(--guardian-accent)/10 border border-(--guardian-accent)/20 p-3.5 text-xs text-(--text-main)">
                      <span className="font-bold block mb-1">
                        {ar ? 'رسالة المدرب لولي الأمر:' : 'Note for Parent:'}
                      </span>
                      <p className="leading-relaxed">{item.guardianFeedback}</p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="rounded-lg bg-(--bg-surface-subtle) p-2.5 text-center">
                      <span className="text-[10px] text-(--text-muted) block">
                        {ar ? 'المهارات الفنية' : 'Technical'}
                      </span>
                      <span className="font-bold text-(--text-main)">
                        <span dir="ltr">{item.technicalScore.toFixed(1)} / 10</span>
                      </span>
                    </div>
                    <div className="rounded-lg bg-(--bg-surface-subtle) p-2.5 text-center">
                      <span className="text-[10px] text-(--text-muted) block">
                        {ar ? 'الوعي التكتيكي' : 'Tactical'}
                      </span>
                      <span className="font-bold text-(--text-main)">
                        <span dir="ltr">{item.tacticalScore.toFixed(1)} / 10</span>
                      </span>
                    </div>
                    <div className="rounded-lg bg-(--bg-surface-subtle) p-2.5 text-center">
                      <span className="text-[10px] text-(--text-muted) block">
                        {ar ? 'الجاهزية البدنية' : 'Physical'}
                      </span>
                      <span className="font-bold text-(--text-main)">
                        <span dir="ltr">{item.physicalScore.toFixed(1)} / 10</span>
                      </span>
                    </div>
                    <div className="rounded-lg bg-(--bg-surface-subtle) p-2.5 text-center">
                      <span className="text-[10px] text-(--text-muted) block">
                        {ar ? 'السلوك والانضباط' : 'Behavior'}
                      </span>
                      <span className="font-bold text-(--text-main)">
                        <span dir="ltr">{item.behavioralScore.toFixed(1)} / 10</span>
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Claim Child Modal */}
      {isClaimModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center [&>*]:my-auto p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto overscroll-contain">
          <div className="w-full max-w-md rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-(--border-subtle) pb-3">
              <h3 className="font-bold text-sm text-(--text-main) flex items-center gap-2">
                <PlusCircle className="h-4 w-4 text-(--guardian-accent-text)" />
                <span>{ar ? 'ربط ابن إضافي بالحساب' : 'Link Additional Child Profile'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsClaimModalOpen(false);
                  setClaimStatus(null);
                }}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-(--text-muted) hover:bg-(--bg-surface-subtle)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {claimStatus && (
              <div
                className={`p-3 rounded-xl border text-xs text-start ${
                  claimStatus.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                }`}
              >
                {claimStatus.text}
              </div>
            )}

            <form onSubmit={handleClaimChild} className="space-y-4 text-start">
              <div>
                <label className="block text-xs font-semibold text-(--text-muted) mb-1">
                  {ar ? 'رمز المطالبة:' : 'Claim Token / Code:'}
                </label>
                <input
                  type="text"
                  required
                  placeholder="ACAD-XXXXXXXXXX"
                  value={claimTokenInput}
                  onChange={(e) => setClaimTokenInput(e.target.value)}
                  className="w-full font-mono text-center tracking-widest text-base font-bold rounded-xl border border-(--border-subtle) bg-(--bg-base) px-4 py-2.5 text-(--text-main) placeholder:text-(--text-muted) focus:border-(--guardian-accent) focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsClaimModalOpen(false);
                    setClaimStatus(null);
                  }}
                  className="rounded-xl border border-(--border-subtle) px-4 py-2 text-xs font-semibold text-(--text-muted) hover:bg-(--bg-surface-subtle) cursor-pointer"
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isClaiming || !claimTokenInput.trim()}
                  className="rounded-xl bg-(--guardian-accent) px-5 py-2 text-xs font-bold text-(--guardian-accent-fg) hover:brightness-110 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isClaiming
                    ? ar
                      ? 'جارٍ التحقق...'
                      : 'Claiming...'
                    : ar
                      ? 'تأكيد الربط'
                      : 'Confirm Link'}
                </button>
              </div>
            </form>

            <div className="flex items-center gap-3 text-[11px] text-(--text-muted)">
              <span className="h-px flex-1 bg-(--border-subtle)" />
              <span>{ar ? 'أو بالبريد الإلكتروني لابنك' : "or with your child's e-mail"}</span>
              <span className="h-px flex-1 bg-(--border-subtle)" />
            </div>
            <GuardianLinkByEmail locale={ar ? 'ar' : 'en'} />
          </div>
        </div>
      )}
    </AppShell>
  );
}
