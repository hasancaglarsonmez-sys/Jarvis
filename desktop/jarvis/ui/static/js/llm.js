// Tarayıcı içi LLM istemcileri: Gemini (REST) + OpenAI uyumlu (Abacus RouteLLM, FreeLLMAPI, OpenRouter)
// Mesaj biçimi: {role, text, images:[{data(b64), mime}], toolCalls:[{id,name,args,providerId}],
//               toolCallId, toolName, toolProviderId, geminiParts}

import { poolFor, pool, classifyError, isGemma } from "./gemini-free.js";

export class LLMError extends Error {
  constructor(message, { status = 0, toolsUnsupported = false, provider = "", retryAt = 0, say = "", net = "", streamed = false } = {}) {
    super(message); this.status = status; this.toolsUnsupported = toolsUnsupported; this.provider = provider; this.retryAt = retryAt;
    this.say = say; this.net = net; this.streamed = streamed;   // say: kullanıcıya söylenecek kısa sebep; net: connect | timeout
  }
}

// ---------------------------------------------------- hataların insanca açıklaması (PC: llm/errors.py)
const LABELS = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini", abacus: "Abacus.AI", freellmapi: "FreeLLMAPI" };
export const providerLabel = (name) => LABELS[name] || name || "Yapay zekâ";
/** fetch hatası: tarayıcı sebebi söylemez ("Failed to fetch", Safari'de "Load failed"). */
export function netError(name, e, { url = "", streamed = false, timeout = false } = {}) {
  let host = "", local = false;
  try { const u = new URL(url); host = u.host; local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname); } catch { /* adres yok */ }
  const mixed = globalThis.location?.protocol === "https:" && url.startsWith("http:");
  const say = timeout ? "zamanında yanıt vermedi"
    : streamed ? "bağlantı yanıt tamamlanmadan koptu"
    : mixed ? `bu sayfadan ${host} adresine erişilemiyor (güvenli sayfa http adresini açamaz)`
    : local ? `program çalışmıyor (${host} yanıt vermiyor)`
    : globalThis.navigator?.onLine === false ? "internet bağlantısı yok" : "sunucuya bağlanamadım; internet bağlantınıza bakın";
  return new LLMError(`${name}: ${say}${e?.message ? ` [${e.message}]` : ""}`, { provider: name, say, net: timeout ? "timeout" : "connect", streamed });
}
/** Tek cümlelik Türkçe sebep (sağlayıcı adı olmadan). */
export function explainError(e) {
  if (e.say) return e.say;
  const text = String(e.message || e), low = text.toLowerCase();
  if (e.status === 429 || /usage limit|quota/.test(low)) return "kullanım sınırı doldu; " + (e.retryAt ? new Date(e.retryAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) + " gibi" : "biraz sonra") + " yeniden açılır";
  if ([401, 403].includes(e.status)) return "anahtar kabul edilmedi; Ayarlar → Yapay zekâ bölümünden yeniden girin";
  if ([500, 502, 503, 504, 529].includes(e.status)) return "sunucusu şu an yoğun";
  return (e.provider && text.startsWith(e.provider + ":") ? text.slice(e.provider.length + 1).trim() : text).slice(0, 240);
}
export function allFailed(errors) {
  return "Şu an hiçbir yapay zekâ servisinden yanıt alamıyorum:\n" + errors.map((e) => `- **${providerLabel(e.provider)}:** ${explainError(e)}.`).join("\n")
    + "\n\nBirazdan yeniden deneyin; sürerse Ayarlar → Yapay zekâ bölümünden başka bir sağlayıcı ekleyebilirsiniz.";
}
/** Sessiz kalan isteği keser: her parça süreyi baştan başlatır. */
function patience(signal, ms) {
  const c = new AbortController(); let t = 0; const o = { signal: c.signal, late: false };
  const stop = () => c.abort();
  o.poke = () => { clearTimeout(t); t = setTimeout(() => { o.late = true; c.abort(); }, ms); };
  o.done = () => { clearTimeout(t); signal?.removeEventListener("abort", stop); };
  if (signal?.aborted) c.abort(); else signal?.addEventListener("abort", stop, { once: true });
  o.poke(); return o;
}
const QUICK_MS = 45000, SLOW_MS = 120000;   // bu kadar sessiz kalan model bırakılır (PC ile aynı)
const uid = () => "call_" + Math.random().toString(36).slice(2, 12);

