// Jarvis OS · 2. MONİTÖR: ikinci ekranda açılan pencere (PC uygulamasında 2. monitörde tam ekran açılır,
// tarayıcıda "2. monitör" ile açılan pencere). Ana pencereden BroadcastChannel ile gelen projeyi, panelleri, kodu,
// araç işlerini, olay günlüğünü, dikteyi ve ses tayfını gösterir. Pencereler ana ekrandaki gibi dağınık durur:
// ortada büyük görünüm (panel yoksa proje), çevresinde üst üste binen kod, görünüşler, parçalar, ses, günlük ve arkada
// kablolu pencere ağı. Kendi verisi yoktur; ana ekrandaki gerçek veriyi çizer.

import { ambient, codeSource } from "./os-ambient.js";
import { Bench } from "./os-bench.js";
import { codeWindow } from "./os-code.js";
import { cableLayer, flowBoard, ground, linkNet, voiceScene } from "./os-stage.js";
import { dictation } from "./film.js";
import { hintLines, loadRules } from "./os-voice.js";
import { renderPanel } from "./panels.js";
import { normalizePanel, KINDS } from "./panel-spec.js";
import { animate, canvasFitter } from "./perf.js";
import { play } from "./sfx.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s) => document.querySelector(s), TOP = 34;
const STATE = { idle: "HAZIR", thinking: "DÜŞÜNÜYOR", acting: "UYGULUYOR", speaking: "KONUŞUYOR", listening: "DİNLİYOR" };
let order = 0;
const win = (cls, id, code, title, body = "", extra = "") => `<section class="ws-win s2-w ${cls}" data-id="${id}" style="--n:${order++}"><header class="ws-head"><span class="ws-code">${code}</span><span class="ws-title">${title}</span>${extra}</header><div class="ws-body">${body}</div><i class="ws-side"></i><i class="ws-c tl"></i><i class="ws-c tr"></i><i class="ws-c bl"></i><i class="ws-c br"></i></section>`;
const big = '<canvas class="s2-big"></canvas>';

const bench = new Bench({ projects: async () => [], read: async () => "" });
// ana ekrandaki Workshop'un çizimlere gereken kadarı (os-stage.js sahneleri bunu okur)
const ws = {
  state: "idle", spec: null, specT: 0, bench, link: {}, procs: [], lines: [], lastSay: "", planF: null, hints: [], wins: new Map(),
  onDesk: () => true, cable() {},
  /** Ağın üstüne binen pencerelerin payı: solda görünüşler, üstte büyük görünüm, altta küçük paneller. */
  inset: () => { const e = $("#s2-wins"), W = e.clientWidth, H = e.clientHeight; return { l: 4 + W * 0.016, r: 6, t: H * 0.042, b: list.size > 1 ? H * 0.2 : 0 }; },
  spectrum(n, time) {
    const live = this.spec && performance.now() - this.specT < 600, out = (this.out ||= new Float32Array(64)); let on = 0;
    for (let i = 0; i < n; i++) { const v = live ? this.spec[Math.floor((i / n) * this.spec.length)] || 0 : 0; out[i] += (v - out[i]) * (v > out[i] ? 0.5 : 0.12); on = Math.max(on, out[i]); }
    return on > 0.012 ? out.subarray(0, n) : null;
  },
};

document.body.dataset.glass = localStorage.getItem("jarvis.os.glass") || "2";
document.getElementById("app").innerHTML = `<div id="s2" data-state="idle">
  <canvas id="ws-grid"></canvas><canvas id="s2-amb"></canvas><div id="ws-scan"></div>
  <header class="s2-top"><b>J.A.R.V.I.S.</b><span>MONİTÖR 2</span><span id="s2-link" class="off">ANA EKRAN BEKLENİYOR</span>
    <span id="s2-st">HAZIR</span><span id="s2-clock"></span><button id="s2-full" title="Tam ekran (F11)">⛶</button></header>
  <div id="s2-wins">
    <div class="s2-net">${big}</div>
    ${win("s2-view", "view", "P-14", "GÖRÜNÜŞLER")}
    ${win("s2-main", "main", "M-00", '<span id="s2-title">PROJE</span>', "", '<span class="ws-tick" id="s2-kind"></span><button class="ws-b" id="s2-x" title="Paneli kapat">✕</button>')}
    ${win("s2-voice", "globe", "C-00", "SES", big + '<div id="flank-r"><div id="dictation"></div></div><div id="core-label"><div id="status-text">HAZIR</div></div>')}
    ${win("s2-parts", "parts", "P-13", '<span id="s2-side">PARÇALAR</span>')}
    ${win("s2-flow", "proc", "R-01", "İŞLEMLER", big)}
    ${win("s2-log", "term", "T-02", "OLAY GÜNLÜĞÜ", '<pre class="s2-logpre"></pre>')}
    ${win("s2-code", "code", "K-02", "KOD")}
    <div class="s2-thumbs" id="s2-thumbs"></div>
    <canvas id="s2-fx"></canvas>
  </div>
</div>`;
document.querySelectorAll("#s2-wins > .ws-win").forEach((el) => ws.wins.set(el.dataset.id, { id: el.dataset.id, el }));
ws.wins.set("net", { id: "net", el: $(".s2-net") });

