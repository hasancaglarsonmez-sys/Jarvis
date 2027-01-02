// Film odalarının ortak çizim parçaları: gölgeli yazı, rozet, halka, levha, araç çubuğu, su halkası, izleme noktaları, gerçek bilgiler (os-oda*.js kullanır).

import { fitCam, projector } from "./os-render.js";
import { COAT_SLOTS } from "./os-paint.js";
import { MATERIALS } from "./model3d/spec.js";
import { TAU, COND, clamp, lerp, rng } from "./os-draw.js";
import { txt, box, line, dot, arc, grad, up, two } from "./os-film.js";
import { katSozu } from "./madde.js";

export const ease = (t) => t * t * (3 - 2 * t), ara = (v, a, b) => clamp((v - a) / (b - a), 0, 1), BEYAZ = "#f7fcfe", GOLGE = "rgba(0,8,15,.9)";
export const binlik = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, "."), vir = (n, k = 1) => n.toFixed(k).replace(".", ",");
export const agirlik = (g) => (g >= 1000 ? `${vir(g / 1000, 2)} kg` : g ? `${Math.round(g)} g` : "—"), mss = (t) => `${two(Math.floor(t / 60))}:${two(Math.floor(t % 60))}:${two(Math.floor((t * 100) % 100))}`;
/** Yazıyı verilen genişliğe sığdırır: önce küçülür, en son kısalır */
export const sigdir = (g, s, x, y, px, w, c = BEYAZ, o = {}) => { g.font = `${o.w || 500} ${Math.round(px)}px ${COND}`; const k = g.measureText(s).width; txt(g, s, x, y, k > w ? Math.max(px * 0.62, (px * w) / k) : px, c, { ...o, max: w }); };
/** Gölgeli yazı: ışık katmanının altında da okunur */
export const yaz = (g, s, x, y, px, c = BEYAZ, o = {}) => { const k = Math.max(1, px * 0.08); txt(g, s, x + k, y + k, px, GOLGE, o); txt(g, s, x, y, px, c, o); };
/** Filmdeki "Ad: ▪ değer" satırları; x: iki noktanın yeri */
export const satirlar = (g, L, x, y, px, { gap = 1.36, kutu = true, max = 0 } = {}) => L.forEach((q, i) => { if (!q) return; const Y = y + i * px * gap; yaz(g, q[0] + ":", x, Y, px, "#eef8fb", { a: "right", w: 600 }); if (kutu) box(g, x + px * 0.5, Y - px * 0.66, px * 0.62, px * 0.72, "rgba(4,24,36,.82)"); yaz(g, q[1], x + px * (kutu ? 1.5 : 0.45), Y, px, BEYAZ, { w: 700, ...(max ? { max } : {}) }); });
/** Resimdeki piksel → tuval: film karesinin monitör köşeleri verilir */
export const olcek = (W, H, x0, y0, x1, y1) => ({ X: (p) => Math.round(((p - x0) / (x1 - x0)) * W), Y: (p) => Math.round(((p - y0) / (y1 - y0)) * H) });

