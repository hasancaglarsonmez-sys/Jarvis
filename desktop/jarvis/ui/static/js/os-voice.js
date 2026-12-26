// Sesli/yazılı ekran komutları: "projeyi parçalarına ayır", "render al", "sonraki proje", "paneli sağa al", "ekranı temizle"…
// Kurallar voice-rules.json'da; PC tarafı (jarvis/agent/osvoice.py) aynı dosyayı kullanır. Yapay zekâya gitmeden anında uygulanır.

let DATA = null, READY = null, ANSWER = null;
const rx = new Map();
const re = (s) => { let r = rx.get(s); if (!r) rx.set(s, (r = new RegExp(s, "gu"))); r.lastIndex = 0; return r; };

/** Kuralları yükler (tarayıcı: fetch). Testler hazır nesneyi setRules ile verir. */
export const loadRules = () => (READY ||= fetch(new URL("./voice-rules.json", import.meta.url)).then((r) => r.json()).then(setRules).catch((e) => { READY = null; console.warn("Sesli komut kuralları yüklenemedi:", e); }));
export function setRules(d) {
  const W = d.windows.map(([p]) => p).join("|"), exp = (s) => { for (let i = 0; i < 3; i++) s = s.replace(/\{([A-Z0-9]+)\}/g, (m, k) => (k === "W" ? `(?<win>${W})` : d.vars[k] ?? m)); return s; };
  const a = d.answer, w = (p, end = "") => new RegExp(`${end || "(?:^| )"}(?:${p})(?= |$)`, "u");
  ANSWER = { no: w(a.no), yes: w(a.yes), weak: w(a.weak), no0: w(a.no, "^"), yes0: w(a.yes, "^"), soft: new RegExp(`(?:^| )(?:${a.weak}|${a.fill})(?= |$)`, "gu") };
  DATA = { ...d, norm: d.norm.map(([p, to]) => [exp(p), to]), rules: d.rules.map((r) => ({ ...r, rx: new RegExp(`^(?:${exp(r.re)})$`, "u") })), windows: d.windows.map(([p, id]) => [new RegExp(`^(?:${p})$`, "u"), id]) };
  return DATA;
}
/** Söylenebilecekler, gruplu. deck: telefon sahnesinde karşılığı olmayanlar (masaüstü, monitör, taşıma) çıkar. */
export const helpItems = (deck = false) => (DATA?.help || []).map(([g, l]) => [g, deck ? l.filter((x) => !/masaüst|monitör|pencereleri|sağa al|sohbeti/i.test(x)) : l]);
/** SES penceresinde dönen örnek cümleler: her gruptan sırayla biri. */
export function hintLines(deck = false) {
  const L = helpItems(deck).map(([, l]) => l.filter((x) => !x.includes("/"))), out = [];
  for (let i = 0; i < Math.max(0, ...L.map((l) => l.length)); i++) for (const l of L) if (l[i]) out.push(l[i]);
  return out;
}

/** Cümleyi kural biçimine getirir: küçük harf, noktalama yok, "Jarvis" ve "…ır mısın" ayıklanmış. */
export function normText(text) {
  let s = String(text || "").toLocaleLowerCase("tr").replace(/i̇/g, "i");
  for (const [p, to] of DATA?.norm || []) s = s.replace(re(p), to);
  return s;
}

/**
 * Cümle bir ekran komutuysa { action, target, mode, n, color, say } döner; değilse null (yapay zekâya gider).
 * has: { part(ad) → bool, project(ad) → bool }: "servoyu göster" yalnız ekrandaki projede servo varsa komuttur.
 */
export function parseVoice(text, has = {}) {
  if (!DATA) return null; const s = normText(text); if (!s || s.length > 90 || / (?:ve|sonra) /.test(s)) return null;
  for (const r of DATA.rules) {
    const m = r.rx.exec(s); if (!m) continue;
    const g = m.slice(1).filter((x, i) => x !== undefined && x !== m.groups?.win), win = m.groups?.win ? DATA.windows.find(([p]) => p.test(m.groups.win))?.[1] || m.groups.win : "";
    const fill = (v) => String(v ?? "").replace(/\$w/g, win).replace(/\$(\d)/g, (_, k) => g[k - 1] ?? "").trim(), o = { action: r.do.action, say: fill(r.say) };
    for (const k of ["target", "mode", "n", "color"]) if (r.do[k] !== undefined) o[k] = fill(r.do[k]);
    if (o.n) o.n = +o.n; if (r.need && !has[r.need]?.(o.target)) continue;
    return o;
  }
  return null;
}

/** Onay penceresinin sesli karşılığı: "Onayınız gerekiyor: eski.txt silinecek. Devam edeyim mi?" (jarvis/agent/osvoice.py ile aynı) */
export function confirmQuestion(title, detail = "") {
  title = String(title || "").replace(/\s+/g, " ").trim(); detail = String(detail || "").trim();
  const cut = (s, n = 90) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, n).replace(/\s\S*$/, ""); };
  let m = /^([a-z0-9_]+): (.+)$/.exec(title);
  if (m) {
    let a = {}; try { a = JSON.parse(detail) || {}; } catch { /* düz metin */ }
    let x = String(["path", "source", "command", "name"].map((k) => a[k]).find((v) => String(v ?? "").trim()) ?? "");
    if (/^(delete_path|delete_file|write_file|edit_file|move_path)$/.test(m[1])) x = x.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    const ask = DATA?.ask || {}, what = (ask[m[1] + "." + a.action] || ask[m[1]] || "").replace("{x}", () => cut(x, 70) || "dosya");
    if (!what && m[2].includes("?")) return m[2].replace(/\s*[—–]\s*/g, ", ");
    return `Onayınız gerekiyor: ${what || m[2].replace(/\.+$/, "")}. Devam edeyim mi?`;
  }
  m = /^([^—–]+\?)\s*[—–]\s*(.+)$/.exec(title); if (m) return `${cut(m[2])}. ${m[1].trim()}`;
  let line = /^[{[]/.test(detail) ? "" : cut(detail.split(/(?<=[.!?])\s|\n/)[0], 120); if (line) line = line.replace(/\.+$/, "") + ".";
  return title.endsWith("?") ? `${line} ${title}`.trim() : `Onayınız gerekiyor: ${title.replace(/\.+$/, "")}. ${line} Devam edeyim mi?`.replace("  ", " ");
}

/**
 * Onay bekleyen işlem için söylenen söz → true (evet), false (hayır), null (yanıt değil).
 * Yalnız açık yanıtlar sayılır: "bana bir panel yap" ya da "yapma" yanlışlıkla onay olmaz.
 */
export function confirmAnswer(text) {
  if (!ANSWER) return null;
  const s = String(text || "").toLocaleLowerCase("tr").replace(/i̇/g, "i").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim(); if (!s) return null;
  const short = s.split(" ").length <= 6;
  if (ANSWER.no.test(s)) return short || ANSWER.no0.test(s) ? false : null;
  if (ANSWER.yes.test(s) && (short || ANSWER.yes0.test(s))) return true;
  return ANSWER.weak.test(s) && !s.replace(ANSWER.soft, "").trim() ? true : null;
}
