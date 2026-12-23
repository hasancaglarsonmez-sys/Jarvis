// PC'siz kendini geliştirme (js/upgrade-local.js): plan → kod → doğrulama → test → düzeltme → önizleme → onay → kurulum.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const U = await import("../../jarvis/ui/static/js/upgrade-local.js");

const FIX = new URL("../fixtures/habit/", import.meta.url);
const HABIT = Object.fromEntries(U.FILES.map((f) => [f, fs.readFileSync(new URL(f, FIX), "utf8")]));
const answer = (files) => ({ text: "```json\n" + JSON.stringify({ ...files, "manifest.json": JSON.parse(files["manifest.json"]) }) + "\n```" });

beforeEach(() => mem.clear());

function harness({ approve = true, testPlan = [true], gen = (n, prompt, files) => HABIT } = {}) {
  const ev = [], prompts = [];
  let genN = 0, testN = 0;
  const up = new U.LocalUpgrader({
    chat: async (msgs) => {
      const p = msgs.at(-1).text; prompts.push(p);
      if (p.includes("Kodu YAZMA")) return { text: "- seri sayacı\n- 6 test" };
      const cur = /ŞU ANKİ DOSYALAR:\n([\s\S]*)$/.exec(p);
      return answer(gen(genN++, p, cur ? JSON.parse(cur[1]) : null));
    },
    emit: (e) => ev.push(e),
    confirm: async (title, detail) => { ev.push({ type: "confirm", title, detail }); return approve; },
    runTests: async () => { const ok = testPlan[Math.min(testN++, testPlan.length - 1)]; return [{ name: "seri", ok, error: ok ? "" : "öğe bulunamadı: .jx-streak" }, ...Array.from({ length: 5 }, (_, i) => ({ name: "t" + i, ok: true }))]; },
  });
  return { up, ev, prompts };
}

test("yeni özellik: plan çıkarılır, testler geçer, önizleme + onaydan sonra kurulur", async () => {
  const { up, ev, prompts } = harness();
  const job = up.start("sağ üste alışkanlık takipçisi", "habit");
  await job.done;
  assert.equal(job.status, "installed");
  assert.match(prompts[0], /Kodu YAZMA/);
  assert.match(prompts[1], /TASARIM PLANI \(buna uy\):\n- seri sayacı/);
  const order = ev.map((e) => e.type).filter((t) => ["upgrade_preview", "confirm", "extensions_changed"].includes(t));
  assert.deepEqual(order, ["upgrade_preview", "confirm", "extensions_changed"]);
  assert.match(ev.find((e) => e.type === "confirm").title, /^Kurayım mı\? — /);
  assert.equal(U.localExtensions().length, 1);
  assert.equal(U.localExtensions()[0].slug, "habit");
});

test("reddedilirse kurulmaz; testler hiç geçmezse sorulmaz", async () => {
  let h = harness({ approve: false });
  await h.up.start("x", "habit").done;
  assert.equal(U.localExtensions().length, 0);
  h = harness({ testPlan: [false] });
  const job = h.up.start("x", "habit");
  await job.done;
  assert.equal(job.status, "failed");
  assert.ok(!h.ev.some((e) => e.type === "confirm"));
  assert.ok(U.loadLessons().some((l) => l.includes(".jx-streak")), "hata ders olarak saklanır");
});

test("düzeltme turu: başarısız test bilgisi + mevcut dosyalar geri gönderilir; sonraki işte ders istemde", async () => {
  const { up, prompts } = harness({ testPlan: [false, true] });
  const job = up.start("takipçi", "habit");
  await job.done;
  assert.equal(job.status, "installed");
  const fix = prompts.find((p) => p.startsWith("Testler başarısız"));
  assert.match(fix, /seri: öğe bulunamadı: \.jx-streak/);
  assert.match(fix, /ŞU ANKİ DOSYALAR/);
  const h2 = harness();
  await h2.up.start("başka bir şey", "other").done;
  assert.match(h2.prompts[1], /DAHA ÖNCEKİ İŞLERDE YAPTIĞIN HATALAR[\s\S]*\.jx-streak/);
});

test("kurulu uzantı güncellenir: mevcut kod gönderilir, sürüm yükselir, değişiklik özeti, geri alınabilir", async () => {
  U.installLocal("habit", JSON.parse(HABIT["manifest.json"]), HABIT);
  const { up, ev, prompts } = harness({ gen: (n, p, files) => ({ ...files, "widget.js": files["widget.js"] + "\n// haftalık grafik\n" }) });
  const job = up.start("takipçiye haftalık grafik ekle", "habit");
  await job.done;
  assert.equal(job.status, "installed");
  assert.match(prompts[0], /KURULU bir uzantının güncellemesi/);
  assert.match(prompts[1], /GÜNCELLE \(sıfırdan yazma\)[\s\S]*ŞU ANKİ DOSYALAR/);
  const c = ev.find((e) => e.type === "confirm");
  assert.match(c.detail, /güncelleme v1\.0\.0 → v1\.1\.0: manifest\.json \(version\), widget\.js \(\+1\/−0\)/);
  const cur = U.localExtensions()[0];
  assert.equal(cur.version, "1.1.0");
  assert.match(cur.files["widget.js"], /haftalık grafik/);
  assert.ok(U.manageLocal("habit", "rollback"));
  assert.doesNotMatch(U.localExtensions()[0].files["widget.js"], /haftalık grafik/);
  assert.ok(U.manageLocal("habit", "disable") && U.localExtensions()[0].enabled === false);
  assert.ok(U.manageLocal("habit", "remove") && U.localExtensions().length === 0);
});

test("doğrulama ve yardımcılar", () => {
  assert.deepEqual(U.validateExt(HABIT).problems, []);
  const bad = U.validateExt({ ...HABIT, "widget.js": "export const x = 1;", "test.js": "JarvisTest.add('a', () => {});" }).problems;
  assert.ok(bad.includes("widget.js Jarvis.register çağırmıyor") && bad.some((p) => /import\/export/.test(p)) && bad.some((p) => /yalnızca 1 test/.test(p)));
  assert.equal(U.slugify("Sağ üst köşeye alışkanlık takipçisi!"), "sag-ust-koseye-aliskanlik-takipcisi");
  assert.equal(U.bumpVersion("1.0.0", "1.0.0"), "1.1.0");
  assert.equal(U.bumpVersion("2.0.0", "1.4.0"), "2.0.0");
  assert.deepEqual(U.looseJson('önce yazı {"a": 1,} sonra'), { a: 1 });
});
