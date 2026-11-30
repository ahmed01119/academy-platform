import { describe, expect, it } from 'vitest';
import { localDateString } from './dates';

describe('localDateString', () => {
  it('formats the local calendar date with zero padding', () => {
    expect(localDateString(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
  });

  it('keeps the local day just after midnight', () => {
    expect(localDateString(new Date(2026, 10, 30, 0, 15))).toBe('2026-11-30');
  });
});
