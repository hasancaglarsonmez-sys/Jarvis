// 3D tasarım: tarif doğrulama + three.js ile model kurma + STL (DOM gerekmez).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "../../jarvis/ui/static/js/vendor/three/three.bundle.min.js";
import { parseSpec, plainSpec, countInstances } from "../../jarvis/ui/static/js/model3d/spec.js";
import { buildModel, setExplode, toSTL } from "../../jarvis/ui/static/js/model3d/build.js";

const DRONE = JSON.parse(fs.readFileSync(new URL("../fixtures/drone.json", import.meta.url), "utf8"));

test("tarif doğrulama: bilinmeyen şekil atlanır, hatalı alanlar açık mesaj verir", () => {
  const { spec, warnings } = parseSpec('```json\n{"parts":[{"shape":"box","size":[10,20,30]},{"shape":"blob"}]}\n```');
  assert.equal(spec.parts.length, 1);
  assert.deepEqual(spec.parts[0].geo.size, [10, 20, 30]);
  assert.match(warnings.join(" "), /bilinmeyen şekil "blob"/);
  assert.throws(() => parseSpec("{bozuk"), /geçerli JSON değil/);
  assert.throws(() => parseSpec({ parts: [] }), /parts boş/);
  assert.throws(() => parseSpec({ parts: [{ shape: "tube", path: [[0, 0, 0]] }] }), /en az 2 nokta/);
  assert.throws(() => parseSpec({ parts: [{ shape: "box", array: { count: 300, step: [1, 0, 0] } }, { shape: "box", parent: "box1", array: { count: 300, step: [1, 0, 0] } }] }), /çok büyük/);
});

test("ebeveyn döngüsü ve eksik ebeveyn kırılır", () => {
  const { spec, warnings } = parseSpec({ parts: [{ id: "a", shape: "box", parent: "b" }, { id: "b", shape: "box", parent: "a" }, { id: "c", shape: "box", parent: "yok" }] });
  assert.ok(warnings.some((w) => /döngü/.test(w)) && warnings.some((w) => /ebeveyn "yok" yok/.test(w)));
  assert.doesNotThrow(() => buildModel(THREE, spec));
});

test("dron modeli: diziler, aynalar, alt parçalar doğru çoğalır; ölçüler gerçekçi", () => {
  const { spec } = parseSpec(DRONE);
  assert.equal(countInstances(spec.parts), 33);
  const m = buildModel(THREE, spec);
  assert.equal(m.meshes.length, 33);
  const count = Object.fromEntries(m.parts.map((p) => [p.id, p.count]));
  assert.equal(count.kol, 4); assert.equal(count.motor, 4); assert.equal(count.pervane, 8); assert.equal(count.kizak, 2);
  const [w, h, d] = m.stats.size;
  assert.ok(w > 340 && w < 370 && d > 340 && d < 370, `genişlik ${w}×${d}`);
  assert.ok(h > 60 && h < 120, `yükseklik ${h}`);
  // kollar X düzeninde (start: 45°): motor merkezleri köşegenlerde
  const motors = m.byPart.get("motor").map((x) => x.userData.center);
  for (const c of motors) assert.ok(Math.abs(Math.abs(c.x) - Math.abs(c.z)) < 1, `motor ${c.x},${c.z}`);
});

test("patlatma parçaları dışa açar, geri toplar", () => {
  const m = buildModel(THREE, parseSpec(DRONE).spec);
  const box0 = new THREE.Box3().setFromObject(m.root).getSize(new THREE.Vector3());
  setExplode(m, 1);
  const box1 = new THREE.Box3().setFromObject(m.root).getSize(new THREE.Vector3());
  assert.ok(box1.x > box0.x * 1.3, "patlatılınca büyümeli");
  setExplode(m, 0);
  const box2 = new THREE.Box3().setFromObject(m.root).getSize(new THREE.Vector3());
  assert.ok(Math.abs(box2.x - box0.x) < 0.01);
});

test("tüm şekiller kurulur ve STL üretilir (dişli ölçüsü doğru)", () => {
  const { spec } = parseSpec({ parts: [
    { id: "g", shape: "gear", teeth: 24, module: 1.5, thickness: 5, bore: 6 },
    { shape: "spring", r: 6, wire: 1, turns: 7, h: 30 }, { shape: "capsule", r: 4, h: 20 }, { shape: "prism", r: 5, h: 4 },
    { shape: "cone", r: 5, h: 10 }, { shape: "torus", r: 10, tube: 2, arc: 180 }, { shape: "sphere", r: 4 },
    { shape: "lathe", profile: [[0, 0], [5, 0], [3, 8]] }, { shape: "extrude", points: [[0, 0], [10, 0], [5, 8]], holes: [{ circle: [5, 3, 1] }] },
    { shape: "tube", path: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], smooth: false }, { shape: "box", size: [5, 5, 5], radius: 1, mirror: ["x", "z"], pos: [20, 0, 20] },
  ] });
  const m = buildModel(THREE, spec);
  const gear = m.parts.find((p) => p.id === "g");
  assert.equal(gear.dims[0], 39);   // dış çap = m·(z+2)
  const stl = toSTL(THREE, m);
  const n = new DataView(stl).getUint32(80, true);
  assert.equal(stl.byteLength, 84 + n * 50);
  assert.ok(n > 1000);
});

test("kayıt biçimi düz tarif: tekrar okununca aynı model", () => {
  const { spec } = parseSpec(DRONE);
  const plain = plainSpec(spec);
  assert.equal(plain.parts[0].size.length, 3);
  assert.equal(plain.parts[0].geo, undefined);
  const again = parseSpec(JSON.parse(JSON.stringify(plain))).spec;
  assert.deepEqual(again.parts.map((p) => p.geo), spec.parts.map((p) => p.geo));
  assert.deepEqual(parseSpec(spec).spec.parts.map((p) => p.geo), spec.parts.map((p) => p.geo));  // işlenmiş tarif de kabul
});
