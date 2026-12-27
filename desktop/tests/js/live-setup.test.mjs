// Telefon: Canlı Mod kurulumu ve sohbet isteği Google'ın kurallarına uyar; reddedilen araç konuşmayı susturmaz; hata
// kullanıcıya bir kez ve anlaşılır söylenir (PC eşi: tests/test_live.py, tests/test_llm.py).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { liveReason, problems } from "./gemini-rules.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const JS = "../../jarvis/ui/static/js/";
const { REFUSED, functionDeclarations, GeminiProvider, OpenAIProvider, Router } = await import(JS + "llm.js");
const { WebLive, noThinkLive } = await import(JS + "live-web.js");
const { refusalKind, refusalText } = await import(JS + "live-refusal.js");
const { buildTools } = await import(JS + "tools.js");
const later = globalThis.setTimeout;
beforeEach(() => { REFUSED.clear(); store.clear(); globalThis.setTimeout = (f, ms, ...a) => later(f, ms > 1000 && ms < 20000 ? 5 : Math.min(ms, 30000), ...a); });

// v1.9.0'daki PC'nin gönderdiği araç: boş seçenek ("") telefondaki Canlı Mod'u da açtırmıyordu
const OLD_PC = { name: "jarvis_settings", description: "ayarlar", parameters: { type: "object", properties: { where: { type: "string", enum: ["", "pc", "phone"], description: "hangi cihaz" } } } };

/** Gerçek Google kadar katı sahte sunucu. */
function google(extra = () => "") {
  const setups = [];
  globalThis.WebSocket = class {
    constructor() { this.readyState = 1; later(() => this.onopen?.(), 1); }
    send(text) {
      const m = JSON.parse(text);
      if (!m.setup) return;
      setups.push(m.setup);
      const why = extra(m.setup) || liveReason(m.setup);
      later(() => { if (why) { this.readyState = 3; this.onclose?.({ code: why === "KOPTU" ? 1006 : 1007, reason: why === "KOPTU" ? "" : why }); } else this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) }); }, 1);
    }
    close() { if (this.readyState !== 3) { this.readyState = 3; later(() => this.onclose?.({ code: 1000, reason: "" }), 1); } }
  };
  return setups;
}
const decls = (s) => (s.tools || []).flatMap((t) => t.functionDeclarations || []);
function live(o = {}) {
  const ev = [], l = new WebLive({ apiKey: "k", model: "m", systemPrompt: "s", tools: buildTools(), pc: { toolSpecs: async () => ({ tools: [OLD_PC] }) }, emit: (e) => ev.push(e), ...o });
  l.setupAudio = async () => {}; l.startVideo = l.stopVideo = () => {}; l.makeLine = () => null;
  const done = l.start();
  return { l, ev, done, open: async () => { for (let i = 0; i < 400 && l.state !== "listening"; i++) await new Promise((r) => later(r, 5)); assert.equal(l.state, "listening"); await l.stop(); await done; } };
}

test("telefonun ve eski PC'nin bütün araçları Google'ın kurallarına uyar", () => {
  const all = [...buildTools(), OLD_PC];
  for (const simple of [false, true]) for (let i = 0; i < all.length; i += 120) assert.deepEqual(problems(functionDeclarations(all.slice(i, i + 120), simple)), []);
  assert.deepEqual(functionDeclarations([OLD_PC])[0].parameters.properties.where.enum, ["pc", "phone"]);
  const odd = functionDeclarations([{ name: "a", description: "", parameters: { type: "object", properties: { n: { type: "integer", enum: [1, 2] }, l: { type: "array" }, b: { type: "string", enum: [""] } }, required: ["yok"] } }, { name: "a" }, { name: "ge çersiz" }]);
  assert.deepEqual(problems(odd), []); assert.equal(odd.length, 1);
  assert.match(odd[0].parameters.properties.n.description, /Seçenekler: 1, 2/);
});

test("Canlı Mod ilk denemede açılır (boş seçenek yüzünden hiç açılmıyordu)", async () => {
  const setups = google(), { ev, open } = live();
  await open();
  assert.equal(setups.length, 1); assert.ok(decls(setups[0]).some((d) => d.name === "jarvis_settings"));
  assert.ok(!ev.some((e) => e.type === "error"));
  assert.deepEqual(noThinkLive(), []);
});

test("beğenilmeyen araç sadeleşir, yine olmazsa çıkar; konuşma açılır, hızlı yanıt ayarı kaybolmaz", async () => {
  const setups = google((s) => { const t = s.tools.findIndex((x) => x.functionDeclarations), i = decls(s).findIndex((d) => d.name === "make_project"); return i < 0 ? "" : `* BidiGenerateContentRequest.setup.tools[${t}].function_declarations[${i}].parameters: yeni kural`; });
  const { ev, open } = live();
  await open();
  assert.equal(setups.length, 3); assert.equal(REFUSED.get("make_project"), 2);
  assert.ok(setups[2].generationConfig.thinkingConfig && setups[2].inputAudioTranscription);
  assert.deepEqual(noThinkLive(), [], "araç hatası modeli yavaş diye işaretlemesin");
  assert.ok(!ev.some((e) => e.type === "error"));
});

