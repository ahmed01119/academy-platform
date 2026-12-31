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

/** Absences in a row (excused ones aside) after which a player is likely to leave (2026-12-31). */
export const AT_RISK_ABSENCES = 3;
/** Days his oldest unpaid subscription has been due after which he counts as having stopped paying (2026-12-31). */
export const AT_RISK_UNPAID_DAYS = 15;

export const AtRiskPlayersQuerySchema = z.object({ branchId: z.string().uuid().optional() });
export type AtRiskPlayersQuery = z.infer<typeof AtRiskPlayersQuerySchema>;

/** An active player who keeps missing training or stopped paying, so the academy calls before he leaves. */
export interface AtRiskPlayer {
  playerId: string;
  name: string;
  branches: string[];
  /** Whom to call: his guardian, else the emergency contact. */
  contactName: string | null;
  contactPhone: string | null;
  /** Absences since he last trained; 0 when that is not why he is listed. */
  absencesInRow: number;
  /** The last day he trained (YYYY-MM-DD) in the past months looked at; null when he did not. */
  lastTrainedOn: string | null;
  /** What he owes and since when; null when that is not why he is listed, or the viewer does not see money. */
  unpaid: { amount: number; since: string; days: number } | null;
}

export interface AtRiskPlayersResponse {
  players: AtRiskPlayer[];
}

const AT_RISK_TITLE = 'Players who may leave';
/** The rest are a number: a notification is read at a glance. */
const AT_RISK_NAMES_SHOWN = 3;

/** The owner's weekly reminder of who to call (owner request 2026-12-31). `names`: at least one, most at risk first. */
export function atRiskNotification(names: string[]): { title: string; body: string } {
  const shown = names.slice(0, AT_RISK_NAMES_SHOWN).join(', ');
  const rest = names.length - AT_RISK_NAMES_SHOWN;
  return {
    title: AT_RISK_TITLE,
    body: `${names.length} may leave the academy: ${shown}${rest > 0 ? ` and ${rest} more` : ''}. Call them this week.`,
  };
}

export const AT_RISK_TITLES_AR: Record<string, string> = { [AT_RISK_TITLE]: 'مين هيسيبنا؟' };

const playersAr = (n: number) =>
  n === 1
    ? 'لاعب واحد ممكن يسيب'
    : n === 2
      ? 'لاعبين ممكن يسيبوا'
      : n <= 10
        ? `${n} لاعيبة ممكن يسيبوا`
        : `${n} لاعب ممكن يسيبوا`;

export const AT_RISK_BODIES_AR: Array<[RegExp, (m: string[]) => string]> = [
  [
    /^(\d+) may leave the academy: (.+?)(?: and (\d+) more)?\. Call them this week\.$/s,
    (m) =>
      `${playersAr(Number(m[1]))} الأكاديمية: ${m[2]!.replaceAll(', ', '، ')}${m[3] ? ` و${m[3]} كمان` : ''}. ${m[1] === '1' ? 'كلّم أهله' : 'كلّم أهاليهم'} الأسبوع ده.`,
  ],
];
