import type {
  AcademyReport,
  BranchReport,
  GroupReportRow,
  ReportMetrics,
  ReportPeriod,
} from '@academy/shared';
import {
  addDays,
  buildGroupCalendar,
  type TimetableChange,
  type WeeklySlot,
} from '../groups/group-calendar';

/**
 * Pure computation of the academy report (owner decision 2026-11-28): per branch and per group, the current period and
 * the one before it. The service loads the rows; nothing here touches the database.
 */

export const PERIOD_DAYS: Record<ReportPeriod, number> = { day: 1, week: 7, month: 30 };

export interface ReportRange {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
}

export function reportRange(period: ReportPeriod, to: string): ReportRange {
  const days = PERIOD_DAYS[period];
  const from = addDays(to, -(days - 1));
  return { from, to, previousTo: addDays(from, -1), previousFrom: addDays(from, -days) };
}

export interface ReportInput {
  period: ReportPeriod;
  range: ReportRange;
  branches: Array<{ id: string; name: string }>;
  groups: Array<{
    id: string;
    name: string;
    branchId: string;
    status: string;
    /** YYYY-MM-DD: occurrences before the group or slot existed are not counted. */
    createdOn: string;
    slots: Array<WeeklySlot & { createdOn: string }>;
    changes: TimetableChange[];
    activeMemberCount: number;
  }>;
  /** Attendance sheets between previousFrom and to, with their record counts by status. */
  sessions: Array<{
    branchId: string;
    groupId: string | null;
    date: string;
    counts: Partial<Record<'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED' | 'UNMARKED', number>>;
  }>;
  /** Enrollments that started on or before `to`. */
  enrollments: Array<{
    branchId: string;
    playerId: string;
    startDate: string;
    endDate: string | null;
    status: string;
  }>;
}

function emptyMetrics(): ReportMetrics {
  return {
    activePlayers: 0,
    newPlayers: 0,
    plannedSessions: 0,
    cancelledSessions: 0,
    sessionsHeld: 0,
    present: 0,
    late: 0,
    absent: 0,
    excused: 0,
    unmarked: 0,
    attendanceRate: null,
  };
}

function finish(m: ReportMetrics): ReportMetrics {
  const marked = m.present + m.late + m.absent + m.excused;
  return {
    ...m,
    attendanceRate: marked > 0 ? Math.round(((m.present + m.late) / marked) * 1000) / 10 : null,
  };
}

const inRange = (date: string, from: string, to: string) => date >= from && date <= to;

/** Active on `day`: started by then, not ended before it, and not a cancelled or pending enrollment that never ran. */
function activeOn(e: ReportInput['enrollments'][number], day: string): boolean {
  if (e.startDate > day) return false;
  if (e.endDate && e.endDate <= day) return false;
  // Enrollments cancelled or transferred keep their end date; one without an end date counts only while ACTIVE.
  return e.endDate !== null || e.status === 'ACTIVE';
}

function timetableCounts(
  group: ReportInput['groups'][number],
  from: string,
  to: string,
): { planned: number; cancelled: number } {
  const start = group.createdOn > from ? group.createdOn : from;
  if (start > to) return { planned: 0, cancelled: 0 };
  const occurrences = buildGroupCalendar(group.slots, group.changes, start, to);
  let planned = 0;
  let cancelled = 0;
  for (const o of occurrences) {
    const slot = o.scheduleId ? group.slots.find((s) => s.id === o.scheduleId) : undefined;
    // A slot added later does not invent past sessions (extra sessions have their own date).
    if (slot && o.status === 'SCHEDULED' && o.date < slot.createdOn) continue;
    if (o.status === 'CANCELLED') cancelled++;
    else if (o.status !== 'MOVED') planned++;
  }
  return { planned, cancelled };
}

function addSession(m: ReportMetrics, s: ReportInput['sessions'][number]): void {
  m.sessionsHeld++;
  m.present += s.counts.PRESENT ?? 0;
  m.late += s.counts.LATE ?? 0;
  m.absent += s.counts.ABSENT ?? 0;
  m.excused += s.counts.EXCUSED ?? 0;
  m.unmarked += s.counts.UNMARKED ?? 0;
}

function metricsFor(
  input: ReportInput,
  from: string,
  to: string,
  branchId: string | null,
  groupId?: string,
): ReportMetrics {
  const m = emptyMetrics();
  const enrollments = input.enrollments.filter((e) => !branchId || e.branchId === branchId);
  if (!groupId) {
    const active = new Set(enrollments.filter((e) => activeOn(e, to)).map((e) => e.playerId));
    m.activePlayers = active.size;
    m.newPlayers = new Set(
      enrollments.filter((e) => inRange(e.startDate, from, to)).map((e) => e.playerId),
    ).size;
  }
  for (const g of input.groups) {
    if (branchId && g.branchId !== branchId) continue;
    if (groupId && g.id !== groupId) continue;
    const t = timetableCounts(g, from, to);
    m.plannedSessions += t.planned;
    m.cancelledSessions += t.cancelled;
  }
  for (const s of input.sessions) {
    if (!inRange(s.date, from, to)) continue;
    if (branchId && s.branchId !== branchId) continue;
    if (groupId && s.groupId !== groupId) continue;
    addSession(m, s);
  }
  return finish(m);
}

export function buildAcademyReport(input: ReportInput): AcademyReport {
  const { range } = input;
  const activeGroups = input.groups.filter((g) => g.status === 'ACTIVE');

  const branches: BranchReport[] = input.branches.map((b) => {
    const groups: GroupReportRow[] = activeGroups
      .filter((g) => g.branchId === b.id)
      .map((g) => {
        const cur = metricsFor(input, range.from, range.to, b.id, g.id);
        const prev = metricsFor(input, range.previousFrom, range.previousTo, b.id, g.id);
        return {
          groupId: g.id,
          groupName: g.name,
          activePlayers: g.activeMemberCount,
          plannedSessions: cur.plannedSessions,
          cancelledSessions: cur.cancelledSessions,
          sessionsHeld: cur.sessionsHeld,
          attendanceRate: cur.attendanceRate,
          previousAttendanceRate: prev.attendanceRate,
        };
      })
      .sort((a, b2) => a.groupName.localeCompare(b2.groupName));
    return {
      branchId: b.id,
      branchName: b.name,
      activeGroups: groups.length,
      current: metricsFor(input, range.from, range.to, b.id),
      previous: metricsFor(input, range.previousFrom, range.previousTo, b.id),
      groups,
    };
  });

  return {
    period: input.period,
    ...range,
    academy: {
      activeGroups: activeGroups.length,
      current: metricsFor(input, range.from, range.to, null),
      previous: metricsFor(input, range.previousFrom, range.previousTo, null),
    },
    branches,
  };
}
