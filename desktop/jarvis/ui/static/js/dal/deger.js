// Dal dilinin değerleri: {yer tutucu} doldurma, "eğer" ve "hesapla" ifadeleri, süreler ve saatler. Saf mantık (Node testleri).

export const kucuk = (s) => String(s ?? "").toLocaleLowerCase("tr").replace(/i̇/g, "i");
const DUZ = { ı: "i", ğ: "g", ü: "u", ş: "s", ö: "o", ç: "c", â: "a", î: "i", û: "u" };
/** "Yağış" = "yagis": sözcükler Türkçe harfle de harfsiz de tanınır. */
const SADE = new Map(), sadele = (s) => kucuk(s).replace(/[ığüşöçâîû]/g, (c) => DUZ[c]);
/** Aynı adlar her düzenlemede yüzlerce kez karşılaştırılır: kısa sözlerin sonucu saklanır */
export function sade(s) { if (typeof s !== "string" || s.length > 48) return sadele(s); let v = SADE.get(s); if (v === undefined) { if (SADE.size > 4000) SADE.clear(); SADE.set(s, (v = sadele(s))); } return v; }
const SAAT = /^(\d{1,2}):(\d{2})$/;
/** Metindeki sayı: 12, "12,5", "%31", "18 °C", "1.250 TL". Sayı değilse null. */
export function sayi(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null; if (typeof v === "boolean") return v ? 1 : 0;
  const m = /^\s*[%₺$€]?\s*(-?\d[\d.]*(?:,\d+)?)\s*(?:%|°\s*[cCfF]?|[\p{L}/²³]{1,8})?\s*$/u.exec(String(v ?? "")); if (!m) return null;
  const s = m[1], n = Number(s.includes(",") || /^-?\d{1,3}(?:\.\d{3})+$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s); return Number.isFinite(n) ? n : null;
}
/** Ekranda ve seste okunacak sayı: 3.14159 → "3,14" */
export const sayiYaz = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2)).replace(".", ","));
export const yazi = (v) => (v === null || v === undefined ? "" : typeof v === "number" ? sayiYaz(v) : v === true ? "evet" : v === false ? "hayır" : Array.isArray(v) ? v.map(yazi).join(", ") : typeof v === "object" ? ("yazi" in v ? yazi(v.yazi) : JSON.stringify(v)) : String(v));
const YOK = new Set(["", "hayır", "hayir", "yanlış", "yanlis", "yok", "false", "0", "kapalı", "kapali"]);
export const dogru = (v) => (typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : !YOK.has(kucuk(yazi(v)).trim()));

