// Jarvis OS sahneleri: SES (kutulu tel küre + basamak çubuklar), BAĞLANTI (kablolarla bağlı pencere ağı, büyük araç
// etiketi, yıldız patlaması), İŞLEMLER (yelpaze eğrilerle akış şelalesi), TELEMETRİ ve pencereler arası kablolar.
// Özgün çizimdir. Gösterilen her ad, süre ve değer gerçek olaylardan gelir: ws.procs, ws.lines, ws.tele, ws.link.

import { canvasFitter, onPerf } from "./perf.js";
import { TAU, COND, MONO, INK, clamp, segBar } from "./os-draw.js";
import { threadBall, synthLevel } from "./film.js";
import { toolLabel } from "./os-director.js";

const up = (s) => String(s ?? "").toLocaleUpperCase("tr");
const secs = (ms) => (ms < 1000 ? Math.round(ms) + " ms" : ms < 60000 ? (ms / 1000).toFixed(1) + " s" : Math.floor(ms / 60000) + " dk " + Math.round((ms % 60000) / 1000) + " s");
const STATE = { idle: "HAZIR", listening: "DİNLİYOR", thinking: "DÜŞÜNÜYOR", speaking: "KONUŞUYOR", acting: "UYGULUYOR", error: "HATA", offline: "BAĞLANTI YOK" };
const bez = (a, b, c, d, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };

/** Kablo: uçlarında yelpaze bağlantı, içinde akan beyaz noktalar. f: çizilen oran, dir: yatay çıkış yönü. */
export function cable(g, x0, y0, x1, y1, dpr, { a = 0.6, f = 1, w = 1.1, time = 0, dots = 1, color = "224,238,242", sag = 0, vert = false, fan = true } = {}) {
  const d = Math.max(24 * dpr, (vert ? Math.abs(y1 - y0) : Math.abs(x1 - x0)) * 0.55), s = Math.sign(vert ? y1 - y0 : x1 - x0) || 1, P = vert ? [x0, x0, x1, x1, y0, y0 + d * s, y1 - d * s, y1] : [x0, x0 + d * s, x1 - d * s, x1, y0, y0 + sag, y1 + sag, y1], at = (t) => [bez(P[0], P[1], P[2], P[3], t), bez(P[4], P[5], P[6], P[7], t)];
  g.strokeStyle = `rgba(${color},${a})`; g.lineWidth = w * dpr; g.beginPath(); g.moveTo(x0, y0);
  if (f >= 1) g.bezierCurveTo(P[1], P[5], P[2], P[6], x1, y1); else for (let i = 1; i <= 28 * f; i++) g.lineTo(...at(i / 28));
  g.stroke();
  if (fan) { g.lineWidth = dpr * 0.8; g.beginPath(); for (const [x, y, k] of f >= 1 ? [[x0, y0, s], [x1, y1, -s]] : [[x0, y0, s]]) for (let i = -2; i <= 2; i++) { g.moveTo(x, y); if (vert) g.quadraticCurveTo(x + i * 2 * dpr, y + 4 * k * dpr, x + i * 4.5 * dpr, y + 7 * k * dpr); else g.quadraticCurveTo(x + 4 * k * dpr, y + i * 2 * dpr, x + 7 * k * dpr, y + i * 4.5 * dpr); } g.stroke(); }
  g.fillStyle = `rgba(255,255,255,${Math.min(1, a + 0.25)})`;
  for (let i = 0; i < dots; i++) { const t = (time * 0.5 + i / dots) % 1; if (t > f) continue; const [x, y] = at(t); g.beginPath(); g.arc(x, y, (1.5 + w * 0.5) * dpr, 0, TAU); g.fill(); }
}

