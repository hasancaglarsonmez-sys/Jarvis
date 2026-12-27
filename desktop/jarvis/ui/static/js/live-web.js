// Tarayıcıda Canlı Mod (Gemini Live API, WebSocket): sürekli dinleme + sesli yanıt + görüntü.
// Görüntü kaynağı: kamera açıksa kamera (Jarvis sizi görür, istenirse kendiliğinden yorumlar),
// değilse PC bağlıysa PC ekranı (PC araçlarıyla telefondan yönetim). Kamera oturum içinde aç/kapa/çevir.
import { functionDeclarations, learnRefused } from "./llm.js";
import { refusalKind, refusalText } from "./live-refusal.js";
import { EchoGate, SpokenLog, isEcho, isHallucination } from "./echo.js";
import { timbreNode } from "./timbre.js";
import { LABELS, VoiceError, VoiceLine } from "./voices.js";
import { finishedText, isSlow, Jobs, titleOf } from "./jobs.js";

// öğrenilen hoparlör→mikrofon yankı oranı oturumdan oturuma saklanır (her seferinde sıfırdan öğrenip
// ilk cümlelerde kendi sesine takılmasın)
const COUPLING_KEY = "jarvis.echoCoupling";
function loadCoupling() { try { const v = Number(globalThis.localStorage?.getItem(COUPLING_KEY)); return v > 0 ? v : null; } catch { return null; } }
function saveCoupling(v) { try { if (v > 0) globalThis.localStorage?.setItem(COUPLING_KEY, String(Math.round(v * 1000) / 1000)); } catch { /* */ } }
import { LiveCam, SceneWatch, CAM_NUDGE, sceneDiff } from "./livecam.js";

// Ses modeli araç çağrısını bozunca transkripte "<ctrl46>" gibi iç belirteçler sızar: kullanıcıya gösterme
export const stripCtrl = (t) => String(t || "").replace(/<(?:ctrl|unused)\d+>/gi, "");
const hasCtrl = (t) => /<(?:ctrl|unused)\d+>/i.test(String(t || ""));
// model yalnızca "<ctrl46>" üretip susarsa kullanıcı hiçbir şey duymaz: bir kez bu notla yeniden denetilir (session.py ile aynı)
export const BLANK_RETRY = "[sistem notu] Son yanıtın sese dönüşmedi (yalnızca iç belirteç çıktı), kullanıcı hiçbir şey duymadı. Son isteğe şimdi kısa ve sesli yanıt ver; bir iş gerekiyorsa uygun aracı çağır (3D model için make_3d_model, isteği düz cümleyle yaz).";
const WS = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";
const FALLBACK = ["gemini-2.5-flash-native-audio-preview-12-2025", "gemini-live-2.5-flash-preview"];

const WORKLET = `class Down extends AudioWorkletProcessor {
  constructor(o) { super(); this.ratio = sampleRate / 16000; this.acc = []; this.pos = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (; this.pos < ch.length; this.pos += this.ratio) this.acc.push(ch[Math.floor(this.pos)]);
      this.pos -= ch.length;
      if (this.acc.length >= 1600) {
        const out = new Int16Array(this.acc.length);
        let sum = 0;
        for (let i = 0; i < out.length; i++) { const s = Math.max(-1, Math.min(1, this.acc[i])); out[i] = s * 32767; sum += s * s; }
        this.port.postMessage({ pcm: out.buffer, level: Math.sqrt(sum / out.length) }, [out.buffer]);
        this.acc = [];
      }
    }
    return true;
  }
}
registerProcessor("jarvis-down", Down);`;

/** Sunucu konuşma algılayıcısı (session.py → vad_config ile aynı). Konuşma kapısı açıkken sunucuya
 *  zaten yalnızca konuşma ya da tam sessizlik gider; algılayıcıyı ayrıca kısmak kısa/kısık sözleri
 *  ("evet", "dur") kaçırır. Kapı kapalıysa hayali söz duyulmasın diye düşük hassasiyet. */
export function vadConfig(speechGate = true) {
  return speechGate ? { silenceDurationMs: 700, prefixPaddingMs: 120 }
    : { startOfSpeechSensitivity: "START_SENSITIVITY_LOW", silenceDurationMs: 700, prefixPaddingMs: 300 };
}
const MUTE_MAX_MS = 10000;   // gürültüye verilen yanıtın susturulması en çok bu kadar sürer
// Jarvis'in sözünü kesen sesin yazısı geç gelir: kesintiden bu kadar sonrasına kadar gelen yazı, yankı
// denetiminde "Jarvis konuşurken duyuldu" sayılır (ör. "Efendim stabilite") — session.py ile aynı
export const CUT_ECHO_MS = 4000;
// Hızlı yanıt: ses modelinin yanıttan önceki düşünmesi kapalı; kabul etmeyen model hatırlanır (session.py ile aynı)
export const LIVE_THINKING = { thinkingBudget: 0 };
// Kamera karesi: her kare modelin belleğini ~258 belirteç doldurur; saniyede bir kare birkaç dakikada
// bağlamı şişirip yanıtları yavaşlatıyordu. Konuşurken/iş yaparken saniyede bir, boşta sahne değişince ya da 3 sn'de bir.
const CAM_IDLE_MS = 3000, CAM_MOVED = 7;
export function camFrameDue({ now, talking, acting, lastUser = -1e9, sentAt = -1e9, moved, nudge }) {
  return !!(talking || acting || nudge || moved || now - (lastUser ?? -1e9) < 5000 || now - (sentAt ?? -1e9) >= CAM_IDLE_MS);
}
const NO_THINK_KEY = "jarvis.live.nothink2";   // (eski anahtar, araç hatası yüzünden her modeli yanlışlıkla işaretlemişti)
const PC_WAIT_MS = 60000;    // PC uzun işi kendisi arka plana alır (jobs.py); eski PC sürümü almazsa telefon alır
const LATE_QUIET_MS = 1200;  // arka planda biten iş söz arasında söylenir: bu kadar sessizlik beklenir
export const noThinkLive = () => { try { return JSON.parse(localStorage.getItem(NO_THINK_KEY) || "[]"); } catch { return []; } };
const markNoThinkLive = (m) => { try { localStorage.setItem(NO_THINK_KEY, JSON.stringify([...new Set([...noThinkLive(), m])].slice(-20))); } catch { /* */ } };
const DEFAULT_VOICE = "Charon", TOOL_LEVELS = ["full", "simple", "none"];
/** Denenecek kurulumlar, en iyiden en sadeye (session.py → attempts ile aynı). think: "düşünmeden yanıt" ayarı;
 *  minimal: isteğe bağlı alanlar olmadan; tools: full · simple (yalnız tür ve açıklama) · none (araçsız). */
