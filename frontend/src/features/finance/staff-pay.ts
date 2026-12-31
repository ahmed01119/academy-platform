import type { StaffStatement } from '@academy/shared';
import { parseAmount } from '@/features/attendance/quick-roster';

/** Empty or zero is nothing; null when it is not an amount. */
export function readOptionalAmount(text: string): number | null {
  return /^[0٠]*$/.test(text.trim()) ? 0 : parseAmount(text);
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The agreed salary, unless that month's was already recorded. */
export function suggestedSalary(
  statement: Pick<StaffStatement, 'monthlySalary' | 'lines'>,
  month: string,
): string {
  const isRecorded = statement.lines.some((l) => l.kind === 'SALARY' && l.month === month);
  return statement.monthlySalary && !isRecorded ? String(statement.monthlySalary) : '';
}

export interface PayPreview {
  /** What he is owed once the salary, bonus and deduction are counted. */
  due: number;
  /** The balance after the money is handed over. */
  after: number;
  tooMuch: boolean;
  /** What to send; null while something is not a valid amount, too much, or there is nothing to record. */
  amounts: { salary: number; bonus: number; deduction: number; paid: number } | null;
}

/** What pay day comes to while it is typed. `paidText` null: all that is owed is handed over. */
export function readPay(v: {
  balance: number;
  salary: string;
  bonus: string;
  deduction: string;
  paidText: string | null;
}): PayPreview {
  const salary = readOptionalAmount(v.salary);
  const bonus = readOptionalAmount(v.bonus);
  const deduction = readOptionalAmount(v.deduction);
  const due = round(v.balance + (salary ?? 0) + (bonus ?? 0) - (deduction ?? 0));
  const paid = v.paidText === null ? Math.max(0, due) : readOptionalAmount(v.paidText);
  const tooMuch = (paid ?? 0) > Math.max(0, due);
  const isValid =
    salary !== null && bonus !== null && deduction !== null && paid !== null && !tooMuch;
  return {
    due,
    after: round(due - (paid ?? 0)),
    tooMuch,
    amounts:
      isValid && salary + bonus + deduction + paid > 0 ? { salary, bonus, deduction, paid } : null,
  };
}
