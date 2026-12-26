// Jarvis OS çizim motoru: film monitörlerindeki gibi ince çizgili teknik resimler (kask, zırh, motor…).
// Şekiller SVG yolu ya da nokta listesidir; ayna, içe kaydırılmış ikinci kontur, malzeme ve derinlik katmanı alır.
// - "grow" ile çizgiler kendini çizer; bitince her katman tek seferlik tuvalde saklanır (karede yalnız drawImage).
// - metal(): aynı panelleri altın/kırmızı/çelik dolgu ile boyar (tel kafes → render geçişi için).
// DOM'suz saf işlevler (flatten, inset, plan…) Node testlerinde de çalışır.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const COND = '"Bahnschrift SemiCondensed","Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow","Liberation Sans Narrow",sans-serif';
export const MONO = "ui-monospace,'Cascadia Mono',Consolas,'DejaVu Sans Mono',monospace";
/** Filmden ölçülen palet (tuval çizimleri için "r,g,b"). */
export const INK = { line: "188,205,206", teal: "117,164,173", bright: "225,237,245", petrol: "41,100,118", blue: "18,45,64", block: "49,112,129", band: "62,82,83", gold: "240,190,96", red: "214,66,52", ok: "134,214,176" };

/** Küçük, tohumlu rastgele sayı üreteci (aynı tohum: aynı çizim). */
export function rng(seed = 7) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------- geometri
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, Q: 4 };

/** SVG yol metni → [{ p: [x0, y0, x1, y1…], closed }]. M L H V C Q Z (mutlak ve göreli). */
export function flatten(d, step = 5) {
  const out = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0;
  const to = (nx, ny) => { cur.p.push(nx, ny); x = nx; y = ny; };
  const bez = (q) => {
    let L = 0;
    for (let i = 2; i < q.length; i += 2) L += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
    const n = clamp(Math.ceil(L / step), 4, 30);
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const w = q.length === 8 ? [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] : [u * u, 2 * u * t, t * t];
      let nx = 0, ny = 0;
      w.forEach((k, j) => { nx += k * q[j * 2]; ny += k * q[j * 2 + 1]; });
      to(nx, ny);
    }
  };
  for (const m of String(d).matchAll(/([MLHVCQZ])([^MLHVCQZ]*)/gi)) {
    let c = m[1].toUpperCase();
    const rel = c !== m[1], a = (m[2].match(/[-+]?(?:\d*\.\d+|\d+)/g) || []).map(Number);
    if (c === "Z") { if (cur) { cur.closed = true; x = sx; y = sy; } continue; }
    for (let i = 0; i + ARGS[c] <= a.length; i += ARGS[c]) {
      const v = a.slice(i, i + ARGS[c]), bx = rel ? x : 0, by = rel ? y : 0;
      if (c === "M") { x = sx = v[0] + bx; y = sy = v[1] + by; cur = { p: [x, y], closed: false }; out.push(cur); c = "L"; continue; }
      if (c === "L") to(v[0] + bx, v[1] + by);
      else if (c === "H") to(v[0] + bx, y);
      else if (c === "V") to(x, v[0] + by);
      else bez([x, y, ...v.map((n, k) => n + (k % 2 ? by : bx))]);
    }
  }
  return out;
}

