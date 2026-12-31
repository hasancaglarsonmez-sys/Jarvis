// Jarvis OS çizim parçaları: film monitörlerindeki ortak öğeler (palet, yazı tipi, bölmeli çubuk, cetvel, bilgi bandı, göz işareti).
// Projelerin teknik çizimi os-render.js'te, sahneler os-stage.js ve os-bench.js'tedir.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const COND = '"Saira Semi Condensed","Bahnschrift SemiCondensed","Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow","Liberation Sans Narrow",sans-serif';
export const MONO = "ui-monospace,'Cascadia Mono',Consolas,'DejaVu Sans Mono',monospace";

// tuval yazıları yazı tipi yüklenmeden çizilirse yedek harflerle kalır: dört kalınlık baştan istenir (İşğ: Türkçe harflerin dosyası)
if (typeof document !== "undefined" && document.fonts?.load) for (const w of [300, 500, 600, 700]) document.fonts.load(`${w} 12px "Saira Semi Condensed"`, "Aİşğ0").catch(() => {});

/** Filmden ölçülen palet (tuval çizimleri için "r,g,b"). cyan: teknik çizginin rengi, steel: cetvel. */
export const INK = { line: "188,205,206", teal: "117,164,173", cyan: "58,166,184", glow: "120,214,228", steel: "135,142,153", bright: "225,237,245", petrol: "41,100,118", blue: "18,45,64", block: "49,112,129", band: "62,82,83", gold: "240,190,96", red: "214,66,52", ok: "134,214,176",
  strip: "61,87,90", steel2: "20,72,94", edge: "25,87,108", night: "6,19,28", slab: "28,60,76", bar: "175,205,211", tag: "32,74,83" };   // ana kare: gri ayar şeridi, çelik mavi blok, petrol kenar, zemin, pencere içi mavi bant, açık çubuk, çubuğun etiketi

/** Küçük, tohumlu rastgele sayı üreteci (aynı tohum: aynı çizim). */
export function rng(seed = 7) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Beyaz işaret noktası (filmde her pencerenin köşesinde): dolu daire, çevresinde yumuşak ışık. */
export function eyeMark(g, x, y, r, dpr, a = 0.95) {
  const q = g.createRadialGradient(x, y, r * 0.5, x, y, r * 2.6); q.addColorStop(0, `rgba(170,228,248,${a * 0.45})`); q.addColorStop(1, "rgba(170,228,248,0)"); g.fillStyle = q; g.beginPath(); g.arc(x, y, r * 2.6, 0, TAU); g.fill();
  g.fillStyle = `rgba(248,253,255,${a})`; g.beginPath(); g.arc(x, y, r * 1.1, 0, TAU); g.fill();
}

/**
 * Kalın dikey cetvel: açık gri çubuk, yanında çentikler ve soluk sayılar, gösterilen değerde saydam yeşil daire.
 * px: bir birimin piksel boyu, zero: sıfırın y'si; [y0, y1] boyunca sürer. mark: birim cinsinden değer (yoksa null).
 * flip: çentikler ve sayılar çubuğun sağında (cetvel sol kenardaysa) · k: ölçek (telefonda küçük).
 */
