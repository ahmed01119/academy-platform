import { describe, expect, it } from 'vitest';
import { readPay, suggestedSalary } from './staff-pay';

const typed = { balance: 0, salary: '', bonus: '', deduction: '', paidText: null };

describe('pay day', () => {
  it('suggests handing over all that is owed, after what he took', () => {
    // He took 300 on his account before pay day.
    expect(readPay({ ...typed, balance: -300, salary: '4000', bonus: '200' })).toEqual({
      due: 3900,
      after: 0,
      tooMuch: false,
      amounts: { salary: 4000, bonus: 200, deduction: 0, paid: 3900 },
    });
  });

  it('keeps the rest on the account when less is handed over', () => {
    expect(readPay({ ...typed, salary: '4000', paidText: '1500.5' }).after).toBe(2499.5);
    expect(readPay({ ...typed, salary: '4000', paidText: '' }).amounts?.paid).toBe(0);
    expect(readPay({ ...typed, salary: '4000', paidText: '0' }).after).toBe(4000);
  });

  it('refuses more than he is owed, a bad amount and nothing at all', () => {
    expect(readPay({ ...typed, salary: '100', paidText: '100.01' })).toMatchObject({
      tooMuch: true,
      amounts: null,
    });
    expect(readPay({ ...typed, salary: 'abc' }).amounts).toBeNull();
    expect(readPay(typed).amounts).toBeNull();
  });

  it('suggests the salary once a month', () => {
    const salary = { kind: 'SALARY', month: '2026-12' };
    const statement = { monthlySalary: 4000, lines: [salary] } as never;
    expect(suggestedSalary(statement, '2026-12')).toBe('');
    expect(suggestedSalary(statement, '2027-01')).toBe('4000');
    expect(suggestedSalary({ monthlySalary: null, lines: [] }, '2027-01')).toBe('');
  });
});
