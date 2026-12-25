// Jarvis OS arka planı: akan kod/veri sütunları, onaltılık döküm, radar, sayı okumaları, durum blokları,
// dev halka yayları. Film monitörlerindeki "her yer veri" havası; çizimler ve kod örnekleri özgündür.
// Ucuz: her sütun kendi küçük tuvalinde tutulur, yeni satır gelince yalnızca o satır çizilir; ana tuval ~20 fps.

const TAU = Math.PI * 2;
const MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";

/** Özgün örnek kodlar (Jarvis alt sistemleri). KOD penceresi boştayken de bunları yazar. */
export const CODE = [
  { file: "flight/stabilizer.py", lang: "py", text: `# uçuş dengeleyici · 400 Hz döngü
class Stabilizer:
    def __init__(self, kp=1.8, ki=0.04, kd=0.32):
        self.kp, self.ki, self.kd = kp, ki, kd
        self.acc = [0.0, 0.0, 0.0]
        self.prev = [0.0, 0.0, 0.0]

    def step(self, target, attitude, dt):
        out = []
        for i in range(3):
            err = target[i] - attitude[i]
            self.acc[i] = clamp(self.acc[i] + err * dt, -0.6, 0.6)
            d = (err - self.prev[i]) / dt
            self.prev[i] = err
            out.append(self.kp * err + self.ki * self.acc[i] + self.kd * d)
        return mix_motors(out, throttle=self.throttle)` },
  { file: "firmware/servo_cal.ino", lang: "cpp", text: `// servo kalibrasyonu · 6 eklem
#include <Servo.h>
const int PINS[6] = {3, 5, 6, 9, 10, 11};
Servo joint[6];
int lo[6], hi[6];

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 6; i++) {
    joint[i].attach(PINS[i]);
    lo[i] = sweep(i, -1);
    hi[i] = sweep(i, +1);
    Serial.print("J"); Serial.print(i);
    Serial.print(" "); Serial.println(hi[i] - lo[i]);
  }
}

void loop() {
  int t = analogRead(A0);
  for (int i = 0; i < 6; i++)
    joint[i].write(map(t, 0, 1023, lo[i], hi[i]));
  delay(15);
}` },
  { file: "vision/track.js", lang: "js", text: `// görüş · nokta takibi
export function track(frame, points) {
  const next = [];
  for (const p of points) {
    const q = searchPatch(frame, p, 9);
    if (q.score < 0.62) continue;
    next.push({ ...q, age: p.age + 1 });
  }
  while (next.length < 48) next.push(seed(frame));
  return next.sort((a, b) => b.score - a.score);
}` },
  { file: "power/cells.c", lang: "c", text: `/* güç yönetimi · hücre dengeleme */
#define CELLS 12
float v[CELLS];
uint16_t bleed;

void balance(void) {
    float lo = v[0];
    for (int i = 1; i < CELLS; i++)
        if (v[i] < lo) lo = v[i];
    bleed = 0;
    for (int i = 0; i < CELLS; i++)
        if (v[i] - lo > 0.012f) bleed |= (1u << i);
    write_reg(REG_BLEED, bleed);
}` },
  { file: "net/link.py", lang: "py", text: `# bağlantı · el sıkışma + nabız
async def link(peer):
    key = await handshake(peer, timeout=2.0)
    seq = 0
    while peer.alive:
        seq += 1
        await peer.send(frame(seq, key, now()))
        rtt = await peer.ack(seq)
        stats.push(rtt)
        if stats.loss() > 0.08:
            await peer.renegotiate(rate=0.5)
        await sleep(0.25)` },
  { file: "sim/thermal.py", lang: "py", text: `# ısı dağılımı · sonlu farklar
def thermal_step(T, k=0.21):
    n, m = T.shape
    out = T.copy()
    for i in range(1, n - 1):
        for j in range(1, m - 1):
            lap = (T[i + 1, j] + T[i - 1, j]
                   + T[i, j + 1] + T[i, j - 1] - 4 * T[i, j])
            out[i, j] = T[i, j] + k * lap
    return out` },
  { file: "jarvis.sh", lang: "sh", text: `$ jarvis diag --all
[ OK ] imu.0        kalibre    0.42 ms
[ OK ] servo.bus    6/6 eklem
[ OK ] güç          12 hücre   48.6 V
[UYAR] termal.3     41.8 °C    izleniyor
[ OK ] ağ           18 ms      kayıp %0.0
$ jarvis build --target holo
derleniyor ▸ 128 modül · 3.4 s
[ OK ] holo.render  60 kare/sn` },
];
for (const c of CODE) c.lines = c.text.split("\n");

