// Cihaz üzerinde ses: konuşma tanıma (Web Speech API) + seslendirme (speechSynthesis), cümle cümle.
import { isEcho, SpokenLog } from "./echo.js";

export class DeviceVoice {
  constructor({ lang = "tr-TR", onState = () => {}, onText = () => {}, onPartial = () => {}, onQuiet = () => {} } = {}) {
    this.lang = lang; this.onState = onState; this.onText = onText; this.onPartial = onPartial; this.onQuiet = onQuiet;   // onQuiet: Jarvis sustu
    this.rec = null; this.listening = false; this.buf = ""; this.queue = []; this.speaking = false;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.sttAvailable = !!SR;
    this.ttsAvailable = "speechSynthesis" in window;
    this.SR = SR;
    this.spoken = new SpokenLog(); this.lastSpeech = 0;
    if (this.ttsAvailable) speechSynthesis.onvoiceschanged = () => (this._voice = null);
  }

  /** auto: Jarvis yanıtını bitirince kendiliğinden dinleme (izin yoksa sessizce vazgeçer). */
  listen({ auto = false } = {}) {
    if (!this.SR) { if (!auto) this.onState("unsupported"); return false; }
    if (this.listening) { if (!auto) this.rec?.stop(); return true; }
    const wasSpeaking = this.ttsAvailable && (speechSynthesis.speaking || Date.now() - this.lastSpeech < 900);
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
  static clean(t) {
    return String(t).replace(/```[\s\S]*?```/g, " (kod ekranda) ").replace(/`([^`]+)`/g, "$1").replace(/[*_#>|]/g, " ")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/https?:\/\/\S+/g, "bağlantı").replace(/\s+/g, " ").trim();
  }
  /** Akan metni biriktirip tamamlanan cümleleri seslendirir. */
  feed(delta) {
    this.buf += delta;
    const parts = this.buf.split(/(?<=[.!?…:])\s+|\n{2,}/);
    if (parts.length > 1) { this.buf = parts.pop(); parts.forEach((p) => this.say(p)); }
  }
  flush(fullText) {
    if (fullText != null && !this.spokeAny) this.say(fullText);
    else if (this.buf.trim()) this.say(this.buf);
    this.buf = ""; this.spokeAny = false;
  }
  say(text) {
    if (!this.ttsAvailable) return;
    const t = DeviceVoice.clean(text);
    if (!t) return;
    this.spokeAny = true;
    this.spoken.add(t);
    const u = new SpeechSynthesisUtterance(t);
    u.lang = this.lang; if (this.voice) u.voice = this.voice; u.rate = 1.05;
    u.onstart = () => { this.speaking = true; this.onState("speaking"); };
    u.onend = u.onerror = () => { this.lastSpeech = Date.now(); if (!speechSynthesis.speaking && !speechSynthesis.pending) { this.speaking = false; this.onState("idle"); this.onQuiet(); } };
    speechSynthesis.speak(u);
  }
  cancelSpeech() { this.buf = ""; this.spokeAny = false; if (this.ttsAvailable) speechSynthesis.cancel(); this.speaking = false; }
}
