// Uzaktan klavye + oyun kumandası (iPhone/iPad → PC).
// - Klavye çubuğu: yapışkan CTRL/ALT/SHIFT/WIN, oklar, F tuşları; uzun basış = basılı tut
// - Canlı yazma: alana yazılan her harf anında PC'ye gider (⌫, ⏎ dahil)
// - Fiziksel klavye (iPad Magic Keyboard vb.): tuşlar konumlarıyla (tarama kodu) iletilir,
//   basılı tutma ve tekrar dahil; Cmd = Ctrl
// - Dokunmatik kumanda: sol çubuk WASD, sağ alan fare/kamera, eylem düğmeleri basılı tutulabilir
// - Bluetooth oyun kumandası (Xbox/PS/MFi): Gamepad API ile tuş/fare eşlemesi
// Bağlantı koparsa PC tarafı bu cihazın bastığı her şeyi bırakır; sayfa arka plana geçince de bırakılır.

const $ = (s, r = document) => r.querySelector(s);

// KeyboardEvent.code → PC tarama kodu (fiziksel konum; klavye düzeninden bağımsız)
const SC = {
  Escape: "01", Digit1: "02", Digit2: "03", Digit3: "04", Digit4: "05", Digit5: "06", Digit6: "07", Digit7: "08", Digit8: "09", Digit9: "0a", Digit0: "0b",
  Minus: "0c", Equal: "0d", Backspace: "0e", Tab: "0f", KeyQ: "10", KeyW: "11", KeyE: "12", KeyR: "13", KeyT: "14", KeyY: "15", KeyU: "16", KeyI: "17",
  KeyO: "18", KeyP: "19", BracketLeft: "1a", BracketRight: "1b", Enter: "1c", ControlLeft: "1d", KeyA: "1e", KeyS: "1f", KeyD: "20", KeyF: "21",
  KeyG: "22", KeyH: "23", KeyJ: "24", KeyK: "25", KeyL: "26", Semicolon: "27", Quote: "28", Backquote: "29", ShiftLeft: "2a", Backslash: "2b",
  KeyZ: "2c", KeyX: "2d", KeyC: "2e", KeyV: "2f", KeyB: "30", KeyN: "31", KeyM: "32", Comma: "33", Period: "34", Slash: "35", ShiftRight: "36",
  NumpadMultiply: "37", AltLeft: "38", Space: "39", CapsLock: "3a", F1: "3b", F2: "3c", F3: "3d", F4: "3e", F5: "3f", F6: "40", F7: "41", F8: "42",
  F9: "43", F10: "44", ScrollLock: "46", Numpad7: "47", Numpad8: "48", Numpad9: "49", NumpadSubtract: "4a", Numpad4: "4b", Numpad5: "4c",
  Numpad6: "4d", NumpadAdd: "4e", Numpad1: "4f", Numpad2: "50", Numpad3: "51", Numpad0: "52", NumpadDecimal: "53", IntlBackslash: "56",
  F11: "57", F12: "58", NumpadEnter: "e01c", ControlRight: "e01d", NumpadDivide: "e035", AltRight: "e038", Home: "e047", ArrowUp: "e048",
  PageUp: "e049", ArrowLeft: "e04b", ArrowRight: "e04d", End: "e04f", ArrowDown: "e050", PageDown: "e051", Insert: "e052", Delete: "e053",
  ContextMenu: "e05d", PrintScreen: "e037",
};
const NAMED = { MetaLeft: "lctrl", MetaRight: "rctrl", OSLeft: "lctrl", OSRight: "rctrl", NumLock: "numlock", Pause: "pause" };
export function codeToKey(code) {
  if (NAMED[code]) return NAMED[code];
  return SC[code] ? "sc:" + SC[code] : null;
}

const MODS = [["ctrl", "CTRL"], ["alt", "ALT"], ["shift", "SHIFT"], ["win", "WIN"]];
const NAV = [["esc", "ESC"], ["tab", "TAB"], ["enter", "⏎"], ["backspace", "⌫"], ["delete", "DEL"], ["up", "↑"], ["down", "↓"], ["left", "←"], ["right", "→"],
  ["home", "HOME"], ["end", "END"], ["pageup", "PGUP"], ["pagedown", "PGDN"], ["space", "BOŞLUK"]];
const SHORT = [["alt+tab", "ALT+TAB"], ["ctrl+c", "KOPYALA"], ["ctrl+v", "YAPIŞTIR"], ["ctrl+z", "GERİ AL"], ["ctrl+s", "KAYDET"], ["win+d", "MASAÜSTÜ"],
  ["alt+f4", "KAPAT"], ["ctrl+shift+esc", "GÖREV YÖN."], ["win+tab", "PENCERELER"], ["printscreen", "PRTSC"]];