export function ruler(g, x, y0, y1, dpr, { px, zero, mark = null, unit = "", a = 1, flip = false, k = 1 } = {}) {
  const d = dpr * k, sd = flip ? 1 : -1, ed = flip ? x + 4 * d : x, bar = (len, y, h) => g.fillRect(flip ? ed : ed - len, y - h / 2, len, h), st = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((v) => v * px >= 17 * d) || 1000, lo = Math.ceil((zero - y1) / px / st), hi = Math.floor((zero - y0) / px / st);
  g.save(); g.globalAlpha = a; g.fillStyle = `rgba(${INK.steel},.95)`; g.fillRect(x, y0, 4 * d, y1 - y0); g.fillStyle = "rgba(220,228,234,.5)"; g.fillRect(x + 3 * d, y0, d, y1 - y0);
  g.font = `500 ${Math.round(10.5 * d)}px ${COND}`; g.textBaseline = "middle"; g.textAlign = flip ? "left" : "right"; g.fillStyle = `rgba(${INK.steel},.9)`;
  const md = Number.isFinite(mark) ? mark : null; for (let i = lo; i <= hi && i - lo < 400; i++) { const y = zero - i * st * px, big = i % 5 === 0; bar((big ? 16 : 8) * d, y, 1.2 * d); if (big && i >= 0 && (md === null || Math.abs(y - (zero - md * px)) > 15 * d)) { g.globalAlpha = a * 0.62; g.fillText(String(Math.round(i * st * 10) / 10), ed + sd * 22 * d, y + 0.5 * d); g.globalAlpha = a; } }
  if (md !== null) { const y = clamp(zero - md * px, y0 + 14 * d, y1 - 14 * d), X = ed + sd * 30 * d; g.fillStyle = "rgba(96,170,120,.34)"; g.beginPath(); g.arc(X, y, 15 * d, 0, TAU); g.fill(); g.fillStyle = "rgba(206,240,214,.98)"; g.font = `600 ${Math.round(11.5 * d)}px ${COND}`; g.textAlign = "center"; g.fillText(String(Math.round(md)), X, y + 0.5 * d); if (unit) { g.font = `500 ${Math.round(8 * d)}px ${COND}`; g.fillStyle = "rgba(160,206,172,.9)"; g.fillText(unit, X, y + 21 * d); } g.fillStyle = "#fff"; bar(12 * d, y, 2 * d); }
  g.restore();
}

/** Beyaz ilerleme çubuğu: beyaz zemin, solda petrol renkli dolu kısım (filmdeki adres kutusunun altı). */
export function whiteBar(g, x, y, w, h, f, { teal = "44,118,130", a = 1 } = {}) {
  g.fillStyle = `rgba(230,239,241,${0.95 * a})`; g.fillRect(x, y, w, h); if (f > 0) { const p = Math.max(1, Math.round(h * 0.16)); g.fillStyle = `rgba(${teal},${a})`; g.fillRect(x + p, y + p, Math.max(0, (w - 2 * p) * clamp(f, 0, 1)), h - 2 * p); }
}

/**
 * Büyük etiket: üstte gri şerit (küçük yazı), altında gümüş beyazı levhada koyu büyük harfler. Döner: [x, y, w, h].
 * fit: en geniş hali; yazı sığmazsa küçülür.
 */
export function plate(g, x, y, dpr, { text, head = "", tail = "", h = 34 * dpr, strip = 12 * dpr, min = 0, fit = 1e9, bad = false, a = 1, chars = Infinity } = {}) {
  let fs = h * 0.82; g.save(); g.globalAlpha = a; g.textBaseline = "middle"; g.font = `500 ${Math.round(fs)}px ${COND}`; let tw = g.measureText(text).width; const pad = 9 * dpr; if (tw + 2 * pad > fit) { fs *= Math.max(0.3, (fit - 2 * pad) / tw); g.font = `500 ${Math.round(fs)}px ${COND}`; tw = g.measureText(text).width; }
  g.font = `600 ${Math.round(strip * 0.76)}px ${COND}`; const hw = head || tail ? g.measureText(head).width + g.measureText(tail).width + 26 * dpr : 0, w = Math.min(fit, Math.max(min, tw + 2 * pad, hw));
  let q = g.createLinearGradient(x, 0, x + w, 0); if (bad) { q.addColorStop(0, "#7d3a33"); q.addColorStop(1, "#c98a80"); } else { q.addColorStop(0, "#5c7177"); q.addColorStop(1, "#a9b8bc"); } g.fillStyle = q; g.fillRect(x, y, w, strip); g.fillStyle = "#f3f8f9"; g.textAlign = "left"; g.fillText(head, x + 6 * dpr, y + strip / 2 + dpr * 0.5, w * 0.6); g.textAlign = "right"; g.fillStyle = "#101a20"; g.fillText(tail, x + w - 6 * dpr, y + strip / 2 + dpr * 0.5, w * 0.46);
  const Y = y + strip + dpr; q = g.createLinearGradient(x, Y, x + w, Y + h * 0.4); if (bad) { q.addColorStop(0, "#e2a79e"); q.addColorStop(0.6, "#f6dfdb"); q.addColorStop(1, "#e9c3bd"); } else { q.addColorStop(0, "#b4c1c5"); q.addColorStop(0.55, "#f2f6f7"); q.addColorStop(1, "#d3dde0"); } g.fillStyle = q; g.fillRect(x, Y, w, h); g.fillStyle = "rgba(20,30,36,.5)"; g.fillRect(x, y + strip, w, dpr);
  g.textAlign = "left"; g.fillStyle = "#121d24"; g.font = `500 ${Math.round(fs)}px ${COND}`; g.fillText(text.slice(0, chars), x + pad, Y + h / 2 + dpr); g.restore(); return [x, y, w, strip + dpr + h];
}

