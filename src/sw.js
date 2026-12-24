// FinalVault Service Worker
//
// injectManifest mode (vite-plugin-pwa) -- this file is the real source;
// the build step injects the precache manifest wherever
// self.__WB_MANIFEST appears below, then emits the built result as
// sw.js. Unlike the old generateSW setup, THIS file is what actually
// runs in both dev and production now -- there's no more divergence
// between what public/sw.js contained and what the generated build
// produced.
//
// The three runtime-caching rules below (shell precache is handled by
// precacheAndRoute; R2 preview images and the two font caches are
// registerRoute calls) are a direct translation of the workbox
// runtimeCaching config that used to live in vite.config.js under
// generateSW -- kept at exact parity with what was already live in
// production. No new caching behavior was added here.

// Suppresses Workbox's own verbose dev-mode console logging (every
// precache check, route match, and cache update) without disabling the
// service worker itself -- devOptions.enabled stays true in
// vite.config.js. Workbox's logger checks this flag at the moment each
// log would fire (during actual fetch handling), not once at import
// time, so this being first is what matters, not import hoisting order.
self.__WB_DISABLE_DEV_LOGS = true

import { precacheAndRoute, createHandlerBoundToURL } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'
import { NetworkFirst, CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'
import { CacheableResponsePlugin } from 'workbox-cacheable-response'

// Precache the app shell -- injected at build time by vite-plugin-pwa.
// This replaces the old hand-rolled SHELL_URLS install/fetch logic;
// precacheAndRoute already handles install-time caching and serving
// precached assets network-independently.
precacheAndRoute(self.__WB_MANIFEST)

// Offline navigation fallback (added v1.5.5) -- serves the precached
// index.html for any same-origin navigation request that can't reach the
// network, e.g. reloading a page while offline. Without this,
// precacheAndRoute only serves precached assets by exact URL match, so a
// page reload while offline hit the browser's default offline error page
// instead of the app shell. React Router then resolves the route
// client-side once the shell has loaded, same as any other client-side
// navigation. Deliberately left out of the v1.5.3 generateSW ->
// injectManifest switch to keep that change at exact parity with prior
// production caching behavior -- this is the first addition since then.
//
// Wrapped in try/catch: in dev mode, vite-plugin-pwa's manifest stub is an
// empty array (precacheAndRoute([]) above), so 'index.html' is never
// actually precached -- createHandlerBoundToURL() then throws. Since this
// runs at the service worker's top level, not inside an event handler, an
// unguarded throw here crashes the ENTIRE script's evaluation and silently
// disables everything below it too, including the push notification
// handlers at the bottom of this file (found via a stuck Playwright run:
// registration failing left every push feature dead in dev, not just the
// offline fallback). In production the real build injects a full manifest
// including index.html, so the try always succeeds there -- this only
// changes dev-mode behavior, where there's no offline fallback (fine,
// since the dev server is always reachable anyway).
try {
  registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')))
} catch (err) {
  console.warn('[sw] Skipping offline navigation fallback -- index.html not precached (expected in dev mode):', err)
}

// R2 preview images only -- NOT originals, downloads, watermarks, or
// zip files. Matches the old workbox.runtimeCaching urlPattern exactly.
registerRoute(
  ({ url }) => url.hostname.includes('workers.dev') && url.pathname.includes('/preview/'),
  new NetworkFirst({
    cacheName: 'r2-preview-cache',
    fetchOptions: { credentials: 'omit' },
    plugins: [
      new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 7 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      // v1.7.1: the worker marks a locked pose's picture "no-store" while it
      // is unlocked. Those are shown but never kept on the device.
      { cacheWillUpdate: async ({ response }) => (/no-store/i.test(response.headers.get('Cache-Control') || '') ? null : response) },
    ],
  })
)

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
)

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  })
)

self.skipWaiting()
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})

// --- Push notifications (new in 1.5.3) ---
//
// Payload shape sent by the send-push Edge Function (added later in this
// branch): { title, body, url }. Deliberately minimal -- no icon/badge
// customization for v1, matching the "small, contained" spirit of the
// rest of this feature.
self.addEventListener('push', event => {
  if (!event.data) return

  let payload
  try {
    payload = event.data.json()
  } catch (err) {
    // Malformed or non-JSON payload -- don't let a bad push crash the
    // service worker or surface a blank notification.
    return
  }

  const title = payload.title || 'FinalVault'
  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: payload.url || '/' },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

// Focuses an existing FinalVault tab if one's open (regardless of which
// page it's on), rather than always opening a new tab -- avoids piling
// up duplicate tabs every time a claim notification is tapped.
self.addEventListener('notificationclick', event => {
  event.notification.close()

  const targetUrl = event.notification.data?.url || '/'

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl)
          return client.focus()
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
    })
  )
})
