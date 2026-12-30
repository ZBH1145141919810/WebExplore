/* MODEL ARCHIVE — service worker app-shell cache */
const CACHE_NAME = 'gunpla-archive-v20261230-order1';
const APP_SHELL = [
  '/',
  '/styles.css?v=20261230match1',
  '/app.js?v=20261230order1',
  '/order-center.js?v=20261230order1',
  '/order-input.js?v=20261230order1',
  '/orders.css?v=20261230order1',
  '/model.css?v=20261229g',
  '/model.js?v=20261229i',
  '/favicon.svg',
  '/assets/ai-assistant.jpg',
  '/assets/achievement-night-build.jpg',
  '/assets/achievement-inspiration.jpg',
  '/assets/people-littlebk.jpg',
  '/assets/people-fangsi.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((clients) => Promise.all(clients.map((client) => {
        if (!client.url.startsWith(self.location.origin)) return Promise.resolve();
        return client.navigate(client.url).catch(() => {});
      })))
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pathname = url.pathname;
  const isApi = pathname.startsWith('/api/');
  const isHtml = request.mode === 'navigate' || pathname === '/' || pathname.endsWith('.html');

  if (isApi) return;

  if (isHtml) {
    event.respondWith(
      fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});


