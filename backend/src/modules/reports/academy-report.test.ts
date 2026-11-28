import { describe, expect, it } from 'vitest';
import { buildAcademyReport, reportRange, type ReportInput } from './academy-report';

const B1 = 'b1';
const B2 = 'b2';

// Thursday 2026-12-10. Weekly slot on Saturday (6) and Tuesday (2), 17:00–19:00.
function input(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    period: 'week',
    range: reportRange('week', '2026-12-10'),
    branches: [
      { id: B1, name: 'Main' },
      { id: B2, name: 'Tagamoa' },
    ],
    groups: [
      {
        id: 'g1',
        name: 'U12',
        branchId: B1,
        status: 'ACTIVE',
        createdOn: '2026-11-01',
        activeMemberCount: 10,
        slots: [
          {
            id: 's1',
            dayOfWeek: 6,
            startTime: '17:00',
            endTime: '19:00',
            location: null,
            status: 'ACTIVE',
            createdOn: '2026-11-01',
          },
          {
            id: 's2',
            dayOfWeek: 2,
            startTime: '17:00',
            endTime: '19:00',
            location: null,
            status: 'ACTIVE',
            createdOn: '2026-11-01',
          },
        ],
        changes: [
          // Tuesday 2026-12-08 cancelled.
          {
            id: 'c1',
            kind: 'CANCELLED',
            scheduleId: 's2',
            originalDate: '2026-12-08',
            sessionDate: null,
            startTime: null,
            endTime: null,
            location: null,
            reason: 'Rain',
          },
        ],
      },
    ],
    sessions: [
      {
        branchId: B1,
        groupId: 'g1',
        date: '2026-12-05',
        counts: { PRESENT: 7, LATE: 1, ABSENT: 2 },
      },
      // previous week
      { branchId: B1, groupId: 'g1', date: '2026-11-28', counts: { PRESENT: 5, ABSENT: 5 } },
      { branchId: B1, groupId: 'g1', date: '2026-12-01', counts: { PRESENT: 5, ABSENT: 5 } },
    ],
    enrollments: [
      { branchId: B1, playerId: 'p1', startDate: '2026-10-01', endDate: null, status: 'ACTIVE' },
      { branchId: B1, playerId: 'p2', startDate: '2026-12-06', endDate: null, status: 'ACTIVE' },
      {
        branchId: B2,
        playerId: 'p3',
        startDate: '2026-10-01',
        endDate: '2026-12-02',
        status: 'TRANSFERRED',
      },
      { branchId: B1, playerId: 'p3', startDate: '2026-12-02', endDate: null, status: 'ACTIVE' },
    ],
    ...overrides,
  };
}

describe('academy report (owner decision 2026-11-28)', () => {
  it('covers the period and the one before it', () => {
    expect(reportRange('day', '2026-12-10')).toEqual({
      from: '2026-12-10',
      to: '2026-12-10',
      previousFrom: '2026-12-09',
      previousTo: '2026-12-09',
    });
    expect(reportRange('week', '2026-12-10')).toMatchObject({
      from: '2026-12-04',
      previousFrom: '2026-11-27',
      previousTo: '2026-12-03',
    });
    expect(reportRange('month', '2026-12-10')).toMatchObject({
      from: '2026-11-11',
      previousTo: '2026-11-10',
    });
  });

  it('counts planned, cancelled and held sessions and the attendance rate, with the previous week', () => {
    const report = buildAcademyReport(input());
    const main = report.branches.find((b) => b.branchId === B1)!;
    // Week Dec 4–10: Saturday Dec 5 planned, Tuesday Dec 8 cancelled.
    expect(main.current).toMatchObject({
      plannedSessions: 1,
      cancelledSessions: 1,
      sessionsHeld: 1,
      present: 7,
      late: 1,
      absent: 2,
    });
    expect(main.current.attendanceRate).toBe(80);
    // Week Nov 27–Dec 3: Saturday Nov 28 and Tuesday Dec 1 planned, both held at 50%.
    expect(main.previous).toMatchObject({
      plannedSessions: 2,
      sessionsHeld: 2,
      attendanceRate: 50,
    });
    expect(main.groups[0]).toMatchObject({
      groupName: 'U12',
      attendanceRate: 80,
      previousAttendanceRate: 50,
      activePlayers: 10,
    });
  });

  it('tracks players per branch: active at the end, new in the period, transfers included', () => {
    const report = buildAcademyReport(input());
    const main = report.branches.find((b) => b.branchId === B1)!;
    const tagamoa = report.branches.find((b) => b.branchId === B2)!;
    expect(main.current).toMatchObject({ activePlayers: 3, newPlayers: 1 });
    expect(main.previous).toMatchObject({ activePlayers: 2, newPlayers: 1 });
    expect(tagamoa.current.activePlayers).toBe(0);
    expect(tagamoa.previous.activePlayers).toBe(0);
    expect(report.academy.current.activePlayers).toBe(3);
  });

  it('does not invent past sessions for a slot added later', () => {
    const later = input();
    later.groups[0]!.slots[0]!.createdOn = '2026-12-07';
    later.groups[0]!.slots[1]!.createdOn = '2026-12-07';
    const main = buildAcademyReport(later).branches.find((b) => b.branchId === B1)!;
    expect(main.previous.plannedSessions).toBe(0);
  });

  it('gives no rate when nobody was marked', () => {
    const report = buildAcademyReport(input({ sessions: [] }));
    expect(report.academy.current.attendanceRate).toBeNull();
  });
});
