// Simülasyon durumu: pinler, seri çıktı, servo/LCD/OLED/NeoPixel gibi bileşenler, zaman çizelgesi.
// Hem Arduino hem Raspberry Pi simülasyonu bunu kullanır. Gerçek zamanlı modda değişiklikleri toplu olarak
// arayüze gönderir; hızlı (başsız) modda ajan için özet çıkarır.

export class StopSim extends Error { constructor(why = "durdu") { super(why); this.stopSim = true; } }

export class SimState {
  constructor({ emit = () => {}, fast = false, durationMs = 5000, maxRealMs = 9000, inputs = [] } = {}) {
    this.emit = emit;
    this.fast = fast;
    this.durationUs = durationMs * 1000;
    this.maxRealMs = maxRealMs;
    this.vt = 0;                       // sanal zaman (µs) — hızlı mod
    this.t0 = performance.now();
    this.offsetUs = 0;
    this.stopped = false;
    this.pins = {};                    // "D13": { mode, value, pwm }
    this.inputs = { digital: {}, analog: {}, distance: {}, dht: { temp: 24, hum: 45 }, pir: {}, serial: "", keys: "", http: [], accel: [0, 0, 9.81], gyro: [0, 0, 0], ir: [], cards: [], weight: 0, wtemp: 24, clock: { h: 12, m: 0, at: 0, day: 0 } };
    this.pcm = [];                     // I2S ses parçaları (gerçek zamanlı modda arayüze gider)
    this.script = [...(inputs || [])].filter((x) => x && typeof x === "object").sort((a, b) => (a.at ?? a.t ?? 0) - (b.at ?? b.t ?? 0));
    this.serialOut = "";
    this.serialAll = "";
    this.timeline = [];
    this.comps = {};                   // id → { kind, ... }
    this.warnings = [];
    this.error = null;
    this.dirty = { pins: {}, comps: {}, serial: "" };
    this.lastFlush = 0;
    this.lastYield = performance.now();
    this.steps = 0;
    this.listeners = [];               // girdi değişince çağrılır (kesmeler, gpiozero geri çağrıları)
  }

  // ------------------------------------------------------------------ zaman
  nowUs() { return this.fast ? this.vt : (performance.now() - this.t0) * 1000 + this.offsetUs; }
  millis() { return Math.floor(this.nowUs() / 1000); }
  check() {
    if (this.stopped) throw new StopSim();
    if (this.fast) {
      if (this.vt >= this.durationUs) throw new StopSim("süre doldu");
      if (performance.now() - this.t0 > this.maxRealMs) { this.warn("Simülasyon gerçek zamanda çok uzun sürdü; erken durduruldu."); throw new StopSim("zaman aşımı"); }
      this.applyScript();
    }
  }
  async breathe(force = false) {
    const now = performance.now();
    if (force || now - this.lastYield > 12) {
      this.lastYield = now;
      await new Promise((r) => setTimeout(r, 0));
    }
    if (!this.fast && now - this.lastFlush > 33) this.flush();
  }
  /** Döngü içi nefes noktası. */
  async tick(us = 10) {
    if (this.fast) this.vt += us;
    if (++this.steps % 256 === 0 || !this.fast) await this.breathe();
    this.check();
  }
  async sleepUs(us) {
    us = Math.max(0, Number(us) || 0);
    if (this.fast) {
      const end = this.vt + us;
      // bekleme sırasında planlanmış girdiler zamanında uygulansın (kesmeler o anda çalışsın)
      while (this.script.length && (this.script[0].at ?? this.script[0].t ?? 0) * 1000 < end) {
        this.vt = Math.max(this.vt, (this.script[0].at ?? this.script[0].t ?? 0) * 1000);
        this.check();
        if (this.midSleep) await this.midSleep();
      }
      this.vt = end;
      this.check();
      if (++this.steps % 64 === 0) await this.breathe();
      return;
    }
    this.flush();
    const end = this.nowUs() + us;
    if (us >= 2000) await new Promise((r) => setTimeout(r, us / 1000));
    else { await this.breathe(); }
    while (this.nowUs() < end - 1500 && !this.stopped) await new Promise((r) => setTimeout(r, Math.max(1, (end - this.nowUs()) / 1000)));
    this.check();
  }
  advance(us) { if (this.fast) this.vt += us; else this.offsetUs += us; }

