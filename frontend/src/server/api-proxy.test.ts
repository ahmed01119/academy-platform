// @vitest-environment node
import http, { type IncomingMessage, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiTarget, proxyApiRequest } from './api-proxy';

const SECRET = 'test-proxy-secret-0123456789-abcdefghij';
const servers: Server[] = [];

async function listen(listener: RequestListener): Promise<number> {
  const server = http.createServer(listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

/** The web server in front of an API that answers with `api`. */
async function webInFrontOf(api: RequestListener): Promise<number> {
  vi.stubEnv('INTERNAL_API_URL', `http://127.0.0.1:${await listen(api)}/v1`);
  return listen((req, res) => {
    if (!proxyApiRequest(req, res)) res.end('next');
  });
}

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function call(
  port: number,
  path: string,
  options: http.RequestOptions = {},
  body?: string,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, agent: false, ...options }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
      );
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function read(req: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of req) text += String(chunk);
  return text;
}

beforeEach(() => {
  vi.stubEnv('INTERNAL_PROXY_SECRET', SECRET);
  vi.stubEnv('WEB_TRUSTED_PROXY_HOPS', '1');
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('which requests go straight to the API', () => {
  it('takes /v1 calls and leaves pages and unusual paths to Next', () => {
    expect(apiTarget('/v1/players?limit=20')).toBe('/v1/players?limit=20');
    for (const url of ['/', '/login', '/v1', '/v1/', '/v1/players/', '/v1//players', '/v10/x']) {
      expect(apiTarget(url)).toBeNull();
    }
    for (const url of ['/v1/../admin', '/v1/%2e%2e/admin', '/v1/a/..', '/v1/a\\..\\b']) {
      expect(apiTarget(url)).toBeNull();
    }
    // Dots in the query or inside a name are ordinary.
    expect(apiTarget('/v1/files/a..b.png?next=/../x')).not.toBeNull();
  });

  it('hands everything else to Next', async () => {
    const port = await webInFrontOf((_req, res) => res.end('api'));
    expect((await call(port, '/login')).body.toString()).toBe('next');
    expect((await call(port, '/v1/x')).body.toString()).toBe('api');
  });
});

describe('what the API is told about the browser (S1)', () => {
  it('replaces every identity header a browser sends with the trusted address and the secret', async () => {
    let seen: http.IncomingHttpHeaders = {};
    const port = await webInFrontOf((req, res) => {
      seen = req.headers;
      res.end();
    });
    await call(port, '/v1/x', {
      headers: {
        'x-forwarded-for': '6.6.6.6, 41.33.10.20',
        'x-real-ip': '6.6.6.6',
        'x-sportexus-client-ip': '6.6.6.6',
        'x-sportexus-proxy-auth': 'forged',
        'x-forwarded-proto': 'https',
        cookie: 'a=1; b=2',
      },
    });
    expect(seen['x-sportexus-client-ip']).toBe('41.33.10.20');
    expect(seen['x-sportexus-proxy-auth']).toBe(SECRET);
    expect(seen['x-forwarded-for']).toBeUndefined();
    expect(seen['x-real-ip']).toBeUndefined();
    expect(seen['x-forwarded-proto']).toBe('https');
    expect(seen.cookie).toBe('a=1; b=2');
  });

  it('refuses to forward in production without the shared secret', async () => {
    const api = vi.fn<RequestListener>((_req, res) => void res.end());
    const port = await webInFrontOf(api);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('INTERNAL_PROXY_SECRET', '');
    expect((await call(port, '/v1/x')).status).toBe(500);
    expect(api).not.toHaveBeenCalled();
  });
});

describe('answers', () => {
  it('sends the body, the status and the cookies, bound to this domain', async () => {
    const port = await webInFrontOf((req, res) => {
      void read(req).then((text) => {
        res.writeHead(201, {
          'content-type': 'application/json',
          'set-cookie': ['t=1; Domain=api.internal; HttpOnly', 'r=2; HttpOnly'],
        });
        res.end(JSON.stringify({ got: text, method: req.method }));
      });
    });
    const res = await call(port, '/v1/x', { method: 'POST' }, 'مرحبا');
    expect(res.status).toBe(201);
    expect(JSON.parse(res.body.toString())).toEqual({ got: 'مرحبا', method: 'POST' });
    expect(res.headers['set-cookie']).toEqual(['t=1; HttpOnly', 'r=2; HttpOnly']);
    expect(res.headers['x-frame-options']).toBe('DENY');
  });

  it('compresses large JSON when the browser accepts it, and nothing else', async () => {
    const big = JSON.stringify({ text: 'x'.repeat(5000) });
    const port = await webInFrontOf((req, res) => {
      const json = req.url !== '/v1/photo';
      const body = req.url === '/v1/small' ? '{}' : big;
      res.setHeader('content-type', json ? 'application/json' : 'image/png');
      res.setHeader('content-length', Buffer.byteLength(body));
      res.end(body);
    });
    const gzip = { headers: { 'accept-encoding': 'gzip, br' } };
    const res = await call(port, '/v1/big', gzip);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers.vary).toContain('Accept-Encoding');
    expect(gunzipSync(res.body).toString()).toBe(big);
    expect((await call(port, '/v1/big')).body.toString()).toBe(big);
    expect((await call(port, '/v1/small', gzip)).headers['content-encoding']).toBeUndefined();
    expect((await call(port, '/v1/photo', gzip)).headers['content-encoding']).toBeUndefined();
  });

  it('answers 502 without naming the API in production when it cannot be reached', async () => {
    const port = await webInFrontOf((_req, res) => res.end());
    vi.stubEnv('INTERNAL_API_URL', 'http://127.0.0.1:1');
    vi.stubEnv('NODE_ENV', 'production');
    const res = await call(port, '/v1/x');
    expect(res.status).toBe(502);
    expect(res.body.toString()).not.toContain('127.0.0.1');
  });

  it('never passes half an answer as a whole one', async () => {
    const port = await webInFrontOf((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"half":');
      setTimeout(() => res.destroy(), 30);
    });
    await expect(call(port, '/v1/x')).rejects.toThrow();
  });
});

describe('connections', () => {
  it('asks a read again when a kept connection was closed, never a change', async () => {
    let calls = 0;
    const port = await webInFrontOf((req, res) => {
      calls += 1;
      // The second request of the kept connection meets a closed one.
      if (calls === 2) req.socket.destroy();
      else res.end('ok');
    });
    await call(port, '/v1/x');
    expect((await call(port, '/v1/x')).body.toString()).toBe('ok');
    expect(calls).toBe(3);

    calls = 0;
    await call(port, '/v1/x', { method: 'POST' }, 'a');
    expect((await call(port, '/v1/x', { method: 'POST' }, 'a')).status).toBe(502);
    expect(calls).toBe(2);
  });

  it('streams live updates as they come and ends them when the browser leaves', async () => {
    let left: () => void = () => undefined;
    const apiSawLeave = new Promise<void>((resolve) => (left = resolve));
    const port = await webInFrontOf((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('event: ping\n\n');
      res.on('close', left);
    });
    await new Promise<void>((resolve, reject) => {
      const req = http.get(
        {
          host: '127.0.0.1',
          port,
          path: '/v1/realtime/stream',
          agent: false,
          headers: { 'accept-encoding': 'gzip' },
        },
        (res) => {
          expect(res.headers['content-encoding']).toBeUndefined();
          expect(res.headers['x-accel-buffering']).toBe('no');
          res.once('data', (chunk: Buffer) => {
            expect(chunk.toString()).toContain('ping');
            req.destroy();
            resolve();
          });
        },
      );
      req.on('error', reject);
    });
    await apiSawLeave;
  });
});