const source = codeSource(() => bench), anims = [ambient($("#s2-amb"), ws, { columns: 5, source })];
const code = codeWindow($(".s2-code .ws-body"), source);
anims.push((t) => code.tick(t));
/** Proje çizimi olan tuval: paint(bench, g, W, H, dpr). */
const scene = (host, paint, every = 1) => {
  const c = document.createElement("canvas"); c.className = "s2-big"; host.appendChild(c); const fit = canvasFitter(c, 1.5); bench.bind(c, { rotate: every === 1 }); let n = 0;
  return (t) => { if (!c.isConnected || n++ % every) return; const { g, W, H, dpr } = fit(); if (W < 40 || H < 40) return; bench.tick(t); paint(bench, g, W, H, dpr); };
};
/** Sahne tuvali (ağ, ses, işlemler, kablolar): her n karede bir. */
const stage2 = (c, make, every = 1) => { const f = make(c, ws); let n = 0, last = 0; return (t) => { if (n++ % every) return; const dt = last ? Math.min(0.2, t - last) : 0.03; last = t; if (c.clientWidth > 30) f(t, dt); }; };
const stage = $(".s2-main .ws-body"), logEl = $(".s2-logpre");
anims.push(stage2($(".s2-net canvas"), linkNet, 2), stage2($(".s2-voice canvas"), voiceScene), stage2($(".s2-flow canvas"), flowBoard, 3), stage2($("#s2-fx"), cableLayer));
anims.push(scene($(".s2-view .ws-body"), (b, ...a) => b.views(...a), 2));
// sağda: ortada panel varsa projenin küçük çizimi, yoksa patlatılmış parça listesi
anims.push(scene($(".s2-parts .ws-body"), (b, ...a) => (cur ? b.main(...a, { compact: true }) : b.parts(...a)), 2));
const band = dictation($("#dictation"));

