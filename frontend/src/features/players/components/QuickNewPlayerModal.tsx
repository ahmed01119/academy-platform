'use client';

import React, { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { PlayerProfileFields } from './PlayerProfileFields';
import {
  EMPTY_PLAYER_PROFILE,
  validatePlayerProfileFields,
  type PlayerProfileFieldValues,
} from '../player-profile-fields';

const FIELD =
  'w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2 text-xs text-(--text-main) focus:border-(--accent-primary) focus:outline-none transition-colors';

export interface QuickNewPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  locale: 'ar' | 'en';
  /** Groups to choose from; with one group (a group page) the choice is not shown. */
  groups: Array<{ id: string; name: string }>;
  defaultGroupId?: string;
  /** Saves the player; throws with a message to show. */
  onSubmit: (values: PlayerProfileFieldValues, groupId: string) => Promise<void>;
  idPrefix?: string;
  /** Extra fields of the page that opens the form, shown after the player's own. */
  children?: React.ReactNode;
}

/**
 * Registers a new player and puts him in a group in one step (owner decision 2026-12-28), with the same fields as every
 * player form: from quick attendance (where he is then marked present) and from a group page.
 */
export function QuickNewPlayerModal(props: QuickNewPlayerModalProps) {
  // The form lives only while the window is open, so each opening starts empty and nothing the page does behind it
  // (a reload when the phone returns to the tab, a scanned card) resets the chosen group or the typed fields.
  return props.isOpen ? <QuickNewPlayerForm {...props} /> : null;
}

function QuickNewPlayerForm({
  isOpen,
  onClose,
  locale,
  groups,
  defaultGroupId,
  onSubmit,
  idPrefix = 'quick-player',
  children,
}: QuickNewPlayerModalProps) {
  const isAr = locale === 'ar';
  const [values, setValues] = useState<PlayerProfileFieldValues>(EMPTY_PLAYER_PROFILE);
  const [groupId, setGroupId] = useState(
    defaultGroupId ?? (groups.length === 1 ? groups[0]!.id : ''),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validatePlayerProfileFields(values, locale);
    if (problem) {
      setError(problem);
      return;
    }
    if (!groupId) {
      setError(isAr ? 'اختار مجموعة اللاعب' : "Choose the player's group");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(values, groupId);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : isAr
            ? 'تعذر تسجيل اللاعب'
            : 'Could not register the player',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      size="lg"
      title={
        <span className="flex items-center gap-2">
          <UserPlus aria-hidden="true" className="h-5 w-5 text-(--accent-primary)" />
          {isAr ? 'لاعب جديد' : 'New player'}
        </span>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-500"
          >
            {error}
          </div>
        )}

        {groups.length > 1 && (
          <div>
            <label
              htmlFor={`${idPrefix}-group`}
              className="block text-xs font-semibold text-(--text-muted) mb-1"
            >
              {isAr ? 'المجموعة' : 'Group'} *
            </label>
            <select
              id={`${idPrefix}-group`}
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              disabled={saving}
              className={FIELD}
            >
              <option value="">{isAr ? 'اختار المجموعة' : 'Choose a group'}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <PlayerProfileFields
          values={values}
          onChange={(patch) => setValues((prev) => ({ ...prev, ...patch }))}
          locale={locale}
          idPrefix={idPrefix}
          tone="modal"
          hideSensitive
          disabled={saving}
        />

        {children}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-(--border-subtle)">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-4 py-2 text-xs font-medium text-(--text-muted) hover:text-(--text-main) transition-colors cursor-pointer disabled:opacity-50"
          >
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="submit"
            id={`${idPrefix}-submit`}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-(--accent-primary) text-(--accent-primary-fg) px-5 py-2 text-xs font-semibold shadow hover:brightness-110 disabled:opacity-50 cursor-pointer"
          >
            <UserPlus aria-hidden="true" className="h-4 w-4" />
            {saving
              ? isAr
                ? 'جارٍ الحفظ...'
                : 'Saving...'
              : isAr
                ? 'تسجيل اللاعب'
                : 'Register player'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
