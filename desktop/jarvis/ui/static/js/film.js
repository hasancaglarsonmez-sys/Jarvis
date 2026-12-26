// "Atölye" görünümü: sesle kabaran renkli tel küre ve konuşulan sözün büyük harflerle, her satırı koyu kutuda
// yazıldığı dikte bandı. Hepsi özgün çizimdir; tuval (canvas) üzerinde üretilir.

import { animate, canvasFitter, onPerf } from "./perf.js";
import { TAU, clamp, rng } from "./os-draw.js";

// ------------------------------------------------------------ tel küre
const SPEED = { idle: 0.14, listening: 0.3, thinking: 0.9, acting: 0.6, speaking: 0.42, offline: 0.03, error: 0.03 };
const HB = 20, DB = 3, SEG = 7;

/**
 * Tel küre: yüzeyde dolaşan yüzlerce ince renkli ip. Ses düzeyi/tayfı ipleri dışarı iter, düşünürken hızlanır,
 * iş yaparken altın rengine kayar. İpler renk ve derinlik kovalarına ayrılır (kare başına ≤ 60 çizgi yolu).
 */
export function threadBall(threads = 560) {
  let pts = null, hue = null, bin = null, seed = null, N = 0;
  const buckets = Array.from({ length: HB * DB }, () => []);
  let rot = 0, speed = 0.14, lv = 0, warm = 0, turb = 0;
  const api = {
    build(n) {
      n = Math.max(120, Math.round(n)); if (n === N) return; N = n;
      const r = rng(11); pts = new Float32Array(n * SEG * 3); hue = new Uint8Array(n); bin = new Float32Array(n); seed = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const y = 1 - ((i + 0.5) / n) * 2, q = Math.sqrt(1 - y * y), a = i * 2.399963, p = [Math.cos(a) * q, y, Math.sin(a) * q];
        let u = [r() - 0.5, r() - 0.5, r() - 0.5]; const d = u[0] * p[0] + u[1] * p[1] + u[2] * p[2]; u = u.map((v, k) => v - d * p[k]); const L = Math.hypot(...u) || 1; u = u.map((v) => v / L);
        const w = [p[1] * u[2] - p[2] * u[1], p[2] * u[0] - p[0] * u[2], p[0] * u[1] - p[1] * u[0]], stray = r() < 0.12, len = stray ? 1.1 + r() * 1.3 : 0.35 + r() * 0.8, amp = (r() - 0.5) * (stray ? 0.7 : 0.4), rad = stray ? 1.02 + r() * 0.24 : 0.86 + r() * 0.2, tw = 1 + r() * 2.2;
        for (let k = 0; k < SEG; k++) {
          const f = k / (SEG - 1) - 0.5, c = Math.cos(f * len), s = Math.sin(f * len), o = Math.sin(f * Math.PI * tw) * amp, v = [0, 1, 2].map((j) => p[j] * c + u[j] * s + w[j] * o), l = (Math.hypot(...v) || 1) / rad;
          pts.set(v.map((x) => x / l), (i * SEG + k) * 3);
        }
        hue[i] = clamp(Math.floor(((p[0] * 0.6 + p[1] * 0.6 + p[2] * 0.2 + 1.2) / 2.4 + (r() - 0.5) * 0.14) * HB), 0, HB - 1); bin[i] = (Math.atan2(p[1], p[0]) / TAU + 1) % 1; seed[i] = r();
      }
    },
    /** spec: 0-1 ses tayfı (Float32Array) ya da null; level: 0-1 ses düzeyi. */
    draw(g, cx, cy, R, dpr, t, dt, { mode = "idle", level = 0, spec = null } = {}) {
      const gray = mode === "offline" || mode === "error", busy = mode === "thinking" || mode === "acting";
      speed += ((SPEED[mode] ?? 0.14) - speed) * Math.min(1, dt * 2); rot += speed * dt; lv += (level - lv) * Math.min(1, dt * (level > lv ? 14 : 5)); warm += ((mode === "acting" ? 1 : 0) - warm) * Math.min(1, dt * 2); turb += ((busy ? 1 : 0) - turb) * Math.min(1, dt * 2);
      for (const b of buckets) b.length = 0;
      const cr = Math.cos(rot), sr = Math.sin(rot), ct = Math.cos(0.36), st = Math.sin(0.36);
      for (let i = 0; i < N; i++) {
        const sd = seed[i], s = spec ? spec[(bin[i] * spec.length) | 0] || 0 : 0, k0 = 1 + s * 0.5 + lv * (0.1 + 0.22 * Math.sin(sd * 44 + t * 7)) + turb * 0.06 * Math.sin(sd * 60 + t * 3.4) + 0.012 * Math.sin(sd * 90 + t * 1.3);
        const o = i * SEG * 3; let zs = 0; const line = [];
        for (let k = 0; k < SEG; k++) {
          const j = o + k * 3, x = pts[j], y = pts[j + 1], z = pts[j + 2], x1 = x * cr + z * sr, z1 = z * cr - x * sr, y1 = y * ct - z1 * st, z2 = y * st + z1 * ct, p = k0 * (1 + z2 * 0.12); zs += z2;
          line.push(cx + x1 * R * p, cy - y1 * R * p);
        }
        buckets[hue[i] * DB + clamp(((zs / SEG + 1) / 2 * DB) | 0, 0, DB - 1)].push(line);
      }
      const old = g.globalCompositeOperation; g.globalCompositeOperation = "lighter"; g.lineWidth = Math.max(0.7, 0.85 * dpr); g.lineJoin = "round";
      for (let h = 0; h < HB; h++) for (let d = 0; d < DB; d++) {
        const b = buckets[h * DB + d]; if (!b.length) continue;
        const u = (h + 0.5) / HB; let hu = u < 0.45 ? 205 - (u / 0.45) * 95 : 110 - ((u - 0.45) / 0.55) * 112; if (hu < 0) hu += 360; if (warm > 0.02) hu += (((40 - hu + 540) % 360) - 180) * warm * 0.7;
        const a = [0.2, 0.5, 0.95][d] * (gray ? 0.4 : 0.72 + lv * 0.28); g.strokeStyle = gray ? `rgba(150,165,170,${a.toFixed(2)})` : `hsla(${hu | 0},${(62 + lv * 22) | 0}%,${46 + d * 9}%,${a.toFixed(2)})`;
        g.beginPath(); for (const l of b) { g.moveTo(l[0], l[1]); for (let k = 2; k < l.length; k += 2) g.lineTo(l[k], l[k + 1]); } g.stroke();
      }
      g.globalCompositeOperation = old;
    },
  };
  api.build(threads); return api;
}

/** Durumdan üretilen ses düzeyi: gerçek düzey gelmediğinde (tarayıcı sesi) küre yine canlı kalır. */
export const synthLevel = (mode, t) => (mode === "thinking" ? 0.16 + 0.1 * Math.sin(t * 6) : mode === "acting" ? 0.22 + 0.14 * Math.sin(t * 9) : mode === "speaking" ? 0.25 + 0.35 * Math.abs(Math.sin(t * 7) * Math.sin(t * 2.3)) : mode === "listening" ? 0.1 : 0);

/** Kendi tuvalinde tel küre (telefon, klasik düzen, küre paneli). Arayüz: setLevel, setMode, stop. */
export function spectralSphere(canvas, { compact = false } = {}) {
  const fit = canvasFitter(canvas), ball = threadBall(compact ? 300 : 520), off = onPerf((lv, p) => ball.build((compact ? 420 : 700) * p.particles));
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
