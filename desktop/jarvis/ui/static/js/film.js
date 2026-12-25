// "Atölye" görünümü: renkli parçacık küre (ses tepkili), mavi şema çizimi (ölçü etiketli), konuşulan komutun
// büyük harflerle yazıldığı komut bandı. Hepsi özgün çizimdir; tuval (canvas) üzerinde üretilir.

import { animate, canvasFitter, onPerf } from "./perf.js";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------ renkli küre
const SPEED = { idle: 0.16, listening: 0.32, thinking: 0.95, acting: 0.6, speaking: 0.42, offline: 0.03, error: 0.03 };

/** Ses ve duruma tepki veren renkli parçacık küre. buildCore ile aynı arayüz: setLevel, setMode, stop.
 *  Hız için: parçacıklar renk kovalarına ayrılır (kare başına ≤120 renk), tuval boyutu ResizeObserver ile,
 *  çizim ortak zamanlayıcıda (kare sınırı + görünmezken durur), parçacık sayısı kalite düzeyine göre. */
const HB = 24, DB = 5;
export function spectralSphere(canvas, { compact = false } = {}) {
  const fit = canvasFitter(canvas);
  let pts = [];
  const build = (frac) => {
    const N = Math.max(160, Math.round((compact ? 700 : 1440) * frac));
    if (pts.length === N) return;
    pts = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - ((i + 0.5) / N) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963, x = Math.cos(th) * r, z = Math.sin(th) * r;
      // tayf: kürenin bir yanı mavi-mor, öbür yanı yeşil-sarı-kırmızı (renk kovası sabit)
      const hb = Math.min(HB - 1, Math.floor(clamp((x * 0.55 + y * 0.65 + z * 0.2 + 1.2) / 2.4, 0, 1) * HB));
      pts.push({ x, y, z, seed: Math.random(), hb });
    }
  };
  const off = onPerf((lv, p) => build(p.particles));
  const buckets = Array.from({ length: HB * DB }, () => []);
  let level = 0, target = 0, mode = "idle", t = 0, rot = 0, speed = 0.16, hueShift = 0;
  function frame(now, dt) {
    t += dt;
    let synth = 0;
    if (mode === "thinking") synth = 0.28 + 0.14 * Math.sin(t * 6);
    else if (mode === "acting") synth = 0.35 + 0.2 * Math.sin(t * 9);
    else if (mode === "speaking") synth = 0.3 + 0.35 * Math.abs(Math.sin(t * 7) * Math.sin(t * 2.3));
    else if (mode === "listening") synth = 0.14;
    const k = Math.min(1, dt * 10);
    level += (Math.max(target, synth) - level) * k;
    target *= Math.pow(0.9, dt * 60);
    speed += ((SPEED[mode] ?? 0.16) - speed) * dt * 2;
    rot += dt * speed;
    hueShift += ((mode === "acting" ? 1 : 0) - hueShift) * dt * 2;

    const { g, W, H, dpr } = fit();
    g.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.34;
    const gray = mode === "offline" || mode === "error";
    const halo = g.createRadialGradient(cx, cy, R * 0.15, cx, cy, R * 1.55);
    halo.addColorStop(0, gray ? "rgba(90,90,90,.10)" : `rgba(70,150,210,${(0.1 + level * 0.12).toFixed(3)})`);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = halo; g.fillRect(0, 0, W, H);

    // ölçek halkası (tek yol)
    g.strokeStyle = gray ? "rgba(140,150,155,.25)" : "rgba(120,200,230,.28)"; g.lineWidth = dpr;
    g.beginPath(); g.arc(cx, cy, R * 1.32, 0, TAU);
    for (let q = 0; q < 120; q++) {
      const a = (q / 120) * TAU + rot * 0.3, l = (q % 10 === 0 ? 7 : 3) * dpr, ca = Math.cos(a), sa = Math.sin(a);
      g.moveTo(cx + ca * R * 1.32, cy + sa * R * 1.32); g.lineTo(cx + ca * (R * 1.32 + l), cy + sa * (R * 1.32 + l));
    }
    g.stroke();

    const tilt = 0.42, ct = Math.cos(tilt), st = Math.sin(tilt), cr = Math.cos(rot), sr = Math.sin(rot);
    for (const bk of buckets) bk.length = 0;
    const lv = level * 0.24, t31 = t * 3.1, t24 = t * 2.4, t5 = t * 5;
    for (const p of pts) {
      const x1 = p.x * cr + p.z * sr, z1 = -p.x * sr + p.z * cr;
      const y1 = p.y * ct - z1 * st, z2 = p.y * st + z1 * ct;
      const n = Math.sin(p.seed * 40 + t31) * 0.5 + Math.sin(p.x * 6 + p.y * 4 + t24) * 0.5;
      const rr = R * (1 + lv * n + 0.012 * Math.sin(p.seed * 90 + t5));
      const depth = (z2 + 1) / 2;
      const db = Math.min(DB - 1, (depth * DB) | 0);
      const s = (compact ? 0.9 + depth * 2.1 : 1.1 + depth * 2.3) * dpr;
      buckets[p.hb * DB + db].push(cx + x1 * rr - s / 2, cy + y1 * rr - s / 2, s);
    }
    g.globalCompositeOperation = "lighter";
    const sat = (80 + level * 20) | 0;
    for (let hb = 0; hb < HB; hb++) {
      let hue = 250 - ((hb + 0.5) / HB) * 250;
      hue = hue * (1 - hueShift * 0.65) + 38 * hueShift * 0.65;
      for (let db = 0; db < DB; db++) {
        const bk = buckets[hb * DB + db];
        if (!bk.length) continue;
        const depth = (db + 0.5) / DB, a = (0.22 + 0.78 * depth) * (gray ? 0.45 : 0.95);
        g.fillStyle = gray ? `rgba(160,170,175,${a.toFixed(2)})` : `hsla(${hue | 0},${sat}%,${50 + depth * 14 | 0}%,${a.toFixed(2)})`;
        g.beginPath();
        for (let i = 0; i < bk.length; i += 3) g.rect(bk[i], bk[i + 1], bk[i + 2], bk[i + 2]);
        g.fill();
      }
    }
    g.globalCompositeOperation = "source-over";
    // tel kafes: ekvator ve iki boylam
    g.strokeStyle = gray ? "rgba(150,150,150,.12)" : "rgba(150,220,245,.14)";
    g.beginPath(); g.ellipse(cx, cy, R, R * st, 0, 0, TAU);
    for (const o of [0, Math.PI / 2]) { const w = Math.abs(Math.cos(rot + o)) * R; g.moveTo(cx + w, cy); g.ellipse(cx, cy, w, R, 0, 0, TAU); }
    g.stroke();
  }
  const loop = animate(frame, { fps: 30, el: canvas });
  return {
    setLevel(v) { target = Math.max(target, clamp(v, 0, 1)); },
    setMode(m) { mode = m; },
    stop() { loop.stop(); off(); },
  };
}

