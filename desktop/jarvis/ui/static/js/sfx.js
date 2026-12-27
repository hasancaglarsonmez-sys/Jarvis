// Jarvis arayüz sesleri: tamamı tarayıcıda (WebAudio) üretilen özgün sesler; kayıt/örnek dosya yok.
// Pencere açılış/kapanış, panel kurulumu (veri cıvıltısı), yazı tıkları, bildirim, açılış (boot)…
// Yankı koruması: mikrofon açıkken (Canlı Mod, dinleme) susar; Jarvis konuşurken yalnızca kısa ve kısık sesler çalar.

const ON_KEY = "jarvis.uiSounds";   // hud.js ile aynı anahtar (Ayarlar → Arayüz sesleri)
const VOL_KEY = "jarvis.uiVol";
let ac = null, master = null, noiseBuf = null, unlocked = false;
const last = new Map();
let budget = 0, budgetAt = 0;

export const sfx = {
  /** 0: serbest · 1: Jarvis konuşuyor (kısa sesler, kısık) · 2: mikrofon açık (sessiz). ui.js bağlar. */
  hot: () => 0,
  get vol() { const v = parseFloat(localStorage.getItem(VOL_KEY)); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.7; },
  set vol(v) { localStorage.setItem(VOL_KEY, String(Math.min(1, Math.max(0, +v || 0)))); if (master) master.gain.value = this.vol; },
  get on() { return localStorage.getItem(ON_KEY) !== "0"; },
};

/** Paylaşılan ses bağlamı (hud.js blip de bunu kullanır). Kullanıcı dokunmadan önce askıda kalabilir. */
export function audio() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    ac = new AC();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    master = ac.createGain(); master.gain.value = sfx.vol;
    master.connect(comp).connect(ac.destination);
  } catch { ac = null; }
  return ac;
}
export const out = () => (audio(), master);

function unlock() {
  if (unlocked) return;
  const c = audio();
  if (!c) return;
  c.resume?.().then(() => { unlocked = c.state === "running"; }).catch(() => {});
}
if (typeof addEventListener === "function") for (const t of ["pointerdown", "keydown", "touchend"]) addEventListener(t, unlock, { capture: true, passive: true });

function noise() {
  if (noiseBuf) return noiseBuf;
  const n = ac.sampleRate * 1.2 | 0;
  noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

/** Ton: frekans kaydırmalı, yumuşak zarflı osilatör. */
function tone(f, dur, { type = "sine", vol = 0.05, at = 0, slide = 1, attack = 0.004, pan = 0, detune = 0 } = {}) {
  const t0 = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0); o.detune.value = detune;
  if (slide !== 1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = o.connect(g);
  if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; node = g.connect(p); }
  node.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.03);
}

/** Süzülmüş gürültü: hışırtı / "vuuş" geçişleri ve tık sesleri. */
function hiss(dur, { vol = 0.03, at = 0, f = 2000, f2 = f, q = 1.2, pan = 0, pan2 = pan, attack = 0.01 } = {}) {
  const t0 = ac.currentTime + at, s = ac.createBufferSource(), bp = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise(); s.loop = true;
  bp.type = "bandpass"; bp.Q.value = q; bp.frequency.setValueAtTime(f, t0); bp.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(attack + 0.001, dur / 2)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = s.connect(bp).connect(g);
  if ((pan || pan2) && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.setValueAtTime(pan, t0); p.pan.linearRampToValueAtTime(pan2, t0 + dur); node = g.connect(p); }
  node.connect(master);
  s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.03);
}

const R = (a, b) => a + Math.random() * (b - a);

