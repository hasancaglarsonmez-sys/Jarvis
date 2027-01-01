// Canlı panel: düğme, sürgü, gösterge, grafik… bulunan bir Dal programının çalışan hâli. Değerleri tazeler, dokunuşları dala iletir, sayaçları yürütür.
// Ekran bilmez; çizen js/dal/panel-ui.js. Bütün cihazlarda aynı (Node testleri).
//
//  • Başlatanı olmayan parçalar (sistem → gösterge) panel açıkken kendiliğinden tazelenir; ne sıklıkta olacağını kaynağı belirler (sistem 2 sn, hava 10 dk…).
//  • Bu parçalardaki eylemler: koşula bağlıysa koşul yeni tutunca bir kez, koşulsuzsa panel kullanıcı eliyle açılınca bir kez yapılır.
//  • Giriş parçası dokununca yalnız kendi ardındakileri çalıştırır; değerini {ad} ile kullanan parçalar da tazelenir.

import { kucuk, sade, sayi, sure, sureYaz, tutucular, yazi } from "./deger.js";
import { TUR, parcaMi, tetikMi } from "./dugum.js";
import { HAZIR, kablolar } from "./dil.js";
import { RENKLER, aralikOku, bilinen, satirOku, sinirOku } from "./parca.js";
import { Kosu } from "./kos.js";

const DK = 60e3, SON = Infinity, NOKTA = 240, KAYIT = "jarvis.dal.pano.v1";
/** Kaynakların tazelenme süresi (ms): gereksiz yere ağ ve işlemci harcanmaz */
const TAZE = { sistem: 2e3, çalan: 3e3, kart: 6e3, pano: 4e3, proje: 4e3, ajanda: DK, oku: DK, getir: DK, ekran: 2 * DK, konum: 10 * DK, hava: 10 * DK, haber: 15 * DK, döviz: 30 * DK, ara: 30 * DK }, AKIL = 30 * DK;
export const panelVar = (p) => p.dugum.some((n) => parcaMi(n.tur));
const kosulMu = (t) => t.kapi.includes("evet") && !t.dokun, eylemMi = (n) => { const t = TUR.get(n.tur); return !!t && !t.goster && !t.dokun && !t.yerlesim && !(n.tur in TAZE && !(n.tur === "kart" && n.d.komut)) && (["eylem", "proje"].includes(t.grup) || ["jarvis", "sor", "sakla", "artır", "azalt", "ekle", "unut"].includes(n.tur)); };
const buyukAd = (s) => s.replace(/_/g, " ").replace(/^./u, (c) => c.toLocaleUpperCase("tr"));

/** Program → panelin parçaları: { ad, bolum: [{ ad, parca: [W] }], W: Map(anahtar → W), kim: Map(pencere → anahtar) }. Aynı türden aynı adlı iki satır ekranda tek parçadır. */
export function panelKur(p) {
  const W = new Map(), kim = new Map(), B = [{ ad: "", parca: [] }], bas = p.dugum.find((n) => n.tur === "panel" && n.d.başlık && !p.kablo.some((k) => k.b === n.id));
  for (const n of p.dugum) {
    const t = TUR.get(n.tur); if (!t) continue; if (n.tur === "bölüm") { B.push({ ad: n.d.ad || "", parca: [] }); continue; } if (!parcaMi(n.tur)) continue;
    const key = n.d.ad ? `${n.tur}|${sade(n.d.ad)}` : `${n.tur}|#${n.id}`; kim.set(n.id, key); let w = W.get(key); if (!w) { w = { key, tur: n.tur, idler: [], giris: !!t.dokun, d: {} }; W.set(key, w); B.at(-1).parca.push(w); } w.idler.push(n.id); for (const [k, v] of Object.entries(n.d)) if (w.d[k] === undefined) w.d[k] = v;
  }
  for (const w of W.values()) {
    const d = w.d, b = bilinen(d.değer ?? ""), y = tutucular(d.değer ?? "")[0]; w.ad = d.ad || (y && y !== "girdi" ? buyukAd(y.split(".").at(-1)) : w.tur === "yapılacaklar" ? "Yapılacaklar" : w.tur === "notlar" ? "Notlar" : ""); w.adsiz = !d.ad; w.boy = d.boy || ""; w.renk = RENKLER[d.renk] || ""; w.birim = d.birim ?? b.birim ?? ""; const A = aralikOku(d.aralık) || aralikOku(b.aralik); w.aralik = A || (["gösterge", "çubuk", "sürgü"].includes(w.tur) ? [0, 100] : null); if (!d.birim && !b.birim && !d.aralık && ["gösterge", "çubuk"].includes(w.tur) && !A) w.birim = "%"; w.uyari = sinirOku(d.uyarı ?? (d.aralık && !d.birim ? "" : b.uyari));
    if (w.tur === "sürgü") { const [a, z] = w.aralik, e = Math.abs(z - a); w.adim = sayi(d.adım) || (e <= 2 ? 0.01 : e <= 20 && !(Number.isInteger(a) && Number.isInteger(z)) ? 0.1 : 1); w.ters = a > z; }
    if (w.tur === "seçim") w.secenek = d.seçenekler || []; if (w.tur === "sayaç") w.sure = sure(d.süre) || 5 * DK;
  }
  return { ad: bas?.d.başlık || p.ad || "Panel", bolum: B.filter((b, i) => b.parca.length || (i && b.ad)), W, kim };
}

