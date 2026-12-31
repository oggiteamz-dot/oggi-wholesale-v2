// Estalon app service worker — its own scope (/estalon/), so the Wholesale v2 worker at "/" never handles these pages.
// Network first; the last good copy of the app shell is used only when offline.
const CACHE = "estalon-shell-v36";
const SHELL = ["/estalon/", "/estalon/app.css", "/estalon/app.js", "/estalon/manifest.json", "/estalon/icon-192.png", "/estalon/style.js", "/estalon/style.css", "/estalon/review.js", "/estalon/review.css", "/estalon/camera.js", "/estalon/colours.js", "/estalon/colours.css", "/estalon/pics.js", "/estalon/voice.js", "/estalon/categories.js", "/estalon/extras.css", "/estalon/companies.js", "/estalon/links.js", "/estalon/links.css", "/estalon/companies.css", "/estalon/social.js", "/estalon/social.css", "/estalon/messages.js", "/estalon/messages.css", "/estalon/phone.js", "/estalon/zip.js", "/estalon/edit.js",
  "/js/lib/vendor/supabase-js.umd.js", "/fonts/inter-latin-400-normal.woff2", "/fonts/inter-latin-500-normal.woff2",
  "/fonts/inter-latin-600-normal.woff2", "/fonts/inter-latin-700-normal.woff2"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith("estalon-") && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;     // Supabase calls and uploads go straight out
  if (e.request.mode === "navigate" ? !/^\/estalon\/(index\.html)?$/.test(u.pathname) : !SHELL.includes(u.pathname)) return;     // other pages here (console, privacy) must never be kept as the app
  const key = e.request.mode === "navigate" ? "/estalon/" : u.pathname;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key)));
});
