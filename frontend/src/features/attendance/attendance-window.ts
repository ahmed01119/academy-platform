import { useEffect, useState } from 'react';
import { ErrorCode } from '@academy/shared';
import { ApiError } from '@/lib/http/api-error';

/**
 * The attendance window (owner decision 2026-11-28): attendance opens 15 minutes before a session starts and closes for
 * good when it ends. The API enforces it; the screens follow the same clock so buttons appear and disappear on time.
 */
export type AttendanceWindowState = 'UPCOMING' | 'OPEN' | 'ENDED';

interface WindowTimes {
  attendanceOpensAt?: string;
  attendanceClosesAt?: string;
  attendanceWindow?: AttendanceWindowState;
  status?: string;
}

export function windowStateAt(times: WindowTimes, now: number): AttendanceWindowState {
  if (times.status === 'CLOSED') return 'ENDED';
  if (!times.attendanceOpensAt || !times.attendanceClosesAt) {
    return times.attendanceWindow ?? 'OPEN';
  }
  if (now < Date.parse(times.attendanceOpensAt)) return 'UPCOMING';
  if (now >= Date.parse(times.attendanceClosesAt)) return 'ENDED';
  return 'OPEN';
}

/** The current time, ticking every `everyMs` (default 15 s) so window states change on their own. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}

export function useAttendanceWindow(times: WindowTimes | null | undefined): AttendanceWindowState {
  const now = useNow();
  return times ? windowStateAt(times, now) : 'ENDED';
}

/** HH:MM of an instant, in the viewer's clock. */
export function clockTime(iso: string | undefined, locale: string): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** The line shown instead of the attendance controls when the window is not open. */
export function windowNotice(
  state: AttendanceWindowState,
  times: WindowTimes,
  locale: string,
): string | null {
  const isAr = locale === 'ar';
  if (state === 'UPCOMING') {
    const at = clockTime(times.attendanceOpensAt, locale);
    return isAr
      ? `التحضير يفتح الساعة ${at} (قبل الحصة بربع ساعة).`
      : `Attendance opens at ${at} (15 minutes before the session).`;
  }
  if (state === 'ENDED') {
    return isAr
      ? 'الحصة خلصت والتحضير اتقفل. أي تعديل يبقى تصحيح من الإداري أو المالك.'
      : 'The session ended and attendance is closed. Changes are corrections by an admin or the owner.';
  }
  return null;
}

/** Message for the window errors of the API, or null for other errors. */
export function attendanceWindowErrorMessage(err: unknown, locale: string): string | null {
  if (!(err instanceof ApiError)) return null;
  const isAr = locale === 'ar';
  if (err.code === ErrorCode.ATTENDANCE_NOT_OPEN_YET) {
    return isAr
      ? 'التحضير لسه مافتحش: بيفتح قبل الحصة بربع ساعة.'
      : 'Attendance is not open yet: it opens 15 minutes before the session.';
  }
  if (err.code === ErrorCode.ATTENDANCE_CLOSED) {
    return isAr ? 'الحصة خلصت والتحضير اتقفل.' : 'The session ended and attendance is closed.';
  }
  return null;
}
