// forme · Service Worker
// Mitteilungen und Start ohne Netz.
// Die App holt sich immer zuerst die neueste Version aus dem Netz, Updates kommen also wie gewohnt an.
// Nur wenn kein Netz da ist (oder es zu lange dauert), nimmt sie die zuletzt gespeicherte Version.
// Daten (Einträge, Fotos) speichert der Service Worker nicht, nur die Dateien der App selbst.

const CACHE = 'forme-app-v2';
const CORE = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
// Zeichnungen der Übungen: ändern sich nie unter demselben Namen, deshalb sind sie auch bei schlechtem Netz sofort da
const FIGS = 'uebungen-1.json';
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@';

// Antworten mit Weiterleitung kann Safari nicht für Seitenaufrufe verwenden: deshalb sauber neu verpacken
async function clean(res){
  if (!res.redirected) return res;
  return new Response(await res.blob(), {status: res.status, statusText: res.statusText, headers: res.headers});
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(CORE.map(async (u) => {
      try { const res = await fetch(new Request(u, {cache: 'reload'})); if (res.ok) await c.put(u, await clean(res)); } catch {}
    }));
    try { if (!(await c.match(FIGS))) { const res = await fetch(FIGS); if (res.ok) await c.put(FIGS, await clean(res)); } } catch {}
    // Die Supabase-Bibliothek gleich mitnehmen, damit schon der erste Start ohne Netz klappt
    try {
      const html = await (await c.match('index.html'))?.text();
      const src = html && html.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"']+/);
      if (src) { const res = await fetch(new Request(src[0], {mode: 'cors', credentials: 'omit'})); if (res.ok) await c.put(src[0], res); }
    } catch {}
  })());
});

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('forme-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Die Bibliothek hat eine feste Version im Namen: einmal geladen, bleibt sie gleich
  if (url.href.startsWith(LIB)) { e.respondWith(libFirst(req)); return; }
  // Alles andere von fremden Adressen (Supabase, Fotos) geht direkt ins Netz
  if (url.origin !== self.location.origin) return;
  if (url.href === new URL(FIGS, self.registration.scope).href) { e.respondWith(libFirst(req)); return; }
  const nav = req.mode === 'navigate';
  const key = nav ? new URL('index.html', self.registration.scope).href : url.origin + url.pathname;
  e.respondWith(netFirst(e, req, key, nav ? 3500 : 5000));
});

function netFirst(e, req, key, wait){
  const net = fetch(req);
  // Jede frische Antwort ersetzt die gespeicherte Version, auch wenn sie erst nach der Wartezeit kommt
  e.waitUntil(net.then(async (res) => {
    if (!res.ok || res.type !== 'basic') return;
    const copy = await clean(res.clone());
    await (await caches.open(CACHE)).put(key, copy);
  }).catch(() => {}));
  return new Promise((resolve) => {
    let done = false;
    const finish = (res) => { if (!done) { done = true; resolve(res); } };
    const fromCache = async () => { const hit = await caches.match(key, {ignoreSearch: true}); if (hit) finish(hit); return !!hit; };
    const t = setTimeout(fromCache, wait);
    net.then((res) => { clearTimeout(t); finish(res); },
      async () => { clearTimeout(t); if (!(await fromCache())) finish(Response.error()); });
  });
}

async function libFirst(req){
  const hit = await caches.match(req.url, {ignoreVary: true});
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req.url, copy)).catch(() => {}); }
  return res;
}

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
