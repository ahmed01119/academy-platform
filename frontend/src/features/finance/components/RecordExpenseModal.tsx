'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EXPENSE_PARTIES,
  EXPENSE_PARTY_ROLE,
  isStaffParty,
  type ExpenseItem,
  type ExpenseParty,
  type QuickRosterResponse,
} from '@academy/shared';
import { apiClient } from '@/api/client';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import {
  matchesSearch,
  parseAmount,
  saveAttempt,
  type SaveAttempt,
} from '@/features/attendance/quick-roster';
import { getErrorMessage } from '@/lib/http/api-error';
import { partyLabel, type PayMethod } from '../expense-labels';
import { AmountField, FIELD, Labelled, MethodField, PRIMARY, SECONDARY } from './fields';

export type ExpensePeople = Pick<
  QuickRosterResponse,
  'players' | 'branches' | 'staff' | 'expenses'
>;

interface RecordExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  people: ExpensePeople;
  isAr: boolean;
  currencyLabel: string;
  onRecorded: (expense: ExpenseItem) => void;
}

const PLAYERS_SHOWN = 8;

/**
 * An expense and who it is for (owner decisions 2026-12-31). A player's becomes his debt; for staff, whoever records it
 * chooses whether it comes out of their pay. A coach's waits for the owner's approval.
 */
export function RecordExpenseModal(props: RecordExpenseModalProps) {
  // A new form every time it opens.
  return props.isOpen ? <ExpenseForm {...props} /> : null;
}

