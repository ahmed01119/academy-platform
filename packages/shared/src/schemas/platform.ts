import { z } from 'zod';
import { SaaSPlanCodeSchema } from './saas-plan-code';
import { SportCodeSchema } from '../constants/sports';
import { EmailProofSchema, PasswordSchema } from './auth';

export const PlatformOverviewMetricsSchema = z.object({
  totalAcademies: z.number(),
  activeAcademies: z.number(),
  suspendedAcademies: z.number(),
  provisioningAcademies: z.number(),
  trialAcademies: z.number().default(0),
  expiredAcademies: z.number().default(0),
  totalPlayers: z.number(),
  totalCoaches: z.number(),
  totalUsers: z.number(),
  totalBranches: z.number(),
  totalGuardians: z.number().default(0),
  totalSessionsCompleted: z.number(),
  activeSubscriptions: z.number().default(0),
  upcomingRenewals: z.number().default(0),
  expiredSubscriptions: z.number().default(0),
  mrr: z.number().default(0),
  collectedRevenue: z.number().default(0),
  outstandingInvoices: z.number().default(0),
  failedPayments: z.number().default(0),
  systemHealth: z.enum(['HEALTHY', 'DEGRADED', 'CRITICAL']).default('HEALTHY'),
});

export type PlatformOverviewMetrics = z.infer<typeof PlatformOverviewMetricsSchema>;

export const PlatformAcademyItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'PROVISIONING']),
  currency: z.string(),
  timezone: z.string(),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  branchesCount: z.number(),
  playersCount: z.number(),
  coachesCount: z.number(),
  planCode: SaaSPlanCodeSchema.optional(),
  subscriptionStatus: z.enum(['ACTIVE', 'TRIAL', 'SUSPENDED', 'EXPIRED', 'PENDING']).optional(),
  renewalDate: z.string().nullable().optional(),
  createdAt: z.string().or(z.date()),
});

export type PlatformAcademyItem = z.infer<typeof PlatformAcademyItemSchema>;

export const UpdateAcademyStatusRequestSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'PROVISIONING']),
  reason: z.string().trim().min(3).max(500).optional(),
});

export type UpdateAcademyStatusRequest = z.infer<typeof UpdateAcademyStatusRequestSchema>;

export const PlatformUserItemSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  phone: z.string().nullable().optional(),
  isPlatformSuperAdmin: z.boolean(),
  isPlatformOwner: z.boolean().default(false),
  mustResetPassword: z.boolean(),
  isSuspended: z.boolean(),
  suspendedReason: z.string().nullable().optional(),
  /** Set when the platform owner erased the account (owner decision 2026-12-28). */
  erasedAt: z.string().nullable().optional(),
  activeSessionsCount: z.number(),
  createdAt: z.string().or(z.date()),
  memberships: z.array(
    z.object({
      tenantId: z.string().uuid(),
      tenantName: z.string(),
      role: z.string(),
      status: z.string(),
    }),
  ),
});

export type PlatformUserItem = z.infer<typeof PlatformUserItemSchema>;

