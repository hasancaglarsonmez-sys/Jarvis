// Navigasyon penceresi: rota önizleme (alternatifler, ulaşım türü), adım adım canlı navigasyon
// (GPS takibi, üstte manevra bandı, sesli yönlendirme, rotadan çıkınca yeniden hesaplama, varış),
// önizleme sürüşü (benzetim) ve Google/Apple Haritalar'a devretme.
import { loadLeaflet, addTiles, getLocation, geocode, haversine } from "./maps.js";
import { MODES, ROUTE_ATTR, getRoutes, NavState, externalLinks, fmtDist, fmtDur, arrowKind, pointAt, bearing, savedPlace, normMode } from "./nav-core.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const RECENT_KEY = "jarvis.navRecent";

const ROT = { straight: 0, "slight right": 40, right: 90, "sharp right": 135, "slight left": -40, left: -90, "sharp left": -135 };
export function arrowSvg(kind) {
  if (kind === "arrive") return `<svg viewBox="0 0 48 48"><path d="M24 4c-7.7 0-14 6-14 13.6C10 28 24 44 24 44s14-16 14-26.4C38 10 31.7 4 24 4z" fill="currentColor"/><circle cx="24" cy="17.5" r="5.5" fill="#06141c"/></svg>`;
  if (kind === "roundabout") return `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"><circle cx="24" cy="22" r="9"/><path d="M24 44V31M33 22h9M38 16l5 6-5 6"/></svg>`;
  if (kind === "uturn") return `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M32 44V18a9 9 0 0 0-18 0v10"/><path d="M7 22l7 8 7-8"/></svg>`;
  const r = ROT[kind] ?? 0;
  return `<svg viewBox="0 0 48 48"><g transform="rotate(${r} 24 24)"><path d="M24 4l12 14h-8v26h-8V18h-8z" fill="currentColor"/></g></svg>`;
}

function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { return []; } }
function remember(to) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([to, ...recent().filter((r) => r.label !== to.label)].slice(0, 8))); } catch { /* */ }
}

function defaultSpeak(text) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "tr-TR"; u.rate = 1.02;
    speechSynthesis.speak(u);
  } catch { /* ses yok */ }
}

/**
 * Hedefi çözümle: "eve", "lat,lng", adres/yer adı → {lat,lng,label}.
 */
export async function resolvePlace(q, { near, home = "", work = "" } = {}) {
  if (q && typeof q === "object" && q.lat != null) return q;
  const saved = savedPlace(q, { home, work });
  if (saved === null) throw new Error(/^(iş|ofis|work)/i.test(String(q)) ? "İş adresi kayıtlı değil (Ayarlar → İş konumu)." : "Ev adresi kayıtlı değil (Ayarlar → Ev konumu).");
  const g = await geocode(saved || q, { near });
  if (!g) throw new Error(`"${q}" bulunamadı.`);
  return { ...g, label: saved ? (/^(iş|ofis|work)/i.test(String(q)) ? "İş" : "Ev") : shortLabel(g.label, q) };
}
const shortLabel = (label, q) => String(label || q || "").split(",").slice(0, 2).map((x) => x.trim()).join(", ") || String(q);

/**
 * Navigasyon penceresini açar.
 * o: { to, toLabel, from, mode, start, simulate, speak, home, work, routes }
 */
