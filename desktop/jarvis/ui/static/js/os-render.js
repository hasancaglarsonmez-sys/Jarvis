// Jarvis OS render motoru: projeleri filmdeki teknik çizim gibi (siyah yüzey + çift turkuaz çizgi) ve gerçek malzemeyle
// (render) çizer. Tek bir WebGL çizici bütün pencerelere hizmet eder: sahne çizilir, sonuç pencerenin 2D tuvaline
// kopyalanır (tarama bandı, mercek, yazılar orada eklenir).
//  - Bir projenin bütün parçaları tek geometride birleşir; patlatma, uçarak gelme, dönen parçalar ve parça seçimi
//    köşe öznitelikleriyle kartta hesaplanır → kare başına birkaç çizim çağrısı.
//  - WebGL yoksa aynı kamera hesabıyla 2D tel çizime düşer (wire2d).

import { loadThree } from "./model3d/viewer.js";
import { buildModel } from "./model3d/build.js";
import { normalizeSpec, MATERIALS } from "./model3d/spec.js";
import { wireModel } from "./panel-spec.js";
import { wirePath } from "./os-projects.js";
import { clamp, lerp } from "./os-draw.js";
import { COAT_SLOTS } from "./os-paint.js";

const D2R = Math.PI / 180;

// ================================================================ kamera (WebGL ve 2D aynı hesap)
/** cam: { yaw, pitch, dist, fov, t:[x,y,z], ox, oy } → (nokta) => [ekranX, ekranY, derinlik]. */
export function projector(cam, W, H) {
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), f = (H / 2) / Math.tan((cam.fov * D2R) / 2);
  const zx = sy * cp, zy = sp, zz = cy * cp, [tx, ty, tz] = cam.t, ex = tx + zx * cam.dist, ey = ty + zy * cam.dist, ez = tz + zz * cam.dist;
  return ([px, py, pz]) => {
    const x = px - ex, y = py - ey, z = pz - ez, vx = x * cy - z * sy, vy = -x * sy * sp + y * cp - z * cy * sp, vz = -(x * zx + y * zy + z * zz), k = f / Math.max(1e-3, vz);
    return [W / 2 + (cam.ox || 0) + vx * k, H / 2 + (cam.oy || 0) - vy * k, vz];
  };
}
/** Sahneyi kutuya sığdıran kamera uzaklığı ve kaydırması. box: [x, y, w, h] piksel; yaws: gezinilecek açılar. */
export function fitCam(scene, cam, W, H, box, ex = 0, yaws = [cam.yaw]) {
  const pts = scene.hull.map(([a, b]) => [lerp(a[0], b[0], ex), lerp(a[1], b[1], ex), lerp(a[2], b[2], ex)]);
  const c = { ...cam, t: scene.center(ex), dist: scene.radius * 4, ox: 0, oy: 0 }, [bx, by, bw, bh] = box;
  let rect = null;
  for (let k = 0; k < 4; k++) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const y of yaws) { const pr = projector({ ...c, yaw: y }, W, H); for (const p of pts) { const [sx, sy] = pr(p); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } }
    c.dist *= Math.max((x1 - x0) / bw, (y1 - y0) / bh); c.dist = Math.max(c.dist, scene.radius * 1.2); rect = [x0, y0, x1, y1];
  }
  const pr = yaws.map((y) => projector({ ...c, yaw: y }, W, H)); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of pr) for (const p of pts) { const [sx, sy] = q(p); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
  return { dist: c.dist, ox: bx + bw / 2 - (x0 + x1) / 2, oy: by + bh / 2 - (y0 + y1) / 2, rect };
}
/** Merkez + yarıçap: 26 yöndeki uç noktalar (hem toplu hem patlatılmış hali). b.pts: parçanın gerçek köşelerinden örnek (kutudan daha sıkı). */
function hullOf(boxes) {
  const dirs = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) dirs.push([x, y, z]);
  const pick = (off) => dirs.map((d) => {
    let best = -Infinity, bp = null;
    for (const b of boxes) {
      const L = b.pts || [[0, 1, 2].map((i) => (d[i] >= 0 ? b.max[i] : b.min[i]))];
      for (const q of L) { const p = off ? q.map((x, i) => x + b.exp[i]) : q, v = p[0] * d[0] + p[1] * d[1] + p[2] * d[2]; if (v > best) { best = v; bp = p; } }
    }
    return bp;
  });
  const a = pick(false), b = pick(true);
  return a.map((p, i) => [p, b[i]]);
}
let made = 0;
function finish(sc, boxes) {
  sc.id = ++made;
  sc.hull = hullOf(boxes);
  const ext = (k) => { const m = [Infinity, Infinity, Infinity], M = [-Infinity, -Infinity, -Infinity]; for (const h of sc.hull) for (let i = 0; i < 3; i++) { m[i] = Math.min(m[i], h[k][i]); M[i] = Math.max(M[i], h[k][i]); } return [m, M]; };
  const [m0, M0] = ext(0), [m1, M1] = ext(1);
  sc.min = m0; sc.max = M0; sc.size = M0.map((v, i) => v - m0[i]);
  sc.center = (e = 0) => [0, 1, 2].map((i) => lerp((m0[i] + M0[i]) / 2, (m1[i] + M1[i]) / 2, e));
  sc.radius = Math.max(1, Math.hypot(...sc.size) / 2);
  return sc;
}
/** Her parçanın ekranda kapladığı dikdörtgen: [x0, y0, x1, y1] piksel. */
export function rects(sc, cam, W, H, ex = 0) {
  const pr = projector(cam, W, H); return sc.boxes.map((b) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < 8; i++) { const [x, y] = pr([0, 1, 2].map((k) => ((i >> k) & 1 ? b.max[k] : b.min[k]) + b.exp[k] * ex)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; });
}
/** Dikdörtgenleri saran bölge (tam sayı, ekranın içinde) → [x, y, w, h]: WebGL'den yalnız burası kopyalanır. */
export function cover(R, W, H, pad = 8) {
  let x0 = W, y0 = H, x1 = 0, y1 = 0; for (const r of R) { x0 = Math.min(x0, r[0]); y0 = Math.min(y0, r[1]); x1 = Math.max(x1, r[2]); y1 = Math.max(y1, r[3]); }
  x0 = clamp(Math.floor(x0 - pad), 0, W); y0 = clamp(Math.floor(y0 - pad), 0, H); return [x0, y0, clamp(Math.ceil(x1 + pad), 0, W) - x0, clamp(Math.ceil(y1 + pad), 0, H) - y0];
}
/** Tek parça/grup için alt sahne (parça listesi çizimleri): aynı geometri, yalnız seçilen görünür. */
export function subScene(sc, only) {
  const boxes = sc.boxes.filter((b) => (only.group == null || b.group === only.group) && (only.part == null || b.part === only.part)).map((b) => ({ ...b, exp: [0, 0, 0] }));
  return boxes.length ? finish({ ...sc, base: sc.base || sc, only }, boxes) : null;
}

