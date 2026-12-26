// Jarvis OS · 2. MONİTÖR: ikinci ekranda açılan pencere (PC uygulamasında 2. monitörde tam ekran açılır,
// tarayıcıda "2. monitör" ile açılan pencere). Ana pencereden BroadcastChannel ile gelen projeyi, panelleri, kodu,
// olay günlüğünü, durumu ve ses tayfını gösterir: ortada büyük görünüm (panel yoksa proje), altta küçük resimler,
// solda canlı kod ve görünüşler, sağda parçalar ve günlük. Kendi verisi yoktur; ana ekrandaki gerçek veriyi çizer.

import { ambient, codeSource } from "./os-ambient.js";
import { Bench } from "./os-bench.js";
import { codeWindow } from "./os-code.js";
import { ground } from "./os-stage.js";
import { renderPanel } from "./panels.js";
import { normalizePanel, KINDS } from "./panel-spec.js";
import { animate, canvasFitter } from "./perf.js";
import { play } from "./sfx.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s) => document.querySelector(s);
const win = (cls, code, title, extra = "") => `<section class="ws-win s2-w ${cls}"><header class="ws-head"><span class="ws-code">${code}</span><span class="ws-title">${title}</span>${extra}</header><div class="ws-body"></div><i class="ws-side"></i><i class="ws-c tl"></i><i class="ws-c tr"></i><i class="ws-c bl"></i><i class="ws-c br"></i></section>`;

const bench = new Bench({ projects: async () => [], read: async () => "" });
const ws = { state: "idle", spec: null, specT: 0, bench,
  spectrum(n) { if (!this.spec || performance.now() - this.specT > 600) return null; const a = this.spec, out = new Array(n); for (let i = 0; i < n; i++) out[i] = a[Math.floor((i / n) * a.length)] || 0; return out; } };

document.getElementById("app").innerHTML = `<div id="s2" data-state="idle">
  <canvas id="ws-grid"></canvas><canvas id="s2-amb"></canvas><div id="ws-scan"></div>
  <header class="s2-top"><b>J.A.R.V.I.S.</b><span>MONİTÖR 2</span><span id="s2-link" class="off">ANA EKRAN BEKLENİYOR</span>
    <span id="s2-st">HAZIR</span><span id="s2-clock"></span><button id="s2-full" title="Tam ekran (F11)">⛶</button></header>
  ${win("s2-code", "K-02", "KOD")}
  ${win("s2-view", "P-14", "GÖRÜNÜŞLER")}
  ${win("s2-main", "M-00", '<span id="s2-title">PROJE</span>', '<span class="ws-tick" id="s2-kind"></span><button class="ws-b" id="s2-x" title="Paneli kapat">✕</button>')}
  <div class="s2-thumbs" id="s2-thumbs"></div>
  ${win("s2-parts", "P-13", '<span id="s2-side">PARÇALAR</span>')}
  ${win("s2-log", "T-02", "OLAY GÜNLÜĞÜ")}
</div>`;

const source = codeSource(() => bench), anims = [ambient($("#s2-amb"), ws, { columns: 5, source })];
const code = codeWindow($(".s2-code .ws-body"), source);
anims.push((t) => code.tick(t));
/** Proje çizimi olan tuval: paint(bench, g, W, H, dpr). */
const scene = (host, paint, every = 1) => {
  const c = document.createElement("canvas"); c.className = "s2-big"; host.appendChild(c); const fit = canvasFitter(c, 1.5); bench.bind(c, { rotate: every === 1 }); let n = 0;
  return (t) => { if (!c.isConnected || n++ % every) return; const { g, W, H, dpr } = fit(); if (W < 40 || H < 40) return; bench.tick(t); paint(bench, g, W, H, dpr); };
};
const stage = $(".s2-main .ws-body"), logEl = document.createElement("pre");
logEl.className = "s2-logpre"; $(".s2-log .ws-body").appendChild(logEl);
anims.push(scene($(".s2-view .ws-body"), (b, ...a) => b.views(...a), 2));
// sağ üst: ortada panel varsa projenin küçük çizimi, yoksa patlatılmış parça listesi
anims.push(scene($(".s2-parts .ws-body"), (b, ...a) => (cur ? b.main(...a, { compact: true }) : b.parts(...a)), 2));

