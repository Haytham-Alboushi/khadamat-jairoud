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
