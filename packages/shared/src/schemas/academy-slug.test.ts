import { describe, expect, it } from 'vitest';
import { academySlugFromName } from './academy-slug';

describe('academySlugFromName', () => {
  it('keeps Latin names as lower-case words joined by dashes', () => {
    expect(academySlugFromName('Nile Stars FC')).toBe('nile-stars-fc');
  });

  it('writes Arabic names in Latin letters', () => {
    expect(academySlugFromName('أكاديمية النسور')).toBe('academy-alnsor');
    expect(academySlugFromName('نادي الجزيرة ٢٠٢٦')).toBe('nady-algzyra-2026');
  });

  it('ignores harakat and tatweel', () => {
    expect(academySlugFromName('النُّـسور')).toBe('alnsor');
  });

  it('mixes Arabic and Latin, and drops symbols', () => {
    expect(academySlugFromName('أكاديمية Champions & Co.')).toBe('academy-champions-co');
  });

  it('returns an empty string when nothing usable is left', () => {
    expect(academySlugFromName('★ ★')).toBe('');
  });

  it('stays within 50 characters without a trailing dash', () => {
    const slug = academySlugFromName('a'.repeat(49) + ' b');
    expect(slug.length).toBeLessThanOrEqual(50);
    expect(slug.endsWith('-')).toBe(false);
  });
});
