// Keeps the app usable with no signal. Only this site's own files are stored; Supabase and rate lookups always go to the network.
const CACHE = "trip-__BUILD__"; // stamped at build time, so every deploy starts with a fresh cache and drops the old one

const SHARED = "shared-receipt"; // a photo shared into the app waits here until the add-expense form picks it up
const SCANNER = "scanner-__SCANNER__"; // the receipt scanner's big files: kept across deploys, replaced only when the scanner is upgraded
const SHELL = ["/", "/icon.svg", "/apple-icon.png"];
// the start page and icons are saved at install, so the app opens with no signal even before the first visit finishes
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});
// the page tells us which files it loaded (scripts, styles, fonts) and which page it is, so a first visit works offline next time
self.addEventListener("message", (e) => {
  if (e.data?.type !== "warm") return;
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled((e.data.urls || []).filter((u) => new URL(u, self.location.origin).origin === self.location.origin).map((u) => c.add(u)))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== SHARED && k !== SCANNER).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === "POST" && url.origin === self.location.origin && url.pathname === "/share-target") {
    e.respondWith((async () => {
      try {
        const file = (await req.formData()).get("receipt");
        if (file && file.size) await (await caches.open(SHARED)).put("/r", new Response(file, { headers: { "content-type": file.type || "image/jpeg", "x-shared-at": String(Date.now()) } }));
      } catch { /* nothing usable was shared: just open the app */ }
      return Response.redirect("/?go=add", 303);
    })());
    return;
  }
  if (req.method !== "GET" || url.origin !== self.location.origin || req.headers.get("RSC")) return; // Next page-data requests go straight to the network

  if (url.pathname.startsWith("/tesseract/")) {
    // fetched once, then served from the phone, so scanning a second receipt needs no signal and no data
    e.respondWith(caches.open(SCANNER).then(async (cache) => (await cache.match(req)) || fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()).catch(() => {}); return res; })));
    return;
  }

  if (req.mode === "navigate") {
    // pages: fresh when online; on a weak signal (3 seconds) or none, the last seen copy
    const network = fetch(req);
    // never save an error page over a good one; copied before the page reads it
    e.waitUntil(network.then((res) => { if (!res.ok) return; const copy = res.clone(); return caches.open(CACHE).then((x) => x.put(req, copy)); }).catch(() => {}));
    const saved = () => caches.match(req, { ignoreVary: true });
    const slow = new Promise((r) => setTimeout(r, 3000)).then(saved).then((hit) => hit || network); // only this exact page, never the start page
    e.respondWith(Promise.race([network, slow]).catch(async () => (await saved()) || (await caches.match("/", { ignoreVary: true })) || Response.error()));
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
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || "Trip expenses", { body: d.body || "", data: { url: d.url || "/" }, icon: "/apple-icon.png" });
    // the number on the Home Screen icon; opening the trip sets it right again
    if (self.navigator.setAppBadge) await self.navigator.setAppBadge((await self.registration.getNotifications()).length).catch(() => {});
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(e.notification.data.url));
});
