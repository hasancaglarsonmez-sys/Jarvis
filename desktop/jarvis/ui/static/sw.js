// Jarvis PWA servis çalışanı: arayüz dosyalarını önbelleğe alır, internet yokken de açılır.
// Ağ öncelikli: çevrimiçiyken her zaman en yeni sürüm gelir.
const CACHE = "jarvis-ui-v4";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/hud.css",
  "js/main.js", "js/ui.js", "js/hud.js", "js/store.js", "js/llm.js", "js/tools.js", "js/circuit.js", "js/zip.js",
  "js/backend-local.js", "js/backend-pc.js", "js/voice.js", "js/live-web.js", "js/remote-input.js", "js/gemini-free.js", "js/extensions.js", "js/adstudio.js", "js/workshop.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/icon.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Yalnızca kendi arayüz dosyalarımız; API'ler, yapay zekâ sağlayıcıları ve PC hiç önbelleğe alınmaz.
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/") || url.pathname.endsWith("/ws")) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
