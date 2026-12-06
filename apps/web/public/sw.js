const CACHE_NAME = "auracast-static-v1";
const STATIC_ASSETS = [
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API routes, auth callbacks, or dynamic Next.js RSC payloads
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.searchParams.has("_rsc")
  ) {
    return;
  }

  // Cache-first for static PWA icons & manifest
  if (
    url.pathname === "/manifest.json" ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request))
    );
    return;
  }

  // Network-first for HTML page navigation with clean offline fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline | AuraCast</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#07070a;color:#f4f6fa;font-family:system-ui,sans-serif;padding:24px}.card{max-width:420px;background:#111218;border:1px solid #242836;border-radius:16px;padding:24px}h1{margin:0 0 8px;font-size:18px}p{margin:0 0 18px;color:#a8b0c2;font-size:14px;line-height:1.5}button{min-height:44px;padding:0 18px;border-radius:10px;border:none;background:#38bdf8;color:#04131c;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>Koneksi internet terputus</h1><p>AuraCast memerlukan koneksi internet untuk menyambung ke Google TV Anda. Periksa Wi-Fi atau data seluler lalu coba muat ulang.</p><button onclick="location.reload()">Coba Muat Ulang</button></div></body></html>`,
            {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            }
          )
      )
    );
  }
});
