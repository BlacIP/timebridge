/* TimeBridge service worker. The build (scripts/build-sw.mjs) fills in
 * PRECACHE (every file of the built app) and CACHE (a hash of them), so a
 * new build installs as a new version and the whole app works offline. */
const CACHE = '__CACHE__';
const PRECACHE = __PRECACHE__;
const NETWORK_TIMEOUT_MS = 3500;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' skips the browser's HTTP cache so a new version installs from fresh copies.
      .then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Analytics and other sites: leave to the browser. The API has its own offline copy in the app.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/cal/') || url.pathname === '/ics') return;
  // Built scripts and styles have the content hash in their names: they never change.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(networkFirst(event));
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone()).catch(() => {});
  return res;
}

// Online: the freshest page. Offline or slow: the saved copy, so the app still opens instantly.
async function networkFirst(event) {
  const { request } = event;
  const cache = await caches.open(CACHE);
  const network = fetch(request).then((res) => {
    if (res.ok && !new URL(request.url).search) cache.put(request, res.clone()).catch(() => {});
    return res;
  });
  const guarded = network.catch(() => null);
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS));

  let res = await Promise.race([guarded, timeout]);
  if (res) return res;

  event.waitUntil(guarded.then(() => undefined)); // let the request finish and refresh the cache
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;

  res = await guarded; // nothing saved yet: wait for the network after all
  if (res) return res;
  if (request.mode === 'navigate') {
    const shell = await cache.match('/');
    if (shell) return shell;
  }
  return Response.error();
}

/* ---------- Push notifications (reminders, clock-change alerts) ---------- */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  // iOS revokes push permission from apps that receive a push without showing a notification, so always show one.
  event.waitUntil(self.registration.showNotification(data.title || 'TimeBridge', {
    body: data.body || '',
    tag: data.tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((w) => w.url.startsWith(self.registration.scope));
    if (open) {
      await open.focus();
      open.postMessage({ type: 'open-url', url }); // jump to the event's day without a reload
      return;
    }
    await self.clients.openWindow(url);
  })());
});
