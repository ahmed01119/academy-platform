'use client';

import React from 'react';
import Link from 'next/link';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Permission } from '@academy/shared';
import { useAuth } from '@/contexts/auth-context';
import { useLocale } from '@/contexts/locale-context';
import { useAcademySports } from '@/hooks/useAcademySports';
import { useAccessGuard } from '@/hooks/useAccessGuard';
import type { AccessRule } from '@/lib/auth/access-rules';
import { AppShell } from '@/components/layout/AppShell';
import { Button, PageHeader } from '@/components/ui';
import { PageSkeleton } from '@/components/ui/skeleton';
import { emptyXlsx } from '@/utils/xlsx';
import { PlayerImportTable } from '@/features/players/components/PlayerImportTable';
import { usePlayerImport } from '@/features/players/hooks/usePlayerImport';

const PAGE_ACCESS: AccessRule = {
  allOf: [Permission.PLAYERS_CREATE, Permission.GROUPS_MANAGE],
};

const CARD = 'rounded-2xl border border-(--border-app) bg-[var(--bg-surface)] p-5 shadow-sm';

function downloadTemplate(ar: boolean) {
  const titles = ar
    ? [
        'اسم اللاعب',
        'سنة الميلاد',
        'رقم ولي الأمر',
        'اسم ولي الأمر',
        'المجموعة',
        'النوع',
        'رقم القميص',
      ]
    : ['Player name', 'Birth year', 'Guardian phone', 'Guardian name', 'Group', 'Gender', 'Jersey'];
  const file = emptyXlsx(titles, { sheetName: ar ? 'اللاعيبة' : 'Players', rtl: ar });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = ar ? 'لاعيبة الأكاديمية.xlsx' : 'players.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Registers all the players of an academy from its Excel sheet (owner decision 2026-12-31). */
export default function ImportPlayersPage() {
  const { user, activeTenant, isLoading } = useAuth();
  const { locale } = useLocale();
  const ar = locale === 'ar';
  const { mainSport } = useAcademySports();
  useAccessGuard(PAGE_ACCESS);
  const im = usePlayerImport(ar, mainSport, activeTenant?.tenantId);

  if (isLoading) {
    return (
      <AppShell>
        <PageSkeleton variant="table" />
      </AppShell>
    );
  }
  if (!user) return null;

  return (
    <AppShell>
      <div className="space-y-5">
        <PageHeader
          title={ar ? 'رفع اللاعيبة من إكسيل' : 'Import players from Excel'}
          description={
            ar
              ? 'سجّل كل لاعيبتك مرة واحدة. هتشوف الأسامي وتراجعها قبل ما يتحفظ أي حاجة.'
              : 'Register all your players at once. You review the names before anything is saved.'
          }
        />

        {im.created !== null ? (
          <section
            data-testid="import-done"
            className={`${CARD} flex flex-col items-center gap-3 py-12 text-center`}
          >
            <CheckCircle2 className="h-12 w-12 text-emerald-500" aria-hidden />
            <h2 className="text-lg font-bold text-(--text-main)">
              {ar ? `اتسجل ${im.created} لاعب` : `${im.created} players registered`}
            </h2>
            <Link
              href="/players"
              className="rounded-xl bg-(--accent-primary) px-5 py-2.5 text-sm font-bold text-(--accent-primary-fg)"
            >
              {ar ? 'شوف اللاعيبة' : 'See the players'}
            </Link>
          </section>
        ) : (
          <section className={`${CARD} space-y-4`}>
            <p className="text-sm leading-relaxed text-(--text-main)">
              {ar
                ? 'لازم يكون في الشيت: اسم اللاعب، وسنة الميلاد، ورقم ولي الأمر. ولو عايز، زوّد اسم ولي الأمر والمجموعة والنوع ورقم القميص. ينفع ترفع الشيت بتاعك زي ما هو، أو تملا الشيت الجاهز.'
                : 'The sheet needs the player name, birth year and guardian phone. The guardian name, group, gender and jersey number are optional. Use your own sheet, or fill in the ready one.'}
            </p>
            {im.branches.length > 1 && (
              <label className="block max-w-xs text-xs font-bold text-(--text-main)">
                {ar ? 'الفرع' : 'Branch'}
                <select
                  id="import-branch"
                  value={im.branchId}
                  onChange={(e) => im.setBranchId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-(--border-subtle) bg-(--bg-surface-subtle) px-3.5 py-2.5 text-sm font-normal text-(--text-main) outline-none focus:border-(--accent-primary)"
                >
                  <option value="">{ar ? 'اختار الفرع الأول' : 'Choose the branch first'}</option>
                  {im.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <label
                className={`inline-flex items-center gap-2 rounded-xl bg-(--accent-primary) px-4 py-2.5 text-sm font-bold text-(--accent-primary-fg) focus-within:ring-2 focus-within:ring-[var(--accent-primary)] focus-within:ring-offset-1 ${
                  im.branchId ? 'cursor-pointer hover:opacity-95' : 'cursor-not-allowed opacity-50'
                }`}
              >
                <Upload className="h-4 w-4" aria-hidden />
                {ar ? 'اختار الشيت' : 'Choose the sheet'}
                <input
                  id="import-file"
                  type="file"
                  accept=".xlsx,.csv"
                  disabled={!im.branchId || im.isSaving}
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    // The same file can be chosen again after it was corrected.
                    e.target.value = '';
                    if (file) void im.openFile(file);
                  }}
                />
              </label>
              <Button
                variant="secondary"
                icon={<Download className="h-4 w-4" />}
                onClick={() => downloadTemplate(ar)}
              >
                {ar ? 'نزّل شيت جاهز' : 'Download a ready sheet'}
              </Button>
              {im.fileName && (
                <span className="inline-flex items-center gap-1.5 text-xs text-(--text-muted)">
                  <FileSpreadsheet className="h-4 w-4" aria-hidden />
                  <bdi>{im.fileName}</bdi>
                </span>
              )}
            </div>
          </section>
        )}

        {im.error && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm font-medium text-red-600"
          >
            {im.error}
          </p>
        )}

        {im.players.length > 0 && (
          <PlayerImportTable
            ar={ar}
            players={im.players}
            duplicates={im.duplicates}
            newCount={im.newCount}
            isSaving={im.isSaving}
            hasError={im.error !== null}
            onSave={() => void im.save()}
          />
        )}
      </div>
    </AppShell>
  );
}
