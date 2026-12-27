// Tarif (spec.js → normalizeSpec) → three.js sahne ağacı. DOM gerektirmez (Node testlerinde de çalışır).
// THREE dışarıdan verilir: buildModel(THREE, spec).
const D2R = Math.PI / 180;

/** Simetri ekseni Y olan geometriyi istenen eksene çevir. */
function orientY(g, axis) {
  if (axis === "x") g.rotateZ(-Math.PI / 2);
  else if (axis === "z") g.rotateX(Math.PI / 2);
  return g;
}
/** Kalınlığı Z yönünde olan (extrude) geometriyi istenen eksene çevir. */
function orientZ(g, axis) {
  if (axis === "y") g.rotateX(Math.PI / 2);
  else if (axis === "x") g.rotateY(Math.PI / 2);
  return g;
}

function gearShape(THREE, { teeth, module: m, bore }) {
  const rp = (m * teeth) / 2, ra = rp + m, rf = Math.max(rp - 1.25 * m, m * 0.5), p = (2 * Math.PI) / teeth;
  const s = new THREE.Shape();
  const pt = (r, a, first) => (first ? s.moveTo(r * Math.cos(a), r * Math.sin(a)) : s.lineTo(r * Math.cos(a), r * Math.sin(a)));
  for (let i = 0; i < teeth; i++) {
    const c = i * p;
    pt(rf, c - 0.5 * p, i === 0);
    pt(rf, c - 0.3 * p); pt(rp, c - 0.24 * p);
    for (let k = 0; k <= 3; k++) pt(ra, c - 0.13 * p + (0.26 * p * k) / 3);
    pt(rp, c + 0.24 * p); pt(rf, c + 0.3 * p);
  }
  s.closePath();
  if (bore > 0) { const h = new THREE.Path(); h.absarc(0, 0, bore / 2, 0, Math.PI * 2, true); s.holes.push(h); }
  return s;
}

function polyShape(THREE, points, holes) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes || []) {
    if (h.circle) { const p = new THREE.Path(); p.absarc(h.circle[0], h.circle[1], h.circle[2], 0, Math.PI * 2, true); s.holes.push(p); }
    else s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  }
  return s;
}

function polylineCurve(THREE, pts, closed) {
  const v = pts.map((p) => new THREE.Vector3(...p));
  if (closed) v.push(v[0].clone());
  const len = [0];
  for (let i = 1; i < v.length; i++) len.push(len[i - 1] + v[i].distanceTo(v[i - 1]));
  const total = len.at(-1) || 1;
  const c = new THREE.Curve();
  c.getPoint = (t, target = new THREE.Vector3()) => {
    const d = t * total;
    let i = 1;
    while (i < len.length - 1 && len[i] < d) i++;
    const seg = len[i] - len[i - 1] || 1;
    return target.copy(v[i - 1]).lerp(v[i], (d - len[i - 1]) / seg);
  };
  return c;
}

/** Tek parçanın geometrisi (mm). */
export function partGeometry(THREE, part, q = 1) {
  const g = part.geo, ax = part.axis;
  const seg = (n) => Math.max(3, Math.round(n * q));
  switch (part.shape) {
    case "box": {
      const [x, y, z] = g.size;
      if (g.radius > 0 && THREE.RoundedBoxGeometry) return new THREE.RoundedBoxGeometry(x, y, z, 3, g.radius);
      return new THREE.BoxGeometry(x, y, z);
    }
    case "cylinder": case "cone":
      return orientY(new THREE.CylinderGeometry(g.r2, g.r, g.h, seg(g.segments), 1, false), ax);
    case "prism": return orientY(new THREE.CylinderGeometry(g.r, g.r, g.h, g.sides, 1, false), ax);
    case "sphere": return new THREE.SphereGeometry(g.r, seg(48), seg(32));
    case "capsule": return orientY(new THREE.CapsuleGeometry(g.r, Math.max(0, g.h - 2 * g.r), seg(8), seg(32)), ax);
    case "torus": return orientY(new THREE.TorusGeometry(g.r, g.tube, seg(20), seg(96), g.arc * D2R).rotateX(Math.PI / 2), ax);
    case "tube": {
      const curve = g.smooth ? new THREE.CatmullRomCurve3(g.path.map((p) => new THREE.Vector3(...p)), g.closed, "centripetal")
        : polylineCurve(THREE, g.path, g.closed);
      return new THREE.TubeGeometry(curve, seg(Math.min(600, g.path.length * (g.smooth ? 24 : 12))), g.r, seg(12), g.closed && g.smooth);
    }
    case "extrude": {
      const geo = new THREE.ExtrudeGeometry(polyShape(THREE, g.points, g.holes), {
        depth: g.depth, bevelEnabled: g.bevel > 0, bevelSize: g.bevel, bevelThickness: g.bevel, bevelSegments: 2, curveSegments: seg(24),
      });
      geo.translate(0, 0, -g.depth / 2);
      return orientZ(geo, ax || "z");
    }
    case "lathe": return orientY(new THREE.LatheGeometry(g.profile.map(([r, y]) => new THREE.Vector2(r, y)), seg(g.segments)), ax);
    case "gear": {
      const geo = new THREE.ExtrudeGeometry(gearShape(THREE, g), { depth: g.thickness, bevelEnabled: false, curveSegments: seg(24) });
      geo.translate(0, 0, -g.thickness / 2);
      return orientY(geo.rotateX(Math.PI / 2), ax);
    }
    case "spring": {
      const c = new THREE.Curve();
      c.getPoint = (t, target = new THREE.Vector3()) => {
        const a = Math.PI * 2 * g.turns * t;
        return target.set(g.r * Math.cos(a), -g.h / 2 + g.h * t, g.r * Math.sin(a));
      };
      return orientY(new THREE.TubeGeometry(c, seg(Math.min(1600, g.turns * 32)), g.wire, seg(10), false), ax);
    }
  }
  return new THREE.BoxGeometry(1, 1, 1);
}

