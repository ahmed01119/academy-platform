import { BadRequestException } from '@nestjs/common';
import { ErrorCode } from '@academy/shared';

/**
 * When attendance can be taken (owner decision 2026-11-28): from 15 minutes before a session starts until it ends.
 * After the end the session closes by itself and is never reopened; staff with attendance.correct fix records through
 * corrections. Times are the academy's wall-clock times (`tenants.timezone`).
 */
export const ATTENDANCE_OPENS_MINUTES_BEFORE = 15;

export type AttendanceWindowState = 'UPCOMING' | 'OPEN' | 'ENDED';

export interface AttendanceWindow {
  opensAt: Date;
  closesAt: Date;
}

/**
 * Building an `Intl.DateTimeFormat` costs far more than using one, and a list of sessions needs several per row, so
 * each time zone's formatters are built once. Zones come from the academies' settings; the size is capped anyway.
 */
interface ZoneFormats {
  /** The zone itself, or the default when it is not a known one. */
  zone: string;
  wallClock: Intl.DateTimeFormat;
  date: Intl.DateTimeFormat;
}
const DEFAULT_ZONE = 'Africa/Cairo';
const MAX_CACHED_ZONES = 600;
const zoneFormats = new Map<string, ZoneFormats>();

function buildZoneFormats(zone: string): ZoneFormats {
  return {
    zone,
    wallClock: new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
    date: new Intl.DateTimeFormat('en-CA', { timeZone: zone }),
  };
}

function formatsOf(timeZone: string | null | undefined): ZoneFormats {
  const key = timeZone || DEFAULT_ZONE;
  const known = zoneFormats.get(key);
  if (known) return known;
  let formats: ZoneFormats;
  try {
    formats = buildZoneFormats(key);
  } catch {
    formats = buildZoneFormats(DEFAULT_ZONE);
  }
  if (zoneFormats.size >= MAX_CACHED_ZONES) zoneFormats.clear();
  zoneFormats.set(key, formats);
  return formats;
}

/** Offset (ms) of `timeZone` from UTC at the instant `utcMs`. */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = formatsOf(timeZone).wallClock.formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** The instant of wall-clock `date` (YYYY-MM-DD) + `time` (HH:MM) in `timeZone`. */
export function zonedInstant(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const wallAsUtc = Date.UTC(y, m - 1, d, hh || 0, mm || 0);
  let instant = wallAsUtc - zoneOffsetMs(wallAsUtc, timeZone);
  // A second pass settles the offset on days when the clock changes.
  instant = wallAsUtc - zoneOffsetMs(instant, timeZone);
  return new Date(instant);
}

function safeZone(timeZone: string | null | undefined): string {
  return formatsOf(timeZone).zone;
}

/** A session's attendance window. `sessionDate` is a calendar date (UTC midnight) or YYYY-MM-DD. */
export function attendanceWindow(
  sessionDate: Date | string,
  startTime: string,
  endTime: string,
  timeZone: string | null | undefined,
): AttendanceWindow {
  const zone = safeZone(timeZone);
  const date =
    typeof sessionDate === 'string' ? sessionDate : sessionDate.toISOString().slice(0, 10);
  const start = zonedInstant(date, startTime, zone);
  let closesAt = zonedInstant(date, endTime, zone);
  // A session that runs past midnight ends the next day.
  if (closesAt.getTime() <= start.getTime()) {
    closesAt = new Date(closesAt.getTime() + 24 * 60 * 60 * 1000);
  }
  return {
    opensAt: new Date(start.getTime() - ATTENDANCE_OPENS_MINUTES_BEFORE * 60 * 1000),
    closesAt,
  };
}

export function attendanceWindowState(
  window: AttendanceWindow,
  now: Date = new Date(),
): AttendanceWindowState {
  if (now.getTime() < window.opensAt.getTime()) return 'UPCOMING';
  if (now.getTime() >= window.closesAt.getTime()) return 'ENDED';
  return 'OPEN';
}

/** Throws when attendance cannot be taken now: before the window opens, or for good after the session ended. */
export function assertAttendanceWindowOpen(window: AttendanceWindow, now: Date = new Date()): void {
  const state = attendanceWindowState(window, now);
  if (state === 'UPCOMING') {
    throw new BadRequestException({
      code: ErrorCode.ATTENDANCE_NOT_OPEN_YET,
      message: `Attendance opens ${ATTENDANCE_OPENS_MINUTES_BEFORE} minutes before the session starts.`,
      details: { opensAt: window.opensAt.toISOString() },
    });
  }
  if (state === 'ENDED') {
    throw new BadRequestException({
      code: ErrorCode.ATTENDANCE_CLOSED,
      message: 'The session has ended, so attendance is closed. Use a correction instead.',
    });
  }
}

