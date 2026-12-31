import { z } from 'zod';
import { TenantRole } from '../constants/roles-permissions';

/*
 * Expenses and staff accounts (owner decisions 2026-12-31). An expense says who it is for. A player's expense is his
 * debt until he pays it back; for staff whoever records it chooses: taken from his pay, or borne by the academy.
 */

export const EXPENSE_PARTIES = ['GENERAL', 'PLAYER', 'COACH', 'ADMIN', 'OWNER'] as const;
export const ExpensePartySchema = z.enum(EXPENSE_PARTIES);
export type ExpenseParty = z.infer<typeof ExpensePartySchema>;

/** The academy role each staff party stands for. */
export const EXPENSE_PARTY_ROLE = {
  COACH: TenantRole.COACH,
  ADMIN: TenantRole.MANAGER,
  OWNER: TenantRole.OWNER,
} as const;
export type StaffExpenseParty = keyof typeof EXPENSE_PARTY_ROLE;

export function isStaffParty(party: ExpenseParty): party is StaffExpenseParty {
  return party in EXPENSE_PARTY_ROLE;
}

const hasAtMostTwoDecimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
const AmountSchema = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine(hasAtMostTwoDecimals, 'At most two decimal places');
const PositiveAmountSchema = AmountSchema.refine((n) => n > 0, 'The amount must be positive');
const MethodSchema = z.enum(['CASH', 'BANK_TRANSFER', 'CARD', 'POS']).default('CASH');
const DaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const RecordExpenseRequestSchema = z
  .object({
    party: ExpensePartySchema,
    playerId: z.string().uuid().optional(),
    staffUserId: z.string().uuid().optional(),
    /** Staff only: taken from his pay. A player's expense is always on his account, a general one never. */
    chargedToPerson: z.boolean().optional(),
    branchId: z.string().uuid().optional(),
    amount: PositiveAmountSchema,
    paymentMethod: MethodSchema,
    /** What the money was spent on. */
    notes: z.string().trim().min(2).max(500),
    idempotencyKey: z.string().uuid(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if ((v.party === 'PLAYER') !== Boolean(v.playerId))
      issue('playerId', 'A player expense names its player, and only a player expense');
    if (isStaffParty(v.party) !== Boolean(v.staffUserId))
      issue('staffUserId', 'A staff expense names the member of staff, and only a staff expense');
    if (isStaffParty(v.party) && v.chargedToPerson === undefined)
      issue('chargedToPerson', 'Say whether it is taken from the pay');
  });
export type RecordExpenseRequest = z.input<typeof RecordExpenseRequestSchema>;

export type ExpenseStatus = 'PENDING' | 'COMPLETED' | 'REJECTED' | 'REVERSED';

export interface ExpenseItem {
  id: string;
  createdAt: string;
  party: ExpenseParty;
  playerId: string | null;
  staffUserId: string | null;
  /** The player or member of staff it is for; null for a general expense. */
  personName: string | null;
  chargedToPerson: boolean;
  amount: number;
  currency: string;
  paymentMethod: string;
  status: ExpenseStatus;
  notes: string | null;
  receiptNumber: string | null;
  branchName: string | null;
  /** Who spent it (recorded it), and who approved it when that was needed. */
  recordedByUserId: string;
  recordedByName: string | null;
  approvedByName: string | null;
  rejectionReason: string | null;
  /** A player's expense: what he has paid back, and what he still owes. */
  repaid: number;
  outstanding: number;
}

export const ExpenseQuerySchema = z.object({
  from: DaySchema.optional(),
  to: DaySchema.optional(),
  party: ExpensePartySchema.optional(),
  status: z.enum(['PENDING', 'COMPLETED', 'REJECTED', 'REVERSED']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ExpenseQuery = z.input<typeof ExpenseQuerySchema>;

export interface ExpenseListResponse {
  currency: string;
  items: ExpenseItem[];
  count: number;
  /** Approved expenses of the period, by who they were for. */
  totals: Record<ExpenseParty, number>;
  total: number;
  /** Waiting for the owner, whatever the period. */
  pendingCount: number;
  /** What players still owe for expenses on their account, whatever the period. */
  owedByPlayers: number;
}

export const RepayExpenseRequestSchema = z.object({
  amount: PositiveAmountSchema,
  paymentMethod: MethodSchema,
  idempotencyKey: z.string().uuid(),
});
export type RepayExpenseRequest = z.input<typeof RepayExpenseRequestSchema>;

/** An expense on a player's account that he has not fully paid back, or has. */
export interface PlayerChargeItem {
  id: string;
  date: string;
  description: string;
  amount: number;
  repaid: number;
  outstanding: number;
}

export interface PlayerChargesResponse {
  playerId: string;
  currency: string;
  outstanding: number;
  items: PlayerChargeItem[];
}

// ---------------------------------------------------------------------------------------------------------------------
// Staff accounts
// ---------------------------------------------------------------------------------------------------------------------

export type StaffLineKind =
  | 'SALARY'
  | 'BONUS'
  | 'DEDUCTION'
  /** An expense taken from his pay. */
  | 'EXPENSE'
  /** An expense for him that the academy bears: shown, never counted. */
  | 'ACADEMY_EXPENSE'
  /** Money he received. */
  | 'PAYMENT';

export interface StaffStatementLine {
  id: string;
  kind: StaffLineKind;
  /** When it was recorded. */
  date: string;
  /** The month a salary is for, YYYY-MM. */
  month: string | null;
  amount: number;
  /** What it did to the balance: + the academy owes him more, − less, 0 nothing. */
  effect: number;
  /** The balance after this line. */
  balance: number;
  note: string | null;
  paymentMethod: string | null;
  receiptNumber: string | null;
  recordedByName: string | null;
}

export interface StaffStatement {
  userId: string;
  name: string;
  role: TenantRole;
  currency: string;
  monthlySalary: number | null;
  /** Now, whatever the period: + the academy owes him, − he owes the academy. */
  balance: number;
  from: string | null;
  to: string | null;
  /** The balance before the first line of the period. */
  opening: number;
  closing: number;
  totals: { earned: number; deducted: number; expenses: number; received: number };
  /** Newest first. */
  lines: StaffStatementLine[];
}

/** A member of staff's own account, with the expenses he recorded for the academy. */
export interface MyAccountResponse {
  statement: StaffStatement;
  recordedExpenses: ExpenseItem[];
}

export interface StaffAccountItem {
  userId: string;
  name: string;
  role: TenantRole;
  isActive: boolean;
  monthlySalary: number | null;
  balance: number;
  /** The latest month whose salary was recorded, YYYY-MM. */
  lastSalaryMonth: string | null;
  lastPaidAt: string | null;
}

export interface StaffAccountsResponse {
  currency: string;
  /** The month it is now in the academy, YYYY-MM. */
  currentMonth: string;
  items: StaffAccountItem[];
}

export const StatementQuerySchema = z.object({
  from: DaySchema.optional(),
  to: DaySchema.optional(),
});
export type StatementQuery = z.infer<typeof StatementQuerySchema>;

export const SetStaffSalaryRequestSchema = z.object({
  /** Null: no fixed salary. */
  monthlySalary: PositiveAmountSchema.nullable(),
});
export type SetStaffSalaryRequest = z.infer<typeof SetStaffSalaryRequestSchema>;

/** Pay day: the month's salary (once a month), a bonus or a deduction, and the money handed over; any of them alone. */
export const PayStaffRequestSchema = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    salary: AmountSchema.default(0),
    bonus: AmountSchema.default(0),
    deduction: AmountSchema.default(0),
    paid: AmountSchema.default(0),
    paymentMethod: MethodSchema,
    note: z.string().trim().max(300).optional(),
    idempotencyKey: z.string().uuid(),
  })
  .refine((v) => v.salary > 0 || v.bonus > 0 || v.deduction > 0 || v.paid > 0, 'Nothing to record');
export type PayStaffRequest = z.input<typeof PayStaffRequestSchema>;

export const VoidStaffEntryRequestSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export type VoidStaffEntryRequest = z.infer<typeof VoidStaffEntryRequestSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// What people are told: stored in English, shown in the reader's language (like family-notifications.ts)
// ---------------------------------------------------------------------------------------------------------------------

const TITLES = {
  charged: 'Expense on your account',
  forYou: 'Expense recorded for you',
  pending: 'Expense waiting for approval',
  approved: 'Expense approved',
  rejected: 'Expense rejected',
  paid: 'Pay recorded',
  playerCharged: 'Expense on the player account',
} as const;

export const ACCOUNT_TITLES_AR: Record<string, string> = {
  [TITLES.charged]: 'مصروف اتسجل على حسابك',
  [TITLES.forYou]: 'مصروف اتسجل باسمك',
  [TITLES.pending]: 'مصروف مستني موافقتك',
  [TITLES.approved]: 'اتوافق على المصروف',
  [TITLES.rejected]: 'اترفض المصروف',
  [TITLES.paid]: 'اتسجل قبض ليك',
  [TITLES.playerCharged]: 'مصروف على حساب اللاعب',
};

const CURRENCY_AR: Record<string, string> = { EGP: 'ج.م', SAR: 'ر.س', AED: 'د.إ' };
const cur = (code: string | undefined) => CURRENCY_AR[code ?? ''] ?? code;

export const ACCOUNT_BODIES_AR: Array<[RegExp, (m: string[]) => string]> = [
  [
    /^(\S+) ([A-Z]{3}) was recorded on your account and is taken from your pay: (.+)$/s,
    (m) => `${m[1]} ${cur(m[2])} اتسجلوا على حسابك وهيتخصموا من قبضك: ${m[3]}`,
  ],
  [
    /^(\S+) ([A-Z]{3}) was spent for you, paid by the academy: (.+)$/s,
    (m) => `${m[1]} ${cur(m[2])} اتصرفوا عشانك، على حساب الأكاديمية: ${m[3]}`,
  ],
  [
    /^(.+) asks to record an expense of (\S+) ([A-Z]{3}): (.+)$/s,
    (m) => `${m[1]} عايز يسجل مصروف ${m[2]} ${cur(m[3])}: ${m[4]}`,
  ],
  [
    /^Your expense of (\S+) ([A-Z]{3}) was approved: (.+)$/s,
    (m) => `اتوافق على مصروفك بقيمة ${m[1]} ${cur(m[2])}: ${m[3]}`,
  ],
  [
    /^Your expense of (\S+) ([A-Z]{3}) was rejected: (.+)$/s,
    (m) => `اترفض مصروفك بقيمة ${m[1]} ${cur(m[2])}: ${m[3]}`,
  ],
  [
    /^(\S+) ([A-Z]{3}) was recorded as paid to you\.$/,
    (m) => `اتسجل إنك استلمت ${m[1]} ${cur(m[2])}.`,
  ],
  [
    /^(\S+) ([A-Z]{3}) is due from (.+) for: (.+)$/s,
    (m) => `مطلوب ${m[1]} ${cur(m[2])} من ${m[3]} مقابل: ${m[4]}`,
  ],
];

type Money = { amount: number; currency: string };
const sum = ({ amount, currency }: Money) => `${amount.toLocaleString('en-US')} ${currency}`;

export const accountNotifications = {
  charged: (v: Money & { notes: string }) => ({
    title: TITLES.charged,
    body: `${sum(v)} was recorded on your account and is taken from your pay: ${v.notes}`,
  }),
  forYou: (v: Money & { notes: string }) => ({
    title: TITLES.forYou,
    body: `${sum(v)} was spent for you, paid by the academy: ${v.notes}`,
  }),
  pending: (v: Money & { by: string; notes: string }) => ({
    title: TITLES.pending,
    body: `${v.by} asks to record an expense of ${sum(v)}: ${v.notes}`,
  }),
  approved: (v: Money & { notes: string }) => ({
    title: TITLES.approved,
    body: `Your expense of ${sum(v)} was approved: ${v.notes}`,
  }),
  rejected: (v: Money & { reason: string }) => ({
    title: TITLES.rejected,
    body: `Your expense of ${sum(v)} was rejected: ${v.reason}`,
  }),
  paid: (v: Money) => ({ title: TITLES.paid, body: `${sum(v)} was recorded as paid to you.` }),
  playerCharged: (v: Money & { playerName: string; notes: string }) => ({
    title: TITLES.playerCharged,
    body: `${sum(v)} is due from ${v.playerName} for: ${v.notes}`,
  }),
};
