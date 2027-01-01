// Dal'ın çalıştırıcısı: pencereler kablolarla gelen değerleri bekler, hazır olan hemen işe başlar (bağımsız dallar aynı anda yürür).
// Bir pencere, bütün kabloları sonuçlanınca ve en az birinden akım gelince çalışır; koşulun öbür yolundakiler atlanır, birleşen dallar sürer.
// Durumlar: bos · bekle · is · tamam · atla · hata · dur. Ekran bunları her karede doğrudan okur (durum, degerler).

import { sade, yazi } from "./deger.js";
import { TUR, alanDoldur, onKapi, tetikMi } from "./dugum.js";
import { yolBul } from "./parca.js";
import { HAZIR, alanAdi, denetle, govde, hataYazi, kablolar } from "./dil.js";

const kilit = new Map(), EN_COK = 500, kisa = (s, n = 200) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
/** Aynı kanalı (ses, klavye, proje sahnesi) kullanan pencereler sırayla çalışır; dallar arasında da. */
function sirayla(kanal, signal, fn) {
  if (!kanal) return fn(); const once = kilit.get(kanal) || Promise.resolve(), is = once.then(() => { if (signal?.aborted) throw new Error("durduruldu"); return fn(); }), son = is.catch(() => {}); kilit.set(kanal, son); son.then(() => { if (kilit.get(kanal) === son) kilit.delete(kanal); }); return is;
}
const deger = (v) => (v && typeof v === "object" ? { ...v } : { yazi: v ?? "" });
/** Sonrakine giden değer: önceki pencerenin seçtiği yol ve panel bilgisi onunla kalır */
const temiz = ({ kapi, pano, ...x }) => x;
/** Birkaç kablodan gelen değer: yazılar alt alta, alanlar birlikte. */
function birlestir(L) {
  if (!L.length) return null; if (L.length === 1) return temiz(L[0]); const y = [...new Set(L.map((v) => yazi(v.yazi)).filter(Boolean))], o = temiz(Object.assign({}, ...L)), s = L.flatMap((v) => (Array.isArray(v.liste) ? v.liste : [])); return { ...o, yazi: y.join("\n"), ...(s.length ? { liste: s } : {}) };
}

export class Kosu {
  /**
   * p: oku() sonucu · h: cihaz köprüsü · tetik: dalı başlatan pencerenin kimliği (boşsa elle) · girdi: başlatanın verdiği değer · degis(ev)
   * yalniz: yalnız bu pencereler çalışır (panelin canlı parçaları) · tut: Map(kimlik → eldeki değer), yeniden yapılmaz · hazir: Map(kimlik → paneldeki girişin şimdiki değeri)
   */
  constructor(p, h, { tetik = "", girdi = null, degis = null, gorsel = true, derin = 0, yalniz = null, tut = null, hazir = null } = {}) {
    this.p = p; this.yalniz = yalniz; this.tut = tut; this.hazir = hazir; this.h = h; this.tetik = tetik; this.ilk = girdi == null ? null : deger(girdi); this.bildir = degis || (() => {}); this.gorsel = gorsel; this.derin = derin; this.ctrl = new AbortController(); this.t0 = h.simdi(); this.t1 = 0; this.sonuc = null;
    this.by = new Map(p.dugum.map((n) => [n.id, n])); this.K = kablolar(p).map((k) => ({ ...k, akim: undefined, t: 0 })); this.durum = new Map(p.dugum.map((n) => [n.id, { durum: "bos", t0: 0, t1: 0, not: "", hata: "", kez: 0 }])); this.degerler = new Map(); this.donguler = [];
    this.gir = new Map(p.dugum.map((n) => [n.id, this.K.filter((k) => k.b === n.id)])); this.cik = new Map(p.dugum.map((n) => [n.id, this.K.filter((k) => k.a === n.id)])); this.govde = new Map(p.dugum.filter((n) => TUR.get(n.tur)?.dongu).map((n) => [n.id, govde(p, n.id)]));
  }
  get calisiyor() { return !this.sonuc; }
  get signal() { return this.ctrl.signal; }
  isle(id, durum, ek = {}) { const s = this.durum.get(id); Object.assign(s, { durum, ...ek }); if (durum === "is") { s.t0 = this.h.simdi(); s.t1 = 0; s.kez++; s.hata = ""; } else if (durum !== "bekle") s.t1 = this.h.simdi(); this.bildir({ tur: "dugum", id, durum, s }); }
  durdur(neden = "durduruldu") { if (this.sonuc) return; this.neden = neden; this.ctrl.abort(); }

