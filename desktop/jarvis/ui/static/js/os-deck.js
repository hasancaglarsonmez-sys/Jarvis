// Telefon sahnesi: Jarvis OS'un küçük ekran düzeni. PC'deki pencerelerin hepsi burada da var; sohbetin üstünde, çerçevesiz proje
// çiziminin önünde üst üste binen hafif saydam pencereler durur. Jarvis'in açtığı paneller aynı sahneye gelir.
//  - Sahneler: PROJE (çizim, yakın plan, kod, dünya…) · render alınca film render'ı · PROJELER · VERİ (ölçümler, dünya, bağlantı).
//  - Alttaki sekmeler pencereleri adıyla öne alır · pencereye dokun: öne al · kaydır: sonraki pencere · SES'e dokun: konuş.
//  - Alt çubuk aşağı/yukarı çekilince (ya da ⤢) sahne büyür, küçülür; Canlı Mod'da kendiliğinden tam boy olur.
//  - Bir iş sürerken yakın planın yerine İŞLEMLER, görünüşlerin yerine TERMİNAL gelir.
// Telefon tek başınayken de (PC'siz) aynı çalışır. Jarvis OS açıkken ve klasik temada kapalıdır.

import { ambient, codeSource } from "./os-ambient.js";
import { codeWindow, dirWindow, logHtml } from "./os-code.js";
import { globeScene } from "./os-globe.js";
import { flowBoard, ground, linkNet, neural, steps, vitals, voiceScene } from "./os-stage.js";
import { KINDS } from "./panel-spec.js";
import { renderPanel } from "./panels.js";
import { Pano } from "./dal/pano.js";
import { dalTuval } from "./os-dal.js";
import { animate, canvasFitter, perfLevel } from "./perf.js";
import { play } from "./sfx.js";

const SIZE_KEY = "jarvis.deck.size", LIVE_KEY = "jarvis.deck.live", SIZES = ["mini", "half", "full"];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), up = (s) => String(s ?? "").toLocaleUpperCase("tr");
/** Telefon ekranı: dar ya da yatay tutulan (alçak) ekran. */
export const isPhone = () => innerWidth <= 760 || (innerHeight <= 500 && innerWidth <= 1000);

// ---------------------------------------------------------------- pencereler
/** Kimlikler ve kodlar PC'dekiyle aynıdır (workshop.js WINS). [kod, başlık, sekme adı] */
export const PAGES = {
  dal: ["D-00", "DALLAR", "DALLAR"], yakin: ["P-06", "YAKIN PLAN", "YAKIN PLAN"], parca: ["P-03", "PARÇALAR", "PARÇALAR"], gorunus: ["P-04", "GÖRÜNÜŞLER", "GÖRÜNÜŞ"], code: ["K-01", "KOD", "KOD"], net: ["B-01", "BAĞLANTI", "BAĞLANTI"], proc: ["R-01", "İŞLEMLER", "İŞLEMLER"],
  term: ["T-01", "TERMİNAL", "TERMİNAL"], dizin: ["D-01", "DİZİN", "DİZİN"], graphs: ["S-02", "TELEMETRİ", "TELEMETRİ"], dunya: ["E-01", "DÜNYA", "DÜNYA"], nodes: ["N-01", "YETENEKLER", "YETENEK"],
};
/** Söylenen pencere adı → kimlik (PC'deki adlar da geçer). */
const NAMES = [
  ["dal", /^(dal(lar([ıi]m)?)?|dallı pencereler|program(lar([ıi]m)?)?)$/i], ["yakin", /^(yak[ıi]n( plan)?|kamera ?yak[ıi]n|close ?up)$/i], ["parca", /^(parça(lar)?( listesi)?|bileşenler?)$/i], ["gorunus", /^(görünüş(ler)?|görünüm(ler)?)$/i], ["code", /^(kod(lar)?|kod penceresi|yazılan kod)$/i], ["net", /^(bağlantı(lar)?|ağ|bağlantı ağı)$/i],
  ["proc", /^(işlem(ler)?|süreçler)$/i], ["term", /^(terminal|konsol|komut satırı|günlük)$/i], ["dizin", /^(dizin|klasörler|dosya listesi)$/i], ["graphs", /^(telemetri|ölçüm(ler)?|grafik(ler)?|sistem( durumu)?)$/i], ["dunya", /^(dünya|yerküre|küre|saat(ler)?)$/i], ["nodes", /^(yetenek(ler)?|araçlar)$/i],
];
export const pageOf = (name) => { const n = String(name || "").trim().replace(/\s+(pencere(si)?|panel(i)?|ekran[ıi]?)$/i, ""); return PAGES[n] ? n : NAMES.find(([, re]) => re.test(n))?.[0] || ""; };

