// Dal dilinin pencereleri (düğüm türleri): adı, yazılışı, alanları, çıkışları ve çalışınca yaptığı gerçek iş.
// İş, bulunduğu cihazın verdiği köprüyle (h) yapılır: h.arac = Jarvis'in araçları, h.ekran = ekran komutları, h.soyle = ses… (dal/kopru.js)
// Yeni bir yetenek eklemek için tabloya bir satır yeter: dil, ekran ve yapay zekâ onu kendiliğinden tanır.

import { ifade, kucuk, saatOku, saatYaz, sade, sayi, sayiYaz, sure, sureYaz, tarihOku, yakin, yazi, dogru, doldur, hesap } from "./deger.js";
import { BOY, RENK, aralikOku, degerBul, listeYap, parcaOku, parcaYaz, seriYap, sinirOku, tabloYap, yolBul } from "./parca.js";
import { parseSearch, parseWeather } from "../os-director.js";

export const GRUP = { tetik: "TETİK", panel: "PANEL", veri: "VERİ", akil: "AKIL", akis: "AKIŞ", proje: "PROJE", eylem: "EYLEM" };

/** Gerçek malzeme değerleri (tipik katalog): yoğunluk g/cm³ · erime °C · çekme dayanımı MPa · ısı iletkenliği W/mK · esneklik GPa */
export const MALZEME = [
  { ad: "Titanyum", soz: "titanyum", sinif: "Ti-6Al-4V", y: 4.43, e: 1630, d: 950, i: 6.7, g: 114 }, { ad: "Altın", soz: "altın", sinif: "24 ayar", y: 19.32, e: 1064, d: 120, i: 318, g: 79 }, { ad: "Gümüş", soz: "gümüş", sinif: "999", y: 10.49, e: 962, d: 170, i: 429, g: 83 },
  { ad: "Çelik", soz: "çelik", sinif: "AISI 304", y: 8, e: 1425, d: 515, i: 16.2, g: 193 }, { ad: "Alüminyum", soz: "alüminyum", sinif: "6061-T6", y: 2.7, e: 617, d: 310, i: 167, g: 69 }, { ad: "Bakır", soz: "bakır", sinif: "Cu-ETP", y: 8.96, e: 1085, d: 220, i: 398, g: 117 },
  { ad: "Bronz", soz: "bronz", sinif: "CuSn8", y: 8.8, e: 950, d: 380, i: 62, g: 110 }, { ad: "Pirinç", soz: "pirinç", sinif: "CuZn37", y: 8.44, e: 910, d: 330, i: 120, g: 110 }, { ad: "Krom", soz: "krom", sinif: "Cr", y: 7.19, e: 1907, d: 280, i: 94, g: 279 },
  { ad: "Karbon fiber", soz: "karbon", sinif: "epoksi, dokuma", y: 1.55, e: 0, d: 600, i: 5, g: 70 }, { ad: "Plastik", soz: "plastik", sinif: "PLA", y: 1.24, e: 155, d: 55, i: 0.13, g: 3.5 },
  { ad: "Altın-titanyum", soz: "altın titanyum", sinif: "Ti-6Al-4V, TiN kaplı", y: 4.43, e: 1630, d: 950, i: 6.7, g: 114, birlesik: true },   // titanyum gövde, üstünde altın renkli sert titanyum nitrür
];
/** Sözde geçen ilk malzeme; aynı yerde iki ad varsa uzunu ("altın titanyum", altın değil) */
export const malzemeBul = (s) => { const t = " " + sade(s).replace(/-/g, " ").replace(/\s+/g, " ") + " ", yer = (m) => t.indexOf(" " + sade(m.soz)); return MALZEME.filter((m) => yer(m) >= 0).sort((a, b) => yer(a) - yer(b) || b.soz.length - a.soz.length)[0] || null; };

