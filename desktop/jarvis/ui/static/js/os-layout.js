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
 * 1 ANA (konuşma, gününüz, proje sahnesi, kod, ses, bağlantı) · 2 PROJE ATÖLYESİ · 3 PROJELER · 4 VERİ.
 * Sohbet (vd 0) her masaüstünde aynı yerdedir ve üstüne hiçbir pencere gelmez.
 */
export function deskLayout(w = 1920, h = 1000) {
  const r1 = (v) => Math.round(v * 10) / 10, px = (v) => (v / Math.max(320, h)) * 100, wide = w >= 1500, o = {}; let z = 0;
  // yazılış sırası = katman sırası (sonra gelen önde)
  const put = (id, x, y, ww, hh, vd = 1) => { o[id] = { rect: [x, y, ww, hh].map(r1), vd, z: ++z }; };
  const end = 99.4, sysH = Math.min(31, Math.max(18, px(184))), gH = Math.min(44, Math.max(24, px(236))), cY = 3.2 + gH - px(9);   // sol küme: sistem, günüm, sohbet
  if (wide) {
    put("proje", 23.6, 0, 47, 97.6); put("net", 65.4, 53, 34.2, end - 53);
    put("sys", 0.5, 0.9, 13.4, sysH); put("gun", 11.4, 3.2, 15.2, gH); put("code", 60.8, 1.3, 18.6, 43); put("term", 54.4, 64.4, 21.6, 34.6); put("globe", 76, 1.6, 23.4, 56);
    put("comms", 0.9, cY, 24.6, end - cY, 0);
    put("atolye", 22.4, 0, 60.4, 99.6, 2); put("dizin", 0.5, 1, 23.6, cY + 0.8, 2); put("gorunus", 73.4, 2.6, 22.8, 36.4, 2); put("parca", 72.6, 66.2, 26.6, end - 66.2, 2); put("yakin", 77.6, 35.6, 22, 35.4, 2);
    put("galeri", 22.6, 0.2, 77.2, end, 3); put("graphs", 0.6, 1.4, 22.8, cY + 0.4, 3);
    put("nodes", 0.5, 1, 25.6, cY + 0.8, 4); put("core", 73.8, 1.2, 25.6, 21, 4); put("screen", 26.6, 2.6, 45.4, 54.6, 4); put("dunya", 27.4, 54.2, 38.6, end - 54.2, 4); put("activity", 70, 18.6, 27.4, 48, 4); put("proc", 62.8, 63.6, 36.6, end - 63.6, 4);
    put("modes", 78, 40, 21, px(126), 4); put("quick", 30, end - px(98), 30, px(98), 4); put("game", 40.4, 47.8, 38, 50.6, 4);
  } else {
    put("proje", 31.4, 0, 45, 97.6); put("sys", 0.5, 0.9, 18.2, sysH); put("gun", 15.4, 3.2, 19.8, gH);
    put("term", 62, 56, 34.6, 42.6); put("globe", 67.6, 1.8, 31.8, 56); put("comms", 0.8, cY, 33.8, end - cY, 0);
    put("atolye", 32, 0, 48.6, 99.6, 2); put("dizin", 0.6, 1.2, 32.6, cY + 0.6, 2); put("gorunus", 71.4, 2.6, 26.4, 36, 2); put("parca", 70.6, 68.6, 28.6, end - 68.6, 2); put("yakin", 75.2, 35.4, 24.4, 37.4, 2);
    put("galeri", 32.4, 0.2, 67.2, end, 3); put("graphs", 0.6, 1.2, 32, cY + 0.6, 3);
    put("net", 33.4, 46, 33, end - 46, 4); put("nodes", 0.6, 1.2, 32.4, cY + 0.6, 4); put("screen", 34.6, 1.6, 35, 47, 4); put("code", 65.4, 1, 34, 37, 4); put("core", 71, 34.6, 26, px(140), 4);
    put("activity", 65, 53, 33, 27, 4); put("proc", 62.4, 75.6, 37, end - 75.6, 4); put("modes", 72.6, 8, 26, px(126), 4); put("quick", 34.4, end - px(96), 29, px(96), 4); put("game", 47, 30, 34, 44, 4);
  }
  return o;
}

