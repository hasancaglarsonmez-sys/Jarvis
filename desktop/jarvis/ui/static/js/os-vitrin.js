// Jarvis OS proje pencereleri (film 1:36-1:50): siyah çerçevenin içinde petrol mavisi zemin, camgöbeği çizgi model, parça parça altına dönen
// paneller, önde altın bir parça, siyah bilgi blokları, beyaz izleme noktaları. Hepsi ekrandaki projenin kendi parçalarından çizilir; yazan her
// değer gerçektir. İlk argüman b: Bench (os-bench.js). Zırh ya da film nesnesi yoktur, yalnız kullanıcının projeleri görünür.

import { fitCam, projector, rects, cover, subScene } from "./os-render.js";
import { PAINTS, mixCoat } from "./os-paint.js";
import { TAU, COND, INK, clamp, lerp, cutTo, eyeMark } from "./os-draw.js";

const up = (s) => String(s ?? "").toLocaleUpperCase("tr"), ease = (t) => t * t * (3 - 2 * t);
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const paintOf = (id) => PAINTS.find((p) => p.id === id), GOLDS = ["altin", "altin", "bakir", "altin", "beyaz", "altin", "bronz"];
const say = (g, s, x, y, px, color, { w = 600, a = "left", max = 0 } = {}) => { g.font = `${w} ${Math.round(px)}px ${COND}`; g.fillStyle = color; g.textAlign = a; g.fillText(max ? cutTo(g, String(s), max) : String(s), x, y); g.textAlign = "left"; };

/**
 * Zemin: petrol mavisi alan, modelin arkasında soluk büyük daireler, altta daha açık bant. blocks: siyah bilgi blokları [x, y, w, h] (oran);
 * band: [üst, alt] camgöbeği şerit · dark: bundan aşağısı kömür rengi.
 */
export function petrol(g, W, H, dpr, { cx = 0.62, cy = 0.44, r = 0.5, low = 0.76, blocks = [], band = null, dark = 1, night = 0 } = {}) {
  let q = g.createLinearGradient(0, 0, W * 0.2, H); for (const [k, c] of night ? [[0, "#04090f"], [0.6, "#07111b"], [1, "#0a1826"]] : [[0, "#12506c"], [0.42, "#1e7192"], [1, "#2a8db0"]]) q.addColorStop(k, c); g.fillStyle = q; g.fillRect(0, 0, W, H);
  const X = W * cx, Y = H * cy, R = Math.max(W, H) * r; g.lineWidth = dpr;
  for (const [k, a] of [[0.4, 0.2], [0.44, 0.1], [0.62, 0.16], [0.82, 0.12], [1, 0.1]]) { g.strokeStyle = `rgba(134,214,226,${a * (night ? 0.7 : 1)})`; g.beginPath(); g.arc(X, Y, R * k, 0, TAU); g.stroke(); }
  if (low < 1) { q = g.createLinearGradient(0, H * low, W, H); q.addColorStop(0, "#2a80a8"); q.addColorStop(1, "#1d5d8c"); g.fillStyle = q; g.fillRect(0, H * low, W, H * (1 - low)); g.fillStyle = "rgba(158,224,236,.34)"; g.fillRect(0, H * low, W, dpr); }
  if (band) { q = g.createLinearGradient(0, 0, W, 0); q.addColorStop(0, "#36b0bb"); q.addColorStop(1, "#2b93a8"); g.fillStyle = q; g.fillRect(0, H * band[0], W, H * (band[1] - band[0])); g.fillStyle = "rgba(190,244,244,.35)"; g.fillRect(0, H * band[0], W, dpr); }
  if (dark < 1) { g.fillStyle = "#1a2026"; g.fillRect(0, H * dark, W, H * (1 - dark)); }
  for (const [x, y, w, h] of blocks) { g.fillStyle = "#04070b"; g.fillRect(Math.round(W * x), Math.round(H * y), Math.round(W * w), Math.round(H * h)); g.fillStyle = "rgba(150,196,212,.16)"; g.fillRect(Math.round(W * (x + w)), Math.round(H * y), dpr, Math.round(H * h)); }
}
/** Açık gri küçük kart: ortasında camgöbeği çizgi (filmdeki malzeme etiketi). fill: 0-1, çizginin yeri. */
export function tile(g, x, y, w, h, dpr, k = 0.5) {
  const q = g.createLinearGradient(x, y, x + w, y + h); q.addColorStop(0, "#e9eef0"); q.addColorStop(1, "#a9b4ba"); g.fillStyle = q; g.fillRect(x, y, w, h); g.fillStyle = "rgba(60,84,96,.35)"; for (let i = 1; i < 6; i++) g.fillRect(x + w * 0.14, y + (h * i) / 6.4, w * (0.3 + ((i * 37) % 40) / 100), Math.max(1, dpr * 0.8));
  g.fillStyle = "#35c4bd"; g.fillRect(x, y + h * clamp(k, 0.06, 0.94), w, Math.max(2 * dpr, h * 0.05));
}
/** Uzun koyu çubuk (pencerenin sağ altı): içindeki açık kısım gerçek bir oran. */
const bar = (g, W, H, dpr, f, x = 0.5) => { const y = H - 9 * dpr, w = W * (0.985 - x); g.fillStyle = "#050d16"; g.fillRect(W * x, y, w, 5 * dpr); g.fillStyle = "rgba(150,206,220,.55)"; g.fillRect(W * x, y + 2 * dpr, w * clamp(f, 0, 1), dpr); };

/**
 * Altına dönen parçalar: büyükten küçüğe sırayla yanar, hepsi yanınca bir süre kalır, sonra baştan. Işıklı parçalar, kart ve en büyük gövde camgöbeği kalır.
 * all: hepsi birden (küçük resimler). → mixCoat sonucu ya da null
 */
export function golds(b, all = false) {
  const sc = b.sc; if (!sc || sc.flat) return null; const many = sc.groups.length > 1;
  if (b.gKey !== b.key) {
    const vol = (q) => (q.size ? q.size[0] * q.size[1] * q.size[2] * Math.max(1, q.count || 1) : 0), box = (q) => [0, 1, 2].reduce((a, i) => a * Math.max(0.01, q.max[i] - q.min[i]), 1); b.gKey = b.key; b.gCoat = new Map();
    b.gList = many ? sc.groups.filter((q) => !q.board).sort((x, y) => box(y) - box(x)).slice(0, 7).map((q) => ({ group: q.group })) : sc.parts.filter((q) => !q.lit).sort((x, y) => vol(y) - vol(x)).slice(sc.parts.length > 3 ? 1 : 0, 8).map((q) => ({ part: q.index }));
  }
  const L = b.gList, n = L.length; if (!n) return null; const k = all || still() ? n : Math.min(n, 1 + (Math.floor(b.time / 2.8) % (n + 5)));
  if (!b.gCoat.has(k)) { let c = null; for (let i = 0; i < k; i++) c = mixCoat(sc.parts, c, { colors: [paintOf(GOLDS[i % GOLDS.length])] }, L[i]); b.gCoat.set(k, c); } return b.gCoat.get(k);
}
/** O an incelenen parçanın sırası (söylenen ya da vurgulanan parça öncelikli). */
export function focusIx(b, L, every = 7) { const h = b.hot, i = h ? L.findIndex((q) => (h.part != null ? q.hot.part === h.part : q.hot.group === h.group)) : -1; return i >= 0 ? i : L.length ? Math.floor(b.time / every) % L.length : -1; }
/** Tek parçanın sahnesi ve kamerası (proje değişene kadar saklanır). */
function solo(b, only, W, H, box, dir, tag) {
  const k = `solo|${b.key}|${JSON.stringify(only)}|${W}x${H}|${tag}`; if (b.solos?.key !== b.key) b.solos = { key: b.key, m: new Map() }; let q = b.solos.m.get(k);
  if (!q) { const s = subScene(b.sc, only); q = s && { s, cam: { ...dir, t: s.center(0), ...fitCam(s, { ...dir, t: s.center(0) }, W, H, box, 0, [dir.yaw - 0.35, dir.yaw, dir.yaw + 0.35]) } }; if (b.solos.m.size > 60) b.solos.m.clear(); b.solos.m.set(k, q); } return q;
}
/** Tek parça gerçek malzemeyle: only için altın kaplama. */
const coatOf = (b, only, id = "altin") => { const k = `${JSON.stringify(only)}|${id}`; if (b.coats?.key !== b.key) b.coats = { key: b.key, m: new Map() }; if (!b.coats.m.has(k)) b.coats.m.set(k, mixCoat(b.sc.parts, null, { colors: [paintOf(id)] }, only)); return b.coats.m.get(k); };

