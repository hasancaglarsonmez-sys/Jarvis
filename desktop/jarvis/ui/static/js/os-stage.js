// Jarvis OS sahneleri: SES (kutulu tüylü küre + zaman bandı), BAĞLANTI (kablolarla bağlı pencere ağı, gümüş
// levhada araç adı, ışın penceresi), İŞLEMLER (yelpaze eğrilerle akış şelalesi), TELEMETRİ ve pencereler arası kablolar.
// Özgün çizimdir. Gösterilen her ad, süre ve değer gerçek olaylardan gelir: ws.procs, ws.lines, ws.tele, ws.link.

import { canvasFitter, onPerf } from "./perf.js";
import { TAU, COND, MONO, INK, clamp, segBar, plate, plug, whiteBar, eyeMark } from "./os-draw.js";
import { hairBall, synthLevel } from "./film.js";
import { toolLabel } from "./os-director.js";
import { netSpots } from "./os-layout.js";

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

/** Mini pencere (film 1:20): siyah kasa, koyu başlık, mavi gövde, altta iki beyaz nokta, beyaz çizgi ve kablo fişi. Fişin ucu döner. */
function mini(g, x, y, w, h, dpr, { title, tag = "", lines = [], hot = 0, bad = false, a = 1, f = 1, time = 0, img = null }) {
  const hh = clamp(h * 0.24, 11 * dpr, 15 * dpr), ft = 7 * dpr, c = (v, k) => Math.round(v + hot * k); g.save(); g.globalAlpha = a; g.fillStyle = "rgba(3,7,11,.9)"; g.fillRect(x - 3 * dpr, y - dpr, w + 6 * dpr, h + ft + dpr);
  const q = g.createLinearGradient(x, y + hh, x + w * 0.5, y + h); if (bad) { q.addColorStop(0, "rgba(128,44,38,.85)"); q.addColorStop(1, "rgba(72,26,26,.85)"); } else { q.addColorStop(0, `rgba(${c(74, 34)},${c(158, 44)},${c(206, 34)},.96)`); q.addColorStop(1, `rgba(${c(36, 24)},${c(98, 50)},${c(152, 44)},.94)`); } g.fillStyle = q; g.fillRect(x, y + hh, w, h - hh); g.fillStyle = "rgba(170,240,252,.55)"; g.fillRect(x + w * 0.8, y + hh + (h - hh) * 0.06, w * 0.15, (h - hh) * 0.28); g.fillStyle = "rgba(4,16,28,.42)"; g.fillRect(x, y + hh + (h - hh) * 0.62, w, (h - hh) * 0.38);
  g.strokeStyle = `rgba(170,200,210,${0.3 + hot * 0.6})`; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + hh + 0.5, w - 1, h - hh - 1); g.fillStyle = "#e9f2f5"; for (const u of [0.06, 0.94]) { g.beginPath(); g.arc(x + w * u, y + h + ft * 0.5, 1.4 * dpr, 0, TAU); g.fill(); }
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); if (img) g.drawImage(img, x + w - img.width - 2 * dpr, y + hh + dpr);
  g.textBaseline = "middle"; g.fillStyle = "#eaf3f6"; g.font = `600 ${Math.round(hh * 0.72)}px ${COND}`; g.textAlign = "right"; const tw = tag ? g.measureText(tag).width * 0.9 + 8 * dpr : 0; if (tag) { g.font = `500 ${Math.round(hh * 0.64)}px ${COND}`; g.fillStyle = "rgba(170,200,210,.95)"; g.fillText(tag, x + w - 3 * dpr, y + hh / 2 + dpr * 0.5); g.fillStyle = "#eaf3f6"; g.font = `600 ${Math.round(hh * 0.72)}px ${COND}`; } g.textAlign = "left"; g.fillText(title, x + 3 * dpr, y + hh / 2 + dpr * 0.5, w - 7 * dpr - tw);
  g.textBaseline = "alphabetic"; const fs = clamp(hh * 0.64, 7.5 * dpr, 10 * dpr), lh = fs * 1.34, n = Math.max(1, Math.floor((h - hh - 4 * dpr) / lh)), cw = fs * 0.602, tx = w - 8 * dpr - (img ? img.width * 0.8 : 0); g.font = `${fs}px ${MONO}`; g.fillStyle = "rgba(226,240,245,.97)";
  lines.slice(0, n).forEach((l, i) => g.fillText(String(l).slice(0, Math.max(4, Math.floor((i * lh < (h - hh) * 0.36 ? Math.min(tx, w * 0.8 - 7 * dpr) : tx) / cw))), x + 5 * dpr, y + hh + lh * (i + 0.98))); g.restore();
  const by = y + h + ft + 3 * dpr; g.fillStyle = "rgba(60,110,134,.85)"; g.fillRect(x + w * 0.06, by, w * 0.88, 3 * dpr); g.save(); g.shadowColor = "rgba(150,224,250,.8)"; g.shadowBlur = 5 * dpr; g.fillStyle = "#fbfeff"; if (f === null) { const u = Math.sin(time * 3) * 0.5 + 0.5; g.fillRect(x + w * (0.06 + 0.5 * u), by, w * 0.38, 3 * dpr); } else g.fillRect(x + w * 0.06, by, w * 0.88 * clamp(f, 0, 1), 3 * dpr); g.restore();
  const pt = plug(g, x + w / 2, by + 5 * dpr, clamp(w * 0.09, 7 * dpr, 12 * dpr), dpr, 0.55 + hot * 0.45); g.restore(); return pt;
}
const wrap = (s, n) => { const o = []; let l = ""; for (const w of String(s || "").split(/\s+/)) { if ((l + " " + w).trim().length > n) { if (l) o.push(l); l = w.slice(0, n); } else l = (l + " " + w).trim(); } if (l) o.push(l); return o; };

// ------------------------------------------------------------------- SES
/**
 * Filmdeki dikte ekranı (1:20, 1:28): üstte koyu şerit ve petrolden maviye geçen bant (söylenenler kutulu yazıyla; söz yokken
 * söylenebilecek örnekler), bandın altına binen siyah kutuda küre, kutunun üstünde kalın beyaz çubuk. Altta mavi zaman bandı:
 * solda son saniyelerin gerçek ses düzeyi, ortada "şimdi" çizgisi, sağda tayfın kademeli çubukları.
 */
