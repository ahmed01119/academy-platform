import { describe, expect, it } from 'vitest';
import { academyInitial } from './academy-initial';

describe('academyInitial', () => {
  it.each([
    ['أكاديمية النجوم الرياضية', 'ن'],
    ['نادي الأهلي', 'أ'],
    ['Stars Academy', 'S'],
    ['Academy', 'A'],
    ['  ', ''],
  ])('%s → %s', (name, initial) => {
    expect(academyInitial(name)).toBe(initial);
  });
});
