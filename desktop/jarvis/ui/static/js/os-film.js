// Jarvis OS'un film pencereleri (video 1:03 sonrası, iki monitör): halka radar, kırmızı çizgili düğüm bandı, gri açılır listeli mavi
// pencere, dalgalar, saatlik sütunlar, basamaklar, küre ve tarayıcı çark, renkli akış, hücreler, günün zaman çizgisi ve arkadaki kablolu pencere ağı. Özgün çizimlerdir.
// Gösterilen her ad, saat ve değer gerçektir: ölçümler, olay kayıtları, araç çağrıları, proje parçaları, hatırlatmalar.

import { canvasFitter, onPerf } from "./perf.js";
import { TAU, COND, MONO, clamp, lerp, eyeMark, plug, cutTo } from "./os-draw.js";
import { toolLabel } from "./os-director.js";
import { hairBall, synthLevel } from "./film.js";

export const two = (n) => String(n).padStart(2, "0"), up = (s) => String(s ?? "").toLocaleUpperCase("tr");
export const hms = (d) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`, hm = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
export const pct = (v) => (Number.isFinite(v) ? "%" + Math.round(v) : "—"), secs = (ms) => (ms < 1000 ? Math.round(ms) + " ms" : ms < 60000 ? (ms / 1000).toFixed(1) + " s" : Math.floor(ms / 60000) + " dk " + Math.round((ms % 60000) / 1000) + " s");
const LIGHT = "rgba(222,234,240,.94)", SOFT = "rgba(150,178,192,.92)", DIM = "rgba(122,152,168,.75)";
/** Yazı: konum, punto (piksel), renk; o: { w: kalınlık, a: hiza, f: yazı tipi, max: en geniş }. */
export const txt = (g, s, x, y, px, c = SOFT, { w = 500, a = "left", f = COND, max } = {}) => { g.font = `${w} ${Math.max(1, Math.round(px))}px ${f}`; g.fillStyle = c; g.textAlign = a; if (max) g.fillText(cutTo(g, String(s), max), x, y); else g.fillText(s, x, y); g.textAlign = "left"; };
export const box = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, frame = (g, x, y, w, h, c, lw = 1) => { g.strokeStyle = c; g.lineWidth = lw; g.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw); };
export const line = (g, x0, y0, x1, y1, c, lw = 1) => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
export const grad = (g, x0, y0, x1, y1, ...s) => { const q = g.createLinearGradient(x0, y0, x1, y1); s.forEach(([o, c]) => q.addColorStop(o, c)); return q; };
const grid = (g, x, y, w, h, s, c) => { g.fillStyle = c; for (let i = x + s; i < x + w; i += s) g.fillRect(Math.round(i), y, 1, h); for (let j = y + s; j < y + h; j += s) g.fillRect(x, Math.round(j), w, 1); };
export const arc = (g, x, y, r, a0, a1, c, lw, dash) => { g.strokeStyle = c; g.lineWidth = lw; if (dash) g.setLineDash(dash); g.beginPath(); g.arc(x, y, Math.max(0.1, r), a0, a1); g.stroke(); if (dash) g.setLineDash([]); };
const lit = (g, c, b, fn) => { g.save(); g.shadowColor = c; g.shadowBlur = b; fn(); g.restore(); };
export const dot = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };

/** Film monitöründeki zaman kutusu: gri saydam zemin, solda iz adı, oynatma çizgisi (u: 0-1), altında saatler; ticks: [[u, yazı]], marks: [[u, renk, yazı]]. */
export function timeTrack(g, x, y, w, h, dpr, { u = 0.5, left = "", right = "", ticks = [], marks = [], over = 1.7, fill = "rgba(150,160,168,.15)", size = 8.5 } = {}) {
  box(g, x, y, w, h, fill); frame(g, x, y, w, h, "rgba(170,186,196,.4)", dpr); if (left) txt(g, left, x + 5 * dpr, y + h / 2 + 3 * dpr, size * dpr, LIGHT); if (right) txt(g, right, x + w - 5 * dpr, y + h / 2 + 3 * dpr, size * dpr, LIGHT, { a: "right" });
  for (const [t, c, s] of marks) { const X = x + w * clamp(t, 0, 1); box(g, X - dpr, y + 2 * dpr, 2 * dpr, h - 4 * dpr, c); if (s) txt(g, s, X + 5 * dpr, y + h / 2 + 3 * dpr, size * dpr, c, { w: 600, max: x + w - X - 8 * dpr }); }
  for (const [t, s] of ticks) { const X = x + w * t; box(g, X, y + h - 3 * dpr, dpr, 3 * dpr, "rgba(190,206,214,.6)"); txt(g, s, X, y + h + size * 1.9 * dpr, size * dpr, SOFT, { a: "center" }); }
  const X = Math.round(x + w * clamp(u, 0, 1)); box(g, X - 1.2 * dpr, y + 1 * dpr, 2.4 * dpr, h * over, "rgba(196,208,214,.85)"); box(g, X - 3.5 * dpr, y + h / 2 - 1.5 * dpr, 7 * dpr, 3 * dpr, "rgba(226,236,240,.95)");
}
/** Küçük, sağa dayalı adlarla iki sütunluk ince liste (film: siyah bloktaki yazılar). */
const tiny = (g, x, y, rows, dpr, { size = 7.5, lh = 11, c = "rgba(196,214,222,.86)" } = {}) => rows.forEach(([k, v], i) => { txt(g, k, x - 4 * dpr, y + i * lh * dpr, size * dpr, "rgba(150,176,188,.85)", { a: "right" }); txt(g, v, x + 4 * dpr, y + i * lh * dpr, size * dpr, c, { w: 600 }); });
/** Rozet: bakır şeritler üstünde gri metal künye (film: SCH.90). */
export function badge(g, x, y, w, h, dpr, text) {
  for (const [i, c] of [[0, "#8a4d1f"], [1, "#c07a35"], [2, "#6d3b18"], [3, "#d8954a"]]) { g.save(); g.translate(x + w * (0.22 + i * 0.17), y + h / 2); g.rotate(-0.95); box(g, -h * 0.62, -h * 0.075, h * (1.16 + (i % 2) * 0.22), h * 0.15, c); g.restore(); }
  const by = y + h * 0.27, bh = h * 0.46; g.fillStyle = grad(g, 0, by, 0, by + bh, [0, "#c3ccd1"], [0.45, "#7f8a91"], [1, "#4a545b"]); g.beginPath(); g.roundRect(x, by, w, bh, bh * 0.36); g.fill(); g.strokeStyle = "rgba(8,14,18,.8)"; g.lineWidth = dpr; g.stroke(); txt(g, text, x + w / 2, by + bh * 0.72, bh * 0.66, "#0b1318", { w: 700, a: "center" });
}

// ------------------------------------------------------------ HALKA RADAR
/** Halka radar (film 1:20-1:34): koyu camda ince yeşil halka işlemci; dıştaki soluk halkalar günün geçen kısmı ve bellek, içteki disk ya da pil. */
export function radarScene(c, ws) {
  const fit = canvasFitter(c, 1.5), at = {};
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return; const T = ws.tele, L = ws.ltele, l = ws.link || {}, pc = T.cpu.length > 0, d = new Date(), day = (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440, ease = (k, v) => (at[k] = lerp(at[k] ?? 0, Number.isFinite(v) ? v : 0, 0.1));
    const A = pc ? ["İŞLEMCİ", T.cpu.at(-1)] : ["AKICILIK", L.fps], B = pc ? ["BELLEK", T.ram.at(-1)] : [L.memName, L.mem], C = pc && T.x.length ? [T.xName || "DİSK", T.x.at(-1)] : [L.batName, L.bat ?? L.netV], low = H < 210 * dpr, cx = W * 0.5, cy = H * (low ? 0.47 : 0.45), R = Math.min(W * 0.285, H * 0.27), hot = pc && A[1] > 85, q0 = -Math.PI / 2;
    // cam: siyah zemin, iç dikey çizgiler, arkada soluk mavi yansıma
    box(g, 0, 0, W, H, "rgba(1,5,10,.86)"); for (const u of [0.055, 0.945]) box(g, W * u, 0, dpr, H, "rgba(140,170,186,.26)"); g.fillStyle = grad(g, W * 0.62, 0, W * 0.9, 0, [0, "rgba(22,52,74,0)"], [0.7, "rgba(38,104,150,.62)"], [1, "rgba(22,52,74,0)"]); g.fillRect(W * 0.62, cy - R * 0.4, W * 0.28, R * 1.55); box(g, W * 0.16, 0, W * 0.34, H * 0.2, "rgba(18,30,40,.4)");
    // dış halkalar: gün ve bellek
    const b = ease("b", B[1]) / 100, a = ease("a", A[1]) / 100, k = ease("c", C[1]) / 100; arc(g, cx, cy, R * 1.62, 0, TAU, "rgba(126,150,164,.26)", 1.4 * dpr); arc(g, cx, cy, R * 1.62, q0, q0 + day * TAU, "rgba(214,230,238,.85)", 2 * dpr); arc(g, cx, cy, R * 1.36, 0, TAU, "rgba(110,140,158,.2)", dpr, [2 * dpr, 5 * dpr]); arc(g, cx, cy, R * 1.36, q0, q0 + b * TAU, "rgba(110,184,232,.95)", 2 * dpr);
    // ince yeşil halka: işlemci
    arc(g, cx, cy, R, 0, TAU, hot ? "rgba(255,150,70,.14)" : "rgba(120,200,90,.13)", R * 0.16); arc(g, cx, cy, R, 0, TAU, hot ? "rgba(150,84,36,.95)" : "rgba(70,128,46,.96)", R * 0.055); lit(g, hot ? "rgba(255,150,70,.9)" : "rgba(130,230,80,.9)", R * 0.16, () => arc(g, cx, cy, R, q0, q0 + clamp(a, 0.006, 1) * TAU, hot ? "#ffb06a" : "#9be85c", R * 0.062));
    arc(g, cx, cy, R * 0.36, 0, TAU, "rgba(120,146,160,.3)", R * 0.05); arc(g, cx, cy, R * 0.36, q0, q0 + clamp(k, 0.006, 1) * TAU, "rgba(170,196,208,.8)", R * 0.05); arc(g, cx, cy, R * 0.26, time * 0.5, time * 0.5 + 4.2, "rgba(110,140,156,.4)", dpr);
    lit(g, "rgba(170,228,248,.7)", R * 0.12, () => txt(g, pct(A[1]), cx, cy + R * 0.08, R * 0.23, "#fff", { w: 600, a: "center" })); txt(g, up(A[0]), cx, cy + R * 0.62, clamp(R * 0.115, 7 * dpr, 11 * dpr), SOFT, { a: "center" });
    // ufuk çizgisi, üstünde saniyenin yeri
    const hy = cy + R * 1.02, sec = (d.getSeconds() + d.getMilliseconds() / 1000) / 60; line(g, W * 0.055, hy, W * 0.945, hy, "rgba(96,142,172,.5)", dpr); box(g, W * 0.17, hy, W * 0.62, 9 * dpr, "rgba(28,84,128,.7)"); for (const [u, w, col] of [[0.5, 0.05, "#7fc0ec"], [0.6, 0.03, "#c4e4f6"], [0.66, 0.06, "#5aa2d8"]]) box(g, W * u, hy + 1.5 * dpr, W * w, 5 * dpr, col); box(g, W * (0.17 + 0.6 * sec), hy - 2 * dpr, 2 * dpr, 13 * dpr, "#eef6f9");
    // uçlar ve etiketler
    const on = (r, f) => [cx + Math.cos(q0 + f * TAU) * r, cy + Math.sin(q0 + f * TAU) * r], [dx, dy] = on(R * 1.62, day), [bx, by] = on(R * 1.36, b), fs = clamp(R / dpr * 0.1, 7.5, 10.5) * dpr; dot(g, dx, dy, 2.6 * dpr, "#fff"); dot(g, bx, by, 2 * dpr, "#9fc6e6");
    const tag = (s, x, y, r2, col = "rgba(214,228,236,.92)") => { g.font = `600 ${Math.round(fs)}px ${COND}`; const w = g.measureText(s).width, X = clamp(x + (r2 ? 7 * dpr : -w - 7 * dpr), W * 0.07, W * 0.93 - w); txt(g, s, X, y, fs, col, { w: 600 }); }; tag(`GÜN ${pct(day * 100)}`, dx, clamp(dy, fs * 2, H * 0.8), dx > cx); tag(`${B[0]} ${pct(B[1])}`, bx, clamp(by + fs * 0.4, fs * 3, H * 0.8), bx > cx, "rgba(150,196,228,.95)"); if (!low) tag(hm(d), cx - R * 1.68, cy - R * 0.2, false, "rgba(214,190,96,.95)");
    eyeMark(g, W * 0.055 + 13 * dpr, 13 * dpr, 4.4 * dpr, dpr);
    const S = [up(l.host || l.where || "BU CİHAZ").slice(0, 18), `${up(C[0])} ${pct(C[1])}`, up(l.live ? "CANLI" : "HAZIR")], fy = H * (low ? 0.93 : 0.9); S.forEach((t, i) => txt(g, t, W * [0.09, 0.5, 0.91][i], fy, clamp(W / dpr / 34, 8, 11) * dpr, i === 2 ? "#eef6f9" : SOFT, { w: 600, a: ["left", "center", "right"][i], max: W * 0.4 })); if (!low) for (let i = 0; i < 5; i++) box(g, W * (0.2 + i * 0.135), H - 9 * dpr, W * 0.055, 1.6 * dpr, i / 5 <= sec ? "rgba(150,196,220,.75)" : "rgba(90,130,154,.4)");
  };
}

// ------------------------------------------------------------ OLAY BANDI
const LANE = { you: 0.24, ai: 0.34, tool: 0.56, ok: 0.66, cmd: 0.3, out: 0.46, sys: 0.5, err: 0.8, llm: 0.74, up: 0.7 }, KNAME = { you: "SİZ", ai: "JARVIS", tool: "ARAÇ", ok: "TAMAM", err: "HATA", sys: "SİSTEM", cmd: "KOMUT", out: "ÇIKTI", llm: "BEYİN", up: "YÜKSELTME" };
/** Kırmızı çizgili düğüm bandı (film: 2/04, 3/04, 4/01): her çizgi bir olay, daire olayın türüne göre yerleşir; ardışık olaylar birbirine bağlıdır. */
export function nodeBand(g, x, y, w, h, dpr, ws, time, { gap = 17, ground = "rgba(1,14,26,.62)" } = {}) {
  box(g, x, y, w, h, ground); grid(g, x, y, w, h, 13 * dpr, "rgba(120,170,200,.045)"); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); const st = (ws._band ||= { n: 0, off: 0 }), G = gap * dpr, all = ws.lines.filter((q) => q[1] !== "out"), n = Math.ceil(h / G) + 1, total = all.length; if (st.n !== total) { st.off = Math.min(3, st.off + Math.max(0, total - st.n)); st.n = total; } st.off = Math.max(0, st.off - 0.05 - st.off * 0.05);
  const list = all.slice(-n), y1 = y + h - G * 0.7 + st.off * G, P = [], fs = 8.5 * dpr; for (let i = -1; i < n + 3; i++) { const Y = Math.round(y1 - i * G); box(g, x, Y, w, dpr, i % 4 === 0 ? "rgba(214,44,54,.9)" : "rgba(150,30,42,.66)"); }
  list.forEach((q, i) => { const j = list.length - 1 - i, k = total - 1 - j, r = Math.abs(Math.sin(k * 12.9898) * 43758.5453) % 1; P.push([x + w * clamp((LANE[q[1]] ?? 0.5) + (r - 0.5) * 0.22, 0.08, 0.86), y1 - j * G, q, j]); });
  for (let i = 1; i < P.length; i++) { const [ax, ay, p] = P[i - 1], [bx, by, q] = P[i], near = (q[3] || 0) - (p[3] || 0) < 8000; if (!near) g.setLineDash([1.5 * dpr, 3.5 * dpr]); line(g, ax, ay, bx, by, near ? "rgba(122,168,62,.72)" : "rgba(150,176,188,.5)", dpr); g.setLineDash([]); }
  const now = Date.now(); P.forEach(([X, Y, q, j]) => { const fresh = clamp(1 - (now - (q[3] || 0)) / 5000, 0, 1), bad = q[1] === "err", r = (4.6 + fresh * 2.4) * dpr; dot(g, X, Y, r, "rgba(3,14,24,.9)"); arc(g, X, Y, r, 0, TAU, bad ? "#ff5a48" : fresh > 0 ? "#d6ff6a" : "rgba(150,196,60,.95)", 1.3 * dpr); dot(g, X, Y, 1.1 * dpr, bad ? "#ffb0a6" : "#cfe89a"); if (j % 3 === 0) txt(g, q[0].slice(0, 5), x + w - 5 * dpr, Y - 3 * dpr, fs, LIGHT, { a: "right" }); if (w > 130 * dpr && (j % 3 === 1 || fresh > 0.2)) txt(g, KNAME[q[1]] || up(q[1]), X + 8 * dpr, Y - 3 * dpr, fs * 0.92, fresh > 0.2 ? "#eef8d0" : DIM, { max: x + w - X - 40 * dpr }); });
  if (P.length > 1) { const [ax, ay] = P.at(-2), [bx, by] = P.at(-1), u = (time * 0.5) % 1; dot(g, lerp(ax, bx, u), lerp(ay, by, u), 1.8 * dpr, "#fff"); } g.restore();
}
/** OLAYLAR penceresi: üstte son dakikanın zaman kutusu, ortada düğüm bandı, altta siyah zeminde açık renk sayılar. */
export function eventScene(c, ws) {
  const fit = canvasFitter(c, 1.5);
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return; const tall = H > 300 * dpr, y0 = tall ? Math.round(H * 0.2) : 0, y1 = tall ? Math.round(H * 0.8) : H, now = Date.now(), d = new Date();
    if (tall) {
      box(g, 0, 0, W, y0, grad(g, 0, 0, W, y0, [0, "#174569"], [1, "#256a98"])); grid(g, W * 0.3, 4 * dpr, W * 0.44, y0 - 8 * dpr, 6 * dpr, "rgba(130,176,204,.05)"); const ev = ws.lines.filter((l) => now - (l[3] || 0) < 60000);
      timeTrack(g, 8 * dpr, 12 * dpr, W - 16 * dpr, 17 * dpr, dpr, { u: 0.94, left: "SON 1 DK", over: Math.min(3.6, (y0 - 30 * dpr) / (17 * dpr)), marks: ev.slice(-24).map((l) => [0.94 * (1 - (now - l[3]) / 60000), l[1] === "err" ? "rgba(255,96,80,.95)" : "rgba(150,196,60,.85)"]) });
      txt(g, `${ev.length} OLAY`, 9 * dpr, y0 - 12 * dpr, clamp(W / dpr / 13, 11, 18) * dpr, "#eef6f9", { w: 300 }); txt(g, hms(d), W - 26 * dpr, y0 - 12 * dpr, 9 * dpr, SOFT, { a: "right" });
    }
    nodeBand(g, 0, y0, W, y1 - y0, dpr, ws, time); if (!tall) return;
    // sayılar: üst satır küçük ad, altında değer
    const T = ws.tele, L = ws.ltele, P = ws.procs, msgs = ws.lines.filter((l) => l[1] === "you" || l[1] === "ai").length, up1 = Math.floor((performance.now() - (ws.t0 || 0)) / 60000), N = [["MESAJ", msgs], ["ARAÇ", P.length], ["HATA", ws.lines.filter((l) => l[1] === "err").length], ["PENCERE", ws.wins?.size || 0], ["PROJE", ws.bench?.list?.length || 0], ["DAKİKA", up1], ["İŞLEMCİ", Number.isFinite(T.cpu.at(-1)) ? Math.round(T.cpu.at(-1)) : Math.round(L.fps || 0)], ["BELLEK", Math.round(T.ram.at(-1) ?? L.mem ?? 0)], ["YANIT", ws.link?.ms ? Math.round(ws.link.ms) : "—"]];
    if (!T.cpu.length) N[6][0] = "AKICI"; box(g, 0, y1, W, H - y1, "rgba(1,4,8,.78)"); const cols = W > 190 * dpr ? 3 : 2, rows = Math.min(3, Math.floor((H - y1) / (25 * dpr))), cw = (W - 16 * dpr) / cols, rh = (H - y1 - 4 * dpr) / Math.max(1, rows), fs = clamp(rh * 0.5, 12 * dpr, 19 * dpr);
    N.slice(0, cols * rows).forEach(([k, v], i) => { const X = 9 * dpr + (i % cols) * cw, Y = y1 + 3 * dpr + (Math.floor(i / cols) + 1) * rh - rh * 0.2; txt(g, k, X, Y - fs * 0.92, 7 * dpr, "rgba(126,160,176,.9)"); txt(g, v, X, Y, fs, "#e9f2f6", { w: 300 }); });
  };
}

// ------------------------------------------------------------ KOMUTA (mavi pencere, gri listeler)
/** Gri açılır liste: ilk satırlar petrol, seçili satır turkuaz. n: görünen satır sayısı. Döner: satır yükseklikleri için [y, h]. */
export function popList(g, x, y, w, rows, dpr, { n = rows.length, head = 1, sel = -1, rh = 13 } = {}) {
  const k = clamp(n, 0, rows.length), h = rh * dpr, H = k * h; if (H <= 0) return []; box(g, x + 3 * dpr, y + 3 * dpr, w, H, "rgba(0,4,8,.45)"); box(g, x, y, w, H, grad(g, 0, y, 0, y + H, [0, "#eaf3f6"], [0.55, "#c4d2d8"], [1, "#a3b4bc"])); box(g, x + w - 4 * dpr, y, 4 * dpr, H, "rgba(84,112,126,.6)"); g.save(); g.beginPath(); g.rect(x, y, w, H); g.clip();
  const out = []; for (let i = 0; i < Math.ceil(k); i++) { const Y = y + i * h, on = i === sel; if (on || i < head) box(g, x, Y, w, h, on ? "#3cc7d2" : "#2b8fa6"); g.font = `600 ${Math.round(rh * 0.72 * dpr)}px ${COND}`; g.fillStyle = on ? "#04222a" : i < head ? "#fff" : "#12262f"; g.fillText(cutTo(g, String(rows[i]), w - 10 * dpr), x + 4 * dpr, Y + h * 0.74); out.push([Y, h]); } g.restore(); frame(g, x, y, w, H, "rgba(20,30,38,.8)", dpr); return out;
}
/** Üstteki cetvel şeridi: gri mavi zemin, düzensiz çentikler; gerçek cetveldir, sayıları pencerenin genişliğidir (piksel). */
function rulerStrip(g, x, y, w, h, dpr, pos) {
  box(g, x, y, w, h, grad(g, 0, y, 0, y + h, [0, "#33789b"], [1, "#245c80"])); for (let i = 0; i * 8 * dpr < w; i++) { const X = x + i * 8 * dpr, b = i % 10 === 0; box(g, X, y + h * (b ? 0.24 : i % 5 ? 0.56 : 0.42), dpr, h * 0.34, `rgba(222,234,240,${b ? 0.9 : 0.42})`); if (b && i && w > 300 * dpr) txt(g, String(i * 8), X + 3 * dpr, y + h * 0.5, 7 * dpr, "rgba(226,238,244,.85)"); }
  const X = x + w * clamp(pos, 0, 1); box(g, X - 7 * dpr, y + 2 * dpr, 14 * dpr, h - 4 * dpr, "rgba(8,18,28,.7)"); frame(g, X - 7 * dpr, y + 2 * dpr, 14 * dpr, h - 4 * dpr, "rgba(226,238,244,.8)", dpr);
}
/** Mavi pencerenin sağındaki dikey zaman çizgisi (film 1:39): zeytin yeşili çizgi, noktalar son olaylar; en yenisi altta. */
function timeBand(g, x, y, w, h, dpr, ws, time) {
  const X = x + w * 0.38, gap = 24 * dpr, n = Math.max(2, Math.floor((h - 46 * dpr) / gap)), L = ws.lines.filter((q) => q[1] !== "out").slice(-n), y1 = y + h - 28 * dpr, fs = 9 * dpr, now = Date.now(); box(g, x, y, w, h, grad(g, x, y, x + w, y + h, [0, "#0c1b28"], [1, "#122a3c"])); box(g, x, y, dpr, h, "rgba(170,222,240,.45)"); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  lit(g, "rgba(170,186,90,.7)", 8 * dpr, () => box(g, X - 1.5 * dpr, y + h * 0.03, 3 * dpr, h * 0.93, "#8e9a58")); const u = (time * 0.12) % 1; dot(g, X, lerp(y + h * 0.03, y + h * 0.96, u), 2.2 * dpr, "rgba(244,255,214,.9)");
  L.forEach((q, i) => { const Y = y1 - (L.length - 1 - i) * gap, fresh = clamp(1 - (now - (q[3] || 0)) / 5000, 0, 1), bad = q[1] === "err", a = 0.62 + fresh * 0.38; dot(g, X, Y, (3 + fresh * 2.2) * dpr, bad ? "#ff6a58" : fresh > 0 ? "#f6ffd4" : "#ccd79c"); line(g, X + 5 * dpr, Y, X + 13 * dpr, Y, "rgba(196,216,226,.6)", dpr); txt(g, q[0].slice(0, 5), X - 8 * dpr, Y + 3 * dpr, fs * 0.92, `rgba(160,196,212,${a})`, { a: "right" }); txt(g, KNAME[q[1]] || up(q[1]), X + 17 * dpr, Y + 3 * dpr, fs, `rgba(226,242,250,${a})`, { w: 600, max: x + w - X - 20 * dpr }); }); g.restore();
}
/** Kod çubukları (film 1:39, mavi pencerenin sol üstü): her sütun projenin bir dosyası, her çizgi o dosyanın gerçek bir satırı (boyu satırın uzunluğu). Yanında son yanıtın dokusu. */
function codeBars(g, x, y, w, h, dpr, ws, p, time) {
  const C = (p?.code || []).filter((q) => q.text).slice(0, 5), key = `${p?.id}|${C.length}|${Math.round(w)}x${Math.round(h)}`, bh = h - 13 * dpr, tw = clamp(w * 0.11, 26 * dpr, 46 * dpr), cw = Math.min((w * 0.56) / Math.max(1, C.length) - 7 * dpr, 86 * dpr); if (h < 34 * dpr) return;
  let M = ws._bars; if (M?.key !== key) { M = ws._bars = { key, L: C.map((q) => { const l = q.text.split("\n"), n = Math.max(8, Math.floor(cw / (2 * dpr))), s = Math.max(1, l.length / n); return { n: l.length, name: q.name.split("/").pop(), v: Array.from({ length: Math.min(n, l.length) }, (_, i) => clamp((l[Math.floor(i * s)] || "").trimEnd().length / 78, 0.04, 1)) }; }) }; }
  M.L.forEach((q, i) => { const X = x + i * (cw + 7 * dpr), lit1 = Math.floor(time * 14 + i * 9) % Math.max(1, q.v.length); box(g, X, y, cw, bh, "rgba(66,140,184,.34)"); q.v.forEach((v, j) => box(g, X + j * 2 * dpr, y, 1.4 * dpr, bh * v, j === lit1 ? "#fff" : `rgba(150,214,240,${0.4 + v * 0.45})`)); txt(g, q.name, X, y + bh + 10 * dpr, 8 * dpr, "rgba(200,230,244,.95)", { w: 600, max: cw }); });
  const X = x + M.L.length * (cw + 7 * dpr) + 6 * dpr, say = String(ws.lines.filter((l) => l[1] === "ai").at(-1)?.[2] || "").split(/\s+/); lit(g, "rgba(190,240,255,.75)", 9 * dpr, () => box(g, X, y - 4 * dpr, tw, bh * 0.94, grad(g, 0, y, 0, y + bh, [0, "#fdffff"], [1, "#cfe6ee"]))); for (let i = 0; i < 9; i++) box(g, X + 4 * dpr, y + bh * (0.05 + i * 0.09), (tw - 8 * dpr) * clamp((say[i % say.length] || "").length / 9, 0.18, 1), 1.6 * dpr, i % 4 === 1 ? "#35b4c4" : "rgba(50,92,112,.6)");
  // sağda son araçlar ya da projeler: noktalar ve ince adlar
  const T = ws.procs.length ? ws.procs.slice(-4).reverse().map((q) => [toolLabel(q.name), secs((q.t1 || performance.now()) - q.t0)]) : (ws.bench?.list || []).slice(0, 4).map((q) => [up(q.name), `${(q.files || []).length} DOSYA`]), x2 = X + tw + 16 * dpr, ww = x + w - x2, rh = Math.min(26 * dpr, h / 4); if (ww > 60 * dpr) T.forEach(([a, b], i) => { const Y = y + 7 * dpr + i * rh; dot(g, x2, Y, 2.2 * dpr, i ? "rgba(214,240,250,.9)" : "#fff"); if (i) line(g, x2, Y - rh + 3 * dpr, x2, Y - 3 * dpr, "rgba(170,214,236,.5)", dpr); txt(g, a, x2 + 8 * dpr, Y + 3 * dpr, 9 * dpr, "#eef9fd", { w: 600, max: ww - 10 * dpr }); if (rh > 21 * dpr) txt(g, b, x2 + 8 * dpr, Y + 13 * dpr, 8 * dpr, "rgba(160,206,228,.95)"); });
}
/**
 * KOMUTA (film 1:16-1:34, büyük mavi pencere): cetvel şeridi, gri araç çubuğu ve satır satır açılan listeler. Listeler gerçektir: söylenebilecek
 * komutlar (dokununca çalışır), projenin parçaları (dokununca seçilir), dosyaları, son araçlar. Geniş pencerede sağda düğüm bandı da vardır.
 */
export function commandScene(c, ws) {
  const fit = canvasFitter(c, 1.5), hits = []; let over = false, mx = -1, my = -1, t0 = 0, turn = 0, open = 0, sel = [-1, -1], use = -1; c.style.cursor = "default";
  const at = (e) => { const r = c.getBoundingClientRect(), k = c.width / Math.max(1, r.width); return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; }, find = () => hits.find((q) => mx >= q.x && mx < q.x + q.w && my >= q.y && my < q.y + q.h);
  c.addEventListener("pointermove", (e) => { over = true; [mx, my] = at(e); c.style.cursor = find() ? "pointer" : "default"; }); c.addEventListener("pointerleave", () => { over = false; mx = my = -1; }); c.addEventListener("click", (e) => { [mx, my] = at(e); const q = find(); if (q) { use = q.key; q.act(); } });
  const lists = () => {
    const B = ws.bench, p = B?.prj, H = (ws.hints || []).slice(), say = (h) => () => ws.onCommand?.(h), part = (B?.items?.() || []).map((q) => q.name).filter(Boolean), files = (p?.code || []).map((q) => q.name.split("/").pop()), tools = [...new Map(ws.procs.slice(-30).map((q) => [q.name, q])).values()].reverse();
    const cmd = (k) => { const n = 11, o = H.length ? (k * n) % H.length : 0, l = [...H.slice(o), ...H.slice(0, o)].slice(0, Math.min(n, H.length)); return { name: "SÖYLEYİN", rows: l.map((s) => [s, say(s)]) }; }, prj = { name: "PROJELER", rows: (B?.list || []).slice(0, 10).map((q, i) => [q.name, () => B.select(i, { by: "user" })]), cur: B?.i };
    const parts = { name: "PARÇALAR", rows: part.slice(0, 10).map((s) => [s, () => B.cmd("part", s)]), cur: (B?.items?.() || []).findIndex((q) => B.hot && (B.hot.part != null ? q.hot.part === B.hot.part : q.hot.group === B.hot.group)) }, dos = { name: "DOSYALAR", rows: files.slice(0, 9).map((s) => [s, () => ws.show("code", true)]) }, arac = { name: "SON ARAÇLAR", rows: tools.slice(0, 9).map((q) => [toolLabel(q.name), () => ws.show("proc", true)]) };
    const two2 = [parts, tools.length ? arac : prj, dos.rows.length > 1 ? dos : prj].filter((q) => q.rows.length); return [cmd(turn), two2[turn % Math.max(1, two2.length)] || prj].filter((q) => q.rows.length);
  };
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return; hits.length = 0; const band = W > 400 * dpr && ws.form === "ultra" ? Math.round(W * 0.28) : 0, X1 = W - band, d = new Date(), B = ws.bench, p = B?.prj; if (!t0) t0 = time; const cyc = 24; if (time - t0 > cyc && !over) { t0 = time; turn++; sel = [-1, -1]; } if (over && time - t0 > cyc - 3) t0 = time - cyc + 3;
    g.fillStyle = grad(g, 0, 0, X1 * 0.7, H, [0, "#174a78"], [0.5, "#1c5288"], [1, "#143c6a"]); g.fillRect(0, 0, W, H); const sh = 19 * dpr; rulerStrip(g, 0, 0, W, sh, dpr, 0.08 + 0.84 * ((time * 0.02) % 1)); box(g, 0, sh, W, 11 * dpr, "rgba(92,146,188,.5)"); lit(g, "rgba(150,222,250,.8)", 6 * dpr, () => box(g, 0, sh + 11 * dpr, W, 1.8 * dpr, "#eefaff")); for (const u of [0.24, 0.62]) box(g, W * u, sh + 7 * dpr, 1.6 * dpr, 6 * dpr, "#eefaff"); box(g, W * 0.3, sh + 3 * dpr, W * 0.25, 5 * dpr, "rgba(110,222,236,.85)");
    const yA = sh + 13 * dpr, tall = H > 400 * dpr, y0 = yA + (tall ? (H - yA) * 0.27 : 0); if (band) timeBand(g, X1, yA, band, H - yA, dpr, ws, time); if (tall) codeBars(g, 10 * dpr, yA + 9 * dpr, X1 - 20 * dpr, y0 - yA - 12 * dpr, dpr, ws, p, time);
    // kesik halka: dakikanın geçen kısmı
    const cx = X1 * 0.7, cy = y0 + (H - y0) * 0.66, R = Math.min(X1 * 0.25, (H - y0) * 0.27); for (const k of [0.36, 0.68]) arc(g, cx, cy, R * k, 0, TAU, "rgba(140,196,236,.2)", dpr); arc(g, cx, cy, R, 0, TAU, "rgba(210,236,250,.7)", 1.5 * dpr, [2 * dpr, 4 * dpr]); arc(g, cx, cy, R * 1.05, -Math.PI / 2, -Math.PI / 2 + (d.getSeconds() / 60) * TAU, "rgba(120,214,246,.8)", 2.6 * dpr);
    // araç çubuğu: gri başlık satırı, siyah taşıma düğmeleri, petrol alanlar
    const tx = 10 * dpr, ty = y0 + 12 * dpr, tw = X1 - 20 * dpr, cell = clamp(tw / 9, 26 * dpr, 60 * dpr), F = 9.5 * dpr; box(g, tx, ty, tw, 13 * dpr, grad(g, 0, ty, 0, ty + 13 * dpr, [0, "#dce8ec"], [1, "#9fb2ba"])); txt(g, "PROJE", tx + 5 * dpr, ty + 9.6 * dpr, F * 0.94, "#0f181d", { w: 700 }); txt(g, up(p?.name || "—"), tx + 40 * dpr, ty + 9.6 * dpr, F * 0.94, "#0b2a3a", { w: 700, max: tw * 0.55 }); txt(g, `${(B?.i ?? 0) + 1}/${B?.list?.length || 1}`, tx + tw - 5 * dpr, ty + 9.6 * dpr, F * 0.94, "#0f181d", { w: 700, a: "right" });
    const by = ty + 13 * dpr, bh = 15 * dpr; box(g, tx, by, tw, bh, "rgba(8,14,18,.94)"); const K = [["◂◂", () => B?.next?.(-1)], ["▸", () => B?.cmd?.("spin")], ["▸▸", () => B?.next?.(1)], ["PATLAT", () => B?.cmd?.(B.v?.ex > 0.5 ? "assemble" : "explode")], ["RENDER", () => B?.cmd?.(B.v?.real > 0.5 ? "lines" : "render")], ["ÜST", () => B?.cmd?.("top")]], kw = tw / K.length;
    K.forEach(([s, act], i) => { const X = tx + i * kw, h = mx >= X && mx < X + kw && my >= by && my < by + bh; if (h) box(g, X, by, kw, bh, "rgba(63,134,149,.9)"); txt(g, s, X + kw / 2, by + 10.6 * dpr, 9 * dpr, h ? "#fff" : "rgba(222,232,236,.92)", { w: 600, a: "center" }); if (i) box(g, X, by + 3 * dpr, dpr, bh - 6 * dpr, "rgba(150,170,180,.4)"); hits.push({ x: X, y: by, w: kw, h: bh, key: "k" + i, act }); });
    // açılır listeler
    const L = lists(), ly = by + bh + 5 * dpr, room = H - ly - 8 * dpr, a = time - t0, close = clamp((cyc - 0.9 - a) / 0.6, 0, 1), cols = Math.min(L.length, X1 > 260 * dpr ? 2 : 1); let lx = tx;
    for (let i = 0; i < cols; i++) {
      const q = L[i], w = cols > 1 ? tw * (i ? 0.4 : 0.52) : tw * 0.9, y = ly + (i ? 14 * dpr : 0), rh = clamp(room / dpr / (q.rows.length + 1.4), 12, 17.5), max = Math.min(q.rows.length, Math.floor((room - (y - ly)) / (rh * dpr)) - 1), rows = [q.name, ...q.rows.slice(0, max).map(([s]) => s)], n = clamp((a - i * 1.6) * 9, 0, rows.length) * (a > cyc - 1.6 ? close : 1), auto = Math.floor(clamp((a - i * 1.6 - 2.2) * 1.1, 0, 99)) % Math.max(1, rows.length - 1);
      let hov = -1; const span = popList(g, lx, y, w, rows, dpr, { n, rh, sel: (hov = rows.findIndex((_, j) => j > 0 && mx >= lx && mx < lx + w && my >= y + j * rh * dpr && my < y + (j + 1) * rh * dpr)) > 0 ? hov : q.cur >= 0 && q.cur < max ? q.cur + 1 : auto + 1 }); span.forEach(([Y, h], j) => { if (j > 0) hits.push({ x: lx, y: Y, w, h, key: q.name + j, act: q.rows[j - 1][1] }); }); lx += w + tw * 0.06;
    }
    open = a; { const X = 16 * dpr + ((Math.sin(time * 0.21) + 1) / 2) * (X1 * 0.3), Y = H - 34 * dpr - ((Math.cos(time * 0.17) + 1) / 2) * 30 * dpr; g.fillStyle = "rgba(230,240,245,.8)"; g.fillRect(X - 5 * dpr, Y - dpr, 10 * dpr, 2 * dpr); g.fillRect(X - dpr, Y - 5 * dpr, 2 * dpr, 10 * dpr); }
    for (let i = 0; i < 4; i++) txt(g, hms(new Date(d - (3 - i) * 60000)), X1 * (0.07 + i * 0.16), H - 5 * dpr, 7.5 * dpr, "rgba(176,206,224,.7)");
  };
}

// ------------------------------------------------------------ DALGALAR
/** Ölçüm dalgaları (film 1:28, sağ alt): kesikli oynatma çizgisi soldan sağa ilerler, her kanal gerçek bir ölçümdür. */
export function waveScene(c, ws) {
  const fit = canvasFitter(c, 1.5), N = 260, HZ = 13, CH = [], buf = {}; let last = 0, head = 0, ft = 33, px = -1, py = -1, mv = 0, prev = 0;
  if (typeof addEventListener === "function") addEventListener("pointermove", (e) => { if (px >= 0) mv += Math.hypot(e.clientX - px, e.clientY - py); px = e.clientX; py = e.clientY; }, { passive: true });
  const ch = (k, name, color, y, a, f, o = {}) => { CH.push({ k, name, color, y, a, f, ...o }); buf[k] = new Float32Array(N).fill(o.base ?? 0); };
  ch("f", "KARE SÜRESİ", "#f2f8fb", 0.115, 0.075, () => clamp((ft - 33) / 34, -1, 1), { u: () => Math.round(ft) + " ms" }); ch("c", "İŞLEMCİ", "#bcd6e2", 0.235, 0.05, () => { const v = ws.tele.cpu.at(-1) ?? ws.ltele.fps; return Number.isFinite(v) ? v / 50 - 1 : 0; }, { ease: 0.12, u: () => pct(ws.tele.cpu.at(-1) ?? ws.ltele.fps) });
  ch("r", "BELLEK", "#5b9bd8", 0.315, 0.04, () => { const v = ws.tele.ram.at(-1) ?? ws.ltele.mem; return Number.isFinite(v) ? v / 50 - 1 : 0; }, { ease: 0.12, u: () => pct(ws.tele.ram.at(-1) ?? ws.ltele.mem) }); ch("e", "OLAY", "#5fd6dc", 0.4, 0.045, () => { const n = Date.now(); return clamp(ws.lines.filter((l) => n - (l[3] || 0) < 1500).length / 4, 0, 1.2) * (head % 2 ? 1 : -1); }, { u: () => ws.lines.length });
  ch("s", "SES", "#ee4c80", 0.49, 0.075, () => { const s = ws.specOut; if (!s) return 0; let v = 0; for (const q of s) v += q; return clamp((v / s.length) * 3.2, 0, 1.2) * (head % 2 ? 1 : -1) * (0.55 + 0.45 * Math.abs(Math.sin(head * 1.7))); }, { u: () => pct(clamp((ws.specOut?.reduce((a, v) => a + v, 0) / Math.max(1, ws.specOut?.length || 1)) * 240, 0, 100)) });
  ch("w", "AKICILIK", "#e2f6fc", 0.665, 0.06, () => { const v = ws.ltele.fps; return Number.isFinite(v) ? v / 50 - 1 : 0; }, { ease: 0.2, u: () => pct(ws.ltele.fps) }); ch("m", "İMLEÇ", "#66d8c2", 0.815, 0.045, () => { const v = clamp(mv / 160, 0, 1); mv *= 0.35; return v * (head % 2 ? 1 : -1); }, { u: () => (px < 0 ? "—" : `${Math.round(px)},${Math.round(py)}`) });
  let bytes = null, of = null; ch("b", "SON SATIR", "#c9c04e", 0.915, 0.04, () => { const l = ws.lines.at(-1); if (l !== of) { of = l; bytes = l ? new TextEncoder().encode(l[2]) : null; } return bytes?.length ? (bytes[head % bytes.length] - 88) / 52 : 0; }, { u: () => (bytes?.length || 0) + " bayt" });
  return (time) => {
    const { g, W, H, dpr } = fit(); if (prev) ft = ft * 0.6 + Math.min(120, (time - prev) * 1000) * 0.4; prev = time; if (time - last > 1.5) last = time - 1 / HZ; for (; time - last >= 1 / HZ; last += 1 / HZ) { head++; for (const q of CH) { const v = q.f(), b = buf[q.k], o = b[(head - 1 + N) % N]; b[head % N] = q.ease ? o + (v - o) * q.ease : v; } }
    g.clearRect(0, 0, W, H); if (W < 60 || H < 50) return; const u = (head % N) / N, X = Math.round(u * W), foot = H > 190 * dpr ? 16 * dpr : 0, h = H - foot; box(g, 0, 0, W, h, grad(g, 0, 0, 0, h, [0, "#0b1f33"], [0.55, "#0c1c30"], [1, "#0a1620"])); box(g, 0, h * 0.35, W, h * 0.2, "rgba(16,48,84,.6)"); const y0 = h * 0.555, y1 = h * 0.75; box(g, 0, y0, W, y1 - y0, grad(g, 0, y0, 0, y1, [0, "#2878a4"], [1, "#1f6592"])); box(g, W * 0.43, h * 0.028, W * 0.57, 6 * dpr, "#45b4d4"); box(g, 0, y0, W, 1.4 * dpr, "rgba(176,230,248,.7)"); box(g, 0, y1, W, h - y1, "#141e20"); grid(g, 0, 0, W, h, 14 * dpr, "rgba(140,190,214,.035)");
    // petrol bantta son araçlar: açık mavi basamaklar (süresi kadar uzun)
    const P = ws.procs.slice(-7), now = performance.now(); let sx = W * 0.5; const sh = (y1 - y0) * 0.13; P.forEach((p, i) => { const w = clamp(Math.log10(Math.max(12, (p.t1 || now) - p.t0)) / 5, 0.1, 1) * W * 0.26, x = Math.min(sx, W - w); box(g, x, y0 - sh * 0.8 + i * sh, w, sh * 1.35, p.ok === false ? "rgba(224,110,96,.9)" : p.t1 ? "#58c2e2" : "#f2fbff"); sx = x + w * 0.62; });
    for (const q of CH) {
      const b = buf[q.k], Y = q.y * h, A = q.a * h; g.strokeStyle = q.color; g.lineWidth = 1.5 * dpr; g.lineJoin = "round"; g.beginPath(); let pen = false; for (let i = 0; i < N; i++) { const j = head - (head % N) + i - (i > head % N ? N : 0); if (j < 0 || (i > head % N && i < (head % N) + 4)) { pen = false; continue; } const x = (i / N) * W, y = Y - b[i] * A; pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; } g.stroke();
    }
    g.setLineDash([9 * dpr, 4 * dpr, 2 * dpr, 4 * dpr]); line(g, X, 0, X, h, "rgba(250,252,255,.95)", 1.8 * dpr); g.setLineDash([]); box(g, X - 2 * dpr, 0, 4 * dpr, 5 * dpr, "#fff");
    // oynatma çizgisinin yanında kanal adları ve değerleri
    const rt = u > 0.62, ob = ws.wins?.get?.("orb"), side = ob && !ob.hidden && ws.onDesk?.(ob) && W > 380 * dpr, lw = side ? Math.min(104 * dpr, W * 0.2) : 104 * dpr, lx = side ? W - lw - 4 * dpr : rt ? X - lw - 6 * dpr : X + 7 * dpr, lh = Math.min(10.5 * dpr, (h * 0.5) / CH.length); if (W > 230 * dpr) { box(g, lx - 3 * dpr, 6 * dpr, lw, lh * CH.length + 5 * dpr, "rgba(2,9,16,.72)"); CH.forEach((q, i) => { const y = 6 * dpr + (i + 1) * lh; box(g, lx, y - lh * 0.45, 4 * dpr, dpr, q.color); txt(g, q.name, lx + 7 * dpr, y, lh * 0.8, "rgba(206,222,230,.92)"); txt(g, q.u?.() ?? "", lx + lw - 8 * dpr, y, lh * 0.8, "#fff", { a: "right", w: 600 }); }); }
    if (foot) { box(g, 0, h, W, foot, "rgba(3,10,18,.9)"); const K = [["X", innerWidth], ["Y", innerHeight], ["Z", pct(ws.ltele.fps)]]; for (const [x, w, f] of [[8, 0.2, ws.tele.cpu.at(-1) ?? ws.ltele.fps], [8 + (W / dpr) * 0.23, 0.2, ws.tele.ram.at(-1) ?? ws.ltele.mem]]) { frame(g, x * dpr, h + 5 * dpr, W * w, 6 * dpr, "rgba(150,176,190,.55)", dpr); dot(g, x * dpr + 4 * dpr + (W * w - 8 * dpr) * clamp((f || 0) / 100, 0, 1), h + 8 * dpr, 2 * dpr, "#fff"); } K.forEach(([k, v], i) => { const x = W - (K.length - i) * 58 * dpr; txt(g, k, x, h + 11.5 * dpr, 8 * dpr, SOFT); box(g, x + 9 * dpr, h + 3 * dpr, 40 * dpr, 10.5 * dpr, "rgba(0,2,5,.95)"); txt(g, v, x + 45 * dpr, h + 11.5 * dpr, 8 * dpr, LIGHT, { a: "right" }); }); }
  };
}

// ------------------------------------------------------------ SAATLİK SÜTUNLAR
/** Bugünün saat saat yoğunluğu (film: SATELLITES): beyaz sütunlar o saatteki mesaj, araç ve olay sayısıdır; yanlarda toplamlar. */
export function histScene(c, ws) {
  const fit = canvasFitter(c, 1.5), at = new Float32Array(24), sp = new Float32Array(10); let talk = 0;
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return; const D = ws.hourly?.() || { h: [] }, d = new Date(), now = d.getHours(), sum = (k) => D.h.reduce((a, q) => a + (q?.[k] || 0), 0), n = 10, first = clamp(now - n + 1, 0, 24 - n), V = Array.from({ length: n }, (_, i) => { const q = D.h[first + i]; return q ? q.m + q.t + q.e : 0; }), max = Math.max(4, ...V);
    box(g, 0, 0, W, H, grad(g, 0, 0, 0, H, [0, "#0f2c4a"], [1, "#0c2540"])); const sw = clamp(W * 0.25, 44 * dpr, 88 * dpr), foot = 20 * dpr, x0 = sw + 12 * dpr, x1 = W - sw - 12 * dpr, y1 = H - foot - 25 * dpr;
    const cells = [["MESAJ", sum("m")], ["ARAÇ", sum("t")], ["HATA", sum("e")], ["OLAY", ws.lines.length]], R = [["PROJE", ws.bench?.list?.length || 0], ["PANEL", [...(ws.wins?.values() || [])].filter((w) => w.dyn).length], ["YETENEK", ws.nodes?.used?.() || 0], ["YANIT", ws.link?.ms ? secs(ws.link.ms) : "—"]], ch = Math.min(26 * dpr, (H - foot - 12 * dpr) / 4);
    const col = (l, x) => l.forEach(([k, v], i) => { const y = 7 * dpr + i * ch; box(g, x, y, sw, ch - 5 * dpr, i % 2 ? "rgba(6,18,30,.7)" : "rgba(2,9,16,.85)"); frame(g, x, y, sw, ch - 5 * dpr, "rgba(110,150,172,.35)", dpr); txt(g, k, x + 4 * dpr, y + (ch - 5 * dpr) * 0.68, 8 * dpr, SOFT, { max: sw * 0.6 }); txt(g, v, x + sw - 4 * dpr, y + (ch - 5 * dpr) * 0.7, 9 * dpr, "#f2f8fa", { w: 600, a: "right" }); }); col(cells, 6 * dpr); col(R, W - sw - 6 * dpr);
    // konuşma sürerken sütunlar sesin gerçek tayfına döner (film 1:24: kürenin yanındaki beyaz sütunlar)
    const live = ws.state === "speaking" || ws.state === "listening"; talk = lerp(talk, live ? 1 : 0, 0.18); if (live) { const q = ws.spectrum?.(64, time); for (let i = 0; i < n; i++) sp[i] = Math.max(sp[i] * 0.72, clamp((q ? q[3 + i * 3] : 0) * 1.5, 0.02, 1)); }
    const bw = (x1 - x0) / n; V.forEach((v0, i) => { const j = first + i, v = talk > 0.5 ? 0 : v0; at[j] = lerp(at[j], v0 / max, 0.16); const x = x0 + i * bw, h = Math.max(1.5 * dpr, lerp(at[j], sp[i], talk) * (y1 - 14 * dpr)), cur = j === now || talk > 0.5; box(g, x + bw * 0.14, y1 - h, bw * 0.72, h, cur ? "#fff" : v ? "rgba(214,228,234,.92)" : "rgba(120,156,176,.5)"); if (v && bw > 11 * dpr) txt(g, v, x + bw / 2, y1 - h - 3 * dpr, 7.5 * dpr, cur ? "#fff" : SOFT, { a: "center" }); if (talk < 0.5) txt(g, two(j), x + bw / 2, y1 + 9 * dpr, 7.5 * dpr, cur ? "#fff" : DIM, { a: "center", w: cur ? 700 : 500 }); });
    const lw = Math.min(x1 - x0, 84 * dpr), lx = (x0 + x1) / 2 - lw / 2; box(g, lx, y1 + 13 * dpr, lw, 10 * dpr, "rgba(1,6,12,.92)"); frame(g, lx, y1 + 13 * dpr, lw, 10 * dpr, "rgba(120,160,180,.4)", dpr); txt(g, talk > 0.5 ? "SES" : "SAATLER", lx + lw / 2, y1 + 21 * dpr, 7.5 * dpr, LIGHT, { a: "center" });
    box(g, 0, H - foot, W, foot, "rgba(2,9,16,.88)"); const w = ws.day?.().weather, S = [`BUGÜN ${sum("m") + sum("t") + sum("e")}`, w?.place ? up(w.place) : hms(d), ws.link?.live ? "CANLI" : "HAZIR"]; S.forEach((s, i) => txt(g, s, W * [0.06, 0.5, 0.94][i], H - foot * 0.34, 8.5 * dpr, LIGHT, { a: ["left", "center", "right"][i], w: 600 }));
  };
}

// ------------------------------------------------------------ BASAMAKLAR (İŞLEMLER)
/** İş sürerken basamakların önüne gelen iki kare önizleme (film 1:36): solda işin ilerlemesi (yeşil halka), sağda geçen süre (beyaz yay). */
function previews(g, W, H, top, dpr, k, time, ws, job) {
  const s = Math.min(W * 0.4, (H - top) * 0.72), y = top + (H - top) * 0.1, f = clamp(ws.bench?.work?.f ?? ws.planF ?? ((time * 0.18) % 1), 0, 1), sec = job ? (performance.now() - job.t0) / 1000 : 0; g.save(); g.globalAlpha = clamp(k, 0, 1);
  [[W * 0.12, 0], [W * 0.12 + s * 1.12, 1]].forEach(([x, i]) => {
    const yy = y + (1 - k) * 14 * dpr, m = 5 * dpr, cx = x + s / 2, cy = yy + s * 0.46, R = s * 0.27; box(g, x, yy, s, s, "rgba(1,5,9,.97)"); frame(g, x, yy, s, s, "rgba(150,180,196,.4)", dpr); box(g, x + m, yy + m, s - m * 2, s - m * 2, grad(g, 0, yy, 0, yy + s, [0, "#14465c"], [0.62, "#1a5a74"], [1, "#0f3547"])); g.save(); g.beginPath(); g.rect(x + m, yy + m, s - m * 2, s - m * 2); g.clip();
    if (i) { arc(g, cx, cy, R, 0, TAU, "rgba(214,232,238,.28)", 1.6 * dpr); arc(g, cx, cy, R, -Math.PI / 2, -Math.PI / 2 + ((sec % 10) / 10) * TAU, "#f4fafc", 2.6 * dpr); dot(g, cx, cy, 2.4 * dpr, "#fff"); txt(g, sec < 60 ? sec.toFixed(1) + " s" : Math.floor(sec / 60) + " dk", cx, yy + s * 0.9, s * 0.1, "#f0f8fa", { w: 600, a: "center" }); }
    else { arc(g, cx, cy, R * 1.35, 0, TAU, "rgba(150,190,206,.3)", dpr); arc(g, cx, cy, R, 0, TAU, "rgba(70,112,54,.9)", R * 0.13); arc(g, cx, cy, R, -Math.PI / 2, -Math.PI / 2 + clamp(f, 0.02, 1) * TAU, "#a6e070", R * 0.15); txt(g, up(job ? toolLabel(job.name) : "TAMAM"), cx, yy + s * 0.9, s * 0.09, "#f0f8fa", { w: 600, a: "center", max: s * 0.84 }); }
    g.restore(); for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) dot(g, x + 3 * dpr + u * (s - 6 * dpr), yy + 3 * dpr + v * (s - 6 * dpr), 1.5 * dpr, "#e6f0f4"); eyeMark(g, x + s - m - 8 * dpr, yy + m + 8 * dpr, 3.2 * dpr, dpr);
  }); g.restore();
}

/**
 * İŞLEMLER (film 1:28, sağ monitör): üstte gri zaman kutusu, petrol bant ve aşağı inen açık mavi basamaklar. Her basamak bir araç çağrısı ya da
 * (araç yokken) son olaylardan biridir; bir önceki nerede bittiyse oradan başlar, boyu süresi ya da metnin uzunluğudur.
 */
export function stairBoard(c, ws) {
  const fit = canvasFitter(c, 1.5); let grow = 0, sig = "", peek = 0;
  return (time, dt = 0.05) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return; const now = performance.now(), jobs = ws.procs.slice(-14), live = jobs.some((p) => !p.t1), top = H > 150 * dpr ? clamp(H * 0.26, 34 * dpr, 60 * dpr) : 0, h = H - top;
    const S = jobs.length ? jobs.map((p) => ({ v: clamp(Math.log10(Math.max(12, (p.t1 || now) - p.t0)) / 4.4, 0.14, 1), s: toolLabel(p.name), t: secs((p.t1 || now) - p.t0), on: !p.t1, bad: p.ok === false })) : ws.lines.slice(-12).map((l) => ({ v: clamp(String(l[2]).length / 60, 0.14, 1), s: up(l[2]).slice(0, 40), t: l[0].slice(0, 5), bad: l[1] === "err" }));
    box(g, 0, top, W, h, "rgba(0,4,10,.8)"); box(g, 0, top, W, h * 0.3, grad(g, 0, top, W, top, [0, "#1d6188"], [1, "#2a80a8"])); grid(g, 0, top, W, h, 12 * dpr, "rgba(130,180,206,.05)"); if (!S.length) return;
    const k = S.length + "|" + (S.at(-1)?.s || ""); if (k !== sig) { sig = k; grow = 0; } grow = Math.min(1, grow + dt * 2.2); const sum = S.reduce((a, q) => a + q.v, 0), x0 = 0, ww = W * 1.0, rh = Math.min(h / (S.length * 0.86 + 1.6), 21 * dpr), y0 = top + Math.max(6 * dpr, (h - rh * (S.length * 0.86 + 0.5)) * 0.4); let x = x0;
    const at = S.map((q, i) => { const w = (q.v / sum) * ww * (S.length > 3 ? 1 : 0.8), o = [x, y0 + i * rh * 0.86, Math.max(10 * dpr, w * 1.42)]; x += w; return o; }); g.save(); g.beginPath(); g.rect(0, top, W, h); g.clip();
    S.forEach((q, i) => { const [X, Y, w] = at[i], last = i === S.length - 1, W1 = w * (last ? grow : 1); box(g, X, Y, W1, rh, q.bad ? "rgba(214,104,90,.95)" : q.on ? "#f2f9fc" : grad(g, X, 0, X + w, 0, [0, "#a6dcf2"], [1, "#dff4fc"])); if (q.on) { const u = (time * 0.7) % 1; box(g, X + w * u * 0.8, Y, w * 0.2, rh, "rgba(74,196,206,.7)"); } });
    if (rh > 8.5 * dpr) S.forEach((q, i) => { const [X, Y, w] = at[i], fs = clamp(rh * 0.62, 8 * dpr, 11 * dpr), ink = (i === S.length - 1 && grow < 0.5) ? "rgba(6,20,30,0)" : "#0a2130", s = `${q.s}`; g.font = `600 ${Math.round(fs)}px ${COND}`; const tw = g.measureText(s).width, vis = Math.min(w, W - X) - 8 * dpr; if (tw < vis) txt(g, s, X + 5 * dpr, Y + rh * 0.72, fs, ink, { w: 600 }); else { const L = X > W * 0.52, max = L ? X - 12 * dpr : W - X - w - 12 * dpr; if (max > 50 * dpr) txt(g, s, L ? X - 6 * dpr : X + w + 6 * dpr, Y + rh * 0.72, fs, "rgba(222,236,242,.95)", { w: 600, a: L ? "right" : "left", max }); } });
    g.restore(); const job = jobs.filter((q) => !q.t1).at(-1); peek = lerp(peek, job ? 1 : 0, 0.14); if (peek > 0.02) previews(g, W, H, top, dpr, peek, time, ws, job);
    if (top) { box(g, 0, 0, W, top, "#3a4854"); const d = new Date(), f = jobs[0], span = f ? Math.max(2000, (live ? now : Math.max(...jobs.map((p) => p.t1 || now))) - f.t0) : 60000, N = W > 300 * dpr ? 4 : 3; timeTrack(g, W * 0.13, 7 * dpr, W * 0.85, 14 * dpr, dpr, { u: live ? 0.995 : (time * 0.06) % 1, left: "H:0", right: `T:${jobs.length || S.length}`, over: (top + 6 * dpr) / (14 * dpr), ticks: Array.from({ length: N }, (_, i) => { const u = (i + 0.5) / N; return [u, hms(new Date(d - span * (1 - u)))]; }) }); txt(g, live ? "SÜRER" : "V1", 7 * dpr, 17 * dpr, 9 * dpr, LIGHT, { w: 600 }); }
  };
}

// ------------------------------------------------------------ KÜRE
const ORB_TR = { speaking: "KONUŞUYOR", listening: "DİNLİYOR", thinking: "DÜŞÜNÜYOR", acting: "UYGULUYOR", idle: "HAZIR", offline: "BAĞLANTI YOK", error: "HATA" };
/** Tarayıcı çark (film 1:34-1:44): gri mavi halka, koyu iç halka, parlak mavi göbek; tek parlak kol saniyeyi gösterir, ışınların ucunda gerçek değerler. */
export function wheelDraw(g, cx, cy, R, dpr, ws, a = 1) {
  if (a <= 0.01) return; const d = new Date(), T = ws.tele, L = ws.ltele, P = ws.procs.slice(-3).reverse(), rows = [...P.map((p) => [toolLabel(p.name), secs((p.t1 || performance.now()) - p.t0), !p.t1]), ["İŞLEMCİ", pct(T.cpu.at(-1) ?? L.fps)], ["BELLEK", pct(T.ram.at(-1) ?? L.mem)], ["YANIT", ws.link?.ms ? secs(ws.link.ms) : "—"], ["SAAT", hm(d)], ["ARAÇ", String(ws.procs.length)]].slice(0, 6);
  g.save(); g.globalAlpha *= a; arc(g, cx, cy, R * 0.81, 0, TAU, "rgba(52,80,108,.55)", R * 0.38); arc(g, cx, cy, R, 0, TAU, "rgba(120,156,180,.22)", dpr); dot(g, cx, cy, R * 0.62, "rgba(5,12,20,.94)"); arc(g, cx, cy, R * 0.62, 0, TAU, "rgba(96,136,120,.4)", dpr); arc(g, cx, cy, R * 0.62, 3.5, 5.1, "rgba(150,190,170,.5)", 1.4 * dpr);
  const q = g.createRadialGradient(cx - R * 0.05, cy - R * 0.05, 0, cx, cy, R * 0.34); q.addColorStop(0, "#4fa3cd"); q.addColorStop(0.55, "#2c7099"); q.addColorStop(1, "#1d4c6d"); g.fillStyle = q; g.beginPath(); g.arc(cx, cy, R * 0.33, 0, TAU); g.fill();
  const s = (d.getSeconds() + d.getMilliseconds() / 1000) / 60, fs = clamp(R * 0.085, 7 * dpr, 11 * dpr); [2.62, 2.98, 0.32, 1.42, 1.95, 5.9].slice(0, rows.length).forEach((A, i) => {
    const [k, v, on] = rows[i], cs = Math.cos(A), sn = Math.sin(A), r = R * [0.74, 0.72, 0.76, 0.86, 0.5, 0.82][i]; line(g, cx, cy, cx + cs * R * 0.6, cy + sn * R * 0.6, "rgba(150,196,220,.32)", dpr); const x = cx + cs * r, y = cy + sn * r, rt = cs > 0.12, md = Math.abs(cs) <= 0.3; line(g, cx + cs * R * 0.62, cy + sn * R * 0.62, x, y, "rgba(196,220,232,.5)", dpr); dot(g, x, y, (on ? 2.8 : 2) * dpr, on ? "#ffe08a" : "#f2f8fa");
    if (md) { txt(g, `${k} ${v}`, x, y + 11 * dpr, fs, "rgba(214,230,238,.92)", { a: "center", w: 600, max: R * 1.1 }); return; } line(g, x, y, x + (rt ? 1 : -1) * R * 0.32, y, "rgba(150,180,196,.4)", dpr); txt(g, k, x + (rt ? 5 : -5) * dpr, y - 3 * dpr, fs, "rgba(170,196,210,.95)", { a: rt ? "left" : "right", max: R * 0.62 }); txt(g, v, x + (rt ? 5 : -5) * dpr, y + fs, fs, "#f2f9fb", { a: rt ? "left" : "right", w: 600 });
  });
  const A = s * TAU - Math.PI / 2, hx = cx + Math.cos(A) * R * 0.94, hy = cy + Math.sin(A) * R * 0.94; line(g, cx, cy, hx, hy, "rgba(226,240,246,.95)", 2.2 * dpr); dot(g, cx, cy, 3.4 * dpr, "#c9f2fb"); dot(g, hx, hy, 2.6 * dpr, "#fff"); g.restore();
}
/**
 * KÜRE penceresi (film 1:09-1:44, sohbetin altı): başlıksız siyah kare, üstünde kalın beyaz çubuk. Konuşurken tüylü gökkuşağı küre (gerçek ses tayfı),
 * sözden sonra pürüzsüz hâli, iş sürerken tarayıcı çark. Ne zaman çıkacağına Workshop.orbTick karar verir (ws.orb: { view, born, quiet }).
 */
export function orbScene(c, ws) {
  const fit = canvasFitter(c, 1.5), ball = hairBall(2000); onPerf((l, p) => ball.build(3200 * p.particles)); let born = -1, form = 0, mix = 0, bar = 0, rise = 0;
  return (time, dt) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 40 || H < 40) return; const o = ws.orb || {}, view = o.view || "idle", wheel = view === "wheel" ? 1 : 0; if (o.born !== born) { born = o.born; form = bar = rise = 0; mix = wheel; }
    form = Math.min(1, form + dt * 0.95); bar = lerp(bar, 1, Math.min(1, dt * 4)); mix = lerp(mix, wheel, Math.min(1, dt * 4)); rise = Math.min(1, rise + dt * 2);
    const by = Math.round(H * 0.045), bh = Math.max(4 * dpr, H * 0.026), y0 = by + bh + 5 * dpr, spec = o.quiet ? null : ws.spectrum(64, time), st = ws.state; let lv = 0; if (spec) for (const v of spec) lv += v / spec.length;
    box(g, 0, y0, W, H - y0, grad(g, 0, y0, W, H, [0, "rgba(4,12,20,.97)"], [1, "rgba(3,8,14,.97)"])); if (mix > 0.01) { g.globalAlpha = mix; box(g, 0, y0, W, H - y0, grad(g, 0, y0, 0, H, [0, "#102c3e"], [0.8, "#0f2231"], [1, "#091520"])); g.globalAlpha = 1; }
    // üstteki kalın beyaz çubuk: küre varken sağda başlar, çarkta boydan boya
    const bx = lerp(W * 0.42, W * 0.02, mix), bw = (W * 0.98 - bx) * bar; box(g, bx, by, bw, bh, "#e2eef3"); box(g, 0, y0 - dpr, W, dpr, "rgba(150,186,204,.5)"); if (mix > 0.05) { g.globalAlpha = mix; line(g, W * 0.26, y0 + 9 * dpr, W * 0.7, y0 + 9 * dpr, "rgba(190,214,226,.6)", dpr); for (const u of [0.26, 0.3, 0.66, 0.7]) dot(g, W * u, y0 + 9 * dpr, 2 * dpr, "#eef6f9"); g.globalAlpha = 1; }
    const cx = W * 0.5, cy = y0 + (H - y0) * 0.5, R = Math.min(W, H - y0) * 0.375;
    if (mix < 0.99) { g.save(); g.globalAlpha = 1 - mix; ball.draw(g, cx, cy, R, dpr, time, dt, { mode: view === "wheel" ? "thinking" : view, level: o.quiet ? 0 : Math.max(lv * 2.2, synthLevel(st, time) * 0.7), spec, form }); g.restore(); }
    if (mix > 0.01) { wheelDraw(g, cx, cy - H * 0.02, R * 0.98, dpr, ws, mix); g.save(); g.globalAlpha = mix; const n = 34; for (let i = 0; i < n; i++) { const k = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; if (k > 0.3) box(g, W * (0.1 + (i / n) * 0.8), H * 0.94, (k > 0.75 ? 3 : 1.4) * dpr, H * 0.06, `rgba(120,164,190,${0.18 + k * 0.4})`); } g.restore(); }
    const fs = clamp(H / dpr * 0.032, 7.5, 11) * dpr; txt(g, ORB_TR[st] || "HAZIR", 7 * dpr, H - 7 * dpr, fs, "rgba(170,200,214,.8)", { w: 600 }); if (!o.quiet && lv > 0.004) txt(g, `SES %${Math.round(clamp(lv * 240, 0, 100))}`, W - 7 * dpr, H - 7 * dpr, fs, "rgba(170,200,214,.8)", { a: "right", w: 600 });
  };
}

// ------------------------------------------------------------ AKIŞ
const SEG = { you: "#e6eef0", cmd: "#aab9c0", ai: "#46c2bd", tool: "#3f9f7e", ok: "#3f9f7e", err: "#d8405c", llm: "#6f93ad", up: "#c9a24e", sys: "#33566c" };
/** Olay satırlarını isteklere böler: her "siz" satırı yeni bir sıra açar; uzun aradan sonra da yeni sıra başlar. Döner: [{ t, s: [[tür, boy, saat]…], text }] */
export function flowRows(lines, max = 12) {
  const R = []; for (const l of lines) { if (l[1] === "out") continue; const last = R.at(-1), t = l[3] || 0; if (!last || l[1] === "you" || t - last.t1 > 25000 || last.s.length > 13) { if (last?.s.every((q) => q[0] === "sys") && l[1] === "sys") { last.s = last.s.slice(-8); last.t1 = t; last.s.push([l[1], String(l[2]).length, l[0]]); continue; } R.push({ t, t1: t, s: [[l[1], String(l[2]).length, l[0]]], text: l[1] === "you" ? String(l[2]) : "" }); } else { last.t1 = t; last.s.push([l[1], String(l[2]).length, l[0]]); } }
  return R.slice(-max);
}
/**
 * AKIŞ (film 1:24, sol monitörün sağ üstündeki liste penceresi): üstte petrol bant ve oturumun renkli çubuğu (yeşil araç, kırmızı hata, turkuaz söz),
 * altında her istek iki ince çizgiyle: açık olan bütün istek, yeşil olan araçların kısmı. Solda son yanıtın dokusu ve metni, sağdaki mavi sütunda
 * gerçek sayılar. En yeni istek üsttedir.
 */
export function curveScene(c, ws) {
  const fit = canvasFitter(c, 1.5); let R = [], sig = "", grow = 1;
  return (time, dt = 0.05) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return; const top = clamp(H * 0.075, 10 * dpr, 28 * dpr), bh = clamp(H * 0.026, 4 * dpr, 9 * dpr), by = top + bh * 0.7, X1 = Math.round(W * 0.68), y0 = by + bh * 3.4, low = Math.round(H * (H > 230 * dpr ? 0.62 : 0.8)), rh = clamp((low - y0) / 5, 22 * dpr, 32 * dpr), n = Math.max(2, Math.floor((low - y0) / rh)), k = ws.lines.length + "|" + (ws.lines.at(-1)?.[0] || ""), fs = 9 * dpr;
    if (k !== sig) { sig = k; R = flowRows(ws.lines, n).reverse(); if (R.length < n) { const s = ws.lines.filter((l) => l[1] === "ok" || l[1] === "sys").slice(-(n - R.length)).reverse(); R.push(...s.map((l) => ({ t: l[3] || 0, text: String(l[2]).replace(/^\[ ?[A-ZÇĞİÖŞÜ]+ ?\] /u, ""), s: [["ok", String(l[2]).length, l[0]]] }))); } grow = 0; } grow = Math.min(1, grow + dt * 2.4); const cnt = (q) => ws.lines.reduce((a, l) => a + (q.includes(l[1]) ? 1 : 0), 0), N = { you: cnt(["you", "cmd"]), ai: cnt(["ai"]), tool: cnt(["tool"]), err: cnt(["err"]), sys: cnt(["sys", "ok", "llm", "up"]) };
    box(g, 0, 0, W, H, grad(g, 0, 0, W, H, [0, "#171013"], [0.4, "#0d1219"], [1, "#081320"])); box(g, 0, 0, W, top, grad(g, 0, 0, W, 0, [0, "#2b869e"], [0.6, "#3fa3ba"], [1, "#55b6c8"])); box(g, 0, top - dpr, W, 1.4 * dpr, "rgba(226,250,255,.7)");
    // mavi sütun: oturumun sayıları
    box(g, X1, top, W * 0.2, H - top, grad(g, 0, top, 0, H, [0, "rgba(62,150,186,.9)"], [0.22, "#1f5c96"], [0.78, "rgba(24,70,122,.85)"], [1, "rgba(14,40,72,.4)"])); box(g, X1, top, dpr, H - top, "rgba(160,220,242,.5)"); const C = [["SÖZ", N.you, "#eef9fd"], ["YANIT", N.ai, "#5ce0dc"], ["ARAÇ", N.tool, "#5ae09a"], ["HATA", N.err, N.err ? "#ff6f86" : "#9fc3d6"]], cn = clamp(Math.floor((H * 0.72) / (24 * dpr)), 0, 4), ch = (H * 0.72) / Math.max(1, cn);
    C.slice(0, cn).forEach(([a, v, col], i) => { const y = H * 0.24 + i * ch; txt(g, a, X1 + W * 0.02, y, fs * 0.86, "rgba(186,222,238,.95)", { w: 600 }); lit(g, col, 5 * dpr, () => txt(g, v, X1 + W * 0.02, y + ch * 0.4, clamp(ch * 0.42, 12 * dpr, 24 * dpr), col, { w: 300 })); box(g, X1 + W * 0.02, y + ch * 0.5, W * 0.15, dpr, "rgba(170,220,240,.35)"); });
    // sağ kenar: hata kutusu, saat ve dakikanın yeri
    box(g, W * 0.72, top * 1.1, W * 0.28, bh * 2.2, N.err ? "#7a2436" : "#3b1a24"); txt(g, N.err ? `${N.err} HATA` : "HATA YOK", W * 0.985, top * 1.1 + bh * 1.62, bh * 1.35, "#ffdce2", { a: "right", w: 600 }); const px = W * 0.945, d = new Date(), s = (d.getSeconds() + d.getMilliseconds() / 1000) / 60; box(g, px, H * 0.2, dpr, H * 0.66, "rgba(150,196,214,.4)"); lit(g, "rgba(150,224,250,.85)", 5 * dpr, () => box(g, px - 1.5 * dpr, H * 0.2 + H * 0.58 * s, 3.6 * dpr, H * 0.08, "#fbfeff")); txt(g, hms(d), W * 0.985, H - 8 * dpr, fs, LIGHT, { a: "right", w: 600 });
    // renkli çubuk: yeşil, kırmızı, turkuaz; ucunda beyaz nokta
    { const seg = [[N.tool + N.sys * 0.5, "#4fd38c"], [N.err, "#e8476a"], [N.you + N.ai, "#35c9c6"]].filter(([v]) => v > 0), sum = seg.reduce((a, [v]) => a + v, 0) || 1; let x = 0; for (const [v, col] of seg) { const w = (v / sum) * X1 * 0.97; box(g, x, by, w, bh, col); box(g, x, by, w, bh * 0.3, "rgba(255,255,255,.35)"); x += w; } lit(g, "rgba(200,245,255,.95)", 9 * dpr, () => dot(g, X1 * 0.97, by + bh / 2, bh * 1.15, "#fff")); }
    // istekler
    R.forEach((q, i) => {
      const y = y0 + i * rh, len = q.s.reduce((a, v) => a + 10 + Math.min(90, v[1]), 0), f = clamp(0.3 + len / 420, 0.3, 0.93), off = (((q.t / 1000) % 60) / 60) * (0.95 - f), x = X1 * (0.02 + off), w = X1 * f * (i ? 1 : 0.3 + 0.7 * grow), top1 = q.text || String(ws.lines.find((l) => l[3] === q.t)?.[2] || q.s[0][0]), tools = q.s.filter((v) => v[0] === "tool" || v[0] === "ok"), T = tools.reduce((a, v) => a + 10 + Math.min(90, v[1]), 0) / Math.max(1, len), bad = q.s.some((v) => v[0] === "err");
      txt(g, up(top1), X1 * 0.02, y + fs * 0.95, fs, i ? "rgba(206,226,234,.92)" : "#fff", { w: 600, max: X1 - 44 * dpr }); txt(g, q.s[0][2].slice(0, 5), X1 - 5 * dpr, y + fs * 0.95, fs * 0.9, "rgba(150,190,206,.95)", { a: "right" });
      const y1 = y + fs * 1.55; box(g, x, y1, w, 1.8 * dpr, "rgba(206,224,232,.8)"); let X = x; for (const [kind, l] of q.s) { const ww = ((10 + Math.min(90, l)) / len) * w; if (kind !== "sys") box(g, X, y1 - 0.6 * dpr, ww - 1.5 * dpr, 3 * dpr, SEG[kind] || SEG.sys); X += ww; } box(g, x + w * 0.08, y1 + 4.6 * dpr, w * (T > 0 ? 0.25 + 0.65 * T : 0.42), 2 * dpr, bad ? "#e8476a" : "#46c98a"); for (const u of [0, 1]) box(g, x + w * u - 1.6 * dpr, y1 - 1.2 * dpr, 3.6 * dpr, 4.2 * dpr, "#fff");
    });
    // altta son yanıt: açık karo (sözcüklerin boyu), metin, durum
    const last = ws.lines.filter((l) => l[1] === "ai").at(-1), say = String(last?.[2] || "Bir şey söyleyin; yanıtım burada durur."), wd = say.split(/\s+/), th = H - low - 14 * dpr, tw = clamp(W * 0.12, 24 * dpr, 52 * dpr), tx = X1 * 0.03; if (th > 34 * dpr) {
      lit(g, "rgba(190,240,255,.7)", 9 * dpr, () => box(g, tx, low + 4 * dpr, tw, th, grad(g, 0, low, 0, low + th, [0, "#fdffff"], [1, "#c9dfe6"]))); const m = Math.max(4, Math.floor(th / (5 * dpr))); for (let i = 0; i < m; i++) box(g, tx + 4 * dpr, low + 9 * dpr + i * ((th - 8 * dpr) / m), (tw - 8 * dpr) * clamp((wd[i % wd.length] || "").length / 10, 0.16, 1), 1.6 * dpr, i % 4 === 1 ? "#35b4c4" : "rgba(50,92,112,.6)");
      const X = tx + tw + 10 * dpr, w = X1 - X - 8 * dpr; txt(g, `SON YANIT ${last ? last[0].slice(0, 5) : ""}`, X, low + 13 * dpr, fs * 0.92, "#5ce0dc", { w: 700, max: w }); g.font = `500 ${Math.round(fs * 1.06)}px ${COND}`; let l = "", o = []; for (const q of wd) { if (g.measureText(l + " " + q).width > w && l) { o.push(l); l = q; } else l = l ? l + " " + q : q; } if (l) o.push(l); const mx = Math.max(1, Math.floor((th - 34 * dpr) / (fs * 1.4))); o.slice(0, mx).forEach((q, i) => txt(g, q + (i === mx - 1 && o.length > mx ? " …" : ""), X, low + 13 * dpr + (i + 1) * fs * 1.4, fs * 1.06, "rgba(226,240,246,.95)", { max: w }));
      const st = ORB_TR[ws.state] || "HAZIR", ph = 13 * dpr; g.font = `700 ${Math.round(fs)}px ${COND}`; const pw = g.measureText(st).width + 14 * dpr; box(g, X, low + 4 * dpr + th - ph, pw, ph, "#3bb5b8"); txt(g, st, X + 7 * dpr, low + 4 * dpr + th - ph * 0.27, fs, "#042329", { w: 700 }); box(g, X + pw + 6 * dpr, low + 4 * dpr + th - ph * 0.55, (w - pw - 6 * dpr) * (0.2 + 0.8 * s), 2 * dpr, "#46c98a");
    }
  };
}

// ------------------------------------------------------------ HÜCRELER
const shade = (hex, k) => { const n = parseInt(String(hex || "").replace("#", "").padEnd(6, "0").slice(0, 6), 16) || 0x2a7f8e, f = (v) => Math.round(clamp(v * k, 0, 255)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
/** HÜCRELER (film 1:40): petrol camda çentikli halkalar ve altıgenler. Her altıgen projenin bir parçasıdır, dolu olanlar kendi renginde; incelenen parça altın. */
export function cellScene(c, ws) {
  const fit = canvasFitter(c, 1.5);
  return (time) => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 60 || H < 60) return; const B = ws.bench, p = B?.prj, parts = B?.sc?.parts || [], n = Math.min(91, Math.max(parts.length, p?.code?.length || 0, 7)), y1 = H * 0.42, y2 = H * 0.66, hot = B?.hot;
    box(g, 0, 0, W, y1, grad(g, 0, 0, 0, y1, [0, "#2a7a9c"], [1, "#236a90"])); box(g, 0, y1, W, y2 - y1, grad(g, 0, 0, W, 0, [0, "#38b2bc"], [1, "#2f9fb4"])); box(g, 0, y2, W, H - y2, grad(g, 0, y2, 0, H, [0, "#33454f"], [1, "#1f2e38"]));
    const cx = W * 0.5, cy = H * 0.45, R = Math.min(W, H) * 0.52; for (const k of [0.62, 0.8, 1]) arc(g, cx, cy, R * k, 0, TAU, "rgba(190,226,234,.2)", dpr); g.strokeStyle = "rgba(200,232,238,.32)"; g.lineWidth = dpr; g.beginPath(); for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU + time * 0.03, l = i % 6 ? 0.03 : 0.07; g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.lineTo(cx + Math.cos(a) * R * (1 - l), cy + Math.sin(a) * R * (1 - l)); } g.stroke();
    // petek: ortadan dışa sarmal
    const ring = Math.ceil((Math.sqrt(12 * n - 3) - 3) / 6), r = Math.min(R * 0.86 / (ring * 1.55 + 1), 15 * dpr), cell = []; cell.push([0, 0]); for (let k = 1; k <= ring; k++) { let q = -k, s = k; for (const [dq, ds] of [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) for (let i = 0; i < k; i++) { cell.push([q, s]); q += dq; s += ds; } }
    const lit = Math.floor(time * 1.2) % Math.max(1, n); for (let i = 0; i < Math.min(n, cell.length); i++) {
      const [q, s] = cell[i], x = cx + r * 1.62 * (q + s / 2), y = cy + r * 1.4 * s, pt = parts[i], on = pt && hot && (hot.part != null ? pt.index === hot.part : hot.group != null && pt.group === hot.group), base = pt?.color || (pt?.lit ? "#e8c070" : ""), fill = on ? "#f2c98c" : base ? shade(base, 0.72 + 0.28 * Math.sin(time * 0.8 + i)) : i === lit ? "rgba(226,240,244,.5)" : ""; g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g[k ? "lineTo" : "moveTo"](x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86); } g.closePath(); if (fill) { g.globalAlpha = on ? 1 : 0.8; g.fillStyle = fill; g.fill(); g.globalAlpha = 1; } g.strokeStyle = on ? "#fff" : "rgba(196,230,236,.5)"; g.lineWidth = (on ? 1.6 : 0.9) * dpr; g.stroke();
    }
    const fs = clamp(W / dpr / 26, 8, 12) * dpr, S = p ? [["PROJE", up(p.name)], ["PARÇA", String(parts.length || p.code?.length || 0)], p.circuit ? ["BAĞLANTI", String(p.circuit.layout?.wires?.length || 0)] : ["KART", up(p.facts?.find(([k]) => /KART/i.test(k))?.[1] || "—")]] : [["PROJE", "—"]]; S.forEach(([k, v], i) => { txt(g, k + ":", W * 0.05, H * 0.5 + i * fs * 1.2, fs, "rgba(226,244,246,.95)", { w: 700 }); txt(g, v, W * 0.05 + fs * 4.6, H * 0.5 + i * fs * 1.2, fs, "#fff", { w: 600, max: W * 0.3 }); });
    if (parts.length && W > 150 * dpr) { const l = parts.filter((q) => q.name).slice(0, 5).map((q) => up(q.name)), hi = hot?.part != null ? parts.findIndex((q) => q.index === hot.part) + 1 : 1; popList(g, W * 0.64, y2 - 4 * dpr, W * 0.3, ["PARÇALAR", ...l], dpr, { rh: clamp((H - y2) / dpr / 7, 7.5, 12), sel: hi > 0 && hi <= l.length ? hi : -1 }); } eyeMark(g, W - 12 * dpr, 12 * dpr, 4.2 * dpr, dpr);
    txt(g, hms(new Date()), W * 0.05, H - 7 * dpr, fs * 0.85, "rgba(206,226,234,.85)");
  };
}

// ------------------------------------------------------------ GÜNÜN ZAMAN ÇİZGİSİ
/**
 * GÜNÜNÜZ (film: kömür gri blok): solda rozetler ve "Sıradaki", "Hava", "Kaldığınız yer" satırları, sağda günün zaman kutusu; oynatma çizgisi
 * şu an, turuncu işaretler kurulu hatırlatmalar. Veri: care.js (ws.day); bilinmeyen satır yazılmaz.
 */
export function dayStrip(c, ws, fallback) {
  const fit = canvasFitter(c, 1.5), other = fallback?.(c, ws); let hit = [];
  c.addEventListener("click", (e) => { const r = c.getBoundingClientRect(), k = c.width / Math.max(1, r.width), x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k; hit.find((q) => x >= q[0] && x < q[0] + q[2] && y >= q[1] && y < q[1] + q[3])?.[4](); });
  return (time) => {
    const { g, W, H, dpr } = fit(); if (W < H * 2.2 && other) { hit = []; return other(time); } g.clearRect(0, 0, W, H); if (W < 60 || H < 40) return; const D = ws.day?.() || {}, d = new Date(), now = d.getTime(), B = ws.bench, list = B?.list || [], left = (t) => { const m = Math.max(1, Math.round((t - now) / 60000)); return m < 60 ? `${m} dk` : m < 1440 ? `${Math.floor(m / 60)} sa ${m % 60 ? (m % 60) + " dk" : ""}`.trim() : `${Math.round(m / 1440)} gün`; };
    box(g, 0, 0, W, H, grad(g, 0, 0, W, 0, [0, "#36424c"], [1, "#4a5b67"])); hit = []; const bh = clamp(H * 0.42, 26 * dpr, 44 * dpr), bw = bh * 1.5, y0 = H * 0.09; badge(g, 12 * dpr, y0, bw, bh, dpr, `PRJ.${two(list.length)}`); badge(g, 12 * dpr + bw + 16 * dpr, y0, bw, bh, dpr, `HTR/${D.items?.length ?? (D.next ? 1 : 0)}`); hit.push([12 * dpr, y0, bw, bh, () => ws.show?.("galeri", true)], [28 * dpr + bw, y0, bw, bh, () => ws.onCommand?.("Hatırlatmalarımı göster")]);
    const fs = clamp(H / dpr / 11.5, 10, 13.5) * dpr, mid = 12 * dpr + bw * 2 + 16 * dpr + W * 0.115, wl = W * 0.5 - mid, wx = D.weather, n = D.next, row = (k, v, y, o = {}) => { txt(g, k + ":", mid - 3 * dpr, y, fs, "rgba(226,234,238,.95)", { w: 600, a: "right" }); if (o.box) { box(g, mid + 2 * dpr, y - fs * 1.02, wl, fs * 1.42, "rgba(1,3,6,.96)"); txt(g, "▾", mid + wl - 5 * dpr, y, fs * 0.8, SOFT, { a: "right" }); } txt(g, v, mid + (o.box ? 7 : 3) * dpr, y, fs, "#fff", { w: 600, max: wl - (o.box ? 20 : 4) * dpr }); };
    row("Saat", `${hm(d)} · ${d.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" })}`, H * 0.2); if (wx) row("Hava", `${wx.place ? wx.place + " · " : ""}${wx.temp}°${wx.desc ? " · " + wx.desc : ""}`, H * 0.41); else row("Beyin", ws.link?.brain || "—", H * 0.41);
    const wk = D.project || (D.last ? { name: D.last } : null); { const y = H * 0.84, k = "Kaldığınız yer:"; txt(g, k, 12 * dpr, y, fs, "rgba(226,234,238,.95)", { w: 600 }); g.font = `600 ${Math.round(fs)}px ${COND}`; const x = 12 * dpr + g.measureText(k).width + 7 * dpr, w = W * 0.5 - x; box(g, x, y - fs * 1.04, w, fs * 1.44, "rgba(1,3,6,.96)"); txt(g, wk ? wk.name + (wk.steps ? ` · ${wk.step}/${wk.steps}` : "") : B?.prj && !B.prj.sample ? B.prj.name : "Yok", x + 6 * dpr, y, fs, "#fff", { w: 600, max: w - 22 * dpr }); txt(g, "▾", x + w - 5 * dpr, y, fs * 0.85, SOFT, { a: "right" }); if (wk) hit.push([x, y - fs * 1.04, w, fs * 1.44, () => (B?.cmd ? B.cmd("open", wk.name) : 0)]); }
    // günün zaman kutusu: üç saatlik çentikler, hatırlatmalar turuncu
    const u = (t) => { const q = new Date(t); return q.toDateString() === d.toDateString() ? (q.getHours() * 60 + q.getMinutes()) / 1440 : null; }, marks = (D.items || (n ? [n] : [])).map((q) => [u(q.at), q]).filter(([t]) => t != null).slice(0, 6), x = W * 0.55, w = W * 0.435, y = H * 0.14, h = clamp(H * 0.2, 15 * dpr, 24 * dpr); txt(g, "V1", x - 20 * dpr, y + h * 0.7, fs * 0.8, SOFT, { w: 600 });
    timeTrack(g, x, y, w, h, dpr, { u: (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440, left: "H:0", right: "T:24", over: (H * 0.74) / h, size: clamp(fs / dpr * 0.72, 8, 9.5), ticks: [6, 9, 12, 15, 18, 21].map((t) => [t / 24, `${two(t)}:00`]), marks: marks.map(([t]) => [t, "rgba(240,170,84,.95)"]) });
    const ny = H * 0.76; if (n) { txt(g, `${hm(new Date(n.at))}  ${n.text}`, x, ny, fs * 1.18, "#ffd9a0", { w: 600, max: w * 0.74 }); txt(g, left(n.at) + " kaldı", x + w, ny, fs, SOFT, { a: "right", w: 600 }); } else { txt(g, "Kurulu hatırlatma yok", x, ny, fs * 1.05, SOFT, { w: 600, max: w * 0.7 }); txt(g, `gün %${Math.round(((d.getHours() * 60 + d.getMinutes()) / 1440) * 100)}`, x + w, ny, fs, SOFT, { a: "right", w: 600 }); }
  };
}

