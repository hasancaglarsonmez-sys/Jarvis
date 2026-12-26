// Ayarlar → "Jarvis'in sesi": motor, anahtar, klon sesler (dinle/seç), hız, tını ve Canlı Mod'da konuşan ses.
// PC penceresi ve telefon aynı bölümü kullanır; yalnızca ayar yolları ve işi yapan taraf değişir.
import { CARTESIA_MODELS, FISH_MODELS, LABELS } from "./voices.js";

const PAID = {
  cartesia: { models: CARTESIA_MODELS, speed: [0.6, 1.5], url: "play.cartesia.ai/keys", hint: "Klonladığınız sesler burada çıkar; en hızlı konuşan motor." },
  fish: { models: FISH_MODELS, speed: [0.5, 2], url: "fish.audio/app/api-keys", hint: "Hesabınızdaki sesler ve topluluk sesleri." },
};
const LANG = { tr: "Türkçe", en: "İngilizce", de: "Almanca", fr: "Fransızca", es: "İspanyolca", it: "İtalyanca", ja: "Japonca", zh: "Çince", ko: "Korece" };
const SEX = { male: "erkek", female: "kadın" };
const langName = (l) => LANG[String(l || "").toLowerCase().split(/[-_]/)[0]] || l || "";

/**
 * Bölümün HTML'i. host: PC ayarları (yollar voice.cartesia.api_key…), değilse cihaz ayarları (voice.cartesia.apiKey…).
 * h: ui.js'in alan yardımcıları { fld, txt, chk, sel, esc } · pc: telefonda PC bağlı mı
 */
