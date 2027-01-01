// Dal programını elle düzenleme: pencere ekle/sil/taşı, kablo tak/çıkar, alan yaz, geri al. Metin her adımda yeniden yazılır;
// resim ile metin hep aynı programdır. Ekran bilmez (Node testleri); çizen ve dokunuşu alan js/dal/pano.js.

import { adDegis, sade } from "./deger.js";
import { TUR, alanDenetle, kapiVar, tetikMi } from "./dugum.js";
import { basMi, denetle, oku, ustler, yaz } from "./dil.js";

/** Yazıda anılan pencere adını değiştirir: {hava.derece} ve koşuldaki yalın hava.derece */
const adYaz = (s, eski, yeni, kosul) => { const f = (a) => (sade(a) === sade(eski) ? yeni : a), v = adDegis(s, f); return kosul ? v.replace(/"[^"]*"|“[^”]*”|\{[^}]*\}|[\p{L}_][\p{L}\p{N}_]*(?=[.\s)<>=!*/+,-]|$)/gu, (m, i) => (/^["“{]/.test(m) || v[i - 1] === "." ? m : f(m))) : v; };
const kopya = (p) => ({ ...p, dugum: p.dugum.map((n) => ({ ...n, d: { ...n.d } })), kablo: p.kablo.map((k) => ({ ...k })) });
export const bosDal = (ad = "Yeni dal") => `dal "${ad}"\nbaşla\n`;

export class Duzen {
  constructor(kod = bosDal()) { this.gecmis = []; this.sonra = []; this.kur(kod); this.ilk = this.kod; }
  kur(kod) { this.kod = kod; this.p = oku(kod); this.hata = denetle(this.p); }
  get degisti() { return this.kod !== this.ilk; }
  get hatali() { return this.hata.some((h) => h.tur === "hata"); }
  /** Pencerenin yanlışı: { yazi, tur } ya da null */
  yanlis(id) { return this.hata.find((h) => h.id === id && h.tur === "hata") || this.hata.find((h) => h.id === id) || null; }
  bul(id) { return this.p.dugum.find((n) => n.id === id) || null; }
  /** fn(p): programın kopyasını değiştirir; hata metni dönerse vazgeçilir → "" ya da hata metni. birles: aynı işin süren adımı (yazı yazma, sürükleme) tek geri alma olur */
  yap(fn, birles = "") {
    const p = kopya(this.p), h = fn(p); if (typeof h === "string" && h) return h; let kod = yaz(p); for (let i = 0; i < 4; i++) { const k = yaz(oku(kod)); if (k === kod) break; kod = k; } if (kod === this.kod) return "";   // satır sırası otursun: sonraki değişiklikte satırlar yer değiştirmez
    if (!birles || birles !== this.is) { this.gecmis.push(this.kod); if (this.gecmis.length > 120) this.gecmis.shift(); } this.is = birles; this.sonra = []; this.kur(kod); return "";
  }
  /** Metin elle değişti: okunur, düzgünse resim de değişir */
  metin(kod, birles = "metin") { if (kod === this.kod) return; if (birles !== this.is) { this.gecmis.push(this.kod); if (this.gecmis.length > 120) this.gecmis.shift(); } this.is = birles; this.sonra = []; this.kur(kod); }
  geri() { if (!this.gecmis.length) return false; this.sonra.push(this.kod); this.is = ""; this.kur(this.gecmis.pop()); return true; }
  ileri() { if (!this.sonra.length) return false; this.gecmis.push(this.kod); this.is = ""; this.kur(this.sonra.pop()); return true; }
  kaydedildi(kod = this.kod) { this.ilk = kod; if (kod !== this.kod) this.kur(kod); }