export function voiceScene(c, ws) {
  const fit = canvasFitter(c), ball = hairBall(1500); onPerf((l, p) => ball.build(2700 * p.particles)); const hist = new Float32Array(160), hold = new Float32Array(8); let hi = 0, ht = 0, bar = 1, said = null, box = "", fpt = 0, ridgeT = 0, lum = 1; const ridge = [], mix = (a, b) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * lum)).join()})`, lit = (g, x, y, w, h, dpr) => { g.save(); g.shadowColor = "rgba(150,222,248,.8)"; g.shadowBlur = 8 * dpr; g.fillStyle = "#fbfeff"; g.fillRect(x, y, w, h); g.restore(); };
  return (time, dt) => {
    const { g, W, H, dpr, css } = fit(); g.clearRect(0, 0, W, H); if (W < 40 || H < 40) return;
    const pt = Math.round(clamp(W / css / 29, 15, 46)); if (pt !== fpt) { fpt = pt; c.parentElement?.style.setProperty("--dpt", pt + "px"); }   // dikte puntosu pencereyle büyür
    const st = ws.state, spec = ws.spectrum(64, time), tall = H > (document.getElementById("dictation")?.classList.contains("on") ? 185 : 250) * dpr, bandH = tall ? Math.round(H * 0.4) : 0, top = tall ? Math.round(H * 0.06) : 0, L = ws.link || {}, talk = st === "speaking" || st === "listening"; let lv = 0; if (spec) for (const v of spec) lv += v / spec.length; lv = clamp(lv * 2.4, 0, 1);
    lum += ((st === "speaking" || st === "thinking" ? 0 : 1) - lum) * Math.min(1, dt * 3.4); for (ht += dt; ht > 0.05; ht -= 0.05) hist[hi++ % hist.length] = lv; if (ht < 0) ht = 0;
    const by2 = Math.round(H * (tall ? 0.775 : 0.8)), bh2 = Math.round(H * (tall ? 0.125 : 0.16));   // zaman bandı
    if (bandH) {
      // söz sizdeyken bütün bant parlak turkuaz (film 1:23), yanıt verirken üst yarısı kararır (1:39)
      g.fillStyle = mix([12, 22, 29], [19, 66, 90]); g.fillRect(0, 0, W, top); const q = g.createLinearGradient(0, top, 0, bandH); q.addColorStop(0, mix([33, 62, 76], [47, 151, 182])); q.addColorStop(0.5, mix([38, 74, 91], [54, 160, 192])); q.addColorStop(0.54, mix([58, 168, 204], [59, 169, 205])); q.addColorStop(1, "#2b84ad"); g.fillStyle = q; g.fillRect(0, top, W, bandH - top);
      for (const [x, w] of [[0.2, 0.1], [0.77, 0.09]]) { g.fillStyle = `rgba(150,180,190,${0.42 - lum * 0.2})`; g.fillRect(W * x, 0, W * w, top); g.fillStyle = `rgba(96,236,250,${0.26 + lum * 0.44})`; g.fillRect(W * x, top + 5 * dpr, W * w, top * 0.7); g.fillStyle = `rgba(96,236,250,${0.12 + lum * 0.2})`; g.fillRect(W * x, top + (bandH - top) * 0.62, W * w, top * 0.5); } g.fillStyle = "rgba(214,246,255,.75)"; g.fillRect(0, top + (bandH - top) * 0.54, W, 1.4 * dpr); g.fillStyle = "rgba(214,246,255,.8)"; g.fillRect(0, bandH - 1.4 * dpr, W, 1.4 * dpr); eyeMark(g, W - 14 * dpr, top * 0.5, 4.6 * dpr, dpr);
      g.font = `600 ${Math.round(7.5 * dpr)}px ${MONO}`; g.fillStyle = "rgba(226,246,252,.75)"; const d = new Date(), s0 = d.getSeconds() + d.getMilliseconds() / 1000; for (let k = 0; k < 7; k++) { const t = Math.floor(s0) - k, x = W - 12 * dpr - ((s0 - t) / 7) * (W - 24 * dpr); g.fillRect(x, bandH - 7 * dpr, dpr, 5 * dpr); if (x > 26 * dpr && x < W * 0.3) g.fillText(":" + String((t + 60) % 60).padStart(2, "0"), x + 3 * dpr, bandH - 3 * dpr); }
      if (!said?.isConnected) said = document.getElementById("dictation");
      const hints = ws.hints || []; if (!said?.classList.contains("on") && hints.length) {   // söz yokken: ne söylenebilir
        const fs = clamp(W / 26, 11 * dpr, 16.5 * dpr), y1 = top + 9 * dpr, n = Math.max(2, Math.floor((bandH - y1 - 40 * dpr) / (fs * 1.55))), k = Math.floor(time / 7); g.font = `600 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(222,242,246,.9)"; g.fillText("SÖYLEYEBİLİRSİNİZ", 12 * dpr, y1 + 7 * dpr); g.font = `600 ${Math.round(fs)}px ${COND}`;
        for (let i = 0; i < Math.min(n, 5); i++) { const t = up(hints[(k * n + i) % hints.length]), u = clamp(((time / 7) % 1) * 7 * 26 - i * 9, 0, 99), x = 12 * dpr, y = y1 + 15 * dpr + i * fs * 1.55; g.globalAlpha = i ? 0.72 : 1; const w = g.measureText(t.slice(0, u)).width; if (w > 0) { g.fillStyle = "rgba(10,24,33,.92)"; g.fillRect(x, y, w + 12 * dpr, fs * 1.34); g.fillStyle = "#f2f9fb"; g.textBaseline = "middle"; g.fillText(t.slice(0, u), x + 6 * dpr, y + fs * 0.71); g.textBaseline = "alphabetic"; } } g.globalAlpha = 1;
      }
    }
    // kürenin kutusu + üstündeki kalın beyaz çubuk (konuşurken ses düzeyi)
    const bh = Math.max(40 * dpr, by2 - 14 * dpr - (bandH ? bandH - 24 * dpr : 3 * dpr)), bw = bandH ? Math.min(W * 0.62, bh * 1.12) : W - 8 * dpr, bx = W - bw - (bandH ? 14 : 4) * dpr, by = bandH ? bandH - 24 * dpr : 3 * dpr, sx = bx + bw / 2;
    const bk = [bx, by, bw, bh].map((v) => Math.round(v / css)); if (bk.join() !== box) { box = bk.join(); ["--bx", "--by", "--bw", "--bh"].forEach((k, i) => c.parentElement?.style.setProperty(k, bk[i] + "px")); }   // durum yazısı kutunun içinde durur
    // altta: mavi zaman bandı
    let q = g.createLinearGradient(0, by2, W, by2); q.addColorStop(0, "#2878a6"); q.addColorStop(0.55, "#206b95"); q.addColorStop(1, "#1c5a8a"); g.fillStyle = q; g.fillRect(0, by2, W, bh2); g.fillStyle = "rgba(176,230,248,.7)"; g.fillRect(0, by2, W, 1.4 * dpr); g.fillStyle = "rgba(176,230,248,.5)"; g.fillRect(0, by2 + bh2 * 0.42, W * 0.7, dpr); g.fillStyle = "#17406a"; g.fillRect(0, by2 - 6 * dpr, W * 0.5, 6 * dpr); g.fillStyle = "#44b8df"; g.fillRect(W * 0.62, by2 - 6 * dpr, W * 0.38, 6 * dpr);
    const n = Math.min(hist.length, Math.floor((sx - 6 * dpr) / (2.4 * dpr))), my = by2 + bh2 * 0.42; g.fillStyle = "rgba(240,250,255,.95)"; for (let i = 0; i < n; i++) { const v = hist[(((hi - 1 - i) % hist.length) + hist.length) % hist.length], x = sx - 5 * dpr - i * 2.4 * dpr, a = (0.05 + v * 0.95) * bh2 * 0.4; g.globalAlpha = 1 - (i / n) * 0.6; g.fillRect(x, my - a * (0.4 + 0.6 * Math.abs(Math.sin(i * 12.9 + hi * 0.7))), 1.3 * dpr, 1.6 * dpr); g.fillRect(x, my + a * (0.3 + 0.7 * Math.abs(Math.sin(i * 7.3 + hi * 0.4))), 1.3 * dpr, 1.6 * dpr); if (v > 0.25) g.fillRect(x, my - a * 0.5, 1.2 * dpr, a); } g.globalAlpha = 1;
    const m = hold.length, sh = bh2 / m, x0 = sx + 6 * dpr, ww = W - x0; for (let i = 0; i < m; i++) { const v = spec ? spec[Math.floor((i / m) * spec.length * 0.5)] : 0; hold[i] = Math.max(clamp(v * 1.5, 0, 1), hold[i] - dt * 0.8); const o = ww * (0.06 + 0.5 * Math.abs(Math.sin(i * 1.9 + 0.6))), w = Math.max(ww * 0.12, (ww - o) * (0.25 + hold[i] * 0.75)); g.fillStyle = `rgba(${68 + hold[i] * 120},${184 + hold[i] * 50},${223 + hold[i] * 26},${0.66 + hold[i] * 0.34})`; g.fillRect(x0 + o, by2 + i * sh, Math.min(w, W - x0 - o), Math.ceil(sh)); }
    g.strokeStyle = "rgba(236,246,249,.8)"; g.lineWidth = 1.4 * dpr; g.setLineDash([7 * dpr, 5 * dpr]); g.beginPath(); g.moveTo(sx, by + bh); g.lineTo(sx, by2 + bh2 + 8 * dpr); g.stroke(); g.setLineDash([]);
    // en altta soluk satır: saniye çentikleri
    const fy = by2 + bh2, fh = H - fy; g.fillStyle = "#0e1716"; g.fillRect(0, fy, W, fh); if (fh > 54 * dpr) { const yy = fy + 18 * dpr + (fh - 18 * dpr) * 0.5, amp = (fh - 26 * dpr) * 0.46, nn = Math.min(hist.length, 150); g.fillStyle = "rgba(160,170,92,.35)"; g.fillRect(0, yy, W, dpr); g.strokeStyle = "#c2b94c"; g.lineWidth = 1.5 * dpr; g.beginPath(); for (let i = 0; i < nn; i++) { const v = hist[(((hi - 1 - i) % hist.length) + hist.length) % hist.length], x = W - (i / (nn - 1)) * W, y = yy - (0.03 + v) * amp * Math.sin(i * 1.9 + hi * 0.9) * (0.55 + 0.45 * Math.sin(i * 0.61)); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); } g.fillStyle = "rgba(150,186,196,.55)"; g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; for (let s = 1; s * 48 * dpr < sx; s++) { const x = sx - s * 48 * dpr; g.fillRect(x, fy + 3 * dpr, dpr, 4 * dpr); g.textAlign = "center"; if (fh > 20 * dpr && x > 14 * dpr) g.fillText(`-${s} s`, x, fy + 16 * dpr); } g.textAlign = "left"; if (fh > 20 * dpr) { g.fillStyle = "#e6f1f4"; g.fillText("ŞİMDİ", sx + 5 * dpr, fy + 16 * dpr); g.fillStyle = "rgba(150,186,196,.75)"; g.textAlign = "right"; g.fillText(`SES %${Math.round(lv * 100)}`, W - 8 * dpr, fy + 16 * dpr); g.textAlign = "left"; }
    // kutu
    g.fillStyle = "rgba(2,5,9,.95)"; g.fillRect(bx, by, bw, bh); g.strokeStyle = "rgba(150,196,214,.5)"; g.lineWidth = dpr; g.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    g.save(); g.beginPath(); g.rect(bx, by, bw, bh); g.clip(); ball.draw(g, sx, by + bh * 0.45, Math.min(bw, bh) * 0.34, dpr, time, dt, { mode: st, level: Math.max(lv * 0.92, synthLevel(st, time) * 0.5), spec }); g.restore();
    bar += ((talk ? 0.3 + 0.7 * lv : 1) - bar) * Math.min(1, dt * 9); if (bandH) { const w = bw * 0.78; lit(g, bx + bw - w * bar + 6 * dpr, by - 7 * dpr, w * bar, 7 * dpr, dpr); }
    if (W > 640 * dpr && bandH) {   // büyük pencerede: son saniyelerin gerçek ses tayfı, arkaya doğru sıralanan ince çizgiler
      for (ridgeT += dt; ridgeT > 0.09; ridgeT -= 0.09) { ridge.unshift(spec ? Float32Array.from({ length: 48 }, (_, i) => spec[Math.floor((i / 48) * spec.length * 0.5)]) : new Float32Array(48)); if (ridge.length > 22) ridge.pop(); }
      const x0 = W * 0.17, x1 = bx - 26 * dpr, y0 = bandH + 44 * dpr, y1 = by2 - 24 * dpr, w = x1 - x0; g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "#0d233b"; g.fillRect(x0 - 14 * dpr, bandH + 6 * dpr, w + 22 * dpr, by2 - bandH - 16 * dpr); lit(g, x0 - 14 * dpr, bandH + 6 * dpr, (w + 22 * dpr) * 0.62, 4 * dpr, dpr); g.fillStyle = "rgba(196,228,240,.95)"; g.fillText("SES TAYFI", x0, bandH + 24 * dpr); g.fillStyle = "rgba(150,204,226,.4)"; g.fillRect(x0, bandH + 29 * dpr, w, dpr);
      for (let k = ridge.length - 1; k >= 0; k--) { const r = ridge[k], u = 1 - k / 22, y = y0 + (y1 - y0) * u, a = (y1 - y0) * 0.5, sk = (1 - u) * 34 * dpr; g.strokeStyle = `rgba(${Math.round(70 + 170 * u * u)},${Math.round(170 + 80 * u)},${Math.round(214 + 40 * u)},${0.2 + 0.75 * u * u})`; g.lineWidth = (0.8 + u * 1.1) * dpr; g.beginPath(); for (let i = 0; i < 48; i++) { const x = x0 + sk + ((w - sk * 1.4) * i) / 47, yy = y - Math.min(1, r[i] * 1.5) * a; i ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); }
    }
    if (bx > 74 * dpr) {   // küçük bilgi tablosu
      const rows = [["SAAT", new Date().toLocaleTimeString("tr-TR", { hour12: false })], ["DURUM", STATE[st] || up(st)], ["DİNLEME", L.live ? "SÜREKLİ" : L.wake ? "“HEY JARVIS”" : "DÜĞMEYLE"], ["BEYİN", L.brain || "—"], ["YANIT", L.ms ? secs(L.ms) : "—"], ["SES", "%" + Math.round(lv * 100)]], y0 = bandH + 10 * dpr, th = by2 - y0 - 12 * dpr, w = W > 640 * dpr ? W * 0.14 : bx - 18 * dpr, one = th / rows.length < 21 * dpr, rh = one ? 14 * dpr : Math.min((W > 640 * dpr ? 40 : 27) * dpr, th / rows.length); if (W > 640 * dpr && !one) { const q = g.createLinearGradient(0, bandH, 0, by2); q.addColorStop(0, "#17466a"); q.addColorStop(1, "#102f4e"); g.fillStyle = q; g.fillRect(0, bandH + 6 * dpr, W * 0.15, by2 - bandH - 16 * dpr); g.fillStyle = "rgba(120,186,214,.4)"; for (let i = 1; i < rows.length; i++) g.fillRect(0, y0 + i * rh - 5 * dpr, W * 0.15, dpr); }
      if (one) rows.slice(0, Math.floor(th / rh)).forEach(([k, v], i) => { const y = y0 + (i + 0.75) * rh; g.font = `500 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,176,190,.95)"; g.fillText(k, 9 * dpr, y); g.font = `600 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillStyle = "#eef7f9"; g.fillText(v, 9 * dpr + Math.min(52 * dpr, w * 0.42), y, w * 0.6); });
      else rows.forEach(([k, v], i) => { const y = y0 + i * rh; g.font = `500 ${Math.round(8 * dpr)}px ${COND}`; g.fillStyle = "rgba(127,176,190,.95)"; g.fillText(k, 9 * dpr, y + 8 * dpr, w); const vs = Math.round(Math.min((W > 640 * dpr ? 15 : 10.5) * dpr, rh * 0.5)); g.font = `600 ${vs}px ${COND}`; g.fillStyle = "#eef7f9"; g.fillText(v, 9 * dpr, y + 8 * dpr + Math.min(vs * 1.12, rh * 0.5), w); });
    }
  };
}

// --------------------------------------------------------------- BAĞLANTI
// düğüm yerleri ağ alanının oranı [x, y, w, h]: bilerek hizasız
const NODE_L = [[0.01, 0.05, 0.27, 0.165], [0.15, 0.315, 0.255, 0.15], [0.0, 0.6, 0.27, 0.15]];
const NODE_R = [[0.69, 0.02, 0.3, 0.17], [0.735, 0.305, 0.265, 0.15], [0.665, 0.6, 0.29, 0.15]];
/** Fişten sarkan kablo: aşağı iner, kendi ağırlığıyla kıvrılıp hedefe alttan girer. twin: yanında ikinci ince tel. */
function loop(g, x0, y0, x1, y1, dpr, { a = 0.55, w = 1, f = 1, time = 0, dots = 1, color = "196,232,246", sag = 46, side = 0, twin = false } = {}) {
  a = Math.min(1, a * 1.25); w *= 1.45;
  const low = Math.max(y0, y1) + sag * dpr, P = [x0, x0, x1 + side * sag * dpr, x1, y0, low, low, y1], at = (t) => [bez(P[0], P[1], P[2], P[3], t), bez(P[4], P[5], P[6], P[7], t)];
  g.strokeStyle = `rgba(${color},${a})`; g.lineWidth = w * dpr; g.beginPath(); g.moveTo(x0, y0); if (f >= 1) g.bezierCurveTo(P[1], P[5], P[2], P[6], x1, y1); else for (let i = 1; i <= 30 * f; i++) g.lineTo(...at(i / 30)); g.stroke();
  if (twin && f >= 1) { g.globalAlpha *= 0.5; g.lineWidth = 1.2 * dpr; g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(P[1] + 5 * dpr, P[5] + 16 * dpr, P[2] + 9 * dpr, P[6] + 11 * dpr, x1, y1); g.stroke(); g.globalAlpha /= 0.5; }
  g.fillStyle = `rgba(255,255,255,${Math.min(1, a + 0.3)})`; for (let i = 0; i < dots; i++) { const t = (time * 0.42 + i / dots) % 1; if (t > f) continue; const [x, y] = at(t); g.beginPath(); g.arc(x, y, (1.4 + w * 0.5) * dpr, 0, TAU); g.fill(); }
}
/**
 * Pencere ağı, çerçevesiz (film 1:20): fişlerinden kablo sarkan mini pencereler (ses, beyin, cihaz; son araçlar ya da projeler),
 * hepsi Jarvis halkasında birleşir. Üstte ışın penceresi (ışın: olay, çubuk: araç süresi), arkada büyük saydam mavi pencere,
 * altta gümüş levhada çalışan aracın adı ve adres kutusu.
 */
