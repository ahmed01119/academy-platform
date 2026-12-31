import { describe, expect, it } from 'vitest';
import { ImportPlayersRequestSchema, nameKey, phoneKey, playerImportKey } from './player-import';

const ROW = {
  row: 2,
  firstName: 'آدم',
  lastName: 'محمود',
  dateOfBirth: '2015-01-01',
  guardianName: 'محمود علي',
  guardianPhone: '01012345678',
};
const REQUEST = {
  branchId: '00000000-0000-4000-8000-000000000001',
  sport: 'FOOTBALL',
  players: [ROW],
};

describe('player import', () => {
  it('knows the same child typed in another way', () => {
    expect(nameKey('  أَحمد   فاطمة مصطفى ')).toBe(nameKey('احمد فاطمه مصطفي'));
    expect(phoneKey('+20 101 234 5678')).toBe(phoneKey('٠١٠١٢٣٤٥٦٧٨'));
    expect(playerImportKey('آدم علي', '01012345678')).not.toBe(
      playerImportKey('ليلى علي', '01012345678'),
    );
  });

  it('accepts a row and fills the gender', () => {
    const parsed = ImportPlayersRequestSchema.parse(REQUEST);
    expect(parsed.dryRun).toBe(false);
    expect(parsed.players[0]!.gender).toBe('MALE');
  });

  it('refuses a date that does not exist, a short phone, and an empty or very long list', () => {
    const bad = (players: unknown[]) =>
      ImportPlayersRequestSchema.safeParse({ ...REQUEST, players }).success;
    expect(bad([{ ...ROW, dateOfBirth: '2015-02-31' }])).toBe(false);
    expect(bad([{ ...ROW, guardianPhone: '0101' }])).toBe(false);
    expect(bad([])).toBe(false);
    expect(bad(Array.from({ length: 1001 }, () => ROW))).toBe(false);
  });
});
