import { z } from 'zod';
import { TenantRoleSchema } from '../constants/roles-permissions';
import { SportCodeSchema } from '../constants/sports';
import { SubscriptionPlanChoiceSchema } from './player-subscriptions';

export const AttendanceStatus = {
  UNMARKED: 'UNMARKED',
  PRESENT: 'PRESENT',
  LATE: 'LATE',
  ABSENT: 'ABSENT',
  EXCUSED: 'EXCUSED',
} as const;

export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];
export const AttendanceStatusSchema = z.enum(['UNMARKED', 'PRESENT', 'LATE', 'ABSENT', 'EXCUSED']);

export const SessionStatus = {
  SCHEDULED: 'SCHEDULED',
  IN_PROGRESS: 'IN_PROGRESS',
  CLOSED: 'CLOSED',
} as const;

export type SessionStatus = (typeof SessionStatus)[keyof typeof SessionStatus];
export const SessionStatusSchema = z.enum(['SCHEDULED', 'IN_PROGRESS', 'CLOSED']);

export const AttendanceEventSource = {
  MANUAL: 'MANUAL',
  QR_CHECKIN: 'QR_CHECKIN',
  BULK_MARK: 'BULK_MARK',
  SYSTEM: 'SYSTEM',
} as const;

export type AttendanceEventSource =
  (typeof AttendanceEventSource)[keyof typeof AttendanceEventSource];
export const AttendanceEventSourceSchema = z.enum(['MANUAL', 'QR_CHECKIN', 'BULK_MARK', 'SYSTEM']);

export const AttendanceMutationSchema = z.object({
  sessionId: z.string().uuid(),
  playerId: z.string().uuid(),
  status: AttendanceStatusSchema.exclude(['UNMARKED']),
  idempotencyKey: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative().optional(),
  reason: z.string().trim().min(3).max(500).optional(),
  /** Set when the mark was saved offline: when it was taken on the device (owner decision 2026-11-29). */
  deviceObservedTime: z.string().datetime().optional(),
});

export type AttendanceMutation = z.infer<typeof AttendanceMutationSchema>;

export const AttendanceRosterItemSchema = z.object({
  recordId: z.string().uuid(),
  playerId: z.string().uuid(),
  playerName: z.string(),
  photoUrl: z.string().nullable().optional(),
  jerseyNumber: z.number().int().optional(),
  status: AttendanceStatusSchema.default('UNMARKED'),
  checkInTime: z.string().nullable().optional(),
  remarks: z.string().max(250).nullable().optional(),
  version: z.number().int().default(1),
  subscriptionStatus: z
    .enum(['ACTIVE', 'PARTIAL', 'OVERDUE', 'EXEMPT', 'PAUSED', 'EXPIRED'])
    .optional(),
  outstandingBalance: z.number().optional(),
  amountDue: z.number().optional(),
  nextPaymentDate: z.string().nullable().optional(),
  lastPaymentDate: z.string().nullable().optional(),
  subscriptionId: z.string().uuid().nullable().optional(),
});

export type AttendanceRosterItem = z.infer<typeof AttendanceRosterItemSchema>;

/**
 * Response of POST /attendance/records (I1: single contract for API and web). Replayed verbatim when an idempotency
 * key repeats.
 */
export interface RecordAttendanceResult {
  record: {
    recordId: string;
    playerId: string;
    playerName: string;
    photoUrl: string | null;
    status: AttendanceStatus;
    checkInTime: string | null;
    remarks: string | null;
    version: number;
  };
  previousStatus: AttendanceStatus;
}

/** Response of POST /attendance/records/bulk: the number of records written and the written records. */
export interface BulkRecordAttendanceResult {
  count: number;
  records: Array<{ id: string; playerId: string; status: AttendanceStatus; version: number }>;
}

export const BulkMarkAttendanceRequestSchema = z.object({
  sessionId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  records: z.array(
    z.object({
      playerId: z.string().uuid(),
      status: AttendanceStatusSchema.exclude(['UNMARKED']),
      remarks: z.string().max(250).optional(),
      expectedVersion: z.number().int().nonnegative().optional(),
    }),
  ),
});

