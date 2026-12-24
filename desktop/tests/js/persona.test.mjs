// Jarvis kişiliği ve ev bilgileri (telefon tarafı).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PERSONA, personaBlock, homeBlock, updateHome, HOME_KEYS } from "../../jarvis/ui/static/js/persona.js";

test("kişilik bloğu: hitap ve mizah dozu", () => {
  const p = personaBlock({ address: "patron", wit: "çok", note: "sabahları kısa konuş" });
  assert.ok(p.startsWith("## Kimliğin: J.A.R.V.I.S."));
  assert.match(p, /kullanıcıya "patron" de/);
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
