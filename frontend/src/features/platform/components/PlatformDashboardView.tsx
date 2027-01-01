'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { APPLICATIONS_CHANGED_EVENT } from '@/features/realtime/realtime-events';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Building2,
  CalendarCheck,
  ClipboardList,
  RefreshCw,
  UserPlus,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import type { PlatformDashboard, PlatformDashboardAcademy } from '@academy/shared';
import { apiClient } from '@/api/client';
import { useAuth } from '@/contexts/auth-context';
import { StatCard } from '@/components/ui/StatCard';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/ui/skeleton';

interface PlatformDashboardViewProps {
  locale: string;
}

/**
 * The platform owner's dashboard (owner decision 2026-11-28): every academy, every person and every request, today's
 * attendance across the platform, and a way into any academy. Read-only here; managing happens inside the academy.
 */
export function PlatformDashboardView({ locale }: PlatformDashboardViewProps) {
  const router = useRouter();
  const { switchTenant } = useAuth();
  const isAr = locale === 'ar';
  const [data, setData] = useState<PlatformDashboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [opening, setOpening] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setData(await apiClient.platform.getDashboard());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // New or reviewed applications show here at once (owner decision 2026-11-29).
    const onChange = () => void load();
    window.addEventListener(APPLICATIONS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(APPLICATIONS_CHANGED_EVENT, onChange);
  }, [load]);

  const academies = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (data?.academies ?? []).filter((a) => !query || a.name.toLowerCase().includes(query));
  }, [data, search]);

  const openAcademy = async (academy: PlatformDashboardAcademy) => {
    setOpening(academy.id);
    try {
      await switchTenant(academy.id);
      router.push('/dashboard');
    } finally {
      setOpening(null);
    }
  };

  if (failed) {
    return (
      <ErrorState
        title={isAr ? 'تعذر تحميل لوحة المنصة' : 'Could not load the platform dashboard'}
        message={isAr ? 'حاول تاني بعد شوية.' : 'Please try again in a moment.'}
        onRetry={() => void load()}
      />
    );
  }
  if (!data) return <PageSkeleton hasStats statsCount={4} variant="list" />;

  const { totals, today } = data;
  const marked = today.present + today.late + today.absent + today.excused;
  const todayRate = marked > 0 ? Math.round(((today.present + today.late) / marked) * 100) : null;
  const n = (v: number) => v.toLocaleString(isAr ? 'ar-EG-u-nu-latn' : 'en-US');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-(--text-main)">
            {isAr ? 'لوحة المنصة' : 'Platform dashboard'}
          </h1>
          <p className="text-sm text-(--text-muted)">
            {isAr
              ? 'كل الأكاديميات والناس والطلبات في مكان واحد. افتح أي أكاديمية لإدارتها.'
              : 'Every academy, person and request in one place. Open an academy to manage it.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Owner decision 2026-11-29: register a player in any academy (academy, then branch, in the form). */}
          <Link
            href="/players/new"
            className="flex items-center gap-2 rounded-xl bg-(--accent-primary) px-3 py-2 text-xs font-bold text-(--accent-primary-fg)"
          >
            <UserPlus className="h-4 w-4" />
            {isAr ? 'تسجيل لاعب' : 'Register a player'}
          </Link>
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-2 rounded-xl border border-(--border-subtle) bg-(--bg-surface) px-3 py-2 text-xs font-semibold text-(--text-main)"
          >
            <RefreshCw className="h-4 w-4" />
            {isAr ? 'تحديث' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/platform?tab=academies" className="block rounded-2xl">
          <StatCard
            title={isAr ? 'الأكاديميات' : 'Academies'}
            value={n(totals.academies)}
            subtitle={
              isAr
                ? `${n(totals.activeAcademies)} نشطة، ${n(totals.suspendedAcademies)} موقوفة`
                : `${totals.activeAcademies} active · ${totals.suspendedAcademies} suspended`
            }
            icon={Building2}
          />
        </Link>
        <Link href="/platform?tab=users" className="block rounded-2xl">
          <StatCard
            title={isAr ? 'الموظفين' : 'Staff'}
            value={n(totals.owners + totals.managers + totals.coaches)}
            subtitle={
              isAr
                ? `${n(totals.owners)} مالك، ${n(totals.managers)} إداري، ${n(totals.coaches)} مدرب`
                : `${totals.owners} owners · ${totals.managers} admins · ${totals.coaches} coaches`
            }
            icon={UserCheck}
          />
        </Link>
        <StatCard
          title={isAr ? 'اللاعبين وأولياء الأمور' : 'Players & guardians'}
          value={n(totals.players)}
          subtitle={isAr ? `${n(totals.guardians)} ولي أمر` : `${totals.guardians} guardians`}
          icon={Users}
        />
        <Link href="/platform?tab=applications" className="block rounded-2xl">
          <StatCard
            title={isAr ? 'طلبات مستنية' : 'Pending requests'}
            value={n(totals.pendingApplications + totals.pendingJoinRequests)}
            subtitle={
              isAr
                ? `${n(totals.pendingApplications)} تأسيس أكاديمية، ${n(totals.pendingJoinRequests)} انضمام لاعبين`
                : `${totals.pendingApplications} academy · ${totals.pendingJoinRequests} player join`
            }
            icon={ClipboardList}
          />
        </Link>
      </div>

      <section className="rounded-2xl border border-(--border-app) bg-(--bg-surface) p-5">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-(--text-main)">
          <CalendarCheck className="h-5 w-5 text-(--accent-primary)" />
          {isAr ? 'حضور النهارده في كل الأكاديميات' : "Today's attendance, all academies"}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-center">
          {[
            [isAr ? 'حصص' : 'Sessions', today.sessions],
            [isAr ? 'حاضر' : 'Present', today.present],
            [isAr ? 'متأخر' : 'Late', today.late],
            [isAr ? 'غائب' : 'Absent', today.absent],
            [isAr ? 'بعذر' : 'Excused', today.excused],
            [isAr ? 'لسه ماتسجلش' : 'Not marked', today.unmarked],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-xl border border-(--border-subtle) p-3">
              <div className="text-[11px] text-(--text-muted)">{label}</div>
              <div className="text-lg font-black text-(--text-main)">{n(Number(value))}</div>
            </div>
          ))}
        </div>
        {todayRate !== null && (
          <p className="mt-3 text-xs text-(--text-muted)">
            {isAr ? `نسبة الحضور النهارده ${n(todayRate)}٪` : `Attendance today ${todayRate}%`}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-(--border-app) bg-(--bg-surface) p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-(--text-main)">
            {isAr ? 'كل الأكاديميات' : 'All academies'}
          </h2>
          <label className="flex items-center gap-2 rounded-xl border border-(--border-subtle) px-3 py-2">
            <Search className="h-4 w-4 text-(--text-muted)" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isAr ? 'دوّر باسم الأكاديمية' : 'Search by name'}
              className="bg-transparent text-sm outline-none"
            />
          </label>
        </div>

        {academies.length === 0 ? (
          <p className="py-6 text-center text-sm text-(--text-muted)">
            {isAr ? 'مفيش أكاديميات.' : 'No academies.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {academies.map((a) => (
              <article
                key={a.id}
                className="rounded-xl border border-(--border-subtle) p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-(--text-main)">{a.name}</h3>
                    <p className="text-[11px] text-(--text-muted)">
                      {a.status === 'ACTIVE'
                        ? isAr
                          ? 'نشطة'
                          : 'Active'
                        : isAr
                          ? 'موقوفة'
                          : 'Suspended'}
                      {a.planCode ? `${isAr ? '، ' : ' · '}${a.planCode}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openAcademy(a)}
                    disabled={opening === a.id}
                    className="shrink-0 rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-bold text-(--accent-primary-fg) disabled:opacity-60"
                  >
                    {isAr ? 'فتح' : 'Open'}
                  </button>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-center text-[11px]">
                  {[
                    [isAr ? 'فروع' : 'Branches', a.branches],
                    [isAr ? 'مجموعات' : 'Groups', a.groups],
                    [isAr ? 'لاعبين' : 'Players', a.players],
                    [isAr ? 'موظفين' : 'Staff', a.owners + a.managers + a.coaches],
                    [isAr ? 'أولياء أمور' : 'Guardians', a.guardians],
                    [isAr ? 'طلبات انضمام' : 'Join requests', a.pendingJoinRequests],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-lg bg-(--bg-surface-subtle) p-2">
                      <dt className="text-(--text-muted)">{label}</dt>
                      <dd className="text-sm font-bold text-(--text-main)">{n(Number(value))}</dd>
                    </div>
                  ))}
                </dl>
                <p className="text-[11px] text-(--text-muted)">
                  {isAr
                    ? `آخر 7 أيام: ${n(a.sessionsLast7Days)} حصة${
                        a.attendanceRateLast7Days !== null
                          ? `، حضور ${n(a.attendanceRateLast7Days)}٪`
                          : ''
                      }`
                    : `Last 7 days: ${a.sessionsLast7Days} sessions${
                        a.attendanceRateLast7Days !== null
                          ? ` · ${a.attendanceRateLast7Days}% attendance`
                          : ''
                      }`}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      {data.latestApplications.length > 0 && (
        <section className="rounded-2xl border border-(--border-app) bg-(--bg-surface) p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-(--text-main)">
              {isAr ? 'آخر طلبات التأسيس' : 'Latest academy applications'}
            </h2>
            <Link
              href="/platform?tab=applications"
              className="text-xs font-semibold text-(--accent-primary) hover:underline"
            >
              {isAr ? 'كل الطلبات' : 'All applications'}
            </Link>
          </div>
          <ul className="divide-y divide-(--border-subtle)">
            {data.latestApplications.map((app) => (
              <li key={app.id} className="flex items-center justify-between py-2 text-sm">
                <span className="truncate text-(--text-main)">{app.academyName}</span>
                <span className="text-xs text-(--text-muted)">
                  {app.status === 'PENDING_REVIEW'
                    ? isAr
                      ? 'قيد المراجعة'
                      : 'Pending'
                    : app.status === 'MORE_INFO_REQUESTED'
                      ? isAr
                        ? 'مطلوب تفاصيل'
                        : 'More info requested'
                      : app.status === 'APPROVED'
                        ? isAr
                          ? 'اتقبل'
                          : 'Approved'
                        : isAr
                          ? 'اترفض'
                          : 'Rejected'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
