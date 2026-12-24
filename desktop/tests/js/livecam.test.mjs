// Canlı Mod kamerası: sahne değişimi → kendiliğinden yorum zamanlaması; telefon Canlı Modu kamera
// açıkken PC ekranı yerine kamerayı gönderir.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.performance ??= { now: () => Date.now() };
const { SceneWatch, sceneDiff, grayThumb, CAM_NUDGE, THUMB_W, THUMB_H } = await import("../../jarvis/ui/static/js/livecam.js");
const { WebLive } = await import("../../jarvis/ui/static/js/live-web.js");

const N = THUMB_W * THUMB_H;
const flat = (v) => new Uint8Array(N).fill(v);
const noisy = (v, amp = 3) => Uint8Array.from({ length: N }, (_, i) => v + ((i * 7) % (amp * 2 + 1)) - amp);

test("sceneDiff ve grayThumb", () => {
  assert.equal(sceneDiff(flat(10), flat(40)), 30);
  assert.equal(sceneDiff(flat(10), new Uint8Array(3)), 255);
  assert.deepEqual([...grayThumb(Uint8ClampedArray.from([255, 255, 255, 255, 255, 0, 0, 255]))], [255, 76]);
});

test("yeni sahne yerleşince yorum; ısınma, ara, sessizlik ve 'Jarvis konuşuyor' beklenir", () => {
  const w = new SceneWatch();
  w.reset(1);
  let t = 1;
  const at = (thumb, o = {}) => w.check(thumb, { now: (t += 1000), idle: true, lastUser: 0, ...o });
  assert.equal(at(noisy(60)), false);                 // ilk kare taban
  for (let i = 0; i < 3; i++) assert.equal(at(noisy(61)), false, "küçük kıpırtı yeni sahne değil");
  assert.equal(at(flat(140)), false, "ısınma (8 sn) dolmadan yorum yok");
  for (let i = 0; i < 4; i++) at(noisy(61));
  assert.equal(at(flat(140)), false, "sahne henüz yerleşmedi (önceki kareden çok farklı)");
  assert.equal(at(flat(141)), true, "yerleşen yeni sahne → yorum");
  assert.equal(at(flat(30)), false);
  assert.equal(at(flat(30)), false, "25 sn dolmadan ikinci yorum yok");
  t += 25000;
  assert.equal(at(flat(31), { idle: false }), false, "Jarvis konuşurken yorum yok");
  assert.equal(at(flat(31), { lastUser: t }), false, "kullanıcı az önce konuştu");
  assert.equal(at(flat(31)), true);
});

test("telefon Canlı Modu: kamera açıkken kamera karesi gider, ekran değil; sahne değişince yorum notu", async () => {
  const sent = [], ev = [];
  const l = new WebLive({ apiKey: "k", emit: (e) => ev.push(e), tools: [], pc: { screenshot: async () => { throw new Error("ekran istenmemeli"); } } });
  l.ws = { readyState: 1 };
  l.state = "listening";
  l.send = (m) => sent.push(m);
  l.camera_ = { on: true, facing: "user", grab: () => ({ data: "CAMJPEG", thumb: flat(90) }), stop() {} };
  l.watch = { check: () => true };
  l.startVideo();
  await new Promise((r) => setTimeout(r, 20));
  l.stopVideo();
  assert.equal(sent[0].realtimeInput.video.data, "CAMJPEG");
  assert.equal(sent[1].realtimeInput.text, CAM_NUDGE);
  assert.ok(!ev.some((e) => e.type === "user_message"), "not kullanıcı mesajı olarak görünmez");
  // yorum kapalıyken not gitmez
  sent.length = 0;
  l.camComment = false;
  l.startVideo();
  await new Promise((r) => setTimeout(r, 20));
  l.stopVideo();
  assert.deepEqual(sent.map((m) => Object.keys(m.realtimeInput)[0]), ["video"]);
});
