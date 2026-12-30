// "Atölye" görünümü: sesle tüylenen renkli küre ve konuşulan sözün büyük harflerle, her satırı koyu kutuda
// yazıldığı dikte bandı. Hepsi özgün çizimdir; tuval (canvas) üzerinde üretilir.

import { animate, canvasFitter, onPerf } from "./perf.js";
import { TAU, clamp, rng } from "./os-draw.js";

// ------------------------------------------------------------ tüylü küre
const SPEED = { idle: 0.14, listening: 0.3, thinking: 0.9, acting: 0.6, speaking: 0.45, offline: 0.03, error: 0.03 };
const HB = 28, AB = 4, BUB = 176;
/**
 * Kürenin halleri (film 1:09-1:34): c soldan sağa yedi renk durağı [ton, doygunluk, parlaklık], core içteki koyu renk, ring halkanın kalınlığı
 * (0: sabun köpüğü gibi ince kenar, 1: kalın petrol halka).
 */
const PAL = {
  speaking: { c: [[2, 70, 47], [36, 80, 48], [62, 72, 45], [112, 52, 37], [178, 46, 43], [214, 58, 49], [250, 62, 49]], core: [150, 44, 10], ring: 0 },
  listening: { c: [[57, 78, 50], [65, 68, 48], [92, 44, 44], [142, 36, 44], [162, 40, 46], [168, 42, 47], [170, 44, 47]], core: [276, 38, 20], ring: 0.12 },
  thinking: { c: [[63, 74, 47], [80, 60, 44], [122, 42, 40], [170, 42, 42], [190, 44, 43], [206, 50, 46], [224, 54, 50]], core: [246, 36, 14], ring: 0.3 },
  idle: { c: [[156, 38, 44], [160, 40, 45], [163, 40, 44], [165, 40, 43], [167, 40, 44], [169, 42, 45], [172, 44, 46]], core: [268, 46, 18], ring: 1 },
  gray: { c: Array.from({ length: 7 }, () => [200, 8, 52]), core: [210, 12, 10], ring: 0.5 },
};
PAL.acting = PAL.thinking; PAL.offline = PAL.error = PAL.gray;

/**
 * Küre: konuşurken yüzeyi binlerce kısa, dağınık telle kaplanır (solda kırmızı-sarı, ortada yeşil, sağda mavi-mor); söz arasında teller yüzeye
 * yatar, küre sabun köpüğü gibi pürüzsüz ve ince parlak kenarlı olur; boştayken kalın petrol halka ve mor bir iç kalır. Renk ekrandaki yöne
 * bağlıdır, küre dönse de yerinde durur. Teller renk ve parlaklık kovalarına ayrılır (kare başına ≤ 112 çizgi yolu).
 */
