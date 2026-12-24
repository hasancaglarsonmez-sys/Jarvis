// Yankı koruması (js/echo.js) — Python tarafıyla (jarvis/voice/echo.py) aynı kurallar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EchoGate, isEcho, TAIL_MS } from "../../jarvis/ui/static/js/echo.js";

test("Jarvis konuşurken kendi yankısı geçmez, sustuktan sonra serbest", () => {
  const g = new EchoGate({ minBarge: 1200 });
  let t = 0;
  for (let i = 0; i < 30; i++) { t += 100; assert.deepEqual(g.process("e", 2400, 8000, true, t), []); }
  assert.ok(g.threshold() > 2400 * 1.8);
  assert.deepEqual(g.process("e", 2400, 0, false, t + 300), []);          // kuyruk süresi
  assert.deepEqual(g.process("u", 500, 0, false, t + TAIL_MS + 100), ["u"]);
});

test("kullanıcı yüksek sesle araya girince sözün başıyla birlikte geçer", () => {
  const g = new EchoGate({ minBarge: 1200 });
  let t = 0;
  for (let i = 0; i < 20; i++) { t += 100; g.process("e", 1500, 6000, true, t); }
  const th = g.threshold();
  assert.deepEqual(g.process("a", th * 1.5, 6000, true, t + 100), []);
  assert.deepEqual(g.process("b", th * 1.6, 6000, true, t + 200), []);   // konuşurken iki parça yetmez
  const out = g.process("c", th * 1.4, 6000, true, t + 300);
  assert.equal(out.at(-1), "c"); assert.ok(out.includes("a"));
  assert.deepEqual(g.process("d", th * 0.9, 6000, true, t + 400), ["d"]);
});

test("hoparlörü izleyen yüksek yankı araya girme sayılmaz; kullanıcı yine girebilir", () => {
  const g = new EchoGate({ minBarge: 1200 });
  let t = 0, sent = [];
  const outs = Array(3).fill([3000, 7000, 5000, 9000, 4000, 8000, 6000, 9500, 3500, 7500]).flat();
  for (const o of outs) { t += 100; sent = sent.concat(g.process("e", o * 0.9, o, true, t)); }
  assert.ok(sent.filter((x) => x === "e").length <= 3, "kendi sesini kullanıcı sanmamalı");
  assert.ok(g.coupling > 0.6);
  let got = [];
  for (let k = 0; k < 5; k++) { t += 100; got = got.concat(g.process("u", 22000 + (k % 2) * 3000, 6000, true, t)); }
  assert.ok(got.includes("u"));
  const g2 = new EchoGate();
  for (const o of [3000, 7000, 5000, 9000, 4000, 8000, 6000, 9500]) g2.pairs.push([o * 0.9, o]);
  assert.ok(g2.echoLike());
  g2.pairs = [3000, 7000, 5000, 9000, 4000, 8000, 6000, 9500].map((o, k) => [k % 3 ? 14000 : 6000, o]);
  assert.ok(!g2.echoLike());
  const g3 = new EchoGate({ coupling: 1.2 }); assert.equal(g3.coupling, 1.2);
  const c0 = g3.coupling; g3.penalize(); assert.ok(g3.coupling > c0);
});

test("metin yankı filtresi", () => {
  const said = ["Spotify'ı açtım efendim, şimdi Daft Punk çalıyor.", "Başka bir isteğiniz var mı?"];
  assert.ok(isEcho("spotify'ı açtım efendim şimdi daft punk", said, true));
  assert.ok(!isEcho("YouTube'u aç", said, true));
  assert.ok(!isEcho("evet", said, true));
  assert.ok(!isEcho("Daft Punk'ın başka bir şarkısını çal", said, false));
  assert.ok(!isEcho("İstanbul'da 12 derece mi", ["İstanbul'da hava 12 derece."], false));
  assert.ok(isEcho("var mı", said, true));
  assert.ok(!isEcho("var mı", said, false));
  assert.ok(isEcho("İSTANBUL", ["istanbul"], true));
});

