'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Zap } from 'lucide-react';
import type { TodaySession } from '@academy/shared';
import { apiClient } from '@/api/client';
import { CardGridSkeleton } from '@/components/ui/skeleton';
import { TodaySessionsList } from './TodaySessionsList';

interface TodayAttendanceSectionProps {
  locale: string;
}

/**
 * "Quick attendance" from the side menu (owner request 2026-12-07): today's sessions on the sessions page, in order of
 * their time; the take-attendance button shows only while a session's attendance window is open (15 minutes before the
 * start until the end), so only the session that is about to start or running can be taken.
 */
export function TodayAttendanceSection({ locale }: TodayAttendanceSectionProps) {
  const isAr = locale === 'ar';
  const [items, setItems] = useState<TodaySession[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiClient.attendance.today();
      setItems(res.items);
      setFailed(false);
    } catch {
      setFailed(true);
      setItems((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="today-attendance-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="today-attendance-title"
          className="flex items-center gap-2 text-base font-bold text-(--text-main)"
        >
          <Zap className="h-5 w-5 text-emerald-500" />
          {isAr ? 'حصص النهارده' : "Today's sessions"}
        </h2>
        <Link
          href="/sessions"
          className="text-xs font-semibold text-(--accent-primary) hover:underline"
        >
          {isAr ? 'كل الحصص' : 'All sessions'}
        </Link>
      </div>
      {failed && (
        <p role="alert" className="text-xs text-rose-500">
          {isAr ? 'تعذر تحميل حصص النهارده.' : "Could not load today's sessions."}
        </p>
      )}
      {items === null ? (
        <CardGridSkeleton count={2} cols={2} />
      ) : (
        <TodaySessionsList items={items} locale={locale} onChanged={() => void load()} />
      )}
    </section>
  );
}
