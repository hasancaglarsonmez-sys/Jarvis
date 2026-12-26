// Jarvis OS sahneleri: SES (kutulu tel küre + basamak çubuklar), BAĞLANTI (kablolarla bağlı pencere ağı, büyük araç
// etiketi, yıldız patlaması), İŞLEMLER (yelpaze eğrilerle akış şelalesi), TELEMETRİ ve pencereler arası kablolar.
// Özgün çizimdir. Gösterilen her ad, süre ve değer gerçek olaylardan gelir: ws.procs, ws.lines, ws.tele, ws.link.

import { canvasFitter, onPerf } from "./perf.js";
import { TAU, COND, MONO, INK, clamp, segBar, plate, plug, whiteBar } from "./os-draw.js";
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

/** Mini pencere: petrol başlık, yarı saydam mavi gövde + gerçek satırlar (img: sağda küçük proje çizimi). */
function mini(g, x, y, w, h, dpr, { title, tag = "", lines = [], hot = 0, bad = false, a = 1, f = null, time = 0, img = null }) {
  const hh = clamp(h * 0.22, 11 * dpr, 15 * dpr); g.save(); g.globalAlpha = a; g.fillStyle = "rgba(6,14,21,.72)"; g.fillRect(x, y, w, h); g.fillStyle = `rgba(${34 + Math.round(hot * 20)},${88 + Math.round(hot * 40)},${140 + Math.round(hot * 30)},.34)`; g.fillRect(x, y + hh, w, h - hh); g.fillStyle = "rgba(70,140,190,.2)"; g.fillRect(x, y + h * 0.62, w, h * 0.24);
  g.fillStyle = bad ? "rgba(120,38,34,.92)" : `rgba(${Math.round(24 + hot * 46)},${Math.round(66 + hot * 74)},${Math.round(82 + hot * 74)},.88)`; g.fillRect(x, y, w, hh); g.strokeStyle = hot > 0.4 ? "rgba(232,244,247,.95)" : `rgba(${INK.teal},.6)`; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); g.fillStyle = "rgba(236,246,249,.9)"; for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) g.fillRect(cx - 1.2 * dpr, cy - 1.2 * dpr, 2.4 * dpr, 2.4 * dpr);
  g.beginPath(); g.rect(x, y, w, h); g.clip(); if (img) g.drawImage(img, x + w - img.width - 2 * dpr, y + hh + 1 * dpr);
  g.textBaseline = "middle"; g.fillStyle = "#f2f9fb"; g.font = `700 ${Math.round(hh * 0.68)}px ${COND}`; g.textAlign = "right"; const tw = tag ? g.measureText(tag).width * 0.9 + 8 * dpr : 0; if (tag) { g.font = `600 ${Math.round(hh * 0.58)}px ${COND}`; g.fillText(tag, x + w - 4 * dpr, y + hh / 2 + dpr * 0.5); g.font = `700 ${Math.round(hh * 0.68)}px ${COND}`; } g.textAlign = "left"; g.fillText(title, x + 4 * dpr, y + hh / 2 + dpr * 0.5, w - 8 * dpr - tw);
  g.textBaseline = "alphabetic"; const fs = clamp(hh * 0.64, 7.5 * dpr, 10 * dpr), lh = fs * 1.32, n = Math.max(1, Math.floor((h - hh - 5 * dpr) / lh)), cw = fs * 0.602, tx = w - 8 * dpr - (img ? img.width * 0.8 : 0); g.font = `${fs}px ${MONO}`; g.fillStyle = "rgba(196,218,224,.96)";
  lines.slice(0, n).forEach((l, i) => g.fillText(String(l).slice(0, Math.max(4, Math.floor(tx / cw))), x + 5 * dpr, y + hh + lh * (i + 0.95)));
  g.restore(); if (f !== undefined) segBar(g, x + w * 0.12, y + h + 3 * dpr, w * 0.88, 3 * dpr, f, time, { dpr });
}
const wrap = (s, n) => { const o = []; let l = ""; for (const w of String(s || "").split(/\s+/)) { if ((l + " " + w).trim().length > n) { if (l) o.push(l); l = w.slice(0, n); } else l = (l + " " + w).trim(); } if (l) o.push(l); return o; };

// ------------------------------------------------------------------- SES
/**
 * Filmdeki dikte ekranı: üstte petrol bant (söylenenler kutulu yazıyla; söz yokken söylenebilecek örnekler), bandın altına
 * binen siyah kutuda tel küre, yanında gerçek ses ayrıntıları, altta mavi bantta tayf basamakları.
 */