export function hairBall(hairs = 1400) {
  let P = null, S = null, N = 0; const buckets = Array.from({ length: HB * AB }, () => []), pal = PAL.idle.c.map((c) => c.slice()), core = PAL.idle.core.slice();
  let rot = 0, speed = 0.14, lv = 0, turb = 0, ring = 1, off = null, og = null;
  const tone = (u, l = 0, a = 1) => { const x = clamp(u, 0, 1) * 6, i = Math.min(5, x | 0), f = x - i, A = pal[i], B = pal[i + 1], m = (k) => A[k] + (B[k] - A[k]) * f; return `hsla(${m(0).toFixed(0)},${m(1).toFixed(0)}%,${clamp(m(2) + l, 0, 96).toFixed(0)}%,${a})`; };
  /** Pürüzsüz köpük: soldan sağa renk geçişi, saydamlığı merkeze uzaklıkla artar. */
  const bubble = () => {
    if (!off) { off = document.createElement("canvas"); off.width = off.height = BUB; og = off.getContext("2d"); } const h = BUB / 2, q = og.createLinearGradient(BUB * 0.02, 0, BUB * 0.98, 0), r = og.createRadialGradient(h, h, 0, h, h, h);
    for (let i = 0; i <= 6; i++) q.addColorStop(i / 6, tone(i / 6)); og.globalCompositeOperation = "copy"; og.fillStyle = q; og.fillRect(0, 0, BUB, BUB); for (const [k, a, b] of [[0, 0.2, 0.02], [0.45, 0.24, 0.05], [0.64, 0.28, 0.2], [0.78, 0.33, 0.62], [0.89, 0.44, 0.9], [0.945, 0.62, 1], [0.966, 1, 0.98], [0.984, 0.95, 0.7], [1, 0, 0]]) r.addColorStop(k, `rgba(0,0,0,${(a + (b - a) * ring).toFixed(3)})`);
    og.globalCompositeOperation = "destination-in"; og.fillStyle = r; og.fillRect(0, 0, BUB, BUB); og.globalCompositeOperation = "source-over"; return off;
  };
  const api = {
    build(n) {
      n = Math.max(200, Math.round(n)); if (n === N) return; N = n; const r = rng(11); P = new Float32Array(n * 3); S = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const y = 1 - ((i + 0.5) / n) * 2, q = Math.sqrt(1 - y * y), a = i * 2.399963 + r() * 0.5; P.set([Math.cos(a) * q, y, Math.sin(a) * q], i * 3); S.set([(r() + r() + r()) / 1.5 - 1, r(), r() * 2 - 1, r()], i * 4); }   // yüzeyden sapma, boy, eğim, tohum
    },
    /** spec: 0-1 ses tayfı (Float32Array) ya da null; level: 0-1 ses düzeyi; form: 0-1 kürenin oluşması (teller dağınıkken toplanır). */
    draw(g, cx, cy, R, dpr, t, dt, { mode = "idle", level = 0, spec = null, form = 1 } = {}) {
      const Q = PAL[mode] || PAL.idle, busy = mode === "thinking" || mode === "acting", k0 = Math.min(1, dt * 2.4), F = clamp(form, 0, 1), Fe = 1 - (1 - F) ** 3; if (F <= 0) return;
      for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) pal[i][j] += (Q.c[i][j] - pal[i][j]) * k0; for (let j = 0; j < 3; j++) core[j] += (Q.core[j] - core[j]) * k0; ring += (Q.ring - ring) * k0;
      speed += ((SPEED[mode] ?? 0.14) - speed) * k0; rot += speed * dt; lv += (level - lv) * Math.min(1, dt * (level > lv ? 16 : 4.5)); turb += ((busy ? 1 : 0) - turb) * k0;
      const up = clamp(lv * 2.8 + turb * 0.42, 0, 1), calm = 1 - up, old = g.globalCompositeOperation, r1 = R * (0.55 + 0.45 * Fe) * (1 + lv * 0.03), hs = (l, a) => `hsla(${core[0].toFixed(0)},${core[1].toFixed(0)}%,${(core[2] * l).toFixed(1)}%,${a})`;
      let q = g.createRadialGradient(cx, cy, 0, cx, cy, r1); q.addColorStop(0, hs(1, 0.96 * Fe)); q.addColorStop(0.46, hs(0.82, 0.86 * Fe)); q.addColorStop(0.86, hs(0.42, 0.7 * Fe)); q.addColorStop(1, hs(0.2, 0)); g.fillStyle = q; g.beginPath(); g.arc(cx, cy, r1, 0, TAU); g.fill();
      g.globalCompositeOperation = "lighter"; g.globalAlpha = (0.2 + 0.8 * calm) * Fe; g.drawImage(bubble(), cx - r1, cy - r1, r1 * 2, r1 * 2); g.globalAlpha = 1;
      for (const b of buckets) b.length = 0; const cr = Math.cos(rot), sr = Math.sin(rot), ct = Math.cos(0.36), st = Math.sin(0.36), fuzz = 0.012 + up * 0.03 + lv * 0.2, len = R * (0.055 + up * 0.02), ns = spec ? spec.length : 0, loose = (1 - Fe) * 1.6;
      for (let i = 0; i < N; i++) {
        const j = i * 3, m = i * 4, x = P[j], y = P[j + 1], z = P[j + 2], x1 = x * cr + z * sr, z1 = z * cr - x * sr, y1 = y * ct - z1 * st, rim = Math.hypot(x1, y1) || 1e-4, c = x1 / rim, s = y1 / rim, sd = S[m + 3], z2 = y * st + z1 * ct;
        const v = ns ? spec[Math.min(ns - 1, ((Math.abs(Math.atan2(c, -s)) / Math.PI) * ns * 0.5) | 0)] || 0 : 0, rr = (1 + S[m] * (fuzz + v * 0.12) + v * 0.07 * sd + 0.02 * lv * Math.sin(sd * 60 + t * 9) + turb * 0.03 * Math.sin(sd * 50 + t * 4)) * (0.985 + loose * (sd - 0.25));
        const px = cx + x1 * R * rr, py = cy - y1 * R * rr, a = Math.atan2(-s, c) + (Math.PI / 2) * (1 - up) + S[m + 2] * (0.3 + up * 1.5) + (up > 0.1 ? Math.sin(t * 6 + sd * 40) * up * 0.55 : 0), l = len * (0.45 + S[m + 1] * 0.8) * (0.55 + rim * 0.6), dx = Math.cos(a) * l, dy = Math.sin(a) * l;
        const e = rim ** 2.6, k = z2 > 0 || rim > 0.86 ? 1 : 0.5, br = clamp((0.16 + 0.34 * up + (0.84 - 0.34 * up) * e) * k * (0.5 + sd * 0.66) * (0.26 + 0.74 * up + 0.2 * e), 0, 0.999) * Fe, h = clamp((((x1 + 1) / 2) * 0.96 + (sd - 0.5) * 0.1 + 0.02) * HB, 0, HB - 1) | 0; buckets[h * AB + ((br * AB) | 0)].push(px - dx / 2, py - dy / 2, px + dx / 2, py + dy / 2);
      }
      g.globalCompositeOperation = "source-over"; g.lineWidth = Math.max(0.8 * dpr, R * (0.0085 + up * 0.0085)); g.lineCap = "butt";
      for (let h = 0; h < HB; h++) for (let a = 0; a < AB; a++) { const b = buckets[h * AB + a]; if (!b.length) continue; g.strokeStyle = tone((h + 0.5) / HB, a * 5 - 6 + up * 2, [0.2, 0.46, 0.74, 0.98][a]); g.beginPath(); for (let i = 0; i < b.length; i += 4) { g.moveTo(b[i], b[i + 1]); g.lineTo(b[i + 2], b[i + 3]); } g.stroke(); }
      g.globalCompositeOperation = old;
    },
  };
  api.build(hairs); return api;
}