test("düşünme ayarını istemeyen model öğrenilir; araçsız da olsa konuşulur", async () => {
  let setups = google((s) => (s.generationConfig.thinkingConfig ? "Thinking is not enabled for models/m" : ""));
  await live().open();
  assert.equal(setups.length, 2); assert.deepEqual(noThinkLive(), ["m"]);
  setups = google((s) => (decls(s).length ? "Function calling is not supported" : ""));
  const { ev, open } = live(); await open();
  assert.ok(setups.length <= 4 && !decls(setups.at(-1)).length && setups.at(-1).model === "models/m");
  assert.ok(ev.some((e) => e.type === "llm_notice" && /araç/.test(e.text)));
});

test("açılamazsa sebep bir kez, anlaşılır söylenir ve boşuna denenmez", async () => {
  for (const [reason, tries, says] of [
    ["API key not valid. Please pass a valid API key.", 1, /anahtarı kabul edilmedi/],
    ["models/m is not found for API version v1beta, or is not supported for bidiGenerateContent.", 3, /“m” modeli/],
    ["You exceeded your current quota, please check your plan and billing details.", 3, /kotanız/],
    ["The service is currently unavailable.", 5, /yoğun/], ["KOPTU", 5, /internet bağlantınıza/]]) {
    const setups = google(() => reason), { ev, done } = live();
    await done;
    assert.equal(setups.length, tries, reason);
    const err = ev.filter((e) => e.type === "error").map((e) => e.message);
    assert.equal(err.length, 1); assert.match(err[0], /^Canlı Mod açılamadı: /); assert.match(err[0], says);
    const st = ev.filter((e) => e.type === "live_state");
    assert.equal(st.at(-1).active, false); assert.ok(!st.some((e) => e.state === "listening"));
  }
});

test("ret sebepleri PC ile aynı anlaşılır", () => {
  const cases = JSON.parse(fs.readFileSync(new URL("../fixtures/live_refusals.json", import.meta.url), "utf8"));
  for (const c of cases) assert.equal(refusalKind(c.reason), c.kind, c.reason);
  assert.match(refusalText(cases[2].reason, "x"), /model adını/); assert.doesNotMatch(refusalText(cases[0].reason, "x"), /model adını/);
});

const reply = (text) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }), { status: 200 });
const gem = () => new GeminiProvider({ name: "gemini", kind: "gemini", enabled: true, apiKey: "k", fast: "gemini-x", smart: "gemini-x", autoSwitch: false });

test("yazılı sohbet: reddedilen araç ayıklanır, kopan bağlantı yeniden denenir", async () => {
  const seen = [];
  globalThis.fetch = async (url, o) => {
    const names = JSON.parse(o.body).tools[0].functionDeclarations.map((d) => d.name); seen.push(names);
    if (seen.length === 1) throw new TypeError("Load failed");
    if (names.includes("kotu")) return new Response(JSON.stringify({ error: { code: 400, message: "* GenerateContentRequest.tools[0].function_declarations[1].parameters: yeni kural\n" } }), { status: 400 });
    return reply("Buyurun.");
  };
  const tools = ["iyi", "kotu"].map((name) => ({ name, description: name, parameters: { type: "object", properties: { x: { type: "string" } } } }));
  assert.equal((await gem().chat([{ role: "user", text: "merhaba" }], { tools })).text, "Buyurun.");
  assert.deepEqual(seen.map((n) => n.length), [2, 2, 2, 1]);
});

test("hiçbiri yanıt vermezse sebepler sade Türkçe yazılır", async () => {
  globalThis.fetch = async (url) => { if (/googleapis/.test(url)) return new Response('{"error":{"code":429,"message":"quota"}}', { status: 429 }); throw new TypeError("Failed to fetch"); };
  const r = new Router([]);
  r.providers = [gem(), new OpenAIProvider({ name: "freellmapi", baseURL: "http://localhost:3001/v1", apiKey: "", fast: "auto", smart: "auto" })];
  await assert.rejects(r.chat([{ role: "user", text: "merhaba" }]), (e) => {
    assert.match(e.say, /- \*\*Gemini:\*\* kullanım sınırı doldu; biraz sonra yeniden açılır\./);
    assert.match(e.say, /- \*\*FreeLLMAPI:\*\* program çalışmıyor \(localhost:3001 yanıt vermiyor\)\./);
    assert.doesNotMatch(e.say, /fetch|HTTP|\{/);
    return true;
  });
});
