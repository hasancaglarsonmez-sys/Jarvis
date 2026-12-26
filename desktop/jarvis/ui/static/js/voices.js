// Telefonun/tarayıcının ses motorları: Cartesia ve Fish Audio (hesaptaki klon sesler), PC'nin sesi, cihazın sesi.
// PC eşi: jarvis/voice/engines.py + tts.py — aynı istekler, aynı alanlar, aynı söz bölme kuralları.
//  - stream(metin, feed, signal): metni 24 kHz PCM16 sese çevirir, parça parça verir
//  - turn(feed, fail, done): yazıyı akarken seslendirir (Cartesia; Canlı Mod'da en az gecikme)
//  - voices({own, q}): ses listesi; own → yalnız hesaptaki sesler
import { SR, timbreNode } from "./timbre.js";

/** Adresler (testler yerel taklit sunucuyu gösterir). */
export const HOSTS = { cartesia: "https://api.cartesia.ai", cartesiaWs: "wss://api.cartesia.ai", fish: "https://api.fish.audio" };
export const CARTESIA_VERSION = "2026-08-14";
export const CARTESIA_MODELS = ["sonic-3.6", "sonic-3.5", "sonic-latest"], FISH_MODELS = ["s3-pro", "s2.1-pro", "s2-pro", "s1"];
export const LABELS = { auto: "Otomatik", device: "Cihazın sesi", pc: "PC'deki ses", edge: "Microsoft (Edge)", sapi: "Windows sesi", cartesia: "Cartesia", fish: "Fish Audio", model: "Modelin kendi sesi", none: "Sessiz" };
const AHEAD_S = 14;            // çalınandan en çok bu kadar ileriye ses hazırla (araya girilirse kredi boşa gitmesin)
const FIRST_MS = 6000;         // ilk ses bu sürede gelmezse sıradaki sese geçilir

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const unb64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const uid = () => (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));
const clamp = (v, a, b, d = 1) => { v = Number(v); return Number.isFinite(v) && v ? Math.max(a, Math.min(b, v)) : d; };
const r2 = (v) => Math.round(v * 100) / 100;

/** Kullanıcıya gösterilebilir seslendirme hatası. auth: anahtar/kredi sorunu (yeniden denemek boş). */
export class VoiceError extends Error { constructor(msg, auth = false) { super(msg); this.name = "VoiceError"; this.auth = auth; } }
const aborted = () => Object.assign(new Error("iptal"), { name: "AbortError" });

function httpError(engine, status, body = "") {
  const n = LABELS[engine];
  if (status === 401 || status === 403) return new VoiceError(`${n} API anahtarı kabul edilmedi`, true);
  if (status === 402) return new VoiceError(`${n} hesabında kredi kalmamış`, true);
  if (status === 429) return new VoiceError(`${n} şu an çok yoğun ya da sınırınız doldu`);
  if (status === 404) return new VoiceError(`${n}: seçilen ses ya da model bulunamadı`, true);
  return new VoiceError(`${n} hata verdi (HTTP ${status}) ${String(body).replace(/\s+/g, " ").slice(0, 180)}`.trim());
}

