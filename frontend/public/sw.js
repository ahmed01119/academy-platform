/* Sportexus PWA Service Worker.
 * Cache static shell and brand assets only.
 * NEVER cache /v1 API, /version.json, /sw.js, cookies, or authenticated HTML.
 * The one page kept is quick attendance, to open it without a connection (2026-12-31): its HTML is the same for every
 * user, the players come from the copy the page keeps on the device.
 */

// If running on local development/host, self-unregister immediately to prevent stale chunk 404s
if (
  typeof self !== 'undefined' &&
  self.location &&
  (self.location.hostname === 'localhost' ||
    self.location.hostname === '127.0.0.1' ||
    self.location.hostname === '[::1]')
) {
  if (self.registration && typeof self.registration.unregister === 'function') {
    self.registration.unregister();
  }
}

const VERSION = 'sportexus-shell-6e2f9b0d1d3a-mvu8sufe';
const PRECACHE = ['/offline', '/manifest.webmanifest', '/icon-192.png', '/apple-touch-icon.png'];

const OFFLINE_PAGE = '/attendance/branch';

/** Keeps the page and the files it needs, so a refused or partial answer never replaces a working copy. */
async function keepPage(path) {
  const response = await fetch(path);
  if (!response.ok || response.redirected) return;
  const html = await response.clone().text();
  const cache = await caches.open(VERSION);
  // The page's data may cut a file name in two; its whole name is also in the page's tags.
  const files = new Set(
    (html.match(/static\/(?:chunks|css|media)\/[^"'\\\s?)]+\.(?:js|css|woff2)/g) || []).map(
      (f) => `/_next/${f}`,
    ),
  );
  await Promise.all(
    [...files].map(async (file) => {
      if (!(await cache.match(file))) await cache.add(file);
    }),
  );
  await cache.put(path, response);
}

self.addEventListener('install', (event) => {
  // Pre-cache core offline assets.
  // DO NOT call self.skipWaiting() here — allow existing pages to finish their workflows.
  // skipWaiting will only be called when the user confirms the update prompt.
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      // Its scripts too, or its buttons do nothing without a connection. Best effort.
      .then(() => keepPage('/offline').catch(() => undefined)),
  );
});

self.addEventListener('activate', (event) => {
  // Clean up older caches and claim control of open clients safely
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

function isApiRequest(url) {
  return url.pathname.startsWith('/v1') || url.pathname.includes('/v1/');
}

function isBypassedAsset(url) {
  // Never cache version metadata or service worker file itself
  return url.pathname === '/version.json' || url.pathname === '/sw.js' || isApiRequest(url);
}

function isStaticAsset(url) {
  if (isBypassedAsset(url)) {
    return false;
  }
  return (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/brand/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.svg')
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Network-only for API, version manifest, and SW
  if (isBypassedAsset(url)) {
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      }),
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(VERSION);
        const page = url.pathname === OFFLINE_PAGE ? await cache.match(OFFLINE_PAGE) : undefined;
        return page || (await cache.match('/offline')) || new Response('Offline', { status: 503 });
      }),
    );
  }
});

// A phone notification sent by the API (backend push.service.ts): { title, body, href }.
self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // Not one of ours: show the plain notice below, the browser requires a visible notification.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Sportexus', {
      body: message.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      dir: 'auto',
      data: { href: message.href },
    }),
  );
});

// A tap opens the page of the notification, in the tab that is already open when there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const href = event.notification.data && event.notification.data.href;
  // Only pages of this site.
  const target = new URL(typeof href === 'string' ? href : '/', self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      for (const client of windows) {
        try {
          await client.focus();
          await client.navigate(url);
          return;
        } catch {
          // This window cannot be used: try the next one, or open a new one.
        }
      }
      await self.clients.openWindow(url);
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'KEEP_OFFLINE_PAGE') {
    // Best effort: the next visit tries again.
    event.waitUntil(keepPage(OFFLINE_PAGE).catch(() => undefined));
  }
  if (event.data && event.data.type === 'CLEAR_STATIC_CACHE') {
    event.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key.startsWith('sportexus-shell-'))
              .map((key) => caches.delete(key)),
          ),
        ),
    );
  }
});