export function voiceFields(host, s, h, { pc = false } = {}) {
  const { fld, txt, sel, esc } = h, v = s.voice, K = host ? { key: "api_key", id: "voice_id", name: "voice_name" } : { key: "apiKey", id: "voiceId", name: "voiceName" };
  const keyed = (n) => (host ? !!v[n]?.api_key_set || !!v[n]?.api_key : !!v[n]?.apiKey);
  const card = (n) => {
    const p = PAID[n], c = v[n] || {}, on = keyed(n);
    return `<div class="card voice-card" data-voice-card="${n}"><div class="prov-head"><b>${LABELS[n]}</b><span class="badge ${on ? "on" : ""}">${on ? "anahtar var" : "anahtar yok"}</span></div>
      <div class="muted">${p.hint} Anahtar: <a href="https://${p.url}" target="_blank" rel="noopener">${p.url}</a> — kullanım kendi hesabınızın kredisinden düşer.</div>
      ${fld("API anahtarı", txt(`voice.${n}.${K.key}`, host ? "" : c.apiKey, "password", host ? c.api_key || "anahtarı yapıştırın" : "anahtarı yapıştırın"))}
      ${fld("Seçili ses", `<b class="voice-now" data-voice-now="${n}">${esc(c[K.name] || c[K.id] || "seçilmedi")}</b>`)}
      <input type="hidden" data-path="voice.${n}.${K.name}" value="${esc(c[K.name] || "")}">
      <div class="prov-actions voice-find"><button type="button" data-voices="${n}" data-own="1">Klon seslerim</button><input data-voice-q="${n}" placeholder="kitaplıkta ara (ör. Emre)" aria-label="${LABELS[n]} kitaplığında ses ara" autocomplete="off"><button type="button" data-voices="${n}">Ara</button></div>
      <div class="voice-list" data-voice-list="${n}"></div>
      <details class="more"><summary>Hız ve ince ayar</summary>
        ${fld("Hız", `<input type="range" data-voice-speed="${n}" data-path="voice.${n}.speed" min="${p.speed[0]}" max="${p.speed[1]}" step="0.05" value="${c.speed || 1}" style="width:140px"> <span>${String(c.speed || 1).replace(".", ",")}</span>`)}
        ${fld("Model", sel(`voice.${n}.model`, c.model, [...new Set([c.model || p.models[0], ...p.models])]))}
        ${fld("Ses kimliği", txt(`voice.${n}.${K.id}`, c[K.id] || "", "text", "Voice ID"), "Listede yoksa sesin kimliğini hesabınızdan kopyalayıp buraya yapıştırabilirsiniz.")}
        ${n === "cartesia" ? fld("Duygu", sel("voice.cartesia.emotion", c.emotion || "", [["", "Kendiliğinden"], ["calm", "Sakin"], ["confident", "Kendinden emin"], ["content", "Memnun"], ["sympathetic", "Anlayışlı"]]), "En iyi İngilizce seslerde çalışır.") : ""}
      </details></div>`;
  };
  const engines = host ? [["edge", "Microsoft — ücretsiz"], ["cartesia", "Cartesia — klon sesleriniz"], ["fish", "Fish Audio"], ["sapi", "Windows sesi — internetsiz"], ["none", "Sessiz"]]
    : [["auto", "Otomatik (klon ses → PC → cihaz)"], ["cartesia", "Cartesia — klon sesleriniz"], ["fish", "Fish Audio"], ["pc", "PC'deki ses" + (pc ? "" : " (PC bağlıyken)")], ["edge", "Microsoft (PC üzerinden)"], ["device", "Cihazın kendi sesi"]];
  const live = [["auto", "Seçtiğim klon ses; yoksa modelinki"], ["model", "Modelin kendi sesi (en hızlı)"], ["cartesia", "Cartesia"], ["fish", "Fish Audio"], ...(host ? [["edge", "Microsoft"], ["sapi", "Windows"]] : [["pc", "PC'deki ses"]])];
  return `<fieldset id="voice-set"><legend>Jarvis'in sesi</legend>
    <p class="muted">Sesle de değiştirebilirsiniz: “Cartesia'ya geç”, “klon sesimi kullan”, “daha yavaş konuş”, “hangi seslerin var?”</p>
    ${fld("Konuşan ses", sel(host ? "voice.tts_engine" : "voice.engine", host ? v.tts_engine : v.engine || "auto", engines))}
    ${fld("Canlı Mod'da konuşan", sel(host ? "live.voice_engine" : "live.voiceEngine", (host ? s.live?.voice_engine : s.live?.voiceEngine) || "auto", live), "Klon sesle de konuşurken sözünü kesebilirsiniz. Ses gelmezse modelin kendi sesine döner.")}
    ${fld("Tını", sel("voice.timbre", v.timbre || "jarvis", [["jarvis", "J.A.R.V.I.S. — net, hafif oda yansımalı"], ["oda", "Yalnız oda yansıması"], ["kapalı", "Kapalı — ses olduğu gibi"]]))}
    <div class="test-result" id="voice-out"></div>
    ${card("cartesia")}${card("fish")}
    ${host ? `<div class="card voice-card" data-voice-card="edge"><div class="prov-head"><b>Microsoft</b><span class="badge on">ücretsiz</span></div>
      ${fld("Seçili ses", `<b class="voice-now" data-voice-now="edge">${esc(v.tts_voice)}</b>`)}
      <div class="prov-actions voice-find"><button type="button" data-voices="edge" data-lang="tr">Türkçe sesler</button><button type="button" data-voices="edge" data-lang="en-GB">İngiliz sesleri</button></div>
      <div class="voice-list" data-voice-list="edge"></div>
      <details class="more"><summary>Elle ayar</summary>${fld("Ses", txt("voice.tts_voice", v.tts_voice), "ör. tr-TR-AhmetNeural, en-GB-RyanNeural")}${fld("Hız", txt("voice.tts_rate", v.tts_rate))}</details></div>`
    : fld("Cihaz sesinin hızı", `<input type="range" data-path="voice.rate" min="0.6" max="1.5" step="0.05" value="${v.rate || 1}" style="width:140px">`)}
  </fieldset>`;
}

/**
 * Düğmeleri bağlar.
 * d: { esc, list(motor, {own,q,lang}) → satırlar, play(motor, sesId) → Promise, choose(satır) → Promise (kaydeder) }
 */
