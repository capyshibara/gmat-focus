const CACHE = "clarity-gmat-shell-v1";

self.addEventListener("install", (event) => {
  const root = new URL(self.registration.scope).pathname;
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([root, `${root}manifest.webmanifest`])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).then((response) => {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match(event.request).then((cached) => cached || caches.match(new URL(self.registration.scope).pathname))));
});
