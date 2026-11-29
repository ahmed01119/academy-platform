/**
 * Clear wording, in the page language, for API refusals that a person must act on. The API answers in English;
 * anything not listed keeps its own message.
 */
const MESSAGES: Record<string, { ar: string; en: string }> = {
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
