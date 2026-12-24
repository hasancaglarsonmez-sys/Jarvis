// Telefon sohbet geçmişi: uzun tutulur, şimdiki söz modele iki kez gitmez, eski konuşmada arama.
import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { if (String(v).length > 200000) throw new Error("QuotaExceededError"); store.set(k, String(v)); },
  removeItem: (k) => store.delete(k),
};
const { memory, historyFor } = await import("../../jarvis/ui/static/js/store.js");

test("geçmiş 40 mesajla sınırlı değil; kota dolunca kırpar", () => {
  memory.clearHistory();
  for (let i = 0; i < 150; i++) memory.push(i % 2 ? "assistant" : "user", "mesaj " + i);
  assert.equal(memory.history().length, 150);
  assert.equal(memory.history()[0].text, "mesaj 0");
  memory.clearHistory();
  for (let i = 0; i < 400; i++) memory.push("user", "x".repeat(900) + i);   // ~360 KB: kota
  const n = memory.history().length;
  assert.ok(n >= 50 && n < 400, "kota dolunca daha az tutmalı: " + n);
  assert.ok(memory.history().at(-1).text.endsWith("399"), "en yeni mesaj kaybolmamalı");
});

test("historyFor: şimdiki söz hariç, birleştirme, yanıtsız söz", () => {
  const h = [
    { role: "assistant", text: "[Web ajanı] baştaki not" },
    { role: "user", text: "alarm modülü yap" },
    { role: "assistant", text: "yazıyorum" },
    { role: "assistant", text: "[Kendini geliştirme] Alarm kuruldu efendim." },
    { role: "user", text: "kapanmadan önce sordum" },
    { role: "user", text: "şimdiki soru" },
  ];
  const out = historyFor(h, 30, "şimdiki soru");
  assert.equal(out[0].text, "alarm modülü yap");
  assert.match(out[1].text, /yazıyorum[\s\S]*Alarm kuruldu/);
  assert.equal(out[2].text, "kapanmadan önce sordum");
  assert.match(out[3].text, /yanıt veremedim/);
  assert.ok(!out.some((m) => m.text === "şimdiki soru"));
});

test("searchHistory: Türkçe büyük/küçük harf, en çok eşleşen önce", () => {
  memory.clearHistory();
  memory.push("user", "İstanbul ofisinde ışıkları aç");
  memory.push("assistant", "[Kendini geliştirme] Alarm kuruldu efendim.");
  memory.push("user", "bugün hava nasıl");
  assert.equal(memory.searchHistory("ALARM")[0].text, "[Kendini geliştirme] Alarm kuruldu efendim.");
  assert.equal(memory.searchHistory("istanbul IŞIK")[0].text, "İstanbul ofisinde ışıkları aç");
  assert.deepEqual(memory.searchHistory("uzay gemisi"), []);
});

test("sohbet ekranı: PC ve cihaz geçmişi zamana göre birleşir, tekrar yok", async () => {
  const { mergeHistory } = await import("../../jarvis/ui/static/js/store.js");
  const local = [{ role: "user", text: "alarm modülü kuralım", t: 1000 }, { role: "assistant", text: "Kurdum.", t: 2000 }, { role: "user", text: "canlı modda sordum", t: 5000 }];
  const pc = [{ role: "user", text: "PC'de bir şey", t: 3000 }, { role: "assistant", text: "Tamam", t: 3500 }, { role: "user", text: "canlı modda sordum", t: 5050 }];
  const m = mergeHistory(local, pc);
  assert.deepEqual(m.map((h) => h.text), ["alarm modülü kuralım", "Kurdum.", "PC'de bir şey", "Tamam", "canlı modda sordum"]);
  assert.ok(m.every((h) => !("_s" in h)));
  // eski PC (zaman yok): hiçbir mesaj kaybolmaz
  assert.equal(mergeHistory(local, [{ role: "user", text: "eski" }]).length, 4);
  assert.equal(mergeHistory(Array.from({ length: 150 }, (_, i) => ({ role: "user", text: "m" + i, t: i + 1 })), [], 100).length, 100);
});