export const UpdateUserSecurityPolicyRequestSchema = z.object({
  mustResetPassword: z.boolean().optional(),
  isSuspended: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export type UpdateUserSecurityPolicyRequest = z.infer<typeof UpdateUserSecurityPolicyRequestSchema>;

/**
 * Erases an account for good (platform owner only, owner decision 2026-12-28): the person's data is wiped, the history
 * kept. The account's current e-mail must be typed again to confirm.
 */
export const EraseUserRequestSchema = z.object({
  confirmEmail: z.string().trim().min(3).max(320),
  reason: z.string().trim().min(3, 'A reason of at least 3 characters is required').max(500),
});

export type EraseUserRequest = z.infer<typeof EraseUserRequestSchema>;

export const SaaSPlanItemSchema = z.object({
  id: z.string().uuid(),
  code: SaaSPlanCodeSchema,
  name: z.string(),
  description: z.string().nullable().optional(),
  priceMonthly: z.number(),
  priceYearly: z.number(),
  currency: z.string(),
  maxBranches: z.number(),
  maxPlayers: z.number(),
  maxCoaches: z.number(),
  features: z.record(z.unknown()),
  isActive: z.boolean(),
});

export type SaaSPlanItem = z.infer<typeof SaaSPlanItemSchema>;

export const UpdateSaaSPlanRequestSchema = z.object({
  name: z.string().min(2).optional(),
  description: z.string().optional(),
  priceMonthly: z.number().min(0).optional(),
  priceYearly: z.number().min(0).optional(),
  maxBranches: z.number().min(1).optional(),
  maxPlayers: z.number().min(1).optional(),
  maxCoaches: z.number().min(1).optional(),
  features: z.record(z.unknown()).optional(),
  isActive: z.boolean().optional(),
});

export type UpdateSaaSPlanRequest = z.infer<typeof UpdateSaaSPlanRequestSchema>;

/** A new plan from the platform's form (owner decision 2026-11-29). Prices in the plan's currency. */
export const CreateSaaSPlanRequestSchema = z.object({
  code: SaaSPlanCodeSchema,
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  priceMonthly: z.number().min(0),
  priceYearly: z.number().min(0),
  maxBranches: z.number().int().min(1),
  maxPlayers: z.number().int().min(1),
  maxCoaches: z.number().int().min(1),
});

export type CreateSaaSPlanRequest = z.infer<typeof CreateSaaSPlanRequestSchema>;

/** For academies that register while it runs (owner decision 2026-12-31): free months, a discount, or both. */
export const RegistrationOfferSchema = z
  .object({
    freeMonths: z.number().int().min(1).max(12).nullable(),
    discountPercent: z.number().int().min(1).max(100).nullable(),
    discountMonths: z.number().int().min(1).max(24).nullable(),
  })
  .refine((o) => (o.discountPercent === null) === (o.discountMonths === null), {
    message: 'A discount says for how many months',
  })
  .refine((o) => o.freeMonths !== null || o.discountPercent !== null, {
    message: 'An offer gives free months or a discount',
  });
export type RegistrationOffer = z.infer<typeof RegistrationOfferSchema>;

export const PlatformAnnouncementItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  message: z.string(),
  type: z.enum(['INFO', 'WARNING', 'MAINTENANCE', 'CRITICAL']),
  targetRole: z.enum(['ALL', 'ACADEMY_ADMIN', 'COACH', 'GUARDIAN']),
  isActive: z.boolean(),
  startsAt: z.string().or(z.date()),
  endsAt: z.string().or(z.date()).nullable().optional(),
  createdAt: z.string().or(z.date()),
  showOnLanding: z.boolean(),
  showInApp: z.boolean(),
  buttonLabel: z.string().nullable(),
  buttonUrl: z.string().nullable(),
  offer: RegistrationOfferSchema.nullable(),
});

export type PlatformAnnouncementItem = z.infer<typeof PlatformAnnouncementItemSchema>;