// Ses kitaplığı: [süre (sn), en kısa tekrar aralığı (ms), çalıcı]
const LIB = {
  // pencere/panel açılışı: yukarı süzülen hışırtı + iki parlak ton
  open: [0.26, 90, () => { hiss(0.22, { f: 700, f2: 3600, vol: 0.035, q: 0.9 }); tone(560, 0.09, { vol: 0.03, slide: 1.9, type: "triangle" }); tone(1680, 0.06, { at: 0.08, vol: 0.022 }); }],
  close: [0.2, 90, () => { hiss(0.16, { f: 3000, f2: 500, vol: 0.028, q: 0.9 }); tone(980, 0.12, { vol: 0.028, slide: 0.35, type: "triangle" }); }],
  // panel kuruluyor: hızlı veri cıvıltısı + son ding
  build: [0.5, 300, () => { for (let i = 0; i < 8; i++) tone(R(1700, 3600), 0.018, { at: i * 0.038, vol: 0.012, type: i % 3 ? "square" : "sine" }); tone(1320, 0.18, { at: 0.33, vol: 0.022 }); tone(1980, 0.22, { at: 0.36, vol: 0.014 }); }],
  // yazı tıkı (dikte, terminal): çok kısa, değişken tınılı tık
  type: [0.02, 34, () => { hiss(0.016, { f: R(3500, 6000), vol: 0.014, q: 4, attack: 0.001 }); }],
  tick: [0.03, 40, () => tone(R(2200, 2600), 0.02, { vol: 0.012 })],
  hover: [0.02, 70, () => tone(2400, 0.016, { vol: 0.006 })],
  click: [0.05, 60, () => tone(1250, 0.035, { vol: 0.026, slide: 1.25 })],
  focus: [0.04, 120, () => tone(1800, 0.03, { vol: 0.01 })],
  snap: [0.1, 120, () => { tone(170, 0.08, { vol: 0.06, slide: 0.55 }); hiss(0.05, { f: 1800, vol: 0.02, q: 2 }); }],
  max: [0.16, 120, () => { hiss(0.14, { f: 900, f2: 2600, vol: 0.022 }); tone(740, 0.1, { vol: 0.02, slide: 1.5 }); }],
  // masaüstü geçişi: soldan sağa (ya da tersi) süpürme
  deskR: [0.34, 200, () => { hiss(0.32, { f: 500, f2: 2400, vol: 0.04, pan: -0.8, pan2: 0.8, q: 0.8 }); tone(330, 0.2, { vol: 0.02, slide: 1.5, type: "triangle" }); }],
  deskL: [0.34, 200, () => { hiss(0.32, { f: 500, f2: 2400, vol: 0.04, pan: 0.8, pan2: -0.8, q: 0.8 }); tone(330, 0.2, { vol: 0.02, slide: 1.5, type: "triangle" }); }],
  notify: [0.45, 400, () => { tone(880, 0.16, { vol: 0.04, type: "triangle" }); tone(1320, 0.28, { at: 0.12, vol: 0.036, type: "triangle" }); tone(2640, 0.2, { at: 0.14, vol: 0.008 }); }],
  alert: [0.5, 600, () => { for (let i = 0; i < 2; i++) tone(240, 0.14, { at: i * 0.2, vol: 0.035, type: "square", slide: 0.85 }); }],
  toolStart: [0.04, 80, () => tone(1600, 0.025, { vol: 0.014, type: "square" })],
  toolOk: [0.1, 80, () => { tone(1900, 0.03, { vol: 0.014 }); tone(2500, 0.04, { at: 0.05, vol: 0.012 }); }],
  toolErr: [0.12, 200, () => tone(380, 0.1, { vol: 0.03, type: "square", slide: 0.8 })],
  // düşünürken: kısa hesaplama cıvıltısı
  compute: [0.3, 900, () => { for (let i = 0; i < 4; i++) tone(R(900, 2400), 0.03, { at: i * 0.06, vol: 0.007, type: "sine" }); }],
  ping: [0.6, 1500, () => { tone(1480, 0.5, { vol: 0.016, attack: 0.002 }); tone(2960, 0.3, { vol: 0.004 }); }],
  // açılış: süzgeçten geçen yükselen uğultu, sistem tıkları, akor
  boot: [2.4, 5000, () => {
    const t0 = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), lp = ac.createBiquadFilter(), g = ac.createGain();
    o.type = "sawtooth"; o2.type = "sawtooth"; o.frequency.value = 55; o2.frequency.value = 55.6;
    lp.type = "lowpass"; lp.Q.value = 6; lp.frequency.setValueAtTime(120, t0); lp.frequency.exponentialRampToValueAtTime(3200, t0 + 1.5);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.03, t0 + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.9);
    o.connect(lp); o2.connect(lp); lp.connect(g).connect(master);
    o.start(t0); o2.start(t0); o.stop(t0 + 2); o2.stop(t0 + 2);
    for (let i = 0; i < 10; i++) tone(R(1500, 3200), 0.02, { at: 0.25 + i * 0.11, vol: 0.012, type: "square" });
    [523.25, 783.99, 1046.5].forEach((f, i) => tone(f, 1.1, { at: 1.45 + i * 0.05, vol: 0.022, attack: 0.02 }));
  }],
  ready: [0.7, 1500, () => { [659.25, 987.77, 1318.5].forEach((f, i) => tone(f, 0.5, { at: i * 0.07, vol: 0.02, attack: 0.01 })); }],
};