export function linkNet(c, ws) {
  const fit = canvasFitter(c), heat = new Map(); let big = "", bigT = 0;
  return (time, dt) => {
    const { g, W: W0, H: H0, dpr } = fit(); g.clearRect(0, 0, W0, H0); if (W0 < 60 || H0 < 60) return;
    const q = ws.inset?.("net") || { l: 0, r: 0, t: 0, b: 0 }, X = (q.l + 10) * dpr, Y = (q.t + 8) * dpr, W = W0 - X - (q.r + 16) * dpr, H = H0 - Y - (q.b + 6) * dpr; if (W < 130 * dpr || H < 110 * dpr) return;
    const now = performance.now(), L = ws.link || {}, act = ws.procs.filter((p) => !p.t1).at(-1), last = act || ws.procs.at(-1), recent = ws.procs.slice(-3).reverse(), busy = ws.state === "thinking" || ws.state === "acting", off = ws.state === "offline";
    const name = act ? toolLabel(act.name) : busy ? "DÜŞÜNÜYOR" : ws.state === "listening" ? "DİNLİYOR" : ws.state === "speaking" ? "KONUŞUYOR" : last ? toolLabel(last.name) : "JARVIS HAZIR"; if (name !== big) { big = name; bigT = time; }
    if (W > 740 * dpr && H > 440 * dpr) return wideNet(g, ws, { X, Y, W, H, dpr, time, dt, now, L, act, last, busy, off, big, bigT, heat });
    const lab = clamp(H * 0.2, 48 * dpr, 78 * dpr), gh = H - lab - 12 * dpr, hx = X + W * 0.5, hy = Y + gh * 0.74, R = clamp(Math.min(W * 0.055, gh * 0.1), 13 * dpr, 34 * dpr), box = ([x, y, w, h]) => [X + x * W, Y + y * gh, w * W, Math.max(h * gh, 32 * dpr)];
    // arkada büyük saydam pencere: başlık şeridi, açık bloklar, ince halka
    { const x = X - 4 * dpr, y = Y + gh * 0.47, w = W * 0.5, h = gh * 0.56, b = g.createLinearGradient(x, y, x + w * 0.4, y + h); b.addColorStop(0, "rgba(26,62,108,.5)"); b.addColorStop(1, "rgba(20,46,92,.4)"); g.fillStyle = b; g.fillRect(x, y, w, h); g.fillStyle = "rgba(70,116,164,.34)"; g.fillRect(x, y, w, 13 * dpr); g.fillRect(x + w - 11 * dpr, y + 13 * dpr, 11 * dpr, h - 13 * dpr); g.fillStyle = "rgba(196,220,232,.5)"; g.fillRect(x + w * 0.05, y + 20 * dpr, w * 0.6, 2.4 * dpr); g.fillStyle = "rgba(206,224,232,.32)"; g.fillRect(x + w * 0.16, y + 14 * dpr, 13 * dpr, 17 * dpr); g.fillStyle = "rgba(6,12,18,.42)"; g.fillRect(x + w * 0.66, y + 24 * dpr, w * 0.29, h - 34 * dpr); g.strokeStyle = "rgba(126,168,214,.4)"; g.lineWidth = dpr; g.beginPath(); g.arc(x + w * 0.35, y + h * 0.6, Math.min(w, h) * 0.24, 0, TAU); g.stroke(); }
    // arkadan geçen kablolar: öndeki pencerelere (terminal, ses, proje) uzanır
    if (q.l > 20) loop(g, 0, Y + gh * 0.42, hx - R, hy, dpr, { a: 0.3 + (act ? 0.4 : 0), time: time * 0.7, dots: 2, sag: 70 }); if (q.t > 20) cable(g, X + W * 0.62, 0, X + W * 0.56, Y + 2 * dpr, dpr, { a: 0.34 + (ws.state === "speaking" ? 0.5 : 0), time, dots: 1, vert: true, fan: false });
    const chars = (w) => Math.floor((w - 9 * dpr) / (5.4 * dpr));
    const cards = [["SES", STATE[ws.state] || up(ws.state), ws.lastSay ? "“" + ws.lastSay + "”" : "“Hey Jarvis” deyin ya da yazın", ws.state === "listening" || ws.state === "speaking"], ["BEYİN", L.ms ? secs(L.ms) : "", [L.brain || "—", L.model || "", ...(busy ? ["yanıt bekleniyor…"] : [])].filter(Boolean), ws.state === "thinking"], [up(L.where || "BU CİHAZ"), L.live ? "CANLI" : "", [L.host || location.host || "yerel", L.version ? "sürüm " + L.version : ""].filter(Boolean), false]];
    const wires = [], B = ws.bench, list = recent.length ? recent : (B?.list || []).filter((p) => p.path !== B.prj?.src?.path).slice(0, 3).map((p) => ({ prj: p }));
    cards.forEach(([t, tag, lines, on], i) => { const h = heat.get(t) || 0, k = h + ((on ? 1 : 0.1) - h) * Math.min(1, dt * 4), [x, y, w, hh] = box(NODE_L[i]); heat.set(t, k); wires.push(() => { const [px, py] = mini(g, x, y, w, hh, dpr, { title: t, tag, lines: Array.isArray(lines) ? lines : wrap(lines, chars(w)), hot: k, f: on ? null : 1, time }); return [px, py, hx - R, hy, { a: 0.42 + k * 0.5, w: 1 + k * 0.7, time: time * (1 + k), dots: on ? 3 : 1, side: -1, sag: 30 + i * 15, twin: i !== 1 }]; }); });
    list.forEach((p, i) => {
      const [x, y, w, h] = box(NODE_R[i]), run = !p.prj && !p.t1, age = p.t0 ? (now - p.t0) / 1000 : 9;
      wires.push(() => {
        let pt; if (p.prj) { const iw = Math.round(Math.min(w * 0.55, h * 1.15)), ih = Math.round(h - 15 * dpr), img = iw > 20 && ih > 14 ? B.thumb(`${p.prj.path}|${(p.prj.files || []).length}|n`, iw, ih, (z) => B.miniature(p.prj, z, iw, ih, dpr)) : null; pt = mini(g, x, y, w, h, dpr, { title: up(p.prj.name), lines: ["PROJE", (p.prj.files || []).length + " dosya"], f: 1, time, img }); }
        else pt = mini(g, x, y, w, h, dpr, { title: toolLabel(p.name), tag: secs((p.t1 || now) - p.t0), lines: wrap(run ? p.info || p.name : p.out || p.info || "tamam", chars(w)), hot: run ? 1 : clamp(1 - (now - p.t1) / 2500, 0, 1) * 0.8, bad: p.ok === false, a: clamp(age / 0.3, 0, 1), f: run ? null : 1, time });
        return [...pt, hx + R, hy, { a: run ? 0.95 : 0.45, w: run ? 1.9 : 1, f: clamp(age / 0.45, 0, 1), time: time * (run ? 2 : 0.8), dots: run ? 4 : 1, color: p.ok === false ? "226,110,98" : undefined, side: 1, sag: 30 + i * 14, twin: i === 0 }];
      });
    });
    const ends = wires.map((f) => f()), [sx, sy, sw, sh] = box([0.345, 0, 0.3, 0.4]); burst(g, ws, sx, sy, sw, sh, dpr, time);
    for (const [x0, y0, x1, y1, o] of ends) loop(g, x0, y0, x1, y1, dpr, Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))); if (ends.length > 3) { const [x, y] = ends[3]; loop(g, sx + sw * 0.5, sy + sh + 7 * dpr, x, y, dpr, { a: 0.42, sag: 34, time: time * 0.6, dots: 1 }); }
    ring(g, hx, hy, R * (1 + (busy ? 0.07 * Math.sin(time * 9) : 0)), R, dpr, time);
    // gümüş levha: çalışan (ya da son) araç
    const bad = last?.ok === false && !act && !busy, y = Y + H - lab, strip = clamp(lab * 0.19, 10 * dpr, 13 * dpr), two = W > 330 * dpr, pw = two ? W * 0.56 : W; plate(g, X, y, dpr, { text: big, head: "BAĞLANTI", tail: act ? "SÜRÜYOR · " + secs(now - act.t0) : bad ? "HATA" : last ? "TAMAM · " + secs((last.t1 || now) - last.t0) : `${(ws.on ? ws.wins?.size : ws.deckWins) || 0} PENCERE`, h: lab - strip - 14 * dpr, strip, min: pw * 0.72, fit: pw, bad, chars: Math.ceil((time - bigT) * 26) });
    segBar(g, X, y + lab - 7 * dpr, pw, 5 * dpr, act || busy ? (ws.planF ?? null) : 1, time, { dpr, color: bad ? "214,90,76" : undefined });
    if (two) {   // adres kutusu
      const x = X + W * 0.62, w = W * 0.38, h = lab, warn = off || bad, yb = y + 9 * dpr, hb = h - 25 * dpr; g.fillStyle = "rgba(74,96,106,.62)"; g.fillRect(x, y - 1 * dpr, w, 9 * dpr); g.fillStyle = "rgba(190,210,216,.5)"; for (const u of [0.12, 0.62]) g.fillRect(x + w * u, y - dpr, dpr, 9 * dpr); g.fillStyle = "rgba(4,8,12,.86)"; g.fillRect(x + 3 * dpr, yb, w - 6 * dpr, hb); g.strokeStyle = "rgba(150,180,190,.4)"; g.lineWidth = dpr; g.strokeRect(x + 3 * dpr + 0.5, yb + 0.5, w - 6 * dpr - 1, hb - 1);
      const fs = clamp(hb * 0.3, 7.5 * dpr, 10 * dpr); g.textBaseline = "middle"; g.font = `500 ${Math.round(fs)}px ${COND}`; g.fillStyle = "rgba(130,164,176,.95)"; g.fillText(up(L.host || L.where || "ADRES"), x + 9 * dpr, yb + hb * 0.26, w * 0.5); g.textAlign = "right"; g.fillStyle = warn ? "#e2574a" : "rgba(150,214,190,.95)"; g.font = `600 ${Math.round(fs)}px ${COND}`; g.fillText(off ? "KOPUK" : bad ? "HATA" : L.live ? "CANLI" : "BAĞLI", x + w - 9 * dpr, yb + hb * 0.26); g.textAlign = "left"; g.fillStyle = "rgba(78,140,196,.95)"; g.fillRect(x + 9 * dpr, yb + hb * 0.46, w * 0.34, 1.8 * dpr);
      g.font = `300 ${Math.round(clamp(hb * 0.42, 9 * dpr, 15 * dpr))}px ${COND}`; g.fillStyle = "#e8f0f3"; g.fillText(location.host || "yerel", x + 9 * dpr, yb + hb * 0.74, w - 18 * dpr); g.textBaseline = "alphabetic"; whiteBar(g, x + w * 0.2, y + h - 12 * dpr, w * 0.72, 10 * dpr, act || busy ? ws.planF ?? (time * 0.25) % 1 : 1);
    }
  };
}
/** Geniş ağda pencerelerin yeri [x, y, büyüklük]: soldakiler Jarvis'in kendisi ve cihazlar, ortadakiler araçlar (yenisi halkaya yakın ve büyük). */
const SPOT_L = [[0.015, 0.055, 1], [0.165, 0.02, 0.92], [0.09, 0.225, 0.88], [0.0, 0.40, 0.96], [0.315, 0.075, 0.9]], SPOT_T = [[0.345, 0.515, 1.36], [0.265, 0.29, 1.04], [0.0, 0.635, 1], [0.155, 0.47, 0.92], [0.475, 0.735, 0.92]];
/**
 * Bağlantı ağı bütün sahneyi kaplayınca (film 1:20, sol monitör): dağınık küçük pencereler, uzun sarkan kablolar, sol altta büyük saydam
 * pencere, ortada ışın penceresi, sağda gümüş levha ve adres kutusu. Pencerelerdeki her satır gerçektir: durum, model, ölçüm, araç sonucu, proje.
 */
