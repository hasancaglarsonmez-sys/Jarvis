// Devre üretimi (masaüstündeki circuit.py ile aynı çıktı): Wokwi diagram.json, SVG şema, BOM, README.
export const BOARDS = {
  uno: { fqbn: "arduino:avr:uno", wokwi: "wokwi-arduino-uno", name: "Arduino Uno", core: "arduino:avr", logic: "5V" },
  nano: { fqbn: "arduino:avr:nano", wokwi: "wokwi-arduino-nano", name: "Arduino Nano", core: "arduino:avr", logic: "5V" },
  mega: { fqbn: "arduino:avr:mega", wokwi: "wokwi-arduino-mega", name: "Arduino Mega 2560", core: "arduino:avr", logic: "5V" },
  leonardo: { fqbn: "arduino:avr:leonardo", wokwi: "wokwi-arduino-uno", name: "Arduino Leonardo", core: "arduino:avr", logic: "5V" },
  esp32: { fqbn: "esp32:esp32:esp32", wokwi: "board-esp32-devkit-c-v4", name: "ESP32 DevKit", core: "esp32:esp32", logic: "3.3V" },
  esp32s3: { fqbn: "esp32:esp32:esp32s3", wokwi: "board-esp32-s3-devkitc-1", name: "ESP32-S3 DevKit", core: "esp32:esp32", logic: "3.3V" },
  esp8266: { fqbn: "esp8266:esp8266:nodemcuv2", wokwi: "board-esp32-devkit-c-v4", name: "NodeMCU ESP8266", core: "esp8266:esp8266", logic: "3.3V" },
  pico: { fqbn: "rp2040:rp2040:rpipico", wokwi: "wokwi-pi-pico", name: "Raspberry Pi Pico", core: "rp2040:rp2040", logic: "3.3V" },
};
export const PART_NAMES = {
  "wokwi-led": "LED", "wokwi-resistor": "Direnç", "wokwi-pushbutton": "Buton", "wokwi-servo": "Servo motor (SG90)",
  "wokwi-hc-sr04": "HC-SR04 ultrasonik sensör", "wokwi-dht22": "DHT22 sıcaklık/nem sensörü", "wokwi-lcd1602": "16x2 LCD (I2C)",
  "board-ssd1306": "0.96\" OLED (SSD1306, I2C)", "wokwi-buzzer": "Buzzer", "wokwi-potentiometer": "Potansiyometre",
  "wokwi-relay-module": "Röle modülü", "wokwi-neopixel": "WS2812 NeoPixel", "wokwi-led-ring": "NeoPixel halka",
  "wokwi-photoresistor-sensor": "LDR ışık sensörü", "wokwi-pir-motion-sensor": "PIR hareket sensörü", "wokwi-ir-receiver": "IR alıcı",
  "wokwi-membrane-keypad": "4x4 tuş takımı", "wokwi-7segment": "7 segment gösterge", "wokwi-rgb-led": "RGB LED",
  "wokwi-slide-switch": "Kaydırmalı anahtar", "wokwi-stepper-motor": "Step motor", "wokwi-a4988": "A4988 step sürücü",
  "wokwi-microsd-card": "microSD kart modülü", "wokwi-ds1307": "DS1307 RTC", "wokwi-mpu6050": "MPU6050 ivmeölçer/jiroskop",
  "wokwi-hx711": "HX711 yük hücresi yükselteci", "wokwi-analog-joystick": "Analog joystick", "wokwi-ili9341": "ILI9341 TFT ekran",
  "wokwi-max7219-matrix": "MAX7219 LED matris", "wokwi-ky-040": "KY-040 döner enkoder", "wokwi-gas-sensor": "MQ gaz sensörü",
  "wokwi-ntc-temperature-sensor": "NTC sıcaklık sensörü", "wokwi-ds18b20": "DS18B20 sıcaklık sensörü", "wokwi-dc-motor": "DC motor",
  "wokwi-tm1637-7segment": "TM1637 4 hane gösterge", ds3231: "DS3231 saat modülü", "reed-switch": "Manyetik kapı sensörü", "water-sensor": "Su seviyesi/kaçak sensörü",
};
const POWER = { gnd: "black", "5v": "red", vcc: "red", vin: "red", "3v3": "orange", "3.3v": "orange", "v+": "red", "v-": "black" };
const WIRES = ["green", "blue", "yellow", "purple", "cyan", "magenta", "orange", "gray", "white", "limegreen"];
const SVGC = { black: "#222", red: "#e53935", orange: "#fb8c00", green: "#43a047", blue: "#1e88e5", yellow: "#fdd835", purple: "#8e24aa", cyan: "#00acc1", magenta: "#d81b60", gray: "#757575", white: "#bdbdbd", limegreen: "#7cb342" };
const ALIAS = new Set(["board", "arduino", "mcu", "esp32", "esp", "pico", "uno", "nano", "mega", "kart"]);

