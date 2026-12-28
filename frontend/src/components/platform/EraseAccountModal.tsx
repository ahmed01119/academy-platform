'use client';

import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { PlatformUserItem } from '@academy/shared';
import { Modal } from '@/components/ui/Modal';

export interface EraseAccountModalProps {
  user: PlatformUserItem | null;
  locale: 'ar' | 'en';
  onClose: () => void;
  /** Erases the account; throws with a message to show. */
  onConfirm: (user: PlatformUserItem, reason: string, confirmEmail: string) => Promise<void>;
}

const FIELD =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2 text-sm text-(--text-main) focus:border-rose-500 focus:outline-none';

/**
 * Erases an account for good (platform owner only, owner decision 2026-12-28). The account's e-mail must be typed again
 * and a reason given; the person's data is wiped, the history kept, and it cannot be undone.
 */
export function EraseAccountModal({ user, locale, onClose, onConfirm }: EraseAccountModalProps) {
  const isAr = locale === 'ar';
  const [confirmEmail, setConfirmEmail] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setConfirmEmail('');
    setReason('');
    setError(null);
  }, [user]);

  if (!user) return null;
  const emailMatches = confirmEmail.trim().toLowerCase() === user.email.toLowerCase();
  const canSubmit = emailMatches && reason.trim().length >= 3 && !busy;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(user, reason.trim(), confirmEmail.trim());
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : isAr
            ? 'تعذر مسح الحساب'
            : 'Could not erase the account',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={busy ? () => {} : onClose}
      size="md"
      title={
        <span className="flex items-center gap-2 text-rose-600">
          <Trash2 aria-hidden="true" className="h-5 w-5" />
          {isAr ? 'مسح الحساب نهائياً' : 'Erase account for good'}
        </span>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-(--text-main) space-y-1.5">
          <p className="font-bold">{user.name}</p>
          <p className="font-mono text-(--text-muted)">{user.email}</p>
          <ul className="list-disc ps-4 space-y-0.5 text-(--text-muted)">
            <li>
              {isAr
                ? 'الاسم والإيميل والتليفون وكلمة المرور هيتمسحوا، والحساب مش هيقدر يدخل تاني.'
                : 'Name, e-mail, phone and password are wiped; the account can never sign in again.'}
            </li>
            <li>
              {isAr
                ? 'هيتشال من كل الأكاديميات والمجموعات، والإيميل يرجع متاح لحساب جديد.'
                : 'Removed from every academy and group; the e-mail can be used for a new account.'}
            </li>
            <li>
              {isAr
                ? 'الحضور والمدفوعات والسجلات القديمة بتفضل، باسم "حساب محذوف".'
                : 'Attendance, payments and history stay, shown as "deleted account".'}
            </li>
            <li className="font-bold text-rose-600">
              {isAr ? 'العملية دي مش بترجع.' : 'This cannot be undone.'}
            </li>
          </ul>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-500"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="erase-confirm-email"
            className="block text-xs font-semibold text-(--text-muted) mb-1"
          >
            {isAr ? 'اكتب إيميل الحساب للتأكيد' : "Type the account's e-mail to confirm"}
          </label>
          <input
            id="erase-confirm-email"
            type="email"
            autoComplete="off"
            dir="ltr"
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            disabled={busy}
            className={FIELD}
          />
        </div>
        <div>
          <label
            htmlFor="erase-reason"
            className="block text-xs font-semibold text-(--text-muted) mb-1"
          >
            {isAr ? 'السبب' : 'Reason'}
          </label>
          <textarea
            id="erase-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
            className={FIELD}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-(--border-subtle)">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-(--border-subtle) px-4 py-2 text-xs font-semibold text-(--text-main) disabled:opacity-50"
          >
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="submit"
            id="btn-confirm-erase"
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            {busy
              ? isAr
                ? 'جارٍ المسح...'
                : 'Erasing...'
              : isAr
                ? 'امسح الحساب'
                : 'Erase account'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
