// 3D model tarifi (JSON) — Jarvis'in tasarladığı parçalı modeller. three.js'e bağımlı değildir
// (Node testlerinde ve doğrulamada kullanılır). Python tarafı: jarvis/tools/model3d.py.
//
// Birim: mm, açı: derece, Y yukarı. Örnek:
// { "name": "Mini drone", "parts": [
//   { "id": "govde", "shape": "box", "size": [60, 18, 60], "radius": 4, "material": "carbon", "label": "Gövde" },
//   { "id": "kol", "shape": "cylinder", "r": 3, "h": 70, "axis": "x", "pos": [35, 0, 0], "parent": "govde",
//     "array": { "count": 4, "radial": "y" } } ] }

export const SHAPES = {
  box: "size [x,y,z], radius (köşe yuvarlatma)",
  cylinder: "r, h, r2 (üst yarıçap, koni için), segments",
  cone: "r (taban), r2 (tepe, varsayılan 0), h",
  sphere: "r, scale [x,y,z] (elipsoit için)",
  capsule: "r, h (toplam boy)",
  torus: "r (halka), tube (kalınlık), arc (derece)",
  tube: "path [[x,y,z],…], r, smooth, closed (boru/kablo/çerçeve)",
  extrude: "points [[x,y],…] (profil), holes [[[x,y],…] | {circle:[x,y,r]}], depth, bevel",
  lathe: "profile [[yarıçap,y],…] (döndürerek gövde: şişe, nozul, mil), segments",
  gear: "teeth, module (diş boyu, varsayılan 2), thickness, bore (mil deliği çapı)",
  spring: "r (yay yarıçapı), wire (tel yarıçapı), turns, h",
  prism: "r, h, sides (altıgen somun = 6)",
};

export const MATERIALS = {
  gold: { color: "#d8a94a", metal: 1, rough: 0.28 },
  steel: { color: "#a4adb6", metal: 1, rough: 0.34 },
  aluminum: { color: "#c9ced5", metal: 0.9, rough: 0.42 },
  titanium: { color: "#8c9198", metal: 1, rough: 0.38 },
  chrome: { color: "#eef0f2", metal: 1, rough: 0.08 },
  copper: { color: "#c8763a", metal: 1, rough: 0.32 },
  brass: { color: "#c9a94a", metal: 1, rough: 0.35 },
  red: { color: "#9e1b1b", metal: 0.6, rough: 0.3 },
  carbon: { color: "#232427", metal: 0.25, rough: 0.55 },
  plastic: { color: "#e3e5e8", metal: 0, rough: 0.5 },
  rubber: { color: "#202124", metal: 0, rough: 0.92 },
  glass: { color: "#a8dcff", metal: 0, rough: 0.05, opacity: 0.32 },
  pcb: { color: "#1d6b3a", metal: 0.1, rough: 0.6 },
  wood: { color: "#9c6b3f", metal: 0, rough: 0.8 },
  led: { color: "#7fd7ff", metal: 0, rough: 0.3, emissive: true },
  energy: { color: "#9fe8ff", metal: 0, rough: 0.2, emissive: true },
};

const AXES = new Set(["x", "y", "z"]);
export const LIMITS = { parts: 400, instances: 6000, array: 360, points: 400, segments: 128 };

const num = (v, d, lo = -1e6, hi = 1e6) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const vec = (v, d) => (Array.isArray(v) && v.length >= 3 ? [num(v[0], d[0]), num(v[1], d[1]), num(v[2], d[2])] : typeof v === "number" ? [v, v, v] : d);
const pts2 = (a) => (Array.isArray(a) ? a.filter((p) => Array.isArray(p) && p.length >= 2).slice(0, LIMITS.points).map((p) => [num(p[0], 0), num(p[1], 0)]) : []);
const pts3 = (a) => (Array.isArray(a) ? a.filter((p) => Array.isArray(p) && p.length >= 3).slice(0, LIMITS.points).map((p) => [num(p[0], 0), num(p[1], 0), num(p[2], 0)]) : []);
const hexColor = (c) => (typeof c === "string" && /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c.trim()) ? (c.trim()[0] === "#" ? c.trim() : "#" + c.trim()) : null);

