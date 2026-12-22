// Service worker: offline app shell, cached map tiles (weak signal at camp), and push notifications.
const VERSION = 'v14';
const SHELL = `shell-${VERSION}`;
const TILES = 'tiles-v1';
const MAX_TILES = 4000;
const SHELL_FILES = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/data.js', 'js/weather.js', 'js/astro.js', 'js/wind.js', 'js/ui.js', 'js/routes.js',
  'js/views/today.js', 'js/views/map.js', 'js/views/camera.js', 'js/views/log.js', 'js/views/patterns.js', 'js/views/setup.js', 'js/views/intro.js', 'js/views/checkin.js', 'js/views/settings.js', 'js/views/fieldtools.js', 'js/outlook.js', 'js/views/compass.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/suncalc/suncalc.js', 'vendor/supabase/supabase.js',
  'icons/icon-192.png', 'icons/apple-touch-icon.png',
];
const TILE_HOSTS = ['basemap.nationalmap.gov', 'imagery.geographic.texas.gov'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trimTiles() {
  const c = await caches.open(TILES); const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Map tiles (public imagery + the private leaf-off tiles in camp storage): cache-first, so the property
  // still shows with no signal. Private tiles are cached by URL; the request itself carries the session.
  const privateTile = url.pathname.includes('/storage/v1/object/authenticated/camp-private/tiles/');
  if (TILE_HOSTS.includes(url.hostname) || privateTile) {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      const hit = await c.match(req, { ignoreVary: true }); if (hit) return hit; // a new sign-in token must not miss the cache
      try {
        const res = await fetch(req);
        if (res.ok) { c.put(req, res.clone()); trimTiles(); }
        return res;
      } catch { return new Response('', { status: 504 }); }
    })());
    return;
  }

  // App shell (same origin): network-first so updates land, cache when offline.
  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-cache' }); // revalidate so app updates reach the phone
        if (res.ok && !url.pathname.includes('/private/')) (await caches.open(SHELL)).put(req, res.clone());
        return res;
      } catch {
        return (await caches.match(req, { ignoreSearch: true })) || (await caches.match('index.html'));
      }
    })());
  }
  // Everything else (weather, Supabase) goes to the network; the app keeps its own copies.
});

// ---- Push (morning digest) ----
self.addEventListener('push', (e) => {
  let msg = { title: 'Petter Deer Camp', body: 'Open for today’s stands.' };
  try { msg = { ...msg, ...e.data.json() }; } catch { if (e.data) msg.body = e.data.text(); }
  e.waitUntil(self.registration.showNotification(msg.title, { body: msg.body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: msg.url || './#today' } }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const target = new URL(e.notification.data?.url || './#today', self.registration.scope).href;
    for (const c of all) { if ('focus' in c) { c.navigate(target); return c.focus(); } }
    return self.clients.openWindow(target);
  })());
});