/** Hangi pencere ne zaman çalışır: { hedef: [{ id, set, ms, tip: "canli"|"kez"|"kenar", hafiza, girdi }], dal: Map(başlatan → set), eylem: Map(başlatan → koşula bağlı eylemler) } */
export function planYap(p) {
  const K = kablolar(p), by = new Map(p.dugum.map((n) => [n.id, n])), T = p.dugum.filter((n) => tetikMi(n.tur)), alt = new Map(), ust = new Map(), ekle = (m, a, k) => m.set(a, [...(m.get(a) || []), k]); for (const k of K) { ekle(alt, k.a, k); ekle(ust, k.b, k); }
  const gider = (t) => { const S = new Set(), q = (alt.get(t.id) || []).filter((k) => !k.veri || !TUR.get(t.tur).dokun).map((k) => k.b); while (q.length) { const x = q.pop(); if (S.has(x) || x === t.id) continue; S.add(x); if (!TUR.get(by.get(x).tur).ara) for (const k of alt.get(x) || []) q.push(k.b); } return S; };
  const D = new Map(T.map((t) => [t.id, gider(t)])), bagli = new Set([...D.values()].flatMap((s) => [...s])), serbest = new Set(p.dugum.filter((n) => !tetikMi(n.tur) && !bagli.has(n.id) && TUR.get(n.tur) && !TUR.get(n.tur).yerlesim && !(n.tur === "panel" && !ust.has(n.id))).map((n) => n.id));
  const atalar = (id, ic) => { const S = new Set([id]), q = [id]; while (q.length) for (const k of ust.get(q.pop()) || []) if (!S.has(k.a) && ic(k.a)) { S.add(k.a); q.push(k.a); } return S; };
  const dal = new Map(), eylem = new Map(); for (const t of T) { const S = new Set([t.id]); for (const x of D.get(t.id)) for (const y of atalar(x, (a) => serbest.has(a) || D.get(t.id).has(a))) S.add(y); dal.set(t.id, S); eylem.set(t.id, [...D.get(t.id)].filter((x) => (eylemMi(by.get(x)) || TUR.get(by.get(x).tur).kendi) && [...atalar(x, (a) => D.get(t.id).has(a))].some((a) => a !== x && kosulMu(TUR.get(by.get(a).tur))))); }
  const hedef = []; for (const id of serbest) {
    const n = by.get(id), t = TUR.get(n.tur), ey = eylemMi(n) || (t.kendi && ust.has(id)); if (t.kendi && !ust.has(id)) continue; if (!t.goster && !ey) continue; const set = atalar(id, (a) => serbest.has(a)), A = [...set].map((x) => by.get(x)), yaz = A.flatMap((x) => TUR.get(x.tur).alan.filter((a) => a.tip !== "kod").flatMap((a) => x.d[a.id] ?? []).map(String)).flatMap((s) => tutucular(s)), kosullu = A.some((x) => x !== n && kosulMu(TUR.get(x.tur))), isli = ey || A.some((x) => x !== n && (eylemMi(x) || TUR.get(x.tur).kendi));
    const tip = !isli ? "canli" : kosullu ? "kenar" : "kez", K0 = tip === "kenar" ? A.filter((x) => kosulMu(TUR.get(x.tur)) && x !== n).flatMap((x) => [...atalar(x.id, (a) => serbest.has(a))]).map((x) => by.get(x)) : A;   // koşula bağlı eylem: koşulun kaynakları ne sıklıkta değişiyorsa
    let ms = 0; for (const x of K0) ms = Math.max(ms, x.tur in TAZE ? TAZE[x.tur] : TUR.get(x.tur).grup === "akil" ? AKIL : 0); if (!ms) ms = yaz.some((y) => kucuk(y) === "saat") ? 5e3 : yaz.some((y) => ["tarih", "gün"].includes(kucuk(y))) ? DK : SON;
    hedef.push({ id, set, ms, tip, hafiza: new Set([...yaz.filter((y) => /^hafıza\./iu.test(y)).map((y) => anahtar(y.split(".")[1])), ...A.filter((x) => x.tur === "hafıza").map((x) => anahtar(x.d.ad))]), girdi: new Set([...set].flatMap((x) => (ust.get(x) || []).filter((k) => tetikMi(by.get(k.a).tur)).map((k) => k.a))) });
  }
  return { hedef, dal, eylem, serbest, by, alt };
}
const anahtar = (s) => sade(s || "").trim().replace(/\s+/g, "_");
const rgb = (h) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || ""); return m ? m.slice(1).map((x) => parseInt(x, 16)) : [255, 255, 255]; };