export async function* sse(resp) {
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      if (line.startsWith("data:")) yield line.slice(5).trim();
    }
  }
  if (buf.startsWith("data:")) yield buf.slice(5).trim();
}

// --------------------------------------------------- metin tabanlı araç çağrısı
export const promptTools = {
  instructions(tools) {
    return ["", "## ARAÇ KULLANIMI",
      "Bir araç çağırmak için yanıtına TAM OLARAK şu biçimde blok ekle:",
      '<tool_call>{"name": "arac_adi", "arguments": {"param": "deger"}}</tool_call>',
      "Araç sonuçları sana 'TOOL_RESULT' olarak gelir. Araç gerekmezse normal cevap ver.", "Mevcut araçlar:",
      ...tools.map((t) => JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }))].join("\n");
  },
  parse(text) {
    const calls = [];
    const visible = String(text).replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g, (_, body) => {
      try {
        const o = JSON.parse(body.replace(/^```(?:json)?|```$/g, ""));
        if (o && o.name) calls.push({ id: uid(), name: o.name, args: o.arguments || o.args || {} });
      } catch { /* bozuk blok */ }
      return "";
    }).trim();
    return [visible, calls];
  },
  flatten(messages) {
    return messages.map((m) => {
      if (m.role === "assistant" && m.toolCalls?.length) {
        const blocks = m.toolCalls.map((c) => `<tool_call>${JSON.stringify({ name: c.name, arguments: c.args })}</tool_call>`).join("\n");
        return { role: "assistant", text: ((m.text || "") + "\n" + blocks).trim() };
      }
      if (m.role === "tool") return { role: "user", text: `TOOL_RESULT (${m.toolName}):\n${m.text}`, images: m.images };
      return m;
    });
  },
};

// ------------------------------------------------------------------- Gemini
const SCHEMA_KEYS = new Set(["description", "enum", "properties", "required", "items", "nullable", "minimum", "maximum", "minItems", "maxItems", "format"]);
/** Seçenek listesi: Google boş değeri ("") kabul etmez ve bir tanesi bile BÜTÜN isteği reddettirir. */
const options = (v) => [...new Set((Array.isArray(v) ? v : []).filter((x) => x != null).map((x) => String(x).trim()).filter(Boolean))];
/** JSON şema → Gemini şeması (PC: llm/gemini.py ile aynı). simple: yalnız tür ve açıklama (ayrıntısı reddedilen araç). */
export function geminiSchema(s, simple = false) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return { type: "STRING" };
  const out = {}, notes = [];
  let type = Array.isArray(s.type) ? (s.type.find((t) => t !== "null") || "string") : s.type;
  if (!type) type = s.properties ? "object" : s.items ? "array" : "string";
  type = String(type).toLowerCase();
  for (const [k, v] of Object.entries(s)) {
    if (!SCHEMA_KEYS.has(k)) continue;
    if (k === "properties") out.properties = Object.fromEntries(Object.entries(v || {}).filter(([pk]) => pk).map(([pk, pv]) => [pk, geminiSchema(pv, simple)]));
    else if (k === "items") out.items = geminiSchema(v, simple);
    else if (k === "enum") {
      const vals = options(v);
      if (vals.length && !simple && type === "string") out.enum = vals;
      else if (vals.length) notes.push("Seçenekler: " + vals.join(", "));   // liste yalnız metin türünde olabilir
    } else if (k === "description") { if (v) out.description = String(v); }
    else if (!simple || k === "required") out[k] = v;
  }
  if (notes.length) out.description = [out.description, ...notes].filter(Boolean).join(" ");
  if (type === "object" && !Object.keys(out.properties || {}).length) {
    return { type: "STRING", description: ((s.description || "") + " (JSON metni)").trim() };
  }
  if (type === "array") out.items ||= { type: "STRING" };
  out.type = type.toUpperCase();
  if (out.required) {
    out.required = out.required.filter((r) => r in (out.properties || {}));
    if (!out.required.length) delete out.required;
  }
  return out;
}

