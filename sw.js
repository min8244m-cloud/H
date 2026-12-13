/* Zippy Cut Pro service worker — offline cache + IndexedDB media server.
   Bump CACHE_VERSION whenever core files change.
   Media: recap_bridge.js stores picked/rendered files in IndexedDB
   (db "zippy-web", store "files"). The page requests them as
   ./file?p=<path> and ./movie?k=<key>; this worker serves those URLs
   from IndexedDB with HTTP Range support so <video> seeking works. */
const CACHE_VERSION = 'zippy-cut-pro-v2';
const CORE = [
  './',
  './index.html',
  './recap.html',
  './recap_web.js',
  './recap_bridge.js',
  './manifest.webmanifest',
  './recap_core.js',
  './plan_core.js',
  './zippy_fx.js',
  './story_core.js',
  './poster_core.js',
  './dhamma_core.js',
  './dhamma_spec.js',
  './book_core.js',
  './ve_core.js',
  './video_editor.js',
  './logo.webp',
  './intro.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function idbGet(key) {
  return new Promise((resolve) => {
    const open = indexedDB.open('zippy-web', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const rq = open.result.transaction('files').objectStore('files').get(key);
      rq.onsuccess = () => resolve(rq.result || null);
      rq.onerror = () => resolve(null);
    };
  });
}
function idbFindByKey(wantKey) {
  return new Promise((resolve) => {
    const open = indexedDB.open('zippy-web', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const store = open.result.transaction('files').objectStore('files');
      const keysReq = store.getAllKeys();
      keysReq.onerror = () => resolve(null);
      keysReq.onsuccess = () => {
        const keys = keysReq.result || [];
        // movie files live under web/video/; newest match wins
        const candidates = keys.filter((k) => String(k).indexOf('web/video/') === 0);
        if (!candidates.length) return resolve(null);
        resolve(store.get(candidates[candidates.length - 1]));
      };
    };
  }).then((req) => new Promise((resolve) => {
    if (!req) return resolve(null);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  }));
}
async function serveMedia(req, url) {
  let blob = null;
  if (url.pathname.endsWith('/file') || url.pathname.endsWith('/uri')) {
    const p = url.searchParams.get('p') || url.searchParams.get('u') || '';
    blob = await idbGet(p);
    if (!blob) {
      // fall back to basename match
      const base = p.split('/').pop();
      blob = await idbGet('web/output/' + base);
    }
  } else if (url.pathname.endsWith('/movie')) {
    blob = await idbFindByKey(url.searchParams.get('k') || '');
  }
  if (!blob) return new Response('not found', { status: 404 });
  const type = blob.type || 'application/octet-stream';
  const range = req.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(parseInt(m[2], 10), blob.size - 1) : blob.size - 1;
      if (start <= end) {
        return new Response(blob.slice(start, end + 1), {
          status: 206,
          headers: {
            'Content-Type': type,
            'Content-Range': 'bytes ' + start + '-' + end + '/' + blob.size,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1)
          }
        });
      }
    }
  }
  return new Response(blob, {
    headers: {
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(blob.size)
    }
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // network only for cross-origin

  // Bridge media URLs (IndexedDB files).
  if (/\/(file|movie|uri)$/.test(url.pathname)) {
    event.respondWith(serveMedia(req, url));
    return;
  }

  // Page navigations: network first, fall back to cache (offline app shell).
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  // Same-origin assets (scripts, images, overlays, fonts): cache first,
  // then network and store for next time.
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