const announcementFields = {
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(5).max(1000),
  type: z.enum(['INFO', 'WARNING', 'MAINTENANCE', 'CRITICAL']),
  targetRole: z.enum(['ALL', 'ACADEMY_ADMIN', 'COACH', 'GUARDIAN']),
  isActive: z.boolean(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  showOnLanding: z.boolean(),
  showInApp: z.boolean(),
  buttonLabel: z.string().trim().min(1).max(40).nullable(),
  /** A page of this site (/register) or an https address. */
  buttonUrl: z
    .string()
    .trim()
    .max(500)
    .regex(/^(\/([^/\\]|$)|https:\/\/)/, 'Use a page of this site (/register) or an https link')
    .nullable(),
  offer: RegistrationOfferSchema.nullable(),
};

export const CreatePlatformAnnouncementRequestSchema = z.object({
  ...announcementFields,
  type: announcementFields.type.default('INFO'),
  targetRole: announcementFields.targetRole.default('ALL'),
  isActive: announcementFields.isActive.default(true),
  startsAt: announcementFields.startsAt.optional(),
  endsAt: announcementFields.endsAt.default(null),
  showOnLanding: announcementFields.showOnLanding.default(false),
  showInApp: announcementFields.showInApp.default(true),
  buttonLabel: announcementFields.buttonLabel.default(null),
  buttonUrl: announcementFields.buttonUrl.default(null),
  offer: announcementFields.offer.default(null),
});
export type CreatePlatformAnnouncementRequest = z.input<
  typeof CreatePlatformAnnouncementRequestSchema
>;

export const UpdatePlatformAnnouncementRequestSchema = z.object(announcementFields).partial();
export type UpdatePlatformAnnouncementRequest = z.infer<
  typeof UpdatePlatformAnnouncementRequestSchema
>;

/** What a reader sees of an announcement; who it targets and whether it is hidden stay with the platform. */
export type AnnouncementView = Pick<
  PlatformAnnouncementItem,
  'id' | 'title' | 'message' | 'type' | 'buttonLabel' | 'buttonUrl' | 'offer'
> & { startsAt: string; endsAt: string | null };

export type PublicPlan = Pick<
  SaaSPlanItem,
  | 'code'
  | 'name'
  | 'description'
  | 'priceMonthly'
  | 'priceYearly'
  | 'currency'
  | 'maxBranches'
  | 'maxPlayers'
  | 'maxCoaches'
>;

/** For visitors who are not signed in: the plans on sale and the announcements of the landing page. */
export interface PublicPlatformInfo {
  plans: PublicPlan[];
  announcements: AnnouncementView[];
  /** The offer a registration sent now gets. */
  offer: (RegistrationOffer & { title: string; endsAt: string }) | null;
}

export const PlatformAuditLogItemSchema = z.object({
  id: z.string().uuid(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  tenantName: z.string().nullable().optional(),
  ipAddress: z.string().nullable().optional(),
  createdAt: z.string().or(z.date()),
});

export type PlatformAuditLogItem = z.infer<typeof PlatformAuditLogItemSchema>;

export const PlatformSecurityEventSchema = z.object({
  id: z.string(),
  type: z.enum([
    'FAILED_LOGIN',
    'SUSPICIOUS_TOKEN_REUSE',
    'PERMISSION_DENIED',
    'RATE_LIMIT_TRIGGERED',
  ]),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  description: z.string(),
  ipAddress: z.string().nullable().optional(),
  actorEmail: z.string().nullable().optional(),
  timestamp: z.string().or(z.date()),
});

export type PlatformSecurityEvent = z.infer<typeof PlatformSecurityEventSchema>;

export const RequestSupportAccessSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'A valid reason of at least 10 characters is required for audited support access')
    .max(500),
});

export type RequestSupportAccessRequest = z.infer<typeof RequestSupportAccessSchema>;

export const SupportAccessResponseSchema = z.object({
  authorized: z.boolean(),
  tenantId: z.string().uuid(),
  tenantName: z.string(),
  reason: z.string(),
  grantedAt: z.string(),
  expiresAt: z.string(),
  auditLogId: z.string().uuid(),
});

export type SupportAccessResponse = z.infer<typeof SupportAccessResponseSchema>;

// ==========================================
// Academy Applications & Approvals
// ==========================================

export const ApplicationStatusSchema = z.enum([
  'PENDING_REVIEW',
  'MORE_INFO_REQUESTED',
  'APPROVED',
  'REJECTED',
]);

export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

export const CreateAcademyApplicationRequestSchema = z.object({
  academyName: z.string().min(2, 'Academy name must be at least 2 characters').max(100),
  academySlug: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug must only contain lowercase letters, numbers, and dashes'),
  sport: SportCodeSchema.default('FOOTBALL'),
  city: z.string().max(100).optional(),
  contactPhone: z.string().max(30).optional(),
  contactEmail: z.string().email(),
  notes: z.string().max(1000).optional(),
});

export type CreateAcademyApplicationRequest = z.infer<typeof CreateAcademyApplicationRequestSchema>;

export const ReviewAcademyApplicationRequestSchema = z.object({
  status: z.enum(['MORE_INFO_REQUESTED', 'APPROVED', 'REJECTED']),
  reviewNotes: z.string().max(1000).optional(),
  /** Left out: the plan the academy chose at registration, or STARTER. */
  initialPlanCode: SaaSPlanCodeSchema.optional(),
});

export type ReviewAcademyApplicationRequest = z.infer<typeof ReviewAcademyApplicationRequestSchema>;