// Google'ın geri çevirdiği araçlar: 1 = sade tarifle yeniden dene, 2 = gönderme. Sayfa açık kaldıkça hatırlanır
// (yazılı sohbet ve Canlı Mod ortak kullanır); bir araç yüzünden bütün Jarvis susmasın.
export const REFUSED = new Map();
const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/, MAX_TOOLS = 128;
export function functionDeclarations(tools, simple = false) {
  const seen = new Set(), out = [];
  for (const t of tools) {
    const level = REFUSED.get(t.name) || 0;
    if (level > 1 || seen.has(t.name) || !TOOL_NAME.test(t.name || "")) continue;
    seen.add(t.name);
    const d = { name: t.name, description: t.description || t.name };
    const p = geminiSchema(t.parameters || { type: "object" }, simple || level > 0);
    if (p.type === "OBJECT" && Object.keys(p.properties || {}).length) d.parameters = p;
    out.push(d);
  }
  return out.slice(0, MAX_TOOLS);
}
/** Ret metnindeki "function_declarations[56]…" sıra numaralarından araçları bulur: ilk rette tarifi sadeleşir,
 *  yine reddedilirse çıkarılır. → adları (boşsa ret bir araçtan değildi). */
export function learnRefused(reason, decls) {
  const names = [...new Set([...String(reason || "").matchAll(/function_?declarations\[(\d+)\]/gi)].map((m) => decls[+m[1]]?.name).filter(Boolean))];
  for (const n of names) REFUSED.set(n, (REFUSED.get(n) || 0) + 1);
  if (names.length) console.warn("Gemini araç tarifini reddetti:", names.join(", "), String(reason).slice(0, 300));
  return names;
}

/** Hızlı katmanda düşünme payı (PC: llm/gemini.py ile aynı): 2.x → bütçe, 3.x → düzey. "gemini-flash-latest"
 *  gibi takma adın hangi sürüm olduğu bilinmez: düzey reddedilirse bütçe, o da reddedilirse ayarsız (öğrenilir). */
const THINK_MODE = new Map();   // model → "level" | "budget" | "none"
const THINK_NEXT = { level: "budget", budget: "none" };
export const thinkMode = (model) => THINK_MODE.get(model) || (/^gemini-2\./.test(model) ? "budget" : "level");
export function thinkingFor(model, tier, mode = thinkMode(model)) {
  if ((tier !== "fast" && tier !== "game") || mode === "none") return null;
  return mode === "budget" ? { thinkingBudget: 512 } : { thinkingLevel: "low" };
}

export class GeminiProvider {
  constructor(cfg) { this.cfg = cfg; this.name = cfg.name; this.promptTools = false; }
  get configured() { return !!this.cfg.apiKey; }
  get base() { return (this.cfg.baseURL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, ""); }

  contents(messages, native, model) {
    const msgs = native ? messages : promptTools.flatten(messages);
    const system = [], out = [];
    const needsSig = !/^(gemini-(1|2)|gemma)/.test(model);
    const push = (role, parts) => {
      if (!parts.length) return;
      const last = out[out.length - 1];
      if (last && last.role === role) last.parts.push(...parts); else out.push({ role, parts: [...parts] });
    };
    const img = (i) => ({ inlineData: { mimeType: i.mime || "image/jpeg", data: i.data } });
    for (const m of msgs) {
      if (m.role === "system") { system.push(m.text); continue; }
      if (m.role === "user") {
        const parts = [];
        if (m.text) parts.push({ text: m.text });
        (m.images || []).forEach((i) => parts.push(img(i)));
        push("user", parts.length ? parts : [{ text: "." }]);
      } else if (m.role === "assistant") {
        if (native && m.geminiParts?.length && (!m.geminiModel || m.geminiModel === model)) { push("model", m.geminiParts); continue; }
        const parts = [];
        if (m.text) parts.push({ text: m.text });
        if (native) (m.toolCalls || []).forEach((c, i) => {
          const part = { functionCall: { name: c.name, args: c.args || {}, ...(c.providerId ? { id: c.providerId } : {}) } };
          if (needsSig && i === 0) part.thoughtSignature = "skip_thought_signature_validator";
          parts.push(part);
        });
        push("model", parts.length ? parts : [{ text: "." }]);
      } else if (m.role === "tool") {
        let resp;
        try { const j = JSON.parse(m.text); resp = j && typeof j === "object" && !Array.isArray(j) ? j : { result: j }; } catch { resp = { result: m.text }; }
        const parts = [{ functionResponse: { name: m.toolName || "tool", response: resp, ...(m.toolProviderId ? { id: m.toolProviderId } : {}) } }];
        (m.images || []).forEach((i) => parts.push(img(i)));
        push("user", parts);
      }
    }
    return [out, system.join("\n\n")];
  }

