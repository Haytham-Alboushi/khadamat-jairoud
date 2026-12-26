/* Service Worker — خدمات جيرود */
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
  './icons/icon-512.png',
  './icons/maskable-512.png'
];

// 1. التثبيت وتخزين ملفات الواجهة الأساسية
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

// 2. التفعيل وحذف الكاش القديم فوراً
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

// 3. استراتيجية جلب الملفات (شبكة أولاً مع الرجوع للكاش عند انقطاع الإنترنت)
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

// 4. استقبال أمر التحديث الفوري من التطبيق
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// 5. استقبال الإشعارات الفورية من Cloudflare وإيقاظ الهاتف حتى والتطبيق مغلق
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const title = payload.title || 'خدمات جيرود';
  const body = payload.body || 'تحديث جديد في مواعيد المياه أو الصيدليات.';
  const targetUrl = payload.url || './#water';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      badge: './icons/badge-96.png',
      tag: `${payload.tag || 'jeroud'}-${Date.now()}`,
      renotify: true,
      requireInteraction: true,
      dir: 'rtl',
      lang: 'ar',
      data: { url: targetUrl }
    })
  );
});

// 6. فتح التطبيق المثبت عند لمس الإشعار (مع الحفاظ على مسار المستودع scope)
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
