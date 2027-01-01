// Dal: Jarvis'in dallı pencerelerle yazılan dili. Yazı ile resim aynı şeydir: satır = dal, "→" = kablo, sözcük = pencere.
//
//   dal "Günaydın"
//   saat 08:00 hafta içi → hava → söyle "Günaydın efendim. {hava}"
//   hava → eğer yağış > 40 → söyle "Şemsiyenizi alın."
//   değilse → söyle "Hava güzel."
//   r = proje Repulsor
//   r + malzeme titanyum → kapla → render
//
//  →  (ya da ->) sonraki pencereye kablo · +  birkaç pencere birden · ad = pencere: adını siz verirsiniz
//  satır başında yalnız adı yazılan pencere yukarıdaki aynı penceredir (verdiğiniz adlar her yerde) · {hava.derece} başka pencerenin değeri (noktalı kablo) · {girdi} gelen değer
//  """ … """ arasındaki çok satırlı yazı (kod) tek söz gibi okunur: uygulama "Zar" """<button>At</button>…"""
//  değilse → (koşul tutmazsa) · bitince → (tekrar bitince) · olmazsa → (önceki satırın son penceresi yapılamazsa) · # açıklama
//
// oku(yazı) → program · yaz(program) → yazı · denetle(program) → [{ satir, yazi, id, tur }] · hepsi saf mantık (Node testleri).

import { ifade, sade, tutucular, yakin, yollar } from "./deger.js";
import { TUR, alanDenetle, alanOku, alanYaz, kapiVar, onKapi, onerilen, tetikMi, turBul } from "./dugum.js";

const AD = /^[\p{L}_][\p{L}\p{N}_]*$/u, KAPI = { evet: "evet", hayır: "hayır", hayir: "hayır", değilse: "hayır", bitince: "bitince", hata: "hata", olmazsa: "hata", her: "her" };
const BAS = [[/^(?:değilse|degilse|yoksa|kapalıysa|kapanınca)$/iu, "hayır"], [/^(?:evetse|öyleyse|açıksa|açıkken)$/iu, "evet"], [/^(?:bitince|sonra)$/iu, "bitince"], [/^(?:olmazsa|hata|hata olursa)$/iu, "hata"]];
/** Her programda hazır duran değerler */
export const HAZIR = ["girdi", "saat", "tarih", "gün", "öğe", "sıra", "adres", "dal", "hafıza"];
/** Önüne kablo bağlanmayan başlangıç mı (sayaç hem başlatır hem kabloyla kurulur) */
export const basMi = (tur) => tetikMi(tur) && !TUR.get(tur)?.ara;

/** Tırnak ve süslü ayraç içine bakmadan böler; ayir(s, i) → ayracın uzunluğu ya da 0 */
function bol(s, ayir) {
  const out = []; let q = false, d = 0, b = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]; if (q) { if (c === "\\") i++; else if (c === '"' || c === "”") q = false; continue; } if (c === '"' || c === "“") { q = true; continue; } if (c === "{") { d++; continue; } if (c === "}") { d = Math.max(0, d - 1); continue; } if (d) continue;
    const n = ayir(s, i); if (n) { out.push(s.slice(b, i)); i += n - 1; b = i + 1; }
  }
  out.push(s.slice(b)); return out;
}
const OK = (s, i) => (s[i] === "→" || s[i] === "⇒" || s[i] === "➜" ? 1 : (s[i] === "-" || s[i] === "=") && s[i + 1] === ">" ? 2 : 0), YORUM = (s, i) => (s[i] === "#" && (i === 0 || /\s/.test(s[i - 1])) ? 1 : 0), ARTI = (s, i) => (s[i] === "+" && /\s/.test(s[i - 1] || "") && /\s/.test(s[i + 1] || "") ? 1 : 0);
const tirnakKapali = (s) => { let q = false; for (let i = 0; i < s.length; i++) { if (s[i] === "\\" && q) i++; else if (s[i] === '"') q = !q; } return !q; };

