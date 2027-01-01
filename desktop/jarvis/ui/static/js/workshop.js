import { animate, canvasFitter } from "./perf.js";
import { placeRect, MAX_PANELS } from "./panel-spec.js";
import { SNAP, MAX_RECT, DESKS, DESK_NAMES, snapZone, tileRects, unsnapRect, wrapDesk, collageRects, deskLayout, coverInsets, sceneRects, stageRects, formOf, splitOf } from "./os-layout.js";
import { SCENE_TR, sceneOf, setSceneMode } from "./os-scenes.js";
import { vitrine, front, tower, burst, anatomy, studio } from "./os-vitrin.js";
import { play, wireButtons } from "./sfx.js";
import { codeSource } from "./os-ambient.js";
import { voiceScene, cableLayer, neural, skillStats } from "./os-stage.js";
import { eventScene, orbScene, cellScene } from "./os-film.js";
import { radarWin, chainWin, curveWin, earthWin, netWindow } from "./os-sol.js";
import { dalSahne } from "./os-dal.js";
import { Pano } from "./dal/pano.js";
import { dayWin, jobWin, cmdWin, tableWin, histWin, waveWin, ringWin, dictWin } from "./os-sag.js";
import { ground, topBand, steps } from "./os-zemin.js";
import { RIM, frameA, frameB, frameC, frameR, frameD, frameW, frameM, frameH } from "./os-cerceve.js";
import { dayNow } from "./os-kare.js";
import { light } from "./os-bloom.js";
import { codeWindow, dirWindow, logHtml, execCli, diagnose, cmdLine, codeFromArgs, fencedCode } from "./os-code.js";
import { toolLabel } from "./os-director.js";
// JARVIS OS (atölye): tam ekran, işletim sistemi gibi çok pencereli film monitörü arayüzü. Özgün tasarım.
// - Ortada yapılan projelerin canlı teknik çizimi; çevresinde sohbet, ses, terminal, kod, işlem ve bağlantı pencereleri.
// - 4 masaüstü: ANA · PROJE ATÖLYESİ · PROJELER · VERİ. Alt görev çubuğu, başlat menüsü, bildirim merkezi, 2. monitör.
// - Harita, navigasyon, 3D, kimya, fizik, simülatör gibi uygulamalar ekranı kaplamaz; pencerede açılır.
// - Jarvis panelleri kendisi açar (os-director.js): en az şey örtecek yere yerleşir, kabloyla kaynağına bağlanır,
//   iş bitince toplanır. Sohbetin üstüne hiçbir pencere gelmez.
// - Bütün değerler gerçektir: araç çağrıları, süreler, ölçümler, proje dosyaları.

const LAYOUT_KEY = "jarvis.ws.layout.v10";   // v10: iki ekranın düz kayıtları, pencere pencere
const GLASS_KEY = "jarvis.os.glass"; // pencere saydamlığı: 0 (yok) … 4 (çok), varsayılan 2
export const GLASS = ["KAPALI", "AZ", "ORTA", "ÇOK", "EN ÇOK"];
const ON_KEY = "jarvis.os.on";   // yeni anahtar: eski atölyeyi kapatmış olanlar da Jarvis OS ile açılır
const VD_KEY = "jarvis.os.desk"; // açık sanal masaüstü (1..4)
const ORB_KEY = "jarvis.os.orb"; // küre: "auto" (arada sırada) | "on" (hep) | "off"
export const orbMode = (m) => { try { if (m) localStorage.setItem(ORB_KEY, m); return localStorage.getItem(ORB_KEY) || "auto"; } catch { return "auto"; } };
const HOURS_KEY = "jarvis.os.hours"; // SAATLER: bugün saat saat mesaj, araç ve hata sayısı
const GLYPHS = "ABCDEFGHJKLMNPRSTUVYZ0123456789#%&*+<>/=";
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;
const DOCK_KEY = "jarvis.os.dock"; // görev çubuğu: "auto" (fare alttayken çıkar) | "pin" (hep açık)
export const dockMode = (m) => { try { if (m) localStorage.setItem(DOCK_KEY, m); return matchMedia("(hover: none)").matches ? "pin" : localStorage.getItem(DOCK_KEY) || "auto"; } catch { return "auto"; } };
/** Çerçeve ölçeği (--k): film monitöründeki kalınlıklar ekranın boyuyla büyür (1080p: 1.15, 1440p: 1.5). */
const chromeK = () => clamp(innerHeight / 940, 1, 1.6), BAR_H = 34, dockH = () => (dockMode() === "pin" ? BAR_H : 0), filmU = () => clamp(chromeK() * 0.68, 0.78, 1.1), topH = () => Math.round(86 * filmU() * (innerHeight >= 1300 ? 1 : innerHeight >= 900 ? 0.88 : 0.72)), stepH = () => (innerHeight >= 1300 ? Math.round(56 * filmU()) : innerHeight >= 900 ? 38 : innerHeight >= 700 ? 24 : 0);   // görev çubuğu ve üstündeki kademeli çubuklar
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STATE_LABEL = { idle: "HAZIR", listening: "DİNLİYOR", thinking: "DÜŞÜNÜYOR", speaking: "KONUŞUYOR", acting: "UYGULUYOR", error: "HATA", offline: "BAĞLANTI YOK" };

// Yerleşik pencereler (yerleri os-layout.js deskLayout'ta). holo: çerçevesiz sahne.
const WINS = {
  proje:    { title: "PROJE", code: "P-01", holo: true },
  comms:    { title: "İLETİŞİM", code: "C-01" },
  sys:      { title: "SİSTEM", code: "S-01" },
  core:     { title: "ÇEKİRDEKLER", code: "S-03" },
  modes:    { title: "MODLAR", code: "S-04", hidden: true },
  quick:    { title: "HIZLI KOMUT", code: "Q-01", hidden: true },
  gun:      { title: "GÜNÜNÜZ", code: "U-01" },
  code:     { title: "KOD", code: "K-01" },
  globe:    { title: "SES", code: "C-00" },
  term:     { title: "TERMİNAL", code: "T-01" },
  net:      { title: "BAĞLANTI", code: "B-01", holo: true },
  proc:     { title: "İŞLEMLER", code: "R-01" },
  atolye:   { title: "PROJE ATÖLYESİ", code: "P-02", holo: true },
  parca:    { title: "PARÇALAR", code: "P-03" },
  gorunus:  { title: "GÖRÜNÜŞLER", code: "P-04" },
  yakin:    { title: "YAKIN PLAN", code: "P-06" },
  sutun:    { title: "PARÇA SÜTUNU", code: "P-07" },
  gorus:    { title: "GÖRÜNÜŞ", code: "P-08" },
  yakin1:   { title: "YAKIN PLAN", code: "P-09" },
  dizin1:   { title: "DİZİN", code: "D-02" },
  dizin:    { title: "DİZİN", code: "D-01" },
  galeri:   { title: "PROJELER", code: "P-05", holo: true },
  graphs:   { title: "TELEMETRİ", code: "S-02" },
  radar:    { title: "HALKA RADAR", code: "S-05" },
  olay:     { title: "OLAYLAR", code: "O-01" },
  komut:    { title: "KOMUTA", code: "Q-02" },
  saat:     { title: "SAATLER", code: "S-06" },
  hal1:     { title: "BELLEK", code: "S-07" },
  hal2:     { title: "GÜN", code: "S-08" },
  akis:     { title: "AKIŞ", code: "O-02" },
  hucre:    { title: "HÜCRELER", code: "P-10" },
  orb:      { title: "KÜRE", code: "C-02", hidden: true, auto: true },   // auto: kendiliğinden çıkar ve çekilir (orbTick)
  nodes:    { title: "YETENEKLER", code: "N-01" },
  screen:   { title: "EKRAN", code: "V-01" },
  activity: { title: "AKTİVİTE", code: "A-01" },
  dunya:    { title: "DÜNYA", code: "E-01" },
  dizi:     { title: "ZİNCİR", code: "S-09" },
  dal:      { title: "DALLAR", code: "D-00", holo: true },   // dallı pencerelerle programlar (js/dal): yalnız kendi sahnesinde görünür
  game:     { title: "OYUN MODU", code: "G-01", hidden: true },
};
// Pencerede açılan uygulamalar: kök öğe id → başlık, kapatma düğmesi
const APPS = {
  map: { title: "HARİTA", close: "#map-close" },
  nav: { title: "NAVİGASYON", close: "#nav-x" },
  model3d: { title: "3D TASARIM", close: "#m3-close" },
  chem: { title: "KİMYA", close: "#ch-close" },
  phys: { title: "FİZİK", close: "#ph-close" },
  sim: { title: "SİMÜLATÖR", close: "#sim-close" },
};
// Panel yerleşiminde pencerelerin önemi (örtülmesi ne kadar kötü)
const WEIGHT = { proje: 2.5, atolye: 2.5, comms: 9, globe: 3, code: 0.6, term: 0.6, net: 0.1, proc: 0.7, sys: 0.8, gun: 1.2, radar: 0.8, olay: 0.6, komut: 0.7, saat: 0.4, hal1: 0.4, hal2: 0.4, akis: 0.5, hucre: 0.5, core: 0.5, modes: 0.4, quick: 0.3, galeri: 0.5, parca: 0.7, gorunus: 0.8, yakin: 0.8, sutun: 0.7, gorus: 0.6, yakin1: 0.6, dizin1: 0.3, dunya: 0.6, dizi: 0.5, dizin: 0.5, graphs: 0.6, nodes: 0.4, screen: 1.5, activity: 0.5, game: 0.6 };
// Araç hangi pencerede "çalışır": kablo oraya gider
const TOOL_WIN = [[/^(arduino_|make_project|create_project|design_3d|make_3d|open_3d|simulate_)/, "proje"], [/^(run_|git$|pi_|micropython|serial_|install_)/, "term"], [/^(write_file|save_file|edit_file|read_file)/, "code"]];
const ARG_KEYS = ["query", "command", "path", "name", "project", "url", "destination", "message", "request", "task", "code", "text", "target", "city", "action"];
const firstArg = (a) => { for (const k of ARG_KEYS) if (typeof a?.[k] === "string" && a[k].trim()) return a[k].replace(/\s+/g, " ").trim().slice(0, 120); return ""; };
const firstLine = (s) => String(s ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !/^---/.test(l)).slice(0, 2).join(" · ").slice(0, 140);

const formNow = () => formOf(innerWidth, innerHeight - 112);   // "ultra" | "wide" | "slim"
const layoutKey = () => LAYOUT_KEY + { ultra: ".u", wide: "", slim: ".m" }[formNow()];
const NOINS = { l: 0, r: 0, t: 0, b: 0 };
// pencerenin film çerçevesi (os-cerceve.js); burada olmayan "a", alçaksa "s"
const CHROME = { proje: "b", dunya: "b", yakin: "b", yakin1: "b", gorus: "b", screen: "b", dizi: "c", hal1: "r", hal2: "r", komut: "d", graphs: "w", comms: "m", saat: "h", sys: "", gun: "", proc: "" };
function load() { try { return JSON.parse(localStorage.getItem(layoutKey()) || "{}"); } catch { return {}; } }

export class Workshop {
  constructor({ onExit } = {}) {
    this.on = false;
    this.wins = new Map();
    this.z = 10;
    this.moved = [];          // [el, parent, next] — çıkışta geri koymak için
    this.anims = [];
    this.ltele = { fps: NaN, mem: NaN, bat: NaN, memName: "BELLEK", batName: "PİL", fpsH: [], memH: [] };
    this.state = "idle";
    this.lines = [];
    this.tele = { cpu: [], ram: [], x: [], xName: "" };
    this.nodes = skillStats();   // YETENEKLER: bu oturumda kullanılan araçlar
    this.bench = null;         // proje tezgâhı (ui.js kurar)
    this.link = {};            // BAĞLANTI penceresi: { brain, model, ms, where, host, live, version }
    this.lastSay = ""; this.planF = null; this.cable = () => {};
    this.onExit = onExit;
    this.layout = load();
    this.extMount = null;
    this.hooks = { enter: [], exit: [] };
    this.apps = [];            // başlat menüsündeki uygulamalar: { id, title, icon, open }
    this.onCommand = null;     // başlat menüsünün komut kutusu → Jarvis
    this.nativeFull = null;    // PC penceresinde (pywebview) gerçek tam ekran
    this.appSeq = 0;
    this.vd = wrapDesk(parseInt(localStorage.getItem(VD_KEY), 10) || 1);
    this.notes = []; this.unread = 0; this.noteSeq = 0;
    this.procs = [];           // İŞLEMLER: { name, t0, t1, ok, info, out }
    this.audioTap = null;      // Canlı Mod ses çıkışının frekans verisi (ui.js bağlar)
    this.ready = false;
  }

  /** Jarvis OS geniş ekranlarda (PC, iPad yatay) varsayılan; kullanıcı klasik görünüme geçerse öyle kalır. */
  static wanted() { return localStorage.getItem(ON_KEY) !== "0" || /atolye|workshop|os\b/i.test(location.hash); }
  static fits() { return Math.min(innerWidth, innerHeight) >= 600 && innerWidth >= 900; }

  on_(type, fn) { this.hooks[type].push(fn); return this; }
  toggle() { this.on ? this.exit() : this.enter(); }
  setApps(apps) { this.apps = apps || []; if (this.on) this.renderMenu(); }

  /** Pencere şu an görünüyor mu (küçültülmemiş, bu masaüstünde)? Görünmeyen sahneler çizilmez. */
  visible(id) { const w = this.wins.get(id); return !!w && !w.hidden && this.onDesk(w); }
  /** Pencereye bağlı çizim: every 2 → iki karede bir. */
  anim(id, fn, every = 1) { this.anims.push({ id, fn, every, n: this.anims.length, dt: 0 }); }
  /** Yerleşik pencere tanımları: ekran boyutuna göre yer + başlık. */
  buildDefs() {
    const { w, h } = this.area(); this.form = formNow(); const L = deskLayout(w, h, this.form);
    // bu ekran biçiminde yeri olmayan pencere de kurulur ama gizli durur (none): ekran büyüyünce yerine gelir
    this.defs = Object.fromEntries(Object.entries(WINS).map(([id, d]) => [id, L[id] ? { ...d, ...L[id] } : { ...d, rect: [40, 30, 20, 34], vd: 1, z: 0, none: true, hidden: true }]));
  }

