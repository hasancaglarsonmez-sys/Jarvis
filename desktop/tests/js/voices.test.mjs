// Telefonun ses motorları (js/voices.js, voice-control.js, timbre.js) ve Canlı Mod'da dış ses.
// PC tarafı: tests/test_voice_engines.py — söz bölme ve tını iki yanda aynı dosyalarla denenir.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------ Cartesia'nın taklidi: ses yerine yazının baytları gelir
const net = { sockets: [], sent: [], credit: true, slow: {} };
class FakeWS {
  constructor(url) {
    this.url = url; this.readyState = 0; this.live = new Map(); net.sockets.push(this);
    setTimeout(() => { if (!url.includes("api_key=good")) { this.readyState = 3; this.onclose?.({ code: 1006 }); return; } this.readyState = 1; this.onopen?.(); }, 1);
  }
  out(o, ms = 1) { setTimeout(() => this.readyState === 1 && this.onmessage?.({ data: JSON.stringify(o) }), ms); }
  send(s) {
    const m = JSON.parse(s), id = m.context_id; net.sent.push(m);
    if (m.cancel) { this.live.delete(id); return; }
    if (!net.credit) return this.out({ type: "error", context_id: id, status_code: 402, message: "credit limit reached", done: true });
    const at = Math.max(performance.now(), this.live.get(id) || 0) + (net.slow[m.transcript.trim()] || 1); this.live.set(id, at);
    const ms = at - performance.now();
    if (m.transcript.trim()) setTimeout(() => this.live.has(id) && this.out({ type: "chunk", context_id: id, data: Buffer.from(m.transcript).toString("base64"), done: false }), ms);
    if (!m.continue) setTimeout(() => this.live.has(id) && this.out({ type: "done", context_id: id, done: true }), ms + 2);
  }
  close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose?.({ code: 1000 }), 0); }
}
globalThis.WebSocket = FakeWS;
const OWN = [{ id: "k1", name: "Benim klonum", is_owner: true, language: "tr", gender: "masculine" }, { id: "k2", name: "Evdeki asistan", is_owner: true, language: "en" }];
const LIB = [{ id: "l1", name: "Emre", is_owner: false, language: "tr" }];
const http = { log: [], pc: "ok", fishStrict: false };
const bytes = (s) => new Response(new ReadableStream({ start(c) { const b = Buffer.from(s); for (let i = 0; i < b.length; i += 3) c.enqueue(new Uint8Array(b.subarray(i, i + 3))); c.close(); } }), { headers: { "content-type": "audio/pcm" } });
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url, "http://pc"), h = o.headers || {}, body = o.body ? JSON.parse(o.body) : null; http.log.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), h, body });
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status });
  if (u.host === "api.cartesia.ai") return h["X-API-Key"] === "good" ? json({ data: u.searchParams.get("is_owner") ? OWN : LIB.filter((v) => v.name.toLowerCase().includes((u.searchParams.get("q") || "").toLowerCase())), has_more: false }) : json({ error: "no" }, 401);
  if (u.pathname === "/v1/tts") return h.Authorization !== "Bearer good" ? json({}, 401) : http.fishStrict && body.chunk_length ? json({ message: "unknown field" }, 422) : bytes(body.text);
  if (u.pathname === "/model") return json({ items: [{ _id: "f1", title: "Fish sesim", languages: ["tr"], tags: ["male"] }], has_more: false });
  if (u.pathname === "/api/voice/synth") return http.pc === "ok" ? bytes("PC:" + body.text) : json({ detail: "Cartesia hesabında kredi kalmamış" }, http.pc);
  throw new TypeError("ağ yok: " + url);
};

