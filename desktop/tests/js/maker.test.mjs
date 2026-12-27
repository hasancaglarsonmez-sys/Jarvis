// Proje motoru: tek cümleden devre + kod + gövde + montaj. Yapay zekâ yanıtları taklit edilir; denetim, simülasyon ve gövde gerçektir.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../../jarvis/ui/static/js/vendor/three/three.bundle.min.js";
import * as E from "../../jarvis/ui/static/js/maker/engine.js";
import { check } from "../../jarvis/ui/static/js/maker/check.js";
import { makeLocal } from "../../jarvis/ui/static/js/maker/run.js";
import { runArduino } from "../../jarvis/ui/static/js/sim/runtime.js";
import { formatSummary } from "../../jarvis/ui/static/js/sim/state.js";
import { buildModel, toSTL, printGroups } from "../../jarvis/ui/static/js/model3d/build.js";
import { parseSpec } from "../../jarvis/ui/static/js/model3d/spec.js";
import { draftProject, bodyOf } from "../../jarvis/ui/static/js/os-projects.js";
import { boardIn, matchRecipe } from "../../jarvis/ui/static/js/maker/engine.js";

const DIR = new URL("../../jarvis/ui/static/js/maker/", import.meta.url);
E.setReader(async (p) => fs.readFileSync(new URL(p, DIR), "utf8"));
const simulate = ({ code, board, seconds, inputs }) => runArduino({ code, board, fast: true, seconds, inputs, onState() {} });
const LIB = await E.library();
/** İkili STL → { v: işaretli hacim (mm³), size, min }: ters örülmüş ya da boş parça hemen belli olur. */
function solid(buf) {
  const d = new DataView(buf), n = d.getUint32(80, true), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let v = 0;
  for (let i = 0; i < n; i++) { const p = [0, 1, 2].map((k) => [0, 1, 2].map((a) => { const x = d.getFloat32(84 + i * 50 + 12 + k * 12 + a * 4, true); lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x); return x; })), [a, b, c] = p; v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
  return { v, n, min: lo, size: hi.map((h, i) => h - lo[i]) };
}

/** Motoru sonuna kadar yürütür. answers: metin işlerinin sırayla yanıtları (işlev de olabilir) · old: klasör → kayıtlı kod · comp: derleyici */
async function make(o, { answers = [], old = {}, comp } = {}) {
  const g = E.makeProject({ simulate, format: formatSummary, text: !!answers.length, now: "2026-12-27T10:00:00Z", ...o }), seen = { asks: [], notes: [], drafts: [], peeks: [], compiles: [] }; let v, x;
  for (;;) {
    x = await g.next(v); v = undefined; if (x.done) return { ...x.value, seen };
    const q = x.value;
    if (q.type === "note") seen.notes.push(q.text); else if (q.type === "draft") seen.drafts.push(q.project); else if (q.type === "peek") { seen.peeks.push(q.dir); v = { code: old[q.dir] }; }
    else if (q.type === "compile") { seen.compiles.push(q); v = comp(q); }
    else { seen.asks.push(q.jobs); const a = answers.shift(); v = Object.fromEntries(q.jobs.map((j) => [j.key, j.key === "devre" ? (typeof a === "function" ? a(j) : a) ?? { error: "yanıt yok" } : { error: "gövde yok" }])); }
  }
}
const reply = (json, code = "") => ({ text: "```json\n" + JSON.stringify(json) + "\n```\n" + (code ? "```cpp\n" + code + "\n```" : "") });
const LAMP = {
  name: "Alkış Lambası", board: "uno", say: "Alkış lambası hazır.", description: "Düğmeye basınca LED yanar.", how: "Düğme okunur.",
  components: [{ id: "btn1", type: "wokwi-pushbutton" }, { id: "led1", type: "wokwi-led", attrs: { color: "red" } }, { id: "r1", type: "wokwi-resistor", attrs: { value: "220" } }],
  connections: [{ from: "board:2", to: "btn1:1.l" }, { from: "btn1:2.l", to: "board:GND" }, { from: "board:13", to: "r1:1" }, { from: "r1:2", to: "led1:A" }, { from: "led1:C", to: "board:GND" }],
  libraries: [], steps: [{ t: "LED'i takın", d: "Uzun bacak dirence." }], tests: ["Düğmeye basın."], trouble: [{ p: "Yanmıyor", s: "LED'i çevirin." }], safety: ["USB'den besleyin."],
  sim: { seconds: 3, inputs: [{ at: 1000, pin: "2", value: 0 }, { at: 1600, pin: "2", value: 1 }], expect: ["YANDI"] },
};
const CODE = `const int DUGME = 2, LAMBA = 13; bool acik = false; int onceki = HIGH;
void setup() { pinMode(DUGME, INPUT_PULLUP); pinMode(LAMBA, OUTPUT); Serial.begin(9600); }
void loop() { int d = digitalRead(DUGME); if (d == LOW && onceki == HIGH) { acik = !acik; digitalWrite(LAMBA, acik); Serial.println(acik ? "YANDI" : "SONDU"); } onceki = d; delay(20); }`;

