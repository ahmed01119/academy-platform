import { describe, expect, it } from 'vitest';
import { WINDOW_EVENT_FOR, reconnectDelay, shouldPollUnread } from './realtime-events';

describe('live updates (owner decision 2026-11-29)', () => {
  it('turns the server events into page refreshes and ignores the heartbeat', () => {
    expect(WINDOW_EVENT_FOR.notification).toBe('refresh-notifications');
    expect(WINDOW_EVENT_FOR.applications).toBe('realtime:applications');
    expect(WINDOW_EVENT_FOR.ping).toBeUndefined();
  });

  it('asks for the unread count rarely while the stream is open and never in a hidden tab', () => {
    const ask = (hidden: boolean, live: boolean, sinceLastMs: number) =>
      shouldPollUnread({ hidden, live, sinceLastMs });
    expect(ask(false, false, 30_000)).toBe(true);
    expect(ask(false, true, 30_000)).toBe(false);
    expect(ask(false, true, 300_000)).toBe(true);
    expect(ask(true, false, 3_600_000)).toBe(false);
  });

  it('waits a little longer after each refused stream, up to 30 seconds', () => {
    expect(reconnectDelay(1)).toBe(2_000);
    expect(reconnectDelay(3)).toBe(6_000);
    expect(reconnectDelay(50)).toBe(30_000);
  });
});