export const AcademyApplicationItemSchema = z.object({
  id: z.string().uuid(),
  applicantUserId: z.string().uuid(),
  applicantName: z.string().optional(),
  academyName: z.string(),
  academySlug: z.string(),
  sport: z.string(),
  city: z.string().nullable().optional(),
  contactPhone: z.string().nullable().optional(),
  contactEmail: z.string(),
  notes: z.string().nullable().optional(),
  status: ApplicationStatusSchema,
  reviewNotes: z.string().nullable().optional(),
  reviewedByUserId: z.string().uuid().nullable().optional(),
  /** Who reviewed it last (owner decision 2026-11-29: every platform admin sees who handled a request). */
  reviewedByName: z.string().nullable().optional(),
  reviewedAt: z.string().or(z.date()).nullable().optional(),
  provisionedTenantId: z.string().uuid().nullable().optional(),
  /** The logo sent with the application; after approval it belongs to the academy. */
  logoUrl: z.string().nullable().optional(),
  /** The applicant's latest answer to a "more details" request, sent from the e-mailed reply link. */
  applicantReply: z.string().nullable().optional(),
  applicantRepliedAt: z.string().or(z.date()).nullable().optional(),
  /** The plan chosen at registration; null when none was. */
  requestedPlanCode: z.string().nullable().optional(),
  /** The offer that was running when it was sent, given on approval. */
  offerTitle: z.string().nullable().optional(),
  offer: RegistrationOfferSchema.nullable().optional(),
  createdAt: z.string().or(z.date()),
  updatedAt: z.string().or(z.date()),
});

export type AcademyApplicationItem = z.infer<typeof AcademyApplicationItemSchema>;

/**
 * Answering a "more details" request (MORE_INFO_REQUESTED) from the link in the e-mail. The applicant's account is
 * still pending, so the signed `token` from the link is the only credential; it names the application and the request,
 * and stops working once answered or when a newer request is made.
 */
export const ApplicationReplyTokenSchema = z.string().trim().min(1).max(512);

export const AcademyApplicationReplyViewSchema = z.object({
  academyName: z.string(),
  sport: z.string(),
  city: z.string().nullable(),
  contactPhone: z.string().nullable(),
  /** What the platform asked for. */
  reviewNotes: z.string().nullable(),
});
export type AcademyApplicationReplyView = z.infer<typeof AcademyApplicationReplyViewSchema>;

export const SubmitAcademyApplicationReplySchema = z.object({
  token: ApplicationReplyTokenSchema,
  reply: z.string().trim().min(2).max(2000),
  /** Corrections, when the request asked for them; empty keeps the current value. */
  city: z.string().trim().max(100).optional(),
  contactPhone: z.string().trim().max(30).optional(),
});
export type SubmitAcademyApplicationReplyRequest = z.infer<
  typeof SubmitAcademyApplicationReplySchema
>;

// ==========================================
// Player Join Requests & Approvals
// ==========================================

/**
 * Who is asking to join an academy (K6). The platform has three kinds of applicant:
 *  - COACH / academy owner: applies for a new academy with `RegisterRequestSchema` (reviewed by the platform);
 *  - PLAYER: an athlete asking to join for themself (reviewed by the academy);
 *  - GUARDIAN: a parent or guardian asking for their child (reviewed by the academy).
 * PLAYER and GUARDIAN share this join request; `requesterType` tells them apart.
 */
export const JoinRequesterTypeSchema = z.enum(['PLAYER', 'GUARDIAN']);
export type JoinRequesterType = z.infer<typeof JoinRequesterTypeSchema>;

/**
 * Public join request. The applicant always ends up with an account:
 *  - signed in: the request is linked to the current account and `password` is ignored;
 *  - not signed in: `password` is required and a new account is created for `contactEmail`
 *    (name = the player for PLAYER, the guardian for GUARDIAN). The account stays pending (cannot sign in) until the
 *    academy reviews the request.
 * On approval the account is linked to the player record (PLAYER) or the child's guardian record (GUARDIAN).
 */
