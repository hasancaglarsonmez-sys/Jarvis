// Sesli/yazılı ekran komutları: "projeyi parçalarına ayır", "render al", "sonraki proje", "paneli sağa al", "ekranı temizle"…
// Kurallar voice-rules.json'da; PC tarafı (jarvis/agent/osvoice.py) aynı dosyayı kullanır. Yapay zekâya gitmeden anında uygulanır.

let DATA = null, READY = null;
const rx = new Map();
const re = (s) => { let r = rx.get(s); if (!r) rx.set(s, (r = new RegExp(s, "gu"))); r.lastIndex = 0; return r; };

/** Kuralları yükler (tarayıcı: fetch). Testler hazır nesneyi setRules ile verir. */
export const loadRules = () => (READY ||= fetch(new URL("./voice-rules.json", import.meta.url)).then((r) => r.json()).then(setRules).catch((e) => { READY = null; console.warn("Sesli komut kuralları yüklenemedi:", e); }));
export function setRules(d) {
  const W = d.windows.map(([p]) => p).join("|"), exp = (s) => { for (let i = 0; i < 3; i++) s = s.replace(/\{([A-Z0-9]+)\}/g, (m, k) => (k === "W" ? `(?<win>${W})` : d.vars[k] ?? m)); return s; };
  DATA = { ...d, rules: d.rules.map((r) => ({ ...r, rx: new RegExp(`^(?:${exp(r.re)})$`, "u") })), windows: d.windows.map(([p, id]) => [new RegExp(`^(?:${p})$`, "u"), id]) };
  return DATA;
}
export const helpItems = () => DATA?.help || [];
/** SES penceresinde dönen örnek cümleler: her gruptan sırayla biri. */
export function hintLines() {
  const L = helpItems().map(([, l]) => l.filter((x) => !x.includes("/"))), out = [];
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
 * Cümle bir ekran komutuysa { action, target, mode, n, say } döner; değilse null (yapay zekâya gider).
 * has: { part(ad) → bool, project(ad) → bool }: "servoyu göster" yalnız ekrandaki projede servo varsa komuttur.
 */
export function parseVoice(text, has = {}) {
  if (!DATA) return null; const s = normText(text); if (!s || s.length > 90 || / (?:ve|sonra) /.test(s)) return null;
  for (const r of DATA.rules) {
    const m = r.rx.exec(s); if (!m) continue;
    const g = m.slice(1).filter((x, i) => x !== undefined && x !== m.groups?.win), win = m.groups?.win ? DATA.windows.find(([p]) => p.test(m.groups.win))?.[1] || m.groups.win : "";
    const fill = (v) => String(v ?? "").replace(/\$w/g, win).replace(/\$(\d)/g, (_, k) => g[k - 1] ?? "").trim(), o = { action: r.do.action, say: fill(r.say) };
    for (const k of ["target", "mode", "n"]) if (r.do[k] !== undefined) o[k] = fill(r.do[k]);
    if (o.n) o.n = +o.n; if (r.need && !has[r.need]?.(o.target)) continue;
    return o;
  }
  return null;
}
