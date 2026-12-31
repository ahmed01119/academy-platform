import { describe, expect, it } from 'vitest';
import {
  staffLines,
  statementPeriod,
  type StatementEntryRow,
  type StatementLedgerRow,
} from './staff-statement';

const entry = (
  id: string,
  kind: StatementEntryRow['kind'],
  amount: number,
  at: string,
): StatementEntryRow => ({
  id,
  kind,
  amount,
  month: kind === 'SALARY' ? new Date('2026-12-01T00:00:00Z') : null,
  note: null,
  createdAt: new Date(at),
  recordedBy: { name: 'Owner' },
});
const ledger = (
  id: string,
  type: string,
  amount: number,
  at: string,
  chargedToPerson = false,
): StatementLedgerRow => ({
  id,
  type,
  chargedToPerson,
  amount,
  notes: null,
  paymentMethod: 'CASH',
  receiptNumber: null,
  createdAt: new Date(at),
  recordedByUser: null,
});
const day = (iso: string) => iso.slice(0, 10);

const LINES = staffLines(
  [
    entry('s', 'SALARY', 5000, '2026-12-28T10:00:00Z'),
    entry('b', 'BONUS', 250.5, '2026-12-28T10:00:00Z'),
    entry('d', 'DEDUCTION', 100, '2026-12-28T10:00:00Z'),
  ],
  [
    ledger('p', 'STAFF_PAYMENT', 4900, '2026-12-28T10:00:00Z'),
    ledger('advance', 'SESSION_EXPENSE', 200, '2026-12-10T10:00:00Z', true),
    ledger('ball', 'SESSION_EXPENSE', 350, '2026-12-11T10:00:00Z'),
  ],
);

describe('staff statement (owner decision 2026-12-31)', () => {
  it('takes an expense on his account from his pay; one the academy bears only shows', () => {
    expect(LINES.map((l) => [l.kind, l.effect, l.balance])).toEqual([
      ['EXPENSE', -200, -200],
      ['ACADEMY_EXPENSE', 0, -200],
      ['SALARY', 5000, 4800],
      ['BONUS', 250.5, 5050.5],
      ['DEDUCTION', -100, 4950.5],
      ['PAYMENT', -4900, 50.5],
    ]);
  });

  it('a period starts from the balance before it and keeps the balance of today', () => {
    const p = statementPeriod(LINES, { from: '2026-12-11', to: '2026-12-11' }, day);
    expect(p).toMatchObject({ opening: -200, closing: -200, balance: 50.5 });
    expect(p.lines.map((l) => l.id)).toEqual(['ball']);
    const all = statementPeriod(LINES, {}, day);
    expect(all.totals).toEqual({ earned: 5250.5, deducted: 100, expenses: 200, received: 4900 });
    expect(all.lines[0]!.kind).toBe('PAYMENT');
    expect(all).toMatchObject({ opening: 0, closing: 50.5 });
  });

  it('is empty for someone with nothing recorded', () => {
    expect(statementPeriod(staffLines([], []), {}, day)).toMatchObject({ balance: 0, lines: [] });
  });
});
