'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Phone, UserMinus } from 'lucide-react';
import type { AtRiskPlayer } from '@academy/shared';
import { useAcademyCurrency } from '@/hooks/useAcademyCurrency';
import { getErrorMessage } from '@/lib/http/api-error';
import { reportsApi } from '../api';

interface AtRiskPlayersProps {
  isAr: boolean;
  branchId?: string;
  /** Rows shown before "show all". */
  initialRows?: number;
}

/** «مرتين», «3 مرات», «11 مرة». */
function timesAr(n: number): string {
  if (n === 2) return 'مرتين';
  return `${n} ${n >= 3 && n <= 10 ? 'مرات' : 'مرة'}`;
}

function daysAr(n: number): string {
  return `${n} ${n >= 3 && n <= 10 ? 'أيام' : 'يوم'}`;
}

/**
 * Who may leave the academy (owner request 2026-12-31): players who missed their last trainings in a row or stopped
 * paying, with a button to call. Nothing is shown when there is nobody, so the page stays quiet on a good week.
 */
export function AtRiskPlayers({ isAr, branchId, initialRows = 5 }: AtRiskPlayersProps) {
  const { label: currencyLabel } = useAcademyCurrency();
  const [players, setPlayers] = useState<AtRiskPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    reportsApi
      .getAtRiskPlayers(branchId)
      .then((res) => {
        if (!cancelled) setPlayers(res.players);
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setError(
            getErrorMessage(err, isAr ? 'تعذر تحميل اللاعيبة دي' : 'Could not load these players'),
          );
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, isAr]);

  if (!error && (!players || players.length === 0)) return null;

  const fmt = (d: string) =>
    new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${d}T00:00:00Z`));
  const shown = showAll ? (players ?? []) : (players ?? []).slice(0, initialRows);

  return (
    <section
      aria-labelledby="at-risk-title"
      className="space-y-3 rounded-2xl border border-(--border-app) bg-(--bg-surface) p-5"
    >
      <div>
        <h2
          id="at-risk-title"
          className="flex items-center gap-2 text-base font-bold text-(--text-main)"
        >
          <UserMinus className="h-5 w-5 text-rose-600 dark:text-rose-300" />
          {isAr ? 'مين هيسيبنا؟' : 'Who may leave?'}
          {players && players.length > 0 && (
            <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-xs text-rose-700 dark:text-rose-300">
              {players.length}
            </span>
          )}
        </h2>
        <p className="mt-1 text-xs text-(--text-muted)">
          {isAr
            ? 'لاعيبة غابوا 3 مرات ورا بعض أو أكتر، أو عليهم اشتراك بقاله 15 يوم. كلمهم قبل ما يمشوا.'
            : 'Players absent 3 times in a row or more, or with a subscription unpaid for 15 days. Call them before they go.'}
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-300">
          {error}
        </p>
      ) : (
        <ul className="divide-y divide-(--border-subtle)">
          {shown.map((p) => (
            <li key={p.playerId} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0 text-xs text-(--text-muted)">
                <Link
                  href={`/players/${p.playerId}`}
                  className="text-sm font-bold text-(--text-main) hover:text-(--accent-primary)"
                >
                  {p.name}
                </Link>
                <span> · {p.branches.join('، ')}</span>
                {p.absencesInRow > 0 && (
                  <p>
                    {isAr
                      ? `غاب ${timesAr(p.absencesInRow)} ورا بعض`
                      : `Absent ${p.absencesInRow} times in a row`}
                    {p.lastTrainedOn &&
                      (isAr
                        ? `، آخر تمرين ${fmt(p.lastTrainedOn)}`
                        : `, last trained ${fmt(p.lastTrainedOn)}`)}
                  </p>
                )}
                {p.unpaid && (
                  <p>
                    {isAr
                      ? `عليه ${p.unpaid.amount.toLocaleString()} ${currencyLabel} من ${daysAr(p.unpaid.days)}`
                      : `Owes ${p.unpaid.amount.toLocaleString()} ${currencyLabel} for ${p.unpaid.days} days`}
                  </p>
                )}
              </div>
              {p.contactPhone && (
                <a
                  href={`tel:${p.contactPhone}`}
                  aria-label={
                    isAr ? `اتصل بـ ${p.contactName ?? p.name}` : `Call ${p.contactName ?? p.name}`
                  }
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-(--border-subtle) px-3 py-2 text-xs font-bold text-(--accent-primary) hover:border-(--accent-primary)"
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span className="text-start">
                    {p.contactName && <span className="block font-semibold">{p.contactName}</span>}
                    <bdi dir="ltr">{p.contactPhone}</bdi>
                  </span>
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {players && players.length > initialRows && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="text-xs font-bold text-(--accent-primary) hover:underline cursor-pointer"
        >
          {showAll
            ? isAr
              ? 'اعرض أقل'
              : 'Show fewer'
            : isAr
              ? `اعرض الكل (${players.length})`
              : `Show all (${players.length})`}
        </button>
      )}
    </section>
  );
}