export async function openNav(o = {}) {
  document.getElementById("nav")?.remove();
  const root = document.createElement("div");
  root.id = "nav"; root.className = "modal nav-modal";
  root.innerHTML = `<div class="hud-box nav-box">
    <h3>NAVİGASYON <span class="hm" id="nav-hm"></span><button class="nav-x" id="nav-x" title="Kapat">✕</button></h3>
    <div class="nav-search"><input id="nav-q" placeholder="Nereye? (adres, yer, 'eve')" autocomplete="off" enterkeyhint="go"><button class="mini" id="nav-go">ARA</button></div>
    <div class="nav-modes">${Object.entries(MODES).map(([k, m]) => `<button class="mini nav-mode" data-mode="${k}">${m.icon} ${m.label}</button>`).join("")}</div>
    <div class="nav-banner hidden" id="nav-banner"><div class="nav-arrow" id="nav-arrow"></div>
      <div class="nav-btext"><div class="nav-dist" id="nav-dist"></div><div class="nav-instr" id="nav-instr"></div><div class="nav-road" id="nav-road"></div></div>
      <div class="nav-then hidden" id="nav-then"></div></div>
    <div class="nav-stage"><div id="nav-canvas"></div><button class="mini nav-recenter hidden" id="nav-recenter">◎ ORTALA</button>
      <div class="nav-msg hidden" id="nav-msg"></div></div>
    <div class="nav-routes" id="nav-routes"></div>
    <div class="nav-steps hidden" id="nav-steps"></div>
    <div class="nav-bottom">
      <div class="nav-eta"><b id="nav-time">—</b><span id="nav-km"></span><span id="nav-clock"></span></div>
      <div class="nav-actions">
        <button class="mini primary" id="nav-start">▶ BAŞLAT</button>
        <button class="mini" id="nav-sim" title="Rotayı hızlı sürüşle önizle">⏩ ÖNİZLE</button>
        <button class="mini" id="nav-list">☰ ADIMLAR</button>
        <button class="mini" id="nav-mute">🔊</button>
        <a class="mini" id="nav-google" target="_blank" rel="noopener">GOOGLE ↗</a>
        <a class="mini" id="nav-apple" target="_blank" rel="noopener">APPLE ↗</a>
        <button class="mini danger hidden" id="nav-stop">■ BİTİR</button>
      </div>
    </div>
    <div class="nav-foot muted">${ROUTE_ATTR}</div>
  </div>`;
  (document.getElementById("app") || document.body).appendChild(root);
  const $ = (s) => root.querySelector(s);
  const speak = o.speak || defaultSpeak;
  const st = { mode: normMode(o.mode), routes: [], sel: 0, from: o.from || null, to: null, nav: null, watch: null, sim: null, follow: true,
    muted: false, rerouting: false, lastReroute: 0, lastFix: null, heading: 0, wake: null, closed: false, map: null, L: null, layers: [], me: null, dest: null };
  root._nav = st;

  const msg = (t, err = false) => { const el = $("#nav-msg"); el.textContent = t || ""; el.classList.toggle("hidden", !t); el.classList.toggle("err", err); };
  const say = (t) => { if (!st.muted && t) speak(t); };
  const close = () => { stopNav(); st.closed = true; root.remove(); };
  $("#nav-x").onclick = close;
  const onKey = (e) => { if (e.key === "Escape" && document.body.contains(root)) { close(); document.removeEventListener("keydown", onKey); } };
  document.addEventListener("keydown", onKey);
  $("#nav-mute").onclick = () => { st.muted = !st.muted; $("#nav-mute").textContent = st.muted ? "🔇" : "🔊"; if (st.muted) try { speechSynthesis.cancel(); } catch { /* */ } };
  $("#nav-list").onclick = () => $("#nav-steps").classList.toggle("hidden");
  $("#nav-recenter").onclick = () => { st.follow = true; $("#nav-recenter").classList.add("hidden"); if (st.lastFix) st.map.setView(st.lastFix, Math.max(st.map.getZoom(), 16)); };

  // ------------------------------------------------------------ harita
  let L;
  try { L = st.L = await loadLeaflet(); } catch (e) { msg(e.message, true); return root; }
  const map = st.map = L.map($("#nav-canvas"), { zoomControl: false, attributionControl: true }).setView([39.0, 35.0], 6);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  addTiles(L, map, root);
  map.on("dragstart", () => { if (st.nav) { st.follow = false; $("#nav-recenter").classList.remove("hidden"); } });
  setTimeout(() => map.invalidateSize(), 60);

  const meIcon = () => L.divIcon({ className: "nav-me", html: `<div class="nav-me-a" style="transform:rotate(${st.heading}deg)"></div>`, iconSize: [34, 34], iconAnchor: [17, 17] });
  const setMe = (ll) => {
    if (!st.me) st.me = L.marker(ll, { icon: meIcon(), zIndexOffset: 1000, interactive: false }).addTo(map);
    else { st.me.setLatLng(ll); const a = st.me.getElement()?.querySelector(".nav-me-a"); if (a) a.style.transform = `rotate(${st.heading}deg)`; }
  };

  function drawRoutes() {
    st.layers.forEach((l) => map.removeLayer(l)); st.layers = [];
    st.routes.forEach((r, i) => {
      if (i === st.sel || st.nav) return;
      const alt = L.polyline(r.geom, { color: "#5e7c88", weight: 6, opacity: 0.7 }).addTo(map);
      alt.on("click", () => { if (!st.nav) { st.sel = i; drawRoutes(); renderInfo(); } });
      st.layers.push(alt);
    });
    const r = st.routes[st.sel];
    if (!r) return;
    st.layers.push(L.polyline(r.geom, { color: "#5ad8ff", weight: 13, opacity: 0.18 }).addTo(map));
    st.layers.push(L.polyline(r.geom, { color: "#7fe3ff", weight: 6, opacity: 0.95 }).addTo(map));
    if (st.dest) map.removeLayer(st.dest);
    st.dest = L.marker(r.geom.at(-1), { icon: L.divIcon({ className: "nav-dest", html: arrowSvg("arrive"), iconSize: [34, 34], iconAnchor: [17, 32] }) }).addTo(map).bindTooltip(st.to?.label || "Hedef");
  }

  function renderInfo() {
    const r = st.routes[st.sel];
    root.querySelectorAll(".nav-mode").forEach((b) => b.classList.toggle("on", b.dataset.mode === st.mode));
    if (st.to && st.from) {
      const l = externalLinks(st.from, st.to, st.mode);
      $("#nav-google").href = l.google; $("#nav-apple").href = l.apple;
    }
    $("#nav-hm").textContent = st.to ? st.to.label.toUpperCase().slice(0, 40) : "";
    if (!r) { $("#nav-routes").innerHTML = ""; $("#nav-time").textContent = "—"; $("#nav-km").textContent = ""; $("#nav-clock").textContent = ""; return; }
    $("#nav-routes").innerHTML = st.nav ? "" : st.routes.map((x, i) => `<button class="nav-route${i === st.sel ? " on" : ""}" data-i="${i}"><b>${fmtDur(x.duration)}</b><span>${fmtDist(x.distance)}</span><small>${esc(x.summary || (i ? "Alternatif" : "En hızlı"))}</small></button>`).join("");
    $("#nav-routes").querySelectorAll(".nav-route").forEach((b) => (b.onclick = () => { st.sel = +b.dataset.i; drawRoutes(); renderInfo(); }));
    $("#nav-steps").innerHTML = r.steps.map((s, i) => `<div class="nav-step" data-i="${i}"><span class="nav-si">${arrowSvg(arrowKind(s))}</span><span>${esc(s.text)}</span><em>${s.distance && s.type !== "arrive" ? fmtDist(s.distance) : ""}</em></div>`).join("");
    $("#nav-steps").querySelectorAll(".nav-step").forEach((el) => (el.onclick = () => map.setView(r.steps[+el.dataset.i].loc, 17)));
    if (!st.nav) setEta(r.duration, r.distance);
  }
  function setEta(sec, m) {
    $("#nav-time").textContent = fmtDur(sec);
    $("#nav-km").textContent = fmtDist(m);
    const t = new Date(Date.now() + sec * 1000);
    $("#nav-clock").textContent = "VARIŞ " + t.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  }

  async function plan({ keepView = false } = {}) {
    msg("Rota hesaplanıyor…");
    st.routes = []; renderInfo();
    if (st.mode === "transit") {
      msg("Toplu taşıma rotası Google/Apple Haritalar'da açılır (anahtarsız toplu taşıma verisi yok).");
      drawRoutes(); renderInfo();
      return;
    }
    try {
      st.routes = o.routes && !st._usedGiven ? o.routes : await getRoutes(st.from, st.to, st.mode, { exact: st.userMode === "walking" });
      st._usedGiven = true;
      st.sel = 0;
      msg("");
      if (st.routes.switchedFrom === "walking") {
        st.mode = "driving";
        root.querySelectorAll(".nav-mode").forEach((b) => b.classList.toggle("on", b.dataset.mode === st.mode));
        msg(`Yürüyerek çok uzak (${fmtDist(st.routes.walkDistance)}); araç rotası gösteriliyor. Yine de yürümek için 🚶 YÜRÜYÜŞ'e basın.`);
      }
    } catch (e) { msg(e.message, true); renderInfo(); return; }
    drawRoutes(); renderInfo();
    if (!keepView) map.fitBounds(st.routes[0].geom, { padding: [40, 40] });
  }

  // ------------------------------------------------------------ gezinme
  function onFix(fix) {
    if (st.closed || !st.nav) return;
    const ll = [fix.lat, fix.lng];
    if (fix.heading != null && !Number.isNaN(fix.heading) && fix.speed > 0.8) st.heading = fix.heading;
    else if (st.lastFix && haversine({ lat: st.lastFix[0], lng: st.lastFix[1] }, fix) * 1000 > 3) st.heading = bearing(st.lastFix, ll);
    st.lastFix = ll;
    const s = st.nav.update(fix);
    const shown = s.cross < 35 ? pointAt(st.nav.route, s.s) : ll;   // rotaya oturt
    setMe(shown);
    if (st.follow) map.setView(shown, Math.max(map.getZoom(), st.mode === "driving" ? 16 : 17), { animate: true });
    $("#nav-arrow").innerHTML = arrowSvg(arrowKind(s.next));
    const [what, road] = (s.next.text || "").split(" · ");
    $("#nav-dist").textContent = s.next.type === "arrive" && s.toNext < 30 ? "" : fmtDist(s.toNext);
    $("#nav-instr").textContent = what || "";
    $("#nav-road").textContent = road || "";
    const after = st.nav.route.steps[st.nav.route.steps.indexOf(s.next) + 1];
    $("#nav-then").classList.toggle("hidden", !(after && s.toNext < 400 && after.at - s.next.at < 300));
    if (after) $("#nav-then").innerHTML = `SONRA <span>${arrowSvg(arrowKind(after))}</span>`;
    root.querySelectorAll(".nav-step").forEach((el) => el.classList.toggle("on", +el.dataset.i === s.idx + 1));
    setEta(s.remainDur, s.remain);
    s.say.forEach(say);
    if (s.arrived) {
      $("#nav-banner").classList.add("arrived");
      $("#nav-instr").textContent = "VARDINIZ"; $("#nav-road").textContent = st.to?.label || "";
      setTimeout(() => stopNav(true), 4000);
      return;
    }
    if (s.offRoute && !st.rerouting && Date.now() - st.lastReroute > 12000) reroute(fix);
  }
  async function reroute(fix) {
    st.rerouting = true; st.lastReroute = Date.now();
    say("Rota yeniden hesaplanıyor.");
    msg("Rota yeniden hesaplanıyor…");
    try {
      const routes = await getRoutes({ lat: fix.lat, lng: fix.lng }, st.to, st.mode);
      st.routes = routes; st.sel = 0; st.nav.setRoute(routes[0]); st.nav.firstSaid = true;
      drawRoutes(); msg("");
    } catch (e) { msg(e.message, true); }
    st.rerouting = false;
  }
  async function startNav({ simulate = false } = {}) {
    const r = st.routes[st.sel];
    if (!r) { if (st.mode === "transit") window.open(externalLinks(st.from, st.to, "transit").google, "_blank"); return; }
    st.nav = new NavState(r); st.follow = true;
    root.classList.add("navigating");
    ["#nav-start", "#nav-sim"].forEach((s) => $(s).classList.add("hidden"));
    $("#nav-stop").classList.remove("hidden"); $("#nav-banner").classList.remove("hidden", "arrived");
    $("#nav-routes").innerHTML = "";
    drawRoutes();
    try { st.wake = await navigator.wakeLock?.request("screen"); } catch { /* izin yok */ }
    if (simulate) {
      const speed = { driving: 14, cycling: 6, walking: 1.6 }[st.mode] || 10, k = o.simSpeed || 6, tick = 250;
      let d = 0;
      st.sim = setInterval(() => {
        d += speed * k * (tick / 1000);
        const p = pointAt(st.nav.route, d);
        if (!p) return;
        onFix({ lat: p[0], lng: p[1], accuracy: 5 });
      }, tick);
      onFix({ lat: r.geom[0][0], lng: r.geom[0][1], accuracy: 5 });
    } else if (navigator.geolocation) {
      st.watch = navigator.geolocation.watchPosition(
        (pos) => onFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, heading: pos.coords.heading, speed: pos.coords.speed }),
        (e) => msg("Konum alınamıyor: " + (e.message || "izin verilmedi"), true),
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
      const [lat, lng] = r.geom[0];
      onFix({ lat: st.from?.lat ?? lat, lng: st.from?.lng ?? lng, accuracy: st.from?.accuracy || 20 });
    } else msg("Bu cihaz konum vermiyor.", true);
  }
  function stopNav(arrived = false) {
    if (st.watch != null) navigator.geolocation?.clearWatch(st.watch);
    clearInterval(st.sim); st.watch = null; st.sim = null;
    try { st.wake?.release(); } catch { /* */ }
    st.wake = null;
    if (!st.nav) return;
    st.nav = null;
    if (st.closed) return;
    root.classList.remove("navigating");
    ["#nav-start", "#nav-sim"].forEach((s) => $(s).classList.remove("hidden"));
    $("#nav-stop").classList.add("hidden");
    if (!arrived) $("#nav-banner").classList.add("hidden");
    renderInfo();
  }
  $("#nav-start").onclick = () => startNav();
  $("#nav-sim").onclick = () => startNav({ simulate: true });
  $("#nav-stop").onclick = () => { stopNav(); say("Navigasyon bitti."); };
  root.querySelectorAll(".nav-mode").forEach((b) => (b.onclick = async () => {
    if (st.nav || b.dataset.mode === st.mode) return;
    st.mode = st.userMode = b.dataset.mode; await plan({ keepView: true });
  }));

  async function setDestination(q) {
    msg("Hedef aranıyor…");
    try {
      st.to = await resolvePlace(q, { near: st.from, home: o.home, work: o.work });
      remember({ label: st.to.label, lat: st.to.lat, lng: st.to.lng });
      $("#nav-q").value = st.to.label;
    } catch (e) { msg(e.message, true); return false; }
    await plan();
    return true;
  }
  const go = () => { const q = $("#nav-q").value.trim(); if (q && !st.nav) setDestination(q); };
  $("#nav-go").onclick = go;
  $("#nav-q").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });

  // ------------------------------------------------------------ başlangıç
  try {
    if (!st.from) { msg("Konumunuz alınıyor…"); st.from = await getLocation({ home: o.home || "", timeout: 12000 }); }
    setMe([st.from.lat, st.from.lng]); map.setView([st.from.lat, st.from.lng], 14);
  } catch (e) { msg(e.message, true); return root; }
  if (o.to) {
    if (typeof o.to === "object") { st.to = { label: o.toLabel || o.to.label || "Hedef", ...o.to }; $("#nav-q").value = st.to.label; await plan(); }
    else if (!(await setDestination(o.to))) return root;
    if (o.start && st.routes.length) startNav({ simulate: !!o.simulate });
  } else {
    msg("");
    const rec = recent();
    if (rec.length) {
      $("#nav-routes").innerHTML = `<div class="nav-recent">${rec.map((r, i) => `<button class="mini" data-i="${i}">↺ ${esc(r.label)}</button>`).join("")}</div>`;
      $("#nav-routes").querySelectorAll("[data-i]").forEach((b) => (b.onclick = () => { st.to = rec[+b.dataset.i]; $("#nav-q").value = st.to.label; plan(); }));
    }
    renderInfo();
    $("#nav-q").focus();
  }
  return root;
}