/** Durumdan üretilen ses düzeyi: gerçek düzey gelmediğinde (tarayıcı sesi) küre yine canlı kalır. */
export const synthLevel = (mode, t) => (mode === "thinking" ? 0.16 + 0.1 * Math.sin(t * 6) : mode === "acting" ? 0.22 + 0.14 * Math.sin(t * 9) : mode === "speaking" ? 0.25 + 0.35 * Math.abs(Math.sin(t * 7) * Math.sin(t * 2.3)) : mode === "listening" ? 0.1 : 0);

/** Kendi tuvalinde küre (telefon, klasik düzen, küre paneli). Arayüz: setLevel, setMode, stop. */
export function spectralSphere(canvas, { compact = false } = {}) {
  const fit = canvasFitter(canvas), ball = hairBall(compact ? 900 : 1400), off = onPerf((lv, p) => ball.build((compact ? 1300 : 2400) * p.particles));
  let target = 0, mode = "idle", t = 0;
  const loop = animate((now, dt) => {
    t += dt; target *= Math.pow(0.9, dt * 60);
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H);
    ball.draw(g, W / 2, H / 2, Math.min(W, H) * 0.36, dpr, t, dt, { mode, level: Math.max(target, synthLevel(mode, t)) });
  }, { fps: 30, el: canvas });
  return { setLevel(v) { target = Math.max(target, clamp(v, 0, 1)); }, setMode(m) { mode = m; }, stop() { loop.stop(); off(); } };
}

// --------------------------------------------------------- dikte bandı
/**
 * Petrol bant: söylenen söz büyük harflerle, her satırı kendi koyu kutusunda; altına Jarvis'in adımları ve yanıtı.
 *  say(metin): yazılı/komut sözü daktilo gibi · partial(rol, metin): canlı konuşma, sözcükler geldikçe eklenir
 *  final(rol, metin): canlı söz tamamlandı · line(metin): Jarvis'in adımı · drop(rol): yankı/gürültü sanılan söz kalkar
 */
export function dictation(el, { onType, hide = 16000 } = {}) {
  let typing = Promise.resolve(), hideT = 0; const open = {};
  const show = () => { el.classList.add("on"); clearTimeout(hideT); hideT = setTimeout(() => { if (!open.user && !open.assistant) el.classList.remove("on"); }, typeof hide === "function" ? hide() : hide); };
  const up = (s) => String(s).replace(/\s+/g, " ").trim().toLocaleUpperCase("tr-TR");
  const row = (cls) => { show(); const d = document.createElement("div"); d.className = "dl " + cls; const s = document.createElement("span"); d.appendChild(s); el.appendChild(d); while (el.children.length > 7) el.firstElementChild.remove(); return { d, s }; };
  const age = () => [...el.querySelectorAll(".dl")].forEach((x) => x.classList.add("old"));
  const add = (text, cls) => {
    const { s } = row(cls), full = up(text);
    typing = typing.then(() => new Promise((ok) => {
      let i = 0;
      const step = () => { i = Math.min(full.length, i + Math.max(1, Math.round(full.length / 45))); s.textContent = full.slice(0, i); if (i % 2) onType?.(); if (i < full.length) setTimeout(step, 22); else ok(); };
      step();
    }));
  };
  /** Son sözcükler görünsün: uzun konuşmada baştan kırpılır. */
  const tail = (t, n = 190) => (t.length <= n ? t : "… " + t.slice(t.indexOf(" ", t.length - n) + 1));
  return {
    say(text) { age(); add(String(text).slice(0, 160), "cmd"); },
    line(text) { add(String(text).slice(0, 90), "step"); },
    partial(role, text) {
      let o = open[role]; if (!o) { if (role === "user") age(); o = open[role] = { ...row(role === "user" ? "cmd live" : "ai live"), text: "" }; }
      o.text += text; o.s.textContent = tail(up(o.text)); show(); onType?.();
    },
    final(role, text) { const o = open[role]; open[role] = null; if (!o) { if (role === "user") return this.say(text); if (text) add(String(text).slice(0, 190), "ai"); return; } o.d.classList.remove("live"); if (text) o.s.textContent = tail(up(text)); show(); },
    drop(role) { open[role]?.d.remove(); open[role] = null; },
    clear() { el.innerHTML = ""; open.user = open.assistant = null; el.classList.remove("on"); },
  };
}

// ------------------------------------------------------------- tema
export const THEME_KEY = "jarvis.theme";
export const filmTheme = () => (localStorage.getItem(THEME_KEY) || "film") === "film";
export function setFilmTheme(on) {
  localStorage.setItem(THEME_KEY, on ? "film" : "classic");
  document.body.classList.toggle("film", on);
}
