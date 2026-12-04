// Forevian minimal privacy-safe PWA service worker
// Policy: Never cache API routes, auth flows, or private financial responses.
// Only pre-cache the offline fallback shell & public icons so offline navigation
// degrades cleanly while Firestore persistentLocalCache handles synced data.
const CACHE_NAME = "forevian-shell-v1";
const SHELL_ASSETS = [
  "/offline",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__")) {
    return;
  }

  // Only provide offline fallback for top-level document navigations;
  // do not cache authenticated HTML responses.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match("/offline");
        return cached || new Response("Offline", { status: 503 });
      })
    );
  }
});
