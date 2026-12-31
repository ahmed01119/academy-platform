'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  PLAYER_IMPORT_MAX_ROWS,
  type BranchSummary,
  type ImportPlayerRow,
  type SportCode,
  type TrainingGroupSummary,
} from '@academy/shared';
import { api, getErrorMessage } from '@/api/client';
import { readSheet, SheetFileError, type SheetRows } from '@/utils/xlsx';
import { readPlayers } from '../player-sheet';

const MISSING_AR = { name: 'اسم اللاعب', birth: 'سنة الميلاد', phone: 'رقم ولي الأمر' };
const MISSING_EN = { name: 'player name', birth: 'birth year', phone: 'guardian phone' };

const FAILED = ['حصلت مشكلة. جرّب تاني.', 'Something went wrong. Try again.'] as const;

function fileMessage(err: unknown, ar: boolean): string {
  const code = err instanceof SheetFileError ? err.code : 'UNREADABLE';
  if (code === 'OLD_EXCEL') {
    return ar
      ? 'ده نوع إكسيل قديم (xls). افتحه في إكسيل، واختار "حفظ باسم"، ونوع الملف xlsx، وارفعه تاني.'
      : 'This is the old Excel format (xls). Open it in Excel, save it as xlsx, and try again.';
  }
  if (code === 'TOO_LARGE') {
    return ar ? 'الملف كبير. أقصى حجم 5 ميجا.' : 'The file is too large. The limit is 5 MB.';
  }
  return ar
    ? 'مقدرناش نقرا الملف. لازم يكون إكسيل (xlsx) أو CSV.'
    : 'Could not read the file. It must be Excel (xlsx) or CSV.';
}

/** The import screen: branch, file, check against the academy's players, then save. */
export function usePlayerImport(ar: boolean, sport: SportCode, tenantId: string | undefined) {
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [branchId, setBranchId] = useState('');
  const [groups, setGroups] = useState<TrainingGroupSummary[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<SheetRows | null>(null);
  const [duplicates, setDuplicates] = useState<ReadonlySet<number> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [created, setCreated] = useState<number | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    api.branches.list({ status: 'ACTIVE' }).then(
      (list) => {
        if (cancelled) return;
        setBranches(list);
        if (list.length === 1 && list[0]) setBranchId(list[0].id);
      },
      (err) => {
        if (!cancelled) setError(getErrorMessage(err, FAILED[ar ? 0 : 1]));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [tenantId, ar]);

  useEffect(() => {
    setGroups(null);
    if (!branchId) return;
    let cancelled = false;
    api.groups.list({ branchId, status: 'ACTIVE', limit: 100 }).then(
      (list) => {
        if (!cancelled) setGroups(list.items);
      },
      (err) => {
        if (!cancelled) setError(getErrorMessage(err, FAILED[ar ? 0 : 1]));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [branchId, ar]);

  const sheet = useMemo(() => (rows && groups ? readPlayers(rows, groups) : null), [rows, groups]);
  const ready = useMemo(
    () => (sheet?.players ?? []).flatMap((p): ImportPlayerRow[] => (p.player ? [p.player] : [])),
    [sheet],
  );
  const tooMany = ready.length > PLAYER_IMPORT_MAX_ROWS;

  // Asks the server which of them are already registered, and whether there is room for the rest.
  useEffect(() => {
    setDuplicates(null);
    if (!branchId || ready.length === 0 || tooMany) return;
    let cancelled = false;
    setError(null);
    api.players.importMany({ branchId, sport, players: ready, dryRun: true }).then(
      (result) => {
        if (!cancelled) setDuplicates(new Set(result.duplicateRows));
      },
      (err) => {
        if (!cancelled) setError(getErrorMessage(err, FAILED[ar ? 0 : 1]));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [branchId, sport, ready, tooMany, ar]);

  const openFile = async (file: File) => {
    setError(null);
    setCreated(null);
    setRows(null);
    setFileName(file.name);
    try {
      setRows(await readSheet(file));
    } catch (err) {
      setError(fileMessage(err, ar));
    }
  };

  const save = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const result = await api.players.importMany({
        branchId,
        sport,
        players: ready,
        dryRun: false,
      });
      setCreated(result.created);
      setRows(null);
    } catch (err) {
      setError(getErrorMessage(err, FAILED[ar ? 0 : 1]));
    } finally {
      setIsSaving(false);
    }
  };

  let problem: string | null = null;
  if (sheet && sheet.missing.length > 0) {
    const names = sheet.missing.map((m) => (ar ? MISSING_AR : MISSING_EN)[m]);
    problem = ar
      ? `الشيت ناقصه: ${names.join('، ')}. لازم يكون فوق كل عمود اسمه.`
      : `The sheet has no column for: ${names.join(', ')}. Every column needs a title.`;
  } else if (sheet && sheet.players.length === 0) {
    problem = ar ? 'الشيت مفيهوش لاعيبة.' : 'The sheet has no players.';
  } else if (tooMany) {
    problem = ar
      ? `الشيت فيه أكتر من ${PLAYER_IMPORT_MAX_ROWS} لاعب. قسمه على ملفين.`
      : `The sheet has more than ${PLAYER_IMPORT_MAX_ROWS} players. Split it into two files.`;
  }

  return {
    branches,
    branchId,
    setBranchId,
    fileName,
    openFile,
    players: problem ? [] : (sheet?.players ?? []),
    duplicates,
    newCount: duplicates ? ready.length - duplicates.size : null,
    error: problem ?? error,
    isSaving,
    save,
    created,
  };
}
