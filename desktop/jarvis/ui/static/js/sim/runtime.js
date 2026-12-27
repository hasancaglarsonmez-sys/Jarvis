// Arduino yürütme ortamı: transpile() çıktısını SimState üzerinde çalıştırır.
// Arduino API'si (pinMode, digitalWrite, analogRead, millis, Serial…) ve yaygın kütüphanelerin taklitleri.
import { transpile } from "./arduino.js";
import { SimState, StopSim } from "./state.js";

const BOARD_INFO = {
  uno: { a0: 14, analogs: 6, adc: 1023, led: 13 }, nano: { a0: 14, analogs: 8, adc: 1023, led: 13 },
  leonardo: { a0: 18, analogs: 6, adc: 1023, led: 13 }, mega: { a0: 54, analogs: 16, adc: 1023, led: 13 },
  esp32: { a0: 36, analogs: 0, adc: 4095, led: 2, gpio: true }, esp32s3: { a0: 1, analogs: 0, adc: 4095, led: 2, gpio: true },
  esp8266: { a0: 17, analogs: 1, adc: 1023, led: 2, gpio: true }, pico: { a0: 26, analogs: 3, adc: 1023, led: 25, gpio: true },
};

const fmtNum = (v, f) => {
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v && typeof v === "object" && v.base == null && !Array.isArray(v)) return String(v);
  if (Array.isArray(v)) { const z = v.indexOf(0); return String.fromCharCode(...(z < 0 ? v : v.slice(0, z)).map(Number)); }
  if (typeof v !== "number") return String(v);
  if (f && typeof f === "object") return Math.trunc(v >>> 0 === v || v >= 0 ? v : v >>> 0).toString(f.base).toUpperCase();
  if (typeof f === "number") return v.toFixed(f);
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
};

