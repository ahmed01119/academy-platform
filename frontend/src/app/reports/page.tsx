'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BarChart3, MapPin } from 'lucide-react';
import {
  Permission,
  type AcademyReport,
  type BranchSummary,
  type ReportMetrics,
  type ReportPeriod,
} from '@academy/shared';
import { AppShell } from '@/components/layout/AppShell';
import { PageHeader } from '@/components/ui/PageHeader';
import { ErrorState } from '@/components/ui/ErrorState';
import { PageSkeleton } from '@/components/ui/skeleton';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import type { AccessRule } from '@/lib/auth/access-rules';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { api } from '@/api/client';
import { getErrorMessage } from '@/lib/http/api-error';
import { AtRiskPlayers } from '@/features/reports/components/AtRiskPlayers';
import { ReportChange } from '@/features/reports/components/ReportChange';

const PAGE_ACCESS: AccessRule = { anyOf: [Permission.REPORTS_READ] };
const PERIODS: ReportPeriod[] = ['day', 'week', 'month'];

/**
 * Academy reports per branch (owner decision 2026-11-28): groups, sessions and attendance for a day, a week or a month,
 * each figure compared with the period before (growing or shrinking). The owner also gets the week by e-mail.
 */
export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <ReportsContent />
    </Suspense>
  );
}