export const CreatePlayerJoinRequestSchema = z
  .object({
    tenantId: z.string().uuid(),
    /** Defaults to PLAYER so older clients keep their meaning. */
    requesterType: JoinRequesterTypeSchema.default('PLAYER'),
    playerName: z.string().trim().min(2).max(100),
    contactEmail: z.string().trim().toLowerCase().email().max(254),
    contactPhone: z.string().trim().max(30).optional(),
    dateOfBirth: z.string().optional(),
    /** The guardian's full name. Required for GUARDIAN requests (it is the applicant's own name). */
    guardianName: z.string().trim().max(100).optional(),
    /**
     * The guardian's own e-mail. For a PLAYER request `contactEmail` is the player's (it becomes their sign-in), so
     * the guardian's e-mail is asked separately; for a GUARDIAN request the guardian is the applicant.
     */
    guardianEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email()
      .max(254)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    /** Password for the new account; only used when the applicant is not signed in. */
    password: PasswordSchema.optional(),
    /**
     * Proof that `contactEmail` was confirmed with a code (POST /auth/email-code/verify). Required when the request
     * creates a new account, i.e. the applicant is not signed in.
     */
    emailProof: EmailProofSchema.optional(),
    branchId: z.string().uuid().optional(),
    // The rest of the shared player form (owner decision 2026-11-25), stored with the request and copied to the player
    // on approval. National ID and medical notes are shown only to staff with players.sensitive.read.
    gender: z.enum(['MALE', 'FEMALE']).optional(),
    jerseyNumber: z.number().int().min(1).max(99).optional(),
    nationalId: z.string().trim().max(30).optional(),
    medicalNotes: z.string().trim().max(500).optional(),
    /**
     * The code on the player's membership card, for a player the academy already registered (owner request
     * 2027-01-01): the account is linked to that record at once when the name and the phone match too.
     */
    membershipCode: z
      .string()
      .trim()
      .max(50)
      .optional()
      .transform((code) => code || undefined),
  })
  .superRefine((value, ctx) => {
    if (value.requesterType === 'GUARDIAN' && (value.guardianName?.length ?? 0) < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['guardianName'],
        message: 'Guardian name is required for a guardian request',
      });
    }
  });

export type CreatePlayerJoinRequest = z.infer<typeof CreatePlayerJoinRequestSchema>;

export const ReviewPlayerJoinRequestSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'MORE_INFO_REQUESTED']),
  branchId: z.string().uuid().optional(),
  groupId: z.string().uuid().optional(),
  reviewNotes: z.string().max(500).optional(),
  /** Approve onto this registered player (one of the request's matches) instead of adding a new one. */
  existingPlayerId: z.string().uuid().optional(),
});

export type ReviewPlayerJoinRequest = z.infer<typeof ReviewPlayerJoinRequestSchema>;

/** Why a registered player may be the one in a join request. */
export type JoinRequestMatchReason = 'NATIONAL_ID' | 'NAME' | 'PHONE';

/** A registered player who may be the one in a join request (owner decision 2027-01-01). */
export interface JoinRequestMatch {
  playerId: string;
  playerName: string;
  birthYear: number;
  branchName: string | null;
  status: string;
  reasons: JoinRequestMatchReason[];
}

export const PlayerJoinRequestItemSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  tenantName: z.string().optional(),
  applicantUserId: z.string().uuid().nullable().optional(),
  requesterType: JoinRequesterTypeSchema.optional(),
  /** Answer to a sign-up with a membership code: the account is linked, nothing waits for a review. */
  linkedByCode: z.boolean().optional(),
  playerName: z.string(),
  contactEmail: z.string(),
  contactPhone: z.string().nullable().optional(),
  dateOfBirth: z.string().nullable().optional(),
  guardianName: z.string().nullable().optional(),
  guardianEmail: z.string().nullable().optional(),
  gender: z.enum(['MALE', 'FEMALE']).nullable().optional(),
  jerseyNumber: z.number().nullable().optional(),
  /** Only for staff with players.sensitive.read; otherwise left out. */
  nationalId: z.string().nullable().optional(),
  /** Only for staff with players.sensitive.read; otherwise left out. */
  medicalNotes: z.string().nullable().optional(),
  status: ApplicationStatusSchema,
  reviewNotes: z.string().nullable().optional(),
  reviewedByUserId: z.string().uuid().nullable().optional(),
  reviewedAt: z.string().or(z.date()).nullable().optional(),
  createdAt: z.string().or(z.date()),
});

