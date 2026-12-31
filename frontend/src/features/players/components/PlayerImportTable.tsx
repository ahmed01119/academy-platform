import React from 'react';
import { Button } from '@/components/ui';
import type { RowProblem, SheetPlayer } from '../player-sheet';

const PROBLEMS: Record<RowProblem, [ar: string, en: string]> = {
  NAME: ['الاسم لازم يبقى اتنين على الأقل', 'At least two names are needed'],
  BIRTH: ['سنة الميلاد مش مظبوطة', 'The birth year is not valid'],
  PHONE: ['رقم ولي الأمر مش مظبوط', 'The guardian phone is not valid'],
  JERSEY: ['رقم القميص من 1 لـ 99', 'The jersey number is 1 to 99'],
};

interface Props {
  ar: boolean;
  players: SheetPlayer[];
  /** Null while the server checks. */
  duplicates: ReadonlySet<number> | null;
  newCount: number | null;
  isSaving: boolean;
  hasError: boolean;
  onSave: () => void;
}

/** Every row of the sheet and what will happen to it; rows to correct come first. */
export function PlayerImportTable(props: Props) {
  const { ar, players, duplicates, newCount, isSaving, hasError, onSave } = props;
  const withProblems = players.filter((p) => p.problems.length > 0);
  const sorted = [...withProblems, ...players.filter((p) => p.problems.length === 0)];

  const status = (p: SheetPlayer): [text: string, className: string] => {
    if (p.problems.length > 0) {
      const list = p.problems.map((x) => PROBLEMS[x][ar ? 0 : 1]);
      return [list.join(ar ? '، ' : ', '), 'text-red-600'];
    }
    if (duplicates?.has(p.row)) {
      return [ar ? 'متسجل قبل كده' : 'Already registered', 'text-(--text-muted)'];
    }
    if (p.groupName && !p.groupId) {
      return [
        ar ? 'هيتسجل من غير مجموعة: الاسم ده مش عندك' : 'Without a group: no group has this name',
        'text-amber-600',
      ];
    }
    return [ar ? 'تمام' : 'OK', 'text-emerald-600'];
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--border-subtle) p-4">
        <p data-testid="import-summary" aria-live="polite" className="text-sm text-(--text-main)">
          {newCount === null ? (
            hasError || withProblems.length === players.length ? (
              ar ? (
                'محدش هيتسجل دلوقتي'
              ) : (
                'Nobody can be registered yet'
              )
            ) : ar ? (
              'بنراجع الأسامي...'
            ) : (
              'Checking the names...'
            )
          ) : (
            <>
              <strong>{ar ? `${newCount} لاعب هيتسجلوا` : `${newCount} to register`}</strong>
              {duplicates && duplicates.size > 0 && (
                <span className="text-(--text-muted)">
                  {ar
                    ? ` · ${duplicates.size} متسجلين قبل كده`
                    : ` · ${duplicates.size} already there`}
                </span>
              )}
              {withProblems.length > 0 && (
                <span className="text-red-600">
                  {ar
                    ? ` · ${withProblems.length} محتاجين تصليح ومش هيتسجلوا دلوقتي`
                    : ` · ${withProblems.length} to correct, left out for now`}
                </span>
              )}
            </>
          )}
        </p>
        <Button
          id="import-save"
          onClick={onSave}
          isLoading={isSaving}
          loadingText={ar ? 'بيتسجلوا...' : 'Registering...'}
          disabled={!newCount}
        >
          {ar ? `سجّل ${newCount ?? ''} لاعب` : `Register ${newCount ?? ''} players`}
        </Button>
      </div>
      <div className="max-h-[60vh] overflow-auto">
        <table className="w-full text-start text-xs">
          <thead className="sticky top-0 bg-(--bg-surface-subtle) text-(--text-muted)">
            <tr>
              {(ar
                ? ['صف', 'اللاعب', 'الحالة', 'الميلاد', 'رقم ولي الأمر', 'المجموعة']
                : ['Row', 'Player', 'Status', 'Birth', 'Guardian phone', 'Group']
              ).map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="whitespace-nowrap px-4 py-3 text-start font-bold"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] text-(--text-main)">
            {sorted.map((p) => {
              const [text, className] = status(p);
              return (
                <tr key={p.row}>
                  <td className="px-4 py-2.5 text-(--text-muted)">{p.row}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-bold">{p.name || '-'}</td>
                  <td className={`min-w-36 px-4 py-2.5 font-semibold ${className}`}>{text}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <bdi>{p.birth || '-'}</bdi>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <bdi dir="ltr">{p.phone || '-'}</bdi>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">{p.groupName || '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
