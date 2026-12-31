// Ekran ışığı (film: beyaz çubuklar, listeler ve altın yüzeyler çevresine taşar). Sayfanın üstünde tek saydam katman: arkasındaki görüntünün yalnız
// parlak kısmını bulandırıp üstüne ekler, gerisine dokunmaz; tıklamaları geçirir. Tarayıcı desteklemiyorsa (Safari) hiçbir şey değişmez,
// ekran kartı zorlanıyorsa (perf.js) kendiliğinden kapanır.

import { onPerf } from "./perf.js";

const KEY = "jarvis.os.light", MODES = ["auto", "off", "low", "on", "high"];
/** Işık taşması: "auto" (ekran kartına göre) | "off" | "low" | "on" | "high". Seçilen düzey, ekran kartı zorlansa da açık kalır. */
export const lightMode = (m) => { try { if (MODES.includes(m)) { localStorage.setItem(KEY, m); sync(); } const v = localStorage.getItem(KEY); return MODES.includes(v) ? v : "auto"; } catch { return "auto"; } };
export const LIGHT_TR = { auto: "OTOMATİK", off: "KAPALI", low: "AZ", on: "NORMAL", high: "ÇOK" };

/** Düzeye göre süzgeç: sd bulanıklık (piksel), slope ve cut parlaklık eşiği, amt eklenen ışık. null: kapalı. */
export function lightOf(mode, level, h = 1080) {
  if (mode === "off" || (mode === "auto" && level === "low")) return null; const k = Math.max(0.8, Math.min(1.5, h / 1080)), q = mode === "low" || (mode === "auto" && level === "mid") ? { sd: 5, amt: 0.42 } : mode === "high" ? { sd: 11, amt: 0.95 } : { sd: 9, amt: 0.72 };
  return { sd: Math.round(q.sd * k * 10) / 10, amt: q.amt, slope: 2.5, cut: 1.42 };
}

let el = null, on = false, level = "high", off = null, sig = "";
function sync() {
  if (typeof document === "undefined") return; const L = on ? lightOf(lightMode(), level, innerHeight) : null, s = JSON.stringify(L); if (s === sig) return; sig = s; if (!L) { el?.remove(); el = null; return; }
  if (!el) { el = document.createElement("div"); el.id = "jv-light"; el.setAttribute("aria-hidden", "true"); document.body.appendChild(el); }
  const v = [0.2126, 0.7152, 0.0722].map((q) => (q * L.slope).toFixed(3)).join(" ");
  el.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="jv-bloom" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 ${v} 0 ${-L.cut}" result="t"/><feGaussianBlur in="t" stdDeviation="${L.sd}" result="b"/><feComposite in="SourceGraphic" in2="b" operator="arithmetic" k1="${(-L.amt * 0.35).toFixed(3)}" k2="1" k3="${L.amt}" k4="0"/></filter></svg>`;
  el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483000"; for (const p of ["-webkit-backdrop-filter", "backdrop-filter"]) el.style.setProperty(p, "url(#jv-bloom)", "important");
}
/** Jarvis OS açılınca ve kapanınca çağrılır. */
export function light(v = true) { on = !!v; if (on && !off) { off = onPerf((l) => { level = l; sync(); }); if (typeof addEventListener === "function") addEventListener("resize", sync); } sync(); }
