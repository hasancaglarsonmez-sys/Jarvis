// Cihaz ayarları (localStorage) + sanal dosya sistemi (IndexedDB) + yerel hafıza.
import { denies } from "./persona.js";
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
  voice: {
    speak: true, lang: "tr-TR", autoSend: true, follow: true,
    engine: "auto",                   // auto | cartesia | fish | pc (PC'de seçili ses) | edge (PC üzerinden Microsoft) | device
    timbre: "jarvis", rate: 1,        // tını: jarvis | oda | kapalı · rate: cihazın kendi sesinin hızı
    cartesia: { apiKey: "", voiceId: "", voiceName: "", model: "sonic-3.6", speed: 1, volume: 1, emotion: "" },
    fish: { apiKey: "", voiceId: "", voiceName: "", model: "s3-pro", speed: 1, latency: "balanced" },
  },
  live: { provider: "gemini",         // gemini | chatgpt (hesapla; PC'deki Jarvis üzerinden)
    model: "gemini-live-1", voice: "Charon", voiceEngine: "auto", camera: false, cameraFacing: "user", camComment: true, speechGate: true, micSensitivity: "normal", autoStart: false },
  userName: "",
  address: "efendim",                 // Jarvis'in hitabı
  wit: "orta",                        // mizah dozu: az | orta | çok
  personaNote: "",
  home: { about: "", people: "", devices: "", routines: "", preferences: "", notes: "" },   // ev bilgileri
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

/** Cihaz ayarları ↔ PC'deki /api/profile biçimi (kişilik + ev bilgileri). */
export const profileOf = (s) => ({ address: s.address || "efendim", wit: s.wit || "orta", persona_note: s.personaNote || "", home: { ...(s.home || {}) } });
export function applyProfile(s, p) {
  if (!p) return s;
  if (p.address) s.address = p.address;
  if (p.wit) s.wit = p.wit;
  if (p.persona_note !== undefined) s.personaNote = p.persona_note;
  if (p.home) s.home = { ...(s.home || {}), ...p.home };
  return s;
}
export const profileEmpty = (p) => !Object.values(p?.home || {}).some((v) => String(v || "").trim()) && (p?.address || "efendim") === "efendim" && !String(p?.persona_note || "").trim();

// ----------------------------------------------------------------- hafıza
const HIST_KEEP = 400;
/** Modele gidecek geçmiş (PC'deki history_for ile aynı): son n mesaj, şimdiki söz hariç; eskiler
 *  kısaltılır, ardışık aynı roller birleşir, yanıtsız kalmış söz işaretlenir. */
export function historyFor(hist, n = 30, current = "") {
  let rows = hist.slice();
  if (current && rows.length && rows.at(-1).role === "user" && rows.at(-1).text === current) rows.pop();
  rows = rows.slice(-n);
  const out = [];
  rows.forEach((m, i) => {
    const role = m.role === "user" ? "user" : "assistant";
    let text = String(m.text || "");
    if (!text || (role === "assistant" && denies(text))) return;
    if (i < rows.length - 8 && text.length > 1500) text = text.slice(0, 1500) + " …";
    if (out.length && out.at(-1).role === role) out.at(-1).text += "\n\n" + text;
    else out.push({ role, text });
  });
  while (out.length && out[0].role !== "user") out.shift();
  if (out.length && out.at(-1).role === "user") out.push({ role: "assistant", text: "(Bu mesaja yanıt veremedim — uygulama kapanmış ya da görev durdurulmuş olabilir.)" });
  return out;
}
// ---------------------------------------------------------- sohbet ekranı geçmişi
/** Bir sohbet mesajının kimliği (ekrandaki ile kayıttakini eşleştirmek için). */
export const histKey = (h) => `${h.role === "user" ? "user" : "assistant"}|${String(h.text || "").replace(/^\[[^\]\n]{1,32}\]\s*/, "").replace(/\s+/g, " ").trim().slice(0, 400)}`;