  enter() {
    if (this.on) return;
    this.on = true;
    localStorage.setItem(ON_KEY, "1");
    document.body.classList.add("workshop"); this.glass(); light(true);
    const desk = (this.desk = document.createElement("div"));
    desk.id = "ws-desk";
    desk.innerHTML = `<canvas id="ws-grid"></canvas><canvas id="ws-grid2" aria-hidden="true"></canvas><div id="ws-scan"></div>
      <i class="ws-edge l" aria-hidden="true"></i><i class="ws-edge r" aria-hidden="true"></i><canvas id="ws-steps" aria-hidden="true"></canvas>
      <div id="ws-wins"><div id="ws-wall" aria-hidden="true"></div><div id="ws-snapgh" class="hidden" aria-hidden="true"></div><canvas id="ws-fx" aria-hidden="true"></canvas></div>
      <nav id="ws-bar" aria-label="Görev çubuğu"><button id="ws-start" class="wsb-start" aria-haspopup="true" title="Başlat menüsü (Ctrl+Alt+Boşluk)"><i>◈</i>JARVIS</button>
        <div id="ws-vds" class="wsb-vds" role="group" aria-label="Masaüstleri"></div>
        <div id="ws-tasks" class="wsb-tasks"></div>
        <div class="wsb-tray"><span id="ws-state" class="wsb-st"></span><button class="wsb-b" data-x="panels" title="Jarvis'in açtığı panelleri kapat">PANEL <b id="ws-pcount">0</b> ✕</button>
          <button class="wsb-b" data-x="arrange" title="Dağınık film düzeni (Ctrl+Alt+G) · Shift: ızgara · sağ tık: odak düzeni">▦</button>
          <button class="wsb-b" data-x="reset" title="Yerleşimi sıfırla">⟲</button><button class="wsb-b" data-x="full" title="Tam ekran">⛶</button><button class="wsb-b" data-x="pin" title="Görev çubuğunu sabitle ya da fare alttayken göster">⇩</button>
          <button class="wsb-b wsb-s2" data-x="s2" title="2. monitör: medya, kod ve olay ekranı (PC uygulamasında 2. monitörde tam ekran açılır)">⧉ 2</button>
          <button class="wsb-b wsb-n" data-x="notes" title="Bildirimler (Ctrl+Alt+N)">✦ <b id="ws-ncount">0</b></button>
          <button class="wsb-b" data-x="exit" title="Klasik görünüme dön (Ctrl+Alt+A)">⏻</button><span id="ws-clock" class="wsb-clock"></span></div></nav>
      <div id="ws-menu" class="ws-menu hidden" role="menu"></div>
      <div id="ws-notes" class="ws-notes hidden" role="dialog" aria-label="Bildirimler"></div>
      <div id="ws-toasts" aria-live="polite"></div>`;
    document.getElementById("app").appendChild(desk);
    this.fitArea();
    this.layout = load(); this.buildDefs();
    this.drawGrid();
    this.onResize = () => {
      this.fitArea(); const was = this.form; this.buildDefs(); this.drawGrid();
      if (was !== this.form) {
        this.dropScene(3000); this.layout = load();
        for (const w of this.wins.values()) if (this.defs[w.id] && !w.dyn && !w.app) { const d = this.defs[w.id], sv = this.layout[w.id] || {}, mv = sv.moved, gone = !!w.def.none; w.def = d; w.moved = !!mv; w.rect = (mv && sv.rect) || d.rect.slice(); w.vd = (mv && sv.vd) || d.vd; w.max = false; w.prev = null; if (d.none || gone) { w.hidden = d.none ? true : sv.hidden ?? !!d.hidden; w.el.classList.toggle("hidden", w.hidden); } }
        this.applyVd(); this.stack();
      }
      else for (const w of this.wins.values()) if (this.defs[w.id] && !w.dyn && !w.app && !this.layout[w.id]?.moved) { w.def = this.defs[w.id]; w.rect = w.def.rect.slice(); }
      for (const w of this.wins.values()) this.place(w);
    };
    addEventListener("resize", this.onResize);

    const $ = (s) => document.querySelector(s);
    const boxOf = (sel) => $(sel)?.closest(".hud-box") || $(sel);
    this.adopt("core", [boxOf("#providers")], { strip: true });
    this.adopt("modes", [boxOf("#live-tele")], { strip: true });
    this.adopt("comms", [$("#plan"), $("#chat"), $("#composer")]);
    this.adopt("screen", [$("#screen-box")], { strip: true });
    this.adopt("activity", [boxOf("#activity")], { strip: true });
    this.adopt("game", [$("#game-box")], { strip: true });
    this.adopt("quick", [boxOf("#quick")], { strip: true });
    // proje sahneleri: hepsi aynı tezgâhı (Bench) çizer
    const scene = (id, paint, { rotate = false, every = 1 } = {}) => this.make(id, (body) => {
      const c = document.createElement("canvas"); c._k = () => this.ck || 1; body.appendChild(c); const fit = canvasFitter(c, 1.5); this.bench?.bind(c, { rotate });
      this.anim(id, (t) => { const b = this.bench; if (!b) return; const { g, W, H, dpr, css } = fit(); if (W < 40 || H < 40) return; const q = this.wins.get(id)?.holo ? this.inset(id) : NOINS; b.tick(t); paint(b, g, W, H, dpr, { l: q.l * css, r: q.r * css }, this.wins.get(id)); }, every);
    });
    const draw = (id, fn, every = 1) => { this.make(id, (body) => { const c = document.createElement("canvas"); c._k = () => this.ck || 1; body.appendChild(c); this.anim(id, fn(c, this), every); }); const w = this.wins.get(id); if (w) w.paint = true; };
    scene("proje", (b, g, W, H, dpr, o, w) => (!w?.holo ? vitrine(b, g, W, H, dpr) : this.scnBig && b.sc && !b.sc.flat && !b.fx ? studio(b, g, W, H, dpr) : b.main(g, W, H, dpr, o)), { rotate: true });
    scene("atolye", (b, ...a) => b.main(...a), { rotate: true });
    scene("parca", (b, g, W, H, dpr, o) => (this.scn === "proje" ? burst(b, g, W, H, dpr) : b.parts(g, W, H, dpr, o)), { every: 2 });
    scene("gorunus", (b, g, W, H, dpr, o) => (this.scn === "proje" ? anatomy(b, g, W, H, dpr) : b.views(g, W, H, dpr, o)), { every: 2 });
    scene("yakin", (b, ...a) => b.closeup(...a), { every: 2 });
    scene("yakin1", (b, ...a) => b.closeup(...a), { every: 3 });
    scene("sutun", (b, g, W, H, dpr) => tower(b, g, W, H, dpr), { every: 2 });
    scene("gorus", (b, g, W, H, dpr) => front(b, g, W, H, dpr), { every: 2 });
    scene("galeri", (b, ...a) => b.gallery(...a), { every: 2 });
    this.make("globe", (body) => {
      const c = document.createElement("canvas"); c._k = () => this.ck || 1; body.appendChild(c); this.anim("globe", voiceScene(c, this));
      const core = $("#core-wrap");
      if (core) { this.moved.push([core, core.parentNode, core.nextSibling]); body.appendChild(core); }
    });
    // dikte bandı: söylenen söz ve Jarvis'in yanıtı film altyazısı gibi sahnenin üstünde
    const band = (this.bandEl = $("#flank-r")); if (band) { this.moved.push([band, band.parentNode, band.nextSibling]); desk.querySelector("#ws-wins").appendChild(band); }
    this.t0 ||= performance.now(); draw("net", netWindow, 2); draw("proc", jobWin, 2); draw("sys", tableWin, 12); draw("graphs", waveWin, 1); draw("hal1", (c, ws) => ringWin(c, ws, 0), 3); draw("hal2", (c, ws) => ringWin(c, ws, 1), 3); draw("nodes", neural, 2); draw("dunya", earthWin, 2); draw("dizi", chainWin, 2); draw("gun", dayWin, 8);
    draw("radar", radarWin, 2); draw("olay", eventScene, 2); draw("komut", cmdWin, 2); draw("saat", histWin, 2); draw("akis", curveWin, 2); draw("hucre", cellScene, 3); draw("orb", orbScene);
    { const b = this.wins.get("comms")?.el.querySelector(".ws-body"), c = document.createElement("canvas"); c.className = "ws-bg"; c.setAttribute("aria-hidden", "true"); if (b) { b.prepend(c); this.anim("comms", dictWin(c, this), 2); } }
    this.make("dal", () => {}); this.dalKoy();
    this.source = codeSource(() => this.bench);
    this.make("code", (body) => { this.code = codeWindow(body, this.source); this.anim("code", (t) => this.code?.tick(t)); });
    for (const id of ["dizin", "dizin1"]) this.make(id, (body) => { this.anim(id, dirWindow(body, this)); });
    this.make("term", (body) => {
      body.innerHTML = `<div class="ws-term"><div class="ws-hex"></div><pre class="ws-log"></pre></div>
        <form class="ws-cli" autocomplete="off"><label for="ws-cli-in">jarvis@os:~$</label><input id="ws-cli-in" spellcheck="false" autocapitalize="off" enterkeyhint="send" placeholder="komut yazın · yardım" aria-label="Komut satırı"></form>`;
      this.termEl = body.querySelector(".ws-log");
      this.hexEl = body.querySelector(".ws-hex");
      const form = body.querySelector(".ws-cli"), inp = form.querySelector("input"), hist = [];
      let hi = 0;
      form.onsubmit = async (e) => {
        e.preventDefault();
        const line = inp.value.trim();
        inp.value = "";
        if (!line) return;
        hist.push(line); hi = hist.length;
        this.log("cmd", line);
        try { for (const l of await execCli(this, line, (x) => this.log("out", x))) this.log("out", l); } catch (err) { this.log("err", err.message); }
        this.renderTerm();
      };
      inp.onkeydown = (e) => {
        if (e.key === "ArrowUp" && hist.length) { e.preventDefault(); hi = Math.max(0, hi - 1); inp.value = hist[hi] || ""; }
        else if (e.key === "ArrowDown" && hist.length) { e.preventDefault(); hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ""; }
        else if (e.key === "Escape") inp.blur();
      };
      this.renderTerm();
    });
    this.anims.push({ fn: cableLayer(desk.querySelector("#ws-fx"), this), every: 1, n: 0, dt: 0 }, { fn: steps(desk.querySelector("#ws-steps"), this), every: 4, n: 1, dt: 0 });
    { const top = $("#top"), c = (this.topC = document.createElement("canvas")); c.id = "top-film"; c.setAttribute("aria-hidden", "true"); top?.prepend(c); this.anims.push({ fn: topBand(c, this), every: 6, n: 2, dt: 0 }); }
    this.stack();
    this.bar(); this.dockSync(); this.dockShow(9000);
    this.onDock = (e) => { if (e.clientY > innerHeight - 64) this.dockShow(); }; document.addEventListener("pointermove", this.onDock, { passive: true });
    const coreWrap = document.getElementById("core-wrap");
    if (coreWrap) {
      this.obs = new MutationObserver(() => this.setState(coreWrap.dataset.state || "idle"));
      this.obs.observe(coreWrap, { attributes: true, attributeFilter: ["data-state"] });
      this.setState(coreWrap.dataset.state || "idle");
    }
    // uygulamalar (harita, 3D…) ekranı kaplamasın: açıldıkları anda pencereye alınır
    for (const id of Object.keys(APPS)) { const el = document.getElementById(id); if (el) this.windowApp(el); }
    this.appObs = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) if (n.nodeType === 1 && APPS[n.id] && !n.classList.contains("ws-app")) this.windowApp(n);
        for (const n of m.removedNodes) if (n.nodeType === 1 && APPS[n.id] && !n.isConnected) this.dropApp(n);
      }
    });
    for (const el of [document.getElementById("app"), document.body, desk.querySelector("#ws-wins")]) if (el) this.appObs.observe(el, { childList: true });
    this.loop = animate((now, dt) => {
      if (!this.on) return;
      const t = now / 1000, f = (this.frameN = (this.frameN || 0) + 1);
      for (const a of this.anims) {
        if (a.id && !this.visible(a.id)) continue;
        a.dt += dt; if (a.every > 1 && (f + a.n) % a.every) continue;
        try { a.fn(t, Math.min(0.12, a.dt)); } catch (e) { if (!a.bad) { a.bad = true; console.error("Sahne çizilemedi:", a.id, e); } }
        a.dt = 0;
      }
      this.frameTick(t, dt);
    }, { fps: 30 });
    this.s2Init();
    this.watchBattery();
    this.hexTimer = setInterval(() => this.hexTick(), 90);
    this.clockTimer = setInterval(() => this.tickClock(), 10000);
    this.tickClock();
    this.onKey = (e) => {
      if (e.key === "Escape" && !this.menuEl?.classList.contains("hidden")) { this.menu(false); return; }
      if (e.key === "Escape" && !this.notesEl()?.classList.contains("hidden")) { this.toggleNotes(false); return; }
      if (!(e.ctrlKey && e.altKey)) return;
      if (e.code === "Space" || e.key === " ") { e.preventDefault(); this.menu(); return; }
      // yazı kutusunda Ctrl+Alt (AltGr) karakter yazar: orada kısayol yok
      if (e.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const n = wrapDesk(this.vd + (e.key === "ArrowRight" ? 1 : -1));
        if (e.shiftKey && this.focused) this.moveToDesk(this.focused, n, true); else this.setDesk(n);
      } else if (e.code === "KeyG") { e.preventDefault(); this.arrange(e.shiftKey ? "tile" : "collage"); }
      else if (e.code === "KeyT") { e.preventDefault(); this.show("term", true); this.desk.querySelector("#ws-cli-in")?.focus(); }
      else if (e.code === "KeyD") { e.preventDefault(); this.minimizeAll(); }
      else if (e.code === "KeyN") { e.preventDefault(); this.toggleNotes(); }
      else if (/^Digit[1-4]$/.test(e.code)) { e.preventDefault(); this.setDesk(+e.code.slice(5)); }
    };
    addEventListener("keydown", this.onKey);
    this.onDocDown = (e) => {
      if (!this.menuEl?.classList.contains("hidden") && !e.target.closest("#ws-menu, #ws-start")) this.menu(false);
      if (!this.notesEl()?.classList.contains("hidden") && !e.target.closest("#ws-notes, [data-x='notes'], .ws-toast")) this.toggleNotes(false);
    };
    document.addEventListener("pointerdown", this.onDocDown, true);
    this.log("sys", "JARVIS OS ETKİN · " + this.wins.size + " PENCERE · MASAÜSTÜ " + this.vd + " " + DESK_NAMES[this.vd]);
    this.wallText();
    this.extMount?.(true);
    for (const f of this.hooks.enter) { try { f(); } catch (e) { console.error(e); } }
    this.applyVd();
    this.assemble();
  }

  exit() {
    if (!this.on) return;
    for (const f of this.hooks.exit) { try { f(); } catch (e) { console.error(e); } }
    this.on = false; this.scn = "ana";
    localStorage.setItem(ON_KEY, "0");
    this.loop?.stop(); this.loop = null; clearInterval(this.hexTimer); clearInterval(this.clockTimer); clearInterval(this.computeT); clearTimeout(this.bootT);
    this.topC?.remove(); this.topC = null; this.dal?.birak(); this.dal = null;
    this.ready = false;
    this.obs?.disconnect(); this.appObs?.disconnect();
    removeEventListener("resize", this.onResize);
    removeEventListener("keydown", this.onKey);
    document.removeEventListener("pointerdown", this.onDocDown, true); document.removeEventListener("pointermove", this.onDock); clearTimeout(this.dockT);
    // pencereye alınmış uygulamalar normal (tam ekran) hâline döner
    for (const w of [...this.wins.values()].filter((x) => x.app)) this.unwindowApp(w.el);
    for (const [el, parent, next] of this.moved.reverse()) parent.insertBefore(el, next && next.parentNode === parent ? next : null);
    this.moved = []; this.anims = []; this.wins.clear(); this.cable = () => {}; this.grids = null; this._band = null;
    this.desk?.remove();
    document.body.classList.remove("workshop"); light(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.extMount?.(false);
    this.onExit?.();
  }

  /** DAL penceresinin içi: programlar hazır olunca (ui.js dalBagla) kurulur. */
  dalKoy() {
    const w = this.wins.get("dal"), b = w?.el.querySelector(".ws-body"); if (!b || this.dal || !this.dallar) return; const P = (this.dal = new Pano(this.dallar, { film: true, ...this.dalO })); b.append(P.el); w.paint = true; this.anim("dal", dalSahne(P.c, this));
  }
  /** Dallı pencereler ekrana gelir (1. masaüstünün sahnesi). */
  dalAc() { if (this.vd !== 1) this.setDesk(1); this.scenes?.on("kur"); if (this.scn !== "dal") this.scene("dal"); if (this.scenes) this.scenes.cur = this.scn; return this.scn === "dal"; }
  /** Çalışma alanı: üst çubuğun altından görev çubuğunun üstüne. */
  fitArea() {
    document.body.style.setProperty("--k", chromeK().toFixed(3)); this.fu = filmU(); document.body.style.setProperty("--fu", this.fu.toFixed(4)); document.body.style.setProperty("--th", topH() + "px"); this.split = splitOf(formNow()); const top = Math.round(document.getElementById("top")?.getBoundingClientRect().bottom || 56);
    this.desk?.style.setProperty("--ws-top", top + "px"); this.ck = clamp(innerHeight / 1080, 1, 1.3);
    this.desk?.style.setProperty("--ck", this.ck.toFixed(3)); this.desk?.style.setProperty("--ws-bar", BAR_H + "px"); this.desk?.style.setProperty("--ws-dock", dockH() + "px"); this.desk?.style.setProperty("--ws-steps", stepH() + "px");
  }
  area() { const a = this.desk?.querySelector("#ws-wins"); return { w: a?.clientWidth || innerWidth, h: a?.clientHeight || innerHeight }; }

  // ------------------------------------------------------------ pencereler
  adopt(id, els, { strip = false } = {}) {
    els = els.filter(Boolean);
    if (!els.length) return;
    this.make(id, (body) => {
      for (const el of els) {
        this.moved.push([el, el.parentNode, el.nextSibling]);
        body.appendChild(el);
        if (strip) el.classList.add("ws-stripped");
      }
    });
  }

  make(id, fill, def = this.defs[id]) {
    if (!def) return null;
    const saved = def.dyn ? {} : this.layout[id] || {};
    const el = document.createElement("section");
    el.className = "ws-win" + (def.dyn ? " ws-pn" : "") + (def.holo ? " ws-holo" : "");
    el.dataset.id = id;
    el.innerHTML = `<header class="ws-head"><span class="ws-code">${esc(def.code)}</span><span class="ws-title">${esc(def.title)}</span><i class="ws-eq" aria-hidden="true"><b></b><b></b><b></b><b></b></i><span class="ws-tick"></span>
      <button class="ws-b" data-a="min" aria-label="Küçült" title="Küçült">▁</button><button class="ws-b" data-a="max" aria-label="Büyüt" title="Büyüt">▢</button>${def.dyn ? `<button class="ws-b" data-a="close" aria-label="Kapat" title="Kapat">✕</button>` : ""}</header>
      <canvas class="ws-frame" aria-hidden="true"></canvas><div class="ws-body"></div><i class="ws-grip" aria-hidden="true"></i><i class="ws-side" aria-hidden="true"></i>`;
    // yalnız kullanıcının taşıdığı pencereler kendi yerini korur; ötekiler ekrana göre yeniden yerleşir
    const own = saved.moved ? saved : {};
    const w = { id, el, def, rect: own.rect || def.rect.slice(), hidden: def.none || (saved.hidden ?? !!def.hidden), max: false, holo: !!def.holo, dyn: !!def.dyn, moved: !!own.moved, born: Date.now(), fr: el.querySelector(".ws-frame"), op: 1, go: 1,
      vd: own.vd ?? def.vd ?? (def.dyn ? this.vd : 1) };
    el.style.setProperty("--n", this.wins.size);
    this.wins.set(id, w);
    this.desk.querySelector("#ws-wins").appendChild(el);
    fill(el.querySelector(".ws-body"));
    this.place(w);
    el.classList.toggle("hidden", w.hidden);
    el.addEventListener("pointerdown", () => { this.handAt = performance.now(); if (id !== "comms") this.scenes?.on("hand"); this.focus(w); }, true);
    el.querySelector('[data-a="min"]').onclick = () => this.show(id, false);
    el.querySelector('[data-a="max"]').onclick = () => this.toggleMax(w);
    this.drag(w, el.querySelector(".ws-head"), "move");
    this.drag(w, el.querySelector(".ws-grip"), "size");
    return w;
  }

  /** Pencerenin şu anki yeri: büyütülmüş, sahnedeki ya da kendi yeri. */
  rectOf(w) { return w.max ? this.maxRect(w) : w.scn?.r || w.rect; }
  /** Çerçevesiz mi: PROJE ana düzende filmdeki gibi çerçeveli uzun penceredir; kendi sahnesinde ya da büyütülünce çerçevesiz büyük çizim olur. */
  bare(w) { return !!w.def.holo && !(w.id === "proje" && !w.max && !w.scn?.hero && this.rectOf(w)[2] < 44); }
  place(w) {
    const [x, y, ww, hh] = this.rectOf(w), holo = this.bare(w); if (holo !== w.holo) { w.holo = holo; w.ins = null; w.el.classList.toggle("ws-holo", holo); }
    Object.assign(w.el.style, { left: x + "%", top: y + "%", width: ww + "%", height: hh + "%" }); this.coverSoon();
  }

  // ------------------------------------------------------------- sahneler
  /** Pencere sahneden çıkar, kendi yerine döner. */
  own(w) { if (!w.scn) return; w.scn = null; w.el.style.opacity = ""; w.el.style.setProperty("--op", 1); w.el.classList.remove("ws-back"); }
  /** Sahnedeki pencere elle alındı (taşındı, yaslandı): artık yeri orası. Başka masaüstünden gelen pencere sahne değişince evine döner. */
  take(w) {
    if (!w.scn) return; const r = this.rectOf(w).slice(); if (w.vd && w.vd !== this.vd) { w.guest = { rect: w.rect, vd: w.vd, hidden: w.hidden, moved: w.moved, scene: true }; w.vd = this.vd; } w.rect = r; this.own(w);
  }
  home(w) { const g = w.guest; if (g?.scene) { w.guest = null; Object.assign(w, { rect: g.rect, vd: g.vd, hidden: g.hidden, moved: g.moved }); } }
  /** Proje sahnesi tek büyük çizim mi (render, boyama, ateşleme, iş bitişi), yoksa parça pencereleri mi. */
  bigNow() { const b = this.bench; return !!b && !!(b.fx || b.manual?.real || (b.done && b.time < b.done)); }
  /** Sahneyi hareketsiz bırakır (masaüstü değişiyor, düzen sıfırlanıyor). quiet: bir süre kendiliğinden kurulmasın (ms). */
  dropScene(quiet = 0) {
    this.scenes?.reset({ quiet }); if (!this.scn || this.scn === "ana") return; this.scn = "ana"; this.desk.dataset.scene = "ana"; this.drawGrid(); for (const w of this.wins.values()) { this.home(w); this.own(w); this.place(w); w.el.classList.toggle("ws-off", !this.onDesk(w)); } this.stack();
  }
  /**
   * Ekranı işe göre yeniden kurar (os-scenes.js): baskın pencere büyür, bir kısmı çevresine dizilir, ötekiler çizgiye kapanır.
   * "ana" açılış düzenine (kullanıcının kendi yerlerine) döner. Yalnız ANA masaüstünde; küçültülmüş pencereye dokunmaz.
   */
  scene(name, { why = "" } = {}) {
    if (!this.on || !this.ready || this.vd !== 1 || !SCENE_TR[name]) return false; const big = name === "proje" && this.bigNow(); if (name === this.scn && big === !!this.scnBig) return true;
    const L = sceneRects(name, this.form, big), hero = Object.keys(L).find((id) => L[id]?.hero), h = this.wins.get(hero); if (hero && (!h || h.hidden || h.max)) return false;
    const box0 = (w) => [w.el.offsetLeft, w.el.offsetTop, w.el.offsetWidth, w.el.offsetHeight], base = [...this.wins.values()].filter((w) => !w.dyn && !w.app && (!w.guest || w.guest.scene)), was0 = new Map(base.map((w) => [w, !w.hidden && this.onDesk(w) ? box0(w) : null])), move = [], come = [], go = [];
    for (const w of base) { this.home(w); if (w.hidden || w.max) this.own(w); } const all = base.filter((w) => !w.hidden);
    this.scn = name; this.scnBig = big; this.desk.dataset.scene = name; this.drawGrid();
    for (const w of all) {
      const box = was0.get(w), was = !!box, q = L[w.id]; if (w.max) continue;
      w.scn = q === undefined ? null : q ? { r: q.r, dim: q.dim || 0, hero: !!q.hero } : { out: true }; const on = this.onDesk(w); if (was && on) move.push([w, box]); else if (on) come.push(w); else if (was) go.push(w);
    }
    for (const w of go) this.vanish(w, () => { if (!this.onDesk(w)) w.el.classList.add("ws-off"); }, { sound: false });
    for (const [w] of move) this.place(w); for (const w of come) { w.el.classList.remove("ws-off", "ws-out"); this.place(w); }
    for (const w of all) { const k = w.scn?.dim; w.el.style.opacity = k ? String(k) : ""; w.el.style.setProperty("--op", k || 1); w.el.classList.toggle("ws-back", !!k); }
    // katman: sahnedeki sıra, sonra paneller, en üstte sohbet
    const Z = (w) => +w.el.style.zIndex || 0, order = Object.keys(L).filter((id) => L[id] && this.wins.has(id)).map((id) => this.wins.get(id));
    if (order.length) { const top = [...this.wins.values()].filter((w) => (w.dyn || w.app) && w.id !== "comms").sort((a, b) => Z(a) - Z(b)); for (const w of [...order, ...top]) w.el.style.zIndex = ++this.z; this.raiseChat(); } else this.stack();
    this.fly(move); come.forEach((w, i) => this.build(w, { sound: null, delay: 160 + i * 110 }));
    if (h) { h.el.classList.add("hot"); clearTimeout(h.hotT); h.hotT = setTimeout(() => h.el.classList.remove("hot"), 1500); }
    if (name === "sonuc") this.stagePanels(); play(name === "ana" ? "sceneOut" : "scene"); this.coverSoon(); this.tasks(); this.onScene?.(name, why); return true;
  }
  /** Sonuç sahnesi: elle taşınmamış paneller sahnenin ortasına dağınık dizilir, boyları içeriklerine göredir. */
  stagePanels() {
    const l = [...this.wins.values()].filter((w) => w.dyn && !w.kalici && !w.hidden && !w.moved && !w.max && this.onDesk(w)); if (!l.length) return; const R = stageRects(l.length, this.form), was = l.map((w) => [w, [w.el.offsetLeft, w.el.offsetTop, w.el.offsetWidth, w.el.offsetHeight]]);
    l.forEach((w, i) => { w.rect = R[i].slice(); this.place(w); if (w.fit) this.fitPanel(w.id); }); this.fly(was);
  }
  /** İş sahnesinde gereken pencere (kod yazılırken KOD, komut çalışırken TERMİNAL) sol altta kurulur. */
  callIn(id) {
    const w = this.wins.get(id); if (!w || w.hidden || this.scn !== "ag" || !w.scn?.out) return false; for (const q of this.wins.values()) if (q !== w && q.scn?.called) { q.scn = { out: true }; this.vanish(q, () => { if (!this.onDesk(q)) q.el.classList.add("ws-off"); }, { sound: false }); }
    w.scn = { r: { ultra: [12.6, 46, 19, 52.4], wide: [0.8, 50.6, 27, 47.6], slim: [0.8, 55, 32, 43.4] }[this.form], called: true }; w.el.classList.remove("ws-off", "ws-out"); this.place(w); w.el.style.zIndex = ++this.z; this.raiseChat(); this.build(w); this.cable("net", id, { ms: 2600 }); this.tasks(); return true;
  }
  /** Yeni yerine tek seferde yerleşir, görüntü eskisinden oraya akar: tuvaller bir kez boyutlanır. Çerçevenin izi ws-fx tuvalindedir. */
  fly(list, { ms = 640 } = {}) {
    if (calm()) return;
    list.forEach(([w, a], i) => {
      const el = w.el, b = [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]; if (!a?.[2] || !b[2] || a.every((v, k) => Math.abs(v - b[k]) < 3)) return;
      el.classList.remove("ws-anim", "ws-build"); const o = el.style.opacity || "1";
      el.animate([{ transformOrigin: "0 0", transform: `translate(${a[0] - b[0]}px, ${a[1] - b[1]}px) scale(${a[2] / b[2]}, ${a[3] / b[3]})`, opacity: el._op ?? o }, { transformOrigin: "0 0", transform: "none", opacity: o }], { duration: ms, delay: i * 26, easing: "cubic-bezier(.2,.85,.18,1)", fill: "backwards" });
      el._op = o; this.trace?.(a, b, ms, i * 26);
    });
  }

  // ------------------------------------------------------ görev çubuğu
  /** Filmin monitöründe görev çubuğu yok: fare ekranın altına inince, menü ya da bildirimler açılınca çıkar, sonra çekilir. "pin": hep açık. */
  dockShow(ms = 2400) { if (!this.desk) return; this.desk.classList.add("dock"); clearTimeout(this.dockT); this.dockT = setTimeout(() => this.dockHide(), ms); }
  dockHide() {
    const b = this.desk?.querySelector("#ws-bar"); if (!b || dockMode() === "pin") return; const open = !this.menuEl?.classList.contains("hidden") || !this.notesEl()?.classList.contains("hidden");
    if (open || b.matches(":hover, :focus-within")) this.dockShow(1200); else this.desk.classList.remove("dock");
  }
  dockSync() { const pin = dockMode() === "pin", b = this.desk?.querySelector('[data-x="pin"]'); b?.classList.toggle("on", pin); this.desk?.classList.toggle("dock-pin", pin); if (this.ready) this.onResize?.(); this.dockShow(4000); }

  // ------------------------------------------------------- çerçeveler
  /** Pencerenin film çerçevesi: a başlıklı · s alçak altlıklı · b raylı geniş · c uzun sütun · r halka kutusu · "" çerçevesiz (sahneler, küre). */
  rimOf(w) {
    if (w.holo || w.id === "orb") return ""; const k = CHROME[w.id]; if (k !== undefined) return k; const h = (this.rectOf(w)[3] / 100) * (this.areaH || 900); return h < 250 * this.fu ? "s" : "a";
  }
  /** Çerçevenin payları içeriğin kenar boşluğu olur; tuval yalnız bir şey değişince yeniden çizilir (boy, ad, etiket, ölçü, açılma). */
  frame(w, now = performance.now()) {
    const c = w.fr, el = w.el; if (!c || !this.fu) return; const kind = this.rimOf(w), R = RIM[kind], css = Math.min(1.5, devicePixelRatio || 1), u = this.fu * css, pad = R ? R.map((n) => Math.max(1, Math.round(n * u)) / css) : [0, 0, 0, 0];
    if (w.rim !== kind || w.rimU !== u) { w.rim = kind; w.rimU = u; el.dataset.rim = kind; el.style.setProperty("--rt", pad[0] + "px"); el.style.setProperty("--rr", pad[1] + "px"); el.style.setProperty("--rb", pad[2] + "px"); el.style.setProperty("--rl", pad[3] + "px"); w.fk = ""; }
    if (!R) { if (c.width > 1) { c.width = c.height = 1; w.fk = ""; } this.clip(w, 0, 0); return; } const W0 = el.clientWidth, H0 = el.clientHeight; if (!W0 || !H0) return;
    const hot = el.classList.contains("hot") || (this.focused === w.id && now - (this.handAt || -1e9) < 9000), age = now - (w.tt || -1e9), E = w.cap || {}, T0 = E.T || w.def.title || "", raw = w.dyn ? w.def.title || T0 : T0, dec = age < 420, k = w.op, v = clamp((el._mp ?? 100) / 100, 0, 1), W = Math.round(W0 * css), H = Math.round(H0 * css);
    const key = `${W}|${H}|${kind}|${raw}|${E.S || ""}|${E.B || ""}|${Math.round(v * 60)}|${hot}|${k.toFixed(3)}|${dec ? Math.floor(age / 45) : ""}|${el._a2 || ""}`; if (key === w.fk) return; w.fk = key;
    const g = c.getContext("2d"); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else g.clearRect(0, 0, W, H); const shut = Math.min(H, Math.round((R[0] + R[2] + 5) * u)), q = k * k * (3 - 2 * k), h = Math.round(shut + (H - shut) * q), n = Math.floor((age / 420) * raw.length), up = String(raw).toLocaleUpperCase("tr"), title = dec ? up.slice(0, n) + [...up.slice(n)].map((ch) => (/[\s·\-]/.test(ch) ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("") : up;
    const o = { title, note: String(E.S || "").toLocaleUpperCase("tr"), cap: String(E.B || w.def.code || "").toLocaleUpperCase("tr"), v, hot, low: kind === "s", a: v, b: clamp((Number.isFinite(el._b2) ? el._b2 : v * 100) / 100, 0, 1), flip: w.id === "akis" }; if (kind === "d") { const n = new Date(); n.setHours(0, 0, 0, 0); o.now = dayNow(new Date()); o.ev = this.lines.slice(-40).filter((l) => l[3] > +n && l[1] !== "out").map((l) => (l[3] - n) / 864e5); } ({ b: frameB, c: frameC, r: frameR, d: frameD, w: frameW, m: frameM, h: frameH }[kind] || frameA)(g, W, h, u, o);
    this.clip(w, k < 1 ? (H - h) / css : 0, k);
  }
  /** Açılırken içerik, altlığın üstünde kalan kadar görünür. */
  clip(w, cut) { const v = cut > 0.5 ? `inset(0 0 ${cut.toFixed(1)}px 0)` : ""; if (w.cut === v) return; w.cut = v; const b = w.el.querySelector(":scope > .ws-body"); if (b) b.style.clipPath = v; }
  /** Açılan ve kapanan çerçeveler: altlık başlıktan ayrılıp aşağı kayar, kapanırken geri gelir (film 1:33). */
  frames(now, dt) {
    for (const w of this.wins.values()) {
      if (w.hidden && w.op === w.go) continue; if (w.op !== w.go) { if (now < (w.opAt || 0)) { if (w.op === 0) this.frame(w, now); continue; } w.op = clamp(w.op + (Math.sign(w.go - w.op) * dt) / (w.go > w.op ? 0.46 : 0.2), 0, 1); if (w.op === w.go && w.opEnd) { const f = w.opEnd; w.opEnd = null; f(); } this.frame(w, now); } else if (now - (w.tt || -1e9) < 480) this.frame(w, now);
    }
  }

  // --------------------------------------------------- üst üste binme
  /** Yer ya da katman değişti: örtülen paylar bir sonraki karede yeniden hesaplanır. */
  coverSoon() { this.coverDirty = true; }
  /** Her pencerenin, önündekilerce kapatılan kenar payı: içerik görünen kısma sığar (kenarlık), sahneler kayar (inset). */
  covers() {
    const { w: aw, h: ah } = this.area(), R = (w) => this.rectOf(w).map((v, i) => (v * (i % 2 ? ah : aw)) / 100), Z = (w) => +w.el.style.zIndex || 0, on = [...this.wins.values()].filter((w) => !w.hidden && this.onDesk(w));
    this.coverDirty = false; this.areaH = ah; this.seatBand(); for (const w of on) this.frame(w);
    for (const w of on) {
      const c = coverInsets(R(w), on.filter((q) => q !== w && !q.holo && !q.def.auto && Z(q) > Z(w)).map(R)); w.cover = c;
      if (w.app) continue; w.el.style.setProperty("--cl", Math.round(c.l) + "px"); w.el.style.setProperty("--cr", Math.round(c.r) + "px"); const b = w.el.querySelector(":scope > .ws-body"); if (w.holo || w.paint) { if (b) b.style.borderWidth = "0"; continue; } if (b) b.style.borderWidth = [c.t, c.r, c.b, c.l].map((v) => Math.round(v) + "px").join(" "); if (w.id === "term") this.termEl.parentNode.scrollTop = 1e9;
    }
  }
  /**
   * Dikte yazısı SES penceresinin petrol bandında durur. O pencere yoksa sohbet zaten filmin dikte penceresidir (söz söylenirken orada belirir),
   * bant gizlenir; sohbet de küçültülmüşse sahnenin altında altyazı olur.
   */
  seatBand() {
    const b = this.bandEl; if (!b) return; const g = this.visible("globe") ? this.wins.get("globe").el.querySelector(".ws-body") : null, host = g || this.desk.querySelector("#ws-wins"); if (b.parentNode !== host) host.appendChild(b); b.classList.toggle("off", !g && this.visible("comms"));
  }
  /** Çerçevesiz sahnenin görünen kısmı için kenar payı (piksel); pencere açılıp kapandıkça yumuşakça değişir. */
  inset(id) {
    const w = this.wins.get(id); if (!w) return { l: 0, r: 0, t: 0, b: 0 }; const t = w.cover || { l: 0, r: 0, t: 0, b: 0 }, q = (w.ins ||= { ...t });
    for (const k of ["l", "r", "t", "b"]) { const d = t[k] - q[k]; q[k] = Math.abs(d) < 1 || calm() ? t[k] : q[k] + d * 0.16; } return q;
  }
  /** İş hangi penceredeyse o pencere öne gelir ve bir an parlar; panellerin ve sohbetin üstüne çıkmaz, kullanıcının elindekini bozmaz. */
  lift(id) {
    const w = this.wins.get(id), now = performance.now(); if (!w || !this.ready || w.hidden || w.dyn || w.app || id === "comms" || !this.onDesk(w)) return;
    w.el.classList.add("hot"); clearTimeout(w.hotT); w.hotT = setTimeout(() => w.el.classList.remove("hot"), 2600);
    if (w.holo || (this.scn || "ana") !== "ana" || now - (this.handAt || -1e9) < 6000 || now - (w.liftAt || -1e9) < 2500) return; w.liftAt = now;
    const Z = (q) => +q.el.style.zIndex || 0, base = [...this.wins.values()].filter((q) => !q.dyn && !q.app && q.id !== "comms").sort((a, b) => Z(a) - Z(b)); if (base.at(-1) === w) return;
    const top = [...this.wins.values()].filter((q) => (q.dyn || q.app) && q.id !== "comms").sort((a, b) => Z(a) - Z(b)); this.z = 10;
    for (const q of [...base.filter((q) => q !== w), w, ...top]) q.el.style.zIndex = ++this.z; this.raiseChat();
  }
  /** Saydamlık düzeyi: 0 (kapalı) … 4 (en çok). d: "more" | "less" | sayı. */
  glass(d) {
    const cur = clamp(parseInt(localStorage.getItem(GLASS_KEY) ?? "2", 10) || 0, 0, 4), n = d === undefined ? cur : d === "more" ? Math.min(4, cur + 1) : d === "less" ? Math.max(0, cur - 1) : clamp(Math.round(+d) || 0, 0, 4);
    if (d !== undefined) localStorage.setItem(GLASS_KEY, String(n)); document.body.dataset.glass = n; return n;
  }

  /** Büyütülen panel ve sahneler sohbeti örtmez; uygulamalar bütün alanı kaplar. */
  maxRect(w) {
    const c = this.wins.get("comms"); if (w.id === "comms" || w.app || !c || c.hidden || !this.onDesk(c)) return MAX_RECT;
    const [x, , cw] = this.rectOf(c), r = x + cw + 0.5; return x < 20 && r < 62 ? [r, 0.5, 99.7 - r, 99] : x > 38 && r > 80 ? [0.3, 0.5, x - 0.8, 99] : MAX_RECT;
  }

  focus(w) {
    if (!w) return;
    w.el.style.zIndex = ++this.z; this.coverSoon();
    this.focused = w.id;
    for (const o of this.wins.values()) o.el.classList.toggle("focus", o === w);
    this.tasks();
  }

  show(id, on = true) {
    const w = this.wins.get(id) && !this.wins.get(id).def.none ? this.wins.get(id) : this.wins.get({ sutun: "parca", gorus: "gorunus", yakin1: "yakin", dizin1: "dizin" }[id]);
    if (!w) return; id = w.id; if (w.def.auto) { this.orbPin(on); return; }
    if (id === "dal") { if (on) this.dalAc(); else this.scenes?.birakDal(); return; }
    if (on && w.scn?.out && (!w.vd || w.vd === this.vd)) { this.own(w); w.el.classList.remove("ws-off", "ws-out"); this.place(w); this.build(w); }   // sahneden çekilmişti: kendi yerine gelir
    if (on && !this.onDesk(w)) this.setDesk(w.vd);   // başka masaüstündeki pencere: oraya geç
    if (!on) {
      if (w.hidden) return;
      w.hidden = true;
      this.vanish(w, () => { if (w.hidden) w.el.classList.add("hidden"); });
    } else {
      const was = w.hidden;
      w.hidden = false;
      w.el.classList.remove("hidden");
      if (was && this.ready) this.build(w);
      this.focus(w);
    }
    this.coverSoon(); this.save();
    this.tasks();
  }

  drag(w, handle, mode) {
    let lastDown = -1e9;
    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, select, textarea, a") || e.button > 0) return;
      // başlığa çift tık: büyüt / eski boyut (pointer olayları dblclick'i yutabildiği için elle sayılır)
      if (mode === "move" && e.timeStamp - lastDown < 330) { lastDown = -1e9; this.toggleMax(w); return; }
      lastDown = e.timeStamp;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const box = this.desk.querySelector("#ws-wins").getBoundingClientRect();
      const aw = box.width || innerWidth, ah = box.height || innerHeight, ux = aw / 100, uy = ah / 100;
      const gh = this.desk.querySelector("#ws-snapgh");
      let sx = e.clientX, sy = e.clientY, r0 = this.rectOf(w).slice(), before = w.rect.slice(), started = false, zone = null;
      const snap = (v, unit) => Math.round((v * unit) / 8) * 8 / unit;   // 8 piksellik ızgaraya otur
      const move = (ev) => {
        if (!started) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          started = true; if (w.scn) { this.take(w); before = w.rect.slice(); }
          if (mode === "move" && (w.max || w.prev)) {
            // büyütülmüş/yapışmış pencere: eski boyutuna dönüp imleçle birlikte gelir
            const cur = w.max ? this.maxRect(w) : w.rect, prev = w.max ? w.rect : w.prev;
            r0 = unsnapRect(cur, prev, (ev.clientX - box.left) / ux);
            before = prev.slice(); w.max = false; w.prev = null; sx = ev.clientX; sy = ev.clientY;
          } else if (w.max) { r0 = this.maxRect(w).slice(); w.max = false; }
        }
        const dx = (ev.clientX - sx) / ux, dy = (ev.clientY - sy) / uy;
        if (mode === "move") {
          w.rect = [snap(clamp(r0[0] + dx, -r0[2] + 6, 99), ux), snap(clamp(r0[1] + dy, 0, 96), uy), r0[2], r0[3]];
          const z = snapZone(ev.clientX - box.left, ev.clientY - box.top, aw, ah);
          if (z !== zone) { zone = z; this.ghost(gh, z); if (z) play("tick"); }
        } else w.rect = [r0[0], r0[1], snap(clamp(r0[2] + dx, 10, 100), ux), snap(clamp(r0[3] + dy, 10, 100), uy)];
        this.place(w);
      };
      const up = () => {
        handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up);
        this.ghost(gh, null);
        if (!started) return;
        if (zone) this.snapTo(w, zone, before);
        else if (mode === "move") w.prev = null;
        if (!w.guest) w.moved = true; this.save();
        if (w.app) dispatchEvent(new Event("resize"));   // harita/3D yeni boyuta uysun
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }

  save() {
    const out = { ...this.layout };
    for (const w of this.wins.values()) if (!w.dyn && !w.guest) out[w.id] = { rect: w.rect, hidden: w.app ? false : w.def.auto ? undefined : w.hidden, vd: w.vd, moved: w.moved || out[w.id]?.moved || undefined };
    for (const w of this.wins.values()) if (w.dyn && w.moved && !w.max) w.onPlace?.(w.rect);
    this.layout = out;
    try { localStorage.setItem(layoutKey(), JSON.stringify(out)); } catch { /* kota */ }
  }

  reset() {
    this.dropScene(20000);
    setTimeout(() => this.stack(), 0);
    localStorage.removeItem(layoutKey()); this.layout = {}; this.buildDefs();
    const list = [];
    for (const w of this.wins.values()) {
      if (w.dyn || w.app) continue;
      if (this.defs[w.id]) w.def = this.defs[w.id]; w.moved = false; w.free = false; w.guest = null;
      w.rect = w.def.rect.slice(); w.hidden = !!(w.def.hidden || w.def.none); w.max = false; w.prev = null; w.vd = w.def.vd ?? 1;
      w.el.classList.toggle("hidden", w.hidden); list.push(w);
    }
    this.glide(list); list.forEach((w) => this.place(w));
    this.applyVd(); play("max");
    this.tasks();
  }

  // ------------------------------------------------------- görev çubuğu
  bar() {
    const d = this.desk;
    this.menuEl = d.querySelector("#ws-menu");
    d.querySelector("#ws-start").onclick = () => this.menu();
    d.querySelector('[data-x="panels"]').onclick = () => this.closePanels();
    d.querySelector('[data-x="reset"]').onclick = () => this.reset();
    d.querySelector('[data-x="full"]').onclick = () => this.fullscreen(); d.querySelector('[data-x="pin"]').onclick = () => { dockMode(dockMode() === "pin" ? "auto" : "pin"); this.dockSync(); };
    d.querySelector('[data-x="exit"]').onclick = () => this.exit();
    const ar = d.querySelector('[data-x="arrange"]');
    ar.onclick = (e) => this.arrange(e.shiftKey ? "tile" : "collage");
    d.querySelector('[data-x="s2"]').onclick = () => this.openScreen2();
    ar.oncontextmenu = (e) => { e.preventDefault(); this.arrange("focus"); };
    d.querySelector('[data-x="notes"]').onclick = () => this.toggleNotes();
    wireButtons(d.querySelector("#ws-bar"));
    wireButtons(this.menuEl);
    this.renderMenu();
    this.renderVds();
    this.renderBell();
    this.tasks();
  }

  fullscreen() {
    if (this.nativeFull?.()) return;
    (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {});
  }

  tasks() {
    const t = this.desk?.querySelector("#ws-tasks");
    if (!t) return;
    const all = [...this.wins.values()].filter((w) => !w.def.none && !w.def.auto), ws = all.filter((w) => this.onDesk(w));
    const order = [...ws.filter((w) => !w.dyn && !w.app), ...ws.filter((w) => w.app), ...ws.filter((w) => w.dyn)];
    t.innerHTML = order.map((w) => {
      const own = w.dyn || w.app;
      const label = own ? w.def.title : w.def.title.split(/[ ·]/)[0];
      return `<button class="wsb-t ${w.hidden ? "" : "on"} ${this.focused === w.id && !w.hidden ? "cur" : ""} ${w.dyn ? "pn" : w.app ? "ap" : "bi"}" data-w="${esc(w.id)}" title="${esc(w.def.code + " · " + w.def.title)}">${own ? `<b>${esc(w.def.code)}</b>` : ""}<span>${esc(label)}</span></button>`;
    }).join("");
    t.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => {
      const w = this.wins.get(b.dataset.w);
      if (!w) return;
      if (w.hidden) this.show(w.id, true);
      else if (this.focused === w.id && Number(w.el.style.zIndex) === this.z) this.show(w.id, false);
      else this.focus(w);
    }));
    const pc = all.filter((w) => w.dyn).length;
    this.renderVds();
    const pcEl = this.desk.querySelector("#ws-pcount");
    if (pcEl) { pcEl.textContent = pc; pcEl.parentNode.classList.toggle("has", pc > 0); }
  }

  tickClock() {
    const c = this.desk?.querySelector("#ws-clock");
    if (!c) return;
    const d = new Date();
    c.innerHTML = `<b>${d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</b><small>${d.toLocaleDateString("tr-TR", { day: "2-digit", month: "short", weekday: "short" }).toLocaleUpperCase("tr")}</small>`;
  }

  // ------------------------------------------------------- başlat menüsü
  renderMenu() {
    const m = this.menuEl;
    if (!m) return;
    const builtins = Object.entries(WINS).filter(([id]) => !this.defs?.[id]?.none);
    m.innerHTML = `<div class="wsm-head"><b>J.A.R.V.I.S</b><span>SİSTEM MENÜSÜ</span></div>
      <form class="wsm-run"><input id="wsm-q" placeholder="Uygulama ara ya da Jarvis'e komut yaz…" autocomplete="off" enterkeyhint="go"><button class="wsb-b">▶</button></form>
      <div class="wsm-sec">UYGULAMALAR</div>
      <div class="wsm-grid">${this.apps.map((a) => `<button class="wsm-app" data-app="${esc(a.id)}" title="${esc(a.title)}"><i>${esc(a.icon || "◇")}</i><span>${esc(a.title)}</span></button>`).join("")}</div>
      <div class="wsm-sec">PENCERELER</div>
      <div class="wsm-grid sm">${builtins.map(([id, d]) => `<button class="wsm-win" data-win="${id}"><b>${esc(d.code)}</b><span>${esc(d.title)}</span></button>`).join("")}</div>
      <div class="wsm-sec">DÜZEN · MASAÜSTÜ</div>
      <div class="wsm-row"><button class="wsb-b" data-m="collage">◫ DAĞINIK</button><button class="wsb-b" data-m="tile">▦ IZGARA</button><button class="wsb-b" data-m="focusl">◨ ODAK</button><button class="wsb-b" data-m="minall">▁ HEPSİ</button><button class="wsb-b" data-m="notes">✦ BİLDİRİM</button><button class="wsb-b" data-m="s2">⧉ 2. MONİTÖR</button></div>
      <div class="wsm-row wsm-glass"><span>SAYDAMLIK</span>${GLASS.map((t, i) => `<button class="wsb-b${i === this.glass() ? " on" : ""}" data-glass="${i}">${t}</button>`).join("")}</div>
      <div class="wsm-row">${Array.from({ length: DESKS }, (_, i) => `<button class="wsb-b wsm-vd${i + 1 === this.vd ? " on" : ""}" data-vd="${i + 1}">${i + 1} · ${DESK_NAMES[i + 1]}</button>`).join("")}</div>
      <div class="wsm-sec">PANELLER</div>
      <div class="wsm-row"><button class="wsb-b" data-m="demo">◧ ÖRNEK PANELLER</button><button class="wsb-b" data-m="panels">PANELLERİ KAPAT</button></div>
      <div class="wsm-tip">Yalnız konuşmanız yeter: "projelerimi göster", "parçalarına ayır", "render al", "paneli büyüt", "ekranı temizle" deyin. Gereken panelleri Jarvis kendisi açar.</div>
      <div class="wsm-foot"><button class="wsb-b" data-m="reset">⟲ DÜZENİ SIFIRLA</button><button class="wsb-b" data-m="full">⛶ TAM EKRAN</button><button class="wsb-b" data-m="exit">⏻ KLASİK GÖRÜNÜM</button></div>`;
    const q = m.querySelector("#wsm-q");
    const match = () => {
      const s = q.value.trim().toLocaleLowerCase("tr");
      m.querySelectorAll(".wsm-app, .wsm-win").forEach((b) => b.classList.toggle("dim", !!s && !b.textContent.toLocaleLowerCase("tr").includes(s)));
      return s ? [...m.querySelectorAll(".wsm-app:not(.dim), .wsm-win:not(.dim)")] : [];
    };
    q.oninput = match;
    m.querySelector(".wsm-run").onsubmit = (e) => {
      e.preventDefault();
      const text = q.value.trim();
      if (!text) return;
      const hits = match();
      if (hits.length === 1) hits[0].click();
      else { this.onCommand?.(text); this.menu(false); }
      q.value = ""; match();
    };
    m.querySelectorAll("[data-app]").forEach((b) => (b.onclick = () => { const a = this.apps.find((x) => x.id === b.dataset.app); this.menu(false); try { a?.open(); } catch (e) { console.error(e); } }));
    m.querySelectorAll("[data-win]").forEach((b) => (b.onclick = () => { this.menu(false); this.show(b.dataset.win, true); }));
    const act = { demo: () => this.onDemo?.(), panels: () => this.closePanels(), reset: () => this.reset(), full: () => this.fullscreen(), exit: () => this.exit(),
      tile: () => this.arrange("tile"), focusl: () => this.arrange("focus"), collage: () => this.arrange("collage"), s2: () => this.openScreen2(), minall: () => this.minimizeAll(), notes: () => this.toggleNotes(true) };
    m.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { this.menu(false); act[b.dataset.m]?.(); }));
    m.querySelectorAll("[data-vd]").forEach((b) => (b.onclick = () => { this.menu(false); this.setDesk(+b.dataset.vd); }));
    m.querySelectorAll("[data-glass]").forEach((b) => (b.onclick = () => { this.glass(+b.dataset.glass); m.querySelectorAll("[data-glass]").forEach((q) => q.classList.toggle("on", q === b)); }));
  }

  menu(on) {
    this.dockShow();
    const m = this.menuEl;
    if (!m) return;
    const show = on ?? m.classList.contains("hidden");
    if (show === m.classList.contains("hidden")) play(show ? "open" : "close");
    if (show) this.renderMenu();
    m.classList.toggle("hidden", !show);
    this.desk.querySelector("#ws-start")?.classList.toggle("on", show);
    if (show) { m.querySelectorAll(".dim").forEach((b) => b.classList.remove("dim")); setTimeout(() => m.querySelector("#wsm-q")?.focus(), 30); }
  }

  // ------------------------------------------------ uygulama pencereleri
  /** Tam ekran açılan uygulamayı (harita, 3D…) taşınabilir pencereye çevirir. */
  windowApp(root) {
    const meta = APPS[root.id];
    if (!meta || !this.on) return;
    const id = "app-" + root.id;
    const old = this.wins.get(id);
    if (old && old.el !== root) { this.wins.delete(id); }
    const n = this.appSeq++ % 5;
    const saved = this.layout[id]?.rect;
    const w = { id, el: root, def: { title: meta.title, code: "A-" + String(Object.keys(APPS).indexOf(root.id) + 1).padStart(2, "0") }, rect: saved || [12 + n * 2.5, 1.5 + n * 2.5, 64, 94], hidden: false, max: false, app: true,
      vd: old?.vd || this.vd };
    root.classList.add("ws-win", "ws-app");
    this.desk.querySelector("#ws-wins").appendChild(root);
    const head = root.querySelector(":scope > .hud-box > h3");
    if (head && !head.querySelector(".ws-appb")) {
      const b = document.createElement("span");
      b.className = "ws-appb";
      b.innerHTML = `<button class="ws-b" data-a="min" title="Küçült" aria-label="Küçült">▁</button><button class="ws-b" data-a="max" title="Büyüt" aria-label="Büyüt">▢</button><button class="ws-b" data-a="close" title="Kapat" aria-label="Kapat">✕</button>`;
      head.appendChild(b);
      b.querySelector('[data-a="min"]').onclick = (e) => { e.stopPropagation(); this.show(id, false); };
      b.querySelector('[data-a="max"]').onclick = (e) => { e.stopPropagation(); this.toggleMax(this.wins.get(id)); };
      b.querySelector('[data-a="close"]').onclick = (e) => { e.stopPropagation(); const x = root.querySelector(meta.close); if (x) x.click(); else root.remove(); };
      head.classList.add("ws-apphead");
      this.drag(w, head, "move");
    }
    if (!root.querySelector(":scope > .ws-grip")) { const g = document.createElement("i"); g.className = "ws-grip"; root.appendChild(g); this.drag(w, g, "size"); }
    if (!root.querySelector(":scope > .ws-sweep")) { const s = document.createElement("i"); s.className = "ws-sweep"; s.setAttribute("aria-hidden", "true"); root.appendChild(s); }
    if (!root.dataset.wsFocus) { root.dataset.wsFocus = "1"; root.addEventListener("pointerdown", () => this.focus(this.wins.get(id)), true); }
    this.wins.set(id, w);
    this.place(w);
    this.focus(w);
    if (this.ready) this.build(w);
    this.applyVd();
    this.rearrangeSoon();
    setTimeout(() => dispatchEvent(new Event("resize")), 60);
  }

  /** Az önce düzenleme yapıldıysa yeni gelen pencere de düzene katılır. */
  rearrangeSoon() {
    const a = this.arranged;
    if (!a || performance.now() - a.at > 3000) return;
    clearTimeout(this.rearrT);
    this.rearrT = setTimeout(() => this.arrange(a.mode), 80);
  }

  dropApp(root) {
    const id = "app-" + root.id, w = this.wins.get(id);
    if (w && w.el === root) { this.wins.delete(id); this.tasks(); }
  }

  unwindowApp(root) {
    root.classList.remove("ws-win", "ws-app", "focus", "hidden", "ws-off", "ws-build", "ws-out", "ws-anim", "ws-pre");
    root.querySelector(":scope > .ws-sweep")?.remove();
    root.style.cssText = "";
    root.querySelector(".ws-appb")?.remove();
    root.querySelector(":scope > .ws-grip")?.remove();
    (document.getElementById("app") || document.body).appendChild(root);
  }

  // ------------------------------------------------------ Jarvis panelleri
  /** Pencerelerin kapladığı yerler (panel yerleşimi için). */
  obstacles() {
    return [...this.wins.values()].filter((w) => !w.hidden && !w.def.auto && this.onDesk(w)).map((w) => ({ rect: this.rectOf(w), weight: w.dyn ? 7 : w.app ? 5 : w.guest ? 3 : w.scn?.dim ? 0.3 : WEIGHT[w.id] ?? 1 }));
  }
  /** Sesli komutlardaki "panel": en son açılan ya da odaktaki panel. */
  lastPanel() { const l = [...this.wins.values()].filter((w) => w.dyn && !w.hidden), f = this.wins.get(this.focused); return f?.dyn && !f.hidden ? f : l.sort((a, b) => (b.touch || b.born) - (a.touch || a.born))[0] || null; }

  /**
   * Jarvis'in açtığı paneli pencere yapar (aynı id varsa günceller); gövdeyi döndürür.
   * o.soft: kendiliğinden açılan panel (odağı çalmaz, sohbetin altında kalır) · o.quiet: sessiz · o.from: kablonun çıktığı pencere
   */
  panelWindow(o) {
    if (!this.on) return null;
    let w = this.wins.get(o.id); const fresh = !w; if (!o.idle) this.scenes?.on("panel");
    if (!w) {
      const rect = o.rect || placeRect(o.size || [30, 40], this.obstacles(), o.position);
      w = this.make(o.id, () => {}, { title: o.title, code: o.code, rect, dyn: true }); w.kalici = !!o.kalici; if (o.rect) w.moved = true;
      w.el.querySelector('[data-a="close"]').onclick = () => this.removeWindow(o.id, true);
      const dyn = [...this.wins.values()].filter((x) => x.dyn).sort((a, b) => !!a.kalici - !!b.kalici);
      for (const old of dyn.slice(0, Math.max(0, dyn.length - MAX_PANELS))) this.removeWindow(old.id, true);
      w.el.addEventListener("pointerdown", () => { w.touch = Date.now(); this.onPanelTouch?.(o.id); }, true);
      if (!o.soft) this.rearrangeSoon();
    } else {
      w.def.title = o.title; w.def.code = o.code;
      w.el.querySelector(".ws-code").textContent = o.code;
      if (!this.onDesk(w)) { w.vd = this.vd; this.applyVd(); }   // güncellenen panel kullanıcının önüne gelsin
      if (w.hidden && !o.soft) this.show(w.id, true);
    }
    this.decode(w.el.querySelector(".ws-title"), o.title);
    if (!o.quiet) play("build");
    w.onClose = o.onClose; w.onPlace = o.onPlace; w.born = Date.now();
    w.el.classList.toggle("pn-auto", !!o.soft); w.el.classList.toggle("pn-bad", !!o.bad);
    w.el.querySelector(".ws-tick").textContent = o.kind || "";
    w.el.classList.remove("pn-in"); void w.el.offsetWidth; w.el.classList.add("pn-in");   // "kuruluyor" animasyonu
    const body = w.el.querySelector(".ws-body");
    body.innerHTML = `${o.subtitle ? `<div class="pn-sub">${esc(o.subtitle)}</div>` : ""}<div class="pn-host"></div>${o.note ? `<div class="pn-foot">${esc(o.note)}</div>` : ""}`;
    if (o.soft) { if (fresh) { w.el.style.zIndex = ++this.z; this.raiseChat(); } this.tasks(); } else this.focus(w);
    if (o.from && fresh) this.cable(o.from, o.id, { ms: 3200, ok: !o.bad });
    if (!o.quiet) this.log("sys", `PANEL ${o.code} · ${o.title}`);
    if (fresh && this.scn === "sonuc") { clearTimeout(this.stageT); this.stageT = setTimeout(() => { if (this.scn === "sonuc") this.stagePanels(); }, 420); }
    return body.querySelector(".pn-host");
  }

  /** İçeriği kısa olan panel içeriği kadar yer kaplar (boş alt kısım kesilir; hiç büyümez). */
  fitPanel(id) {
    const w = this.wins.get(id), H = this.area().h; if (!w || w.max || !H) return; w.fit = true; const s = w.el.style, h0 = w.el.offsetHeight;
    s.height = "auto"; const need = w.el.offsetHeight + 8; s.height = w.rect[3] + "%"; if (need < 60 || need >= h0) return;
    const h = Math.round((need / H) * 1000) / 10, low = w.rect[1] + w.rect[3] > 96; if (low) w.rect[1] = Math.round((w.rect[1] + w.rect[3] - h) * 10) / 10; w.rect[3] = h; this.place(w);
  }

  /** Kendiliğinden açılan panelin kablosu hangi pencereden çıkar (iş nerede yapılıyorsa). */
  sourceOf(from = "") {
    const id = from === "yanıt" || from === "plan" ? "comms" : from === "boşta" ? (this.vd === 2 ? "atolye" : "proje") : TOOL_WIN.find(([re]) => re.test(from))?.[1] || "net";
    return this.visible(id) ? id : this.visible("net") ? "net" : "comms";
  }

  removeWindow(id, user = false) {
    const w = this.wins.get(id);
    if (!w) return;
    if (user) w.onClose?.();
    this.wins.delete(id); this.coverSoon();
    this.tasks();
    this.vanish(w, () => w.el.remove());
  }

  closePanels() { let n = 0; for (const w of [...this.wins.values()].filter((x) => x.dyn)) { this.removeWindow(w.id, true); n++; } this.onPanelsClosed?.(); return n; }

  /**
   * Başka masaüstündeki yerleşik pencereyi iş sürerken bu masaüstüne getirir (canlı ekran görüntüsü, oyun…);
   * on=false olunca yerine döner. Kullanıcının kayıtlı düzeni değişmez.
   */
  guest(id, on = true, size = [27, 38]) {
    const w = this.wins.get(id); if (!w || !this.on) return false;
    if (on) {
      if (w.guest || this.visible(id)) return false; w.guest = { rect: w.rect, vd: w.vd, hidden: w.hidden };
      w.rect = placeRect(size, this.obstacles(), ""); w.vd = this.vd; w.hidden = false; w.el.classList.remove("hidden", "ws-off"); this.place(w); w.el.style.zIndex = ++this.z; this.raiseChat(); this.build(w); this.cable("net", id, { ms: 3000 });
    } else {
      if (!w.guest) return false; const g = w.guest; w.guest = null; this.vanish(w, () => { Object.assign(w, { rect: g.rect, vd: g.vd, hidden: g.hidden }); this.place(w); w.el.classList.toggle("hidden", w.hidden); this.applyVd(); });
    }
    this.tasks(); return true;
  }

  /** Uzantı penceresi (Atölye modunda uzantılar da pencere olur). */
  extWindow(ext) {
    const id = "ext-" + ext.slug;
    const old = this.wins.get(id);
    if (old) { old.el.remove(); this.wins.delete(id); }
    const n = [...this.wins.keys()].filter((k) => k.startsWith("ext-")).length;
    const { w: aw, h: ah } = this.area();
    const w = this.make(id, () => {}, { vd: this.vd, title: "🧩 " + (ext.title || ext.slug).toUpperCase(), code: "X-" + String(n + 1).padStart(2, "0"), rect: [66.6 + n * 1.5, 50.6 + n * 3, clamp((+ext.width || 320) / aw * 100, 14, 60), clamp(((+ext.height || 240) + 30) / ah * 100, 14, 80)] });
    this.tasks();
    return w.el.querySelector(".ws-body");
  }

  removeExt(slug) { const w = this.wins.get("ext-" + slug); if (w) { w.el.remove(); this.wins.delete(w.id); this.tasks(); } }

  // ------------------------------------------------------------ hareket
  /** Yazıyı harf harf "çözerek" yazar (önce rastgele işaretler, soldan sağa oturur). */
  decode(el, text, ms = 420) {
    if (!el) return;
    text = String(text ?? "");
    if (calm() || text.length > 64) { el.textContent = text; return; }
    const t0 = performance.now(), id = (el._dec = (el._dec || 0) + 1);
    const step = (now) => {
      if (el._dec !== id) return;
      const k = Math.min(1, (now - t0) / ms), n = Math.floor(k * text.length);
      el.textContent = k >= 1 ? text : text.slice(0, n) + [...text.slice(n)].map((ch) => (/[\s·\-]/.test(ch) ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join("");
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Kurulma animasyonu: önce ortada bir çizgi, çerçeve açılır, içerik yukarıdan aşağı dolar; başlık çözülür. */
  build(w, { sound = "open", delay = 0 } = {}) {
    if (!w?.el) return;
    const el = w.el;
    el.classList.remove("ws-pre", "ws-out"); w.opEnd = null; w.go = 1; if (calm()) { w.op = 1; this.frame(w); return; }
    if (w.fr && this.rimOf(w)) { w.op = 0; w.opAt = performance.now() + delay + 130; w.tt = w.opAt + 40; w.fk = ""; this.frame(w); el.style.setProperty("--d", delay + "ms"); el.classList.remove("ws-born"); void el.offsetWidth; el.classList.add("ws-born"); clearTimeout(w.buildT); w.buildT = setTimeout(() => el.classList.remove("ws-born"), 420 + delay); }
    else { el.style.setProperty("--d", delay + "ms"); el.classList.remove("ws-build"); void el.offsetWidth; el.classList.add("ws-build"); clearTimeout(w.buildT); w.buildT = setTimeout(() => el.classList.remove("ws-build"), 950 + delay); }
    if (sound) setTimeout(() => play(sound), delay);
  }

  /** Kapanış: pencere yatay bir çizgiye çöküp kaybolur, sonra fn. */
  vanish(w, fn, { sound = true } = {}) {
    const el = w.el;
    if (calm() || !el.isConnected || el.classList.contains("hidden") || el.classList.contains("ws-off")) { fn(); return; }
    el.classList.remove("ws-build", "ws-born"); if (sound) play("close"); if (w.fr && this.rimOf(w)) { w.go = 0; w.opAt = 0; w.opEnd = null; setTimeout(() => el.classList.add("ws-out"), 170); setTimeout(() => { el.classList.remove("ws-out"); w.op = w.go = 1; w.fk = ""; this.clip(w, 0); fn(); }, 330); return; } el.classList.add("ws-out");
    setTimeout(() => { el.classList.remove("ws-out"); fn(); }, 230);
  }

  /** Konum değişince pencere kayarak yerine gider (düzenle, yapıştır, büyüt). */
  glide(list) {
    for (const w of list) { w.el.classList.add("ws-anim"); clearTimeout(w.glideT); w.glideT = setTimeout(() => w.el.classList.remove("ws-anim"), 470); }
  }

  /** Açılışta pencereler sırayla kurulur (oturumun ilk açılış ekranı bitince). */
  assemble() {
    const list = [...this.wins.values()].filter((w) => !w.hidden && this.onDesk(w));
    list.forEach((w) => w.el.classList.add("ws-pre"));
    const go = () => {
      if (!this.on) return;
      this.ready = true;
      list.forEach((w, i) => this.build(w, { sound: i % 2 ? null : "tick", delay: 80 + i * 80 }));
      setTimeout(() => {
        if (!this.on) return;
        play("ready"); setTimeout(() => this.selfCheck(), 900);
        this.notify({ title: "JARVIS OS ÇEVRİMİÇİ", text: "Menü: Ctrl+Alt+Boşluk · masaüstleri: Ctrl+Alt+←/→ · düzen: ▦", kind: "ok", quiet: true, ttl: 5000 });
      }, 260 + list.length * 80);
    };
    const boot = document.getElementById("boot");
    if (!boot || boot.classList.contains("done")) { go(); return; }
    const t0 = Date.now();
    const wait = () => (boot.classList.contains("done") || Date.now() - t0 > 9000 ? go() : (this.bootT = setTimeout(wait, 120)));
    wait();
  }

  /** Açılışta terminal gerçek bir denetim yapar: ekran, depo, 3B, ağ, sunucu, projeler, yapay zekâ. */
  async selfCheck() {
    if (!this.on || this.checked) return; this.checked = true; this.log("cmd", "tanı");
    try { for (const l of await diagnose(this, (x) => this.log("out", x))) this.log("out", l); } catch (e) { this.log("err", e.message); }
  }

  // ------------------------------------------------- yapıştırma ve düzen
  ghost(gh, zone) {
    if (!gh) return;
    gh.classList.toggle("hidden", !zone);
    if (zone) { const [x, y, ww, hh] = SNAP[zone]; Object.assign(gh.style, { left: x + "%", top: y + "%", width: ww + "%", height: hh + "%" }); }
  }

  /** "sağa al", "sola yasla", "ortaya": boyutunu koruyarak taşır; o yanda sohbet varsa pencere sohbetin yanına gelir. */
  moveSide(w, side = "") {
    const s = String(side).toLocaleLowerCase("tr"), c = this.wins.get("comms"), C = c && w !== c && !c.hidden && this.onDesk(c) ? this.rectOf(c) : null, L = C && C[0] < 20 && C[2] < 60 ? C[0] + C[2] + 0.5 : 0.4, R = C && C[0] > 40 ? C[0] - 0.5 : 99.6; w.max = false; this.take(w); let [x, y, ww, hh] = this.rectOf(w);
    if (/sağ|right/.test(s)) x = R - ww; if (/sol|left/.test(s)) x = L; if (/yuk|üst|top/.test(s)) y = 0.8; if (/aşa|alt|bottom/.test(s)) y = 99.4 - hh; if (/orta|cent/.test(s)) { x = L + (R - L - ww) / 2; y = (100 - hh) / 2; }
    w.rect = [clamp(x, 0, 99), clamp(y, 0, 96), ww, hh]; w.moved = true; w.touch = Date.now(); this.glide([w]); this.place(w); this.focus(w); play("snap"); this.save(); this.onPanelTouch?.(w.id);
  }

  snapTo(w, zone, before) {
    this.take(w);
    if (zone === "max") { w.rect = before.slice(); w.max = true; w.prev = null; }
    else { w.prev = before.slice(); w.rect = SNAP[zone].slice(); w.max = false; }
    this.glide([w]); this.place(w); this.focus(w); play("snap");
    if (w.app) setTimeout(() => dispatchEvent(new Event("resize")), 430);
  }

  toggleMax(w) {
    if (!w) return;
    w.max = !w.max;
    this.glide([w]); this.place(w); this.focus(w); play("max");
    if (w.app) setTimeout(() => dispatchEvent(new Event("resize")), 430);
  }

  /** Katman sırası: çerçevesiz sahneler altta, yerleşik pencereler düzendeki sırasıyla, paneller ve uygulamalar önde, sohbet en üstte. */
  stack() {
    const rank = (w) => (w.holo ? 0 : w.dyn || w.app ? 1e6 + (+w.el.style.zIndex || 0) : 100 + (w.def.z || 50));
    for (const w of [...this.wins.values()].filter((w) => w.id !== "comms").sort((a, b) => rank(a) - rank(b))) w.el.style.zIndex = ++this.z;
    this.raiseChat();
  }
  raiseChat() { for (const id of ["orb", "comms"]) { const w = this.wins.get(id); if (w && !w.hidden) w.el.style.zIndex = ++this.z; } this.coverSoon(); }   // küre ve dikte hep önde

  /** Pencereleri düzenler: "tile" ızgara (sohbet ve uygulamalar önde), "focus" odaktaki büyük + diğerleri sağda, "collage" açılış düzeni. */
  arrange(mode = "collage") {
    if (mode === "reset") { this.reset(); return 0; } this.dropScene(20000);
    const rank = (w) => (w.id === "comms" ? 0 : w.app ? 1 : w.dyn ? 2 : 3);
    let list = [...this.wins.values()].filter((w) => !w.hidden && !w.def.auto && this.onDesk(w)).sort((a, b) => rank(a) - rank(b));
    if (!list.length) return 0;
    const cur = this.wins.get(this.focused);
    let rects;
    if (mode === "focus" && cur && list.includes(cur)) {
      list = [cur, ...list.filter((w) => w !== cur)];
      rects = [[0.3, 0.5, 65.6, 99], ...tileRects(list.length - 1, [66.4, 0.5, 33.3, 99])];
      if (list.length === 1) rects = [MAX_RECT.slice()];
    } else if (mode === "collage") {
      // yerleşik pencereler film düzenine döner; uygulamalar ve paneller üst üste binen kümeye
      const D = this.defs, built = list.filter((w) => D[w.id] && !w.dyn && !w.app);
      const rest = list.filter((w) => !built.includes(w));
      // küme sohbetin solunda kalır: yazma kutusu ve Gönder düğmesi hiç örtülmez
      const cm = list.find((w) => w.id === "comms"), x1 = cm ? clamp(D.comms.rect[0] - 0.6, 40, 99.5) : 99.5;
      const rr = collageRects(rest.length, [8, 1.5, x1 - 8, 96], 5 + rest.length);
      rects = list.map((w) => (built.includes(w) ? D[w.id].rect.slice() : rr[rest.indexOf(w)]));
      for (const w of built) w.moved = false;
      setTimeout(() => { this.stack(); for (const w of rest) w.el.style.zIndex = ++this.z; this.raiseChat(); }, 0);
    } else rects = tileRects(list.length, [0.3, 0.5, 99.4, 99]);
    list.forEach((w, i) => { w.max = false; w.prev = null; w.rect = rects[i]; w.free = mode !== "collage"; });
    this.glide(list); list.forEach((w) => this.place(w));
    this.arranged = { mode, at: performance.now(), n: list.length };
    play("max");
    this.save();
    if (list.some((w) => w.app)) setTimeout(() => dispatchEvent(new Event("resize")), 480);
    this.log("sys", `DÜZEN · ${mode === "focus" ? "ODAK" : mode === "collage" ? "DAĞINIK" : "IZGARA"} · ${list.length} PENCERE`);
    return list.length;
  }

  /** Bu masaüstündeki tüm pencereleri küçültür; tekrar basınca geri getirir. */
  minimizeAll() {
    const vis = [...this.wins.values()].filter((w) => !w.hidden && !w.def.auto && this.onDesk(w));
    if (vis.length) { this.minAll = vis.map((w) => w.id); vis.forEach((w) => this.show(w.id, false)); return vis.length; }
    const ids = this.minAll || [];
    this.minAll = null;
    ids.forEach((id) => this.show(id, true));
    return ids.length;
  }

  // ---------------------------------------------------- sanal masaüstleri
  onDesk(w) { return w.scn ? !w.scn.out : !w.vd || w.vd === this.vd; }

  applyVd(dir = 0) {
    for (const w of this.wins.values()) {
      const on = this.onDesk(w), el = w.el;
      if (on === !el.classList.contains("ws-off")) continue;
      if (!dir || w.hidden || calm()) { el.classList.toggle("ws-off", !on); continue; }
      el.classList.remove("ws-vin", "ws-vout"); el.style.setProperty("--vx", dir * 60 + "px"); void el.offsetWidth;
      if (on) { el.classList.remove("ws-off"); el.classList.add("ws-vin"); setTimeout(() => el.classList.remove("ws-vin"), 420); }
      else { el.classList.add("ws-vout"); setTimeout(() => { el.classList.remove("ws-vout"); if (!this.onDesk(w)) el.classList.add("ws-off"); }, 260); }
    }
    this.tasks();
  }

  setDesk(n) {
    n = wrapDesk(n);
    if (n === this.vd || !this.on) return;
    const dir = n > this.vd ? 1 : -1;
    this.dropScene(); this.vd = n;
    localStorage.setItem(VD_KEY, String(n));
    this.applyVd(dir); this.drawGrid(); this.coverSoon();
    play(dir > 0 ? "deskR" : "deskL");
    this.log("sys", "MASAÜSTÜ " + n + " · " + DESK_NAMES[n]);
    const wall = this.wallText(); if (wall) { wall.classList.remove("on"); void wall.offsetWidth; wall.classList.add("on"); }
    this.stack();
    if (!this.menuEl?.classList.contains("hidden")) this.renderMenu();
  }

  wallText() { if (this.desk) this.desk.dataset.desk = this.vd; const e = this.desk?.querySelector("#ws-wall"); if (e) e.innerHTML = `<b>${String(this.vd).padStart(2, "0")}</b><span>${DESK_NAMES[this.vd]}</span>`; return e; }

  moveToDesk(id, n, follow = false) {
    const w = this.wins.get(id);
    if (!w || w.id === "comms") return false;
    w.vd = wrapDesk(n); w.moved = true;
    this.save();
    if (follow) this.setDesk(w.vd); else this.applyVd(1);
    return true;
  }

  renderVds() {
    const box = this.desk?.querySelector("#ws-vds");
    if (!box) return;
    const cnt = (n) => [...this.wins.values()].filter((w) => w.vd === n && !w.hidden && !w.def.auto).length;
    // diğer masaüstlerinde pencere varsa küçük nokta (sayısı ipucunda)
    box.innerHTML = Array.from({ length: DESKS }, (_, i) => i + 1).map((n) => `<button class="wsb-vd ${n === this.vd ? "cur" : ""}" data-vd="${n}" title="${n} · ${DESK_NAMES[n]} · ${cnt(n)} pencere (Ctrl+Alt+${n})">${n}${n !== this.vd && cnt(n) ? "<i></i>" : ""}</button>`).join("");
    box.querySelectorAll("[data-vd]").forEach((b) => (b.onclick = () => this.setDesk(+b.dataset.vd)));
  }

  // ----------------------------------------------------------- bildirimler
  notesEl() { return this.desk?.querySelector("#ws-notes"); }

  /** Sağ üstte kayarak gelen bildirim + bildirim merkezi kaydı. Jarvis OS kapalıysa false döner. */
  notify({ title = "JARVIS", text = "", kind = "info", quiet = false, ttl = 6500, onClick = null } = {}) {
    if (!this.on || !this.desk) return false;
    const n = { id: ++this.noteSeq, title: String(title).slice(0, 60), text: String(text).slice(0, 260), kind, t: new Date() };
    this.notes.unshift(n);
    if (this.notes.length > 60) this.notes.length = 60;
    const box = this.notesEl();
    if (box && !box.classList.contains("hidden")) this.renderNotes(); else this.unread++;
    this.renderBell();
    const host = this.desk.querySelector("#ws-toasts");
    if (host) {
      const el = document.createElement("div");
      el.className = "ws-toast k-" + kind;
      el.innerHTML = `<i class="tst-ic">${{ error: "⚠", ok: "✓", remind: "⏰", panel: "◧", live: "◉" }[kind] || "✦"}</i><div class="tst-tx"><b></b><p>${esc(n.text)}</p></div><button class="ws-b" aria-label="Kapat">✕</button><i class="tst-bar" style="animation-duration:${ttl}ms"></i>`;
      host.prepend(el);
      while (host.children.length > 4) host.lastElementChild.remove();
      this.decode(el.querySelector("b"), n.title.toLocaleUpperCase("tr"), 380);
      const kill = () => { if (!el.isConnected) return; el.classList.add("out"); setTimeout(() => el.remove(), 260); };
      el.querySelector("button").onclick = (e) => { e.stopPropagation(); kill(); };
      el.onclick = () => { kill(); if (onClick) onClick(); else this.toggleNotes(true); };
      setTimeout(kill, ttl);
    }
    if (!quiet) play(kind === "error" ? "alert" : "notify");
    return true;
  }

  renderBell() {
    const b = this.desk?.querySelector("#ws-ncount");
    if (b) { b.textContent = this.unread; b.parentNode.classList.toggle("has", this.unread > 0); }
  }

  renderNotes() {
    const box = this.notesEl();
    if (!box) return;
    const tm = (d) => d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
    box.innerHTML = `<div class="wsn-head"><b>BİLDİRİMLER</b><span>${this.notes.length}</span><button class="wsb-b" data-n="clear">TEMİZLE</button></div><div class="wsn-list">` +
      (this.notes.length ? this.notes.map((n) => `<div class="wsn-it k-${esc(n.kind)}"><time>${tm(n.t)}</time><b>${esc(n.title)}</b><p>${esc(n.text)}</p></div>`).join("") : `<div class="wsn-empty">Bildirim yok.</div>`) + "</div>";
    box.querySelector('[data-n="clear"]').onclick = () => { this.notes = []; this.renderNotes(); };
  }

  toggleNotes(on) {
    this.dockShow();
    const box = this.notesEl();
    if (!box) return;
    const show = on ?? box.classList.contains("hidden");
    if (show === !box.classList.contains("hidden")) return;
    box.classList.toggle("hidden", !show);
    this.desk.querySelector('[data-x="notes"]')?.classList.toggle("on", show);
    if (show) { this.unread = 0; this.renderBell(); this.renderNotes(); this.menu(false); }
    play(show ? "open" : "close");
  }

  // ------------------------------------------------------------ ses tayfı
  /** n bantlık ses tayfı (0..1): Canlı Mod'un gerçek ses çıkışı varsa ondan, yoksa duruma göre üretilir. */
  spectrum(n, time) {
    if (this.specAt === time && this.specN === n) return this.specOut;
    this.specAt = time; this.specN = n;
    return (this.specOut = this.spectrum0(n, time));
  }

  spectrum0(n, time) {
    if (this.spec?.length !== n) { this.spec = new Float32Array(n); this.specT = new Float32Array(n); }
    const out = this.spec, tgt = this.specT, raw = this.audioTap?.();
    const st = this.state;
    if (raw && raw.length && raw.some((v) => v > 8)) {
      for (let i = 0; i < n; i++) {
        const m = (i < n / 2 ? i : n - 1 - i) / (n / 2);   // ayna: iki yarım simetrik
        tgt[i] = (raw[Math.min(raw.length - 1, Math.floor(m ** 1.6 * raw.length * 0.55))] || 0) / 255;
      }
    } else {
      const amp = st === "speaking" ? 0.8 : st === "listening" ? 0.28 : st === "thinking" || st === "acting" ? 0.16 : 0.03;
      const syl = st === "speaking" ? 0.45 + 0.55 * Math.abs(Math.sin(time * 5.9) * Math.sin(time * 2.3 + 1)) : 1;
      for (let i = 0; i < n; i++) {
        const half = Math.min(i, n - 1 - i) / (n / 2);
        const w = (Math.sin(i * 0.9 + time * 7.1) * 0.5 + 0.5) * (Math.sin(i * 0.37 - time * 4.3) * 0.5 + 0.5);
        const think = st === "thinking" || st === "acting" ? Math.max(0, Math.sin((i / n) * TAU * 3 - time * 3)) ** 3 * 0.3 : 0;
        tgt[i] = amp * syl * (0.25 + 0.75 * w) * (1 - half * 0.55) + think;
      }
    }
    let sum = 0;
    for (let i = 0; i < n; i++) { const t = tgt[i]; out[i] += (t - out[i]) * (t > out[i] ? 0.5 : 0.12); sum += out[i]; }
    return sum / n > 0.012 ? out : null;
  }

  // ------------------------------------------------- Jarvis'in OS kontrolü
  /** Pencereyi id, kod ya da başlıkla bulur ("harita", "C-01", "sohbet"…). */
  /** Bu masaüstünde sıradaki (d: 1) ya da önceki (-1) pencereyi öne alır → pencere. */
  cycle(d = 1) { const L = [...this.wins.values()].filter((w) => !w.hidden && !w.def.auto && this.onDesk(w)), i = L.findIndex((w) => w.id === this.focused), w = L[(i + d + L.length) % L.length]; if (w) this.show(w.id, true); return w || null; }

  findWin(q) {
    const s = String(q ?? "").trim().toLocaleLowerCase("tr");
    if (!s) return this.wins.get(this.focused) || null;
    if (/^(son )?panel$/.test(s)) return this.lastPanel();
    const alias = { radar: "radar", "halka radar": "radar", olaylar: "olay", olay: "olay", komuta: "komut", komutlar: "komut", saatler: "saat", yoğunluk: "saat", kod: "code", code: "code", hologram: "proje", proje: "proje", şema: "proje", göstergeler: "graphs", sohbet: "comms", chat: "comms", iletişim: "comms", terminal: "term", sistem: "sys", ekran: "screen", ses: "globe", küre: "orb", orb: "orb", küreyi: "orb", çekirdek: "globe", akış: "akis", hücreler: "hucre", hücre: "hucre", çekirdekler: "core", modlar: "modes", yetenekler: "nodes", "sinir ağı": "nodes", işlemler: "proc", bağlantı: "net", ağ: "net", dal: "dal", dallar: "dal", dallarım: "dal", "dallı pencereler": "dal", telemetri: "graphs", aktivite: "activity", oyun: "game", "hızlı komut": "quick", "hızlı komutlar": "quick", gün: "gun", günüm: "gun", gününüz: "gun", bugün: "gun", atölye: "atolye", parçalar: "parca", görünüşler: "gorunus", "yakın plan": "yakin", yakınplan: "yakin", detay: "yakin", dünya: "dunya", yerküre: "dunya", dizin: "dizin", projeler: "galeri", galeri: "galeri" };
    const id = alias[s] || s;
    if (this.wins.has(id)) return this.wins.get(id);
    if (this.wins.has("app-" + id)) return this.wins.get("app-" + id);
    const all = [...this.wins.values()];
    return all.find((w) => w.def.code?.toLocaleLowerCase("tr") === s)
      || all.find((w) => w.def.title?.toLocaleLowerCase("tr") === s)
      || all.find((w) => w.def.title?.toLocaleLowerCase("tr").includes(s) || s.includes(w.def.title?.toLocaleLowerCase("tr") || "\u0000"))
      || null;
  }

  findApp(q) {
    const s = String(q ?? "").trim().toLocaleLowerCase("tr");
    if (!s) return null;
    const alias = { "3d": "3d", "3 boyutlu": "3d", "üç boyutlu": "3d", model: "3d", harita: "map", navigasyon: "nav", "yol tarifi": "nav", kimya: "chem", fizik: "phys", simülatör: "sim", arduino: "sim", web: "web", "web ajanı": "web", ayarlar: "settings", eşleştir: "pair", canlı: "live", "canlı mod": "live", sohbet: "chat" };
    const id = alias[s] || s;
    return this.apps.find((a) => a.id === id) || this.apps.find((a) => a.title.toLocaleLowerCase("tr") === s) || this.apps.find((a) => a.title.toLocaleLowerCase("tr").includes(s)) || null;
  }

  /** Jarvis OS kapalıyken (telefon) üstte duran uygulama: adıyla ya da q boşsa en üstteki → { title, close } */
  overlay(q = "") {
    const $ = (s) => document.querySelector(s), hide = (s) => () => $(s).classList.add("hidden");
    const open = [...Object.entries(APPS).map(([id, a]) => ({ el: document.getElementById(id), id, title: a.title, close: () => $(a.close)?.click() })), { el: $("#projects"), id: "files", title: "PROJELER", close: hide("#projects") }, { el: $("#pair"), id: "pair", title: "EŞLEŞTİRME", close: hide("#pair") }, { el: $("#settings"), id: "settings", title: "AYARLAR", close: () => $("#settings-close")?.click() }]
      .filter((x) => x.el && !x.el.classList.contains("hidden") && x.el.getClientRects().length); if (!q) return open.at(-1) || null;
    const app = this.findApp(q), s = String(q).toLocaleLowerCase("tr"); return open.find((x) => x.title === app?.title || x.id === app?.id || x.title.toLocaleLowerCase("tr").includes(s)) || null;
  }

  /** os_control aracının istekleri (Jarvis kendi masaüstünü yönetir). Sonuç metni döner. */
  control(ev = {}) {
    const extra = this.extra?.(ev); if (extra !== undefined) return extra;   // proje sahnesi ve panel komutları (os-control.js)
    const a = String(ev.action || "").toLowerCase(), target = ev.target ?? ev.window ?? ev.app ?? "";
    const needOs = () => { if (!this.on) throw new Error("Jarvis OS kapalı (klasik görünüm)"); };
    switch (a) {
      case "open_app": {
        const app = this.findApp(target);
        if (app) { app.open(); return "açıldı: " + app.title; }
        const w = this.on && this.findWin(target);
        if (w) { this.show(w.id, true); return "gösterildi: " + w.def.title; }
        throw new Error("uygulama bulunamadı: " + target);
      }
      case "close_window": case "minimize_window": case "focus_window": case "maximize_window": {
        needOs(); if (a === "focus_window" && /^(next|prev)$/.test(target)) { const q = this.cycle(target === "next" ? 1 : -1); if (!q) throw new Error("Bu masaüstünde açık pencere yok, efendim."); const s = String(q.def.title || "Pencere").toLocaleLowerCase("tr"); return s.charAt(0).toLocaleUpperCase("tr") + s.slice(1) + " ekranda"; }
        const w = this.findWin(target);
        if (!w) throw new Error(/^(son )?panel$/i.test(target) ? "Açık panel yok, efendim." : "pencere bulunamadı: " + (target || "(odaktaki)"));
        if (w.dyn) { w.touch = Date.now(); this.onPanelTouch?.(w.id); }
        if (a === "focus_window") { this.show(w.id, true); return "öne alındı: " + w.def.title; }
        if (w.id === "dal") { this.show("dal", a === "maximize_window"); return (a === "maximize_window" ? "gösterildi: " : "kapatıldı: ") + w.def.title; } if (a === "maximize_window") { if (w.hidden) this.show(w.id, true); if (!w.max) this.toggleMax(w); return "büyütüldü: " + w.def.title; }
        if (a === "close_window" && w.dyn) { this.removeWindow(w.id, true); return "kapatıldı: " + w.def.title; }
        if (a === "close_window" && w.app) { const x = w.el.querySelector(APPS[w.el.id]?.close || "[data-a='close']"); if (x) x.click(); else w.el.remove(); return "kapatıldı: " + w.def.title; }
        this.show(w.id, false); return "küçültüldü: " + w.def.title;
      }
      case "restore_window": {
        needOs(); const w = this.findWin(target); if (!w) throw new Error("pencere bulunamadı: " + (target || "(odaktaki)"));
        if (w.dyn) this.onPanelTouch?.(w.id); if (w.hidden) this.show(w.id, true); if (w.max) this.toggleMax(w); else if (w.dyn) { const [x, y, ww, hh] = w.rect; w.rect = [x + ww * 0.12, y + hh * 0.12, Math.max(16, ww * 0.76), Math.max(18, hh * 0.76)]; this.glide([w]); this.place(w); }
        return "eski boyutunda: " + w.def.title;
      }
      case "snap_window": { needOs(); const w = this.findWin(target); if (!w) throw new Error("pencere bulunamadı: " + (target || "(odaktaki)")); if (w.id === "dal") throw new Error("Dallar ekranı yerinde durur, efendim."); this.moveSide(w, ev.mode); return "taşındı: " + w.def.title; }
      case "notes": needOs(); this.toggleNotes(true); return "bildirimler açık";
      case "minimize_all": needOs(); return this.minimizeAll() + " pencere";
      case "arrange": needOs(); return this.arrange(["focus", "reset", "tile", "collage"].includes(ev.mode) ? ev.mode : "collage") + " pencere düzenlendi";
      case "second_screen": this.openScreen2().catch(() => {}); return this.s2Live() ? "2. monitör zaten açık" : "2. monitör açılıyor";
      case "switch_desktop": needOs(); this.setDesk(+ev.n || +target || 1); return "masaüstü " + this.vd;
      case "move_to_desktop": {
        needOs();
        const w = this.findWin(target);
        if (!w) throw new Error("pencere bulunamadı: " + target);
        if (!this.moveToDesk(w.id, +ev.n || 2, ev.follow !== false)) throw new Error("bu pencere taşınamaz");
        return `${w.def.title} → masaüstü ${w.vd}`;
      }
      case "notify":
        if (!this.notify({ title: ev.title || "JARVIS", text: ev.text || "", kind: ev.kind || "info" })) throw new Error("Jarvis OS kapalı");
        return "bildirim gösterildi";
      case "fullscreen": this.fullscreen(); return "tam ekran değişti";
      case "reset_layout": needOs(); this.reset(); return "düzen sıfırlandı";
      case "scene": {   // "ağ sahnesi", "ana sahneye dön", "sahneleri kapat"
        needOs(); if (/^(off|kapal[ıi]|kapat)$/i.test(ev.mode || "")) { setSceneMode("off"); this.scenes?.hold(""); return "ekran sabit kalacak"; }
        if (/^(on|auto|task|aç[ıi]k|otomatik)$/i.test(ev.mode || "")) { setSceneMode(ev.mode === "task" ? "task" : "all"); this.scenes?.hold(""); return "ekran işe göre kendiliğinden düzenlenecek"; }
        const name = sceneOf(ev.mode || target); if (!name) throw new Error("öyle bir sahne yok"); if (this.vd !== 1) this.setDesk(1); if (!(this.scenes ? this.scenes.hold(name) : this.scene(name))) throw new Error("bu sahne şu an kurulamıyor"); return SCENE_TR[name] + " ekranda";
      }
      case "glass": return "saydamlık: " + GLASS[this.glass(/^(more|less|\d)$/.test(ev.mode) ? ev.mode : /^(off|kapal[ıi])$/i.test(ev.mode) ? 0 : 2)].toLocaleLowerCase("tr");
      case "list": {
        const ws = [...this.wins.values()].map((w) => `${w.def.code} ${w.def.title}${w.hidden ? " (küçük)" : ""}${w.vd ? " @" + w.vd : ""}`);
        return `masaüstü ${this.vd} · ` + ws.join(", ");
      }
      default: throw new Error("bilinmeyen eylem: " + a);
    }
  }

  // ---------------------------------------------------------- arka plan
  /** Zemin masaüstüne ve sahneye göre değişir; yenisi arkadaki tuvale çizilir, sonra ikisi yumuşakça yer değiştirir. */
  drawGrid() {
    const [a, b] = (this.grids ||= [...(this.desk?.querySelectorAll("#ws-grid, #ws-grid2") || [])]); if (!a) return; const c = a.classList.contains("on") ? b : a, old = c === a ? b : a, scn = this.vd === 1 && this.scn && this.scn !== "ana" ? this.scn : this.vd;
    const dpr = Math.min(1.5, devicePixelRatio || 1), sp = splitOf(this.form); c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    const g = c.getContext("2d"); g.scale(dpr, dpr); ground(g, innerWidth, innerHeight, scn, { top: parseInt(this.desk.style.getPropertyValue("--ws-top"), 10) || 44, bar: dockH() + stepH(), k: chromeK(), u: this.fu, split: sp }); c.classList.add("on"); old.classList.remove("on");
    document.getElementById("top")?.style.setProperty("--sp", String(Math.round(sp * 1000) / 10));
  }

  // ----------------------------------------------------------- olaylar
  setState(s) {
    this.state = s; this.scenes?.state(s);
    this.s2Send({ t: "state", s });
    this.desk?.setAttribute("data-state", s); if (s === "speaking" || s === "listening") this.lift("globe");
    const b = this.desk?.querySelector("#ws-state");
    if (b) { b.textContent = STATE_LABEL[s] || s.toUpperCase(); b.dataset.s = s; }
    // düşünürken arada kısa "hesaplama" cıvıltısı
    clearInterval(this.computeT);
    if (this.on && (s === "thinking" || s === "acting")) { play("compute"); this.computeT = setInterval(() => play("compute"), 2300); }
  }

  telemetry(rows) {
    const pct = (name) => rows.find((r) => String(r[0]).toUpperCase().startsWith(name))?.[2];
    const push = (arr, v) => { if (Number.isFinite(v)) { arr.push(v); if (arr.length > 120) arr.shift(); } };
    push(this.tele.cpu, pct("CPU")); push(this.tele.ram, pct("RAM"));
    const third = rows.find((r) => !/^(CPU|RAM)/i.test(String(r[0])) && Number.isFinite(r[2]));
    if (third) { this.tele.xName = String(third[0]).toLocaleUpperCase("tr").slice(0, 5); push(this.tele.x, third[2]); }
  }

  log(kind, text) {
    const t = new Date().toLocaleTimeString("tr-TR", { hour12: false });
    this.lines.push([t, kind, String(text).replace(/\s+/g, " ").slice(0, 220), Date.now()]);
    this.s2Send({ t: "log", k: kind, x: String(text).slice(0, 220) });
    if (this.lines.length > 400) this.lines.splice(0, this.lines.length - 400);
    const k = { you: "m", ai: "m", tool: "t", err: "e" }[kind]; if (k) { const H = this.hourly(), h = new Date().getHours(), q = (H.h[h] ||= { m: 0, t: 0, e: 0 }); q[k]++; try { localStorage.setItem(HOURS_KEY, JSON.stringify(H)); } catch { /* kota */ } }
    if (this.on) { this.renderTerm(); if (this.ready) play("type"); }
  }

  /** Bugünün saat saat sayıları { d: gün, h: [{ m: mesaj, t: araç, e: hata }…24] }: SAATLER penceresi. Gün değişince sıfırlanır. */
  hourly() {
    const d = new Date().toDateString(); if (this.hours?.d === d) return this.hours; let H = null; try { H = JSON.parse(localStorage.getItem(HOURS_KEY) || "null"); } catch { /* bozuk kayıt */ }
    return (this.hours = H?.d === d && Array.isArray(H.h) ? H : { d, h: Array(24).fill(null) });
  }

  renderTerm() {
    if (!this.termEl) return;
    this.termEl.innerHTML = logHtml(this.lines, this.ready);
    this.termEl.parentNode.scrollTop = 1e9;
  }

  /** Terminalin solundaki döküm: son olay satırının gerçek baytları (UTF-8, onaltılık), satır satır akar. */
  hexTick() {
    if (!this.hexEl || !this.visible("term")) return; const L = this.lines.at(-1); if (!L) return; const R = (this.hexRows ||= []);
    if (this.hexOf !== L) { this.hexOf = L; this.hexB = new TextEncoder().encode(L[2]); this.hexI = 0; }
    if (this.hexI >= this.hexB.length) return;
    const b = this.hexB.slice(this.hexI, this.hexI + 4); this.hexI += 4; R.push([...b].map((v) => v.toString(16).toUpperCase().padStart(2, "0")).join(" ")); if (R.length > 60) R.shift(); this.hexEl.textContent = R.join("\n");
  }

  /** Jarvis'in yazdığı kod KOD penceresinde (ve 2. monitörde) harf harf yazılır. */
  pushCode(text, lang = "", title = "") {
    if (!String(text || "").trim()) return;
    this.code?.push(text, lang, title); this.callIn("code"); this.lift("code"); this.onCode?.(text, lang, title);
    this.s2Send({ t: "code", text: String(text).slice(0, 24000), lang, title });
    const w = this.wins.get("code");
    if (w && w.hidden && this.on && this.ready && this.onDesk(w)) this.show("code", true);
  }

  watchBattery() {
    if (this.batOn) return; this.batOn = true;
    navigator.getBattery?.().then((b) => { const up = () => { this.ltele.bat = b.level * 100; }; up(); b.addEventListener("levelchange", up); }).catch(() => {});
  }
  /** Bu cihazın kendi ölçümleri: akıcılık, bellek (yoksa olay sayısı), pil ya da ağ. PC yokken göstergeler bunları yazar. */
  localTele(t, dt) {
    const L = this.ltele, ms = dt > 0 ? (dt < 1 ? dt * 1000 : dt) : 33;
    this.fpsE = this.fpsE ? this.fpsE * 0.94 + Math.min(60, 1000 / ms) * 0.06 : 30;
    if (t - (this.lteleT || 0) > 2) {
      this.lteleT = t;
      L.fps = clamp((this.fpsE / 30) * 100, 0, 100);
      const pm = performance.memory;
      if (pm?.totalJSHeapSize) { L.memName = "BELLEK"; L.mem = (pm.usedJSHeapSize / pm.totalJSHeapSize) * 100; }
      else { L.memName = "OLAY"; const now = Date.now(); L.mem = Math.min(100, this.lines.filter((x) => now - (x[3] || 0) < 60000).length * 6); }
      if (!Number.isFinite(L.bat)) { L.batName = "AĞ"; L.netV = navigator.onLine === false ? 0 : Math.min(100, (navigator.connection?.downlink || 10) * 10); }
      L.fpsH.push(L.fps); L.memH.push(L.mem);
      if (L.fpsH.length > 120) { L.fpsH.shift(); L.memH.shift(); }
    }
  }
  // ------------------------------------------------------------ küre
  /**
   * Küre filmdeki gibi arada sırada çıkar (1:09-1:34): konuşurken ve dinlerken tüylü küre, sözden sonra birkaç saniye pürüzsüz hâli, iş
   * sürerken tarayıcı çark; boştayken de dakikada bir kısa süre başka bir hâliyle görünür. Yeri hep sohbetin altıdır, yazıyı örtmez.
   */
  orbTick(t) {
    const w = this.wins.get("orb"); if (!w || w.def.none || !this.ready) return; const o = (this.orb ||= { next: t + 12, until: -1, talk: -1e9, work: -1e9, pin: -1e9, mute: -1e9, st: "", at: t, n: 0 }), st = this.state, m = orbMode();
    if (st !== o.st) { o.st = st; o.at = t; } if (st === "speaking" || (st === "listening" && t - o.at < 14)) o.talk = t; if (st === "thinking" || st === "acting") o.work = t;
    if (this.orbCue) { o.talk = t; this.orbCue = false; } const talk = t - o.talk < 7, work = t - o.work < 4; if (talk || work) o.next = Math.max(o.next, t + 38);
    if (t > o.next) { o.n++; o.until = t + 11; o.next = t + 52 + (o.n % 3) * 9; } const on = t < o.pin || (m !== "off" && t > o.mute && !this.visible("globe") && (m === "on" || talk || work || t < o.until));
    o.view = work && !(t - o.talk < 1.2) ? "wheel" : talk ? (t - o.talk < 0.6 ? st : t - o.talk < 3 ? "speaking" : "idle") : ["idle", "wheel", "listening", "speaking"][o.n % 4]; o.quiet = t - o.talk > 0.6;
    if (on === !w.hidden) return; clearTimeout(o.T);
    if (on) { w.hidden = false; o.born = t; w.el.classList.remove("hidden", "ws-off", "ws-out"); this.place(w); w.el.style.zIndex = ++this.z; this.raiseChat(); this.build(w, { sound: talk || work ? null : "scene" }); }
    else { w.hidden = true; this.vanish(w, () => { if (w.hidden) w.el.classList.add("hidden"); }, { sound: false }); }
  }
  /** "Küreyi göster": bir dakika kalır · "küreyi kapat": on dakika çıkmaz. */
  orbPin(on = true) { const t = performance.now() / 1000, o = this.orb; if (on && orbMode() === "off") orbMode("auto"); if (!o) return; o.pin = on ? t + 60 : -1e9; o.mute = on ? -1e9 : t + 600; if (!on) o.until = -1; this.orbTick(t); }

  /** Her karede: örtme payları, göstergeler, küre, 2. monitöre ses tayfı. */
  frameTick(t, dt) {
    if (this.coverDirty) this.covers(); this.frames(performance.now(), Math.min(0.1, dt || 0.033)); this.orbTick(t); if (t - (this.meterT || 0) > 0.2) { this.meterT = t; this.meters(); if (this.scn === "proje" && this.bigNow() !== !!this.scnBig) this.scene("proje"); }
    this.localTele(t, dt);
    if (this.s2Live() && t - (this.s2SpecT || 0) > 0.08) {
      this.s2SpecT = t;
      const sp = this.spectrum(96, t);
      if (sp || this.s2SpecOn) this.bc.postMessage({ t: "spec", a: sp ? Array.from({ length: 48 }, (_, i) => Math.round(sp[i * 2] * 100) / 100) : null });
      this.s2SpecOn = !!sp;
    }
  }

  /** Pencerenin altındaki kalın çubuğun gerçek ölçüsü (0-100): işlemci, bellek, işlerin tamamlanma payı, incelenen parça… Yoksa null. */
  meterOf(id, code = this.code) {
    const T = this.tele, L = this.ltele, B = this.bench, P = this.procs;
    switch (id) {
      case "gun": { const d = new Date(); return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100; } case "sys": return T.cpu.at(-1) ?? L.fps; case "graphs": return T.ram.at(-1) ?? L.mem;
      case "core": { const d = [...document.querySelectorAll("#providers .dot")]; return d.length ? (d.filter((x) => x.classList.contains("on")).length / d.length) * 100 : 0; }
      case "globe": return clamp((this.specOut?.reduce((a, v) => a + v, 0) / Math.max(1, this.specOut?.length || 1)) * 240, 0, 100);
      case "proc": return P.length ? (P.filter((q) => q.t1).length / P.length) * 100 : 100;
      case "code": return code?.progress?.() ?? null;
      case "proje": return (B?.share?.() ?? 0) * 100;
      case "term": return Math.min(100, this.lines.length / 4);
      case "dizin": case "dizin1": return null;
      case "parca": case "sutun": { const l = B?.items?.() || []; return l.length ? ((B.colAt(l) + 1) / l.length) * 100 : 0; }
      case "gorunus": case "gorus": return ((B?.viewIx ?? 0) + 1) * (100 / 3);
      case "yakin": case "yakin1": return (((B?.zi ?? 0) + 1) / Math.max(1, B?.sc ? B?.cl?.length || 1 : B?.prj?.code?.length || 1)) * 100;
      case "dunya": { const d = new Date(); return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100; }
      case "nodes": return Math.min(100, this.nodes.used() * 8);
      case "radar": return T.cpu.at(-1) ?? L.fps; case "dizi": case "hal1": return T.ram.at(-1) ?? L.mem; case "hal2": { const d = new Date(); return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100; } case "komut": return B?.list?.length ? ((B.i + 1) / B.list.length) * 100 : 100; case "saat": return ((new Date().getHours() + 1) / 24) * 100;
      case "akis": { const n = Date.now(); return Math.min(100, this.lines.filter((l) => n - (l[3] || 0) < 600000).length * 2); } case "hucre": return B?.sc?.parts?.length ? 100 * Math.min(1, B.sc.parts.length / 60) : null;
      case "olay": { const n = Date.now(); return Math.min(100, this.lines.filter((l) => n - (l[3] || 0) < 60000).length * 5); }
      case "comms": return this.planF != null ? this.planF * 100 : null;
    }
    return null;
  }
  /** Film pencerelerindeki yazılar, hepsi gerçek: [başlık, küçük alt başlık, alt çubuğun etiketi]. null: dokunma. v: çubuğun değeri, y: kaydırma yeri. */
  captionOf(w, v, y = null) {
    const B = this.bench, p = B?.prj, L = this.link || {}, up = (s) => String(s ?? "").toLocaleUpperCase("tr"), pc = (k) => (Number.isFinite(v) ? `${k} %${Math.round(v)}` : k), code = this.code?.info?.(), face = p ? (p.face === "body" ? "GÖVDE" : p.circuit ? "DEVRE" : p.spec ? "3D MODEL" : "YAZILIM") : "";
    switch (w.id) {
      case "proje": return [up(p?.name || "PROJE"), `${face} / ${B?.label || "HAZIR"}`, B?.list.length ? `PROJE ${B.i + 1}/${B.list.length}` : "ÖRNEK"];
      case "sutun": case "parca": { const l = B?.items?.() || [], i = l.length ? B.colAt(l) : -1; return [w.id === "sutun" ? up(p?.name || "PARÇALAR") : "PARÇALAR", w.id === "sutun" ? "PARÇALAR / PATLATILMIŞ" : up(p?.name || ""), l.length ? `PARÇA ${i + 1}/${l.length}` : "PARÇA"]; }
      case "gorunus": case "gorus": return [w.id === "gorus" ? up(p?.name || "GÖRÜNÜŞ") : "GÖRÜNÜŞLER", B?.sc ? ["ÜST", "ÖN", "YAN"][B.viewIx ?? 0] + " GÖRÜNÜŞ" : "SATIR SAYISI", B?.sc ? `GÖRÜNÜŞ ${(B.viewIx ?? 0) + 1}/3` : "DOSYALAR"];
      case "yakin": case "yakin1": { const l = B?.cl || [], q = l[B?.zi]; return ["YAKIN PLAN", up(q?.name || p?.name || ""), l.length && B?.sc ? `PARÇA ${(B.zi ?? 0) + 1}/${l.length}` : "DOSYA"]; }
      case "dizin": case "dizin1": return ["DİZİN", "PROJE DOSYALARI", `${(B?.list || []).reduce((a, q) => a + (q.files || []).length, 0)} DOSYA`];
      case "code": return ["KOD", code?.file || "BEKLEMEDE", code?.total ? `${code.pos}/${code.total}` : "KOD"];
      case "term": return ["TERMİNAL", "JARVIS@OS", `${this.lines.length} SATIR`];
      case "globe": return ["SES", STATE_LABEL[this.state] || up(this.state), pc("SES")];
      case "sys": return ["SİSTEM", up(L.host || L.where || ""), pc(this.tele.cpu.length ? "İŞLEMCİ" : "AKICILIK")];
      case "gun": return ["GÜNÜNÜZ", up(new Date().toLocaleDateString("tr-TR", { weekday: "long" })), pc("GÜN")];
      case "comms": { const n = document.querySelectorAll("#chat .msg").length; return ["İLETİŞİM", up(L.brain || ""), n ? `${n} MESAJ` : "HAZIR"]; }
      case "graphs": return ["TELEMETRİ", up(L.host || L.where || ""), pc(this.tele.ram.length ? "BELLEK" : this.ltele.memName)];
      case "proc": { const P = this.procs, d = P.filter((q) => q.t1).length; return ["İŞLEMLER", P.length > d ? `${P.length - d} SÜRÜYOR` : "BOŞTA", `BİTEN ${d}/${P.length}`]; }
      case "nodes": return ["YETENEKLER", "BU OTURUM", `${this.nodes.used()} ARAÇ`];
      case "core": return ["ÇEKİRDEKLER", up(L.brain || ""), pc("HAZIR")];
      case "dunya": return ["DÜNYA", "GÜNEŞ VE GECE", pc("GÜN")];
      case "radar": return ["HALKA RADAR", up(L.host || L.where || ""), pc(this.tele.cpu.length ? "İŞLEMCİ" : "AKICILIK")];
      case "olay": { const n = Date.now(), k = this.lines.filter((l) => n - (l[3] || 0) < 60000).length; return ["OLAYLAR", "SON 1 DK", `${k} OLAY`]; }
      case "akis": return ["AKIŞ", "SÖZ, ARAÇ, YANIT", `${this.lines.length} OLAY`];
      case "dizi": return ["İŞLEMCİ VE BELLEK", "", pc("BELLEK")];
      case "hal1": return [this.tele.ram.length ? "BELLEK" : this.ltele.memName, "", pc("DOLU")]; case "hal2": return ["GÜN", "", pc("GEÇEN")];
      case "hucre": return ["HÜCRELER", up(p?.name || ""), p ? `${B?.sc?.parts?.length || B?.items?.()?.length || 0} PARÇA` : "PARÇA"];
      case "komut": return ["KOMUTA", "SÖYLEYİN YA DA DOKUNUN", B?.list?.length ? `PROJE ${B.i + 1}/${B.list.length}` : "KOMUTLAR"];
      case "saat": { const H = this.hourly().h.reduce((a, q) => a + (q ? q.m + q.t + q.e : 0), 0); return ["SAATLER", "BUGÜN", `${H} KAYIT`]; }
    }
    if (w.dyn) { const m = Math.floor((Date.now() - (w.born || Date.now())) / 60000); return [null, null, y != null ? `SAYFA %${Math.round(y * 100)}` : m ? `${m} DK ÖNCE` : "YENİ"]; }
    return [null, null, y != null ? `SAYFA %${Math.round(y * 100)}` : w.def.code];
  }
  /** Üst çubuğun kömür gri kısmındaki satırlar: o anki gerçek ayarlar (beyin, ses, çıktı, sıradaki iş). */
  settingRows() {
    const L = this.link || {}, B = this.bench, p = B?.prj, D = this.day?.() || {}, n = D.next, up1 = (t) => { const m = Math.max(1, Math.round((t - Date.now()) / 60000)); return m < 60 ? m + " dk" : m < 1440 ? Math.floor(m / 60) + " sa" : Math.round(m / 1440) + " gün"; };
    return [["Beyin", [L.brain, L.model].filter(Boolean).join(" · ") || "-"], ["Ses", L.voice || (L.live ? "Canlı Mod" : "Sistem sesi")], ["Proje", p?.name || "-"], ["Sıradaki", n ? `${up1(n.at)} · ${n.text}` : "Yok", 1]];
  }
  /** Pencere altındaki kalın çubuklar, sağdaki kaydırma tutamakları ve kenar parçaları: hepsi gerçek ölçüdür. */
  meters() {
    const T = this.tele, L = this.ltele, B = this.bench, cpu = T.cpu.at(-1) ?? L.fps, ram = T.ram.at(-1) ?? L.mem, set = (el, k, v) => { const n = String(Math.round(v * 10) / 10); if (el && el["_" + k] !== n) { el["_" + k] = n; el.style.setProperty(k, n); } };
    for (const w of this.wins.values()) {
      if (w.hidden || w.holo || !this.onDesk(w)) continue; if (w.app) { w.el._mp = 100; if (w.op === 1) this.frame(w); continue; }
      const e = (w.scr = w.scr?.isConnected ? w.scr : w.el.querySelector(w.id === "comms" ? "#chat" : w.id === "term" ? ".ws-term" : w.id === "code" ? ".wsk-scroll" : w.id === "activity" ? "#activity" : w.dyn ? ".pn-host" : ".ws-body")), room = e ? e.scrollHeight - e.clientHeight : 0, side = (w.side ||= w.el.querySelector(":scope > .ws-side"));
      const long = room > 6, y = long ? e.scrollTop / room : 1, size = long ? Math.max(8, (e.clientHeight / e.scrollHeight) * 100) : 100; side?.classList.toggle("on", long); if (long) { set(side, "--sh", size); set(side, "--sy", y * (100 - size)); }
      const v = this.meterOf(w.id), cap = this.captionOf(w, v, long ? y : null); if (cap) { const E = (w.cap ||= { t: w.el.querySelector(".ws-title"), s: w.el.querySelector(".ws-tick") }); if (cap[0] && E.T !== cap[0]) { E.T = cap[0]; E.t.textContent = cap[0]; if (this.ready) w.tt = performance.now(); } if (cap[1] != null && E.S !== cap[1]) { E.S = cap[1]; E.s.textContent = cap[1]; } E.B = cap[2]; }
      w.el._mp = Number.isFinite(v) ? clamp(v, 0, 100) : long ? Math.max(6, y * 100) : 100; w.el._b2 = ram; set(w.el, "--mp", w.el._mp); if (w.op === 1) this.frame(w);
    }
    const se = (this.setEl ||= document.getElementById("top-set")); if (se) { const R = this.settingRows(), sig = JSON.stringify(R); if (sig !== this.setSig) { this.setSig = sig; se.innerHTML = R.map(([k, v, box]) => `<p><b>${esc(k)}:</b><i></i><span${box ? ' class="bx"' : ""}>${esc(v)}</span></p>`).join(""); } }
    const d = new Date(), [l, r] = (this.edges ||= [...this.desk.querySelectorAll(".ws-edge")]); set(l, "--a", clamp(cpu || 0, 0, 100)); set(l, "--b", clamp(ram || 0, 0, 100)); set(r, "--a", clamp(T.x.at(-1) ?? L.bat ?? L.netV ?? 0, 0, 100)); set(r, "--b", clamp(this.planF != null ? this.planF * 100 : 0, 0, 100));
    set((this.brandEl ||= document.querySelector("#top .brand")), "--mp", ((d.getSeconds() + d.getMilliseconds() / 1000) / 60) * 100);
    const m = Math.max(0, ...(B?.list || []).map((p) => +p.mtime || 0)), x = m ? new Date(m < 1e12 ? m * 1000 : m) : null, two = (n) => String(n).padStart(2, "0"), txt = x ? `DEĞİŞİKLİK ${two(x.getDate())}.${two(x.getMonth() + 1)}.${two(x.getFullYear() % 100)} · ${two(x.getHours())}.${two(x.getMinutes())}` : ""; const tm = (this.modEl ||= document.getElementById("top-mod")); if (tm && tm.textContent !== txt) tm.textContent = txt;
  }

  // ------------------------------------------------------------ 2. monitör
  s2Init() {
    if (this.bc !== undefined) return;
    this.bc = typeof BroadcastChannel === "function" ? new BroadcastChannel("jarvis-os") : null;
    this.s2Map = new Map();
    if (!this.bc) return;
    this.bc.onmessage = (e) => {
      const m = e.data || {};
      if (m.t === "s2-hello" || m.t === "s2-beat") {
        const was = this.s2Live();
        this.s2Seen = Date.now();
        if (m.t === "s2-hello" || !was) this.s2Sync();
        if (!was) { this.log("sys", "2. MONİTÖR BAĞLANDI"); this.notify({ title: "2. MONİTÖR BAĞLANDI", text: "Resim, video ve kod panelleri artık orada açılır.", kind: "ok", quiet: true }); this.renderS2(); }
      } else if (m.t === "s2-bye") { this.s2Seen = 0; this.log("sys", "2. MONİTÖR KAPANDI"); this.renderS2(); }
      else if (m.t === "s2-close" && m.id) { this.s2Map.delete(m.id); this.onPanelClose?.(m.id); }
    };
    this.s2Beat = setInterval(() => {
      try { this.bc.postMessage({ t: "m-beat", state: this.state, link: { ...this.link }, plan: this.planF ?? null }); } catch { /* */ }
      if (this.s2Seen && !this.s2Live()) { this.s2Seen = 0; this.renderS2(); }
    }, 2000);
  }

  s2Live() { return Date.now() - (this.s2Seen || 0) < 6500; }

  s2Send(m) { if (this.bc && this.s2Live()) { try { this.bc.postMessage(m); } catch { /* kopyalanamayan veri */ } } }

  s2Close(id) {
    if (!this.s2Map) return;
    if (id === "all") this.s2Map.clear(); else this.s2Map.delete(id);
    this.s2Send({ t: "close", id });
  }

  /** 2. monitör açıksa medya (ve screen=2 istenen) paneller orada açılır. true: yerelde açma. */
  toScreen2(p) {
    if (!this.bc || !this.s2Live() || p.screen === 1 || !(p.screen === 2 || p.kind === "media")) return false;
    this.s2Map.set(p.id, p);
    if (this.s2Map.size > 12) this.s2Map.delete(this.s2Map.keys().next().value);
    this.s2Send({ t: "panel", p });
    this.log("sys", `MONİTÖR 2 ← ${p.title}`);
    play("build");
    return true;
  }

  s2Sync() {
    for (const p of this.s2Map?.values() || []) this.s2Send({ t: "panel", p });
    this.s2Project();
  }
  /** Açık projeyi 2. monitöre gönderir (oradaki sahne aynı projeyi çizer). */
  s2Project() { const p = this.bench?.prj; if (!p || !this.s2Live()) return; try { this.s2Send({ t: "project", prj: JSON.parse(JSON.stringify(p)), i: this.bench.i, n: this.bench.list.length }); } catch { /* */ } }

  renderS2() { this.desk?.querySelector('[data-x="s2"]')?.classList.toggle("on", this.s2Live()); }

  /** 2. monitör: PC uygulamasında ikinci monitörde tam ekran pencere; tarayıcıda açılır pencere. */
  async openScreen2() {
    if (this.s2Live()) { this.s2Send({ t: "focus" }); return "zaten açık"; }
    if (this.nativeScreen2?.()) return "2. monitörde açılıyor";
    const url = new URL("screen2.html", location.href).href;
    let feat = "popup=yes,width=1280,height=800";
    try {
      const st = await navigator.permissions?.query({ name: "window-management" }).catch(() => null);
      if (st?.state === "granted" && window.getScreenDetails) {
        const sd = await window.getScreenDetails(), other = sd.screens.find((x) => x !== sd.currentScreen);
        if (other) feat = `popup=yes,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
      }
    } catch { /* izin yok: pencere 2. monitöre sürüklenir */ }
    const w = window.open(url, "jarvis-s2", feat);
    if (!w) {
      this.notify({ title: "2. MONİTÖR", text: "Açmak için dokunun (tarayıcı açılır pencereyi engelledi).", kind: "panel", ttl: 20000, onClick: () => this.openScreen2() });
      return "tarayıcı engelledi; bildirime dokunun";
    }
    return "açıldı · pencereyi 2. monitöre sürükleyip ⛶ ya da F11";
  }

  handle(ev) {
    switch (ev.type) {
      case "user_message": this.lastSay = ev.text; this.planF = null; this.log("you", ev.text); this.cable("comms", "net"); break;
      case "live_transcript": if (ev.role === "user" && ev.text) this.lastSay = ev.text.slice(-120); break;
      case "assistant_message":
        if (ev.final !== false && ev.text) {
          this.log("ai", ev.text); this.cable("net", "comms", { ms: 1800 });
          for (const f of fencedCode(ev.text)) this.pushCode(f.text, f.lang, "JARVIS · " + (f.lang || "kod").toUpperCase());
        }
        break;
      case "plan": { const st = ev.steps || [], n = st.filter((x) => ["done", "skipped"].includes(x.status)).length; this.planF = st.length ? (n + (st.some((x) => x.status === "active") ? 0.4 : 0)) / st.length : null; break; }
      case "tool_start": {
        this.log("tool", cmdLine(ev.name, ev.args)); this.nodes?.fire(ev.name);
        const cf = codeFromArgs(ev.name, ev.args);
        if (cf) this.pushCode(cf.text, cf.lang, cf.title);
        this.procs.push({ name: String(ev.name || "araç"), id: ev.id, info: firstArg(ev.args), out: "", t0: performance.now(), t1: 0, ok: true });
        if (this.procs.length > 40) this.procs.shift();
        this.s2Send({ t: "proc", p: { id: ev.id, name: String(ev.name || "araç"), info: firstArg(ev.args) } });
        const to = TOOL_WIN.find(([re]) => re.test(ev.name))?.[1] || "proc"; if (to === "term") this.callIn("term"); if (this.visible(to)) this.cable("net", to, { ms: 2400 }); this.lift(to === "proje" ? "proc" : to);
        play("toolStart");
        break;
      }
      case "tool_end": {
        const out = String(ev.result ?? ev.text ?? "");
        this.log(ev.ok === false ? "err" : "ok", `${toolLabel(ev.name)} → ${out.slice(0, 160)}`); this.nodes?.done(ev.name, ev.ok !== false);
        const now = performance.now(), p = this.procs.findLast((x) => !x.t1 && (ev.id != null ? x.id === ev.id : x.name === ev.name)) || this.procs.findLast((x) => x.name === ev.name && !x.t1);
        if (p) Object.assign(p, { t1: now, ok: ev.ok !== false, out: firstLine(out) }); else this.procs.push({ name: String(ev.name || "araç"), info: "", out: firstLine(out), t0: now - 120, t1: now, ok: ev.ok !== false });
        this.s2Send({ t: "proc-end", p: { id: ev.id, name: String(ev.name || "araç"), ok: ev.ok !== false, out: firstLine(out) } });
        play(ev.ok === false ? "toolErr" : "toolOk");
        break;
      }
      case "llm_notice": this.log("llm", ev.text); break;
      case "upgrade_progress": this.log("up", `${ev.slug}: ${ev.step || ev.status}`); break;
      case "game_step": this.log("tool", `oyun: ${ev.thought || ev.action || ""}`); break;
      case "web_agent_step": this.log("tool", `web ajanı #${ev.step}: ${ev.action || ""}`); break;
      case "error": this.log("err", ev.message || ev.text || "hata"); break;
    }
  }
}
