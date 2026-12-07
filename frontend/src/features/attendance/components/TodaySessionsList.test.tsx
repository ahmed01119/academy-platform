import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TodaySession } from '@academy/shared';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: { error: vi.fn() } }) }));
vi.mock('@/api/client', () => ({ apiClient: { attendance: {} } }));

import { TodaySessionsList } from './TodaySessionsList';

const session = (groupName: string, startTime: string, endTime: string): TodaySession => ({
  key: `${groupName}|${startTime}`,
  sessionId: null,
  source: 'TIMETABLE',
  groupId: '00000000-0000-4000-8000-000000000001',
  groupName,
  branchId: '00000000-0000-4000-8000-000000000002',
  branchName: 'Main',
  date: '2026-12-10',
  startTime,
  endTime,
  location: null,
  timetableStatus: 'SCHEDULED',
  // Cairo is UTC+2 in December: the window opens 15 minutes before the start and closes at the end.
  attendanceOpensAt: new Date(
    Date.parse(`2026-12-10T${startTime}:00+02:00`) - 15 * 60_000,
  ).toISOString(),
  attendanceClosesAt: new Date(`2026-12-10T${endTime}:00+02:00`).toISOString(),
  attendanceWindow: 'UPCOMING',
  totalExpected: 5,
  totalMarked: 0,
});

/** Owner request 2026-12-07: quick attendance lists today's sessions by time; only the near one can be taken. */
describe('TodaySessionsList', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T17:50:00+02:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const items = [
    session('Evening', '20:00', '21:30'),
    session('Now', '18:00', '19:30'),
    session('Morning', '09:00', '10:30'),
  ];

  it('lists the sessions in order of their time', () => {
    const html = renderToStaticMarkup(<TodaySessionsList items={items} locale="en" />);
    const order = ['Morning', 'Now', 'Evening'].map((name) => html.indexOf(`>${name}<`));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('offers quick attendance only for the session whose window is open', () => {
    const html = renderToStaticMarkup(<TodaySessionsList items={items} locale="en" />);
    expect(html.match(/Quick attendance/g)).toHaveLength(1);
    expect(html).toContain('Attendance closed'); // the morning session
    expect(html).toContain('Opens at'); // the evening session
  });
});