export const circle = (cx, cy, r, n = 0) => {
  const k = n || clamp(Math.round(r * 1.6), 10, 72), p = [];
  for (let i = 0; i < k; i++) p.push(cx + Math.cos((i / k) * TAU) * r, cy + Math.sin((i / k) * TAU) * r);
  return p;
};
/** Yay (derece). */
export const arc = (cx, cy, r, a0, a1, n = 0) => {
  const k = n || clamp(Math.round((Math.abs(a1 - a0) / 360) * r * 1.8), 3, 72), p = [];
  for (let i = 0; i <= k; i++) { const a = ((a0 + ((a1 - a0) * i) / k) * Math.PI) / 180; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return p;
};
/** Halka dilimi (derece): r0-r1 arası kapalı parça. */
export const wedge = (cx, cy, r0, r1, a0, a1) => {
  const b = arc(cx, cy, r0, a1, a0), out = arc(cx, cy, r1, a0, a1);
  return out.concat(b);
};
export const length = (p, closed) => {
  let L = 0;
  for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  if (closed && p.length > 4) L += Math.hypot(p[0] - p[p.length - 2], p[1] - p[p.length - 1]);
  return L;
};
const flip = (p) => p.map((v, i) => (i % 2 ? v : -v));
const reversed = (p) => { const o = []; for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]); return o; };

/** Kapalı çokgeni d kadar içe kaydırır (ikinci kontur). Yön (saat yönü ya da tersi) fark etmez. */
export function inset(p, d) {
  const q = [];
  for (let i = 0; i < p.length; i += 2) {
    const n = q.length;
    if (n && Math.hypot(p[i] - q[n - 2], p[i + 1] - q[n - 1]) < 0.02) continue;
    q.push(p[i], p[i + 1]);
  }
  if (q.length > 4 && Math.hypot(q[0] - q[q.length - 2], q[1] - q[q.length - 1]) < 0.02) q.length -= 2;
  const n = q.length / 2, out = [];
  let A = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += q[i * 2] * q[j * 2 + 1] - q[j * 2] * q[i * 2 + 1]; }
  const s = A > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n;
    const e1x = q[i * 2] - q[a * 2], e1y = q[i * 2 + 1] - q[a * 2 + 1], e2x = q[b * 2] - q[i * 2], e2y = q[b * 2 + 1] - q[i * 2 + 1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    const n1x = (-e1y / l1) * s, n1y = (e1x / l1) * s, n2x = (-e2y / l2) * s, n2y = (e2x / l2) * s;
    let bx = n1x + n2x, by = n1y + n2y;
    const bl = Math.hypot(bx, by) || 1;
    bx /= bl; by /= bl;
    const k = d / Math.max(0.45, bx * n1x + by * n1y);
    out.push(q[i * 2] + bx * k, q[i * 2 + 1] + by * k);
  }
  return out;
}

const place = (p, t) => {
  if (!t) return p;
  const [deg = 0, px = 0, py = 0, dx = 0, dy = 0, k = 1] = t, c = Math.cos((deg * Math.PI) / 180) * k, s = Math.sin((deg * Math.PI) / 180) * k, o = [];
  for (let i = 0; i < p.length; i += 2) { const x = p[i] - px, y = p[i + 1] - py; o.push(px + x * c - y * s + dx, py + x * s + y * c + dy); }
  return o;
};

/**
 * Çizim planı. Şekil alanları:
 *  d: SVG yolu | p: nokta listesi (c: kapalı mı) · m: aynala (iki ayrı parça) · j: ayna ile birleştir (tek simetrik parça)
 *  w: çizgi ağırlığı 0-2 · o: saydamlık · i: iç kontur mesafesi (sayı ya da dizi) · k: malzeme (gold/red/steel/dark/glow)
 *  z: derinlik katmanı 0-2 · t: [dönüş°, px, py, dx, dy, ölçek] · g: grup adı
 */
