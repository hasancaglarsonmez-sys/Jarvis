// Veri aktarımı ve yedek: PC ⇄ telefon/iPad ve yedek dosyası (kurulumda verileri taşımak için).
// PC eşi: jarvis/agent/transfer.py — paket biçimi aynı.
import { memory, pcCache, fs, saveSettings, profileOf, applyProfile, profileEmpty, histKey } from "./store.js";

export const KIND = "jarvis-backup";
const VOICES = ["cartesia", "fish"];     // ses hesapları: anahtar + seçili (klon) ses
const PROJECT_LIMIT = 4 * 1024 * 1024;   // yedek dosyasına en çok 4 MB proje

/** Bu cihazın paketi. keys: API anahtarları da; projects: Projeler'deki dosyalar da; pcCopy: telefonda saklanan
 *  PC konuşmaları da (yeni telefona geçerken PC'ye bağlanmadan da gelsin; yalnızca dosya yedeğinde). */
export async function exportBundle(settings, { keys = false, projects = false, pcCopy = false } = {}) {
  const out = {
    kind: KIND, version: 1, from: "phone", created: Date.now(),
    history: memory.history(),
    facts: memory.facts().map((f) => ({ text: f.text, t: f.t || 0 })),
    profile: profileOf(settings),
  };
  if (pcCopy) out.pc = { history: pcCache.history(), facts: pcCache.facts() };
  if (keys) {
    out.keys = (settings.providers || []).filter((p) => p.apiKey).map((p) => ({ name: p.name, api_key: p.apiKey, base_url: p.baseURL || "" }));
    out.voices = VOICES.filter((e) => settings.voice?.[e]?.apiKey).map((e) => { const v = settings.voice[e]; return { engine: e, api_key: v.apiKey, voice_id: v.voiceId || "", voice_name: v.voiceName || "", model: v.model || "", speed: v.speed || 1 }; });
  }
  if (projects) {
    let size = 0;
    out.projects = [];
    for (const f of await fs.list("")) {
      const c = String(f.content ?? "");
      if (size + c.length > PROJECT_LIMIT) break;
      size += c.length; out.projects.push({ path: f.path, content: c });
    }
  }
  return out;
}

/** Paketi bu cihaza katar. PC'den gelen sohbet PC konuşmaları olarak saklanır; aynı mesaj/bilgi iki kez
 *  yazılmaz. Ev/kişilik bilgisi burada boşsa alınır; API anahtarı yalnızca burada boşsa yazılır. */
export async function importBundle(settings, data, { replaceProfile = false } = {}) {
  if (!data || data.kind !== KIND) throw new Error("Bu bir Jarvis yedek dosyası değil.");
  const res = { history: 0, facts: 0, profile: false, keys: [], projects: 0 };
  const hist = (data.history || []).filter((h) => h && (h.role === "user" || h.role === "assistant") && String(h.text || "").trim());
  const facts = (data.facts || []).map((f) => ({ id: f?.id, text: String(typeof f === "string" ? f : f?.text || "").trim().slice(0, 500) })).filter((f) => f.text);
  if (data.from === "pc") {
    // PC'nin sohbeti ve hafızası "PC konuşmaları" olarak saklanır (PC kapalıyken de bağlamda ve aramada)
    const seen = new Set(pcCache.history().map((h) => histKey(h) + "|" + (h.t || 0)));
    res.history = pcCache.mergeHistory(hist).filter((h) => !seen.has(histKey(h) + "|" + (h.t || 0))).length;
    const have = pcCache.facts(), known = new Set(have.map((f) => f.text));
    const add = facts.filter((f) => !known.has(f.text) && known.add(f.text));
    if (add.length) pcCache.setFacts([...have, ...add]);
    res.facts = add.length;
  } else {
    res.history = memory.importHistory(hist);
    const known = new Set(memory.facts().map((f) => f.text));
    for (const f of facts) if (!known.has(f.text)) { memory.add(f.text); known.add(f.text); res.facts++; }
    if (data.pc) {   // eski telefonda saklanan PC konuşmaları
      const r2 = await importBundle(settings, { kind: KIND, from: "pc", history: data.pc.history || [], facts: data.pc.facts || [] });
      res.history += r2.history; res.facts += r2.facts;
    }
  }
  if (data.profile && (replaceProfile || profileEmpty(profileOf(settings)))) { applyProfile(settings, data.profile); res.profile = true; }
  for (const k of data.keys || []) {
    const p = (settings.providers || []).find((x) => x.name === k?.name);
    if (p && !p.apiKey && String(k.api_key || "").trim()) {
      p.apiKey = String(k.api_key).trim(); p.enabled = true;
      if (p.kind === "openai" && !p.baseURL && /^https:\/\//.test(k.base_url || "")) p.baseURL = k.base_url;
      res.keys.push(p.name);
    }
  }
  for (const x of data.voices || []) {
    const v = VOICES.includes(x?.engine) ? settings.voice?.[x.engine] : null;
    if (!v || v.apiKey || !String(x.api_key || "").trim()) continue;
    Object.assign(v, { apiKey: String(x.api_key).trim(), voiceId: String(x.voice_id || ""), voiceName: String(x.voice_name || ""), speed: +x.speed || 1, ...(x.model ? { model: String(x.model) } : {}) });
    res.keys.push(x.engine);
  }
  for (const f of data.projects || []) {
    if (!f?.path || (await fs.read(f.path)) !== null) continue;   // var olan dosyanın üzerine yazmaz
    await fs.write(f.path, f.content ?? ""); res.projects++;
  }
  if (res.profile || res.keys.length) saveSettings(settings);
  return res;
}

export function summary(r) {
  const parts = [];
  if (r.history) parts.push(`${r.history} mesaj`);
  if (r.facts) parts.push(`${r.facts} hafıza bilgisi`);
  if (r.profile) parts.push("kişilik ve ev bilgileri");
  if (r.keys?.length) parts.push(`API anahtarı (${r.keys.join(", ")})`);
  if (r.projects) parts.push(`${r.projects} proje dosyası`);
  return parts.length ? parts.join(", ") + " aktarıldı." : "Yeni bir şey yoktu; her şey zaten aktarılmış.";
}

/** Dosyayı kullanıcıya verir: iPhone'da Paylaş menüsü (Dosyalar'a kaydet, AirDrop…), yoksa indirme. */
export async function saveFile(name, text) {
  const file = new File([text], name, { type: "application/json" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return "share"; } catch (e) { if (e.name === "AbortError") return "cancel"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return "download";
}

/** Dosya seçtirir ve JSON olarak okur. */
export function pickFile() {
  return new Promise((resolve, reject) => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "application/json,.json";
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return resolve(null);
      try { resolve(JSON.parse(await f.text())); } catch { reject(new Error("Dosya okunamadı: geçerli bir Jarvis yedeği değil.")); }
    };
    inp.click();
  });
}

export const backupName = (from) => `jarvis-yedek-${from}-${new Date().toISOString().slice(0, 10)}.json`;
