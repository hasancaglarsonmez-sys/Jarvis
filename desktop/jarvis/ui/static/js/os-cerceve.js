// Filmin pencere çerçeveleri ve küçük süsleri (video 1:20 sonrası; ölçüler ekranların düz kayıtlarından alındı, çizimler özgündür).
// Her ölçü "film pikseli"dir: monitör 1063 satır sayılır, u = bir film pikselinin tuvaldeki karşılığı. Böylece kalınlıklar her ekranda aynı oranda kalır.
//  a: başlıklı pencere (iki boş hap, küçük ad, altta kalın siyah kuşak içinde etiket + beyaz çubuk) · s: aynısının alçak altlıklısı
//  b: başlıksız geniş pencere (solda beyaz parçalı ray, sağda halkalı ray) · c: uzun sütun · r: sağ ekranın köşe vidalı kutusu
//  d: cetvelli büyük mavi pencere · w: dalga penceresi · m: dikte alanı · h: üstünde kalın beyaz çubuk olan küçük kutu
// Çubukların boyu, etiketler ve minik yazılar gerçek değerlerdir (ws.meterOf, ws.captionOf).

import { TAU, clamp } from "./os-draw.js";
import { txt, box, line, grad, arc, dot, two } from "./os-film.js";

export const PALE = "rgba(178,204,217,.86)", EDGE = "rgba(122,152,170,.55)", THIN = "rgba(112,142,160,.32)", NAME = "rgba(166,190,202,.95)", LIT = "#f7fcff", INKY = "#04080d";
/** Çerçeve payları (film pikseli): üst, sağ, alt, sol. */
export const RIM = { a: [18, 17, 50, 17], s: [16, 9, 27, 9], b: [22, 29, 25, 15], c: [13, 27, 14, 27], r: [17, 13, 17, 13], d: [47, 19, 60, 3], w: [12, 19, 36, 15], m: [30, 19, 32, 16], h: [32, 7, 50, 7] };
const px = (u, n) => Math.max(1, Math.round(n * u));

/** Parlak beyaz çubuk: üstü hafif açık, kenarında ince mavi ışık. */
export function white(g, x, y, w, h, a = 1) {
  if (w <= 0 || h <= 0) return; x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.max(1, Math.round(h));
  g.globalAlpha = a * 0.28; box(g, x - 1, y - 1, w + 2, h + 2, "#7fd0f2"); g.globalAlpha = a; g.fillStyle = grad(g, 0, y, 0, y + h, [0, "#ffffff"], [0.6, "#f7fcff"], [1, "#dceef6"]); g.fillRect(x, y, w, h); g.globalAlpha = 1;
}
/** Etiket parçası: gri mavi zeminde minik koyu yazı, solunda beyaz uç. */
export function tagBar(g, x, y, w, h, u, s) {
  g.fillStyle = grad(g, x, 0, x + w, 0, [0, "#5d7686"], [0.45, "#8ea6b4"], [1, "#4f6878"]); g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); box(g, x, y, px(u, 2), h, LIT);
  txt(g, s, x + w / 2, y + h * 0.82, Math.min(h * 0.98, 9.4 * u), "rgba(10,24,34,.86)", { w: 700, a: "center", max: w - 8 * u });
}
/** Filmin göz işareti: kalın beyaz halka, siyah içi, ortasında ışık. */
export function eye(g, x, y, u, a = 1) { g.globalAlpha = a; dot(g, x, y, 7.4 * u, LIT); dot(g, x, y, 4 * u, "#05090e"); dot(g, x, y, 1.5 * u, "rgba(226,238,244,.95)"); g.globalAlpha = 1; }

