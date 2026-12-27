// "Ateşle": yapılan projenin ekrandaki çalışma gösterisi. Süreler ve çıkış noktası projenin kendi dosyasından (project.json → effect):
//  şarj (LED'ler sırayla dolar) → parlama → jet + şok halkaları → soğuma. Işık, gövdenin gerçek parçasının ekrandaki yerinden çıkar.
// Çizim 2D tuvalde toplamalı karışımla yapılır: WebGL'de, tel çizimde ve telefonda aynı görünür. Ses sfx.js'te üretilir.
import { TAU, COND, clamp, lerp } from "./os-draw.js";
import { projector } from "./os-render.js";
import { perfLevel } from "./perf.js";

const out = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3), rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const SPR = new Map();
/** Yumuşak ışık lekesi (bir kez çizilir). */
function sprite(rgb) {
  if (SPR.has(rgb)) return SPR.get(rgb); const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, `rgba(${rgb},1)`); q.addColorStop(0.22, `rgba(${rgb},.62)`); q.addColorStop(0.55, `rgba(${rgb},.16)`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.fillRect(0, 0, 64, 64); SPR.set(rgb, c); return c;
}
const LOOK = {   // [çekirdek, gövde, uç, duman, LED]
  repulsor: ["255,250,235", "255,176,72", "255,86,24", "150,164,176", "150,222,255"],
  light: ["240,252,255", "130,214,255", "60,140,255", "120,150,170", "150,222,255"],
};

