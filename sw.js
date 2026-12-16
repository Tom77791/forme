// forme · Service Worker
// Nur für Mitteilungen. Er speichert nichts zwischen, Updates der App kommen also wie gewohnt an.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {body: e.data ? e.data.text() : ''}; }
  const opts = {
    body: typeof d.body === 'string' ? d.body : '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    data: {url: typeof d.url === 'string' ? d.url : './'},
  };
  if (typeof d.tag === 'string' && d.tag) opts.tag = d.tag;
  e.waitUntil(self.registration.showNotification(typeof d.title === 'string' && d.title ? d.title : 'forme', opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  let url = new URL(e.notification.data?.url || './', self.registration.scope);
  if (!url.href.startsWith(self.registration.scope)) url = new URL(self.registration.scope);
  const go = url.hash.slice(1);
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope)) {
        c.postMessage({go});
        return c.focus();
      }
    }
    return self.clients.openWindow(url.href);
  })());
});
