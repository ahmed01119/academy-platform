'use client';

import React from 'react';
import { CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import type { QuickAttendanceStatus } from '@academy/shared';
import { isToSend, type WaitingSheet } from '../offline-quick';

interface WaitingAttendanceProps {
  sheets: WaitingSheet[];
  /** The day on screen: only its own marks can be put back on it. */
  date: string;
  nameOf: (playerId: string) => string;
  isAr: boolean;
  currencyLabel: string;
  isSending: boolean;
  onSend: () => void;
  /** Puts the marks back on the list, to finish them again. */
  onRestore: (sheet: WaitingSheet) => void;
  onRemove: (sheet: WaitingSheet) => void;
}

const STATUS_LABEL: Record<QuickAttendanceStatus, { ar: string; en: string }> = {
  PRESENT: { ar: 'حاضر', en: 'Present' },
  LATE: { ar: 'متأخر', en: 'Late' },
  ABSENT: { ar: 'غايب', en: 'Absent' },
  EXCUSED: { ar: 'معذور', en: 'Excused' },
};
const BUTTON =
  'rounded-lg border border-(--border-subtle) bg-(--bg-surface) px-3 py-1.5 text-xs font-bold text-(--text-main) hover:border-(--accent-primary) disabled:opacity-50 cursor-pointer';

/** Attendance finished without a connection: what waits to be sent, and what the API refused (2026-12-31). */
export function WaitingAttendance({
  sheets,
  date,
  nameOf,
  isAr,
  currencyLabel,
  isSending,
  onSend,
  onRestore,
  onRemove,
}: WaitingAttendanceProps) {
  const time = (s: WaitingSheet) =>
    new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(s.takenAt));
  const toSend = sheets.filter(isToSend);
  const answered = sheets.filter((s) => !isToSend(s));
  if (sheets.length === 0) return null;

  return (
    <div className="space-y-3">
      {toSend.length > 0 && (
        <section
          role="status"
          data-testid="quick-waiting"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 text-xs text-(--text-main)"
        >
          <div className="flex min-w-0 items-start gap-2">
            <CloudOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
            <div>
              <p className="font-bold">
                {isAr
                  ? 'التحضير محفوظ على الجهاز، وهيتبعت لوحده أول ما النت يرجع'
                  : 'Attendance is kept on this device and is sent by itself once you are online'}
              </p>
              <ul className="mt-1 text-(--text-muted)">
                {toSend.map((s) => {
                  const money = s.payments.reduce((n, p) => n + p.amount, 0);
                  return (
                    <li key={s.sheetId}>
                      {time(s)} · {isAr ? `${s.marks.length} لاعب` : `${s.marks.length} players`}
                      {money > 0 && ` · ${money.toLocaleString()} ${currencyLabel}`}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <button type="button" disabled={isSending} onClick={onSend} className={BUTTON}>
            <RefreshCw
              className={`me-1 inline h-3.5 w-3.5 ${isSending ? 'animate-spin' : ''}`}
              aria-hidden
            />
            {isAr ? 'ابعت دلوقتي' : 'Send now'}
          </button>
        </section>
      )}

      {answered.map((s) => (
        <section
          key={s.sheetId}
          role="alert"
          data-testid="quick-refused"
          className="space-y-2 rounded-2xl border border-rose-500/50 bg-rose-500/10 p-4 text-xs text-(--text-main)"
        >
          {s.problem && (
            <>
              <p className="flex items-center gap-2 font-bold">
                <TriangleAlert className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-300" />
                {isAr ? `تحضير ${time(s)} ماتحفظش` : `The attendance of ${time(s)} was not saved`}
              </p>
              <p>{s.problem}</p>
              <details>
                <summary className="cursor-pointer font-semibold">
                  {isAr ? `اللي اتسجل (${s.marks.length})` : `What was marked (${s.marks.length})`}
                </summary>
                <ul className="mt-1 columns-2 text-(--text-muted)">
                  {s.marks.map((m) => (
                    <li key={m.playerId}>
                      {nameOf(m.playerId)}: {STATUS_LABEL[m.status][isAr ? 'ar' : 'en']}
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
          {s.refusedPayments?.map((p) => (
            <p key={p.key} className="font-semibold">
              {isAr
                ? `مبلغ ${p.amount.toLocaleString()} ${currencyLabel} من ${nameOf(p.playerId)} ماتسجلش: `
                : `${p.amount.toLocaleString()} ${currencyLabel} from ${nameOf(p.playerId)} was not recorded: `}
              <span className="font-normal">{p.reason}</span>
            </p>
          ))}
          <div className="flex flex-wrap gap-2">
            {s.problem && s.date === date && (
              <button type="button" onClick={() => onRestore(s)} className={BUTTON}>
                {isAr ? 'رجّعه على القايمة' : 'Put it back on the list'}
              </button>
            )}
            <button type="button" onClick={() => onRemove(s)} className={BUTTON}>
              {s.problem ? (isAr ? 'امسحه' : 'Delete it') : isAr ? 'تمام، شفته' : 'Got it'}
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