export function attempts(models) {
  const out = [], at = (model, o = {}) => out.push({ model, think: false, minimal: false, tools: "full", ...o });
  for (const m of models) { if (!noThinkLive().includes(m)) at(m, { think: true }); at(m); at(m, { minimal: true }); }
  if (models.length) { at(models[0], { tools: "simple" }); at(models[0], { minimal: true, tools: "simple" }); at(models[0], { minimal: true, tools: "none" }); }
  return out;
}
export const RESUME_CUT = "[sistem notu] Az önce duyduğun söz senin kendi sesinin yankısıydı, kullanıcı bir şey söylemedi; onu yok say. Kesilen cevabını kaldığın yerden kısaca tamamla, baştan başlama.";
const SPARE_MAX = 24000 * 2 * 40;   // dış ses konuşurken modelin kendi sesinden saklanan en çok (40 sn)
const STALL_MS = 3000;       // bu kadar mikrofon parçası gelmezse ses kesilmiş say (iPhone: arama, Siri, kulaklık…)

const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

export class WebLive {
  /**
   * @param {object} o  {apiKey, model, voice, tools: [{name,description,parameters,run}], pc: PCBackend|null,
   *                     camera: bool, cameraFacing: "user"|"environment", camComment: bool, systemPrompt, emit(ev),
   *                     speech(): dış ses motoru (Cartesia, Fish, PC) ya da null (modelin sesi), timbre(): tını}
   */
  constructor(o) {
    Object.assign(this, o); this.state = "off"; this.handle = null; this.stopping = false; this.sources = []; this.userText = ""; this.botText = "";
    // Yankı koruması: Jarvis konuşurken hoparlörden dönen kendi sesi Gemini'ye gönderilmez
    // Konuşma kapısı: kimse konuşmuyorken ortam gürültüsü yerine sessizlik gider (hayali cümle olmasın)
    this.gate = new EchoGate({ minBarge: 1200, vad: this.speechGate !== false, sensitivity: this.micSensitivity || "normal", coupling: loadCoupling() }); this.botLog = new SpokenLog(); this.userInGuard = false; this.outLevel = 0;
    this.muteTurn = false; this.muteAt = 0; this.lastChunk = 0; this.lastRecover = 0;
    this.camera_ = new LiveCam(); this.watch = new SceneWatch(); this.camComment = o.camComment !== false;
    this.lastUserAt = 0; this.camNudges = 0;
    // uzun işler konuşmayı bekletmez: arka planda sürer, bitince sonucu söz arasında söylenir
    this.jobs ||= new Jobs({ emit: (e) => this.emit(e) }); this.lateNotes = []; this.running = 0; this.dropped = new Set(); this.muteUntil = 0;
    // dış ses: modelin yazısı seçilen motorla söylenir; modelin kendi sesi yedekte tutulur
    this.line = null; this.lineOff = false; this.turnOver = true; this.spare = []; this.spareLen = 0;
  }
  get camOn() { return this.camera_.on; }
  get active() { return this.state !== "off"; }
  setState(s) { this.state = s; this.emit({ type: "live_state", active: s !== "off", state: s, model: this.usedModel || this.model, where: "device" }); }

  async start() {
    if (this.active) return;
    if (!this.apiKey) { this.emit({ type: "error", message: "Canlı Mod için Ayarlar'a Gemini API anahtarı girin." }); return; }
    this.stopping = this.opened = false;
    this.setState("connecting");
    try {
      await this.setupAudio();
      this.line = this.makeLine();
      if (!this.pc && this.camera) await this.setCamera(true, this.cameraFacing || "user").catch((e) => this.note("📷 Kamera açılamadı: " + (e.message || e)));
      this.pcTools = new Set();
      if (this.pc) {
        try {
          const r = await this.pc.toolSpecs();
          this.pcSpecs = r.tools || [];
          this.pcSpecs.forEach((s) => this.pcTools.add(s.name));
          if (r.prompt) this.systemPrompt = r.prompt + "\n\n" + (this.extraPrompt || "");
          // eski PC sürümünde make_3d_model yok: telefonun kendi aracı kullanılır, nasıl çağrılacağı söylenir
          if (!this.pcTools.has("make_3d_model") && this.tools.some((t) => t.name === "make_3d_model"))
            this.systemPrompt += "\n\n3D model/tasarım isteğinde make_3d_model'i çağır: yalnızca ne istendiğini ayrıntılarıyla yaz (JSON tarif YAZMA); kısaca \"hazırlıyorum\" de. Hata gelirse olduğu gibi söyle, uydurma.";
        } catch { this.pcSpecs = []; }
      }
      await this.loop();
    } catch (e) {
      this.emit({ type: "error", message: `Canlı Mod ${this.opened ? "kapandı" : "açılamadı"}: ` + (e.message || e) });
      this.cleanup();
    }
  }
  /** Yarım kalan söz/yanıtı sohbete yaz: Canlı Mod kapatılınca ya da uygulama arka plana atılınca kaybolmasın. */
  flushPending() {
    try {
      if (this.userText.trim()) this.flushUser();
      if (this.botText.trim()) this.flushBot(true);
    } catch { /* */ }
  }
  async stop() { this.stopping = true; this.flushPending(); try { this.ws?.close(); } catch { /* */ } this.cleanup(); }

