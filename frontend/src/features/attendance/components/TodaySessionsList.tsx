'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, CalendarCheck, Clock, Lock, MapPin, Zap } from 'lucide-react';
import type { TodaySession } from '@academy/shared';
import { apiClient } from '@/api/client';
import { EmptyState } from '@/components/ui';
import { useToast } from '@/components/ui/Toast';
import {
  attendanceWindowErrorMessage,
  clockTime,
  useNow,
  windowStateAt,
} from '../attendance-window';

interface TodaySessionsListProps {
  items: TodaySession[];
  locale: string;
  /** Called after a session was opened, so the list can refresh its counters. */
  onChanged?: () => void;
}

/**
 * Today's sessions of the coach (owner decision 2026-11-28): the quick-attendance button appears only while the
 * session's attendance window is open (15 minutes before the start until the end). A timetable session gets its
 * attendance sheet the first time it is opened.
 */
export function TodaySessionsList({ items, locale, onChanged }: TodaySessionsListProps) {
  const router = useRouter();
  const { toast } = useToast();
  const now = useNow();
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const isAr = locale === 'ar';

  const openAttendance = async (item: TodaySession) => {
    if (item.sessionId) {
      router.push(`/attendance/quick?sessionId=${item.sessionId}`);
      return;
    }
    if (!item.groupId) return;
    setOpeningKey(item.key);
    try {
      const { sessionId } = await apiClient.attendance.startTimetableSession({
        groupId: item.groupId,
        date: item.date,
        startTime: item.startTime,
      });
      onChanged?.();
      router.push(`/attendance/quick?sessionId=${sessionId}`);
    } catch (err) {
      toast.error(
        attendanceWindowErrorMessage(err, locale) ??
          (isAr ? 'تعذر فتح التحضير' : 'Could not open attendance'),
      );
    } finally {
      setOpeningKey(null);
    }
  };

  if (items.length === 0) {
    return (
      <EmptyState
        icon={CalendarCheck}
        title={isAr ? 'مفيش حصص النهارده' : 'No sessions today'}
        description={
          isAr
            ? 'حصص مجموعاتك بتظهر هنا يوم الحصة.'
            : 'Your groups’ sessions appear here on the day.'
        }
      />
    );
  }

  // What the coach can act on comes first: open now, then coming up, then ended.
  const order = { OPEN: 0, UPCOMING: 1, ENDED: 2 } as const;
  const sorted = [...items].sort(
    (a, b) =>
      order[windowStateAt(a, now)] - order[windowStateAt(b, now)] ||
      a.startTime.localeCompare(b.startTime),
  );

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {sorted.map((item) => {
        const state = windowStateAt(item, now);
        return (
          <div
            key={item.key}
            className={`rounded-xl border bg-[var(--bg-surface)] p-5 flex flex-col justify-between shadow-sm transition-all ${
              state === 'OPEN'
                ? 'border-emerald-500/60 ring-1 ring-emerald-500/30'
                : 'border-(--border-subtle)'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-sm font-bold text-(--text-main)">{item.groupName}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    state === 'OPEN'
                      ? 'bg-emerald-500/15 text-emerald-600'
                      : state === 'UPCOMING'
                        ? 'bg-(--accent-primary)/10 text-(--accent-primary)'
                        : 'bg-(--bg-base) text-(--text-muted)'
                  }`}
                >
                  {state === 'OPEN'
                    ? isAr
                      ? 'التحضير مفتوح'
                      : 'Attendance open'
                    : state === 'UPCOMING'
                      ? isAr
                        ? 'لسه'
                        : 'Upcoming'
                      : isAr
                        ? 'خلصت'
                        : 'Ended'}
                </span>
              </div>
              <div className="text-xs text-(--text-muted) flex flex-wrap items-center gap-x-4 gap-y-1 mb-4">
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  <bdi>
                    {item.startTime} - {item.endTime}
                  </bdi>
                </span>
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {item.branchName}
                  {item.location ? `${isAr ? '، ' : ' · '}${item.location}` : ''}
                </span>
                {item.timetableStatus === 'EXTRA' && (
                  <span className="font-semibold">{isAr ? 'حصة إضافية' : 'Extra session'}</span>
                )}
                {item.timetableStatus === 'RESCHEDULED' && (
                  <span className="font-semibold">{isAr ? 'ميعاد بديل' : 'Moved session'}</span>
                )}
                {item.sessionId && (
                  <span>
                    {isAr
                      ? `اتسجل ${item.totalMarked} من ${item.totalExpected}`
                      : `${item.totalMarked} of ${item.totalExpected} marked`}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-3 border-t border-(--border-subtle)">
              {state === 'OPEN' ? (
                <button
                  type="button"
                  onClick={() => void openAttendance(item)}
                  disabled={openingKey === item.key}
                  className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 transition-all shadow-sm cursor-pointer"
                >
                  <Zap className="h-4 w-4" />
                  <span>{isAr ? 'تسجيل الحضور السريع' : 'Quick attendance'}</span>
                </button>
              ) : (
                <span className="flex-1 flex items-center justify-center gap-2 rounded-lg border border-(--border-subtle) bg-(--bg-base) px-3 py-2.5 text-xs font-semibold text-(--text-muted)">
                  {state === 'UPCOMING' ? (
                    <>
                      <Clock className="h-3.5 w-3.5" />
                      {isAr
                        ? `التحضير يفتح ${clockTime(item.attendanceOpensAt, locale)}`
                        : `Opens at ${clockTime(item.attendanceOpensAt, locale)}`}
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      {isAr ? 'التحضير اتقفل' : 'Attendance closed'}
                    </>
                  )}
                </span>
              )}
              {item.sessionId && (
                <Link
                  href={`/evaluations?sessionId=${item.sessionId}`}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-(--border-subtle) bg-(--bg-base) px-3 py-2.5 text-xs font-semibold text-(--text-main) hover:border-[var(--accent-primary)] hover:text-(--accent-primary) transition-all"
                >
                  <Award className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{isAr ? 'تقييم' : 'Evaluate'}</span>
                </Link>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
