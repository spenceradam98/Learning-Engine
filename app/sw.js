// Lets the app open quickly and work offline (except the AI, which needs the internet).
// Only this app's own files are cached. Calls to AI services always go to the network.
const VERSION = "le-2.12.0";
const FILES = ["./", "index.html", "styles.css", "themes.css", "theme-boot.js", "ui.js", "engine.js", "media.js", "office.js", "deck-editor.js", "slide-design.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];

self.addEventListener("install", (e) => {
  // cache: "reload" skips the browser's own HTTP cache, so a new version never
  // stores an old index.html next to a new ui.js.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, {cache: "reload"})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/api/")) return;
  // Network first so updates show up straight away; the cached copy is the offline fallback.
  // "no-cache" asks the server whether each file changed, so every file comes
  // from the same version of the app right after an update.
  const fresh = e.request.mode === "navigate" ? new Request(url.href, {cache: "no-cache", credentials: "same-origin"}) : new Request(e.request, {cache: "no-cache"});
  e.respondWith(fetch(fresh).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then((m) => m || caches.match("index.html"))));
});
