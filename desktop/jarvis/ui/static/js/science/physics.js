// Fizik çekirdeği (arayüzden bağımsız, Node'da test edilir): RK4 tümleyici + hazır sahneler.
// Her sahne: parametreler (kaydırıcılar), başlangıç, türev (ODE), ölçümler ve kapalı formül sonuçları.
// Birimler SI (yörüngede AU ve yıl: GM☉ = 4π² AU³/yıl²).

const TAU = Math.PI * 2;
const D2R = Math.PI / 180;

/** Klasik 4. derece Runge–Kutta adımı. f(t, y) → dy */
export function rk4(f, t, y, h) {
  const k1 = f(t, y);
  const k2 = f(t + h / 2, y.map((v, i) => v + (h / 2) * k1[i]));
  const k3 = f(t + h / 2, y.map((v, i) => v + (h / 2) * k2[i]));
  const k4 = f(t + h, y.map((v, i) => v + h * k3[i]));
  return y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}

/** Aritmetik-geometrik ortalama (büyük genlikli sarkaç periyodu için kesin çözüm). */
export function agm(a, b) { for (let i = 0; i < 40 && Math.abs(a - b) > 1e-15; i++) [a, b] = [(a + b) / 2, Math.sqrt(a * b)]; return a; }

const P = (key, label, min, max, step, def, unit = "") => ({ key, label, min, max, step, def, unit });

