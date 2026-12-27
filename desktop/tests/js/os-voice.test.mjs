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
const CAN = Object.fromEntries(["fire", "run", "face", "steps", "guide", "resume"].map((k) => [k, () => true]));   // agent/screen.py CAN ile aynı

test("ekran komutları doğru eyleme dönüşür, sohbet cümleleri yapay zekâya kalır", () => {
  const has = { part: (p) => /servo/.test(p), project: (p) => /radar/.test(p), stage: () => true, focus: () => true, ...CAN };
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
  assert.equal(V.parseVoice("Bunu altın yap", { stage: () => false }), null);           // sahnede boyanacak çizim yok
  assert.equal(V.parseVoice("Ateşle", {}), null); assert.equal(V.parseVoice("Sonraki adım", { steps: () => true }), null);   // ateşlenecek proje yok · montaj anlatımı sürmüyor
});

test("kurallardaki her eylem os_control'de tanımlı, yardım cümlelerinin hepsi çalışıyor", () => {
  for (const r of RULES.rules) assert.ok(r.do.action === "voice" || OS_ACTIONS.includes(r.do.action), r.do.action);
  const has = { part: () => true, project: () => true, stage: () => true, focus: () => true, ...CAN };
  const chat = /^(Canlı moda geç|Dur$|Evet|Bana |Hava|Yarın )/;                             // bunlar ekran komutu değil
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

test("sesle boyama: renkler, ikinci renk, tek parça ve gerçek renge dönüş", async () => {
  const { parsePaint, mixCoat, PAINTS, COAT_SLOTS } = await import("../../jarvis/ui/static/js/os-paint.js"), ids = (q) => q.colors.map((c) => c.id).join();
  assert.equal(ids(parsePaint("altına")), "altin"); assert.equal(ids(parsePaint("çeliğe")), "celik"); assert.equal(ids(parsePaint("Kızıl")), "kirmizi"); assert.equal(ids(parsePaint("altın kırmızı")), "altin,kirmizi"); assert.equal(ids(parsePaint("kırmızı ve altın")), "kirmizi,altin");
  assert.equal(parsePaint("+kırmızı").add, true); assert.equal(parsePaint("biraz mavi ekle").add, true); assert.equal(parsePaint("altın").add, false);
  assert.deepEqual(parsePaint("gerçek"), { real: true }); assert.equal(parsePaint("fıstıki"), null); assert.equal(parsePaint("morötesi"), null); assert.equal(ids(parsePaint("mora")), "mor");
  // ortak ses kurallarında geçen her renk (ve "…a boya" hâli) boya tablosunda da var
  for (const w of [...RULES.vars.RENK.replace("{METAL}", RULES.vars.METAL).split("|"), ...RULES.vars.RENGE.split("|")]) assert.equal(parsePaint(w)?.colors?.length, 1, w);
  const parts = [0, 1, 2, 3].map((i) => ({ index: i, group: i < 2 ? 0 : 1, second: i % 2 === 1 })), at = (c) => parts.map((p) => c?.at.get(p.index)?.id || "-").join();
  const gold = mixCoat(parts, null, parsePaint("altın")); assert.equal(at(gold), "altin,altin,altin,altin"); assert.equal(gold.data.length, COAT_SLOTS * 4); assert.ok(gold.data[3] === 2 && gold.full);   // 1 + metallik
  const red = mixCoat(parts, gold, parsePaint("+kırmızı")); assert.equal(at(red), "altin,kirmizi,altin,kirmizi"); assert.equal(red.name, "ALTIN + KIRMIZI");
  const one = mixCoat(parts, red, parsePaint("siyah"), { part: 2 }); assert.equal(at(one), "altin,kirmizi,siyah,kirmizi"); assert.equal(at(red), "altin,kirmizi,altin,kirmizi");
  assert.equal(at(mixCoat(parts, one, { real: true }, { group: 0 })), "-,-,siyah,kirmizi"); assert.equal(mixCoat(parts, one, { real: true }), null);
  assert.equal(at(mixCoat(parts, null, parsePaint("+kırmızı"))), "-,kirmizi,-,kirmizi"); assert.ok(PAINTS.every((p) => p.rgb.length === 3 && p.metal >= 0 && p.metal <= 1));
});

test("project_paint aracı rengi arayüze taşır, renksiz çağrıyı geri çevirir", async () => {
  const run = buildTools().find((t) => t.name === "os_control").run, evs = [], ctx = { emit: (e) => { evs.push(e); setTimeout(() => e.done("Altın renginde", true), 2); } };
  assert.match(await run({ action: "project_paint", color: "altın", target: "gövde" }, ctx), /Altın renginde/); assert.deepEqual([evs[0].color, evs[0].target], ["altın", "gövde"]);
  assert.throws(() => run({ action: "project_paint" }, ctx), /color/);
});
