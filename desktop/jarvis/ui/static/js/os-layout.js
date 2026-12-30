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

/** Ekranın biçimi: "ultra" (21:9 ve daha geniş: filmdeki iki monitör yan yana), "wide" (16:9), "slim" (küçük dizüstü, iPad). w, h: çalışma alanı. */
export const formOf = (w, h) => (w < 1500 ? "slim" : w / Math.max(1, h) > 2.25 ? "ultra" : "wide");

/** Zemindeki iki monitörün ayrım çizgisi (0-1). Sağ monitör her masaüstünde ve her sahnede aynıdır, yalnız sol monitör değişir (filmdeki gibi). */
export const splitOf = (form) => ({ ultra: 0.5005, wide: 0.5955, slim: 0.5735 })[form] ?? 0.5955;

/**
 * Jarvis OS düzeni: pencere kimliği → { rect: [x, y, w, h] (yüzde), vd: masaüstü (0: hepsinde), z: katman }. w, h: çalışma alanı (piksel).
 * Sağ monitör (vd 0) filmin dikte ekranıdır ve hep aynı kalır: kömür gri GÜNÜNÜZ, basamaklı İŞLEMLER, mavi KOMUTA, İLETİŞİM, SAATLER, SİSTEM,
 * dalgalı TELEMETRİ ve sohbetin altında arada bir beliren küre (orb).
 * Sol monitör masaüstüne göre değişir: 1 ANA (halka radar, PROJE, DÜNYA, AKIŞ, OLAYLAR, arkada kablolu küçük pencereler) · 2 PROJE ATÖLYESİ ·
 * 3 PROJELER · 4 VERİ. Pencereler farklı boydadır ve üst üste biner; sohbetin üstüne hiçbir pencere gelmez.
 */