export const PRESETS = {
  projectile: {
    title: "EĞİK ATIŞ", hint: "eğik atış, atış, mermi, menzil, fırlat, top at, gülle",
    params: [P("v0", "İlk hız", 1, 100, 0.5, 25, "m/s"), P("angle", "Açı", 0, 90, 1, 45, "°"), P("h0", "Yükseklik", 0, 100, 0.5, 0, "m"),
      P("g", "Yerçekimi", 0.5, 30, 0.01, 9.81, "m/s²"), P("drag", "Hava direnci k/m", 0, 0.2, 0.001, 0, "1/m")],
    init: (p) => [0, p.h0, p.v0 * Math.cos(p.angle * D2R), p.v0 * Math.sin(p.angle * D2R)],
    deriv: (p) => (t, [x, y, vx, vy]) => { const v = Math.hypot(vx, vy), k = p.drag; return [vx, vy, -k * v * vx, -p.g - k * v * vy]; },
    stop: (y, t) => t > 0.01 && y[1] <= 0,
    measure: (y) => ({ x: y[0], y: y[1], v: Math.hypot(y[2], y[3]) }),
    channels: [["y", "yükseklik (m)"], ["v", "hız (m/s)"]],
    analytic(p) {
      const th = p.angle * D2R, vx = p.v0 * Math.cos(th), vy = p.v0 * Math.sin(th);
      const T = (vy + Math.sqrt(vy * vy + 2 * p.g * p.h0)) / p.g, H = p.h0 + (vy * vy) / (2 * p.g), R = vx * T;
      const rows = [["Uçuş süresi", T, "s"], ["Menzil", R, "m"], ["En yüksek nokta", H, "m"], ["Tepeye varış", vy / p.g, "s"], ["Yere çarpma hızı", Math.hypot(vx, vy - p.g * T), "m/s"]];
      return { rows, drag: p.drag > 0, formula: "x = v₀·cosθ·t · y = h₀ + v₀·sinθ·t − ½gt² · R = v₀²·sin2θ / g (h₀=0)" };
    },
  },
  pendulum: {
    title: "SARKAÇ", hint: "sarka, salın, salıncak",
    params: [P("L", "İp boyu", 0.1, 10, 0.05, 2, "m"), P("theta0", "Başlangıç açısı", 1, 175, 1, 30, "°"), P("g", "Yerçekimi", 0.5, 30, 0.01, 9.81, "m/s²"), P("b", "Sönüm", 0, 1, 0.01, 0, "1/s")],
    init: (p) => [p.theta0 * D2R, 0],
    deriv: (p) => (t, [th, w]) => [w, -(p.g / p.L) * Math.sin(th) - p.b * w],
    measure: (y, p) => ({ theta: y[0] / D2R, x: p.L * Math.sin(y[0]), y: -p.L * Math.cos(y[0]), E: 0.5 * (p.L * y[1]) ** 2 + p.g * p.L * (1 - Math.cos(y[0])) }),
    channels: [["theta", "açı (°)"], ["E", "enerji (J/kg)"]],
    analytic(p) {
      const T0 = TAU * Math.sqrt(p.L / p.g), T = T0 / agm(1, Math.cos((p.theta0 * D2R) / 2));
      const vmax = Math.sqrt(2 * p.g * p.L * (1 - Math.cos(p.theta0 * D2R)));
      return { rows: [["Periyot (kesin)", T, "s"], ["Periyot (küçük açı)", T0, "s"], ["Frekans", 1 / T, "Hz"], ["En büyük hız", vmax, "m/s"]], drag: p.b > 0, formula: "T ≈ 2π√(L/g) · kesin: T = 2π√(L/g) / AGM(1, cos(θ₀/2))" };
    },
  },
  spring: {
    title: "YAY–KÜTLE", hint: "yay, titreşim, harmonik, hooke",
    params: [P("m", "Kütle", 0.05, 20, 0.05, 1, "kg"), P("k", "Yay sabiti", 1, 500, 1, 40, "N/m"), P("x0", "Başlangıç uzaması", -1, 1, 0.01, 0.3, "m"), P("c", "Sönüm", 0, 10, 0.05, 0, "kg/s")],
    init: (p) => [p.x0, 0],
    deriv: (p) => (t, [x, v]) => [v, (-p.k * x - p.c * v) / p.m],
    measure: (y, p) => ({ x: y[0], v: y[1], E: 0.5 * p.m * y[1] ** 2 + 0.5 * p.k * y[0] ** 2 }),
    channels: [["x", "konum (m)"], ["E", "enerji (J)"]],
    analytic(p) {
      const w0 = Math.sqrt(p.k / p.m), z = p.c / (2 * Math.sqrt(p.k * p.m));
      const rows = [["Periyot", TAU / w0, "s"], ["Açısal frekans", w0, "rad/s"], ["En büyük hız", Math.abs(p.x0) * w0, "m/s"], ["Toplam enerji", 0.5 * p.k * p.x0 ** 2, "J"], ["Sönüm oranı ζ", z, ""]];
      return { rows, drag: p.c > 0, formula: "F = −kx · T = 2π√(m/k) · E = ½kA²" };
    },
  },
  orbit: {
    title: "YÖRÜNGE", hint: "gezegen, uydu, yörünge, kütleçekim, kepler, güneş",
    params: [P("r0", "Uzaklık", 0.2, 5, 0.01, 1, "AU"), P("vf", "Hız (dairesel hızın katı)", 0.2, 1.6, 0.01, 1, "×"), P("M", "Yıldız kütlesi", 0.1, 5, 0.05, 1, "M☉")],
    init: (p) => [p.r0, 0, 0, p.vf * Math.sqrt((4 * Math.PI ** 2 * p.M) / p.r0)],
    deriv: (p) => (t, [x, y, vx, vy]) => { const GM = 4 * Math.PI ** 2 * p.M, r3 = Math.hypot(x, y) ** 3 || 1e-9; return [vx, vy, (-GM * x) / r3, (-GM * y) / r3]; },
    measure: (y, p) => { const r = Math.hypot(y[0], y[1]), v = Math.hypot(y[2], y[3]); return { x: y[0], y: y[1], r, E: 0.5 * v * v - (4 * Math.PI ** 2 * p.M) / r }; },
    channels: [["r", "uzaklık (AU)"], ["E", "özgül enerji"]],
    analytic(p) {
      const GM = 4 * Math.PI ** 2 * p.M, v = p.vf * Math.sqrt(GM / p.r0), a = 1 / (2 / p.r0 - (v * v) / GM);
      const h = p.r0 * v, e = Math.sqrt(Math.max(0, 1 - (h * h) / (GM * a)));
      if (!(a > 0)) return { rows: [["Kaçış hızı", Math.sqrt(2 * GM / p.r0), "AU/yıl"], ["Durum", NaN, "kaçış (kapalı yörünge yok)"]], formula: "v_kaçış = √(2GM/r)" };
      return { rows: [["Periyot", Math.sqrt(a ** 3 / p.M), "yıl"], ["Yarı büyük eksen", a, "AU"], ["Basıklık e", e, ""], ["En yakın", a * (1 - e), "AU"], ["En uzak", a * (1 + e), "AU"], ["Kaçış hızı", Math.sqrt(2 * GM / p.r0), "AU/yıl"]], formula: "Kepler 3: T² = a³/M · v² = GM(2/r − 1/a)" };
    },
  },
  collision: {
    title: "ÇARPIŞMA", hint: "çarpış, momentum, esnek, bilardo",
    params: [P("m1", "Kütle 1", 0.1, 10, 0.1, 2, "kg"), P("v1", "Hız 1", -10, 10, 0.1, 4, "m/s"), P("m2", "Kütle 2", 0.1, 10, 0.1, 1, "kg"), P("v2", "Hız 2", -10, 10, 0.1, -2, "m/s"), P("e", "Esneklik e (1=esnek)", 0, 1, 0.01, 1, "")],
    custom: true,
    analytic(p) {
      const M = p.m1 + p.m2, pTot = p.m1 * p.v1 + p.m2 * p.v2;
      const u1 = (pTot - p.m2 * p.e * (p.v1 - p.v2)) / M, u2 = (pTot + p.m1 * p.e * (p.v1 - p.v2)) / M;
      const K0 = 0.5 * p.m1 * p.v1 ** 2 + 0.5 * p.m2 * p.v2 ** 2, K1 = 0.5 * p.m1 * u1 ** 2 + 0.5 * p.m2 * u2 ** 2;
      return { rows: [["Son hız 1", u1, "m/s"], ["Son hız 2", u2, "m/s"], ["Toplam momentum", pTot, "kg·m/s"], ["Kinetik enerji önce", K0, "J"], ["Kinetik enerji sonra", K1, "J"], ["Enerji kaybı", K0 - K1, "J"]], u1, u2, formula: "m₁v₁ + m₂v₂ = m₁v₁' + m₂v₂' · e = (v₂' − v₁') / (v₁ − v₂)" };
    },
  },
  incline: {
    title: "EĞİK DÜZLEM", hint: "eğik düzlem, rampa, kayma, kayar",
    params: [P("angle", "Eğim", 0, 80, 0.5, 30, "°"), P("mu", "Sürtünme katsayısı μ", 0, 1.5, 0.01, 0.2, ""), P("L", "Rampa boyu", 0.5, 20, 0.1, 5, "m"), P("g", "Yerçekimi", 0.5, 30, 0.01, 9.81, "m/s²")],
    init: () => [0, 0],
    deriv: (p) => (t, [s, v]) => { const a = p.g * (Math.sin(p.angle * D2R) - p.mu * Math.cos(p.angle * D2R)); return [v, a > 0 ? a : 0]; },
    stop: (y, t, p) => y[0] >= p.L || (t > 0.5 && y[1] === 0),
    measure: (y) => ({ s: y[0], v: y[1] }),
    channels: [["s", "yol (m)"], ["v", "hız (m/s)"]],
    analytic(p) {
      const a = p.g * (Math.sin(p.angle * D2R) - p.mu * Math.cos(p.angle * D2R));
      if (a <= 0) return { rows: [["İvme", 0, "m/s²"], ["Durum", NaN, "sürtünme kaymayı engelliyor (tanθ ≤ μ)"]], formula: "a = g(sinθ − μ·cosθ)" };
      const T = Math.sqrt((2 * p.L) / a);
      return { rows: [["İvme", a, "m/s²"], ["Aşağı varış süresi", T, "s"], ["Son hız", a * T, "m/s"], ["Kayma sınır açısı", Math.atan(p.mu) / D2R, "°"]], formula: "a = g(sinθ − μ·cosθ) · L = ½at²" };
    },
  },
};

