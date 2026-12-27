// Kurucunun Türkçe yardımcıları: istekteki sayılar, birimler, süreler; yazılan cümlelerdeki ekler.
// DOM gerektirmez (Node testlerinde de çalışır).

const MAP = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
const lower = (s) => String(s ?? "").replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
/** Küçük harf + sade Latin ("Işığı" → "isigi"). */
export const plain = (s) => lower(s).normalize("NFC").replace(/[çğıöşüâîû]/g, (c) => MAP[c]).normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** Kod ve LCD için büyük harf ("Çöp Kutusu" → "COP KUTUSU"). */
export const upper = (s) => plain(s).toUpperCase();
/** Türkçe büyük harf. */
export const upTR = (s) => String(s ?? "").replace(/i/g, "İ").toLocaleUpperCase("tr");
export const cap = (s) => { const t = String(s ?? ""); return t ? upTR(t[0]) + t.slice(1) : t; };

// ------------------------------------------------------------ sayılar
const ONES = { sıfır: 0, sifir: 0, bir: 1, iki: 2, üç: 3, uc: 3, dört: 4, dort: 4, beş: 5, bes: 5, altı: 6, alti: 6, yedi: 7, sekiz: 8, dokuz: 9 };
const TENS = { on: 10, yirmi: 20, otuz: 30, kırk: 40, kirk: 40, elli: 50, altmış: 60, altmis: 60, yetmiş: 70, yetmis: 70, seksen: 80, doksan: 90 };
const BIGS = { yüz: 100, yuz: 100, bin: 1000 }, HALF = { yarım: 0.5, yarim: 0.5, çeyrek: 0.25, ceyrek: 0.25 };
const UNIT = /^(?:(?:cm|mm|m|sn|dk|ms|gr|kg|led|tane|adet|kere|kez|defa)$|(?:santim|milim|metre|saniye|dakika|saat|derece|gram|kilo|ledli|gün|gun|hane|kanal|volt))/;
const isNum = (w) => w in ONES || w in TENS || w in BIGS || w in HALF;
/** Ek almış sayı sözcüğü → { n: "beş", ek: "in" } ("beşin", "otuzu", "sekizde"). "onu", "altına" gibi başka anlamı olanlar yalnız sayı dizisinin içinde kabul edilir. */
const numEk = (w) => { const m = /^(.+?)(n?[ıiuü]n|y?[ıiuü]|y?[ae]|[dt][ae]n?)$/.exec(w), b = m && (m[1] === "dörd" ? "dört" : m[1] === "dord" ? "dort" : m[1]); return b && isNum(b) ? { n: b, ek: m[2] } : null; };
/** Sayı sözcükleri → değer; geçersizse null. */
function numOf(ws) {
  let total = 0, cur = 0, any = false;
  for (const w of ws) {
    if (w in HALF) { total += HALF[w]; any = true; } else if (w in ONES) { cur += ONES[w]; any = true; } else if (w in TENS) { cur += TENS[w]; any = true; }
    else if (w in BIGS) { const b = BIGS[w]; if (b === 1000) { total += (cur || 1) * 1000; cur = 0; } else cur = (cur || 1) * b; any = true; } else if (w === "buçuk" || w === "bucuk") cur += 0.5; else return null;
  }
  return any ? total + cur : null;
}

/**
 * İstek → aranabilir metin: küçük harf, sade Latin, sayılar rakam, birimler ayrı sözcük; başı ve sonu boşluklu.
 * "Elimi 25cm'den yakına getirince" → " elimi 25 cm den yakina getirince "
 */
