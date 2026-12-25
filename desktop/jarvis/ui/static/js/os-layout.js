// Jarvis OS pencere yerleşimi: yapıştırma (snap) bölgeleri, döşeme ve masaüstü numaraları.
// DOM'suz saf fonksiyonlar (Node testleri de kullanır). Dikdörtgenler çalışma alanının yüzdesidir: [x, y, w, h].

export const MAX_RECT = [0.3, 0.5, 99.4, 99];
export const DESKS = 4;

export const SNAP = {
  left: [0.3, 0.5, 49.55, 99], right: [50.15, 0.5, 49.55, 99],
  tl: [0.3, 0.5, 49.55, 49.25], tr: [50.15, 0.5, 49.55, 49.25],
  bl: [0.3, 50.25, 49.55, 49.25], br: [50.15, 50.25, 49.55, 49.25],
  max: MAX_RECT,
};

/**
 * İmleç çalışma alanının kenarındaysa yapıştırma bölgesi döner (yoksa null).
 * x, y: alan içindeki piksel konumu (alanın dışı da olabilir); W, H: alan boyutu.
 * Kenar: yarım ekran, köşe: çeyrek, üst kenar: tam ekran.
 */
export function snapZone(x, y, W, H, edge = 14, corner = 90) {
  if (!(W > 0 && H > 0)) return null;
  const L = x <= edge, R = x >= W - edge, T = y <= edge, B = y >= H - edge;
  const nT = y <= corner, nB = y >= H - corner, nL = x <= corner, nR = x >= W - corner;
  if ((L && nT) || (T && nL)) return "tl";
  if ((R && nT) || (T && nR)) return "tr";
  if ((L && nB) || (B && nL)) return "bl";
  if ((R && nB) || (B && nR)) return "br";
  if (T) return "max";
  if (L) return "left";
  if (R) return "right";
  return null;
}

/** n pencereyi alana ızgara olarak döşer (son satır kalan genişliği paylaşır). */
export function tileRects(n, area = [0, 0, 100, 100], gap = 0.6) {
  if (!(n > 0)) return [];
  const [ax, ay, aw, ah] = area;
  const cols = n === 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const rh = (ah - gap * (rows - 1)) / rows;
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols), inRow = r === rows - 1 ? n - cols * (rows - 1) : cols;
    const c = i - r * cols, cw = (aw - gap * (inRow - 1)) / inRow;
    out.push([ax + c * (cw + gap), ay + r * (rh + gap), cw, rh].map((v) => Math.round(v * 100) / 100));
  }
  return out;
}

/** Yapışmış/büyütülmüş pencere sürüklenince eski boyutuna döner; imleç pencerede aynı oranda kalır. */
export function unsnapRect(cur, prev, pointerXPct) {
  const fx = cur[2] > 0 ? (pointerXPct - cur[0]) / cur[2] : 0.5;
  const x = Math.max(-prev[2] + 6, Math.min(99, pointerXPct - fx * prev[2]));
  return [Math.round(x * 10) / 10, cur[1], prev[2], prev[3]];
}

/** Masaüstü numarası 1..DESKS aralığında, dolanarak. */
export const wrapDesk = (n) => ((((Math.round(n) - 1) % DESKS) + DESKS) % DESKS) + 1;

/**
 * Dağınık (film) yerleşim: ızgara hücreleri büyütülüp kaydırılır, pencereler kenarlardan üst üste biner.
 * seed aynıysa sonuç aynı (düzen "zıplamaz").
 */
export function collageRects(n, area = [0, 0, 100, 100], seed = 7) {
  if (!(n > 0)) return [];
  const base = tileRects(n, area, 1.2);
  let s = (seed >>> 0) || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const [ax, ay, aw, ah] = area, lim = (v, a, b) => Math.max(a, Math.min(b, v));
  return base.map(([x, y, w, h]) => {
    const nw = Math.min(aw, w * (1.06 + rnd() * 0.16)), nh = Math.min(ah, h * (1.05 + rnd() * 0.14));
    const nx = lim(x - (nw - w) * rnd() + (rnd() - 0.5) * 1.6, ax, ax + aw - nw);
    const ny = lim(y - (nh - h) * rnd() + (rnd() - 0.5) * 2, ay, ay + ah - nh);
    return [nx, ny, nw, nh].map((v) => Math.round(v * 10) / 10);
  });
}
