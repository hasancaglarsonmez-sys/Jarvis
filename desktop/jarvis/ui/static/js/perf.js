// Ortak animasyon zamanlayıcısı + otomatik kalite. Tüm süs animasyonları (küre, şema, reaktör, arka
// plan, atölye) tek requestAnimationFrame üzerinden, kare sınırıyla çalışır:
//  - sekme arka plandayken, öğe görünmezken (IntersectionObserver) ya da ağır bir pencere açıkken
//    (3D, simülatör, harita…) hiç çizmez;
//  - "otomatik" kipte çizim maliyeti ve takılmalar ölçülür; cihaz zorlanırsa kalite kendiliğinden düşer
//    (daha az parçacık, düşük çözünürlük, daha az kare). Ayarlar → Görünüm → Akıcılık.

export const PERF_KEY = "jarvis.perf";
export const LEVELS = ["low", "mid", "high"];
/** Kalite düzeyine göre ayarlar. fps: süs animasyonlarının üst kare sınırı. */
export const PROFILE = {
  low: { fps: 15, dpr: 1, particles: 0.35, blur: false, cssAnim: false },
  mid: { fps: 24, dpr: 1.25, particles: 0.6, blur: false, cssAnim: true },
  high: { fps: 30, dpr: 1.5, particles: 0.8, blur: true, cssAnim: true },
};

const loops = new Set();
const subs = new Set();
let raf = 0;
let mode = "auto";
let level = "high";
// otomatik kalite: pencere başına çizim maliyeti ve uzun kareler
let winStart = 0, winCost = 0, winJank = 0, winFrames = 0, lastTick = 0, calmWindows = 0, raised = false;

function initialLevel() {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  const small = typeof matchMedia === "function" && matchMedia("(max-width: 760px)").matches;
  if (mem <= 2 || cores <= 2) return "low";
  if (small || mem <= 4 || cores <= 4) return "mid";
  return "high";
}
function readMode() {
  try { return localStorage.getItem(PERF_KEY) || "auto"; } catch { return "auto"; }
}
function apply() {
  const p = PROFILE[level];
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.toggle("perf-noblur", !p.blur);
    document.body.classList.toggle("perf-still", !p.cssAnim);
    document.body.dataset.perf = level;
  }
  for (const fn of subs) { try { fn(level, p); } catch { /* */ } }
}

export function perfMode() { return mode; }
export function perfLevel() { return level; }
export function perfProfile() { return PROFILE[level]; }
/** Kullanıcı seçimi: "auto" | "high" | "mid" | "low". */
export function setPerfMode(m) {
  mode = LEVELS.includes(m) || m === "auto" ? m : "auto";
  try { localStorage.setItem(PERF_KEY, mode); } catch { /* */ }
  level = mode === "auto" ? initialLevel() : mode;
  raised = false; calmWindows = 0;
  apply();
}
/** Kalite değişince çağrılır (hemen bir kez de çağrılır). */
export function onPerf(fn) { subs.add(fn); fn(level, PROFILE[level]); return () => subs.delete(fn); }

/** Otomatik kipte 2 sn'lik pencereyi değerlendirir; saf fonksiyon (test edilir). */
export function judge({ costMs, spanMs, jank, frames }, cur, { calm = 0, raised: up = false } = {}) {
  const share = costMs / Math.max(1, spanMs);         // çizimin zaman payı
  const jankRate = frames ? jank / frames : 0;
  const i = LEVELS.indexOf(cur);
  if ((share > 0.22 || jankRate > 0.2) && i > 0) return { level: LEVELS[i - 1], calm: 0 };
  if (share < 0.05 && jankRate < 0.02 && !up && i < LEVELS.length - 1) {
    if (calm + 1 >= 5) return { level: LEVELS[i + 1], calm: 0, raised: true };   // 10 sn sakin: bir kez yükselt
    return { level: cur, calm: calm + 1 };
  }
  return { level: cur, calm: 0 };
}

function heavyOpen() {
  if (typeof document === "undefined") return false;
  // 3D, simülatör, navigasyon, harita, stüdyo ve yeni bilim pencereleri: açıkken süsler durur
  return document.body.classList.contains("heavy") || !!document.querySelector("#model3d, #sim, #nav, #map, .studio, #chem, #phys");
}

