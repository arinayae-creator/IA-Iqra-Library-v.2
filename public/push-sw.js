// Background Web Push & Notification Click handlers imported by the PWA Service Worker
self.addEventListener('push', (event) => {
  let payload = {
    title: 'แจ้งเตือนห้องสมุด IAB IQRA LIBRARY',
    body: 'คุณมีการแจ้งเตือนใหม่จากห้องสมุด',
    url: '/opac',
    tag: 'library-notification',
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: String(parsed.title || payload.title),
          body: String(parsed.body || payload.body),
          url: String(parsed.url || '/opac'),
          tag: String(parsed.tag || payload.tag),
        };
      }
    }
  } catch {
    try {
      const text = event.data ? event.data.text() : '';
      if (text) payload.body = text;
    } catch {
      // Ignore malformed push payload
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      icon: '/pwa-192x192.png',
      badge: '/favicon-32x32.png',
      renotify: true,
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || '/opac';
  const safePath = typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/opac';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          try {
            client.postMessage({ type: 'OPEN_MY_LIBRARY_NOTIFICATIONS', url: safePath });
          } catch {
            // Ignore postMessage failure
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(safePath);
      }
    })
  );
});