const V = await import("../../jarvis/ui/static/js/voices.js");
const T = await import("../../jarvis/ui/static/js/timbre.js");
const C = await import("../../jarvis/ui/static/js/voice-control.js");
const { WebLive } = await import("../../jarvis/ui/static/js/live-web.js");
const { exportBundle, importBundle } = await import("../../jarvis/ui/static/js/transfer.js");
const text = (list) => Buffer.concat(list.map((b) => Buffer.from(b))).toString();
const settings = (voice = {}) => ({ voice: { engine: "auto", lang: "tr-TR", timbre: "jarvis", rate: 1, ...voice, cartesia: { apiKey: "", voiceId: "", voiceName: "", speed: 1, ...voice.cartesia }, fish: { apiKey: "", voiceId: "", voiceName: "", speed: 1, ...voice.fish } }, live: { voiceEngine: "auto" }, providers: [] });
const pcOf = () => ({ url: (p) => "http://pc" + p, headers: () => ({}), calls: [], api(path, o) { this.calls.push([path, o?.body]); return Promise.resolve(path === "/api/voice/control" ? { ok: true, text: "Konuşma hızım artık 0,9." } : { voices: [] }); } });

test("söz bölme, okunacak metin ve dil tahmini PC'dekiyle aynı", () => {
  const f = read("../fixtures/speech_cases.json");
  for (const [parts, want] of f.chunks) { const c = new V.Chunker(), out = parts.flatMap((p) => c.push(p)); out.push(c.sentence(), c.flush()); assert.deepEqual(out.filter(Boolean), want); }
  for (const [t, want] of f.speakable) assert.equal(V.speakable(t), want);
  for (const [t, want] of f.lang) assert.equal(V.guessLang(t), want, t);
});

test("tını PC'dekiyle aynı darbe yanıtı; farklı örnekleme hızında ses düzeyi değişmez", () => {
  const f = read("../fixtures/timbre.json");
  T.noise(5).forEach((v, i) => assert.ok(Math.abs(v - f.noise[i]) < 1e-6));
  for (const m of ["jarvis", "oda"]) {
    const x = T.impulse(m); assert.equal(x.length, f[m].len);
    for (const [i, v] of Object.entries(f[m].at)) assert.ok(Math.abs(x[i] - v) < 1e-5, `${m}[${i}] ${x[i]} ≠ ${v}`);
    // 1 kHz'lik tonun kazancı 48 kHz'te de aynı (telefonun ses bağlamı 48 kHz çalışır)
    const gain = (ir, sr) => { let a = 0, b = 0; ir.forEach((v, i) => { a += v * Math.cos(2 * Math.PI * 1000 * i / sr); b += v * Math.sin(2 * Math.PI * 1000 * i / sr); }); return Math.hypot(a, b); };
    for (const sr of [48000, 44100]) assert.ok(Math.abs(gain(T.impulse(m, sr), sr) / gain(x, 24000) - 1) < 0.06, m + " " + sr);
  }
});

test("Cartesia: doğru istek, cümleler tek bağlantıdan, söz kesilince iptal", async () => {
  const e = new V.Cartesia({ key: "good", voice: "k1", speed: 0.9 }), got = [], n = net.sockets.length; net.sent.length = 0;
  await e.stream("Merhaba efendim.", (p) => got.push(p)); await e.stream("I have it ready for you, sir.", (p) => got.push(p));
  assert.equal(text(got), "Merhaba efendim.I have it ready for you, sir."); assert.equal(net.sockets.length - n, 1);
  const [a, b] = net.sent; assert.deepEqual([a.model_id, a.voice, a.language, b.language, a.output_format.sample_rate, a.generation_config], ["sonic-3.6", { id: "k1" }, "tr", "en", 24000, { speed: 0.9 }]);
  assert.match(net.sockets.at(-1).url, /cartesia_version=2026-08-14&api_key=good$/);
  const c = new AbortController(); net.slow["Uzun söz."] = 80; const p = e.stream("Uzun söz.", () => assert.fail("kesilen ses gelmemeli"), c.signal); setTimeout(() => c.abort(), 15);
  await assert.rejects(p, { name: "AbortError" }); assert.equal(net.sent.at(-1).cancel, true); await wait(100);
  await assert.rejects(new V.Cartesia({ key: "bad", voice: "k1" }).stream("x", () => {}), (x) => x.auth && /anahtarı kabul edilmedi/.test(x.message));
  net.credit = false; await assert.rejects(e.stream("x", () => {}), /kredi kalmamış/); net.credit = true;
});

