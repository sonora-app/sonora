// SONORA 0.8.19 player layout release
const BASE = '/'
const CACHE = 'sonora-shell-v0.8.19-root-final'
const SHELL = [BASE, BASE + 'index.html', BASE + 'manifest.webmanifest', BASE + 'sonora-s.svg?v=0.8.19', BASE + 'apple-touch-icon.png?v=0.8.19', BASE + 'pwa-192.png?v=0.8.19', BASE + 'pwa-512.png?v=0.8.19']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)))
  self.skipWaiting()
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('sonora-shell-') && key !== CACHE).map(key => caches.delete(key))
  )))
  self.clients.claim()
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok) {
      const copy = response.clone()
      caches.open(CACHE).then(cache => cache.put(event.request, copy))
    }
    return response
  }).catch(() => caches.match(BASE + 'index.html'))))
})