export const board = (k) => BOARDS[String(k || "").toLowerCase()] || BOARDS.uno;
export const boardId = (k) => ({ uno: "uno", nano: "nano", mega: "mega" })[String(k || "").toLowerCase()] || "mcu";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const split = (ep) => { const s = String(ep || ""); const i = s.indexOf(":"); return i < 0 ? [s.trim(), ""] : [s.slice(0, i).trim(), s.slice(i + 1).trim()]; };
export function attrsOf(c) {
  if (c.attrs && typeof c.attrs === "object") return c.attrs;
  if (typeof c.attrs === "string") { try { const o = JSON.parse(c.attrs); if (o && typeof o === "object") return o; } catch { /* */ } }
  return {};
}
const compId = (c, i) => c.id || `part${i + 1}`;
export const label = (c) => c.label || PART_NAMES[c.type] || String(c.type || "").replace("wokwi-", "");

export function normalize(bk, connections) {
  const bid = boardId(bk);
  return (connections || []).map((c, i) => {
    let [ap, apin] = split(c.from ?? c.a), [bp, bpin] = split(c.to ?? c.b);
    if (ALIAS.has(ap.toLowerCase())) ap = bid;
    if (ALIAS.has(bp.toLowerCase())) bp = bid;
    let color = c.color || "";
    if (!color) for (const p of [apin, bpin]) { const k = p.toLowerCase().split(".")[0]; if (POWER[k]) { color = POWER[k]; break; } }
    return { aPart: ap, aPin: apin || "?", bPart: bp, bPin: bpin || "?", color: color || WIRES[i % WIRES.length] };
  });
}

/** Kart ucunun Wokwi'deki adı: board:GND → GND.1, ESP32'de board:36 → VP, Pico'da board:15 → GP15. */
export function wokwiPin(bk, pin) {
  const k = String(bk || "uno").toLowerCase(), p = String(pin || "").trim(), g = p.replace(/^(GPIO|IO|D|GP)(?=\d)/i, ""), u = p.toUpperCase();
  if (/^GND(\.\d)?$/.test(u)) return u === "GND" ? "GND.1" : u;
  if (/^(3V3|3\.3V)$/.test(u)) return { esp32: "3V3", esp32s3: "3V3.1", esp8266: "3V3", pico: "3V3" }[k] || "3.3V";
  if (u === "5V") return { pico: "VBUS" }[k] || "5V";
  if (u === "VIN") return { esp32: "5V", esp32s3: "5V", esp8266: "5V", pico: "VSYS" }[k] || "VIN";
  if (k === "esp32") return { 36: "VP", 39: "VN", 1: "TX", 3: "RX", SDA: "21", SCL: "22" }[g] || { SDA: "21", SCL: "22", TX2: "17", RX2: "16" }[u] || g;
  if (k === "esp32s3") return { 43: "TX", 44: "RX", SDA: "8", SCL: "9" }[g] || g;
  if (k === "pico") return /^\d+$/.test(g) ? "GP" + g : { SDA: "GP4", SCL: "GP5", A0: "GP26", A1: "GP27", A2: "GP28" }[u] || p;
  if (k === "uno" || k === "nano" || k === "leonardo") return { SDA: "A4", SCL: "A5" }[u] || (/^D\d+$/i.test(p) ? g : p);
  return /^D\d+$/i.test(p) ? g : p;
}

