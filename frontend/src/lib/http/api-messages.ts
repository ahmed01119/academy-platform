/**
 * Clear wording, in the page language, for API refusals that a person must act on. The API answers in English;
 * anything not listed keeps its own message.
 */
const MESSAGES: Record<string, { ar: string; en: string }> = {
  // One offer at a time, so nobody doubts what a new academy gets (owner decision 2026-12-31).
  OFFER_OVERLAP: {
    ar: 'فيه عرض تاني شغال في نفس الفترة. وقّفه أو غيّر المواعيد.',
    en: 'Another offer runs in the same period. Stop it or change the dates.',
  },
  // Attendance finished without a connection (owner request 2026-12-31).
  OFFLINE_ATTENDANCE_TOO_LATE: {
    ar: 'التحضير وصل متأخر: لازم يتبعت في نفس اليوم أو خلال 6 ساعات. سجّله تصحيح من كشف الحصة.',
    en: 'It arrived too late: it must be sent the same day or within 6 hours. Record it as a correction on the session sheet.',
  },
  SALARY_ALREADY_RECORDED: {
    ar: 'مرتب الشهر ده متسجل قبل كده. سيب خانة المرتب فاضية أو الغي القديم من كشف الحساب.',
    en: "This month's salary is already recorded. Leave the salary empty, or cancel it on the statement.",
  },
  // A coach account with no branch: every academy page is refused (owner decision 2026-11-29).
  BRANCH_REQUIRED: {
    ar: 'حسابك كمدرب لسه مش متحدد له فرع، فمش هتقدر تفتح صفحات الأكاديمية. اطلب من صاحب الأكاديمية أو الإداري يحدد فرعك من صفحة «الموظفين».',
    en: 'Your coach account has no branch yet, so academy pages are closed to you. Ask the academy owner or an admin to set your branch on the "Staff" page.',
  },
};

function pageLocale(): 'ar' | 'en' {
  if (typeof document === 'undefined') return 'ar';
  return document.documentElement.lang?.startsWith('en') ? 'en' : 'ar';
}

export function localizeApiMessage(
  code: string | undefined,
  message: string,
  locale: 'ar' | 'en' = pageLocale(),
): string {
  const known = code ? MESSAGES[code] : undefined;
  return known ? known[locale] : message;
}