export const DEFAULT_PAD = { sens: 1.6, buttons: "space,shift,ctrl,e,r,f,q,tab,esc,1,2,3" };
const LABEL = { space: "␣", shift: "⇧", ctrl: "CTRL", esc: "ESC", tab: "TAB", enter: "⏎" };

export class RemoteInput {
  /** send(ev): PC'ye girdi gönderir · enabled(): ekran açık ve PC bağlı mı · getPad(): kumanda ayarı */
  constructor({ send, enabled, getPad, notify }) {
    this.send = send;
    this.enabled = enabled;
    this.getPad = getPad || (() => DEFAULT_PAD);
    this.notify = notify || (() => {});
    this.mods = new Map();          // ctrl → "once" | "lock"
    this.keys = new Set();          // bu cihazın PC'de basılı tuttuğu tuşlar
    this.buttons = new Set();
    this.kbOpen = false;
    this.padOn = false;
    this.capture = false;           // fiziksel klavye yakalama
    this.acc = { dx: 0, dy: 0 };
    this.raf = 0;
    this.gp = { held: new Set(), timer: 0 };
  }

  // ------------------------------------------------------------ temel
  down(k) { if (!k || this.keys.has(k)) return; this.keys.add(k); this.send({ type: "key_down", keys: k }); }
  up(k) { if (!k || !this.keys.has(k)) return; this.keys.delete(k); this.send({ type: "key_up", keys: k }); }
  btn(b, d) { if (d === this.buttons.has(b)) return; (d ? this.buttons.add(b) : this.buttons.delete(b)); this.send({ type: "button", button: b, down: d }); }
  move(dx, dy) {
    this.acc.dx += dx; this.acc.dy += dy;
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const x = Math.round(this.acc.dx), y = Math.round(this.acc.dy);
      if (x || y) { this.send({ type: "mouse_rel", dx: x, dy: y }); this.acc.dx -= x; this.acc.dy -= y; }
    });
  }
  releaseAll() {
    if (!this.keys.size && !this.buttons.size) return;
    this.send({ type: "release", keys: [...this.keys], buttons: [...this.buttons] });
    this.keys.clear(); this.buttons.clear(); this.gp.held.clear();
    document.querySelectorAll(".rk.held").forEach((b) => b.classList.remove("held"));
  }
  combo(key) {
    const m = [...this.mods.keys()];
    const k = m.length ? [...m, key].join("+") : key;
    this.send({ type: "key", keys: k });
    for (const [n, v] of [...this.mods]) if (v === "once") this.mods.delete(n);
    this.paintMods();
  }

  // ----------------------------------------------------- klavye çubuğu
  mountKeyboard(root) {
    const row = (items, cls) => `<div class="krow ${cls || ""}">${items.map(([k, l]) => `<button class="rk" data-k="${k}">${l}</button>`).join("")}</div>`;
    const fn = Array.from({ length: 12 }, (_, i) => [`f${i + 1}`, `F${i + 1}`]);
    root.innerHTML = `
      <div class="krow">${MODS.map(([k, l]) => `<button class="rk mod" data-mod="${k}">${l}</button>`).join("")}
        <button class="rk tgl" id="rk-cap" title="iPad/PC klavyesindeki tuşları doğrudan PC'ye ilet (basılı tutma dahil)">⌨ FİZİKSEL KLAVYE</button></div>
      ${row(NAV)}${row(fn, "fn")}${row(SHORT, "short")}
      <div class="muted khelp">Dokun = bas · basılı tut = PC'de basılı kalır · CTRL/ALT/SHIFT/WIN: bir kez dokun = sonraki tuşa ekle, iki kez = kilitle</div>`;
    root.querySelectorAll("[data-mod]").forEach((b) => {
      let last = 0;
      b.onclick = () => {
        const k = b.dataset.mod, now = Date.now();
        if (this.mods.get(k) === "once" && now - last < 400) this.mods.set(k, "lock");
        else if (this.mods.has(k)) this.mods.delete(k);
        else this.mods.set(k, "once");
        last = now; this.paintMods();
      };
    });
    root.querySelectorAll("[data-k]").forEach((b) => this.holdable(b, b.dataset.k, { tap: () => this.combo(b.dataset.k) }));
    $("#rk-cap", root).onclick = () => this.setCapture(!this.capture);
  }
  paintMods() {
    document.querySelectorAll("[data-mod]").forEach((b) => {
      const v = this.mods.get(b.dataset.mod);
      b.classList.toggle("on", !!v); b.classList.toggle("lock", v === "lock");
    });
  }
  /** Kısa dokunuş = tap(); 300 ms'den uzun basış = PC'de basılı tut, bırakınca bırak. */
  holdable(el, key, { tap, immediate = false, mouse = null } = {}) {
    let timer = 0, holding = false, pid = null;
    const start = () => {
      holding = true; el.classList.add("held");
      if (mouse) this.btn(mouse, true); else this.down(key);
      navigator.vibrate?.(12);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault(); pid = e.pointerId; el.setPointerCapture?.(pid);
      if (immediate) start(); else timer = setTimeout(start, 300);
    });
    const end = (e) => {
      if (pid !== e.pointerId) return;
      pid = null; clearTimeout(timer);
      if (holding) { holding = false; el.classList.remove("held"); if (mouse) this.btn(mouse, false); else this.up(key); }
      else if (e.type === "pointerup" && tap) tap();
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  // ---------------------------------------------------- canlı yazma alanı
  mountTyping(input) {
    input.setAttribute("autocomplete", "off"); input.setAttribute("autocorrect", "off");
    input.setAttribute("autocapitalize", "off"); input.setAttribute("spellcheck", "false");
    input.placeholder = "Yazdıkça PC'ye gider…";
    let composing = false;
    input.addEventListener("compositionstart", () => (composing = true));
    input.addEventListener("compositionend", (e) => { composing = false; if (e.data) this.typed(e.data); input.value = ""; });
    input.addEventListener("beforeinput", (e) => {
      if (composing || e.inputType === "insertCompositionText") return;
      const t = e.inputType;
      if (t === "insertText" || t === "insertReplacementText" || t === "insertFromPaste") {
        const d = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
        if (d) this.typed(d);
      } else if (t === "deleteContentBackward" || t === "deleteWordBackward") this.combo("backspace");
      else if (t === "deleteContentForward") this.combo("delete");
      else if (t === "insertLineBreak" || t === "insertParagraph") this.combo("enter");
      else return;
      e.preventDefault();
    });
    input.addEventListener("keydown", (e) => {   // beforeinput'u tetiklemeyen tuşlar
      const map = { Enter: "enter", Backspace: "backspace", Tab: "tab", Escape: "esc", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
      if (map[e.key] && !input.value) { e.preventDefault(); e.stopPropagation(); this.combo(map[e.key]); }
    });
  }
  typed(text) {
    if (this.mods.size && text.length === 1 && /[a-z0-9]/i.test(text)) { this.combo(text.toLowerCase()); return; }
    this.send({ type: "text", text });
  }

  // ---------------------------------------------------- fiziksel klavye
  setCapture(on) {
    this.capture = on;
    document.querySelectorAll("#rk-cap").forEach((b) => b.classList.toggle("on", on));
    if (!on) this.releaseAll();
    else this.notify("Fiziksel klavye PC'ye bağlandı — tuşlar doğrudan PC'ye gider. Kapatmak için tekrar dokunun.");
  }
  installGlobal() {
    const active = (e) => this.capture && this.enabled() && !(e.target.closest?.("input, textarea, select, [contenteditable]"));
    window.addEventListener("keydown", (e) => {
      if (!active(e)) return;
      const k = codeToKey(e.code);
      if (!k) return;
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) this.send({ type: "key_down", keys: k });   // donanım gibi otomatik tekrar
      else this.down(k);
    }, true);
    window.addEventListener("keyup", (e) => {
      if (!this.capture) return;
      const k = codeToKey(e.code);
      if (!k) return;
      e.preventDefault(); e.stopPropagation();
      this.up(k);
    }, true);
    window.addEventListener("blur", () => this.releaseAll());
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.releaseAll(); });
    window.addEventListener("gamepadconnected", (e) => { this.notify(`🎮 ${e.gamepad.id.split("(")[0].trim()} bağlandı — kumanda modunda PC'ye gider.`); this.pollGamepad(); });
  }

  // ------------------------------------------------- dokunmatik kumanda
  mountPad(root) {
    const pad = this.getPad();
    const btns = String(pad.buttons || DEFAULT_PAD.buttons).split(",").map((s) => s.trim()).filter(Boolean).slice(0, 14);
    root.innerHTML = `
      <div class="stick" id="pad-stick"><div class="knob"></div><span>WASD</span></div>
      <div class="look" id="pad-look"><span>FARE / KAMERA</span></div>
      <div class="pbtns">${btns.map((k) => `<button class="rk pb" data-pk="${k}">${LABEL[k] || k.toUpperCase()}</button>`).join("")}
        <button class="rk pb mb" data-mb="left">SOL TIK</button><button class="rk pb mb" data-mb="right">SAĞ TIK</button></div>`;
    root.querySelectorAll("[data-pk]").forEach((b) => this.holdable(b, b.dataset.pk, { immediate: true }));
    root.querySelectorAll("[data-mb]").forEach((b) => this.holdable(b, null, { immediate: true, mouse: b.dataset.mb }));
    this.stick($("#pad-stick", root));
    this.look($("#pad-look", root));
  }
  stick(el) {
    const knob = el.querySelector(".knob");
    let pid = null, c = null;
    const set = (dirs) => { for (const k of ["w", "a", "s", "d"]) (dirs.has(k) ? this.down(k) : this.up(k)); };
    const upd = (e) => {
      const dx = e.clientX - c.x, dy = e.clientY - c.y, r = c.r, d = Math.hypot(dx, dy);
      const s = Math.min(1, d / r), a = Math.atan2(dy, dx);
      knob.style.transform = `translate(${Math.cos(a) * s * r * 0.6}px, ${Math.sin(a) * s * r * 0.6}px)`;
      const dirs = new Set();
      if (s > 0.3) {
        const deg = (a * 180 / Math.PI + 360) % 360;
        if (deg > 202.5 && deg < 337.5) dirs.add("w");
        if (deg > 22.5 && deg < 157.5) dirs.add("s");
        if (deg > 112.5 && deg < 247.5) dirs.add("a");
        if (deg < 67.5 || deg > 292.5) dirs.add("d");
      }
      set(dirs);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault(); pid = e.pointerId; el.setPointerCapture?.(pid);
      const r = el.getBoundingClientRect(); c = { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
      upd(e);
    });
    el.addEventListener("pointermove", (e) => { if (e.pointerId === pid) upd(e); });
    const end = (e) => { if (e.pointerId !== pid) return; pid = null; knob.style.transform = ""; set(new Set()); };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  }
  look(el) {
    let pid = null, last = null, moved = 0, t0 = 0;
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); pid = e.pointerId; el.setPointerCapture?.(pid); last = { x: e.clientX, y: e.clientY }; moved = 0; t0 = Date.now(); });
    el.addEventListener("pointermove", (e) => {
      if (e.pointerId !== pid) return;
      const s = Number(this.getPad().sens) || DEFAULT_PAD.sens;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY }; moved += Math.abs(dx) + Math.abs(dy);
      // Hızlı kaydırmada ivme: küçük hareket hassas, büyük hareket hızlı döner
      const g = (v) => v * s * (1 + Math.min(Math.abs(v), 30) / 15);
      this.move(g(dx), g(dy));
    });
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      if (e.type === "pointerup" && moved < 8 && Date.now() - t0 < 250) this.send({ type: "button", button: "left", down: true }), this.send({ type: "button", button: "left", down: false });
    };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  }

  // --------------------------------------------- Bluetooth oyun kumandası
  pollGamepad() {
    if (this.gp.timer) return;
    const MAP = { 0: "space", 1: "ctrl", 2: "r", 3: "e", 4: "q", 5: "f", 8: "tab", 9: "esc", 10: "shift", 11: "v", 12: "1", 13: "2", 14: "3", 15: "4" };
    const tick = () => {
      const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
      if (!pads.length) { this.gp.timer = 0; return; }
      if (this.padOn && this.enabled() && !document.hidden) {
        const g = pads[0], b = (i) => !!g.buttons[i]?.pressed;
        const want = new Set();
        for (const [i, k] of Object.entries(MAP)) if (b(+i)) want.add(k);
        const [lx = 0, ly = 0, rx = 0, ry = 0] = g.axes;
        if (ly < -0.35) want.add("w"); if (ly > 0.35) want.add("s"); if (lx < -0.35) want.add("a"); if (lx > 0.35) want.add("d");
        for (const k of want) if (!this.gp.held.has(k)) { this.gp.held.add(k); this.down(k); }
        for (const k of [...this.gp.held]) if (!want.has(k)) { this.gp.held.delete(k); this.up(k); }
        this.btn("right", b(6)); this.btn("left", b(7));
        const s = (Number(this.getPad().sens) || DEFAULT_PAD.sens) * 14;
        const curve = (v) => (Math.abs(v) < 0.12 ? 0 : Math.sign(v) * Math.pow(Math.abs(v), 2.2) * s);
        const mx = curve(rx), my = curve(ry);
        if (mx || my) this.move(mx, my);
      }
      this.gp.timer = setTimeout(tick, 16);
    };
    tick();
  }
}
