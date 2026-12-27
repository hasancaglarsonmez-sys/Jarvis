// Jarvis'in kendi ayarları sesle/yazıyla: "bana patron de", "mizahı artır", "mikrofonu hassas yap", "temayı değiştir"…
// Tablo PC ile ortaktır (options.json); kurallar jarvis/agent/options.py ile aynı. Anahtarlar, uzaktan erişim ve
// güvenlik ayarları bilerek yoktur: onlar yalnız Ayarlar ekranından, elle değişir.
let DATA = null, READY = null;

/** Tabloyu yükler (tarayıcı: fetch). Testler hazır nesneyi setOptions ile verir. */
export const loadOptions = () => (READY ||= fetch(new URL("./options.json", import.meta.url)).then((r) => r.json()).then(setOptions).catch((e) => { READY = null; console.warn("Ayar tablosu yüklenemedi:", e); }));
export const setOptions = (d) => (DATA = d);
export const table = () => DATA?.options || {};
export const LOCKED_TEXT = "Bu ayarı sesle değiştirmem: API anahtarları, şifreler, uzaktan erişim ve güvenlik ayarları yalnız Ayarlar ekranından, elinizle değişir.";
export class OptionError extends Error {}

const MAP = { ı: "i", ş: "s", ğ: "g", ü: "u", ö: "o", ç: "c", â: "a", î: "i" };
export const fold = (s) => String(s ?? "").replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase().replace(/[ışğüöçâî]/g, (c) => MAP[c]).replace(/[^a-z0-9]+/g, " ").trim();

/** Ayar adı: "wit", "mizah", "mikrofon hassasiyeti" → tablodaki anahtar; bulunamazsa "". */
export function find(key) {
  const T = table(), k = String(key || "").trim(); if (T[k]) return k;
  const want = fold(k); if (!want) return "";
  if (DATA.locked.some((w) => want.includes(w))) throw new OptionError(LOCKED_TEXT);
  for (const [i, o] of Object.entries(T)) if (want === fold(i) || want === fold(o.label)) return i;
  const words = want.split(" ").filter((w) => w.length > 2); if (!words.length) return "";
  const rows = Object.entries(T).map(([i, o]) => { const have = (fold(o.label) + " " + fold(i)).split(" "); return [words.filter((w) => have.some((x) => x.startsWith(w.slice(0, 5)))).length, i]; });
  const top = Math.max(...rows.map((r) => r[0])), best = rows.filter((r) => r[0] === top);
  return top >= Math.max(1, words.length - 1) && best.length === 1 ? best[0][1] : "";
}
/** Söylenen değer → ayarın değeri ("açık" → true, "yüksek" → "high"). */
export function parse(key, value) {
  const o = table()[key], raw = String(value ?? "").trim(), want = fold(raw);
  if (o.type === "text") return raw.slice(0, o.max) || o.empty || "";
  if (o.type === "bool") { if (DATA.on.includes(want)) return true; if (DATA.off.includes(want)) return false; throw new OptionError(`${o.label} için “açık” ya da “kapalı” deyin.`); }
  if (o.type === "number") {
    const m = /-?\d+(?:[.,]\d+)?/.exec(raw), x = m ? Number(m[0].replace(",", ".")) : DATA.off.includes(want) ? 0 : NaN;
    if (!Number.isFinite(x)) throw new OptionError(`${o.label} için bir sayı söyleyin (${o.min}–${o.max}).`);
    const v = Math.max(o.min, Math.min(o.max, x)); return o.whole ? Math.trunc(v) : v;
  }
  const V = Object.entries(o.values); let hit = V.find(([v]) => v === raw) || V.find(([v, t]) => want && (want === fold(v) || want === fold(t)));
  if (!hit && want) hit = V.filter(([v, t]) => (fold(v) + " " + fold(t)).split(" ").some((w) => w.startsWith(want.slice(0, 4)))).sort((a, b) => a[1].length - b[1].length)[0];
  if (!hit) throw new OptionError(`${o.label} şunlardan biri olabilir: ${V.map(([, t]) => t).join(", ")}.`);
  return hit[0];
}
export function show(key, value) {
  const o = table()[key];
  if (o.type === "bool") return value ? "açık" : "kapalı";
  if (o.type === "choice") return o.values[value] ?? String(value || "seçilmedi");
  if (o.type === "number") { const n = String(value).replace(".", ","); return o.unit === "%" ? "%" + n : n + (o.unit ? " " + o.unit : ""); }
  return value ? `“${value}”` : "boş";
}
/** Araç tanımı için kısa liste. only: yalnız bu cihazda olanlar. */
export const guide = () => Object.entries(table()).map(([i, o]) => `${i} (${o.label}: ${i === "board" ? "Arduino Uno, ESP32, Pico…" : o.type === "choice" ? Object.keys(o.values).join("|") : o.type === "bool" ? "açık|kapalı" : o.type === "number" ? `${o.min}-${o.max}` : "metin"})`).join("; ");
export const onPhone = (key) => !!(table()[key]?.phone || table()[key]?.ui);