/** D: parça tablosu (maker/parts.json). Verilirse Wokwi'de olmayan parçaların yerine benzeri konur ya da parça atlanır. */
export function wokwiDiagram(bk, comps, conns, D = null) {
  const b = board(bk), bid = boardId(bk), parts = [{ type: b.wokwi, id: bid, top: 0, left: 0, attrs: {} }], sub = new Map(), join = new Map(), feed = new Map();
  comps.forEach((c, i) => {
    const id = compId(c, i), def = D?.types?.[c.type], w = def && "wokwi" in def ? def.wokwi : undefined;
    if (w === null) { sub.set(id, null); if (def.supply) for (const [n, role] of Object.entries(def.pins)) feed.set(`${id}:${n}`, role === "src-" ? "GND" : def.supply > 5.5 ? "VIN" : "5V"); return; }
    if (w === "tel") { join.set(id, Object.keys(def.pins)); return; }   // diyot gibi: iki ucu birleşik sayılır
    const attrs = Object.fromEntries(Object.entries({ ...(w?.attrs || {}), ...attrsOf(c) }).map(([k, v]) => [k, String(v)]));
    if (c.value != null && attrs.value == null) attrs.value = String(c.value);
    if (/^wokwi-lcd(1602|2004)$/.test(c.type) && !attrs.pins && (conns || []).some((x) => [x.from ?? x.a, x.to ?? x.b].some((e) => new RegExp(`^${id}:(SDA|SCL)$`, "i").test(String(e))))) attrs.pins = "i2c";
    if (w?.pins) sub.set(id, w.pins);
    parts.push({ type: w?.type || c.type || "wokwi-led", id, top: -180 + Math.floor((parts.length - 1) / 3) * 140, left: 330 + ((parts.length - 1) % 3) * 150, attrs });
  });
  let ws = normalize(bk, conns);
  for (const [id, [p1, p2]] of join) {
    const mine = (w, pin) => (w.aPart === id && w.aPin === pin ? [w.bPart, w.bPin] : w.bPart === id && w.bPin === pin ? [w.aPart, w.aPin] : null), a = ws.map((w) => mine(w, p1)).find(Boolean);
    ws = ws.filter((w) => !mine(w, p1)).map((w) => { const z = mine(w, p2); return !z ? w : a && { ...w, aPart: a[0], aPin: a[1], bPart: z[0], bPin: z[1] }; }).filter(Boolean);
  }
  ws = ws.map((w) => { const a = feed.get(`${w.aPart}:${w.aPin}`), z = feed.get(`${w.bPart}:${w.bPin}`); return { ...w, ...(a ? { aPart: bid, aPin: a } : {}), ...(z ? { bPart: bid, bPin: z } : {}) }; }).filter((w) => w.aPart !== w.bPart);
  const pin = (part, n) => (part === bid ? wokwiPin(bk, n) : sub.has(part) ? sub.get(part)?.[n] : n);
  const connections = ws.map((c) => { const a = pin(c.aPart, c.aPin), z = pin(c.bPart, c.bPin); return a && z && [`${c.aPart}:${a}`, `${c.bPart}:${z}`, c.color, []]; }).filter(Boolean);
  return { version: 1, author: "Jarvis", editor: "wokwi", parts, connections, dependencies: {} };
}

export function bom(bk, comps, extra = []) {
  const items = [{ part: board(bk).name, qty: 1, note: "" }];
  const add = (part, qty, note) => { const it = items.find((x) => x.part === part); if (it) it.qty += qty; else items.push({ part, qty, note }); };
  for (const c of comps) {
    const a = attrsOf(c);
    let name = label(c);
    if (c.type === "wokwi-resistor") name = `Direnç ${a.value ?? c.value ?? ""}Ω`.replace("ΩΩ", "Ω");
    if (c.type === "wokwi-led" && a.color) name = `LED (${a.color})`;
    add(name, 1, c.note || "");
  }
  if (!items.find((x) => x.part === "Jumper kablolar")) items.push({ part: "Jumper kablolar", qty: 1, note: "erkek-erkek / erkek-dişi set" });
  if (!items.find((x) => x.part === "Breadboard")) items.push({ part: "Breadboard", qty: 1, note: "" });
  for (const e of extra || []) add(e.part || "?", Number(e.qty) || 1, e.note || "");
  return items;
}

