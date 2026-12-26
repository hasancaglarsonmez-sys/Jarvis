// Telefondaki Jarvis'in sesini yönetmek: "Cartesia'ya geç", "klon sesimi kullan", "daha yavaş konuş"…
// voice_control aracı, sesli kısa komutlar ve ayarlar buradan geçer. PC eşi: jarvis/voice/control.py (aynı sözler).
import { LABELS, liveEngine, makeEngine, ready, VoiceError } from "./voices.js";

const ALIASES = { cartesia: ["cartesia", "kartezya", "cartezia", "kartesya", "cartasia"], fish: ["fish", "fiş odyo", "fiş audio", "fişodyo"], edge: ["edge", "microsoft", "ahmet", "emel", "mikrosoft"], device: ["cihaz", "device", "siri", "telefon"], pc: ["pc", "bilgisayar"], sapi: ["sapi", "windows", "vindovs"], model: ["model", "gemini", "kendi"] };
const PAID = ["cartesia", "fish"], STEP = 0.1;
const fold = (s) => String(s || "").replace(/İ/g, "i").toLowerCase().replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]+/g, " ").trim();
// "klon", "klon sesim", "klonladığım ses", "kendi sesim": ad değil, "klonlarımdan biri" demektir
const OWN_ONLY = /^(?:benim |kendi |su |o )?(?:(?:klon(?:ladigim|lanmis|lanan)?|kopya)(?: ses\w*)?|(?:benim|kendi) ses\w*)$/;
const num = (v) => String(v).replace(".", ",");

export function engineId(name) {
  const n = String(name || "").toLocaleLowerCase("tr").replace(/i̇/g, "i").trim();
  if (!n) return "";
  if (LABELS[n]) return n;
  return Object.keys(ALIASES).find((k) => ALIASES[k].some((a) => n.includes(a))) || "";
}

/** Söylenen ada en uygun ses ("klonum" ↔ "Benim klonum"); sıra da olur ("2.", "ikinci"). */
export function pick(rows, name) {
  const want = fold(name); if (!want) return null;
  const exact = rows.find((r) => r.id === String(name).trim() || fold(r.name) === want); if (exact) return exact;
  const m = /^(?:(\d{1,2})|(birinci|ikinci|ucuncu|dorduncu|besinci))(?: (?:ses|klon))?$/.exec(want);
  if (m) return rows[(+m[1] || { birinci: 1, ikinci: 2, ucuncu: 3, dorduncu: 4, besinci: 5 }[m[2]]) - 1] || null;
  const words = want.split(" ").filter((w) => w.length > 1 && !["ses", "sesi", "sesini", "sesim", "olan"].includes(w));
  const score = (r) => { const have = fold(r.name).split(" "); return words.length ? words.reduce((s, w) => s + (have.includes(w) ? 1 : have.some((x) => x.length > 2 && (x.startsWith(w) || w.startsWith(x))) ? 0.75 : 0), 0) / words.length : 0; };
  let best = null, top = 0; for (const r of rows) { const s = score(r); if (s > top) { top = s; best = r; } }
  return top >= 0.6 ? best : null;
}
const names = (rows, n = 8) => rows.slice(0, n).map((r) => `“${r.name}”`).join(", ") + (rows.length > n ? ` ve ${rows.length - n} ses daha` : "");

/** Bu cihazda konuşan ses: { engine, voice, speed }. */
export function current(v, pc = null) {
  const e = v.engine || "auto", id = e === "auto" ? PAID.find((n) => ready(v, n)) || (pc ? "pc" : "device") : e;
  if (PAID.includes(id)) return { engine: id, voice: v[id].voiceName || v[id].voiceId || "", speed: v[id].speed || 1 };
  return { engine: id, voice: id === "pc" ? [LABELS[pc?.engine], pc?.voice].filter(Boolean).join(" · ") : "", speed: v.rate || 1 };
}

/**
 * Bir ses işini yapar → { ok, text, rows }. Değişiklik s (cihaz ayarları) içine yazılır, save() çağrılır.
 * d: { s, save(), pc: PCBackend|null, pcVoice: /api/voice/config|null }
 */
