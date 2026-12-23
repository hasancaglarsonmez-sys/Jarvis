// Uzantılar (Jarvis'in kendine eklediği özellikler): korumalı iframe'de, ağ erişimi olmadan çalışır.
// Aynı ortam testleri de çalıştırır: "Kurayım mı?" sorusundan önce gerçek tarayıcıda denenir.

import { localExtensions } from "./upgrade-local.js";

const THEME = { cy: "#5ad8ff", ice: "#e8f9ff", panel: "rgba(4,18,31,.82)", gold: "#ffc35a", ok: "#57ffb0", red: "#ff4a3d", mono: "ui-monospace, Consolas, monospace" };
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'";
const safe = (code) => String(code || "").replace(/<\/(script|style)/gi, "<\\/$1");

const RUNTIME = (storage, test) => `(function(){
  var P = parent, TEST = ${test ? "true" : "false"}, store = ${JSON.stringify(storage || {})}, handlers = {}, said = [], def = null;
  var api = {
    storage: {
      get: function (k, d) { return Object.prototype.hasOwnProperty.call(store, k) ? JSON.parse(JSON.stringify(store[k])) : d; },
      set: function (k, v) { store[k] = v; if (!TEST) P.postMessage({ jx: "storage", key: k, value: v }, "*"); },
      keys: function () { return Object.keys(store); }
    },
    say: function (t) { said.push(String(t)); if (!TEST) P.postMessage({ jx: "say", text: String(t) }, "*"); },
    send: function (t) { if (!TEST) P.postMessage({ jx: "send", text: String(t) }, "*"); },
    on: function (type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    theme: ${JSON.stringify(THEME)}
  };
  window.Jarvis = { register: function (d) { def = d; } };
  addEventListener("message", function (e) {
    var m = e.data; if (!m || m.jx !== "event") return;
    (handlers[m.ev.type] || []).forEach(function (f) { try { f(m.ev); } catch (err) { console.error(err); } });
  });
  window.__jx = {
    api: api, said: said, get def() { return def; },
    mount: function () { var r = document.getElementById("root"); r.innerHTML = ""; if (def && def.mount) def.mount(r, api); return r; },
    unmount: function () { try { if (def && def.unmount) def.unmount(); } catch (e) {} handlers = {}; },
    reset: function () { store = {}; said.length = 0; }
  };
  window.onerror = function (msg, src, line) { P.postMessage({ jx: "error", error: msg + " (satır " + line + ")" }, "*"); };
})();`;

const RUNNER = `(function(){
  var tests = [];
  window.JarvisTest = { add: function (name, fn) { tests.push({ name: String(name), fn: fn }); } };
  var tick = function () { return new Promise(function (r) { setTimeout(r, 16); }); };
  window.__runTests = async function () {
    var results = [];
    if (!__jx.def) { parent.postMessage({ jx: "test_done", results: [{ name: "yükleme", ok: false, error: "widget.js Jarvis.register çağırmadı ya da hata verdi" }] }, "*"); return; }
    for (var i = 0; i < tests.length; i++) {
      var t = tests[i];
      __jx.unmount(); __jx.reset();
      var root;
      try { root = __jx.mount(); } catch (e) { results.push({ name: t.name, ok: false, error: "mount: " + (e && e.message || e) }); continue; }
      var el = function (s) { var x = typeof s === "string" ? root.querySelector(s) : s; if (!x) throw new Error("öğe bulunamadı: " + s); return x; };
      var ctx = {
        root: root, api: __jx.api, said: __jx.said,
        assert: function (c, m) { if (!c) throw new Error(m || "doğrulama başarısız"); },
        equal: function (a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || "eşit değil") + ": " + JSON.stringify(a) + " ≠ " + JSON.stringify(b)); },
        $: function (s) { return root.querySelector(s); }, $$: function (s) { return Array.prototype.slice.call(root.querySelectorAll(s)); },
        click: async function (s) { el(s).click(); await tick(); },
        type: async function (s, text) { var x = el(s); x.focus(); x.value = text; x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new Event("change", { bubbles: true })); await tick(); },
        key: async function (s, key) { var x = el(s); x.dispatchEvent(new KeyboardEvent("keydown", { key: key, bubbles: true })); await tick(); },
        wait: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
        remount: async function () { __jx.unmount(); root = __jx.mount(); ctx.root = root; await tick(); }
      };
      try {
        await Promise.race([Promise.resolve(t.fn(ctx)), new Promise(function (_, rej) { setTimeout(function () { rej(new Error("zaman aşımı (5 sn)")); }, 5000); })]);
        results.push({ name: t.name, ok: true });
      } catch (e) { results.push({ name: t.name, ok: false, error: String(e && e.message || e) }); }
    }
    __jx.unmount();
    parent.postMessage({ jx: "test_done", results: results }, "*");
  };
})();`;

