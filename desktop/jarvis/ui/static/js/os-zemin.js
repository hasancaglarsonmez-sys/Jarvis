// Filmin iki monitörünün zemini, üst bandı ve alttaki basamaklı beyaz çubukları (ölçüler ekranların düz kayıtlarından; çizimler özgündür).
// Zemin durağandır: yalnız boyut, masaüstü ya da sahne değişince çizilir. Üst bant ve basamaklar gerçek değerleri gösterir.
// Yatay yerler monitör genişliğinin 1500'de biri, dikey ölçüler film pikselidir (u).

import { canvasFitter } from "./perf.js";
import { TAU, clamp } from "./os-draw.js";
import { txt, box, line, grad, arc, dot, up, two, pct } from "./os-film.js";
import { white, tagBar, head, floor, mesh, marks, rail, LIT, PALE, EDGE, INKY } from "./os-cerceve.js";
import { gauges } from "./os-kare.js";

const PETROL = ["#1f6f98", "#174f78", "#0d2f50"];
/** Sol monitörün masaüstüne ve sahneye göre değişen blokları: [sol, üst, en, boy, renk, saydamlık]. */
const BLOCKS = {
  1: [], ag: [], sonuc: [[0, 0, 1, 1, "4,12,22", 0.35]], ses: [[0, 0.3, 0.5, 0.7, "14,56,92", 0.5]],
  proje: [[0, 0, 0.62, 0.4, "1,3,7", 0.8], [0, 0.4, 0.44, 0.6, "15,58,96", 0.55], [0.6, 0.2, 0.4, 0.8, "9,34,58", 0.6]],
  2: [[0, 0, 0.26, 0.62, "2,5,10", 0.85], [0, 0.62, 0.3, 0.38, "18,66,104", 0.5], [0.76, 0, 0.24, 0.3, "3,10,18", 0.8]],
  3: [[0, 0, 0.2, 1, "2,6,12", 0.75], [0.62, 0, 0.38, 0.3, "18,70,106", 0.4], [0.2, 0.7, 0.8, 0.3, "8,32,56", 0.6]],
  4: [[0, 0, 0.32, 0.48, "2,6,12", 0.8], [0.3, 0.02, 0.42, 0.46, "16,62,98", 0.4], [0, 0.48, 0.44, 0.52, "12,46,80", 0.5], [0.72, 0, 0.28, 0.46, "3,9,16", 0.8]],
  5: [[0, 0, 0.4, 0.5, "2,6,12", 0.7], [0, 0.5, 0.36, 0.5, "15,58,96", 0.5]], 6: [[0, 0.42, 1, 0.2, "15,58,96", 0.4]],
};
/** Tek monitörün zemini. side: -1 sol, 1 sağ. */
function monitor(g, x, y, w, h, key, side, u, tall) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); const p = (n) => n * u; let q;
  if (side < 0) {
    g.fillStyle = grad(g, x, y, x + w * 0.35, y + h, [0, "#020409"], [0.42, "#040c17"], [1, "#081a2e"]); g.fillRect(x, y, w, h); q = g.createRadialGradient(x + w * 0.74, y + h * 0.62, 0, x + w * 0.74, y + h * 0.62, w * 0.62); q.addColorStop(0, "rgba(14,52,92,.62)"); q.addColorStop(0.6, "rgba(12,42,76,.4)"); q.addColorStop(1, "rgba(8,26,48,0)"); g.fillStyle = q; g.fillRect(x, y, w, h);
    for (const [a, b, c, d, col, al] of BLOCKS[key] || BLOCKS[1]) { const X = Math.round(x + w * a), Y = Math.round(y + h * b); g.fillStyle = grad(g, X, Y, X + w * c * 0.6, Y + h * d, [0, `rgba(${col},${al})`], [1, `rgba(${col},${al * 0.7})`]); g.fillRect(X, Y, Math.ceil(w * c), Math.ceil(h * d)); box(g, X, Y, w * c, 1, "rgba(150,196,220,.22)"); }
    mesh(g, x + w * 0.6, y + h * 0.02, w * 0.4, h * 0.16, 11 * u, "rgba(120,176,210,.035)"); mesh(g, x + w * 0.4, y + h * 0.66, w * 0.6, h * 0.2, 11 * u, "rgba(120,176,210,.045)"); floor(g, x + w * 0.39, y + h * 0.86, w * 0.61, h * 0.14, "rgba(74,128,164,.17)"); if (key !== 1 && key !== "ag") marks(g, x + w * 0.05, y + h * 0.05, w * 0.9, h * 0.9, u * 1.2, 0.3);
  } else {
    g.fillStyle = grad(g, x, y, x, y + h, [0, "#020408"], [0.3, "#030912"], [0.55, "#071a30"], [1, "#08213c"]); g.fillRect(x, y, w, h); q = g.createRadialGradient(x + w * 0.62, y + h * 0.72, 0, x + w * 0.62, y + h * 0.72, w * 0.55); q.addColorStop(0, "rgba(18,62,106,.55)"); q.addColorStop(1, "rgba(18,62,106,0)"); g.fillStyle = q; g.fillRect(x, y + h * 0.3, w, h * 0.7);
    mesh(g, x + w * 0.5, y + h * 0.5, w * 0.5, h * 0.44, 11 * u, "rgba(120,176,210,.05)"); marks(g, x + w * 0.51, y + h * 0.6, w * 0.13, h * 0.32, u, 0.5); floor(g, x + w * 0.49, y + h * 0.88, w * 0.51, h * 0.12, "rgba(74,128,164,.2)"); box(g, x + w * 0.518, y, p(18), h * 0.6, "rgba(1,4,9,.9)"); box(g, x + w * 0.518, y, 1, h * 0.6, "rgba(130,160,178,.5)");
  }
  // çerçeve çizgileri
  box(g, x, y, w, 1, "rgba(182,212,226,.75)"); box(g, x, y + p(4), w, 1, "rgba(120,152,170,.28)"); for (const X of [x, x + w - Math.max(1, p(1.6))]) box(g, X, y, Math.max(1, p(1.6)), h, "rgba(186,214,228,.85)"); box(g, x, y + h - Math.max(1, p(2)), w, Math.max(1, p(2)), "rgba(226,242,249,.95)");
  if (!tall && side < 0) { const X = x + w - p(17); box(g, X - p(3), y + p(8), p(14), h - p(16), "rgba(2,7,13,.8)"); box(g, X + p(3), y + p(8), 1, h - p(16), "rgba(120,152,170,.5)"); }
  g.restore();
}
/** key: masaüstü (1-6) ya da sahne adı · split: iki monitörün ayrım çizgisi (0-1; 1: tek monitör) · k: çerçeve ölçeği · u: film pikseli. */
export function ground(g, W, H, key = 1, { top = 44, bar = 34, split = 1, k = 1, u = k * 0.66 } = {}) {
  const tall = key === 6, one = tall || key === 5 || split >= 1, X1 = one ? W : Math.round(W * split), h = H - top - bar; g.fillStyle = "#010204"; g.fillRect(0, 0, W, H); g.lineWidth = 1;
  monitor(g, one && tall ? Math.round(W * 0.03) : 0, top, one ? (tall ? Math.round(W * 0.94) : W) : X1 - Math.round(4 * k), h, key, -1, u, tall); if (!one) monitor(g, X1 + Math.round(4 * k), top, W - X1 - Math.round(4 * k), h, key, 1, u, false);
}

