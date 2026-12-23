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
  const out = g.process("b", th * 1.5, 6000, true, t + 200);
  assert.equal(out.at(-1), "b"); assert.ok(out.includes("a"));
  assert.deepEqual(g.process("c", th * 0.9, 6000, true, t + 300), ["c"]);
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
  assert.deepEqual(out, ["n28", "n29", "s0", "s1"]);
  assert.deepEqual(g.process("p", 150, 0, false, t + 300), ["p"]);
  assert.deepEqual(g.process("q", 150, 0, false, t + 2000), []);
  for (const s of ["Altyazı M.K.", "İzlediğiniz için teşekkürler.", "[Müzik]", "..."]) assert.ok(isHallucination(s), s);
  for (const s of ["Spotify'ı aç", "evet", "İstanbul'a kaç km var"]) assert.ok(!isHallucination(s), s);
});