// =============================================================== sahne verisi
const SPIN = /pervane|propel|\bprop|rotor|\bfan\b|t[uü]rbin/i, WHEEL = /teker|wheel/i, GEAR = /di[sş]li|gear|kasnak|pulley/i;
/** Proje → { items:[{ spec, pos, ry, k, exp, group, name, motion }], wires } ; ölçek ~100 birime getirilir. */
export function sceneData(prj) {
  if (prj.circuit) {
    const L = prj.circuit.layout;
    return { items: L.items.map((it, i) => ({ ...it, group: i })), wires: L.wires, unit: 1, ex: 1.5 };
  }
  if (!prj.spec) return null;
  const { spec } = normalizeSpec(prj.spec), w = wireModel(spec, { maxPoints: 40000 }), s = 62 / (w.radius || 1), c = w.center;
  return { items: [{ id: "model", spec, name: prj.name, pos: c.map((v) => -v * s), ry: 0, k: s, exp: [0, 0, 0], group: 0, model: true }], wires: [], unit: s, ex: 1 };
}

const col = (THREE, hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

/** Kapalı yüzeyin işaretli hacmi (eksi: yüzler içe bakıyor). */
function volume(geo) {
  const P = geo.attributes.position, ix = geo.index, n = ix ? ix.count : P.count; let v = 0;
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k)), ax = P.getX(a), ay = P.getY(a), az = P.getZ(a), bx = P.getX(b), by = P.getY(b), bz = P.getZ(b), cx = P.getX(c), cy = P.getY(c), cz = P.getZ(c);
    v += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return v / 6;
}
/** WebGL sahnesi: birleşik geometriler + parça bilgileri. */
function build3(T, data, { quality = 0.62 } = {}) {
  const solid = [], glass = [], edges = [], boxes = [], parts = [], groups = [];
  let order = 0;
  const M = new T.Matrix4(), M2 = new T.Matrix4(), V = new T.Vector3(), N3 = new T.Matrix3(), n3 = new T.Matrix3(), Q = new T.Quaternion(), box = new T.Box3();
  for (const it of data.items) {
    const { spec } = it.model ? { spec: it.spec } : normalizeSpec(it.spec), mdl = buildModel(T, spec, { quality });
    const place = new T.Matrix4().compose(new T.Vector3(...it.pos), new T.Quaternion().setFromEuler(new T.Euler(0, (it.ry || 0) * D2R, 0)), new T.Vector3(it.k, it.k, it.k));
    const byId = new Map(spec.parts.map((p, i) => [p.id, { p, i }])), g = { group: it.group, id: it.id, name: it.name, value: it.value || "", board: !!it.board, exp: it.exp, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], size: it.size };
    const first = parts.length;
    spec.parts.forEach((p) => parts.push({ index: parts.length, group: it.group, id: p.id, name: p.name, label: p.label || "", note: p.note || "", material: p.material, color: p.color || "", lit: !!MATERIALS[p.material]?.emissive, count: 0, anchor: null, exp: [0, 0, 0] }));
    for (const m of mdl.meshes) {
      const { p, i } = byId.get(m.userData.partId), part = parts[first + i], geo = m.geometry;
      M.multiplyMatrices(place, m.matrixWorld);
      N3.setFromMatrix4(M2.multiplyMatrices(place, m.parent.matrixWorld));
      V.copy(m.userData.explode).applyMatrix3(N3).multiplyScalar(data.ex);
      const exp = [V.x + it.exp[0], V.y + it.exp[1], V.z + it.exp[2]];
      box.copy(geo.boundingBox).applyMatrix4(M);
      const VP = geo.attributes.position, hop = Math.max(1, Math.floor(VP.count / 160)), pts = []; for (let i = 0; i < VP.count; i += hop) pts.push(V.fromBufferAttribute(VP, i).applyMatrix4(M).toArray());
      const b = { group: it.group, part: part.index, min: box.min.toArray(), max: box.max.toArray(), exp, pts };
      boxes.push(b);
      for (let k = 0; k < 3; k++) { g.min[k] = Math.min(g.min[k], b.min[k]); g.max[k] = Math.max(g.max[k], b.max[k]); }
      if (!part.anchor) { part.anchor = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2); part.exp = exp; part.size = [0, 1, 2].map((k) => b.max[k] - b.min[k]); }
      part.count++;
      // hareketli parçalar: servo kolu, pervane, teker
      let ax = [0, 0, 0, 0], pv = [0, 0, 0];
      const mo = it.motion;
      if (mo?.part.includes(p.id)) { V.set(...mo.pivot).applyMatrix4(place); pv = V.toArray(); V.set(mo.axis === "x" ? 1 : 0, mo.axis === "y" ? 1 : 0, mo.axis === "z" ? 1 : 0).transformDirection(place); ax = [...V.toArray(), mo.kind === "spin" ? 1 : 2]; }
      else if (it.model && (SPIN.test(p.id + " " + p.name) || GEAR.test(p.id + " " + p.name) || WHEEL.test(p.id + " " + p.name))) {
        const rad = p.array?.radial, a = rad || p.axis || (WHEEL.test(p.id + " " + p.name) ? "x" : "y"), src = rad ? m.parent.parent.parent : m;
        M2.multiplyMatrices(place, src.matrixWorld);
        if (rad) V.set(...p.array.center); else geo.boundingBox.getCenter(V);
        V.applyMatrix4(M2); pv = V.toArray();
        V.set(a === "x" ? 1 : 0, a === "y" ? 1 : 0, a === "z" ? 1 : 0).transformDirection(M2); ax = [...V.toArray(), SPIN.test(p.id + " " + p.name) ? 1 : 3];
      }
      const def = MATERIALS[p.material] || MATERIALS.steel, op = p.opacity ?? def.opacity ?? 1;
      const inv = p.shape === "lathe" && volume(geo) < 0;   // profili ters yazılmış torna parçası: yüzü dışa çevir
      const inf = { inv, ord: order, group: it.group, part: part.index, ax, pv, exp, color: col(T, p.color || def.color), mr: [def.metal, def.rough, def.emissive ? 1 : 0, op], m: M.clone(), flip: (M.determinant() < 0) !== inv };
      (op < 0.85 ? glass : solid).push({ geo, ...inf });
      const e = m.children.find((c) => c.userData.edge); if (e) edges.push({ geo: e.geometry, line: true, ...inf });
    }
    order++; groups.push(g);
    mdl.meshes.forEach((m) => (m.userData.done = true));
  }
  const no = Math.max(1, order - 1), nParts = parts.length;
  // ikinci boya ("kırmızı ekle"): modelde hacme göre birer atlayarak parçalar, devrede birer atlayarak bileşenler; gövde hep ana renkte
  const vol = (q) => (q.size ? q.size[0] * q.size[1] * q.size[2] * Math.max(1, q.count) : 0), rank = new Map([...parts].sort((a, b) => vol(b) - vol(a)).map((q, i) => [q.index, i])), second = (q) => (data.items.length > 1 ? q.group : rank.get(q.index)) % 2 === 1; for (const q of parts) q.second = second(q);
  const big = Math.max(1e-6, ...parts.map(vol)), PATS = [2, 1, 3, 2, 4, 1, 0, 3]; for (const q of parts) { const n = rank.get(q.index); q.pat = vol(q) < big * 0.0016 ? 0 : PATS[n % PATS.length]; } const patOf = (q) => (q.mr[2] > 0.5 ? 0 : parts[q.part]?.pat ?? 0);
  const merge = (list) => {
    if (!list.length) return null;
    let nv = 0; for (const q of list) nv += q.geo.index ? q.geo.index.count : q.geo.attributes.position.count;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), exp = new Float32Array(nv * 3), piv = new Float32Array(nv * 3), axs = new Float32Array(nv * 4), inf = new Float32Array(nv * 3), clr = new Float32Array(nv * 3), mr = new Float32Array(nv * 4);
    let o = 0;
    for (const q of list) {
      const P = q.geo.attributes.position, NN = q.geo.attributes.normal, ix = q.geo.index, n = ix ? ix.count : P.count;
      n3.getNormalMatrix(q.m);
      // sıralama: önce kart, sonra parçalar; model tek gövdeyse parça sırasıyla kurulur
      const ord = data.items.length > 1 ? (q.ord / no) * 0.8 + ((q.part % 7) / 7) * 0.2 : q.part / Math.max(1, nParts - 1);
      for (let i = 0; i < n; i++) {
        const tri = i % 3, k = !q.line && q.flip ? (tri === 1 ? i + 1 : tri === 2 ? i - 1 : i) : i, v = ix ? ix.getX(k) : k, j = o + i;
        V.fromBufferAttribute(P, v).applyMatrix4(q.m); V.toArray(pos, j * 3);
        if (NN) { V.fromBufferAttribute(NN, v).applyMatrix3(n3).normalize(); if (q.inv) V.negate(); V.toArray(nor, j * 3); }
        exp.set(q.exp, j * 3); piv.set(q.pv, j * 3); axs.set(q.ax, j * 4); inf.set([ord, q.group, q.part], j * 3); clr.set(q.color, j * 3); mr.set([q.mr[0], q.mr[1], q.mr[2], patOf(q)], j * 4);
      }
      o += n;
    }
    const g = new T.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new T.BufferAttribute(a, s));
    A("position", pos, 3); A("normal", nor, 3); A("aExp", exp, 3); A("aPiv", piv, 3); A("aAx", axs, 4); A("aInf", inf, 3); A("color", clr, 3); A("aMR", mr, 4);
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
    return g;
  };
  const sc = { T, boxes, parts, groups, unit: data.unit, wires: data.wires.map((w, i) => ({ ...w, path: wirePath(w, i) })) };
  sc.geo = { solid: merge(solid), glass: merge(glass), edges: merge(edges), wire: wireGeo(T, sc.wires) };
  for (const q of [...solid, ...glass, ...edges]) q.geo.dispose();
  sc.tris = Math.round((sc.geo.solid?.attributes.position.count || 0) / 3);
  // katı parçaların hacmi (cm³), çizilen geometriden ve parça parça; ağırlık hesabı isteyince bir kez hesaplanır
  let P2 = null, P3 = null; sc.alanlar = () => {   // yüzey alanı (cm²): baskı süresi kestirimi
    if (P2) return P2; const a = sc.geo.solid?.attributes.position.array, q = sc.geo.solid?.attributes.aInf?.array; P2 = new Float64Array(parts.length); if (!a || !q) return P2;
    for (let i = 0; i < a.length; i += 9) { const ux = a[i + 3] - a[i], uy = a[i + 4] - a[i + 1], uz = a[i + 5] - a[i + 2], vx = a[i + 6] - a[i], vy = a[i + 7] - a[i + 1], vz = a[i + 8] - a[i + 2]; P2[q[i + 2]] += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; }
    for (let i = 0; i < P2.length; i++) P2[i] /= (sc.unit || 1) ** 2 * 100; return P2;
  }; sc.cm3s = () => {
    if (P3) return P3; const a = sc.geo.solid?.attributes.position.array, q = sc.geo.solid?.attributes.aInf?.array; P3 = new Float64Array(parts.length); if (!a || !q) return P3;
    for (let i = 0; i < a.length; i += 9) P3[q[i + 2]] += a[i] * (a[i + 4] * a[i + 8] - a[i + 5] * a[i + 7]) + a[i + 1] * (a[i + 5] * a[i + 6] - a[i + 3] * a[i + 8]) + a[i + 2] * (a[i + 3] * a[i + 7] - a[i + 4] * a[i + 6]);
    for (let i = 0; i < P3.length; i++) P3[i] = Math.abs(P3[i]) / 6 / (sc.unit || 1) ** 3 / 1000; return P3;
  }; sc.cm3 = () => sc.cm3s().reduce((n, v) => n + v, 0);
  sc.dispose = () => { for (const g of Object.values(sc.geo)) g?.dispose(); };
  // kablolar da kadraja girsin
  for (const w of sc.wires) for (const p of [w.path[7], w.path[14]]) boxes.push({ group: -1, part: -1, min: p, max: p, exp: w.eb.map((v, i) => (v + w.ea[i]) / 2) });
  return finish(sc, boxes);
}
function wireGeo(T, wires) {
  if (!wires.length) return null;
  const R = 6, pos = [], nor = [], exp = [], inf = [], clr = [], r = 0.62;
  wires.forEach((w, wi) => {
    const P = w.path.map((p) => new T.Vector3(...p)), n = P.length, c = col(T, w.color), rings = [];
    let up = new T.Vector3(0, 0, 1);
    for (let i = 0; i < n; i++) {
      const t = P[Math.min(n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize(), a = new T.Vector3().crossVectors(t, up);
      if (a.lengthSq() < 1e-4) a.set(1, 0, 0); a.normalize(); const b = new T.Vector3().crossVectors(a, t).normalize(); up = b;
      rings.push(Array.from({ length: R }, (_, k) => { const q = (k / R) * Math.PI * 2, d = a.clone().multiplyScalar(Math.cos(q)).addScaledVector(b, Math.sin(q)); return [P[i].clone().addScaledVector(d, r), d]; }));
    }
    const v = (i, k) => { const [p, d] = rings[i][k % R], t = i / (n - 1), s = t * t * (3 - 2 * t); pos.push(p.x, p.y, p.z); nor.push(d.x, d.y, d.z); exp.push(...[0, 1, 2].map((j) => lerp(w.ea[j], w.eb[j], s))); inf.push(t, wi / Math.max(1, wires.length - 1), ((wi * 37) % 100) / 100); clr.push(...c); };
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < R; k++) { v(i, k); v(i + 1, k); v(i + 1, k + 1); v(i, k); v(i + 1, k + 1); v(i, k + 1); }
  });
  const g = new T.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new T.Float32BufferAttribute(a, s));
  A("position", pos, 3); A("normal", nor, 3); A("aExp", exp, 3); A("aInf", inf, 3); A("color", clr, 3);
  g.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
  return g;
}

