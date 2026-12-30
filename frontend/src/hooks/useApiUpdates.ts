import { useEffect, useRef } from 'react';
import { onApiUpdate } from '@/lib/http/request';

/** Several lists of one page usually change together: they make one reload. */
const RELOAD_DELAY_MS = 50;

/** True when `endpoint` is one of `paths` (with or without a query). */
export function isEndpointOf(endpoint: string, paths: readonly string[]): boolean {
  const path = endpoint.split('?')[0];
  return paths.some((p) => p === path);
}

/**
 * Reloads a page when a newer answer replaced the older one it shows (`staleWhileRevalidate` requests). `reload` reads
 * through the API client as usual and gets the new answer from the cache.
 */
export function useApiUpdates(paths: readonly string[], reload: () => void): void {
  const latest = useRef({ paths, reload });
  latest.current = { paths, reload };

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onApiUpdate((endpoint) => {
      if (!isEndpointOf(endpoint, latest.current.paths)) return;
      clearTimeout(timer);
      timer = setTimeout(() => latest.current.reload(), RELOAD_DELAY_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
}