export type PlayerJoinRequestItem = z.infer<typeof PlayerJoinRequestItemSchema>;

// ==========================================
// Storage & Data Lifecycle Schemas
// ==========================================

export const TableStorageStatSchema = z.object({
  tableName: z.string(),
  rowCount: z.number(),
  totalBytes: z.number(),
  tableBytes: z.number().optional(),
  indexBytes: z.number(),
  formattedSize: z.string(),
});

export type TableStorageStat = z.infer<typeof TableStorageStatSchema>;

export const StorageMetricsSchema = z.object({
  databaseSizeBytes: z.number(),
  formattedDatabaseSize: z.string(),
  totalTables: z.number(),
  tables: z.array(TableStorageStatSchema),
  auditLogsCount: z.number(),
  auditLogsSizeBytes: z.number(),
  mediaStorageBytes: z.number(),
  availableDiskBytes: z.number().optional(),
  cacheKeysCount: z.number().nullable().optional(),
  cacheStatus: z.enum(['CONNECTED', 'IN_MEMORY', 'UNAVAILABLE']).optional(),
  redisAvailable: z.boolean().optional(),
  estimatedMonthlyGrowthBytes: z.number(),
  measuredAt: z.string().optional(),
});

export type StorageMetrics = z.infer<typeof StorageMetricsSchema>;

export const StorageMaintenanceDryRunResponseSchema = z.object({
  expiredSessionsCount: z.number(),
  expiredTokensCount: z.number(),
  purgeableAuditLogsCount: z.number(),
  /** Aged operational audit logs (older than 90 days). Counted only: audit logs are append-only and retained (K5). */
  agedOperationalLogsCount: z.number().optional(),
  estimatedReclaimableBytes: z.number(),
  formattedReclaimableSize: z.string(),
  protectedRecordsSummary: z.object({
    financialTransactionsCount: z.number(),
    activePlayersCount: z.number(),
    activeSubscriptionsCount: z.number(),
  }),
});

export type StorageMaintenanceDryRunResponse = z.infer<
  typeof StorageMaintenanceDryRunResponseSchema
>;

export const ExecuteStorageMaintenanceRequestSchema = z.object({
  confirm: z.literal(true),
  purgeExpiredSessions: z.boolean().default(true),
  purgeExpiredTokens: z.boolean().default(true),
  archiveOperationalLogsOlderThanDays: z.number().min(30).optional(),
});

export type ExecuteStorageMaintenanceRequest = z.infer<
  typeof ExecuteStorageMaintenanceRequestSchema
>;

// ==========================================
// Platform User & Super Admin Invitations
// ==========================================

export const InvitePlatformSuperAdminRequestSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  role: z.enum(['SUPER_ADMIN', 'PLATFORM_CO_OWNER']).default('SUPER_ADMIN'),
  permissions: z.array(z.string()).optional(),
  /** First password, chosen by the inviter; e-mailed to the person, who must change it at first sign-in. */
  password: PasswordSchema,
});

export type InvitePlatformSuperAdminRequest = z.infer<typeof InvitePlatformSuperAdminRequestSchema>;

export const UpdatePlatformAdminRoleRequestSchema = z.object({
  role: z.enum(['SUPER_ADMIN', 'PLATFORM_OWNER', 'REVOKE']),
});

export type UpdatePlatformAdminRoleRequest = z.infer<typeof UpdatePlatformAdminRoleRequestSchema>;

export const DelegateCoachReviewRequestSchema = z.object({
  canReviewApplications: z.boolean(),
});

export type DelegateCoachReviewRequest = z.infer<typeof DelegateCoachReviewRequestSchema>;

/** Lets a coach change closed sessions directly instead of sending requests (owner decision 2026-12-28). */
export const CoachAttendanceCorrectionRequestSchema = z.object({
  canCorrectAttendance: z.boolean(),
});

export type CoachAttendanceCorrectionRequest = z.infer<
  typeof CoachAttendanceCorrectionRequestSchema
>;

/** Moves a coach to a branch of the academy (owner decision 2026-11-29: every coach works in one branch). */
export const UpdateMembershipBranchRequestSchema = z.object({
  branchId: z.string().uuid(),
});

