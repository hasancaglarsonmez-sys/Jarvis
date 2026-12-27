// Simülatör paneli: kart pinleri, LED/servo/LCD/OLED/NeoPixel gibi çıkışlar, buton/potansiyometre/mesafe/
// sıcaklık gibi girişler ve seri monitör. Bileşenler kodun kullandığı pinlerden kendiliğinden oluşur;
// proje şemasındaki (diagram.json) parça adları ve renkleri ipucu olarak kullanılır.
import { startSim, detectKind } from "./index.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const BOARD_NAMES = { uno: "ARDUINO UNO", nano: "ARDUINO NANO", mega: "ARDUINO MEGA", leonardo: "LEONARDO", esp32: "ESP32", esp32s3: "ESP32-S3", esp8266: "ESP8266", pico: "PI PICO", pi: "RASPBERRY PI" };
const LED_COLORS = { red: "#ff3b30", kırmızı: "#ff3b30", green: "#34c759", yeşil: "#34c759", blue: "#3b82ff", mavi: "#3b82ff", yellow: "#ffd60a", sarı: "#ffd60a", orange: "#ff9f0a", white: "#f5f7fa", beyaz: "#f5f7fa", purple: "#bf5af2" };
const ALIASES = new Set(["uno", "nano", "mega", "mcu", "board", "arduino", "esp", "esp32", "pico", "kart", "pi", "rpi"]);

/** diagram.json / bileşen listesinden pin → ipucu ({ type, label, color }) */
const D8266 = [16, 5, 4, 0, 2, 14, 12, 13, 15];   // NodeMCU: D0-D8 → GPIO
export function pinHints({ diagram, components, connections, board = "" } = {}) {
  const parts = new Map(), edges = [];
  if (diagram?.parts) for (const p of diagram.parts) parts.set(p.id, { type: p.type, attrs: p.attrs || {}, label: p.attrs?.label });
  for (const c of components || []) parts.set(c.id || c.type, { type: c.type, attrs: c.attrs || {}, label: c.label });
  const conns = connections?.length ? connections.map((c) => (Array.isArray(c) ? c : [c.from ?? c.a, c.to ?? c.b])) : diagram?.connections || [], gpio = /^(esp|pico)/.test(board);
  const split = (e) => { const s = String(e || ""); const i = s.indexOf(":"); return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i + 1)]; };
  for (const c of conns) { const [a, b] = Array.isArray(c) ? c : [c.from, c.to]; edges.push([split(a), split(b)]); }
  const isBoard = (id) => ALIASES.has(String(id).toLowerCase()) || /^(board-|wokwi-arduino|wokwi-pi)/.test(parts.get(id)?.type || "");
  const norm = (pin) => {
    const raw = String(pin).toUpperCase(), s = board === "esp8266" && /^D[0-8]$/.test(raw) ? String(D8266[+raw[1]]) : raw.replace(/^D(?=\d)/, "");
    if (/^\d+$/.test(s)) return (gpio ? "GPIO" : "D") + s;
    if (/^A\d+$/.test(s)) return s;
    if (/^(GPIO|GP)\d+$/.test(s)) return "GPIO" + s.replace(/\D/g, "");
    return null;
  };
  const hints = {};
  const visit = (start, pin) => {
    const seen = new Set([start.join(":")]), queue = [start];
    while (queue.length) {
      const [id, p] = queue.shift();
      for (const [a, b] of edges) {
        for (const [x, y] of [[a, b], [b, a]]) {
          if (x[0] !== id || x[1] !== p || seen.has(y.join(":"))) continue;
          seen.add(y.join(":"));
          const part = parts.get(y[0]);
          if (!part || isBoard(y[0])) continue;
          if (/resistor/.test(part.type)) { const other = y[1] === "1" ? "2" : "1"; queue.push([y[0], other]); seen.add(y[0] + ":" + other); continue; }
          hints[pin] ??= { type: part.type, label: part.label || part.attrs?.label || "", color: part.attrs?.color || "", id: y[0] };
        }
      }
    }
  };
  for (const [a, b] of edges) for (const [x] of [[a], [b]]) {
    if (!isBoard(x[0])) continue;
    const k = norm(x[1]);
    if (k) visit(x, k);
  }
  return hints;
}

