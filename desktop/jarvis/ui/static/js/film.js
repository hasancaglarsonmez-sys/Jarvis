// "Atölye" görünümü: sesle tüylenen renkli küre ve konuşulan sözün büyük harflerle, her satırı koyu kutuda
// yazıldığı dikte bandı. Hepsi özgün çizimdir; tuval (canvas) üzerinde üretilir.

import { animate, canvasFitter, onPerf } from "./perf.js";
import { TAU, clamp, rng } from "./os-draw.js";

// ------------------------------------------------------------ tüylü küre
const SPEED = { idle: 0.16, listening: 0.32, thinking: 0.9, acting: 0.6, speaking: 0.45, offline: 0.03, error: 0.03 };
const HB = 24, AB = 4;

/**
 * Küre: yüzeyinde binlerce kısa, ince tel bulunan saydam top. Kenarı parlak, ortası koyudur. Sessizken teller yüzeye yatar ve
 * küre pürüzsüz görünür; ses geldikçe tayfa göre dikilip dağılır, küre tüylenir. Renk ekrandaki yöne bağlıdır: solda turuncu-sarı,
 * üstte ve altta yeşil, sağda petrol mavisi. Teller renk ve parlaklık kovalarına ayrılır (kare başına ≤ 96 çizgi yolu).
 */
export function hairBall(hairs = 1400) {
  let P = null, S = null, N = 0; const buckets = Array.from({ length: HB * AB }, () => []);
  let rot = 0, speed = 0.16, lv = 0, warm = 0, turb = 0;
  const api = {
    build(n) {
      n = Math.max(200, Math.round(n)); if (n === N) return; N = n; const r = rng(11); P = new Float32Array(n * 3); S = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const y = 1 - ((i + 0.5) / n) * 2, q = Math.sqrt(1 - y * y), a = i * 2.399963 + r() * 0.5; P.set([Math.cos(a) * q, y, Math.sin(a) * q], i * 3); S.set([(r() + r() + r()) / 1.5 - 1, r(), r() * 2 - 1, r()], i * 4); }   // yüzeyden sapma, boy, eğim, tohum
    },
    /** spec: 0-1 ses tayfı (Float32Array) ya da null; level: 0-1 ses düzeyi. */
    draw(g, cx, cy, R, dpr, t, dt, { mode = "idle", level = 0, spec = null } = {}) {
      const gray = mode === "offline" || mode === "error", busy = mode === "thinking" || mode === "acting", k0 = Math.min(1, dt * 2);
      speed += ((SPEED[mode] ?? 0.16) - speed) * k0; rot += speed * dt; lv += (level - lv) * Math.min(1, dt * (level > lv ? 14 : 4)); warm += ((mode === "acting" ? 1 : 0) - warm) * k0; turb += ((busy ? 1 : 0) - turb) * k0;
      const hueAt = (c, s) => { const u = clamp((c + 1) / 2 + Math.abs(s) * 0.06, 0, 1); let h = 34 + 158 * u; if (lv < 0.12) h += 14 * (1 - u); return h + (((44 - h + 540) % 360) - 180) * warm * 0.35; }, old = g.globalCompositeOperation;
      // koyu iç + parlak kenar halkası
      let q = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.02); q.addColorStop(0, "rgba(16,30,56,.62)"); q.addColorStop(0.72, "rgba(14,34,52,.5)"); q.addColorStop(1, "rgba(10,24,34,0)"); g.fillStyle = q; g.beginPath(); g.arc(cx, cy, R * 1.02, 0, TAU); g.fill();
      g.globalCompositeOperation = "lighter"; const calm = clamp(1 - lv * 2.6 - turb * 0.4, 0.12, 1);
      if (g.createConicGradient && !gray) { q = g.createConicGradient(0, cx, cy); for (let i = 0; i <= 12; i++) { const a = (i / 12) * TAU; q.addColorStop(i / 12, `hsla(${hueAt(Math.cos(a), Math.sin(a)) | 0},72%,50%,1)`); } g.strokeStyle = q; for (const [w, a, r] of [[0.2, 0.09, 0.93], [0.1, 0.17, 0.97], [0.035, 0.42, 0.995]]) { g.globalAlpha = a * calm; g.lineWidth = R * w; g.beginPath(); g.arc(cx, cy, R * r, 0, TAU); g.stroke(); } g.globalAlpha = 1; }
      for (const b of buckets) b.length = 0; const cr = Math.cos(rot), sr = Math.sin(rot), ct = Math.cos(0.36), st = Math.sin(0.36), fuzz = 0.022 + lv * 0.42 + turb * 0.09, len = R * (0.05 + lv * 0.022), ns = spec ? spec.length : 0;
      for (let i = 0; i < N; i++) {
        const j = i * 3, m = i * 4, x = P[j], y = P[j + 1], z = P[j + 2], x1 = x * cr + z * sr, z1 = z * cr - x * sr, y1 = y * ct - z1 * st, rim = Math.hypot(x1, y1) || 1e-4, c = x1 / rim, s = y1 / rim, sd = S[m + 3], z2 = y * st + z1 * ct;
        const v = ns ? spec[Math.min(ns - 1, ((Math.abs(Math.atan2(c, -s)) / Math.PI) * ns * 0.5) | 0)] || 0 : 0, rr = 1 + S[m] * (fuzz + v * 0.22) + v * 0.1 * sd + 0.02 * lv * Math.sin(sd * 60 + t * 9) + turb * 0.03 * Math.sin(sd * 50 + t * 4);
        const px = cx + x1 * R * rr, py = cy - y1 * R * rr, up = clamp(lv * 2.2 + v * 1.4 + turb * 0.4, 0, 1), a = Math.atan2(-s, c) + Math.PI / 2 * (1 - up) + S[m + 2] * (0.35 + up * 1.1) + (up > 0.1 ? Math.sin(t * 5 + sd * 40) * up * 0.4 : 0), l = len * (0.35 + S[m + 1] * 0.9) * (0.45 + rim * 0.75), dx = Math.cos(a) * l, dy = Math.sin(a) * l;
        const e = rim ** 3.2, k = z2 > 0 || rim > 0.86 ? 1 : 0.45, br = clamp((0.09 + 0.91 * e) * k * (0.55 + sd * 0.6), 0, 0.999), h = clamp((((c + 1) / 2) * 0.94 + (sd - 0.5) * 0.12 + 0.03) * HB, 0, HB - 1) | 0; buckets[h * AB + ((br * AB) | 0)].push(px, py, px + dx, py + dy);
      }
      g.lineWidth = Math.max(0.7, 0.95 * dpr); g.lineCap = "butt";
      for (let h = 0; h < HB; h++) { const c = ((h + 0.5) / HB) * 2 - 1, hu = hueAt(c, Math.sqrt(1 - c * c)) | 0; for (let a = 0; a < AB; a++) { const b = buckets[h * AB + a]; if (!b.length) continue; const al = [0.16, 0.34, 0.62, 0.95][a] * (gray ? 0.45 : 1); g.strokeStyle = gray ? `rgba(150,165,170,${al})` : `hsla(${hu},${(74 - lv * 12) | 0}%,${47 + a * 3}%,${al})`; g.beginPath(); for (let i = 0; i < b.length; i += 4) { g.moveTo(b[i], b[i + 1]); g.lineTo(b[i + 2], b[i + 3]); } g.stroke(); } }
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
