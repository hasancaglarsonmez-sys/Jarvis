// Veri aktarımı: telefon ⇄ PC paketi ve yedek dosyası (kurulumda taşımak için).
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { memory, pcCache, loadSettings } = await import("../../jarvis/ui/static/js/store.js");
const { exportBundle, importBundle, summary } = await import("../../jarvis/ui/static/js/transfer.js");

const T0 = Date.now() - 7200000;

test("telefon yedeği: sohbet + hafıza + ev bilgileri; anahtarlar yalnızca istenirse", async () => {
  store.clear();
  const s = loadSettings();
  s.address = "patron"; s.home = { people: "ben ve Pamuk" };
  s.providers[0].apiKey = "AIza-telefon";
  memory.push("user", "telefonda: alarm kur", { sync: false });
  memory.add("Kedinin adı Pamuk");
  const b = await exportBundle(s);
  assert.equal(b.kind, "jarvis-backup"); assert.equal(b.from, "phone");
  assert.deepEqual(b.history.map((h) => h.text), ["telefonda: alarm kur"]);
  assert.deepEqual(b.facts.map((f) => f.text), ["Kedinin adı Pamuk"]);
  assert.equal(b.profile.address, "patron");
  assert.equal(b.keys, undefined, "anahtar istenmedi");
  assert.deepEqual((await exportBundle(s, { keys: true })).keys[0], { name: "gemini", api_key: "AIza-telefon", base_url: s.providers[0].baseURL });
});

test("yeni telefona yükleme: her şey gelir, ikinci yükleme çoğaltmaz, dolu ayar ezilmez", async () => {
  store.clear();
  const backup = { kind: "jarvis-backup", version: 1, from: "phone",
    history: [{ role: "user", text: "eski telefonda soru", t: T0 }, { role: "assistant", text: "Yanıt, efendim.", t: T0 + 500 }],
    facts: [{ text: "Garajda Arduino Mega var" }],
    profile: { address: "patron", wit: "çok", persona_note: "", home: { location: "İzmir" } },
    keys: [{ name: "gemini", api_key: "AIza-eski" }] };
  const s = loadSettings();
  memory.push("user", "yeni telefonda ilk mesaj", { sync: false });
  const r = await importBundle(s, backup);
  assert.deepEqual(r, { history: 2, facts: 1, profile: true, keys: ["gemini"], projects: 0 });
  assert.deepEqual(memory.history().map((h) => h.text), ["eski telefonda soru", "Yanıt, efendim.", "yeni telefonda ilk mesaj"]);
  assert.equal(loadSettings().providers[0].apiKey, "AIza-eski", "kaydedildi");
  assert.equal(loadSettings().home.location, "İzmir");
  const again = await importBundle(loadSettings(), { ...backup, keys: [{ name: "gemini", api_key: "BAŞKA" }], profile: { address: "x" } });
  assert.deepEqual(again, { history: 0, facts: 0, profile: false, keys: [], projects: 0 });
  assert.equal(loadSettings().providers[0].apiKey, "AIza-eski");
  assert.equal(summary(again), "Yeni bir şey yoktu; her şey zaten aktarılmış.");
  assert.match(summary(r), /2 mesaj, 1 hafıza bilgisi, kişilik ve ev bilgileri, API anahtarı \(gemini\) aktarıldı/);
  await assert.rejects(importBundle(s, { kind: "başka" }), /Jarvis yedek dosyası değil/);
});

test("PC'den al: PC'nin konuşmaları ve hafızası PC kopyasına gider (telefonun kendi geçmişine karışmaz)", async () => {
  store.clear();
  const s = loadSettings();
  const pc = { kind: "jarvis-backup", version: 1, from: "pc",
    history: [{ role: "user", text: "PC'de: Spotify aç", t: T0 }, { role: "assistant", text: "Açtım.", t: T0 + 900 }],
    facts: [{ id: 3, text: "Masaüstünde RTX 4070 var" }], profile: { address: "efendim", home: {} } };
  const r = await importBundle(s, pc);
  assert.equal(r.history, 2); assert.equal(r.facts, 1);
  assert.deepEqual(pcCache.history().map((h) => h.text), ["PC'de: Spotify aç", "Açtım."]);
  assert.deepEqual(pcCache.facts(), [{ id: 3, text: "Masaüstünde RTX 4070 var" }]);
  assert.equal(memory.history().length, 0);
  const again = await importBundle(s, pc);
  assert.equal(again.history, 0); assert.equal(again.facts, 0);
  assert.equal(pcCache.history().length, 2);
});
