// Cihaz üzerinde (PC olmadan) çalışan araçlar.
import { captureCamera, renderAd, normalizeScript } from "./adstudio.js";
import * as circuit from "./circuit.js";
import { fs, memory, outbox, histKey, searchList, pcCache, saveSettings, profileOf } from "./store.js";
import { HOME_FIELDS, HOME_KEYS, homeBlock, updateHome } from "./persona.js";
import { simulate, formatSummary, pickSimFile, detectKind } from "./sim/index.js";
import { findPlaces, placesText, geocode, getLocation, reverseGeocode, haversine } from "./maps.js";
import { getRoutes, routeSummary, normMode, externalLinks, savedPlace, fmtDist } from "./nav-core.js";
import { localUpgrader, localExtensions, manageLocal, slugify as extSlug } from "./upgrade-local.js";
import { localWebAgent } from "./webagent-local.js";
import { parseSpec, specHelp, matchTemplate } from "./model3d/spec.js";
import { fetchMolecule, describeMolecule, balance as balanceEq, molarMass, composition, formulaString, parseFormula } from "./science/chem.js";
import { normalizePanel, KINDS as PANEL_KINDS } from "./panel-spec.js";
import { findProject } from "./os-projects.js";
import * as options from "./options.js";
import { WMO } from "./weather.js";
import { Agenda, runTool as agendaTool } from "./agenda.js";
import { PRESETS as PHYS, describe as physDescribe, normalizeParams as physParams, guessKind as physKind } from "./science/physics.js";

const slug3d = (s) => String(s || "model").toLocaleLowerCase("tr").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
  .normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "model";
const fmt3 = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
export function model3dSummary(name, dir, r) {
  const st = r.stats || {};
  return [`3D model "${name}" kaydedildi: ${dir}/model.json.`,
    st.size ? `Ölçü: ${st.size.map(fmt3).join(" × ")} mm · ${st.instances} parça örneği · ${st.triangles} üçgen.` : "",
    (r.parts || []).length ? "Parçalar: " + r.parts.slice(0, 40).map((p) => `${p.name} (${p.shape}${p.count > 1 ? " ×" + p.count : ""}${p.dims ? ", " + p.dims.map(fmt3).join(" × ") + " mm" : ""})`).join("; ") : "",
    "Önizleme ekte (izometrik, ön, üst, patlatılmış). Parçalar doğru yerde ve birbirine bağlı mı, oranlar doğru mu bak; yanlışsa tarifi düzeltip design_3d'yi AYNI adla tekrar çağır. Kullanıcıya görüntüleyicide döndürüp patlatabileceğini, STL/GLB indirebileceğini söyle.",
    (r.warnings || []).length ? "Uyarılar: " + r.warnings.slice(0, 12).join(" ") : ""].filter(Boolean).join("\n");
}

const S = (props, required = []) => ({ type: "object", properties: props, ...(required.length ? { required } : {}) });
const P = (type, description, extra = {}) => ({ type, description, ...extra });


