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
