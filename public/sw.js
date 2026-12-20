const APP_SHELL_CACHE = 'oya-apply-shell-v1';
const APP_SHELL_URLS = [
  '/',
  '/tracker',
  '/manifest.webmanifest',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
  '/assets/oya-apply-logo.png',
];

const SHARE_DB_NAME = 'oya_share_target_db';
const SHARE_STORE_NAME = 'pending';
const SHARE_KEY = 'latest';

function openShareDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSharedPayload(payload) {
  const db = await openShareDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
    tx.objectStore(SHARE_STORE_NAME).put(payload, SHARE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function handleShareTargetPost(request) {
  try {
    const formData = await request.formData();
    const title = String(formData.get('title') || '').trim();
    const text = String(formData.get('text') || '').trim();
    const url = String(formData.get('url') || '').trim();
    const rawFiles = formData.getAll('files');
    const files = [];
    for (const item of rawFiles) {
      if (item && typeof item === 'object' && typeof item.arrayBuffer === 'function' && item.size > 0) {
        files.push(item);
        if (files.length >= 3) break;
      }
    }

    await saveSharedPayload({
      title,
      text,
      url,
      files,
      createdAt: Date.now(),
    });
  } catch {
    // Redirect cleanly to tracker even if share payload could not be persisted
  }

  return Response.redirect('/tracker?shared=1', 303);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== APP_SHELL_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isAppShellAsset(pathname) {
  return (
    pathname === '/' ||
    pathname === '/tracker' ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/assets/') ||
    pathname.endsWith('.js') ||
    pathname.endsWith('.css') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.woff2') ||
    pathname.endsWith('.svg') ||
    pathname.endsWith('.ico')
  );
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Android Web Share Target target handler
  if (event.request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/share') {
    event.respondWith(handleShareTargetPost(event.request));
    return;
  }

  // Never intercept cross-origin requests or /api/* requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (event.request.method !== 'GET') return;

  // Navigation requests: network first, fallback to cached app shell
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok && (url.pathname === '/' || url.pathname === '/tracker')) {
            const copy = response.clone();
            caches.open(APP_SHELL_CACHE).then((cache) => cache.put(url.pathname, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match('/tracker')) || (await caches.match('/'));
          return cached || Response.error();
        })
    );
    return;
  }

  if (!isAppShellAsset(url.pathname)) return;

  // App shell static assets: stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(APP_SHELL_CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