/**
 * Attendance taken offline during a session may reach the API up to this long after the session ended (owner
 * decision 2026-11-29), even though the session closed by itself meanwhile.
 */
export const OFFLINE_SYNC_GRACE_HOURS = 6;

/** True when a device's observation time falls inside the window and is not in the future (2 minutes of clock skew). */
export function observedInWindow(
  window: AttendanceWindow,
  observedAt: Date,
  now: Date = new Date(),
): boolean {
  const t = observedAt.getTime();
  return (
    Number.isFinite(t) &&
    t >= window.opensAt.getTime() &&
    t < window.closesAt.getTime() &&
    t <= now.getTime() + 2 * 60 * 1000
  );
}

/**
 * Offline attendance is accepted while the window is open and for OFFLINE_SYNC_GRACE_HOURS after it, but only for
 * what was observed during the session. Throws otherwise.
 */
export function assertOfflineSyncAccepted(
  window: AttendanceWindow,
  observedAt: Date | null,
  now: Date = new Date(),
): void {
  const state = attendanceWindowState(window, now);
  if (state === 'UPCOMING') assertAttendanceWindowOpen(window, now);
  const graceEnds = window.closesAt.getTime() + OFFLINE_SYNC_GRACE_HOURS * 60 * 60 * 1000;
  if (now.getTime() >= graceEnds) {
    throw new BadRequestException({
      code: ErrorCode.ATTENDANCE_CLOSED,
      message: `Offline attendance must reach the platform within ${OFFLINE_SYNC_GRACE_HOURS} hours of the session's end.`,
    });
  }
  if (observedAt && !observedInWindow(window, observedAt, now)) {
    throw new BadRequestException({
      code: ErrorCode.ATTENDANCE_CLOSED,
      message: 'This attendance was not taken during the session.',
    });
  }
}

/**
 * The moment a quick attendance finished without a connection counts from (2026-12-31). It is accepted all through the
 * academy's day it was taken on, as quick attendance is, and for OFFLINE_SYNC_GRACE_HOURS when that runs past
 * midnight. A device whose clock is ahead counts from now.
 */
export function offlineFinishTime(
  takenAt: string,
  timeZone: string | null | undefined,
  now: Date = new Date(),
): Date {
  const taken = new Date(takenAt);
  if (taken.getTime() >= now.getTime()) return now;
  const withinHours = now.getTime() - taken.getTime() <= OFFLINE_SYNC_GRACE_HOURS * 60 * 60 * 1000;
  if (!withinHours && todayIn(timeZone, taken) !== todayIn(timeZone, now)) {
    throw new BadRequestException({
      code: ErrorCode.OFFLINE_ATTENDANCE_TOO_LATE,
      message: `Attendance finished offline must reach the platform the same day or within ${OFFLINE_SYNC_GRACE_HOURS} hours.`,
    });
  }
  return taken;
}

/** A session closed by a person (not by its end) takes no more attendance, offline included. */
export function closedByStaff(session: {
  status: string;
  closedByUserId?: string | null;
}): boolean {
  return session.status === 'CLOSED' && Boolean(session.closedByUserId);
}

/**
 * Closes the academy's sessions whose end has passed (they close by themselves, owner decision 2026-11-28). Runs in
 * the caller's tenant transaction before sessions are read, so every screen shows the real state. Returns how many
 * sessions it closed.
 */
export async function closeEndedSessions(
  tx: { $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number> },
  tenantId: string,
  timeZone: string | null | undefined,
): Promise<number> {
  const zone = safeZone(timeZone);
  return tx.$executeRaw`
    UPDATE attendance_sessions
       SET status = 'CLOSED',
           closed_at = now(),
           qr_code_secret = NULL,
           qr_code_expires_at = NULL,
           updated_at = now()
     WHERE tenant_id = ${tenantId}::uuid
       AND status <> 'CLOSED'
       AND ((session_date + end_time::time
             + CASE WHEN end_time::time <= start_time::time THEN interval '1 day' ELSE interval '0' END)
            AT TIME ZONE ${zone}) <= now()`;
}

/** Today's date (YYYY-MM-DD) in the academy's time zone. */
export function todayIn(timeZone: string | null | undefined, now: Date = new Date()): string {
  return formatsOf(timeZone).date.format(now);
}