/** Pencere altındaki kablo fişi: ince beyaz çizgi, altında yelpaze. Kablonun çıktığı nokta döner. */
export function plug(g, x, y, s, dpr, a = 1) {
  g.fillStyle = `rgba(222,234,238,${0.9 * a})`; g.fillRect(x - s, y, s * 2, 1.4 * dpr); const y0 = y + 4 * dpr, h = s * 0.62; g.fillStyle = `rgba(70,104,116,${0.6 * a})`; g.beginPath(); g.moveTo(x - s * 0.95, y0); g.lineTo(x + s * 0.95, y0); g.lineTo(x + s * 0.3, y0 + h); g.lineTo(x - s * 0.3, y0 + h); g.closePath(); g.fill();
  g.strokeStyle = `rgba(200,220,226,${0.7 * a})`; g.lineWidth = dpr * 0.8; g.beginPath(); for (let i = -3; i <= 3; i++) { g.moveTo(x + (i * s * 0.95) / 3, y0); g.quadraticCurveTo(x + (i * s * 0.5) / 3, y0 + h * 0.7, x, y0 + h * 1.25); } g.stroke(); return [x, y0 + h * 1.25];
}

/** Alt çubuk: küçük koyu etiket kutusu + beyaz bölüm (filmdeki pencere altları). f: 0-1 ya da null (belirsiz, kayan). */
export function segBar(g, x, y, w, h, f, time, { label = "", dpr = 1, color = "236,244,247", back = "24,58,78" } = {}) {
  const lw = label ? Math.min(w * 0.36, 74 * dpr) : 0;
  if (lw) {
    g.fillStyle = "rgba(9,22,30,.95)"; g.fillRect(x, y, lw, h); g.strokeStyle = `rgba(${INK.teal},.35)`; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, lw, h - 1);
    g.fillStyle = "rgba(190,210,216,.8)"; g.font = `600 ${Math.round(Math.min(8 * dpr, h * 0.95))}px ${COND}`; g.textBaseline = "middle"; g.textAlign = "left";
    g.fillText(label, x + 4 * dpr, y + h / 2 + 0.5 * dpr); g.textBaseline = "alphabetic";
  }
  const bx = x + lw + (lw ? 3 * dpr : 0), bw = Math.max(0, w - lw - (lw ? 3 * dpr : 0));
  g.fillStyle = `rgba(${back},.95)`; g.fillRect(bx, y, bw, h);
  g.fillStyle = `rgba(${color},.95)`;
  if (f === null) { const u = (Math.sin(time * 0.7) * 0.5 + 0.5) * 0.62; g.fillRect(bx + bw * u, y, bw * 0.38, h); }
  else g.fillRect(bx, y, bw * clamp(f, 0, 1), h);
}