/** Cihazdaki ve PC'deki geçmişi zamana göre tek akışta birleştirir (aynı mesaj iki tarafta varsa bir kez). */
export function mergeHistory(local = [], pc = [], max = 100) {
  const tag = (list, src) => (list || []).filter((h) => h && String(h.text || "").trim()).map((h, i) => ({ ...h, _s: src, _i: i }));
  const A = tag(local, 0), B = tag(pc, 1);
  const timed = B.length && B.every((h) => h.t > 0);
  // eski PC sürümü zaman vermezse sıra bilinmez: önce cihazdakiler, sonra PC'dekiler
  const all = timed ? [...A, ...B].sort((x, y) => (x.t || 0) - (y.t || 0) || x._s - y._s || x._i - y._i) : [...A, ...B];
  const out = [], seen = new Map();   // anahtar → [{kaynak, zaman}] (uzun geçmişte de hızlı)
  for (const h of all) {
    const k = histKey(h), prev = seen.get(k), t = h.t || 0;
    if (prev?.some((o) => o.s !== h._s && Math.abs(o.t - t) < 120000)) continue;
    if (prev) prev.push({ s: h._s, t }); else seen.set(k, [{ s: h._s, t }]);
    out.push(h);
  }
  return out.slice(-max).map(({ _s, _i, ...h }) => h);
}