/**
 * Sahne ağacını kurar. Dönen: { root, meshes, byPart, stats }.
 * Her mesh.userData: { partId, material, color, opacity, edge? }; her mesh'in "edges" çocuğu (LineSegments) vardır.
 */
export function buildModel(THREE, spec, { quality = 1, edgeAngle = 24 } = {}) {
  const root = new THREE.Group();
  root.name = spec.name || "model";
  const placeholder = new THREE.MeshBasicMaterial();
  const lineMat = new THREE.LineBasicMaterial();
  const nodes = new Map();
  const byId = new Map(spec.parts.map((p) => [p.id, p]));
  for (const p of spec.parts) {
    const node = new THREE.Group();
    node.name = p.id;
    node.position.set(...p.pos);
    node.rotation.set(p.rot[0] * D2R, p.rot[1] * D2R, p.rot[2] * D2R);
    node.scale.set(...p.scale);
    const geo = partGeometry(THREE, p, quality);
    geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, placeholder);
    mesh.name = p.id + ":mesh";
    mesh.userData = { partId: p.id, material: p.material, color: p.color || null, opacity: p.opacity ?? null };
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, edgeAngle), lineMat);
    edges.userData = { edge: true };
    edges.name = "edges";
    mesh.add(edges);
    node.add(mesh);
    nodes.set(p.id, node);
  }
  for (const p of spec.parts) (p.parent ? nodes.get(p.parent) : root).add(nodes.get(p.id));
  // diziler / aynalar: en derindeki önce (iç içe diziler doğru çoğalsın)
  const depth = (p) => { let d = 0; for (let q = p; q.parent && d < 60; q = byId.get(q.parent)) d++; return d; };
  for (const p of [...spec.parts].sort((a, b) => depth(b) - depth(a))) {
    if (!p.array && !p.mirror) continue;
    const node = nodes.get(p.id), parent = node.parent;
    const holder = new THREE.Group();
    holder.name = p.id + ":array";
    parent.remove(node);
    const a = p.array;
    const count = a?.count || 1;
    // merkeze göre konum bir kez hesaplanır: kopyalar ilk örneğin kaydırılmış konumunu yeniden kaydırmasın
    const rel = a?.radial ? node.position.clone().sub(new THREE.Vector3(...a.center)) : null;
    for (let i = 0; i < count; i++) {
      const inst = i === 0 ? node : node.clone(true);
      if (a?.radial) {
        const pivot = new THREE.Group();
        pivot.position.set(...a.center);
        const step = Math.abs(a.angle) >= 360 ? a.angle / count : a.angle / Math.max(1, count - 1);
        pivot.rotation[a.radial] = ((a.start || 0) + step * i) * D2R;
        inst.position.copy(rel);
        pivot.add(inst);
        holder.add(pivot);
      } else {
        if (a?.step) inst.position.add(new THREE.Vector3(...a.step).multiplyScalar(i));
        holder.add(inst);
      }
    }
    for (const m of p.mirror || []) {
      for (const child of [...holder.children]) {
        const mg = new THREE.Group();
        mg.scale[m] = -1;
        mg.add(child.clone(true));
        holder.add(mg);
      }
    }
    parent.add(holder);
  }
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o.userData.partId) meshes.push(o); });
  const byPart = new Map();
  for (const m of meshes) { if (!byPart.has(m.userData.partId)) byPart.set(m.userData.partId, []); byPart.get(m.userData.partId).push(m); }
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  let tris = 0;
  for (const m of meshes) tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  // patlatma vektörleri: parçanın merkezinden modelin merkezine göre dışa (ya da tarifteki explode yönü)
  const tmp = new THREE.Vector3(), inv = new THREE.Matrix4();
  const radius = Math.max(size.x, size.y, size.z) / 2 || 1;
  for (const m of meshes) {
    const part = byId.get(m.userData.partId);
    const wc = m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld);
    let off;
    if (part.explode) off = new THREE.Vector3(...part.explode);
    else {
      off = wc.clone().sub(center);
      if (off.length() < radius * 0.05) off.set(0, radius * 0.25, 0);
      off.multiplyScalar(0.9);
    }
    inv.copy(m.parent.matrixWorld).invert();
    const a = wc.clone().applyMatrix4(inv), b = tmp.copy(wc).add(off).applyMatrix4(inv);
    m.userData.base = m.position.clone();
    m.userData.explode = b.sub(a).clone();
    m.userData.center = wc;
  }
  const parts = spec.parts.map((p) => {
    const ms = byPart.get(p.id) || [];
    const bb = ms[0]?.geometry.boundingBox;
    const dims = bb ? bb.getSize(new THREE.Vector3()).multiply(new THREE.Vector3(...p.scale.map(Math.abs))) : null;
    return { id: p.id, name: p.name, label: p.label, shape: p.shape, material: p.material, color: p.color, count: ms.length,
      dims: dims ? [dims.x, dims.y, dims.z].map((v) => Math.round(v * 10) / 10) : null };
  });
  return {
    root, meshes, byPart, parts,
    stats: { size: [size.x, size.y, size.z].map((v) => Math.round(v * 10) / 10), center: [center.x, center.y, center.z],
      min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z], triangles: Math.round(tris), instances: meshes.length, parts: spec.parts.length },
  };
}

