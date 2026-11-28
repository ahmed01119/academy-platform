import { ErrorCode } from '@academy/shared';
import { ApiError } from '@/lib/http/api-error';

type Locale = 'ar' | 'en' | string;

/**
 * Messages of the account-creation forms (owner decision 2026-11-28: the creator types the first password and it is
 * e-mailed). An address that already has an account is refused by the API.
 */
export function accountCreationErrorMessage(
  err: unknown,
  locale: Locale,
  fallback: string,
): string {
  const isAr = locale === 'ar';
  if (err instanceof ApiError && err.code === ErrorCode.EMAIL_ALREADY_EXISTS) {
    return isAr
      ? 'الإيميل ده عنده حساب بالفعل على المنصة.'
      : 'This e-mail already has an account on the platform.';
  }
  if (err instanceof ApiError && err.statusCode === 403) {
    return isAr ? 'مش مسموح لك تنشئ الحساب ده.' : 'You are not allowed to create this account.';
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

/** The success message, saying whether the sign-in details reached the person's inbox. */
export function accountCreatedMessage(
  result: { emailDelivered: boolean; deliveryStatus?: string },
  locale: Locale,
): { tone: 'success' | 'warning'; text: string } {
  const isAr = locale === 'ar';
  if (result.emailDelivered) {
    return {
      tone: 'success',
      text: isAr
        ? 'تم إنشاء الحساب وإرسال بيانات الدخول على الإيميل.'
        : 'Account created and its sign-in details e-mailed.',
    };
  }
  return {
    tone: 'warning',
    text: isAr
      ? 'تم إنشاء الحساب، لكن الإيميل ماتبعتش. ابعتي له بيانات الدخول بنفسك.'
      : 'Account created, but the e-mail could not be sent. Share the sign-in details yourself.',
  };
}