// ---------------------------------------------------------------- paneller
const list = new Map();   // id → panel
let cur = "", ctrl = null, mainScene = null;
const head = () => { $("#s2-side").textContent = cur ? "PROJE" : "PARÇALAR"; };
const showProject = () => {
  ctrl?.destroy(); ctrl = null; stage.innerHTML = ""; mainScene = scene(stage, (b, ...a) => b.main(...a));
  $("#s2-title").textContent = "PROJE"; $("#s2-kind").textContent = ""; $("#s2-x").hidden = true; head();
};
const select = (id) => {
  const p = list.get(id);
  if (!p) { cur = ""; showProject(); thumbs(); return; }
  cur = id; mainScene = null; ctrl?.destroy(); stage.innerHTML = ""; $("#s2-x").hidden = false; head();
  const box = document.createElement("div"); stage.appendChild(box);
  ctrl = renderPanel(box, p);
  $("#s2-title").textContent = String(p.title || "").toLocaleUpperCase("tr");
  $("#s2-kind").textContent = KINDS[p.kind] || p.kind;
  const w = stage.closest(".ws-win"); w.classList.remove("ws-build"); void w.offsetWidth; w.classList.add("ws-build");
  ws.cable("net", "main", { ms: 2200 }); thumbs();
};
const minis = new Map();   // id → küçük pencere (içeriği gerçek panelin küçültülmüşü)
const thumbs = () => {
  const el = $("#s2-thumbs"), ids = [...list.keys()].reverse().filter((id) => id !== cur).slice(0, 5);
  for (const [id, m] of minis) if (!ids.includes(id) || m.p !== list.get(id)) { m.ctrl?.destroy(); m.el.remove(); minis.delete(id); }
  ids.forEach((id, i) => {
    const p = list.get(id); let m = minis.get(id);
    if (!m) {
      const b = document.createElement("button"), img = p.kind === "media" ? (p.items || []).find((x) => x.thumb || x.type === "image") : null;
      b.className = "s2-th"; b.innerHTML = `<span><b>${esc(p.title)}</b><i>${esc(KINDS[p.kind] || p.kind)}</i></span><div class="s2-mini">${img ? `<img alt="" referrerpolicy="no-referrer" src="${esc(img.thumb || img.url)}">` : "<div></div>"}</div>`;
      m = { p, el: b, ctrl: img || /^(media|blueprint)$/.test(p.kind) ? null : renderPanel(b.querySelector(".s2-mini > div"), p, { compact: true }) }; minis.set(id, m);
      b.onclick = () => { select(id); play("click"); };
    }
    m.el.style.setProperty("--i", i); el.appendChild(m.el);
  });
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
  ws.lines.push([t, k, String(x).slice(0, 220), Date.now()]); if (ws.lines.length > 200) ws.lines.splice(0, 60);
  if (k === "you") ws.lastSay = String(x);
  lines.push(`<span class="t">${t}</span> <span class="k k-${esc(k)}">${k === "tool" ? "$" : esc(String(k).toUpperCase().slice(0, 3))}</span> ${esc(String(x).slice(0, 200))}`);
  if (lines.length > 160) lines.splice(0, lines.length - 160);
  logEl.innerHTML = lines.join("\n");
  logEl.parentNode.scrollTop = 1e9;
}

// ---------------------------------------------------------------- ana pencereyle bağlantı
let lastBeat = 0;
const bc = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("jarvis-os") : null;
const setLink = () => { const ok = lastBeat && performance.now() - lastBeat < 6000, el = $("#s2-link"); el.textContent = ok ? "ANA EKRAN BAĞLI" : "ANA EKRAN BEKLENİYOR"; el.classList.toggle("off", !ok); };
if (bc) {
  bc.onmessage = (e) => {
    const m = e.data || {}, now = performance.now();
    lastBeat = now;
    switch (m.t) {
      case "m-beat": if (m.state && m.state !== ws.state) setState(m.state); if (m.link) ws.link = m.link; ws.planF = m.plan ?? null; break;
      case "panel": if (m.p) addPanel(m.p); break;
      case "close": closePanel(m.id || "all"); break;
      case "code": code.push(m.text, m.lang, m.title); ws.cable("net", "code", { ms: 2200 }); break;
      case "log": log(m.k || "sys", m.x || ""); break;
      case "state": setState(m.s); break;
      case "spec": ws.spec = m.a; ws.specT = now; break;
      case "say": band[m.k]?.(...(m.a || [])); break;                    // dikte: ana ekranla aynı anda
      case "proc": ws.procs.push({ ...m.p, out: "", t0: now, t1: 0, ok: true }); if (ws.procs.length > 40) ws.procs.shift(); ws.cable("net", "proc", { ms: 1800 }); break;
      case "proc-end": { const p = ws.procs.findLast((x) => !x.t1 && (m.p.id != null ? x.id === m.p.id : x.name === m.p.name)); if (p) Object.assign(p, { t1: now, ok: m.p.ok, out: m.p.out }); break; }
      case "project": if (m.prj) { bench.adopt(m.prj, { i: m.i }); code.fresh(); } break;   // ana ekranda açılan proje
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
  $("#s2-st").textContent = $("#status-text").textContent = STATE[ws.state] || ws.state.toUpperCase();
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
const grid = () => { const c = $("#ws-grid"), dpr = Math.min(1.5, devicePixelRatio || 1), g = c.getContext("2d"); c.width = innerWidth * dpr; c.height = innerHeight * dpr; g.scale(dpr, dpr); ground(g, innerWidth, innerHeight, 5, { top: TOP, bar: 4 }); };
grid(); addEventListener("resize", grid);
addEventListener("storage", (e) => { if (e.key === "jarvis.os.glass") document.body.dataset.glass = e.newValue || "2"; });

loadRules().then(() => { ws.hints = hintLines(); });
showProject();
setLink();
animate((now) => { const t = now / 1000; for (const a of anims) a(t); mainScene?.(t); }, { fps: 30 });