export const defaults = (kind) => Object.fromEntries(PRESETS[kind].params.map((q) => [q.key, q.def]));
export function normalizeParams(kind, given = {}) {
  const pr = PRESETS[kind]; if (!pr) throw new Error(`Bilinmeyen sahne: ${kind}. Seçenekler: ${Object.keys(PRESETS).join(", ")}`);
  const out = defaults(kind);
  for (const q of pr.params) { const v = Number(given[q.key]); if (Number.isFinite(v)) out[q.key] = Math.min(q.max, Math.max(q.min, v)); }
  return out;
}

/** Metinden sahne tahmini ("sarkaç periyodu" → pendulum). */
export function guessKind(text) {
  const t = String(text || "").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr");
  let best = "projectile", score = 0;
  for (const [k, pr] of Object.entries(PRESETS)) {
    const n = pr.hint.split(", ").filter((w) => t.includes(w)).length;
    if (n > score) [best, score] = [k, n];
  }
  return best;
}

/** Canlı simülasyon nesnesi. */
export class Sim {
  constructor(kind, params = {}) { this.kind = kind; this.pr = PRESETS[kind]; this.p = normalizeParams(kind, params); this.reset(); }
  set(params) { this.p = normalizeParams(this.kind, { ...this.p, ...params }); this.reset(); }
  reset() {
    this.t = 0; this.done = false; this.trail = []; this.samples = []; this.events = {};
    if (this.kind === "collision") { const p = this.p; this.y = [-2.2, p.v1, 2.2, p.v2]; this.hit = false; }
    else this.y = this.pr.init(this.p);
    this.record();
  }
  record() {
    const m = this.measure();
    this.samples.push({ t: this.t, ...m });
    if (this.samples.length > 4000) this.samples.splice(0, this.samples.length - 4000);
    if (m.x !== undefined && m.y !== undefined && this.kind !== "collision") { this.trail.push([m.x, m.y]); if (this.trail.length > 3000) this.trail.shift(); }
  }
  measure() {
    if (this.kind === "collision") { const p = this.p, [x1, v1, x2, v2] = this.y; return { x1, x2, v1, v2, p: p.m1 * v1 + p.m2 * v2, K: 0.5 * p.m1 * v1 * v1 + 0.5 * p.m2 * v2 * v2 }; }
    return this.pr.measure(this.y, this.p);
  }
  radii() { const p = this.p; return [0.25 * Math.cbrt(p.m1), 0.25 * Math.cbrt(p.m2)]; }
  step(dt, sub = 8) {
    if (this.done) return;
    const h = dt / sub;
    for (let i = 0; i < sub && !this.done; i++) {
      if (this.kind === "collision") {
        const p = this.p, [r1, r2] = this.radii();
        let [x1, v1, x2, v2] = this.y;
        x1 += v1 * h; x2 += v2 * h;
        if (!this.hit && x2 - x1 <= r1 + r2 && v1 - v2 > 0) {
          const a = PRESETS.collision.analytic(p); v1 = a.u1; v2 = a.u2; this.hit = true; this.events.hitAt = this.t;
        }
        this.y = [x1, v1, x2, v2];
        if (Math.abs(x1) > 8 && Math.abs(x2) > 8) this.done = true;
      } else {
        const prev = this.y;
        this.y = rk4(this.pr.deriv(this.p), this.t, this.y, h);
        // olaylar: tepe noktası, yön değişimi (periyot ölçümü), yere iniş
        if (this.kind === "projectile" && prev[3] > 0 && this.y[3] <= 0) this.events.apex = { t: this.t, y: this.y[1] };
        // dönüş noktaları (hız işaret değiştirir; yörüngede x ekseni geçişi): ardışık iki geçiş = yarım periyot
        const flip = (a, b) => (a < 0 && b >= 0) || (a > 0 && b <= 0);
        if ((this.kind === "pendulum" || this.kind === "spring") && flip(prev[1], this.y[1])) (this.events.turns ||= []).push(this.t + h * (prev[1] / (prev[1] - this.y[1])));
        if (this.kind === "orbit" && flip(prev[1], this.y[1]) && this.t > 1e-6) (this.events.turns ||= []).push(this.t + h * (prev[1] / (prev[1] - this.y[1])));
        if (this.pr.stop?.(this.y, this.t + h, this.p)) {
          if (this.kind === "projectile") {   // yere iniş: doğrusal ara değerle tam anı bul
            const f = prev[1] / (prev[1] - this.y[1]);
            this.y = prev.map((v, k) => v + (this.y[k] - v) * f);
            this.t += h * f; this.done = true; this.events.land = { t: this.t, x: this.y[0] }; this.record(); return;
          }
          if (this.kind === "incline" && this.y[0] >= this.p.L) {   // rampanın sonu: ara değerle tam an
            const f = (this.p.L - prev[0]) / (this.y[0] - prev[0] || 1);
            this.events.end = { t: this.t + h * f, v: prev[1] + (this.y[1] - prev[1]) * f };
          }
          this.done = true;
        }
      }
      this.t += h;
    }
    this.record();
  }
  /** Simülasyondan ölçülen değerler (kapalı formülle karşılaştırma için). */
  measured() {
    const e = this.events, out = [];
    if (this.kind === "projectile") { if (e.land) out.push(["Uçuş süresi", e.land.t, "s"], ["Menzil", e.land.x, "m"]); if (e.apex) out.push(["En yüksek nokta", e.apex.y, "m"]); }
    if ((this.kind === "pendulum" || this.kind === "spring" || this.kind === "orbit") && e.turns?.length >= 2) {
      const ts = e.turns, per = (2 * (ts.at(-1) - ts[0])) / (ts.length - 1);
      out.push([this.kind === "spring" ? "Periyot" : this.kind === "orbit" ? "Periyot" : "Periyot (kesin)", per, this.kind === "orbit" ? "yıl" : "s"]);
    }
    if (this.kind === "incline" && e.end) out.push(["Aşağı varış süresi", e.end.t, "s"], ["Son hız", e.end.v, "m/s"]);
    if (this.kind === "collision" && this.hit) { const m = this.measure(); out.push(["Son hız 1", m.v1, "m/s"], ["Son hız 2", m.v2, "m/s"]); }
    return out;
  }
}

