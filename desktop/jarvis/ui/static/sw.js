// Jarvis PWA servis çalışanı: arayüz dosyalarını önbelleğe alır, internet yokken de açılır.
// Ağ öncelikli: çevrimiçiyken her zaman en yeni sürüm gelir.
const CACHE = "jarvis-ui-v37";
const SHELL = [
  "./", "index.html", "manifest.webmanifest", "css/hud.css",
  "js/main.js", "js/ui.js", "js/hud.js", "js/store.js", "js/llm.js", "js/tools.js", "js/circuit.js", "js/zip.js",
  "js/backend-local.js", "js/backend-pc.js", "js/voice.js", "js/voices.js", "js/voice-control.js", "js/voice-ui.js", "js/timbre.js", "js/echo.js", "js/live-web.js", "js/live-refusal.js", "js/live-gpt.js", "js/gpt-ui.js", "js/remote-input.js", "js/gemini-free.js", "js/extensions.js", "js/adstudio.js", "js/workshop.js", "js/phone.js", "js/vendor/qrcode.js", "js/vendor/jsqr.js", "js/film.js", "css/film.css",
  "js/maps.js", "js/nav.js", "js/nav-core.js", "css/nav.css", "js/upgrade-local.js", "js/webagent-ui.js", "js/webagent-local.js", "js/livecam.js", "css/webagent.css", "css/sim.css", "js/sim/index.js", "js/sim/panel.js", "js/sim/worker.js", "js/sim/arduino.js", "js/sim/runtime.js", "js/sim/state.js", "js/sim/pi.js",
  "js/vendor/leaflet/leaflet.js", "js/vendor/leaflet/leaflet.css",
  "css/model3d.css", "js/model3d/spec.js", "js/model3d/build.js", "js/model3d/templates.json", "js/model3d/viewer.js", "js/vendor/three/three.bundle.min.js",
  "js/perf.js", "js/panels.js", "js/panel-spec.js", "js/os-layout.js", "js/os-scenes.js", "js/sfx.js", "js/os-ambient.js", "js/os-code.js", "js/os-screen2.js", "screen2.html", "css/panels.css", "css/os.css",
  "js/os-draw.js", "js/os-parts.js", "js/os-projects.js", "js/os-render.js", "js/os-bench.js", "js/os-fire.js", "js/os-paint.js", "js/os-globe.js", "js/os-stage.js", "js/os-film.js", "js/os-kare.js", "js/os-bloom.js", "js/os-cerceve.js", "js/os-zemin.js", "js/os-sol.js", "js/os-sag.js", "js/os-vitrin.js", "js/os-oda.js", "js/os-oda-kit.js", "js/os-director.js", "js/os-control.js", "js/os-voice.js", "js/os-deck.js", "js/os-boot.js", "js/voice-rules.json", "js/pc-voice.js", "js/pc-rules.json", "js/options.js", "js/options.json", "js/jobs.js", "js/care.js", "js/steward.js", "js/agenda.js", "js/weather.js", "js/persona.js", "js/transfer.js", "js/attach.js", "css/science.css", "js/science/chem.js", "js/science/molview.js", "js/science/physics.js", "js/science/physview.js",
  "js/akis.js", "js/akis-bagla.js", "js/madde.js", "js/dal/bagla.js", "js/dal/kopru.js", "js/dal/dallar.js", "js/dal/soz.js", "js/dal/dugum.js", "js/dal/deger.js", "js/dal/dil.js", "js/dal/kos.js", "js/dal/duzen.js", "js/dal/yerlesim.js", "js/dal/pano.js", "js/dal/parca.js", "js/dal/hafiza.js", "js/dal/canli.js", "js/dal/panel-ui.js", "js/dal/cizim.js", "js/os-dal.js", "css/dal.css",
  "js/maker/engine.js", "js/maker/run.js", "js/maker/check.js", "js/maker/body.js", "js/maker/parts.json", "js/maker/projects/index.json",
  ...["repulsor"].flatMap((p) => [`js/maker/projects/${p}.json`, `js/maker/projects/${p}.ino`]),
  ...[300, 500, 600, 700].flatMap((w) => [`fonts/saira-sc-${w}.woff2`, `fonts/saira-sc-${w}-ext.woff2`]),
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/icon.svg",
];

self.addEventListener("install", (e) => {
  // cache: "reload" → tarayıcının HTTP önbelleğindeki eski dosyalar yeni önbelleğe girmesin
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Hatırlatma bildirimine dokununca uygulama öne gelir
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((c) => (c[0] ? c[0].focus() : self.clients.openWindow("./"))));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Yalnızca kendi arayüz dosyalarımız; API'ler, yapay zekâ sağlayıcıları ve PC hiç önbelleğe alınmaz.
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.includes("/api/") || url.pathname.endsWith("/ws")) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
