// Dal panellerinin parçaları: düğme, sürgü, gösterge, grafik… satırının okunması ve yazılması. Saf mantık (Node testleri).
//
//   gösterge "Sıcaklık" {derece} 0-50 °C uyarı 40 kırmızı geniş
//   ad ──────────┘         │       │    │     │       │      └ boy: küçük, geniş, büyük
//   değer ─────────────────┘  aralık  birim  sınır   renk      (sıra önemsiz; yalnız ad ve değer önce)
//
// Parçanın değeri {…} yerleri olan bir işlemdir: {işlemci}, {a.derece} - {b.derece}, hafıza.su. Yazılmazsa gelen değer gösterilir.

import { doldur, hesap, ifade, kucuk, sade, sayi, tutucular, yazi } from "./deger.js";

/** Renk adları → filmdeki ekranların mürekkepleri */
export const RENKLER = { camgöbeği: "#57d8ef", beyaz: "#f1fbff", mavi: "#4a9fe8", yeşil: "#6fd08a", sarı: "#ffe08a", altın: "#f2b64a", turuncu: "#ff9a4d", kırmızı: "#ff5a5f", mor: "#b08cff", gri: "#9db2bd" };
export const RENK = Object.keys(RENKLER).map((k) => [k, k]), BOY = [["küçük", "küçük"], ["geniş", "geniş"], ["büyük", "büyük"]];
const ARALIK = /^(-?\d+(?:[.,]\d+)?)(?:-|–|\.\.|…)(-?\d+(?:[.,]\d+)?)$/, N = (s) => +String(s).replace(",", ".");
/** "0-100", "-10..45" → [a, b] ya da null */
export function aralikOku(s) { const m = ARALIK.exec(String(s ?? "").trim()); if (!m) return null; const a = N(m[1]), b = N(m[2]); return a === b ? null : [a, b]; }
const SINIR = /^(<=|>=|<|>|≤|≥)?\s*(-?\d+(?:[.,]\d+)?)$/;
/** Uyarı sınırı: "90" ya da ">90" → bu değere çıkınca, "<20" → altına inince → (değer) → bool */
export function sinirOku(s) { const m = SINIR.exec(String(s ?? "").trim()); if (!m) return null; const n = N(m[2]), o = { "≤": "<=", "≥": ">=" }[m[1]] || m[1] || ">="; return (v) => (o === ">=" ? v >= n : o === ">" ? v > n : o === "<=" ? v <= n : v < n); }

/** Bilinen değerlerin birimi, alışılmış aralığı ve sınırı: yazılmamışsa bunlar kullanılır */
const BILINEN = [[/^(?:islemci|cpu|bellek|ram|disk|ekran_karti|gpu)$/, { birim: "%", aralik: "0-100", uyari: "90" }], [/^(?:pil|batarya|sarj_yuzdesi)$/, { birim: "%", aralik: "0-100", uyari: "<20" }], [/^(?:nem|yagis|yagmur|yuzde|parlaklik|ses_duzeyi|ilerleme)$/, { birim: "%", aralik: "0-100" }], [/^(?:derece|sicaklik|hissedilen|en_yuksek|en_dusuk|temp|temperature)$/, { birim: "°C", aralik: "-10-45" }], [/^(?:ruzgar|hiz)$/, { birim: "km/sa", aralik: "0-100" }], [/^(?:mesafe|uzaklik)$/, { birim: "cm", aralik: "0-200" }]];
/** Değerin adından birim/aralık/sınır önerisi: "{hava.derece}" → { birim: "°C", … } */
export function bilinen(deger) { const t = tutucular(deger); if (t.length !== 1) return {}; const k = sade(t[0].split(".").at(-1)).replace(/ /g, "_"); return BILINEN.find(([r]) => r.test(k))?.[1] || {}; }

