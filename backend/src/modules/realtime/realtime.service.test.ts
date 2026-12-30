import { describe, expect, it } from 'vitest';
import { firstValueFrom, lastValueFrom, take, toArray } from 'rxjs';
import { RealtimeController } from './realtime.controller';
import { RealtimeService } from './realtime.service';

describe('RealtimeService (owner decision 2026-11-29)', () => {
  it("delivers an event only to the users it names, and only the change's kind", async () => {
    const realtime = new RealtimeService();
    const mine = firstValueFrom(realtime.streamFor('u1').pipe(take(2), toArray()));
    realtime.publish(['u2'], 'notification');
    realtime.publish(['u1', 'u2'], 'applications');
    realtime.publish(['u1'], 'notification');
    await expect(mine).resolves.toEqual(['applications', 'notification']);
  });

  it('ends the open streams when the instance shuts down', async () => {
    const realtime = new RealtimeService();
    const stream = new RealtimeController(realtime).stream('u1');
    const ended = lastValueFrom(stream, { defaultValue: 'ended' });
    await realtime.onModuleDestroy();
    await expect(ended).resolves.toBe('ended');
  });

  it('ignores an empty audience', () => {
    const realtime = new RealtimeService();
    expect(() => realtime.publish([], 'notification')).not.toThrow();
  });
});
