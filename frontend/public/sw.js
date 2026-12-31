/* Sportexus PWA Service Worker.
 * Cache static shell and brand assets only.
 * NEVER cache /v1 API, /version.json, /sw.js, cookies, or authenticated HTML.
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

self.addEventListener('install', (event) => {
  // Pre-cache core offline assets.
  // DO NOT call self.skipWaiting() here — allow existing pages to finish their workflows.
  // skipWaiting will only be called when the user confirms the update prompt.
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)));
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
        return (await cache.match('/offline')) || new Response('Offline', { status: 503 });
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