/** Patlatma oranı (0 = toplu, 1 = tam patlatılmış). */
export function setExplode(model, f) {
  for (const m of model.meshes) m.position.copy(m.userData.base).addScaledVector(m.userData.explode, f);
  model.root.updateMatrixWorld(true);
}

/** Geometrinin işaretli hacmi (yerel): eksi ise üçgenler içe bakıyordur. */
function volumeOf(pos, idx) {
  const n = idx ? idx.count : pos.count, at = (i) => (idx ? idx.getX(i) : i); let v = 0;
  for (let i = 0; i < n; i += 3) {
    const p = at(i), q = at(i + 1), r = at(i + 2), ax = pos.getX(p), ay = pos.getY(p), az = pos.getZ(p), bx = pos.getX(q), by = pos.getY(q), bz = pos.getZ(q), cx = pos.getX(r), cy = pos.getY(r), cz = pos.getZ(r);
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

/** Tarifteki baskı grupları (print alanı), yazıldığı sırayla. */
export const printGroups = (spec) => [...new Set((spec?.parts || []).map((p) => p.print).filter(Boolean))];

/** İkili STL (mm). Aynalanmış ya da ters örülmüş parçalarda üçgen yönü düzeltilir. print: yalnız o baskı grubu; kök parçanın
 * duruşu geri alınır (parça tablaya düz yatsın) ve taban z=0'a, orta nokta x=y=0'a taşınır. */
export function toSTL(THREE, model, { print = "", spec = null } = {}) {
  model.root.updateMatrixWorld(true);
  const tris = [], byId = new Map((spec?.parts || []).map((p) => [p.id, p])), only = print ? new Set([...byId.values()].filter((p) => p.print === print).map((p) => p.id)) : null;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), back = new THREE.Matrix4();
  if (only) {
    let p = byId.get([...only][0]); while (p?.parent && byId.get(p.parent)) p = byId.get(p.parent);
    if (p) back.makeRotationFromEuler(new THREE.Euler(...p.rot.map((v) => v * D2R))).invert();
  }
  for (const m of model.meshes) {
    if (only && !only.has(m.userData.partId)) continue;
    const g = m.geometry, pos = g.attributes.position, idx = g.index, mw = only ? back.clone().multiply(m.matrixWorld) : m.matrixWorld, flip = (mw.determinant() < 0) !== (volumeOf(pos, idx) < 0);
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(mw);
      b.fromBufferAttribute(pos, flip ? i2 : i1).applyMatrix4(mw);
      c.fromBufferAttribute(pos, flip ? i1 : i2).applyMatrix4(mw);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
      if (n.lengthSq() < 1e-18) continue;
      n.normalize();
      tris.push(n.x, n.y, n.z, a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  }
  if (only) {   // tablaya oturt
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < tris.length; i += 12) for (let k = 3; k < 12; k++) { const v = tris[i + k], j = k % 3; if (v < lo[j]) lo[j] = v; if (v > hi[j]) hi[j] = v; }
    const d = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
    for (let i = 0; i < tris.length; i += 12) for (let k = 3; k < 12; k++) tris[i + k] -= d[k % 3];
  }
  const nt = tris.length / 12, buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
  const head = "Jarvis 3D model (mm)";
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, nt, true);
  let o = 84;
  for (let t = 0; t < nt; t++) {
    // STL'de Z yukarıdır: (x, y, z)_three → (x, -z, y)
    for (let k = 0; k < 4; k++) {
      const j = t * 12 + k * 3;
      dv.setFloat32(o, tris[j], true); dv.setFloat32(o + 4, -tris[j + 2], true); dv.setFloat32(o + 8, tris[j + 1], true); o += 12;
    }
    o += 2;
  }
  return buf;
}