  // ----------------------------------------------------------------- girdiler
  applyScript() {
    while (this.script.length && (this.script[0].at ?? this.script[0].t ?? 0) * 1000 <= this.vt) this.setInput(this.script.shift());
  }
  /** { pin, value } dijital/analog, { distance_cm, pin? }, { temp, hum }, { serial }, { motion, pin? }, { key }, { http }, { accel: [x,y,z] },
   *  { ir: tuş kodu }, { card: "A1B2C3D4" }, { weight: gram }, { water_temp: derece }, { clock: "08:30" } */
  setInput(x) {
    const key = x.pin != null ? normPin(x.pin) : null;
    if (x.serial != null) this.inputs.serial += String(x.serial);
    if (x.key != null) this.inputs.keys += String(x.key);
    if (x.http != null) this.inputs.http.push(String(x.http));
    if (x.ir != null) this.inputs.ir.push(Number(x.ir) & 255);
    if (x.card != null) this.inputs.cards.push(String(x.card));
    if (x.weight != null) this.inputs.weight = Number(x.weight);
    if (x.water_temp != null) this.inputs.wtemp = Number(x.water_temp);
    if (x.clock != null) { const m = /^(\d{1,2}):(\d{2})/.exec(String(x.clock)), c = this.inputs.clock, now = this.wallMinutes(); if (m) { const t = +m[1] * 60 + +m[2]; this.inputs.clock = { h: +m[1] % 24, m: +m[2] % 60, at: this.nowUs(), day: c.day + (t < now - 1 ? 1 : 0) }; } }
    if (Array.isArray(x.accel)) this.inputs.accel = x.accel.map(Number);
    if (Array.isArray(x.gyro)) this.inputs.gyro = x.gyro.map(Number);
    if (x.distance_cm != null || x.cm != null) this.inputs.distance[key || "*"] = Number(x.distance_cm ?? x.cm);
    if (x.temp != null) this.inputs.dht.temp = Number(x.temp);
    if (x.hum != null || x.humidity != null) this.inputs.dht.hum = Number(x.hum ?? x.humidity);
    if (x.motion != null) this.inputs.pir[key || "*"] = x.motion ? 1 : 0;
    if (key && x.value != null) {
      const v = Number(x.value);
      if (x.analog || v > 1) this.inputs.analog[key] = v;
      else { this.inputs.digital[key] = v ? 1 : 0; if (x.analog !== false) this.inputs.analog[key] = v ? 1023 : 0; }
    }
    for (const f of this.listeners) { try { f(key, x); } catch { /* */ } }
  }

  /** Saat modülünün gösterdiği an: gün içindeki dakika (geri alınan saat ertesi güne geçer). */
  wallMinutes() { const c = this.inputs.clock; return c.h * 60 + c.m + (this.nowUs() - c.at) / 6e7; }

  // ------------------------------------------------------------------- pinler
  pin(key) { return (this.pins[key] ??= { mode: "?", value: 0, pwm: null }); }
  setMode(key, mode) {
    const p = this.pin(key);
    if (p.mode === mode) return;
    p.mode = mode; this.dirty.pins[key] = p;
  }
  write(key, value, pwm = null) {
    const p = this.pin(key);
    if (p.mode === "?") p.mode = pwm != null ? "PWM" : "OUTPUT";
    const v = value ? 1 : 0;
    if (p.value === v && p.pwm === pwm) return;
    p.value = v; p.pwm = pwm;
    this.dirty.pins[key] = p;
    if (this.timeline.length < 4000) this.timeline.push([Math.round(this.nowUs() / 1000), key, pwm != null ? pwm : v]);
  }
  readDigital(key) {
    const p = this.pin(key);
    if (p.mode === "OUTPUT" || p.mode === "PWM") return p.value;
    if (key in this.inputs.pir || ("*" in this.inputs.pir && this.comps["pir:" + key])) return this.inputs.pir[key] ?? this.inputs.pir["*"];
    if (key in this.inputs.digital) return this.inputs.digital[key];
    return p.mode === "INPUT_PULLUP" ? 1 : 0;
  }
  readAnalog(key, max = 1023) {
    if (key in this.inputs.analog) return Math.round(Math.min(max, this.inputs.analog[key] * (max / 1023)));
    if (key in this.inputs.digital) return this.inputs.digital[key] ? max : 0;
    return Math.round(max * 0.5);
  }
  distance(key) { return this.inputs.distance[key] ?? this.inputs.distance["*"] ?? 100; }

