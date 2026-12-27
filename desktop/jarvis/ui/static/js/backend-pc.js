// PC arka ucu: bilgisayardaki Jarvis sunucusuna WebSocket + REST ile bağlanır.
export class PCBackend {
  constructor({ base = "", token = "", remote = false } = {}) {
    this.kind = "pc";
    this.base = String(base || "").replace(/\/$/, "");
    this.token = token;
    this.remote = remote;            // telefon/tablet gibi uzak cihaz mı
    this.ws = null;
    this.listeners = new Set();
    this.connected = false;
    this.closed = false;
    this.retry = 0;
    this.info = {};
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) { try { fn(ev); } catch (e) { console.error(e); } } }

  url(path) { return (this.base || "") + path; }
  headers(json = false) {
    const h = {};
    if (this.token) h.Authorization = "Bearer " + this.token;
    if (json) h["Content-Type"] = "application/json";
    return h;
  }
  async api(path, { method = "GET", body, timeout = 20000, raw = false } = {}) {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(this.url(path), { method, signal: ctrl.signal, headers: this.headers(body !== undefined), body: body !== undefined ? JSON.stringify(body) : undefined });
      if (r.status === 401) { this.emit({ type: "unauthorized" }); throw new Error("Yetkisiz: cihazı yeniden eşleştirin."); }
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
      return raw ? r : r.json();
    } finally { clearTimeout(tm); }
  }

  /** WebSocket'e bağlanır; 'hello' gelirse true döner. Kopunca kendiliğinden yeniden bağlanır. */
  connect(timeout = 5000) {
    this.closed = false;
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolve(v); } };
      const open = () => {
        if (this.closed) return;
        const b = this.base || location.origin;
        const ws = new WebSocket(b.replace(/^http/, "ws") + "/ws" + (this.token ? "?token=" + encodeURIComponent(this.token) : ""));
        this.ws = ws;
        const tm = setTimeout(() => { if (!this.connected) { try { ws.close(); } catch { /* */ } done(false); } }, timeout);
        ws.onmessage = (m) => {
          let ev; try { ev = JSON.parse(m.data); } catch { return; }
          if (ev.type === "hello") { clearTimeout(tm); this.connected = true; this.retry = 0; this.info = ev; done(true); this.emit({ type: "online", backend: "pc" }); }
          this.emit(ev);
        };
        ws.onclose = (e) => {
          clearTimeout(tm);
          const was = this.connected;
          this.connected = false;
          if (e.code === 4401 || e.code === 1008) this.emit({ type: "unauthorized" });
          if (was) this.emit({ type: "offline", backend: "pc" });
          done(false);
          if (!this.closed) setTimeout(open, Math.min(10000, 800 * 2 ** this.retry++));
        };
        ws.onerror = () => { /* onclose işler */ };
      };
      open();
      clearInterval(this._ping);
      this._ping = setInterval(() => this.raw({ type: "ping" }), 20000);
    });
  }
  close() { this.closed = true; clearInterval(this._ping); try { this.ws?.close(); } catch { /* */ } this.connected = false; }
  raw(obj) { if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; } return false; }

  send(text, images = []) {
    const ok = this.raw({ type: "chat", text, source: this.remote ? "ios" : "ui", images: images.map((i) => `data:${i.mime || "image/jpeg"};base64,${i.data}`) });
    if (!ok) this.emit({ type: "error", message: "PC bağlantısı yok — yeniden bağlanılıyor…" });
  }
  stop() { this.raw({ type: "stop" }); }
  confirm(id, approved) { this.raw({ type: "confirm", id, approved }); }
  liveToggle() { this.raw({ type: "live_toggle" }); }
  liveText(text, note = "") { this.raw({ type: "live_text", text, note }); }
  screen(on, { fps = 2, width = 1100, quality = 55 } = {}) { this.raw(on ? { type: "screen_subscribe", fps, width, quality } : { type: "screen_unsubscribe" }); }
  // ev.type (tap, key_down, mouse_rel…) "action" olarak gider; WS mesaj türü her zaman "input".
  input(ev) { const { type, ...rest } = ev; return this.raw({ ...rest, type: "input", action: type }); }
  ptt() { return this.api("/api/voice/ptt", { method: "POST" }); }
  setStepMode(on) { return this.api("/api/step_mode", { method: "POST", body: { enabled: on } }); }
  async task(text) {
    const r = await this.api("/api/chat", { method: "POST", body: { text, wait: true, source: "ios", session: "ios-task" }, timeout: 600000 });
    return r.reply || "(PC yanıt vermedi)";
  }
  async toolSpecs() { return this.api("/api/tools/specs"); }
  /** Uzun iş PC'de arka plana geçer (yanıtta job no): bitince PC `job_result` olayı yollar. */
  async callTool(name, args) { return this.api("/api/tools/call", { method: "POST", body: { name, args, background: true }, timeout: 300000 }); }
  async screenshot(width = 1280) {
    const r = await this.api(`/api/screen.jpg?w=${width}&q=60`, { raw: true });
    return new Uint8Array(await r.arrayBuffer());
  }

  static async pair(base, code, deviceName) {
    const r = await fetch(String(base).replace(/\/$/, "") + "/api/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: String(code).trim(), device_name: deviceName }) });
    if (!r.ok) { let m = ""; try { m = (await r.json()).detail; } catch { /* */ } throw new Error(m || `Eşleştirme başarısız (HTTP ${r.status})`); }
    return r.json();
  }
}
