// Arduino C++ (çizim/sketch) → tarayıcıda çalışan async JavaScript dönüştürücüsü.
// Tam bir C++ derleyicisi değildir: Arduino projelerinde yaygın olan alt kümeyi (tipler, diziler, #define, enum,
// struct, kütüphane nesneleri, Serial, delay/millis, Servo, LCD, DHT, NeoPixel…) çevirir. Bilinmeyen kütüphaneler
// taklit nesneyle çalışır ve uyarı verilir. Döngülere "nefes" noktaları eklenir ki sayfa donmasın.

const TYPE_WORDS = ["void", "int", "long", "short", "float", "double", "bool", "boolean", "char", "byte", "word", "String",
  "size_t", "uint8_t", "uint16_t", "uint32_t", "uint64_t", "int8_t", "int16_t", "int32_t", "int64_t", "unsigned", "signed", "auto"];
const INT_TYPES = new Set(["int", "long", "short", "byte", "word", "size_t", "uint8_t", "uint16_t", "uint32_t", "uint64_t", "int8_t", "int16_t", "int32_t", "int64_t", "unsigned", "signed"]);
const QUALS = ["const", "static", "volatile", "unsigned", "signed", "PROGMEM", "constexpr", "inline", "extern", "register"];
// Yürütme ortamının bildiği kütüphane sınıfları (runtime.js LIBS ile aynı adlar)
export const KNOWN_CLASSES = ["Servo", "LiquidCrystal", "LiquidCrystal_I2C", "hd44780_I2Cexp", "Adafruit_SSD1306", "Adafruit_SH1106G",
  "DHT", "DHTesp", "NewPing", "Adafruit_NeoPixel", "Stepper", "AccelStepper", "CRGB", "Keypad", "IRrecv", "RTC_DS1307", "RTC_DS3231",
  "Adafruit_MPU6050", "MPU6050", "HX711", "SoftwareSerial", "WebServer", "WiFiServer", "WiFiClient", "HTTPClient", "Encoder",
  "TM1637Display", "LedControl", "OneWire", "DallasTemperature", "Bounce", "Ticker", "Preferences", "I2SClass", "MFRC522", "Adafruit_BME280"];
const BLOCKING = ["delay", "delayMicroseconds", "pulseIn", "pulseInLong", "yield", "vTaskDelay"];
const BLOCKING_METHODS = ["readString", "readStringUntil", "parseInt", "parseFloat", "readBytes", "readBytesUntil", "step", "runToNewPosition", "requestTemperatures", "handleClient"];
// Kütüphanelerden gelen, kodda tanımı görünmeyen yapılar
const LIB_STRUCTS = { sensors_event_t: "class sensors_event_t { constructor() { this.acceleration = { x: 0, y: 0, z: 9.81 }; this.gyro = { x: 0, y: 0, z: 0 }; this.temperature = 25; } }",
  tm: "class tm { constructor() { this.tm_hour = 12; this.tm_min = 0; this.tm_sec = 0; this.tm_mday = 1; this.tm_mon = 0; this.tm_year = 126; this.tm_wday = 1; this.tm_yday = 0; } }", decode_results: "class decode_results { constructor() { this.value = 0; this.command = 0; } }" };
// Kütüphanelerin değer türleri: "DateTime an = rtc.now();", "IPAddress ip = WiFi.localIP();"
const VALUE_TYPES = ["DateTime", "TimeSpan", "IPAddress"];

const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Yorumları siler, metin ve karakter sabitlerini yer tutucuya çevirir (dönüşümler onlara dokunmasın). */
function mask(src) {
  const lits = [];
  let out = "", i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") {
      const j = src.indexOf("*/", i + 2), end = j < 0 ? src.length : j + 2;
      out += src.slice(i, end).replace(/[^\n]/g, " "); i = end; continue;
    }
    if (c === "R" && n === '"' && !/\w/.test(src[i - 1] || "")) {
      const m = /^R"([^()\\\s]{0,16})\(/.exec(src.slice(i, i + 24)), j = m ? src.indexOf(")" + m[1] + '"', i) : -1;
      if (j > 0) { lits.push(JSON.stringify(src.slice(i + m[0].length, j))); out += "\u0001" + (lits.length - 1) + "\u0003"; i = j + m[1].length + 2; continue; }
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") { if (src[j] === "\\") j++; j++; }
      lits.push(src.slice(i, j + 1));
      out += (c === '"' ? "\u0001" : "\u0002") + (lits.length - 1) + "\u0003";
      i = j + 1; continue;
    }
    out += c; i++;
  }
  return { text: out, lits };
}

function charCode(raw) {
  try { const s = Function(`"use strict";return ${raw}`)(); return s.length ? s.charCodeAt(0) : 0; } catch { return 0; }
}