  /** Dalı baştan sona çalıştırır → { ok, text, hata: [{ id, yazi }] }; hata fırlatmaz. */
  async baslat() {
    const H = denetle(this.p).filter((x) => x.tur === "hata"); if (H.length) { this.t1 = this.h.simdi(); this.sonuc = { ok: false, text: hataYazi(H), hata: H }; this.bildir({ tur: "bitti", sonuc: this.sonuc }); return this.sonuc; }
    this.bildir({ tur: "basla" }); const T = this.p.dugum.filter((n) => TUR.get(n.tur).grup === "tetik" && n.tur !== "seri"), elle = !this.tetik, basla = T.find((n) => n.tur === "başla"), acik = new Set(elle ? (basla && T.some((n) => n.tur !== "başla") ? [basla.id] : T.map((n) => n.id)) : [this.tetik]);
    // tetiği başka olan ayrı dal bu kez çalışmaz; tetiği olmayan parçalar her başlatışta çalışır
    const say = this.parcalar(), kapali = new Set(); for (const g of say) { const t = [...g].filter((id) => tetikMi(this.by.get(id).tur)); if (t.length && !t.some((id) => acik.has(id))) for (const id of g) kapali.add(id); }
    this.acik = acik; const S = new Set(this.p.dugum.map((n) => n.id).filter((id) => (this.yalniz ? this.yalniz.has(id) : !kapali.has(id))));
    for (const k of this.K) if (!S.has(k.a)) { k.akim = false; if (this.hazir?.has(k.a)) { this.degerler.set(k.a, deger(this.hazir.get(k.a))); k.akim = k.veri; } }   // çalışmayan girişin paneldeki değeri okunabilir
    for (const id of S) this.durum.get(id).durum = "bekle";
    let coktu = null; try { await this.yurut(S); } catch (e) { coktu = e; }
    this.t1 = this.h.simdi(); const D = [...this.durum].filter(([, s]) => s.durum === "hata" && !s.tutuldu).map(([id, s]) => ({ id, satir: this.by.get(id).satir, yazi: `${this.by.get(id).id}: ${s.hata}` })), dur = this.ctrl.signal.aborted && !this.erken;
    if (coktu) D.push({ id: "", satir: 0, yazi: coktu.message }); for (const s of this.durum.values()) if (s.durum === "is" || s.durum === "bekle") { s.durum = dur ? "dur" : "atla"; s.t1 = this.t1; }
    const uc = [...S].filter((id) => this.durum.get(id).durum === "tamam" && !this.cik.get(id).some((k) => !k.veri && k.akim)), son = uc.map((id) => yazi(this.degerler.get(id)?.yazi)).filter(Boolean).at(-1) || "";
    this.sonuc = { ok: !dur && !D.length, durduruldu: dur, text: dur ? this.neden || "durduruldu" : D.length ? D.map((x) => x.yazi).join("; ") : son || "tamam", hata: D }; this.bildir({ tur: "bitti", sonuc: this.sonuc }); return this.sonuc;
  }
  /** Birbirine kabloyla bağlı pencere kümeleri */
  parcalar() { const g = new Map(), out = []; for (const n of this.p.dugum) { if (g.has(n.id)) continue; const S = new Set([n.id]), q = [n.id]; while (q.length) { const x = q.pop(); g.set(x, S); for (const k of this.K) for (const [a, b] of [[k.a, k.b], [k.b, k.a]]) if (a === x && !S.has(b)) { S.add(b); q.push(b); } } out.push(S); } return out; }

