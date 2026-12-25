// Offline support for Progress trackers.
// Tries the network first so updates arrive whenever you are online,
// and falls back to the saved copy when you are offline.
const CACHE = 'progress-trackers-v11';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'trackers-state').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !isFont) return;

  e.respondWith(
    // no-cache: always ask the server whether there is a newer version
    (isFont ? fetch(req) : fetch(req, { cache: 'no-cache' }))
      .then(res => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});

// Tapping a reminder opens the tracker it is about.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL('./' + ((e.notification.data || {}).hash || ''), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const win = list[0];
    if (!win) return self.clients.openWindow(url);
    return win.focus().then(c => (c || win).navigate(url));
  }));
});

// The push itself is empty. The text comes from the copy the app keeps on this phone.
self.addEventListener('push', e => e.waitUntil((async () => {
  let s = { items: [] };
  try { s = await (await (await caches.open('trackers-state')).match('state.json')).json(); } catch (err) {}
  const d = new Date(), two = n => String(n).padStart(2, '0');
  const date = d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  const now = d.getHours() * 60 + d.getMinutes(), day = (d.getDay() + 6) % 7;
  const due = s.items.filter(i => {
    const late = now - (+i.time.slice(0, 2) * 60 + +i.time.slice(3));
    return i.days[day] && late >= 0 && late < 90 && !(i.done && i.date === date);
  });
  const show = (title, body, tag, hash) => self.registration.showNotification(title, { body, tag, icon: 'icon-192.png', data: { hash } });
  const who = s.name ? ', ' + s.name : '';
  // Phones require every push to show something.
  if (!due.length) return show('Trackers', 'Take a look at today' + who + '.', 't-general', '#home');
  await Promise.all(due.map(i => show(i.name, i.date === date && i.dn ? `${i.dn} of ${i.n} done today. Time to finish it${who}.` : `Not done yet today${who}.`, 't-' + i.id, '#t-' + i.id + '-today')));
})()));
