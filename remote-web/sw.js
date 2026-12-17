// SteerUI снаружи (/r/ на ноде): держит оболочку, сначала сеть. WebSocket не трогает.
// Код привязки живёт во фрагменте ссылки и сюда не попадает.
const CACHE = 'steer-ui-remote-@STEER_ASSET_VERSION@';
const SHELL = ['/r/', '/r/manifest.webmanifest', '/r/icon-192.png', '/r/boot.js?v=@STEER_ASSET_VERSION@',
  '/r/app.js?v=@STEER_ASSET_VERSION@', '/r/app.css?v=@STEER_ASSET_VERSION@', '/r/jsqr.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('steer-ui-remote-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !SHELL.includes(u.pathname + u.search)) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
