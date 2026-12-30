import { describe, expect, it } from 'vitest';
import { buildManifest, logoIdOf, manifestPath, readManifestQuery } from './app-manifest';

const LOGO = 'e38c72bb-faf4-4b11-a02b-3b76ec7ffebf';
const roundTrip = (academy: Parameters<typeof manifestPath>[0]) =>
  readManifestQuery(new URL(manifestPath(academy), 'https://app.test').searchParams);

describe('installed app identity', () => {
  it('is Sportexus when no academy is open', () => {
    const manifest = buildManifest(roundTrip(null));
    expect(manifest.short_name).toBe('Sportexus');
    expect(manifest.icons.map((i) => i.src)).toEqual([
      '/icon-192.png',
      '/icon-512.png',
      '/icon-maskable-512.png',
    ]);
  });

  it('takes the academy name, logo and colour, as the same app', () => {
    const manifest = buildManifest(
      roundTrip({ name: 'أكاديمية النجوم & الأبطال', logoId: LOGO, color: '#c8102e' }),
    );
    expect(manifest).toMatchObject({
      id: '/',
      name: 'أكاديمية النجوم & الأبطال',
      short_name: 'أكاديمية النجوم & الأبطال',
      theme_color: '#c8102e',
    });
    expect(manifest.icons.map((i) => i.src)).toEqual([
      `/academy-icon/${LOGO}?size=192`,
      `/academy-icon/${LOGO}?size=512`,
      `/academy-icon/${LOGO}?size=512&maskable=1`,
    ]);
  });

  it('keeps the Sportexus icon for an academy without a logo', () => {
    const manifest = buildManifest(roundTrip({ name: 'Stars', logoId: null, color: null }));
    expect(manifest.name).toBe('Stars');
    expect(manifest.icons[0]!.src).toBe('/icon-192.png');
  });

  it('ignores a logo or colour that is not one', () => {
    const query = new URLSearchParams({ name: 'X', logo: '../../evil', color: 'red' });
    expect(readManifestQuery(query)).toEqual({ name: 'X', logoId: null, color: null });
  });

  it('reads the id of uploaded logos only', () => {
    expect(logoIdOf(`/v1/academy-logos/${LOGO}`)).toBe(LOGO);
    expect(logoIdOf('https://example.com/logo.png')).toBeNull();
    expect(logoIdOf(null)).toBeNull();
  });
});