export type BulkMarkAttendanceRequest = z.infer<typeof BulkMarkAttendanceRequestSchema>;

export const BulkAttendanceSubmissionSchema = BulkMarkAttendanceRequestSchema;
export type BulkAttendanceSubmission = BulkMarkAttendanceRequest;

/** Why an attendance was changed: optional (owner decision 2026-12-29). Blank means none. */
const OptionalReasonSchema = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((v) => v || undefined);

export const AttendanceCorrectionSchema = z.object({
  recordId: z.string().uuid(),
  newStatus: AttendanceStatusSchema.exclude(['UNMARKED']),
  reason: OptionalReasonSchema,
  expectedVersion: z.number().int().nonnegative(),
});

export type AttendanceCorrection = z.input<typeof AttendanceCorrectionSchema>;

export const CreateAttendanceSessionSchema = z.object({
  branchId: z.string().uuid(),
  groupId: z.string().uuid().optional().nullable(),
  sport: SportCodeSchema.default('FOOTBALL'),
  groupName: z.string().min(2).max(100),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD format'),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM format'),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM format'),
  coachUserId: z.string().uuid().optional().nullable(),
});

export type CreateAttendanceSession = z.infer<typeof CreateAttendanceSessionSchema>;
export type CreateSessionRequest = CreateAttendanceSession;

export const SessionQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  groupId: z.string().uuid().optional(),
  coachUserId: z.string().uuid().optional(),
  status: SessionStatusSchema.optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type SessionQuery = z.infer<typeof SessionQuerySchema>;

/** One group of a training sheet, with its own numbers (owner decision 2026-12-29). */
export const SessionSectionSchema = z.object({
  sessionId: z.string().uuid(),
  groupId: z.string().uuid().nullable(),
  groupName: z.string(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  status: SessionStatusSchema,
  totalExpected: z.number(),
  totalPresent: z.number(),
  totalLate: z.number(),
  totalAbsent: z.number(),
  totalExcused: z.number(),
  totalUnmarked: z.number(),
});
export type SessionSection = z.infer<typeof SessionSectionSchema>;

export const SessionSummarySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  groupId: z.string().uuid().nullable().optional(),
  groupName: z.string(),
  coachUserId: z.string().uuid().nullable().optional(),
  coachName: z.string().nullable().optional(),
  sport: SportCodeSchema,
  sessionDate: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  status: SessionStatusSchema,
  totalExpected: z.number(),
  totalPresent: z.number(),
  totalLate: z.number(),
  totalAbsent: z.number(),
  totalExcused: z.number(),
  totalUnmarked: z.number(),
  hasActiveQr: z.boolean(),
  closedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  /** Attendance window (owner decision 2026-11-28): 15 minutes before the start until the end. */
  attendanceOpensAt: z.string().optional(),
  attendanceClosesAt: z.string().optional(),
  attendanceWindow: z.enum(['UPCOMING', 'OPEN', 'ENDED']).optional(),
  /** The sheet the session belongs to: groups finished together in quick attendance share one (2026-12-29). */
  sheetId: z.string().uuid().optional(),
  /**
   * GET /attendance/sessions only: the groups inside this session. With more than one, the totals above cover them all
   * and `id`, `branchId` and `groupId` are the first group's; open it with GET /attendance/sheets/:sheetId.
   */
  sections: z.array(SessionSectionSchema).optional(),
});

export type SessionSummary = z.infer<typeof SessionSummarySchema>;