// ---------------------------------------------------------------- paneller
const list = new Map();   // id → panel
let cur = "", ctrl = null, big = null;
const head = () => { $("#s2-side").textContent = cur ? "PROJE" : "PARÇALAR"; };
const showProject = () => {
  ctrl?.destroy(); ctrl = null; stage.innerHTML = ""; big = scene(stage, (b, ...a) => b.main(...a));
  $("#s2-title").textContent = "PROJE"; $("#s2-kind").textContent = ""; $("#s2-x").hidden = true; head();
};
const select = (id) => {
  const p = list.get(id);
  if (!p) { cur = ""; showProject(); thumbs(); return; }
  cur = id; big = null; ctrl?.destroy(); stage.innerHTML = ""; $("#s2-x").hidden = false; head();
  const box = document.createElement("div"); stage.appendChild(box);
  ctrl = renderPanel(box, p);
  $("#s2-title").textContent = String(p.title || "").toLocaleUpperCase("tr");
  $("#s2-kind").textContent = KINDS[p.kind] || p.kind;
  stage.closest(".ws-win").classList.remove("ws-build"); void stage.offsetWidth; stage.closest(".ws-win").classList.add("ws-build");
  thumbs();
};
const thumbs = () => {
  const el = $("#s2-thumbs");
  el.innerHTML = [...list.values()].reverse().slice(0, 7).map((p, i) => {
    const img = p.kind === "media" ? (p.items || []).find((m) => m.thumb || m.type === "image") : null;
    return `<button class="s2-th ${p.id === cur ? "on" : ""}" data-id="${esc(p.id)}" style="--i:${i}"><span>${esc(KINDS[p.kind] || p.kind)}</span><b>${esc(p.title)}</b>${img ? `<img alt="" referrerpolicy="no-referrer" src="${esc(img.thumb || img.url)}">` : ""}</button>`;
  }).join("");
  el.querySelectorAll(".s2-th").forEach((b) => { b.onclick = () => { select(b.dataset.id); play("click"); }; });
};
const addPanel = (raw) => {
  const p = normalizePanel(raw);
  if (!p.id) p.id = "s2-" + Date.now().toString(36);
  list.delete(p.id); list.set(p.id, p);
  while (list.size > 12) list.delete(list.keys().next().value);
  select(p.id); play("build");
  log("sys", `PANEL ← ${p.title}`);
};
const closePanel = (id, tell = false) => {
  if (id === "all") list.clear(); else list.delete(id);
  if (tell && id) bc?.postMessage({ t: "s2-close", id });
  if (id === "all" || id === cur) select([...list.keys()].at(-1) || "");
  else thumbs();
};
$("#s2-x").onclick = () => { if (cur) { closePanel(cur, true); play("close"); } };

// ---------------------------------------------------------------- günlük
const lines = [];
function log(k, x) {
  const t = new Date().toLocaleTimeString("tr-TR", { hour12: false });
  lines.push(`<span class="t">${t}</span> <span class="k k-${esc(k)}">${k === "tool" ? "$" : esc(String(k).toUpperCase().slice(0, 3))}</span> ${esc(String(x).slice(0, 200))}`);
  if (lines.length > 160) lines.splice(0, lines.length - 160);
  logEl.innerHTML = lines.join("\n");
  logEl.parentNode.scrollTop = 1e9;
}

// ---------------------------------------------------------------- ana pencereyle bağlantı
let lastBeat = 0;
const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("jarvis-os") : null;
const setLink = () => { const ok = performance.now() - lastBeat < 6000, el = $("#s2-link"); el.textContent = ok ? "ANA EKRAN BAĞLI" : "ANA EKRAN BEKLENİYOR"; el.classList.toggle("off", !ok); };
if (bc) {
  bc.onmessage = (e) => {
    const m = e.data || {};
    lastBeat = performance.now();
    switch (m.t) {
      case "m-beat": if (m.state) setState(m.state); break;
      case "panel": if (m.p) addPanel(m.p); break;
      case "close": closePanel(m.id || "all"); break;
      case "code": code.push(m.text, m.lang, m.title); break;
      case "log": log(m.k || "sys", m.x || ""); break;
      case "state": setState(m.s); break;
      case "spec": ws.spec = m.a; ws.specT = performance.now(); break;
      case "project": if (m.prj) bench.adopt(m.prj, { i: m.i }); break;   // ana ekranda açılan proje
      case "view": bench.cmd(m.a, m.arg); break;                          // "parçalarına ayır", "render al"…
      case "focus": try { window.focus(); } catch { /* */ } break;
    }
    setLink();
  };
  bc.postMessage({ t: "s2-hello" });
  setInterval(() => { bc.postMessage({ t: "s2-beat" }); setLink(); }, 2000);
  addEventListener("pagehide", () => bc.postMessage({ t: "s2-bye" }));
}
function setState(s) {
  ws.state = s || "idle";
  $("#s2").dataset.state = ws.state;
  $("#s2-st").textContent = { idle: "HAZIR", thinking: "DÜŞÜNÜYOR", acting: "UYGULUYOR", speaking: "KONUŞUYOR", listening: "DİNLİYOR" }[ws.state] || ws.state.toUpperCase();
}

// ---------------------------------------------------------------- tam ekran (⛶ / F11), saat, zemin
const full = () => {
  if (window.pywebview) { fetch("/api/app/window", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "fullscreen2" }) }).catch(() => {}); return; }
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {});
};
$("#s2-full").onclick = full;
addEventListener("keydown", (e) => { if (e.key === "F11") { e.preventDefault(); full(); } });
const clock = () => { $("#s2-clock").textContent = new Date().toLocaleString("tr-TR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" }).toUpperCase(); };
clock(); setInterval(clock, 10000);
const grid = () => { const c = $("#ws-grid"), dpr = Math.min(1.5, devicePixelRatio || 1), g = c.getContext("2d"); c.width = innerWidth * dpr; c.height = innerHeight * dpr; g.scale(dpr, dpr); ground(g, innerWidth, innerHeight); };
grid(); addEventListener("resize", grid);

showProject();
setLink();
animate((now) => { const t = now / 1000; for (const a of anims) a(t); big?.(t); }, { fps: 30 });