/** PROJE'nin zemini (film 1:24-1:28): üstü siyah, altta ufuk çizgisinden başlayan parlak mavi; solda ve sağda soluk koyu bloklar, uzakta ince ağ. */
function gece(g, W, H, dpr, hz = 0.63) {
  let q = g.createLinearGradient(0, 0, 0, H * hz); q.addColorStop(0, "#04101c"); q.addColorStop(0.3, "#020711"); q.addColorStop(1, "#030a14"); g.fillStyle = q; g.fillRect(0, 0, W, H * hz); q = g.createLinearGradient(0, H * hz, W * 0.3, H); q.addColorStop(0, "#1a5b84"); q.addColorStop(0.45, "#23719b"); q.addColorStop(1, "#2f8db4"); g.fillStyle = q; g.fillRect(0, H * hz, W, H * (1 - hz));
  g.fillStyle = "rgba(20,60,94,.55)"; g.fillRect(W * 0.76, H * 0.1, W * 0.14, H * 0.3); g.fillStyle = "rgba(16,48,78,.5)"; g.fillRect(0, H * 0.3, W * 0.1, H * 0.33); g.fillStyle = "rgba(6,24,42,.55)"; g.fillRect(W * 0.38, H * hz, W * 0.05, H * (1 - hz)); g.fillStyle = "rgba(210,242,252,.75)"; g.fillRect(0, H * hz, W, dpr); g.fillStyle = "rgba(180,226,242,.4)"; g.fillRect(0, H * (hz + 0.2), W * 0.6, dpr);
  g.strokeStyle = "rgba(96,160,196,.07)"; g.lineWidth = 1; g.beginPath(); for (let x = 0.5; x < W; x += 12 * dpr) { g.moveTo(x, 0); g.lineTo(x, H); } for (let y = 0.5; y < H; y += 12 * dpr) { g.moveTo(0, y); g.lineTo(W, y); } g.stroke();
}
/**
 * PROJE penceresi (film 1:24-1:28): ekrandaki projenin dağılmış parçaları çerçeveden taşacak kadar yakından; siyah yüzeylerde ışıklı petek, kapak ve ağ
 * desenleri, aralarında beyaz montaj çizgileri (parçanın yerinden çıktığı yere). Kurulma, patlatma, render, boyama ve ateşlemede kamera geri çekilir,
 * proje bütünüyle görünür; söylenen parçanın adı yanında yazar.
 */
export function vitrine(b, g, W, H, dpr) {
  g.clearRect(0, 0, W, H); const p = b.prj; if (!p || W < 60 || H < 60) return; const v = b.v, T = b.time, small = H < 300 * dpr || W < 330 * dpr, sc = b.sc, dt = clamp(T - (b.vT ?? T), 0, 0.1); b.vT = T;
  if (!sc) { gece(g, W, H, dpr); b.files(g, W * 0.06, 12 * dpr, W * 0.88, H * 0.86, dpr, W, H); return; } if (b.fx && T > b.fx.t0 + b.fx.total) b.fx = null; const fx = b.fx, skin = b.skin(T);
  // yakın: hiçbir komut sürmüyorken; komut gelince kamera yumuşakça geri çekilir (fk: 0 bütün, 1 yakın)
  const calm = !fx && v.real < 0.02 && v.ex < 0.02 && v.build >= 1 && !skin && !b.user.focus, tgt = calm ? 1 : 0; b.fk = b.fk === undefined || still() ? tgt : lerp(b.fk, tgt, Math.min(1, dt * 1.7)); const fk = b.fk < 0.004 ? 0 : b.fk > 0.996 ? 1 : ease(b.fk), hz = lerp(0.77, 0.63, fk); gece(g, W, H, dpr, hz);
  const L = sc.flat ? [] : b.closeList(), fi = focusIx(b, L), q = L[fi], flat = sc.size[1] / Math.max(sc.size[0], sc.size[2], 1), many = sc.groups.length > 1, ex = lerp(ease(clamp(v.ex, 0, 1)), (many ? 0.7 : 0.85) + 0.12 * Math.sin(T * 0.19), fk); b.tilt = lerp(flat < 0.55 ? 0.62 : 0.32, flat < 0.55 ? 0.5 : 0.24, fk);
  const mix = (a, c) => a.map((n, i) => lerp(n, c[i], fk)), cam = (b.camera = b.cam(W, H, mix([W * 0.1, H * 0.05, W * 0.8, H * 0.84], [W * -0.36, H * -0.42, W * 1.72, H * 1.8]), ex)); if (fx && !still()) { const k = fx.kick(T); cam.oy += k * 7 * dpr; cam.ox += k * 3 * dpr * Math.sin(T * 53); } cam.near = Math.max(1, cam.dist * 0.08);
  const Rr = v.real > 0 ? [0, 0, W * ease(v.real), H] : null, clip = v.build >= 1 && fk < 0.5 ? cover(rects(sc, cam, W, H, ex), W, H, 10 * dpr) : [0, 0, W, H], tags = b.tagList(), pr = projector(cam, W, H), at = (t, k = ex) => pr(t.p.map((c, i) => c + t.exp[i] * k)), h = b.hot;
  // montaj çizgileri: parça yerinden bu yönde çıktı
  const lines = (from, to, a) => { if (ex < 0.04) return; g.strokeStyle = `rgba(226,240,247,${a})`; g.lineWidth = Math.max(1, dpr); g.beginPath(); for (const t of tags.slice(from, to)) { if (Math.hypot(...t.exp) < 1) continue; const [x0, y0] = at(t, ex * -0.5), [x1, y1] = at(t, ex * 2.1); g.moveTo(x0, y0); g.lineTo(x1, y1); } g.stroke(); }; lines(0, 5, 0.34);
  b.paint(g, W, H, cam, { ink: fk > 0.35 ? "film" : "teal", ex, build: v.build, wire: v.wire, time: T, hot: h, px: 1.25 * dpr, dpr, mode: "line", clean: true, fill: 0.985, clip, real: Rr, paint: skin, glow: 0.3 });
  if (Rr && v.real < 1) { g.fillStyle = "rgba(236,246,249,.85)"; g.fillRect(Rr[2], 0, 1.4 * dpr, H); say(g, `RENDER %${Math.round(v.real * 100)}`, Rr[2] + (v.real > 0.7 ? -6 : 6) * dpr, H - 16 * dpr, 11 * dpr, "#eef6f8", { a: v.real > 0.7 ? "right" : "left" }); } if (b.pins?.size) b.livewires(g, W, H, dpr, cam, ex);
  if (fx) { g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); fx.draw(g, cam, W, H, dpr, T); g.restore(); b.hits.set(g.canvas, []); return; } lines(5, 9, 0.6);
  // izleme noktaları: parçaların gerçek yerinde
  if (v.build > 0.6) for (const t of tags.slice(0, 22)) { const [x, y] = at(t); if (x < 0 || x > W || y < 0 || y > H * 0.96) continue; g.fillStyle = "rgba(3,12,18,.7)"; g.beginPath(); g.arc(x, y, 3.6 * dpr, 0, TAU); g.fill(); g.fillStyle = "#f8fdff"; g.beginPath(); g.arc(x, y, 2.2 * dpr, 0, TAU); g.fill(); }
  // sol üstte küçük değerler (projenin kendisi ve incelenen parça), sağda çizelge kutusu, altta bölmeli siyah çubuk
  const [A, B] = b.facts2(), rows = [...A, ...B].filter(Boolean).slice(0, 3), f = clamp(W / dpr / 80, 6, 8.6) * dpr; rows.concat(q ? q.rows.slice(0, 2) : []).forEach(([a, c], i) => { const y = 9 * dpr + (i + 1) * f * 1.25; say(g, up(a), 9 * dpr + f * 5, y, f, "rgba(214,232,240,.78)", { a: "right", max: f * 5 }); say(g, up(c), 9 * dpr + f * 5.6, y, f, "rgba(240,249,252,.92)", { max: W * 0.16 }); g.fillStyle = "rgba(230,244,250,.7)"; g.fillRect(9 * dpr + f * 5.6 + W * 0.165, y - f * 0.36, W * (0.01 + ((i * 37) % 30) / 900), dpr); });
  if (!small || W > 300 * dpr) { const x = W * 0.83, y = H * 0.115, w = W * 0.17, bh = 15 * dpr; g.fillStyle = "rgba(150,190,210,.16)"; g.fillRect(x, y, w, bh); g.strokeStyle = "rgba(190,216,230,.45)"; g.lineWidth = 1; g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(bh)); say(g, `P:${Math.max(0, fi) + 1}`, x + 5 * dpr, y + 11 * dpr, 9 * dpr, "rgba(226,240,247,.85)"); const px = x + w * (((T % 7) / 7) * 0.72 + 0.22); g.fillStyle = "rgba(232,244,250,.85)"; g.fillRect(px, y - 2 * dpr, 1.4 * dpr, H * 0.32); say(g, `${b.i + 1}/${b.list.length || 1}`, x + w * 0.1, H * 0.52, 9 * dpr, "rgba(214,232,240,.7)"); }
  { const n = 6, x = W * 0.51, w = W * 0.47, y = H * 0.945, bh = Math.max(5 * dpr, H * 0.026); g.fillStyle = "#03080f"; g.fillRect(x, y, w, bh); g.fillStyle = "rgba(120,190,216,.55)"; g.fillRect(x, y, (w * Math.max(1, Math.round(b.share() * n))) / n, bh); g.fillStyle = "rgba(4,20,32,.9)"; for (let i = 1; i < n; i++) g.fillRect(x + (w * i) / n, y, Math.max(1, dpr), bh); }
  const cur = h ? tags.find((t) => (h.part != null ? h.part === t.hot.part : h.group === t.hot.group)) : null;
  if (cur && v.build >= 1) {
    const [x, y] = at(cur), fs = clamp(W / dpr / 34, 12, 17) * dpr, tx = clamp(x + 26 * dpr, 8 * dpr, W * 0.7), ty = clamp(y - 30 * dpr, 34 * dpr, H * 0.86); g.strokeStyle = "rgba(255,226,160,.95)"; g.lineWidth = 1.2 * dpr; g.beginPath(); g.moveTo(x, y); g.lineTo(tx - 6 * dpr, ty - fs * 0.35); g.stroke(); g.fillStyle = "#ffe0a0"; g.beginPath(); g.arc(x, y, 4 * dpr, 0, TAU); g.fill();
    g.font = `700 ${Math.round(fs)}px ${COND}`; const n = cutTo(g, up(cur.name), W - tx - 12 * dpr), w = g.measureText(n).width; g.fillStyle = "rgba(4,8,12,.92)"; g.fillRect(tx - 6 * dpr, ty - fs * 1.05, w + 12 * dpr, fs * 1.4); g.fillStyle = "#ffeec4"; g.fillText(n, tx, ty);
  }
  eyeMark(g, W - 19 * dpr, 19 * dpr, clamp(W * 0.0125, 6 * dpr, 11 * dpr), dpr * 1.6);
  b.hits.set(g.canvas, [{ x: 0, y: 0, w: W, h: H, act: (mx, my) => { let c = null, m = 34 * dpr; for (const t of tags) { const [x, y] = at(t), d = Math.hypot(x - mx, y - my); if (d < m) { m = d; c = t; } } if (!c) return false; b.cmd("part", c.name); } }]);
}
/** Siyah bloklardaki küçük yazılar: üstte projenin kendisi, altta incelenen parça. */
function blocks(b, g, W, H, dpr, bw, A, B, q, small) {
  const p = b.prj, w = W * bw - 14 * dpr, x = 8 * dpr, fs = clamp(W / dpr / 62, 8, 11.5) * dpr, lh = fs * 1.42; g.textBaseline = "alphabetic"; say(g, up(p.name), x, 10 * dpr + fs, fs * 1.22, "#f2f8fa", { w: 700, max: w });
  const kv = (rows, y, y1, wd) => { for (const r of rows) { if (y > y1) break; say(g, up(r[0]), x, y, fs * 0.82, "rgba(128,170,186,.95)", { w: 500 }); const kw = Math.max(fs * 4.2, g.measureText(up(r[0])).width + 5 * dpr); say(g, up(r[1]), x + kw, y, fs * 0.94, "#dfeaee", { max: wd - kw }); y += lh; } return y; };
  const [f1, f2] = [[...A, ...B].filter(Boolean), b.work ? [["DURUM", b.label]] : []]; kv([...f2, ...f1.filter(([k]) => /parça|dosya|kart|tür|ölçü/i.test(k))], 10 * dpr + fs + lh * 1.25, H * 0.235 - 4 * dpr, w);
  if (!q || small) return; const wd = W * bw * 0.84 - 14 * dpr, y0 = H * 0.262; say(g, up(q.name), x, y0 + 8 * dpr + fs, fs * 1.05, "#ffe2a8", { w: 700, max: wd }); kv(q.rows, y0 + 8 * dpr + fs + lh * 1.25, H * 0.55, wd);
}