test("yeniden bağlanınca ekran silinmez: yalnızca eksik son mesajlar eklenir", async () => {
  const { historyPlan, histKey } = await import("../../jarvis/ui/static/js/store.js");
  const hist = [{ role: "user", text: "a" }, { role: "assistant", text: "b" }, { role: "user", text: "c" }, { role: "assistant", text: "d" }];
  const keys = (l) => l.map(histKey);
  assert.deepEqual(historyPlan([], hist), { full: true, items: hist });
  // ekranda a,b,c var (+ kartlar): yalnızca d eklenir
  assert.deepEqual(historyPlan(keys(hist.slice(0, 3)), hist), { full: false, items: [hist[3]] });
  // ekranda her şey var: hiçbir şey eklenmez, silinmez
  assert.deepEqual(historyPlan(keys(hist), hist), { full: false, items: [] });
  // geçmiş boş geldi (eski/boş arka uç): ekran korunur
  assert.deepEqual(historyPlan(keys(hist), []), { full: false, items: [] });
  // ekranda yazılı olmayan daha eski mesajlar geldi (açılışta PC geçmişi sonradan geldi): baştan çiz
  assert.equal(historyPlan(keys([hist[2], hist[3]]), hist).full, true);
  // bambaşka bir konuşma: baştan çiz
  assert.equal(historyPlan([histKey({ role: "user", text: "zzz" })], hist).full, true);
  // PC'nin eklediği "[Kendini geliştirme] " öneki eşleşmeyi bozmaz
  assert.equal(histKey({ role: "assistant", text: "[Kendini geliştirme] Kuruldu" }), histKey({ role: "assistant", text: "Kuruldu" }));
});

test("outbox: PC yokken biriken konuşmalar bağlanınca PC'ye gider, hata olursa kaybolmaz", async () => {
  const { outbox, flushOutbox } = await import("../../jarvis/ui/static/js/store.js");
  memory.clearHistory(); outbox.clear();
  memory.push("user", "Canlı modda alarm modülü kurduk");
  memory.push("assistant", "Kuruldu, efendim.");
  memory.push("assistant", "yalnız bu cihazda", { sync: false });
  outbox.add({ role: "fact", text: "Kedinin adı Pamuk", t: 1 });
  assert.equal(outbox.list().length, 3);
  // PC'ye ulaşılamıyor: kayıtlar silinmez
  await assert.rejects(flushOutbox(async () => { throw new Error("ağ yok"); }));
  assert.equal(outbox.list().length, 3);
  const calls = [];
  const sent = await flushOutbox(async (path, o) => { calls.push([path, o.body]); return { ok: true }; });
  assert.equal(sent, 3);
  assert.equal(outbox.list().length, 0);
  assert.deepEqual(calls.map((c) => c[0]), ["/api/history", "/api/memory"]);
  assert.deepEqual(calls[0][1].items.map((i) => i.text), ["Canlı modda alarm modülü kurduk", "Kuruldu, efendim."]);
  assert.equal(calls[1][1].text, "Kedinin adı Pamuk");
});

test("outbox.seed: eski telefon konuşmaları bir kez gönderilecekler listesine girer", async () => {
  const { outbox } = await import("../../jarvis/ui/static/js/store.js");
  localStorage.removeItem("jarvis.outbox.seeded"); outbox.clear(); memory.clearHistory();
  memory.push("user", "eski söz", { sync: false });
  outbox.seed();
  assert.deepEqual(outbox.list().map((i) => i.text).filter((t) => t === "eski söz"), ["eski söz"]);
  outbox.clear(); outbox.seed();
  assert.equal(outbox.list().length, 0, "ikinci kez eklenmemeli");
});