export function voiceScene(c, ws) {
  const fit = canvasFitter(c), ball = threadBall(620); onPerf((l, p) => ball.build(860 * p.particles)); const hold = new Float32Array(40); let said = null, box = "";
  return (time, dt) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 40 || H < 40) return;
    const st = ws.state, spec = ws.spectrum(64, time), tall = H > 250 * dpr, bandH = tall ? Math.round(H * 0.4) : 0, low = clamp(H * 0.17, 26 * dpr, 92 * dpr), L = ws.link || {}; let lv = 0; if (spec) for (const v of spec) lv += v / spec.length;
    if (bandH) {   // dikte bandı
      const q = g.createLinearGradient(0, 0, 0, bandH); q.addColorStop(0, "rgba(16,50,64,.66)"); q.addColorStop(0.2, "rgba(38,98,117,.7)"); q.addColorStop(1, "rgba(24,88,108,.56)"); g.fillStyle = q; g.fillRect(0, 0, W, bandH); g.fillStyle = "rgba(178,233,240,.55)"; g.fillRect(0, 0, W, dpr); g.fillRect(0, bandH - dpr, W, dpr);
      g.font = `600 ${Math.round(7.5 * dpr)}px ${MONO}`; g.fillStyle = "rgba(206,234,240,.5)"; const d = new Date(), s0 = d.getSeconds() + d.getMilliseconds() / 1000; for (let k = 0; k < 7; k++) { const t = Math.floor(s0) - k, x = W - 12 * dpr - ((s0 - t) / 7) * (W - 24 * dpr); g.fillRect(x, bandH - 7 * dpr, dpr, 5 * dpr); if (x > 26 * dpr && x < W * 0.36) g.fillText(":" + String((t + 60) % 60).padStart(2, "0"), x + 3 * dpr, bandH - 3 * dpr); }
      if (!said?.isConnected) said = document.getElementById("dictation");
      const hints = ws.hints || []; if (!said?.classList.contains("on") && hints.length) {   // söz yokken: ne söylenebilir
        const n = Math.max(2, Math.floor((bandH - 46 * dpr) / (25 * dpr))), k = Math.floor(time / 7), fs = clamp(W / 27, 11 * dpr, 15.5 * dpr); g.font = `700 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(206,234,240,.85)"; g.fillText("SÖYLEYEBİLİRSİNİZ", 12 * dpr, 17 * dpr); g.font = `700 ${Math.round(fs)}px ${COND}`;
        for (let i = 0; i < Math.min(n, 5); i++) { const t = up(hints[(k * n + i) % hints.length]), u = clamp(((time / 7) % 1) * 7 * 26 - i * 9, 0, 99), x = 12 * dpr, y = 26 * dpr + i * fs * 1.62; g.globalAlpha = i ? 0.62 : 1; const w = g.measureText(t.slice(0, u)).width; if (w > 0) { g.fillStyle = "rgba(12,27,37,.9)"; g.fillRect(x, y, w + 12 * dpr, fs * 1.36); g.fillStyle = "#eef8fa"; g.textBaseline = "middle"; g.fillText(t.slice(0, u), x + 6 * dpr, y + fs * 0.72); g.textBaseline = "alphabetic"; } } g.globalAlpha = 1;
      }
    }
    g.fillStyle = "rgba(30,80,134,.36)"; g.fillRect(0, H - low * 1.5, W, low * 1.22);   // tayfın arkasındaki mavi bant
    const bh = Math.max(40 * dpr, H - low - 8 * dpr - (bandH ? bandH - 24 * dpr : 3 * dpr)), bw = bandH ? Math.min(W * 0.64, bh * 1.16) : W - 8 * dpr, bx = W - bw - (bandH ? 14 : 4) * dpr, by = bandH ? bandH - 24 * dpr : 3 * dpr;
    const bk = [bx, by, bw, bh].map((v) => Math.round(v / dpr)); if (bk.join() !== box) { box = bk.join(); ["--bx", "--by", "--bw", "--bh"].forEach((k, i) => c.parentElement?.style.setProperty(k, bk[i] + "px")); }   // durum yazısı kutunun içinde durur
    g.fillStyle = "rgba(2,4,7,.74)"; g.fillRect(bx, by, bw, bh); g.strokeStyle = "rgba(190,206,210,.55)"; g.lineWidth = dpr; g.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    g.save(); g.beginPath(); g.rect(bx, by, bw, bh); g.clip(); ball.draw(g, bx + bw / 2, by + bh * 0.47, Math.min(bw, bh) * 0.355, dpr, time, dt, { mode: st, level: Math.max(clamp(lv * 2.2, 0, 1), synthLevel(st, time) * 0.5), spec }); g.restore();
    g.strokeStyle = "rgba(226,240,244,.85)"; g.beginPath(); for (const [x, y, sx, sy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]) { g.moveTo(x, y + 9 * dpr * sy); g.lineTo(x, y); g.lineTo(x + 9 * dpr * sx, y); } g.stroke();
    const n = Math.floor((bh - 16 * dpr) / (5 * dpr)), on = Math.round(clamp(lv * 2.4, 0, 1) * n); for (let i = 0; i < n; i++) { g.fillStyle = i < on ? "rgba(238,247,249,.95)" : "rgba(60,112,126,.5)"; g.fillRect(bx + bw - 8 * dpr, by + bh - 9 * dpr - i * 5 * dpr, 4 * dpr, 3 * dpr); }
    if (bx > 74 * dpr) {   // küçük bilgi tablosu
      const rows = [["SAAT", new Date().toLocaleTimeString("tr-TR", { hour12: false })], ["DURUM", STATE[st] || up(st)], ["DİNLEME", L.live ? "SÜREKLİ" : L.wake ? "“HEY JARVIS”" : "DÜĞMEYLE"], ["BEYİN", L.brain || "—"], ["YANIT", L.ms ? secs(L.ms) : "—"], ["SES", "%" + Math.round(clamp(lv * 2.4, 0, 1) * 100)]], y0 = bandH + 10 * dpr, th = H - low * 1.5 - y0 - 6 * dpr, w = bx - 18 * dpr, one = th / rows.length < 21 * dpr, rh = one ? 14 * dpr : Math.min(26 * dpr, th / rows.length);
      if (one) rows.slice(0, Math.floor(th / rh)).forEach(([k, v], i) => { const y = y0 + (i + 0.75) * rh; g.font = `600 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,190,202,.95)"; g.fillText(k, 9 * dpr, y); g.font = `700 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillStyle = "#eef7f9"; g.fillText(v, 9 * dpr + Math.min(52 * dpr, w * 0.42), y, w * 0.6); });
      else rows.forEach(([k, v], i) => { const y = y0 + i * rh; g.font = `600 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,190,202,.95)"; g.fillText(k, 9 * dpr, y + 8 * dpr, w); g.font = `700 ${Math.round(Math.min(10.5 * dpr, rh * 0.5))}px ${COND}`; g.fillStyle = "#eef7f9"; g.fillText(v, 9 * dpr, y + 8 * dpr + Math.min(11.5 * dpr, rh * 0.48), w); });
    }
    // basamak çubuklar: tayfın kademeli sütunları, tepeler yavaş iner
    const y0 = H - 3 * dpr, m = hold.length, sw = (W - 8 * dpr) / m, sh = 4.2 * dpr, nr = Math.max(3, Math.floor((low - 6 * dpr) / sh));
    for (let i = 0; i < m; i++) {
      const v = spec ? spec[Math.floor((i / m) * spec.length)] : 0; hold[i] = Math.max(v, hold[i] - dt * 0.7); const k = Math.max(1, Math.round(clamp(v * 1.5, 0, 1) * nr)), pk = Math.round(clamp(hold[i] * 1.5, 0, 1) * nr), x = 4 * dpr + i * sw;
      g.fillStyle = "rgba(52,124,146,.9)"; for (let r = 0; r < k - 1; r++) g.fillRect(x, y0 - (r + 1) * sh, sw - 1.4 * dpr, sh - 1.3 * dpr); g.fillStyle = "rgba(238,247,249,.95)"; g.fillRect(x, y0 - k * sh, sw - 1.4 * dpr, sh - 1.3 * dpr); if (pk > k) { g.fillStyle = "rgba(188,214,220,.55)"; g.fillRect(x, y0 - pk * sh, sw - 1.4 * dpr, dpr); }
    }
  };
}

// --------------------------------------------------------------- BAĞLANTI
// düğüm yerleri görünen alanın oranı [x, y, w, h]: bilerek hizasız
const NODE_L = [[0.0, 0.02, 0.35, 0.19], [0.1, 0.285, 0.31, 0.165], [0.0, 0.515, 0.33, 0.16]];
const NODE_R = [[0.6, 0.045, 0.385, 0.185], [0.7, 0.295, 0.3, 0.15], [0.585, 0.505, 0.375, 0.165], [0.36, 0.0, 0.2, 0.1]];
/**
 * Pencere ağı, çerçevesiz: masaüstüne serpilmiş mini pencereler (ses, beyin, cihaz; son araçlar ya da projeler), ortada
 * Jarvis ve yıldız patlaması, altta çalışan aracın büyük etiketi. Kablolar öndeki pencerelerin arkasından sürer.
 */
export function linkNet(c, ws) {
  const fit = canvasFitter(c), heat = new Map(); let big = "", bigT = 0;
  return (time, dt) => {
    const { g, W: W0, H: H0, dpr } = fit(); g.clearRect(0, 0, W0, H0); if (W0 < 60 || H0 < 60) return;
    const q = ws.inset?.("net") || { l: 0, r: 0, t: 0, b: 0 }, X = (q.l + 12) * dpr, Y = (q.t + 10) * dpr, W = W0 - X - (q.r + 8) * dpr, H = H0 - Y - (q.b + 6) * dpr; if (W < 130 * dpr || H < 110 * dpr) return;
    const now = performance.now(), L = ws.link || {}, act = ws.procs.filter((p) => !p.t1).at(-1), last = act || ws.procs.at(-1), recent = ws.procs.slice(-3).reverse(), busy = ws.state === "thinking" || ws.state === "acting";
    const lab = clamp(H * 0.2, 52 * dpr, 84 * dpr), gh = H - lab - 14 * dpr, hx = X + W * 0.505, hy = Y + gh * 0.45, R = Math.min(W * 0.2, gh * 0.24), box = ([x, y, w, h]) => [X + x * W, Y + y * gh, w * W, Math.max(h * gh, 34 * dpr)];
    // arkadan geçen kablolar: öndeki pencerelere (terminal, ses, proje) uzanır
    if (q.l > 20) cable(g, hx - R * 0.4, hy + R * 0.3, 0, Y + gh * 0.86, dpr, { a: 0.3 + (act ? 0.4 : 0), time: time * 0.7, dots: 2, fan: false }); if (q.t > 20) cable(g, hx + R * 0.2, hy - R * 0.4, X + W * 0.5, 0, dpr, { a: 0.3 + (ws.state === "speaking" ? 0.5 : 0), time, dots: 2, vert: true, fan: false });
    // yıldız patlaması: her ışın bir araç çağrısı, boyu gerçek süresi
    const rays = ws.procs.slice(-40); g.lineWidth = dpr;
    for (let i = 0; i < 40; i++) { const p = rays[i], ms = p ? (p.t1 || now) - p.t0 : 0, a = (i / 40) * TAU - Math.PI / 2, r1 = p ? R * (0.5 + 0.7 * clamp(Math.log10(Math.max(10, ms)) / 5, 0, 1)) : R * 0.42; g.strokeStyle = p ? (p.ok === false ? "rgba(214,66,52,.8)" : `rgba(200,226,232,${!p.t1 ? 0.95 : 0.42})`) : "rgba(117,164,173,.2)"; g.beginPath(); g.moveTo(hx + Math.cos(a) * R * 0.34, hy + Math.sin(a) * R * 0.34); g.lineTo(hx + Math.cos(a) * r1, hy + Math.sin(a) * r1); g.stroke(); if (p && !p.t1) { g.fillStyle = "#fff"; g.beginPath(); g.arc(hx + Math.cos(a) * r1, hy + Math.sin(a) * r1, 2 * dpr, 0, TAU); g.fill(); } }
    const chars = (w) => Math.floor((w - 9 * dpr) / (5.6 * dpr));
    const cards = [["SES", STATE[ws.state] || up(ws.state), ws.lastSay ? "“" + ws.lastSay + "”" : "“Hey Jarvis” deyin ya da yazın", ws.state === "listening" || ws.state === "speaking"], ["BEYİN", L.ms ? secs(L.ms) : "", [L.brain || "—", L.model || "", ...(busy ? ["yanıt bekleniyor…"] : [])].filter(Boolean), ws.state === "thinking"], [up(L.where || "BU CİHAZ"), L.live ? "CANLI" : "", [L.host || location.host || "yerel", L.version ? "sürüm " + L.version : ""].filter(Boolean), false]];
    cards.forEach(([t, tag, lines, on], i) => { const h = heat.get(t) || 0, k = h + ((on ? 1 : 0.1) - h) * Math.min(1, dt * 4), [x, y, w, hh] = box(NODE_L[i]); heat.set(t, k); cable(g, x + w + 2 * dpr, y + hh * 0.55, hx - R * 0.34, hy + (i - 1) * 6 * dpr, dpr, { a: 0.4 + k * 0.55, w: 1 + k * 0.8, time: time * (1 + k), dots: on ? 3 : 1 }); mini(g, x, y, w, hh, dpr, { title: t, tag, lines: Array.isArray(lines) ? lines : wrap(lines, chars(w)), hot: k, f: on ? null : 0.3, time }); });
    const B = ws.bench, list = recent.length ? recent : (B?.list || []).filter((p) => p.path !== B.prj?.src?.path).slice(0, 3).map((p) => ({ prj: p }));
    list.forEach((p, i) => {
      const [x, y, w, h] = box(NODE_R[i]), run = !p.prj && !p.t1, age = p.t0 ? (now - p.t0) / 1000 : 9;
      cable(g, hx + R * 0.34, hy + (i - 1) * 6 * dpr, x - 2 * dpr, y + h * 0.55, dpr, { a: run ? 0.95 : 0.45, w: run ? 2 : 1, f: clamp(age / 0.45, 0, 1), time: time * (run ? 2 : 0.8), dots: run ? 4 : 1, color: p.ok === false ? "226,110,98" : "224,238,242" });
      if (p.prj) { const iw = Math.round(Math.min(w * 0.55, h * 1.1)), ih = Math.round(h - 15 * dpr), img = iw > 20 && ih > 14 ? B.thumb(`${p.prj.path}|${(p.prj.files || []).length}|n`, iw, ih, (z) => B.miniature(p.prj, z, iw, ih, dpr)) : null; mini(g, x, y, w, h, dpr, { title: up(p.prj.name), tag: "", lines: ["PROJE", (p.prj.files || []).length + " dosya"], f: 1, time, img }); }
      else mini(g, x, y, w, h, dpr, { title: toolLabel(p.name), tag: secs((p.t1 || now) - p.t0), lines: wrap(run ? p.info || p.name : p.out || p.info || "tamam", chars(w)), hot: run ? 1 : clamp(1 - (now - p.t1) / 2500, 0, 1) * 0.8, bad: p.ok === false, a: clamp(age / 0.3, 0, 1), f: run ? null : 1, time });
    });
    // merkez düğüm
    const pr = R * 0.32 * (1 + (busy ? 0.06 * Math.sin(time * 9) : 0)); g.fillStyle = "rgba(6,14,19,.94)"; g.beginPath(); g.arc(hx, hy, pr, 0, TAU); g.fill(); g.strokeStyle = "rgba(236,247,250,.95)"; g.lineWidth = 1.6 * dpr; g.stroke(); g.strokeStyle = "rgba(117,164,173,.8)"; g.lineWidth = dpr; g.beginPath(); g.arc(hx, hy, pr * 1.25, time, time + 4.1); g.stroke(); g.fillStyle = "#fff"; g.font = `700 ${Math.round(clamp(pr * 0.42, 6.5 * dpr, 13 * dpr))}px ${COND}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("JARVIS", hx, hy + dpr); g.textBaseline = "alphabetic"; g.textAlign = "left";
    // büyük etiket: açık renk şerit + çalışan (ya da son) araç
    const name = act ? toolLabel(act.name) : busy ? "DÜŞÜNÜYOR" : ws.state === "listening" ? "DİNLİYOR" : ws.state === "speaking" ? "KONUŞUYOR" : last ? toolLabel(last.name) : "JARVIS HAZIR"; if (name !== big) { big = name; bigT = time; }
    const bad = last?.ok === false && !act && !busy, sh = 13 * dpr, bh = lab - sh - 12 * dpr, y = Y + H - lab; let fs = Math.min(bh * 0.74, 36 * dpr); g.font = `600 ${Math.round(fs)}px ${COND}`; let tw = g.measureText(big).width; if (tw > W * 0.86) { fs *= (W * 0.86) / tw; tw = W * 0.86; }
    const bw = Math.max(tw + 22 * dpr, W * 0.44), bx = X + W * 0.03; g.fillStyle = bad ? "rgba(214,120,108,.95)" : "rgba(196,214,219,.9)"; g.fillRect(bx, y, bw, sh); g.fillStyle = "#0c1a21"; g.font = `700 ${Math.round(9 * dpr)}px ${COND}`; g.fillText("BAĞLANTI", bx + 6 * dpr, y + 9.8 * dpr); g.textAlign = "right"; g.fillText(act ? "SÜRÜYOR · " + secs(now - act.t0) : bad ? "HATA" : last ? "TAMAM · " + secs((last.t1 || now) - last.t0) : `${ws.wins?.size || 0} PENCERE`, bx + bw - 6 * dpr, y + 9.8 * dpr); g.textAlign = "left";
    g.fillStyle = "rgba(3,7,10,.66)"; g.fillRect(bx, y + sh, bw, bh); g.strokeStyle = "rgba(196,214,219,.75)"; g.lineWidth = dpr; g.strokeRect(bx + 0.5, y + 0.5, bw - 1, sh + bh - 1); g.font = `600 ${Math.round(fs)}px ${COND}`; g.fillStyle = bad ? "#ff9d90" : "#f2f8fa"; g.textBaseline = "middle"; g.fillText(big.slice(0, Math.ceil((time - bigT) * 26)), bx + 10 * dpr, y + sh + bh / 2 + dpr); g.textBaseline = "alphabetic";
    segBar(g, bx + bw * 0.1, y + lab - 8 * dpr, bw * 0.9, 6 * dpr, act || busy ? (ws.planF ?? null) : 1, time, { dpr, color: bad ? "214,90,76" : undefined });
  };
}

// --------------------------------------------------------------- İŞLEMLER
/** Akış şelalesi: araç çağrıları zamanda kademeli çubuklar; tek noktadan yelpaze gibi çıkan eğriler başlangıçlarına gider. */
export function flowBoard(c, ws) {
  const fit = canvasFitter(c);
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return;
    const now = performance.now(), foot = 9 * dpr, top = 15 * dpr, rows = Math.max(3, Math.floor((H - top - foot - 4 * dpr) / (15 * dpr))), list = ws.procs.slice(-rows), lab = clamp(W * 0.3, 80 * dpr, 150 * dpr), x0 = lab + W * 0.12, x1 = W - 8 * dpr, rh = Math.min(19 * dpr, (H - top - foot - 4 * dpr) / Math.max(rows, 1)), live = list.some((p) => !p.t1), end = live || !list.length ? now : Math.max(...list.map((p) => p.t1)) + 400, start = list.length ? Math.min(...list.map((p) => p.t0)) : now - 60000, span = Math.max(4000, (end - start) * 1.04), X = (t) => x1 - ((end - t) / span) * (x1 - x0);
    g.font = `600 ${Math.round(8 * dpr)}px ${MONO}`; g.lineWidth = 1; const nk = clamp(Math.floor((x1 - x0) / (52 * dpr)), 2, 6); for (let k = 0; k <= nk; k++) { const x = x0 + ((x1 - x0) * k) / nk; g.strokeStyle = "rgba(117,164,173,.16)"; g.beginPath(); g.moveTo(x, top); g.lineTo(x, H - foot - 3 * dpr); g.stroke(); g.fillStyle = "rgba(150,186,194,.75)"; g.textAlign = k === nk ? "right" : "center"; g.fillText(k === nk ? (live ? "ŞİMDİ" : "SON") : "-" + secs((span * (nk - k)) / nk).replace(" ", ""), x, 9 * dpr); } g.textAlign = "left";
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

// masaüstü → [x, y, w, h, renk, saydamlık, biçim]: çalışma alanının oranları. biçim: 0 düz blok, 1 üstü çizgili, 2 "büyük pencere"
// (açık başlık şeridi, sağda mavi sütun, içinde halka)
const GREY = "62,82,88", SEA = "24,82,104", BLUE = "24,62,110", DEEP = "12,28,40", SIDE = "17,40,55";
const BANDS = [[],
  [[0, 0, 0.0165, 1, SIDE, 0.95, 0], [0.03, 0.34, 0.27, 0.6, BLUE, 0.36, 2], [0.7, 0, 0.3, 0.1, GREY, 0.4, 1], [0.66, 0.5, 0.33, 0.27, BLUE, 0.26, 1], [0.66, 0.77, 0.33, 0.03, SEA, 0.4, 0], [0.985, 0, 0.015, 1, SIDE, 0.95, 0]],
  [[0, 0, 0.0165, 1, SIDE, 0.95, 0], [0.02, 0.4, 0.25, 0.54, BLUE, 0.34, 2], [0.8, 0, 0.2, 0.075, GREY, 0.36, 1], [0.79, 0.3, 0.2, 0.34, DEEP, 0.8, 1], [0.985, 0, 0.015, 1, SIDE, 0.95, 0]],
  [[0, 0, 0.0165, 1, SIDE, 0.95, 0], [0.02, 0.44, 0.27, 0.5, BLUE, 0.34, 2], [0.24, 0, 0.76, 0.055, GREY, 0.3, 1], [0.24, 0.6, 0.76, 0.16, BLUE, 0.24, 1], [0.985, 0, 0.015, 1, SIDE, 0.95, 0]],
  [[0, 0, 0.0165, 1, SIDE, 0.95, 0], [0.02, 0.42, 0.27, 0.52, BLUE, 0.34, 2], [0.26, 0, 0.74, 0.06, SEA, 0.36, 1], [0.27, 0.64, 0.42, 0.3, BLUE, 0.3, 2], [0.72, 0.8, 0.27, 0.05, GREY, 0.36, 1], [0.985, 0, 0.015, 1, SIDE, 0.95, 0]],
  // 5: 2. monitör
  [[0, 0, 0.0165, 1, SIDE, 0.95, 0], [0.03, 0.5, 0.42, 0.44, BLUE, 0.36, 2], [0.62, 0, 0.38, 0.09, GREY, 0.4, 1], [0.64, 0.46, 0.35, 0.3, BLUE, 0.28, 1], [0.64, 0.76, 0.35, 0.03, SEA, 0.42, 0], [0.985, 0, 0.015, 1, SIDE, 0.95, 0]],
  // 6: telefon sahnesi
  [[0, 0, 0.03, 1, SIDE, 0.9, 0], [0.42, 0, 0.58, 0.09, GREY, 0.42, 1], [0.05, 0.5, 0.8, 0.36, BLUE, 0.36, 2], [0.97, 0, 0.03, 1, SIDE, 0.9, 0]],
];
/**
 * Durağan zemin: siyaha yakın yüzey, saydam mavi bloklar, kenarda ince açık çerçeve çizgisi, seyrek küçük artılar. Saydam pencerelerin
 * içinden görünür; her masaüstünün kendi düzeni vardır. Yalnız boyut ya da masaüstü değişince çizilir.
 */
export function ground(g, W, H, desk = 1, { top = 44, bar = 34 } = {}) {
  const h = H - top - bar; g.fillStyle = "#080c11"; g.fillRect(0, 0, W, H);
  const b = g.createRadialGradient(W * 0.46, H * 0.42, 0, W * 0.46, H * 0.42, Math.max(W, H) * 0.6); b.addColorStop(0, "rgba(16,36,48,.75)"); b.addColorStop(1, "rgba(8,12,17,0)"); g.fillStyle = b; g.fillRect(0, 0, W, H); g.lineWidth = 1;
  for (const [x, y, w, hh, c, a, kind] of BANDS[desk] || BANDS[1]) {
    const X = W * x, Y = top + h * y, w1 = W * w, h1 = h * hh, q = g.createLinearGradient(X, Y, X + w1 * 0.5, Y + h1); q.addColorStop(0, `rgba(${c},${a})`); q.addColorStop(1, `rgba(${c},${a * 0.62})`); g.fillStyle = q; g.fillRect(X, Y, w1, h1);
    if (kind) { g.fillStyle = "rgba(196,222,230,.4)"; g.fillRect(X, Y, w1, 1); }
    if (kind === 2) {   // büyük saydam pencere: başlık şeridi, beyaz çizgi, sağ sütun, halka
      g.fillStyle = "rgba(74,116,164,.3)"; g.fillRect(X, Y, w1, 20); g.fillRect(X + w1 - 22, Y + 20, 22, h1 - 20); g.fillStyle = "rgba(208,228,236,.34)"; g.fillRect(X + w1 * 0.04, Y + 32, w1 * 0.62, 4); g.fillRect(X + w1 - 22, Y + 20, 1, h1 - 20);
      g.strokeStyle = "rgba(150,186,222,.34)"; g.beginPath(); g.arc(X + w1 * 0.4, Y + h1 * 0.6, Math.min(w1, h1) * 0.22, 0, TAU); g.stroke();
    }
  }
  g.fillStyle = "rgba(160,192,202,.2)"; for (let y = top + 70; y < H - bar; y += 150) for (let x = 96; x < W; x += 168) { g.fillRect(x - 2, y, 5, 1); g.fillRect(x, y - 2, 1, 5); }
  // ince açık çerçeve: sol kenardan iner, altta sürer
  g.fillStyle = "rgba(150,200,212,.42)"; g.fillRect(Math.round(W * 0.0165), top, 1, h); g.fillRect(Math.round(W * 0.985), top, 1, h); g.fillRect(Math.round(W * 0.0165), H - bar - 2, W * 0.97, 1);
}

/**
 * Ekranın altındaki iki sıra kademeli kalın çubuk (film 1:20): küçük koyu etiket + beyaz çubuk; petrol kısım gerçek değerdir.
 * PC varsa işlemci, bellek, disk; yoksa bu cihazın akıcılığı, belleği, pili. Sağda ses düzeyi ve sürmekte olan iş.
 */
export function steps(c, ws) {
  const fit = canvasFitter(c, 1.5), at = new Map();
  return (time) => {
    const { g, W, H, dpr } = fit(); if (H < 8 * dpr) return; g.clearRect(0, 0, W, H);
    const T = ws.tele, L = ws.ltele, pc = T.cpu.length > 0, two = H > 24 * dpr, th = (two ? 9 : 10) * dpr, y1 = two ? 3 * dpr : H / 2 - th / 2, y2 = H - th - 4 * dpr, sp = ws.specOut, lv = sp ? sp.reduce((a, v) => a + v, 0) / sp.length : 0, act = ws.procs.filter((p) => !p.t1).at(-1), done = ws.procs.filter((p) => p.t1).length, all = ws.procs.length;
    const A = pc ? ["İŞLEMCİ", T.cpu.at(-1)] : ["AKICILIK", L.fps], B = pc ? ["BELLEK", T.ram.at(-1)] : [L.memName, L.mem], D = pc && T.x.length ? [T.xName || "DİSK", T.x.at(-1)] : [L.batName, L.bat ?? L.netV], job = act || ws.planF != null;
    const seg = (key, x, y, w, name, v, txt) => {
      const old = at.get(key) ?? 0, k = old + ((Number.isFinite(v) ? clamp(v / 100, 0, 1) : 0) - old) * 0.2, lw = Math.min(74 * dpr, w * 0.4); at.set(key, k); g.fillStyle = "rgba(8,20,27,.95)"; g.fillRect(x, y, lw, th); g.strokeStyle = "rgba(120,170,184,.35)"; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, lw - 1, th - 1);
      g.font = `500 ${Math.round(th * 0.84)}px ${COND}`; g.textBaseline = "middle"; g.fillStyle = "rgba(170,204,214,.95)"; g.textAlign = "left"; g.fillText(name, x + 4 * dpr, y + th / 2 + dpr * 0.5, lw * 0.6); g.textAlign = "right"; g.fillStyle = "#eef6f8"; g.fillText(txt ?? (Number.isFinite(v) ? "%" + Math.round(v) : "—"), x + lw - 4 * dpr, y + th / 2 + dpr * 0.5); g.textAlign = "left"; whiteBar(g, x + lw + 2 * dpr, y, w - lw - 2 * dpr, th, k);
    };
    if (two) {
      seg("a", W * 0.075, y1, W * 0.255, ...A); seg("b", W * 0.004, y2, W * 0.178, ...B); g.fillStyle = "rgba(230,239,241,.95)"; g.fillRect(W * 0.262, y2, W * 0.085, th);
      seg("s", W * 0.545, y1, W * 0.17, "SES", clamp(lv * 240, 0, 100)); seg("j", W * 0.735, y1, W * 0.25, job ? "GÖREV" : "İŞLEM", job ? (ws.planF ?? ((time * 0.3) % 1)) * 100 : all ? (done / all) * 100 : 100, job ? (ws.planF != null ? undefined : "SÜRÜYOR") : `${done}/${all}`); seg("d", W * 0.66, y2, W * 0.336, ...D);
    } else { seg("a", W * 0.004, y1, W * 0.19, ...A); seg("b", W * 0.205, y1, W * 0.17, ...B); seg("s", W * 0.56, y1, W * 0.15, "SES", clamp(lv * 240, 0, 100)); seg("d", W * 0.725, y1, W * 0.27, ...D); }
  };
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
  ws.nodes = { used: () => S.reduce((a, n) => a + n.tools.size, 0), fire(t) { const n = of(t), k = n.tools.get(t) || { n: 0, ok: true }; k.n++; k.heat = 1; n.heat = 1; n.tools.set(t, k); }, done(t, ok) { const k = of(t).tools.get(t); if (k) k.ok = ok; } };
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