// --------------------------------------------------------- şema çizimi
// Tasarım alanı 400x260; çizim tuvale ölçeklenir.
const DRONE = {
  title: "JRV-07 · KEŞİF DRONU",
  callouts: [
    { x: 112, y: 64, tx: 18, ty: 24, code: "RT-01", text: "ROTOR ÖN SOL" },
    { x: 288, y: 196, tx: 300, ty: 246, code: "RT-04", text: "ROTOR ARKA SAĞ" },
    { x: 160, y: 104, tx: 18, ty: 118, code: "ESC-02", text: "HIZ SÜRÜCÜ" },
    { x: 200, y: 130, tx: 228, ty: 112, code: "IMU-9", text: "ATALET ÖLÇER" },
    { x: 200, y: 96, tx: 150, ty: 20, code: "CAM-1", text: "GÖRÜŞ MODÜLÜ" },
    { x: 214, y: 156, tx: 18, ty: 222, code: "BAT-3S", text: "2200 mAh HÜCRE" },
  ],
};

/** Mavi şema penceresi: ölçü cetveli, etiketli noktalar, küçük önizleme, sayı tablosu, tarama çizgisi. */
export function blueprint(canvas) {
  let spec = DRONE, t = 0, spin = 0, busy = 0, mode = "idle";
  const fit = canvasFitter(canvas);
  let layer = null, layerKey = "";   // ızgara + cetvel: yalnız boyut değişince çizilir
  const nums = Array.from({ length: 12 }, () => (Math.random() * 900) | 0);

  function drawDrone(g, s, ox, oy) {
    const L = (x1, y1, x2, y2) => { g.moveTo(ox + x1 * s, oy + y1 * s); g.lineTo(ox + x2 * s, oy + y2 * s); };
    const C = (x, y, r) => { g.moveTo(ox + (x + r) * s, oy + y * s); g.arc(ox + x * s, oy + y * s, r * s, 0, TAU); };
    g.beginPath();
    const rotors = [[112, 64], [288, 64], [112, 196], [288, 196]];
    // kollar (çift çizgi)
    for (const [x, y] of rotors) {
      const a = Math.atan2(y - 130, x - 200), nx = -Math.sin(a) * 4, ny = Math.cos(a) * 4;
      L(200 + nx, 130 + ny, x + nx, y + ny); L(200 - nx, 130 - ny, x - nx, y - ny);
    }
    // gövde
    g.roundRect(ox + 166 * s, oy + 102 * s, 68 * s, 56 * s, 12 * s);
    g.roundRect(ox + 178 * s, oy + 114 * s, 44 * s, 32 * s, 6 * s);
    C(200, 96, 7); C(200, 96, 3);
    L(186, 146, 214, 146); L(186, 150, 214, 150);
    // rotorlar
    rotors.forEach(([x, y], i) => {
      C(x, y, 42); C(x, y, 36); C(x, y, 6);
      const a = spin * (i % 2 ? -1 : 1) + i;
      for (const k of [0, Math.PI]) L(x + Math.cos(a + k) * 6, y + Math.sin(a + k) * 6, x + Math.cos(a + k) * 34, y + Math.sin(a + k) * 34);
    });
    // ölçü çizgisi
    L(112, 244, 288, 244); L(112, 239, 112, 249); L(288, 239, 288, 249);
    g.stroke();
  }

  function drawBoard(g, s, ox, oy, sp) {
    const R = (x, y, w, h, r = 4) => g.roundRect(ox + x * s, oy + y * s, w * s, h * s, r * s);
    g.beginPath();
    R(70, 52, 260, 160, 8);                 // kart
    R(76, 120, 34, 40, 2);                  // USB
    R(80, 176, 22, 26, 2);                  // güç girişi
    R(196, 116, 92, 30, 2);                 // işlemci
    for (let i = 0; i < 14; i++) { R(150 + i * 12, 58, 8, 8, 1); }    // dijital pinler
    for (let i = 0; i < 6; i++) { R(234 + i * 12, 196, 8, 8, 1); }    // analog pinler
    for (let i = 0; i < 6; i++) { R(150 + i * 12, 196, 8, 8, 1); }    // güç pinleri
    g.stroke();
    g.font = `${8 * s}px ui-monospace, Consolas, monospace`; g.fillStyle = "rgba(150,215,235,.7)";
    g.fillText("D13 ············ D0", 150 * s + ox, 80 * s + oy);
    g.fillText("PWR", 150 * s + ox, 192 * s + oy); g.fillText("A0 ··· A5", 234 * s + ox, 192 * s + oy);
    g.fillText(sp.board || "UNO", 212 * s + ox, 134 * s + oy);
  }

  function staticLayer(W, H, dpr) {
    const key = W + "x" + H;
    if (layer && layerKey === key) return layer;
    layer = layer || document.createElement("canvas"); layer.width = W; layer.height = H; layerKey = key;
    const g = layer.getContext("2d");
    g.clearRect(0, 0, W, H);
    const step = 14 * dpr;
    g.strokeStyle = "rgba(90,180,210,.07)"; g.lineWidth = 1; g.beginPath();
    for (let x = 0; x < W; x += step) { g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); }
    for (let y = 0; y < H; y += step) { g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); }
    g.stroke();
    const rx = W - 30 * dpr;
    g.strokeStyle = "rgba(150,210,230,.35)"; g.fillStyle = "rgba(150,210,230,.45)"; g.font = `${8 * dpr}px ui-monospace, Consolas, monospace`;
    g.beginPath(); g.moveTo(rx, 4 * dpr); g.lineTo(rx, H - 4 * dpr);
    for (let y = 8 * dpr, k = 0; y < H - 6 * dpr; y += 7 * dpr, k++) {
      const l = k % 5 === 0 ? 8 : 4;
      g.moveTo(rx, y); g.lineTo(rx - l * dpr, y);
      if (k % 10 === 0) g.fillText(String(275 - k * 5), rx + 3 * dpr, y + 3 * dpr);
    }
    g.stroke();
    return layer;
  }

  function frame(now, dt) {
    t += dt;
    busy += ((mode === "thinking" || mode === "acting" ? 1 : 0) - busy) * dt * 2;
    spin += dt * (2 + busy * 14);
    const { g, W, H, dpr } = fit();
    g.clearRect(0, 0, W, H);
    g.drawImage(staticLayer(W, H, dpr), 0, 0);
    // çizim
    const s = Math.min((W - 40 * dpr) / 400, H / 260), ox = (W - 34 * dpr - 400 * s) / 2, oy = (H - 260 * s) / 2;
    if (!(s > 0.05)) return;   // tuval henüz yerleşmedi
    g.lineWidth = Math.max(1, 1.2 * dpr);
    g.strokeStyle = "rgba(92,200,228,.85)";
    if (spec.kind === "board") drawBoard(g, s, ox, oy, spec); else drawDrone(g, s, ox, oy);
    // etiketli noktalar
    g.font = `600 ${Math.max(8, 9 * s) * (dpr > 1 ? 1 : 1)}px "Bahnschrift SemiCondensed","Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif`;
    (spec.callouts || []).forEach((c, i) => {
      const x = ox + c.x * s, y = oy + c.y * s, tx = ox + c.tx * s, ty = oy + c.ty * s;
      const blink = 0.55 + 0.45 * Math.sin(t * 2 + i * 1.7);
      g.strokeStyle = "rgba(230,245,250,.35)"; g.lineWidth = dpr;
      g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty + 4 * dpr); g.stroke();
      g.fillStyle = `rgba(240,250,255,${0.6 + blink * 0.4})`;
      g.beginPath(); g.arc(x, y, 2.6 * dpr, 0, TAU); g.fill();
      g.beginPath(); g.arc(tx - 4 * dpr, ty, 2.4 * dpr, 0, TAU); g.fill();
      g.fillStyle = c.hot ? "rgba(255,205,120,.95)" : "rgba(225,242,248,.9)";
      g.fillText(c.code, tx + 2 * dpr, ty + 3 * dpr);
      g.fillStyle = "rgba(160,205,220,.8)";
      g.fillText(c.text, tx + 2 * dpr, ty + 13 * dpr);
    });
    // küçük önizleme (sol üst)
    const pw = 62 * dpr, ph = 40 * dpr, px = 6 * dpr, py = 6 * dpr;
    g.fillStyle = "rgba(40,110,140,.35)"; g.fillRect(px, py, pw, ph);
    g.strokeStyle = "rgba(150,215,235,.5)"; g.strokeRect(px + 0.5, py + 0.5, pw, ph);
    g.strokeStyle = "rgba(150,215,235,.35)";
    for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(px + 6 * dpr, py + (8 + k * 6) * dpr); g.lineTo(px + (20 + ((k * 13 + (t * 8 | 0)) % 36)) * dpr, py + (8 + k * 6) * dpr); g.stroke(); }
    // sayı tablosu (sağ alt)
    if (W > 380 * dpr) {
      if (Math.random() < dt * 3) nums[(Math.random() * nums.length) | 0] = (Math.random() * 900) | 0;
      g.fillStyle = "rgba(150,210,230,.5)"; g.font = `${8 * dpr}px ui-monospace, Consolas, monospace`;
      nums.forEach((n, i) => g.fillText(String(n).padStart(3, " "), W - 112 * dpr + (i % 3) * 24 * dpr, H - 40 * dpr + ((i / 3) | 0) * 10 * dpr));
    }
    // tarama çizgisi
    const sx = ((t * 0.18) % 1) * W;
    const sg = g.createLinearGradient(sx - 40 * dpr, 0, sx, 0);
    sg.addColorStop(0, "rgba(92,200,228,0)"); sg.addColorStop(1, "rgba(92,200,228,.18)");
    g.fillStyle = sg; g.fillRect(sx - 40 * dpr, 0, 40 * dpr, H);
  }
  const loop = animate(frame, { fps: 30, el: canvas });
  return {
    get title() { return spec.title; },
    setMode(m) { mode = m; },
    /** Bir projeyi göster: { kind: "board", title, board, pins: [{ pin: "D13", label: "LED" }] } */
    show(sp) {
      if (!sp) { spec = DRONE; return; }
      const pins = sp.pins || [];
      const pos = (pin) => {
        const m = /^(A|D)?(\d+)$/i.exec(String(pin).trim());
        if (!m) return [200, 130];
        const n = +m[2];
        return (m[1] || "D").toUpperCase() === "A" ? [238 + n * 12, 200] : [154 + (13 - Math.min(13, n)) * 12, 62];
      };
      spec = {
        kind: "board", title: sp.title || "PROJE", board: sp.board,
        callouts: pins.slice(0, 8).map((p, i) => {
          const [x, y] = pos(p.pin), top = y < 130;
          return { x, y, tx: 14 + (i % 4) * 92, ty: top ? 14 + ((i / 4) | 0) * 22 : 226 + ((i / 4) | 0) * 18, code: String(p.pin).toUpperCase(), text: String(p.label || "").toUpperCase().slice(0, 16), hot: !!p.hot };
        }),
      };
    },
    stop() { loop.stop(); },
  };
}

