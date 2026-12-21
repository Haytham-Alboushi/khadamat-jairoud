'use strict';

const CACHE_VERSION = 'jeroud-shell-v78';
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './data.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// 1. التثبيت وحفظ الملفات الأساسية بأمان
self.addEventListener('install', (event) => {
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

// 4. استراتيجية الفتح الفوري مع التحديث الصامت في الخلفية
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // استثناء الروابط الخارجية (Google Sheets, Worker, Maps, WhatsApp) وملف sw.js نفسه
  if (url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cachedResponse =
        (await cache.match(request)) ||
        (await cache.match(request, { ignoreSearch: true }));

      // جلب النسخة الأحدث في الخلفية دون تأخير المستخدم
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

      // إذا وُجدت نسخة محفوظة، اعرضها فوراً (سرعة فائقة)
      if (cachedResponse) {
        return cachedResponse;
      }

      // إذا لم توجد نسخة محفوظة (أول زيارة)، انتظر الشبكة
      const freshResponse = await networkFetch;
      if (freshResponse) {
        return freshResponse;
      }

      // في حال انقطاع الإنترنت بالكامل عند فتح الصفحة الرئيسية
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

// 5. جاهزية استقبال الإشعارات الفورية (Web Push) مستقبلاً
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = { title: 'خدمات جيرود', body: 'يوجد تحديث جديد في خدمات المدينة.' };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      dir: 'rtl',
      lang: 'ar',
      vibrate:,
      data: { url: data.url || './' }
    })
  );
});

// 6. فتح التطبيق عند الضغط على الإشعار
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
