import { describe, expect, it } from 'vitest';
import { ImportPlayerRowSchema } from '@academy/shared';
import { parseBirth, parsePhone, readPlayers } from './player-sheet';

const GROUPS = [{ id: '00000000-0000-4000-8000-000000000001', name: 'ناشئين تحت 12 سنة' }];

describe('parsePhone', () => {
  it('writes Egyptian mobiles one way', () => {
    for (const text of [
      '01012345678',
      '1012345678',
      '+20 101 234 5678',
      '00201012345678',
      '٠١٠١٢٣٤٥٦٧٨',
      '0101-234-5678',
      '01012345678 / 01112345678',
    ]) {
      expect(parsePhone(text)).toBe('01012345678');
    }
  });
  it('keeps other numbers and refuses what is not a phone', () => {
    expect(parsePhone('+966 50 123 4567')).toBe('+966501234567');
    expect(parsePhone('0225551234')).toBe('0225551234');
    for (const text of ['', '123', 'لا يوجد']) expect(parsePhone(text)).toBeNull();
  });
});

describe('parseBirth', () => {
  const today = new Date('2026-12-31T00:00:00Z');
  it('reads a year, a date, and an Excel date', () => {
    expect(parseBirth('2015', today)).toBe('2015-01-01');
    expect(parseBirth('٢٠١٥', today)).toBe('2015-01-01');
    expect(parseBirth('5/3/2015', today)).toBe('2015-03-05');
    expect(parseBirth('2015-03-05', today)).toBe('2015-03-05');
    expect(parseBirth('42068', today)).toBe('2015-03-05');
  });
  it('refuses the impossible', () => {
    for (const text of ['', '31/2/2015', '2030', '1900', '12', 'abc']) {
      expect(parseBirth(text, today)).toBeNull();
    }
  });
});

describe('readPlayers', () => {
  it('finds the columns by title in any order, below other lines, and skips empty rows', () => {
    const { players, missing } = readPlayers(
      [
        ['أكاديمية النجوم'],
        [
          'م',
          'كود اللاعب',
          'رقم ولي الأمر',
          'اسم اللاعب',
          'اسم ولي الأمر',
          'سنة الميلاد',
          'المجموعة',
          'النوع',
          'رقم القميص',
        ],
        ['1', '77', '1012345678', ' آدم   محمود علي ', '', '2015', 'ناشئين  تحت 12 سنه', '', '٩'],
        ['', '', '', '', '', '', '', '', ''],
        [
          '2',
          '78',
          '01112345678',
          'ليلى محمود',
          'هاني محمود',
          '1/9/2016',
          'مجموعة تانية',
          'أنثى',
          '',
        ],
      ],
      GROUPS,
    );
    expect(missing).toEqual([]);
    expect(players.map((p) => p.row)).toEqual([3, 5]);
    expect(players[0]!.player).toEqual({
      row: 3,
      firstName: 'آدم',
      lastName: 'محمود علي',
      gender: 'MALE',
      dateOfBirth: '2015-01-01',
      jerseyNumber: 9,
      guardianName: 'محمود علي',
      guardianPhone: '01012345678',
      groupId: GROUPS[0]!.id,
    });
    expect(players[1]).toMatchObject({ groupName: 'مجموعة تانية', groupId: null, problems: [] });
    expect(players[1]!.player).toMatchObject({ gender: 'FEMALE', guardianName: 'هاني محمود' });
    for (const p of players) expect(ImportPlayerRowSchema.safeParse(p.player).success).toBe(true);
  });

  it('keeps a row with problems out and says why', () => {
    const { players } = readPlayers(
      [
        ['Name', 'Mobile', 'Date of birth', 'Jersey'],
        ['Adam', '12', '20', '100'],
      ],
      [],
    );
    expect(players[0]).toMatchObject({
      player: null,
      problems: ['NAME', 'BIRTH', 'PHONE', 'JERSEY'],
    });
  });

  it('names the columns that are missing', () => {
    expect(
      readPlayers(
        [
          ['الاسم', 'الموبايل'],
          ['آدم علي', '0101'],
        ],
        [],
      ).missing,
    ).toEqual(['birth']);
    expect(readPlayers([['آدم', '1']], []).missing).toEqual(['name', 'birth', 'phone']);
  });
});
