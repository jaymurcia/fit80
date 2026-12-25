/* Keeps FIT80 working with no signal. Raise the version whenever a file changes. */
const V = 'fit80-v1';
const FILES = ['./', 'index.html', 'style.css', 'data.js', 'core.js', 'player.js', 'ui.js', 'app.webmanifest', 'icon-192.png', 'icon-180.png', 'img/ballsqueeze.jpg','img/burger.jpg','img/cafe.jpg','img/csrow.jpg','img/deadbug.jpg','img/floorpress.jpg','img/glutebridge.jpg','img/goblet.jpg','img/hamcurl.jpg','img/hammer.jpg','img/hero.jpg','img/inclinedb.jpg','img/inclinepress.jpg','img/italian.jpg','img/latraise.jpg','img/legpress.jpg','img/lunge.jpg','img/machlat.jpg','img/pallof.jpg','img/pulldown.jpg','img/pushdown.jpg','img/rdl.jpg','img/revcrunch.jpg','img/rotation.jpg','img/row.jpg','img/seafood.jpg','img/sideplank.jpg','img/steak.jpg','img/stepup.jpg','img/sushi.jpg','img/wristbad.jpg','img/wristflex.jpg','img/wristgood.jpg'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== 'fonts').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url), font = /fonts\.(googleapis|gstatic)\.com/.test(u.host);
  if (u.origin !== location.origin && !font) return;
  /* own files: network first so updates arrive, saved copy when offline. fonts: saved copy first. */
  const net = () => fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(font ? 'fonts' : V).then(s => s.put(e.request, c)); } return r; });
  e.respondWith(font ? caches.match(e.request).then(m => m || net()) : net().catch(() => caches.match(e.request, { ignoreSearch: true }).then(m => m || caches.match('index.html'))));
});