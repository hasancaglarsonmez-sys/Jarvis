// Jarvis OS pencere yerleşimi: yapıştırma (snap) bölgeleri, döşeme ve masaüstü numaraları.
// DOM'suz saf fonksiyonlar (Node testleri de kullanır). Dikdörtgenler çalışma alanının yüzdesidir: [x, y, w, h].

export const MAX_RECT = [0.3, 0.5, 99.4, 99];
export const DESKS = 4;
/** DAL penceresi hiçbir masaüstünde durmaz, kendi sahnesinde gelir. */
export const DAL_VD = 5;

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

/** Sol ve sağ ekranın yatay yeri (yüzde): [sol baş, sol en, sağ baş, sağ en]. */
const HALF = { ultra: [0.15, 49.7, 50.25, 49.6], wide: [0.2, 59.1, 59.75, 40.05], slim: [0.2, 56.9, 57.55, 42.25] };
/**
 * Jarvis OS düzeni: pencere kimliği → { rect: [x, y, w, h] (yüzde), vd: masaüstü (0: hepsinde), z: katman }. w, h: çalışma alanı (piksel).
 * Yerler filmin iki monitöründen ölçüldü (1:24-1:39). Sağ ekran (vd 0) hep aynı kalır: iki küçük halka penceresi, dikte (sohbet), açılır listeli mavi
 * pencere, küre kutusu, çizelge, dalga bandı, beyaz sütunlar ve basamaklar. Sol ekran masaüstüne göre değişir: 1 ANA (radar, PROJE, DÜNYA, AKIŞ,
 * arkada kablolu bilgisayarlar) · 2 PROJE ATÖLYESİ · 3 PROJELER · 4 VERİ. Pencereler farklı boydadır ve üst üste biner; sohbeti hiçbiri örtmez.
 */
