import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import {
  HOP_BY_HOP_HEADERS,
  buildUpstreamHeaders,
  resolveProxyConfig,
} from '@/lib/http/proxy-forwarding';

/** The live-updates endpoint (server-sent events). */
export const REALTIME_STREAM_PATH = 'realtime/stream';

/** A server-sent events answer, streamed through instead of buffered. */
export function isEventStream(res: Pick<Response, 'ok' | 'headers'>): boolean {
  return res.ok && (res.headers.get('content-type') ?? '').startsWith('text/event-stream');
}

/** Response headers that describe the upstream body as sent, not the decoded body fetch() hands us. */
const DECODED_BODY_HEADERS = new Set(['content-encoding', 'content-length']);

/**
 * Resolves the backend base URL at RUNTIME.
 * In production, it strictly requires INTERNAL_API_URL (or NEXT_PUBLIC_API_BASE_URL).
 * It will NEVER fall back to localhost in production.
 */
export function resolveBackendBaseUrl(): string {
  const configured = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;

  if (configured && configured.trim()) {
    return configured.trim().replace(/\/v1\/?$/, '');
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'CRITICAL CONFIGURATION ERROR: INTERNAL_API_URL is required in production mode. Refusing to proxy to localhost.',
    );
  }

  // Development only fallback
  return 'http://127.0.0.1:3001';
}

async function handleProxy(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const { path } = await params;
  const subPath = (path || []).join('/');

  let backendBase: string;
  try {
    backendBase = resolveBackendBaseUrl();
  } catch (err: unknown) {
    console.error('[SPORTEXUS Proxy Error] Missing backend URL:', (err as Error).message);
    return NextResponse.json(
      {
        statusCode: 500,
        message:
          'Backend API endpoint is not configured. Please set INTERNAL_API_URL in environment variables.',
        error: 'Configuration Error',
      },
      { status: 500 },
    );
  }

  const query = req.nextUrl.search || '';
  const targetUrl = `${backendBase}/v1/${subPath}${query}`;

  // S1: strip every client-supplied identity header, then attach the real client IP (from the trusted hop) and
  // the shared secret. Production fails safe when the proxy security configuration is missing.
  const proxyConfig = resolveProxyConfig(process.env);
  if (!proxyConfig.ok) {
    console.error(
      '[SPORTEXUS Proxy Error] Invalid proxy security configuration:',
      proxyConfig.message,
    );
    return NextResponse.json(
      { statusCode: 500, message: proxyConfig.message, error: 'Configuration Error' },
      { status: 500 },
    );
  }
  const forwardHeaders = buildUpstreamHeaders(
    req.headers,
    proxyConfig.config,
    req.nextUrl.protocol.replace(':', ''),
  );

  // Prepare request body for mutation methods
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  let body: ArrayBuffer | undefined;
  if (hasBody) {
    try {
      body = await req.arrayBuffer();
    } catch {
      // Body may be empty
    }
  }

  try {
    const upstreamRes = await fetch(targetUrl, {
      method: req.method,
      headers: forwardHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: 'manual',
      // A live stream ends upstream when the browser leaves.
      signal: subPath === REALTIME_STREAM_PATH ? req.signal : undefined,
    });

    // Live updates (server-sent events, owner decision 2026-11-29) are passed through as they arrive; everything
    // else is read whole, as before.
    if (isEventStream(upstreamRes)) {
      return new NextResponse(upstreamRes.body, {
        status: upstreamRes.status,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    const responseBody = await upstreamRes.arrayBuffer();

    // Prepare response headers
    const resHeaders = new Headers();
    upstreamRes.headers.forEach((val, key) => {
      const lower = key.toLowerCase();
      // Skip set-cookie here as we handle it with getSetCookie(). fetch() has already decompressed the body, so the
      // upstream content-encoding / content-length describe bytes we are not sending: forwarding them makes the
      // browser fail with ERR_CONTENT_DECODING_FAILED (seen behind Railway's compressing edge).
      if (
        lower !== 'set-cookie' &&
        !HOP_BY_HOP_HEADERS.has(lower) &&
        !DECODED_BODY_HEADERS.has(lower)
      ) {
        resHeaders.set(key, val);
      }
    });

    // Forward Set-Cookie headers accurately to preserve HttpOnly auth cookies
    const setCookies =
      typeof upstreamRes.headers.getSetCookie === 'function'
        ? upstreamRes.headers.getSetCookie()
        : [];

    for (const cookie of setCookies) {
      // Sanitize any domain attribute so cookies always bind to the frontend's domain
      const sanitizedCookie = cookie.replace(/;\s*domain=[^;]+/gi, '');
      resHeaders.append('set-cookie', sanitizedCookie);
    }

    return new NextResponse(responseBody, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: resHeaders,
    });
  } catch (err: unknown) {
    console.error(
      `[SPORTEXUS Proxy Error] Failed to proxy to ${targetUrl}:`,
      (err as Error).message,
    );
    return NextResponse.json(
      {
        statusCode: 502,
        message: 'Upstream backend service is unavailable or unreachable.',
        error: 'Bad Gateway',
        target: process.env.NODE_ENV !== 'production' ? targetUrl : undefined,
      },
      { status: 502 },
    );
  }
}

// Streams are never cached or pre-rendered.
export const dynamic = 'force-dynamic';

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const OPTIONS = handleProxy;
export const HEAD = handleProxy;