/** Pencere başlığı: iki boş hap, küçük ad, sağda çift ince çizgi. */
export function head(g, x, y, w, u, { title = "", note = "", hot = false, dots = 0, big = 0 } = {}) {
  const p = (n) => px(u, n), h = p(16); x = Math.round(x); y = Math.round(y); w = Math.round(w);
  g.fillStyle = grad(g, 0, y, 0, y + h, [0, "rgba(16,33,49,.96)"], [0.5, "rgba(9,20,32,.97)"], [1, "rgba(6,14,23,.98)"]); g.fillRect(x, y, w, h);
  box(g, x, y, w, p(1), hot ? PALE : EDGE); box(g, x, y, p(1), h, EDGE); box(g, x + w - p(1), y, p(1), h, EDGE); box(g, x + p(4), y + p(3), w - p(8), 1, "rgba(120,150,168,.16)");
  let tx = x + p(12);
  if (dots) { for (let i = 0; i < dots; i++) arc(g, tx + p(5) + i * p(11), y + h / 2, 3.4 * u, 0, TAU, "rgba(150,176,190,.75)", Math.max(1, u)); tx += p(11) * dots + p(10); }
  else {
    const pw = Math.min(p(50), Math.round(w * 0.135)), py = y + p(5), ph = p(7); g.strokeStyle = "rgba(108,136,154,.72)"; g.lineWidth = Math.max(1, Math.round(u)); g.fillStyle = "rgba(2,6,10,.55)";
    for (const i of [0, 1]) { const X = tx + i * (pw + p(7)); g.fillRect(X, py, pw, ph); g.strokeRect(X + 0.5, py + 0.5, pw - 1, ph - 1); box(g, i ? X + pw - p(5) : X + p(1), py + ph / 2 - p(2), p(4), p(4), "rgba(196,214,224,.92)"); } tx += pw * 2 + p(26);
  }
  const fs = big || 11 * u, room = x + w - tx - p(16); if (room > 14 * u) { g.font = `500 ${Math.round(fs)}px sans-serif`; txt(g, title, tx, y + h * 0.5 + 11 * u * 0.36, fs, hot ? "#e2eff5" : NAME, { w: 500, max: room }); const tw = g.measureText(title).width; if (note && room - tw > 60 * u) txt(g, note, x + w - p(16), y + h * 0.5 + 8 * u * 0.36, 8.4 * u, "rgba(128,156,172,.7)", { a: "right", max: room - tw - 22 * u }); }
  for (const i of [7, 11]) box(g, x + w - p(i), y + p(3), 1, h - p(6), "rgba(130,158,174,.6)"); return h;
}
/** Pencere altlığı: açık çizgi, lacivert şerit, siyah kuşakta [etiket][beyaz çubuk], altta iki ince çizgi. v: 0-1 beyaz payı. low: alçak. */
export function foot(g, x, y, w, u, { cap = "", v = 1, hot = false, flip = false, low = false } = {}) {
  const p = (n) => px(u, n), H = p(low ? 27 : 50), a = p(low ? 6 : 11), b = p(low ? 17 : 34), bh = p(low ? 7 : 10), by = y + a + Math.round((b - a - bh) * (low ? 0.5 : 0.28)), m = low ? p(10) : p(30); x = Math.round(x); y = Math.round(y); w = Math.round(w);
  g.fillStyle = grad(g, 0, y, 0, y + H, [0, "#0f2031"], [0.2, "#0b1827"], [0.7, "#0a1624"], [1, "#0c1c2c"]); g.fillRect(x, y, w, H); box(g, x, y, w, p(1.5), hot ? LIT : PALE); box(g, x, y + a, w, b - a, INKY); box(g, x, y + a - 1, w, 1, EDGE); box(g, x, y + b, w, 1, "rgba(120,150,168,.75)"); box(g, x, y + H - p(3), w, 1, THIN); box(g, x, y, 1, H, EDGE); box(g, x + w - 1, y, 1, H, EDGE);
  if (!low) for (const X of [x + p(4), x + w - m + p(3)]) { g.strokeStyle = "rgba(92,118,134,.5)"; g.lineWidth = 1; g.strokeRect(X + 0.5, by + 0.5, m - p(8), bh - 1); }
  const W = w - m * 2, lw = Math.round(W * clamp(1 - v * 0.75, 0.3, 0.72)), ww = W - lw; if (W < 20 * u) return H;
  if (flip) { white(g, x + m, by, ww - p(12), bh); tagBar(g, x + m + ww - p(12), by, lw, bh, u, cap); white(g, x + m + W - p(12), by, p(12), bh); } else { tagBar(g, x + m, by, lw, bh, u, cap); white(g, x + m + lw, by, ww, bh); } return H;
}
/** a ve s çerçevesi: başlık, iki yanda siyah raylar, altlık. */
export function frameA(g, W, H, u, o = {}) {
  const p = (n) => px(u, n), low = !!o.low, r = p(low ? 9 : 17), f = p(low ? 27 : 50), h = p(16), y1 = H - f; if (y1 < h + 4) return;
  for (const s of [0, 1]) {
    const X = s ? W - r : 0, at = (n, w, c) => box(g, s ? W - n - w : n, h, w, y1 - h, c); box(g, X, h, r, y1 - h, "rgba(7,16,26,.94)"); at(0, 1, EDGE);
    if (!low) { at(p(4), p(1), THIN); at(p(5), p(8), INKY); at(p(13), 1, "rgba(120,150,168,.28)"); } at(r - p(1.5), p(1.5), o.hot ? LIT : PALE);
  }
  head(g, 0, 0, W, u, o); box(g, 0, h, W, p(1.5), o.hot ? LIT : PALE); foot(g, 0, y1, W, u, o);
}
/** Raydaki beyaz parçalar: P: [[başlangıç, bitiş]…] 0-1; arada koyu yuvalar ve küçük düğümler. */
export function rail(g, x, y, w, h, u, P, { knobs = true } = {}) {
  const p = (n) => px(u, n); box(g, x, y, w, h, INKY); box(g, x, y, 1, h, PALE); box(g, x + w - 1, y, 1, h, PALE); let last = 0;
  for (const [a, b] of P) { const Y = y + h * a; if (knobs && a - last > 0.06) { const m = y + h * (last + a) / 2; box(g, x + 1, m, w - 2, p(2), "rgba(186,208,220,.75)"); for (const q of [last, a]) if (q > 0.01) dot(g, x + w / 2, y + h * q + (q === a ? -p(4) : p(4)), 2.2 * u, "rgba(120,146,160,.8)"); } white(g, x + 2, Y, w - 4, h * (b - a)); last = b; }
}
/** b çerçevesi: başlıksız, üstte koyu şerit, solda beyaz parçalı ray, sağda halkalar ve küçük karelerle ikinci ray. a, b: 0-1, beyaz parçaların yeri. */
export function frameB(g, W, H, u, { a = 0.3, b = 0.5, hot = false, title = "", note = "", cap = "" } = {}) {
  const p = (n) => px(u, n), t = p(22), f = p(25), l = p(15), r = p(29), c = hot ? LIT : EDGE;
  g.fillStyle = grad(g, 0, 0, 0, t, [0, "#0c1c2c"], [0.5, "#081522"], [1, "#0a1a29"]); g.fillRect(0, 0, W, t); g.fillStyle = grad(g, 0, H - f, 0, H, [0, "#0b1b2b"], [0.45, "#07121e"], [1, "#0c1d2e"]); g.fillRect(0, H - f, W, f);
  for (const [y, k] of [[0, c], [p(3), THIN], [t - 1, "rgba(130,160,176,.5)"], [H - f, "rgba(130,160,176,.5)"], [H - f + p(9), THIN], [H - 1, c], [H - p(4), THIN]]) box(g, 0, y, W, 1, k);
  box(g, W * 0.62, H - f + p(9) - 1, W * 0.17, p(1.5), "rgba(196,216,226,.7)"); if (title) txt(g, title, l + p(10), t * 0.68, 10 * u, "rgba(138,166,182,.62)", { max: W * 0.4 }); if (note) txt(g, note, W - r - p(8), t * 0.68, 8.6 * u, "rgba(120,148,164,.55)", { a: "right", max: W * 0.4 }); if (cap) txt(g, cap, l + p(10), H - f * 0.3, 8.4 * u, "rgba(120,148,164,.55)", { max: W * 0.4 });
  // sağ ray
  const X = W - r; box(g, X, 0, r, H, "rgba(9,20,32,.97)"); for (const [n, k] of [[0, PALE], [p(18), EDGE], [r - 1, c]]) box(g, X + n, 0, 1, H, k); for (let i = 0; i < 6 && t + p(24) + i * p(11.5) < H * 0.5; i++) arc(g, X + p(9), t + p(12) + i * p(11.5), 3.5 * u, 0, TAU, "rgba(118,146,162,.85)", Math.max(1, u * 0.9));
  if (H > 200 * u) for (let i = 0; i < 4; i++) { const Y = H * (0.36 + i * 0.105); box(g, X + p(20), Y, p(7), p(22), INKY); box(g, X + p(19), Y + p(27), p(4), p(2), "rgba(206,224,232,.85)"); } g.strokeStyle = EDGE; g.lineWidth = 1; for (const Y of [p(4), H - p(20), H - p(11)]) g.strokeRect(X + p(3) + 0.5, Y + 0.5, p(12), p(6));
  rail(g, 0, 0, l, H, u, [[0.05 + clamp(a, 0, 1) * 0.24, 0.18 + clamp(a, 0, 1) * 0.24], [0.52 + clamp(b, 0, 1) * 0.26, 0.69 + clamp(b, 0, 1) * 0.26]]);
}
/** c çerçevesi: uzun sütun. Solda ayrı duran ince ray uzun beyaz parçalarla, üstte ve altta parlak kapaklar. */
export function frameC(g, W, H, u, { a = 0.3, b = 0.5, hot = false } = {}) {
  const p = (n) => px(u, n), l = p(13), x = p(21), r = p(25), t = p(11), c = hot ? LIT : PALE; box(g, 0, 0, W, H, "rgba(3,9,16,.82)");
  rail(g, 0, 0, l, H, u, [[0.07 + clamp(a, 0, 1) * 0.05, 0.27 + clamp(a, 0, 1) * 0.05], [0.42 + clamp(b, 0, 1) * 0.06, 0.8 + clamp(b, 0, 1) * 0.06]], { knobs: false }); box(g, l + p(3), 0, 1, H, THIN); for (const k of [0.29, 0.31, 0.33, 0.35]) box(g, l + p(2), H * k, p(4), 1, "rgba(180,204,216,.6)");
  g.strokeStyle = c; g.lineWidth = Math.max(1, Math.round(u * 1.4)); g.beginPath(); g.roundRect(x, t, W - x - r + p(2), H - t - p(12), 3 * u); g.stroke();
  for (const [y, k] of [[0, 0.62], [H - p(11), 0.5]]) { g.fillStyle = grad(g, x, 0, W - r, 0, [0, "#16283a"], [k - 0.1, "#2a4156"], [k + 0.05, "#aebfca"], [k + 0.2, "#6d8494"], [1, "#22384c"]); g.fillRect(x, y, W - x - r + p(2), p(10)); box(g, x + (W - x - r) * (k + 0.05), y + p(3), p(9), p(4), LIT); }
  const X = W - r + p(5); rail(g, X, H * 0.53, p(12), H * 0.47, u, [[0.16, 0.34], [0.66, 0.88]]); box(g, W - p(4), 0, 1, H, THIN); box(g, W - 1, 0, 1, H, EDGE);
}
/** r çerçevesi (sağ ekranın halka ve sütun kutuları): kalın lacivert kenar, dört köşede iki beyaz nokta, altta ince parlak dil. */
export function frameR(g, W, H, u, { hot = false } = {}) {
  const p = (n) => px(u, n), t = p(17), s = p(13); for (const [x, y, w, h] of [[0, 0, W, t], [0, H - t, W, t], [0, t, s, H - t * 2], [W - s, t, s, H - t * 2]]) { box(g, x, y, w, h, "#0a1826"); } g.strokeStyle = hot ? LIT : EDGE; g.lineWidth = 1; g.strokeRect(0.5, 0.5, W - 1, H - 1); g.strokeStyle = THIN; g.strokeRect(p(4) + 0.5, p(4) + 0.5, W - p(8) - 1, H - p(8) - 1); g.strokeStyle = PALE; g.strokeRect(s - 0.5, t - 0.5, W - s * 2 + 1, H - t * 2 + 1);
  for (const X of [p(7), W - p(7)]) for (const Y of [p(9), H - p(9)]) dot(g, X, Y, 2 * u, "rgba(230,242,248,.95)"); box(g, W * 0.3, H - p(9), W * 0.4, p(2), "rgba(120,170,200,.55)");
}
/** Sağdaki dar ray: üstte küçük halkalar. */
function rings(g, x, y, w, h, u, n = 6) { const p = (q) => px(u, q); box(g, x, y, w, h, "rgba(8,20,34,.97)"); box(g, x, y, 1, h, EDGE); box(g, x + w - 1, y, 1, h, "rgba(178,204,217,.6)"); box(g, x + p(4), y, 1, h, THIN); for (let i = 0; i < n && p(16) + i * p(17) < h * 0.5; i++) arc(g, x + w / 2 + p(1), y + p(16) + i * p(17), 3.6 * u, 0, TAU, "rgba(108,138,156,.85)", Math.max(1, u * 0.9)); }
/** d çerçevesi: buzlu cam gibi açık mavi cetvel başlık (24 saat; işaretler olayların saati), ikinci ince şerit, basamaklı beyaz çizgi, sağda ray, altta beyaz, gri ve beyaz parçalı kalın çubuk. ev: [0-1…]. */
export function frameD(g, W, H, u, { title = "", note = "", cap = "", v = 0.6, hot = false, ev = [], now = 0 } = {}) {
  const p = (n) => px(u, n), t = p(47), r = p(19), f = p(60), c = hot ? LIT : PALE, y1 = H - f; g.fillStyle = grad(g, 0, 0, 0, t, [0, "rgba(34,66,92,.94)"], [0.16, "rgba(62,102,132,.94)"], [0.6, "rgba(52,92,124,.95)"], [0.66, "rgba(74,112,142,.95)"], [1, "rgba(42,82,116,.95)"]); g.fillRect(0, 0, W, t); box(g, 0, 0, W, 1, EDGE); box(g, 0, p(30), W, 1, "rgba(196,218,230,.5)"); box(g, W * 0.055, 0, W * 0.8, p(30), "rgba(20,52,82,.22)");
  const n = 48, ww = W - r; for (let i = 0; i < n; i++) { const x = (ww * (i + 0.5)) / n, k = Math.abs(Math.sin(i * 7.31) * 9973) % 1; if (i % 3 === 0) box(g, x, p(14), ww * (0.012 + 0.02 * k), p(9), "rgba(4,12,22,.72)"); else if (i % 2) box(g, x, p(15), p(1.6), p(7), "rgba(236,246,250,.9)"); else box(g, x, p(17), p(3), p(2), "rgba(226,240,246,.8)"); }
  for (const e of ev) box(g, ww * clamp(e, 0, 1), p(13), p(3), p(11), LIT); box(g, ww * clamp(now, 0, 1) - p(4), p(12), p(9), p(12), "#8fe8f2"); box(g, p(12), p(14), p(9), p(9), LIT); g.strokeStyle = "rgba(206,226,236,.6)"; g.lineWidth = 1; g.strokeRect(W - p(150) + 0.5, p(14) + 0.5, p(120), p(8)); for (let i = 0; i < 4; i++) dot(g, W - p(38) + i * p(9), p(6), 1.8 * u, "rgba(150,180,198,.8)");
  txt(g, title, p(12), p(41.5), 9.6 * u, hot ? "#fff" : "rgba(230,242,248,.9)", { w: 600, max: W * 0.3 }); txt(g, note, W - r - p(26), p(41.5), 8.4 * u, "rgba(214,232,242,.62)", { a: "right", max: W * 0.34 }); g.fillStyle = LIT; g.beginPath(); g.moveTo(W - p(17), p(35)); g.lineTo(W - p(9), p(35)); g.lineTo(W - p(13), p(41)); g.fill();
  box(g, 0, t - p(4), W, p(4), "#0f355c"); const L = (a, b, w, col) => box(g, W * a, t - p(4), W * (b - a), p(w), col); L(0, 0.255, 2, c); box(g, W * 0.255, t - p(4), 1, p(4), c); L(0.655, 1, 2, c); L(0.31, 0.375, 3, "#4fd2dc"); L(0.42, 0.45, 3, "#4fd2dc"); L(0.46, 0.55, 3, "rgba(150,206,226,.6)"); L(0.555, 0.58, 3, "#4fd2dc");
  box(g, 0, t, p(3), y1 - t, "rgba(3,10,18,.9)"); box(g, p(2), t, 1, y1 - t, c); const X = W - r; g.fillStyle = grad(g, X, 0, W, 0, [0, "#54789a"], [0.4, "#34597e"], [1, "#1c3c5e"]); g.fillRect(X, t, r, y1 - t); box(g, X, t, p(2), y1 - t, c); white(g, X + p(7), t + (y1 - t) * (0.32 + 0.2 * clamp(v, 0, 1)), p(8), (y1 - t) * 0.17); for (let i = 0; i < 5; i++) box(g, X + p(8), t + (y1 - t) * (0.3 - i * 0.012), p(6), p(2), "rgba(214,232,242,.6)");
  // altlık
  box(g, 0, y1, W, f, "#070c12"); g.fillStyle = grad(g, 0, y1 + p(26), 0, H, [0, "#1b2126"], [0.4, "#30363b"], [0.5, "#14181c"], [1, "#2a3035"]); g.fillRect(0, y1 + p(26), W * 0.875, f - p(26)); g.fillStyle = grad(g, 0, y1, 0, H, [0, "#0a1826"], [1, "#0e2438"]); g.fillRect(W * 0.875, y1, W * 0.125, f); box(g, 0, y1, W * 0.255, p(2), c); box(g, W * 0.255, y1, W * 0.4, 1, EDGE); box(g, W * 0.655, y1, W * 0.345, p(2), c);
  txt(g, note, p(30), y1 + p(10), 7 * u, "rgba(196,214,224,.7)", { max: W * 0.24, w: 600 }); const by = y1 + p(13), bh = p(10), q = clamp(v, 0, 1), a = W * (0.3 + 0.24 * q), b = W * 0.655, d = W * 0.8; white(g, 0, by, a, bh); g.fillStyle = grad(g, a, 0, b, 0, [0, "#3e6480"], [0.7, "#86a9bf"], [1, "#4f7894"]); g.fillRect(a, by, b - a, bh); white(g, b, by, d - b, bh); tagBar(g, d + p(2), by, W * 0.115, bh, u, cap); box(g, W * 0.93, by + p(2), W * 0.05, bh - p(4), "rgba(130,156,172,.35)");
  box(g, 0, y1 + p(37), W * 0.875, 1, "rgba(150,166,176,.55)"); box(g, W * 0.455, y1 + p(28), p(4), p(8), "rgba(206,218,226,.85)"); box(g, W * 0.835, y1 + p(27), W * 0.07, p(12), "#46657d"); txt(g, title, W * 0.9, y1 + p(36), 8.4 * u, "rgba(232,242,248,.95)", { a: "right", w: 600, max: W * 0.062 }); box(g, 0, H - 1, W, 1, "rgba(150,176,190,.5)"); box(g, W - 1, 0, 1, H, EDGE);
}
/** w çerçevesi: solda uzun beyaz parçalı ray, üstte siyah sekme, altta iki uzun boş kutu ve üç siyah kare. */
export function frameW(g, W, H, u, { a = 0.4, b = 0.5, hot = false, title = "", cap = "", note = "" } = {}) {
  const p = (n) => px(u, n), t = p(12), l = p(15), r = p(19), f = p(36), c = hot ? LIT : EDGE, y1 = H - f; g.fillStyle = grad(g, 0, 0, 0, t, [0, "#12263a"], [1, "#0a1828"]); g.fillRect(0, 0, W, t); box(g, 0, 0, W, 1, c); box(g, 0, t - 1, W, 1, THIN); box(g, W * 0.155, 0, W * 0.23, t, "#02050a"); txt(g, title, W * 0.27, t - p(2.6), 8.4 * u, "rgba(214,230,240,.9)", { a: "center", w: 600, max: W * 0.2 }); if (note) txt(g, note, W - r - p(6), t - p(3), 7.6 * u, "rgba(130,158,176,.75)", { a: "right", max: W * 0.3 });
  rings(g, W - r, t, r, y1 - t, u, 6); rail(g, 0, 0, p(12), H - p(10), u, [[0.08 + 0.05 * clamp(a, 0, 1), 0.46 + 0.05 * clamp(a, 0, 1)], [0.66 + 0.1 * clamp(b, 0, 1), 0.84 + 0.1 * clamp(b, 0, 1)]], { knobs: false }); box(g, p(12), t, p(3), y1 - t, "#081422");
  g.fillStyle = grad(g, 0, y1, 0, H, [0, "#1a3a56"], [0.25, "#0d2136"], [0.36, "#16314a"], [1, "#0f273d"]); g.fillRect(p(13), y1, W - p(13), f); box(g, p(13), y1, W - p(13), 1, "rgba(178,204,217,.65)"); box(g, p(13), y1 + p(12), W - p(13), 1, "rgba(120,150,168,.45)"); box(g, 0, H - 1, W, 1, c); g.strokeStyle = "rgba(150,184,204,.75)"; g.lineWidth = 1; for (const [x, q] of [[0.44, 0], [0.575, 1]]) { g.strokeRect(Math.round(W * x) + 0.5, y1 + p(17) + 0.5, Math.round(W * 0.122), p(9)); box(g, q ? W * (x + 0.122) - p(6) : W * x + p(3), y1 + p(19.5), p(4), p(4), LIT); } txt(g, cap, p(26), y1 + p(26), 8.6 * u, "rgba(190,214,228,.85)", { w: 600, max: W * 0.36 });
  for (let i = 0; i < 3; i++) { const x = W * (0.755 + i * 0.075); box(g, x, y1 + p(16), p(20), p(12), "#02060b"); box(g, x - p(7), y1 + p(15), p(4), p(3), "rgba(226,240,246,.9)"); }
}
/** m çerçevesi (dikte): solda beyaz parçalı ray, üstte ve altta koyu lacivert kuşak, sağda halkalı ray. */
export function frameM(g, W, H, u, { a = 0.3, b = 0.6, hot = false, title = "", note = "" } = {}) {
  const p = (n) => px(u, n), t = p(30), l = p(16), r = p(19), f = p(32), y1 = H - f, c = hot ? LIT : EDGE; g.fillStyle = grad(g, 0, 0, 0, t, [0, "#0a1a2a"], [0.36, "#0d2134"], [0.4, "#081522"], [1, "#0b1c2d"]); g.fillRect(0, 0, W, t); g.fillStyle = grad(g, 0, y1, 0, H, [0, "#12314d"], [0.42, "#0e2740"], [0.46, "#0a1c30"], [1, "#0f2a44"]); g.fillRect(0, y1, W, f);
  for (const [y, k] of [[0, c], [p(10), THIN], [p(12), "rgba(120,150,168,.3)"], [t - 1, "rgba(150,180,198,.6)"], [y1, "rgba(178,204,217,.6)"], [y1 + p(13), "rgba(120,150,168,.45)"], [H - 1, c]]) box(g, l, y, W - l, 1, k); { const q = g.createRadialGradient(W * 0.6, y1 + p(20), 0, W * 0.6, y1 + p(20), W * 0.1); q.addColorStop(0, "rgba(1,5,12,.85)"); q.addColorStop(1, "rgba(1,5,12,0)"); g.save(); g.scale(1, 1); g.fillStyle = q; g.fillRect(W * 0.5, y1 + p(15), W * 0.2, p(11)); g.restore(); }
  for (const Y of [p(4), p(16), H - p(26), H - p(10)]) { g.fillStyle = "rgba(170,198,212,.8)"; g.beginPath(); g.moveTo(l + p(3), Y); g.lineTo(l + p(8), Y); g.lineTo(l + p(3), Y + p(5)); g.fill(); } if (title) txt(g, title, l + p(16), t - p(5), 9.4 * u, "rgba(176,204,218,.85)", { w: 500, max: W * 0.3 }); if (note) txt(g, note, W - r - p(8), t - p(5), 8.4 * u, "rgba(130,158,174,.7)", { a: "right", max: W * 0.3 });
  rings(g, W - r, 0, r, H, u, 7); rail(g, 0, 0, p(14), H, u, [[0.12 + 0.06 * clamp(a, 0, 1), 0.26 + 0.06 * clamp(a, 0, 1)], [0.64 + 0.08 * clamp(b, 0, 1), 0.8 + 0.08 * clamp(b, 0, 1)]]);
}
/** h çerçevesi: siyah şeritte kalın beyaz çubuk, çift çizgi; altta parlak dil ve üç siyah etiket. */
export function frameH(g, W, H, u, { title = "", note = "", cap = "", v = 0.5, hot = false } = {}) {
  const p = (n) => px(u, n), t = p(32), f = p(50), y1 = H - f, c = hot ? LIT : EDGE; box(g, 0, 0, W, H, "rgba(7,24,44,.98)"); box(g, 0, 0, W, p(18), "#04090f"); white(g, p(6), p(5), W - p(12), p(9)); g.fillStyle = grad(g, 0, p(18), 0, t, [0, "#0c2238"], [1, "#103050"]); g.fillRect(0, p(18), W, t - p(18)); box(g, 0, p(20), W, 1, "rgba(150,180,198,.65)"); box(g, p(4), p(26), W - p(8), 1, "rgba(120,150,168,.5)"); g.fillStyle = grad(g, 0, y1, 0, H, [0, "#0e2d4c"], [0.42, "#0b2340"], [0.46, "#071830"], [1, "#0d2a47"]); g.fillRect(0, y1, W, f);
  for (const X of [p(10), W - p(24)]) for (let i = 0; i < 3; i++) dot(g, X + i * p(6), y1 + p(8), 1.6 * u, "rgba(206,226,238,.85)"); g.strokeStyle = "rgba(170,198,214,.8)"; g.lineWidth = 1; g.strokeRect(Math.round(W * 0.42) + 0.5, y1 + p(4) + 0.5, Math.round(W * 0.38), p(6)); box(g, W * 0.42 + 1, y1 + p(5), W * 0.38 * clamp(v, 0.04, 1), p(5), "rgba(150,190,214,.75)"); for (const [y, k] of [[y1, THIN], [y1 + p(16), "rgba(150,180,198,.6)"], [y1 + p(20), THIN], [H - 1, c], [0, c]]) box(g, 0, y, W, 1, k); box(g, 0, 0, 1, H, c); box(g, W - 1, 0, 1, H, c);
  [[0.24, 0.24, title], [0.5, 0.24, note], [0.76, 0.21, cap]].forEach(([x, w, s]) => { box(g, W * x, y1 + p(26), W * w, p(14), "#030a13"); txt(g, s, W * (x + w / 2), y1 + p(36.6), 9 * u, "rgba(232,243,249,.95)", { a: "center", w: 600, max: W * w - p(6) }); });
}
/** Kapalı pencere: başlık ile altlık bitişik durur (filmde açılırken birbirinden ayrılır). → yükseklik */
export function shut(g, x, y, w, u, o = {}) { const h = head(g, x, y, w, u, o); return h + px(u, 5) + foot(g, x, y + h + px(u, 5), w, u, { ...o, low: true }); }