export function deskLayout(w = 1920, h = 1000, form = formOf(w, h)) {
  const r1 = (v) => Math.round(v * 10) / 10, px = (v) => v / Math.max(320, h), o = {}, S = HALF[form] || HALF.wide; let z = 0;
  // yazılış sırası = katman sırası (sonra gelen önde); L: sol ekran, R: sağ ekran; yerler ekranın oranı: sol, üst, sağ, alt (0-1)
  const put = (id, x, y, ww, hh, vd) => { o[id] = { rect: [x, y, ww, hh].map(r1), vd, z: ++z }; }, L = (id, x0, y0, x1, y1, vd = 1) => put(id, S[0] + x0 * S[1], y0 * 100, (x1 - x0) * S[1], (y1 - y0) * 100, vd), R = (id, x0, y0, x1, y1) => put(id, S[2] + x0 * S[3], y0 * 100, (x1 - x0) * S[3], (y1 - y0) * 100, 0), shut = (...l) => l.forEach((id) => { o[id].shut = true; });
  L("net", 0, 0, 1, 1); L("dal", 0, 0, 1, 1, DAL_VD);
  if (form === "ultra") {
    L("akis", 0.655, 0.272, 0.832, 0.642); L("dizi", 0.8315, 0.008, 0.9985, 0.702); L("radar", 0.081, 0.06, 0.35, 0.425); L("dunya", 0.19, 0.358, 0.645, 0.712); L("proje", 0.419, 0.008, 0.815, 0.355);
    R("gun", 0.004, 0.006, 0.52, 0.154); R("proc", 0.004, 0.154, 0.52, 0.336); R("hal1", 0.137, 0.085, 0.314, 0.31); R("hal2", 0.327, 0.085, 0.504, 0.31); R("komut", 0.004, 0.34, 0.497, 0.992); R("graphs", 0.643, 0.535, 0.985, 0.972); R("sys", 0.504, 0.79, 0.634, 0.975); R("saat", 0.447, 0.556, 0.632, 0.776); R("orb", 0.665, 0.522, 0.905, 0.802);
    R("comms", 0.533, 0.03, 0.994, 0.516);
    L("atolye", 0, 0, 1, 1, 2); L("dizin", 0.77, 0.69, 1, 0.995, 2); L("gorunus", 0.01, 0.02, 0.26, 0.33, 2); L("parca", 0.012, 0.64, 0.29, 0.99, 2); L("yakin", 0.008, 0.32, 0.236, 0.65, 2); L("hucre", 0.78, 0.015, 0.99, 0.285, 2);
    L("galeri", 0.19, 0, 1, 0.995, 3); L("sutun", 0.008, 0.016, 0.2, 0.995, 3); L("gorus", 0.012, 0.64, 0.245, 0.99, 3);
    L("nodes", 0.008, 0.014, 0.315, 0.485, 4); L("screen", 0.3, 0.024, 0.735, 0.485, 4); L("code", 0.725, 0.014, 0.992, 0.47, 4); L("globe", 0.008, 0.475, 0.44, 0.99, 4); L("term", 0.425, 0.49, 0.735, 0.79, 4); L("core", 0.425, 0.775, 0.735, 0.99, 4); L("olay", 0.725, 0.455, 0.992, 0.76, 4); L("activity", 0.72, 0.75, 0.992, 0.99, 4);
    L("dizin1", 0.33, 0.06, 0.55, 0.36, 4); L("modes", 0.02, 0.52, 0.28, 0.52 + px(126), 4); L("quick", 0.016, 0.99 - px(98), 0.42, 0.99, 4); L("game", 0.24, 0.26, 0.76, 0.78, 4); shut("dizin1", "activity");
  } else if (form === "wide") {
    L("akis", 0.565, 0.442, 0.93, 0.775); L("radar", 0.07, 0.072, 0.37, 0.424); L("dunya", 0.2, 0.515, 0.7, 0.81); L("proje", 0.405, 0.034, 0.955, 0.437);
    R("gun", 0.004, 0.004, 0.996, 0.118); R("proc", 0.004, 0.118, 0.996, 0.212); R("komut", 0.004, 0.554, 0.61, 0.992); R("sys", 0.62, 0.554, 0.99, 0.716); R("graphs", 0.6, 0.724, 0.992, 0.992); R("orb", 0.6, 0.56, 0.975, 0.8);
    R("comms", 0.004, 0.216, 0.995, 0.55);
    L("atolye", 0, 0, 1, 1, 2); L("dizin", 0.74, 0.73, 1, 0.99, 2); L("gorunus", 0.01, 0.02, 0.285, 0.32, 2); L("parca", 0.012, 0.65, 0.335, 0.99, 2); L("yakin", 0.008, 0.31, 0.255, 0.66, 2); L("hucre", 0.765, 0.016, 0.99, 0.285, 2);
    L("galeri", 0, 0, 1, 0.995, 3);
    L("nodes", 0.008, 0.014, 0.35, 0.46, 4); L("screen", 0.335, 0.024, 0.72, 0.46, 4); L("saat", 0.705, 0.014, 0.992, 0.27, 4); L("hal1", 0.705, 0.26, 0.85, 0.5, 4); L("hal2", 0.85, 0.26, 0.992, 0.5, 4); L("globe", 0.008, 0.45, 0.42, 0.99, 4); L("term", 0.405, 0.465, 0.715, 0.735, 4); L("code", 0.405, 0.72, 0.715, 0.99, 4); L("olay", 0.7, 0.505, 0.992, 0.99, 4);
    L("activity", 0.3, 0.7, 0.66, 0.99, 4); L("core", 0.62, 0.78, 0.99, 0.99, 4); L("dizin1", 0.36, 0.08, 0.7, 0.44, 4); L("modes", 0.02, 0.5, 0.3, 0.5 + px(126), 4); L("quick", 0.012, 0.99 - px(98), 0.45, 0.99, 4); L("game", 0.2, 0.26, 0.78, 0.78, 4); shut("activity", "core", "dizin1");
  } else {
    L("radar", 0.05, 0.052, 0.36, 0.43); L("dunya", 0.255, 0.545, 0.955, 0.93); L("proje", 0.375, 0.03, 0.985, 0.54);
    R("komut", 0.004, 0.516, 0.655, 0.99); R("sys", 0.665, 0.516, 0.99, 0.72); R("graphs", 0.63, 0.728, 0.992, 0.99); R("orb", 0.64, 0.53, 0.985, 0.86);
    R("comms", 0.004, 0.006, 0.995, 0.51);
    L("atolye", 0, 0, 1, 1, 2); L("gorunus", 0.01, 0.02, 0.345, 0.36, 2); L("parca", 0.012, 0.66, 0.45, 0.99, 2); L("yakin", 0.01, 0.345, 0.32, 0.675, 2);
    L("galeri", 0, 0, 1, 0.995, 3);
    L("nodes", 0.008, 0.012, 0.375, 0.46, 4); L("screen", 0.36, 0.016, 0.992, 0.465, 4); L("globe", 0.008, 0.455, 0.52, 0.99, 4); L("code", 0.505, 0.46, 0.992, 0.73, 4); L("term", 0.505, 0.72, 0.992, 0.99, 4);
    L("gun", 0.02, 0.06, 0.36, 0.42, 4); L("proc", 0.4, 0.1, 0.8, 0.46, 4); L("core", 0.52, 0.6, 0.98, 0.6 + px(140), 4); L("activity", 0.42, 0.4, 0.98, 0.7, 4); L("modes", 0.02, 0.5, 0.44, 0.5 + px(126), 4); L("quick", 0.012, 0.99 - px(96), 0.5, 0.99, 4); L("game", 0.2, 0.28, 0.8, 0.74, 4);
    shut("gun", "proc", "core", "activity");   // küçük ekranda istenince açılır
  }
  return o;
}
/** Arkadaki ağda kabloların çıktığı yer (net penceresinin oranı): sol alttaki büyük bilgisayarın fişi. */
export const netSpots = (form) => (HALF[form] ? { hub: [0.069, 0.69] } : null);

