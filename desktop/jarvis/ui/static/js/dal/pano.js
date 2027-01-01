// DAL PANOSU: programların görüldüğü, çalıştırıldığı ve elle kurulduğu yer. Aynı bileşen Jarvis OS'un DAL ekranında (film düzeni), telefonda ve Jarvis OS
// kapalıyken açılan tam ekran pencerede kullanılır. Resim (pencereler, kablolar) ile metin (kod) hep aynı programdır: birini değiştirince öbürü de değişir.

import { TUR, GRUP, MALZEME, TURLER } from "./dugum.js";
import { Duzen, bosDal } from "./duzen.js";
import { kablolar, ustler } from "./dil.js";
import { sade, yazi } from "./deger.js";
import { cevir } from "./soz.js";
import { tetikler, tetikSozu } from "./dallar.js";
import { PEN, boyut, katlar, yerlestir } from "./yerlesim.js";
import { cikis, dalCiz, dalTuval, dalYerleri, giris, kabloBul, kabloYolu, uclar, yollar } from "../os-dal.js";
import { animate } from "../perf.js";

/** Pencerelerin yerini saklayan son satır ("#: saat=10,20 …") yazı kutusunda gösterilmez */
const YERLER = /\n#:[^\n]*\s*$/, gorunen = (kod) => String(kod).replace(YERLER, "").replace(/\s+$/, "");
const TASLAK = "jarvis.dal.taslak", two = (n) => String(n).padStart(2, "0"), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** Hazır örnekler: ilk açılışta listede durur, dokununca taslak olarak açılır. */
export const ORNEKLER = [
  { ad: "Film modu", ne: "“film modu” deyince ses, uygulama, söz", kod: 'dal "Film modu"\nsöz "film modu" "sinema zamanı" → ses 40 → aç Netflix → söyle "İyi seyirler efendim."\n' },
  { ad: "Sabah", ne: "hafta içi 08:00: hava, yağmur uyarısı", kod: 'dal "Sabah"\nsaat 08:00 hafta içi → hava → söyle "Günaydın efendim. {hava}"\nhava → eğer yağış > 40 → söyle "Şemsiyenizi almanızı öneririm."\n' },
  { ad: "Titanyum", ne: "projeyi titanyumla kaplar ve render alır", kod: 'dal "Titanyum"\nproje Repulsor + malzeme titanyum → kapla → render → söyle "{proje.ad} titanyum oldu efendim. {kapla.ağırlık}"\n' },
  { ad: "Proje hazır", ne: "proje bitince haber verir", kod: 'dal "Proje hazır"\nolay proje bitti → söyle "Projeniz hazır efendim. {girdi}"\n' },
  { ad: "Gece", ne: "23:30: hatırlatmalar, kısık ekran", kod: 'dal "Gece"\nsaat 23:30 → ajanda yarın → söyle "Geç oldu efendim. Yarın için: {ajanda}" → parlaklık 30\n' },
];
/** Bir sonraki başlangıcın kısa sözü: "bugün 08:00", "yarın 08:00", "cum 08:00", "3 Şub 08:00" */
export function zamanSozu(t, now = Date.now()) { const a = new Date(t), b = new Date(now), g = Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5), s = `${two(a.getHours())}:${two(a.getMinutes())}`; return `${g === 0 ? "bugün" : g === 1 ? "yarın" : g < 7 ? ["paz", "pzt", "sal", "çar", "per", "cum", "cmt"][a.getDay()] : a.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} ${s}`; }

const kac = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const SOZ = new Set(TURLER.flatMap((t) => [t.tur, ...t.soz]).map(sade));
/** Kodun renkli hali (textarea'nın arkasındaki yazı). Yalnız görünüm; anlamı oku() çözer. */
export function boya(kod, satir = {}) {
  return String(kod).split("\n").map((l, i) => {
    const k = satir[i + 1] || "", ic = /^\s*#/.test(l) ? `<s>${kac(l)}</s>` : l.replace(/("(?:[^"\\]|\\.)*"?|“[^”]*”?)|(→|->|=>|⇒|➜|\+|=)|(\{[^}]*\}?)|([\p{L}_][\p{L}\p{N}_.]*)|([\s\S])/gu, (m, t, ok, ye, ad, d) => (t ? `<q>${kac(t).replace(/\{[^}]*\}/g, (y) => `<u>${y}</u>`)}</q>` : ok ? `<i>${kac(ok)}</i>` : ye ? `<u>${kac(ye)}</u>` : ad ? (SOZ.has(sade(ad)) || /^(dal|değilse|yoksa|evetse|öyleyse|bitince|sonra|olmazsa|kapalı)$/iu.test(ad) ? `<b>${kac(ad)}</b>` : kac(ad)) : kac(d)));
    return `<div class="${k}">${ic || " "}</div>`;
  }).join("");
}
const el = (tag, cls = "", html = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };

export class Pano {
  /**
   * dallar: kayıtlı programlar (dallar.js) · film: Jarvis OS düzeni · salt: yalnız izlenir (2. monitör)
   * o: { resim(n, w, h) → küçük proje resmi, projeler() → adlar, sozle(text): Jarvis'e söyle, bildir(text), kapat(), ekle: "sade" düzende kapatma düğmesi }
   */
  constructor(dallar, { film = false, salt = false, ...o } = {}) {
    this.d = dallar; this.film = film; this.salt = salt; this.o = o; this.duzen = new Duzen(bosDal()); this.id = ""; this.kosu = null; this.sc = null; this.gorunum = { s: 1, x: 0, y: 0 }; this.elle = false; this.poz = new Map(); this.hedefYer = new Map(); this.dogum = new Map(); this.t = 0; this.t0 = 0; this.son = null; this.secili = ""; this.uzeri = ""; this.seciliKablo = -1; this.uzeriKablo = -1; this.tak = null; this.alanli = null; this.olcu = 1; this.dokunus = 0; this.en = 0; this.boy = 0; this.kurulan = ""; this.kodAlt = 90;
    this.kok(); this.yeni(); this.birakDal = dallar.on((ev) => this.olay(ev)); if (dallar.sahne) this.yukle(dallar.sahne); else this.varsayilan(); this.liste();
  }
  /** Sahnede program yokken: sıradaki zamanlı dal, yoksa son çalışan, o da yoksa hazır bir örnek durur */
  varsayilan() {
    if (this.sc || this.dokunus || (this.p.dugum.length && !this.ornek && !this.kendi)) return; const L = this.d.hepsi().filter((r) => !r.hata), r = L.filter((x) => x.sonraki).sort((a, b) => a.sonraki - b.sonraki)[0] || L.sort((a, b) => (b.son || b.at || 0) - (a.son || a.at || 0))[0], kod = r ? this.d.L.get(r.id)?.kod : ORNEKLER[1].kod; if (!kod || kod === this.duzen.kod) return;
    this.id = r?.id || ""; this.ornek = !r; this.kendi = !!r; this.duzen = new Duzen(kod); if (!r) this.duzen.ilk = ""; this.yeni();
  }
  get simdi() { return this.d.simdi; }
  get p() { return this.duzen.p; }