export function norm(text) {
  let s = " " + lower(String(text ?? "").normalize("NFC")) + " ";
  s = s.replace(/(\d{1,2})\s*[:.]\s*(\d{2})(?=\s*('|’)?\s*(de|da|te|ta|'de|'da|'te|'ta|\b))/g, (m, h, d, _q, ek) => (ek || /:/.test(m) ? ` ${+h}:${d} ` : m));
  s = s.replace(/%\s*(\d+)/g, " yüzde $1 ").replace(/(\d+)\s*%/g, " yüzde $1 ").replace(/°\s*c?\b|º\s*c?\b/g, " derece ").replace(/(\d+)\s*c\b/g, "$1 derece ");
  s = s.replace(/(\d)[.,](\d)/g, "$1·$2").replace(/([.;!?\n])/g, " . ").replace(/,/g, " , ").replace(/·/g, ".");
  s = s.replace(/(\d)([a-zçğıöşü])/g, "$1 $2").replace(/([a-zçğıöşü])(\d)/g, "$1 $2").replace(/['’`´"“”()[\]{}/\\_+*=<>|&-]/g, " ").replace(/[^a-z0-9çğıöşüâîû.,:\s]/g, " ");
  const w = s.split(/\s+/).filter(Boolean), out = [];
  for (let i = 0; i < w.length; i++) {
    let j = i; while (j < w.length && (isNum(w[j]) || (j > i && /^(buçuk|bucuk)$/.test(w[j])))) j++;
    // dizinin sonunda ya da "yüzde / saat" ardında ek almış sayı: "otuz beşin", "saat sekizde", "otuzu geçince"
    const e = numEk(w[j] || ""), pre = w[j - 1] || "";
    if (e && (j > i || /^(yüzde|yuzde|saat|saati)$/.test(pre) || (!/^(on|altı|alti|bir|bin|yüz|yuz)$/.test(e.n) && /^(geç|gec|aş|as(ınca|arsa)|bul|altın|altin|üst|ust|düş|dus|kadar)/.test(w[j + 1] || "")))) { const v = numOf([...w.slice(i, j), e.n]); if (v !== null) { out.push(String(v), e.ek); i = j; continue; } }
    if (j > i) {   // sayı sözcükleri: yalnız birimden önce, "yüzde"den sonra ya da birden çok sözcükse sayıdır ("bir lamba" sayı değildir)
      const run = w.slice(i, j), next = w[j] || "", v = numOf(run);
      if (v !== null && (UNIT.test(next) || w[i - 1] === "yüzde" || w[i - 1] === "yuzde" || (run.length > 1 && !(run[0] === "bir" && run.length === 2 && /^bin$/.test(run[1]) === false && !(run[1] in BIGS))))) { out.push(String(v)); i = j - 1; continue; }
      if (run.length === 1 || v === null) { out.push(w[i]); continue; }
      out.push(...run); i = j - 1; continue;
    }
    if (/^\d+(\.\d+)?$/.test(w[i]) && /^(buçuk|bucuk)$/.test(w[i + 1] || "")) { out.push(String(+w[i] + 0.5)); i++; continue; }
    out.push(w[i]);
  }
  return " " + plain(out.join(" ")) + " ";
}

/** Metindeki süreler: [{ at, end, ms }] ("3 saniye", "yarim dakika", "2 saat"). */
export function durations(s) {
  const out = [], K = { ms: 1, milisaniye: 1, sn: 1e3, saniye: 1e3, dk: 6e4, dakika: 6e4, saat: 36e5, gun: 864e5 };
  for (const m of s.matchAll(/ (\d+(?:\.\d+)?) (milisaniye|ms|saniye|sn|dakika|dk|saat|gun)(lik|luk|ligine|de|da|den|dan|ye|ya|yi|e|a|te|ta|ten|tan|nin|si|s?ini)?(?= )/g)) out.push({ at: m.index, end: m.index + m[0].length, ms: Math.round(m[1] * K[m[2]]) });
  return out;
}

// ------------------------------------------------------------ ekler ("28'i", "25'ten")
const LAST = { 0: "ı", 1: "i", 2: "i-", 3: "ü*", 4: "ü*", 5: "e*", 6: "ı-", 7: "i-", 8: "i", 9: "u", 10: "o", 20: "i-", 30: "u", 40: "ı*", 50: "i-", 60: "ı*", 70: "i*", 80: "e", 90: "a", 100: "ü", 1000: "i" };   // - ünlüyle biter, * sert ünsüzle biter
const tail = (n) => { n = Math.abs(Math.round(n)); return LAST[n === 0 ? 0 : n % 10 ? n % 10 : n % 100 ? n % 100 : n % 1000 ? 100 : 1000]; };
const four = (v) => ({ a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" })[v], two = (v) => ("aıou".includes(v) ? "a" : "e");
/** Sayıya ek: ek(28, "i") → "28'i", ek(25, "den") → "25'ten", ek(6, "e") → "6'ya". Ondalık sayılarda son basamağa bakılır. */
export function ek(n, k) {
  const s = String(n).replace(".", ","), t = tail(Number.isInteger(Number(n)) ? Number(n) : Number(String(n).split(".").pop())), v = t[0], open = t[1] === "-", hard = t[1] === "*";
  const x = { i: (open ? "y" : "") + four(v), in: (open ? "n" : "") + four(v) + "n", e: (open ? "y" : "") + two(v), de: (hard ? "t" : "d") + two(v), den: (hard ? "t" : "d") + two(v) + "n" }[k];
  return `${s}'${x}`;
}
/** Sözcüğe ek ("lamba","i" → "lambayı"; "kapak","i" → "kapağı"). Yalnız kurucunun kullandığı adlar için yeterlidir. */
export function ekle(word, k) {
  const w = String(word), v = w === "saat" ? "e" : [...w].reverse().find((c) => "aıoueiöü".includes(c)) || "e", open = "aıoueiöü".includes(w.at(-1)), hard = "fstkçşhp".includes(w.at(-1));
  const own = { şerit: "şerid", kilit: "kilid", renk: "reng" }[w];
  const soft = own && (k === "i" || k === "e") ? own : !open && (k === "i" || k === "e") && /(?:[aıoueiöü][^aıoueiöü]+[aıoueiöü]|r)[kçp]$/.test(w) ? w.slice(0, -1) + { k: "ğ", ç: "c", p: "b" }[w.at(-1)] : w;
  return { i: soft + (open ? "y" : "") + four(v), e: soft + (open ? "y" : "") + two(v), de: w + (hard ? "t" : "d") + two(v), den: w + (hard ? "t" : "d") + two(v) + "n" }[k] || w;
}
const pretty = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
/** Süre → söz ("5 saniye", "1 dakika 30 saniye"). */
export function sure(ms) {
  if (ms < 1000) return ms === 500 ? "yarım saniye" : `${pretty(ms / 1000)} saniye`;
  if (ms < 6e4) return `${pretty(ms / 1000)} saniye`;
  const out = [], h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4), s = Math.round((ms % 6e4) / 1000);
  if (h) out.push(`${h} saat`); if (m) out.push(`${m} dakika`); if (s && !h) out.push(`${s} saniye`);
  return out.join(" ");
}
