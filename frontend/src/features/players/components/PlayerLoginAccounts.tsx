'use client';

import React from 'react';
import { KeyRound } from 'lucide-react';
import { InitialPasswordField } from '@/components/ui/InitialPasswordField';

export interface LoginAccountDraft {
  enabled: boolean;
  email: string;
  password: string;
}

export const EMPTY_LOGIN_ACCOUNT: LoginAccountDraft = { enabled: false, email: '', password: '' };

const INPUT =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors';
const LABEL = 'block text-xs font-semibold text-(--text-muted)';

interface PlayerLoginAccountsProps {
  player: LoginAccountDraft;
  guardian: LoginAccountDraft;
  onPlayerChange: (next: LoginAccountDraft) => void;
  onGuardianChange: (next: LoginAccountDraft) => void;
  locale: 'ar' | 'en';
  disabled?: boolean;
}

/**
 * Optional sign-in accounts created with a new player (owner decision 2026-11-28): the staff member types or generates
 * the first password, the API e-mails it, and it must be changed at the first sign-in.
 */
export function PlayerLoginAccounts({
  player,
  guardian,
  onPlayerChange,
  onGuardianChange,
  locale,
  disabled,
}: PlayerLoginAccountsProps) {
  const isAr = locale === 'ar';
  const rows: Array<{
    key: string;
    title: string;
    value: LoginAccountDraft;
    onChange: (next: LoginAccountDraft) => void;
  }> = [
    {
      key: 'player',
      title: isAr ? 'حساب دخول للاعب' : 'Sign-in account for the player',
      value: player,
      onChange: onPlayerChange,
    },
    {
      key: 'guardian',
      title: isAr ? 'حساب دخول لولي الأمر' : 'Sign-in account for the guardian',
      value: guardian,
      onChange: onGuardianChange,
    },
  ];

  return (
    <div className="rounded-2xl border border-(--border-subtle) bg-[var(--bg-surface)] p-6 shadow-sm space-y-4">
      <div className="flex items-center gap-2 border-b border-(--border-subtle) pb-3 text-sm font-bold text-(--text-main)">
        <KeyRound className="h-4 w-4 text-[var(--accent-primary)]" />
        <span>{isAr ? '4. حسابات الدخول (اختياري)' : '4. Sign-in accounts (optional)'}</span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {rows.map((row) => (
          <fieldset key={row.key} className="space-y-3" disabled={disabled}>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-(--text-main)">
              <input
                type="checkbox"
                checked={row.value.enabled}
                onChange={(e) => row.onChange({ ...row.value, enabled: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              {row.title}
            </label>
            {row.value.enabled && (
              <>
                <div className="space-y-1.5">
                  <label htmlFor={`login-${row.key}-email`} className={LABEL}>
                    {isAr ? 'البريد الإلكتروني' : 'E-mail'}
                  </label>
                  <input
                    id={`login-${row.key}-email`}
                    type="email"
                    required
                    dir="ltr"
                    value={row.value.email}
                    onChange={(e) => row.onChange({ ...row.value, email: e.target.value })}
                    placeholder="name@example.com"
                    className={INPUT}
                  />
                </div>
                <InitialPasswordField
                  value={row.value.password}
                  onChange={(password) => row.onChange({ ...row.value, password })}
                  labelClassName={LABEL}
                  inputClassName={INPUT}
                />
              </>
            )}
          </fieldset>
        ))}
      </div>
    </div>
  );
}