  /** Yerler ilk elle dokunuşta sabitlenir: sonra otomatik düzen pencereleri oynatmaz, adlar da değişmez. yer: Map(id → { x, y }) */
  sabitle(p, yer) { if (yer) for (const n of p.dugum) if (!Number.isFinite(n.x)) { const q = yer.get(n.id); if (q) { n.x = Math.round(q.x); n.y = Math.round(q.y); } } }
  bosAd(p, tur) { const k = tur.replace(/\s+/g, "_"), V = new Set(p.dugum.map((n) => sade(n.id))); for (let i = 1; ; i++) { const a = i > 1 ? k + i : k; if (!V.has(sade(a))) return a; } }
  /** Yeni pencere → kimliği. kaynak: { a, k } verilirse oradan kablo takılır; kablo: araya girilecek kablo */
  ekle(tur, { x, y, d = {}, yer = null, kaynak = null, kablo = null } = {}) {
    let id = ""; const t = TUR.get(tur); if (!t) return ""; const h = this.yap((p) => {
      this.sabitle(p, yer); id = this.bosAd(p, tur); p.dugum.push({ id, tur, d: { ...d }, ham: "", satir: 0, adli: false, ...(Number.isFinite(x) ? { x: Math.round(x), y: Math.round(y) } : {}) });
      if (kablo && !basMi(tur)) { const k = p.kablo.find((q) => q.a === kablo.a && q.k === kablo.k && q.b === kablo.b); if (k) { const b = k.b; k.b = id; p.kablo.push({ a: id, k: t.kapi[0], b }); } } else if (kaynak && !this.takilirMi(kaynak.a, kaynak.k, id, p)) p.kablo.push({ a: kaynak.a, k: kaynak.k, b: id });
    }); return h ? "" : id;
  }
  /** Zincirin ortasındaki pencere silinince uçları birbirine bağlanır */
  sil(id, yer = null) {
    return this.yap((p) => {
      this.sabitle(p, yer); const G = p.kablo.filter((k) => k.b === id), C = p.kablo.filter((k) => k.a === id); p.dugum = p.dugum.filter((n) => n.id !== id); p.kablo = p.kablo.filter((k) => k.a !== id && k.b !== id);
      if (G.length === 1 && C.length === 1 && !p.kablo.some((k) => k.a === G[0].a && k.k === G[0].k && k.b === C[0].b)) p.kablo.push({ a: G[0].a, k: G[0].k, b: C[0].b });
    });
  }
  /** Kablo takılabilir mi? → "" ya da neden olmadığı */
  takilirMi(a, k, b, p = this.p) {
    const A = p.dugum.find((n) => n.id === a), B = p.dugum.find((n) => n.id === b); if (!A || !B) return "pencere yok"; if (a === b) return "pencere kendine bağlanmaz"; if (basMi(B.tur)) return `“${B.tur}” dalı başlatır, önüne kablo takılmaz`; if (!kapiVar(A.tur, k)) return `“${A.tur}” penceresinin böyle bir çıkışı yok`;
    if (TUR.get(A.tur)?.son) return "“dur” dalı bitirir, ardına kablo takılmaz"; if (p.kablo.some((q) => q.a === a && q.k === k && q.b === b)) return "bu kablo zaten takılı"; if (ustler(p, a).includes(b)) return "dal kendi üstüne dönemez; tekrar penceresini kullanın"; return "";
  }
  tak(a, k, b, yer = null) { const h = this.takilirMi(a, k, b); return h || this.yap((p) => { this.sabitle(p, yer); p.kablo.push({ a, k, b }); }); }
  cikar(kablo, yer = null) { return this.yap((p) => { this.sabitle(p, yer); p.kablo = p.kablo.filter((q) => !(q.a === kablo.a && q.k === kablo.k && q.b === kablo.b)); }); }
  alan(id, alan, deger, yer = null) {
    return this.yap((p) => { this.sabitle(p, yer); const n = p.dugum.find((x) => x.id === id); if (!n) return "pencere yok"; const bos = deger === undefined || deger === null || (Array.isArray(deger) ? !deger.filter((x) => String(x).trim()).length : !String(deger).trim()); if (bos) delete n.d[alan]; else { const tip = TUR.get(n.tur)?.alan.find((x) => x.id === alan)?.tip; n.d[alan] = Array.isArray(deger) ? deger.map((x) => String(x).replace(/\s+/g, " ").trim()).filter(Boolean) : ["metin", "ad", "json", "kod"].includes(tip) ? String(deger).trim() : String(deger).replace(/\s+/g, " ").trim(); } }, `alan:${id}:${alan}`);
  }
  /** Alanın yanlışı (yazarken gösterilir) */
  alanHata(id, alan) { const n = this.bul(id), a = TUR.get(n?.tur)?.alan.find((x) => x.id === alan); return a ? alanDenetle(a, n.d[alan]) : ""; }
  tasi(id, x, y, yer = null) { return this.yap((p) => { this.sabitle(p, yer); const n = p.dugum.find((q) => q.id === id); if (n) { n.x = Math.round(x); n.y = Math.round(y); } }, "taşı:" + id); }
  /** Pencerenin adı; onu anan {ad.değer} yazıları da değişir */
  adla(id, ad) {
    const y = String(ad || "").trim().replace(/\s+/g, "_"); if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(y)) return "ad harfle başlamalı, içinde boşluk olmamalı"; if (this.p.dugum.some((n) => n.id !== id && sade(n.id) === sade(y))) return `“${y}” adı kullanılıyor`;
    return this.yap((p) => { for (const n of p.dugum) { if (n.id === id) { n.id = y; n.adli = true; } for (const a of TUR.get(n.tur)?.alan || []) { if (a.tip === "kod") continue; const v = n.d[a.id]; if (Array.isArray(v)) n.d[a.id] = v.map((x) => adYaz(x, id, y)); else if (typeof v === "string") n.d[a.id] = adYaz(v, id, y, a.tip === "ifade"); } } for (const k of p.kablo) { if (k.a === id) k.a = y; if (k.b === id) k.b = y; } for (const q of p.yorum || []) if (q.bag === id) q.bag = y; });
  }
  dalAdi(ad) { const a = String(ad || "").trim().slice(0, 60); return a ? this.yap((p) => { p.ad = a; }, "ad") : "dalın adı boş olamaz"; }
  /** Başka bir programın basamaklarını sona ekler ("sonra ışığı kapat"): tetikleri alınmaz, ilk basamak son pencereye bağlanır → hata metni ya da "" */
  ekleParca(kod) {
    const q = oku(kod), N = q.dugum.filter((n) => TUR.get(n.tur) && !tetikMi(n.tur)); if (!N.length) return "Eklenecek basamak yok"; return this.yap((p) => {
      const uc = p.dugum.filter((n) => !TUR.get(n.tur)?.son && !p.kablo.some((k) => k.a === n.id && k.k !== "hata")).at(-1), ad = new Map(), IC = new Set(N.map((n) => n.id)); for (const n of p.dugum) { delete n.x; delete n.y; } for (const n of N) { const id = this.bosAd(p, n.tur); ad.set(n.id, id); p.dugum.push({ ...n, id, d: { ...n.d }, adli: false, ham: "", x: undefined, y: undefined }); }
      for (const n of p.dugum.slice(-N.length)) for (const a of TUR.get(n.tur).alan) for (const [e, y] of ad) { if (a.tip === "kod") continue; const v = n.d[a.id]; if (Array.isArray(v)) n.d[a.id] = v.map((x) => adYaz(x, e, y)); else if (typeof v === "string") n.d[a.id] = adYaz(v, e, y, a.tip === "ifade"); }
      for (const k of q.kablo) if (IC.has(k.a) && IC.has(k.b)) p.kablo.push({ a: ad.get(k.a), k: k.k, b: ad.get(k.b) }); if (uc) for (const n of N) if (!q.kablo.some((k) => k.b === n.id && IC.has(k.a))) p.kablo.push({ a: uc.id, k: TUR.get(uc.tur).kapi.at(-1), b: ad.get(n.id) });
    });
  }
  /** Elle verilmiş yerleri bırakır: pencereler yeniden kendiliğinden dizilir */
  diz() { return this.yap((p) => { for (const n of p.dugum) { delete n.x; delete n.y; } }); }
  /** Pencereyi çoğaltır → yeni kimlik */
  cogalt(id, yer = null) { const n = this.bul(id); if (!n) return ""; const q = yer?.get(id) || { x: n.x || 0, y: n.y || 0 }; return this.ekle(n.tur, { x: q.x + 34, y: q.y + 34, d: { ...n.d }, yer }); }
}