export async function run(d, action, { engine = "", voice = "", speed = null, where = "" } = {}) {
  const { s, save } = d, v = s.voice, pc = d.pc || null, info = d.pcVoice || null, id = engineId(engine);
  const out = (ok, text, rows = null) => ({ ok, text, rows }), done = (text) => { save(); return out(true, text); };
  const pcHas = (n) => !!info?.engines?.some((e) => e.id === n && e.ready), keyed = (n) => !!v[n]?.apiKey || !!info?.engines?.some((e) => e.id === n && e.key);
  /** Listeyi veren motor: anahtar bu cihazda varsa doğrudan, yoksa PC üzerinden. */
  const list = (n, o) => (PAID.includes(n) && v[n]?.apiKey ? makeEngine(n, v) : pc ? makeEngine("pc:" + n, v, pc) : null)?.voices(o) || Promise.resolve([]);
  const use = (n, r) => {
    if (r && PAID.includes(n)) Object.assign(v[n], { voiceId: r.id, voiceName: r.name });
    v.engine = n; if (PAID.includes(n)) s.live.voiceEngine = "auto"; else if (where === "live") s.live.voiceEngine = n;
    save();
    // anahtar yalnız PC'deyse seçilen ses PC'de de seçilir: telefon onu PC'den alır
    if (r && PAID.includes(n) && !v[n].apiKey) return pc.api("/api/voice/control", { method: "POST", body: { action: "use", engine: n, voice: r.id } });
  };
  const wrap = async (n, r) => { try { await use(n, r); } catch (e) { return out(false, "PC'deki ses değiştirilemedi: " + (e.message || e)); } return out(true, `Artık ${LABELS[n]} · “${r.name}” sesiyle konuşuyorum.`); };
  if (engine && !id) return out(false, `“${engine}” adında bir ses motoru yok. Seçenekler: Cartesia, Fish Audio, PC'deki ses, cihazın sesi.`);

  if (action === "status") {
    const c = current(v, info), l = liveEngine(v, s.live.voiceEngine || "auto", pcSide(info)), on = [...PAID.filter((n) => ready(v, n) || pcHas(n)), ...(pc ? ["pc"] : []), "device"].map((n) => LABELS[n]);
    return out(true, `Şu an ${LABELS[c.engine]}${c.voice ? " · " + c.voice : ""} sesiyle konuşuyorum (hız ${num(c.speed)}). Canlı Mod'da konuşan: ${l ? LABELS[l.split(":")[1] || l] : "modelin kendi sesi"}. Hazır motorlar: ${on.join(", ")}. Tını: ${v.timbre || "jarvis"}.`);
  }
  if (action === "list") {
    const targets = id && id !== "model" ? [id] : PAID.filter(keyed), rows = [], bad = [];
    for (const n of targets.length ? targets : pc ? ["edge"] : []) {
      try { rows.push(...await list(n, { own: PAID.includes(n) && !voice, q: n === "edge" ? "" : voice, lang: n === "edge" ? "tr" : "" })); } catch (e) { bad.push(e.message); }
    }
    if (!rows.length) return out(false, `Ses listelenemedi: ${bad.join("; ") || (targets.length ? "hesabınızda klon ses görünmüyor; bir arama sözü verirseniz ses kitaplığında ararım" : "Ayarlar → Ses bölümünden Cartesia ya da Fish Audio anahtarını girin")}.`);
    const own = rows.filter((r) => r.own);
    return out(true, (own.length ? `${own.length} klon sesiniz var: ${names(own)}` : `${rows.length} ses buldum: ${names(rows)}`) + ". Hangisiyle konuşayım?", rows);
  }
  if (action === "speed") {
    const c = current(v, info), word = String(speed ?? voice).trim().toLowerCase().replace(",", ".").replace("%", "");
    let x = ["faster", "hızlı", "+"].includes(word) ? c.speed + STEP : ["slower", "yavaş", "-"].includes(word) ? c.speed - STEP : ["", "normal"].includes(word) ? 1 : Number(word);
    if (!Number.isFinite(x)) return out(false, "Hız için bir sayı (0,6–1,5) ya da daha hızlı / daha yavaş söyleyin.");
    if (x > 5) x /= 100;
    if (["pc", "edge", "sapi"].includes(c.engine) && pc) {   // PC'nin sesi: hızı da PC ayarlar
      try { const r = await pc.api("/api/voice/control", { method: "POST", body: { action: "speed", speed: word || "normal" } }); return out(r.ok, r.text); } catch (e) { return out(false, "PC'deki hız değiştirilemedi: " + (e.message || e)); }
    }
    const [lo, hi] = c.engine === "fish" ? [0.5, 2] : [0.6, 1.5]; x = Math.round(Math.max(lo, Math.min(hi, x)) * 100) / 100;
    if (PAID.includes(c.engine)) v[c.engine].speed = x; else v.rate = x;
    return done(`Konuşma hızım artık ${num(x)}.`);
  }
  if (action === "timbre") {
    const w = fold(voice || speed || ""); v.timbre = /kapa|yok|off|sade|dogal/.test(w) ? "kapalı" : w.includes("oda") ? "oda" : "jarvis";
    return done({ jarvis: "J.A.R.V.I.S. tınısı açık.", oda: "Hafif oda yansıması açık.", "kapalı": "Tını kapandı; ses işlenmeden çıkıyor." }[v.timbre]);
  }
  if (action !== "use") return out(false, "Bilinmeyen ses işi.");

  // ---- motor / ses seçimi
  if (id === "model" || (where === "live" && !voice && (!id || ready(v, id) || pcHas(id)))) {
    s.live.voiceEngine = id || "auto";
    return done(id === "model" ? "Canlı Mod'da modelin kendi sesiyle konuşacağım." : id ? `Canlı Mod'da ${LABELS[id]} sesiyle konuşacağım.` : "Canlı Mod'da seçili sesle konuşacağım.");
  }
  if (voice) {
    const anon = OWN_ONLY.test(fold(voice)), paid = PAID.filter(keyed).sort((a, b) => (a !== v.engine) - (b !== v.engine)), mine = [], bad = [];
    const order = id ? [id] : paid;
    for (const n of order) if (PAID.includes(n)) { try { mine.push(...(await list(n, { own: true })).filter((r) => r.own)); } catch (e) { bad.push(e.message); } }
    let hit = null;
    if (anon) {
      const known = mine.find((r) => r.id === v[r.engine].voiceId || r.id === info?.engines?.find((e) => e.id === r.engine)?.voice); hit = known || (mine.length === 1 ? mine[0] : null);
      if (!hit && mine.length) return out(false, `${mine.length} klon sesiniz var: ${names(mine)}. Hangisini kullanayım?`, mine);
    } else {
      hit = pick(mine, voice);
      for (const n of hit ? [] : order.filter((x) => PAID.includes(x))) { try { hit = pick(await list(n, { q: voice }), voice); } catch (e) { bad.push(e.message); } if (hit) break; }
    }
    if (hit) return wrap(hit.engine, hit);
    if (bad.length) return out(false, `Ses seçilemedi: ${[...new Set(bad)].join("; ")}.`);
    if (anon) return out(false, paid.length ? "Hesabınızda klon ses bulamadım." : "Klon sesler için Ayarlar → Ses bölümünden Cartesia ya da Fish Audio anahtarını girin.");
    return out(false, `“${voice}” adında bir ses bulamadım.`);
  }
  if (!id) return out(false, "Hangi sesi kullanayım? Örneğin: Cartesia, Fish Audio, cihazın sesi ya da bir ses adı.");
  if (PAID.includes(id)) {
    if (!keyed(id)) return out(false, `${LABELS[id]} için önce Ayarlar → Ses bölümünden API anahtarını girin.`);
    if (!v[id].voiceId && !pcHas(id)) {
      let mine; try { mine = await list(id, { own: true }); } catch (e) { return out(false, `${LABELS[id]} açılamadı: ${e instanceof VoiceError ? e.message : "hesaba ulaşılamadı"}.`); }
      if (mine.length === 1) return wrap(id, mine[0]);
      if (mine.length) return out(false, `${LABELS[id]} hesabınızda ${mine.length} ses var: ${names(mine)}. Hangisini kullanayım?`, mine);
      if (id === "cartesia") return out(false, "Cartesia'da kendi sesiniz görünmüyor; Ayarlar → Ses bölümünden bir ses seçin.");
    }
  } else if (id !== "device" && id !== "auto" && !pc) {
    use("device"); return out(true, `${LABELS[id]} PC'ye bağlıyken kullanılabilir; şimdilik cihazın kendi sesiyle konuşuyorum.`);
  }
  await use(id); const c = current(v, info);
  return out(true, `Artık ${LABELS[id]}${c.voice && PAID.includes(id) ? ` · “${c.voice}”` : ""} sesiyle konuşuyorum.`);
}

/** /api/voice/config yanıtı → motor seçiminin beklediği biçim ({ ready:[…], engine }). */
export const pcSide = (info) => (info ? { engine: info.engine, ready: (info.engines || []).filter((e) => e.ready).map((e) => e.id) } : null);

/** Ses listesinin "SESLER" paneli (PC'deki voice_tools ile aynı görünüm). */
export const voicesPanel = (rows) => ({ id: "sesler", kind: "list", title: "SESLER", items: rows.slice(0, 24).map((r) => ({ label: r.name, note: [LABELS[r.engine], r.own ? "klon" : "", r.lang].filter(Boolean).join(" · "), status: r.own ? "active" : "pending" })), note: "“… sesine geç” demeniz yeter." });
