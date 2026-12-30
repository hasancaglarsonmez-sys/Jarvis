// Sahne yönetmeni: iş geldikçe hangi sahnenin kurulduğu, ne kadar kaldığı, elle dokununca durması; sahne yerleşimlerinin sığması.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const js = (f) => import("../../jarvis/ui/static/js/" + f);
const { SceneDirector, SCENE_TR, sceneOf, setSceneMode } = await js("os-scenes.js");
const { sceneRects, stageRects, splitOf } = await js("os-layout.js");

/** Sahte saatli yönetmen: run(ms) süresince 250 ms'de bir karar verdirir. */
function rig(ctx = {}) {
  let t = 1000; const log = [], C = { ok: true, live: false, busy: false, panels: 0, away: 0, ...ctx };
  const d = new SceneDirector({ set: (n, o) => { log.push([n, o.why, t]); return true; }, ctx: () => C, now: () => t });
  return { d, C, log, run(ms) { for (let k = 0; k < ms; k += 250) { t += 250; d.tick(); } return d.cur; }, get t() { return t; } };
}

test("soru → ağ, panel → sonuç, sonra ana sahne", () => {
  setSceneMode("all"); const r = rig(); assert.equal(r.run(3000), "ana"); assert.equal(r.log.length, 0);
  r.d.on("say"); r.d.state("thinking"); assert.equal(r.run(500), "ana", "kısa düşünme sahneyi değiştirmez"); assert.equal(r.run(1000), "ag");
  r.d.on("tool"); r.run(2000); r.d.on("panel"); r.C.panels = 2; r.d.state("speaking"); assert.equal(r.run(2000), "sonuc"); r.d.state("idle"); assert.equal(r.run(20000), "sonuc", "sonuç okunabilecek kadar kalır"); assert.equal(r.run(40000), "ana");
});

test("proje komutu hemen proje sahnesini açar; o sırada sorulan söz dağıtmaz", () => {
  const r = rig(); r.d.on("project"); assert.equal(r.d.cur, "proje"); r.d.state("speaking"); assert.equal(r.run(8000), "proje"); r.d.state("idle"); assert.equal(r.run(60000), "ana");
  r.d.on("project"); r.d.on("say"); r.d.state("thinking"); assert.equal(r.run(4000), "proje", "proje yapılırken çizim ekranda kalır");
});

test("konuşurken ekran değişmez (filmde küre kendi penceresinde çıkar); SES sahnesi yalnız istenince", () => { const r = rig({ live: true }); r.d.state("listening"); r.d.on("say"); assert.equal(r.run(3000), "ana"); r.d.state("idle"); assert.equal(r.run(30000), "ana"); assert.equal(r.d.hold("ses"), true); assert.equal(r.run(3000), "ses"); });

test("pencereye dokununca kendiliğinden değişmez; söylenen sahne yeni işe kadar kalır", () => {
  const r = rig(); r.d.on("hand"); r.d.on("tool"); r.d.state("acting"); assert.equal(r.run(6000), "ana"); assert.equal(r.run(3000), "ag");
  const q = rig(); assert.equal(q.d.hold("ag"), true); assert.equal(q.run(120000), "ag"); q.d.on("panel"); q.C.panels = 1; assert.equal(q.run(2500), "sonuc"); q.d.hold(""); assert.equal(q.d.cur, "sonuc");
});

test("kapalıyken ekran sabit; boşta vitrin yalnız “hepsi” ayarında döner", () => {
  setSceneMode("off"); const r = rig(); r.d.on("tool"); r.d.state("acting"); assert.equal(r.run(9000), "ana"); setSceneMode("task"); const q = rig({ away: 1e6 }); assert.equal(q.run(200000), "ana"); assert.equal(q.log.length, 0);
  setSceneMode("all"); const s = rig({ away: 1e6 }); s.run(100000); assert.deepEqual([...new Set(s.log.map((x) => x[0]))].sort(), ["ag", "ana", "proje"]); s.C.away = 0; assert.equal(s.run(3000), "ana");
});

test("sahne kurulamıyorsa (başka masaüstü) ana düzende kalır", () => { const r = rig({ ok: false }); r.d.on("tool"); r.d.state("acting"); assert.equal(r.run(5000), "ana"); assert.equal(r.log.length, 0); });

test("söylenen ad → sahne", () => { for (const [a, b] of [["ağ", "ag"], ["bağlantı", "ag"], ["net", "ag"], ["ses", "ses"], ["proje", "proje"], ["sonuç", "sonuc"], ["Ana sahne", "ana"], ["home", "ana"], ["mutfak", ""]]) assert.equal(sceneOf(a), b, a); });

test("sahne yerleşimleri ekrana sığar, sohbetin üstüne gelmez, baskın pencere en öndekilerden önce yazılır", () => {
  for (const form of ["ultra", "wide", "slim"]) {
    const right = splitOf(form) * 100 + 0.6;   // sahneler yalnız sol monitörü değiştirir
    for (const big of [false, true]) for (const n of Object.keys(SCENE_TR).filter((x) => x !== "ana")) {
      const L = Object.entries(sceneRects(n, form, big)).filter(([, q]) => q?.r); for (const [id, { r: [x, y, w, h] }] of L) assert.ok(x >= 0 && y >= 0 && x + w <= right && y + h <= 100, `${form} ${n} ${id}: ${[x, y, w, h]}`);
      if (n === "proje") assert.equal(L.length > 3, !big, `${form}: parçalar sahnesinde çok pencere, büyük çizimde tek pencere`);
    }
    for (let n = 1; n <= 8; n++) { const L = stageRects(n, form); assert.equal(L.length, n); for (const [x, y, w, h] of L) assert.ok(x >= 0 && x + w <= right && y >= 0 && y + h <= 100 && w > 15 && h > 30, `${form} ${n} panel: ${[x, y, w, h]}`); }
  }
});
