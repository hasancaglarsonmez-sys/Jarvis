// Jarvis OS projeleri: Jarvis'le yapılmış gerçek projeleri okuyup ekrandaki büyük çizimlere çevirir.
//  - devre (Arduino/ESP32/Pico/Pi): project.json / diagram.json / kod → kart + parçalar + gerçek bağlantılar
//  - 3D tasarım: model.json tarifi
//  - yazılım: dosyalar ve birbirini çağıran dosyaların ağı (import/include/require)
// Saf işlevlerdir (DOM gerekmez); dosya okuma dışarıdan verilir. Uydurma veri yoktur: gösterilen her parça ve
// her kablo projede yazandır.

import { boardKey, boardModel, findPin, compModel, compPin, compKind } from "./os-parts.js";
import { normalize, attrsOf, label as compLabel, boardId, bom as bomOf } from "./circuit.js";
import { wireModel } from "./panel-spec.js";

/** 3D modeldeki malzemelerin Türkçe adı (ekrandaki listeler için). */
export const MATERIAL_TR = { gold: "altın", steel: "çelik", aluminum: "alüminyum", titanium: "titanyum", chrome: "krom", copper: "bakır", brass: "pirinç", red: "kırmızı boya", carbon: "karbon", plastic: "plastik", rubber: "kauçuk", glass: "cam", pcb: "devre kartı", wood: "ahşap", led: "ışık", energy: "ışık" };

export const KIND = { devre: "DEVRE", model: "3D MODEL", kod: "YAZILIM" };
const WIRE = { black: "#3a444c", red: "#e5392f", orange: "#f08a24", green: "#3fae5a", blue: "#2f86e0", yellow: "#f0cf34", purple: "#9a4bc4", cyan: "#23b6c9", magenta: "#d63d78", gray: "#8b969c", white: "#dfe6ea", limegreen: "#86c440", brown: "#8a5a34" };
const TEXT = /\.(ino|c|cc|cpp|h|hpp|py|js|mjs|cjs|jsx|ts|tsx|html?|css|scss|json|md|txt|ya?ml|toml|ini|sh|ps1|bat|java|kt|cs|go|rs|rb|php|swift|dart|lua|sql|xml|vue|svelte)$/i;
const CODE = /\.(ino|c|cc|cpp|h|hpp|py|js|mjs|cjs|jsx|ts|tsx|html?|css|scss|java|kt|cs|go|rs|rb|php|swift|dart|lua|sql|sh|ps1|vue|svelte)$/i;
const LANG = { ino: "ARDUINO C++", c: "C", cc: "C++", cpp: "C++", h: "C++", hpp: "C++", py: "PYTHON", js: "JAVASCRIPT", mjs: "JAVASCRIPT", cjs: "JAVASCRIPT", jsx: "REACT", ts: "TYPESCRIPT", tsx: "REACT TS", html: "HTML", htm: "HTML", css: "CSS", scss: "SCSS", json: "JSON", md: "MARKDOWN", sh: "SHELL", ps1: "POWERSHELL", java: "JAVA", kt: "KOTLIN", cs: "C#", go: "GO", rs: "RUST", sql: "SQL", dart: "DART", php: "PHP", rb: "RUBY", swift: "SWIFT" };
const ext = (n) => /\.([a-z0-9]+)$/i.exec(String(n || ""))?.[1]?.toLowerCase() || "";
export const langOf = (n) => LANG[ext(n)] || (ext(n) || "METİN").toUpperCase();
export const isCode = (n) => CODE.test(n);
export const base = (n) => String(n || "").split("/").pop();
const has = (p, n) => (p.files || []).find((f) => f.name === n || base(f.name) === n);

/** Proje türü: "devre" | "model" | "kod" (dosyalara ve üst veriye göre; kod okunmadan önceki tahmin). */
export function kindOf(p) {
  const files = p?.files || [];
  if (p?.kind === "3d" || (has(p, "model.json") && !files.some((f) => /\.ino$/i.test(f.name)))) return "model";
  if (p?.kind === "arduino" || p?.kind === "pi" || p?.board || has(p, "diagram.json") || files.some((f) => /\.ino$/i.test(f.name))) return "devre";
  return "kod";
}

/** Koddan okunmaya değer dosyalar: önce ana dosya, sonra diğer kaynaklar. */
export function pickFiles(p, n = 14) {
  const score = (f) => {
    const b = base(f.name).toLowerCase(), d = f.name.split("/").length;
    let s = CODE.test(b) ? 40 : TEXT.test(b) ? 4 : -100;
    if (/\.ino$/.test(b)) s += 60; if (/^(main|app|index|jarvis|bot|server|run)\./.test(b)) s += 34;
    if (/^__init__|\.min\.|lock|test|spec/.test(b)) s -= 34; if (/^(wokwi\.toml|libraries\.txt|readme)/.test(b)) s -= 10;
    return s - d * 3;
  };
  return [...(p.files || [])].filter((f) => TEXT.test(f.name)).sort((a, b) => score(b) - score(a)).slice(0, n);
}

