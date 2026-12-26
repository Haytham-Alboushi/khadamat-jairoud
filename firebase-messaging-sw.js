const fbBase = '1.41.01/sjesaberif/moc.citatsg.www//:sptth'.split('').reverse().join('');
importScripts(`${fbBase}/firebase-app-compat.js`);
importScripts(`${fbBase}/firebase-messaging-compat.js`);
firebase.initializeApp({
  apiKey: "AIzaSyCuKMDvotgBUxqmz8WjmDddicNGlyZGU0E",
  authDomain: 'moc.ppaesaberif.duoriaj'.split('').reverse().join(''),
  projectId: "jairoud",
  storageBucket: "jairoud.firebasestorage.app",
  messagingSenderId: "872733832303",
  appId: "1:872733832303:web:623268d993479318b7099a"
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
