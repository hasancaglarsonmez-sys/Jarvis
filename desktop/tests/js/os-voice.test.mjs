// Sesle kullanım: ekran komutları, sesli onay ve os_control'ün gerçek sonucu (PC tarafı: tests/test_screen.py aynı cümleleri dener).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8"));
const V = await import("../../jarvis/ui/static/js/os-voice.js");
const { buildTools, OS_ACTIONS } = await import("../../jarvis/ui/static/js/tools.js");
const RULES = read("../../jarvis/ui/static/js/voice-rules.json");
V.setRules(RULES);

test("ekran komutları doğru eyleme dönüşür, sohbet cümleleri yapay zekâya kalır", () => {
  const has = { part: (p) => /servo/.test(p), project: (p) => /radar/.test(p), focus: () => true };
  for (const [text, want] of read("../fixtures/voice_cases.json")) {
    const got = V.parseVoice(text, has);
    if (!want) { assert.equal(got, null, `"${text}" yapay zekâya gitmeliydi: ${JSON.stringify(got)}`); continue; }
    assert.ok(got, `"${text}" tanınmadı`);
    const { say, ...cmd } = got;
    assert.deepEqual(cmd, want, `"${text}"`);
  }
});

test("koşullu komutlar yalnız karşılığı varsa çalışır", () => {
  assert.equal(V.parseVoice("Servoyu göster", {}), null);                               // ekranda servo yok → yapay zekâ
  assert.equal(V.parseVoice("Radar projesini aç", { project: () => false }), null);     // böyle bir kayıtlı proje yok
  assert.equal(V.parseVoice("Tam ekran yap", { focus: () => false }), null);            // öndeki program için söylenmiş
  assert.equal(V.parseVoice("Projeyi parçalarına ayır ve render al", {}), null);        // birden çok iş: yapay zekâ sıralar
});

test("kurallardaki her eylem os_control'de tanımlı, yardım cümlelerinin hepsi çalışıyor", () => {
  for (const r of RULES.rules) assert.ok(OS_ACTIONS.includes(r.do.action), r.do.action);
  const has = { part: () => true, project: () => true, focus: () => true };
  const chat = /^(Canlı moda geç|Dur|Evet|Bana bir|Hava)/;                             // bunlar ekran komutu değil
  for (const [, lines] of V.helpItems()) for (const l of lines) if (!chat.test(l)) assert.ok(V.parseVoice(l, has), `yardımda yazan "${l}" tanınmıyor`);
  assert.ok(V.hintLines().length > 15 && V.hintLines().every((x) => !x.includes("/")));
});

test("sesli onay: yalnız açık yanıtlar sayılır", () => {
  const { answers, questions } = read("../fixtures/confirm_cases.json");
  for (const [text, want] of answers) assert.equal(V.confirmAnswer(text), want, `"${text}"`);
  for (const [title, detail, want] of questions) {
    assert.equal(V.confirmQuestion(title, detail), want);
    assert.equal(V.confirmAnswer(want), null, "soru kendi yanıtı sayılmamalı: " + want);   // hoparlörden dönen ses
  }
});

test("telefondaki os_control arayüzün gerçek sonucunu döndürür", async () => {
  const run = buildTools().find((t) => t.name === "os_control").run, evs = [];
  const screen = (reply, good = true) => ({ emit: (e) => { evs.push(e); setTimeout(() => e.done(reply, good), 5); } });
  assert.match(await run({ action: "project_part", target: "servo" }, screen("SG90 servo ekranda.")), /SG90 servo ekranda/);
  await assert.rejects(run({ action: "project_open", target: "uçak" }, screen("“uçak” adlı proje yok.", false)), /uçak/);   // araç hatası olarak döner
  assert.deepEqual(evs.map((e) => [e.type, e.action, e.target]), [["os_control", "project_part", "servo"], ["os_control", "project_open", "uçak"]]);
});
