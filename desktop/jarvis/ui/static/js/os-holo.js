// Jarvis OS hologramları: dönen altın tel kafes proje modeli (+ sese tepki veren renk patlaması)
// ve üst üste renkli halka göstergeler. Modeller panel-spec.js'teki özgün hazır şemalardır
// (drone, arazi aracı, robot kol, roket, çekirdek) ya da Jarvis'in son yaptığı 3D modelin tarifi.

import { wireModel, presetSpec } from "./panel-spec.js";

const TAU = Math.PI * 2;
const MONO = "ui-monospace, Consolas, monospace";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const HOLO_SHAPES = ["drone", "rover", "arm", "rocket", "core"];

function fit(c, cap = 2) {
  const dpr = Math.min(cap, devicePixelRatio || 1);
  const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { g: c.getContext("2d"), W: w, H: h, dpr };
}

/** Yükseklik aralığı (renk: altta kırmızı-turuncu, üstte altın). */
function yRange(m) {
  let lo = Infinity, hi = -Infinity;
  for (const l of m.lines) for (const v of l) { if (v[1] < lo) lo = v[1]; if (v[1] > hi) hi = v[1]; }
  return Number.isFinite(lo) ? [lo, hi] : [-1, 1];
}

/**
 * Altın hologram. ws.holoSpec (3D tarif) varsa onu, yoksa sırayla hazır modelleri gösterir.
 * ws.spectrum(n, t) ses spektrumu (0-1) verirse renk patlaması ona göre atar.
 */
