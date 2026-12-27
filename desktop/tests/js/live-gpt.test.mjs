// ChatGPT Live'ın sayfa tarafı: sahte WebRTC, sahte ses motoru ve sahte PC ile.
import test from "node:test";
import assert from "node:assert/strict";
import { GptLive, GptError, matchMic } from "../../jarvis/ui/static/js/live-gpt.js";
import { gptView } from "../../jarvis/ui/static/js/gpt-ui.js";

const S = "../../jarvis/ui/static/js/";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(10); } throw new Error("beklenen olmadı"); };

// ---- sahte tarayıcı
class Track { constructor(id = "t") { this.id = id; this.enabled = true; this.readyState = "live"; } clone() { return new Track(this.id + "'"); } stop() { this.readyState = "ended"; } getSettings() { return { deviceId: this.id }; } }
class Stream { constructor(tr) { this.tr = tr || [new Track()]; } getAudioTracks() { return this.tr; } getTracks() { return this.tr; } }
const node = () => ({ connect() {}, disconnect() {}, gain: { value: 1, setTargetAtTime() {} } });
let ownLevel = 0, outLevel = 0;
class Ctx {
  constructor() { this.state = "running"; this.currentTime = 0; this.sampleRate = 48000; this.destination = node(); this.outputLatency = 0; this.t0 = performance.now(); Object.defineProperty(this, "currentTime", { get: () => (performance.now() - this.t0) / 1000 }); }
  async resume() {} async close() { this.state = "closed"; }
  createGain() { return node(); }
  createAnalyser() { const own = (this.n = (this.n || 0) + 1) > 1; return { ...node(), fftSize: 1024, frequencyBinCount: 512, getFloatTimeDomainData: (b) => b.fill(own ? ownLevel : outLevel) }; }
  createScriptProcessor() { return node(); }
  createMediaStreamSource() { return node(); }
  createBuffer(c, n, r) { return { duration: n / r, getChannelData: () => new Float32Array(n) }; }
  createBufferSource() { const s = { ...node(), start: () => { s.t = setTimeout(() => s.onended?.(), (s.buffer.duration || 0) * 1000); }, stop: () => { clearTimeout(s.t); s.onended?.(); } }; return s; }
  createConvolver() { return node(); } createBiquadFilter() { return { ...node(), frequency: { value: 0 }, Q: { value: 0 } }; } createDynamicsCompressor() { return { ...node(), threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }; }
  createDelay() { return { ...node(), delayTime: { value: 0 } }; } createWaveShaper() { return node(); }
}
const peers = [];
class Peer {
  constructor() { peers.push(this); this.connectionState = "new"; this.iceGatheringState = "complete"; this.chan = []; this.stats = []; }
  addTrack(t) { this.sent = t; return { replaceTrack: async (x) => { this.sent = x; } }; }
  createDataChannel(n) { this.chan.push(n); return {}; }
  async createOffer() { return { type: "offer", sdp: "v=0 m=audio teklif" }; }
  async setLocalDescription(d) { this.localDescription = d; }
  async setRemoteDescription(d) { this.answer = d; this.ontrack?.({ streams: [new Stream()], track: new Track() }); if (!Peer.block) this.go("connected"); }
  go(s) { this.connectionState = s; this.onconnectionstatechange?.(); }
  async getStats() { return new Map(this.stats.map((x, i) => [i, x])); }
  close() { this.connectionState = "closed"; this.closed = true; }
}
const micAsked = [];
let devices = [];
function browser() {
  peers.length = 0; micAsked.length = 0; Peer.block = false; ownLevel = outLevel = 0; devices = [];
  globalThis.window = globalThis; globalThis.AudioContext = Ctx; globalThis.RTCPeerConnection = Peer; globalThis.MediaStream = Stream;
  globalThis.Audio = class { play() { return Promise.resolve(); } };
  globalThis.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async (c) => { micAsked.push(c); return new Stream([new Track(c.audio.deviceId?.exact || "varsayilan")]); }, enumerateDevices: async () => devices } } });
}
class FakePC {
  constructor(answer = { sdp: "v=0 yanit", model: "is-modeli", voice: "", timbre: "jarvis" }) { this.sent = []; this.calls = []; this.answer = answer; this.up = true; }
  raw(o) { if (!this.up) return false; this.sent.push(o); return true; }
  async api(path, o) { this.calls.push({ path, body: o.body }); const a = typeof this.answer === "function" ? this.answer(this.calls.length) : this.answer; if (a instanceof Error) throw a; return { sid: o.body.sid, ...a }; }
  did(what) { return this.sent.filter((x) => x.do === what); }
}
const TOOLS = [
  { name: "camera_snapshot", description: "kamera", parameters: { type: "object", properties: {} }, own: true, run: async () => ({ text: "Bir kalem", images: [{ data: "AAA", mime: "image/jpeg" }] }) },
  { name: "get_place", description: "konum", parameters: {}, run: async () => "Kadıköy" },
  { name: "pc_task", description: "", parameters: {}, run: () => "" }, { name: "make_3d_model", liveOnly: true, description: "", parameters: {}, run: () => "" },
  { name: "sil", description: "siler", parameters: {}, confirm: () => "silinecek", run: () => "silindi" },
];
function make(o = {}) {
  const events = [], pc = o.pc || new FakePC();
  const live = new GptLive({ where: "device", pc, tools: TOOLS, toolCtx: {}, history: [{ role: "user", text: "selam" }], extraPrompt: "Kullanıcının adı: Deniz", confirm: async () => false, emit: (e) => events.push(e), ...o });
  return { live, pc, events, states: () => events.filter((e) => e.type === "live_state").map((e) => e.state) };
}
/** Dış ses motoru: söylenen cümleleri kaydeder, 250 ms'lik ses üretir. */
class Voice { constructor() { this.name = "cartesia"; this.said = []; } async stream(text, feed) { this.said.push(text); feed(new Uint8Array(12000)); } async warm() {} close() {} }

