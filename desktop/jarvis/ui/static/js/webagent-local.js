// PC'siz WEB AJANI (telefon/iPad): hedefi birkaç adımda araştırır — internette arar, sayfaları
// okur, karşılaştırır, sonucu kaynaklarıyla verir. iOS/iPadOS uygulamaların başka sitelere
// tıklamasına/yazmasına izin vermez; bu yüzden tıklama, yazma, sepete ekleme gibi işler için PC
// bağlıyken PC'deki web ajanı kullanılır (aynı WEB AJANI penceresi). Bu ajan, gerektiğinde
// kullanıcının tek dokunuşla açabileceği hazır bağlantılar önerir.
import { looseJson } from "./upgrade-local.js";

export const MAX_STEPS = 8;
const ACTIONS = new Set(["search", "read", "done", "ask", "fail"]);

export const PROMPT = `Sen J.A.R.V.I.S.'in WEB AJANISIN; şu an telefonda, PC'siz ARAŞTIRMA modundasın.
İnternette arayabilir ve web sayfalarını okuyabilirsin; sitelerde tıklama/yazma YAPAMAZSIN.
Kullanıcının hedefini birkaç adımda araştır, karşılaştır ve somut sonuç ver.

Hamleler ("do"):
- {"do":"search","query":"..."}                 internette ara (güncel fiyat, haber, ürün, saat…)
- {"do":"read","url":"https://...","question":"..."}  bir sayfayı oku (ürün sayfası, makale, tablo)
- {"do":"ask","question":"..."}                 eksik bilgi için kullanıcıya sor
- {"do":"done","answer":"...","links":[{"title":"...","url":"https://..."}]}
      hedef tamam: Türkçe, kısa ve somut cevap (fiyat, ad, tarih, karşılaştırma). Kullanıcı bir
      işlem istediyse (sepete ekle, form doldur, satın al) yapamayacağını söyleme şeklin: ilgili
      sayfanın bağlantısını links'e koy ve "PC bağlıyken bunu tarayıcıda sizin için yapabilirim" de.
- {"do":"fail","reason":"..."}

Kurallar: bir adımda TEK hamle; aynı aramayı tekrarlama; en fazla ${MAX_STEPS} adım; bilgiyi kaynaktan
doğrula; uydurma fiyat/bağlantı verme. Yalnızca JSON döndür:
{"thought":"ne yapacaksın (≤20 kelime)","action":{...},"say":"kısa durum (≤8 kelime, isteğe bağlı)"}`;