const EN = new Set("the is are you your and of to in sir i it that this for with have has was on be at all will not we my a an".split(" "));
/** Metnin dili: "tr" ya da "en" (emin değilse varsayılan). */
export function guessLang(text, def = "tr") {
  if (/[çğışöüÇĞİŞÖÜ]/.test(text)) return "tr";
  const w = String(text).toLowerCase().match(/[a-z']+/g) || [];
  if (w.length >= 3 && w.filter((x) => EN.has(x)).length / w.length >= 0.28) return "en";
  return ["tr", "en", "de", "fr", "es", "it"].includes(def) ? def : "tr";
}

const item = (engine, id, name, lang = "", gender = "", o = {}) => ({ engine, id, name, lang, gender, own: !!o.own, desc: String(o.desc || "").slice(0, 160) });
const sexOf = (g) => String(g || "").replace("feminine", "female").replace("masculine", "male");

// ------------------------------------------------------------------ Cartesia
export class Cartesia {
  constructor({ key = "", voice = "", model = "", speed = 1, volume = 1, emotion = "", lang = "tr" } = {}) {
    this.name = "cartesia"; this.key = key; this.voice = voice; this.model = model || CARTESIA_MODELS[0];
    this.speed = clamp(speed, 0.6, 1.5); this.volume = clamp(volume, 0.5, 2); this.emotion = emotion; this.lang = lang || "tr";
    this.ws = null; this.opening = null; this.ctx = new Map();
  }
  need() {
    if (!this.key) throw new VoiceError("Cartesia API anahtarı girilmemiş (Ayarlar → Ses)", true);
    if (!this.voice) throw new VoiceError("Cartesia için bir ses seçilmemiş (Ayarlar → Ses)", true);
  }
  request(text, lang = "") {
    const gen = {};
    if (Math.abs(this.speed - 1) > 0.01) gen.speed = r2(this.speed);
    if (Math.abs(this.volume - 1) > 0.01) gen.volume = r2(this.volume);
    if (this.emotion) gen.emotion = this.emotion;
    return { model_id: this.model, transcript: text, voice: { id: this.voice }, language: lang || guessLang(text, this.lang),
      output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: SR }, ...(Object.keys(gen).length ? { generation_config: gen } : {}) };
  }
  /** Tek bağlantı, çok bağlam: cümleler arasında açık kalır. */
  connect() {
    if (this.ws?.readyState === 1) return Promise.resolve(this.ws);
    return (this.opening ||= new Promise((ok, no) => {
      try { this.need(); } catch (e) { no(e); return; }
      const ws = new WebSocket(`${HOSTS.cartesiaWs}/tts/websocket?cartesia_version=${CARTESIA_VERSION}&api_key=${encodeURIComponent(this.key)}`);
      const t = setTimeout(() => { try { ws.close(); } catch { /* */ } no(new VoiceError("Cartesia'ya bağlanılamadı (zaman aşımı)")); }, 6000);
      let open = false;
      ws.onopen = () => { open = true; clearTimeout(t); this.ws = ws; ok(ws); };
      ws.onmessage = (m) => { let j; try { j = JSON.parse(m.data); } catch { return; } this.ctx.get(String(j.context_id || ""))?.(j); };
      ws.onclose = () => {
        clearTimeout(t); if (this.ws === ws) this.ws = null;
        if (!open) this.reason().then(no);   // tarayıcı el sıkışma hatasının nedenini vermez: REST ile sor
        else for (const cb of [...this.ctx.values()]) cb({ type: "closed" });
      };
      ws.onerror = () => { /* onclose */ };
    }).finally(() => { this.opening = null; }));
  }
  async reason() {
    try { await this.voices({ own: true, limit: 1 }); } catch (e) { if (e instanceof VoiceError && e.auth) return e; }
    return new VoiceError("Cartesia'ya bağlanılamadı");
  }
  warm() { return this.connect(); }
  async send(o) { (await this.connect()).send(JSON.stringify(o)); }
  /** Bağlantı açıksa gönderir, değilse boş verir (iptal gibi kaybolması zararsız istekler). */
  post(o) { try { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); } catch { /* */ } }
  error(m) {
    const text = String(m.message || m.error || m.title || "bilinmeyen hata"), code = +m.status_code || 0;
    return [401, 402, 403, 404, 429].includes(code) ? httpError("cartesia", code, text) : new VoiceError("Cartesia: " + text.slice(0, 200));
  }
  async stream(text, feed, signal) {
    this.need(); await this.connect();
    if (signal?.aborted) throw aborted();
    const id = uid();
    await new Promise((ok, no) => {
      let t = null;
      const end = (e) => { clearTimeout(t); this.ctx.delete(id); signal?.removeEventListener("abort", stop); e ? no(e) : ok(); };
      const watch = (ms) => { clearTimeout(t); t = setTimeout(() => end(new VoiceError("Cartesia yanıt vermedi")), ms); };
      const stop = () => { this.post({ context_id: id, cancel: true }); end(aborted()); };   // kalanını üretmesin (kredi harcamasın)
      signal?.addEventListener("abort", stop);
      this.ctx.set(id, (m) => {
        watch(20000);
        if (m.type === "chunk" && m.data) feed(unb64(m.data));
        if (m.type === "done" || (m.type === "chunk" && m.done)) end();
        else if (m.type === "error") end(this.error(m));
        else if (m.type === "closed") end(new VoiceError("Cartesia bağlantısı koptu"));
      });
      watch(12000);
      this.send({ ...this.request(text), context_id: id, continue: false }).catch(end);
    });
  }
  /** Bir yanıtı akan yazıdan seslendirir: aynı bağlama parça parça yazı gider, ses sırayla gelir. */
  turn(feed, fail = () => {}, done = () => {}) {
    const id = uid(); let lang = "", closed = false, ended = false, sent = false, t = null, chain = Promise.resolve();
    const finish = (e = null) => { if (closed) return; closed = true; clearTimeout(t); this.ctx.delete(id); if (e) fail(e); done(); };
    const watch = () => { clearTimeout(t); t = setTimeout(() => { if (ended) finish(); }, 15000); };
    const on = (m) => {
      if (closed) return; watch();
      if (m.type === "chunk" && m.data) feed(unb64(m.data));
      if (m.type === "done" || (m.type === "chunk" && m.done)) finish();
      else if (m.type === "error") finish(this.error(m));
      else if (m.type === "closed") finish(new VoiceError("Cartesia bağlantısı koptu"));
    };
    const step = (fn) => { chain = chain.then(async () => { if (!closed) await fn(); }).catch((e) => finish(e instanceof VoiceError ? e : new VoiceError("Cartesia: " + (e?.name || "hata")))); };
    return {
      say: (text) => {
        text = String(text).trim(); if (closed || ended || !text) return;
        lang ||= guessLang(text, this.lang);
        step(async () => { await this.connect(); this.ctx.set(id, on); sent = true; watch(); await this.send({ ...this.request(text + " ", lang), context_id: id, continue: true, max_buffer_delay_ms: 0 }); });
      },
      end: () => { if (ended || closed) return; ended = true; step(async () => { if (!sent) return finish(); watch(); await this.send({ ...this.request("", lang), context_id: id, continue: false }); }); },
      cancel: () => { if (closed) return; const s = sent; finish(); if (s) this.post({ context_id: id, cancel: true }); },
    };
  }
  async voices({ own = false, q = "", lang = "", limit = 100 } = {}) {
    if (!this.key) throw new VoiceError("Önce Cartesia API anahtarını girin", true);
    const out = []; let after = "";
    for (let page = 0; page < (own && limit >= 100 ? 3 : 1); page++) {
      const p = new URLSearchParams({ limit: String(limit) }); if (own) p.set("is_owner", "true"); if (q) p.set("q", q); if (after) p.set("starting_after", after);
      const r = await get(`${HOSTS.cartesia}/voices?${p}`, { "X-API-Key": this.key, "Cartesia-Version": CARTESIA_VERSION }, "cartesia");
      const rows = (Array.isArray(r) ? r : r.data || []).filter((v) => v?.id);
      for (const v of rows) out.push(item("cartesia", String(v.id), String(v.name || v.id), String(v.language || ""), sexOf(v.gender), { own: v.is_owner, desc: v.tagline || v.description }));
      if (!r.has_more || !rows.length) break;
      after = String(rows.at(-1).id);
    }
    return lang && !own ? out.filter((v) => !v.lang || v.lang.toLowerCase().startsWith(lang.toLowerCase())) : out;
  }
  close() { const ws = this.ws; this.ws = null; try { ws?.close(); } catch { /* */ } }
}

