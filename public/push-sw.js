/* Web Push Notification Service Worker Extension for LimeCircle */
self.addEventListener('push', (event) => {
  let payload = {
    title: 'LimeCircle Membership',
    body: 'You have a new membership update.',
    url: '/',
    tag: 'limecircle-update',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text();
    }
  }

  const options = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || 'limecircle-update',
    renotify: true,
    data: {
      url: payload.url || '/',
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
        if (!targetUrl.startsWith(self.location.origin)) {
          return self.clients.openWindow(targetUrl);
        }
      }
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