/** Panellerin son değerleri bu cihazda saklanır: yeniden açılınca boş görünmez, grafikler sürer */
export class PanoDepo {
  constructor(store = globalThis.localStorage) { this.store = store; this.o = null; }
  oku() { if (!this.o) { try { const o = JSON.parse(this.store?.getItem(KAYIT) || "{}"); this.o = o && typeof o === "object" ? o : {}; } catch { this.o = {}; } } return this.o; }
  al(id) { return this.oku()[id] || null; }
  yaz(id, v) { const o = this.oku(); if (v) o[id] = { ...v, t: Date.now() }; else delete o[id]; const A = Object.keys(o); if (A.length > 40) for (const k of A.sort((a, b) => (o[a].t || 0) - (o[b].t || 0)).slice(0, A.length - 40)) delete o[k]; clearTimeout(this.sT); this.sT = setTimeout(() => this.bas(), 800); this.sT?.unref?.(); }
  bas() { clearTimeout(this.sT); try { this.store?.setItem(KAYIT, JSON.stringify(this.oku())); } catch { /* kota */ } }
}

export class Canli {
  /** d: Dallar · r: { id, kod, p } · depo: PanoDepo */
  constructor(d, r, { depo = null } = {}) {
    this.d = d; this.id = r.id || ""; this.depo = depo; this.deger = new Map(); this.gecmis = new Map(); this.girdi = new Map(); this.sayac = new Map(); this.bakan = new Map(); this.is = new Map(); this.grup = new Set(); this.sonraki = new Map(); this.aktif = new Map(); this.sonDeger = new Map(); this.dokunus = new Map(); this.hatalar = new Map(); this.kenarBas = new Set(); this.kart = { son: 0, t: 0 }; this.no = 0;
    const k = depo?.al(this.id); if (k) { for (const [a, v] of Object.entries(k.d || {})) this.deger.set(a, v); for (const [a, v] of Object.entries(k.h || {})) this.gecmis.set(a, v); for (const [a, v] of Object.entries(k.g || {})) this.girdi.set(a, v); for (const [a, v] of Object.entries(k.s || {})) this.sayac.set(a, v); } this.kur(r);
  }
  get h() { return this.d.h; }
  get simdi() { return this.h.simdi(); }
  /** Program değişti: parçalar yeniden kurulur, adı aynı kalanların değeri korunur */
  kur(r) {
    this.r = r; this.p = r.p; this.m = panelKur(r.p); this.plan = planYap(r.p); this.sonraki.clear(); this.aktif.clear(); this.sonDeger.clear(); this.hatalar.clear(); this.kenarBas.clear();
    for (const w of this.m.W.values()) { if (!w.giris) continue; if (w.tur === "sayaç") { const s = this.sayac.get(w.key); if (!s || s.sure !== w.sure) this.sayac.set(w.key, { durum: "dur", sure: w.sure, kalan: w.sure, son: 0 }); continue; } w.bag = this.bagBul(w); if (!this.girdi.has(w.key)) this.girdi.set(w.key, w.tur === "sürgü" ? Math.min(...w.aralik) : w.tur === "anahtar" ? w.d.başta === "açık" : w.tur === "renk" ? "#57d8ef" : w.tur === "seçim" ? "" : ""); this.hafizadan(w); }
    this.haber({ tur: "kur" }); return this;
  }
  /** Girişin arkasındaki gerçek şey: sürgü → ses/parlaklık/hafıza, anahtar → karanlık mod, sessiz… Panel açılınca gerçek hâliyle durur */
  bagBul(w) {
    for (const id of w.idler) for (const k of this.p.kablo.filter((x) => x.a === id && x.k !== "hayır")) {
      const n = this.plan.by.get(k.b), g = (v) => v === undefined || /^\{\s*(?:girdi(?:\.sayı)?)?\s*\}$/.test(String(v)); if (w.tur === "sürgü") { if (n.tur === "ses" && g(n.d.düzey)) return "ses"; if (n.tur === "parlaklık" && g(n.d.düzey)) return "parlaklik"; } if (n.tur === "sakla" && g(n.d.değer)) return "#" + anahtar(n.d.ad);
      if (w.tur === "anahtar") { if (n.tur === "ses" && /^(?:sus|kapa|sessiz)/.test(sade(n.d.düzey || ""))) return "sessiz"; if (n.tur === "sakla") { const v = sade(yazi(n.d.değer)); return `#${anahtar(n.d.ad)}=${v}`; } if (n.tur === "pc") { const b = this.d.o.pcDurum?.(n.d.söz || ""); if (b) return b; } }
    } return "";
  }
  hafizadan(w) { if (!w.bag?.startsWith("#") || !this.h.hafiza) return false; const [a, q] = w.bag.slice(1).split("="), v = this.h.hafiza.al(a); if (v === undefined) return false; const y = q !== undefined ? sade(yazi(v)) === q : w.tur === "anahtar" ? ["acik", "evet", "1"].includes(sade(yazi(v))) : w.tur === "sürgü" ? sayi(v) ?? this.girdi.get(w.key) : yazi(v); if (this.girdi.get(w.key) === y) return false; this.girdi.set(w.key, y); return true; }