  get freeOnly() { return this.cfg.freeOnly !== false; }
  get pool() { return poolFor(this.name); }

  async modelChain(tier, configured) {
    const p = this.pool;
    if (Date.now() - p.at > 6 * 3600000) {
      try { p.models = await this.listModels(); p.at = Date.now(); } catch { p.at = Date.now() - 6 * 3600000 + 600000; }
    }
    return pool.chain(p, configured, { tier, freeOnly: this.freeOnly });
  }

  /** fn(model) dener; kota/yoğunluk hatasında sıradaki ücretsiz modele geçer. */
  async rotate(tier, configured, fn, { skip = () => false } = {}) {
    const p = this.pool, first = configured;
    let chain = [first], expanded = this.cfg.autoSwitch === false, tried = new Set(), waited = false, silent = 0;
    for (;;) {
      const m = chain.find((x) => !tried.has(x) && !pool.cooling(p, x) && !skip(x));
      if (!m) {
        if (!expanded) { chain = await this.modelChain(tier, configured); expanded = true; continue; }
        const [sm, st] = pool.soonest(p, chain), delay = st - Date.now();
        if (waited || delay > 25000) {
          throw new LLMError(`${this.name}: ücretsiz modellerin kotası şu an dolu (${chain.slice(0, 4).join(", ")}). En erken ${sm} ${new Date(st).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}'de açılıyor.`, { status: 429, provider: this.name, retryAt: st });
        }
        await new Promise((r) => setTimeout(r, Math.max(0, delay)));
        delete p.cool[sm]; tried.delete(sm); waited = true; continue;
      }
      tried.add(m);
      try {
        const r = await fn(m);
        p.used = m;
        p.sw = m === first ? "" : `${first} ${p.cool[first]?.[1] || "dolu"} → ${m}`;
        if (p.sw) r.notice = "Gemini: " + p.sw;
        return r;
      } catch (e) {
        if (e.name === "AbortError" || e.streamed) throw e;
        let info = this.cfg.autoSwitch === false || e.net ? null : classifyError(e.status, e.message);
        if (e.net === "timeout" && this.cfg.autoSwitch !== false && ++silent < 2) info = { kind: "overloaded", until: Date.now() + 60000, why: "yanıt vermedi" };
        if (!info) throw e;
        pool.mark(p, m, info);
      }
    }
  }

  async chat(messages, opts = {}) {
    if (!this.configured) throw new LLMError(`${this.name}: API anahtarı yok`, { provider: this.name });
    const tier = opts.tier || "fast";
    return this.rotate(tier, tier === "smart" ? this.cfg.smart : this.cfg.fast, (m) => this.chatModel(m, messages, opts));
  }

