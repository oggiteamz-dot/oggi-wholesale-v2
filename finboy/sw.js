// Finboy app service worker — its own scope (/finboy/), so the Wholesale v2 worker at "/" never handles these pages.
// Network first; the last good copy of the app shell is used only when offline.
const CACHE = "finboy-shell-v3";
const SHELL = ["/finboy/", "/finboy/app.css", "/finboy/app.js", "/finboy/manifest.json", "/finboy/icon-192.png", "/finboy/style.js", "/finboy/style.css", "/finboy/review.js", "/finboy/review.css", "/finboy/camera.js", "/finboy/colours.js", "/finboy/colours.css", "/finboy/pics.js", "/finboy/voice.js", "/finboy/categories.js", "/finboy/extras.css", "/finboy/companies.js", "/finboy/links.js", "/finboy/links.css", "/finboy/companies.css", "/finboy/social.js", "/finboy/social.css", "/finboy/messages.js", "/finboy/messages.css", "/finboy/phone.js", "/finboy/zip.js", "/finboy/live.js", "/finboy/screen.js", "/finboy/live.css", "/finboy/video/video.js", "/finboy/video/watch.js", "/finboy/video/ear.js", "/finboy/video/cuts.js", "/finboy/video/video.css", "/finboy/video/mic-worklet.js",
  "/js/lib/vendor/supabase-js.umd.js", "/fonts/inter-latin-400-normal.woff2", "/fonts/inter-latin-500-normal.woff2",
  "/fonts/inter-latin-600-normal.woff2", "/fonts/inter-latin-700-normal.woff2"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith("finboy-") && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;     // Supabase calls and uploads go straight out
  if (!SHELL.includes(u.pathname) && e.request.mode !== "navigate") return;
  const key = e.request.mode === "navigate" ? "/finboy/" : u.pathname;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key)));
});