export function holoModel(c, ws = {}, { cycle = 50, burst = true } = {}) {
  let key = "", m = null, born = 0, yr = [-1, 1], ver = -1;
  const load = (k) => {
    const src = k === "spec" ? ws.holoSpec : presetSpec(k);
    try { m = wireModel(src, { maxPoints: 9000 }); } catch { m = wireModel(presetSpec("drone"), { maxPoints: 9000 }); }
    key = k; ver = ws.holoSpecV || 0; born = performance.now(); yr = yRange(m);
    ws.onHolo?.(m.name);
  };
  const synth = (i, n, t) => 0.38 + 0.26 * Math.sin(i * 0.9 + t * 1.7) * Math.cos(i * 0.37 - t * 1.1) + 0.16 * Math.sin(t * 3 + i * 2.3);
  return (time) => {
    const now = performance.now();
    const k = ws.holoSpec ? "spec" : HOLO_SHAPES[Math.floor(now / 1000 / cycle) % HOLO_SHAPES.length];
    if (k !== key || (k === "spec" && ver !== (ws.holoSpecV || 0))) load(k);
    const { g, W, H, dpr } = fit(c);
    if (W < 30 || H < 30) return;
    g.clearRect(0, 0, W, H);
    const wide = burst && W / H > 1.02;
    const cx = W * (wide ? 0.4 : 0.5), cy = H * 0.47;
    const R = m.radius || 1, s = Math.min(W * (wide ? 0.33 : 0.4), H * 0.34) / R;
    const yaw = time * 0.32, pitch = -0.3 + Math.sin(time * 0.37) * 0.05;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const [c0, c1, c2] = m.center;
    const proj = (v) => {
      const x = v[0] - c0, y = v[1] - c1, z = v[2] - c2;
      const x1 = x * cyw - z * syw, z1 = x * syw + z * cyw;
      const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, q = 1 / (1 + z2 / (R * 6));
      return [cx + x1 * s * q, cy - y2 * s * q];
    };
    // 1) model: çizgiler açılışta sırayla belirir; yüksekliğe göre 6 renk kovası
    const grow = clamp((now - born) / 1800, 0, 1), nl = Math.ceil(m.lines.length * (1 - (1 - grow) ** 2));
    const B = 6, paths = Array.from({ length: B }, () => new Path2D()), span = yr[1] - yr[0] || 1;
    for (let i = 0; i < nl; i++) {
      const l = m.lines[i], b = clamp(Math.floor(((l[0][1] - yr[0]) / span) * B), 0, B - 1), P = paths[b];
      let p = proj(l[0]); P.moveTo(p[0], p[1]);
      for (let j = 1; j < l.length; j++) { p = proj(l[j]); P.lineTo(p[0], p[1]); }
    }
    g.save(); g.globalCompositeOperation = "lighter"; g.lineJoin = "round";
    for (let b = 0; b < B; b++) {
      const t = b / (B - 1), hue = 6 + t * 40, li = 50 + t * 12;
      g.strokeStyle = `hsla(${hue},100%,${li}%,.17)`; g.lineWidth = 3.4 * dpr; g.stroke(paths[b]);
      g.strokeStyle = `hsla(${hue},100%,${li + 16}%,.9)`; g.lineWidth = 1.05 * dpr; g.stroke(paths[b]);
    }
    g.restore();
    // 2) tarama bandı (yalnız modelin üstünde parlar)
    const top = cy - s * R * 1.0, bot = cy + s * R * 1.0, bandY = bot - ((time * 0.22) % 1) * (bot - top), bh = 16 * dpr;
    g.save(); g.globalCompositeOperation = "source-atop";
    const gr = g.createLinearGradient(0, bandY - bh, 0, bandY + bh);
    gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.5, "rgba(255,248,220,.8)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, bandY - bh, W, bh * 2);
    g.restore();
    // 3) projeksiyon tabanı + ışık hüzmesi
    const py = cy + s * R * 0.92, prx = s * R * 0.95, pry = prx * 0.2;
    const beam = g.createLinearGradient(0, py - s * R * 1.6, 0, py);
    beam.addColorStop(0, "rgba(140,220,255,0)"); beam.addColorStop(1, "rgba(140,220,255,.14)");
    g.fillStyle = beam; g.beginPath(); g.moveTo(cx - prx * 0.55, py); g.lineTo(cx - prx * 0.95, py - s * R * 1.6); g.lineTo(cx + prx * 0.95, py - s * R * 1.6); g.lineTo(cx + prx * 0.55, py); g.closePath(); g.fill();
    g.lineWidth = dpr;
    for (let i = 0; i < 3; i++) { g.strokeStyle = `rgba(150,225,255,${0.55 - i * 0.14})`; g.beginPath(); g.ellipse(cx, py + i * 5 * dpr, prx * (1 - i * 0.16), pry * (1 - i * 0.16), 0, 0, TAU); g.stroke(); }
    g.strokeStyle = "rgba(190,240,255,.7)";
    for (let t = 0; t < 36; t++) {
      const a = (t / 36) * TAU + time * 0.6, x = Math.cos(a), y = Math.sin(a);
      g.beginPath(); g.moveTo(cx + x * prx, py + y * pry); g.lineTo(cx + x * prx * 1.06, py + y * pry * 1.06 + (t % 3 ? 0 : 3 * dpr)); g.stroke();
    }
    // 4) parça etiketleri (çizgi + nokta), iki yana dağıtılır
    const fade = clamp((now - born - 1600) / 600, 0, 1);
    if (fade > 0) {
      const an = m.anchors.filter((a) => a.labeled).slice(0, 6), fs = Math.round(9.5 * dpr);
      g.font = `600 ${fs}px ${MONO}`; g.textBaseline = "middle";
      an.forEach((a, i) => {
        const [ax, ay] = proj(a.p), left = i % 2 === 0, row = Math.floor(i / 2);
        const lx = left ? W * 0.03 : wide ? W * 0.6 : W * 0.97, ly = H * (0.16 + row * 0.13);
        g.globalAlpha = fade;
        g.strokeStyle = "rgba(220,245,255,.55)"; g.beginPath(); g.moveTo(ax, ay); g.lineTo(lx + (left ? 90 : -90) * dpr * 0.5, ly); g.lineTo(lx, ly); g.stroke();
        g.fillStyle = `rgba(255,220,140,${0.6 + 0.4 * Math.sin(time * 4 + i)})`; g.beginPath(); g.arc(ax, ay, 2.4 * dpr, 0, TAU); g.fill();
        const txt = String(a.label || a.id).toLocaleUpperCase("tr").slice(0, 22);
        g.textAlign = left ? "left" : "right"; g.fillStyle = "rgba(240,250,255,.95)"; g.fillText(txt, lx, ly - fs * 0.62);
        if (a.note) { g.fillStyle = "rgba(160,220,255,.85)"; g.fillText(String(a.note).slice(0, 26), lx, ly + fs * 0.62); }
        g.globalAlpha = 1;
      });
      g.textAlign = "left";
    }
    // 5) renk patlaması (sese göre) + modelden ona uzanan işaret çizgisi
    if (wide) {
      const bx = W * 0.8, by = H * 0.56, base = Math.min(W, H), r0 = base * 0.035, len = base * 0.17, N = 64;
      const spec = ws.spectrum?.(N, time);
      g.strokeStyle = "rgba(235,248,255,.7)"; g.lineWidth = dpr; g.setLineDash([4 * dpr, 4 * dpr]);
      g.beginPath(); g.moveTo(cx + s * R * 0.55, cy - s * R * 0.08); g.lineTo(bx - r0 * 1.3, by); g.stroke(); g.setLineDash([]);
      g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round";
      for (let i = 0; i < N; i++) {
        const v = clamp(spec ? spec[i] : synth(i, N, time), 0.05, 1), a = (i / N) * TAU + time * 0.15;
        g.strokeStyle = `hsla(${((i / N) * 360 + time * 25) % 360},100%,62%,.9)`; g.lineWidth = 2.3 * dpr;
        g.beginPath(); g.moveTo(bx + Math.cos(a) * r0, by + Math.sin(a) * r0); g.lineTo(bx + Math.cos(a) * (r0 + v * len), by + Math.sin(a) * (r0 + v * len)); g.stroke();
      }
      const core = g.createRadialGradient(bx, by, 0, bx, by, r0 * 1.6);
      core.addColorStop(0, "rgba(255,255,255,.95)"); core.addColorStop(0.5, "rgba(255,120,220,.45)"); core.addColorStop(1, "rgba(255,120,220,0)");
      g.fillStyle = core; g.beginPath(); g.arc(bx, by, r0 * 1.6, 0, TAU); g.fill();
      g.restore();
    }
    // 6) yazılar
    g.font = `700 ${Math.round(11 * dpr)}px ${MONO}`; g.textBaseline = "top"; g.fillStyle = "rgba(255,226,150,.95)";
    g.fillText("◈ HOLOGRAM · " + String(m.name || "").toLocaleUpperCase("tr"), 10 * dpr, 8 * dpr);
    g.font = `${Math.round(9 * dpr)}px ${MONO}`; g.fillStyle = "rgba(200,235,255,.85)";
    g.fillText(`ÖLÇÜ ${m.size.join("×")} mm · ${m.parts} PARÇA · ${m.lines.length} ÇİZGİ`, 10 * dpr, 24 * dpr);
    g.textAlign = "right";
    g.fillText(`AÇI ${String(Math.round(((yaw * 180) / Math.PI) % 360)).padStart(3, "0")}° · EĞİM ${Math.round((pitch * 180) / Math.PI)}°`, W - 10 * dpr, H - 18 * dpr);
    g.textAlign = "left";
  };
}