test("telefon araçları: hafıza ve konuşma araması PC'yi de kapsar", async () => {
  const { outbox } = await import("../../jarvis/ui/static/js/store.js");
  const { buildTools } = await import("../../jarvis/ui/static/js/tools.js");
  const T = Object.fromEntries(buildTools().map((t) => [t.name, t]));
  memory.clearHistory(); outbox.clear();
  memory.push("user", "telefonda konuştuk: garaj sensörü", { sync: false });
  const posted = [];
  const pc = { connected: true, api: async (path, o = {}) => {
    if (path === "/api/memory" && o.method === "POST") { posted.push(o.body.text); return { id: 9 }; }
    if (path === "/api/memory") return [{ id: 3, text: "PC'de kayıtlı: garaj kapısı kodu yok" }];
    if (path.startsWith("/api/history/search")) return [{ role: "assistant", text: "PC'de konuştuk: garaj alarmı kuruldu", t: 5 }];
    throw new Error("beklenmeyen " + path);
  } };
  assert.match(await T.remember.run({ fact: "Garaj alarmı gece açık" }, { pc }), /Kaydedildi/);
  assert.deepEqual(posted, ["Garaj alarmı gece açık"]);
  assert.equal(outbox.list().length, 0, "PC'ye yazıldıysa bekleyen kalmaz");
  assert.match(await T.recall.run({ query: "garaj" }, { pc }), /PC#3: PC'de kayıtlı/);
  const found = await T.conversation_search.run({ query: "garaj" }, { pc });
  assert.match(found, /telefonda konuştuk/); assert.match(found, /PC'de konuştuk: garaj alarmı/);
  // PC yokken: yerelde kalır, PC'ye gönderilecekler listesine girer
  await T.remember.run({ fact: "Sabah 7'de uyandır" }, { pc: null });
  assert.deepEqual(outbox.list().map((i) => [i.role, i.text]), [["fact", "Sabah 7'de uyandır"]]);
});

test("pcCache: PC konuşmaları telefonda saklanır, PC kapalıyken de aranır ve bağlamda olur", async () => {
  const { pcCache, mergeHistory } = await import("../../jarvis/ui/static/js/store.js");
  const { buildTools } = await import("../../jarvis/ui/static/js/tools.js");
  pcCache.clear(); memory.clearHistory();
  const T0 = Date.now() - 3600000;
  // ilk bağlantı: PC son 2 mesajı gönderdi
  pcCache.mergeHistory([{ role: "user", text: "PC'de: alarm modülünü kur", t: T0 }, { role: "assistant", text: "Alarm modülü kuruldu.", t: T0 + 1000 }]);
  // sonraki bağlantıda PC yalnızca daha yeni mesajları gönderse bile eskiler kaybolmaz, tekrar edenler çoğalmaz
  pcCache.mergeHistory([{ role: "assistant", text: "Alarm modülü kuruldu.", t: T0 + 1000 }, { role: "user", text: "PC'de: Spotify aç", t: T0 + 60000 }]);
  pcCache.append("assistant", "Açtım.", T0 + 61000);
  assert.deepEqual(pcCache.history().map((h) => h.text), ["PC'de: alarm modülünü kur", "Alarm modülü kuruldu.", "PC'de: Spotify aç", "Açtım."]);
  pcCache.setFacts([{ id: 4, text: "Garajda Arduino Mega var" }]);
  // PC bağlı değil: araçlar telefondaki kopyayı kullanır
  const Tl = Object.fromEntries(buildTools().map((t) => [t.name, t]));
  assert.match(await Tl.conversation_search.run({ query: "alarm modülü" }, { pc: null }), /PC'de: alarm modülünü kur/);
  assert.match(await Tl.recall.run({ query: "arduino" }, { pc: null }), /PC#4: Garajda Arduino Mega var/);
  // telefondaki sohbet + PC konuşmaları zaman sırasıyla tek akış
  memory.push("user", "telefonda yeni soru", { sync: false });
  const merged = mergeHistory(memory.history(), pcCache.history(), 400);
  assert.equal(merged.at(-1).text, "telefonda yeni soru");
  assert.equal(merged[0].text, "PC'de: alarm modülünü kur");
});
