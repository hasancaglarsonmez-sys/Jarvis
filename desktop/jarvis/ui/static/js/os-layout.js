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

/**
 * Jarvis OS açılış düzeni: pencere kimliği → [x, y, w, h] (yüzde) ve masaüstü. w, h: çalışma alanı (piksel).
 * 1 ANA (konuşma, proje sahnesi, kod, ses, bağlantı) · 2 PROJE ATÖLYESİ · 3 PROJELER · 4 VERİ.
 * Sohbet (vd 0) her masaüstünde aynı yerdedir ve üstüne hiçbir pencere gelmez.
 */
export function deskLayout(w = 1920, h = 986) {
  const r1 = (v) => Math.round(v * 10) / 10, px = (v) => (v / Math.max(320, h)) * 100, wide = w >= 1500, o = {};
  const put = (id, x, y, ww, hh, vd = 1) => { o[id] = { rect: [x, y, ww, hh].map(r1), vd }; };
  const top = 0.8, end = 99.4;
  if (wide) {
    const L = 26.6, sysH = Math.min(34, Math.max(21, px(232))), qY = top + sysH + 0.8, qH = Math.min(12, px(66)), cY = qY + qH + 0.8;
    put("sys", 0.4, top, L, sysH); put("quick", 0.4, qY, L, qH); put("comms", 0.4, cY, L, end - cY, 0);
    put("proje", 27.4, 0, 30.6, 79.6); put("proc", 27.8, 80.4, 29.8, end - 80.4);
    put("code", 58.2, top, 20.2, 43.4); put("term", 58.2, 45, 20.2, end - 45); put("globe", 78.8, top, 20.9, 57.4); put("net", 78.8, 59, 20.9, end - 59);
    put("dizin", 0.4, top, L, cY - 1.6, 2); put("atolye", 27.4, 0, 51, 99.6, 2); put("gorunus", 78.8, top, 20.9, 45, 2); put("parca", 78.8, 46.6, 20.9, end - 46.6, 2);
    put("graphs", 0.4, top, L, cY - 1.6, 3); put("galeri", 27.4, top, 72.3, end - top, 3);
    put("nodes", 0.4, top, L, cY - 1.6, 4); put("screen", 27.6, top, 44, 60, 4); put("activity", 72, top, 27.7, end - top, 4); put("game", 27.6, 61.6, 44, end - 61.6, 4);
  } else {
    const L = 35, sysH = Math.min(32, Math.max(21, px(206))), cY = top + sysH + 0.9;
    put("sys", 0.4, top, L, sysH); put("comms", 0.4, cY, L, end - cY, 0);
    put("proje", 35.6, 0, 31, 72); put("proc", 36, 72.8, 30.2, end - 72.8); put("globe", 66.8, top, 32.8, 48.6); put("term", 66.8, 50.2, 32.8, end - 50.2);
    put("quick", 0.4, top, L, 11, 2); put("dizin", 0.4, 12.6, L, cY - 13.4, 2); put("atolye", 35.6, 0, 42.4, 99.6, 2); put("gorunus", 78.2, top, 21.4, 42, 2); put("parca", 78.2, 43.6, 21.4, end - 43.6, 2);
    put("graphs", 0.4, top, L, sysH, 3); put("galeri", 35.8, top, 63.8, end - top, 3);
    put("nodes", 0.4, top, L, sysH, 4); put("net", 35.8, top, 31.6, 50, 4); put("code", 67.8, top, 31.8, 50, 4); put("screen", 35.8, 51.6, 31.6, end - 51.6, 4); put("activity", 67.8, 51.6, 31.8, end - 51.6, 4); put("game", 50, 30, 30, 40, 4);
  }
  return o;
}
export const DESK_NAMES = ["", "ANA", "PROJE ATÖLYESİ", "PROJELER", "VERİ"];
