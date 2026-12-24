// Cihaz ayarları (localStorage) + sanal dosya sistemi (IndexedDB) + yerel hafıza.
const KEY = "jarvis.settings.v1";

export const DEFAULT_PROVIDERS = [
  { name: "gemini", kind: "gemini", enabled: true, apiKey: "", baseURL: "https://generativelanguage.googleapis.com/v1beta", fast: "gemini-flash-latest", smart: "gemini-pro-latest" },
  { name: "abacus", kind: "openai", enabled: true, apiKey: "", baseURL: "https://routellm.abacus.ai/v1", fast: "route-llm", smart: "route-llm" },
  { name: "freellmapi", kind: "openai", enabled: true, apiKey: "", baseURL: "", fast: "auto:fast", smart: "auto:smart" },
  { name: "openrouter", kind: "openai", enabled: false, apiKey: "", baseURL: "https://openrouter.ai/api/v1", fast: "openrouter/auto", smart: "openrouter/auto" },
];

const DEFAULTS = {
  mode: "auto",                       // auto | pc | local
  pc: { url: "", token: "", name: "" },
  providers: DEFAULT_PROVIDERS,
  pi: { url: "", token: "" },
  voice: { speak: true, lang: "tr-TR", autoSend: true },
  live: { model: "gemini-live-1", voice: "Charon", camera: false, cameraFacing: "user", camComment: true, speechGate: true, micSensitivity: "normal" },
  userName: "",
  homeLocation: "",
  workLocation: "",
  pad: { sens: 1.6, buttons: "space,shift,ctrl,e,r,f,q,tab,esc,1,2,3" },
};

function merge(base, over) {
  if (Array.isArray(base)) return Array.isArray(over) ? over : base;
  if (base && typeof base === "object") {
    const out = { ...base };
    for (const k of Object.keys(over || {})) out[k] = merge(base[k], over[k]);
    return out;
  }
  return over === undefined ? base : over;
}

export function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { s = {}; }
  const out = merge(structuredClone(DEFAULTS), s);
  for (const def of DEFAULT_PROVIDERS) if (!out.providers.find((p) => p.name === def.name)) out.providers.push({ ...def });
  return out;
}
export function saveSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }

// ----------------------------------------------------------------- hafıza
export const memory = {
  facts() { try { return JSON.parse(localStorage.getItem("jarvis.facts") || "[]"); } catch { return []; } },
  add(text) {
    const f = memory.facts();
    const id = (f.reduce((m, x) => Math.max(m, x.id), 0) || 0) + 1;
    f.push({ id, text, t: Date.now() });
    localStorage.setItem("jarvis.facts", JSON.stringify(f));
    return id;
  },
  remove(id) {
    const f = memory.facts(), n = f.length;
    const left = f.filter((x) => x.id !== Number(id));
    localStorage.setItem("jarvis.facts", JSON.stringify(left));
    return left.length !== n;
  },
  search(q) {
    const words = String(q || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
    const f = memory.facts();
    if (!words.length) return f.slice(-15);
    return f.map((x) => [x, words.filter((w) => x.text.toLowerCase().includes(w)).length]).filter((a) => a[1]).sort((a, b) => b[1] - a[1]).slice(0, 15).map((a) => a[0]);
  },
  history() { try { return JSON.parse(localStorage.getItem("jarvis.history") || "[]"); } catch { return []; } },
  push(role, text) {
    const h = memory.history();
    h.push({ role, text: String(text).slice(0, 4000) });
    localStorage.setItem("jarvis.history", JSON.stringify(h.slice(-40)));
  },
  clearHistory() { localStorage.removeItem("jarvis.history"); },
};

// ------------------------------------------------------ sanal dosya sistemi
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open("jarvis-fs", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files", { keyPath: "path" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then((d) => new Promise((res, rej) => {
    const t = d.transaction("files", mode), st = t.objectStore("files");
    const out = fn(st);
    t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => rej(t.error);
  }));
}
export const clean = (p) => String(p || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").split("/").filter((x) => x && x !== "..").join("/");
export const fs = {
  write(path, content) { return tx("readwrite", (st) => st.put({ path: clean(path), content: String(content), mtime: Date.now() })); },
  async read(path) { const r = await tx("readonly", (st) => st.get(clean(path))); return r ? r.content : null; },
  async list(prefix = "") {
    const all = await tx("readonly", (st) => st.getAll());
    const p = clean(prefix);
    return (all || []).filter((f) => !p || f.path === p || f.path.startsWith(p + "/")).sort((a, b) => a.path.localeCompare(b.path));
  },
  remove(path) { return tx("readwrite", (st) => st.delete(clean(path))); },
  async removeDir(prefix) { for (const f of await fs.list(prefix)) await fs.remove(f.path); },
};