export function buildDoc(files, { test = false, storage = {} } = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>html,body{margin:0;background:transparent;color:${THEME.ice};font:13px/1.45 "Segoe UI",system-ui,sans-serif;overflow:hidden}#root{position:absolute;inset:0}</style>
<style>${safe(files["widget.css"])}</style></head><body><div id="root"></div>
<script>${safe(RUNTIME(storage, test))}</script>
${test ? `<script>${safe(RUNNER)}</script>` : ""}
<script>${safe(files["widget.js"])}</script>
${test ? `<script>${safe(files["test.js"])}</script><script>setTimeout(function(){__runTests();},30)</script>` : `<script>try{__jx.mount()}catch(e){parent.postMessage({jx:"error",error:String(e&&e.message||e)},"*")}</script>`}
</body></html>`;
}

const POS = {
  "top-left": { left: "12px", top: "64px" }, "top-right": { right: "12px", top: "64px" },
  "bottom-left": { left: "12px", bottom: "90px" }, "bottom-right": { right: "12px", bottom: "90px" },
  top: { left: "0", top: "0" }, bottom: { left: "0", bottom: "0" },
  center: { left: "50%", top: "50%", transform: "translate(-50%,-50%)" },
  left: { left: "12px", top: "50%", transform: "translateY(-50%)" }, right: { right: "12px", top: "50%", transform: "translateY(-50%)" },
  fullscreen: { left: "0", top: "0" },
};
const dim = (v, d) => (v === "100%" ? "100%" : `${Number(v) || d}px`);

function frame(manifest, doc, hidden = false) {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts allow-forms");  // same-origin YOK: ana sayfaya erişemez
  f.setAttribute("title", manifest.title || manifest.slug || "uzantı");
  f.className = "jx-frame";
  const full = manifest.position === "fullscreen";
  Object.assign(f.style, {
    position: "fixed", border: "0", background: "transparent", colorScheme: "normal",
    width: full ? "100%" : dim(manifest.width, 320), height: full ? "100%" : dim(manifest.height, 240),
    pointerEvents: manifest.click_through ? "none" : "auto", zIndex: "40",
    ...(POS[manifest.position] || POS["top-right"]),
  });
  // Test çerçevesi görünür alanda ama saydam: tarayıcı gizli çerçevelerde zamanlayıcıları kısar
  if (hidden) Object.assign(f.style, { left: "0", top: "0", right: "auto", bottom: "auto", transform: "none", opacity: "0.01", pointerEvents: "none", zIndex: "-1" });
  f.srcdoc = doc;
  return f;
}

/** Kurmadan önce sohbet kartında canlı önizleme (korumalı çerçeve, ağ yok, geçici veri). */
export function previewFrame(manifest, files) {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts allow-forms");
  f.setAttribute("title", "önizleme: " + (manifest.title || manifest.slug || "uzantı"));
  f.className = "jx-preview";
  const w = manifest.width === "100%" || manifest.position === "fullscreen" ? "100%" : Math.min(Number(manifest.width) || 320, 520) + "px";
  const h = manifest.height === "100%" || manifest.position === "fullscreen" ? 240 : Math.min(Number(manifest.height) || 240, 420);
  Object.assign(f.style, { width: w, maxWidth: "100%", height: h + "px", border: "1px solid rgba(90,216,255,.35)", background: "rgba(2,10,18,.85)", display: "block" });
  f.srcdoc = buildDoc(files, { storage: {} });
  return f;
}

export class ExtensionHost {
  constructor({ app, notify }) {
    this.app = app; this.notify = notify || (() => {});
    this.frames = new Map();  // slug → iframe
    this.layer = document.createElement("div");
    this.layer.id = "ext-layer";
    document.body.appendChild(this.layer);
    addEventListener("message", (e) => this.onMessage(e));
  }

  storeKey(slug) { return "jarvis.ext." + slug; }
  storage(slug) { try { return JSON.parse(localStorage.getItem(this.storeKey(slug)) || "{}"); } catch { return {}; } }

  onMessage(e) {
    const m = e.data;
    if (!m || typeof m.jx !== "string") return;
    const slug = [...this.frames].find(([, f]) => f.contentWindow === e.source)?.[0];
    if (!slug) return;
    if (m.jx === "storage") {
      const s = this.storage(slug); s[String(m.key)] = m.value;
      try { localStorage.setItem(this.storeKey(slug), JSON.stringify(s)); } catch { /* kota */ }
    } else if (m.jx === "say") this.notify("🧩 " + String(m.text).slice(0, 300), true);
    else if (m.jx === "send") this.app.send(String(m.text).slice(0, 2000));
    else if (m.jx === "error") console.warn("uzantı hatası", slug, m.error);
  }

  async reload() {
    // PC'nin uzantıları (bağlıysa) + bu cihazda PC'siz yapılanlar (aynı ad varsa PC'ninki)
    let list = [];
    if (this.app.pcConnected?.() || this.app.mode === "host") {
      try { list = (await this.app.api("/api/extensions")).extensions || []; } catch { /* PC yok */ }
    }
    for (const l of localExtensions()) if (!list.some((x) => x.slug === l.slug)) list.push(l);
    const want = new Set(list.filter((x) => x.enabled).map((x) => x.slug));
    for (const [slug, f] of this.frames) if (!want.has(slug)) { f.remove(); this.frames.delete(slug); this.unmount?.(slug); }
    for (const ext of list) {
      if (!ext.enabled) continue;
      const old = this.frames.get(ext.slug);
      if (old && old.dataset.v === String(ext.installed)) continue;
      old?.remove();
      const f = frame(ext, buildDoc(ext.files, { storage: this.storage(ext.slug) }));
      f.dataset.v = String(ext.installed);
      (this.mount?.(ext) || this.layer).appendChild(f);   // Atölye modunda kendi penceresine
      this.frames.set(ext.slug, f);
    }
    this.list = list;
  }

  /** Tüm uzantıları yeniden yerleştirir (Atölye moduna girip çıkınca). */
  remountAll() {
    for (const f of this.frames.values()) f.remove();
    this.frames.clear();
    return this.reload();
  }

  broadcast(ev) {
    if (!["assistant_message", "status", "voice_state", "live_state"].includes(ev.type)) return;
    const slim = { type: ev.type, text: ev.text, state: ev.state, active: ev.active };
    for (const f of this.frames.values()) f.contentWindow?.postMessage({ jx: "event", ev: slim }, "*");
  }

  /** Testleri gizli korumalı iframe'de çalıştırır → [{name, ok, error}] */
  runTests({ manifest, files }, timeout = 30000) {
    return new Promise((resolve) => {
      const f = frame(manifest, buildDoc(files, { test: true }), true);
      let errors = [];
      const done = (results) => { removeEventListener("message", on); clearTimeout(timer); f.remove(); resolve(results); };
      const on = (e) => {
        if (e.source !== f.contentWindow || !e.data) return;
        if (e.data.jx === "error") errors.push(e.data.error);
        if (e.data.jx === "test_done") {
          const r = e.data.results || [];
          if (errors.length && r.every((x) => x.ok)) r.push({ name: "betik hataları", ok: false, error: errors.slice(0, 3).join(" | ") });
          done(r);
        }
      };
      addEventListener("message", on);
      const timer = setTimeout(() => done([{ name: "testler", ok: false, error: "zaman aşımı" + (errors.length ? ": " + errors[0] : "") }]), timeout);
      document.body.appendChild(f);
    });
  }
}