/**
 * Filmin ana karesindeki ayar şeridi: düz gri zemin, sağa dayalı koyu adlar, beyaz değerler; null satır boşluktur ("Format: Output Sequence").
 * align: ad ile değerin birleştiği yer (0-1) · chars: harf harf yazılan karakter sayısı.
 */
export function settings(g, x, y, w, h, rows, dpr, { color = INK.strip, alpha = 0.94, align = 0.3, chars = Infinity, size = 0 } = {}) {
  g.fillStyle = `rgba(${color},${alpha})`; g.fillRect(x, y, w, h); g.fillStyle = "rgba(196,222,226,.22)"; g.fillRect(x, y, w, dpr);
  const n = rows.reduce((a, r) => a + (r ? 1 : 0.8), 0), fs = size || clamp(Math.round((h - 8 * dpr) / (n * 1.42)), 8 * dpr, 13 * dpr), lh = Math.min(fs * 1.42, (h - 6 * dpr) / n); g.textBaseline = "middle"; g.font = `600 ${fs}px ${COND}`;
  const mid = Math.max(x + w * align, x + 9 * dpr + Math.max(0, ...rows.filter(Boolean).map(([k]) => g.measureText(k + ":").width))); let ty = y + (h - n * lh) / 2 + lh / 2, left = chars;
  for (const r of rows) {
    if (!r) { ty += lh * 0.8; continue; } const [k, v] = [r[0] + ":", String(r[1] ?? "-")];
    if (left > 0) { g.textAlign = "right"; g.fillStyle = "rgba(226,238,238,.94)"; g.fillText(k, mid - 3 * dpr, ty); g.textAlign = "left"; g.fillStyle = "#fff"; g.fillText(cutTo(g, v, x + w - mid - 10 * dpr).slice(0, Math.max(0, left)), mid + 3 * dpr, ty); left -= v.length + 4; } ty += lh;
  }
  g.textAlign = "left"; g.textBaseline = "alphabetic";
}
/** Yazıyı verilen genişliğe sığdırır: sığmıyorsa sonunu "…" ile keser (yazı tipi önceden seçilmiş olmalı). */
export function cutTo(g, s, w) {
  if (g.measureText(s).width <= w) return s; let a = 0, b = s.length;
  while (a < b) { const m = (a + b + 1) >> 1; if (g.measureText(s.slice(0, m).trimEnd() + "…").width <= w) a = m; else b = m - 1; }
  return a ? s.slice(0, a).trimEnd() + "…" : "";
}

/** Gri-yeşil bilgi bandı: "Biçim: Çizgi" gibi satırlar. rows: [[ad, değer]…] */
export function infoBand(g, x, y, w, h, rows, dpr, { color = INK.band, alpha = 0.82, align = 0.46 } = {}) {
  g.fillStyle = `rgba(${color},${alpha})`; g.fillRect(x, y, w, h);
  const fs = clamp(Math.round(h / (rows.length * 1.45 + 0.8)), 7 * dpr, 11 * dpr); g.textBaseline = "middle"; g.font = `600 ${fs}px ${COND}`;
  const mid = Math.max(x + w * align, x + 9 * dpr + Math.max(0, ...rows.map(([k]) => g.measureText(k + ":").width))); align = (mid - x) / w;   // dar bantta ad soldan taşmasın
  rows.forEach(([k, v], i) => {
    const ty = y + h * ((i + 0.75) / (rows.length + 0.5));
    g.textAlign = "right"; g.fillStyle = "rgba(222,234,232,.92)"; g.fillText(k + ":", mid - 3 * dpr, ty);
    g.textAlign = "left"; g.fillStyle = "#fff"; g.fillText(String(v), mid + 3 * dpr, ty, w * (1 - align) - 10 * dpr);
  });
  g.textAlign = "left"; g.textBaseline = "alphabetic";
}