/** Sesi çal (kapalıysa, mikrofon açıksa ya da çok sık çağrılıyorsa sessizce geçer). */
export function play(name, { force = false } = {}) {
  const def = LIB[name];
  if (!def || !sfx.on) return false;
  const lvl = force ? 0 : sfx.hot?.() || 0;
  if (lvl >= 2) return false;                     // mikrofon açık: yankı koruması bozulmasın
  if (lvl === 1 && def[0] > 0.15) return false;   // Jarvis konuşuyor: yalnızca kısa sesler
  if (typeof document !== "undefined" && document.hidden) return false;
  const now = performance.now();
  if (now - (last.get(name) || -1e9) < def[1]) return false;
  // saniyede en fazla ~14 ses: kalabalıkta üst üste binip cızırtı yapmasın
  if (now - budgetAt > 1000) { budget = 0; budgetAt = now; }
  if (++budget > 14) return false;
  const c = audio();
  if (!c) return false;
  if (c.state !== "running") { c.resume?.().catch(() => {}); if (c.state !== "running" && !unlocked) return false; }
  last.set(name, now);
  try {
    if (lvl === 1) master.gain.setTargetAtTime(sfx.vol * 0.5, c.currentTime, 0.01);
    else master.gain.setTargetAtTime(sfx.vol, c.currentTime, 0.01);
    def[2]();
    return true;
  } catch { return false; }
}

/**
 * "Ateşle" sesi: yükselen şarj uğultusu → patlama → alev gürültüsü → sönüş. c, f, k: şarj, atış, soğuma süresi (sn), at: gecikme.
 * loud 0-1 (mikrofon açıkken kısık). Hepsi burada üretilir; kayıt yok.
 */
