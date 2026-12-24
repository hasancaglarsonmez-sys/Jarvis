// Holografik molekül görüntüleyici (three.js): top-çubuk / dolgu / çubuk modeli, CPK renkleri,
// element etiketleri, bileşim çubukları, tepkime denkleştirici. Film atölyesi pencere düzeni (m3-*).
import { loadThree } from "../model3d/viewer.js";
import { element, fetchMolecule, centerMolecule, composition, balance, formulaSub, describeMolecule, NAMES_TR } from "./chem.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STYLES = { ball: "TOP-ÇUBUK", fill: "DOLGU", stick: "ÇUBUK" };

class MolView {
  constructor(T, canvas, mol, { style = "ball", holo = false } = {}) {
    this.T = T; this.canvas = canvas; this.style = style; this.holo = holo; this.spin = true; this.labels = true;
    const r = (this.renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false }));
    r.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, matchMedia("(max-width: 760px)").matches ? 1.5 : 2));
    r.outputColorSpace = T.SRGBColorSpace; r.toneMapping = T.ACESFilmicToneMapping;
    const scene = (this.scene = new T.Scene());
    scene.background = new T.Color(0x01070f);
    const pm = new T.PMREMGenerator(r);
    scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
    scene.add(new T.HemisphereLight(0xdff4ff, 0x0a121a, 0.7));
    const key = new T.DirectionalLight(0xffffff, 1.6); key.position.set(4, 6, 8); scene.add(key);
    const rim = new T.DirectionalLight(0x7fdcff, 0.9); rim.position.set(-6, -2, -5); scene.add(rim);
    this.camera = new T.PerspectiveCamera(34, 1, 0.1, 500);
    this.group = new T.Group(); scene.add(this.group);
    this.decor = new T.Group(); scene.add(this.decor);
    if (T.OrbitControls) {
      const c = (this.controls = new T.OrbitControls(this.camera, canvas));
      c.enableDamping = true; c.dampingFactor = 0.08; c.autoRotate = true; c.autoRotateSpeed = 1.1; c.enablePan = false;
    }
    this.setMolecule(mol);
    this.resize(canvas.clientWidth || 800, canvas.clientHeight || 600);
    this._loop();
  }
  setMolecule(mol) {
    this.mol = centerMolecule(mol);
    const R = this.mol.radius;
    this.camera.position.set(R * 1.1, R * 0.8, R * 2.6);
    this.camera.near = R / 50; this.camera.far = R * 60; this.camera.updateProjectionMatrix();
    if (this.controls) { this.controls.target.set(0, 0, 0); this.controls.minDistance = R * 0.6; this.controls.maxDistance = R * 8; }
    this._decor();
    this.build();
  }
  _decor() {
    const T = this.T, R = this.mol.radius;
    this.decor.clear();
    const ring = (r, op) => {
      const m = new T.Mesh(new T.RingGeometry(r, r * 1.012, 128), new T.MeshBasicMaterial({ color: 0x5ad8ff, transparent: true, opacity: op, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = -R * 0.92; return m;
    };
    this.decor.add(ring(R * 1.05, 0.35), ring(R * 1.25, 0.18));
    const polar = new T.PolarGridHelper(R * 1.25, 16, 4, 96, 0x5ad8ff, 0x1b5a74);
    polar.material.transparent = true; polar.material.opacity = 0.18; polar.material.depthWrite = false; polar.position.y = -R * 0.92;
    this.decor.add(polar);
  }
  build() {
    const T = this.T, { atoms, bonds } = this.mol;
    for (const o of [...this.group.children]) { o.geometry?.dispose(); o.material?.dispose?.(); this.group.remove(o); }
    const fill = this.style === "fill", stick = this.style === "stick";
    const seg = atoms.length > 300 ? 10 : atoms.length > 80 ? 16 : 24;
    const sphere = new T.SphereGeometry(1, seg, Math.round(seg * 0.75));
    const mat = (hex) => this.holo
      ? new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false })
      : new T.MeshStandardMaterial({ color: hex, metalness: 0.15, roughness: 0.35, envMapIntensity: 0.8 });
    // atomlar: element başına bir örnekli ağ (InstancedMesh)
    const byEl = new Map();
    atoms.forEach((a, i) => { if (!byEl.has(a.el)) byEl.set(a.el, []); byEl.get(a.el).push(i); });
    const m4 = new T.Matrix4(), q = new T.Quaternion(), v = new T.Vector3(), s = new T.Vector3();
    this.atomMeshes = [];
    for (const [el, idx] of byEl) {
      const e = element(el) || { color: "#ff1493", rvdw: 1.9, rcov: 1.2 };
      const rad = fill ? e.rvdw : stick ? 0.16 : Math.max(0.22, e.rvdw * 0.27);
      const color = this.holo ? new T.Color(0x5ad8ff).lerp(new T.Color(e.color), 0.35) : new T.Color(e.color);
      const mesh = new T.InstancedMesh(sphere, mat(color), idx.length);
      idx.forEach((ai, k) => { const a = atoms[ai]; m4.compose(v.set(a.x, a.y, a.z), q.identity(), s.setScalar(rad)); mesh.setMatrixAt(k, m4); });
      mesh.userData = { el, idx };
      this.group.add(mesh); this.atomMeshes.push(mesh);
    }
    // bağlar: tek örnekli silindir; ikili/üçlü bağ paralel kaydırılır, iki renk yarıyarıya
    if (!fill && bonds.length) {
      const cyl = new T.CylinderGeometry(1, 1, 1, 10, 1, true);
      const parts = [];
      const up = new T.Vector3(0, 1, 0);
      for (const b of bonds) {
        const A = atoms[b.a], B = atoms[b.b];
        if (!A || !B) continue;
        const pa = new T.Vector3(A.x, A.y, A.z), pb = new T.Vector3(B.x, B.y, B.z), dir = pb.clone().sub(pa), len = dir.length();
        if (len < 1e-3) continue;
        const n = Math.round(b.order) || 1, rr = stick ? 0.16 : n > 1 ? 0.07 : 0.11;
        let side = new T.Vector3().crossVectors(dir, Math.abs(dir.y) < len * 0.9 ? up : new T.Vector3(1, 0, 0)).normalize();
        const offs = n === 2 ? [-0.11, 0.11] : n >= 3 ? [-0.16, 0, 0.16] : [0];
        for (const o of offs) for (const half of [0, 1]) {
          const from = pa.clone().add(side.clone().multiplyScalar(o)).add(dir.clone().multiplyScalar(half * 0.5));
          parts.push({ from, dir: dir.clone().multiplyScalar(0.5), r: rr, el: half ? B.el : A.el });
        }
      }
      const byColor = new Map();
      for (const p of parts) { const c = this.holo ? "#5ad8ff" : (element(p.el)?.color || "#cccccc"); if (!byColor.has(c)) byColor.set(c, []); byColor.get(c).push(p); }
      for (const [c, list] of byColor) {
        const mesh = new T.InstancedMesh(cyl, mat(new T.Color(c)), list.length);
        list.forEach((p, k) => {
          const L = p.dir.length();
          q.setFromUnitVectors(up, p.dir.clone().normalize());
          m4.compose(p.from.clone().add(p.dir.clone().multiplyScalar(0.5)), q, s.set(p.r, L, p.r));
          mesh.setMatrixAt(k, m4);
        });
        this.group.add(mesh);
      }
    }
  }
  setStyle(st) { this.style = st; this.build(); }
  setHolo(h) { this.holo = h; this.build(); }
  resize(w, h) {
    this.w = Math.max(1, w); this.h = Math.max(1, h);
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h; this.camera.updateProjectionMatrix();
  }
  project(i) {
    const a = this.mol.atoms[i], p = new this.T.Vector3(a.x, a.y, a.z).applyMatrix4(this.group.matrixWorld).project(this.camera);
    return [(p.x + 1) / 2 * this.w, (1 - p.y) / 2 * this.h, p.z];
  }
  _loop() {
    const tick = () => {
      if (this.dead) return;
      this.raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (this.controls) { this.controls.autoRotate = this.spin; this.controls.update(); }
      this.decor.rotation.y += 0.002;
      this.renderer.render(this.scene, this.camera);
      this.onFrame?.();
    };
    tick();
  }
  dispose() { this.dead = true; cancelAnimationFrame(this.raf); this.controls?.dispose(); this.renderer.dispose(); }
}

