import type { StaffLineKind, StaffStatement, StaffStatementLine } from '@academy/shared';
import { money } from '../../common/money';

type Amount = Parameters<typeof money>[0];

export interface StatementEntryRow {
  id: string;
  kind: 'SALARY' | 'BONUS' | 'DEDUCTION';
  amount: Amount;
  month: Date | null;
  note: string | null;
  createdAt: Date;
  recordedBy: { name: string } | null;
}

export interface StatementLedgerRow {
  id: string;
  type: string;
  chargedToPerson: boolean;
  amount: Amount;
  notes: string | null;
  paymentMethod: string;
  receiptNumber: string | null;
  createdAt: Date;
  recordedByUser: { name: string } | null;
}

/** What a line does to what the academy owes the person. */
const EFFECT: Record<StaffLineKind, -1 | 0 | 1> = {
  SALARY: 1,
  BONUS: 1,
  DEDUCTION: -1,
  EXPENSE: -1,
  ACADEMY_EXPENSE: 0,
  PAYMENT: -1,
};

/** Rows recorded in one go (pay day) read in this order: earned first, handed over last. */
const ORDER: StaffLineKind[] = [
  'SALARY',
  'BONUS',
  'DEDUCTION',
  'EXPENSE',
  'ACADEMY_EXPENSE',
  'PAYMENT',
];

/** Everything recorded for a member of staff, oldest first, with the running balance. */
export function staffLines(
  entries: StatementEntryRow[],
  ledger: StatementLedgerRow[],
): StaffStatementLine[] {
  const lines = [
    ...entries.map((e) => ({
      id: e.id,
      kind: e.kind as StaffLineKind,
      date: e.createdAt.toISOString(),
      month: e.month ? e.month.toISOString().slice(0, 7) : null,
      amount: money(e.amount),
      note: e.note,
      paymentMethod: null as string | null,
      receiptNumber: null as string | null,
      recordedByName: e.recordedBy?.name ?? null,
    })),
    ...ledger.map((t) => ({
      id: t.id,
      kind: (t.type === 'STAFF_PAYMENT'
        ? 'PAYMENT'
        : t.chargedToPerson
          ? 'EXPENSE'
          : 'ACADEMY_EXPENSE') as StaffLineKind,
      date: t.createdAt.toISOString(),
      month: null,
      amount: money(t.amount),
      note: t.notes,
      paymentMethod: t.paymentMethod,
      receiptNumber: t.receiptNumber,
      recordedByName: t.recordedByUser?.name ?? null,
    })),
  ].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) ||
      a.id.localeCompare(b.id),
  );
  let balance = 0;
  return lines.map((line) => {
    const effect = money(EFFECT[line.kind] * line.amount) + 0;
    balance = money(balance + effect);
    return { ...line, effect, balance };
  });
}

/** The part of the lines between two days (`dayOf` gives a line's day in the academy), with its totals. */
export function statementPeriod(
  lines: StaffStatementLine[],
  { from, to }: { from?: string; to?: string },
  dayOf: (iso: string) => string,
): Pick<StaffStatement, 'balance' | 'from' | 'to' | 'opening' | 'closing' | 'totals' | 'lines'> {
  const before = from ? lines.filter((l) => dayOf(l.date) < from) : [];
  const shown = lines.filter(
    (l) => (!from || dayOf(l.date) >= from) && (!to || dayOf(l.date) <= to),
  );
  const opening = before.at(-1)?.balance ?? 0;
  const sum = (...kinds: StaffLineKind[]) =>
    money(shown.filter((l) => kinds.includes(l.kind)).reduce((n, l) => n + l.amount, 0));
  return {
    balance: lines.at(-1)?.balance ?? 0,
    from: from ?? null,
    to: to ?? null,
    opening,
    closing: shown.at(-1)?.balance ?? opening,
    totals: {
      earned: sum('SALARY', 'BONUS'),
      deducted: sum('DEDUCTION'),
      expenses: sum('EXPENSE'),
      received: sum('PAYMENT'),
    },
    lines: [...shown].reverse(),
  };
}