test("mikrofon adı eşleşmesi (kesik Windows adı dahil)", () => {
  const d = [{ kind: "audioinput", deviceId: "default", label: "Varsayılan - Mikrofon (Realtek High Definition Audio)" }, { kind: "audioinput", deviceId: "a", label: "Mikrofon (Realtek High Definition Audio)" }, { kind: "audiooutput", deviceId: "b", label: "Mikrofon (Realtek)" }];
  assert.equal(matchMic(d, "Mikrofon (Realtek High Definiti").deviceId, "a"); assert.equal(matchMic(d, "Blue Yeti"), null); assert.equal(matchMic(d, ""), null);
});

test("telefon: bağlanır, araçlarını sunar, konuşmayı ve sesi yönetir", async () => {
  browser(); const { live, pc, events, states } = make();
  await live.start();
  const body = pc.calls[0].body;
  assert.equal(pc.calls[0].path, "/api/live/gpt/start"); assert.equal(body.where, "device"); assert.match(body.sdp, /m=audio/);
  assert.deepEqual(body.tools.map((t) => [t.name, t.own]), [["camera_snapshot", true], ["get_place", false], ["sil", false]]);   // PC'nin daha iyi yaptığı işler sunulmaz
  assert.deepEqual([body.history, body.note, body.again], [[{ role: "user", text: "selam" }], "Kullanıcının adı: Deniz", false]);
  assert.deepEqual(peers[0].chan, ["oai-events"]); assert.equal(peers[0].answer.sdp, "v=0 yanit"); assert.equal(pc.did("ready").length, 1);
  assert.deepEqual(states(), ["connecting"]);
  live.on({ type: "gpt_live", sid: live.sid, ev: "live_state", active: true, state: "listening" });
  assert.deepEqual(events.at(-1), { type: "live_state", active: true, state: "listening", model: "ChatGPT Live", provider: "chatgpt", where: "device" });
  live.on({ type: "gpt_live", sid: live.sid, ev: "user_message", text: "merhaba", source: "live" });
  assert.deepEqual(events.at(-1), { type: "user_message", text: "merhaba", source: "live" });
  // modelin sesi duyulunca PC'ye bildirilir, susunca da
  ownLevel = 0.1; await until(() => pc.did("sound").length === 1); assert.equal(pc.did("sound")[0].on, true);
  assert.equal(live.ownGain.gain.value, 1);
  live.hush(); assert.equal(live.ownGain.gain.value, 0);   // "dur": süren yanıt kısılır…
  await until(() => pc.did("sound").length === 2); assert.equal(live.ownGain.gain.value, 0); ownLevel = 0; await until(() => live.ownGain.gain.value === 1);   // …sonraki yanıt duyulur
  // telefonun aracı burada çalışır; onaylanmayan iş yapılmaz
  live.on({ type: "gpt_live", sid: live.sid, ev: "tool", id: "k1", name: "camera_snapshot", args: {} });
  await until(() => pc.did("result").length); assert.deepEqual(pc.did("result")[0], { type: "gpt_live", sid: live.sid, do: "result", id: "k1", ok: true, text: "Bir kalem", images: [{ data: "AAA", mime: "image/jpeg" }] });
  live.on({ type: "gpt_live", sid: live.sid, ev: "tool", id: "k2", name: "sil", args: {} });
  await until(() => pc.did("result").length === 2); assert.match(pc.did("result")[1].text, /ONAYLAMADI/); assert.equal(pc.did("result")[1].ok, false);
  live.sendText("bu ne?", "[not]"); live.sendImage({ data: "BBB" }); live.ask("Emin misiniz?"); live.interrupt();
  assert.deepEqual(pc.sent.slice(-4).map((x) => x.do), ["text", "image", "say", "interrupt"]);
  await live.stop();
  assert.equal(pc.did("stop").length, 1); assert.equal(live.active, false); assert.equal(events.at(-1).state, "off"); assert.ok(peers[0].closed);
});