// ------------------------------------------------------------ ARKADAKİ PENCERE AĞI
/** Ana düzende pencerelerin arasından görünen ağ (film 1:16, sol monitör): küçük pencereler, fişler ve sarkan beyaz kablolar. spots: [x, y, w] (0-1), hub: [x, y]. */
export function backNet(g, W, H, dpr, ws, time, { spots, hub, fan }) {
  const L = ws.link || {}, act = ws.procs.filter((p) => !p.t1).at(-1), last = act || ws.procs.at(-1), S = { listening: "DİNLİYOR", thinking: "DÜŞÜNÜYOR", speaking: "KONUŞUYOR", acting: "UYGULUYOR", offline: "KOPUK" }[ws.state] || "HAZIR", cards = [["SES", S], ["BEYİN", up(L.brain || "—")], [up(L.where || "CİHAZ"), up(L.host || location.host || "yerel")], ["ARAÇ", last ? toolLabel(last.name) : "BEKLİYOR"], ["PROJE", up(ws.bench?.prj?.name || "—")], ["AĞ", navigator.onLine === false ? "ÇEVRİMDIŞI" : up(navigator.connection?.effectiveType || "ÇEVRİMİÇİ")]];
  const hx = hub[0] * W, hy = hub[1] * H, ends = spots.map(([x, y, w], i) => {
    const X = x * W, Y = y * H, ww = w * W, hh = ww * 0.92, [k, v] = cards[i % cards.length], on = (i === 0 && ws.state !== "idle") || (i === 3 && !!act), hd = clamp(hh * 0.13, 9 * dpr, 14 * dpr); box(g, X - 2 * dpr, Y - 2 * dpr, ww + 4 * dpr, hh + 4 * dpr, "rgba(1,4,8,.92)"); box(g, X, Y, ww, hd, grad(g, 0, Y, 0, Y + hd, [0, "#1b2a38"], [1, "#0c1620"])); txt(g, k, X + 4 * dpr, Y + hd * 0.76, hd * 0.72, LIGHT, { w: 600, max: ww * 0.7 }); for (let q = 0; q < 3; q++) box(g, X + ww - (6 + q * 5) * dpr, Y + hd * 0.4, 3 * dpr, 2 * dpr, "rgba(150,180,196,.6)");
    const by = Y + hd + 2 * dpr, bh = hh * 0.55; box(g, X + 2 * dpr, by, ww - 4 * dpr, bh, grad(g, X, by, X + ww * 0.4, by + bh, [0, on ? "#5cc0e6" : "#4796c4"], [1, on ? "#3990bc" : "#27669a"])); box(g, X + ww * 0.74, by + bh * 0.05, ww * 0.2, bh * 0.34, "rgba(160,236,250,.8)"); arc(g, X + ww / 2, by + bh * 0.42, ww * 0.055, 0, TAU, on ? "#e8ff8a" : "rgba(226,240,246,.9)", 1.6 * dpr); txt(g, v, X + ww / 2, by + bh * 0.84, clamp(ww / 13, 7 * dpr, 10.5 * dpr), "#f0f8fb", { a: "center", w: 600, max: ww - 8 * dpr });
    box(g, X + 2 * dpr, by + bh, ww - 4 * dpr, hh - hd - bh - 4 * dpr, "rgba(2,7,12,.96)"); const fy = Y + hh + 5 * dpr; box(g, X + ww * 0.06, fy, ww * 0.88, 3 * dpr, "rgba(54,78,96,.9)"); lit(g, "rgba(150,224,250,.8)", 5 * dpr, () => box(g, X + ww * 0.06, fy, ww * 0.88 * (on ? 0.35 + 0.3 * Math.sin(time * 3) : 0.62), 3.4 * dpr, "#fbfeff")); dot(g, X + ww / 2, fy + 9 * dpr, 2 * dpr, "#e6eff3"); return [...plug(g, X + ww / 2, fy + 14 * dpr, clamp(ww * 0.15, 8 * dpr, 15 * dpr), dpr, on ? 1 : 0.75), on];
  });
  const cab = (x0, y0, x1, y1, a, sag, dash, u) => { const lo = Math.max(y0, y1) + sag * dpr; g.strokeStyle = `rgba(190,232,246,${Math.min(1, a * 1.3)})`; g.lineWidth = 1.9 * dpr; if (dash) g.setLineDash([1.6 * dpr, 2.6 * dpr]); g.beginPath(); g.moveTo(x0, y0); g.bezierCurveTo(x0, lo, x1, lo, x1, y1); g.stroke(); g.setLineDash([]); const t = (time * 0.3 + u) % 1, v = 1 - t; dot(g, v * v * v * x0 + 3 * v * v * t * x0 + 3 * v * t * t * x1 + t * t * t * x1, v * v * v * y0 + 3 * v * v * t * lo + 3 * v * t * t * lo + t * t * t * y1, 2 * dpr, "#fff"); };
  ends.forEach(([x, y, on], i) => { cab(x, y, hx + (i - ends.length / 2) * 7 * dpr, hy, on ? 0.95 : 0.62, 40 + i * 14, false, i * 0.23); cab(x + 3 * dpr, y, hx + (i - ends.length / 2) * 9 * dpr - 6 * dpr, hy, 0.42, 68 + i * 18, false, i * 0.37 + 0.4); cab(x - 3 * dpr, y, hx + (i - ends.length / 2) * 5 * dpr + 8 * dpr, hy, 0.3, 94 + i * 15, false, i * 0.19 + 0.7); if (i % 2) cab(x, y, hx + (i - ends.length / 2) * 7 * dpr + 5 * dpr, hy, 0.4, 56 + i * 12, true, i * 0.31); });
  // toplayıcı: kapsül; istenirse yelpaze kablolar
  const pw = clamp(W * 0.035, 34 * dpr, 60 * dpr), ph = 9 * dpr; g.fillStyle = grad(g, 0, hy, 0, hy + ph, [0, "#c9d6dc"], [0.5, "#46545e"], [1, "#101a22"]); g.beginPath(); g.roundRect(hx - pw / 2, hy, pw, ph, ph / 2); g.fill(); g.strokeStyle = "rgba(226,238,243,.8)"; g.lineWidth = dpr; g.stroke();
  for (const [x, y, z] of fan || []) cab(hx, hy + ph, x * W, y * H, 0.55, z, z % 2 === 1, z * 0.013);
}
/** BAĞLANTI penceresi: ana düzende arkadaki kablolu pencere ağı (backNet), kendi sahnesinde büyük ağ (hero: os-stage.js linkNet). */
export function netScene(c, ws, hero, spots) {
  const big = hero(c, ws), fit = canvasFitter(c, 1.5);
  return (time, dt) => {
    const w = ws.wins.get("net"), S = spots(); if (!S || w?.scn?.hero || w?.max) return big(time, dt); const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W > 200 && H > 200) backNet(g, W, H, dpr, ws, time, S);
  };
}

