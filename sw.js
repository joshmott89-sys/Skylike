// Skylike service worker v3: shows phone notifications and opens the app when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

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