  /** Bir pencere kümesini bitene kadar yürütür (iç döngülerin gövdesi kendi döngüsünde yürür). */
  yurut(S) {
    const ic = new Set(); for (const [id, G] of this.govde) if (S.has(id)) for (const x of G) if (S.has(x)) ic.add(x); const kalan = new Set([...S].filter((id) => !ic.has(id))); let yurur = 0;
    return new Promise((ok, no) => {
      let bitti = false; const son = (e) => { if (bitti) return; bitti = true; this.signal.removeEventListener("abort", iptal); e ? no(e) : ok(); }, iptal = () => { if (!yurur) son(); };
      const tara = () => {
        if (bitti) return; for (let d = true; d && !this.signal.aborted;) {
          d = false; for (const id of [...kalan]) {
            const G = this.bekledigi(id, S); if (G.some((k) => k.akim === undefined)) continue; kalan.delete(id); d = true; const sira = this.gir.get(id).filter((k) => !k.veri), veri = this.gir.get(id).filter((k) => k.veri), t = TUR.get(this.by.get(id).tur);
            const calis = tetikMi(this.by.get(id).tur) ? this.acik.has(id) || (t.ara && sira.some((k) => k.akim)) : sira.length ? sira.some((k) => k.akim) : !veri.length || veri.some((k) => k.akim); if (!calis) { this.atla(id); continue; }
            yurur++; this.dugum(id).catch((e) => son(e)).then(() => { yurur--; tara(); });
          }
        }
        if (!yurur && (!kalan.size || this.signal.aborted)) son(); else if (!yurur) son(new Error("dal ilerleyemedi: " + [...kalan].join(", ")));
      };
      this.signal.addEventListener("abort", iptal); tara();
    });
  }
  /** Pencerenin beklediği kablolar; döngü, gövdesine dışarıdan gelenleri de bekler. Kapalı parçadan gelen kablo beklenmez. */
  bekledigi(id) { const G = this.govde.get(id), L = this.gir.get(id); return G ? [...L, ...[...G].flatMap((x) => this.gir.get(x).filter((k) => k.a !== id && !G.has(k.a)))] : L; }
  atla(id) { this.isle(id, "atla"); const h = this.hazir?.has(id); if (h) this.degerler.set(id, deger(this.hazir.get(id))); for (const k of this.cik.get(id)) k.akim = h && k.veri; const G = this.govde.get(id); if (G) for (const x of G) { this.durum.get(x).durum = "atla"; for (const k of this.cik.get(x)) k.akim = false; } }