/**
 * ÖN GÖRÜNÜŞ (filmde sağ üstteki el görünüşü): petrol zeminde projenin üst/ön/yan görünüşü, altın panelli; sağda beyaz ilerleme çizgisi, altta camgöbeği
 * şeritte gerçek ölçüler. Her 7 saniyede ya da dokununca öbür görünüş.
 */
export function front(b, g, W, H, dpr) {
  g.clearRect(0, 0, W, H); const sc = b.sc; if (!sc) { if (b.prj) { petrol(g, W, H, dpr, { band: [0.8, 0.82] }); g.save(); g.translate(8 * dpr, 10 * dpr); b.chart(g, W - 16 * dpr, H - 20 * dpr, dpr); g.restore(); } return; }
  const T = b.time, V = [["Ön", 0, 0.02, 0, 1], ["Üst", 0, 1.5698, 0, 2], ["Yan", 1.5708, 0.02, 2, 1]], every = 7, u = sc.unit, S = sc.size.map((v) => v / u); if (T - (b.faceAt ?? -99) > every) { b.viewIx = b.faceAt == null ? 0 : ((b.viewIx ?? 0) + 1) % 3; b.faceAt = T; } const f = b.viewIx ?? 0, [nm, yaw, pitch, ax, ay] = V[f], k = still() ? 1 : clamp((T - b.faceAt) / 0.8, 0, 1), small = H < 200 * dpr;
  petrol(g, W, H, dpr, { cx: 0.5, cy: 0.42, r: 0.46, low: 1, band: [small ? 0.68 : 0.7, 0.86], dark: 0.86 }); const box = [W * 0.16, H * 0.045, W * 0.62, H * (small ? 0.62 : 0.65)], key = `ong|${b.key}|${f}|${W}x${H}`;
  let cam = b.fits.get(key); if (!cam) { const c = { yaw, pitch, fov: 8, t: sc.center(0) }; cam = { ...c, ...fitCam(sc, c, W, H, box) }; b.fits.set(key, cam); } b.paint(g, W, H, cam, { ink: "teal", px: 1.15 * dpr, dpr, mode: "line", clean: true, twin: false, fill: 0.97, time: T, spin: 0, clip: [0, 0, W, Math.round(H * lerp(0.05, 1, ease(k)))], gold: golds(b, true) });
  if (k < 1) { g.fillStyle = "rgba(230,246,250,.9)"; g.fillRect(0, H * lerp(0.05, 1, ease(k)), W, 1.4 * dpr); }
  // sağda ilerleme çizgisi, solda noktalı ölçek
  const px = W * 0.86, py = H * 0.16, ph = H * 0.44; g.fillStyle = "rgba(170,222,234,.25)"; g.fillRect(px - 9 * dpr, py, 20 * dpr, ph); g.fillStyle = "#f2f8fa"; g.fillRect(px, py, 3 * dpr, ph * clamp((T - b.faceAt) / every, 0.04, 1)); g.fillStyle = "rgba(160,222,232,.5)"; for (let i = 0; i < 14; i++) for (let j = 0; j < 3; j++) if ((i * 7 + j * 5 + f) % 4) g.fillRect(W * 0.045 + j * 9 * dpr, H * 0.16 + i * 9 * dpr, (3 + ((i * 5 + j) % 5)) * dpr, dpr);
  const fs = clamp(W / dpr / 25, 9, 12.5) * dpr, y0 = H * (small ? 0.68 : 0.7) + fs * 1.5; for (const [i, [a, c]] of [["Görünüş", nm], ["Ölçü", `${Math.round(S[ax])} × ${Math.round(S[ay])} mm`]].entries()) { say(g, a + ":", 10 * dpr + fs * 4.4, y0 + i * fs * 1.45, fs, "#eafafa", { a: "right" }); say(g, c, 14 * dpr + fs * 4.4, y0 + i * fs * 1.45, fs, "#fff", { w: 700, max: W * 0.5 }); }
  say(g, up(b.prj.name), 10 * dpr, H * 0.86 + fs * 1.5, fs * 0.92, "#dfe8ec", { max: W * 0.6 }); g.fillStyle = "#f4fafb"; g.beginPath(); g.arc(14 * dpr, 14 * dpr, 4.4 * dpr, 0, TAU); g.fill(); eyeMark(g, W * 0.17, 20 * dpr, 4 * dpr, dpr, 0.7);
  b.hits.set(g.canvas, [{ x: 0, y: 0, w: W, h: H, act: () => { b.viewIx = (f + 1) % 3; b.faceAt = T; } }]);
}

/**
 * PARÇA SÜTUNU (filmdeki uzun pencere): sıradaki parça petrol zeminde altın ve büyük, altında camgöbeği şeritte gerçek bilgileri; solda sonraki parçalar
 * küçük çizgi resimler olarak bekler, en altta parça sırasının çizelgesi.
 */