  async chatModel(model, messages, { tools = [], onText, signal, tier = "fast" } = {}) {
    const gemma = isGemma(model);  // Gemma: sistem talimatı ve native araç çağrısı yok
    const native = tools.length > 0 && !this.promptTools && !gemma;
    let [contents, system] = this.contents(messages, native, model);
    if (tools.length && !native) system += "\n" + promptTools.instructions(tools);
    const body = { contents, safetySettings: ["HARASSMENT", "HATE_SPEECH", "SEXUALLY_EXPLICIT", "DANGEROUS_CONTENT"].map((c) => ({ category: "HARM_CATEGORY_" + c, threshold: "BLOCK_ONLY_HIGH" })) };
    if (system && gemma) {
      const head = { text: "[TALİMATLAR]\n" + system + "\n[/TALİMATLAR]" };
      if (contents[0]?.role === "user") contents[0].parts.unshift(head); else contents.unshift({ role: "user", parts: [head] });
    } else if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (native) body.tools = [{ functionDeclarations: functionDeclarations(tools) }];
    // hızlı yanıt: az düşünme (sınırsız düşünme bazen 10-30 sn sürüyordu); desteklemeyen model bir kez öğrenilir
    const think = gemma ? null : thinkingFor(model, tier);
    if (think) body.generationConfig = { thinkingConfig: think };
    const stream = !!onText;
    const flow = native || !tools.length;   // araçsız yanıtta ayıklanacak araç çağrısı yok: metin parça parça iletilir
    const url = `${this.base}/models/${model}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
    const wait = patience(signal, tier === "fast" || tier === "game" ? QUICK_MS : SLOW_MS);
    const post = async () => {
      for (let cut = 0; ; cut++) {   // yanıt başlamadan kopan bağlantı yeniden denenir (mobil ağ, uykudan dönüş)
        wait.poke();
        try { return await fetch(url, { method: "POST", signal: wait.signal, headers: { "Content-Type": "application/json", "x-goog-api-key": this.cfg.apiKey }, body: JSON.stringify(body) }); } catch (e) {
          if (wait.late) throw netError(this.name, null, { timeout: true });
          if (e.name === "AbortError") throw e;
          if (cut >= 2 || globalThis.navigator?.onLine === false) throw netError(this.name, e);
          await new Promise((r) => setTimeout(r, 400 * (cut + 1)));
        }
      }
    };
    try {
      const resp = await this.accepted(post, { model, tier, body, tools, native });
      const chunks = stream ? await this.collect(resp, wait, flow ? onText : null) : [await resp.json()];
      return this.parse(chunks, model, native, flow ? null : onText);
    } finally { wait.done(); }
  }
  /** İsteği gönderir; Google bir aracı ya da düşünme ayarını beğenmezse onu ayıklayıp yeniden gönderir. */
  async accepted(post, { model, tier, body, tools, native }) {
    for (let n = 0; ; n++) {
      const resp = await post();
      if (resp.ok) return resp;
      const t = await resp.text();
      if (resp.status === 400 && native && n < 12 && learnRefused(t, body.tools[0].functionDeclarations).length) {
        body.tools = [{ functionDeclarations: functionDeclarations(tools) }];
      } else if (resp.status === 400 && body.generationConfig && /thinking/i.test(t)) {
        const next = THINK_NEXT[thinkMode(model)] || "none";
        THINK_MODE.set(model, next);
        const th = thinkingFor(model, tier, next);
        if (th) body.generationConfig = { thinkingConfig: th }; else delete body.generationConfig;
      } else throw new LLMError(`${this.name} HTTP ${resp.status}: ${t.slice(0, 400)}`, { status: resp.status, provider: this.name });
    }
  }
  /** Akan yanıtı toplar; onText verilirse metni parça parça iletir. */
  async collect(resp, wait, onText) {
    const chunks = [];
    try {
      for await (const ev of sse(resp)) {
        wait.poke();
        let j; try { j = JSON.parse(ev); } catch { continue; }
        chunks.push(j);
        if (onText) for (const p of j.candidates?.[0]?.content?.parts || []) if (p.text && !p.thought) onText(p.text);
      }
    } catch (e) {
      if (e.name === "AbortError" && !wait.late) { if (chunks.length) e.streamed = true; throw e; }
      throw netError(this.name, e, { streamed: chunks.length > 0, timeout: wait.late });
    }
    return chunks;
  }

  parse(chunks, model, native, onText) {
    const parts = [];
    for (const c of chunks) for (const p of c.candidates?.[0]?.content?.parts || []) {
      const last = parts[parts.length - 1];
      if (p.text != null && !p.thought && !p.thoughtSignature && last && last.text != null && !last.thought && !last.thoughtSignature) last.text += p.text;
      else parts.push({ ...p });
    }
    let text = "", calls = [];
    for (const p of parts) {
      if (p.thought) continue;
      if (p.text) text += p.text;
      if (p.functionCall) calls.push({ id: uid(), name: p.functionCall.name, args: p.functionCall.args || {}, providerId: p.functionCall.id });
    }
    if (!native) { const [v, c] = promptTools.parse(text); text = v; calls = c; if (v && onText) onText(v); }
    const finish = chunks[chunks.length - 1]?.candidates?.[0]?.finishReason;
    if (!text && !calls.length && finish && finish !== "STOP") text = `(Yanıt engellendi: ${finish})`;
    return { text: text.trim(), toolCalls: calls, geminiParts: native ? parts : null, geminiModel: model, provider: this.name, model };
  }

  /** Google Arama / URL bağlamı ile tek seferlik yanıt (web_search, read_url araçları için). */
  async grounded(prompt, { tool = "google_search", signal } = {}) {
    const body = { contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ [tool]: {} }] };
    const j = await this.rotate("fast", this.cfg.fast, async (model) => {
      const resp = await fetch(`${this.base}/models/${model}:generateContent`, { method: "POST", signal, headers: { "Content-Type": "application/json", "x-goog-api-key": this.cfg.apiKey }, body: JSON.stringify(body) });
      if (!resp.ok) throw new LLMError(`${this.name} HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`, { status: resp.status });
      return resp.json();
    }, { skip: isGemma });
    const cand = j.candidates?.[0] || {};
    const text = (cand.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("");
    const sources = (cand.groundingMetadata?.groundingChunks || []).map((c) => c.web).filter(Boolean).map((w) => `- ${w.title || ""} ${w.uri || ""}`);
    return text + (sources.length ? "\n\nKaynaklar:\n" + [...new Set(sources)].slice(0, 8).join("\n") : "");
  }

  /** Google Haritalar ile temellendirilmiş yanıt (yakındaki yerler). Desteklemeyen modelde sıradakine geçer. */
  async mapsGrounded(prompt, { lat, lng, signal } = {}) {
    const body = { contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ googleMaps: {} }],
      toolConfig: { retrievalConfig: { latLng: { latitude: lat, longitude: lng }, languageCode: "tr" } } };
    const models = [...new Set([this.cfg.fast, "gemini-flash-latest", "gemini-2.5-flash", "gemini-pro-latest", "gemini-2.5-pro", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"].filter((m) => m && !isGemma(m)))];
    let last = null;
    for (const model of models) {
      try {
        const r = await fetch(`${this.base}/models/${model}:generateContent`, { method: "POST", signal, headers: { "Content-Type": "application/json", "x-goog-api-key": this.cfg.apiKey }, body: JSON.stringify(body) });
        if (!r.ok) { last = new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`); continue; }
        const j = await r.json();
        const cand = j.candidates?.[0] || {};
        const text = (cand.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join("");
        const gm = cand.groundingMetadata || {};
        const chunks = (gm.groundingChunks || []).map((c) => c.maps).filter(Boolean);
        if (!text) { last = new Error("boş yanıt"); continue; }
        return { text, chunks, model, widget: gm.googleMapsWidgetContextToken || "" };
      } catch (e) { if (e.name === "AbortError") throw e; last = e; }
    }
    throw last || new Error("Google Haritalar desteği olan model bulunamadı");
  }

  /** Seslendirme (PC'siz modda reklam anlatımı için): Gemini TTS → WAV adresi; olmazsa null. */
  async tts(text, { voice = "Charon", signal } = {}) {
    if (!this.configured || !text?.trim()) return null;
    const body = { contents: [{ role: "user", parts: [{ text: "Sinematik, etkileyici bir reklam sesiyle oku: " + text }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } };
    for (const model of ["gemini-2.5-flash-preview-tts", "gemini-2.5-flash-tts"]) {
      try {
        const r = await fetch(`${this.base}/models/${model}:generateContent`, { method: "POST", signal, headers: { "Content-Type": "application/json", "x-goog-api-key": this.cfg.apiKey }, body: JSON.stringify(body) });
        if (!r.ok) continue;
        const part = ((await r.json()).candidates?.[0]?.content?.parts || []).find((p) => p.inlineData);
        if (!part) continue;
        const rate = +(/rate=(\d+)/.exec(part.inlineData.mimeType || "")?.[1] || 24000);
        const pcm = Uint8Array.from(atob(part.inlineData.data), (c) => c.charCodeAt(0));
        const head = new DataView(new ArrayBuffer(44));
        const str = (o, t) => [...t].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
        str(0, "RIFF"); head.setUint32(4, 36 + pcm.length, true); str(8, "WAVEfmt ");
        head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, rate, true);
        head.setUint32(28, rate * 2, true); head.setUint16(32, 2, true); head.setUint16(34, 16, true);
        str(36, "data"); head.setUint32(40, pcm.length, true);
        return URL.createObjectURL(new Blob([head.buffer, pcm], { type: "audio/wav" }));
      } catch { /* sonraki model */ }
    }
    return null;
  }

  async listModels() {
    const out = [];
    let token = "";
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${this.base}/models?pageSize=200${token ? "&pageToken=" + encodeURIComponent(token) : ""}`, { headers: { "x-goog-api-key": this.cfg.apiKey } });
      if (!r.ok) throw new LLMError(`${this.name} HTTP ${r.status}`, { status: r.status });
      const j = await r.json();
      out.push(...(j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace("models/", "")));
      token = j.nextPageToken || "";
      if (!token) break;
    }
    return [...new Set(out)].sort();
  }
}

// ------------------------------------------------------------ OpenAI uyumlu
export class OpenAIProvider {
  constructor(cfg) { this.cfg = cfg; this.name = cfg.name; this.promptTools = false; }
  get base() { return String(this.cfg.baseURL || "").replace(/\/$/, ""); }
  get configured() { return !!this.base && (!!this.cfg.apiKey || /localhost|127\.0\.0\.1|192\.168\.|\.local\b|^http:\/\/10\./.test(this.base)); }

  convert(messages, native) {
    const msgs = native ? messages : promptTools.flatten(messages);
    const out = [];
    let pending = [];
    // PDF: OpenAI uyumlu uçlar resim alanında kabul etmez → modele not
    const imgParts = (imgs) => imgs.map((i) => String(i.mime || "image/jpeg").startsWith("image/")
      ? { type: "image_url", image_url: { url: `data:${i.mime || "image/jpeg"};base64,${i.data}` } }
      : { type: "text", text: "(Kullanıcı bir PDF ekledi ama bu yapay zekâ sağlayıcısı PDF okuyamıyor: PDF için Gemini'yi seçmesini ya da metni yapıştırmasını söyle.)" });
    const flush = () => { if (pending.length) { out.push({ role: "user", content: [{ type: "text", text: "Araç sonucundaki görüntü:" }, ...imgParts(pending)] }); pending = []; } };
    for (const m of msgs) {
      if (m.role !== "tool") flush();
      if (m.role === "system") out.push({ role: "system", content: m.text });
      else if (m.role === "user") out.push({ role: "user", content: m.images?.length ? [{ type: "text", text: m.text || "." }, ...imgParts(m.images)] : m.text });
      else if (m.role === "assistant") {
        const o = { role: "assistant", content: m.text || "" };
        if (native && m.toolCalls?.length) o.tool_calls = m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args || {}) } }));
        out.push(o);
      } else if (m.role === "tool") { out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.text }); pending.push(...(m.images || [])); }
    }
    flush();
    return out;
  }

  async chat(messages, opts = {}) {
    try { return await this.once(messages, opts); } catch (e) {
      if (e.toolsUnsupported && !this.promptTools) { this.promptTools = true; return this.once(messages, opts); }
      throw e;
    }
  }

  async once(messages, { tools = [], tier = "fast", onText, signal } = {}) {
    const model = tier === "smart" ? this.cfg.smart : this.cfg.fast;
    const native = tools.length > 0 && !this.promptTools;
    const msgs = this.convert(messages, native);
    if (tools.length && !native) {
      const ins = promptTools.instructions(tools);
      if (msgs[0]?.role === "system") msgs[0].content += "\n" + ins; else msgs.unshift({ role: "system", content: ins });
    }
    const body = { model, messages: msgs, temperature: 0.4 };
    if (native) { body.tools = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })); body.tool_choice = "auto"; }
    if (onText) body.stream = true;
    const headers = { "Content-Type": "application/json" };
    if (this.cfg.apiKey) headers.Authorization = "Bearer " + this.cfg.apiKey;
    let resp;
    try { resp = await fetch(this.base + "/chat/completions", { method: "POST", headers, body: JSON.stringify(body), signal }); } catch (e) {
      if (e.name === "AbortError") throw e;
      throw netError(this.name, e, { url: this.base });
    }
    if (!resp.ok) {
      const t = await resp.text();
      const unsup = [400, 404, 422].includes(resp.status) && /tool|function/i.test(t);
      throw new LLMError(`${this.name} HTTP ${resp.status}: ${t.slice(0, 400)}`, { status: resp.status, toolsUnsupported: unsup, provider: this.name });
    }
    let text = "", usedModel = model;
    const calls = {};
    if (onText) {
      for await (const ev of sse(resp)) {
        if (ev === "[DONE]") break;
        let j; try { j = JSON.parse(ev); } catch { continue; }
        if (j.model) usedModel = j.model;
        const d = j.choices?.[0]?.delta;
        if (!d) continue;
        if (d.content) { text += d.content; if (native) onText(d.content); }
        for (const tc of d.tool_calls || []) {
          const c = calls[tc.index ?? 0] ||= { id: "", name: "", args: "" };
          if (tc.id) c.id = tc.id;
          if (tc.function?.name) c.name += tc.function.name;
          if (tc.function?.arguments) c.args += tc.function.arguments;
        }
      }
    } else {
      const j = await resp.json();
      usedModel = j.model || model;
      const m = j.choices?.[0]?.message || {};
      text = m.content || "";
      (m.tool_calls || []).forEach((tc, i) => (calls[i] = { id: tc.id, name: tc.function?.name || "", args: tc.function?.arguments || "{}" }));
    }
    let toolCalls = Object.keys(calls).sort((a, b) => a - b).map((k) => calls[k]).filter((c) => c.name).map((c) => {
      let args = {}; try { args = JSON.parse(c.args || "{}"); } catch { args = {}; }
      return { id: c.id || uid(), name: c.name, args };
    });
    if (!native) { const [v, c] = promptTools.parse(text); text = v; toolCalls = c; if (v && onText) onText(v); }
    return { text: text.trim(), toolCalls, provider: this.name, model: usedModel };
  }

  async listModels() {
    const headers = this.cfg.apiKey ? { Authorization: "Bearer " + this.cfg.apiKey } : {};
    const j = await (await fetch(this.base + "/models", { headers })).json();
    return (j.data || []).map((m) => m.id).sort();
  }
}

// -------------------------------------------------------------- yönlendirici
export class Router {
  constructor(providerCfgs) { this.reload(providerCfgs); this.cool = {}; this.last = ""; this.lastModel = ""; }
  reload(cfgs) { this.providers = cfgs.filter((c) => c.enabled).map((c) => (c.kind === "gemini" ? new GeminiProvider(c) : new OpenAIProvider(c))); }
  get available() { return this.providers.filter((p) => p.configured); }
  get gemini() { return this.available.find((p) => p instanceof GeminiProvider); }
  async chat(messages, opts = {}) {
    const now = Date.now();
    const order = [...this.available].sort((a, b) => {
      const ca = (this.cool[a.name] || 0) > now, cb = (this.cool[b.name] || 0) > now;
      if (ca !== cb) return ca ? 1 : -1;
      return (b.name === this.last) - (a.name === this.last);
    });
    if (!order.length) throw new LLMError("Hiçbir yapay zekâ sağlayıcısı ayarlı değil. Ayarlar'dan Gemini (ücretsiz), Abacus veya FreeLLMAPI anahtarı girin.");
    const errors = [];
    for (const p of order) {
      let streamed = false;
      const onText = opts.onText ? (t) => { streamed = true; opts.onText(t); } : undefined;
      try {
        const r = await p.chat(messages, { ...opts, onText });
        this.last = p.name; this.lastModel = r.model; delete this.cool[p.name];
        if (r.notice) this.onNotice?.(r.notice);
        return r;
      } catch (e) {
        if (e.name === "AbortError") throw e;
        this.cool[p.name] = e.retryAt ? Math.min(e.retryAt, Date.now() + 900000) : Date.now() + (e.status === 429 ? 45000 : [401, 403].includes(e.status) ? 600000 : 10000);
        if (e.net === "connect") this.cool[p.name] = Date.now() + (globalThis.navigator?.onLine === false ? 5000 : 30000);
        e.provider ||= p.name; errors.push(e);
        if (streamed) throw e;
      }
    }
    throw new LLMError("Tüm sağlayıcılar başarısız:\n" + errors.map((e) => `${e.provider}: ${e.message}`).join("\n"), { say: allFailed(errors) });
  }
}