function wideNet(g, ws, { X, Y, W, H, dpr, time, dt, now, L, act, last, busy, off, big, bigT, heat }) {
  const B = ws.bench, T = ws.tele, bw = clamp(W * 0.128, 104 * dpr, 190 * dpr), bh = clamp(H * 0.098, 54 * dpr, 92 * dpr), hx = X + W * 0.305, hy = Y + H * 0.845, R = clamp(H * 0.05, 26 * dpr, 46 * dpr), chars = (w) => Math.floor((w * 0.82 - 9 * dpr) / (5.4 * dpr)), at = ([x, y, k]) => [X + x * W, Y + y * H, bw * k, bh * k];
  blueRoom(g, ws, X + W * 0.02, Y + H * 0.455, W * 0.425, H * 0.52, dpr, time);
  const cpu = T.cpu.at(-1), ram = T.ram.at(-1), F = ws.day?.() || {}, prj = B?.prj && !B.prj.sample ? B.prj : null, S = STATE[ws.state] || up(ws.state), own = [
    ["SES", S, ws.lastSay ? "“" + ws.lastSay + "”" : "“Hey Jarvis” deyin ya da yazın", ws.state === "listening" || ws.state === "speaking"], ["BEYİN", L.ms ? secs(L.ms) : "", [L.brain || "—", L.model || "", ...(busy ? ["yanıt bekleniyor…"] : [])].filter(Boolean), ws.state === "thinking"],
    [up(L.where || "BU CİHAZ"), L.live ? "CANLI" : "", [L.host || location.host || "yerel", Number.isFinite(cpu) ? `işlemci %${Math.round(cpu)} · bellek %${Math.round(ram || 0)}` : L.version ? "sürüm " + L.version : ""].filter(Boolean), false],
    F.next ? ["GÜNÜNÜZ", F.next.when || "", F.next.text, false] : null, prj ? ["PROJE", (prj.parts || prj.components || []).length ? (prj.parts || prj.components).length + " PARÇA" : "", up(prj.name), false, prj] : null].filter(Boolean);
  const wires = [], drawn = ws.procs.slice(-SPOT_T.length).reverse(), fill = drawn.length < 3 ? (B?.list || []).filter((p) => p.path !== B.prj?.src?.path).slice(0, 4 - drawn.length).map((p) => ({ prj: p })) : [];
  own.forEach(([t, tag, lines, on, pr], i) => { const h = heat.get(t) || 0, k = h + ((on ? 1 : 0.1) - h) * Math.min(1, dt * 4), [x, y, w, hh] = at(SPOT_L[i]); heat.set(t, k); wires.push(() => [...mini(g, x, y, w, hh, dpr, { title: t, tag, lines: Array.isArray(lines) ? lines : wrap(lines, chars(w)), hot: k, f: on ? null : 1, time, img: pr ? shot(B, B.list.find((p) => p.name === pr.name), w, hh, dpr) : null }), hx - R, hy, { a: 0.4 + k * 0.5, w: 1 + k * 0.8, time: time * (1 + k), dots: on ? 3 : 1, side: -1, sag: 26 + i * 17, twin: i % 2 === 0 }]); });
  [...drawn, ...fill].forEach((p, i) => {
    const [x, y, w, h] = at(SPOT_T[i + (drawn.length ? 0 : 1)] || SPOT_T.at(-1)), run = !p.prj && !p.t1, age = p.t0 ? (now - p.t0) / 1000 : 9;
    wires.push(() => { const pt = p.prj ? mini(g, x, y, w, h, dpr, { title: up(p.prj.name), lines: ["PROJE", (p.prj.files || []).length + " dosya"], f: 1, time, img: shot(B, p.prj, w, h, dpr) }) : mini(g, x, y, w, h, dpr, { title: toolLabel(p.name), tag: secs((p.t1 || now) - p.t0), lines: wrap(run ? p.info || p.name : p.out || p.info || "tamam", chars(w)), hot: run ? 1 : clamp(1 - (now - p.t1) / 2500, 0, 1) * 0.8, bad: p.ok === false, a: clamp(age / 0.3, 0, 1), f: run ? null : 1, time }); return [...pt, hx + R, hy, { a: run ? 0.95 : 0.46, w: run ? 2 : 1, f: clamp(age / 0.45, 0, 1), time: time * (run ? 2 : 0.8), dots: run ? 4 : 1, color: p.ok === false ? "226,110,98" : undefined, side: 1, sag: 26 + i * 16, twin: i < 2 }]; });
  });
  const ends = wires.map((f) => f()), sx = X + W * 0.475, sy = Y + H * 0.015, sw = W * 0.255, sh = H * 0.43; burst(g, ws, sx, sy, sw, sh, dpr, time);
  for (const [x0, y0, x1, y1, o] of ends) loop(g, x0, y0, x1, y1, dpr, Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))); for (const [a, b, z] of [[0, 1, 30], [2, 0, 52]]) if (ends[a] && ends[b]) loop(g, ends[a][0], ends[a][1], ends[b][0], ends[b][1], dpr, { a: 0.3, sag: z, time: time * 0.5, dots: 1 });
  loop(g, sx + sw * 0.2, sy + sh + 7 * dpr, hx + R, hy, dpr, { a: act ? 0.8 : 0.42, w: act ? 1.6 : 1, sag: 60, side: 1, time: time * (act ? 1.4 : 0.6), dots: act ? 3 : 1, twin: true });
  ring(g, hx, hy, R * (1 + (busy ? 0.07 * Math.sin(time * 9) : 0)), R, dpr, time);
  // sağ orta: gümüş levha, ince çubuk, adres kutusu, görev çubuğu
  const bad = last?.ok === false && !act && !busy, px = X + W * 0.60, py = Y + H * 0.50, pw = W * 0.385, ph = clamp(H * 0.105, 58 * dpr, 96 * dpr), strip = clamp(ph * 0.17, 10 * dpr, 14 * dpr);
  plate(g, px, py, dpr, { text: big, head: "BAĞLANTI", tail: act ? "SÜRÜYOR · " + secs(now - act.t0) : bad ? "HATA" : last ? "TAMAM · " + secs((last.t1 || now) - last.t0) : `${ws.wins?.size || 0} PENCERE`, h: ph - strip, strip, min: pw * 0.6, fit: pw, bad, chars: Math.ceil((time - bigT) * 26) }); segBar(g, px, py + ph + 9 * dpr, pw * 0.86, 7 * dpr, act || busy ? (ws.planF ?? null) : 1, time, { dpr, color: bad ? "214,90,76" : undefined });
  const ax = px + W * 0.03, ay = py + ph + 34 * dpr, aw = W * 0.25, ah = clamp(H * 0.12, 62 * dpr, 100 * dpr), warn = off || bad; g.fillStyle = "rgba(84,108,118,.62)"; g.fillRect(ax, ay, aw, 13 * dpr); g.fillStyle = "rgba(196,214,220,.5)"; for (const u of [0.16, 0.5, 0.83]) g.fillRect(ax + aw * u, ay, dpr, 13 * dpr); g.fillStyle = "rgba(4,8,12,.84)"; g.fillRect(ax + 3 * dpr, ay + 15 * dpr, aw - 6 * dpr, ah - 15 * dpr); g.strokeStyle = "rgba(150,180,190,.45)"; g.lineWidth = dpr; g.strokeRect(ax + 3.5 * dpr, ay + 15.5 * dpr, aw - 7 * dpr, ah - 16 * dpr);
  g.textBaseline = "alphabetic"; g.font = `500 ${Math.round(10.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(140,172,184,.95)"; g.fillText(up(L.host || L.where || "ADRES"), ax + 12 * dpr, ay + 30 * dpr, aw * 0.5); g.textAlign = "right"; g.font = `600 ${Math.round(10.5 * dpr)}px ${COND}`; g.fillStyle = warn ? "#e2574a" : "rgba(150,214,190,.95)"; g.fillText(off ? "KOPUK" : bad ? "HATA" : L.live ? "CANLI" : "BAĞLI", ax + aw - 12 * dpr, ay + 30 * dpr); g.textAlign = "left"; g.fillStyle = "rgba(78,140,196,.95)"; g.fillRect(ax + 12 * dpr, ay + 37 * dpr, aw * 0.36, 2.4 * dpr); g.font = `300 ${Math.round(clamp(ah * 0.26, 15 * dpr, 24 * dpr))}px ${COND}`; g.fillStyle = "#e8f0f3"; g.fillText(location.host || "yerel", ax + 12 * dpr, ay + ah * 0.8, aw - 24 * dpr); whiteBar(g, ax + aw * 0.16, ay + ah + 9 * dpr, aw * 0.74, 12 * dpr, act || busy ? ws.planF ?? (time * 0.25) % 1 : 1);
  // sağ altta son olaylar: küçük, soluk satırlar
  const ox = X + W * 0.745, oy = ay + ah + 40 * dpr, n = Math.floor((Y + H - oy - 4 * dpr) / (13 * dpr)); if (n > 1) ws.lines.slice(-n).forEach((l, i) => { const fresh = clamp(1 - (Date.now() - (l[3] || 0)) / 6000, 0, 1); g.font = `${Math.round(8.5 * dpr)}px ${MONO}`; g.fillStyle = `rgba(176,206,216,${0.42 + fresh * 0.55})`; g.fillText(l[0], ox, oy + i * 13 * dpr); g.fillText(String(l[2]).slice(0, Math.max(8, Math.floor((W * 0.25 - 62 * dpr) / (5.2 * dpr)))), ox + 58 * dpr, oy + i * 13 * dpr); });
}
/** Ağın arkasındaki büyük mavi pencere (film 1:22): cetvelli başlık, beyaz çizgi ve karo (son yanıtın dokusu), halka (dakikanın geçen kısmı), sağda koyu alan ve son olayların dikey çizgisi. */
function blueRoom(g, ws, x, y, w, h, dpr, time) {
  const s = 17 * dpr, xm = x + w * 0.64, re = 13 * dpr, d = new Date(), foot = 15 * dpr, b = g.createLinearGradient(x, y, x + w * 0.5, y + h); h -= foot; b.addColorStop(0, "#1a5286"); b.addColorStop(0.5, "#1c4f8a"); b.addColorStop(1, "#153c70"); g.fillStyle = "rgba(3,8,14,.94)"; g.fillRect(x - 24 * dpr, y - 2 * dpr, w + 27 * dpr, h + foot + 2 * dpr); g.fillStyle = b; g.fillRect(x, y, w, h);
  const lit = (X, Y, ww, hh) => { g.save(); g.shadowColor = "rgba(150,222,248,.8)"; g.shadowBlur = 7 * dpr; g.fillStyle = "#fbfeff"; g.fillRect(X, Y, ww, hh); g.restore(); };
  g.fillStyle = "#2f6f96"; g.fillRect(x, y, w, s); g.fillStyle = "rgba(226,244,250,.85)"; for (let i = 0; i * 8 * dpr < w; i++) g.fillRect(x + i * 8 * dpr, y + s * (i % 5 ? 0.6 : 0.36), dpr, s * (i % 5 ? 0.24 : 0.48)); g.fillRect(x, y + s, w, 1.4 * dpr); lit(x + w * 0.03, y + s * 2.1, w * 0.58, 2.4 * dpr);
  // karo: son yanıtın sözcükleri
  const say = String(ws.lines.filter((l) => l[1] === "ai").at(-1)?.[2] || "").split(/\s+/), tw = clamp(w * 0.075, 18 * dpr, 40 * dpr), th = clamp(h * 0.2, 34 * dpr, 96 * dpr), tx = x + w * 0.13, ty = y + s * 1.4; lit(tx, ty, tw, th); for (let i = 0; i < 8; i++) { g.fillStyle = i % 4 === 1 ? "#35b4c4" : "rgba(50,92,112,.55)"; g.fillRect(tx + 3 * dpr, ty + th * (0.08 + i * 0.11), (tw - 6 * dpr) * clamp((say[i % say.length] || "").length / 9, 0.2, 1), 1.6 * dpr); }
  // halka: dakikanın geçen kısmı
  const cx = x + w * 0.33, cy = y + h * 0.62, r = Math.min(w * 0.17, h * 0.21); g.strokeStyle = "rgba(150,200,240,.5)"; g.lineWidth = 1.6 * dpr; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); g.strokeStyle = "rgba(214,240,250,.85)"; g.lineWidth = 2.4 * dpr; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + ((d.getSeconds() + d.getMilliseconds() / 1000) / 60) * TAU); g.stroke();
  // sağ alan: koyu, dikey zaman çizgisi, son olaylar
  g.fillStyle = "#0c1826"; g.fillRect(xm, y + s + 3 * dpr, x + w - re - xm, h - s - 3 * dpr); const lx = xm + (x + w - re - xm) * 0.36, gap = 23 * dpr, y1 = y + h - 16 * dpr, L = ws.lines.filter((l) => l[1] !== "out").slice(-Math.max(1, Math.floor((h - s - 40 * dpr) / gap))); g.save(); g.shadowColor = "rgba(170,186,90,.7)"; g.shadowBlur = 7 * dpr; g.fillStyle = "#8a9655"; g.fillRect(lx - 1.2 * dpr, y + s + h * 0.05, 2.4 * dpr, h * 0.86); g.restore();
  g.textBaseline = "alphabetic"; g.font = `600 ${Math.round(8.5 * dpr)}px ${COND}`; L.forEach((l, i) => { const Y = y1 - (L.length - 1 - i) * gap, k = clamp(1 - (Date.now() - (l[3] || 0)) / 5000, 0, 1); g.fillStyle = l[1] === "err" ? "#ff6a58" : k > 0 ? "#f6ffd4" : "#c6d198"; g.beginPath(); g.arc(lx, Y, (2.6 + k * 2) * dpr, 0, TAU); g.fill(); g.fillStyle = `rgba(206,228,240,${0.6 + k * 0.4})`; g.fillText(l[0].slice(0, 5), lx + 9 * dpr, Y + 3 * dpr, x + w - re - lx - 12 * dpr); });
  // sağda parlak kenar, solda ray, altta kalın çubuk
  const q = g.createLinearGradient(x + w - re, 0, x + w, 0); q.addColorStop(0, "#1e4f78"); q.addColorStop(1, "#4a9cc4"); g.fillStyle = q; g.fillRect(x + w - re, y + s, re, h - s); lit(x + w - re * 0.7, y + h * 0.44, 4.5 * dpr, h * 0.16); g.fillStyle = "rgba(150,196,216,.45)"; g.fillRect(x - 12 * dpr, y + 4 * dpr, dpr, h - 8 * dpr); lit(x - 15 * dpr, y + h * 0.05, 6 * dpr, h * 0.17); lit(x - 15 * dpr, y + h * 0.64, 6 * dpr, h * 0.2);
  g.fillStyle = "rgba(120,170,192,.5)"; g.fillRect(x, y + h + foot * 0.5, w * 0.94, dpr); lit(x + w * 0.3, y + h + foot * 0.28, w * 0.44 * (0.25 + 0.75 * (ws.planF ?? 1)), 6 * dpr); g.strokeStyle = "rgba(170,214,232,.55)"; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
/** Projenin küçük çizimi (mini pencerenin sağında). */
function shot(B, p, w, h, dpr) { if (!p || !B?.thumb) return null; const iw = Math.round(Math.min(w * 0.55, h * 1.15)), ih = Math.round(h - 15 * dpr); return iw > 20 && ih > 14 ? B.thumb(`${p.path}|${(p.files || []).length}|n`, iw, ih, (z) => B.miniature(p, z, iw, ih, dpr)) : null; }
/** Jarvis halkası: iki yay, iki beyaz uç. */
function ring(g, x, y, pr, R, dpr, time) {
  const turn = Math.sin(time * 0.5) * 0.35; g.fillStyle = "rgba(6,12,18,.82)"; g.beginPath(); g.arc(x, y, pr, 0, TAU); g.fill(); g.strokeStyle = "rgba(238,246,248,.96)"; g.lineWidth = Math.max(1.6 * dpr, pr * 0.1); for (const a of [-1.15, Math.PI - 1.15]) { g.beginPath(); g.arc(x, y, pr, a + turn, a + turn + 2.3); g.stroke(); } g.strokeStyle = "rgba(117,164,173,.6)"; g.lineWidth = dpr; g.beginPath(); g.arc(x, y, pr * 0.8, 0, TAU); g.stroke();
  g.fillStyle = "#fff"; for (const s of [-1, 1]) { g.beginPath(); g.arc(x + s * R, y, 3 * dpr, 0, TAU); g.fill(); } g.font = `600 ${Math.round(clamp(pr * 0.44, 6.5 * dpr, 15 * dpr))}px ${COND}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("JARVIS", x, y + dpr * 0.5); g.textAlign = "left"; g.textBaseline = "alphabetic";
}
/** Işın penceresi: üst üçte biri petrol; tek noktadan çıkan ışınlar son olaylara, beyaz çubuklar son araçlara (boyu süresi) gider. */
function burst(g, ws, x, y, w, h, dpr, time) {
  const now = performance.now(), t = Date.now(), ev = ws.lines.slice(-26), ps = ws.procs.slice(-5), B = ws.bench, ox = x + w * 0.3, oy = y + h * 0.52, foot = 6 * dpr; g.fillStyle = "rgba(4,8,12,.88)"; g.fillRect(x - 4 * dpr, y - 3 * dpr, w + 8 * dpr, h + foot + 4 * dpr); let q = g.createLinearGradient(0, y, 0, y + h * 0.3); q.addColorStop(0, "#3aa6b4"); q.addColorStop(1, "#1d6a7c"); g.fillStyle = q; g.fillRect(x, y, w, h * 0.3); q = g.createLinearGradient(x, y + h * 0.3, x + w, y + h); q.addColorStop(0, "rgba(8,12,16,.6)"); q.addColorStop(1, "rgba(16,30,52,.85)"); g.fillStyle = q; g.fillRect(x, y + h * 0.3, w, h * 0.7); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  ev.forEach((l, i) => { const fresh = clamp(1 - (t - (l[3] || 0)) / 4000, 0, 1), rt = i % 3 === 1, ex = rt ? x + w : x + w * (0.03 + ((i * 0.618) % 1) * 0.95), ey = rt ? y + h * (0.04 + ((i * 0.618) % 1) * 0.7) : y; g.strokeStyle = `rgba(214,230,234,${0.22 + fresh * 0.7})`; g.lineWidth = (0.8 + fresh) * dpr; g.beginPath(); g.moveTo(ox, oy); g.quadraticCurveTo((ox + ex) / 2, (oy + ey) / 2 - (rt ? h * 0.08 : 0), ex, ey); g.stroke(); if (i === ev.length - 1) { const u = (time * 0.6) % 1; g.fillStyle = "#fff"; g.beginPath(); g.arc(ox + (ex - ox) * u, oy + (ey - oy) * u - (rt ? h * 0.16 * u * (1 - u) : 0), 2.2 * dpr, 0, TAU); g.fill(); } });
  const bars = [...ps.slice().reverse().map((p) => ({ v: clamp(Math.log10(Math.max(10, (p.t1 || now) - p.t0)) / 5, 0.1, 1), on: !p.t1, bad: p.ok === false, name: toolLabel(p.name) })), ...(B?.list || []).map((p) => ({ v: clamp((p.files || []).length / 12, 0.1, 1), name: up(p.name) }))].slice(0, 5);
  bars.forEach((b, i) => { const bx = ox + w * (0.04 + 0.13 * ((i * 2) % 3)), by = oy + h * (0.06 + i * 0.085), bw = w * 0.42 * b.v; g.strokeStyle = "rgba(200,220,226,.4)"; g.lineWidth = 0.8 * dpr; g.beginPath(); g.moveTo(ox, oy); g.lineTo(bx, by); g.stroke(); g.fillStyle = b.bad ? "rgba(226,96,84,.95)" : b.on ? "#fff" : "rgba(222,234,237,.85)"; g.fillRect(bx, by - 2.4 * dpr, bw * (b.on ? 0.4 + 0.6 * ((time * 0.8) % 1) : 1), 4.8 * dpr); if (h > 200 * dpr) { g.font = `600 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(196,224,236,.9)"; g.fillText(b.name || "", bx, by + 13 * dpr, x + w - bx - 6 * dpr); } });
  g.strokeStyle = "rgba(230,240,243,.8)"; g.lineWidth = 1.2 * dpr; g.beginPath(); g.moveTo(x, y + h * 0.17); g.lineTo(x + w * 0.62, y + h * 0.17); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x + w * 0.62, y + h * 0.17, 3 * dpr, 0, TAU); g.fill(); g.beginPath(); g.arc(ox, oy, 2 * dpr, 0, TAU); g.fill(); g.restore();
  g.strokeStyle = "rgba(196,216,222,.5)"; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); g.save(); g.shadowColor = "rgba(150,222,248,.8)"; g.shadowBlur = 7 * dpr; g.fillStyle = "#fbfeff"; g.fillRect(x + w * 0.03, y + h + foot - dpr, w * 0.56, 6 * dpr); g.fillRect(x + w * 0.86, y + h + foot - dpr, w * 0.08, 6 * dpr); g.restore(); for (const u of [0, 1]) { g.beginPath(); g.arc(x + w * u, y + h + 1.5 * dpr, 1.6 * dpr, 0, TAU); g.fill(); }
}

// --------------------------------------------------------------- İŞLEMLER
/**
 * Akış şelalesi (film 1:06, sol üst pencere): mavi zeminde turkuaz çubuklar ve tek noktadan yelpaze gibi çıkan ince eğriler.
 * İş varken her çubuk bir araç çağrısıdır (yeri başlangıcı, boyu süresi); iş yokken çubuklar son olaylardır (boyu metnin uzunluğu).
 */
export function flowBoard(c, ws) {
  const fit = canvasFitter(c); let bg = null, bk = "";
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return;
    if (bk !== W + "x" + H) { bk = W + "x" + H; bg = g.createLinearGradient(0, 0, W * 0.6, H); bg.addColorStop(0, "rgba(12,40,58,.72)"); bg.addColorStop(0.6, "rgba(20,66,92,.74)"); bg.addColorStop(1, "rgba(26,84,112,.72)"); } g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const now = performance.now(), foot = 9 * dpr, top = 15 * dpr, rows = Math.max(3, Math.floor((H - top - foot - 4 * dpr) / (15 * dpr))), list = ws.procs.slice(-rows), lab = clamp(W * 0.3, 80 * dpr, 150 * dpr), x0 = lab + W * 0.12, x1 = W - 8 * dpr, rh = Math.min(19 * dpr, (H - top - foot - 4 * dpr) / Math.max(rows, 1)), live = list.some((p) => !p.t1);
    if (!list.length) return idle(g, W, H, dpr, foot, time);
    const end = live ? now : Math.max(...list.map((p) => p.t1)) + 400, start = Math.min(...list.map((p) => p.t0)), span = Math.max(1200, end - start), X = (t) => x0 + clamp((t - start) / span, 0, 1) * (x1 - x0);
    g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; g.lineWidth = 1; const nk = clamp(Math.floor((x1 - x0) / (52 * dpr)), 2, 6); for (let k = 0; k <= nk; k++) { const x = x0 + ((x1 - x0) * k) / nk; g.strokeStyle = "rgba(150,200,214,.14)"; g.beginPath(); g.moveTo(x, top); g.lineTo(x, H - foot - 3 * dpr); g.stroke(); g.fillStyle = "rgba(170,206,216,.85)"; g.textAlign = k === nk ? "right" : "center"; g.fillText(k === nk ? (live ? "ŞİMDİ" : "SON") : "-" + secs((span * (nk - k)) / nk).replace(" ", ""), x, 10 * dpr); } g.textAlign = "left";
    const hy = top + (list.length * rh) / 2;
    list.forEach((p, i) => {
      const y = top + i * rh, run = !p.t1, a = X(p.t0), b = Math.max(a + 4 * dpr, X(p.t1 || now)), cy = y + rh / 2, bad = p.ok === false, bh = Math.max(3 * dpr, rh * 0.36);
      g.strokeStyle = run ? "rgba(240,248,250,.95)" : "rgba(170,206,214,.42)"; g.lineWidth = (run ? 1.5 : 0.9) * dpr; g.beginPath(); g.moveTo(lab, hy); g.bezierCurveTo(lab + (a - lab) * 0.55, hy, lab + (a - lab) * 0.4, cy, a, cy); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(a, cy, 1.9 * dpr, 0, TAU); g.fill();
      g.fillStyle = bad ? "rgba(214,66,52,.9)" : run ? "rgba(240,248,250,.97)" : "rgba(72,176,192,.95)"; g.fillRect(a, cy - bh / 2, b - a, bh); g.fillStyle = "rgba(220,244,248,.6)"; if (!run && !bad) g.fillRect(a, cy - bh / 2, b - a, dpr);
      g.font = `600 ${Math.round(clamp(rh * 0.62, 8 * dpr, 11 * dpr))}px ${COND}`; g.fillStyle = run ? "#fff" : bad ? "#ff9d90" : "rgba(214,232,237,.95)"; g.fillText(toolLabel(p.name), 7 * dpr, cy + rh * 0.2, lab - 16 * dpr); const tx = secs((p.t1 || now) - p.t0); g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(190,220,228,.95)"; if (b + 44 * dpr < x1) g.fillText(tx, b + 5 * dpr, cy + 3 * dpr); else { g.textAlign = "right"; g.fillText(tx, a - 5 * dpr, cy + 3 * dpr); g.textAlign = "left"; }
    });
    g.fillStyle = "#fff"; g.beginPath(); g.arc(lab, hy, 3.2 * dpr, 0, TAU); g.fill(); segBar(g, 0, H - foot, W, 7 * dpr, live ? (ws.planF ?? null) : 1, time, { dpr, label: live ? "SÜRÜYOR" : "TAMAM" });
  };
  function idle(g, W, H, dpr, foot, time) {
    const t = Date.now(), ev = ws.lines.slice(-14), n = ev.length, band = Math.max(20 * dpr, H * 0.16), h = H - band, P = [W * 0.17, h * 0.8]; g.lineWidth = 0.9 * dpr;
    const at = ev.map((l, i) => { const len = clamp(String(l[2] || "").length / 70, 0.1, 1) * W * 0.26; return [W * (0.03 + 0.31 * ((i * 2) % 3) + 0.03 * ((i * 7) % 4)), 11 * dpr + (((i * 3) % 7) / 7) * (h - 14 * dpr), len, l]; });
    at.forEach(([x, y], i) => { const q = 0.16 + 0.3 * clamp(1 - (t - (at[i][3][3] || 0)) / 6000, 0, 1); g.strokeStyle = `rgba(190,222,230,${q})`; g.beginPath(); g.moveTo(...P); g.bezierCurveTo(P[0] + (x - P[0]) * 0.2, P[1] - (P[1] - y) * 0.55, x - W * 0.05, y + (P[1] - y) * 0.12, x, y); g.stroke(); });
    at.forEach(([x, y, w, l], i) => { const fresh = clamp(1 - (t - (l[3] || 0)) / 6000, 0, 1), last = i === n - 1; g.fillStyle = last || fresh > 0.3 ? "rgba(226,246,250,.97)" : "rgba(70,178,196,.95)"; g.fillRect(x, y, w, 2.6 * dpr); g.font = `500 ${Math.round(7.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(200,226,234,.75)"; if (H > 130 * dpr) g.fillText(`${l[0]} ${l[1] || ""}`, x, y - 2 * dpr); });
    const L = ev.at(-1), bx = W * 0.13, bw = W * 0.56, bh = Math.max(24 * dpr, h * 0.26), by = h - bh; g.fillStyle = "rgba(122,166,186,.34)"; g.fillRect(bx, by, bw, bh); g.fillStyle = "rgba(4,9,14,.92)"; g.fillRect(0, h, W, band - foot); const u = (time * 0.5) % 1; if (at.length) { const [x, y] = at.at(-1); g.fillStyle = "#fff"; g.beginPath(); g.arc(bez(P[0], P[0] + (x - P[0]) * 0.2, x - W * 0.05, x, u), bez(P[1], P[1] - (P[1] - y) * 0.55, y + (P[1] - y) * 0.12, y, u), 1.8 * dpr, 0, TAU); g.fill(); }
    g.font = `600 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "#e6f3f6"; g.fillText(L ? `SON OLAY · ${L[0]} ${L[1] || ""}` : "OLAY BEKLENİYOR", bx + 6 * dpr, by + 11 * dpr, bw - 12 * dpr); if (L) { g.font = `500 ${Math.round(9.5 * dpr)}px ${COND}`; g.fillStyle = "#fff"; wrap(L[2], Math.floor((bw - 12 * dpr) / (4.7 * dpr))).slice(0, Math.max(1, Math.floor((bh - 14 * dpr) / (11 * dpr)))).forEach((s, i) => g.fillText(s, bx + 6 * dpr, by + (22 + i * 11) * dpr, bw - 12 * dpr)); }
    const m = ws.lines.filter((l) => t - (l[3] || 0) < 60000).length, ty = h + (band - foot) / 2 + 3 * dpr; g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(206,226,232,.95)"; g.fillText(`${ws.lines.length} OLAY`, 6 * dpr, ty); g.fillText(`SON 1 DK: ${m}`, W * 0.36, ty); g.fillStyle = "rgba(58,150,166,.95)"; g.fillRect(W * 0.7, h + (band - foot) / 2 - 2 * dpr, W * 0.27 * clamp(m / 20, 0.04, 1), 4 * dpr);
    segBar(g, 0, H - foot, W, 7 * dpr, 1, time, { dpr, label: "HAZIR" });
  }
}

// -------------------------------------------------------------- TELEMETRİ
/** Gerçek ölçümler (film 1:28, sol üst pencere): kalın yeşil halka işlemci, soluk dış halka bellek, iç halka disk; sağda değerler ve geçmiş. */
export function vitals(c, ws) {
  const fit = canvasFitter(c), at = [0, 0, 0];
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return;
    const L = ws.ltele, T = ws.tele, rows = T.cpu.length ? [["İŞLEMCİ", T.cpu], ["BELLEK", T.ram], ...(T.x.length ? [[T.xName || "SİSTEM", T.x]] : [])] : [["AKICILIK", L.fpsH], [L.memName, L.memH]], foot = clamp(H * 0.15, 16 * dpr, 34 * dpr), h = H - foot, tall = H > W * 1.15, cx = tall ? W / 2 : W * 0.31, cy = tall ? Math.min(h * 0.36, W * 0.44) : h * 0.5, R = Math.min(tall ? W * 0.3 : W * 0.2, tall ? h * 0.25 : h * 0.34);
    let q = g.createLinearGradient(0, h * 0.62, 0, H); q.addColorStop(0, "rgba(20,48,72,0)"); q.addColorStop(1, "rgba(26,70,98,.6)"); g.fillStyle = q; g.fillRect(0, h * 0.62, W, H - h * 0.62);
    g.strokeStyle = "rgba(96,140,158,.22)"; g.lineWidth = dpr; for (const k of [1.52, 1.38, 0.62, 0.36]) { g.beginPath(); g.arc(cx, cy, R * k, 0, TAU); g.stroke(); } g.beginPath(); g.moveTo(cx - R * 1.7, cy + 0.5); g.lineTo(cx + R * 1.7, cy + 0.5); g.moveTo(cx + 0.5, cy - R * 1.7); g.lineTo(cx + 0.5, cy + R * 1.7); g.stroke();
    const val = (i) => { const v = rows[i]?.[1].at(-1); return Number.isFinite(v) ? v : 0; }, ring = (i, k, w, col, dim) => { at[i] += (val(i) - at[i]) * 0.12; g.lineWidth = w; g.strokeStyle = dim; g.beginPath(); g.arc(cx, cy, R * k, 0, TAU); g.stroke(); g.strokeStyle = col; g.beginPath(); g.arc(cx, cy, R * k, -Math.PI / 2, -Math.PI / 2 + (TAU * clamp(at[i], 0.6, 100)) / 100); g.stroke(); };
    const hot = val(0) > 85; if (rows[1]) ring(1, 1.24, 5 * dpr, "rgba(86,150,184,.75)", "rgba(60,92,112,.28)"); if (rows[2]) ring(2, 0.48, 3 * dpr, "rgba(120,196,206,.85)", "rgba(60,92,112,.4)"); g.save(); g.shadowColor = hot ? "rgba(255,150,70,.6)" : "rgba(140,210,80,.55)"; g.shadowBlur = 8 * dpr; ring(0, 1, Math.max(3.5 * dpr, R * 0.075), hot ? "#ffa25a" : "#a4d65a", hot ? "rgba(140,80,40,.5)" : "rgba(78,128,52,.55)"); g.restore();
    const sweep = time * 0.9; g.strokeStyle = "rgba(226,242,246,.6)"; g.lineWidth = 1.2 * dpr; g.beginPath(); g.moveTo(cx + Math.cos(sweep) * R * 0.62, cy + Math.sin(sweep) * R * 0.62); g.lineTo(cx + Math.cos(sweep) * R * 0.92, cy + Math.sin(sweep) * R * 0.92); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(10 * dpr, 10 * dpr, 3 * dpr, 0, TAU); g.fill();
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = `300 ${Math.round(R * 0.42)}px ${COND}`; g.fillStyle = "#f2f8fa"; g.fillText(Number.isFinite(rows[0][1].at(-1)) ? "%" + Math.round(val(0)) : "—", cx, cy); g.font = `500 ${Math.round(clamp(R * 0.13, 7.5 * dpr, 11 * dpr))}px ${COND}`; g.fillStyle = "rgba(170,204,214,.95)"; g.fillText(rows[0][0], cx, cy - R * 1.12 - 8 * dpr); g.fillText(rows.slice(1).map(([n], i) => `${n} %${Math.round(val(i + 1))}`).join("   "), cx, Math.min(h - 6 * dpr, cy + R * 1.42 + 6 * dpr), W * (tall ? 0.94 : 0.56)); g.textAlign = "left"; g.textBaseline = "alphabetic";
    // geçmiş: basamaklı ince beyaz sütunlar
    const px = tall ? 8 * dpr : cx + R * 1.75, pw = W - px - 8 * dpr, py = tall ? cy + R * 1.7 + 12 * dpr : 6 * dpr, ph = (h - py - 4 * dpr) / rows.length; if (pw > 60 * dpr && ph > 18 * dpr) rows.forEach(([n, d], i) => {
      const y = py + i * ph, hh = ph - 7 * dpr, lw = 66 * dpr, bw = 3 * dpr, k = Math.floor((pw - lw) / bw), v = d.at(-1), y1 = y + hh; g.fillStyle = "rgba(10,24,34,.6)"; g.fillRect(px, y, pw, hh); g.strokeStyle = "rgba(120,160,172,.28)"; g.lineWidth = dpr; g.strokeRect(px + 0.5, y + 0.5, pw - 1, hh - 1); g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(150,190,202,.95)"; g.fillText(n, px + 6 * dpr, y + 11 * dpr, lw - 8 * dpr); g.font = `300 ${Math.round(clamp(hh * 0.5, 12 * dpr, 28 * dpr))}px ${COND}`; g.fillStyle = v > 85 ? "#ffb070" : "#f2f8fa"; g.fillText(Number.isFinite(v) ? "%" + Math.round(v) : "—", px + 6 * dpr, y1 - 6 * dpr);
      const vals = d.slice(-k); vals.forEach((val2, j) => { if (!Number.isFinite(val2)) return; const x = px + pw - (vals.length - j) * bw - 2 * dpr, a = Math.max(1.5 * dpr, (val2 / 100) * (hh - 8 * dpr)); g.fillStyle = j === vals.length - 1 ? "#fff" : val2 > 85 ? "rgba(236,150,90,.95)" : "rgba(214,230,235,.82)"; g.fillRect(x, y1 - 4 * dpr - a, bw - dpr, a); }); g.fillStyle = "rgba(150,190,202,.5)"; g.fillRect(px + lw, y1 - 3 * dpr, pw - lw - 4 * dpr, dpr);
    });
    g.fillStyle = "rgba(5,10,15,.88)"; g.fillRect(0, h, W, foot); g.font = `500 ${Math.round(clamp(foot * 0.42, 8 * dpr, 11 * dpr))}px ${COND}`; g.textBaseline = "middle"; g.fillStyle = "rgba(196,218,225,.95)"; g.fillText(up(T.cpu.length ? `${ws.link?.where || "PC"} · ${ws.link?.host || ""}` : "BU CİHAZ"), 8 * dpr, h + foot / 2, W * 0.5); g.textAlign = "right"; g.fillText(rows[0][1].length ? `SON ${rows[0][1].length} ÖLÇÜM` : "ÖLÇÜM BEKLENİYOR", W - 8 * dpr, h + foot / 2, W * 0.44); g.textAlign = "left"; g.textBaseline = "alphabetic";
  };
}

// ----------------------------------------------------- pencereler arası kablolar
/**
 * Pencerelerin üstünde, yalnız iş olurken görünen kablolar: aracı çağıran pencereden sonucun açıldığı pencereye.
 * ws.cable(from, to, { ms, label }) ile eklenir. Kablo yokken tuval boş kalır ve hiç çizilmez.
 */
export function cableLayer(c, ws) {
  const fit = canvasFitter(c, 1.5), list = []; let dirty = false;
  const ghosts = []; ws.trace = (a, b, ms = 600, delay = 0) => { if (ghosts.length < 14) ghosts.push({ a, b, ms, t0: performance.now() + delay }); };   // taşınan çerçevenin izi
  ws.cable = (from, to, { ms = 2600, ok = true } = {}) => { if (from !== to && list.length < 7 && ws.wins.has(to)) list.push({ from, to, t0: performance.now(), ms, ok }); };
  const rect = (id) => {
    const w = ws.wins.get(id), e = w?.el; if (!e || w.hidden || !ws.onDesk(w)) return null; const r = [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight], hub = id === "net" && !w.scn?.hero && !w.max ? netSpots(ws.form)?.hub : null;
    return hub ? [r[0] + r[2] * hub[0] - 14, r[1] + r[3] * hub[1] - 14, 28, 28] : r;   // ağ arkadaysa kablo toplayıcıdan çıkar
  };
  return (time) => {
    if (!list.length && !ghosts.length) { if (dirty) { const { g, W, H } = fit(); g.clearRect(0, 0, W, H); dirty = false; } return; }
    const { g, W, H, dpr } = fit(), now = performance.now(); g.clearRect(0, 0, W, H); dirty = true; trails(g, ghosts, now, dpr);
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i], t = (now - q.t0) / q.ms; if (t >= 1) { list.splice(i, 1); continue; } const A = rect(q.from), B = rect(q.to); if (!A || !B) continue;
      const right = B[0] + B[2] / 2 > A[0] + A[2] / 2, over = Math.min(A[0] + A[2], B[0] + B[2]) - Math.max(A[0], B[0]) > Math.min(A[2], B[2]) * 0.5, down = B[1] + B[3] / 2 > A[1] + A[3] / 2;
      const p = over ? [A[0] + A[2] * 0.5, down ? A[1] + A[3] - 12 : A[1] + 12, B[0] + B[2] * 0.5, down ? B[1] + 12 : B[1] + B[3] - 12] : [right ? A[0] + A[2] - 12 : A[0] + 12, A[1] + A[3] * 0.4, right ? B[0] + 12 : B[0] + B[2] - 12, B[1] + B[3] * 0.4];
      cable(g, ...p.map((v) => v * dpr), dpr, { a: 0.92 * clamp((1 - t) * 4, 0, 1), f: clamp(t * 5, 0, 1), w: 1.7, dots: 3, time: time * 1.8, vert: over, color: q.ok ? "240,248,250" : "240,120,106" });
    }
  };
}

/** Yeri değişen pencerenin izi: eski yerinden yenisine giden ince çerçeveler, varınca köşelerde beyaz kilit çizgileri. */
function trails(g, list, now, dpr) {
  const ease = (t) => 1 - (1 - t) ** 3.2; g.save(); g.lineWidth = dpr;
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i], t = (now - q.t0) / q.ms; if (t < 0) continue; if (t > 1.5) { list.splice(i, 1); continue; } const at = (u) => { const k = ease(clamp(u, 0, 1)); return q.a.map((v, j) => (v + (q.b[j] - v) * k) * dpr); };
    for (let j = 1; j <= 4; j++) { const u = t - j * 0.075; if (u <= 0 || u >= 1) continue; const [x, y, w, h] = at(u); g.strokeStyle = `rgba(150,214,228,${0.42 * (1 - j / 5) * (1 - u * 0.6)})`; g.strokeRect(x, y, w, h); }
    const e = clamp((t - 0.55) / 0.35, 0, 1) * clamp((1.5 - t) / 0.45, 0, 1); if (e > 0) { const [x, y, w, h] = q.b.map((v) => v * dpr), s = Math.min(26 * dpr, w * 0.2, h * 0.2), o = (1 - clamp((t - 0.55) / 0.3, 0, 1)) * 14 * dpr; g.strokeStyle = `rgba(240,250,252,${0.95 * e})`; g.lineWidth = 2 * dpr; g.beginPath(); for (const [cx, cy, dx, dy] of [[x - o, y - o, 1, 1], [x + w + o, y - o, -1, 1], [x - o, y + h + o, 1, -1], [x + w + o, y + h + o, -1, -1]]) { g.moveTo(cx + dx * s, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * s); } g.stroke(); g.lineWidth = dpr; }
  }
  g.restore();
}

// Zemin, filmin iki monitörü (video 1:03 sonrası; renkler karelerden ölçüldü): solda siyaha yakın lacivert, sağda petrol ve kömür gri bloklar.
// Her blok [x, y, w, h, renk, saydamlık, tür]: kendi monitörünün oranı. tür: 0 düz, 1 üstünde açık çizgi, 2 büyük saydam pencere, 3 ince kareli.
const COAL = "69,98,122", PETROL = "20,74,104", NAVY = "14,44,72", BLUE = "26,72,116", SHADE = "2,9,17", ASH = "126,158,173";
const LEFT = {
  1: [[0.505, 0, 0.475, 0.074, ASH, 0.86, 1], [0.505, 0.074, 0.475, 0.02, "44,70,86", 0.5, 0]],
  2: [[0, 0.36, 0.3, 0.34, BLUE, 0.6, 2], [0.3, 0.72, 0.7, 0.2, NAVY, 0.7, 0], [0.72, 0, 0.28, 0.3, PETROL, 0.6, 0]],
  3: [[0, 0, 1, 0.09, ASH, 0.6, 1], [0, 0.42, 1, 0.24, NAVY, 0.7, 0]],
  4: [[0, 0, 1, 0.07, ASH, 0.6, 1], [0, 0.3, 1, 0.22, PETROL, 0.6, 0], [0.36, 0.6, 0.42, 0.34, BLUE, 0.7, 2]],
  proje: [[0, 0.5, 0.43, 0.5, BLUE, 0.86, 0], [0.43, 0, 0.3, 0.12, "31,84,120", 0.7, 0], [0, 0.4, 0.06, 0.03, "70,140,170", 0.7, 0], [0.62, 0.86, 0.38, 0.14, NAVY, 0.6, 0]],
  ses: [[0, 0.24, 1, 0.3, PETROL, 0.6, 0], [0, 0.7, 1, 0.2, NAVY, 0.6, 0]],
  ag: [[0.74, 0, 0.24, 0.074, ASH, 0.86, 1]],
  sonuc: [[0, 0.2, 1, 0.26, PETROL, 0.7, 0], [0, 0.64, 1, 0.2, NAVY, 0.6, 0]],
  // 5: 2. monitör · 6: telefon sahnesi (tek monitör)
  5: [[0, 0, 1, 0.12, "40,45,50", 0.8, 1], [0, 0.3, 1, 0.24, "13,71,93", 0.6, 3], [0.03, 0.56, 0.42, 0.38, "20,56,92", 0.5, 2]],
  6: [[0, 0, 1, 0.075, "40,45,50", 0.86, 1], [0, 0.26, 1, 0.2, "13,71,93", 0.55, 3], [0, 0.6, 1, 0.18, "9,36,60", 0.7, 0]],
};
const RIGHT = { 0: [[0, 0, 1, 0.036, "104,138,152", 0.62, 0], [0.505, 0.46, 0.495, 0.54, "11,30,50", 0.8, 0], [0.5, 0.485, 0.155, 0.2, "8,20,34", 0.85, 0]] };
/**
 * Durağan zemin: yan yana iki monitör (renkler film karelerinden ölçüldü). Üstte parlak çizgi, solda büyük mavi pencere ve açık gri şerit, kenarda
 * kalın beyaz parçalı raylar. Yalnız boyut, masaüstü ya da sahne değişince çizilir. key: masaüstü (1-6) ya da sahne adı. split: ayrım çizgisi (0-1;
 * 1: tek monitör) · k: çerçeve ölçeği.
 */
export function ground(g, W, H, key = 1, { top = 44, bar = 34, split = 1, k = 1 } = {}) {
  const tall = key === 6, one = tall || key === 5 || split >= 1, X1 = one ? W : Math.round(W * split), h = H - top - bar; g.fillStyle = "#000206"; g.fillRect(0, 0, W, H); g.lineWidth = 1;
  monitor(g, one && tall ? Math.round(W * 0.03) : 0, top, one ? (tall ? Math.round(W * 0.94) : W) : X1 - 5, h, LEFT[key] || LEFT[1], one ? ["#00040c", "#071a30", "#05162a"] : ["#04090f", "#081725", "#0a1b2c"], { side: -1, tall, k });
  if (!one) monitor(g, X1 + 5, top, W - X1 - 5, h, RIGHT[key] || RIGHT[0], ["#050b11", "#081a2b", "#081522"], { side: 1, k });
}
/** Tek monitör zemini. C: üst, orta ve alt renk. */
function monitor(g, x, y, w, h, blocks, C, { side = 1, tall = false, k = 1 } = {}) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); let q = g.createLinearGradient(0, y, 0, y + h); C.forEach((c, i) => q.addColorStop(i / (C.length - 1), c)); g.fillStyle = q; g.fillRect(x, y, w, h);
  // sağ tarafta soluk yeşil mavi ışık (filmdeki boş zemin düz siyah değildir)
  q = g.createRadialGradient(x + w * 0.8, y + h * 0.5, 0, x + w * 0.8, y + h * 0.5, w * 0.42); q.addColorStop(0, "rgba(20,58,68,.5)"); q.addColorStop(1, "rgba(20,58,68,0)"); g.fillStyle = q; g.fillRect(x, y, w, h);
  for (const [bx, by, bw, bh, c, a, kind] of blocks) {
    const X = Math.round(x + w * bx), Y = Math.round(y + h * by), w1 = Math.ceil(w * bw), h1 = Math.round(h * bh); q = g.createLinearGradient(X, Y, X + w1 * 0.6, Y + h1); q.addColorStop(0, `rgba(${c},${a})`); q.addColorStop(1, `rgba(${c},${a * 0.78})`); g.fillStyle = q; g.fillRect(X, Y, w1, h1);
    if (kind === 1) {   // açık gri şerit: üst kenarı parlak, altında kısa beyaz çizgiler
      q = g.createLinearGradient(0, Y, 0, Y + h1 * 0.5); q.addColorStop(0, "rgba(226,248,255,.6)"); q.addColorStop(1, "rgba(226,248,255,0)"); g.fillStyle = q; g.fillRect(X, Y, w1, h1 * 0.5); g.fillStyle = "rgba(240,252,255,.75)"; for (const u of [0.47, 0.6, 0.73, 0.86]) g.fillRect(X + w1 * u, Y + h1 - 5 * k, w1 * 0.05, 2 * k); g.fillRect(X, Y + h1 - 1, w1, 1);
    }
    if (kind === 3) { g.fillStyle = "rgba(150,206,226,.06)"; for (let i = X + 6; i < X + w1; i += 13) g.fillRect(i, Y, 1, h1); for (let j = Y + 6; j < Y + h1; j += 13) g.fillRect(X, j, w1, 1); g.fillStyle = "rgba(150,206,226,.26)"; g.fillRect(X, Y, w1, 1); }
    if (kind === 2) {   // büyük mavi pencere: cetvel şeridi, beyaz çizgi, sağda parlak kenar, halka
      const s = 20 * k; g.fillStyle = "rgba(74,140,170,.55)"; g.fillRect(X, Y, w1, s); g.fillStyle = "rgba(226,244,250,.8)"; for (let i = 0; i * 9 * k < w1; i++) g.fillRect(X + i * 9 * k, Y + s * (i % 5 ? 0.62 : 0.4), k, s * (i % 5 ? 0.22 : 0.42)); g.fillStyle = "rgba(220,242,250,.85)"; g.fillRect(X, Y + s, w1, 1.6 * k); g.fillRect(X + w1 * 0.1, Y + s * 1.9, w1 * 0.5, 2.4 * k);
      q = g.createLinearGradient(X + w1 - 16 * k, 0, X + w1, 0); q.addColorStop(0, "rgba(90,160,196,.28)"); q.addColorStop(1, "rgba(150,214,238,.6)"); g.fillStyle = q; g.fillRect(X + w1 - 16 * k, Y + s, 16 * k, h1 - s); g.fillStyle = "rgba(236,250,255,.95)"; g.fillRect(X + w1 - 11 * k, Y + h1 * 0.42, 6 * k, h1 * 0.14);
      g.strokeStyle = "rgba(160,204,232,.42)"; g.lineWidth = 1.4 * k; g.beginPath(); g.arc(X + w1 * 0.4, Y + h1 * 0.6, Math.min(w1, h1) * 0.2, 0, TAU); g.stroke();
    }
  }
  // seyrek küçük noktalar
  g.fillStyle = "rgba(190,220,232,.34)"; for (let j = y + h * 0.13; j < y + h; j += h * 0.21) for (let i = x + w * 0.56; i < x + w * 0.97; i += w * 0.133) { g.beginPath(); g.arc(i, j, 1.5 * k, 0, TAU); g.fill(); }
  // çift açık çizgi, iç kenardaki ray
  const lit = (X, Y, ww, hh, a = 1) => { g.save(); g.shadowColor = "rgba(150,222,248,.75)"; g.shadowBlur = 9 * k; g.fillStyle = `rgba(240,251,255,${a})`; g.fillRect(X, Y, ww, hh); g.restore(); };
  g.fillStyle = "rgba(178,214,230,.7)"; g.fillRect(x, y + 1, w, 1); g.fillStyle = "rgba(178,214,230,.34)"; g.fillRect(x, y + 5 * k, w, 1); g.fillStyle = "rgba(160,204,224,.6)"; g.fillRect(x, y, 1, h); g.fillRect(x + w - 1, y, 1, h); g.fillRect(x, y + h - 1.5, w, 1.5);
  if (!tall) { const rw = 6 * k, rx = side < 0 ? x + w - rw - 3 : x + 3; g.fillStyle = "rgba(4,10,16,.85)"; g.fillRect(rx - 3 * k, y + 8, rw + 6 * k, h - 16); g.fillStyle = "rgba(130,176,198,.4)"; g.fillRect(rx + rw / 2, y + 8, 1, h - 16); if (side < 0) for (const [a, b] of [[0.09, 0.062], [0.32, 0.078], [0.59, 0.066]]) lit(rx, y + h * a, rw, h * b); }
  g.restore();
}

/**
 * Ekranın altındaki iki sıra kademeli kalın çubuk (film 1:20): küçük koyu etiket + beyaz çubuk; petrol kısım gerçek değerdir.
 * PC varsa işlemci, bellek, disk; yoksa bu cihazın akıcılığı, belleği, pili. Sağda ses düzeyi ve sürmekte olan iş.
 */
export function steps(c, ws) {
  const fit = canvasFitter(c, 1.5), at = new Map();
  return (time) => {
    const { g, W, H, dpr } = fit(); if (H < 8 * dpr) return; g.clearRect(0, 0, W, H);
    const T = ws.tele, L = ws.ltele, pc = T.cpu.length > 0, two = H > 24 * dpr, th = two ? H * 0.3 : H * 0.55, y1 = two ? H * 0.12 : H / 2 - th / 2, y2 = H - th - H * 0.12, sp = ws.specOut, lv = sp ? sp.reduce((a, v) => a + v, 0) / sp.length : 0, act = ws.procs.filter((p) => !p.t1).at(-1), done = ws.procs.filter((p) => p.t1).length, all = ws.procs.length;
    const A = pc ? ["İŞLEMCİ", T.cpu.at(-1)] : ["AKICILIK", L.fps], B = pc ? ["BELLEK", T.ram.at(-1)] : [L.memName, L.mem], D = pc && T.x.length ? [T.xName || "DİSK", T.x.at(-1)] : [L.batName, L.bat ?? L.netV], job = act || ws.planF != null, fs = clamp(th * 0.72, 7.5 * dpr, 11 * dpr);
    const seg = (key, x, y, w, name, v, txt) => {
      const old = at.get(key) ?? 0, k = old + ((Number.isFinite(v) ? clamp(v / 100, 0, 1) : 0) - old) * 0.2, s = txt ?? (Number.isFinite(v) ? "%" + Math.round(v) : "—"); at.set(key, k); g.font = `600 ${Math.round(fs)}px ${COND}`; g.textBaseline = "middle"; const lw = Math.min(g.measureText(name + s).width + 20 * dpr, w * 0.42);
      g.fillStyle = "rgba(22,64,88,.75)"; g.fillRect(x, y, w, th); g.fillStyle = "rgba(6,16,25,.94)"; g.fillRect(x, y, lw, th); g.textAlign = "left"; g.fillStyle = "rgba(158,200,216,.95)"; g.fillText(name, x + 5 * dpr, y + th / 2 + dpr * 0.5, lw * 0.62); g.textAlign = "right"; g.fillStyle = "#f4fbfd"; g.fillText(s, x + lw - 5 * dpr, y + th / 2 + dpr * 0.5); g.textAlign = "left";
      const X = x + lw + 3 * dpr, ww = (w - lw - 3 * dpr) * Math.max(0.03, k); g.save(); g.shadowColor = "rgba(140,222,250,.8)"; g.shadowBlur = 8 * dpr; const q = g.createLinearGradient(0, y, 0, y + th); q.addColorStop(0, "#ffffff"); q.addColorStop(1, "#dff1f8"); g.fillStyle = q; g.fillRect(X, y, ww, th); g.restore();
    };
    const J = [job ? "GÖREV" : "İŞLEM", job ? (ws.planF ?? ((time * 0.3) % 1)) * 100 : all ? (done / all) * 100 : 100, job ? (ws.planF != null ? undefined : "SÜRÜYOR") : `${done}/${all}`], S = ["SES", clamp(lv * 240, 0, 100)];
    if (W < 620 * dpr) { seg("a", 0, y1, W * 0.36, ...A); seg("s", W * 0.38, y1, W * 0.27, ...S); seg("j", W * 0.67, y1, W * 0.33, ...J); }
    else if (two) {
      seg("a", W * 0.004, y1, W * 0.2, ...A); seg("b", W * 0.034, y2, W * 0.235, ...B); seg("s", W * 0.32, y1, W * 0.13, ...S); seg("f", W * 0.352, y2, W * 0.13, "AKICILIK", L.fps);
      seg("j", W * 0.53, y1, W * 0.2, ...J); seg("d", W * 0.76, y2, W * 0.225, ...D);
    } else { seg("a", W * 0.004, y1, W * 0.19, ...A); seg("b", W * 0.205, y1, W * 0.17, ...B); seg("s", W * 0.56, y1, W * 0.15, ...S); seg("d", W * 0.725, y1, W * 0.27, ...D); }
  };
}

// --------------------------------------------------------------- GÜNÜNÜZ
/** Önce kullanıcı: tarih ve saat, sıradaki iş ve kalan süre, hava, kaldığınız yer. Veri: care.js (ws.day); bilinmeyen satır yazılmaz. */
export function dayBoard(c, ws) {
  const fit = canvasFitter(c);
  return () => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 50) return; const d = new Date(), D = ws.day?.() || {}, pad = 9 * dpr, w = W - pad * 2, now = d.getTime(), left = (t) => { const m = Math.max(1, Math.round((t - now) / 60000)); return m < 60 ? `${m} DK` : m < 1440 ? `${Math.floor(m / 60)} SA${m % 60 ? ` ${m % 60} DK` : ""}` : `${Math.round(m / 1440)} GÜN`; };
    // üst şerit: petrol zemin, tarih ve ince büyük saat; altında günün geçen kısmı
    const th = clamp(H * 0.36, 50 * dpr, 92 * dpr), q = g.createLinearGradient(0, 0, W * 0.6, th); q.addColorStop(0, "rgba(40,112,128,.82)"); q.addColorStop(1, "rgba(26,72,98,.74)"); g.fillStyle = q; g.fillRect(0, 0, W, th); g.fillStyle = "rgba(190,226,234,.16)"; g.fillRect(W * 0.72, 0, W * 0.14, th * 0.4); g.fillStyle = "rgba(196,238,244,.4)"; g.fillRect(0, th - dpr, W, dpr);
    g.textBaseline = "alphabetic"; g.font = `600 ${Math.round(10 * dpr)}px ${COND}`; g.fillStyle = "rgba(224,242,246,.95)"; g.fillText(up(d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })), pad, 14 * dpr); g.textAlign = "right"; g.fillText(up(d.toLocaleDateString("tr-TR", { weekday: "long" })), W - pad, 14 * dpr); g.textAlign = "left";
    const fs = Math.min(th * 0.56, w * 0.32); g.font = `300 ${Math.round(fs)}px ${COND}`; g.fillStyle = "#f4fafb"; g.fillText(d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }), pad - dpr, th - 9 * dpr); if (D.weather) { g.textAlign = "right"; g.font = `300 ${Math.round(fs * 0.72)}px ${COND}`; g.fillText(`${D.weather.temp}°`, W - pad, th - 9 * dpr); g.textAlign = "left"; }
    const n = D.next, wx = D.weather, rows = [n ? ["SIRADAKİ", left(n.at), n.text, clamp(1 - (n.at - now) / 43200000, 0.03, 1)] : ["SIRADAKİ", "", "Kurulu hatırlatma yok", null], wx && ["HAVA", wx.hi != null ? `${wx.lo}° / ${wx.hi}°` : "", (wx.place ? wx.place + " · " : "") + (wx.desc || `${wx.temp}°`), null], D.project ? ["KALDIĞINIZ YER", `${D.project.step} / ${D.project.steps}`, D.project.name, D.project.step / Math.max(1, D.project.steps)] : D.last ? ["SON PROJE", "", D.last, null] : null].filter(Boolean);
    const rh = Math.min(44 * dpr, (H - th - 6 * dpr) / rows.length); rows.forEach(([k, v, t, f], i) => { const y = th + 5 * dpr + i * rh; if (y + rh > H + 3 * dpr) return; g.fillStyle = i % 2 ? "rgba(60,110,128,.10)" : "rgba(60,110,128,.2)"; g.fillRect(0, y, W, rh - 3 * dpr); g.fillStyle = "#dcebef"; g.fillRect(0, y, 2.4 * dpr, rh - 3 * dpr); g.font = `600 ${Math.round(clamp(rh * 0.24, 8 * dpr, 9.5 * dpr))}px ${COND}`; g.fillStyle = "rgba(140,186,198,.98)"; g.fillText(k, pad, y + rh * 0.32); if (v) { g.textAlign = "right"; g.fillStyle = "#eef7f9"; g.fillText(v, W - pad, y + rh * 0.32); g.textAlign = "left"; }
      g.font = `600 ${Math.round(clamp(rh * 0.36, 10 * dpr, 14.5 * dpr))}px ${COND}`; g.fillStyle = "#f2f9fb"; let s = String(t); while (s.length > 4 && g.measureText(s).width > w) s = s.slice(0, -2).trimEnd() + "…"; g.fillText(s, pad, y + rh * 0.72); if (f != null) { g.fillStyle = "rgba(40,84,98,.9)"; g.fillRect(pad, y + rh - 7 * dpr, w, 2 * dpr); g.fillStyle = "#e9f2f4"; g.fillRect(pad, y + rh - 7 * dpr, w * f, 2 * dpr); } });
  };
}

// ------------------------------------------------------------- YETENEKLER
const CATS = [
  ["PC", /^(act|look|find_elements|press_keys|keyboard|type_text|screen|save_screenshot|open_app|close_app|list_windows|window_action|arrange_windows|click_text|undo_last|pc_command|app_manager|file_tasks|system_display|system_network|system_health|installed_apps|workspace|open_url)/], ["KOD", /^(run_|code|write_file|read_file|save_file|edit_file|list_|search_files|create_project|git$|install_|open_in)/],
  ["DEVRE", /^(make_project|arduino|serial|simulate|micropython)/], ["PI", /^pi_/], ["3D", /^(design_3d|make_3d|open_3d)/], ["WEB", /^(web|read_url|fetch_url|browser)/], ["YOL", /^(find_places|show_map|get_directions|start_nav|where_am|weather)/], ["OYUN", /^game/], ["MEDYA", /^(camera|ad_|show_media)/],
  ["EKRAN", /^(show_panel|close_panel|os_control|show_plan|update_plan|load_tools)/], ["HAFIZA", /^(remember|recall|forget|conversation|home_profile)/], ["SİSTEM", /./],
];
/** Bu oturumda kullanılan araçlar, kümelere göre (pencere kapalıyken de sayılır). */
export function skillStats() {
  const S = CATS.map(([name]) => ({ name, heat: 0, tools: new Map() })), of = (t) => S[CATS.findIndex(([, re]) => re.test(t))] || S.at(-1);
  return { list: S, used: () => S.reduce((a, n) => a + n.tools.size, 0), fire(t) { const n = of(t), k = n.tools.get(t) || { n: 0, ok: true }; k.n++; k.heat = 1; n.heat = 1; n.tools.set(t, k); }, done(t, ok) { const k = of(t).tools.get(t); if (k) k.ok = ok; } };
}
/** Yetenek haritası: merkezden kümelere, kümelerden bu oturumda gerçekten kullanılan araçlara (sayılarıyla) giden ışınlar. */
export function neural(c, ws) {
  const fit = canvasFitter(c), S = ws.nodes.list;
  return (time, dt) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 80 || H < 60) return; const cx = W * 0.5, cy = H * 0.52, R = Math.min(W * 0.36, H * 0.4), total = S.reduce((a, n) => a + [...n.tools.values()].reduce((x, k) => x + k.n, 0), 0), wide = W > H;
    { const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, "#1d5f86"); q.addColorStop(0.34, "#174d74"); q.addColorStop(0.345, "#123a5c"); q.addColorStop(1, "#0b2136"); g.fillStyle = q; g.fillRect(0, 0, W, H); g.fillStyle = "rgba(214,246,255,.7)"; g.fillRect(0, H * 0.342, W, 1.4 * dpr); g.strokeStyle = "rgba(60,126,164,.42)"; g.lineWidth = R * 0.3; g.beginPath(); g.ellipse(cx, cy, R * 0.72 * (wide ? 1.5 : 1), R * 0.72, 0, 0, TAU); g.stroke(); } g.strokeStyle = "rgba(170,222,242,.5)"; g.lineWidth = dpr; for (const k of [0.55, 1]) { g.beginPath(); g.ellipse(cx, cy, R * k * (wide ? 1.5 : 1), R * k, 0, 0, TAU); g.stroke(); }
    S.forEach((n, i) => {
      n.heat = Math.max(0, n.heat - dt * 0.3); const a = (i / S.length) * TAU - Math.PI / 2, kx = wide ? 1.5 : 1, x = cx + Math.cos(a) * R * 0.72 * kx, y = cy + Math.sin(a) * R * 0.72, used = n.tools.size > 0;
      cable(g, cx, cy, x, y, dpr, { a: 0.34 + n.heat * 0.6 + (used ? 0.24 : 0), w: 1.2 + n.heat, time, dots: n.heat > 0.05 ? 3 : used ? 1 : 0, fan: false });
      const L = [...n.tools].slice(-4); L.forEach(([t, k], j) => { k.heat = Math.max(0, (k.heat || 0) - dt * 0.4); const b = a + (j - (L.length - 1) / 2) * 0.17, tx = cx + Math.cos(b) * R * 1.12 * kx, ty = cy + Math.sin(b) * R * 1.12; g.strokeStyle = k.ok ? `rgba(188,205,206,${0.35 + k.heat * 0.6})` : "rgba(214,66,52,.8)"; g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(tx, ty, 1.8 * dpr, 0, TAU); g.fill(); g.font = `600 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(200,224,230,.95)"; g.textAlign = Math.cos(b) < -0.2 ? "right" : Math.cos(b) > 0.2 ? "left" : "center"; g.fillText(`${toolLabel(t)} ×${k.n}`, tx + Math.cos(b) * 5 * dpr, ty + (Math.sin(b) > 0.3 ? 10 : Math.sin(b) < -0.3 ? -5 : 3) * dpr); });
      g.font = `700 ${Math.round(9 * dpr)}px ${COND}`; const tw = g.measureText(n.name).width + 10 * dpr; g.fillStyle = used ? `rgba(${Math.round(24 + n.heat * 50)},${Math.round(82 + n.heat * 60)},${Math.round(98 + n.heat * 60)},.98)` : "rgba(6,24,38,.96)"; g.fillRect(x - tw / 2, y - 7 * dpr, tw, 14 * dpr); g.strokeStyle = used ? "rgba(224,246,252,.95)" : "rgba(140,196,216,.55)"; g.strokeRect(x - tw / 2, y - 7 * dpr, tw, 14 * dpr); g.textAlign = "center"; g.fillStyle = used ? "#fff" : "rgba(190,222,234,.95)"; g.fillText(n.name, x, y + 3.4 * dpr);
    });
    g.fillStyle = "rgba(6,14,19,.98)"; g.beginPath(); g.arc(cx, cy, 17 * dpr, 0, TAU); g.fill(); g.strokeStyle = "rgba(236,247,250,.95)"; g.lineWidth = 1.5 * dpr; g.stroke(); g.fillStyle = "#fff"; g.font = `700 ${Math.round(12 * dpr)}px ${COND}`; g.textAlign = "center"; g.fillText(String(total), cx, cy + 2 * dpr); g.font = `600 ${Math.round(6.5 * dpr)}px ${COND}`; g.fillText("ÇAĞRI", cx, cy + 9 * dpr); g.textAlign = "left";
  };
}
