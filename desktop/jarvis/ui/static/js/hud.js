import { animate } from "./perf.js";
import { audio, out, sfx, play } from "./sfx.js";
// Holografik HUD görselleri: çekirdek (reaktör), açılış sekansı, arka plan, arayüz sesleri.
const NS = "http://www.w3.org/2000/svg";
const C = 200;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
const polar = (r, deg) => [C + r * Math.cos((deg - 90) * Math.PI / 180), C + r * Math.sin((deg - 90) * Math.PI / 180)];
function arc(r, a0, a1) {
  const [x0, y0] = polar(r, a0), [x1, y1] = polar(r, a1);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}
function spinGroup(svg, dur, rev = false) {
  const g = el("g", { class: "spin" + (rev ? " rev" : "") }, svg);
  g.style.setProperty("--d", dur + "s");
  return g;
}

/** Reaktör çekirdeğini çizer; seviye (0..1) ile ses halkası ve merkez nabız gibi atar. */
export function buildCore(svg, { compact = false } = {}) {
  svg.innerHTML = "";
  const defs = el("defs", {}, svg);
  const rg = el("radialGradient", { id: svg.id + "-g" }, defs);
  el("stop", { offset: "0", "stop-color": "#ffffff" }, rg);
  el("stop", { offset: ".35", "stop-color": "#c9f4ff" }, rg);
  el("stop", { offset: ".75", "stop-color": "#4fd2ff", "stop-opacity": ".85" }, rg);
  el("stop", { offset: "1", "stop-color": "#1a7fb0", "stop-opacity": "0" }, rg);
  const sw = el("linearGradient", { id: svg.id + "-sw", x1: "0", y1: "0", x2: "1", y2: "0" }, defs);
  el("stop", { offset: "0", "stop-color": "#ff4a3d", "stop-opacity": "0" }, sw);
  el("stop", { offset: "1", "stop-color": "#ff4a3d", "stop-opacity": ".5" }, sw);
  const stroke = "#5ad8ff";

  // 1) dış ölçek halkası (tikler)
  const g1 = spinGroup(svg, 80);
  el("circle", { cx: C, cy: C, r: 192, fill: "none", stroke, "stroke-opacity": ".35", "stroke-width": "1" }, g1);
  for (let i = 0; i < 120; i++) {
    const big = i % 10 === 0;
    const [x0, y0] = polar(192, i * 3), [x1, y1] = polar(big ? 180 : 186, i * 3);
    el("line", { x1: x0, y1: y0, x2: x1, y2: y1, stroke, "stroke-opacity": big ? ".9" : ".4", "stroke-width": big ? "2" : "1" }, g1);
  }
  // 2) kesikli halka
  const g2 = spinGroup(svg, 46, true);
  el("circle", { cx: C, cy: C, r: 172, fill: "none", stroke, "stroke-opacity": ".55", "stroke-width": "3", "stroke-dasharray": "2 7" }, g2);
  // canlı mod halkası + radar taraması
  const live = el("g", { class: "live-ring" }, svg);
  el("circle", { cx: C, cy: C, r: 164, fill: "none", stroke: "#ff4a3d", "stroke-opacity": ".75", "stroke-width": "2", "stroke-dasharray": "14 6" }, live);
  const sweep = el("g", { class: "sweep" }, live);
  el("path", { d: `M${C},${C} L${C},${C - 164} A164,164 0 0 1 ${polar(164, 40).join(",")} Z`, fill: `url(#${svg.id}-sw)` }, sweep);
  // 3) segmentli vurgu yayları
  const g3 = spinGroup(svg, 22);
  for (let k = 0; k < 3; k++) {
    el("path", { d: arc(156, k * 120 + 8, k * 120 + 78), fill: "none", stroke, class: "accent", "stroke-width": "6", "stroke-linecap": "butt", "stroke-opacity": ".9" }, g3);
    el("path", { d: arc(156, k * 120 + 86, k * 120 + 100), fill: "none", stroke, class: "accent", "stroke-width": "6", "stroke-opacity": ".45" }, g3);
  }
  // 4) ince halka + üçgen işaretler
  const g4 = spinGroup(svg, 34, true);
  el("circle", { cx: C, cy: C, r: 142, fill: "none", stroke, "stroke-opacity": ".35" }, g4);
  for (let k = 0; k < 6; k++) {
    const [x, y] = polar(142, k * 60);
    el("path", { d: `M${x},${y - 5} l5,9 h-10 z`, fill: stroke, "fill-opacity": ".8", transform: `rotate(${k * 60} ${x} ${y})` }, g4);
  }
  // 5) ses dalgası halkası
  const wave = el("path", { fill: "none", stroke: "#9beaff", "stroke-width": "1.6", "stroke-opacity": ".9" }, svg);
  const wave2 = el("path", { fill: "none", stroke, "stroke-width": "1", "stroke-opacity": ".35" }, svg);
  // 6) bobin segmentleri (reaktör)
  const g6 = spinGroup(svg, 28);
  for (let k = 0; k < 10; k++) {
    const a0 = k * 36 + 4, a1 = k * 36 + 30;
    const [x0, y0] = polar(108, a0), [x1, y1] = polar(108, a1), [x2, y2] = polar(88, a1 - 3), [x3, y3] = polar(88, a0 + 3);
    el("path", { d: `M${x0},${y0} A108,108 0 0 1 ${x1},${y1} L${x2},${y2} A88,88 0 0 0 ${x3},${y3} Z`, fill: stroke, "fill-opacity": ".12", stroke, "stroke-opacity": ".7", "stroke-width": "1.2" }, g6);
  }
  el("circle", { cx: C, cy: C, r: 80, fill: "none", stroke, "stroke-opacity": ".6", "stroke-width": "1.5" }, svg);
  const g7 = spinGroup(svg, 12, true);
  el("circle", { cx: C, cy: C, r: 70, fill: "none", stroke: "#e8f9ff", "stroke-opacity": ".6", "stroke-width": "1", "stroke-dasharray": "30 12 4 12" }, g7);
  // 7) merkez
  const core = el("circle", { cx: C, cy: C, r: 52, fill: `url(#${svg.id}-g)`, class: "core-fill" }, svg);
  el("circle", { cx: C, cy: C, r: 30, fill: "none", stroke: "#ffffff", "stroke-opacity": ".55", "stroke-width": "1.2" }, svg);

  const N = compact ? 64 : 96;
  let level = 0, target = 0, t = 0, mode = "idle";
  function frame(now, dt) {
    t += dt * 60;
    let synth = 0;
    if (mode === "thinking") synth = .25 + .15 * Math.sin(t / 6);
    else if (mode === "acting") synth = .35 + .2 * Math.sin(t / 4);
    else if (mode === "speaking") synth = .35 + .3 * Math.abs(Math.sin(t / 5) * Math.sin(t / 13));
    else if (mode === "listening") synth = .15;
    const want = Math.max(target, synth);
    level += (want - level) * .18;
    target *= .9;
    const pts = [], pts2 = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * 360;
      const n = Math.sin(i * 0.9 + t / 5) * .5 + Math.sin(i * 2.3 - t / 3) * .35 + Math.sin(i * 5.1 + t / 2) * .15;
      const r = 124 + n * level * 16;
      const r2 = 124 - n * level * 9;
      pts.push(polar(r, a)); pts2.push(polar(r2, a + 2));
    }
    wave.setAttribute("d", "M" + pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" L") + "Z");
    wave2.setAttribute("d", "M" + pts2.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" L") + "Z");
    core.setAttribute("r", (50 + level * 12).toFixed(1));
  }
  const loop = animate(frame, { fps: 30, el: svg });
  return {
    setLevel(v) { target = Math.max(target, Math.min(1, v)); },
    setMode(m) { mode = m; },
    stop() { loop.stop(); },
  };
}

