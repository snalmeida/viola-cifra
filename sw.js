// Funciona sem internet: busca na rede primeiro e usa a cópia guardada se falhar.
const CACHE = 'viola-cifra';
const FILES = ['./', 'index.html', 'style.css', 'js/tema.js', 'js/music.js', 'js/dsp.js', 'js/importar.js', 'js/extras.js', 'js/biblioteca.js', 'js/app.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