// ------------------------------------------------------------------ düzen
// [sol, üst, en, boy, sıra] (sahnenin yüzdesi). scene: proje önde · win: bir pencere ya da panel önde · gal: projeler · data: veri
// real: render sahnesi · pop: çizimin üstünde beliren paneller (yeniden eskiye) · rest: dinlenen son panel bu pencerenin yerini alır
// ins: öndeki pencerelerin çizimde kapattığı pay [sol, sağ, alttaki satırlarda sağ]
const LAY = {
  mini: {
    scene: { main: [0, 0, 100, 100, 1], globe: [74, 3, 25, 94, 6] }, win: { win: [0, 2, 75, 96, 5], globe: [76, 3, 23, 94, 6] }, pop: [[24, 8, 49, 88, 7]], ins: [0, 24, 26],
  },
  half: {
    scene: { main: [0, 0, 100, 100, 1], globe: [71, 1, 28, 32, 6], yakin: [58, 55, 41, 44, 5] }, ins: [0, 20, 42],
    win: { win: [1, 15, 98, 84, 6], main: [0, 0, 100, 100, 1], globe: [77, 0, 22, 23, 8] },
    gal: { main: [0, 11, 100, 89, 1], globe: [81, 76, 18, 23, 7] }, real: { main: [0, 0, 100, 100, 1], globe: [79, 11.5, 20, 25, 6] },
    data: { graphs: [0.5, 11, 69, 50, 3], dunya: [24, 47, 75.5, 52.5, 5], globe: [73, 2, 26, 31, 6] }, pop: [[33, 42, 66, 57, 9]],
  },
  full: {
    scene: { main: [0, 0, 100, 50, 1], globe: [71, 0.7, 28, 16.5, 7], code: [0.5, 50.8, 56, 22.5, 4], yakin: [43.5, 49.2, 56, 27, 6], gorunus: [0.5, 71.5, 47, 28, 5], dunya: [38, 74, 61.5, 25.5, 7] }, ins: [0, 16, 0],
    win: { win: [1, 9.5, 98, 53, 8], globe: [77, 0.5, 22, 12, 9], main: [0, 62.8, 100, 37.2, 1], yakin: [57, 73.5, 42, 24, 5] },
    gal: { main: [0, 7, 100, 67, 1], globe: [76, 60, 23, 13.5, 8], code: [0.5, 74.5, 55, 25, 5], dunya: [41, 76, 58, 23.5, 6] }, real: { main: [0, 0, 100, 100, 1], globe: [79, 7, 20, 12.5, 6] },
    data: { graphs: [0.5, 7.5, 70, 27, 4], globe: [72, 1.5, 27, 16, 8], dunya: [19, 30, 80, 28, 5], nodes: [0.5, 52, 58, 23, 6], net: [0, 60, 100, 40, 1] }, pop: [[20, 50.5, 79, 32, 11], [1, 66, 76, 32, 10]], rest: "gorunus",
  },
  wide: {
    scene: { main: [0, 0, 100, 100, 1], code: [0.5, 5, 26, 55, 4], gorunus: [4, 50, 21, 49, 5], globe: [81.5, 1, 18, 40, 7], yakin: [71, 42.5, 28.5, 56.5, 6] }, ins: [26, 25, 28],
    win: { win: [19, 2, 61, 96, 7], main: [0, 0, 100, 100, 1], code: [0.5, 17, 26, 50, 4], globe: [79, 2, 20.5, 47, 8], yakin: [73, 45, 26, 54, 5] },
    gal: { main: [0, 9, 100, 91, 1], globe: [83, 57, 16.5, 41, 7] }, real: { main: [0, 0, 100, 100, 1], globe: [83.5, 14, 16, 38, 6] },
    data: { graphs: [0.5, 11, 37, 50, 4], nodes: [3, 52, 33, 46.5, 5], dunya: [31, 5, 47, 62, 6], globe: [79, 2, 20.5, 47, 8], net: [36, 34, 63, 65, 1] }, pop: [[55, 42.5, 44, 56, 10], [16, 32, 43, 66, 9]], rest: "code",
  },
};
/** İş sürerken sahnedeki süs pencerelerinin yerine gelenler. */
const BUSY = { yakin: "proc", gorunus: "term" };
export const deckKind = (w, h) => (h < 132 ? "mini" : w >= 600 && w > h * 1.75 ? "wide" : h > w * 1.12 ? "full" : "half");

