/* Service Worker الموحد — خدمات جيرود (الكاش + إشعارات Firebase FCM) */
/* يستقبل رسائل FCM مباشرة عبر حدث push، دون تحميل مكتبات خارجية */

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {}
  const msg = { ...(payload.notification || {}), ...(payload.data || {}) };
  const title = msg.title || 'خدمات جيرود';
  const body = msg.body || 'تحديث جديد في مواعيد المياه أو الصيدليات.';
  const url = msg.url || (msg.data && msg.data.url) || './#water';

  event.waitUntil((async () => {
    // إرسال تحديث للصفحة إن كانت مفتوحة (للإشعار الداخلي)
    try {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      windows.forEach((c) => {
        if (c.url.startsWith(self.registration.scope)) {
          c.postMessage({ type: 'PUSH', title, body, url });
        }
      });
    } catch {}

    // إذا أرسل الخادم webpush.notification، Chrome يعرض الإشعار بنفسه — لا نكرر
    if (msg._browserShows === '1') return;

    // رسالة data-only: الـ SW يعرض الإشعار
    try {
      await self.registration.showNotification(title, {
        body,
        icon: './icons/notif-icon.png',
        badge: './icons/badge-v2.png',
        tag: `${msg.tag || 'jeroud'}-${Date.now()}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [200, 100, 200],
        dir: 'rtl',
        lang: 'ar',
        data: { url }
      });
    } catch (e) {
      try { await self.registration.showNotification(title, { body, data: { url } }); } catch {}
    }
  })());
});

const CACHE_VERSION = 'jeroud-shell-199';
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
      .catch(() => caches.match(req).then((hit) => hit || caches.match(req, { ignoreSearch: true })))
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'GET_VERSION') event.source?.postMessage({ type: 'VERSION', version: CACHE_VERSION });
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