export function bindVoice(root, d) {
  const box = root.querySelector("#voice-set"); if (!box) return;
  const say = (t) => { const o = box.querySelector("#voice-out"); if (o) o.textContent = t; };
  const draw = (n, rows, note = "") => {
    const el = box.querySelector(`[data-voice-list="${n}"]`); if (!el) return;
    const now = box.querySelector(n === "edge" ? '[data-path="voice.tts_voice"]' : `[data-path="voice.${n}.voice_id"], [data-path="voice.${n}.voiceId"]`)?.value || "";
    el.innerHTML = rows.length ? rows.map((r, i) => `<div class="voice-row${r.id === now ? " on" : ""}"><div><b>${d.esc(r.name)}</b>${r.own ? ' <span class="badge on">KLON</span>' : ""}<small class="muted">${d.esc([langName(r.lang), SEX[r.gender], r.desc].filter(Boolean).join(" · "))}</small></div>
      <span class="prov-actions"><button type="button" data-play="${i}">▶ Dinle</button><button type="button" data-pick="${i}">Seç</button></span></div>`).join("") : `<p class="muted">${d.esc(note || "Ses bulunamadı.")}</p>`;
    el.querySelectorAll("[data-play]").forEach((b) => (b.onclick = async () => {
      const r = rows[+b.dataset.play]; b.disabled = true; b.textContent = "…";
      try { await d.play(r.engine, r.id); } catch (e) { say("✗ " + (e.message || e)); } finally { b.disabled = false; b.textContent = "▶ Dinle"; }
    }));
    el.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = async () => {
      const r = rows[+b.dataset.pick]; b.disabled = true;
      try {
        await d.choose(r);
        const set = (path, val) => { const i = box.querySelector(`[data-path="${path}"]`); if (i) i.value = val; };
        for (const p of ["voice_id", "voiceId"]) set(`voice.${n}.${p}`, r.id);
        for (const p of ["voice_name", "voiceName"]) set(`voice.${n}.${p}`, r.name);
        if (n === "edge") set("voice.tts_voice", r.id);
        set("voice.tts_engine", n); set("voice.engine", n);
        const w = box.querySelector(`[data-voice-now="${n}"]`); if (w) w.textContent = r.name;
        el.querySelectorAll(".voice-row").forEach((x, i) => x.classList.toggle("on", i === +b.dataset.pick));
        say(`✓ Artık ${LABELS[n]} · “${r.name}” sesiyle konuşuyorum.`);
      } catch (e) { say("✗ " + (e.message || e)); } finally { b.disabled = false; }
    }));
  };
  box.querySelectorAll("[data-voices]").forEach((b) => (b.onclick = async () => {
    const n = b.dataset.voices, own = !!b.dataset.own, q = own ? "" : (box.querySelector(`[data-voice-q="${n}"]`)?.value || "").trim(), el = box.querySelector(`[data-voice-list="${n}"]`);
    el.innerHTML = '<p class="muted">sesler alınıyor…</p>'; b.disabled = true;
    try {
      const rows = await d.list(n, { own, q, lang: b.dataset.lang || "" });
      const bd = box.querySelector(`[data-voice-card="${n}"] .badge`); if (bd && PAID[n]) { bd.textContent = "anahtar var"; bd.classList.add("on"); }   // hizmet anahtarı kabul etti
      draw(n, rows, own ? "Hesabınızda klon ses görünmüyor. Sesi hesabınızda klonladıktan sonra burada çıkar; kitaplıktan da ses arayabilirsiniz." : "Bu ada uyan ses yok.");
    } catch (e) { el.innerHTML = `<p class="muted">✗ ${d.esc(e.message || String(e))}</p>`; }
    finally { b.disabled = false; }
  }));
  box.querySelectorAll("[data-voice-q]").forEach((i) => (i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); box.querySelector(`[data-voices="${i.dataset.voiceQ}"]:not([data-own])`)?.click(); } }));
  box.querySelectorAll("[data-voice-speed]").forEach((i) => (i.oninput = () => { if (i.nextElementSibling) i.nextElementSibling.textContent = String(+i.value).replace(".", ","); }));
}

/** "Dinle" cümlesi. */
export const trialText = (address = "efendim") => `Hazırım ${address}. Bundan sonra sizinle bu sesle konuşacağım.`;
