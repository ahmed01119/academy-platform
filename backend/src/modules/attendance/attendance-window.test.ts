import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import {
  assertAttendanceWindowOpen,
  assertOfflineSyncAccepted,
  closedByStaff,
  attendanceWindow,
  attendanceWindowState,
  todayIn,
  zonedInstant,
} from './attendance-window';

describe('attendance window (owner decision 2026-11-28)', () => {
  it('reads wall-clock times in the academy time zone, daylight saving included', () => {
    // Cairo is UTC+3 in summer time (October 22, 2026) and UTC+2 in winter (December).
    expect(zonedInstant('2026-10-22', '10:00', 'Africa/Cairo').toISOString()).toBe(
      '2026-10-22T07:00:00.000Z',
    );
    expect(zonedInstant('2026-12-10', '10:00', 'Africa/Cairo').toISOString()).toBe(
      '2026-12-10T08:00:00.000Z',
    );
    expect(zonedInstant('2026-12-10', '10:00', 'Asia/Riyadh').toISOString()).toBe(
      '2026-12-10T07:00:00.000Z',
    );
  });

  it('opens 15 minutes before the start and closes at the end', () => {
    const window = attendanceWindow(
      new Date('2026-12-10T00:00:00Z'),
      '17:00',
      '19:00',
      'Africa/Cairo',
    );
    expect(window.opensAt.toISOString()).toBe('2026-12-10T14:45:00.000Z');
    expect(window.closesAt.toISOString()).toBe('2026-12-10T17:00:00.000Z');

    expect(attendanceWindowState(window, new Date('2026-12-10T14:44:59Z'))).toBe('UPCOMING');
    expect(attendanceWindowState(window, new Date('2026-12-10T14:45:00Z'))).toBe('OPEN');
    expect(attendanceWindowState(window, new Date('2026-12-10T16:59:59Z'))).toBe('OPEN');
    expect(attendanceWindowState(window, new Date('2026-12-10T17:00:00Z'))).toBe('ENDED');
  });

  it('lets a session that runs past midnight end the next day', () => {
    const window = attendanceWindow('2026-12-10', '23:00', '00:30', 'Africa/Cairo');
    expect(window.closesAt.toISOString()).toBe('2026-12-10T22:30:00.000Z');
  });

  it('falls back to Cairo for an unknown time zone', () => {
    const window = attendanceWindow('2026-12-10', '17:00', '19:00', 'Not/AZone');
    expect(window.opensAt.toISOString()).toBe('2026-12-10T14:45:00.000Z');
  });

  it('refuses with a code the web app can explain', () => {
    const window = attendanceWindow('2026-12-10', '17:00', '19:00', 'Africa/Cairo');
    const codeOf = (now: string) => {
      try {
        assertAttendanceWindowOpen(window, new Date(now));
        return 'OPEN';
      } catch (err) {
        expect(err).toBeInstanceOf(BadRequestException);
        return ((err as BadRequestException).getResponse() as { code: string }).code;
      }
    };
    expect(codeOf('2026-12-10T14:00:00Z')).toBe('ATTENDANCE_NOT_OPEN_YET');
    expect(codeOf('2026-12-10T15:00:00Z')).toBe('OPEN');
    expect(codeOf('2026-12-10T17:00:00Z')).toBe('ATTENDANCE_CLOSED');
  });

  it("knows today's date in the academy time zone", () => {
    // 23:30 UTC on December 9 is already December 10 in Cairo.
    expect(todayIn('Africa/Cairo', new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
  });

  describe('offline attendance (owner decision 2026-11-29)', () => {
    const window = attendanceWindow('2026-12-10', '17:00', '19:00', 'Africa/Cairo');
    const codeOf = (observed: string | null, now: string) => {
      try {
        assertOfflineSyncAccepted(window, observed ? new Date(observed) : null, new Date(now));
        return 'ACCEPTED';
      } catch (err) {
        return ((err as BadRequestException).getResponse() as { code: string }).code;
      }
    };

    it('accepts what was taken during the session up to 6 hours after its end', () => {
      expect(codeOf('2026-12-10T15:10:00Z', '2026-12-10T15:20:00Z')).toBe('ACCEPTED');
      expect(codeOf('2026-12-10T15:10:00Z', '2026-12-10T22:59:00Z')).toBe('ACCEPTED');
    });

    it('refuses after the 6 hours, and anything not taken during the session', () => {
      expect(codeOf('2026-12-10T15:10:00Z', '2026-12-10T23:00:00Z')).toBe('ATTENDANCE_CLOSED');
      expect(codeOf('2026-12-10T17:30:00Z', '2026-12-10T18:00:00Z')).toBe('ATTENDANCE_CLOSED');
      expect(codeOf('2026-12-10T14:00:00Z', '2026-12-10T18:00:00Z')).toBe('ATTENDANCE_CLOSED');
      expect(codeOf(null, '2026-12-10T14:00:00Z')).toBe('ATTENDANCE_NOT_OPEN_YET');
    });

    it('tells a session closed by staff from one that closed by itself', () => {
      expect(closedByStaff({ status: 'CLOSED', closedByUserId: 'u1' })).toBe(true);
      expect(closedByStaff({ status: 'CLOSED', closedByUserId: null })).toBe(false);
      expect(closedByStaff({ status: 'SCHEDULED', closedByUserId: null })).toBe(false);
    });
  });
});
