import React from 'react';

interface ReportChangeProps {
  current: number | null;
  previous: number | null;
  unit?: string;
  isAr: boolean;
  /** For figures where going down is good (cancelled sessions). */
  lowerIsBetter?: boolean;
}

/** "+3" / "-5%" against the period before, green when it is better and red when worse (owner decision 2026-11-28). */
export function ReportChange({
  current,
  previous,
  unit = '',
  isAr,
  lowerIsBetter,
}: ReportChangeProps) {
  if (current === null || previous === null) return null;
  const diff = Math.round((current - previous) * 10) / 10;
  if (diff === 0) {
    return <span className="text-(--text-muted)">{isAr ? 'زي اللي قبله' : 'no change'}</span>;
  }
  const better = lowerIsBetter ? diff < 0 : diff > 0;
  return (
    <span className={better ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
      <bdi>
        {diff > 0 ? '▲ +' : '▼ '}
        {diff}
        {unit}
      </bdi>
    </span>
  );
}