/**
 * Üst üste renkli halka göstergeler (renk çarkı halkası + değer yayı + dönen çentikler).
 * gauges: [[ad, değer 0-100 | NaN, başlangıç tonu], ...]
 */
export function ringStack(g, W, H, dpr, gauges, time, born = 0) {
  const n = gauges.length || 1, r = Math.min(W * 0.33, (H / n) * 0.3);
  gauges.forEach(([name, v, hue0], k) => {
    const cx = W / 2, cy = (H * (k + 0.5)) / n - 7 * dpr;
    const unfold = clamp((performance.now() - born - k * 260) / 1300, 0, 1);
    const val = Number.isFinite(v) ? clamp(v, 0, 100) / 100 : 0, lw = r * 0.36, seg = 48;
    for (let s = 0; s < seg; s++) {
      const f = s / seg;
      if (f > unfold) break;
      const a0 = -Math.PI / 2 + f * TAU + 0.02, a1 = -Math.PI / 2 + ((s + 1) / seg) * TAU - 0.02, on = f < val * unfold;
      g.strokeStyle = `hsla(${(hue0 + f * 360) % 360},95%,${on ? 60 : 46}%,${on ? 0.96 : 0.3})`;
      g.lineWidth = on ? lw : lw * 0.7;
      g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
    }
    g.fillStyle = "rgba(4,16,48,.88)"; g.beginPath(); g.arc(cx, cy, Math.max(1, r - lw * 0.55), 0, TAU); g.fill();
    g.strokeStyle = "rgba(235,248,255,.85)"; g.lineWidth = 1.4 * dpr; g.beginPath(); g.arc(cx, cy, Math.max(1, r - lw * 0.64), 0, TAU); g.stroke();
    const sp = time * (0.5 + k * 0.2) * (k % 2 ? -1 : 1);
    g.strokeStyle = "rgba(200,235,255,.6)"; g.lineWidth = dpr;
    for (let t = 0; t < 24; t++) {
      const a = sp + (t / 24) * TAU, r1 = r + lw * 0.62, r2 = r1 + (t % 6 ? 3 : 7) * dpr;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); g.stroke();
    }
    g.textAlign = "center"; g.textBaseline = "alphabetic";
    g.fillStyle = "#fff"; g.font = `700 ${Math.max(9, Math.round(r * 0.42))}px ${MONO}`;
    g.fillText(Number.isFinite(v) ? String(Math.round(v)) : "--", cx, cy + r * 0.15);
    g.fillStyle = "rgba(195,232,255,.95)"; g.font = `600 ${Math.max(Math.round(8 * dpr), Math.round(r * 0.21))}px ${MONO}`;
    g.fillText(String(name), cx, cy + r + lw * 0.62 + 13 * dpr);
    g.textAlign = "left";
  });
}
