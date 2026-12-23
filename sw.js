/* Service Worker: App offline, Kartenteile aus dem Cache */
const SHELL = 'navi-shell-v21';
const FILES = ['./', 'index.html', 'app.js?v=21', 'klotz.js?v=21', 'style.css?v=21', 'fonts/pixelify-sans-600.woff2', 'manifest.webmanifest', 'icon.svg', 'icon-192.png',
  'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js', 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css', 'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('navi-shell') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

async function cacheFirst(req, name) {
  const hit = await caches.match(req); if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) { const c = await caches.open(name); c.put(req, res.clone()); }
  return res;
}
async function networkFirst(req, name, fresh) {
  try {
    const res = await fetch(req, fresh ? { cache: 'no-cache' } : undefined);
    if (res.ok) { const c = await caches.open(name); c.put(req, res.clone()); }
    return res;
  } catch (e) { const hit = await caches.match(req); if (hit) return hit; throw e; }
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.hostname === 'tiles.openfreemap.org') {
    if (u.pathname.endsWith('.pbf') && !u.pathname.includes('/fonts/')) e.respondWith(cacheFirst(req, 'navi-tiles'));
    else if (u.pathname.includes('/fonts/') || u.pathname.includes('/sprites/')) e.respondWith(cacheFirst(req, 'navi-map'));
    else e.respondWith(networkFirst(req, 'navi-map'));
    return;
  }
  if (u.hostname === 'unpkg.com') { e.respondWith(cacheFirst(req, SHELL)); return; }
  if (u.origin === self.location.origin) { e.respondWith(networkFirst(req, SHELL, true)); return; }
});
