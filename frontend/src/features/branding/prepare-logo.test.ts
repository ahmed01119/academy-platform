import { describe, expect, it } from 'vitest';
import { checkLogoFile, dataUrlBytes, LogoError, logoErrorMessage } from './prepare-logo';

describe('prepare logo', () => {
  it('accepts raster images only', () => {
    expect(() => checkLogoFile({ type: 'image/png', size: 1000 })).not.toThrow();
    expect(() => checkLogoFile({ type: 'image/svg+xml', size: 1000 })).toThrow(LogoError);
    expect(() => checkLogoFile({ type: 'application/pdf', size: 1000 })).toThrow(LogoError);
  });

  it('refuses a huge file before opening it', () => {
    expect(() => checkLogoFile({ type: 'image/png', size: 16 * 1024 * 1024 })).toThrow(LogoError);
  });

  it('counts the bytes of a data URL', () => {
    for (const text of ['a', 'ab', 'abc', 'abcd']) {
      expect(dataUrlBytes(`data:image/png;base64,${btoa(text)}`)).toBe(text.length);
    }
  });

  it('has its own message for each problem', () => {
    const messages = [
      new LogoError('type'),
      new LogoError('size'),
      new LogoError('unreadable'),
      new Error('network'),
    ].map((e) => logoErrorMessage(e, true));
    expect(new Set(messages).size).toBe(4);
  });
});