/** One session with its players split into sections by group (GET /attendance/sheets/:sheetId, 2026-12-29). */
export const AttendanceSheetSchema = z.object({
  sheetId: z.string().uuid(),
  sessionDate: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  sections: z.array(
    SessionSectionSchema.extend({
      players: z.array(
        z.object({
          playerId: z.string().uuid(),
          name: z.string(),
          photoUrl: z.string().nullable(),
          status: AttendanceStatusSchema,
          checkInTime: z.string().nullable(),
          /** What he paid in this session; only for a viewer who records quick payments (owner, admin). */
          paid: z.number().optional(),
        }),
      ),
    }),
  ),
  /** What was collected in the session, for the same viewers only (2026-12-30). */
  collected: z.object({ cash: z.number(), electronic: z.number() }).optional(),
});
export type AttendanceSheet = z.infer<typeof AttendanceSheetSchema>;

/** A session of today, from a group's weekly timetable or created by hand (GET /attendance/today). */
export const TodaySessionSchema = z.object({
  /** Stable key: the attendance session id when it exists, else `groupId|date|startTime`. */
  key: z.string(),
  sessionId: z.string().uuid().nullable(),
  source: z.enum(['TIMETABLE', 'MANUAL']),
  groupId: z.string().uuid().nullable(),
  groupName: z.string(),
  branchId: z.string().uuid(),
  branchName: z.string(),
  date: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  location: z.string().nullable(),
  /** EXTRA / RESCHEDULED when the timetable changed this occurrence. */
  timetableStatus: z.enum(['SCHEDULED', 'RESCHEDULED', 'EXTRA']).nullable(),
  attendanceOpensAt: z.string(),
  attendanceClosesAt: z.string(),
  attendanceWindow: z.enum(['UPCOMING', 'OPEN', 'ENDED']),
  totalExpected: z.number(),
  totalMarked: z.number(),
});

export type TodaySession = z.infer<typeof TodaySessionSchema>;

/** Opens (or reuses) the attendance session of a timetable occurrence while its window is open. */
export const StartTimetableSessionRequestSchema = z.object({
  groupId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

export type StartTimetableSessionRequest = z.infer<typeof StartTimetableSessionRequestSchema>;

/*
 * Academy-wide quick attendance (owner decisions 2026-12-28): one list of every player of every branch, for everyone
 * who takes attendance, marked in one go; on finish the marks become one session for the academy with a section per
 * group (owner decision 2026-12-29), and a group's unmarked members are recorded absent. Available any time today (this screen only; the per-session
 * sheet keeps its 15-minute window). A player is recorded only in a group of a branch he is enrolled in.
 */

/** The status a player can be given on the quick attendance screen. */
export const QuickAttendanceStatusSchema = z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']);
export type QuickAttendanceStatus = z.infer<typeof QuickAttendanceStatusSchema>;

export const QuickRosterGroupSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  branchId: z.string().uuid(),
  /** The group has a timetable session (not cancelled) today. */
  trainsToday: z.boolean(),
  /** Today's timetable times, e.g. "17:00-18:30". */
  todayTimes: z.array(z.string()),
  /** Today's session of the group is already closed (finished): new marks need a change request. */
  closedToday: z.boolean(),
  /** That closed session, for a change request from the quick attendance screen. */
  closedSessionId: z.string().uuid().nullable(),
});
export type QuickRosterGroup = z.infer<typeof QuickRosterGroupSchema>;

/** What a player owes, for the owner and the admins only (2026-12-29, subscription state 2026-12-30). */
export const QuickPlayerMoneySchema = z.object({
  /** Unpaid balance over all his subscriptions (one per month): what he may pay now. */
  outstanding: z.number(),
  /** What he has already paid today. */
  paidToday: z.number(),
  /** What he still owes for expenses on his account (2026-12-31), beside his subscriptions. */
  charges: z.number().optional(),
  /** Null when he has none yet: its fee is entered before he pays. */
  subscription: z
    .object({
      /** Net fee of one period, as it renews. */
      feeAmount: z.number(),
      /** How many periods are not fully paid. */
      unpaidCount: z.number(),
      /** What was paid of those periods. */
      partlyPaid: z.number(),
      /** The start of the oldest unpaid period. */
      unpaidSince: z.string().nullable(),
      /** When the next period starts and is owed; null when it does not renew. */
      nextDueDate: z.string().nullable(),
      /** The academy's unified subscription, or one of his own (2026-12-30). */
      isUnified: z.boolean().optional(),
      /** The day from which he is exempt from the subscription; null when he pays one. */
      exemptFrom: z.string().nullish(),
      /** Net fee from the next period, when it will differ. */
      nextFeeAmount: z.number().nullish(),
      /** The viewer may change his subscription. */
      canEditFee: z.boolean(),
    })
    .nullable(),
});
export type QuickPlayerMoney = z.infer<typeof QuickPlayerMoneySchema>;

