/* Service Worker الموحد — خدمات جيرود (الكاش + إشعارات Firebase FCM) */
const fbBase = '1.41.01/sjesaberif/moc.citatsg.www//:sptth'.split('').reverse().join('');
importScripts(`${fbBase}/firebase-app-compat.js`);
importScripts(`${fbBase}/firebase-messaging-compat.js`);

firebase.initializeApp({
  apiKey: 'AIzaSyCuKMDvotgBUxqmz8WjmDddicNGlyZGU0E',
  authDomain: 'moc.ppaesaberif.duoriaj'.split('').reverse().join(''),
  projectId: 'jairoud',
  storageBucket: 'jairoud.firebasestorage.app',
  messagingSenderId: '872733832303',
  appId: '1:872733832303:web:623268d993479318b7099a'
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || payload.data?.title || 'خدمات جيرود';
  const body = payload.notification?.body || payload.data?.body || 'تحديث جديد في مواعيد المياه أو الصيدليات.';
  const targetUrl = payload.data?.url || './#water';

  return self.registration.showNotification(title, {
    body,
    badge: './icons/badge-96.png',
    tag: `${payload.data?.tag || 'jeroud'}-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    dir: 'rtl',
    lang: 'ar',
    data: { url: targetUrl }
  });
});

const CACHE_VERSION = 'jeroud-shell-186';
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './data.js',
  './app.js',
  './share.js',
  './manifest.webmanifest',
  './icons/favicon-32.png',
  './icons/apple-touch-icon.png',
  './icons/badge-96.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      await Promise.allSettled(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put('./index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scopeUrl = self.registration.scope;
  const rawTarget = String(event.notification.data?.url || './').replace(/^\.\//, '');
  const targetUrl = new URL(rawTarget, scopeUrl).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if (client.url.startsWith(scopeUrl) && 'focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