  async loop() {
    let plan = attempts([...new Set([this.model, ...FALLBACK].filter(Boolean))]), fails = 0;
    this.drops = 0;
    while (!this.stopping) {
      const at = plan[0], t0 = Date.now(), res = await this.session(at);
      if (this.stopping) break;
      if (res === "rejected" && refusalKind(this.why) !== "busy") {
        plan = this.afterRefusal(plan, this.why);
        if (!plan.length) throw new Error(refusalText(this.why, this.model));
        if (plan[0].model !== at.model) this.handle = null;
      } else if (res !== "closed" || Date.now() - t0 < 5000) {   // bağlanılamadı ya da açılır açılmaz kapandı
        if (++fails > 4) throw new Error(this.why && refusalKind(this.why) !== "other" ? refusalText(this.why, this.model) : "Google'a bağlanamıyorum; internet bağlantınıza bakın.");
        this.setState("connecting");
        await new Promise((r) => setTimeout(r, 800 * fails));
      } else fails = 0;
    }
    this.cleanup();
  }
  /** Reddedilen denemeden sonra kalan plan (boşsa vazgeçilir). Sebep belliyse boşuna denenmez (session.py ile aynı). */
  afterRefusal(plan, reason) {
    const at = plan[0], kind = refusalKind(reason);
    if (["key", "region", "access"].includes(kind)) return [];
    if (kind === "model" || kind === "quota") return plan.filter((a) => a.model !== at.model);   // sıradaki modele geç
    if (kind === "voice" && (this.voice || DEFAULT_VOICE) !== DEFAULT_VOICE) { this.voice = DEFAULT_VOICE; return plan; }   // seçili ses kaldırılmış olabilir
    if (kind === "tools") {
      if (/search/i.test(reason) && !this.noSearch) { this.noSearch = true; return plan; }   // yerleşik Google araması bu modelde yok
      // beğenilmeyen araç sadeleştirildi/ayıklandı: aynı deneme yinelenir; üst üste gelirse bütün tarifler sadeleşir
      if (++this.drops <= 12 && at.tools !== "none" && learnRefused(reason, this.decls || []).length)
        return this.drops < 4 || at.tools !== "full" ? plan : [{ ...at, tools: "simple" }, ...plan.slice(1)];
      const rest = plan.slice(1), fewer = rest.filter((a) => TOOL_LEVELS.indexOf(a.tools) > TOOL_LEVELS.indexOf(at.tools));
      return fewer.length ? fewer : rest.filter((a) => a.model !== at.model);
    }
    if (at.think) this.unthink = at.model;   // bu ayarsız açılırsa öğrenilir
    return plan.slice(1);
  }

  toolDecls(simple = false) {
    // web_search yerine yerleşik googleSearch; PC bağlıyken pc_task yerine PC'nin delegate_task'ı kullanılır.
    const skip = new Set(["web_search", "read_url", ...(this.pcTools.size ? ["pc_task"] : [])]);
    // noLive: ses modeli büyük JSON tarif yazamaz (ör. design_3d); onun yerine sade 'liveOnly' sürümü verilir
    // own: işi bu cihazda olan araç (ör. telefonun sesi) PC'deki adaşının yerine geçer
    const local = this.tools.filter((t) => !skip.has(t.name) && (t.own || !this.pcTools.has(t.name)) && !t.noLive), own = new Set(local.filter((t) => t.own).map((t) => t.name));
    const specs = [...(this.pcSpecs || []).filter((s) => !own.has(s.name)), ...local.map(({ name, description, parameters }) => ({ name, description, parameters })),
      { name: "end_live", description: "Canlı modu kapatır.", parameters: { type: "object", properties: { reason: { type: "string", description: "Sebep" } } } }];
    return functionDeclarations(specs, simple);
  }