/** Kimya penceresi. ev: { query } | { molecule } | { equation }. */
export async function openChem(ev = {}) {
  document.getElementById("chem")?.dispatchEvent(new Event("chclose"));
  const root = document.createElement("div");
  root.id = "chem"; root.className = "modal";
  root.innerHTML = `<div class="hud-box m3-box">
    <h3>KİMYA LABORATUVARI · <span id="ch-name">—</span> <span class="hm" id="ch-sum"></span></h3>
    <div class="m3-body">
      <div class="m3-stage"><canvas id="ch-canvas"></canvas><div class="ch-labels" id="ch-labels"></div>
        <div class="m3-corner tl" id="ch-tl"></div><div class="m3-corner tr" id="ch-tr"></div><div class="m3-corner bl" id="ch-bl"></div>
        <div class="m3-brk a"></div><div class="m3-brk b"></div><div class="m3-brk c"></div><div class="m3-brk d"></div>
        <div class="m3-load" id="ch-load">MOLEKÜL YÜKLENİYOR…</div></div>
      <div class="m3-side">
        <form class="ch-search" id="ch-form"><input id="ch-q" placeholder="Molekül: kafein, glikoz, C2H5OH…" autocomplete="off" enterkeyhint="search"><button class="mini">GÖSTER</button></form>
        <div class="m3-sec">FORMÜL</div><div class="ch-formula" id="ch-formula">—</div>
        <div class="m3-sec">BİLEŞİM (KÜTLECE)</div><div class="ch-comp" id="ch-comp"></div>
        <div class="m3-sec">TEPKİME DENKLEŞTİR</div>
        <form class="ch-search" id="ch-eq-form"><input id="ch-eq" placeholder="C3H8 + O2 -> CO2 + H2O" autocomplete="off" enterkeyhint="go"><button class="mini">DENKLEŞTİR</button></form>
        <div class="ch-eq-out" id="ch-eq-out"></div>
        <div class="m3-info" id="ch-info">Fareyle/parmakla döndürün, tekerlek ya da iki parmakla yakınlaştırın.</div>
      </div>
    </div>
    <div class="m3-tools">
      <div class="m3-seg">${Object.entries(STYLES).map(([k, l]) => `<button class="mini ch-style" data-st="${k}">${l}</button>`).join("")}</div>
      <button class="mini" id="ch-holo">HOLO</button>
      <button class="mini on" id="ch-lbl">ETİKET</button>
      <button class="mini on" id="ch-rot">⟲ DÖN</button>
      <span class="grow"></span>
      <button class="mini" id="ch-png">PNG</button>
      <button class="btn" id="ch-close">KAPAT</button>
    </div></div>`;
  (document.getElementById("app") || document.body).appendChild(root);
  const $ = (s) => root.querySelector(s);
  let view = null, ro = null, mol = null, ctrl = null;
  const close = () => { ctrl?.abort(); ro?.disconnect(); view?.dispose(); view = null; root.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) document.activeElement.blur();   // önce yazma alanından çık
    else close();
  };
  document.addEventListener("keydown", onKey);
  root.addEventListener("chclose", close);
  $("#ch-close").onclick = close;
  root.addEventListener("click", (e) => { if (e.target === root) close(); });

  const showEq = (text) => {
    const out = $("#ch-eq-out");
    if (!text) { out.innerHTML = ""; return null; }
    try {
      const r = balance(text);
      out.innerHTML = `<div class="ch-eq ok">${esc(r.text)}</div><div class="muted">Katsayılar: ${r.coeffs.join(" : ")} · her elementin atom sayısı iki tarafta eşit</div>`;
      $("#ch-eq").value = text;
      return r;
    } catch (e) { out.innerHTML = `<div class="ch-eq err">⚠ ${esc(e.message)}</div>`; return null; }
  };
  const fillInfo = (m) => {
    $("#ch-name").textContent = String(m.title).toLocaleUpperCase("tr").slice(0, 48);
    $("#ch-sum").textContent = `${m.atoms.length} ATOM · ${m.bonds.length} BAĞ · ${(+m.mass).toFixed(2)} g/mol`;
    $("#ch-formula").innerHTML = `<b>${esc(formulaSub(m.formula))}</b>${m.iupac ? `<div class="muted">${esc(m.iupac)}</div>` : ""}`;
    let comp = []; try { comp = composition(m.formula); } catch { /* */ }
    $("#ch-comp").innerHTML = comp.sort((a, b) => b.percent - a.percent).map((c) => `<div class="ch-row"><i style="background:${element(c.symbol)?.color || "#ccc"}"></i><b>${esc(c.symbol)}</b><span>${esc(c.name)} ×${c.count}</span><em>${c.percent.toFixed(1)}%</em><u style="width:${c.percent.toFixed(1)}%"></u></div>`).join("");
    $("#ch-tl").innerHTML = `MOLEKÜL // ${esc(String(m.title).toLocaleUpperCase("tr").slice(0, 30))}<br>${esc(m.formula)} · ${m.is3d ? "3D KONFORMER" : "2D YAPI"}<br>KAYNAK ${esc(m.source)}${m.cid ? " · CID " + m.cid : ""}`;
    $("#ch-bl").textContent = `M = ${(+m.mass).toFixed(3)} g/mol`;
    $("#ch-info").textContent = m.is3d ? "Fareyle/parmakla döndürün, tekerlek ya da iki parmakla yakınlaştırın." : "Bu molekülün 3D yapısı yok; düzlemsel (2D) gösteriliyor.";
  };
  const labels = () => {
    const box = $("#ch-labels");
    if (!view || !view.labels) { box.innerHTML = ""; return; }
    const n = view.mol.atoms.length, heavyOnly = n > 60;
    let html = "";
    for (let i = 0; i < n && i < 220; i++) {
      const a = view.mol.atoms[i];
      if (heavyOnly && a.el === "H") continue;
      const [x, y, z] = view.project(i);
      if (z > 1) continue;
      html += `<span style="transform:translate(${x.toFixed(0)}px,${y.toFixed(0)}px)" class="${a.el === "H" ? "h" : ""}">${a.el}</span>`;
    }
    box.innerHTML = html;
  };
  let lblAt = 0;
  const load = async (query) => {
    ctrl?.abort(); ctrl = new AbortController();
    $("#ch-load")?.remove();
    const ld = document.createElement("div"); ld.className = "m3-load"; ld.id = "ch-load"; ld.textContent = "MOLEKÜL YÜKLENİYOR…"; $(".m3-stage").appendChild(ld);
    try {
      mol = await fetchMolecule(query, { signal: ctrl.signal });
    } catch (e) { if (e.name !== "AbortError") ld.textContent = "⚠ " + e.message; return null; }
    ld.remove();
    fillInfo(mol);
    if (view) view.setMolecule(mol);
    return mol;
  };
  $("#ch-form").onsubmit = (e) => { e.preventDefault(); const q = $("#ch-q").value.trim(); if (q) load(q); };
  $("#ch-eq-form").onsubmit = (e) => { e.preventDefault(); showEq($("#ch-eq").value.trim()); };
  if (ev.equation) showEq(ev.equation);

  let T;
  try { T = await loadThree(); } catch (e) { $("#ch-load").textContent = e.message; return { root, close }; }
  if (!root.isConnected) return { root, close };
  // gösterilecek ilk molekül: istenen; yalnızca tepkime verildiyse ilk maddesi; hiçbiri yoksa kafein
  const firstOf = (eq) => String(eq || "").split(/->|→|=|\+/)[0].trim().replace(/^\d+\s*/, "");
  let first = ev.molecule || null;
  if (first) { mol = first; fillInfo(first); $("#ch-load")?.remove(); }
  else first = await load(ev.query || (ev.equation ? firstOf(ev.equation) : "caffeine")) || (ev.equation ? await load("water") : null);
  if (!first || !root.isConnected) return { root, close };
  const stage = $(".m3-stage");
  view = new MolView(T, $("#ch-canvas"), first, { style: ev.style || "ball" });
  view.onFrame = () => { const t = performance.now(); if (t - lblAt > 60) { lblAt = t; labels(); } };
  ro = new ResizeObserver(() => view?.resize(stage.clientWidth, stage.clientHeight));
  ro.observe(stage);
  const mark = () => root.querySelectorAll(".ch-style").forEach((b) => b.classList.toggle("on", b.dataset.st === view.style));
  root.querySelectorAll(".ch-style").forEach((b) => (b.onclick = () => { view.setStyle(b.dataset.st); mark(); }));
  mark();
  $("#ch-holo").onclick = (e) => { view.setHolo(!view.holo); e.target.classList.toggle("on", view.holo); };
  $("#ch-lbl").onclick = (e) => { view.labels = !view.labels; e.target.classList.toggle("on", view.labels); labels(); };
  $("#ch-rot").onclick = (e) => { view.spin = !view.spin; e.target.classList.toggle("on", view.spin); };
  $("#ch-png").onclick = () => { const a = document.createElement("a"); a.href = view.renderer.domElement.toDataURL("image/png"); a.download = (mol?.title || "molekul") + ".png"; a.click(); };
  const camInfo = () => { const c = view.camera.position; return `AZ ${String(Math.round((Math.atan2(c.x, c.z) * 180) / Math.PI + 360) % 360).padStart(3, "0")}° · ${STYLES[view.style]}<br>${view.holo ? "HOLO" : "CPK RENK"}`; };
  const infoT = setInterval(() => { if (root.isConnected && view) $("#ch-tr").innerHTML = camInfo(); else clearInterval(infoT); }, 400);
  return { root, close, view, get molecule() { return mol; } };
}

export { describeMolecule, NAMES_TR };
