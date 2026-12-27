// Simülasyon işçisi (Web Worker): kod sayfayı dondurmadan burada çalışır; arayüzle mesajlaşır.
import { runArduino } from "./runtime.js";

let state = null;
self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.type === "start") {
    const opts = {
      code: m.code, board: m.board, fast: !!m.fast, seconds: m.seconds ?? 5, inputs: m.inputs || [],
      emit: (ev) => self.postMessage(ev, ev.type === "audio" ? [ev.pcm] : []),
      onState: (s) => { state = s; for (const x of m.initial || []) s.setInput(x); },
    };
    try {
      if (m.kind === "pi") {
        const { runPi } = await import("./pi.js");
        await runPi({ ...opts, pyodideUrl: m.pyodideUrl || undefined });
      } else await runArduino(opts);
    } catch (err) {
      self.postMessage({ type: "error", text: String(err?.message || err) });
      self.postMessage({ type: "done", summary: state?.summary() || null });
    }
  } else if (m.type === "input") state?.setInput(m);
  else if (m.type === "stop") { if (state) state.stopped = true; }
};