export function plan(shapes) {
  const lines = [], fills = [];
  const add = (p, closed, s, w, o) => lines.push({ p, closed, w, o, z: s.z || 0, g: s.g || "", len: length(p, closed) });
  for (const s of shapes) {
    const parts = s.p ? [{ p: s.p, closed: s.c !== false }] : flatten(s.d);
    for (const part of parts) {
      let vs;
      if (s.j) vs = [{ p: part.p.concat(reversed(flip(part.p))), closed: true }];
      else vs = s.m ? [part, { p: flip(part.p), closed: part.closed }] : [part];
      for (const v of vs) {
        // aynalı parçada dönüşüm de aynalanır: önce sağ taraf dönüştürülür, sonra çevrilir
        const right = v === part || !s.t;
        const p = right ? place(v.p, s.t) : flip(place(flip(v.p), s.t));
        if (s.k) fills.push({ p, k: s.k, z: s.z || 0, g: s.g || "" });
        if (s.w !== null) add(p, v.closed, s, s.w ?? 1, s.o ?? 1);
        if (v.closed) for (const d of [].concat(s.i || [])) add(inset(p, d), true, s, 0, (s.o ?? 1) * 0.55);
      }
    }
  }
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of lines) for (let i = 0; i < l.p.length; i += 2) {
    box[0] = Math.min(box[0], l.p[i]); box[1] = Math.min(box[1], l.p[i + 1]); box[2] = Math.max(box[2], l.p[i]); box[3] = Math.max(box[3], l.p[i + 1]);
  }
  // çizilme sırası: yukarıdan aşağı, merkezden dışa (animasyonda "tarayarak" belirir)
  const h = box[3] - box[1] || 1, w = box[2] - box[0] || 1, mx = (box[0] + box[2]) / 2;
  for (const l of lines) {
    let cx = 0, cy = 0; const n = l.p.length / 2;
    for (let i = 0; i < l.p.length; i += 2) { cx += l.p[i] / n; cy += l.p[i + 1] / n; }
    l.at = clamp(((cy - box[1]) / h) * 0.7 + (Math.abs(cx - mx) / w) * 0.4 + (l.w === 0 ? 0.12 : 0), 0, 1);
  }
  return { lines, fills, box, zs: [...new Set(lines.map((l) => l.z))].sort() };
}

/** Yalnız istenen gruplar (parça listesi için). */
export function pick(pl, names) {
  const set = new Set([].concat(names)), lines = pl.lines.filter((l) => set.has(l.g)), fills = pl.fills.filter((l) => set.has(l.g));
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of lines) for (let i = 0; i < l.p.length; i += 2) { box[0] = Math.min(box[0], l.p[i]); box[1] = Math.min(box[1], l.p[i + 1]); box[2] = Math.max(box[2], l.p[i]); box[3] = Math.max(box[3], l.p[i + 1]); }
  return { lines, fills, box, zs: [...new Set(lines.map((l) => l.z))].sort() };
}

/** Çizginin f oranındaki noktası (üzerinde gezen beyaz noktalar için). */
export function pointAt(l, f) {
  let want = clamp(f, 0, 1) * l.len;
  const p = l.p, n = p.length;
  for (let i = 0; i < n; i += 2) {
    const j = i + 2 < n ? i + 2 : l.closed ? 0 : -1;
    if (j < 0) break;
    const d = Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]);
    if (want <= d) { const t = d ? want / d : 0; return [lerp(p[i], p[j], t), lerp(p[i + 1], p[j + 1], t)]; }
    want -= d;
  }
  return l.closed ? [p[0], p[1]] : [p[n - 2], p[n - 1]];
}

/** Planı kutuya sığdıran ölçek ve kaydırma: [ölçek, x, y]. */
export function fitBox(box, x, y, w, h, pad = 0) {
  const s = Math.max(0.0001, Math.min((w - pad * 2) / Math.max(1, box[2] - box[0]), (h - pad * 2) / Math.max(1, box[3] - box[1])));
  return [s, x + w / 2 - ((box[0] + box[2]) / 2) * s, y + h / 2 - ((box[1] + box[3]) / 2) * s];
}

// ------------------------------------------------------------------ boyama
const trace = (g, l) => { const p = l.p; g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); if (l.closed) g.closePath(); };
const WEIGHT = [0.62, 1, 1.7];