const NAMES = { 1: "ANA", 2: "PROJE ATÖLYESİ", 3: "PROJELER", 4: "VERİ" };
/**
 * Üst bant. Solda koyu şerit ile petrol bant, kapalı pencere sekmesi (Jarvis'in adı; beyaz çubuğu içinde bulunulan dakikadır) ve sağda projelerdeki son
 * değişiklik; sağ monitörde gri bantta iki satır gerçek ayar (beyin, ses, proje, sıradaki iş).
 */
export function topBand(c, ws) {
  const fit = canvasFitter(c, 1.5); let last = "", sub = -1;
  return () => {
    const { g, W, H, css } = fit(), d = new Date(), R = ws.settingRows(), mod = document.getElementById("top-mod")?.textContent || "", s6 = Math.floor((d.getSeconds() * 1000 + d.getMilliseconds()) / 250), key = [W, H, mod, ws.vd, ws.form, ws.split, JSON.stringify(R), s6].join("|"); if (key === last || H < 10) return; last = key; const sp = Math.round(W * (ws.split ?? 0.5)), u = H / 87, ed = 4 * css, p = (n) => n * u; g.clearRect(0, 0, W, H); box(g, 0, 0, W, H, "#010306");
    const L = (x) => (x / 1500) * (sp - ed), Q = (x) => sp + ed + (x / 1500) * (W - sp - ed), b0 = p(35), b1 = p(71), lw = Math.max(1, Math.round(p(2.6)));
    // sol monitör
    g.fillStyle = grad(g, 0, 0, 0, b0, [0, "#0c2233"], [0.12, "#2c627f"], [0.2, "#143a52"], [0.7, "#1a4a66"], [1, "#123449"]); g.fillRect(0, 0, sp - ed, b0); g.fillStyle = grad(g, 0, 0, sp, 0, [0, "#175a80"], [0.35, "#227da4"], [0.8, "#2f9abe"], [1, "#2a8cb0"]); g.fillRect(0, b0, sp - ed, b1 - b0); g.fillStyle = grad(g, 0, b0, 0, b1, [0, "rgba(190,240,252,.34)"], [0.2, "rgba(190,240,252,0)"], [1, "rgba(0,26,40,.22)"]); g.fillRect(0, b0, sp - ed, b1 - b0);
    for (const [a, b, x] of [[0, 90, 94], [1300, 1407, 1411]]) { box(g, L(a), p(17), L(b) - L(a), 1, "rgba(150,186,204,.7)"); g.strokeStyle = "rgba(170,202,218,.8)"; g.lineWidth = 1; g.strokeRect(Math.round(L(x)) + 0.5, Math.round(p(11)) + 0.5, p(9), p(12)); txt(g, String(x < 700 ? ws.vd : new Set([...ws.wins.values()].filter((q) => !q.hidden && ws.onDesk(q))).size), L(x) + p(4.8), p(20.6), p(8.4), "rgba(214,232,240,.9)", { a: "center", w: 600 }); }
    for (let i = 0; i < 26; i++) box(g, L(420 + i * 32), p(9), L(i % 5 ? 10 : 22), 1, "rgba(170,202,218,.32)"); white(g, 0, b1 + p(1), sp - ed, lw, 1); box(g, 0, H - Math.max(1, p(2)), sp - ed, 1, "rgba(150,186,204,.4)");
    { const x = L(33), w = Math.max(L(318), p(250)); head(g, x, p(11), w, u * 1.22, { title: "J.A.R.V.I.S.", big: p(15), hot: true }); box(g, x, p(32), w, p(4), "rgba(3,10,17,.9)"); g.fillStyle = grad(g, 0, p(38), 0, p(70), [0, "#0d2436"], [0.2, "#050c14"], [0.85, "#050c14"], [1, "#0f2a3e"]); g.fillRect(x, p(38), w, p(32)); box(g, x, p(38), w, 1, PALE); box(g, x, p(70), w, 1, EDGE); const k = (d.getSeconds() + d.getMilliseconds() / 1000) / 60, X = x + p(22), ww = w - p(44), tw = ww * (0.62 - k * 0.34); tagBar(g, X, p(48), tw, p(12), u * 1.1, `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`); white(g, X + tw, p(48), ww - tw, p(12)); }
    txt(g, mod, L(1474), b0 + (b1 - b0) * 0.5 + p(6.4), p(18), "rgba(206,238,248,.95)", { w: 400, a: "right", max: L(420) }); txt(g, NAMES[ws.vd] || "", L(560), b0 + (b1 - b0) * 0.5 + p(5), p(13), "rgba(196,232,244,.5)", { w: 500 });
    // sağ monitör
    const x0 = sp + ed; g.fillStyle = grad(g, 0, 0, 0, b1, [0, "#16303f"], [0.03, "#5fa6c4"], [0.11, "#3f7e9c"], [0.15, "#38536a"], [0.5, "#435768"], [1, "#4f5a64"]); g.fillRect(x0, 0, W - x0, b1); box(g, x0, p(14), W - x0, 1, "rgba(190,214,226,.28)"); box(g, x0, p(33), W - x0, 1, "rgba(20,34,46,.35)"); white(g, x0, b1 + p(1), W - x0, lw, 1); box(g, x0, H - Math.max(1, p(2)), W - x0, 1, "rgba(150,186,204,.4)");
    const f = Math.max(p(13.4), 9 * css), cols = Q(1500) - x0 > 900 * css ? [[118, 300], [438, 420]] : [[130, 270], [470, 270]], arrow = (x, y) => { box(g, x, y - f * 0.86, f * 0.98, f * 1.02, "rgba(10,18,26,.92)"); g.fillStyle = "rgba(150,170,184,.9)"; g.beginPath(); g.moveTo(x + f * 0.28, y - f * 0.5); g.lineTo(x + f * 0.72, y - f * 0.5); g.lineTo(x + f * 0.5, y - f * 0.2); g.fill(); };
    R.forEach(([k, v], i) => { const [cx, cw] = cols[i >> 1] || cols[1], y = p(i % 2 ? 50 : 28), X = Q(cx); txt(g, k + ":", X, y, f, "#f4f9fb", { w: 700, a: "right", max: Q(cx) - x0 - 2 }); arrow(X + f * 0.25, y); txt(g, v, X + f * 1.55, y, f, "#f4f9fb", { w: 700, max: Q(cx + cw) - Q(cx) - f * 1.6 }); });
  };
}

