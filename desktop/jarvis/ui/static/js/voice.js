// Cihaz üzerinde ses: konuşma tanıma (Web Speech API) + seslendirme, cümle cümle.
// Seslendirme sırası ayarlardan gelir (voices.js → order): Cartesia/Fish Audio → PC'nin sesi → cihazın kendi sesi.
import { isEcho, SpokenLog } from "./echo.js";
import { audio } from "./sfx.js";
import { Chunker, PcmPlayer, speakable, Talker } from "./voices.js";

export class DeviceVoice {
  constructor({ lang = "tr-TR", onState = () => {}, onText = () => {}, onPartial = () => {}, onQuiet = () => {}, engines = () => [], timbre = () => "jarvis", rate = () => 1, notice = () => {} } = {}) {
    this.lang = lang; this.onState = onState; this.onText = onText; this.onPartial = onPartial; this.onQuiet = onQuiet;   // onQuiet: Jarvis sustu
    this.engines = engines; this.rate = rate; this.utter = new Set(); this.chunks = new Chunker();
    this.player = new PcmPlayer(audio, timbre);
    this.talker = new Talker({ engines, player: this.player, device: (t) => this.native(t), state: (on) => this.talking(on), notice });
    this.rec = null; this.listening = false; this.speaking = false;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.sttAvailable = !!SR;
    this.ttsAvailable = "speechSynthesis" in window;
    this.SR = SR;
    this.spoken = new SpokenLog(); this.lastSpeech = 0;
    if (this.ttsAvailable) speechSynthesis.onvoiceschanged = () => (this._voice = null);
  }

  /** iPhone cihaz sesini ancak bir dokunuşta açar: ilk dokunuşta duyulmayan bir söz söylenir, sonra Jarvis kendiliğinden de konuşabilir. */
  prime() { if (this.primed) return; this.primed = true; audio()?.resume?.()?.catch?.(() => {}); if (!this.ttsAvailable || speechSynthesis.speaking) return; const u = new SpeechSynthesisUtterance(" "); u.volume = 0; u.lang = this.lang; speechSynthesis.speak(u); }
  /** auto: Jarvis yanıtını bitirince kendiliğinden dinleme (izin yoksa sessizce vazgeçer). */
  listen({ auto = false } = {}) {
    if (!this.SR) { if (!auto) this.onState("unsupported"); return false; }
    if (this.listening) { if (!auto) this.rec?.stop(); return true; }
    const wasSpeaking = this.talker.busy || (this.ttsAvailable && speechSynthesis.speaking) || Date.now() - this.lastSpeech < 900;
    this.cancelSpeech();
    const rec = new this.SR();
    rec.lang = this.lang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
      }
      this.onPartial(finalText + interim);
    };
    rec.onerror = (e) => { if (e.error === "not-allowed" && !auto) this.onState("denied"); };
    rec.onend = () => {
      this.listening = false; this.rec = null; this.onState("idle");
      const t = finalText.trim();
      // Jarvis'in hoparlörden kalan sesi tanındıysa (kendi sözü) yok say
      if (t && isEcho(t, this.spoken.recent(), wasSpeaking)) { this.onPartial(""); return; }
      if (t) this.onText(t);
    };
    try { rec.start(); } catch { return false; }
    this.rec = rec; this.listening = true; this.onState("listening");
    return true;
  }
  stopListening() { this.rec?.stop(); }

  get voice() {
    if (this._voice !== undefined && this._voice !== null) return this._voice;
    const vs = speechSynthesis.getVoices();
    const base = this.lang.split("-")[0];
    this._voice = vs.find((v) => v.lang === this.lang && /enhanced|premium|neural|yelda|cem/i.test(v.name)) ||
      vs.find((v) => v.lang === this.lang) || vs.find((v) => v.lang.startsWith(base)) || null;
    return this._voice;
  }
  /** Akan metni biriktirip tamamlanan cümleleri seslendirir (dış seste ilk söz virgülde başlar: daha çabuk). */
  feed(delta) {
    this.chunks.firstMin = this.engines().length ? 24 : Infinity;
    for (const p of this.chunks.push(delta)) this.say(p);
  }
  flush(fullText) {
    const rest = this.chunks.flush();
    if (fullText != null && !this.spokeAny) this.sayAll(fullText); else if (rest) this.say(rest);
    this.spokeAny = false;
  }
  /** Uzun metni cümle cümle söyler. */
  sayAll(text) { const c = new Chunker(Infinity); for (const p of [...c.push(speakable(text)), c.flush()]) if (p) this.say(p); }
  say(text) {
    const t = speakable(text);
    if (!t) return;
    const ext = this.engines().length > 0;
    if (!ext && !this.ttsAvailable) return;
    this.spokeAny = true;
    this.spoken.add(t);
    if (ext || this.talker.busy) this.talker.say(t); else this.native(t, true);
  }
  /** Cihazın kendi sesi (speechSynthesis). lone: sırayı Talker değil tarayıcı tutuyor. Söz bitince çözülür. */
  native(t, lone = false) {
    return new Promise((ok) => {
      if (!this.ttsAvailable) return ok();
      const u = new SpeechSynthesisUtterance(t), guard = lone ? 0 : setTimeout(() => end(), 3000 + t.length * 140);   // iOS bazen "bitti" demez
      const end = () => {
        clearTimeout(guard); this.utter.delete(u); ok(); if (!lone) return;
        this.lastSpeech = Date.now(); if (!speechSynthesis.speaking && !speechSynthesis.pending) { this.speaking = false; this.onState("idle"); this.onQuiet(); }
      };
      u.lang = this.lang; if (this.voice) u.voice = this.voice; u.rate = Math.round(105 * (this.rate() || 1)) / 100;
      u.onstart = () => { this.speaking = true; this.onState("speaking"); };
      u.onend = u.onerror = end; this.utter.add(u);   // başvuru tutulmazsa tarayıcı "bitti" olayını kaybedebilir
      speechSynthesis.speak(u);
    });
  }
  /** Dış sesle (Cartesia, Fish, PC) konuşma başladı/bitti. */
  talking(on) {
    if (on) { this.speaking = true; this.onState("speaking"); return; }
    this.speaking = false; this.lastSpeech = Date.now(); this.onState("idle"); if (!this.cutting) this.onQuiet();
  }
  /** Jarvis şu an konuşuyor mu, sesi ne kadar yüksek? (küre ve ses dalgası buna göre oynar) */
  get level() { return this.talker.busy ? this.player.level : 0; }
  cancelSpeech() {
    this.chunks.flush(); this.spokeAny = false; this.cutting = true;
    try { this.talker.stop(); if (this.ttsAvailable) speechSynthesis.cancel(); } finally { this.cutting = false; }
    this.speaking = false;
  }
  /** Ses ayarı değişti: sıradaki cümle yeni sesle söylenir. */
  changed() { this._voice = null; this.talker.reset(); }
  /** Seçmeden önce dinletir: bir motorla tek cümle. */
  async preview(engine, text) {
    this.cancelSpeech();
    if (!engine) return this.native(speakable(text));
    if (!await this.player.wake()) throw new Error("Ses çıkışı açılamadı; ekrana bir kez dokunup yeniden deneyin.");
    const gen = (this.trial = (this.trial || 0) + 1);
    await engine.stream(speakable(text), (p) => { if (gen === this.trial) this.player.feed(p); });
  }
}
