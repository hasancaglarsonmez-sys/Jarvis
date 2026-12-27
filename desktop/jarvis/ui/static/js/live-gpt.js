// Canlı Mod'un ChatGPT yolu: API anahtarı değil, kullanıcının ChatGPT hesabı kullanılır. Oturumu PC'deki resmî
// Codex programı açar (jarvis/live/chatgpt_live.py); ses, WebRTC ile OpenAI ve bu sayfa arasında doğrudan akar.
//  - where "host":   PC'deki Jarvis penceresi. Konuşma olaylarını PC bütün ekranlara kendisi yollar.
//  - where "device": PC'ye bağlı telefon/iPad. Olaylar yalnız buraya gelir; telefonun araçları burada çalışır.
// Kimin konuştuğunu PC bilir (iş sürüyor mu, sesli yanıt mı); sesin gerçekten çıkıp çıkmadığını bu sayfa bildirir.
import { WebLive } from "./live-web.js";

const LOUD = 0.006;       // modelin sesi bu seviyenin üstündeyse konuşuyor
const QUIET_MS = 600;     // cümle arası durak: bu kadar sessizlikten sonra "sustu" sayılır
const TICK_MS = 100;
const OPEN_MS = 20000;    // ses bağlantısı bu sürede kurulmazsa vazgeçilir
const GONE_MS = 5000;     // bağlantı bu kadar kopuk kalırsa yenilenir
const GATHER_MS = 600;
const REPLY_MS = 1500;    // kısılan yanıtın sesi en geç bu kadar sonra başlar
// Aynı işi PC'nin araçları daha iyi yapıyor (dosyalar, projeler, web); telefonunki sunulmaz
const PC_BETTER = new Set(["pc_task", "web_search", "read_url", "simulate_circuit", "save_file", "list_files"]);

export class GptError extends Error { constructor(msg, code = "error") { super(msg); this.name = "GptError"; this.code = code; } }
const newId = () => "tel-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const plain = (s) => String(s || "").normalize("NFKC").toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();

/** Ayarlarda seçili mikrofonun tarayıcıdaki karşılığı. Windows eski aygıt adını 31 harfte keser. */
export function matchMic(devices, name) {
  const want = plain(name);
  if (want.length < 4) return null;
  return devices.find((d) => d.kind === "audioinput" && !/^(default|communications)$/.test(d.deviceId) && plain(d.label).includes(want)) || null;
}
const gathered = (peer) => new Promise((ok) => {
  if (peer.iceGatheringState === "complete") return ok();
  const t = setTimeout(ok, GATHER_MS);
  peer.onicegatheringstatechange = () => { if (peer.iceGatheringState === "complete") { clearTimeout(t); ok(); } };
});

export class GptLive extends WebLive {
  /**
   * @param {object} o {where, sid, pc: PCBackend, emit(ev), micName, speech(info), timbre(info),
   *                    device: tools, toolCtx, confirm(), history: [{role,text}], extraPrompt, camera, cameraFacing}
   */
  constructor(o) {
    super(o);
    this.where = o.where || "device"; this.sid = o.sid || newId(); this.info = {}; this.model = "ChatGPT Live"; this.tools = o.tools || [];
    this.peer = this.mic = null; this.ownAt = -1e9; this.sounding = this.hushed = this.direct = this.writing = this.skip = false;
    this.quietAt = 0; this.micLevel = 0; this.statLevel = 0; this.energy = null; this.dumb = 0; this.beat = 0; this.holdUntil = 0; this.turnOver = true;
    const { speech, timbre } = o;
    this.lookOnly = true;      // ses modeli görüntüyü sürekli almaz: sorulunca bakılır, kendiliğinden yorum yapılmaz
    this.speech = () => speech?.(this.info) || null; this.timbre = () => timbre?.(this.info) || "jarvis";
  }
  /** Dinliyor/çalışıyor/konuşuyor durumunu PC belirler; burada yalnız açılış ve kapanış. */
  setState(s, note = "") {
    if (s !== "off" && s !== "connecting") return;
    this.state = s; if (this.where === "device") this.show(note);
  }
  show(note = "") { this.emit({ type: "live_state", active: this.state !== "off", state: this.state, model: this.model, provider: "chatgpt", ...(this.where === "device" ? { where: "device" } : {}), ...(note ? { note } : {}) }); }
  note(text) { this.show(text); }
  /** PC'ye haber: {type:"gpt_live", do}. Bağlantı yoksa false. */
  tell(what, data = {}) { return !!this.pc?.raw({ type: "gpt_live", sid: this.sid, do: what, ...data }); }

