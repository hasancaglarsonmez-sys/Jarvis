// Jarvis OS arka planı: açık projenin gerçek kod satırları ve olay kayıtları, sütunlar hâlinde soluk akar.
// Ucuz: her sütun kendi küçük tuvalinde tutulur, yeni satır gelince yalnızca o satır çizilir; ana tuval ~12 fps.

import { PROFILE, perfLevel } from "./perf.js";

const MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";

/**
 * Gerçek kod kaynağı: açık proje → diğer projeler → (hiç proje yoksa) Jarvis'in kendi arayüz kodu.
 * getBench(): Bench (yoksa null). next() → { title, lang, text, project } ya da null (henüz yüklenmedi).
 */
export function codeSource(getBench) {
  const OWN = ["os-stage.js", "os-render.js", "os-bench.js", "os-director.js"], t0 = performance.now(); let turn = 0, own = [], asked = false;
  const lang = (n) => ({ py: "py", ino: "cpp", cpp: "cpp", h: "c", c: "c", js: "js", html: "html", css: "css", sh: "sh", json: "json" }[(String(n).match(/\.(\w+)$/)?.[1] || "").toLowerCase()] || "");
  const loadOwn = async () => { asked = true; for (const f of OWN) { try { const r = await fetch(new URL("./" + f, import.meta.url)); if (r.ok) own.push({ title: "jarvis/" + f, lang: "js", text: (await r.text()).split("\n").map((l) => l.slice(0, 160)).slice(0, 90).join("\n"), project: "JARVIS ARAYÜZÜ" }); } catch { /* çevrimdışı */ } } };
  const files = () => {
    const b = getBench?.(), list = (b?.codeFiles() || []).map((c) => ({ ...c, lang: c.lang || lang(c.title) })); if (list.length) return list;
    if (b && !b.settled && performance.now() - t0 < 9000) return [];   // projeler okunuyor: önce onların kodu beklenir
    if (!asked) loadOwn(); return own;
  };
  return { ready: () => files().length > 0, next() { const list = files(); return list.length ? list[turn++ % list.length] : null; } };
}

/** Kaynaktan satır satır okuyan üretici (sütunlar için). */
export function lineFeed(source) {
  let lines = [], i = 0;
  return () => { if (i >= lines.length) { const f = source.next(); i = 0; lines = f ? ["// " + f.title, ...f.text.split("\n").filter((l) => l.trim()).slice(0, 80)] : []; } return lines[i++] || ""; };
}

/**
 * Arka plan çizicisi: (zaman) ile çağrılır. ws.state "idle" değilse sütunlar hızlanır.
 * skip(): [x0, x1] (0-1) → proje çiziminin bulunduğu aralık; oraya yazı gelmez, çizimin arkası siyah kalır.
 */
export function ambient(c, ws = {}, { columns = 5, fps = 12, source = codeSource(() => ws.bench), alpha = 0.1, skip = null } = {}) {
  let cols = [], key = "", last = -1;
  const build = (W, H, dpr) => {
    const lh = Math.round(13 * dpr), n = Math.max(1, Math.round(columns * Math.min(1, W / dpr / 1300))), w = Math.floor(W / n);
    cols = Array.from({ length: n }, (_, i) => {
      const cv = document.createElement("canvas"); cv.width = w - 20 * dpr; cv.height = H + lh; const g = cv.getContext("2d"); g.font = `${Math.round(9.5 * dpr)}px ${MONO}`; g.textBaseline = "alphabetic";
      return { cv, g, x: i * w + 10 * dpr, off: 0, feed: lineFeed(source), sp: 7 + ((i * 5) % 7), lh };
    });
  };
  const push = (o) => { const { cv, g, lh } = o; g.globalCompositeOperation = "copy"; g.drawImage(cv, 0, -lh); g.globalCompositeOperation = "source-over"; const t = o.feed(); g.fillStyle = /^\s*(\/\/|#|\/\*|\*)/.test(t) ? "rgba(214,232,238,.95)" : "rgba(133,166,176,.9)"; g.fillText(t.slice(0, 90), 0, cv.height - 4); };
  return (time) => {
    const low = perfLevel() === "low"; if (time - last < 1 / (low ? 5 : fps)) return; const dt = last < 0 ? 0 : Math.min(0.3, time - last); last = time;
    const dpr = Math.min(PROFILE.dpr || 1, devicePixelRatio || 1), W = Math.max(1, Math.round(c.clientWidth * dpr)), H = Math.max(1, Math.round(c.clientHeight * dpr)); if (W < 40 || H < 40) return;
    if (!key && source.ready && !source.ready()) return;   // kod gelmeden boş sütun kurma
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } if (key !== W + "x" + H) { key = W + "x" + H; build(W, H, dpr); for (const o of cols) for (let i = 0; i < Math.ceil(H / o.lh); i++) push(o); }
    const g = c.getContext("2d"), k = ws.state && ws.state !== "idle" ? 3.2 : 1; g.clearRect(0, 0, W, H); g.globalAlpha = alpha;
    const [sa, sb] = skip?.() || [2, 2];
    for (const o of cols) { const m = (o.x + o.cv.width / 2) / W; if (m > sa && m < sb) continue; o.off += dt * o.sp * dpr * k; while (o.off >= o.lh) { o.off -= o.lh; push(o); } g.drawImage(o.cv, o.x, -o.off); } g.globalAlpha = 1;
  };
}