const hata = (s) => { throw new Error(s); };
const URL_RE = /^(?:https?:\/\/|www\.)\S+$|^[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|edu|gov|tr|co|app|ai|tv|me|info)(?:\/\S*)?$/i, YOL_RE = /[\\/]|\.[a-z0-9]{1,5}$/i;
/** Araç çağrısı: araç bu cihazda yoksa açık söz, sonuç olumsuzsa hata. */
async function arac(c, ad, args, { yok = "" } = {}) {
  if (!c.h.var(ad)) hata(yok || (c.h.yer === "telefon" ? "Bunun için bilgisayardaki Jarvis bağlı olmalı" : `“${ad}” aracı bu bilgisayarda yok`));
  const r = await c.h.arac(ad, args, { signal: c.signal, note: c.not }), t = String(r?.text ?? "").trim(); if (!r?.ok) hata(t.replace(/^HATA:\s*/i, "").split("\n")[0].slice(0, 240) || "yapılamadı"); return t;
}
const ilk = (c, ...adlar) => adlar.find((a) => c.h.var(a)) || adlar[0], g0 = (c) => yazi(c.girdi?.yazi ?? ""), kisa = (s, n = 160) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const liste = (v) => (Array.isArray(v?.liste) ? v.liste : yazi(v?.yazi ?? v).split(/\n+/).map((s) => s.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim()).filter(Boolean)), ekle = (s, c) => { const g = g0(c); return g && !/\{/.test(c.ham || "") ? `${s}\n\nGirdi:\n${g}` : s; };
/** Koddan ya da araçtan dönen değer → pencerenin değeri: nesnenin her alanı {ad} ile kullanılır */
export function sonucDeger(v) {
  if (v === undefined || v === null) return { yazi: "" }; if (typeof v === "number") return { yazi: v, sayı: v }; if (typeof v === "boolean") return { yazi: v ? "evet" : "hayır" }; if (typeof v !== "object") return { yazi: String(v) };
  if (Array.isArray(v)) return { yazi: v.map((x) => (x && typeof x === "object" ? Object.values(x).join(" | ") : yazi(x))).join("\n"), liste: v.map((x) => (x && typeof x === "object" ? Object.values(x).join(" | ") : x)), sayı: v.length, veri: v };
  const { kapi, pano, ...x } = v, duz = Object.entries(x).filter(([, y]) => y !== null && typeof y !== "object"); return { ...x, yazi: x.yazi ?? x.metin ?? x.sonuc ?? x.sonuç ?? duz.map(([k, y]) => `${k.replace(/_/g, " ")}: ${yazi(y)}`).join(", "), veri: x };
}
const gorunum = (mode, ok) => async (d, c) => { const t = await c.h.ekran({ action: "project_view", mode }); return { yazi: ok || t }; };
const okuAra = (t) => { const L = parseSearch(t).map((x) => x.label); return { yazi: t, ...(L.length ? { liste: L, sayı: L.length, ilk: L[0] } : {}) }; };

// alan: [kimlik, etiket, tip, { ist: isteğe bağlı, sec: [[değer, kök düzeni]], on: ön değer }]
//  tip: metin (hep tırnaklı) · ad (yalın yazılabilir) · sayi · sure · zaman · saat · tarih · ifade · json · secim · liste · deger ({…} yerleri, sayı, işlem) · aralik (0-100) · sinir (>90)
//       kod (çok satırlı, """ … """ arasında; içindeki {…} yerleri dokunulmadan kalır)
//  türün okur/yazar işlevi varsa satırını kendisi okur (panel parçaları: dal/parca.js)
const D = [];
const T = (tur, grup, ad, alan, bilgi, ornek, kos, o = {}) => D.push({ tur, grup, ad, alan: alan.map(([id, etiket, tip = "ad", x = {}]) => ({ id, etiket, tip, ...x })), bilgi, ornek, kos, soz: [], kapi: [""], ver: {}, sure: 120e3, ...o });

// ---------------------------------------------------------------- TETİK: dalı başlatan pencereler (hep en başta durur)
T("başla", "tetik", "BAŞLAT", [], "Dal elle ya da adı söylenince başlar", "başla", null, { soz: ["başlat"] });
T("saat", "tetik", "SAAT", [["zaman", "Saat ve günler", "saat"]], "Her gün ya da seçilen günlerde bu saatte başlar (pzt sal çar per cum cmt paz, hafta içi, hafta sonu)", "saat 08:00 hafta içi", null, { soz: ["saatinde"] });
T("tarih", "tetik", "TARİH", [["zaman", "Gün ve saat", "tarih"]], "Bu gün ve saatte bir kez başlar, sonra dal kapanır", "tarih 2027-01-01 08:00", null, { birkez: true });
T("her", "tetik", "DÜZENLİ", [["süre", "Kaç dakikada bir", "sure"]], "Bu aralıkla yeniden başlar (en az 1 dakika)", "her 30 dk", null);
T("söz", "tetik", "SÖZ", [["sözler", "Söylenecek söz", "liste"]], "Kullanıcı bu sözlerden birini söyleyince ya da yazınca başlar", 'söz "film modu" "sinema zamanı"', null, { soz: ["deyince"] });
T("açılınca", "tetik", "AÇILIŞ", [], "Jarvis açılınca başlar", "açılınca", null, { soz: ["açılışta"] });
T("dönünce", "tetik", "DÖNÜŞ", [["süre", "En az ne kadar uzak kalınca", "sure", { ist: true }]], "Kullanıcı ara verip geri dönünce başlar", "dönünce 20 dk", null, { soz: ["gelince"] });
T("boşta", "tetik", "BOŞTA", [["süre", "Ne kadar süre dokunulmayınca", "sure"]], "Bu süre boyunca kullanılmayınca bir kez başlar", "boşta 15 dk", null);
export const OLAY = [["proje bitti", "proje(?!.*(olmad|yapılamad))"], ["görev olmadı", "(?:görev|iş).*(?:olmad|yapılamad|hata)"], ["görev bitti", "görev|iş "], ["pil azaldı", "pil|batarya"], ["şarj çıktı", "şarj.*(?:çık|çek|kes)|priz.*(?:çık|çek)"], ["şarj takıldı", "şarj|priz"], ["internet gitti", "internet.*(?:git|kop|kes)"], ["internet geldi", "internet"], ["pc bağlandı", "pc|bilgisayar"]];
T("olay", "tetik", "OLAY", [["olay", "Olay", "secim", { sec: OLAY }], ["eşik", "Pil yüzdesi", "sayi", { ist: true }]], "Bir olay olunca başlar: proje bitti, görev bitti, görev olmadı, pil azaldı 20, şarj takıldı, şarj çıktı, internet geldi, internet gitti, pc bağlandı", "olay proje bitti", null);

T("seri", "tetik", "KART VERİSİ", [["ad", "Değerin adı", "ad", { ist: true }], ["port", "Port", "ad", { ist: true }], ["hız", "Hız (baud)", "sayi", { ist: true }]], "Karttan (Arduino, ESP32) yeni satır gelince başlar; panel açıkken. “sıcaklık: 23.4”, a=1 b=2 ya da JSON satırlarındaki değerler adıyla kullanılır", 'seri "sıcaklık"', null, { soz: ["karttan gelen", "kart verisi"], ver: { sayı: "", satır: "" }, serbest: true });

// ---------------------------------------------------------------- PANEL: programın ekrandaki canlı penceresi. Girişler (dokun) dalı başlatır, çıkışlar değeri gösterir
const PARCA = (o) => ({ okur: (s, t) => parcaOku(s, t, o), yazar: (d, t) => parcaYaz(d, t, o) }), GIR = PARCA({ giris: true }), CIK = PARCA({}), YAZ = PARCA({ yazili: true }), A_ = ["ad", "Yazısı", "ad", { ist: true }], D_ = ["değer", "Değer", "deger", { ist: true }], R_ = ["renk", "Renk", "secim", { ist: true, sec: RENK }], B_ = ["boy", "Boy", "secim", { ist: true, sec: BOY }], BR = ["birim", "Birim", "ad", { ist: true }], AR = ["aralık", "Aralık", "aralik", { ist: true }], U_ = ["uyarı", "Uyarı sınırı", "sinir", { ist: true }];
/** Ad + değer satırları: "sakla hedef 8", "ekle alışveriş {girdi}", "döviz bitcoin dolar" */
const ADLI = { okur: (s, t) => { const m = /^(?:"([^"]*)"|“([^”]*)”|([\p{L}_][\p{L}\p{N}_]*))\s*(?:=\s*)?([\s\S]*)$/u.exec(s); if (!m) return { d: {}, H: [`“${kisa(s, 24)}” bir ad değil`] }; const v = m[4].trim(), q = /^(?:"((?:[^"\\]|\\.)*)"|“([^”]*)”)$/u.exec(v), b = t.alan[1]; if (v && !b) return { d: { ad: m[1] ?? m[2] ?? m[3] }, H: [`“${kisa(v, 24)}” fazla`] }; return { d: { ad: m[1] ?? m[2] ?? m[3], ...(v ? { [b.id]: q ? coz(q[1] ?? q[2]) : v } : {}) }, H: [] }; },
  yazar: (d, t) => { const ad = String(d.ad ?? ""), b = t.alan[1], v = b ? d[b.id] : undefined; return [/^[\p{L}_][\p{L}\p{N}_]*$/u.test(ad) ? ad : kac(ad), ...(v === undefined || v === "" ? [] : [/^(?:\{[^{}]*\}|-?\d+(?:[.,]\d+)?)(?:\s*[-+*/]\s*(?:\{[^{}]*\}|\d+(?:[.,]\d+)?))*$/u.test(String(v)) ? String(v) : kac(v)])].join(" "); } };
/** Giriş parçası: kullanıcı dokununca dalı başlatır */
const G = (tur, ad, alan, bilgi, ornek, o = {}) => T(tur, "panel", ad, alan, bilgi, ornek, null, { dokun: true, ...GIR, ...o });
G("düğme", "DÜĞME", [["ad", "Yazısı", "ad"], R_, B_], "Basınca ardındakileri yapar", 'düğme "Film modu"', { soz: ["buton", "dugme"] });
G("sürgü", "SÜRGÜ", [["ad", "Yazısı", "ad"], AR, ["adım", "Adım", "sayi", { ist: true }], BR, R_, B_], "Sürükleyince değeri ({girdi}) ardındakilere verir; ses ve parlaklığa bağlıysa gerçek düzeyi gösterir", 'sürgü "Ses" 0-100', { soz: ["kaydırıcı", "slider"], ver: { sayı: "", yüzde: "" } });
G("anahtar", "ANAHTAR", [["ad", "Yazısı", "ad"], ["başta", "Başta", "secim", { ist: true, sec: [["açık", "açık"], ["kapalı", "kapalı"]] }], R_, B_], "Açılınca evet, kapanınca hayır (değilse) yolundan gider", 'anahtar "Karanlık mod"', { soz: ["şalter"], kapi: ["evet", "hayır"], ver: { açık: "" } });
G("kutu", "YAZI KUTUSU", [["ad", "Yazısı", "ad"], ["ipucu", "İçindeki ipucu", "ad", { ist: true }], B_], "Yazılan söz ({girdi}) Enter ile ardındakilere gider", 'kutu "Şehir"', { soz: ["yazı kutusu", "giriş kutusu"] });
G("seçim", "SEÇİM", [["ad", "Yazısı", "ad", { ist: true }], ["seçenekler", "Seçenekler", "liste"], R_, B_], "Seçeneklerden biri seçilince onu ({girdi}) ardındakilere verir", 'seçim "Oda" Salon | Mutfak | Yatak odası', { soz: ["secim"], ver: { sıra: "" } });
G("renk", "RENK", [["ad", "Yazısı", "ad"], B_], "Seçilen rengi verir: {girdi} = #ff8800, {kırmızı} {yeşil} {mavi} = 0-255", 'renk "Şerit"', { soz: ["renk seç"], ver: { kırmızı: "", yeşil: "", mavi: "" } });
G("sayaç", "SAYAÇ", [["ad", "Yazısı", "ad"], ["süre", "Süre", "sure"], R_, B_], "Geri sayar; süre dolunca ardındakiler çalışır. Önüne kablo bağlanırsa akım gelince kendiliğinden başlar", 'sayaç "Çay" 5 dk', { soz: ["geri sayım"], ara: true });
/** Çıkış parçası: değeri panelde gösterir, geleni olduğu gibi sonrakine verir */
const C = (tur, ad, alan, bilgi, ornek, fn, o = {}) => T(tur, "panel", ad, alan, bilgi, ornek, async (d, c) => { const { kapi, pano, ...g } = c.girdi || {}, p = await fn(d.değer, g, d, c); return { ...g, yazi: g.yazi ?? yazi(p.v ?? p.metin ?? ""), pano: p }; }, { goster: true, ...CIK, ...o });
/** Sayı gösteren parçanın değeri; yazılmamışsa gelen değer ya da gelenin ilk sayısı (hava → derece) */
const sayilik = (v, g) => { const x = v === undefined ? g.sayı ?? g.yazi : v; let n = sayi(x), alan = ""; if (n === null && v === undefined) { const e = Object.entries(g).find(([k, y]) => k !== "yazi" && typeof y === "number"); if (e) [alan, n] = e; } return { v: n, metin: n === null ? yazi(x) : "", ...(alan ? { alan } : {}) }; };
C("gösterge", "GÖSTERGE", [A_, D_, AR, BR, U_, R_, B_], "Yuvarlak gösterge; değer yazılmazsa geleni gösterir", 'gösterge "İşlemci" {işlemci} 0-100 %', (v, g) => sayilik(v, g), { soz: ["ibre"] });
C("çubuk", "ÇUBUK", [A_, D_, AR, BR, U_, R_, B_], "Dolan çubuk", 'çubuk "Disk" {disk} 0-100 %', (v, g) => sayilik(v, g), { soz: ["doluluk"] });
C("sayı", "SAYI", [A_, D_, BR, U_, R_, B_], "Büyük sayı ya da söz", 'sayı "Bugün" {hafıza.su} bardak', (v, g) => sayilik(v, g), { soz: ["sayi"] });
C("grafik", "GRAFİK", [A_, D_, AR, BR, U_, R_, B_], "Değerin zamanla değişimi; değer listeyse çubuklar", 'grafik "İşlemci" {işlemci} 0-100 %', (v, g) => { const s = seriYap(v === undefined ? g.veri ?? g.liste : v); return s ? { seri: s } : sayilik(v, g); });
C("yazı", "YAZI", [A_, ["değer", "Yazı", "deger", { ist: true }], R_, B_], "Yazı gösterir", 'yazı "Hava" "{hava}"', (v, g) => ({ metin: yazi(v === undefined ? g.yazi : v).slice(0, 6000) }), { ...YAZ, soz: ["metin"] });
C("liste", "LİSTE", [A_, D_, R_, B_], "Satır satır liste", 'liste "Haberler" {haber.liste}', (v, g) => ({ liste: listeYap(v === undefined ? g.liste ?? g.veri ?? g.yazi : v).slice(0, 80).map((x) => yazi(x).slice(0, 300)) }), YAZ);
C("tablo", "TABLO", [A_, D_, B_], "Tablo: “a | b” satırları ya da getirilen veri", 'tablo "Kurlar" {getir.rates}', (v, g) => tabloYap(v === undefined ? g.veri ?? g.liste ?? g.yazi : v), YAZ);
C("resim", "RESİM", [A_, ["değer", "Adres ya da ne", "deger", { ist: true }], B_], "Resim: internet adresi, kameranın adresi ya da aranacak söz", 'resim "Kapı" "http://192.168.1.60/resim.jpg"', (v, g) => ({ resim: yazi(v === undefined ? g.yazi : v).trim().slice(0, 2000) }), { ...YAZ, soz: ["görsel"] });
C("ışık", "IŞIK", [A_, D_, R_, B_], "Durum ışığı: akım gelince yanar; değer yazılırsa ona göre yanar söner", 'ışık "Yük" kırmızı', (v) => ({ acik: v === undefined ? true : dogru(v) }), { soz: ["lamba", "led"] });
C("yapılacaklar", "YAPILACAKLAR", [A_, B_], "İşaretlenen, eklenip silinen kalıcı liste; önüne kutu bağlanırsa yazılanı ekler", 'yapılacaklar "Alışveriş"', async (_, g, d, c) => { const t = yazi(g.yazi).trim(); if (t) await c.h.hafiza.ekle(d.ad || "yapılacaklar", t); return { ad: d.ad || "yapılacaklar" }; }, { soz: ["yapılacak listesi"], kendi: true });
C("notlar", "NOTLAR", [A_, B_], "Yazıp bırakılan kalıcı not kâğıdı; önüne kablo bağlanırsa geleni ekler", 'notlar "Notlarım"', async (_, g, d, c) => { const t = yazi(g.yazi).trim(), k = d.ad || "notlar"; if (t) await c.h.hafiza.yaz(k, [yazi(c.h.hafiza.al(k)).trim(), t].filter(Boolean).join("\n")); return { ad: k }; }, { soz: ["not defteri"], kendi: true });
T("bölüm", "panel", "BÖLÜM", [["ad", "Başlığı", "ad"]], "Panelde yeni bölüm başlatır: altındaki parçalar bu başlığın altında durur", 'bölüm "Ses ve ekran"', async (d, c) => ({ ...(c.girdi || {}), yazi: c.girdi?.yazi ?? "" }), { yerlesim: true, ...GIR });

T("uygulama", "panel", "ARAÇ", [["ad", "Adı", "ad", { ist: true }], B_, ["kod", "Kodu (HTML, CSS, JavaScript)", "kod"]], "Kendi kodu olan çalışan pencere: hesaplayıcı, harita, çizim, ölçer, oyun… Önündeki kablodan gelen değeri alır, verdiği değeri ardındakilere gönderir", 'uygulama "Zar" """<button onclick="jarvis.gonder(1+Math.random()*6|0)">AT</button>"""', null, { dokun: true, ara: true, serbest: true, ver: { sayı: "", liste: "" } });

// ---------------------------------------------------------------- VERİ
T("hava", "veri", "HAVA", [["yer", "Yer", "ad", { ist: true }]], "Güncel hava; yer boşsa kayıtlı ev", "hava İstanbul", async (d, c) => {
  const w = await c.h.hava(d.yer || ""); if (w) { const p = w.wet ? 100 : Math.max(0, ...(w.hours || []).slice(0, 12).map((x) => x.p || 0)); return { yazi: `${w.place ? w.place + ": " : ""}${w.temp} derece, ${w.desc}${w.hi != null ? `, en yüksek ${w.hi}` : ""}${p >= 30 ? `, yağış olasılığı yüzde ${p}` : ""}`, derece: w.temp, hissedilen: w.feels, durum: w.desc, yağış: p, en_yüksek: w.hi, en_düşük: w.lo, rüzgar: w.wind, yer: w.place || d.yer || "", yarın: w.next ? `${w.next.hi} derece, ${w.next.desc}` : "" }; }
  if (!d.yer && !c.h.ev) hata("Hangi şehir? Ev konumu kayıtlı değil: hava İstanbul gibi yazın"); const t = await arac(c, "weather", { city: d.yer || c.h.ev }), p = parseWeather(t); if (!p) hata(kisa(t)); const y = p.days?.[0]?.rain;
  return { yazi: `${p.place}: ${sayiYaz(p.t)} derece, ${p.desc}`, derece: p.t, hissedilen: p.feels, durum: p.desc, nem: p.humidity, rüzgar: p.wind, en_yüksek: p.days?.[0]?.hi, en_düşük: p.days?.[0]?.lo, ...(y != null ? { yağış: y } : {}), yer: p.place };
}, { soz: ["hava durumu"], ver: { derece: "sıcaklık", durum: "", yağış: "yağmur", hissedilen: "", en_yüksek: "", en_düşük: "", rüzgar: "", nem: "", yarın: "", yer: "şehir" } });
T("ajanda", "veri", "AJANDA", [["gün", "Gün", "secim", { ist: true, sec: [["yarın", "yarın"], ["hepsi", "hepsi|tüm"], ["bugün", "bugün"]] }]], "Kurulu hatırlatmalar", "ajanda bugün", async (d, c) => {
  const a = await c.h.ajanda(), g = d.gün || "bugün", n = new Date(c.h.simdi()), s = (i) => new Date(n.getFullYear(), n.getMonth(), n.getDate() + i).getTime(), [x, y] = g === "bugün" ? [n.getTime(), s(1)] : g === "yarın" ? [s(1), s(2)] : [n.getTime(), Infinity];
  const L = a.filter((q) => q.at >= x && q.at < y).map((q) => `${new Date(q.at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} ${q.text}`); return { yazi: L.length ? L.join(", ") : `${g === "hepsi" ? "Kayıtlı" : g === "yarın" ? "Yarın için kayıtlı" : "Bugün için kayıtlı"} bir iş yok`, liste: L, sayı: L.length, ilk: L[0] || "" };
}, { soz: ["takvim", "hatırlatmalar"], ver: { sayı: "", ilk: "", liste: "" } });
T("haber", "veri", "HABER", [["konu", "Konu", "ad", { ist: true }]], "Güncel haber başlıkları", "haber teknoloji", async (d, c) => okuAra(await arac(c, "web_search", { query: `${d.konu || "Türkiye ve dünya"} son haberler bugün` })), { soz: ["haberler"], ver: { liste: "", sayı: "", ilk: "" }, sure: 90e3 });
T("ara", "veri", "ARAMA", [["soru", "Aranacak", "ad"]], "İnternette arar", "ara titanyum fiyatı", async (d, c) => okuAra(await arac(c, "web_search", { query: d.soru || g0(c) })), { soz: ["araştır", "internette ara"], ver: { liste: "", sayı: "", ilk: "" }, sure: 90e3, girer: "soru" });
T("oku", "veri", "OKU", [["kaynak", "Dosya ya da adres", "ad"]], "Dosya ya da web sayfası okur", "oku notlar.txt", async (d, c) => {
  const s = d.kaynak || g0(c), u = URL_RE.test(s), t = u ? await arac(c, ilk(c, "fetch_url", "read_url"), { url: /^https?:/i.test(s) ? s : "https://" + s }) : await arac(c, "read_file", { path: s }); return { yazi: t, liste: liste(t), sayı: liste(t).length, kaynak: s };
}, { soz: ["dosya oku", "sayfa oku"], ver: { liste: "", sayı: "", kaynak: "" }, girer: "kaynak" });
T("pano", "veri", "PANO", [], "Kopyalanmış son metin", "pano", async (d, c) => { const t = await c.h.pano(); if (!t) hata("Pano boş"); return { yazi: t, liste: liste(t) }; }, { soz: ["kopyalanan"], ver: { liste: "" } });
T("ekran", "veri", "EKRAN", [["soru", "Ekranda ne aransın", "ad", { ist: true }]], "Ekrandaki yazıyı okur; soru yazılırsa ekrana bakıp yanıtlar", "ekran", async (d, c) => { if (d.soru) return { yazi: await c.h.gorev(`Ekrana bak ve yalnız şu soruyu kısaca yanıtla: ${d.soru}`, { signal: c.signal, note: c.not }) }; const t = await arac(c, "read_screen_text", {}); return { yazi: t, liste: liste(t) }; }, { ver: { liste: "" }, sure: 180e3 });
T("sistem", "veri", "SİSTEM", [], "İşlemci, bellek, disk ve pil", "sistem", async (d, c) => {
  const s = await c.h.sistem(), b = s?.battery, y = [s?.cpu != null && `işlemci yüzde ${Math.round(s.cpu)}`, s?.ram != null && `bellek yüzde ${Math.round(s.ram)}`, s?.disk != null && `disk yüzde ${Math.round(s.disk)}`, b && `pil yüzde ${Math.round(b.percent)}`].filter(Boolean); if (!y.length) hata("Sistem bilgisi alınamadı");
  return { yazi: y.join(", "), işlemci: s.cpu ?? "", bellek: s.ram ?? "", disk: s.disk ?? "", pil: b ? Math.round(b.percent) : "", şarj: b ? !!b.plugged : "" };
}, { soz: ["bilgisayar durumu"], ver: { işlemci: "cpu", bellek: "ram", disk: "", pil: "batarya", şarj: "" } });
const prj = (p, ek) => ({ yazi: ek || p.ad, ad: p.ad, parça: p.parca, ölçü: p.olcu, hacim: p.hacim, kart: p.kart, adım: p.adim, tür: p.tur });
T("proje", "veri", "PROJE", [["ad", "Proje adı", "ad", { ist: true }]], "Projeyi sahneye açar; ad boşsa ekrandaki proje", 'proje Repulsor', async (d, c) => {
  const q = d.ad || ""; if (q) await c.h.ekran({ action: "project_open", target: q }); const p = await c.h.proje(); if (!p) hata("Ekranda proje yok"); return prj(p, `${p.ad}${p.parca ? `, ${p.parca} parça` : ""}`);
}, { soz: ["projeyi aç"], ver: { ad: "", parça: "", ölçü: "", hacim: "", kart: "", adım: "", tür: "" }, kanal: "proje", enaz: 1400 });
T("malzeme", "veri", "MALZEME", [["ad", "Malzeme", "ad"]], `Malzemenin gerçek değerleri: ${MALZEME.map((m) => m.soz).join(", ")}`, "malzeme titanyum", async (d, c) => {
  const s = d.ad || g0(c), m = malzemeBul(s); if (!m) hata(`“${s}” malzemesi bilinmiyor (${MALZEME.map((x) => x.soz).join(", ")})`);
  return { yazi: `${m.ad} (${m.sinif}): yoğunluk ${sayiYaz(m.y)} g/cm³${m.e ? `, ${m.e} derecede erir` : ""}, dayanım ${m.d} MPa`, malzeme: m.ad, sınıf: m.sinif, yoğunluk: m.y, erime: m.e || "", dayanım: m.d, iletkenlik: m.i, esneklik: m.g };
}, { ver: { malzeme: "", sınıf: "", yoğunluk: "", erime: "", dayanım: "", iletkenlik: "", esneklik: "" }, girer: "ad", enaz: 900 });
const PARA = { dolar: "USD", usd: "USD", avro: "EUR", euro: "EUR", eur: "EUR", sterlin: "GBP", pound: "GBP", frank: "CHF", yen: "JPY", yuan: "CNY", ruble: "RUB", manat: "AZN", riyal: "SAR", dinar: "KWD", leva: "BGN", kron: "SEK", won: "KRW", lira: "TRY", tl: "TRY", turk_lirasi: "TRY" }, KRIPTO = { bitcoin: "bitcoin", btc: "bitcoin", ethereum: "ethereum", eth: "ethereum", solana: "solana", sol: "solana", ripple: "ripple", xrp: "ripple", dogecoin: "dogecoin", doge: "dogecoin", bnb: "binancecoin", tether: "tether", avax: "avalanche-2", litecoin: "litecoin" };
T("döviz", "veri", "DÖVİZ", [["ad", "Para birimi ya da kripto para", "ad"], ["karşılık", "Hangi parayla (boşsa lira)", "ad", { ist: true }]], "Güncel kur: dolar, avro, sterlin, bitcoin, ethereum…", "döviz dolar", async (d, c) => {
  const k = (s) => sade(s).trim().replace(/ /g, "_"), ne = k(d.ad), kar = PARA[k(d.karşılık || "lira")] || String(d.karşılık || "").toUpperCase(), ad = (x) => ({ TRY: "lira", USD: "dolar", EUR: "avro", GBP: "sterlin" }[x] || x); let kur, t = "", kaynak;
  if (KRIPTO[ne]) { const v = (await c.h.getir(`https://api.coingecko.com/api/v3/simple/price?ids=${KRIPTO[ne]}&vs_currencies=${kar.toLowerCase()}&include_24hr_change=true`, { signal: c.signal })).veri, x = v?.[KRIPTO[ne]]; kur = x?.[kar.toLowerCase()]; t = x?.[kar.toLowerCase() + "_24h_change"]; kaynak = "CoinGecko"; }
  else { const b = PARA[ne] || (/^[a-z]{3}$/.test(ne) ? ne.toUpperCase() : hata(`“${d.ad}” bilinmiyor; dolar, avro, sterlin, bitcoin gibi yazın`)), v = (await c.h.getir(`https://open.er-api.com/v6/latest/${b}`, { signal: c.signal })).veri; kur = v?.rates?.[kar]; kaynak = "ExchangeRate-API"; }
  if (!Number.isFinite(kur)) hata("Kur alınamadı"); kur = +(kur >= 100 ? kur.toFixed(2) : kur >= 1 ? kur.toFixed(3) : kur.toPrecision(4)); return { yazi: `1 ${d.ad} = ${sayiYaz(kur)} ${ad(kar)}`, kur, ...(Number.isFinite(t) ? { değişim: +t.toFixed(2) } : {}), birim: ad(kar), kaynak };
}, { soz: ["kur", "kripto"], ver: { kur: "fiyat", değişim: "", birim: "", kaynak: "" }, sure: 30e3, ...ADLI });
T("getir", "veri", "GETİR", [["adres", "Adres (API, cihaz)", "metin"], ["yol", "İçindeki değer", "ad", { ist: true }]], "İnternetten ya da evdeki cihazdan (ESP32…) veri getirir; JSON içindeki her değer {getir.rates.TRY} gibi kullanılır", 'getir "https://open.er-api.com/v6/latest/USD" rates.TRY', async (d, c) => {
  const u = /^https?:\/\//i.test(d.adres) ? d.adres : (/^(?:\d+\.){3}\d+|\.local\b|^localhost/i.test(d.adres) ? "http://" : "https://") + d.adres, r = await c.h.getir(u, { signal: c.signal }); let v = r.veri; if (d.yol) { if (v === undefined) hata("Gelen yanıt JSON değil"); v = yolBul(v, d.yol); if (v === undefined) hata(`Yanıtta “${d.yol}” yok`); }
  const L = Array.isArray(v) ? v : null; return { yazi: v === undefined ? r.metin : v !== null && typeof v === "object" ? JSON.stringify(v).slice(0, 20000) : v, ...(v !== undefined ? { veri: v } : {}), ...(L ? { liste: L.map(yazi), sayı: L.length } : { liste: listeYap(v === undefined ? r.metin : v).slice(0, 200) }) };
}, { soz: ["api", "veri getir"], serbest: true, sure: 40e3, okur: (s, t) => { const m = /^(?:"((?:[^"\\]|\\.)*)"|“([^”]*)”|(\S+))\s*([\s\S]*)$/u.exec(s); return m ? { d: { adres: m[1] ?? m[2] ?? m[3], ...(m[4].trim() ? { yol: m[4].trim().replace(/^yol\s*=\s*/, "").replace(/^["“]|["”]$/g, "") } : {}) }, H: [] } : { d: {}, H: [] }; } });
T("çalan", "veri", "ÇALAN", [], "Bilgisayarda çalan şarkı ya da video", "çalan", async (d, c) => { const m = (await c.h.durum(["calan"])).calan; if (!m) return { yazi: "Çalan bir şey yok", şarkı: "", sanatçı: "", çalıyor: false }; return { yazi: [m.ad, m.sanatci].filter(Boolean).join(" · "), şarkı: m.ad || "", sanatçı: m.sanatci || "", çalıyor: !!m.caliyor, ...(m.toplam ? { yüzde: Math.round((m.sn / m.toplam) * 100) } : {}) }; }, { soz: ["çalan şarkı", "ne çalıyor"], ver: { şarkı: "ad", sanatçı: "", çalıyor: "", yüzde: "" } });
T("hafıza", "veri", "HAFIZA", [["ad", "Saklanan değerin adı", "ad"]], "sakla, artır, ekle ile saklanan değer; yazı içinde {hafıza.su} gibi de kullanılır", "hafıza su", async (d, c) => { const v = c.h.hafiza.al(d.ad), L = Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? x.m ?? yazi(x) : x)) : null; return { yazi: L ? L.map(yazi).join("\n") : v ?? "", ...(L ? { liste: L.map(yazi), sayı: L.length } : sayi(v) !== null ? { sayı: sayi(v) } : {}) }; }, { soz: ["hatırla"], ver: { liste: "", sayı: "" } });
T("konum", "veri", "KONUM", [], "Bulunulan yer", "konum", async (d, c) => ({ yazi: await arac(c, "where_am_i", {}) }));
T("sor", "veri", "SORU", [["soru", "Kullanıcıya soru", "metin"]], "Kullanıcıya sorar ve yanıtını bekler", 'sor "Hangi rengi istersiniz?"', async (d, c) => { const a = await c.h.sor(d.soru, { signal: c.signal }); if (!a) hata("Yanıt gelmedi"); return { yazi: a, evet: /^(evet|olur|tamam|tabii|aynen|onayl|elbette|hı hı|peki)/i.test(kucuk(a)) }; }, { ver: { evet: "" }, kanal: "ses", sure: 300e3 });
T("değer", "veri", "DEĞER", [["değer", "Değer", "ad"]], "Sabit bir yazı ya da sayı", "değer 30", async (d) => { const n = sayi(d.değer); return { yazi: n ?? d.değer, liste: liste(d.değer) }; }, { ver: { liste: "" } });
T("kod", "veri", "KOD", [["kod", "JavaScript", "kod"]], "JavaScript ile hesap: girdi gelen değerdir, return ile dönen sonrakine gider", 'kod """return girdi.split(" ").length"""', async (d, c) => sonucDeger(await c.h.kod(d.kod, c.girdi, { signal: c.signal, not: c.not })), { soz: ["javascript"], serbest: true, ver: { sayı: "", liste: "" }, sure: 60e3 });
T("hesapla", "veri", "HESAP", [["ifade", "İşlem", "ifade"]], "Hesap yapar", "hesapla {hava.derece} * 1,8 + 32", async (d, c) => { const v = hesap(ifade(d.ifade), c.get); return { yazi: v }; });

// ---------------------------------------------------------------- AKIL
T("düşün", "akil", "DÜŞÜN", [["istek", "Ne düşünsün, ne yazsın", "metin"]], "Yapay zekâ metin üretir; girdiyi de okur", 'düşün "Bundan üç maddelik plan çıkar"', async (d, c) => { const t = await c.h.dusun(ekle(d.istek, c), { signal: c.signal }); return { yazi: t, liste: liste(t) }; }, { ver: { liste: "" }, sure: 180e3 });
T("özetle", "akil", "ÖZET", [["nasıl", "Nasıl", "ad", { ist: true }]], "Girdiyi kısaca özetler", "özetle iki cümleyle", async (d, c) => { if (!g0(c)) hata("Özetlenecek bir girdi yok"); return { yazi: await c.h.dusun(`Aşağıdaki metni Türkçe özetle${d.nasıl ? ` (${d.nasıl})` : ": en çok üç kısa cümle, sesli okunacak"}. Yalnız özeti yaz, madde işareti ve bağlantı koyma.\n\n${g0(c).slice(0, 24000)}`, { signal: c.signal }) }; }, { sure: 180e3 });
T("çevir", "akil", "ÇEVİRİ", [["dil", "Hangi dile", "ad"]], "Girdiyi başka dile çevirir", "çevir İngilizce", async (d, c) => { if (!g0(c)) hata("Çevrilecek bir girdi yok"); return { yazi: await c.h.dusun(`Aşağıdaki metni ${d.dil} diline çevir. Yalnız çeviriyi yaz.\n\n${g0(c).slice(0, 24000)}`, { signal: c.signal }) }; }, { sure: 180e3 });
T("karar", "akil", "KARAR", [["soru", "Evet/hayır sorusu", "metin"]], "Yapay zekâ girdiye bakıp evet ya da hayır der", 'karar "Bu haberler önemli mi?"', async (d, c) => { const t = kucuk(await c.h.dusun(ekle(`${d.soru}\nTek sözcükle yanıtla: evet ya da hayır.`, c), { signal: c.signal })), v = /(^|[^\p{L}])evet/u.test(t) ? true : /(^|[^\p{L}])hay[ıi]r/u.test(t) ? false : null; if (v === null) hata("Karar verilemedi"); return { yazi: v, kapi: v ? "evet" : "hayır" }; }, { kapi: ["evet", "hayır"], sure: 120e3 });
T("jarvis", "akil", "GÖREV", [["iş", "Yapılacak iş", "metin"]], "Jarvis bu işi bütün yetenekleriyle yapar (serbest görev)", 'jarvis "Masaüstündeki resimleri tarihe göre klasörle"', async (d, c) => { const t = await c.h.gorev(ekle(d.iş, c), { signal: c.signal, note: c.not }); return { yazi: t, liste: liste(t) }; }, { soz: ["görev"], ver: { liste: "" }, sure: 15 * 60e3 });

// ---------------------------------------------------------------- AKIŞ
T("eğer", "akis", "KOŞUL", [["koşul", "Koşul", "ifade"]], "Koşul tutarsa evet, tutmazsa hayır (değilse) yolundan gider", "eğer yağış > 40", async (d, c) => { const v = dogru(hesap(ifade(d.koşul), c.get)); return { ...(c.girdi || {}), yazi: c.girdi?.yazi ?? v, sonuç: v, kapi: v ? "evet" : "hayır" }; }, { kapi: ["evet", "hayır"], ver: { sonuç: "" } });
T("bekle", "akis", "BEKLE", [["süre", "Süre", "sure"]], "Bu kadar bekler, sonra sürer", "bekle 10 sn", async (d, c) => { const ms = sure(d.süre); if (!ms) hata(`“${d.süre}” süre değil`); await c.h.bekle(ms, c.signal, (kalan) => c.not(sureYaz(kalan))); return { ...(c.girdi || {}), yazi: c.girdi?.yazi ?? sureYaz(ms) }; }, { sure: 24 * 36e5 });
T("tekrar", "akis", "TEKRAR", [["kaç", "Kaç kez", "sayi"]], "Ardındaki pencereleri bu kadar kez çalıştırır; hepsi bitince “bitince” yolundan sürer", "tekrar 3", null, { soz: ["tekrarla"], kapi: ["her", "bitince"], dongu: "sayi", ver: { liste: "", sayı: "" }, sure: 24 * 36e5 });
T("her biri", "akis", "HER BİRİ", [], "Gelen listenin her satırı için ardındaki pencereleri çalıştırır ({öğe}); hepsi bitince “bitince” yolundan sürer", "her biri", null, { soz: ["her biri için"], kapi: ["her", "bitince"], dongu: "liste", ver: { liste: "", sayı: "" }, sure: 24 * 36e5 });
T("dur", "akis", "DUR", [], "Dalı burada bitirir", "dur", null, { soz: ["bitir"], son: true });
// hafıza: programlar arasında ve cihazlar arasında ortak, kalıcı değerler. Satır: ad + değer ("sakla hedef 8", "ekle alışveriş {girdi}")
const HA = ["ad", "Saklanacak ad", "ad"], gec = (g, v, ek = {}) => ({ ...g, kapi: undefined, pano: undefined, yazi: v, ...ek });
T("sakla", "akis", "SAKLA", [HA, ["değer", "Değeri", "deger", { ist: true }]], "Değeri adıyla saklar; boşsa geleni. Sonra {hafıza.ad} ile okunur", "sakla hedef 8", async (d, c) => { const v = d.değer === undefined ? c.girdi?.liste && !c.girdi.yazi ? c.girdi.liste : c.girdi?.yazi ?? "" : d.değer; await c.h.hafiza.yaz(d.ad, v); return gec(c.girdi, c.girdi?.yazi ?? v); }, { ...ADLI, soz: ["hafızaya yaz"] });
T("artır", "akis", "ARTIR", [HA, ["kaç", "Kaç", "deger", { ist: true }]], "Saklanan sayıyı artırır (yazılmazsa 1)", "artır su 1", async (d, c) => { const v = await c.h.hafiza.artir(d.ad, d.kaç === undefined ? 1 : sayi(d.kaç) ?? hata(`“${yazi(d.kaç)}” sayı değil`)); return gec(c.girdi, v, { sayı: v }); }, { ...ADLI, ver: { sayı: "" } });
T("azalt", "akis", "AZALT", [HA, ["kaç", "Kaç", "deger", { ist: true }]], "Saklanan sayıyı azaltır (yazılmazsa 1)", "azalt su 1", async (d, c) => { const v = await c.h.hafiza.artir(d.ad, -(d.kaç === undefined ? 1 : sayi(d.kaç) ?? hata(`“${yazi(d.kaç)}” sayı değil`))); return gec(c.girdi, v, { sayı: v }); }, { ...ADLI, ver: { sayı: "" } });
T("ekle", "akis", "LİSTEYE EKLE", [["ad", "Liste adı", "ad"], ["değer", "Eklenecek", "deger", { ist: true }]], "Saklanan listeye satır ekler; boşsa geleni", "ekle alışveriş {girdi}", async (d, c) => { const v = yazi(d.değer === undefined ? c.girdi?.yazi : d.değer).trim(); if (!v) hata("Eklenecek bir şey yok"); const L = await c.h.hafiza.ekle(d.ad, v); return gec(c.girdi, v, { sayı: L.length }); }, { ...ADLI, soz: ["listeye ekle"], ver: { sayı: "" } });
T("unut", "akis", "UNUT", [["ad", "Saklanan ad", "ad"]], "Saklanan değeri siler", "unut alışveriş", async (d, c) => { await c.h.hafiza.sil(d.ad); return gec(c.girdi, c.girdi?.yazi ?? ""); }, { ...ADLI, soz: ["hafızadan sil"] });

// ---------------------------------------------------------------- PROJE
T("kapla", "proje", "KAPLA", [["malzeme", "Malzeme ya da renk", "ad", { ist: true }], ["parça", "Yalnız bu parça", "ad", { ist: true }]], "Ekrandaki projeyi malzemeyle kaplar; boşsa bağlanan malzeme kullanılır", "kapla titanyum", async (d, c) => {
  const s = d.malzeme || yazi(c.girdi?.malzeme) || g0(c); if (!s) hata("Hangi malzeme? Önüne bir malzeme penceresi bağlayın"); const t = await c.h.ekran({ action: "project_paint", color: s, target: d.parça || "" }), m = malzemeBul(s), p = await c.h.proje(), kg = m && p?.hacim && !d.parça ? (p.hacim * m.y) / 1000 : 0;   // hacim cm³
  const a = kg ? (kg >= 1 ? `${sayiYaz(+kg.toFixed(2))} kilogram` : `${Math.round(kg * 1000)} gram`) : ""; return { yazi: `${p?.ad || "Proje"} ${kucuk(m?.ad || s)} oldu${a ? `; dolu dökülürse ${a} gelir` : ""}`, malzeme: m?.ad || s, ağırlık: a, proje: p?.ad || "", mesaj: t };
}, { soz: ["boya", "malzemesini değiştir"], ver: { malzeme: "", ağırlık: "", proje: "" }, kanal: "proje", enaz: 2600 });
T("yapılandır", "proje", "YAPILANDIR", [["malzeme", "Malzeme", "ad", { ist: true }], ["parça", "Yalnız bu parça", "ad", { ist: true }]], "Gövdenin malzemesini değiştirir; önceki ve yeni ağırlığını, dayanımını hesaplar. Çizim teknik kalır, render ayrıca alınır", "yapılandır titanyum", async (d, c) => {
  const s = d.malzeme || yazi(c.girdi?.malzeme) || g0(c), m = malzemeBul(s); if (!m) hata(s ? `“${s}” malzemesi bilinmiyor (${MALZEME.map((x) => x.soz).join(", ")})` : "Hangi malzeme? Önüne bir malzeme penceresi bağlayın"); const p0 = await c.h.proje(); if (!p0) hata("Ekranda proje yok"); if (!p0.govde) hata(`${p0.ad} projesinde kaplanacak bir gövde yok`);
  await c.h.ekran({ action: "project_paint", color: m.soz, target: d.parça || "", lines: true }); const kg = (g) => (g >= 1000 ? `${sayiYaz(+(g / 1000).toFixed(2))} kilogram` : `${Math.round(g)} gram`), yeni = p0.govde * m.y, once = p0.agirlik || 0, k = p0.dayanim ? m.d / p0.dayanim : 1;
  return { yazi: d.parça ? `${d.parça} ${kucuk(m.ad)} oldu` : `${p0.ad} gövdesi ${kucuk(m.ad)}: ${kg(yeni)}${k >= 1.15 ? `, ${sayiYaz(+k.toFixed(k >= 10 ? 0 : 1))} kat dayanıklı` : ""}`, malzeme: m.ad, ağırlık: d.parça ? "" : kg(yeni), önce: once ? kg(once) : "", dayanım: `${m.d} MPa`, proje: p0.ad };
}, { soz: ["yeniden yapılandır", "metali değiştir"], ver: { malzeme: "", ağırlık: "", önce: "", dayanım: "", proje: "" }, kanal: "proje", girer: "malzeme", enaz: 3000 });
T("render", "proje", "RENDER", [], "Projenin gerçek görünümünü çizer", "render", gorunum("render"), { soz: ["render al", "gerçek görünüm"], kanal: "proje", enaz: 3200 });
T("patlat", "proje", "PATLAT", [], "Projeyi parçalarına ayırır", "patlat", gorunum("explode"), { soz: ["parçala", "parçalarına ayır"], kanal: "proje", enaz: 2200 });
T("birleştir", "proje", "BİRLEŞTİR", [], "Parçaları yeniden birleştirir", "birleştir", gorunum("assemble"), { soz: ["topla"], kanal: "proje", enaz: 2000 });
T("döndür", "proje", "DÖNDÜR", [["yön", "Bakış", "secim", { ist: true, sec: [["üst", "üst|yukarı"], ["ön", "ön"], ["yan", "yan"], ["dur", "dur"], ["çizgi", "çizgi|tel"]] }]], "Projeyi döndürür ya da bakışını değiştirir", "döndür üst", async (d, c) => ({ yazi: await c.h.ekran({ action: "project_view", mode: { üst: "top", ön: "front", yan: "side", dur: "stop", çizgi: "lines" }[d.yön] || "spin" }) }), { soz: ["çevir projeyi", "bakış"], kanal: "proje", enaz: 1500 });
T("yap", "proje", "PROJE YAP", [["istek", "Ne yapılsın", "metin"]], "Yeni proje yapar: devre, kod, 3D gövde, malzeme listesi, montaj", 'yap "Karanlıkta yanan lamba"', async (d, c) => { const t = await arac(c, "make_project", { request: d.istek || g0(c) }), p = await c.h.proje(); return p ? { ...prj(p, `${p.ad} hazır`), rapor: t } : { yazi: kisa(t), rapor: t }; }, { soz: ["proje yap"], ver: { ad: "", parça: "", kart: "", adım: "", rapor: "" }, kanal: "proje", sure: 30 * 60e3, girer: "istek" });
T("ateşle", "proje", "ATEŞLE", [["ad", "Proje", "ad", { ist: true }]], "Projeyi ekranda çalıştırır", "ateşle", async (d, c) => ({ yazi: await c.h.ekran({ action: "project_run", target: d.ad || "", mode: "fire" }) }), { kanal: "proje", enaz: 4000 });
T("simüle", "proje", "SİMÜLASYON", [["ad", "Proje", "ad", { ist: true }]], "Devreyi simülatörde çalıştırır", "simüle", async (d, c) => ({ yazi: await c.h.ekran({ action: "project_run", target: d.ad || "", mode: "sim" }) }), { soz: ["simüle et", "dene"], kanal: "proje", enaz: 2500 });
T("yükle", "proje", "KARTA YÜKLE", [["proje", "Proje", "ad", { ist: true }], ["port", "Port", "ad", { ist: true }]], "Kodu takılı karta yükler (bilgisayarda)", 'yükle Repulsor', async (d, c) => { const ad = d.proje || (await c.h.proje())?.ad; if (!ad) hata("Hangi proje?"); return { yazi: kisa(await arac(c, "arduino_upload", { project: ad, ...(d.port ? { port: d.port } : {}) }), 400) }; }, { soz: ["karta yükle"], sure: 300e3 });
T("kart", "proje", "KART", [["komut", "Karta gidecek yazı", "ad", { ist: true }], ["port", "Port", "ad", { ist: true }]], "Takılı karta seri porttan yazı gönderir ve yanıtını okur; boşsa yalnız okur", "kart LED_AC", async (d, c) => { const p = d.port ? { port: d.port } : {}, t = d.komut ? await arac(c, "serial_write", { data: d.komut, ...p }) : await arac(c, "serial_read", { seconds: 4, ...p }); return { yazi: t, liste: liste(t) }; }, { ver: { liste: "" } });
T("pi", "proje", "RASPBERRY PI", [["komut", "Komut", "metin"]], "Raspberry Pi'de komut çalıştırır", 'pi "uptime"', async (d, c) => { const t = await arac(c, "pi_run", { command: d.komut }); return { yazi: t, liste: liste(t) }; }, { ver: { liste: "" }, sure: 180e3 });

// ---------------------------------------------------------------- EYLEM
T("söyle", "eylem", "SÖYLE", [["metin", "Söylenecek", "metin", { ist: true }]], "Jarvis sesle söyler; boşsa geleni okur", 'söyle "Hazır efendim. {girdi}"', async (d, c) => { const t = (d.metin ?? "") || g0(c); if (!t) hata("Söylenecek bir şey yok"); await c.h.soyle(kisa(t, 1800), { signal: c.signal }); return { yazi: t }; }, { soz: ["konuş", "oku sesli"], kanal: "ses", sure: 300e3 });
T("bildir", "eylem", "BİLDİRİM", [["metin", "Bildirim", "metin", { ist: true }]], "Ekranda bildirim gösterir", 'bildir "Çay hazır"', async (d, c) => { const t = d.metin || g0(c); c.h.bildir(kisa(t, 400)); return { yazi: t }; }, { soz: ["bildirim"] });
T("aç", "eylem", "AÇ", [["ne", "Uygulama, site ya da dosya", "ad"]], "Uygulama, web sitesi ya da dosya açar", "aç Spotify", async (d, c) => {
  const s = d.ne || g0(c); if (URL_RE.test(s)) return { yazi: kisa(await arac(c, "open_url", { url: /^https?:/i.test(s) ? s : "https://" + s })) || `${s} açıldı` }; if (YOL_RE.test(s) && c.h.var("open_path")) return { yazi: kisa(await arac(c, "open_path", { path: s })) };
  return { yazi: kisa(await arac(c, "open_app", { name: s })) || `${s} açıldı`, ad: s };
}, { ver: { ad: "" }, kanal: "el", girer: "ne" });
T("kapat", "eylem", "KAPAT", [["ne", "Uygulama", "ad"]], "Uygulamayı kapatır", "kapat Spotify", async (d, c) => ({ yazi: kisa(await arac(c, "close_app", { name: d.ne })) }), { kanal: "el" });
const PEN = [["top_left", "sol üst"], ["top_right", "sağ üst"], ["bottom_left", "sol alt"], ["bottom_right", "sağ alt"], ["left_third", "sol üçte bir"], ["center_third", "orta üçte bir"], ["right_third", "sağ üçte bir"], ["left_two_thirds", "sol üçte iki"], ["right_two_thirds", "sağ üçte iki"],
  ["left", "sol"], ["right", "sağ"], ["center", "orta"], ["pin", "üstte"], ["top", "üst"], ["bottom", "alt"], ["next_monitor", "diğer ekran", "(?:diğer|öbür|öteki) (?:ekran|monitör)"], ["fullscreen", "tam ekran"], ["maximize", "büyüt", "büyüt|büyük"], ["minimize", "küçült", "küçült|gizle"], ["restore", "geri", "geri|eski"], ["close", "kapat"], ["focus", "öne", "öne|göster|odak"]];
T("pencere", "eylem", "PENCERE", [["ad", "Pencere", "ad"], ["yer", "Ne yapılsın", "secim", { sec: PEN.map(([, a, r]) => [a, r || a]) }]], "Pencereyi yerleştirir: sol, sağ, orta, sol üst, sağ üçte bir, diğer ekran, üstte (hep üstte), tam ekran, büyüt, küçült, geri, kapat, öne", "pencere Chrome sol", async (d, c) => ({ yazi: kisa(await arac(c, "window_action", { title: d.ad, action: PEN.find(([, a]) => a === d.yer)?.[0] || "focus" })) }), { kanal: "el" });
T("ses", "eylem", "SES", [["düzey", "Düzey", "ad"]], "Bilgisayarın sesi: 0-100, artır, azalt, sustur, aç; kulaklık, hoparlör, televizyon (çıkışı değiştirir)", "ses 30", async (d, c) => { const s = sade(d.düzey), n = sayi(d.düzey), a = n != null ? { action: "set", level: Math.max(0, Math.min(100, Math.round(n))) } : /^(art|yuks|ac ?daha|fazla)/.test(s) ? { action: "up" } : /^(azal|kis|dus|alcal)/.test(s) ? { action: "down" } : /^(sus|kapa|sessiz|mute)/.test(s) ? { action: "mute" } : /^ac/.test(s) ? { action: "unmute" } : /^(kulak|hopar|tele|tv|hdmi|diger)/.test(s) ? { action: "output", device: d.düzey } : hata(`“${d.düzey}” anlaşılmadı: ses 30, ses artır, ses sustur`); return { yazi: kisa(await arac(c, "system_volume", a)) }; }, { soz: ["ses düzeyi"] });
T("parlaklık", "eylem", "PARLAKLIK", [["düzey", "Yüzde", "sayi"]], "Ekran parlaklığı", "parlaklık 60", async (d, c) => ({ yazi: kisa(await arac(c, "system_brightness", { level: Math.max(0, Math.min(100, Math.round(sayi(d.düzey) ?? hata("Parlaklık 0-100 olmalı")))) })) }));
T("müzik", "eylem", "MÜZİK", [["ne", "Çal, duraklat, sonraki, önceki ya da şarkı", "ad"]], "Çalan müziği yönetir ya da şarkı arar", "müzik sonraki", async (d, c) => { const s = sade(d.ne), a = /^(cal|devam|baslat|duraklat|beklet)$/.test(s) ? "play_pause" : /^(sonraki|gec)/.test(s) ? "next" : /^(onceki|geri)/.test(s) ? "previous" : /^(dur|kapat|bitir)/.test(s) ? "stop" : ""; if (a) return { yazi: kisa(await arac(c, "system_media", { action: a })) }; await arac(c, "open_url", { url: `https://music.youtube.com/search?q=${encodeURIComponent(d.ne)}` }); return { yazi: `${d.ne} için müzik araması açıldı` }; }, { soz: ["şarkı"] });
T("tuş", "eylem", "TUŞ", [["tuşlar", "Tuşlar", "ad"]], "Klavye kısayoluna basar", "tuş ctrl+s", async (d, c) => ({ yazi: kisa(await arac(c, "press_keys", { keys: d.tuşlar.replace(/\s*\+\s*/g, "+") })) }), { soz: ["kısayol"], kanal: "el" });
T("yaz", "eylem", "YAZ", [["metin", "Yazılacak", "metin", { ist: true }]], "Açık pencereye klavyeyle yazar", 'yaz "Merhaba"', async (d, c) => ({ yazi: kisa(await arac(c, "type_text", { text: d.metin || g0(c) })) }), { kanal: "el" });
T("pc", "eylem", "BİLGİSAYAR", [["söz", "Ne yapılsın", "metin"]], "Bilgisayara sözle komut: pencere, ses, ekran, ağ, dosya, program (sesle söylediğinizin aynısı)", 'pc "karanlık moda geç"', async (d, c) => ({ yazi: kisa(await arac(c, "pc_command", { text: d.söz || g0(c) })) }), { soz: ["bilgisayar"], kanal: "el", sure: 300e3, girer: "söz" });
T("komut", "eylem", "KOMUT", [["komut", "Komut satırı", "metin"]], "Bilgisayarda komut çalıştırır", 'komut "ipconfig"', async (d, c) => { if (/\{/.test(c.ham || "") && !(await c.h.onay("Dal bir komut çalıştıracak", d.komut))) hata("Komut onaylanmadı"); const t = await arac(c, "run_command", { command: d.komut }); return { yazi: t, liste: liste(t) }; }, { ver: { liste: "" }, sure: 300e3 });
T("kaydet", "eylem", "KAYDET", [["dosya", "Dosya adı", "ad"]], "Geleni dosyaya yazar", "kaydet notlar.txt", async (d, c) => { if (!g0(c)) hata("Kaydedilecek bir girdi yok"); await arac(c, ilk(c, "write_file", "save_file"), { path: d.dosya, content: g0(c) }); return { yazi: `${d.dosya} kaydedildi`, dosya: d.dosya }; }, { soz: ["dosyaya yaz"], ver: { dosya: "" } });
T("kopyala", "eylem", "KOPYALA", [["metin", "Kopyalanacak", "metin", { ist: true }]], "Panoya kopyalar", "kopyala", async (d, c) => { const t = d.metin || g0(c); await c.h.panoya(t); return { yazi: t }; });
T("hatırlat", "eylem", "HATIRLAT", [["metin", "Ne hatırlatılsın", "metin"], ["zaman", "Ne zaman", "zaman"]], "Hatırlatma kurar", 'hatırlat "Çayı kapat" 10 dk sonra', async (d, c) => ({ yazi: kisa(await arac(c, "set_reminder", { message: d.metin, when: sure(d.zaman) ? `${d.zaman} sonra` : d.zaman })) }), { soz: ["hatırlatma kur", "alarm kur"] });
T("göster", "eylem", "GÖSTER", [["ne", "Resmi gösterilecek", "ad"], ["tür", "Resim ya da video", "secim", { ist: true, sec: [["video", "video"], ["resim", "resim|foto"]] }]], "Ekranda resim ya da video penceresi açar", 'göster "Galata Kulesi"', async (d, c) => ({ yazi: kisa(await arac(c, "show_media", { query: d.ne || g0(c), media: d.tür === "video" ? "video" : "image" })) }), { soz: ["resmini göster"], girer: "ne", sure: 60e3 });
T("gönder", "eylem", "GÖNDER", [["adres", "Adres", "metin"], ["bilgi", "Bilgiler {json}", "json", { ist: true }]], "Bir adrese (webhook, akıllı ev, ESP32) bilgi yollar; bilgi yazılmazsa geleni. İlk kez yollanan adres için onay ister", 'gönder "http://192.168.1.40/led" {"durum": "ac"}', async (d, c) => {
  const u = /^https?:\/\//i.test(d.adres) ? d.adres : (/^(?:\d+\.){3}\d+|\.local\b|^localhost/i.test(d.adres) ? "http://" : "https://") + d.adres; let b = g0(c); if (d.bilgi) { try { b = JSON.parse(d.bilgi); } catch { hata("Bilgiler geçerli JSON değil"); } } const r = await c.h.getir(u, { yontem: "POST", govde: b, signal: c.signal }); return { yazi: kisa(r.metin, 2000) || "gönderildi", ...(r.veri !== undefined ? { veri: r.veri } : {}) };
}, { soz: ["webhook"], serbest: true, sure: 40e3 });
T("panel", "eylem", "PANEL", [["başlık", "Başlık", "ad", { ist: true }]], "Geleni ekranda bir pencerede gösterir", "panel Notlar", async (d, c) => { const g = c.girdi || {}, L = Array.isArray(g.liste) && g.liste.length > 1 ? g.liste : null, t = g0(c); if (!t) hata("Gösterilecek bir girdi yok"); await arac(c, "show_panel", L ? { kind: "list", title: d.başlık || "DAL", items: L.slice(0, 24).map((x) => ({ label: kisa(x, 120) })) } : { kind: "text", title: d.başlık || "DAL", text: t.slice(0, 6000) }); return { ...g, yazi: t }; });
T("harita", "eylem", "HARİTA", [["yer", "Yer", "ad", { ist: true }]], "Haritada gösterir", "harita Galata Kulesi", async (d, c) => ({ yazi: kisa(await arac(c, "show_map", { place: d.yer || g0(c) })) }), { soz: ["haritada göster"] });
T("sahne", "eylem", "SAHNE", [["ad", "Ekran sahnesi", "secim", { sec: [["ana", "ana"], ["proje", "proje"], ["ağ", "ağ|bağlantı"], ["ses", "ses"], ["sonuç", "sonuç"]] }]], "Ekranın sahnesini değiştirir: ana, proje, ağ, ses, sonuç", "sahne ağ", async (d, c) => ({ yazi: await c.h.ekran({ action: "scene", mode: { ağ: "ag", sonuç: "sonuc" }[d.ad] || d.ad }) }));
T("fotoğraf", "eylem", "KAMERA", [], "Kamerayla fotoğraf çeker ve ne gördüğünü söyler", "fotoğraf", async (d, c) => ({ yazi: await arac(c, "camera_snapshot", {}) }), { soz: ["fotoğraf çek", "kamera"], sure: 90e3 });
const GUC = [["kilitle", "kilit", "lock"], ["uyku", "uyku|uyut", "sleep"], ["yeniden başlat", "yeniden|restart", "restart"], ["oturumu kapat", "oturum", "logoff"], ["iptal", "iptal|vazgeç", "cancel"], ["kapat", "kapat|kapan", "shutdown"]];
T("güç", "eylem", "GÜÇ", [["ne", "Ne yapılsın", "secim", { sec: GUC.map(([a, r]) => [a, r]) }]], "Bilgisayarı kilitler, uyutur, kapatır (onay ister)", "güç kilitle", async (d, c) => ({ yazi: kisa(await arac(c, "system_power", { action: GUC.find(([a]) => a === d.ne)[2] })) }), { soz: ["bilgisayarı"] });
T("çalıştır", "eylem", "DAL", [["dal", "Dalın adı", "ad"]], "Başka bir dalı çalıştırır ve sonucunu bekler", 'çalıştır Günaydın', async (d, c) => { const r = await c.h.dal(d.dal, c.girdi, { signal: c.signal }); if (!r?.ok) hata(r?.text || "çalışmadı"); return { yazi: r.text }; }, { soz: ["dalı çalıştır"], sure: 30 * 60e3 });
T("araç", "eylem", "ARAÇ", [["ad", "Araç adı", "ad"], ["bilgi", "Bilgiler {json}", "json", { ist: true }]], "Jarvis'in herhangi bir aracını doğrudan kullanır", 'araç list_windows {}', async (d, c) => { let a = {}; if (d.bilgi) { try { a = JSON.parse(d.bilgi); } catch { hata("Bilgiler geçerli JSON değil"); } } const t = await arac(c, d.ad, a); return { yazi: t, liste: liste(t) }; }, { ver: { liste: "" }, sure: 300e3 });

/** Penceresi daha yazılmamış türler: dil onları tanımaz, paletlerde görünmez */
const GIZLI = new Set(["uygulama", "kod"]); for (let i = D.length - 1; i >= 0; i--) if (GIZLI.has(D[i].tur)) D.splice(i, 1);
export const TURLER = D;
export const TUR = new Map(D.map((t) => [t.tur, t]));
/** Dalı başlatan pencere mi: tetikler ve paneldeki girişler */
export const tetikMi = (tur) => { const t = TUR.get(tur); return !!t && (t.grup === "tetik" || !!t.dokun); };
/** Panelde yeri olan pencere mi (bölüm başlığı hariç) */
export const parcaMi = (tur) => { const t = TUR.get(tur); return !!t && (!!t.dokun || !!t.goster); };
/** Yazılışlar, uzundan kısaya: "her biri" "her"den önce denenir. */
const SOZLER = D.flatMap((t) => [t.tur, ...t.soz].map((s) => [sade(s).split(" "), t.tur])).sort((a, b) => b[0].length - a[0].length || b[0].join("").length - a[0].join("").length);
export const SOZCUKLER = [...new Set(D.map((t) => t.tur))];
/** Satırın başındaki tür: "hava İstanbul" → { tur: "hava", kalan: "İstanbul" } ya da null */
export function turBul(s) {
  const w = String(s).trim().split(/\s+/), a = w.map((x) => sade(x.replace(/[,:]$/, "")));
  for (const [q, tur] of SOZLER) if (q.every((x, i) => a[i] === x)) { let k = String(s).trim(); for (let i = 0; i < q.length; i++) k = k.replace(/^\S+\s*/, ""); return { tur, kalan: k.trim() }; }
  return null;
}
export const kapiVar = (tur, kapi) => kapi === "hata" || (TUR.get(tur)?.kapi || [""]).includes(kapi);
export const onKapi = (tur) => (TUR.get(tur)?.kapi || [""])[0];

// ---------------------------------------------------------------- alanların okunması ve yazılması
const KACIS = { n: "\n", t: "\t" }, coz = (s) => s.replace(/\\(.)/g, (_, c) => KACIS[c] || c), TIRNAK = /^"((?:[^"\\]|\\.)*)"$|^“([^”]*)”$/u, ZAMANLI = /\d|dakika|saat|yarın|bugün|akşam|sabah|öğle|gece|sonra|pazar|salı|çarşamba|perşembe|cuma/i;
const secimBul = (a, s) => { const t = kucuk(s).trim(); return a.sec.find(([v]) => sade(v) === sade(t))?.[0] ?? a.sec.find(([, r]) => new RegExp(`(?:^| )(?:${r})`, "u").test(t))?.[0]; };
/** Türün ardından yazılan her şey → alan değerleri (ham yazı; {yer tutucular} çalışırken dolar). */
export function alanOku(tur, ham) {
  const t = TUR.get(tur), s = String(ham || "").trim(), d = {}, H = []; if (!t) return { d, H: ["bilinmeyen pencere"] }; if (!s) return { d, H };
  if (!t.alan.length) return { d, H: [`“${tur}” yanına bir şey yazılmaz`] }; if (t.okur) return t.okur(s, t);
  const P = []; const re = /([\p{L}_]+)\s*[:=]\s*(?="|“)|"((?:[^"\\]|\\.)*)"|“([^”]*)”|(\{(?=\s*(?:"|\}))[\s\S]*\})|((?:(?![\p{L}_]+\s*[:=]\s*(?:"|“))(?!["“])(?!\{\s*["}])[\s\S])+)/gu; let ad = "", m;
  if (t.alan.length === 1 && !["liste"].includes(t.alan[0].tip)) { const q = TIRNAK.exec(s); P.push(q && t.alan[0].tip !== "ifade" ? { q: true, v: coz(q[1] ?? q[2]) } : { v: s }); }
  else while ((m = re.exec(s))) { if (!m[0]) { re.lastIndex++; continue; } if (m[1]) { ad = m[1]; continue; } if (m[2] !== undefined || m[3] !== undefined) P.push({ q: true, v: coz(m[2] ?? m[3]), ad }); else if (m[4]) P.push({ j: true, v: m[4] }); else if (m[5].trim()) P.push({ v: m[5].trim(), ad }); ad = ""; }
  if (t.alan.length === 1 && t.alan[0].tip === "liste") { const v = P.map((p) => p.v).filter((x) => !/^(?:ya da|veya|ve|,|\|)$/.test(x)); d[t.alan[0].id] = v; return { d, H }; }
  const bos = () => t.alan.filter((a) => d[a.id] === undefined), koy = (a, v) => { d[a.id] = a.tip === "secim" ? secimBul(a, v) ?? v : v; };
  for (const p of P) {
    if (p.ad) { const a = t.alan.find((x) => sade(x.id) === sade(p.ad)); if (a) { koy(a, p.v); continue; } }
    const B = bos(); if (!B.length) { H.push(`“${kisa(p.v, 24)}” fazla`); continue; }
    if (p.j) { koy(B.find((a) => a.tip === "json") || B[0], p.v); continue; }
    if (p.q) { koy((/^\u0001\d+\u0002$/.test(p.v) && B.find((a) => a.tip === "kod")) || B.find((a) => a.tip === "metin" || a.tip === "ad") || B[0], p.v); continue; }
    if (t.alan.length === 1) { koy(B[0], p.v); continue; }
    // tırnaksız yazı: sondaki seçim ve sayı kendi alanına, kalanı ilk yazı alanına gider ("pencere Visual Studio Code sol")
    let v = p.v; for (const a of [...B].reverse()) {
      if (a === B.find((x) => x.tip === "ad" || x.tip === "metin")) continue; const w = v.split(/\s+/);
      if (a.tip === "secim") { for (let n = Math.min(3, w.length); n; n--) { const q = w.slice(-n).join(" "), hit = a.sec.find(([x, r]) => sade(x) === sade(q) || new RegExp(`^(?:${r})[\\p{L}]*$`, "u").test(kucuk(q))); if (hit) { d[a.id] = hit[0]; v = w.slice(0, -n).join(" "); break; } } if (d[a.id] === undefined && a === B[0]) { const hit = secimBul(a, v); if (hit) { d[a.id] = hit; const n = /-?\d+(?:[.,]\d+)?/.exec(v), z = B.find((x) => x.tip === "sayi"); if (n && z) d[z.id] = n[0]; v = ""; } } }
      else if (a.tip === "sayi" && sayi(w.at(-1)) !== null && /\d/.test(w.at(-1))) { d[a.id] = w.at(-1); v = w.slice(0, -1).join(" "); }
      else if (a.tip === "zaman" && B.length === 1) { d[a.id] = v; v = ""; }
      else if (a.tip === "zaman" && ZAMANLI.test(v) && P.some((x) => x.q)) { d[a.id] = v; v = ""; }
    }
    v = v.trim(); if (!v) continue; const a = bos().find((x) => x.tip === "ad" || x.tip === "metin") || bos()[0]; if (a) koy(a, v); else H.push(`“${kisa(v, 24)}” fazla`);
  }
  return { d, H };
}
const kac = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"', YALIN = /^[\p{L}\p{N}{][\p{L}\p{N} _.:/%'’&(){}@*+-]*$/u;
/** Çok satırlı yazı: içinde geçmeyen ayraçla, o da olmazsa kaçışlı tek satır */
const blokYaz = (v) => { v = String(v); const q = ['"""', "'''"].find((x) => !v.includes(x) && !v.endsWith(x[0])); return !q ? kac(v) : /\n/.test(v) ? `${q}\n${v}\n${q}` : q + v + q; };
/** Alan değerleri → yazılış */
export function alanYaz(tur, d) {
  const t = TUR.get(tur); if (!t) return ""; if (t.yazar) return t.yazar(d || {}, t); const cok = t.alan.length > 1, L = [], B = [], im = (v) => { B.push(blokYaz(v)); return `"\u0001${B.length - 1}\u0002"`; }, ac = (x) => x.replace(/"\u0001(\d+)\u0002"/g, (_, i) => B[+i]);
  for (const [i, a] of t.alan.entries()) {
    const v = d?.[a.id]; if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
    const s = Array.isArray(v) ? v.map(kac).join(" ") : a.tip === "kod" ? im(v) : a.tip === "metin" ? kac(v) : a.tip === "ad" ? (YALIN.test(v) && !/\s[+=]|[+=]\s|->|#|\s{2}|\s$/.test(v) && !(cok && /\s/.test(v)) && !(cok && /[:=]/.test(v)) ? String(v) : kac(v)) : String(v);
    const once = t.alan.slice(0, i).some((b) => (b.tip === "ad" || b.tip === "metin") && (d[b.id] === undefined || d[b.id] === "")); L.push(cok && once && (a.tip === "ad" || a.tip === "metin") ? `${a.id}=${kac(v)}` : s);
  }
  const s = L.join(" "); if (!cok || !s) return ac(s);
  // önündeki alan boşken yazılış başka alana kayıyorsa (hatırlat, yalnız zamanı yazılmış) hepsi adıyla yazılır
  const g = alanOku(tur, s).d, V = t.alan.filter((a) => d[a.id] !== undefined && d[a.id] !== ""); let n = 0; return V.every((a) => String(g[a.id]) === (a.tip === "kod" ? `\u0001${n++}\u0002` : String(d[a.id]))) && Object.keys(g).length === V.length ? ac(s) : V.map((a) => `${a.id}=${a.tip === "kod" ? blokYaz(d[a.id]) : kac(d[a.id])}`).join(" ");
}
/** Bir alanın yazıldığı hâliyle geçerliliği (içinde {…} varsa çalışırken anlaşılır). → hata metni ya da "" */
export function alanDenetle(a, v) {
  if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) return a.ist ? "" : `${kucuk(a.etiket)} yazılmamış`; const s = Array.isArray(v) ? "" : String(v), tut = /\{/.test(s);
  switch (a.tip) {
    case "sure": return tut || sure(s) ? "" : `“${kisa(s, 24)}” süre değil (ör. 10 sn, 5 dk, 1 saat)`; case "saat": return saatOku(s) ? "" : `“${kisa(s, 24)}” saat değil (ör. 08:00 hafta içi)`; case "tarih": return tarihOku(s) ? "" : `“${kisa(s, 24)}” tarih değil (ör. 2027-01-01 08:00)`; case "sayi": return tut || sayi(s) !== null ? "" : `“${kisa(s, 24)}” sayı değil`;
    case "secim": return tut || a.sec.some(([x]) => x === s) ? "" : `“${kisa(s, 24)}” olmaz; seçenekler: ${a.sec.map(([x]) => x).join(", ")}`;
    case "ifade": try { ifade(s); return ""; } catch (e) { return `koşul anlaşılmadı: ${e.message}`; }
    case "aralik": return tut || aralikOku(s) ? "" : `“${kisa(s, 24)}” aralık değil (ör. 0-100)`; case "sinir": return tut || sinirOku(s) ? "" : `“${kisa(s, 24)}” sınır değil (ör. 90 ya da <20)`;
    case "json": if (tut && /\{\s*[\p{L}]/u.test(s.replace(/"(?:[^"\\]|\\.)*"/g, '""'))) return ""; try { JSON.parse(s); return ""; } catch { return "bilgiler geçerli JSON değil"; }
  }
  return "";
}
/** Çalışırken: {yer tutucular} dolar, seçimler tanınır, boş kalan zorunlu alan söylenir. get(yol) → değer */
export function alanDoldur(tur, d, get, girisVar) {
  const t = TUR.get(tur), out = {};
  for (const a of t.alan) {
    let v = d[a.id]; if (v === undefined) { if (!a.ist && !(t.girer === a.id && girisVar)) hata(`${kucuk(a.etiket)} yazılmamış`); continue; }
    if (a.tip === "ifade" || a.tip === "kod" || Array.isArray(v)) { out[a.id] = v; continue; } if (a.tip === "deger") { out[a.id] = degerBul(v, get); continue; }
    if (a.tip === "json") { out[a.id] = doldur(String(v).replace(/\{(?=\s*(?:"|\}))/g, "{{").replace(/\{\{\{/g, "{{"), (y) => JSON.stringify(yazi(get(y))).slice(1, -1)); continue; }
    if (/\{/.test(v)) { const s = doldur(v, get); if (!s.trim() && !a.ist) hata(`${kucuk(a.etiket)} boş kaldı: ${v}`); v = a.tip === "secim" ? secimBul(a, s) ?? hata(`“${kisa(s, 40)}” olmaz; seçenekler: ${a.sec.map(([x]) => x).join(", ")}`) : s; }
    out[a.id] = v;
  }
  return out;
}
export const onerilen = (s) => yakin(String(s).split(/\s+/)[0], [...SOZCUKLER, ...D.flatMap((t) => t.soz)]);
/** Pencerenin alt yazısı: "08:00 hafta içi", "Repulsor" */
export const altYazi = (n) => { const t = TUR.get(n.tur); if (!t) return ""; return t.alan.map((a) => (a.tip === "kod" ? (n.d?.[a.id] ? `${String(n.d[a.id]).split("\n").length} satır` : "") : n.d?.[a.id])).filter((v) => v !== undefined && v !== "").map((v) => (Array.isArray(v) ? v.join(" / ") : t.alan[0].tip === "saat" ? (saatOku(v) ? saatYaz(saatOku(v)) : v) : v)).join(" · "); };
