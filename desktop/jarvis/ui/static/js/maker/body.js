// Devrenin gerçek montajı: kart, parçalar ve kablolar gerçek ölçüleriyle, 3D yazıcıda basılabilen montaj tablasının üstünde.
// Ayrı bir gövde tasarımı olmayan her projede kullanılır; böylece her devrenin döndürülebilen bir 3D modeli ve basılacak bir parçası olur.
import { layoutCircuit, wirePath } from "../os-projects.js";

const r1 = (v) => Math.round(v * 10) / 10;
export function roundRect(w, h, r, n = 5) {
  const p = [];
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let i = 0; i <= n; i++) { const a = ((a0 + (90 * i) / n) * Math.PI) / 180; p.push([r1(sx * (w / 2 - r) + r * Math.cos(a)), r1(sy * (h / 2 - r) + r * Math.sin(a))]); }
  return p;
}

/** { name, board, components, connections } → model3d tarifi. Kart yan yatmaz: x sağ, y yukarı, z öne. */
export function trayModel({ name = "Proje", board = "uno", components = [], connections = [], description = "" } = {}) {
  const L = layoutCircuit(board, components.slice(0, 16), connections.slice(0, 80), { real: true }), parts = [];
  let x0 = 0, x1 = 0, z0 = 0, z1 = 0, floor = 0;
  for (const it of L.items) floor = Math.min(floor, it.board ? -5 : it.pos[1]);
  for (const it of L.items) {
    const id = String(it.id).replace(/\W+/g, "_"), turn = it.ry === 180, ids = new Set(it.spec.parts.map((p) => p.id));
    for (const p of it.spec.parts) {
      const q = { ...p, id: `${id}__${p.id}` }, ex = Array.isArray(p.explode) ? p.explode : [0, 0, 0], e = turn ? [-ex[0], ex[1], -ex[2]] : ex;
      q.explode = [r1(e[0] + it.exp[0] * 1.4), r1(e[1] + it.exp[1]), r1(e[2] + it.exp[2] * 1.4)];
      if (p.parent && ids.has(p.parent)) q.parent = `${id}__${p.parent}`;
      else {
        const [x, y, z] = p.pos || [0, 0, 0], [a, b, c] = p.rot || [0, 0, 0];
        q.pos = (turn ? [it.pos[0] - x, it.pos[1] + y, it.pos[2] - z] : [it.pos[0] + x, it.pos[1] + y, it.pos[2] + z]).map(r1);
        if (turn) {   // Y çevresinde yarım tur: Rx(-a)·Ry(180+b)·Rz(c)
          q.rot = [-a, 180 + b, c];
          if (p.array?.step) q.array = { ...p.array, step: [-p.array.step[0], p.array.step[1], -p.array.step[2]] };
          if (p.array?.center) q.array = { ...p.array, center: [it.pos[0] - p.array.center[0], it.pos[1] + p.array.center[1], it.pos[2] - p.array.center[2]] };
        } else if (p.array?.center) q.array = { ...p.array, center: p.array.center.map((v, i) => r1(v + it.pos[i])) };
        else if (p.array?.radial) q.array = { ...p.array, center: it.pos.map(r1) };
        if (turn && p.array?.radial && !p.array.center) q.array = { ...p.array, center: it.pos.map(r1) };
      }
      parts.push(q);
    }
    const main = parts.find((q) => q.id.startsWith(id + "__") && !q.label); if (main && !it.spec.parts.some((p) => p.label)) main.label = it.name;
    const cx = it.board ? 0 : it.pos[0], cz = it.board ? 0 : it.pos[2];
    x0 = Math.min(x0, cx - it.size[0] / 2); x1 = Math.max(x1, cx + it.size[0] / 2); z0 = Math.min(z0, cz - it.size[2] / 2); z1 = Math.max(z1, cz + it.size[2] / 2);
  }
  // ayna kopyaları kök dışında kalsın diye aynalı kök parçalar kendi konumunda çoğaltılır
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; if (!p.mirror || p.parent) continue;
    const it = L.items.find((q) => p.id.startsWith(String(q.id).replace(/\W+/g, "_") + "__")), axes = Array.isArray(p.mirror) ? p.mirror : [p.mirror], c = it.pos, out = [];
    delete p.mirror;
    const n = axes.length === 2 ? [[1, 0], [0, 1], [1, 1]] : [[1]];
    n.forEach((on, k) => { const pos = [...p.pos]; on.forEach((v, j) => { if (v) { const a = "xyz".indexOf(axes[j]); pos[a] = r1(2 * c[a] - pos[a]); } }); out.push({ ...p, id: `${p.id}_m${k + 1}`, pos, label: undefined }); });
    parts.splice(i + 1, 0, ...out);
  }
  L.wires.slice(0, 48).forEach((w, i) => parts.push({ id: `kablo${i + 1}`, name: `${w.from} → ${w.to}`, shape: "tube", r: 0.55, material: "plastic", color: w.color, path: wirePath(w, i, 7).map((p) => p.map(r1)), explode: [0, 16, 0] }));
  const m = 9, w = r1(x1 - x0 + m * 2), d = r1(z1 - z0 + m * 2), cx = r1((x0 + x1) / 2), cz = r1((z0 + z1) / 2), th = 3, y = r1(floor - th / 2 - 0.2), B = L.items[0].size, tray = { print: "1_montaj_tablasi", material: "plastic", color: "#2b323a" };
  const holes = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ circle: [r1(a * (w / 2 - 6)), r1(b * (d / 2 - 6)), 1.7] }));
  parts.push({ id: "tabla", name: "Montaj tablası", label: "Montaj tablası", shape: "extrude", points: roundRect(w, d, 5), holes, depth: th, axis: "y", pos: [cx, y, cz], explode: [0, -26, 0], ...tray });
  parts.push({ id: "kenar", name: "Tabla kenarı", shape: "extrude", points: roundRect(w, d, 5), holes: [roundRect(w - 4.8, d - 4.8, 3)], depth: 7, axis: "y", pos: [cx, r1(y + th / 2 + 3.4), cz], explode: [0, -26, 0], ...tray });
  const h = r1(-1.7 - (y + th / 2)); if (h > 1) [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b], i) => parts.push({ id: `ayak${i + 1}`, name: "Kart ayağı", shape: "cylinder", r: 2.6, h, pos: [r1(a * (B[0] / 2 - 3.4)), r1(y + th / 2 + h / 2 - 0.05), r1(b * (B[2] / 2 - 3.4))], explode: [0, -26, 0], ...tray }));
  return { name, description: description || `${L.boardName} ve ${components.length} parçanın gerçek ölçülü montajı.`, style: "holo", parts };
}
