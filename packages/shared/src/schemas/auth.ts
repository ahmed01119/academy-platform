import { z } from 'zod';
import { SportCodeSchema } from '../constants/sports';
import { AcademyBrandColorSchema } from './academy-brand';
import { AcademyLogoDataUrlSchema } from './academy-logo';
import { SaaSPlanCodeSchema } from './saas-plan-code';
import { ActiveTenantRoleSchema, TenantRoleSchema } from '../constants/roles-permissions';

export const PasswordSchema = z
  .string({ required_error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

export const EmailSchema = z
  .string({ required_error: 'Email is required' })
  .trim()
  .min(1, 'Email is required')
  .max(255, 'Email cannot exceed 255 characters')
  .email('Invalid email address')
  .toLowerCase();

/**
 * E-mail confirmation before an account is created (academy application, join request): the applicant asks for a
 * 6-digit code, types it, and gets a short-lived proof that is sent with the form as `emailProof`.
 */
export const EMAIL_CODE_LENGTH = 6;

export const SendEmailCodeRequestSchema = z.object({ email: EmailSchema });
export type SendEmailCodeRequest = z.infer<typeof SendEmailCodeRequestSchema>;

export const VerifyEmailCodeRequestSchema = z.object({
  email: EmailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'The code is 6 digits'),
});
export type VerifyEmailCodeRequest = z.infer<typeof VerifyEmailCodeRequestSchema>;

export const SendEmailCodeResponseSchema = z.object({
  message: z.string(),
  /** Seconds the code stays valid. */
  expiresInSeconds: z.number().int(),
});
export type SendEmailCodeResponse = z.infer<typeof SendEmailCodeResponseSchema>;

export const EmailCodeProofResponseSchema = z.object({
  /** Opaque proof that the e-mail was confirmed. */
  proof: z.string(),
  expiresAt: z.string(),
});
export type EmailCodeProofResponse = z.infer<typeof EmailCodeProofResponseSchema>;

/** The proof returned by POST /auth/email-code/verify. */
export const EmailProofSchema = z.string().trim().min(1).max(512);

export const RegisterRequestSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: EmailSchema,
  password: PasswordSchema,
  phone: z.string().trim().min(8).max(20).optional(),
  city: z.string().trim().max(100).optional(),
  academyName: z.string().trim().min(2, 'Academy name must be at least 2 characters').max(100),
  academySlug: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens')
    .optional(),
  sport: SportCodeSchema.default('FOOTBALL'),
  /** The academy's logo (optional; it can be added later in the settings). */
  logo: AcademyLogoDataUrlSchema.optional(),
  /** The academy's colour (optional; it can be chosen later in the settings). */
  brandColor: AcademyBrandColorSchema.optional(),
  /** The plan the academy would like (optional); the platform confirms or changes it on approval. */
  planCode: SaaSPlanCodeSchema.optional(),
  /** Proof that `email` was confirmed with a code (POST /auth/email-code/verify). */
  emailProof: EmailProofSchema,
});

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const RegisterResponseSchema = z.object({
  status: z.enum(['PENDING_REVIEW', 'APPROVED']),
  message: z.string(),
  applicationId: z.string().uuid().optional(),
  academyName: z.string().optional(),
  accessToken: z.string().optional(),
  user: z.lazy(() => UserSummarySchema).optional(),
  activeTenant: z
    .lazy(() => TenantMembershipSummarySchema)
    .nullable()
    .optional(),
  memberships: z.lazy(() => z.array(TenantMembershipSummarySchema)).optional(),
});

export type RegisterResponse = z.infer<typeof RegisterResponseSchema>;

export const LoginRequestSchema = z.object({
  email: EmailSchema,
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required')
    .max(128, 'Password cannot exceed 128 characters'),
  rememberMe: z.boolean().optional().default(false),
});

export type LoginRequest = z.input<typeof LoginRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: EmailSchema,
});

export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

/** 6-digit code typed by the user (K1): only valid together with the e-mail address it was sent to. */
export const RESET_CODE_PATTERN = /^\d{6}$/;
/** 256-bit link token from the e-mailed link, or a platform activation token: 64 hex characters. */
export const RESET_LINK_TOKEN_PATTERN = /^[0-9a-f]{64}$/i;

export const ResetPasswordRequestSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(6, 'Reset token or verification code is required')
      .max(128, 'Invalid reset token'),
    /** Required with a 6-digit code; optional with a link token. */
    email: EmailSchema.optional(),
    newPassword: PasswordSchema,
    /**
     * Account activation (invitation link): also sign this device in, so the new user lands in the app without a
     * separate sign-in (owner request 2026-11-27). Honoured for link tokens only.
     */
    signIn: z.boolean().optional(),
  })
  .refine((value) => !RESET_CODE_PATTERN.test(value.token) || Boolean(value.email), {
    message: 'Email address is required with the verification code',
    path: ['email'],
  });

