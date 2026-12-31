'use client';

import React, { useState } from 'react';
import { Check, Copy, UserPlus } from 'lucide-react';
import type { CreatedAccountResult } from '@academy/shared';
import {
  InitialPasswordField,
  generateInitialPassword,
  isInitialPasswordValid,
} from '@/components/ui/InitialPasswordField';
import { ApiError, getErrorMessage } from '@/lib/http/api-error';
import { playersApi } from '../api';

const INPUT =
  'w-full rounded-lg border border-(--border-subtle) bg-(--bg-surface) px-3 py-2 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none';

interface CreateAccountButtonProps {
  playerId: string;
  /** The guardian who gets the account; the player when absent. */
  guardian?: { id: string; email?: string | null };
  locale: 'ar' | 'en';
  /** After an account was created and the person closed its details. */
  onDone: () => void;
}

/**
 * Gives a player (or guardian) registered without an e-mail a sign-in account on the same record (owner decision
 * 2027-01-01). The password is e-mailed, and shown here too when the e-mail did not go out.
 */
export function CreateAccountButton({
  playerId,
  guardian,
  locale,
  onDone,
}: CreateAccountButtonProps) {
  const ar = locale === 'ar';
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAccountResult | null>(null);
  const [copied, setCopied] = useState(false);
  const inputId = `account-email-${guardian?.id ?? playerId}`;

  const open = () => {
    setEmail(guardian?.email ?? '');
    setPassword(generateInitialPassword());
    setError(null);
    setIsOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isInitialPasswordValid(password)) {
      setError(
        ar
          ? 'كلمة المرور لازم تكون 8 حروف أو أكتر، وفيها حرف كبير وصغير ورقم ورمز.'
          : 'The password needs 8+ characters with upper and lower case, a number and a symbol.',
      );
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      setCreated(
        await playersApi.createAccount(playerId, {
          email: email.trim(),
          password,
          guardianId: guardian?.id,
        }),
      );
    } catch (err: unknown) {
      setError(
        err instanceof ApiError && err.code === 'EMAIL_ALREADY_EXISTS'
          ? guardian
            ? ar
              ? 'الإيميل ده ليه حساب قبل كده. استخدم «رمز ربط لولي الأمر»، وهو يكتبه من حسابه.'
              : 'This e-mail already has an account. Use the guardian link code; they enter it from their account.'
            : ar
              ? 'الإيميل ده ليه حساب قبل كده. اكتب إيميل تاني للاعب.'
              : 'This e-mail already has an account. Use another e-mail for the player.'
          : getErrorMessage(err, ar ? 'مقدرناش نعمل الحساب' : 'Could not create the account'),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/login\n${created?.email}\n${password}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (created) {
    return (
      <div
        role="status"
        className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-(--text-main)"
      >
        <p className="font-bold">
          {created.emailDelivered
            ? ar
              ? 'الحساب اتعمل، وبعتنا بيانات الدخول على الإيميل.'
              : 'The account is ready and its sign-in details were e-mailed.'
            : ar
              ? 'الحساب اتعمل، بس الإيميل موصلش. ابعت البيانات دي بنفسك:'
              : 'The account is ready, but the e-mail did not go out. Send these details yourself:'}
        </p>
        {!created.emailDelivered && (
          <div dir="ltr" className="space-y-0.5 break-all text-start font-mono">
            <div>{created.email}</div>
            <div>{password}</div>
          </div>
        )}
        <div className="flex gap-2">
          {!created.emailDelivered && (
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex items-center gap-1 rounded-lg border border-(--border-subtle) px-2.5 py-1.5 font-semibold"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {ar ? 'نسخ' : 'Copy'}
            </button>
          )}
          <button
            type="button"
            onClick={onDone}
            className="rounded-lg bg-(--accent-primary) px-3 py-1.5 font-bold text-(--accent-primary-fg)"
          >
            {ar ? 'تمام' : 'Done'}
          </button>
        </div>
      </div>
    );
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={open}
        className="inline-flex items-center gap-1.5 rounded-lg border border-(--border-subtle) px-2.5 py-1.5 text-[11px] font-semibold text-(--text-main) hover:bg-(--bg-surface)"
      >
        <UserPlus aria-hidden="true" className="h-3.5 w-3.5 text-(--accent-primary)" />
        {guardian
          ? ar
            ? 'إنشاء حساب دخول لولي الأمر'
            : 'Create a guardian account'
          : ar
            ? 'إنشاء حساب دخول للاعب'
            : 'Create a player account'}
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      className="space-y-3 rounded-lg border border-(--border-subtle) bg-(--bg-surface-subtle) p-3"
    >
      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-xs font-semibold text-(--text-main)">
          {guardian
            ? ar
              ? 'إيميل ولي الأمر'
              : "Guardian's e-mail"
            : ar
              ? 'إيميل اللاعب'
              : "Player's e-mail"}
        </label>
        <input
          id={inputId}
          type="email"
          required
          dir="ltr"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
          className={INPUT}
        />
      </div>
      <InitialPasswordField value={password} onChange={setPassword} inputClassName={INPUT} />
      {error && (
        <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={isSaving}
          className="rounded-lg bg-(--accent-primary) px-3 py-1.5 text-xs font-bold text-(--accent-primary-fg) disabled:opacity-50"
        >
          {isSaving ? (ar ? 'جارٍ الإنشاء...' : 'Creating...') : ar ? 'إنشاء الحساب' : 'Create'}
        </button>
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          disabled={isSaving}
          className="rounded-lg border border-(--border-subtle) px-3 py-1.5 text-xs font-semibold text-(--text-muted)"
        >
          {ar ? 'إلغاء' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}
