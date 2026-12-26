// Jarvis OS çizim parçaları: film monitörlerindeki ortak öğeler (palet, yazı tipi, bölmeli çubuk, cetvel, bilgi bandı, göz işareti).
// Projelerin teknik çizimi os-render.js'te, sahneler os-stage.js ve os-bench.js'tedir.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const COND = '"Bahnschrift SemiCondensed","Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow","Liberation Sans Narrow",sans-serif';
export const MONO = "ui-monospace,'Cascadia Mono',Consolas,'DejaVu Sans Mono',monospace";

/** Filmden ölçülen palet (tuval çizimleri için "r,g,b"). */
export const INK = { line: "188,205,206", teal: "117,164,173", bright: "225,237,245", petrol: "41,100,118", blue: "18,45,64", block: "49,112,129", band: "62,82,83", gold: "240,190,96", red: "214,66,52", ok: "134,214,176" };

/** Küçük, tohumlu rastgele sayı üreteci (aynı tohum: aynı çizim). */
export function rng(seed = 7) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** ⊙ işareti. */
export function eyeMark(g, x, y, r, dpr, a = 0.95) {
  g.strokeStyle = `rgba(235,245,248,${a})`; g.lineWidth = r * 0.55;
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
  g.fillStyle = `rgba(235,245,248,${a})`; g.beginPath(); g.arc(x, y, Math.max(dpr * 0.7, r * 0.22), 0, TAU); g.fill();
}

/** Dikey cetvel: beyaz çizgi, çentikler, sayılar (hi → lo). */
export function ruler(g, x, y0, y1, dpr, { hi = 275, lo = 0, step = 5, side = -1, mark = null, unit = "" } = {}) {
  const n = Math.round((hi - lo) / step), Y = (v) => y0 + ((hi - v) / (hi - lo)) * (y1 - y0);
  g.strokeStyle = "rgba(200,208,216,.75)"; g.lineWidth = 1.4 * dpr;
  g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
  g.lineWidth = dpr; g.strokeStyle = "rgba(160,170,180,.55)"; g.fillStyle = "rgba(190,202,210,.8)";
  g.font = `${Math.round(8.5 * dpr)}px ${COND}`; g.textBaseline = "middle"; g.textAlign = side < 0 ? "right" : "left";
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const v = hi - i * step, big = v % (step * 5) === 0, y = Y(v), l = (big ? 9 : 4) * dpr;
    g.moveTo(x, y); g.lineTo(x + side * l, y);
    if (big && i % 10 === 0) g.fillText(String(v), x + side * 13 * dpr, y);
  }
  g.stroke();
  if (Number.isFinite(mark)) {
    const y = Y(clamp(mark, lo, hi));
    g.fillStyle = "#fff"; g.beginPath(); g.moveTo(x + 2 * dpr, y); g.lineTo(x + 9 * dpr, y - 4 * dpr); g.lineTo(x + 9 * dpr, y + 4 * dpr); g.closePath(); g.fill();
    g.textAlign = "left"; g.font = `700 ${Math.round(9.5 * dpr)}px ${COND}`; if (unit !== null) g.fillText(Math.round(mark) + unit, x + 12 * dpr, y);
  }
  g.textBaseline = "alphabetic"; g.textAlign = "left";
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