test("Fish Audio: tek sayıda bayt bölünmez, ek alanı tanımayan sunucuda sade istek", async () => {
  const e = new V.Fish({ key: "good", voice: "f1", speed: 1.2 }), got = []; http.fishStrict = true; http.log.length = 0;
  await e.stream("On iki hr.", (p) => { assert.equal(p.length % 2, 0); got.push(p); }); assert.equal(text(got), "On iki hr."); http.fishStrict = false;
  assert.deepEqual(http.log.map((r) => [r.h.model, r.body.reference_id, r.body.prosody?.speed]), [["s3-pro", "f1", 1.2], ["s3-pro", "f1", undefined]]);
  assert.deepEqual((await e.voices({ own: true })).map((v) => [v.id, v.name, v.own]), [["f1", "Fish sesim", true]]);
});

test("Canlı Mod sesi: yazı aktıkça söylenir, iki yanıt birbirine karışmaz, araya girilince susar", async () => {
  const e = new V.Cartesia({ key: "good", voice: "k1" }), got = []; net.sent.length = 0;
  const L = new V.VoiceLine({ engine: e, feed: (p) => got.push(p), quiet: 20 });
  net.slow["Birinci yanıt."] = 60;
  L.push("Birinci yanıt. "); L.push("Devamı"); L.end(); L.push("İkinci yanıt."); L.end(); await wait(260);
  assert.equal(text(got).replace(/ +/g, " ").trim(), "Birinci yanıt. Devamı İkinci yanıt."); assert.equal(L.busy, false);
  assert.equal(new Set(net.sent.map((m) => m.context_id)).size, 2);              // yanıt başına bir bağlam
  assert.deepEqual(net.sent.filter((m) => !m.continue).map((m) => m.transcript), ["", ""]);
  got.length = 0; net.slow["Uzun anlatım."] = 60; L.push("Uzun anlatım. "); await wait(20); L.cancel(); await wait(90);
  assert.equal(got.length, 0); assert.equal(net.sent.at(-1).cancel, true); assert.equal(L.busy, false);
});

const player = () => ({ got: [], at: 0, get pending() { return Math.max(0, this.at - performance.now()) / 1000; }, feed(p) { this.got.push(p); this.at = Math.max(this.at, performance.now()) + 20; }, clear() { this.at = 0; }, wake: async () => true });
test("konuşma: motor susarsa aynı cümle PC'nin sesiyle, o da olmazsa cihazın sesiyle söylenir", async () => {
  const pc = pcOf(), s = settings({ cartesia: { apiKey: "good", voiceId: "k1" } }).voice, P = player(), dev = [], told = [], states = [];
  const t = new V.Talker({ engines: () => V.order(s, { ready: [], engine: "edge" }).map((id) => V.makeEngine(id, s, pc)), player: P, device: async (x) => { dev.push(x); }, state: (on) => states.push(on), notice: (x) => told.push(x) });
  t.say("Bir."); t.say("İki."); await wait(200); assert.equal(text(P.got), "Bir.İki."); assert.deepEqual(states, [true, false]);
  P.got.length = 0; net.credit = false; t.say("Üç."); t.say("On."); await wait(250);
  assert.equal(text(P.got), "PC:Üç.PC:On."); assert.equal(told.length, 1); assert.match(told[0], /Cartesia kullanılamadı \(Cartesia hesabında kredi kalmamış\)/);
  http.pc = 502; P.got.length = 0; t.say("Beş."); await wait(150); assert.deepEqual(dev, ["Beş."]); assert.equal(P.got.length, 0);
  http.pc = "ok"; net.credit = true; t.reset(); net.slow["Kesilecek."] = 80; t.say("Kesilecek."); t.say("Söylenmeyecek."); await wait(20); t.stop(); await wait(160);
  assert.equal(P.got.length, 0); assert.equal(t.busy, false); t.say("Yeniden."); await wait(120); assert.equal(text(P.got), "Yeniden.");
});

