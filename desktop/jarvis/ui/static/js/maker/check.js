// Devre denetçisi: çalışmayacak ya da tehlikeli bağlantıları bulur (kısa devre, 5V → 3.3V pin, dirençsiz LED, ortak olmayan GND,
// karta doğrudan bağlı motor, yetmeyen akım, kod ↔ devre uyuşmazlığı…) ve güvenle düzeltilebilenleri kendisi düzeltir.
// Parça bilgisi parts.json'da. PC tarafı (jarvis/tools/circuit_check.py) aynı kuralları uygular; ortak testler ikisini karşılaştırır.
import { boardId, attrsOf, PART_NAMES } from "../circuit.js";

let DB = null, READY = null;
/** Parça tablosunu yükler (tarayıcı: fetch). Testler hazır nesneyi setParts ile verir. */
export const loadParts = () => (READY ||= fetch(new URL("./parts.json", import.meta.url)).then((r) => r.json()).then(setParts).catch((e) => { READY = null; throw e; }));
export const setParts = (d) => (DB = d);
export const parts = () => DB;

export const boardKey = (b) => { const k = String(b || "").trim().toLowerCase(); return DB.boards[k] ? k : "uno"; };
/** Parça türünün tablodaki adı ("led", "hc-sr04", "wokwi-led" → "wokwi-led"); tanınmıyorsa "". */
export function typeOf(t) {
  const k = String(t || "").trim().toLowerCase().replace(/[_ ]/g, "-"), s = k.replace(/^(wokwi|board|jarvis|arduino)-/, "");
  for (const x of [k, s, "wokwi-" + s, "board-" + s]) { if (DB.types[x]) return x; if (DB.alias[x]) return DB.alias[x]; }
  return "";
}
export const pinsOf = (def, attrs = {}) => (def.par && String(attrs.pins || "").toLowerCase() === "full" ? def.par : def.pins);
/** Parçanın bacağı: büyük/küçük harf ve takma adlar ("sig" → "PWM"); yoksa "". */
export function pinOf(def, pin, attrs = {}) {
  const keys = Object.keys(pinsOf(def, attrs)), P = String(pin).trim(), U = P.toUpperCase(), base = U.replace(/\.\d+$/, "");
  const has = (x) => keys.find((k) => k.toUpperCase() === String(x).toUpperCase()) || "";
  let k = keys.includes(P) ? P : has(U) || has((def.alias || {})[U] || "") || has(base) || has((def.alias || {})[base] || "");
  for (const a of (DB.pin_alias[U] || DB.pin_alias[base] || "").split(" ")) k ||= a ? has(a) : "";
  return k;
}
/** Kart bacağı → { k: gpio|gnd|5v|3v3|vin|other|flash|bad, id }. */
export function boardPin(key, pin) {
  const B = DB.boards[key], p = String(pin).trim().toUpperCase().replace(/[\s~#]/g, "").replace(/^\+/, "");
  if (/^[ADP]?GND(\.?\d+)?$|^G$|^-$/.test(p)) return { k: "gnd", id: "GND" };
  if (/^(3V3|3\.3V?|3V)(OUT|\(OUT\))?(\.\d+)?$/.test(p)) return { k: "3v3", id: "3V3" };
  if (/^(5V|5V0|V5|VBUS|VUSB|USB)(\.\d+)?$/.test(p)) return { k: "5v", id: "5V" };
  if (/^(VIN|VSYS|VU|VV|RAW)(\.\d+)?$/.test(p)) return B.vin[1] < 6 && key !== "pico" ? { k: "5v", id: "5V" } : { k: "vin", id: "VIN" };
  if (/^(AREF|IOREF|RST|RESET|EN|RUN|CHIP_PU|BOOT|ADC_VREF|3V3_EN|NC)(\.\d+)?$/.test(p)) return { k: "other", id: p };
  const r = p.replace(/\.\d+$/, ""), has = (l, x) => (l || "").split(" ").includes(x);
  const id = B.same[r] || (/^A\d+$/.test(r) ? r : (/^(?:GPIO_?|GP|IO|D|PIN)?(\d+)$/.exec(r) || [])[1]);
  if (!id) return { k: "bad", id: p };
  if (has(B.pins, id)) return { k: "gpio", id };
  return { k: has(B.flash, id) ? "flash" : "bad", id };
}

// ---------------------------------------------------------------- kod
const TOK = /R"(\w*)\([\s\S]*?\)\1"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
export const noComments = (c) => String(c || "").replace(TOK, (m) => (m[0] === "/" ? " " : m));
export const bare = (c) => String(c || "").replace(TOK, (m) => (m[0] === "/" ? " " : m[0] === "'" ? "' '" : '""'));
export const includesOf = (c) => [...noComments(c).matchAll(/^[ \t]*#[ \t]*include[ \t]*[<"]([^>"\n]+)[>"]/gm)].map((m) => m[1].trim());

/** Koddaki pin sabitleri: ad → değer, dizi → değerler. */
function constsOf(code) {
  const one = {}, many = {};
  for (const m of code.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+\(?(?:GPIO_NUM_)?([AD]?\d+)\)?[ \t]*$/gm)) one[m[1]] = m[2];
  for (const m of code.matchAll(/\b(?:int|byte|short|long|auto|char|uint8_t|int8_t|uint16_t|int16_t|uint32_t|int32_t|gpio_num_t|size_t)\s+([A-Za-z_]\w*\s*(?:\[[^\]]*\])?\s*[={][^;]*);/g)) {
    const arr = /^([A-Za-z_]\w*)\s*\[[^\]]*\]\s*=?\s*\{([^}]*)\}/.exec(m[1]);
    if (arr) { many[arr[1]] = arr[2].split(",").map((s) => s.trim()).filter(Boolean); continue; }
    for (const part of m[1].split(",")) { const v = /^\s*([A-Za-z_]\w*)\s*(?:=|\{)\s*(?:GPIO_NUM_)?([AD]?\d+)\s*\}?\s*$/.exec(part); if (v) one[v[1]] = v[2]; }
  }
  return { one, many };
}
const CALLS = { pinMode: "mode", digitalWrite: "out", digitalRead: "in", analogRead: "adc", analogWrite: "pwm", tone: "out", pulseIn: "in", ledcAttach: "pwm", ledcAttachPin: "pwm", digitalPinToInterrupt: "intr", touchRead: "in", dacWrite: "out" };
/** Kodun kullandığı pinler: [{ pin, how, mode }] (çözülemeyen ifadeler atlanır). */
export function pinUses(code, key) {
  const src = bare(code), C = constsOf(src), out = [];
  const gpio = (v) => { const p = boardPin(key, v); return p.k === "gpio" || p.k === "flash" ? p.id : ""; };
  const solve = (e) => {
    e = e.trim().replace(/^\(\s*\w+\s*\)\s*/, "");
    if (/^[AD]?\d+$/.test(e)) return [gpio(e)];
    if (C.one[e] !== undefined) return [gpio(C.one[e])];
    const a = /^([A-Za-z_]\w*)\s*\[/.exec(e); if (a && C.many[a[1]]) return C.many[a[1]].map((v) => gpio(C.one[v] ?? v));
    return [];
  };
  for (const m of src.matchAll(/\b(pinMode|digitalWrite|digitalRead|analogRead|analogWrite|tone|pulseIn|ledcAttachPin|ledcAttach|digitalPinToInterrupt|touchRead|dacWrite)\s*\(\s*([^,();]+?)\s*(?:,\s*([^,();]+?)\s*)?[,)]/g))
    for (const pin of solve(m[2])) if (pin) out.push({ pin, how: CALLS[m[1]], mode: m[1] === "pinMode" ? (m[3] || "").trim() : "" });
  return out;
}
/** Bu pin kodda geçiyor mu? (sayı olarak ya da değeri bu pin olan, kullanılan bir sabitle) */
function mentions(code, key, id) {
  const src = bare(code).replace(/^[ \t]*#[ \t]*include.*$/gm, ""), C = constsOf(src), same = (v) => { const p = boardPin(key, v); return (p.k === "gpio" || p.k === "flash") && p.id === id; };
  const count = (n) => [...src.matchAll(new RegExp(`\\b${n}\\b`, "g"))].length;
  for (const [n, v] of Object.entries(C.one)) if (same(v) && count(n) > 1) return true;
  for (const [n, l] of Object.entries(C.many)) if (l.some((v) => same(C.one[v] ?? v)) && count(n) > 1) return true;
  const own = new Set(Object.values(C.one).filter(same)); // yalnız tanımda geçen sayı kullanım sayılmaz
  for (const m of src.matchAll(/\b(?:[AD]\d+|GPIO_NUM_\d+|\d+)\b/g)) {
    if (!same(m[0].replace("GPIO_NUM_", ""))) continue;
    if (own.size && /(?:#[ \t]*define[ \t]+\w+[ \t]+\(?|[A-Za-z_]\w*\s*(?:=|\{)\s*)$/.test(src.slice(Math.max(0, m.index - 80), m.index))) continue;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- denetim
const num = (s) => { const m = /(\d+(?:[.,]\d+)?)\s*([kKmM]?)/.exec(String(s ?? "")); return m ? Number(m[1].replace(",", ".")) * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1) : 0; };
const VF = { red: 2, orange: 2, yellow: 2.1, green: 2.4, blue: 3, white: 3, purple: 3, pink: 3 };
const r1 = (x) => Math.round(x * 10) / 10;

/** Projeyi iç gösterime çevirir: parçalar, hatlar (netler), beslemeler. */
function graph(p) {
  const key = boardKey(p.board), bid = boardId(key), B = DB.boards[key], out = [], add = (lv, id, m, x) => out.push({ lv, id, m, ...x });
  const comps = new Map();
  (p.components || []).forEach((c, i) => {
    const id = String(c.id || `part${i + 1}`), type = typeOf(c.type), def = DB.types[type] || null, attrs = { ...attrsOf(c) };
    if (def?.par && !attrs.pins && (p.connections || []).some((w) => [w.from ?? w.a, w.to ?? w.b].some((e) => new RegExp(`^${id.replace(/\W/g, "\\$&")}:(RS|E|EN|V0|D[4-7])$`, "i").test(String(e || "").trim())))) attrs.pins = "full";
    comps.set(id, { id, type, def, attrs, c, pins: def ? pinsOf(def, attrs) : null, name: `${c.label || (def && def.name) || PART_NAMES[c.type] || c.type || "Parça"} (${id})`, used: new Set() });
  });
  const up = {}, find = (n) => { while (up[n] !== n) n = up[n]; return n; }, node = (n) => { if (!(n in up)) up[n] = n; return n; };
  const join = (a, b) => { a = find(node(a)); b = find(node(b)); if (a !== b) up[b] = a; };
  for (const n of ["#gnd", "#5v", "#3v3", "#vin"]) node(n);
  const KARTLAR = new Set(["board", "arduino", "mcu", "esp32", "esp", "pico", "uno", "nano", "mega", "kart"]);
  const end = (ep) => {
    const s = String(ep || ""), i = s.indexOf(":"), part = (i < 0 ? s : s.slice(0, i)).trim(), pin = i < 0 ? "" : s.slice(i + 1).trim();
    if (!comps.has(part) && (part === bid || KARTLAR.has(part.toLowerCase()))) {
      const b = boardPin(key, pin);
      if (b.k === "bad" || b.k === "flash") { add(2, b.k === "flash" ? "flash_pin" : "kart_pin_yok", b.k === "flash" ? `${B.name} GPIO ${b.id} dahili flash belleğe bağlı, kullanılamaz.` : `${B.name} kartında "${pin || "?"}" adlı bacak yok.`, { ep: s }); return ""; }
      return node(b.k === "gpio" ? "#" + b.id : b.k === "other" ? "#~" + b.id : "#" + b.k);
    }
    const c = comps.get(part);
    if (!c) { add(2, "parca_yok", `Bağlantıdaki "${part || "?"}" parça listesinde yok.`, { ep: s }); return ""; }
    if (!c.def) return node(part + "|" + pin.toUpperCase());
    const q = pinOf(c.def, pin, c.attrs);
    if (!q) { add(2, "bacak_yok", `${c.name} üzerinde "${pin || "?"}" bacağı yok (bacaklar: ${Object.keys(c.pins).join(", ")}).`, { ep: s }); return ""; }
    c.used.add(q); return node(part + "|" + q);
  };
  for (const w of p.connections || []) { const a = end(w.from ?? w.a), b = end(w.to ?? w.b); if (a && b) join(a, b); }
  for (const c of comps.values()) for (const l of (c.def?.link || "").split(" ")) if (l) { const [a, b] = l.split("="); if (c.used.has(a) || c.used.has(b)) join(c.id + "|" + a, c.id + "|" + b); }
  const nets = new Map(), net = (n) => { if (!(n in up)) return null; const r = find(n); if (!nets.has(r)) nets.set(r, { gpio: [], gnd: false, main: false, v: [], roles: [], rail: "" }); return nets.get(r); };
  for (const n of Object.keys(up)) {
    const x = net(n);
    if (n === "#gnd") { x.gnd = x.main = true; continue; }
    if (n === "#5v" || n === "#3v3") { x.v.push({ v: n === "#5v" ? 5 : 3.3, by: n }); x.rail ||= n; continue; }
    if (n === "#vin") { x.vin = true; continue; }
    if (n[0] === "#") { if (n[1] !== "~") x.gpio.push(n.slice(1)); continue; }
    const i = n.lastIndexOf("|"), c = comps.get(n.slice(0, i)), pin = n.slice(i + 1), role = c.pins ? c.pins[pin] : "";
    x.roles.push({ c, pin, role });
    if (role === "src+") x.v.push({ v: c.def.supply, by: c.id });
    if (role === "src-") { x.gnd = true; (x.minus ||= []).push(c.id); }
  }
  const at = (c, pin) => net(c.id + "|" + pin);
  // Diyot (0.7V düşer) ve kaydırmalı anahtar beslemeyi öbür uca taşır
  const src = (x) => x.v.find((q) => q.by[0] !== "#") || x.v[0];   // ayrı kaynak varsa akım ondan gelir
  for (let i = 0; i < 4; i++) for (const c of comps.values()) {
    if (c.type === "diode") { const a = at(c, "A"), k = at(c, "C"); if (a && k && a.v.length && !k.v.length) k.v.push({ v: r1(a.v[0].v - 0.7), by: src(a).by, via: c.id }); }
    if (c.type === "wokwi-slide-switch") { const l = ["1", "2", "3"].map((q) => at(c, q)).filter(Boolean), s = l.find((x) => x.v.length); if (s) for (const x of l) if (!x.v.length && !x.gnd) x.v.push({ v: s.v[0].v, by: src(s).by, via: c.id }); }
  }
  return { key, bid, B, comps, nets: [...nets.values()], at, net, out, add };
}

/** Proje → { ok, issues: [{ lv: 2 hata | 1 uyarı | 0 bilgi, id, m }], power: [{ name, ma, peak, max }], parts, wires }. */
export function check(p) {
  const g = graph(p), { key, B, comps, nets, at, add } = g, code = String(p.code || ""), src = bare(code), inc = includesOf(code), v33 = B.logic < 4;
  const avr = B.logic > 4, nm = (id) => comps.get(id)?.name || id, volt = (x) => (x?.v.length ? x.v[0].v : 0), uses = pinUses(code, key), consts = constsOf(src);
  const G = (n) => (/^\d/.test(n) ? (v33 ? "GPIO " : "D") + n : n);
  const res = [...comps.values()].filter((c) => c.type === "wokwi-resistor").map((c) => ({ a: at(c, "1"), b: at(c, "2"), r: num(c.attrs.value ?? c.c.value ?? 220) || 220 })).filter((x) => x.a && x.b);
  const through = (x) => res.filter((q) => q.a === x || q.b === x).map((q) => ({ to: q.a === x ? q.b : q.a, r: q.r }));
  const modeOf = (pin) => uses.find((u) => u.how === "mode" && u.pin === pin)?.mode || "";

  // 1) Hatlar: kısa devre, gerilim çakışması, pin çakışması, seviye
  for (const x of nets) {
    const vs = [...new Set(x.v.map((s) => s.v))].sort((a, b) => a - b), pins = x.gpio.map(G).join(" ve ");
    if (x.gnd && x.v.length) add(2, "kisa_devre", `KISA DEVRE: ${vs[0]}V besleme doğrudan GND'ye bağlı${x.v[0].by[0] === "#" ? "" : ` (${nm(x.v[0].by)})`}.`);
    if (vs.length > 1 && vs.at(-1) - vs[0] > 0.4) add(2, "gerilim_catismasi", `${vs.join("V ve ")}V aynı hatta birleşiyor${x.v.some((s) => s.by === "#5v") && vs.at(-1) > 5.5 ? "; araya voltaj düşürücü (buck, 5V) koyun" : ""}.`);
    if (x.vin && x.v.length && !x.gnd) { if (vs[0] > B.vin[1]) add(2, "vin_yuksek", `${vs[0]}V, ${B.name} VIN girişi için fazla (en çok ${B.vin[1]}V).`); else if (vs[0] < B.vin[0]) add(1, "vin_dusuk", `${B.name} VIN girişine ${vs[0]}V az gelir (en az ${B.vin[0]}V); 5V kaynağı doğrudan 5V bacağına bağlayın.`); }
    const outs = x.roles.filter((r) => r.role === "out" || r.role === "drv");
    if (new Set(outs.filter((r) => !(r.c.pins.SCK && /^(DO|MISO)$/.test(r.pin))).map((r) => r.c.id)).size > 1) add(2, "cakisma", `${outs.map((r) => `${r.c.name} ${r.pin}`).join(" ile ")} çıkışları birbirine bağlı.`);
    for (const r of x.roles) if (r.role === "drv" && (x.gnd || x.v.length)) add(2, "surucu_kisa", `${r.c.name} ${r.pin} çıkışı ${x.gnd ? "GND" : "besleme"} hattına bağlı; çıkış yalnız yüke gider.`);
    if (!x.gpio.length) continue;
    if (x.gpio.length > 1) add(2, "iki_pin", `${pins} birbirine bağlı.`);
    if (x.gnd) add(2, "gpio_gnd", `${pins} doğrudan GND'ye bağlı.`);
    else if (x.v.length) add(2, "gpio_ray", `${pins} doğrudan ${vs[0]}V hattına bağlı.`);
    for (const r of x.roles) if (r.role === "load") add(2, "gpio_yuk", `${r.c.name} doğrudan ${pins} bacağına bağlı; kart bu akımı veremez, araya sürücü (MOSFET modülü ya da motor sürücü) koyun.`, { part: r.c.id });
    for (const r of outs) {
      const d = r.c.def, vo = d.vout === "besleme" ? Math.max(0, ...Object.entries(r.c.pins).filter(([, o]) => o === "pwr").map(([q]) => volt(at(r.c, q)))) : d.vout || 0;
      if (v33 && vo > 3.6) add(2, "seviye_5v", `${r.c.name} ${r.pin} çıkışı ${vo}V veriyor; ${pins} en çok 3.3V kaldırır. Araya 1k + 2k gerilim bölücü koyun${d.v && d.v[0] <= 3.3 && d.vout === "besleme" ? " ya da parçayı 3V3 ile besleyin" : ""}.`, { part: r.c.id, pin: r.pin });
    }
    for (const r of x.roles) if (r.role === "in" && r.c.def.logic && r.c.def.logic < 4 && avr) add(1, "seviye_3v3", `${r.c.name} ${r.pin} girişi 3.3V'luk; ${B.name} 5V verir. Seri 1k direnç ya da seviye çevirici kullanın.`);
    for (const q of through(x)) for (const r of q.to.roles) if (r.role === "out" && v33) {
      const vo = r.c.def.vout === "besleme" ? Math.max(0, ...Object.entries(r.c.pins).filter(([, o]) => o === "pwr").map(([k]) => volt(at(r.c, k)))) : r.c.def.vout || 0; if (vo <= 3.6) continue;
      const down = through(x).find((z) => z.to.gnd), v = down ? (vo * down.r) / (down.r + q.r) : vo;
      if (v > 3.65) add(2, "seviye_5v", `${r.c.name} ${r.pin} çıkışı dirençten sonra da ${r1(v)}V; ${pins} için bölücü 1k (üst) + 2k (alt, GND'ye) olmalı.`);
      else if (v < 2.2) add(1, "bolucu", `${r.c.name} ${r.pin} gerilim bölücüden sonra ${r1(v)}V; ${B.name} bunu HIGH olarak okumayabilir.`);
    }
  }

  // 2) Parçalar: boş bacak, besleme, LED direnci, buton, I2C/SPI
  const feeds = new Map(), power = {}, far = new Set();
  const origin = (x, d = 0) => {
    if (!x || d > 6) return "";
    const s = x.v.find((q) => q.by[0] !== "#") || x.v[0]; if (s) return s.by;
    for (const r of x.roles) if (r.role === "drv") { const pw = Object.entries(r.c.pins).find(([, o]) => o === "pwr"); const o = pw && origin(at(r.c, pw[0]), d + 1); if (o) return o; }
    for (const r of x.roles) if (r.role === "con") for (const [q, o] of Object.entries(r.c.pins)) if (o === "con" && q !== r.pin) { const s2 = origin(at(r.c, q), d + 1); if (s2) return s2; }
    return "";
  };
  for (const c of comps.values()) {
    const d = c.def; if (!d) { if (!c.type) add(0, "tanimsiz", `${c.name}: bu parça tabloda yok, bağlantısını veri sayfasından doğrulayın.`); continue; }
    const opt = new Set((d.par && c.pins === d.par ? d.paropt || "" : d.opt || "").split(" ")), list = Object.entries(c.pins), alone = (x) => !x || (x.roles.length < 2 && !x.gpio.length && !x.gnd && !x.v.length && !x.vin);
    const empty = list.filter(([q, o]) => !opt.has(q) && o !== "nc" && alone(at(c, q)));
    if (empty.length) add(2, "bacak_bos", `${c.name}: ${empty.map(([q]) => q).join(", ")} bağlı değil.`, { part: c.id, pins: empty.map(([q]) => q) });
    const isOpen = (q) => empty.some(([e]) => e === q), i2c = c.pins.SDA === "io" && c.pins.SCL === "io";
    let sig = false;
    for (const [q, o] of list) {
      const x = at(c, q); if (!x || isOpen(q)) continue;
      if (x.gpio.length || through(x).some((z) => z.to.gpio.length)) sig = true;
      if (o === "pwr") {
        if (!x.v.length && !x.vin) add(2, "besleme_yok", `${c.name} ${q} bacağına besleme gelmiyor.`, { part: c.id, pin: q });
        else if (x.v.length && d.v && (volt(x) < d.v[0] - 0.01 || volt(x) > d.v[1] + 0.01)) add(2, "besleme_gerilimi", `${c.name} ${volt(x)}V ile beslenmiş; ${d.v[0]}–${d.v[1]}V ister.`, { part: c.id, pin: q });
        if (v33 && d.data && volt(x) * 0.7 > 3.35) add(1, "ws2812_seviye", `${c.name} ${volt(x)}V ile beslenince veri hattı en az ${r1(volt(x) * 0.7)}V ister, ${B.name} 3.3V verir. 5V hattına seri 1N4007 diyot (4.3V olur) ya da 74AHCT125 seviye çevirici koyun.`, { part: c.id });
      }
      if (o === "gnd" && !x.gnd) add(2, "gnd_yok", `${c.name} ${q} bacağı GND'ye bağlı değil.`, { part: c.id, pin: q });
      if (o === "gnd" && x.gnd && !x.main) far.add(c.id + "|" + q);
      if (o === "load" && d.v) { const ov = x.v.length ? volt(x) : (() => { for (const r of x.roles) if (r.role === "drv" && r.pin !== "OUT-") { const pw = Object.entries(r.c.pins).find(([, z]) => z === "pwr"); return pw ? volt(at(r.c, pw[0])) : 0; } return 0; })(); if (ov && (ov < d.v[0] - 0.01 || ov > d.v[1] + 0.01)) add(ov > d.v[1] ? 2 : 1, "yuk_gerilimi", `${c.name} ${ov}V alıyor; ${d.v[0]}–${d.v[1]}V ister.`, { part: c.id }); }
    }
    // ortak GND: kartla sinyal alışverişi olan parça ayrı bir eksi hattındaysa
    for (const f of [...far]) if (f.startsWith(c.id + "|")) { if (sig) add(2, "ortak_gnd", `${c.name} kartla ortak GND'de değil; güç kaynağının eksisini kartın GND'sine bağlayın.`, { part: c.id, pin: f.split("|")[1] }); far.delete(f); }
    // akım: en çok beslendiği hatta yazılır
    const n = d.data ? num(c.attrs.pixels) : 0, ma = n ? n * 20 : d.ma || 0; let peak = n ? n * 60 : d.peak || ma;
    const br = d.data && /setBrightness\s*\(\s*(\w+)\s*\)/.exec(src), bv = br ? Number(consts.one[br[1]] ?? br[1]) : NaN; if (bv >= 0) peak = Math.round((peak * Math.min(255, bv)) / 255);
    const pq = list.filter(([, o]) => o === "pwr" || o === "load").map(([q]) => origin(at(c, q))).find(Boolean);
    if (pq && ma) { const w = (feeds.get(pq) || feeds.set(pq, { ma: 0, peak: 0, who: [] }).get(pq)); w.ma += Math.min(ma, peak); w.peak += peak; w.who.push(c.name); }
    // LED: iki ucu da dirençsizse
    for (const [q, o] of list) if (o === "led+" && at(c, q) && !isOpen(q)) {
      const plus = at(c, q), mq = (list.find(([, z]) => z === "led-") || [])[0] || (c.type === "wokwi-7segment" ? "COM" : ""), minus = mq && at(c, mq), hot = (x) => !!x && (x.gpio.length > 0 || x.gnd || x.v.length > 0 || x.roles.some((r) => r.role === "drv" || r.role === "out"));
      if (hot(plus) && (hot(minus) || !minus)) add(2, "led_direnc", `${c.name}${list.length > 2 ? " " + q : ""} dirençsiz bağlı; LED ya da kart yanar. 220Ω seri direnç koyun.`, { part: c.id, pin: q });
      else {
        const s = [...through(plus).filter((z) => z.to.gpio.length || z.to.v.length), ...(minus ? through(minus).filter((z) => z.to.gnd || z.to.gpio.length) : [])][0], u = s ? (volt(s.to) || B.logic) - (VF[String(c.attrs.color || "").toLowerCase()] || 2) : 0;
        if (s && (u / s.r) * 1000 > 25) add(1, "led_akim", `${c.name} üzerinden ${Math.round((u / s.r) * 1000)} mA geçer; direnci en az ${Math.ceil((u / 0.015) / 10) * 10}Ω yapın.`, { part: c.id });
      }
    }
    // Buton: GPIO'ya giden uç boşta kalmamalı
    if (c.type === "wokwi-pushbutton") {
      const s1 = at(c, "1.l") || at(c, "1.r"), s2 = at(c, "2.l") || at(c, "2.r");
      if (alone(s1) || alone(s2)) add(2, "bacak_bos", `${c.name}: butonun iki ucu da bağlı olmalı (1.l ve 2.l).`, { part: c.id, pins: [] });
      for (const [a, b] of [[s1, s2], [s2, s1]]) if (a?.gpio.length && b) {
        const pull = through(a), pin = a.gpio[0], md = modeOf(pin), any = !md && /INPUT_PULLUP/.test(src);
        if (b.v.length && v33 && volt(b) > 3.6) add(2, "buton_5v", `${c.name} ${volt(b)}V'a bağlı; basınca ${G(pin)} pinine 5V gider. Butonu GND'ye bağlayıp INPUT_PULLUP kullanın.`, { part: c.id });
        if (b.gnd && !pull.some((z) => z.to.v.length) && !(code ? md === "INPUT_PULLUP" || any : true)) add(2, "buton_bosta", `${c.name} GND'ye bağlı ama ${G(pin)} pini INPUT_PULLUP değil; basılmadığında rastgele okunur.`, { part: c.id, pin, to: "v" });
        if (b.v.length && !pull.some((z) => z.to.gnd) && md !== "INPUT_PULLDOWN") add(2, "buton_bosta", `${c.name} beslemeye bağlı ama ${G(pin)} pininde GND'ye giden 10k direnç yok; basılmadığında rastgele okunur.`, { part: c.id, pin, to: "gnd" });
        if (/^(34|35|36|39)$/.test(pin) && key === "esp32" && md === "INPUT_PULLUP" && !pull.length) add(2, "pullup_yok", `ESP32 GPIO ${pin} dahili pull-up içermez; butonu 4, 13, 14, 25–27, 32 ya da 33'e alın.`);
      }
    }
    if (c.type === "wokwi-slide-switch" && !(at(c, "2") && (at(c, "1") || at(c, "3")))) add(2, "bacak_bos", `${c.name}: orta bacak (2) ve bir yan bacak bağlı olmalı.`, { part: c.id, pins: [] });
    if (i2c && !isOpen("SDA") && !isOpen("SCL")) {
      const a = at(c, "SDA").gpio[0], b = at(c, "SCL").gpio[0], w = /Wire\.begin\s*\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*[,)]/.exec(src), val = (e) => boardPin(key, consts.one[e] ?? e).id;
      const sda = w && v33 ? val(w[1]) : B.sda, scl = w && v33 ? val(w[2]) : B.scl;
      if (a && b && (a !== sda || b !== scl)) add(2, "i2c_pin", avr ? `${c.name}: ${B.name} I2C hattı SDA=${B.sda}, SCL=${B.scl} olmalı (devrede SDA=${a}, SCL=${b}).` : `${c.name}: devrede SDA=${a}, SCL=${b} ama kod SDA=${sda}, SCL=${scl} kullanıyor; Wire.begin(${a}, ${b}) yazın.`);
      if (v33 && volt(at(c, "VCC")) > 3.6) add(1, "i2c_5v", `${c.name} 5V ile beslenince I2C hattını 5V'a çeker; uzun ömür için ${d.v[0] <= 3.3 ? "3V3 ile besleyin" : "seviye çevirici kullanın"}.`, { part: c.id });
    }
    const mosi = ["MOSI", "DIN", "DI"].find((q) => c.pins[q] === "in"), hw = /\b(MFRC522|RF24|SD|Adafruit_ILI9341)\b/.test(src) && !/SPI\.begin\s*\(\s*\w/.test(src);
    if (avr && c.pins.SCK === "in" && mosi && hw && B.spi) { const [mo, , sk] = B.spi.split(" "), a = at(c, mosi)?.gpio[0], b = at(c, "SCK")?.gpio[0]; if (a && b && (a !== mo || b !== sk)) add(2, "spi_pin", `${c.name}: ${B.name} donanım SPI hattı MOSI=${mo}, SCK=${sk} olmalı (devrede MOSI=${a}, SCK=${b}).`); }
    if (/irf520/i.test(`${c.c.type} ${c.c.label || ""}`) && v33) add(1, "irf520", `${c.name}: IRF520 modülü 3.3V ile tam açılmaz; D4184 ya da LR7843 modülü alın.`);
  }
  for (const x of [g.net("#5v"), g.net("#vin")]) { const s = x?.v.find((q) => q.by[0] !== "#"); if (s) { const w = feeds.get(s.by) || feeds.set(s.by, { ma: 0, peak: 0, who: [] }).get(s.by); w.ma += B.self[0]; w.peak += B.self[1]; w.who.push(B.name); break; } }
  for (const [o, w] of feeds) {
    const s = comps.get(o), max = s ? num(s.attrs.ma) || s.def.ma_out : o === "#5v" ? B.v5_ma : o === "#3v3" ? B.v3_ma : 0, name = s ? s.name : o === "#5v" ? `${B.name} 5V hattı` : `${B.name} 3.3V hattı`;
    power[o] = { name, ma: w.ma, peak: w.peak, max };
    if (!max) continue;
    if (w.ma > max) add(2, "akim", `${name} en çok ${max} mA verir; ${w.who.join(", ")} yaklaşık ${w.ma} mA çeker. ${s ? "Daha güçlü bir kaynak seçin." : "Ayrı 5V güç kaynağı kullanın (GND ortak)."}`, { src: o });
    else if (w.peak > max * 1.3) add(1, "akim_tepe", `${name} en çok ${max} mA verir; ${w.who.join(", ")} anlık ${w.peak} mA çekebilir. ${s ? "Aynı anda hepsini tam güçte çalıştırmayın." : "Ayrı 5V kaynak daha güvenli."}`, { src: o });
  }

  // 3) ESP pin kuralları ve kod ↔ devre uyumu
  const has = (l, x) => (l || "").split(" ").includes(x), wired = new Map();
  for (const x of nets) for (const pin of x.gpio) { const near = [...x.roles.map((r) => ({ ...r, direct: true })), ...through(x).flatMap((z) => z.to.roles.map((r) => ({ ...r, direct: false })))].filter((r) => r.c.type !== "wokwi-resistor" && r.c.type !== "capacitor"); if (near.length) wired.set(pin, { x, near }); }
  for (const [pin, { x, near }] of wired) {
    const name = G(pin), drives = near.some((r) => r.role === "in" || r.role === "led+"), who = near[0].c.name;
    if (has(B.input_only, pin) && drives) add(2, "yalniz_giris", `${B.name} ${name} yalnız giriş; ${who} sürülemez. ${key === "esp32" ? "4, 13, 14, 16–19, 21–23, 25–27, 32, 33" : "2–13 ya da A0–A5"} arasından seçin.`);
    if (/^esp/.test(key) && has(B.strap, pin) && !(has("2 5", pin) && drives)) add(1, "acilis_pini", `${name} kart açılışında özel anlam taşır (${who}); açılmazsa başka pine alın.`);
    if (has(B.serial, pin) && /\bSerial\.begin/.test(src) && !near.some((r) => /^(TX|RX|TXD|RXD)$/.test(r.pin))) add(1, "seri_pin", `${name} seri porta ait; ${who} bağlıyken kart yüklemesi ve seri ekran bozulur.`);
    if (/\bWiFi\.(begin|softAP)/.test(src) && has(B.adc2, pin) && uses.some((u) => u.how === "adc" && u.pin === pin)) add(2, "adc2_wifi", `${name} (ADC2) Wi-Fi açıkken analog okuyamaz; ${key === "esp32" ? "32, 33, 34, 35, 36 ya da 39" : "1–10"} kullanın.`);
    for (const r of near) {
      const md = modeOf(pin); if (!r.direct) continue;
      if (r.role === "out" && md === "OUTPUT") add(2, "yon", `${r.c.name} ${r.pin} bir çıkış; kod ${name} için OUTPUT demiş, INPUT olmalı.`);
      if ((r.role === "in" || r.role === "led+") && /^INPUT/.test(md)) add(2, "yon", `${r.c.name} ${r.pin} bir giriş; kod ${name} için ${md} demiş, OUTPUT olmalı.`);
    }
    if (!code) continue;
    const bus = (has([B.sda, B.scl].join(" "), pin) && /\b(Wire|LiquidCrystal_I2C|Adafruit_SSD1306|Adafruit_MPU6050|Adafruit_BME280|RTC_DS\w+|U8G2\w*)\b/.test(src)) || (has(B.spi, pin) && /\b(SPI|MFRC522|RF24|SD|Adafruit_ILI9341|MD_\w+)\b/.test(src)) || near.some((r) => /^(TX|RX|TXD|RXD)$/.test(r.pin));
    if (!bus && near.some((r) => /^(in|out|io|led\+|led-|sw|p)$/.test(r.role)) && !mentions(code, key, pin)) add(1, "kod_pin_yok", `Devrede ${name} bacağına ${who} bağlı ama kod bu pini hiç kullanmıyor.`);
  }
  if (code) {
    for (const u of uses) {
      const own = u.pin === (avr ? "13" : key === "esp8266" ? "2" : key === "pico" ? "25" : "2");
      if (!wired.has(u.pin) && !own && !new RegExp(`randomSeed\\s*\\(\\s*analogRead`).test(src)) add(1, "devre_pin_yok", `Kod ${G(u.pin)} pinini kullanıyor ama devrede bu pine bir şey bağlı değil.`);
      if (avr && u.how === "pwm" && !has(B.pwm, u.pin)) add(2, "pwm_yok", `${B.name} ${G(u.pin)} pini PWM veremez (analogWrite); ${B.pwm.split(" ").join(", ")} kullanın.`);
      if ((key === "uno" || key === "nano") && u.how === "pwm" && has("9 10", u.pin) && inc.includes("Servo.h")) add(2, "servo_pwm", `Servo kütüphanesi ${G(u.pin)} pinindeki PWM'i kapatır; 3, 5, 6 ya da 11 kullanın.`);
      if ((key === "uno" || key === "nano") && u.how === "intr" && !has("2 3", u.pin)) add(2, "kesme_pini", `${B.name} kesmesi yalnız 2 ve 3 pinlerinde çalışır (kod ${u.pin} kullanıyor).`);
      if (u.how === "adc" && !has(B.adc, u.pin)) add(2, "adc_degil", `${B.name} ${G(u.pin)} analog okuyamaz.`);
    }
    codeChecks({ code, src, inc, key, avr, libs: p.libraries || [], add });
  } else add(2, "kod_yok", "Kod boş.");

  const seen = new Set(), issues = g.out.filter((i) => { const k = i.id + i.m; if (seen.has(k)) return false; seen.add(k); return true; });
  issues.sort((a, b) => b.lv - a.lv);
  return { ok: !issues.some((i) => i.lv === 2), issues, power: Object.values(power), parts: comps.size, wires: (p.connections || []).length };
}

/** Koda özel denetim: eksik fonksiyon, yarım kod, yanlış kütüphane, karta uymayan işlev. */
function codeChecks({ code, src, inc, key, avr, libs, add }) {
  if (/^\s*```/m.test(code)) add(2, "kod_citi", "Kodun içinde ``` işareti kalmış.");
  if (!/\bvoid\s+setup\s*\(\s*(void)?\s*\)/.test(src)) add(2, "setup_yok", "setup() fonksiyonu yok.");
  if (!/\bvoid\s+loop\s*\(\s*(void)?\s*\)/.test(src)) add(2, "loop_yok", "loop() fonksiyonu yok.");
  if (/(\/\/|\/\*)[^\n]*(\.\.\.\s*(kod|code|rest|devam|geri kalan)|kodun geri kalan|rest of (the )?code|existing code|your code here|buraya .{0,30}(ekle|yaz|gelecek)|\bTODO\b)/i.test(code)) add(2, "yarim_kod", "Kod yarım: tamamlanmamış bir bölüm (TODO, “buraya…”) var.");
  if (!/#[ \t]*else/.test(src)) for (const [a, b] of ["{}", "()", "[]"]) { const n = src.split(a).length - src.split(b).length; if (n) add(2, "parantez", `Kodda “${n > 0 ? b : a}” eksik (${Math.abs(n)} tane).`); }
  const cond = /#[ \t]*if/.test(src), have = libs.map((l) => String(l).split("@")[0].trim().toLowerCase()), built = DB.builtin.split(" ");
  for (const h of inc) {
    if (h === "Servo.h" && /^esp32/.test(key) && !cond) { add(2, "servo_esp32", "ESP32'de Servo.h çalışmaz; ESP32Servo.h kullanın."); continue; }
    if (built.includes(h) || /^(driver|esp|freertos|avr|soc|rom|hal|util)[/_]/.test(h)) continue;
    const lib = DB.libs[h]; if (!lib) { add(1, "kutuphane_bilinmiyor", `${h} hangi kütüphaneden, listede yok; Kütüphane Yöneticisi'nden doğrulayın.`); continue; }
    if (!(lib === "Servo" && avr) && !have.includes(lib.toLowerCase())) add(1, "kutuphane_eksik", `${h} için “${lib}” kütüphanesi listede yok.`, { lib });
  }
  for (const [cls, h] of Object.entries(DB.classes)) if (new RegExp(`(^|[;{}\\n])\\s*(static\\s+)?${cls}\\s+[A-Za-z_]\\w*\\s*[;(\\[{]`).test(src) && !inc.some((i) => i === h || (cls === "Servo" && i === "ESP32Servo.h") || (cls === "CRGB" && i === "FastLED.h") || (cls === "LiquidCrystal_I2C" && /LiquidCrystal/.test(i))) && !new RegExp(`\\b(class|struct)\\s+${cls}\\b`).test(src)) add(2, "include_yok", `${cls} kullanılıyor ama #include <${h}> yok.`, { h });
  if (/\bSerial\.(print|write|read|available)/.test(src) && !/\bSerial\.begin/.test(src)) add(1, "seri_baslamadi", "Serial.begin() çağrılmamış; seri ekrana yazı gelmez.");
  if (avr && /\bSerial\.printf\s*\(/.test(src)) add(2, "printf_avr", "Arduino Uno/Nano/Mega'da Serial.printf yok; Serial.print kullanın.");
  if (avr && /\b(ledcAttach|ledcSetup|ledcWrite|analogReadResolution|esp_\w+)\s*\(/.test(src)) add(2, "esp_islevi", "Kod ESP32'ye özel işlev kullanıyor ama kart Arduino.");
  if (avr && /\bWire\.begin\s*\(\s*\w+\s*,\s*\w+/.test(src)) add(2, "wire_avr", "Arduino'da Wire.begin(sda, scl) yok; Wire.begin() yazın.");
  if (/^esp32/.test(key) && /\b(ledcSetup|ledcAttachPin)\s*\(/.test(src) && !cond) add(2, "ledc_eski", "ledcSetup/ledcAttachPin ESP32 çekirdeği 3.x'te kaldırıldı; ledcAttach(pin, frekans, bit) ve ledcWrite(pin, değer) kullanın.");
  if (key === "esp32" && /\bLED_BUILTIN\b/.test(src) && !/#[ \t]*define[ \t]+LED_BUILTIN/.test(src)) add(2, "led_builtin", "ESP32 Dev Module'de LED_BUILTIN tanımlı değil; “const int LED = 2;” kullanın.");
}

// ---------------------------------------------------------------- otomatik düzeltme
const RES = (id, value, label) => ({ id, type: "wokwi-resistor", label: label || `Direnç ${value}Ω`, attrs: { value: String(value) } });
/** Bacak ve parça adlarını tabloya göre düzeltir, güvenle düzeltilebilen hataları giderir. Dönen: { project, fixes } (girdi değişmez). */
export function autofix(input) {
  const p = JSON.parse(JSON.stringify(input)), fixes = [], key = boardKey(p.board); p.board = key;
  p.components ||= []; p.connections ||= []; p.libraries = [...new Set((p.libraries || []).map((l) => String(l).trim()).filter(Boolean))];
  const fence = /```[a-zA-Z+]*\s*\n([\s\S]*?)```/.exec(p.code || ""); if (fence) p.code = fence[1];
  p.code = String(p.code || "").replace(/\r\n?/g, "\n").trim() + "\n"; if (p.code === "\n") p.code = "";
  const seen = new Set();
  p.components = p.components.filter((c) => c && typeof c === "object").map((c, i) => { const t = typeOf(c.type); c.id = String(c.id || `part${i + 1}`).trim().replace(/[\s:|]+/g, "_"); while (seen.has(c.id)) c.id += "_2"; seen.add(c.id); if (t) c.type = t; c.attrs = attrsOf(c); return c; });
  // kartın kendisini parça olarak yazmışsa listeden çıkar
  p.components = p.components.filter((c) => !(/arduino|esp32|esp8266|pico|devkit|nodemcu/i.test(c.type) && !DB.types[c.type] && (/^(board|kart|mcu|arduino|esp\w*|uno|nano|mega|pico)$/i.test(c.id) || !DB.types[c.type])));
  const byId = (id) => p.components.find((c) => c.id === id), bid = boardId(key), KART = /^(board|arduino|mcu|esp32|esp|pico|uno|nano|mega|kart)$/i;
  const canon = (ep) => {
    const s = String(ep || ""), i = s.indexOf(":"), part = (i < 0 ? s : s.slice(0, i)).trim(), pin = i < 0 ? "" : s.slice(i + 1).trim(), c = byId(part);
    if (!c && (part === bid || KART.test(part))) { const b = boardPin(key, pin); return "board:" + (b.k === "bad" ? pin : b.id); }
    if (!c || !DB.types[c.type]) return `${part}:${pin}`;
    return `${part}:${pinOf(DB.types[c.type], pin, c.attrs) || pin}`;
  };
  p.connections = p.connections.filter((w) => w && typeof w === "object").map((w) => ({ from: canon(w.from ?? w.a), to: canon(w.to ?? w.b), ...(w.color ? { color: String(w.color) } : {}) }));
  const uniq = (id) => { let k = id, n = 2; while (byId(k)) k = id + n++; return k; };
  const wire = (from, to, color) => p.connections.push({ from, to, ...(color ? { color } : {}) });
  const swap = (ep, to) => { for (const w of p.connections) { if (w.from === ep) w.from = to; if (w.to === ep) w.to = to; } };
  const rail = (def) => { const lo = def.v?.[0] ?? 0, hi = def.v?.[1] ?? 99; return DB.boards[key].logic < 4 && lo <= 3.3 && !def.data ? "3V3" : lo <= 5 && hi >= 5 ? "5V" : lo <= 3.3 ? "3V3" : ""; };
  for (let round = 0; round < 6; round++) {
    const list = check(p).issues, n = fixes.length, done = new Set();
    for (const i of list) {
      const c = i.part && byId(i.part), def = c && DB.types[c.type], once = (k) => (done.has(k) ? false : (done.add(k), true));
      if (i.id === "kutuphane_eksik" && once(i.lib)) { p.libraries.push(i.lib); fixes.push(`${i.lib} kütüphanesi listeye eklendi`); }
      if (i.id === "servo_esp32" && once(i.id)) { p.code = p.code.replace(/#(\s*)include(\s*)[<"]Servo\.h[>"]/, "#$1include$2<ESP32Servo.h>"); p.libraries = p.libraries.filter((l) => l !== "Servo"); fixes.push("Servo.h yerine ESP32Servo.h yazıldı"); }
      if (i.id === "include_yok" && once(i.h)) { const h = i.h === "Servo.h" && /^esp32/.test(key) ? "ESP32Servo.h" : i.h; p.code = `#include <${h}>\n` + p.code; fixes.push(`#include <${h}> eklendi`); }
      if (!def) continue;
      if (i.id === "led_direnc" && once(c.id + i.pin)) { const r = uniq(`r_${c.id}${i.pin === "A" ? "" : "_" + i.pin.toLowerCase()}`), ep = `${c.id}:${i.pin}`; p.components.push(RES(r, 220)); swap(ep, r + ":1"); wire(r + ":2", ep, c.attrs.color); fixes.push(`${c.label || def.name} için 220Ω seri direnç eklendi`); }
      if (i.id === "seviye_5v" && i.pin && once(c.id + i.pin)) {
        if (def.vout === "besleme" && def.v && def.v[0] <= 3.3) { const pw = Object.entries(pinsOf(def, c.attrs)).find(([, o]) => o === "pwr")[0], ep = `${c.id}:${pw}`; p.connections = p.connections.filter((w) => w.from !== ep && w.to !== ep); wire("board:3V3", ep, "orange"); fixes.push(`${c.label || def.name} 3V3 beslemesine alındı (çıkışı karta uygun oldu)`); }
        else { const a = uniq(`r1_${c.id}`), b = uniq(`r2_${c.id}`), ep = `${c.id}:${i.pin}`; p.components.push(RES(a, 1000, "Direnç 1kΩ"), RES(b, 2000, "Direnç 2kΩ")); swap(ep, a + ":2"); wire(ep, a + ":1", "yellow"); wire(a + ":2", b + ":1", "yellow"); wire(b + ":2", "board:GND", "black"); fixes.push(`${c.label || def.name} ${i.pin} çıkışına 1k + 2k gerilim bölücü eklendi`); }
      }
      if (i.id === "bacak_bos" && once(c.id)) for (const q of i.pins) { const o = pinsOf(def, c.attrs)[q], to = o === "gnd" ? "GND" : o === "pwr" ? rail(def) : ""; if (to) { wire(`board:${to}`, `${c.id}:${q}`, to === "GND" ? "black" : to === "5V" ? "red" : "orange"); fixes.push(`${c.label || def.name} ${q} → ${to} kablosu eklendi`); } }
      if (i.id === "gpio_yuk" && once(c.id) && def.v && def.v[0] <= 5 && def.v[1] >= 5) {
        const m = uniq(`mos_${c.id}`), hot = p.connections.find((w) => [w.from, w.to].some((e) => e.startsWith(c.id + ":")) && [w.from, w.to].some((e) => /^board:(GPIO)?\d+$|^board:A\d+$/.test(e))), gp = hot && (hot.from.startsWith("board:") ? hot.from : hot.to), [q1, q2] = Object.keys(pinsOf(def, c.attrs));
        if (gp) { p.connections = p.connections.filter((w) => ![w.from, w.to].some((e) => e.startsWith(c.id + ":"))); p.components.push({ id: m, type: "mosfet-module", label: "MOSFET modülü (D4184 ya da LR7843)", attrs: {} }); wire(gp, m + ":PWM"); wire("board:GND", m + ":VIN-", "black"); wire("board:5V", m + ":VIN+", "red"); wire(m + ":OUT+", `${c.id}:${q1}`, "red"); wire(m + ":OUT-", `${c.id}:${q2}`, "black"); fixes.push(`${c.label || def.name} karta doğrudan bağlanmasın diye MOSFET modülü eklendi`); }
      }
      if (i.id === "ortak_gnd" && once("gnd")) { wire(`${c.id}:${i.pin}`, "board:GND", "black"); fixes.push("Güç kaynağı ile kartın GND'si birleştirildi"); }
      if (i.id === "buton_bosta" && once(c.id)) { const r = uniq(`r_${c.id}`); p.components.push(RES(r, 10000, "Direnç 10kΩ")); wire(`board:${i.pin}`, r + ":1"); wire(r + ":2", i.to === "gnd" ? "board:GND" : DB.boards[key].logic < 4 ? "board:3V3" : "board:5V"); fixes.push(`${c.label || def.name} için 10k ${i.to === "gnd" ? "pull-down" : "pull-up"} direnci eklendi`); }
      if (i.id === "akim_tepe" || i.id === "akim") continue;
    }
    const a = list.find((i) => i.id === "akim" && i.src === "#5v");
    if (a && !p.components.some((c) => DB.types[c.type]?.supply)) {
      const s = uniq("guc5v"); p.components.push({ id: s, type: "power-5v", label: "Ayrı 5V güç kaynağı (en az 2A)", attrs: {} });
      for (const c of p.components) { const d = DB.types[c.type]; if (!d || (d.peak || d.ma || 0) < 100) continue; for (const [q, o] of Object.entries(pinsOf(d, c.attrs))) if (o === "pwr" || o === "load") { const ep = `${c.id}:${q}`; for (const w of p.connections) { if (w.from === "board:5V" && w.to === ep) w.from = s + ":5V"; if (w.to === "board:5V" && w.from === ep) w.to = s + ":5V"; } } }
      wire(s + ":GND", "board:GND", "black"); fixes.push("Kartın 5V hattı yetmediği için ayrı 5V güç kaynağı eklendi (GND ortak)");
    }
    if (fixes.length === n) break;
  }
  return { project: p, fixes: [...new Set(fixes)] };
}

/** Denetim sonucunun kısa metni (araç yanıtı ve README için). */
export function report(r, max = 12) {
  const e = r.issues.filter((i) => i.lv === 2), w = r.issues.filter((i) => i.lv === 1);
  const L = [`Devre denetimi: ${r.parts} parça, ${r.wires} bağlantı — ${e.length ? `${e.length} HATA` : "hata yok"}${w.length ? `, ${w.length} uyarı` : ""}.`];
  for (const i of [...e, ...w].slice(0, max)) L.push(`- ${i.lv === 2 ? "HATA" : "Uyarı"}: ${i.m}`);
  for (const p of r.power) if (p.max) L.push(`- Akım: ${p.name} yaklaşık ${p.ma} mA${p.peak > p.ma ? ` (en çok ${p.peak} mA)` : ""} / ${p.max} mA`);
  return L.join("\n");
}