export function svg(bk, comps, conns, title = "") {
  const b = board(bk), bid = boardId(bk), cs = normalize(bk, conns);
  const labels = { [bid]: b.name };
  comps.forEach((c, i) => { const a = attrsOf(c); const n = label(c); labels[compId(c, i)] = (n + (a.value && !n.includes(String(a.value)) && !/k|m/i.test(n.replace(/^\S+/, "")) ? ` ${a.value}` : "") + (a.color && !/\(/.test(n) ? ` (${a.color})` : "")).slice(0, 30); });
  const pins = {}, order = [bid];
  for (const c of cs) for (const [p, pin] of [[c.aPart, c.aPin], [c.bPart, c.bPin]]) {
    if (!order.includes(p)) order.push(p);
    (pins[p] ||= []).includes(pin) || pins[p].push(pin);
  }
  comps.forEach((c, i) => { if (!order.includes(compId(c, i))) order.push(compId(c, i)); });
  const PH = 20, HEAD = 34, BW = 170, boxes = {}, anchors = {};
  boxes[bid] = [40, 70, BW + 20, HEAD + Math.max(1, (pins[bid] || []).length) * PH + 14];
  const colX = [420, 680], colY = [70, 70];
  for (const p of order.slice(1)) {
    const h = HEAD + Math.max(1, (pins[p] || []).length) * PH + 14, k = colY[0] <= colY[1] ? 0 : 1;
    boxes[p] = [colX[k], colY[k], BW, h]; colY[k] += h + 30;
  }
  for (const [p, [x, y, w]] of Object.entries(boxes)) (pins[p] || []).forEach((pin, j) => {
    const py = y + HEAD + j * PH + 10; anchors[p + "|" + pin] = p === bid ? [x + w, py, true] : [x, py, false];
  });
  const W = 900, H = Math.max(Math.max(...Object.values(boxes).map(([, y, , h]) => y + h)) + 40, 300);
  const out = [`<svg class="wiring" xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system, Segoe UI, Arial, sans-serif">`,
    `<rect width="100%" height="100%" fill="#0b1220"/>`,
    `<text x="40" y="38" fill="#7fdcff" font-size="20" font-weight="bold">${esc(title || "Devre Şeması")}</text>`,
    `<text x="40" y="58" fill="#8aa" font-size="12">${esc(b.name)} · mantık seviyesi ${b.logic} · Jarvis tarafından üretildi</text>`];
  for (const c of cs) {
    const a = anchors[c.aPart + "|" + c.aPin], z = anchors[c.bPart + "|" + c.bPin];
    if (!a || !z) continue;
    const d1 = a[2] ? 60 : -60, d2 = z[2] ? 60 : -60;
    out.push(`<path d="M${a[0]},${a[1]} C${a[0] + d1},${a[1]} ${z[0] + d2},${z[1]} ${z[0]},${z[1]}" stroke="${SVGC[c.color] || esc(c.color)}" stroke-width="3" fill="none" opacity="0.9"/>`);
  }
  for (const p of order) {
    const bx = boxes[p]; if (!bx) continue;
    const [x, y, w, h] = bx, isB = p === bid;
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${isB ? "#12324a" : "#1b2433"}" stroke="${isB ? "#29b6f6" : "#546e7a"}" stroke-width="2"/>`,
      `<text x="${x + 10}" y="${y + 22}" fill="#e0f7ff" font-size="13" font-weight="bold">${esc(labels[p] || p)}</text>`,
      `<text x="${x + w - 8}" y="${y + 22}" fill="#78909c" font-size="10" text-anchor="end">${esc(p)}</text>`);
    for (const pin of pins[p] || []) {
      const [ax, ay, right] = anchors[p + "|" + pin];
      out.push(`<circle cx="${ax}" cy="${ay}" r="4" fill="#ffd54f"/>`,
        `<text x="${right ? ax - 10 : ax + 10}" y="${ay + 4}" fill="#cfd8dc" font-size="12" text-anchor="${right ? "end" : "start"}">${esc(pin)}</text>`);
    }
  }
  out.push("</svg>");
  return out.join("\n");
}

