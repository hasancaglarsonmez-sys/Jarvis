// Dallar: kayıtlı programlar. Adıyla ve sözüyle bulunur, saatinde ve olay olunca kendiliğinden çalışır; çalışırken ekran onu canlı çizer (sahne).
// Program metni (kod) gerçeğin kendisidir: PC'de çalışma klasöründe dallar/<ad>.dal dosyası, telefonda cihazın belleği. Bu dosya ekran ve ağ bilmez (Node testleri).

import { kucuk, sade, saatOku, sayi, siradaki, sure, sureYaz, tarihOku, yakin } from "./deger.js";
import { TUR, altYazi } from "./dugum.js";
import { denetle, hataYazi, oku, yaz } from "./dil.js";
import { Canli, panelVar } from "./canli.js";
import { Kosu } from "./kos.js";
import { cevir, saatEki, sozUyar, yonet } from "./soz.js";

const DK = 60e3, GEC = 20 * DK, two = (n) => String(n).padStart(2, "0"), GUN_AD = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];
export const kimlikYap = (ad) => sade(ad).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "dal";
export const tetikler = (p) => p.dugum.filter((n) => TUR.get(n.tur)?.grup === "tetik" && n.tur !== "başla" && n.tur !== "seri");
/** Yalnız bilgisayarda yapılabilen pencereler: böyle bir dal telefondan kurulsa da PC'de çalışır. */
const PC_ISI = new Set(["aç", "kapat", "pencere", "ses", "parlaklık", "müzik", "tuş", "yaz", "komut", "güç", "ekran", "sistem", "yükle", "kart", "açılınca", "boşta", "pc", "çalan", "seri"]), IZIN = /^(?:güç|komut|pi|araç|pc|gönder)$/;
/** Tetiğin sözle anlatımı: "her gün 08:00’de", "“film modu” dediğinizde" */
export function tetikSozu(n) {
  const d = n.d || {}; switch (n.tur) {
    case "saat": { const s = saatOku(d.zaman); if (!s) return ""; const hm = `${two(s.h)}:${two(s.m)}`, g = s.gun.join(""); return `${!g ? "her gün" : g === "12345" ? "hafta içi her gün" : g === "06" ? "hafta sonları" : s.gun.map((i) => GUN_AD[i]).join(", ") + (s.gun.length > 1 ? " günleri" : " günü")} ${hm}${saatEki(hm)}`; }
    case "tarih": { const t = tarihOku(d.zaman); if (!t) return ""; const x = new Date(t), hm = `${two(x.getHours())}:${two(x.getMinutes())}`; return `${x.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })} ${hm}${saatEki(hm)}`; }
    case "her": return `${sureYaz(sure(d["süre"]) || 0)} arayla`; case "söz": return `“${(d["sözler"] || []).join("” ya da “")}” dediğinizde`; case "açılınca": return "her açılışta"; case "dönünce": return "siz dönünce"; case "boşta": return `${sureYaz(sure(d["süre"]) || 0)} boş kalınca`;
    case "olay": return d.olay === "pil azaldı" ? `pil yüzde ${d["eşik"] || 20}’nin altına inince` : { "proje bitti": "proje bitince", "görev bitti": "görev bitince", "görev olmadı": "bir görev başarısız olunca", "şarj takıldı": "şarja takılınca", "şarj çıktı": "şarjdan çıkınca", "internet geldi": "internet gelince", "internet gitti": "internet kopunca", "pc bağlandı": "bilgisayar bağlanınca" }[d.olay] || String(d.olay || ""); } return "";
}

export class Dallar {
  /**
   * h: cihaz köprüsü (kopru.js) · depo: { liste(), yaz(kayıt), sil(id), al(id, tetik, an) → bu an bana mı ait, izin(id)? } · cihaz: "pc" ya da telefonun kimliği
   * pano: PanoDepo (panellerin son değerleri) · pcDurum(söz) → sözün değiştirdiği durumun adı ("karanlik") · hazirlik(sahne, signal): ekran programı açıp dizene kadar bekletir · soyle(text, { key }): Jarvis kendiliğinden söylesin · hitap() · bosta() → ms · pil() → { percent, plugged } | null · pcVar(): telefonda PC bağlı mı
   */
  constructor(o) { this.o = o; this.h = o.h; this.cihaz = o.cihaz || "pc"; this.L = new Map(); this.calisan = new Map(); this.dinleyen = new Set(); this.sahne = null; this.sonGecici = null; this.bekleyen = null; this.atildi = {}; this.enBos = 0; this.bosAtti = new Set(); this.pil0 = null; this.pilAtti = new Set(); this.no = 0; this.hazir = false; this.canlilar = new Map(); this.h.hafiza?.on((k) => { for (const c of this.canlilar.values()) c.hafizaDegisti(k); }); }
  on(fn) { this.dinleyen.add(fn); return () => this.dinleyen.delete(fn); }
  haber(ev) { for (const fn of this.dinleyen) { try { fn(ev); } catch (e) { console.error("dal:", e); } } }
  get simdi() { return this.h.simdi(); }
  get hitap() { return this.o.hitap?.() || "efendim"; }

