import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlayerSummary } from '@academy/shared';
import { LocaleProvider } from '@/contexts/locale-context';
import { PlayerCardList } from './PlayerCardList';

const render = (p: PlayerSummary, locale: 'ar' | 'en') =>
  renderToStaticMarkup(
    <LocaleProvider>
      <PlayerCardList players={[p]} locale={locale} />
    </LocaleProvider>,
  );

const player = (over: object = {}) =>
  ({
    id: 'p1',
    firstName: 'ليلى',
    lastName: 'أحمد',
    status: 'ACTIVE',
    dateOfBirth: '2014-03-01',
    currentBranch: { name: 'الرئيسي' },
    primaryGuardian: { firstName: 'أحمد', lastName: 'سعيد', phone: '+201012345678' },
    ...over,
  }) as unknown as PlayerSummary;

describe('PlayerCardList', () => {
  it('opens the profile and calls the guardian', () => {
    const html = render(player(), 'ar');
    expect(html).toContain('href="/players/p1"');
    expect(html).toContain('href="tel:+201012345678"');
    expect(html).toContain('مواليد 2014');
  });

  it('shows a player with no branch and no guardian', () => {
    const html = render(player({ currentBranch: null, primaryGuardian: null }), 'en');
    expect(html).toContain('Unassigned');
    expect(html).not.toContain('tel:');
  });
});
