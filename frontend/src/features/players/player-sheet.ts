import { nameKey, type ImportPlayerRow, type PlayerSummary } from '@academy/shared';
import { playerStatusLabel } from './player-profile';
import type { SheetRows } from '@/utils/xlsx';

/*
 * Turns an academy's own sheet into players (owner decision 2026-12-31). Columns are found by their titles, in any
 * order, in Arabic or English.
 */

const COLUMNS = ['jersey', 'phone', 'guardian', 'birth', 'group', 'gender', 'name'] as const;
type Column = (typeof COLUMNS)[number];

/**
 * Titles after `nameKey` (one form of alef, ta marbuta and ya). Tried in this order, so "رقم ولي الأمر" is a phone and
 * not the guardian's name, and "اسم ولي الأمر" is not the player's name.
 */
const TITLES: Record<Column, RegExp> = {
  jersey: /قميص|تيشيرت|فانله|jersey|shirt/,
  phone:
    /تليفون|تلفون|موبايل|هاتف|جوال|واتس|محمول|(رقم|نمره) (ولي|الاب|الام|الوالد)|phone|mobile|whats/,
  guardian: /ولي|(^| )(الاب|الام|الوالد|والده?)( |$)|guardian|parent|father|mother/,
  birth: /ميلاد|مواليد|(^| )سنه( |$)|birth|(^| )dob( |$)|(^| )year( |$)/,
  group: /مجموعه|فريق|group|team/,
  gender: /(^| )(النوع|الجنس|نوع|جنس)( |$)|gender|(^| )sex( |$)/,
  name: /اسم|name|^(اللاعب|player)$/,
};

export type RowProblem = 'NAME' | 'BIRTH' | 'PHONE' | 'JERSEY';

export interface SheetPlayer {
  /** The row's number in Excel. */
  row: number;
  /** As typed, for the preview. */
  name: string;
  birth: string;
  phone: string;
  groupName: string;
  groupId: string | null;
  problems: RowProblem[];
  /** Ready to save; null when there is a problem. */
  player: ImportPlayerRow | null;
}

const digits = (text: string) =>
  text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** A phone as it is dialled in Egypt: Excel drops the first zero of a number, and some sheets have the country code. */
export function parsePhone(text: string): string | null {
  // Two numbers in one cell: the first.
  const first = digits(text).split(/[/\\,،;\n]| - | او | أو /)[0]!;
  const plus = first.trim().startsWith('+');
  const n = first.replace(/\D/g, '').replace(/^00/, '');
  if (/^20(1\d{9})$/.test(n)) return `0${n.slice(2)}`;
  if (/^1[0125]\d{8}$/.test(n)) return `0${n}`;
  if (n.length < 8 || n.length > 15) return null;
  return plus || first.trim().startsWith('00') ? `+${n}` : n;
}

const iso = (y: number, m: number, d: number): string | null => {
  const date = new Date(Date.UTC(y, m - 1, d));
  const real =
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  return real ? date.toISOString().slice(0, 10) : null;
};

/** A year, a date (day first), or the number Excel stores for a date. A year alone is its first day, as elsewhere. */
export function parseBirth(text: string, today: Date = new Date()): string | null {
  const t = digits(text).trim();
  let date: string | null = null;
  let m: RegExpExecArray | null;
  if (/^\d{4}(\.0+)?$/.test(t)) date = iso(Number(t.slice(0, 4)), 1, 1);
  else if (/^\d{5}(\.\d+)?$/.test(t)) {
    date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86_400_000)
      .toISOString()
      .slice(0, 10);
  } else if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) {
    date = iso(Number(m[1]), Number(m[2]), Number(m[3]));
  } else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) {
    date = iso(Number(m[3]), Number(m[2]), Number(m[1]));
  }
  const year = Number(date?.slice(0, 4));
  return date && year >= 1950 && year <= today.getUTCFullYear() ? date : null;
}

function findColumns(
  rows: SheetRows,
): { header: number; at: Partial<Record<Column, number>> } | null {
  // Some sheets start with the academy's name.
  for (let header = 0; header < Math.min(rows.length, 15); header++) {
    const at: Partial<Record<Column, number>> = {};
    rows[header]!.forEach((title, i) => {
      const key = nameKey(title);
      const column = key ? COLUMNS.find((c) => TITLES[c].test(key)) : undefined;
      if (column && at[column] === undefined) at[column] = i;
    });
    if (at.name !== undefined && (at.phone !== undefined || at.birth !== undefined)) {
      return { header, at };
    }
  }
  return null;
}