function printf(fmt, ...a) {
  let i = 0;
  return String(fmt).replace(/%([-+ 0#]*)(\d*)(?:\.(\d+))?(l{0,2}|h)?([diufxXsceEgp%])/g, (m, fl, w, p, _l, c) => {
    if (c === "%") return "%";
    let v = a[i++], s; if (Array.isArray(v)) v = fmtNum(v);
    if (c === "d" || c === "i" || c === "u") s = String(Math.trunc(Number(v) || 0));
    else if (c === "f" || c === "e" || c === "E" || c === "g") s = (Number(v) || 0).toFixed(p ? +p : 6);
    else if (c === "x" || c === "X") { s = (Math.trunc(Number(v) || 0) >>> 0).toString(16); if (c === "X") s = s.toUpperCase(); }
    else if (c === "c") s = typeof v === "number" ? String.fromCharCode(v) : String(v ?? "");
    else s = String(v ?? "");
    if (w && s.length < +w) s = fl.includes("-") ? s.padEnd(+w) : s.padStart(+w, fl.includes("0") && c !== "s" ? "0" : " ");
    return s;
  });
}

/** Arduino String(): String(3.14159, 3), String(255, HEX) */
function makeString(v = "", f) {
  if (arguments.length === 0) return "";
  return fmtNum(v, f);
}
function installStringProto() {
  const P = String.prototype;
  const def = (n, f) => { if (!Object.prototype.hasOwnProperty.call(P, n)) Object.defineProperty(P, n, { value: f, configurable: true, writable: true }); };
  def("toInt", function () { return parseInt(this, 10) || 0; });
  def("toFloat", function () { return parseFloat(this) || 0; });
  def("toDouble", function () { return parseFloat(this) || 0; });
  def("equals", function (o) { return String(this) === String(o); });
  def("equalsIgnoreCase", function (o) { return String(this).toLowerCase() === String(o).toLowerCase(); });
  def("c_str", function () { return String(this); });
  def("compareTo", function (o) { return String(this) < String(o) ? -1 : String(this) > String(o) ? 1 : 0; });
  def("remove", function (i, n) { return String(this).slice(0, i) + (n == null ? "" : String(this).slice(i + n)); });
  def("concat", P.concat);
}

const CH = (x) => (typeof x === "number" ? String.fromCharCode(x) : String(x));
/** C metni: char dizisi ([72, 105, 0]) ya da String → JS metni. */
const TXT = (x) => (Array.isArray(x) ? fmtNum(x) : typeof x === "number" ? String.fromCharCode(x) : String(x ?? ""));
/** Metni char dizisine yazar (snprintf, strcpy, dtostrf…). */
const putStr = (buf, t, max = Infinity) => { if (Array.isArray(buf)) { const n = Math.min(t.length, max - 1, Math.max(buf.length - 1, 0)); for (let i = 0; i < n; i++) buf[i] = t.charCodeAt(i) & 255; if (buf.length) buf[n] = 0; } return t; };

/** Kodu çevirip çalıştırır. emit: arayüze olay; fast: sanal zamanda başsız çalışma. */
export async function runArduino({ code, board = "uno", fast = false, seconds = 5, inputs = [], emit = () => {}, onState, hooks = {} }) {
  installStringProto();
  const B = BOARD_INFO[String(board).toLowerCase()] || BOARD_INFO.uno;
  const st = new SimState({ emit, fast, durationMs: Math.max(100, Math.min(120000, seconds * 1000)), inputs });
  onState?.(st);
  let tr;
  try { tr = transpile(code, { board }); }
  catch (e) { st.error = "Kod çevrilemedi: " + e.message; emit({ type: "error", text: st.error }); return st.summary(); }
  for (const w of tr.warnings) st.warn(w);

  // pin numarası → anahtar ("D13", "A0", "GPIO2")
  const key = (p) => {
    if (typeof p === "string") return p.toUpperCase();
    p = Math.trunc(Number(p));
    if (B.gpio) return "GPIO" + p;
    if (p >= B.a0 && p < B.a0 + Math.max(B.analogs, 1)) return "A" + (p - B.a0);
    return "D" + p;
  };
  const isr = new Map();   // pin → { fn, mode }
  const pendingIsr = [];
  st.listeners.push((k) => {
    if (!k || !isr.has(k)) return;
    const { fn, mode, last } = isr.get(k);
    const v = st.readDigital(k);
    if (v === last) return;
    isr.get(k).last = v;
    if (mode === 1 || (mode === 3 && v) || (mode === 2 && !v) || (mode === 0 && !v)) pendingIsr.push(fn);
  });
  st.midSleep = () => runIsrs();
  const runIsrs = async () => { while (pendingIsr.length) { const f = pendingIsr.shift(); try { await f(); } catch (e) { if (e?.stopSim) throw e; st.warn("Kesme hatası: " + e.message); } } };

  // ------------------------------------------------------------- Serial
  const mkSerial = (name) => ({
    begin() {}, end() {}, setTimeout() {}, flush() {},
    print(v, f) { st.print(fmtNum(v, f)); },
    println(v = "", f) { st.print(fmtNum(v, f) + "\r\n"); },
    write(v) { st.print(typeof v === "number" ? String.fromCharCode(v) : String(v)); return 1; },
    printf(fmt, ...a) { st.print(printf(fmt, ...a)); },
    available() { return st.inputs.serial.length; },
    read() { if (!st.inputs.serial) return -1; const c = st.inputs.serial.charCodeAt(0); st.inputs.serial = st.inputs.serial.slice(1); return c; },
    peek() { return st.inputs.serial ? st.inputs.serial.charCodeAt(0) : -1; },
    async readString() { await st.sleepUs(st.inputs.serial ? 1000 : 1000 * 1000); const s = st.inputs.serial; st.inputs.serial = ""; return s; },
    async readStringUntil(t) {
      const ch = typeof t === "number" ? String.fromCharCode(t) : String(t);
      const until = st.nowUs() + 1e6;
      while (!st.inputs.serial.includes(ch) && st.nowUs() < until) await st.sleepUs(5000);
      const i = st.inputs.serial.indexOf(ch);
      const s = i < 0 ? st.inputs.serial : st.inputs.serial.slice(0, i);
      st.inputs.serial = i < 0 ? "" : st.inputs.serial.slice(i + 1);
      return s;
    },
    async parseInt() { const s = await this.readStringUntil("\n"); return parseInt(s, 10) || 0; },
    async parseFloat() { const s = await this.readStringUntil("\n"); return parseFloat(s) || 0; },
    toString() { return name; },
    valueOf() { return 1; },
  });
  const Serial = mkSerial("Serial");

  // ----------------------------------------------------------- kütüphaneler
  const LIBS = {
    Servo: class {
      constructor() { this.pin = null; this.angle = 90; }
      attach(p) { this.pin = key(p); st.setMode(this.pin, "SERVO"); st.comp("servo:" + this.pin, "servo", { pin: this.pin, angle: this.angle }); return 1; }
      write(a) { a = Number(a); if (a > 180) return this.writeMicroseconds(a); this.angle = Math.round(Math.max(0, Math.min(180, a))); if (this.pin) st.comp("servo:" + this.pin, "servo", { pin: this.pin, angle: this.angle }); }
      writeMicroseconds(us) { this.write(Math.round(((Number(us) - 544) / (2400 - 544)) * 180)); }
      read() { return this.angle; } attached() { return this.pin != null; } detach() { this.pin = null; }
    },
    LiquidCrystal_I2C: null, LiquidCrystal: null, hd44780_I2Cexp: null,
    Adafruit_SSD1306: null, Adafruit_SH1106G: null,
    DHT: class {
      constructor(pin, type = 22) { this.pin = key(pin); this.type = type; st.comp("dht:" + this.pin, "dht", { pin: this.pin, type }); }
      begin() {} read() { return true; }
      readTemperature(f = false) { const t = st.inputs.dht.temp; return f === true ? t * 1.8 + 32 : t; }
      readHumidity() { return st.inputs.dht.hum; }
      computeHeatIndex(t) { return t; }
      convertCtoF(c) { return c * 1.8 + 32; }
    },
    DHTesp: class {
      setup(pin) { this.pin = key(pin); st.comp("dht:" + this.pin, "dht", { pin: this.pin, type: 22 }); }
      getTemperature() { return st.inputs.dht.temp; } getHumidity() { return st.inputs.dht.hum; }
      getTempAndHumidity() { return { temperature: st.inputs.dht.temp, humidity: st.inputs.dht.hum }; }
      getStatusString() { return "OK"; }
    },
    NewPing: class {
      constructor(trig, echo, max = 400) { this.echo = key(echo); this.max = max; st.comp("sonar:" + this.echo, "sonar", { pin: this.echo, trig: key(trig) }); }
      ping_cm() { const d = st.distance(this.echo); return d > this.max ? 0 : Math.round(d); }
      ping_in() { return Math.round(this.ping_cm() / 2.54); }
      ping() { return Math.round(st.distance(this.echo) * 58.3); }
      ping_median() { return this.ping(); }
      convert_cm(us) { return Math.round(us / 58.3); }
    },
    Adafruit_NeoPixel: class {
      constructor(n = 8, pin = 6) { this.n = n; this.pin = key(pin); this.buf = new Array(n).fill(0); this.bri = 255; }
      begin() { st.comp("pixels:" + this.pin, "pixels", { pin: this.pin, colors: this.buf.slice() }); }
      show() { const k = this.bri / 255; st.comp("pixels:" + this.pin, "pixels", { pin: this.pin, colors: this.buf.map((c) => scaleRGB(c, k)) }); }
      setPixelColor(i, r, g, b) { if (i < 0 || i >= this.n) return; this.buf[i] = g === undefined ? (r >>> 0) & 0xffffff : rgb(r, g, b); }
      getPixelColor(i) { return this.buf[i] || 0; }
      fill(c = 0, first = 0, count = 0) { for (let i = first; i < (count ? first + count : this.n); i++) this.buf[i] = c; }
      clear() { this.buf.fill(0); } setBrightness(b) { this.bri = b; } getBrightness() { return this.bri; }
      numPixels() { return this.n; } Color(r, g, b) { return rgb(r, g, b); } ColorHSV(h, s, v) { return hsv(h, s, v); } gamma32(c) { return c; }
      canShow() { return true; } updateLength(n) { this.n = n; this.buf.length = n; }
    },
    Stepper: class {
      constructor(steps = 200, ...pins) { this.steps = steps; this.rpm = 10; this.pos = 0; this.id = "stepper:" + key(pins[0] ?? 8); st.comp(this.id, "stepper", { position: 0, steps }); }
      setSpeed(r) { this.rpm = Math.max(0.1, Number(r)); }
      async step(n) { this.pos += n; const ms = Math.abs(n) * 60000 / (this.steps * this.rpm); st.comp(this.id, "stepper", { position: this.pos, steps: this.steps }); await st.sleepUs(ms * 1000); }
    },
    AccelStepper: class {
      constructor(type, p1 = 2) { this.pos = 0; this.target = 0; this.id = "stepper:" + key(p1); st.comp(this.id, "stepper", { position: 0, steps: 200 }); }
      setMaxSpeed() {} setAcceleration() {} setSpeed() {}
      moveTo(t) { this.target = t; } move(d) { this.target = this.pos + d; }
      run() { if (this.pos !== this.target) { this.pos += Math.sign(this.target - this.pos); st.comp(this.id, "stepper", { position: this.pos, steps: 200 }); } return this.pos !== this.target; }
      runSpeed() { return this.run(); } distanceToGo() { return this.target - this.pos; } currentPosition() { return this.pos; } setCurrentPosition(p) { this.pos = this.target = p; }
      async runToNewPosition(p) { this.target = p; while (this.run()) await st.tick(1000); }
    },
    SoftwareSerial: class { constructor() { return mkSerial("SoftwareSerial"); } },
    // Tuş takımı: girdi { key: "5" } sırayla okunur
    Keypad: class {
      constructor(map, r, c, rows = 4, cols = 4) { this.id = "keypad:1"; st.comp(this.id, "keypad", { rows, cols, last: "" }); }
      getKey() { const k = st.inputs.keys[0] || ""; if (!k) return 0; st.inputs.keys = st.inputs.keys.slice(1); st.comp(this.id, "keypad", { last: k }); return k.charCodeAt(0); }
      async waitForKey() { while (!st.inputs.keys) await st.tick(5000); return this.getKey(); }
      setDebounceTime() {} setHoldTime() {} addEventListener() {} getState() { return 0; } isPressed(k) { return st.inputs.keys[0] === CH(k); } begin() {}
    },
    Adafruit_MPU6050: class {
      begin() { st.comp("mpu:1", "mpu", { accel: st.inputs.accel.slice(), gyro: st.inputs.gyro.slice() }); return true; }
      getEvent(a, g, t) { const [x, y, z] = st.inputs.accel, [p, q, r] = st.inputs.gyro; if (a) a.acceleration = { x, y, z }; if (g) g.gyro = { x: p, y: q, z: r }; if (t) t.temperature = st.inputs.dht.temp; return true; }
      setAccelerometerRange() {} setGyroRange() {} setFilterBandwidth() {} setCycleRate() {} enableSleep() {}
    },
    // I2S hoparlör: örnekler gerçek süresinde akar; panel çalar, başsız modda seviyesi ve frekansı ölçülür
    I2SClass: class {
      constructor() { this.rate = 16000; this.ch = 2; this.end_ = 0; this.id = "speaker:i2s"; }
      setPins(bclk, lrc, dout) { this.pins = [bclk, lrc, dout]; } setTimeout() {} setPinsPdmTx() {} setPinsPdmRx() {}
      begin(mode, rate = 16000, width, slot = 2) { this.rate = Number(rate) || 16000; this.ch = slot === 1 ? 1 : 2; st.comp(this.id, "speaker", { rate: this.rate, pins: (this.pins || []).map(key), level: 0, freq: 0 }); return true; }
      end() { return true; } flush() {} available() { return 0; } read() { return 0; } lastError() { return 0; }
      async write(buf, size) {
        if (!Array.isArray(buf)) return 1;
        const n = Math.min(buf.length, size ? Math.floor(size / 2) : buf.length), frames = Math.floor(n / this.ch), now = st.nowUs();
        const pcm = new Int16Array(frames); for (let i = 0; i < frames; i++) pcm[i] = Math.max(-32768, Math.min(32767, buf[i * this.ch] | 0));
        st.audio(pcm, this.rate, this.id);
        this.end_ = Math.max(this.end_, now) + (frames / this.rate) * 1e6;
        const ahead = this.end_ - now - (st.fast ? 60000 : 90000); if (ahead > 0) await st.sleepUs(ahead); else await st.tick(20);   // DMA tamponu doluysa bekler
        return n * 2;
      }
    },
    // Web sunucusu: girdi { http: "/ates?guc=80" } gerçek bir istek gibi işlenir
    WebServer: class {
      constructor(port = 80) { this.port = port; this.routes = []; this.id = "web:" + port; this.q = {}; }
      on(path, m, fn, _up) { this.routes.push({ path: TXT(path), method: typeof m === "number" ? m : 0, fn: typeof m === "function" ? m : fn }); } onNotFound(fn) { this.nf = fn; }
      begin() { st.comp(this.id, "web", { port: this.port, routes: this.routes.map((r) => r.path) }); } close() {} stop() {} enableCORS() {} collectHeaders() {}
      async handleClient() {
        const r = st.inputs.http.shift(); if (r === undefined) { return; }
        const [path, qs = ""] = String(r).split("?"); this.path = path; this.q = Object.fromEntries(new URLSearchParams(qs)); this.sent = null;
        const h = this.routes.find((x) => x.path === path); if (h?.fn) await h.fn(); else if (this.nf) await this.nf(); else this.sent = { code: 404, body: "" };
        st.comp(this.id, "web", { path: String(r), code: this.sent?.code ?? 0, body: String(this.sent?.body ?? "").slice(0, 400) });
      }
      send(code, type, body = "") { this.sent = { code, body: TXT(body) }; } send_P(code, type, body = "") { this.send(code, type, body); } sendHeader() {} sendContent() {} setContentLength() {} streamFile() {}
      arg(n) { return typeof n === "number" ? Object.values(this.q)[n] ?? "" : this.q[TXT(n)] ?? ""; } argName(i) { return Object.keys(this.q)[i] ?? ""; } hasArg(n) { return TXT(n) in this.q; } args() { return Object.keys(this.q).length; }
      uri() { return this.path; } method() { return 1; } header() { return ""; } hasHeader() { return false; } authenticate() { return true; } requestAuthentication() {} client() { return LIBS.WiFiClient ? new LIBS.WiFiClient() : {}; }
    },
    Preferences: class {
      constructor() { this.m = {}; } begin() { return true; } end() {} clear() { this.m = {}; }
      getInt(k, d = 0) { return this.m[k] ?? d; } putInt(k, v) { this.m[k] = v; } getString(k, d = "") { return this.m[k] ?? d; } putString(k, v) { this.m[k] = v; }
      getFloat(k, d = 0) { return this.m[k] ?? d; } putFloat(k, v) { this.m[k] = v; } getBool(k, d = false) { return this.m[k] ?? d; } putBool(k, v) { this.m[k] = v; }
    },
  };
  LIBS.ESP8266WebServer = LIBS.WebServer;
  // Kızılötesi alıcı (IRremote 4: IrReceiver · eski: IRrecv). Girdi { ir: 0x45 } bir tuş basışıdır.
  const IrReceiver = { pin: null, decodedIRData: { command: 0, address: 0, protocol: 8, decodedRawData: 0, flags: 0 },
    begin(p) { this.pin = key(p); st.setMode(this.pin, "INPUT"); st.comp("ir:" + this.pin, "ir", { pin: this.pin, last: null }); }, enableIRIn() {}, setReceivePin(p) { this.pin = key(p); }, start() {}, stop() {}, resume() { this.got = false; }, isIdle() { return true; }, printIRResultShort() {}, end() {},
    decode(out) { if (!st.inputs.ir.length) return false; const c = st.inputs.ir.shift(); Object.assign(this.decodedIRData, { command: c, address: 0, decodedRawData: ((c ^ 255) << 24) | (c << 16) | 0xff00 }); if (out) { out.command = c; out.value = this.decodedIRData.decodedRawData >>> 0; } st.comp("ir:" + this.pin, "ir", { last: c }); return true; } };
  LIBS.IRrecv = class { constructor(p) { IrReceiver.begin(p); return IrReceiver; } };
  // Kart okuyucu: girdi { card: "A1B2C3D4" }
  LIBS.MFRC522 = class {
    constructor(ss) { this.id = "rfid:" + key(ss); this.uid = { size: 0, uidByte: [], sak: 8 }; } PCD_Init() { st.comp(this.id, "rfid", { last: "" }); } PCD_DumpVersionToSerial() {} PCD_SetAntennaGain() {} PICC_HaltA() { return 0; } PCD_StopCrypto1() {}
    PICC_IsNewCardPresent() { return st.inputs.cards.length > 0; }
    PICC_ReadCardSerial() { const c = st.inputs.cards.shift(); if (!c) return false; this.uid.uidByte = (c.match(/[0-9a-f]{2}/gi) || ["01"]).slice(0, 10).map((x) => parseInt(x, 16)); this.uid.size = this.uid.uidByte.length; st.comp(this.id, "rfid", { last: c.toUpperCase() }); return true; }
  };
  // Terazi: girdi { weight: gram }; açılıştaki tare() o anki ağırlığı sıfır sayar
  LIBS.HX711 = class {
    constructor() { this.zero = 0; this.k = 1; } begin(dt) { this.id = "weight:" + key(dt); st.comp(this.id, "weight", { pin: key(dt) }); } is_ready() { return true; } wait_ready() {} wait_ready_timeout() { return true; } wait_ready_retry() { return true; } set_gain() {} power_down() {} power_up() {}
    set_scale(k = 1) { this.k = Number(k) || 1; } get_scale() { return this.k; } tare() { this.zero = st.inputs.weight; } set_offset() {} get_offset() { return 0; } get_units() { return st.inputs.weight - this.zero; } get_value() { return this.get_units() * this.k; } read() { return Math.round(st.inputs.weight * this.k); } read_average() { return this.read(); }
  };
  LIBS.OneWire = class { constructor(p) { this.pin = key(p); } reset() { return 1; } search() { return 0; } reset_search() {} write() {} read() { return 0; } select() {} skip() {} };
  // Su sıcaklığı: girdi { water_temp: derece }
  LIBS.DallasTemperature = class {
    constructor(w) { this.w = w; this.wait = true; } begin() { st.comp("wtemp:" + (this.w?.pin || "D2"), "wtemp", { pin: this.w?.pin || "D2" }); } setWaitForConversion(v) { this.wait = !!v; } setResolution() {} getDeviceCount() { return 1; } getAddress() { return true; } isConversionComplete() { return true; }
    async requestTemperatures() { if (this.wait) await st.sleepUs(750000); return true; } getTempCByIndex() { return st.inputs.wtemp; } getTempFByIndex() { return st.inputs.wtemp * 1.8 + 32; } getTempC() { return st.inputs.wtemp; }
  };
  LIBS.Adafruit_BME280 = class { begin() { st.comp("dht:bme", "dht", { pin: "bme", type: 22 }); return true; } readTemperature() { return st.inputs.dht.temp; } readHumidity() { return st.inputs.dht.hum; } readPressure() { return 101325; } readAltitude() { return 0; } setSampling() {} takeForcedMeasurement() { return true; } };
  LIBS.TM1637Display = class {
    constructor(clk) { this.id = "seg4:" + key(clk); this.t = "    "; } _e(t) { this.t = t; st.comp(this.id, "seg4", { text: t, bright: this.b ?? 5 }); } setBrightness(b) { this.b = b; this._e(this.t); } clear() { this._e("    "); }
    showNumberDec(n, zeros = false, len = 4, pos = 0) { const s = String(Math.trunc(Number(n) || 0)).slice(-len).padStart(len, zeros ? "0" : " "); this._e((" ".repeat(pos) + s).padEnd(4).slice(0, 4)); } showNumberDecEx(n, dots = 0, zeros = false, len = 4, pos = 0) { this.showNumberDec(n, zeros, len, pos); if (dots) this._e(this.t.slice(0, 2) + ":" + this.t.slice(2)); }
    encodeDigit(d) { return [63, 6, 91, 79, 102, 109, 125, 7, 127, 111][d & 15] ?? 0; } setSegments(a) { this._e((Array.isArray(a) ? a : []).slice(0, 4).map((x) => { const i = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111].indexOf(x & 127); return i >= 0 ? String(i) : x ? "\u25a0" : " "; }).join("").padEnd(4)); }
  };
  // Saat modülü (RTClib): girdi { clock: "08:30" }; ayarlanmamışsa 12:00'dan başlar
  const dateTime = (min, day = 0) => { const D = new Date(Date.UTC(2026, 0, 5 + day)), m = ((Math.floor(min) % 1440) + 1440) % 1440, s = Math.floor((min - Math.floor(min)) * 60); return { hour: () => Math.floor(m / 60), minute: () => m % 60, second: () => s, day: () => D.getUTCDate(), month: () => D.getUTCMonth() + 1, year: () => D.getUTCFullYear(), dayOfTheWeek: () => D.getUTCDay(), unixtime: () => D.getTime() / 1000 + m * 60 + s, twelveHour: () => m / 60 % 12 || 12, isPM: () => (m >= 720 ? 1 : 0), toString: () => `${D.getUTCFullYear()}-${D.getUTCMonth() + 1}-${D.getUTCDate()} ${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`, isValid: () => true }; };
  const wall = () => { const t = st.wallMinutes(); return dateTime(t, st.inputs.clock.day + Math.floor(t / 1440)); };
  LIBS.RTC_DS3231 = LIBS.RTC_DS1307 = LIBS.RTC_Millis = class { begin() { st.comp("rtc:1", "rtc", {}); return true; } lostPower() { return false; } isrunning() { return true; } adjust() {} now() { return wall(); } getTemperature() { return st.inputs.dht.temp; } disable32K() {} writeSqwPinMode() {} clearAlarm() {} disableAlarm() {} };
  // LCD 16x2 / 20x4
  class LCD {
    constructor(...a) {
      this.id = "lcd:" + (LCD.n = (LCD.n || 0) + 1);
      this.cols = 16; this.rows = 2;
      if (a.length === 3 && a[0] > 7) { this.cols = a[1]; this.rows = a[2]; }
      this.grid = []; this.cx = 0; this.cy = 0; this.bl = true; this.on = true;
      this._reset();
    }
    _reset() { this.grid = Array.from({ length: this.rows }, () => new Array(this.cols).fill(" ")); this.cx = this.cy = 0; }
    _emit() { st.comp(this.id, "lcd", { rows: this.grid.map((r) => r.join("")), cols: this.cols, backlight: this.bl, display: this.on }); }
    begin(c, r) { if (c) { this.cols = c; this.rows = r || 2; } this._reset(); this._emit(); return 1; }
    init() { this._reset(); this._emit(); } backlight() { this.bl = true; this._emit(); } noBacklight() { this.bl = false; this._emit(); }
    setBacklight(v) { this.bl = !!v; this._emit(); }
    clear() { this._reset(); this._emit(); } home() { this.cx = this.cy = 0; }
    setCursor(c, r) { this.cx = Math.max(0, c | 0); this.cy = Math.max(0, Math.min(this.rows - 1, r | 0)); }
    print(v, f) { for (const ch of fmtNum(v, f)) this._put(ch); this._emit(); return 1; }
    write(v) { this._put(typeof v === "number" ? (v < 8 ? "█" : String.fromCharCode(v)) : String(v)); this._emit(); return 1; }
    _put(ch) { if (ch === "\n" || ch === "\r") return; if (this.cx < this.cols && this.grid[this.cy]) this.grid[this.cy][this.cx] = ch === "\u00df" || ch === "\u00b0" ? "°" : ch; this.cx++; }
    display() { this.on = true; this._emit(); } noDisplay() { this.on = false; this._emit(); }
    createChar() {} cursor() {} noCursor() {} blink() {} noBlink() {} autoscroll() {} noAutoscroll() {} leftToRight() {} rightToLeft() {}
    scrollDisplayLeft() { for (const r of this.grid) r.push(r.shift()); this._emit(); }
    scrollDisplayRight() { for (const r of this.grid) r.unshift(r.pop()); this._emit(); }
  }
  LIBS.LiquidCrystal = LIBS.LiquidCrystal_I2C = LIBS.hd44780_I2Cexp = LCD;
  // OLED 128x64 (Adafruit GFX benzeri)
  class OLED {
    constructor(w = 128, h = 64) { this.w = typeof w === "number" ? w : 128; this.h = typeof h === "number" ? h : 64; this.ops = []; this.sz = 1; this.cx = 0; this.cy = 0; this.col = 1; this.id = "oled:" + (OLED.n = (OLED.n || 0) + 1); }
    begin() { st.comp(this.id, "oled", { w: this.w, h: this.h, ops: [] }); return true; }
    clearDisplay() { this.ops = []; this.cx = this.cy = 0; } clear() { this.clearDisplay(); }
    display() { st.comp(this.id, "oled", { w: this.w, h: this.h, ops: this.ops.slice(-600) }); }
    setTextSize(s) { this.sz = Math.max(1, s | 0); } setTextColor(c) { this.col = c; } setCursor(x, y) { this.cx = x; this.cy = y; }
    setTextWrap() {} setRotation() {} cp437() {} setFont() {} invertDisplay() {} dim() {} startscrollright() {} startscrollleft() {} stopscroll() {}
    print(v, f) {
      const parts = fmtNum(v, f).split("\n");
      parts.forEach((line, i) => {
        if (line) { this.ops.push(["text", this.cx, this.cy, this.sz, this.col, line]); this.cx += line.length * 6 * this.sz; }
        if (i < parts.length - 1) { this.cx = 0; this.cy += 8 * this.sz; }
      });
    }
    println(v = "", f) { this.print(v, f); this.cx = 0; this.cy += 8 * this.sz; }
    write(c) { this.print(typeof c === "number" ? String.fromCharCode(c) : c); }
    drawPixel(x, y, c = 1) { this.ops.push(["px", x, y, c]); }
    drawLine(x0, y0, x1, y1, c = 1) { this.ops.push(["line", x0, y0, x1, y1, c]); }
    drawFastHLine(x, y, w, c = 1) { this.drawLine(x, y, x + w - 1, y, c); } drawFastVLine(x, y, h, c = 1) { this.drawLine(x, y, x, y + h - 1, c); }
    drawRect(x, y, w, h, c = 1) { this.ops.push(["rect", x, y, w, h, c]); } fillRect(x, y, w, h, c = 1) { this.ops.push(["frect", x, y, w, h, c]); }
    drawRoundRect(x, y, w, h, r, c = 1) { this.drawRect(x, y, w, h, c); } fillRoundRect(x, y, w, h, r, c = 1) { this.fillRect(x, y, w, h, c); }
    drawCircle(x, y, r, c = 1) { this.ops.push(["circ", x, y, r, c]); } fillCircle(x, y, r, c = 1) { this.ops.push(["fcirc", x, y, r, c]); }
    drawTriangle(a, b, c2, d, e, f, c = 1) { this.drawLine(a, b, c2, d, c); this.drawLine(c2, d, e, f, c); this.drawLine(e, f, a, b, c); }
    fillTriangle(...a) { this.drawTriangle(...a); }
    drawBitmap(x, y, bmp, w, h, c = 1) { this.ops.push(["rect", x, y, w, h, c]); }
    fillScreen(c) { this.ops = c ? [["frect", 0, 0, this.w, this.h, 1]] : []; }
    width() { return this.w; } height() { return this.h; }
    getTextBounds(s, x, y) { return [x, y, String(s).length * 6 * this.sz, 8 * this.sz]; }
  }
  LIBS.Adafruit_SSD1306 = LIBS.Adafruit_SH1106G = OLED;
  // FastLED
  const CRGB = (r = 0, g = 0, b = 0) => (g === undefined && typeof r === "number" ? r : rgb(r, g, b));
  const CHSV = (h, s, v) => hsv((h / 255) * 65535, s, v);
  const ledArrays = [];
  const FastLED = {
    addLeds(tpl, arr, n) { const pin = key(tpl.find((x) => typeof x === "number") ?? 6); ledArrays.push({ arr, n: n || arr.length, pin }); return { setCorrection() { return this; }, setDither() { return this; } }; },
    show() { for (const { arr, n, pin } of ledArrays) st.comp("pixels:" + pin, "pixels", { pin, colors: arr.slice(0, n).map((c) => (typeof c === "number" ? c : 0) & 0xffffff).map((c) => scaleRGB(c, this.bri / 255)) }); },
    clear(show = false) { for (const { arr } of ledArrays) arr.fill(0); if (show) this.show(); },
    setBrightness(b) { this.bri = b; }, bri: 255, delay: async (ms) => { FastLED.show(); await st.sleepUs(ms * 1000); },
  };
  const fill_solid = (arr, n, c) => { for (let i = 0; i < n; i++) arr[i] = c; };
  const fill_rainbow = (arr, n, hue = 0, d = 5) => { for (let i = 0; i < n; i++) arr[i] = CHSV((hue + i * d) & 255, 255, 255); };
  const fadeToBlackBy = (arr, n, by) => { for (let i = 0; i < n; i++) arr[i] = scaleRGB(arr[i] || 0, 1 - by / 255); };

  const stubs = new Set();
  function __new(cls, args) {
    const C = LIBS[cls];
    if (C) return new C(...args);
    if (!stubs.has(cls)) { stubs.add(cls); st.warn(`"${cls}" kütüphanesi simülasyonda taklit ediliyor (çağrılar 0 döndürür).`); }
    return new Proxy({}, { get: (t, p) => (p === Symbol.toPrimitive ? () => 0 : p === "then" ? undefined : (t[p] ??= () => 0)) });
  }
  const arr = (init, ...dims) => {
    const make = (lvl) => Array.from({ length: Number(dims[lvl]) || 0 }, () => (lvl + 1 < dims.length ? make(lvl + 1) : 0));
    if (!init) return make(0);
    const pad = (a, lvl) => {
      if (!Array.isArray(a)) return a;
      const n = Math.max(a.length, Number(dims[lvl]) || 0);
      const out = a.map((x) => pad(x, lvl + 1));
      while (out.length < n) out.push(lvl + 1 < dims.length ? make(lvl + 1) : 0);
      return out;
    };
    return pad(init, 0);
  };

  // ------------------------------------------------------------ çekirdek API
  const A = {};
  for (let i = 0; i < Math.max(B.analogs, 8); i++) A["A" + i] = B.gpio ? (B.analogs ? B.a0 + i : [36, 39, 34, 35, 32, 33, 25, 26][i] ?? i) : B.a0 + i;
  const tones = {};
  const api = {
    HIGH: 1, LOW: 0, INPUT: 0, OUTPUT: 1, INPUT_PULLUP: 2, INPUT_PULLDOWN: 3, LED_BUILTIN: B.led, CHANGE: 1, FALLING: 2, RISING: 3,
    LSBFIRST: 0, MSBFIRST: 1, HEX: { base: 16 }, DEC: { base: 10 }, BIN: { base: 2 }, OCT: { base: 8 }, PI: Math.PI, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2,
    DEG_TO_RAD: Math.PI / 180, RAD_TO_DEG: 180 / Math.PI, DHT11: 11, DHT22: 22, DHT21: 21, AM2301: 21,
    NEO_GRB: 1, NEO_RGB: 2, NEO_GRBW: 3, NEO_KHZ800: 0, NEO_KHZ400: 0, SSD1306_SWITCHCAPVCC: 2, SSD1306_WHITE: 1, SSD1306_BLACK: 0, WHITE: 1, BLACK: 0, SH110X_WHITE: 1,
    WS2812B: "WS2812B", WS2812: "WS2812", NEOPIXEL: "NEOPIXEL", WS2811: "WS2811", GRB: "GRB", RGB: "RGB", BRG: "BRG",
    WL_CONNECTED: 3, WL_DISCONNECTED: 6, WIFI_STA: 1, WIFI_AP: 2, true: true, false: false, NAN: NaN, INFINITY: Infinity, __DATE__: "Jan 05 2026", __TIME__: "12:00:00", __FILE__: "proje.ino", ENABLE_LED_FEEDBACK: true, DISABLE_LED_FEEDBACK: false, USE_DEFAULT_FEEDBACK_LED_PIN: 0, ...A,
    IrReceiver, DateTime: (h, m, s, H = 0, M = 0) => (typeof h === "string" ? wall() : dateTime(H * 60 + M)), TimeSpan: (d = 0, h = 0, m = 0, s = 0) => d * 86400 + h * 3600 + m * 60 + s, IPAddress: (...a) => a.join("."), getLocalTime: (t) => { const w = wall(); if (t) Object.assign(t, { tm_hour: w.hour(), tm_min: w.minute(), tm_sec: w.second(), tm_mday: w.day(), tm_mon: w.month() - 1, tm_year: w.year() - 1900, tm_wday: w.dayOfTheWeek() }); return true; }, configTime() {}, configTzTime() {},
    Serial, Serial1: mkSerial("Serial1"), Serial2: mkSerial("Serial2"), String: makeString,
    pinMode(p, m) { st.setMode(key(p), m === 1 ? "OUTPUT" : m === 2 ? "INPUT_PULLUP" : "INPUT"); },
    digitalWrite(p, v) { st.write(key(p), v ? 1 : 0); },
    digitalRead(p) { return st.readDigital(key(p)); },
    analogRead(p) { const k = key(typeof p === "number" && p < B.a0 && !B.gpio && p < 16 ? B.a0 + p : p); st.comp("analog:" + k, "analog", { pin: k }); return st.readAnalog(k, B.adc); },
    analogWrite(p, v) { v = Math.max(0, Math.min(255, Math.round(Number(v) || 0))); st.write(key(p), v > 0 ? 1 : 0, v); },
    analogReadResolution() {}, analogWriteResolution() {}, analogReference() {},
    ledcSetup(ch, f, bits = 8) { (api._bits ??= {})["c" + ch] = bits; return f; }, ledcAttachPin(p, ch) { (api._ledc ??= {})[ch] = key(p); },
    ledcAttach(p, f, bits = 8) { (api._bits ??= {})[key(p)] = bits; st.setMode(key(p), "PWM"); return true; }, ledcAttachChannel(p, f, bits) { return api.ledcAttach(p, f, bits); }, ledcDetach() { return true; },
    ledcWrite(ch, v) { const k = api._ledc?.[ch] ?? key(ch), bits = api._bits?.[api._ledc?.[ch] ? "c" + ch : k] ?? 8; st.write(k, v > 0 ? 1 : 0, Math.max(0, Math.min(255, Math.round((Number(v) * 255) / (2 ** bits - 1))))); return true; },
    ledcWriteTone(ch, f) { api.tone(api._ledc?.[ch] ? Number(String(api._ledc[ch]).replace(/\D/g, "")) : ch, f); return f; },
    millis: () => st.millis(), micros: () => Math.floor(st.nowUs()),
    async delay(ms) { await runIsrs(); await st.sleepUs((Number(ms) || 0) * 1000); await runIsrs(); },
    async delayMicroseconds(us) { await st.sleepUs(Number(us) || 0); },
    async yield() { await st.tick(1); },
    async pulseIn(p, level = 1, timeout = 1000000) {
      const k = key(p);
      st.comp("sonar:" + k, "sonar", { pin: k });
      const d = st.distance(k), us = Math.ceil(d / 0.017);
      if (d <= 0 || us > timeout) { await st.sleepUs(Math.min(timeout, 50000)); return 0; }
      await st.sleepUs(us);
      return us;
    },
    get pulseInLong() { return api.pulseIn; },
    tone(p, f, dur) {
      const k = key(p); f = Math.round(Number(f) || 0);
      st.comp("tone:" + k, "tone", { pin: k, freq: f });
      clearTimeout(tones[k]);
      if (dur) {
        const until = st.nowUs() + dur * 1000;
        if (st.fast) tones[k] = { until }; else tones[k] = setTimeout(() => st.comp("tone:" + k, "tone", { pin: k, freq: 0 }), dur);
      }
    },
    noTone(p) { const k = key(p); clearTimeout(tones[k]); st.comp("tone:" + k, "tone", { pin: k, freq: 0 }); },
    attachInterrupt(n, fn, mode) { const k = key(n); isr.set(k, { fn, mode, last: st.readDigital(k) }); },
    detachInterrupt(n) { isr.delete(key(n)); }, digitalPinToInterrupt: (p) => p, interrupts() {}, noInterrupts() {},
    map: (x, a, b, c, d) => (b === a ? c : Math.trunc(((x - a) * (d - c)) / (b - a) + c)),
    constrain: (x, a, b) => Math.min(b, Math.max(a, x)), min: Math.min, max: Math.max, abs: Math.abs, sq: (x) => x * x,
    sqrt: Math.sqrt, pow: Math.pow, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan2: Math.atan2, atan: Math.atan, exp: Math.exp, log: Math.log, log10: Math.log10,
    floor: Math.floor, ceil: Math.ceil, round: Math.round, fabs: Math.abs, fmod: (a, b) => a % b, isnan: Number.isNaN, isinf: (x) => !Number.isFinite(x),
    sinf: Math.sin, cosf: Math.cos, tanf: Math.tan, asin: Math.asin, acos: Math.acos, asinf: Math.asin, acosf: Math.acos, atanf: Math.atan, atan2f: Math.atan2, expf: Math.exp, logf: Math.log, log2: Math.log2, log10f: Math.log10, powf: Math.pow, sqrtf: Math.sqrt, cbrt: Math.cbrt, hypot: Math.hypot,
    fabsf: Math.abs, floorf: Math.floor, ceilf: Math.ceil, roundf: Math.round, lround: Math.round, lroundf: Math.round, trunc: Math.trunc, truncf: Math.trunc, fmodf: (a, b) => a % b, fmin: Math.min, fmax: Math.max, fminf: Math.min, fmaxf: Math.max, labs: Math.abs, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, tanhf: Math.tanh,
    radians: (d) => (d * Math.PI) / 180, degrees: (r) => (r * 180) / Math.PI,
    random(a, b) { if (b === undefined) { b = a; a = 0; } return Math.trunc(a) + Math.floor(Math.random() * Math.max(0, Math.trunc(b) - Math.trunc(a))); }, randomSeed() {}, esp_random: () => Math.floor(Math.random() * 4294967296), rand: () => Math.floor(Math.random() * 32768), srand() {},
    esp_timer_get_time: () => Math.floor(st.nowUs()), esp_restart() { throw new StopSim("esp_restart()"); }, esp_deep_sleep_start() { throw new StopSim("derin uyku"); }, esp_sleep_enable_timer_wakeup() {}, esp_sleep_enable_ext0_wakeup() {}, esp_sleep_get_wakeup_cause: () => 0,
    portTICK_PERIOD_MS: 1, portMAX_DELAY: 0xffffffff, async vTaskDelay(t) { await st.sleepUs((Number(t) || 0) * 1000); }, pdMS_TO_TICKS: (x) => x, xTaskCreatePinnedToCore() { st.warn("FreeRTOS görevleri simülasyonda çalıştırılmaz; yalnız setup() ve loop() çalışır."); return 1; }, xTaskCreate() { return api.xTaskCreatePinnedToCore(); }, xPortGetCoreID: () => 1,
    bitRead: (x, n) => (x >> n) & 1, bitSet: (x, n) => x | (1 << n), bitClear: (x, n) => x & ~(1 << n), bitWrite: (x, n, b) => (b ? x | (1 << n) : x & ~(1 << n)), bit: (n) => 1 << n,
    highByte: (x) => (x >> 8) & 255, lowByte: (x) => x & 255, word: (h, l) => ((h & 255) << 8) | (l & 255),
    shiftOut(dp, cp, order, val) { st.comp("shift:" + key(dp), "shift", { pin: key(dp), value: val & 255 }); }, shiftIn: () => 0,
    isDigit: (c) => c >= 48 && c <= 57, isAlpha: (c) => /[a-z]/i.test(CH(c)), isAlphaNumeric: (c) => /[a-z0-9]/i.test(CH(c)), isSpace: (c) => /\s/.test(CH(c)), isUpperCase: (c) => /[A-Z]/.test(CH(c)), isLowerCase: (c) => /[a-z]/.test(CH(c)),
    toupper: (c) => CH(c).toUpperCase().charCodeAt(0), tolower: (c) => CH(c).toLowerCase().charCodeAt(0),
    atoi: (s) => parseInt(TXT(s), 10) || 0, atof: (s) => parseFloat(TXT(s)) || 0, atol: (s) => parseInt(TXT(s), 10) || 0, strlen: (s) => TXT(s).length, strcmp: (a, b) => { a = TXT(a); b = TXT(b); return a < b ? -1 : a > b ? 1 : 0; },
    strncmp: (a, b, n) => { a = TXT(a).slice(0, n); b = TXT(b).slice(0, n); return a < b ? -1 : a > b ? 1 : 0; }, strcasecmp: (a, b) => (TXT(a).toLowerCase() === TXT(b).toLowerCase() ? 0 : 1), strstr: (a, b) => (TXT(a).includes(TXT(b)) ? TXT(a).slice(TXT(a).indexOf(TXT(b))) : null), strchr: (a, c) => { const i = TXT(a).indexOf(CH(c)); return i < 0 ? null : TXT(a).slice(i); },
    sprintf: (buf, f, ...a) => putStr(buf, printf(TXT(f), ...a)).length, snprintf: (buf, n, f, ...a) => putStr(buf, printf(TXT(f), ...a), Array.isArray(buf) ? buf.length : n).length, snprintf_P: (buf, n, f, ...a) => api.snprintf(buf, n, f, ...a), sprintf_P: (buf, f, ...a) => api.sprintf(buf, f, ...a),
    strcpy: (d, a) => putStr(d, TXT(a)), strncpy: (d, a, n) => putStr(d, TXT(a), n + 1), strcat: (d, a) => putStr(d, TXT(d) + TXT(a)), strcpy_P: (d, a) => putStr(d, TXT(a)), memset(b, v, n) { if (Array.isArray(b)) for (let i = 0; i < Math.min(b.length, n); i++) b[i] = v; return b; }, memcpy(d, a, n) { if (Array.isArray(d) && Array.isArray(a)) for (let i = 0; i < Math.min(d.length, a.length, n); i++) d[i] = a[i]; return d; },
    dtostrf: (v, w, p, buf) => putStr(buf, Number(v).toFixed(p).padStart(Math.abs(w))), itoa: (v, buf, b = 10) => putStr(buf, Math.trunc(Number(v)).toString(b)), ltoa: (v, buf, b = 10) => putStr(buf, Math.trunc(Number(v)).toString(b)), utoa: (v, buf, b = 10) => putStr(buf, Math.trunc(Number(v)).toString(b)),
    pgm_read_byte: (x) => x, pgm_read_word: (x) => x, pgm_read_dword: (x) => x, pgm_read_float: (x) => x, pgm_read_ptr: (x) => x, pgm_read_byte_near: (x) => x, pgm_read_word_near: (x) => x,
    makeKeymap: (x) => x, HTTP_GET: 1, HTTP_POST: 2, HTTP_ANY: 0, WIFI_AP_STA: 3, WIFI_OFF: 0, WIFI_PS_NONE: 0, WL_IDLE_STATUS: 0, WL_NO_SSID_AVAIL: 1, WL_CONNECT_FAILED: 4,
    I2S_MODE_STD: 0, I2S_DATA_BIT_WIDTH_16BIT: 16, I2S_DATA_BIT_WIDTH_32BIT: 32, I2S_SLOT_MODE_MONO: 1, I2S_SLOT_MODE_STEREO: 2, I2S_STD_SLOT_BOTH: 3, I2S_STD_SLOT_LEFT: 1, I2S_STD_SLOT_RIGHT: 2,
    MPU6050_RANGE_2_G: 0, MPU6050_RANGE_4_G: 1, MPU6050_RANGE_8_G: 2, MPU6050_RANGE_16_G: 3, MPU6050_RANGE_250_DEG: 0, MPU6050_RANGE_500_DEG: 1, MPU6050_RANGE_1000_DEG: 2, MPU6050_RANGE_2000_DEG: 3, MPU6050_BAND_260_HZ: 0, MPU6050_BAND_21_HZ: 4, MPU6050_BAND_44_HZ: 3,
    MDNS: { begin: () => true, addService() {}, update() {} }, ArduinoOTA: { begin() {}, handle() {}, setHostname() {}, onStart() { return this; }, onEnd() { return this; }, onProgress() { return this; }, onError() { return this; } },
    Wire: { begin() {}, beginTransmission() {}, write() { return 1; }, endTransmission() { return 0; }, requestFrom() { return 0; }, available() { return 0; }, read() { return 0; }, setClock() {} },
    SPI: { begin() {}, transfer: () => 0, beginTransaction() {}, endTransaction() {}, setClockDivider() {} },
    EEPROM: (() => { const m = new Array(4096).fill(255), big = {}; return { read: (a) => m[a] ?? 255, write: (a, v) => { m[a] = v & 255; }, update: (a, v) => { m[a] = v & 255; }, get: (a, x) => (a in big ? big[a] : x), put: (a, x) => { big[a] = x; return x; }, begin() { return true; }, commit() { return true; }, length: () => 1024 }; })(),
    WiFi: { _t: 0, begin() { this._t = st.nowUs() || 1; st.warn("WiFi taklit ediliyor (gerçek ağ yok)."); }, status() { return this._t && st.nowUs() - this._t > 1.5e6 ? 3 : 6; }, mode() {}, localIP: () => "192.168.1.50", isConnected() { return this.status() === 3; }, SSID: () => "Ev Ağı", setSleep() {}, persistent() {}, setAutoReconnect() {}, reconnect() {}, hostname() {}, waitForConnectResult() { return 3; }, softAP() { return true; }, softAPIP: () => "192.168.4.1", disconnect() {}, RSSI: () => -55, macAddress: () => "24:6F:28:00:00:01", setHostname() {} },
    ESP: { restart() { throw new StopSim("ESP.restart()"); }, getFreeHeap: () => 210000, getChipModel: () => "ESP32-SIM" },
    FastLED, CRGB: Object.assign(CRGB, { Red: 0xff0000, Green: 0x00ff00, Blue: 0x0000ff, Black: 0, White: 0xffffff, Yellow: 0xffff00, Orange: 0xffa500, Purple: 0x800080, Cyan: 0x00ffff, Magenta: 0xff00ff, Pink: 0xffc0cb }),
    CHSV, fill_solid, fill_rainbow, fadeToBlackBy, Color: rgb, ColorHSV: hsv, gamma32: (c) => c,
    Red: 0xff0000, Green: 0x00ff00, Blue: 0x0000ff, Black: 0, White: 0xffffff, Yellow: 0xffff00, Purple: 0x800080, Orange: 0xffa500, Cyan: 0x00ffff, Magenta: 0xff00ff,
    __new, __arr: arr, __i: (x) => Math.trunc(Number(x) || 0), __u8: (x) => (Math.trunc(Number(x) || 0) & 255), __u32: (x) => x >>> 0, __mul: (a, b) => Math.imul(a, b), __chr8: (x) => (Math.trunc(Number(x) || 0) & 255),
    __chr: (x) => (typeof x === "number" ? String.fromCharCode(x) : x), __sizeof: (x) => (Array.isArray(x) ? x.length * 2 : typeof x === "string" ? x.length + 1 : 4),
    __y: async () => { await st.tick(10); if (pendingIsr.length) await runIsrs(); checkTones(); },
  };
  function checkTones() {
    if (!st.fast) return;
    for (const [k, t] of Object.entries(tones)) if (t?.until && st.nowUs() >= t.until) { delete tones[k]; st.comp("tone:" + k, "tone", { pin: k, freq: 0 }); }
  }
  hooks.api?.(api);

  // ---------------------------------------------------------------- çalıştır
  const names = Object.keys(api).filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && !["true", "false"].includes(n));
  let prog;
  try {
    const body = `return (async () => {\n${tr.code}\n;return { setup: typeof setup === "function" ? setup : null, loop: typeof loop === "function" ? loop : null };\n})();`;
    prog = new Function(...names, body);
  } catch (e) {
    st.error = "Sözdizimi hatası (simülatör bu kodu çeviremedi): " + e.message;
    emit({ type: "error", text: st.error, code: tr.code });
    return st.summary();
  }
  emit({ type: "started", board, warnings: tr.warnings, libs: tr.libs });
  if (fast) st.applyScript();
  try {
    const { setup, loop } = await prog(...names.map((n) => api[n]));
    if (setup) await setup();
    if (!loop) st.warn("loop() işlevi yok.");
    let n = 0;
    while (loop) {
      await loop();
      st.advance(st.fast ? 50 : 0);
      if (pendingIsr.length) await runIsrs();
      checkTones();
      if (++n % 32 === 0 || !st.fast) await st.breathe();
      st.check();
    }
    if (!loop) while (true) await st.sleepUs(50000);
  } catch (e) {
    if (!e?.stopSim) {
      const m = /(\w+) is not defined/.exec(e?.message || "");
      st.error = m ? `"${m[1]}" tanımlı değil (simülatör bu işlevi/kütüphaneyi tanımıyor olabilir).` : String(e?.message || e);
      emit({ type: "error", text: st.error });
    }
  }
  st.flush();
  const sum = st.summary();
  emit({ type: "done", summary: sum });
  return sum;
}

const rgb = (r, g, b) => (((r & 255) << 16) | ((g & 255) << 8) | (b & 255)) >>> 0;
function scaleRGB(c, k) {
  k = Math.max(0, Math.min(1, k));
  return rgb(((c >> 16) & 255) * k, ((c >> 8) & 255) * k, (c & 255) * k);
}
function hsv(h = 0, s = 255, v = 255) {
  h = ((h % 65536) + 65536) % 65536 / 65536 * 6; s /= 255; v /= 255;
  const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return rgb(r * 255, g * 255, b * 255);
}