export function fireSound({ c = 1.6, f = 2.5, k = 1.2, at = 0.7, dots = 16, loud = 1 } = {}) {
  if (!sfx.on || (typeof document !== "undefined" && document.hidden)) return false; const a = audio(); if (!a) return false; if (a.state !== "running") { a.resume?.().catch(() => {}); if (a.state !== "running" && !unlocked) return false; }
  try {
    master.gain.setTargetAtTime(sfx.vol * loud, a.currentTime, 0.01); const t0 = a.currentTime + at, tf = t0 + c, te = tf + f;
    const osc = (type, f0, f1, s, d, v, fc = 0) => { const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, s); o.frequency.exponentialRampToValueAtTime(f1, s + d); g.gain.setValueAtTime(0.0001, s); let n = o; if (fc) { const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 5; lp.frequency.setValueAtTime(fc, s); lp.frequency.exponentialRampToValueAtTime(fc * 9, s + d); n = o.connect(lp); } n.connect(g).connect(master); o.start(s); o.stop(s + d + 0.05); return [g.gain, v, s, d]; };
    // şarj: alttan yükselen iki ses + dolan LED tıkları
    for (const [ty, f0, f1, v, fc] of [["sawtooth", 58, 470, 0.05, 160], ["sawtooth", 58.7, 474, 0.05, 160], ["sine", 210, 1880, 0.03, 0], ["triangle", 105, 940, 0.03, 0]]) { const [g, vol, s, d] = osc(ty, f0, f1, t0, c, v, fc); g.exponentialRampToValueAtTime(vol, s + d * 0.93); g.exponentialRampToValueAtTime(0.0001, s + d + 0.03); }
    for (let i = 0; i < Math.min(24, dots); i++) tone(1400 + i * 70, 0.03, { at: at + (c * (i + 0.6)) / Math.min(24, dots), vol: 0.014, type: "square" });
    // patlama: tok vuruş + süpürülen gürültü
    { const [g, vol, s] = osc("sine", 170, 34, tf, 0.62, 0.5); g.exponentialRampToValueAtTime(vol, s + 0.008); g.exponentialRampToValueAtTime(0.0001, s + 0.62); } { const [g, vol, s] = osc("sawtooth", 1900, 90, tf, 0.26, 0.11); g.exponentialRampToValueAtTime(vol, s + 0.006); g.exponentialRampToValueAtTime(0.0001, s + 0.26); }
    const air = (type, f0, f1, q, s, d, v, up, wob = 0) => { const n = a.createBufferSource(), b = a.createBiquadFilter(), g = a.createGain(); n.buffer = noise(); n.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, s); b.frequency.exponentialRampToValueAtTime(f1, s + d); g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(v, s + up); g.gain.setValueAtTime(v, Math.max(s + up, s + d - 0.35)); g.gain.exponentialRampToValueAtTime(0.0001, s + d);
      let z = n.connect(b); if (wob) { const w = a.createGain(); w.gain.value = 0.72; for (const [hz, dep] of [[7.3, 0.2], [12.9, 0.14], [2.1, 0.12]]) { const l = a.createOscillator(), lg = a.createGain(); l.frequency.value = hz; lg.gain.value = dep; l.connect(lg).connect(w.gain); l.start(s); l.stop(s + d); } z = z.connect(w); } z.connect(g).connect(master); n.start(s, Math.random() * 0.5); n.stop(s + d + 0.05); };
    air("lowpass", 9000, 260, 0.8, tf, 0.75, 0.42, 0.006);
    // alev: titreyen hışırtı + alt uğultu
    air("bandpass", 620, 380, 0.55, tf + 0.05, f, 0.26, 0.12, 1); air("lowpass", 150, 90, 0.9, tf + 0.05, f, 0.34, 0.15, 1); air("highpass", 3600, 5200, 0.4, tf + 0.05, f * 0.9, 0.035, 0.1, 1);
    // sönüş: inen ıslık ve buhar
    { const [g, vol, s, d] = osc("sine", 820, 130, te - 0.12, k, 0.028); g.exponentialRampToValueAtTime(vol, s + 0.08); g.exponentialRampToValueAtTime(0.0001, s + d); } air("highpass", 3000, 7000, 0.5, te - 0.2, k + 0.3, 0.03, 0.12);
    for (let i = 0; i < 4; i++) tone(1500 - i * 180, 0.04, { at: at + c + f + 0.25 + i * 0.16, vol: 0.012, type: "square" });
    return true;
  } catch { return false; }
}

/** Arayüz düğmelerine üzerine gelme / tıklama sesi bağlar (görev çubuğu, başlat menüsü…). */
export function wireButtons(root, sel = "button") {
  if (!root || root.dataset.sfx) return;
  root.dataset.sfx = "1";
  root.addEventListener("pointerover", (e) => { const b = e.target.closest?.(sel); if (b && !b.contains(e.relatedTarget)) play("hover"); });
  root.addEventListener("click", (e) => { if (e.target.closest?.(sel)) play("click"); }, true);
}

export const SOUND_NAMES = Object.keys(LIB);