/** Dengeli parantez/küme sonunu bulur: s[i] açıcı karakterdir. */
function matchClose(s, i) {
  const open = s[i], close = { "(": ")", "{": "}", "[": "]" }[open];
  let d = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === open) d++;
    else if (s[k] === close && --d === 0) return k;
  }
  return -1;
}
/** Derinlik 0'daki virgüllerden böler. */
function splitTop(s, sep = ",") {
  const out = []; let d = 0, cur = "";
  for (const ch of s) {
    if ("([{<".includes(ch) && !(ch === "<")) d++;
    else if (")]}".includes(ch)) d--;
    if (ch === sep && d === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim() || out.length) out.push(cur);
  return out;
}
/** i konumunda derinlik 0'da gelen ilk ';' (bulunamazsa -1). */
function stmtEnd(s, i) {
  let d = 0;
  for (let k = i; k < s.length; k++) {
    const ch = s[k];
    if ("([{".includes(ch)) d++;
    else if (")]}".includes(ch)) { if (--d < 0) return -1; }
    else if (ch === ";" && d === 0) return k;
  }
  return -1;
}
function braceDepth(s, pos) {
  let d = 0;
  for (let k = 0; k < pos; k++) { if (s[k] === "{") d++; else if (s[k] === "}") d--; }
  return d;
}

// Karta göre önceden tanımlı makrolar
const MACROS = {
  avr: { __AVR__: 1, ARDUINO_ARCH_AVR: 1, F_CPU: 16000000 }, uno: { ARDUINO_AVR_UNO: 1, __AVR_ATmega328P__: 1 }, nano: { ARDUINO_AVR_NANO: 1, __AVR_ATmega328P__: 1 },
  mega: { ARDUINO_AVR_MEGA2560: 1, __AVR_ATmega2560__: 1 }, leonardo: { ARDUINO_AVR_LEONARDO: 1, __AVR_ATmega32U4__: 1 },
  esp32: { ESP32: 1, ARDUINO_ARCH_ESP32: 1, ESP_ARDUINO_VERSION_MAJOR: 3, ESP_ARDUINO_VERSION: 0x30000, ESP_IDF_VERSION_MAJOR: 5, CONFIG_IDF_TARGET_ESP32: 1 },
  esp32s3: { ESP32: 1, ARDUINO_ARCH_ESP32: 1, ESP_ARDUINO_VERSION_MAJOR: 3, ESP_ARDUINO_VERSION: 0x30000, ESP_IDF_VERSION_MAJOR: 5, CONFIG_IDF_TARGET_ESP32S3: 1 },
  esp8266: { ESP8266: 1, ARDUINO_ARCH_ESP8266: 1 }, pico: { ARDUINO_ARCH_RP2040: 1, PICO_SDK_VERSION_MAJOR: 2 },
};
/** #if / #ifdef / #elif / #else / #endif: yalnız geçerli dalı bırakır (satır sayısı korunur). */
export function preprocess(text, board = "uno", lits = []) {
  if (!/^[ \t]*#[ \t]*if/m.test(text)) return text;
  const k = String(board).toLowerCase(), defs = { ARDUINO: 10819, ...(/^(uno|nano|mega|leonardo)$/.test(k) ? MACROS.avr : {}), ...(MACROS[k] || {}) }, stack = [];
  const val = (e) => {
    e = e.replace(/\bdefined\s*\(?\s*(\w+)\s*\)?/g, (_, n) => (n in defs ? "1" : "0"))
      .replace(/__has_include\s*\(\s*([^)]*)\)/g, (_, h) => { h = h.replace(/\u0001(\d+)\u0003/, (m, n) => lits[+n] || ""); return /ESP_I2S|WiFi|WebServer|ESPmDNS|Preferences/.test(h) ? (/^esp32/.test(k) ? "1" : "0") : /driver\/|esp_/.test(h) ? "0" : "1"; })
      .replace(/ESP_ARDUINO_VERSION_VAL\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/g, (_, a, b, c) => String((+a << 16) | (+b << 8) | +c))
      .replace(/\b[A-Za-z_]\w*\b/g, (n) => (n in defs ? String(Number(defs[n]) || (defs[n] === "" ? 1 : 0)) : "0")).replace(/\b(\d+)[uUlL]+\b/g, "$1");
    if (!/^[\d\s()+\-*/%<>=!&|^~?:.xXa-fA-F]*$/.test(e)) return false;
    try { return !!Function(`"use strict";return (${e || 0})`)(); } catch { return false; }
  };
  const on = () => stack.every((x) => x.on);
  return text.split("\n").map((line) => {
    const m = /^[ \t]*#[ \t]*(\w+)(.*)$/.exec(line);
    if (!m) return on() ? line : "";
    const [, d, rest] = m, arg = rest.trim();
    if (d === "if" || d === "ifdef" || d === "ifndef") { const v = !on() ? false : d === "if" ? val(arg) : (arg.split(/\s/)[0] in defs) === (d === "ifdef"); stack.push({ on: v, done: v || !on() }); return ""; }
    const top = stack.at(-1);
    if (d === "elif" && top) { const v = !top.done && stack.slice(0, -1).every((x) => x.on) && val(arg); top.on = v; top.done ||= v; return ""; }
    if (d === "else" && top) { top.on = !top.done; top.done = true; return ""; }
    if (d === "endif") { stack.pop(); return ""; }
    if (!on()) return "";
    if (d === "define") { const x = /^(\w+)(\()?\s*(.*)$/.exec(arg); if (x && !x[2]) defs[x[1]] = x[3].trim(); }
    if (d === "undef") delete defs[arg];
    return line;
  }).join("\n");
}

/**
 * Arduino kaynağını çevirir.
 * @returns {{ code: string, functions: string[], libs: string[], warnings: string[], classes: string[] }}
 */
export function transpile(source, { board = "uno" } = {}) {
  const warnings = [], libs = [];
  const warn = (w) => { if (!warnings.includes(w)) warnings.push(w); };
  let { text: s, lits } = mask(String(source || "").replace(/\r\n?/g, "\n").replace(/\\\n/g, " "));
  s = preprocess(s, board, lits);
  s = s.replace(/\u0001\d+\u0003(?:\s*\u0001\d+\u0003)+/g, (m) => "(" + m.match(/\u0001\d+\u0003/g).join(" + ") + ")"); // "a" "b" → "ab"
  const typeNames = new Set(TYPE_WORDS), structs = new Map(), enums = new Set();
  const intVars = new Set(), charVars = new Set(), strVars = new Set(), u32Vars = new Set();
  let prelude = "", statics = 0;
  s = s.replace(/\bstruct\s+tm\b/g, "tm");
  for (const t of VALUE_TYPES) if (new RegExp(`\\b${t}\\s+\\w`).test(s)) { typeNames.add(t); s = s.replace(new RegExp(`(^|[\\n;{}]\\s*)((?:static\\s+|const\\s+)*)${t}\\s+(\\w+)\\s*\\(([^;{}]*)\\)\\s*;`, "g"), `$1$2${t} $3 = ${t}($4);`); }
  s = s.replace(/\bEEPROM\.get\s*\(\s*([^,;]+),\s*([\w.\[\]]+)\s*\)\s*;/g, "$2 = EEPROM.get($1, $2);");
  for (const [n, js] of Object.entries(LIB_STRUCTS)) if (new RegExp(`\\b${n}\\b`).test(s)) { structs.set(n, []); typeNames.add(n); prelude += js + "\n"; }

  // --- önişlemci
  const defined = new Set();
  s = s.replace(/^[ \t]*#[ \t]*(\w+)(.*)$/gm, (all, dir, rest) => {
    rest = rest.replace(/\\$/, "");
    if (dir === "include") { const m = /[<\u0001]\s*([\w./-]+?)(?:\.h)?\s*[>\u0003]/.exec(rest) || /(\w+)/.exec(rest); if (m) libs.push(m[1]); return ""; }
    if (dir === "define") {
      const fm = /^\s+(\w+)\(([^)]*)\)\s*(.*)$/.exec(rest);
      if (fm) { if (defined.has(fm[1])) return ""; defined.add(fm[1]); return `const ${fm[1]} = (${fm[2]}) => (${fm[3].trim() || 0});`; }
      const m = /^\s+(\w+)\s*(.*)$/.exec(rest);
      if (!m || defined.has(m[1])) return "";
      defined.add(m[1]);
      const body = m[2].trim();
      if (TYPE_WORDS.includes(body.split(/\s+/)[0])) { typeNames.add(m[1]); return ""; }   // #define uint unsigned int
      return `const ${m[1]} = ${body ? `(${body})` : "1"};`;
    }
    return "";   // #ifdef, #pragma, #if …: hepsi yok sayılır
  });

  // --- sayılar ve ufak sözdizimi farkları
  s = s.replace(/(?<![\w.])(\d+)\s*\/\s*(\d+)(?![\w.])/g, "__i($1 / $2)").replace(/\bB([01]{1,8})\b/g, "0b$1")
    .replace(/\b(0[xX][0-9a-fA-F]+|0[bB][01]+|\d+)(?:ULL|ull|UL|ul|LU|lu|LL|ll|U|u|L|l)\b/g, "$1")
    .replace(/\b(\d+\.\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+)[fF]\b/g, "$1")
    .replace(/(\d)\.(?=[fF]\b)[fF]/g, "$1.0")
    .replace(/\bF\s*\(/g, "(").replace(/\bPSTR\s*\(/g, "(")
    .replace(/\bPROGMEM\b/g, "").replace(/\bnullptr\b|\bNULL\b/g, "null")
    .replace(/\bstd::/g, "").replace(/\b(?:static|reinterpret|const|dynamic)_cast\s*<\s*([^<>]+?)\s*>\s*\(/g, (_, t) => (/\*/.test(t) ? "(" : `(${t})(`))
    // lambda:  server.on("/", []() { … })
    .replace(/\[[&=\w\s,]*\]\s*(?:\(([^()]*)\))?\s*(?:->\s*[\w:]+\s*)?\{/g, (all, p, at, str) => (/[\w\])]\s*$/.test(str.slice(Math.max(0, at - 3), at)) || /=\s*$/.test(all) ? all : p === undefined && !/^\[[&=\s]*\]/.test(all) ? all : `async (${(p || "").split(",").map((x) => (/(\w+)\s*$/.exec(x) || [])[1]).filter((x) => x && x !== "void").join(", ")}) => {`))
    .replace(/->/g, ".")
    .replace(/\.length\s*\(\s*\)/g, ".length").replace(/\.charAt\s*\(/g, ".charCodeAt(")
    .replace(/\b(\w+)\.(trim|toUpperCase|toLowerCase)\s*\(\s*\)\s*;/g, "$1 = $1.$2();")
    .replace(/\bsizeof\s*\(\s*(\w+)\s*\)\s*\/\s*sizeof\s*\(\s*(?:\1\s*\[\s*0\s*\]|[\w\s*]+)\)/g, "$1.length")
    .replace(/\bsizeof\s*\(\s*(?:unsigned\s+)?(char|byte|bool|boolean|uint8_t|int8_t|int|short|uint16_t|int16_t|long|float|double|uint32_t|int32_t|unsigned)\s*\)/g,
      (_, t) => String({ char: 1, byte: 1, bool: 1, boolean: 1, uint8_t: 1, int8_t: 1, int: 2, short: 2, uint16_t: 2, int16_t: 2, unsigned: 2 }[t] || 4))
    .replace(/\bsizeof\s*\(/g, "__sizeof(")
    .replace(/\bfor\s*\(\s*(?:const\s+)?(?:auto|[\w:]+)\s*[&*]?\s*(\w+)\s*:\s*([^)]+)\)/g, "for (let $1 of $2)")
    .replace(/\.addLeds\s*<([^>]*)>\s*\(/g, (_, a) => `.addLeds([${a}], `)
    .replace(/([(,]\s*)&\s*(?=[A-Za-z_])/g, "$1");

  // --- enum
  s = s.replace(/\b(?:typedef\s+)?enum\s+(?:class\s+)?(\w*)\s*(?::\s*\w+\s*)?\{([^}]*)\}\s*(\w*)\s*;/g, (_, name, body, alias) => {
    let v = -1;
    const items = splitTop(body).map((x) => x.trim()).filter(Boolean).map((it) => {
      const [k, val] = it.split("=").map((t) => t.trim());
      v = val !== undefined ? Number(val) || 0 : v + 1;
      return `${k} = ${val !== undefined ? val : v}`;
    });
    for (const n of [name, alias]) if (n) { typeNames.add(n); enums.add(n); }
    return items.length ? `const ${items.join(", ")};` : "";
  });
  s = s.replace(/\b(\w+)::(\w+)/g, (all, a, b) => (enums.has(a) || /^[A-Z]/.test(a) ? b : all));

  if (/\bclass\s+\w+\s*(?::[^{;]*)?\{/.test(s) || /\bstruct\s+\w*\s*\{[^}]*\(/.test(s)) warn("Sınıf/yöntemli yapı tanımları sınırlı destekleniyor.");
  // --- struct (yalnız alanlar; yöntemli yapılar uyarı)
  s = s.replace(/\b(?:typedef\s+)?struct\s+(\w*)\s*\{([^{}]*)\}\s*(\w*)\s*;/g, (_, name, body, alias) => {
    const cls = name || alias;
    if (!cls) return "";
    const fields = [];
    for (const decl of body.split(";")) {
      const d = decl.trim(); if (!d) continue;
      const m = /^(?:[\w:]+\s+)+?\**\s*(\w+)\s*((?:\[[^\]]*\])*)\s*(?:=\s*(.+))?$/.exec(d.replace(/\s+/g, " "));
      if (!m) continue;
      const isStr = /\bString\b/.test(d);
      const dims = [...m[2].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1] || 0);
      fields.push([m[1], m[3] !== undefined ? m[3].replace(/\{/g, "[").replace(/\}/g, "]") : dims.length ? `__arr(null, ${dims.join(", ")})` : isStr ? '""' : /\bbool(ean)?\b/.test(d) ? "false" : "0"]);
    }
    structs.set(cls, fields);
    typeNames.add(cls); if (alias) typeNames.add(alias);
    return `class ${cls} { constructor(${fields.map(([f]) => f + "_").join(", ")}) { ${fields.map(([f, init]) => `this.${f} = ${f}_ !== undefined ? ${f}_ : ${init};`).join(" ")} } }${alias && name && alias !== name ? ` const ${alias} = ${name};` : ""}`;
  });

  const typeAlt = [...typeNames].map(reEsc).join("|");
  const qualAlt = QUALS.join("|");
  const TYPE_RE = `(?:(?:${qualAlt})\\s+)*(?:${typeAlt})\\b(?:\\s+(?:long|int|char|short|double)\\b)*(?:\\s*\\*+)?`;

  // --- işlev tanımları
  const functions = [];
  const paramList = (p) => {
    p = p.trim();
    if (!p || p === "void") return "";
    return splitTop(p).map((x) => {
      const [lhs, ...def] = x.split("=");
      const m = /(\w+)\s*(?:\[[^\]]*\]\s*)*$/.exec(lhs.trim());
      return (m ? m[1] : "_") + (def.length ? " = " + def.join("=").trim() : "");
    }).join(", ");
  };
  const fnDef = new RegExp(`(^|[\\n;}])([ \\t]*)(?:template\\s*<[^>]*>\\s*)?((?:(?:${qualAlt})\\s+)*(?:[A-Za-z_][\\w:]*)(?:\\s+(?:long|int|char|short))*\\s*[*&]*)\\s+[*&]*(\\w+)\\s*\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)\\s*(?:const\\s*)?\\{`, "g");
  s = s.replace(fnDef, (all, pre, ind, type, name, params) => {
    const t = type.trim().split(/\s+/).pop().replace(/[*&]/g, "");
    if (["else", "return", "new", "case", "do"].includes(t) || ["if", "for", "while", "switch", "catch"].includes(name)) return all;
    functions.push(name);
    return `${pre}${ind}async function ${name}(${paramList(params)}) {`;
  });
  // prototipler (ileri bildirimler)
  s = s.replace(new RegExp(`(^|[\\n;}])[ \\t]*${TYPE_RE}\\s+[*&]*(\\w+)\\s*\\(([^()]*)\\)\\s*;`, "g"), (all, pre, name, params) => {
    if (!params.trim() || new RegExp(`\\b(${typeAlt})\\b`).test(params) || functions.includes(name)) return pre;
    return all;
  });

  // --- kütüphane nesneleri:  Servo s;  LiquidCrystal_I2C lcd(0x27, 16, 2);  Adafruit_NeoPixel p = Adafruit_NeoPixel(…);
  const classes = new Set();
  const objRe = new RegExp(`(^|[\\n;{}])([ \\t]*)(?:static\\s+)?([A-Z_][\\w]*)\\s+(\\w+)\\s*((?:\\[[^\\]]*\\])*)\\s*(?:\\(([^;]*)\\)|=\\s*\\3\\s*\\(([^;]*)\\)|=\\s*(\\{[^;]*\\}))?\\s*;`, "g");
  s = s.replace(objRe, (all, pre, ind, cls, name, dims, a1, a2, brace) => {
    if (typeNames.has(cls) && !structs.has(cls) && !enums.has(cls)) return all;
    if (enums.has(cls)) return all;
    const args = (a1 ?? a2 ?? "").trim();
    if (!structs.has(cls) && !KNOWN_CLASSES.includes(cls) && (!args ? !/^[A-Z][a-z]/.test(cls) && !/_/.test(cls) : new RegExp(`\\b(${typeAlt})\\b`).test(args))) return all;
    classes.add(cls);
    if (cls === "CRGB") {   // FastLED renkleri düz sayı (0xRRGGBB) olarak tutulur
      const dl0 = [...dims.matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim());
      return `${pre}${ind}let ${name} = ${dl0.length ? `__arr(null, ${dl0[0] || 0})` : args ? `CRGB(${args})` : "0"};`;
    }
    const make = structs.has(cls)
      ? (brace ? `new ${cls}(...${brace.replace(/\{/g, "[").replace(/\}/g, "]")})` : `new ${cls}(${args})`)
      : `__new(${JSON.stringify(cls)}, [${args}])`;
    const dl = [...dims.matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim());
    if (dl.length) {
      if (brace) return `${pre}${ind}let ${name} = ${brace.replace(/\{/g, "[").replace(/\}/g, "]")};`;
      return `${pre}${ind}let ${name} = Array.from({ length: ${dl[0] || 0} }, () => ${make});`;
    }
    return `${pre}${ind}let ${name} = ${make};`;
  });

  s = s.replace(new RegExp(`\\(\\s*(?:const\\s+)?(?:unsigned\\s+)?(?:${typeAlt}|void)\\s*\\*+\\s*\\)\\s*(?=[\\w(])`, "g"), "");
  // --- tip dönüşümleri:  (int)x  (float)(a/b)
  s = s.replace(new RegExp(`\\(\\s*(?:const\\s+)?(?:unsigned\\s+)?(${typeAlt})(?:\\s+(?:long|int))?\\s*\\*?\\s*\\)\\s*(?=[\\w(\\-])`, "g"), (all, t) => {
    if (t === "float" || t === "double") return "+";
    if (t === "bool" || t === "boolean") return "!!";
    const f = t === "char" ? "__chr8" : t === "byte" || t === "uint8_t" ? "__u8" : t === "String" ? "String" : "__i";
    return `\u0004${f}\u0005`;
  });
  s = s.replace(/\u0004(\w+)\u0005(?=\s*\()/g, "$1")
    .replace(/\u0004(\w+)\u0005\s*((?:[\w.]+)(?:\[[^\]]*\])?(?:\([^()]*\))?)/g, "$1($2)");

  // --- değişken bildirimleri
  const declRe = new RegExp(`(^|[\\n;{}(])([ \\t]*)(${TYPE_RE})\\s*[&]?\\s*(?=[A-Za-z_])`, "g");
  let m, guard = 0;
  while ((m = declRe.exec(s)) && guard++ < 5000) {
    const typeStr = m[3].trim(), start = m.index + m[1].length, bodyStart = m.index + m[0].length;
    const isFor = m[1] === "(";
    // işlev çağrısı gibi görünenleri atla:  int(x)  ya da bildirilmiş işlev başlıkları
    const end = stmtEnd(s, bodyStart);
    if (end < 0) continue;
    const list = s.slice(bodyStart, end);
    if (/^\s*(\w+)\s*\(/.test(list) && !/=/.test(list.split("(")[0])) continue;
    const words = typeStr.replace(/\*/g, "").split(/\s+/).filter(Boolean);
    const isStatic = words.includes("static");
    const base = words.filter((w) => !QUALS.includes(w) || w === "unsigned" || w === "signed").pop() || "int";
    const isInt = INT_TYPES.has(base) || (words.includes("unsigned") && base !== "char");
    const isChar = base === "char" && !words.includes("unsigned");
    const isStr = base === "String" || /\*/.test(typeStr) && base === "char";
    const isBool = base === "bool" || base === "boolean";
    const struct = structs.has(base) ? base : null, isU32 = base === "uint32_t" || (base === "long" && words.includes("unsigned"));
    const decls = splitTop(list).map((d) => {
      const dm = /^\s*[*&]*\s*(\w+)\s*((?:\[[^\]]*\]\s*)*)(?:=\s*([\s\S]*))?$/.exec(d);
      if (!dm) return d;
      const [, name, dimStr, init] = dm;
      if (isU32) u32Vars.add(name);
      const dims = [...dimStr.matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim());
      let val;
      if (dims.length) {
        if (init !== undefined) {
          const t = init.trim();
          val = t.startsWith("{") ? `__arr(${t.replace(/\{/g, "[").replace(/\}/g, "]")}, ${dims.map((x) => x || 0).join(", ")})` : t;
        } else val = `__arr(null, ${dims.map((x) => x || 0).join(", ")})`;
      } else if (init !== undefined) {
        let t = init.trim();
        if (t.startsWith("{")) t = struct ? `new ${struct}(...${t.replace(/\{/g, "[").replace(/\}/g, "]")})` : t.replace(/\{/g, "[").replace(/\}/g, "]");
        val = isInt && /\//.test(t) ? `__i(${t})` : t;
        if (isInt) intVars.add(name);
        if (isChar) charVars.add(name);
        if (base === "String") strVars.add(name);
      } else {
        val = struct ? `new ${struct}()` : isStr ? '""' : isBool ? "false" : "0";
        if (isInt) intVars.add(name);
        if (isChar) charVars.add(name);
        if (base === "String") strVars.add(name);
      }
      return `${name} = ${val}`;
    });
    let rep = `let ${decls.join(", ")}`;
    if (isStatic && !isFor && braceDepth(s, start) > 0) {
      // statik yerel değişken: işlev çağrıları arasında korunsun diye en üste taşınır
      let o = start, d = 0; for (let k = start - 1; k >= 0; k--) { if (s[k] === "}") d++; else if (s[k] === "{") { if (d) d--; else o = k; } }
      const close = Math.max(end, matchClose(s, o)), names = decls.map((x) => /^\w+/.exec(x)?.[0]).filter(Boolean), n = ++statics;
      const own = (t) => t.replace(new RegExp(`(?<![\\w.])(${names.join("|")})(?!\\w)`, "g"), `$1__s${n}`);
      prelude += own(rep) + ";\n";
      for (const v of names) for (const set of [intVars, charVars, strVars, u32Vars]) if (set.has(v)) set.add(`${v}__s${n}`);
      s = s.slice(0, start) + own(s.slice(end + 1, close)) + s.slice(close);
      declRe.lastIndex = m.index;  // ayırıcı karakterden ({ ; satır sonu) yeniden ara: aynı satırdaki sonraki bildirim de çevrilsin
      continue;
    }
    s = s.slice(0, start) + m[2] + rep + s.slice(end);
    declRe.lastIndex = start + m[2].length + rep.length;
  }

  // --- 32 bit taşma: x = x * 1664525 + 1013904223 (sözde rastgele sayı, karma)
  for (const v of u32Vars) s = s.replace(new RegExp(`(?<![\\w.])${reEsc(v)}\\s*=\\s*${reEsc(v)}\\s*\\*\\s*([\\w.]+)\\s*(?:([-+^])\\s*([\\w.\\[\\]]+)\\s*)?;`, "g"), (_, a, op, b) => `${v} = __u32(__mul(${v}, ${a})${op ? ` ${op} ${b}` : ""});`);
  // --- tam sayı atamaları (C'de 7/2 = 3)
  if (intVars.size) {
    const alt = [...intVars].map(reEsc).join("|");
    s = s.replace(new RegExp(`(^|[;{}\\n]\\s*)(${alt})\\s*([-+*/%]?)=(?!=)([^;]*);`, "g"), (all, pre, v, op, e) => {
      if (op !== "/" && !e.includes("/")) return all;
      return op ? `${pre}${v} = __i(${v} ${op} (${e}));` : `${pre}${v} = __i(${e});`;
    });
  }

  // --- yazdırma: karakter sabitleri metin olarak basılsın
  s = s.replace(/\.(print|println|write)\s*\(\s*__chr8\(/g, ".$1(__chr(");
  s = s.replace(/\.(print|println|write)\s*\(\s*\u0002(\d+)\u0003\s*\)/g, (_, f, n) => `.${f}(${JSON.stringify(String.fromCharCode(charCode(lits[+n])))})`);
  if (charVars.size) {
    const alt = [...charVars].map(reEsc).join("|");
    s = s.replace(new RegExp(`\\.(print|println|write)\\s*\\(\\s*(${alt})\\s*\\)`, "g"), ".$1(__chr($2))");
  }

  s = s.replace(/\.(print|println|write)\s*\(\s*([\w.]+\.charCodeAt\([^()]*\))\s*\)/g, ".$1(__chr($2))").replace(/(\+=?\s*)([\w.]+\.charCodeAt\([^()]*\))/g, "$1__chr($2)");
  if (strVars.size) {
    const str = [...strVars].map(reEsc).join("|"), chr = [...charVars].map(reEsc).join("|");
    s = s.replace(new RegExp(`\\b(${str})\\[([^\\[\\]]+)\\](?!\\s*=[^=])`, "g"), "$1.charCodeAt($2)")
      .replace(new RegExp(`\\b(${str})(\\s*\\+=\\s*)__(?:chr8|u8)\\(`, "g"), "$1$2__chr(").replace(new RegExp(`\\b(${str})(\\s*\\+=\\s*)\\u0002(\\d+)\\u0003`, "g"), (_, v, op, n) => v + op + JSON.stringify(String.fromCharCode(charCode(lits[+n]))));
    if (chr) s = s.replace(new RegExp(`\\b((?:${str})\\s*(?:\\+=|=\\s*(?:${str})\\s*\\+)\\s*)(${chr})\\b(?!\\s*[\\[(.])`, "g"), "$1__chr($2)");
  }

  // --- bekleyen çağrılar: kullanıcı işlevleri ve engelleyen yerleşikler
  for (const [, n] of s.matchAll(/let (\w+) = __new\("I2SClass"/g)) s = s.replace(new RegExp(`(?<![\\w.])${n}\\.write\\s*\\(`, "g"), `await ${n}.write(`);
  // beklemesi ve döngüsü olmayan işlevler eşzamanlı kalır (ses üretimi gibi saniyede on binlerce çağrı hızlı olsun)
  const wait = new Set(functions), body = new Map();
  for (const f of functions) { const h = new RegExp(`async function ${f}\\([^\\n]*?\\) \\{`).exec(s); if (h) { const o = h.index + h[0].length - 1; body.set(f, s.slice(o, matchClose(s, o) + 1)); } }
  const slow = new RegExp(`\\b(?:await|for|while|do|${BLOCKING.join("|")})\\b|\\.(?:${BLOCKING_METHODS.join("|")})\\s*\\(`);
  for (const [f, b] of body) if (!["setup", "loop"].includes(f) && !slow.test(b)) wait.delete(f);
  for (let again = true; again;) { again = false; for (const [f, b] of body) if (!wait.has(f)) for (const g of wait) if (new RegExp(`(?<![\\w.])${reEsc(g)}\\s*\\(`).test(b)) { wait.add(f); again = true; break; } }
  for (const f of functions) if (!wait.has(f)) s = s.replace(`async function ${f}(`, `function ${f}(`);
  const awaitNames = [...new Set([...wait, ...BLOCKING])].map(reEsc).join("|");
  s = s.replace(new RegExp(`(?<![\\w.]|function\\s{1,4}|await\\s{1,4})(${awaitNames})\\s*\\(`, "g"), "await $1(");
  s = s.replace(new RegExp(`(?<!await\\s{1,4})(\\b[\\w\\]\\[.]+\\.(?:${BLOCKING_METHODS.join("|")}))\\s*\\(`, "g"), "await $1(");

  // --- döngülere nefes noktası
  s = injectYields(s);

  // --- sabitleri geri koy
  s = s.replace(/\u0001(\d+)\u0003/g, (_, n) => lits[+n]).replace(/\u0002(\d+)\u0003/g, (_, n) => String(charCode(lits[+n])));

  return { code: prelude + s, functions, libs, warnings, classes: [...classes], board };
}

function injectYields(s) {
  const out = [];
  let i = 0;
  const re = /\b(for|while)\s*\(|\bdo\s*\{/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[0].startsWith("do")) {
      const at = m.index + m[0].length;
      out.push(s.slice(i, at), " await __y();");
      i = at; continue;
    }
    const open = m.index + m[0].length - 1, close = matchClose(s, open);
    if (close < 0) continue;
    // do { } while (x);  → kuyruktaki while gövdesizdir
    const before = s.slice(0, m.index).trimEnd();
    if (m[1] === "while" && before.endsWith("}") && /^\s*;/.test(s.slice(close + 1)) && isDoTail(s, before.length - 1)) continue;
    let k = close + 1;
    while (/\s/.test(s[k] || "")) k++;
    if (s[k] === "{") { out.push(s.slice(i, k + 1), " await __y();"); i = k + 1; }
    else if (s[k] === ";") { out.push(s.slice(i, k), "{ await __y(); }"); i = k + 1; }
    else {
      const e = stmtEnd(s, k);
      if (e < 0) continue;
      out.push(s.slice(i, k), "{ await __y(); ", s.slice(k, e + 1), " }");
      i = e + 1;
    }
    re.lastIndex = i;
  }
  out.push(s.slice(i));
  return out.join("");
}
function isDoTail(s, closeBrace) {
  let d = 0;
  for (let k = closeBrace; k >= 0; k--) {
    if (s[k] === "}") d++;
    else if (s[k] === "{" && --d === 0) return /\bdo\s*$/.test(s.slice(Math.max(0, k - 12), k));
  }
  return false;
}

/** Koddan kullanılan pinleri ve parça ipuçlarını çıkarır (simülatör panelinin ilk görünümü için). */
export function scanPins(source) {
  const src = String(source || "");
  const hints = [];
  const add = (pin, kind) => { if (pin && !hints.find((h) => h.pin === pin && h.kind === kind)) hints.push({ pin, kind }); };
  for (const [, p, mode] of src.matchAll(/pinMode\s*\(\s*(\w+)\s*,\s*(\w+)\s*\)/g)) add(p, /INPUT/.test(mode) ? "input" : "output");
  for (const [, p] of src.matchAll(/analogRead\s*\(\s*(\w+)\s*\)/g)) add(p, "analog");
  for (const [, p] of src.matchAll(/analogWrite\s*\(\s*(\w+)/g)) add(p, "pwm");
  for (const [, p] of src.matchAll(/\.attach\s*\(\s*(\w+)/g)) add(p, "servo");
  for (const [, p] of src.matchAll(/\btone\s*\(\s*(\w+)/g)) add(p, "tone");
  if (/\bI2SClass\b|\bi2s_write\b/.test(src)) add("I2S", "speaker");
  return hints;
}
