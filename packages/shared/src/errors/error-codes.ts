/**
 * Stable machine-readable error codes for API and UI clients.
 * Do not reuse codes with changed semantics.
 */
export const ErrorCode = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  TENANT_REQUIRED: 'TENANT_REQUIRED',
  TENANT_MISMATCH: 'TENANT_MISMATCH',
  BRANCH_REQUIRED: 'BRANCH_REQUIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  TOKEN_INVALID: 'TOKEN_INVALID',
  /** Sign-up with a membership code: no player of the academy has this code and name. */
  MEMBERSHIP_CODE_INVALID: 'MEMBERSHIP_CODE_INVALID',
  /** Sign-up with a membership code: the player already has an account. */
  MEMBERSHIP_ALREADY_LINKED: 'MEMBERSHIP_ALREADY_LINKED',
  /** A new account's e-mail was not confirmed with a code, or the confirmation expired. */
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  /** The e-mail's domain does not exist or does not accept mail. */
  EMAIL_DOMAIN_INVALID: 'EMAIL_DOMAIN_INVALID',
  /** The platform could not send an e-mail (provider failure). */
  EMAIL_DELIVERY_FAILED: 'EMAIL_DELIVERY_FAILED',
  MEMBERSHIP_REQUIRED: 'MEMBERSHIP_REQUIRED',
  MEMBERSHIP_REVOKED: 'MEMBERSHIP_REVOKED',
  INSUFFICIENT_PERMISSIONS: 'INSUFFICIENT_PERMISSIONS',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  CONCURRENCY_CONFLICT: 'CONCURRENCY_CONFLICT',
  VERSION_CONFLICT: 'CONCURRENCY_CONFLICT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  /** Attendance opens 15 minutes before the session starts. */
  ATTENDANCE_NOT_OPEN_YET: 'ATTENDANCE_NOT_OPEN_YET',
  /** The session ended: attendance is closed for good (corrections only). */
  ATTENDANCE_CLOSED: 'ATTENDANCE_CLOSED',
  /** Attendance finished without a connection reached the API too late (2026-12-31). */
  OFFLINE_ATTENDANCE_TOO_LATE: 'OFFLINE_ATTENDANCE_TOO_LATE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