let audio = null;
function beep(id, freq) {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
    beep.osc ??= {};
    const o = beep.osc[id];
    if (!freq) { if (o) { o.g.gain.setTargetAtTime(0, audio.currentTime, 0.01); setTimeout(() => o.o.stop(), 80); delete beep.osc[id]; } return; }
    if (o) { o.o.frequency.setValueAtTime(freq, audio.currentTime); return; }
    const osc = audio.createOscillator(), g = audio.createGain();
    osc.type = "square"; osc.frequency.value = freq; g.gain.value = 0.035;
    osc.connect(g).connect(audio.destination); osc.start();
    beep.osc[id] = { o: osc, g };
  } catch { /* ses yok */ }
}
function silence() { for (const id of Object.keys(beep.osc || {})) beep(id, 0); if (spk.g) { spk.g.gain.setTargetAtTime(0, audio.currentTime, 0.02); spk.g = null; } spk.t = 0; }
/** I2S hoparlörden çıkan gerçek ses örnekleri (16 bit) kesintisiz çalınır. */
const spk = { t: 0, g: null };
function speaker(pcm, rate) {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); const x = new Int16Array(pcm); if (!x.length) return;
    if (!spk.g) { spk.g = audio.createGain(); spk.g.gain.value = 0.55; spk.g.connect(audio.destination); }
    const b = audio.createBuffer(1, x.length, Math.max(3000, rate)), d = b.getChannelData(0); for (let i = 0; i < x.length; i++) d[i] = x[i] / 32768;
    const s = audio.createBufferSource(); s.buffer = b; s.connect(spk.g); if (spk.t < audio.currentTime) spk.t = audio.currentTime + 0.08; s.start(spk.t); spk.t += b.duration;
  } catch { /* ses yok */ }
}

/**
 * Simülatörü açar. opts: { name, kind, code, board, diagram, components, connections, onPins(list), autostart, inputs }
 * inputs: projenin deneme girdileri ([{ at, pin, value… }]); başlayınca zamanı gelince kendiliğinden verilir ("bas", "bırak", "yaklaş").
 */