/**
 * Pencerelerin yeri (saf işlev): front: öndeki pencere ya da panel · mode: main | gallery | data · panels: [{ id, auto }] eskiden yeniye
 * real: render sahnesi · busy: iş sürüyor → { kind, rects: { kimlik: [x, y, w, h, sıra] }, ins }; yeri olmayan pencere görünmez.
 */
export function deckLayout(w, h, { front = "main", mode = "main", panels = [], real = false, busy = false } = {}) {
  const kind = deckKind(w, h), L = LAY[kind], open = front !== "main", base = (open && L.win) || (mode === "gallery" && L.gal) || (mode === "data" && L.data) || (real && L.real) || L.scene, rects = {}, P = new Set(panels.map((p) => p.id));
  for (const [k, r] of Object.entries(base)) { const id = k === "win" ? front : busy && BUSY[k] && base === L.scene ? BUSY[k] : k; if (k === "win" || id !== front || id === "main") rects[id] = [...r]; }
  if (!open && !(real && base === L.real)) {
    let pop = 0; const rest = []; for (const p of [...panels].reverse()) { const r = p.auto && mode !== "gallery" ? L.pop[pop] : null; if (r) { rects[p.id] = [...r]; pop++; } else rest.push(p.id); }
    if (rest.length && L.rest && rects[L.rest] && !busy) { rects[rest[0]] = rects[L.rest]; delete rects[L.rest]; }
  }
  return { kind, rects, open, panel: P.has(front), ins: base === L.scene ? L.ins : [0, 0, 0] };
}

