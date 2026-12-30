import { describe, expect, it } from 'vitest';
import type { PlayerSubscriptionState } from '@academy/shared';
import { filterPlayers } from './SubscriptionSettingsPanel';

const player = (
  playerName: string,
  kind: PlayerSubscriptionState['kind'],
  outstanding = 0,
): PlayerSubscriptionState => ({
  playerId: playerName,
  playerName,
  kind,
  feeAmount: kind === 'NONE' ? null : 400,
  billingPeriod: kind === 'NONE' ? null : 'MONTHLY',
  outstanding,
  unpaidCount: outstanding > 0 ? 1 : 0,
  unpaidSince: null,
  exemptFrom: kind === 'EXEMPT' ? '2026-12-30' : null,
  next: null,
});

describe('filterPlayers (owner decision 2026-12-30)', () => {
  const players = [
    player('أحمد', 'UNIFIED', 400),
    player('سعود', 'SPECIAL', 1000),
    player('عمر', 'NONE'),
    player('ريان', 'EXEMPT'),
  ];
  const names = (...args: Parameters<typeof filterPlayers>) =>
    filterPlayers(...args).map((p) => p.playerName);

  it('lists who owes, who is on his own subscription, and who has none', () => {
    expect(names(players, 'ALL', '')).toHaveLength(4);
    expect(names(players, 'OWING', '')).toEqual(['أحمد', 'سعود']);
    expect(names(players, 'SPECIAL', '')).toEqual(['سعود']);
    expect(names(players, 'NONE', '')).toEqual(['عمر']);
    expect(names(players, 'EXEMPT', '')).toEqual(['ريان']);
    expect(names(players, 'OWING', 'احمد')).toEqual(['أحمد']);
  });
});
