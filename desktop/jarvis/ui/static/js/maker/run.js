// Proje motorunun sürücüsü. Motor (engine.js) metin modeline ya da derleyiciye gerek duyunca durup sorar:
//  - telefonda (PC'siz) soruyu buradaki makeLocal yanıtlar: metin modeli tarayıcıdan çağrılır, dosyalar cihaza yazılır;
//  - PC'de step() motoru bir sonraki soruya kadar yürütür, soruyu jarvis/tools/maker.py yanıtlar (dosyaları da o kaydeder).
import { makeProject, library } from "./engine.js";
import { simulate, formatSummary } from "../sim/index.js";

const base = { simulate, format: formatSummary };

/** Baskı grupları ve önizleme resmi: { stls: { ad: ArrayBuffer }, png } (WebGL yoksa boş). */
export async function shapes(model) {
  try { const { renderPreview } = await import("../model3d/viewer.js"), r = await renderPreview(model, { mode: "solid", stl: false, prints: true }); return { stls: r.stls, png: r.png }; }
  catch (e) { console.warn("3D çıktı alınamadı:", e); return { stls: {}, png: "" }; }
}

/** Bir metin işini yapar: { text } ya da { error }. */
async function ask(job, ctx) {
  const ctl = new AbortController(), stop = () => ctl.abort(); let late = false; ctx.signal?.addEventListener?.("abort", stop, { once: true });
  const tm = setTimeout(() => { late = true; ctl.abort(); }, Math.max(15, job.timeout || 90) * 1000);
  const once = async () => { const r = await ctx.router.chat(job.messages, { tier: job.tier || "smart", signal: ctl.signal, onText: () => {} }); return { text: String(r?.text || "") }; };
  try {
    try { return await once(); } catch (e) {   // anlık bağlantı hatasında bir kez daha
      if (late || ctx.signal?.aborted || /kota|quota|resource_exhausted|\b429\b|anahtar|api key|\b40[13]\b/i.test(String(e?.message || e))) throw e;
      await new Promise((r) => setTimeout(r, 1200)); return await once();
    }
  } catch (e) { return { error: late ? "zaman aşımı" : ctx.signal?.aborted ? "iptal edildi" : e?.message || String(e) }; }
  finally { clearTimeout(tm); ctx.signal?.removeEventListener?.("abort", stop); }
}

/** PC'siz (telefon) çalışma. ctx: { router, signal, note, emit, write(yol, metin), peek(klasör) → kayıtlı .ino metni } → { ok, text, say, dir, name, files } */
export async function makeLocal(o, ctx) {
  const g = makeProject({ ...base, ...o, text: !!ctx.router && (!ctx.router.providers || ctx.router.providers.some((p) => p.configured)), compile: false }); let v, x;
  for (;;) {
    if (ctx.signal?.aborted) { await g.return?.(); return { ok: false, text: "HATA: İptal edildi." }; }
    x = await g.next(v); v = undefined; if (x.done) break;
    const q = x.value;
    if (q.type === "note") { ctx.note?.(q.text); ctx.emit?.({ type: "project_note", text: q.text, f: q.f }); }
    else if (q.type === "draft") ctx.emit?.({ type: "project_draft", project: q.project });
    else if (q.type === "peek") v = { code: await ctx.peek?.(q.dir) };
    else if (q.type === "text") v = Object.fromEntries(await Promise.all(q.jobs.map(async (j) => [j.key, await ask(j, ctx)])));
  }
  const r = x.value; if (!r.files) return r;
  for (const [n, t] of Object.entries(r.files)) await ctx.write(`${r.dir}/${n}`, t);
  ctx.emit?.({ type: "files_changed" }); ctx.emit?.({ type: "project_ready", path: r.dir, name: r.name, svg: r.files["wiring.svg"] || "" });
  return r;
}

const open = new Map();
export const owns = (id) => open.has(id);
/** Arayüzden PC'ye tek yanıtta giden baskı dosyalarının üst sınırı (WebSocket iletisi 16 MB'ı aşamaz). */
const MAX_STL = 11e6;
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
/** PC'nin isteği: motoru bir sonraki soruya (text/compile) ya da sonuca kadar yürütür. ui: { note(yazı, f), draft(proje) } */
export async function step(ev, ui) {
  if (ev.start) { for (const [k, s] of open) if (Date.now() - s.at > 9e5) open.delete(k); open.set(ev.session, { g: makeProject({ ...base, ...ev.start }), at: Date.now(), note: "" }); }
  const s = open.get(ev.session); if (!s) throw new Error("Proje oturumu yok (pencere yenilenmiş olabilir); yeniden isteyin.");
  if (ev.cancel) { open.delete(ev.session); await s.g.return?.(); return { type: "done", ok: false, text: "HATA: İptal edildi." }; }
  s.at = Date.now(); let v = ev.value;
  try {
    for (;;) {
      const x = await s.g.next(v); v = undefined;
      if (x.done) {
        open.delete(ev.session); const { project, ...r } = x.value; if (!r.files) return { type: "done", ...r };
        ui.note?.("3D baskı dosyaları hazırlanıyor", 0.94); const m = await shapes(project.model);
        let sum = 0; const fit = Object.entries(m.stls).sort((a, b) => a[1].byteLength - b[1].byteLength).filter(([, b]) => (sum += b.byteLength) <= MAX_STL);
        return { type: "done", ...r, stl: Object.fromEntries(fit.map(([k, b]) => [k, b64(b)])), png: m.png, missing: Object.keys(m.stls).length - fit.length };
      }
      const q = x.value;
      if (q.type === "note") { s.note = q.text; ui.note?.(q.text, q.f); } else if (q.type === "draft") ui.draft?.(q.project);
      else return { ...q, note: s.note };
    }
  } catch (e) { open.delete(ev.session); throw e; }
}
/** Hazır projelerin adları (yardım, öneri). */
export const names = async () => (await library()).map((p) => p.name);
