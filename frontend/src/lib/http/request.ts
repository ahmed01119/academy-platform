import { API_BASE_URL } from '@/config/env';
import { localizeApiMessage } from './api-messages';
import { API_CACHE_STALE_MS, API_CACHE_TTL_MS } from '@/config/constants';
import { ApiError } from './api-error';
import { getActiveTenantIdHeader } from './active-tenant';
import {
  executeSingleFlightTokenRefresh,
  runSessionReplacement,
  TransientRefreshError,
} from './token-refresh';

/** Auth endpoints that must never carry an `x-tenant-id` header. */
const AUTH_ENDPOINTS_WITHOUT_TENANT_HEADER = [
  '/auth/login',
  '/auth/register',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-email',
  '/auth/resend-verification',
  '/academy-applications/reply',
];

/** Endpoints where a 401 is a real answer, not an expired access token. */
const NO_AUTO_REFRESH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/verify-email',
  '/auth/resend-verification',
  '/academy-applications/reply',
];

export interface RequestOptions extends RequestInit {
  _retry?: boolean;
  skipCache?: boolean;
  /**
   * Lists shown again and again (players, groups, sessions...): an answer older than the short cache is returned at
   * once and a new one is loaded behind it; pages listen with `useApiUpdates` and reload when it differs.
   */
  staleWhileRevalidate?: boolean;
  /** A successful answer replaces this device's session cookies (password change); see runSessionReplacement. */
  replacesSession?: boolean;
  /**
   * Sends the request for this academy instead of the open one (platform staff choosing the academy in a form,
   * owner decision 2026-11-29). It has its own cache entries.
   */
  tenantId?: string;
}

interface CacheItem {
  data: unknown;
  timestamp: number;
}

/**
 * Short-lived GET cache keyed by tenant + endpoint, plus in-flight de-duplication.
 * Any successful mutation clears the whole cache.
 */
const memoryCache = new Map<string, CacheItem>();
const inFlightRequests = new Map<string, Promise<unknown>>();
/** Grows whenever the cache is cleared: an answer asked for before that may be out of date and is not kept. */
let cacheGeneration = 0;

export function clearApiCache(): void {
  cacheGeneration += 1;
  memoryCache.clear();
  inFlightRequests.clear();
}

type ApiUpdateListener = (endpoint: string) => void;
const updateListeners = new Set<ApiUpdateListener>();

/** Tells when a background reload brought a different answer than the one already shown. */
export function onApiUpdate(listener: ApiUpdateListener): () => void {
  updateListeners.add(listener);
  return () => void updateListeners.delete(listener);
}

/** Loads a newer answer behind a stale one that is already on screen. */
async function revalidate(endpoint: string, options: RequestOptions, key: string): Promise<void> {
  const shown = memoryCache.get(key);
  const generation = cacheGeneration;
  try {
    const data = await request(endpoint, { ...options, staleWhileRevalidate: false });
    if (JSON.stringify(data) === JSON.stringify(shown?.data)) return;
  } catch (err) {
    // Offline or a server problem: keep what is shown. A refusal (removed, no longer allowed) must reach the page.
    if (!(err instanceof ApiError) || err.statusCode >= 500) return;
    if (generation === cacheGeneration) memoryCache.delete(key);
  }
  if (generation === cacheGeneration) updateListeners.forEach((listener) => listener(endpoint));
}

/**
 * Single entry point for every backend call:
 * same-origin `/v1`, cookies included, tenant header, one transparent
 * refresh-and-retry on 401, uniform `ApiError` on failure.
 */
export async function request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');

  const activeTenantId = options.tenantId || getActiveTenantIdHeader();
  const cacheKey = `${activeTenantId || 'global'}:${endpoint}`;
  const shouldSkipCache = options.skipCache || headers.get('x-no-cache') === 'true';

  if (isGet && !shouldSkipCache) {
    const cached = memoryCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < API_CACHE_TTL_MS) {
      return cached.data as T;
    }
    if (
      options.staleWhileRevalidate &&
      cached &&
      Date.now() - cached.timestamp < API_CACHE_STALE_MS
    ) {
      if (!inFlightRequests.has(cacheKey)) void revalidate(endpoint, options, cacheKey);
      return cached.data as T;
    }
    const inFlight = inFlightRequests.get(cacheKey);
    if (inFlight) {
      return inFlight as Promise<T>;
    }
  }

  const generation = cacheGeneration;
  const fetchPromise = (async () => {
    const isAuthEndpoint = AUTH_ENDPOINTS_WITHOUT_TENANT_HEADER.some((path) =>
      endpoint.startsWith(path),
    );
    if (activeTenantId && !headers.has('x-tenant-id') && !isAuthEndpoint) {
      headers.set('x-tenant-id', activeTenantId);
    }

    const { _retry, skipCache, staleWhileRevalidate, replacesSession, tenantId, ...fetchOptions } =
      options;
    void _retry;
    void skipCache;
    void staleWhileRevalidate;
    void tenantId;
    const send = () =>
      fetch(`${API_BASE_URL}${endpoint}`, {
        ...fetchOptions,
        headers,
        credentials: 'include',
      });
    const response = replacesSession ? await runSessionReplacement(send) : await send();

    const shouldTryRefresh =
      response.status === 401 &&
      !options._retry &&
      !NO_AUTO_REFRESH_PATHS.some((path) => endpoint.startsWith(path));

    if (shouldTryRefresh) {
      let refreshed: Awaited<ReturnType<typeof executeSingleFlightTokenRefresh>>;
      try {
        refreshed = await executeSingleFlightTokenRefresh();
      } catch (err) {
        if (err instanceof TransientRefreshError) {
          // Still signed in: report a retryable connection problem instead of a 401.
          throw new ApiError(
            'تعذر الاتصال بالخادم، حاول مرة أخرى (Connection problem, please try again)',
            503,
            'NETWORK_UNAVAILABLE',
          );
        }
        throw err;
      }
      if (refreshed) {
        return request<T>(endpoint, {
          ...options,
          _retry: true,
        });
      }
    }

    const contentType = response.headers.get('content-type');
    const isJson = contentType && contentType.includes('application/json');
    const data = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const errorData = typeof data === 'object' && data !== null ? data : {};
      const message =
        (errorData as { message?: string | string[] }).message ??
        `Request failed with status ${response.status}`;
      const code = (errorData as { code?: string }).code;
      const finalMessage = localizeApiMessage(
        code,
        Array.isArray(message) ? message.join(', ') : message,
      );
      throw new ApiError(finalMessage, response.status, code, data);
    }

    if (isGet) {
      if (generation === cacheGeneration)
        memoryCache.set(cacheKey, { data, timestamp: Date.now() });
    } else {
      clearApiCache();
    }

    return data as T;
  })();

  if (isGet && !shouldSkipCache) {
    inFlightRequests.set(cacheKey, fetchPromise);
    try {
      return (await fetchPromise) as T;
    } finally {
      if (inFlightRequests.get(cacheKey) === fetchPromise) inFlightRequests.delete(cacheKey);
    }
  }

  return fetchPromise as Promise<T>;
}