// ------------------------------------------------------------- süsler
/** Karalama: dört beş satır minik gerçek değer; ad, noktalar, değer, sonunda değer kadar uzakta bir ışık. R: [[ad, değer, 0-1]…]. */
export function scrib(g, x, y, w, u, R, a = 1) {
  const lh = 6.6 * u, fs = Math.max(4, 5.6 * u); R.forEach(([k, v, f], i) => {
    const Y = y + i * lh; txt(g, k, x + w * 0.24, Y, fs, `rgba(214,230,238,${0.86 * a})`, { w: 700, a: "right", max: w * 0.24 }); for (let j = 0; j < 4; j++) box(g, x + w * (0.27 + j * 0.035), Y - fs * 0.3, Math.max(1, u), Math.max(1, u), `rgba(200,220,230,${0.8 * a})`);
    txt(g, v, x + w * 0.43, Y, fs, `rgba(176,200,212,${0.7 * a})`, { max: w * 0.2 }); box(g, x + w * 0.62, Y - fs * 0.32, w * 0.38 * clamp(f, 0.04, 1), 1, `rgba(150,180,196,${0.28 * a})`); dot(g, x + w * (0.62 + 0.38 * clamp(f, 0.04, 1)), Y - fs * 0.3, 1.2 * u, `rgba(246,252,255,${0.95 * a})`);
  }); if (R.length) dot(g, x, y - fs * 0.3, 1.1 * u, `rgba(246,252,255,${0.9 * a})`);
}
/** Zaman kodları: eşit aralıkla minik saatler. L: Date ya da ms. */
export function codes(g, x, y, gap, u, L, { a = 0.72, fs = 6.4 } = {}) { L.forEach((q, i) => { const d = q instanceof Date ? q : new Date(q); txt(g, `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}:${two(Math.floor(d.getMilliseconds() / 10))}`, x + i * gap, y, Math.max(4.4, fs * u), `rgba(190,210,220,${a})`, { a: "center", w: 600 }); }); }
/** Siyah bölmeli çubuk: n bölme, f kadarı hafif aydınlık. */
export function segs(g, x, y, w, h, n, f = 0) { box(g, x, y, w, h, "rgba(3,14,26,.9)"); if (f > 0) box(g, x + 1, y + 1, (w - 2) * clamp(f, 0, 1), h - 2, "rgba(60,120,160,.34)"); for (let i = 1; i < n; i++) box(g, x + (w * i) / n, y + 1, 1, h - 2, "rgba(70,124,158,.6)"); }
/** Kareli soluk alan. */
export function mesh(g, x, y, w, h, s, c) { g.fillStyle = c; for (let i = 0; i <= w; i += s) g.fillRect(Math.round(x + i), y, 1, h); for (let j = 0; j <= h; j += s) g.fillRect(x, Math.round(y + j), w, 1); }
/** Perspektif taban: ufuktan öne açılan çizgiler. */
export function floor(g, x, y, w, h, c, n = 16) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.strokeStyle = c; g.lineWidth = 1; g.beginPath(); for (let i = -n; i <= n * 2; i++) { g.moveTo(x + (w * i) / n, y); g.lineTo(x + w / 2 + ((w * i) / n - w / 2) * 2.1, y + h); } for (let j = 0; j < 8; j++) { const Y = y + h * (j / 8) ** 1.5; g.moveTo(x, Y); g.lineTo(x + w, Y); } g.stroke(); g.restore(); }
/** Seyrek beyaz işaretler: 46×92 aralıkla nokta ve kısa çizgi. */
export function marks(g, x, y, w, h, u, a = 0.7) { for (let j = 0, Y = y; Y < y + h; Y += 92 * u, j++) for (let i = 0, X = x; X < x + w; X += 52 * u, i++) (i + j) % 2 ? box(g, X, Y - 2 * u, Math.max(1, u), 4.5 * u, `rgba(206,224,232,${a})`) : box(g, X - 1.4 * u, Y - 1 * u, 3 * u, 2.6 * u, `rgba(206,224,232,${a * 0.8})`); }
/** Gözle izlenen zaman kutusu: ince çerçeve, oynatma çizgisi, altında saatler. */
export function track(g, x, y, w, h, u, { at = 0.3, name = "", right = "", tail = 5, L = null, a = 1, fs = 9.4 } = {}) {
  box(g, x, y, w, h, `rgba(120,140,156,${0.13 * a})`); g.strokeStyle = `rgba(150,176,190,${0.55 * a})`; g.lineWidth = 1; g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1); if (name) txt(g, name, x + 5 * u, y + h * 0.5 + 3.4 * u, fs * u, `rgba(214,228,236,${0.85 * a})`); if (right) txt(g, right, x + w - 5 * u, y + h * 0.5 + 3.4 * u, fs * u, `rgba(214,228,236,${0.85 * a})`, { a: "right" });
  const X = Math.round(x + w * clamp(at, 0.01, 0.99)); box(g, X - u, y + 2 * u, Math.max(2, 2 * u), h * tail, `rgba(196,212,222,${0.8 * a})`); box(g, X - 4 * u, y + h * 0.42, 8 * u, 2 * u, `rgba(216,230,238,${0.8 * a})`); if (L) codes(g, x + w * 0.1, y + h * tail + 6 * u, (w * 0.8) / Math.max(1, L.length - 1), u, L, { a: 0.85 * a, fs });
}