/** Bir mesaj listesinde kelime araması (Türkçe büyük/küçük harf duyarsız): en çok eşleşen, eşitse en yeni. */
export function searchList(list, q, limit = 12) {
  const norm = (x) => String(x || "").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr");
  const words = norm(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  if (!words.length) return [];
  return (list || []).map((m, i) => [m, i, words.filter((w) => norm(m.text).includes(w)).length])
    .filter((a) => a[2]).sort((a, b) => b[2] - a[2] || b[1] - a[1]).slice(0, limit).map((a) => a[0]);
}

// ------------------------------------------------- PC'deki konuşmalar (telefonda saklanır)
/** PC'deki sohbet ve bilgiler: bağlıyken alınır ve bu cihazda saklanır. PC kapalıyken ya da ev dışındayken
 *  de sohbette görünür ve telefondaki Jarvis bunları hatırlar. */
const PC_HIST = "jarvis.pc.history", PC_FACTS = "jarvis.pc.facts", PC_KEEP = 1000;   // kota dolarsa saveList yarıya indirir
const saveList = (key, list, keep) => {
  for (let n = keep; n >= 25; n = Math.floor(n / 2)) {
    try { localStorage.setItem(key, JSON.stringify(list.slice(-n))); return; } catch { /* kota doldu: daha az tut */ }
  }
};
const readList = (key) => { try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
export const pcCache = {
  history: () => readList(PC_HIST),
  /** PC'den gelen geçmişi öncekiyle birleştirir (PC yalnızca son mesajları gönderir; eskiler kaybolmasın). */
  mergeHistory(list) { const m = mergeHistory(pcCache.history(), list || [], PC_KEEP); saveList(PC_HIST, m, PC_KEEP); return m; },
  append(role, text, t = Date.now()) {
    if (!String(text || "").trim()) return;
    const h = pcCache.history(); h.push({ role, text: String(text).slice(0, 3000), t }); saveList(PC_HIST, h, PC_KEEP);
  },
  facts: () => readList(PC_FACTS),
  setFacts(list) { saveList(PC_FACTS, (list || []).filter((f) => f && f.text).map((f) => ({ id: f.id, text: String(f.text) })), 600); },
  clear() { localStorage.removeItem(PC_HIST); localStorage.removeItem(PC_FACTS); },
};

/** Yeniden bağlanınca ekranı silmeden ne ekleneceği: ekrandaki son mesajı geçmişte bul, sonrasını ekle.
 *  { full: true } yalnızca ekran boşsa ya da bambaşka bir konuşma geldiyse. */
export function historyPlan(shownKeys = [], hist = []) {
  if (!shownKeys.length) return { full: true, items: hist };
  if (!hist.length) return { full: false, items: [] };
  const shown = new Set(shownKeys);
  for (let j = shownKeys.length - 1; j >= Math.max(0, shownKeys.length - 8); j--) {
    for (let i = hist.length - 1; i >= 0; i--) {
      if (histKey(hist[i]) !== shownKeys[j]) continue;
      // çapadan önce ekranda olmayan bir mesaj varsa (ör. açılışta önce cihaz, sonra PC geçmişi geldi) baştan çiz
      if (hist.slice(0, i).some((h) => !shown.has(histKey(h)))) return { full: true, items: hist };
      return { full: false, items: hist.slice(i + 1).filter((h) => !shown.has(histKey(h))) };
    }
  }
  return { full: true, items: hist };
}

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
  /** Sohbet geçmişine ekler. Eskiden yalnız son 40 mesaj tutuluyordu: uzun sohbetin başı kayboluyordu. */
  push(role, text, { sync = true } = {}) {
    if (!text || !String(text).trim()) return;
    const h = memory.history();
    const item = { role, text: String(text).slice(0, 3000), t: Date.now() };
    h.push(item);
    if (sync) outbox.add(item);   // PC'ye bağlanınca onun hafızasına da yazılır
    for (let keep = HIST_KEEP; keep >= 50; keep = Math.floor(keep / 2)) {
      try { localStorage.setItem("jarvis.history", JSON.stringify(h.slice(-keep))); return; } catch { /* kota doldu: daha az tut */ }
    }
  },
  /** Eski konuşmalarda kelime araması (Türkçe büyük/küçük harf duyarsız), en yeni önce. */
  searchHistory(q, limit = 12) { return searchList(memory.history(), q, limit); },
  clearHistory() { localStorage.removeItem("jarvis.history"); },
  /** Dışarıdan gelen mesajları (yedek/aktarım) zaman sırasıyla katar; aynı mesaj iki kez yazılmaz. Eklenen sayısı döner. */
  importHistory(items) {
    const have = memory.history(), before = have.length;
    const all = mergeHistory(have, items.map((h) => ({ role: h.role, text: String(h.text).slice(0, 3000), t: h.t || 0 })), 100000);
    const added = all.length - before;
    if (added > 0) for (let keep = HIST_KEEP; keep >= 50; keep = Math.floor(keep / 2)) {
      try { localStorage.setItem("jarvis.history", JSON.stringify(all.slice(-keep))); break; } catch { /* kota */ }
    }
    return Math.max(0, added);
  },
};

/** Bu cihazda geçen konuşmalar (Canlı Mod, PC'siz sohbet): PC bağlı değilken birikir, bağlanınca PC'nin
 *  hafızasına gönderilir. Böylece PC'deki Jarvis de telefonda konuşulanları hatırlar. */
const OUTBOX = "jarvis.outbox", OUTBOX_MAX = 400;
export const outbox = {
  /** İlk kez: bu cihazdaki eski konuşmalar da bir kez PC'ye gönderilecekler listesine girer. */
  seed() {
    if (localStorage.getItem(OUTBOX + ".seeded")) return;
    try {
      const old = memory.history().slice(-OUTBOX_MAX), facts = memory.facts().map((f) => ({ role: "fact", text: f.text, t: f.t || 0 }));
      localStorage.setItem(OUTBOX, JSON.stringify([...facts, ...old, ...outbox.list()].slice(-OUTBOX_MAX * 2)));
      localStorage.setItem(OUTBOX + ".seeded", "1");
    } catch { /* kota */ }
  },
  list() { try { return JSON.parse(localStorage.getItem(OUTBOX) || "[]"); } catch { return []; } },
  add(item) {
    const o = outbox.list(); o.push(item);
    try { localStorage.setItem(OUTBOX, JSON.stringify(o.slice(-OUTBOX_MAX))); } catch { /* kota */ }
  },
  /** Gönderilen ilk n kaydı siler (gönderim sırasında eklenenler kalır). */
  drop(n) { try { localStorage.setItem(OUTBOX, JSON.stringify(outbox.list().slice(n))); } catch { /* kota */ } },
  clear() { localStorage.removeItem(OUTBOX); },
};

/** Gönderilmeyi bekleyen kayıtları PC'ye yollar. api: (path, opts) => Promise (backend-pc api). */
export async function flushOutbox(api, batch = 100) {
  let sent = 0;
  for (let guard = 0; guard < 10; guard++) {
    const items = outbox.list().slice(0, batch);
    if (!items.length) break;
    const msgs = items.filter((i) => i.role !== "fact");
    if (msgs.length) await api("/api/history", { method: "POST", body: { items: msgs }, timeout: 15000 });
    for (const f of items.filter((i) => i.role === "fact")) await api("/api/memory", { method: "POST", body: { text: f.text }, timeout: 8000 });
    outbox.drop(items.length); sent += items.length;
  }
  return sent;
}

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