// ------------------------------------------------------------------ süre ve saat
const SAYILAR = { yarım: .5, bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, "on beş": 15, yirmi: 20, otuz: 30, kırk: 40, elli: 50, altmış: 60 }, BIRIM = [[/^(?:ms|milisaniye)/, 1], [/^(?:sn|sny|saniye)/, 1e3], [/^(?:dk|dak|dakika)/, 6e4], [/^(?:sa|saat)/, 36e5], [/^(?:gün|gun)/, 864e5]];
/** "5 sn", "10 dakika", "1 saat 30 dk", "yarım saat" → ms; değilse null */
export function sure(s) {
  let t = kucuk(s).trim(), ms = 0, n = 0; t = t.replace(/(\d+|bir|iki|üç) buçuk/g, (_, a) => String((SAYILAR[a] ?? +a) + .5));
  const re = /(\d+(?:[.,]\d+)?|[\p{L}]+(?: beş)?)\s*(ms|milisaniye|sn|sny|saniye|dk|dak|dakika|sa|saat|gün|gun)(?=[\s\d'’]|$)\p{L}*/uy; re.lastIndex = 0;
  for (;;) { while (t[re.lastIndex] === " " || t[re.lastIndex] === ",") re.lastIndex++; const at = re.lastIndex, m = re.exec(t); if (!m) { if (at < t.length) return null; break; } const v = /^\d/.test(m[1]) ? +m[1].replace(",", ".") : SAYILAR[m[1]]; if (v === undefined) return null; ms += v * BIRIM.find(([r]) => r.test(m[2]))[1]; n++; }
  return n && ms > 0 ? Math.round(ms) : null;
}
export const sureYaz = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} sn` : s < 3600 ? `${sayiYaz(s / 60)} dk` : s < 86400 ? `${sayiYaz(s / 3600)} saat` : `${sayiYaz(s / 86400)} gün`; };
const GUN = [["pazar", "paz"], ["pazartesi", "pzt"], ["salı", "sal"], ["çarşamba", "çar"], ["perşembe", "per"], ["cuma", "cum"], ["cumartesi", "cmt"]], two = (n) => String(n).padStart(2, "0");
export const GUNLER = GUN.map((g) => g[0]);
/** "08:00", "7.30 hafta içi", "09:00 pzt çar cum", "22:00 hafta sonu", "8" → { h, m, gun: [0-6] } ya da null */
export function saatOku(s) {
  let t = " " + kucuk(s).replace(/[,;]/g, " ").replace(/\s+/g, " ").trim() + " "; const m = /\s(?:saat )?(\d{1,2})(?:[:.](\d{2}))?(?:['’][\p{L}]+)?(?=\s)/u.exec(t); if (!m) return null; const h = +m[1], dk = +(m[2] || 0); if (h > 23 || dk > 59) return null;
  t = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length); let gun = [];
  t = t.replace(/ hafta (?:içi|ici)(?: her gün)?(?= )/, () => { gun.push(1, 2, 3, 4, 5); return ""; }).replace(/ hafta ?sonu(?= )/, () => { gun.push(0, 6); return ""; }).replace(/ (?:her gün|hergün|her gun|günleri|günü|ve|her)(?= )/g, "");
  for (const w of t.trim().split(" ").filter(Boolean)) { const i = GUN.findIndex((g) => g.some((x) => sade(x) === sade(w))); if (i < 0) return null; gun.push(i); }
  gun = [...new Set(gun)].sort(); return { h, m: dk, gun: gun.length && gun.length < 7 ? gun : [] };
}
export const saatYaz = (a) => { const g = a.gun.join(""); return `${two(a.h)}:${two(a.m)}${!g ? "" : g === "12345" ? " hafta içi" : g === "06" ? " hafta sonu" : " " + a.gun.map((i) => GUN[i][1]).join(" ")}`; };
/** "2027-01-01 08:00", "1.1.2027 08.00" → ms ya da 0 */
export function tarihOku(s) { const t = String(s ?? "").trim(), m = /^(\d{4})-(\d\d?)-(\d\d?)(?:[ T](\d\d?)[:.](\d\d))?$/.exec(t), n = m ? null : /^(\d\d?)[./](\d\d?)[./](\d{4})(?: (\d\d?)[:.](\d\d))?$/.exec(t), [y, a, g, h, d] = m ? m.slice(1) : n ? [n[3], n[2], n[1], n[4], n[5]] : []; if (!y || +a > 12 || !+a || +g > 31 || !+g || +(h || 0) > 23 || +(d || 0) > 59) return 0; return new Date(+y, a - 1, +g, +(h || 9), +(d || 0)).getTime(); }
/** Bu saatin now'dan sonraki ilk anı (ms). */
export function siradaki(a, now = Date.now()) { const d = new Date(now); for (let i = 0; i < 8; i++) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, a.h, a.m); if (x.getTime() > now && (!a.gun.length || a.gun.includes(x.getDay()))) return x.getTime(); } return null; }

// ------------------------------------------------------------------ {yer tutucu}
const TUT = /\{\{|\{\s*([\p{L}_][\p{L}\p{N}_ .]*)?\s*\}/gu;
/** Metindeki {hava.derece} gibi yerlerin yolları. */
export const tutucular = (s) => [...String(s ?? "").matchAll(TUT)].filter((m) => m[0] !== "{{").map((m) => (m[1] || "girdi").trim());
/** {…} yerlerini doldurur; get(yol) → değer ya da undefined. {{ düz süslü ayraçtır. */
export const doldur = (s, get) => String(s ?? "").replace(TUT, (m, p) => (m === "{{" ? "{" : yazi(get((p || "girdi").trim()))));
/** Yer tutucuların adını değiştirir (pencere adı değişince). */
export const adDegis = (s, fn) => String(s ?? "").replace(TUT, (m, p) => { if (m === "{{" || !p) return m; const [a, ...r] = p.trim().split("."), b = fn(a); return b === a ? m : "{" + [b, ...r].join(".") + "}"; });

// ------------------------------------------------------------------ ifadeler
const SOZ = { ve: "&", veya: "|", değil: "!", degil: "!", içerir: "~", icerir: "~", içeriyor: "~", içeriyorsa: "~", içinde: "~", başlar: "^", baslar: "^", biter: "$", var: "?", varsa: "?", yok: "0", yoksa: "0", boş: "0", bos: "0", boşsa: "0", dolu: "?", doluysa: "?" }, ATLA = new Set(["ise", "ile", "yüzde", "derece", "tl", "lira", "km", "saniye", "dakika", "metre", "cm", "mm"]);
function parcala(s) {
  const out = [], re = /\s+|"((?:[^"\\]|\\.)*)"|“([^”]*)”|\{\s*([^{}]*?)\s*\}|(\d{1,2}:\d{2})|[%₺$€]?\s*(\d+(?:[.,]\d+)*)\s*(?:%|°\s*[cC]?)?|(>=|<=|!=|==|[≥≤≠=<>+\-−*×/÷()])|([\p{L}_][\p{L}\p{N}_.]*)/uy; re.lastIndex = 0;
  while (re.lastIndex < s.length) {
    const at = re.lastIndex, m = re.exec(s); if (!m) throw new Error(`"${s.slice(at, at + 12)}" anlaşılmadı`);
    if (m[1] !== undefined || m[2] !== undefined) out.push({ t: "s", v: (m[1] ?? m[2]).replace(/\\(.)/g, "$1") }); else if (m[3] !== undefined) out.push({ t: "r", v: m[3] || "girdi" }); else if (m[4]) out.push({ t: "s", v: m[4] }); else if (m[5]) out.push({ t: "n", v: sayi(m[5]) });
    else if (m[6]) out.push({ t: "o", v: { "≥": ">=", "≤": "<=", "≠": "!=", "==": "=", "−": "-", "×": "*", "÷": "/" }[m[6]] || m[6] });
    else if (m[7]) { const k = kucuk(m[7]); if (k === "ya") { const n = /^\s+da(?=\s)/u.exec(s.slice(re.lastIndex)); if (n) { re.lastIndex += n[0].length; out.push({ t: "k", v: "|" }); continue; } } if (SOZ[k]) out.push({ t: "k", v: SOZ[k] }); else if (!ATLA.has(k) || !out.length) out.push({ t: "w", v: m[7] }); }
  }
  return out;
}
/** İfade ağacı. "yağış > 40 ve saat < 12:00", "durum içerir "yağmur"", "{hava.derece} * 1,8 + 32" */
export function ifade(s) {
  const T = parcala(String(s ?? "").trim()); let i = 0; if (!T.length) throw new Error("koşul yazılmamış");
  const is = (t, ...v) => T[i]?.t === t && v.includes(T[i].v), veya = () => { let a = ve(); while (is("k", "|")) { i++; a = ["|", a, ve()]; } return a; }, ve = () => { let a = kars(); while (is("k", "&")) { i++; a = ["&", a, kars()]; } return a; };
  const son = (a) => { while (is("k", "?", "0", "!")) { const v = T[i++].v; a = v === "?" ? ["?", a] : v === "0" ? ["0", a] : ["!", a]; } return a; };
  const kars = () => { if (is("k", "!")) { i++; return ["!", kars()]; } let a = top(); if (is("o", ">", "<", ">=", "<=", "=", "!=")) { const o = T[i++].v; return son([o, a, top()]); } if (is("k", "~", "^", "$")) { const o = T[i++].v; return son([o, a, top()]); } if (T[i] && !is("k", "&", "|", "?", "0", "!") && !is("o", ")")) { const b = top(); if (is("k", "~", "^", "$")) { const o = T[i++].v; return son([o, a, b]); } throw new Error("iki değer arasında işaret yok"); } return son(a); };
  const top = () => { let a = carp(); while (is("o", "+", "-")) { const o = T[i++].v; a = [o, a, carp()]; } return a; }, carp = () => { let a = tek(); while (is("o", "*", "/")) { const o = T[i++].v; a = [o, a, tek()]; } return a; };
  const tek = () => { const q = T[i++]; if (!q) throw new Error("koşul yarım kalmış"); if (q.t === "o" && q.v === "(") { const a = veya(); if (!is("o", ")")) throw new Error("ayraç kapanmamış"); i++; return a; } if (q.t === "o" && q.v === "-") return ["-", ["n", 0], tek()]; if (q.t === "n" || q.t === "s" || q.t === "r" || q.t === "w") return [q.t, q.v]; throw new Error(`"${q.v}" burada olamaz`); };
  const a = veya(); if (i < T.length) throw new Error(`"${T[i].v}" fazla`); return a;
}
/** İfadede adı geçen yollar: { v: yol, kesin: {…} ile mi yazılmış } */
export const yollar = (a) => (a[0] === "r" ? [{ v: a[1], kesin: true }] : a[0] === "w" ? [{ v: a[1], kesin: false }] : a.slice(1).filter(Array.isArray).flatMap(yollar));
const dk = (v) => { const m = SAAT.exec(yazi(v).trim()); return m ? +m[1] * 60 + +m[2] : null; };
/** İfadenin değeri; get(yol) → değer ya da undefined. Bilinmeyen sözcük düz yazı sayılır (durum = yağmurlu). */
export function hesap(a, get) {
  const [o, x, y] = a, H = (q) => hesap(q, get), S = (v) => kucuk(yazi(v)).trim();
  switch (o) {
    case "n": case "s": return x; case "r": return get(x) ?? ""; case "w": { const v = get(x); if (v !== undefined) return v; const k = kucuk(x); return k === "evet" || k === "doğru" ? true : k === "hayır" || k === "yanlış" ? false : x; }
    case "&": return dogru(H(x)) && dogru(H(y)); case "|": return dogru(H(x)) || dogru(H(y)); case "!": return !dogru(H(x)); case "?": return dogru(H(x)); case "0": return !dogru(H(x));
    case "~": return S(H(x)).includes(S(H(y))) || sade(H(x)).includes(sade(H(y))); case "^": return S(H(x)).startsWith(S(H(y))); case "$": return S(H(x)).endsWith(S(H(y)));
  }
  const p = H(x), q = H(y), ta = dk(p), tb = dk(q), sa = ta !== null && tb !== null ? ta : sayi(p), sb = ta !== null && tb !== null ? tb : sayi(q), n = sa !== null && sb !== null;
  switch (o) {
    case "=": return typeof p === "boolean" || typeof q === "boolean" ? dogru(p) === dogru(q) : n ? sa === sb : S(p) === S(q); case "!=": return !hesap(["=", x, y], get);
    case ">": return n ? sa > sb : false; case "<": return n ? sa < sb : false; case ">=": return n ? sa >= sb : false; case "<=": return n ? sa <= sb : false;
    case "+": return n ? sa + sb : yazi(p) + yazi(q);
  }
  if (!n) throw new Error(`"${yazi(sa === null ? p : q)}" sayı değil`); if (o === "/" && !sb) throw new Error("sıfıra bölünemez"); return o === "-" ? sa - sb : o === "*" ? sa * sb : sa / sb;
}
/** Yazım hatası için en yakın sözcük (en çok 2-3 harf farkı). */
export function yakin(s, L) {
  const a = sade(s); let best = "", d = Math.max(1, Math.min(3, Math.floor(a.length / 2.4))) + 1;
  for (const w of L) { const b = sade(w); if (Math.abs(b.length - a.length) >= d) continue; let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } if (p[b.length] < d) { d = p[b.length]; best = w; } } return best;
}