/** Çizgileri çizer. grow < 1 ise çizgiler sırayla, uçtan uca belirir. at: [ölçek, x, y]. */
export function strokePlan(g, pl, at, { grow = 1, color = INK.line, alpha = 1, lw = 1, z = null, head = true } = {}) {
  const [s, ox, oy] = at, heads = [];
  g.save();
  g.translate(ox, oy); g.scale(s, s);
  g.lineJoin = "round"; g.lineCap = "round";
  if (grow >= 1) {
    const by = new Map();
    for (const l of pl.lines) { if (z !== null && l.z !== z) continue; const k = l.w + "|" + l.o.toFixed(2); if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
    for (const list of by.values()) {
      g.beginPath();
      for (const l of list) trace(g, l);
      g.strokeStyle = `rgba(${color},${(alpha * list[0].o).toFixed(3)})`; g.lineWidth = (lw * WEIGHT[list[0].w]) / s; g.stroke();
    }
  } else {
    for (const l of pl.lines) {
      if (z !== null && l.z !== z) continue;
      const f = clamp((grow * 1.4 - l.at) / 0.4, 0, 1);
      if (f <= 0) continue;
      g.strokeStyle = `rgba(${color},${(alpha * l.o).toFixed(3)})`; g.lineWidth = (lw * WEIGHT[l.w]) / s;
      if (f < 1) { g.setLineDash([l.len * f, l.len]); if (head && l.w > 0 && heads.length < 40) heads.push(pointAt(l, f)); }
      g.beginPath(); trace(g, l); g.stroke();
      if (f < 1) g.setLineDash([]);
    }
    g.fillStyle = "rgba(255,255,255,.95)";
    const r = 1.7 / s;
    for (const [x, y] of heads) g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.restore();
}

const METAL = {
  gold: ["#2b1b06", "#8a5d16", "#d79f3c", "#fff1bf", "#c78f2e", "#5e3d0e"],
  red: ["#1a0506", "#5c0f12", "#a8231f", "#f58c6c", "#8b1719", "#290708"],
  steel: ["#0c1114", "#2c383e", "#70828a", "#dfeaee", "#516068", "#141b1f"],
  dark: ["#05080a", "#0f171b", "#1b272d", "#3a4a52", "#141d22", "#06090b"],
};

/** Panelleri metal gibi boyar (tuval: ayrı bir katman olmalı; "source-atop" kullanır). */
export function metal(g, pl, at, W, H) {
  const [s, ox, oy] = at;
  g.save(); g.clearRect(0, 0, W, H);
  g.translate(ox, oy); g.scale(s, s); g.lineJoin = "round";
  const [bx0, by0, bx1, by1] = pl.box, bw = bx1 - bx0, bh = by1 - by0;
  for (const f of [...pl.fills].sort((a, b) => a.z - b.z)) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < f.p.length; i += 2) { x0 = Math.min(x0, f.p[i]); x1 = Math.max(x1, f.p[i]); y0 = Math.min(y0, f.p[i + 1]); y1 = Math.max(y1, f.p[i + 1]); }
    const stops = METAL[f.k];
    g.beginPath(); trace(g, { p: f.p, closed: true });
    if (!stops) { g.fillStyle = f.k === "glow" ? "#dff8ff" : f.k; g.fill(); continue; }
    // ışık sol üstten: panelin gövdedeki yerine göre parlama bandı kayar
    const u = ((x0 + x1) / 2 - bx0) / bw, v = ((y0 + y1) / 2 - by0) / bh, shift = clamp(0.36 + (u - 0.36) * 0.5 + (v - 0.4) * 0.22, 0.16, 0.8);
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    [0, shift * 0.45, shift * 0.8, shift, Math.min(0.97, shift + 0.16), 1].forEach((q, i) => gr.addColorStop(clamp(q, 0, 1), stops[i]));
    g.fillStyle = gr; g.fill();
    g.strokeStyle = "rgba(0,0,0,.72)"; g.lineWidth = 1.5; g.stroke();
    g.save(); g.clip(); g.translate(0.9, 0.9); g.strokeStyle = "rgba(255,250,228,.42)"; g.lineWidth = 0.8; g.beginPath(); trace(g, { p: f.p, closed: true }); g.stroke(); g.restore();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = "source-atop";
  const cx = ox + ((bx0 + bx1) / 2) * s, cy = oy + ((by0 + by1) / 2) * s, R = Math.max(bw, bh) * s * 0.62;
  const li = g.createRadialGradient(cx - R * 0.38, cy - R * 0.5, 0, cx - R * 0.1, cy - R * 0.1, R * 1.05);
  li.addColorStop(0, "rgba(255,250,232,.30)"); li.addColorStop(0.35, "rgba(255,250,232,.04)"); li.addColorStop(0.7, "rgba(0,0,0,.28)"); li.addColorStop(1, "rgba(0,0,0,.66)");
  g.fillStyle = li; g.fillRect(0, 0, W, H);
  g.restore();
}

/** Önbellekli katman: anahtar değişmedikçe yeniden çizilmez. */
export function layer() {
  let c = null, key = "";
  return (k, W, H, draw) => {
    if (k !== key || !c) {
      c = c || document.createElement("canvas");
      c.width = Math.max(1, W); c.height = Math.max(1, H); key = k;
      draw(c.getContext("2d"));
    }
    return c;
  };
}

// ----------------------------------------------------- ortak film ayrıntıları
/** ⊙ işareti. */
export function eyeMark(g, x, y, r, dpr, a = 0.95) {
  g.strokeStyle = `rgba(235,245,248,${a})`; g.lineWidth = r * 0.55;
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
  g.fillStyle = `rgba(235,245,248,${a})`; g.beginPath(); g.arc(x, y, Math.max(dpr * 0.7, r * 0.22), 0, TAU); g.fill();
}

/** Beyaz noktalı etiket: nokta → kırık çizgi → iki satır yazı. side: -1 sol, 1 sağ. Yazı film gibi küçük ve büyük harf. */
export function callout(g, { x, y, tx, ty, code, text, side = 1, dpr = 1, on = true, a = 1, fs = 9 }) {
  g.save(); g.globalAlpha = a;
  g.strokeStyle = `rgba(${INK.bright},${on ? 0.6 : 0.3})`; g.lineWidth = dpr * 0.9;
  g.beginPath(); g.moveTo(x, y); g.lineTo(tx - side * 12 * dpr, ty); g.lineTo(tx - side * 3 * dpr, ty); g.stroke();
  g.fillStyle = on ? "#fff" : `rgba(${INK.teal},.8)`;
  g.beginPath(); g.arc(x, y, (on ? 3.6 : 2.4) * dpr, 0, TAU); g.fill();
  g.textAlign = side > 0 ? "left" : "right"; g.textBaseline = "alphabetic";
  g.font = `600 ${Math.round(fs * dpr)}px ${COND}`; g.fillStyle = `rgba(${INK.teal},.95)`;
  g.fillText(code, tx, ty - 2 * dpr);
  g.font = `700 ${Math.round((fs + 1.5) * dpr)}px ${COND}`; g.fillStyle = on ? "rgba(240,247,250,.96)" : `rgba(${INK.line},.6)`;
  g.fillText(text, tx, ty + (fs + 1.5) * dpr);
  g.restore();
}

/** Dikey cetvel: beyaz çizgi, çentikler, sayılar (hi → lo). */
export function ruler(g, x, y0, y1, dpr, { hi = 275, lo = 0, step = 5, side = -1, mark = null, unit = "" } = {}) {
  const n = Math.round((hi - lo) / step), Y = (v) => y0 + ((hi - v) / (hi - lo)) * (y1 - y0);
  g.strokeStyle = "rgba(200,208,216,.75)"; g.lineWidth = 1.4 * dpr;
  g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
  g.lineWidth = dpr; g.strokeStyle = "rgba(160,170,180,.55)"; g.fillStyle = "rgba(190,202,210,.8)";
  g.font = `${Math.round(8.5 * dpr)}px ${COND}`; g.textBaseline = "middle"; g.textAlign = side < 0 ? "right" : "left";
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const v = hi - i * step, big = v % (step * 5) === 0, y = Y(v), l = (big ? 9 : 4) * dpr;
    g.moveTo(x, y); g.lineTo(x + side * l, y);
    if (big && i % 10 === 0) g.fillText(String(v), x + side * 13 * dpr, y);
  }
  g.stroke();
  if (Number.isFinite(mark)) {
    const y = Y(clamp(mark, lo, hi));
    g.fillStyle = "#fff"; g.beginPath(); g.moveTo(x + 2 * dpr, y); g.lineTo(x + 9 * dpr, y - 4 * dpr); g.lineTo(x + 9 * dpr, y + 4 * dpr); g.closePath(); g.fill();
    g.textAlign = "left"; g.font = `700 ${Math.round(9.5 * dpr)}px ${COND}`; if (unit !== null) g.fillText(Math.round(mark) + unit, x + 12 * dpr, y);
  }
  g.textBaseline = "alphabetic"; g.textAlign = "left";
}

