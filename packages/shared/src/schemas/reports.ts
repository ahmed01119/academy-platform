import { z } from 'zod';

/**
 * Academy reports per branch (owner decision 2026-11-28): groups, sessions and attendance for a day, a week or a month,
 * each compared with the period before it (growing or shrinking). Read with `reports.read` (owner, admin, platform
 * staff); a weekly summary is e-mailed to the academy's owners on Friday at 22:00 academy time.
 */
export const ReportPeriodSchema = z.enum(['day', 'week', 'month']);
export type ReportPeriod = z.infer<typeof ReportPeriodSchema>;

export const AcademyReportQuerySchema = z.object({
  period: ReportPeriodSchema.default('day'),
  /** Last day of the period (YYYY-MM-DD, academy time); today when omitted. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  branchId: z.string().uuid().optional(),
});
export type AcademyReportQuery = z.infer<typeof AcademyReportQuerySchema>;

export interface ReportMetrics {
  /** Players with an active enrollment at the end of the period. */
  activePlayers: number;
  /** Players whose enrollment started in the period. */
  newPlayers: number;
  /** Sessions planned by the timetables (cancelled ones excluded) plus extra sessions. */
  plannedSessions: number;
  cancelledSessions: number;
  /** Attendance sheets opened in the period. */
  sessionsHeld: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  unmarked: number;
  /** Present + late over marked players, 0–100; null when nobody was marked. */
  attendanceRate: number | null;
}

export interface GroupReportRow {
  groupId: string;
  groupName: string;
  activePlayers: number;
  plannedSessions: number;
  cancelledSessions: number;
  sessionsHeld: number;
  attendanceRate: number | null;
  previousAttendanceRate: number | null;
}

export interface BranchReport {
  branchId: string;
  branchName: string;
  activeGroups: number;
  current: ReportMetrics;
  previous: ReportMetrics;
  groups: GroupReportRow[];
}

export interface AcademyReport {
  period: ReportPeriod;
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  academy: { activeGroups: number; current: ReportMetrics; previous: ReportMetrics };
  branches: BranchReport[];
}
