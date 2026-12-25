import { animate } from "./perf.js";
import { placeRect, MAX_PANELS } from "./panel-spec.js";
import { SNAP, MAX_RECT, DESKS, snapZone, tileRects, unsnapRect, wrapDesk, collageRects } from "./os-layout.js";
import { play, wireButtons } from "./sfx.js";
import { ambient } from "./os-ambient.js";
import { holoModel, ringStack } from "./os-holo.js";
import { codeWindow, execCli, cmdLine, codeFromArgs, fencedCode } from "./os-code.js";
// JARVIS OS (atölye): tam ekran, işletim sistemi gibi çok pencereli mavi şema arayüzü. Özgün tasarım.
// - Mevcut HUD panelleri taşınıp boyutlandırılabilen pencerelere alınır; yanına parçacık küresi, sinir ağı,
//   terminal, sistem grafikleri ve şema pencereleri eklenir.
// - Alt görev çubuğu (◈ başlat menüsü, açık pencereler, panel sayısı, saat) ve başlat menüsü: uygulamalar,
//   pencereler, komut kutusu (yazılan uygulama değilse Jarvis'e komut olarak gider).
// - Harita, navigasyon, 3D, kimya, fizik, simülatör gibi uygulamalar ekranı kaplamaz; pencerede açılır.
// - Jarvis'in kendi açtığı paneller (show_panel) en az şey örtecek boş yere yerleşen pencerelerdir.
// - Pencereler önce çerçeve olarak çizilip sonra dolar, kapanırken çizgiye çöker; kenara/köşeye yapışır,
//   4 sanal masaüstü, bildirim merkezi, İŞLEMLER zaman çizelgesi, ses tayfı. Sesler sfx.js'te (özgün, sentezlenmiş).

const LAYOUT_KEY = "jarvis.ws.layout.v4";   // v4: film monitör düzeni (dağınık, üst üste) + HOLOGRAM + KOD
const ON_KEY = "jarvis.os.on";   // yeni anahtar: eski atölyeyi kapatmış olanlar da Jarvis OS ile açılır
const VD_KEY = "jarvis.os.desk"; // açık sanal masaüstü (1..4)
const GLYPHS = "ABCDEFGHJKLMNPRSTUVYZ0123456789#%&*+<>/=";
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAU = Math.PI * 2;
const BAR_H = 34;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STATE_LABEL = { idle: "HAZIR", listening: "DİNLİYOR", thinking: "DÜŞÜNÜYOR", speaking: "KONUŞUYOR", acting: "UYGULUYOR", error: "HATA" };

