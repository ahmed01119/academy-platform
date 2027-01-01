'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import { useApiUpdates } from '@/hooks/useApiUpdates';
import { useLocale } from '@/contexts/locale-context';
import { apiClient } from '@/api/client';
import { AppShell } from '../../components/layout/AppShell';
import { PageHeader, StatCard } from '../../components/ui';
import { PageSkeleton } from '@/components/ui/skeleton';
import {
  UserCheck,
  CalendarCheck,
  Users,
  Award,
  Clock,
  ChevronLeft,
  ChevronRight,
  UserPlus,
} from 'lucide-react';
import type { TodaySession, TrainingGroupSummary } from '@academy/shared';
import { TodaySessionsList } from '@/features/attendance/components/TodaySessionsList';
import { CoachWeekSchedule } from '@/features/coach/components/CoachWeekSchedule';
import { Permission } from '@academy/shared';
import { can } from '@/lib/auth/permissions';

interface CoachCacheData {
  todaySessions: TodaySession[];
  assignedGroups: TrainingGroupSummary[];
}

function getStoredCoachCache(cacheKey: string): CoachCacheData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(cacheKey);
    return raw ? (JSON.parse(raw) as CoachCacheData) : null;
  } catch {
    return null;
  }
}

/** "كابتن <name>", unless the stored name already carries a title (e.g. "كابتن محمد" or "Coach David"). */
function withCoachTitle(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return /^(كابتن|الكابتن|coach|captain)\s/i.test(trimmed) ? trimmed : `كابتن ${trimmed}`;
}

