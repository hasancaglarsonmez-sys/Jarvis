// Holografik 3D görüntüleyici (film atölyesi tarzı): camgöbeği hologram, altın tel kafes, katı malzeme ve
// spektrum görünümleri; patlatma, parça listesi, etiket çizgileri, ölçüler, STL/GLB/PNG/JSON dışa aktarma.
// three.js yalnızca gerektiğinde yüklenir (js/vendor/three/three.bundle.min.js).
import { parseSpec, plainSpec, MATERIALS } from "./spec.js";
import { buildModel, setExplode, toSTL, printGroups } from "./build.js";

let threeP = null;
export function loadThree() {
  threeP ||= import("../vendor/three/three.bundle.min.js").catch((e) => { threeP = null; throw new Error("3D motoru yüklenemedi: " + e.message); });
  return threeP;
}

export const MODES = { holo: "HOLO", gold: "ALTIN", solid: "KATI", spectrum: "SPEKTRUM" };
const CY = 0x5ad8ff, AMBER = 0xffb347;
const BLOOM = { holo: [0.55, 0.32, 0.22], spectrum: [0.35, 0.3, 0.45], gold: [0.22, 0.3, 0.8], solid: [0.05, 0.2, 0.97] };

const HOLO_VS = `
#include <clipping_planes_pars_vertex>
varying vec3 vN; varying vec3 vV; varying float vY;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = normalize(-mvPosition.xyz);
  vY = (modelMatrix * vec4(position, 1.0)).y;
  gl_Position = projectionMatrix * mvPosition;
  #include <clipping_planes_vertex>
}`;
const HOLO_FS = `
#include <clipping_planes_pars_fragment>
uniform vec3 color; uniform float time; uniform float opacity; uniform float scanK;
varying vec3 vN; varying vec3 vV; varying float vY;
void main() {
  #include <clipping_planes_fragment>
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float scan = smoothstep(0.92, 1.0, sin(vY * scanK - time * 2.4));
  float a = (0.022 + f * 0.5 + scan * 0.14) * opacity;
  gl_FragColor = vec4(color * (0.22 + f * 1.05 + scan * 0.6), a);
}`;