/** Metin ya da nesne → tarif. Hatalıysa Error (mesajı yapay zekâya geri verilir). */
export function parseSpec(input) {
  let s = input;
  if (typeof s === "string") {
    const t = s.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
    try { s = JSON.parse(t); } catch (e) { throw new Error("Model tarifi geçerli JSON değil: " + e.message); }
  }
  if (Array.isArray(s)) s = { parts: s };
  if (!s || typeof s !== "object") throw new Error("Model tarifi bir nesne olmalı: {name, parts:[…]}");
  return normalizeSpec(s);
}

/** Alanları denetler, varsayılanları doldurur; {spec, warnings} döndürür. */
export function normalizeSpec(raw) {
  const warnings = [];
  const parts0 = Array.isArray(raw.parts) ? raw.parts : [];
  if (!parts0.length) throw new Error("parts boş: en az bir parça gerekli (ör. {shape:'box', size:[40,10,40]}).");
  if (parts0.length > LIMITS.parts) warnings.push(`Çok fazla parça (${parts0.length}); ilk ${LIMITS.parts} alındı.`);
  const ids = new Set();
  const parts = [];
  parts0.slice(0, LIMITS.parts).forEach((raw0, i) => {
    if (!raw0 || typeof raw0 !== "object") return;
    const p0 = raw0.geo && typeof raw0.geo === "object" ? { ...raw0.geo, ...raw0 } : raw0;  // zaten işlenmiş tarif
    const shape = String(p0.shape || p0.type || "").toLowerCase();
    if (!SHAPES[shape]) { warnings.push(`Parça ${p0.id || i}: bilinmeyen şekil "${shape}" (geçerli: ${Object.keys(SHAPES).join(", ")}) — atlandı.`); return; }
    let id = String(p0.id || `${shape}${i + 1}`).slice(0, 60);
    while (ids.has(id)) id += "_";
    ids.add(id);
    const p = { id, shape, name: String(p0.name || p0.label || id).slice(0, 80) };
    if (p0.label) p.label = String(p0.label).slice(0, 80);
    if (p0.note) p.note = String(p0.note).slice(0, 160);
    if (p0.print) p.print = String(p0.print).replace(/[^\w-]+/g, "_").slice(0, 40);   // 3D baskı grubu: aynı adlılar tek STL olur
    p.pos = vec(p0.pos ?? p0.position, [0, 0, 0]);
    p.rot = vec(p0.rot ?? p0.rotation, [0, 0, 0]);
    p.scale = vec(p0.scale ?? 1, [1, 1, 1]);
    if (p0.parent != null && p0.parent !== "") p.parent = String(p0.parent);
    if (p0.axis && AXES.has(String(p0.axis).toLowerCase())) p.axis = String(p0.axis).toLowerCase();
    const mat = String(p0.material || "").toLowerCase();
    p.material = MATERIALS[mat] ? mat : (mat ? (warnings.push(`Parça ${id}: bilinmeyen malzeme "${mat}", steel kullanıldı.`), "steel") : "steel");
    const col = hexColor(p0.color);
    if (col) p.color = col;
    if (p0.opacity != null) p.opacity = num(p0.opacity, 1, 0.05, 1);
    if (Array.isArray(p0.explode)) p.explode = vec(p0.explode, [0, 0, 0]);
    const g = {};
    switch (shape) {
      case "box": g.size = vec(p0.size ?? [p0.w ?? p0.x ?? 10, p0.h ?? p0.y ?? 10, p0.d ?? p0.z ?? 10], [10, 10, 10]).map((v) => Math.max(0.01, Math.abs(v)));
        g.radius = Math.min(num(p0.radius, 0, 0), Math.min(...g.size) / 2); break;
      case "cylinder": g.r = num(p0.r ?? (p0.d != null ? p0.d / 2 : undefined), 5, 0.01); g.r2 = num(p0.r2, g.r, 0); g.h = num(p0.h, 10, 0.01); g.segments = num(p0.segments, 48, 3, LIMITS.segments) | 0; break;
      case "cone": g.r = num(p0.r, 5, 0); g.r2 = num(p0.r2, 0, 0); g.h = num(p0.h, 10, 0.01); g.segments = num(p0.segments, 48, 3, LIMITS.segments) | 0; break;
      case "prism": g.r = num(p0.r, 5, 0.01); g.h = num(p0.h, 5, 0.01); g.sides = num(p0.sides, 6, 3, 64) | 0; break;
      case "sphere": g.r = num(p0.r ?? (p0.d != null ? p0.d / 2 : undefined), 5, 0.01); break;
      case "capsule": g.r = num(p0.r, 4, 0.01); g.h = Math.max(num(p0.h, 20, 0.01), 2 * g.r); break;
      case "torus": g.r = num(p0.r, 10, 0.01); g.tube = num(p0.tube, 2, 0.01); g.arc = num(p0.arc, 360, 1, 360); break;
      case "tube": g.path = pts3(p0.path ?? p0.points); g.r = num(p0.r, 1.5, 0.01); g.smooth = p0.smooth !== false; g.closed = !!p0.closed;
        if (g.path.length < 2) throw new Error(`Parça ${id}: tube için path en az 2 nokta olmalı ([[x,y,z],…]).`); break;
      case "extrude": g.points = pts2(p0.points ?? p0.profile); g.depth = num(p0.depth ?? p0.h, 5, 0.01); g.bevel = num(p0.bevel, 0, 0, 50);
        g.holes = (Array.isArray(p0.holes) ? p0.holes : []).slice(0, 80).map((h) => (h && h.circle ? { circle: [num(h.circle[0], 0), num(h.circle[1], 0), num(h.circle[2], 1, 0.01)] } : pts2(h))).filter((h) => h.circle || h.length >= 3);
        if (g.points.length < 3) throw new Error(`Parça ${id}: extrude için points en az 3 nokta olmalı ([[x,y],…]).`); break;
      case "lathe": g.profile = pts2(p0.profile ?? p0.points).map(([r, y]) => [Math.max(0, r), y]); g.segments = num(p0.segments, 64, 3, LIMITS.segments) | 0;
        if (g.profile.length < 2) throw new Error(`Parça ${id}: lathe için profile en az 2 nokta olmalı ([[yarıçap,y],…]).`); break;
      case "gear": g.teeth = num(p0.teeth, 20, 6, 200) | 0; g.module = num(p0.module, 2, 0.1, 50); g.thickness = num(p0.thickness ?? p0.h, 6, 0.1); g.bore = num(p0.bore, 0, 0); break;
      case "spring": g.r = num(p0.r, 8, 0.1); g.wire = num(p0.wire, 1, 0.05); g.turns = num(p0.turns, 6, 0.5, 80); g.h = num(p0.h, 30, 0.1); break;
    }
    p.geo = g;
    if (p0.array && typeof p0.array === "object") {
      const a = p0.array, count = num(a.count, 1, 1, LIMITS.array) | 0;
      // tek örnekli dairesel dizi de geçerli: parçayı bir merkez etrafında start derece döndürür
      if (count > 1 || ((a.radial || a.axis) && num(a.start, 0, -360, 360) % 360 !== 0)) {
        if (a.radial || a.axis) {
          const ax = String(typeof a.radial === "string" ? a.radial : a.axis || a.radial?.axis || "y").toLowerCase();
          p.array = { count, radial: AXES.has(ax) ? ax : "y", angle: num(a.angle, 360, -360, 360), start: num(a.start, 0, -360, 360), center: vec(a.center, [0, 0, 0]) };
        } else p.array = { count, step: vec(a.step ?? a.offset, [10, 0, 0]) };
      }
    }
    if (p0.mirror) {
      const m = (Array.isArray(p0.mirror) ? p0.mirror : [p0.mirror]).map((x) => String(x).toLowerCase()).filter((x) => AXES.has(x));
      if (m.length) p.mirror = [...new Set(m)];
    }
    parts.push(p);
  });
  if (!parts.length) throw new Error("Geçerli parça kalmadı: " + warnings.join(" "));
  // ebeveynler: yoksa uyar, döngüleri kır
  const byId = new Map(parts.map((p) => [p.id, p]));
  for (const p of parts) {
    if (p.parent && !byId.has(p.parent)) { warnings.push(`Parça ${p.id}: ebeveyn "${p.parent}" yok — köke bağlandı.`); delete p.parent; }
  }
  for (const p of parts) {
    const seen = new Set([p.id]);
    for (let q = p; q.parent; q = byId.get(q.parent)) {
      if (seen.has(q.parent)) { warnings.push(`Parça ${p.id}: ebeveyn döngüsü kırıldı.`); delete p.parent; break; }
      seen.add(q.parent);
    }
  }
  const inst = countInstances(parts);
  if (inst > LIMITS.instances) throw new Error(`Model çok büyük (${inst} parça örneği; en fazla ${LIMITS.instances}). Dizi (array) sayılarını azalt.`);
  const dims = Array.isArray(raw.dims) ? raw.dims.slice(0, 40).filter((d) => d && Array.isArray(d.from) && Array.isArray(d.to))
    .map((d) => ({ from: vec(d.from, [0, 0, 0]), to: vec(d.to, [0, 0, 0]), text: String(d.text || "").slice(0, 40) })) : [];
  const spec = {
    name: String(raw.name || raw.title || "Model").slice(0, 80),
    description: String(raw.description || "").slice(0, 600),
    units: "mm",
    style: ["holo", "gold", "solid", "spectrum"].includes(raw.style) ? raw.style : "holo",
    parts, dims,
  };
  return { spec, warnings, instances: inst };
}