/** Mini pencere: petrol başlık + gerçek satırlar. */
function mini(g, x, y, w, h, dpr, { title, tag = "", lines = [], hot = 0, bad = false, a = 1, f = null, time = 0 }) {
  const hh = clamp(h * 0.22, 11 * dpr, 16 * dpr); g.save(); g.globalAlpha = a; g.fillStyle = "rgba(6,12,17,.96)"; g.fillRect(x, y, w, h); g.fillStyle = bad ? "rgba(120,38,34,.95)" : `rgba(${Math.round(24 + hot * 38)},${Math.round(66 + hot * 62)},${Math.round(82 + hot * 62)},.96)`; g.fillRect(x, y, w, hh);
  g.strokeStyle = hot > 0.4 ? "rgba(232,244,247,.95)" : `rgba(${INK.teal},.55)`; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.textBaseline = "middle"; g.fillStyle = "#f2f9fb"; g.font = `700 ${Math.round(hh * 0.66)}px ${COND}`; g.textAlign = "right"; const tw = tag ? g.measureText(tag).width * 0.9 + 8 * dpr : 0; if (tag) { g.font = `600 ${Math.round(hh * 0.58)}px ${COND}`; g.fillText(tag, x + w - 4 * dpr, y + hh / 2 + dpr * 0.5); g.font = `700 ${Math.round(hh * 0.66)}px ${COND}`; } g.textAlign = "left"; g.fillText(title, x + 4 * dpr, y + hh / 2 + dpr * 0.5, w - 8 * dpr - tw);
  g.textBaseline = "alphabetic"; const fs = clamp(hh * 0.62, 7.5 * dpr, 10 * dpr), lh = fs * 1.3, n = Math.max(1, Math.floor((h - hh - 4 * dpr) / lh)), cw = fs * 0.602; g.font = `${fs}px ${MONO}`; g.fillStyle = "rgba(168,192,198,.95)";
  lines.slice(0, n).forEach((l, i) => g.fillText(String(l).slice(0, Math.floor((w - 8 * dpr) / cw)), x + 4 * dpr, y + hh + lh * (i + 0.9)));
  g.restore(); if (f !== undefined) segBar(g, x, y + h - 3 * dpr, w, 2.4 * dpr, f, time, { dpr });
}
const wrap = (s, n) => { const o = []; let l = ""; for (const w of String(s || "").split(/\s+/)) { if ((l + " " + w).trim().length > n) { if (l) o.push(l); l = w.slice(0, n); } else l = (l + " " + w).trim(); } if (l) o.push(l); return o; };

