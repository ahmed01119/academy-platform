import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_CACHE_STALE_MS, API_CACHE_TTL_MS } from '@/config/constants';

/** Slow page changes (owner report 2026-12-30): a list already seen shows at once, and the newer answer follows. */
describe('stale-while-revalidate GET cache', () => {
  let answer: () => Response | Promise<Response>;
  const fetchMock = vi.fn(async () => answer());
  const settle = () => vi.advanceTimersByTimeAsync(1);
  const list = { staleWhileRevalidate: true };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function open() {
    const http = await import('./request');
    const updates: string[] = [];
    http.onApiUpdate((endpoint) => updates.push(endpoint));
    answer = () => Response.json({ v: 1 });
    await http.request('/groups', list);
    vi.setSystemTime(Date.now() + API_CACHE_TTL_MS + 1);
    return { ...http, updates };
  }

  it('returns the older answer at once, then tells the page about the newer one', async () => {
    const { request, updates } = await open();
    answer = () => Response.json({ v: 2 });
    await expect(request('/groups', list)).resolves.toEqual({ v: 1 });
    await settle();
    expect(updates).toEqual(['/groups']);
    await expect(request('/groups', list)).resolves.toEqual({ v: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stays quiet when nothing changed, and when the server cannot be reached', async () => {
    const { request, updates } = await open();
    await request('/groups', list);
    await settle();
    vi.setSystemTime(Date.now() + API_CACHE_TTL_MS + 1);
    answer = () => Promise.reject(new TypeError('offline'));
    await expect(request('/groups', list)).resolves.toEqual({ v: 1 });
    await settle();
    expect(updates).toEqual([]);
  });

  it('drops the answer when the server now refuses it, so the page shows the refusal', async () => {
    const { request, updates } = await open();
    answer = () => Response.json({ code: 'FORBIDDEN', message: 'no' }, { status: 403 });
    await request('/groups', list);
    await settle();
    expect(updates).toEqual(['/groups']);
    await expect(request('/groups', list)).rejects.toMatchObject({ statusCode: 403 });
  });

  it('waits for the server without the option, and when the answer is too old', async () => {
    const { request } = await open();
    answer = () => Response.json({ v: 2 });
    await expect(request('/groups')).resolves.toEqual({ v: 2 });
    vi.setSystemTime(Date.now() + API_CACHE_STALE_MS + 1);
    answer = () => Response.json({ v: 3 });
    await expect(request('/groups', list)).resolves.toEqual({ v: 3 });
  });

  it('never shows an answer from before a saved change, even one that arrives after it', async () => {
    const { request, updates } = await open();
    let late!: (r: Response) => void;
    answer = () => new Promise<Response>((resolve) => (late = resolve));
    await request('/groups', list); // the background reload is now waiting
    answer = () => Response.json({ ok: true });
    await request('/groups', { method: 'POST' });
    late(Response.json({ v: 'before the change' }));
    await settle();
    answer = () => Response.json({ v: 'after the change' });
    await expect(request('/groups', list)).resolves.toEqual({ v: 'after the change' });
    expect(updates).toEqual([]);
  });
});
