import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlayerSummary } from '@academy/shared';
import { playersToSheet, readPlayers } from '../player-sheet';
import { RequestMatchPicker } from './RequestMatchPicker';

describe('RequestMatchPicker', () => {
  const render = (value: string) =>
    renderToStaticMarkup(
      <RequestMatchPicker
        matches={[
          {
            playerId: 'p1',
            playerName: 'آدم علي',
            birthYear: 2014,
            branchName: null,
            status: 'ACTIVE',
            reasons: ['NAME', 'PHONE'],
          },
        ]}
        value={value}
        onChange={() => undefined}
        locale="ar"
      />,
    );

  it('chooses nothing by itself and says why the player is suggested', () => {
    const html = render('');
    expect(html).not.toContain('checked');
    expect(html).toContain('نفس الاسم ونفس الموبايل');
    expect(html.match(/type="radio"/g)).toHaveLength(2);
    expect(render('p1')).toContain('checked');
  });
});

describe('playersToSheet', () => {
  it('writes the players so that the import reads them back', () => {
    const player = {
      firstName: 'ليلى',
      lastName: 'أحمد',
      gender: 'FEMALE',
      dateOfBirth: '2014-01-01',
      emergencyContactName: 'x',
      emergencyContactPhone: '01000000000',
      jerseyNumber: 7,
      status: 'ACTIVE',
      primaryGuardian: { firstName: 'أحمد', lastName: 'سعيد', phone: '01012345678' },
      currentBranch: { name: 'الرئيسي' },
      groupNames: ['براعم'],
      membershipNumber: 'MEM-1A2B3C4D',
    } as unknown as PlayerSummary;
    for (const ar of [true, false]) {
      const { titles, rows } = playersToSheet([player], ar);
      expect(rows[0]).toHaveLength(titles.length);
      expect(rows[0]!.at(-1)).toBe('MEM-1A2B3C4D');
      const [read] = readPlayers([titles, ...rows], [{ id: 'g1', name: 'براعم' }]).players;
      expect(read!.player).toMatchObject({
        firstName: 'ليلى',
        lastName: 'أحمد',
        gender: 'FEMALE',
        dateOfBirth: '2014-01-01',
        jerseyNumber: 7,
        guardianName: 'أحمد سعيد',
        guardianPhone: '01012345678',
        groupId: 'g1',
      });
    }
  });
});