/**
 * Ekranın altı (film 1:24): üst üste binen pencere altlıklarının beyaz çubukları. Solda işlemci ve bellek kadar uzayan iki kademeli çubuk, etiketli çubuklar
 * (iş, disk); sağda iki beyaz çubuğun arasında kayan koyu parça içinde bulunulan dakikadır, hücreler bu masaüstünde açık pencerelerdir.
 */
export function steps(c, ws) {
  const fit = canvasFitter(c, 1.5), at = {};
  return (time) => {
    const { g, W, H, css } = fit(); if (H < 8 * css) return; const one = !ws.split || ws.split >= 1, sp = one ? W : Math.round(W * ws.split), u = H / 60, ed = one ? 0 : 4 * css, p = (n) => n * u, M = gauges(ws), d = new Date(), ease = (k, v) => (at[k] = (at[k] ?? 0) + ((Number.isFinite(v) ? clamp(v, 0, 1) : 0) - (at[k] ?? 0)) * 0.18), a = ease("a", M.a[1] / 100), b = ease("b", M.b[1] / 100), z = ease("c", (M.c[1] ?? 0) / 100), act = ws.procs.filter((q) => !q.t1).at(-1), done = ws.procs.filter((q) => q.t1).length, job = ease("j", ws.planF ?? (act ? (time * 0.3) % 1 : ws.procs.length ? done / ws.procs.length : 1));
    box(g, 0, 0, W, H, "#02060b"); const L = (x) => (x / 1500) * (sp - ed), cell = (x, y, w, h) => { box(g, x, y, w, h, "#04090f"); g.strokeStyle = "rgba(84,112,130,.75)"; g.lineWidth = 1; g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1); }, dark = (x, y, w, h, s) => { g.fillStyle = grad(g, 0, y, 0, y + h, [0, "#2b5673"], [0.25, "#16364f"], [1, "#0f2a40"]); g.fillRect(x, y, w, h); if (s) txt(g, s, x + p(10), y + h * 0.78, Math.max(p(10), 7 * css), "rgba(180,208,222,.85)", { w: 600, max: w - p(20) }); };
    // sol
    box(g, 0, 0, sp - ed, H, "#061424"); g.fillStyle = grad(g, 0, 0, 0, H, [0, "rgba(20,56,86,.6)"], [1, "rgba(6,18,32,.2)"]); g.fillRect(0, 0, sp - ed, H * 0.4); white(g, L(6), p(2), L(94), p(8)); cell(L(6), p(12), L(58), p(26)); cell(L(66), p(12), L(32), p(26));
    const xa = L(102 + 280 + 330 * a); dark(L(102), p(24), L(1018), p(19)); white(g, L(102), p(24), xa - L(102), p(19)); box(g, L(180), p(24), L(50), p(3), "#8aa2b0"); box(g, L(180), p(24), L(50), p(2), "#061424"); tagBar(g, xa - L(70), p(33), L(70), p(10), u, `${up(M.a[0])} ${pct(M.a[1])}`); g.strokeStyle = "rgba(120,152,170,.6)"; g.lineWidth = 1; const tx = L(915); box(g, tx, p(43), p(16), p(10), "#0f2a40"); txt(g, "L", tx + p(8), p(51), p(8), "rgba(190,214,226,.8)", { a: "center" });
    { const x = L(776), w = L(264), t = w * (0.62 - 0.4 * b); dark(x - p(6), p(12), w + p(12), p(13)); tagBar(g, x, p(14), t, p(9), u, `${up(M.b[0])} ${pct(M.b[1])}`); white(g, x + t, p(14), w - t, p(9)); } { const x = L(1072), w = L(320), t = w * (0.62 - 0.4 * job); dark(x - p(6), p(3), w + p(12), p(14)); tagBar(g, x, p(6), t, p(9), u, act ? "SÜRÜYOR" : `İŞLEM ${done}/${ws.procs.length}`); white(g, x + t, p(6), w - t, p(9)); }
    white(g, L(1120), p(27), L(120 + 163 * z), p(17)); cell(L(1406), p(24), L(30), p(20)); cell(L(1438), p(24), L(50), p(20)); box(g, L(20), p(49), L(1460), p(7), "#04090f"); box(g, L(20), p(49), L(1460), 1, "rgba(84,112,130,.7)"); box(g, L(6), p(56), L(1488), 1, "rgba(120,152,170,.5)");
    if (one) return;
    // sağ
    const x0 = sp + ed, Q = (x) => x0 + (x / 1500) * (W - x0); box(g, x0, 0, W - x0, H, "#04101d"); g.fillStyle = grad(g, 0, 0, 0, p(22), [0, "#0b2640"], [1, "#061628"]); g.fillRect(x0, 0, W - x0, p(22)); const n = [...ws.wins.values()].filter((q) => !q.hidden && ws.onDesk(q)).length; for (let i = 0; i < 7; i++) { g.strokeStyle = "rgba(110,150,176,.62)"; g.lineWidth = 1; g.strokeRect(Math.round(Q(640 + i * 53.4)) + 0.5, p(4) + 0.5, Q(53) - Q(0), p(14)); if (i < n % 8) box(g, Q(640 + i * 53.4) + 2, p(4) + 2, Q(53) - Q(0) - 3, p(14) - 3, "rgba(70,130,168,.3)"); }
    const t = (d.getSeconds() + d.getMilliseconds() / 1000) / 60, x1 = 103 + 354 + 194 * (0.5 + 0.5 * Math.sin(t * TAU)), x2 = x1 + 552; box(g, x0, p(26), W - x0, p(23), "#02060b"); cell(Q(17), p(28), Q(30) - Q(0), p(19)); cell(Q(48), p(28), Q(54) - Q(0), p(19)); white(g, Q(103), p(29), Q(x1) - Q(103), p(17)); dark(Q(x1), p(29), Q(x2) - Q(x1), p(17), up(ws.link?.host || ws.link?.where || "")); g.strokeStyle = "rgba(130,162,180,.7)"; g.strokeRect(Q(x1) + 0.5, p(29) + 0.5, Q(x2) - Q(x1), p(17)); white(g, Q(x2), p(29), Q(1400) - Q(x2), p(17)); cell(Q(1402), p(28), Q(34) - Q(0), p(19)); cell(Q(1437), p(28), Q(49) - Q(0), p(19)); g.strokeRect(Q(32) + 0.5, p(50) + 0.5, Q(1440) - Q(0), p(7)); box(g, Q(911), p(48), p(7), p(9), "rgba(130,162,180,.8)");
  };
}
