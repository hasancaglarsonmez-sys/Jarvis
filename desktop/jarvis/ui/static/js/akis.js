// Proje akışı: bir projeyi konuşarak baştan sona yürütür (dosya aç → not al → malzemeyi değiştir → render al → boya → üret).
//  - Cümleler yapay zekâya gitmeden çözülür; Canlı Mod ve yapay zekâ aynı işleri project_file aracıyla yapar (arac).
//  - Söylenen her sayı projenin kendisindendir: parçaların hacmi, ölçüsü, malzemenin katalog değerleri, koddaki beklemeler, çekilen akım.
//  - Yapılanlar projenin klasöründe durur: jarvis.json (notlar, malzeme, boya, render sürümleri, üretim), notlar.md, render/, uretim/.
//  - Jarvis bir şey önerdiyse ("… render alayım mı?") ardından gelen "evet", "etkile beni", "kalsın" o önerinin yanıtıdır.
// Saf mantıktır (DOM yok; Node'da denenir). Ekran, dosya, ses ve motor dışarıdan verilir (akis-bagla.js).

import { kucuk, sade, sayiYaz } from "./dal/deger.js";
import { MALZEME, malzemeBul } from "./dal/dugum.js";
import { katSozu, tart } from "./madde.js";
import { PAINTS, parsePaint } from "./os-paint.js";

