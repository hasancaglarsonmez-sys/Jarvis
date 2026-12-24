// Fizik simülatörü penceresi: canlı sahne (2D tuval, film atölyesi çizgileri), kaydırıcılar, kapalı
// formül ↔ simülasyonda ölçülen karşılaştırması ve canlı grafik.
import { PRESETS, Sim, normalizeParams, fmtNum, guessKind } from "./physics.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const CY = "#5ad8ff", ICE = "#e6fbff", GOLD = "#ffc35a", DIM = "rgba(90,216,255,.35)";
const TIME_SCALE = { orbit: 0.25 };   // yörünge: 1 sn = 0,25 yıl

function arrow(g, x1, y1, x2, y2, color, w = 1.6) {
  const a = Math.atan2(y2 - y1, x2 - x1), L = Math.hypot(x2 - x1, y2 - y1);
  if (L < 2) return;
  g.strokeStyle = g.fillStyle = color; g.lineWidth = w;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  const h = Math.min(9, L * 0.35);
  g.beginPath(); g.moveTo(x2, y2); g.lineTo(x2 - h * Math.cos(a - 0.4), y2 - h * Math.sin(a - 0.4)); g.lineTo(x2 - h * Math.cos(a + 0.4), y2 - h * Math.sin(a + 0.4)); g.fill();
}
const label = (g, text, x, y, color = ICE, align = "left") => { g.fillStyle = color; g.textAlign = align; g.fillText(text, x, y); };