// ------------------------------------------------------------------- SES
/** Kutulu tel küre + ses tayfı basamakları + gerçek konuşma ayrıntıları. */
export function voiceScene(c, ws) {
  const fit = canvasFitter(c), ball = threadBall(620); onPerf((l, p) => ball.build(860 * p.particles)); const hold = new Float32Array(40);
  return (time, dt) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 40 || H < 40) return;
    const st = ws.state, spec = ws.spectrum(64, time), low = Math.min(H * 0.24, 92 * dpr), bh = H - low - 6 * dpr, bx = 4 * dpr, bw = W - 8 * dpr;
    g.fillStyle = "#020406"; g.fillRect(bx, 2 * dpr, bw, bh); g.strokeStyle = "rgba(190,206,210,.5)"; g.lineWidth = dpr; g.strokeRect(bx + 0.5, 2 * dpr + 0.5, bw - 1, bh - 1);
    let lv = 0; if (spec) for (const v of spec) lv += v / spec.length; const cx = W / 2, cy = 2 * dpr + bh / 2, R = Math.min(bw, bh) * 0.35;
    ball.draw(g, cx, cy, R, dpr, time, dt, { mode: st, level: Math.max(clamp(lv * 2.2, 0, 1), synthLevel(st, time) * 0.5), spec });
    // köşe nişanları + yan ölçek (gerçek ses düzeyi)
    g.strokeStyle = "rgba(226,240,244,.85)"; g.beginPath(); for (const [x, y, sx, sy] of [[bx, 2 * dpr, 1, 1], [bx + bw, 2 * dpr, -1, 1], [bx, 2 * dpr + bh, 1, -1], [bx + bw, 2 * dpr + bh, -1, -1]]) { g.moveTo(x, y + 9 * dpr * sy); g.lineTo(x, y); g.lineTo(x + 9 * dpr * sx, y); } g.stroke();
    const n = Math.floor((bh - 16 * dpr) / (5 * dpr)), on = Math.round(clamp(lv * 2.4, 0, 1) * n); for (let i = 0; i < n; i++) { g.fillStyle = i < on ? "rgba(238,247,249,.95)" : "rgba(60,112,126,.5)"; g.fillRect(bx + bw - 9 * dpr, 2 * dpr + bh - 9 * dpr - i * 5 * dpr, 4.5 * dpr, 3 * dpr); }
    g.font = `700 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "rgba(236,246,249,.95)"; g.fillText(ws.live ? "CANLI" : "SES", bx + 7 * dpr, 15 * dpr); g.fillStyle = "rgba(127,190,202,.95)"; g.font = `600 ${Math.round(9 * dpr)}px ${COND}`; if (ws.live) g.fillText("SÜREKLİ DİNLEME", bx + 7 * dpr, 26 * dpr);
    // basamak çubuklar: tayfın kademeli sütunları, tepeler yavaş iner
    const y0 = H - 3 * dpr, m = hold.length, sw = (W - 8 * dpr) / m, sh = 4.2 * dpr, rows = Math.max(3, Math.floor((low - 6 * dpr) / sh));
    for (let i = 0; i < m; i++) {
      const v = spec ? spec[Math.floor((i / m) * spec.length)] : 0; hold[i] = Math.max(v, hold[i] - dt * 0.7); const k = Math.max(1, Math.round(clamp(v * 1.5, 0, 1) * rows)), pk = Math.round(clamp(hold[i] * 1.5, 0, 1) * rows), x = bx + i * sw;
      g.fillStyle = "rgba(41,100,118,.9)"; for (let r = 0; r < k - 1; r++) g.fillRect(x, y0 - (r + 1) * sh, sw - 1.4 * dpr, sh - 1.3 * dpr); g.fillStyle = "rgba(238,247,249,.95)"; g.fillRect(x, y0 - k * sh, sw - 1.4 * dpr, sh - 1.3 * dpr); if (pk > k) { g.fillStyle = "rgba(188,214,220,.55)"; g.fillRect(x, y0 - pk * sh, sw - 1.4 * dpr, dpr); }
    }
  };
}

// --------------------------------------------------------------- BAĞLANTI
/** Pencere ağı: solda ses, beyin, cihaz; sağda son araçlar; ortada Jarvis ve çalışan aracın büyük etiketi. */
export function linkNet(c, ws) {
  const fit = canvasFitter(c), heat = new Map(); let big = "", bigT = 0;
  return (time, dt) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return;
    const now = performance.now(), L = ws.link || {}, act = ws.procs.filter((p) => !p.t1).at(-1), last = act || ws.procs.at(-1), recent = ws.procs.slice(-4).reverse(), busy = ws.state === "thinking" || ws.state === "acting";
    const foot = clamp(H * 0.24, 62 * dpr, 104 * dpr), gh = H - foot, lw = W * 0.33, rw = W * 0.35, hx = lw + (W - lw - rw) / 2, hy = gh * 0.5;
    // yıldız patlaması: her ışın bir araç çağrısı, boyu gerçek süresi
    const rays = ws.procs.slice(-40), R = Math.min(W - lw - rw, gh) * 0.62; g.lineWidth = dpr;
    for (let i = 0; i < 40; i++) { const p = rays[i], ms = p ? (p.t1 || now) - p.t0 : 0, a = (i / 40) * TAU - Math.PI / 2, r1 = p ? R * (0.42 + 0.58 * clamp(Math.log10(Math.max(10, ms)) / 5, 0, 1)) : R * 0.3; g.strokeStyle = p ? (p.ok === false ? "rgba(214,66,52,.8)" : `rgba(200,226,232,${!p.t1 ? 0.95 : 0.42})`) : "rgba(117,164,173,.16)"; g.beginPath(); g.moveTo(hx + Math.cos(a) * R * 0.24, hy + Math.sin(a) * R * 0.24); g.lineTo(hx + Math.cos(a) * r1, hy + Math.sin(a) * r1); g.stroke(); if (p && !p.t1) { g.fillStyle = "#fff"; g.beginPath(); g.arc(hx + Math.cos(a) * r1, hy + Math.sin(a) * r1, 2 * dpr, 0, TAU); g.fill(); } }
    const cards = [["SES", STATE[ws.state] || up(ws.state), wrap(ws.lastSay ? "“" + ws.lastSay + "”" : "“Hey Jarvis” deyin ya da yazın", 20), ws.state === "listening" || ws.state === "speaking"], ["BEYİN", L.ms ? secs(L.ms) : "", [L.brain || "—", L.model || "", ...(busy ? ["yanıt bekleniyor…"] : [])].filter(Boolean), ws.state === "thinking"], [up(L.where || "BU CİHAZ"), L.live ? "CANLI" : "", [L.host || location.host || "yerel", L.version ? "sürüm " + L.version : ""].filter(Boolean), false]];
    const ch = (gh - 24 * dpr) / 3, bh = Math.min(ch * 0.86, 78 * dpr);
    cards.forEach(([t, tag, lines, on], i) => { const h = heat.get(t) || 0, k = h + ((on ? 1 : 0.1) - h) * Math.min(1, dt * 4); heat.set(t, k); const y = 12 * dpr + ch * i + (ch - bh) / 2; cable(g, lw - 4 * dpr, y + bh / 2, hx - R * 0.24, hy + (i - 1) * 7 * dpr, dpr, { a: 0.35 + k * 0.6, w: 1 + k * 0.8, time: time * (1 + k), dots: on ? 3 : 1 }); mini(g, 4 * dpr, y, lw - 12 * dpr, bh, dpr, { title: t, tag, lines, hot: k, f: on ? null : 0.12, time }); });
    const rx = W - rw + 8 * dpr, list = recent.length ? recent : (ws.bench?.list || []).slice(0, 4).map((p) => ({ prj: p }));
    list.forEach((p, i) => {
      const n = Math.max(3, list.length), rh = (gh - 24 * dpr) / n, h = Math.min(rh * 0.86, 66 * dpr), y = 12 * dpr + rh * i + (rh - h) / 2, run = !p.prj && !p.t1, age = p.t0 ? (now - p.t0) / 1000 : 9;
      cable(g, hx + R * 0.24, hy + (i - (n - 1) / 2) * 6 * dpr, rx, y + h / 2, dpr, { a: run ? 0.95 : 0.4, w: run ? 2 : 1, f: clamp(age / 0.45, 0, 1), time: time * (run ? 2 : 0.8), dots: run ? 4 : 1, color: p.ok === false ? "226,110,98" : "224,238,242" });
      if (p.prj) mini(g, rx, y, rw - 12 * dpr, h, dpr, { title: up(p.prj.name), tag: "PROJE", lines: [(p.prj.files || []).length + " dosya", p.prj.description || ""], f: 1, time });
      else mini(g, rx, y, rw - 12 * dpr, h, dpr, { title: toolLabel(p.name), tag: secs((p.t1 || now) - p.t0), lines: wrap(run ? p.info || p.name : p.out || p.info || "tamam", 22), hot: run ? 1 : clamp(1 - (now - p.t1) / 2500, 0, 1) * 0.8, bad: p.ok === false, a: clamp(age / 0.3, 0, 1), f: run ? null : 1, time });
    });
    // merkez düğüm
    const pr = R * 0.22 * (1 + (busy ? 0.06 * Math.sin(time * 9) : 0)); g.fillStyle = "rgba(6,14,19,.98)"; g.beginPath(); g.arc(hx, hy, pr, 0, TAU); g.fill(); g.strokeStyle = "rgba(236,247,250,.95)"; g.lineWidth = 1.6 * dpr; g.stroke(); g.strokeStyle = "rgba(117,164,173,.8)"; g.lineWidth = dpr; g.beginPath(); g.arc(hx, hy, pr * 1.25, time, time + 4.1); g.stroke(); g.fillStyle = "#fff"; g.font = `700 ${Math.round(clamp(pr * 0.42, 7 * dpr, 13 * dpr))}px ${COND}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("JARVIS", hx, hy + dpr); g.textBaseline = "alphabetic"; g.textAlign = "left";
    // büyük etiket: çalışan (ya da son) araç
    const name = act ? toolLabel(act.name) : busy ? "DÜŞÜNÜYOR" : ws.state === "listening" ? "DİNLİYOR" : ws.state === "speaking" ? "KONUŞUYOR" : last ? toolLabel(last.name) : "JARVIS HAZIR"; if (name !== big) { big = name; bigT = time; }
    const y = gh, sh = 15 * dpr, bad = last?.ok === false && !act && !busy; g.fillStyle = "rgba(20,58,72,.98)"; g.fillRect(0, y, W, sh); g.fillStyle = "rgba(188,224,230,.9)"; g.fillRect(0, y, W, dpr); g.font = `700 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillStyle = "#eaf6f8"; g.fillText("BAĞLANTI", 7 * dpr, y + 11 * dpr); g.textAlign = "right"; g.fillStyle = bad ? "#ff8a7c" : "rgba(200,230,236,.95)"; g.fillText(act ? "SÜRÜYOR · " + secs(now - act.t0) : bad ? "HATA" : last ? "TAMAM · " + secs((last.t1 || now) - last.t0) : `${ws.wins?.size || 0} PENCERE`, W - 7 * dpr, y + 11 * dpr); g.textAlign = "left";
    g.fillStyle = "#010203"; g.fillRect(0, y + sh, W, foot - sh - 11 * dpr); const shown = big.slice(0, Math.ceil((time - bigT) * 26)); let fs = Math.min((foot - sh - 11 * dpr) * 0.6, 40 * dpr); g.font = `600 ${Math.round(fs)}px ${COND}`; const tw = g.measureText(big).width; if (tw > W - 24 * dpr) { fs *= (W - 24 * dpr) / tw; g.font = `600 ${Math.round(fs)}px ${COND}`; } g.fillStyle = bad ? "#ff9d90" : "#eef6f8"; g.textBaseline = "middle"; g.fillText(shown, 11 * dpr, y + sh + (foot - sh - 11 * dpr) / 2 + dpr); g.textBaseline = "alphabetic";
    segBar(g, 0, H - 9 * dpr, W, 7 * dpr, act || busy ? (ws.planF ?? null) : 1, time, { label: act || busy ? "İŞLENİYOR" : "HAZIR", dpr, color: bad ? "214,90,76" : undefined });
  };
}

// --------------------------------------------------------------- İŞLEMLER
/** Akış şelalesi: araç çağrıları zamanda kademeli çubuklar; tek noktadan yelpaze gibi çıkan eğriler başlangıçlarına gider. */
export function flowBoard(c, ws) {
  const fit = canvasFitter(c);
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return;
    const now = performance.now(), foot = 9 * dpr, top = 15 * dpr, rows = Math.max(3, Math.floor((H - top - foot - 4 * dpr) / (15 * dpr))), list = ws.procs.slice(-rows), lab = clamp(W * 0.3, 80 * dpr, 150 * dpr), x0 = lab + W * 0.12, x1 = W - 8 * dpr, rh = Math.min(19 * dpr, (H - top - foot - 4 * dpr) / Math.max(rows, 1)), live = list.some((p) => !p.t1), end = live || !list.length ? now : Math.max(...list.map((p) => p.t1)) + 400, start = list.length ? Math.min(...list.map((p) => p.t0)) : now - 60000, span = Math.max(4000, (end - start) * 1.04), X = (t) => x1 - ((end - t) / span) * (x1 - x0);
    g.font = `600 ${Math.round(8 * dpr)}px ${MONO}`; g.lineWidth = 1; for (let k = 0; k <= 6; k++) { const x = x0 + ((x1 - x0) * k) / 6; g.strokeStyle = "rgba(117,164,173,.16)"; g.beginPath(); g.moveTo(x, top); g.lineTo(x, H - foot - 3 * dpr); g.stroke(); g.fillStyle = "rgba(150,186,194,.75)"; g.textAlign = k === 6 ? "right" : "center"; g.fillText(k === 6 ? (live ? "ŞİMDİ" : "SON") : "-" + secs((span * (6 - k)) / 6).replace(" ", ""), x, 9 * dpr); } g.textAlign = "left";
    if (!list.length) {   // iş yokken: son iki dakikanın gerçek olay yoğunluğu
      const n = 48, h = new Array(n).fill(0), t = Date.now(); for (const l of ws.lines) { const k = n - 1 - Math.floor((t - l[3]) / 2500); if (k >= 0) h[k]++; } const m = Math.max(3, ...h), bw = (x1 - 8 * dpr) / n, y0 = H - foot - 4 * dpr; h.forEach((v, i) => { const s = Math.max(1, Math.round((v / m) * 9)); g.fillStyle = v ? "rgba(236,246,249,.92)" : "rgba(41,100,118,.75)"; for (let r = 0; r < s; r++) g.fillRect(8 * dpr + i * bw, y0 - (r + 1) * ((y0 - top) / 9.5), bw - 2 * dpr, (y0 - top) / 9.5 - 1.6 * dpr); });
      g.font = `700 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "rgba(226,240,244,.9)"; g.fillText("BEKLEMEDE · OLAY YOĞUNLUĞU", 8 * dpr, top + 9 * dpr); segBar(g, 0, H - foot, W, 7 * dpr, 1, time, { dpr, label: "HAZIR" }); return;
    }
    const hy = top + (list.length * rh) / 2;
    list.forEach((p, i) => {
      const y = top + i * rh, run = !p.t1, a = X(p.t0), b = Math.max(a + 4 * dpr, X(p.t1 || now)), cy = y + rh / 2, bad = p.ok === false;
      g.strokeStyle = run ? "rgba(240,248,250,.95)" : "rgba(160,190,198,.42)"; g.lineWidth = (run ? 1.5 : 0.9) * dpr; g.beginPath(); g.moveTo(lab, hy); g.bezierCurveTo(lab + (a - lab) * 0.55, hy, lab + (a - lab) * 0.4, cy, a, cy); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(a, cy, 1.9 * dpr, 0, TAU); g.fill();
      g.fillStyle = bad ? "rgba(214,66,52,.9)" : run ? "rgba(240,248,250,.95)" : "rgba(150,190,200,.85)"; g.fillRect(a, y + rh * 0.24, b - a, rh * 0.52); g.fillStyle = "rgba(20,52,66,.9)"; for (let x = a + 6 * dpr; x < b - 2 * dpr; x += 6 * dpr) g.fillRect(x, y + rh * 0.24, dpr, rh * 0.52);
      g.font = `700 ${Math.round(clamp(rh * 0.6, 8 * dpr, 10.5 * dpr))}px ${COND}`; g.fillStyle = run ? "#fff" : bad ? "#ff9d90" : "rgba(206,224,229,.92)"; g.fillText(toolLabel(p.name), 7 * dpr, cy + rh * 0.2, lab - 16 * dpr); const tx = secs((p.t1 || now) - p.t0); g.font = `600 ${Math.round(8 * dpr)}px ${MONO}`; g.fillStyle = "rgba(170,204,212,.95)"; if (b + 44 * dpr < x1) g.fillText(tx, b + 5 * dpr, cy + 3 * dpr); else { g.textAlign = "right"; g.fillText(tx, a - 5 * dpr, cy + 3 * dpr); g.textAlign = "left"; }
    });
    g.fillStyle = "#fff"; g.beginPath(); g.arc(lab, hy, 3.2 * dpr, 0, TAU); g.fill(); segBar(g, 0, H - foot, W, 7 * dpr, live ? (ws.planF ?? null) : 1, time, { dpr, label: live ? "SÜRÜYOR" : "TAMAM" });
  };
}

