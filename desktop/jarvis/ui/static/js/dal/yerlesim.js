// Dal pencerelerinin ekrandaki yeri: akış yukarıdan aşağı iner, sütun dolunca yanındaki sütunun başına geçer (video 1:20'deki dağınık küme gibi).
// Birimler "dal pikseli"dir: çizen, bütün kümeyi alanına sığdıracak ölçeği (olcek) uygular. Ekran bilmez (Node testleri).

import { kablolar, govde, sirala } from "./dil.js";
import { TUR } from "./dugum.js";

/** Bir pencerenin boyu (fişiyle birlikte) ve pencereler arası adım */
export const PEN = { w: 150, h: 104, fis: 38, ax: 188, ay: 184 };
const tuz = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return ((h >>> 0) % 1000) / 1000; };

/** Her pencerenin sırası (katı): bütün girişlerinden sonra gelir; döngünün "bitince" yolu gövdesinin de altında başlar. */
export function katlar(p, K = kablolar(p)) {
  const L = new Map(), S = sirala(p), sira = [...S, ...p.dugum.map((n) => n.id).filter((id) => !S.includes(id))];
  for (let tur = 0; tur < 3; tur++) for (const id of sira) { let m = 0; for (const k of K) if (k.b === id && L.has(k.a)) { m = Math.max(m, L.get(k.a) + 1); if (k.k === "bitince" && TUR.get(p.dugum.find((n) => n.id === k.a)?.tur)?.dongu) for (const x of govde(p, k.a)) m = Math.max(m, (L.get(x) ?? 0) + 1); } L.set(id, m); }
  return L;
}

/**
 * p: oku() sonucu · en/boy: alanın oranı için genişlik ve yükseklik (dal pikseli, ölçek 1 iken)
 * → { yer: Map(id → { x, y, kat }), w, h, olcek } (x, y: pencerenin sol üstü; w, h: kümenin boyu)
 */
