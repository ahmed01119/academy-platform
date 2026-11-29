import { describe, expect, it } from 'vitest';
import { slugFromName } from './CreateAcademyModal';

describe('new academy link from its name (owner decision 2026-11-29)', () => {
  it('turns a Latin name into a link', () => {
    expect(slugFromName('Nile Stars FC')).toBe('nile-stars-fc');
    expect(slugFromName('  Cairo  Swim -- Club 2027 ')).toBe('cairo-swim-club-2027');
  });

  it('leaves an Arabic name for the user to write', () => {
    expect(slugFromName('أكاديمية النجوم')).toBe('');
  });
});