  // ------------------------------------------------------------ izleyenler (pencere, telefon sayfası, 2. ekran)
  /** fn(ev): değişince çağrılır · gorunur() → şu an ekranda mı. Döndürdüğü işlev bırakır */
  bak(fn, gorunur = () => true) { this.bakan.set(fn, gorunur); return () => { this.bakan.delete(fn); if (!this.bakan.size) this.sakla(); }; }
  get acik() { for (const g of this.bakan.values()) { try { if (g()) return true; } catch { /* kapanmış görünüm */ } } return false; }
  get saysa() { return [...this.sayac.values()].some((s) => s.durum === "calis"); }
  haber(ev) { for (const fn of this.bakan.keys()) { try { fn(ev); } catch (e) { console.error("panel:", e); } } }
  sakla() { if (!this.depo || !this.id || this.id.startsWith("~")) return; const al = (m, fn = (v) => v) => Object.fromEntries([...m].filter(([k]) => this.m.W.has(k)).map(([k, v]) => [k, fn(v)])); this.depo.yaz(this.id, { d: al(this.deger, (v) => (JSON.stringify(v).length < 6000 ? v : undefined)), h: al(this.gecmis, (v) => v.slice(-120)), g: al(this.girdi), s: al(this.sayac) }); }

  // ------------------------------------------------------------ değerler
  /** Çıkış parçası çalıştı: ekrandaki değeri ve geçmişi */
  kaydet(id, v) {
    const key = this.m.kim.get(id), w = this.m.W.get(key), x = v?.pano; if (!w || w.giris || !x) return; const t = this.simdi, n = this.plan.by.get(id), renk = RENKLER[n.d.renk] || ""; if (x.v === null && !x.metin && /^\{\s*hafıza\.[^{}]+\}$/iu.test(n.d.değer || "")) x.v = 0;   // hiç artırılmamış sayaç
    if (x.alan && !w.birim) Object.assign(w, { birim: bilinen(`{${x.alan}}`).birim || "", ...(w.d.aralık ? {} : { aralik: aralikOku(bilinen(`{${x.alan}}`).aralik) || w.aralik }) });
    this.deger.set(key, { ...x, t, ...(renk ? { renk } : {}) }); this.hatalar.delete(key); if (typeof x.v === "number") { const G = this.gecmis.get(key) || [], s = G.at(-1); if (!s || t - s[0] >= 700) { G.push([t, x.v]); if (G.length > NOKTA) G.splice(0, G.length - NOKTA); } else s[1] = x.v; this.gecmis.set(key, G); } this.haber({ tur: "deger", key });
  }
  /** Parçanın şu anki sayısı uyarı sınırında mı */
  uyarida(w) { const v = this.deger.get(w.key)?.v; return !!w.uyari && typeof v === "number" && w.uyari(v); }
  girdiDeger(w, v) {
    switch (w.tur) {
      case "düğme": return { yazi: w.ad }; case "anahtar": return { yazi: v ? "açık" : "kapalı", açık: !!v, kapi: v ? "evet" : "hayır" }; case "kutu": return { yazi: yazi(v) }; case "seçim": return { yazi: yazi(v), sıra: w.secenek.indexOf(v) + 1 }; case "renk": { const [r, g, b] = rgb(v); return { yazi: v, kırmızı: r, yeşil: g, mavi: b }; } case "sayaç": return { yazi: sureYaz(this.sayac.get(w.key)?.kalan || 0) };
      case "sürgü": { const [a, b] = w.aralik; return { yazi: v, sayı: v, yüzde: Math.round(((v - a) / (b - a)) * 100) }; }
    } return { yazi: yazi(v) };
  }
  /** Çalışmayan pencerelerin okunabilen değerleri: girişlerin şimdiki hâli, düğmeyle çalışmış olanların son sonucu */
  hazirlar(S) { const m = new Map(); for (const w of this.m.W.values()) if (w.giris) for (const id of w.idler) if (!S.has(id) || TUR.get(w.tur).ara) m.set(id, { ...this.girdiDeger(w, this.girdi.get(w.key)), kapi: undefined }); for (const [id, x] of this.sonDeger) if (!S.has(id) && !m.has(id)) m.set(id, x.v); return m; }