export function deskLayout(w = 1920, h = 1000, form = formOf(w, h)) {
  const r1 = (v) => Math.round(v * 10) / 10, px = (v) => (v / Math.max(320, h)) * 100, o = {}; let z = 0;
  // yazılış sırası = katman sırası (sonra gelen önde)
  const put = (id, x, y, ww, hh, vd = 1) => { o[id] = { rect: [x, y, ww, hh].map(r1), vd, z: ++z }; }, end = 99.4, sysH = Math.min(26, Math.max(17.4, px(190))), gunH = Math.min(24, Math.max(13, px(142)));
  if (form === "ultra") {
    put("net", 0.2, 0.3, 49.6, 99.2); put("dizin1", 15.6, 1.2, 11, 26); put("yakin1", 16.4, 25.6, 9.4, 25); put("olay", 38.2, 47.6, 11.3, 51.4); put("term", 25.4, 78, 14.4, 21.4); put("akis", 26.6, 48.6, 13.2, 33); put("radar", 3.2, 10.6, 14.2, 39); put("proje", 24.4, 2.2, 25.2, 46.2); put("dunya", 7.4, 52.6, 20.4, 39.6);
    put("code", 50.4, gunH - 0.6, 11.4, 29, 0); put("proc", 60.4, gunH - 0.6, 15.4, 27.4, 0); put("komut", 50.4, 39.4, 22.6, 60, 0); put("gun", 50.4, 0.5, 25.4, gunH, 0); put("graphs", 80.4, 58.2, 19.2, end - 58.2, 0); put("saat", 71.4, 58.4, 10.6, 21.6, 0); put("sys", 72.6, end - sysH, 8.4, sysH, 0); put("orb", 83.4, 60.2, 10.4, 27, 0);
    put("comms", 76.2, 1.6, 23.4, 56.2, 0);
    put("atolye", 0.3, 0, 49.3, 99.6, 2); put("dizin", 38.4, 68.6, 11.2, 30.6, 2); put("gorunus", 0.6, 2, 12.4, 31, 2); put("parca", 0.8, 63.6, 14, end - 63.6, 2); put("yakin", 0.5, 32, 11.4, 32.6, 2); put("hucre", 39, 1.4, 10.4, 27, 2);
    put("galeri", 9.8, 0.2, 39.8, end - 0.2, 3); put("sutun", 0.5, 1.6, 9.6, end - 1.6, 3); put("gorus", 0.7, 64, 11.6, end - 64, 3);
    put("nodes", 0.5, 1.4, 15.6, 47, 4); put("core", 32, 78.6, 17.4, end - 78.6, 4); put("screen", 15.6, 2.4, 33.8, 47, 4); put("globe", 7.4, 47.6, 25.4, end - 47.6, 4); put("activity", 31.4, 48, 18, 31.4, 4); put("modes", 1, 52, 13, px(126), 4); put("quick", 0.8, end - px(98), 20, px(98), 4); put("game", 12, 26, 26, 52, 4);
  } else if (form === "wide") {
    put("net", 0.3, 0.3, 59, 99.2); put("code", 14.8, 0.8, 14.6, 41); put("yakin1", 18.4, 37.4, 10.4, 21); put("akis", 32.6, 46.6, 14.8, 26); put("olay", 45.8, 46.4, 13.6, 52.8); put("komut", 0.5, 45.2, 25.8, 54); put("radar", 0.9, 5.6, 16, 38.4); put("proje", 26.6, 2, 32.8, 47); put("dunya", 23.8, 56.4, 23.6, 42.4);
    put("gun", 59.8, 0.4, 39.8, gunH, 0); put("proc", 59.9, 61.2, 18, 20, 0); put("graphs", 77.2, 62, 22.4, end - 62, 0); put("sys", 59.9, end - sysH, 11.6, sysH, 0); put("saat", 69.8, 77.4, 13, 22, 0); put("orb", 80.4, 63.6, 13.6, 28, 0);
    put("comms", 61.2, gunH - 1.4, 38.3, 63 - gunH, 0);
    put("atolye", 0.3, 0, 58.9, 99.6, 2); put("dizin", 44, 73, 15.2, 26.2, 2); put("gorunus", 0.6, 2, 16.4, 30, 2); put("parca", 0.8, 64.6, 19, end - 64.6, 2); put("yakin", 0.5, 31, 14.6, 34.6, 2); put("hucre", 45.6, 1.6, 13.4, 27, 2);
    put("galeri", 0.3, 0.2, 59, end - 0.2, 3);
    put("nodes", 0.5, 1.4, 20, 45, 4); put("core", 37.6, 78, 21.6, end - 78, 4); put("screen", 20, 2.4, 39.2, 45, 4); put("globe", 0.6, 45.6, 31, end - 45.6, 4); put("term", 30.8, 46.6, 28.4, 32.4, 4); put("activity", 18, 78, 20.4, end - 78, 4); put("dizin1", 38, 30, 21, 40, 4); put("modes", 1, 52, 17, px(126), 4); put("quick", 0.8, end - px(98), 26, px(98), 4); put("game", 12, 26, 34, 52, 4);
  } else {
    put("net", 0.3, 0.3, 56.8, 99.2); put("dunya", 26, 53.4, 31.2, 46); put("komut", 0.5, 43.4, 27.4, 56); put("radar", 0.9, 2.6, 19.6, 43); put("proje", 19.4, 1.4, 37.8, 53);
    put("gun", 57.6, 0.4, 42, Math.min(24, Math.max(15, px(116))), 0); put("proc", 57.7, 74, 22, 25.4, 0); put("sys", 78, 73.4, 21.6, 26, 0); put("orb", 71.6, 73.6, 14.8, 25.8, 0);
    put("comms", 58.2, o.gun.rect[3] - 1, 41.3, 75.4 - o.gun.rect[3], 0);
    put("atolye", 0.3, 0, 56.8, 99.6, 2); put("gorunus", 0.6, 2, 19, 34, 2); put("parca", 0.8, 66, 25, end - 66, 2); put("yakin", 0.6, 34.6, 17.6, 33, 2);
    put("galeri", 0.3, 0.2, 56.8, end - 0.2, 3);
    put("nodes", 0.6, 1.2, 21, 44, 4); put("screen", 20.6, 1.6, 36.4, 45, 4); put("globe", 0.6, 45.6, 30, end - 45.6, 4); put("code", 29.4, 46, 27.6, 27, 4); put("term", 29.4, 72.4, 27.6, end - 72.4, 4); put("graphs", 20, 30, 34, 40, 4); put("core", 30, 60, 26, px(140), 4); put("activity", 24, 40, 32, 30, 4); put("modes", 1, 50, 24, px(126), 4); put("quick", 0.8, end - px(96), 28, px(96), 4); put("game", 12, 28, 34, 46, 4);
    for (const id of ["graphs", "core", "activity"]) o[id].shut = true;   // küçük ekranda istenince açılır
  }
  return o;
}
/** Arkadaki pencere ağının yerleri (net penceresinin oranı): küçük pencereler [x, y, genişlik], toplayıcı ve yelpaze kabloların uçları [x, y, sarkma]. */
export const netSpots = (form) => ({
  ultra: { spots: [[0.022, 0.56, 0.112], [0.012, 0.16, 0.05], [0.345, 0.3, 0.075], [0.345, 0.02, 0.07], [0.022, 0.79, 0.09]], hub: [0.4, 0.505], fan: [[0.2, 0.93, 40], [0.5, 0.52, 60], [0.7, 0.62, 44], [0.3, 0.97, 24]] },
  wide: { spots: [[0.43, 0.79, 0.1], [0.292, 0.41, 0.1], [0.012, 0.015, 0.07], [0.3, 0.015, 0.09]], hub: [0.44, 0.49], fan: [[0.16, 0.475, 31], [0.55, 0.56, 24], [0.47, 0.6, 52]] },
  slim: { spots: [[0.02, 0.72, 0.13], [0.24, 0.8, 0.11]], hub: [0.4, 0.555], fan: [[0.16, 0.47, 31], [0.5, 0.56, 24]] },
}[form] || null);