export const QuickRosterPlayerSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  photoUrl: z.string().nullable(),
  /** The branches the player is actively enrolled in: his marks can go to their groups only. */
  branchIds: z.array(z.string().uuid()),
  /** The groups the player is an active member of (may be empty). */
  groupIds: z.array(z.string().uuid()),
  /** What was already recorded for him today on this screen or a session sheet, so the screen resumes from it. */
  today: z
    .object({
      groupId: z.string().uuid(),
      sessionId: z.string().uuid(),
      status: QuickAttendanceStatusSchema,
      /** The session is closed: only a change request can alter it (owner decision 2026-12-28). */
      locked: z.boolean(),
    })
    .nullable(),
  /** Money, only for a viewer who may record quick payments (owner, admin); never sent to a coach (2026-12-29). */
  money: QuickPlayerMoneySchema.nullish(),
});
export type QuickRosterPlayer = z.infer<typeof QuickRosterPlayerSchema>;

export const QuickRosterResponseSchema = z.object({
  date: z.string(),
  /** The viewer changes closed sessions directly (owner, admin, coach given the permission); others send requests. */
  canCorrectDirectly: z.boolean(),
  /** The viewer records payments on this screen (owner, admin; 2026-12-29). */
  canRecordPayments: z.boolean(),
  /** The academy's plans to give a player without a subscription; only with `canRecordPayments`. */
  plans: z.array(SubscriptionPlanChoiceSchema).optional(),
  /** The academy's unified monthly fee, when set; only with `canRecordPayments` (2026-12-30). */
  unifiedFee: z.number().nullish(),
  /** The viewer may record expenses here; `NEEDS_APPROVAL`: they wait for the owner (2026-12-31). */
  expenses: z.enum(['NO', 'NEEDS_APPROVAL', 'YES']).optional(),
  /** Whom a staff expense can be for. */
  staff: z
    .array(z.object({ userId: z.string().uuid(), name: z.string(), role: TenantRoleSchema }))
    .optional(),
  branches: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
  groups: z.array(QuickRosterGroupSchema),
  players: z.array(QuickRosterPlayerSchema),
});
export type QuickRosterResponse = z.infer<typeof QuickRosterResponseSchema>;

/** A new player registered from the quick attendance screen (everyone who takes attendance, owner decision 2026-12-28). */
export const QuickAddPlayerRequestSchema = z.object({
  /** The player is enrolled in this group's branch and joins the group. */
  groupId: z.string().uuid(),
  firstName: z.string().trim().min(2, 'First name must be at least 2 characters').max(50),
  lastName: z.string().trim().min(2, 'Last name must be at least 2 characters').max(50),
  gender: z.enum(['MALE', 'FEMALE']).default('MALE'),
  birthYear: z.number().int().min(1950).max(2035).optional().nullable(),
  jerseyNumber: z.number().int().min(1).max(99).optional().nullable(),
  guardianName: z.string().trim().min(2, 'Guardian name is required').max(100),
  guardianPhone: z.string().trim().min(8, 'Valid phone number is required').max(20),
});
export type QuickAddPlayerRequest = z.infer<typeof QuickAddPlayerRequestSchema>;

