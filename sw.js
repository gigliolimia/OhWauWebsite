/* Oh Wau, Patitas! app helper: newest pages first, last saved copy when offline.
   Never saves payments, Stripe, client bookings or private pages. */
const V = "ow-app-v1";
const NEVER = [/\/bookings\//, /\/\.netlify\//, /booking\.html/, /pay\.html/, /\/give/, /functions\/give/, /invoice-link\.html/, /admin\.html/, /office\.html/, /account\.html/, /profile\.html/, /formcheck\.html/, /rescue\.json/, /stripe/i];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(["/app.html"])).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (NEVER.some(r => r.test(url.pathname + url.search))) return;
  e.respondWith(fetch(req).then(res => {
    if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(m => m || (req.mode === "navigate" ? caches.match("/app.html") : undefined))));
});