test("“bana ateş atan bir repulsor yap”: yapay zekâya sormadan eksiksiz proje", async () => {
  const r = await make({ request: "bana ateş atan bir repulsor yap" });
  assert.equal(r.ok, true, r.text); assert.equal(r.seen.asks.length, 0); assert.equal(r.dir, "arduino/repulsor"); assert.deepEqual(r.seen.peeks, ["arduino/repulsor"]);
  for (const f of ["repulsor.ino", "README.md", "diagram.json", "project.json", "model.json", "wiring.svg", "libraries.txt", "wokwi.toml"]) assert.ok(r.files[f]?.length > 10, f);
  const m = JSON.parse(r.files["project.json"]); assert.equal(m.verify.errors.length, 0); assert.equal(m.verify.sim, "geçti"); assert.equal(m.effect.type, "repulsor"); assert.ok(m.steps.length >= 8);
  assert.match(r.text, /beklenen çıktılar görüldü \(SARJ, ATES, SOGUMA\)/); assert.match(r.say, /gerçek ateş yok/); assert.match(r.offer, /Ateşle/); assert.equal(r.own, true); assert.ok(r.prints.length >= 6);
  assert.equal(r.seen.drafts.length, 1);   // sahne daha dosyalar yazılmadan kurulmaya başlar
});

test("kitaplık: her hazır proje denetimden geçer, simülatörde beklenen çıktıyı verir, baskı parçaları gerçek hacimlidir", async () => {
  assert.ok(LIB.length >= 1); const files = fs.readdirSync(new URL("projects/", DIR));
  assert.deepEqual(files.filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5)).sort(), LIB.map((p) => p.id).sort(), "index.json eski: yeniden üretilmeli");
  for (const x of LIB) {
    const p = await E.recipe(x.id); assert.ok(files.includes(x.id + ".ino")); for (const k of ["name", "board", "say"]) assert.equal(x[k], p[k], `${x.id}.${k}`);
    const c = check(p); assert.deepEqual(c.issues.filter((i) => i.lv === 2).map((i) => i.m), [], x.id);
    const s = await E.trySim(E.shapeProject(p, p.code), simulate, formatSummary); assert.equal(s.error, "", x.id); assert.deepEqual(s.missing, [], x.id + ": " + s.serial.slice(0, 200));
    assert.ok(p.steps.length >= 5 && p.tests.length >= 2 && p.trouble.length >= 2 && p.safety.length >= 1 && p.say.length < 260, x.id);
    if (p.model) { const { spec } = parseSpec(p.model), m = buildModel(THREE, spec); for (const g of printGroups(spec)) { const q = solid(toSTL(THREE, m, { print: g, spec })); assert.ok(q.n >= 12 && q.v > 200, `${x.id}/${g}: ${q.v} mm³`); assert.ok(Math.max(...q.size) < 220 && Math.min(...q.size) > 0.8, `${x.id}/${g}: ${q.size.map((s) => s.toFixed(1))} mm (yazıcıya sığmalı)`); if (process.env.SHOW) console.log(x.id, g, Math.round(q.v / 100) / 10 + " cm³", q.size.map((s) => s.toFixed(1)).join("×"), "z0", q.min[2].toFixed(2), q.n + " üçgen"); } }
  }
});

