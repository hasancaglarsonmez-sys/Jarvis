// Jarvis OS proje tezgâhı: Jarvis'le yapılan projeler filmdeki gibi ekranda kurulur, taranır, patlatılır ve render alınır.
//  - PROJE: büyük teknik çizim (devre, 3D model ya da birbirine kablolu kod pencereleri)
//  - PARÇALAR: patlatılmış parça listesi · GÖRÜNÜŞLER: üst/ön/yan · PROJELER: kablolarla bağlı proje duvarı
// Her şey sesle yönetilir (cmd): "projeyi parçalara ayır", "render al", "servoyu göster", "sonraki proje"…
// Çizilen her parça, bacak ve kablo projenin kendi dosyalarından gelir.

import { engine, engineNow, projector, fitCam, subScene, build2, wire2d } from "./os-render.js";
import { loadProject, sampleProject, findProject, projectFromArgs, kindOf, KIND } from "./os-projects.js";
import { layoutGraph } from "./panel-spec.js";
import { TAU, COND, MONO, INK, clamp, lerp, eyeMark, ruler, segBar, infoBand } from "./os-draw.js";

const up = (s) => String(s ?? "").toLocaleUpperCase("tr");
const ease = (t) => t * t * (3 - 2 * t);
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const fold = (s) => String(s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, " ").trim();
const POWER = /^(gnd|vcc|vdd|v\+|v-|vin|vbus|[35]v|3v3|3\.3v)(\.\d+)?$/i;
const PHASES = { build: ["KURULUYOR", 4.6], line: ["ÇİZİM", 12], burst: ["PATLATILMIŞ", 13], real: ["RENDER", 11], rest: ["ÇİZİM", 7] };
const NEXT = { build: "line", line: "burst", burst: "real", real: "rest", rest: "line" };
export const BENCH_TOOLS = { arduino_project: "DEVRE KURULUYOR", create_project: "YAZILIM YAZILIYOR", design_3d: "3D TASARLANIYOR", make_3d_model: "3D TASARLANIYOR", arduino_compile: "DERLENİYOR", arduino_upload: "KARTA YÜKLENİYOR", simulate_project: "SİMÜLASYON", micropython_run: "KARTTA ÇALIŞIYOR", pi_python: "PI'DE ÇALIŞIYOR", run_code: "KOD ÇALIŞIYOR" };

export class Bench {
  /** projects(): liste · read(p, f): dosya metni · onChange(b, why) · sound(ad) */
  constructor({ projects, read, onChange = () => {}, sound = () => {} }) {
    Object.assign(this, { projects, read, onChange, sound });
    this.list = []; this.i = -1; this.prj = null; this.sc = null; this.key = 0;
    this.phase = "build"; this.t = 0; this.time = 0; this.manual = null; this.hold = 0; this.work = null; this.auto = true; this.laps = 0;
    this.v = { build: 0, wire: 0, ex: 0, real: 0, yaw: 0.6, pitch: 0.44, zoom: 1 };
    this.user = { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 };
    this.hot = null; this.cache = new Map(); this.thumbs = new Map(); this.fits = new Map(); this.hits = new WeakMap(); this.jobs = []; this.loading = 0;
  }
  get kind() { return this.prj?.kind || ""; }
  get label() { return this.work ? this.work.label : PHASES[this.phase][0]; }