test("dış sesle konuşur: yazıyı seçilen sesle söyler, modelin sesi duyulmaz, araya girince susar", async () => {
  browser(); const v = new Voice(), { live, pc, events } = make({ speech: () => v });
  await live.start(); assert.equal(live.ownGain.gain.value, 0);
  const say = (ev, o) => live.on({ type: "gpt_live", sid: live.sid, ev, ...o });
  say("live_transcript", { role: "assistant", text: "Parlattım efendim. Başka " }); say("live_transcript", { role: "assistant", text: "bir isteğiniz var mı?" });
  say("assistant_message", { text: "Parlattım efendim. Başka bir isteğiniz var mı?", final: true });
  await until(() => v.said.length === 2).catch(() => assert.fail(JSON.stringify([v.said, live.line?.dead, events.slice(-3)]))); assert.deepEqual(v.said, ["Parlattım efendim.", "Başka bir isteğiniz var mı?"]);
  await until(() => pc.did("sound").some((x) => x.on));
  // konuşurken mikrofon kapalı gider; gerçekten söze girilince açılır ve Jarvis susar
  outLevel = 0.02; live.play(new Uint8Array(24000 * 2)); say("live_transcript", { role: "assistant", text: "Uzun bir anlatı" });
  const pcm = new ArrayBuffer(3200); live.onMic(pcm, 0.001); assert.equal(live.mic.enabled, false);
  for (let i = 0; i < 4; i++) live.onMic(pcm, 0.4);
  assert.equal(live.mic.enabled, true); assert.equal(live.sources.length, 0);
  const n = v.said.length; say("live_transcript", { role: "assistant", text: " devam ediyor. Ve bitiyor. " }); await wait(30); assert.equal(v.said.length, n);   // kesilen yanıtın kalanı söylenmez
  say("assistant_message", { text: "Uzun bir anlatı devam ediyor.", final: true }); say("live_transcript", { role: "assistant", text: "Buyurun efendim. " });
  await until(() => v.said.length === n + 1); assert.equal(v.said.at(-1), "Buyurun efendim.");
  // ayar "modelin sesi" olunca modelin kendi sesi duyulur
  live.speech = () => null; live.refreshVoice(); assert.equal(live.ownGain.gain.value, 1);
  await live.stop();
});

test("geri alınan söz (\"Jarvis değilim\") duyulmaz; bitince PC'ye bildirilir, doğrusu duyulur", async () => {
  browser(); const v = new Voice(), { live, pc, events } = make({ speech: () => v });
  const say = (ev, o) => live.on({ type: "gpt_live", sid: live.sid, ev, ...o });
  await live.start();
  // dış ses: yalnız doğrusu söylenir
  say("live_transcript", { role: "assistant", text: "Şey, " }); say("hush", { reply: true }); say("live_drop", { role: "assistant", text: "Şey, Jarvis değilim," });
  assert.equal(events.at(-1).type, "live_drop");
  say("live_transcript", { role: "assistant", text: "Jarvis hizmetinizde, efendim. " });
  await until(() => v.said.length === 1); assert.deepEqual(v.said, ["Jarvis hizmetinizde, efendim."]);
  // modelin kendi sesi: yazı sesten önce gelir; ses başlamadan da kısılır, susunca açılır
  live.speech = () => null; live.refreshVoice(); await until(() => pc.did("quiet").length === 1); assert.equal(live.ownGain.gain.value, 1);
  say("hush", { reply: true }); assert.equal(live.ownGain.gain.value, 0);
  await wait(150); assert.equal(live.ownGain.gain.value, 0); ownLevel = 0.1; await wait(1700); assert.equal(live.ownGain.gain.value, 0);
  assert.equal(pc.did("quiet").length, 1); ownLevel = 0; await until(() => pc.did("quiet").length === 2); assert.equal(live.ownGain.gain.value, 1);
  await live.stop();
});