export default function CoachWorkspacePage() {
  const { user, activeTenant, memberships, switchTenant, isLoading: authLoading } = useAuth();
  const canReviewRequests = can(user, activeTenant, Permission.PLAYER_APPLICATION_REVIEW);
  const coachAcademies = memberships.filter((m) => m.role === 'COACH');
  const { locale, isRtl } = useLocale();

  // v2: today's sessions carry their attendance window (owner decision 2026-11-28).
  const cacheKey = user ? `sportexus_coach_v2_${user.id}` : 'sportexus_coach_v2';
  // Client-safe state initialization to prevent React hydration mismatch (#418)
  const [cachedData, setCachedData] = useState<CoachCacheData | null>(null);
  const [todaySessions, setTodaySessions] = useState<TodaySession[]>([]);
  const [assignedGroups, setAssignedGroups] = useState<TrainingGroupSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Hydrate cache on client mount
  useEffect(() => {
    const cached = getStoredCoachCache(cacheKey);
    if (cached) {
      setCachedData(cached);
      if (cached.todaySessions.length > 0) setTodaySessions(cached.todaySessions);
      if (cached.assignedGroups.length > 0) setAssignedGroups(cached.assignedGroups);
      setIsLoading(false);
    }
  }, [cacheKey]);

  const loadCoachData = React.useCallback(async () => {
    if (!cachedData) {
      setIsLoading(true);
    }
    try {
      const [sessionsRes, groupsRes] = await Promise.all([
        apiClient.attendance.today().catch(() => ({ items: [] as TodaySession[] })),
        apiClient.groups.list().catch(() => ({ items: [] })),
      ]);
      const nextSessions = sessionsRes.items || [];
      const nextGroups = groupsRes.items || [];
      setTodaySessions(nextSessions);
      setAssignedGroups(nextGroups);

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(
            cacheKey,
            JSON.stringify({
              todaySessions: nextSessions,
              assignedGroups: nextGroups,
            }),
          );
        } catch {
          // Ignore
        }
      }
    } catch {
      // Handled gracefully
    } finally {
      setIsLoading(false);
    }
  }, [cacheKey, cachedData]);

  useAccessGuard('authenticated');

  useEffect(() => {
    if (user) {
      void loadCoachData();
    }
  }, [user, authLoading, loadCoachData]);
  useApiUpdates(['/groups'], () => void loadCoachData());

  const ChevronIcon = isRtl ? ChevronLeft : ChevronRight;

  if (authLoading || isLoading) {
    return (
      <AppShell>
        <PageSkeleton hasStats statsCount={3} variant="list" hasFilters />
      </AppShell>
    );
  }

  return (
    <AppShell breadcrumbs={[{ label: locale === 'ar' ? 'مساحة عمل المدرب' : 'Coach Workspace' }]}>
      <div className="space-y-8">
        {/* Welcome Coach Header */}
        <PageHeader
          title={
            locale === 'ar'
              ? `مساحة المدرب: ${withCoachTitle(user?.name)}`
              : `Coach Workspace: ${user?.name || ''}`
          }
          description={
            locale === 'ar'
              ? 'إدارة الحصص التدريبية اليومية، التحضير الفوري بالباركود، وتقييم أداء وتطور اللاعبين ميدانياً.'
              : 'Manage daily training sessions, quick barcode attendance, and on-field player performance evaluation.'
          }
          icon={UserCheck}
          badge={
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent-primary)] bg-(--accent-primary)/10 px-3 py-1 rounded-full border border-[var(--accent-primary)]/20">
              {activeTenant?.tenantName || (locale === 'ar' ? 'الأكاديمية' : 'Academy')}
            </span>
          }
          actions={
            <div className="flex items-center gap-3">
              <Link
                href="/evaluations"
                className="flex items-center gap-2 rounded-xl bg-(--accent-primary) px-4 py-2.5 text-sm font-semibold text-(--accent-primary-fg) shadow-md shadow-[var(--accent-primary)]/20 hover:opacity-90 transition-all"
              >
                <Award className="h-4 w-4" />
                <span>{locale === 'ar' ? 'تقييمات اللاعبين' : 'Player Evaluations'}</span>
              </Link>
              {canReviewRequests && (
                <Link
                  href="/players?tab=applications"
                  className="flex items-center gap-2 rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold text-(--text-main) hover:border-[var(--accent-primary)] hover:text-(--accent-primary) transition-all"
                >
                  <UserPlus className="h-4 w-4 text-[var(--accent-primary)]" />
                  <span>{locale === 'ar' ? 'طلبات الانضمام' : 'Join Requests'}</span>
                </Link>
              )}
            </div>
          }
        />

        {/* Section 1: Today's Training Sessions */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-(--text-main) flex items-center gap-2">
              <Clock className="h-5 w-5 text-[var(--accent-primary)]" />
              <span>
                {locale === 'ar' ? 'جدول حصص اليوم التدريبية' : "Today's Training Schedule"}
              </span>
            </h2>
            <Link
              href="/sessions"
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline flex items-center gap-1"
            >
              <span>{locale === 'ar' ? 'عرض كل الحصص' : 'View All Sessions'}</span>
              <ChevronIcon className="h-3.5 w-3.5" />
            </Link>
          </div>

          <TodaySessionsList
            items={todaySessions}
            locale={locale}
            onChanged={() => void loadCoachData()}
          />
        </div>

        {/* Where the coach works: academies and branches (owner decision 2026-11-28) */}
        {coachAcademies.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-(--text-main)">
              {locale === 'ar' ? 'أكاديمياتي وفروعي' : 'My academies and branches'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {coachAcademies.map((m) => {
                const isCurrent = m.tenantId === activeTenant?.tenantId;
                return (
                  <div
                    key={m.tenantId}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-4 ${
                      isCurrent
                        ? 'border-(--accent-primary) bg-(--accent-primary)/5'
                        : 'border-(--border-subtle) bg-(--bg-surface)'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-(--text-main)">
                        {m.tenantName}
                      </div>
                      <div className="text-[11px] text-(--text-muted)">
                        {m.branchName ||
                          (locale === 'ar' ? 'الفرع لسه مش متحدد' : 'Branch not set')}
                      </div>
                    </div>
                    {isCurrent ? (
                      <span className="text-[11px] font-bold text-(--accent-primary)">
                        {locale === 'ar' ? 'شغال فيها دلوقتي' : 'Current'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void switchTenant(m.tenantId)}
                        className="rounded-lg border border-(--border-subtle) px-3 py-1.5 text-xs font-semibold text-(--text-main) hover:border-(--accent-primary)"
                      >
                        {locale === 'ar' ? 'افتحها' : 'Open'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <CoachWeekSchedule groups={assignedGroups} locale={locale} />

        {/* Quick Stat Cards Grid */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
          <StatCard
            title={locale === 'ar' ? 'حصص اليوم الميدانية' : "Today's Sessions"}
            value={todaySessions.length}
            icon={CalendarCheck}
            subtitle={
              locale === 'ar'
                ? 'حصص تدريبية مبرمجة لليوم في الفروع'
                : 'Training sessions scheduled today across branches'
            }
          />
          <StatCard
            title={locale === 'ar' ? 'فرق التدريب المعتمدة' : 'Assigned Training Groups'}
            value={assignedGroups.length}
            icon={Users}
            subtitle={
              locale === 'ar'
                ? 'مجموعات وفئات عمرية مسندة إليك'
                : 'Groups and age categories assigned to you'
            }
          />
          <StatCard
            title={
              locale === 'ar' ? 'الذكاء الرياضي والتطوير' : 'Sports Intelligence & Development'
            }
            value={locale === 'ar' ? '4 محاور' : '4 Pillars'}
            icon={Award}
            subtitle={
              locale === 'ar'
                ? 'فني، تكتيكي، بدني وسلوكي'
                : 'Technical, Tactical, Physical & Behavioral'
            }
          />
        </div>

        {/* Section 2: Assigned Training Groups */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-(--text-main) flex items-center gap-2">
              <Users className="h-5 w-5 text-[var(--accent-primary)]" />
              <span>
                {locale === 'ar' ? 'المجموعات والفرق المسندة' : 'Assigned Groups & Teams'}
              </span>
            </h2>
            <Link
              href="/groups"
              className="text-xs font-semibold text-[var(--accent-primary)] hover:underline flex items-center gap-1"
            >
              <span>{locale === 'ar' ? 'عرض كل المجموعات' : 'View All Groups'}</span>
              <ChevronIcon className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {assignedGroups.map((group) => (
              <div
                key={group.id}
                className="rounded-xl border border-(--border-subtle) bg-[var(--bg-surface)] p-4 hover:border-[var(--accent-primary)]/40 transition-colors shadow-sm"
              >
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-bold text-sm text-(--text-main)">{group.name}</h4>
                  {group.ageCategory && (
                    <span className="rounded bg-(--accent-primary)/10 border border-[var(--accent-primary)]/20 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                      {group.ageCategory}
                    </span>
                  )}
                </div>
                <p className="text-xs text-(--text-muted) mb-3">
                  {group.description ||
                    (locale === 'ar' ? 'فريق تدريبي معتمد بالأكاديمية' : 'Certified training team')}
                </p>
                <div className="flex items-center justify-between text-xs text-(--text-muted) pt-3 border-t border-(--border-subtle)">
                  <span>{group.branchName}</span>
                  <Link
                    href={`/groups/${group.id}`}
                    className="text-[var(--accent-primary)] font-semibold hover:underline flex items-center gap-1"
                  >
                    <span>{locale === 'ar' ? 'كشف الفريق' : 'View Roster'}</span>
                    <ChevronIcon className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