// ================================================================ gölgelendiriciler
const PLACE = `
attribute vec3 aExp; attribute vec3 aPiv; attribute vec4 aAx; attribute vec3 aInf; attribute vec4 aMR;
uniform float uEx, uBuild, uTime, uSpin, uMask; uniform vec2 uOnly; uniform vec2 uHot; uniform sampler2D uCoat;
vec3 rotA(vec3 p, vec3 a, float t) { float c = cos(t), s = sin(t); return p * c + cross(a, p) * s + a * dot(a, p) * (1.0 - c); }
float angA() { return aAx.w > 2.5 ? uSpin * 0.18 : aAx.w > 1.5 ? sin(uTime * 1.15) * 1.05 : uSpin; }
float bornA() { return clamp((uBuild * 1.36 - aInf.x) / 0.36, 0.0, 1.0); }
bool maskA() { return uMask > 0.5 && texelFetch(uCoat, ivec2(int(aInf.z + 0.5), 1), 0).a < 0.5; }
bool hideA() { return maskA() || bornA() <= 0.001 || (uOnly.x > -0.5 && abs(uOnly.x - aInf.y) > 0.5) || (uOnly.y > -0.5 && abs(uOnly.y - aInf.z) > 0.5); }
float hotA() { return uHot.y > -0.5 ? step(abs(uHot.y - aInf.z), 0.5) : uHot.x > -0.5 ? step(abs(uHot.x - aInf.y), 0.5) : 0.0; }
vec3 posA(vec3 p) {
  if (aAx.w > 0.5) p = aPiv + rotA(p - aPiv, aAx.xyz, angA());
  float b = 1.0 - pow(1.0 - bornA(), 3.0);
  return p + aExp * (uEx + (1.0 - b) * 1.7) + vec3(0.0, (1.0 - b) * 46.0, 0.0);
}
vec3 norA(vec3 n) { return aAx.w > 0.5 ? rotA(n, aAx.xyz, angA()) : n; }
`;
const LINE_VS = PLACE + `
uniform float uPx, uFar; uniform vec2 uVp; varying float vHot, vA;
void main() {
  if (hideA()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vHot = hotA(); vec4 mv = modelViewMatrix * vec4(posA(position), 1.0); vec4 c = projectionMatrix * mv;
  if (uPx > 0.0) { vec2 d = (projectionMatrix * vec4(normalMatrix * norA(normal), 0.0)).xy; c.xy += d / max(1e-4, length(d)) * (uPx + vHot * 0.7) * c.w * 2.0 / uVp; }
  vA = mix(1.0, 0.5, smoothstep(0.82, 1.2, -mv.z / uFar)); gl_Position = c;
}`;
const LINE_FS = `uniform vec3 uCol; uniform float uAlpha; varying float vHot, vA;
void main() { vec3 c = mix(uCol, vec3(1.0, 0.83, 0.5), vHot); float a = min(1.0, uAlpha * vA * (1.0 + vHot * 0.8)); gl_FragColor = vec4(c * a, a); }`;
const FILL_VS = PLACE + `
varying vec3 vN, vV, vP, vO; varying float vHot, vT; varying vec4 vM;
void main() { vP = position; vO = normal;
  vT = fract(sin(aInf.z * 12.9898 + aInf.y * 4.137 + 0.61) * 43758.5453);
  if (hideA()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vHot = hotA(); vM = aMR; vec4 mv = modelViewMatrix * vec4(posA(position), 1.0); vN = normalMatrix * norA(normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv;
}`;
const FILL_FS = `uniform vec3 uLo, uHi; uniform float uFill, uLight, uTone, uPat; varying vec3 vN, vV, vP, vO; varying float vHot, vT; varying vec4 vM;
// uPat: siyah yüzeyde ışıklı desenler (film 1:24-1:28): parçanın sırasına göre halkalı petek, kapak çizgileri ve vidalar, nervürler, sık ağ. x: desen, y: dolgu
float ln(float d, float w) { float f = fwidth(d) * 1.1; return 1.0 - smoothstep(w, w + f, abs(d)); }
vec2 patA() {
  vec3 a = abs(vO); vec2 p = a.x > max(a.y, a.z) ? vP.zy : a.y > a.z ? vP.xz : vP.xy; float w = max(fwidth(p.x), fwidth(p.y)), k = vM.w;
  if (k < 0.5) return vec2(0.0);
  if (k < 1.5) { float s = 3.0; vec2 q = p / s, r = vec2(1.0, 1.7320508), h = r * 0.5, u = mod(q, r) - h, v = mod(q - h, r) - h; float d = min(length(u), length(v)), f = 1.0 - smoothstep(0.10, 0.34, w / s); return vec2(max(ln(d - 0.40, 0.022), ln(d - 0.25, 0.008) * 0.5) * f + (1.0 - f) * 0.14, 0.10); }
  if (k < 2.5) { vec2 c = vec2(21.0, 13.0), q = p / c; q.x += mod(floor(q.y), 2.0) * 0.38; vec2 e = 0.5 - abs(fract(q) - 0.5); float d = min(e.x * c.x, e.y * c.y), f = 1.0 - smoothstep(0.7, 2.2, w); return vec2((ln(d, 0.07) + ln(d - 0.9, 0.02) * 0.4) * f, 0.0); }
  if (k < 3.5) { float s = 4.2, d = abs(fract(p.x / s) - 0.5) * s, f = 1.0 - smoothstep(0.3, 0.9, w / s * 2.0); return vec2(ln(d, 0.05) * 0.8 * f, 0.0); }
  float s = 1.3; vec2 c = abs(fract((p + vec2(p.y, -p.x) * 0.35) / s) - 0.5) * s; float f = 1.0 - smoothstep(0.35, 0.9, w / s * 2.0); return vec2(max(ln(c.x, 0.03), ln(c.y, 0.03)) * f + (1.0 - f) * 0.3, 0.55);
}
void main() {
  vec3 n = normalize(vN), v = normalize(vV); float r = pow(1.0 - abs(dot(n, v)), 2.4), d = max(0.0, dot(n, normalize(vec3(-0.35, 0.8, 0.5))));
  // uTone: filmdeki gibi parçaların bir kısmı koyu, bir kısmı aydınlık camgöbeği
  vec3 lo = mix(uLo, uLo * mix(0.25, 2.1, vT), uTone), hi = mix(uHi, uHi * mix(0.3, 1.25, smoothstep(0.18, 0.6, vT)), uTone);
  vec3 c = mix(lo, hi, clamp(r * 0.75 + d * d * 0.22 * uLight, 0.0, 1.0)) + vM.z * vec3(0.10, 0.17, 0.19) + vHot * vec3(0.16, 0.10, 0.02);
  if (uPat > 0.5) { vec2 q = patA(); float face = 0.35 + 0.65 * abs(dot(n, v)), lit = 0.42 + 0.95 * d + 0.5 * r; c = mix(c, vec3(0.03, 0.34, 0.35) * lit, q.y * 0.7) + vec3(0.07, 0.56, 0.52) * q.x * face * lit + vec3(0.02, 0.12, 0.13) * r + vHot * vec3(0.10, 0.06, 0.0); }
  gl_FragColor = vec4(c * uFill, uFill);
}`;
const WIRE_VS = `
attribute vec3 aExp; attribute vec3 aInf; uniform float uEx, uDraw, uTime, uThick; varying vec3 vN, vV, vC; varying vec3 vI;
void main() {
  vI = vec3(aInf.x, clamp(uDraw * 1.5 - aInf.y * 0.5, 0.0, 1.0), aInf.z); vC = color;
  vec4 mv = modelViewMatrix * vec4(position + aExp * uEx + normal * uThick, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv;
}`;
const WIRE_FS = `
uniform float uReal, uTime, uFlow; uniform vec3 uInk; varying vec3 vN, vV, vC; varying vec3 vI;
void main() {
  if (vI.x > vI.y) discard;
  vec3 n = normalize(vN); float d = 0.35 + 0.65 * max(0.0, dot(n, normalize(vec3(-0.3, 0.85, 0.45)))), s = pow(max(0.0, dot(reflect(-normalize(vV), n), normalize(vec3(-0.3, 0.85, 0.45)))), 24.0);
  float head = smoothstep(0.05, 0.0, abs(vI.x - vI.y)) * step(vI.y, 0.995), pulse = smoothstep(0.055, 0.0, abs(fract(uTime * 0.23 + vI.z) * 1.3 - 0.1 - vI.x)) * uFlow;
  vec3 line = mix(uInk, pow(vC, vec3(0.8)), 0.26) * (0.6 + 0.5 * d) + vec3(0.75, 0.95, 1.0) * (pulse * 0.9 + head);
  vec3 real = pow(vC * d + s * 0.35, vec3(0.4545)) + pulse * 0.12;
  gl_FragColor = vec4(mix(line, real, uReal), 1.0);
}`;