test("hangi ses konuşur: anahtar, PC ve seçime göre sıra", () => {
  const own = settings({ cartesia: { apiKey: "good", voiceId: "k1" } }).voice, none = settings().voice, pc = { ready: ["edge", "cartesia"], engine: "cartesia" }, plain = { ready: ["edge"], engine: "edge" };
  assert.deepEqual(V.order(none), []); assert.deepEqual(V.order(none, plain), ["pc"]); assert.deepEqual(V.order(own, plain), ["cartesia", "pc"]);
  assert.deepEqual(V.order({ ...none, engine: "cartesia" }, pc), ["pc:cartesia", "pc:edge"]); assert.deepEqual(V.order({ ...own, engine: "device" }, pc), []);
  assert.equal(V.liveEngine(own), "cartesia"); assert.equal(V.liveEngine(own, "model"), ""); assert.equal(V.liveEngine(none), "");
  assert.equal(V.liveEngine(none, "auto", pc), "pc"); assert.equal(V.liveEngine(none, "auto", plain), ""); assert.equal(V.liveEngine(none, "cartesia", pc), "pc:cartesia"); assert.equal(V.liveEngine({ ...own, engine: "device" }), "");
});

test("sesle yönetim: klon seç, adıyla geç, hız, Canlı Mod sesi, anahtar yoksa ne yapılacağı", async () => {
  const s = settings(), d = { s, saved: 0, save() { this.saved++; } }, go = (a, o) => C.run({ s, save: () => d.save() }, a, o);
  assert.match((await go("use", { engine: "cartesia" })).text, /API anahtarını girin/); assert.match((await go("use", { voice: "klon" })).text, /anahtarını girin/);
  s.voice.cartesia.apiKey = "good";
  let r = await go("use", { voice: "klon" }); assert.equal(r.ok, false); assert.match(r.text, /2 klon sesiniz var: “Benim klonum”/); assert.equal(r.rows.length, 2);
  r = await go("use", { voice: "evdeki asistan" }); assert.ok(r.ok); assert.deepEqual([s.voice.engine, s.voice.cartesia.voiceId, s.voice.cartesia.voiceName], ["cartesia", "k2", "Evdeki asistan"]);
  assert.ok((await go("use", { voice: "klon" })).text.includes("Evdeki asistan"));      // seçili klon varken yeniden sorulmaz
  assert.match((await go("use", { voice: "emre" })).text, /“Emre”/); assert.equal(s.voice.cartesia.voiceId, "l1");
  assert.match((await go("use", { voice: "zeynep" })).text, /bulamadım/);
  assert.match((await go("speed", { speed: "slower" })).text, /0,9/); assert.match((await go("speed", { speed: "110" })).text, /1,1/); assert.equal(s.voice.cartesia.speed, 1.1);
  await go("use", { engine: "model", where: "live" }); assert.equal(s.live.voiceEngine, "model"); assert.equal(V.liveEngine(s.voice, s.live.voiceEngine), "");
  await go("use", { engine: "cartesia", where: "live" }); assert.equal(V.liveEngine(s.voice, s.live.voiceEngine), "cartesia");
  assert.match((await go("use", { engine: "edge" })).text, /PC'ye bağlıyken/); assert.equal(s.voice.engine, "device"); assert.match((await go("speed", { speed: "faster" })).text, /1,1/); assert.equal(s.voice.rate, 1.1);
  await go("timbre", { voice: "kapalı" }); assert.equal(s.voice.timbre, "kapalı"); assert.match((await go("status")).text, /Cihazın sesi/); assert.ok(d.saved > 6);
  assert.match((await go("list", {})).text, /2 klon sesiniz var/); assert.equal(C.voicesPanel((await go("list", {})).rows).items[0].label, "Benim klonum");
  // anahtar yalnız PC'de: ses ve hız PC'de değişir
  const s2 = settings({ engine: "pc" }), pc = pcOf(), info = { engine: "cartesia", voice: "Benim klonum", engines: [{ id: "cartesia", ready: true, key: true }] };
  assert.match((await C.run({ s: s2, save() {}, pc, pcVoice: info }, "speed", { speed: "slower" })).text, /0,9/); assert.deepEqual(pc.calls.at(-1), ["/api/voice/control", { action: "speed", speed: "slower" }]);
});

test("Canlı Mod: klon ses konuşurken modelin sesi susar; ses kesilirse modelin saklanan sesi çalınır", async () => {
  const ev = [], fake = { name: "cartesia", stream: async () => {}, warm: async () => {}, turns: [], turn(feed, fail, done) { const t = { said: [], say: (x) => t.said.push(x), end: () => { t.ended = true; }, cancel: () => { t.cancelled = true; }, feed, fail, done }; this.turns.push(t); return t; } };
  const l = new WebLive({ apiKey: "k", emit: (e) => ev.push(e), tools: [], speech: () => fake }); l.ctx = { currentTime: 0 }; l.played = []; l.play = (p) => { l.played.push(p); }; l.state = "listening"; l.line = l.makeLine();
  const audio = { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AAAA" } }] } };
  l.onContent(audio); l.onContent({ outputTranscription: { text: "Hazırım efendim. " } }); l.onContent({ outputTranscription: { text: "Başlıyorum" } });
  assert.equal(l.played.length, 0, "modelin kendi sesi çalınmaz"); assert.deepEqual(fake.turns[0].said, ["Hazırım efendim."]);
  fake.turns[0].feed(new Uint8Array([1, 2])); assert.equal(l.played.length, 1); assert.equal(l.spareLen, 0);
  l.onContent({ generationComplete: true }); l.onContent({ turnComplete: true }); assert.deepEqual(fake.turns[0].said, ["Hazırım efendim.", "Başlıyorum"]); assert.ok(fake.turns[0].ended);
  // sunucuya göre yanıt bitti, ses sürüyor: kullanıcı konuşunca susar
  assert.ok(l.lateVoice()); l.sources = []; l.bargeLate(); assert.ok(fake.turns[0].cancelled); assert.equal(l.state, "listening");
  // motor hata verir: model sesi yedekten çalınır, bir kez haber verilir, sonraki yanıtlar modelin sesiyle
  l.played = []; l.onContent(audio); l.onContent({ outputTranscription: { text: "Bir şey oldu. " } }); fake.turns.at(-1).fail(new V.VoiceError("Cartesia hesabında kredi kalmamış", true));
  assert.equal(l.played.length, 1); assert.equal(l.line, null); assert.match(ev.filter((e) => e.type === "llm_notice")[0].text, /kredi kalmamış.*modelin kendi sesiyle/); l.onContent(audio); assert.equal(l.played.length, 2);
  l.refreshVoice(); assert.ok(l.line, "ayar değişince dış ses yeniden denenir");
});

test("telefonun ses aracı PC'deki adaşının yerine geçer; klon ses anahtarı yedekle taşınır", async () => {
  const own = { name: "voice_control", description: "telefon", parameters: { type: "object", properties: {} }, own: true, run: () => "" }, l = new WebLive({ apiKey: "k", emit: () => {}, tools: [own, { ...own, name: "web_search", own: false }] });
  l.pcSpecs = [{ name: "voice_control", description: "pc", parameters: { type: "object", properties: {} } }, { name: "open_app", description: "x", parameters: { type: "object", properties: {} } }]; l.pcTools = new Set(["voice_control", "open_app"]);
  const d = l.toolDecls(); assert.deepEqual(d.map((t) => t.name).sort(), ["end_live", "open_app", "voice_control"]); assert.equal(d.find((t) => t.name === "voice_control").description, "telefon");
  const a = settings({ cartesia: { apiKey: "good", voiceId: "k1", voiceName: "Benim klonum" } }), b = settings();
  assert.equal((await exportBundle(a)).voices, undefined); const r = await importBundle(b, { ...(await exportBundle(a, { keys: true })), history: [], facts: [] });
  assert.deepEqual([r.keys, b.voice.cartesia.apiKey, b.voice.cartesia.voiceName], [["cartesia"], "good", "Benim klonum"]);
});
