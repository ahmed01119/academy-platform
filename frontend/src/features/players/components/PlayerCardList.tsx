import React from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Phone } from 'lucide-react';
import type { PlayerSummary } from '@academy/shared';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { translateDataString } from '@/utils/data-translator';
import { playerStatusLabel } from '../player-profile';

/** The players as a list for phones, where the table would be cut off. The whole row opens the profile. */
export function PlayerCardList({
  players,
  locale,
}: {
  players: readonly PlayerSummary[];
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const Chevron = ar ? ChevronLeft : ChevronRight;
  return (
    <ul data-testid="player-cards" className="divide-y divide-(--border-subtle) md:hidden">
      {players.map((p) => {
        const phone = p.primaryGuardian?.phone;
        return (
          <li key={p.id} className="flex items-center gap-1 pe-2">
            <Link
              href={`/players/${p.id}`}
              className="flex min-w-0 flex-1 items-center gap-3 py-3 ps-4 active:bg-(--bg-surface-subtle)"
            >
              <span
                aria-hidden
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-(--badge-border) bg-(--badge-bg) text-sm font-bold text-(--accent-primary)"
              >
                {p.firstName.charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <bdi className="block truncate text-sm font-bold text-(--text-main)">
                  {p.firstName} {p.lastName}
                </bdi>
                <span className="mt-0.5 block truncate text-xs text-(--text-muted)">
                  {translateDataString(p.currentBranch?.name, locale) ||
                    (ar ? 'غير مقيد' : 'Unassigned')}
                  {p.dateOfBirth && ` • ${ar ? 'مواليد' : 'Born'} ${p.dateOfBirth.slice(0, 4)}`}
                </span>
              </span>
              <StatusBadge status={p.status} label={playerStatusLabel(p.status, locale)} />
              {!phone && <Chevron aria-hidden className="h-4 w-4 shrink-0 text-(--text-muted)" />}
            </Link>
            {phone && (
              <a
                href={`tel:${phone}`}
                aria-label={
                  ar
                    ? `اتصل بولي أمر ${p.firstName} ${p.lastName}`
                    : `Call the guardian of ${p.firstName} ${p.lastName}`
                }
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-(--accent-primary) hover:bg-(--bg-surface-subtle)"
              >
                <Phone aria-hidden className="h-4 w-4" />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
