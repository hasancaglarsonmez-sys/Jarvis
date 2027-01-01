// Sesle boyama: "altın yap", "biraz kırmızı ekle", "gövdeyi siyaha boya", "gerçek rengine dön".
// Yalnız ekrandaki önizlemenin rengi değişir; projenin dosyalarına dokunulmaz (levhada da böyle yazar).

/** [kimlik, ad, kök (ek almış hâlleri de yakalar), doğrusal RGB, metallik] */
const LIST = [
  ["altintitan", "ALTIN-TİTANYUM", "alt[ıi]n(?: |-)?titanyum", [1, 0.63, 0.26], 1],   // titanyum gövde, altın renkli titanyum nitrür kaplama
  ["altin", "ALTIN", "alt[ıi]n", [1, 0.56, 0.19], 1], ["gumus", "GÜMÜŞ", "g[üu]m[üu]ş", [0.93, 0.93, 0.9], 1], ["krom", "KROM", "krom", [0.62, 0.65, 0.68], 1], ["celik", "ÇELİK", "çeli[kğ]", [0.42, 0.45, 0.48], 1],
  ["bakir", "BAKIR", "bak[ıi]r", [0.93, 0.43, 0.27], 1], ["bronz", "BRONZ", "bronz", [0.62, 0.35, 0.13], 1], ["titanyum", "TİTANYUM", "titanyum", [0.36, 0.33, 0.29], 1], ["karbon", "KARBON", "karbon", [0.016, 0.018, 0.021], 0.35],
  ["aluminyum", "ALÜMİNYUM", "al[üu]minyum", [0.74, 0.76, 0.78], 1], ["pirinc", "PİRİNÇ", "pirin[çc]", [0.79, 0.55, 0.2], 1], ["plastik", "PLASTİK", "plasti[kğ]", [0.58, 0.6, 0.62], 0.04],
  ["kirmizi", "KIRMIZI", "k[ıi]rm[ıi]z[ıi]|k[ıi]z[ıi]l", [0.56, 0.012, 0.014], 0.72], ["bordo", "BORDO", "bordo", [0.2, 0.006, 0.018], 0.6], ["turuncu", "TURUNCU", "turuncu", [0.95, 0.2, 0.015], 0.35], ["sari", "SARI", "sar[ıi]", [0.95, 0.6, 0.03], 0.3],
  ["yesil", "YEŞİL", "yeşil", [0.02, 0.33, 0.07], 0.45], ["lacivert", "LACİVERT", "laciver[td]", [0.006, 0.02, 0.13], 0.5], ["turkuaz", "TURKUAZ", "turkuaz", [0.02, 0.45, 0.47], 0.4], ["mavi", "MAVİ", "mavi", [0.014, 0.12, 0.62], 0.55],
  ["mor", "MOR", "mor(?=$| |a|u)", [0.17, 0.025, 0.42], 0.5], ["pembe", "PEMBE", "pembe", [0.88, 0.14, 0.32], 0.3], ["beyaz", "BEYAZ", "beyaz", [0.86, 0.88, 0.9], 0.05], ["siyah", "SİYAH", "siyah", [0.012, 0.013, 0.015], 0.35], ["gri", "GRİ", "gri", [0.24, 0.26, 0.28], 0.3],
];
export const PAINTS = LIST.map(([id, name, re, rgb, metal]) => ({ id, name, rgb, metal, re: new RegExp(`(?:^| )(?:${re})`, "u") }));
const REAL = /(?:^| )(?:gerçek|kendi|orijinal|asıl|eski|boyasız|sıfırla|kaldır|none|reset|original)/u, ADD = /^\s*\+|(?:^| )ekle/u;

/**
 * Söylenen rengi çözer → { real: true } | { colors: [ana, ikinci?], add } | null.
 * "altın", "altın kırmızı" (ana + ikinci renk), "+kırmızı" (yalnız ikinci renk eklenir), "gerçek" (projenin kendi rengi).
 */
export function parsePaint(text) {
  const s = String(text ?? "").toLocaleLowerCase("tr").replace(/i̇/g, "i").replace(/\s+/g, " ").trim(); if (!s) return null;
  const hit = []; let q = s.replace(/^\+\s*/, ""); for (const p of PAINTS) { const m = p.re.exec(q); if (m) { hit.push({ p, at: m.index }); if (p === PAINTS[0]) q = q.slice(0, m.index) + " ".repeat(m[0].length) + q.slice(m.index + m[0].length); } }   // "altın titanyum" tek bir kaplamadır
  hit.sort((a, b) => a.at - b.at).forEach((x, i) => (hit[i] = x.p));
  if (!hit.length) return REAL.test(s) ? { real: true } : null; return { colors: hit.slice(0, 2), add: ADD.test(s) && hit.length === 1 };
}

const cap = (s) => s.charAt(0) + s.slice(1).toLocaleLowerCase("tr"), SLOTS = 1024;
/**
 * Boya durumu. parts: sahnenin parçaları ({ index, group, second, lit }); second: ikinci rengi alan parçalar, lit: ışıklı parça (boyanmaz).
 * prev: önceki boya (üstüne eklenir). only: yalnız bu parçalar ({ group?, part? }). → { key, name, list, data (motor dokusu), main }
 */
export function mixCoat(parts, prev, q, only = null) {
  const at = new Map(prev ? prev.at : []), [a, b] = q.colors || [], hit = (p) => !p.lit && (!only ? true : only.part != null ? p.index === only.part : p.group === only.group);
  for (const p of parts) if (hit(p)) { if (q.real) at.delete(p.index); else if (q.add) { if (only || p.second) at.set(p.index, a); } else at.set(p.index, b && p.second && !only ? b : a); }
  if (!at.size) return null; const data = new Float32Array(SLOTS * 4), count = new Map(); let k = "";
  for (const p of parts) { const c = at.get(p.index); if (!c) { k += "-"; continue; } k += c.id + ","; count.set(c, (count.get(c) || 0) + 1); if (p.index < SLOTS) data.set([...c.rgb, 1 + c.metal], p.index * 4); }
  const list = [...new Set([...(prev?.list || []), ...(q.colors || [])])].filter((c) => count.has(c)), main = list[0];
  return { key: k, at, data, list, main, full: at.size >= parts.filter((p) => !p.lit).length, name: (at.size >= parts.filter((p) => !p.lit).length ? "" : "GERÇEK RENK + ") + list.slice(0, 3).map((c) => c.name).join(" + ") };
}
export const paintNames = (q) => (q.colors || []).map((c) => cap(c.name)).join(" ve ");
export const COAT_SLOTS = SLOTS;
