/* القاموس الناطق — Service Worker v2.3 (تحديث فوري مضمون للواجهة + أوفلاين للقاموس بالكامل) */
const CACHE_NAME = 'qamoos-natiq-v2.3';
const APP_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './dict-core.js',
  './dict-extra.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    event.respondWith(
      fetch(req).catch(() => new Response('', { status: 503, statusText: 'Offline' }))
    );
    return;
  }

  // Network-first for HTML, CSS, and app.js so updates appear IMMEDIATELY online,
  // with instant fallback to cached copy when offline.
  const p = url.pathname;
  const isAppShell = req.mode === 'navigate'
    || p.endsWith('/')
    || p.endsWith('.html')
    || p.endsWith('.css')
    || p.endsWith('/app.js')
    || p.endsWith('/manifest.json');

  if (isAppShell) {
    event.respondWith(
      fetch(req).then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return resp;
      }).catch(() =>
        caches.match(req).then((c) => c || caches.match('./index.html'))
      )
    );
    return;
  }

  // Cache-first for heavy dictionary DBs & icons (exact match respects ?v= query!)
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return resp;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