/** İlk açılış sekansı (oturum başına bir kez). */
export async function bootSequence(lines) {
  const boot = document.getElementById("boot");
  if (sessionStorage.getItem("jarvis.booted")) { boot.classList.add("done"); return; }
  const core = buildCore(document.getElementById("boot-svg"), { compact: true });
  core.setMode("thinking");
  const log = document.getElementById("boot-log"), bar = document.getElementById("boot-bar");
  let skip = false;
  boot.onclick = () => (skip = true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, skip ? 0 : ms));
  play("boot", { force: true });
  for (let i = 0; i < lines.length; i++) {
    const [text, ok] = typeof lines[i] === "string" ? [lines[i], false] : lines[i];
    const d = document.createElement("div");
    d.innerHTML = text + (ok ? ' <span class="okk">✓</span>' : "");
    log.appendChild(d);
    bar.style.width = `${((i + 1) / lines.length) * 100}%`;
    core.setLevel(.6);
    play("tick");
    await sleep(260 + Math.random() * 160);
  }
  play("ready", { force: true });
  await sleep(380);
  sessionStorage.setItem("jarvis.booted", "1");
  boot.classList.add("done");
  setTimeout(() => core.stop(), 800);
}

/** Hafif parçacık + bağlantı çizgisi arka planı. */
export function backgroundFx(canvas) {
  const ctx = canvas.getContext("2d");
  const small = matchMedia("(max-width: 760px)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = 0, h = 0, dpr = Math.min(2, devicePixelRatio || 1);
  const P = Array.from({ length: small ? 24 : 46 }, () => ({ x: Math.random(), y: Math.random(), vx: (Math.random() - .5) * .0004, vy: (Math.random() - .5) * .0004, r: Math.random() * 1.4 + .3 }));
  function resize() { w = canvas.clientWidth; h = canvas.clientHeight; canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  addEventListener("resize", resize); resize();
  function step() {
    ctx.clearRect(0, 0, w, h);
    for (const p of P) {
      if (!reduce) { p.x = (p.x + p.vx + 1) % 1; p.y = (p.y + p.vy + 1) % 1; }
    }
    ctx.fillStyle = "rgba(120,220,255,.5)"; ctx.beginPath();
    for (const p of P) { ctx.moveTo(p.x * w + p.r, p.y * h); ctx.arc(p.x * w, p.y * h, p.r, 0, 7); }
    ctx.fill();
    ctx.lineWidth = .5;
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const dx = (P[i].x - P[j].x) * w, dy = (P[i].y - P[j].y) * h, d = dx * dx + dy * dy;
      if (d < 120 * 120) { ctx.strokeStyle = `rgba(90,216,255,${(.12 * (1 - Math.sqrt(d) / 120)).toFixed(3)})`; ctx.beginPath(); ctx.moveTo(P[i].x * w, P[i].y * h); ctx.lineTo(P[j].x * w, P[j].y * h); ctx.stroke(); }
    }
  }
  animate(step, { fps: 20, el: canvas });
}

// ------------------------------------------------------------ arayüz sesleri
// Ortak ses bağlamı ve ana ses seviyesi sfx.js'te; mikrofon açıkken (Canlı Mod/dinleme) susar.
export let soundsOn = localStorage.getItem("jarvis.uiSounds") !== "0";
export function setSounds(v) { soundsOn = v; localStorage.setItem("jarvis.uiSounds", v ? "1" : "0"); }
export function blip(freq = 880, dur = 0.06, vol = 0.04, type = "sine", force = false) {
  if (!soundsOn || (!force && (sfx.hot?.() || 0) >= 2)) return;
  try {
    const actx = audio(), dst = out();
    if (!actx || !dst) return;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g).connect(dst);
    o.start(); o.stop(actx.currentTime + dur + 0.02);
  } catch { /* ses yok */ }
}
/** Canlı Mod açılış/kapanış sesi: mikrofon açılırken de çalar (kısa, konuşmaya benzemez). */
export function sweepSound(up = true) {
  blip(up ? 440 : 990, .09, .035, "triangle", true);
  setTimeout(() => blip(up ? 660 : 660, .09, .035, "triangle", true), 80);
  setTimeout(() => blip(up ? 990 : 440, .12, .035, "triangle", true), 160);
}