export class HoloView {
  constructor(THREE, canvas, spec, { mode, interactive = true, bloom = true, animate = true, pixelRatio } = {}) {
    this.T = THREE; this.canvas = canvas; this.spec = spec; this.interactive = interactive;
    this.mode = MODES[mode] ? mode : (MODES[spec.style] ? spec.style : "holo");
    this.explodeF = 0; this.sel = null; this.wire = true; this.t0 = performance.now(); this.buildDur = animate ? 1800 : 0;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" }));
    r.setPixelRatio(pixelRatio || Math.min(globalThis.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace; r.localClippingEnabled = true;
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x01070f);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envTex = this.pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
    scene.add(new THREE.HemisphereLight(0xcfefff, 0x0a121a, 0.55));
    this.key = new THREE.DirectionalLight(0xffffff, 1.7); scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0x7fdcff, 0.9); scene.add(this.rim);

    this.model = buildModel(THREE, spec);
    const st = this.model.stats;
    this.R = Math.max(...st.size, 1) / 2;
    this.H = st.size[1];
    this.model.root.position.set(-st.center[0], -st.min[1], -st.center[2]);   // zemine otur, ortala
    scene.add(this.model.root);
    this.model.root.updateMatrixWorld(true);
    this.clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), this.buildDur ? 0 : 1e9);
    this._decor();
    this._dims();

    this.camera = new THREE.PerspectiveCamera(34, 1, this.R / 200, this.R * 200);
    this.target = new THREE.Vector3(0, this.H / 2, 0);
    if (interactive && THREE.OrbitControls) {
      const c = (this.controls = new THREE.OrbitControls(this.camera, canvas));
      c.enableDamping = true; c.dampingFactor = 0.08; c.autoRotate = true; c.autoRotateSpeed = 0.9;
      c.target.copy(this.target); c.minDistance = this.R * 0.3; c.maxDistance = this.R * 30;
      c.addEventListener("start", () => (this.userMoved = true));
    }
    this.setView("iso");
    this.bloom = bloom && THREE.EffectComposer;
    if (this.bloom) {
      this.composer = new THREE.EffectComposer(r);
      this.composer.addPass(new THREE.RenderPass(scene, this.camera));
      this.bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.4, 0.1);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new THREE.OutputPass());
    }
    this._mats = new Map();
    this.setMode(this.mode);
    this.resize(canvas.clientWidth || canvas.width || 800, canvas.clientHeight || canvas.height || 600);
    if (interactive) this._loop();
  }

  // ---------------------------------------------------------- sahne süsü
  _decor() {
    const T = this.T, R = this.R;
    const g = (this.decor = new T.Group());
    const step = 10 ** Math.floor(Math.log10(R / 2 || 1));
    const size = Math.ceil((R * 4.4) / step) * step;
    const grid = new T.GridHelper(size, Math.round(size / step), CY, 0x1b5a74);
    grid.material.transparent = true; grid.material.opacity = 0.16; grid.material.depthWrite = false;
    const polar = new T.PolarGridHelper(R * 1.7, 16, 5, 96, CY, CY);
    polar.material.transparent = true; polar.material.opacity = 0.22; polar.material.depthWrite = false; polar.position.y = 0.01;
    g.add(grid, polar);
    this.ring = new T.Mesh(new T.RingGeometry(R * 1.05, R * 1.12, 96), new T.MeshBasicMaterial({ color: CY, transparent: true, opacity: 0.0, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    g.add(this.ring);
    this.scene.add(g);
  }
  _dims() {
    const T = this.T, d = this.spec.dims || [];
    this.dimItems = [];
    if (!d.length) return;
    const pts = [];
    const off = new T.Vector3(...this.model.root.position.toArray());
    for (const x of d) {
      const a = new T.Vector3(...x.from).add(off), b = new T.Vector3(...x.to).add(off);
      pts.push(a, b);
      const dir = b.clone().sub(a), n = new T.Vector3(0, 1, 0);
      if (Math.abs(dir.clone().normalize().y) > 0.9) n.set(1, 0, 0);
      const tick = n.multiplyScalar(this.R * 0.03);
      pts.push(a.clone().sub(tick), a.clone().add(tick), b.clone().sub(tick), b.clone().add(tick));
      this.dimItems.push({ mid: a.clone().lerp(b, 0.5), text: x.text || `${Math.round(a.distanceTo(b) * 10) / 10} mm` });
    }
    const geo = new T.BufferGeometry().setFromPoints(pts);
    this.dimLines = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85, depthTest: false }));
    this.dimLines.renderOrder = 20;
    this.scene.add(this.dimLines);
  }

  // ------------------------------------------------------------ malzemeler
  _mat(key, make) { if (!this._mats.has(key)) this._mats.set(key, make()); return this._mats.get(key); }
  _clipAll(m) { m.clippingPlanes = [this.clip]; return m; }
  _holo(color) {
    return this._mat("holo" + color, () => this._clipAll(new this.T.ShaderMaterial({
      vertexShader: HOLO_VS, fragmentShader: HOLO_FS, clipping: true, transparent: true, depthWrite: false,
      side: this.T.DoubleSide, blending: this.T.AdditiveBlending,
      uniforms: { color: { value: new this.T.Color(color) }, time: { value: 0 }, opacity: { value: 1 }, scanK: { value: (Math.PI * 2) / (this.R * 0.35) } },
    })));
  }
  _solid(name, color, opacity) {
    const T = this.T, def = MATERIALS[name] || MATERIALS.steel;
    const key = `s:${name}:${color || ""}:${opacity ?? ""}`;
    return this._mat(key, () => {
      const op = opacity ?? def.opacity ?? 1;
      const m = new T.MeshStandardMaterial({ color: new T.Color(color || def.color), metalness: def.metal, roughness: def.rough,
        envMapIntensity: 1.15, side: T.DoubleSide, transparent: op < 1, opacity: op, depthWrite: op >= 1 });
      if (def.emissive) { m.emissive = new T.Color(color || def.color); m.emissiveIntensity = 1.6; }
      return this._clipAll(m);
    });
  }
  _materialFor(mesh) {
    const u = mesh.userData, T = this.T;
    const hot = this.sel && u.partId === this.sel;
    const glow = MATERIALS[u.material]?.emissive;
    switch (this.mode) {
      case "holo": return this._holo(hot ? AMBER : glow ? 0xcff6ff : CY);
      case "gold":
        if (u.material === "glass" || glow) return this._solid(u.material, u.color, u.opacity);
        return hot ? this._solid("copper") : this._solid("gold");
      case "spectrum": return this._mat("spec", () => this._clipAll(new T.MeshNormalMaterial({ side: T.DoubleSide })));
      default: return hot ? this._mat("hot", () => this._clipAll(new T.MeshStandardMaterial({ color: AMBER, emissive: 0x6a3a00, metalness: 0.4, roughness: 0.4, side: T.DoubleSide }))) : this._solid(u.material, u.color, u.opacity);
    }
  }
  _edgeMat(hot) {
    const T = this.T;
    if (hot) return this._mat("e:hot", () => this._clipAll(new T.LineBasicMaterial({ color: AMBER, transparent: true, opacity: 1, depthTest: false })));
    const [c, o, add] = { holo: [0x8fe6ff, 0.5, true], gold: [0x5a3a08, 0.5, false], solid: [0x09141c, 0.4, false], spectrum: [0xffffff, 0.22, true] }[this.mode];
    return this._mat("e:" + this.mode, () => this._clipAll(new T.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending })));
  }
  setMode(mode) {
    const T = this.T;
    this.mode = MODES[mode] ? mode : "holo";
    this.scene.environment = this.mode === "gold" || this.mode === "solid" ? this.envTex : null;
    for (const m of this.model.meshes) {
      m.material = this._materialFor(m);
      m.renderOrder = this.mode === "holo" ? 1 : 0;
      const hot = this.sel && m.userData.partId === this.sel;
      for (const ch of m.children) {
        if (ch.userData.edge) { ch.material = this._edgeMat(hot); ch.visible = this.wire || hot; ch.renderOrder = hot ? 30 : 2; }
        if (ch.userData.wire) ch.visible = this.mode === "gold" && this.wire;
      }
      if (this.mode === "gold" && this.wire && !m.children.some((c) => c.userData.wire)) {
        const w = new T.Mesh(m.geometry, this._mat("wire", () => this._clipAll(new T.MeshBasicMaterial({ color: 0xffe3a3, wireframe: true, transparent: true, opacity: 0.2, depthWrite: false }))));
        w.userData = { wire: true }; w.name = "wire";
        m.add(w);
      }
    }
    this.decor.children.forEach((c) => { if (c.material && c !== this.ring) c.material.opacity = this.mode === "solid" ? 0.1 : c.type === "GridHelper" ? 0.16 : 0.22; });
    if (this.bloomPass) { const [s, rad, th] = BLOOM[this.mode]; this.bloomPass.strength = s; this.bloomPass.radius = rad; this.bloomPass.threshold = th; }
    this.dirty = true;
  }
  setWire(on) { this.wire = !!on; this.setMode(this.mode); }
  select(partId) { this.sel = partId || null; this.setMode(this.mode); }
  explode(f) { this.explodeF = Math.max(0, Math.min(1.5, f)); setExplode(this.model, this.explodeF); this.dirty = true; }
  rebuild() { this.t0 = performance.now(); this.buildDur = 1800; this.clip.constant = 0; }
  setAutoRotate(on) { if (this.controls) this.controls.autoRotate = !!on; }

  // ----------------------------------------------------------------- kamera
  setView(v) {
    const T = this.T, fov = (34 * Math.PI) / 180, dist = (this.R / Math.sin(fov / 2)) * 1.12;
    const dir = { front: [0, 0.08, 1], top: [0, 1, 0.0001], side: [1, 0.08, 0], iso: [1, 0.72, 1.15] }[v] || [1, 0.72, 1.15];
    const d = new T.Vector3(...dir).normalize().multiplyScalar(dist);
    this.camera.position.copy(this.target).add(d);
    this.camera.lookAt(this.target);
    if (this.controls) { this.controls.target.copy(this.target); this.controls.update(); }
    this.key.position.copy(this.camera.position).add(new T.Vector3(this.R, this.R * 2, 0));
    this.rim.position.set(-this.R * 2, this.R, -this.R * 2);
    this.dirty = true;
  }
  resize(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  // ---------------------------------------------------------------- çizim
  tick(now = performance.now()) {
    const t = (now - this.t0) / 1000;
    for (const m of this._mats.values()) if (m.uniforms?.time) m.uniforms.time.value = t;
    if (this.buildDur) {
      const k = Math.min(1, (now - this.t0) / this.buildDur), e = 1 - (1 - k) ** 3;
      const top = this.H * (1 + this.explodeF) + this.R * 0.2;
      this.clip.constant = k >= 1 ? 1e9 : e * top;
      this.ring.position.y = e * top;
      this.ring.material.opacity = k >= 1 ? 0 : 0.55 * (1 - k * 0.6);
      if (k >= 1) this.buildDur = 0;
    }
    if (this.controls) this.controls.update();
    this.key.position.copy(this.camera.position).add(new this.T.Vector3(this.R, this.R * 2, 0));
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
  _loop() {
    const f = (now) => { if (this.disposed) return; this.tick(now); this.onFrame?.(); this.raf = requestAnimationFrame(f); };
    this.raf = requestAnimationFrame(f);
  }
  /** Etiketli parçaların ve ölçülerin ekran konumları (px). */
  screenPoints() {
    const T = this.T, out = [], v = new T.Vector3();
    const proj = (p) => { v.copy(p).project(this.camera); return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, vis: v.z < 1 }; };
    for (const p of this.spec.parts) {
      if (!p.label) continue;
      const m = this.model.byPart.get(p.id)?.[0];
      if (!m) continue;
      const c = m.geometry.boundingBox.getCenter(new T.Vector3()).applyMatrix4(m.matrixWorld);
      out.push({ id: p.id, text: p.label, kind: "label", ...proj(c) });
    }
    for (const d of this.dimItems) out.push({ text: d.text, kind: "dim", ...proj(d.mid) });
    return out;
  }
  camInfo() {
    const d = this.camera.position.clone().sub(this.controls?.target || this.target);
    const az = ((Math.atan2(d.x, d.z) * 180) / Math.PI + 360) % 360, el = (Math.asin(d.y / d.length()) * 180) / Math.PI;
    return { az: Math.round(az), el: Math.round(el), dist: Math.round(d.length()) };
  }
  /** Şu anki görüntü (PNG data URL). */
  snapshot() { this.tick(); return this.canvas.toDataURL("image/png"); }

  stl() {
    const f = this.explodeF;
    if (f) setExplode(this.model, 0);
    const pos = this.model.root.position.clone();
    this.model.root.position.set(0, 0, 0);
    const buf = toSTL(this.T, this.model);
    this.model.root.position.copy(pos);
    if (f) setExplode(this.model, f);
    this.model.root.updateMatrixWorld(true);
    return buf;
  }
  /** 3D baskı gruplarının STL'leri: { "1_govde": ArrayBuffer, … } (tarifte print alanı yoksa boş). Her parça tablaya oturur. */
  prints() {
    const names = printGroups(this.spec), f = this.explodeF, root = this.model.root, pos = root.position.clone(), out = {}; if (!names.length) return out;
    if (f) setExplode(this.model, 0);
    root.position.set(0, 0, 0);
    for (const n of names) out[n] = toSTL(this.T, this.model, { print: n, spec: this.spec });
    root.position.copy(pos); if (f) setExplode(this.model, f); root.updateMatrixWorld(true);
    return out;
  }
  async glb() {
    const T = this.T, mode = this.mode, wire = this.wire, sel = this.sel, f = this.explodeF, root = this.model.root;
    this.wire = false; this.sel = null; this.setMode("solid"); setExplode(this.model, 0);
    const pos = root.position.clone(), sc = root.scale.clone();
    root.position.set(0, 0, 0); root.scale.setScalar(0.001);   // glTF birimi metredir
    root.updateMatrixWorld(true);
    try {
      return await new Promise((res, rej) => new T.GLTFExporter().parse(root, res, rej, { binary: true, onlyVisible: true }));
    } finally {
      root.position.copy(pos); root.scale.copy(sc); setExplode(this.model, f);
      this.wire = wire; this.sel = sel; this.setMode(mode);
    }
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.controls?.dispose();
    const geos = new Set();
    this.scene.traverse((o) => { if (o.geometry) geos.add(o.geometry); });
    geos.forEach((g) => g.dispose());
    this._mats.forEach((m) => m.dispose());
    this.envTex?.dispose(); this.pmrem?.dispose();
    this.composer?.dispose?.();
    this.renderer.dispose();
    this.renderer.forceContextLoss?.();
  }
}