  // ------------------------------------------------------------ çalıştırma
  kosu(S, { tetik = "", girdi = null, tut = null } = {}) {
    const k = new Kosu(this.p, { ...this.h, izinli: this.id && this.d.L.has(this.id) ? this.id : "", dal: (ad, g, o = {}) => this.d.calistir(ad, { girdi: g, elle: false, signal: o.signal, derin: 1 }), ara: (id) => this.sayacIs(this.m.kim.get(id), "baslat") }, { tetik: tetik || "~", girdi, gorsel: false, derin: 1, yalniz: S, tut, hazir: this.hazirlar(S), degis: (ev) => this.izle(ev, k) }); return k;
  }
  /** Çalışan dalın adımları: panel değerleri buradan dolar (zamanında çalışan program da bildirir) */
  izle(ev, k) { if (ev.tur !== "dugum" || (ev.durum !== "tamam" && ev.durum !== "hata")) return; const v = k.degerler.get(ev.id); if (ev.durum === "hata") { const key = this.m.kim.get(ev.id); if (key) this.hatalar.set(key, ev.s.hata); return; } if (ev.s.eski) { if (this.m.kim.has(ev.id)) this.kaydet(ev.id, v); return; } this.sonDeger.set(ev.id, { v, t: this.simdi }); this.kaydet(ev.id, v); }
  /** Akım gelmeyen ışıklar söner; aynı adlı ışıklardan biri yandıysa o kalır */
  isiklar(k, S) { for (const w of this.m.W.values()) if (w.tur === "ışık") { const A = w.idler.filter((id) => S.has(id)).map((id) => k.durum.get(id)?.durum); if (A.length && !A.includes("tamam") && A.includes("atla")) { this.deger.set(w.key, { acik: false, t: this.simdi }); this.haber({ tur: "deger", key: w.key }); } } }
  /** Kaynağın hatası, onu bekleyen parçada görünsün */
  hataYay(k, S, s) { if (s.ok || s.durduruldu) return; for (const h of s.hata || []) { const y = String(h.yazi || "").replace(/^[^:]{1,24}: /, ""); for (const id of S) { const key = this.m.kim.get(id); if (key && !this.m.W.get(key).giris && k.durum.get(id)?.durum === "atla" && this.altinda(h.id, id)) this.hatalar.set(key, y); } this.sonHata = { yazi: y, t: this.simdi }; } this.haber({ tur: "hata" }); }
  altinda(a, b) { const g = new Set([a]), q = [a]; while (q.length) for (const k of this.plan.alt.get(q.pop()) || []) if (!g.has(k.b)) { if (k.b === b) return true; g.add(k.b); q.push(k.b); } return a === b; }