export const QuickAttendanceFinishRequestSchema = z.object({
  /** Must be today in the academy's timezone. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marks: z
    .array(
      z.object({
        playerId: z.string().uuid(),
        groupId: z.string().uuid(),
        status: QuickAttendanceStatusSchema,
      }),
    )
    .min(1, 'Mark at least one player')
    .max(1000),
  /** Another session on a day whose earlier one is closed (2026-12-30): a closed session is left as it is. */
  newSession: z.boolean().optional(),
  /** The id the saved session gets. Sending the same id again returns that session instead of saving another. */
  sheetId: z.string().uuid().optional(),
  /**
   * When it was finished on a device without a connection (2026-12-31). The session counts from that moment; it must
   * reach the API the same day, or within the hours offline attendance is accepted for.
   */
  takenAt: z.string().datetime().optional(),
});
export type QuickAttendanceFinishRequest = z.infer<typeof QuickAttendanceFinishRequestSchema>;

/**
 * A payment typed next to a player on the quick attendance screen; never required (owner decision 2026-12-29), and never
 * more than what he owes (2026-12-30).
 */
export const QuickPaymentRequestSchema = z.object({
  playerId: z.string().uuid(),
  amount: z
    .number()
    .positive('Payment amount must be greater than zero')
    .max(1_000_000)
    .multipleOf(0.01),
  paymentMethod: z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'POS']).default('CASH'),
  /** The branch that received the money: one the player is enrolled in (defaults to his first). */
  branchId: z.string().uuid().optional(),
  /** The finished session he pays for; without it, the payment joins the session he is saved in on finish. */
  sessionId: z.string().uuid().optional(),
  /** Repeating the same key records nothing twice. */
  idempotencyKey: z.string().uuid(),
});
export type QuickPaymentRequest = z.input<typeof QuickPaymentRequestSchema>;

export const QuickPaymentResponseSchema = z.object({
  playerId: z.string().uuid(),
  amount: z.number(),
  receiptNumbers: z.array(z.string()),
  money: QuickPlayerMoneySchema,
});
export type QuickPaymentResponse = z.infer<typeof QuickPaymentResponseSchema>;

/** The answer to `QuickSubscriptionRequest` (schemas/player-subscriptions.ts). */
export const QuickSubscriptionResponseSchema = z.object({
  playerId: z.string().uuid(),
  /** The first day the saved subscription counts from. */
  startDate: z.string(),
  money: QuickPlayerMoneySchema,
});
export type QuickSubscriptionResponse = z.infer<typeof QuickSubscriptionResponseSchema>;

export const QuickAttendanceFinishResponseSchema = z.object({
  date: z.string(),
  /** The one session everything was saved in; `sessions` are its sections, one per group (2026-12-29). */
  sheetId: z.string().uuid(),
  sessions: z.array(
    z.object({
      sessionId: z.string().uuid(),
      groupId: z.string().uuid(),
      groupName: z.string(),
      branchName: z.string(),
      startTime: z.string(),
      endTime: z.string(),
      created: z.boolean(),
      /** False when the user's role cannot open this session's sheet (a coach, for another branch). */
      canOpenSheet: z.boolean(),
      present: z.number(),
      late: z.number(),
      absent: z.number(),
      excused: z.number(),
    }),
  ),
});
export type QuickAttendanceFinishResponse = z.infer<typeof QuickAttendanceFinishResponseSchema>;

/** A player card scanned on the quick attendance screen (QR merged into it, owner decision 2026-12-28). */
export const QuickScanRequestSchema = z.object({
  qrCardCode: z.string().trim().min(1).max(200),
});
export type QuickScanRequest = z.infer<typeof QuickScanRequestSchema>;

export const QuickScanResponseSchema = z.object({
  playerId: z.string().uuid(),
  name: z.string(),
  /** LATE when the card is scanned past the academy's grace minutes after his group's start today. */
  status: z.enum(['PRESENT', 'LATE']),
  latenessMinutes: z.number(),
});
export type QuickScanResponse = z.infer<typeof QuickScanResponseSchema>;

/*
 * Changes to a closed session (owner decision 2026-12-28): the coach or the admin requests, the academy owner approves
 * or rejects; an approved request changes the record through the correction history. The owner's own request applies
 * at once (he is the approver).
 */