export class FireFx {
  /** e: { type, part, dir, glow, charge, fire, cool } (ms) · sc: sahne · t: tezgâh zamanı (sn) */
  constructor(e, sc, t) {
    this.e = e; this.t0 = t; this.sc = sc; this.look = LOOK[e.type] || LOOK.light; this.c = (e.charge ?? 1600) / 1000; this.f = (e.fire ?? 2500) / 1000; this.k = (e.cool ?? 1200) / 1000;
    const unit = sc.unit || 1, id = (n) => sc.parts.find((p) => p.id === n), at = (n) => { const p = id(n); return p ? sc.boxes.filter((b) => b.part === p.index).map((b) => [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2)) : []; };
    const d = e.dir || [0, 1, 0], l = Math.hypot(...d) || 1; this.dir = d.map((v) => v / l); const muz = at(e.part)[0] || sc.center(0), box = sc.boxes.filter((b) => b.part === id(e.part)?.index), far = box.length ? Math.max(...[0, 1, 2].map((i) => Math.abs(this.dir[i]) * (box[0].max[i] - box[0].min[i]) / 2)) : 0;
    this.at = muz.map((v, i) => v + this.dir[i] * far); this.dots = (e.glow || []).map(at).sort((a, b) => b.length - a.length)[0] || [];
    this.r = this.dots.length > 3 ? Math.hypot(...this.dots[0].map((v, i) => v - this.dots.reduce((s, q) => s + q[i], 0) / this.dots.length)) : 14 * unit; this.len = Math.max(sc.size[0], sc.size[1], sc.size[2]) * 0.85;
    const a = Math.abs(this.dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n = this.dir, u = [a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0]], ul = Math.hypot(...u) || 1; this.u = u.map((v) => v / ul); this.w = [n[1] * this.u[2] - n[2] * this.u[1], n[2] * this.u[0] - n[0] * this.u[2], n[0] * this.u[1] - n[1] * this.u[0]];
  }
  get total() { return this.c + this.f + this.k + 0.6; }
  /** → { name: "ŞARJ"|"ATEŞ"|"SOĞUMA"|"", k: 0-1 } */
  phase(time) { const t = time - this.t0; return t < 0 ? { name: "", k: 0 } : t < this.c ? { name: "ŞARJ", k: t / this.c } : t < this.c + this.f ? { name: "ATEŞ", k: (t - this.c) / this.f } : t < this.total ? { name: "SOĞUMA", k: clamp((t - this.c - this.f) / this.k, 0, 1) } : { name: "", k: 1 }; }
  /** Atış geri tepmesi: çizimin kayması (piksel çarpanı). */
  kick(time) { const t = time - this.t0 - this.c; return t < 0 || t > this.f ? 0 : Math.exp(-t * 7) + 0.09 * Math.sin(time * 61) * (1 - t / this.f); }
  draw(g, cam, W, H, dpr, time) {
    const P = this.phase(time); if (!P.name) return false; const t = time - this.t0, pr = projector(cam, W, H), [core, body, tip, smoke, led] = this.look, at = (s, a = 0, b = 0) => this.at.map((v, i) => v + this.dir[i] * s + this.u[i] * a + this.w[i] * b);
    const A = pr(this.at), px = Math.hypot(...pr(at(0, this.r)).slice(0, 2).map((v, i) => v - A[i])) || 1, R = Math.max(px, Math.hypot(...pr(at(0, 0, this.r)).slice(0, 2).map((v, i) => v - A[i]))), low = perfLevel() === "low", dab = (c, x, y, r, a) => { if (a <= 0.004 || r < 0.5) return; g.globalAlpha = Math.min(1, a); g.drawImage(sprite(c), x - r, y - r, r * 2, r * 2); };
    g.save(); g.globalCompositeOperation = "lighter";
    const lit = P.name === "ŞARJ" ? P.k : P.name === "ATEŞ" ? 1 : 1 - P.k, hot = P.name === "ATEŞ", fl = 0.82 + 0.18 * Math.sin(time * 47) * Math.sin(time * 31);
    // LED'ler: şarjda sırayla dolar, atışta alev rengine döner
    this.dots.forEach((q, i) => { const on = P.name === "ŞARJ" ? clamp(P.k * this.dots.length - i, 0, 1) : lit, [x, y] = pr(q); dab(hot ? body : led, x, y, R * (hot ? 0.62 : 0.5), on * 0.55 * fl); dab(core, x, y, R * 0.2, on * 0.9); });
    dab(hot ? body : led, A[0], A[1], R * (hot ? 5 : 1 + 2.4 * lit), 0.26 * lit * fl); dab(core, A[0], A[1], R * (hot ? 1.7 : 0.5 + 0.7 * lit), (hot ? 0.95 : 0.6 * lit * lit) * fl);
    if (P.name === "ŞARJ") {   // enerji içeri akar
      const n = low ? 14 : 34; for (let i = 0; i < n; i++) { const u = (t * (0.7 + rnd(i, 1)) + rnd(i, 2)) % 1, a = rnd(i, 3) * TAU + u * 1.6, r = this.r * lerp(3.4, 0.2, out(u)), [x, y] = pr(at(this.r * 0.9 * (1 - u) * (0.4 + rnd(i, 4)), Math.cos(a) * r, Math.sin(a) * r)); dab(led, x, y, R * lerp(0.05, 0.13, u), P.k * u * 0.95); }
    } else {
      const ft = t - this.c, live = hot ? Math.min(1, ft * 9) * clamp((this.f - ft) * 3.2, 0, 1) : 0;
      if (live > 0) {   // jet: titreyen çekirdek + parçacıklar
        const L = this.len * live * (0.86 + 0.14 * Math.sin(time * 19)), B = pr(at(L)), dx = B[0] - A[0], dy = B[1] - A[1], dl = Math.hypot(dx, dy) || 1, nx = -dy / dl, ny = dx / dl, w0 = R * 0.72, w1 = R * 0.34 * fl, q = g.createLinearGradient(A[0], A[1], B[0], B[1]);
        q.addColorStop(0, `rgba(${core},.95)`); q.addColorStop(0.24, `rgba(${body},.72)`); q.addColorStop(0.66, `rgba(${tip},.3)`); q.addColorStop(1, `rgba(${tip},0)`); g.globalAlpha = 0.85 * live; g.fillStyle = q;
        g.beginPath(); g.moveTo(A[0] + nx * w0, A[1] + ny * w0); g.quadraticCurveTo(A[0] + dx * 0.4 + nx * w0 * (1.05 + 0.2 * Math.sin(time * 37)), A[1] + dy * 0.4 + ny * w0 * 1.1, B[0] + nx * w1, B[1] + ny * w1); g.lineTo(B[0] - nx * w1, B[1] - ny * w1); g.quadraticCurveTo(A[0] + dx * 0.4 - nx * w0 * (1.05 + 0.2 * Math.cos(time * 41)), A[1] + dy * 0.4 - ny * w0 * 1.1, A[0] - nx * w0, A[1] - ny * w0); g.closePath(); g.fill();
        const n = low ? 46 : 130; for (let i = 0; i < n; i++) { const sp = 1.5 + rnd(i, 5) * 1.5, u = (time * sp + rnd(i, 6)) % 1, a = rnd(i, 7) * TAU + time * (rnd(i, 8) - 0.5) * 3, r = this.r * (0.3 + u * 1.15) * Math.sqrt(rnd(i, 9)), [x, y] = pr(at(L * u * 1.12, Math.cos(a) * r, Math.sin(a) * r)); dab(u < 0.16 ? core : u < 0.52 ? body : tip, x, y, R * lerp(0.46, 0.8, u) * (0.6 + rnd(i, 10) * 0.7), live * (1 - u) * (u < 0.16 ? 0.5 : 0.42)); }
        for (let i = 0; i < (low ? 8 : 26); i++) { const u = (time * (1.1 + rnd(i, 11)) + rnd(i, 12)) % 1, a = rnd(i, 13) * TAU, r = this.r * (0.3 + 2.4 * u * rnd(i, 14)), [x, y] = pr(at(L * u * 1.5, Math.cos(a) * r, Math.sin(a) * r)); dab(core, x, y, R * 0.07, live * (1 - u)); }
      }
      g.lineWidth = 2 * dpr; for (let j = 0; j < 3; j++) {   // şok halkaları
        const u = (ft - j * 0.13) / 0.62; if (u <= 0 || u >= 1) continue; const r = this.r * lerp(1, 7.5 - j, out(u)), s = this.len * 0.12 * (j + 1) * out(u); g.globalAlpha = (1 - u) * (0.85 - j * 0.2); g.strokeStyle = j ? `rgba(${led},1)` : `rgba(${core},1)`; g.lineWidth = (j ? 1.4 : 3) * dpr * (1 - u * 0.6); g.beginPath();
        for (let i = 0; i <= 56; i++) { const a = (i / 56) * TAU, [x, y] = pr(at(s, Math.cos(a) * r, Math.sin(a) * r)); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke();
      }
      if (ft < 0.34) { g.globalAlpha = 0.78 * (1 - ft / 0.34) ** 2; g.fillStyle = `rgb(${core})`; g.fillRect(0, 0, W, H); }   // parlama
      if (P.name === "SOĞUMA") {   // nozuldan süzülen buhar
        g.globalCompositeOperation = "source-over"; const n = low ? 10 : 26; for (let i = 0; i < n; i++) { const u = (time * (0.3 + rnd(i, 15) * 0.35) + rnd(i, 16)) % 1, a = rnd(i, 17) * TAU, r = this.r * (0.3 + u * 0.9), [x, y] = pr(at(this.len * 0.5 * u, Math.cos(a) * r, Math.sin(a) * r)); dab(smoke, x, y - u * R * 0.6, R * lerp(0.4, 1.3, u), 0.12 * (1 - u) * (1 - P.k)); }
      }
    }
    // gösterge: nozulun çevresinde ince yay + gerçek aşama ve süre
    g.globalCompositeOperation = "source-over"; const rr = R * 2.5 + 8 * dpr, k = P.name === "SOĞUMA" ? 1 - P.k : P.k, ink = hot ? "255,214,150" : "214,240,248"; g.globalAlpha = P.name === "SOĞUMA" ? 1 - P.k * 0.8 : 1;
    g.lineWidth = dpr; g.strokeStyle = `rgba(${ink},.28)`; g.beginPath(); g.arc(A[0], A[1], rr, 0, TAU); g.stroke(); g.lineWidth = 3 * dpr; g.strokeStyle = `rgba(${ink},.95)`; g.beginPath(); g.arc(A[0], A[1], rr, -TAU / 4, -TAU / 4 + TAU * k); g.stroke();
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU + time * 0.5, r1 = rr + 5 * dpr, r2 = r1 + (i % 6 ? 3 : 7) * dpr; g.lineWidth = dpr; g.strokeStyle = `rgba(${ink},.6)`; g.beginPath(); g.moveTo(A[0] + Math.cos(a) * r1, A[1] + Math.sin(a) * r1); g.lineTo(A[0] + Math.cos(a) * r2, A[1] + Math.sin(a) * r2); g.stroke(); }
    const fs = Math.max(11, Math.min(22, H / dpr / 26)) * dpr, thin = W < 620 * dpr, side = !thin && A[0] + rr + 130 * dpr < W ? 1 : -1, x = clamp(A[0] + side * (thin ? rr * 0.82 : rr + 16 * dpr), 8 * dpr, W - 8 * dpr), y0 = A[1] + (thin ? rr * 0.98 : 0); g.textAlign = side > 0 ? "left" : "right"; g.textBaseline = "alphabetic"; g.lineJoin = "round"; g.strokeStyle = "rgba(4,9,13,.8)"; g.lineWidth = 3 * dpr;
    const line = (s, y, f, c) => { g.font = f; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); }; line(P.name === "ŞARJ" ? `ŞARJ %${Math.round(P.k * 100)}` : P.name === "ATEŞ" ? "ATEŞ" : "SOĞUMA", y0, `700 ${Math.round(fs * 1.35)}px ${COND}`, `rgb(${ink})`);
    line(`${(P.name === "ŞARJ" ? t : P.name === "ATEŞ" ? t - this.c : t - this.c - this.f).toFixed(1).replace(".", ",")} sn / ${(P.name === "ŞARJ" ? this.c : P.name === "ATEŞ" ? this.f : this.k).toFixed(1).replace(".", ",")} sn`, y0 + fs * 1.2, `500 ${Math.round(fs * 0.86)}px ${COND}`, "rgba(190,214,222,.95)");
    g.restore(); return true;
  }
}
