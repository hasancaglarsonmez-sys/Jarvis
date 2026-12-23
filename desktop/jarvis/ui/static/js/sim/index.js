// Simülatör giriş noktası: işçiyi başlatır, başsız (ajan) ve görsel (panel) çalıştırmayı sağlar.
import { formatSummary } from "./state.js";
export { formatSummary };

export const PYODIDE_KEY = "jarvis.pyodideUrl";

/** Koddan ya da dosya adından tür: "arduino" | "pi" */
export function detectKind({ code = "", file = "", kind = "" } = {}) {
  if (kind === "pi" || kind === "arduino") return kind;
  if (/\.ino$|\.cpp$/i.test(file)) return "arduino";
  if (/\.py$/i.test(file)) return "pi";
  if (/^\s*(import|from)\s+\w+|\bdef \w+\(|print\(/m.test(code) && !/void\s+(setup|loop)\s*\(/.test(code)) return "pi";
  return "arduino";
}

/** Projenin dosyalarından simüle edilecek kodu seçer. files: [{ name }] */
export function pickSimFile(files = []) {
  const ino = files.find((f) => /\.ino$/i.test(f.name));
  if (ino) return { file: ino, kind: "arduino" };
  const pys = files.filter((f) => /\.py$/i.test(f.name) && !/(^|\/)(test_|setup\.py)/.test(f.name));
  const py = pys.find((f) => /(^|\/)(main|app|run)\.py$/i.test(f.name)) || pys[0];
  return py ? { file: py, kind: "pi" } : null;
}

/** İşçide bir simülasyon başlatır. */
export function startSim({ kind = "arduino", code, board = "uno", fast = false, seconds = 5, inputs = [], initial = [], onEvent = () => {} }) {
  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  let settle;
  const done = new Promise((r) => (settle = r));
  let finished = false;
  const finish = (sum) => { if (finished) return; finished = true; settle(sum); setTimeout(() => worker.terminate(), 50); };
  worker.onmessage = (e) => {
    const ev = e.data || {};
    try { onEvent(ev); } catch (err) { console.warn(err); }
    if (ev.type === "done") finish(ev.summary);
  };
  worker.onerror = (e) => { onEvent({ type: "error", text: e.message || "Simülasyon işçisi başlatılamadı." }); finish(null); };
  worker.postMessage({ type: "start", kind, code, board, fast, seconds, inputs, initial, pyodideUrl: localStorage.getItem(PYODIDE_KEY) || "" });
  return {
    worker, done,
    input(x) { worker.postMessage({ type: "input", ...x }); },
    stop() { worker.postMessage({ type: "stop" }); setTimeout(() => finish(null), kind === "pi" ? 1500 : 600); },
    kill() { worker.terminate(); finish(null); },
  };
}

/** Başsız, sanal zamanda hızlı çalıştırma (ajan aracı için). Sonuç: özet nesnesi. */
export async function simulate({ kind, code, board = "uno", seconds = 5, inputs = [], onEvent } = {}) {
  kind = detectKind({ code, kind });
  seconds = Math.max(0.2, Math.min(60, Number(seconds) || 5));
  const run = startSim({ kind, code, board, fast: true, seconds, inputs, onEvent });
  const limit = (kind === "pi" ? 120 : 25) * 1000;
  const t = setTimeout(() => run.kill(), limit);
  const sum = await run.done;
  clearTimeout(t);
  return sum || { ms: 0, serial: "", pins: {}, comps: {}, warnings: [], error: "Simülasyon zaman aşımına uğradı (sonsuz döngü?)." };
}
