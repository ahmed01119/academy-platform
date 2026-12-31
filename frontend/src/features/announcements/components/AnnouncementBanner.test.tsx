import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnnouncementBanner, type BannerContent } from './AnnouncementBanner';

const item: BannerContent = {
  title: 'افتتاح',
  message: '<b>سجّل</b>',
  type: 'INFO',
  buttonLabel: 'سجّل',
  buttonUrl: '/register',
  offer: { freeMonths: 1, discountPercent: null, discountMonths: null },
  endsAt: null,
};
const render = (over: Partial<BannerContent> = {}) =>
  renderToStaticMarkup(<AnnouncementBanner item={{ ...item, ...over }} isAr />);

describe('AnnouncementBanner', () => {
  it('shows the offer, and what was typed as plain text', () => {
    expect(render()).toContain('أول شهر مجانًا');
    expect(render()).toContain('&lt;b&gt;سجّل&lt;/b&gt;');
    expect(render()).toContain('href="/register"');
  });

  it('opens another site in a new tab', () => {
    expect(render({ buttonUrl: 'https://example.com' })).toContain('rel="noopener noreferrer"');
  });
});