// ------------------------------------------------------------------ sözcükler
const KAC = { n: "\n", t: "\t" }, coz = (s) => s.replace(/\\(.)/g, (_, c) => KAC[c] || c), tirnak = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';
/** Satırı parçalarına ayırır: { q: tırnaklı, v, ad: "birim" (birim="…") } */
function sozcukler(s) {
  const out = [], re = /\s+|([\p{L}_]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|“([^”]*)”|(\{[^{}]*\}|[^\s"“]+))|"((?:[^"\\]|\\.)*)"|“([^”]*)”|(\{[^{}]*\})|([^\s"“{]+)|([\s\S])/uy; let m;
  while (re.lastIndex < s.length && (m = re.exec(s))) { const at = m.index; if (m[1]) out.push({ ad: sade(m[1]), v: m[2] !== undefined ? coz(m[2]) : m[3] ?? m[4], q: m[4] === undefined, at }); else if (m[5] !== undefined || m[6] !== undefined) out.push({ q: true, v: m[5] !== undefined ? coz(m[5]) : m[6], at }); else if (m[7]) out.push({ b: true, v: m[7], at }); else if (m[8] || m[9]) out.push({ v: m[8] || m[9], at }); }
  return out;
}
const ISLEM = /^[-+*/×÷()]$/, YOLMU = /^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}\p{N}_]+)*$/u;
/** "Salon | Mutfak" ya da "ev, iş ve gece" → seçenekler */
const secenekler = (s) => (/\|/.test(s) ? s.split("|") : s.split(/\s*[,;]\s*|\s+(?:veya|ya da)\s+/u).flatMap((x, i, L) => (L.length > 1 && i === L.length - 1 ? x.split(/\s+ve\s+/u) : [x]))).map((x) => x.trim()).filter(Boolean);
const BUL = (L, s) => L.find(([k]) => sade(k) === sade(s))?.[0];

/**
 * Parça satırını okur → { d, H }. t.alan'da olmayan alan yazılırsa söylenir.
 * yazili: ikinci tırnaklı söz değerdir ve çıplak sözler düz yazıdır (yazı, liste, tablo, resim) · değilse değer bir sayıdır (gösterge, sayı…)
 */
export function parcaOku(s, t, { yazili = false, giris = false } = {}) {
  const d = {}, H = [], var_ = (id) => t.alan.some((a) => a.id === id), T = sozcukler(String(s || "").trim()), koy = (id, v) => { if (!var_(id)) { H.push(`“${String(v).slice(0, 24)}” fazla`); return false; } if (d[id] !== undefined) { H.push(`“${String(v).slice(0, 24)}” fazla`); return false; } d[id] = v; return true; };
  // çıplak sözlerle yazılmış düğme: bütün satır adıdır ("düğme Film modu")
  if (giris && T.length && !T.some((x) => x.q && !x.ad)) { const L = T.filter((x) => !x.ad), i = L.findIndex((x) => ARALIK.test(x.v) || x.v === "|" || /^\d/.test(x.v)), A = var_("seçenekler") ? L.slice(0, 1) : i < 0 ? L : L.slice(0, i); if (A.length && !(var_("seçenekler") && (L.length < 2 || !/[|,;]/.test(L.map((x) => x.v).join(" ")) || /[|,;]/.test(L[0].v + " " + L[1].v.slice(0, 1))))) { d.ad = A.map((x) => x.v).join(" "); for (const x of A) T.splice(T.indexOf(x), 1); } }
  let adsiz = false; const kalan = []; for (let i = 0; i < T.length; i++) {
    const x = T[i]; if (x.ad) { const a = t.alan.find((y) => sade(y.id) === x.ad); if (a) { koy(a.id, a.tip === "liste" ? secenekler(x.v) : a.sec ? BUL(a.sec, x.v) ?? x.v : x.v); continue; } kalan.push({ v: x.ad + "=" + x.v }); continue; }
    if (x.q) { if (var_("ad") && d.ad === undefined && !adsiz) { if (x.v) d.ad = x.v; else adsiz = true; } else if (var_("ipucu")) koy("ipucu", x.v); else if (var_("seçenekler")) (d.seçenekler ||= []).push(x.v); else if (yazili && d.değer === undefined) d.değer = x.v; else if (var_("birim") && d.birim === undefined) d.birim = x.v; else koy("değer", x.v); continue; }
    if (!x.b && sade(x.v) === "uyari" && var_("uyarı") && T[i + 1]) { let v = T[++i].v; if (/^(?:[<>]=?|≤|≥)$/.test(v) && T[i + 1]) v += T[++i].v; koy("uyarı", v); continue; }
    if (!x.b && sade(x.v) === "adim" && var_("adım") && T[i + 1]) { koy("adım", T[++i].v); continue; }
    kalan.push(x);
  }
  if (var_("seçenekler")) { const L = secenekler(kalan.map((x) => x.v).join(" ")); if (L.length) d.seçenekler = [...(d.seçenekler || []), ...L]; kalan.length = 0; }
  // sondan başa: boy, renk, aralık (değerin içindeki sözlere dokunmadan)
  for (let don = true; don && kalan.length;) { don = false; const x = kalan.at(-1); if (x.b) break; for (const [id, L] of [["boy", BOY], ["renk", RENK]]) { const v = var_(id) && d[id] === undefined && BUL(L, x.v); if (v) { d[id] = v; kalan.pop(); don = true; break; } } if (!don && var_("başta") && d.başta === undefined && /^(?:açık|kapalı|acik|kapali)$/iu.test(x.v)) { d.başta = /^a/iu.test(x.v) ? "açık" : "kapalı"; kalan.pop(); don = true; } if (!don && var_("aralık") && d.aralık === undefined && ARALIK.test(x.v)) { d.aralık = x.v; kalan.pop(); don = true; } }
  if (var_("aralık") && d.aralık === undefined) { const i = kalan.findIndex((x) => !x.b && ARALIK.test(x.v)); if (i >= 0) { d.aralık = kalan[i].v; kalan.splice(i, 1); } }
  if (!kalan.length) return { d, H };
  if (var_("süre") && d.süre === undefined) { d.süre = kalan.map((x) => x.v).join(" "); return { d, H }; }
  if (yazili) { const v = kalan.map((x) => x.v).join(" "); if (d.ad === undefined && !kalan.some((x) => x.b) && !t.alan.some((a) => a.id === "ad" && a.ist === false) && t.adsiz) { d.ad = v; return { d, H }; } koy("değer", v); return { d, H }; }
  if (!var_("değer")) { if (var_("birim") && d.birim === undefined) d.birim = kalan.map((x) => x.v).join(" "); else H.push(`“${kalan.map((x) => x.v).join(" ").slice(0, 24)}” fazla`); return { d, H }; }
  if (d.değer !== undefined) { koy("birim", kalan.map((x) => x.v).join(" ")); return { d, H }; }
  // değer: işlemle bağlı {…} yerleri, sayılar ya da tek bir ad; sonrası birim
  const D = []; let son = "o"; for (const x of kalan) { const op = !x.b && ISLEM.test(x.v), sayiMi = !x.b && sayi(x.v) !== null && /^-?\d/.test(x.v); if (op) { D.push(x.v); son = x.v === ")" ? "d" : "o"; continue; } if (son !== "o") break; if (x.b || sayiMi) D.push(x.v); else if (YOLMU.test(x.v)) D.push(`{${x.v}}`); else break; son = "d"; }
  const B = kalan.slice(D.length).map((x) => x.v).join(" "); if (D.length) d.değer = D.join(" "); if (B) koy("birim", B); return { d, H };
}

const DUZ_DEGER = /^(?:\{[^{}]*\}|-?\d+(?:[.,]\d+)?|[-+*/×÷()])(?:\s+(?:\{[^{}]*\}|-?\d+(?:[.,]\d+)?|[-+*/×÷()]))*$/u;
/** Alan değerleri → satır (parcaOku ile aynı değerlere döner) */
export function parcaYaz(d, t, { yazili = false } = {}) {
  const L = [], bos = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length), var_ = (id) => t.alan.some((a) => a.id === id); if (!bos(d.ad)) L.push(tirnak(d.ad)); else if (["ipucu", "seçenekler"].some((k) => !bos(d[k])) || (yazili && !bos(d.değer))) L.push('""');
  if (var_("seçenekler") && !bos(d.seçenekler)) { const S = [].concat(d.seçenekler); L.push(S.every((x) => !/["“|#]|->|→/.test(x) && x === x.trim() && !/\s\+\s/.test(x)) && S.length > 1 ? S.join(" | ") : S.map(tirnak).join(" ")); }
  if (!bos(d.ipucu)) L.push(tirnak(d.ipucu)); if (!bos(d.süre)) L.push(String(d.süre));
  if (!bos(d.değer)) { const v = String(d.değer); if (yazili) L.push(/^\{[^{}]*\}$/.test(v) ? v : tirnak(v)); else L.push(DUZ_DEGER.test(v) ? v : "değer=" + tirnak(v)); }
  if (!bos(d.aralık)) L.push(ARALIK.test(String(d.aralık)) ? String(d.aralık) : "aralık=" + tirnak(d.aralık)); if (!bos(d.adım)) L.push("adım " + d.adım);
  if (!bos(d.birim)) { const b = String(d.birim), sayisal = var_("değer") && bos(d.değer); L.push(!sayisal && /^[\p{L}%°₺$€/²³]+$/u.test(b) && !BUL(RENK, b) && !BUL(BOY, b) && !/^(?:uyari|adim|acik|kapali)$/.test(sade(b)) ? b : "birim=" + tirnak(b)); }
  if (!bos(d.uyarı)) L.push("uyarı " + String(d.uyarı).replace(/\s+/g, "")); for (const k of ["başta", "renk", "boy"]) if (!bos(d[k])) L.push(t.alan.find((a) => a.id === k)?.sec?.some(([v]) => v === d[k]) ? d[k] : `${k}=${tirnak(d[k])}`); return L.join(" ");
}

// ------------------------------------------------------------------ çalışırken
/** Değer alanının karşılığı: tek {…} ise olduğu gibi (sayı, liste, veri), işlemse sonucu, değilse dolmuş yazı */
export function degerBul(v, get) {
  const s = String(v ?? "").trim(), m = /^\{\s*([^{}]*?)\s*\}$/.exec(s); if (m) return get(m[1] || "girdi");
  if (/\{/.test(s) && /[-+*/×÷<>=]/.test(s.replace(/\{[^{}]*\}/g, "")) && DUZ_DEGER.test(s)) { try { return hesap(ifade(s), get); } catch { /* değerlerden biri sayı değil */ } } const n = /\{/.test(s) ? null : sayi(s); return n !== null && /^-?\d/.test(s) ? n : doldur(s, get);
}
/** {a: {b: [10, 20]}}, "a.b.1" → 10 (sıra 1'den ya da 0'dan: [0] da olur); adlar büyük/küçük harfe ve Türkçe harfe takılmaz */
export function yolBul(veri, yol) {
  let v = veri; for (const k of String(yol ?? "").replace(/\[(\d+)\]/g, ".$1").split(".").map((x) => x.trim()).filter(Boolean)) { if (v === null || v === undefined) return undefined; if (Array.isArray(v)) { if (/^\d+$/.test(k)) v = v[+k]; else if (sade(k) === "sayi" || k === "length") v = v.length; else if (sade(k) === "ilk") v = v[0]; else if (sade(k) === "son") v = v.at(-1); else { const q = v.map((x) => yolBul(x, k)).filter((x) => x !== undefined); v = q.length ? q : undefined; } continue; } if (typeof v !== "object") return undefined; const a = Object.keys(v), e = k in v ? k : a.find((x) => kucuk(x) === kucuk(k)) ?? a.find((x) => sade(x).replace(/[\s_-]/g, "") === sade(k).replace(/[\s_-]/g, "")); v = e === undefined ? undefined : v[e]; } return v;
}
/** Listeye çevrilebilen değer → dizi */
export const listeYap = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.entries(v).map(([a, b]) => `${a}: ${yazi(b)}`) : yazi(v).split(/\n+/).map((s) => s.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim()).filter(Boolean));
/** Tablo: nesne dizisi, dizi dizisi ya da "a | b" satırları → { kolon, satir } */
export function tabloYap(v, { en = 60 } = {}) {
  const L = Array.isArray(v) ? v : v && typeof v === "object" ? Object.entries(v).map(([a, b]) => ({ Ad: a, Değer: b })) : listeYap(v); if (!L.length) return { kolon: [], satir: [] };
  if (L.every((x) => x && typeof x === "object" && !Array.isArray(x))) { const K = [...new Set(L.slice(0, 30).flatMap((x) => Object.keys(x)))].filter((k) => L.some((x) => x[k] !== null && typeof x[k] !== "object")).slice(0, 8); return { kolon: K, satir: L.slice(0, en).map((x) => K.map((k) => yazi(x[k]))) }; }
  const S = L.map((x) => (Array.isArray(x) ? x.map(yazi) : yazi(x).split(/\s*(?:\||;|\t)\s*/))), n = Math.max(...S.map((x) => x.length)); if (n === 1 && L.every((x) => /^[^:]{1,40}:\s*\S/.test(yazi(x)))) return { kolon: ["Ad", "Değer"], satir: L.slice(0, en).map((x) => { const q = yazi(x), i = q.indexOf(":"); return [q.slice(0, i).trim(), q.slice(i + 1).trim()]; }) };
  const bas = S.length > 1 && S[0].length === n && S[0].every((x) => sayi(x) === null) && S.slice(1).some((r) => r.some((x) => sayi(x) !== null)); return { kolon: bas ? S[0] : [], satir: S.slice(bas ? 1 : 0, en).map((r) => [...r, ...Array(n - r.length).fill("")]) };
}
/** Çubuk grafik için adlı sayılar: "Ocak: 12" satırları, sayı dizisi, { Ocak: 12 } → [[ad, sayı]] ya da null */
export function seriYap(v) {
  const L = Array.isArray(v) ? v : v && typeof v === "object" ? Object.entries(v) : null; if (!L) { const q = typeof v === "string" && /\n|,\s*\d/.test(v) ? v.split(/\n+|,(?=\s*-?\d)/).map((x) => x.trim()).filter(Boolean) : null; return q && q.length > 1 ? seriYap(q) : null; }
  const out = L.slice(0, 60).map((x, i) => { if (Array.isArray(x)) return [yazi(x[0]), sayi(x[1])]; if (x && typeof x === "object") { const E = Object.entries(x), n = E.find(([, y]) => sayi(y) !== null), a = E.find(([, y]) => typeof y === "string" && sayi(y) === null); return [a ? a[1] : n ? n[0] : String(i + 1), n ? sayi(n[1]) : null]; } const n = sayi(x); if (n !== null) return [String(i + 1), n]; const m = /^(.*?)[:=\s]\s*([%₺$€]?-?\d[\d.,]*\s*\S{0,4})$/u.exec(yazi(x)); return m && sayi(m[2]) !== null ? [m[1].trim(), sayi(m[2])] : [yazi(x), null]; }).filter(([, n]) => n !== null); return out.length > 1 ? out : null;
}
/** Karttan gelen satır: {"temp": 23}, "sıcaklık: 23.4", "a=1, b=2", "23.4" → { yazi, …alanlar } */
export function satirOku(s) {
  const t = String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim(); if (!t) return null; if (/^[[{]/.test(t)) { try { const v = JSON.parse(t); if (v && typeof v === "object") return { yazi: t, satır: t, veri: v, ...(Array.isArray(v) ? {} : Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x !== "object"))) }; } catch { /* düz yazı */ } }
  const o = { yazi: t, satır: t }, re = /([\p{L}_][\p{L}\p{N}_ .-]{0,28}?)\s*[:=]\s*(-?\d+(?:[.,]\d+)?)/gu; let m, n = 0; while ((m = re.exec(t))) { o[m[1].trim().replace(/\s+/g, "_")] = N(m[2]); n++; } const tek = sayi(t.replace(/^[^\d-]*?:\s*/, "")); if (!n && /^-?\d+(?:[.,]\d+)?(?:\s*[,;\t]\s*-?\d+(?:[.,]\d+)?)+$/.test(t)) t.split(/\s*[;\t]\s*|\s*,\s+|,(?=-?\d+\.)|(?<=\.\d+),/).forEach((x, i) => { const y = sayi(x); if (y !== null) o["değer" + (i + 1)] = y; }); if (n === 1 || (!n && tek !== null)) o.sayı = n ? Object.entries(o).find(([k]) => k !== "yazi" && k !== "satır")[1] : tek; if (o.sayı !== undefined) o.yazi = o.sayı; return o;
}
