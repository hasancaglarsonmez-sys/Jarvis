// Canlı Mod'da 3D: ses modeli yalnızca isteği söyler, tarifi metin modeli yazar; <ctrl46> sızıntısı ayıklanır.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { buildTools, designSpec } = await import("../../jarvis/ui/static/js/tools.js");
const { stripCtrl } = await import("../../jarvis/ui/static/js/live-web.js");
const DRONE = fs.readFileSync(new URL("../fixtures/drone.json", import.meta.url), "utf8");

test("Canlı Mod araçları: büyük tarifli design_3d yerine sade make_3d_model", () => {
  const T = Object.fromEntries(buildTools().map((t) => [t.name, t]));
  assert.equal(T.design_3d.noLive, true);
  assert.equal(T.make_3d_model.liveOnly, true);
  assert.deepEqual(T.make_3d_model.parameters.required, ["request"]);
});

test("designSpec: bozuk tarifte hatayı söyleyip düzelttirir", async () => {
  const seen = [];
  const answers = ["Elbette efendim: {bozuk", "```json\n" + DRONE + "\n```"];
  const router = { chat: async (msgs, o) => { seen.push({ n: msgs.length, tier: o.tier, last: msgs.at(-1).text }); return { text: answers.shift() }; } };
  const r = await designSpec("dört pervaneli drone", { router });
  assert.ok(r.spec && r.spec.parts.length > 3, "geçerli tarif dönmeli");
  assert.equal(seen.length, 2);
  assert.equal(seen[0].tier, "smart");
  assert.match(seen[1].last, /geçersiz/);
  assert.match(await designSpec("x", { router: { chat: async () => ({ text: "yok" }) } }), /^HATA: Tasarım tarifi oluşturulamadı/);
  assert.match(await designSpec("x", {}), /yapay zekâ sağlayıcısı yok/);
});

test("stripCtrl: ses modelinin iç belirteçleri gösterilmez", () => {
  assert.equal(stripCtrl("<ctrl46><ctrl46>"), "");
  assert.equal(stripCtrl("Hazırlıyorum<ctrl46>, efendim."), "Hazırlıyorum, efendim.");
  assert.equal(stripCtrl(undefined), "");
});

test("Canlı Mod hızı: kamera karesi boşta seyrek, konuşurken/iş yaparken saniyede bir", async () => {
  const { camFrameDue, LIVE_THINKING } = await import("../../jarvis/ui/static/js/live-web.js");
  const base = { now: 100000, talking: false, acting: false, lastUser: 0, sentAt: 99000, moved: false, nudge: false };
  assert.equal(camFrameDue(base), false, "boşta, sahne aynı, 1 sn önce gönderildi");
  assert.equal(camFrameDue({ ...base, sentAt: 96000 }), true, "3 sn doldu");
  assert.equal(camFrameDue({ ...base, talking: true }), true);
  assert.equal(camFrameDue({ ...base, acting: true }), true);
  assert.equal(camFrameDue({ ...base, lastUser: 97000 }), true, "az önce konuştu");
  assert.equal(camFrameDue({ ...base, moved: true }), true, "sahne değişti");
  assert.deepEqual(LIVE_THINKING, { thinkingBudget: 0 });
});
