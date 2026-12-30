import http, {
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from 'node:http';
import https from 'node:https';
import { pipeline } from 'node:stream';
import { constants, createGzip } from 'node:zlib';
import { resolveBackendBaseUrl } from '../lib/http/backend-url';
import {
  HOP_BY_HOP_HEADERS,
  buildUpstreamHeaders,
  resolveProxyConfig,
} from '../lib/http/proxy-forwarding';

/**
 * The `/v1` → API proxy of the production server, in front of Next: the bytes are streamed through instead of each
 * call becoming a Next request (about eight times less processor time). Same policy as the route handler
 * `app/v1/[...path]/route.ts`, which stays for `next dev`, `next start` and the paths left to Next below; a change of
 * behaviour belongs in both.
 */

/** Below the API's own keep-alive (server-lifecycle.ts), so an idle connection is never reused while it closes. */
const IDLE_CONNECTION_MS = 55_000;
const ANSWER_TIMEOUT_MS = 300_000;
/** Smaller answers do not get smaller by compression worth the work. */
const COMPRESS_FROM_BYTES = 1024;
const COMPRESSIBLE =
  /^(application\/(json|problem\+json|javascript)|text\/(?!event-stream)|image\/svg)/i;
const CONNECTION_RESET = new Set(['ECONNRESET', 'EPIPE']);

const agents = {
  'http:': new http.Agent({ keepAlive: true, timeout: IDLE_CONNECTION_MS }),
  'https:': new https.Agent({ keepAlive: true, timeout: IDLE_CONNECTION_MS }),
};

/** The answers next.config.ts adds these to on every path. */
const SECURITY_HEADERS: OutgoingHttpHeaders = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
};

/**
 * The path and query to ask the API for, or null when Next answers: other pages, and `/v1` paths that need
 * normalising (Next redirects or refuses those).
 */
export function apiTarget(url: string | undefined): string | null {
  if (!url?.startsWith('/v1/')) return null;
  const path = url.split('?', 1)[0] ?? '';
  if (path.endsWith('/') || path.includes('//') || path.includes('\\')) return null;
  if (/\/(\.|%2e){1,2}(\/|$)/i.test(path)) return null;
  return url;
}

function sendJson(res: ServerResponse, status: number, body: object): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** As Next reads it: the protocol the browser used, told by the proxy in front. */
function browserProtocol(req: IncomingMessage): string {
  return String(req.headers['x-forwarded-proto'] ?? '').includes('https') ? 'https' : 'http';
}

function inboundHeaders(req: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  return headers;
}

function answerHeaders(upstream: IncomingMessage): OutgoingHttpHeaders {
  const headers: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(upstream.headers)) {
    if (value !== undefined && !HOP_BY_HOP_HEADERS.has(name)) headers[name] = value;
  }
  // Cookies always bind to the web app's own domain.
  const cookies = upstream.headers['set-cookie'];
  if (cookies) headers['set-cookie'] = cookies.map((c) => c.replace(/;\s*domain=[^;]+/gi, ''));
  return { ...headers, ...SECURITY_HEADERS };
}

function shouldCompress(req: IncomingMessage, upstream: IncomingMessage): boolean {
  const { headers } = upstream;
  const length = headers['content-length'];
  return (
    req.method !== 'HEAD' &&
    upstream.statusCode !== 206 &&
    !headers['content-encoding'] &&
    !/no-transform/i.test(headers['cache-control'] ?? '') &&
    COMPRESSIBLE.test(headers['content-type'] ?? '') &&
    (length === undefined || Number(length) >= COMPRESS_FROM_BYTES) &&
    /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/i.test(String(req.headers['accept-encoding'] ?? ''))
  );
}