/** Projenin parçalar sahnesi (film 1:36-1:50): bütün pencereler aynı projenin başka bir yanını gösterir, siyah çerçeveleriyle üst üste biner. */
const PARTS = {
  ultra: { net: [0.2, 0.3, 49.6, 99.2], radar: [0.9, 2, 14.6, 41], hucre: [8.2, 1, 15.2, 29], parca: [35.6, 49.6, 14, 49], sutun: [24.4, 45.6, 12.4, 52.4], gorus: [38.8, 1.2, 10.8, 49.6], proje: [22.6, 2.8, 17.4, 47], gorunus: [2.4, 61.4, 21.8, 36.8], yakin1: [6.4, 25, 18.8, 38.6] },
  wide: { net: [0.3, 0.3, 59, 99.2], radar: [0.9, 2, 17, 39], hucre: [9.6, 1, 17.6, 28], parca: [42.4, 50, 16.6, 49], gorus: [45.6, 1.2, 13.6, 49.4], proje: [25.4, 2.4, 21.6, 49], gorunus: [2.2, 62, 26, 37], yakin1: [7, 25.6, 21, 38], sutun: [28, 47, 15, 51.4] },
  slim: { net: [0.3, 0.3, 56.8, 99.2], radar: [0.9, 1.6, 19.6, 40], gorus: [40.8, 1.2, 16.2, 48], proje: [16.6, 2, 26, 51], gorunus: [1.4, 60, 29, 39], yakin1: [4.4, 26, 20.6, 38], parca: [29.6, 50, 27.4, 49] },
};

/**
 * İşe göre sahneler (os-scenes.js): pencere kimliği → { r: [x, y, w, h] (yoksa kendi yeri), dim, hero } ya da null (sahneden çekilir). Yalnız sol
 * monitör anılır; sağ monitörün pencereleri yerinde kalır. Yazılış sırası katman sırasıdır. Başka masaüstünün penceresi de gelebilir (SES, HÜCRELER…).
 *  proje: parçalar sahnesi (film 1:36: siyah çerçeveli üst üste pencereler; big: render ve boyamada tek büyük çizim) · ag: kablolu ağ (1:20) · ses: büyük SES · sonuc: paneller, arkası solar
 * form: formOf sonucu (eski çağrılar için true: "wide", false: "slim").
 */
