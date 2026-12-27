// Jarvis kişiliği ve ev bilgileri (telefon tarafı).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PERSONA, denies, personaBlock, personaReminder, homeBlock, updateHome, HOME_KEYS } from "../../jarvis/ui/static/js/persona.js";
import { historyFor } from "../../jarvis/ui/static/js/store.js";

test("kişilik bloğu: hitap ve mizah dozu", () => {
  const p = personaBlock({ address: "patron", wit: "çok", note: "sabahları kısa konuş" });
  assert.ok(p.startsWith("## Kimliğin: J.A.R.V.I.S."));
  assert.match(p, /kullanıcıya "patron" de \(her yanıtta en az bir kez\)/);
  // örneklerin hepsi hitapla: model hitabı örneklerden öğrenir
  assert.match(p, /"Hemen, patron\. Ses yüzde kırkta/);
  assert.match(p, /"Her zaman, patron\."/);
  assert.ok(!p.includes("{HITAP}") && !p.includes("{Hitap}"));
  assert.match(personaBlock({ address: "iyi dostum" }), /"İyi dostum, toplantınıza/);   // Türkçe büyük İ
  assert.match(p, /Mizah dozu: yüksek/);
  assert.match(p, /sabahları kısa konuş/);
  assert.match(personaBlock({ address: "  " }), /"efendim"/);
  assert.match(PERSONA, /ASLA söyleme/);
});

test("ev bilgileri: ekle, tekrar etme, değiştir, sil", () => {
  let h = updateHome({}, "people", "eşim Ayşe");
  h = updateHome(h, "people", "kedimiz Pamuk");
  h = updateHome(h, "people", "KEDİMİZ PAMUK".toLocaleLowerCase("tr"));
  assert.equal(h.people, "eşim Ayşe\nkedimiz Pamuk");
  assert.deepEqual(Object.keys(h).sort(), [...HOME_KEYS].sort());
  assert.match(homeBlock(h), /- Evde yaşayanlar: eşim Ayşe \/ kedimiz Pamuk/);
  assert.equal(updateHome(h, "people", "yalnızım", "replace").people, "yalnızım");
  assert.equal(updateHome(h, "people", "", "clear").people, "");
  assert.equal(homeBlock({}), "");
  assert.throws(() => updateHome(h, "garaj", "x"), /Bilinmeyen bölüm/);
});

test("son hatırlatma: istemin sonuna, hitapla", () => {
  const r = personaReminder({ address: "patron" });
  assert.match(r, /^## Son hatırlatma/);
  assert.match(r, /HER yanıtta en az bir kez "patron"/);
  assert.match(personaReminder({}), /"efendim"/);
});

test("\"Jarvis değilim, ChatGPT'yim\": yakalanır ve modele örnek olarak verilmez (Python ile ortak liste)", () => {
  const rows = JSON.parse(readFileSync(new URL("../fixtures/identity.json", import.meta.url), "utf8"));
  assert.deepEqual(rows.wrong.filter((s) => !denies(s)), []);
  assert.deepEqual(rows.fine.filter((s) => denies(s)), []);
  assert.deepEqual(historyFor([{ role: "user", text: "Selam" }, { role: "assistant", text: rows.wrong[0] }, { role: "assistant", text: "Buyurun, efendim." }]),
    [{ role: "user", text: "Selam" }, { role: "assistant", text: "Buyurun, efendim." }]);
});
