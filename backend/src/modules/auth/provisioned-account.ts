import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '@academy/shared';
import { databaseFunctionErrorCode } from '../../common/db-function-error';

/**
 * Accounts created by someone else with a first password they chose (owner decision 2026-11-28): the errors of the
 * platform_provision_account / tenant_provision_account definer functions, as HTTP errors.
 */
const PROVISION_ERRORS = [
  'EMAIL_TAKEN',
  'RECORD_ALREADY_LINKED',
  'RECORD_NOT_FOUND',
  'BRANCH_NOT_FOUND',
  'PROVISION_NOT_PERMITTED',
  'PROVISION_CONTEXT_REQUIRED',
  'PLATFORM_ADMIN_REQUIRED',
  'PLATFORM_OWNER_REQUIRED',
  'EMAIL_INVALID',
  'NAME_INVALID',
  'PASSWORD_HASH_INVALID',
  'ROLE_INVALID',
  'NOTHING_TO_PROVISION',
] as const;

export const EMAIL_TAKEN_MESSAGE = 'This e-mail already has an account on the platform.';

export function provisionHttpError(err: unknown): Error | undefined {
  const code = databaseFunctionErrorCode(err, PROVISION_ERRORS);
  switch (code) {
    case undefined:
      return /users_email_key/.test(String((err as Error)?.message))
        ? new ConflictException({
            code: ErrorCode.EMAIL_ALREADY_EXISTS,
            message: EMAIL_TAKEN_MESSAGE,
          })
        : undefined;
    case 'EMAIL_TAKEN':
      return new ConflictException({
        code: ErrorCode.EMAIL_ALREADY_EXISTS,
        message: EMAIL_TAKEN_MESSAGE,
      });
    case 'RECORD_ALREADY_LINKED':
      return new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'This record already has a sign-in account.',
      });
    case 'RECORD_NOT_FOUND':
    case 'BRANCH_NOT_FOUND':
      return new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message:
          code === 'BRANCH_NOT_FOUND' ? 'Branch not found in this academy' : 'Record not found',
      });
    case 'PROVISION_NOT_PERMITTED':
    case 'PROVISION_CONTEXT_REQUIRED':
    case 'PLATFORM_ADMIN_REQUIRED':
    case 'PLATFORM_OWNER_REQUIRED':
      return new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message:
          code === 'PLATFORM_OWNER_REQUIRED'
            ? 'Only the Platform Owner can create platform administrators'
            : 'You are not allowed to create this account',
      });
    default:
      return new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: `Invalid account details (${code})`,
      });
  }
}

/** Runs a provisioning call and turns its database errors into HTTP errors. */
export async function withProvisionErrors<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw provisionHttpError(err) ?? err;
  }
}
