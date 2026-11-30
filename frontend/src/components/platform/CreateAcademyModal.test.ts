import { describe, expect, it } from 'vitest';
import { academySlugFromName } from '@academy/shared';

// The form fills the link from the name until the user edits it (owner decisions 2026-11-29 / 2026-11-30).
describe('new academy link from its name', () => {
  it('turns a Latin name into a link', () => {
    expect(academySlugFromName('Nile Stars FC')).toBe('nile-stars-fc');
    expect(academySlugFromName('  Cairo  Swim -- Club 2027 ')).toBe('cairo-swim-club-2027');
  });

  it('writes an Arabic name in Latin letters', () => {
    expect(academySlugFromName('أكاديمية النجوم')).toBe('academy-alngom');
  });
});