/** Sahne çizici: dünya koordinatlarını (m) eşit ölçekle tuvale sığdırır. */
function drawScene(g, W, H, sim, an, opt, dpr) {
  const k = sim.kind, p = sim.p;
  g.clearRect(0, 0, W, H);
  g.font = `${11 * dpr}px ui-monospace, Consolas, monospace`;
  // ızgara
  g.strokeStyle = "rgba(90,180,210,.07)"; g.lineWidth = 1; g.beginPath();
  const st = 24 * dpr;
  for (let x = 0; x < W; x += st) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
  for (let y = 0; y < H; y += st) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
  g.stroke();
  // dünya sınırları
  let b;
  const ar = an.rows || [];
  if (k === "projectile") { const R = Math.max(ar[1]?.[1] || 10, 4), Hm = Math.max(ar[2]?.[1] || 4, 2); b = [-R * 0.05, R * 1.12, -Hm * 0.08, Hm * 1.3]; }
  else if (k === "pendulum") b = [-p.L * 1.25, p.L * 1.25, -p.L * 1.25, p.L * 0.35];
  else if (k === "spring") b = [-1.7, 1.5, -0.9, 0.9];
  else if (k === "orbit") { const apo = Number.isFinite(ar[4]?.[1]) ? ar[4][1] : p.r0 * 2.5, R = Math.max(apo, p.r0) * 1.2; b = [-R, R, -R, R]; }
  else if (k === "collision") b = [-8, 8, -2, 2];
  else { const bx = p.L * Math.cos((p.angle * Math.PI) / 180), by = p.L * Math.sin((p.angle * Math.PI) / 180); b = [-p.L * 0.08, bx * 1.12 + 0.5, -p.L * 0.08, Math.max(by * 1.25, p.L * 0.3)]; }
  const pad = 36 * dpr, sc = Math.min((W - 2 * pad) / (b[1] - b[0]), (H - 2 * pad) / (b[3] - b[2]));
  const ox = (W - (b[1] - b[0]) * sc) / 2 - b[0] * sc, oy = (H + (b[3] - b[2]) * sc) / 2 + b[2] * sc;
  const X = (x) => ox + x * sc, Y = (y) => oy - y * sc;
  g.lineWidth = 1.4 * dpr;

  if (k === "projectile") {
    g.strokeStyle = DIM; g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(W, Y(0)); g.stroke();
    // ölçek
    const step = 10 ** Math.floor(Math.log10((b[1] - b[0]) / 4));
    g.fillStyle = DIM;
    for (let x = 0; x <= b[1]; x += step) { g.fillRect(X(x), Y(0), 1, 5 * dpr); if (Math.round(x / step) % 2 === 0) label(g, fmtNum(x) + " m", X(x) + 3, Y(0) + 14 * dpr, DIM); }
    // sürtünmesiz tahmin (kesikli)
    const th = (p.angle * Math.PI) / 180, T = ar[0][1];
    g.setLineDash([5 * dpr, 5 * dpr]); g.strokeStyle = "rgba(255,195,90,.55)"; g.beginPath();
    for (let i = 0; i <= 60; i++) { const t = (T * i) / 60, x = p.v0 * Math.cos(th) * t, y = p.h0 + p.v0 * Math.sin(th) * t - 0.5 * p.g * t * t; i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)); }
    g.stroke(); g.setLineDash([]);
    if (opt.trail) { g.strokeStyle = CY; g.beginPath(); sim.trail.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
    const [x, y, vx, vy] = sim.y;
    if (sim.events.apex) { const a = sim.events.apex; g.fillStyle = GOLD; g.beginPath(); g.arc(X(sim.trail.find((q) => q[1] >= a.y - 1e-6)?.[0] ?? x), Y(a.y), 3 * dpr, 0, 7); g.fill(); label(g, `tepe ${fmtNum(a.y)} m`, X(x) + 8, Y(a.y) - 8, GOLD); }
    if (sim.events.land) label(g, `menzil ${fmtNum(sim.events.land.x)} m · ${fmtNum(sim.events.land.t)} s`, X(sim.events.land.x), Y(0) - 10 * dpr, GOLD, "center");
    g.fillStyle = ICE; g.shadowColor = CY; g.shadowBlur = 12 * dpr; g.beginPath(); g.arc(X(x), Y(y), 6 * dpr, 0, 7); g.fill(); g.shadowBlur = 0;
    if (opt.vectors) { const s2 = sc * 0.18; arrow(g, X(x), Y(y), X(x) + vx * s2, Y(y) - vy * s2, GOLD); arrow(g, X(x), Y(y), X(x) + vx * s2, Y(y), "rgba(255,195,90,.45)", 1); arrow(g, X(x), Y(y), X(x), Y(y) - vy * s2, "rgba(255,195,90,.45)", 1); }
  } else if (k === "pendulum") {
    const th = sim.y[0], bx = p.L * Math.sin(th), by = -p.L * Math.cos(th);
    g.strokeStyle = DIM; g.setLineDash([4 * dpr, 4 * dpr]);
    g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(0), Y(-p.L * 1.1)); g.stroke();
    const a0 = (p.theta0 * Math.PI) / 180; g.beginPath(); g.arc(X(0), Y(0), p.L * sc, Math.PI / 2 - a0, Math.PI / 2 + a0); g.stroke(); g.setLineDash([]);
    g.fillStyle = DIM; g.fillRect(X(0) - 40 * dpr, Y(0) - 3 * dpr, 80 * dpr, 3 * dpr);
    if (opt.trail) { g.strokeStyle = "rgba(90,216,255,.5)"; g.beginPath(); sim.trail.slice(-160).forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
    g.strokeStyle = ICE; g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(bx), Y(by)); g.stroke();
    g.fillStyle = ICE; g.shadowColor = CY; g.shadowBlur = 14 * dpr; g.beginPath(); g.arc(X(bx), Y(by), 10 * dpr, 0, 7); g.fill(); g.shadowBlur = 0;
    label(g, `θ = ${(th * 180 / Math.PI).toFixed(1)}°`, X(0) + 10, Y(0) + 18 * dpr, GOLD);
    if (opt.vectors) { const v = p.L * sim.y[1], s2 = sc * 0.12; arrow(g, X(bx), Y(by), X(bx) + v * Math.cos(th) * s2, Y(by) - v * Math.sin(th) * s2, GOLD); arrow(g, X(bx), Y(by), X(bx), Y(by) + p.g * sc * 0.04, "rgba(255,120,120,.8)", 1.2); }
  } else if (k === "spring") {
    const x = sim.y[0], wall = -1.5, bw = 0.36;
    g.fillStyle = DIM; g.fillRect(X(wall) - 6 * dpr, Y(0.6), 6 * dpr, 1.2 * sc);
    g.strokeStyle = DIM; g.beginPath(); g.moveTo(X(wall), Y(-0.25)); g.lineTo(X(1.5), Y(-0.25)); g.stroke();
    g.setLineDash([4 * dpr, 4 * dpr]); g.beginPath(); g.moveTo(X(0), Y(0.55)); g.lineTo(X(0), Y(-0.25)); g.stroke(); g.setLineDash([]);
    label(g, "denge", X(0) + 4, Y(0.55) + 12 * dpr, DIM);
    // zikzak yay
    const x1 = X(wall), x2 = X(x - bw / 2), n = 14, amp = 0.08 * sc;
    g.strokeStyle = CY; g.beginPath(); g.moveTo(x1, Y(0));
    for (let i = 1; i < n; i++) g.lineTo(x1 + ((x2 - x1) * i) / n, Y(0) + (i % 2 ? -amp : amp));
    g.lineTo(x2, Y(0)); g.stroke();
    g.fillStyle = "rgba(90,216,255,.18)"; g.strokeStyle = ICE; g.fillRect(X(x - bw / 2), Y(0.2), bw * sc, 0.4 * sc); g.strokeRect(X(x - bw / 2), Y(0.2), bw * sc, 0.4 * sc);
    label(g, `${p.m} kg`, X(x), Y(0) + 4 * dpr, ICE, "center");
    label(g, `x = ${x.toFixed(3)} m`, X(x), Y(0.2) - 8 * dpr, GOLD, "center");
    if (opt.vectors) arrow(g, X(x), Y(-0.05), X(x) - p.k * x * sc * 0.02, Y(-0.05), "rgba(255,120,120,.85)");
  } else if (k === "orbit") {
    const g2 = g.createRadialGradient(X(0), Y(0), 0, X(0), Y(0), 26 * dpr * Math.cbrt(p.M));
    g2.addColorStop(0, "#fff6d0"); g2.addColorStop(0.35, "rgba(255,195,90,.9)"); g2.addColorStop(1, "rgba(255,160,40,0)");
    g.fillStyle = g2; g.beginPath(); g.arc(X(0), Y(0), 26 * dpr * Math.cbrt(p.M), 0, 7); g.fill();
    // kapalı formül elipsi (kesikli)
    const a = ar[1]?.[1], e = ar[2]?.[1];
    if (Number.isFinite(a) && a > 0 && Number.isFinite(e)) {
      // başlangıç noktası (+x) ya en yakın ya en uzak nokta: her iki durumda elips merkezi x = r₀ − a
      const bb = a * Math.sqrt(1 - e * e);
      g.setLineDash([5 * dpr, 5 * dpr]); g.strokeStyle = "rgba(255,195,90,.5)"; g.beginPath(); g.ellipse(X(p.r0 - a), Y(0), a * sc, bb * sc, 0, 0, 7); g.stroke(); g.setLineDash([]);
    }
    if (opt.trail) { g.strokeStyle = CY; g.beginPath(); sim.trail.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
    const [x, y, vx, vy] = sim.y;
    g.fillStyle = "#8fd0ff"; g.shadowColor = CY; g.shadowBlur = 12 * dpr; g.beginPath(); g.arc(X(x), Y(y), 6 * dpr, 0, 7); g.fill(); g.shadowBlur = 0;
    if (opt.vectors) { const s2 = sc * 0.05; arrow(g, X(x), Y(y), X(x) + vx * s2, Y(y) - vy * s2, GOLD); }
    label(g, `r = ${Math.hypot(x, y).toFixed(3)} AU · t = ${sim.t.toFixed(2)} yıl`, 12 * dpr, H - 12 * dpr, GOLD);
  } else if (k === "collision") {
    const [x1, v1, x2, v2] = sim.y, [r1, r2] = sim.radii();
    g.strokeStyle = DIM; g.beginPath(); g.moveTo(0, Y(-0.6)); g.lineTo(W, Y(-0.6)); g.stroke();
    for (const [x, r, v, m, c, n] of [[x1, r1, v1, p.m1, CY, 1], [x2, r2, v2, p.m2, GOLD, 2]]) {
      g.fillStyle = c; g.globalAlpha = 0.25; g.beginPath(); g.arc(X(x), Y(r - 0.6), r * sc, 0, 7); g.fill(); g.globalAlpha = 1;
      g.strokeStyle = c; g.beginPath(); g.arc(X(x), Y(r - 0.6), r * sc, 0, 7); g.stroke();
      label(g, `m${n}=${m} kg`, X(x), Y(r - 0.6) + 4 * dpr, ICE, "center");
      if (opt.vectors) arrow(g, X(x), Y(2 * r - 0.4), X(x + v * 0.35), Y(2 * r - 0.4), c);
      label(g, `${v.toFixed(2)} m/s`, X(x), Y(2 * r - 0.25), c, "center");
    }
    const m = sim.measure();
    label(g, `toplam momentum ${m.p.toFixed(3)} kg·m/s · kinetik enerji ${m.K.toFixed(3)} J${sim.hit ? " · ÇARPIŞTI" : ""}`, 12 * dpr, H - 12 * dpr, GOLD);
  } else {
    const th = (p.angle * Math.PI) / 180, bx = p.L * Math.cos(th), by = p.L * Math.sin(th), s = sim.y[0];
    g.fillStyle = "rgba(90,216,255,.08)"; g.strokeStyle = DIM; g.beginPath(); g.moveTo(X(0), Y(by)); g.lineTo(X(bx), Y(0)); g.lineTo(X(0), Y(0)); g.closePath(); g.fill(); g.stroke();
    label(g, `${p.angle}°`, X(bx) - 40 * dpr, Y(0) - 6 * dpr, GOLD);
    const px = s * Math.cos(th), py = by - s * Math.sin(th), bw = Math.min(0.5, p.L * 0.1);
    g.save(); g.translate(X(px), Y(py)); g.rotate(th);
    g.fillStyle = "rgba(90,216,255,.22)"; g.strokeStyle = ICE; g.fillRect(-bw * sc / 2, -bw * sc, bw * sc, bw * sc); g.strokeRect(-bw * sc / 2, -bw * sc, bw * sc, bw * sc);
    g.restore();
    if (opt.vectors) {
      const cx = X(px) + Math.sin(th) * bw * sc / 2, cy = Y(py) - Math.cos(th) * bw * sc / 2, f = 0.05 * sc;
      arrow(g, cx, cy, cx, cy + p.g * f, "rgba(255,120,120,.85)", 1.2); label(g, "mg", cx + 4, cy + p.g * f, "rgba(255,120,120,.85)");
      arrow(g, cx, cy, cx - Math.sin(th) * p.g * Math.cos(th) * f, cy - Math.cos(th) * p.g * Math.cos(th) * f, CY, 1.2); label(g, "N", cx - Math.sin(th) * p.g * f, cy - Math.cos(th) * p.g * f, CY);
      if (p.mu) arrow(g, cx, cy, cx - Math.cos(th) * p.mu * p.g * Math.cos(th) * f, cy + Math.sin(th) * p.mu * p.g * Math.cos(th) * f, GOLD, 1.2);
    }
    label(g, `v = ${sim.y[1].toFixed(2)} m/s · yol ${s.toFixed(2)} / ${p.L} m`, 12 * dpr, H - 12 * dpr, GOLD);
  }
}

