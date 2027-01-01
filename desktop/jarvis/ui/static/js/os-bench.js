// Jarvis OS proje tezgâhı: Jarvis'le yapılan projeler filmdeki gibi ekranda kurulur, taranır, patlatılır ve render alınır.
//  - PROJE: büyük teknik çizim (devre, 3D model ya da birbirine kablolu kod pencereleri)
//  - PARÇALAR: patlatılmış parça listesi · GÖRÜNÜŞLER: üst/ön/yan · PROJELER: kablolarla bağlı proje duvarı
// Her şey sesle yönetilir (cmd): "projeyi parçalara ayır", "render al", "servoyu göster", "sonraki proje"…
// Çizilen her parça, bacak ve kablo projenin kendi dosyalarından gelir.

import { engine, engineNow, projector, fitCam, rects, cover, subScene, build2, wire2d } from "./os-render.js";
import { perfLevel } from "./perf.js";
import { loadProject, sampleProject, findProject, projectFromArgs, draftProject, bodyOf, kindOf, KIND, MATERIAL_TR } from "./os-projects.js";
import { FireFx } from "./os-fire.js";
import { MATERIALS } from "./model3d/spec.js";
import { layoutGraph } from "./panel-spec.js";
import { PAINTS, parsePaint, mixCoat, paintNames } from "./os-paint.js";
import { katEkle, katla, tart } from "./madde.js";
import { guides } from "./os-vitrin.js";
import { TAU, COND, MONO, INK, clamp, lerp, cutTo, eyeMark, ruler, segBar, plate, settings } from "./os-draw.js";

const up = (s) => String(s ?? "").toLocaleUpperCase("tr");
const ease = (t) => t * t * (3 - 2 * t);
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const fold = (s) => String(s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, " ").trim();
/** Proje akışının yazdıkları (js/akis.js): bunlar değişince proje yeniden kurulmaz */
const KENDI = /^(?:jarvis\.json|notlar\.md|(?:render|uretim)\/)/;
const POWER = /^(gnd|vcc|vdd|v\+|v-|vin|vbus|[35]v|3v3|3\.3v)(\.\d+)?$/i;
const PHASES = { build: ["KURULUYOR", 4.6], line: ["ÇİZİM", 12], burst: ["PATLATILMIŞ", 13], real: ["RENDER", 11], rest: ["ÇİZİM", 7] };
const NEXT = { build: "line", line: "burst", burst: "real", real: "rest", rest: "line" };
export const BENCH_TOOLS = { make_project: "PROJE KURULUYOR", arduino_project: "DEVRE KURULUYOR", create_project: "YAZILIM YAZILIYOR", design_3d: "3D TASARLANIYOR", make_3d_model: "3D TASARLANIYOR", arduino_compile: "DERLENİYOR", arduino_upload: "KARTA YÜKLENİYOR", simulate_project: "SİMÜLASYON", micropython_run: "KARTTA ÇALIŞIYOR", pi_python: "PI'DE ÇALIŞIYOR", run_code: "KOD ÇALIŞIYOR" };

export class Bench {
  /** projects(): liste · read(p, f): dosya metni · onChange(b, why) · sound(ad) */
  constructor({ projects, read, onChange = () => {}, sound = () => {} }) {
    Object.assign(this, { projects, read, onChange, sound });
    this.list = []; this.i = -1; this.prj = null; this.sc = null; this.key = 0;
    this.phase = "build"; this.t = 0; this.time = 0; this.manual = null; this.hold = 0; this.work = null; this.auto = true; this.laps = 0;
    this.v = { build: 0, wire: 0, ex: 0, real: 0, yaw: 0.6, pitch: 0.44, zoom: 1 };
    this.user = { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 };
    this.hot = null; this.cache = new Map(); this.thumbs = new Map(); this.kayitlar = new Map(); this.oda = null; this.sabit = 0; this.fits = new Map(); this.hits = new WeakMap(); this.jobs = []; this.loading = 0;
  }
  get kind() { return this.prj?.kind || ""; }
  /** Açık projenin konuşma kaydı (notlar, sürümler; js/akis.js) ya da null */
  get kayit() { return this.kayitlar.get(this.prj?.src?.path || this.list[this.i]?.path) || null; }
  /** Yazılacak gerçek kod dosyaları: açık projeninki; onda kod yoksa (3D tasarım) kodu olan başka projenin. */
  codeFiles() {
    const of = (p) => (p && !p.sample ? p.code.filter((c) => c.text.trim()).map((c) => ({ title: c.name, lang: c.lang, text: c.text, project: p.name })) : []), own = of(this.prj); if (own.length) return own;
    for (const c of [...this.cache.values()].reverse()) { const l = of(c.prj); if (l.length) return l; }
    const p = this.list.find((q) => !this.cache.has(q.path) && (q.files || []).some((f) => /\.(ino|py|cpp|c|h|js|html)$/i.test(f.name))); if (p) this.load(p).catch(() => {});
    return [];
  }
  get label() { const m = this.manual; return this.work ? this.work.label : m ? (m.real ? "RENDER" : m.ex ? "PATLATILMIŞ" : "ÇİZİM") : PHASES[this.phase][0]; }

  // ------------------------------------------------------------ projeler
  /** Listeyi tazeler. prefer: yol/ad (yeni yapılan proje) → onu seçer. */
  async refresh(prefer = "", { quiet = false } = {}) {
    let list = [];
    try { list = (await this.projects()) || []; } catch { list = this.list; }
    list = list.filter((p) => (p.files || []).length && p.path !== "(kök)");
    const sig = (p) => p.path + "|" + (p.files || []).filter((f) => !KENDI.test(f.name)).length, old = new Map(this.list.map((p) => [p.path, sig(p)]));
    const fresh = this.list.length || prefer ? list.find((p) => old.get(p.path) !== sig(p)) : null, cur = this.list[this.i]?.path;
    this.list = list;
    let i = prefer ? list.findIndex((p) => p.path === prefer) : -1;
    if (i < 0 && prefer) i = findProject(list, prefer);
    if (i < 0 && prefer) i = list.findIndex((p) => String(prefer).includes(p.path) || p.path.endsWith(String(prefer)));
    if (i < 0 && fresh && this.i >= 0) i = list.indexOf(fresh);
    if (prefer || fresh) for (const p of [list[i], fresh]) if (p) this.forget(p.path);
    if (i >= 0) return this.select(i, { fresh: !quiet });
    if (prefer && this.prj?.draft) { this.onChange(this, "list"); return; }   // yeni proje listede yok: çizim ekranda kalsın
    i = list.findIndex((p) => p.path === cur);
    if (i >= 0) { this.i = i; this.onChange(this, "list"); return; }
    return this.select(list.length ? 0 : -1);
  }
  forget(id) { const c = this.cache.get(id); for (const q of c ? [c, c.alt] : []) if (q && q.prj !== this.prj) q.sc?.dispose?.(); this.cache.delete(id); for (const k of [...this.thumbs.keys()]) if (k.startsWith(id + "|")) this.thumbs.delete(k); }
  async load(p) {
    if (!p) return { prj: sampleProject(), sc: null };
    const c = this.cache.get(p.path); if (c) { this.cache.delete(p.path); this.cache.set(p.path, c); return c; }
    const prj = await loadProject(p, (f) => this.read(p, f)), out = { prj, sc: null }, df = (p.files || []).find((f) => f.name === "jarvis.json");
    if (df) { try { out.kat = JSON.parse(await this.read(p, df))?.kat; } catch { /* kayıt okunamadı */ } if (!Array.isArray(out.kat)) out.kat = null; }   // proje dosyasındaki kaplama: proje hep son hâliyle açılır
    this.pair(out); if (out.kat && out.alt) { out.alt.kat = out.kat; out.kat = null; } this.cache.set(p.path, out);
    for (const [k, v] of this.cache) { if (this.cache.size <= 5) break; if (v.prj !== this.prj && v.alt?.prj !== this.prj && v !== out) { v.sc?.dispose?.(); v.alt?.sc?.dispose?.(); this.cache.delete(k); } }
    return out;
  }
  /** Projenin iki yüzü: devre ve 3D gövde (alt ↔ alt). */
  pair(c) { const b = bodyOf(c.prj); if (b) { c.alt = { prj: b, sc: null, alt: c }; } return c; }
  /** Devre ↔ gövde: "devreyi göster", "gövdeyi göster". want: "body" | "circuit" | "" (öbür yüz) */
  async face(want = "", { by = "user", fresh = false } = {}) {
    const c = this.at, cur = c?.prj.face || "circuit"; if (!c || (want && want === cur)) return !!c; if (!c.alt) return false;
    const n = ++this.loading; await this.scene(c.alt); if (n !== this.loading) return true; const i = this.i, laps = this.laps; this.show(c.alt, i, { fresh, by }); this.laps = laps; return true;
  }
  async scene(c) {
    if (c.sc || !(c.prj.circuit || c.prj.spec)) return c.sc;
    const e = await engine();
    try { c.sc = e ? e.build(c.prj) : build2(c.prj); } catch (err) { console.warn("Proje sahnesi kurulamadı:", c.prj.name, err); c.sc = null; try { c.sc = build2(c.prj); } catch { /* yalnız yazılı gösterilir */ } }
    if (c.sc && c.kat?.length && !c.coat) c.coat = katla(c.sc.parts, c.kat, (ad) => this.findPart(ad, c.sc)?.hot || null); return c.sc;
  }
  async select(i, { fresh = true, by = "" } = {}) {
    const p = this.list[i] || null, n = ++this.loading;
    let c = await this.load(p); if (c.alt && c.prj.own && fresh) c = c.alt;   // özgün gövdesi olan proje önce gövdesiyle açılır
    await this.scene(c);
    if (n !== this.loading) return;   // bu arada başka proje seçildi
    this.show(c, p ? i : -1, { fresh, by });
    return this.prj;
  }
  show(c, i, { fresh = true, by = "" } = {}) {
    this.odaKapat();
    const old = this.draftC; if (old && old !== c) { old.sc?.dispose?.(); this.draftC = null; }
    this.settled = true; this.fx = null; this.i = i; this.prj = c.prj; this.sc = c.sc; this.at = c; this.coat = c.coat ? { from: null, to: c.coat, at: -99 } : null; this.key++; this.fits.clear(); this.hot = null; this.laps = 0;
    this.user = { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 }; this.manual = null; this.hold = by ? 60 : 0;
    if (fresh) { this.go("build"); Object.assign(this.v, { build: 0, wire: 0, ex: 0, real: 0 }); this.sound("build"); } else this.go("line");
    this.onChange(this, "project");
  }
  /** Hazır proje nesnesini gösterir (2. monitör ana pencereden alır). */
  adopt(prj, o = {}) { return (this.adopting = this.take(prj, o)); }
  async take(prj, o = {}) { const n = ++this.loading, c = { prj, sc: null }; await this.scene(c); if (n !== this.loading) return; const old = this.held; this.held = c; this.show(c, o.i ?? -1, o); if (old) old.sc?.dispose?.(); }
  go(ph) { this.phase = ph; this.t = 0; }
  next(d = 1) { const n = this.list.length; return n ? this.select((this.i + d + n) % n, { by: "user" }) : null; }

  /** Proje aracı çalışıyor: filmdeki gibi parçalar gelir gelmez kurulmaya başlar. */
  async startWork(tool, args = {}) {
    const label = BENCH_TOOLS[tool]; if (!label) return;
    this.work = { tool, label, t0: this.time, f: null, name: String(args.name || args.project || args.request || "").slice(0, 60) };
    const d = projectFromArgs(tool, args);
    if (d) { const c = { prj: d, sc: null }; this.loading++; const n = this.loading; await this.scene(c); if (n === this.loading && this.work) { this.show(c, -1); this.draftC = c; } }
    else if (args.project || /compile|upload|simulate/.test(tool)) { const k = findProject(this.list, args.project || args.name || ""); if (k >= 0 && k !== this.i) this.select(k, { fresh: false }); }
    this.onChange(this, "work");
  }
  progress(f) { if (this.work) this.work.f = f; }
  /** Proje motoru dosyaları yazdı: taslağın yerini kayıtlı proje alır (iş kaydı kapanınca da aynı proje kalır). */
  async made(path) { this.fresh = path; this.forget(path); if (!this.work) await this.refresh(path); }
  /** Proje motorunun taslağı: dosyalar yazılmadan önce kurulmaya başlar. */
  async draft(q) {
    if (!this.work) this.work = { tool: "make_project", label: BENCH_TOOLS.make_project, t0: this.time, f: null, name: q.name || "" };
    const c = this.pair({ prj: draftProject(q), sc: null }), first = !this.prj?.draft || this.prj.name !== q.name, n = ++this.loading; await this.scene(c); if (n !== this.loading || !this.work) { c.sc?.dispose?.(); return; }
    this.show(c, -1, { fresh: first }); this.draftC = c; this.onChange(this, "work");
  }
  /** Simülasyon sürerken enerjili kart pinleri: [{ pin, hot }] (null: kapat). O pinlerin kabloları parlar. */
  livePins(list) { this.pins = list ? new Set(list.filter((p) => p.hot).map((p) => String(p.pin).replace(/^D(?=\d)/i, ""))) : null; }
  async endWork(ok = true, made = "") {
    const w = this.work; this.work = null; if (!w) return; made ||= this.fresh || ""; this.fresh = "";
    const creates = /project$|3d/.test(w.tool) && w.tool !== "simulate_project";
    if (creates && ok) { await this.refresh(made || w.name || " "); this.done = this.time + 7; }
    else if (creates) await this.select(Math.max(0, this.i), { fresh: false });
    this.onChange(this, "done");
  }