test("hangi söz hazır projeyi doğrudan yaptırır", async () => {
  for (const t of ["Bana ateş atan bir repulsor yap", "repulsor yap", "Jarvis bana filmdeki gibi bir repulsör yapar mısın?", "Bana bir repulsor yapmanı istiyorum", "ateş atan repulsor kur lütfen"]) assert.equal(await E.direct(t), "Repulsor", t);
  for (const t of ["repulsor nasıl yapılır", "repulsor nedir", "repulsor'u sil", "bana repulsor çizimi yap", "bana bir robot kol yap", "mavi ışıklı, bluetooth'lu repulsor yap", "Arduino Uno ile repulsor yap", "hava nasıl"]) assert.equal(await E.direct(t), "", t);
  assert.equal(boardIn("ESP32 ile yap"), "esp32"); assert.equal(boardIn("arduino nano'yla"), "nano"); assert.equal(matchRecipe(LIB, "bana ripulsor yap")?.id, "repulsor");
});

test("ek istek yalnız fark olarak uygulanır; uyarlanamazsa temel sürüm açıkça söylenerek verilir", async () => {
  const ino = (await E.recipe("repulsor")).code, line = ino.split("\n").find((l) => /SARJ_MS\s*=/.test(l));
  const ok = await make({ request: "mavi alevli repulsor yap" }, { answers: [reply({ say: "Mavi alevli repulsor hazır.", edits: [{ find: line, replace: line + "   // mavi" }], note: "Alev mavi oldu" })] });
  assert.equal(ok.ok, true, ok.text); assert.ok(Object.values(ok.files)[0].includes("// mavi")); assert.match(ok.text, /Değişiklik: Alev mavi oldu/); assert.match(ok.seen.asks[0][0].messages[1].text, /İSTEK: mavi alevli repulsor yap/);
  const bad = await make({ request: "mavi alevli repulsor yap" }, { answers: [{ error: "429 RESOURCE_EXHAUSTED" }] });
  assert.equal(bad.ok, true); assert.match(bad.text, /“mavi, alevli” uyarlanamadı|“mavi” uyarlanamadı|uyarlanamadı \(yapay zekâ kotası dolu\)/);
  const none = await make({ request: "mavi alevli repulsor yap" }); assert.equal(none.ok, true); assert.match(none.text, /sağlayıcısı yok/);
});

test("kitaplıkta olmayan cihaz: tasarım, devre hatası modele geri verilip düzelttirilir", async () => {
  const broken = { ...LAMP, connections: LAMP.connections.filter((c) => c.to !== "led1:A" && c.from !== "led1:C").concat([{ from: "board:13", to: "board:GND" }]) };
  const r = await make({ request: "bana düğmeli bir masa lambası yap" }, { answers: [reply(broken, CODE), (j) => { assert.match(j.messages[1].text, /DENETİMDE ÇIKAN SORUNLAR/); return reply({ connections: [{ from: "r1:2", to: "led1:A" }, { from: "led1:C", to: "board:GND" }], remove_connections: [{ from: "board:13", to: "board:GND" }] }); }] });
  assert.equal(r.ok, true, r.text); assert.equal(r.seen.asks.length, 2); assert.equal(r.seen.asks[0].length, 2, "gövde aynı anda istenir"); assert.match(r.text, /beklenen çıktılar görüldü \(YANDI\)/); assert.ok(r.seen.notes.some((n) => /düzeltiyorum/.test(n)));
  assert.equal(r.own, false); assert.ok(JSON.parse(r.files["model.json"]).parts.length >= 4, "gövde gelmezse gerçek ölçülü montaj modeli çizilir"); assert.equal(r.project.name, "Alkış Lambası");
});

test("yarım ya da bozuk yanıt yeniden istenir; kota bitince neden söylenir", async () => {
  const cut = { text: "```json\n" + JSON.stringify(LAMP) + "\n```\n```cpp\n" + CODE.slice(0, 200) }, r = await make({ request: "bana düğmeli lamba yap" }, { answers: [cut, reply(LAMP, CODE)] });
  assert.equal(r.ok, true, r.text); assert.match(r.seen.asks[1][0].messages[1].text, /Önceki yanıtın okunamadı/);
  const q = await make({ request: "bana düğmeli lamba yap" }, { answers: [{ error: "Tüm sağlayıcılar başarısız oldu: - gemini: 429 quota" }] }); assert.equal(q.ok, false); assert.match(q.text, /yapay zekâ kotası dolu/); assert.match(q.text, /Repulsor/);
  const no = await make({ request: "bana düğmeli lamba yap" }); assert.equal(no.ok, false); assert.match(no.text, /sağlayıcısı gerekli/);
});

