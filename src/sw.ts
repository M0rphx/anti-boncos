/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { DEFAULT_REMINDER, parse_push_payload, safe_path } from './pwa/payload';

declare const self: ServiceWorkerGlobalScope;

// Offline: sama seperti sebelumnya (precache semua aset build + fallback SPA ke index.html).
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

// registerType 'prompt': versi baru menunggu sampai semua tab ditutup, kecuali diminta eksplisit.
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

const ICON = '/icons/icon-192.png';

self.addEventListener('push', (event) => {
  const payload = parse_push_payload(event.data?.text());
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: ICON,
      badge: ICON,
      tag: 'daily-reminder',
      data: { url: payload.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = safe_path((event.notification.data as { url?: unknown } | null)?.url ?? DEFAULT_REMINDER.url);
  const target = new URL(path, self.registration.scope).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Fokus tab yang sudah ada; jangan navigasi ulang supaya catatan yang sedang diketik tidak hilang.
      const existing = windows.find((w) => new URL(w.url).origin === new URL(self.registration.scope).origin);
      if (existing) return void (await existing.focus());
      await self.clients.openWindow(target);
    })(),
  );
});
