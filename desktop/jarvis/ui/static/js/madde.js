// Projenin malzemesi: kaplama basamakları (kat) → her parçanın malzemesi, gövdenin gerçek ağırlığı ve dayanımı. Saf mantık (Node testleri).
//  kat: [{ s: söz ("altın titanyum", "+kırmızı", "mavi"), p: yalnız bu parça (boşsa bütünü) }] — sırayla uygulanır, projenin dosyasında (jarvis.json) durur.
//  Malzeme adı gövdeyi değiştirir; renk yalnız üstüne sürülür, ağırlığı ve dayanımı değiştirmez.

import { malzemeBul } from "./dal/dugum.js";
import { kucuk } from "./dal/deger.js";
import { mixCoat, parsePaint } from "./os-paint.js";

/** Çizimdeki malzeme adı → yoğunluk (g/cm³) ve çekme dayanımı (MPa): malzemesi değiştirilmemiş parçalar bundan hesaplanır */
export const CIZIM = { gold: [19.32, 120], steel: [8, 515], aluminum: [2.7, 310], titanium: [4.43, 950], chrome: [7.19, 280], copper: [8.96, 220], brass: [8.44, 330], red: [1.24, 55], carbon: [1.55, 600], plastic: [1.24, 55], rubber: [1.2, 15], glass: [2.5, 45], pcb: [1.85, 310], wood: [0.7, 60], led: [1.2, 40], energy: [0, 0] };
/** Gövde sayılmayanlar: elektronik, cam, lastik, ahşap ve ışıklar malzeme değişince aynı kalır */
const SABIT = /^(?:pcb|glass|rubber|led|energy|wood)$/;
export const govdeMi = (q) => q.cm3 > 0 && !SABIT.test(q.malzeme || "");

/** parca: [{ ad, cm3, malzeme }] → { cm3, gram, mpa, tek: bütün gövde aynı malzemeyse o | null } */
export function tart(parca, kat = []) {
  const G = (parca || []).filter(govdeMi), M = new Map(); for (const s of kat || []) { const m = malzemeBul(s.s || ""); if (m) for (const q of s.p ? [G.find((x) => x.ad === s.p)].filter(Boolean) : G) M.set(q, m); }
  const cm3 = G.reduce((n, q) => n + q.cm3, 0), of = (q) => { const m = M.get(q), c = CIZIM[q.malzeme] || CIZIM.plastic; return m ? [m.y, m.d] : c; }, tek = M.size === G.length && new Set(M.values()).size === 1 ? M.values().next().value : null;
  return { cm3, gram: G.reduce((n, q) => n + q.cm3 * of(q)[0], 0), mpa: cm3 ? G.reduce((n, q) => n + q.cm3 * of(q)[1], 0) / cm3 : 0, tek };
}
/** Yeni kaplama basamağı: bütüne verilen malzeme her şeyi yeniler, bütüne verilen renk önceki malzemeyi altında saklar, parça ve "ekle" üstüne gelir */
export function katEkle(kat, s, p = "") {
  const q = parsePaint(s), L = kat || []; if (!q) return L; if (q.real) return p ? [...L, { s: "gerçek", p }] : [];
  if (p || q.add) return [...L, { s: String(s), ...(p ? { p } : {}) }].slice(-24); return malzemeBul(s) ? [{ s: String(s) }] : [...L.filter((x) => malzemeBul(x.s)), { s: String(s) }];
}
/** Basamakları sahnenin parçalarına uygular → mixCoat sonucu | null. bul(ad) → { group?, part? } | null */
export function katla(parts, kat, bul) { let c = null; for (const x of kat || []) { const q = parsePaint(x.s), only = x.p ? bul(x.p) : null; if (q && (!x.p || only)) c = mixCoat(parts, c, q, only); } return c; }
/** Söylenişi: { malzeme: "Altın-titanyum", boya: "kırmızı, kapak: mavi" } */
export function katSozu(kat) {
  let malzeme = ""; const boya = []; for (const x of kat || []) { const m = malzemeBul(x.s), ad = kucuk(x.s).replace(/^\+\s*/, ""); if (m && !x.p) { malzeme = m.ad; boya.length = 0; } else boya.push((x.p ? `${x.p}: ` : "") + (m ? kucuk(m.ad) : ad)); } return { malzeme, boya: boya.join(", ") };
}