  // -------------------------------------------------------------- komutlar
  /** Sesli/yazılı komut. → { ok, text } (text: Jarvis'in söyleyeceği kısa cümle). */
  async cmd(action, arg = "") {
    const a = String(action || "").toLowerCase(), say = (text, ok = true) => ({ ok, text }), name = () => this.prj?.name || "proje";
    const man = (o, s = 90) => { this.manual = { ...(this.manual || {}), ...o }; this.hold = s; };
    if (a === "next" || a === "prev") { if (this.list.length < 2) return say(this.list.length ? "Başka proje yok, efendim." : "Henüz proje yok, efendim.", false); await this.next(a === "next" ? 1 : -1); return say(`${name()} ekranda.`); }
    if (a === "show" || a === "open") {
      if (!this.list.length) await this.refresh();
      if (!this.list.length) return say("Henüz kayıtlı proje yok, efendim. İsterseniz birlikte yapalım.", false);
      const n = /^\d+$/.test(String(arg).trim()) ? +arg - 1 : /^(son|en son|latest)$/i.test(String(arg).trim()) || !String(arg).trim() ? (arg ? 0 : this.i) : findProject(this.list, arg);
      if (n < 0 || !this.list[n]) return say(`“${arg}” adlı bir proje bulamadım, efendim.`, false);
      await this.select(n, { by: "user" }); return say(`${name()} ekranda. ${this.summary()}`);
    }
    if (a !== "list" && !(a === "paint" && arg?.akis)) this.odaKapat();
    if (!["next", "prev", "show", "open", "list", "fire", "body", "circuit"].includes(a)) this.onCmd?.(a, arg);   // 2. monitördeki sahne de aynısını yapar
    if (a === "explode") { man({ ex: 1 }); return say("Parçalarına ayırıyorum."); }
    if (a === "body" || a === "circuit") { const has = await this.face(a); return has ? say(a === "body" ? `${name()} gövdesi ekranda. ${this.summary()}` : `${name()} devresi ekranda. ${this.summary()}`) : say(a === "body" ? "Bu projenin 3D gövdesi yok, efendim." : "Bu projenin devresi yok, efendim.", false); }
    if (a === "fire") return this.fire();
    if (a === "assemble") { man({ ex: 0 }); this.hot = null; this.user.focus = 0; return say("Birleştiriyorum."); }
    if (a === "render") { man({ real: 1 }); return say("Render alınıyor."); }
    if (a === "lines") { man({ real: 0 }); return say("Teknik çizime döndüm."); }
    if (a === "spin") { this.user.spin = true; man({}); return say("Döndürüyorum."); }
    if (a === "stop") { this.user.spin = false; man({ still: true }); return say("Durdurdum."); }
    if (a === "zoom_in" || a === "zoom_out") { this.user.zoom = clamp(this.user.zoom * (a === "zoom_in" ? 1.45 : 1 / 1.45), 0.5, 5); man({}); return say(a === "zoom_in" ? "Yaklaştırıyorum." : "Uzaklaştırıyorum."); }
    if (a === "view") { const v = { top: [0, 1.5], front: [0, 0.02], side: [Math.PI / 2, 0.02], iso: [0.6, 0.5] }[arg] || [0.6, 0.5]; man({ view: v }); this.user.yaw = this.user.pitch = 0; this.user.spin = false; return say({ top: "Üstten görünüş.", front: "Önden görünüş.", side: "Yandan görünüş." }[arg] || "Perspektif görünüş."); }
    if (a === "part") {
      const it = this.findPart(arg); if (!it) return say(`Bu projede “${arg}” parçasını bulamadım, efendim.`, false);
      this.hot = it.hot; this.user.focus = 1; man({ ex: 0 }); return say(`${it.name}. ${it.info}`.trim());
    }
    if (a === "paint") {   // yalnız ekrandaki önizleme boyanır; projenin dosyası değişmez
      const o = arg && typeof arg === "object" ? arg : { color: arg }, q = parsePaint(o.color), it = o.part ? this.findPart(o.part) : null;
      if (!this.sc) return say("Bu projede boyanacak bir çizim yok, efendim.", false);
      if (o.part && !it) return say(`Bu projede “${o.part}” parçasını bulamadım, efendim.`, false);
      if (!q) return say(o.color ? `“${String(o.color).slice(0, 30)}” rengini bilmiyorum, efendim.` : "Hangi renge boyayayım, efendim?", false);
      const old = this.coat?.to || null, now = mixCoat(this.sc.parts, old, q, it?.hot || null); if (!now && !old) { man({ real: 1 }); return say("Zaten kendi renginde, efendim."); }
      this.coat = { from: old, to: now, at: this.time }; if (this.at) { this.at.coat = now; this.at.kat = katEkle(this.at.kat, String(o.color), it?.name || ""); } this.hot = null; this.user.focus = 0; man({ real: o.lines ? 0 : 1, ex: o.lines ? 0 : this.manual?.ex }); this.sound("build");   // lines: kaplama işlenir ama çizim teknik kalır, render ayrıca alınır
      const n = paintNames(q); return say(q.real ? (it ? `${it.name} kendi renginde.` : "Kendi renklerine döndü.") : it ? `${it.name} ${n.toLocaleLowerCase("tr")} renginde. Yalnız ekrandaki önizleme değişti.` : q.add ? `${n} ekledim. Yalnız ekrandaki önizleme değişti.` : `${n} renginde gösteriyorum. Yalnız ekrandaki önizleme değişti.`);
    }
    if (a === "reset") { this.manual = null; this.hold = 0; this.hot = null; this.user = { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 }; this.go("line"); return say("Görünümü sıfırladım."); }
    if (a === "list") { if (!this.list.length) await this.refresh(); return say(this.list.length ? `${this.list.length} proje var: ${this.list.slice(0, 6).map((p) => p.name).join(", ")}.` : "Henüz kayıtlı proje yok, efendim.", !!this.list.length); }
    return say("Bu komutu tanımadım, efendim.", false);
  }
  // ------------------------------------------------- film odaları (proje akışı: js/akis.js; çizimleri os-oda.js)
  /** Gövdesi olan yüz: projenin 3D gövdesi ya da 3D tasarımın kendisi; yoksa null */
  bedenC() { const f = (c) => !!c && (c.prj.face === "body" || (c.prj.kind === "model" && !!c.prj.spec)); return f(this.at) ? this.at : f(this.at?.alt) ? this.at.alt : null; }
  /** Gövdenin gerçek parçaları: [{ ad, cm3, alan, malzeme, baski }] (sahnesi kuruluysa) */
  parcalar() { const c = this.bedenC(), sc = c?.sc; if (!sc || sc.flat) return []; const v = sc.cm3s(), a = sc.alanlar(), P = new Map((c.prj.spec?.parts || []).map((p) => [p.id, p])); return sc.parts.map((q) => ({ ad: q.label || q.name, cm3: v[q.index] || 0, alan: a[q.index] || 0, malzeme: q.lit ? "led" : q.material || "plastic", baski: P.get(q.id)?.print || "" })); }
  /** { cm3, gram, mpa } — Dal penceresi (yapılandır) için */
  govde() { const L = this.parcalar(); return L.length ? tart(L, this.bedenC()?.kat) : null; }
  /** Film odası: çizim o sahneye geçer, sure saniye sonra ({}) ya da başka bir iş araya girince ({ kesildi: true }) biter; sonucu bir süre ekranda kalır. */
  odaAc(ad, o = {}) {
    this.odaKapat(); const sure = o.sure ?? { not: 2.4, render: 8.2, yerlestir: 5.2, boya: 5.4, galeri: 6.4, uret: 600 }[ad] ?? 6, q = { ad, o, sure, t0: this.time, t: 0, f: 0, bitti: false }; this.fx = null; this.hot = null; Object.assign(this.user, { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 }); this.v.build = this.v.wire = 1;
    this.manual = { ex: 0, real: ad === "not" ? 0 : 1 }; this.hold = (ad === "not" ? 26 : Math.min(60, sure) + 55); this.oda = q; this.onChange(this, "oda"); this.onCmd?.("oda", { ad, sure });
    return new Promise((ok) => { const son = setTimeout(() => q.bitir({}), sure * 1000 + 2500); q.bitir = (x = {}) => { if (q.bitti) return; q.bitti = true; clearTimeout(son); ok(x); }; });
  }
  odaKapat() { const q = this.oda; if (!q) return; this.oda = null; q.bitir({ kesildi: true }); this.onChange(this, "oda"); }
  /** Proje akışı sürerken sıradaki projeye kendiliğinden geçilmez */
  tut(ms = 12 * 60e3) { this.sabit = performance.now() + ms; }
  /**
   * Render: gövde, kaplamasıyla, ekran dışında büyük bir resme geçiş geçiş çizilir; her geçiş bir pikselden az kayıktır, üst üste bindikçe kenarlar
   * pürüzsüzleşir. → { n, i, cv, adim(): bir geçiş daha (bittiyse false), son(): PNG/JPEG (Blob) } | null. İlerleme gerçektir: i / n.
   */
  resimAc({ w = 2400, h = 1800, n = 16, ad = "", alt = "", tur = "image/png" } = {}) {
    const c = this.bedenC() || this.at, sc = c?.sc, E = engineNow(); if (!sc || sc.flat || !E || (sc.T && E.T !== sc.T)) return null;
    const yap = () => { const x = document.createElement("canvas"); x.width = w; x.height = h; return [x, x.getContext("2d")]; }, [cv, g] = yap(), [ust, t] = yap(), k = h / 1800, was = [E.canvas.width, E.canvas.height];
    const cam = { yaw: 0.66, pitch: 0.24, fov: 20, t: sc.center(0) }; Object.assign(cam, fitCam(sc, cam, w, h, [w * 0.12, h * 0.07, w * 0.76, h * 0.74])); const yer = Math.min(h * 0.88, cam.oy + h / 2 + (cam.rect ? (cam.rect[3] - cam.rect[1]) / 2 : h * 0.37) + 4);
    const zemin = (() => {   // stüdyo: koyu petrol duvar, ışıklı zemin halkası, gövdenin gölgesi
      const [z, q] = yap(); let s = q.createLinearGradient(0, 0, w * 0.16, h); for (const [a, r] of [[0, "#07131d"], [0.5, "#17485f"], [0.8, "#0d2a3b"], [1, "#050d15"]]) s.addColorStop(a, r); q.fillStyle = s; q.fillRect(0, 0, w, h);
      q.save(); q.translate(w / 2, yer); q.scale(1, 0.2); s = q.createRadialGradient(0, 0, 0, 0, 0, w * 0.4); for (const [a, r] of [[0, "rgba(200,244,255,.6)"], [0.45, "rgba(90,190,226,.34)"], [1, "rgba(90,190,226,0)"]]) s.addColorStop(a, r); q.fillStyle = s; q.beginPath(); q.arc(0, 0, w * 0.4, 0, TAU); q.fill(); q.lineWidth = 7 * k; for (const [r, a] of [[0.27, 0.75], [0.33, 0.34], [0.385, 0.2]]) { q.strokeStyle = `rgba(214,246,255,${a})`; q.beginPath(); q.arc(0, 0, w * r, 0, TAU); q.stroke(); }
      s = q.createRadialGradient(0, 0, 0, 0, 0, w * 0.2); s.addColorStop(0, "rgba(2,8,13,.8)"); s.addColorStop(1, "rgba(2,8,13,0)"); q.fillStyle = s; q.beginPath(); q.arc(0, 0, w * 0.2, 0, TAU); q.fill(); q.restore(); return z;
    })();
    const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r - 0.5; }, kapla = c.coat ? { from: null, to: c.coat, sweep: 1 } : null;
    const q = { n, i: 0, cv, adim: () => {
      if (q.i >= n) return false; t.globalCompositeOperation = "source-over"; t.drawImage(zemin, 0, 0); this.paint(t, w, h, { ...cam, ox: cam.ox + halton(q.i + 1, 2), oy: cam.oy + halton(q.i + 1, 3) }, { sc, mode: "real", time: 0, spin: 0, glow: 0, paint: kapla }); q.i++; g.globalAlpha = 1 / q.i; g.drawImage(ust, 0, 0); g.globalAlpha = 1; return q.i < n;
    }, birak: () => E.boyut(...was), son: () => {
      q.birak(); if (ad) { g.fillStyle = "rgba(240,248,252,.95)"; g.fillRect(w * 0.055, h * 0.905, 8 * k, 88 * k); g.font = `600 ${Math.round(72 * k)}px ${COND}`; g.fillText(up(ad), w * 0.055 + 30 * k, h * 0.905 + 50 * k, w * 0.7); g.font = `500 ${Math.round(33 * k)}px ${COND}`; g.fillStyle = "rgba(206,230,240,.88)"; g.fillText(alt, w * 0.055 + 30 * k, h * 0.905 + 88 * k, w * 0.84); }
      return new Promise((ok) => cv.toBlob(ok, tur, 0.9));
    } }; return q;
  }
  /** Kaydedilmiş kaplama basamakları ekrana döner ("v1'e dön") */
  kaplaKat(kat) { const c = this.bedenC() || this.at; if (!c?.sc || c.sc.flat) return false; const old = c.coat || null, now = katla(c.sc.parts, kat, (ad) => this.findPart(ad, c.sc)?.hot || null); c.kat = (kat || []).slice(); c.coat = now; this.odaKapat(); if (this.at === c) { this.coat = old || now ? { from: old, to: now, at: this.time } : null; this.hot = null; this.user.focus = 0; this.manual = { ex: 0, real: 1 }; this.hold = 40; this.onChange(this, "view"); } return true; }
  /** "Ateşle": projenin kendi efekti ekranda oynar (şarj, atış, soğuma). */
  async fire() {
    await this.adopting?.catch?.(() => {}); const e = this.prj?.effect; if (!e) return { ok: false, none: true, text: "Bu projenin ateşleme efekti yok, efendim." };
    if (this.prj.face !== "body" && this.at?.alt) await this.face("body");
    if (!this.sc || this.sc.flat) return { ok: false, text: "Bu ekranda 3D çizilemediği için gösteremiyorum, efendim." };
    this.manual = { ex: 0, real: 1, view: [1.02, 0.3] }; this.hot = null; Object.assign(this.user, { focus: 0, zoom: 0.62, yaw: 0, pitch: 0, spin: false });
    this.v.build = this.v.wire = 1; this.fx = new FireFx(e, this.sc, (this.time || 0) + 0.7); this.hold = this.fx.total + 5; this.sound("fire", this.fx); this.onCmd?.("fire"); this.onChange(this, "fire");
    return { ok: true, text: "Şarj oluyor… Ateş!" };
  }
  /** Ekrandaki projenin tek cümlelik gerçek özeti. */
  summary() {
    const p = this.prj; if (!p) return "";
    if (p.circuit) return `${p.circuit.layout.boardName} üzerinde ${p.circuit.comps.length} parça, ${p.circuit.layout.wires.length} bağlantı.`;
    if (p.spec) return `${p.spec.parts.length} parçalı 3D model.`;
    return `${p.code.length} kod dosyası.`;
  }
  pinsOf(id) { const L = this.prj?.circuit?.layout; if (!L) return []; const o = []; for (const w of L.wires) { const [ap, an] = w.from.split(":"), [bp, bn] = w.to.split(":"), h = ap === id ? [an, bp, bn] : bp === id ? [bn, ap, an] : null; if (h) o.push(h); } return o; }
  /** Etikette gösterilecek gerçek bağlantılar: kart bacağı ya da bağlandığı parçanın adı (besleme/toprak hariç). */
  linksOf(id) {
    const L = this.prj?.circuit?.layout, board = L?.items[0].id, nm = (q) => L.items.find((x) => x.id === q)?.name || q;
    return [...new Set(this.pinsOf(id).filter((p) => !POWER.test(p[0]) && !POWER.test(p[2])).map((p) => (p[1] === board ? p[2] : nm(p[1]))))].slice(0, 4).join(" · ");
  }
  findPart(q, sc = this.sc) {
    const f = fold(q).split(" ").filter((w) => w.length > 1); if (!f.length) return null;
    const score = (s) => { const w = fold(s).split(" "); return f.reduce((n, x) => n + (w.some((y) => y === x || (x.length > 2 && (y.startsWith(x.slice(0, Math.max(3, x.length - 2))) || (y.length > 2 && x.startsWith(y))))) ? 1 : 0), 0) / f.length; };
    const best = (l, g) => l.reduce((m, x) => { const s = score(g(x)); return s > m.s ? { s, x } : m; }, { s: 0.45, x: null }).x;
    if (!sc) { const c = best(this.prj?.code || [], (x) => x.name); return c ? { name: c.name, info: `${c.text.split("\n").length} satır ${c.lang}.`, hot: { file: c.name } } : null; }
    if (sc.groups.length > 1) {
      const g = best(sc.groups, (x) => `${x.name} ${x.id} ${x.value}`);
      if (g) { const pins = g.board ? "" : this.linksOf(g.id); return { name: g.name, info: pins ? "Bağlı olduğu yer: " + pins.split(" · ").join(", ") + "." : "", hot: { group: g.group } }; }
    }
    const p = best(sc.parts, (x) => `${x.label} ${x.name} ${x.id}`);
    return p ? { name: p.label || p.name, info: p.note || (p.size ? `Ölçüsü ${p.size.map((v) => Math.round((v / sc.unit) * 10) / 10).join(" × ")} mm.` : ""), hot: sc.groups.length > 1 ? { group: p.group, part: p.index } : { part: p.index } } : null;
  }

  // ------------------------------------------------------------- zaman akışı
  /** Birden çok pencere aynı tezgâhı çizer: aynı karedeki ikinci çağrı yok sayılır. */
  tick(time) {
    if (time <= this.time && this.time - time < 5) return; const dt = this.time ? clamp(time - this.time, 0, 0.1) : 0; this.pump();
    this.time = time; this.t += dt; const v = this.v, u = this.user, calm = still();
    if (this.hold > 0 && (this.hold -= dt) <= 0) { this.manual = null; this.hot = null; u.spin = false; u.focus = 0; u.zoom = 1; u.yaw = u.pitch = 0; this.go("line"); }
    if (this.oda) { const q = this.oda; q.t = time - q.t0; q.f = clamp(q.t / q.sure, 0, 1); if (!q.bitti && (q.f >= 1 || calm)) q.bitir({}); if (!this.manual) this.odaKapat(); }
    const w = this.work, busyBuild = w && this.prj?.draft;
    if (!this.manual && !calm) {
      if (this.phase === "build" ? this.t > PHASES.build[1] : !w && this.t > PHASES[this.phase][1]) {
        if (this.phase === "rest" && this.at?.alt && !this.laps && !this.hold && !busyBuild && !(this.sabit > performance.now())) { this.laps = 1; this.go("line"); this.face("", { by: "", fresh: true }); }   // aynı projenin öbür yüzü
        else if (this.phase === "rest" && ++this.laps >= 1 && this.auto && this.list.length > 1 && !this.hold && !(this.sabit > performance.now())) { this.laps = 0; this.select((this.i + 1) % this.list.length); }
        else if (!busyBuild) this.go(this.sc ? NEXT[this.phase] : this.phase === "build" ? "line" : this.phase === "line" ? "rest" : "line");
      }
    }
    const M = this.manual || {}, ph = this.phase, near = (k, to, r) => { v[k] += (to - v[k]) * (1 - Math.exp(-dt * r)); if (Math.abs(to - v[k]) < 0.0008) v[k] = to; };
    if (calm) { v.build = v.wire = 1; } else {
      const gt = w?.f != null && busyBuild ? Math.max(0.12, w.f) : 1;
      v.build = Math.min(gt, v.build + dt / 2.7); if (v.build > 0.45) v.wire = Math.min(gt, v.wire + dt / 2.6);
    }
    const doneGlow = this.done && time < this.done;
    near("ex", M.ex ?? (ph === "burst" && this.t < PHASES.burst[1] - 1.8 && !w ? 1 : 0), 2.1);
    const rt = M.real ?? (doneGlow || (ph === "real" && this.t < PHASES.real[1] - 1.6 && !w) ? 1 : 0);
    v.real = rt > v.real ? Math.min(rt, v.real + dt / 1.9) : Math.max(rt, v.real - dt / 1.3);
    if (u.spin) u.yaw += dt * 0.7;
    const [by, bp] = M.view || [0.6, this.tilt ?? 0.44], sway = calm || M.still || M.view || this.drag ? 0 : 1;
    near("yaw", by + Math.sin(time * 0.17) * 0.42 * sway + u.yaw, u.spin || this.drag ? 14 : 3); near("pitch", clamp(bp + Math.sin(time * 0.11) * 0.06 * sway + u.pitch, -1.5, 1.5), 4); near("zoom", u.zoom * (u.focus ? 1.9 : 1), 3);
    // patlatılmışken parçalar sırayla vurgulanır
    if (!M.ex && !this.manual && this.sc && ph === "burst" && !w) { const n = this.sc.groups.length > 1 ? this.sc.groups.length : Math.min(12, this.sc.parts.length), k = Math.floor((this.t - 1.6) / 1.5); this.hot = k >= 0 && k < n ? (this.sc.groups.length > 1 ? { group: k } : { part: k }) : null; }
    else if (!this.manual && ph !== "burst") this.hot = null;
  }
  /** Bekleyen küçük resimler: karede en çok bir iş. */
  pump() { for (let t = performance.now(), n = 0; this.jobs.length && n < 4 && performance.now() - t < 5; n++) { try { this.jobs.shift()(); } catch (e) { console.warn("küçük resim:", e); } } }

  // ============================================================ ÇİZİMLER
  cam(W, H, box, ex, box2 = null, k2 = 0) {
    const sc = this.sc, v = this.v, wide = this.user.spin || Math.abs(this.user.yaw) > 0.4 || !!this.manual?.view;
    const fit = (b) => {
      const tilt = this.manual?.view ? 0.6 : Math.round((this.tilt ?? 0.44) * 20) / 20, k = `${this.key}|${W}x${H}|${b.map(Math.round)}|${wide}|${tilt}`; let f = this.fits.get(k); if (f) return f;
      const ys = wide ? [0, 0.8, 1.57, 2.36] : [0.18, 0.6, 1.02], base = { yaw: 0.6, pitch: tilt, fov: 22 }; f = [0, 1].map((e) => fitCam(sc, base, W, H, b, e, ys)); if (this.fits.size > 12) this.fits.clear(); this.fits.set(k, f); return f;
    };
    const A = fit(box), B = box2 && k2 > 0 ? fit(box2) : null, f = [0, 1].map((e) => (B ? { dist: lerp(A[e].dist, B[e].dist, k2), ox: lerp(A[e].ox, B[e].ox, k2), oy: lerp(A[e].oy, B[e].oy, k2) } : A[e])), bx = B ? box.map((q, i) => lerp(q, box2[i], k2)) : box;
    const c = sc.center(ex), foc = this.user.focus && this.hot ? this.focusPoint(ex) : null, kf = (this.kf = lerp(this.kf || 0, foc ? 0.85 : 0, 0.08));
    if (foc) this.lastFoc = foc;
    const t = this.lastFoc && kf > 0.01 ? c.map((x, i) => lerp(x, this.lastFoc[i], kf)) : c;
    return { yaw: v.yaw, pitch: v.pitch, fov: 22, dist: lerp(f[0].dist, f[1].dist, ex) / v.zoom, t, ox: lerp(lerp(f[0].ox, f[1].ox, ex), bx[0] + bx[2] / 2 - W / 2, kf), oy: lerp(lerp(f[0].oy, f[1].oy, ex), bx[1] + bx[3] / 2 - H / 2, kf) };
  }
  focusPoint(ex) {
    const h = this.hot, sc = this.sc, p = h.part != null ? sc.parts.find((q) => q.index === h.part) : null; if (p?.anchor) return p.anchor.map((v, i) => v + p.exp[i] * ex);
    const g = sc.groups.find((q) => q.group === h.group); return g ? [0, 1, 2].map((i) => (g.min[i] + g.max[i]) / 2 + g.exp[i] * ex) : null;
  }
  /** o.real: [x,y,w,h] → o bölge gerçek malzemeyle (tek WebGL karesinde, tek kopya). */
  paint(g, W, H, cam, o) {
    const e = engineNow(), sc = o.sc || this.sc;
    if (sc.flat || !e || (sc.T && e.T !== sc.T)) {
      if (!sc.flat) return; wire2d(g, sc, W, H, cam, o); const R = o.real; if (R && R[2] > 0 && R[3] > 0) { g.save(); g.beginPath(); g.rect(...R); g.clip(); g.clearRect(...R); wire2d(g, sc, W, H, cam, { ...o, mode: "real" }); g.restore(); } return;
    }
    e.draw(sc, W, H, cam, o); e.blit(g, W, H); if (o.glow !== 0 && perfLevel() !== "low") e.glow(g, W, H, o.glow ?? 0.42);
  }
  /** Etiketlenecek parçalar (sahne başına bir kez): gerçek ad + kod satırı (pinler ya da ölçü). */
  tagList() {
    if (this.tagKey === this.key && this.tags) return this.tags; const sc = this.sc, many = sc.groups.length > 1; this.tagKey = this.key;
    let l = many ? sc.groups.map((q, i) => ({ hot: { group: q.group }, name: q.name + (q.value ? ` ${q.value}` : ""), code: q.board ? "KART" : this.linksOf(q.id) || `P-${String(i + 1).padStart(2, "0")}`, p: [0, 1, 2].map((k) => (k === 1 ? q.max[1] * 0.8 + q.min[1] * 0.2 : (q.min[k] + q.max[k]) / 2)), exp: q.exp, s: Math.hypot(...q.max.map((v, k) => v - q.min[k])), lab: true }))
      : sc.parts.filter((q) => q.anchor).map((q) => ({ hot: { part: q.index }, name: q.label || q.name, code: `P-${String(q.index + 1).padStart(2, "0")}` + (q.size ? "  " + q.size.map((s) => Math.round(s / sc.unit)).join("×") : ""), p: q.anchor, exp: q.exp, s: q.size ? Math.hypot(...q.size) : 1, lab: !!q.label })).sort((a, b) => b.lab - a.lab);
    l = l.slice(0, 48); const m = Math.max(1, ...l.map((q) => q.s)), r = (i, k) => { const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5453; return v - Math.floor(v); };
    l.forEach((q, i) => { q.i = i; q.r = 2.1 + 3.1 * Math.sqrt(q.s / m) * (0.55 + 0.45 * r(i, 1)); q.from = [r(i, 2), r(i, 3)]; q.sd = 0; q.y = null; }); return (this.tags = l);
  }

  /**
   * Büyük proje çizimi (film 1:06): siyaha yakın zeminde boydan boya çift turkuaz çizgi, dış hatta beyaz noktalar ve iki satırlık
   * etiketler, solda soluk satırlar, sağda kalın cetvel, altta gümüş levhada proje adı. Render alınınca filmdeki gibi küçük
   * görünümler belirir (geniş ekranda solda, telefonda altta). o: { compact, l, r, rb }: l/r öndeki pencerelerin kapattığı kenar
   * payı, rb alttaki satırların sağ payı. compact: dar alan (telefon): cetvel solda, tek etiket incelenen parçanındır.
   */
  main(g, W, H, dpr, { compact = false, phone = false, l = 0, r = 0, rb = r, rt = r } = {}) {
    g.clearRect(0, 0, W, H); const p = this.prj; if (!p || W < 60 || H < 60) return;
    const X1 = W - r, XB = W - rb, cw = X1 - l, v = this.v, T = this.time, big = !compact && H > 430 * dpr, room = big && cw > 430 * dpr, wide = big && cw > 820 * dpr, tiny = compact && H < 132 * dpr, hd = (compact ? 15 : 17) * dpr, foot = (tiny || phone ? 0 : compact ? 13 : big ? 25 : 15) * dpr, ph = (compact ? 21 : big ? 34 : 24) * dpr, ps = (compact ? 9 : 12) * dpr;
    // zemin: ortası bir tık mavi, kenarlarında ince açık çizgiler
    const q = g.createLinearGradient(l, 0, X1, 0); q.addColorStop(0, "rgba(6,10,14,.5)"); q.addColorStop(0.5, "rgba(9,18,25,.66)"); q.addColorStop(1, "rgba(6,10,14,.5)"); g.fillStyle = q; g.fillRect(0, 0, W, H - foot);
    this.title(g, W, hd, dpr, l, rt, tiny);
    const py = tiny ? H - 4 * dpr : H - foot - ps - ph - 8 * dpr, top = hd + 4 * dpr, under = () => { if (tiny) return; this.name(g, l, XB - (room ? 60 * dpr : 0), py, ph, ps, dpr, compact); if (foot) this.foot(g, l, XB - l, H, foot, dpr); };
    if (!this.sc) { this.files(g, l, top + 6 * dpr, cw, py - top - 14 * dpr, dpr, W, H); under(); return; }
    const slim = compact && !tiny && H > 210 * dpr, rul = slim && cw > 190 * dpr, one = slim ? 27 * dpr : 0, rx = X1 - (compact ? 0 : room ? 34 : 0) * dpr, edge = (compact ? 8 : 20) * dpr, rz = (wide || slim) && !still() ? ease(clamp((v.real - 0.1) / 0.8, 0, 1)) : wide || slim ? Math.round(v.real) : 0;
    const colW = wide ? Math.min(120 * dpr, cw * 0.1) : rul ? 26 * dpr : 0, box = [l + edge + colW, top + 8 * dpr, rx - l - edge * 2 - colW - (room ? 38 * dpr : 0), py - top - 14 * dpr - one], plan = wide || slim ? this.shotPlan(l, slim ? W - l : cw, slim ? W : rx, top, py, dpr, slim) : null;
    const flat = this.sc.size[1] / Math.max(this.sc.size[0], this.sc.size[2], 1), tall = box[3] / Math.max(1, box[2]); this.tilt = flat < 0.55 ? clamp(0.44 + (tall - 0.8) * 0.55, 0.44, 0.82) : 0.44;
    if (this.fx && this.time > this.fx.t0 + this.fx.total) this.fx = null;
    const ex = ease(clamp(v.ex, 0, 1)), fx = this.fx, cam = (this.camera = this.cam(W, H, box, ex, fx ? null : plan?.model, fx ? 0 : rz)), tags = this.tagList(), focus = !!this.user.focus;
    if (fx && !still()) { const k = fx.kick(T); cam.oy += k * 7 * dpr; cam.ox += k * 3 * dpr * Math.sin(T * 53); }
    if (room) this.rows(g, l + 10 * dpr, top + 16 * dpr, wide ? 104 * dpr : 74 * dpr, py - 14 * dpr, dpr, tags, 1 - rz * 0.85);
    // çizgi + render tek karede: çizim aşamasında gezen tarama bandı, render aşamasında soldan sağa silme
    const scan = !still() && perfLevel() !== "low" && (this.phase === "line" || this.phase === "rest" || (this.phase === "build" && v.build >= 1)) && v.real === 0 && !this.manual && !this.work; let R = null;
    if (v.real > 0) R = [0, 0, W * ease(v.real), H]; else if (scan) { const u = (this.t * 0.1) % 1, hh = (py - top) * 0.2, y = top - hh + (py - top + hh) * u, y1 = Math.max(top, y), y2 = Math.min(py, y + hh); if (y2 - y1 > 2) R = [0, y1, W, y2 - y1]; }
    const boxes = rects(this.sc, cam, W, H, ex), clip = v.build >= 1 ? cover(boxes, W, H, 12 * dpr) : [0, 0, W, H];
    this.paint(g, W, H, cam, { ex, build: v.build, wire: v.wire, time: T, hot: this.hot, px: (compact ? 1.05 : 1.35) * dpr, dpr, mode: "line", twin: ex < 0.5 || compact === false, clip, real: R, paint: this.skin(T) });
    if (R && v.real < 1) {
      g.fillStyle = "rgba(236,246,249,.75)"; g.font = `600 ${Math.round(9 * dpr)}px ${COND}`;
      if (v.real > 0) { g.fillRect(R[2], top, 1.4 * dpr, py - top); const t = `RENDER %${Math.round(v.real * 100)}`, right = R[2] > l + cw * 0.7; g.textAlign = right ? "right" : "left"; g.fillText(t, clamp(R[2] + (right ? -6 : 6) * dpr, l, X1), py - 6 * dpr); g.textAlign = "left"; }
      else { g.globalAlpha = 0.55; for (const y of [R[1], R[1] + R[3]]) if (y > top + 1 && y < py - 1) g.fillRect(clip[0], y, clip[2], dpr); g.globalAlpha = 1; }
    }
    if (this.pins?.size) this.livewires(g, W, H, dpr, cam, ex);
    if (rul && rz < 0.98) this.gauge(g, l + 3 * dpr, top + 5 * dpr, py - 7 * dpr, W, H, dpr, cam, ex, 0, { flip: true, k: 0.72, a: 1 - rz });
    if (fx) { g.save(); g.beginPath(); g.rect(l, top, cw, py - top); g.clip(); fx.draw(g, cam, W, H, dpr, T); g.restore(); this.hits.set(g.canvas, []); under(); return; }
    if (rz < 0.6) this.labels(g, W, H, dpr, cam, ex, { x0: l + (compact ? (rul ? 42 : 8) : wide ? 132 : room ? 106 : 14) * dpr, x1: rx - (room ? 52 : 6) * dpr, y0: top + 14 * dpr, y1: compact ? py - 15 * dpr : py - 20 * dpr, compact, a: (1 - rz / 0.6) * (focus ? 0.9 : 1), boxes, bare: tiny }); else this.hits.set(g.canvas, []);
    if (rz > 0.02) this.shots(g, plan, top, dpr, rz);
    if (room) this.gauge(g, rx, top + 2 * dpr, H - foot - 8 * dpr, W, H, dpr, cam, ex, X1);
    under();
  }
  // ------------------------------------------- filmin ana karesindeki iki uzun pencere
  /** Ayar şeridine yazılan gerçek bilgiler: [üst şerit, alt şerit] (null: boş satır). */
  facts2() {
    const p = this.prj, v = this.v, w = this.work, sc = this.sc, c = p.code?.[0], when = (m) => { const d = m ? new Date(m < 1e12 ? m * 1000 : m) : null, t = (n) => String(n).padStart(2, "0"); return d ? `${t(d.getDate())}.${t(d.getMonth() + 1)}.${d.getFullYear()} ${t(d.getHours())}.${t(d.getMinutes())}` : "-"; }, q = this.list[this.i];
    const look = v.real > 0.5 ? "Render" : v.ex > 0.5 ? "Patlatılmış" : p.circuit ? "Devre Çizimi" : sc ? "Çizgi Dizisi" : "Kod", out = c ? c.name.split("/").pop() : p.spec ? "3D Model" : "-", many = sc?.groups.length > 1, n = many ? sc.groups.length : p.spec?.parts?.length || p.circuit?.comps.length || p.code?.length || 0;
    const board = p.circuit?.layout.boardName || p.facts?.find(([k]) => /KART/i.test(k))?.[1] || "";
    return [[["Biçim", look], ["Çıktı", out], null, [sc ? "Parça" : "Dosya", n], board ? ["Kart", board] : ["Tür", p.kindName || "-"]], [["Ölçü", sc ? this.dims() : `${(p.code || []).reduce((a, x) => a + x.text.split("\n").length, 0)} satır`], this.coat?.to ? ["Boya", this.coat.to.name] : ["Klasör", q?.path || (p.sample ? "Örnek" : "-")], null, ["Değişiklik", when(+q?.mtime || 0)], ["Durum", w ? `${this.label.toLocaleLowerCase("tr")}${w.f != null ? ` %${Math.round(w.f * 100)}` : ""}` : p.sample ? "Örnek" : "Hazır"]]];
  }
  /** Sütunda sıradaki parça: söylenen ya da vurgulanan parça, yoksa sırayla (saniyede ~0,4 parça). */
  colAt(L) { const h = this.hot, i = h ? L.findIndex((q) => (h.file ? q.hot.file === h.file : h.part != null ? q.hot.part === h.part : q.hot.group === h.group)) : -1; return i >= 0 ? i : Math.floor(this.time / 2.6) % Math.max(1, L.length); }
  /** PARÇA SÜTUNU (filmin ana karesi, soldaki uzun pencere): patlatılmış parçalar alt alta ince beyaz çizgiyle; altta parça sırasının zaman çizelgesi. */
  column(g, W, H, dpr) {
    g.clearRect(0, 0, W, H); const L = this.items(), n = L.length, p = this.prj; if (!n || W < 40) return; const cur = this.colAt(L), c = L[cur], id = (p.id || p.name) + "|" + this.key, y1 = Math.round(H * 0.05), h1 = Math.round(H * 0.172), z0 = y1 + h1 + 10 * dpr, z1 = H * 0.79, vis = clamp(Math.round((z1 - z0) / (118 * dpr)), 2, 5), cell = (z1 - z0) / vis, one = !this.hot;
    g.fillStyle = "rgba(120,170,186,.045)"; for (let x = 24 * dpr; x < W; x += 24 * dpr) g.fillRect(x, 0, dpr, H); g.fillStyle = "rgba(120,170,186,.07)"; g.fillRect(0, H * 0.61, W, dpr);
    const [k2, v2] = c.file ? ["Satır", c.file.text.split("\n").length] : this.sc?.groups.length > 1 ? ["Bağlantı", c.sub || "-"] : ["Ölçü", c.sub || "-"], mat = c.only?.part != null ? this.sc.parts.find((q) => q.index === c.only.part)?.material : null; settings(g, 0, y1, W, h1, [["Parça", `${cur + 1} / ${n}`], ["Ad", c.name], null, [k2, v2], ["Malzeme", MATERIAL_TR[mat] || (c.file ? c.file.lang : "Bileşen")]], dpr, { align: 0.36 });
    const to = clamp(cur - (vis - 1) / 2, 0, Math.max(0, n - vis)); this.colOff = this.colKey !== this.key ? to : lerp(this.colOff ?? to, to, 0.07); this.colKey = this.key; const hits = [], tw = Math.round(Math.min(W * 0.66, cell * 1.35)), th = Math.round(cell * 0.86), cx = W * 0.5;
    g.save(); g.beginPath(); g.rect(0, z0 - 4 * dpr, W, z1 - z0 + 8 * dpr); g.clip();
    L.forEach((q, i) => {
      const y = z0 + (i - this.colOff) * cell; if (y < z0 - cell || y > z1) return; const on = i === cur, my = y + cell / 2;
      if (q.file) this.fileCard(g, cx - tw / 2, y + 8 * dpr, tw, cell - 16 * dpr, dpr, { name: q.file.name.split("/").pop(), lines: q.file.text.split("\n"), hot: on });
      else { const im = this.thumb(`${id}|k${i}`, tw, th, (x) => { if (this.key + "" !== id.split("|").pop()) return false; const sub = subScene(this.sc, q.only); if (!sub) return; const cam = { yaw: 0.5, pitch: 0.3, fov: 16, t: sub.center(0) }; Object.assign(cam, fitCam(sub, cam, tw, th, [6 * dpr, 6 * dpr, tw - 12 * dpr, th - 12 * dpr])); this.paint(x, tw, th, cam, { sc: sub, mode: "line", ink: "white", px: dpr, dpr, clean: true, wire: 0 }); }); g.globalAlpha = on ? 1 : 0.62; if (im) g.drawImage(im, cx - tw / 2, my - th / 2); else { g.fillStyle = "rgba(120,160,172,.35)"; g.fillRect(cx - tw * 0.2, my, tw * 0.4, dpr); } g.globalAlpha = 1; }
      if (on) eyeMark(g, W - 13 * dpr, my, 5.6 * dpr, dpr); else { g.fillStyle = "rgba(226,238,242,.8)"; g.beginPath(); g.arc(W - 13 * dpr, my, 1.7 * dpr, 0, TAU); g.fill(); }
      g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = on ? "#fff" : "rgba(150,184,194,.75)"; g.fillText(`P-${String(i + 1).padStart(2, "0")}`, 8 * dpr, my + 3 * dpr); if (on && this.hot) { g.strokeStyle = "rgba(255,217,143,.6)"; g.lineWidth = dpr; g.strokeRect(cx - tw / 2 - 2 * dpr, my - th / 2, tw + 4 * dpr, th); }
      hits.push({ x: 0, y, w: W, h: cell, act: () => { this.hot = q.hot; this.user.focus = q.file ? 0 : 1; this.manual = { ex: 0 }; this.hold = 40; } });
    });
    g.restore();
    // zaman çizelgesi: gri şerit, oynatma başı ve parça numaraları (başı parça sırasını gösterir)
    const tx = W * 0.2, ww = W - tx - 6 * dpr, ty = H * 0.815, f = one ? ((this.time / 2.6) % n) / n : (cur + 0.5) / n, px = tx + ww * f, ye = H * 0.94; g.fillStyle = "rgba(61,83,85,.7)"; g.fillRect(tx, ty, ww, 11 * dpr); g.fillStyle = "rgba(210,226,230,.85)"; g.font = `600 ${Math.round(8 * dpr)}px ${COND}`; g.fillText("P", tx + 4 * dpr, ty + 8.4 * dpr); g.fillStyle = "rgba(175,205,211,.5)"; g.fillRect(tx, ty + 2 * dpr, Math.max(0, px - tx), 1.6 * dpr);
    g.fillStyle = "#eef5f7"; g.fillRect(px, ty + dpr, 1.4 * dpr, ye - ty - 10 * dpr); g.fillRect(px - 2 * dpr, ty + dpr, 5.4 * dpr, 4 * dpr); g.font = `500 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(160,190,198,.85)"; g.textAlign = "center"; const m = Math.min(4, n); for (let i = 0; i < m; i++) { const k = m > 1 ? Math.round((i * (n - 1)) / (m - 1)) : 0; g.fillText(String(k + 1).padStart(2, "0"), clamp(tx + (ww * (k + 0.5)) / n, tx + 6 * dpr, W - 10 * dpr), ye + 2 * dpr); } g.textAlign = "left";
    this.hits.set(g.canvas, hits);
  }
  /** Sağdaki kalın cetvel: gerçek mm; yeşil daire o an incelenen parçanın yüksekliği. Yanında görünüm kareleri ve aşama çubuğu. */
  gauge(g, x, y0, y1, W, H, dpr, cam, ex, X1, look = {}) {
    const sc = this.sc, k = (H / 2) / Math.tan((cam.fov * Math.PI) / 360) / cam.dist, low = sc.hull.reduce((m, [a, b]) => Math.min(m, lerp(a[1], b[1], ex)), Infinity), c = cam.t, zero = projector(cam, W, H)([c[0], low, c[2]])[1], q = this.cur, mm = q && ex < 0.05 ? (q.p[1] - low) / sc.unit : null;
    if (mm !== null) this.mm = this.mm == null ? mm : lerp(this.mm, mm, 0.12); ruler(g, x, y0, y1, dpr, { px: k * sc.unit, zero, mark: mm === null ? null : this.mm, unit: "mm", ...look });
    if (X1 - x < 22 * dpr) return; const m = this.v.real > 0.5 ? 2 : this.v.ex > 0.5 ? 1 : 0; for (let i = 0; i < 3; i++) { g.fillStyle = i === m ? "#f0f6f8" : "rgba(135,142,153,.55)"; g.fillRect(x + 11 * dpr, y0 + (4 + i * 15) * dpr, 9 * dpr, 9 * dpr); }
    const f = this.share(), Y = y0 + 58 * dpr, hh = y1 - Y - 30 * dpr, bx = x + 13 * dpr; g.fillStyle = "rgba(135,142,153,.35)"; g.fillRect(bx + 2 * dpr, Y, dpr, hh); g.fillStyle = "#e8f0f2"; g.fillRect(bx, Y, 5 * dpr, hh * 0.16); const h2 = hh * 0.2, y2 = Y + hh * 0.2 + (hh * 0.8 - h2) * f; g.fillRect(bx, y2, 5 * dpr, h2); g.fillStyle = "rgba(20,32,40,.9)"; g.fillRect(bx, y2 + h2 * 0.5, 5 * dpr, 1.4 * dpr);
  }
  /** O anki aşamanın geçen payı (0-1): iş sürüyorsa işin ilerlemesi. */
  share() { const w = this.work; return w ? w.f ?? (this.time * 0.13) % 1 : this.done && this.time < this.done ? 1 : this.manual ? clamp(this.hold / 90, 0, 1) : this.phase === "build" ? this.v.build * 0.6 + this.v.wire * 0.4 : clamp(this.t / PHASES[this.phase][1], 0, 1); }
  /** Solda soluk satırlar: parça sayacı; incelenen parçanın satırı parlar, altında gerçek konumları (mm). */
  rows(g, x, y0, w, y1, dpr, tags, a) {
    const n = tags.length, lh = 21 * dpr, sc = this.sc, m = sc.groups.length > 1 || w > 90 * dpr ? Math.min(5, n) : 0, mh = m ? (m * 15 + 18) * dpr : 0, k = Math.max(3, Math.floor((y1 - mh - y0) / lh)), ci = this.cur?.i ?? -1; g.save(); g.globalAlpha = a; g.font = `500 ${Math.round(10.5 * dpr)}px ${COND}`;
    g.fillStyle = "rgba(58,110,126,.5)"; g.fillRect(x + 6 * dpr, y0, dpr, k * lh); g.fillStyle = "rgba(120,190,204,.85)"; g.fillRect(x + 6 * dpr, y0, dpr, k * lh * this.v.build);
    for (let i = 0; i < k; i++) { const y = y0 + (i + 0.5) * lh, on = i % 5 === 2 || i === ci % k; g.fillStyle = `rgba(90,128,140,${i === ci % k ? 0.75 : 0.2})`; g.fillRect(x, y, w * (i % 5 === 2 ? 0.92 : 0.78), dpr); if (on && n) { const at = i === ci % k ? ci : Math.min(n - 1, Math.round((i / k) * n)); g.fillStyle = i === ci % k ? "rgba(236,246,249,.95)" : "rgba(130,156,166,.5)"; g.textAlign = "right"; g.fillText(`${at + 1}/${String(n).padStart(2, "0")}`, x + w, y - 3 * dpr); } }
    if (m) {   // konum tablosu: x, y, z (mm)
      const s = clamp(ci - 2, 0, Math.max(0, n - m)), Y = y1 - mh + 16 * dpr, cw = Math.max(27 * dpr, w / 3); g.font = `300 ${Math.round(12.5 * dpr)}px ${COND}`; g.textAlign = "right"; for (let i = 0; i < m; i++) { const q = tags[s + i]; if (!q) break; g.fillStyle = q.i === ci ? "#fff" : "rgba(176,198,206,.62)"; q.p.forEach((c, j) => g.fillText(String(Math.round((c - sc.min[j]) / sc.unit)), x + cw * (j + 1), Y + i * 15 * dpr)); }
      g.font = `500 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,176,186,.75)"; ["X", "Y", "Z mm"].forEach((t, j) => g.fillText(t, x + cw * (j + 1), Y - 13 * dpr));
    }
    g.restore();
  }
  /** Alt levha: proje adı + yanında gerçek bilgiler (iki satır). */
  name(g, l, X1, y, ph, ps, dpr, compact) {
    const p = this.prj, cw = X1 - l, [, , w] = plate(g, l + 10 * dpr, y, dpr, { text: up(p.name), head: this.i >= 0 && this.list.length ? `PROJE ${this.i + 1}/${this.list.length}` : p.sample ? "ÖRNEK" : "YENİ PROJE", tail: up(p.kindName), h: ph, strip: ps, fit: cw * (compact ? 0.56 : 0.5), min: cw * 0.22, chars: Math.ceil((this.phase === "build" ? this.t : 9) * 22) });
    const v = this.v, deg = Math.round((((v.yaw * 180) / Math.PI) % 360 + 360) % 360), eg = Math.round((v.pitch * 180) / Math.PI), F = this.sc ? [...p.facts.filter(([k]) => up(k) !== "ÖLÇÜ").slice(0, 2), ["ÖLÇÜ", this.dims()], ...(this.coat?.to ? [["ÖNİZLEME", this.coat.to.name]] : []), ["GÖRÜNÜM", v.real > 0.5 ? "RENDER" : v.ex > 0.5 ? "PATLATILMIŞ" : "ÇİZGİ"], ["AÇI", `${deg}° / ${eg}°`]] : p.facts.slice(0, 4);
    const x0 = l + 10 * dpr + w + 14 * dpr, R = X1 - 8 * dpr, rows = 2, fs = compact ? 9 * dpr : 11 * dpr, lh = (ph + ps) / rows; let x = x0, i = 0; g.textBaseline = "middle"; g.textAlign = "left";
    while (i < F.length) { let cwid = 0; for (let r = 0; r < rows && i + r < F.length; r++) { const [k, t] = F[i + r]; g.font = `500 ${Math.round(fs * 0.86)}px ${COND}`; const a = g.measureText(k).width + 5 * dpr; g.font = `600 ${Math.round(fs)}px ${COND}`; cwid = Math.max(cwid, a + g.measureText(String(t)).width); } if (x + cwid > R) break;
      for (let r = 0; r < rows && i + r < F.length; r++) { const [k, t] = F[i + r], yy = y + lh * (r + 0.5) + dpr; g.font = `500 ${Math.round(fs * 0.86)}px ${COND}`; g.fillStyle = "rgba(127,166,176,.95)"; g.fillText(k, x, yy); const a = g.measureText(k).width + 5 * dpr; g.font = `600 ${Math.round(fs)}px ${COND}`; g.fillStyle = "#e8f3f5"; g.fillText(String(t), x + a, yy); } x += cwid + 18 * dpr; i += rows; }
    g.textBaseline = "alphabetic";
  }
  /**
   * Render sahnesinin yerleşimi: PC'de küçük görünümler solda (alan dar ve yüksekse altta), telefonda modelin altında.
   * model: büyük render kutusu · x, w, h, gap, rows, mid, lv: küçük görünümler ve aralarındaki levha · list: malzeme listesi
   */
  shotPlan(l, cw, rx, top, py, dpr, phone) {
    const gap = (phone ? 6 : 8) * dpr;
    if (phone) {
      const two = py - top > 380 * dpr, x = l + 10 * dpr, bw = cw - 20 * dpr, w = Math.floor((bw - gap * 3) / 4), h = Math.round(Math.min(w * 0.66, (py - top) * (two ? 0.1 : 0.2))), lv = two ? 36 * dpr : 0, lh = two ? Math.min(98 * dpr, (py - top) * 0.2) : 0, y1 = py - (two ? 14 : 9) * dpr, all = two ? h * 2 + gap * 3 + lv : h, y0 = y1 - lh - (lh ? 12 * dpr : 0) - all, mid = two ? y0 + h + gap * 1.5 + lv / 2 : 0;
      return { l, cw, rx, x, w, h, gap, rows: two ? 2 : 1, y: y0, mid, lv, bw, list: lh ? [x, y1 - lh, rx - 10 * dpr, y1, 2] : null, model: [l + 14 * dpr, top + 24 * dpr, cw - 28 * dpr, y0 - top - 36 * dpr] };
    }
    const high = cw < (py - top) * 1.32, x = l + (high ? 24 : 14) * dpr, bw = high ? cw * 0.54 : cw * 0.45 - 20 * dpr, w = Math.floor((bw - gap * 3) / 4), h = Math.round(w * 0.74), lv = 46 * dpr, mid = high ? py - 18 * dpr - h - 10 * dpr - lv / 2 : (top + py) / 2 + 6 * dpr;
    return { l, cw, rx, x, w, h, gap, rows: 2, mid, lv, bw, list: high ? [x + bw + 26 * dpr, mid - lv / 2 - 10 * dpr - h, rx - 60 * dpr, py - 14 * dpr, 1] : null, model: high ? [l + 30 * dpr, top + 30 * dpr, rx - l - 74 * dpr, (py - top) * 0.6] : [l + cw * 0.47, top + 26 * dpr, rx - l - cw * 0.47 - 30 * dpr, py - top - 40 * dpr] };
  }
  /**
   * Render sahnesi (film 2:06): iki sıra küçük görünüm, aralarında beyaz levha; üstte açık petrol bant. Üst sıra projenin dört açısı,
   * alt sıra en büyük dört parçası; hepsi projenin kendisi. Yer varsa yanında ya da altında malzeme listesi.
   */
  shots(g, P, top, dpr, a) {
    const sc = this.sc, { l, cw, rx, x: bx, w, h, gap, mid, lv, bw } = P, n = P.rows * 4, id = `${this.prj.id || this.prj.name}|${this.key}`, sk = this.skinKey(), sd = 10 * dpr; if (w < 40 * dpr || h < 22 * dpr) return;
    const big = this.bigParts(4), shots = [0, 1, 2, 3].map((i) => ({ yaw: 0.35 + i * 1.57, pitch: i % 2 ? 0.2 : 0.5, sc })).concat(big.length === 4 ? big.map((o) => ({ yaw: 0.6, pitch: 0.42, only: o })) : [0, 1, 2, 3].map((i) => ({ yaw: 1.1 + i * 1.57, pitch: i % 2 ? 0.5 : 0.2, sc }))); let done = 0;
    g.save(); g.globalAlpha = a; const q = g.createLinearGradient(l, 0, l + cw, 0); q.addColorStop(0, "rgba(64,150,166,.92)"); q.addColorStop(1, "rgba(120,206,218,.95)"); g.fillStyle = q; g.fillRect(l, top - 4 * dpr, cw * a, 20 * dpr); g.fillStyle = "#06141b"; g.font = `600 ${Math.round(11 * dpr)}px ${COND}`; g.textBaseline = "middle"; g.fillText("RENDER", l + 14 * dpr, top + 6.5 * dpr); g.textAlign = "right"; g.fillText(this.skinName(), rx - 12 * dpr, top + 6.5 * dpr); g.textAlign = "left"; g.textBaseline = "alphabetic";
    for (let i = 0; i < n; i++) {
      const o = shots[i], x = bx + (i % 4) * (w + gap), y = P.y !== undefined ? P.y + (i < 4 ? 0 : h + gap * 3 + lv) : i < 4 ? mid - lv / 2 - sd - h : mid + lv / 2 + sd, c = this.thumb(`${id}|shot${i}|${sk}`, w, h, (z) => { if (!id.endsWith("|" + this.key)) return false; const t = o.sc || subScene(this.sc, o.only); if (!t) return; const cam = { yaw: o.yaw, pitch: o.pitch, fov: 20, t: t.center(0) }, m = 6 * dpr; Object.assign(cam, fitCam(t, cam, w, h, [m, m, w - m * 2, h - m * 2])); this.paint(z, w, h, cam, { sc: t, mode: "real", dpr, clean: true, spin: 0, wire: o.only ? 0 : 1, paint: this.skin(1e9) }); });
      g.fillStyle = "rgba(18,48,61,.82)"; g.fillRect(x, y, w, h); if (c) { g.drawImage(c, x, y); done++; (this.shotImg ||= [])[i] = c; } else if (this.shotImg?.[i]?.width === w) g.drawImage(this.shotImg[i], x, y); g.strokeStyle = "rgba(160,206,216,.55)"; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); g.fillStyle = c ? "#eef6f8" : "rgba(90,130,142,.8)"; g.fillRect(x, y + h + 2 * dpr, w * (c ? 1 : 0.2), 2.4 * dpr);
    }
    if (lv) plate(g, bx, mid - lv / 2 - (P.y !== undefined ? 1 : 6) * dpr, dpr, { text: done < n ? "RENDER ALINIYOR" : "RENDER TAMAM", head: up(this.prj.name), tail: big.length === 4 ? "4 AÇI · 4 PARÇA" : `${done}/${n} GÖRÜNÜM`, h: lv - (P.y !== undefined ? 11 : 13) * dpr, strip: (P.y !== undefined ? 10 : 12) * dpr, min: bw * 0.72, fit: bw });
    if (P.list) this.swatches(g, ...P.list, dpr); g.restore();
  }
  /** En büyük n parça ("yalnız bu parça" sahnesi için): devrede bileşenler, 3D modelde parçalar. */
  bigParts(n) {
    const sc = this.sc; if (this.bigKey === this.key) return this.bigL; const vol = (s) => (s ? Math.max(s[0], 0.1) * Math.max(s[1], 0.1) * Math.max(s[2], 0.1) : 0); this.bigKey = this.key;
    const l = sc.groups.length > 1 ? sc.groups.map((q) => ({ o: { group: q.group }, v: vol(q.max.map((m, i) => m - q.min[i])) })) : sc.parts.filter((q) => q.anchor).map((q) => ({ o: { part: q.index }, v: vol(q.size) })); return (this.bigL = l.sort((x, y) => y.v - x.v).slice(0, n).map((x) => x.o));
  }
  /** Malzeme listesi: her parçanın o anki rengi, adı ve gerçek malzemesi (boyanmışsa renk önizlemedir). cols: sütun sayısı. */
  swatches(g, x, y, X1, y1, cols, dpr) {
    const sc = this.sc, w = X1 - x, many = sc.groups.length > 1, coat = this.coat?.to, lh = (cols > 1 ? 18 : 21) * dpr; if (w < 120 * dpr || sc.flat) return; const lin = (v) => Math.round(255 * Math.min(1, Math.max(0, v) ** 0.4545)), of = (q) => { const c = coat?.at.get(q.index), m = MATERIALS[q.material] || MATERIALS.steel; return c ? `rgb(${c.rgb.map(lin)})` : q.color || m.color; };
    const rows = many ? sc.groups.map((q) => { const p = sc.parts.find((z) => z.group === q.group); return [p && of(p), q.name, q.board ? "KART" : this.linksOf(q.id).split(" · ")[0] || ""]; }) : sc.parts.filter((q) => q.anchor).map((q) => [of(q), (q.label || q.name) + (q.count > 1 ? ` ×${q.count}` : ""), up(MATERIAL_TR[q.material] || "")]);
    g.font = `600 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "rgba(150,196,206,.95)"; g.textBaseline = "middle"; g.fillText(many ? "BİLEŞENLER" : "MALZEME", x, y + 6 * dpr); g.fillStyle = "#eef6f8"; g.fillRect(x, y + 15 * dpr, w, 2.4 * dpr); const per = Math.max(0, Math.floor((y1 - y - 22 * dpr) / lh)), k = Math.min(rows.length, per * cols), s = rows.length > k ? Math.floor(this.time / 3) % (rows.length - k + 1) : 0, cg = 16 * dpr, cw = (w - cg * (cols - 1)) / cols;
    for (let i = 0; i < k; i++) { const [c, nm, m] = rows[s + i], X = x + Math.floor(i / per) * (cw + cg), Y = y + 22 * dpr + ((i % per) + 0.5) * lh, R = X + cw; g.fillStyle = c || "#789"; g.fillRect(X, Y - 6 * dpr, 12 * dpr, 12 * dpr); g.strokeStyle = "rgba(226,240,244,.55)"; g.lineWidth = dpr; g.strokeRect(X + 0.5, Y - 6 * dpr + 0.5, 12 * dpr - 1, 12 * dpr - 1); g.font = `500 ${Math.round(9.5 * dpr)}px ${COND}`; g.textAlign = "right"; g.fillStyle = "rgba(140,186,198,.95)"; g.fillText(m, R, Y, cw * 0.4); const mw = Math.min(cw * 0.4, g.measureText(m).width); g.textAlign = "left"; g.font = `600 ${Math.round(11 * dpr)}px ${COND}`; g.fillStyle = "#e8f3f5"; g.fillText(up(nm), X + 20 * dpr, Y, cw - 28 * dpr - mw); g.fillStyle = "rgba(90,150,166,.28)"; g.fillRect(X, Y + lh / 2 - dpr, cw, dpr); }
    g.textBaseline = "alphabetic";
  }
  /** Simülasyonda enerjili pinlerin kabloları: parlayan hat ve akan noktalar. */
  livewires(g, W, H, dpr, cam, ex) {
    const board = this.prj.circuit?.layout.items[0].id, pr = projector(cam, W, H), norm = (s) => String(s).replace(/^(?:GPIO|IO|D)(?=\d)/i, "");
    for (const w of this.sc.wires || []) {
      const [ap, an] = w.from.split(":"), [bp, bn] = w.to.split(":"), pin = ap === board ? an : bp === board ? bn : null; if (pin == null || !this.pins.has(norm(pin))) continue;
      const P = w.path.map((p, i) => { const s = i / Math.max(1, w.path.length - 1); return pr(p.map((v, k) => v + lerp(w.ea?.[k] || 0, w.eb?.[k] || 0, s) * ex)); });
      g.strokeStyle = "rgba(255,214,120,.35)"; g.lineWidth = 5 * dpr; g.lineJoin = "round"; g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.strokeStyle = "rgba(255,226,150,.95)"; g.lineWidth = 1.6 * dpr; g.stroke();
      g.fillStyle = "#fff"; for (let k = 0; k < 3; k++) { const f = ((this.time * 0.8 + k / 3) % 1) * (P.length - 1), i = Math.floor(f), a = P[i], b = P[Math.min(P.length - 1, i + 1)]; g.beginPath(); g.arc(lerp(a[0], b[0], f - i), lerp(a[1], b[1], f - i), 2.4 * dpr, 0, TAU); g.fill(); }
    }
  }
  /** Gerçek ölçü: 3D modelde model, devrede kart (küçük parçalar görünsün diye büyütülür, onların ölçüsü yazılmaz). */
  dims() { const sc = this.sc; if (!sc) return "—"; const c = this.prj.circuit; return (c ? c.layout.items[0].size.filter((_, i) => i !== 1) : this.prj.dims || sc.size.map((v) => v / sc.unit)).map((v) => Math.round(v)).join("×") + " mm"; }
  /** Üst şerit: ince, koyu; solda proje kodu, ortada tür, sağda aşama; altında kısmi beyaz çizgi. */
  title(g, W, h, dpr, l = 0, r = 0, named = false) {
    const p = this.prj, cw = W - l - r, y = h / 2 + dpr * 0.5, fs = Math.round(h * 0.62); g.fillStyle = "rgba(8,15,20,.86)"; g.fillRect(0, 0, W, h); g.fillStyle = "rgba(38,92,110,.8)"; g.fillRect(0, h, W, dpr); g.fillStyle = "rgba(236,246,249,.95)"; g.fillRect(l + cw * 0.64, h, cw * 0.36 + r, 1.6 * dpr);
    g.textBaseline = "middle"; g.font = `500 ${fs}px ${COND}`; g.textAlign = "left"; g.fillStyle = "rgba(150,186,196,.95)"; const id = this.i >= 0 ? `PRJ-${String(this.i + 1).padStart(2, "0")}` : p.sample ? "ÖRNEK" : "YENİ"; g.fillText(named ? up(p.name) : id, l + 9 * dpr, y, cw * 0.6); if (cw > 330 * dpr) { g.textAlign = "center"; g.fillText(`TEKNİK ÇİZİM · ${up(p.kindName)}`, l + cw / 2, y); }
    g.textAlign = "right"; g.font = `600 ${fs}px ${COND}`; g.fillStyle = this.work ? "#ffd58a" : "#dcebef"; g.fillText(this.label, W - r - 9 * dpr, y); g.textAlign = "left"; g.textBaseline = "alphabetic";
  }
  /** Alttaki kademeli kalın çubuklar: üstte aşamanın ilerlemesi, altta listedeki yer. */
  foot(g, x, W, H, h, dpr) {
    const w = this.work, two = h > 20 * dpr, th = (two ? 8 : 6) * dpr, f = w && w.f == null ? null : this.share(), lab = w ? "İŞLENİYOR" : this.done && this.time < this.done ? "TAMAM" : this.manual ? "SESLİ KOMUT" : this.label;
    segBar(g, x + (two ? 10 * dpr : 0), H - h + 3 * dpr, W * (two ? 0.62 : 1), th, f, this.time, { label: up(lab), dpr }); if (!two) return; const n = this.list.length, y = H - th - 3 * dpr;
    if (n > 1) { const x0 = x + W * 0.2, ww = W * 0.78 - 8 * dpr, s = ww / n; for (let i = 0; i < n; i++) { g.fillStyle = i === this.i ? "rgba(238,246,248,.97)" : "rgba(30,74,90,.95)"; g.fillRect(x0 + i * s, y, s - 2 * dpr, th); } } else { g.fillStyle = "rgba(238,246,248,.97)"; g.fillRect(x + W * 0.2, y, W * 0.78 - 8 * dpr, th); }
  }
  /**
   * Beyaz noktalar ve etiketler: her parçanın bağlantı noktasında bir nokta (kurulurken uçarak yerine oturur); kenarda iki satırlık
   * gerçek ad + pin/ölçü. Sırayla incelenen parça (cur) parlar, cetveldeki yeşil daire onun yüksekliğine gider.
   */
  labels(g, W, H, dpr, cam, ex, { x0, x1, y0, y1, compact, a, boxes, bare = false }) {
    const v = this.v, tags = this.tagList(), T = this.time, pr = projector(cam, W, H), n = tags.length; if (!n) return; const cx = W / 2 + (cam.ox || 0), hot = this.hot, isHot = (q) => hot && (hot.part != null ? hot.part === q.hot.part : hot.group === q.hot.group), fs = (compact ? 9 : 10.5) * dpr, lh = (compact ? 27 : 36) * dpr, burst = v.ex > 0.4, calm = still();
    for (const q of tags) { const e = ease(clamp((v.build * 1.36 - (q.i / n) * 0.9) / 0.4, 0, 1)), [x, y] = pr(q.p.map((c, k) => c + q.exp[k] * ex)); q.on = isHot(q); q.e = e; const w = calm ? 0 : 1.4 * dpr; q.x = lerp(x0 + (x1 - x0) * q.from[0], x + Math.sin(T * 0.7 + q.i * 2.1) * w, e); q.y0 = lerp(y0 + (y1 - y0) * q.from[1], y + Math.cos(T * 0.6 + q.i) * w, e); if (!q.sd || Math.abs(q.x - cx) > 26 * dpr) q.sd = q.x < cx ? -1 : 1; }
    // noktaya dokunmak parçayı seçer (en yakın nokta)
    const near = { x: x0, y: 0, w: W, h: y1 + 14 * dpr, act: (x, y) => { let b = null, m = 24 * dpr; for (const q of tags) { const d = Math.hypot(q.x - x, q.y0 - y); if (d < m) { m = d; b = q; } } if (!b) return false; this.cmd("part", b.name); } }, dots = (cur) => { for (const q of tags) { const k = q === cur; g.globalAlpha = a * (hot && !q.on ? 0.45 : 1) * clamp(v.build * 4, 0, 1); g.fillStyle = q.on ? "#ffd98f" : "#e9eef0"; g.beginPath(); g.arc(q.x, q.y0, (k ? q.r * 1.15 + 0.6 : q.r) * dpr * (compact ? 0.72 : 1), 0, TAU); g.fill(); if (k) { g.strokeStyle = q.on ? "rgba(255,217,143,.7)" : "rgba(210,238,244,.55)"; g.lineWidth = dpr; g.beginPath(); g.arc(q.x, q.y0, (q.r + 4 + 2.4 * Math.sin(T * 4)) * dpr, 0, TAU); g.stroke(); } } };
    if (compact) return this.oneLabel(g, dpr, { x0, x1, y0, y1, a, tags, hot, fs, bare, near, dots });
    // incelenen parça: seçili olan ya da sırayla etiketliler
    const max = Math.max(1, Math.min(burst ? 12 : compact ? 3 : 4, Math.floor((y1 - y0) / lh))), pick = (sd) => tags.filter((q) => q.sd === sd).sort((p, q) => q.on - p.on || q.lab - p.lab || Math.abs(q.x - cx) - Math.abs(p.x - cx)).slice(0, max), S = this.shown;
    if (!S || S.key !== this.key || S.burst !== burst || S.max !== max || hot || T - S.at > 9) { const h = tags.find((q) => q.on); if (!S || S.key !== this.key || S.burst !== burst || S.max !== max || T - S.at > 9 || (h && !S.l.includes(h) && !S.r.includes(h))) { for (const q of tags) q.up = undefined; this.shown = { key: this.key, burst, max, at: T, l: pick(-1), r: pick(1) }; } }
    const { l: L, r: R } = this.shown, all = [...L, ...R], cur = (this.cur = tags.find((q) => q.on) || (v.build >= 1 && all.length ? all[Math.floor(T / 2.6) % all.length] : null)), fade = clamp((v.wire - 0.5) / 0.35, 0, 1) * a, hits = [];
    g.save(); g.textAlign = "left"; g.textBaseline = "alphabetic"; dots(cur);
    const room2 = Math.min((x1 - x0) * 0.41, 150 * dpr), size = (q) => { g.font = `600 ${Math.round(fs)}px ${COND}`; return Math.min(room2, Math.max(g.measureText(up(q.name)).width, g.measureText(q.code).width)); }, sk = `${Math.round(fs)}|${Math.round(room2)}`, cut = this.cuts?.k === sk ? this.cuts : (this.cuts = { k: sk }), short = (s) => (cut["_" + s] ??= cutTo(g, s, room2));
    for (const [arr, sd] of [[L, -1], [R, 1]]) {
      const m = arr.length; if (!m) continue; arr.sort((p, q) => p.y0 - q.y0); for (const q of arr) q.tw = size(q); const wm = Math.max(...arr.map((q) => q.tw)) + 18 * dpr, gap = Math.min(lh, (y1 - y0) / m), [xa, xb] = sd < 0 ? [x0, x0 + wm] : [x1 - wm, x1]; let lo = Infinity, hi = -Infinity, ys = null;
      for (const b of boxes || []) if (b[2] > xa && b[0] < xb) { lo = Math.min(lo, b[1]); hi = Math.max(hi, b[3]); } lo -= 22 * dpr; hi += 20 * dpr;   // bu sütunda çizimin kapladığı aralık
      if (lo < hi) {
        const nu = Math.max(0, Math.floor((lo - y0) / gap) + 1), nd = Math.max(0, Math.floor((y1 - hi) / gap) + 1);
        if (nu + nd >= m) {   // sığıyor: yakın olan taraf, dolunca öteki
          let k = arr.filter((q) => (q.up ??= q.y0 < (lo + hi) / 2)).length; k = clamp(k, m - nd, nu); ys = new Array(m); let y = lo; for (let i = k - 1; i >= 0; i--) { y = Math.max(Math.min(y, arr[i].y0 - 18 * dpr), y0 + i * gap); ys[i] = y; y -= gap; } y = hi; for (let i = k; i < m; i++) { y = Math.min(Math.max(y, arr[i].y0 - 18 * dpr), y1 - (m - 1 - i) * gap); ys[i] = y; y += gap; }
        }
      }
      if (!ys) { let y = y0 - gap; ys = arr.map((q, i) => (y = Math.max(y + gap, clamp(q.y0 - 18 * dpr, y0, y1 - (m - 1 - i) * gap)))); }
      arr.forEach((q, i) => {
        const upw = q.y0 < ys[i], tm = arr.reduce((w, z, j) => ((upw ? j <= i && ys[j] > q.y0 - lh * 0.5 : j >= i && ys[j] < q.y0 + lh * 0.5) ? Math.max(w, z.tw) : w), q.tw);   // çizgi, yazının dışındaki sütundan sonra parçaya döner
        q.y = q.y == null || fade < 0.04 ? ys[i] : lerp(q.y, ys[i], 0.14); const k = q === cur; g.font = `${k ? 600 : 500} ${Math.round(fs)}px ${COND}`; const nm = up(q.name), tw = q.tw, dr = (compact ? 2.8 : 4.4) * dpr, dx = sd < 0 ? x0 : x1 - tw - 12 * dpr, ty = q.y;
        g.globalAlpha = fade * (hot && !q.on ? 0.4 : 1); g.strokeStyle = k ? (q.on ? "rgba(255,212,130,.9)" : "rgba(214,238,243,.7)") : "rgba(110,190,206,.24)"; g.lineWidth = dpr; const ax = sd < 0 ? dx + 12 * dpr + tw + 5 * dpr : dx - dr; g.beginPath(); g.moveTo(ax, ty); g.lineTo((sd < 0 ? ax + tm - tw : ax - tm + tw) - sd * 12 * dpr, ty); g.lineTo(q.x, q.y0); g.stroke();
        g.fillStyle = q.on ? "#ffd98f" : "#eef2f4"; g.beginPath(); g.arc(dx, ty, dr, 0, TAU); g.fill(); g.lineJoin = "round"; g.strokeStyle = "rgba(6,12,17,.8)"; g.lineWidth = 3 * dpr;
        const line = (s, yy, c) => { const t = short(s); g.strokeText(t, dx + 11 * dpr, yy); g.fillStyle = c; g.fillText(t, dx + 11 * dpr, yy); }; line(q.code, ty - 2 * dpr, q.on ? "#ffe6b8" : k ? "#c9eef5" : "rgba(176,204,212,.9)"); line(nm, ty + fs * 1.05, q.on ? "#ffe6b8" : k ? "#fff" : "rgba(226,236,240,.94)");
        hits.push({ x: dx - 6 * dpr, y: ty - fs * 1.3, w: tw + 20 * dpr, h: fs * 2.8, act: () => this.cmd("part", q.name) });
      });
    }
    hits.push(near); g.restore(); this.hits.set(g.canvas, hits);
  }
  /** Telefonda etiketler çizimi kapatmasın: yalnız incelenen parçanınki, altta cetvelin yanında; ince çizgiyle parçasına bağlı. */
  oneLabel(g, dpr, { x0, x1, y0, y1, a, tags, hot, fs, bare, near, dots }) {
    const T = this.time, v = this.v, slot = Math.floor(T / 2.6), S = this.solo; let q = tags.find((z) => z.on) || null;
    if (!q && v.build >= 1) { if (S && S.key === this.key && S.slot === slot) q = S.q; else { const l = tags.filter((z) => z.x > x0 && z.x < x1 && z.y0 > y0 - 10 * dpr && z.y0 < y1), all = l.some((z) => z.lab) ? l.filter((z) => z.lab) : l; q = all.length ? all[slot % all.length] : null; this.solo = { key: this.key, slot, q }; } }
    this.cur = q; g.save(); g.textAlign = "left"; g.textBaseline = "alphabetic"; dots(q); const fade = clamp((v.wire - 0.5) / 0.35, 0, 1) * a, hits = [];
    if (q && !bare && fade > 0.02) {
      const w = Math.min((x1 - x0) * 0.66, 190 * dpr), dx = x0, ty = y1, X = dx + 11 * dpr; g.globalAlpha = fade; g.font = `600 ${Math.round(fs * 1.2)}px ${COND}`; const nm = cutTo(g, up(q.name), w), nw = g.measureText(nm).width; g.font = `500 ${Math.round(fs)}px ${COND}`; const cd = cutTo(g, q.code, w), tw = Math.max(nw, g.measureText(cd).width), ax = X + tw + 5 * dpr;
      g.strokeStyle = q.on ? "rgba(255,212,130,.9)" : "rgba(214,238,243,.72)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(ax, ty); g.lineTo(ax + 10 * dpr, ty); g.lineTo(q.x, q.y0); g.stroke(); g.fillStyle = q.on ? "#ffd98f" : "#eef2f4"; g.beginPath(); g.arc(dx + 3 * dpr, ty, 3.2 * dpr, 0, TAU); g.fill(); g.lineJoin = "round"; g.strokeStyle = "rgba(6,12,17,.85)"; g.lineWidth = 3 * dpr;
      g.strokeText(cd, X, ty - 2 * dpr); g.fillStyle = q.on ? "#ffe6b8" : "#c9eef5"; g.fillText(cd, X, ty - 2 * dpr); g.font = `600 ${Math.round(fs * 1.2)}px ${COND}`; g.strokeText(nm, X, ty + fs * 1.16); g.fillStyle = q.on ? "#ffe6b8" : "#fff"; g.fillText(nm, X, ty + fs * 1.16);
      hits.push({ x: dx - 6 * dpr, y: ty - fs * 1.6, w: tw + 24 * dpr, h: fs * 3.2, act: () => this.cmd("part", q.name) });
    }
    hits.push(near); g.restore(); this.hits.set(g.canvas, hits);
  }

  // ----------------------------------------------------------- sesle boyama
  /** Şu anki boya: { from, to, sweep } (yoksa null: parçaların kendi rengi). */
  skin(time) { const s = this.coat; if (!s) return null; const sweep = still() ? 1 : clamp((time - s.at) / 1.9, 0, 1); return sweep >= 1 && !s.to ? null : { from: s.from, to: s.to, sweep }; }
  skinKey() { return this.coat?.to?.key || "0"; }
  skinName() { const t = this.coat?.to; return t ? t.name + " · EKRANDA ÖNİZLEME" : "GERÇEK MALZEME"; }

  // ------------------------------------------------- kod projesi: kablolu dosya pencereleri
  files(g, X, Y, W, H, dpr, CW, CH) {
    const p = this.prj, G = p.graph, n = G.nodes.length; g.textBaseline = "alphabetic";
    if (!n) { g.fillStyle = "rgba(200,222,228,.8)"; g.font = `600 ${Math.round(12 * dpr)}px ${COND}`; g.textAlign = "center"; g.fillText(up(p.files.length ? p.files.slice(0, 3).map((f) => f.name).join(" · ") : "DOSYA YOK"), X + W / 2, Y + H / 2, W * 0.9); g.textAlign = "left"; return; }
    const lay = G.edges.length ? layoutGraph(G.nodes, G.edges) : null, cols = lay ? lay.layers : Math.ceil(Math.sqrt((n * W) / Math.max(1, H) / 1.4)) || 1, rows = lay ? lay.maxPerLayer : Math.ceil(n / cols);
    const mini = W < 270 * dpr, cw = clamp(W / (cols + 0.35 * (cols + 1)), (mini ? 30 : 58) * dpr, 250 * dpr), ch = clamp(H / (rows + 0.42 * (rows + 1)), (mini ? 20 : 44) * dpr, 190 * dpr), pos = new Map();
    G.nodes.forEach((q, i) => { const [ux, uy] = lay ? lay.pos[q.id] : [cols > 1 ? (i % cols) / (cols - 1) : 0.5, (Math.floor(i / cols) + 0.5) / rows]; pos.set(q.id, [X + 10 * dpr + ux * (W - cw - 20 * dpr), Y + uy * H - ch / 2]); });
    if (cols === 1) for (const q of pos.values()) q[0] = X + (W - cw) / 2;
    const T = this.time, hotI = this.hot?.file ? G.nodes.findIndex((q) => q.id === this.hot.file) : Math.floor(T / 5) % n, born = this.v.build * 1.35;
    const text = new Map(p.code.map((c) => [c.name, c.text]));
    g.lineCap = "round";
    G.edges.forEach((e, k) => {   // kablolar: kaynağın yelpaze ucundan hedefe
      const a = pos.get(e.from), b = pos.get(e.to), f = clamp((this.v.wire * 1.6 - (k / G.edges.length) * 0.6), 0, 1); if (!a || !b || f <= 0) return;
      const x0 = a[0] + cw, y0 = a[1] + ch * 0.55 + (k % 3) * 4 * dpr, x1 = b[0], y1 = b[1] + ch * 0.5, bend = Math.max(26 * dpr, Math.abs(x1 - x0) * 0.55), P = (t) => { const u = 1 - t, m = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], sag = Math.sin(t * Math.PI) * 10 * dpr; return [m[0] * x0 + m[1] * (x0 + bend) + m[2] * (x1 - bend) + m[3] * x1, m[0] * y0 + m[1] * y0 + m[2] * y1 + m[3] * y1 + sag]; };
      const act = G.nodes[hotI]?.id === e.from || G.nodes[hotI]?.id === e.to; g.strokeStyle = act ? "rgba(236,246,249,.95)" : "rgba(150,186,196,.6)"; g.lineWidth = (act ? 1.7 : 1.1) * dpr; g.beginPath(); for (let i = 0; i <= 26 * f; i++) { const q = P(i / 26); if (i) g.lineTo(...q); else g.moveTo(...q); } g.stroke();
      const q = P((T * 0.35 + k * 0.37) % 1); if (f >= 1) { g.fillStyle = "#fff"; g.beginPath(); g.arc(q[0], q[1], 2 * dpr, 0, TAU); g.fill(); }
      g.strokeStyle = "rgba(220,236,240,.7)"; g.lineWidth = dpr; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(x1, y1); g.quadraticCurveTo(x1 - 5 * dpr, y1 + i * 2 * dpr, x1 - 8 * dpr, y1 + i * 4 * dpr); g.stroke(); }
    });
    const hits = [];
    G.nodes.forEach((q, i) => {
      const f = clamp((born - (i / n) * 0.9) / 0.35, 0, 1); if (f <= 0) return;
      const [x, y] = pos.get(q.id), hot = i === hotI, src = (text.get(q.id) || "").split("\n");
      this.fileCard(g, x, y + (1 - ease(f)) * 26 * dpr, cw, ch, dpr, { name: q.name, tag: `${q.lang} · ${q.lines}`, lines: src, hot, a: f, off: hot ? Math.max(0, Math.floor((T % 5) * 3) - 2) % Math.max(1, src.length - 4) : 0 });
      hits.push({ x, y, w: cw, h: ch, act: () => { this.hot = { file: q.id }; this.manual = {}; this.hold = 30; this.onChange(this, "file"); } });
    });
    if (g.canvas.width === CW) this.hits.set(g.canvas, hits);
  }
  fileCard(g, x, y, w, h, dpr, { name, tag = "", lines = [], hot = false, a = 1, off = 0 }) {
    const hh = Math.max(10 * dpr, Math.min(14 * dpr, h * 0.16)); g.save(); g.globalAlpha = a; g.fillStyle = "rgba(6,12,17,.95)"; g.fillRect(x, y, w, h); g.fillStyle = hot ? "rgba(58,122,138,.95)" : "rgba(28,72,88,.95)"; g.fillRect(x, y, w, hh);
    g.strokeStyle = hot ? "rgba(226,242,246,.95)" : `rgba(${INK.teal},.6)`; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    g.font = `700 ${Math.round(hh * 0.68)}px ${COND}`; g.textBaseline = "middle"; g.fillStyle = "#f0f8fa"; g.fillText(name, x + 4 * dpr, y + hh / 2 + dpr * 0.5, w * 0.58); g.textAlign = "right"; g.fillStyle = "rgba(200,226,232,.85)"; g.font = `600 ${Math.round(hh * 0.54)}px ${COND}`; g.fillText(tag, x + w - 4 * dpr, y + hh / 2 + dpr * 0.5, w * 0.38); g.textAlign = "left"; g.textBaseline = "alphabetic";
    g.beginPath(); g.rect(x + 2 * dpr, y + hh, w - 4 * dpr, h - hh - 5 * dpr); g.clip(); const fs = clamp(w / 34, 5 * dpr, 9 * dpr), lh = fs * 1.32; let ty = y + hh + lh; g.font = `${fs}px ${MONO}`;
    for (let i = off; i < lines.length && ty < y + h; i++, ty += lh) codeLine(g, lines[i], x + 5 * dpr, ty, fs * 0.602, w / (fs * 0.602));
    g.restore(); g.globalAlpha = a; g.fillStyle = "rgba(24,58,78,.95)"; g.fillRect(x, y + h - 3.4 * dpr, w, 2.4 * dpr); g.fillStyle = "rgba(236,244,247,.9)"; g.fillRect(x, y + h - 3.4 * dpr, w * clamp((off + (h - hh) / lh) / Math.max(1, lines.length), 0.08, 1), 2.4 * dpr); g.globalAlpha = 1;
  }

  // ------------------------------------------------------------- PARÇALAR
  items() {
    const sc = this.sc, p = this.prj; if (!p) return [];
    if (!sc) return p.code.map((c) => ({ file: c, name: c.name, sub: `${c.lang} · ${c.text.split("\n").length} satır`, hot: { file: c.name } }));
    if (sc.groups.length > 1) return sc.groups.map((q) => ({ only: { group: q.group }, name: q.name + (q.value ? " " + q.value : ""), sub: q.board ? "KART" : this.linksOf(q.id), hot: { group: q.group } }));
    return sc.parts.filter((q) => q.anchor).slice(0, 24).map((q) => ({ only: { part: q.index }, name: (q.label || q.name) + (q.count > 1 ? ` ×${q.count}` : ""), sub: q.size ? q.size.map((s) => Math.round((s / sc.unit) * 10) / 10).join(" × ") + " mm" : "", hot: { part: q.index } }));
  }
  /** Projenin küçük resmi (dallı pencerelerde): boyanmışsa gerçek görünümü, değilse çizgileri. */
  mini(W, H) {
    const sc = this.sc; if (!sc || sc.flat) return null; const real = !!this.coat?.to || this.manual?.real, im = this.thumb(`${this.key}|mini|${this.skinKey()}|${real ? 1 : 0}`, W, H, (x) => { const cam = { yaw: 0.6, pitch: 0.3, fov: 18, t: sc.center(0) }; Object.assign(cam, fitCam(sc, cam, W, H, [6, 6, W - 12, H - 12])); this.paint(x, W, H, cam, { sc, mode: real ? "real" : "line", ink: "white", dpr: 1, px: 1, clean: true, spin: 0, wire: real ? 1 : 0, paint: this.skin(1e9) }); });
    if (im) this.miniSon = im; return im || this.miniSon || null;
  }
  thumb(key, W, H, draw) {
    const k = `${key}|${W}x${H}`, t = this.thumbs.get(k); if (t) return t.c;
    if (!this.pending) this.pending = new Set(); if (this.pending.has(k)) return null; this.pending.add(k);
    this.jobs.push(() => { this.pending.delete(k); const c = document.createElement("canvas"); c.width = W; c.height = H; const r = draw(c.getContext("2d")); if (r === false) return; if (r?.then) r.then(() => { c.done = true; }, (e) => console.warn("küçük resim:", e)); else c.done = true; if (this.thumbs.size > 160) for (const q of [...this.thumbs.keys()].slice(0, 60)) this.thumbs.delete(q); this.thumbs.set(k, { c }); });
    return null;
  }
  parts(g, W, H, dpr) {
    g.clearRect(0, 0, W, H); const list = this.items(), n = list.length, p = this.prj; if (!n) return;
    const cell = clamp(H / Math.min(n, Math.max(1, Math.floor(H / (74 * dpr)))), 58 * dpr, 132 * dpr), vis = Math.floor(H / cell), same = (h) => this.hot && (h.file ? h.file === this.hot.file : h.part != null ? h.part === this.hot.part : h.group === this.hot.group), hi = list.findIndex((q) => same(q.hot));
    const to = clamp((hi >= 0 ? hi : (this.time / 4) % n) - (vis - 1) / 2, 0, Math.max(0, n - vis)); this.off = lerp(this.off ?? 0, to, hi >= 0 ? 0.08 : 0.02); const hits = [], id = (p.id || p.name) + "|" + this.key, tw = Math.round(Math.min(W * 0.52, cell * 1.9)), th = Math.round(cell * 0.86);
    list.forEach((q, i) => {
      const y = (i - this.off) * cell; if (y < -cell || y > H) return; const on = same(q.hot);
      if (on) { g.fillStyle = "rgba(41,100,118,.4)"; g.fillRect(0, y + 2 * dpr, W, cell - 4 * dpr); }
      if (q.file) this.fileCard(g, 8 * dpr, y + 6 * dpr, tw - 10 * dpr, cell - 12 * dpr, dpr, { name: q.file.name.split("/").pop(), lines: q.file.text.split("\n"), hot: on });
      else { const c = this.thumb(`${id}|p${i}`, tw, th, (x) => { if (this.key + "" !== id.split("|").pop()) return false; const s = subScene(this.sc, q.only); if (!s) return; const cam = { yaw: 0.6, pitch: 0.42, fov: 18, t: s.center(0) }; Object.assign(cam, fitCam(s, cam, tw, th, [5 * dpr, 5 * dpr, tw - 10 * dpr, th - 10 * dpr])); this.paint(x, tw, th, cam, { sc: s, mode: "line", px: 1.05 * dpr, dpr, clean: true, wire: 0 }); }); if (c) g.drawImage(c, 4 * dpr, y + (cell - th) / 2); }
      const tx = tw + 12 * dpr, my = y + cell / 2, fs = clamp(cell * 0.13, 9 * dpr, 12.5 * dpr); g.font = `700 ${Math.round(fs)}px ${COND}`; g.fillStyle = on ? "#ffe6b8" : "rgba(238,246,249,.95)"; g.fillText(up(q.name).slice(0, 30), tx, my - fs * 0.15, W - tx - 24 * dpr); g.font = `600 ${Math.round(fs * 0.82)}px ${MONO}`; g.fillStyle = "rgba(127,190,202,.95)"; g.fillText(q.sub, tx, my + fs * 1.05, W - tx - 24 * dpr);
      eyeMark(g, W - 13 * dpr, my, (on ? 5.4 : 3.8) * dpr, dpr, on ? 1 : 0.65); g.strokeStyle = `rgba(${INK.teal},.22)`; g.lineWidth = dpr; g.beginPath(); g.moveTo(tx, y + cell - 1); g.lineTo(W, y + cell - 1); g.stroke();
      hits.push({ x: 0, y, w: W, h: cell, act: () => { this.hot = q.hot; this.user.focus = q.file ? 0 : 1; this.manual = { ex: 0 }; this.hold = 40; } });
    });
    this.hits.set(g.canvas, hits);
  }

  // ----------------------------------------------------------- YAKIN PLAN
  /** Yakın planda gezilecek parçalar: merkezi, yarıçapı ve gerçek bilgileri (büyükten küçüğe değil, listedeki sırayla). */
  closeList() {
    if (this.clKey === this.key) return this.cl; this.clKey = this.key; this.zi = -1; const sc = this.sc, many = sc.groups.length > 1, mm = (v) => Math.round((v / sc.unit) * 10) / 10;
    return (this.cl = this.items().map((q) => {
      const s = subScene(sc, q.only); if (!s) return null; const pt = many ? sc.parts.find((p) => p.group === q.only.group) : sc.parts[q.only.part], grp = many ? sc.groups[q.only.group] : null, at = s.center(0).map((v, i) => Math.round((v - sc.min[i]) / sc.unit)); if (pt?.lit) return null;
      const wires = grp ? this.prj.circuit.layout.wires.filter((w) => w.from.split(":")[0] === grp.id || w.to.split(":")[0] === grp.id).length : 0;
      return { only: q.only, hot: q.hot, name: q.name, t: s.center(0), r: Math.max(s.radius, sc.radius * 0.06), rows: many ? [["BAĞLANTI", grp.board ? `${sc.groups.length - 1} PARÇA` : this.linksOf(grp.id) || "—"], ["KABLO", String(wires)], ["DEĞER", grp.value || "—"], ["KONUM", at.join(" · ")]] : [["MALZEME", up(MATERIAL_TR[pt.material] || "—")], ["ÖLÇÜ", (pt.size || s.size).map(mm).join(" × ") + " mm"], ["ADET", String(pt.count || 1)], ["KONUM", at.join(" · ") + " mm"]] };
    }).filter(Boolean));
  }
  /** YAKIN PLAN (film 1:44): kamera parçadan parçaya gider; incelenen parça altın ve dolu, çevresi siyah üstüne turkuaz çizgi. Altında gerçek bilgileri. */
  closeup(g, W, H, dpr) {
    g.clearRect(0, 0, W, H); if (!this.prj) return; const T = this.time, small = H < 170 * dpr, th = Math.round(small ? 17 * dpr : clamp(H * 0.24, 40 * dpr, 66 * dpr)), h = H - th; g.fillStyle = "rgba(2,5,7,.95)"; g.fillRect(0, 0, W, h);
    if (!this.sc || this.sc.flat) return this.codeClose(g, W, H, h, dpr); const L = this.closeList(), n = L.length, sc = this.sc; if (!n) return;
    const hi = this.hot ? L.findIndex((q) => (this.hot.part != null ? q.hot.part === this.hot.part : q.hot.group === this.hot.group)) : -1, go = (i) => { this.zp = this.zi < 0 ? i : this.zi; this.zi = i; this.zAt = T; };
    if (hi >= 0 ? hi !== this.zi : this.zi < 0 || T - this.zAt > 6.5) go(hi >= 0 ? hi : (this.zi + 1) % n); const q = L[this.zi], p = L[this.zp] || q, k = ease(clamp((T - this.zAt) / 1.4, 0, 1)), k0 = still() ? 1 : k, r = lerp(p.r, q.r, k0) * (1 + (p === q ? 0 : 0.7) * Math.sin(Math.PI * k0));
    const gold = (this.zc && this.zc.id === this.zi && this.zc.key === this.key ? this.zc : (this.zc = { id: this.zi, key: this.key, coat: mixCoat(sc.parts, null, { colors: [PAINTS[0]] }, q.only) })).coat, dist = (r / Math.sin(11 * (Math.PI / 180))) * 1.12, cam = { yaw: 0.85 + Math.sin(T * 0.15) * 0.7, pitch: 0.42 + Math.sin(T * 0.11) * 0.12, fov: 22, t: q.t.map((v, i) => lerp(p.t[i], v, k0)), dist, near: dist - r * 1.5, ox: W * 0.05, oy: -th / 2 };
    this.paint(g, W, H, cam, { mode: "line", ink: "teal", px: 1.25 * dpr, dpr, clean: true, clip: [0, 0, W, h], show: q.only, spin: T, paint: gold && { from: null, to: { ...gold, key: "yakin:" + gold.key }, sweep: 1 } });
    if (k0 >= 1) { const pc = projector(cam, W, H), c0 = pc(cam.t), rr = (q.r / cam.dist) * (H / 2) / Math.tan((cam.fov * Math.PI) / 360); guides(g, W, h, dpr, c0, Math.min(rr, W * 0.46), clamp((T - this.zAt) / 6.5, 0, 1)); }
    // köşe işaretleri: beyaz nokta, ince çizgi, sıra numarası
    const hg = g.createLinearGradient(0, 0, 0, 34 * dpr); hg.addColorStop(0, "rgba(2,5,7,.86)"); hg.addColorStop(0.7, "rgba(2,5,7,.6)"); hg.addColorStop(1, "rgba(2,5,7,0)"); g.fillStyle = hg; g.fillRect(0, 0, W, 34 * dpr);
    g.fillStyle = "#f0f6f8"; g.beginPath(); g.arc(12 * dpr, 13 * dpr, 3.6 * dpr, 0, TAU); g.fill(); g.fillStyle = "rgba(110,190,206,.55)"; g.fillRect(8 * dpr, 24 * dpr, W * 0.52, dpr); g.textBaseline = "middle"; g.font = `600 ${Math.round(12 * dpr)}px ${COND}`; g.fillStyle = "#eef6f8"; g.fillText(up(q.name), 22 * dpr, 13.5 * dpr, W * 0.7); g.textAlign = "right"; g.font = `500 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "rgba(170,200,210,.95)"; g.fillText(`${this.zi + 1}/${String(n).padStart(2, "0")}`, W - 10 * dpr, 13.5 * dpr); g.textAlign = "left";
    this.kv(g, 0, h, W, th, q.rows, dpr); this.hits.set(g.canvas, [{ x: 0, y: 0, w: W, h: H, act: () => { this.hot = null; go((this.zi + 1) % n); } }]);
  }
  /** Koyu anahtar-değer tablosu: iki sütun; alçaksa tek satır, bilgiler sırayla. */
  kv(g, x, y, w, h, rows, dpr) {
    g.fillStyle = "rgba(5,11,15,.9)"; g.fillRect(x, y, w, h); g.fillStyle = "rgba(110,190,206,.4)"; g.fillRect(x, y, w, dpr);
    if (h < 26 * dpr) { const n = rows.length, i = Math.floor(this.time / 2.2) % n, [k, v] = rows[i], Y = y + h / 2 + dpr * 0.5; g.textBaseline = "middle"; g.font = `500 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(126,164,176,.95)"; g.fillText(k, x + 7 * dpr, Y); const kw = g.measureText(k).width + 13 * dpr; g.font = `600 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "#e8f3f5"; g.fillText(cutTo(g, String(v), w - kw - (n * 5 + 8) * dpr), x + kw, Y); for (let q = 0; q < n; q++) { g.fillStyle = q === i ? "#eef6f8" : "rgba(110,150,162,.5)"; g.fillRect(x + w - (n - q) * 5 * dpr - 3 * dpr, Y - 1.5 * dpr, 3 * dpr, 3 * dpr); } g.textBaseline = "alphabetic"; return; } const n = Math.ceil(rows.length / 2), lh = h / n, fs = clamp(lh * 0.5, 8 * dpr, 11.5 * dpr); g.textBaseline = "middle";
    rows.forEach(([k, v], i) => { const X = x + (i % 2) * w * 0.52 + 10 * dpr, Y = y + (Math.floor(i / 2) + 0.5) * lh; g.font = `500 ${Math.round(fs * 0.84)}px ${COND}`; g.fillStyle = "rgba(126,164,176,.95)"; g.fillText(k, X, Y); const kw = Math.max(46 * dpr, g.measureText(k).width + 6 * dpr); g.font = `600 ${Math.round(fs)}px ${COND}`; g.fillStyle = "#e8f3f5"; g.fillText(cutTo(g, String(v), w * (i % 2 ? 0.48 : 0.52) - kw - 14 * dpr), X + kw, Y); }); g.textBaseline = "alphabetic";
  }
  /** Yazılım projesinde yakın plan: dosyanın kendisi büyük harflerle; okunan satır altın. */
  codeClose(g, W, H, h, dpr) {
    const C = this.prj.code.filter((c) => c.text.trim()); if (!C.length) return; const T = this.time, i = this.hot?.file ? Math.max(0, C.findIndex((c) => c.name === this.hot.file)) : Math.floor(T / 14) % C.length, c = C[i], L = c.text.split("\n"), fs = clamp(W / 30, 11 * dpr, 17 * dpr), lh = fs * 1.5, vis = Math.floor((h - 34 * dpr) / lh), cur = Math.floor(T / 1.1) % L.length, s = clamp(cur - Math.floor(vis / 2), 0, Math.max(0, L.length - vis));
    this.zi = i; g.save(); g.beginPath(); g.rect(0, 28 * dpr, W, h - 28 * dpr); g.clip(); for (let k = 0; k < vis && s + k < L.length; k++) { const y = 34 * dpr + (k + 0.72) * lh, on = s + k === cur; if (on) { g.fillStyle = "rgba(255,201,110,.13)"; g.fillRect(0, y - lh * 0.72, W, lh); g.fillStyle = "#ffcf7a"; g.fillRect(0, y - lh * 0.72, 3 * dpr, lh); } g.font = `${Math.round(fs)}px ${MONO}`; g.textAlign = "right"; g.fillStyle = on ? "#ffcf7a" : "rgba(98,130,140,.8)"; g.fillText(String(s + k + 1), 34 * dpr, y); g.textAlign = "left"; codeLine(g, L[s + k], 44 * dpr, y, fs * 0.602, (W - 44 * dpr) / (fs * 0.602)); } g.restore();
    g.fillStyle = "#f0f6f8"; g.beginPath(); g.arc(12 * dpr, 13 * dpr, 3.6 * dpr, 0, TAU); g.fill(); g.fillStyle = "rgba(110,190,206,.55)"; g.fillRect(8 * dpr, 24 * dpr, W * 0.52, dpr); g.textBaseline = "middle"; g.font = `600 ${Math.round(12 * dpr)}px ${COND}`; g.fillStyle = "#eef6f8"; g.fillText(c.name, 22 * dpr, 13.5 * dpr, W * 0.7); g.textBaseline = "alphabetic";
    this.kv(g, 0, h, W, H - h, [["DİL", up(c.lang)], ["SATIR", `${cur + 1} / ${L.length}`], ["DOSYA", `${i + 1} / ${C.length}`], ["BOYUT", `${c.text.length} karakter`]], dpr);
  }

  // ----------------------------------------------------------- GÖRÜNÜŞLER
  /** Filmdeki çizim zemini: siyah, altta mavi bant, ortasında koyu delikli mavi disk. (cx, cy): diskin merkezi, r: yarıçapı. */
  stage(g, x, y, w, h, dpr, { cx = 0.56, cy = 0.5, r = 0.32, band = 0.62, hole = 0.46, soft = 1 } = {}) {
    const X = x + w * cx, Y = y + h * cy, R = Math.min(w, h) * r, by = y + h * band; g.fillStyle = "rgba(4,9,13,.8)"; g.fillRect(x, y, w, h); if (soft) { g.fillStyle = `rgba(24,66,102,${0.5 * soft})`; g.beginPath(); g.arc(X, Y, R, 0, TAU); g.arc(X, Y, R * hole, 0, TAU, true); g.fill(); }
    const q = g.createLinearGradient(x, by, x + w, y + h); q.addColorStop(0, "rgba(34,90,128,.62)"); q.addColorStop(1, "rgba(22,62,104,.62)"); g.fillStyle = q; g.fillRect(x, by, w, y + h - by); g.fillStyle = "rgba(150,206,226,.28)"; g.fillRect(x, by, w, dpr); if (!soft) return [X, Y, R];
    g.fillStyle = "rgba(5,11,16,.8)"; g.beginPath(); g.arc(X, Y, R * hole, 0, TAU); g.fill(); g.strokeStyle = `rgba(92,182,204,${0.75 * soft})`; g.lineWidth = 1.4 * dpr; g.stroke(); return [X, Y, R];
  }
  /** GÖRÜNÜŞLER: tek büyük görünüş (üst, ön, yan sırayla ya da dokununca); film 1:06'nın sağ üst penceresi gibi. */
  views(g, W, H, dpr, { plain = false } = {}) {
    g.clearRect(0, 0, W, H); const sc = this.sc; if (!sc) { if (this.prj) this.chart(g, W, H, dpr); return; }
    const T = this.time, V = [["ÜST", 0, 1.5698, 0, 2], ["ÖN", 0, 0, 0, 1], ["YAN", 1.5708, 0, 2, 1]], every = 7, id = (this.prj.id || this.prj.name) + "|" + this.key, u = sc.unit, S = sc.size.map((v) => v / u); if (T - (this.faceAt ?? -99) > every) { this.viewIx = this.faceAt == null ? 0 : ((this.viewIx ?? 0) + 1) % 3; this.faceAt = T; } const f = this.viewIx ?? 0, [nm, yaw, pitch, ax, ay] = V[f], k = clamp((T - this.faceAt) / 0.7, 0, 1), foot = 13 * dpr, lw = 8 * dpr, x0 = lw + 5 * dpr, w = Math.round(W - x0 - 3 * dpr), h = Math.round(H - foot - 4 * dpr);
    const [dx, dy, dr] = plain ? [x0 + w / 2, h / 2, 0] : this.stage(g, x0, 0, w, h, dpr, { cx: 0.6, cy: 0.52, r: 0.36, band: 0.6 });
    // solda beyaz dilimli çubuk: hangi görünüş
    g.fillStyle = "rgba(135,142,153,.3)"; g.fillRect(3 * dpr, 0, dpr, h); for (let i = 0; i < 3; i++) { g.fillStyle = i === f ? "#eef5f7" : "rgba(120,140,150,.5)"; const y = h * (0.08 + i * 0.3); g.fillRect(1 * dpr, y, 5 * dpr, h * (i === f ? 0.22 : 0.05)); }
    const pad = Math.round(Math.min(w, h) * 0.12), c = this.thumb(`${id}|v${f}${plain ? "s" : ""}`, w, h, (q) => { if (this.key + "" !== id.split("|").pop()) return false; const cam = { yaw, pitch, fov: 6, t: sc.center(0) }; Object.assign(cam, fitCam(sc, cam, w, h, [pad, pad + 8 * dpr, w - pad * 2, h - pad * 2 - 16 * dpr])); this.paint(q, w, h, cam, plain ? { mode: "line", ink: "white", px: 1.05 * dpr, dpr, clean: true } : { mode: "line", px: 1.1 * dpr, dpr, clean: true, twin: true, fill: 0.55 }); });
    if (c) { g.save(); g.beginPath(); g.rect(x0, 0, w * ease(k), h); g.clip(); g.drawImage(c, x0, 0); g.restore(); if (k < 1) { g.fillStyle = "rgba(226,242,247,.9)"; g.fillRect(x0 + w * ease(k), 0, 1.4 * dpr, h); } }
    g.strokeStyle = "rgba(170,208,218,.3)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(dx + 0.5, h * 0.04); g.lineTo(dx + 0.5, h * 0.96); g.moveTo(x0, dy + 0.5); g.lineTo(x0 + w, dy + 0.5); g.stroke();
    // yazılar: görünüş adı, iki eksenin gerçek ölçüsü, küçük sekmeler
    g.textBaseline = "alphabetic"; g.font = `600 ${Math.round(12 * dpr)}px ${COND}`; g.fillStyle = "#eef6f8"; g.fillText(nm + " GÖRÜNÜŞ", x0 + 8 * dpr, 17 * dpr); g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(140,180,192,.95)"; g.fillText(up(this.prj.name), x0 + 8 * dpr, 28 * dpr, w * 0.5); eyeMark(g, x0 + w - 13 * dpr, 13 * dpr, 4.6 * dpr, dpr);
    const E = ["X", "Y", "Z"], D = this.prj.circuit ? [] : [[E[ax], S[ax]], [E[ay], S[ay]]]; D.forEach(([e, v], i) => { const y = h - (D.length - i) * 15 * dpr; g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(150,190,204,.95)"; g.fillText(e, x0 + 8 * dpr, y); g.font = `300 ${Math.round(13 * dpr)}px ${COND}`; g.fillStyle = "#eef6f8"; g.fillText(`${Math.round(v)} mm`, x0 + 20 * dpr, y); });
    const hits = [], tw = w / 3; V.forEach(([t], i) => { const x = x0 + i * tw, y = h + 3 * dpr, on = i === f; g.fillStyle = on ? "#e6eff2" : "rgba(20,44,56,.92)"; g.fillRect(x + dpr, y, tw - 2 * dpr, foot - dpr); if (on) { g.fillStyle = "rgba(58,140,154,.9)"; g.fillRect(x + dpr, y + foot - 3 * dpr, (tw - 2 * dpr) * clamp((T - this.faceAt) / every, 0, 1), 2 * dpr); } g.fillStyle = on ? "#0e1a20" : "rgba(170,200,210,.95)"; g.font = `600 ${Math.round(8.5 * dpr)}px ${COND}`; g.textAlign = "center"; g.fillText(t, x + tw / 2, y + foot * 0.68); hits.push({ x, y: y - 4 * dpr, w: tw, h: foot + 6 * dpr, act: () => { this.viewIx = i; this.faceAt = this.time; } }); }); g.textAlign = "left"; this.hits.set(g.canvas, hits);
  }
  /** Kod projesinde görünüş yerine: dosya başına satır sayısı. */
  chart(g, W, H, dpr) {
    const c = [...this.prj.code].map((q) => [q.name.split("/").pop(), q.text.split("\n").length]).sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, Math.floor(H / (24 * dpr)))), m = Math.max(1, ...c.map((q) => q[1])), rh = Math.min(30 * dpr, H / Math.max(1, c.length));
    c.forEach(([n, v], i) => { const y = i * rh + 4 * dpr; g.font = `600 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(226,240,244,.95)"; g.fillText(n, 6 * dpr, y + 9 * dpr, W * 0.7); g.textAlign = "right"; g.fillText(v + " satır", W - 6 * dpr, y + 9 * dpr); g.textAlign = "left"; g.fillStyle = "rgba(24,58,78,.95)"; g.fillRect(6 * dpr, y + 13 * dpr, W - 12 * dpr, 4 * dpr); g.fillStyle = "rgba(236,244,247,.92)"; g.fillRect(6 * dpr, y + 13 * dpr, (W - 12 * dpr) * (v / m), 4 * dpr); });
  }

  // ------------------------------------------------------------- PROJELER
  /** Bütün projeler: farklı boyda, hafif üst üste binen pencereler; hepsi Jarvis'e kabloyla bağlı. l/r: örtülen kenar payı. */
  gallery(g, W0, H, dpr, { l = 0, r = 0 } = {}) {
    g.clearRect(0, 0, W0, H); const L = this.list, n = Math.min(L.length, 24), W = W0 - l - r, mid = l + W / 2; g.textBaseline = "alphabetic";
    if (!n) { g.textAlign = "center"; g.fillStyle = "rgba(226,240,244,.95)"; g.font = `700 ${Math.round(17 * dpr)}px ${COND}`; g.fillText("HENÜZ PROJE YOK", mid, H / 2 - 6 * dpr); g.font = `600 ${Math.round(11.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,190,202,.95)"; g.fillText("“JARVİS, BANA BİR MESAFE RADARI YAP” DEYİN", mid, H / 2 + 16 * dpr, W * 0.92); g.textAlign = "left"; return; }
    let cols = 1, best = 0; for (let c = 1; c <= n; c++) { const k = Math.ceil(n / c), s = Math.min(W / c / 1.45, (H - 46 * dpr) / k); if (s > best) { best = s; cols = c; } }
    const rows = Math.ceil(n / cols), gw = W / cols, gh = (H - 46 * dpr) / rows, hub = [mid - W * 0.06, H - 14 * dpr], T = this.time, hits = [], frac = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
    const card = (i) => { const q = Math.floor(i / cols), k = i % cols, inRow = q === rows - 1 ? n - q * cols : cols, one = n < 3 ? 0 : 1, z = 0.94 + frac(i, 1) * 0.24 * one, cw = Math.round(Math.min(gw * 0.86, gh * 1.5) * z), ch = Math.round(Math.min(gh * 0.82, cw * 0.78)); const x = l + (k + (cols - inRow) / 2 + 0.5 + (frac(i, 2) - 0.5) * 0.2 * one) * gw - cw / 2, y = (q + 0.5 + (frac(i, 3) - 0.5) * 0.2 * one) * gh - ch / 2; return [clamp(x, l + 4 * dpr, l + W - cw - 4 * dpr), clamp(y, 2 * dpr, H - 52 * dpr - ch), cw, ch]; };
    const at = Array.from({ length: n }, (_, i) => card(i)), order = [...at.keys()].filter((i) => i !== this.i); if (this.i >= 0 && this.i < n) order.push(this.i);
    for (let i = 0; i < n; i++) {   // kablolar: merkezden her projeye (pencerelerin arkasından)
      const [x, y, cw, ch] = at[i], a = [x + cw / 2, y + ch + 7 * dpr], on = i === this.i, dx = (a[0] - hub[0]) * 0.5; g.strokeStyle = on ? "rgba(240,248,250,.95)" : "rgba(160,196,206,.55)"; g.lineWidth = (on ? 1.8 : 1.05) * dpr; g.beginPath(); g.moveTo(...hub); g.bezierCurveTo(hub[0] + dx * 0.3, hub[1] - 40 * dpr, a[0], a[1] + 60 * dpr, a[0], a[1]); g.stroke();
      const t = (T * 0.22 + i * 0.29) % 1, u = 1 - t, m = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; g.fillStyle = on ? "#fff" : "rgba(180,216,224,.8)"; g.beginPath(); g.arc(m[0] * hub[0] + m[1] * (hub[0] + dx * 0.3) + (m[2] + m[3]) * a[0], m[0] * hub[1] + m[1] * (hub[1] - 40 * dpr) + m[2] * (a[1] + 60 * dpr) + m[3] * a[1], (on ? 2.6 : 1.8) * dpr, 0, TAU); g.fill();
      g.strokeStyle = "rgba(220,236,240,.6)"; g.lineWidth = dpr; for (let q = -2; q <= 2; q++) { g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(a[0] + q * 3 * dpr, a[1] - 3 * dpr, a[0] + q * 6 * dpr, a[1] - 6 * dpr); g.stroke(); }
    }
    g.fillStyle = "rgba(20,58,72,.9)"; g.fillRect(hub[0] - 62 * dpr, hub[1] - 9 * dpr, 124 * dpr, 18 * dpr); g.strokeStyle = "rgba(210,234,240,.8)"; g.strokeRect(hub[0] - 62 * dpr + 0.5, hub[1] - 9 * dpr + 0.5, 124 * dpr, 18 * dpr); g.fillStyle = "#f2f9fb"; g.font = `700 ${Math.round(11 * dpr)}px ${COND}`; g.textAlign = "center"; g.fillText(`JARVIS · ${L.length} PROJE`, hub[0], hub[1] + 4 * dpr); g.textAlign = "left";
    for (const i of order) {
      const p = L[i], [x, y, cw, ch] = at[i], on = i === this.i, hh = clamp(ch * 0.09, 11 * dpr, 20 * dpr), id = p.path + "|" + (p.files || []).length;
      this.stage(g, x, y, cw, ch, dpr, { cx: 0.34 + 0.34 * frac(i, 4), cy: 0.5, r: 0.27, band: 0.66, soft: i % 2 ? 0 : 0.55 });
      const iw = cw, ih = Math.round(ch - hh - 8 * dpr), c = this.thumb(`${id}|g`, iw, ih, (q) => this.miniature(p, q, iw, ih, dpr)); if (c) g.drawImage(c, x, y + hh);
      if (!c?.done) { g.fillStyle = "rgba(150,204,214,.8)"; g.font = `600 ${Math.round(9 * dpr)}px ${MONO}`; (p.files || []).slice(0, Math.floor((ch - hh) / (12 * dpr)) - 1).forEach((f, k) => g.fillText(f.name, x + 8 * dpr, y + hh + (k + 1.3) * 12 * dpr, cw - 16 * dpr)); }   // çizim hazırlanırken dosya listesi
      g.fillStyle = on ? "rgba(78,148,163,.95)" : "rgba(26,68,84,.86)"; g.fillRect(x, y, cw, hh); g.strokeStyle = on ? "rgba(236,247,250,.98)" : `rgba(${INK.teal},.65)`; g.lineWidth = (on ? 1.6 : 1) * dpr; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1); g.fillStyle = "#e8f3f5"; for (const [ex, ey] of [[x, y], [x + cw, y], [x, y + ch], [x + cw, y + ch]]) g.fillRect(ex - 1.5 * dpr, ey - 1.5 * dpr, 3 * dpr, 3 * dpr);
      g.font = `700 ${Math.round(hh * 0.66)}px ${COND}`; g.fillStyle = "#f2f9fb"; g.textBaseline = "middle"; const tl = `${i + 1}  ${up(p.name)}`, nw = g.measureText(tl).width, kt = KIND[kindOf(p)] + (p.board ? " · " + up(p.board) : ""); g.fillText(tl, x + 5 * dpr, y + hh / 2 + dpr * 0.5, cw - 10 * dpr); g.textAlign = "right"; g.font = `600 ${Math.round(hh * 0.52)}px ${COND}`; g.fillStyle = "rgba(205,232,238,.9)"; if (nw + g.measureText(kt).width + 18 * dpr < cw) g.fillText(kt, x + cw - 5 * dpr, y + hh / 2 + dpr * 0.5); g.textAlign = "left"; g.textBaseline = "alphabetic";
      segBar(g, x + cw * 0.1, y + ch + 3 * dpr, cw * 0.9, 3.4 * dpr, on ? 1 : 0.3, T, { dpr }); hits.unshift({ x, y, w: cw, h: ch, act: () => { this.select(i, { by: "user" }); this.onChange(this, "pick"); } });
    }
    this.hits.set(g.canvas, hits);
  }
  /** Galeri küçük resmi: proje okunur, sahne bir kez çizilir. */
  async miniature(p, q, w, h, dpr) {
    const c = await this.load(p); await this.scene(c);
    if (c.sc) { const s = c.sc, cam = { yaw: 0.6, pitch: 0.44, fov: 20, t: s.center(0) }; Object.assign(cam, fitCam(s, cam, w, h, [14 * dpr, 9 * dpr, w - 28 * dpr, h - 18 * dpr])); this.paint(q, w, h, cam, { sc: s, mode: "line", px: dpr, dpr, clean: true, twin: w > 200 * dpr }); }
    else { const old = [this.prj, this.v, this.hot]; try { this.prj = c.prj; this.v = { ...this.v, build: 1, wire: 1 }; this.files(q, 0, 4 * dpr, w, h - 8 * dpr, dpr, -1, -1); } finally { [this.prj, this.v, this.hot] = old; } }
  }

  // ------------------------------------------------------------ etkileşim
  /** Tuvali fareye/parmağa bağlar: sürükle = döndür, tekerlek/iki parmak = yakınlaştır, dokun = parça/proje. */
  bind(c, { rotate = false } = {}) {
    let s = null, pinch = 0; const pts = new Map(), scale = () => c.width / Math.max(1, c.clientWidth);
    c.addEventListener("pointerdown", (e) => { if (e.button) return; pts.set(e.pointerId, e); s = { x: e.clientX, y: e.clientY, m: 0, yaw: this.user.yaw, pitch: this.user.pitch }; if (rotate) { c.setPointerCapture?.(e.pointerId); } });
    c.addEventListener("pointermove", (e) => {
      if (!s) return; pts.set(e.pointerId, e); const dx = e.clientX - s.x, dy = e.clientY - s.y; s.m = Math.max(s.m, Math.hypot(dx, dy)); if (!rotate || !this.sc) return;
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) this.user.zoom = clamp(this.user.zoom * (d / pinch), 0.5, 5); pinch = d; this.touch(); return; }
      if (s.m > 5) { this.drag = true; this.touch(); this.user.yaw = s.yaw - dx * 0.008; this.user.pitch = clamp(s.pitch + dy * 0.006, -1.4, 1.2); }
    });
    const end = (e) => { pts.delete(e.pointerId); pinch = 0; if (!s) return; const tap = s.m < 6 && e.type === "pointerup"; if (!pts.size) { s = null; this.drag = false; } if (!tap) return; const r = c.getBoundingClientRect(), k = scale(), x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k, h = (this.hits.get(c) || []).find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h); if (h && h.act(x, y) !== false) this.sound("click"); };
    c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
    if (rotate) { c.addEventListener("wheel", (e) => { if (!this.sc) return; e.preventDefault(); this.user.zoom = clamp(this.user.zoom * Math.exp(-e.deltaY * 0.0012), 0.5, 5); this.touch(); }, { passive: false }); c.addEventListener("dblclick", () => this.cmd("reset")); c.style.touchAction = "none"; }
  }
  touch() { this.manual ||= {}; this.hold = Math.max(this.hold, 25); }
}

