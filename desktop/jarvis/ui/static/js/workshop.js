// ATÖLYE: tam ekran, işletim sistemi gibi çok pencereli mavi şema (blueprint) arayüzü.
// Mevcut HUD panelleri sürüklenip boyutlandırılabilen pencerelere taşınır; yanına parçacık küresi,
// sinir ağı, terminal, sistem grafikleri ve dönen tel kafes şema pencereleri eklenir. Özgün tasarım.

const LAYOUT_KEY = "jarvis.ws.layout.v1";
const ON_KEY = "jarvis.ws.on";
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STATE_LABEL = { idle: "HAZIR", listening: "DİNLİYOR", thinking: "DÜŞÜNÜYOR", speaking: "KONUŞUYOR", acting: "UYGULUYOR", error: "HATA" };

// Varsayılan yerleşim (ekranın yüzdesi): x, y, w, h
const DEFAULTS = {
  sys:      { title: "SİSTEM", code: "S-01", rect: [0.6, 6.5, 19, 40] },
  graphs:   { title: "TELEMETRİ", code: "S-02", rect: [0.6, 47.5, 19, 22] },
  schema:   { title: "ŞEMA · MODÜL-07", code: "S-03", rect: [0.6, 70.5, 19, 26] },
  nodes:    { title: "SİNİR AĞI", code: "N-01", rect: [20.4, 6.5, 13.4, 45] },
  term:     { title: "TERMİNAL", code: "T-01", rect: [20.4, 52.5, 13.4, 44.5] },
  globe:    { title: "ÇEKİRDEK", code: "C-00", rect: [34.6, 6.5, 30.8, 45] },
  comms:    { title: "İLETİŞİM", code: "C-01", rect: [34.6, 52.5, 30.8, 44.5] },
  screen:   { title: "EKRAN", code: "V-01", rect: [66.2, 6.5, 33.2, 45] },
  activity: { title: "AKTİVİTE", code: "A-01", rect: [66.2, 52.5, 16.4, 44.5] },
  game:     { title: "OYUN MODU", code: "G-01", rect: [83, 52.5, 16.4, 25] },
  quick:    { title: "HIZLI KOMUT", code: "Q-01", rect: [83, 78.5, 16.4, 18.5] },
};

function load() { try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}"); } catch { return {}; } }

export class Workshop {
  constructor({ onExit } = {}) {
    this.on = false;
    this.wins = new Map();
    this.z = 10;
    this.moved = [];          // [el, parent, next] — çıkışta geri koymak için
    this.anims = [];
    this.state = "idle";
    this.lines = [];
    this.tele = { cpu: [], ram: [] };
    this.nodes = null;
    this.onExit = onExit;
    this.layout = load();
    this.extMount = null;
  }

  static wanted() { return localStorage.getItem(ON_KEY) === "1" || /atolye|workshop/i.test(location.hash); }
  static fits() { return Math.min(innerWidth, innerHeight) >= 600 && innerWidth >= 900; }

  toggle() { this.on ? this.exit() : this.enter(); }

