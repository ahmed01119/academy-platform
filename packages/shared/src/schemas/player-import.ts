import { z } from 'zod';
import { SportCodeSchema } from '../constants/sports';
import { PlayerGender, PlayerGenderSchema, isCalendarDate } from './player';

/*
 * Many players at once, from the academy's own Excel sheet (owner decision 2026-12-31). The browser reads the file and
 * shows every row before anything is saved; the API receives plain rows, never the file.
 */

/** Rows in one import: saved together or not at all. */
export const PLAYER_IMPORT_MAX_ROWS = 1000;

export const ImportPlayerRowSchema = z.object({
  /** The row's number in the sheet, given back for the rows that were left out. */
  row: z.number().int().min(1).max(1_000_000),
  firstName: z.string().trim().min(2).max(50),
  lastName: z.string().trim().min(2).max(50),
  gender: PlayerGenderSchema.default(PlayerGender.MALE),
  dateOfBirth: z.string().refine(isCalendarDate, 'Date of birth must be a real YYYY-MM-DD date'),
  jerseyNumber: z.number().int().min(1).max(99).nullish(),
  guardianName: z.string().trim().min(2).max(100),
  guardianPhone: z.string().trim().min(8).max(20),
  /** A group of the chosen branch the player joins. */
  groupId: z.string().uuid().nullish(),
});
export type ImportPlayerRow = z.infer<typeof ImportPlayerRowSchema>;

export const ImportPlayersRequestSchema = z.object({
  branchId: z.string().uuid(),
  /** For players without a group; a group's players take its sport. */
  sport: SportCodeSchema,
  players: z.array(ImportPlayerRowSchema).min(1).max(PLAYER_IMPORT_MAX_ROWS),
  /** Check only: the same answer as a real import, nothing saved. */
  dryRun: z.boolean().default(false),
});
export type ImportPlayersRequest = z.infer<typeof ImportPlayersRequestSchema>;

export const ImportPlayersResponseSchema = z.object({
  /** Players saved; with `dryRun`, players that would be. */
  created: z.number().int(),
  /** Rows left out: the same name and guardian phone are already in the academy, or earlier in the sheet. */
  duplicateRows: z.array(z.number().int()),
});
export type ImportPlayersResponse = z.infer<typeof ImportPlayersResponseSchema>;

/** The same name however it was typed: without diacritics, and one form of alef, ta marbuta and ya. */
export function nameKey(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** The same phone with or without its country code or leading zero. */
export function phoneKey(phone: string): string {
  return phone
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '')
    .slice(-10);
}

export function playerImportKey(fullName: string, phone: string): string {
  return `${nameKey(fullName)}|${phoneKey(phone)}`;
}