export const AttendanceChangeRequestStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type AttendanceChangeRequestStatus = z.infer<typeof AttendanceChangeRequestStatusSchema>;

export const CreateAttendanceChangeRequestSchema = z.object({
  sessionId: z.string().uuid(),
  playerId: z.string().uuid(),
  requestedStatus: QuickAttendanceStatusSchema,
  reason: OptionalReasonSchema,
});
export type CreateAttendanceChangeRequest = z.input<typeof CreateAttendanceChangeRequestSchema>;

export const AttendanceChangeRequestQuerySchema = z.object({
  status: AttendanceChangeRequestStatusSchema.optional(),
});
export type AttendanceChangeRequestQuery = z.infer<typeof AttendanceChangeRequestQuerySchema>;

export const DecideAttendanceChangeRequestSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export type DecideAttendanceChangeRequest = z.infer<typeof DecideAttendanceChangeRequestSchema>;

export const AttendanceChangeRequestItemSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  groupName: z.string(),
  branchName: z.string(),
  sessionDate: z.string(),
  startTime: z.string(),
  playerId: z.string().uuid(),
  playerName: z.string(),
  /** The record's status when the list was read (UNMARKED when he was not on the sheet). */
  currentStatus: AttendanceStatusSchema,
  requestedStatus: QuickAttendanceStatusSchema,
  /** Null when the requester gave none (optional since 2026-12-29). */
  reason: z.string().nullable(),
  status: AttendanceChangeRequestStatusSchema,
  requestedByName: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decisionNote: z.string().nullable(),
  createdAt: z.string(),
});
export type AttendanceChangeRequestItem = z.infer<typeof AttendanceChangeRequestItemSchema>;

export const SessionDetailsSchema = SessionSummarySchema.extend({
  roster: z.array(AttendanceRosterItemSchema),
});

export type SessionDetails = z.infer<typeof SessionDetailsSchema>;

export const GenerateQrRequestSchema = z.object({
  expiresInSeconds: z.number().int().min(15).max(300).default(60),
});

export type GenerateQrRequest = z.infer<typeof GenerateQrRequestSchema>;

export const GenerateQrResponseSchema = z.object({
  sessionId: z.string().uuid(),
  token: z.string(),
  qrPayload: z.string(),
  expiresAt: z.string(),
});

export type GenerateQrResponse = z.infer<typeof GenerateQrResponseSchema>;

export const QrCheckInRequestSchema = z.object({
  token: z.string().min(10, 'Token is required'),
  playerId: z.string().uuid('Player ID is required'),
});

export type QrCheckInRequest = z.infer<typeof QrCheckInRequestSchema>;

export const AttendanceEventSummarySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  recordId: z.string().uuid(),
  sessionId: z.string().uuid(),
  playerId: z.string().uuid(),
  playerName: z.string(),
  actorUserId: z.string().uuid().nullable().optional(),
  actorName: z.string().nullable().optional(),
  previousStatus: AttendanceStatusSchema.nullable().optional(),
  newStatus: AttendanceStatusSchema,
  source: AttendanceEventSourceSchema,
  reason: z.string().nullable().optional(),
  metadata: z.record(z.unknown()).nullable().optional(),
  eventAt: z.string(),
});

export type AttendanceEventSummary = z.infer<typeof AttendanceEventSummarySchema>;

export const AttendanceReportQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  groupId: z.string().uuid().optional(),
  dateFrom: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  dateTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  playerId: z.string().uuid().optional(),
});

export type AttendanceReportQuery = z.infer<typeof AttendanceReportQuerySchema>;