const TEKLIF_MS = 90e3, TAZE_MS = 12 * 60e3, SON_MS = 6 * 60e3;
const up1 = (s) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1), virgul = (n) => sayiYaz(n);
const agirlik = (g) => (g >= 1000 ? `${virgul(+(g / 1000).toFixed(g >= 1e4 ? 1 : 2))} kilogram` : g >= 10 ? `${Math.round(g)} gram` : `${virgul(+g.toFixed(1))} gram`);
const kat = (r) => virgul(+r.toFixed(r >= 10 ? 0 : 1)), sureSoz = (dk) => { const s = Math.floor(dk / 60), d = Math.round((dk % 60) / 5) * 5, t = d === 60 ? s + 1 : s; return s < 1 && d < 60 ? `${Math.max(5, d)} dakika` : `${t} saat${d && d < 60 ? ` ${d} dakika` : ""}`; };
const v2 = (n) => "V" + String(n).padStart(2, "0");
const EK = (ad, e) => `${ad}${/[\p{L}\p{N}]$/u.test(ad) ? "'" : ""}${e}`;
/** Ada yönelme/belirtme/çıkma eki: sayı ve ünlü uyumuna göre (Mark 2'yi, Repulsor'u, Sera'yı) */
export function ekle(ad, tur = "i") {
  const s = String(ad).trim(), son = s.slice(-1), k = /\d/.test(son) ? { 0: /00$/.test(s) ? "yüz" : ["sıfır", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"][+s.slice(-2, -1) || 0] || "sıfır", 1: "bir", 2: "iki", 3: "üç", 4: "dört", 5: "beş", 6: "altı", 7: "yedi", 8: "sekiz", 9: "dokuz" }[son] : kucuk(s);
  const u = (/[aeıioöuü](?=[^aeıioöuü]*$)/u.exec(k) || ["i"])[0], i = { a: "ı", ı: "ı", o: "u", u: "u", e: "i", i: "i", ö: "ü", ü: "ü" }[u], a = /[aıou]/.test(u) ? "a" : "e", acik = /[aeıioöuü]$/u.test(k), sert = /[fstkçşhp]$/u.test(k) ? "t" : "d";
  return EK(s, { i: (acik ? "y" : "") + i, e: (acik ? "y" : "") + a, in: (acik ? "n" : "") + i + "n", den: sert + a + "n", de: sert + a }[tur]);
}

// ------------------------------------------------------------------ cümleler
const TEMIZ = /^(?:(?:hey|tamam|peki|şimdi|lütfen|haydi|hadi|bak|evet)[,\s]+)*(?:jarvis|cervis|carvis)[,\s]+(?:(?:lütfen|şimdi|bana)[,\s]+)*/iu, SON = /[,\s]+(?:lütfen|jarvis|efendim|olur mu|tamam mı|bakalım)$/iu;
/** Söz → { x: temiz söz, k: küçük harfli eşi (aynı uzunlukta), soru } */
export function temizle(text) {
  let x = String(text || "").replace(/[“”]/g, '"').replace(/’/g, "'").replace(/\s+/g, " ").trim(); const soru = /\?\s*$/.test(x); x = x.replace(TEMIZ, "").replace(/[.!?…\s]+$/, ""); for (let y; (y = x.replace(SON, "")) !== x && y.length > 2;) x = y; x = x.replace(/[.!?…,\s]+$/, "");
  const k = kucuk(x); return k.length === x.length ? { x, k, soru: soru || /(?:^|\s)m[ıiuü](?:y(?:ım|im|um|üm|ız|iz|uz|üz|dı|di|du|dü|dık|dik)|s[ıiuü]n(?:[ıiuü]z)?)?$/u.test(k) } : null;
}
const AC = "(?:aç(?:alım|sana|ar mısın|abilir misin|ın)?|oluştur(?:alım|ur musun)?|başlat(?:alım|ır mısın)?|kur(?:alım)?|hazırla(?:yalım)?)", AD = `"?([\\p{L}\\p{N}][\\p{L}\\p{N} .'_-]{0,38}?)"?`, PD = "proje(?: dosyası(?:nı)?| klasörü(?:nü)?| kaydı)?";
const YENI = [
  new RegExp(`^yeni (?:bir )?${PD} ${AC}(?:[,:;.]*(?: ve)? (?:adı(?:nı|na)?|ismi(?:ni|ne)?)(?: da)?[,:]? ${AD}(?: olsun| koy| yap| ver| de| diyelim| olarak (?:kaydet|koy))?)?$`, "u"),
  new RegExp(`^yeni (?:bir )?${PD} ${AC}[,:;.]* ${AD}(?: adıyla| diye| olarak)(?: kaydet| indeksle| koy| ekle)?$`, "u"),
  new RegExp(`^${AD} (?:adında|adıyla|adlı|isimli|isminde|diye|için) (?:yeni )?(?:bir )?${PD} ${AC}$`, "u"),
  new RegExp(`^yeni (?:bir )?${PD}(?:[,:;]| adı| ismi) ?${AD}(?: olsun)?$`, "u"), new RegExp(`^yeni (?:bir )?${PD} ((?:mark|mk|v|sürüm|model)? ?\\p{L}{0,20} ?\\d{1,4})(?: ${AC})?$`, "u"),
];
const FIIL_SON = /(?:^|\s)(?:aç|kapat|yap|göster|söyle|ver|çal|kıs|bul|ara|oku|gönder|başlat|durdur|getir|al|sil|kaydet|hesapla|anlat|çevir|yaz|bak|öner|listele|hatırlat|ayarla|artır|azalt|yükselt|indir|kur|ekle|çıkar|değiştir|döndür|boya|kapla|üret|dur|sus|geç|dön|seç|çiz|et|uyandır|karşılaştır|özetle)(?:alım|elim|ın|in|un|ün|ar mısın|er misin|ır mısın|ir misin|ur musun|ür müsün|abilir misin|ebilir misin|sana|sene|yalım|yelim)?$/u;
const SELAM = /^(?:orada mısın(?:ız)?|burada mısın(?:ız)?|uyanık mısın(?:ız)?|ayakta mısın|beni duyuyor musun(?:uz)?|duyuyor musun|hazır mısın(?:ız)?|orada biri var mı|ses ver)$/u;
const NOT_AL = [
  /^(?:(?:şunu|bunu|projeye|dosyaya|buraya|proje için|bana) )?(?:bir )?not (?:al(?:ır mısın|ın|sana)?|et|düş|ekle|yaz)[:,;. ]+(.{2,500})$/u, /^(?:projenin |proje )?notlar(?:ına|ıma|a) (?:şunu |bunu )?(?:ekle|yaz|düş)[:,;. ]+(.{2,500})$/u,
  /^(.{2,500}?)[,:;]?(?: diye| bunu| şunu)? (?:projeye |dosyaya )?not (?:al|et|düş|ekle)$/u, /^(.{2,500}?)(?:'?y?[ıiuü])? (?:projenin |proje )?notlar(?:ına|ıma|a) (?:ekle|yaz|al|düş)$/u,
];
const NOT_MODU = /^(?:not(?:lar)?(?:ımı|ları)? (?:al(?:alım)?|tut(?:alım)?|almaya başla)|dikte(?:yi)? (?:başlat|aç|başla)|(?:sana )?not(?:larımı)? yazdıracağım|bir şeyler not edelim)$/u, NOT_BITTI = /^(?:bu kadar|şimdilik bu kadar|not(?:lar)? (?:bitti|tamam|bu kadar)|dikteyi? (?:kapat|bitir|durdur)|yeter|notlar yeter|yeterli)$/u;
const NOT_OKU = /^(?:(?:projenin|bu projenin|proje) )?not(?:lar|larım|larımı|ları|larını|larımızı)(?:ı)? (?:oku|göster|aç|listele|neler|neydi|ne)$|^ne(?:ler)? not (?:aldık|almıştık|aldım|almıştım|ettim|etmiştik|aldın)$|^not(?:lar|ların|larım|larımız)da ne(?:ler)? var$/u, NOT_SIL = /^(?:(son|ilk|bütün|tüm)|(\d{1,3})\.?) not(?:u|ları)? (?:sil|kaldır|çıkar)$/u;
const YAPI = /(?:^|\s)(?:kabu[kğ]\S*|gövde\S*|dış (?:yüzey|kabuk|kaplama)\S*|metal\S*|malzeme\S*|alaşım\S*|kaplama\S*|zırh\S*|iskelet\S*|şasi\S*)(?=\s|$)/u, DEGIS = /(?:^|\s)(?:yap(?:alım|ar mısın|sana|ın)?|kullan(?:alım|ır mısın)?|değiştir(?:elim|ir misin)?|olsun|geç(?:elim)?|(?:yeniden )?yapılandır(?:alım|ır mısın|sın)?|kapla(?:yalım)?|dönüştür(?:elim)?|çevir(?:elim)?|koy(?:alım)?|dene(?:yelim)?|seç(?:elim)?)$/u;
const MALZEME_SOR = /^(?:(?:kabuk|gövde|gövdenin|dış kabuk|dış|projenin) )?(?:metal(?:i|ini|leri|lerini)?|malzeme(?:yi|si|sini)?|alaşım(?:ı|ını)?) (?:değiştir(?:elim)?|yeniden yapılandır(?:alım)?|yapılandır(?:alım)?|seç(?:elim)?|seçimi yap)$/u, MALZEME_KARSI = /^(?:malzeme(?:leri|ler)|metalleri?) (?:karşılaştır|göster|listele)$|^hangi (?:malzeme|metal)(?:yi|i)? (?:daha iyi|olsun|uygun|seçelim|kullanalım|kullanayım|önerirsin)(?: olur)?$/u;
const RENDER = /^(?:(?:bunun|onun|projenin|modelin|şunun|son halinin|bu özelliklerle|bu ayarlarla|yeni malzemeyle|bu malzemeyle|bana|yeni) )?(?:bir )?(?:render(?:ını|ı|a)? ?(?:al(?:ır mısın|abilir misin|alım|sana|ın)?|yap(?:alım)?|çıkar|çek|et|başla(?:t)?|göster|görelim)?|renderla)$/u, GOSTER = /^(?:etkile beni|beni etkile|şaşırt beni|beni şaşırt|göster bakalım|hadi göster|göster kendini|görelim(?: bakalım)?|marifetini göster|heyecanlandır beni|beni heyecanlandır)$/u;
const SAYILAR = { ilk: 1, birinci: 1, ikinci: 2, üçüncü: 3, dördüncü: 4, beşinci: 5, altıncı: 6, yedinci: 7, sekizinci: 8 }, SURUM = [/^(?:v|sürüm |versiyon )\s?0*(\d{1,3})(?:'?(?:y?[eaıiuü]))? ?(?:dön|geç|aç|göster|getir)?$/u, /^(\d{1,3})\.? sürüm(?:e|ü|ünü|üne)? (?:dön|geç|aç|göster|getir)$/u, /^((?:bir )?önceki|son|ilk|birinci|ikinci|üçüncü|dördüncü|beşinci|altıncı|yedinci|sekizinci) (?:sürüm|render)(?:e|ü|ünü|üne|ı|a)? (?:dön|geç|aç|göster|getir)$/u], SURUMLER = /^(?:(?:bütün|tüm|projenin) )*(?:render )?(?:sürüm|render)ler(?:i|ini|imi|imizi)? (?:göster|listele|aç|getir|neler)$|^hangi (?:sürüm|render)ler var$|^sürümler$/u;
const GOSTERIS = /^(?:(?:bu|sanki|bence|şey|ama) )*(?:(?:biraz|çok|fazla|fazlaca|azıcık|bayağı|epey) )*(?:gösterişli|abartılı|şatafatlı|cafcaflı|dikkat çekici|göz alıcı|süslü|iddialı|parlak)(?:,? (?:olmadı mı|oldu|olmuş|değil mi|sanki|duruyor|geldi|kaçtı|kaçmadı mı|gibi|sence|mi|mı|bana))*$/u;
const BEGENI = /^(?:(?:evet|hah|işte|vay|hey|oo|tamam)[,! ]+)*(?:(?:bunu|bu|çok|gerçekten) )*(?:beğendim|sevdim|güzel(?: oldu| olmuş)?|harika(?: oldu| olmuş)?|mükemmel(?: oldu| olmuş)?|süper(?: oldu| olmuş)?|muhteşem(?: oldu| olmuş)?|hoşuma gitti|tam istediğim gibi(?: oldu)?|işte bu)(?:[.,! ]+(.+))?$/u;
const URET = /^(?:(?:hadi|haydi|o zaman|tamam|öyleyse|şimdi) )*(?:(?:bunu|onu|projeyi|hepsini|gövdeyi|parçaları|bu projeyi) )?(?:üret(?:elim|ir misin|in)?|üretime (?:geç|al|başla|gönder)(?:elim|alım|yalım)?|imal et(?:elim)?|imalata (?:geç|başla)(?:elim|yalım)?|baskıya (?:hazırla|gönder)(?:yalım|elim)?|inşa et(?:elim)?)(?:[.,]?(?: ve| sonra| bir de)? boya)?$/u;
const DAVET = /(?:^|\s)davet(?:iye|i|iyesi|e|iyeyi|imiz)?(?=\s|$)(?:.*\s)?(?:geldi mi|aldık mı|almış mıydık|almış mıyız|var mı|gönder(?:di(?:ler)?|ildi|mişler) mi|ulaştı mı|haber)|(?:^|\s)(?:gece|parti|tören|etkinlik|konser|toplantı|balo|yemek)\S*(?: için)? (?:bize |bana )?(?:davet|davetiye|haber|çağrı)\S* (?:geldi|var|aldık|aldım|gönderildi) ?m[ıi]/u;
const DURUM = /^(?:(?:bu )?projenin|proje) (?:durumu(?:nu)?|özeti(?:ni)?)(?: ne(?:dir)?| söyle| ver| anlat)?$|^(?:projede )?nerede kalmıştık$|^projeyi özetle$|^bu projede ne(?:ler)? yaptık$/u, BEKLEME = /^(?:beni bekleme|ben yatıyorum|ben çıkıyorum|ben uyuyorum)(?:[,. ].*)?$/u;
const OZEL = /(?:^|\s)(?:(?:yalnız(?:ca)?|sadece|bir tek)? ?(?:burada|bende|bu bilgisayarda|özel sunucu\S*|kendi sunucu\S*|kendi bilgisayarım\S*)(?: kalsın| tut(?:alım)?| sakla(?:yalım)?| dursun| olsun)?|gizli(?: kalsın| tut| olsun)?|kimse(?:ye|yle)? (?:gösterme|paylaşma|bilmesin|görmesin)|özel (?:kalsın|olsun|tut)|paylaşma)(?=\s|$|,)/u, ORTAK = /(?:^|\s)(?:telefon\S*|iphone\S*|ipad\S*|ortak\S*|her (?:yere|yerde|ikisin\S*|iki\S*)|ikisin\S*|arşiv\S*|paylaş)(?=\s|$|,)/u;
const EVET = /^(?:(?:evet|olur|tamam|tabii?(?: ki)?|elbette|aynen|yap|yapalım|başla|başlayalım|hadi|haydi|lütfen|göster|al|değiştir|uygula|kesinlikle|memnuniyetle|iyi fikir|güzel fikir|öyle yap|hazırım|devam|devam et|et|aynen öyle|neden olmasın|iyi olur|geç|üret|render al|evet efendim|bakalım|hemen|o zaman|boya|deneyelim|dene)[,! ]*)+$/u, HAYIR = /^(?:hayır|yok|gerek yok|boş ?ver|kalsın|vazgeç(?:tim)?|istemem|istemiyorum|şimdi değil|sonra|daha sonra|olmaz|gerekmez|iptal|böyle iyi|böyle kalsın)(?:[,. ].*)?$/u;

// boya: renk dışında cümlede kalabilecek sözler; kalan söz varsa bir parça adıdır
const BOYA_FIIL = /(?:^|\s)(ekle|kat|serp|at|sür|koy|yap|boya|olsun|kapla)(?:yelim|yalım|alım|elim|r mısın|ar mısın|sana|yıver|ıver)?$/u, DOLGU = /(?:^|\s)(?:biraz|azıcık|bir|parça|tutam|az|içine|üstüne|üzerine|buna|ona|şuna|bunu|onu|şunu|projeye|projeyi|modele|araya|arasına|kenarlarına|yanına|oraya|buraya|rengi|renk|renginde|tonu|tonunda|de|da|daha|parlak|mat|koyu|açık|metalik|sıcak|canlı|çok|hafif|hafifçe|tamamını|hepsini|komple|her|yerini|şöyle|şu|bu|o|gibi|ve|ile)(?=\s|$)/gu;
/** Renge örnek gösterilen şey → aranacak gerçek fotoğraflar ("spor araba kırmızısı") */
const ORNEK = [[/(?:^|\s)(?:hot ?rod|klasik araba|eski araba)\S*/u, "hot rod araba"], [/(?:^|\s)(?:spor araba|yarış araba|yarış otomobil|araba|otomobil|ferrari|yarış)\S*(?: araba\S*)?/u, "spor araba"], [/(?:^|\s)itfaiye\S*/u, "itfaiye aracı"], [/(?:^|\s)(?:motosiklet|motor)\S*/u, "motosiklet"], [/(?:^|\s)(?:gece|uzay|deniz|okyanus|gül|kiraz|ateş|zümrüt|safir|limon|çim)\S*/u, ""]];
/** "biraz spor araba kırmızısı ekle" → { q: boya, parca, ornek } ya da null */
export function boyaSozu(k) {
  const f = BOYA_FIIL.exec(k); if (!f || /(?:gerçek|orijinal|eski|asıl) reng/.test(k)) return null; let s = " " + k.slice(0, f.index).trim() + " "; const bulunan = []; let ornek = "";
  for (const [re, ara] of ORNEK) { const m = re.exec(s); if (m && PAINTS.some((p) => p.re.test(s.replace(m[0], "")))) { ornek = ara || m[0].trim(); s = s.replace(m[0], " "); break; } }
  const q = parsePaint(s); if (!q || q.real || !q.colors?.length) return null; for (const p of q.colors) { const m = new RegExp(`(^|\\s)(${p.re.source.replace(/^\(\?:\^\| \)/, "")})\\S*`, "u").exec(s); if (!m) return null; bulunan.push(m[2]); s = s.replace(m[0], " "); }
  s = s.replace(DOLGU, " ").replace(DOLGU, " ").replace(/\s+/g, " ").trim(); const ek = /^(?:ekle|kat|serp|at|sür|koy)/.test(f[1]); if (ek && !s && q.colors.length === 1) q.add = true;
  return { q: { colors: q.colors, add: !!q.add }, soz: (q.add ? "+" : "") + bulunan.join(" "), parca: s.replace(/'?(?:y?[ıiuüea]|n[ıiuüea])$/u, "").replace(/ (?:parça(?:sı(?:nı|na)?)?|kısm(?:ı(?:nı|na)?)?)$/u, "").trim(), ornek: ornek ? `${kucuk(q.colors[0].name)} ${ornek}`.trim() : "" };
}

// ------------------------------------------------------------------ not → yorum
const bekleme = (kod) => { const L = [...String(kod || "").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "").matchAll(/(?:^|[^\w.])(?:delay|sleep_ms|time\.sleep|sleep)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/g)].map((m) => (/sleep\s*\(/.test(m[0]) && !/sleep_ms/.test(m[0]) ? +m[1] * 1000 : +m[1])).filter((n) => n >= 20); return { n: L.length, top: L.reduce((a, b) => a + b, 0), en: Math.max(0, ...L) }; };
const msSoz = (ms) => (ms >= 1000 ? `${virgul(+(ms / 1000).toFixed(1))} saniye` : `${Math.round(ms)} milisaniye`);
/** [sözde geçen, (p: projenin gerçek değerleri, h: hitap, k: söz) → { soz, teklif? } | null]. Söylenen sayı projeden ya da malzeme kataloğundandır. */
const GOZLEM = [
  [/(?:^|\s)(?:buz|don(?:uyor|du|ma|ar)|soğu[kğ]|irtifa|yüksekte|yükseklik)/u, (p, h) => ({ soz: `Yerinde bir gözlem, ${h}. Lityum piller sıfırın altında gücünün epeyce bir kısmını yitirir; pili gövdenin içine alıp yalıtmak iyi olur. Kutuplara uğramayı düşünüyorsanız eldiveni de unutmayalım.` })],
  [/(?:^|\s)(?:ağır(?! kalıyor| tepki| çalış| açıl)|hantal|hafifle|hafif ol|kilo|taşıyamıyor|kaldıramıyor)/u, (p, h) => {
    if (!p.govde) return null; const m = p.malzeme, W = p.agirlik(m), aday = malzemeBul(m && m.y <= 1.6 ? "" : m?.y > 1.6 || p.yogun > 1.6 ? "karbon" : "");
    if (!aday) return { soz: `Gövde dolu dökülünce ${agirlik(W)}, ${h}. Baskıda iç doluluğu yüzde 20'de tutarsak bunun yarısından azı kalır.` };
    return { soz: `Haklısınız, ${h}: gövde dolu hâliyle ${agirlik(W)}. Karbon fiberle ${agirlik(p.agirlik(aday))} olur. Değiştireyim mi?`, teklif: { ne: "malzeme", m: aday } };
  }],
  [/(?:^|\s)(?:ısın|sıcak|kavrul|eri(?:yor|di)|yanıyor|ateş gibi)/u, (p, h) => {
    const m = p.malzeme, al = malzemeBul("alüminyum"); if (!p.govde || m?.ad === al.ad) return { soz: `Not ettim, ${h}. Isınan parçanın çevresinde en az beş milimetre hava boşluğu bırakmak ilk adım olur.` };
    return { soz: !m || m.soz === "plastik" ? `PLA baskı 60 derecede yumuşamaya başlar, ${h}. Gövdeyi alüminyuma çevirirsek ısıyı dağıtır. Yapayım mı?` : `${m.ad} ısıyı ${m.i < 30 ? "pek iletmez" : "iyi iletir"}, ${h}; alüminyumun iletkenliği ${m.i < al.i ? `${kat(al.i / m.i)} kat fazla` : "ona yakın ama çok daha hafif"}. Değiştireyim mi?`, teklif: { ne: "malzeme", m: al } };
  }],
  [/(?:^|\s)(?:kırıl|çatla|zayıf|esniyor|dayanıksız|kopuyor|sağlam değil|sağlam dur|dayanmaz|dayanmıyor)/u, (p, h) => {
    const t = malzemeBul("titanyum"), m = p.malzeme; if (!p.govde || (m && m.d >= t.d)) return { soz: `Kaydettim, ${h}. Keskin iç köşelere iki milimetrelik yuvarlama eklemek çatlamayı en çok azaltan şeydir.` }; const d = m?.d || p.dayanim;
    return { soz: `Titanyum ${kat(t.d / d)} kat daha dayanıklı, ${h}; gövde ${agirlik(p.agirlik(t))} olur. Ona geçeyim mi?`, teklif: { ne: "malzeme", m: t } };
  }],
  [/(?:^|\s)(?:yavaş|gecik|geç (?:tepki|açıl|yan|çalış|başla)|ağır (?:kalıyor|tepki|çalış|açıl)|takılıyor|donup kal|tembel)/u, (p, h) => {
    if (!p.kod) return null; const b = bekleme(p.kod); if (!b.n) return { soz: `Koda baktım, ${h}: bekleme yok. Gecikme mekanikten ya da algılayıcıdan geliyor olmalı.` };
    return { soz: `Kodda ${b.n === 1 ? "bir bekleme var" : `${b.n} bekleme var; toplamı ${msSoz(b.top)}`}, en uzunu ${msSoz(b.en)}. ${p.zeka ? "Beklemeden çalışacak biçimde yazayım mı?" : "Tepkiyi yavaşlatan büyük olasılıkla o."}`, ...(p.zeka ? { teklif: { ne: "kod", istek: "Koddaki delay beklemelerini kaldır, millis ile bekletmeden çalışsın; davranış aynı kalsın" } } : {}) };
  }],
  [/(?:^|\s)(?:pil|batarya|powerbank|şarj|çabuk bit)/u, (p, h) => (p.guc?.ma ? { soz: `Hesaba göre yaklaşık ${Math.round(p.guc.ma)} miliamper çekiyor, ${h}; 10.000'lik bir powerbank kabaca ${virgul(Math.max(0.5, Math.round((6400 / p.guc.ma) * 2) / 2))} saat götürür.` } : null)],
  [/(?:^|\s)(?:büyük|iri|sığm|kalın|geniş kal|uzun kal|küçük kal|dar kal|küçük geldi)/u, (p, h) => (p.olcu ? { soz: `Şu an ${p.olcu.join(" × ")} milimetre, ${h}. İstediğiniz ölçüyü söylerseniz notlara ekliyorum.` } : null)],
  [/(?:^|\s)(?:sıkış|sürtün|oturmuyor|geçmiyor|gevşek)/u, (p, h) => ({ soz: `3D baskıda geçme payı için 0,3 milimetre iyi bir başlangıçtır, ${h}. Dosyaya ekledim.` })],
  [/(?:^|\s)(?:sönük|sıkıcı|renksiz|çok sade|çirkin)/u, (p, h) => ({ soz: `Renk söylemeniz yeter, ${h}: biraz kırmızı, biraz altın. Gerisi bende.` })],
];
/** Gözlem cümlesi: bir durum bildirir (soru ya da emir değil) */
const BILDIRIM = /(?:yor(?:um|uz|lar)?|(?:y?[dt][ıiuü])|m[ıiuü]ş|acak|ecek|gibi|lazım|gerek|olmalı|[ıiuü]r|ar|er|maz|mez|sorun(?:lu|u)?|problem(?:li)?|fazla|az|çok|kötü|zayıf|ağır|yavaş|sıcak|soğuk|büyük|küçük|ince|kalın|değil|var|yok)$/u;

// ------------------------------------------------------------------ akış
const SOZ = {
  selam: (h) => [`Sizin için her zaman, ${h}.`, `Buradayım, ${h}.`, `Dinliyorum, ${h}.`],
  not: (h, n) => [`Kaydettim, ${h}.`, `Dosyaya işledim; ${n} numaralı not.`, `Not alındı, ${h}.`, `Yazdım, ${h}. Devam edin.`],
  gosteris: (h) => [`Ne düşünmüş olabilirim ki, ${h}? Siz ki sadeliğinizle tanınırsınız.`, `Haklısınız, ${h}. Göze batmaktan hiç hoşlanmadığınızı unutmuşum.`],
  kirmizi: (h) => [`Kırmızı. Kalabalıkta hiç dikkat çekmezsiniz, ${h}.`, `Elbette, ${h}. Gizlenmek için biçilmiş kaftan.`],
  renk: (h, r) => [`${r}. Yerleştiriyorum, ${h}.`, `${r} ekleniyor, ${h}.`],
  bitti: (h) => [`Render tamamlandı, ${h}.`, `Render hazır, ${h}.`],
  bekleme: (h) => [`Beklemem, ${h}. Bitince haber veririm.`],
};
export class Akis {
  /**
   * o: {
   *   proje() → ekrandaki proje { ad, yol, ornek, taslak, cizilir, boyali, kat, parca: [{ ad, cm3, malzeme }], olcu: [x, y, z] mm, kod, kart, guc: { ma }, bom, adim, tur } | null
   *   kat() → ekrandaki projenin kaplama basamakları (madde.js) · geri(sürüm): o sürümün kaplaması
   *   hazirla() · parcaBul(söz) → ad | "" · ac({ ad, temel, tur }) → { yol, ad, var } · oku(yol) → kayıt | null · yaz(yol, kayıt, notlar)
   *   yapilandir(kod, m) → Promise (dallı pencereler) · sahne(ad, bilgi) → Promise<{ dosya?, kesildi? }> · uret(yol, bilgi) → Promise<{ …gerçek sonuç }>
   *   soyle(metin, { dinle }) · dusun(istem) · zeka() · yap(istek, ad) · ajanda() · hitap() · panel(p) · pc (bu sayfa bilgisayarda mı) · simdi()
   * }
   */
  constructor(o) { this.o = o; this.beklenen = null; this.dikte = false; this.son = { yol: "", t: -1e15, render: -1e15 }; this.K = new Map(); this.sira = {}; this.isNo = 0; this.uretim = null; }
  get h() { return this.o.hitap?.() || "efendim"; }
  simdi() { return this.o.simdi?.() ?? Date.now(); }
  sec(ad, ...a) { const L = SOZ[ad](this.h, ...a), i = (this.sira[ad] = (this.sira[ad] ?? -1) + 1); return L[i % L.length]; }
  /** Jarvis'in sorusu: yanıtı bir sonraki "evet / hayır" */
  sor(ne, x = {}) { this.beklenen = { ne, t: this.simdi(), ...x }; return this.beklenen; }
  get teklif() { const b = this.beklenen; if (b && this.simdi() - b.t > TEKLIF_MS) this.beklenen = null; return this.beklenen; }

  /** Ekrandaki gerçek proje, hesaplarıyla birlikte; yoksa null */
  P() {
    const p = this.o.proje?.(); if (!p || p.ornek || p.taslak || !p.yol) return null; const t = tart(p.parca, p.kat);
    return Object.assign(Object.create(p), { govde: t.cm3, malzeme: t.tek, yogun: t.cm3 ? t.gram / t.cm3 : 0, dayanim: t.mpa, agirlik: (x) => (x ? t.cm3 * x.y : t.gram), zeka: !!this.o.zeka?.(), K: this.K.get(p.yol) });
  }
  taze(p, ms = TAZE_MS) { return !!p && this.son.yol === p.yol && this.simdi() - this.son.t < ms; }
  dokun(p) { this.son.yol = p.yol; this.son.t = this.simdi(); }
  async kayit(p) { let k = this.K.get(p.yol); if (!k) { k = (await this.o.oku?.(p.yol).catch(() => null)) || null; if (k) this.K.set(p.yol, k); } return k; }
  /** Kayıt yoksa o an başlar: her projenin dosyası olabilir */
  async dosya(p) { const k = (await this.kayit(p)) || { v: 1, ad: p.ad, acilis: this.simdi(), temel: "", notlar: [], surum: [] }; k.notlar ||= []; k.surum ||= []; this.K.set(p.yol, k); return k; }
  /** Kaplama değişti: basamaklar ve söylenişi kayda geçer */
  kaplama(k) { k.kat = (this.o.kat?.() || []).map((x) => ({ ...x })); Object.assign(k, katSozu(k.kat)); return k; }
  async yaz(p, k) { k.an = this.simdi(); this.dokun(p); await this.o.yaz?.(p.yol, k, notlarMd(k)); this.o.degisti?.(p.yol, k); }

  // ---------------------------------------------------------------- söz
  /** Söylenen söz akışın işiyse yapar → { ok, text, sor: yanıt bekleniyor mu } | null (söz başkasının) */
  async soyle(text) {
    const s = temizle(text); if (!s || !s.x || s.x.length > 520) return null; const { k, x } = s, al = (m, n = 1) => { const at = k.indexOf(m[n]); return at < 0 ? "" : x.slice(at, at + m[n].length).replace(/^"|"$/g, "").trim(); }, tamam = (t, o = {}) => ({ ok: true, text: t, ...o, sor: !!this.beklenen && this.beklenen.t === this.simdi() ? true : !!o.sor });
    if (SELAM.test(k)) return tamam(this.sec("selam")); const b = this.teklif;
    // Jarvis'in sorusunun yanıtı
    if (b?.ne === "ad" && !HAYIR.test(k) && !s.soru && k.split(" ").length < 6 && !FIIL_SON.test(k)) { this.beklenen = null; return this.ac({ ad: x.replace(/^(?:adı|ismi) /iu, "").replace(/ (?:olsun|koy|yap|de)$/iu, ""), ...b.x }); }
    if (b?.ne === "yer") { const oz = OZEL.test(k) || HAYIR.test(k), ort = !oz && (ORTAK.test(k) || EVET.test(k)); if (oz || ort) { this.beklenen = null; return this.yerlestir(oz ? "ozel" : "paylas", b.yol); } }
    if (b?.ne === "is" && !s.soru && /(?:^|\s)(?:yap(?:alım|ıyoruz|acağız)?|tasarla(?:yalım)?|istiyorum|olsun|olacak)$/u.test(k) && k.split(" ").length > 1) { this.beklenen = null; return this.isVer(x, b); }
    if (b?.ne === "malzemeSec") { const m = malzemeBul(k); if (m) { this.beklenen = null; return this.malzemele(m); } }
    if (b && (EVET.test(k) || GOSTER.test(k))) { if (b.ne === "malzemeSec") { this.beklenen = null; return this.malzemele(malzemeBul("altın titanyum")); } if (["render", "malzeme", "uret", "kod"].includes(b.ne)) { this.beklenen = null; return this.uygula(b); } }
    if (b && HAYIR.test(k) && ["render", "malzeme", "uret", "kod", "malzemeSec", "ad", "is"].includes(b.ne)) { this.beklenen = null; return tamam({ render: `Peki, ${this.h}. “Render al” demeniz yeterli.`, uret: `Nasıl isterseniz, ${this.h}. “Üret” dediğinizde başlarım.` }[b.ne] || `Peki, ${this.h}. Öyle kalsın.`); }
    // yeni proje dosyası
    const acik = this.yeniSozu(k, x); if (acik) { if (!acik.ad) { this.sor("ad", { x: acik }); return tamam(`Adı ne olsun, ${this.h}?`, { sor: true }); } return this.ac(acik); }
    if (DAVET.test(k)) return this.davet(k);
    // "Repulsor'u göster": tam adıyla söylenen kayıtlı proje
    const pg = PROJE_GOSTER.exec(k); if (pg && this.o.tam) { const q = await this.o.tam(pg[1]); if (q) { Promise.resolve(this.o.goster(q.ad)).catch((e) => console.warn("proje:", e)); const r = await this.kayit(q).catch(() => null), v = r?.surum?.at?.(-1); return tamam(`${q.ad} ekranda, ${this.h}.${v ? ` Son sürüm V${String(v.n).padStart(2, "0")}${[v.malzeme, v.boya].filter(Boolean).length ? `: ${[v.malzeme, v.boya].filter(Boolean).join(", ")}` : ""}.` : ""}`); } }
    if (!this.dikte && !ILGI.test(k) && this.simdi() - this.son.t > TAZE_MS) return null; await this.o.hazirla?.(); const p = this.P(); if (!p) return NOT_AL.some((re) => re.test(k)) || NOT_OKU.test(k) ? this.genelNot(k, al) : null; await this.kayit(p); const taze = this.taze(p), dosyali = !!this.K.get(p.yol), sonRender = this.simdi() - this.son.render < SON_MS && this.son.yol === p.yol;
    // notlar
    for (const re of NOT_AL) { const m = re.exec(k); if (m) { const t = al(m); if (!taze && ZAMAN.test(k)) return null; return this.notAl(p, t); } }
    if (NOT_MODU.test(k)) { this.dikte = true; await this.sahnele("not", p); return tamam(`Dinliyorum, ${this.h}. “Bu kadar” deyince bırakırım.`); } if (this.dikte && NOT_BITTI.test(k)) { this.dikte = false; const n = this.K.get(p.yol)?.notlar.length || 0; return tamam(n ? `${n} not dosyada, ${this.h}.` : `Peki, ${this.h}.`); }
    if (NOT_OKU.test(k)) return this.notlar(p); const sil = NOT_SIL.exec(k); if (sil && dosyali) return this.notSil(p, sil);
    // malzeme
    if (MALZEME_KARSI.test(k)) return this.karsilastir(p); if (MALZEME_SOR.test(k)) { this.sor("malzemeSec"); return tamam(`Hangi malzeme, ${this.h}? Altın-titanyumu öneririm: titanyumun dayanımı, üstünde altın renkli sert kaplama.`, { sor: true }); }
    const mal = !s.soru && DEGIS.test(k) ? malzemeBul(k) : null; if (mal && (YAPI.test(k) || mal.birlesik || taze)) { const pm = this.parcaSozu(k, mal); if (pm !== null) return this.malzemele(mal, pm); }
    // render, sürümler
    if (RENDER.test(k) || (GOSTER.test(k) && (taze || dosyali))) return this.render(p); if (SURUMLER.test(k)) return this.surumler(p); const sr = this.surumSozu(k, p); if (sr && dosyali) return this.surumAc(p, sr);
    // boya ve beğeni
    if (GOSTERIS.test(k) && (sonRender || (taze && p.boyali))) return tamam(this.sec("gosteris")); const by = s.soru && !/m[ıiuü]s[ıiuü]n/u.test(k) ? null : boyaSozu(k); if (by) { const pa = by.parca ? this.o.parcaBul?.(by.parca) : ""; if (!by.parca || pa) return this.boyat(p, by, pa); }
    const be = BEGENI.exec(k); if (be && (sonRender || taze)) { if (be[1] && /(?:üret|imal|yap|inşa|boya)/u.test(be[1])) return this.uret(p); if (!be[1]) { if (this.K.get(p.yol)?.surum.length) { this.sor("uret"); return tamam(`Sevindim, ${this.h}. Üretime geçeyim mi?`, { sor: true }); } return null; } }
    if (URET.test(k)) return this.uret(p); if (this.uretim && BEKLEME.test(k)) return tamam(this.sec("bekleme"));
    if (dosyali && OZEL.test(k) && /proje|dosya|bunu/.test(k)) return this.yerlestir("ozel", p.yol); if (DURUM.test(k) && dosyali) return this.durum(p);
    // kendiliğinden gözlem: proje dosyası açıkken söylenen durum cümlesi nottur
    if (!s.soru && !FIIL_SON.test(k) && k.split(" ").length > 2 && ((this.dikte && k.length > 9) || (taze && dosyali && BILDIRIM.test(k) && GOZLEM.some(([re]) => re.test(k))))) return this.notAl(p, x);
    return null;
  }
  yeniSozu(k, x) {
    const bos = /(?:^|\s)(?:sıfırdan|boş|tamamen yeni)(?=\s)/u.test(k), T = /^(.{2,40}?)(?:'?y?[ıiuü]|'?y?[ae]) temel al(?:arak)? /u.exec(k); let kk = k, xx = x; if (T) { kk = k.slice(T[0].length); xx = x.slice(T[0].length); }
    if (bos) { const r = /(?:^|\s)(?:sıfırdan|boş|tamamen)(?=\s)/u; const i = r.exec(kk); kk = kk.slice(0, i.index) + kk.slice(i.index + i[0].length); xx = xx.slice(0, i.index) + xx.slice(i.index + i[0].length); kk = kk.trimStart(); xx = xx.trimStart(); }
    for (const re of YENI) { const m = re.exec(kk); if (!m) continue; const a = m[1] === undefined ? "" : xx.slice(kk.indexOf(m[1], re === YENI[2] ? 0 : 10), kk.indexOf(m[1], re === YENI[2] ? 0 : 10) + m[1].length); if (/^(?:yeni|bir|bana|yeni bir|şu|bu|o)$/u.test(kucuk(a))) continue; return { ad: adDuzelt(a), bos, temel: T ? x.slice(0, T[1].length) : "" }; }
    const s = /^(?:bunun|projenin|bu projenin) (?:yeni|bir sonraki) sürümünü (?:aç|başlat|oluştur)(?:alım)?$/u.test(k); return s ? { ad: "", surum: true, bos: false, temel: "" } : null;
  }
  parcaSozu(k, m) {   // "nozulu titanyum yap": kalan söz bir parçaysa yalnız o; gövde, kabuk, metal… bütünü anlatır
    const s = k.replace(new RegExp(`(?:^|\\s)${m.soz.replace(/ /g, "[ -]")}\\S*(?: (?:fiber|alaşım)\\S*)?`, "u"), " ").replace(YAPI, " ").replace(YAPI, " ").replace(DEGIS, " ").replace(/(?:^|\s)(?:bunu|onu|projeyi|projenin|bunun|hepsini|tamamını|bir|yeni|ile|kullanarak|artık|yeniden|için|en|dış|gelen|olan|uydudaki|uydunun|daha|hafif|sağlam|de|da|ve|bu|şu)(?=\s|$)/gu, " ").replace(/(?:^|\s)(?:bunu|onu|ile|bir|yeniden)(?=\s|$)/gu, " ").replace(/\s+/g, " ").trim();
    if (!s) return ""; const ad = this.o.parcaBul?.(s.replace(/'?(?:y?[ıiuü]|n[ıiuü])$/u, "")); if (ad) return ad; return YAPI.test(k) || m.birlesik ? "" : null;
  }
  surumSozu(k, p) { const L = this.K.get(p.yol)?.surum || []; for (const re of SURUM) { const m = re.exec(k); if (!m) continue; if (/^\d/.test(m[1])) return +m[1]; if (/önceki/.test(m[1])) return Math.max(1, (this.acikSurum || L.length) - 1); if (m[1] === "son") return L.length; return SAYILAR[m[1]] || 0; } return 0; }

  // ---------------------------------------------------------------- adımlar
  async ac({ ad, bos = false, temel = "", surum = false }) {
    await this.o.hazirla?.(); let p = this.P(); if (temel) { const q = await this.o.bul?.(temel); if (!q) return { ok: false, text: `“${temel}” adlı bir proje bulamadım, ${this.h}.` }; p = { ...q }; } if (surum && !ad) { if (!p) return { ok: false, text: `Ekranda bir proje yok, ${this.h}.` }; const m = /^(.*?)\s*(?:mark|v|sürüm)?\s*(\d+)$/iu.exec(p.ad); ad = m ? `${p.ad.slice(0, m.index + m[0].length - m[2].length)}${+m[2] + 1}` : `${p.ad} 2`; }
    if (!ad) { this.sor("ad", { x: { bos, temel } }); return { ok: true, text: `Adı ne olsun, ${this.h}?`, sor: true }; }
    const esas = bos ? null : p, r = await this.o.ac({ ad, temel: esas?.yol || "", tur: esas?.tur || "arduino" }); if (!r?.yol) return { ok: false, text: r?.hata || `Dosyayı açamadım, ${this.h}.` };
    const q = { yol: r.yol, ad: r.ad || ad }; let k = await this.kayit(q); if (!k) { k = { v: 1, ad: q.ad, acilis: this.simdi(), temel: esas?.ad || "", notlar: [], surum: [] }; const e = esas && (await this.kayit(esas)); if (e?.kat?.length) Object.assign(k, { kat: e.kat, ...katSozu(e.kat) }); this.K.set(q.yol, k); }
    await this.yaz(q, k); this.dikte = false; this.o.sahne?.("not", { ad: q.ad, yeni: true });
    if (r.var) return { ok: true, text: `${q.ad} zaten vardı, ${this.h}; kaldığımız yerden açtım. ${this.ozet(k)}`.trim() };
    if (!esas) { this.sor("is", { ad: q.ad, yol: q.yol }); return { ok: true, text: `${q.ad} dosyası açıldı, ${this.h}. Ne yapıyoruz?`, sor: true }; }
    const bas = `${q.ad} dosyası açıldı, ${this.h}. ${ekle(esas.ad)} temel aldım; aslı olduğu gibi duruyor.`; if (!this.o.pc) return { ok: true, text: `${bas} Notlarınızı bekliyorum.` };
    this.sor("yer", { yol: q.yol }); return { ok: true, text: `${bas} Ortak arşive, telefonunuza da koyayım mı?`, sor: true };
  }
  async yerlestir(ne, yol) {
    const k = this.K.get(yol) || (await this.kayit({ yol })); if (!k) return null; k.ozel = ne === "ozel"; k.paylas = ne === "paylas"; await this.yaz({ yol, ad: k.ad }, k);
    return { ok: true, text: k.ozel ? `Gizli bir proje demek… Peki, ${this.h}. Yalnız bu bilgisayarda kalıyor.` : `Telefonunuz bağlandığında orada da olacak, ${this.h}. Notlarınızı bekliyorum.` };
  }
  /** Boş dosyaya iş: proje motoru aynı adla, aynı klasöre yapar */
  async isVer(istek, b) { this.o.yap?.(istek, b.ad); return { ok: true, text: `Başlıyorum, ${this.h}. ${b.ad} adıyla kuruyorum.` }; }
  async notAl(p, t) {
    t = up1(t.replace(/^[,:;\s]+/, "").trim()); if (t.length < 2) return null; const k = await this.dosya(p); k.notlar.push({ t, z: this.simdi() }); k.notlar = k.notlar.slice(-200); this.o.sahne?.("not", { ad: p.ad });
    let y = null; for (const [re, fn] of GOZLEM) if (re.test(kucuk(t))) { y = fn(p, this.h, kucuk(t)); if (y) break; }
    if (!y && p.zeka && t.split(" ").length > 3) { const s = await Promise.race([this.yorum(p, t), new Promise((r) => setTimeout(r, this.o.sabir ?? 2400, null))]).catch(() => null); if (s) y = { soz: s }; }
    if (y) k.notlar.at(-1).y = y.soz; await this.yaz(p, k); if (y?.teklif) this.sor(y.teklif.ne, y.teklif); return { ok: true, text: y?.soz || this.sec("not", k.notlar.length), sor: !!y?.teklif };
  }
  async yorum(p, t) {
    const k = this.K.get(p.yol), s = String(await this.o.dusun?.(`Sen Jarvis'sin; kullanıcıya “${this.h}” diye hitap edersin. Kullanıcı projesi için şu notu söyledi: “${t}”.\nProjenin gerçek verileri: ${this.gercek(p)}.${k?.notlar.length > 1 ? `\nÖnceki notlar: ${k.notlar.slice(-5, -1).map((n) => n.t).join(" | ")}` : ""}\nYalnız bir cümle yaz (en çok 24 sözcük): zeki, hafif kuru, işe yarar bir yorum ya da öneri. Veride olmayan sayı uydurma; yaptığını iddia etme; soru sorma.`) || "").replace(/^["“]|["”]$/g, "").split("\n")[0].trim(); return s.length > 8 && s.length < 260 ? s : null;
  }
  gercek(p) { return [p.ad, p.parca?.length ? `${p.parca.length} parça` : "", p.olcu ? `${p.olcu.join("×")} mm` : "", p.govde ? `gövde ${virgul(+p.govde.toFixed(1))} cm³, ${p.malzeme ? p.malzeme.ad : "çizimdeki malzemeler"}, dolu ${agirlik(p.agirlik(p.malzeme))}` : "", p.kart ? `kart ${p.kart}` : "", p.guc?.ma ? `yaklaşık ${Math.round(p.guc.ma)} mA` : "", p.bom ? `${p.bom} kalem malzeme` : ""].filter(Boolean).join(", "); }
  async notlar(p) {
    const k = await this.kayit(p), L = k?.notlar || []; if (!L.length) return { ok: true, text: `${p.ad} için henüz not yok, ${this.h}.` }; this.o.sahne?.("not", { ad: p.ad });
    this.o.panel?.({ id: "proje-notlari", kind: "list", title: `NOTLAR · ${p.ad.toLocaleUpperCase("tr")}`, items: L.slice(-24).map((n, i) => ({ label: n.t, value: String(Math.max(0, L.length - 24) + i + 1), note: n.y || "" })) }); const s = L.slice(-4);
    return { ok: true, text: `${L.length} not var, ${this.h}. ${L.length > 4 ? "Son dördü: " : ""}${s.map((n) => n.t.replace(/[.!?]*$/, ".")).join(" ")}` };
  }
  async notSil(p, m) { const k = await this.dosya(p), L = k.notlar; if (!L.length) return { ok: true, text: `Silinecek not yok, ${this.h}.` }; if (m[1] === "bütün" || m[1] === "tüm") { const n = L.length; k.notlar = []; await this.yaz(p, k); return { ok: true, text: `${n} not silindi, ${this.h}.` }; } const i = m[1] === "son" ? L.length - 1 : m[1] === "ilk" ? 0 : +m[2] - 1, n = L[i]; if (!n) return { ok: false, text: `${m[2]} numaralı not yok, ${this.h}.` }; L.splice(i, 1); await this.yaz(p, k); return { ok: true, text: `Sildim, ${this.h}: “${n.t}”` }; }
  /** Ekranda proje yokken: genel not defteri */
  async genelNot(k, al) { if (!this.o.notDefteri || ZAMAN.test(k)) return null; for (const re of NOT_AL) { const m = re.exec(k); if (m) { const t = up1(al(m)); if (t.length < 2) return null; const n = await this.o.notDefteri(t); return { ok: true, text: n > 0 ? `Not defterinize yazdım, ${this.h}.` : `Yazamadım, ${this.h}.` }; } } return null; }

  /** Malzeme: dallı pencerelerde projeye bağlanır, gerçek önce/sonra hesaplanır, ardından render önerilir */
  async malzemele(m, parca = "", { sessiz = false } = {}) {
    const p = this.P(); if (!p) return { ok: false, text: `Ekranda bir proje yok, ${this.h}.` }; if (!p.govde) return { ok: false, text: `${p.ad} projesinde kaplanacak bir gövde yok, ${this.h}; yalnız devresi var.` };
    const k = await this.dosya(p), W0 = p.agirlik(null), d0 = p.dayanim, W1 = p.agirlik(m), is = ++this.isNo; this.dokun(p);
    if (!parca && k.malzeme === m.ad && Math.abs(W0 - W1) < 0.5) { this.sor("render"); return { ok: true, text: `Gövde zaten ${kucuk(m.ad)}, ${this.h}: ${agirlik(W1)}. ${sessiz ? "" : "Render alayım mı?"}`.trim(), sor: !sessiz }; }
    const son = parca ? `${parca} artık ${kucuk(m.ad)}.` : `Gövde ${kucuk(m.ad)} oldu: ${agirlik(W0)} yerine ${agirlik(W1)}${m.d / d0 >= 1.15 ? `, ama ${kat(m.d / d0)} kat dayanıklı` : d0 / m.d >= 1.15 ? `; dayanımı ise ${kat(d0 / m.d)} kat az` : ""}.`;
    const bitir = async () => { if (is !== this.isNo) return; this.dokun(p); this.sor("render"); await this.o.soyle?.(`${son} Bu özelliklerle render alayım mı, ${this.h}?`, { dinle: true }); if (this.beklenen?.ne === "render") this.beklenen.t = this.simdi(); };
    const r = Promise.resolve(this.o.yapilandir?.({ m, parca, ad: p.ad, W0, W1 })).catch((e) => ({ hata: e.message })).then(async (x) => { if (x?.hata) { if (is === this.isNo) await this.o.soyle?.(`${x.hata}`); return x; } if (x?.kesildi) return x; await this.yaz(p, this.kaplama(k)); if (!sessiz) await bitir(); return x; }); this.surer = r;
    if (sessiz) { const x = await r; return x?.hata ? { ok: false, text: x.hata } : { ok: true, text: `${son} Render alınmadı; istenirse islem=render.` }; } return { ok: true, text: `${m.ad} değerleri geliyor, ${this.h}. Gövdeyi yeniden yapılandırıyorum.` };
  }
  async karsilastir(p) {
    if (!p.govde) return { ok: false, text: `${p.ad} projesinde ölçülecek bir gövde yok, ${this.h}.` }; const S = MALZEME.map((m) => ({ m, w: p.agirlik(m), o: m.d / m.y })).sort((a, b) => b.o - a.o), e = S[0], t = S.find((x) => x.m.birlesik) || S[1];
    this.o.panel?.({ id: "malzeme-karsilastirma", kind: "table", title: `MALZEMELER · ${p.ad.toLocaleUpperCase("tr")}`, columns: ["Malzeme", "Gövde", "Dayanım", "Erime", "Isı iletimi"], rows: S.map(({ m, w }) => [m.ad, agirlik(w), `${m.d} MPa`, m.e ? `${m.e} °C` : "–", `${virgul(m.i)} W/mK`]), note: "Gövdenin dolu ağırlığı; değerler katalog değeridir." });
    this.sor("malzeme", { m: t.m }); return { ok: true, text: `Ağırlığına göre en dayanıklısı ${kucuk(e.m.ad)}: ${agirlik(e.w)}. Benim önerim ${kucuk(t.m.ad)}, ${agirlik(t.w)}. Onu uygulayayım mı, ${this.h}?`, sor: true };
  }
  /** Render: filmdeki oda; bitince sürüm olarak projenin klasörüne yazılır */
  async render(p, { sessiz = false } = {}) {
    if (!p.cizilir) return { ok: false, text: `${p.ad} için çizilecek bir model yok, ${this.h}.` }; const k = await this.dosya(p), n = (k.surum.at(-1)?.n || 0) + 1, is = ++this.isNo; this.dokun(p);
    const r = this.cek(p, k, n, is, n > 1 ? "galeri" : "render"); this.surer = r; if (sessiz) { const x = await r; return { ok: !x?.hata, text: x?.hata || `Render tamamlandı: ${p.ad} ${v2(n)}${x?.dosya ? ` (${x.dosya})` : ""}.` }; }
    return { ok: true, text: n > 1 ? `${v2(n)} hazırlanıyor, ${this.h}.` : `Render başladı, ${this.h}.` };
  }
  async cek(p, k, n, is, oda, soz = true) {
    let x; try { x = (await this.o.sahne?.(oda, { ad: p.ad, yol: p.yol, n, surum: k.surum, malzeme: k.malzeme || "", boya: k.boya || "" })) || {}; } catch (e) { x = { hata: `Render alınamadı, ${this.h}: ${e.message}` }; } if (is !== this.isNo || x.kesildi) return x;
    if (!x.hata) { this.kaplama(k); k.surum.push({ n, z: this.simdi(), malzeme: k.malzeme, boya: k.boya, kat: k.kat, ...(x.dosya ? { dosya: x.dosya } : {}) }); k.surum = k.surum.slice(-60); this.acikSurum = n; await this.yaz(p, k); this.son.render = this.simdi(); } if (soz) await this.o.soyle?.(x.hata || this.sec("bitti")); return x;
  }
  /** Boya: önce yerleştirme, sonra boyama odası, sonra yeni render sürümü */
  async boyat(p, by, parca = "", { sessiz = false } = {}) {
    if (!p.cizilir) return null; const k = await this.dosya(p), is = ++this.isNo, r = up1(by.q.colors.map((c) => kucuk(c.name)).join(" ve ")), n = (k.surum.at(-1)?.n || 0) + 1; this.dokun(p);
    const is_ = (async () => { for (const oda of ["yerlestir", "boya"]) { const x = await this.o.sahne?.(oda, { ad: p.ad, soz: by.soz, parca, ornek: by.ornek, renk: by.q.colors, n }); if (is !== this.isNo || x?.kesildi) return {}; if (x?.hata) { await this.o.soyle?.(x.hata); return x; } } this.kaplama(k); return this.cek(p, k, n, is, "galeri", !sessiz); })(); this.surer = is_;
    if (sessiz) { const x = await is_; return { ok: !x?.hata, text: x?.hata || `${r} ${by.q.add ? "eklendi" : "uygulandı"}${parca ? ` (${parca})` : ""}; render ${v2(n)} tamamlandı. Kaplama projenin dosyasına yazıldı.` }; }
    return { ok: true, text: by.q.colors.length === 1 && by.q.colors[0].id === "kirmizi" && !parca ? this.sec("kirmizi") : parca ? `${parca} ${kucuk(r)} oluyor, ${this.h}.` : this.sec("renk", r) };
  }
  surumler(p) { const L = this.K.get(p.yol)?.surum || []; if (!L.length) return { ok: true, text: `${p.ad} için henüz render alınmadı, ${this.h}. “Render al” demeniz yeterli.` }; this.o.sahne?.("galeri", { ad: p.ad, n: L.at(-1).n, surum: L, bak: true }); return { ok: true, text: `${L.length} sürüm var, ${this.h}: ${L.slice(-5).map((s) => `${v2(s.n)} ${[s.malzeme && kucuk(s.malzeme), s.boya].filter(Boolean).join(", ") || "kendi renginde"}`).join("; ")}.` }; }
  async surumAc(p, n) { const k = this.K.get(p.yol), s = k.surum.find((x) => x.n === n); if (!s) return { ok: false, text: k.surum.length ? `${v2(n)} diye bir sürüm yok, ${this.h}; son sürüm ${v2(k.surum.at(-1).n)}.` : `Henüz render alınmadı, ${this.h}.` }; ++this.isNo; await this.o.geri?.(s); this.acikSurum = n; await this.yaz(p, this.kaplama(k)); return { ok: true, text: `${v2(n)} ekranda, ${this.h}: ${[s.malzeme && kucuk(s.malzeme), s.boya].filter(Boolean).join(", ") || "kendi renginde"}.` }; }

  /** Üretim: baskı dosyaları, derleme, liste, süre; makineye ancak bağlıysa ve onaylanınca gider */
  async uret(p, { sessiz = false } = {}) {
    if (this.uretim) return { ok: true, text: `${this.uretim.ad} zaten üretimde, ${this.h}.` }; const k = await this.dosya(p), is = (this.uretim = { ad: p.ad, yol: p.yol, t: this.simdi() }), t = this.o.sureTahmin?.() || 0; ++this.isNo; this.dokun(p);
    const r = (async () => {
      let x; try { x = (await this.o.uret?.(p.yol, { ad: p.ad, malzeme: k.malzeme || "", boya: k.boya || "", surum: k.surum.at(-1) || null, notlar: k.notlar })) || {}; } catch (e) { x = { hata: e.message }; } this.uretim = null; if (!x.hata) { k.uretim = { z: this.simdi(), surum: k.surum.at(-1)?.n || 0, ...(x.ozet || {}) }; await this.yaz(p, k); }
      const s = x.hata ? `Üretim yarım kaldı, ${this.h}: ${x.hata}` : this.uretimSozu(p, x); if (!sessiz) await this.o.soyle?.(s); return { ...x, soz: s };
    })(); this.surer = r; void is; if (sessiz) { const x = await r; return { ok: !x.hata, text: x.soz }; }
    return { ok: true, text: `Üretim dosyalarını hazırlıyorum, ${this.h}.${t ? ` Baskıların tamamı yaklaşık ${sureSoz(t)} sürer.` : ""}` };
  }
  uretimSozu(p, x) { const L = [x.stl ? `${x.stl} baskı dosyası` : "", x.derleme === "geçti" ? "derlenmiş kod" : "", x.kalem ? `${x.kalem} kalemlik malzeme listesi` : "", x.adim ? `${x.adim} montaj adımı` : ""].filter(Boolean); return `${p.ad} üretime hazır, ${this.h}: ${L.join(", ") || "dosyaları"} uretim klasöründe.${x.derleme === "hata" ? " Yalnız kod derlenmedi; hatayı rapora yazdım." : ""}${x.stl ? " Yazıcıya göndermeniz yeterli." : ""}`; }

  ozet(k) { const s = k.surum.at(-1); return [k.notlar.length ? `${k.notlar.length} not` : "", k.malzeme ? kucuk(k.malzeme) : "", s ? `son sürüm ${v2(s.n)}` : ""].filter(Boolean).join(", ").replace(/^(.)/u, (c) => c.toLocaleUpperCase("tr")).replace(/$/, k.notlar.length || k.malzeme || s ? "." : ""); }
  durum(p) { const k = this.K.get(p.yol), s = k.surum.at(-1), n = k.notlar.at(-1); return { ok: true, text: `${p.ad}: ${[k.malzeme ? `gövde ${kucuk(k.malzeme)}, ${agirlik(p.agirlik(p.malzeme))}` : p.govde ? `gövde ${agirlik(p.agirlik(null))}` : "", s ? `${k.surum.length} render, sonuncusu ${v2(s.n)}` : "render alınmadı", k.uretim ? "üretim dosyaları hazır" : "", k.ozel ? "yalnız bu bilgisayarda" : ""].filter(Boolean).join("; ")}.${n ? ` Son notunuz: ${n.t.replace(/[.!?]*$/, ".")}` : ""}` }; }
  async davet(k) {
    const L = (await this.o.ajanda?.().catch(() => null)) || [], now = this.simdi(), w = k.split(" ").filter((x) => x.length > 4 && !/^(?:davet|geldi|haber|bize|bunun|aldık|için|akşam|gece)/.test(x)).map((x) => sade(x).slice(0, 5)), e = L.filter((x) => x.at > now - 36e5).find((x) => { const s = sade(x.text); return /davet/.test(s) || w.some((q) => s.includes(q)); });
    return { ok: true, text: e ? `Ajandanızda şu var, ${this.h}: ${e.text}, ${new Date(e.at).toLocaleString("tr-TR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.` : `Böyle bir davet kaydı göremiyorum, ${this.h}. Postalarınıza bakamam; ajandanızda da geçmiyor.` };
  }
  async uygula(b) { const p = this.P(); if (!p) return { ok: false, text: `Proje ekranda değil, ${this.h}.` }; if (b.ne === "render") return this.render(p); if (b.ne === "malzeme") return this.malzemele(b.m, b.parca || ""); if (b.ne === "uret") return this.uret(p); if (b.ne === "kod") { this.o.yap?.(b.istek, "", p.yol); return { ok: true, text: `Kodu yeniden yazıyorum, ${this.h}.` }; } return null; }
  async sahnele(ad, p, x = {}) { try { this.o.sahne?.(ad, { ad: p.ad, ...x }); } catch { /* sahne yok */ } }

  // ---------------------------------------------------------------- yapay zekânın aracı
  /** project_file: { islem, ad, metin, temel, parca, no } → { ok, text }. Canlı Mod'da konuşulan sözler buradan gelir; iş bitince gerçek sonuç döner. */
  async arac({ islem = "durum", ad = "", metin = "", temel = "", parca = "", no = 0 } = {}) {
    const i = kucuk(islem).trim(); this.beklenen = null; if (i === "ac" || i === "aç") { const r = await this.ac({ ad: adDuzelt(ad || metin), temel: temel === "bos" || temel === "boş" ? "" : temel, bos: /^bo[sş]$/.test(temel) }); return r; }
    await this.o.hazirla?.(); if (ad) { const q = this.P(); if (!q || sade(q.ad) !== sade(ad)) { const r = await this.o.goster?.(ad); if (r === false) return { ok: false, text: `“${ad}” adlı bir proje yok.` }; } } const p = this.P(); if (!p) return { ok: false, text: "Ekranda kayıtlı bir proje yok; önce islem=ac ya da bir proje adı verin." }; await this.kayit(p);
    if (i === "not") return metin ? this.notAl(p, metin) : { ok: false, text: "metin boş: notu yazın" }; if (i === "notlar") return this.notlar(p); if (i === "durum") { await this.dosya(p); return { ok: true, text: `${this.durum(p).text} Gerçek veriler: ${this.gercek(p)}.` }; }
    if (i === "malzeme") { const m = malzemeBul(metin); return m ? this.malzemele(m, parca ? this.o.parcaBul?.(parca) || "" : "", { sessiz: true }) : metin ? { ok: false, text: `“${metin}” bilinmiyor. Seçenekler: ${MALZEME.map((x) => x.soz).join(", ")}.` } : this.karsilastir(p); }
    if (i === "render") return this.render(p, { sessiz: true }); if (i === "boya") { const by = boyaSozu(kucuk(metin) + (BOYA_FIIL.test(kucuk(metin)) ? "" : " yap")); if (!by) return { ok: false, text: `“${metin}” içinde bildiğim bir renk yok.` }; const pa = parca || by.parca; return this.boyat(p, by, pa ? this.o.parcaBul?.(pa) || "" : "", { sessiz: true }); }
    if (i === "surum" || i === "sürüm") return no > 0 ? this.surumAc(p, Math.round(no)) : this.surumler(p); if (i === "uret" || i === "üret") return this.uret(p, { sessiz: true }); if (i === "gizle" || i === "paylas" || i === "paylaş") { await this.dosya(p); return this.yerlestir(i === "gizle" ? "ozel" : "paylas", p.yol); }
    return { ok: false, text: "islem: ac, not, notlar, malzeme, render, boya, surum, uret, durum, gizle, paylas" };
  }
}
/** "Mark 2'yi göster", "repulsoru aç": ad kayıtlı projelerden birinin tam adıysa geçerlidir */
const PROJE_GOSTER = /^(.{2,44}?) (?:ekrana )?(?:göster(?:sene|ir misin)?|aç(?:sana|ar mısın)?|getir(?:sene)?)$/u;
/** Akışın anlayabileceği sözler (ön eleme): ötekiler için proje sahnesi hazırlanmaz */
const ILGI = /not|dikte|yazdır|metal|malzeme|kabu[kğ]|gövde|alaşım|kaplama|zırh|iskelet|şasi|render|etkile|göster|şaşırt|görelim|heyecan|sürüm|versiyon|^v ?\d|abart|şatafat|cafcaf|iddialı|süslü|parlak|dikkat çek|göz al|boya|(?:ekle|kat|serp|at|sür|koy|yap|olsun|kapla)(?:\S{0,7})$|beğen|sevdim|güzel|harika|mükemmel|süper|muhteşem|hoşuma|istediğim|işte bu|üret|imal|baskı|inşa|proje|kimse|paylaş|bekleme|yatıyorum|çıkıyorum|uyuyorum/u;
const ZAMAN = /(?:^|\s)(?:yarın|bugün|akşam|sabah|öğlen|gece|pazartesi|salı|çarşamba|perşembe|cuma|cumartesi|pazar|haftaya|saat \d|\d{1,2}[.:]\d{2}|\d{1,2}'?[dt][ea])(?=\s|$|')/u, RAKAM = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10 };
/** "mark iki" → "Mark 2"; her sözcük büyük harfle başlar */
export const adDuzelt = (s) => String(s || "").replace(/["“”.,;:!?]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(mark|mk|sürüm|model|versiyon|tip|seri|proje) (bir|iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on)$/iu, (_, a, b) => `${a} ${RAKAM[kucuk(b)]}`).split(" ").map(up1).join(" ").slice(0, 44);
/** Kaydın okunur hâli: projenin klasöründeki notlar.md */
export function notlarMd(k) {
  const gun = (z) => new Date(z).toLocaleString("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return [`# ${k.ad}`, "", ...(k.temel ? [`Temel alınan proje: ${k.temel}`, ""] : []), ...(k.malzeme ? [`Gövde: ${k.malzeme}${k.boya ? ` · boya: ${k.boya}` : ""}`, ""] : []), "## Notlar", "", ...(k.notlar?.length ? k.notlar.flatMap((n, i) => [`${i + 1}. ${n.t}  `, `   *${gun(n.z)}*${n.y ? `  \n   Jarvis: ${n.y}` : ""}`]) : ["Henüz not yok."]), "", ...(k.surum?.length ? ["## Render sürümleri", "", ...k.surum.map((s) => `- ${v2(s.n)} · ${gun(s.z)}${s.malzeme ? ` · ${s.malzeme}` : ""}${s.boya ? ` · ${s.boya}` : ""}${s.dosya ? ` · ${s.dosya}` : ""}`), ""] : []), ...(k.uretim ? ["## Üretim", "", `${gun(k.uretim.z)}${k.uretim.stl ? ` · ${k.uretim.stl} baskı dosyası` : ""}`, ""] : [])].join("\n");
}
