// Film ekranlarının ortak küçük yardımcıları: durağan zemin katmanı, kablo eğrisi, ölçüm değerleri, barkod, proje kodu.
// Sol ekranın çizimleri os-sol.js, sağ ekranınki os-sag.js, zemin os-zemin.js, çerçeveler os-cerceve.js dosyasındadır.

import { clamp } from "./os-draw.js";

const LIT = "#fbfeff";
/** Durağan zemin: anahtar değişmedikçe bir kez çizilir, sonra resim olarak basılır. */
export const layer = () => { let k = "", c = null; return (key, W, H, fn) => { if (k !== key) { k = key; c ||= document.createElement("canvas"); c.width = Math.max(1, Math.round(W)); c.height = Math.max(1, Math.round(H)); fn(c.getContext("2d")); } return c; }; };
/** Filmin imzası: kalın beyaz çubuk. */
export const slab = (g, x, y, w, h, c = LIT) => { if (w <= 0 || h <= 0) return; g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, Math.min(h, w) * 0.16); g.fill(); };
/** Yumuşak kablo: noktalardan geçen eğri. */
export function cord(g, P, c, lw) {
  g.strokeStyle = c; g.lineWidth = lw; g.lineCap = "round"; g.beginPath(); g.moveTo(...P[0]);
  for (let i = 0; i < P.length - 1; i++) { const a = P[i - 1] || P[i], b = P[i], q = P[i + 1], d = P[i + 2] || q; g.bezierCurveTo(b[0] + (q[0] - a[0]) / 6, b[1] + (q[1] - a[1]) / 6, q[0] - (d[0] - b[0]) / 6, q[1] - (d[1] - b[1]) / 6, q[0], q[1]); } g.stroke(); g.lineCap = "butt";
}
/** Eğri üstündeki nokta (u: 0-1): kablodan geçen işaret. */
export function along(P, u) {
  const n = P.length - 1, t = clamp(u, 0, 0.9999) * n, i = Math.floor(t), f = t - i, a = P[i - 1] || P[i], b = P[i], q = P[i + 1], d = P[i + 2] || q, c1 = [0, 1].map((k) => b[k] + (q[k] - a[k]) / 6), c2 = [0, 1].map((k) => q[k] - (d[k] - b[k]) / 6), v = 1 - f;
  return [0, 1].map((k) => v * v * v * b[k] + 3 * v * v * f * c1[k] + 3 * v * f * f * c2[k] + f * f * f * q[k]);
}
/** Ölçümler: bilgisayar bağlıysa işlemci, bellek, disk; değilse bu cihazın kendi değerleri. */
export function gauges(ws) {
  const T = ws.tele, L = ws.ltele, pc = T.cpu.length > 0; return { pc, a: pc ? ["İŞLEMCİ", T.cpu.at(-1)] : ["AKICILIK", L.fps], b: pc ? ["BELLEK", T.ram.at(-1)] : [L.memName, L.mem], c: pc && T.x.length ? [T.xName || "DİSK", T.x.at(-1)] : [L.batName, L.bat ?? L.netV] };
}
export const part = (v) => (Number.isFinite(v) ? clamp(v / 100, 0, 1) : 0), secNow = (d) => (d.getSeconds() + d.getMilliseconds() / 1000) / 60, dayNow = (d) => (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440;
/** Barkod: her çizgi projenin gerçek bir kod satırıdır (boyu satırın uzunluğu); kod yoksa olay kayıtları. */
export function barcode(g, x, y, w, h, dpr, L, from = 0, c = "150,206,230", a = 0.72) {
  const n = Math.max(4, Math.floor(w / (2.6 * dpr))), s = w / n; for (let i = 0; i < n; i++) { const l = L.length ? String(L[(from + i) % L.length] ?? "").trimEnd().length : 20, k = clamp(l / 60, 0, 1); if (l) { g.fillStyle = `rgba(${c},${(0.18 + k * 0.82) * a})`; g.fillRect(x + i * s, y, s * (0.34 + k * 0.5), h); } }
}
export const codeLines = (ws) => { const p = ws.bench?.prj, t = p?.code?.find((q) => q.text)?.text; if (ws._cl?.t === t && t) return ws._cl.l; const l = t ? t.split("\n") : ws.lines.slice(-60).map((q) => q[2]); ws._cl = { t, l }; return l; };