const SUBS = ["imu", "servo", "güç", "ağ", "görüş", "termal", "itki", "rotor", "kamera", "lidar", "radar", "hafıza"];
const hex = (r, n) => Math.floor(r() * 16 ** n).toString(16).toUpperCase().padStart(n, "0");

/** Sütun satır üreticileri: code (sıralı örnek kod), hex, log, num. r: 0-1 rastgele. */
export function lineGen(mode, r = Math.random) {
  let si = Math.floor(r() * CODE.length), li = -1, addr = Math.floor(r() * 0xffff) & 0xfff0, frame = Math.floor(r() * 9000);
  return () => {
    if (mode === "hex") { addr = (addr + 16) & 0xffff; return [`${addr.toString(16).toUpperCase().padStart(4, "0")}  ${Array.from({ length: 8 }, () => hex(r, 2)).join(" ")}`, "h"]; }
    if (mode === "log") {
      const s = SUBS[Math.floor(r() * SUBS.length)], ok = r() > 0.08;
      return [`${ok ? "[ OK ]" : "[UYAR]"} ${(s + "." + Math.floor(r() * 9)).padEnd(10)} ${(r() * 99).toFixed(2).padStart(6)} ${["ms", "V", "°C", "Hz", "%"][Math.floor(r() * 5)]}`, ok ? "l" : "w"];
    }
    if (mode === "num") { frame++; return [`${String(frame).padStart(5, "0")}  ${((r() - 0.5) * 200).toFixed(3).padStart(8)}  ${((r() - 0.5) * 20).toFixed(4).padStart(8)}  ${r().toFixed(4)}`, "n"]; }
    // code: örnek kodu sırayla, aralarında dosya başlığı
    const sn = CODE[si];
    if (li < 0) { li = 0; return [`// ── ${sn.file} ──`, "f"]; }
    const line = sn.lines[li++];
    if (li >= sn.lines.length) { li = -1; si = (si + 1 + Math.floor(r() * 2)) % CODE.length; }
    return [line, /^\s*(#|\/\/|\/\*)/.test(line) ? "m" : "c"];
  };
}

const READS = [
  ["ENL", (r) => (41 + r() * 0.1).toFixed(4)], ["BOY", (r) => (29 + r() * 0.1).toFixed(4)], ["İRT", (r) => (120 + r() * 40).toFixed(1) + " m"],
  ["ΔT", (r) => (r() * 0.009).toFixed(4) + " s"], ["PKT", (r) => Math.round(1800 + r() * 600) + "/s"], ["CRC", (r) => hex(r, 4)],
  ["SENK", (r) => (96 + r() * 4).toFixed(1) + "%"], ["Σ", (r) => r().toFixed(3)], ["BARA", (r) => (11.8 + r() * 0.5).toFixed(2) + " V"],
  ["ISI", (r) => (34 + r() * 8).toFixed(1) + " °C"], ["G/Ç", (r) => "0x" + hex(r, 2)], ["DEV", (r) => Math.round(5200 + r() * 900) + " d/dk"],
  ["G", (r) => (0.98 + r() * 0.06).toFixed(3)], ["Φ", (r) => (r() * 360).toFixed(1) + "°"], ["Q", (r) => (0.99 + r() * 0.0099).toFixed(4)], ["KARE", (r) => hex(r, 3)],
];

function fit(c, cap) {
  const dpr = Math.min(cap, devicePixelRatio || 1);
  const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return { g: c.getContext("2d"), W: w, H: h, dpr };
}

/**
 * Arka plan çizicisi. Dönen işlev (saniye cinsinden zaman) ile çağrılır; kendisi ~fps'e kısar.
 * ws.state "idle" değilse sütunlar hızlanır. opts.columns: sütun sayısı; opts.light: mavi zemin (film) renkleri.
 */
export function ambient(c, ws = {}, { columns = 5, seed = 11, fps = 20, radar = [0.9, 0.2], rings = [0.36, 0.44], light = null } = {}) {
  let cols = [], key = "", last = -1, s = seed >>> 0 || 1, hexRows = [], reads = [], blocks = [], marks = [], blips = [];
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isLight = () => (light ?? document.body.classList.contains("film"));
  const pal = () => (isLight()
    ? { c: "rgba(225,242,255,.42)", m: "rgba(160,215,255,.36)", f: "rgba(255,214,120,.62)", h: "rgba(200,232,255,.34)", l: "rgba(205,245,225,.4)", w: "rgba(255,190,120,.6)", n: "rgba(215,236,255,.36)", hi: "rgba(255,255,255,.95)", line: "rgba(200,235,255,", warm: "255,206,120" }
    : { c: "rgba(140,220,255,.30)", m: "rgba(90,216,255,.22)", f: "rgba(255,195,90,.5)", h: "rgba(90,216,255,.24)", l: "rgba(87,255,176,.28)", w: "rgba(255,170,90,.5)", n: "rgba(140,220,255,.26)", hi: "rgba(235,250,255,.9)", line: "rgba(90,216,255,", warm: "255,195,90" });
  let P = pal();
  const paintLine = (col, k) => {
    const g = col.sg, [txt, cls] = col.lines[k], y = k * col.lh;
    g.clearRect(0, y, col.w, col.lh);
    const hot = col.hot === k;
    if (hot) { g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(0, y, col.w, col.lh); g.fillStyle = P.f; g.fillRect(0, y + 2, 2 * col.dpr, col.lh - 4); }
    g.fillStyle = hot ? P.hi : P[cls] || P.c;
    g.fillText(String(txt).slice(0, col.maxc), hot ? 5 * col.dpr : 0, y + 1);
  };
  const build = (W, H, dpr) => {
    P = pal();
    const fs = Math.round(10 * dpr), lh = Math.round(13 * dpr);
    const modes = ["code", "num", "code", "log", "hex", "code", "num", "code", "log", "code"];
    cols = [];
    for (let i = 0; i < columns; i++) {
      const w = Math.min(Math.round((W / columns) * 0.8), Math.round(280 * dpr)), x = Math.round(((i + 0.08) / columns) * W);
      const y0 = Math.round(H * 0.04), h = Math.round(H * 0.92), n = Math.ceil(h / lh) + 2;
      const strip = document.createElement("canvas"); strip.width = w; strip.height = n * lh;
      const sg = strip.getContext("2d"); sg.font = `${fs}px ${MONO}`; sg.textBaseline = "top";
      const mode = modes[(i + seed) % modes.length];
      const col = { x, y0, w, h, n, lh, dpr, strip, sg, maxc: Math.floor(w / (fs * 0.6)), gen: lineGen(mode, r), lines: [], off: r() * lh, speed: (9 + r() * 20) * dpr, hot: -1 };
      for (let k = 0; k < n; k++) col.lines.push(col.gen());
      for (let k = 0; k < n; k++) paintLine(col, k);
      cols.push(col);
    }
    reads = Array.from({ length: 16 }, (_, i) => ({ x: 0.02 + r() * 0.93, y: 0.06 + r() * 0.86, k: i % READS.length, v: READS[i % READS.length][1](r), next: 0 }));
    blocks = Array.from({ length: 24 }, () => ({ on: r() > 0.3, red: 0 }));
    marks = Array.from({ length: 7 }, () => [0.05 + r() * 0.9, 0.08 + r() * 0.84]);
    blips = Array.from({ length: 7 }, () => ({ a: r() * TAU, d: 0.25 + r() * 0.7, pink: r() > 0.6, lit: 0 }));
    hexRows = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => hex(r, 2)));
  };
  return (time) => {
    if (typeof document !== "undefined" && document.hidden) return;
    if (last >= 0 && time - last < 1 / fps) return;
    const step = last < 0 ? 0 : Math.min(0.25, time - last);
    last = time;
    const { g, W, H, dpr } = fit(c, 1.25);
    if (W < 40 || H < 40) return;
    const k = `${W}x${H}x${isLight()}`;
    if (k !== key) { key = k; build(W, H, dpr); }
    g.clearRect(0, 0, W, H);
    const busy = ws.state && ws.state !== "idle" ? 2.4 : 1;
    // 1) kod/veri sütunları: şerit kendini bir satır yukarı kopyalar, yalnız yeni satır çizilir
    for (const col of cols) {
      if (!calm) {
        col.off += col.speed * busy * step;
        while (col.off >= col.lh) {
          col.off -= col.lh;
          col.lines.shift(); col.lines.push(col.gen());
          const sg = col.sg;
          sg.globalCompositeOperation = "copy";
          sg.drawImage(col.strip, 0, col.lh, col.w, (col.n - 1) * col.lh, 0, 0, col.w, (col.n - 1) * col.lh);
          sg.globalCompositeOperation = "source-over";
          if (col.hot >= 0) { col.hot--; if (col.hot >= 0) paintLine(col, col.hot); }
          if (col.hot < 0 && r() < 0.05) col.hot = col.n - 1;
          paintLine(col, col.n - 1);
        }
      }
      g.drawImage(col.strip, 0, 0, col.w, Math.min(col.strip.height, col.h + col.off), col.x, col.y0 - col.off, col.w, Math.min(col.strip.height, col.h + col.off));
    }
    g.font = `${Math.round(9 * dpr)}px ${MONO}`; g.textBaseline = "top";
    // 2) dev halka yayları
    const [rx, ry] = rings, cx = W * rx, cy = H * ry, R = Math.min(W, H) * 0.46;
    g.lineWidth = dpr;
    for (let i = 0; i < 3; i++) {
      const rr = R * (0.78 + i * 0.14), a0 = time * (i % 2 ? -0.05 : 0.04) + i;
      g.strokeStyle = P.line + (0.1 - i * 0.02) + ")";
      g.beginPath(); g.arc(cx, cy, rr, a0, a0 + TAU * (0.55 + i * 0.1)); g.stroke();
      for (let t = 0; t < 72; t++) {
        const a = a0 + (t / 72) * TAU * (0.55 + i * 0.1), l = (t % 6 ? 4 : 10) * dpr;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); g.lineTo(cx + Math.cos(a) * (rr + l), cy + Math.sin(a) * (rr + l)); g.stroke();
      }
    }
    // 3) radar
    const [qx, qy] = radar, ox = W * qx, oy = H * qy, rr = Math.min(W, H) * 0.1;
    g.strokeStyle = P.line + ".3)";
    for (let i = 1; i <= 3; i++) { g.beginPath(); g.arc(ox, oy, (rr * i) / 3, 0, TAU); g.stroke(); }
    g.beginPath(); g.moveTo(ox - rr, oy); g.lineTo(ox + rr, oy); g.moveTo(ox, oy - rr); g.lineTo(ox, oy + rr); g.stroke();
    for (let t = 0; t < 60; t++) { const a = (t / 60) * TAU, l = (t % 5 ? 3 : 7) * dpr; g.beginPath(); g.moveTo(ox + Math.cos(a) * rr, oy + Math.sin(a) * rr); g.lineTo(ox + Math.cos(a) * (rr + l), oy + Math.sin(a) * (rr + l)); g.stroke(); }
    const sw = (time * 1.4) % TAU;
    for (let i = 0; i < 8; i++) { g.fillStyle = P.line + (0.16 - i * 0.018) + ")"; g.beginPath(); g.moveTo(ox, oy); g.arc(ox, oy, rr, sw - (i + 1) * 0.07, sw - i * 0.07); g.closePath(); g.fill(); }
    for (const b of blips) {
      const da = (sw - b.a + TAU) % TAU;
      b.lit = da < 0.25 ? 1 : Math.max(0, b.lit - step * 0.7);
      if (b.lit <= 0.02) continue;
      g.fillStyle = b.pink ? `rgba(255,110,214,${b.lit})` : `rgba(140,240,255,${b.lit})`;
      g.beginPath(); g.arc(ox + Math.cos(b.a) * rr * b.d, oy + Math.sin(b.a) * rr * b.d, 2.6 * dpr, 0, TAU); g.fill();
    }
    // 4) onaltılık döküm bloğu
    if (!calm) for (let i = 0; i < 3; i++) hexRows[Math.floor(r() * 8)][Math.floor(r() * 8)] = hex(r, 2);
    g.fillStyle = P.h;
    hexRows.forEach((row, i) => g.fillText(row.join(" "), W * 0.012, H * 0.66 + i * 12 * dpr));
    // 5) sayı okumaları
    for (const q of reads) {
      if (!calm && time > q.next) { q.v = READS[q.k][1](r); q.next = time + 0.4 + r() * 1.6; }
      g.fillStyle = P.m; g.fillText(READS[q.k][0], W * q.x, H * q.y);
      g.fillStyle = P.c; g.fillText(q.v, W * q.x + 34 * dpr, H * q.y);
    }
    // 6) durum blokları (arada biri kırmızıya döner)
    const bx = W * 0.935, by = H * 0.56, bw = 11 * dpr, bh = 6 * dpr;
    if (!calm && r() < 0.06) { const b = blocks[Math.floor(r() * blocks.length)]; b.on = !b.on; }
    if (!calm && r() < 0.012) blocks[Math.floor(r() * blocks.length)].red = 1.6;
    blocks.forEach((b, i) => {
      b.red = Math.max(0, b.red - step);
      g.fillStyle = b.red > 0 ? "rgba(255,80,80,.85)" : b.on ? P.line + ".55)" : P.line + ".14)";
      g.fillRect(bx + (i % 4) * (bw + 3 * dpr), by + Math.floor(i / 4) * (bh + 3 * dpr), bw, bh);
    });
    // 7) hizalama artıları
    g.strokeStyle = P.line + ".4)";
    for (const [mx, my] of marks) {
      const x = W * mx, y = H * my;
      g.beginPath(); g.moveTo(x - 6 * dpr, y); g.lineTo(x + 6 * dpr, y); g.moveTo(x, y - 6 * dpr); g.lineTo(x, y + 6 * dpr); g.stroke();
      g.beginPath(); g.arc(x, y, 3.5 * dpr, 0, TAU); g.stroke();
    }
  };
}