function ReportsContent() {
  const searchParams = useSearchParams();
  const { user, activeTenant } = useAuth();
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  useAccessGuard(PAGE_ACCESS);

  const initialPeriod = (searchParams.get('period') as ReportPeriod) || 'day';
  const [period, setPeriod] = useState<ReportPeriod>(
    PERIODS.includes(initialPeriod) ? initialPeriod : 'day',
  );
  const [date, setDate] = useState<string>(searchParams.get('date') ?? '');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [report, setReport] = useState<AcademyReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setReport(
        await api.reports.getAcademyReport({
          period,
          date: date || undefined,
          branchId: branchId || undefined,
        }),
      );
    } catch (err) {
      setError(getErrorMessage(err, isAr ? 'تعذر تحميل التقرير' : 'Could not load the report'));
    }
  }, [period, date, branchId, isAr]);

  useEffect(() => {
    if (user && activeTenant) void load();
  }, [user, activeTenant, load]);

  useEffect(() => {
    if (user && activeTenant)
      api.branches
        .list()
        .then(setBranches)
        .catch(() => setBranches([]));
  }, [user, activeTenant]);

  const fmt = (d: string) =>
    new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${d}T00:00:00Z`));
  const periodLabel: Record<ReportPeriod, string> = {
    day: isAr ? 'يوم' : 'Day',
    week: isAr ? 'أسبوع' : 'Week',
    month: isAr ? 'شهر' : 'Month',
  };
  const previousLabel: Record<ReportPeriod, string> = {
    day: isAr ? 'عن اليوم اللي قبله' : 'vs the day before',
    week: isAr ? 'عن الأسبوع اللي قبله' : 'vs the week before',
    month: isAr ? 'عن الشهر اللي قبله' : 'vs the month before',
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title={isAr ? 'التقارير' : 'Reports'}
          description={
            isAr
              ? 'المجموعات والحصص والحضور لكل فرع، ومقارنتها بالفترة اللي قبلها.'
              : 'Groups, sessions and attendance per branch, compared with the period before.'
          }
          icon={BarChart3}
          actions={
            <Link
              href="/attendance/reports"
              className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) px-3 py-2 text-xs font-semibold text-(--text-main) hover:border-(--accent-primary)"
            >
              {isAr ? 'تفاصيل الحضور لكل لاعب' : 'Attendance details'}
            </Link>
          }
        />

        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-(--border-subtle) bg-(--bg-surface) p-4">
          <div
            role="group"
            aria-label={isAr ? 'الفترة' : 'Period'}
            className="flex rounded-xl border border-(--border-subtle) p-1"
          >
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                aria-pressed={period === p}
                className={`rounded-lg px-4 py-1.5 text-xs font-bold ${
                  period === p
                    ? 'bg-(--accent-primary) text-(--accent-primary-fg)'
                    : 'text-(--text-muted)'
                }`}
              >
                {periodLabel[p]}
              </button>
            ))}
          </div>
          <label className="text-xs text-(--text-muted)">
            <span className="mb-1 block">{isAr ? 'لحد يوم' : 'Up to'}</span>
            <input
              type="date"
              value={date || report?.to || ''}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) px-3 py-1.5 text-sm text-(--text-main)"
            />
          </label>
          {branches.length > 1 && (
            <label className="text-xs text-(--text-muted)">
              <span className="mb-1 block">{isAr ? 'الفرع' : 'Branch'}</span>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) px-3 py-1.5 text-sm text-(--text-main)"
              >
                <option value="">{isAr ? 'كل الفروع' : 'All branches'}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {user && activeTenant && (
          <AtRiskPlayers isAr={isAr} branchId={branchId || undefined} initialRows={10} />
        )}

        {error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !report ? (
          <PageSkeleton hasStats statsCount={4} variant="list" />
        ) : (
          <>
            <p className="text-xs text-(--text-muted)">
              {isAr
                ? `من ${fmt(report.from)} لحد ${fmt(report.to)}، ${previousLabel[report.period]} (من ${fmt(report.previousFrom)} لحد ${fmt(report.previousTo)})`
                : `${fmt(report.from)} to ${fmt(report.to)}, ${previousLabel[report.period]} (${fmt(report.previousFrom)} to ${fmt(report.previousTo)})`}
            </p>
            <MetricsGrid
              current={report.academy.current}
              previous={report.academy.previous}
              activeGroups={report.academy.activeGroups}
              isAr={isAr}
            />

            {report.branches.map((b) => (
              <section
                key={b.branchId}
                className="space-y-4 rounded-2xl border border-(--border-app) bg-(--bg-surface) p-5"
              >
                <h2 className="flex items-center gap-2 text-base font-bold text-(--text-main)">
                  <MapPin className="h-5 w-5 text-(--accent-primary)" />
                  {b.branchName}
                </h2>
                <MetricsGrid
                  current={b.current}
                  previous={b.previous}
                  activeGroups={b.activeGroups}
                  isAr={isAr}
                  compact
                />
                {b.groups.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[520px] text-sm">
                      <thead>
                        <tr className="text-start text-[11px] text-(--text-muted)">
                          <th className="py-2 text-start">{isAr ? 'المجموعة' : 'Group'}</th>
                          <th className="py-2 text-start">{isAr ? 'لاعبين' : 'Players'}</th>
                          <th className="py-2 text-start">
                            {isAr ? 'حصص اتعملت من الجدول' : 'Sessions held of planned'}
                          </th>
                          <th className="py-2 text-start">{isAr ? 'ملغية' : 'Cancelled'}</th>
                          <th className="py-2 text-start">{isAr ? 'الحضور' : 'Attendance'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-(--border-subtle)">
                        {b.groups.map((g) => (
                          <tr key={g.groupId}>
                            <td className="py-2 font-semibold text-(--text-main)">{g.groupName}</td>
                            <td className="py-2">{g.activePlayers}</td>
                            <td className="py-2">
                              {isAr
                                ? `${g.sessionsHeld} من ${g.plannedSessions}`
                                : `${g.sessionsHeld} of ${g.plannedSessions}`}
                            </td>
                            <td className="py-2">{g.cancelledSessions}</td>
                            <td className="py-2">
                              {g.attendanceRate === null ? '—' : `${g.attendanceRate}%`}{' '}
                              <ReportChange
                                current={g.attendanceRate}
                                previous={g.previousAttendanceRate}
                                unit="%"
                                isAr={isAr}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
            {report.branches.length === 0 && (
              <p className="text-sm text-(--text-muted)">
                {isAr ? 'مفيش فروع نشطة.' : 'No active branches.'}
              </p>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function MetricsGrid({
  current,
  previous,
  activeGroups,
  isAr,
  compact = false,
}: {
  current: ReportMetrics;
  previous: ReportMetrics;
  activeGroups: number;
  isAr: boolean;
  compact?: boolean;
}) {
  const tiles: Array<{ label: string; value: string; note?: string; change: React.ReactNode }> = [
    {
      label: isAr ? 'نسبة الحضور' : 'Attendance',
      value: current.attendanceRate === null ? '—' : `${current.attendanceRate}%`,
      change: (
        <ReportChange
          current={current.attendanceRate}
          previous={previous.attendanceRate}
          unit="%"
          isAr={isAr}
        />
      ),
    },
    {
      label: isAr ? 'حصص اتعملت' : 'Sessions held',
      value: String(current.sessionsHeld),
      note: isAr
        ? `في الجدول: ${current.plannedSessions}`
        : `On the timetable: ${current.plannedSessions}`,
      change: (
        <ReportChange current={current.sessionsHeld} previous={previous.sessionsHeld} isAr={isAr} />
      ),
    },
    {
      label: isAr ? 'حصص ملغية' : 'Cancelled',
      value: String(current.cancelledSessions),
      change: (
        <ReportChange
          current={current.cancelledSessions}
          previous={previous.cancelledSessions}
          isAr={isAr}
          lowerIsBetter
        />
      ),
    },
    {
      label: isAr ? 'لاعبين نشطين' : 'Active players',
      value: String(current.activePlayers),
      change: (
        <ReportChange
          current={current.activePlayers}
          previous={previous.activePlayers}
          isAr={isAr}
        />
      ),
    },
    {
      label: isAr ? 'لاعبين جداد' : 'New players',
      value: String(current.newPlayers),
      change: (
        <ReportChange current={current.newPlayers} previous={previous.newPlayers} isAr={isAr} />
      ),
    },
    {
      label: isAr ? 'حاضر' : 'Present',
      value: String(current.present),
      note: isAr
        ? `متأخر ${current.late}، غائب ${current.absent}، بعذر ${current.excused}`
        : `Late ${current.late}, absent ${current.absent}, excused ${current.excused}`,
      change: null,
    },
    {
      label: isAr ? 'مجموعات نشطة' : 'Active groups',
      value: String(activeGroups),
      change: null,
    },
  ];
  return (
    <div
      className={`grid gap-3 ${compact ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 lg:grid-cols-4'}`}
    >
      {tiles.map((t) => (
        <div
          key={t.label}
          className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-3"
        >
          <div className="text-[11px] text-(--text-muted)">{t.label}</div>
          <div className="text-lg font-black text-(--text-main)">
            <bdi>{t.value}</bdi>
          </div>
          {t.note && <div className="text-[11px] text-(--text-muted)">{t.note}</div>}
          {t.change && <div className="text-[11px]">{t.change}</div>}
        </div>
      ))}
    </div>
  );
}