export function tower(b, g, W, H, dpr) {
  g.clearRect(0, 0, W, H); const L = b.items(), n = L.length, p = b.prj; if (!n || W < 40) return; if (!b.sc || b.sc.flat) return b.column(g, W, H, dpr);
  const cur = b.colAt(L), c = L[cur], T = b.time, y1 = 0.6, y2 = 0.78, id = (p.id || p.name) + "|" + b.key; petrol(g, W, H, dpr, { cx: 0.58, cy: 0.32, r: 0.34, low: 1, band: [y1, y2], dark: y2 });
  g.fillStyle = "#04070b"; g.fillRect(0, 0, W * 0.26, H * y1); g.fillStyle = "rgba(180,214,200,.5)"; g.fillRect(0, 0, W * 0.26, H * 0.03);
  if (b.twId !== `${b.key}|${cur}`) { b.twId = `${b.key}|${cur}`; b.twAt = T; } const k = still() ? 1 : ease(clamp((T - b.twAt) / 0.9, 0, 1)), box = [W * 0.3, H * 0.05, W * 0.62, H * (y1 + 0.06)], s = solo(b, c.only, W, H, box, { yaw: 0.6, pitch: 0.3, fov: 20 }, "kule");
  if (s) b.paint(g, W, H, { ...s.cam, yaw: s.cam.yaw + Math.sin(T * 0.3) * 0.35, oy: s.cam.oy + (1 - k) * H * 0.3, near: s.cam.dist * 0.3 }, { sc: s.s, mode: "real", time: T, dpr, clip: [Math.round(W * 0.26), 0, W - Math.round(W * 0.26), Math.round(H * 0.76)], paint: { from: null, to: coatOf(b, c.only, GOLDS[cur % GOLDS.length]), sweep: 1 } });
  // solda bekleyen parçalar
  const cell = clamp(W * 0.24, 34 * dpr, 92 * dpr), vis = Math.min(n, Math.max(1, Math.floor((H * (y1 - 0.05)) / cell))), hits = []; for (let i = 0; i < vis; i++) { const j = (cur + i) % n, q = L[j], y = H * 0.04 + i * cell, tw = Math.round(W * 0.22), th = Math.round(cell * 0.84); const im = q.only && b.thumb(`${id}|kule${j}`, tw, th, (x) => { if (b.key + "" !== id.split("|").pop()) return false; const sub = subScene(b.sc, q.only); if (!sub) return; const cam = { yaw: 0.5, pitch: 0.3, fov: 16, t: sub.center(0) }; Object.assign(cam, fitCam(sub, cam, tw, th, [6 * dpr, 6 * dpr, tw - 12 * dpr, th - 12 * dpr])); b.paint(x, tw, th, cam, { sc: sub, mode: "line", ink: i ? "white" : "teal", px: dpr, dpr, clean: true, wire: 0 }); });
    if (im) { g.globalAlpha = i ? 0.6 : 1; g.drawImage(im, W * 0.02, y); g.globalAlpha = 1; } if (!i) { g.strokeStyle = "rgba(255,217,143,.8)"; g.lineWidth = dpr; g.strokeRect(W * 0.02, y, tw, th); } hits.push({ x: 0, y, w: W * 0.26, h: cell, act: () => { b.hot = q.hot; b.user.focus = q.file ? 0 : 1; b.manual = { ex: 0 }; b.hold = 40; } }); }
  tile(g, W * 0.79, H * 0.47, Math.min(34 * dpr, W * 0.12), H * 0.1, dpr, (cur + 0.5) / n);
  const mat = c.only?.part != null ? b.sc.parts.find((q) => q.index === c.only.part) : null, info = b.closeList().find((q) => (q.only.part != null ? q.only.part === c.only.part : q.only.group === c.only.group)), rows = [["Parça", `${cur + 1} / ${n}`], ["Ad", c.name], ...(info ? info.rows.slice(0, 2).map(([a, z]) => [a.charAt(0) + a.slice(1).toLocaleLowerCase("tr"), z]) : mat ? [["Not", c.sub]] : [])], fs = clamp((H * (y2 - y1)) / (rows.length * 1.5 + 0.7), 8 * dpr, 13 * dpr);
  rows.forEach(([a, z], i) => { const y = H * y1 + fs * 1.45 + i * fs * 1.45; say(g, a + ":", W * 0.32, y, fs, "#eafafa", { a: "right" }); say(g, z, W * 0.32 + 5 * dpr, y, fs, "#fff", { w: 700, max: W * 0.62 }); });
  // çizelge
  const tx = W * 0.08, ww = W * 0.84, ty = H * 0.86, px = tx + ww * ((cur + 0.5) / n); say(g, up(p.name), tx, H * y2 + fs * 1.5, fs * 0.9, "#cfdbe0", { max: ww * 0.7 }); g.fillStyle = "rgba(150,186,200,.35)"; g.fillRect(tx, ty, ww, dpr); for (let i = 0; i < n; i++) { g.fillStyle = i === cur ? "#fff" : "rgba(150,186,200,.6)"; g.fillRect(tx + ww * ((i + 0.5) / n), ty - (i === cur ? 6 : 3) * dpr, i === cur ? 2 * dpr : dpr, (i === cur ? 12 : 6) * dpr); } g.fillStyle = "#f4fafb"; g.beginPath(); g.arc(px, ty + 14 * dpr, 2 * dpr, 0, TAU); g.fill(); eyeMark(g, W - 14 * dpr, 14 * dpr, 4.6 * dpr, dpr);
  b.hits.set(g.canvas, hits);
}

/** PATLATILMIŞ PARÇALAR (filmde sağ alttaki siyah pencere): bütün parçalar yerlerinden açılmış, küçük ve parlak; sıradakinin üstünde artı çizgileri ve gerçek konumu. */
export function burst(b, g, W, H, dpr) {
  g.clearRect(0, 0, W, H); const sc = b.sc; if (!sc) return b.prj && b.parts(g, W, H, dpr); const T = b.time; g.fillStyle = "rgba(2,5,9,.96)"; g.fillRect(0, 0, W, H); for (const [x, y, w, h] of [[0.02, 0.06, 0.2, 0.5], [0.76, 0.42, 0.22, 0.44]]) { g.fillStyle = "rgba(24,58,92,.34)"; g.fillRect(W * x, H * y, W * w, H * h); }
  const key = `pat|${b.key}|${W}x${H}`; let cam = b.fits.get(key); if (!cam) { const c = { yaw: 0.7, pitch: 0.3, fov: 18, t: sc.center(1) }; cam = { ...c, ...fitCam(sc, c, W, H, [W * 0.05, H * 0.05, W * 0.8, H * 0.84], 1, [0.4, 0.7, 1]) }; b.fits.set(key, cam); } const c = { ...cam, yaw: 0.7 + Math.sin(T * 0.19) * 0.4 }, breath = 0.86 + Math.sin(T * 0.4) * 0.14;
  b.paint(g, W, H, c, { ink: "white", ex: breath, px: 0.9 * dpr, dpr, mode: "line", clean: true, fill: 0.9, time: T, wire: 0, gold: golds(b, true) });
  const L = b.closeList(), i = focusIx(b, L, 4), q = L[i]; if (q) {
    const src = q.only.part != null ? sc.parts.find((x) => x.index === q.only.part) : sc.groups.find((x) => x.group === q.only.group), e = src?.exp || [0, 0, 0], [x, y] = projector(c, W, H)(q.t.map((v, j) => v + e[j] * breath)); g.strokeStyle = "rgba(196,224,234,.42)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(0, y); g.lineTo(W * 0.84, y); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); const s = 26 * dpr; g.strokeStyle = "rgba(230,242,247,.8)"; g.strokeRect(x - s, y - s, s * 2, s * 2);
    const fs = clamp(W / dpr / 30, 8.5, 11.5) * dpr, tx = x + s + 6 * dpr > W * 0.62 ? x - s - 6 * dpr : x + s + 6 * dpr, al = tx < x ? "right" : "left"; g.font = `700 ${Math.round(fs)}px ${COND}`; const tw = Math.min(W * 0.45, Math.max(g.measureText(up(q.name)).width, fs * 9)); g.fillStyle = "rgba(2,6,10,.82)"; g.fillRect(al === "left" ? tx - 4 * dpr : tx - tw - 4 * dpr, y - s - 2 * dpr, tw + 8 * dpr, fs * 2.7); say(g, up(q.name), tx, y - s + fs, fs, "#f2f8fa", { w: 700, a: al, max: W * 0.45 }); say(g, q.rows[q.rows.length - 1][1], tx, y - s + fs * 2.3, fs * 0.86, "rgba(158,196,210,.95)", { a: al, max: W * 0.45 });
  }
  const px = W * 0.9; g.fillStyle = "rgba(160,196,210,.3)"; g.fillRect(px + dpr, H * 0.1, dpr, H * 0.72); g.fillStyle = "#eef5f7"; g.fillRect(px, H * 0.1 + H * 0.72 * (L.length ? (i + (T / 4) % 1) / L.length : 0) * 0.86, 3 * dpr, H * 0.1); say(g, `${sc.parts.length} PARÇA`, W * 0.05, H - 10 * dpr, clamp(W / dpr / 34, 8, 10.5) * dpr, "rgba(170,200,212,.95)"); g.fillStyle = "#f4fafb"; g.beginPath(); g.arc(14 * dpr, 14 * dpr, 3.8 * dpr, 0, TAU); g.fill();
  b.hits.set(g.canvas, [{ x: 0, y: 0, w: W, h: H, act: () => b.cmd("explode") }]);
}

/**
 * YAPI (filmde sol alttaki pencere): siyah alanda yandan dönen model ve arkasında dişli halkalar, altta mavi bantta her parçanın gerçek boyunu gösteren
 * yelpaze eğriler. Solda siyah blokta sayılar.
 */