// --------------------------------------------------------- komut bandı
/** Kullanıcının söylediğini büyük harflerle, daktilo gibi yazar; Jarvis'in adımlarını altına ekler. */
export function dictation(el, { onType } = {}) {
  let typing = Promise.resolve(), hideT = 0;
  const show = () => { el.classList.add("on"); clearTimeout(hideT); hideT = setTimeout(() => el.classList.remove("on"), 16000); };
  const add = (text, cls) => {
    show();
    const d = document.createElement("div");
    d.className = "dl " + cls;
    el.appendChild(d);
    while (el.children.length > 6) el.firstElementChild.remove();
    const full = text.toLocaleUpperCase("tr-TR");
    typing = typing.then(() => new Promise((ok) => {
      let i = 0;
      const step = () => {
        i = Math.min(full.length, i + Math.max(1, Math.round(full.length / 45)));
        d.textContent = full.slice(0, i);
        if (i % 2) onType?.();   // yazarken tık sesi (sfx kendisi seyreltir)
        if (i < full.length) setTimeout(step, 22); else ok();
      };
      step();
    }));
  };
  return {
    say(text) { [...el.querySelectorAll(".dl")].forEach((x) => x.classList.add("old")); add(String(text).replace(/\s+/g, " ").slice(0, 160), "cmd"); },
    line(text) { add(String(text).replace(/\s+/g, " ").slice(0, 90), "step"); },
    clear() { el.innerHTML = ""; el.classList.remove("on"); },
  };
}

// ------------------------------------------------------------- tema
export const THEME_KEY = "jarvis.theme";
export const filmTheme = () => (localStorage.getItem(THEME_KEY) || "film") === "film";
export function setFilmTheme(on) {
  localStorage.setItem(THEME_KEY, on ? "film" : "classic");
  document.body.classList.toggle("film", on);
}
