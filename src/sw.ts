/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
};

// Always activate the latest build immediately so iPhones never stay stuck on stale cached views
self.skipWaiting();
clientsClaim();

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

interface CutPushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  type?: 'completed' | 'alarm' | 'cancelled' | 'test';
}

self.addEventListener('push', (event) => {
  let payload: CutPushPayload = {};
  if (event.data) {
    try {
      payload = event.data.json() as CutPushPayload;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Cut And Grave · Aviso da Máquina';
  const body =
    payload.body || 'Atualização do corte laser na sua estação Cut And Grave.';
  const tag = payload.tag || `cag-push-${Date.now()}`;
  const url = payload.url || '/?mode=iphone';

  const notifOptions: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: payload.type === 'alarm' || payload.type === 'completed',
    vibrate:
      payload.type === 'alarm'
        ? [350, 120, 350, 120, 450]
        : [200, 100, 200, 100, 320],
    data: { url },
  };

  event.waitUntil(self.registration.showNotification(title, notifOptions));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/?mode=iphone') || '/?mode=iphone';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ('focus' in client) {
            return client.focus();
          }
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