  // ------------------------------------------------------------ sayfa parçaları
  kok() {
    const e = (this.el = el("div", `dal ${this.film ? "film" : "sade"}${this.salt ? " salt" : ""}`)); this.c = el("canvas", "dal-tuval"); this.c._k = this.o.k; if (!this.salt) this.c.tabIndex = -1; e.append(this.c); if (this.salt) return;
    e.insertAdjacentHTML("beforeend", `<form class="dal-sor" autocomplete="off"><input aria-label="Ne yapılsın?" placeholder="Yazın ya da söyleyin" enterkeyhint="go" spellcheck="false"><button title="Dalı kur">KUR</button></form>
      <div class="dal-tus" role="toolbar" aria-label="Dal düğmeleri"><button data-x="calistir" class="ana">▶ ÇALIŞTIR</button><button data-x="kaydet">KAYDET</button><button data-x="pencere">＋ PENCERE</button><button data-x="diz" title="Pencereleri kendiliğinden diz">DİZ</button><button data-x="geri" title="Geri al (Ctrl+Z)">↶</button><button data-x="ileri" title="Yinele (Ctrl+Y)">↷</button><button data-x="yeni">YENİ</button>${this.film ? '<button data-x="kapat" title="Dallar ekranını kapat (Esc)" aria-label="Kapat">✕</button>' : '<button data-x="kod" class="yalniz-sade">KOD</button><button data-x="liste" class="yalniz-sade">DALLAR</button>'}</div>
      <section class="dal-kod" aria-label="Dal kodu"><button class="dal-ad" title="Dalın adı ve ayarları"></button><div class="dal-yaz"><div class="dal-pre" aria-hidden="true"></div><textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Programın metni"></textarea></div><button class="dal-hata" hidden></button></section>
      <section class="dal-liste" aria-label="Kayıtlı dallar"></section><div class="dal-not" role="status" hidden></div>${this.film ? "" : '<button class="dal-kapat" aria-label="Kapat">✕</button>'}`);
    const $ = (s) => e.querySelector(s); this.sorEl = $(".dal-sor input"); this.tusEl = $(".dal-tus"); this.kodEl = $(".dal-kod"); this.ta = $("textarea"); this.pre = $(".dal-pre"); this.listeEl = $(".dal-liste"); this.hataEl = $(".dal-hata"); this.notEl = $(".dal-not"); this.adEl = $(".dal-ad");
    $(".dal-sor").onsubmit = (ev) => { ev.preventDefault(); const s = this.sorEl.value; this.sorEl.value = ""; this.komut(s); }; $(".dal-kapat")?.addEventListener("click", () => this.o.kapat?.());
    this.tusEl.onclick = (ev) => { const b = ev.target.closest("button"); if (b) this.is(b.dataset.x); }; this.ta.oninput = () => { this.dokunus = Date.now(); this.ornek = false; this.kosuBirak(); const y = (YERLER.exec(this.duzen.kod) || [""])[0].trim(), s = this.ta.value.replace(/\s+$/, ""); this.duzen.metin(`${s}\n${y && !/(^|\n)#:/.test(s) ? y + "\n" : ""}`); this.tazele(true); this.taslak(); }; this.ta.onscroll = () => { this.pre.scrollTop = this.ta.scrollTop; }; this.ta.onfocus = () => { this.odak = true; }; this.ta.onblur = () => { this.odak = false; this.duzen.is = ""; this.tazele(); };
    this.hataEl.onclick = () => { const h = this.duzen.hata.find((x) => x.tur === "hata") || this.duzen.hata[0]; if (h?.id) this.alanAc(h.id); }; this.adEl.onclick = () => this.dalAlani(); this.listeEl.onclick = (ev) => this.listeTik(ev); e.addEventListener("keydown", (ev) => this.tus(ev)); this.genel = (ev) => { if (ev.target === document.body && !ev.defaultPrevented && (this.c.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? this.c.offsetParent)) this.tus(ev); }; document.addEventListener("keydown", this.genel); this.dokun(this.c); if (!this.film) e.classList.add("sekme-yok");
  }
  /** Sade düzende (telefon) kendi çizim döngüsü; film düzeninde Jarvis OS çizer. */
  baslat() { this.dongu ||= animate(((f) => (now) => f(now / 1000))(dalTuval(this.c, this)), { fps: 30, el: this.c, decor: false }); return this; }
  birak() { clearTimeout(this.tsS); if (this.genel) document.removeEventListener("keydown", this.genel); this.birakDal?.(); this.dongu?.stop?.(); this.dongu = null; this.kutuKapat(); this.el.remove(); clearTimeout(this.notS); }

  /** Film düzeninde parçalar tuvaldeki çerçevelerin içine oturur (css pikseli). u: film pikseli */
  yerles(w, h, u) {
    if (!this.film || this.salt) return; const k = `${w}x${h}|${u}`; if (this.yk === k) return; this.yk = k; const B = dalYerleri(w, h, u), koy = (e, x, y, W, H) => { Object.assign(e.style, { left: Math.round(x) + "px", top: Math.round(y) + "px", width: Math.round(W) + "px", height: Math.round(H) + "px" }); }, s = this.el.querySelector(".dal-sor"); this.el.style.setProperty("--u", u + "px"); koy(s, B.sor.x + 5 * u, B.sor.y + 9 * u, B.sor.w - 10 * u, B.sor.h - 14 * u); koy(this.tusEl, B.tus.x, B.tus.y, B.tus.w, B.tus.h); koy(this.kodEl, B.kod.x + 18 * u, B.kod.y + 17 * u, B.kod.w - 36 * u, B.kod.h - 68 * u); this.kodY = B.kod.y; this.yeniden = true; koy(this.listeEl, B.liste.x, B.liste.y, B.liste.w, B.liste.h); koy(this.notEl, B.alan.x, B.alan.y + B.alan.h - 30, B.alan.w, 26);
  }

  // ------------------------------------------------------------ program
  /** Yeni programın pencereleri sırayla açılır */
  yeni(sirali = true) {
    const K = kablolar(this.p), L = this.p.dugum.length ? katlar(this.p, K) : new Map(), S = [...this.p.dugum].sort((a, b) => L.get(a.id) - L.get(b.id)), adim = clamp(1.6 / Math.max(1, S.length), 0.09, 0.26); this.dogum.clear(); this.poz.clear(); this.t0 = this.t; S.forEach((n, i) => this.dogum.set(n.id, this.t + (sirali ? 0.12 + i * adim : -9))); this.elle = false; this.secili = ""; this.seciliKablo = -1; this.kurulan = ""; this.kutuKapat(); this.kur(); this.tazele();
  }
  /** Metin değişince kablolar ve yerler yeniden hesaplanır */
  kur() {
    const p = this.p; if (this.kurulan === this.duzen.kod + this.en + "x" + this.boy) return; this.kurulan = this.duzen.kod + this.en + "x" + this.boy; this.K = kablolar(p); const Y = yerlestir(p, { en: this.en || 660, boy: this.boy || 800, ...(this.film ? {} : { enCok: 1.12, enAz: 0.62 }) }); this.hedefYer = Y.yer; this.yer0 = Y;
    for (const n of p.dugum) { if (!this.poz.has(n.id)) { const q = Y.yer.get(n.id); this.poz.set(n.id, { x: q.x, y: q.y }); } if (!this.dogum.has(n.id)) this.dogum.set(n.id, this.t); } for (const id of [...this.poz.keys()]) if (!Y.yer.has(id)) { this.poz.delete(id); this.dogum.delete(id); } this.oynak = true; if (this.seciliKablo >= this.K.length) this.seciliKablo = -1;
  }
  /** Alanın boyu (birim pikseli) → görünüm: dokunulmadıysa küme ortalanıp sığdırılır */
  sigdir(en, boy) {
    en = Math.round(en); boy = Math.round(boy); if (en !== this.en || boy !== this.boy) { this.en = en; this.boy = boy; } this.kur(); if (this.elle || !this.p.dugum.length) return; const r = boyut(this.hedefYer, { en, boy, ...(this.film ? {} : { enCok: 1.12, enAz: 0.5 }) }), s = r.olcek, x = (en - r.w * s) / 2 - r.x * s, y = Math.max(8 * s, (boy - r.h * s) * 0.4) - r.y * s, V = this.gorunum, k = this.t - this.t0 < 0.05 ? 1 : 0.16; V.s += (s - V.s) * k; V.x += (x - V.x) * k; V.y += (y - V.y) * k;
  }
  yas(id) { const b = this.dogum.get(id); return b === undefined ? 9 : this.t - b; }
  get yasi() { return this.t - this.t0; }
  get kosuBu() { return this.kosu && this.kosuKod === this.duzen.kod ? this.kosu : null; }
  kosuBirak() { if (this.kosu && !this.kosu.calisiyor) this.kosu = null; }