test("konuşma kapısı: gürültü geçmez, konuşma baştan geçer, hayal cümleler elenir", async () => {
  const { EchoGate, isHallucination } = await import("../../jarvis/ui/static/js/echo.js");
  const g = new EchoGate({ vad: true });
  let t = 1000, sent = [];
  for (let i = 0; i < 30; i++) { sent.push(...g.process("n" + i, 120 + (i === 10 ? 900 : 0), 0, false, t)); t += 100; }
  assert.deepEqual(sent, []);
  const out = [...g.process("s0", 2500, 0, false, t), ...g.process("s1", 2600, 0, false, t + 100)];
  assert.deepEqual(out, ["n26", "n27", "n28", "n29", "s0", "s1"]);   // ≈0,5 sn ön tampon
  assert.deepEqual(g.process("p", 150, 0, false, t + 300), ["p"]);
  assert.deepEqual(g.process("q", 150, 0, false, t + 2000), []);
  for (const s of ["Altyazı M.K.", "İzlediğiniz için teşekkürler.", "[Müzik]", "..."]) assert.ok(isHallucination(s), s);
  for (const s of ["Spotify'ı aç", "evet", "İstanbul'a kaç km var"]) assert.ok(!isHallucination(s), s);
});

test("kısık ama gerçek konuşma geçer; düz uğultu ve tek tık geçmez; hassasiyet ayarı", async () => {
  const { EchoGate } = await import("../../jarvis/ui/static/js/echo.js");
  const quiet = () => { const g = new EchoGate({ vad: true }); let t = 0; for (let i = 0; i < 60; i++) { g.process("n", 90, 0, false, t); t += 100; } return [g, t]; };
  // kısık konuşma: eşiğin altında ama heceleriyle inip çıkan ses (v1.4.0'da hiç geçmiyordu)
  let [g, t] = quiet();
  const soft = [260, 340, 290, 360, 300, 330];
  let out = []; soft.forEach((v, i) => out.push(...g.process("k" + i, v, 0, false, t + i * 100)));
  assert.ok(out.includes("k0") && out.includes("k3") && out.at(-1) === "k5", "kısık söz baştan sona gönderilir: " + out);
  // fan/klima: aynı seviyede düz uğultu konuşma sayılmaz, eşik onun üstüne çıkar
  [g, t] = quiet();
  for (let i = 0; i < 120; i++) assert.deepEqual(g.process("h", 330, 0, false, t + i * 100), []);
  assert.ok(g.speechThreshold() > 800);
  // tek tık (kapı, masa) geçmez
  [g, t] = quiet();
  assert.deepEqual([...g.process("c", 3000, 0, false, t), ...g.process("n", 90, 0, false, t + 100)], []);
  // hassasiyet: yüksek → kısık sesi daha kolay, düşük → gürültülü ortam
  assert.ok(new EchoGate({ vad: true, sensitivity: "high" }).minSpeech < new EchoGate({ vad: true }).minSpeech);
  assert.ok(new EchoGate({ vad: true, sensitivity: "low" }).minSpeech > new EchoGate({ vad: true }).minSpeech);
});

test("yankı engelleyici iyi çalışıyorsa Jarvis susunca hemen dinler (kısa kuyruk)", async () => {
  const { EchoGate, TAIL_MS } = await import("../../jarvis/ui/static/js/echo.js");
  const g = new EchoGate({ vad: true });
  let t = 0;
  for (let i = 0; i < 40; i++) { g.process("e", 60, 6000, true, t); t += 100; }   // telefon yankıyı siliyor
  assert.ok(g.tail() < TAIL_MS);
  assert.ok(!g.guarded(t + g.tail() + 10), "kuyruk kısaldı");
  const h = new EchoGate({ vad: true });   // hoparlörden yankı geliyor: tam kuyruk
  t = 0; for (let i = 0; i < 40; i++) { h.process("e", 2400, 6000, true, t); t += 100; }
  assert.equal(h.tail(), TAIL_MS);
});