/**
 * İşe göre sahneler (os-scenes.js): pencere kimliği → { r: [x, y, w, h], dim, hero } ya da null (sahneden çekilir). Yazılış sırası katman sırasıdır.
 * Adı geçmeyen pencere (sohbet, sistem, günüm) yerinde kalır. Başka masaüstünün penceresi de sahneye gelebilir (yakın plan, görünüşler, telemetri).
 */
export function sceneRects(name, wide = true) {
  const R = (x, y, w, h, o = {}) => ({ r: [x, y, w, h], ...o }), hero = { hero: true }, back = { dim: 0.4 };
  const rest = { code: null, term: null, proc: null, core: null, quick: null, modes: null, net: null };
  if (wide) switch (name) {
    case "proje": return { ...rest, proje: R(22.6, 0, 77, 99.4, hero), gorunus: R(76.6, 33, 22.8, 31.6), yakin: R(79.8, 62.4, 19.8, 37), globe: R(78.4, 1.4, 21, 34) };
    case "ses": return { ...rest, proje: R(22.6, 1.2, 36, 67, back), proc: R(25.8, 68.6, 25.4, 30.8), term: R(49.4, 71.4, 28.2, 28), graphs: R(76.4, 69.2, 23, 30.2), globe: R(40.4, 1.4, 59, 71, hero) };
    case "ag": return { ...rest, proje: null, net: R(22.6, 0, 77, 99.4, hero), globe: R(79.4, 1.4, 20, 32.6) };
    case "sonuc": return { ...rest, proje: R(22.6, 3, 40, 80, back), globe: R(79.4, 1.4, 20, 32.6) };
  } else switch (name) {
    case "proje": return { ...rest, proje: R(31, 0, 68.6, 99.4, hero), yakin: R(75, 63.4, 24.6, 36), globe: R(74.4, 1.4, 25, 33) };
    case "ses": return { ...rest, proje: R(31, 1.2, 40, 67, back), proc: R(35, 69, 32, 30.4), graphs: R(66, 68.4, 33.4, 31), globe: R(41.4, 1.4, 58, 71, hero) };
    case "ag": return { ...rest, proje: null, net: R(31, 0, 68.6, 99.4, hero), globe: R(74.4, 1.4, 25, 32) };
    case "sonuc": return { ...rest, proje: R(31, 4, 44, 74, back), globe: R(74.4, 1.4, 25, 32) };
  }
  return {};
}
/** Sonuç sahnesinde n panelin yeri: tek panel ortada büyük, çoğalınca dağınık ve üst üste. */
export function stageRects(n, wide = true) {
  const W = [[[36, 5, 41, 82]], [[27.4, 3, 31, 66], [50.6, 28, 28, 68]], [[27.4, 2.4, 28, 56], [50, 9, 28.4, 60], [73.4, 37, 26, 60]], [[27.2, 1.6, 27, 50], [50.4, 5, 28, 52], [32, 47, 30, 50], [67.6, 40, 31.6, 56]]];
  const M = [[[36, 34, 60, 62]], [[36, 4, 36, 52], [52, 45, 46, 52]], [[35.4, 2, 36, 46], [62, 36, 37, 44], [37, 53, 44, 45]], [[35, 2, 37, 44], [63, 35, 36, 40], [35.6, 46, 34, 42], [55, 62, 44, 36.6]]];
  if (n < 1) return []; const T = wide ? W : M, base = T[Math.min(n, 4) - 1]; return Array.from({ length: n }, (_, i) => { const r = base[i % base.length], k = Math.floor(i / base.length) * 2; return [r[0] + k, r[1] + k, r[2] - k, r[3] - k]; });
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