const BLOK = /"""([\s\S]*?)"""|'''([\s\S]*?)'''|```[a-z]*\n([\s\S]*?)\n[ \t]*```/g, YER_ = /\u0001(\d+)\u0002/g;
/** Çok satırlı yazılar yerine kısa bir im konur → { S: satırlar, no: satırların gerçek numarası, koy(v): imin yerine yazıyı koyar, acik: kapanmamış yazının satırı ya da 0 } */
function bloklar(metin) {
  const B = [], N = []; let t = metin.replace(BLOK, (_, a, b, c) => { const x = a ?? b ?? c; N.push(_.split("\n").length - 1); B.push(x.replace(/^[ \t]*\n/, "").replace(/\s+$/, "")); return `"\u0001${B.length - 1}\u0002"`; });
  const i = t.indexOf('"""'); if (i >= 0) t = t.slice(0, i); const S = t.split("\n"), no = []; let e = 0; for (const [j, l] of S.entries()) { no.push(j + 1 + e); for (const m of l.matchAll(YER_)) e += N[+m[1]]; }
  const bir = (v) => (typeof v === "string" ? v.replace(YER_, (_, n) => B[+n] ?? "") : v); return { S, no, acik: i >= 0 ? no.at(-1) : 0, koy: (v) => (Array.isArray(v) ? v.map(bir) : bir(v)) };
}