export function anatomy(b, g, W, H, dpr) {
  const sc = b.sc; if (!sc || sc.flat) return b.views(g, W, H, dpr); g.clearRect(0, 0, W, H); const T = b.time, low = 0.68; petrol(g, W, H, dpr, { night: 1, cx: 0.74, cy: 0.42, r: 0.3, low, blocks: [[0, 0, 0.27, 0.22], [0, 0.25, 0.24, low - 0.25]] });
  // arkadaki halkalar: iç daire dişleri parça sayısı kadar
  const n = sc.parts.length, X = W * 0.76, Y = H * 0.44, R = Math.min(W, H) * 0.24; g.lineWidth = dpr; for (const [k, a] of [[0.45, 0.5], [0.62, 0.26], [1, 0.4]]) { g.strokeStyle = `rgba(96,176,200,${a})`; g.beginPath(); g.arc(X, Y, R * k, 0, TAU); g.stroke(); } g.strokeStyle = "rgba(96,176,200,.5)"; g.beginPath(); const m = clamp(n, 8, 60); for (let i = 0; i < m; i++) { const a = (i / m) * TAU + T * 0.05; g.moveTo(X + Math.cos(a) * R * 0.78, Y + Math.sin(a) * R * 0.78); g.lineTo(X + Math.cos(a) * R * 0.94, Y + Math.sin(a) * R * 0.94); } g.stroke();
  const key = `yan|${b.key}|${W}x${H}`; let cam = b.fits.get(key); if (!cam) { const c = { yaw: 1.2, pitch: 0.14, fov: 16, t: sc.center(0) }; cam = { ...c, ...fitCam(sc, c, W, H, [W * 0.27, H * 0.03, W * 0.6, H * 0.72], 0, [0.8, 1.2, 1.6]) }; b.fits.set(key, cam); } const c = { ...cam, yaw: 1.2 + Math.sin(T * 0.13) * 0.6 };
  b.paint(g, W, H, c, { ink: "teal", px: 1.1 * dpr, dpr, mode: "line", clean: true, fill: 0.96, time: T, gold: golds(b) });
  // altta eğriler: parçaların uzun kenarı (mm), büyükten küçüğe
  const all = [...new Set(sc.parts.map((q) => Math.round(Math.max(...(q.size || [1, 1, 1])) / sc.unit)))].sort((p, q) => q - p), D = all.length > 9 ? Array.from({ length: 9 }, (_, i) => all[Math.round((i * (all.length - 1)) / 8)]) : all, M = D[0] || 1, y0 = H * low, y1 = H - 12 * dpr; g.strokeStyle = "rgba(150,226,234,.6)"; g.lineWidth = 1.2 * dpr; D.forEach((d, i) => { const x0 = W * (0.05 + i * 0.03), x1 = W * (0.34 + i * 0.066), k = (y1 - y0) * (0.3 + 0.7 * (d / M)); g.beginPath(); g.moveTo(x0, y1 - 3 * dpr); g.quadraticCurveTo(x0 + (x1 - x0) * 0.2, y1 - k, x1, y1 - k * 0.94); g.stroke(); g.fillStyle = i ? "rgba(196,238,242,.9)" : "#ffe2a8"; g.beginPath(); g.arc(x1, y1 - k * 0.94, (i ? 1.8 : 2.8) * dpr, 0, TAU); g.fill(); });
  const fs = clamp(W / dpr / 52, 8, 11) * dpr, F = b.facts2().flat().filter(Boolean); say(g, up(b.prj.name), 8 * dpr, 10 * dpr + fs, fs * 1.1, "#f2f8fa", { w: 700, max: W * 0.25 }); say(g, `${n} PARÇA`, 8 * dpr, 10 * dpr + fs * 2.5, fs * 0.9, "rgba(150,190,204,.95)"); F.filter(([k]) => /ölçü|kart|durum|boya/i.test(k)).forEach(([k, z], i) => { const y = H * 0.25 + fs * 1.9 + i * fs * 2.7; if (y > H * low - fs) return; say(g, up(k), 8 * dpr, y, fs * 0.8, "rgba(128,170,186,.95)", { w: 500 }); say(g, z, 8 * dpr, y + fs * 1.15, fs, "#e8f3f5", { max: W * 0.22 }); });
  say(g, `EN UZUN ${Math.round(M)} mm`, W * 0.985, y0 + fs * 1.5, fs * 0.9, "rgba(214,240,246,.95)", { a: "right" }); eyeMark(g, W - 14 * dpr, 14 * dpr, 4.6 * dpr, dpr); bar(g, W, H, dpr, b.share(), 0.44);
  b.hits.set(g.canvas, [{ x: 0, y: 0, w: W, h: H, act: () => b.cmd("spin") }]);
}

/** Yakın planın üstündeki ince ölçü çizgileri: incelenen parçanın ekrandaki sınırları ve sırası. */
export function guides(g, W, h, dpr, [x, y], r, f) {
  g.fillStyle = `rgba(${INK.glow},.34)`; for (const k of [-1, 1]) { g.fillRect(x + k * r, 28 * dpr, dpr, h - 28 * dpr); g.fillRect(0, y + k * r * 0.78, W, dpr); } g.fillStyle = "#35c4bd"; g.fillRect(x - r, y - r * 0.78 - dpr, r * 2 * clamp(f, 0, 1), 2.4 * dpr); g.fillStyle = "#04070b"; g.fillRect(x + r * 0.1, y + r * 0.78 - 5 * dpr, r * 0.9, 5 * dpr);
}

// ------------------------------------------------------------ RENDER ve BOYAMA (tek büyük ekran)
const cssOf = (rgb) => `rgb(${rgb.map((v) => Math.round(255 * Math.min(1, Math.max(0, v) ** 0.4545))).join()})`;
const hueOf = (rgb) => { const [r, g, b] = rgb.map((v) => Math.max(0, v) ** 0.4545), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; if (d < 0.02) return null; return ((M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360; };
const wheels = new Map();
/** Renk çarkı: dışta renk halkası, içte beyaz halka; işaret seçilen rengin gerçek tonundadır. rgb: doğrusal renk (yoksa işaret çizilmez). */
export function colorWheel(g, x, y, R, dpr, rgb, spin = 0) {
  const S = Math.max(16, Math.round(R * 2)); let c = wheels.get(S); if (!c) {
    c = document.createElement("canvas"); c.width = c.height = S; const q = c.getContext("2d"), r = S / 2; for (let i = 0; i < 180; i++) { const a = (i / 180) * TAU; q.beginPath(); q.moveTo(r, r); q.arc(r, r, r - 1, a - 0.03, a + 0.03); q.closePath(); q.fillStyle = `hsl(${i * 2},74%,56%)`; q.fill(); }
    const z = q.createRadialGradient(r, r, r * 0.5, r, r, r); z.addColorStop(0, "rgba(255,255,255,.62)"); z.addColorStop(0.55, "rgba(255,255,255,0)"); z.addColorStop(1, "rgba(0,0,0,.34)"); q.fillStyle = z; q.beginPath(); q.arc(r, r, r - 1, 0, TAU); q.fill(); q.globalCompositeOperation = "destination-out"; q.beginPath(); q.arc(r, r, r * 0.56, 0, TAU); q.fill(); if (wheels.size > 8) wheels.clear(); wheels.set(S, c);
  }
  g.save(); g.translate(x, y); g.rotate(spin); g.drawImage(c, -R, -R, R * 2, R * 2); g.restore(); g.fillStyle = "rgba(6,22,34,.92)"; g.beginPath(); g.arc(x, y, R * 0.54, 0, TAU); g.fill(); g.strokeStyle = "rgba(244,250,252,.95)"; g.lineWidth = R * 0.085; g.beginPath(); g.arc(x, y, R * 0.46, 0, TAU); g.stroke();
  if (!rgb) return; g.fillStyle = cssOf(rgb); g.beginPath(); g.arc(x, y, R * 0.3, 0, TAU); g.fill(); const h = hueOf(rgb), a = ((h ?? 0) * Math.PI) / 180 + spin; if (h == null) return; const mx = x + Math.cos(a) * R * 0.78, my = y + Math.sin(a) * R * 0.78; g.strokeStyle = "#fff"; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(mx, my, 5 * dpr, 0, TAU); g.stroke(); g.lineWidth = dpr; g.beginPath(); g.moveTo(x + Math.cos(a) * R * 0.46, y + Math.sin(a) * R * 0.46); g.lineTo(mx - Math.cos(a) * 5 * dpr, my - Math.sin(a) * 5 * dpr); g.stroke();
}
/** Modelin altındaki ışıklı disk: tabanın gerçek yerinde ve gerçek genişliğinde. */
function pedestal(g, sc, cam, W, H, dpr, T) {
  const c = sc.center(0), pr = projector(cam, W, H), [x, y] = pr([c[0], sc.min[1], c[2]]), k = H / 2 / Math.tan((cam.fov * Math.PI) / 360) / cam.dist, R = Math.max(sc.size[0], sc.size[2]) * 0.62 * k, f = 0.13 + Math.sin(cam.pitch) * 0.7; g.save(); g.translate(x, y); g.scale(1, f);
  const q = g.createRadialGradient(0, 0, R * 0.1, 0, 0, R * 1.5); q.addColorStop(0, "rgba(120,214,255,.95)"); q.addColorStop(0.45, "rgba(44,146,206,.8)"); q.addColorStop(0.72, "rgba(26,96,150,.34)"); q.addColorStop(1, "rgba(16,60,100,0)"); g.fillStyle = q; g.beginPath(); g.arc(0, 0, R * 1.5, 0, TAU); g.fill();
  for (const [r, a, d] of [[1, 0.8, 0], [1.16, 0.4, 1], [1.4, 0.22, 0]]) { g.strokeStyle = `rgba(150,222,250,${a})`; g.lineWidth = 1.6 * dpr; if (d) g.setLineDash([R * 0.12, R * 0.07]); g.beginPath(); g.arc(0, 0, R * r, T * 0.3 * (d ? 1 : -1), T * 0.3 * (d ? 1 : -1) + TAU * (d ? 1 : 0.94)); g.stroke(); g.setLineDash([]); } g.restore(); return [x, y, R];
}
/** Bütün modelin dönerken kadraja giren kamerası. */
function whole(b, W, H, box, pitch, tag) { const sc = b.sc, key = `tam|${tag}|${b.key}|${W}x${H}`; let cam = b.fits.get(key); if (!cam) { const c = { yaw: 0.6, pitch, fov: 16, t: sc.center(0) }; cam = { ...c, ...fitCam(sc, c, W, H, box, 0, [0, 0.8, 1.57, 2.36]) }; b.fits.set(key, cam); } return cam; }
/** Beyaz izleme noktaları ve kenara giden ince çizgiler. */
function dots(b, g, cam, W, H, dpr, { to = 0, n = 14, names = 0 } = {}) {
  const pr = projector(cam, W, H), L = b.tagList().slice(0, n); let k = 0; for (const [i, t] of L.entries()) { const [x, y] = pr(t.p), r = (i % 4 === 0 ? 3 : 1.9) * dpr; g.fillStyle = "#f6fbfc"; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); if (to && i % 3 === 0 && k < (names || 4)) { const ex = to, ey = y - (14 - k * 5) * dpr; g.strokeStyle = "rgba(226,240,246,.55)"; g.lineWidth = dpr; g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke(); g.beginPath(); g.arc(ex, ey, 1.8 * dpr, 0, TAU); g.fill(); k++; } }
}
const pill = (g, x, y, w, h, dpr, f) => { g.fillStyle = "#070b10"; g.strokeStyle = "rgba(214,228,234,.62)"; g.lineWidth = dpr; g.beginPath(); g.roundRect?.(x, y, w, h, w / 2); g.fill(); g.stroke(); g.fillStyle = "rgba(214,228,234,.9)"; g.fillRect(x + w * 0.2, y + (h - w * 2) * clamp(f, 0, 1) + w * 0.5, w * 0.6, w); for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(x + w / 2, y + h + (6 + i * 5) * dpr, 1.2 * dpr, 0, TAU); g.fill(); } };
/** Gri araç çubuğu ve altında açılan liste (filmdeki menü): rows: [ad, değer, renk], sel: seçili satır. */
function menu(g, x, y, w, dpr, head, rows, sel, fs) {
  const q = g.createLinearGradient(x, 0, x + w * 1.7, 0); q.addColorStop(0, "#9aa1a6"); q.addColorStop(1, "#6d7479"); g.fillStyle = q; g.fillRect(x, y, w * 1.7, fs * 1.5); g.fillStyle = "#0a0f14"; g.fillRect(x, y + fs * 1.5, w * 1.7, fs * 1.5); say(g, head, x + 6 * dpr, y + fs * 1.1, fs * 0.92, "#10181e", { w: 700, max: w * 1.6 }); g.fillStyle = "#dfe8ec"; for (let i = 0; i < 6; i++) { const X = x + w * (1.06 + i * 0.1), Y = y + fs * 2.25; g.beginPath(); g.moveTo(X, Y - fs * 0.3); g.lineTo(X + fs * 0.44, Y); g.lineTo(X, Y + fs * 0.3); g.closePath(); g.fill(); }
  const lh = fs * 1.42, Y = y + fs * 1.9; g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(x + 3 * dpr, Y + 3 * dpr, w, lh * rows.length); const z = g.createLinearGradient(0, Y, 0, Y + lh * rows.length); z.addColorStop(0, "#dbe5e9"); z.addColorStop(1, "#a7b6bd"); g.fillStyle = z; g.fillRect(x, Y, w, lh * rows.length);
  rows.forEach(([a, , c], i) => { const yy = Y + i * lh; if (i === sel) { g.fillStyle = "#2fb0a8"; g.fillRect(x, yy, w, lh); } if (c) { g.fillStyle = c; g.fillRect(x + 4 * dpr, yy + lh * 0.24, lh * 0.52, lh * 0.52); g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = dpr * 0.7; g.strokeRect(x + 4 * dpr, yy + lh * 0.24, lh * 0.52, lh * 0.52); } say(g, a, x + (c ? lh * 0.52 + 8 * dpr : 5 * dpr), yy + lh * 0.74, fs * 0.94, i === sel ? "#fff" : "#12252e", { max: w - lh * 0.7 - 10 * dpr }); });
}
/** Beyaz levha: üstte saydam şerit (küçük yazı), altında beyaz geçişli büyük ad. */
function banner(g, x, y, w, h, dpr, head, text, f = 1) {
  const s = h * 0.34, q = g.createLinearGradient(x, 0, x + w, 0); q.addColorStop(0, "rgba(120,140,150,.72)"); q.addColorStop(0.6, "rgba(196,210,216,.6)"); q.addColorStop(1, "rgba(220,232,236,.24)"); g.fillStyle = q; g.fillRect(x, y, w, s); say(g, head, x + 12 * dpr, y + s * 0.74, s * 0.74, "#fff", { w: 500, max: w - 20 * dpr });
  const z = g.createLinearGradient(x, 0, x + w, 0); z.addColorStop(0, "#a4aeb4"); z.addColorStop(0.35, "#f4f7f8"); z.addColorStop(0.75, "#fff"); z.addColorStop(1, "#cfd8dc"); g.fillStyle = z; g.fillRect(x, y + s + 2 * dpr, w * clamp(f, 0.04, 1), h - s); let fs = (h - s) * 0.84; g.font = `400 ${Math.round(fs)}px ${COND}`; const tw = g.measureText(text).width; if (tw > w - 24 * dpr) fs *= (w - 24 * dpr) / tw; if (f > 0.4) say(g, text, x + 12 * dpr, y + s + 2 * dpr + (h - s) * 0.5 + fs * 0.36, fs, "#11181d", { w: 400 });
}
const rowsOf = (g, L, x, y, fs, { gap = 1.36, color = "#fff", mid = 0 } = {}) => L.filter(Boolean).forEach(([a, z], i) => { say(g, a + ":", x + mid, y + i * fs * gap, fs, "rgba(226,240,244,.95)", { a: "right" }); say(g, z, x + mid + fs * 0.6, y + i * fs * gap, fs, color, { w: 700 }); });
/** Parçaların ekrandaki rengi (boyalıysa boyası). */
const tint = (b, q) => { const c = b.coat?.to?.at?.get(q.index); return c ? cssOf(c.rgb) : q.color || "#8a949a"; };