test("kayıtlı proje aynı klasöre, aynı dosya adıyla değiştirilir; başaramazsa dokunulmaz", async () => {
  const first = await make({ request: "bana düğmeli lamba yap", name: "Masa Lambası" }, { answers: [reply(LAMP, CODE)] }), base = first.files; assert.equal(first.dir, "arduino/masa_lambasi");
  const r = await make({ request: "yanınca ACIK yazsın", base, dir: "arduino/masa_lambasi" }, { answers: [reply({ name: "Lamba 2", edits: [{ find: '"YANDI"', replace: '"ACIK"' }], sim: { ...LAMP.sim, expect: ["ACIK"] } })] });
  assert.equal(r.ok, true, r.text); assert.equal(r.dir, "arduino/masa_lambasi"); assert.ok(r.files["masa_lambasi.ino"].includes('"ACIK"')); assert.deepEqual(r.seen.peeks, []);
  const bad = await make({ request: "ekran ekle", base, dir: "arduino/masa_lambasi" }, { answers: [{ error: "timeout" }] }); assert.equal(bad.ok, false); assert.match(bad.text, /olduğu gibi duruyor/); assert.equal(bad.files, undefined);
});

test("kullanıcının değiştirdiği aynı adlı proje ezilmez", async () => {
  const mine = await make({ request: "repulsor yap" }, { old: { "arduino/repulsor": "// ben değiştirdim\nvoid setup(){} void loop(){}" } }); assert.equal(mine.dir, "arduino/repulsor_2"); assert.equal(mine.name, "Repulsor 2");
  const same = await make({ request: "repulsor yap" }, { old: { "arduino/repulsor": (await E.recipe("repulsor")).code } }); assert.equal(same.dir, "arduino/repulsor");
});

test("hazır verilen proje (arduino_project) denetlenir; derleyici hatası bir tur düzelttirilir", async () => {
  const r = await make({ request: "", given: { ...LAMP, code: CODE, notes: ["USB'den besleyin."] }, dir: "arduino/lamba", compile: true }, { answers: [reply({ edits: [{ find: "bool acik = false;", replace: "bool acik = false;  // düzeltildi" }] })], comp: (q) => (q.code.includes("düzeltildi") ? { ok: true } : { ok: false, errors: "lamba.ino:1:5: error: beklenen ;" }) });
  assert.equal(r.ok, true, r.text); assert.equal(r.seen.compiles.length, 2); assert.match(r.seen.asks[0][0].messages[1].text, /DERLEYİCİ HATALARI/); assert.match(r.text, /gerçek derleyicide başarılı/); assert.ok(r.files["lamba.ino"].includes("düzeltildi")); assert.equal(JSON.parse(r.files["project.json"]).verify.compile, "geçti");
  const skip = await make({ given: { ...LAMP, code: CODE }, dir: "arduino/lamba", compile: true, request: "" }, { comp: () => ({ skipped: "esp32:esp32 çekirdeği kurulu değil" }) }); assert.match(skip.text, /Derleme: yapılmadı \(esp32:esp32 çekirdeği kurulu değil\)/);
  assert.equal((await make({ given: { ...LAMP, code: "" }, request: "" })).ok, false);
});

test("PC'siz (telefon) yürütme: dosyalar cihaza yazılır, taslak ve bitiş ekrana bildirilir", async () => {
  const evs = [], disk = {}, r = await makeLocal({ request: "bana ateş atan bir repulsor yap", simulate }, { router: { providers: [] }, note() {}, emit: (e) => evs.push(e), write: async (p, t) => { disk[p] = t; }, peek: async () => undefined });
  assert.equal(r.ok, true, r.text); assert.ok(disk["arduino/repulsor/repulsor.ino"].includes("void loop")); assert.deepEqual([...new Set(evs.map((e) => e.type))], ["project_draft", "project_note", "files_changed", "project_ready"]);
  const d = draftProject(evs.find((e) => e.type === "project_draft").project), b = bodyOf(d); assert.equal(d.draft, true); assert.equal(d.circuit.comps.length, 13); assert.equal(b.face, "body"); assert.equal(b.spec.parts.length, 36);
});