  // ------------------------------------------------------------- açılış
  async start() {
    if (this.active) return;
    this.stopping = false; this.setState("connecting");
    try {
      if (!globalThis.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) throw new GptError("Bu sayfada sesli görüşme desteklenmiyor.", "window");
      await this.setupAudio();
      await this.connect();
      if (this.where === "device" && this.camera) await this.setCamera(true, this.cameraFacing || "user").catch((e) => this.note("📷 Kamera açılamadı: " + (e.message || e)));
    } catch (e) {
      if (this.stopping) return;
      const err = e instanceof GptError ? e : new GptError(e?.name === "NotAllowedError" ? "Mikrofon izni verilmedi." : e?.name === "NotFoundError" ? "Mikrofon bulunamadı." : e?.message || String(e), "window");
      // PC'nin kendi verdiği hatayı PC zaten işledi; burada çıkanı (mikrofon, ağ) PC'ye bildir
      if (!err.fromPc) this.tell("failed", { error: err.message });
      this.stopping = true; this.cleanup();
      if (this.where === "device" || err.code !== "taken") throw err;
    }
  }
  alive() { if (this.stopping || !this.ctx) throw new GptError("Konuşma kapatıldı.", "closed"); }
  async connect(again = false) {
    const peer = (this.peer = new RTCPeerConnection());
    this.sender = peer.addTrack(this.mic, this.stream);
    peer.createDataChannel("oai-events");
    peer.ontrack = (e) => this.attach(e.streams?.[0] || new MediaStream([e.track]));
    const up = new Promise((ok, no) => {
      const t = setTimeout(() => no(new GptError("ChatGPT ses bağlantısı kurulamadı (ağ ya da güvenlik duvarı engelliyor olabilir).", "window")), OPEN_MS);
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") { clearTimeout(t); ok(); }
        else if (peer.connectionState === "failed") { clearTimeout(t); no(new GptError("ChatGPT ses bağlantısı kurulamadı (ağ ya da güvenlik duvarı engelliyor olabilir).", "window")); }
        this.peerState(peer);
      };
    });
    up.catch(() => {});
    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer); this.alive();
    const body = { sid: this.sid, sdp: peer.localDescription.sdp, where: this.where };
    if (this.where === "device") Object.assign(body, { tools: this.offers(), history: this.history || [], note: this.extraPrompt || "", again });
    const r = await this.pc.api("/api/live/gpt/start", { method: "POST", body, timeout: 100000 }).catch((e) => {
      throw new GptError(/HTTP 40[45]/.test(e.message) ? "PC'deki Jarvis bu özelliği tanımıyor; PC sürümünü güncelleyin." : e.name === "AbortError" ? "PC yanıt vermedi." : e.message || String(e), "old");
    });
    if (r.error) throw Object.assign(new GptError(r.error, r.code), { fromPc: true });
    this.alive(); this.info = r; if (r.sensitivity && this.where === "host") this.gate.setSensitivity(r.sensitivity);
    this.line = this.makeLine(); this.tone?.setMode(this.timbre()); this.applyGain();
    await peer.setRemoteDescription({ type: "answer", sdp: r.sdp });
    await up; this.alive();
    this.live = true; this.tell("ready");
    clearInterval(this.tickT); this.tickT = setInterval(() => this.tick(), TICK_MS);
  }
  /** Telefonun PC'de olmayan (ya da yalnız telefona ait) araçları. */
  offers() { return this.tools.filter((t) => !t.liveOnly && t.name !== "background_tasks" && !PC_BETTER.has(t.name)).map((t) => ({ name: t.name, description: t.description, parameters: t.parameters, own: !!t.own })); }
  async openMic() {
    await super.openMic();
    if (this.micName && !this.micId) {      // aygıt adları ancak izin verildikten sonra görünür
      const hit = matchMic(await navigator.mediaDevices.enumerateDevices().catch(() => []), this.micName), now = this.stream.getAudioTracks()[0]?.getSettings?.().deviceId;
      this.micName = "";
      if (hit && hit.deviceId !== now) { this.micId = hit.deviceId; this.src.disconnect(); this.stream.getTracks().forEach((t) => t.stop()); await super.openMic(); }
    }
    const old = this.mic;
    this.mic = this.stream.getAudioTracks()[0].clone();   // gönderilen kopya susturulabilir, ölçülen ses sürer
    if (this.sender && this.peer) await this.sender.replaceTrack(this.mic).catch(() => {});
    old?.stop();
  }
  /** Modelin sesi: seviyesi ölçülür, tını eklenir; dış ses (Cartesia, Fish, PC) seçiliyse duyurulmaz. */
  attach(stream) {
    if (!this.ctx) return;
    const a = (this.audio = new Audio());
    a.autoplay = true; a.playsInline = true; a.muted = true; a.srcObject = stream; a.play?.()?.catch?.(() => {});
    try {
      this.own = this.ctx.createMediaStreamSource(stream);
      this.ownMeter = this.ctx.createAnalyser(); this.ownMeter.fftSize = 1024; this.ownBuf = new Float32Array(1024);
      this.ownGain = this.ctx.createGain();
      this.own.connect(this.ownMeter); this.own.connect(this.ownGain); this.ownGain.connect(this.outBus || this.ctx.destination);
    } catch { this.direct = true; }
    this.applyGain();
  }
  applyGain() {
    const on = !this.line && !this.hushed;
    if (this.ownGain) this.ownGain.gain.value = on && !this.direct ? 1 : 0;
    if (this.audio) this.audio.muted = !(on && this.direct);
  }

  // ------------------------------------------------------------ bağlantı
  peerState(peer) {
    if (peer !== this.peer || this.stopping || !this.live) return;
    const s = peer.connectionState;
    if (s === "connected") { clearTimeout(this.goneT); this.goneT = null; }
    else if (s === "failed" || s === "closed") this.gone();
    else if (s === "disconnected" && !this.goneT) this.goneT = setTimeout(() => this.gone(), GONE_MS);
  }
  gone() {
    clearTimeout(this.goneT); this.goneT = null;
    if (!this.live) return;
    this.live = false;
    if (!this.tell("lost", { error: "ses bağlantısı koptu" })) this.finish("PC bağlantısı koptu; ChatGPT Live kapandı.");
  }
  /** PC oturumu kapattı. again: bağlantı yenilenecek (PC'de yeni oturumu PC açar, telefonda telefon ister). */
  async closed(ev) {
    this.closePeer();
    if (this.stopping || !this.active) return;
    if (ev.again && this.where === "device") {
      this.sid = newId(); this.setState("connecting");
      try { await this.connect(true); return; }
      catch (e) { if (this.stopping) return; ev = { note: "ChatGPT Live yeniden bağlanamadı: " + (e.message || e) }; }
    }
    this.finish(ev.note);
  }
  finish(note = "") { if (this.stopping && !this.active) return; this.stopping = true; this.endNote = note; this.cleanup(); }
  async stop() { if (!this.active) return; this.stopping = true; this.tell("stop"); this.cleanup(); }
  closePeer() {
    clearInterval(this.tickT); clearTimeout(this.goneT); this.tickT = this.goneT = null; this.live = false;
    const p = this.peer; this.peer = this.sender = null;
    if (p) { p.onconnectionstatechange = p.ontrack = null; try { p.close(); } catch { /* */ } }
    try { this.own?.disconnect(); this.ownGain?.disconnect(); } catch { /* */ }
    if (this.audio) { this.audio.srcObject = null; this.audio = null; }
    this.own = this.ownGain = this.ownMeter = null; this.energy = null; this.sounding = this.hushed = this.writing = this.skip = false; this.ownAt = -1e9;
  }
  cleanup() {
    this.closePeer(); this.mic?.stop(); this.mic = null;
    const note = this.endNote; this.endNote = "";
    const s = this.state; this.state = "off"; super.cleanup(); this.state = s;
    if (s !== "off") this.setState("off", note);
  }

  // ------------------------------------------------------------------ ses
  onMic(pcm, level) {
    const now = performance.now(); this.lastChunk = now; this.micLevel = level;
    if (!this.mic) return;
    const playing = this.line ? this.isPlaying() : this.sounding;
    this.gate.feed(level * 32767, this.outNow(), playing, now);
    // modelin kendi sesi kesilince sunucu anlar; dış sesi burada kesmek gerekir
    if (this.line && playing && this.gate.justOpened) this.bargeLate();
    const pass = now > this.holdUntil && !this.muted() && (!this.line || !this.gate.guarded(now) || this.gate.isOpen(now));   // dış sesin yankısı söz sanılmasın
    if (this.mic.enabled !== pass) this.mic.enabled = pass;
  }
  ownLevel() {
    if (this.direct || !this.ownMeter) return this.statLevel;
    this.ownMeter.getFloatTimeDomainData(this.ownBuf);
    let s = 0; for (const v of this.ownBuf) s += v * v; return Math.sqrt(s / this.ownBuf.length);
  }
  tick() {
    const now = performance.now();
    if (this.ownLevel() > LOUD) this.ownAt = now;
    const own = now - this.ownAt < QUIET_MS;
    if (this.hushed && !own && now > this.quietAt) { this.hushed = false; this.applyGain(); this.tell("quiet"); }
    const on = this.line ? !!(this.sources.length || this.line.busy) : own && !this.hushed;
    if (on !== this.sounding) { this.sounding = on; this.tell("sound", { on }); }
    const out = this.direct ? (on ? this.statLevel : 0) : this.outNow() / 32767;
    const lv = { mic: Math.round(this.micLevel * 9000), out: Math.round(out * 9000), hear: this.gate.isOpen(now) };
    if (this.where === "device") this.emit({ type: "live_level", ...lv });
    else if (Math.max(lv.mic, lv.out) > 120 || this.wasLoud) { this.wasLoud = Math.max(lv.mic, lv.out) > 120; this.tell("level", lv); }
    if (this.direct ? ++this.beat % 2 === 0 : ++this.beat % 10 === 0) this.stats();
  }
  /** Bazı tarayıcılar uzak sesi ses motoruna vermez (sessiz kalır): o zaman doğrudan çalınır. */
  async stats() {
    const peer = this.peer; if (!peer?.getStats) return;
    let sum = 0, level = 0;
    try { for (const r of (await peer.getStats()).values()) if (r.type === "inbound-rtp" && (r.kind || r.mediaType) === "audio") { sum += r.totalAudioEnergy || 0; level = Math.max(level, r.audioLevel || 0); } }
    catch { return; }
    const grew = this.energy === null ? 0 : sum - this.energy; this.energy = sum; this.statLevel = level;
    if (this.direct || peer !== this.peer) return;
    if (grew > 1e-4 && performance.now() - this.ownAt > 1500) { if (++this.dumb >= 2) { console.info("ChatGPT Live: uzak ses doğrudan çalınıyor"); this.direct = true; this.applyGain(); } }
    else if (grew > 1e-4) this.dumb = 0;
  }
  /** Sustur: dış ses bırakılır, modelin sesi o yanıt bitene kadar kısılır. */
  hush() {
    super.hush(); if (this.writing) this.skip = true;
    if (this.peer && performance.now() - this.ownAt < QUIET_MS) { this.hushed = true; this.applyGain(); }
  }
  /** Süren yanıt hiç duyulmasın: yazısı sesinden önce gelebilir, o yüzden ses henüz çıkmasa da kısılır. Bitince PC'ye bildirilir. */
  hushReply() { this.hush(); this.hushed = true; this.quietAt = performance.now() + REPLY_MS; this.applyGain(); }
  lineFailed(e) { super.lineFailed(e); this.applyGain(); }
  refreshVoice() {
    this.tone?.setMode(this.timbre()); if (!this.active) return;
    this.lineOff = false; const old = this.line; this.line = this.makeLine(); old?.close(); this.applyGain();
  }
  /** Başka bir kaynak (navigasyon sesi) konuşacak: o sürede mikrofon gönderilmez. */
  noteSpeech(text) { super.noteSpeech(text); this.holdUntil = performance.now() + 700 + String(text || "").length * 75; }

  // ------------------------------------------------------------- olaylar
  /** Konuşmanın yazısı: dış ses seçiliyse Jarvis'in sözleri onunla söylenir. */
  heard(type, ev) {
    if (type === "live_transcript") {
      if (ev.role === "user") { this.lastUserAt = performance.now(); return; }
      this.writing = true; if (!this.skip) this.line?.push(ev.text);
    } else if (type === "assistant_message") {
      this.botLog.add(ev.text); if (!this.skip) this.line?.end(); this.writing = this.skip = false;
    } else if (type === "live_drop" && ev.role === "assistant") this.writing = this.skip = false;   // söz geri alındı: doğrusu ayrıca söylenir
  }
  /** PC'den bu oturuma gelen olay. */
  on({ type: _t, sid: _s, ev, ...data }) {
    if (ev === "closed") return this.closed(data);
    if (ev === "hush") return data.reply ? this.hushReply() : this.hush();
    if (ev === "mute") return this.mute(data.ms || 0);
    if (ev === "voice") { Object.assign(this.info, data); if (data.sensitivity) this.gate.setSensitivity(data.sensitivity); return this.refreshVoice(); }
    if (ev === "tool") return this.deviceTool(data);
    if (ev === "live_state") { if (this.active && data.active) { this.state = data.state; this.show(); } return; }
    this.heard(ev, data);
    this.emit({ ...data, type: ev });
  }
  async deviceTool({ id, name, args }) {
    const r = await this.runTool({ id, name, args });
    this.tell("result", { id, ok: r.ok, text: r.text.slice(0, 12000), images: r.images.slice(0, 2).map((i) => ({ data: i.data, mime: i.mime || "image/jpeg" })) });
  }
  flushPending() { if (this.where === "device") this.tell("flush"); }

  // ------------------------------------------------------------ gönderme
  sendText(text, note = "") { if (this.muted()) this.mute(0); if (!this.tell("text", { text, note })) this.emit({ type: "error", message: "PC bağlantısı yok — yeniden bağlanılıyor…" }); }
  sendImage(img) { this.tell("image", { data: img.data }); }
  /** Durdur düğmesi: ses susar, süren iş de kesilir. */
  interrupt() { this.hush(); this.tell("interrupt"); }
  /** Jarvis'in sesiyle söyletir (telefondaki onay sorusu). */
  ask(text) { this.tell("say", { text }); }
  async setCamera(on, facing) {
    const was = this.camOn, r = await super.setCamera(on, facing);
    if (r !== was && this.live) {
      this.tell("context", { text: r ? "[sistem notu] Kullanıcı telefonunun kamerasını açtı. Görüntüyü sürekli göremezsin; gördüğün bir şeyi sorarsa camera_snapshot ile bak." : "[sistem notu] Kullanıcı kamerayı kapattı." });
    }
    return r;
  }
}
