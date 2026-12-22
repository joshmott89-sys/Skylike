// Skylike service worker v4: keeps a copy of the app so it opens without internet, shows phone notifications, and opens
// the app when one is tapped.
/* The copy is only a fallback. With internet, everything comes from the site exactly as it would without this file, so a
   new version is never held back. Each time a page loads, its files are saved as one complete set; only a complete set is
   ever used, so an old page can't end up with new parts. */
const SET = 'skylike-app-', NOW = 'skylike-now';
const EXTRAS = ['vendor/supabase-js-2.49.4.js', 'vendor/591.supabase.js', 'fonts/nunito-latin-wght-normal.woff2', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];
const abs = f => new URL(f, self.registration.scope).href;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => { await self.clients.claim(); try { await keep(await fetch(abs('./'), {cache: 'no-cache'})); } catch {} })()));

async function currentSet() { const m = await (await caches.open(NOW)).match(abs('set')); const name = m && await m.text(); return name && await caches.has(name) ? caches.open(name) : null; }
// Save a page and every file it loads as one set, then switch to it. Any file missing: keep the set we had.
async function keep(res) {
  if (!res || !res.ok) return;
  const html = await res.text(), v = (html.match(/const APP_VERSION = '([^']+)'/) || [])[1]; if (!v) return;
  const name = SET + v, c = await caches.open(name), files = [...new Set(html.match(/js\/[\w-]+\.js/g) || []), 'css/app.css'].map(f => abs(f + '?v=' + v)).concat(EXTRAS.map(abs));
  for (const f of files) { if (await c.match(f)) continue; const r = await fetch(f); if (!r.ok) return; await c.put(f, r); }
  await c.put(abs('page'), new Response(html, {headers: {'Content-Type': 'text/html; charset=utf-8'}}));
  await (await caches.open(NOW)).put(abs('set'), new Response(name));
  for (const k of await caches.keys()) if (k.startsWith(SET) && k !== name) await caches.delete(k);
}
const savedPages = new Set(); // pages that opened from the copy: their files come from the copy too
const wait = ms => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || !r.url.startsWith(self.registration.scope) || u.searchParams.has('check') || (r.cache === 'no-store' && r.mode !== 'navigate')) return;
  if (r.mode === 'navigate') {
    const path = u.pathname.slice(new URL(self.registration.scope).pathname.length); if (path && path !== 'index.html') return;
    e.respondWith((async () => {
      const net = fetch(r), saved = async () => { const c = await currentSet(), p = c && await c.match(abs('page')); if (p && e.resultingClientId) savedPages.add(e.resultingClientId); return p; };
      net.catch(() => {});
      try { const res = await (u.searchParams.has('r') ? net : Promise.race([net, wait(7000)])); if (res.status < 500) { e.waitUntil(keep(res.clone()).catch(() => {})); return res; } return (await saved()) || res; }
      catch { return (await saved()) || net; }
    })());
  } else e.respondWith((async () => {
    const copy = async () => { const c = await currentSet(); return c && c.match(r.url); };
    if (savedPages.has(e.clientId)) { const hit = await copy(); if (hit) return hit; }
    try { const res = await fetch(r); if (res.ok || res.status === 304) return res; return (await copy()) || res; } catch (err) { const hit = await copy(); if (hit) return hit; throw err; }
  })());
});

// Android groups several notifications from one site under Chrome's own "two squares" icon. So Skylike keeps a single
// notification: a new one folds anything still unread into its text ("Also: …"), and the sunrise badge stays in the bar.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {body: e.data ? e.data.text() : ''}; }
  e.waitUntil((async () => {
    const old = await self.registration.getNotifications();
    const earlier = old.flatMap(n => (n.data && n.data.items) || [{title: n.title}]).filter(x => x.title && x.title !== d.title && (!d.tag || x.tag !== d.tag)).slice(0, 4);
    old.forEach(n => n.close());
    const items = [{title: d.title || 'Skylike', tag: d.tag || ''}, ...earlier];
    await self.registration.showNotification(d.title || 'Skylike', {
      body: (d.body || '') + (earlier.length ? '\nAlso: ' + earlier.map(x => x.title).join(' · ') : ''),
      icon: 'icon-192.png',
      badge: 'badge-96.png',
      tag: 'skylike',
      renotify: true,
      data: {url: d.url || './', items}
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const c of all) { if (c.url.startsWith(self.registration.scope)) { await c.focus(); try { c.navigate(url); } catch {} return; } }
    await self.clients.openWindow(url);
  })());
});