/** Başsız koşu (araçlar ve testler): sonuna kadar ya da tMax'a kadar. */
export function simulate(kind, params = {}, { tMax = 0, dt = 1 / 240 } = {}) {
  const s = new Sim(kind, params);
  const a = PRESETS[kind].analytic(s.p);
  const T = tMax || (kind === "orbit" ? 3.2 * (a.rows[0]?.[1] || 1) : kind === "pendulum" || kind === "spring" ? 4.2 * (a.rows[0]?.[1] || 1) : 120);
  while (!s.done && s.t < T) s.step(dt, 4);
  return { sim: s, analytic: a, measured: s.measured() };
}

const fmt = (v) => (!Number.isFinite(v) ? "—" : Math.abs(v) >= 1000 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(2) : v.toFixed(3));
export const fmtNum = fmt;

/** Tek satırlık özet (yapay zekâya geri dönen metin). */
export function describe(kind, params = {}) {
  const r = simulate(kind, params), pr = PRESETS[kind];
  const ps = pr.params.map((q) => `${q.label} ${r.sim.p[q.key]}${q.unit ? " " + q.unit : ""}`).join(", ");
  const an = r.analytic.rows.map(([l, v, u]) => `${l}: ${Number.isFinite(v) ? fmt(v) + (u ? " " + u : "") : u}`).join(" · ");
  const ms = r.measured.map(([l, v, u]) => `${l} ${fmt(v)} ${u}`).join(" · ");
  return `${pr.title} (${ps}) → ${an}${ms ? ` | simülasyonda ölçülen: ${ms}` : ""}${r.analytic.drag ? " (sürtünme/sönüm var: kapalı formül sürtünmesiz durumu verir)" : ""}`;
}
