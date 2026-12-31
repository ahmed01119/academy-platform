'use client';

import React, { useRef, useState } from 'react';
import type { StaffStatement } from '@academy/shared';
import { apiClient } from '@/api/client';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { saveAttempt, type SaveAttempt } from '@/features/attendance/quick-roster';
import { getErrorMessage } from '@/lib/http/api-error';
import { balanceText, type PayMethod } from '../expense-labels';
import { readOptionalAmount, readPay, suggestedSalary } from '../staff-pay';
import { AmountField, FIELD, Labelled, MethodField, PRIMARY, SECONDARY } from './fields';

/** Pay day: the month's salary, a bonus or a deduction, and what is handed over now (owner only). */
export function PayStaffModal({
  statement,
  currentMonth,
  isAr,
  currencyLabel,
  onClose,
  onPaid,
}: {
  statement: StaffStatement;
  /** The month it is in the academy, YYYY-MM. */
  currentMonth: string;
  isAr: boolean;
  currencyLabel: string;
  onClose: () => void;
  onPaid: (statement: StaffStatement) => void;
}) {
  const { toast } = useToast();
  const [month, setMonth] = useState(currentMonth);
  const [salary, setSalary] = useState(() => suggestedSalary(statement, currentMonth));
  const [bonus, setBonus] = useState('');
  const [deduction, setDeduction] = useState('');
  /** Null until it is typed: the whole of what he is owed is suggested. */
  const [paidText, setPaidText] = useState<string | null>(null);
  const [method, setMethod] = useState<PayMethod>('CASH');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const attempt = useRef<SaveAttempt | null>(null);

  const pay = readPay({ balance: statement.balance, salary, bonus, deduction, paidText });
  const isInvalid = (text: string) => readOptionalAmount(text) === null;
  const invalid = isAr ? 'اكتب مبلغ صحيح' : 'Not a valid amount';

  const save = async () => {
    if (!pay.amounts || isSaving) return;
    const body = {
      month,
      ...pay.amounts,
      paymentMethod: method,
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    attempt.current = saveAttempt(attempt.current, JSON.stringify(body), () => crypto.randomUUID());
    setIsSaving(true);
    try {
      const next = await apiClient.finance.payStaff(statement.userId, {
        ...body,
        idempotencyKey: attempt.current.key,
      });
      toast.success(isAr ? 'القبض اتسجل' : 'Pay recorded');
      onPaid(next);
    } catch (err) {
      toast.error(getErrorMessage(err, isAr ? 'تعذر تسجيل القبض' : 'Could not record the pay'));
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={() => (isSaving ? undefined : onClose())}
      title={isAr ? `قبض ${statement.name}` : `Pay ${statement.name}`}
      description={`${balanceText(statement.balance, isAr)}: ${Math.abs(statement.balance).toLocaleString()} ${currencyLabel}`}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isSaving} className={SECONDARY}>
            {isAr ? 'رجوع' : 'Back'}
          </button>
          <button
            type="submit"
            form="pay-staff-form"
            disabled={!pay.amounts || isSaving}
            className={PRIMARY}
          >
            {isSaving ? (isAr ? 'بيتسجل...' : 'Saving...') : isAr ? 'سجّل القبض' : 'Record pay'}
          </button>
        </div>
      }
    >
      <form
        id="pay-staff-form"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Labelled label={isAr ? 'عن شهر' : 'For the month'}>
            {(id) => (
              <input
                id={id}
                type="month"
                required
                max={currentMonth}
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setSalary(suggestedSalary(statement, e.target.value));
                }}
                className={FIELD}
              />
            )}
          </Labelled>
          <AmountField
            label={isAr ? 'المرتب' : 'Salary'}
            value={salary}
            onChange={setSalary}
            currencyLabel={currencyLabel}
            hint={
              isAr
                ? 'مرة واحدة لكل شهر. سيبه فاضي لو اتسجل.'
                : 'Once a month. Leave empty if recorded.'
            }
            error={isInvalid(salary) ? invalid : undefined}
          />
          <AmountField
            label={isAr ? 'مكافأة (اختياري)' : 'Bonus (optional)'}
            value={bonus}
            onChange={setBonus}
            currencyLabel={currencyLabel}
            error={isInvalid(bonus) ? invalid : undefined}
          />
          <AmountField
            label={isAr ? 'خصم (اختياري)' : 'Deduction (optional)'}
            value={deduction}
            onChange={setDeduction}
            currencyLabel={currencyLabel}
            error={isInvalid(deduction) ? invalid : undefined}
          />
          <AmountField
            label={isAr ? 'هيستلم دلوقتي' : 'Handed over now'}
            value={paidText ?? (pay.due > 0 ? String(pay.due) : '')}
            onChange={setPaidText}
            currencyLabel={currencyLabel}
            hint={
              isAr
                ? `المستحق ليه: ${Math.max(0, pay.due).toLocaleString()}`
                : `Owed to him: ${Math.max(0, pay.due).toLocaleString()}`
            }
            error={
              paidText !== null && isInvalid(paidText)
                ? invalid
                : pay.tooMuch
                  ? isAr
                    ? 'أكتر من المستحق ليه. لو سلفة، سجّلها مصروف على حسابه.'
                    : 'More than he is owed. Record an advance as an expense on his account.'
                  : undefined
            }
          />
          <MethodField value={method} onChange={setMethod} isAr={isAr} />
        </div>
        <Labelled label={isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'}>
          {(id) => (
            <input
              id={id}
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={FIELD}
            />
          )}
        </Labelled>
        <p role="status" className="rounded-xl bg-(--bg-surface-subtle) p-3 text-xs font-semibold">
          {isAr ? 'بعد التسجيل: ' : 'Afterwards: '}
          {balanceText(pay.after, isAr)}
          {pay.after !== 0 && ` ${Math.abs(pay.after).toLocaleString()} ${currencyLabel}`}
        </p>
      </form>
    </Modal>
  );
}