  /** Zamanı gelen parçaları tazeler; aynı kaynağı kullananlar birlikte çalışır. zorla: hepsi · elle: kullanıcı açtı (koşulsuz eylemler de bir kez) */
  async tazele({ zorla = false, elle = false, sec = null } = {}) {
    const now = this.simdi, L = this.plan.hedef.filter((h) => (sec ? sec(h) : zorla || elle || (this.sonraki.get(h.id) ?? 0) <= now) && (h.tip !== "kez" || elle)), G = new Map(), burada = this.d.benim(this.r) || !this.id || !this.d.L.has(this.id);
    for (const h of L) { if (h.tip === "kenar" && !burada) { this.sonraki.set(h.id, now + Math.max(h.ms, 1000)); continue; } const g = h.tip === "kez" ? "kez" : String(h.ms); if (this.grup.has(g)) { if (sec) this.sonraki.set(h.id, 0); continue; } G.set(g, [...(G.get(g) || []), h]); }
    await Promise.all([...G].map(async ([g, H]) => {
      const S = new Set(H.flatMap((h) => [...h.set])), tut = new Map(); this.grup.add(g); for (const h of H) this.sonraki.set(h.id, now + h.ms);
      // koşula bağlı eylemler: az önce de tutuyorsa yeniden yapılmaz; panel açılırken tutuyorsa yalnız not edilir
      const X = H.filter((h) => h.tip === "kenar").flatMap((h) => [...h.set].filter((x) => x !== h.id && eylemMi(this.plan.by.get(x))).concat(h.id)); for (const x of X) if (this.aktif.has(x)) tut.set(x, this.aktif.get(x)); else if (!this.kenarBas.has(x)) tut.set(x, { yazi: "" });
      const k = this.kosu(S, { tut }); try { const s = await k.baslat(); for (const x of X) { this.kenarBas.add(x); if (k.durum.get(x)?.durum === "tamam") this.aktif.set(x, k.degerler.get(x)); else this.aktif.delete(x); } this.isiklar(k, S); if (!s.ok && !s.durduruldu) { this.hataYay(k, S, s); for (const h of H) if (h.ms !== SON) this.sonraki.set(h.id, now + Math.max(h.ms, 15e3)); } } finally { this.grup.delete(g); }
    }));
  }
  /** Başlatan pencereyi çalıştırır (dokunuş, kart verisi, kısa aralık). Aynı giriş sürerken gelen son değer sıraya girer */
  async baslat(id, girdi, { kenar = false, sonuncu = false } = {}) {
    const q = this.is.get(id); if (q) { if (sonuncu) q.sira = [girdi]; else if (q.sira.length < 20) q.sira.push(girdi); return q.soz; }
    const S = this.plan.dal.get(id); if (!S) return null; const is = { sira: [], t0: this.simdi }; this.is.set(id, is); this.haber({ tur: "is", key: this.m.kim.get(id) });
    is.soz = (async () => {
      let s = null; try { for (let g = girdi; ;) {
        const tut = new Map(), now = this.simdi; for (const x of S) { const v = this.sonDeger.get(x), T = TAZE[this.plan.by.get(x).tur]; if (this.plan.serbest.has(x) && v && T && now - v.t < T) tut.set(x, v.v); } const X = kenar ? this.plan.eylem.get(id) : []; for (const x of X) if (this.aktif.has(x)) tut.set(x, this.aktif.get(x)); else if (!this.kenarBas.has(x)) tut.set(x, { yazi: "" });
        const k = (is.kosu = this.kosu(S, { tetik: id, girdi: g, tut })); s = await k.baslat(); for (const x of X) { this.kenarBas.add(x); if (k.durum.get(x)?.durum === "tamam") this.aktif.set(x, k.degerler.get(x)); else this.aktif.delete(x); } this.isiklar(k, S); this.hataYay(k, S, s); if (!is.sira.length || s.durduruldu) break; g = is.sira.shift();
      } } finally { this.is.delete(id); this.haber({ tur: "is", key: this.m.kim.get(id), bitti: true, ok: !!s?.ok, text: s?.text || "" }); this.sakla(); } return s;
    })(); return is.soz;
  }
  /** Kullanıcı bir girişe dokundu. ara: sürükleme sürüyor. Basılı iş sürüyorsa düğmeye yeniden basmak onu durdurur */
  async dokun(key, v, { ara = false } = {}) {
    const w = this.m.W.get(key); if (!w?.giris) return null; const t = this.simdi; if (w.tur === "düğme") { const S = w.idler.map((id) => this.is.get(id)).filter((x) => x && t - x.t0 > 1500); if (S.length) { for (const x of S) { x.sira = []; x.kosu?.durdur(); } return null; } }
    else { if (w.tur === "sürgü") { const [a, b] = [Math.min(...w.aralik), Math.max(...w.aralik)]; v = +Math.max(a, Math.min(b, Math.round((v - a) / w.adim) * w.adim + a)).toFixed(4); } if (w.tur === "anahtar") v = !!v; if (w.tur === "kutu") v = String(v ?? "").trim(); if (w.tur === "sürgü" && ara && this.girdi.get(key) === v) return null; this.girdi.set(key, v); this.dokunus.set(key, t); this.haber({ tur: "girdi", key }); }
    const g = this.girdiDeger(w, v), L = w.idler.map((id) => this.baslat(id, g, { sonuncu: w.tur !== "düğme" })); this.tazele({ sec: (h) => h.tip !== "kez" && w.idler.some((id) => h.girdi.has(id)) }); const R = await Promise.all(L); return R.find((s) => s && !s.ok) || R[0] || null;
  }
  // ------------------------------------------------------------ sayaç
  sayacIs(key, is) {
    const w = this.m.W.get(key), s = this.sayac.get(key), t = this.simdi; if (!w || !s) return; if (is === "gec") is = s.durum === "calis" ? "duraklat" : "baslat";
    if (is === "baslat") { if (s.durum === "calis") return; if (s.durum !== "ara" || s.kalan <= 0) s.kalan = w.sure; s.sure = w.sure; s.son = t + s.kalan; s.durum = "calis"; } else if (is === "duraklat" && s.durum === "calis") { s.kalan = Math.max(0, s.son - t); s.durum = "ara"; } else if (is === "sifirla") Object.assign(s, { durum: "dur", kalan: w.sure, son: 0 }); this.haber({ tur: "sayac", key }); this.sakla(); this.d.canliBak();
  }
  kalan(key) { const s = this.sayac.get(key); return !s ? 0 : s.durum === "calis" ? Math.max(0, s.son - this.simdi) : s.kalan; }
  sayacBitti(w, s, gec) { Object.assign(s, { durum: "dur", kalan: w.sure, son: 0 }); this.haber({ tur: "sayac", key: w.key, bitti: true }); this.sakla(); const ardi = w.idler.some((id) => this.plan.dal.get(id)?.size > 1); this.d.haber({ tur: "sayac", ad: w.ad, id: this.id }); if (!ardi || gec) this.d.o.soyle?.(gec ? `“${w.ad}” süresi, ben kapalıyken dolmuş, ${this.d.hitap}.` : `“${w.ad}” süresi doldu, ${this.d.hitap}.`, { key: "sayac-" + sade(w.ad) }); if (ardi && !gec) for (const id of w.idler) this.baslat(id, { yazi: sureYaz(w.sure) }).catch(() => {}); }