async function get(url, headers, engine) {
  let r;
  try { r = await fetch(url, { headers }); }
  catch { throw new VoiceError(`${LABELS[engine]} hesabına bu tarayıcıdan ulaşılamadı`); }
  if (!r.ok) throw httpError(engine, r.status, await r.text().catch(() => ""));
  return r.json();
}

/** Akan yanıtı 16 bit örneklere bölünmeden verir (parça örneğin ortasından kesilebilir). */
async function pull(body, feed) {
  const rd = body.getReader(); let odd = null;
  for (;;) {
    const { done, value } = await rd.read(); if (done) return;
    let b = value;
    if (odd) { const j = new Uint8Array(odd.length + b.length); j.set(odd); j.set(b, odd.length); b = j; odd = null; }
    if (b.length % 2) { odd = b.slice(-1); b = b.subarray(0, -1); }
    if (b.length) feed(b);
  }
}

/** POST → akan PCM. İlk ses FIRST_MS içinde gelmezse vazgeçer. retry(durum) true dönerse çağıran yeniden dener. */
async function speak(engine, url, headers, body, feed, signal, first = FIRST_MS) {
  if (signal?.aborted) throw aborted();
  const c = new AbortController(), stop = () => c.abort(); let late = false;
  signal?.addEventListener("abort", stop);
  const t = setTimeout(() => { late = true; c.abort(); }, first);
  try {
    let r;
    try { r = await fetch(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: c.signal }); }
    catch (e) { if (signal?.aborted) throw aborted(); throw new VoiceError(late ? `${LABELS[engine]} yanıt vermedi` : `${LABELS[engine]}: bağlanılamadı`); }
    if (!r.ok) {
      const text = await r.text().catch(() => "");
      if (engine !== "pc") throw Object.assign(httpError(engine, r.status, text), { status: r.status });
      let why = ""; try { why = JSON.parse(text).detail || ""; } catch { /* eski sürüm */ }
      throw new VoiceError(r.status === 404 ? "PC'deki Jarvis sürümü bu özelliği tanımıyor (güncelleyin)" : why || `PC'deki ses kullanılamadı (HTTP ${r.status})`, r.status === 404 || /anahtar|kredi/.test(why));
    }
    try { await pull(r.body, (b) => { clearTimeout(t); feed(b); }); }
    catch (e) { if (signal?.aborted) throw aborted(); throw e instanceof VoiceError ? e : new VoiceError(late ? `${LABELS[engine]} yanıt vermedi` : `${LABELS[engine]}: bağlantı yarıda koptu`); }
  } finally { clearTimeout(t); signal?.removeEventListener("abort", stop); }
}

