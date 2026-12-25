// Canlı Mod'da 3D: ses modeli yalnızca isteği söyler, tarifi metin modeli yazar; <ctrl46> sızıntısı ayıklanır.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { buildTools, designSpec, DESIGN } = await import("../../jarvis/ui/static/js/tools.js");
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
  assert.equal(seen[0].tier, "fast", "kullanıcı beklerken hızlı model, az düşünme");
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

test("designSpec: zaman aşımında bir kez daha (sade) dener; kota doluysa beklemez; ilerleme bildirir", async () => {
  const keep = { ...DESIGN };
  DESIGN.timeout = 40;
  try {
    const seen = [], events = [];
    const router = { chat: (msgs, o) => {
      seen.push(msgs.at(-1).text);
      if (seen.length === 1) return new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
      for (const ch of DRONE.match(/[\s\S]{1,200}/g)) o.onText(ch);
      return Promise.resolve({ text: DRONE });
    } };
    const r = await designSpec("drone", { router, emit: (e) => events.push(e) });
    assert.ok(r.spec, "ikinci denemede tarif gelmeli");
    assert.equal(seen.length, 2);
    assert.match(seen[1], /sade tut/);
    assert.ok(events.some((e) => e.type === "model3d_progress" && e.parts > 0), "ilerleme olayı");
    let n = 0;
    const quota = { chat: async () => { n++; throw new Error("Tüm sağlayıcılar başarısız oldu:\n- gemini: ücretsiz modellerin kotası şu an dolu (gemini-flash-latest). En erken 14:05'te açılıyor."); } };
    const q = await designSpec("drone", { router: quota });
    assert.equal(n, 1, "kota doluyken yeniden denenmez");
    assert.match(q, /^HATA: Tasarım tarifi oluşturulamadı: gemini: ücretsiz modellerin kotası/);
  } finally { Object.assign(DESIGN, keep); }
});