/**
 * Tek büyük ekran: render alınırken ve proje bitince (film 1:57) solda taşan büyük kesit, beyaz levha ve malzeme menüsü, sağda ışıklı diskte dönen
 * proje; boyamada (film 1:52) üç renk çarkı, renklerin yıldız patlaması ve beyaz çerçeveli resimler. Bütün sayılar ve renkler projenin kendisidir.
 */
export function studio(b, g, W, H, dpr) {
  g.clearRect(0, 0, W, H); if (b.coat?.to || b.coat?.from) paintRoom(b, g, W, H, dpr); else renderRoom(b, g, W, H, dpr); b.hits.set(g.canvas, []);
}
function renderRoom(b, g, W, H, dpr) {
  const p = b.prj, sc = b.sc, v = b.v, T = b.time, k = ease(clamp(v.real, 0, 1)), S = clamp(Math.min(W / 1700, H / 1320) / dpr, 0.55, 1.15) * dpr, [A, B] = b.facts2(), done = v.real >= 1, F = A.concat(B).filter(Boolean), hd = 58 * S, x0 = W * 0.018, x1 = W * 0.872, y0 = hd + 8 * S, y1 = H - 44 * S, xm = W * 0.585, xr = W * 0.605;
  // üst bant: ayar satırları, sağda x y z
  let q = g.createLinearGradient(0, 0, W, 0); q.addColorStop(0, "#164a66"); q.addColorStop(0.5, "#1f7f92"); q.addColorStop(1, "#1a6478"); g.fillStyle = q; g.fillRect(0, 0, W, hd); g.fillStyle = "rgba(210,244,248,.2)"; g.fillRect(0, hd * 0.2, W, dpr); g.fillRect(0, hd * 0.72, W, dpr); rowsOf(g, F.slice(0, 2), 10 * S, 25 * S, 14 * S, { mid: 62 * S }); rowsOf(g, F.slice(2, 4), W * 0.2, 25 * S, 14 * S, { mid: 62 * S });
  ["X", "Y", "Z"].forEach((a, i) => { const x = W * (0.7 + i * 0.06), n = Math.round(sc.size[i] / sc.unit); say(g, a, x, 20 * S, 11 * S, "#dff2f4"); g.fillStyle = "rgba(4,18,26,.7)"; g.fillRect(x + 12 * S, 9 * S, W * 0.034, 15 * S); say(g, n, x + 16 * S, 20.5 * S, 11 * S, "#fff", { w: 700 }); }); say(g, up(b.label), W - 12 * S, 44 * S, 17 * S, "rgba(222,244,248,.95)", { a: "right", w: 500 });
  // odalar: siyah, üstte kömür bloklar, ortada petrol bant
  g.fillStyle = "#04070a"; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.fillStyle = "#1c2228"; g.fillRect(x0, y0, W * 0.455, H * 0.105); g.fillRect(xr, y0, W * 0.205, H * 0.115); const by = H * 0.452, bh = H * 0.082; g.fillStyle = "#0d3f5e"; g.fillRect(x0, by, W - x0, bh); g.fillStyle = "#11425f"; g.fillRect(W * 0.81, y0, x1 - W * 0.81, H * 0.44); g.fillStyle = "rgba(60,140,160,.5)"; g.fillRect(W * 0.81, y0, x1 - W * 0.81, H * 0.18); g.fillStyle = "#1a2127"; g.fillRect(xr, H * 0.585, W * 0.205, H * 0.135);
  g.fillStyle = "rgba(160,196,210,.06)"; for (let x = x0; x < x1; x += 26 * S) g.fillRect(x, y0, dpr, H * 0.32);
  // büyük kesit: pencereden taşar, soldan sağa malzemesini alır
  const cw = Math.round(xm - x0), key = `kesit|${b.key}|${W}x${H}`; let cam = b.fits.get(key); if (!cam) { const c = { yaw: 0.5, pitch: 0.24, fov: 24, t: sc.center(0) }; cam = { ...c, ...fitCam(sc, c, W, H, [x0 - cw * 0.12, y0 - H * 0.28, cw * 1.24, H * 1.5], 0, [0.2, 0.5, 0.8]) }; b.fits.set(key, cam); } const ca = { ...cam, yaw: 0.5 + Math.sin(T * 0.13) * 0.3, near: cam.dist * 0.2 }, clip = [Math.round(x0), Math.round(y0), cw, Math.round(y1 - y0)], sw = Math.round(cw * k);
  b.paint(g, W, H, ca, { ink: "white", px: 1.15 * S, dpr, mode: "line", clean: true, fill: 0.97, time: T, spin: 0, clip, real: sw > 2 ? [clip[0], clip[1], sw, clip[3]] : null }); if (k > 0.01 && k < 0.99) { g.fillStyle = "rgba(240,250,252,.92)"; g.fillRect(x0 + sw, y0, 2 * dpr, y1 - y0); }
  // sağda bütün model: diskin üstünde döner
  const box = [xr + W * 0.012, y0 + H * 0.05, W * 0.215, (y1 - y0) * 0.84], cb = { ...whole(b, W, H, box, 0.16, "r"), yaw: T * 0.32 }, cl = [Math.round(xr), Math.round(y0), Math.round(W * 0.262), Math.round(y1 - y0)], f2 = clamp(k * 1.25, 0, 1); g.save(); g.beginPath(); g.rect(...cl); g.clip(); pedestal(g, sc, cb, W, H, dpr, T); g.restore(); rowsOf(g, B.filter(Boolean), xr + 6 * S, H * 0.585 + 24 * S, 15 * S, { mid: 78 * S, gap: 1.45 });
  b.paint(g, W, H, cb, { ink: "white", px: 1.2 * S, dpr, mode: "line", clean: true, fill: 0.95, time: T, spin: 0, clip: cl, real: f2 > 0.02 ? [cl[0], cl[1] + cl[3] * (1 - f2), cl[2], cl[3] * f2] : null }); dots(b, g, cb, W, H, dpr, { to: W * 0.835, n: 16 });
  // levha ve malzeme menüsü
  const w = b.work, name = up(p.name), head = w ? `${up(w.label)}${w.f != null ? ` %${Math.round(w.f * 100)}` : ""}` : done ? (b.done && T < b.done ? "PROJE HAZIR" : "RENDER TAMAM") : `RENDER ALINIYOR %${Math.round(v.real * 100)}`; banner(g, W * 0.105, by - 30 * S, W * 0.27, 100 * S, dpr, head, name, 0.2 + k * 0.8); say(g, `${sc.parts.length} parça · ${b.dims?.() || ""}`, W * 0.11, by + 92 * S, 11 * S, "rgba(206,224,230,.9)");
  const L = sc.parts.filter((x) => !x.lit).slice(0, 60), n = Math.min(14, L.length, Math.floor((H * 0.3) / (15.6 * S))), sel = Math.floor(T / 0.9) % Math.max(1, L.length), off = clamp(sel - (n >> 1), 0, Math.max(0, L.length - n)); menu(g, W * 0.335, H * 0.575, W * 0.105, dpr, up(p.kindName || "PROJE") + " · MALZEME", L.slice(off, off + n).map((x) => [x.label || x.name, "", tint(b, x)]), sel - off, 11 * S);
  // raylar, ilerleme çizgisi, işaretler
  pill(g, xm - 1 * S, y0 + 6 * S, 9 * S, y1 - y0 - 40 * S, dpr, k); pill(g, W * 0.846, y0 + 2 * S, 9 * S, y1 - y0 - 34 * S, dpr, b.share()); g.fillStyle = "rgba(70,170,180,.7)"; g.fillRect(W * 0.826, y0, 4 * S, (y1 - y0) * 0.98); g.fillStyle = "#f4fafb"; g.fillRect(W * 0.826, y0 + (y1 - y0) * 0.2, 4 * S, (y1 - y0) * 0.78 * (0.15 + 0.85 * k));
  for (const [x, y, r, on] of [[0.505, 0.4, 4, 1], [0.505, 0.485, 3.4, 0], [0.893, 0.485, 8, 1], [0.893, 0.68, 8, 0]]) on ? eyeMark(g, W * x, H * y, r * S, dpr) : (g.strokeStyle = "rgba(240,248,250,.9)", g.lineWidth = r * 0.4 * S, g.beginPath(), g.arc(W * x, H * y, r * S, 0, TAU), g.stroke()); g.fillStyle = "#f4fafb"; for (const [x, y] of [[0.893, 0.31], [0.893, 0.645]]) { g.fillRect(W * x - 5 * S, H * y - dpr, 10 * S, 2 * dpr); g.fillRect(W * x - dpr, H * y - 5 * S, 2 * dpr, 10 * S); }
  g.strokeStyle = "rgba(214,236,242,.72)"; g.lineWidth = 1.4 * dpr; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  // sağ kenar sütunu: küçük daireler ve ölçüler
  const cx = W * 0.915, cwd = W * 0.078; g.fillStyle = "rgba(8,22,34,.9)"; g.fillRect(W * 0.905, y0 + H * 0.08, W * 0.095, H * 0.33); g.strokeStyle = "rgba(150,190,204,.35)"; for (const y of [0.55, 0.66, 0.74]) { g.beginPath(); g.moveTo(W * 0.905, H * y); g.lineTo(W, H * y); g.stroke(); } const on = Math.floor(T * 1.4) % 5; for (let i = 0; i < 5; i++) { g.strokeStyle = i === on ? "#fff" : "rgba(150,196,210,.7)"; g.lineWidth = 1.4 * dpr; g.beginPath(); g.arc(cx + (i + 0.4) * cwd * 0.2, H * 0.575, 4.6 * S, 0, TAU); g.stroke(); } F.slice(0, 6).forEach(([a, z], i) => { say(g, up(a), cx, y0 + H * 0.115 + i * H * 0.045, 9 * S, "rgba(130,172,188,.95)", { w: 500, max: cwd }); say(g, z, cx, y0 + H * 0.115 + i * H * 0.045 + 14 * S, 12.5 * S, "#eaf4f7", { max: cwd }); });
  const D = b.tagList().slice(0, 6); D.forEach((t, i) => t.p.forEach((c, j) => say(g, Math.round((c - sc.min[j]) / sc.unit), cx + (j + 1) * cwd * 0.32, H * 0.785 + i * 17 * S, 11.5 * S, i === on ? "#fff" : "rgba(168,196,208,.85)", { a: "right", w: 400 })));
  foot(b, g, W, H, dpr, S, "RENDER", "ALT GÖRÜNÜM");
}
/** Alt kenar: kalın beyaz çubuklar, sağda iki küçük düğme yazısı. */
function foot(b, g, W, H, dpr, S, a, c) {
  const y = H - 30 * S; g.fillStyle = "#07101a"; g.fillRect(0, y - 6 * S, W, 36 * S); g.fillStyle = "#123a58"; g.fillRect(W * 0.075, y, W * 0.75, 11 * S); g.fillStyle = "#e4edf1"; g.fillRect(W * 0.075, y, W * 0.045, 11 * S); g.fillRect(W * 0.46, y, W * 0.365 * (0.12 + 0.88 * b.share()), 11 * S); g.fillStyle = "#5d1f3c"; g.fillRect(W * 0.83, y - 2 * S, W * 0.05, 15 * S); say(g, a, W * 0.855, y + 9.4 * S, 10.5 * S, "#f0c8d8", { a: "center" }); g.fillStyle = "#3b4a52"; g.fillRect(W * 0.91, y - 2 * S, W * 0.075, 15 * S); say(g, c, W * 0.9475, y + 9.4 * S, 10.5 * S, "#e2ecf0", { a: "center" });
}
/** Boyama ekranı (film 1:52). */
function paintRoom(b, g, W, H, dpr) {
  const p = b.prj, sc = b.sc, T = b.time, S = clamp(Math.min(W / 1700, H / 1320) / dpr, 0.55, 1.15) * dpr, coat = b.coat?.to, skin = b.skin(T), list = coat?.list || [], id = `${p.id || p.name}|${b.key}`, sk = b.skinKey(), xm = W * 0.468;
  // sol alan: petrol, modelin arkasında koyu sütun, altta siyah zemin
  g.fillStyle = "#04090f"; g.fillRect(0, 0, W, H); let q = g.createLinearGradient(0, 0, 0, H * 0.76); q.addColorStop(0, "#164a6c"); q.addColorStop(1, "#12405f"); g.fillStyle = q; g.fillRect(0, 0, xm, H * 0.76); g.fillStyle = "rgba(6,20,32,.62)"; g.fillRect(xm * 0.4, 0, xm * 0.32, H * 0.76); g.fillStyle = "rgba(8,34,52,.8)"; g.fillRect(xm * 0.06, 0, xm * 0.18, H * 0.2); g.fillRect(xm * 0.05, H * 0.34, xm * 0.24, H * 0.42); say(g, up(p.name), xm * 0.075, 26 * S, 15 * S, "#eef6f8", { w: 700, max: xm * 0.16 }); say(g, `${sc.parts.length} PARÇA`, xm * 0.075, 44 * S, 11 * S, "rgba(170,206,218,.95)"); g.fillStyle = "rgba(4,16,26,.9)"; for (const [x, y, w] of [[0, 0.355, 0.05], [0.16, 0.36, 0.22], [0.62, 0.355, 0.1], [0.3, 0.615, 0.18]]) g.fillRect(xm * x, H * y, xm * w, 5 * S);
  // üç renk çarkı: ana renk, ikinci renk, parçanın kendi rengi
  const own = b.closeList(), oi = own.length ? own[Math.floor(T / 3) % own.length] : null, op = oi && sc.parts.find((x) => (oi.only.part != null ? x.index === oi.only.part : x.group === oi.only.group)), hex = (h) => (/^#[0-9a-f]{6}$/i.test(h || "") ? [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2) : null), wr = Math.min(xm * 0.105, H * 0.078), wx = xm * 0.15;
  [[list[0]?.rgb, list[0]?.name || "GERÇEK"], [list[1]?.rgb || null, list[1]?.name || "İKİNCİ RENK"], [hex(op?.color), op ? up(op.label || op.name) : ""]].forEach(([rgb, n], i) => { const y = H * (0.43 + i * 0.187); colorWheel(g, wx, y, wr, dpr, rgb, i * 0.5); g.fillStyle = "rgba(60,190,150,.85)"; g.fillRect(wx - wr * 1.16, y - wr * 0.2, 2 * dpr, wr * 1.3); say(g, n, wx, y + wr + 15 * S, 11 * S, "#eaf4f6", { a: "center", max: xm * 0.26 }); });
  q = xm * 0.292; g.fillStyle = "rgba(120,220,214,.5)"; g.fillRect(q, H * 0.36, 2.4 * S, H * 0.36); g.fillStyle = "#eafafa"; g.fillRect(q - 1.4 * S, H * 0.36 + H * 0.36 * clamp((T - b.coat.at) / 2.2, 0, 1) * 0.86, 5 * S, H * 0.05);
  // model: diskin üstünde
  const cam = { ...whole(b, W, H, [xm * 0.34, H * 0.07, xm * 0.46, H * 0.7], 0.14, "b"), yaw: 0.35 + Math.sin(T * 0.21) * 0.7 }; pedestal(g, sc, cam, W, H, dpr, T); b.paint(g, W, H, cam, { mode: "real", time: T, spin: 0, dpr, clip: [Math.round(xm * 0.28), 0, Math.round(xm * 0.6), H], paint: skin }); dots(b, g, cam, W, H, dpr, { n: 18 });
  // orta ray
  g.fillStyle = "#0a2436"; g.fillRect(xm, 0, W * 0.034, H); g.fillStyle = "rgba(200,224,232,.7)"; g.fillRect(xm + 2 * dpr, 0, dpr, H); g.fillRect(xm + W * 0.03, 0, dpr, H); for (let i = 0; i < 26; i++) g.fillRect(xm + W * 0.013, H * (0.02 + i * 0.038), (i % 4 ? 5 : 10) * S, 1.4 * dpr);
  // seçici: her ışın bir parça, rengi parçanın şu anki rengi, boyu parçanın gerçek boyu
  const px = xm * 0.71, py = H * 0.4, pw = W * 0.21, ph = H * 0.3, cx = px + pw * 0.45, cy = py + ph * 0.5, L = sc.parts.slice(0, 44), M = Math.max(1, ...L.map((x) => Math.max(...(x.size || [1])))); g.fillStyle = "rgba(20,74,112,.6)"; g.fillRect(px, py, pw, ph); g.fillStyle = "rgba(190,206,214,.85)"; g.fillRect(px, py - 7 * S, pw, 7 * S); say(g, "RENK DAĞILIMI", px + 6 * S, py - S, 7.6 * S, "#13212a", { w: 700 });
  L.forEach((x, i) => { const a = (i / L.length) * TAU + T * 0.04, len = (0.42 + 0.58 * (Math.max(...(x.size || [1])) / M)) * ph * 0.62, r0 = ph * 0.15, c = tint(b, x); g.strokeStyle = c; g.lineWidth = (i % 5 === 0 ? 4 : 2) * S; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.quadraticCurveTo(cx + Math.cos(a + 0.1) * len * 0.6, cy + Math.sin(a + 0.1) * len * 0.6, cx + Math.cos(a) * len, cy + Math.sin(a) * len); g.stroke(); }); colorWheel(g, cx, cy, ph * 0.145, dpr, list[0]?.rgb || null, T * 0.1);
  // sağ üst: beyaz çerçeveli büyük resim
  const rx = xm + W * 0.036, rw = W - rx, pic = (x, y, w, h, i, only, yaw, pitch, round = true, back = "#05080c") => { x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h); g.fillStyle = back; g.fillRect(x, y, w, h); const c = b.thumb(`${id}|boya${i}|${sk}`, w, h, (z) => { if (!id.endsWith("|" + b.key)) return false; const t = only ? subScene(sc, only) : sc; if (!t) return; const m = Math.round(Math.min(w, h) * 0.08), k = { yaw, pitch, fov: 20, t: t.center(0) }; Object.assign(k, fitCam(t, k, w, h, [m, m, w - m * 2, h - m * 2])); b.paint(z, w, h, k, { sc: t, mode: "real", dpr, spin: 0, wire: only ? 0 : 1, paint: b.skin(1e9) }); }); if (c) { g.drawImage(c, x, y); (b.picImg ||= {})[i] = c; } else if (b.picImg?.[i]?.width === w) g.drawImage(b.picImg[i], x, y); if (round) { g.strokeStyle = "rgba(240,248,250,.95)"; g.lineWidth = 2.2 * S; g.beginPath(); g.roundRect?.(x, y, w, h, 7 * S); g.stroke(); } };
  q = g.createLinearGradient(0, 0, 0, H * 0.42); q.addColorStop(0, "#276f7c"); q.addColorStop(0.08, "#4a565d"); q.addColorStop(0.24, "#12181d"); q.addColorStop(1, "#070c11"); g.fillStyle = q; g.fillRect(rx, 0, rw, H * 0.46); tile(g, rx + rw * 0.05, H * 0.005, rw * 0.055, H * 0.08, dpr, 0.6); g.save(); g.beginPath(); g.rect(rx, H * 0.385, rw, H * 0.08); g.clip(); g.fillStyle = "#1d6f7c"; g.beginPath(); g.moveTo(rx + rw * 0.1, H * 0.46); g.lineTo(rx + rw * 0.26, H * 0.385); g.lineTo(rx + rw * 0.42, H * 0.385); g.lineTo(rx + rw * 0.26, H * 0.46); g.fill(); g.restore(); pic(rx + rw * 0.18, H * 0.045, rw * 0.72, H * 0.33, 0, null, 1.1, 0.24); g.strokeStyle = "rgba(230,244,248,.6)"; g.lineWidth = 1.4 * dpr; for (const [a, c] of [[0.12, 0.18], [0.76, 0.84]]) { g.beginPath(); g.moveTo(rx + rw * a, 0); g.lineTo(rx + rw * c, H * 0.045); g.stroke(); }
  g.fillStyle = "#e6eff2"; g.fillRect(rx + rw * 0.06, H * 0.472, rw * 0.25, 9 * S); g.fillRect(rx + rw * 0.72, H * 0.472, rw * 0.2, 9 * S); g.fillStyle = "rgba(230,244,248,.6)"; g.fillRect(rx, H * 0.466, rw, dpr); say(g, up(b.skinName()), rx + rw * 0.9, H * 0.41, 13 * S, "#eaf6f8", { a: "right", w: 700, max: rw * 0.4 }); say(g, "Yalnız ekrandaki önizleme boyandı", rx + rw * 0.9, H * 0.427, 9.6 * S, "rgba(170,204,216,.95)", { a: "right", w: 500 });
  // sağ alt: küçük resimler ve iki çark
  const y2 = H * 0.515, h2 = H * 0.44; g.fillStyle = "#0f3f5c"; g.fillRect(rx, y2, rw, h2); const BP = b.bigParts(4); pic(rx + rw * 0.005, y2 + h2 * 0.03, rw * 0.32, h2 * 0.42, 1, null, 0, 0.05, false); pic(rx + rw * 0.33, y2 + h2 * 0.03, rw * 0.5, h2 * 0.42, 2, BP[0] || null, 0.7, 0.4, false, "#1a4e6c"); pic(rx + rw * 0.17, y2 + h2 * 0.53, rw * 0.36, h2 * 0.38, 3, BP[1] || null, 2.2, 0.3, true, "#11506c"); pic(rx + rw * 0.84, y2 + h2 * 0.25, rw * 0.15, h2 * 0.6, 4, null, 2.4, 0.1, false); colorWheel(g, rx + rw * 0.63, y2 + h2 * 0.76, h2 * 0.115, dpr, list[0]?.rgb || null); colorWheel(g, rx + rw * 0.76, y2 + h2 * 0.76, h2 * 0.115, dpr, list[1]?.rgb || null, 1);
  g.fillStyle = "rgba(4,12,20,.8)"; g.fillRect(rx + rw * 0.01, y2 + h2 * 0.53, rw * 0.13, h2 * 0.38); list.slice(0, 5).forEach((c, i) => { g.fillStyle = cssOf(c.rgb); g.fillRect(rx + rw * 0.02, y2 + h2 * 0.57 + i * 19 * S, 13 * S, 13 * S); say(g, c.name, rx + rw * 0.02 + 18 * S, y2 + h2 * 0.57 + i * 19 * S + 10.6 * S, 10.6 * S, "#eaf4f6", { max: rw * 0.09 }); }); if (coat && !coat.full) say(g, "+ GERÇEK RENK", rx + rw * 0.02, y2 + h2 * 0.57 + list.length * 19 * S + 10 * S, 9 * S, "rgba(170,204,216,.95)", { max: rw * 0.12 });
  g.strokeStyle = "rgba(226,242,248,.85)"; g.lineWidth = 1.5 * dpr; g.strokeRect(rx + dpr, y2, rw - 2 * dpr, h2); g.fillStyle = "#e6eff2"; g.fillRect(rx + rw * 0.05, H * 0.968, rw * 0.46, 8 * S); g.fillRect(rx + rw * 0.68, H * 0.968, rw * 0.12, 8 * S); g.fillStyle = "rgba(110,140,154,.8)"; g.fillRect(rx + rw * 0.51, H * 0.968, rw * 0.17, 8 * S); g.fillRect(rx + rw * 0.8, H * 0.968, rw * 0.15, 8 * S);
}