function drawGraph(g, W, H, sim, dpr) {
  g.clearRect(0, 0, W, H);
  const ch = sim.pr?.channels || [["v1", "hız 1 (m/s)"], ["v2", "hız 2 (m/s)"]], S = sim.samples;
  if (S.length < 2) return;
  const t0 = S[0].t, t1 = S.at(-1).t || 1;
  g.font = `${9.5 * dpr}px ui-monospace, Consolas, monospace`;
  ch.forEach(([key, name], j) => {
    const vals = S.map((s) => s[key]).filter(Number.isFinite);
    if (!vals.length) return;
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    g.strokeStyle = j ? GOLD : CY; g.lineWidth = 1.2 * dpr; g.beginPath();
    const n = S.length, stp = Math.max(1, Math.floor(n / W));
    for (let i = 0; i < n; i += stp) { const s = S[i], x = ((s.t - t0) / (t1 - t0 || 1)) * (W - 8 * dpr) + 4 * dpr, y = H - 4 * dpr - ((s[key] - lo) / (hi - lo)) * (H - 22 * dpr); i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    label(g, `${name}: ${fmtNum(S.at(-1)[key])}`, 6 * dpr + j * W * 0.5, 12 * dpr, j ? GOLD : CY);
  });
}

/** Fizik penceresi. ev: { scene, params, text }. */
export function openPhysics(ev = {}) {
  document.getElementById("phys")?.dispatchEvent(new Event("phclose"));
  let kind = PRESETS[ev.scene] ? ev.scene : guessKind(ev.text || ev.scene || "");
  const sim = new Sim(kind, ev.params || {});
  const opt = { trail: true, vectors: true, speed: 1, run: ev.autoplay !== false };
  const root = document.createElement("div");
  root.id = "phys"; root.className = "modal";
  root.innerHTML = `<div class="hud-box m3-box">
    <h3>FİZİK SİMÜLATÖRÜ · <span id="ph-title"></span> <span class="hm" id="ph-sum"></span></h3>
    <div class="m3-body">
      <div class="m3-stage ph-stage"><canvas id="ph-canvas"></canvas>
        <div class="m3-corner tl" id="ph-tl"></div><div class="m3-corner tr" id="ph-tr"></div>
        <div class="m3-brk a"></div><div class="m3-brk b"></div><div class="m3-brk c"></div><div class="m3-brk d"></div></div>
      <div class="m3-side">
        <div class="m3-seg ph-tabs">${Object.entries(PRESETS).map(([k, pr]) => `<button class="mini" data-k="${k}">${pr.title}</button>`).join("")}</div>
        <div class="m3-sec">PARAMETRELER</div><div class="ph-ctl" id="ph-ctl"></div>
        <div class="m3-sec">SONUÇLAR · FORMÜL ↔ ÖLÇÜLEN</div><div class="ph-res" id="ph-res"></div>
        <div class="m3-info" id="ph-formula"></div>
        <div class="m3-sec">GRAFİK</div><canvas class="ph-graph" id="ph-graph"></canvas>
      </div>
    </div>
    <div class="m3-tools">
      <button class="mini on" id="ph-play">⏸ DURAKLAT</button>
      <button class="mini" id="ph-reset">↺ BAŞTAN</button>
      <div class="m3-seg">${[0.25, 0.5, 1, 2, 4].map((v) => `<button class="mini ph-sp" data-v="${v}">×${v}</button>`).join("")}</div>
      <button class="mini on" id="ph-trail">İZ</button>
      <button class="mini on" id="ph-vec">VEKTÖR</button>
      <span class="grow"></span>
      <button class="btn" id="ph-close">KAPAT</button>
    </div></div>`;
  (document.getElementById("app") || document.body).appendChild(root);
  const $ = (s) => root.querySelector(s);
  const cv = $("#ph-canvas"), gv = $("#ph-graph"), stage = $(".ph-stage");
  let raf = 0, last = 0, an = PRESETS[kind].analytic(sim.p), graphAt = 0, sideAt = 0;
  const close = () => { cancelAnimationFrame(raf); ro.disconnect(); root.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); if (e.key === " " && !/INPUT/.test(document.activeElement?.tagName)) { e.preventDefault(); $("#ph-play").click(); } };
  document.addEventListener("keydown", onKey);
  root.addEventListener("phclose", close);
  $("#ph-close").onclick = close;
  root.addEventListener("click", (e) => { if (e.target === root) close(); });

  const fit = (c) => { const dpr = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return dpr; };
  const ro = new ResizeObserver(() => { fit(cv); fit(gv); });
  ro.observe(stage); ro.observe(gv);

  const results = () => {
    const meas = Object.fromEntries(sim.measured().map(([l, v]) => [l, v]));
    $("#ph-res").innerHTML = an.rows.map(([l, v, u]) => {
      const m = meas[l], ok = Number.isFinite(m) && Number.isFinite(v) && Math.abs(m - v) <= Math.max(1e-3, Math.abs(v) * 0.01);
      return `<div class="${ok ? "chk" : ""}"><span>${esc(l)}</span><b>${Number.isFinite(v) ? fmtNum(v) + " " + esc(u) : esc(u)}${Number.isFinite(m) ? ` · ölçülen ${fmtNum(m)}${ok ? " ✓" : ""}` : ""}</b></div>`;
    }).join("");
    $("#ph-formula").textContent = an.formula + (an.drag ? " — sürtünme/sönüm açık: kapalı formül sürtünmesiz durumu verir, simülasyon gerçeğini gösterir." : "");
  };
  const controls = () => {
    const pr = PRESETS[kind];
    $("#ph-title").textContent = pr.title;
    root.querySelectorAll(".ph-tabs .mini").forEach((b) => b.classList.toggle("on", b.dataset.k === kind));
    $("#ph-ctl").innerHTML = pr.params.map((q) => `<label for="ph-${q.key}">${esc(q.label)}</label><output id="ph-o-${q.key}">${sim.p[q.key]} ${esc(q.unit)}</output><input type="range" id="ph-${q.key}" min="${q.min}" max="${q.max}" step="${q.step}" value="${sim.p[q.key]}">`).join("");
    pr.params.forEach((q) => {
      const inp = $("#ph-" + q.key);
      inp.oninput = () => { sim.set({ [q.key]: +inp.value }); $("#ph-o-" + q.key).textContent = `${sim.p[q.key]} ${q.unit}`; an = pr.analytic(sim.p); results(); };
    });
    an = pr.analytic(sim.p); results();
  };
  root.querySelectorAll(".ph-tabs .mini").forEach((b) => (b.onclick = () => { kind = b.dataset.k; sim.kind = kind; sim.pr = PRESETS[kind]; sim.p = normalizeParams(kind, {}); sim.reset(); controls(); }));
  $("#ph-play").onclick = (e) => { opt.run = !opt.run; if (sim.done && opt.run) sim.reset(); e.target.textContent = opt.run ? "⏸ DURAKLAT" : "▶ OYNAT"; e.target.classList.toggle("on", opt.run); };
  $("#ph-reset").onclick = () => { sim.reset(); results(); };
  const markSp = () => root.querySelectorAll(".ph-sp").forEach((b) => b.classList.toggle("on", +b.dataset.v === opt.speed));
  root.querySelectorAll(".ph-sp").forEach((b) => (b.onclick = () => { opt.speed = +b.dataset.v; markSp(); }));
  markSp();
  $("#ph-trail").onclick = (e) => { opt.trail = !opt.trail; e.target.classList.toggle("on", opt.trail); };
  $("#ph-vec").onclick = (e) => { opt.vectors = !opt.vectors; e.target.classList.toggle("on", opt.vectors); };
  if (!opt.run) { $("#ph-play").textContent = "▶ OYNAT"; $("#ph-play").classList.remove("on"); }
  controls();

  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    if (opt.run && !sim.done) sim.step(dt * opt.speed * (TIME_SCALE[kind] || 1));
    const dpr = fit(cv);
    drawScene(cv.getContext("2d"), cv.width, cv.height, sim, an, opt, dpr);
    if (now - graphAt > 70) { graphAt = now; drawGraph(gv.getContext("2d"), gv.width, gv.height, sim, fit(gv)); }
    if (now - sideAt > 250) { sideAt = now; results(); $("#ph-tl").innerHTML = `SAHNE // ${esc(PRESETS[kind].title)}<br>t = ${sim.t.toFixed(2)} ${kind === "orbit" ? "yıl" : "s"}${sim.done ? " · BİTTİ" : ""}`; $("#ph-tr").innerHTML = `RK4 · ×${opt.speed}<br>${opt.run ? "ÇALIŞIYOR" : "DURAKLATILDI"}`; $("#ph-sum").textContent = sim.done ? "TAMAMLANDI" : ""; }
  };
  raf = requestAnimationFrame(frame);
  return { root, close, sim };
}