// ------------------------------------------------------------ SOHBETİN ZAMAN EKSENİ
/** Dikte penceresinin altındaki zaman ekseni (film 1:28, sağ üst): son dakikalardaki mesajlar yerlerinde durur; beyaz siz, turkuaz Jarvis. */
export function chatAxis(c, ws) {
  const fit = canvasFitter(c, 1.5);
  return () => {
    const { g, W, H, dpr } = fit(); g.clearRect(0, 0, W, H); if (W < 80 || H < 12 * dpr) return; const now = Date.now(), L = ws.lines.filter((l) => l[1] === "you" || l[1] === "ai"), first = L.length ? now - (L[0][3] || now) : 0, span = first > 1500000 ? 3600000 : first > 480000 ? 1800000 : 600000, x0 = 2 * dpr, w = W - 4 * dpr, h = Math.min(13 * dpr, H * 0.5), sp = ws.specOut, lv = sp ? sp.reduce((a, v) => a + v, 0) / sp.length : 0;
    box(g, x0, 1 * dpr, w, h, "rgba(2,16,26,.55)"); frame(g, x0, 1 * dpr, w, h, "rgba(170,206,220,.4)", dpr); const at = (t) => x0 + w * clamp(1 - (now - t) / span, 0, 1) * 0.975;
    for (let i = 0; i < L.length; i++) { const t = L[i][3] || 0; if (now - t > span) continue; const a = at(t), b = at(L[i + 1]?.[3] || Math.min(now, t + String(L[i][2]).length * 60)), you = L[i][1] === "you"; box(g, a, 3 * dpr, Math.max(2 * dpr, Math.min(b - a - dpr, w * 0.3)), h - 4 * dpr, you ? "rgba(236,244,247,.92)" : "rgba(82,182,200,.85)"); }
    const X = x0 + w * 0.975; box(g, X - 1.2 * dpr, 0, 2.4 * dpr, h + 5 * dpr, "#fff"); if (lv > 0.01) box(g, x0, h + 2 * dpr, w * clamp(lv * 2.6, 0, 1), 1.6 * dpr, "rgba(214,238,246,.9)");
    if (H > 22 * dpr) for (let i = 0; i <= 4; i++) { const u = i / 4, t = new Date(now - span * (1 - u)); txt(g, hms(t), x0 + w * u * 0.975, H - 2 * dpr, 7.5 * dpr, "rgba(190,220,232,.85)", { a: i === 0 ? "left" : i === 4 ? "right" : "center" }); }
  };
}
