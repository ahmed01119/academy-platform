'use client';

import React, { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { GroupOccurrence, TrainingGroupSummary } from '@academy/shared';
import { apiClient } from '@/api/client';
import { ListSkeleton } from '@/components/ui/skeleton';

interface CoachWeekScheduleProps {
  groups: TrainingGroupSummary[];
  locale: string;
}

interface Row extends GroupOccurrence {
  groupName: string;
  branchName?: string;
}

/**
 * The coach's next 7 days from the fixed weekly timetable of their groups, with cancelled, moved and extra sessions
 * marked (owner decision 2026-11-28: a coach sees their groups, branches and session times).
 */
export function CoachWeekSchedule({ groups, locale }: CoachWeekScheduleProps) {
  const isAr = locale === 'ar';
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (groups.length === 0) {
      setRows([]);
      return;
    }
    Promise.all(
      groups.map((g) =>
        apiClient.groups
          .getCalendar(g.id, { weeks: 1 })
          .then((c) =>
            c.occurrences.map((o) => ({ ...o, groupName: g.name, branchName: g.branchName })),
          )
          .catch(() => [] as Row[]),
      ),
    ).then((all) => {
      if (cancelled) return;
      setRows(
        all
          .flat()
          .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [groups]);

  const dayLabel = (date: string) =>
    new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));

  const statusLabel = (o: Row): string | null => {
    if (o.status === 'CANCELLED') return isAr ? 'ملغية' : 'Cancelled';
    if (o.status === 'MOVED') return isAr ? 'اتنقلت' : 'Moved';
    if (o.status === 'RESCHEDULED') return isAr ? 'ميعاد بديل' : 'New time';
    if (o.status === 'EXTRA') return isAr ? 'حصة إضافية' : 'Extra';
    return null;
  };

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold text-(--text-main) flex items-center gap-2">
        <CalendarDays className="h-5 w-5 text-[var(--accent-primary)]" />
        {isAr ? 'مواعيدي الأسبوع ده' : 'My week'}
      </h2>
      {rows === null ? (
        <ListSkeleton rows={3} hasActions={false} />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-(--border-subtle) bg-(--bg-surface) p-4 text-sm text-(--text-muted)">
          {isAr ? 'مفيش حصص في الأسبوع ده لمجموعاتك.' : 'No sessions this week for your groups.'}
        </p>
      ) : (
        <ul className="divide-y divide-(--border-subtle) rounded-xl border border-(--border-subtle) bg-(--bg-surface)">
          {rows.map((o, i) => {
            const badge = statusLabel(o);
            const off = o.status === 'CANCELLED' || o.status === 'MOVED';
            return (
              <li
                key={`${o.date}-${o.startTime}-${o.groupName}-${i}`}
                className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm ${off ? 'opacity-60' : ''}`}
              >
                <div className="min-w-0">
                  <div className={`font-bold text-(--text-main) ${off ? 'line-through' : ''}`}>
                    {o.groupName}
                  </div>
                  <div className="text-[11px] text-(--text-muted)">
                    {dayLabel(o.date)}
                    {isAr ? '، ' : ' · '}
                    <bdi>
                      {o.startTime} - {o.endTime}
                    </bdi>
                    {o.branchName ? `${isAr ? '، ' : ' · '}${o.branchName}` : ''}
                    {o.location ? `${isAr ? '، ' : ' · '}${o.location}` : ''}
                  </div>
                  {o.reason && <div className="text-[11px] text-(--text-muted)">{o.reason}</div>}
                </div>
                {badge && (
                  <span className="rounded-full bg-(--bg-surface-subtle) px-2.5 py-0.5 text-[11px] font-bold text-(--text-muted)">
                    {badge}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