/** Model çıktısından hamleyi çıkarır ve doğrular (geçersizse hata fırlatır). */
export function parseStep(text) {
  let d;
  try { d = looseJson(text); } catch { throw new Error("geçerli JSON yok"); }
  if (!d || typeof d !== "object") throw new Error("geçerli JSON yok");
  let a = d.action;
  if (typeof a === "string") a = { do: a };
  if ((!a || typeof a !== "object") && d.do) a = d;
  if (!a || typeof a !== "object") throw new Error("hamle yok");
  const alias = { find: "search", google: "search", open: "read", fetch: "read", answer: "done", finish: "done" };
  const op = alias[String(a.do || a.type || "").toLowerCase()] || String(a.do || a.type || "").toLowerCase();
  if (!ACTIONS.has(op)) throw new Error("bilinmeyen hamle: " + op);
  if (op === "search" && !String(a.query || "").trim()) throw new Error("search için query gerekli");
  if (op === "read" && !/^https?:\/\//i.test(String(a.url || "").trim())) throw new Error("read için tam url gerekli");
  return { thought: String(d.thought || "").slice(0, 240), say: String(d.say || "").slice(0, 80), action: { ...a, do: op } };
}

export function describeStep(a) {
  if (a.do === "search") return "ara: " + String(a.query).slice(0, 70);
  if (a.do === "read") return "oku: " + String(a.url).replace(/^https?:\/\//, "").slice(0, 60);
  if (a.do === "ask") return "sor: " + String(a.question || "").slice(0, 70);
  if (a.do === "done") return "bitti";
  return "yapılamadı: " + String(a.reason || "").slice(0, 70);
}

const linksIn = (text) => [...String(text || "").matchAll(/https?:\/\/[^\s)<>"']+/g)].map((m) => m[0]);

export class LocalWebAgent {
  /** deps: {chat(msgs, opts), search(query, signal), read(url, question, signal), emit(ev)} */
  constructor(deps, { maxSteps = MAX_STEPS } = {}) {
    this.deps = deps;
    this.maxSteps = maxSteps;
    this.reset();
  }
  reset() {
    Object.assign(this, { goal: "", status_: "idle", step: 0, history: [], hints: [], sources: [], paused: false, question: "", result: "", links: [], running: null, ctrl: null, wake: null });
  }
  get active() { return !!this.running; }
  status() {
    return { local: true, active: this.active, status: this.status_, goal: this.goal, step: this.step, paused: this.paused,
      question: this.question, result: this.result, links: this.links, sources: this.sources.slice(-12), url: "", title: "",
      steps: this.history.slice(-12).map(({ step, thought, action, result }) => ({ step, thought, action, result: String(result).slice(0, 160) })) };
  }
  state(message = "") { this.deps.emit({ type: "web_agent_state", ...this.status(), message }); }

  start(goal, url = "") {
    goal = String(goal || "").trim();
    if (!goal) return "HATA: hedef boş.";
    if (this.active) this.stop("yeni hedef");
    this.reset();
    Object.assign(this, { goal, status_: "running", ctrl: new AbortController() });
    this.running = this.run(url).catch((e) => { if (e.name !== "AbortError") this.finish("failed", e.message || String(e)); })
      .finally(() => { this.running = null; this.state(); });
    this.state("başladı");
    return `Web ajanı (telefon, araştırma modu) başladı: “${goal}”. İnternette arayıp sayfaları okuyor; adımlar WEB AJANI penceresinde. Sitelere tıklama/yazma için PC bağlantısı gerekir. Kullanıcıya kısaca söyle; sonuç sohbete gelecek.`;
  }
  stop(reason = "durduruldu") {
    if (!this.active) return "Web ajanı çalışmıyor.";
    this.ctrl?.abort();
    this.wake?.();
    this.status_ = "stopped"; this.result = reason; this.paused = false;
    this.state(reason);
    return `Web ajanı durdu (${reason}).`;
  }
  pause(on) {
    this.paused = !!on;
    if (!on) this.wake?.();
    this.state(on ? "duraklatıldı" : "devam");
    return on ? "Duraklatıldı." : "Devam ediyor.";
  }
  hint(text) {
    text = String(text || "").trim();
    if (!text) return "İpucu boş.";
    this.hints.push(text.slice(0, 400));
    this.wake?.();
    return "İletildi: " + text.slice(0, 80);
  }
  wait(ms = 600000) {
    return new Promise((ok) => {
      const t = setTimeout(() => { this.wake = null; ok(false); }, ms);
      this.wake = () => { clearTimeout(t); this.wake = null; ok(true); };
    });
  }

  messages(note) {
    const L = [`HEDEF: ${this.goal}`, ""];
    if (this.hints.length) L.push("KULLANICININ NOTLARI (öncelikli):", ...this.hints.slice(-5).map((h) => "- " + h), "");
    if (this.history.length) {
      L.push("ŞİMDİYE KADAR:");
      this.history.forEach((h, i) => {
        const full = i >= this.history.length - 4;   // son adımların sonucu tam, eskiler kısaltılmış
        L.push(`#${h.step} ${h.action}`, "→ " + String(h.result).slice(0, full ? 3500 : 400), "");
      });
    }
    if (note) L.push("UYARI: " + note, "");
    L.push(`ADIM ${this.step + 1}/${this.maxSteps}${this.step + 1 >= this.maxSteps ? " — SON ADIM: done ile en iyi cevabını ver" : ""}`);
    return [{ role: "system", text: PROMPT }, { role: "user", text: L.join("\n") }];
  }

  async finish(status, text, links = []) {
    this.status_ = status; this.result = text; this.links = links;
    this.state(text);
    const icon = status === "done" ? "✅" : status === "stopped" ? "⏹" : "⚠";
    const extra = links.length ? "\n\n" + links.map((l) => `- ${l.title || l.url}: ${l.url}`).join("\n") : "";
    this.deps.emit({ type: "assistant_message", session: "webagent", final: true, text: `${icon} Web ajanı: ${text}${extra}` });
  }

  async run(url) {
    const signal = this.ctrl.signal;
    let note = "";
    const seen = new Map();
    if (url) this.hints.push("Başlangıç sayfası: " + url);
    while (this.step < this.maxSteps) {
      while (this.paused) await this.wait();
      if (signal.aborted) return;
      let s;
      try {
        const r = await this.deps.chat(this.messages(note), { tier: "smart", signal });
        if (signal.aborted) return;
        s = parseStep(r.text);
      } catch (e) {
        if (e.name === "AbortError" || signal.aborted) return;
        if (/JSON|hamle|gerekli/.test(e.message)) {
          note = `Önceki yanıtın geçersizdi (${e.message}). Yalnızca şemaya uygun JSON ver.`;
          this.step++; continue;
        }
        throw e;
      }
      note = "";
      const a = s.action;
      this.step++;
      const rec = { step: this.step, thought: s.thought, action: describeStep(a), result: "" };
      this.history.push(rec);
      this.deps.emit({ type: "web_agent_step", local: true, step: this.step, thought: s.thought, action: rec.action, say: s.say });
      if (a.do === "done") {
        const links = (Array.isArray(a.links) ? a.links : []).filter((l) => l && /^https?:\/\//.test(l.url)).slice(0, 6)
          .map((l) => ({ title: String(l.title || "").slice(0, 80), url: String(l.url) }));
        return this.finish("done", String(a.answer || "tamamlandı").slice(0, 2000), links);
      }
      if (a.do === "fail") return this.finish("failed", String(a.reason || "yapılamadı").slice(0, 600));
      if (a.do === "ask") {
        this.status_ = "need_user"; this.question = String(a.question || "Nasıl devam edeyim?").slice(0, 400);
        rec.result = "kullanıcıya soruldu";
        this.state(this.question);
        this.deps.emit({ type: "assistant_message", session: "webagent", final: true, text: "🌐 Web ajanı soruyor: " + this.question });
        const n = this.hints.length;
        if (!(await this.wait()) || signal.aborted) return signal.aborted ? undefined : this.finish("stopped", "yanıt gelmedi, durdum.");
        rec.result = "kullanıcı yanıtladı: " + (this.hints.length > n ? this.hints.at(-1) : "devam");
        this.status_ = "running"; this.question = "";
        this.state("devam");
        continue;
      }
      const key = a.do + ":" + String(a.query || a.url || "").toLowerCase().trim();
      seen.set(key, (seen.get(key) || 0) + 1);
      if (seen.get(key) > 1) { rec.result = "BUNU ZATEN YAPTIN — sonucu yukarıda; başka arama/sayfa dene ya da done ver."; continue; }
      try {
        rec.result = a.do === "search"
          ? await this.deps.search(String(a.query), signal)
          : await this.deps.read(String(a.url), String(a.question || ""), signal);
        if (a.do === "read") this.sources.push(String(a.url));
        for (const u of linksIn(rec.result)) if (!this.sources.includes(u)) this.sources.push(u);
      } catch (e) {
        if (e.name === "AbortError" || signal.aborted) return;
        rec.result = "HATA: " + String(e.message || e).slice(0, 200);
      }
      this.state();
    }
    return this.finish("stuck", `${this.maxSteps} adımda kesin sonuca varamadım. Bulduklarım adımlarda.`);
  }
}

let instance = null;
export function configureLocalWebAgent(deps, opts) { instance = new LocalWebAgent(deps, opts); return instance; }
export function localWebAgent() { return instance; }