/** Alt çubuk: küçük koyu etiket kutusu + beyaz bölüm (filmdeki pencere altları). f: 0-1 ya da null (belirsiz, kayan). */
export function segBar(g, x, y, w, h, f, time, { label = "", dpr = 1, color = "236,244,247", back = "24,58,78" } = {}) {
  const lw = label ? Math.min(w * 0.36, 74 * dpr) : 0;
  if (lw) {
    g.fillStyle = "rgba(9,22,30,.95)"; g.fillRect(x, y, lw, h); g.strokeStyle = `rgba(${INK.teal},.35)`; g.lineWidth = dpr; g.strokeRect(x + 0.5, y + 0.5, lw, h - 1);
    g.fillStyle = "rgba(190,210,216,.8)"; g.font = `600 ${Math.round(Math.min(8 * dpr, h * 0.95))}px ${COND}`; g.textBaseline = "middle"; g.textAlign = "left";
    g.fillText(label, x + 4 * dpr, y + h / 2 + 0.5 * dpr); g.textBaseline = "alphabetic";
  }
  const bx = x + lw + (lw ? 3 * dpr : 0), bw = Math.max(0, w - lw - (lw ? 3 * dpr : 0));
  g.fillStyle = `rgba(${back},.95)`; g.fillRect(bx, y, bw, h);
  g.fillStyle = `rgba(${color},.95)`;
  if (f === null) { const u = (Math.sin(time * 0.7) * 0.5 + 0.5) * 0.62; g.fillRect(bx + bw * u, y, bw * 0.38, h); }
  else g.fillRect(bx, y, bw * clamp(f, 0, 1), h);
}

/** Gri-yeşil bilgi bandı: "Biçim: Çizgi" gibi satırlar. rows: [[ad, değer]…] */
export function infoBand(g, x, y, w, h, rows, dpr, { color = INK.band, alpha = 0.82, align = 0.46 } = {}) {
  g.fillStyle = `rgba(${color},${alpha})`; g.fillRect(x, y, w, h);
  const fs = clamp(Math.round(h / (rows.length * 1.45 + 0.8)), 7 * dpr, 11 * dpr), mid = x + w * align;
  g.textBaseline = "middle"; g.font = `600 ${fs}px ${COND}`;
  rows.forEach(([k, v], i) => {
    const ty = y + h * ((i + 0.75) / (rows.length + 0.5));
    g.textAlign = "right"; g.fillStyle = "rgba(222,234,232,.92)"; g.fillText(k + ":", mid - 3 * dpr, ty);
    g.textAlign = "left"; g.fillStyle = "#fff"; g.fillText(String(v), mid + 3 * dpr, ty, w * (1 - align) - 10 * dpr);
  });
  g.textAlign = "left"; g.textBaseline = "alphabetic";
}