/** Kaydetmek için düz tarif (geo alanları parçanın kendisine açılır; yapay zekânın yazdığı biçim). */
export function plainSpec(spec) {
  return { ...spec, parts: spec.parts.map(({ geo, ...p }) => {
    const o = { id: p.id, name: p.name, shape: p.shape, ...geo };
    for (const [k, v] of Object.entries(p)) {
      if (k in o) continue;
      if (k === "pos" || k === "rot") { if (v.some((x) => x)) o[k] = v; continue; }
      if (k === "scale") { if (v.some((x) => x !== 1)) o[k] = v; continue; }
      o[k] = v;
    }
    return o;
  }) };
}

/** Diziler ve aynalarla birlikte toplam parça örneği sayısı. */
export function countInstances(parts) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const mult = (p) => (p.array?.count || 1) * 2 ** (p.mirror?.length || 0);
  let n = 0;
  for (const p of parts) {
    let m = mult(p);
    for (let q = p, guard = 0; q.parent && guard < 50; q = byId.get(q.parent), guard++) m *= mult(byId.get(q.parent));
    n += m;
  }
  return n;
}

/** Yapay zekâ için kısa tarif özeti (talimatlarda kullanılır). */
/** Şablon araması için: küçük harf, Türkçe harfler sade, yalnızca harf/rakam; başı ve sonu boşluklu. */
export function fold3d(s) {
  return " " + String(s || "").toLowerCase().replace(/[çğıöşüâîû]/g, (c) => "cgiosuaiu"["çğıöşüâîû".indexOf(c)])
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";
}