// ----------------------------------------------------------------- kod satırı (tuval)
const TOK = /(\/\/.*$|#(?!include|define|if|endif|pragma).*$|\/\*.*?\*\/|<!--.*?-->)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(\d+(?:\.\d+)?|0x[0-9a-f]+)\b|([A-Za-z_]\w*)/gi;
const KW = /^(def|class|return|import|from|as|if|elif|else|for|while|try|except|finally|with|lambda|yield|async|await|void|int|float|bool|char|const|let|var|function|new|this|self|public|private|static|struct|include|define|true|false|True|False|None|null|undefined|print|String|byte|long|unsigned|switch|case|break|continue|export|default|in|of|not|and|or)$/;
/** Bir kod satırını renkli yazar (cw: karakter genişliği, max: sığan karakter). */
export function codeLine(g, line, x, y, cw, max = 200) {
  const s = String(line).replace(/\t/g, "  ").slice(0, Math.max(0, Math.floor(max))); let last = 0;
  const put = (t, at, c) => { if (!t) return; g.fillStyle = c; g.fillText(t, x + at * cw, y); };
  s.replace(TOK, (m, com, str, num, word, idx) => { put(s.slice(last, idx), last, "rgba(170,194,200,.85)"); put(m, idx, com ? "rgba(98,130,132,.95)" : str ? "#d9b37a" : num ? "#8fd0a6" : KW.test(word) ? "#9fd4e2" : "rgba(214,228,232,.95)"); last = idx + m.length; return m; });
  put(s.slice(last), last, "rgba(170,194,200,.85)");
}
