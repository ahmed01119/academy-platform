import { describe, expect, it } from 'vitest';
import { WINDOW_EVENT_FOR, reconnectDelay } from './realtime-events';

describe('live updates (owner decision 2026-11-29)', () => {
  it('turns the server events into page refreshes and ignores the heartbeat', () => {
    expect(WINDOW_EVENT_FOR.notification).toBe('refresh-notifications');
    expect(WINDOW_EVENT_FOR.applications).toBe('realtime:applications');
    expect(WINDOW_EVENT_FOR.ping).toBeUndefined();
  });

  it('waits a little longer after each refused stream, up to 30 seconds', () => {
    expect(reconnectDelay(1)).toBe(2_000);
    expect(reconnectDelay(3)).toBe(6_000);
    expect(reconnectDelay(50)).toBe(30_000);
  });
});