test("bağlantı koparsa sessizce yenilenir; PC yoksa kapanır", async () => {
  browser(); const { live, pc, events } = make();
  await live.start(); const first = live.sid;
  peers[0].go("failed"); assert.equal(pc.did("lost").length, 1);
  live.on({ type: "gpt_live", sid: first, ev: "closed", again: true });
  await until(() => pc.did("ready").length === 2);
  assert.notEqual(live.sid, first); assert.equal(pc.calls[1].body.again, true); assert.equal(micAsked.length, 1); assert.ok(live.active);
  pc.up = false; peers[1].go("failed");
  assert.equal(live.active, false); assert.match(events.at(-1).note, /PC bağlantısı koptu/);
});

test("açılamazsa sebebi anlaşılır biçimde döner", async () => {
  browser(); const a = make({ pc: new FakePC({ error: "Planınız bunu içermiyor.", code: "plan" }) });
  await assert.rejects(a.live.start(), (e) => e instanceof GptError && e.code === "plan"); assert.equal(a.pc.did("failed").length, 0); assert.equal(a.live.active, false);
  browser(); const b = make({ pc: new FakePC(new Error("HTTP 404: yok")) });
  await assert.rejects(b.live.start(), /PC sürümünü güncelleyin/);
  browser(); navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error("x"), { name: "NotAllowedError" }); };
  const c = make(); await assert.rejects(c.live.start(), /Mikrofon izni/); assert.equal(c.pc.did("failed")[0].error, "Mikrofon izni verilmedi.");
  // açılırken vazgeçildi: hata gösterilmez
  browser(); Peer.block = true; const d = make(), p = d.live.start(); await until(() => peers[0]?.answer); await d.live.stop(); peers[0]?.onconnectionstatechange?.(); 
  const r = await Promise.race([p.then(() => "bitti"), wait(200).then(() => "bekliyor")]); assert.ok(["bitti", "bekliyor"].includes(r)); assert.equal(d.live.active, false);
});

test("PC penceresi: mikrofonu ada göre seçer, ses seviyesini PC'ye yollar, ikinci pencere sessizce bırakır", async () => {
  browser(); devices = [{ kind: "audioinput", deviceId: "yeti", label: "Blue Yeti (USB)" }];
  const { live, pc, events } = make({ where: "host", sid: "pc-1", micName: "Blue Yeti (USB)" });
  await live.start();
  assert.deepEqual(micAsked.map((c) => c.audio.deviceId?.exact), [undefined, "yeti"]); assert.equal(live.mic.id, "yeti'"); assert.equal(pc.calls[0].body.tools, undefined);
  live.onMic(new ArrayBuffer(3200), 0.2); await until(() => pc.did("level").length); assert.equal(pc.did("level")[0].mic, 1800);
  assert.equal(events.filter((e) => e.type === "live_state").length, 0);   // durumu PC bütün ekranlara kendisi bildirir
  live.on({ type: "gpt_live", sid: "pc-1", ev: "closed", note: "" }); assert.equal(live.active, false); assert.equal(pc.did("stop").length, 0);
  browser(); const two = make({ where: "host", sid: "pc-2", pc: new FakePC({ error: "başka pencere", code: "taken" }) }); await two.live.start(); assert.equal(two.live.active, false);
});

test("uzak sesi ses motoruna vermeyen tarayıcıda doğrudan çalınır", async () => {
  browser(); const { live } = make(); await live.start();
  live.ownAt = -1e9; const s = { type: "inbound-rtp", kind: "audio", totalAudioEnergy: 0, audioLevel: 0.3 }; peers[0].stats = [s];
  for (let i = 0; i < 3; i++) { s.totalAudioEnergy += 0.01; await live.stats(); }
  assert.equal(live.direct, true); assert.equal(live.audio.muted, false); assert.equal(live.ownGain.gain.value, 0); assert.equal(live.ownLevel(), 0.3);
  await live.stop();
});

test("hesap kutusu duruma göre ne yapılacağını söyler", () => {
  assert.match(gptView(null, { host: false, pc: false }).info, /PC açık ve bağlı/);
  assert.deepEqual(gptView({ installed: false }, { host: true }).acts.map((a) => a[0]), ["install", "status"]); assert.deepEqual(gptView({ installed: false }, { host: false }).acts.map((a) => a[0]), ["status"]);
  assert.equal(gptView({ installed: true, logged_in: false }, { host: true }).acts[0][0], "login");
  const v = gptView({ installed: true, logged_in: true, plan: "plus", used: 37, email: "a@b.c", voices: [{ id: "cedar", name: "Cedar" }], voice: "cedar" }, { host: true });
  assert.equal(v.badge, "Plus"); assert.match(v.info, /%37/); assert.equal(v.voices.length, 1);
  assert.match(gptView(null, { host: false, error: "HTTP 404: {}" }).info, /güncelleyin/);
});