// -------------------------------------------------------------- TELEMETRİ
/** Gerçek ölçümler: büyük değer + basamaklı geçmiş çubukları. */
export function vitals(c, ws) {
  const fit = canvasFitter(c);
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return;
    const L = ws.ltele, T = ws.tele, rows = T.cpu.length ? [["İŞLEMCİ", T.cpu], ["BELLEK", T.ram], ...(T.x.length ? [[T.xName || "SİSTEM", T.x]] : [])] : [["AKICILIK", L.fpsH], [L.memName, L.memH]], rh = H / rows.length;
    rows.forEach(([n, d], i) => {
      const y = i * rh + 3 * dpr, h = rh - 8 * dpr, v = d.at(-1), lw = clamp(W * 0.24, 62 * dpr, 110 * dpr), bw = 5 * dpr, k = Math.floor((W - lw - 12 * dpr) / bw), s = Math.max(4, Math.floor(h / (6 * dpr)));
      g.fillStyle = "rgba(14,30,40,.9)"; g.fillRect(4 * dpr, y, lw - 6 * dpr, h); g.fillStyle = "rgba(150,196,206,.95)"; g.font = `700 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillText(n, 10 * dpr, y + 13 * dpr); g.fillStyle = v > 85 ? "#ffb070" : "#f2f9fb"; g.font = `600 ${Math.round(clamp(h * 0.42, 14 * dpr, 34 * dpr))}px ${COND}`; g.fillText(Number.isFinite(v) ? "%" + Math.round(v) : "—", 10 * dpr, y + h - 8 * dpr);
      const vals = d.slice(-k); for (let q = 0; q < k; q++) { const val = vals[vals.length - k + q], on = Number.isFinite(val) ? Math.max(1, Math.round((val / 100) * s)) : 0, x = lw + 4 * dpr + q * bw; for (let r = 0; r < s; r++) { g.fillStyle = r === on - 1 ? "rgba(240,248,250,.95)" : r < on ? (val > 85 ? "rgba(214,120,60,.9)" : "rgba(49,112,129,.95)") : "rgba(41,80,94,.2)"; g.fillRect(x, y + h - (r + 1) * (h / s), bw - 1.5 * dpr, h / s - 1.5 * dpr); } }
      g.strokeStyle = `rgba(${INK.teal},.3)`; g.lineWidth = dpr; g.strokeRect(4 * dpr + 0.5, y + 0.5, W - 9 * dpr, h - 1);
    });
  };
}

// ----------------------------------------------------- pencereler arası kablolar
/**
 * Pencerelerin üstünde, yalnız iş olurken görünen kablolar: aracı çağıran pencereden sonucun açıldığı pencereye.
 * ws.cable(from, to, { ms, label }) ile eklenir. Kablo yokken tuval boş kalır ve hiç çizilmez.
 */
export function cableLayer(c, ws) {
  const fit = canvasFitter(c, 1.5), list = []; let dirty = false;
  ws.cable = (from, to, { ms = 2600, ok = true } = {}) => { if (from !== to && list.length < 7 && ws.wins.has(to)) list.push({ from, to, t0: performance.now(), ms, ok }); };
  const rect = (id) => { const w = ws.wins.get(id), e = w?.el; if (!e || w.hidden || !ws.onDesk(w)) return null; return [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]; };
  return (time) => {
    if (!list.length) { if (dirty) { const { g, W, H } = fit(); g.clearRect(0, 0, W, H); dirty = false; } return; }
    const { g, W, H, dpr } = fit(), now = performance.now(); g.clearRect(0, 0, W, H); dirty = true;
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i], t = (now - q.t0) / q.ms; if (t >= 1) { list.splice(i, 1); continue; } const A = rect(q.from), B = rect(q.to); if (!A || !B) continue;
      const right = B[0] + B[2] / 2 > A[0] + A[2] / 2, over = Math.min(A[0] + A[2], B[0] + B[2]) - Math.max(A[0], B[0]) > Math.min(A[2], B[2]) * 0.5, down = B[1] + B[3] / 2 > A[1] + A[3] / 2;
      const p = over ? [A[0] + A[2] * 0.5, down ? A[1] + A[3] - 12 : A[1] + 12, B[0] + B[2] * 0.5, down ? B[1] + 12 : B[1] + B[3] - 12] : [right ? A[0] + A[2] - 12 : A[0] + 12, A[1] + A[3] * 0.4, right ? B[0] + 12 : B[0] + B[2] - 12, B[1] + B[3] * 0.4];
      cable(g, ...p.map((v) => v * dpr), dpr, { a: 0.92 * clamp((1 - t) * 4, 0, 1), f: clamp(t * 5, 0, 1), w: 1.7, dots: 3, time: time * 1.8, vert: over, color: q.ok ? "240,248,250" : "240,120,106" });
    }
  };
}

/** Durağan zemin: siyaha yakın yüzey, soluk petrol bloklar, ince ızgara ve kenar cetveli. Yalnız boyut değişince çizilir. */
export function ground(g, W, H) {
  g.fillStyle = "#0a0f14"; g.fillRect(0, 0, W, H); const b = g.createRadialGradient(W * 0.45, H * 0.4, 0, W * 0.45, H * 0.4, Math.max(W, H) * 0.7); b.addColorStop(0, "rgba(24,52,66,.55)"); b.addColorStop(1, "rgba(8,12,16,0)"); g.fillStyle = b; g.fillRect(0, 0, W, H);
  for (const [x, y, w, h, a] of [[0.28, 0.12, 0.3, 0.2, 0.35], [0.62, 0.55, 0.36, 0.3, 0.3], [0.02, 0.6, 0.24, 0.34, 0.25]]) { g.fillStyle = `rgba(18,45,64,${a})`; g.fillRect(W * x, H * y, W * w, H * h); }
  g.lineWidth = 1; for (const [s, a] of [[24, 0.03], [120, 0.06]]) { g.strokeStyle = `rgba(${INK.teal},${a})`; g.beginPath(); for (let x = 0.5; x < W; x += s) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = 0.5; y < H; y += s) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke(); }
  g.strokeStyle = `rgba(${INK.teal},.35)`; g.beginPath(); for (let y = 60; y < H; y += 10) { const l = (y / 10) % 5 ? 4 : 9; g.moveTo(W, y); g.lineTo(W - l, y); g.moveTo(0, y); g.lineTo(l, y); } g.stroke();
}

// ------------------------------------------------------------- YETENEKLER
const CATS = [
  ["PC", /^(act|look|find_elements|press_keys|keyboard|type_text|screen|save_screenshot|open_app|close_app|list_windows|window_action|installed_apps|workspace|open_url)/], ["KOD", /^(run_|code|write_file|read_file|save_file|edit_file|list_|search_files|create_project|git$|install_|open_in)/],
  ["DEVRE", /^(arduino|serial|simulate|micropython)/], ["PI", /^pi_/], ["3D", /^(design_3d|make_3d|open_3d)/], ["WEB", /^(web|read_url|fetch_url|browser)/], ["YOL", /^(find_places|show_map|get_directions|start_nav|where_am|weather)/], ["OYUN", /^game/], ["MEDYA", /^(camera|ad_|show_media)/],
  ["EKRAN", /^(show_panel|close_panel|os_control|show_plan|update_plan|load_tools)/], ["HAFIZA", /^(remember|recall|forget|conversation|home_profile)/], ["SİSTEM", /./],
];
/** Yetenek haritası: merkezden kümelere, kümelerden bu oturumda gerçekten kullanılan araçlara (sayılarıyla) giden ışınlar. */
export function neural(c, ws) {
  const fit = canvasFitter(c), S = CATS.map(([name]) => ({ name, heat: 0, tools: new Map() })), of = (t) => S[CATS.findIndex(([, re]) => re.test(t))] || S.at(-1);
  ws.nodes = { fire(t) { const n = of(t), k = n.tools.get(t) || { n: 0, ok: true }; k.n++; k.heat = 1; n.heat = 1; n.tools.set(t, k); }, done(t, ok) { const k = of(t).tools.get(t); if (k) k.ok = ok; } };
  return (time, dt) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 80 || H < 60) return; const cx = W * 0.5, cy = H * 0.52, R = Math.min(W * 0.36, H * 0.4), total = S.reduce((a, n) => a + [...n.tools.values()].reduce((x, k) => x + k.n, 0), 0), wide = W > H;
    g.strokeStyle = "rgba(117,164,173,.22)"; g.lineWidth = dpr; for (const k of [0.55, 1]) { g.beginPath(); g.ellipse(cx, cy, R * k * (wide ? 1.5 : 1), R * k, 0, 0, TAU); g.stroke(); }
    S.forEach((n, i) => {
      n.heat = Math.max(0, n.heat - dt * 0.3); const a = (i / S.length) * TAU - Math.PI / 2, kx = wide ? 1.5 : 1, x = cx + Math.cos(a) * R * 0.72 * kx, y = cy + Math.sin(a) * R * 0.72, used = n.tools.size > 0;
      cable(g, cx, cy, x, y, dpr, { a: 0.16 + n.heat * 0.75 + (used ? 0.2 : 0), w: 0.9 + n.heat, time, dots: n.heat > 0.05 ? 3 : used ? 1 : 0, fan: false });
      const L = [...n.tools].slice(-4); L.forEach(([t, k], j) => { k.heat = Math.max(0, (k.heat || 0) - dt * 0.4); const b = a + (j - (L.length - 1) / 2) * 0.17, tx = cx + Math.cos(b) * R * 1.12 * kx, ty = cy + Math.sin(b) * R * 1.12; g.strokeStyle = k.ok ? `rgba(188,205,206,${0.35 + k.heat * 0.6})` : "rgba(214,66,52,.8)"; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(tx, ty, 1.8 * dpr, 0, TAU); g.fill(); g.font = `600 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(200,224,230,.95)"; g.textAlign = Math.cos(b) < -0.2 ? "right" : Math.cos(b) > 0.2 ? "left" : "center"; g.fillText(`${toolLabel(t)} ×${k.n}`, tx + Math.cos(b) * 5 * dpr, ty + (Math.sin(b) > 0.3 ? 10 : Math.sin(b) < -0.3 ? -5 : 3) * dpr); });
      g.font = `700 ${Math.round(9 * dpr)}px ${COND}`; const tw = g.measureText(n.name).width + 10 * dpr; g.fillStyle = used ? `rgba(${Math.round(24 + n.heat * 50)},${Math.round(82 + n.heat * 60)},${Math.round(98 + n.heat * 60)},.98)` : "rgba(16,34,44,.96)"; g.fillRect(x - tw / 2, y - 7 * dpr, tw, 14 * dpr); g.strokeStyle = used ? "rgba(214,236,240,.8)" : "rgba(117,164,173,.35)"; g.strokeRect(x - tw / 2, y - 7 * dpr, tw, 14 * dpr); g.textAlign = "center"; g.fillStyle = used ? "#fff" : "rgba(150,180,188,.9)"; g.fillText(n.name, x, y + 3.4 * dpr);
    });
    g.fillStyle = "rgba(6,14,19,.98)"; g.beginPath(); g.arc(cx, cy, 17 * dpr, 0, TAU); g.fill(); g.strokeStyle = "rgba(236,247,250,.95)"; g.lineWidth = 1.5 * dpr; g.stroke(); g.fillStyle = "#fff"; g.font = `700 ${Math.round(12 * dpr)}px ${COND}`; g.textAlign = "center"; g.fillText(String(total), cx, cy + 2 * dpr); g.font = `600 ${Math.round(6.5 * dpr)}px ${COND}`; g.fillText("ÇAĞRI", cx, cy + 9 * dpr); g.textAlign = "left";
  };
}
