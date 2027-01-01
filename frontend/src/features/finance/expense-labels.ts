import type { ExpenseItem, ExpenseParty, StaffLineKind } from '@academy/shared';

type Text = { ar: string; en: string };
const pick = (text: Text, isAr: boolean) => (isAr ? text.ar : text.en);

const PARTIES: Record<ExpenseParty, Text> = {
  GENERAL: { ar: 'عام', en: 'General' },
  PLAYER: { ar: 'لاعب', en: 'Player' },
  COACH: { ar: 'مدرب', en: 'Coach' },
  ADMIN: { ar: 'إداري', en: 'Admin' },
  OWNER: { ar: 'صاحب الأكاديمية', en: 'Academy owner' },
};
export const partyLabel = (party: ExpenseParty, isAr: boolean) => pick(PARTIES[party], isAr);

const STATUSES: Record<ExpenseItem['status'], Text & { style: string }> = {
  PENDING: { ar: 'مستني الموافقة', en: 'Waiting for approval', style: 'text-amber-600' },
  COMPLETED: { ar: 'متسجل', en: 'Recorded', style: 'text-emerald-600' },
  REJECTED: { ar: 'اترفض', en: 'Rejected', style: 'text-rose-600' },
  REVERSED: { ar: 'اتلغى', en: 'Cancelled', style: 'text-rose-600' },
};
export const expenseStatus = (status: ExpenseItem['status'], isAr: boolean) => ({
  label: pick(STATUSES[status], isAr),
  style: STATUSES[status].style,
});

const LINES: Record<StaffLineKind, Text> = {
  SALARY: { ar: 'مرتب', en: 'Salary' },
  BONUS: { ar: 'مكافأة', en: 'Bonus' },
  DEDUCTION: { ar: 'خصم', en: 'Deduction' },
  EXPENSE: { ar: 'مصروف على حسابه', en: 'Expense on the account' },
  ACADEMY_EXPENSE: { ar: 'مصروف على الأكاديمية', en: 'Expense paid by the academy' },
  PAYMENT: { ar: 'استلم فلوس', en: 'Money received' },
};
export const lineLabel = (kind: StaffLineKind, isAr: boolean) => pick(LINES[kind], isAr);

const ROLES: Record<string, Text> = {
  OWNER: PARTIES.OWNER,
  MANAGER: PARTIES.ADMIN,
  COACH: PARTIES.COACH,
};
export const staffRoleLabel = (role: string, isAr: boolean) =>
  ROLES[role] ? pick(ROLES[role], isAr) : role;

/** What the balance means, in words: the sign alone is easy to misread. */
export function balanceText(balance: number, isAr: boolean): string {
  if (balance === 0) return isAr ? 'الحساب متصفي' : 'Settled';
  if (balance > 0) return isAr ? 'ليه عند الأكاديمية' : 'The academy owes him';
  return isAr ? 'عليه للأكاديمية' : 'He owes the academy';
}

export function shortDate(iso: string, isAr: boolean): string {
  return new Date(iso).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function monthName(month: string, isAr: boolean): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const PAY_METHODS = [
  { value: 'CASH', ar: 'كاش', en: 'Cash' },
  { value: 'BANK_TRANSFER', ar: 'تحويل', en: 'Transfer' },
  { value: 'CARD', ar: 'كارت', en: 'Card' },
  { value: 'POS', ar: 'ماكينة', en: 'POS' },
] as const;
export type PayMethod = (typeof PAY_METHODS)[number]['value'];

/** The API keeps the reason of every cancelled entry and refuses one of a few letters. */
export function requireReason(text: string | undefined, isAr: boolean): string {
  const reason = text?.trim() ?? '';
  if (reason.length < 5)
    throw new Error(isAr ? 'اكتب السبب (5 حروف على الأقل)' : 'Give a reason (5 letters or more)');
  return reason;
}