async function piFetch(ctx, path, { method = "GET", body, binary = false, timeout = 130000 } = {}) {
  let base = (ctx.settings.pi.url || "").trim();
  if (!base) throw new Error("Raspberry Pi bağlı değil. Ayarlar → Raspberry Pi bölümüne Pi Agent adresini (ör. http://raspberrypi.local:8770) ve token'ı girin. Kurulum: pi-agent/install.sh");
  if (!/^https?:/.test(base)) base = "http://" + base;
  base = base.replace(/\/$/, "");
  if (location.protocol === "https:" && base.startsWith("http:")) {
    throw new Error("Bu uygulama HTTPS üzerinden açık; tarayıcı HTTP Pi adresine erişimi engeller. Pi'de 'tailscale serve' ile HTTPS adres kullanın ya da PC'ye bağlanıp PC üzerinden yönetin.");
  }
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(base + path, { method, signal: ctrl.signal, headers: { ...(ctx.settings.pi.token ? { Authorization: "Bearer " + ctx.settings.pi.token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) throw new Error("Pi Agent token'ı hatalı");
    if (!r.ok) throw new Error(`Pi Agent HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return binary ? new Uint8Array(await r.arrayBuffer()) : r.json();
  } finally { clearTimeout(tm); }
}
const shellText = (j) => [`çıkış kodu: ${j.code ?? 0}`, j.stdout ? "--- stdout ---\n" + j.stdout : "", j.stderr ? "--- stderr ---\n" + j.stderr : ""].filter(Boolean).join("\n");
const b64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const DANGER = /\b(rm\s+-[rf]|mkfs|dd\s+if=|shutdown|reboot|poweroff|halt|chmod\s+-R|chown\s+-R|apt(-get)?\s+(remove|purge)|passwd|userdel)\b/i;

export function runJavaScript(code, timeoutMs = 8000) {
  const src = `self.onmessage = async (e) => {
    const logs = [];
    const fmt = (a) => a.map((x) => { if (typeof x === "string") return x; try { return JSON.stringify(x); } catch { return String(x); } }).join(" ");
    self.console = { log: (...a) => logs.push(fmt(a)), info: (...a) => logs.push(fmt(a)), debug: (...a) => logs.push(fmt(a)),
      warn: (...a) => logs.push("UYARI: " + fmt(a)), error: (...a) => logs.push("HATA: " + fmt(a)) };
    try { let r = (0, eval)(e.data); if (r && typeof r.then === "function") r = await r;
      postMessage({ logs, result: r === undefined ? null : fmt([r]) }); }
    catch (err) { postMessage({ logs, error: String((err && err.stack) || err) }); }
  };`;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    const t0 = performance.now();
    const done = (text) => { w.terminate(); URL.revokeObjectURL(url); resolve(text); };
    const tm = setTimeout(() => done(`HATA: zaman aşımı (${timeoutMs / 1000} sn) — sonsuz döngü olabilir.`), timeoutMs);
    w.onmessage = (e) => {
      clearTimeout(tm);
      const { logs, result, error } = e.data;
      let out = logs.join("\n");
      if (result != null) out += (out ? "\n" : "") + "=> " + result;
      if (error) out += (out ? "\n" : "") + "HATA: " + error;
      done((out || "(çıktı yok)") + `\n(${Math.round(performance.now() - t0)} ms)`);
    };
    w.onerror = (e) => { clearTimeout(tm); done("HATA: " + e.message); };
    w.postMessage(code);
  });
}

const AD_PROMPT = (seconds, style, product) => `Bu fotoğraftaki ürün için ${seconds} saniyelik SİNEMATİK bir reklam filmi kurgula (lansman filmi kalitesinde). Stil: ${style}. ${product ? "Ürün: " + product + "." : ""}
YALNIZCA şu JSON'u döndür:
{"product":"ürün adı","tagline":"kısa slogan","palette":["#rrggbb ana","#rrggbb vurgu","#rrggbb koyu zemin"],"mood":"epic|tech|luxury|energetic|calm","bpm":110,"box":[x0,y0,x1,y1],
"scenes":[{"t":3,"shot":"push-in|pull-out|pan-left|pan-right|tilt-up|tilt-down|orbit|macro|split|hero","fx":"light-sweep|particles|flare|grid|glitch|rays|none","headline":"EN ÇOK 4 KELİME","sub":"alt yazı","transition":"flash|fade|glitch|cut|whip"}],
"endcard":{"title":"ürün adı","cta":"kısa çağrı"},"voiceover":"Türkçe seslendirme metni"}
Kurallar: box ürünün fotoğraftaki konumu (0-1 oranları). 4-6 sahne, toplam ≈ ${seconds - 3} sn (sonra 3 sn son kart). Seslendirme en çok ${Math.floor(seconds * 2.3)} kelime. Ürünü doğru tanımla; teknik özellik uydurma. Metinler Türkçe.`;

/** Tarifi doğrulanmış modeli çizer, Projeler'e kaydeder ve görüntüleyicide açar. */
async function build3d(spec, warnings, a, ctx) {
  spec.name = a.name || spec.name || "3D model";
  if (a.description) spec.description = a.description;
  const { renderPreview } = await import("./model3d/viewer.js");
  let r;
  try { r = await renderPreview(spec, { mode: "solid", stl: false }); } catch (e) { return "HATA: Model çizilemedi: " + e.message; }
  r.warnings = [...new Set([...(warnings || []), ...r.warnings])];
  const dir = `3d/${slug3d(spec.name)}`;
  await fs.write(`${dir}/model.json`, JSON.stringify(r.spec, null, 2));
  await fs.write(`${dir}/project.json`, JSON.stringify({ name: spec.name, kind: "3d", description: spec.description || "" }, null, 2));
  ctx.emit({ type: "files_changed" });
  ctx.emit({ type: "model3d_show", spec: r.spec, name: spec.name, path: dir, warnings: r.warnings, png: r.png, show: a.show !== false });
  return { text: model3dSummary(spec.name, dir, r), images: [{ data: r.png.split(",")[1], mime: "image/png" }] };
}

const DESIGN_SYS = `Sen J.A.R.V.I.S.'in 3D tasarım motorusun. İstenen nesnenin parçalı 3D modelini aşağıdaki JSON tarif biçiminde yaz.
YALNIZCA geçerli JSON döndür: açıklama, markdown ya da kod çiti yok.
Kurallar: gerçekçi mm ölçüler; 12-40 parça; parçaları parent+pos ile birbirine oturt (havada ya da iç içe parça olmasın); tekrarları array/mirror ile çoğalt; önemli parçalara label koy; name ve kısa description ver.
Telifli karakter, film zırhı ya da marka tasarımı kopyalama; özgün tasarım yap.`;

// Canlı Mod'da kullanıcı beklerken: hızlı model + az düşünme + akış; deneme başına süre sınırı (PC'deki model3d.py ile aynı)
export const DESIGN = { tier: "fast", timeout: 80000, budget: 150000 };

/** Sağlayıcı hatasından kullanıcıya söylenecek kısa neden. */
export function designReason(e) {
  const m = String(e?.message || e || "").replace(/^Tüm sağlayıcılar başarısız oldu:\s*-\s*/, "").trim();
  if (/kota|quota|resource_exhausted|\b429\b/i.test(m)) return m.slice(0, 240);
  if (/failed to fetch|load failed|network|bağlantı|timeout|zaman aşımı/i.test(m)) return "yapay zekâ sunucusuna bağlanılamadı ya da yanıt yarıda kesildi (internet bağlantısını kontrol edin)";
  return m.slice(0, 240) || "bilinmeyen hata";
}

/** Metin modeline tarif yazdırır. Bozuk tarifte düzelttirir, yarıda kesilende daha az parça ister, zaman aşımı/bağlantı
 * hatasında bir kez daha dener, kota/anahtar hatasında beklemez. Dönen: {spec, warnings} ya da "HATA: …" metni. */
export async function designSpec(request, ctx, tries = 3) {
  if (!request.trim()) return "HATA: Ne tasarlanacağı belirtilmedi.";
  if (!ctx.router) return "HATA: Tasarım için yapay zekâ sağlayıcısı yok (Ayarlar → Gemini anahtarı).";
  const msgs = [{ role: "system", text: DESIGN_SYS + "\n\n" + specHelp() }, { role: "user", text: "Tasarla: " + request }];
  const until = Date.now() + DESIGN.budget;
  let last = "", retried = false, shown = 0;
  for (let i = 0; i < tries; i++) {
    const left = until - Date.now();
    if (left < 12000) break;
    const ctl = new AbortController(), stop = () => ctl.abort();
    ctx.signal?.addEventListener?.("abort", stop, { once: true });
    let timedOut = false, acc = "", n = 0;
    const tm = setTimeout(() => { timedOut = true; ctl.abort(); }, Math.min(DESIGN.timeout, left));
    const onText = (t) => {
      acc += t;
      const k = (acc.match(/"shape"/g) || []).length;
      if (k !== n && Date.now() - shown > 500) { n = k; shown = Date.now(); ctx.emit?.({ type: "model3d_progress", parts: k, name: request.slice(0, 40) }); }
    };
    let out;
    try { out = await ctx.router.chat(msgs, { tier: DESIGN.tier, signal: ctl.signal, onText }); }
    catch (e) {
      if (ctx.signal?.aborted) return "HATA: İptal edildi.";
      last = timedOut ? `yapay zekâ ${Math.round(Math.min(DESIGN.timeout, left) / 1000)} saniyede tarifi bitiremedi` : designReason(e);
      if (retried || (!timedOut && /kota|quota|resource_exhausted|anahtar|api key|\b40[13]\b/i.test(String(e?.message || e)))) break;
      retried = true;
      if (timedOut) msgs[msgs.length - 1] = { role: "user", text: "Tasarla (sade tut: en fazla 18 parça, kısa alanlar): " + request };
      else await new Promise((r) => setTimeout(r, 1500));
      continue;
    } finally { clearTimeout(tm); ctx.signal?.removeEventListener?.("abort", stop); }
    const text = String(out?.text || "");
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
    try { return parseSpec(json); } catch (e) {
      last = e.message || String(e);
      if (text.length > 2000 && (text.match(/\{/g) || []).length > (text.match(/\}/g) || []).length)  // uzun yanıt sınıra takılıp yarıda kesildi
        msgs[msgs.length - 1] = { role: "user", text: "Tasarla (önceki tarif çok uzun olduğu için yarıda kesildi: en fazla 20 parça, kısa alanlar, YALNIZCA JSON): " + request };
      else msgs.push({ role: "assistant", text }, { role: "user", text: `Bu tarif geçersiz: ${last}. Düzeltilmiş tarifi YALNIZCA JSON olarak tekrar yaz.` });
    }
  }
  return "HATA: Tasarım tarifi oluşturulamadı: " + (last || "yapay zekâ tarif yazamadı");
}

let TEMPLATES = null;
/** Tasarım motoru yanıt vermezse kullanılan hazır, özgün şablonlar (PC ile ortak dosya). */
export async function templateSpec(request) {
  try { TEMPLATES ??= (await (await fetch(new URL("./model3d/templates.json", import.meta.url))).json()).templates || []; }
  catch { TEMPLATES = null; return null; }
  return matchTemplate(TEMPLATES, request);
}

// Ekran komutları (jarvis/tools/panels.py ile aynı listeler)
export const OS_ACTIONS = ["open_app", "close_window", "minimize_window", "restore_window", "focus_window", "maximize_window", "snap_window", "minimize_all", "arrange", "switch_desktop", "move_to_desktop", "notify", "notes", "fullscreen", "reset_layout", "second_screen", "glass", "projects", "project_open", "project_view", "project_run", "project_steps", "project_part", "project_paint", "clear_screen", "keep_panels", "auto_panels", "voice_help", "hands_free", "brief", "quiet"];
const VIEW_MODES = ["explode", "assemble", "render", "lines", "spin", "stop", "zoom_in", "zoom_out", "top", "front", "side", "iso", "reset", "body", "circuit"], ARRANGE_MODES = ["collage", "tile", "focus", "reset"], DAY_MODES = ["morning", "night", "leave", "back"];

export function buildTools() {
  const T = [];
  const add = (name, description, parameters, run, opts = {}) => T.push({ name, description, parameters, run, ...opts });

  add("current_time", "Şu anki tarih ve saati verir.", S({}), () => new Date().toLocaleString("tr-TR", { dateStyle: "full", timeStyle: "short" }));

  add("web_search", "İnternette güncel bilgi arar (Google Arama ile) ve kaynaklı özet döndürür. Haber, fiyat, dokümantasyon, datasheet için kullan.",
    S({ query: P("string", "Arama sorgusu / soru") }, ["query"]), async (a, ctx) => {
      const g = ctx.router.gemini;
      if (!g) return "Web araması için Gemini anahtarı gerekli (Ayarlar).";
      return g.grounded(`Şu konuda internette ara ve Türkçe, kısa, maddeli ve kaynaklı bir özet ver: ${a.query}`, { signal: ctx.signal });
    });

  add("read_url", "Bir web sayfasını okur; özetler veya sayfayla ilgili soruyu yanıtlar.",
    S({ url: P("string", "Sayfa adresi"), question: P("string", "Sayfada ne aranıyor (isteğe bağlı)") }, ["url"]), async (a, ctx) => {
      const g = ctx.router.gemini;
      if (!g) return "Sayfa okumak için Gemini anahtarı gerekli (Ayarlar).";
      return g.grounded(`Bu sayfayı oku: ${a.url}\n${a.question ? "Soru: " + a.question : "Önemli içeriği Türkçe özetle."}`, { tool: "url_context", signal: ctx.signal });
    });

  // Web ajanı: PC bağlıysa PC'nin tarayıcısını fare/klavyeyle kullanır (tıklar, yazar, sepete ekler);
  // PC yoksa bu cihazda çok adımlı araştırma yapar (iOS başka sitelere tıklamaya izin vermez).
  const webPC = (ctx) => ctx.pc?.connected ? ctx.pc : null;
  add("web_agent_start", "WEB AJANI: web sitelerinde birden çok adım gereken işi OTONOM yapar. PC bağlıysa PC'deki tarayıcıyı fare ve klavyeyle kullanır (arar, tıklar, yazar, form doldurur, sepete ekler; ödeme/gönderme öncesi sorar). PC yoksa telefonda internette arayıp sayfaları okuyarak araştırır ve bağlantılarla sonuç verir. Örn: \"Trendyol'da en ucuz 1 TB SSD'yi bul\", \"yarın Ankara–İzmir uçak fiyatlarına bak\". Arka planda çalışır, hemen döner; sonuç sohbete gelir.",
    S({ goal: P("string", "Hedefin eksiksiz tarifi (kullanıcının verdiği ayrıntılarla)"), url: P("string", "Başlangıç adresi (isteğe bağlı)") }, ["goal"]), async (a, ctx) => {
      const pc = webPC(ctx);
      if (pc) { const r = await pc.api("/api/webagent", { method: "POST", body: { action: "start", goal: a.goal, url: a.url || "" } }); return r.message || "Başladı."; }
      const w = localWebAgent();
      return w ? w.start(a.goal, a.url) : "Web ajanı hazır değil.";
    });
  add("web_agent_control", "Çalışan web ajanını yönetir: status (durum), hint (text: ajana talimat ya da sorusunun cevabı), pause, resume, stop.",
    S({ action: P("string", "İşlem", { enum: ["status", "hint", "pause", "resume", "stop"] }), text: P("string", "hint için metin") }, ["action"]), async (a, ctx) => {
      const pc = webPC(ctx);
      const s = pc ? await pc.api("/api/webagent", { method: "POST", body: { action: a.action, text: a.text || "" } }) : (() => {
        const w = localWebAgent(); if (!w) return null;
        const message = a.action === "stop" ? w.stop("kullanıcı istedi") : a.action === "pause" ? w.pause(true) : a.action === "resume" ? (w.paused ? w.pause(false) : w.hint(a.text || "devam")) : a.action === "hint" ? w.hint(a.text) : "";
        return { ...w.status(), message };
      })();
      if (!s) return "Web ajanı hazır değil.";
      if (s.message) return s.message;
      if (!s.active) return "Web ajanı çalışmıyor." + (s.result ? ` Son sonuç (${s.status}): ${s.result}` : "");
      return `Çalışıyor (${s.status}${s.paused ? ", duraklatıldı" : ""}) · hedef: ${s.goal} · adım ${s.step}${s.question ? " · SORU: " + s.question : ""} · son: ${(s.steps || []).slice(-4).map((x) => "#" + x.step + " " + x.action).join("; ")}`;
    });

  add("weather", "Bir şehrin güncel hava durumu ve 3 günlük tahmini (şehir boşsa konum kullanılır).",
    S({ city: P("string", "Şehir adı") }), async (a) => {
      let lat, lon, place = a.city;
      if (a.city) {
        const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(a.city)}&count=1&language=tr`)).json();
        const r = g.results?.[0];
        if (!r) return `"${a.city}" bulunamadı.`;
        ({ latitude: lat, longitude: lon } = r); place = `${r.name}${r.admin1 ? ", " + r.admin1 : ""}`;
      } else {
        const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000 }));
        lat = pos.coords.latitude; lon = pos.coords.longitude; place = "Bulunduğunuz konum";
      }
      const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=auto&forecast_days=3`)).json();
      const c = w.current;
      const lines = [`${place}: ${c.temperature_2m}°C (hissedilen ${c.apparent_temperature}°C), ${WMO[c.weather_code] || ""}, nem %${c.relative_humidity_2m}, rüzgâr ${c.wind_speed_10m} km/s`];
      w.daily.time.forEach((d, i) => lines.push(`${d}: ${w.daily.temperature_2m_min[i]}…${w.daily.temperature_2m_max[i]}°C, ${WMO[w.daily.weather_code[i]] || ""}, yağış olasılığı %${w.daily.precipitation_probability_max?.[i] ?? "?"}`));
      return lines.join("\n");
    });

  add("run_javascript", "JavaScript kodunu cihazda güvenli bir sanal alanda çalıştırır (hesaplama, algoritma, veri dönüştürme, kod testi). console.log çıktısı ve son ifadenin değeri döner. DOM ve ağ erişimi yok.",
    S({ code: P("string", "Çalıştırılacak JavaScript kodu") }, ["code"]), (a) => runJavaScript(a.code));

  // Hafıza telefon ile PC arasında ortak: PC bağlıysa bilgi ikisine de yazılır, arama ikisinde de yapılır.
  const pcOn = (ctx) => (ctx?.pc?.connected ? ctx.pc : null);
  add("remember", "Kullanıcı hakkında kalıcı bir bilgiyi hafızaya kaydeder.", S({ fact: P("string", "Hatırlanacak bilgi (tek cümle)") }, ["fact"]),
    async (a, ctx) => {
      const fact = String(a.fact || "").trim();
      if (!fact) return "HATA: boş bilgi";
      const id = memory.add(fact), pc = pcOn(ctx);
      let onPC = false;
      if (pc) onPC = await pc.api("/api/memory", { method: "POST", body: { text: fact }, timeout: 6000 }).then(() => true, () => false);
      if (!onPC) outbox.add({ role: "fact", text: fact, t: Date.now() });   // PC'ye bağlanınca gönderilir
      return `Kaydedildi (#${id}).`;
    });
  add("recall", "Hafızada bilgi arar.", S({ query: P("string", "Konu") }), async (a, ctx) => {
    const local = memory.search(a.query).map((f) => `#${f.id}: ${f.text}`);
    const pc = pcOn(ctx);
    const words = String(a.query || "").toLocaleLowerCase("tr").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
    const seen = new Set(memory.facts().map((f) => f.text));
    // PC bağlıysa güncel listesi, değilse telefonda saklanan kopyası
    const rows = pc ? await pc.api("/api/memory", { timeout: 6000 }).then((r) => (pcCache.setFacts(r), r), () => pcCache.facts()) : pcCache.facts();
    for (const f of rows || []) if (!seen.has(f.text) && (!words.length || words.some((w) => f.text.toLocaleLowerCase("tr").includes(w)))) local.push(`PC#${f.id}: ${f.text}`);
    return local.slice(0, 25).join("\n") || "Kayıtlı bilgi yok.";
  });
  add("conversation_search", "Eski konuşmalarda (sohbet geçmişi, Canlı Mod, kendini geliştirme ve web ajanı kayıtları; PC bağlıysa PC'deki konuşmalar da) kelimeyle arar. Kullanıcı 'hatırlıyor musun', 'daha önce/geçen sefer', 'kurduğumuz X' dediğinde ya da geçmişte konuşulan bir şeyi bilmediğinde önce bunu kullan.",
    S({ query: P("string", "Aranacak kelimeler") }, ["query"]),
    async (a, ctx) => {
      let rows = memory.searchHistory(a.query, 12);
      const pc = pcOn(ctx);
      // PC bağlıysa PC'nin tüm geçmişinde, değilse telefonda saklanan PC konuşmalarında arar
      const far = pc ? await pc.api(`/api/history/search?q=${encodeURIComponent(a.query || "")}&limit=12`, { timeout: 6000 }).catch(() => searchList(pcCache.history(), a.query, 12))
        : searchList(pcCache.history(), a.query, 12);
      const keys = new Set(rows.map(histKey));
      rows = rows.concat((far || []).filter((m) => !keys.has(histKey(m)))).slice(0, 20);
      return rows.map((m) => `[${m.t ? new Date(m.t).toLocaleString("tr-TR") : "?"}] ${m.role === "user" ? "Kullanıcı" : "Jarvis"}: ${String(m.text).slice(0, 400)}`).join("\n") || "Eski konuşmalarda bununla ilgili bir şey bulamadım.";
    });
  add("forget", "Hafızadan bir bilgiyi siler.", S({ id: P("integer", "Bilgi numarası") }, ["id"]), (a) => (memory.remove(a.id) ? "Silindi." : "Bulunamadı."));

  add("save_file", "Projeler klasörüne metin dosyası yazar (kod, not, rapor). Kullanıcı Projeler ekranından görüp indirebilir.",
    S({ path: P("string", "Göreli yol, ör. python/oyun.py"), content: P("string", "Dosya içeriği") }, ["path", "content"]), async (a, ctx) => {
      await fs.write(a.path, a.content); ctx.emit({ type: "files_changed" });
      return `Yazıldı: ${a.path} (${a.content.length} karakter)`;
    });
  add("read_file", "Projeler klasöründen dosya okur.", S({ path: P("string", "Göreli yol") }, ["path"]), async (a) => {
    const c = await fs.read(a.path); return c == null ? "Dosya yok." : c.slice(0, 14000);
  });
  add("list_files", "Projeler klasöründeki dosyaları listeler.", S({ path: P("string", "Klasör (boş = hepsi)") }), async (a) => {
    const l = await fs.list(a.path || ""); return l.length ? l.map((f) => `📄 ${f.path} (${f.content.length} krk)`).join("\n") : "(boş)";
  });

  const arr = (v) => (Array.isArray(v) ? v : typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return []; } })() : []);
  /** Proje motoru (maker/run.js): dosyaları bu cihaza yazar, ilerlemeyi ekrana bildirir. */
  const maker = async (ctx, o) => {
    const r = await (await import("./maker/run.js")).makeLocal(o, { ...ctx, write: (p, t) => fs.write(p, t), peek: async (d) => (await fs.list(d)).find((f) => /\.ino$/i.test(f.path))?.content });
    if (ctx.state) ctx.state.made = r; if (!r.files) throw new Error(r.text.replace(/^HATA:\s*/, "")); return r;
  };
  /** Kayıtlı projenin klasörü: ad ya da yol → { dir, files: {ad: metin} }. */
  const savedProject = async (q) => {
    const all = (await fs.list("arduino")).filter((f) => f.path.split("/").length > 2), dirs = [...new Set(all.map((f) => f.path.split("/").slice(0, 2).join("/")))].map((path) => { let name = ""; try { name = JSON.parse(all.find((f) => f.path === path + "/project.json")?.content || "{}").name; } catch { /* adsız */ } return { path, name: name || path.split("/")[1] }; });
    const k = dirs.findIndex((d) => d.path === String(q).replace(/\/$/, "")), i = k >= 0 ? k : findProject(dirs, q); if (i < 0) throw new Error(`“${q}” adlı kayıtlı proje yok.${dirs.length ? " Kayıtlı projeler: " + dirs.map((d) => d.name).join(", ") + "." : ""}`);
    const dir = dirs[i].path; return { dir, files: Object.fromEntries(all.filter((f) => f.path.startsWith(dir + "/")).map((f) => [f.path.slice(dir.length + 1), f.content])) };
  };
  add("make_project", "PROJE YAPAR: elektronik cihaz, Arduino/ESP32/Pico devresi ya da kullanıcının \"… yap / kur\" dediği her gerçek alet (repulsor, radar, robot kol, alarm, lamba, saat, sera, oyuncak…). request'e kullanıcının isteğini KENDİ SÖZLERİYLE yaz. Proje motoru devreyi, tam kodu, 3D gövdeyi, malzeme listesini ve montaj adımlarını hazırlar; devreyi denetler, kodu simülatörde dener, dosyaları kaydeder ve ekranda açar. Kayıtlı projeyi değiştirmek için project=proje adı, request=değişiklik (\"LED'leri mavi yap\", \"OLED ekran ekle\"). Filmden ya da oyundan bir cihaz istenirse de kullan: aynı işi yapan, güvenli ve özgün bir cihaz kurar; reddetme, yerine başka şey önerme. Parça ya da ayrıntı sorma: eksikleri motor tamamlar. 5-90 saniye sürer; önce kısaca başladığını söyle.",
    S({ request: P("string", "Kullanıcının isteği, kendi sözleriyle ve bütün ayrıntılarıyla"), name: P("string", "Proje adı (yalnız kullanıcı ad verdiyse)"), board: P("string", "Kart (yalnız kullanıcı istediyse)", { enum: ["uno", "nano", "mega", "esp32", "pico"] }), project: P("string", "Değiştirilecek kayıtlı projenin adı (yeni projede boş)") }, ["request"]), async (a, ctx) => {
      const old = a.project ? await savedProject(a.project) : null;
      return (await maker(ctx, { request: a.request, name: a.name || "", board: a.board || "", ...(old ? { base: old.files, dir: old.dir } : {}) })).text;
    });

  add("project_file", `ATÖLYE: ekrandaki (ya da adı verilen) projenin dosyasıyla çalışır; her adım ekranda sahnesiyle yapılır, sonuç kaydedilir ve gerçek sayılarla döner. islem: ac (yeni proje dosyası: ad; temel = örnek alınacak proje ya da "bos") · not (metin = kullanıcının gözlemi, kendi sözleriyle) · notlar · malzeme (metin = titanyum, altın titanyum, karbon…; parca = yalnız o parça; ağırlığı ve dayanımı gerçek hacimden hesaplar; metin boşsa karşılaştırır) · render (yeni sürüm resmi alır, V01, V02…) · boya (metin = renk; parca) · surum (no = o sürüme döner; no yoksa listeler) · uret (baskı dosyaları, malzeme listesi, montaj, rapor) · durum (bütün sayılar) · gizle · paylas. "Yeni proje dosyası aç", "not al", "metali değiştir", "render al", "biraz kırmızı ekle", "bunu üret" gibi sözlerde kullan. Projeyi YAPMAK ya da devresini değiştirmek için make_project.`,
    S({ islem: P("string", "yapılacak iş", { enum: ["ac", "not", "notlar", "malzeme", "render", "boya", "surum", "uret", "durum", "gizle", "paylas"] }), ad: P("string", "projenin adı (boş: ekrandaki proje)"), metin: P("string", "not, malzeme ya da renk"), temel: P("string", "islem=ac: örnek alınacak proje adı ya da bos"), parca: P("string", "yalnız bu parça (isteğe bağlı)"), no: P("integer", "islem=surum: sürüm numarası") }, ["islem"]),
    async (a, ctx) => { if (!ctx.akis) throw new Error("Proje dosyaları bu sayfada hazır değil."); const r = await ctx.akis.arac(a); if (!r.ok) throw new Error(r.text); return r.text; });

  const comp = S({ id: P("string", "Parça kimliği, ör. led1"), type: P("string", "Wokwi parça tipi: wokwi-led, wokwi-resistor, wokwi-pushbutton, wokwi-servo, wokwi-hc-sr04, wokwi-dht22, wokwi-lcd1602, board-ssd1306, wokwi-buzzer, wokwi-potentiometer, wokwi-relay-module, wokwi-neopixel…"),
    label: P("string", "Görünen ad"), attrs: P("object", "Wokwi özellikleri, ör. {\"color\":\"red\"} veya {\"value\":\"220\"}"), value: P("string", "Değer (direnç için ohm)") }, ["id", "type"]);
  const conn = S({ from: P("string", "Uç, ör. uno:13 veya led1:A"), to: P("string", "Uç, ör. r1:1 veya uno:GND.1"), color: P("string", "Kablo rengi (isteğe bağlı)") }, ["from", "to"]);
  add("arduino_project", "Eksiksiz bir Arduino/ESP32/Pico projesi oluşturur: .ino kodu, Wokwi diagram.json (simülasyon), SVG bağlantı şeması, malzeme listesi ve README. Bağlantılarda kart için 'uno', 'nano', 'mega' veya 'mcu' kullan.",
    S({ name: P("string", "Proje adı"), board: P("string", "Kart", { enum: Object.keys(circuit.BOARDS) }), code: P("string", "Tam .ino kaynak kodu (yorumlu)"),
      description: P("string", "Kısa açıklama"), components: P("array", "Parçalar", { items: comp }), connections: P("array", "Kablolar", { items: conn }),
      libraries: P("array", "Gerekli kütüphaneler", { items: P("string", "Kütüphane adı") }), notes: P("string", "Güvenlik ve montaj notları"),
      extra_bom: P("array", "Ek malzemeler", { items: S({ part: P("string", "Parça"), qty: P("integer", "Adet"), note: P("string", "Not") }) }) },
    ["name", "board", "code", "components", "connections"]), async (a, ctx) => {
      const dir = `arduino/${circuit.safeName(a.name)}`, r = await maker(ctx, { given: { ...a, components: arr(a.components), connections: arr(a.connections), libraries: arr(a.libraries), bom_extra: arr(a.extra_bom), notes: a.notes ? [String(a.notes)] : [] }, dir });
      return r.text + (ctx.pc ? "\nDerlemek ve karta yüklemek için pc_task kullanabilirsin." : "");
    }, { noLive: true });   // Canlı Mod'da kodu ses modeli yazmaz: make_project / delegate_task

  const inputItem = S({ at: P("number", "Simülasyonun kaçıncı ms'sinde"), pin: P("string", "Pin, ör. 2, A0, GPIO17"), value: P("number", "Dijital 0/1 ya da analog 0-1023"),
    distance_cm: P("number", "Mesafe sensörü (cm)"), temp: P("number", "Sıcaklık °C"), hum: P("number", "Nem %"), serial: P("string", "Seri porta gönderilecek metin"), motion: P("integer", "PIR hareket 1/0"), key: P("string", "Tuş takımında basılan tuş"), http: P("string", "Cihazın web sunucusuna istek, ör. /ates?guc=80"), accel: P("array", "İvme x,y,z (m/s²)", { items: P("number", "değer") }) });
  add("simulate_circuit", "Arduino (.ino, C++) ya da Raspberry Pi (Python, gpiozero/RPi.GPIO) projesini GERÇEK KART OLMADAN simüle eder: kodu sanal zamanda çalıştırır, pin değişimlerini, seri çıktıyı, servo/LCD/OLED/NeoPixel/buzzer durumunu döndürür ve kullanıcıya etkileşimli simülatör panelini açar (butona basma, potansiyometre, mesafe, sıcaklık kaydırıcıları). Proje yaptıktan sonra çalıştığını doğrulamak için kullan. inputs ile buton basma vb. olayları zamanla ver.",
    S({ project: P("string", "Proje klasörü (ör. arduino/park_sensoru) — ya da code ver"), code: P("string", "Simüle edilecek kod"), kind: P("string", "Tür", { enum: ["arduino", "pi"] }),
      board: P("string", "Kart (uno, nano, mega, esp32, pico)"), seconds: P("number", "Sanal süre (sn, varsayılan 5, en fazla 60)"), inputs: P("array", "Zamanlanmış girdiler", { items: inputItem }),
      show: P("boolean", "Simülatör panelini kullanıcıya aç (varsayılan true)") }), async (a, ctx) => {
      let code = a.code || "", kind = a.kind, board = a.board || "uno", name = a.project || "kod", diagram = null, file = "", meta = {};
      if (a.project) {
        let dir = a.project.replace(/\/$/, ""); if (!(await fs.list(dir)).length) dir = (await savedProject(a.project).catch(() => null))?.dir || dir;   // söylenen ad da olur
        const files = (await fs.list(dir)).map((f) => ({ name: f.path.slice(dir.length + 1), path: f.path, content: f.content }));
        const pick = pickSimFile(files);
        if (!pick && !code) return `"${dir}" içinde .ino ya da .py dosyası yok.`;
        if (pick) { code = pick.file.content; kind = kind || pick.kind; file = pick.file.name; }
        const dj = files.find((f) => f.name === "diagram.json"), pj = files.find((f) => f.name === "project.json");
        try { diagram = dj ? JSON.parse(dj.content) : null; } catch { /* */ }
        try { meta = JSON.parse(pj?.content || "{}") || {}; } catch { /* */ } board = a.board || meta.board || board;
        name = dir.split("/").pop();
      }
      if (!code.trim()) return "Simüle edilecek kod yok (project ya da code ver).";
      kind = detectKind({ code, kind, file });
      const inputs = Array.isArray(a.inputs) && a.inputs.length ? a.inputs : meta.sim?.inputs || [], sum = await simulate({ kind, code, board, seconds: Math.max(a.seconds || 5, a.inputs?.length ? 0 : meta.sim?.seconds || 0), inputs });
      if (a.show !== false) ctx.emit({ type: "sim_open", name, kind, code, board, diagram, file, inputs, components: meta.components, connections: meta.connections });
      return formatSummary(sum, { name, kind }) + (a.show !== false ? "\nEtkileşimli simülatör kullanıcıya açıldı." : "");
    }, { noLive: true });   // Canlı Mod'da kodu ses modeli yazmaz: make_project / delegate_task

  add("design_3d", "3D TASARIM / MODEL yapar: mekanik parça, cihaz kasası, drone, robot kol, dişli kutusu, motor, araç, mimari maket, konsept tasarım… Parçalı 3D modeli JSON tarif olarak yazarsın; film atölyesindeki gibi holografik görüntüleyicide gösterilir (döndürme, patlatma, parça listesi, etiketler, STL/GLB indirme). Sonuçta 4 görünümlü önizleme resmi gelir: ona bakıp tasarımı düzelt. Gerçekçi mm ölçüler ver, parçaları birbirine oturt, önemli parçalara label koy. Telifli karakter/zırh tasarımlarını kopyalama.",
    S({ name: P("string", "Modelin adı (ör. 'Mini drone')"), spec: P("string", "Tarif JSON: {name, description, style:'holo|gold|solid|spectrum', parts:[{id, name, shape, …, pos, rot, material, color, label, parent, axis, array, mirror}], dims:[{from,to,text}]}. Birim mm, açı derece, Y yukarı. " + specHelp()),
      description: P("string", "Kısa açıklama"), show: P("boolean", "Görüntüleyiciyi kullanıcıya aç (varsayılan true)") }, ["name", "spec"]), async (a, ctx) => {
      let spec, warnings;
      try { ({ spec, warnings } = parseSpec(a.spec)); } catch (e) { return "HATA: " + e.message + "\n" + specHelp(); }
      return build3d(spec, warnings, a, ctx);
    }, { noLive: true });   // Canlı Mod'da ses modeli bu büyük tarifi yazamıyor: make_3d_model kullanılır

  // Canlı Mod için: ses modeli yalnızca ne istendiğini söyler, tarifi metin modeli yazar
  add("make_3d_model", "3D MODEL / TASARIM yapar ve holografik görüntüleyicide açar (uzay mekiği, drone, robot kol, kasa, araç, bina maketi…). Yalnızca ne istendiğini ve varsa ayrıntıları yaz; tarifi Jarvis'in tasarım motoru hazırlar (10-40 sn sürer, bu sırada kısaca 'hazırlıyorum' de).",
    S({ request: P("string", "Ne tasarlanacak, ayrıntılarıyla (ör. 'kanatlı, üç motorlu uzay mekiği, beyaz gövde, siyah burun')"), name: P("string", "Kısa model adı (ör. 'Uzay mekiği')") }, ["request"]),
    async (a, ctx) => {
      const req = String(a.request || a.name || "");
      const got = await designSpec(req, ctx);
      if (typeof got !== "string") return build3d(got.spec, got.warnings, { name: a.name, show: true }, ctx);
      if (/^HATA: (İptal|Ne tasarlan)/.test(got)) return got;
      const tpl = await templateSpec(req + " " + (a.name || ""));
      if (!tpl) return got.replace(/^HATA: Tasarım tarifi oluşturulamadı: /, "HATA: Tasarım motoru modeli çıkaramadı: ") + ". Kullanıcıya nedenini kısaca söyle; biraz sonra yeniden denenebilir.";
      if (a.name) tpl.name = String(a.name);
      const p = parseSpec(tpl);
      const r = await build3d(p.spec, p.warnings, { name: tpl.name, show: true }, ctx);
      const why = got.replace(/^HATA: (Tasarım tarifi oluşturulamadı: )?/, "");
      if (r && typeof r === "object") r.text = `(Tasarım motoru şu an yanıt vermedi: ${why}. Bu yüzden hazır şablondan özgün, sade bir "${tpl.name}" modeli açıldı; kullanıcıya böyle söyle, ayrıntılı tasarımı biraz sonra yeniden isteyebilir.)\n` + r.text;
      return r;
    }, { liveOnly: true });

  add("open_3d", "Kayıtlı bir 3D modeli holografik görüntüleyicide açar (3d/<ad>/model.json). Modeli değiştirmek için önce read_file ile model.json'u oku, sonra design_3d'yi aynı adla düzeltilmiş tarifle çağır.",
    S({ name: P("string", "Modelin adı ya da klasörü"), mode: P("string", "Görünüm", { enum: ["holo", "gold", "solid", "spectrum"] }) }, ["name"]), async (a, ctx) => {
      const all = (await fs.list("3d")).filter((f) => f.path.endsWith("/model.json"));
      const want = slug3d(String(a.name).replace(/^3d\//, "").replace(/\/model\.json$/, ""));
      const f = all.find((x) => x.path === `3d/${want}/model.json`) || all.find((x) => x.path.includes(want));
      if (!f) return `3D model bulunamadı: ${a.name}.` + (all.length ? " Kayıtlı modeller: " + all.map((x) => x.path.split("/")[1]).join(", ") : "");
      let spec;
      try { spec = JSON.parse(f.content ?? (await fs.read(f.path))); } catch (e) { return "model.json okunamadı: " + e.message; }
      ctx.emit({ type: "model3d_show", spec, name: spec.name || a.name, path: f.path.replace(/\/model\.json$/, ""), mode: a.mode });
      return `"${spec.name || a.name}" 3D görüntüleyicide açıldı.`;
    });

  add("home_profile", "EV BİLGİLERİ profili: kullanıcının evini tanıttığı bölümleri okur/günceller (about: ev ve odalar, people: evde yaşayanlar, devices: cihazlar ve akıllı ev, routines: rutinler, preferences: tercihler, notes: diğer). Kullanıcı evini, odalarını, ailesini, evcil hayvanını, cihazlarını ya da alışkanlıklarını anlatınca update ile ilgili bölüme kısa ve düzgün bir satır olarak kaydet (append ekler, replace değiştirir, clear siler). Şifre ve kart bilgisi kaydetme.",
    S({ action: P("string", "show ya da update", { enum: ["show", "update"] }), section: P("string", "Bölüm", { enum: HOME_KEYS }), text: P("string", "Kaydedilecek bilgi (kısa, düzgün cümle)"), mode: P("string", "append | replace | clear", { enum: ["append", "replace", "clear"] }) }, ["action"]),
    async (a, ctx) => {
      const s = ctx.settings;
      if (a.action !== "update") return homeBlock(s.home) || "Ev bilgileri henüz boş. Kullanıcıya evini anlatmasını önerebilirsin.";
      s.home = updateHome(s.home, a.section, a.text, a.mode || "append");
      saveSettings(s);
      if (ctx.pc?.connected) await ctx.pc.api("/api/profile", { method: "PUT", body: profileOf(s), timeout: 8000 }).catch(() => {});
      ctx.emit({ type: "profile_changed", profile: profileOf(s) });
      return `Ev bilgileri güncellendi (${HOME_FIELDS.find(([k]) => k === a.section)[1]}).`;
    });

  add("chemistry", "KİMYA laboratuvarı: (1) molecule — molekülün 3D yapısını holografik görüntüleyicide gösterir (top-çubuk/dolgu, CPK renkleri; PubChem'den, çevrimdışı temel moleküller) ve formül, molar kütle, IUPAC adı, bileşim döndürür; \"kafeinin yapısını göster\", \"glikoz molekülü\". (2) balance — tepkime denkleştirir (\"C3H8 + O2 -> CO2 + H2O\"). (3) mass — formülün molar kütlesi ve kütlece yüzde bileşimi. Sayısal sonuçları bu araçtan al, kafadan hesaplama.",
    S({ task: P("string", "İş", { enum: ["molecule", "balance", "mass"] }), query: P("string", "Molekül adı (Türkçe/İngilizce), formül ya da PubChem CID; balance için tepkime; mass için formül"), show: P("boolean", "Pencerede göster (varsayılan evet)") }, ["task", "query"]),
    async (a, ctx) => {
      const q = String(a.query || "").trim();
      if (a.task === "balance") {
        const r = balanceEq(q);
        if (a.show !== false) ctx.emit({ type: "chem_show", equation: q });
        return `Denkleşmiş tepkime: ${r.plain} (katsayılar ${r.coeffs.join(":")})`;
      }
      if (a.task === "mass") {
        const c = parseFormula(q), M = molarMass(c);
        return `${formulaString(c)}: molar kütle ${M.toFixed(3)} g/mol · bileşim: ` + composition(c).map((x) => `${x.symbol} %${x.percent.toFixed(2)}`).join(", ");
      }
      const m = await fetchMolecule(q, { signal: ctx.signal });
      if (a.show !== false) ctx.emit({ type: "chem_show", molecule: m, query: q });
      return describeMolecule(m) + (a.show !== false ? " · kimya penceresinde 3D gösteriliyor" : "");
    });

  add("physics_sim", "FİZİK simülatörü: sahneyi canlı canlandırır (RK4 sayısal çözüm), kaydırıcılar, canlı grafik ve kapalı formül ↔ ölçülen karşılaştırması gösterir. Sahneler: projectile (eğik atış: v0 m/s, angle °, h0 m, g, drag), pendulum (sarkaç: L m, theta0 °, g, b sönüm), spring (yay-kütle: m kg, k N/m, x0 m, c), orbit (yörünge: r0 AU, vf dairesel hızın katı, M güneş kütlesi), collision (çarpışma: m1, v1, m2, v2, e esneklik), incline (eğik düzlem: angle °, mu, L m, g). Sayısal sonucu (menzil, periyot, son hız…) bu araçtan al.",
    S({ scene: P("string", "Sahne", { enum: Object.keys(PHYS) }), params: P("object", "Parametreler (ör. {\"v0\": 30, \"angle\": 40})"), show: P("boolean", "Pencerede göster (varsayılan evet)") }, ["scene"]),
    async (a, ctx) => {
      const scene = PHYS[a.scene] ? a.scene : physKind(a.scene);
      let given = a.params || {};
      if (typeof given === "string") { try { given = JSON.parse(given); } catch { given = {}; } }   // Gemini boş nesneyi metin yollar
      const params = physParams(scene, given);
      if (a.show !== false) ctx.emit({ type: "phys_show", scene, params });
      return physDescribe(scene, params);
    });

  add("find_places", "Yakındaki yerleri bulur ve HARİTADA gösterir: restoran, kafe, eczane, otel, benzinlik… \"Bana en yakın 5 yıldızlı restoranı bul\", \"yakında açık eczane\", \"Kadıköy'de iyi bir kahveci\" gibi isteklerde kullan. Konum yoksa cihazın konumunu alır. Puan/yorum/adres/uzaklık/yol tarifi döndürür (Gemini anahtarı varsa Google Haritalar verisiyle).",
    S({ query: P("string", "Ne aranıyor, kullanıcının sözleriyle (ör. 'en yüksek puanlı restoran')"), near: P("string", "Belirli bir yer/adres çevresinde (boşsa kullanıcının konumu)"),
      count: P("integer", "Kaç sonuç (varsayılan 5)"), min_rating: P("number", "En düşük puan (ör. 4.5)") }, ["query"]), async (a, ctx) => {
      const res = await findPlaces({ query: a.query, near: a.near || "", count: a.count || 5, minRating: a.min_rating || 0, gemini: ctx.router.gemini, home: ctx.settings.homeLocation || "", signal: ctx.signal });
      ctx.emit({ type: "map_show", title: a.query, center: res.center, places: res.places, source: res.source, here: res.center.source ? res.center : null });
      return placesText(res, a.query);
    });

  add("show_map", "Bir yeri, adresi ya da kullanıcının konumunu haritada gösterir (\"haritada Galata Kulesi'ni göster\", \"neredeyim\").",
    S({ place: P("string", "Yer adı / adres / 'enlem,boylam' (boşsa kullanıcının konumu)"), zoom: P("integer", "Yakınlaştırma 3-18 (varsayılan 15)") }), async (a, ctx) => {
      const c = a.place ? await geocode(a.place) : await getLocation({ home: ctx.settings.homeLocation || "" });
      if (!c) return `"${a.place}" bulunamadı.`;
      ctx.emit({ type: "map_show", title: a.place || "KONUMUNUZ", center: c, places: [], zoom: a.zoom || 15, here: a.place ? null : c });
      return `${c.label || a.place} haritada gösterildi (${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}).`;
    });

  // ------------------------------------------------------- ekran panelleri
  const ITEM = S({
    label: P("string", "satır / gösterge / adım adı"), value: P("string", "değer, ör. '37%', '11,2'"), note: P("string", "kısa açıklama"),
    status: P("string", "liste/zaman çizelgesi durumu", { enum: ["done", "active", "pending", "warn", "fail", "skip"] }),
    max: P("number", "gösterge en büyük değeri"), unit: P("string", "birim"), start: P("number", "zaman çizelgesi başlangıcı"), end: P("number", "bitiş"), progress: P("number", "0..100 ilerleme"),
  }, ["label"]);
  const panelId = (v) => String(v || "").toLocaleLowerCase("tr").replace(/[ıi̇]/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").normalize("NFKD").replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  add("show_panel", "Ekranda bir PANEL açar (Jarvis OS'ta pencere, telefonda sohbet kartı). Göstermek anlatmaktan iyiyse KENDİLİĞİNDEN kullan: karşılaştırma → table; adımlar/kontrol listesi → list; sayılar → stats; zaman içindeki değerler → chart; plan/takvim → timeline; bağlantılar, veri akışı, devre/ağ yapısı → graph (edges: \"A -> B -> C: etiket\"); kod → code (text=kod, lang); cihaz/proje şeması → blueprint (shape: drone, rocket, rover, arm, gear, chip, core; 3D model gösterildiyse \"model\"; items = parça etiketleri); kısa duyuru → text. Aynı id ile çağırmak paneli günceller. Sesli yanıtta panel içeriğini tekrar okuma; \"ekranda gösterdim\" de.",
    S({
      kind: P("string", "panel türü", { enum: Object.keys(PANEL_KINDS).filter((k) => k !== "dal") }), title: P("string", "kısa başlık"),
      text: P("string", "metin / kod / şema açıklaması (satırlar \\n ile)"),
      items: P("array", "list, stats, timeline, sphere ve blueprint (parça) öğeleri", { items: ITEM }),
      columns: P("array", "table sütun başlıkları", { items: { type: "string" } }),
      rows: P("array", "table satırları; her satır 'hücre | hücre | hücre'", { items: { type: "string" } }),
      labels: P("array", "chart x ekseni etiketleri", { items: { type: "string" } }),
      series: P("array", "chart serileri", { items: S({ name: P("string", "seri adı"), values: P("array", "sayılar", { items: { type: "number" } }) }, ["values"]) }),
      edges: P("array", "graph bağlantıları: 'Sensör -> ESP32 -> Bulut', 'ESP32 -> Röle: komut'", { items: { type: "string" } }),
      chart: P("string", "chart biçimi", { enum: ["bar", "line", "area"] }),
      shape: P("string", "blueprint şekli", { enum: ["auto", "model", "core", "drone", "rocket", "rover", "arm", "gear", "chip"] }),
      position: P("string", "yerleşim tercihi", { enum: ["auto", "left", "right", "center", "full"] }),
      subtitle: P("string", "alt başlık"), note: P("string", "alt not"), lang: P("string", "kod dili"), unit: P("string", "birim"),
      id: P("string", "güncellemek/kapatmak için panel kimliği (boşsa başlıktan)"),
      screen: P("string", "auto: varsayılan; second: 2. monitörde aç (açıksa); main: hep ana ekranda", { enum: ["auto", "main", "second"] }),
    }, ["kind", "title"]), (a, ctx) => {
      const raw = { ...a, id: panelId(a.id || a.title) || "panel-" + Date.now().toString(36).slice(-4), screen: { main: 1, second: 2 }[a.screen] || 0 };
      const p = normalizePanel(raw);
      if (p.kind === "table" && !p.rows.length) return "HATA: table için rows gerekli ('a | b | c' satırları).";
      if (p.kind === "chart" && !p.series.length) return "HATA: chart için series gerekli: [{name, values: [sayılar]}].";
      if (p.kind === "graph" && !p.edges.length) return "HATA: graph için edges gerekli: 'A -> B -> C'.";
      ctx.emit({ type: "panel_show", panel: raw });
      const n = p.rows?.length ? `${p.rows.length} satır` : p.items?.length ? `${p.items.length} öğe` : p.edges?.length ? `${p.edges.length} bağlantı` : p.series?.length ? `${p.series.length} seri` : "";
      return `Panel ekranda açıldı: id=${p.id} · ${PANEL_KINDS[p.kind]} · "${p.title}"${n ? ` (${n})` : ""}.`;
    }, { own: true });
  add("close_panel", "Jarvis'in açtığı bir paneli kapatır (id), ya da id=\"all\" ile hepsini. İş bittiğinde ya da kullanıcı \"kapat\", \"temizle\" dediğinde kullan.",
    S({ id: P("string", "panel kimliği ya da 'all'") }), (a, ctx) => {
      const id = !a.id || a.id === "all" ? "all" : panelId(a.id);
      ctx.emit({ type: "panel_close", id });
      return id === "all" ? "Tüm paneller kapatıldı." : `Panel kapatıldı: ${id}.`;
    }, { own: true });

  add("show_media", "Ekranda RESİM ya da VİDEO paneli açar (Jarvis OS'ta pencere; 2. monitör açıksa orada, telefonda kart). Görmek anlatmaktan iyiyse KENDİLİĞİNDEN kullan: bir nesneyi, cihazı, elektronik parçayı, hayvanı, bitkiyi, yeri, yapıyı, gök cismini, bilim olayını ya da projeyi anlatırken query ile resim aç (ör. \"Arduino Uno\", \"Galata Tower\", \"mitochondria\"); bir işin nasıl olduğu (süreç, deney, montaj, hareket) için media=\"video\". Elinde bağlantı varsa urls ver (resim, mp4/webm ya da YouTube). Arama Wikimedia Commons'ta (özgür lisanslı görseller) yapılır; özel adlar ve İngilizce terimler daha iyi sonuç verir. Sesli yanıtta görseli uzun uzun tarif etme; \"ekranda gösteriyorum\" de.",
    S({ query: P("string", "aranacak şey: kısa, özel ad ya da İngilizce terim (ör. 'Raspberry Pi 5')"), media: P("string", "image (resim) ya da video", { enum: ["image", "video"] }),
      urls: P("array", "doğrudan gösterilecek http(s) bağlantıları (en çok 12)", { items: { type: "string" } }), title: P("string", "panel başlığı (boşsa query)"),
      note: P("string", "kısa açıklama"), screen: P("string", "auto: 2. monitör açıksa orada; main: ana ekran; second: 2. monitör", { enum: ["auto", "main", "second"] }), id: P("string", "panel kimliği") }),
    (a, ctx) => {
      const q = String(a.query || "").trim().slice(0, 120);
      const urls = (Array.isArray(a.urls) ? a.urls : []).map((u) => String(u).trim()).filter((u) => /^https?:\/\/\S+$/.test(u)).slice(0, 12);
      if (!q && !urls.length) return "HATA: query (aranacak şey) ya da http(s) urls gerekli.";
      const raw = { kind: "media", media: a.media === "video" ? "video" : "image", title: String(a.title || q || "MEDYA").slice(0, 70), query: q, urls, note: a.note || "",
        id: panelId(a.id || "medya-" + (q || a.title || "")) || "medya-" + Date.now().toString(36).slice(-4), screen: { main: 1, second: 2 }[a.screen] || 0 };
      ctx.emit({ type: "panel_show", panel: raw });
      return `Medya paneli açıldı: id=${raw.id} · ${raw.media === "video" ? "video" : "resim"} · ${urls.length ? urls.length + " bağlantı" : `"${q}" aranıyor (Wikimedia Commons)`}. Kullanıcıya kısaca "ekranda gösteriyorum" de; sonuç bulunamazsa panel bunu yazar.`;
    });

  add("os_control", "Ekranı YÖNETİR; dönen yanıt ekranın gerçek sonucudur, olmadıysa öyle söyle. PROJELER (yapılan projelerin büyük teknik çizimi): projects = hepsini göster; project_open target=\"proje adı\" ya da next|prev|latest; project_view mode=explode (parçalarına ayır)|assemble|render|lines|spin|stop|zoom_in|zoom_out|top|front|side|iso|reset|body (3D gövde)|circuit (devresi); project_run = projeyi çalıştırır (\"ateşle\", \"çalıştır\": efekti varsa ekranda ateşler, yoksa simülatörde çalışır; mode=sim: simülatör; target boşsa ekrandaki proje); project_steps target=start|next|prev|repeat|stop|adım no = montajı adım adım anlatır, dönen adımı kullanıcıya oku; project_part target=\"servo\" = parçayı işaretler, bağlantısını söyler; project_paint color=\"altın\" (ya da \"altın kırmızı\" ana + ikinci renk, \"+kırmızı\" ikinci rengi ekler, \"gerçek\" kendi rengine döner; target=\"gövde\" yalnız o parça) = renderın rengini değiştirir, yalnız ekrandaki önizlemedir. PANELLER: close_window target=\"panel\", clear_screen (hepsini topla), keep_panels (açık kalsın), auto_panels mode=on|task|off, voice_help, hands_free mode=on|off (kesintisiz sesli konuşma). GÜN: brief = günün özeti (hava, hatırlatmalar, yarım kalan iş, sistem) ekranda açılır, dönen metni kullanıcıya söyle; mode=morning (\"günaydın\")|night (\"iyi geceler\")|leave (\"ben çıkıyorum\")|back (\"ben geldim\"); quiet = kendiliğinden konuşmayı susturur (\"beni rahatsız etme\"; n: dakika, boşsa 60; mode=off yeniden açar). UYGULAMA: open_app target (harita, navigasyon, 3d, kimya, fizik, simülatör, web ajanı, projeler, ayarlar), notify (title, text), fullscreen. GENİŞ EKRANDA PENCERELER: close_window, minimize_window, restore_window, focus_window, maximize_window, snap_window (mode: sağa|sola|yukarı|aşağı|ortaya), arrange (mode: collage film gibi dağınık, tile ızgara, focus, reset), minimize_all, switch_desktop n=1-4 (1 ana, 2 proje atölyesi, 3 projeler, 4 veri), move_to_desktop, second_screen (2. monitör), glass (saydamlık: more|less|off), reset_layout, notes. Örnek: \"haritayı aç\" → open_app target=harita; \"bunu parçala\" → project_view mode=explode; \"pencereleri düzenle\" → arrange.",
    S({ action: P("string", "yapılacak iş", { enum: OS_ACTIONS }), target: P("string", "uygulama, pencere, proje ya da parça adı; pencere işlerinde boşsa odaktaki pencere"), n: P("integer", "masaüstü numarası (1-4); quiet için dakika"),
      mode: P("string", "arrange, snap_window, project_view, glass, auto_panels ve brief için biçim", { enum: [...new Set([...ARRANGE_MODES, ...VIEW_MODES, ...DAY_MODES, "sağa", "sola", "yukarı", "aşağı", "ortaya", "more", "less", "on", "task", "off", "fire", "sim"])] }), title: P("string", "bildirim başlığı"), text: P("string", "bildirim metni"), color: P("string", "project_paint için renk: altın, çelik, kırmızı, siyah…") }, ["action"]),
    (a, ctx) => {
      if (!OS_ACTIONS.includes(a.action)) throw new Error("Bilinmeyen eylem: " + a.action);
      const n = Math.round(+a.n || 0), target = String(a.target || "").trim().slice(0, 80); let mode = String(a.mode || "").trim().slice(0, 20);
      if (["switch_desktop", "move_to_desktop"].includes(a.action) && !(n >= 1 && n <= 4)) throw new Error("n 1-4 arası masaüstü numarası olmalı.");
      if (["open_app", "move_to_desktop", "project_part"].includes(a.action) && !target) throw new Error(a.action + " için target (uygulama/pencere/parça adı) gerekli.");
      if (a.action === "notify" && !String(a.title || a.text || "").trim()) throw new Error("notify için title ya da text gerekli.");
      if (a.action === "arrange" && !ARRANGE_MODES.includes(mode)) mode = "collage";
      if (a.action === "project_view" && !VIEW_MODES.includes(mode)) throw new Error("project_view için mode gerekli: " + VIEW_MODES.join(", "));
      const color = String(a.color || (a.action === "project_paint" ? a.text || "" : "")).trim().slice(0, 40); if (a.action === "project_paint" && !color) throw new Error("project_paint için color gerekli (altın, kırmızı, +kırmızı, gerçek…).");
      const cap = (s) => { s = String(s || "").trim(); return s ? s.charAt(0).toLocaleUpperCase("tr") + s.slice(1) + (/[.!?…”]$/.test(s) ? "" : ".") : "Tamam."; };
      // ekran işi yapınca done(sonuç, oldu mu) çağırır; arayüz bağlı değilse (test) beklemeden söylenir
      return new Promise((ok, no) => {
        const t = setTimeout(() => ok("Tamam."), 12000); t.unref?.();
        ctx.emit({ type: "os_control", action: a.action, target, n, mode, color, title: String(a.title || "").slice(0, 60), text: String(a.text || "").slice(0, 240), done: (text, good) => { clearTimeout(t); good === false ? no(new Error(text || "Ekranda yapılamadı.")) : ok(cap(text)); } });
      });
    }, { own: true });

  add("dal", `Dal: Jarvis'in dallı pencere ve kablolardan oluşan programlama dili. Birden çok basamaklı, koşullu, saatli, tekrarlı ya da söze bağlı her istek için kullan ("her sabah 8'de…", "film modu dediğimde…", "yağmur yağacaksa…", "proje bitince…", "önce… sonra…"): program ekranda pencere pencere kurulur, çalışır ve saklanır; sonra kendiliğinden ya da adı söylenince yine çalışır. islem: yap (istek = kullanıcının sözleri; önce bunu dene) · yaz (kod = Dal programı; ilk satır dal "Ad"; aynı ad üzerine yazar) · calistir · dur · listele · goster (kodu) · sil · ac · kapat (kendiliğinden çalışma) · rehber (dilin tamamı ve bütün pencereler).
Örnek kod:
dal "Sabah"
saat 08:00 hafta içi → hava → söyle "Günaydın efendim. {hava}"
hava → eğer yağış > 40 → söyle "Şemsiyenizi alın."
değilse → söyle "Hava güzel."
Yanlış varsa satır numarasıyla döner; düzeltip yeniden gönder.`,
    S({ islem: P("string", "yapılacak iş", { enum: ["yap", "yaz", "calistir", "dur", "listele", "goster", "sil", "ac", "kapat", "rehber"] }), istek: P("string", "islem=yap: kullanıcının sözleri"), kod: P("string", "islem=yaz: Dal programı"), ad: P("string", "dalın adı"), girdi: P("string", "islem=calistir: dala verilecek söz (isteğe bağlı)") }, ["islem"]),
    async (a, ctx) => { if (!ctx.dal) throw new Error("Dallar bu sayfada hazır değil."); const r = await ctx.dal.arac(a, { signal: ctx.signal }); if (!r.ok) throw new Error(r.text); return r.text; }, { own: true });

  add("voice_control", "Jarvis'in KENDİ SESİNİ değiştirir (konuşma sesi; cihazın ses seviyesi DEĞİL). action: status = şu anki ses; list = kullanılabilir sesler (önce kullanıcının klonladıkları; voice verilirse kitaplıkta arar); use = engine ve/veya voice adıyla sese geç (voice=\"klon\": kullanıcının klon sesi); speed = konuşma hızı (0.6-1.5, faster, slower, normal); timbre = J.A.R.V.I.S. tınısı (voice: jarvis | oda | kapalı). engine: cartesia, fish, pc (PC'deki ses), device (cihazın sesi), model (Canlı Mod'da modelin kendi sesi). where=\"live\" yalnız Canlı Mod'da konuşan sesi seçer. Değişiklik hemen geçerlidir: yanıtını yeni sesinle verirsin.",
    S({ action: P("string", "yapılacak iş", { enum: ["status", "list", "use", "speed", "timbre"] }), engine: P("string", "ses motoru (boş: seçili olan)", { enum: ["cartesia", "fish", "pc", "edge", "device", "model"] }), voice: P("string", "ses adı, 'klon' ya da arama sözü"), speed: P("string", "hız: sayı, faster, slower, normal"), where: P("string", "live: yalnız Canlı Mod sesi", { enum: ["live"] }) }, ["action"]),
    (a, ctx) => new Promise((ok, no) => {
      const t = setTimeout(() => no(new Error("Ses ayarı yanıt vermedi.")), 30000); t.unref?.();
      ctx.emit({ type: "voice_control", action: String(a.action || "status"), engine: String(a.engine || ""), voice: String(a.voice || "").slice(0, 80), speed: String(a.speed || ""), where: String(a.where || ""), done: (text, good) => { clearTimeout(t); good === false ? no(new Error(text)) : ok(text); } });
    }), { own: true });

  /** Ekrana iş verir, sonucunu bekler: { type, …data, done(yazı, oldu mu) }. */
  const viaScreen = (ctx, type, data, ms = 20000) => new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error("Ekran yanıt vermedi.")), ms); t.unref?.();
    ctx.emit({ type, ...data, done: (text, good) => { clearTimeout(t); good === false ? no(new Error(text || "Yapılamadı.")) : ok(text || "Tamam."); } });
  });
  const pcTool = async (ctx, name, args) => { const r = await ctx.pc.callTool(name, args); if (r.ok === false) throw new Error(r.text); return r.text; };
  add("jarvis_settings", `Jarvis'in KENDİ AYARLARI (kullanıcı "bana patron de", "daha az şaka yap", "beni duymuyorsun", "ChatGPT Live'a geç", "temayı değiştir", "arayüz sesini kıs" deyince hemen kullan). action: list = bütün ayarlar ve şu anki değerleri; get = tek ayar; set = değiştir (key + value). Konuşma sesi ve hızı için voice_control, panel/pencere düzeni için os_control kullanılır. where boş: bu cihazın ayarı (yalnız PC'de olan ayar PC'de değişir); "pc": bilgisayardaki Jarvis'inki. API anahtarı, şifre, uzaktan erişim ve güvenlik ayarları buradan değişmez. Ayarlar: ${options.guide()}`,
    S({ action: P("string", "yapılacak iş", { enum: ["list", "get", "set"] }), key: P("string", "ayar adı (listedeki)"), value: P("string", "yeni değer: açık/kapalı, sayı, metin ya da listedeki seçenek"), where: P("string", "hangi cihazın ayarı (boş: buradaki)", { enum: ["phone", "pc"] }) }, ["action"]),
    async (a, ctx) => {
      const action = ["list", "get", "set"].includes(a.action) ? a.action : "list", value = String(a.value ?? "").slice(0, 700);
      let key = ""; if (a.key) key = options.find(a.key) || String(a.key).slice(0, 60);
      const far = a.where === "pc" || (options.table()[key] && !options.onPhone(key));
      if (!far) return viaScreen(ctx, "jarvis_settings", { action, key, value });
      if (!ctx.pc) throw new Error("Bu ayar bilgisayardaki Jarvis'in; PC şu an bağlı değil.");
      return pcTool(ctx, "jarvis_settings", { action, key, value, where: "pc" });
    }, { own: true });
  add("live_control", "Açık Canlı Mod'un kendisini yönetir: camera_on = kamerayı aç (kullanıcıyı ya da çevreyi görürsün), camera_off = kapat, camera_flip = ön/arka kamera değiştir, mute = mikrofonu bir süre kapat (\"beş dakika beni dinleme\"; minutes, en çok 60; süre dolunca kendiliğinden açılır), status = kamera/mikrofon/yapay zekâ durumu. Canlı Mod'u kapatmak için end_live; Gemini ↔ ChatGPT geçişi için jarvis_settings (live_provider).",
    S({ action: P("string", "yapılacak iş", { enum: ["status", "camera_on", "camera_off", "camera_flip", "mute"] }), minutes: P("number", "mute için süre (dakika)") }, ["action"]),
    (a, ctx) => viaScreen(ctx, "live_control", { action: String(a.action || "status"), minutes: Number(a.minutes) || 5 }), { own: true, inLive: true });
  add("delegate_task", "Düşünme, kod yazma ya da birçok adım isteyen işi (devre/Arduino projesi, program, uzun yazı, araştırma, karşılaştırma) telefondaki bütün araçları kullanan güçlü ajana verir. Konuşma beklemez: iş arka planda sürer, bitince sonuç sana gelir. Görevi kullanıcının verdiği bütün ayrıntılarla, eksiksiz tarif et.",
    S({ task: P("string", "Görev tanımı") }, ["task"]), (a, ctx) => {
      if (!ctx.work) throw new Error("Bu cihazda görev verilemiyor.");
      return ctx.work(String(a.task || ""), { signal: ctx.signal, note: ctx.note });
    }, { liveOnly: true });
  add("background_tasks", "Arka planda SÜREN İŞLER (proje, 3D model, araştırma, web ajanı): action=list durumlarını söyler (\"ne durumda?\", \"bitti mi?\"), cancel durdurur. which: iş numarası ya da adından bir söz; boş = hepsi.",
    S({ action: P("string", "yapılacak iş", { enum: ["list", "cancel"] }), which: P("string", "iş no ya da adı") }), async (a, ctx) => {
      const J = ctx.jobs, w = localWebAgent()?.status?.(), web = w?.active ? w : null, which = String(a.which || ""), low = which.toLocaleLowerCase("tr");
      const far = ctx.pc ? await pcTool(ctx, "background_tasks", { action: a.action || "list", which }).catch(() => "") : "";
      if (a.action === "cancel") {
        const names = (J ? J.cancel(J.find(which)) : []).map((j) => j.title);
        if (web && (!which || /web|ajan/.test(low))) { localWebAgent().stop("kullanıcı durdurdu"); names.push("web ajanı"); }
        if (names.length || far) return [names.length ? "Durduruldu: " + names.join(", ") : "", far].filter(Boolean).join("\n");
        throw new Error(which ? `“${which}” adında süren bir iş yok.` : "Durdurulacak bir iş yok.");
      }
      const rows = [J?.summary(), web ? `web ajanı: ${web.goal || ""} — adım ${web.step || 0}` : "", far && !/süren bir iş yok/.test(far) ? "PC: " + far : ""].filter(Boolean);
      return rows.join("\n") || "Şu an arka planda süren bir iş yok.";
    }, { own: true });

  // ------------------------------------------------------- kendini geliştirme (PC'siz)
  add("upgrade_self", "KENDİNİ GELİŞTİR: kullanıcının istediği yeni özelliği (arayüz widget'ı) yazar, bu cihazda testlerini çalıştırır, canlı önizleme gösterir ve \"Kurayım mı?\" diye sorar; ONAYSIZ ASLA kurmaz. Örnek: \"arayüze pomodoro sayacı ekle\", \"sağ üste alışkanlık takipçisi koy\". KURULU bir uzantıyı değiştirmek için upgrade_list'teki slug'ı ver: mevcut kod güncellenir, veriler korunur. Arka planda çalışır; hemen döner.",
    S({ request: P("string", "İsteğin ayrıntılı tarifi (konum, görünüm, davranış)"), slug: P("string", "Kısa ad; kurulu uzantıyı güncellemek için onun slug'ı") }, ["request"]), (a) => {
      const up = localUpgrader();
      if (!up) return "HATA: kendini geliştirme hazır değil.";
      const job = up.start(a.request, a.slug || "");
      return `Başladım (${job.base ? "kurulu '" + job.slug + "' güncelleniyor" : "'" + job.slug + "' yazılıyor"}). Plan → kod → testler; geçince önizleme gösterip "Kurayım mı?" diye soracağım, onaysız kurulmaz. Kullanıcıya bunu kısaca söyle ve bitir.`;
    });
  add("upgrade_list", "Bu cihazda kurulu uzantıları (Jarvis'e sonradan eklenen özellikleri) ve süren geliştirme işlerini listeler.", S({}), () => {
    const items = localExtensions().map((m) => `- ${m.slug}: ${m.title || ""} v${m.version || "1.0.0"} (${m.enabled ? "açık" : "kapalı"})`);
    const jobs = [...(localUpgrader()?.jobs.values() || [])].filter((j) => !["installed", "rejected", "failed"].includes(j.status)).map((j) => `* iş ${j.slug}: ${j.status} — ${j.message}`);
    return [...items, ...jobs].join("\n") || "Kurulu uzantı yok.";
  });
  add("upgrade_manage", "Bir uzantıyı yönetir: disable (gizle), enable (göster), remove (sil), rollback (önceki sürüme dön).",
    S({ slug: P("string", "Uzantının slug'ı"), action: P("string", "disable | enable | remove | rollback") }, ["slug", "action"]), (a, ctx) => {
      if (!["disable", "enable", "remove", "rollback"].includes(a.action)) return "HATA: action disable/enable/remove/rollback olmalı.";
      if (!manageLocal(a.slug, a.action)) return `'${a.slug}' bulunamadı${a.action === "rollback" ? " (yedek yok)" : ""}.`;
      ctx.emit({ type: "extensions_changed" });
      return `${extSlug(a.slug)}: ${a.action} tamam.`;
    }, { confirm: (a) => (a.action === "remove" ? `'${a.slug}' uzantısı silinecek.` : null) });

  // ---------------------------------------------------------- yol tarifi / navigasyon
  const place = async (q, ctx, near) => {
    const home = ctx.settings.homeLocation || "", work = ctx.settings.workLocation || "";
    const ll = /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(q) ? { lat: +q.split(",")[0], lng: +q.split(",")[1], label: q } : null;
    if (ll) return ll;
    const saved = savedPlace(q, { home, work });
    if (saved === null) throw new Error(/^(iş|ofis|work)/i.test(q) ? "İş adresi kayıtlı değil. Kullanıcıdan adresi iste ya da Ayarlar → İş konumu." : "Ev adresi kayıtlı değil. Kullanıcıdan adresi iste ya da Ayarlar → Ev konumu.");
    const g = await geocode(saved || q, { near });
    if (!g) throw new Error(`"${q}" bulunamadı; daha açık bir adres/yer adı dene.`);
    return { ...g, label: saved ? (/^(iş|ofis|work)/i.test(q) ? "İş" : "Ev") : g.label.split(",").slice(0, 2).map((x) => x.trim()).join(", ") };
  };
  add("get_directions", "Yol tarifi ve mesafe/süre (Google Haritalar gibi): \"İstanbul'a kaç km\", \"Kadıköy'e nasıl giderim\", \"eve ne kadar sürer\", \"yürüyerek kaç dakika\". Konumu cihazdan kendisi alır (kullanıcıya konum SORMA). Araç/yürüyüş/bisiklet rotası, Türkçe adım adım tarif, kuş uçuşu mesafe döndürür; rotayı navigasyon ekranında gösterir. Toplu taşıma için Google/Apple Haritalar bağlantısı verir.",
    S({ destination: P("string", "Hedef: yer adı, adres, 'enlem,boylam', 'eve' ya da 'işe'"), origin: P("string", "Başlangıç (boşsa kullanıcının konumu)"),
      mode: P("string", "driving (araç, varsayılan) | walking (YALNIZCA kullanıcı yürüyerek derse) | cycling (bisiklet) | transit (toplu taşıma)"), show: P("boolean", "Rotayı ekranda göster (varsayılan true)") }, ["destination"]), async (a, ctx) => {
      const from = a.origin ? await place(a.origin, ctx) : await getLocation({ home: ctx.settings.homeLocation || "" });
      const to = await place(a.destination, ctx, from);
      const mode = normMode(a.mode), straight = haversine(from, to) * 1000;
      if (a.show !== false) ctx.emit({ type: "nav_show", to, from, mode });
      if (mode === "transit") return `${to.label}: kuş uçuşu ${fmtDist(straight)}. Toplu taşıma rotası (hat/saat) için Google Haritalar: ${externalLinks(from, to, "transit").google}`;
      const routes = await getRoutes(from, to, mode, { signal: ctx.signal });
      const [r, ...alts] = routes;
      let txt = (routes.switchedFrom ? `Yürüyerek ${fmtDist(routes.walkDistance)}, çok uzak: araç rotası verildi.\n` : "") + routeSummary(r, { toLabel: to.label, straight });
      if (alts.length) txt += `\nAlternatif: ${alts.map((x) => `${fmtDist(x.distance)} / ${Math.round(x.duration / 60)} dk`).join("; ")}`;
      if (from.source === "ip") txt += "\n(Not: konum IP'den yaklaşık alındı; kesin değil.)";
      return txt + (a.show !== false ? "\nRota navigasyon ekranında gösterildi; kullanıcı BAŞLAT'a basabilir." : "");
    });
  add("start_navigation", "Adım adım sesli NAVİGASYONU başlatır (\"beni Galata Kulesi'ne götür\", \"eve navigasyon başlat\", \"en yakın Burger King'e götür\"). \"En yakın …\" isteğinde destination'a isteği olduğu gibi yaz (ör. \"en yakın Burger King\"): araç kullanıcının çevresindeki EN YAKIN şubeyi seçer. GPS ile canlı takip, sesli yönlendirme, rotadan çıkınca yeniden hesaplar.",
    S({ destination: P("string", "Hedef: yer adı, adres, 'en yakın …', 'enlem,boylam', 'eve' ya da 'işe'"), mode: P("string", "driving (varsayılan) | walking (YALNIZCA kullanıcı yürüyerek derse) | cycling | transit") }, ["destination"]), async (a, ctx) => {
      const from = await getLocation({ home: ctx.settings.homeLocation || "" }).catch(() => null);
      const to = await place(a.destination, ctx, from);
      const mode = normMode(a.mode);
      ctx.emit({ type: "nav_show", to, from, mode, start: true });
      return `${to.label} için ${mode === "transit" ? "toplu taşıma rotası Google Haritalar'da açılacak" : "navigasyon başlatıldı; sesli yönlendirme açık"}.${from?.source === "ip" ? " (Konum izni yok gibi; GPS iznini açmasını söyle.)" : ""}`;
    });
  add("where_am_i", "Kullanıcının şu anki konumunu adresiyle söyler (\"neredeyim\", \"şu an hangi sokaktayım\").", S({}), async (a, ctx) => {
    const c = await getLocation({ home: ctx.settings.homeLocation || "", timeout: 12000 });
    const r = await reverseGeocode(c).catch(() => null);
    ctx.emit({ type: "map_show", title: "KONUMUNUZ", center: { ...c, label: r?.label || c.label }, places: [], zoom: 16, here: c });
    return `${r?.label || c.label} (${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}${c.accuracy ? `, ±${c.accuracy} m` : ""}${c.source === "ip" ? ", IP'den yaklaşık" : ""}).`;
  });

  add("open_url", "Bir adresi yeni sekmede/ilgili uygulamada açar (https://, maps:, tel:, mailto:).", S({ url: P("string", "Adres") }, ["url"]), (a) => {
    const u = /^[a-z]+:/i.test(a.url) ? a.url : "https://" + a.url;
    window.open(u, "_blank"); return "Açıldı: " + u;
  });

  add("show_plan", "Çok adımlı bir görevin adımlarını kullanıcıya canlı kontrol listesi olarak gösterir.", S({ steps: P("array", "Adımlar", { items: P("string", "Adım") }), title: P("string", "Başlık") }, ["steps"]), (a, ctx) => {
    const steps = (a.steps || []).map(String).filter(Boolean).slice(0, 20).map((text, i) => ({ text, status: i ? "pending" : "active" }));
    ctx.state.plan = { title: a.title || "", steps };
    ctx.emit({ type: "plan", ...ctx.state.plan });
    return `Plan gösterildi (${steps.length} adım). 1. adımla başla; bitince update_plan çağır.`;
  });
  add("update_plan", "Plan adımının durumunu günceller (index 1'den başlar).", S({ index: P("integer", "Adım no"), status: P("string", "Durum", { enum: ["active", "done", "failed", "skipped"] }), note: P("string", "Not") }, ["index"]), (a, ctx) => {
    const plan = ctx.state.plan; if (!plan) return "Önce show_plan çağır.";
    const i = Number(a.index) - 1, st = plan.steps[i]; if (!st) return "Geçersiz adım.";
    st.status = a.status || "done"; if (a.note) st.note = a.note;
    if (["done", "skipped"].includes(st.status) && plan.steps[i + 1]?.status === "pending") plan.steps[i + 1].status = "active";
    ctx.emit({ type: "plan", ...plan });
    return `Adım ${a.index}: ${st.status}.`;
  });

  // Kalıcı ajanda (agenda.js): uygulama kapanınca kaybolmaz, PC bağlıysa PC'deki listeyle ortaktır.
  const agendaOf = (ctx) => ctx.agenda || (ctx.agenda = new Agenda({ fire: (x) => ctx.emit({ type: "reminder", text: x.text }) }).start());
  add("set_reminder", "Hatırlatma ya da alarm kurar; zamanı gelince Jarvis sesle ve bildirimle söyler, uygulama kapansa da kaybolmaz (kapalıyken geçen, açılınca söylenir). Zamanı when ile ver: \"2026-12-28 09:00\", \"yarın 9\", \"18:30\", \"20 dakika sonra\", \"cuma 14:00\". Kısa süreler için minutes ya da seconds da olur. repeat: daily (her gün), weekdays (hafta içi), weekly, monthly. kind=\"brief\": o saatte hatırlatma yerine günlük brifing verilir (\"her sabah 8'de brifing ver\"). Kullanıcı bir randevu, sınav, son tarih ya da \"unutmayayım\" dediği bir şey anlatırsa kurmayı kendin öner. message kısa olsun (\"Diş hekimi\", \"Çayı kapatın\").",
    S({ message: P("string", "ne hatırlatılacak"), when: P("string", "ne zaman (tarih-saat ya da söz)"), minutes: P("number", "kaç dakika sonra"), seconds: P("number", "kaç saniye sonra"), repeat: P("string", "tekrar", { enum: ["daily", "weekdays", "weekly", "monthly"] }), kind: P("string", "brief: günlük brifing", { enum: ["brief"] }) }, ["message"]), async (a, ctx) => {
      if (globalThis.Notification && Notification.permission === "default") { try { Notification.requestPermission(); } catch { /* */ } }
      return agendaTool(agendaOf(ctx), "set_reminder", a);
    });
  add("reminders", "Kurulu hatırlatmalar: action=\"list\" sıradakileri zamanlarıyla verir (\"hatırlatmalarım neler\"), action=\"cancel\" siler (which: adı, sıra numarası ya da \"hepsi\").",
    S({ action: P("string", "yapılacak iş", { enum: ["list", "cancel"] }), which: P("string", "silinecek hatırlatma: ad, numara ya da hepsi") }), (a, ctx) => agendaTool(agendaOf(ctx), "reminders", a));

  // ---------------------------------------------------------- Raspberry Pi
  add("pi_status", "Raspberry Pi durumu (model, sıcaklık, bellek, IP).", S({}), async (_, ctx) => JSON.stringify(await piFetch(ctx, "/info", { timeout: 15000 })));
  add("pi_run", "Raspberry Pi'de bash komutu çalıştırır.", S({ command: P("string", "Bash komutu"), timeout: P("integer", "Saniye") }, ["command"]),
    async (a, ctx) => shellText(await piFetch(ctx, "/run", { method: "POST", body: { cmd: a.command, timeout: a.timeout || 120 } })),
    { confirm: (a) => (DANGER.test(a.command || "") ? "Pi'de tehlikeli olabilecek komut" : null) });
  add("pi_python", "Raspberry Pi'de Python kodu çalıştırır (gpiozero, sensörler). background=true sürekli çalıştırır.", S({ code: P("string", "Python kodu"), background: P("boolean", "Arka planda sürekli") }, ["code"]),
    async (a, ctx) => shellText(await piFetch(ctx, "/python", { method: "POST", body: { code: a.code, background: !!a.background } })));
  add("pi_gpio", "Raspberry Pi GPIO (BCM). write: 0/1, pwm: 0..1, servo: -1..1, read.", S({ pin: P("integer", "BCM pin"), action: P("string", "İşlem", { enum: ["write", "pwm", "servo", "read"] }), value: P("number", "Değer") }, ["pin", "action"]),
    async (a, ctx) => JSON.stringify(a.action === "read" ? await piFetch(ctx, `/gpio/${a.pin}`, { timeout: 15000 }) : await piFetch(ctx, "/gpio", { method: "POST", body: { pin: a.pin, action: a.action, value: a.value ?? 1 }, timeout: 15000 })));
  add("pi_write_file", "Raspberry Pi'ye dosya yazar.", S({ path: P("string", "Yol, ör. ~/proje/main.py"), content: P("string", "İçerik") }, ["path", "content"]),
    async (a, ctx) => JSON.stringify(await piFetch(ctx, "/file", { method: "POST", body: { path: a.path, content: a.content } })));
  add("pi_camera", "Raspberry Pi kamerasından fotoğraf çeker ve görür.", S({}), async (_, ctx) => {
    const bytes = await piFetch(ctx, "/camera.jpg?w=1024&h=576", { binary: true, timeout: 30000 });
    return { text: "Kamera görüntüsü ekte.", images: [{ data: b64(bytes), mime: "image/jpeg" }] };
  });

  // ------------------------------------------------- kamera + reklam (PC'siz de çalışır)
  let lastPhoto = null;
  add("camera_snapshot", "Bu cihazın kamerasıyla fotoğraf çeker ve görür (\"kameraya bak\", \"elimde ne var\"). facing: environment (arka) / user (ön).",
    S({ facing: P("string", "Kamera", { enum: ["environment", "user"] }), countdown: P("integer", "Geri sayım (sn)") }), async (a, ctx) => {
      const live = ctx?.liveFrame?.();   // Canlı Mod kamerası zaten açık: ikinci kez açma, o anki görüntüye bak
      const url = live ? "data:image/jpeg;base64," + live.data : await captureCamera({ facing: a.facing || "environment", countdown: a.countdown ?? 3 });
      lastPhoto = { url, at: Date.now() };
      return { text: "Kamera fotoğrafı ekte. Gördüğünü kısaca anlat.", images: [{ data: url.split(",")[1], mime: "image/jpeg" }] };
    }, { own: true });
  add("ad_create", "SİNEMATİK REKLAM FİLMİ: ürünün fotoğrafını çeker (ya da son çekileni kullanır), senaryo yazar, seslendirir, efektli filmi oluşturup video olarak verir (~1 dk). Önce kullanıcıdan ürünü kameraya göstermesini iste. aspect: 16:9 yatay, 9:16 Reels/TikTok, 1:1 gönderi.",
    S({ product: P("string", "Ürün adı (biliniyorsa)"), style: P("string", "Stil, ör. sinematik premium / enerjik spor / lüks"), seconds: P("integer", "Süre 10-45 sn"), aspect: P("string", "Biçim", { enum: ["16:9", "9:16", "1:1"] }), new_photo: P("boolean", "Yeni fotoğraf çek") }),
    async (a, ctx) => {
      const seconds = Math.max(10, Math.min(45, a.seconds || 20));
      if (a.new_photo || !lastPhoto || Date.now() - lastPhoto.at > 600000) lastPhoto = { url: await captureCamera({ countdown: 3 }), at: Date.now() };
      const prompt = AD_PROMPT(seconds, a.style || "sinematik, premium", a.product);
      const r = await ctx.router.chat([{ role: "user", text: prompt, images: [{ data: lastPhoto.url.split(",")[1], mime: "image/jpeg" }] }], { tier: "smart", signal: ctx.signal });
      const m = /\{[\s\S]*\}/.exec(r.text || "");
      if (!m) return "Senaryo üretilemedi, tekrar deneyin.";
      let data; try { data = JSON.parse(m[0]); } catch { data = JSON.parse(m[0].replace(/,\s*([}\]])/g, "$1")); }
      const script = normalizeScript(data, seconds, a.product);
      const voice = await ctx.router.gemini?.tts?.(script.voiceover, { signal: ctx.signal }).catch(() => null);
      const res = await renderAd({ script, image: lastPhoto.url, voice, aspect: a.aspect || "16:9" });
      return `Reklam hazır (${script.duration.toFixed(0)} sn, ${voice ? "seslendirmeli" : "seslendirmesiz"}): ekranda oynuyor, "İndir" düğmesiyle kaydedilebilir (${res.name}). Ürün: ${script.product} — "${script.tagline}". Kullanıcıya kısaca söyle.`;
    });

  // ---------------------------------------------------------------- PC
  add("pc_task", "Bilgisayardaki Jarvis'e görev gönderir ve sonucunu bekler: PC kontrolü (uygulama açma, tıklama, yazma), kod yazıp çalıştırma, Arduino derleme/karta yükleme, dosya işlemleri. Görevi açık ve eksiksiz yaz.",
    S({ task: P("string", "PC'de yapılacak görev") }, ["task"]), async (a, ctx) => {
      if (!ctx.pc) return "PC bağlı değil. PC'de Jarvis'i açın ve bu cihazı eşleştirin (⇄ düğmesi).";
      return ctx.pc.task(a.task);
    });
  return T;
}
