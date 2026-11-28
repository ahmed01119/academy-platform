import { describe, expect, it } from 'vitest';
import { windowNotice, windowStateAt } from './attendance-window';

const times = {
  attendanceOpensAt: '2026-12-10T14:45:00.000Z',
  attendanceClosesAt: '2026-12-10T17:00:00.000Z',
  status: 'SCHEDULED',
};

describe('attendance window on screen (owner decision 2026-11-28)', () => {
  it('follows the clock: upcoming, open from 15 minutes before, ended at the end', () => {
    expect(windowStateAt(times, Date.parse('2026-12-10T14:44:00Z'))).toBe('UPCOMING');
    expect(windowStateAt(times, Date.parse('2026-12-10T14:45:00Z'))).toBe('OPEN');
    expect(windowStateAt(times, Date.parse('2026-12-10T16:59:00Z'))).toBe('OPEN');
    expect(windowStateAt(times, Date.parse('2026-12-10T17:00:00Z'))).toBe('ENDED');
  });

  it('treats a closed session as ended whatever the time', () => {
    expect(windowStateAt({ ...times, status: 'CLOSED' }, Date.parse('2026-12-10T15:00:00Z'))).toBe(
      'ENDED',
    );
  });

  it('explains why the controls are locked', () => {
    expect(windowNotice('OPEN', times, 'ar')).toBeNull();
    expect(windowNotice('UPCOMING', times, 'ar')).toContain('التحضير يفتح');
    expect(windowNotice('ENDED', times, 'en')).toContain('attendance is closed');
  });
});
