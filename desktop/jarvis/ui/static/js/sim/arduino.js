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
  "TM1637Display", "LedControl", "OneWire", "DallasTemperature", "Bounce", "Ticker", "Preferences"];
const BLOCKING = ["delay", "delayMicroseconds", "pulseIn", "pulseInLong", "yield"];
const BLOCKING_METHODS = ["readString", "readStringUntil", "parseInt", "parseFloat", "readBytes", "readBytesUntil", "step", "runToNewPosition", "requestTemperatures"];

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

/**
 * Arduino kaynağını çevirir.
 * @returns {{ code: string, functions: string[], libs: string[], warnings: string[], classes: string[] }}
 */
export function transpile(source, { board = "uno" } = {}) {
  const warnings = [], libs = [];
  const warn = (w) => { if (!warnings.includes(w)) warnings.push(w); };
  let { text: s, lits } = mask(String(source || "").replace(/\r\n?/g, "\n"));
  const typeNames = new Set(TYPE_WORDS), structs = new Map(), enums = new Set();
  const intVars = new Set(), charVars = new Set();
  let prelude = "";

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
    .replace(/->/g, ".")
    .replace(/\.length\s*\(\s*\)/g, ".length")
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
    const struct = structs.has(base) ? base : null;
    const decls = splitTop(list).map((d) => {
      const dm = /^\s*[*&]*\s*(\w+)\s*((?:\[[^\]]*\]\s*)*)(?:=\s*([\s\S]*))?$/.exec(d);
      if (!dm) return d;
      const [, name, dimStr, init] = dm;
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
      } else {
        val = struct ? `new ${struct}()` : isStr ? '""' : isBool ? "false" : "0";
        if (isInt) intVars.add(name);
        if (isChar) charVars.add(name);
      }
      return `${name} = ${val}`;
    });
    let rep = `let ${decls.join(", ")}`;
    if (isStatic && !isFor && braceDepth(s, start) > 0) {
      // statik yerel değişken: işlev çağrıları arasında korunsun diye en üste taşınır
      prelude += rep + ";\n";
      s = s.slice(0, start) + s.slice(end + 1);
      declRe.lastIndex = m.index;  // ayırıcı karakterden ({ ; satır sonu) yeniden ara: aynı satırdaki sonraki bildirim de çevrilsin
      continue;
    }
    s = s.slice(0, start) + m[2] + rep + s.slice(end);
    declRe.lastIndex = start + m[2].length + rep.length;
  }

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

  // --- bekleyen çağrılar: kullanıcı işlevleri ve engelleyen yerleşikler
  const awaitNames = [...new Set([...functions, ...BLOCKING])].map(reEsc).join("|");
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
  return hints;
}
