// NClean POS as an installed app. Pages come from the network, so everyone has the newest version at once; the copy
// kept here is only for when there is no connection. The store's data (/api, other servers) is never kept or touched.
const CACHE = 'nclean-pos-v1';
const PAGE = '/index.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/** Files of older versions go: only what the page just received uses (and what it loads later) stays */
const tidy = async (cache) => {
  const keys = await cache.keys();
  const files = keys.filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
  await Promise.all(files.slice(0, Math.max(0, files.length - 60)).map((r) => cache.delete(r)));
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (/^\/(api|uploads|clients|health|invoice|store|trials)(\/|$)/.test(url.pathname)) return;
    event.respondWith((async () => {
      try {
        const res = await fetch(request);
        if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
          const copy = res.clone();
          event.waitUntil(caches.open(CACHE).then((c) => c.put(PAGE, copy)));
        }
        return res;
      } catch (error) {
        return (await caches.match(PAGE)) || Response.error();
      }
    })());
    return;
  }

  // Built files have a new name in every version, so a kept one is never out of date
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const kept = await cache.match(request);
      if (kept) return kept;
      const res = await fetch(request);
      if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) event.waitUntil(cache.put(request, res.clone()).then(() => tidy(cache)));
      return res;
    })());
  }
});