  // --------------------------------------------------------------- bileşenler
  comp(id, kind, patch) {
    const c = (this.comps[id] ??= { kind });
    Object.assign(c, patch);
    this.dirty.comps[id] = c;
    if (this.fast && (kind === "servo" || kind === "tone") && this.timeline.length < 4000) this.timeline.push([Math.round(this.nowUs() / 1000), id, patch.angle ?? patch.freq ?? 0]);
    return c;
  }
  /** I2S sesi: gerçek zamanlı modda arayüze yollanır; hızlı modda 100 ms'lik dilimlerin seviyesi ve frekansı tutulur. */
  audio(pcm, rate, id) {
    if (this.onAudio) this.onAudio(pcm, rate);
    const a = (this.au ??= { n: 0, e: 0, z: 0, last: 0, rate });
    for (const v of pcm) { a.e += v * v; if ((v >= 0) !== (a.last >= 0)) a.z++; a.last = v; if (++a.n >= rate / 10) this._audioRow(a, id); }
    if (!this.fast) this.emit({ type: "audio", rate, pcm: pcm.buffer, id });   // en sonda: tampon arayüze devredilir
  }
  _audioRow(a, id) {
    const level = Math.round((Math.sqrt(a.e / a.n) / 32768) * 100), freq = Math.round((a.z / 2) * (a.rate / a.n)), c = this.comps[id];
    if (c && this.fast && (c.log ??= []).length < 200) c.log.push([Math.round(this.nowUs() / 1000), level, level ? freq : 0]);
    if (!c || c.level !== level) this.comp(id, "speaker", { level, freq: level ? freq : 0 });
    a.n = a.e = a.z = 0;
  }
  print(text) {
    text = String(text);
    this.serialOut += text; this.dirty.serial += text;
    if (this.serialAll.length < 20000) this.serialAll += text;
    if (this.serialOut.length > 8000) this.serialOut = this.serialOut.slice(-6000);
  }
  warn(w) { if (!this.warnings.includes(w)) { this.warnings.push(w); this.emit({ type: "warn", text: w }); } }

  flush() {
    this.lastFlush = performance.now();
    const d = this.dirty;
    if (!Object.keys(d.pins).length && !Object.keys(d.comps).length && !d.serial) return;
    this.dirty = { pins: {}, comps: {}, serial: "" };
    this.emit({ type: "state", t: this.millis(), pins: clone(d.pins), comps: clone(d.comps), serial: d.serial });
  }

  /** Ajan için özet (hızlı mod). */
  summary() {
    const pins = {};
    for (const [k, p] of Object.entries(this.pins)) pins[k] = { mode: p.mode, final: p.pwm != null ? `PWM ${p.pwm}` : /^INPUT/.test(p.mode || "") ? this.readDigital(k) : p.value, changes: 0, samples: [] };
    for (const [t, k, v] of this.timeline) {
      if (!pins[k]) continue;
      pins[k].changes++;
      if (pins[k].samples.length < 10) pins[k].samples.push([t, v]);
    }
    const comps = {};
    for (const [id, c] of Object.entries(this.comps)) {
      const out = { ...c };
      if (c.kind === "servo") out.moves = this.timeline.filter((x) => x[1] === id).slice(0, 12).map(([t, , a]) => [t, a]);
      if (c.kind === "speaker") { const L = c.log || [], loud = L.filter((x) => x[1] > 0); out.log = undefined; out.peak = Math.max(0, ...L.map((x) => x[1])); out.from = loud[0]?.[0] ?? null; out.to = loud.at(-1)?.[0] ?? null; out.steps = loud.filter((_, i) => i % Math.max(1, Math.ceil(loud.length / 12)) === 0); }
      if (c.kind === "tone") out.events = this.timeline.filter((x) => x[1] === id).slice(0, 12).map(([t, , f]) => [t, f]);
      comps[id] = out;
    }
    return { ms: this.fast ? Math.min(this.millis(), this.durationUs / 1000) : this.millis(), serial: this.serialAll.slice(0, 6000), pins, comps, warnings: this.warnings, error: this.error };
  }
}

