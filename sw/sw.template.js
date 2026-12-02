// Keeps the app usable with no signal. Only this site's own files are stored; Supabase and rate lookups always go to the network.
const CACHE = "trip-__BUILD__"; // stamped at build time, so every deploy starts with a fresh cache and drops the old one

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || req.headers.get("RSC")) return; // Next page-data requests go straight to the network

  if (req.mode === "navigate") {
    // pages: fresh when online, last seen copy when not (trip pages all share one shell, so any cached trip page opens any trip)
    e.respondWith(fetch(req).then((res) => { const c = res.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return res; })
      .catch(async () => (await caches.match(req)) || (await caches.match("/")) || Response.error()));
    return;
  }
  // scripts, styles, fonts, images: serve the saved copy straight away, refresh it in the background
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(req);
    const fresh = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || fresh;
  }));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* plain-text or empty push */ }
  e.waitUntil(self.registration.showNotification(d.title || "Trip expenses", { body: d.body || "", data: { url: d.url || "/" }, icon: "/apple-icon.png" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(e.notification.data.url));
});
