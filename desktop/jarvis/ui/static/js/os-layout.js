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
 * Jarvis OS açılış düzeni: pencere kimliği → { rect: [x, y, w, h] (yüzde), vd: masaüstü, z: katman }. w, h: çalışma alanı (piksel).
 * Film ekranı gibi dağınık: farklı boydaki pencereler üst üste biner, hiçbir kenar hizalı değildir. Arkadaki pencerenin
 * örtülen payı içeriğe eklenir (Workshop.covers), bu yüzden yazı ve çizim hep görünen kısımda kalır.
 * 1 ANA (konuşma, proje sahnesi, kod, ses, bağlantı) · 2 PROJE ATÖLYESİ · 3 PROJELER · 4 VERİ.
 * Sohbet (vd 0) her masaüstünde aynı yerdedir ve üstüne hiçbir pencere gelmez.
 */
export function deskLayout(w = 1920, h = 1000) {
  const r1 = (v) => Math.round(v * 10) / 10, px = (v) => (v / Math.max(320, h)) * 100, wide = w >= 1500, o = {}; let z = 0;
  // yazılış sırası = katman sırası (sonra gelen önde)
  const put = (id, x, y, ww, hh, vd = 1) => { o[id] = { rect: [x, y, ww, hh].map(r1), vd, z: ++z }; };
  const end = 99.4, sysH = Math.min(31, Math.max(18, px(184))), mY = 0.9 + sysH - px(13), mH = px(126), cY = mY + mH - px(9);   // sol küme: sistem, çekirdekler, modlar, sohbet
  if (wide) {
    put("proje", 23.6, 0, 43.4, 88.4); put("net", 68.4, 51.2, 31.4, end - 51.2);
    put("sys", 0.5, 0.9, 15.4, sysH); put("quick", 24.3, end - px(98), 26.6, px(98)); put("code", 59.2, 1.3, 19.8, 45.4); put("core", 13.9, 3.4, 12.7, px(152));
    put("proc", 48.6, 78.4, 24.4, 20.4); put("term", 55.6, 41.2, 21.8, 41); put("modes", 9.8, mY, 15.4, mH); put("globe", 77.2, 2.2, 22, 54.6);
    put("comms", 0.9, cY, 24.6, end - cY, 0);
    put("atolye", 22.4, 0, 60.4, 99.6, 2); put("dizin", 0.5, 1, 23.6, cY + 0.8, 2); put("gorunus", 73.4, 2.6, 22.8, 36.4, 2); put("parca", 72.6, 66.2, 26.6, end - 66.2, 2); put("yakin", 77.6, 35.6, 22, 35.4, 2);
    put("galeri", 22.6, 0.2, 77.2, end, 3); put("graphs", 0.6, 1.4, 22.8, cY + 0.4, 3);
    put("nodes", 0.5, 1, 25.6, cY + 0.8, 4); put("screen", 26.6, 2.6, 45.4, 54.6, 4); put("dunya", 29.2, 54.2, 43.6, end - 54.2, 4); put("activity", 69.2, 7.8, 27.6, 71.4, 4); put("game", 40.4, 47.8, 38, 50.6, 4);
  } else {
    put("proje", 31.4, 0, 42.4, 77.4); put("sys", 0.5, 0.9, 20.6, sysH); put("core", 17.8, 3.8, 17.4, px(152)); put("proc", 37.2, 75.6, 30.6, end - 75.6);
    put("term", 60.2, 49.6, 33, 45); put("modes", 12.8, mY, 21, mH); put("globe", 67.6, 1.8, 31.8, 52); put("comms", 0.8, cY, 33.8, end - cY, 0);
    put("atolye", 32, 0, 48.6, 99.6, 2); put("dizin", 2.2, px(84), 31.2, cY - px(76), 2); put("quick", 0.5, 0.9, 32.6, px(96), 2); put("gorunus", 71.4, 2.6, 26.4, 36, 2); put("parca", 70.6, 68.6, 28.6, end - 68.6, 2); put("yakin", 75.2, 35.4, 24.4, 37.4, 2);
    put("galeri", 32.4, 0.2, 67.2, end, 3); put("graphs", 0.6, 1.2, 32, cY + 0.6, 3);
    put("net", 34, 40.6, 40, end - 40.6, 4); put("nodes", 0.6, 1.2, 32.4, cY + 0.6, 4); put("screen", 35.6, 2, 37.4, 46, 4); put("activity", 68.8, 46.8, 30.4, end - 46.8, 4); put("code", 66.4, 5.4, 31.6, 46.6, 4); put("game", 47, 30, 34, 44, 4);
  }
  return o;
}

/** Aralıkların birleşim uzunluğu: [[başlangıç, bitiş], …]. */
function spanLen(list) {
  let sum = 0, end = -Infinity;
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) { if (b <= end) continue; sum += b - Math.max(a, end); end = b; }
  return sum;
}

/**
 * Öndeki pencerelerin arkadakinden kapattığı kenar payları (alanla aynı birimde): { l, r, t, b }.
 * Bir kenarın %42'sinden çoğunu tek başına ya da yan yana örten pencereler sayılır; yalnız köşeden binenler içeriği kaydırmaz.
 */
export function coverInsets([x, y, w, h], front = []) {
  const o = { l: 0, r: 0, t: 0, b: 0 }, e = 0.6, S = { l: [], r: [], t: [], b: [] };   // kenar → [başlangıç, bitiş, derinlik]
  for (const [fx, fy, fw, fh] of front) {
    const x0 = Math.max(x, fx), x1 = Math.min(x + w, fx + fw), y0 = Math.max(y, fy), y1 = Math.min(y + h, fy + fh), ow = x1 - x0, oh = y1 - y0;
    if (ow <= 0 || oh <= 0) continue;
    const side = ow < w * 0.45, one = oh > h * 0.42 && side, flat = ow > w * 0.42 && oh < h * 0.5;
    if (one || (!flat && side && oh > h * 0.1)) { if (x0 - x < e) S.l.push([y0, y1, x1 - x]); else if (x + w - x1 < e) S.r.push([y0, y1, x + w - x0]); }
    if (!one && (flat || (oh < h * 0.5 && ow > w * 0.1))) { if (y0 - y < e) S.t.push([x0, x1, y1 - y]); else if (y + h - y1 < e) S.b.push([x0, x1, y + h - y0]); }
  }
  // en derin pencereden başlayarak: örtülen pay kenarın %42'sini geçtiği an o derinlik kenar payıdır
  for (const k of ["l", "r", "t", "b"]) {
    const list = S[k].sort((p, q) => q[2] - p[2]), len = k === "l" || k === "r" ? h : w;
    for (let i = 1; i <= list.length; i++) if (spanLen(list.slice(0, i)) > len * 0.42) { o[k] = list[i - 1][2]; break; }
  }
  return o;
}
export const DESK_NAMES = ["", "ANA", "PROJE ATÖLYESİ", "PROJELER", "VERİ"];
