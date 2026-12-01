import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const localeState = vi.hoisted(() => ({ locale: 'ar' as 'ar' | 'en' }));
vi.mock('@/contexts/locale-context', () => ({
  useLocale: () => ({
    t: (k: string) => k,
    locale: localeState.locale,
    isRtl: localeState.locale === 'ar',
  }),
}));

import { ProductTourModal, productTourMedia } from './ProductTourModal';
import { translations } from '@/locales/translations';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');

/** Owner request 2026-11-30: "Request a demo" plays the narrated tour in the visitor's language, then offers the academy application. */
describe('ProductTourModal', () => {
  beforeEach(() => {
    localeState.locale = 'ar';
  });

  it('renders nothing while closed', () => {
    expect(renderToStaticMarkup(<ProductTourModal isOpen={false} onClose={() => {}} />)).toBe('');
  });

  it.each(['ar', 'en'] as const)(
    'plays the %s cut with matching captions and offers the academy application',
    (lang) => {
      localeState.locale = lang;
      const html = renderToStaticMarkup(<ProductTourModal isOpen onClose={() => {}} />);
      expect(html).toContain(`src="/media/sportexus-tour.${lang}.mp4"`);
      expect(html).toContain(`poster="/media/sportexus-tour-poster.${lang}.jpg"`);
      expect(html).toContain(`src="/media/sportexus-tour.${lang}.vtt"`);
      expect(html).toContain(`srcLang="${lang}"`);
      expect(html).toContain('controls=""');
      expect(html).toContain('playsInline=""');
      expect(html).toContain('href="/register"');
      expect(html).toContain('landing.tourRegisterCta');
    },
  );

  it.each(['ar', 'en'] as const)(
    'ships the %s video, its poster and captions in /public/media',
    (lang) => {
      for (const url of Object.values(productTourMedia(lang))) {
        expect(fs.existsSync(path.join(PUBLIC_DIR, url)), url).toBe(true);
      }
      expect(
        fs.readFileSync(path.join(PUBLIC_DIR, productTourMedia(lang).captions), 'utf8'),
      ).toMatch(/^WEBVTT/);
    },
  );

  it('has every tour label in both languages', () => {
    const keys = [
      'tourTitle',
      'tourDesc',
      'tourRegisterCta',
      'tourReplay',
      'tourClose',
      'tourEndTitle',
      'tourCaptions',
    ];
    for (const key of keys) {
      expect(translations.ar.landing, key).toHaveProperty(key);
      expect(translations.en.landing, key).toHaveProperty(key);
    }
    for (const key of ['requestDemo', 'requestDemoShort', 'loginShort']) {
      expect(translations.ar.common, key).toHaveProperty(key);
      expect(translations.en.common, key).toHaveProperty(key);
    }
  });
});