// ------------------------------------------------------------------ Fish Audio
export class Fish {
  constructor({ key = "", voice = "", model = "", speed = 1, latency = "balanced", lang = "tr" } = {}) {
    this.name = "fish"; this.key = key; this.voice = voice; this.model = model || FISH_MODELS[0];
    this.speed = clamp(speed, 0.5, 2); this.latency = ["normal", "balanced", "low"].includes(latency) ? latency : "balanced"; this.lang = lang || "tr"; this.plain = false;
  }
  request(text) {
    const o = { text, format: "pcm", sample_rate: SR, latency: this.latency, normalize: true };
    if (this.voice) o.reference_id = this.voice;
    if (this.plain) return o;   // sunucu ek alanları kabul etmedi: sade istek
    o.chunk_length = 200; o.language = guessLang(text, this.lang);
    if (Math.abs(this.speed - 1) > 0.01) o.prosody = { speed: r2(this.speed) };
    return o;
  }
  async stream(text, feed, signal) {
    if (!this.key) throw new VoiceError("Fish Audio API anahtarı girilmemiş (Ayarlar → Ses)", true);
    const go = () => speak("fish", HOSTS.fish + "/v1/tts", { Authorization: "Bearer " + this.key, model: this.model }, this.request(text), feed, signal);
    try { await go(); }
    catch (e) { if ((e.status !== 400 && e.status !== 422) || this.plain) throw e; this.plain = true; await go(); }
  }
  async voices({ own = false, q = "", lang = "", limit = 100 } = {}) {
    if (!this.key) throw new VoiceError("Önce Fish Audio API anahtarını girin", true);
    const p = new URLSearchParams({ page_size: String(limit), page_number: "1", sort_by: own ? "created_at" : "task_count" });
    if (own) p.set("self", "true"); if (q) p.set("title", q); if (lang && !own) p.set("language", lang);
    const r = await get(`${HOSTS.fish}/model?${p}`, { Authorization: "Bearer " + this.key }, "fish");
    return (r.items || []).filter((m) => m?._id).map((m) => item("fish", String(m._id), String(m.title || m._id), (m.languages || [])[0] || "", (m.tags || []).find((t) => /^(fe)?male$/.test(t)) || "", { own, desc: m.description }));
  }
  warm() { return Promise.resolve(); }
  close() { /* bağlantı tutulmaz */ }
}