  // ------------------------------------------------------------ kayıt
  koy(r) { const p = oku(r.kod || ""); const H = denetle(p).filter((x) => x.tur === "hata"), k = { ...r, p, ad: p.ad || r.ad || r.id, hata: H, acik: p.acik !== false }; this.L.set(r.id, k); this.canliKur(k); return k; }
  async yukle() { const L = await this.o.depo.liste(); if (!Array.isArray(L)) return; const eski = this.L; this.L = new Map(); for (const r of L) if (r?.id && !r.silindi) { const e = eski.get(r.id); this.L.set(r.id, e && e.kod === r.kod ? { ...e, ...r, p: e.p, ad: e.ad, hata: e.hata, acik: e.acik } : this.koy(r)); } for (const id of [...this.canlilar.keys()]) if (!this.L.has(id) && !id.startsWith("~")) this.panelKapat(id); this.hazir = true; this.haber({ tur: "liste" }); }
  /** Bu cihazda kendiliğinden başlar mı? */
  benim(r) { return (r.cihaz || "pc") === this.cihaz; }
  /** Ekranda ve yapay zekâya verilen liste: en son kullanılan üstte */
  hepsi() { return [...this.L.values()].map((r) => { const T = tetikler(r.p); return { id: r.id, ad: r.ad, panel: panelVar(r.p), panelAcik: this.canlilar.has(r.id), acik: r.acik, hata: r.hata.length, cihaz: r.cihaz || "pc", burada: this.benim(r), son: r.son || 0, sonuc: r.sonuc || "", kez: r.kez || 0, calisiyor: this.calisan.has(r.id), sonraki: r.acik ? this.sonraki(r) : 0, ne: T.map(tetikSozu).filter(Boolean).join("; "), pencere: r.p.dugum.length, at: r.at || 0, bitti: r.acik === false && T.length > 0 && T.every((t) => TUR.get(t.tur).birkez) }; }).sort((a, b) => (a.sonraki || 9e15) - (b.sonraki || 9e15) || Math.max(b.son, b.at) - Math.max(a.son, a.at)); }
  sonraki(r) { let m = 0; for (const t of tetikler(r.p)) { let s = 0; if (t.tur === "saat") { const z = saatOku(t.d.zaman); s = z ? siradaki(z, this.simdi) : 0; } else if (t.tur === "tarih") { s = tarihOku(t.d.zaman); if (s < this.simdi) s = 0; } else if (t.tur === "her") { const a = Math.max(DK, sure(t.d["süre"]) || 0), d = r.acildi || r.at || this.simdi; s = d + (Math.floor((this.simdi - d) / a) + 1) * a; } if (s && (!m || s < m)) m = s; } return m; }
  /** Adı söylenen dal: tam ad, sonra başlangıcı, sonra yakın yazılış */
  bul(ad) { const q = sade(ad).replace(/["“”'’]/g, "").trim(); if (!q) return null; const L = [...this.L.values()]; return this.L.get(String(ad)) || L.find((r) => sade(r.ad) === q) || L.find((r) => r.id === kimlikYap(ad)) || L.find((r) => sade(r.ad).startsWith(q) && q.length > 3) || L.find((r) => sade(r.ad) === sade(yakin(q, L.map((x) => sade(x.ad))) || " ")) || null; }
  /** Program metnini kaydeder; hatalıysa kaydetmez, satır satır söyler. id: üzerine yazılacak dal */
  async kaydet(kod, { id = "", ad = "", cihaz = "" } = {}) {
    let p = oku(kod); if (ad) { p.ad = ad; kod = yaz(p); p = oku(kod); } const H = denetle(p), E = H.filter((x) => x.tur === "hata"); if (E.length) return { ok: false, text: hataYazi(E), hata: E }; if (!p.dugum.length) return { ok: false, text: "Dalda pencere yok.", hata: [] };
    if (!p.ad || p.ad === "Adsız") { p.ad = this.bosAd("Dal"); kod = yaz(p); } const eski = (id && this.L.get(id)) || this.bul_(p.ad), kid = eski?.id || kimlikYap(p.ad), T = tetikler(p), pcIsi = p.dugum.some((n) => PC_ISI.has(n.tur));
    const r = { id: kid, kod, at: this.simdi, acildi: this.simdi, cihaz: cihaz || (eski ? eski.cihaz : "") || (this.cihaz !== "pc" && this.o.pcVar?.() && pcIsi ? "pc" : this.cihaz), son: eski?.son || 0, sonuc: eski?.sonuc || "", kez: eski?.kez || 0 }; for (const k of Object.keys(this.atildi)) if (k.startsWith(kid + "/")) delete this.atildi[k];
    await this.o.depo.yaz(r); const k = this.koy(r); if (id && id !== kid && this.L.has(id)) await this.sil(id); this.haber({ tur: "liste", id: kid }); if (T.length && k.acik && this.benim(k) && p.dugum.some((n) => IZIN.test(n.tur))) this.o.depo.izin?.(kid)?.catch?.(() => {});
    return { ok: true, id: kid, ad: k.ad, text: "", uyari: H.filter((x) => x.tur === "uyari"), ne: k.acik ? T.map(tetikSozu).filter(Boolean).join("; ") : "", yer: k.cihaz === "pc" ? "pc" : "telefon" };
  }
  bul_(ad) { const q = sade(ad); return [...this.L.values()].find((r) => sade(r.ad) === q) || null; }
  bosAd(ad) { if (!this.bul_(ad)) return ad; for (let i = 2; ; i++) if (!this.bul_(`${ad} ${i}`)) return `${ad} ${i}`; }
  async sil(id) { const r = this.L.get(id); if (!r) return false; this.calisan.get(id)?.kosu.durdur("silindi"); this.panelKapat(id); this.o.pano?.yaz(id, null); this.L.delete(id); await this.o.depo.sil(id); if (this.sahne?.id === id) this.sahne = null; this.haber({ tur: "liste", id }); return true; }
  /** Kendiliğinden başlamayı açar/kapatır (metindeki “kapalı” sözcüğü) */
  async ac(id, on) { const r = this.L.get(id); if (!r) return false; if (r.acik === on) return true; r.p.acik = on; const k = this.koy({ ...r, kod: yaz(r.p), at: this.simdi, acildi: this.simdi }); await this.o.depo.yaz(this.ham(k)); this.haber({ tur: "liste", id }); return true; }
  ham(r) { return { id: r.id, kod: r.kod, at: r.at, acildi: r.acildi, cihaz: r.cihaz, son: r.son, sonuc: r.sonuc, kez: r.kez }; }

  // ------------------------------------------------------------ çalıştırma
  /** Ekranda göster (çalıştırmadan): x kimlik, ad ya da { kod, ad } */
  goster(x, { ac = false } = {}) { const r = typeof x === "string" ? this.L.get(x) || this.bul(x) : x?.id ? this.L.get(x.id) || x : x; if (!r) return null; const p = r.p || oku(r.kod || ""); this.sahne = { id: r.id && this.L.has(r.id) ? r.id : "", ad: p.ad || r.ad || "Dal", kod: r.kod || yaz(p), p, kosu: this.calisan.get(r.id)?.kosu || null, t: this.simdi, neden: "goster" }; this.haber({ tur: "sahne", ac }); return this.sahne; }
  /**
   * Bir dalı çalıştırır → { ok, text, durduruldu }. x: kimlik/ad ya da { kod } (kayıtsız, bir kerelik).
   * tetik: başlatan pencerenin kimliği · girdi: verilen söz · elle: kullanıcı istedi (bitince/olmayınca söylenir) · signal: dışarıdan durdurma
   */
  async calistir(x, { tetik = "", girdi = null, elle = true, gorsel = true, signal = null, derin = 0 } = {}) {
    const r = typeof x === "string" ? this.L.get(x) || this.bul(x) : x; if (!r) return { ok: false, text: `“${x}” adında bir dal yok.` }; const kayitli = !!r.id && this.L.has(r.id), id = kayitli ? r.id : "~" + ++this.no, p = r.p || oku(r.kod || "");
    if (kayitli && this.calisan.has(id)) return { ok: false, text: `“${p.ad}” zaten çalışıyor.` }; if (derin > 6) return { ok: false, text: "Dallar birbirini çağırıp duruyor." }; const H = denetle(p).filter((h) => h.tur === "hata"); if (H.length) return { ok: false, text: hataYazi(H), hata: H };
    const panel = panelVar(p); if (panel && !tetik) { const c = this.panelAc(kayitli ? id : { kod: r.kod || yaz(p), p }, { elle }), b = p.dugum.find((n) => n.tur === "başla"); if (b) c.baslat(b.id, girdi).catch(() => {}); await c.ilk; return { ok: true, panel: c.id, text: c.ozet() || "panel ekranda" }; }   // panelli program "çalışmaz", ekrana açılır
    const canli = panel ? this.canli(kayitli ? id : { kod: r.kod || yaz(p), p }) : null, S = canli?.plan.dal.get(tetik) || null, kosu = new Kosu(p, { ...this.h, izinli: kayitli ? id : "", dal: (ad, g, o = {}) => this.calistir(ad, { girdi: g, elle: false, signal: o.signal, derin: derin + 1 }), sayac: (x) => canli?.sayacIs(canli.m.kim.get(x), "baslat") }, { tetik, girdi, gorsel, derin, yalniz: S, hazir: S ? canli.hazirlar(S) : null, degis: (ev) => { if (canli) canli.izle(ev, kosu); this.haber({ ...ev, tur: "kosu", olay: ev.tur, id, kosu }); } }), dur = () => kosu.durdur(); signal?.addEventListener("abort", dur);
    this.calisan.set(id, { kosu, r: kayitli ? r : { id, ad: p.ad, kod: r.kod || yaz(p), p } }); if (!kayitli) this.sonGecici = { kod: r.kod || yaz(p), ad: p.ad }; if (gorsel && !derin) this.sahne = { id: kayitli ? id : "", ad: p.ad, kod: r.kod || yaz(p), p, kosu, t: this.simdi, neden: elle ? "elle" : "tetik" }; this.haber({ tur: "basladi", id, ad: p.ad || "Dal", elle, kosu, derin });
    if (gorsel && !derin) await this.o.hazirlik?.(this.sahne, kosu.signal)?.catch?.(() => {});   // pencereler açılıp kablolar takılsın
    let s; try { s = await kosu.baslat(); } finally { this.calisan.delete(id); signal?.removeEventListener("abort", dur); } if (S) { canli.isiklar(kosu, S); canli.sakla(); if (!canli.bakan.size && !canli.saysa) this.canlilar.delete(canli.id); }
    if (kayitli && this.L.get(id)) { const k = this.L.get(id); k.son = this.simdi; k.sonuc = s.durduruldu ? "durduruldu" : s.ok ? "tamam" : "hata: " + s.text.slice(0, 160); k.kez = (k.kez || 0) + 1; await this.o.depo.yaz({ ...this.ham(k), yalnizSon: true }).catch(() => {}); }
    this.haber({ tur: "bitti", id, ad: p.ad || "Dal", sonuc: s, elle, kosu, derin }); if (!derin && !s.durduruldu) this.sonSoz(p, s, elle, kosu); return s;
  }
  /** İş bitince ya da olmayınca kendiliğinden söylenen söz; dal zaten konuştuysa susar */
  sonSoz(p, s, elle, kosu) { const konustu = p.dugum.some((n) => n.tur === "söyle" && kosu.durum.get(n.id)?.durum === "tamam"); if (!s.ok) this.o.soyle?.(`“${p.ad}” dalı tamamlanamadı, ${this.hitap}: ${String(s.hata?.[0]?.yazi || s.text).replace(/^[^:]{1,24}: /, "").replace(/[.]+$/, "")}.`, { key: "dal-" + kimlikYap(p.ad) }); else if (elle && !konustu && kosu.t1 - kosu.t0 > 9000) this.o.soyle?.(`“${p.ad}” tamamlandı, ${this.hitap}.`, { key: "dal-" + kimlikYap(p.ad) }); }
  /** Çalışanı durdurur; ad boşsa hepsini → durdurulanların adları */
  dur(ad = "") { const r = ad ? this.L.get(ad) || this.bul(ad) : null, L = [...this.calisan].filter(([id]) => !ad || id === r?.id); for (const [, x] of L) x.kosu.durdur("durduruldu"); if (!ad) this.yanit(null); return L.map(([, x]) => x.r.ad); }

  // ------------------------------------------------------------ paneller: düğme, sürgü, gösterge… bulunan programların canlı penceresi
  /** Programın canlı hâli (yoksa kurulur). x: kimlik, ad ya da { kod } (kaydedilmemiş; "~" kimlikli önizleme) */
  canli(x) { const r = typeof x === "string" ? this.L.get(x) || this.bul(x) || null : { id: "~onizleme", ...x, p: x.p || oku(x.kod || "") }; if (!r) return this.canlilar.get(x) || null; let c = this.canlilar.get(r.id); if (c) { if (c.r !== r && typeof x !== "string") c.kur(r); return c; } c = new Canli(this, r, { depo: this.o.pano || null }); this.canlilar.set(r.id, c); return c; }
  canliKur(r) { const c = this.canlilar.get(r.id); if (!c) return; if (r.hata.length) return; if (!panelVar(r.p)) return this.panelKapat(r.id); if (c.r.kod === r.kod) { c.r = r; return; } c.kur(r); this.haber({ tur: "panel", id: c.id, ad: c.m.ad, canli: c, yenile: true }); c.tazele({ zorla: true }).catch(() => {}); }
  /** Paneli ekrana getirir → Canli. elle: kullanıcı istedi (bir kerelik eylemler de yapılır) · sessiz: açılışta geri gelen panel */
  panelAc(x, { elle = true, sessiz = false } = {}) { const c = this.canli(x); if (!c || !panelVar(c.p)) return null; c.ilk = Promise.race([c.tazele({ zorla: true, elle }).catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))]); this.canliBak(); this.haber({ tur: "panel", id: c.id, ad: c.m.ad, canli: c, sessiz, ac: !sessiz }); return c; }
  /** Panel ekrandan kalkar (sayacı süren panel arkada saymayı sürdürür) → kapandı mı */
  panelKapat(id) { const c = this.canlilar.get(id); if (!c) return false; c.sakla(); if (!c.saysa || !this.L.has(id)) { c.kapat(); this.canlilar.delete(id); } this.haber({ tur: "panel-kapat", id }); return true; }
  /** Açık panel ya da sayan sayaç varken saniyede dört kez bakılır; yoksa durur */
  canliBak() { if (this.canliT) return; this.canliT = setInterval(() => { let n = 0; for (const c of [...this.canlilar.values()]) { if (c.bakan.size || c.saysa) n++; c.tik(); } if (!n && (this.canliBos = (this.canliBos || 0) + 1) > 40) { clearInterval(this.canliT); this.canliT = 0; } else if (n) this.canliBos = 0; }, 250); this.canliT.unref?.(); }

  // ------------------------------------------------------------ soru: "sor" penceresi kullanıcının sıradaki sözünü bekler
  sor(q, { signal } = {}) { this.yanit(null); return new Promise((ok) => { const b = (this.bekleyen = { q, t: this.simdi, ok: (a) => { if (this.bekleyen === b) this.bekleyen = null; ok(a || ""); this.haber({ tur: "soru", acik: false }); } }); signal?.addEventListener("abort", () => b.ok("")); this.haber({ tur: "soru", acik: true, q }); }); }
  /** Kullanıcının sözü bekleyen sorunun yanıtıysa alınır → true */
  yanit(text) { if (!this.bekleyen) return false; this.bekleyen.ok(text === null ? "" : String(text).trim()); return true; }

  // ------------------------------------------------------------ kendiliğinden başlama
  /** an: başlangıç anı (aynısı bir kez çalışır) · bosluk: başka pencere bu kadar yakında çalıştırdıysa bırakılır */
  async at(r, t, an, girdi = null, bosluk = 0) {
    const k = `${r.id}/${t.id}`; if (this.atildi[k] === an) return false; this.atildi[k] = an; if (this.calisan.has(r.id)) return false; if (this.o.depo.al && !(await this.o.depo.al(r.id, t.id, an, bosluk).catch(() => true))) return false;
    if (TUR.get(t.tur).birkez && tetikler(r.p).every((x) => TUR.get(x.tur).birkez)) await this.ac(r.id, false); this.calistir(r.id, { tetik: t.id, girdi, elle: false }).catch((e) => console.warn("dal:", e)); return true;
  }
  /** 15 saniyede bir: saat, tarih, düzenli aralık, boşta/dönüş, pil */
  async tik() {
    if (this.tikte) return; this.tikte = true; try {
      const now = this.simdi, bos = this.o.bosta?.() ?? 0, pil = this.o.pil?.() ?? null, donus = bos < 45e3 && this.enBos >= DK ? this.enBos : 0;
      for (const r of [...this.L.values()]) {
        if (!r.acik || r.hata.length || !this.benim(r)) continue; for (const t of tetikler(r.p)) {
          const k = `${r.id}/${t.id}`, dogdu = r.acildi || r.at || 0; if (t.tur === "saat") { const z = saatOku(t.d.zaman), an = z ? siradaki(z, now - GEC) : 0; if (an && an <= now && an > dogdu - DK) await this.at(r, t, an); }
          else if (t.tur === "tarih") { const an = tarihOku(t.d.zaman); if (an && an <= now) { if (now - an <= GEC) await this.at(r, t, an); else { await this.ac(r.id, false); this.o.soyle?.(`“${r.ad}” dalının saati, ben kapalıyken geçmiş, ${this.hitap}; çalıştırmadım.`, { key: "dal-gec-" + r.id }); } } }
          else if (t.tur === "her") { if ((sure(t.d["süre"]) || 0) < DK && panelVar(r.p)) continue; const a = Math.max(DK, sure(t.d["süre"]) || 0), n = Math.floor((now - dogdu) / a), an = dogdu + n * a; if (n > 0 && now - an <= Math.max(DK, Math.min(a / 4, 5 * DK)) && (r.son || 0) < an) await this.at(r, t, an); }
          else if (t.tur === "boşta") { const a = sure(t.d["süre"]) || 0; if (a && bos >= a && !this.bosAtti.has(k)) { this.bosAtti.add(k); await this.at(r, t, now, null, DK); } }
          else if (t.tur === "dönünce") { if (donus && donus >= (sure(t.d["süre"]) || 10 * DK)) await this.at(r, t, now, null, DK); }
          else if (t.tur === "olay" && t.d.olay === "pil azaldı" && pil) { const e = sayi(t.d["eşik"]) ?? 20; if (pil.percent <= e && !pil.plugged) { if (!this.pilAtti.has(k)) { this.pilAtti.add(k); if (this.pil0) await this.at(r, t, now, `Pil yüzde ${Math.round(pil.percent)}`, DK); } } else if (pil.plugged || pil.percent > e + 3) this.pilAtti.delete(k); }
        }
      }
      if (pil) { if (this.pil0 && this.pil0.plugged !== pil.plugged) this.olay(pil.plugged ? "şarj takıldı" : "şarj çıktı", `Pil yüzde ${Math.round(pil.percent)}`); this.pil0 = { ...pil }; } if (bos < 45e3) { this.enBos = 0; this.bosAtti.clear(); } else this.enBos = Math.max(this.enBos, bos);
      for (const r of [...this.L.values()]) if (this.benim(r) && !r.acik && r.son && now - r.son > 7 * 864e5) { const T = tetikler(r.p); if (T.length && T.every((t) => TUR.get(t.tur).birkez)) await this.sil(r.id); }
    } finally { this.tikte = false; }
  }
  /** Uygulamanın bildirdiği olay: "proje bitti", "görev bitti", "internet geldi", "açılınca"… */
  async olay(ad, girdi = null) { const now = this.simdi; for (const r of [...this.L.values()]) if (r.acik && !r.hata.length && this.benim(r)) for (const t of tetikler(r.p)) if ((t.tur === "olay" && t.d.olay === ad && ad !== "pil azaldı") || t.tur === ad) await this.at(r, t, ad !== "açılınca" ? now : this.cihaz === "pc" ? 1 : Math.floor(now / GEC), girdi, ad === "açılınca" ? 0 : 2500); }
  basla(ms = 15e3) { clearInterval(this.sayac); this.sayac = setInterval(() => this.tik().catch((e) => console.warn("dal:", e)), ms); this.sayac.unref?.(); return this.tik(); }

  // ------------------------------------------------------------ söz
  /** Kayıtlı dalların başlatan sözleri (yapay zekâ ve ses için) */
  sozler() { return [...this.L.values()].filter((r) => r.acik && !r.hata.length).flatMap((r) => tetikler(r.p).filter((t) => t.tur === "söz").flatMap((t) => (t.d["sözler"] || []).map((s) => ({ soz: s, id: r.id, tetik: t.id, ad: r.ad })))); }
  /**
   * Kullanıcının sözü dallarla mı ilgili? → { text, ok, sessiz } ya da null (söz başka yere aittir).
   * faz 1: bekleyen soru, başlatan sözler, dalları yönetme · faz 2: çok basamaklı cümleden program kurma. tek: tek basamak da kabul (yapay zekâ yok)
   */
  async soyle(text, { faz = 0, tek = false } = {}) {
    text = String(text || "").trim(); if (!text) return null; const A = this.hitap;
    if (faz !== 2) {
      if (this.bekleyen) { this.yanit(text); return { ok: true, text: "", sessiz: true }; }
      for (const s of this.sozler()) { const u = sozUyar(s.soz, text); if (u) { if (this.calisan.has(s.id)) return { ok: true, text: `“${s.ad}” zaten çalışıyor, ${A}.` }; this.calistir(s.id, { tetik: s.tetik, girdi: u.girdi }).catch(() => {}); return { ok: true, text: `“${s.ad}” başlıyor, ${A}.`, id: s.id }; } }
      const y = yonet(text, [...this.L.values()].map((r) => r.ad)); if (y) { const c = await this.yonetim(y); if (c) return c; }
    }
    if (faz !== 1) { const c = cevir(text, { now: this.simdi, tek, projeVar: this.o.projeVar }); if (c) return this.uygula(c); } return null;
  }
  /** Cümleden kurulan program: başlatanı varsa kaydedilir, yoksa hemen çalışır */
  async uygula(c) {
    const A = this.hitap; if (c.kaydet) { const ayni = this.bul_(c.ad); if (ayni && ayni.kod !== c.kod && !tetikler(ayni.p).some((t) => t.tur === "söz")) c = { ...c, ad: this.bosAd(c.ad) }; const r = await this.kaydet(c.kod, { ad: c.ad }); if (!r.ok) return { ok: false, text: `Dalı kuramadım, ${A}: ${r.text}` }; this.goster(r.id); return { ok: true, id: r.id, text: `Kurdum, ${A}. “${r.ad}” dalı ${r.ne || c.ne || "adını söyleyince"} çalışacak.` }; }
    this.calistir({ kod: c.kod }, {}).catch(() => {}); return { ok: true, text: c.malzeme ? `${c.malzeme} bağlanıyor, ${A}.` : c.ne ? `Anlaşıldı, ${A}; ${c.ne}.` : `Hemen, ${A}.` };
  }
  async yonetim(y) {
    const A = this.hitap, r = y.ad ? this.bul(y.ad) : null; switch (y.is) {
      case "liste": { const L = this.hepsi(); this.haber({ tur: "goster-liste" }); return { ok: true, text: L.length ? `${L.length} dalınız var, ${A}: ${L.slice(0, 5).map((x) => x.ad).join(", ")}${L.length > 5 ? " ve diğerleri" : ""}.` : `Henüz kayıtlı dalınız yok, ${A}. Örneğin “film modu dediğimde sesi 40 yap ve Netflix'i aç” diyebilirsiniz.` }; }
      case "calistir": { if (!r) return null; if (this.calisan.has(r.id)) return { ok: true, text: `“${r.ad}” zaten çalışıyor, ${A}.` }; if (r.hata.length) return { ok: false, text: `“${r.ad}” dalında yanlışlık var, ${A}: ${r.hata[0].yazi}` }; this.calistir(r.id, {}).catch(() => {}); return { ok: true, id: r.id, text: `“${r.ad}” başlıyor, ${A}.` }; }
      case "dur": { const L = this.dur(y.ad); return L.length ? { ok: true, text: `“${L.join("”, “")}” durdu, ${A}.` } : y.ad ? { ok: true, text: `“${r?.ad || y.ad}” şu an çalışmıyor, ${A}.` } : null; }
      case "sil": if (!r) return null; await this.sil(r.id); return { ok: true, text: `“${r.ad}” dalını sildim, ${A}.` };
      case "ac": case "kapa": if (!r) return null; if (!tetikler(r.p).length) return { ok: true, text: `“${r.ad}” zaten yalnız siz isteyince çalışıyor, ${A}.` }; await this.ac(r.id, y.is === "ac"); return { ok: true, text: y.is === "ac" ? `“${r.ad}” yeniden kendiliğinden çalışacak, ${A}.` : `“${r.ad}” artık kendiliğinden çalışmayacak, ${A}.` };
      case "goster": if (!r) return null; this.goster(r.id, { ac: true }); return { ok: true, id: r.id, text: `“${r.ad}” ekranda, ${A}.` };
      case "yeni": this.goster({ kod: 'dal "Yeni dal"\n', ad: "Yeni dal" }, { ac: true }); return { ok: true, text: `Boş bir dal açtım, ${A}. Ne yapmasını istersiniz?` };
      case "kaydet": { const g = this.sonGecici; if (!g) return { ok: false, text: `Kaydedecek bir dal yok, ${A}; önce ne yapmamı istediğinizi söyleyin.` }; const s = await this.kaydet(g.kod, { ad: y.ad || this.bosAd(g.ad) }); return s.ok ? { ok: true, id: s.id, text: `“${s.ad}” adıyla kaydettim, ${A}. Adını söylemeniz yeterli.` } : { ok: false, text: `Kaydedemedim, ${A}: ${s.text}` }; }
    } return null;
  }
  /** Yapay zekânın bildiği durum: "Dallar: Film modu (“film modu” dediğinizde), Sabah (her gün 08:00’de)" */
  satir() { const L = this.hepsi(); if (!L.length) return ""; return "Kayıtlı dallar: " + L.slice(0, 14).map((x) => `${x.ad}${x.ne ? ` (${x.acik ? x.ne : "kapalı"})` : ""}`).join("; ") + (L.length > 14 ? ` … (${L.length})` : ""); }

  // ------------------------------------------------------------ yapay zekânın "dal" aracı
  /** islem: yaz · calistir · dur · listele · goster · sil · ac · kapat · rehber → { ok, text } (metin yapay zekâya) */
  async arac({ islem = "", kod = "", ad = "", istek = "", girdi = "" } = {}, { signal } = {}) {
    const no = (text) => ({ ok: false, text }), r = ad ? this.bul(ad) : null; islem = sade(islem || (kod ? "yaz" : istek ? "yap" : "listele"));
    if (islem === "yap") { const c = cevir(istek, { now: this.simdi, tek: true }); if (!c) return no("Bu istek hazır kalıplara uymuyor; programı sen yaz (islem=yaz, kod=…).\n" + rehber()); const s = await this.uygula(c); return { ...s, text: `${s.text}\n\n${c.kod}` }; }
    if (islem === "yaz") {
      const H = denetle(oku(kod)).filter((x) => x.tur === "hata"); if (!kod.trim()) return no("kod boş.\n" + rehber()); if (H.length) return no("Programda yanlış var, düzeltip yeniden gönder:\n" + hataYazi(H)); const p = oku(kod); if (!tetikler(p).length && !ad && (!p.ad || p.ad === "Adsız")) { const s = await this.calistir({ kod }, { signal }); return { ok: s.ok, text: s.ok ? `Dal çalıştı. Sonuç: ${s.text}` : `Dal tamamlanamadı: ${s.text}` }; }
      const s = await this.kaydet(kod, { ad }); if (!s.ok) return no(s.text); this.goster(s.id); return { ok: true, text: `“${s.ad}” dalı kaydedildi${s.ne ? `; ${s.ne} kendiliğinden çalışacak` : "; adı söylenince çalışır (şimdi çalıştırmak için islem=calistir)"}.${s.uyari.length ? "\nUyarı: " + hataYazi(s.uyari) : ""}` };
    }
    if (islem === "listele") { const L = this.hepsi(); return { ok: true, text: L.length ? L.map((x) => `${x.ad}${x.acik ? "" : " (kapalı)"}: ${x.ne || "adı söylenince"}${x.calisiyor ? " · ŞU AN ÇALIŞIYOR" : x.sonuc ? ` · son: ${x.sonuc}` : ""}`).join("\n") : "Kayıtlı dal yok." }; }
    if (islem === "rehber") return { ok: true, text: rehber() }; if (islem === "dur") { const L = this.dur(ad); return { ok: true, text: L.length ? `Durduruldu: ${L.join(", ")}` : "Çalışan dal yok." }; } if (!r) return no(ad ? `“${ad}” adında dal yok. Kayıtlılar: ${[...this.L.values()].map((x) => x.ad).join(", ") || "yok"}` : "Hangi dal? ad yaz.");
    if (islem === "calistir") { const s = await this.calistir(r.id, { girdi: girdi || null, signal }); return { ok: s.ok, text: s.ok ? `“${r.ad}” çalıştı. Sonuç: ${s.text}` : `“${r.ad}” tamamlanamadı: ${s.text}` }; }
    if (islem === "goster") { this.goster(r.id, { ac: true }); return { ok: true, text: r.kod }; } if (islem === "sil") { await this.sil(r.id); return { ok: true, text: `“${r.ad}” silindi.` }; } if (islem === "ac" || islem === "kapat") { await this.ac(r.id, islem === "ac"); return { ok: true, text: `“${r.ad}” ${islem === "ac" ? "yeniden kendiliğinden çalışacak" : "artık kendiliğinden çalışmayacak"}.` }; }
    return no(`“${islem}” bilinmiyor; islem: yaz, calistir, dur, listele, goster, sil, ac, kapat, rehber`);
  }
}

let REHBER = "";
/** Yapay zekâya (ve kullanıcıya) kısa dil rehberi: pencere tablosundan kendiliğinden yazılır */
export function rehber() {
  if (REHBER) return REHBER; const G = [["tetik", "BAŞLATAN"], ["veri", "VERİ"], ["akil", "AKIL"], ["akis", "AKIŞ"], ["proje", "PROJE"], ["eylem", "EYLEM"]], T = [...TUR.values()];
  return (REHBER = `DAL DİLİ: her sözcük bir pencere, → bir kablo. Metin ile ekrandaki dallı pencereler aynı şeydir.
dal "Günaydın"
saat 08:00 hafta içi → hava → söyle "Günaydın efendim. {hava}"
hava → eğer yağış > 40 → söyle "Şemsiyenizi alın."
değilse → söyle "Hava güzel."
Kurallar: ilk satır dal "Ad". Pencereler → ile bağlanır; aynı anda çalışacaklar " + " ile yan yana (aç Spotify + ses 30 → müzik çal). Yazılar tırnak içinde. Satır başında bir pencerenin adı yazılırsa yukarıdaki pencereden sürer; iki tane aynı türden gerekiyorsa ad = pencere ile adlandır (a = hava İzmir). {hava}, {hava.derece}, {ara.ilk}, {girdi}, {öğe}, {saat}, {tarih} yazının içinde değere döner; bu da bir veri kablosudur. eğer <koşul> → … ardından yeni satırda değilse → …; koşul: > < >= <= = !=, ve, veya, değil, içerir, var, yok. tekrar 3 ya da her biri → gövde; yeni satırda bitince → sonrası. Hata olunca: olmazsa → …. Başlatan pencere yoksa dal adı söylenince çalışır.
${G.map(([g, b]) => `${b}: ${T.filter((t) => t.grup === g).map((t) => `${t.ornek}${Object.keys(t.ver).length ? ` {${Object.keys(t.ver).join(",")}}` : ""}`).join(" · ")}`).join("\n")}`);
}
export { altYazi };