export interface SheetPlayers {
  players: SheetPlayer[];
  /** Needed columns the sheet does not have; nothing is read then. */
  missing: Array<'name' | 'birth' | 'phone'>;
}

export function readPlayers(
  rows: SheetRows,
  groups: ReadonlyArray<{ id: string; name: string }>,
): SheetPlayers {
  const found = findColumns(rows);
  if (!found) return { players: [], missing: ['name', 'birth', 'phone'] };
  const missing = (['name', 'birth', 'phone'] as const).filter((c) => found.at[c] === undefined);
  if (missing.length > 0) return { players: [], missing };
  const groupIds = new Map(groups.map((g) => [nameKey(g.name), g.id]));

  const players: SheetPlayer[] = [];
  rows.slice(found.header + 1).forEach((cells, i) => {
    const cell = (c: Column) =>
      found.at[c] === undefined ? '' : (cells[found.at[c]] ?? '').trim();
    const name = cell('name').replace(/\s+/g, ' ');
    const birth = cell('birth');
    const phoneText = cell('phone');
    // An empty or a totals row.
    if (!name && !phoneText) return;

    const problems: RowProblem[] = [];
    const [firstName = '', ...rest] = name.split(' ');
    const lastName = rest.join(' ');
    const validName = (n: string) => n.length >= 2 && n.length <= 50;
    if (!validName(firstName) || !validName(lastName)) problems.push('NAME');
    const dateOfBirth = parseBirth(birth);
    if (!dateOfBirth) problems.push('BIRTH');
    const phone = parsePhone(phoneText);
    if (!phone) problems.push('PHONE');
    const jerseyText = digits(cell('jersey'));
    const jersey = jerseyText ? Number(jerseyText) : null;
    if (jersey !== null && !(Number.isInteger(jersey) && jersey >= 1 && jersey <= 99)) {
      problems.push('JERSEY');
    }
    const groupName = cell('group');
    const groupId = groupIds.get(nameKey(groupName)) ?? null;
    // Without a guardian's name: in Arabic names, what follows the child's own name is the father's.
    const guardianText = cell('guardian').replace(/\s+/g, ' ').slice(0, 100);
    const row = found.header + 2 + i;
    players.push({
      row,
      name,
      birth: dateOfBirth
        ? /^\D*\d{4}\D*$/.test(digits(birth))
          ? dateOfBirth.slice(0, 4)
          : dateOfBirth
        : birth,
      phone: phone ?? phoneText,
      groupName,
      groupId,
      problems,
      player:
        problems.length > 0 || !dateOfBirth || !phone
          ? null
          : {
              row,
              firstName,
              lastName,
              gender: /^(انثي|بنت|بنات|female|f|girl)$/.test(nameKey(cell('gender')))
                ? 'FEMALE'
                : 'MALE',
              dateOfBirth,
              jerseyNumber: jersey,
              guardianName: guardianText.length >= 2 ? guardianText : lastName,
              guardianPhone: phone,
              groupId,
            },
    });
  });
  return { players, missing: [] };
}

/** The columns of the academy's sheet, in the order they are written. */
export function importTitles(ar: boolean): string[] {
  return ar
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
}

/**
 * The registered players as a sheet: the same columns the import reads, so it can be corrected and used again, then
 * the branch, the status and the membership code.
 */
export function playersToSheet(
  players: readonly PlayerSummary[],
  ar: boolean,
): { titles: string[]; rows: string[][] } {
  const name = (first: string, last: string) => `${first} ${last}`.replace(/\s+-$/, '').trim();
  return {
    titles: [
      ...importTitles(ar),
      ...(ar ? ['الفرع', 'الحالة', 'كود العضوية'] : ['Branch', 'Status', 'Membership code']),
    ],
    rows: players.map((p) => [
      name(p.firstName, p.lastName),
      // Only a birth year is asked for; a full date is kept when there is one.
      p.dateOfBirth.endsWith('-01-01') ? p.dateOfBirth.slice(0, 4) : p.dateOfBirth,
      p.primaryGuardian?.phone ?? p.emergencyContactPhone,
      p.primaryGuardian
        ? name(p.primaryGuardian.firstName, p.primaryGuardian.lastName)
        : p.emergencyContactName,
      (p.groupNames ?? []).join('، '),
      p.gender === 'FEMALE' ? (ar ? 'أنثى' : 'Female') : ar ? 'ذكر' : 'Male',
      p.jerseyNumber ? String(p.jerseyNumber) : '',
      p.currentBranch?.name ?? '',
      playerStatusLabel(p.status, ar ? 'ar' : 'en'),
      p.membershipNumber ?? '',
    ]),
  };
}