/** Yazı → { ad, acik, not, dugum: [{ id, tur, d, ham, satir, adli, x?, y? }], kablo: [{ a, k, b }], yorum, hata } */
export function oku(metin) {
  const p = { ad: "", acik: true, not: "", dugum: [], kablo: [], yorum: [], hata: [] }, M = bloklar(String(metin ?? "").replace(/\r\n?/g, "\n")), S = M.S, by = new Map(), adlar = new Set(), yer = new Map(), H = (satir, yazi, id = "") => { p.hata.push({ satir, yazi: yazi.replace(YER_, "kod"), id, tur: "hata" }); }; if (M.acik) H(M.acik, 'çok satırlı yazı kapanmamış: sonuna """ koyun');
  for (const l of S) for (const g of bol(bol(l, YORUM)[0], OK)) for (const x of bol(g, ARTI)) { const m = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*=(?!=)\s*\S/u.exec(x); if (m && !turIleBaslar(x, m[1])) adlar.add(sade(m[1])); }
  const yeniAd = (tur) => { const k = tur.replace(/\s+/g, "_"); let n = 1, id = k; while (by.has(sade(id)) || adlar.has(sade(id))) id = k + ++n; return id; };
  const kat = (a, k, b, satir) => { if (a === b) return H(satir, `“${a}” kendisine bağlanamaz`, a); if (!p.kablo.some((q) => q.a === a && q.k === k && q.b === b)) p.kablo.push({ a, k, b }); };
  const ulas = (a, b) => { const s = [a], g = new Set(s); while (s.length) { const x = s.pop(); if (x === b) return true; for (const q of p.kablo) if (q.a === x && !g.has(q.b)) { g.add(q.b); s.push(q.b); } } return false; };
  let son = null, sonKosul = "", sonDongu = "", sonTek = "", bekleyen = [];
  /** Bir pencere yazısı → { id, k } (k: çıkış) */
  const tek = (s, satir, solda, once) => {
    s = s.trim(); if (!s) { H(satir, "“→” ya da “+” yanında pencere yok"); return null; } let ad = "", m = /^([\p{L}_][\p{L}\p{N}_]*)\s*=(?!=)\s*(\S[\s\S]*)$/u.exec(s); if (m && !turIleBaslar(s, m[1])) { ad = m[1]; s = m[2].trim(); }
    if (!ad) {
      m = /^([\p{L}_][\p{L}\p{N}_ ]*?)(?:\.([\p{L}]+))?$/u.exec(s); const k = m && sade(m[1]).replace(/ /g, "_"), n = m && by.get(k);
      if (n && (solda || n.adli || m[2] || !yalinOlur(s))) { if (!m[2]) return { id: n.id, k: onKapi(n.tur) }; const q = KAPI[m[2].toLocaleLowerCase("tr")]; if (!q || !kapiVar(n.tur, q)) { H(satir, `“${n.id}” penceresinin “${m[2]}” çıkışı yok`, n.id); return null; } if (!solda) { H(satir, `“${s}” satırın yalnız başında yazılır`, n.id); return null; } return { id: n.id, k: q }; }
      if (m?.[2] && !turBul(s) && KAPI[m[2].toLocaleLowerCase("tr")]) { H(satir, `“${m[1]}” adlı bir pencere yok` + ((q) => (q ? ` — “${q}” mi demek istediniz?` : ""))(yakin(m[1], p.dugum.map((x) => x.id)))); return null; }
    }
    const t = turBul(s); if (!t) { const w = s.split(/\s+/)[0], q = onerilen(s) || yakin(w, [...by.values()].map((x) => x.id)); H(satir, `“${w}” diye bir pencere yok${q ? ` — “${q}” mi demek istediniz?` : ""}`); return null; }
    if (ad && by.has(sade(ad))) { H(satir, `“${ad}” adı iki kez verilmiş`); ad = ""; } if (ad && (HAZIR.includes(ad.toLocaleLowerCase("tr")) || BAS.some(([r]) => r.test(ad)))) { H(satir, `“${ad}” adı kullanılamaz; başka bir ad verin`); ad = ""; }
    const { d, H: h } = alanOku(t.tur, t.kalan), id = ad || yeniAd(t.tur), n = { id, tur: t.tur, d: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, M.koy(v)])), ham: M.koy(t.kalan), satir, adli: !!ad }; for (const x of h) H(satir, x, id); by.set(sade(id), n); p.dugum.push(n); for (const y of bekleyen) y.bag = id; bekleyen = [];
    if (TUR.get(t.tur).kapi.includes("evet")) sonKosul = id; if (TUR.get(t.tur).dongu) sonDongu = id; return { id, k: onKapi(t.tur) };
  };
  /** "a + b": artının sağı bir pencereye benzemiyorsa yazının parçasıdır (söyle Ali + Veli) */
  const parcalar = (g, satir) => {
    const L = bol(g, ARTI), out = [L[0]]; for (const x of L.slice(1)) { const s = x.trim(), t = turBul(out.at(-1).trim().replace(/^[\p{L}_][\p{L}\p{N}_]*\s*=\s*/u, "")), ifd = t && TUR.get(t.tur).alan.some((a) => a.tip === "ifade"), ad = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(s) && by.has(sade(s)), y = /^[\p{L}_][\p{L}\p{N}_]*\s*=(?!=)/u.test(s);
      if (!ifd && (turBul(s) || ad || y)) out.push(x); else { if (!ifd && t && !/["“]/.test(out.at(-1)) && onerilen(s) && t.tur !== "tuş") H(satir, `“${s.split(/\s+/)[0]}” diye bir pencere yok — “${onerilen(s)}” mi demek istediniz?`); out[out.length - 1] += "+" + x; } }
    return out;
  };
  S.forEach((l, i) => {
    const satir = M.no[i], y = bol(l, YORUM), s = y[0].trim();
    if (/^#:/.test(l.trim())) { for (const m of l.matchAll(/([\p{L}_][\p{L}\p{N}_]*)=(-?[\d.]+),(-?[\d.]+)/gu)) yer.set(sade(m[1]), [+m[2], +m[3]]); return; }
    if (y.length > 1) { const c = y.slice(1).join("#").trim(); if (c) { if (!s && !p.dugum.length && !p.yorum.length && !p.not) p.not = c; else { const q = { yazi: c, bag: "" }; p.yorum.push(q); if (!s) bekleyen.push(q); else q.satirda = satir; } } }
    if (!s) return; if (!tirnakKapali(s)) { H(satir, "tırnak kapanmamış"); return; }
    let m = /^dal(?=\s|["“]|$)\s*(?:["“]([^"”]*)["”]|([^"“→]*?))\s*(kapalı|kapali|açık|acik)?\s*$/iu.exec(s); if (m && !p.dugum.length) { p.ad = (m[1] ?? m[2] ?? "").trim(); p.acik = !/^kapal/i.test(m[3] || ""); if (!p.ad) H(satir, 'dalın adı yazılmamış: dal "Günaydın"'); return; }
    const G = bol(s, OK); let sol = null, bas = 0; if (G.length === 1 && !by.has(sade(s)) && !turBul(s) && BAS.some(([r]) => r.test(s))) { H(satir, `“${s}” tek başına olmaz: ${s} → söyle "…" gibi yazın`); return; }
    if (!G[0].trim()) { if (!son) { H(satir, "satır “→” ile başlıyor ama öncesinde pencere yok"); return; } sol = son; bas = 1; }
    else { const w = G[0].trim(), b = !by.has(sade(w)) && G.length > 1 && BAS.find(([r]) => r.test(w)); if (b) { const id = b[1] === "hata" ? sonTek : b[1] === "bitince" ? sonDongu : sonKosul; if (!id) { H(satir, `“${w}” neyin devamı? Öncesinde ${b[1] === "hata" ? "pencere" : b[1] === "bitince" ? "tekrar" : "koşul"} yok`); return; } sol = [{ id, k: b[1] }]; bas = 1; } }
    for (let g = bas; g < G.length; g++) {
      const L = parcalar(G[g], satir).map((x) => tek(x, satir, g === 0 && G.length > 1, sol)).filter(Boolean); if (!L.length) { sol = null; break; }
      if (sol) for (const a of sol) for (const b of L) { const n = by.get(sade(b.id)); if (basMi(n.tur)) { H(satir, `“${b.id}” dalı başlatır; önüne pencere bağlanmaz`, b.id); continue; } if (TUR.get(by.get(sade(a.id)).tur).son) { H(satir, `“${a.id}” dalı bitirir; ardına pencere bağlanmaz`, a.id); continue; } if (ulas(b.id, a.id)) { H(satir, `“${a.id} → ${b.id}” kablosu halka yapıyor; yinelemek için tekrar kullanın`, b.id); continue; } kat(a.id, a.k, b.id, satir); }
      sol = L;
    }
    if (sol) { son = sol; sonTek = sol.at(-1).id; }
  });
  for (const [k, [x, y]] of yer) { const n = by.get(k); if (n) { n.x = x; n.y = y; } }
  if (!p.dugum.length && !p.hata.length) H(1, "dal boş: en az bir pencere gerekir"); return p;
}
/** Tek başına yazılınca yeni pencere olabilen söz: "→ söyle", "→ render" (alanları boş kalabilir ya da gelen değerle dolar) */
export function yalinOlur(s) { const t = turBul(s); return !!t && !t.kalan && TUR.get(t.tur).alan.every((a) => a.ist || TUR.get(t.tur).girer === a.id); }
/** "saat = …" ad vermedir; "eğer x = 3", "ses = 3" ise türün kendi yazısıdır (bilinen tür + ifade alanı) */
function turIleBaslar(s, ad) { const t = turBul(s.trim()); return !!t && TUR.get(t.tur).alan.some((a) => a.tip === "ifade") && sade(ad) !== sade(t.tur) ? sade(s.trim()).startsWith(sade(t.tur)) : false; }

const adlar = (p) => new Map(p.dugum.map((x) => [sade(x.id), x.id]));
/** Pencerenin yazısında geçen başka pencereler → [{ a: kaynak kimliği, alan }] (noktalı kablolar). by: adlar(p), çok pencere için bir kez kurulur */
export function baglar(p, n, by = adlar(p)) {
  const t = TUR.get(n.tur), out = [], kat = (y, kesin) => { const [a, ...r] = String(y).split("."), id = by.get(sade(a)); if (id && id !== n.id && !(HAZIR.includes(a.toLocaleLowerCase("tr")) && !p.dugum.some((x) => x.id === a && x.adli))) out.push({ a: id, alan: r.join(".") }); else if (kesin) out.push({ a: "", ad: a, alan: r.join(".") }); };
  for (const a of t?.alan || []) { if (a.tip === "kod") continue; const v = n.d[a.id]; for (const s of Array.isArray(v) ? v : [v]) { if (s === undefined || s === "") continue; if (a.tip === "ifade") { try { for (const y of yollar(ifade(s))) kat(y.v, y.kesin); } catch { /* denetim söyler */ } } else if (a.tip !== "json") for (const y of tutucular(s)) kat(y, true); else for (const y of tutucular(s.replace(/\{\s*"/g, '"').replace(/\{\s*\}/g, ""))) kat(y, true); } }
  return out;
}
/** Bütün kablolar: sıra kabloları + yazıdaki {…} yerlerinden doğan veri kabloları (veri: true) */
export function kablolar(p) {
  const L = p.kablo.map((k) => ({ ...k, veri: false })), var_ = new Set(L.map((k) => `${k.a}|${k.b}`)), by = adlar(p); for (const n of p.dugum) for (const b of baglar(p, n, by)) { const k = `${b.a}|${n.id}`; if (b.a && !var_.has(k)) { var_.add(k); L.push({ a: b.a, k: "", b: n.id, veri: true, alan: b.alan }); } } return L;
}
const gelen = (p, id) => p.kablo.filter((k) => k.b === id), giden = (p, id) => p.kablo.filter((k) => k.a === id);
/** Türün verdiği alanlardan biri mi: "hava.sıcaklık" → "derece" (öbür adlarıyla) */
export const alanAdi = (tur, ad) => { const v = TUR.get(tur)?.ver || {}, s = sade(ad); return Object.keys(v).find((k) => sade(k) === s) || Object.keys(v).find((k) => v[k] && sade(v[k]) === s) || ""; };

/** Çalıştırmadan önce bütün yanlışlar: satır numarası ve açık söz. tur: "hata" (çalışmaz) | "uyari" */
export function denetle(p) {
  const H = [...p.hata], by = new Map(p.dugum.map((n) => [n.id, n])), sadeler = adlar(p), W = (n, yazi, tur = "hata") => H.push({ satir: n.satir || 0, yazi, id: n.id, tur });
  for (const n of p.dugum) {
    const t = TUR.get(n.tur); if (!t) { W(n, `“${n.tur}” diye bir pencere yok`); continue; } const G = gelen(p, n.id);
    for (const a of t.alan) { if ((n.d[a.id] === undefined || n.d[a.id] === "") && t.girer === a.id && G.length) continue; const e = alanDenetle(a, n.d[a.id]); if (e) W(n, `${n.id}: ${e}`); }
    if (basMi(n.tur) && G.length) W(n, `“${n.id}” dalı başlatır; önüne pencere bağlanmaz`);
    for (const b of baglar(p, n, sadeler)) {
      if (b.a) { const s = by.get(b.a), v = TUR.get(s.tur); if (b.alan && Object.keys(v.ver).length && !v.serbest && !alanAdi(s.tur, b.alan) && b.alan !== "yazi") { const q = yakin(b.alan, Object.keys(v.ver)); W(n, `${n.id}: “${b.a}” penceresinde “${b.alan}” değeri yok${q ? ` — “${q}” mi demek istediniz?` : ` (${Object.keys(v.ver).join(", ")})`}`, "uyari"); } continue; }
      const ad = b.ad.toLocaleLowerCase("tr"); if (HAZIR.includes(ad)) { if ((ad === "öğe" || ad === "sıra") && !dongude(p, n.id)) W(n, `${n.id}: {${b.ad}} yalnız tekrar ya da her biri içinde dolar`, "uyari"); continue; }
      const verir = (x) => alanAdi(by.get(x)?.tur, b.ad) || TUR.get(by.get(x)?.tur)?.serbest; if (G.some((k) => verir(k.a)) || ustler(p, n.id).some(verir)) continue; const q = yakin(b.ad, [...by.keys(), ...HAZIR]); W(n, `${n.id}: “${b.ad}” adlı bir pencere ya da değer yok${q ? ` — “${q}” mi demek istediniz?` : ""}`);
    }
    for (const a of t.alan) if (a.tip === "ifade" && n.d[a.id]) { let Y = []; try { Y = yollar(ifade(n.d[a.id])); } catch { /* yukarıda söylendi */ } for (const y of Y) if (!y.kesin && !by.has([...by.keys()].find((k) => sade(k) === sade(y.v.split(".")[0])) || "") && !HAZIR.includes(y.v.toLocaleLowerCase("tr"))) { const U = ustler(p, n.id).flatMap((x) => Object.entries(TUR.get(by.get(x)?.tur)?.ver || {}).flat()).filter(Boolean); if (U.some((u) => sade(u) === sade(y.v))) continue; const q = yakin(y.v, U); if (q) W(n, `${n.id}: “${y.v}” değeri yok — “${q}” mi demek istediniz?`, "uyari"); } }
    if (t.dongu && !giden(p, n.id).some((k) => k.k === "her")) W(n, `“${n.id}” ardından yinelenecek pencere yok`, "uyari");
  }
  for (const k of p.kablo) { const a = by.get(k.a); if (!a || !by.has(k.b)) { H.push({ satir: 0, yazi: "kopuk kablo", id: k.b, tur: "hata" }); continue; } if (!kapiVar(a.tur, k.k)) W(a, `“${a.id}” penceresinin “${k.k || "çıkış"}” çıkışı yok`); }
  if (halka(p)) H.push({ satir: 0, yazi: "kablolar halka yapıyor; yinelemek için tekrar kullanın", id: "", tur: "hata" });
  else { const d = kilitli(p); if (d) W(by.get(d), `“${d}” döngüsünün içiyle dışı birbirini bekliyor; içeride kullanılan pencereyi dışarıda ayrı yazın`); }
  return H.filter((x, i) => H.findIndex((y) => y.satir === x.satir && y.yazi === x.yazi) === i).sort((a, b) => (a.tur === b.tur ? a.satir - b.satir : a.tur === "hata" ? -1 : 1));
}
export const hataYazi = (H) => H.map((h) => `${h.satir ? `Satır ${h.satir}: ` : ""}${h.yazi}`).join("\n");
export function ustler(p, id) { const g = new Set(), s = [id]; while (s.length) { const x = s.pop(); for (const k of p.kablo) if (k.b === x && !g.has(k.a)) { g.add(k.a); s.push(k.a); } } return [...g]; }
function altlar(p, id, kapi) { const g = new Set(), s = p.kablo.filter((k) => k.a === id && (kapi === undefined || k.k === kapi)).map((k) => k.b); while (s.length) { const x = s.pop(); if (g.has(x)) continue; g.add(x); for (const k of p.kablo) if (k.a === x) s.push(k.b); } return g; }
/** Döngünün gövdesi: "her" çıkışından gidilen, "bitince"den gidilmeyen pencereler */
export function govde(p, id) { const b = altlar(p, id, "bitince"), h = altlar(p, id, "hata"); return new Set([...altlar(p, id, "her")].filter((x) => !b.has(x) && !h.has(x))); }
const dongude = (p, id) => p.dugum.some((n) => TUR.get(n.tur)?.dongu && govde(p, n.id).has(id));
/** Topolojik sıra (halkada kalanlar hariç); veri kabloları da sıraya girer */
export function sirala(p) {
  const K = kablolar(p), d = new Map(p.dugum.map((n) => [n.id, 0])), out = []; for (const k of K) if (d.has(k.b)) d.set(k.b, d.get(k.b) + 1); const q = p.dugum.filter((n) => !d.get(n.id)).map((n) => n.id), ix = new Map(p.dugum.map((n, i) => [n.id, i]));
  while (q.length) { q.sort((a, b) => ix.get(a) - ix.get(b)); const x = q.shift(); out.push(x); for (const k of K) if (k.a === x) { d.set(k.b, d.get(k.b) - 1); if (!d.get(k.b)) q.push(k.b); } } return out;
}
export const halka = (p) => sirala(p).length < p.dugum.length;
/** Döngü, gövdesiyle birlikte tek pencere sayılınca halka oluyor mu? (gövde dışarıdan bir şey beklerken dışarısı da döngüyü bekliyor) → döngünün kimliği */
export function kilitli(p) {
  const kap = new Map(); for (const n of p.dugum) if (TUR.get(n.tur)?.dongu) for (const x of govde(p, n.id)) if (!kap.has(x)) kap.set(x, n.id); const ust = (x) => { const g = new Set(); while (kap.has(x) && !g.has(x)) { g.add(x); x = kap.get(x); } return x; };
  const q = { dugum: p.dugum.filter((n) => !kap.has(n.id)), kablo: [] }; for (const k of kablolar(p)) { const a = ust(k.a), b = ust(k.b); if (a !== b && !q.kablo.some((y) => y.a === a && y.b === b)) q.kablo.push({ a, k: "", b }); }
  const d = new Map(q.dugum.map((n) => [n.id, 0])); for (const k of q.kablo) d.set(k.b, (d.get(k.b) || 0) + 1); const s = [...d].filter(([, n]) => !n).map(([x]) => x); let say = 0; while (s.length) { const x = s.pop(); say++; for (const k of q.kablo) if (k.a === x) { d.set(k.b, d.get(k.b) - 1); if (!d.get(k.b)) s.push(k.b); } }
  return say < d.size ? [...d].find(([x, n]) => n > 0 && TUR.get(p.dugum.find((y) => y.id === x)?.tur)?.dongu)?.[0] || "" : "";
}

/** Program → yazı. Her kablo bir kez yazılır; oku(yaz(p)) aynı pencereleri ve kabloları verir. */
export function yaz(p) {
  const by = new Map(p.dugum.map((n) => [n.id, n])), sira = [...sirala(p), ...p.dugum.map((n) => n.id)].filter((x, i, L) => L.indexOf(x) === i), K = p.kablo.filter((k) => by.has(k.a) && by.has(k.b)), kim = (k) => `${k.a}|${k.k}|${k.b}`;
  const kok = (tur) => tur.replace(/\s+/g, "_"), kaynaklar = (id) => K.filter((k) => k.b === id), ifadeli = (id) => TUR.get(by.get(id).tur)?.alan.some((a) => a.tip === "ifade"), on = (id) => onKapi(by.get(id).tur);
  /** Bir geçiş: adli = adı yazılacak pencereler → { L: satırlar, sira: tanımlanma sırası, atif: adıyla anılanlar } */
  const dok = (adli) => {
    const bitti = new Set(), yazili = new Set(), atif = new Set(), sagda = new Set(), basta = new Set(), L = [], oldu = new Set(); let sonKosul = "", sonDongu = "";
    const tanim = (id) => { const n = by.get(id), t = TUR.get(n.tur), a = alanYaz(n.tur, n.d); yazili.add(id); if (t?.kapi.includes("evet")) sonKosul = id; if (t?.dongu) sonDongu = id; return (adli.has(id) ? `${id} = ` : "") + n.tur + (a ? " " + a : ""); };
    const uc = (id, k) => { if (k === "hayır" && sonKosul === id) return "değilse"; if (k === "bitince" && sonDongu === id) return "bitince"; atif.add(id); return k === on(id) ? id : `${id}.${k}`; };
    const satirYap = (bas, kapi) => {
      let grup = [bas], s = ""; const parca = [], yaz1 = (ids, kk) => ids.map((id) => (yazili.has(id) ? uc(id, kk ?? on(id)) : tanim(id))).join(" + "), sonraki = (id, kk) => K.filter((q) => q.a === id && q.k === kk && !bitti.has(kim(q))).map((q) => q.b);
      // ilk pencereyle aynı yere giden başka kökler birlikte yazılır: "r + malzeme titanyum → kapla"
      let N = sonraki(bas, kapi ?? on(bas)); if (N.length === 1 && !yazili.has(bas) && !ifadeli(bas)) grup = [bas, ...new Set(kaynaklar(N[0]).filter((q) => q.a !== bas && !bitti.has(kim(q)) && q.k === on(q.a) && !yazili.has(q.a) && !kaynaklar(q.a).length && !ifadeli(q.a)).map((q) => q.a))];
      for (const id of grup) if (!yazili.has(id)) basta.add(id); parca.push(yaz1(grup, kapi)); let sol = grup.map((id) => ({ id, k: grup.length === 1 && kapi !== undefined ? kapi : on(id) }));
      for (let n = 0; n < 400; n++) {
        N = sonraki(sol[0].id, sol[0].k); if (sol.length > 1) N = N.filter((b) => sol.every((a) => K.some((q) => q.a === a.id && q.k === a.k && q.b === b && !bitti.has(kim(q))))).slice(0, 1); if (!N.length) break;
        // kardeşler: tek kaynağı bu olan, dalı burada biten pencereler yan yana yazılır
        if (N.length > 1 && !N.every((b) => !yazili.has(b) && kaynaklar(b).length === sol.length && !ifadeli(b) && !K.some((q) => q.a === b))) N = [N.find((b) => !yazili.has(b)) || N[0]];
        for (const a of sol) for (const b of N) bitti.add(kim({ a: a.id, k: a.k, b })); const eski = N.length === 1 && yazili.has(N[0]); if (eski) { atif.add(N[0]); sagda.add(N[0]); } parca.push(eski ? N[0] : yaz1(N)); sol = N.map((id) => ({ id, k: on(id) })); if (N.length > 1) break;
      }
      for (const x of parca) { const e = s ? " → " + x : x, b = s.slice(s.lastIndexOf("\n") + 1); s += s && b.length + e.length > 110 ? "\n  → " + x : e; } return s;      // uzun dal alt satıra "→" ile sarkar
    };
    const koy = (id, k) => { const once = new Set(yazili), s = satirYap(id, k); for (const y of p.yorum || []) if (y.bag && !oldu.has(y) && yazili.has(y.bag) && !once.has(y.bag)) { L.push("# " + y.yazi); oldu.add(y); } L.push(s); };
    for (const id of sira) { if (!yazili.has(id)) koy(id); for (let g = 0; g < 400; g++) { const q = K.find((x) => x.a === id && !bitti.has(kim(x))); if (!q) break; koy(id, q.k); } }
    for (const y of p.yorum || []) if (!oldu.has(y)) L.push("# " + y.yazi); return { L, sira: [...yazili], atif, sagda, basta };
  };
  const adli = new Set(p.dugum.filter((n) => n.adli).map((n) => n.id)), ilk = dok(adli), atif = ilk.atif; for (const n of p.dugum) for (const b of baglar(p, n)) if (b.a) atif.add(b.a); for (const n of p.dugum) if (Number.isFinite(n.x)) atif.add(n.id);
  // okununca kendiliğinden verilecek ad tutmuyorsa ve pencere adıyla anılıyorsa "ad = …" yazılır
  for (let e = true; e;) { e = false; const dolu = new Set(), sakli = new Set([...adli].map(sade)); for (const id of ilk.sira) { const n = by.get(id); if (!adli.has(id)) { const k = kok(n.tur); let i = 1, a = k; while (dolu.has(sade(a)) || sakli.has(sade(a))) a = k + ++i; if ((sade(a) !== sade(id) && atif.has(id)) || (ilk.sagda.has(id) && yalinOlur(id.replace(/_/g, " "))) || (!alanYaz(n.tur, n.d) && (((ilk.basta.has(id) || !yalinOlur(n.tur)) && dolu.has(sade(k))) || sakli.has(sade(k))))) { adli.add(id); e = true; break; } dolu.add(sade(a)); } else dolu.add(sade(id)); } }
  const son = dok(adli), Y = son.sira.map((id) => by.get(id)).filter((n) => Number.isFinite(n.x) && Number.isFinite(n.y)).map((n) => `${n.id}=${+n.x.toFixed(3)},${+n.y.toFixed(3)}`);
  return [`dal "${String(p.ad || "Adsız").replace(/["“”]/g, "'")}"${p.acik === false ? " kapalı" : ""}`, ...(p.not ? ["# " + p.not] : []), ...son.L, ...(Y.length ? ["#: " + Y.join(" ")] : [])].join("\n") + "\n";
}