  session({ model, minimal, think, tools }) {
    return new Promise((resolve) => {
      this.why = "";
      const ws = new WebSocket(`${WS}?key=${encodeURIComponent(this.apiKey)}`);
      this.ws = ws;
      let ready = false;
      ws.onopen = () => {
        this.decls = tools === "none" ? [] : this.toolDecls(tools === "simple");
        const kit = [...(minimal || this.noSearch ? [] : [{ googleSearch: {} }]), ...(this.decls.length ? [{ functionDeclarations: this.decls }] : [])];
        const setup = {
          model: model.startsWith("models/") ? model : "models/" + model,
          generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: this.voice || DEFAULT_VOICE } } } },
          systemInstruction: { parts: [{ text: this.systemPrompt }] },
          ...(kit.length ? { tools: kit } : {}),
        };
        // yerel ses modeli yanıttan önce varsayılan olarak düşünür: her yanıt 1-3 sn gecikiyordu
        if (think) setup.generationConfig.thinkingConfig = { ...LIVE_THINKING };
        if (!minimal) Object.assign(setup, {
          inputAudioTranscription: {}, outputAudioTranscription: {}, contextWindowCompression: { slidingWindow: {} },
          sessionResumption: this.handle ? { handle: this.handle } : {},
          realtimeInputConfig: { automaticActivityDetection: vadConfig(this.speechGate !== false), activityHandling: "START_OF_ACTIVITY_INTERRUPTS" },
        });
        ws.send(JSON.stringify({ setup }));
      };
      ws.onmessage = async (m) => {
        let msg;
        try { msg = JSON.parse(typeof m.data === "string" ? m.data : await m.data.text()); } catch { return; }
        if (msg.setupComplete) {
          ready = true; this.usedModel = model;
          if (!think && this.unthink === model) markNoThinkLive(model);   // ret gerçekten düşünme ayarındandı: bir daha gönderme
          this.unthink = "";
          if (tools === "none" && !this.opened) this.emit({ type: "llm_notice", text: "Google araç listesini kabul etmedi: Canlı Mod bu kez yalnız konuşuyor. İşler için yazılı sohbeti kullanın." });
          this.opened = true; this.setState("listening"); this.startVideo(); return;
        }
        if (msg.serverContent) this.onContent(msg.serverContent);
        if (msg.toolCall) { this.turnOk = true; this.runTools(msg.toolCall.functionCalls || []); }
        for (const id of msg.toolCallCancellation?.ids || []) this.dropped.add(id);
        if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) this.handle = msg.sessionResumptionUpdate.newHandle;
        if (msg.goAway) { try { ws.close(); } catch { /* */ } }
      };
      ws.onclose = (e) => {
        this.stopVideo(); this.why = e.reason || "";
        if (!ready) resolve(e.code === 1006 ? "error" : "rejected");
        else resolve("closed");
      };
      ws.onerror = () => { /* onclose */ };
    });
  }
  send(obj) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  sendText(text, note = "") { if (this.muted()) this.mute(0); this.send({ realtimeInput: { text: (note ? note + " " : "") + text } }); this.emit({ type: "user_message", text, source: "live" }); }
  /** Kullanıcının gönderdiği resim: kare olarak gider; ekran/kamera karesi birkaç saniye onu ezmez. */
  sendImage(img) { this.holdVideo = performance.now() + 6000; this.send({ realtimeInput: { video: { data: img.data, mimeType: img.mime || "image/jpeg" } } }); }

  // ------------------------------------------------------------------ ses
  async setupAudio() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    await this.ctx.resume();
    const onChunk = (pcm, level) => this.onMic(pcm, level);
    if (this.ctx.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      await this.ctx.audioWorklet.addModule(url);
      this.node = new AudioWorkletNode(this.ctx, "jarvis-down");
      this.node.port.onmessage = (e) => onChunk(e.data.pcm, e.data.level);
    } else {
      const sp = this.ctx.createScriptProcessor(4096, 1, 1), ratio = this.ctx.sampleRate / 16000;
      sp.onaudioprocess = (e) => {
        const ch = e.inputBuffer.getChannelData(0), n = Math.floor(ch.length / ratio), out = new Int16Array(n);
        let sum = 0;
        for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, ch[Math.floor(i * ratio)])); out[i] = s * 32767; sum += s * s; }
        onChunk(out.buffer, Math.sqrt(sum / n));
      };
      sp.connect(this.ctx.destination); this.node = sp;
    }
    // Hoparlöre o an GERÇEKTEN çıkan sesin seviyesi (Gemini sesi gerçek zamandan hızlı yollar; gelen
    // parçanın seviyesi o an çalınanı göstermez — yankı eşiği yanlış hesaplanıp kendi sesi geçiyordu)
    try {
      this.outBus = this.ctx.createGain(); this.outMeter = this.ctx.createAnalyser(); this.outMeter.fftSize = 1024;
      this.tone = timbreNode(this.ctx, this.timbre?.() || "jarvis"); this.outBus.connect(this.tone.input);
      this.tone.output.connect(this.outMeter); this.tone.output.connect(this.ctx.destination);
      this.meterBuf = new Float32Array(this.outMeter.fftSize);
    } catch { this.outBus = this.outMeter = null; }
    await this.openMic();
    this.playAt = 0;
    this.watchAudio();
  }
  /** 100 ms'lik mikrofon parçası (16 kHz PCM16) ve seviyesi (0..1). */
  onMic(pcm, level) {
    this.lastChunk = performance.now();
    if (this.state === "off" || this.state === "connecting") { this.emit({ type: "live_level", mic: level * 9000 }); return; }
    if (this.muted()) { this.send({ realtimeInput: { audio: { data: b64(new ArrayBuffer(pcm.byteLength)), mimeType: "audio/pcm;rate=16000" } } }); return; }
    const playing = this.isPlaying();
    let chunks = this.gate.process(pcm, level * 32767, this.outNow(), playing);
    if (this.gate.justOpened && this.lateVoice()) this.bargeLate();   // dış ses sürerken kullanıcı araya girdi
    // kapı kapalı ve Jarvis susuyor: gürültü yerine sessizlik (sunucu konuşma algılayıcısı doğru çalışsın)
    if (!chunks.length && this.gate.vad && !playing && !this.gate.guarded()) chunks = [new ArrayBuffer(pcm.byteLength)];
    for (const c of chunks) this.send({ realtimeInput: { audio: { data: b64(c), mimeType: "audio/pcm;rate=16000" } } });
    this.emit({ type: "live_level", mic: level * 9000, hear: this.gate.vad ? this.gate.isOpen() : undefined });
  }
  async openMic() {
    const want = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: this.micId ? { ...want, deviceId: { exact: this.micId } } : want });
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.src.connect(this.node);
    const tr = this.stream.getAudioTracks()[0];
    if (tr) tr.onended = () => { if (!this.stopping) this.recoverMic("mikrofon kapandı"); };
    this.lastChunk = performance.now();
  }
  /** iPhone/iPad: arama, Siri, kulaklık takıp çıkarma ya da uygulamadan çıkıp dönünce ses motoru
   *  duraklar ve Jarvis sessizce dinlemeyi bırakırdı. Kesintiyi fark edip mikrofonu geri açar. */
  watchAudio() {
    const kick = () => { if (this.ctx && this.ctx.state !== "running" && this.ctx.state !== "closed") this.ctx.resume().catch(() => {}); };
    this.ctx.onstatechange = () => { if (!this.stopping && this.state !== "off") setTimeout(kick, 300); };
    // iPhone uygulamayı kapatırken önce "hidden" olur: o an yarım kalan konuşmayı kaydet
    this.onVisible = () => {
      if (document.visibilityState === "hidden") { this.flushPending(); return; }
      if (this.state !== "off") { kick(); setTimeout(() => this.checkAudio(), 800); }
    };
    document.addEventListener("visibilitychange", this.onVisible);
    this.audioTimer = setInterval(() => this.checkAudio(), 1500);
  }
  checkAudio() {
    if (!this.ctx || this.stopping || this.state === "off" || this.state === "connecting") return;
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
    const tr = this.stream?.getAudioTracks()[0];
    if (!tr || tr.readyState === "ended" || performance.now() - this.lastChunk > STALL_MS) this.recoverMic("ses kesildi");
  }
  async recoverMic(why = "") {
    const now = performance.now();
    if (now - this.lastRecover < 5000 || !this.ctx || this.stopping) return;
    this.lastRecover = now;
    try {
      if (this.ctx.state !== "running") await this.ctx.resume();
      if (this.ctx.state !== "running") throw new Error("ses motoru açılamadı");
      try { this.src?.disconnect(); } catch { /* */ }
      this.stream?.getTracks().forEach((t) => t.stop());
      await this.openMic();
      this.note("🎙 Mikrofon yeniden bağlandı" + (why ? " (" + why + ")" : ""));
    } catch {
      // iOS ses motorunu ancak bir dokunuşla geri açar
      this.note("🎙 Dinlemeye devam etmek için ekrana bir kez dokunun");
      const tap = () => { document.removeEventListener("pointerdown", tap, true); this.lastRecover = 0; this.ctx?.resume().then(() => this.recoverMic("dokunuş")).catch(() => {}); };
      document.addEventListener("pointerdown", tap, true);
      this.tapHandler = tap;
    }
  }
  note(text) { this.emit({ type: "live_state", active: this.state !== "off", state: this.state, model: this.usedModel || this.model, where: "device", note: text }); }
  play(pcmBytes) {
    const n = pcmBytes.length >> 1, dv = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
    const buf = this.ctx.createBuffer(1, n, 24000), ch = buf.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < n; i++) { const v = dv.getInt16(i * 2, true) / 32768; ch[i] = v; sum += v * v; }
    const s = this.ctx.createBufferSource();
    s.buffer = buf; s.connect(this.outBus || this.ctx.destination);
    const t = Math.max(this.ctx.currentTime + 0.03, this.playAt);
    s.start(t); this.playAt = t + buf.duration;
    this.sources.push(s);
    this.outLevel = 0.6 * this.outLevel + 0.4 * Math.sqrt(sum / n) * 32767;
    s.onended = () => { this.sources = this.sources.filter((x) => x !== s); if (!this.sources.length && this.state === "speaking" && !this.line?.busy) this.setState("listening"); };
    this.emit({ type: "live_level", out: Math.sqrt(sum / n) * 9000 });
  }
  /** Ses hâlâ duyuluyor mu? Kaynak bitse de çıkış gecikmesi (Bluetooth'ta 0,2 sn+) kadar sürer. */
  isPlaying() {
    if (this.sources.length) return true;
    const c = this.ctx;
    if (!c || !this.playAt) return false;
    const lat = Math.min(0.5, (c.outputLatency || 0) + (c.baseLatency || 0));
    return c.currentTime < this.playAt + lat;
  }
  outNow() {
    if (!this.outMeter) return this.outLevel;
    this.outMeter.getFloatTimeDomainData(this.meterBuf);
    let sum = 0; for (const v of this.meterBuf) sum += v * v;
    return Math.sqrt(sum / this.meterBuf.length) * 32767;
  }
  /** Başka bir kaynaktan (navigasyon sesi) hoparlöre konuşma çıkacak: yankı sayılsın, gönderilmesin. */
  noteSpeech(text) {
    const ms = 900 + String(text || "").length * 75;
    this.gate.lastPlay = Math.max(this.gate.lastPlay, performance.now() + ms);
    this.botLog.add(text);
  }
  // ------------------------------------------------------ dış ses (Cartesia, Fish Audio, PC)
  makeLine() {
    const engine = this.lineOff ? null : this.speech?.();
    if (!engine) return null;
    const line = new VoiceLine({ engine, fail: (e) => this.lineFailed(e), first: () => { this.spare = []; this.spareLen = 0; },
      feed: (pcm) => { if (!this.ctx) return; this.play(pcm); if (this.state === "listening") this.setState("speaking"); } });
    engine.warm?.().catch((e) => { if (this.line === line && !line.dead) { line.close(); this.lineFailed(e); } });
    return line;
  }
  /** Dış ses konuşamadı: bu oturumda modelin kendi sesine dön; susmuş olma. */
  lineFailed(e) {
    const name = LABELS[this.line?.engine.name] || "Seçilen ses", spare = this.spare;
    this.line = null; this.lineOff = true; this.spare = []; this.spareLen = 0;
    console.info("Canlı Mod dış sesi kullanılamadı:", e);
    if (this.ctx) for (const p of spare) this.play(p);
    this.emit({ type: "llm_notice", text: `${name} kullanılamadı (${e instanceof VoiceError ? e.message : e?.name || "hata"}); bu oturumda modelin kendi sesiyle konuşuyorum.` });
  }
  /** Ses ayarı değişti: konuşma kesilmeden yeni sesle sürer; modelin kendi sesi değiştiyse bağlantı yenilenir. */
  refreshVoice(voice = this.voice) {
    this.tone?.setMode(this.timbre?.() || "jarvis");
    if (!this.active) { this.voice = voice; return; }
    this.lineOff = false; const old = this.line; this.line = this.makeLine(); old?.close();
    if (voice !== this.voice) { this.voice = voice; if (!this.line) this.renew(); }
  }
  /** Bağlantıyı söz arasında yeniler: süren yanıt ve araç sonucu yarıda kalmasın. */
  async renew() {
    const ws = this.ws, end = performance.now() + 12000;
    while (this.ws === ws && this.active && performance.now() < end && !this.quiet()) await new Promise((r) => setTimeout(r, 200));
    if (this.ws === ws) { try { ws?.close(); } catch { /* */ } }
  }
  /** Söz arası: kimse konuşmuyor, araç ve onay yanıtı beklenmiyor. */
  quiet() { return this.state === "listening" && !this.running && !this.gate.isOpen() && !this.isPlaying() && !this.line?.busy && !this.asking?.() && performance.now() - this.lastUserAt > LATE_QUIET_MS; }
  /** Arka planda biten iş: söz arasında modele verilir, Jarvis kısaca söyler. n: { text, images } */
  async late(n) {
    this.lateNotes.push(n); if (this.lateBusy) return; this.lateBusy = true;
    try {
      while (this.lateNotes.length && this.active) {
        while (this.active && !this.quiet()) await new Promise((r) => setTimeout(r, 200));
        if (!this.active) break;
        const { text, images } = this.lateNotes[0];
        if (images?.[0]) this.send({ realtimeInput: { video: { data: images[0].data, mimeType: images[0].mime || "image/jpeg" } } });
        this.send({ realtimeInput: { text } }); this.lateNotes.shift();
        await new Promise((r) => setTimeout(r, 2000));      // sıradaki sonuç bu yanıtın üstüne binmesin
      }
    } finally { this.lateBusy = false; }
  }
  muted() { const n = performance.now(); return n >= (this.muteFrom || 0) && n < this.muteUntil; }
  /** "Beş dakika beni dinleme": yanıt bitince mikrofon yerine sessizlik gider; süre dolunca ya da yazınca açılır. */
  mute(ms, grace = 5000) {
    const n = performance.now(); this.muteFrom = ms > 0 ? n + grace : 0; this.muteUntil = ms > 0 ? n + grace + ms : 0; clearTimeout(this.muteT);
    if (ms > 0) this.muteT = setTimeout(() => { if (this.active) this.note("🎙 Mikrofon açık"); }, grace + ms);
    this.note(ms > 0 ? `🔇 Mikrofon ${String(Math.round(ms / 6000) / 10).replace(".", ",")} dakika kapalı; yazarsanız ya da süre dolunca açılır` : "🎙 Mikrofon açık");
  }
  /** Sunucuya göre yanıt bitti ama dış ses hâlâ konuşuyor mu? (o zaman sunucu "kesildi" demez) */
  lateVoice() { return !!(this.line && this.turnOver && (this.line.busy || this.sources.length)); }
  bargeLate() { this.cutAt = performance.now(); this.hush(); this.setState("listening"); }
  /** Yanıt bitti: dış sesin son cümlesi de çalınınca dinlemeye dön. */
  async idleSoon() {
    const turn = (this.turnNo = (this.turnNo || 0) + 1);
    while (this.ctx && (this.line?.busy || this.isPlaying())) await new Promise((r) => setTimeout(r, 120));
    if (turn !== this.turnNo || !this.turnOver) return;
    this.spare = []; this.spareLen = 0; if (this.state === "speaking") this.setState("listening");
  }
  hush() { this.line?.cancel(); this.spare = []; this.spareLen = 0; for (const s of this.sources) { try { s.stop(); } catch { /* */ } } this.sources = []; this.playAt = 0; this.outLevel = 0; }

  // ------------------------------------------------------------- görüntü
  /** Kamerayı aç/kapat ya da çevir (oturum sırasında da). Açıkken görüntü kaynağı kameradır. */
  async setCamera(on, facing = this.camera_.facing) {
    if (on) { await this.camera_.start(facing); this.watch.reset(performance.now()); }
    else this.camera_.stop();
    this.emit({ type: "live_camera", on: this.camOn, facing: this.camera_.facing, stream: this.camera_.stream, comment: this.camComment && !this.lookOnly, ask: !!this.lookOnly });
    if (this.active && this.ws?.readyState === 1) this.startVideo();
    return this.camOn;
  }
  flipCamera() { return this.setCamera(true, this.camera_.facing === "user" ? "environment" : "user"); }
  setCamComment(v) { this.camComment = !!v; this.emit({ type: "live_camera", on: this.camOn, facing: this.camera_.facing, stream: this.camera_.stream, comment: this.camComment && !this.lookOnly, ask: !!this.lookOnly }); }
  startVideo() {
    this.stopVideo();
    let last = "";
    const tick = async () => {
      if (this.ws?.readyState !== 1 || performance.now() < (this.holdVideo || 0)) return;
      try {
        let data;
        if (this.camOn) {
          const f = this.camera_.grab(768, 0.6);
          if (!f) return;
          data = f.data;
          // sahne değişti, siz sessizsiniz, Jarvis dinliyor → ara sıra kendiliğinden kısa yorum
          const now = performance.now(), idle = this.state === "listening" && !this.sources.length && !this.gate.guarded();
          const nudge = this.watch.check(f.thumb, { idle, lastUser: this.lastUserAt }) && this.camComment;
          if (camFrameDue({ now, talking: this.gate.isOpen(), acting: this.state === "acting", lastUser: this.lastUserAt, sentAt: this.camSentAt, moved: !this.camPrev || sceneDiff(this.camPrev, f.thumb) >= CAM_MOVED, nudge })) {
            this.send({ realtimeInput: { video: { data, mimeType: "image/jpeg" } } });
            this.camSentAt = now; this.camPrev = f.thumb;
          }
          if (nudge) { this.camNudges++; this.send({ realtimeInput: { text: CAM_NUDGE } }); }
          return;
        }
        if (this.pc) {
          data = b64(await this.pc.screenshot(1280));
          const sig = data.length + ":" + data.slice(2000, 2200);
          if (sig === last && Math.random() > 0.1) return;
          last = sig;
          this.emit({ type: "screen", data });
        } else return;
        this.send({ realtimeInput: { video: { data, mimeType: "image/jpeg" } } });
      } catch { /* kare atlandı */ }
    };
    this.videoTimer = setInterval(tick, 1000);
    tick();
  }
  stopVideo() { clearInterval(this.videoTimer); this.videoTimer = null; }

  // -------------------------------------------------------------- içerik
  onContent(sc) {
    // susturulan (gürültüye verilen) yanıt kesildiyse susturma da biter: gerçek söze verilen yanıt duyulmalı
    if (sc.interrupted) {
      // sözü kesen ses Jarvis konuşurken geldi: yazısı yankı denetiminde öyle sayılır
      if (this.sources.length || this.gate.guarded()) { this.cutAt = performance.now(); if (this.userText.trim()) this.userInGuard = true; }
      this.muteTurn = false; this.turnJunk = this.turnOk = false; this.turnOver = true; this.hush(); this.flushBot(true); this.setState("listening");
    }
    if (this.muteTurn && performance.now() - this.muteAt > MUTE_MAX_MS) this.muteTurn = this.resumeCut = false;
    const it = stripCtrl(sc.inputTranscription?.text);
    if (it) {
      if (this.sources.length || this.gate.guarded() || performance.now() - (this.cutAt || -1e9) < CUT_ECHO_MS) this.userInGuard = true;
      this.lastUserAt = performance.now();
      this.userText += it; this.emit({ type: "live_transcript", role: "user", text: it });
    }
    if (sc.modelTurn) {
      if (this.userText.trim()) this.flushUser();
      for (const p of sc.modelTurn.parts || []) {
        if (this.muteTurn) continue;   // gürültüden uydurulmuş söze verilen yanıt seslendirilmez
        if (hasCtrl(p.text)) this.turnJunk = true;
        if (p.inlineData && String(p.inlineData.mimeType).startsWith("audio/")) {
          this.turnOk = true; this.turnOver = false; const pcm = unb64(p.inlineData.data);
          if (!this.line) this.play(pcm); else if (this.spareLen < SPARE_MAX) { this.spare.push(pcm); this.spareLen += pcm.length; }
          if (this.state !== "acting") this.setState("speaking");
        }
        else if (stripCtrl(p.text).trim() && !p.thought) { const t = stripCtrl(p.text); this.turnOk = true; this.botText += t; this.emit({ type: "live_transcript", role: "assistant", text: t }); }
      }
    }
    if (hasCtrl(sc.outputTranscription?.text) && !this.muteTurn) this.turnJunk = true;
    const ot = stripCtrl(sc.outputTranscription?.text);
    if (ot.trim() && this.line && this.userText.trim()) this.flushUser();   // söz yankı/uydurma çıkarsa yanıtı dış sesle de söylenmesin
    if (ot.trim() && !this.muteTurn) this.turnOk = true;
    if (ot && !this.muteTurn) { this.botText += ot; if (this.line) { this.turnOver = false; this.line.push(ot); } this.emit({ type: "live_transcript", role: "assistant", text: ot }); }
    if (sc.generationComplete) this.line?.written();   // sunucu, sesin çalınması bitene kadar turnComplete yollamaz
    if (sc.turnComplete) {
      if (this.userText.trim()) this.flushUser();
      if (this.muteTurn) {
        this.muteTurn = false; this.botText = ""; this.setState("listening");
        if (this.resumeCut) { this.resumeCut = false; this.send({ realtimeInput: { text: RESUME_CUT } }); }   // yankı sözünü kesmişti: tamamlasın
      } else {
        this.line?.end();
        this.flushBot();
        if (this.turnJunk && !this.turnOk && !this.blankRetried) {
          console.info("Canlı Mod: yanıt yalnızca iç belirteçti, yeniden isteniyor");
          this.blankRetried = true; this.send({ realtimeInput: { text: BLANK_RETRY } });
        }
      }
      this.turnJunk = this.turnOk = false; this.turnOver = true;
      if (this.line) this.idleSoon();
    }
  }
  flushUser() {
    const t = this.userText.replace(/\s+/g, " ").trim(), guard = this.userInGuard;
    this.userText = ""; this.userInGuard = false;
    if (t && isEcho(t, [...this.botLog.recent(), this.botText], guard)) {
      // ses zaten Gemini'ye gitti: kendi sözüne vereceği yanıt seslendirilmez, kapı sıkılaşır
      console.info("Canlı Mod: kendi sesim yok sayıldı:", t);
      this.emit({ type: "live_drop", role: "user", text: t });
      this.gate.penalize(); saveCoupling(this.gate.coupling);
      this.muteTurn = true; this.muteAt = performance.now();
      this.resumeCut = performance.now() - (this.cutAt || -1e9) < CUT_ECHO_MS + 2000;
      return;
    }
    if (t && isHallucination(t)) { console.info("Canlı Mod: gürültüden uydurulmuş söz yok sayıldı:", t); this.emit({ type: "live_drop", role: "user", text: t }); this.muteTurn = true; this.muteAt = performance.now(); this.hush(); return; }
    if (t) { this.muteTurn = false; this.blankRetried = false; this.emit({ type: "user_message", text: t, source: "live" }); }
  }
  flushBot(cut = false) { const t = this.botText.replace(/\s+/g, " ").trim(); this.botText = ""; if (t) this.botLog.add(t); if (t) this.emit({ type: "assistant_message", text: t + (cut ? " …" : ""), final: true, provider: "gemini-live", model: this.usedModel }); }

  /** Bir aracı çalıştırır (onay gerekiyorsa sorar) ve ekrana bildirir. work: arka plan işi ({signal, note}). */
  async runTool(c, work = null) {
    this.emit({ type: "tool_start", id: c.id, name: c.name, args: c.args || {} });
    const t0 = performance.now();
    let text = "", ok = true, images = [], away = false;
    try {
      if (c.name === "end_live") { text = "Kapanıyor."; setTimeout(() => this.stop(), 3500); }
      else if (this.onPc(c.name)) { const r = await this.pc.callTool(c.name, c.args || {}); text = r.text; ok = r.ok !== false; images = r.images || []; if (r.job) { away = true; this.pcJob?.(r.job); } }
      else {
        const tool = this.tools.find((t) => t.name === c.name);
        if (!tool) throw new Error("araç yok: " + c.name);
        const reason = tool.confirm?.(c.args || {});
        if (reason && !(await this.confirm?.(`${c.name}: ${reason}`, JSON.stringify(c.args, null, 1)))) throw new Error("Kullanıcı bu işlemi ONAYLAMADI.");
        const r = await tool.run(c.args || {}, work ? { ...this.toolCtx, ...work } : this.toolCtx);
        text = typeof r === "string" ? r : r?.text || ""; images = r?.images || [];
      }
    } catch (e) { text = "HATA: " + (e.message || e); ok = false; }
    text = String(text);
    this.emit({ type: "tool_end", id: c.id, name: c.name, ok, result: text.slice(0, 4000), elapsed: +((performance.now() - t0) / 1000).toFixed(2) });
    return { text, ok, images, away };      // away: iş PC'de arka plana geçti, sonucu PC yollayacak
  }
  onPc(name) { return !!this.pcTools?.has(name) && !this.tools.some((t) => t.own && t.name === name); }
  async runTools(calls) {
    this.setState("acting"); this.running++;
    const late = (j) => this.lateJob(j), out = [];
    const one = async (c, i) => {
      const r = await this.jobs.run(titleOf(c.name, c.args), c.name, (work) => this.runTool(c, work), { asking: () => !!this.asking?.(), late, ...(this.onPc(c.name) ? { wait: PC_WAIT_MS } : {}) });
      // sunucu bu çağrıdan vazgeçti (kullanıcı araya girdi): uzun işin sonucu kaybolmasın, sonra söylensin
      if (this.dropped.delete(c.id)) { if (isSlow(c.name) && !r.job.background && !r.away) late(r.job); return; }
      if (r.images?.[0]) this.send({ realtimeInput: { video: { data: r.images[0].data, mimeType: r.images[0].mime || "image/jpeg" } } });
      const text = String(r.text || ""); out[i] = { id: c.id, name: c.name, response: r.ok !== false ? { result: text.slice(0, 9000) } : { error: text.slice(0, 3000) } };
    };
    try {
      const slow = calls.map((c, i) => (isSlow(c.name) ? one(c, i) : null));   // uzun işler yan yana, ekran adımları sırayla
      for (const [i, c] of calls.entries()) if (!slow[i]) await one(c, i);
      await Promise.all(slow);
    } finally { this.running--; }
    const responses = out.filter(Boolean);
    if (responses.length) this.send({ toolResponse: { functionResponses: responses } });
    if (this.state === "acting" && !this.running) this.setState("listening");
  }
  /** Bu oturumda başlayan iş bitti: konuşma açıksa burada, kapandıysa sohbette söylenir. */
  lateJob(j) { if (this.active && !this.stopping) this.late({ text: finishedText(j), images: j.result?.images, job: j }); else this.jobs.deliver?.(j); }

  cleanup() {
    saveCoupling(this.gate.coupling);
    this.stopVideo(); this.hush(); this.line?.close(); this.line = null;
    clearInterval(this.audioTimer); this.audioTimer = null; clearTimeout(this.muteT); this.muteUntil = 0;
    for (const n of this.lateNotes.splice(0)) if (n.job) this.jobs.deliver?.(n.job);   // söylenemeden kapandı: sohbete yazılsın
    if (this.onVisible) document.removeEventListener("visibilitychange", this.onVisible);
    if (this.tapHandler) document.removeEventListener("pointerdown", this.tapHandler, true);
    if (this.ctx) this.ctx.onstatechange = null;
    try { this.src?.disconnect(); } catch { /* */ }
    try { this.node?.disconnect(); } catch { /* */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    const hadCam = this.camOn;
    this.camera_.stop();
    if (hadCam) this.emit({ type: "live_camera", on: false });
    try { this.ctx?.close(); } catch { /* */ }
    this.ctx = this.stream = this.node = this.src = this.outBus = this.outMeter = this.tone = null;
    if (this.state !== "off") this.setState("off");
  }
}