  /** Kümeyi çizer (os-dal.js çağırır). T: { s, ox, oy, u } tuval pikseli */
  ciz(g, T, time) {
    const dt = clamp(time - (this.t || time), 0, 0.1); this.t = time; if (!this.t0) { this.t0 = time; this.yeni(); } this.kur(); this.son = T; const sur = this.sur; let oynadi = this.oynak; this.oynak = false;
    for (const [id, q] of this.poz) { const h = sur?.id === id ? sur : this.hedefYer.get(id); if (!h) continue; const dx = h.x - q.x, dy = h.y - q.y; if (Math.abs(dx) + Math.abs(dy) > 0.05) { const k = sur?.id === id ? 1 : 1 - Math.exp(-dt * 11); q.x += dx * k; q.y += dy * k; oynadi = true; } } if (oynadi || !this.Y || this.Y.length !== this.K.length) this.Y = yollar(this.p, this.K, this.poz);
    const kosu = this.kosuBu, now = this.simdi, bos = { durum: "bos" }, S = this.sonrakiler(); dalCiz(g, { p: this.p, K: this.K, Y: this.Y, yer: this.poz, s: T.s, ox: T.ox, oy: T.oy, time, now, kosu, yas: (id) => this.yas(id), durum: (id) => kosu?.durum.get(id) || bos, akim: (i) => kosu?.K[i] || bos, deger: (id) => (kosu ? kosu.degerler.get(id) : null), hata: (id) => { const h = !kosu?.calisiyor && this.duzen.yanlis(id); return h?.tur === "hata" ? h.yazi.replace(/^[^:]{1,30}: /, "") : ""; }, resim: this.o.resim ? (n) => (TUR.get(n.tur)?.grup === "proje" || n.tur === "proje" ? this.o.resim(n) : null) : null, secili: this.secili, uzeri: this.uzeri, hedef: this.tak?.hedef, tak: this.tak, seciliKablo: this.seciliKablo, uzeriKablo: this.uzeriKablo, sonraki: (id) => S.get(id) || "", duzen: !this.salt });
    if (this.yeniden) { this.yeniden = false; this.tazele(true); } this.izle(kosu, now); if (this.kutu) this.kutuYeri();
  }
  sonrakiler() { const m = Math.floor(this.simdi / 3e4) + "|" + this.duzen.kod; if (this.snK !== m) { this.snK = m; this.sn = new Map(); const r = this.id && this.d.L.get(this.id); for (const n of tetikler(this.p)) { const t = r && r.acik !== false ? this.d.sonraki({ ...r, p: { ...this.p, dugum: [n] } }) : 0; this.sn.set(n.id, t ? zamanSozu(t, this.simdi) : r && r.acik === false ? "kapalı" : r ? "bekliyor" : "kaydedince çalışır"); } } return this.sn; }
  /** Çalışan satırın vurgusu ve düğmelerin durumu yalnız değişince yazılır */
  izle(kosu, now) { const k = kosu ? [...kosu.durum].map(([id, s]) => id + s.durum[0]).join() + (kosu.calisiyor ? "+" : "-") : ""; if (k !== this.izK) { this.izK = k; this.tazele(true); } if (kosu && !kosu.calisiyor && this.sc?.neden === "tetik" && now - kosu.t1 > 6e4) this.kosu = null; }
  /** Büyük bilgisayara giden uçlar: [x, y] dal pikseli */
  kokUc() { const by = (id) => this.poz.get(id), K = this.K, U = { kok: [], uc: [] }; for (const n of this.p.dugum) { const q = by(n.id); if (!q || this.yas(n.id) < 0.4) continue; if (!K.some((k) => k.b === n.id)) U.kok.push(giris(q)); if (!TUR.get(n.tur)?.son && !K.some((k) => k.a === n.id)) U.uc.push(cikis(q, n.tur, TUR.get(n.tur)?.kapi.at(-1) || "")); } return U; }
  /** Film ekranının yazıları */
  durum2() {
    const p = this.p, kosu = this.kosuBu, D = kosu ? [...kosu.durum] : [], is = D.filter(([, s]) => s.durum === "is").at(-1), no = (id) => p.dugum.findIndex((n) => n.id === id) + 1, n = is && this.duzen.bul(is[0]), sat = this.duzen.kod.split("\n"), hal = kosu ? (kosu.calisiyor ? "calisiyor" : kosu.sonuc?.durduruldu ? "dur" : kosu.sonuc?.ok ? "tamam" : "hata") : !p.dugum.length ? "bos" : this.duzen.degisti || !this.id ? "taslak" : "hazir", satir = n ? n.satir : 0, T = tetikler(p);
    return { sayi: this.d.L.size, n: p.dugum.length, ad: p.ad || "Dal", hal: this.ornek && !kosu ? "ornek" : hal, kosu, odak: this.odak, satirSayi: sat.filter((x) => x.trim() && !x.startsWith("#:")).length, satirOran: satir ? clamp(satir / Math.max(4, sat.length), 0, 1) : 0.35, ilkSatir: sat.find((x) => x.trim() && !/^\s*(dal\s|#)/.test(x))?.trim() || "", adlar: p.dugum.map((x) => kosu?.durum.get(x.id)?.durum || "bos"), kisa: p.dugum.map((x) => (TUR.get(x.tur)?.ad || x.tur).toLocaleUpperCase("tr")), baslatan: this.baslatan(T), simdi: n ? { no: no(n.id), ad: (TUR.get(n.tur)?.ad || n.tur).toLocaleUpperCase("tr"), not: is[1].not, satir: (sat[satir - 1] || "").trim() } : null, son: kosu?.sonuc?.text || "", notlar: D.filter(([, s]) => s.durum === "tamam").slice(-4).map(([id]) => [id.toLocaleUpperCase("tr").slice(0, 9), yazi(kosu.degerler.get(id)?.yazi).slice(0, 18)]), sureler: D.filter(([, s]) => s.t1 && s.t0).map(([, s]) => s.t1 - s.t0), ne: T.map(tetikSozu).filter(Boolean)[0] || "" };
  }

  /** Programı neyin başlattığı, birkaç sözcükle */
  baslatan(T) { const t = T[0], s = t && this.sonrakiler().get(t.id); return !t ? "sözünüz" : t.tur === "söz" ? `“${t.d.sözler?.[0] || ""}”` : s && /\d/.test(s) ? s : tetikSozu(t) || "olay"; }

  // ------------------------------------------------------------ olaylar
  olay(ev) {
    if (ev.tur === "sahne" || ev.tur === "basladi") { if (this.d.sahne) this.yukle(this.d.sahne); this.liste(); } else if (ev.tur === "liste" || ev.tur === "bitti") { this.snK = ""; if (ev.tur === "liste" && this.id && !this.d.L.has(this.id)) { this.id = ""; } if (ev.tur === "liste") this.varsayilan(); this.liste(); this.tazele(true); } else if (ev.tur === "soru") this.soru(ev);
  }
  /** Sahnedeki dalı alır; kaydedilmemiş değişiklik taslak olarak saklanır */
  yukle(sc) {
    if (this.sc === sc && this.kosu === sc.kosu) return; const ayni = sc.kod === this.duzen.kod; this.sc = sc; this.ornek = false; if (sc.kosu) { this.kosu = sc.kosu; this.kosuKod = sc.kod; } else if (!ayni) this.kosu = null;
    if (ayni) { if (sc.id) this.id = sc.id; this.tazele(); return; } if (this.duzen.degisti && this.p.dugum.length) this.taslak(true); this.id = sc.id || ""; this.duzen = new Duzen(sc.kod || bosDal(sc.ad)); if (!this.id) this.duzen.ilk = ""; this.yeni();
  }
  taslakAc(kod, id = "") { this.d.goster({ kod, id: "", ad: "" }); this.id = id; if (id) this.duzen.ilk = this.d.L.get(id)?.kod || ""; this.tazele(); }
  /** Kaydedilmemiş program tarayıcıda durur (uygulama kapanırsa kaybolmaz) */
  taslak(hemen = false) { clearTimeout(this.tsS); const yaz = () => { try { if (this.duzen.degisti && this.p.dugum.length) localStorage.setItem(TASLAK, JSON.stringify({ id: this.id, kod: this.duzen.kod, t: Date.now() })); else localStorage.removeItem(TASLAK); } catch { /* bellek dolu olabilir */ } this.liste(); }; if (hemen) yaz(); else this.tsS = setTimeout(yaz, 500); }
  taslakOku() { try { const t = JSON.parse(localStorage.getItem(TASLAK) || "null"); return t?.kod && t.kod !== this.duzen.kod ? t : null; } catch { return null; } }
  /** Değişiklik yapıldı: ekran, metin ve düğmeler tazelenir. h: yanlışlık yazısı */
  oldu(h = "") { this.dokunus = Date.now(); if (h) this.bilgi(h, true); else this.kosuBirak(); this.ornek = false; this.kur(); this.tazele(); this.taslak(); return !h; }

  /** Metin kutusu, düğmeler, yanlışlık satırı. yalniz: metin kutusuna dokunma (kullanıcı yazıyor) */
  tazele(yalniz = false) {
    if (this.salt) return; const D = this.duzen, kosu = this.kosuBu, S = {}; if (kosu) for (const [id, s] of kosu.durum) { const n = D.bul(id); if (n?.satir) { const a = S[n.satir], d = s.durum; if (!a || d === "is" || (d === "hata" && a !== "is")) S[n.satir] = d; } } for (const h of D.hata) if (h.satir && h.tur === "hata") S[h.satir] = "hata"; { const s = gorunen(D.kod); if (!yalniz && this.ta.value !== s && !this.odak) this.ta.value = s; } const m = this.ta.value; this.pre.innerHTML = boya(m, S); this.pre.scrollTop = this.ta.scrollTop; { const e = this.pre.lastElementChild; this.kodAlt = e ? this.pre.parentNode.offsetTop + e.offsetTop + e.offsetHeight + (this.film ? this.pre.parentNode.parentNode.offsetTop - (this.kodY || 0) : 0) : 0; }
    const h = D.hata.find((x) => x.tur === "hata") || D.hata[0], bos = !this.p.dugum.length; this.hataEl.hidden = !h || (bos && !m.trim()); if (h) { this.hataEl.textContent = `${h.satir ? `Satır ${h.satir}: ` : ""}${h.yazi}`; this.hataEl.classList.toggle("uyari", h.tur !== "hata"); } const cal = !!kosu?.calisiyor, B = (x) => this.tusEl.querySelector(`[data-x="${x}"]`), a = B("calistir"); a.textContent = cal ? "■ DURDUR" : "▶ ÇALIŞTIR"; a.classList.toggle("dur", cal); a.disabled = !cal && bos; const k = B("kaydet"), deg = D.degisti || (!this.id && !bos); k.disabled = !deg || bos; k.classList.toggle("vurgu", deg && !bos && !cal); k.textContent = this.id && !D.degisti ? "KAYITLI" : "KAYDET"; B("geri").disabled = !D.gecmis.length; B("ileri").disabled = !D.sonra.length; B("diz").disabled = !this.p.dugum.some((n) => Number.isFinite(n.x)); this.adEl.textContent = this.p.ad || "Dal"; this.el.dataset.hal = cal ? "calisiyor" : "";
  }
  /** Listedeki satırlar: kayıtlı dallar, taslak, örnekler */
  liste() {
    if (this.salt || !this.listeEl) return; const L = this.d.hepsi(), T = this.taslakOku(), S = (r) => (r.calisiyor ? "çalışıyor" : r.hata ? "yanlış var" : r.bitti ? "tamamlandı" : !r.acik ? "kapalı" : r.sonraki ? zamanSozu(r.sonraki, this.simdi) : r.ne || "adını söyleyince"), h = [];
    if (T) h.push(`<div class="dal-sat taslak" data-t="1"><button class="oyn" title="Taslağı aç">✎</button><span><b>${kac(T.kod.match(/^dal\s+"([^"]*)"/)?.[1] || "Taslak")}</b><i>kaydedilmemiş taslak</i></span></div>`);
    for (const r of L) h.push(`<div class="dal-sat${r.id === this.id ? " sec" : ""}${r.calisiyor ? " calis" : ""}${!r.acik || r.hata ? " soluk" : ""}" data-id="${kac(r.id)}"><button class="oyn" data-y="${r.calisiyor ? "dur" : "calistir"}" title="${r.calisiyor ? "Durdur" : "Çalıştır"}">${r.calisiyor ? "■" : "▶"}</button><span title="${kac(r.ne || "Adını söyleyince çalışır")}"><b>${kac(r.ad)}</b><i>${kac(S(r))}${r.burada ? "" : r.cihaz === "pc" ? " · PC'de" : " · telefonda"}</i></span>${r.ne ? `<button class="ack" data-y="ac" aria-pressed="${r.acik}" title="${r.acik ? "Kendiliğinden çalışmayı kapat" : "Kendiliğinden çalışmayı aç"}">${r.acik ? "◉" : "○"}</button>` : ""}<button class="sil" data-y="sil" title="Sil">✕</button></div>`);
    const O = ORNEKLER.filter((x) => !L.some((r) => sade(r.ad) === sade(x.ad))).slice(0, Math.max(0, 6 - L.length)); if (O.length) h.push(`<h4>${L.length ? "ÖRNEKLER" : "HAZIR ÖRNEKLER"}</h4>`, ...O.map((x) => `<div class="dal-sat ornek" data-o="${kac(x.ad)}"><button class="oyn" title="Örneği aç">＋</button><span><b>${kac(x.ad)}</b><i>${kac(x.ne)}</i></span></div>`)); this.listeEl.innerHTML = `<h4>DALLARIM <b>${L.length}</b></h4>${h.join("") || ""}`;
  }
  async listeTik(ev) {
    const s = ev.target.closest(".dal-sat"); if (!s) return; this.dokunus = Date.now(); this.sekme(""); if (s.dataset.t) { const t = this.taslakOku(); if (t) this.taslakAc(t.kod, this.d.L.has(t.id) ? t.id : ""); return; } if (s.dataset.o) { this.taslakAc(ORNEKLER.find((x) => x.ad === s.dataset.o).kod); return; }
    const id = s.dataset.id, b = ev.target.closest("button"), y = b?.dataset.y; if (y === "calistir") { this.d.calistir(id, {}).then((r) => { if (!r.ok && !r.durduruldu) this.bilgi(r.text, true); }); } else if (y === "dur") this.d.dur(id); else if (y === "ac") { const r = this.d.L.get(id); await this.d.ac(id, !r.acik); if (id === this.id && !this.duzen.degisti) { this.duzen.kaydedildi(this.d.L.get(id).kod); this.tazele(); } } else if (y === "sil") { if (b.dataset.emin) { await this.d.sil(id); if (id === this.id) { this.id = ""; this.duzen.ilk = ""; } this.bilgi("Dal silindi"); } else { b.dataset.emin = "1"; b.textContent = "SİL?"; setTimeout(() => { if (b.isConnected) { delete b.dataset.emin; b.textContent = "✕"; } }, 3500); } } else this.d.goster(id);
  }

  // ------------------------------------------------------------ düğmeler ve komutlar
  is(x) {
    this.dokunus = Date.now(); const D = this.duzen; switch (x) {
      case "calistir": return this.kosuBu?.calisiyor ? this.kosu.durdur() : this.calistir(); case "kaydet": return this.kaydet(); case "pencere": return this.paletAc(); case "yeni": return this.taslakAc(bosDal(this.d.bosAd("Yeni dal")));
      case "diz": this.elle = false; return this.oldu(D.diz()); case "geri": if (D.geri()) { this.kosuBirak(); this.kutuKapat(); this.oldu(); } return true; case "ileri": if (D.ileri()) { this.kosuBirak(); this.kutuKapat(); this.oldu(); } return true; case "kapat": return this.o.kapat?.(); case "kod": case "liste": return this.sekme(this.el.classList.contains("sekme-" + x) ? "" : x);
    } return false;
  }
  sekme(x) { if (this.film) return; this.el.classList.toggle("sekme-kod", x === "kod"); this.el.classList.toggle("sekme-liste", x === "liste"); }
  /** Yazılan cümle: basamaklara çevrilir. Tetiği yoksa kurulunca çalışır, varsa kaydetmeniz beklenir. "sonra …" açık dala eklenir. */
  komut(s) {
    s = String(s || "").trim(); if (!s) return; this.dokunus = Date.now(); if (this.d.bekleyen) { this.d.yanit(s); return; } const ek = /^(?:sonra|ardından|sonunda|bir de|buna|ekle:?)\s+(.+)$/iu.exec(s), now = this.simdi;
    if (ek && this.p.dugum.length) { const c = cevir(ek[1].replace(/\s+ekle$/iu, ""), { now, tek: true }); if (c && !this.duzen.ekleParca(c.kod)) { this.elle = false; this.oldu(); this.bilgi("Eklendi"); return; } }
    const c = cevir(s, { now, tek: true }); if (c) { this.taslakAc(c.kod); if (c.kaydet) this.bilgi(`Kuruldu. KAYDET derseniz ${c.ne || "kendiliğinden"} çalışır.`); else { const kod = this.duzen.kod; setTimeout(() => { if (this.duzen.kod === kod && !this.kosuBu) this.calistir(); }, 700 + 220 * Math.min(8, this.p.dugum.length)); } return; }
    if (this.o.sozle) { this.bilgi("Jarvis bu iş için dalı yazıyor…"); this.o.sozle(`Bu iş için bir dal yaz (dal aracı, islem=yaz): ${s}`); } else this.bilgi("Bu cümleyi basamaklara ayıramadım. Kısa işler olarak yazın: “havayı söyle ve Spotify'ı aç”.", true);
  }
  async calistir() { const D = this.duzen; if (D.hatali) { const h = D.hata.find((x) => x.tur === "hata"); this.bilgi(h.yazi, true); if (h.id) this.alanAc(h.id); return; } this.kutuKapat(); const s = await this.d.calistir(this.id && !D.degisti ? this.id : { kod: D.kod, ad: this.p.ad }, {}); if (!s.ok && !s.durduruldu) this.bilgi(s.text.split("\n")[0], true); }
  async kaydet() { const D = this.duzen; if (D.hatali) { const h = D.hata.find((x) => x.tur === "hata"); this.bilgi(h.yazi, true); if (h.id) this.alanAc(h.id); return false; } const s = await this.d.kaydet(D.kod, { id: this.id }); if (!s.ok) { this.bilgi(s.text, true); return false; } this.id = s.id; D.kaydedildi(this.d.L.get(s.id).kod); try { localStorage.removeItem(TASLAK); } catch { /* yok */ } this.snK = ""; this.tazele(); this.liste(); this.bilgi(`“${s.ad}” kaydedildi. ${s.ne ? `${s.ne[0].toLocaleUpperCase("tr")}${s.ne.slice(1)} çalışacak.` : "Adını söylemeniz yeterli."}`); return true; }
  bilgi(s, hata = false) { if (this.salt) return; this.notEl.textContent = s; this.notEl.classList.toggle("hata", hata); this.notEl.hidden = false; clearTimeout(this.notS); this.notS = setTimeout(() => { this.notEl.hidden = true; }, hata ? 7000 : 4800); }
  soru(ev) { if (this.salt) return; this.sorEl.placeholder = ev.acik ? `${ev.q}  (yanıtınızı yazın ya da söyleyin)` : "Yazın ya da söyleyin"; this.el.classList.toggle("soruyor", !!ev.acik); }
  tus(e) {
    const yazar = e.target.closest?.("input, textarea, select"), k = e.key, ct = e.ctrlKey || e.metaKey; if (k === "Escape") { if (this.kutu) { this.kutuKapat(); e.stopPropagation(); } else if (this.secili || this.seciliKablo >= 0) { this.secili = ""; this.seciliKablo = -1; e.stopPropagation(); } else if (yazar) yazar.blur(); else { e.stopPropagation(); this.o.kapat?.(); } return; } if (ct && !e.altKey && k === "Enter") { e.preventDefault(); this.is("calistir"); return; } if (ct && !e.altKey && k.toLowerCase() === "s") { e.preventDefault(); this.kaydet(); return; }
    if (yazar) return; if (ct && !e.altKey && k.toLowerCase() === "z") { e.preventDefault(); this.is(e.shiftKey ? "ileri" : "geri"); } else if (ct && !e.altKey && k.toLowerCase() === "y") { e.preventDefault(); this.is("ileri"); } else if (k === "Delete" || k === "Backspace") { e.preventDefault(); this.silSecili(); }
  }
  silSecili() { if (this.secili) { const id = this.secili; this.secili = ""; this.kutuKapat(); this.oldu(this.duzen.sil(id, this.elYer())); } else if (this.seciliKablo >= 0) { const k = this.K[this.seciliKablo]; this.seciliKablo = -1; this.kutuKapat(); if (k && !k.veri) this.oldu(this.duzen.cikar(k, this.elYer())); } }
  /** Yerler bir kez elle değiştiyse sabit tutulur; hiç dokunulmadıysa otomatik düzen sürer */
  elYer() { return this.p.dugum.some((n) => Number.isFinite(n.x)) ? this.hedefYer : null; }

  // ------------------------------------------------------------ dokunma
  dalda(e) { const r = this.c.getBoundingClientRect(), k = this.c.width / Math.max(1, r.width), S = this.son || { s: 1, ox: 0, oy: 0 }; return [((e.clientX - r.left) * k - S.ox) / S.s, ((e.clientY - r.top) * k - S.oy) / S.s]; }
  /** Noktada ne var: uç, giriş, pencere, kablo. genis: parmakla dokunma payı */
  vur(x, y, genis = 1) {
    const N = [...this.p.dugum].reverse(), r = 11 * genis; for (const n of N) { const q = this.poz.get(n.id); if (!q) continue; for (const [k, a, b] of uclar(q, n.tur)) if (Math.hypot(a - x, b - y) < r + (k === "hata" ? 1 : 5)) return { tur: "uc", id: n.id, k }; }
    for (const n of N) { const q = this.poz.get(n.id); if (!q) continue; if (TUR.get(n.tur)?.grup !== "tetik") { const [a, b] = giris(q); if (Math.hypot(a - x, b - y) < r) return { tur: "giris", id: n.id }; } if (x >= q.x - 3 && x <= q.x + PEN.w + 3 && y >= q.y && y <= q.y + PEN.h) return { tur: "pencere", id: n.id }; } const i = kabloBul(this.Y || [], x, y, 7 * genis); return i >= 0 ? { tur: "kablo", i } : { tur: "bos" };
  }
  dokun(c) {
    const P = new Map(); let is = null, uzun = 0; const birim = () => (this.c.width / Math.max(1, this.c.getBoundingClientRect().width)) / (this.son?.u || 1), bitir = () => { clearTimeout(uzun); is = null; this.sur = null; this.tak = null; c.classList.remove("tutuyor"); };
    c.addEventListener("contextmenu", (e) => { e.preventDefault(); if (this.salt) return; const [x, y] = this.dalda(e), h = this.vur(x, y); if (h.tur === "pencere") this.alanAc(h.id); else if (h.tur === "bos") this.paletAc({ x, y }); });
    c.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || this.salt) return; this.dokunus = Date.now(); P.set(e.pointerId, [e.clientX, e.clientY]); try { c.setPointerCapture(e.pointerId); } catch { /* fare olayı üretilmiş olabilir */ } c.focus({ preventScroll: true }); if (P.size === 2) { bitir(); const [a, b] = [...P.values()]; is = { tur: "iki", d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; return; }
      const el2 = e.pointerType !== "mouse", [x, y] = this.dalda(e), h = this.vur(x, y, el2 ? 1.9 : 1); is = { ...h, x, y, cx: e.clientX, cy: e.clientY, el: el2, esik: el2 ? 9 : 4, t: Date.now() }; this.kutuKapat();
      if (h.tur === "giris") { const k = [...this.K].reverse().find((q) => q.b === h.id && !q.veri); if (k) is = { ...is, tur: "tak", id: k.a, k: k.k, eski: k }; else is.tur = "pencere"; } else if (h.tur === "uc") is.tur = "tak"; if (is.tur === "pencere") { const q = this.poz.get(is.id); is.dx = q.x - x; is.dy = q.y - y; this.secili = is.id; this.seciliKablo = -1; } if (is.tur === "tak") this.takip(is, x, y); if (el2 && (is.tur === "bos" || is.tur === "pencere")) uzun = setTimeout(() => { if (!is || is.oynadi) return; const q = is; navigator.vibrate?.(12); bitir(); if (q.tur === "bos") this.paletAc({ x: q.x, y: q.y }); else this.alanAc(q.id); }, 480);
    });
    c.addEventListener("pointermove", (e) => {
      if (P.has(e.pointerId)) P.set(e.pointerId, [e.clientX, e.clientY]); if (!is) { if (e.pointerType === "mouse") { const [x, y] = this.dalda(e), h = this.vur(x, y); this.uzeri = h.tur === "kablo" || h.tur === "bos" ? "" : h.id; this.uzeriKablo = h.tur === "kablo" && !this.salt ? h.i : -1; c.style.cursor = h.tur === "uc" || h.tur === "giris" ? "crosshair" : h.tur === "pencere" ? "pointer" : h.tur === "kablo" ? "pointer" : "grab"; } return; }
      if (is.tur === "iki") { if (P.size < 2) return; const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; this.yakin(d / Math.max(20, is.d), { clientX: m[0], clientY: m[1] }); const k = birim(); this.gorunum.x += (m[0] - is.m[0]) * k; this.gorunum.y += (m[1] - is.m[1]) * k; is.d = d; is.m = m; return; }
      if (!is.oynadi && Math.hypot(e.clientX - is.cx, e.clientY - is.cy) < is.esik) return; if (!is.oynadi) { is.oynadi = true; clearTimeout(uzun); c.classList.add("tutuyor"); } const [x, y] = this.dalda(e); if (is.tur === "tak") this.takip(is, x, y); else if (is.tur === "pencere") this.sur = { id: is.id, x: x + is.dx, y: y + is.dy }; else { const k = birim(); this.elle = true; this.gorunum.x += (e.clientX - (is.sx ?? is.cx)) * k; this.gorunum.y += (e.clientY - (is.sy ?? is.cy)) * k; is.sx = e.clientX; is.sy = e.clientY; }
    });
    const birakildi = (e) => {
      P.delete(e.pointerId); const q = is; if (!q) return; if (q.tur === "iki") { if (!P.size) bitir(); return; } const [x, y] = this.dalda(e), sur = this.sur; bitir(); if (e.type === "pointercancel") return;
      if (q.tur === "tak") { const h = this.vur(x, y, q.el ? 1.9 : 1), b = h.id && h.id !== q.id ? h.id : ""; if (q.eski) { if (b === q.eski.b) return; if (!q.oynadi) return; const h1 = this.duzen.yap((p) => { this.duzen.sabitle(p, this.elYer()); p.kablo = p.kablo.filter((z) => !(z.a === q.eski.a && z.k === q.eski.k && z.b === q.eski.b)); if (b) { const n = this.duzen.takilirMi(q.id, q.k, b, p); if (n) return n; p.kablo.push({ a: q.id, k: q.k, b }); } }); this.oldu(h1); return; } if (!q.oynadi) { this.paletAc({ kaynak: { a: q.id, k: q.k } }); return; } if (b) this.oldu(this.duzen.tak(q.id, q.k, b, this.elYer())); else if (h.tur === "bos" || h.tur === "kablo") this.paletAc({ x: x - PEN.w / 2, y, kaynak: { a: q.id, k: q.k } }); return; }
      if (q.tur === "pencere") { if (q.oynadi && sur) { this.elle = true; const p0 = this.poz.get(q.id); this.duzen.tasi(q.id, sur.x, sur.y, this.hedefYer); this.oldu(); if (p0) { p0.x = sur.x; p0.y = sur.y; } } else this.alanAc(q.id); return; } if (q.oynadi) return; if (q.tur === "kablo") { this.secili = ""; this.seciliKablo = q.i; this.kabloKutu(q.i, x, y); return; } this.secili = ""; this.seciliKablo = -1;
    };
    c.addEventListener("pointerup", birakildi); c.addEventListener("pointercancel", birakildi); c.addEventListener("dblclick", (e) => { const [x, y] = this.dalda(e); if (!this.salt && this.vur(x, y).tur === "bos") this.paletAc({ x, y }); }); c.addEventListener("wheel", (e) => { e.preventDefault(); this.yakin(Math.exp(-clamp(e.deltaY, -160, 160) * (e.ctrlKey ? 0.008 : 0.0016)), e); }, { passive: false }); c.addEventListener("pointerleave", () => { this.uzeri = ""; this.uzeriKablo = -1; });
  }
  /** Sürüklenen kablo: ucu işaretçide; altındaki pencere uygunsa yuvasına yapışır */
  takip(is, x, y) { const q = this.poz.get(is.id), n = this.duzen.bul(is.id); if (!q || !n) return; const A = cikis(q, n.tur, is.k), h = this.vur(x, y, is.el ? 1.9 : 1), b = h.id && h.id !== is.id && (is.eski?.b === h.id || !this.duzen.takilirMi(is.id, is.k, h.id)) ? h.id : ""; this.tak = { hedef: b, P: kabloYolu(A, b ? giris(this.poz.get(b)) : [x, y], { yan: is.k === "hata" }), eski: is.eski }; }
  yakin(k, e) { const V = this.gorunum, S = this.son; if (!S) return; const r = this.c.getBoundingClientRect(), q = this.c.width / Math.max(1, r.width), cx = ((e.clientX - r.left) * q - (S.ox - V.x * S.u)) / S.u, cy = ((e.clientY - r.top) * q - (S.oy - V.y * S.u)) / S.u, s = clamp(V.s * k, 0.3, 2.6), f = s / V.s; this.elle = true; V.x = cx - (cx - V.x) * f; V.y = cy - (cy - V.y) * f; V.s = s; }

  // ------------------------------------------------------------ küçük pencereler: palet, alanlar, kablo
  kutuKapat() { this.kutu?.remove(); this.kutu = null; this.kutuY = null; this.sonAlan = null; }
  /** Kutuyu verilen dal noktasının (ya da pencerenin) yanına koyar; dar ekranda alta oturur (css) */
  kutuAc(cls, yer) { this.kutuKapat(); const b = (this.kutu = el("div", "dal-kutu " + cls)); b.addEventListener("pointerdown", (e) => e.stopPropagation()); this.el.append(b); this.kutuY = yer; return b; }
  kutuYeri() { const b = this.kutu, y = this.kutuY; if (!b || !this.son || (!this.film && this.el.clientWidth < 700)) return; const S = this.son, k = this.c.width / Math.max(1, this.c.clientWidth), W = this.el.clientWidth, H = this.el.clientHeight, w = b.offsetWidth, h = b.offsetHeight, top0 = this.c.offsetTop, sol0 = this.c.offsetLeft, q = y?.id ? this.poz.get(y.id) : null, X = (v) => sol0 + (S.ox + v * S.s) / k, Y = (v) => top0 + (S.oy + v * S.s) / k; let x, t; if (q) { x = X(q.x + PEN.w) + 12; t = Y(q.y) - 6; if (x + w > W - 8) x = X(q.x) - w - 12; } else if (y && Number.isFinite(y.x)) { x = X(y.x) + 6; t = Y(y.y) + 6; } else { x = (W - w) / 2; t = H * 0.16; } b.style.left = Math.round(clamp(x, 8, Math.max(8, W - w - 8))) + "px"; b.style.top = Math.round(clamp(t, 8, Math.max(8, H - h - 8))) + "px"; }

  /** Pencere türleri listesi (film: gri açılır liste). x, y: konacağı yer; kaynak: { a, k } ya da kablo: arasına girilecek */
  paletAc({ x, y, kaynak = null, kablo = null } = {}) {
    const b = this.kutuAc("dal-palet", Number.isFinite(x) ? { x, y } : kaynak ? { id: kaynak.a } : null); b.innerHTML = `<input type="search" placeholder="Pencere ara" aria-label="Pencere ara" autocomplete="off" spellcheck="false"><div class="dal-turler" role="listbox"></div>`; const inp = b.querySelector("input"), L = b.querySelector(".dal-turler"); let sec = 0, U = [];
    const ciz = () => { const q = sade(inp.value); U = TURLER.filter((t) => !((kaynak || kablo) && t.grup === "tetik")).map((t) => { const s = [t.tur, t.ad, ...t.soz].map(sade); return { t, p: !q ? 1 : s.some((a) => a.startsWith(q)) ? 3 : s.some((a) => a.includes(q)) ? 2 : sade(t.bilgi).includes(q) ? 0.5 : 0 }; }).filter((u) => u.p); if (q) U.sort((a, c) => c.p - a.p); sec = clamp(sec, 0, Math.max(0, U.length - 1)); let g = ""; L.innerHTML = U.map(({ t }, i) => `${!q && t.grup !== g ? ((g = t.grup), `<h5>${GRUP[t.grup]}</h5>`) : ""}<button data-t="${kac(t.tur)}" data-g="${t.grup}" class="${i === sec ? "sec" : ""}"><b>${kac(t.ad)}</b><i>${kac(t.bilgi)}</i></button>`).join("") || "<p>Bu adda pencere yok</p>"; L.querySelector(".sec")?.scrollIntoView({ block: "nearest" }); };
    const al = (tur) => { this.kutuKapat(); const D = this.duzen, tek = !this.p.dugum.some((n) => Number.isFinite(n.x)), yerli = Number.isFinite(x) && !kablo; const id = D.ekle(tur, { ...(yerli || !tek ? { x: x ?? this.poz.get(kaynak?.a || kablo?.a)?.x ?? 0, y: y ?? (this.poz.get(kaynak?.a || kablo?.a)?.y ?? 0) + PEN.ay } : {}), yer: yerli || !tek ? this.hedefYer : null, kaynak, kablo }); if (!id) return; this.oldu(); this.secili = id; if (TUR.get(tur).alan.length) this.alanAc(id); };
    inp.oninput = () => { sec = 0; ciz(); }; inp.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sec += e.key === "ArrowDown" ? 1 : -1; ciz(); } else if (e.key === "Enter") { e.preventDefault(); if (U[sec]) al(U[sec].t.tur); } }; L.onclick = (e) => { const q = e.target.closest("button"); if (q) al(q.dataset.t); }; ciz(); this.kutuYeri(); if (matchMedia("(pointer: fine)").matches) inp.focus();
  }
  kabloKutu(i, x, y) { const k = this.K[i]; if (!k) return; const b = this.kutuAc("dal-telkutu", { x, y }); b.innerHTML = k.veri ? `<p>“${kac(k.b)}” penceresi “${kac(k.a)}” değerini kullanıyor. Kaldırmak için yazısından {${kac(k.a)}} yerini silin.</p>` : `<button data-y="ara">＋ ARAYA PENCERE</button><button data-y="cik">✕ KABLOYU ÇIKAR</button>`; b.onclick = (e) => { const q = e.target.closest("button")?.dataset.y; if (q === "cik") { this.kutuKapat(); this.seciliKablo = -1; this.oldu(this.duzen.cikar(k, this.elYer())); } else if (q === "ara") this.paletAc({ x, y, kablo: k }); }; this.kutuYeri(); }

  /** Pencerenin alanları: türüne göre kutular, hazır seçenekler ve kullanılabilir değerler */
  alanAc(id) {
    const n = this.duzen.bul(id), t = n && TUR.get(n.tur); if (!t || this.salt) return; this.secili = id; const b = this.kutuAc("dal-alan", { id }), D = this.duzen, kosu = this.kosuBu; let kim = id; const baslik = () => `<header data-g="${t.grup}"><b>${kac(t.ad)}</b><button data-y="kapat" aria-label="Kapat">✕</button></header>`;
    b.innerHTML = `${baslik()}<p class="ne">${kac(t.bilgi)}</p>${t.alan.map((a) => `<label class="alan" data-a="${kac(a.id)}"><span>${kac(a.etiket)}${a.ist || t.girer === a.id ? " <i>isteğe bağlı</i>" : ""}</span>${this.kutucuk(a, n.d[a.id])}<em hidden></em></label>`).join("")}<div class="degerler"></div><footer><label class="adi"><span>Adı</span><input data-ad="1" value="${kac(n.id)}" spellcheck="false" autocapitalize="off"></label><button data-y="cogalt">ÇOĞALT</button><button data-y="sil" class="sil">SİL</button></footer>`;
    const V = ustler(D.p, id), donguIci = V.some((u) => TUR.get(D.bul(u)?.tur)?.dongu), C = [...V.flatMap((u) => { const x = D.bul(u), W = Object.keys(TUR.get(x.tur)?.ver || {}); return TUR.get(x.tur)?.grup === "tetik" && x.tur !== "söz" ? [] : [u, ...W.map((w) => `${u}.${w}`)]; }), ...(donguIci ? ["öğe", "sıra"] : []), ...(V.length ? ["girdi"] : []), "saat", "tarih", "gün"].slice(0, 26), yazili = t.alan.some((a) => ["metin", "ad", "ifade", "liste", "json"].includes(a.tip)); if (yazili && C.length) b.querySelector(".degerler").innerHTML = `<span>Değer ekle</span>${C.map((c) => `<button data-d="${kac(c)}">${kac(c)}</button>`).join("")}`; if (kosu) { const v = kosu.degerler.get(id), s = kosu.durum.get(id); if (v || s?.hata) b.querySelector(".ne").insertAdjacentHTML("afterend", `<p class="cikti${s.hata ? " hata" : ""}">${kac(yazi(s.hata || v?.yazi)).slice(0, 700)}</p>`); }
    const yazildi = (a, v) => { this.dokunus = Date.now(); this.kosuBirak(); D.alan(kim, a, v, this.elYer()); this.oldu(); const e = D.alanHata(kim, a), m = b.querySelector(`[data-a="${CSS.escape(a)}"] em`); m.hidden = !e; m.textContent = e || ""; };
    b.addEventListener("focusin", (e) => { if (e.target.matches("[data-a] input, [data-a] textarea")) this.sonAlan = e.target; }); b.addEventListener("input", (e) => { const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return; const f = t.alan.find((q) => q.id === a), v = e.target.value; yazildi(a, f.tip === "liste" ? v.split("\n") : f.tip === "tarih" ? v.replace("T", " ") : v); });
    b.addEventListener("click", (e) => {
      const q = e.target.closest("button"); if (!q) return; e.preventDefault(); const y = q.dataset.y, a = q.closest("[data-a]")?.dataset.a; if (y === "kapat") { this.kutuKapat(); return; } if (y === "sil") { this.silSecili(); return; } if (y === "cogalt") { const z = D.cogalt(kim, this.hedefYer); this.oldu(); if (z) this.alanAc(z); return; }
      if (q.dataset.s !== undefined) { const f = t.alan.find((z) => z.id === a), i = b.querySelector(`[data-a="${CSS.escape(a)}"] input`), v = q.dataset.s; if (f.tip === "saat") { const s = (i.value.match(/\d{1,2}[:.]\d{2}|\d{1,2}/) || ["08:00"])[0]; i.value = `${s}${v ? " " + v : ""}`; yazildi(a, i.value); } else if (i) { i.value = v; yazildi(a, v); } else { const ac = q.getAttribute("aria-pressed") === "true"; for (const z of q.parentNode.children) z.setAttribute("aria-pressed", "false"); if (!ac || !f.ist) q.setAttribute("aria-pressed", "true"); yazildi(a, ac && f.ist ? "" : v); } return; }
      if (q.dataset.d) { const i = this.sonAlan?.isConnected ? this.sonAlan : [...b.querySelectorAll("[data-a] textarea, [data-a] input")].at(-1); if (!i) return; const f = t.alan.find((z) => z.id === i.closest("[data-a]").dataset.a), s = f.tip === "ifade" && /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(q.dataset.d) ? q.dataset.d : `{${q.dataset.d}}`, p0 = i.selectionStart ?? i.value.length; i.setRangeText(s, p0, i.selectionEnd ?? p0, "end"); i.focus(); i.dispatchEvent(new Event("input", { bubbles: true })); }
    });
    const ad = b.querySelector("[data-ad]"); ad.onchange = () => { const h = D.adla(kim, ad.value); if (h) { this.bilgi(h, true); ad.value = kim; return; } const y = ad.value.trim().replace(/\s+/g, "_"), q = this.poz.get(kim), z = this.dogum.get(kim); if (q && y !== kim) { this.poz.set(y, q); this.dogum.set(y, z); } kim = y; ad.value = y; this.secili = y; this.kutuY = { id: y }; this.oldu(); }; this.kutuYeri(); if (matchMedia("(pointer: fine)").matches) b.querySelector("[data-a] textarea, [data-a] input")?.focus();
  }
  kutucuk(a, v = "") {
    const D = (L) => `<div class="hazir">${L.map(([s, y]) => `<button type="button" data-s="${kac(s)}">${kac(y || s)}</button>`).join("")}</div>`, I = (tip, ip, ek = "") => `<input type="${tip}" value="${kac(v)}" placeholder="${kac(ip)}" spellcheck="false" ${ek}>`; switch (a.tip) {
      case "secim": return `<div class="hazir sec">${a.sec.map(([s]) => `<button type="button" data-s="${kac(s)}" aria-pressed="${v === s}">${kac(s)}</button>`).join("")}</div>`; case "metin": case "json": return `<textarea rows="3" placeholder="${a.tip === "json" ? '{"bilgi": "değer"}' : "Yazın"}">${kac(v)}</textarea>`; case "liste": return `<textarea rows="2" placeholder="Her satıra bir söz">${kac(Array.isArray(v) ? v.join("\n") : v)}</textarea>`;
      case "saat": return I("text", "08:00 hafta içi") + D([["", "her gün"], ["hafta içi"], ["hafta sonu"]]); case "sure": return I("text", "10 dk") + D([["30 sn"], ["5 dk"], ["15 dk"], ["1 saat"]]); case "zaman": return I("text", "10 dk sonra ya da yarın 09:00") + D([["10 dk sonra"], ["1 saat sonra"], ["yarın 09:00"]]); case "tarih": return `<input type="datetime-local" value="${kac(String(v).replace(" ", "T").slice(0, 16))}">`; case "ifade": return I("text", "yağış > 40"); case "sayi": return I("text", "40", 'inputmode="decimal"');
      default: { const P = a.id === "ad" && this.o.projeler?.() ? this.o.projeler().slice(0, 8).map((x) => [x]) : null, M = a.id === "malzeme" ? MALZEME.map((m) => [m.soz]) : null; return I("text", "") + (M ? D(M) : P?.length ? `<div class="hazir proje">${P.map(([x]) => `<button type="button" data-s="${kac(x)}">${kac(x)}</button>`).join("")}</div>` : ""); }
    }
  }
  /** Dalın kendisi: ad, açıklama, kendiliğinden çalışma, hangi cihazda çalışacağı */
  dalAlani() {
    const b = this.kutuAc("dal-alan dal-bilgi", null), p = this.p, r = this.id && this.d.L.get(this.id); b.innerHTML = `<header data-g="akil"><b>DAL</b><button data-y="kapat" aria-label="Kapat">✕</button></header><label class="alan"><span>Adı</span><input data-q="ad" value="${kac(p.ad)}"></label><label class="alan"><span>Açıklama</span><textarea data-q="not" rows="2">${kac(p.not || "")}</textarea></label>${tetikler(p).length ? `<div class="alan"><span>Kendiliğinden çalışsın</span><div class="hazir sec"><button data-z="1" aria-pressed="${p.acik !== false}">AÇIK</button><button data-z="0" aria-pressed="${p.acik === false}">KAPALI</button></div></div>` : ""}<p class="ne">${kac(tetikler(p).map(tetikSozu).filter(Boolean).join("; ") || "Başlatan pencere yok: adını söyleyince ya da ÇALIŞTIR'a basınca çalışır.")}${r?.kez ? ` · ${r.kez} kez çalıştı` : ""}</p>`;
    b.oninput = (e) => { const q = e.target.dataset.q; if (q === "ad") this.oldu(this.duzen.dalAdi(e.target.value)); else if (q === "not") this.oldu(this.duzen.yap((x) => { x.not = e.target.value.replace(/\s+/g, " ").trim(); }, "not")); }; b.onclick = (e) => { const q = e.target.closest("button"); if (!q) return; if (q.dataset.y === "kapat") this.kutuKapat(); else if (q.dataset.z) { for (const z of q.parentNode.children) z.setAttribute("aria-pressed", String(z === q)); this.oldu(this.duzen.yap((x) => { x.acik = q.dataset.z === "1"; })); } }; this.kutuYeri();
  }
}