let eng = null, engP = null, deadAt = 0;
/** Ortak motor (ilk kullanımda yüklenir). WebGL yoksa null döner → 2D tel çizim. */
export function engine() {
  if (eng && !eng.lost) return Promise.resolve(eng);
  if (deadAt && performance.now() - deadAt < 8000) return Promise.resolve(null);
  engP ||= (async () => {
    try { const T = await loadThree(); eng = new Engine(T); return eng; }
    catch (e) { console.info("Jarvis OS: WebGL kullanılamadı, 2D çizim:", e.message); deadAt = performance.now(); return null; }
    finally { engP = null; }
  })();
  return engP;
}
/** Yansıma odası: koyu mavi oda, tavanda büyük ışık, yanlarda soğuk ve sıcak şeritler, önde yumuşak dolgu. */
function studio(T) {
  const s = new T.Scene(), box = (w, h, d, x, y, z, c, k) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); s.add(m); };
  box(20, 12, 20, 0, 0, 0, 0x9fb4c0, 0.2); box(8, 0.1, 8, 0, 5.6, 0, 0xffffff, 7); box(0.1, 6, 2.4, -9.6, 1, 2.5, 0xbfe4ff, 9); box(0.1, 6, 2.4, 9.6, 1, -2, 0xffe2bd, 7); box(7, 2.2, 0.1, 1.5, 2.2, 9.6, 0xf2f8ff, 4.2); box(2.4, 7, 0.1, -4, 0.5, -9.6, 0xcfeaff, 6); box(20, 0.1, 20, 0, -5.9, 0, 0x2c4654, 0.35);
  return s;
}
export const engineNow = () => (eng && !eng.lost ? eng : null);