  async dugum(id) {
    const n = this.by.get(id), t = TUR.get(n.tur), s = this.durum.get(id), G = this.gir.get(id).filter((k) => !k.veri && k.akim), girdi = G.length ? birlestir(G.map((k) => k.deger || this.degerler.get(k.a)).filter(Boolean)) : this.ilk, ctrl = new AbortController(), kes = () => ctrl.abort(); this.signal.addEventListener("abort", kes); if (this.signal.aborted) return;
    if (this.tut?.has(id)) { const v = deger(this.tut.get(id)); this.degerler.set(id, v); this.isle(id, "tamam", { not: "", eski: true }); this.akit(id, t.dongu ? "bitince" : v.kapi || onKapi(n.tur), v); return; }
    let v = null, zaman = 0; this.isle(id, "is", { not: "" }); const bas = this.h.simdi(), get = (y) => this.al(y, id, girdi);
    try {
      if (t.ara && !this.acik.has(id)) { await this.h.ara?.(id, girdi); this.degerler.set(id, { yazi: "" }); this.isle(id, "tamam", { not: "" }); for (const k of this.cik.get(id)) k.akim = false; return; }   // sayaç kuruldu, araç değeri aldı: ardındakiler süre dolunca ya da araç değer verince
      if (tetikMi(n.tur)) v = this.ilk ? { ...this.ilk } : { yazi: n.tur === "söz" ? n.d.sözler?.[0] || "" : "" };
      else if (t.dongu) v = await this.dongu(id, n, girdi, get);
      else if (t.son) { this.erken = true; v = { yazi: "" }; }
      else {
        const d = alanDoldur(n.tur, n.d, get, !!girdi), c = { girdi, get, h: this.h, signal: ctrl.signal, ham: t.alan.filter((a) => a.tip === "metin").map((a) => n.d[a.id] || "").join(" "), not: (x) => { if (s.durum === "is") { s.not = kisa(x, 80); this.bildir({ tur: "not", id, s }); } } };
        v = await new Promise((ok, no) => {
          ctrl.signal.addEventListener("abort", () => no(new Error(zaman < 0 ? `${Math.round(t.sure / 1000)} saniyede bitmedi` : "durduruldu"))); const say = () => { zaman = setTimeout(() => { zaman = -1; ctrl.abort(); }, t.sure); };
          sirayla(t.kanal, ctrl.signal, async () => { if (Number.isFinite(t.sure) && t.sure < 2 ** 31) say(); return t.kos(d, c); }).then(ok, no);
        });
        const kal = this.gorsel ? (t.enaz || 260) - (this.h.simdi() - bas) : 0; if (kal > 0) await this.h.bekle(kal, ctrl.signal).catch(() => {});
      }
      if (this.signal.aborted && !t.son) throw new Error("durduruldu"); v = deger(v); if (tetikMi(n.tur) && this.ilk?.kapi) v.kapi = this.ilk.kapi; this.degerler.set(id, v); this.isle(id, "tamam", { not: "" }); this.akit(id, t.dongu ? "bitince" : v.kapi || onKapi(n.tur), v); if (t.son) this.ctrl.abort();
    } catch (e) {
      if (this.signal.aborted) { if (s.durum === "is") this.isle(id, "dur"); return; } const m = kisa(e?.message || e, 300) || "olmadı", tut = this.cik.get(id).some((k) => k.k === "hata"); this.degerler.set(id, { yazi: m, hata: m }); this.isle(id, "hata", { hata: m, tutuldu: tut }); this.akit(id, "hata", { yazi: m, hata: m });
    } finally { if (zaman > 0 || typeof zaman === "object") clearTimeout(zaman); this.signal.removeEventListener("abort", kes); }
  }
  /** Çıkış kablolarını sonuçlandırır: seçilen kapıdakilere akım verilir. */
  akit(id, kapi, v) { const t = this.h.simdi(), G = this.govde.get(id); this.durum.get(id).yol = kapi; for (const k of this.cik.get(id)) { if (G && k.k === "her") continue; k.akim = k.veri ? kapi !== "hata" : k.k === kapi; k.t = t; if (k.akim && !k.veri) k.deger = v; this.bildir({ tur: "kablo", k }); } }