// Varsayılan yerleşim (çalışma alanının yüzdesi: üst çubuk ile görev çubuğu arası): x, y, w, h
const DEFAULTS = {
  // film monitörü: solda üst üste renkli halkalar + altın hologram (çerçevesiz), sağda üst üste binen veri pencereleri
  graphs:   { title: "TELEMETRİ", code: "S-02", rect: [0.3, 0.8, 8.8, 57], holo: true },
  holo:     { title: "HOLOGRAM", code: "H-01", rect: [6.6, 0.5, 33.6, 60], holo: true },
  globe:    { title: "ÇEKİRDEK", code: "C-00", rect: [28.8, 32, 16, 28], holo: true },
  sys:      { title: "SİSTEM", code: "S-01", rect: [0.3, 58.6, 11.6, 40.9] },
  comms:    { title: "İLETİŞİM", code: "C-01", rect: [12.2, 55.4, 34.2, 44.2], vd: 0 },   // vd 0: her masaüstünde
  code:     { title: "KOD", code: "K-01", rect: [41.2, 1.2, 24.6, 45] },
  screen:   { title: "EKRAN", code: "V-01", rect: [64.3, 3.2, 21.6, 30.5] },
  nodes:    { title: "SİNİR AĞI", code: "N-01", rect: [85.2, 0.6, 14.5, 27.5] },
  activity: { title: "AKTİVİTE", code: "A-01", rect: [81.6, 26.5, 18.1, 30.5] },
  proc:     { title: "İŞLEMLER", code: "R-01", rect: [62.2, 32, 20.6, 21] },
  term:     { title: "TERMİNAL", code: "T-01", rect: [46.9, 46.4, 27.6, 53.2] },
  schema:   { title: "ŞEMA · MODÜL-07", code: "S-03", rect: [73.4, 55.6, 26.3, 29] },
  quick:    { title: "HIZLI KOMUT", code: "Q-01", rect: [76.3, 85.4, 23.4, 14.2] },
  game:     { title: "OYUN MODU", code: "G-01", rect: [62, 50, 20, 30], hidden: true },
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
const WEIGHT = { holo: 0.3, code: 0.7, proc: 0.6, comms: 9, globe: 1.2, screen: 1.5, term: 0.8, nodes: 0.5, sys: 0.8, graphs: 0.5, schema: 0.5, activity: 0.8, game: 0.3, quick: 0.6 };

function load() { try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}"); } catch { return {}; } }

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
    this.nodes = null;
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
    this.procs = [];           // İŞLEMLER: { name, t0, t1, ok }
    this.audioTap = null;      // Canlı Mod ses çıkışının frekans verisi (ui.js bağlar)
    this.ready = false;
  }

  /** Jarvis OS geniş ekranlarda (PC, iPad yatay) varsayılan; kullanıcı klasik görünüme geçerse öyle kalır. */
  static wanted() { return localStorage.getItem(ON_KEY) !== "0" || /atolye|workshop|os\b/i.test(location.hash); }
  static fits() { return Math.min(innerWidth, innerHeight) >= 600 && innerWidth >= 900; }

  on_(type, fn) { this.hooks[type].push(fn); return this; }
  toggle() { this.on ? this.exit() : this.enter(); }
  setApps(apps) { this.apps = apps || []; if (this.on) this.renderMenu(); }

  enter() {
    if (this.on) return;
    this.on = true;
    localStorage.setItem(ON_KEY, "1");
    document.body.classList.add("workshop");
    const desk = (this.desk = document.createElement("div"));
    desk.id = "ws-desk";
    desk.innerHTML = `<canvas id="ws-grid"></canvas><canvas id="ws-amb" aria-hidden="true"></canvas><div id="ws-scan"></div>
      <div id="ws-wins"><div id="ws-wall" aria-hidden="true">${String(this.vd).padStart(2, "0")}</div><div id="ws-snapgh" class="hidden" aria-hidden="true"></div></div>
      <nav id="ws-bar" aria-label="Görev çubuğu"><button id="ws-start" class="wsb-start" aria-haspopup="true" title="Başlat menüsü (Ctrl+Alt+Boşluk)"><i>◈</i>JARVIS</button>
        <div id="ws-vds" class="wsb-vds" role="group" aria-label="Masaüstleri"></div>
        <div id="ws-tasks" class="wsb-tasks"></div>
        <div class="wsb-tray"><span id="ws-state" class="wsb-st"></span><button class="wsb-b" data-x="panels" title="Jarvis'in açtığı panelleri kapat">PANEL <b id="ws-pcount">0</b> ✕</button>
          <button class="wsb-b" data-x="arrange" title="Dağınık film düzeni (Ctrl+Alt+G) · Shift: ızgara · sağ tık: odak düzeni">▦</button>
          <button class="wsb-b" data-x="reset" title="Yerleşimi sıfırla">⟲</button><button class="wsb-b" data-x="full" title="Tam ekran">⛶</button>
          <button class="wsb-b wsb-s2" data-x="s2" title="2. monitör: medya, kod ve olay ekranı (PC uygulamasında 2. monitörde tam ekran açılır)">⧉ 2</button>
          <button class="wsb-b wsb-n" data-x="notes" title="Bildirimler (Ctrl+Alt+N)">✦ <b id="ws-ncount">0</b></button>
          <button class="wsb-b" data-x="exit" title="Klasik görünüme dön (Ctrl+Alt+A)">⏻</button><span id="ws-clock" class="wsb-clock"></span></div></nav>
      <div id="ws-menu" class="ws-menu hidden" role="menu"></div>
      <div id="ws-notes" class="ws-notes hidden" role="dialog" aria-label="Bildirimler"></div>
      <div id="ws-toasts" aria-live="polite"></div>`;
    document.getElementById("app").appendChild(desk);
    this.fitArea();
    this.drawGrid();
    this.onResize = () => { this.fitArea(); this.drawGrid(); for (const w of this.wins.values()) this.place(w); };
    addEventListener("resize", this.onResize);

    const $ = (s) => document.querySelector(s);
    const boxOf = (sel) => $(sel)?.closest(".hud-box") || $(sel);
    this.adopt("sys", [boxOf("#telemetry"), boxOf("#providers"), boxOf("#live-tele")]);
    this.adopt("comms", [$("#plan"), $("#chat"), $("#composer")]);
    this.adopt("screen", [$("#screen-box")], { strip: true });
    this.adopt("activity", [boxOf("#activity")], { strip: true });
    this.adopt("game", [$("#game-box")], { strip: true });
    this.adopt("quick", [boxOf("#quick")], { strip: true });
    // atölye görünümünde şema penceresi ana ekrandaki mavi şema çizimini kullanır (simülasyondaki pinler orada görünür)
    const film = document.body.classList.contains("film") && $("#flank-l");
    if (film) this.adopt("schema", [$("#flank-l")], { strip: true });
    this.make("globe", (body) => {
      const c = document.createElement("canvas"); body.appendChild(c);
      const core = $("#core-wrap");
      if (core) { this.moved.push([core, core.parentNode, core.nextSibling]); body.appendChild(core); }
      this.anims.push(globe(c, this));
    });
    this.make("nodes", (body) => { const c = document.createElement("canvas"); body.appendChild(c); this.anims.push(neural(c, this)); });
    this.make("graphs", (body) => { const c = document.createElement("canvas"); body.appendChild(c); this.anims.push(graphs(c, this)); });
    if (!film) this.make("schema", (body) => { const c = document.createElement("canvas"); body.appendChild(c); this.anims.push(schematic(c, this)); });
    this.make("proc", (body) => { const c = document.createElement("canvas"); body.appendChild(c); this.anims.push(procs(c, this)); });
    this.make("holo", (body) => { const c = document.createElement("canvas"); body.appendChild(c); this.anims.push(holoModel(c, this)); });
    this.make("code", (body) => { this.code = codeWindow(body); this.anims.push((t) => this.code?.tick(t)); });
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
    this.anims.unshift(ambient(desk.querySelector("#ws-amb"), this));
    this.stack();
    this.bar();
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
      const t = now / 1000;
      for (const a of this.anims) a(t, Math.min(0.05, dt));
      this.frameTick(t, dt);
    }, { fps: 30 });
    this.s2Init();
    navigator.getBattery?.().then((b) => { const up = () => { this.ltele.bat = b.level * 100; }; up(); b.addEventListener("levelchange", up); }).catch(() => {});
    this.hexTimer = setInterval(() => this.hexTick(), 120);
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
    this.log("sys", "JARVIS OS ETKİN · " + this.wins.size + " PENCERE · MASAÜSTÜ " + this.vd);
    this.extMount?.(true);
    for (const f of this.hooks.enter) { try { f(); } catch (e) { console.error(e); } }
    this.applyVd();
    this.assemble();
  }

  exit() {
    if (!this.on) return;
    for (const f of this.hooks.exit) { try { f(); } catch (e) { console.error(e); } }
    this.on = false;
    localStorage.setItem(ON_KEY, "0");
    this.loop?.stop(); this.loop = null; clearInterval(this.hexTimer); clearInterval(this.clockTimer); clearInterval(this.computeT); clearTimeout(this.bootT);
    this.ready = false;
    this.obs?.disconnect(); this.appObs?.disconnect();
    removeEventListener("resize", this.onResize);
    removeEventListener("keydown", this.onKey);
    document.removeEventListener("pointerdown", this.onDocDown, true);
    // pencereye alınmış uygulamalar normal (tam ekran) hâline döner
    for (const w of [...this.wins.values()].filter((x) => x.app)) this.unwindowApp(w.el);
    for (const [el, parent, next] of this.moved.reverse()) parent.insertBefore(el, next && next.parentNode === parent ? next : null);
    this.moved = []; this.anims = []; this.wins.clear();
    this.desk?.remove();
    document.body.classList.remove("workshop");
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.extMount?.(false);
    this.onExit?.();
  }

  /** Çalışma alanı: üst çubuğun altından görev çubuğunun üstüne. */
  fitArea() {
    const top = Math.round(document.getElementById("top")?.getBoundingClientRect().bottom || 56);
    this.desk?.style.setProperty("--ws-top", top + 4 + "px");
    this.desk?.style.setProperty("--ws-bar", BAR_H + "px");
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

  make(id, fill, def = DEFAULTS[id]) {
    const saved = def.dyn ? {} : this.layout[id] || {};
    const el = document.createElement("section");
    el.className = "ws-win" + (def.dyn ? " ws-pn" : "") + (def.holo ? " ws-holo" : "");
    el.dataset.id = id;
    el.innerHTML = `<header class="ws-head"><span class="ws-code">${esc(def.code)}</span><span class="ws-title">${esc(def.title)}</span><i class="ws-eq" aria-hidden="true"><b></b><b></b><b></b><b></b></i><span class="ws-tick"></span>
      <button class="ws-b" data-a="min" aria-label="Küçült" title="Küçült">▁</button><button class="ws-b" data-a="max" aria-label="Büyüt" title="Büyüt">▢</button>${def.dyn ? `<button class="ws-b" data-a="close" aria-label="Kapat" title="Kapat">✕</button>` : ""}</header>
      <div class="ws-body"></div><i class="ws-sweep" aria-hidden="true"></i><i class="ws-grip" aria-hidden="true"></i><i class="ws-c tl"></i><i class="ws-c tr"></i><i class="ws-c bl"></i><i class="ws-c br"></i>`;
    const w = { id, el, def, rect: saved.rect || def.rect.slice(), hidden: saved.hidden ?? !!def.hidden, max: false, dyn: !!def.dyn, born: Date.now(),
      vd: saved.vd ?? def.vd ?? (def.dyn ? this.vd : 1) };
    el.style.setProperty("--n", this.wins.size);
    this.wins.set(id, w);
    this.desk.querySelector("#ws-wins").appendChild(el);
    fill(el.querySelector(".ws-body"));
    this.place(w);
    el.classList.toggle("hidden", w.hidden);
    el.addEventListener("pointerdown", () => this.focus(w), true);
    el.querySelector('[data-a="min"]').onclick = () => this.show(id, false);
    el.querySelector('[data-a="max"]').onclick = () => this.toggleMax(w);
    this.drag(w, el.querySelector(".ws-head"), "move");
    this.drag(w, el.querySelector(".ws-grip"), "size");
    return w;
  }

  place(w) {
    const [x, y, ww, hh] = w.max ? MAX_RECT : w.rect;
    Object.assign(w.el.style, { left: x + "%", top: y + "%", width: ww + "%", height: hh + "%" });
  }

  focus(w) {
    if (!w) return;
    w.el.style.zIndex = ++this.z;
    this.focused = w.id;
    for (const o of this.wins.values()) o.el.classList.toggle("focus", o === w);
    this.tasks();
  }

  show(id, on = true) {
    const w = this.wins.get(id);
    if (!w) return;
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
    this.save();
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
      let sx = e.clientX, sy = e.clientY, r0 = (w.max ? MAX_RECT : w.rect).slice(), before = w.rect.slice(), started = false, zone = null;
      const snap = (v, unit) => Math.round((v * unit) / 8) * 8 / unit;   // 8 piksellik ızgaraya otur
      const move = (ev) => {
        if (!started) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          started = true;
          if (mode === "move" && (w.max || w.prev)) {
            // büyütülmüş/yapışmış pencere: eski boyutuna dönüp imleçle birlikte gelir
            const cur = w.max ? MAX_RECT : w.rect, prev = w.max ? w.rect : w.prev;
            r0 = unsnapRect(cur, prev, (ev.clientX - box.left) / ux);
            before = prev.slice(); w.max = false; w.prev = null; sx = ev.clientX; sy = ev.clientY;
          } else if (w.max) { w.max = false; r0 = MAX_RECT.slice(); }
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
        this.save();
        if (w.app) dispatchEvent(new Event("resize"));   // harita/3D yeni boyuta uysun
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }

  save() {
    const out = { ...this.layout };
    for (const w of this.wins.values()) if (!w.dyn) out[w.id] = { rect: w.rect, hidden: w.app ? false : w.hidden, vd: w.vd };
    this.layout = out;
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(out)); } catch { /* kota */ }
  }

  reset() {
    setTimeout(() => this.stack(), 0);
    localStorage.removeItem(LAYOUT_KEY); this.layout = {};
    const list = [];
    for (const w of this.wins.values()) {
      if (w.dyn || w.app) continue;
      w.rect = w.def.rect.slice(); w.hidden = !!w.def.hidden; w.max = false; w.prev = null; w.vd = w.def.vd ?? 1;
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
    d.querySelector('[data-x="full"]').onclick = () => this.fullscreen();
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
    const all = [...this.wins.values()], ws = all.filter((w) => this.onDesk(w));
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
    const builtins = Object.entries(DEFAULTS);
    m.innerHTML = `<div class="wsm-head"><b>J.A.R.V.I.S</b><span>SİSTEM MENÜSÜ</span></div>
      <form class="wsm-run"><input id="wsm-q" placeholder="Uygulama ara ya da Jarvis'e komut yaz…" autocomplete="off" enterkeyhint="go"><button class="wsb-b">▶</button></form>
      <div class="wsm-sec">UYGULAMALAR</div>
      <div class="wsm-grid">${this.apps.map((a) => `<button class="wsm-app" data-app="${esc(a.id)}" title="${esc(a.title)}"><i>${esc(a.icon || "◇")}</i><span>${esc(a.title)}</span></button>`).join("")}</div>
      <div class="wsm-sec">PENCERELER</div>
      <div class="wsm-grid sm">${builtins.map(([id, d]) => `<button class="wsm-win" data-win="${id}"><b>${esc(d.code)}</b><span>${esc(d.title)}</span></button>`).join("")}</div>
      <div class="wsm-sec">DÜZEN · MASAÜSTÜ</div>
      <div class="wsm-row"><button class="wsb-b" data-m="collage">◫ DAĞINIK</button><button class="wsb-b" data-m="tile">▦ IZGARA</button><button class="wsb-b" data-m="focusl">◨ ODAK</button><button class="wsb-b" data-m="minall">▁ HEPSİ</button><button class="wsb-b" data-m="notes">✦ BİLDİRİM</button><button class="wsb-b" data-m="s2">⧉ 2. MONİTÖR</button></div>
      <div class="wsm-row">${Array.from({ length: DESKS }, (_, i) => `<button class="wsb-b wsm-vd${i + 1 === this.vd ? " on" : ""}" data-vd="${i + 1}">MASAÜSTÜ ${i + 1}</button>`).join("")}</div>
      <div class="wsm-sec">PANELLER</div>
      <div class="wsm-row"><button class="wsb-b" data-m="demo">◧ ÖRNEK PANELLER</button><button class="wsb-b" data-m="panels">PANELLERİ KAPAT</button></div>
      <div class="wsm-tip">Jarvis gerektiğinde kendisi panel açar: "Bunları tabloda karşılaştır", "akış şemasını çiz", "devrenin şemasını göster" deyin.</div>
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
  }

  menu(on) {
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
    return [...this.wins.values()].filter((w) => !w.hidden && this.onDesk(w)).map((w) => ({ rect: w.max ? [0, 0, 100, 100] : w.rect, weight: w.dyn ? 8 : w.app ? 5 : WEIGHT[w.id] ?? 1 }));
  }

  /** Jarvis'in açtığı paneli pencere yapar (aynı id varsa günceller); gövdeyi döndürür. */
  panelWindow(o) {
    if (!this.on) return null;
    let w = this.wins.get(o.id);
    if (!w) {
      const rect = placeRect(o.size || [30, 40], this.obstacles(), o.position);
      w = this.make(o.id, () => {}, { title: o.title, code: o.code, rect, dyn: true });
      w.el.querySelector('[data-a="close"]').onclick = () => this.removeWindow(o.id, true);
      const dyn = [...this.wins.values()].filter((x) => x.dyn);
      for (const old of dyn.slice(0, Math.max(0, dyn.length - MAX_PANELS))) this.removeWindow(old.id, true);
      this.rearrangeSoon();
    } else {
      w.def.title = o.title; w.def.code = o.code;
      w.el.querySelector(".ws-code").textContent = o.code;
      if (!this.onDesk(w)) { w.vd = this.vd; this.applyVd(); }   // güncellenen panel kullanıcının önüne gelsin
      if (w.hidden) this.show(w.id, true);
    }
    this.decode(w.el.querySelector(".ws-title"), o.title);
    play("build");
    w.onClose = o.onClose;
    w.el.querySelector(".ws-tick").textContent = o.kind || "";
    w.el.classList.remove("pn-in"); void w.el.offsetWidth; w.el.classList.add("pn-in");   // "kuruluyor" animasyonu
    const body = w.el.querySelector(".ws-body");
    body.innerHTML = `${o.subtitle ? `<div class="pn-sub">${esc(o.subtitle)}</div>` : ""}<div class="pn-host"></div>${o.note ? `<div class="pn-foot">${esc(o.note)}</div>` : ""}`;
    this.focus(w);
    this.log("sys", `PANEL ${o.code} · ${o.title}`);
    return body.querySelector(".pn-host");
  }

  removeWindow(id, user = false) {
    const w = this.wins.get(id);
    if (!w) return;
    if (user) w.onClose?.();
    this.wins.delete(id);
    this.tasks();
    this.vanish(w, () => w.el.remove());
  }

  closePanels() { for (const w of [...this.wins.values()].filter((x) => x.dyn)) this.removeWindow(w.id, true); }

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
    el.classList.remove("ws-pre", "ws-out");
    if (calm()) return;
    el.style.setProperty("--d", delay + "ms");
    el.classList.remove("ws-build"); void el.offsetWidth; el.classList.add("ws-build");
    clearTimeout(w.buildT); w.buildT = setTimeout(() => el.classList.remove("ws-build"), 950 + delay);
    const t = el.querySelector(":scope > .ws-head .ws-title");
    if (t) setTimeout(() => this.decode(t, w.def.title), delay + 120);
    if (sound) setTimeout(() => play(sound), delay);
  }

  /** Kapanış: pencere yatay bir çizgiye çöküp kaybolur, sonra fn. */
  vanish(w, fn) {
    const el = w.el;
    if (calm() || !el.isConnected || el.classList.contains("hidden") || el.classList.contains("ws-off")) { fn(); return; }
    el.classList.remove("ws-build"); el.classList.add("ws-out");
    play("close");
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
        play("ready");
        this.notify({ title: "JARVIS OS ÇEVRİMİÇİ", text: "Menü: Ctrl+Alt+Boşluk · masaüstleri: Ctrl+Alt+←/→ · düzen: ▦", kind: "ok", quiet: true, ttl: 5000 });
      }, 260 + list.length * 80);
    };
    const boot = document.getElementById("boot");
    if (!boot || boot.classList.contains("done")) { go(); return; }
    const t0 = Date.now();
    const wait = () => (boot.classList.contains("done") || Date.now() - t0 > 9000 ? go() : (this.bootT = setTimeout(wait, 120)));
    wait();
  }

  // ------------------------------------------------- yapıştırma ve düzen
  ghost(gh, zone) {
    if (!gh) return;
    gh.classList.toggle("hidden", !zone);
    if (zone) { const [x, y, ww, hh] = SNAP[zone]; Object.assign(gh.style, { left: x + "%", top: y + "%", width: ww + "%", height: hh + "%" }); }
  }

  snapTo(w, zone, before) {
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

  /** Pencereleri düzenler: "tile" ızgara (sohbet ve uygulamalar önde), "focus" odaktaki büyük + diğerleri sağda. */
  /** Film katman sırası: çerçevesiz hologramlar altta, veri pencereleri ortada, sohbet en üstte. */
  stack() {
    const order = ["holo", "graphs", "globe", "sys", "code", "screen", "nodes", "activity", "proc", "schema", "quick", "game", "term"];
    for (const id of order) { const w = this.wins.get(id); if (w) w.el.style.zIndex = ++this.z; }
    for (const w of this.wins.values()) if (!order.includes(w.id) && w.id !== "comms") w.el.style.zIndex = ++this.z;
    const c = this.wins.get("comms");
    if (c) c.el.style.zIndex = ++this.z;
  }

  arrange(mode = "collage") {
    if (mode === "reset") { this.reset(); return 0; }
    const rank = (w) => (w.id === "comms" ? 0 : w.app ? 1 : w.dyn ? 2 : 3);
    let list = [...this.wins.values()].filter((w) => !w.hidden && this.onDesk(w)).sort((a, b) => rank(a) - rank(b));
    if (!list.length) return 0;
    const cur = this.wins.get(this.focused);
    let rects;
    if (mode === "focus" && cur && list.includes(cur)) {
      list = [cur, ...list.filter((w) => w !== cur)];
      rects = [[0.3, 0.5, 65.6, 99], ...tileRects(list.length - 1, [66.4, 0.5, 33.3, 99])];
      if (list.length === 1) rects = [MAX_RECT.slice()];
    } else if (mode === "collage") {
      // yerleşik pencereler film düzenine döner; uygulamalar ve paneller sağda üst üste binen kümeye
      const built = list.filter((w) => DEFAULTS[w.id] && !w.dyn && !w.app);
      const rest = list.filter((w) => !built.includes(w));
      // küme sohbet penceresinin sağından başlar: yazma kutusu ve Gönder düğmesi hiç örtülmez
      const cm = list.find((w) => w.id === "comms"), x0 = cm ? clamp(DEFAULTS.comms.rect[0] + DEFAULTS.comms.rect[2] + 0.6, 40.5, 60) : 40.5;
      const rr = collageRects(rest.length, [x0, 1.5, 99.5 - x0, 96], 5 + rest.length);
      rects = list.map((w) => (built.includes(w) ? DEFAULTS[w.id].rect.slice() : rr[rest.indexOf(w)]));
      setTimeout(() => { this.stack(); for (const w of rest) w.el.style.zIndex = ++this.z; }, 0);
    } else rects = tileRects(list.length, [0.3, 0.5, 99.4, 99]);
    list.forEach((w, i) => { w.max = false; w.prev = null; w.rect = rects[i]; });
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
    const vis = [...this.wins.values()].filter((w) => !w.hidden && this.onDesk(w));
    if (vis.length) { this.minAll = vis.map((w) => w.id); vis.forEach((w) => this.show(w.id, false)); return vis.length; }
    const ids = this.minAll || [];
    this.minAll = null;
    ids.forEach((id) => this.show(id, true));
    return ids.length;
  }

  // ---------------------------------------------------- sanal masaüstleri
  onDesk(w) { return !w.vd || w.vd === this.vd; }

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
    this.vd = n;
    localStorage.setItem(VD_KEY, String(n));
    this.applyVd(dir);
    play(dir > 0 ? "deskR" : "deskL");
    this.log("sys", "MASAÜSTÜ " + n);
    const wall = this.desk?.querySelector("#ws-wall");
    if (wall) { wall.textContent = String(n).padStart(2, "0"); wall.classList.remove("on"); void wall.offsetWidth; wall.classList.add("on"); }
    if (!this.menuEl?.classList.contains("hidden")) this.renderMenu();
  }

  moveToDesk(id, n, follow = false) {
    const w = this.wins.get(id);
    if (!w || w.id === "comms") return false;
    w.vd = wrapDesk(n);
    this.save();
    if (follow) this.setDesk(w.vd); else this.applyVd(1);
    return true;
  }

  renderVds() {
    const box = this.desk?.querySelector("#ws-vds");
    if (!box) return;
    const cnt = (n) => [...this.wins.values()].filter((w) => w.vd === n && !w.hidden).length;
    // diğer masaüstlerinde pencere varsa küçük nokta (sayısı ipucunda)
    box.innerHTML = Array.from({ length: DESKS }, (_, i) => i + 1).map((n) => `<button class="wsb-vd ${n === this.vd ? "cur" : ""}" data-vd="${n}" title="Masaüstü ${n} · ${cnt(n)} pencere (Ctrl+Alt+${n})">${n}${n !== this.vd && cnt(n) ? "<i></i>" : ""}</button>`).join("");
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
  findWin(q) {
    const s = String(q ?? "").trim().toLocaleLowerCase("tr");
    if (!s) return this.wins.get(this.focused) || null;
    const alias = { kod: "code", code: "code", hologram: "holo", holo: "holo", göstergeler: "graphs", sohbet: "comms", chat: "comms", iletişim: "comms", terminal: "term", sistem: "sys", ekran: "screen", çekirdek: "globe", "sinir ağı": "nodes", işlemler: "proc", telemetri: "graphs", şema: "schema", aktivite: "activity", oyun: "game", "hızlı komut": "quick" };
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
    const alias = { "3d": "3d", "3 boyutlu": "3d", "üç boyutlu": "3d", model: "3d", harita: "map", navigasyon: "nav", "yol tarifi": "nav", kimya: "chem", fizik: "phys", simülatör: "sim", arduino: "sim", web: "web", "web ajanı": "web", proje: "projects", projeler: "projects", ayarlar: "settings", eşleştir: "pair", canlı: "live", "canlı mod": "live", sohbet: "chat" };
    const id = alias[s] || s;
    return this.apps.find((a) => a.id === id) || this.apps.find((a) => a.title.toLocaleLowerCase("tr") === s) || this.apps.find((a) => a.title.toLocaleLowerCase("tr").includes(s)) || null;
  }

  /** os_control aracının istekleri (Jarvis kendi masaüstünü yönetir). Sonuç metni döner. */
  control(ev = {}) {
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
        needOs();
        const w = this.findWin(target);
        if (!w) throw new Error("pencere bulunamadı: " + (target || "(odaktaki)"));
        if (a === "focus_window") { this.show(w.id, true); return "öne alındı: " + w.def.title; }
        if (a === "maximize_window") { if (w.hidden) this.show(w.id, true); if (!w.max) this.toggleMax(w); return "büyütüldü: " + w.def.title; }
        if (a === "close_window" && w.dyn) { this.removeWindow(w.id, true); return "kapatıldı: " + w.def.title; }
        if (a === "close_window" && w.app) { const x = w.el.querySelector(APPS[w.el.id]?.close || "[data-a='close']"); if (x) x.click(); else w.el.remove(); return "kapatıldı: " + w.def.title; }
        this.show(w.id, false); return "küçültüldü: " + w.def.title;
      }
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
      case "list": {
        const ws = [...this.wins.values()].map((w) => `${w.def.code} ${w.def.title}${w.hidden ? " (küçük)" : ""}${w.vd ? " @" + w.vd : ""}`);
        return `masaüstü ${this.vd} · ` + ws.join(", ");
      }
      default: throw new Error("bilinmeyen eylem: " + a);
    }
  }

  // ---------------------------------------------------------- arka plan
  drawGrid() {
    const c = this.desk?.querySelector("#ws-grid");
    if (!c) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext("2d"); g.scale(dpr, dpr);
    const bg = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.75);
    bg.addColorStop(0, "#06223a"); bg.addColorStop(0.6, "#031426"); bg.addColorStop(1, "#010812");
    const film = document.body.classList.contains("film"), L = film ? "200,235,255" : "90,216,255";
    if (!film) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
    for (const [step, a] of [[24, 0.045], [120, 0.1]]) {
      g.strokeStyle = `rgba(${L},${a})`; g.lineWidth = 1; g.beginPath();
      for (let x = 0.5; x < W; x += step) { g.moveTo(x, 0); g.lineTo(x, H); }
      for (let y = 0.5; y < H; y += step) { g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
    }
    g.strokeStyle = `rgba(${L},.22)`;
    for (let x = 120; x < W; x += 240) for (let y = 120; y < H; y += 240) { g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.moveTo(x, y - 5); g.lineTo(x, y + 5); g.stroke(); }
    g.strokeStyle = `rgba(${L},.06)`; g.lineWidth = 1;
    for (const r of [0.22, 0.34, 0.47]) { g.beginPath(); g.arc(W / 2, H * 0.45, Math.min(W, H) * r * 1.4, 0, TAU); g.stroke(); }
    g.fillStyle = `rgba(${L},.28)`; g.font = "10px ui-monospace, Consolas, monospace";
    for (let x = 120, i = 0; x < W; x += 240, i++) g.fillText(String.fromCharCode(65 + i), x + 4, 66);
    for (let y = 120, i = 1; y < H; y += 240, i++) g.fillText(String(i).padStart(2, "0"), 4, y - 4);
  }

  // ----------------------------------------------------------- olaylar
  setState(s) {
    this.state = s;
    this.s2Send({ t: "state", s });
    const w = this.wins.get("globe");
    if (w) w.el.querySelector(".ws-tick").textContent = STATE_LABEL[s] || s.toUpperCase();
    this.desk?.setAttribute("data-state", s);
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
    if (this.on) { this.renderTerm(); if (this.ready) play("type"); }
  }

  renderTerm() {
    if (!this.termEl) return;
    const K = { you: "SEN", ai: "JRV", ok: " OK", err: "ERR", sys: "SYS", llm: "LLM", up: "UPG" };
    const rows = this.lines.slice(-120), n = rows.length;
    this.termEl.innerHTML = rows.map(([t, k, x], i) => {
      const nw = i === n - 1 && this.ready ? " nw" : "";
      if (k === "tool" || k === "cmd") {
        const sp = x.indexOf(" "), name = sp < 0 ? x : x.slice(0, sp), rest = sp < 0 ? "" : x.slice(sp);
        return `<span class="ln${nw}"><span class="ps">${k === "cmd" ? "sen@jarvis" : "jarvis@os"}:~$</span> <span class="cm">${esc(name)}</span><span class="ar">${esc(rest)}</span></span>`;
      }
      if (k === "out") return `<span class="ln out${nw}">${esc(x)}</span>`;
      return `<span class="ln${nw}"><span class="t">${t}</span> <span class="k k-${k}">${K[k] || k}</span> ${esc(x)}</span>`;
    }).join("\n") + `\n<span class="cur">▮</span>`;
    this.termEl.parentNode.scrollTop = 1e9;
  }

  hexTick() {
    if (!this.hexEl) return;
    const row = Array.from({ length: 2 }, () => Math.floor(Math.random() * 65536).toString(16).toUpperCase().padStart(4, "0")).join(" ");
    const rows = (this.hexRows = [...(this.hexRows || []), row].slice(-60));
    this.hexEl.textContent = rows.join("\n");
  }

  /** Jarvis'in yazdığı kod KOD penceresinde (ve 2. monitörde) harf harf yazılır. */
  pushCode(text, lang = "", title = "") {
    if (!String(text || "").trim()) return;
    this.code?.push(text, lang, title);
    this.s2Send({ t: "code", text: String(text).slice(0, 24000), lang, title });
    const w = this.wins.get("code");
    if (w && w.hidden && this.on && this.ready && this.onDesk(w)) this.show("code", true);
  }

  /** Her karede: akıcılık ölçümü, PC yokken yerel göstergeler, 2. monitöre ses tayfı. */
  frameTick(t, dt) {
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
    if (this.s2Live() && t - (this.s2SpecT || 0) > 0.08) {
      this.s2SpecT = t;
      const sp = this.spectrum(96, t);
      if (sp || this.s2SpecOn) this.bc.postMessage({ t: "spec", a: sp ? Array.from({ length: 48 }, (_, i) => Math.round(sp[i * 2] * 100) / 100) : null });
      this.s2SpecOn = !!sp;
    }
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
      try { this.bc.postMessage({ t: "m-beat", state: this.state }); } catch { /* */ }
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
    if (this.holoSpec) this.s2Send({ t: "holo", spec: this.holoSpec, v: this.holoSpecV || 0 });
  }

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
      case "user_message": this.log("you", ev.text); break;
      case "assistant_message":
        if (ev.final !== false && ev.text) {
          this.log("ai", ev.text);
          for (const f of fencedCode(ev.text)) this.pushCode(f.text, f.lang, "JARVIS · " + (f.lang || "kod").toUpperCase());
        }
        break;
      case "tool_start": {
        this.log("tool", cmdLine(ev.name, ev.args)); this.nodes?.fire(ev.name);
        const cf = codeFromArgs(ev.name, ev.args);
        if (cf) this.pushCode(cf.text, cf.lang, cf.title);
        this.procs.push({ name: String(ev.name || "araç"), t0: performance.now(), t1: 0, ok: true });
        if (this.procs.length > 40) this.procs.shift();
        play("toolStart");
        break;
      }
      case "tool_end": {
        this.log(ev.ok === false ? "err" : "ok", `${ev.name} → ${String(ev.result ?? ev.text ?? "").slice(0, 160)}`); this.nodes?.done(ev.name, ev.ok !== false);
        const now = performance.now(), p = [...this.procs].reverse().find((x) => x.name === ev.name && !x.t1);
        if (p) { p.t1 = now; p.ok = ev.ok !== false; } else this.procs.push({ name: String(ev.name || "araç"), t0: now - 120, t1: now, ok: ev.ok !== false });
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

// ------------------------------------------------------------ görselleştirmeler
function fit(c) {
  const dpr = Math.min(2, devicePixelRatio || 1), r = c.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { g: c.getContext("2d"), W: w, H: h, dpr };
}

/** Parçacık küresi: Fibonacci dağılımlı noktalar, enlem halkaları, veri yayları, durum tepkisi. */
function globe(c, ws) {
  const N = 1100, pts = [];
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963;
    pts.push([Math.cos(th) * r, y, Math.sin(th) * r]);
  }
  const arcs = [];
  let rot = 0, speed = 0.15, energy = 0;
  ws.globeArc = () => { const a = pts[(Math.random() * N) | 0], b = pts[(Math.random() * N) | 0]; arcs.push({ a, b, t: 0 }); };
  return (time, dt) => {
    const { g, W, H, dpr } = fit(c);
    const st = ws.state, busy = st === "thinking" || st === "acting";
    speed += ((busy ? 0.9 : st === "speaking" ? 0.4 : 0.15) - speed) * dt * 2;
    energy += ((busy ? 1 : st === "speaking" ? 0.7 : st === "listening" ? 0.5 : 0.15) - energy) * dt * 3;
    rot += speed * dt;
    if (busy && Math.random() < dt * 4) ws.globeArc();
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H * 0.47, R = Math.min(W, H) * 0.32 * (1 + (st === "speaking" ? Math.sin(time * 9) * 0.015 : 0));
    const col = st === "error" ? "255,74,61" : "90,216,255";
    // yörünge halkaları ve ölçek çizgileri
    g.save(); g.translate(cx, cy);
    for (let k = 0; k < 3; k++) {
      const rr = R * (1.22 + k * 0.13), a0 = time * (k % 2 ? -0.25 : 0.18) * (1 + energy);
      g.strokeStyle = `rgba(${col},${0.35 - k * 0.08})`; g.lineWidth = dpr * (k === 0 ? 1.5 : 1);
      g.beginPath(); g.arc(0, 0, rr, a0, a0 + TAU * (0.55 + 0.12 * k)); g.stroke();
      for (let t = 0; t < 72; t++) {
        if (t % (k + 2)) continue;
        const a = a0 + (t / 72) * TAU, l = t % 6 === 0 ? 7 : 3;
        g.beginPath(); g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); g.lineTo(Math.cos(a) * (rr + l * dpr), Math.sin(a) * (rr + l * dpr)); g.stroke();
      }
    }
    g.restore();
    // ses tayfı: Jarvis konuşurken (ya da dinlerken) kürenin çevresinde renkli ışınlar
    const spec = ws.spectrum(96, time);
    if (spec) {
      g.save(); g.translate(cx, cy); g.lineCap = "round"; g.lineWidth = 2 * dpr;
      for (let i = 0; i < spec.length; i++) {
        const v = spec[i];
        if (v < 0.02) continue;
        const a = (i / spec.length) * TAU - Math.PI / 2 + rot * 0.15, r1 = R * 1.05, r2 = r1 + v * R * 0.62;
        g.strokeStyle = `hsla(${((i / spec.length) * 320 + 180) % 360 | 0},92%,62%,${(0.25 + v * 0.7).toFixed(2)})`;
        g.beginPath(); g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); g.stroke();
      }
      g.restore();
    }
    const cr = Math.cos(rot), sr = Math.sin(rot), tilt = 0.38, ct = Math.cos(tilt), stl = Math.sin(tilt);
    const proj = ([x, y, z]) => {
      const x1 = x * cr - z * sr, z1 = x * sr + z * cr;
      const y2 = y * ct - z1 * stl, z2 = y * stl + z1 * ct;
      const p = 2.6 / (2.6 - z2);
      return [cx + x1 * R * p, cy + y2 * R * p, z2];
    };
    // enlem çizgileri
    g.lineWidth = dpr;
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = Math.sin((lat * Math.PI) / 180), r = Math.cos((lat * Math.PI) / 180);
      g.beginPath();
      for (let k = 0; k <= 64; k++) { const a = (k / 64) * TAU, [px, py] = proj([Math.cos(a) * r, y, Math.sin(a) * r]); k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.strokeStyle = `rgba(${col},0.08)`; g.stroke();
    }
    // noktalar (derinliğe göre)
    const film = document.body.classList.contains("film") && st !== "error";
    for (const p of pts) {
      const [x, y, z] = proj(p);
      const a = 0.25 + 0.75 * ((z + 1) / 2);
      // atölye görünümü: kürenin bir yanı mavi-mor, öbür yanı yeşil-sarı (renkli tayf)
      g.fillStyle = film ? `hsla(${(250 - clamp((p[0] * 0.55 + p[1] * 0.65 + p[2] * 0.2 + 1.2) / 2.4, 0, 1) * 250) | 0},85%,${(52 + z * 10) | 0}%,${(a * (0.8 + energy * 0.2)).toFixed(2)})`
        : `rgba(${col},${a * (0.75 + energy * 0.25)})`;
      const s = (z > 0.5 ? 2.4 : 1.5) * dpr;
      g.fillRect(x - s / 2, y - s / 2, s, s);
    }
    // veri yayları
    for (let i = arcs.length - 1; i >= 0; i--) {
      const A = arcs[i]; A.t += dt * 0.8;
      if (A.t > 1.4) { arcs.splice(i, 1); continue; }
      g.beginPath();
      for (let k = 0; k <= 30; k++) {
        const u = k / 30; if (u > A.t) break;
        const m = A.a.map((v, j) => v * (1 - u) + A.b[j] * u), len = Math.hypot(...m) || 1, lift = 1 + Math.sin(u * Math.PI) * 0.35;
        const [px, py] = proj(m.map((v) => (v / len) * lift));
        k ? g.lineTo(px, py) : g.moveTo(px, py);
      }
      g.strokeStyle = `rgba(255,195,90,${clamp(1.4 - A.t, 0, 1)})`; g.lineWidth = 1.5 * dpr; g.stroke();
    }
    // çekirdek parlaması
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.9);
    glow.addColorStop(0, `rgba(${col},${0.12 + energy * 0.18})`); glow.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = glow; g.fillRect(cx - R, cy - R, R * 2, R * 2);
  };
}

const CATS = [
  ["PC", /^(computer|act|click|type|keyboard|screen|look|open_app|window|focus|scroll|workspace|mouse|hotkey)/],
  ["KOD", /^(code|run_|python|shell|terminal|write_file|read_file|edit|project|git)/],
  ["DEVRE", /^(arduino|circuit|wokwi|serial)/],
  ["PI", /^pi_/],
  ["WEB", /^(web|read_url|browser|search|fetch)/],
  ["OYUN", /^game/],
  ["MEDYA", /^(camera|ad_|screen_capture)/],
  ["GELİŞİM", /^upgrade/],
  ["HAFIZA", /^(remember|recall|memory|forget)/],
  ["SİSTEM", /^(system|volume|power|process|app|notify|clipboard|reminder|current_time)/],
];

/** Sinir ağı: merkez → yetenek kümeleri → araç düğümleri; çalışan araçlarda sinyal akar. */
function neural(c, ws) {
  const nodes = CATS.map(([name], i) => ({ name, a: (i / CATS.length) * TAU, heat: 0, kids: [] }));
  const pulses = [];
  const catOf = (tool) => nodes[Math.max(0, CATS.findIndex(([, re]) => re.test(tool)))] || nodes[0];
  ws.nodes = {
    fire(tool) {
      const n = catOf(tool); n.heat = 1;
      let k = n.kids.find((x) => x.name === tool);
      if (!k) { k = { name: tool, a: (Math.random() - 0.5) * 0.9, heat: 0, life: 1 }; n.kids.push(k); if (n.kids.length > 4) n.kids.shift(); }
      k.heat = 1; k.life = 1;
      pulses.push({ n, k, t: 0 });
      ws.globeArc?.();
    },
    done(tool, ok) { const n = catOf(tool); const k = n.kids.find((x) => x.name === tool); if (k) k.ok = ok; },
  };
  return (time, dt) => {
    const { g, W, H, dpr } = fit(c);
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, R1 = Math.min(W, H) * 0.3, R2 = Math.min(W, H) * 0.44;
    const busy = ws.state === "thinking" || ws.state === "acting";
    g.font = `${9 * dpr}px ui-monospace, Consolas, monospace`; g.textAlign = "center";
    for (const n of nodes) {
      n.heat = Math.max(0, n.heat - dt * 0.35);
      const a = n.a + time * 0.03, x = cx + Math.cos(a) * R1, y = cy + Math.sin(a) * R1;
      n.x = x; n.y = y;
      g.strokeStyle = `rgba(90,216,255,${0.12 + n.heat * 0.6})`; g.lineWidth = dpr * (1 + n.heat * 1.5);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke();
      for (const k of n.kids) {
        k.life = Math.max(0, k.life - dt * 0.04); k.heat = Math.max(0, k.heat - dt * 0.5);
        const ka = a + k.a * 0.6, kx = cx + Math.cos(ka) * R2, ky = cy + Math.sin(ka) * R2;
        k.x = kx; k.y = ky;
        g.strokeStyle = `rgba(${k.ok === false ? "255,74,61" : "90,216,255"},${0.1 + k.heat * 0.5 + k.life * 0.15})`; g.lineWidth = dpr;
        g.beginPath(); g.moveTo(x, y); g.lineTo(kx, ky); g.stroke();
        g.fillStyle = `rgba(232,249,255,${0.25 + k.life * 0.5})`; g.beginPath(); g.arc(kx, ky, 2.2 * dpr, 0, TAU); g.fill();
        if (k.life > 0.3 && W > 220 * dpr) { g.fillStyle = `rgba(155,234,255,${k.life * 0.8})`; g.fillText(k.name.slice(0, 16), kx, ky + 12 * dpr); }
      }
      n.kids = n.kids.filter((k) => k.life > 0);
      g.fillStyle = n.heat > 0.05 ? `rgba(255,195,90,${0.5 + n.heat * 0.5})` : "rgba(90,216,255,.7)";
      g.beginPath(); g.arc(x, y, (3.5 + n.heat * 3) * dpr, 0, TAU); g.fill();
      g.fillStyle = "rgba(207,238,250,.75)"; g.fillText(n.name, x, y - 8 * dpr);
    }
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i]; p.t += dt * 1.6;
      if (p.t > 2) { pulses.splice(i, 1); continue; }
      const [ax, ay, bx, by, u] = p.t < 1 ? [cx, cy, p.n.x, p.n.y, p.t] : [p.n.x, p.n.y, p.k.x ?? p.n.x, p.k.y ?? p.n.y, p.t - 1];
      g.fillStyle = "rgba(255,195,90,.95)"; g.beginPath(); g.arc(ax + (bx - ax) * u, ay + (by - ay) * u, 3 * dpr, 0, TAU); g.fill();
    }
    const pr = (busy ? 9 + Math.sin(time * 8) * 2 : 7) * dpr;
    const gl = g.createRadialGradient(cx, cy, 0, cx, cy, pr * 4);
    gl.addColorStop(0, "rgba(155,234,255,.9)"); gl.addColorStop(0.3, "rgba(90,216,255,.35)"); gl.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gl; g.beginPath(); g.arc(cx, cy, pr * 4, 0, TAU); g.fill();
    g.fillStyle = "rgba(232,249,255,.9)"; g.fillText("JARVIS", cx, cy + pr * 2.6);
  };
}

/** Telemetri grafikleri: CPU/RAM geçmişi + çalışma nabzı. */
function graphs(c, ws) {
  const born = performance.now();
  // renkli halka gösterge: 36 dilim, değer kadarı renkli; açılışta dilimler sırayla açılır
  const ring = (g, cx, cy, r, v, hue0, label, dpr, time, k) => {
    const seg = 36, lw = Math.max(3 * dpr, r * 0.24);
    const unfold = clamp((performance.now() - born - k * 240) / 1200, 0, 1), val = (Number.isFinite(v) ? clamp(v, 0, 100) / 100 : 0) * (1 - (1 - unfold) ** 3);
    g.lineWidth = lw;
    for (let s = 0; s < seg; s++) {
      const a0 = -Math.PI / 2 + (s / seg) * TAU + 0.035, a1 = -Math.PI / 2 + ((s + 1) / seg) * TAU - 0.035;
      g.strokeStyle = s / seg < val ? `hsla(${(hue0 + (s / seg) * 210) % 360 | 0},90%,58%,.92)` : `rgba(90,216,255,${s / seg < unfold ? 0.1 : 0.03})`;
      g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
    }
    g.lineWidth = dpr; g.strokeStyle = "rgba(90,216,255,.38)";
    const sp = time * (0.6 + k * 0.25) * (k % 2 ? -1 : 1);
    for (let s = 0; s < 3; s++) { g.beginPath(); g.arc(cx, cy, r + lw * 0.95, sp + (s * TAU) / 3, sp + (s * TAU) / 3 + 1.1); g.stroke(); }
    g.textAlign = "center"; g.fillStyle = "rgba(225,246,255,.95)";
    g.font = `600 ${Math.round(Math.max(8 * dpr, r * 0.5))}px ui-monospace, Consolas, monospace`;
    g.fillText(Number.isFinite(v) ? String(Math.round(v)) : "--", cx, cy + r * 0.16);
    g.font = `${Math.round(Math.max(7 * dpr, r * 0.3))}px ui-monospace, Consolas, monospace`; g.fillStyle = "rgba(90,216,255,.75)";
    g.fillText(label, cx, cy + r * 0.62);
    g.textAlign = "left";
  };
  return (time) => {
    const { g, W, H, dpr } = fit(c);
    g.clearRect(0, 0, W, H);
    const pc = ws.tele.cpu.length > 0, L = ws.ltele || {};
    const gauges = pc ? [["CPU", ws.tele.cpu.at(-1), 185], ["RAM", ws.tele.ram.at(-1), 25], [ws.tele.xName || "SİS", ws.tele.x.at(-1), 275]]
      : [["AKIŞ", L.fps, 185], [L.memName || "BELLEK", L.mem, 25], Number.isFinite(L.bat) ? ["PİL", L.bat, 275] : ["AĞ", L.netV, 275]];
    if (H > W * 1.45) { ringStack(g, W, H, dpr, gauges, time, born); return; }
    // halkalar solda sütun (geniş pencere) ya da üstte satır (dar pencere)
    const side = W / H > 1.2;
    const rr = side ? Math.min(H / 6 - 5 * dpr, W * 0.1) : Math.min(W / 6 - 6 * dpr, H * 0.13);
    const colW = side ? rr * 2 + 26 * dpr : 0, rowH = side ? 0 : rr * 2 + 26 * dpr;
    gauges.forEach(([name, v, hue], k) => ring(g, side ? colW / 2 : (W * (k + 0.5)) / 3, side ? (H * (k + 0.5)) / 3 : rowH / 2, Math.max(6 * dpr, rr), v, hue, name, dpr, time, k));
    const gx = colW, gy = rowH, gw = W - colW, gh = H - rowH;
    const rows = pc ? [["CPU", ws.tele.cpu, "90,216,255"], ["RAM", ws.tele.ram, "255,195,90"]] : [["AKIŞ", L.fpsH || [], "90,216,255"], [L.memName || "BELLEK", L.memH || [], "255,195,90"]];
    const pad = 8 * dpr, rh = (gh - pad * 3) / 2;
    g.font = `${9 * dpr}px ui-monospace, Consolas, monospace`;
    rows.forEach(([name, data, col], i) => {
      const y0 = gy + pad + i * (rh + pad);
      g.strokeStyle = "rgba(90,216,255,.12)"; g.lineWidth = 1;
      for (let k = 0; k <= 4; k++) { const y = y0 + (rh * k) / 4; g.beginPath(); g.moveTo(gx + pad, y); g.lineTo(gx + gw - pad, y); g.stroke(); }
      const pts = data.length ? data : [0];
      g.beginPath();
      pts.forEach((v, k) => { const x = gx + pad + ((gw - pad * 2) * k) / 119, y = y0 + rh - (rh * clamp(v, 0, 100)) / 100; k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.strokeStyle = `rgba(${col},.9)`; g.lineWidth = 1.5 * dpr; g.stroke();
      const lastX = gx + pad + ((gw - pad * 2) * (pts.length - 1)) / 119;
      g.lineTo(lastX, y0 + rh); g.lineTo(gx + pad, y0 + rh); g.closePath();
      const fill = g.createLinearGradient(0, y0, 0, y0 + rh); fill.addColorStop(0, `rgba(${col},.25)`); fill.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = fill; g.fill();
      g.fillStyle = `rgba(${col},.95)`; g.fillText(`${name} ${data.length ? Math.round(data.at(-1)) + "%" : "--"}`, gx + pad + 2, y0 + 11 * dpr);
    });
    // nabız çizgisi (durum)
    const busy = ws.state !== "idle";
    g.strokeStyle = busy ? "rgba(87,255,176,.6)" : "rgba(90,216,255,.25)"; g.lineWidth = dpr;
    g.beginPath();
    for (let x = gx; x < W; x += 2 * dpr) { const u = (x / W) * 12 - time * 2, y = H - 4 * dpr - (busy ? Math.max(0, Math.sin(u * 3)) ** 8 * 10 * dpr : 0); x > gx ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  };
}

/** İŞLEMLER: Jarvis'in araç çağrıları zaman çizelgesinde kademeli yatay çubuklar (çalışan çubuk uzar). */
function procs(c, ws) {
  const ghost = Array.from({ length: 9 }, () => ({ x: Math.random(), w: 0.12 + Math.random() * 0.35, s: 0.02 + Math.random() * 0.05 }));
  return (time) => {
    const { g, W, H, dpr } = fit(c);
    g.clearRect(0, 0, W, H);
    const now = performance.now(), list = ws.procs.slice(-12);
    const pad = 6 * dpr, lab = Math.min(W * 0.36, 96 * dpr), x0 = pad + lab, x1 = W - pad, top = pad + 12 * dpr;
    const rowH = Math.max(9 * dpr, Math.min(18 * dpr, (H - top - pad * 2) / Math.max(8, list.length)));
    const span = Math.max(8000, ...list.map((p) => now - p.t0)) * 1.08, X = (t) => x0 + (x1 - x0) * (1 - (now - t) / span);
    g.font = `${8 * dpr}px ui-monospace, Consolas, monospace`; g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const x = x0 + ((x1 - x0) * k) / 4;
      g.strokeStyle = "rgba(90,216,255,.1)"; g.beginPath(); g.moveTo(x, top - 3 * dpr); g.lineTo(x, H - pad); g.stroke();
      g.fillStyle = "rgba(90,216,255,.45)"; g.textAlign = k === 4 ? "right" : "center";
      g.fillText(k === 4 ? "ŞİMDİ" : "-" + Math.round((span * (4 - k)) / 4000) + "s", k === 4 ? x : x, top - 5 * dpr);
    }
    g.textAlign = "left";
    if (!list.length) {
      // boşta: soluk hayalet çubuklar yavaşça akar
      ghost.forEach((b, i) => {
        const y = top + i * rowH * 1.1;
        if (y + rowH > H - pad * 2) return;
        const u = ((b.x + time * b.s) % 1.3) - 0.3;
        g.fillStyle = `rgba(90,216,255,${(0.08 + 0.06 * Math.sin(time * 1.6 + i)).toFixed(3)})`;
        g.fillRect(x0 + (x1 - x0) * u, y + rowH * 0.2, (x1 - x0) * b.w, rowH * 0.55);
      });
      g.fillStyle = "rgba(90,216,255,.5)"; g.fillText("BEKLEMEDE · ARAÇ ÇAĞRISI YOK", pad, H - pad);
      return;
    }
    list.forEach((p, i) => {
      const y = top + i * rowH, end = p.t1 || now, run = !p.t1;
      // çok hızlı biten çağrılar da görünür kalsın: en az iz genişliğinin %5'i
      const xa = clamp(X(p.t0), x0, x1 - (x1 - x0) * 0.05), xb = clamp(Math.max(xa + (x1 - x0) * 0.05, X(end)), x0, x1);
      const col = run ? "90,216,255" : p.ok ? "87,255,176" : "255,74,61";
      g.fillStyle = `rgba(${col},${run ? (0.35 + 0.25 * Math.sin(time * 8 + i)).toFixed(2) : 0.5})`;
      g.fillRect(xa, y + rowH * 0.2, xb - xa, rowH * 0.6);
      if (run) { g.fillStyle = `rgba(${col},.95)`; g.fillRect(xb - 2 * dpr, y + rowH * 0.08, 2 * dpr, rowH * 0.84); }
      g.fillStyle = `rgba(${col},.92)`;
      g.fillText(p.name.length > 15 ? p.name.slice(0, 14) + "…" : p.name, pad, y + rowH * 0.72);
      const ms = end - p.t0;
      if (xb + 36 * dpr < x1) { g.fillStyle = "rgba(200,240,255,.6)"; g.fillText(ms < 1000 ? Math.round(ms) + "ms" : (ms / 1000).toFixed(1) + "s", xb + 4 * dpr, y + rowH * 0.72); }
    });
  };
}

/** Dönen tel kafes şema: dişli + mil + yatak, ölçü çizgileriyle (mavi baskı görünümü). */
function schematic(c, ws) {
  const segs = [];
  const T = 16, r0 = 0.55, r1 = 0.68, depth = 0.18;
  const ring = (n, f) => { const p = []; for (let i = 0; i < n; i++) p.push(f((i / n) * TAU, i)); return p; };
  const gear = ring(T * 4, (a, i) => { const r = [r0, r1, r1, r0][i % 4]; return [Math.cos(a) * r, Math.sin(a) * r]; });
  for (const z of [-depth, depth]) gear.forEach((p, i) => { const q = gear[(i + 1) % gear.length]; segs.push([[p[0], p[1], z], [q[0], q[1], z]]); });
  gear.forEach((p, i) => { if (i % 2 === 0) segs.push([[p[0], p[1], -depth], [p[0], p[1], depth]]); });
  const hub = ring(24, (a) => [Math.cos(a) * 0.18, Math.sin(a) * 0.18]);
  for (const z of [-depth * 1.6, depth * 1.6]) hub.forEach((p, i) => { const q = hub[(i + 1) % hub.length]; segs.push([[p[0], p[1], z], [q[0], q[1], z]]); });
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; segs.push([[Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0], [Math.cos(a) * r0, Math.sin(a) * r0, 0]]); }
  const shaft = ring(12, (a) => [Math.cos(a) * 0.07, Math.sin(a) * 0.07]);
  shaft.forEach((p) => segs.push([[p[0], p[1], -0.9], [p[0], p[1], 0.9]]));
  return (time) => {
    const { g, W, H, dpr } = fit(c);
    g.clearRect(0, 0, W, H);
    const S = Math.min(W, H) * 0.42, cx = W * 0.46, cy = H * 0.5;
    const ay = time * 0.35, ax = 0.55 + Math.sin(time * 0.2) * 0.1, spin = time * (ws.state === "idle" ? 0.4 : 1.6);
    const P = ([x, y, z]) => {
      const xs = x * Math.cos(spin) - y * Math.sin(spin), ys = x * Math.sin(spin) + y * Math.cos(spin);
      const x1 = xs * Math.cos(ay) + z * Math.sin(ay), z1 = -xs * Math.sin(ay) + z * Math.cos(ay);
      const y1 = ys * Math.cos(ax) - z1 * Math.sin(ax), z2 = ys * Math.sin(ax) + z1 * Math.cos(ax);
      const p = 3 / (3 - z2);
      return [cx + x1 * S * p, cy + y1 * S * p, z2];
    };
    g.lineWidth = dpr;
    for (const [a, b] of segs) {
      const pa = P(a), pb = P(b), d = (pa[2] + pb[2]) / 2;
      g.strokeStyle = `rgba(90,216,255,${0.25 + 0.45 * ((d + 1) / 2)})`;
      g.beginPath(); g.moveTo(pa[0], pa[1]); g.lineTo(pb[0], pb[1]); g.stroke();
    }
    // ölçü çizgileri
    g.strokeStyle = "rgba(255,195,90,.55)"; g.fillStyle = "rgba(255,195,90,.85)";
    g.font = `${9 * dpr}px ui-monospace, Consolas, monospace`;
    const y = cy + S * 0.95;
    g.beginPath(); g.moveTo(cx - S * 0.68, y); g.lineTo(cx + S * 0.68, y); g.moveTo(cx - S * 0.68, y - 4 * dpr); g.lineTo(cx - S * 0.68, y + 4 * dpr); g.moveTo(cx + S * 0.68, y - 4 * dpr); g.lineTo(cx + S * 0.68, y + 4 * dpr); g.stroke();
    g.textAlign = "center"; g.fillText("Ø 68.0", cx, y - 4 * dpr);
    g.textAlign = "left";
    const lx = cx + S * 0.82;
    ["Z = 16", "M = 2.0", "B = 18.0", `ω = ${(ws.state === "idle" ? 0.4 : 1.6).toFixed(1)} r/s`].forEach((t, i) => g.fillText(t, lx, cy - S * 0.4 + i * 13 * dpr));
  };
}