function tick(now) {
  raf = 0;
  if (document.hidden || !loops.size) return;
  if (lastTick && now - lastTick > 50) winJank++;
  lastTick = now; winFrames++;
  const heavy = heavyCache(now);
  for (const h of loops) {
    if (!h.visible || (heavy && h.decor)) { h.last = now; continue; }
    const fps = Math.min(h.fps, h.decor ? PROFILE[level].fps : 60);
    if (now - h.last < 1000 / fps - 3) continue;
    const dt = Math.min(0.1, (now - (h.last || now)) / 1000);
    h.last = now;
    const t0 = performance.now();
    try { h.fn(now, dt); } catch (e) { console.error(e); loops.delete(h); }
    winCost += performance.now() - t0;
  }
  if (!winStart) winStart = now;
  if (now - winStart >= 2000) {
    if (mode === "auto") {
      const r = judge({ costMs: winCost, spanMs: now - winStart, jank: winJank, frames: winFrames }, level, { calm: calmWindows, raised });
      calmWindows = r.calm; if (r.raised) raised = true;
      if (r.level !== level) { level = r.level; apply(); }
    }
    winStart = now; winCost = 0; winJank = 0; winFrames = 0;
  }
  raf = requestAnimationFrame(tick);
}
let heavyAt = 0, heavyVal = false;
function heavyCache(now) { if (now - heavyAt > 500) { heavyAt = now; heavyVal = heavyOpen(); } return heavyVal; }

function kick() { if (!raf && loops.size && !document.hidden) { lastTick = 0; raf = requestAnimationFrame(tick); } }

/**
 * Animasyon kaydet. fn(now, dt). Seçenekler: fps (üst sınır), el (görünmezken durur), decor (süs: kalite
 * düzeyinin kare sınırına uyar ve ağır pencere açıkken durur; varsayılan true).
 */
export function animate(fn, { fps = 30, el = null, decor = true } = {}) {
  const h = { fn, fps, decor, el, last: 0, visible: true, io: null };
  if (el && typeof IntersectionObserver === "function") {
    h.io = new IntersectionObserver((es) => { for (const e of es) h.visible = e.isIntersecting; });
    h.io.observe(el);
  }
  loops.add(h); kick();
  return {
    stop() { loops.delete(h); h.io?.disconnect(); },
    set fps(v) { h.fps = v; },
  };
}

/** Küçük sahnelerde (telefon) çözünürlük piksel bütçesinden seçilir: az yer kaplayan tuval her düzeyde keskin kalır. */
const BUDGET = { low: 0.26e6, mid: 0.5e6, high: 0.9e6 };
/**
 * Tuval boyutu: her karede düzen okumak yerine ResizeObserver ile; kalite düzeyinin DPR sınırı.
 * data-sharp="2.5" olan tuvalde sınır bütçedir (en çok 2.5 kat): yüksek çözünürlüklü telefon ekranında yazılar bulanıklaşmaz.
 */
export function canvasFitter(canvas, maxDpr = 2) {
  let cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1; const sharp = +(canvas.dataset?.sharp || 0);
  if (typeof ResizeObserver === "function") new ResizeObserver(([e]) => { cw = e.contentRect.width || cw; ch = e.contentRect.height || ch; }).observe(canvas);
  return () => {
    const real = window.devicePixelRatio || 1, dpr = sharp ? Math.min(sharp, real, Math.max(PROFILE[level].dpr, Math.sqrt(BUDGET[level] / (cw * ch)))) : Math.min(maxDpr, PROFILE[level].dpr, real);
    const W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    return { g: canvas.getContext("2d"), W, H, dpr: dpr * (canvas._k?.() || 1), css: dpr };   // _k: büyük ekranda yazı ve çizgi ölçeği · css: gerçek piksel oranı
  };
}

if (typeof document !== "undefined") {
  mode = readMode();
  level = mode === "auto" ? initialLevel() : mode;
  if (matchMedia?.("(prefers-reduced-motion: reduce)").matches && mode === "auto") level = "low";
  const ready = () => apply();
  if (document.body) ready(); else document.addEventListener("DOMContentLoaded", ready);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
}