/** Projenin parçalar sahnesi (film 1:36-1:50): bütün pencereler aynı projenin başka bir yanını gösterir, siyah çerçeveleriyle üst üste biner. */
const PARTS = {
  ultra: { net: [0.2, 0.3, 49.6, 99.2], radar: [0.9, 2, 14.6, 41], hucre: [8.2, 1, 15.2, 29], parca: [35.6, 49.6, 14, 49], sutun: [24.4, 45.6, 12.4, 52.4], gorus: [38.8, 1.2, 10.8, 49.6], proje: [22.6, 2.8, 17.4, 47], gorunus: [2.4, 61.4, 21.8, 36.8], yakin1: [6.4, 25, 18.8, 38.6] },
  wide: { net: [0.3, 0.3, 59, 99.2], radar: [0.9, 2, 17, 39], hucre: [9.6, 1, 17.6, 28], parca: [42.4, 50, 16.6, 49], gorus: [45.6, 1.2, 13.6, 49.4], proje: [25.4, 2.4, 21.6, 49], gorunus: [2.2, 62, 26, 37], yakin1: [7, 25.6, 21, 38], sutun: [28, 47, 15, 51.4] },
  slim: { net: [0.3, 0.3, 56.8, 99.2], radar: [0.9, 1.6, 19.6, 40], gorus: [40.8, 1.2, 16.2, 48], proje: [16.6, 2, 26, 51], gorunus: [1.4, 60, 29, 39], yakin1: [4.4, 26, 20.6, 38], parca: [29.6, 50, 27.4, 49] },
};

/**
 * İşe göre sahneler (os-scenes.js): pencere kimliği → { r: [x, y, w, h] (yoksa kendi yeri), dim, hero } ya da null (sahneden çekilir). Yalnız sol
 * monitör anılır; sağ monitörün pencereleri yerinde kalır. Yazılış sırası katman sırasıdır. Başka masaüstünün penceresi de gelebilir (SES, HÜCRELER…).
 *  proje: parçalar sahnesi (film 1:36: siyah çerçeveli üst üste pencereler; big: render ve boyamada tek büyük çizim) · ag: kablolu ağ (1:20) · dal: dallı pencerelerle program (1:20) · ses: büyük SES · sonuc: paneller, arkası solar
 * form: formOf sonucu (eski çağrılar için true: "wide", false: "slim").
 */
export function sceneRects(name, form = "wide", big = false) {
  if (form === true) form = "wide"; else if (form === false) form = "slim"; if (name === "ana") return {};
  const R = (x, y, w, h, o = {}) => ({ r: [x, y, w, h], ...o }), hero = { hero: true }, left = { ultra: ["net", "akis", "dizi", "radar", "dunya", "proje"], wide: ["net", "akis", "radar", "dunya", "proje"], slim: ["net", "radar", "dunya", "proje"] }[form] || [], rest = Object.fromEntries(left.map((id) => [id, null]));
  if (name === "sonuc") return Object.fromEntries(left.map((id) => [id, { dim: 0.34 }]));
  if (name === "proje" && !big && PARTS[form]) { const P = PARTS[form], o = Object.fromEntries(Object.entries(P).map(([id, r]) => [id, { r, ...(id === "net" ? { dim: 0.5 } : {}) }])); for (const id of Object.keys(P)) delete rest[id]; return { ...rest, ...o }; }
  const T = {
    ultra: {
      proje: { proje: R(0.3, 0, 49.5, 99.6, hero) },
      ses: { globe: R(0.4, 1, 49.2, 98.4, hero) },
      ag: { net: R(0.15, 0, 49.7, 100, hero), code: null, term: null },
      dal: { dal: R(0.15, 0, 49.7, 100, hero) },
    },
    wide: {
      proje: { proje: R(0.3, 0, 59, 99.6, hero) },
      ses: { globe: R(0.4, 1, 58.8, 98.4, hero) },
      ag: { net: R(0.2, 0, 59.1, 100, hero), code: null, term: null },
      dal: { dal: R(0.2, 0, 59.1, 100, hero) },
    },
    slim: {
      proje: { proje: R(0.3, 0, 56.8, 99.6, hero) },
      ses: { globe: R(0.4, 1, 56.6, 98.4, hero) },
      ag: { net: R(0.2, 0, 56.9, 100, hero), code: null, term: null },
      dal: { dal: R(0.2, 0, 56.9, 100, hero) },
    },
  }[form]?.[name];
  if (!T) return {}; for (const id of Object.keys(T)) if (T[id]) delete rest[id]; return { ...rest, ...T };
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