class Engine {
  constructor(T) {
    this.T = T; this.lost = false;
    const canvas = (this.canvas = document.createElement("canvas")); canvas.width = 640; canvas.height = 480;
    const r = (this.r = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: false }));
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; deadAt = performance.now(); });
    r.setPixelRatio(1); r.autoClear = false; r.setClearColor(0x000000, 0); r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 0.94;
    this.cam = new T.PerspectiveCamera(24, 1, 1, 5000); this.cam.rotation.order = "YXZ";
    this.u = { uEx: { value: 0 }, uBuild: { value: 1 }, uTime: { value: 0 }, uSpin: { value: 0 }, uOnly: { value: new T.Vector2(-1, -1) }, uHot: { value: new T.Vector2(-1, -1) }, uCoat: { value: (this.coatT = new T.DataTexture(new Float32Array(COAT_SLOTS * 8), COAT_SLOTS, 2, T.RGBAFormat, T.FloatType)) }, uSweep: { value: 1 }, uCoatOn: { value: 0 }, uMask: { value: 0 }, uVp: { value: new T.Vector2(1, 1) }, uFar: { value: 1 } };
    const V = (r1, g, b) => new T.Vector3(r1, g, b), pre = { transparent: true, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor };
    const line = (o, px, a, c) => new T.ShaderMaterial({ vertexShader: LINE_VS, fragmentShader: LINE_FS, ...pre, depthWrite: false, ...o, uniforms: { ...this.u, uPx: { value: px }, uAlpha: { value: a }, uCol: { value: c } } });
    this.fill = new T.ShaderMaterial({ vertexShader: FILL_VS, fragmentShader: FILL_FS, ...pre, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.2, polygonOffsetUnits: 2, uniforms: { ...this.u, uLo: { value: V(0.014, 0.03, 0.042) }, uHi: { value: V(0.055, 0.15, 0.185) }, uFill: { value: 0.94 }, uLight: { value: 1 }, uTone: { value: 0 }, uPat: { value: 0 } } });
    this.film = new T.ShaderMaterial({ vertexShader: FILL_VS, fragmentShader: FILL_FS, ...pre, side: T.DoubleSide, depthWrite: false, uniforms: { ...this.fill.uniforms, ...this.u, uFill: { value: 0.14 }, uLo: { value: V(0.08, 0.26, 0.31) }, uHi: { value: V(0.32, 0.72, 0.8) } } });
    this.edge = line({}, 0, 0.7, V(0.225, 0.62, 0.69));
    this.ghost = line({ depthTest: false }, 0, 0.07, V(0.3, 0.66, 0.74));
    this.hull = line({ side: T.BackSide }, 1.35, 1, V(0.34, 0.78, 0.86));
    // filmdeki çift çizgi: dış hattın biraz dışında ikinci bir turkuaz hat (önce kalın hat, sonra içi koyuyla doldurulur)
    this.outer = line({ side: T.BackSide }, 5.4, 0.85, V(0.225, 0.62, 0.69)); this.inner = line({ side: T.BackSide }, 4.1, 0.96, V(0.032, 0.052, 0.07));
    // filmin ana karesindeki beyaz ince çizgi (o.ink: "white"); ötekiler turkuaz
    this.inks = { cyan: [this.hull.uniforms.uCol.value, this.edge.uniforms.uCol.value, this.outer.uniforms.uCol.value, this.fill.uniforms.uLo.value, this.fill.uniforms.uHi.value, V(0.20, 0.60, 0.67)], white: [V(0.86, 0.92, 0.94), V(0.63, 0.71, 0.74), V(0.63, 0.71, 0.74), V(0.008, 0.018, 0.026), V(0.05, 0.085, 0.1), V(0.62, 0.70, 0.73)],
      teal: [V(0.45, 0.93, 0.92), V(0.27, 0.76, 0.76), V(0.16, 0.5, 0.55), V(0.022, 0.085, 0.115), V(0.12, 0.47, 0.55), V(0.34, 0.8, 0.82)],
      film: [V(0.11, 0.55, 0.53), V(0.13, 0.64, 0.61), V(0.06, 0.4, 0.42), V(0.003, 0.008, 0.013), V(0.008, 0.05, 0.062), V(0.30, 0.74, 0.70)] };
    this.wireM = new T.ShaderMaterial({ vertexShader: WIRE_VS, fragmentShader: WIRE_FS, vertexColors: true, uniforms: { uEx: this.u.uEx, uTime: this.u.uTime, uDraw: { value: 1 }, uReal: { value: 0 }, uFlow: { value: 1 }, uThick: { value: 0 }, uInk: { value: V(0.20, 0.60, 0.67) } } });
    const real = (o) => { const m = new T.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 1, envMapIntensity: 0.78, ...o }); m.onBeforeCompile = (s) => this.patch(s, o?.transparent ? 0.16 : 0.55); m.customProgramCacheKey = () => "jv" + (o?.transparent ? "t" : ""); return m; };
    this.realM = real({ side: T.DoubleSide }); this.glassM = real({ transparent: true, opacity: 0.24, depthWrite: false, side: T.DoubleSide });
    this.scene = new T.Scene();
    const pm = new T.PMREMGenerator(r), room = studio(T); this.env = pm.fromScene(room, 0.012).texture; pm.dispose(); room.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); }); this.scene.environment = this.env;
    const key = new T.DirectionalLight(0xffe9cc, 1.9), rim = new T.DirectionalLight(0x86d8ff, 1.1); key.position.set(-0.5, 1, 0.7); rim.position.set(0.8, 0.35, -0.9); this.scene.add(key, rim);
    this.mesh = {};
    for (const [k, C] of [["solid", T.Mesh], ["glass", T.Mesh], ["edges", T.LineSegments], ["wire", T.Mesh]]) { const m = new C(new T.BufferGeometry(), this.fill); m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; this.mesh[k] = m; this.scene.add(m); }
  }
  patch(s, lit = 0.55) {
    Object.assign(s.uniforms, this.u);
    // sesle boyama: uCoat dokusunda her parçanın önceki (0. satır) ve yeni (1. satır) rengi durur; a = 0 kendi rengi, 1 + metallik.
    // vK: yeni boyanın parçadan parçaya yayılması. Işıklı parçalar (LED) boyanmaz.
    s.vertexShader = PLACE + "varying vec4 vMR, vC0, vC1; varying float vK; uniform float uSweep, uCoatOn;\n" + s.vertexShader
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = norA(vec3(normal));")
      .replace("#include <begin_vertex>", "vec3 transformed = posA(position); vMR = aMR; vK = clamp((uSweep * 1.35 - aInf.x) / 0.35, 0.0, 1.0); int pi = int(aInf.z + 0.5); vC0 = texelFetch(uCoat, ivec2(pi, 0), 0) * uCoatOn; vC1 = texelFetch(uCoat, ivec2(pi, 1), 0) * uCoatOn;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nif (hideA()) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);");
    s.fragmentShader = "varying vec4 vMR, vC0, vC1; varying float vK;\n" + s.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        float on0 = step(0.5, vC0.a) * (1.0 - vMR.z), on1 = step(0.5, vC1.a) * (1.0 - vMR.z), amt = mix(on0, on1, vK), skin = mix(mix(vMR.x, vC0.a - 1.0, on0), mix(vMR.x, vC1.a - 1.0, on1), vK);
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, vC0.rgb, on0), mix(diffuseColor.rgb, vC1.rgb, on1), vK);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(vMR.y, 0.27, amt);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = skin;")
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance += vColor.rgb * vMR.z * ${lit.toFixed(2)} + diffuseColor.rgb * amt * skin * 0.13;`);
  }
  /** Proje sahnesini kurar (tek geometride). */
  build(prj, o) { const d = sceneData(prj); return d ? build3(this.T, d, o) : null; }
  /**
   * Sahneyi çizer (sol alt W×H bölge geçerlidir; blit ile kopyala).
   * o: { mode: "line"|"real", ink: "white" | "teal" | "film" (siyah yüzeyde ışıklı desenler; yoksa turkuaz), ex, build, wire, time, spin, hot:{group,part}, px, alpha, twin (çift dış çizgi),
   *      show: { group|part } yalnız bu parça dolu malzemeyle (yakın plan), clip: [x,y,w,h] yalnız bu bölge, real: [x,y,w,h] aynı karede gerçek malzemeyle çizilecek bölge,
   *      paint: { from, to, sweep } (sesle boyama; from/to: os-paint.js mixCoat sonucu ya da null),
   *      gold: mixCoat sonucu → çizgi modelde yalnız bu boyalı parçalar gerçek malzemeyle görünür (filmdeki altın paneller) }
   */
  draw(sc, W, H, cam, o = {}) {
    const { T, r, u, mesh, scene } = this, g = (sc.base || sc).geo;
    if (this.canvas.width < W || this.canvas.height < H) r.setSize(Math.max(W, this.canvas.width), Math.max(H, this.canvas.height), false);
    const c = this.cam, cp = Math.cos(cam.pitch);
    c.fov = cam.fov; c.aspect = W / H; c.near = Math.max(0.5, cam.near ?? cam.dist - sc.radius * 4.5); c.far = cam.dist + sc.radius * 5;
    if (cam.ox || cam.oy) c.setViewOffset(W, H, -(cam.ox || 0), -(cam.oy || 0), W, H); else if (c.view) c.clearViewOffset();
    c.position.set(cam.t[0] + Math.sin(cam.yaw) * cp * cam.dist, cam.t[1] + Math.sin(cam.pitch) * cam.dist, cam.t[2] + Math.cos(cam.yaw) * cp * cam.dist);
    c.rotation.set(-cam.pitch, cam.yaw, 0); c.updateProjectionMatrix(); c.updateMatrixWorld();
    u.uEx.value = o.ex || 0; u.uBuild.value = o.build ?? 1; u.uTime.value = o.time || 0; u.uSpin.value = o.spin ?? (o.time || 0) * 7; u.uVp.value.set(W, H); u.uFar.value = cam.dist;
    u.uOnly.value.set(sc.only?.group ?? -1, sc.only?.part ?? -1); u.uHot.value.set(o.hot?.group ?? -1, o.hot?.part ?? -1);
    const P = o.paint || (o.gold ? { from: null, to: o.gold, sweep: 1 } : null), pk = P ? `${(sc.base || sc).id}|${P.from?.key || ""}>${P.to?.key || ""}` : ""; u.uCoatOn.value = P ? 1 : 0; u.uSweep.value = P?.sweep ?? 1;
    if (P && pk !== this.coatKey) { const d = this.coatT.image.data; d.fill(0); if (P.from) d.set(P.from.data, 0); if (P.to) d.set(P.to.data, COAT_SLOTS * 4); this.coatT.needsUpdate = true; this.coatKey = pk; }
    const wires = g.wire && !sc.only && (o.wire ?? 1) > 0, w = this.wireM.uniforms, a = o.alpha ?? 1, px = o.px ?? 1.35; w.uDraw.value = o.wire ?? 1; w.uFlow.value = o.flow ?? 1;
    this.hull.uniforms.uPx.value = px; this.hull.uniforms.uAlpha.value = a; this.edge.uniforms.uAlpha.value = 0.7 * a; this.fill.uniforms.uFill.value = o.fill ?? 0.94; this.outer.uniforms.uPx.value = px * 4; this.inner.uniforms.uPx.value = px * 3;
    const I = this.inks[o.ink] || this.inks.cyan; this.hull.uniforms.uCol.value = I[0]; this.edge.uniforms.uCol.value = I[1]; this.outer.uniforms.uCol.value = I[2]; this.fill.uniforms.uLo.value = I[3]; this.fill.uniforms.uHi.value = I[4]; w.uInk.value = I[5]; const teal = o.ink === "teal"; this.fill.uniforms.uTone.value = teal ? 1 : 0; this.fill.uniforms.uLight.value = teal ? 3 : 1; this.fill.uniforms.uPat.value = o.ink === "film" ? 1 : 0; u.uMask.value = 0;
    for (const k of Object.keys(mesh)) { if (g[k]) mesh[k].geometry = g[k]; mesh[k].visible = false; }
    r.setViewport(0, 0, W, H); r.setScissorTest(true);
    const pass = (k, mat) => { if (!g[k]) return; mesh[k].visible = true; mesh[k].material = mat; r.render(scene, c); mesh[k].visible = false; };
    const run = (mode, [x, y, ww, hh]) => {
      if (ww < 1 || hh < 1) return; r.setScissor(x, H - y - hh, ww, hh); r.clear(true, true, false); w.uReal.value = mode === "real" ? 1 : 0; w.uThick.value = mode === "real" ? 0.12 : 0;
      if (mode === "real") { pass("solid", this.realM); if (wires) pass("wire", this.wireM); pass("glass", this.glassM); return; }
      if (o.twin) { pass("solid", this.outer); pass("solid", this.inner); }
      pass("solid", this.fill); pass("solid", this.hull); pass("glass", this.film); pass("edges", this.edge); if (wires) pass("wire", this.wireM);
      if (!o.clean) pass("edges", this.ghost);
      if (o.gold && !o.paint) { u.uMask.value = 1; pass("solid", this.realM); pass("edges", this.edge); u.uMask.value = 0; }
    };
    const [cx, cy, cw, ch] = (this.clip = o.clip || [0, 0, W, H]), R = o.real; run(o.mode || "line", this.clip);
    if (o.show) { u.uOnly.value.set(o.show.group ?? -1, o.show.part ?? -1); r.clearDepth(); pass("solid", this.realM); pass("glass", this.glassM); u.uOnly.value.set(sc.only?.group ?? -1, sc.only?.part ?? -1); }
    if (R) { const x = clamp(Math.round(R[0]), cx, cx + cw), y = clamp(Math.round(R[1]), cy, cy + ch); run("real", [x, y, clamp(Math.round(R[0] + R[2]), cx, cx + cw) - x, clamp(Math.round(R[1] + R[3]), cy, cy + ch) - y]); }
    return this.canvas;
  }
  /** Işıma: son çizimin küçültülüp bulanıklaşmış hâli üste eklenir (filmde altın paneller ve camgöbeği çizgiler parlar). */
  glow(g, W, H, a = 0.4) {
    const [x, y, w, h] = this.clip || [0, 0, W, H], k = 1 / 7, cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k)); if (w < 24 || h < 24) return;
    const c = (this.gc ||= document.createElement("canvas")), q = (this.gg ||= c.getContext("2d")); if (c.width < cw || c.height < ch) { c.width = Math.max(cw, c.width); c.height = Math.max(ch, c.height); } else q.clearRect(0, 0, cw + 2, ch + 2);
    q.imageSmoothingQuality = "high"; q.drawImage(this.canvas, x, this.canvas.height - H + y, w, h, 0, 0, cw, ch); g.save(); g.globalCompositeOperation = "lighter"; g.imageSmoothingQuality = "high"; g.beginPath(); g.rect(x, y, w, h); g.clip();
    for (const [d, b] of [[0, 0.5], [k * w * 0.05, 0.25], [-k * w * 0.05, 0.25]]) { g.globalAlpha = a * b; g.drawImage(c, 0, 0, cw, ch, x + d, y + d * 0.6, w, h); } g.restore();
  }
  /** Büyük bir resimden sonra tuval eski boyuna döner (her kare boşuna büyük yüzey çözmesin). */
  boyut(w, h) { this.r.setSize(Math.max(64, w), Math.max(64, h), false); }
  /** Son çizimi 2D bağlama kopyalar (yalnız çizilen bölge). */
  blit(g, W, H, dx = 0, dy = 0) { const [x, y, w, h] = this.clip || [0, 0, W, H]; if (w > 0 && h > 0) g.drawImage(this.canvas, x, this.canvas.height - H + y, w, h, x + dx, y + dy, w, h); }
}

// ================================================================= 2D yedek
/** WebGL olmadan çizim için çizgi sahnesi (aynı parçalar, aynı patlatma). */
export function build2(prj) {
  const data = sceneData(prj); if (!data) return null;
  const boxes = [], lines = [], parts = [], groups = [];
  data.items.forEach((it, oi) => {
    const w = wireModel(it.spec, { maxPoints: 14000 }), a = (it.ry || 0) * D2R, c = Math.cos(a), s = Math.sin(a);
    const T = ([x, y, z]) => [(x * c + z * s) * it.k + it.pos[0], y * it.k + it.pos[1], (-x * s + z * c) * it.k + it.pos[2]];
    const g = { group: it.group, id: it.id, name: it.name, value: it.value || "", board: !!it.board, exp: it.exp, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    w.lines.forEach((l) => { const p = l.map(T); for (const q of p) for (let i = 0; i < 3; i++) { g.min[i] = Math.min(g.min[i], q[i]); g.max[i] = Math.max(g.max[i], q[i]); } lines.push({ p, exp: it.exp, o: data.items.length > 1 ? oi / Math.max(1, data.items.length - 1) : lines.length / 900, group: it.group }); });
    for (const an of w.anchors) parts.push({ index: parts.length, group: it.group, id: an.id, name: an.label || an.id, label: an.labeled ? an.label : "", anchor: T(an.p), exp: it.exp, count: 1, second: (data.items.length > 1 ? it.group : parts.length) % 2 === 1 });
    groups.push(g); boxes.push({ group: it.group, part: -1, min: g.min, max: g.max, exp: it.exp });
  });
  const m = Math.max(1, ...lines.map((l) => l.o)); for (const l of lines) l.o /= m;
  return finish({ flat: true, lines, boxes, parts, groups, unit: data.unit, wires: data.wires.map((w, i) => ({ ...w, path: wirePath(w, i) })), dispose() {} }, boxes);
}
/** 2D tel çizim (WebGL yedeği). */
export function wire2d(g, sc, W, H, cam, o = {}) {
  const pr = projector(cam, W, H), ex = o.ex || 0, b = o.build ?? 1, only = sc.only?.group, dpr = o.dpr || 1;
  g.save(); g.lineJoin = "round"; g.lineWidth = dpr * (o.px ? o.px * 0.75 : 0.9);
  g.strokeStyle = o.mode === "real" ? `rgba(${o.paint?.to ? o.paint.to.main.rgb.map((v) => Math.round(255 * Math.min(1, v ** 0.4545))).join() : "236,190,104"},.72)` : o.ink === "white" ? "rgba(212,226,231,.66)" : "rgba(66,176,194,.62)"; g.beginPath();
  for (const l of sc.lines) {
    if (only != null && l.group !== only) continue;
    const f = clamp((b * 1.36 - l.o) / 0.36, 0, 1); if (f <= 0) continue;
    const e = ex + (1 - f) ** 3 * 1.7, up = (1 - f) ** 3 * 46;
    l.p.forEach((p, i) => { const q = pr([p[0] + l.exp[0] * e, p[1] + l.exp[1] * e + up, p[2] + l.exp[2] * e]); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
  }
  g.stroke();
  if (only == null) sc.wires.forEach((w, i) => {
    const d = clamp((o.wire ?? 1) * 1.5 - (i / Math.max(1, sc.wires.length - 1)) * 0.5, 0, 1); if (d <= 0) return;
    const n = Math.max(1, Math.round((w.path.length - 1) * d)); g.beginPath();
    for (let k = 0; k <= n; k++) { const t = k / (w.path.length - 1), s = t * t * (3 - 2 * t), p = w.path[k], q = pr([0, 1, 2].map((j) => p[j] + lerp(w.ea[j], w.eb[j], s) * ex)); if (k) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }
    g.strokeStyle = w.color; g.globalAlpha = 0.85; g.lineWidth = 1.5 * dpr; g.stroke(); g.globalAlpha = 1;
  });
  g.restore();
}