export function readme({ name, board: bk, description = "", components = [], connections = [], libraries = [], notes = "", extra = [], how = "", steps = [], tests = [], trouble = [], safety = [], tune = [], verify = [], prints = [] }) {
  const b = board(bk), ul = (a) => a.map((x) => `- ${x}`);
  const L = [`# ${name}`, "", description, "", `**Kart:** ${b.name} (\`${b.fqbn}\`) — mantık seviyesi ${b.logic}`, "",
    ...(how ? ["## Nasıl çalışır", "", how, ""] : []), ...(safety.length ? ["## Güvenlik", "", ...ul(safety), ""] : []),
    "## Malzeme listesi (BOM)", "", "| Parça | Adet | Not |", "|---|---|---|",
    ...bom(bk, components, extra).map((i) => `| ${i.part} | ${i.qty} | ${i.note} |`),
    "", "## Bağlantılar", "", "| Nereden | Nereye | Kablo |", "|---|---|---|",
    ...normalize(bk, connections).map((c) => `| ${c.aPart}:${c.aPin} | ${c.bPart}:${c.bPin} | ${c.color} |`),
    "", "![Bağlantı şeması](wiring.svg)", ""];
  if (libraries.length) L.push("## Kütüphaneler", "", ...libraries.map((l) => `- ${l}`), "");
  if (steps.length) L.push("## Montaj adımları", "", ...steps.map((s, i) => `${i + 1}. ${s.t ? `**${s.t}.** ` : ""}${s.d}`), "");
  if (prints.length) L.push("## 3D baskı", "", "Parçalar tablaya oturur biçimde, mm ölçeğinde. PC'de `stl` klasöründedir; her yerde 3D görüntüleyicideki **STL** düğmesi hepsini tek zip olarak indirir:", "", ...ul(prints.map((p) => `\`${p}.stl\``)), "", "Öneri: PLA ya da PETG, 0,2 mm katman, %15-20 doluluk, 3 duvar.", "");
  if (tests.length) L.push("## Deneme", "", ...ul(tests), "");
  if (tune.length) L.push("## Kodun başındaki ayarlar", "", "| Ayar | Ne işe yarar |", "|---|---|", ...tune.map((t) => `| \`${t.k}\` | ${t.d} |`), "");
  if (trouble.length) L.push("## Sorun giderme", "", ...trouble.map((t) => `- **${t.p}** ${t.s ? "→ " + t.s : ""}`), "");
  if (verify?.length) L.push("## Jarvis'in denetimi", "", ...verify.flatMap((v) => String(v).split("\n")).map((v) => (/^- /.test(v) ? "  " + v : "- " + v)), "");
  if (notes) L.push("## Notlar ve güvenlik", "", notes, "");
  L.push("## Simülasyon (Wokwi)", "", "1. https://wokwi.com adresinde aynı kartla yeni proje açın.",
    "2. `sketch.ino` sekmesine `.ino` kodunu, `diagram.json` sekmesine `diagram.json` içeriğini yapıştırın.",
    "3. Kütüphaneleri `libraries.txt` dosyasından Library Manager'a ekleyin.", "",
    "## Yükleme", "", `PC'deki Jarvis'e "${name} projesini karta yükle" deyin ya da:`,
    `\`arduino-cli compile --fqbn ${b.fqbn} .\` ve \`arduino-cli upload -p <PORT> --fqbn ${b.fqbn} .\``, "");
  return L.join("\n");
}

export function wokwiToml(sketch, bk) {
  const core = board(bk).core;
  const fw = core.startsWith("arduino:avr") ? `build/${sketch}.ino.hex` : core.startsWith("rp2040") ? `build/${sketch}.ino.uf2` : `build/${sketch}.ino.merged.bin`;
  return `[wokwi]\nversion = 1\nfirmware = '${fw}'\nelf = 'build/${sketch}.ino.elf'\n`;
}

export function safeName(s) {
  const t = String(s || "").toLowerCase().replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ş/g, "s").replace(/ö/g, "o").replace(/ç/g, "c")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  return (t || "proje").slice(0, 60);
}
