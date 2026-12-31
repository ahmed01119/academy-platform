import { describe, expect, it } from 'vitest';
import { isSameName, matchReasons } from './request-matching';

describe('join request matching', () => {
  it('reads one name typed two ways, longer or shorter', () => {
    expect(isSameName('أحمد على', 'احمد علي')).toBe(true);
    expect(isSameName('احمد علي', 'احمد علي حسن')).toBe(true);
    expect(isSameName('احمد علي', 'احمد حسن')).toBe(false);
  });

  it('never matches on a first name alone', () => {
    expect(isSameName('احمد', 'احمد علي')).toBe(false);
    expect(isSameName('احمد -', 'احمد -')).toBe(false);
  });

  const player = {
    firstName: 'آدم',
    lastName: 'محمود',
    nationalId: '123',
    phones: ['-', '01012345678'],
  };
  const request = { playerName: 'ادم محمود', contactPhone: '+20 101 234 5678', nationalId: '123' };

  it('gives every reason that applies', () => {
    expect(matchReasons(request, player)).toEqual(['NATIONAL_ID', 'NAME', 'PHONE']);
    // A brother.
    expect(matchReasons({ ...request, playerName: 'علي محمود', nationalId: null }, player)).toEqual(
      ['PHONE'],
    );
  });

  it('ignores missing values and placeholders', () => {
    expect(
      matchReasons(
        { playerName: 'علي سعيد', contactPhone: '-', nationalId: '' },
        { ...player, nationalId: null },
      ),
    ).toEqual([]);
  });
});