function sendAnswer(req: IncomingMessage, res: ServerResponse, upstream: IncomingMessage): void {
  const status = upstream.statusCode ?? 502;
  const type = upstream.headers['content-type'] ?? '';

  if (status >= 200 && status < 300 && type.startsWith('text/event-stream')) {
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });
    res.flushHeaders();
    pipeline(upstream, res, () => undefined);
    return;
  }

  const headers = answerHeaders(upstream);
  // A broken answer ends the connection, so the browser never takes half an answer for a whole one.
  const done = (err: Error | null | undefined) => {
    if (err) res.destroy();
  };
  if (shouldCompress(req, upstream)) {
    const vary = headers.vary;
    headers.vary = vary ? `${String(vary)}, Accept-Encoding` : 'Accept-Encoding';
    headers['content-encoding'] = 'gzip';
    res.writeHead(status, upstream.statusMessage, headers);
    pipeline(upstream, createGzip({ level: constants.Z_BEST_SPEED }), res, done);
    return;
  }
  // The bytes are passed on as they are, so their length still holds.
  const length = upstream.headers['content-length'];
  if (length !== undefined) headers['content-length'] = length;
  res.writeHead(status, upstream.statusMessage, headers);
  pipeline(upstream, res, done);
}

/** Answers an API call; false when the request is Next's to answer. */
export function proxyApiRequest(req: IncomingMessage, res: ServerResponse): boolean {
  const path = apiTarget(req.url);
  if (path === null) return false;

  let base: string;
  try {
    base = resolveBackendBaseUrl();
  } catch (err: unknown) {
    console.error('[SPORTEXUS Proxy Error] Missing backend URL:', (err as Error).message);
    sendJson(res, 500, {
      statusCode: 500,
      message:
        'Backend API endpoint is not configured. Please set INTERNAL_API_URL in environment variables.',
      error: 'Configuration Error',
    });
    return true;
  }
  const proxyConfig = resolveProxyConfig(process.env);
  if (!proxyConfig.ok) {
    console.error(
      '[SPORTEXUS Proxy Error] Invalid proxy security configuration:',
      proxyConfig.message,
    );
    sendJson(res, 500, {
      statusCode: 500,
      message: proxyConfig.message,
      error: 'Configuration Error',
    });
    return true;
  }

  const target = `${base}${path}`;
  const headers: OutgoingHttpHeaders = Object.fromEntries(
    buildUpstreamHeaders(inboundHeaders(req), proxyConfig.config, browserProtocol(req)),
  );
  delete headers.expect;
  // This request's own framing, as Node read it.
  const hasBody =
    req.headers['transfer-encoding'] !== undefined ||
    Number(req.headers['content-length'] ?? 0) > 0;
  if (hasBody && req.headers['content-length'] !== undefined) {
    headers['content-length'] = req.headers['content-length'];
  } else if (!hasBody && req.method !== 'GET' && req.method !== 'HEAD') {
    headers['content-length'] = 0;
  }

  const fail = (err: Error) => {
    if (res.destroyed) return;
    console.error(`[SPORTEXUS Proxy Error] Failed to proxy to ${target}:`, err.message);
    sendJson(res, 502, {
      statusCode: 502,
      message: 'Upstream backend service is unavailable or unreachable.',
      error: 'Bad Gateway',
      target: process.env.NODE_ENV !== 'production' ? target : undefined,
    });
  };

  const isRead = req.method === 'GET' || req.method === 'HEAD';
  let current: http.ClientRequest | undefined;

  const ask = (retried: boolean): void => {
    const url = new URL(target);
    const secure = url.protocol === 'https:';
    const upstreamReq = (secure ? https : http).request(url, {
      method: req.method,
      headers,
      agent: secure ? agents['https:'] : agents['http:'],
    });
    current = upstreamReq;
    let answered = false;
    upstreamReq.setTimeout(ANSWER_TIMEOUT_MS, () =>
      upstreamReq.destroy(new Error('No answer from the API in time')),
    );
    upstreamReq.on('response', (upstream) => {
      answered = true;
      sendAnswer(req, res, upstream);
    });
    upstreamReq.on('error', (err: NodeJS.ErrnoException) => {
      if (answered) return;
      // An idle connection closed by the API at the moment it was reused. Only reads are asked again.
      const stale = upstreamReq.reusedSocket && CONNECTION_RESET.has(err.code ?? '');
      if (stale && isRead && !hasBody && !retried && !res.destroyed) ask(true);
      else fail(err);
    });
    if (hasBody) req.pipe(upstreamReq);
    else upstreamReq.end();
  };

  // The browser left: stop a read, a live stream or an unfinished upload. A change already sent whole runs on.
  res.on('close', () => {
    if (!res.writableFinished && (isRead || !req.complete)) current?.destroy();
  });
  ask(false);
  return true;
}
