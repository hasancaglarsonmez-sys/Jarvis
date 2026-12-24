// Telefon Canlı Modu (js/live-web.js): gürültüye verilen yanıtın susturulması gerçek soruyu yutmamalı.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.performance ??= { now: () => Date.now() };
const { WebLive, vadConfig } = await import("../../jarvis/ui/static/js/live-web.js");

function live() {
  const ev = [];
  const l = new WebLive({ apiKey: "k", emit: (e) => ev.push(e), tools: [] });
  l.played = 0;
  l.play = () => { l.played++; };
  l.hush = () => {};
  l.state = "listening";
  return { l, ev };
}
const audio = { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: "AAAA" } }] } };

test("gürültüye susturulan yanıt, ardından gelen gerçek sorunun yanıtını yutmaz", () => {
  for (const interrupted of [true, false]) {
    const { l, ev } = live();
    l.onContent({ inputTranscription: { text: "Altyazı M.K." } });
    l.onContent(audio);
    assert.equal(l.played, 0, "gürültüye yanıt seslendirilmez");
    if (interrupted) l.onContent({ interrupted: true });
    l.onContent({ inputTranscription: { text: "saat kaç" } });
    l.onContent(audio);
    assert.equal(l.played, 1, "gerçek soruya yanıt seslendirilir (interrupted=" + interrupted + ")");
    l.onContent({ turnComplete: true });
    assert.deepEqual(ev.filter((e) => e.type === "user_message").map((e) => e.text), ["saat kaç"]);
  }
});

test("susturma takılı kalmaz (en çok 10 sn)", () => {
  const { l } = live();
  l.onContent({ inputTranscription: { text: "[Müzik]" } });
  l.onContent(audio);
  l.muteAt -= 11000;
  l.onContent(audio);
  assert.equal(l.played, 1);
});

test("konuşma kapısı açıkken sunucu algılayıcısı ayrıca kısılmaz", () => {
  assert.equal(vadConfig(true).startOfSpeechSensitivity, undefined);
  assert.ok(vadConfig(true).prefixPaddingMs < 300);
  assert.equal(vadConfig(false).startOfSpeechSensitivity, "START_SENSITIVITY_LOW");
});