  async dongu(id, n, girdi, get) {
    const t = TUR.get(n.tur), G = this.govde.get(id), L = t.dongu === "sayi" ? Array.from({ length: Math.max(0, Math.min(EN_COK, Math.round(+alanDoldur(n.tur, n.d, get, true).kaç.toString().replace(",", ".") || 0))) }, (_, i) => i + 1) : (Array.isArray(girdi?.liste) ? girdi.liste : yazi(girdi?.yazi).split(/\n+/).map((x) => x.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim()).filter(Boolean)).slice(0, EN_COK), s = this.durum.get(id), out = [];
    const uclar = [...G].filter((x) => !this.cik.get(x).some((k) => !k.veri && G.has(k.b))), yer = { id, G, öğe: "", sıra: 0 }; this.donguler.push(yer);
    try {
      for (const [i, o] of L.entries()) {
        if (this.signal.aborted) break; yer.öğe = o; yer.sıra = i + 1; s.not = `${i + 1} / ${L.length}`; s.kac = i + 1; s.yol = "her"; this.bildir({ tur: "not", id, s });
        for (const x of G) { this.durum.get(x).durum = "bekle"; this.degerler.delete(x); for (const k of this.cik.get(x)) k.akim = undefined; } for (const k of this.cik.get(id)) if (k.k === "her" || (k.veri && G.has(k.b))) { k.akim = true; k.t = this.h.simdi(); k.deger = { ...(t.dongu === "liste" ? {} : girdi || {}), yazi: t.dongu === "liste" ? o : girdi?.yazi ?? o, öğe: o, sıra: i + 1 }; }
        await this.yurut(G); const y = uclar.map((x) => (this.durum.get(x).durum === "tamam" ? yazi(this.degerler.get(x)?.yazi) : "")).filter(Boolean).at(-1); if (y) out.push(y);
      }
    } finally { this.donguler = this.donguler.filter((x) => x !== yer); }
    if (!L.length) for (const x of G) { this.durum.get(x).durum = "atla"; for (const k of this.cik.get(x)) k.akim = false; } return { yazi: out.join("\n"), liste: out, sayı: L.length };
  }

  /** {yol} → değer: hazır değerler, pencere adı, gelen değerin alanı, yukarıdaki en yakın pencerenin alanı. */
  al(yol, id, girdi) {
    const [a, ...r] = String(yol).trim().split("."), ad = a.toLocaleLowerCase("tr"), al = r.join("."), D = this.donguler.filter((x) => x.G.has(id)).sort((x, y) => x.G.size - y.G.size)[0], d = new Date(this.h.simdi());
    const alan = (v, tur) => { if (!v) return undefined; if (!al) return v.yazi ?? ""; const k = (tur && alanAdi(tur, al)) || Object.keys(v).find((x) => sade(x) === sade(al)); return k ? v[k] ?? "" : v.veri !== undefined ? yolBul(v.veri, al) ?? "" : undefined; };
    const n = [...this.by.values()].find((x) => x.id === a) || [...this.by.values()].find((x) => sade(x.id) === sade(a)); if (n && n.id !== id && (n.adli || !HAZIR.includes(ad))) { const v = this.degerler.get(n.id); return v ? alan(v, n.tur) : ""; }
    switch (ad) { case "girdi": return girdi ? alan(girdi) : ""; case "öğe": return D ? D.öğe : ""; case "sıra": return D ? D.sıra : ""; case "saat": return d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }); case "tarih": return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }); case "gün": return d.toLocaleDateString("tr-TR", { weekday: "long" }); case "adres": return this.h.adres || "efendim"; case "dal": return this.p.ad; case "hafıza": return al ? this.h.hafiza?.goster(al) ?? "" : ""; }
    const s = sade(yol), bul = (v, tur) => { if (!v) return undefined; const k = (tur && alanAdi(tur, yol)) || Object.keys(v).find((x) => sade(x) === s && x !== "yazi" && x !== "kapi"); return k ? v[k] : v.veri !== undefined ? yolBul(v.veri, yol) : undefined; };
    let v = bul(girdi, ""); if (v !== undefined) return v; const g = new Set([id]); let q = [id]; while (q.length) { const y = []; for (const x of q) for (const k of this.gir.get(x)) if (!g.has(k.a)) { g.add(k.a); y.push(k.a); v = bul(this.degerler.get(k.a), this.by.get(k.a).tur); if (v !== undefined) return v; } q = y; } return undefined;
  }
  /** Ekrandaki ilerleme: 0-1 */
  get oran() { const L = [...this.durum.values()].filter((s) => s.durum !== "bos"); return L.length ? L.filter((s) => ["tamam", "atla", "hata", "dur"].includes(s.durum)).length / L.length : 1; }
}