// ------------------------------------------------------------------ PC'nin sesi
/** PC'deki ses motoruyla konuşur (anahtar PC'de kalır). engine boşsa PC'de seçili ses. */
export class PcVoice {
  constructor(pc, engine = "", voice = "") { this.name = "pc"; this.pc = pc; this.engine = engine; this.voice = voice; }
  stream(text, feed, signal) { return speak("pc", this.pc.url("/api/voice/synth"), this.pc.headers(), { text, ...(this.engine ? { engine: this.engine } : {}), ...(this.voice ? { voice: this.voice } : {}) }, feed, signal); }
  async voices({ own = false, q = "", lang = "" } = {}) {
    try { return (await this.pc.api(`/api/voice/voices?${new URLSearchParams({ engine: this.engine, own: String(own), q, lang })}`, { timeout: 25000 })).voices || []; }
    catch (e) { const m = /"detail":\s*"([^"]+)"/.exec(e.message || ""); throw new VoiceError(m?.[1] || "PC'den ses listesi alınamadı"); }
  }
  warm() { return Promise.resolve(); }
  close() { /* */ }
}

// ---------------------------------------------------------------- motor seçimi
/** Bu cihazda motor kullanılmaya hazır mı (anahtar ve ses var mı)? */
export const ready = (v, name) => (name === "cartesia" ? !!(v?.cartesia?.apiKey && v.cartesia.voiceId) : name === "fish" ? !!v?.fish?.apiKey : false);
const pool = new Map();
/** Ayarlardan motor kurar: "cartesia", "fish", "pc" (PC'de seçili ses), "pc:edge"… Aynı ayarla aynı bağlantı kullanılır. */
export function makeEngine(id, v, pc = null) {
  const [name, sub = ""] = id.split(":"), lang = String(v?.lang || "tr").split("-")[0], c = v?.[name] || {};
  if (name === "pc") return pc ? new PcVoice(pc, sub) : null;
  const sig = JSON.stringify([c, lang]), old = pool.get(name);
  if (old?.sig === sig) return old.eng;
  old?.eng.close();
  const opt = { key: String(c.apiKey || "").trim(), voice: String(c.voiceId || "").trim(), model: c.model, speed: c.speed, volume: c.volume, emotion: c.emotion, latency: c.latency, lang };
  const eng = name === "cartesia" ? new Cartesia(opt) : name === "fish" ? new Fish(opt) : null;
  if (eng) pool.set(name, { sig, eng });
  return eng;
}
/** Konuşmak için denenecek motorlar, sırayla. Boşsa cihazın kendi sesi. pc: {ready:[…]} (PC bağlıysa). */
export function order(v, pc = null) {
  const want = v?.engine || "auto", own = ["cartesia", "fish"].filter((n) => ready(v, n)), has = (n) => !!pc?.ready?.includes(n);
  if (want === "device") return [];
  if (want === "auto") return [...own.slice(0, 1), ...(pc ? ["pc"] : [])];
  if (want === "pc") return pc ? ["pc"] : [];
  if (want === "edge" || want === "sapi") return pc ? ["pc:" + want] : [];
  return [...(own.includes(want) ? [want] : []), ...(has(want) ? ["pc:" + want] : []), ...(pc ? ["pc:edge"] : [])];
}
/** Canlı Mod'da konuşacak ses; "" = modelin kendi sesi. auto: klon ses seçilmişse Canlı Mod da onunla konuşur. */
export function liveEngine(v, live = "auto", pc = null) {
  const best = (n) => (ready(v, n) ? n : pc?.ready?.includes(n) ? "pc:" + n : "");
  if (live === "model") return "";
  if (live !== "auto") return live === "pc" ? (pc ? "pc" : "") : live === "edge" || live === "sapi" ? (pc ? "pc:" + live : "") : best(live);
  const e = v?.engine || "auto";
  if (e === "cartesia" || e === "fish") return best(e);
  if (e !== "auto" && e !== "pc") return "";
  const own = e === "auto" ? ["cartesia", "fish"].find((n) => ready(v, n)) : "";
  return own || (["cartesia", "fish"].includes(pc?.engine) ? "pc" : "");
}