// ------------------------------------------------------------ gerçek bilgiler
export function bilgi(b) {
  const R = b.oda, k = `${b.key}|${Math.floor(b.time * 2)}|${R?.ad}`; if (b._bilgi?.k === k) return b._bilgi; const p = b.prj, sc = b.sc, kat = (b.bedenC() || b.at)?.kat || [], s = katSozu(kat), t = b.govde(), S = b.kayit?.surum || [], n = R?.o?.n || S.at(-1)?.n || 0, geo = (sc?.base || sc)?.geo?.solid, kod = (p.code || []).find((q) => q.text)?.text || "";
  return (b._bilgi = { k, ad: up(p.name), no: n ? `V${two(n)}` : "", malzeme: s.malzeme || "", boya: s.boya ? s.boya.charAt(0).toLocaleUpperCase("tr") + s.boya.slice(1) : "", gram: t?.gram || 0, mpa: t?.mpa || 0, cm3: t?.cm3 || 0, parca: sc?.parts.length || 0, ucgen: geo ? Math.round((geo.index ? geo.index.count : geo.attributes.position?.count || 0) / 3) : 0, olcu: sc ? sc.size.map((v) => Math.round(v / sc.unit)) : [0, 0, 0], notlar: b.kayit?.notlar || [], surum: S, kod: kod.split("\n").filter((l) => l.trim()), P: b.parcalar() });
}
export const kendi = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? [1, 3, 5].map((i) => (parseInt(c.slice(i, i + 2), 16) / 255) ** 2.2) : null), css = (rgb) => `rgb(${rgb.map((v) => Math.round(255 * clamp(v, 0, 1) ** 0.4545)).join()})`;
/** Parçanın ekrandaki rengi: boyası ya da kendi malzemesi → { rgb, metal } */
export const renk = (b, q) => { const c = b.coat?.to?.at?.get(q.index); if (c) return c; const m = MATERIALS[q.material] || MATERIALS.steel; return { rgb: kendi(q.color) || kendi(m.color) || [0.4, 0.42, 0.45], metal: m.metal ?? 0.5 }; };
/** Parça başına kaplama dokusu. fn(parça) → { rgb, metal } | null (null: o parça görünmez ya da kendi hâliyle) */
export const doku = (sc, key, fn) => { const D = (sc._doku ||= new Map()); let d = D.get(key); if (!d) { const data = new Float32Array(COAT_SLOTS * 4); for (const p of sc.parts) { const c = fn(p); if (c && p.index < COAT_SLOTS) data.set([...c.rgb, 1 + c.metal], p.index * 4); } if (D.size > 40) D.clear(); D.set(key, (d = { key: "oda|" + key, data })); } return d; };
export const FUME = { rgb: [0.04, 0.05, 0.062], metal: 1 };
/** Parçaların işe giriş sırası (büyükten küçüğe karışık, hep aynı) */
export const sira = (sc) => (sc._sira ||= (() => { const r = rng(11), L = sc.parts.map((p) => [p.index, r()]).sort((a, b) => a[1] - b[1]), M = new Map(); L.forEach(([i], k) => M.set(i, k)); return M; })());
/** Nesneyi kutuya oturtan kamera. tasma > 1: kutuyu iki yönde de doldurana dek büyür (en çok bu kadar), fazlası kutunun dışında kalır */
export const fit = (b, k, W, H, kutu, dir, yaws, { tasma = 1, sc = b.sc } = {}) => {
  const key = `oda|${k}|${b.key}|${W}x${H}`; let c = b.fits.get(key); if (c) return c; const q = { fov: 20, ...dir, t: sc.center(0) }, Y = yaws || [q.yaw - 0.3, q.yaw, q.yaw + 0.3], yer = (B) => ({ ...q, ...fitCam(sc, q, W, H, B, 0, Y) }); c = yer(kutu);
  if (tasma > 1 && c.rect) { const w = c.rect[2] - c.rect[0], h = c.rect[3] - c.rect[1], s = clamp(Math.max(kutu[2] / Math.max(1, w), kutu[3] / Math.max(1, h)), 1, tasma); if (s > 1.02) c = yer([kutu[0] - (kutu[2] * (s - 1)) / 2, kutu[1] - (kutu[3] * (s - 1)) / 2, kutu[2] * s, kutu[3] * s]); }
  if (b.fits.size > 60) b.fits.clear(); b.fits.set(key, c); return c;
};