export function yerlestir(p, { en = 760, boy = 880, enCok = 1.3, enAz = 0.6 } = {}) {
  const K = kablolar(p), N = p.dugum, yer = new Map(); if (!N.length) return { yer, w: 0, h: 0, olcek: 1 }; const L = katlar(p, K), kat = [];
  // çok geniş kat (bir pencereden çıkan altı kablo) alt alta satırlara bölünür
  { const G = Array.from({ length: Math.max(...L.values()) + 1 }, () => []), C = Math.max(2, Math.floor((en + PEN.ax - PEN.w) / PEN.ax)); for (const n of N) G[L.get(n.id)].push(n.id); for (const q of G) { const b = Math.ceil(q.length / C), n = Math.ceil(q.length / b), S = b > 1 ? [...q].sort((a, z) => K.some((k) => k.a === a) - K.some((k) => k.a === z)) : q; for (let i = 0; i < b; i++) { const dilim = S.slice(i * n, (i + 1) * n); for (const id of dilim) L.set(id, kat.length); kat.push(dilim); } } }
  const derin = kat.length;
  // sütunlara bölme: az sütun yeğlenir, ölçeği belirgin büyütüyorsa sütun eklenir
  let iyi = null; for (let R = derin; R >= 1; R--) {
    const bant = []; for (let i = 0; i < derin; i += R) bant.push(Math.max(...kat.slice(i, i + R).map((q) => q.length))); const w = bant.reduce((a, b) => a + b, 0) * PEN.ax - (PEN.ax - PEN.w), h = Math.min(R, derin) * PEN.ay - (PEN.ay - PEN.h - PEN.fis), s = Math.min(en / w, boy / h, enCok); if (!iyi || s > iyi.s * 1.07) iyi = { R, bant, w, h, s };
  }
  const { R, bant } = iyi, X = new Map(); let sol = 0;
  bant.forEach((gen, b) => {
    const ilk = b * R, son = Math.min(derin, ilk + R), at = (id) => X.get(id) ?? null, ust = (id) => K.filter((k) => k.b === id && L.get(k.a) >= ilk && L.get(k.a) < son), alt = (id) => K.filter((k) => k.a === id && L.get(k.b) >= ilk && L.get(k.b) < son);
    const diz = (ids, istek) => { // istenen yere en yakın, çakışmadan
      const Q = ids.map((id, i) => ({ id, i, v: istek(id) ?? i })).sort((a, z) => a.v - z.v || a.i - z.i); const x = Q.map((q) => q.v); for (let i = 1; i < x.length; i++) x[i] = Math.max(x[i], x[i - 1] + 1); const fazla = (x.at(-1) ?? 0) - (gen - 1); if (fazla > 0) { x[x.length - 1] -= fazla; for (let i = x.length - 2; i >= 0; i--) x[i] = Math.min(x[i], x[i + 1] - 1); } if (x[0] < 0) { x[0] = 0; for (let i = 1; i < x.length; i++) x[i] = Math.max(x[i], x[i - 1] + 1); } Q.forEach((q, i) => X.set(q.id, x[i]));
    };
    const kapiKay = (k) => (k.k === "evet" || k.k === "her" ? -0.5 : k.k === "hayır" || k.k === "bitince" ? 0.5 : k.k === "hata" ? 0.7 : 0), ort = (l) => (l.length ? l.reduce((a, v) => a + v, 0) / l.length : null);
    for (let i = ilk; i < son; i++) { const kardes = new Map(); diz(kat[i], (id) => { const u = ust(id).filter((k) => at(k.a) !== null); if (!u.length) return i === ilk ? null : (gen - 1) / 2; return ort(u.map((k) => { const c = alt(k.a).filter((q) => q.k === k.k && !q.veri), n = c.findIndex((q) => q.b === id), key = k.a + k.k; kardes.set(key, 1); return at(k.a) + kapiKay(k) + (c.length > 1 && n >= 0 ? n - (c.length - 1) / 2 : 0); })); }); }
    for (let g = 0; g < 2; g++) { for (let i = son - 2; i >= ilk; i--) diz(kat[i], (id) => { const a = alt(id).filter((k) => !k.veri); return a.length ? ort(a.map((k) => at(k.b) - kapiKay(k))) : at(id); }); for (let i = ilk + 1; i < son; i++) diz(kat[i], (id) => { const u = ust(id); return u.length ? ort(u.map((k) => at(k.a) + kapiKay(k) + (() => { const c = alt(k.a).filter((q) => q.k === k.k && !q.veri), n = c.findIndex((q) => q.b === id); return c.length > 1 && n >= 0 ? n - (c.length - 1) / 2 : 0; })())) : at(id); }); }
    const V = kat.slice(ilk, son).flat().map((id) => at(id)), m = Math.min(...V); for (let i = ilk; i < son; i++) for (const id of kat[i]) X.set(id, sol + at(id) - m); sol += gen;
  });
  // dağınıklık: yan yana duranlar bir aşağı bir yukarı, sütunlar hafif kayık; yer varken
  const dar = iyi.s < 0.8 ? 0.5 : 1; for (const [i, q] of kat.entries()) { const S = [...q].sort((a, b) => X.get(a) - X.get(b)); S.forEach((id, j) => { const n = N.find((x) => x.id === id), t = tuz(n.tur + i + j); yer.set(id, { x: X.get(id) * PEN.ax + (t - 0.5) * 22 * dar, y: (i % R) * PEN.ay + (S.length > 1 ? (j % 2 ? 15 : -7) : 0) * dar + (t - 0.5) * 9, kat: i }); }); }
  for (const n of N) if (Number.isFinite(n.x) && Number.isFinite(n.y)) Object.assign(yer.get(n.id), { x: n.x, y: n.y, elle: true });
  const mx = Math.min(...[...yer.values()].map((q) => q.x)), my = Math.min(...[...yer.values()].map((q) => q.y)); if (!N.some((n) => Number.isFinite(n.x))) for (const q of yer.values()) { q.x = Math.round(q.x - mx); q.y = Math.round(q.y - my); }
  return { yer, ...boyut(yer, { en, boy, enCok, enAz }) };
}
/** Kümenin kapladığı yer ve alana sığdıran ölçek */
export function boyut(yer, { en, boy, enCok = 1.3, enAz = 0.6 }) {
  const V = [...yer.values()]; if (!V.length) return { x: 0, y: 0, w: 0, h: 0, olcek: 1 }; const x = Math.min(...V.map((q) => q.x)), y = Math.min(...V.map((q) => q.y)), w = Math.max(...V.map((q) => q.x)) + PEN.w - x, h = Math.max(...V.map((q) => q.y)) + PEN.h + PEN.fis - y; return { x, y, w, h, olcek: Math.max(enAz, Math.min(enCok, en / w, boy / h)) };
}
