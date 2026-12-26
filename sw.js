'use strict';

const CACHE_VERSION = 'jeroud-shell-176';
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
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// 1. التثبيت وحفظ الملفات الأساسية بأمان دون فشل كلي عند ضعف الشبكة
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

// 2. التفعيل وحذف أي نسخ كاش قديمة فوراً
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('jeroud-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// 3. الاستجابة لزر "تحديث الآن" من واجهة التطبيق
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// 4. استراتيجية الفتح الفوري (Stale-While-Revalidate) مع التحديث الصامت في الخلفية
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // استثناء الروابط الخارجية (Google Sheets, Worker, Vercel, Maps) وملف sw.js نفسه
  if (url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cachedResponse =
        (await cache.match(request)) ||
        (await cache.match(request, { ignoreSearch: true }));

      const networkFetch = fetch(request, { cache: 'no-cache' })
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.ok &&
            networkResponse.type === 'basic'
          ) {
            cache.put(request, networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        })
        .catch(() => null);

      if (cachedResponse) {
        return cachedResponse;
      }

      const freshResponse = await networkFetch;
      if (freshResponse) {
        return freshResponse;
      }

      if (request.mode === 'navigate') {
        const fallback = await cache.match('./index.html');
        if (fallback) return fallback;
      }

      return new Response(
        'يبدو أنك غير متصل بالإنترنت حالياً، يرجى التحقق من الشبكة والمحاولة مجدداً.',
        {
          status: 503,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }
        }
      );
    })
  );
});
// 5. استقبال الإشعارات الفورية في الخلفية وإيقاظ الإشعار العائم داخل التطبيق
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

   const options = {
    body,
    icon: './icons/badge-96.png',
    badge: './icons/badge-96.png',
    tag: payload.tag || 'jeroud-alert',
    renotify: true,
    silent: false,
    vibrate: new Array(120, 60, 120),
    dir: 'rtl',
    lang: 'ar',
    data: { url: targetUrl }
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
        for (const client of clientsList) {
          client.postMessage({
            type: 'JEROUD_PUSH_RECEIVED',
            title,
            body,
            url: targetUrl
          });
        }
      })
    ])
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

