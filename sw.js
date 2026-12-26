// Permite abrir la aplicación sin cobertura. Red primero, copia guardada si falla.
const CACHE = 'shc-v1';
const FILES = ['./', 'index.html', 'icon.svg', 'manifest.webmanifest', 'css/styles.css', 'js/app.js', 'js/ui.js', 'js/firebase-config.js',
  'js/core/model.js', 'js/core/timing.js', 'js/core/ranking.js', 'js/core/export.js', 'js/core/demo.js', 'js/core/access.js', 'js/core/grading.js',
  'js/store/patch.js', 'js/store/worker.js', 'js/store/localStore.js', 'js/store/firebaseStore.js', 'js/views/public.js', 'js/views/panel.js', 'js/views/student.js',
  ...['app', 'auth', 'firestore'].map((m) => `https://www.gstatic.com/firebasejs/13.5.1/firebase-${m}.js`)];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shc-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const sdk = url.href.startsWith('https://www.gstatic.com/firebasejs/');
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !sdk)) return;
  const saved = () => caches.match(e.request, { ignoreSearch: true });
  const network = () => fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return res;
  });
  e.respondWith(sdk ? saved().then((r) => r ?? network()) : network().catch(async () => (await saved()) ?? Response.error()));
});
