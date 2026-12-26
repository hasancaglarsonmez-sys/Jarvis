// Telefon sahnesi: Jarvis OS'un küçük ekran düzeni. Sohbetin üstünde, üst üste binen hafif saydam pencereler durur:
// açık projenin canlı teknik çizimi, kutulu ses küresi ve kod; Jarvis'in açtığı paneller aynı sahneye gelir.
//  - Jarvis'in kendiliğinden açtığı panel çizimin üstünde belirir; bilerek açtığı panel öne geçer.
//  - Kaydır: sonraki pencere · dokun: öne al · küreye dokun: konuş · ⤢: tam boy sahne (parçalar, görünüşler, işlemler).
//  - Alt çubuk aşağı/yukarı çekilerek de büyür ve küçülür; Canlı Mod'da kendiliğinden tam boy olur.
// Telefon tek başınayken de (PC'siz) aynı çalışır. Jarvis OS açıkken ve klasik temada kapalıdır.

import { ambient, codeSource } from "./os-ambient.js";
import { codeWindow } from "./os-code.js";
import { flowBoard, ground } from "./os-stage.js";
import { KINDS } from "./panel-spec.js";
import { renderPanel } from "./panels.js";
import { animate, canvasFitter, perfLevel } from "./perf.js";
import { play } from "./sfx.js";

const SIZE_KEY = "jarvis.deck.size", LIVE_KEY = "jarvis.deck.live", SIZES = ["mini", "half", "full"], BAR = 28;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), up = (s) => String(s ?? "").toLocaleUpperCase("tr");

// ------------------------------------------------------------------ düzen
// [sol, üst, en, boy, sıra] (sahnenin yüzdesi). scene: proje önde · gal: bütün projeler · panel: açılan panel önde
// pop: çizimin üstünde beliren paneller (yeniden eskiye) · peek: arkadan yalnız başlığı görünen paneller
const LAY = {
  mini: { scene: { main: [0, 3, 74, 95, 3], ses: [66, 0, 34, 100, 6] }, panel: { panel: [0, 3, 80, 95, 6], ses: [74, 0, 26, 100, 7] }, pop: [[24, 14, 50, 84, 5]], peek: [] },
  half: {
    scene: { main: [1, 11, 84, 78, 3], ses: [65, 0, 35, 43, 6], code: [45, 60, 54, 39, 5] },
    panel: { panel: [1, 14, 98, 85, 6], main: [3, 7, 58, 50, 2], ses: [74, 0, 25, 25, 7] },
    gal: { main: [1, 9, 98, 90, 3], ses: [76, 0, 24, 24, 7] }, pop: [[37, 45, 62, 54, 9]], peek: [[4, 5.5, 56, 40, 2], [11, 0, 50, 40, 1]],
  },
  full: {
    scene: { main: [1, 6, 98, 44, 3], ses: [66, 0, 34, 20, 7], parts: [47, 45, 52, 30, 5], code: [0, 47, 56, 27, 4], views: [1, 71, 54, 28, 3], flow: [38, 73, 61, 26, 6] },
    panel: { panel: [1, 9, 98, 60, 8], main: [3, 4.5, 60, 30, 2], ses: [70, 0, 29, 15, 9], code: [0, 67, 60, 32, 5], flow: [40, 72, 59, 27, 6] },
    gal: { main: [1, 6, 98, 64, 4], ses: [71, 0, 28, 14, 9], code: [0, 67, 60, 32, 5], flow: [40, 72, 59, 27, 6] },
    pop: [[23, 44, 76, 32, 10], [1, 58, 74, 32, 9]], peek: [[4, 3, 54, 30, 2], [10, 0, 48, 30, 1]],
  },
  wide: {
    scene: { main: [22, 0, 56, 97, 3], ses: [71, 5, 29, 80, 6], code: [0, 9, 32, 82, 4] },
    panel: { panel: [21, 2, 60, 96, 6], main: [1, 9, 34, 80, 2], ses: [77, 6, 23, 66, 7] },
    gal: { main: [0, 0, 82, 98, 3], ses: [78, 6, 22, 62, 7] }, pop: [[0, 26, 41, 72, 9], [56, 36, 43, 62, 8]], peek: [[2, 2, 30, 50, 2], [6, -2, 30, 50, 1]],
  },
};
export const deckKind = (w, h) => (h < 150 ? "mini" : w >= 600 && w > h * 1.45 ? "wide" : h > w * 1.15 ? "full" : "half");