export type UpdateMembershipBranchRequest = z.infer<typeof UpdateMembershipBranchRequestSchema>;

export const PlatformInviteUserRequestSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  phone: z.string().max(30).optional(),
  /** PLAYER and GUARDIAN are not membership roles; players and guardians get accounts from the player form. */
  role: z.enum(['SUPER_ADMIN', 'OWNER', 'MANAGER', 'COACH']),
  tenantId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  /** First password, chosen by the inviter; e-mailed to the person, who must change it at first sign-in. */
  password: PasswordSchema,
});

export type PlatformInviteUserRequest = z.infer<typeof PlatformInviteUserRequestSchema>;

/**
 * A new academy created by platform staff with its owner's account (owner decision 2026-11-29). The owner gets the
 * first password by e-mail and must change it at first sign-in, like any account created with a first password.
 */
export const CreatePlatformAcademyRequestSchema = z.object({
  academyName: z.string().trim().min(2).max(100),
  academySlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,50}$/, 'Slug must only contain lowercase letters, numbers, and dashes'),
  sport: SportCodeSchema.default('FOOTBALL'),
  academyPhone: z.string().trim().max(30).optional(),
  academyEmail: z.string().trim().email().optional(),
  address: z.string().trim().max(200).optional(),
  planCode: SaaSPlanCodeSchema.default('STARTER'),
  ownerName: z.string().trim().min(2).max(100),
  ownerEmail: z.string().trim().toLowerCase().email(),
  ownerPhone: z.string().trim().max(30).optional(),
  ownerPassword: PasswordSchema,
});

export type CreatePlatformAcademyRequest = z.infer<typeof CreatePlatformAcademyRequestSchema>;

export interface CreatePlatformAcademyResponse {
  success: boolean;
  tenantId: string;
  ownerUserId: string;
  /** Whether the owner's sign-in details reached their inbox. */
  emailDelivered: boolean;
  deliveryStatus: 'SENT' | 'DEV_LOGGED' | 'FAILED';
}

export interface AcademyDeletionImpact {
  academyId: string;
  academyName: string;
  slug: string;
  status: string;
  branchesCount: number;
  playersCount: number;
  coachesCount: number;
  guardiansCount: number;
  financialTransactionsCount: number;
  attendanceEventsCount: number;
  membershipsCount: number;
  isEligibleForPermanentDeletion: boolean;
  dataRetentionNotice: string;
  warnings: string[];
}

export const DeleteAcademyRequestSchema = z.object({
  confirmationSlug: z.string().trim(),
  reason: z.string().trim().min(3).max(500),
  permanent: z.boolean().default(false),
});

export type DeleteAcademyRequest = z.infer<typeof DeleteAcademyRequestSchema>;

export interface DeleteAcademyResponse {
  success: boolean;
  message: string;
  action: 'SUSPENDED_ARCHIVED' | 'PERMANENTLY_DELETED';
  academyId: string;
}

// ==========================================
// Platform dashboard (owner decision 2026-11-28): every academy, every person and every request at a glance.
// ==========================================

export interface PlatformDashboardAcademy {
  id: string;
  name: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'PROVISIONING';
  planCode: string | null;
  branches: number;
  groups: number;
  owners: number;
  managers: number;
  coaches: number;
  players: number;
  guardians: number;
  pendingJoinRequests: number;
  /** Sessions held in the last 7 days and the share of marked players who attended (present or late), 0–100. */
  sessionsLast7Days: number;
  attendanceRateLast7Days: number | null;
}

export interface PlatformDashboard {
  generatedAt: string;
  totals: {
    academies: number;
    activeAcademies: number;
    suspendedAcademies: number;
    owners: number;
    managers: number;
    coaches: number;
    players: number;
    guardians: number;
    pendingApplications: number;
    pendingJoinRequests: number;
  };
  /** Attendance taken today across the platform (all academies). */
  today: {
    sessions: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    unmarked: number;
  };
  academies: PlatformDashboardAcademy[];
  latestApplications: Array<{
    id: string;
    academyName: string;
    status: string;
    createdAt: string;
  }>;
}