export function normPin(p) {
  const s = String(p).trim().toUpperCase();
  if (/^\d+$/.test(s)) return "D" + s;
  if (/^GPIO\d+$/.test(s)) return s;
  return s;
}
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Özeti ajan/okur için düz metne çevirir. */
export function formatSummary(sum, { name = "", kind = "arduino" } = {}) {
  if (!sum) return "Simülasyon sonucu yok.";
  const L = [];
  L.push(`${kind === "pi" ? "Raspberry Pi" : "Arduino"} simülasyonu${name ? ` (${name})` : ""}: ${(sum.ms / 1000).toFixed(2)} sn sanal süre çalıştı.`);
  if (sum.error) L.push(`HATA: ${sum.error}`);
  const pins = Object.entries(sum.pins || {});
  if (pins.length) {
    L.push("Pinler:");
    for (const [k, p] of pins.slice(0, 24)) {
      const s = p.samples.length ? " · ilk değişimler " + p.samples.map(([t, v]) => `${t}ms→${v}`).join(", ") : "";
      L.push(`- ${k} [${p.mode}] son=${p.final}, ${p.changes} değişim${s}`);
    }
  }
  for (const [id, c] of Object.entries(sum.comps || {})) {
    if (c.kind === "servo") L.push(`- Servo ${id}: son açı ${c.angle}°${c.moves?.length ? " · " + c.moves.map(([t, a]) => `${t}ms→${a}°`).join(", ") : ""}`);
    else if (c.kind === "lcd") L.push(`- LCD ${id}: ${JSON.stringify(c.rows)}${c.backlight === false ? " (arka ışık kapalı)" : ""}`);
    else if (c.kind === "oled") L.push(`- OLED ${id}: metin ${JSON.stringify((c.ops || []).filter((o) => o[0] === "text").map((o) => o[5]).join(" | ").slice(0, 200))}`);
    else if (c.kind === "pixels") L.push(`- NeoPixel ${id}: ${c.colors?.length || 0} piksel, ilk renkler ${(c.colors || []).slice(0, 8).map((x) => "#" + x.toString(16).padStart(6, "0")).join(" ")}`);
    else if (c.kind === "tone") L.push(`- Buzzer ${id}: son frekans ${c.freq} Hz${c.events?.length ? " · " + c.events.map(([t, f]) => `${t}ms→${f}Hz`).join(", ") : ""}`);
    else if (c.kind === "speaker") L.push(c.peak ? `- Hoparlör ${id} (I2S, ${c.rate} Hz): ${c.from}–${c.to} ms arasında ses, en yüksek seviye %${c.peak} · ${c.steps.map(([t, l, f]) => `${t}ms→%${l} ${f}Hz`).join(", ")}` : `- Hoparlör ${id} (I2S): ses çıkmadı`);
    else if (c.kind === "web") L.push(`- Web sunucusu (port ${c.port}): yollar ${(c.routes || []).join(", ")}${c.path ? ` · son istek ${c.path} → ${c.code} ${c.body.slice(0, 160)}` : ""}`);
    else if (c.kind === "keypad") L.push(`- Tuş takımı: son tuş ${c.last || "yok"}`);
    else if (c.kind === "stepper") L.push(`- Step motor ${id}: konum ${c.position} adım`);
    else if (c.kind === "motor") L.push(`- Motor ${id}: hız ${c.speed}`);
    else if (c.kind === "seg4") L.push(`- 4 haneli gösterge ${id}: "${c.text}"`);
    else if (c.kind === "ir" && c.last != null) L.push(`- Kumanda alıcısı: son tuş 0x${Number(c.last).toString(16).toUpperCase()}`);
    else if (c.kind === "rfid" && c.last) L.push(`- Kart okuyucu: son kart ${c.last}`);
    else if (c.kind === "rtc" && c.set) L.push(`- Saat modülü: ${c.set}`);
    else if (c.kind === "rgb") L.push(`- RGB LED ${id}: ${JSON.stringify(c.color)}`);
  }
  if (sum.serial) L.push("Seri çıktı:\n" + sum.serial.slice(0, 2500) + (sum.serial.length > 2500 ? "\n…" : ""));
  else L.push("Seri çıktı yok.");
  if (sum.warnings?.length) L.push("Uyarılar: " + sum.warnings.join(" · "));
  return L.join("\n");
}
