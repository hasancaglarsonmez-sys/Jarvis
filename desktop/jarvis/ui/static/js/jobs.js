// Telefonda arka plan işleri: uzun süren araç Canlı Mod konuşmasını bekletmez (PC'deki eşi: jarvis/agent/jobs.py).
// İş birkaç saniyede bitmezse model "arka planda sürüyor" yanıtını alır, konuşma sürer; bitince sonucu söylenir.
export const SLOW_WAIT_MS = 7000, QUICK_WAIT_MS = 45000, KEEP = 20;
const SLOW = new Set(["delegate_task", "make_project", "project_file", "make_3d_model", "design_3d", "ad_create", "arduino_project", "simulate_circuit", "pi_python", "pi_run", "pc_task", "read_url"]);
const TITLES = { delegate_task: "görev", make_project: "proje", project_file: "atölye", make_3d_model: "3D model", design_3d: "3D model", ad_create: "reklam filmi", arduino_project: "devre projesi", simulate_circuit: "simülasyon", pc_task: "PC görevi", web_search: "araştırma", read_url: "sayfa", pi_run: "Raspberry Pi", pi_python: "Raspberry Pi", save_file: "dosya" };
export const isSlow = (name) => SLOW.has(name);
const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n) + "…" : s; };
export function titleOf(name, args = {}) {
  const hint = ["task", "request", "title", "name", "product", "query", "url", "text"].map((k) => args?.[k]).find((v) => typeof v === "string" && v.trim()), base = TITLES[name] || String(name).replace(/_/g, " ");
  return hint ? `${base}: ${cut(hint, 70)}` : base;
}
export const startedText = (j) => `Arka planda sürüyor (iş no ${j.id}: ${j.title}).${j.note ? ` Şu an: ${j.note}.` : ""} Kullanıcıya TEK kısa cümleyle üzerinde çalıştığını söyle ve sohbete devam et. Bitince sonuç sana “[iş bitti]” diye gelecek; o zamana kadar bitmiş gibi konuşma, aynı işi yeniden başlatma.`;
export function finishedText(j, limit = 6000) {
  if (j.state === "cancelled") return `[iş durduruldu] ${j.title}. Kullanıcı istediği için durduruldu; gerekiyorsa tek kısa cümleyle söyle.`;
  const good = j.state === "done";
  return `${good ? "[iş bitti]" : "[iş yapılamadı]"} Az önce başlattığın iş (no ${j.id}: ${j.title}, ${Math.round(((j.ended || Date.now()) - j.t0) / 1000)} sn) sonucu:\n${String(j.result?.text || "").slice(0, limit)}\n${good ? "Kullanıcıya sonucu bir-iki kısa cümleyle söyle." : "Kullanıcıya neyin olmadığını dürüstçe, kısaca söyle; istersen başka bir yol öner."}`;
}

/** Kendiliğinden söylenecek söz (hatırlatma, brifing, uyarı): konuşan modele bildirim (agent/jobs.py care_text). */
export const careText = (text) => `[bilgi] ${text}\nBunu şimdi kullanıcıya sen söylüyormuş gibi, kısaca ve kendi üslubunla ilet; sayıları ve saatleri değiştirme, bu nottan söz etme.`;

export class Jobs {
  /** emit(ev): ekrana "job" olayı · deliver(job): bitince (yanıtı beklenmeyen iş) nereye söylensin */
  constructor({ emit, deliver } = {}) { this.items = []; this.n = 0; this.out = emit || (() => {}); this.deliver = deliver || null; }
  running() { return this.items.filter((j) => j.state === "running" && j.background); }
  show(j) { if (j.background) this.out({ type: "job", id: "t" + j.id, title: j.title, name: j.name, state: j.state, note: j.note, elapsed: Math.round((j.ended || Date.now()) - j.t0) / 1000 }); }
  /** fn({ signal, note(yazı) }) → { text, ok, images } */
  start(title, name, fn) {
    const ctrl = new AbortController(), j = { id: ++this.n, title, name, state: "running", note: "", t0: Date.now(), background: false, ctrl };
    const note = (t) => { if (j.state !== "running" || !t) return; j.note = cut(t, 160); this.show(j); };
    const stop = new Promise((r) => ctrl.signal.addEventListener("abort", () => r({ text: "Durduruldu.", ok: false, stopped: true }), { once: true }));
    j.promise = Promise.race([Promise.resolve().then(() => fn({ signal: ctrl.signal, note })).catch((e) => ({ text: e.message || String(e), ok: false })), stop]).then((r) => {
      j.result = r; j.ended = Date.now(); j.state = r.stopped ? "cancelled" : r.ok === false ? "failed" : "done"; this.show(j); return r;
    });
    this.items.push(j); if (this.items.length > KEEP * 2) this.items = this.items.filter((x, i, a) => x.state === "running" || i > a.length - KEEP);
    return j;
  }
  /** Kısa sürede biterse sonucu, bitmezse "arka planda sürüyor" yanıtını verir. */
  async run(title, name, fn, { wait = isSlow(name) ? SLOW_WAIT_MS : QUICK_WAIT_MS, asking = () => false, late = this.deliver } = {}) {
    const j = this.start(title, name, fn); let end = Date.now() + wait, over = false;
    j.promise.then(() => { over = true; });
    while (!over) {
      if (asking()) end = Date.now() + wait;      // onay yanıtı beklenirken süre sayılmaz
      const left = end - Date.now(); if (left <= 0) break;
      await Promise.race([j.promise, new Promise((r) => setTimeout(r, Math.min(left, 250)))]);
    }
    if (over) return { ...j.result, job: j };
    j.background = true; this.show(j); j.promise.then(() => late?.(j));
    return { text: startedText(j), ok: true, images: [], job: j };
  }
  find(which = "") {
    const t = String(which || "").trim().toLocaleLowerCase("tr").replace(/^#/, ""), L = this.running(); if (!t) return L;
    if (/^\d+$/.test(t)) return L.filter((j) => j.id === +t);
    const hit = L.filter((j) => (j.title + " " + j.name + " " + j.note).toLocaleLowerCase("tr").includes(t)); return hit.length || L.length !== 1 ? hit : L;
  }
  cancel(list = this.running()) { list.forEach((j) => j.ctrl.abort()); return list; }
  summary() {
    const secs = (j) => Math.round((Date.now() - j.t0) / 1000), past = { done: "bitti", failed: "yapılamadı", cancelled: "durduruldu" };
    return [...this.running().map((j) => `no ${j.id}: ${j.title} — ${secs(j)} sn'dir sürüyor${j.note ? ", şu an: " + j.note : ""}`),
      ...this.items.filter((j) => j.background && j.state !== "running" && Date.now() - j.ended < 9e5).slice(-4).map((j) => `no ${j.id}: ${j.title} — ${past[j.state]}`)].join("\n");
  }
}
