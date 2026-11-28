// Service worker: app-shell offline (cache-first) + kaarttegels die je al zag.
// VERSION wordt bij elke deploy door de GitHub Action vervangen door de commit-hash.
const VERSION = 'dev';
const SHELL = `shell-${VERSION}`;
const TILES = 'tiles-v1';
const MAX_TILES = 600;

// Elk bestand van de app. test/sw.test.js controleert dat deze lijst volledig is.
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/app.js',
  './js/api.js',
  './js/db.js',
  './js/device.js',
  './js/ui.js',
  './js/core/course.js',
  './js/core/geo.js',
  './js/core/handicap.js',
  './js/core/round.js',
  './js/core/scoring.js',
  './js/core/stats.js',
  './js/views/banen.js',
  './js/views/historiek.js',
  './js/views/kaart.js',
  './js/views/ronde.js',
  './js/views/scorekaart.js',
  './js/views/spelers.js',
  './vendor/leaflet/leaflet.css',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/images/layers.png',
  './vendor/leaflet/images/layers-2x.png',
  './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/marker-icon-2x.png',
  './vendor/leaflet/images/marker-shadow.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // OSM-tegels: cache-first, zodat de kaart van een baan die je al bekeek offline werkt.
  if (url.hostname === 'tile.openstreetmap.org') {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) {
          await c.put(req, res.clone());
          const keys = await c.keys();
          for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
        }
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // Alles van een ander domein (Worker, Overpass): gewoon netwerk.
  if (url.origin !== self.location.origin) return;

  // App-shell: cache-first; navigaties vallen terug op index.html.
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch {
      if (req.mode === 'navigate') return (await c.match('./index.html')) || Response.error();
      return Response.error();
    }
  })());
});
