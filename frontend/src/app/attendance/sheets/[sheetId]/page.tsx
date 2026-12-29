'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Building2, CalendarCheck, Users, Wallet } from 'lucide-react';
import { Permission, type AttendanceSheet, type AttendanceStatus } from '@academy/shared';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import type { AccessRule } from '@/lib/auth/access-rules';
import { can } from '@/lib/auth/permissions';
import { apiClient } from '@/api/client';
import { getErrorMessage } from '@/lib/http/api-error';
import { AppShell } from '@/components/layout/AppShell';
import { EmptyState, ErrorState, PageHeader } from '@/components/ui';
import { PageSkeleton } from '@/components/ui/skeleton';
import {
  AttendanceCorrectionDialog,
  type CorrectionTarget,
} from '@/features/attendance/components/AttendanceCorrectionDialog';

const PAGE_ACCESS: AccessRule = { anyOf: [Permission.ATTENDANCE_READ] };

const STATUS: Record<AttendanceStatus, { ar: string; en: string; className: string }> = {
  PRESENT: {
    ar: 'حاضر',
    en: 'Present',
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  LATE: {
    ar: 'متأخر',
    en: 'Late',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  ABSENT: { ar: 'غائب', en: 'Absent', className: 'bg-rose-500/10 text-rose-600' },
  EXCUSED: { ar: 'معذور', en: 'Excused', className: 'bg-sky-500/10 text-sky-600' },
  UNMARKED: {
    ar: 'متحضّرش',
    en: 'Not marked',
    className: 'bg-(--bg-surface-subtle) text-(--text-muted)',
  },
};

/**
 * One session saved from quick attendance, its players split into sections by group and branch (owner decision
 * 2026-12-29). It is closed: a player's status changes through the correction dialog, directly or as a request.
 */
export default function AttendanceSheetPage() {
  const { sheetId } = useParams<{ sheetId: string }>();
  const { user, activeTenant, isLoading } = useAuth();
  const { locale } = useLocale();
  const isAr = locale === 'ar';
  const { label: currencyLabel } = useAcademyCurrency();
  useAccessGuard(PAGE_ACCESS);

  const canMark = can(user, activeTenant, Permission.ATTENDANCE_MARK);
  const canApplyDirectly =
    activeTenant?.role === 'OWNER' ||
    activeTenant?.role === 'MANAGER' ||
    Boolean(activeTenant?.canCorrectAttendance);

  const [sheet, setSheet] = useState<AttendanceSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);

  const load = useCallback(async () => {
    try {
      setSheet(await apiClient.attendance.getSheet(sheetId));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, isAr ? 'تعذر تحميل الحصة' : 'Could not load the session'));
    }
  }, [sheetId, isAr]);

  useEffect(() => {
    if (user && activeTenant) void load();
  }, [user, activeTenant, load]);

  if (error && !sheet) {
    return (
      <AppShell>
        <ErrorState message={error} onRetry={() => void load()} />
      </AppShell>
    );
  }
  if (isLoading || !user || !sheet) {
    return (
      <AppShell>
        <PageSkeleton variant="detail" />
      </AppShell>
    );
  }

  const total = (pick: (s: AttendanceSheet['sections'][number]) => number) =>
    sheet.sections.reduce((n, s) => n + pick(s), 0);
  const counts = (c: { present: number; late: number; absent: number; excused: number }) =>
    isAr
      ? `${c.present} حاضر · ${c.late} متأخر · ${c.absent} غائب · ${c.excused} معذور`
      : `${c.present} present · ${c.late} late · ${c.absent} absent · ${c.excused} excused`;

  return (
    <AppShell>
      <div className="space-y-5">
        <PageHeader
          title={isAr ? 'كشف الحصة' : 'Session sheet'}
          description={`${sheet.sessionDate} · ${sheet.startTime} - ${sheet.endTime}`}
          icon={CalendarCheck}
          breadcrumbs={[
            { label: isAr ? 'الحصص التدريبية' : 'Sessions', href: '/sessions' },
            { label: isAr ? 'كشف الحصة' : 'Session sheet' },
          ]}
        />
        <p className="text-sm font-semibold text-(--text-main)">
          {counts({
            present: total((s) => s.totalPresent),
            late: total((s) => s.totalLate),
            absent: total((s) => s.totalAbsent),
            excused: total((s) => s.totalExcused),
          })}
        </p>
        {/* Sent by the API to the owner and the admins only. */}
        {sheet.collected && (
          <p
            data-testid="sheet-collected"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] px-4 py-3 text-sm font-bold text-(--text-main)"
          >
            <Wallet className="h-4 w-4 text-(--accent-primary)" aria-hidden />
            {isAr ? 'اتدفع في الحصة: ' : 'Paid in this session: '}
            {(sheet.collected.cash + sheet.collected.electronic).toLocaleString()} {currencyLabel}
            {sheet.collected.electronic > 0 && (
              <span className="text-xs font-normal text-(--text-muted)">
                {isAr
                  ? `كاش ${sheet.collected.cash.toLocaleString()} · إلكتروني ${sheet.collected.electronic.toLocaleString()}`
                  : `cash ${sheet.collected.cash.toLocaleString()} · electronic ${sheet.collected.electronic.toLocaleString()}`}
              </span>
            )}
          </p>
        )}

        {sheet.sections.map((s) => (
          <section
            key={s.sessionId}
            aria-labelledby={`section-${s.sessionId}`}
            className="rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] shadow-sm overflow-hidden"
          >
            <header className="border-b border-(--border-subtle) bg-(--bg-surface-subtle) px-4 py-3">
              <h2
                id={`section-${s.sessionId}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold text-(--text-main)"
              >
                {s.groupName}
                <span className="inline-flex items-center gap-1 text-xs font-normal text-(--text-muted)">
                  <Building2 className="h-3.5 w-3.5" />
                  {s.branchName}
                </span>
                <bdi dir="ltr" className="text-xs font-normal text-(--text-muted)">
                  {s.startTime} - {s.endTime}
                </bdi>
              </h2>
              <p className="mt-0.5 text-xs text-(--text-muted)">
                {counts({
                  present: s.totalPresent,
                  late: s.totalLate,
                  absent: s.totalAbsent,
                  excused: s.totalExcused,
                })}
              </p>
            </header>
            {s.players.length === 0 ? (
              <EmptyState
                icon={Users}
                title={isAr ? 'مفيش لاعيبة' : 'No players'}
                description={
                  isAr ? 'مفيش حد متسجل في المجموعة دي.' : 'Nobody is recorded in this group.'
                }
              />
            ) : (
              <ul className="divide-y divide-(--border-subtle)">
                {s.players.map((p) => (
                  <li key={p.playerId} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-(--text-main)">
                      {p.name || (isAr ? 'لاعب غير معروف' : 'Unknown player')}
                    </span>
                    {p.paid !== undefined && p.paid > 0 && (
                      <span className="shrink-0 text-xs font-bold text-emerald-600">
                        {isAr ? 'دفع' : 'Paid'} {p.paid.toLocaleString()} {currencyLabel}
                      </span>
                    )}
                    <span
                      className={`shrink-0 rounded-lg px-2 py-1 text-xs font-bold ${STATUS[p.status].className}`}
                    >
                      {isAr ? STATUS[p.status].ar : STATUS[p.status].en}
                    </span>
                    {canMark && s.status === 'CLOSED' && (
                      <button
                        type="button"
                        aria-label={`${canApplyDirectly ? (isAr ? 'تعديل' : 'Change') : isAr ? 'طلب تعديل' : 'Request change'}: ${p.name}`}
                        onClick={() =>
                          setCorrecting({
                            sessionId: s.sessionId,
                            playerId: p.playerId,
                            playerName: p.name,
                            status: p.status,
                          })
                        }
                        className="shrink-0 rounded-lg border border-(--border-subtle) px-2.5 py-1 text-xs font-semibold text-(--accent-primary) hover:border-(--accent-primary)"
                      >
                        {canApplyDirectly
                          ? isAr
                            ? 'تعديل'
                            : 'Change'
                          : isAr
                            ? 'طلب تعديل'
                            : 'Request change'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <AttendanceCorrectionDialog
        item={correcting}
        locale={locale}
        canApplyDirectly={canApplyDirectly}
        onClose={() => setCorrecting(null)}
        onCorrected={() => void load()}
      />
    </AppShell>
  );
}
