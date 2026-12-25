// Hazır 3D şablonlar (tasarım motoru yanıt vermezse) + dairesel dizi düzeltmesi.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../../jarvis/ui/static/js/vendor/three/three.bundle.min.js";
import { parseSpec, matchTemplate, fold3d } from "../../jarvis/ui/static/js/model3d/spec.js";
import { buildModel } from "../../jarvis/ui/static/js/model3d/build.js";

const T = JSON.parse(fs.readFileSync(new URL("../../jarvis/ui/static/js/model3d/templates.json", import.meta.url), "utf8")).templates;
const pick = (q) => matchTemplate(T, q)?.name ?? null;

test("şablon seçimi: istekteki asıl nesne (Türkçe/İngilizce, en sondaki ad)", () => {
  assert.equal(pick("Jarvis bana şey yap, ampul üç boyutlu modeli oluştur."), "Ampul");
  assert.equal(pick("bana yastık yap üç boyutlu model oluştur yastık"), "Yastık");
  assert.equal(pick("YASTIK"), "Yastık");
  assert.equal(pick("masa lambası tasarla"), "Masa lambası");
  assert.equal(pick("bir çalışma masası"), "Masa");
  assert.equal(pick("robot kol yap"), "Robot kol");
  assert.equal(pick("robot kollu araba"), "Araba");
  assert.equal(pick("uzay mekiği modeli"), "Roket");
  assert.equal(pick("sandalye"), "Sandalye", "sandal$ yalnızca tam sözcük");
  assert.equal(pick("küçük bir ev maketi"), "Ev");
  assert.equal(pick("evet bunu yap"), null, "ev$ 'evet' içinde aranmaz");
  assert.equal(pick("make a coffee mug"), "Kupa");
  assert.equal(pick("quadcopter drone"), "Drone");
  assert.equal(pick("uçan halı"), null);
  assert.equal(fold3d("Çiçek SAKSISI!"), " cicek saksisi ");
});

test("her şablon uyarısız okunur, three.js ile kurulur, ölçüleri gerçekçi; anahtarlar sade yazılmış", () => {
  const ids = new Set();
  for (const t of T) {
    assert.ok(!ids.has(t.id), "yinelenen id " + t.id); ids.add(t.id);
    for (const k of t.keys) assert.equal(fold3d(k.replace(/\$$/, "")), " " + k.replace(/\$$/, "") + " ", `${t.id}: anahtar "${k}" sade değil`);
    const { spec, warnings } = parseSpec(t.spec);
    assert.deepEqual(warnings, [], t.id);
    assert.ok(spec.parts.length >= 4 && spec.parts.some((p) => p.label), t.id + ": parça/etiket");
    const m = buildModel(THREE, spec);
    const size = m.stats.size;
    assert.ok(size.every((v) => Number.isFinite(v)) && Math.max(...size) > 10, t.id + " ölçü " + size);
    m.root.traverse((o) => { if (o.isMesh) assert.ok(o.geometry.attributes.position.count > 0, t.id); });
  }
  assert.ok(T.length >= 20);
});

test("dairesel dizi merkez etrafında doğru çoğalır (kopyalar kaymaz); tek örnekli dizi parçayı döndürür", () => {
  const { spec } = parseSpec({ parts: [{ id: "c", shape: "box", size: [2, 2, 2], pos: [0, 10, 0], array: { count: 4, radial: "z", center: [0, 0, 0] } },
    { id: "d", shape: "box", size: [2, 2, 2], pos: [5, 25, 0], array: { count: 6, radial: "z", center: [5, 20, 0] } },
    { id: "e", shape: "box", size: [2, 2, 2], pos: [0, 10, 0], array: { count: 1, radial: "z", start: 90 } }] });
  const m = buildModel(THREE, spec);
  const at = (id) => m.byPart.get(id).map((x) => x.getWorldPosition(new THREE.Vector3()));
  for (const v of at("c")) assert.ok(Math.abs(v.length() - 10) < 1e-6);
  const d = at("d");
  assert.equal(d.length, 6);
  for (const v of d) assert.ok(Math.abs(v.distanceTo(new THREE.Vector3(5, 20, 0)) - 5) < 1e-6, "merkezden 5 mm: " + v.toArray());
  const [e] = at("e");
  assert.ok(Math.abs(e.x + 10) < 1e-6 && Math.abs(e.y) < 1e-6, "90° döndü: " + e.toArray());
});
