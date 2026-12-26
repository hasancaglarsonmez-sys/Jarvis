// J.A.R.V.I.S. tınısı (telefon/tarayıcı): seçilen sesi evin hoparlörlerinden konuşan bir yapay zekâ gibi duyurur.
// PC eşi: jarvis/voice/timbre.py — aynı süzgeçler, aynı yansımalar. Sesin kendisi değişmez; Ayarlar → Ses'ten kapatılabilir.
// Tek bir darbe yanıtına (FIR) indirgenir; tarayıcıda ConvolverNode uygular.

export const SR = 24000;
export const MODES = ["jarvis", "oda", "kapalı"];
// [tür, frekans Hz, Q, kazanç dB]
const FILTERS = [["highpass", 95, 0.7, 0], ["peaking", 320, 0.9, -1.6], ["peaking", 3300, 0.8, 2.6], ["highshelf", 7200, 0.7, 1.4]];
const EARLY = [[7.3, 0.17], [11.9, 0.13], [17.7, 0.105], [23.3, 0.08], [31.1, 0.062], [41.7, 0.045]];   // [ms, kazanç]
const TAIL_MS = 210, TAIL_GAIN = 0.034, TAIL_DECAY = 7.5, SEED = 20260418;

/** RBJ süzgeç katsayıları (a0'a bölünmüş): b0, b1, b2, a1, a2. */
function biquad([kind, f, q, gain], sr) {
  const w = 2 * Math.PI * f / sr, c = Math.cos(w), s = Math.sin(w), a = 10 ** (gain / 40);
  let b0, b1, b2, a0, a1, a2;
  if (kind === "highpass") {
    const al = s / (2 * q);
    b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
  } else if (kind === "peaking") {
    const al = s / (2 * q);
    b0 = 1 + al * a; b1 = -2 * c; b2 = 1 - al * a; a0 = 1 + al / a; a1 = -2 * c; a2 = 1 - al / a;
  } else {
    const r = 2 * Math.sqrt(a) * (s / 2 * Math.SQRT2);
    b0 = a * ((a + 1) + (a - 1) * c + r); b1 = -2 * a * ((a - 1) + (a + 1) * c); b2 = a * ((a + 1) + (a - 1) * c - r);
    a0 = (a + 1) - (a - 1) * c + r; a1 = 2 * ((a - 1) - (a + 1) * c); a2 = (a + 1) - (a - 1) * c - r;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** Her yerde aynı çıkan gürültü (-1..1): PC tarafı da bu diziyi üretir. */
export function noise(n, seed = SEED) {
  const out = new Float64Array(n); let x = seed >>> 0;
  for (let i = 0; i < n; i++) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; out[i] = x / 0x7FFFFFFF - 1; }
  return out;
}

/** Yansımalar + süzgeçler, ses düzeyi eşitlenmemiş. sr farklıysa yansımalar aynı zamanlara yerleşir. */
function raw(mode, sr) {
  const n = Math.floor(SR * TAIL_MS / 1000), k = sr / SR, room = new Float64Array(Math.ceil(n * k) + 2);
  const put = (i, v) => { const p = i * k, j = Math.floor(p), f = p - j; room[j] += v * (1 - f); if (f) room[j + 1] += v * f; };
  put(0, 1);
  for (const [ms, g] of EARLY) put(Math.floor(SR * ms / 1000), g);
  const start = Math.floor(SR * 0.012), z = noise(n - start);
  for (let i = 0, prev = 0; i < z.length; i++) { prev = 0.62 * prev + 0.38 * z[i]; put(start + i, prev * TAIL_GAIN * Math.exp(-TAIL_DECAY * i / (n - start))); }
  if (sr === SR) room.fill(0, n);
  if (mode === "jarvis") for (const f of FILTERS) {
    const [b0, b1, b2, a1, a2] = biquad(f, sr);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < room.length; i++) { const v = room[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; room[i] = o; }
  }
  return sr === SR ? room.subarray(0, n) : room;
}

/** Süzgeç + yansımaların darbe yanıtı. Yansımalar sesi yükseltmez (enerjisi 0,94'e eşitlenir). */
export function impulse(mode = "jarvis", sr = SR) {
  const base = raw(mode, SR); let e = 0;
  for (const v of base) e += v * v;
  const g = 0.94 / Math.sqrt(e), x = sr === SR ? base : raw(mode, sr), out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i] * g;
  return out;
}

/** Tınıyı uygulayan düğüm (kapalıysa düz geçiş). setMode ile konuşma sürerken de değişir. */
export function timbreNode(ctx, mode = "jarvis") {
  const input = ctx.createGain(), output = ctx.createGain();
  let conv = null, now = "";
  const node = {
    input, output,
    get mode() { return now; },
    setMode(m) {
      m = MODES.includes(m) ? m : "jarvis";
      if (m === now) return node;
      now = m; input.disconnect(); conv?.disconnect(); conv = null;
      if (m === "kapalı") { input.connect(output); return node; }
      try {
        const ir = impulse(m, ctx.sampleRate), b = ctx.createBuffer(1, ir.length, ctx.sampleRate);
        b.getChannelData(0).set(ir);
        conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = b;
        input.connect(conv); conv.connect(output);
      } catch { conv = null; input.connect(output); }   // desteklenmiyorsa ses işlenmeden çıkar
      return node;
    },
  };
  return node.setMode(mode);
}