export function sceneRects(name, form = "wide", big = false) {
  if (form === true) form = "wide"; else if (form === false) form = "slim"; if (name === "ana") return {};
  const R = (x, y, w, h, o = {}) => ({ r: [x, y, w, h], ...o }), hero = { hero: true }, left = { ultra: ["net", "dizin1", "yakin1", "olay", "term", "akis", "radar", "proje", "dunya"], wide: ["net", "code", "yakin1", "akis", "olay", "komut", "radar", "proje", "dunya"], slim: ["net", "dunya", "komut", "radar", "proje"] }[form] || [], rest = Object.fromEntries(left.map((id) => [id, null]));
  if (name === "sonuc") return Object.fromEntries(left.map((id) => [id, { dim: 0.34 }]));
  if (name === "proje" && !big && PARTS[form]) { const P = PARTS[form], o = Object.fromEntries(Object.entries(P).map(([id, r]) => [id, { r, ...(id === "net" ? { dim: 0.5 } : {}) }])); for (const id of Object.keys(P)) delete rest[id]; return { ...rest, ...o }; }
  const T = {
    ultra: {
      proje: { proje: R(0.3, 0, 49.5, 99.6, hero) },
      ses: { globe: R(0.4, 1, 49.2, 98.4, hero) },
      ag: { net: R(0.3, 0, 49.3, 99.4, hero), akis: R(33.6, 1.8, 15.6, 33.6), olay: R(0.6, 1.6, 9.4, 46) },
    },
    wide: {
      proje: { proje: R(0.3, 0, 59, 99.6, hero) },
      ses: { globe: R(0.4, 1, 58.8, 98.4, hero) },
      ag: { net: R(0.3, 0, 58.9, 99.4, hero), akis: R(39.4, 1.8, 19.6, 32) },
    },
    slim: {
      proje: { proje: R(0.3, 0, 56.8, 99.6, hero) },
      ses: { globe: R(0.4, 1, 56.6, 98.4, hero) },
      ag: { net: R(0.3, 0, 56.8, 99.4, hero), akis: R(35, 1.6, 21.8, 33) },
    },
  }[form]?.[name];
  if (!T) return {}; for (const id of Object.keys(T)) delete rest[id]; return { ...rest, ...T };
}
/** Sonuç sahnesinde n panelin yeri (hep sol monitörde): tek panel ortada büyük, çoğalınca dağınık ve üst üste. form: formOf sonucu (true: "wide", false: "slim"). */
export function stageRects(n, form = "wide") {
  const U = [[[8, 5, 34, 88]], [[2, 3, 26, 74], [22.6, 22, 26.4, 75]], [[1.4, 2.4, 23, 62], [17, 14, 22, 66], [27.6, 38, 21.8, 60]], [[1, 1.6, 21, 56], [16.4, 6, 21, 56], [3, 52, 22.6, 47], [27.4, 40, 22, 58]]];
  const W = [[[6, 5, 47, 88]], [[1.4, 26, 31, 68], [26, 3, 32.8, 70]], [[1, 36, 28, 60], [18, 3, 28, 58], [31, 37, 28.2, 60]], [[1, 34, 25, 50], [17, 3, 25, 52], [13, 50, 27, 48], [32, 28, 27, 60]]];
  const M = [[[2, 6, 54, 88]], [[1, 30, 32, 66], [24, 4, 33, 62]], [[1, 34, 31, 46], [22, 3, 34, 46], [16, 54, 40, 44]], [[1, 34, 29, 36], [24, 2, 32, 44], [2, 62, 31, 36], [27, 46, 30, 52]]];
  if (n < 1) return []; const T = form === "ultra" ? U : form === "slim" || form === false ? M : W, base = T[Math.min(n, 4) - 1]; return Array.from({ length: n }, (_, i) => { const r = base[i % base.length], k = Math.floor(i / base.length) * 2; return [r[0] + k, r[1] + k, r[2] - k, r[3] - k]; });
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
  const o = { l: 0, r: 0, t: 0, b: 0 }, ex = Math.max(0.6, w * 0.014), ey = Math.max(0.6, h * 0.014), S = { l: [], r: [], t: [], b: [] };   // kenar → [başlangıç, bitiş, derinlik]; ex, ey: kenara neredeyse değen de sayılır
  for (const [fx, fy, fw, fh] of front) {
    const x0 = Math.max(x, fx), x1 = Math.min(x + w, fx + fw), y0 = Math.max(y, fy), y1 = Math.min(y + h, fy + fh), ow = x1 - x0, oh = y1 - y0;
    if (ow <= 0 || oh <= 0) continue;
    const side = ow < w * 0.45, one = oh > h * 0.42 && side, flat = ow > w * 0.42 && oh < h * 0.5;
    if (one || (!flat && side && oh > h * 0.1)) { if (x0 - x < ex) S.l.push([y0, y1, x1 - x]); else if (x + w - x1 < ex) S.r.push([y0, y1, x + w - x0]); }
    if (!one && (flat || (oh < h * 0.5 && ow > w * 0.1))) { if (y0 - y < ey) S.t.push([x0, x1, y1 - y]); else if (y + h - y1 < ey) S.b.push([x0, x1, y + h - y0]); }
  }
  // en derin pencereden başlayarak: örtülen pay kenarın %42'sini geçtiği an o derinlik kenar payıdır
  for (const k of ["l", "r", "t", "b"]) {
    const list = S[k].sort((p, q) => q[2] - p[2]), len = k === "l" || k === "r" ? h : w;
    for (let i = 1; i <= list.length; i++) if (spanLen(list.slice(0, i)) > len * 0.42) { o[k] = list[i - 1][2]; break; }
  }
  return o;
}
export const DESK_NAMES = ["", "ANA", "PROJE ATÖLYESİ", "PROJELER", "VERİ"];