export const AttendanceReportSummarySchema = z.object({
  totalSessions: z.number(),
  totalRecords: z.number(),
  eligibleRecords: z.number().default(0),
  presentCount: z.number(),
  lateCount: z.number(),
  absentCount: z.number(),
  excusedCount: z.number(),
  unmarkedCount: z.number().default(0),
  attendanceRate: z.number(), // (present + late) / eligibleRecords (0-100)
  onTimeRate: z.number().default(0), // present / eligibleRecords (0-100)
  lateRate: z.number().default(0), // late / eligibleRecords (0-100)
  absenceRate: z.number().default(0), // (absent + excused) / eligibleRecords (0-100)
  excusedRate: z.number().default(0), // excused / eligibleRecords (0-100)
  byGroup: z.array(
    z.object({
      groupId: z.string().uuid().nullable().optional(),
      groupName: z.string(),
      totalSessions: z.number(),
      totalRecords: z.number(),
      attendanceRate: z.number(),
    }),
  ),
  byBranch: z.array(
    z.object({
      branchId: z.string().uuid(),
      branchName: z.string(),
      totalSessions: z.number(),
      totalRecords: z.number(),
      attendanceRate: z.number(),
    }),
  ),
});

export type AttendanceReportSummary = z.infer<typeof AttendanceReportSummarySchema>;

export const ScanPlayerQrRequestSchema = z.object({
  qrCardCode: z.string().trim().min(8, 'Valid QR card code is required'),
  deviceObservedTime: z.string().optional(),
  idempotencyKey: z.string().optional(),
});

export type ScanPlayerQrRequest = z.infer<typeof ScanPlayerQrRequestSchema>;

export const ScanPlayerQrResponseSchema = z.object({
  success: z.boolean(),
  alreadyCheckedIn: z.boolean(),
  status: z.enum(['PRESENT', 'LATE']),
  latenessMinutes: z.number(),
  checkInTime: z.string(),
  deviceObservedTime: z.string().nullable().optional(),
  syncStatus: z.enum(['CONFIRMED', 'PROVISIONAL']),
  message: z.string(),
  player: z.object({
    id: z.string().uuid(),
    name: z.string(),
    membershipNumber: z.string().optional(),
    photoUrl: z.string().nullable().optional(),
  }),
  session: z.object({
    id: z.string().uuid(),
    groupName: z.string(),
    branchName: z.string(),
    sessionDate: z.string(),
    startTime: z.string(),
  }),
  paymentStatus: z
    .object({
      status: z.enum(['ACTIVE', 'PARTIAL', 'OVERDUE', 'EXEMPT', 'PAUSED', 'EXPIRED']),
      outstandingBalance: z.number(),
      feeAmount: z.number(),
      dueDate: z.string().nullable().optional(),
      lastPaymentDate: z.string().nullable().optional(),
      subscriptionId: z.string().uuid().nullable().optional(),
    })
    .optional(),
});

export type ScanPlayerQrResponse = z.infer<typeof ScanPlayerQrResponseSchema>;

export const OfflineAttendanceBatchItemSchema = z.object({
  operationId: z.string().uuid(),
  qrCardCode: z.string().trim().min(8),
  deviceObservedTime: z.string(),
  reason: z.string().trim().max(250).optional(),
});

export type OfflineAttendanceBatchItem = z.infer<typeof OfflineAttendanceBatchItemSchema>;

export const OfflineAttendanceBatchSyncRequestSchema = z.object({
  sessionId: z.string().uuid(),
  items: z.array(OfflineAttendanceBatchItemSchema).min(1).max(500),
});

export type OfflineAttendanceBatchSyncRequest = z.infer<
  typeof OfflineAttendanceBatchSyncRequestSchema
>;

export const OfflineAttendanceBatchSyncResponseSchema = z.object({
  syncedCount: z.number(),
  failedCount: z.number(),
  results: z.array(
    z.object({
      operationId: z.string().uuid(),
      success: z.boolean(),
      status: z.string().optional(),
      alreadyCheckedIn: z.boolean().optional(),
      error: z.string().optional(),
      player: z
        .object({
          id: z.string(),
          name: z.string(),
        })
        .optional(),
    }),
  ),
});

export type OfflineAttendanceBatchSyncResponse = z.infer<
  typeof OfflineAttendanceBatchSyncResponseSchema
>;
