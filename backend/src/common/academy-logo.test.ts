import { describe, expect, it } from 'vitest';
import { AcademyLogoDataUrlSchema } from '@academy/shared';
import { decodeAcademyLogo } from './academy-logo';

const dataUrl = (type: string, bytes: number[] | Buffer) =>
  `data:${type};base64,${Buffer.from(bytes as number[]).toString('base64')}`;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];

describe('academy logo', () => {
  it('takes the image type from the bytes, not from what the sender claims', () => {
    expect(decodeAcademyLogo(dataUrl('image/jpeg', PNG)).contentType).toBe('image/png');
    expect(decodeAcademyLogo(dataUrl('image/png', [0xff, 0xd8, 0xff, 0xe0])).contentType).toBe(
      'image/jpeg',
    );
    expect(
      decodeAcademyLogo(dataUrl('image/webp', Buffer.from('RIFF0000WEBPVP8 '))).contentType,
    ).toBe('image/webp');
  });

  it('refuses a file that only pretends to be an image', () => {
    const html = dataUrl('image/png', Buffer.from('<script>alert(1)</script>'));
    expect(() => decodeAcademyLogo(html)).toThrow(/PNG, JPEG or WebP/);
  });

  it('refuses an image over the limit', () => {
    const big = Buffer.concat([Buffer.from(PNG), Buffer.alloc(300 * 1024)]);
    expect(() => decodeAcademyLogo(dataUrl('image/png', big))).toThrow(/300 KB/);
  });

  it('the request schema accepts image data only', () => {
    expect(AcademyLogoDataUrlSchema.safeParse(dataUrl('image/png', PNG)).success).toBe(true);
    for (const bad of [
      dataUrl('image/svg+xml', Buffer.from('<svg/>')),
      'https://example.com/logo.png',
      'data:image/png;base64,',
      `data:image/png;base64,${'A'.repeat(500_000)}`,
    ]) {
      expect(AcademyLogoDataUrlSchema.safeParse(bad).success).toBe(false);
    }
  });
});