  // ------------------------------------------------------------ zaman
  /** Saniyede birkaç kez çağrılır; iş yoksa hemen döner */
  tik() {
    const t = this.simdi; for (const [key, s] of this.sayac) if (s.durum === "calis" && t >= s.son) { const w = this.m.W.get(key); if (w) this.sayacBitti(w, s, t - s.son > 2 * DK); else s.durum = "dur"; } if (!this.acik) return;
    if (this.plan.hedef.some((h) => h.tip !== "kez" && (this.sonraki.get(h.id) ?? 0) <= t)) this.tazele().catch((e) => console.warn("panel:", e));
    for (const n of this.p.dugum) if (n.tur === "her") { const a = sure(n.d.süre) || 0; if (a && a < DK) { const k = "her|" + n.id; if ((this.sonraki.get(k) ?? 0) <= t) { this.sonraki.set(k, t + Math.max(500, a)); this.baslat(n.id, null, { kenar: true }).catch(() => {}); } } }
    this.durumBak(t); this.kartBak(t);
  }
  /** Ses, parlaklık, tema gibi gerçek durumlar: bağlı girişler bunlara uyar (kullanıcı az önce dokunmadıysa) */
  async durumBak(t) {
    const B = [...this.m.W.values()].filter((w) => w.bag && !w.bag.startsWith("#")); if (!B.length || this.durT > t || !this.h.durum) return; this.durT = t + 3000; let d; try { d = await this.h.durum([...new Set(B.map((w) => w.bag.replace("!", "")))]); } catch { this.durT = t + 15e3; return; }
    for (const w of B) { const ters = w.bag[0] === "!", v = d?.[ters ? w.bag.slice(1) : w.bag]; if (v === undefined || v === null || this.simdi - (this.dokunus.get(w.key) || 0) < 2500 || w.idler.some((id) => this.is.has(id))) continue; const y = w.tur === "anahtar" ? !!v !== ters : +v; if (this.girdi.get(w.key) !== y) { this.girdi.set(w.key, y); this.haber({ tur: "girdi", key: w.key, disaridan: true }); } }
  }
  /** Karttan gelen satırlar: “seri” başlatan pencereler */
  async kartBak(t) {
    const S = this.p.dugum.filter((n) => n.tur === "seri"); if (!S.length || this.kart.is || this.kart.t > t || !this.h.kartSatir) return; this.kart.is = true; this.kart.t = t + 250;
    try { const r = await this.h.kartSatir({ port: S.find((n) => n.d.port)?.d.port || "", hiz: sayi(S.find((n) => n.d.hız)?.d.hız) || 9600, son: this.kart.son }); this.kart.hata = ""; if (r.son < this.kart.son) this.kart.son = 0; const ilk = !this.kart.son; this.kart.son = r.son; for (const [, s] of ilk ? (r.satir || []).slice(-3) : r.satir || []) { const o = satirOku(s); if (o) for (const n of S) { const q = n.d.ad ? sade(n.d.ad).replace(/[\s_]/g, "") : "", k = q && Object.keys(o).find((x) => sade(x).replace(/[\s_]/g, "") === q); if (q && !k) continue; this.baslat(n.id, k ? { ...o, yazi: o[k], sayı: sayi(o[k]) ?? "" } : o, { sonuncu: true }).catch(() => {}); } } } catch (e) { this.kart.t = t + 5000; if (this.kart.hata !== e.message) { this.kart.hata = e.message; this.sonHata = { yazi: e.message, t: this.simdi }; this.haber({ tur: "hata" }); } } finally { this.kart.is = false; }
  }
  /** Saklanan bir değer değişti: onu gösteren ve ona bağlı parçalar hemen tazelenir */
  hafizaDegisti(k) { const H = this.plan.hedef.filter((h) => h.hafiza.has(k)); for (const w of this.m.W.values()) { if (w.bag?.startsWith("#") && this.hafizadan(w)) this.haber({ tur: "girdi", key: w.key }); if (TUR.get(w.tur).kendi && anahtar(w.d.ad || (w.tur === "notlar" ? "notlar" : "yapılacaklar")) === k) this.haber({ tur: "deger", key: w.key }); } if (H.length && (this.acik || this.bakan.size)) { clearTimeout(this.hT); this.hT = setTimeout(() => this.tazele({ sec: (h) => h.tip !== "kez" && H.includes(h) }).catch(() => {}), 20); } }
  /** Yapay zekâya ve sese: "İşlemci yüzde 12, Bellek yüzde 40" */
  ozet(n = 8) { const L = []; for (const w of this.m.W.values()) { if (w.giris) continue; const v = this.deger.get(w.key); if (!v) continue; const s = typeof v.v === "number" ? (w.birim === "%" ? `yüzde ${yazi(v.v)}` : `${yazi(v.v)}${w.birim ? " " + w.birim : ""}`) : v.metin || (v.liste ? `${v.liste.length} satır` : v.satir ? `${v.satir.length} satır` : "acik" in v ? (v.acik ? "yanıyor" : "sönük") : ""); if (s) L.push(`${w.ad || buyukAd(w.tur)} ${s}`.slice(0, 120)); } return L.slice(0, n).join(", "); }
  kapat() { for (const x of this.is.values()) { x.sira = []; x.kosu?.durdur(); } this.sakla(); }
}
export { HAZIR };
