'use client';

import React from 'react';
import Link from 'next/link';
import { UserCheck } from 'lucide-react';
import type { JoinRequestMatch, JoinRequestMatchReason } from '@academy/shared';

const REASONS: Record<JoinRequestMatchReason, { ar: string; en: string }> = {
  NATIONAL_ID: { ar: 'نفس الرقم القومي', en: 'same national ID' },
  NAME: { ar: 'نفس الاسم', en: 'same name' },
  PHONE: { ar: 'نفس الموبايل', en: 'same phone' },
};

/** No choice yet, a new player, or the id of a registered one. */
export type MatchChoice = '' | 'NEW' | (string & {});

/**
 * Asks the reviewer whether the applicant is a player the academy already registered (owner decision 2027-01-01), so
 * the approval does not make a second record. Nothing is chosen in advance: names and phones are shared in a family.
 */
export function RequestMatchPicker({
  matches,
  value,
  onChange,
  locale,
}: {
  matches: JoinRequestMatch[];
  value: MatchChoice;
  onChange: (next: MatchChoice) => void;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const option = 'flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs';
  const tone = (selected: boolean) =>
    selected
      ? 'border-(--accent-primary) bg-(--bg-surface)'
      : 'border-(--border-subtle) bg-(--bg-surface)';

  return (
    <fieldset
      data-testid="request-matches"
      className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3"
    >
      <legend className="sr-only">{ar ? 'هل اللاعب مسجل عندك؟' : 'Already registered?'}</legend>
      <p className="flex items-center gap-2 text-xs font-bold text-(--text-main)">
        <UserCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-500" />
        {ar
          ? 'اللاعب ده ممكن يكون مسجل عندك قبل كده. اختار:'
          : 'This player may already be registered. Choose:'}
      </p>
      {matches.map((m) => (
        <label key={m.playerId} className={`${option} ${tone(value === m.playerId)}`}>
          <input
            type="radio"
            name="request-match"
            checked={value === m.playerId}
            onChange={() => onChange(m.playerId)}
            className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
          />
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-(--text-main)">
              {ar ? 'اربطه بالملف الموجود: ' : 'Link to the registered player: '}
              <bdi>{m.playerName}</bdi>
            </span>
            <span className="mt-0.5 block text-(--text-muted)">
              {[
                m.reasons.map((r) => REASONS[r][locale]).join(ar ? ' و' : ', '),
                ar ? `مواليد ${m.birthYear}` : `born ${m.birthYear}`,
                m.branchName,
              ]
                .filter(Boolean)
                .join(' • ')}
            </span>
          </span>
          <Link
            href={`/players/${m.playerId}`}
            target="_blank"
            className="shrink-0 font-semibold text-(--accent-primary) hover:underline"
          >
            {ar ? 'افتح ملفه' : 'Open'}
          </Link>
        </label>
      ))}
      <label className={`${option} ${tone(value === 'NEW')}`}>
        <input
          type="radio"
          name="request-match"
          checked={value === 'NEW'}
          onChange={() => onChange('NEW')}
          className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
        />
        <span className="font-bold text-(--text-main)">
          {ar ? 'لأ، ده لاعب جديد' : 'No, this is a new player'}
        </span>
      </label>
    </fieldset>
  );
}