// ------------------------------------------------------------ yardımcılar
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
export const dimsText = (s) => s.map(fmt).join(" × ") + " mm";
const SHAPE_TR = { box: "kutu", cylinder: "silindir", cone: "koni", sphere: "küre", capsule: "kapsül", torus: "halka", tube: "boru", extrude: "profil", lathe: "torna", gear: "dişli", spring: "yay", prism: "prizma" };
export const slug = (s) => String(s || "model").toLocaleLowerCase("tr").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
  .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "model";
function download(data, name, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function b64(buf) {
  const u = new Uint8Array(buf); let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

// ------------------------------------------------------- önizleme (araç)
/**
 * Ekrana koymadan 4 görünümlü önizleme çizer (İZO, ÖN, ÜST, PATLATILMIŞ) — yapay zekânın kendi tasarımını
 * görüp düzeltebilmesi için. Dönen: { png (data URL), stl (ArrayBuffer|null), spec, warnings, stats, parts }.
 */
export async function renderPreview(input, { mode = "solid", width = 1024, height = 768, stl = true, prints = false } = {}) {
  const T = await loadThree();
  const { spec, warnings } = parseSpec(input);
  const cw = width / 2, ch = height / 2;
  const canvas = document.createElement("canvas");
  canvas.width = cw; canvas.height = ch;
  const v = new HoloView(T, canvas, spec, { mode, interactive: false, animate: false, bloom: mode === "holo", pixelRatio: 1 });
  v.resize(cw, ch);
  const out = document.createElement("canvas");
  out.width = width; out.height = height;
  const g = out.getContext("2d");
  const views = [["iso", "İZOMETRİK", 0], ["front", "ÖN", 0], ["top", "ÜST", 0], ["iso", "PATLATILMIŞ", 1]];
  views.forEach(([view, label, ex], i) => {
    v.explode(ex); v.setView(view); v.tick();
    const x = (i % 2) * cw, y = Math.floor(i / 2) * ch;
    g.drawImage(canvas, x, y);
    g.strokeStyle = "rgba(90,216,255,.5)"; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    g.fillStyle = "#9beaff"; g.font = "bold 15px monospace"; g.fillText(label, x + 10, y + 22);
  });
  g.fillStyle = "#ffc35a"; g.font = "bold 14px monospace";
  g.fillText(`${spec.name} · ${dimsText(v.model.stats.size)} · ${v.model.stats.instances} parça`, 10, height - 12);
  const res = { png: out.toDataURL("image/png"), stl: stl ? v.stl() : null, stls: prints ? v.prints() : {}, spec: plainSpec(spec), warnings, stats: v.model.stats, parts: v.model.parts };
  v.dispose();
  return res;
}

/** Baskı dosyaları: tasarımın baskı grupları ayrı ayrı (grup yoksa tek parça) → { ad: ArrayBuffer }. Ekran kartı gerekmez. adim(ad, i, n) her dosyadan önce beklenir. */
export async function stlGruplari(input, adim = () => {}) {
  const T = await loadThree(), { spec } = parseSpec(input), model = buildModel(T, spec), N = printGroups(spec), out = {}; model.root.updateMatrixWorld(true);
  for (let i = 0; i < Math.max(1, N.length); i++) { const ad = N[i] || "govde"; await adim(ad, i + 1, Math.max(1, N.length)); out[ad] = toSTL(T, model, { print: N[i] || "", spec }); }
  for (const m of model.meshes) m.geometry?.dispose?.(); return out;
}

// ---------------------------------------------------------- pencere (UI)
/**
 * 3D tasarım penceresi. ev: { spec, name?, path?, warnings? }
 */
export async function openModel3d(ev) {
  document.getElementById("model3d")?.dispatchEvent(new Event("m3close"));
  document.getElementById("model3d")?.remove();
  const parsed = parseSpec(ev.spec);
  const spec = parsed.spec, warnings = [...new Set([...(ev.warnings || []), ...parsed.warnings])];
  const root = document.createElement("div");
  root.id = "model3d"; root.className = "modal";
  const modeBtns = Object.entries(MODES).map(([k, l]) => `<button class="mini m3-mode" data-mode="${k}">${l}</button>`).join("");
  root.innerHTML = `<div class="hud-box m3-box">
    <h3>3D TASARIM · ${esc(spec.name.toLocaleUpperCase("tr").slice(0, 60))} <span class="hm" id="m3-sum"></span></h3>
    <div class="m3-body">
      <div class="m3-stage"><canvas id="m3-canvas"></canvas><svg id="m3-svg" class="m3-svg"></svg>
        <div class="m3-corner tl" id="m3-tl"></div><div class="m3-corner tr" id="m3-tr"></div><div class="m3-corner bl" id="m3-bl"></div>
        <div class="m3-brk a"></div><div class="m3-brk b"></div><div class="m3-brk c"></div><div class="m3-brk d"></div>
        <div class="m3-load" id="m3-load">3D MOTORU YÜKLENİYOR…</div></div>
      <div class="m3-side">
        <div class="m3-sec">PARÇALAR</div><div class="m3-parts" id="m3-parts"></div>
        <div class="m3-info" id="m3-info">${esc(spec.description || "Bir parçaya dokunun: vurgulanır ve bilgileri görünür.")}</div>
        ${warnings.length ? `<div class="m3-warn">⚠ ${warnings.map(esc).join("<br>⚠ ")}</div>` : ""}
      </div>
    </div>
    <div class="m3-tools">
      <div class="m3-seg">${modeBtns}</div>
      <button class="mini on" id="m3-wire" title="Kenar çizgileri">TEL</button>
      <button class="mini on" id="m3-lbl" title="Etiketler">ETİKET</button>
      <label class="m3-ex">PATLAT <input type="range" id="m3-ex" min="0" max="100" value="0"></label>
      <button class="mini on" id="m3-rot" title="Döndür">⟲ DÖN</button>
      <div class="m3-seg"><button class="mini" data-view="iso">İZO</button><button class="mini" data-view="front">ÖN</button><button class="mini" data-view="top">ÜST</button><button class="mini" data-view="side">YAN</button></div>
      <button class="mini" id="m3-build">▶ İNŞA</button>
      <span class="grow"></span>
      <div class="m3-seg"><button class="mini" data-exp="stl">STL</button><button class="mini" data-exp="glb">GLB</button><button class="mini" data-exp="png">PNG</button><button class="mini" data-exp="json">JSON</button></div>
      <button class="btn" id="m3-close">KAPAT</button>
    </div></div>`;
  (document.getElementById("app") || document.body).appendChild(root);
  const $ = (s) => root.querySelector(s);
  let view = null, ro = null, labels = true;
  const close = () => { ro?.disconnect(); view?.dispose(); view = null; root.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  root.addEventListener("m3close", close);
  $("#m3-close").onclick = close;
  root.addEventListener("click", (e) => { if (e.target === root) close(); });
  let T;
  try { T = await loadThree(); } catch (e) { $("#m3-load").textContent = e.message; return root; }
  if (!root.isConnected) return root;
  const canvas = $("#m3-canvas"), stage = $(".m3-stage");
  try { view = new HoloView(T, canvas, spec, { mode: ev.mode }); } catch (e) { $("#m3-load").textContent = "3D çizilemedi: " + e.message; return root; }
  $("#m3-load").remove();
  const st = view.model.stats;
  $("#m3-sum").textContent = `${st.instances} PARÇA · ${dimsText(st.size)}`;
  $("#m3-tl").innerHTML = `MODEL // ${esc(spec.name.toLocaleUpperCase("tr"))}<br>PARÇA TÜRÜ ${spec.parts.length} · ÖRNEK ${st.instances}<br>ÜÇGEN ${(st.triangles / 1000).toFixed(1)}K`;
  $("#m3-bl").textContent = `ÖLÇÜ ${dimsText(st.size)}`;
  // parça listesi
  const rows = view.model.parts.map((p) => {
    const mat = MATERIALS[p.material] || {};
    return `<div class="m3-part" data-id="${esc(p.id)}"><i style="background:${esc(p.color || mat.color || "#5ad8ff")}"></i><b>${esc(p.name)}</b>
      <span>${esc(SHAPE_TR[p.shape] || p.shape)}${p.count > 1 ? ` ×${p.count}` : ""}</span><em>${p.dims ? esc(dimsText(p.dims)) : ""}</em></div>`;
  });
  $("#m3-parts").innerHTML = rows.join("");
  root.querySelectorAll(".m3-part").forEach((el) => (el.onclick = () => {
    const id = el.dataset.id, on = view.sel === id ? null : id;
    view.select(on);
    root.querySelectorAll(".m3-part").forEach((x) => x.classList.toggle("on", x.dataset.id === on));
    const p = spec.parts.find((x) => x.id === id), info = view.model.parts.find((x) => x.id === id);
    $("#m3-info").innerHTML = on ? `<b>${esc(p.name)}</b> · ${esc(SHAPE_TR[p.shape] || p.shape)} · ${esc(p.material)}${info.count > 1 ? ` · ${info.count} adet` : ""}<br>${info.dims ? "Ölçü: " + esc(dimsText(info.dims)) : ""}${p.note ? "<br>" + esc(p.note) : ""}` : esc(spec.description || "");
  }));
  // araç çubuğu
  const markMode = () => root.querySelectorAll(".m3-mode").forEach((b) => b.classList.toggle("on", b.dataset.mode === view.mode));
  root.querySelectorAll(".m3-mode").forEach((b) => (b.onclick = () => { view.setMode(b.dataset.mode); markMode(); }));
  markMode();
  $("#m3-wire").onclick = (e) => { view.setWire(!view.wire); e.currentTarget.classList.toggle("on", view.wire); };
  $("#m3-lbl").onclick = (e) => { labels = !labels; e.currentTarget.classList.toggle("on", labels); };
  $("#m3-ex").oninput = (e) => view.explode(e.target.value / 100);
  $("#m3-rot").onclick = (e) => { const on = !view.controls.autoRotate; view.setAutoRotate(on); e.currentTarget.classList.toggle("on", on); };
  $("#m3-build").onclick = () => view.rebuild();
  root.querySelectorAll("[data-view]").forEach((b) => (b.onclick = () => view.setView(b.dataset.view)));
  const base = slug(ev.name || spec.name);
  root.querySelectorAll("[data-exp]").forEach((b) => (b.onclick = async () => {
    try {
      const k = b.dataset.exp;
      if (k === "stl") {
        const P = Object.entries(view.prints());   // baskıya bölünmüş tasarım: parça parça, tek zip
        if (P.length) { const { makeZip } = await import("../zip.js"); download(makeZip([...P.map(([n, b]) => ({ name: n + ".stl", content: new Uint8Array(b) })), { name: base + "_tamami.stl", content: new Uint8Array(view.stl()) }]), base + "_stl.zip", "application/zip"); }
        else download(view.stl(), base + ".stl", "model/stl");
      }
      else if (k === "glb") download(await view.glb(), base + ".glb", "model/gltf-binary");
      else if (k === "png") download(await (await fetch(view.snapshot())).blob(), base + ".png");
      else download(JSON.stringify(plainSpec(spec), null, 2), base + ".json", "application/json");
    } catch (e) { $("#m3-info").textContent = "Dışa aktarılamadı: " + e.message; }
  }));
  // etiket çizgileri + köşe göstergeleri
  const svg = $("#m3-svg");
  let frame = 0;
  view.onFrame = () => {
    if (++frame % 2) return;
    const W = view.w, H = view.h;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    if (frame % 10 === 0) { const c = view.camInfo(); $("#m3-tr").innerHTML = `AZ ${String(c.az).padStart(3, "0")}° · EL ${c.el}°<br>MESAFE ${c.dist} mm<br>${MODES[view.mode]}${view.explodeF ? " · PATLATMA " + Math.round(view.explodeF * 100) + "%" : ""}`; }
    if (!labels) { svg.innerHTML = ""; return; }
    const pts = view.screenPoints().filter((p) => p.vis);
    const lab = pts.filter((p) => p.kind === "label");
    const cols = [lab.filter((p) => p.x < W / 2).sort((a, b) => a.y - b.y), lab.filter((p) => p.x >= W / 2).sort((a, b) => a.y - b.y)];
    let html = "";
    cols.forEach((col, side) => {
      let y0 = 40;
      const gap = Math.max(20, Math.min(30, (H - 80) / Math.max(1, col.length)));
      for (const p of col) {
        const ly = Math.min(H - 16, Math.max(y0, p.y)); y0 = ly + gap;
        const lx = side ? W - 18 : 18, ex = side ? W - Math.min(150, W * 0.22) : Math.min(150, W * 0.22);
        const hot = view.sel === p.id ? " hot" : "";
        html += `<g class="co${hot}"><circle cx="${p.x}" cy="${p.y}" r="3"/><polyline points="${p.x},${p.y} ${ex},${ly} ${lx},${ly}"/>` +
          `<text x="${lx}" y="${ly - 5}" text-anchor="${side ? "end" : "start"}">${esc(p.text.toLocaleUpperCase("tr"))}</text></g>`;
      }
    });
    for (const d of pts.filter((p) => p.kind === "dim")) html += `<g class="dm"><text x="${d.x}" y="${d.y - 6}" text-anchor="middle">${esc(d.text)}</text></g>`;
    svg.innerHTML = html;
  };
  ro = new ResizeObserver(() => view && view.resize(stage.clientWidth, stage.clientHeight));
  ro.observe(stage);
  view.resize(stage.clientWidth, stage.clientHeight);
  return root;
}