export function openSimulator(opts) {
  document.getElementById("sim")?.remove();
  const kind = detectKind({ code: opts.code, kind: opts.kind, file: opts.file });
  const board = kind === "pi" ? "pi" : String(opts.board || "uno").toLowerCase();
  const hints = pinHints(opts);
  const root = document.createElement("div");
  root.id = "sim"; root.className = "modal";
  root.innerHTML = `<div class="hud-box sim-box">
    <h3>SİMÜLATÖR · ${esc(String(opts.name || "PROJE").toUpperCase())} <span class="hm">${esc(BOARD_NAMES[board] || board.toUpperCase())}</span></h3>
    <div class="sim-bar">
      <button class="btn primary" id="sim-run">▶ BAŞLAT</button><button class="btn" id="sim-stop" disabled>■ DURDUR</button>
      <span class="sim-clock" id="sim-clock">00:00.0</span><span class="sim-status" id="sim-status">HAZIR</span>
      <span class="grow"></span><button class="btn" id="sim-code">KOD</button><button class="btn" id="sim-close">KAPAT</button>
    </div>
    <div class="sim-warn" id="sim-warn"></div>
    <div class="sim-grid">
      <div class="sim-board"><div class="sim-sub">PİNLER</div><div id="sim-pins" class="sim-pins"><div class="muted">Başlatınca kodun kullandığı pinler burada görünür.</div></div></div>
      <div class="sim-parts" id="sim-parts"></div>
    </div>
    <div class="sim-serial"><div class="sim-sub">${kind === "pi" ? "KONSOL (print)" : "SERİ MONİTÖR"}</div><pre id="sim-out"></pre>
      <div class="sim-send"><input id="sim-in" placeholder="${kind === "pi" ? "input() için satır gönder…" : "Seri porta gönder… (Enter)"}" autocomplete="off"><button class="btn" id="sim-send">GÖNDER</button></div></div>
    <pre class="sim-src hidden" id="sim-src">${esc(opts.code || "")}</pre>
  </div>`;
  document.getElementById("app")?.appendChild(root) ?? document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const parts = $("#sim-parts"), pinsEl = $("#sim-pins"), out = $("#sim-out");
  let run = null, t0 = 0, clockT = 0;
  const cards = new Map(), pinState = {}, inputVals = {};

  const card = (id, title, html, cls = "") => {
    let c = cards.get(id);
    if (c) return c;
    c = document.createElement("div");
    c.className = "sim-card " + cls;
    c.innerHTML = `<div class="sim-ct">${esc(title)}</div><div class="sim-cb">${html}</div>`;
    parts.appendChild(c); cards.set(id, c);
    return c;
  };
  const send = (x) => { run?.input(x); };
  let script = [];   // kendiliğinden verilen deneme girdilerinin zamanlayıcıları
  const endScript = () => { script.forEach(clearTimeout); script = []; };
  /** Deneme girdisi: hem simülatöre gider hem kartında görünür. */
  function feed(x) {
    send(x); const pin = x.pin != null ? String(x.pin).toUpperCase().replace(/^D(?=\d)/, "") : "", key = pin && /^\d+$/.test(pin) ? [`D${pin}`, `GPIO${pin}`].find((k) => cards.has("in:" + k) || cards.has("pir:" + k) || cards.has("an:" + k) || hints[k] || pinState[k]) || "D" + pin : pin;
    const c = cards.get("in:" + key) || cards.get("pir:" + key), b = c?.querySelector(".sim-push"), sw = c?.querySelector(".sim-switch input"), up = pinState[key]?.mode === "INPUT_PULLUP" || /LOW/.test(c?.querySelector(".sim-mini")?.textContent || "");
    if (x.value != null && b) b.classList.toggle("on", up ? !Number(x.value) : !!Number(x.value)); if (x.value != null && sw) sw.checked = !!Number(x.value); if (x.motion != null) for (const [k, el] of cards) if (k.startsWith("pir:")) el.querySelector(".sim-push")?.classList.toggle("on", !!x.motion);
    const slide = (el, v, u) => { const r = el?.querySelector("input[type=range]"), t = el?.querySelector(".sim-val"); if (r) r.value = v; if (t) t.textContent = v + u; };
    if (x.distance_cm != null) for (const [k, el] of cards) if (k.startsWith("sonar:")) slide(el, x.distance_cm, " cm"); if (x.value != null) slide(cards.get("an:" + key), x.value, "");
  }
  const labelFor = (pin, fallback) => { const h = hints[pin]; return (h?.label || fallback) + " · " + pin; };

  // ------------------------------------------------------- giriş kartları
  function inputCard(pin, mode) {
    const h = hints[pin]?.type || "";
    if (/pir/.test(h)) return pirCard(pin);
    if (/slide-switch/.test(h)) {
      const c = card("in:" + pin, labelFor(pin, "ANAHTAR"), `<label class="sim-switch"><input type="checkbox"><span></span></label>`);
      c.querySelector("input").onchange = (e) => send({ pin, value: e.target.checked ? 1 : 0, analog: false });
      return c;
    }
    const c = card("in:" + pin, labelFor(pin, "BUTON"), `<button class="sim-push">BAS</button><div class="muted sim-mini">${mode === "INPUT_PULLUP" ? "basınca LOW" : "basınca HIGH"}</div>`);
    const b = c.querySelector(".sim-push");
    const up = mode === "INPUT_PULLUP";
    const press = (on) => { b.classList.toggle("on", on); send({ pin, value: on ? (up ? 0 : 1) : (up ? 1 : 0), analog: false }); };
    b.onpointerdown = (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); press(true); };
    b.onpointerup = b.onpointercancel = () => press(false);
    b.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") press(true); };
    b.onkeyup = () => press(false);
    return c;
  }
  function pirCard(pin) {
    const c = card("pir:" + pin, labelFor(pin, "HAREKET (PIR)"), `<button class="sim-push small">HAREKET</button>`);
    const b = c.querySelector(".sim-push");
    b.onclick = () => { const on = !b.classList.contains("on"); b.classList.toggle("on", on); send({ pin, motion: on ? 1 : 0, value: on ? 1 : 0, analog: false }); };
    return c;
  }
  function sliderCard(id, title, min, max, val, unit, onInput) {
    const c = card(id, title, `<input type="range" min="${min}" max="${max}" value="${val}" step="${max - min > 50 ? 1 : 0.5}"><b class="sim-val">${val}${unit}</b>`);
    const r = c.querySelector("input"), v = c.querySelector(".sim-val");
    r.oninput = () => { v.textContent = r.value + unit; onInput(Number(r.value)); };
    return c;
  }
  function analogCard(pin, label) {
    const h = hints[pin]?.type || "";
    const name = label || (/photoresistor|ldr/.test(h) ? "IŞIK (LDR)" : /ntc|temp/.test(h) ? "NTC SICAKLIK" : /gas/.test(h) ? "GAZ SENSÖRÜ" : /joystick/.test(h) ? "JOYSTICK" : "POTANSİYOMETRE");
    return sliderCard("an:" + pin, labelFor(pin, name), 0, 1023, inputVals[pin] ?? 512, "", (v) => { inputVals[pin] = v; send({ pin, value: v, analog: true }); });
  }

  // ------------------------------------------------------- çıkış kartları
  function ledCard(pin) {
    const col = LED_COLORS[String(hints[pin]?.color || "").toLowerCase()] || (/mosfet|driver|relay/.test(hints[pin]?.type || "") ? "#6fd3ff" : "") || (pin === "D13" || pin === "GPIO2" ? "#ffd60a" : "#ff3b30");
    const c = card("led:" + pin, labelFor(pin, /buzzer/.test(hints[pin]?.type || "") ? "BUZZER" : /relay/.test(hints[pin]?.type || "") ? "RÖLE" : /mosfet|driver|l298|l9110|drv/.test(hints[pin]?.type || "") ? "SÜRÜCÜ" : "LED"), `<div class="sim-led" style="--c:${col}"></div><div class="sim-mini muted">KAPALI</div>`);
    return c;
  }
  function renderPin(pin, p) {
    pinState[pin] = p;
    const isOut = p.mode === "OUTPUT" || p.mode === "PWM";
    const special = ["servo:", "tone:", "pixels:"].some((x) => cards.has(x + pin)) || /hc-sr04|ultrason/.test(hints[pin]?.type || "");
    if (isOut && !cards.has("led:" + pin) && !special) ledCard(pin);
    if ((p.mode === "INPUT" || p.mode === "INPUT_PULLUP") && !cards.has("in:" + pin) && !cards.has("pir:" + pin) && !cards.has("sonar:" + pin) && !cards.has("an:" + pin) && !cards.has("dht:" + pin)) {
      setTimeout(() => { if (!cards.has("sonar:" + pin) && !cards.has("an:" + pin) && !cards.has("dht:" + pin) && !cards.has("in:" + pin) && !cards.has("pir:" + pin)) inputCard(pin, p.mode); }, 120);
    }
    const c = cards.get("led:" + pin);
    if (c) {
      const lvl = p.pwm != null ? p.pwm / 255 : p.value ? 1 : 0;
      c.querySelector(".sim-led").style.setProperty("--l", lvl.toFixed(2));
      c.querySelector(".sim-mini").textContent = p.pwm != null ? `PWM ${p.pwm} (${Math.round(lvl * 100)}%)` : p.value ? "AÇIK (HIGH)" : "KAPALI (LOW)";
    }
  }
  function renderComp(id, c) {
    const [k, pin] = id.split(":");
    if (k === "servo") {
      cards.get("led:" + c.pin)?.remove(); cards.delete("led:" + c.pin);
      const el = card(id, labelFor(c.pin, "SERVO"), `<svg viewBox="0 0 120 70" class="sim-servo"><path d="M10 64 A50 50 0 0 1 110 64" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="2 4"/><rect x="44" y="52" width="32" height="16" rx="2" fill="none" stroke="currentColor"/><line class="arm" x1="60" y1="64" x2="60" y2="18" stroke="#ffd690" stroke-width="5" stroke-linecap="round"/><circle cx="60" cy="64" r="5" fill="#ffd690"/></svg><b class="sim-val">90°</b>`);
      el.querySelector(".arm").setAttribute("transform", `rotate(${(c.angle ?? 90) - 90} 60 64)`);
      el.querySelector(".sim-val").textContent = (c.angle ?? 90) + "°";
    } else if (k === "tone") {
      cards.get("led:" + c.pin)?.remove(); cards.delete("led:" + c.pin);
      const el = card(id, labelFor(c.pin, "BUZZER"), `<div class="sim-buzz">♪</div><b class="sim-val">—</b>`);
      el.classList.toggle("on", c.freq > 0);
      el.querySelector(".sim-val").textContent = c.freq > 0 ? c.freq + " Hz" : "SESSİZ";
      beep(id, c.freq);
    } else if (k === "lcd") {
      const el = card(id, "LCD " + (c.cols || 16) + "x" + (c.rows?.length || 2), `<div class="sim-lcd"></div>`, "wide");
      const lcd = el.querySelector(".sim-lcd");
      lcd.classList.toggle("off", c.backlight === false || c.display === false);
      lcd.innerHTML = (c.rows || []).map((r) => `<div>${[...r].map((ch) => `<span>${esc(ch === " " ? "\u00a0" : ch)}</span>`).join("")}</div>`).join("");
    } else if (k === "oled") {
      const el = card(id, `OLED ${c.w}x${c.h}`, `<canvas class="sim-oled" width="${c.w}" height="${c.h}"></canvas>`, "wide");
      drawOled(el.querySelector("canvas"), c);
    } else if (k === "pixels") {
      const el = card(id, labelFor(c.pin, "NEOPIXEL"), `<div class="sim-pix"></div>`, "wide");
      const box = el.querySelector(".sim-pix");
      if (box.children.length !== c.colors.length) box.innerHTML = c.colors.map(() => "<i></i>").join("");
      c.colors.forEach((v, i) => { const hex = "#" + (v >>> 0).toString(16).padStart(6, "0"); box.children[i].style.background = hex; box.children[i].style.boxShadow = v ? `0 0 10px ${hex}` : "none"; });
    } else if (k === "rgb") {
      const el = card(id, "RGB LED", `<div class="sim-led" style="--l:1"></div><b class="sim-val"></b>`);
      const [r, g, b] = c.color || [0, 0, 0];
      el.querySelector(".sim-led").style.setProperty("--c", `rgb(${r},${g},${b})`);
      el.querySelector(".sim-led").style.setProperty("--l", Math.max(r, g, b) / 255);
      el.querySelector(".sim-val").textContent = `${r}, ${g}, ${b}`;
    } else if (k === "sonar") {
      cards.get("in:" + pin)?.remove(); cards.delete("in:" + pin);
      if (!cards.has(id)) sliderCard(id, labelFor(pin, "MESAFE (ULTRASONİK)"), 2, 400, inputVals["d:" + pin] ?? 100, " cm", (v) => { inputVals["d:" + pin] = v; send({ pin, distance_cm: v }); });
    } else if (k === "analog") {
      cards.get("in:" + pin)?.remove(); cards.delete("in:" + pin);
      if (!cards.has("an:" + pin)) analogCard(pin, c.label === "LDR" ? "IŞIK (LDR)" : c.label);
    } else if (k === "dht") {
      cards.get("in:" + pin)?.remove(); cards.delete("in:" + pin);
      if (!cards.has(id)) {
        const el = card(id, labelFor(pin, "DHT SICAKLIK / NEM"), `<label>Sıcaklık <b class="t">24 °C</b><input type="range" class="rt" min="-20" max="60" step="0.5" value="24"></label><label>Nem <b class="h">45 %</b><input type="range" class="rh" min="0" max="100" value="45"></label>`);
        el.querySelector(".rt").oninput = (e) => { el.querySelector(".t").textContent = e.target.value + " °C"; send({ temp: Number(e.target.value) }); };
        el.querySelector(".rh").oninput = (e) => { el.querySelector(".h").textContent = e.target.value + " %"; send({ hum: Number(e.target.value) }); };
      }
    } else if (k === "pir") {
      cards.get("in:" + pin)?.remove(); cards.delete("in:" + pin);
      pirCard(pin);
    } else if (k === "stepper") {
      const el = card(id, "STEP MOTOR", `<div class="sim-dial"><i></i></div><b class="sim-val">0</b>`);
      el.querySelector("i").style.transform = `rotate(${((c.position || 0) / (c.steps || 200)) * 360}deg)`;
      el.querySelector(".sim-val").textContent = (c.position || 0) + " adım";
    } else if (k === "motor") {
      const el = card(id, "DC MOTOR", `<div class="sim-fan">✣</div><b class="sim-val">0</b>`);
      el.querySelector(".sim-fan").style.animationDuration = c.speed ? `${(0.25 / Math.abs(c.speed)).toFixed(2)}s` : "0s";
      el.querySelector(".sim-fan").style.animationDirection = c.speed < 0 ? "reverse" : "normal";
      el.querySelector(".sim-val").textContent = c.speed ? `${Math.round(c.speed * 100)}%` : "DURUK";
    } else if (k === "speaker") {
      const el = card(id, "HOPARLÖR (I2S)", `<div class="sim-meter"><i></i></div><b class="sim-val">SESSİZ</b>`); el.classList.toggle("on", c.level > 1);
      el.querySelector("i").style.width = Math.min(100, (c.level || 0) * 1.6) + "%"; el.querySelector(".sim-val").textContent = c.level > 1 ? `%${Math.min(100, c.level)} · ${c.freq} Hz` : "SESSİZ";
    } else if (k === "web") {
      const el = card(id, "WEB SUNUCUSU", `<div class="sim-web"></div><div class="sim-mini muted">istek bekliyor</div>`, "wide"), box = el.querySelector(".sim-web"), routes = c.routes || [];
      if (box.children.length !== routes.length) { box.innerHTML = ""; for (const r of routes) { const b = document.createElement("button"); b.className = "sim-push small"; b.textContent = r; b.onclick = () => send({ http: r }); box.appendChild(b); } }
      if (c.path) el.querySelector(".sim-mini").textContent = `${c.path} → ${c.code}${c.body ? " · " + c.body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) : ""}`;
    } else if (k === "keypad") {
      const el = card(id, "TUŞ TAKIMI", `<div class="sim-keys"></div><b class="sim-val">—</b>`, "wide"), box = el.querySelector(".sim-keys");
      if (!box.children.length) for (const t of (c.cols === 3 ? "123456789*0#" : "123A456B789C*0#D")) { const b = document.createElement("button"); b.className = "sim-push small"; b.textContent = t; b.onclick = () => send({ key: t }); box.appendChild(b); }
      box.style.gridTemplateColumns = `repeat(${c.cols === 3 ? 3 : 4}, 1fr)`; if (c.last) el.querySelector(".sim-val").textContent = "SON: " + c.last;
    } else if (k === "mpu") {
      if (!cards.has(id)) {
        const el = card(id, "HAREKET (MPU6050)", ["X", "Y", "Z"].map((a, i) => `<label>${a} <b>${i === 2 ? "9,8" : "0,0"}</b><input type="range" min="-20" max="20" step="0.1" value="${i === 2 ? 9.8 : 0}"></label>`).join("") + `<button class="sim-push small">SALLA</button>`), R = [...el.querySelectorAll("input")], push = () => { R.forEach((r) => (r.previousElementSibling.textContent = Number(r.value).toFixed(1).replace(".", ","))); send({ accel: R.map((r) => Number(r.value)) }); };
        R.forEach((r) => (r.oninput = push)); el.querySelector("button").onclick = () => { const v = R.map((r) => r.value); R[0].value = 18; R[1].value = -14; push(); setTimeout(() => { R.forEach((r, i) => (r.value = v[i])); push(); }, 260); };
      }
    } else if (k === "shift") {
      const el = card(id, "74HC595", `<div class="sim-bits"></div>`);
      el.querySelector(".sim-bits").innerHTML = [...Array(8)].map((_, i) => `<i class="${(c.value >> (7 - i)) & 1 ? "on" : ""}"></i>`).join("");
    }
  }
  function drawOled(cv, c) {
    const g = cv.getContext("2d");
    g.fillStyle = "#03070b"; g.fillRect(0, 0, c.w, c.h);
    g.fillStyle = g.strokeStyle = "#9fe3ff"; g.lineWidth = 1; g.textBaseline = "top";
    for (const o of c.ops || []) {
      const col = o.at(-1) === 0 ? "#03070b" : "#9fe3ff";
      g.fillStyle = g.strokeStyle = col;
      if (o[0] === "text") { g.fillStyle = o[4] === 0 ? "#03070b" : "#9fe3ff"; g.font = `${8 * o[3]}px ui-monospace, Consolas, monospace`; g.fillText(o[5], o[1], o[2]); }
      else if (o[0] === "px") g.fillRect(o[1], o[2], 1, 1);
      else if (o[0] === "line") { g.beginPath(); g.moveTo(o[1] + 0.5, o[2] + 0.5); g.lineTo(o[3] + 0.5, o[4] + 0.5); g.stroke(); }
      else if (o[0] === "rect") g.strokeRect(o[1] + 0.5, o[2] + 0.5, o[3] - 1, o[4] - 1);
      else if (o[0] === "frect") g.fillRect(o[1], o[2], o[3], o[4]);
      else if (o[0] === "circ") { g.beginPath(); g.arc(o[1], o[2], o[3], 0, Math.PI * 2); g.stroke(); }
      else if (o[0] === "fcirc") { g.beginPath(); g.arc(o[1], o[2], o[3], 0, Math.PI * 2); g.fill(); }
    }
  }
  function renderPins() {
    const keys = Object.keys(pinState).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    pinsEl.innerHTML = keys.map((k) => {
      const p = pinState[k], on = p.pwm != null ? p.pwm > 0 : p.value;
      return `<div class="sim-pin ${on ? "on" : ""}"><b>${esc(k)}</b><span>${esc(p.mode === "INPUT_PULLUP" ? "IN↑" : p.mode === "OUTPUT" ? "OUT" : p.mode === "INPUT" ? "IN" : p.mode)}</span><i>${p.pwm != null ? p.pwm : p.value ? "HIGH" : "LOW"}</i></div>`;
    }).join("") || '<div class="muted">—</div>';
    opts.onPins?.(keys.map((k) => ({ pin: k, label: hints[k]?.label || (cards.has("servo:" + k) ? "SERVO" : pinState[k].mode), hot: !!(pinState[k].value || pinState[k].pwm) })));
  }

  // --------------------------------------------------------------- olaylar
  let pinsDirty = false;
  function onEvent(ev) {
    if (ev.type === "state") {
      for (const [k, p] of Object.entries(ev.pins || {})) { renderPin(k, p); pinsDirty = true; }
      for (const [id, c] of Object.entries(ev.comps || {})) renderComp(id, c);
      if (ev.serial) { out.textContent = (out.textContent + ev.serial).slice(-12000); out.scrollTop = out.scrollHeight; }
      if (pinsDirty) { pinsDirty = false; renderPins(); }
    } else if (ev.type === "audio") speaker(ev.pcm, ev.rate);
    else if (ev.type === "warn") addWarn(ev.text);
    else if (ev.type === "status") $("#sim-status").textContent = ev.text;
    else if (ev.type === "started") { $("#sim-status").textContent = opts.inputs?.length ? "DENEME ÇALIŞIYOR" : "ÇALIŞIYOR"; t0 = performance.now(); endScript(); script = (opts.inputs || []).slice(0, 60).map((x) => setTimeout(() => feed(x), Math.max(0, Number(x.at) || 0))); }
    else if (ev.type === "error") { addWarn(ev.text, true); $("#sim-status").textContent = "HATA"; }
    else if (ev.type === "done") stopped();
  }
  function addWarn(text, err = false) {
    const w = $("#sim-warn");
    if ([...w.children].some((x) => x.textContent === text)) return;
    const d = document.createElement("div"); d.className = err ? "err" : ""; d.textContent = (err ? "⚠ " : "• ") + text;
    w.appendChild(d);
  }
  function stopped() {
    cancelAnimationFrame(clockT); silence(); endScript();
    $("#sim-run").disabled = false; $("#sim-stop").disabled = true;
    if (!/HATA/.test($("#sim-status").textContent)) $("#sim-status").textContent = "DURDU";
    run = null;
  }
  function start() {
    run?.kill(); endScript();
    for (const c of cards.values()) c.remove();
    cards.clear(); for (const k of Object.keys(pinState)) delete pinState[k];
    out.textContent = ""; $("#sim-warn").innerHTML = ""; pinsEl.innerHTML = "";
    $("#sim-status").textContent = kind === "pi" ? "PYTHON HAZIRLANIYOR…" : "DERLENİYOR…";
    $("#sim-run").disabled = true; $("#sim-stop").disabled = false;
    // şemadan bilinen giriş/çıkış parçaları baştan görünsün
    for (const [pin, h] of Object.entries(hints)) {
      if (/potentiometer|photoresistor|ntc|gas|joystick/.test(h.type)) analogCard(pin);
      else if (/pushbutton/.test(h.type)) inputCard(pin, "INPUT_PULLUP");
      else if (/pir/.test(h.type)) pirCard(pin);
    }
    const initial = Object.entries(inputVals).map(([k, v]) => (k.startsWith("d:") ? { pin: k.slice(2), distance_cm: v } : { pin: k, value: v, analog: true }));
    t0 = performance.now();
    run = startSim({ kind, code: opts.code, board, fast: false, seconds: 3600, initial, onEvent });
    const tick = () => { const s = (performance.now() - t0) / 1000; $("#sim-clock").textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`; clockT = requestAnimationFrame(tick); };
    tick();
  }
  $("#sim-run").onclick = start;
  $("#sim-stop").onclick = () => { run?.stop(); $("#sim-status").textContent = "DURDURULUYOR…"; };
  $("#sim-close").onclick = () => { run?.kill(); silence(); endScript(); cancelAnimationFrame(clockT); root.remove(); opts.onClose?.(); };
  $("#sim-code").onclick = () => $("#sim-src").classList.toggle("hidden");
  const sendLine = () => { const v = $("#sim-in").value; if (!v) return; send({ serial: v + "\n" }); out.textContent += `» ${v}\n`; $("#sim-in").value = ""; };
  $("#sim-send").onclick = sendLine;
  $("#sim-in").onkeydown = (e) => { if (e.key === "Enter") sendLine(); };
  if (opts.autostart !== false) start();
  return { close: () => $("#sim-close").click(), restart: start };
}