  // ------------------------------------------------------------ projeler
  /** Listeyi tazeler. prefer: yol/ad (yeni yapılan proje) → onu seçer. */
  async refresh(prefer = "", { quiet = false } = {}) {
    let list = [];
    try { list = (await this.projects()) || []; } catch { list = this.list; }
    list = list.filter((p) => (p.files || []).length && p.path !== "(kök)");
    const sig = (p) => p.path + "|" + (p.files || []).length, old = new Map(this.list.map((p) => [p.path, sig(p)]));
    const fresh = this.list.length || prefer ? list.find((p) => old.get(p.path) !== sig(p)) : null, cur = this.list[this.i]?.path;
    this.list = list;
    let i = prefer ? findProject(list, prefer) : -1;
    if (i < 0 && prefer) i = list.findIndex((p) => String(prefer).includes(p.path) || p.path.endsWith(String(prefer)));
    if (i < 0 && fresh && this.i >= 0) i = list.indexOf(fresh);
    if (prefer || fresh) for (const p of [list[i], fresh]) if (p) this.forget(p.path);
    if (i >= 0) return this.select(i, { fresh: !quiet });
    i = list.findIndex((p) => p.path === cur);
    if (i >= 0) { this.i = i; this.onChange(this, "list"); return; }
    return this.select(list.length ? 0 : -1);
  }
  forget(id) { const c = this.cache.get(id); if (c && c.prj !== this.prj) c.sc?.dispose?.(); this.cache.delete(id); for (const k of [...this.thumbs.keys()]) if (k.startsWith(id + "|")) this.thumbs.delete(k); }
  async load(p) {
    if (!p) return { prj: sampleProject(), sc: null };
    const c = this.cache.get(p.path); if (c) { this.cache.delete(p.path); this.cache.set(p.path, c); return c; }
    const prj = await loadProject(p, (f) => this.read(p, f)), out = { prj, sc: null };
    this.cache.set(p.path, out);
    for (const [k, v] of this.cache) { if (this.cache.size <= 5) break; if (v.prj !== this.prj && v !== out) { v.sc?.dispose?.(); this.cache.delete(k); } }
    return out;
  }
  async scene(c) {
    if (c.sc || !(c.prj.circuit || c.prj.spec)) return c.sc;
    const e = await engine();
    try { c.sc = e ? e.build(c.prj) : build2(c.prj); } catch (err) { console.warn("Proje sahnesi kurulamadı:", c.prj.name, err); c.sc = null; try { c.sc = build2(c.prj); } catch { /* yalnız yazılı gösterilir */ } }
    return c.sc;
  }
  async select(i, { fresh = true, by = "" } = {}) {
    const p = this.list[i] || null, n = ++this.loading;
    const c = await this.load(p); await this.scene(c);
    if (n !== this.loading) return;   // bu arada başka proje seçildi
    this.show(c, p ? i : -1, { fresh, by });
    return this.prj;
  }
  show(c, i, { fresh = true, by = "" } = {}) {
    const old = this.draftC; if (old && old !== c) { old.sc?.dispose?.(); this.draftC = null; }
    this.i = i; this.prj = c.prj; this.sc = c.sc; this.key++; this.fits.clear(); this.hot = null; this.laps = 0;
    this.user = { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 }; this.manual = null; this.hold = by ? 60 : 0;
    if (fresh) { this.go("build"); Object.assign(this.v, { build: 0, wire: 0, ex: 0, real: 0 }); this.sound("build"); } else this.go("line");
    this.onChange(this, "project");
  }
  /** Hazır proje nesnesini gösterir (2. monitör ana pencereden alır). */
  async adopt(prj, o = {}) { const n = ++this.loading, c = { prj, sc: null }; await this.scene(c); if (n !== this.loading) return; const old = this.held; this.held = c; this.show(c, o.i ?? -1, o); if (old) old.sc?.dispose?.(); }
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
  /** Simülasyon sürerken enerjili kart pinleri: [{ pin, hot }] (null: kapat). O pinlerin kabloları parlar. */
  livePins(list) { this.pins = list ? new Set(list.filter((p) => p.hot).map((p) => String(p.pin).replace(/^D(?=\d)/i, ""))) : null; }
  async endWork(ok = true, made = "") {
    const w = this.work; this.work = null; if (!w) return;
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
    if (!["next", "prev", "show", "open", "list"].includes(a)) this.onCmd?.(a, arg);   // 2. monitördeki sahne de aynısını yapar
    if (a === "explode") { man({ ex: 1 }); return say("Parçalarına ayırıyorum."); }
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
    if (a === "reset") { this.manual = null; this.hold = 0; this.hot = null; this.user = { yaw: 0, pitch: 0, zoom: 1, spin: false, focus: 0 }; this.go("line"); return say("Görünümü sıfırladım."); }
    if (a === "list") { if (!this.list.length) await this.refresh(); return say(this.list.length ? `${this.list.length} proje var: ${this.list.slice(0, 6).map((p) => p.name).join(", ")}.` : "Henüz kayıtlı proje yok, efendim.", !!this.list.length); }
    return say("Bu komutu tanımadım, efendim.", false);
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
  findPart(q) {
    const f = fold(q).split(" ").filter((w) => w.length > 1), sc = this.sc; if (!f.length) return null;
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
    const w = this.work, busyBuild = w && this.prj?.draft;
    if (!this.manual && !calm) {
      if (this.phase === "build" ? this.t > PHASES.build[1] : !w && this.t > PHASES[this.phase][1]) {
        if (this.phase === "rest" && ++this.laps >= 1 && this.auto && this.list.length > 1 && !this.hold) { this.laps = 0; this.select((this.i + 1) % this.list.length); }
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
    const [by, bp] = M.view || [0.6, 0.44], sway = calm || M.still || M.view || this.drag ? 0 : 1;
    near("yaw", by + Math.sin(time * 0.17) * 0.42 * sway + u.yaw, u.spin || this.drag ? 14 : 3); near("pitch", clamp(bp + Math.sin(time * 0.11) * 0.06 * sway + u.pitch, -1.5, 1.5), 4); near("zoom", u.zoom * (u.focus ? 1.9 : 1), 3);
    // patlatılmışken parçalar sırayla vurgulanır
    if (!M.ex && !this.manual && this.sc && ph === "burst" && !w) { const n = this.sc.groups.length > 1 ? this.sc.groups.length : Math.min(12, this.sc.parts.length), k = Math.floor((this.t - 1.6) / 1.5); this.hot = k >= 0 && k < n ? (this.sc.groups.length > 1 ? { group: k } : { part: k }) : null; }
    else if (!this.manual && ph !== "burst") this.hot = null;
  }
  /** Bekleyen küçük resimler: karede en çok bir iş. */
  pump() { const j = this.jobs.shift(); if (j) { try { j(); } catch (e) { console.warn("küçük resim:", e); } } }

  // ============================================================ ÇİZİMLER
  cam(W, H, box, ex) {
    const sc = this.sc, v = this.v, wide = this.user.spin || Math.abs(this.user.yaw) > 0.4 || !!this.manual?.view, k = `${this.key}|${W}x${H}|${box.map(Math.round)}|${wide}`;
    let f = this.fits.get(k);
    if (!f) { const ys = wide ? [0, 0.8, 1.57, 2.36] : [0.18, 0.6, 1.02], base = { yaw: 0.6, pitch: this.manual?.view ? 0.6 : 0.44, fov: 22 }; f = [0, 1].map((e) => fitCam(sc, base, W, H, box, e, ys)); if (this.fits.size > 6) this.fits.clear(); this.fits.set(k, f); }
    const c = sc.center(ex), foc = this.user.focus && this.hot ? this.focusPoint(ex) : null, kf = (this.kf = lerp(this.kf || 0, foc ? 0.85 : 0, 0.08));
    if (foc) this.lastFoc = foc;
    const t = this.lastFoc && kf > 0.01 ? c.map((x, i) => lerp(x, this.lastFoc[i], kf)) : c;
    return { yaw: v.yaw, pitch: v.pitch, fov: 22, dist: lerp(f[0].dist, f[1].dist, ex) / v.zoom, t, ox: lerp(lerp(f[0].ox, f[1].ox, ex), box[0] + box[2] / 2 - W / 2, kf), oy: lerp(lerp(f[0].oy, f[1].oy, ex), box[1] + box[3] / 2 - H / 2, kf) };
  }
  focusPoint(ex) {
    const h = this.hot, sc = this.sc, p = h.part != null ? sc.parts.find((q) => q.index === h.part) : null; if (p?.anchor) return p.anchor.map((v, i) => v + p.exp[i] * ex);
    const g = sc.groups.find((q) => q.group === h.group); return g ? [0, 1, 2].map((i) => (g.min[i] + g.max[i]) / 2 + g.exp[i] * ex) : null;
  }
  paint(g, W, H, cam, o) {
    const e = engineNow(), sc = o.sc || this.sc;
    if (sc.flat || !e || (sc.T && e.T !== sc.T)) { if (sc.flat) wire2d(g, sc, W, H, cam, o); return; }
    e.draw(sc, W, H, cam, o); e.blit(g, W, H);
  }

  /** Büyük proje çizimi. o: { compact } */
  main(g, W, H, dpr, { compact = false } = {}) {
    g.clearRect(0, 0, W, H); const p = this.prj; if (!p || W < 60 || H < 60) return;
    const v = this.v, T = this.time, bigUI = !compact && H > 430 * dpr, hd = (compact ? 15 : 18) * dpr, bh = bigUI ? 46 * dpr : 30 * dpr, y0 = hd + 3 * dpr, foot = (compact ? 13 : 15) * dpr;
    this.title(g, W, hd, dpr);
    // bantlar (filmdeki "Format / Output" kutuları): gerçek proje bilgileri
    const F = p.facts, half = Math.ceil(Math.min(4, F.length) / 2);
    infoBand(g, 0, y0, W / 2, bh, F.slice(0, half), dpr); infoBand(g, W / 2, y0, W / 2, bh, F.slice(half, 4), dpr, { align: 0.4 });
    const by = H - foot - (bigUI ? 74 : 40) * dpr, bb = (bigUI ? 58 : 27) * dpr;
    if (this.sc || p.kind === "kod") {
      const deg = Math.round((((v.yaw * 180) / Math.PI) % 360 + 360) % 360), eg = Math.round((v.pitch * 180) / Math.PI);
      g.fillStyle = "rgba(24,58,86,.42)"; g.beginPath(); g.arc(W * 0.5, lerp(y0 + bh, by, 0.52), Math.min(W, by - y0 - bh) * 0.4, 0, TAU); g.fill();
      if (this.sc) { infoBand(g, 0, by, W / 2, bb, bigUI ? [["GÖRÜNÜM", v.real > 0.5 ? "RENDER" : v.ex > 0.5 ? "PATLATILMIŞ" : "ÇİZGİ"], ["AÇI", `${deg}° / ${eg}°`]] : [["GÖRÜNÜM", v.real > 0.5 ? "RENDER" : v.ex > 0.5 ? "PATLATILMIŞ" : "ÇİZGİ"]], dpr, { color: "26,64,92", alpha: 0.66 }); infoBand(g, W / 2, by, W / 2, bb, bigUI ? [[this.prj.circuit ? "KART ÖLÇÜSÜ" : "ÖLÇÜ", this.dims()], ["PROJE", this.list.length ? `${this.i + 1} / ${this.list.length}` : p.sample ? "ÖRNEK" : "YENİ"]] : [["ÖLÇÜ", this.dims()]], dpr, { color: "26,64,92", alpha: 0.66, align: 0.4 }); }
    }
    const top = y0 + bh * 0.62, bot = H - foot - 9 * dpr, side = compact ? 10 * dpr : clamp(W * 0.125, 44 * dpr, 112 * dpr);
    if (!this.sc) { this.files(g, 0, y0 + bh + 6 * dpr, W, by + bb - y0 - bh - 6 * dpr, dpr, W, H); this.foot(g, W, H, foot, dpr); return; }
    const box = [side, top, W - side * 2, bot - top], ex = ease(clamp(v.ex, 0, 1)), cam = this.cam(W, H, box, ex);
    const o = { ex, build: v.build, wire: v.wire, time: T, hot: this.hot, px: 1.15 * dpr, dpr };
    this.camera = cam;
    if (v.real < 1) this.paint(g, W, H, cam, { ...o, mode: "line" });
    // render: çizim aşamasında gezen tarama bandı, render aşamasında soldan sağa silme
    const scan = !still() && (this.phase === "line" || this.phase === "rest" || (this.phase === "build" && v.build >= 1)) && v.real === 0 && !this.manual && !this.work;
    if (v.real > 0 || scan) {
      const R = v.real > 0 ? [0, 0, W * ease(v.real), H] : (() => { const u = (this.t * 0.115) % 1, hh = (bot - top) * 0.24; return [0, top - hh + (bot - top + hh) * u, W, hh]; })();
      const c = (this.buf ||= document.createElement("canvas")); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const q = c.getContext("2d"); q.clearRect(0, 0, W, H); this.paint(q, W, H, cam, { ...o, mode: "real" });
      const [x, y, w, h] = R, y1 = Math.max(top, y), y2 = Math.min(bot, y + h), sy = v.real > 0 ? 0 : y1, sh = v.real > 0 ? H : Math.max(0, y2 - y1);
      if (w > 1 && sh > 1) {
        g.save(); g.beginPath(); g.rect(x, sy, w, sh); g.clip(); if (v.real > 0) { g.clearRect(x, top, w, bot - top); this.backdrop(g, W, y0, bh, by, bb, dpr); } else { g.globalAlpha = 0.9; }
        g.drawImage(c, 0, 0); g.restore();
        g.strokeStyle = "rgba(236,246,249,.8)"; g.lineWidth = dpr; g.beginPath();
        if (v.real > 0) { if (v.real < 1) { g.moveTo(w, top); g.lineTo(w, bot); } } else { for (const yy of [y1, y2]) if (yy > top && yy < bot) { g.moveTo(side * 0.5, yy); g.lineTo(W - side * 0.5, yy); } }
        g.stroke();
        if (v.real < 1) { g.fillStyle = "#fff"; g.font = `700 ${Math.round(9 * dpr)}px ${COND}`; g.textAlign = v.real > 0 && w > W * 0.8 ? "right" : "left"; g.fillText(v.real > 0 ? ` RENDER %${Math.round(v.real * 100)} ` : "RENDER ÖNİZLEME", v.real > 0 ? w : side * 0.5, v.real > 0 ? bot - 5 * dpr : y1 + 11 * dpr); g.textAlign = "left"; }
      }
    }
    if (this.pins?.size) this.livewires(g, W, H, dpr, cam, ex);
    this.labels(g, W, H, dpr, cam, ex, side, [top + (bigUI ? 24 : 12) * dpr, bot - (bigUI ? 40 : 26) * dpr], compact);
    if (bigUI && W > 420 * dpr) this.scale(g, W, H, dpr, cam, y0 + bh + 14 * dpr, by - 12 * dpr);
    this.foot(g, W, H, foot, dpr);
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
  backdrop(g, W, y0, bh, by, bb, dpr) { g.fillStyle = `rgba(${INK.band},.5)`; g.fillRect(0, y0 + bh * 0.62, W, bh * 0.38); g.fillStyle = "rgba(24,58,86,.42)"; g.beginPath(); g.arc(W * 0.5, lerp(y0 + bh, by, 0.52), Math.min(W, by - y0 - bh) * 0.4, 0, TAU); g.fill(); g.fillStyle = "rgba(26,64,92,.66)"; g.fillRect(0, by, W, bb); }
  /** Gerçek ölçü: 3D modelde model, devrede kart (küçük parçalar görünsün diye büyütülür, onların ölçüsü yazılmaz). */
  dims() { const sc = this.sc; if (!sc) return "—"; const c = this.prj.circuit; return (c ? c.layout.items[0].size.filter((_, i) => i !== 1) : this.prj.dims || sc.size.map((v) => v / sc.unit)).map((v) => Math.round(v)).join("×") + " mm"; }
  title(g, W, h, dpr) {
    const p = this.prj; g.fillStyle = "rgba(20,58,72,.95)"; g.fillRect(0, 0, W, h); g.fillStyle = "rgba(188,224,230,.9)"; g.fillRect(0, h, W, dpr);
    const t = `${up(p.name)}`, fs = Math.round(h * 0.6); g.textBaseline = "middle"; g.textAlign = "center"; g.fillStyle = "#eef7f9"; g.font = `700 ${fs}px ${COND}`; g.fillText(t, W / 2, h / 2 + dpr * 0.5, W * 0.6);
    const tw = Math.min(W * 0.6, g.measureText(t).width); g.font = `600 ${Math.round(fs * 0.72)}px ${COND}`; g.fillStyle = "rgba(180,214,220,.9)";
    g.textAlign = "left"; g.fillText(this.i >= 0 ? `PRJ-${String(this.i + 1).padStart(2, "0")}` : p.sample ? "ÖRNEK" : "YENİ", 7 * dpr, h / 2 + dpr * 0.5); if (W / 2 + tw / 2 + 80 * dpr < W) g.fillText(` / ${up(p.kindName)}`, W / 2 + tw / 2 + 3 * dpr, h / 2 + dpr * 0.5);
    g.textAlign = "right"; g.fillStyle = this.work ? "#ffd58a" : "rgba(200,232,238,.95)"; g.fillText(this.label, W - 7 * dpr, h / 2 + dpr * 0.5); g.textAlign = "left"; g.textBaseline = "alphabetic";
  }
  foot(g, W, H, h, dpr) {
    const w = this.work, f = w ? w.f : this.done && this.time < this.done ? 1 : this.manual ? clamp(this.hold / 90, 0, 1) : this.phase === "build" ? this.v.build * 0.6 + this.v.wire * 0.4 : clamp(this.t / PHASES[this.phase][1], 0, 1);
    segBar(g, 0, H - h + 3 * dpr, W, h - 5 * dpr, f, this.time, { label: w ? "İŞLENİYOR" : this.done && this.time < this.done ? "TAMAM" : up(this.manual ? "SESLİ KOMUT" : this.label), dpr });
  }
  /** Sol cetvel: gerçek mm ölçeği (hedef düzleminde). */
  scale(g, W, H, dpr, cam, y0, y1) {
    const k = (H / 2) / Math.tan((cam.fov * Math.PI) / 360) / cam.dist, mm = (y1 - y0) / k / this.sc.unit, st = [0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => mm / s < 95) || 100;
    const step = Math.max(1, st), hi = Math.floor(mm / (step * 5)) * step * 5; if (hi < step * 5) return;
    ruler(g, 34 * dpr, y1 - (hi / mm) * (y1 - y0), y1, dpr, { hi, lo: 0, step, side: -1, mark: hi * (0.5 + 0.5 * Math.sin(this.time * 0.23)), unit: " mm" });
  }
  /** Parça etiketleri: gerçek adlar + kullandığı pinler / ölçüler. */
  labels(g, W, H, dpr, cam, ex, side, [ya, yb], compact) {
    const sc = this.sc, v = this.v, fade = clamp((v.wire - 0.55) / 0.35, 0, 1); if (fade <= 0) return;
    const pr = projector(cam, W, H), many = sc.groups.length > 1;
    let list = many ? sc.groups.map((q) => ({ hot: { group: q.group }, name: q.name + (q.value ? ` ${q.value}` : ""), sub: q.board ? "" : this.linksOf(q.id), p: [0, 1, 2].map((i) => (i === 1 ? q.max[1] * 0.8 + q.min[1] * 0.2 : (q.min[i] + q.max[i]) / 2) + q.exp[i] * ex) })) : sc.parts.filter((q) => q.anchor).map((q) => ({ hot: { part: q.index }, name: q.label || q.name, sub: q.size ? q.size.map((s) => Math.round(s / sc.unit)).join("×") + " mm" : "", lab: !!q.label, p: q.anchor.map((a, i) => a + q.exp[i] * ex) }));
    if (!many) list = list.sort((a, b) => b.lab - a.lab).slice(0, 12);
    const isHot = (q) => this.hot && (this.hot.part != null ? this.hot.part === q.hot.part : this.hot.group === q.hot.group), max = Math.max(2, Math.floor((yb - ya) / ((compact ? 27 : 33) * dpr)));
    for (const q of list) { [q.x, q.y] = pr(q.p); q.on = isHot(q); }
    const cx = W / 2 + (cam.ox || 0); list.sort((a, b) => b.on - a.on || Math.abs(b.x - cx) - Math.abs(a.x - cx)); if (compact) list = list.slice(0, 6);
    const L = [], R = []; for (const q of list) { const s = q.x < cx ? L : R, o = s === L ? R : L; (s.length < max ? s : o.length < max ? o : []).push(q); }
    const hits = [];
    for (const [arr, sd] of [[L, -1], [R, 1]]) {
      arr.sort((a, b) => a.y - b.y); const gap = Math.min((compact ? 27 : 34) * dpr, (yb - ya) / Math.max(1, arr.length));
      let y = ya; const ys = arr.map((q, i) => (y = Math.max(y, clamp(q.y - 26 * dpr, ya, yb - (arr.length - 1 - i) * gap)))).map((yy, i, all) => { if (i && yy < all[i - 1] + gap) all[i] = all[i - 1] + gap; return all[i]; });
      arr.forEach((q, i) => {
        const tx = sd < 0 ? Math.max(8 * dpr, side * 0.1 + (this.sc && !compact && W > 420 * dpr ? 46 * dpr : 0)) : W - Math.max(8 * dpr, side * 0.1), ty = Math.min(ys[i], yb + 14 * dpr), fs = (compact ? 9 : 10.5) * dpr;
        g.save(); g.globalAlpha = fade * (this.hot && !q.on ? 0.42 : 1); g.font = `700 ${Math.round(fs)}px ${COND}`; const nm = up(q.name).slice(0, 26), tw = Math.min(W * 0.32, g.measureText(nm).width), ax = tx - sd * tw - sd * 7 * dpr;
        g.strokeStyle = q.on ? "rgba(255,212,130,.95)" : "rgba(206,226,232,.5)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(ax - sd * 14 * dpr, ty - fs * 0.35); g.lineTo(ax, ty - fs * 0.35); g.stroke();
        g.fillStyle = q.on ? "#ffd98f" : "#fff"; g.beginPath(); g.arc(q.x, q.y, (q.on ? 4.2 : 2.7) * dpr, 0, TAU); g.fill(); if (q.on) { g.strokeStyle = "rgba(255,217,143,.6)"; g.beginPath(); g.arc(q.x, q.y, (7 + 3 * Math.sin(this.time * 5)) * dpr, 0, TAU); g.stroke(); }
        g.textAlign = sd < 0 ? "left" : "right"; g.fillStyle = q.on ? "#ffe6b8" : "rgba(240,247,250,.95)"; g.fillText(nm, tx, ty, W * 0.32); if (q.sub) { g.font = `600 ${Math.round(fs * 0.86)}px ${MONO}`; g.fillStyle = "rgba(127,190,202,.95)"; g.fillText(q.sub.slice(0, 26), tx, ty + fs * 1.05, W * 0.3); }
        g.restore(); hits.push({ x: Math.min(tx, tx - sd * tw), y: ty - fs * 1.2, w: tw, h: fs * 2.6, act: () => this.cmd("part", q.name) });
      });
    }
    this.hits.set(g.canvas, hits);
  }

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
  thumb(key, W, H, draw) {
    const k = `${key}|${W}x${H}`, t = this.thumbs.get(k); if (t) return t.c;
    if (!this.pending) this.pending = new Set(); if (this.pending.has(k)) return null; this.pending.add(k);
    this.jobs.push(() => { this.pending.delete(k); const c = document.createElement("canvas"); c.width = W; c.height = H; if (draw(c.getContext("2d")) === false) return; if (this.thumbs.size > 160) for (const q of [...this.thumbs.keys()].slice(0, 60)) this.thumbs.delete(q); this.thumbs.set(k, { c }); });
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

  // ----------------------------------------------------------- GÖRÜNÜŞLER
  views(g, W, H, dpr) {
    g.clearRect(0, 0, W, H); const sc = this.sc; if (!sc) { if (this.prj) this.chart(g, W, H, dpr); return; }
    const wide = W > H * 1.25, V = [["ÜST", 0, 1.5698], ["ÖN", 0, 0], ["YAN", 1.5708, 0]], n = 3, cw = wide ? W / n : W, ch = wide ? H : H / n, id = (this.prj.id || this.prj.name) + "|" + this.key, u = sc.unit, S = sc.size.map((v) => v / u);
    V.forEach(([nm, yaw, pitch], i) => {
      const x = wide ? i * cw : 0, y = wide ? 0 : i * ch, pad = 20 * dpr, w = Math.round(cw - 8 * dpr), h = Math.round(ch - 8 * dpr), X = x + 4 * dpr, Y = y + 4 * dpr; g.fillStyle = "rgba(9,18,25,.85)"; g.fillRect(X, Y, w, h); g.strokeStyle = `rgba(${INK.teal},.35)`; g.lineWidth = dpr; g.strokeRect(X + 0.5, Y + 0.5, w - 1, h - 1);
      g.fillStyle = "rgba(24,58,86,.6)"; g.fillRect(X, Y + h * 0.58, w, h * 0.3); g.beginPath(); g.arc(X + w * 0.54, Y + h * 0.5, Math.min(w, h) * 0.36, 0, TAU); g.fill();
      const c = this.thumb(`${id}|v${i}`, w, h, (q) => { if (this.key + "" !== id.split("|").pop()) return false; const cam = { yaw, pitch, fov: 6, t: sc.center(0) }; Object.assign(cam, fitCam(sc, cam, w, h, [pad, pad, w - pad * 2, h - pad * 2])); this.paint(q, w, h, cam, { mode: "line", px: 1.05 * dpr, dpr, clean: true }); }); if (c) g.drawImage(c, X, Y);
      const sy = Y + ((this.time * 0.13 + i * 0.33) % 1) * h; g.fillStyle = "rgba(190,226,234,.5)"; g.fillRect(X, sy, w, dpr);
      g.font = `700 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "#eef7f9"; g.fillText(nm, X + 6 * dpr, Y + 13 * dpr); g.font = `600 ${Math.round(8.5 * dpr)}px ${MONO}`; g.fillStyle = "rgba(150,204,214,.95)"; g.textAlign = "right"; const d = [[S[0], S[2]], [S[0], S[1]], [S[2], S[1]]][i]; if (!this.prj.circuit) g.fillText(d.map((v) => Math.round(v)).join(" × ") + " mm", X + w - 6 * dpr, Y + h - 6 * dpr); g.textAlign = "left"; eyeMark(g, X + w - 11 * dpr, Y + 11 * dpr, 3.6 * dpr, dpr);
    });
  }
  /** Kod projesinde görünüş yerine: dosya başına satır sayısı. */
  chart(g, W, H, dpr) {
    const c = [...this.prj.code].map((q) => [q.name.split("/").pop(), q.text.split("\n").length]).sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, Math.floor(H / (24 * dpr)))), m = Math.max(1, ...c.map((q) => q[1])), rh = Math.min(30 * dpr, H / Math.max(1, c.length));
    c.forEach(([n, v], i) => { const y = i * rh + 4 * dpr; g.font = `600 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(226,240,244,.95)"; g.fillText(n, 6 * dpr, y + 9 * dpr, W * 0.7); g.textAlign = "right"; g.fillText(v + " satır", W - 6 * dpr, y + 9 * dpr); g.textAlign = "left"; g.fillStyle = "rgba(24,58,78,.95)"; g.fillRect(6 * dpr, y + 13 * dpr, W - 12 * dpr, 4 * dpr); g.fillStyle = "rgba(236,244,247,.92)"; g.fillRect(6 * dpr, y + 13 * dpr, (W - 12 * dpr) * (v / m), 4 * dpr); });
  }

  // ------------------------------------------------------------- PROJELER
  gallery(g, W, H, dpr) {
    g.clearRect(0, 0, W, H); const L = this.list, n = Math.min(L.length, 24); g.textBaseline = "alphabetic";
    if (!n) { g.textAlign = "center"; g.fillStyle = "rgba(226,240,244,.95)"; g.font = `700 ${Math.round(17 * dpr)}px ${COND}`; g.fillText("HENÜZ PROJE YOK", W / 2, H / 2 - 6 * dpr); g.font = `600 ${Math.round(11.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,190,202,.95)"; g.fillText("“JARVİS, BANA BİR MESAFE RADARI YAP” DEYİN", W / 2, H / 2 + 16 * dpr, W * 0.92); g.textAlign = "left"; return; }
    let cols = 1, best = 0; for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c), s = Math.min(W / c / 1.45, (H - 46 * dpr) / r); if (s > best) { best = s; cols = c; } }
    const rows = Math.ceil(n / cols), gw = W / cols, gh = (H - 46 * dpr) / rows, cw = Math.round(Math.min(gw * 0.84, gh * 1.5)), ch = Math.round(Math.min(gh * 0.8, cw * 0.8)), hub = [W / 2, H - 14 * dpr], T = this.time, hits = [];
    const at = (i) => { const r = Math.floor(i / cols), k = i % cols, inRow = r === rows - 1 ? n - r * cols : cols; return [(k + (cols - inRow) / 2 + 0.5) * gw - cw / 2, (r + 0.5) * gh - ch / 2]; };
    for (let i = 0; i < n; i++) {   // kablolar: merkezden her projeye
      const [x, y] = at(i), a = [x + cw / 2, y + ch + 7 * dpr], on = i === this.i, dx = (a[0] - hub[0]) * 0.5; g.strokeStyle = on ? "rgba(240,248,250,.95)" : "rgba(140,178,188,.5)"; g.lineWidth = (on ? 1.8 : 1.05) * dpr; g.beginPath(); g.moveTo(...hub); g.bezierCurveTo(hub[0] + dx * 0.3, hub[1] - 40 * dpr, a[0], a[1] + 60 * dpr, a[0], a[1]); g.stroke();
      const t = (T * 0.22 + i * 0.29) % 1, u = 1 - t, m = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; g.fillStyle = on ? "#fff" : "rgba(180,216,224,.8)"; g.beginPath(); g.arc(m[0] * hub[0] + m[1] * (hub[0] + dx * 0.3) + (m[2] + m[3]) * a[0], m[0] * hub[1] + m[1] * (hub[1] - 40 * dpr) + m[2] * (a[1] + 60 * dpr) + m[3] * a[1], (on ? 2.6 : 1.8) * dpr, 0, TAU); g.fill();
      g.strokeStyle = "rgba(220,236,240,.6)"; g.lineWidth = dpr; for (let q = -2; q <= 2; q++) { g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(a[0] + q * 3 * dpr, a[1] - 3 * dpr, a[0] + q * 6 * dpr, a[1] - 6 * dpr); g.stroke(); }
    }
    g.fillStyle = "rgba(20,58,72,.98)"; g.fillRect(hub[0] - 62 * dpr, hub[1] - 9 * dpr, 124 * dpr, 18 * dpr); g.strokeStyle = "rgba(210,234,240,.8)"; g.strokeRect(hub[0] - 62 * dpr + 0.5, hub[1] - 9 * dpr + 0.5, 124 * dpr, 18 * dpr); g.fillStyle = "#f2f9fb"; g.font = `700 ${Math.round(11 * dpr)}px ${COND}`; g.textAlign = "center"; g.fillText(`JARVIS · ${L.length} PROJE`, hub[0], hub[1] + 4 * dpr); g.textAlign = "left";
    for (let i = 0; i < n; i++) {
      const p = L[i], [x, y] = at(i), on = i === this.i, hh = Math.max(11 * dpr, ch * 0.1), id = p.path + "|" + (p.files || []).length;
      g.fillStyle = "rgba(7,13,18,.96)"; g.fillRect(x, y, cw, ch); g.fillStyle = "rgba(24,58,86,.4)"; g.fillRect(x, y + ch * 0.56, cw, ch * 0.3);
      const iw = cw, ih = Math.round(ch - hh - 8 * dpr), c = this.thumb(`${id}|g`, iw, ih, (q) => { this.miniature(p, q, iw, ih, dpr); }); if (c) g.drawImage(c, x, y + hh);
      else { g.fillStyle = "rgba(127,190,202,.7)"; g.font = `600 ${Math.round(9 * dpr)}px ${MONO}`; g.fillText("okunuyor…", x + 8 * dpr, y + ch / 2); }
      g.fillStyle = on ? "rgba(70,140,156,.98)" : "rgba(26,68,84,.98)"; g.fillRect(x, y, cw, hh); g.strokeStyle = on ? "rgba(236,247,250,.98)" : `rgba(${INK.teal},.6)`; g.lineWidth = (on ? 1.6 : 1) * dpr; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      g.font = `700 ${Math.round(hh * 0.66)}px ${COND}`; g.fillStyle = "#f2f9fb"; g.textBaseline = "middle"; g.fillText(`${i + 1}  ${up(p.name)}`, x + 5 * dpr, y + hh / 2 + dpr * 0.5, cw * 0.7); g.textAlign = "right"; g.font = `600 ${Math.round(hh * 0.52)}px ${COND}`; g.fillStyle = "rgba(205,232,238,.9)"; g.fillText(KIND[kindOf(p)] + (p.board ? " · " + up(p.board) : ""), x + cw - 5 * dpr, y + hh / 2 + dpr * 0.5, cw * 0.3); g.textAlign = "left"; g.textBaseline = "alphabetic";
      segBar(g, x, y + ch - 6 * dpr, cw, 4 * dpr, on ? 1 : 0.3, T, { dpr }); hits.push({ x, y, w: cw, h: ch, act: () => { this.select(i, { by: "user" }); this.onChange(this, "pick"); } });
    }
    this.hits.set(g.canvas, hits);
  }
  /** Galeri küçük resmi: proje okunur, sahne bir kez çizilir. */
  async miniature(p, q, w, h, dpr) {
    const c = await this.load(p); await this.scene(c);
    if (c.sc) { const s = c.sc, cam = { yaw: 0.6, pitch: 0.44, fov: 20, t: s.center(0) }; Object.assign(cam, fitCam(s, cam, w, h, [8 * dpr, 7 * dpr, w - 16 * dpr, h - 14 * dpr])); this.paint(q, w, h, cam, { sc: s, mode: "line", px: dpr, dpr, clean: true }); }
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
    const end = (e) => { pts.delete(e.pointerId); pinch = 0; if (!s) return; const tap = s.m < 6 && e.type === "pointerup"; if (!pts.size) { s = null; this.drag = false; } if (!tap) return; const r = c.getBoundingClientRect(), k = scale(), x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k, h = (this.hits.get(c) || []).find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h); if (h) { this.sound("click"); h.act(); } };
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