/**
 * Pencerelerin yeri (saf işlev): front: öndeki pencere ya da panel kimliği · panels: [{ id, auto }] eskiden yeniye
 * gallery: bütün projeler gösteriliyor (küre küçülür, beliren paneller arkaya geçer)
 * → { kind, rects: { kimlik: [x, y, w, h, sıra] } }; yeri olmayan pencere görünmez.
 */
export function deckLayout(w, h, { front = "main", panels = [], gallery = false } = {}) {
  const kind = deckKind(w, h), L = LAY[kind], open = panels.some((p) => p.id === front), rects = {}; let pop = 0, peek = 0;
  for (const [k, r] of Object.entries(open ? L.panel : (gallery && L.gal) || L.scene)) if (k !== "panel") rects[k] = [...r];
  if (!open && front !== "main" && rects[front]) [rects.main, rects[front]] = [rects[front], rects.main];
  for (const p of [...panels].reverse()) {
    const r = p.id === front ? L.panel.panel : p.auto && !open && !gallery && pop < L.pop.length ? L.pop[pop++] : L.peek[peek++]; if (r) rects[p.id] = [...r];
  }
  return { kind, rects };
}

// ------------------------------------------------------------------ sahne
const WINS = [["main", "", ""], ["code", "K-02", "KOD"], ["parts", "P-13", "PARÇALAR"], ["views", "P-14", "GÖRÜNÜŞLER"], ["flow", "R-01", "İŞLEMLER"], ["ses", "C-00", "SES"]];
/** Yatayda kendi kayan içerik (geniş tablo, kod): kaydırma onundur. */
const scroller = (el, stop) => { for (; el && el !== stop; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 6 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };

export class Deck {
  /** host: #core-wrap · mic(): dinlemeyi aç/kapat · onSize(boy) */
  constructor({ host, ws, bench, mic = () => {}, onClose = () => {} }) {
    Object.assign(this, { host, ws, bench, mic, onClose }); this.pages = new Map(); this.sec = {}; this.front = "main"; this.mode = "main"; this.touched = -1e9; this.hints = [];
    this.size = SIZES.includes(localStorage.getItem(SIZE_KEY)) ? localStorage.getItem(SIZE_KEY) : "half";
  }
  on() { return !this.ws?.on && document.body.classList.contains("film") && !!this.host; }
  /** Boşta panel açılabilir mi: sohbet sekmesi, proje sahnesi önde ve bir süredir dokunulmamış. */
  idleOk() { return this.on() && document.body.dataset.tab === "chat" && this.front === "main" && this.mode === "main" && this.size !== "mini" && performance.now() - this.touched > 20000; }

  /** Jarvis OS açıldı/kapandı ya da tema değişti. */
  sync() {
    const on = this.on(); if (!this.host) return; if (on && !this.el) this.build();
    this.host.classList.toggle("deck-on", on); if (on) document.body.dataset.glass ||= localStorage.getItem("jarvis.os.glass") || "2"; this.setSize(this.size, { save: false });
    if (on && !this.loop) { this.loop = animate((now) => this.tick(now), { fps: 30, el: this.el }); if (!this.bench.prj) this.bench.refresh("", { quiet: true }); this.place(); } else if (!on) { this.loop?.stop(); this.loop = null; }
  }

  build() {
    const el = (this.el = document.createElement("div")); el.id = "deck";
    el.innerHTML = `<canvas id="dk-bg"></canvas><canvas id="dk-amb"></canvas><div id="dk-wins">${WINS.map(([id, c, t]) => `<section class="dk" data-id="${id}">${t ? `<header><span>${c}</span><b>${t}</b></header>` : ""}${id === "ses" ? "" : id === "code" ? '<div class="dk-b"></div>' : "<canvas></canvas>"}</section>`).join("")}</div>
      <nav id="dk-bar"><div class="dk-dots"></div><span class="dk-cap"></span><button data-a="prev" title="Önceki proje">‹</button><button data-a="next" title="Sonraki proje">›</button><button data-a="gal" title="Bütün projeler">⌬</button><button data-a="x" title="Paneli kapat">✕</button><button data-a="size" title="Sahneyi büyüt / küçült">⤢</button></nav>`;
    this.host.prepend(el); this.wins = el.querySelector("#dk-wins"); this.bar = el.querySelector("#dk-bar"); for (const s of el.querySelectorAll(".dk")) this.sec[s.dataset.id] = s;
    this.sec.ses.appendChild(this.host.querySelector("#sphere"));
    // çizimler: proje, parçalar, görünüşler, işlemler; kod gerçek dosyalardan (iş sırasında Jarvis'in yazdığı kod)
    const b = this.bench, cv = (id) => this.sec[id].querySelector("canvas"), src = codeSource(() => b), scene = (id, paint) => { const c = cv(id), fit = canvasFitter(c, 2); b.bind(c, { rotate: id === "main" }); return (t) => { const { g, W, H, dpr } = fit(); if (W < 40 || H < 40) return; b.tick(t); paint(g, W, H, dpr); }; };
    this.kod = codeWindow(this.sec.code.querySelector(".dk-b"), src); this.amb = ambient(el.querySelector("#dk-amb"), this.ws || {}, { columns: 4, source: src });
    this.draw = {
      main: scene("main", (g, W, H, dpr) => (this.mode === "gallery" ? b.gallery(g, W, H, dpr, { r: this.rects.main[2] < 90 ? this.cover * W : 0 }) : b.main(g, W, H, dpr, { compact: true, r: this.cover * W }))),
      parts: scene("parts", (...a) => b.parts(...a)), views: scene("views", (...a) => b.views(...a)), flow: flowBoard(cv("flow"), this.ws),
    };
    const bg = el.querySelector("#dk-bg"); new ResizeObserver(() => { const d = Math.min(1.5, devicePixelRatio || 1), W = el.clientWidth, H = el.clientHeight, g = bg.getContext("2d"); if (!W || !H) return; bg.width = W * d; bg.height = H * d; g.scale(d, d); ground(g, W, H, 6, { top: 0, bar: BAR }); this.place(); }).observe(el);
    this.bind();
  }

  bind() {
    let s = null; const main = this.sec.main.querySelector("canvas"), end = () => { s = null; };
    // proje arkadayken dokunuş onu öne alır, döndürmez
    this.sec.main.addEventListener("pointerdown", (e) => { if (this.front !== "main") { e.stopPropagation(); this.scene(); } }, true);
    this.wins.addEventListener("pointerdown", (e) => { this.touched = performance.now(); s = { x: e.clientX, y: e.clientY, id: e.target.closest(".dk")?.dataset.id, head: !!e.target.closest("header"), hold: (e.target === main && this.mode === "main") || scroller(e.target, this.wins) }; });
    this.wins.addEventListener("pointercancel", end);
    this.wins.addEventListener("pointerup", (e) => {
      const q = s; s = null; if (!q) return; const dx = e.clientX - q.x, dy = e.clientY - q.y; this.touched = performance.now();
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (!q.hold) this.step(dx < 0 ? 1 : -1); return; }
      if (Math.hypot(dx, dy) > 8 || !q.id || q.id === this.front) return;
      if (q.id === "ses") { play("click"); this.mic(); } else if (this.pages.has(q.id) || q.head || q.id !== "parts") this.go(q.id);
    });
    // alt çubuk: düğmeler ve aşağı/yukarı çekerek boy değiştirme
    let d = null; this.bar.addEventListener("pointerdown", (e) => { d = { y: e.clientY }; this.touched = performance.now(); this.bar.setPointerCapture?.(e.pointerId); });
    this.bar.addEventListener("pointercancel", () => { d = null; });
    this.bar.addEventListener("pointerup", (e) => {
      const dy = d ? e.clientY - d.y : 0; d = null; if (Math.abs(dy) > 26) { this.setSize(SIZES[Math.max(0, Math.min(2, SIZES.indexOf(this.size) + (dy > 0 ? 1 : -1)))], { user: true }); return; }
      const t = document.elementFromPoint(e.clientX, e.clientY)?.closest("#dk-bar button"); if (!t) return; play("click");
      switch (t.dataset.a) {
        case "prev": case "next": this.mode = "main"; this.go("main"); this.bench.next(t.dataset.a === "next" ? 1 : -1); break;
        case "gal": if (this.mode === "gallery") this.scene(); else this.gallery(); break;
        case "x": this.onClose(this.front); break;
        case "size": this.setSize(this.size === "full" ? "half" : "full", { user: true }); break;
        default: if (t.dataset.p) this.go(t.dataset.p);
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
  live(on) { if (on === !!this.isLive) return; this.isLive = on; if (!this.on() || innerWidth > 760) return; if (on) { this.before = this.size; if (localStorage.getItem(LIVE_KEY) !== "0") this.setSize("full", { save: false }); } else if (this.before) { if (this.size === "full") this.setSize(this.before, { save: false }); this.before = ""; } }

  place() {
    if (!this.wins) return; const W = this.wins.clientWidth, H = this.wins.clientHeight; if (!W || !H) return;
    const { kind, rects } = deckLayout(W, H, { front: this.front, gallery: this.mode === "gallery", panels: [...this.pages].map(([id, w]) => ({ id, auto: w.auto })) }); this.el.dataset.l = kind; this.rects = rects;
    for (const [id, s] of [...Object.entries(this.sec), ...[...this.pages].map(([k, w]) => [k, w.el])]) { const r = rects[id]; s.classList.toggle("off", !r); s.classList.toggle("front", id === this.front); if (r) ["--x", "--y", "--w", "--h"].forEach((k, i) => s.style.setProperty(k, r[i] + "%")); if (r) s.style.zIndex = r[4]; }
    const m = rects.main, q = rects.ses; this.cover = m && q && this.front === "main" ? Math.max(0, m[0] + m[2] - q[0]) / m[2] * (kind === "full" ? 0.6 : 1) : 0;
    if (q) { this.host.style.setProperty("--sx", (q[0] / 100) * W + "px"); this.host.style.setProperty("--sy", (q[1] / 100) * H + "px"); this.host.style.setProperty("--sw", (q[2] / 100) * W + "px"); this.host.style.setProperty("--sh", (q[3] / 100) * H + "px"); }
    this.caption();
  }
  caption() {
    if (!this.bar) return; const p = this.pages.get(this.front), b = this.bench, n = b.list.length, ids = ["main", ...this.pages.keys()], at = Math.max(0, ids.indexOf(this.front)), show = (a, v) => { this.bar.querySelector(`[data-a="${a}"]`).hidden = !v; };
    const dots = ids.map((id, i) => `<button data-p="${esc(id)}" class="${i === at ? "on" : ""}" title="${esc(i ? this.pages.get(id)?.title || "" : "Proje")}"><i></i></button>`).join(""), box = this.bar.firstElementChild; if (box.innerHTML !== dots) box.innerHTML = dots;
    const h = !p && this.hints.length && Math.floor(performance.now() / 7000) % 2 ? this.hints[Math.floor(performance.now() / 14000) % this.hints.length] : "";
    this.bar.querySelector(".dk-cap").textContent = p ? p.title : this.mode === "gallery" ? `${n} PROJE` : h ? `“${h}” deyin` : b.prj?.sample ? "ÖRNEK PROJE" : b.i < 0 ? "YENİ PROJE" : n ? `PROJE ${b.i + 1} / ${n}` : "SAHNE";
    show("prev", !p && n > 1); show("next", !p && n > 1); show("gal", !p && n > 0); show("x", !!p); this.bar.querySelector('[data-a="gal"]').classList.toggle("on", this.mode === "gallery"); this.bar.querySelector('[data-a="size"]').textContent = this.size === "full" ? "⤡" : "⤢";
  }

  // ------------------------------------------------------------- pencereler
  go(id) { if (id !== "main" && !this.pages.has(id) && !this.sec[id]) id = "main"; if (id === this.front) return this.place(); this.front = id; if (this.size === "mini" && this.pages.has(id)) this.setSize("half", { save: false }); play("open"); this.place(); }
  step(d) { const ids = ["main", ...this.pages.keys()], i = Math.max(0, ids.indexOf(this.front)); this.go(ids[(i + d + ids.length) % ids.length]); }
  scene() { if (this.mode !== "main") { this.mode = "main"; this.bench.hits.delete(this.sec.main?.querySelector("canvas")); } this.go("main"); }
  gallery() { this.mode = "gallery"; if (this.size === "mini") this.setSize("half", { save: false }); this.go("main"); }

  /** Paneli sahneye getirir: auto → çizimin üstünde belirir, değilse öne geçer. */
  show(e, { auto = false, by = "" } = {}) {
    if (!this.el) this.sync(); if (!this.wins) return; const p = e.p; let w = this.pages.get(p.id);
    if (!w) {
      const el = document.createElement("section"); el.className = "dk dk-pn in"; el.dataset.id = p.id; el.innerHTML = `<header><span></span><b></b><i></i></header><div class="dk-b pn-body"></div>`; w = { el }; this.wins.appendChild(el); setTimeout(() => el.classList.remove("in"), 700);
      if (auto) play("build");
    }
    w.title = up(p.title); w.auto = auto && by !== "user"; w.el.classList.toggle("bad", !!p.bad); const [c, t, k] = w.el.firstElementChild.children; c.textContent = p.code || ""; t.textContent = w.title; k.textContent = KINDS[p.kind] || "";
    w.ctrl?.destroy(); const body = w.el.querySelector(".dk-b"); body.dataset.kind = p.kind; w.ctrl = renderPanel(body, p);
    w.t = performance.now(); this.pages.delete(p.id); this.pages.set(p.id, w); if (!w.auto) { this.mode = "main"; this.go(p.id); } this.place();
  }
  remove(id) {
    const w = this.pages.get(id); if (!w) return; this.pages.delete(id); w.ctrl?.destroy(); w.el.classList.add("out"); setTimeout(() => w.el.remove(), 260);
    if (this.front === id) this.front = [...this.pages].filter(([, q]) => !q.auto).at(-1)?.[0] || "main"; this.place();
  }
  clear() { for (const id of [...this.pages.keys()]) this.remove(id); }
  code(text, lang, title) { if (this.on()) this.kod?.push(text, lang, title); }

  /** Tezgâhta değişiklik (yeni proje, iş başladı…) ya da ses kuralları yüklendi. */
  changed(why) {
    if (!this.el) return; if (why === "project" || why === "pick" || why === "work") { if (this.mode === "gallery") this.scene(); this.kod?.fresh(); }
    if (why === "work" && performance.now() - this.touched > 4000) this.scene(); this.caption();
  }

  /** Beliren panel bir süre sonra çizimin arkasına geçer (başlığı görünür kalır): sahne yine projeye kalır. */
  rest(now) { const ms = this.el.dataset.l === "full" ? 16000 : 9000; for (const w of this.pages.values()) if (w.auto && now - w.t > ms && now - this.touched > 5000) { w.auto = false; this.place(); } }

  tick(now) {
    const t = now / 1000, n = (this.n = (this.n || 0) + 1), k = perfLevel() === "low" ? 2 : 1, on = (id) => this.rects?.[id]; if (!this.rects) return this.place();
    if (on("main") && n % (this.front === "main" ? k : 4) === 0) this.draw.main(t);
    if (on("parts") && n % (3 * k) === 0) this.draw.parts(t); if (on("views") && n % (4 * k) === 1) this.draw.views(t); if (on("flow") && n % (3 * k) === 1) this.draw.flow(t);
    if (on("code")) this.kod.tick(t); this.amb(t); if (n % 30 === 0) { this.rest(now); this.caption(); }
  }
}
