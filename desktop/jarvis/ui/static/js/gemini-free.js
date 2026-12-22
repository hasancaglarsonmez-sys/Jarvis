// Gemini ücretsiz model havuzu (Python'daki jarvis/llm/gemini_free.py ile aynı kurallar).
// Bir model dolunca (429), yoğunsa (503) ya da yoksa (404) soğumaya alınır, sıradaki
// ücretsiz modelle devam edilir. Model adları ListModels ile keşfedilir.

export const FALLBACK_MODELS = [
  "gemini-flash-latest", "gemini-flash-lite-latest",
  "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-2.0-flash-lite",
  "gemma-3-27b-it",
];
const EXCLUDE = ["image", "tts", "audio", "live", "embed", "computer-use", "robotics", "aqa", "imagen", "veo", "learnlm", "-thinking-exp", "nano", "deep-research", "lyria"];
const MAX_CHAIN = 8;
const VER = /(?:gemini|gemma)-(\d+(?:\.\d+)?)/;

export const isPro = (m) => m.includes("-pro") || m.endsWith("pro");
export const isGemma = (m) => m.startsWith("gemma");

export function usable(model, freeOnly = true) {
  const m = model.toLowerCase();
  if (EXCLUDE.some((x) => m.includes(x))) return false;
  if (m.startsWith("gemma")) {
    if (m.includes("3n") || m.includes("-e2b") || m.includes("-e4b")) return false;
    const s = m.match(/-(\d+)b\b/);
    return !!s && +s[1] >= 12;
  }
  if (!m.startsWith("gemini")) return false;
  if (m.includes("flash")) return true;
  return !freeOnly && m.includes("pro");
}

function key(m, tier) {
  const v = +(m.match(VER)?.[1] || 0), pro = isPro(m);
  const proRank = pro ? (tier === "smart" ? 0 : 1) : (tier === "smart" ? 1 : 0);
  return [isGemma(m) ? 1 : 0, m.endsWith("-latest") ? 0 : 1, proRank, -v, m.includes("lite") ? 1 : 0, /preview|exp/.test(m) ? 1 : 0, m.length, m];
}
const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0; };

export function rankModels(names, { freeOnly = true, tier = "smart" } = {}) {
  const fam = new Map(), out = [];
  const list = [...new Set(names)].filter((n) => usable(n, freeOnly)).sort((a, b) => cmp(key(a, tier), key(b, tier)));
  for (const n of list) {
    const f = [n.match(VER)?.[1] || n, n.includes("lite"), isPro(n), isGemma(n)].join("|");
    if ((fam.get(f) || 0) >= 2 && !n.endsWith("-latest")) continue;
    fam.set(f, (fam.get(f) || 0) + 1);
    out.push(n);
  }
  return out;
}

function nextPacificMidnight(now) {
  const day = 86400000, reset = Math.floor(now / day) * day + 8 * 3600000;
  return reset <= now ? reset + day : reset;
}

/** null → hata modelden bağımsız (geçersiz anahtar vb.), başka modele geçmek işe yaramaz. */
export function classifyError(status, body, now = Date.now()) {
  const low = String(body || "").toLowerCase();
  let delay = null, ids = "";
  try {
    const j = JSON.parse(body.slice(body.indexOf("{")));
    for (const d of j?.error?.details || []) {
      if (String(d["@type"]).endsWith("RetryInfo")) { const m = String(d.retryDelay || "").match(/([\d.]+)s/); if (m) delay = +m[1]; }
      if (String(d["@type"]).endsWith("QuotaFailure")) ids += (d.violations || []).map((v) => v.quotaId || "").join(" ");
    }
  } catch { /* gövde JSON değil */ }
  ids = ids.toLowerCase();
  if (status === 429 || low.includes("resource_exhausted") || (low.includes("quota") && [400, 403].includes(status))) {
    if (/limit"?:\s*0\b/.test(low)) return { kind: "free_zero", until: now + 86400000, why: "ücretsiz katmanda yok" };
    if (ids.includes("perday") || low.includes("per day") || low.includes("daily")) return { kind: "day", until: nextPacificMidnight(now), why: "günlük kota doldu" };
    return { kind: "minute", until: now + Math.max(5, Math.min(delay ?? 60, 3600)) * 1000, why: "dakikalık kota doldu" };
  }
  if ([500, 502, 503, 504].includes(status) || low.includes("overloaded") || low.includes("unavailable")) return { kind: "overloaded", until: now + (delay ?? 30) * 1000, why: "yoğun" };
  if (status === 404 || (status === 400 && /not found|is not supported|not supported for|unsupported model|is not available|no longer available|deprecated/.test(low))) return { kind: "gone", until: now + 86400000, why: "erişilemiyor" };
  if (status === 403 && low.includes("model") && !low.includes("api key")) return { kind: "gone", until: now + 86400000, why: "bu anahtara kapalı" };
  return null;
}

const POOLS = new Map();  // sağlayıcı adı → havuz (sağlayıcı yeniden kurulsa da korunur)
const STORE = "jarvis.gemini.cool";

export function poolFor(name) {
  if (!POOLS.has(name)) {
    let cool = {};
    try { cool = JSON.parse(localStorage.getItem(STORE + "." + name) || "{}"); } catch { /* */ }
    POOLS.set(name, { name, cool, models: [], at: 0, used: "", sw: "" });
  }
  return POOLS.get(name);
}
export const pool = {
  cooling: (p, m, now = Date.now()) => (p.cool[m]?.[0] || 0) > now,
  mark(p, m, info) {
    p.cool[m] = [info.until, info.why];
    try { localStorage.setItem(STORE + "." + p.name, JSON.stringify(p.cool)); } catch { /* */ }
  },
  soonest: (p, models) => models.reduce((best, m) => ((p.cool[m]?.[0] || 0) < best[1] ? [m, p.cool[m]?.[0] || 0] : best), [models[0], p.cool[models[0]]?.[0] || 0]),
  chain(p, configured, { tier, freeOnly }) {
    const out = configured ? [configured] : [];
    for (const m of rankModels(p.models.length ? p.models : FALLBACK_MODELS, { freeOnly, tier })) if (!out.includes(m)) out.push(m);
    return out.slice(0, MAX_CHAIN);
  },
};
