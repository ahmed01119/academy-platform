import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/contexts/locale-context', () => ({
  useLocale: () => ({ t: (k: string) => k, locale: 'ar', isRtl: true }),
}));

import { PRODUCT_TOUR_VIDEO, ProductTourModal } from './ProductTourModal';
import { translations } from '@/locales/translations';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');

/** Owner request 2026-11-30: "Request a demo" plays the narrated tour, then offers the academy application. */
describe('ProductTourModal', () => {
  it('renders nothing while closed', () => {
    expect(renderToStaticMarkup(<ProductTourModal isOpen={false} onClose={() => {}} />)).toBe('');
  });

  it('plays the tour with Arabic captions and offers the academy application', () => {
    const html = renderToStaticMarkup(<ProductTourModal isOpen onClose={() => {}} />);
    expect(html).toContain(`src="${PRODUCT_TOUR_VIDEO}"`);
    expect(html).toContain('controls=""');
    expect(html).toContain('playsInline=""');
    expect(html).toContain('src="/media/sportexus-tour.ar.vtt"');
    expect(html).toContain('href="/register"');
    expect(html).toContain('landing.tourRegisterCta');
  });

  it('ships the video, its poster and captions in /public/media', () => {
    for (const file of ['sportexus-tour.mp4', 'sportexus-tour-poster.jpg', 'sportexus-tour.ar.vtt']) {
      expect(fs.existsSync(path.join(PUBLIC_DIR, 'media', file)), file).toBe(true);
    }
    expect(fs.readFileSync(path.join(PUBLIC_DIR, 'media', 'sportexus-tour.ar.vtt'), 'utf8')).toMatch(/^WEBVTT/);
  });

  it('has every tour label in both languages', () => {
    const keys = ['tourTitle', 'tourDesc', 'tourRegisterCta', 'tourReplay', 'tourClose', 'tourEndTitle', 'tourCaptions'];
    for (const key of keys) {
      expect(translations.ar.landing, key).toHaveProperty(key);
      expect(translations.en.landing, key).toHaveProperty(key);
    }
  });
});