/** İstekteki nesneye uyan hazır şablonun tarifi (kopya) ya da null. Birden çok nesne geçerse en sondaki seçilir
 * ("masa lambası" → lamba); aynı yerde uzun anahtar önce gelir. Anahtar sonu "$": tam sözcük. */
export function matchTemplate(templates, request) {
  const text = fold3d(request);
  let best = null, bi = -1, bl = 0;
  for (const t of templates || []) for (const k of t.keys || []) {
    const needle = " " + k.replace(/\$$/, "") + (k.endsWith("$") ? " " : "");
    const i = text.lastIndexOf(needle);
    if (i >= 0 && (i > bi || (i === bi && needle.length > bl))) { best = t; bi = i; bl = needle.length; }
  }
  return best ? JSON.parse(JSON.stringify(best.spec)) : null;
}

export function specHelp() {
  return "Şekiller: " + Object.entries(SHAPES).map(([k, v]) => `${k}(${v})`).join("; ") +
    ". Ortak alanlar: id, name, label (ekranda etiket), pos [x,y,z] mm, rot [x,y,z] derece, scale, axis (x|y|z: silindir/koni/yay/dişli/torus/lathe ekseni, varsayılan y; extrude için kalınlık yönü, varsayılan z), parent (başka parçanın id'si: ona göre konum), material (" +
    Object.keys(MATERIALS).join(", ") + "), color (#hex), array {count, radial:'y', angle, start (başlangıç açısı), center} ya da {count, step:[x,y,z]}, mirror 'x'|['x','z'], explode [x,y,z]. Kökte: name, description, style (holo|gold|solid|spectrum), dims [{from,to,text}].";
}