// ------------------------------------------------------------------ sahne
/** Yatayda kendi kayan içerik (geniş tablo, kod): kaydırma onundur. */
const scroller = (el, stop) => { for (; el && el !== stop; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 6 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };
/** Çizimin sıklığı: öndeyken ve arkadayken kaç karede bir (30 karelik saatte). */
const EVERY = { main: [1, 5], dal: [1, 3], globe: [2, 2], yakin: [2, 3], parca: [2, 4], gorunus: [3, 5], net: [1, 2], proc: [2, 3], graphs: [2, 4], dunya: [3, 3], nodes: [2, 4], code: [1, 1], dizin: [1, 1], term: [9, 9] };

export class Deck {
  /** host: #core-wrap · mic(): dinlemeyi aç/kapat · onClose(id): panel kapat düğmesi */
  constructor({ host, ws, bench, mic = () => {}, onClose = () => {} }) {
    Object.assign(this, { host, ws, bench, mic, onClose }); this.pages = new Map(); this.sec = {}; this.front = "main"; this.mode = "main"; this.touched = -1e9; this.hints = []; this.acc = {};
    this.size = SIZES.includes(localStorage.getItem(SIZE_KEY)) ? localStorage.getItem(SIZE_KEY) : "half";
  }
  on() { return !this.ws?.on && document.body.classList.contains("film") && !!this.host; }
  /** Boşta panel açılabilir mi: sohbet sekmesi, proje sahnesi önde ve bir süredir dokunulmamış. */
  idleOk() { return this.on() && document.body.dataset.tab === "chat" && this.front === "main" && this.mode === "main" && this.size !== "mini" && performance.now() - this.touched > 20000; }

  /** Jarvis OS açıldı/kapandı ya da tema değişti. */
  sync() {
    const on = this.on(); if (!this.host) return; if (on && !this.el) this.build();
    this.host.classList.toggle("deck-on", on); if (on) document.body.dataset.glass ||= localStorage.getItem("jarvis.os.glass") || "2"; this.setSize(this.size, { save: false });
    if (on && !this.loop) { this.ws?.watchBattery?.(); this.loop = animate((now, dt) => this.tick(now, dt), { fps: 30, el: this.el }); if (!this.bench.prj) this.bench.refresh("", { quiet: true }); this.place(); } else if (!on) { this.loop?.stop(); this.loop = null; }
  }

  build() {
    const el = (this.el = document.createElement("div")), cv = `<canvas data-sharp="2.5"></canvas>`, dom = { code: 1, dizin: 1, term: 1, dal: 1 }; el.id = "deck";
    el.innerHTML = `<canvas id="dk-bg"></canvas><canvas id="dk-amb"></canvas><div id="dk-wins"><section class="dk dk-holo" data-id="main">${cv}</section>${[["globe", ["C-00", "SES"]], ...Object.entries(PAGES)].map(([id, [c, t]]) => `<section class="dk${id === "net" ? " dk-holo" : ""} off" data-id="${id}"><header><span>${c}</span><b>${t}</b></header>${dom[id] ? `<div class="dk-b">${id === "term" ? '<pre class="ws-log"></pre>' : ""}</div>` : cv}</section>`).join("")}<div id="dk-hint" aria-hidden="true"></div></div>
      <canvas id="dk-steps" data-sharp="2.5" aria-hidden="true"></canvas>
      <nav id="dk-bar"><div class="dk-tabs" role="tablist" aria-label="Pencereler"></div><button data-a="prev" aria-label="Önceki proje" title="Önceki proje">‹</button><button data-a="next" aria-label="Sonraki proje" title="Sonraki proje">›</button><button data-a="x" aria-label="Kapat" title="Kapat">✕</button><button data-a="size" aria-label="Sahneyi büyüt ya da küçült" title="Sahneyi büyüt / küçült">⤢</button></nav>`;
    this.host.prepend(el); this.wins = el.querySelector("#dk-wins"); this.bar = el.querySelector("#dk-bar"); this.tabs = el.querySelector(".dk-tabs"); this.hint = el.querySelector("#dk-hint"); for (const s of el.querySelectorAll(".dk")) this.sec[s.dataset.id] = s;
    // çizimler PC'deki sahnelerin aynısı: proje, yakın plan, parçalar, görünüşler, bağlantı, işlemler, telemetri, dünya, yetenekler, ses
    const b = this.bench, w = this.ws, cvs = (id) => this.sec[id].querySelector("canvas"), body = (id) => this.sec[id].querySelector(".dk-b"), src = codeSource(() => b), scene = (id, paint) => { const c = cvs(id), fit = canvasFitter(c); b.bind(c, { rotate: id === "main" }); return (t) => { const { g, W, H, dpr } = fit(); if (W < 40 || H < 40) return; b.tick(t); paint(g, W, H, dpr); }; };
    this.kod = codeWindow(body("code"), src); this.amb = ambient(el.querySelector("#dk-amb"), w || {}, { columns: 4, source: src }); this.stepBar = steps(el.querySelector("#dk-steps"), w); const log = body("term").firstElementChild; let seen = null;
    this.draw = {
      main: scene("main", (g, W, H, dpr) => { const [l, r, rb] = this.ins || [0, 0, 0]; if (this.mode === "gallery" && this.front === "main") b.gallery(g, W, H, dpr); else b.main(g, W, H, dpr, { compact: true, phone: true, l: (l * W) / 100, r: (r * W) / 100, rb: (rb * W) / 100, rt: (this.rt * W) / 100 }); }),
      yakin: scene("yakin", (...a) => b.closeup(...a)), parca: scene("parca", (...a) => b.parts(...a)), gorunus: scene("gorunus", (...a) => b.views(...a)), globe: voiceScene(cvs("globe"), w), net: linkNet(cvs("net"), w), proc: flowBoard(cvs("proc"), w), graphs: vitals(cvs("graphs"), w), dunya: globeScene(cvs("dunya"), w), nodes: neural(cvs("nodes"), w),
      code: (t) => this.kod.tick(t), dizin: dirWindow(body("dizin"), w), term: () => { const L = w.lines, last = L.at(-1); if (last === seen && log.childElementCount) return; seen = last; log.innerHTML = logHtml(L, true, 80); log.parentNode.scrollTop = 1e9; },
    };
    this.dalKur(); const bg = el.querySelector("#dk-bg"); new ResizeObserver(() => { const d = Math.min(1.5, devicePixelRatio || 1), W = el.clientWidth, H = el.clientHeight, g = bg.getContext("2d"); if (!W || !H) return; bg.width = W * d; bg.height = H * d; g.scale(d, d); ground(g, W, H, 6, { top: 0, bar: 0 }); this.place(); }).observe(el);
    const st = () => { if (this.on()) w?.setState?.(this.host.dataset.state || "idle"); }; new MutationObserver(st).observe(this.host, { attributes: true, attributeFilter: ["data-state"] }); st();
    this.bind();
  }

  /** DALLAR sayfası: çalışan ya da son açılan programın dallı pencereleri; öndeyken dokununca düzenleyici açılır. d: kayıtlı programlar, ac(): düzenleyici */
  dalBagla(d, ac, o = {}) { this.dalO = { d, ac, o }; this.dalKur(); }
  dalKur() {
    if (this.dal || !this.dalO || !this.sec.dal) return; const { d, o } = this.dalO, P = (this.dal = new Pano(d, { salt: true, ...o })), ciz = dalTuval(P.c, P); P.c.dataset.sharp = "2.5"; this.sec.dal.querySelector(".dk-b").append(P.el); this.draw.dal = (t) => { if (o.resim) this.bench.tick(t); ciz(t); };
  }
  /** Bir program başlayınca sayfası öne gelir, bitince (dokunulmadıysa) proje sahnesine dönülür. */
  dalGoster(on, elle = true) {
    if (!this.on() || !this.dal) return; clearTimeout(this.dalT); const now = performance.now(); if (on) { if (!elle && now - this.touched < 15000) return; if (this.front === "main" || this.front === "dal") { this.dalBen = this.front === "main" || this.dalBen; if (this.mode !== "main") this.mode = "main"; this.go("dal"); } return; }
    if (this.dalBen && this.front === "dal") { const t0 = now; this.dalT = setTimeout(() => { if (this.front === "dal" && this.touched < t0) this.scene(); this.dalBen = false; }, 7000); } else this.dalBen = false;
  }

  bind() {
    let s = null; const main = this.sec.main.querySelector("canvas"), end = () => { s = null; };
    // proje arkadayken dokunuş onu öne alır, döndürmez
    this.sec.main.addEventListener("pointerdown", (e) => { if (this.front !== "main") { e.stopPropagation(); this.scene(); } }, true);
    this.wins.addEventListener("pointerdown", (e) => { this.touched = performance.now(); s = { x: e.clientX, y: e.clientY, id: e.target.closest(".dk")?.dataset.id, hold: (e.target === main && this.mode === "main") || scroller(e.target, this.wins) }; });
    this.wins.addEventListener("pointercancel", end);
    this.wins.addEventListener("pointerup", (e) => {
      const q = s; s = null; if (!q) return; const dx = e.clientX - q.x, dy = e.clientY - q.y; this.touched = performance.now();
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (!q.hold) this.step(dx < 0 ? 1 : -1); return; }
      if (q.id === "dal" && this.front === "dal" && Math.hypot(dx, dy) <= 8) { this.dalO?.ac(); return; }
      if (Math.hypot(dx, dy) > 8 || !q.id || q.id === this.front || q.id === "main") return;
      if (q.id === "globe") { play("click"); this.mic(); } else this.go(q.id);
    });
    // alt çubuk: sekmeler ve düğmeler; aşağı/yukarı çekerek boy, yana çekerek sekmeler (dokunmatikte tarayıcı kaydırır, farede burada)
    let d = null; this.bar.addEventListener("pointerdown", (e) => { d = { x: e.clientX, y: e.clientY, l: this.tabs.scrollLeft, mouse: e.pointerType === "mouse" }; this.touched = performance.now(); if (d.mouse) this.bar.setPointerCapture?.(e.pointerId); });
    this.bar.addEventListener("pointermove", (e) => { if (d?.mouse && Math.abs(e.clientX - d.x) > 5) this.tabs.scrollLeft = d.l - (e.clientX - d.x); });
    this.bar.addEventListener("pointercancel", () => { d = null; });
    this.bar.addEventListener("pointerup", (e) => {
      if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d = null; if (Math.abs(dy) > 26 && Math.abs(dy) > Math.abs(dx)) { this.setSize(SIZES[clamp(SIZES.indexOf(this.size) + (dy > 0 ? 1 : -1), 0, 2)], { user: true }); return; } if (Math.abs(dx) > 8) return;
      const t = document.elementFromPoint(e.clientX, e.clientY)?.closest("#dk-bar button"); if (!t) return; play("click");
      switch (t.dataset.a) {
        case "prev": case "next": if (this.mode !== "main") this.scene(); this.bench.next(t.dataset.a === "next" ? 1 : -1); break;
        case "x": if (this.pages.has(this.front)) this.onClose(this.front); else this.scene(); break;
        case "size": this.setSize(this.size === "full" ? "half" : "full", { user: true }); break;
        default: this.open(t.dataset.p);
      }
    });
  }

  // ------------------------------------------------------------- boy ve yerleşim
  setSize(size, { save = true, user = false } = {}) {
    this.size = size; if (size === "mini") this.front = "main"; if (save) localStorage.setItem(SIZE_KEY, size); if (user && this.isLive) localStorage.setItem(LIVE_KEY, size === "full" ? "1" : "0");
    const on = this.on(); for (const s of SIZES) document.body.classList.toggle("deck-" + s, on && s === size); if (on && user) play("max"); if (this.wins) requestAnimationFrame(() => this.place()); this.caption();
  }
  max(on = true) { this.setSize(on ? "full" : "half"); }
  /** Canlı Mod (eller serbest): yazmaya gerek yok, sahne tam boy olur; bitince eski boyuna döner. */
  live(on) { if (on === !!this.isLive) return; this.isLive = on; if (!this.on() || !isPhone()) return; if (on) { this.before = this.size; if (localStorage.getItem(LIVE_KEY) !== "0") this.setSize("full", { save: false }); } else if (this.before) { if (this.size === "full") this.setSize(this.before, { save: false }); this.before = ""; } }

  /** Render ya da iş sürüyor mu: sahnenin düzeni buna göre değişir. */
  flags() { const b = this.bench, w = this.ws, now = performance.now(), last = w?.procs.at(-1); return { real: !!b.sc && !b.sc.flat && this.mode === "main" && (b.manual?.real ?? (b.v.real > 0.02 ? 1 : 0)) > 0, busy: !!last && (!last.t1 || now - last.t1 < 5000) && now - last.t0 > 500 }; }
  place() {
    if (!this.wins) return; const W = this.wins.clientWidth, H = this.wins.clientHeight; if (!W || !H) return;
    const f = this.flags(), { kind, rects, ins, open, panel } = deckLayout(W, H, { front: this.front, mode: this.mode, ...f, panels: [...this.pages].map(([id, w]) => ({ id, auto: w.auto })) }); this.el.dataset.l = kind; this.rects = rects; this.ins = ins; { const q = rects.globe; this.rt = q && q[1] < 5 && q[0] > 50 ? 100 - q[0] : 0; } this.flag = `${f.real}|${f.busy}`; if (this.ws) this.ws.deckWins = Object.keys(rects).length;
    this.host.classList.toggle("dk-open", open); this.host.classList.toggle("dk-wide-cap", !open && this.mode !== "main"); this.host.classList.toggle("dk-panel", panel);
    for (const [id, s] of [...Object.entries(this.sec), ...[...this.pages].map(([k, w]) => [k, w.el])]) { const r = rects[id]; s.classList.toggle("off", !r); s.classList.toggle("front", id === this.front && id !== "main"); if (r) { ["--x", "--y", "--w", "--h"].forEach((k, i) => s.style.setProperty(k, r[i] + "%")); s.style.zIndex = r[4]; } }
    const q = rects.globe; if (q) { const px = [(q[0] / 100) * W, (q[1] / 100) * H, (q[2] / 100) * W, (q[3] / 100) * H]; ["--sx", "--sy", "--sw", "--sh"].forEach((k, i) => this.host.style.setProperty(k, Math.round(px[i]) + "px")); this.host.classList.toggle("dk-tiny", px[3] < 88); }
    // altyazı: çizimin sol üstünde; önde kod penceresi varsa onun sağında, render sahnesinde açık şeridin altında
    this.host.style.setProperty("--cx", Math.round((ins[0] / 100) * W + (open || this.mode !== "main" ? 5 : 34)) + "px"); this.host.style.setProperty("--cy", (open || this.mode !== "main" ? 3 : f.real ? 38 : 20) + "px");
    this.caption();
  }
  /** Sekmeler: PROJE, açık paneller (beyaz noktalı), pencereler, PROJELER, VERİ. */
  caption() {
    if (!this.bar) return; const b = this.bench, n = b.list.length, cur = this.front !== "main" ? this.front : this.mode === "main" ? "main" : this.mode, open = this.front !== "main", show = (a, v) => { this.bar.querySelector(`[data-a="${a}"]`).hidden = !v; };
    const list = [["main", b.prj?.sample ? "ÖRNEK PROJE" : n > 1 && b.i >= 0 ? `PROJE ${b.i + 1}/${n}` : "PROJE"], ...[...this.pages].map(([id, w]) => [id, w.title, "pn"]), ...Object.entries(PAGES).map(([id, [, , t]]) => [id, t]), ["gallery", "PROJELER"], ["data", "VERİ"]];
    const html = list.map(([id, t, c]) => `<button role="tab" data-p="${esc(id)}" class="${[c, id === cur && "on"].filter(Boolean).join(" ")}" aria-selected="${id === cur}">${esc(t)}</button>`).join(""); if (this.tabHtml !== html) { this.tabHtml = html; this.tabs.innerHTML = html; const a = this.tabs.querySelector(".on"); if (a && cur !== this.tabAt) { this.tabAt = cur; this.tabs.scrollTo?.({ left: a.offsetLeft - (this.tabs.clientWidth - a.offsetWidth) / 2, behavior: "smooth" }); } }
    show("prev", !open && n > 1); show("next", !open && n > 1); show("x", open); this.bar.querySelector('[data-a="size"]').textContent = this.size === "full" ? "⤡" : "⤢";
  }

  // ------------------------------------------------------------- pencereler
  order() { return ["main", ...this.pages.keys(), ...Object.keys(PAGES)]; }
  /** Dal paneli telefonda tam boy açılır; öndeki başka bir şey olunca sahne eski boyuna döner. */
  dalBoy() { if (!this.dalOnce || this.pages.get(this.front)?.dal) return; const s = this.dalOnce; this.dalOnce = ""; if (this.size === "full") this.setSize(s, { save: false }); }
  go(id) { if (id !== "main" && !this.pages.has(id) && !PAGES[id]) id = "main"; if (id === this.front) return this.place(); this.front = id; this.dalBoy(); if (id !== "main" && this.size === "mini") this.setSize("half", { save: false }); play("open"); this.place(); }
  step(d) { const ids = this.order(), i = Math.max(0, ids.indexOf(this.front)); if (this.mode !== "main") this.mode = "main"; const id = ids[(i + d + ids.length) % ids.length]; this.go(id); return id; }
  /** Söylenen ad → pencere ya da açık panel kimliği ("" yoksa). */
  find(q) { const n = up(String(q || "").trim()).replace(/ PANEL[İI]$/, ""); if (/^(PROJE|PROJE SAHNESİ|SAHNE|SES|KÜRE)$/.test(n)) return "main"; const p = n.length > 2 && [...this.pages].reverse().find(([, w]) => w.title === n || w.title.includes(n)); return pageOf(q) || (p ? p[0] : ""); }
  /** Pencerenin söylenecek adı: "Yakın plan", "Proje sahnesi", panelde kendi başlığı. */
  name(id) { const s = (id === "main" ? "PROJE SAHNESİ" : PAGES[id]?.[1] || this.pages.get(id)?.title || "PENCERE").toLocaleLowerCase("tr"); return s.charAt(0).toLocaleUpperCase("tr") + s.slice(1); }
  scene() { if (this.mode !== "main") { this.mode = "main"; this.bench.hits.delete(this.sec.main?.querySelector("canvas")); } this.go("main"); }
  gallery() { this.set("gallery"); }
  /** VERİ sahnesi (PC'nin 4. masaüstü): ölçümler, dünya, yetenekler, bağlantı. */
  data() { this.set("data"); }
  set(mode) { this.mode = mode; if (this.size === "mini") this.setSize("half", { save: false }); this.go("main"); }
  /** Sekme ya da sesle: pencere, panel, proje sahnesi, projeler, veri. */
  open(id) { if (id === "gallery") this.gallery(); else if (id === "data") this.data(); else if (id === "main") this.scene(); else this.go(id); }
  /** PC'nin masaüstleri telefonda sahnedir: 1 ANA, 2 PROJE ATÖLYESİ (tam boy), 3 PROJELER, 4 VERİ. */
  desk(n) { if (n === 3) this.gallery(); else if (n === 4) this.data(); else { this.scene(); if (n === 2) this.max(true); } return ["proje sahnesi", "proje sahnesi tam boy", "projeler ekranda", "veri ekranı"][clamp(n, 1, 4) - 1]; }

  /** Paneli sahneye getirir: auto → çizimin üstünde belirir, değilse öne geçer. */
  show(e, { auto = false, by = "", arka = false } = {}) {
    if (!this.el) this.sync(); if (!this.wins) return; const p = e.p; let w = this.pages.get(p.id);
    if (!w) {
      const el = document.createElement("section"); el.className = "dk dk-pn in"; el.dataset.id = p.id; el.innerHTML = `<header><span></span><b></b><i></i></header><div class="dk-b pn-body"></div>`; w = { el }; this.wins.appendChild(el); setTimeout(() => el.classList.remove("in"), 700);
      if (auto) play("build");
    }
    w.title = up(p.title); w.auto = auto && by !== "user"; w.el.classList.toggle("bad", !!p.bad); const [c, t, k] = w.el.firstElementChild.children; c.textContent = p.code || ""; t.textContent = w.title; k.textContent = KINDS[p.kind] || "";
    w.ctrl?.destroy(); const body = w.el.querySelector(".dk-b"); body.dataset.kind = p.kind; w.ctrl = renderPanel(body, p);
    w.t = performance.now(); this.pages.delete(p.id); this.pages.set(p.id, w); w.dal = p.kind === "dal"; if (!w.auto && !arka) { this.mode = "main"; this.go(p.id); if (w.dal && isPhone() && this.size !== "full") { this.dalOnce = this.size; this.setSize("full", { save: false }); } } this.place();
  }
  remove(id) {
    const w = this.pages.get(id); if (!w) return; this.pages.delete(id); w.ctrl?.destroy(); w.el.classList.add("out"); setTimeout(() => w.el.remove(), 260);
    if (this.front === id) this.front = [...this.pages].filter(([, q]) => !q.auto).at(-1)?.[0] || "main"; this.dalBoy(); this.place();
  }
  clear() { for (const id of [...this.pages.keys()]) this.remove(id); }
  code(text, lang, title) { if (this.on()) this.kod?.push(text, lang, title); }

  /** Tezgâhta değişiklik (yeni proje, iş başladı…) ya da ses kuralları yüklendi. */
  changed(why) {
    if (!this.el) return; if (why === "project" || why === "pick" || why === "work") { if (this.mode === "gallery") this.scene(); this.kod?.fresh(); }
    if (why === "work" && performance.now() - this.touched > 4000) this.scene(); this.caption();
  }

  /** Beliren panel bir süre sonra kenara çekilir (sekmesi kalır): sahne yine projeye kalır. */
  rest(now) { const ms = this.el.dataset.l === "full" ? 16000 : 9000; for (const w of this.pages.values()) if (w.auto && now - w.t > ms && now - this.touched > 5000) { w.auto = false; this.place(); } }
  /** Söz yokken solda bir öneri: ne söylenebilir (gerçek ses komutlarından). */
  tip(now) {
    const k = Math.floor(now / 1000) % 22, on = this.size !== "mini" && this.front === "main" && this.mode === "main" && k >= 12 && k < 20 && this.hints.length && !document.getElementById("dictation")?.classList.contains("on") && !this.pages.size, h = this.hint; if (on && !h.classList.contains("on")) h.innerHTML = `<small>SÖYLEYEBİLİRSİNİZ</small><span>${esc(up(this.hints[Math.floor(now / 22000) % this.hints.length]))}</span>`; h.classList.toggle("on", !!on);
  }

  tick(now, dt = 0.033) {
    const t = now / 1000, n = (this.n = (this.n || 0) + 1), low = perfLevel() === "low" ? 2 : 1; if (!this.rects) return this.place(); this.ws?.localTele?.(t, dt); let i = 0;
    for (const id in this.draw) {
      i++; if (!this.rects[id]) continue; const ev = EVERY[id][id === this.front ? 0 : 1] * (id === "code" || id === "dizin" ? 1 : low), a = (this.acc[id] = (this.acc[id] || 0) + dt); if (ev > 1 && (n + i) % ev) continue; this.acc[id] = 0;
      try { this.draw[id](t, Math.min(0.12, a)); } catch (e) { if (this.bad !== id) { this.bad = id; console.error("Sahne çizilemedi:", id, e); } }
    }
    this.amb(t); if (n % 4 === 0) this.stepBar(t);
    if (n % 6 === 0) { const f = this.flags(); if (`${f.real}|${f.busy}` !== this.flag) this.place(); for (const id in this.sec) if (this.rects[id] && id !== "main") this.meter(this.sec[id], this.ws?.meterOf?.(id, this.kod)); for (const w of this.pages.values()) { const e = w.el.querySelector(".dk-b"), room = e.scrollHeight - e.clientHeight; this.meter(w.el, room > 6 ? Math.max(6, (e.scrollTop / room) * 100) : 100); } }
    if (n % 30 === 0) { this.rest(now); this.caption(); this.tip(now); }
  }
  /** Pencerenin altındaki kalın beyaz çubuk: PC'deki gibi pencerenin gerçek ölçüsü. */
  meter(el, v) { const s = String(Math.round(Number.isFinite(v) ? clamp(v, 0, 100) : 100)); if (el._mp !== s) { el._mp = s; el.style.setProperty("--mp", s); } }
}