// ------------------------------------------------------------ dosya ağı
const norm = (s) => s.toLowerCase().replace(/\\/g, "/").replace(/\.(py|js|mjs|cjs|jsx|ts|tsx|h|hpp|c|cpp|css|scss|html?)$/, "").replace(/\/(__init__|index)$/, "").replace(/^\.\//, "");
/** Bir dosyanın başvurduğu yerel modüller (import, from, require, include, src/href). */
export function refsOf(name, text) {
  const out = new Set(), dir = name.split("/").slice(0, -1).join("/");
  const rel = (s) => { const a = (dir ? dir.split("/") : []).concat(s.split("/")), o = []; for (const x of a) { if (x === "..") o.pop(); else if (x !== "." && x) o.push(x); } return o.join("/"); };
  for (const line of String(text || "").split("\n")) {
    let m;
    if ((m = /^\s*from\s+(\.*)([\w.]*)\s+import\s+([\w, ()*]+)/.exec(line))) {
      const up = m[1].length, b = up ? dir.split("/").slice(0, dir ? undefined : 0).slice(0, up > 1 ? -(up - 1) : undefined).join("/") : "", path = m[2].replace(/\./g, "/"), root = [b, path].filter(Boolean).join("/");
      out.add(root); for (const w of m[3].replace(/[()]/g, "").split(",")) if (w.trim() && w.trim() !== "*") out.add([root, w.trim().split(" ")[0]].filter(Boolean).join("/"));
    } else if ((m = /^\s*import\s+([\w., ]+)\s*$/.exec(line))) for (const w of m[1].split(",")) out.add(w.trim().split(" ")[0].replace(/\./g, "/"));
    if ((m = /(?:import|export)\s[^"'`]*?from\s*["'`]([^"'`]+)["'`]/.exec(line) || /(?:import|require)\s*\(?\s*["'`]([^"'`]+)["'`]/.exec(line)) && m[1].startsWith(".")) out.add(rel(m[1]));
    if ((m = /^\s*#\s*include\s*"([^"]+)"/.exec(line))) out.add(rel(m[1]));
    for (const h of line.matchAll(/(?:src|href)\s*=\s*["']([^"'#?:]+\.(?:js|mjs|css|html?))["']/gi)) out.add(rel(h[1]));
  }
  return [...out].map(norm).filter(Boolean);
}
/** files: [{name, text}] → { nodes: [{ id, name, lang, lines, main }], edges: [{ from, to }] } (kenar: kullanan → kullanılan). */
export function importGraph(files) {
  const nodes = files.map((f, i) => ({ id: f.name, name: base(f.name) === "__init__.py" ? f.name : base(f.name), dir: f.name.split("/").slice(0, -1).join("/"), lang: langOf(f.name), lines: String(f.text || "").split("\n").length, main: i === 0 }));
  const by = new Map(), edges = [], seen = new Set();
  for (const f of files) { const n = norm(f.name); if (!by.has(n)) by.set(n, f.name); const b = norm(base(f.name)); if (!by.has("·" + b)) by.set("·" + b, f.name); }
  for (const f of files) for (const r of refsOf(f.name, f.text)) {
    const to = by.get(r) || (r.includes("/") ? null : by.get("·" + r)), k = f.name + ">" + to;
    if (to && to !== f.name && !seen.has(k)) { seen.add(k); edges.push({ from: f.name, to }); }
  }
  return { nodes, edges };
}

// ------------------------------------------------------ devreyi koddan çıkar
const PART_OF = [[/trig|echo|sonar|ultraso|mesafe/i, "hc-sr04", "HC-SR04"], [/servo/i, "servo", "Servo"], [/dht|nem|humid/i, "dht22", "DHT sensörü"], [/buzz|zil|hoparl|speaker/i, "buzzer", "Buzzer"], [/r[öo]le|relay/i, "relay-module", "Röle"], [/buton|button|btn|d[üu][ğg]me|tu[sş]/i, "pushbutton", "Buton"],
  [/pir|hareket|motion/i, "pir-motion-sensor", "PIR sensörü"], [/ldr|i[sş][ıi]k|light/i, "photoresistor-sensor", "LDR"], [/pot/i, "potentiometer", "Potansiyometre"], [/toprak|soil/i, "soil", "Toprak nem sensörü"], [/pompa|pump/i, "motor", "Pompa"], [/motor|in[1-4]|ena|enb|pwm/i, "motor", "Motor"], [/neo|strip|serit|[şs]erit|ws28/i, "led-ring", "NeoPixel"],
  [/onewire|ds18|s[ıi]cakl[ıi]k|temp/i, "ds18b20", "Sıcaklık sensörü"], [/gaz|gas|mq\d/i, "gas-sensor", "Gaz sensörü"], [/ir_?(recv|al)|receiver/i, "ir-receiver", "IR alıcı"], [/led|lamba|lamp/i, "led", "LED"]];
/**
 * Bağlantı listesi olmayan taslakta (.ino/.cpp/MicroPython) pin adlarından devreyi çıkarır.
 * Yalnız kodda gerçekten yazan pinleri kullanır; tanımadığı adları "modül" olarak bırakır.
 */
export function sketchCircuit(code) {
  const pins = [], seen = new Set(), src = String(code || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)(\/\/|#(?!define|include)).*$/gm, "$1");
  const add = (name, pin) => { const k = String(pin).toUpperCase(); if (!seen.has(k)) { seen.add(k); pins.push([name, k]); } };
  for (const m of src.matchAll(/#\s*define\s+(\w*(?:pin|led|trig|echo|servo|buz|btn|role|relay|dht|pot|ldr|pir)\w*)\s+(A?\d{1,2}|D\d)\b/gi)) add(m[1], m[2]);
  for (const m of src.matchAll(/(?:const\s+)?(?:byte|int|uint8_t|gpio_num_t|auto)\s+(\w+)\s*=\s*(A?\d{1,2}|D\d)\s*;/g)) if (/pin|led|trig|echo|servo|buz|btn|r[oö]le|relay|dht|pot|ldr|pir|sens|motor|pompa|buton/i.test(m[1])) add(m[1], m[2]);
  for (const m of src.matchAll(/(\w+)\s*=\s*(?:machine\.)?(?:Pin|ADC|PWM)\s*\(\s*(?:(?:machine\.)?Pin\s*\(\s*)?(\d{1,2})/g)) add(m[1], m[2]);
  for (const m of src.matchAll(/(\w+)\s*\.\s*attach\s*\(\s*(\d{1,2})\s*[,)]/g)) add(m[1].match(/servo/i) ? m[1] : "servo_" + m[1], m[2]);
  for (const m of src.matchAll(/pinMode\s*\(\s*(A?\d{1,2})\s*,\s*(\w+)/g)) add(/INPUT/.test(m[2]) ? "giris" : "cikis", m[1]);
  return pinsToCircuit(pins, /LiquidCrystal/.test(src) ? "lcd1602" : /SSD1306|SH1106|ssd1306/.test(src) ? "ssd1306" : "");
}
function pinsToCircuit(pins, screen = "") {
  const comps = [], conns = [], by = new Map();
  for (const [name, pin] of pins) {
    const g = PART_OF.find(([rx]) => rx.test(name)), type = g ? g[1] : "generic", shared = type === "hc-sr04";
    let id = shared ? "hc" : name.toLowerCase();
    if (!by.has(id)) { by.set(id, 1); comps.push({ type, id, label: g ? g[2] : name.replace(/_/g, " ") }); if (type !== "generic") conns.push({ from: `${id}:VCC`, to: "board:5V" }); conns.push({ from: `${id}:GND`, to: "board:GND" }); }
    const sig = shared ? (/echo/i.test(name) ? "ECHO" : "TRIG") : { servo: "PWM", dht22: "SDA", buzzer: "1", "relay-module": "IN", pushbutton: "1.L", potentiometer: "SIG", led: "A", motor: "1", soil: "SIG" }[type] || "SIG";
    conns.push({ from: `${id}:${sig}`, to: `board:${pin}` });
  }
  // LED, buton, buzzer ve motorun ayrı bir besleme bacağı yoktur
  const noVcc = new Set(comps.filter((c) => ["led", "pushbutton", "buzzer", "motor"].includes(c.type)).map((c) => c.id + ":VCC"));
  if (screen) { comps.push({ type: screen, id: "ekran", label: screen === "lcd1602" ? "LCD ekran" : "OLED ekran" }); for (const [a, b] of [["VCC", "5V"], ["GND", "GND"], ["SDA", "SDA"], ["SCL", "SCL"]]) conns.push({ from: "ekran:" + a, to: "board:" + b }); }
  return { comps, conns: conns.filter((c) => !noVcc.has(c.from)) };
}
const ZERO = { LED: ["led", ["A"]], PWMLED: ["led", ["A"]], RGBLED: ["rgb-led", ["R", "G", "B"]], Button: ["pushbutton", ["1.L"]], Buzzer: ["buzzer", ["1"]], TonalBuzzer: ["buzzer", ["1"]], Servo: ["servo", ["PWM"]], AngularServo: ["servo", ["PWM"]], Motor: ["l298", ["IN1", "IN2"]], PhaseEnableMotor: ["l298", ["IN1", "ENA"]], DistanceSensor: ["hc-sr04", ["ECHO", "TRIG"]], MotionSensor: ["pir-motion-sensor", ["OUT"]], LightSensor: ["photoresistor-sensor", ["DO"]], OutputDevice: ["relay-module", ["IN"]], DigitalOutputDevice: ["relay-module", ["IN"]], LineSensor: ["generic", ["OUT"]], TrafficLights: ["led", ["A"]] };
/** Raspberry Pi: gpiozero / RPi.GPIO kodundan parçalar ve pinler. */
export function piCircuit(code) {
  const comps = [], conns = [], src = String(code || "").replace(/(^|\s)#.*$/gm, "$1");
  for (const m of src.matchAll(/(\w+)\s*=\s*(?:gpiozero\.)?([A-Z]\w+)\s*\(([^)]*)\)/g)) {
    const z = ZERO[m[2]]; if (!z) continue;
    const id = m[1].toLowerCase(), kw = Object.fromEntries([...m[3].matchAll(/(\w+)\s*=\s*["']?(?:GPIO|BCM)?(\d+)/g)].map((q) => [q[1], q[2]]));
    const pos = m[3].split(",").map((s) => /^\s*["']?(?:GPIO|BCM)?(\d+)["']?\s*$/.exec(s)?.[1]).filter(Boolean);
    const named = { echo: "ECHO", trigger: "TRIG", forward: "IN1", backward: "IN2", red: "R", green: "G", blue: "B", pin: z[1][0] };
    comps.push({ type: z[0], id, label: m[1].replace(/_/g, " ") });
    const used = Object.entries(kw).filter(([k]) => named[k]).map(([k, v]) => [named[k], v]);
    (used.length ? used : pos.map((v, i) => [z[1][i], v]).filter(([s]) => s)).forEach(([s, v]) => conns.push({ from: `${id}:${s}`, to: `board:GPIO${v}` }));
    if (!["led", "pushbutton", "buzzer", "rgb-led"].includes(z[0])) conns.push({ from: `${id}:VCC`, to: "board:5V" });
    conns.push({ from: `${id}:${z[0] === "led" ? "C" : z[0] === "buzzer" ? "2" : z[0] === "rgb-led" ? "COM" : z[0] === "pushbutton" ? "2.L" : "GND"}`, to: "board:GND" });
  }
  if (!comps.length) {
    const pins = [], names = new Map([...src.matchAll(/^\s*(\w+)\s*=\s*(\d{1,2})\s*$/gm)].map((m) => [m[1], m[2]]));
    for (const m of src.matchAll(/GPIO\.setup\s*\(\s*(\w+)/g)) { const pin = /^\d+$/.test(m[1]) ? m[1] : names.get(m[1]); if (pin) pins.push([/^\d+$/.test(m[1]) ? "gpio" + pin : m[1], pin]); }
    const c = pinsToCircuit(pins); comps.push(...c.comps); conns.push(...c.conns);
  }
  if (/picamera/i.test(src)) comps.push({ type: "camera", id: "kamera", label: "Kamera" });
  return { comps, conns };
}
/** Wokwi diagram.json → { board, comps, conns }. */
export function fromDiagram(d) {
  const parts = d?.parts || [], b = parts.find((p) => /arduino|esp32|esp8266|pico|devkit/i.test(p.type || "") && !/ssd1306/i.test(p.type));
  const conns = (d?.connections || []).filter((c) => Array.isArray(c)).map((c) => ({ from: String(c[0]).replace(new RegExp(`^${b?.id}:`), "board:"), to: String(c[1]).replace(new RegExp(`^${b?.id}:`), "board:"), color: c[2] || "" }));
  return { board: b?.type || "uno", comps: parts.filter((p) => p !== b).map((p) => ({ type: p.type, id: p.id, attrs: p.attrs || {} })), conns };
}

// ------------------------------------------------------- devre yerleşimi
const VIEWER = new Set(["lcd", "oled", "tft", "display4", "hcsr04", "camera", "dht", "keypad"]);   // yüzü izleyiciye dönük kalanlar
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const rotY = ([x, y, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, y, -x * s + z * c]; };

/**
 * Parçaları kartın çevresine yerleştirir ve kabloları bacaktan bacağa bağlar.
 * real: parçalar büyütülmeden, kartın alt yüzüyle aynı düzlemde (gerçek montaj).
 * → { items: [{ id, kind, name, spec, pos, ry, k, exp, size, motion, board }], wires: [{ a, b, ea, eb, color, from, to }], missing }
 */
export function layoutCircuit(bk, comps, conns, { real = false } = {}) {
  const board = boardModel(bk), [bw, bd] = board.size, low = real ? wireModel(board.spec, { maxPoints: 60000 }) : null, floor = real ? Math.min(-5, low.center[1] - low.size[1] / 2) : -5;
  const links = normalize(boardKey(bk), conns), bid = boardId(boardKey(bk)), pinsOf = new Map();
  for (const l of links) for (const [p, n] of [[l.aPart, l.aPin], [l.bPart, l.bPin]]) { if (!pinsOf.has(p)) pinsOf.set(p, []); if (!pinsOf.get(p).includes(n)) pinsOf.get(p).push(n); }
  const list = comps.map((c, i) => {
    const id = c.id || `part${i + 1}`, m = compModel({ ...c, attrs: attrsOf(c), label: c.label || "" }, pinsOf.get(id) || []), w = wireModel(m.spec, { maxPoints: 60000 });
    if (real) m.k = 1;   // gerçek ölçü: küçük parçalar büyütülmez (montaj tablası, 3D baskı)
    return { id, comp: c, model: m, size: w.size.map((v) => v * m.k), center: w.center.map((v) => v * m.k), xs: [], zs: [], near: [] };
  });
  const byId = new Map(list.map((it) => [it.id, it]));
  const power = (n) => /^(gnd|5v|3v3|3\.3v|vcc|vin|v\+)/i.test(n);
  for (const l of links) for (const [p, , q, qp] of [[l.aPart, l.aPin, l.bPart, l.bPin], [l.bPart, l.bPin, l.aPart, l.aPin]]) {
    const it = byId.get(p); if (!it) continue;
    if (q === bid || !byId.has(q)) { const f = findPin(board, qp, [0, 0, 0]); if (f && !power(qp)) { it.xs.push(f.p[0]); it.zs.push(f.p[2]); } } else it.near.push(q);
  }
  const avg = (a, d = 0) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : d);
  for (const it of list) if (!it.xs.length) for (const q of it.near) { it.xs.push(...byId.get(q).xs); it.zs.push(...byId.get(q).zs); }
  // bölgeler: yüksek parçalar arkaya, sığmayanlar yanlara (öndeki yüksek parça kartı kapatırdı); alçaklar bacağının tarafına
  const rows = { back: [], front: [], left: [], right: [] }, wide = (r) => r.reduce((s, it) => s + it.size[0] + 13, 0);
  const tall = (it) => it.size[1] > 27, screen = (it) => VIEWER.has(it.model.kind), cap = Math.max(bw * 1.75, 118);
  for (const it of [...list].sort((a, b) => b.size[1] - a.size[1])) {
    const back = tall(it) || (it.zs.length ? avg(it.zs) < 0 : wide(rows.back) < wide(rows.front));
    rows[back ? "back" : "front"].push(it);
  }
  const drop = (r, score) => r.splice(r.reduce((m, it, k) => (score(it) < score(r[m]) ? k : m), 0), 1)[0];
  while (rows.back.length > 1 && wide(rows.back) > cap) {
    const it = drop(rows.back, (q) => (screen(q) ? 1000 : 0) + q.size[1]);
    if (!tall(it) && wide(rows.front) + it.size[0] < cap) rows.front.push(it);
    else rows[wide(rows.left) + (avg(it.xs) > 0 ? 1 : 0) <= wide(rows.right) ? "left" : "right"].push(it);
  }
  while (rows.front.length > 1 && wide(rows.front) > cap) { const it = drop(rows.front, (q) => q.size[0]); rows[rows.left.length <= rows.right.length ? "left" : "right"].push(it); }
  const items = [{ id: bid, board: true, kind: board.key, name: board.name, spec: board.spec, pos: [0, 0, 0], ry: 0, k: 1, exp: [0, 0, 0], size: [bw, 12, bd], motion: null }], place = new Map();
  const put = (it, cx, cz, exp, side) => {
    const pins = it.model.pins.map((q) => q[1][2] * it.model.k - it.center[2]), pz = avg(pins);
    const ry = !screen(it) && ((side === "front" && pz > 2.5) || (side === "back" && pz < -2.5)) ? 180 : 0;   // bacaklar karta baksın
    const c = rotY(it.center, ry), pos = [cx - c[0], floor, cz - c[2]];
    items.push({ id: it.id, kind: it.model.kind, name: compLabel(it.comp) || it.model.name, value: attrsOf(it.comp).value ?? it.comp.value ?? "", spec: it.model.spec, pos, ry, k: it.model.k, exp, size: it.size, motion: it.model.motion });
    place.set(it.id, { it, pos, ry, exp });
  };
  for (const [side, sgn] of [["back", -1], ["front", 1]]) {
    const row = rows[side].sort((a, b) => avg(a.xs) - avg(b.xs)), depth = Math.max(0, ...row.map((r) => r.size[2]));
    let x = -(wide(row) - 13) / 2 + clampN(avg(row.flatMap((r) => r.xs)), -bw * 0.2, bw * 0.2);
    for (const it of row) { const cx = x + it.size[0] / 2; put(it, cx, sgn * (bd / 2 + 21 + depth / 2), [cx * 0.22, side === "back" ? 14 : 4, sgn * 24], side); x += it.size[0] + 13; }
  }
  for (const [side, sgn] of [["left", -1], ["right", 1]]) {
    const col = rows[side], total = col.reduce((n, it) => n + it.size[2] + 14, -14);
    let z = -total / 2;
    for (const it of col) { put(it, sgn * (bw / 2 + 22 + it.size[0] / 2), z + it.size[2] / 2, [sgn * 26, 8, 0], side); z += it.size[2] + 14; }
  }
  const used = new Map(), wires = [], missing = [];
  const end = (part, pin, near) => {
    const q = place.get(part);
    if (!q) { const f = findPin(board, pin, near); return f ? { p: f.p, e: [0, 4, 0], board: true, pin: f.name } : null; }
    if (!used.has(part)) used.set(part, new Set());
    const f = compPin(q.it.model, pin, used.get(part)); used.get(part).add(f.name);
    const r = rotY(f.p.map((v) => v * q.it.model.k), q.ry);
    return { p: r.map((v, i) => v + q.pos[i]), e: q.exp, board: false, pin: f.name };
  };
  links.forEach((l) => {
    const pa = place.get(l.aPart)?.pos, pb = place.get(l.bPart)?.pos, a = end(l.aPart, l.aPin, pb), b = end(l.bPart, l.bPin, pa);
    if (!a || !b) { missing.push(`${l.aPart}:${l.aPin} ↔ ${l.bPart}:${l.bPin}`); return; }
    const [s, t] = a.board ? [a, b] : [b, a];   // akış karttan parçaya
    wires.push({ a: s.p, b: t.p, ea: s.e, eb: t.e, color: WIRE[l.color] || l.color, from: `${l.aPart}:${l.aPin}`, to: `${l.bPart}:${l.bPin}` });
  });
  return { board: board.key, boardName: board.name, items, wires, missing };
}
/** Kablonun yolu: karttan kalkıp parçaya inen kemer (n+1 nokta). i: sıra (kablolar üst üste binmesin). */
export function wirePath(w, i = 0, n = 22) {
  const [ax, ay, az] = w.a, [bx, by, bz] = w.b, d = Math.hypot(bx - ax, bz - az), lift = 9 + d * 0.2 + (i % 5) * 2.4, out = [];
  const p1 = [ax + (bx - ax) * 0.06, Math.max(ay, by * 0.5) + lift, az + (bz - az) * 0.12], p2 = [bx - (bx - ax) * 0.1, by + lift * 0.72, bz - (bz - az) * 0.16];
  for (let k = 0; k <= n; k++) { const t = k / n, u = 1 - t, c = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]; out.push([0, 1, 2].map((j) => c[0] * w.a[j] + c[1] * p1[j] + c[2] * p2[j] + c[3] * w.b[j])); }
  return out;
}

/** Kart bazen parça listesine de yazılır ("esp: ESP32 DevKit"): ikinci bir kart çizilmesin, uçları karta bağlansın. */
export function foldBoard(bk, comps, conns) {
  const twin = comps.find((c) => /arduino|esp-?32|esp-?8266|nodemcu|pi-?pico|raspberry|devkit|^(?:board-|wokwi-)?(?:uno|nano|mega|pico|leonardo)\b/i.test(c.type || "") && !/ssd1306|cam\b|shield/i.test(c.type) && boardKey(c.type) === boardKey(bk));
  if (!twin?.id) return { comps: comps.filter((c) => c !== twin), conns };
  const fix = (e) => (typeof e === "string" && e.startsWith(twin.id + ":") ? "board:" + e.slice(twin.id.length + 1) : e);
  return { comps: comps.filter((c) => c !== twin), conns: conns.map((c) => ({ ...c, ...(c.from ? { from: fix(c.from), to: fix(c.to) } : { a: fix(c.a), b: fix(c.b) }) })) };
}

// --------------------------------------------------------------- proje okuma
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
/**
 * Proje kaydını (liste satırı) ekrana hazır sahneye çevirir. read(file) → metin.
 * → { id, name, kind, kindName, desc, files, code:[{name,lang,text}], graph, circuit?, spec?, bom, facts:[[ad, değer]] }
 */
export async function loadProject(p, read) {
  const get = async (f) => { try { return f ? String((await read(f)) ?? "") : ""; } catch { return ""; } };
  let kind = kindOf(p);
  const out = { id: p.path || p.name, name: p.name || base(p.path) || "Proje", desc: p.description || "", files: p.files || [], src: p, circuit: null, spec: null, bom: [], graph: { nodes: [], edges: [] }, code: [], facts: [] };
  const texts = await Promise.all(pickFiles(p, 12).filter((f) => isCode(f.name)).map(async (f) => ({ name: f.name, lang: langOf(f.name), text: (await get(f)).slice(0, 60000) })));
  out.code = texts.filter((t) => t.text.trim());
  if (kind === "model") {
    const raw = parse(await get(has(p, "model.json")));
    if (raw?.parts?.length) out.spec = raw; else kind = out.code.length ? "kod" : "model";
  }
  if (kind === "devre" || (kind === "kod" && out.code.some((c) => /gpiozero|RPi\.GPIO|machine\.Pin|from machine import/.test(c.text)))) {
    const meta = parse(await get(has(p, "project.json"))) || {}, src = out.code.map((c) => c.text).join("\n");
    let c = meta.components?.length ? { board: meta.board || p.board || "uno", comps: meta.components, conns: meta.connections || [] } : null;
    if (!c) { const d = parse(await get(has(p, "diagram.json"))); if (d?.parts?.length > 1) c = { ...fromDiagram(d), ...(meta.board || p.board ? { board: meta.board || p.board } : {}) }; }
    if (!c) { const pi = p.kind === "pi" || /gpiozero|RPi\.GPIO|picamera/.test(src); c = { board: pi ? "pi" : meta.board || p.board || (/machine\b/.test(src) ? "pico" : "uno"), ...(pi ? piCircuit(src) : sketchCircuit(src)) }; }
    c.board = boardKey(c.board); c.comps = (c.comps || []).filter((x) => compKind(x) !== "breadboard").slice(0, 16); c.conns = (c.conns || []).slice(0, 80); Object.assign(c, foldBoard(c.board, c.comps, c.conns));
    out.circuit = { ...c, layout: layoutCircuit(c.board, c.comps, c.conns) };
    out.bom = bomOf(c.board === "pi" ? "uno" : c.board, c.comps, meta.bom_extra || []); if (c.board === "pi") out.bom[0] = { part: "Raspberry Pi", qty: 1, note: "" };
    out.libs = meta.libraries || []; kind = "devre";
    // proje motorunun yazdıkları: 3D gövde, montaj adımları, ateşleme efekti, denetim sonucu
    const body = meta.components?.length ? parse(await get(has(p, "model.json"))) : null; if (body?.parts?.length) { out.body = body; out.own = meta.own !== false; }
    for (const k of ["steps", "tests", "trouble", "safety", "tune"]) out[k] = Array.isArray(meta[k]) ? meta[k] : [];
    for (const k of ["effect", "device", "verify", "sim", "say", "how"]) if (meta[k]) out[k] = meta[k];
  }
  out.kind = kind; out.kindName = KIND[kind]; out.graph = importGraph(out.code);
  const lines = out.code.reduce((s, c) => s + c.text.split("\n").length, 0), F = out.facts;
  if (out.circuit) F.push(["KART", out.circuit.layout.boardName], ["PARÇA", String(out.circuit.comps.length)], ["BAĞLANTI", String(out.circuit.layout.wires.length)]);
  if (out.spec) { const w = wireModel(out.spec, { maxPoints: 60000 }); out.dims = w.size; F.push(["PARÇA", String(out.spec.parts.length)], ["ÖLÇÜ", w.size.map((v) => Math.round(v)).join(" × ") + " mm"]); out.bom = out.spec.parts.map((q) => ({ part: q.label || q.name || q.id, qty: q.array?.count || 1, note: q.material || "" })); }
  if (out.code.length) F.push(["KOD", `${lines} satır`]);
  F.push(["DOSYA", String(out.files.length)]);
  if (kind === "kod" && out.graph.edges.length) F.push(["BAĞ", String(out.graph.edges.length)]);
  return out;
}

/** Projenin 3D gövdesi: aynı projenin ikinci yüzü (devre ↔ gövde). Gövde yoksa null. */
export function bodyOf(prj) {
  if (!prj?.body) return null; const w = wireModel(prj.body, { maxPoints: 60000 }), n = prj.body.parts.length;
  return { ...prj, id: prj.id + "#govde", face: "body", kind: "model", kindName: prj.own === false ? "MONTAJ" : "GÖVDE", circuit: null, net: prj.circuit, spec: prj.body, dims: w.size, code: prj.code,
    facts: [["PARÇA", String(n)], ["ÖLÇÜ", w.size.map((v) => Math.round(v)).join(" × ") + " mm"], ...prj.facts.filter(([k]) => k === "KART" || k === "KOD")] };
}
/** Motorun taslağı (dosyalar yazılmadan önce) → sahne nesnesi. */
export function draftProject(q) {
  const board = boardKey(q.board), c = foldBoard(board, (q.components || []).filter((x) => compKind(x) !== "breadboard").slice(0, 16), (q.connections || []).slice(0, 80)), text = String(q.code || ""), code = text ? [{ name: (q.name || "taslak") + ".ino", lang: LANG.ino, text }] : [], layout = layoutCircuit(board, c.comps, c.conns);
  const out = { id: "taslak:make_project:" + q.name, draft: true, name: q.name || "Yeni proje", desc: q.description || "", files: [], src: null, kind: "devre", kindName: KIND.devre, circuit: { board, comps: c.comps, conns: c.conns, layout }, spec: null, code, graph: importGraph(code), libs: q.libraries || [], bom: bomOf(board, c.comps, q.bom_extra || []),
    facts: [["KART", layout.boardName], ["PARÇA", String(c.comps.length)], ["BAĞLANTI", String(layout.wires.length)], ["DURUM", "DENETLENİYOR"]], steps: q.steps || [], effect: q.effect };
  if (q.model?.parts?.length) { out.body = q.model; out.own = true; } return out;
}

/** Kesilmiş olabilen JSON dizisinden sağlam nesneleri toplar. */
export function looseArray(v) {
  if (Array.isArray(v)) return v.filter((x) => x && typeof x === "object");
  if (typeof v !== "string") return [];
  const j = parse(v); if (Array.isArray(j)) return j.filter((x) => x && typeof x === "object");
  const out = []; let depth = 0, at = -1, str = false;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === "{") { if (depth++ === 0) at = i; } else if (c === "}" && --depth === 0 && at >= 0) { const o = parse(v.slice(at, i + 1)); if (o) out.push(o); at = -1; }
  }
  return out;
}
/** Proje aracı çalışırken, dosyalar yazılmadan önce argümanlardan sahne (aynı veri: araca giden). Yoksa null. */
export function projectFromArgs(tool, args) {
  const a = args || {}, name = String(a.name || a.project || "").slice(0, 60);
  const mk = (o) => ({ id: "taslak:" + tool + ":" + name, draft: true, name: name || "Yeni proje", desc: String(a.description || ""), files: [], src: null, circuit: null, spec: null, bom: [], libs: [], graph: { nodes: [], edges: [] }, code: [], ...o });
  if (tool === "arduino_project") {
    const comps = looseArray(a.components).filter((c) => c.type || c.label).slice(0, 16), conns = looseArray(a.connections).filter((c) => (c.from || c.a) && (c.to || c.b)).slice(0, 80), text = String(a.code || "");
    const board = boardKey(a.board), c = comps.length ? foldBoard(board, comps, conns) : sketchCircuit(text), code = text ? [{ name: (name || "taslak") + ".ino", lang: LANG.ino, text }] : [];
    const layout = layoutCircuit(board, c.comps, c.conns);
    return mk({ kind: "devre", kindName: KIND.devre, circuit: { board, comps: c.comps, conns: c.conns, layout }, code, graph: importGraph(code), bom: bomOf(board, c.comps), facts: [["KART", layout.boardName], ["PARÇA", String(c.comps.length)], ["BAĞLANTI", String(layout.wires.length)], ["DURUM", "YAZILIYOR"]] });
  }
  if (tool === "create_project") {
    const code = looseArray(a.files).filter((f) => f.path && isCode(f.path) && f.content).slice(0, 12).map((f) => ({ name: String(f.path).replace(/^[/\\]+/, ""), lang: langOf(f.path), text: String(f.content).slice(0, 60000) }));
    if (!code.length) return null;
    const graph = importGraph(code), lines = code.reduce((n, c) => n + c.text.split("\n").length, 0);
    return mk({ kind: "kod", kindName: KIND.kod, code, graph, facts: [["DOSYA", String(code.length)], ["KOD", lines + " satır"], ["BAĞ", String(graph.edges.length)], ["DURUM", "YAZILIYOR"]] });
  }
  if (tool === "design_3d") {
    const raw = typeof a.spec === "string" ? parse(a.spec) : a.spec, parts = raw?.parts?.length ? raw.parts : looseArray(String(a.spec || "").replace(/^[\s\S]*?"parts"\s*:/, ""));
    if (!parts?.length) return null;
    try { const spec = { name: name || raw?.name || "Model", parts: parts.filter((q) => q.shape || q.type) }, w = wireModel(spec, { maxPoints: 60000 }); return mk({ kind: "model", kindName: KIND.model, spec, dims: w.size, facts: [["PARÇA", String(spec.parts.length)], ["ÖLÇÜ", w.size.map((v) => Math.round(v)).join(" × ") + " mm"], ["DURUM", "YAZILIYOR"]] }); } catch { return null; }
  }
  return null;
}

/** Henüz proje yokken gösterilen, açıkça "örnek" olan sahne: Uno + LED + buton. */
export function sampleProject() {
  const comps = [{ type: "wokwi-led", id: "led", label: "LED", attrs: { color: "green" } }, { type: "wokwi-resistor", id: "r", value: "220", label: "Direnç 220Ω" }, { type: "wokwi-pushbutton", id: "buton", label: "Buton" }];
  const conns = [{ from: "led:A", to: "r:1" }, { from: "r:2", to: "board:13" }, { from: "led:C", to: "board:GND" }, { from: "buton:1.L", to: "board:2" }, { from: "buton:2.R", to: "board:GND" }];
  const text = "// ÖRNEK · henüz proje yok\nconst int LED = 13;\nconst int BUTON = 2;\n\nvoid setup() {\n  pinMode(LED, OUTPUT);\n  pinMode(BUTON, INPUT_PULLUP);\n}\n\nvoid loop() {\n  digitalWrite(LED, !digitalRead(BUTON));\n}\n";
  const layout = layoutCircuit("uno", comps, conns);
  return { id: "ornek", sample: true, name: "Örnek devre", kind: "devre", kindName: "ÖRNEK", desc: "Henüz proje yok. “Jarvis, bana bir proje yap” deyin.", files: [], src: null, code: [{ name: "ornek.ino", lang: "ARDUINO C++", text }], graph: importGraph([{ name: "ornek.ino", text }]), spec: null, circuit: { board: "uno", comps, conns, layout }, bom: bomOf("uno", comps), libs: [], facts: [["KART", "Arduino Uno"], ["PARÇA", "3"], ["BAĞLANTI", "5"], ["DURUM", "ÖRNEK"]] };
}

/** Sözle söylenen proje adını listede bulur ("robot kolu" → "Masaüstü Robot Kol"). */
export function findProject(list, q) {
  const f = (s) => String(s || "").toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9 ]+/g, " ").trim();
  const want = f(q).split(/\s+/).filter((w) => w.length > 1 && !/^(proje|projesi|projeyi|projem|projesini)$/.test(w));
  if (!want.length) return -1;
  let best = -1, top = 0;
  list.forEach((p, i) => {
    const words = f(`${p.name} ${base(p.path)}`).split(/\s+/);
    const s = want.reduce((n, w) => n + (words.includes(w) ? 1 : words.some((x) => x.length > 2 && w.length > 2 && (x.startsWith(w.slice(0, Math.max(3, w.length - 2))) || w.startsWith(x))) ? 0.8 : 0), 0) / want.length;
    if (s > top + 0.001) { top = s; best = i; }
  });
  return top >= 0.5 ? best : -1;
}