const at = (s, path) => path.split(".").reduce((v, k) => v?.[k], s);
const set = (s, path, v) => { const ks = path.split("."), last = ks.pop(); ks.reduce((o, k) => (o[k] ||= {}), s)[last] = v; };
/** Cihaz ayarındaki değer, tablodaki karşılığıyla (ör. voice.speak true → "always"). */
function read(d, key) {
  const o = table()[key]; if (o.ui) return d.ui[key].get();
  if (key === "brain") return d.s.providers.find((p) => p.enabled)?.name || d.s.providers[0]?.name;
  const v = at(d.s, o.phone);
  if (o.phone_map) return v === false ? "never" : "always";
  return o.phone_bool ? (v === false ? 0 : 6) : v;
}
function write(d, key, value) {
  const o = table()[key]; if (o.ui) { d.ui[key].set(value); return; }
  if (key === "brain") {
    const L = d.s.providers, i = L.findIndex((p) => p.name === value);
    if (i < 0) throw new OptionError(`${o.values[value]} bu cihazda doğrudan çalışmaz; PC'ye bağlıyken PC'nin ana beyni olabilir.`);
    if (!String(L[i].apiKey || "").trim()) throw new OptionError(`${o.values[value]} için önce Ayarlar ekranından API anahtarını girin.`);
    L[i].enabled = true; L.unshift(...L.splice(i, 1)); return;
  }
  set(d.s, o.phone, o.phone_map ? o.phone_map[value] : o.phone_bool ? value > 0 : value);
}
/**
 * Bu cihazın (telefon ya da PC penceresi) ayarını okur/değiştirir → { ok, text }.
 * d: { s: cihaz ayarları | null (PC penceresi: yalnız ekran ayarları), ui: {anahtar: {get,set}}, check(key, value), changed(key, value) }
 */
export async function run(d, action, key = "", value = "") {
  const mine = (k) => (table()[k].ui ? !!d.ui?.[k] : !!d.s && onPhone(k));
  try {
    if (action === "list") return { ok: true, text: Object.keys(table()).filter(mine).map((k) => `${table()[k].label}: ${show(k, read(d, k))}`).join("\n") };
    const k = find(key); if (!k) return { ok: false, text: `“${key}” diye bir ayar yok. Ayarlar: ${Object.entries(table()).filter(([i]) => mine(i)).map(([i, o]) => `${i} (${o.label})`).join(", ")}` };
    const o = table()[k]; if (!mine(k)) return { ok: false, text: `${o.label} bu cihazın ayarı değil.` };
    if (action === "get") return { ok: true, text: `${o.label}: ${show(k, read(d, k))}` };
    const v = parse(k, value); if (read(d, k) === v) return { ok: true, text: `${o.label} zaten ${show(k, v)}.` };
    const why = await d.check?.(k, v); if (why) return { ok: false, text: why };
    write(d, k, v); const note = await d.changed?.(k, v);
    return { ok: true, text: `${o.label} artık ${show(k, v)}.${note ? " " + note : ""}` };
  } catch (e) { return { ok: false, text: e instanceof OptionError ? e.message : "Ayar değiştirilemedi: " + (e.message || e) }; }
}