// ------------------------------------------------------------ söz bölme
const END = /[.!?…]+["'”’)\]]*\s+|\n+/g, CLAUSE = /[,;:—–]\s+/g;
// nokta cümle sonu değil: "3. madde", "Dr. Kaya", "vb. şeyler"
const NOT_END = /(?:^|\s)(?:\d+|dr|prof|doç|av|sn|no|örn|vb|vs|bkz|yy|mr|mrs|ms|st)\.\s*$/iu;
/** Akan yazıyı söylenecek parçalara böler: ilk parça kısa (ses çabuk başlasın), sonrası cümle cümle. */
export class Chunker {
  constructor(firstMin = 24, max = 240) { this.firstMin = firstMin; this.max = max; this.buf = ""; this.count = 0; }
  push(delta) {
    this.buf += delta; const out = [];
    for (let c; (c = this.cut()); ) { const p = this.buf.slice(0, c).trim(); this.buf = this.buf.slice(c); if (p) { out.push(p); this.count++; } }
    return out;
  }
  cut() {
    for (const m of this.buf.matchAll(END)) { const e = m.index + m[0].length; if (m.index > 0 && !NOT_END.test(this.buf.slice(0, e))) return e; }
    if (!this.count) for (const m of this.buf.matchAll(CLAUSE)) if (m.index >= this.firstMin) return m.index + m[0].length;
    if (this.buf.length > this.max) { const i = this.buf.lastIndexOf(" ", this.max - 1); return i >= 60 ? i + 1 : this.max; }
    return 0;
  }
  /** Tampondaki yazı bitmiş bir cümleyse (ardından boşluk gelmemiş olsa da) onu alır. */
  sentence() { const t = this.buf.trimEnd(); if (!/[.!?…]["'”’)\]]*$/.test(t) || NOT_END.test(t)) return ""; this.buf = ""; this.count++; return t.trim(); }
  flush() { const p = this.buf.trim(); this.buf = ""; this.count = 0; return p; }
}
/** Markdown/kod içeren metni seslendirmeye uygun hale getirir. */
export function speakable(text) {
  const code = /```[\s\S]*?```/.test(text);
  const t = String(text).replace(/```[\s\S]*?```/g, " ").replace(/https?:\/\/\S+/g, "bağlantı").replace(/^\s*[-*•]\s+/gm, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_#>`|]+/g, "").replace(/\s+/g, " ").trim();
  return code && t.length < 8 ? "Kodu ekranda gösterdim." : t;
}

// ------------------------------------------------------------ Canlı Mod
/** Canlı Mod'da dış ses: modelin yazısını akarken seçilen motorla söyler (PC eşi: tts.LiveVoice).
 *  push(yazı) → end() · cancel() (araya girildi). Motor hata verirse fail(hata) bir kez çağrılır. */
export class VoiceLine {
  constructor({ engine, feed, fail = () => {}, first = () => {}, quiet = 300 }) {
    Object.assign(this, { engine, feed, fail, first, quiet }); this.chunks = new Chunker(); this.gen = 0; this.q = []; this.slots = []; this.open = null; this.heard = false; this.timer = null; this.whole = false; this.dead = false; this.working = false; this.ctrl = null;
  }
  /** Söylenecek ya da hazırlanan söz var mı? */
  get busy() { return !!(this.timer || this.q.length || this.slots.length || this.working); }
  push(delta) { if (this.dead) return; for (const p of this.chunks.push(delta)) this.say(p); this.arm(); }
  /** Model yanıtı üretmeyi bitirdi (yazının son parçaları birazdan gelebilir). */
  written() { this.whole = true; this.arm(); }
  arm() { clearTimeout(this.timer); this.timer = this.dead ? null : setTimeout(() => { this.timer = null; if (this.whole) return this.end(); const s = this.chunks.sentence(); if (s) this.say(s); }, this.quiet); }
  /** Yanıt tamamlandı: kalan yarım cümleyi de söyle. */
  end() {
    this.whole = false; clearTimeout(this.timer); this.timer = null; if (this.dead) return;
    const rest = this.chunks.flush(); if (rest) this.say(rest);
    this.open?.turn.end(); this.open = null; this.heard = false;
  }
  /** Araya girildi: hazırlanan ve sıradaki her şeyi bırak. */
  cancel() {
    this.gen++; this.whole = false; clearTimeout(this.timer); this.timer = null; this.chunks.flush(); this.q = []; this.ctrl?.abort(); this.ctrl = null; this.working = false;
    const s = this.slots; this.slots = []; this.open = null; this.heard = false; for (const x of s) x.turn.cancel();
  }
  close() { this.cancel(); this.dead = true; }
  out(pcm) { if (!this.heard) { this.heard = true; this.first(); } this.feed(pcm); }
  failed(gen, e) { if (gen !== this.gen || this.dead) return; this.dead = true; this.cancel(); this.fail(e instanceof VoiceError ? e : new VoiceError(`${LABELS[this.engine.name] || ""}: ${e?.name || "hata"}`)); }
  /** Akan yazı için yeni bağlam; sesi, önceki yanıtların sesi bitince çalınır. */
  slot() {
    const s = { turn: null, buf: [], done: false }, gen = this.gen;
    const feed = (pcm) => { if (gen !== this.gen) return; if (this.slots[0] === s) this.out(pcm); else s.buf.push(pcm); };
    const done = () => {
      if (gen !== this.gen) return; s.done = true; if (this.open === s) this.open = null;
      while (this.slots.length && this.slots[0].done) { this.slots.shift(); const n = this.slots[0]; if (n) { for (const p of n.buf) this.out(p); n.buf = []; } }
    };
    s.turn = this.engine.turn(feed, (e) => this.failed(gen, e), done); this.slots.push(s); return s;
  }
  say(text) {
    text = speakable(text); if (!text) return;
    if (this.engine.turn) { this.open ||= this.slot(); this.open.turn.say(text); return; }
    this.q.push(text); if (!this.working) this.work(this.gen);
  }
  async work(gen) {
    this.working = true; const ctrl = (this.ctrl = new AbortController());
    try { while (this.q.length && gen === this.gen) await this.engine.stream(this.q.shift(), (p) => { if (gen === this.gen) this.out(p); }, ctrl.signal); }
    catch (e) { if (gen === this.gen) this.failed(gen, e); }
    finally { if (gen === this.gen) this.working = false; }
  }
}

// ------------------------------------------------------------ çalar
/** iPhone'un sessiz düğmesi açıkken de konuşma duyulsun (Safari 17+). */
export function audioSession(type) { try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch { /* */ } }

/** Akan 24 kHz PCM16 sesi kesintisiz çalar; tını burada eklenir. ctx(): ses bağlamı (dokunuşla açılmış). */
export class PcmPlayer {
  constructor(ctx, timbre = () => "jarvis") { this.getCtx = ctx; this.timbre = timbre; this.at = 0; this.sources = new Set(); this.chain = null; }
  graph() {
    const c = this.getCtx(); if (!c) return null;
    if (this.chain?.ctx !== c) {
      const node = timbreNode(c, this.timbre()), meter = c.createAnalyser(); meter.fftSize = 1024;
      node.output.connect(meter); node.output.connect(c.destination); this.chain = { ctx: c, node, meter };
    }
    this.chain.node.setMode(this.timbre()); return this.chain;
  }
  /** Ses çıkışı kullanılabilir mi? (iPhone: ekrana hiç dokunulmadıysa kapalıdır) */
  async wake() { const c = this.getCtx(); if (!c) return false; if (c.state !== "running") await Promise.race([Promise.resolve(c.resume?.()).catch(() => {}), wait(700)]); return c.state === "running"; }
  get pending() { const c = this.chain?.ctx; return c ? Math.max(0, this.at - c.currentTime) : 0; }
  get level() {
    if (!this.sources.size || !this.chain) return 0;
    const m = this.chain.meter, b = (this.buf ||= new Float32Array(m.fftSize)); m.getFloatTimeDomainData(b);
    let s = 0; for (const v of b) s += v * v; return Math.sqrt(s / b.length);
  }
  feed(u8) {
    const g = this.graph(); if (!g || u8.length < 2) return;
    const n = u8.length >> 1, dv = new DataView(u8.buffer, u8.byteOffset, n * 2), b = g.ctx.createBuffer(1, n, SR), ch = b.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = dv.getInt16(i * 2, true) / 32768;
    const s = g.ctx.createBufferSource(), now = g.ctx.currentTime; s.buffer = b; s.connect(g.node.input);
    const t = this.at > now + 0.005 ? this.at : now + 0.09;   // baştan ya da kesintiden sonra: küçük pay
    s.start(t); this.at = t + b.duration; this.sources.add(s); s.onended = () => this.sources.delete(s);
  }
  clear() { for (const s of this.sources) { try { s.stop(); } catch { /* */ } } this.sources.clear(); this.at = 0; }
}

/** Yazılı/sesli sohbette akan konuşma: cümleler sırayla seslendirilir, çalan bitmeden sonraki hazırlanır.
 *  Motor yanıt vermezse aynı cümle sıradaki motorla, hiçbiri olmazsa cihazın sesiyle söylenir. */
export class Talker {
  constructor({ engines = () => [], player, device = async () => {}, state = () => {}, notice = () => {} }) {
    Object.assign(this, { engines, player, device, state, notice }); this.q = []; this.gen = 0; this.run = false; this.dead = new Map(); this.told = new Set(); this.ctrl = null;
  }
  get busy() { return this.run; }
  say(text) { this.q.push(text); if (!this.run) { this.run = true; this.state(true); this.pump(this.gen); } }
  stop() { this.gen++; this.q = []; this.ctrl?.abort(); this.ctrl = null; this.player.clear(); if (this.run) { this.run = false; audioSession("auto"); this.state(false); } }
  /** Ayar değişti: küsülen motorlar yeniden denenir. */
  reset() { this.dead.clear(); this.told.clear(); }
  usable() { const now = Date.now(); return this.engines().filter((e) => e && !(this.dead.get(e.name + (e.engine || "")) > now)); }
  async pump(gen) {
    const live = () => gen === this.gen;
    while (live() && (this.q.length || this.player.pending > 0)) {
      if (!this.q.length || this.player.pending > AHEAD_S) { await wait(60); continue; }
      const text = this.q.shift(); let ok = false;
      if (this.usable().length && await this.player.wake()) {
        audioSession("playback");
        for (const e of this.usable()) {
          if (!live()) return; let got = false; const ctrl = (this.ctrl = new AbortController());
          try { await e.stream(text, (p) => { if (live()) { got = true; this.player.feed(p); } }, ctrl.signal); ok = true; break; }
          catch (err) {
            if (!live()) return;
            this.dead.set(e.name + (e.engine || ""), Date.now() + (err.auth ? 600000 : 60000));
            const why = err instanceof VoiceError ? err.message : err?.name || "hata";
            if (!this.told.has(why)) { this.told.add(why); this.notice(`${LABELS[e.name] || e.name} kullanılamadı (${why}); şimdilik yedek sesle konuşuyorum.`); }
            if (got) { ok = true; break; }   // cümlenin çoğu duyuldu: kalanlar sıradaki motorla
          }
        }
      }
      if (!ok && live()) { while (live() && this.player.pending > 0) await wait(60); if (live()) await this.device(text); }
    }
    if (live()) { this.run = false; audioSession("auto"); this.state(false); }
  }
}
