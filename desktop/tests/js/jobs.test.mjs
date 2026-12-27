// Telefonda Canlı Mod her şeyi kontrol eder: arka plan işleri, ayarların sesle değişmesi, geç gelen sonuç (PC eşi: tests/test_jobs.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const JS = "../../jarvis/ui/static/js/";
const O = await import(JS + "options.js");
O.setOptions(JSON.parse(fs.readFileSync(new URL(JS + "options.json", import.meta.url), "utf8")));
const { Jobs, finishedText, isSlow, titleOf } = await import(JS + "jobs.js");
const { buildTools } = await import(JS + "tools.js");
const { WebLive } = await import(JS + "live-web.js");
const { loadSettings } = await import(JS + "store.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(10); } return false; };

test("ayar adları ve değerleri söylendiği gibi anlaşılır (PC ile aynı)", () => {
  const names = { wit: "wit", mizah: "wit", "mizah dozu": "wit", hitap: "address", "mikrofon hassasiyeti": "mic_sensitivity", hassasiyet: "mic_sensitivity", tema: "theme", "altyazı": "captions", "arayüz sesi": "", "ana beyin": "brain", "görüntü kalitesi": "quality", "ev konumu": "home_location", "arayüz sesleri": "ui_sounds", "saçma ayar": "", "varsayılan kart": "board", "ses çıkışı": "audio_output" };
  for (const [said, key] of Object.entries(names)) assert.equal(O.find(said), key, said);
  for (const said of ["api anahtarı", "şifre", "uzaktan erişim", "güvenlik modu", "remote", "token"]) assert.throws(() => O.find(said), O.OptionError, said);
  for (const [key, said, value] of [["wit", "çok", "çok"], ["wit", "AZ", "az"], ["mic_sensitivity", "yüksek", "high"], ["mic_sensitivity", "hassas", "high"], ["board", "esp32", "esp32:esp32:esp32"], ["board", "uno", "arduino:avr:uno"], ["captions", "kapalı", "never"], ["send_screen", "aç", true], ["send_screen", "Kapalı", false], ["idle_minutes", "2,5 dakika", 2.5], ["ui_volume", "%140", 100], ["live_provider", "chatgpt", "chatgpt"], ["brain", "claude", "claude"], ["theme", "klasik", "classic"], ["quality", "düşük", "low"], ["address", "", "efendim"], ["address", "patron", "patron"]]) assert.equal(O.parse(key, said), value, key + " " + said);
});

test("telefonun ayarı değişir, olmayan ve kilitli ayar dürüstçe söylenir", async () => {
  const s = loadSettings(), ui = { on: true }, seen = [];
  const d = { s, ui: Object.fromEntries(["camera_comments", "ui_sounds", "ui_volume", "quality", "theme"].map((k) => [k, { get: () => ui[k] ?? "film", set: (v) => { ui[k] = v; } }])), check: async (k, v) => (k === "live_provider" && v === "chatgpt" ? "PC bağlı değil." : ""), changed: (k, v) => { seen.push([k, v]); return k === "wit" ? "Not." : ""; } };
  let r = await O.run(d, "set", "hitap", "patron"); assert.ok(r.ok && s.address === "patron" && /patron/.test(r.text));
  r = await O.run(d, "set", "wit", "çok"); assert.ok(r.ok && s.wit === "çok" && /Not\./.test(r.text));
  r = await O.run(d, "set", "yanıtları seslendirme", "hiç"); assert.ok(r.ok && s.voice.speak === false, r.text);
  r = await O.run(d, "set", "listen_after", "0"); assert.ok(r.ok && s.voice.follow === false, r.text);
  r = await O.run(d, "set", "live_provider", "chatgpt"); assert.ok(!r.ok && /PC bağlı/.test(r.text) && s.live.provider !== "chatgpt");
  r = await O.run(d, "set", "brain", "openrouter"); assert.ok(!r.ok && /anahtar/.test(r.text));
  r = await O.run(d, "set", "tema", "klasik"); assert.ok(r.ok && ui.theme === "classic");
  r = await O.run(d, "set", "api anahtarı", "x"); assert.ok(!r.ok && r.text === O.LOCKED_TEXT);
  r = await O.run(d, "set", "varsayılan kart", "uno"); assert.ok(!r.ok && /bu cihazın ayarı değil/.test(r.text));
  r = await O.run(d, "list"); assert.match(r.text, /Mizah dozu: çok/); assert.match(r.text, /Hitap: “patron”/);
  assert.deepEqual(seen.map((x) => x[0]), ["address", "wit", "speak_replies", "listen_after", "theme"]);
  const page = { ...d, s: null }; r = await O.run(page, "set", "hitap", "x"); assert.ok(!r.ok);   // PC penceresi yalnız ekran ayarlarını bilir
});

test("uzun iş arka plana geçer, bitince haber verilir; durdurulan iş durur", async () => {
  const ev = [], told = [], J = new Jobs({ emit: (e) => ev.push(e), deliver: (j) => told.push(j) });
  let r = await J.run("kısa", "weather", async () => ({ text: "tamam", ok: true })); assert.equal(r.text, "tamam"); assert.equal(ev.length, 0);
  let open; const gate = new Promise((x) => { open = x; });
  r = await J.run(titleOf("delegate_task", { task: "robot kol yap" }), "delegate_task", async ({ note }) => { note("devre denetleniyor"); await gate; return { text: "hazır", ok: true }; }, { wait: 30 });
  assert.match(r.text, /Arka planda sürüyor/); assert.match(r.text, /devre denetleniyor/); assert.match(J.summary(), /robot kol/); assert.equal(J.find("robot").length, 1);
  open(); assert.ok(await until(() => told.length)); assert.match(finishedText(told[0]), /^\[iş bitti\]/); assert.equal(ev.at(-1).state, "done");
  r = await J.run("proje", "make_project", () => new Promise(() => {}), { wait: 10 }); J.cancel(); assert.ok(await until(() => told.length === 2));
  assert.equal(told[1].state, "cancelled"); assert.match(finishedText(told[1]), /durduruldu/);
  r = await J.run("hatalı", "x", async () => { throw new Error("olmadı"); }); assert.ok(r.ok === false && r.text === "olmadı");
  let asking = true; setTimeout(() => { asking = false; }, 150);
  r = await J.run("onay", "x", async () => { await wait(200); return { text: "onaylandı", ok: true }; }, { wait: 120, asking: () => asking }); assert.equal(r.text, "onaylandı");
  assert.ok(isSlow("make_project") && !isSlow("weather"));
});

function client(tools, extra = {}) {
  const sent = [], ev = [];
  const c = new WebLive({ apiKey: "k", emit: (e) => ev.push(e), tools, systemPrompt: "x", toolCtx: { emit: (e) => ev.push(e) }, confirm: async () => true, ...extra });
  Object.assign(c, { send: (m) => sent.push(m), state: "listening", lastUserAt: -1e9, lateNotes: [], running: 0, dropped: new Set(), muteUntil: 0, jobs: extra.jobs || new Jobs({ emit: (e) => ev.push(e) }), isPlaying: () => false });
  return { c, sent, ev };
}

test("Canlı Mod: uzun iş konuşmayı bekletmez, sonucu söz arasında modele gider", async () => {
  let open; const gate = new Promise((r) => { open = r; });
  const tools = [{ name: "delegate_task", description: "", parameters: {}, run: async (a, ctx) => { ctx.note("yazıyor"); await gate; return a.task + " hazır"; } }, { name: "tap", description: "", parameters: {}, run: async () => "dokundu" }];
  const { c, sent } = client(tools), J = c.jobs, run = J.run.bind(J);
  J.run = (t, n, f, o) => run(t, n, f, { ...o, wait: 40 });
  await c.runTools([{ id: "1", name: "delegate_task", args: { task: "robot" } }, { id: "2", name: "tap", args: {} }]);
  const R = sent.find((m) => m.toolResponse).toolResponse.functionResponses;
  assert.deepEqual(R.map((x) => x.id), ["1", "2"]); assert.match(R[0].response.result, /Arka planda/); assert.equal(R[1].response.result, "dokundu"); assert.equal(c.state, "listening");
  c.lastUserAt = performance.now(); open(); await wait(150);
  assert.ok(!sent.some((m) => m.realtimeInput?.text), "kullanıcı konuşurken araya girmemeli");
  c.lastUserAt = -1e9; assert.ok(await until(() => sent.some((m) => /\[iş bitti\][^]*robot hazır/.test(m.realtimeInput?.text || ""))));
  c.state = "off";
});

test("sunucunun vazgeçtiği çağrıya yanıt gitmez, uzun işin sonucu kaybolmaz", async () => {
  const tools = [{ name: "make_project", description: "", parameters: {}, run: async () => { await wait(60); return "proje hazır"; } }];
  const { c, sent } = client(tools);
  const p = c.runTools([{ id: "9", name: "make_project", args: {} }]); c.dropped.add("9"); await p;
  assert.ok(!sent.some((m) => m.toolResponse));
  assert.ok(await until(() => sent.some((m) => /proje hazır/.test(m.realtimeInput?.text || "")))); c.state = "off";
});

test("beni dinleme: süre boyunca sessizlik gider, yazınca açılır", async () => {
  const { c, sent, ev } = client([]);
  c.mute(60000, 0); assert.ok(c.muted());
  c.onMic(new Int16Array(160).fill(900), 0.5);
  assert.ok(Buffer.from(sent.at(-1).realtimeInput.audio.data, "base64").every((b) => b === 0));
  assert.match(ev.at(-1).note || ev.at(-1).text || "", /1 dakika kapalı/);
  c.sendText("merhaba"); assert.ok(!c.muted()); clearTimeout(c.muteT); c.state = "off";
});

test("Canlı Mod bütün araçları görür; sayı sınırı aşılmaz", () => {
  const all = buildTools(), names = (L) => L.map((t) => t.name);
  const { c } = client(all); c.pcTools = new Set(); c.pcSpecs = [];
  const local = names(c.toolDecls());
  for (const n of ["jarvis_settings", "live_control", "background_tasks", "delegate_task", "voice_control", "os_control", "make_3d_model", "set_reminder", "find_places", "pi_gpio", "upgrade_self", "end_live"]) assert.ok(local.includes(n), n);
  for (const n of ["design_3d", "arduino_project", "simulate_circuit"]) assert.ok(!local.includes(n), n);
  // PC bağlıyken: PC araçları + telefonun kendi araçları
  const pc = JSON.parse(fs.readFileSync(new URL("../fixtures/pc_tools.json", import.meta.url), "utf8")).map((name) => ({ name, description: "", parameters: { type: "object", properties: {} } }));
  c.pcSpecs = pc; c.pcTools = new Set(pc.map((t) => t.name));
  const both = names(c.toolDecls());
  assert.ok(both.length <= 128, String(both.length)); assert.equal(new Set(both).size, both.length);
  assert.ok(both.includes("arduino_upload") && both.includes("jarvis_settings") && both.includes("delegate_task") && !both.includes("pc_task"));
});