// ------------------------------------------------------------ küçük parçalar
/** Turuncu kırmızı eğik rozet (proje türü, sürüm) */
export function rozet(g, x, y, u, s) {
  const p = (n) => n * u; g.save(); g.translate(x, y); g.rotate(-0.1); for (const [a, b, w, h, c] of [[-24, -17, 50, 7, "#b8472f"], [-30, -10, 58, 6, "#7c2a22"], [-28, 7, 54, 8, "#d2603a"], [-20, 15, 42, 5, "#8f3526"], [-34, -3, 66, 9, "rgba(10,12,16,.9)"]]) { g.fillStyle = c; g.beginPath(); g.moveTo(p(a + 5), p(b)); g.lineTo(p(a + w), p(b)); g.lineTo(p(a + w - 5), p(b + h)); g.lineTo(p(a), p(b + h)); g.fill(); } g.strokeStyle = "rgba(246,214,196,.75)"; g.lineWidth = Math.max(1, p(1.2)); g.strokeRect(p(-31), p(-5.5), p(61), p(13)); txt(g, s, 0, p(5), p(12.5), "#fbf3ef", { w: 700, a: "center" }); g.restore();
}
export const arti = (g, x, y, r, c = BEYAZ) => { const k = r * 0.3; box(g, x - r, y - k, r * 2, k * 2, c); box(g, x - k, y - r, k * 2, r * 2, c); };
/** Beyaz halka işaret: dolu (ortasında göz) ya da boş */
export const halka = (g, x, y, r, dolu, c = BEYAZ) => { g.strokeStyle = c; g.lineWidth = r * 0.42; g.beginPath(); g.arc(x, y, r * 0.8, 0, TAU); g.stroke(); if (dolu) dot(g, x, y, r * 0.28, c); };
/** Yuvarlak uçlu dikey kaydırma çubuğu, altında üç nokta */
export function ray(g, x, y, w, h, u, f) { g.fillStyle = "rgba(2,5,9,.86)"; g.strokeStyle = "rgba(222,236,242,.85)"; g.lineWidth = Math.max(1, 1.6 * u); g.beginPath(); g.roundRect(x, y, w, h, w / 2); g.fill(); g.stroke(); box(g, x + w * 0.34, y + w + (h - w * 4) * clamp(f, 0, 1), w * 0.32, w * 2, "rgba(240,249,252,.95)"); box(g, x, y - 34 * u, w, 26 * u, "rgba(4,9,14,.9)"); for (let i = 0; i < 3; i++) dot(g, x + w / 2, y + h + (9 + i * 8) * u, 2 * u, "rgba(236,246,250,.9)"); }
/** Gri söz satırı, oynatma düğmeleri, alttaki zaman çizgisi. K: sözler, f: 0-1, t: saniye, kare: "12/16" */
export function cubuk(g, x, y, w, u, K, f, t, kare) {
  const p = (n) => n * u, h = p(11.5); box(g, x, y, w, h, grad(g, x, 0, x + w, 0, [0, "#aab3b9"], [0.6, "#7d878e"], [1, "#5c666d"])); let X = x + p(6); g.font = `700 ${Math.round(p(8.6))}px ${COND}`; for (const s of K) { const k = g.measureText(s).width; if (X + k > x + w * 0.7) break; txt(g, s, X, y + p(8.8), p(8.6), "#0c151b", { w: 700 }); X += k + p(9); box(g, X - p(5), y + p(2), 1, h - p(4), "rgba(20,30,38,.5)"); } box(g, x + w * 0.72, y + p(2), w * 0.12, h - p(4), "#2a343b"); txt(g, mss(t), x + w * 0.985, y + p(8.8), p(8.4), "#0c151b", { w: 700, a: "right" });
  const y1 = y + h; box(g, x, y1, w, p(13), "rgba(10,14,19,.95)"); let q = x + w * 0.09; g.fillStyle = "#eef5f8"; const ok = (a, s) => { g.beginPath(); g.moveTo(a, y1 + p(3)); g.lineTo(a + s * p(7), y1 + p(6.5)); g.lineTo(a, y1 + p(10)); g.fill(); }; box(g, q, y1 + p(3), p(3), p(7), "#eef5f8"); ok(q + p(18), -1); g.fillStyle = "#eef5f8"; for (const [d, s] of [[38, 1], [60, 1], [66, 1], [86, -1]]) ok(q + p(d), s); arc(g, q + p(106), y1 + p(6.5), p(3.4), 0.6, TAU - 0.4, "#eef5f8", p(1.6)); dot(g, x + w * 0.56, y1 + p(6.5), p(3), "#f0453c"); box(g, x + w * 0.62, y1 + p(2), w * 0.22, p(9), "#1e7f86"); txt(g, kare, x + w * 0.635, y1 + p(9.4), p(8.4), "#e9fbfb", { w: 700 }); txt(g, `%${Math.round(f * 100)}`, x + w * 0.985, y1 + p(9.8), p(9), "#dff3f5", { w: 700, a: "right" });
  const y2 = y1 + p(13); box(g, x, y2, w, p(12), "rgba(16,22,28,.92)"); for (let i = 0; i <= 60; i++) box(g, x + w * (0.04 + (i / 60) * 0.92), y2 + p(i % 10 ? 4 : 1.5), 1, p(i % 10 ? 4 : 7), `rgba(214,230,236,${i % 10 ? 0.5 : 0.9})`); box(g, x + w * 0.04, y2 + p(8.5), w * 0.92 * f, p(3), "#37c0b4"); box(g, x + w * (0.04 + 0.92 * f) - p(1), y2, p(2.4), p(12), "#f4fbfd"); return p(36.5);
}
/** Levha: üstte saydam gri şerit, altında beyaza açılan zemin ve ince büyük ad. f: şeridin açılışı */
export function levha(g, x, y, w, h, u, ust, ad, { f = 1, koyu = 0 } = {}) {
  const s = h * 0.29, k = ease(clamp(f, 0, 1)), ww = Math.max(8, w * k); g.fillStyle = grad(g, x, 0, x + w, 0, [0, "rgba(150,168,178,.66)"], [0.55, "rgba(206,219,225,.56)"], [1, "rgba(232,242,246,.2)"]); g.fillRect(x, y, ww, s); if (k > 0.35) yaz(g, ust, x + 14 * u, y + s * 0.79, s * 0.84, "#fff", { w: 600, max: ww - 24 * u });
  const Y = y + s + 3 * u, H2 = h - s - 3 * u; g.fillStyle = grad(g, x, 0, x + w, 0, [0, koyu ? "#8f9ba3" : "#a9b4ba"], [0.3, koyu ? "#c9d3d8" : "#e3e9ec"], [0.72, "#fbfdfd"], [1, koyu ? "#aebac1" : "#dfe6e9"]); g.fillRect(x, Y, ww, H2); if (k < 0.5) return; let fs = H2 * 0.82; g.font = `300 ${Math.round(fs)}px ${COND}`; const tw = g.measureText(ad).width; if (tw > w - 30 * u) fs *= (w - 30 * u) / tw; txt(g, ad, x + 14 * u, Y + H2 / 2 + fs * 0.35, fs, "#0d1419", { w: 400 });
}
/** Araç kutusu: iki sıra küçük simge; biri yanar */
export function alet(g, x, y, w, h, u, T, ust) {
  box(g, x, y, w, h, "rgba(60,150,176,.55)"); g.strokeStyle = "rgba(206,240,248,.7)"; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); const n = 9, s = h / (n + 0.8), on = Math.floor(T * 0.7) % (n * 2), r = rng(5); for (let i = 0; i < n * 2; i++) { const cx = x + (i % 2 ? 0.74 : 0.27) * w, cy = y + s * (0.9 + (i >> 1)), k = Math.floor(r() * 5), a = s * 0.26, c = i === on ? "#04202a" : "rgba(236,250,252,.92)"; if (i === on) box(g, cx - w * 0.21, cy - s * 0.42, w * 0.42, s * 0.84, "#f4fcfd"); g.strokeStyle = c; g.lineWidth = Math.max(1, 1.3 * u); g.beginPath(); if (k === 0) { g.moveTo(cx - a, cy); g.lineTo(cx + a, cy); g.moveTo(cx, cy - a); g.lineTo(cx, cy + a); } else if (k === 1) g.arc(cx, cy, a * 0.85, 0, TAU); else if (k === 2) g.rect(cx - a, cy - a * 0.8, a * 2, a * 1.6); else if (k === 3) { g.moveTo(cx - a, cy + a); g.lineTo(cx + a, cy - a); } else { g.moveTo(cx - a, cy + a); g.lineTo(cx, cy - a); g.lineTo(cx + a, cy + a); g.closePath(); } g.stroke(); } if (ust) arc(g, x + w / 2, y - s * 0.4, s * 0.2, 0, TAU, "rgba(236,250,252,.9)", 1);
}
/** Nesnenin altındaki ışıklı mavi su halkası (tabanın gerçek yeri ve genişliği) */
export function su(g, sc, cam, W, H, u, T, guc = 1) {
  const c = sc.center(0), pr = projector(cam, W, H), [x, y] = pr([c[0], sc.min[1], c[2]]), k = H / 2 / Math.tan((cam.fov * Math.PI) / 360) / cam.dist, R = Math.max(sc.size[0], sc.size[2]) * 0.66 * k, f = 0.15 + Math.sin(cam.pitch) * 0.7; g.save(); g.translate(x, y); g.scale(1, f); const q = g.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.5); q.addColorStop(0, `rgba(70,180,236,${0.95 * guc})`); q.addColorStop(0.62, `rgba(38,140,210,${0.86 * guc})`); q.addColorStop(0.68, `rgba(18,82,134,${0.4 * guc})`); q.addColorStop(1, "rgba(8,40,70,0)"); g.fillStyle = q; g.beginPath(); g.arc(0, 0, R * 1.5, 0, TAU); g.fill();
  const r = rng(3); g.strokeStyle = `rgba(150,226,255,${0.7 * guc})`; g.lineWidth = Math.max(1, 1.5 * u); g.beginPath(); for (let i = 0; i < 90; i++) { const a = (i / 90) * TAU + T * 0.05, d = 0.96 + r() * 0.2; g.moveTo(Math.cos(a) * R * 0.95, Math.sin(a) * R * 0.95); g.lineTo(Math.cos(a + 0.03) * R * d, Math.sin(a + 0.03) * R * d); } g.stroke(); for (const [d, a, w] of [[1.24, 0.34, 2], [1.42, 0.2, 1], [1.7, 0.13, 1]]) { g.strokeStyle = `rgba(130,206,240,${a * guc})`; g.lineWidth = Math.max(1, w * u); g.beginPath(); g.arc(0, 0, R * d, T * 0.12 * d, T * 0.12 * d + TAU * 0.82); g.stroke(); } g.restore(); return [x, y, R];
}
/** İzleme noktaları: parçaların gerçek yerleri; bir kısmından sağa (ve sola) ince çizgiler gider */
export function izler(b, g, cam, W, H, u, { n = 16, sag = 0, sol = 0, clip = null, T = b.time } = {}) {
  const pr = projector(cam, W, H), L = b.tagList().slice(0, n); g.save(); if (clip) { g.beginPath(); g.rect(...clip); g.clip(); } L.forEach((t, i) => { const [x, y] = pr(t.p), r = (i % 5 === 0 ? 3.4 : 2) * u; dot(g, x, y, r, BEYAZ); const hedef = i % 3 === 0 ? sag : i % 4 === 1 ? sol : 0; if (!hedef) return; const e = ease(clamp(((T * 0.5 + i * 0.37) % 4) / 1.2, 0, 1)), X = lerp(x, hedef, e), Y = y - Math.abs(hedef - x) * 0.16 * e; line(g, x, y, X, Y, "rgba(232,244,249,.6)", Math.max(1, 1.1 * u)); dot(g, X, Y, 2.2 * u, BEYAZ); box(g, lerp(x, X, 0.55) - 1.5 * u, lerp(y, Y, 0.55) - 1.5 * u, 3 * u, 3 * u, "rgba(240,249,252,.9)"); }); g.restore();
}
/** Filmdeki geniş ince harfler: yazı yana genişletilir */
export const genis = (g, s, x, y, px, c, k = 1.34, o = {}) => { g.save(); g.translate(x, y); g.scale(k, 1); txt(g, s, 0, 0, px, c, { w: 300, ...o, ...(o.max ? { max: o.max / k } : {}) }); g.restore(); };
/** Küçük pencere görüntüsü: kendi tuvalinde durur, her sn saniyede bir yenilenir (bir karede en çok bir tanesi). ciz(g, w, h) */
export function kucuk(b, id, w, h, sn, ciz) {
  const D = (b._kucuk ||= new Map()); let q = D.get(id); w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h)); if (!q) { const c = document.createElement("canvas"); D.set(id, (q = { c, g: c.getContext("2d"), t: -1e9, key: null })); } const key = `${w}x${h}|${b.key}`, yeni = q.key !== key;
  if (yeni || (b.time - q.t >= sn && b._kucukAn !== b.time) || b.time < q.t) { b._kucukAn = b.time; q.t = b.time; if (yeni) { q.key = key; q.c.width = w; q.c.height = h; } else q.g.clearRect(0, 0, w, h); ciz(q.g, w, h); } return q.c;
}
/** Boşlukta ağır ağır süzülen beyaz tozlar */
export function toz(g, x, y, w, h, u, T, n, a = 0.9, seed = 9) { const r = rng(seed); for (let i = 0; i < n; i++) { const px = r(), py = r(), s = 0.3 + r(), X = x + ((px + T * 0.006 * s) % 1) * w, Y = y + ((((py + Math.sin(T * 0.1 * s + i) * 0.012) % 1) + 1) % 1) * h; box(g, X, Y, (1 + s) * u, (1 + s) * u, `rgba(240,249,252,${a * (0.35 + 0.65 * s * 0.77)})`); } }
/** Gerçek kod satırlarından minik sütun (ağır ağır kayar) */
export function kodSutun(g, L, x, y, w, h, fs, T, { c = "200,220,230", a = 0.8, hiz = 0.6, no = true } = {}) { if (!L.length) return; const lh = fs * 1.35, n = Math.floor(h / lh), o = Math.floor(T * hiz), k = no ? fs * 2.2 : 0; for (let i = 0; i < n; i++) { const j = (o + i) % L.length; if (no) txt(g, String(j + 1).padStart(3, "0"), x, y + (i + 0.8) * lh, fs, `rgba(${c},${a * 0.55})`); txt(g, L[j].trim(), x + k, y + (i + 0.8) * lh, fs, `rgba(${c},${a * (j % 7 === 3 ? 1 : 0.72)})`, { max: w - k, w: j % 7 === 3 ? 700 : 500 }); } }
