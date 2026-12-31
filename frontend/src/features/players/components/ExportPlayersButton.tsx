'use client';

import React, { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { getErrorMessage } from '@/lib/http/api-error';
import { localDateString } from '@/lib/dates';
import { createXlsx, downloadFile } from '@/utils/xlsx';
import { playersApi } from '../api';
import type { PlayersListFilters } from '../hooks/usePlayersList';
import { playersToSheet } from '../player-sheet';

/** Downloads the registered players the list shows (all its pages, with its filters) as an Excel file. */
export function ExportPlayersButton({
  filters,
  locale,
}: {
  filters: PlayersListFilters;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const { toast } = useToast();
  const [isWorking, setIsWorking] = useState(false);

  const download = async () => {
    setIsWorking(true);
    try {
      const players = await playersApi.listAll({
        search: filters.searchTerm.trim() || undefined,
        branchId: filters.branchId || undefined,
        status: filters.status || undefined,
      });
      if (players.length === 0) {
        toast.error(ar ? 'مفيش لاعيبة بالفلتر ده عشان تنزل' : 'No players match these filters');
        return;
      }
      const { titles, rows } = playersToSheet(players, ar);
      const day = localDateString();
      downloadFile(
        createXlsx(titles, rows, { sheetName: ar ? 'اللاعيبة' : 'Players', rtl: ar }),
        ar ? `لاعيبة الأكاديمية ${day}.xlsx` : `players-${day}.xlsx`,
      );
      toast.success(ar ? `نزل ${players.length} لاعب` : `${players.length} players downloaded`);
    } catch (err: unknown) {
      toast.error(
        getErrorMessage(err, ar ? 'مقدرناش ننزّل الشيت' : 'Could not download the sheet'),
      );
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <button
      type="button"
      id="btn-export-players"
      onClick={() => void download()}
      disabled={isWorking}
      className="inline-flex items-center justify-center gap-2 rounded-xl border border-(--border-app) bg-[var(--bg-surface)] px-4 py-2.5 text-xs font-bold text-(--text-main) hover:border-[var(--accent-primary)] transition-colors disabled:opacity-50"
    >
      {isWorking ? (
        <RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" />
      ) : (
        <Download aria-hidden="true" className="h-4 w-4" />
      )}
      <span>{ar ? 'تنزيل اللاعيبة إكسيل' : 'Download players (Excel)'}</span>
    </button>
  );
}