export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

/** Answer of POST /auth/reset-password; `signedIn` when an activation signed the device in (cookies set). */
export interface ResetPasswordResponse {
  message: string;
  signedIn?: boolean;
}

export const InviteStaffRequestSchema = z.object({
  email: EmailSchema,
  /** OWNER, MANAGER or COACH; the retired roles cannot be assigned. */
  role: ActiveTenantRoleSchema,
  branchId: z.string().uuid().optional(),
});

export type InviteStaffRequest = z.infer<typeof InviteStaffRequestSchema>;

/** The sign-in of an account created by someone else, with the first password they chose (owner decision 2026-11-28). */
export const AccountCredentialsSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
});

export type AccountCredentials = z.infer<typeof AccountCredentialsSchema>;

/**
 * A staff account created directly by the academy (owner decision 2026-11-28): the creator types the first password,
 * it is e-mailed to the person, and they must change it at their first sign-in. An address that already has an
 * account is refused.
 */
export const CreateStaffAccountRequestSchema = AccountCredentialsSchema.extend({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  phone: z.string().trim().min(8).max(20).optional(),
  /** OWNER, MANAGER or COACH; only an owner may create an owner. */
  role: ActiveTenantRoleSchema,
  branchId: z.string().uuid().optional(),
});

export type CreateStaffAccountRequest = z.infer<typeof CreateStaffAccountRequestSchema>;

/** What the API returns when it created an account and e-mailed its sign-in details. */
export interface CreatedAccountResult {
  userId: string;
  email: string;
  emailDelivered: boolean;
  deliveryStatus: 'SENT' | 'DEV_LOGGED' | 'FAILED';
}

export const AcceptInviteRequestSchema = z.object({
  token: z.string().min(10, 'Invitation token is required'),
  name: z.string().trim().min(2).max(100).optional(),
  password: PasswordSchema.optional(),
});

export type AcceptInviteRequest = z.infer<typeof AcceptInviteRequestSchema>;

export const SwitchTenantRequestSchema = z.object({
  tenantId: z.string().uuid('Invalid tenant ID'),
});

export type SwitchTenantRequest = z.infer<typeof SwitchTenantRequestSchema>;

export const UserSummarySchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  phone: z.string().nullable().optional(),
  isEmailVerified: z.boolean(),
  isPlatformSuperAdmin: z.boolean().default(false),
  isPlatformOwner: z.boolean().default(false),
  hasPlayerProfile: z.boolean().optional(),
  hasGuardianProfile: z.boolean().optional(),
  /** A platform administrator requires a password change; the API refuses other requests until it is done. */
  mustResetPassword: z.boolean().optional(),
  createdAt: z.string(),
});

export type UserSummary = z.infer<typeof UserSummarySchema>;

export const TenantMembershipSummarySchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  tenantName: z.string(),
  tenantSlug: z.string(),
  /** ISO 4217 code of the academy's currency (K4); money in this academy is shown and recorded in it. */
  tenantCurrency: z.string().length(3).optional(),
  /** The academy's logo, shown with its name across the app. */
  tenantLogoUrl: z.string().nullable().optional(),
  /** The academy's colour (`#rrggbb`); none: the platform's colours. */
  tenantBrandColor: z.string().nullable().optional(),
  role: TenantRoleSchema,
  status: z.enum(['INVITED', 'ACTIVE', 'SUSPENDED', 'REVOKED']),
  branchId: z.string().uuid().nullable().optional(),
  branchName: z.string().nullable().optional(),
  canReviewApplications: z.boolean().default(false).optional(),
  /** A coach allowed to change closed sessions directly (owner decision 2026-12-28). */
  canCorrectAttendance: z.boolean().default(false).optional(),
  /**
   * Not a membership: the platform owner or a platform admin opened this academy from the platform (owner decision
   * 2026-11-28). They see and manage it but never take attendance.
   */
  platformView: z.boolean().optional(),
});

export type TenantMembershipSummary = z.infer<typeof TenantMembershipSummarySchema>;

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  user: UserSummarySchema,
  activeTenant: TenantMembershipSummarySchema.nullable(),
  memberships: z.array(TenantMembershipSummarySchema),
});

export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: PasswordSchema,
});

export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const UpdateUserProfileRequestSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100).optional(),
  phone: z.string().trim().min(8).max(20).nullable().optional(),
});

export type UpdateUserProfileRequest = z.infer<typeof UpdateUserProfileRequestSchema>;