  enter() {
    if (this.on) return;
    this.on = true;
    localStorage.setItem(ON_KEY, "1");
    document.body.classList.add("workshop");
    const desk = (this.desk = document.createElement("div"));
    desk.id = "ws-desk";
    desk.innerHTML = `<canvas id="ws-grid"></canvas><div id="ws-scan"></div><div id="ws-wins"></div>
      <nav id="ws-dock" aria-label="Atölye pencereleri"></nav>`;
    document.getElementById("app").appendChild(desk);
    this.drawGrid();
    this.onResize = () => { this.drawGrid(); for (const w of this.wins.values()) this.place(w); };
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
    this.make("term", (body) => {
      body.innerHTML = `<div class="ws-term"><div class="ws-hex"></div><pre class="ws-log"></pre></div>`;
      this.termEl = body.querySelector(".ws-log");
      this.hexEl = body.querySelector(".ws-hex");
      this.renderTerm();
    });
    this.dock();
    const dockEl = desk.querySelector("#ws-dock");   // açılışta bir an göster: nerede olduğu bilinsin
    dockEl.classList.add("peek"); setTimeout(() => dockEl.classList.remove("peek"), 2500);
    const coreWrap = document.getElementById("core-wrap");
    if (coreWrap) {
      this.obs = new MutationObserver(() => this.setState(coreWrap.dataset.state || "idle"));
      this.obs.observe(coreWrap, { attributes: true, attributeFilter: ["data-state"] });
      this.setState(coreWrap.dataset.state || "idle");
    }
    let last = performance.now();
    const loop = (now) => {
      if (!this.on) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      for (const a of this.anims) a(now / 1000, dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.hexTimer = setInterval(() => this.hexTick(), 120);
    this.log("sys", "ATÖLYE ARAYÜZÜ ETKİN · " + this.wins.size + " PENCERE");
    this.extMount?.(true);
  }

  exit() {
    if (!this.on) return;
    this.on = false;
    localStorage.setItem(ON_KEY, "0");
    cancelAnimationFrame(this.raf); clearInterval(this.hexTimer);
    this.obs?.disconnect();
    removeEventListener("resize", this.onResize);
    for (const [el, parent, next] of this.moved.reverse()) parent.insertBefore(el, next && next.parentNode === parent ? next : null);
    this.moved = []; this.anims = []; this.wins.clear();
    this.desk?.remove();
    document.body.classList.remove("workshop");
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.extMount?.(false);
    this.onExit?.();
  }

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
    const saved = this.layout[id] || {};
    const el = document.createElement("section");
    el.className = "ws-win";
    el.dataset.id = id;
    el.innerHTML = `<header class="ws-head"><span class="ws-code">${esc(def.code)}</span><span class="ws-title">${esc(def.title)}</span><span class="ws-tick"></span>
      <button class="ws-b" data-a="min" aria-label="Küçült">▁</button><button class="ws-b" data-a="max" aria-label="Büyüt">▢</button></header>
      <div class="ws-body"></div><i class="ws-grip" aria-hidden="true"></i><i class="ws-c tl"></i><i class="ws-c tr"></i><i class="ws-c bl"></i><i class="ws-c br"></i>`;
    const w = { id, el, def, rect: saved.rect || def.rect.slice(), hidden: !!saved.hidden, max: false };
    this.wins.set(id, w);
    this.desk.querySelector("#ws-wins").appendChild(el);
    fill(el.querySelector(".ws-body"));
    this.place(w);
    el.classList.toggle("hidden", w.hidden);
    el.addEventListener("pointerdown", () => this.focus(w), true);
    el.querySelector('[data-a="min"]').onclick = () => this.show(id, false);
    el.querySelector('[data-a="max"]').onclick = () => { w.max = !w.max; this.place(w); this.focus(w); };
    this.drag(w, el.querySelector(".ws-head"), "move");
    this.drag(w, el.querySelector(".ws-grip"), "size");
    return w;
  }

  place(w) {
    const [x, y, ww, hh] = w.max ? [0.6, 6.5, 98.8, 87] : w.rect;
    Object.assign(w.el.style, { left: x + "vw", top: y + "vh", width: ww + "vw", height: hh + "vh" });
  }

  focus(w) { w.el.style.zIndex = ++this.z; for (const o of this.wins.values()) o.el.classList.toggle("focus", o === w); }

  show(id, on = true) {
    const w = this.wins.get(id);
    if (!w) return;
    w.hidden = !on;
    w.el.classList.toggle("hidden", !on);
    if (on) this.focus(w);
    this.save();
    this.dock();
  }

  drag(w, handle, mode) {
    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button") || e.button > 0) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const sx = e.clientX, sy = e.clientY, r0 = w.rect.slice(), vw = innerWidth / 100, vh = innerHeight / 100;
      w.max = false;
      const snap = (v, unit) => Math.round((v * unit) / 8) * 8 / unit;   // 8 piksellik ızgaraya otur
      const move = (ev) => {
        const dx = (ev.clientX - sx) / vw, dy = (ev.clientY - sy) / vh;
        if (mode === "move") w.rect = [snap(clamp(r0[0] + dx, -r0[2] + 6, 99), vw), snap(clamp(r0[1] + dy, 5, 96), vh), r0[2], r0[3]];
        else w.rect = [r0[0], r0[1], snap(clamp(r0[2] + dx, 12, 100), vw), snap(clamp(r0[3] + dy, 12, 95), vh)];
        this.place(w);
      };
      const up = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); this.save(); };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }

  save() {
    const out = {};
    for (const w of this.wins.values()) out[w.id] = { rect: w.rect, hidden: w.hidden };
    this.layout = out;
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(out)); } catch { /* kota */ }
  }

  reset() {
    localStorage.removeItem(LAYOUT_KEY); this.layout = {};
    for (const w of this.wins.values()) { w.rect = w.def.rect.slice(); w.hidden = false; w.max = false; w.el.classList.remove("hidden"); this.place(w); }
    this.dock();
  }

  dock() {
    const d = this.desk?.querySelector("#ws-dock");
    if (!d) return;
    d.innerHTML = [...this.wins.values()].map((w) => `<button class="ws-dk ${w.hidden ? "" : "on"}" data-w="${w.id}" title="${esc(w.def.title)}">${esc(w.def.code)}<small>${esc(w.def.title.split(" ")[0])}</small></button>`).join("")
      + `<span class="ws-sep"></span><button class="ws-dk" data-x="reset" title="Yerleşimi sıfırla">⟲<small>DÜZEN</small></button><button class="ws-dk" data-x="full" title="Tam ekran">⛶<small>TAM</small></button><button class="ws-dk" data-x="exit" title="Atölyeden çık (Ctrl+Alt+A)">✕<small>ÇIK</small></button>`;
    d.querySelectorAll("[data-w]").forEach((b) => (b.onclick = () => { const w = this.wins.get(b.dataset.w); this.show(w.id, w.hidden); }));
    d.querySelector('[data-x="reset"]').onclick = () => this.reset();
    d.querySelector('[data-x="full"]').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {});
    d.querySelector('[data-x="exit"]').onclick = () => this.exit();
  }

  /** Uzantı penceresi (Atölye modunda uzantılar da pencere olur). */
  extWindow(ext) {
    const id = "ext-" + ext.slug;
    const old = this.wins.get(id);
    if (old) { old.el.remove(); this.wins.delete(id); }
    const n = [...this.wins.keys()].filter((k) => k.startsWith("ext-")).length;
    const w = this.make(id, () => {}, { title: "🧩 " + (ext.title || ext.slug).toUpperCase(), code: "X-" + String(n + 1).padStart(2, "0"), rect: [66.6 + n * 1.5, 53.5 + n * 3, clamp((+ext.width || 320) / innerWidth * 100, 14, 60), clamp(((+ext.height || 240) + 30) / innerHeight * 100, 14, 80)] });
    this.dock();
    return w.el.querySelector(".ws-body");
  }

  removeExt(slug) { const w = this.wins.get("ext-" + slug); if (w) { w.el.remove(); this.wins.delete(w.id); this.dock(); } }

  // ---------------------------------------------------------- arka plan
  drawGrid() {
    const c = this.desk?.querySelector("#ws-grid");
    if (!c) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext("2d"); g.scale(dpr, dpr);
    const bg = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.max(W, H) * 0.75);
    bg.addColorStop(0, "#06223a"); bg.addColorStop(0.6, "#031426"); bg.addColorStop(1, "#010812");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    for (const [step, a] of [[24, 0.045], [120, 0.1]]) {
      g.strokeStyle = `rgba(90,216,255,${a})`; g.lineWidth = 1; g.beginPath();
      for (let x = 0.5; x < W; x += step) { g.moveTo(x, 0); g.lineTo(x, H); }
      for (let y = 0.5; y < H; y += step) { g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
    }
    g.strokeStyle = "rgba(90,216,255,.22)";
    for (let x = 120; x < W; x += 240) for (let y = 120; y < H; y += 240) { g.beginPath(); g.moveTo(x - 5, y); g.lineTo(x + 5, y); g.moveTo(x, y - 5); g.lineTo(x, y + 5); g.stroke(); }
    g.strokeStyle = "rgba(90,216,255,.06)"; g.lineWidth = 1;
    for (const r of [0.22, 0.34, 0.47]) { g.beginPath(); g.arc(W / 2, H * 0.45, Math.min(W, H) * r * 1.4, 0, TAU); g.stroke(); }
    g.fillStyle = "rgba(90,216,255,.28)"; g.font = "10px ui-monospace, Consolas, monospace";
    for (let x = 120, i = 0; x < W; x += 240, i++) g.fillText(String.fromCharCode(65 + i), x + 4, 66);
    for (let y = 120, i = 1; y < H; y += 240, i++) g.fillText(String(i).padStart(2, "0"), 4, y - 4);
  }

  // ----------------------------------------------------------- olaylar
  setState(s) {
    this.state = s;
    const w = this.wins.get("globe");
    if (w) w.el.querySelector(".ws-tick").textContent = STATE_LABEL[s] || s.toUpperCase();
    this.desk?.setAttribute("data-state", s);
  }

  telemetry(rows) {
    const pct = (name) => rows.find((r) => String(r[0]).toUpperCase().startsWith(name))?.[2];
    const push = (arr, v) => { if (Number.isFinite(v)) { arr.push(v); if (arr.length > 120) arr.shift(); } };
    push(this.tele.cpu, pct("CPU")); push(this.tele.ram, pct("RAM"));
  }

  log(kind, text) {
    const t = new Date().toLocaleTimeString("tr-TR", { hour12: false });
    this.lines.push([t, kind, String(text).replace(/\s+/g, " ").slice(0, 220)]);
    if (this.lines.length > 400) this.lines.splice(0, this.lines.length - 400);
    if (this.on) this.renderTerm();
  }

  renderTerm() {
    if (!this.termEl) return;
    const K = { you: "SEN", ai: "JRV", tool: "ARÇ", ok: " OK", err: "ERR", sys: "SYS", llm: "LLM", up: "UPG" };
    this.termEl.innerHTML = this.lines.slice(-120).map(([t, k, x]) => `<span class="t">${t}</span> <span class="k k-${k}">${K[k] || k}</span> ${esc(x)}`).join("\n") + `\n<span class="cur">▮</span>`;
    this.termEl.parentNode.scrollTop = 1e9;
  }

  hexTick() {
    if (!this.hexEl) return;
    const row = Array.from({ length: 2 }, () => Math.floor(Math.random() * 65536).toString(16).toUpperCase().padStart(4, "0")).join(" ");
    const rows = (this.hexRows = [...(this.hexRows || []), row].slice(-60));
    this.hexEl.textContent = rows.join("\n");
  }

  handle(ev) {
    switch (ev.type) {
      case "user_message": this.log("you", ev.text); break;
      case "assistant_message": if (ev.final !== false && ev.text) this.log("ai", ev.text); break;
      case "tool_start": this.log("tool", `${ev.name}(${ev.args ? JSON.stringify(ev.args).slice(1, -1).slice(0, 140) : ""})`); this.nodes?.fire(ev.name); break;
      case "tool_end": this.log(ev.ok === false ? "err" : "ok", `${ev.name} → ${String(ev.result ?? ev.text ?? "").slice(0, 160)}`); this.nodes?.done(ev.name, ev.ok !== false); break;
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
  return (time) => {
    const { g, W, H, dpr } = fit(c);
    g.clearRect(0, 0, W, H);
    const rows = [["CPU", ws.tele.cpu, "90,216,255"], ["RAM", ws.tele.ram, "255,195,90"]];
    const pad = 8 * dpr, rh = (H - pad * 3) / 2;
    g.font = `${9 * dpr}px ui-monospace, Consolas, monospace`;
    rows.forEach(([name, data, col], i) => {
      const y0 = pad + i * (rh + pad);
      g.strokeStyle = "rgba(90,216,255,.12)"; g.lineWidth = 1;
      for (let k = 0; k <= 4; k++) { const y = y0 + (rh * k) / 4; g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke(); }
      const pts = data.length ? data : [0];
      g.beginPath();
      pts.forEach((v, k) => { const x = pad + ((W - pad * 2) * k) / Math.max(1, 119), y = y0 + rh - (rh * clamp(v, 0, 100)) / 100; k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.strokeStyle = `rgba(${col},.9)`; g.lineWidth = 1.5 * dpr; g.stroke();
      const lastX = pad + ((W - pad * 2) * (pts.length - 1)) / 119;
      g.lineTo(lastX, y0 + rh); g.lineTo(pad, y0 + rh); g.closePath();
      const fill = g.createLinearGradient(0, y0, 0, y0 + rh); fill.addColorStop(0, `rgba(${col},.25)`); fill.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = fill; g.fill();
      g.fillStyle = `rgba(${col},.95)`; g.fillText(`${name} ${data.length ? Math.round(data.at(-1)) + "%" : "--"}`, pad + 2, y0 + 11 * dpr);
    });
    // nabız çizgisi (durum)
    const busy = ws.state !== "idle";
    g.strokeStyle = busy ? "rgba(87,255,176,.6)" : "rgba(90,216,255,.25)"; g.lineWidth = dpr;
    g.beginPath();
    for (let x = 0; x < W; x += 2 * dpr) { const u = x / W * 12 - time * 2, y = H - 4 * dpr - (busy ? Math.max(0, Math.sin(u * 3)) ** 8 * 10 * dpr : 0); x ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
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