function ExpenseForm({
  isOpen,
  onClose,
  people,
  isAr,
  currencyLabel,
  onRecorded,
}: RecordExpenseModalProps) {
  const { toast } = useToast();
  const [party, setParty] = useState<ExpenseParty | null>(null);
  const [personId, setPersonId] = useState('');
  const [search, setSearch] = useState('');
  const [charged, setCharged] = useState<boolean | null>(null);
  const [amountText, setAmountText] = useState('');
  const [notes, setNotes] = useState('');
  const [method, setMethod] = useState<PayMethod>('CASH');
  const [branchId, setBranchId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const attempt = useRef<SaveAttempt | null>(null);

  const staff = useMemo(
    () =>
      party && isStaffParty(party)
        ? (people.staff ?? []).filter((s) => s.role === EXPENSE_PARTY_ROLE[party])
        : [],
    [party, people.staff],
  );
  // One owner, usually: nothing to choose.
  useEffect(() => {
    if (staff.length === 1) setPersonId(staff[0]!.userId);
  }, [staff]);

  const players = people.players.filter((p) => matchesSearch(p.name, search));
  const chosenPlayer = people.players.find((p) => p.id === personId);
  const amount = parseAmount(amountText);
  const isStaff = party !== null && isStaffParty(party);
  const isReady =
    party !== null &&
    amount !== null &&
    notes.trim().length >= 2 &&
    (party === 'GENERAL' || personId !== '') &&
    (!isStaff || charged !== null);

  const choose = (next: ExpenseParty) => {
    setParty(next);
    setPersonId('');
    setSearch('');
    setCharged(null);
  };

  const save = async () => {
    if (!isReady || isSaving) return;
    const body = {
      party,
      amount,
      notes: notes.trim(),
      paymentMethod: method,
      ...(branchId ? { branchId } : {}),
      ...(party === 'PLAYER' ? { playerId: personId } : {}),
      ...(isStaff ? { staffUserId: personId, chargedToPerson: charged! } : {}),
    };
    attempt.current = saveAttempt(attempt.current, JSON.stringify(body), () => crypto.randomUUID());
    setIsSaving(true);
    try {
      const expense = await apiClient.finance.recordExpense({
        ...body,
        idempotencyKey: attempt.current.key,
      });
      toast.success(
        expense.status === 'PENDING'
          ? isAr
            ? 'الطلب اتبعت، وهيتحسب لما صاحب الأكاديمية يوافق'
            : 'Sent: it counts once the owner approves it'
          : isAr
            ? 'المصروف اتسجل'
            : 'Expense recorded',
      );
      onRecorded(expense);
      onClose();
    } catch (err) {
      toast.error(
        getErrorMessage(err, isAr ? 'تعذر تسجيل المصروف' : 'Could not record the expense'),
      );
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => (isSaving ? undefined : onClose())}
      size="md"
      title={isAr ? 'تسجيل مصروف' : 'Record an expense'}
      description={
        people.expenses === 'NEEDS_APPROVAL'
          ? isAr
            ? 'المصروف هيروح لصاحب الأكاديمية يوافق عليه الأول.'
            : 'The academy owner approves it first.'
          : undefined
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isSaving} className={SECONDARY}>
            {isAr ? 'رجوع' : 'Back'}
          </button>
          <button
            type="submit"
            form="record-expense-form"
            disabled={!isReady || isSaving}
            className={PRIMARY}
          >
            {isSaving
              ? isAr
                ? 'بيتسجل...'
                : 'Saving...'
              : people.expenses === 'NEEDS_APPROVAL'
                ? isAr
                  ? 'ابعت للموافقة'
                  : 'Send for approval'
                : isAr
                  ? 'سجّل المصروف'
                  : 'Record expense'}
          </button>
        </div>
      }
    >
      <form
        id="record-expense-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold text-(--text-muted)">
            {isAr ? 'المصروف ده يخص مين؟' : 'Who is it for?'}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {[...EXPENSE_PARTIES.slice(1), 'GENERAL' as const].map((p) => (
              <Choice key={p} name="party" checked={party === p} onChoose={() => choose(p)}>
                {partyLabel(p, isAr)}
              </Choice>
            ))}
          </div>
        </fieldset>

        {party === 'PLAYER' && (
          <Labelled
            label={isAr ? 'اللاعب' : 'Player'}
            hint={
              isAr
                ? 'المبلغ هيبقى مطلوب من اللاعب لحد ما يدفعه، وولي أمره هيوصله إشعار.'
                : 'He owes the amount until he pays it, and his guardian is notified.'
            }
          >
            {(id) =>
              chosenPlayer ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-(--accent-primary) px-3 py-2 text-sm font-bold text-(--text-main)">
                  {chosenPlayer.name}
                  <button
                    type="button"
                    id={id}
                    onClick={() => setPersonId('')}
                    className="text-xs font-semibold text-(--accent-primary)"
                  >
                    {isAr ? 'تغيير' : 'Change'}
                  </button>
                </div>
              ) : (
                <>
                  <input
                    id={id}
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={isAr ? 'اكتب اسم اللاعب' : 'Type the player name'}
                    className={FIELD}
                  />
                  <ul className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-(--border-subtle) divide-y divide-(--border-subtle)">
                    {players.slice(0, PLAYERS_SHOWN).map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => setPersonId(p.id)}
                          className="w-full px-3 py-2 text-start text-sm text-(--text-main) hover:bg-(--bg-surface-subtle)"
                        >
                          {p.name}
                        </button>
                      </li>
                    ))}
                    {players.length === 0 && (
                      <li className="px-3 py-2 text-xs text-(--text-muted)">
                        {isAr ? 'مفيش لاعب بالاسم ده' : 'No player matches'}
                      </li>
                    )}
                    {players.length > PLAYERS_SHOWN && (
                      <li className="px-3 py-2 text-[11px] text-(--text-muted)">
                        {isAr
                          ? `و${players.length - PLAYERS_SHOWN} كمان: اكتب الاسم`
                          : `${players.length - PLAYERS_SHOWN} more: type the name`}
                      </li>
                    )}
                  </ul>
                </>
              )
            }
          </Labelled>
        )}

        {isStaff && (
          <>
            <Labelled label={partyLabel(party, isAr)}>
              {(id) => (
                <select
                  id={id}
                  value={personId}
                  onChange={(e) => setPersonId(e.target.value)}
                  className={FIELD}
                >
                  <option value="">
                    {staff.length === 0
                      ? isAr
                        ? 'مفيش حد مسجل'
                        : 'Nobody registered'
                      : isAr
                        ? 'اختار الاسم'
                        : 'Choose the name'}
                  </option>
                  {staff.map((s) => (
                    <option key={s.userId} value={s.userId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Labelled>
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold text-(--text-muted)">
                {isAr ? 'على حساب مين؟' : 'Who pays for it?'}
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <Choice name="charged" checked={charged === true} onChoose={() => setCharged(true)}>
                  {isAr ? 'عليه، يتخصم من قبضه' : 'He does: taken from his pay'}
                </Choice>
                <Choice
                  name="charged"
                  checked={charged === false}
                  onChoose={() => setCharged(false)}
                >
                  {isAr ? 'على الأكاديمية' : 'The academy'}
                </Choice>
              </div>
            </fieldset>
          </>
        )}

        {party && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <AmountField
                label={isAr ? 'المبلغ' : 'Amount'}
                value={amountText}
                onChange={setAmountText}
                currencyLabel={currencyLabel}
                error={
                  amountText.trim() !== '' && amount === null
                    ? isAr
                      ? 'اكتب مبلغ صحيح'
                      : 'Not a valid amount'
                    : undefined
                }
              />
              <MethodField value={method} onChange={setMethod} isAr={isAr} />
            </div>
            <Labelled label={isAr ? 'اتصرف في إيه؟' : 'What was it spent on?'}>
              {(id) => (
                <input
                  id={id}
                  type="text"
                  value={notes}
                  maxLength={500}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isAr ? 'مثلًا: طقم تمرين، مواصلات، مياه' : 'e.g. kit, transport'}
                  className={FIELD}
                />
              )}
            </Labelled>
            {people.branches.length > 1 && party !== 'PLAYER' && (
              <Labelled label={isAr ? 'الفرع (اختياري)' : 'Branch (optional)'}>
                {(id) => (
                  <select
                    id={id}
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className={FIELD}
                  >
                    <option value="">{isAr ? 'تلقائي' : 'Automatic'}</option>
                    {people.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </Labelled>
            )}
          </>
        )}
      </form>
    </Modal>
  );
}

function Choice({
  name,
  checked,
  onChoose,
  children,
}: {
  name: string;
  checked: boolean;
  onChoose: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`cursor-pointer rounded-xl border px-3 py-2 text-center text-xs font-bold transition-colors has-focus-visible:ring-2 has-focus-visible:ring-(--accent-primary) ${
        checked
          ? 'border-(--accent-primary) bg-(--accent-primary) text-(--accent-primary-fg)'
          : 'border-(--border-subtle) bg-(--bg-surface-subtle) text-(--text-main) hover:border-(--accent-primary)'
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onChoose} className="sr-only" />
      {children}
    </label>
  );
}
