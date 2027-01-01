// Arayüz katmanı: sohbet, plan, reaktör, onay, ekran, ayarlar, eşleştirme, projeler.
// main.js'ten gelen `app` nesnesi eylemleri sağlar; burada yalnızca DOM işleri vardır.
import { buildCore, blip, sweepSound, soundsOn, setSounds } from "./hud.js";
import { sfx, play, fireSound } from "./sfx.js";
import { DEFAULT_PROVIDERS, fs, memory, histKey, historyPlan } from "./store.js";
import { GeminiProvider, OpenAIProvider } from "./llm.js";
import { makeZip } from "./zip.js";
import { HOME_FIELDS } from "./persona.js";
import { RemoteInput, DEFAULT_PAD } from "./remote-input.js";
import { ExtensionHost, previewFrame } from "./extensions.js";
import { captureCamera, renderAd } from "./adstudio.js";
import { GLASS, Workshop } from "./workshop.js";
import { PanelHost, dalOlcek, dalPaneli, searchMedia } from "./panels.js";
import { panelVar } from "./dal/canli.js";
import { panelBoy } from "./dal/panel-ui.js";
import { presetSpec } from "./panel-spec.js";
import { qrSvg, pairLink, parsePairLink, scanQR } from "./phone.js";
import { spectralSphere, dictation, filmTheme, setFilmTheme } from "./film.js";
import { Bench, BENCH_TOOLS } from "./os-bench.js";
import { Director, toolLabel, autoMode, setAutoMode } from "./os-director.js";
import { screenControl, ACTION_TR } from "./os-control.js";
import { findProject } from "./os-projects.js";
import { Deck } from "./os-deck.js";
import { SceneDirector } from "./os-scenes.js";
import { Pano } from "./dal/pano.js";
import { TUR, malzemeBul } from "./dal/dugum.js";
import { malzemeDali } from "./dal/soz.js";
import { sade } from "./dal/deger.js";
import { labelText, whenText } from "./agenda.js";
import { loadRules, hintLines } from "./os-voice.js";
import { loadPC } from "./pc-voice.js";
import { perfMode, setPerfMode } from "./perf.js";
import { openSimulator } from "./sim/panel.js";
import { simulate, formatSummary, pickSimFile } from "./sim/index.js";
import { openMap, getLocation, setTileSource, TILE_SOURCES } from "./maps.js";
import { webAgentPanel } from "./webagent-ui.js";
import { camPip } from "./livecam.js";
import { summary as xferSummary } from "./transfer.js";
import { readAttachment, splitFiles, MAX_FILES } from "./attach.js";
import { bindVoice, voiceFields } from "./voice-ui.js";
import { bindGpt, gptFields } from "./gpt-ui.js";

const model3d = () => import("./model3d/viewer.js");  // three.js yalnızca 3D açılınca yüklenir
const BINARY = /\.(png|jpe?g|gif|webp|stl|glb|mp4|webm|zip|bin|hex|elf)$/i;

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ------------------------------------------------------------- markdown
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
}
export function md(text) {
  const parts = String(text || "").split(/```/);
  let html = "";
  parts.forEach((p, i) => {
    if (i % 2 === 1) {
      const nl = p.indexOf("\n");
      const lang = nl > 0 ? p.slice(0, nl).trim() : "";
      const code = nl > 0 ? p.slice(nl + 1) : p;
      html += `<pre><button class="copy">kopyala</button><code data-lang="${esc(lang)}">${esc(code.replace(/\n$/, ""))}</code></pre>`;
      return;
    }
    if (parts.length > 1) p = p.replace(i > 0 ? /^\n+/ : /$^/, "").replace(i < parts.length - 1 ? /\n+$/ : /$^/, "");
    const lines = esc(p).split("\n");
    let inList = false, inTable = false;
    for (const line of lines) {
      if (/^\s*\|.*\|\s*$/.test(line)) {
        if (/^\s*\|[\s\-:|]+\|\s*$/.test(line)) continue;
        if (!inTable) { html += "<table>"; inTable = true; }
        html += "<tr>" + line.trim().slice(1, -1).split("|").map((c) => `<td>${inline(c.trim())}</td>`).join("") + "</tr>";
        continue;
      } else if (inTable) { html += "</table>"; inTable = false; }
      const li = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
      if (li) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${inline(li[1])}</li>`;
        continue;
      } else if (inList) { html += "</ul>"; inList = false; }
      const h = line.match(/^(#{1,4})\s+(.*)/);
      if (h) { html += `<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`; continue; }
      html += line.trim() ? inline(line) + "<br>" : "<br>";
    }
    if (inList) html += "</ul>";
    if (inTable) html += "</table>";
  });
  return html.replace(/(<br>){3,}/g, "<br><br>");
}
/** Yalnızca güvenli SVG öğeleri (bağlantı şeması): script/olay/yabancı nesne yok. */
export function safeSvg(svg) {
  const doc = new DOMParser().parseFromString(String(svg), "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.nodeName !== "svg") return null;
  const bad = /^(script|foreignObject|iframe|image|use|a|animate|set)$/i;
  (function walk(n) {
    for (const c of [...n.children]) {
      if (bad.test(c.nodeName)) { c.remove(); continue; }
      for (const at of [...c.attributes]) if (/^on/i.test(at.name) || /href/i.test(at.name)) c.removeAttribute(at.name);
      walk(c);
    }
  })(root);
  for (const at of [...root.attributes]) if (/^on/i.test(at.name)) root.removeAttribute(at.name);
  root.classList.add("wiring");
  return document.importNode(root, true);
}

const STATE_LABEL = { idle: "HAZIR", thinking: "DÜŞÜNÜYOR", acting: "UYGULUYOR", listening: "DİNLİYOR", speaking: "KONUŞUYOR",
  transcribing: "ANLIYOR", processing: "İŞLİYOR", offline: "BAĞLANTI YOK", connecting: "BAĞLANIYOR", error: "HATA", live: "CANLI" };
const SRC_LABEL = { voice: "🎤 sesli", ios: "📱 iPhone/iPad", live: "◉ canlı", tray: "tepsi", hotkey: "kısayol" };
const WOKWI_NEW = { uno: "arduino-uno", leonardo: "arduino-uno", nano: "arduino-nano", mega: "arduino-mega", esp32: "esp32", esp32s3: "esp32-s3", esp8266: "esp32", pico: "pi-pico" };
const QUICK = [
  ["Ekranda ne var?", "Ekranımda ne var? Kısaca anlat."], ["Hava durumu", "Bugün hava nasıl?"],
  ["Arduino projesi", "Arduino Uno ile ultrasonik sensörlü mesafe ölçer projesi yap: kod, bağlantı şeması ve malzeme listesi."],
  ["Python oyunu", "Python ile basit bir yılan oyunu yaz ve kaydet."], ["Spotify'ı aç", "Spotify'ı aç ve müzik çal."],
  ["Pi durumu", "Raspberry Pi durumunu göster."], ["Sistem bilgisi", "Bilgisayarın CPU, RAM ve disk durumu nedir?"],
  ["🧭 Navigasyon", "#nav"], ["🌐 Web ajanı", "#web"], ["3D model", "Bana 3D bir masa lambası tasarla ve göster."],
  ["🧪 Kimya", "#chem"], ["⚛ Fizik", "#phys"],
];

/** Sistem bildirimi. Telefonda (ana ekrana eklenmiş uygulama) bildirimi servis çalışanı gösterir; sayfa kendisi gösteremez. */
async function sysNotify(body) {
  if (!globalThis.Notification || Notification.permission !== "granted") return; const o = { body, icon: "icons/icon-192.png", tag: "jarvis-hatirlatma" };
  try { const r = await navigator.serviceWorker?.getRegistration?.(); if (r?.showNotification) { await r.showNotification("Jarvis", o); return; } } catch { /* aşağıdaki yol */ }
  try { new Notification("Jarvis", o); } catch { /* bildirim yok: ses ve ekran yeter */ }
}

export function initUI(app) {
  const messages = $("#messages"), activity = $("#activity"), input = $("#input");
  setFilmTheme(filmTheme());
  const reactor = buildCore($("#core"));
  const sphere = spectralSphere($("#sphere"), { compact: matchMedia("(max-width: 760px)").matches });
  const band = dictation($("#dictation"), { onType: () => play("type"), hide: () => (document.body.classList.contains("deck-half") ? 8000 : 16000) });
  const core = {
    setLevel(v) { reactor.setLevel(v); sphere.setLevel(v); },
    setMode(m) { reactor.setMode(m); sphere.setMode(m); },
  };
  const S = { status: "idle", voice: "idle", live: null, conn: "connecting", current: null, step: -1, attachments: [],
    confirm: null, livePartial: { user: null, assistant: null }, screenOn: false, plan: null, lastFrame: 0 };
  // arayüz sesleri: mikrofon açıkken (Canlı Mod / dinleme) sus, Jarvis konuşurken yalnızca kısa ve kısık
  sfx.hot = () => (S.live?.active || ["listening", "transcribing"].includes(S.voice) ? 2 : S.voice === "speaking" ? 1 : 0);

  // ---------------------------------------------------------- reaktör
  function refreshCore() {
    let st = S.status;
    const lv = S.live?.active ? S.live.state : null;
    if (S.conn === "offline") st = "offline";
    else if (lv && lv !== "off" && st === "idle") st = lv === "connecting" ? "thinking" : lv;
    else if (["listening", "transcribing"].includes(S.voice)) st = "listening";
    else if (S.voice === "speaking" && st === "idle") st = "speaking";
    const wrap = $("#core-wrap");
    wrap.dataset.state = st;
    wrap.classList.toggle("live", !!S.live?.active); deck?.live(!!S.live?.active && (S.live.where === "device" || !app.isRemote()));
    core.setMode(st);
    const hearing = S.live?.active && S.liveHear && (st === "listening" || st === "speaking");
    wrap.classList.toggle("hearing", !!hearing);
    $("#status-text").textContent = S.live?.active && st !== "offline" ? "CANLI · " + (hearing ? "DUYUYORUM" : STATE_LABEL[lv === "connecting" ? lv : st] || st) : STATE_LABEL[st] || st;
    $("#btn-stop").classList.toggle("hidden", !(S.status === "thinking" || S.status === "acting" || S.voice === "speaking" || S.live?.state === "speaking"));
    $("#btn-mic").classList.toggle("on", S.voice === "listening");
    const lb = $("#btn-live");
    lb.classList.toggle("on", !!S.live?.active && S.live.state !== "connecting");
    lb.classList.toggle("busy", S.live?.state === "connecting");
    $("#btn-cam").classList.toggle("hidden", !S.live?.active || S.live.state === "connecting");
    $("#btn-cam").classList.toggle("on", !!S.cam?.on);
    $("#live-tele").textContent = S.live?.active ? (S.live.where === "device" ? "CİHAZDA · " : "PC · ") + (STATE_LABEL[S.live.state] || S.live.state).toUpperCase() : "KAPALI";
  }
  const sub = (t) => ($("#status-sub").textContent = t || "");

  // -------------------------------------------------------------- sohbet
  const chatBox = $("#chat");
  const scroll = () => { chatBox.scrollTop = chatBox.scrollHeight; };
  /** Kısa yanıt (tek paragraf, biçimsiz): Jarvis OS'ta filmdeki gibi camgöbeği kutuda büyük harfle görünür. */
  const shortBox = (el, text) => { const t = String(text || "").trim(); el.classList.toggle("short", el.classList.contains("assistant") && !!t && t.length <= 170 && !/[\n`*#|<>[\]]|https?:/.test(t)); };
  function addMsg(role, text, extra = {}) {
    $("#welcome").classList.add("hidden");
    const el = document.createElement("div");
    el.className = `msg ${role}`;
    const src = extra.source && !["ui", "local"].includes(extra.source) ? SRC_LABEL[extra.source] || extra.source : "";
    if (src) el.innerHTML = `<div class="src">${esc(src)}</div>`;
    const body = document.createElement("div");
    body.className = "body";
    body.innerHTML = role === "user" ? userHtml(text) : md(text);
    el.appendChild(body);
    el._raw = text; shortBox(el, text);
    if (role === "user" || role === "assistant") el.dataset.k = histKey({ role, text });
    messages.appendChild(el);
    while (messages.children.length > 200) messages.firstChild.remove();
    scroll();
    return el;
  }
  const sys = (t) => addMsg("system", t);
  /** Kullanıcı balonu: eklenen dosyaların içeriği gösterilmez, adı çip olarak görünür. */
  function userHtml(text) {
    const { text: rest, files } = splitFiles(text);
    const chips = files.map((f) => `<span class="att-chip">${/\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f.name) ? "🖼" : "📄"} ${esc(f.name)}${f.lines ? ` · ${f.lines} satır` : ""}</span>`).join("");
    return (/\n|```/.test(rest) ? md(rest) : inline(esc(rest))) + (chips ? `<div class="att-chips">${chips}</div>` : "");
  }
  function ensureAssistant() {
    if (!S.current) { S.current = addMsg("assistant", ""); S.current._raw = ""; S.current.classList.add("typing"); }
    return S.current;
  }
  function setText(el, text) {
    el._raw = text; el.querySelector(".body").innerHTML = el.classList.contains("user") ? userHtml(text) : md(text); shortBox(el, text);
    if (el.dataset.k !== undefined) el.dataset.k = histKey({ role: el.classList.contains("user") ? "user" : "assistant", text });
    scroll();
  }
  messages.addEventListener("click", (e) => {
    if (e.target.classList.contains("copy")) {
      navigator.clipboard?.writeText(e.target.nextElementSibling.textContent);
      e.target.textContent = "kopyalandı ✓";
      setTimeout(() => (e.target.textContent = "kopyala"), 1500);
    }
  });
  function livePartial(role, text) {
    let el = S.livePartial[role];
    if (!el) { el = S.livePartial[role] = addMsg(role, "", { source: role === "user" ? "live" : "" }); el.classList.add("live-partial"); el._raw = ""; }
    setText(el, el._raw + text);
  }
  function liveFinal(role, ev) {
    const el = S.livePartial[role];
    S.livePartial[role] = null;
    if (el) { el.classList.remove("live-partial"); setText(el, ev.text); return el; }
    return addMsg(role, ev.text, { source: ev.source });
  }

  function welcome(info, needKey = false) {
    const w = $("#welcome");
    w.innerHTML = `<h2 style="font:600 14px var(--mono);letter-spacing:.3em;color:var(--ice)">İYİ GÜNLER EFENDİM</h2>
      <p>${esc(info)}</p>
      ${needKey ? `<div class="gem-key hud-box">
        <label for="w-gem">GEMINI API ANAHTARI <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">ücretsiz al ↗</a></label>
        <div class="gem-row"><input id="w-gem" type="password" placeholder="AIza…" autocomplete="off" autocapitalize="off" spellcheck="false">${navigator.clipboard?.readText ? '<button class="btn" id="w-gem-paste">Yapıştır</button>' : ""}<button class="btn primary" id="w-gem-save">Kaydet ve başla</button></div>
        <div class="muted" id="w-gem-out">Anahtar almak 1 dakika: <b>ücretsiz al ↗</b> → Google hesabıyla giriş → <b>Create API key</b> → kopyala → buraya <b>Yapıştır</b>. Sohbet, PC kontrolü, Canlı Mod ve oyun modu Gemini ile çalışır.</div></div>` : ""}
      <div class="row" style="justify-content:center;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn ${needKey ? "" : "primary"}" data-w="settings">Ayarları aç</button>${app.mode === "device" ? '<button class="btn" data-w="pair">📷 PC\'ye bağlan (QR)</button><button class="btn" data-w="restore" title="Eski telefondan ya da PC\'den aldığınız Jarvis yedek dosyası">📂 Yedekten yükle</button>' : '<button class="btn" data-w="pair">📱 Telefona kur</button>'}</div>
      ${app.mode === "device" ? '<p class="muted" style="font-size:11px">Verileriniz başka cihazdaysa: PC\'ye bağlanınca oradaki sohbet ve hafıza buraya kendiliğinden gelir; eski telefondan geçiyorsanız orada Ayarlar → <b>Verilerimi aktar</b> → <b>Yedek dosyası indir</b>, burada <b>Yedekten yükle</b>.</p><div class="muted" id="w-restore-out"></div>' : ""}`;
    w.classList.remove("hidden");
    w.querySelector('[data-w="settings"]').onclick = () => openSettings();
    const p = w.querySelector('[data-w="pair"]'); if (p) p.onclick = () => openPair();
    const rs = w.querySelector('[data-w="restore"]');
    if (rs) rs.onclick = async () => {
      const out = $("#w-restore-out");
      try {
        if (out) out.textContent = "Yedek dosyası seçin…";
        const r = await app.transfer.restore();
        if (!r) { if (out) out.textContent = ""; return; }
        // sohbet ekranı yüklenen geçmişle dolunca karşılama kartı kapanır: sonucu sohbete yaz
        sys("📂 Yedek yüklendi: " + xferSummary(r) + (r.keys?.length ? " Hazırım; yazın, mikrofona dokunun ya da CANLI ile konuşun." : ""));
      } catch (e) { if (out) out.textContent = "✗ " + (e.message || e); }
    };
    const paste = w.querySelector("#w-gem-paste");
    if (paste) paste.onclick = async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { $("#w-gem").value = t; $("#w-gem-save").click(); } } catch { $("#w-gem").focus(); } };
    const save = w.querySelector("#w-gem-save");
    if (save) {
      const go = async () => {
        const key = $("#w-gem").value.trim(), out = $("#w-gem-out");
        if (!key) { out.textContent = "Anahtarı yapıştırın (aistudio.google.com/apikey)."; return; }
        save.disabled = true; out.textContent = "Kaydediliyor ve deneniyor…";
        try {
          const r = await app.setGeminiKey(key);
          if (r.ok) { out.textContent = `✓ Gemini hazır (${r.model || "gemini"}, ${r.ms} ms).`; setTimeout(() => welcome(app.mode === "host" ? "Yazın, “Jarvis” deyin ya da CANLI düğmesiyle ekranı birlikte görelim." : "Yazın, mikrofona dokunun ya da CANLI ile sürekli sohbet edin."), 1200); }
          else out.textContent = "✗ Anahtar kaydedildi ama deneme başarısız: " + (r.error || "");
        } catch (e) { out.textContent = "✗ " + (e.message || e); }
        save.disabled = false;
      };
      save.onclick = go;
      $("#w-gem").addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    }
  }

  // ----------------------------------------------------------- aktivite
  function actStart(ev) {
    const a0 = Object.values(ev.args || {}).find((v) => typeof v === "string") || "";
    band.line(`› ${toolLabel(ev.name)}${a0 && a0.length < 200 ? ": " + a0.slice(0, 48) : ""}`);
    const el = document.createElement("div");
    el.className = "act run";
    el.id = "act-" + ev.id;
    const args = Object.entries(ev.args || {}).map(([k, v]) => { const x = typeof v === "string" ? v : JSON.stringify(v); return `${k}: ${x.length > 300 ? x.slice(0, 300) + "…" : x}`; }).join("\n");
    el.innerHTML = `<div class="name">${esc(ev.name)}<span class="t"></span></div><div class="args">${esc(args)}</div>`;
    activity.prepend(el);
    while (activity.children.length > 80) activity.lastChild.remove();
    sub("› " + toolLabel(ev.name).toLocaleLowerCase("tr"));
  }
  /** Yapay zekâya gitmeden uygulanan ekran komutu da aktivitede görünür (araç çağrısı sürüyorsa satırı zaten vardır). */
  function actNote(name, args, ok) {
    if ([...activity.querySelectorAll(".act.run .name")].some((e) => e.textContent.startsWith("os_control"))) return;
    const el = document.createElement("div"); el.className = "act " + (ok ? "ok" : "fail"); el.innerHTML = `<div class="name">${ok ? "✓" : "✗"} ${esc(name)}<span class="t">${new Date().toLocaleTimeString("tr", { hour12: false })}</span></div><div class="args">${esc(args)}</div>`;
    activity.prepend(el); while (activity.children.length > 80) activity.lastChild.remove();
  }
  function actEnd(ev) {
    const el = document.getElementById("act-" + ev.id);
    if (!el) return;
    el.className = "act " + (ev.ok ? "ok" : "fail");
    el.querySelector(".name").innerHTML = `${ev.ok ? "✓" : "✗"} ${esc(ev.name)}<span class="t">${ev.elapsed ?? ""}s</span>`;
    el.title = String(ev.result || "").slice(0, 600);
    if (!ev.ok) blip(220, .09, .035, "square");
  }

  /** Arka planda süren iş (konuşma sürerken): SES penceresinde ve aktivitede tek satır; ilerledikçe güncellenir. */
  function jobLine(ev) {
    S.jobs ||= new Map();
    const run = ev.state === "running", secs = Math.round(ev.elapsed || 0), was = S.jobs.get(ev.id);
    let el = document.getElementById("job-" + ev.id);
    if (!el) { el = document.createElement("div"); el.id = "job-" + ev.id; activity.prepend(el); }
    el.className = "act " + (run ? "run" : ev.state === "done" ? "ok" : "fail");
    el.innerHTML = `<div class="name">${run ? "⏳" : ev.state === "done" ? "✓" : "✗"} arka plan · ${esc(ev.title)}<span class="t">${run ? "" : secs + "s"}</span></div><div class="args">${esc(run ? ev.note || "başladı" : { done: "tamamlandı", failed: "yapılamadı", cancelled: "durduruldu" }[ev.state] || "")}</div>`;
    if (run) S.jobs.set(ev.id, ev); else S.jobs.delete(ev.id);
    if (!was || !run || was.note !== ev.note) band.line(run ? `⏳ ${ev.title}${ev.note ? " — " + ev.note.slice(0, 60) : ""}` : `${ev.state === "done" ? "✓" : "✗"} ${ev.title} · ${secs} sn`);
    if (!was && run) ws?.notify({ title: "ARKA PLANDA", text: ev.title, kind: "live", quiet: true, ttl: 4000 });
    if (!run && was) ws?.notify({ title: ev.state === "done" ? "İŞ TAMAMLANDI" : ev.state === "failed" ? "İŞ YAPILAMADI" : "İŞ DURDURULDU", text: ev.title, kind: ev.state === "failed" ? "error" : "live", quiet: true, ttl: 6000 });
  }
  const setTheme = (film) => { setFilmTheme(film); deck?.sync(); };

  // ---------------------------------------------------------------- plan
  function renderPlan(p) {
    S.plan = p;
    const box = $("#plan");
    if (!p?.steps?.length) { box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    $("#plan-title").textContent = p.title || "";
    const label = { pending: "BEKLİYOR", active: "SÜRÜYOR", done: "TAMAM", failed: "HATA", skipped: "ATLANDI" };
    $("#plan-list").innerHTML = p.steps.map((s) => `<li class="${esc(s.status)}"><span>${esc(s.text)}${s.note ? `<span class="note">${esc(s.note)}</span>` : ""}</span><span class="st">${label[s.status] || ""}</span></li>`).join("");
    const act = $("#plan-list li.active"); act?.scrollIntoView({ block: "nearest" });
    if (p.steps.every((s) => ["done", "skipped", "failed"].includes(s.status))) setTimeout(() => { if (S.plan === p) box.classList.add("hidden"); }, 12000);
  }

  /** os_control: Jarvis ekranı yönetir (proje sahnesi, paneller, pencereler, masaüstleri). Sonucu isteyene geri bildirir. */
  async function osControl(ev) {
    let text = "", ok = true;
    try { text = await screen.run(ev); } catch (e) { ok = false; text = e.message || String(e); }
    ws?.log(ok ? "sys" : "err", "OS · " + (ev.action || "") + " · " + text);
    if (ev.action !== "notify") actNote("ekran · " + (ACTION_TR[ev.action] || ev.action || ""), text, ok);
    if (!ok && ev.action === "notify" && !ws?.on) { ok = true; text = "bildirim sohbete yazıldı"; sys("✦ " + [ev.title, ev.text].filter(Boolean).join(": ")); }
    else if (!ok && !ev.id) sys("◇ " + text);
    sendScreen();   // önce yeni ekran durumu: hemen ardından gelen "servoyu göster" yeni projede aransın
    if (ev.id) app.mediaResult(ev.id, { text, ok });
    ev.done?.(text, ok);
  }
  // İsteği kim yaptıysa onun cihazı çeker: telefondan yazıldıysa telefon, PC'den/sesle ise PC penceresi
  function mediaMine(ev) {
    if (ev.here) return true;   // bu cihazın kendi Jarvis'i istedi
    return ev.prefer === "remote" ? app.isRemote() && app.sentRecently() : !app.isRemote();
  }

  // --------------------------------------------------- kendini geliştirme
  const web = webAgentPanel(app, { sys, sub });
  const camErr = (e) => addMsg("error", "⚠ Kamera: " + (e?.name === "NotAllowedError" ? "izin verilmedi (Ayarlar → Safari/Tarayıcı → Kamera)" : e?.message || e));
  const pip = camPip({
    onFlip: () => app.liveCamFlip?.().catch(camErr),
    onClose: () => app.liveCamera?.(false).catch(camErr),
    onComment: (v) => { app.liveCamComment?.(v); sub(v ? "💬 kendiliğinden yorum açık" : "💬 kendiliğinden yorum kapalı"); },
  });
  const ext = typeof document !== "undefined" ? new ExtensionHost({ app, notify: (t, speak) => { sys(t); if (speak) app.say(t.replace(/^🧩 /, "")); } }) : null;
  // bu cihazda (PC'siz) kurulmuş uzantılar açılışta yüklensin
  if (ext) setTimeout(() => ext.reload(), 1200);
  function upgradeProgress(ev) {
    let el = document.getElementById("up-" + ev.id);
    if (!el) {
      el = document.createElement("div");
      el.id = "up-" + ev.id; el.className = "act upgrade";
      activity.prepend(el);
    }
    const st = { writing: "yazılıyor", fixing: "düzeltiliyor", testing: "test", waiting: "onay bekliyor", installed: "kuruldu", rejected: "kurulmadı", failed: "başarısız" }[ev.status] || ev.status;
    el.classList.toggle("ok", ev.status === "installed");
    el.classList.toggle("err", ev.status === "failed");
    el.innerHTML = `<div class="name">🧩 ${esc(ev.slug)} · ${esc(st)}<span class="t">${esc(ev.engine || "")}</span></div><div class="args">${esc(ev.step || "")}${ev.detail ? " — " + esc(ev.detail) : ""}${ev.total ? ` · ${ev.passed}/${ev.total} test` : ""}</div>`;
  }

  // ----------------------------------------------------- ATÖLYE (tam ekran)
  const ws = typeof document !== "undefined" ? new Workshop({ onExit: () => $("#btn-ws")?.classList.remove("on") }) : null;
  if (ws) ws.home = () => app.settings?.homeLocation || "";   // DÜNYA penceresindeki ev işareti
  const addCard = (el) => { $("#welcome").classList.add("hidden"); messages.appendChild(el); while (messages.children.length > 200) messages.firstChild.remove(); scroll(); };
  // PROJE TEZGÂHI: yapılan projelerin canlı teknik çizimi (Jarvis OS'un ve telefonun sahnesi aynı tezgâhı çizer)
  const bench = new Bench({
    projects: () => app.projects(), read: (p, f) => app.readProjectFile(p, f),
    // "ateşle" sesi telefonda da çalar; mikrofon açıkken yankı yapmasın diye kısılır
    sound: (n, x) => { if (n === "fire") { fireSound({ c: x.c, f: x.f, k: x.k, dots: x.dots.length, loud: (sfx.hot?.() || 0) >= 2 ? 0.35 : 1 }); navigator.vibrate?.([700, 60, 90, 40, 700]); } else if (ws?.on) play(n); },
    onChange: (b, why) => { if (why === "fire") return; if (why === "project") app.akis?.projeDegisti(); if (why === "project") { ws?.s2Project(); if (ws?.on) ws.code?.fresh(); director.stage(); } deck?.changed(why); screenChanged(); },
  });
  bench.onCmd = (a, arg) => ws?.s2Send({ t: "view", a, arg });
  // TELEFON SAHNESİ: Jarvis OS kapalıyken (telefon, dar pencere) aynı pencereler sohbetin üstünde durur
  const deck = typeof document !== "undefined" ? new Deck({ host: $("#core-wrap"), ws, bench, mic: () => $("#btn-mic").click(), onClose: (id) => { panels.close(id, { soft: true }); director.closed(id); } }) : null;
  if (ws) ws.onCode = (...a) => deck?.code(...a);
  // Jarvis'in kendi açtığı paneller: Jarvis OS'ta pencere, telefonda sahne, klasik temada sohbet kartı
  const panels = new PanelHost({ workshop: ws, addCard, deck });
  const working = () => S.status === "thinking" || S.status === "acting" || S.tools > 0 || ["thinking", "acting"].includes(S.live?.active ? S.live.state : "");
  // OTOMATİK PANEL YÖNETMENİ: göreve göre (ve boştayken) panelleri Jarvis kendisi açar, iş bitince toplar
  const director = new Director({
    show: (p, { from }) => panels.show(p, { auto: true, from: ws?.on ? ws.sourceOf(from) : "" }),
    close: (id) => panels.close(id),
    max: () => (ws?.on ? (innerWidth >= 1500 ? 4 : 2) : 2),
    ctx: () => ({
      phone: !ws?.on, busy: working(), bench, reminders: app.care?.rows(), planShown: !!ws?.on && ws.visible("comms"), tele: ws?.tele, procs: ws?.procs,
      idleOk: !document.hidden && !input.value && !S.confirm && (ws?.on ? ws.vd === 1 && !ws.desk?.querySelector(".ws-app:not(.hidden)") : !!deck?.idleOk()),
    }),
  });
  // SAHNE YÖNETMENİ: ekran işe göre yeniden kurulur (proje · konuşma · bağlantı ağı · sonuç), iş bitince açılış düzenine döner
  let touchAt = performance.now(); if (typeof document !== "undefined") for (const k of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(k, () => { touchAt = performance.now(); }, { passive: true, capture: true });
  const scenes = new SceneDirector({
    set: (name, o) => (ws?.on ? ws.scene(name, o) : deck?.on() ? deck.stage?.(name, o) ?? false : false),
    ctx: () => ({ dal: dalDurumu(), ok: !document.hidden && (ws?.on ? ws.ready && ws.vd === 1 && !ws.desk?.querySelector(".ws-app:not(.hidden)") : !!deck?.on()), live: !!S.live?.active, busy: working(), panels: panels.open().filter((e) => !e.idle && !e.s2).length, away: performance.now() - touchAt }),
  });
  if (ws) {
    ws.scenes = scenes; let day = null, dayT = 0;   // GÜNÜNÜZ penceresi ve ağdaki kutu: sıradaki iş, hava, kaldığınız yer
    ws.day = () => { const t = Date.now(), c = app.care; if (!c || t - dayT < 2000) return day; dayT = t; const f = c.facts(), n = (f.agenda || []).filter((x) => x.at > t && x.kind !== "brief").sort((a, b) => a.at - b.at)[0]; return (day = { next: n ? { at: n.at, text: labelText(n.text), when: whenText(n.at, t) } : null, weather: f.weather, project: f.project, last: bench.prj && !bench.prj.sample ? bench.prj.name : "" }); };
  }
  // ------------------------------------------------------- DAL: dallı pencerelerle programlar. Jarvis OS'ta sahne, telefonda ve klasik görünümde tam ekran sayfa
  const DAL_PROJE = new Set(["kapla", "render", "patlat", "birleştir", "döndür", "ateşle", "simüle", "yap"]); let dalSayfa = null;
  const dalSecenek = () => ({ resim: () => { bench.tick(performance.now() / 1000); return bench.mini(176, 148); }, projeler: () => bench.list.filter((p) => !p.sample).map((p) => p.name), sozle: (t) => app.send(t, []) });
  /** Sahne yönetmeni için: ekrandaki program çalışıyor mu, çalışan basamak projenin kendisinde mi */
  function dalDurumu() {
    const d = app.dal, P = ws?.dal; if (!d || !P) return null; const k = d.sahne?.kosu, on = !!k?.calisiyor; let proje = false;
    if (on) { const D = [...k.durum], tur = (id) => TUR.get(k.by.get(id)?.tur)?.grup; proje = D.some(([id, s]) => s.durum === "is" && Date.now() - s.t0 > 700 && DAL_PROJE.has(k.by.get(id)?.tur)) || (D.some(([id, s]) => s.durum === "tamam" && DAL_PROJE.has(k.by.get(id)?.tur)) && D.every(([id, s]) => (s.durum !== "is" && s.durum !== "bekle") || tur(id) === "eylem")); }   // sonuç ekrandayken geriye yalnız söz kaldıysa proje önde kalır
    return { calisan: on, proje, sayi: d.L.size, dokunus: Date.now() - P.dokunus };
  }
  /** "titanyum yap": filmdeki gibi malzeme projeye kabloyla bağlanır, kaplanır, render alınır. Renkler ve parça boyama hemen uygulanır. */
  function dalMalzeme(ad) {
    const d = app.dal, p = bench.prj, m = malzemeBul(ad); if (!d || !m || !p || p.sample || document.hidden || !(ws?.on ? ws.dal : deck?.dal) || sade(ad).replace(/\b(rengi|kaplama|renk)\b/g, "").trim() !== sade(m.soz)) return "";
    d.calistir({ ad: m.ad, kod: malzemeDali(p.name.replace(/["“”{}]/g, "'"), m) }, { elle: true }).then((r) => { if (!r.ok && !r.durduruldu) bildir(r.text); }); return `${m.ad} bağlanıyor efendim.`;
  }
  /** Proje akışının (js/akis.js) ekranı: çizim öne gelir; görünmüyorsa film odaları atlanır, iş yine yapılır */
  const proje = {
    sahne() { director?.settle(true); if (ws?.on) { if (ws.vd !== 1) ws.setDesk(1); scenes.on("project"); } else if (deck?.on()) { if (document.body.dataset.tab !== "chat") setTab("chat"); deck.scene(); } },
    gorunur: () => !document.hidden && (ws?.on ? ws.ready && !ws.wins.get("proje")?.hidden : !!deck?.on()), dalAcik: () => !document.hidden && !!(ws?.on ? ws.ready && ws.dal : deck?.dal), panel: (p) => panels.show(p), zeka: () => beyin > 0,
  };
  /** Dallar ekranını açar: Jarvis OS'ta sol monitör, yoksa tam ekran sayfa */
  function dalAc() {
    if (!app.dal) return; if (ws?.on) { ws.dalAc(); return; } if (dalSayfa) return; const host = document.createElement("div"); host.id = "dal-sayfa"; host.setAttribute("role", "dialog"); host.setAttribute("aria-label", "Dallar");
    dalSayfa = new Pano(app.dal, { ...dalSecenek(), kapat: dalKapat }); dalSayfa.host = host; host.append(dalSayfa.el); document.body.append(host); dalSayfa.baslat(); play("open");
  }
  /** Bir programı düzenleyicide açar (panelin altındaki DÜZENLE) */
  function dalDuzenle(id) { const d = app.dal, r = d?.L.get(id); if (!r) return; d.goster(id); if (ws?.on) { if (ws.vd !== 1) ws.setDesk(1); scenes.on("kur"); } else dalAc(); }
  /** Dal panelleri: program kendi penceresini kurar; değerleri js/dal/canli.js okur, js/dal/panel-ui.js çizer */
  dalPaneli((id) => {
    const d = app.dal; if (!d || (!d.hazir && !String(id).startsWith("~"))) return null; const c = d.canli(id); if (!c || !panelVar(c.p)) { setTimeout(() => panels.close("dal-" + id), 0); return null; } if (!c.ilk) d.panelAc(c.id, { elle: false, sessiz: true });
    return { canli: c, duzenle: String(id).startsWith("~") ? null : dalDuzenle, ara: (q) => searchMedia(q, "image", { limit: 3 }) };
  });
  panels.onDal = (id) => app.dal?.panelKapat(id);
  function dalPaneli_(ev) {
    const id = "dal-" + ev.id, e = panels.panels.get(id), ad = ev.ad || "Panel"; if (ev.sessiz || (ev.yenile && (!e || e.closed || e.p.title === ad))) return; const B = panelBoy(ev.canli.m), A = ws?.on ? ws.area() : { w: innerWidth, h: innerHeight }, u = dalOlcek(null);
    panels.show({ id, kind: "dal", title: ad, dal: ev.id, boy: [Math.min((B.w * u * 100) / A.w, A.w > 2200 ? 46 : 66), Math.min((B.h * u * 100) / A.h, 90)] });
  }
  function dalKapat() { if (ws?.on) { ws.scenes?.birakDal(); return; } if (!dalSayfa) return; const p = dalSayfa; dalSayfa = null; p.taslak(true); p.birak(); p.host.remove(); }
  /** main.js: programlar hazır */
  function dalBagla(d) {
    if (ws) { ws.dallar = d; ws.dalO = { ...dalSecenek(), kapat: dalKapat }; if (ws.on) ws.dalKoy(); } deck?.dalBagla(d, dalAc, dalSecenek());
    const gorunur = () => !document.hidden && (ws?.on ? ws.ready && ws.vd === 1 && !!ws.dal : !!dalSayfa);
    d.o.projeVar = (ad) => { const p = bench.list[findProject(bench.list, ad)], w = String(ad).split(/\s+/).filter((x) => x.length > 2); return p && !p.sample && w.length && w.every((x) => findProject([p], x) >= 0) ? p.name : ""; };
    d.o.hazirlik = (s, signal) => (gorunur() ? new Promise((ok) => { const t = setTimeout(ok, Math.min(1700, 500 + s.p.dugum.length * 165)); signal?.addEventListener("abort", () => { clearTimeout(t); ok(); }); }) : null);
    d.on((ev) => {
      if (ev.tur === "panel") return dalPaneli_(ev); if (ev.tur === "panel-kapat") { const e = panels.panels.get("dal-" + ev.id); if (e && !e.closed) panels.close("dal-" + ev.id); return; } if (ev.tur === "liste" && d.hazir) panels.dalGeri();
      if (ev.tur === "sahne" || ev.tur === "goster-liste") { if (ws?.on) { if (ws.vd !== 1) ws.setDesk(1); scenes.on("kur"); } else if (ev.tur !== "sahne" || ev.ac) { if (!app.isRemote() || app.sentRecently()) dalAc(); } else if (!dalSayfa) { deck?.dalGoster(true); deck?.dalGoster(false); } }   // telefonda yeni kurulan dal sahnede görünür; düzenleyici istenince açılır
      else if (ev.tur === "basladi" && !ev.derin) { if (ws?.on) scenes.on(ev.elle ? "dal" : "tetik"); else if (!dalSayfa) deck?.dalGoster(true, ev.elle); ws?.log("cmd", `DAL · ${ev.ad}`); } else if (ev.tur === "bitti" && !ev.derin) { deck?.dalGoster(false); ws?.log(ev.sonuc.ok ? "ok" : "err", `DAL · ${ev.ad} · ${ev.sonuc.durduruldu ? "durduruldu" : ev.sonuc.ok ? "tamam" : ev.sonuc.text.split("\n")[0].slice(0, 90)}`); }
    });
  }
  const drawDraft = (p) => bench.draft(p).then(() => director.project(bench.prj)).catch((e) => console.warn("Taslak çizilemedi:", e));
  panels.onClosed = (id) => { director.closed(id); if (id.startsWith("dal-")) app.dal?.panelKapat(id.slice(4)); };
  // dikte bandı 2. monitörde de aynı anda akar
  if (ws) { const own = { ...band }; for (const k of Object.keys(own)) band[k] = (...a) => { own[k](...a); ws.s2Send({ t: "say", k, a }); }; }
  const screen = screenControl({ ws, bench, panels, director, deck, files: () => openProjects(), tab: (t) => { if (document.body.dataset.tab !== t) setTab(t); }, handsFree: (on) => app.handsFree(on), voice: (o) => app.voiceRun(o), care: () => app.care, onGuide: () => screenChanged(), malzeme: (ad) => dalMalzeme(ad), onStage: () => scenes.on("project"),
    // projenin kendi girdileriyle (düğme, algılayıcı) simülatör
    simulate: (p) => { const c = p.code?.find((x) => /\.ino$/i.test(x.name)) || p.code?.[0]; if (!c) throw new Error("Bu projede çalıştırılacak kod yok, efendim."); const raw = (f) => (p.src?.files || []).find((x) => x.name === f), net = p.circuit || p.net;
      const go = (d) => simOpen({ name: p.name, kind: /\.py$/i.test(c.name) ? "pi" : "arduino", board: net?.board || p.board || p.src?.board || "uno", code: c.text, file: c.name, diagram: d, inputs: p.sim?.inputs || [], components: net?.comps, connections: net?.conns });
      const f = raw("diagram.json"); if (f) app.readProjectFile(p.src, f).then((t) => { let d = null; try { d = JSON.parse(t); } catch { /* şemasız */ } go(d); }).catch(() => go(null)); else go(null);
      return `${p.name} simülatörde çalışıyor.`; } });
  loadRules().then(() => { if (ws) ws.hints = hintLines(); if (deck) deck.hints = hintLines(true); loadPC(); });
  // ekran durumu Jarvis'e bildirilir: "bunu parçala", "ekrandaki proje", "paneli kapat" sözlerini anlasın
  let stateT = 0, stateS = "";
  function screenChanged() { clearTimeout(stateT); stateT = setTimeout(sendScreen, 350); }
  function sendScreen() { clearTimeout(stateT); const st = screen.state(), sig = JSON.stringify(st); if (sig === stateS) return; stateS = sig; app.screenState?.(st); }
  if (typeof document !== "undefined") { for (const [t, on] of [[document, "visibilitychange"], [window, "focus"], [window, "blur"]]) t.addEventListener(on, screenChanged); }
  const QUIET_TOOLS = /^(os_control|show_panel|close_panel|load_tools|show_plan|update_plan|current_time|remember|voice_control|jarvis_settings)$/;   // ekranı kendisi yöneten araçlar ağ sahnesini açmaz
  /** Görev olayları: proje araçları sahnede kurulur, yönetmen panelleri açar. */
  function stageEvents(ev) {
    if (app.isRemote() && !app.sentRecently()) return;   // telefonda yalnız telefondan verilen görevler sahneye gelir
    if (ev.screen || ev.session === "screen") return;   // ekran komutu bir görev değildir
    if (ev.type === "tool_start") { S.tools = (S.tools || 0) + 1; if (!QUIET_TOOLS.test(ev.name)) scenes.on(BENCH_TOOLS[ev.name] ? "project" : "tool"); if (BENCH_TOOLS[ev.name]) bench.startWork(ev.name, ev.args || {}); }
    else if (ev.type === "tool_end") { S.tools = Math.max(0, (S.tools || 0) - 1); if (bench.work?.tool === ev.name) bench.endWork(ev.ok !== false); }
    else if (ev.type === "user_message" || (ev.type === "assistant_message" && ev.final)) S.tools = 0;
    if (ev.type === "user_message" || (ev.type === "live_transcript" && ev.role === "user")) { scenes.on("say"); if (ws) ws.orbCue = true; }
    director.handle(ev);
  }
  if (ws) {
    const wsBtn = $("#btn-ws");
    const toggleWs = () => { if (!ws.on && !Workshop.fits()) return sys("Atölye için daha geniş bir ekran gerekir (PC ya da iPad yatay)."); ws.toggle(); wsBtn?.classList.toggle("on", ws.on); };
    if (wsBtn) { wsBtn.onclick = toggleWs; wsBtn.hidden = !Workshop.fits(); }
    addEventListener("keydown", (e) => { if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "a") { e.preventDefault(); toggleWs(); } });
    addEventListener("resize", () => { if (wsBtn) wsBtn.hidden = !Workshop.fits() && !ws.on; });
    ext.mount = (x) => (ws.on && x.position !== "fullscreen" && !x.click_through ? ws.extWindow(x) : null);
    ext.unmount = (slug) => ws.removeExt(slug);
    ws.extMount = () => ext.remountAll();
    // Jarvis OS: başlat menüsündeki uygulamalar ve komut kutusu
    const navOpen = () => import("./nav.js").then((n) => n.openNav({ home: app.settings?.homeLocation || "", work: app.settings?.workLocation || "", speak: (t) => app.navSpeak?.(t) }));
    ws.setApps([
      { id: "chat", title: "SOHBET", icon: "✉", open: () => { ws.show("comms", true); setTimeout(() => input.focus(), 30); } },
      { id: "live", title: "CANLI MOD", icon: "◉", open: () => $("#btn-live").click() },
      { id: "map", title: "HARİTA", icon: "⌖", open: () => getLocation({ home: app.settings?.homeLocation || "", allowGps: true }).then((c) => openMap({ title: "KONUMUNUZ", center: c, places: [], here: c, zoom: 15 }))
        .catch((e) => { sys("🗺 " + e.message); return openMap({ title: "TÜRKİYE", center: { lat: 39, lng: 35.2, overview: true }, zoom: 6 }); }) },
      { id: "nav", title: "NAVİGASYON", icon: "➚", open: navOpen },
      { id: "3d", title: "3D TASARIM", icon: "◈", open: () => (panels.lastModel ? open3d({ spec: panels.lastModel, show: true }) : open3d({ spec: presetSpec("drone"), name: "Örnek · Keşif dronu", show: true })) },
      { id: "chem", title: "KİMYA", icon: "⚗", open: () => openScience({ type: "chem_show" }) },
      { id: "phys", title: "FİZİK", icon: "⚛", open: () => openScience({ type: "phys_show" }) },
      { id: "sim", title: "SİMÜLATÖR", icon: "⌁", open: () => simOpen({ name: "Örnek · LED", kind: "arduino", board: "uno", code: "void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n" }) },
      { id: "web", title: "WEB AJANI", icon: "⊕", open: () => web.open() },
      { id: "projects", title: "PROJELER", icon: "⌬", open: () => { if (ws.on) { ws.setDesk(3); ws.show("galeri", true); } else openProjects(); } },
      { id: "dal", title: "DALLAR", icon: "⎇", open: () => dalAc() },
      { id: "files", title: "PROJE DOSYALARI", icon: "≣", open: () => openProjects() },
      { id: "screen", title: "EKRAN", icon: "▣", open: () => ws.show("screen", true) },
      { id: "pair", title: "EŞLEŞTİR", icon: "⇄", open: () => openPair() },
      { id: "settings", title: "AYARLAR", icon: "⚙", open: () => openSettings() },
    ]);
    ws.bench = bench; ws.extra = screen.control;
    ws.onCommand = (text) => submit(text);
    ws.audioTap = () => app.liveSpectrum?.() || null;
    ws.onDemo = () => panels.demo();
    // PC penceresinde (pywebview) ⛶ gerçek tam ekran yapar, 2. monitörde ikinci pencere açar; tarayıcıda sayfa
    // tam ekranı ve açılır pencere. pywebview nesnesi sayfadan biraz sonra gelebilir: her çağrıda yeniden bakılır.
    const winCmd = (action) => !!window.pywebview && app.mode === "host" && (app.api("/api/app/window", { method: "POST", body: { action } }).catch(() => {}), true);
    ws.nativeFull = () => winCmd("fullscreen");
    ws.nativeScreen2 = () => winCmd("screen2");
    ws.onPanelClose = (id) => { panels.close(id); director.closed(id); };
    ws.onPanelTouch = (id) => director.keep(id.replace(/^pn-/, ""));
    ws.onPanelsClosed = () => director.clear();
    // F11: tam ekran (PC uygulamasında pencere, tarayıcıda sayfa) — Jarvis OS açık olsun olmasın
    addEventListener("keydown", (e) => { if (e.key === "F11" && !e.repeat) { e.preventDefault(); ws.fullscreen(); } });
    ws.on_("enter", () => { deck?.sync(); panels.mount(); if (!bench.prj) bench.refresh("", { quiet: true }); }).on_("exit", () => { panels.unmount(); setTimeout(() => deck?.sync(), 0); });
    if (Workshop.wanted() && Workshop.fits()) setTimeout(() => { ws.enter(); wsBtn?.classList.add("on"); }, 60);
    else deck.sync();
  }
  director.start(); scenes.start();

  // ---------------------------------------------------------- oyun modu
  function renderGame(g) {
    S.game = g;
    const badge = $("#game-badge");
    badge.textContent = g.active ? (g.paused ? "DURAKLADI" : "OYNUYOR") : "KAPALI";
    badge.className = "badge " + (g.active ? (g.paused ? "warn" : "on") : "");
    $("#game-pause").disabled = $("#game-stop").disabled = !g.active;
    $("#game-pause").textContent = g.paused ? "DEVAM" : "DURAKLAT";
    $("#game-start").textContent = g.active ? "HEDEF" : "OYNA";
    $("#game-info").textContent = g.active ? `${g.window || "oyun"} · ${g.goal}` + (g.paused ? ` — ${g.pause_reason}` : "")
      : g.end_reason ? `Son oyun: ${g.end_reason}` : g.supported === false ? "Oyun modu Windows PC'de çalışır (PC'ye bağlanın)." : "Jarvis oyunu sizin yerinize oynar: oyunu açın, hedefi yazın.";
    $("#game-meta").textContent = g.active ? `#${g.step} · ${g.latency_ms} ms${g.held?.length ? " · ⬇" + g.held.join("+") : ""}` : "";
    document.body.classList.toggle("gaming", !!g.active && !g.paused);
    ws?.guest("game", !!g.active, [24, 34]);
  }
  function gameStep(ev) {
    const t = $("#game-thought");
    if (ev.error) { t.innerHTML = `<span class="bad">⚠ ${esc(ev.error)}</span>`; return; }
    t.innerHTML = `<b>${esc(ev.observe || "")}</b><br>› ${esc(ev.thought || "")}<br><span class="muted">${esc(ev.actions || "")}</span>`;
    if (ev.say) sub("🎮 " + ev.say);
    const el = document.createElement("div");
    el.className = "act ok game";
    el.innerHTML = `<div class="name">🎮 #${ev.step} ${esc((ev.thought || "").slice(0, 70))}<span class="t">${ev.latency_ms ?? ""}ms</span></div><div class="args">${esc(ev.actions || "")}</div>`;
    activity.prepend(el);
    while (activity.children.length > 80) activity.lastChild.remove();
  }
  async function gameAct(action, body = {}) {
    try { const r = await app.game(action, body); if (r.message) sys("🎮 " + r.message); renderGame(r); }
    catch (e) { addMsg("error", "⚠ Oyun modu: " + (e.message || e)); }
  }
  $("#game-start").onclick = () => {
    const goal = $("#game-goal").value.trim();
    if (S.game?.active) { if (goal) { gameAct("hint", { text: "Yeni hedef: " + goal }); $("#game-goal").value = ""; } return; }
    if (!app.pcConnected()) { sys("Oyun modu için PC bağlantısı gerekli"); return; }
    gameAct("start", { goal: goal || "Oyunu oyna ve ilerle." });
  };
  $("#game-goal").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#game-start").click(); });
  $("#game-pause").onclick = () => gameAct(S.game?.paused ? "resume" : "pause");
  $("#game-stop").onclick = () => gameAct("stop");

  // -------------------------------------------------------------- onay
  function showConfirm(ev) {
    S.confirm = ev;
    $("#confirm-title").textContent = ev.title || "Bu işlemi yapayım mı?";
    $("#confirm-detail").textContent = ev.detail || "";
    // yalnızca PC'den onaylanabilen istek (ör. API anahtarı aktarımı): telefonda Evet yok, yalnızca reddet
    const pcOnly = !!ev.local_only && app.mode !== "host";
    for (const id of ["#confirm-yes", "#confirm-say"]) $(id)?.classList.toggle("hidden", pcOnly);
    if (pcOnly) $("#confirm-detail").textContent += "\n\n👉 PC ekranındaki pencereden onaylayın.";
    $("#confirm").classList.remove("hidden");
    blip(660, .12, .05, "triangle"); setTimeout(() => blip(880, .12, .05, "triangle"), 140);
    navigator.vibrate?.(60);
  }
  function hideConfirm() { $("#confirm").classList.add("hidden"); S.confirm = null; }
  $("#confirm-yes").onclick = () => { if (S.confirm) app.confirm(S.confirm.id, true); hideConfirm(); };
  $("#confirm-no").onclick = () => { if (S.confirm) app.confirm(S.confirm.id, false); hideConfirm(); };

  // -------------------------------------------------------- sağlayıcılar
  let beyin = 0;   // kullanılabilir yapay zekâ sayısı
  function renderProviders(list = [], last = "", lastModel = "") {
    const on = list.filter((p) => p.configured); beyin = on.length;
    const label = (p) => p.cooldown ? `bekleme ${p.cooldown}s` : !p.configured ? (p.account ? "kurulu değil" : "anahtar yok")
      : p.account ? "hesap" : (p.model || p.models?.fast || "") + (p.free_only ? " · ücretsiz" : "");
    $("#providers").innerHTML = list.map((p) => `<div class="prov" title="${esc(p.switch || "")}"><span class="dot ${p.cooldown ? "cool" : p.configured ? "on" : ""}"></span>${esc(p.name)}<span class="m">${esc(label(p))}</span></div>`).join("") || '<div class="muted">Sağlayıcı yok</div>';
    const b = $("#brain");
    b.textContent = last ? `${last} · ${lastModel || ""}` : on.length ? on.map((p) => p.name).join(" › ") : "YAPAY ZEKÂ YOK";
    b.className = "chip " + (on.length ? "" : "warn");
    const cur = on.find((p) => p.name === last) || on[0]; setLink({ brain: cur ? BRAINS[cur.name] || cur.name : "", model: (last === cur?.name && lastModel) || cur?.model || cur?.models?.fast || "" });
    return on.length;
  }

  // --------------------------------------------------------- telemetri
  function renderTelemetry(rows) {
    ws?.telemetry(rows);
    $("#telemetry").innerHTML = rows.map(([k, v, pct, hot = pct > 85]) => `<span class="k">${esc(k)}</span>${pct == null ? "<span></span>" : `<span class="bar ${hot ? "hot" : ""}"><i style="width:${Math.max(2, Math.min(100, pct))}%"></i></span>`}<span class="v">${esc(v)}</span>`).join("");
  }

  // ------------------------------------------------------------ bağlantı
  function setConn(state, label) {
    S.conn = state;
    const c = $("#conn");
    c.textContent = label || { online: "ÇEVRİMİÇİ", offline: "ÇEVRİMDIŞI", connecting: "BAĞLANIYOR" }[state] || state;
    { const [w, h] = c.textContent.split(" · "); setLink({ where: app.mode === "host" ? "BU PC" : w, host: h || location.host }); }
    c.className = "chip click " + (state === "online" ? "ok" : state === "offline" ? "bad" : "warn");
    refreshCore();
    if (S.connShown !== state && (state === "online" || state === "offline")) {
      if (S.connShown) ws?.notify({ title: state === "online" ? "BAĞLANTI KURULDU" : "BAĞLANTI KOPTU", text: c.textContent, kind: state === "online" ? "ok" : "error" });
      S.connShown = state;
    }
  }
  $("#conn").onclick = () => openPair();

  const setLink = (o) => { if (ws) Object.assign(ws.link, o); };
  const BRAINS = { gemini: "Gemini", claude: "Claude", openai: "ChatGPT", chatgpt: "ChatGPT", abacus: "Abacus", freellm: "FreeLLMAPI", freellmapi: "FreeLLMAPI", "chatgpt-live": "ChatGPT Canlı", "gemini-live": "Gemini Canlı" };
  /** Yanıtın ekrana altyazı gibi yazılacak ilk cümlesi. */
  function spokenLine(t) {
    const x = String(t || "").replace(/```[\s\S]*?```/g, " ").replace(/^\s*\|.*$/gm, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();
    const m = /^(.{24,170}?[.!?…])(?=\s|$)/.exec(x); return m ? m[1] : x.slice(0, 170);
  }

  // ---------------------------------------------------------- olaylar
  function handle(ev) {
    ext?.broadcast(ev);
    ws?.handle(ev);
    stageEvents(ev);
    switch (ev.type) {
      case "extensions_changed": ext?.reload(); break;
      case "upgrade_test_request":
        sys(`🧪 ${ev.manifest?.title || ev.slug}: testler çalışıyor…`);
        ext?.runTests(ev).then((r) => { app.upgradeResult(ev.id, r); const ok = r.filter((x) => x.ok).length; sys(`🧪 ${ok}/${r.length} test geçti`); });
        break;
      case "upgrade_progress":
        upgradeProgress(ev);
        if (ev.status === "installed" || ev.status === "failed") ws?.notify({ title: ev.status === "installed" ? "YENİ ÖZELLİK KURULDU" : "GELİŞTİRME BAŞARISIZ", text: ev.slug || "", kind: ev.status === "installed" ? "ok" : "error" });
        break;
      case "upgrade_preview": {
        // "Kurayım mı?" sorusundan önce yeni özelliği canlı göster
        const card = document.createElement("div");
        card.className = "msg assistant up-preview";
        card.innerHTML = `<div class="who">🧩 ÖNİZLEME · ${esc(ev.manifest?.title || ev.slug)}${ev.manifest?.version ? " v" + esc(ev.manifest.version) : ""}</div><div class="up-meta muted">${esc(ev.manifest?.description || "")}${ev.change ? "<br>" + esc(ev.change) : ""}<br>${ev.passed || 0} test geçti · deneme verisiyle çalışıyor, kurulmadı</div>`;
        try { card.appendChild(previewFrame(ev.manifest || {}, ev.files || {})); } catch (e) { card.insertAdjacentHTML("beforeend", `<div class="muted">${esc(e.message)}</div>`); }
        messages.appendChild(card);
        scroll();
        break;
      }
      case "camera_request":
        if (!mediaMine(ev)) break;
        captureCamera({ facing: ev.facing, countdown: ev.countdown })
          .then((data) => app.mediaResult(ev.id, { data }))
          .catch((e) => { app.mediaResult(ev.id, { error: e.message }); sys("📷 " + e.message); });
        break;
      case "ad_render":
        if (!mediaMine(ev)) break;
        sys("🎬 Reklam filmi oluşturuluyor…");
        renderAd({ script: ev.script, image: ev.image, voice: ev.voice, aspect: ev.aspect, onSaved: (fn) => (S.adSaved = fn) })
          .then((r) => app.mediaUpload(ev.id, r.blob, r.mime))
          .catch((e) => { app.mediaResult(ev.id, { error: e.message }); sys("🎬 " + e.message); });
        break;
      case "ad_saved": S.adSaved?.(ev.path); sys("🎬 Reklam kaydedildi: " + ev.path); break;
      case "hello":
        setTimeout(() => ext?.reload(), 300);
        if (ev.version && $("#ver")) $("#ver").textContent = "v" + ev.version;
        setLink({ version: ev.version || ($("#ver")?.textContent || "").replace(/^v/, "") });
        if (ws?.on || deck?.on()) bench.refresh("", { quiet: !!bench.prj });
        {
          // Yeniden bağlanma/arka uç değişimi ekranı SİLMEZ: yalnızca eksik kalan son mesajlar eklenir
          // (kartlar, görseller, harita listeleri yerinde kalır). Ekran boşsa ya da bambaşka bir
          // konuşma geldiyse baştan çizilir.
          const hist = (ev.history || []).slice(-100);
          const plan = historyPlan([...messages.querySelectorAll(".msg[data-k]")].map((e) => e.dataset.k), hist);
          if (plan.full) messages.innerHTML = "";
          if (plan.full || !S.current) { S.current = null; S.livePartial = { user: null, assistant: null }; }
          plan.items.forEach((h) => addMsg(h.role === "user" ? "user" : "assistant", h.text));
        }
        S.status = ev.busy ? "thinking" : "idle";
        if (ev.voice) { S.voice = ev.voice.state; setLink({ wake: app.mode === "host" && !!ev.voice.wake && !ev.voice.muted }); }
        if (ev.live) { S.live = { ...ev.live, where: ev.local ? "device" : "pc" }; S.liveOpen = !!ev.live.active && !["connecting", "off"].includes(ev.live.state); }
        if (ev.step_confirm !== undefined) setStepBtn(ev.step_confirm);
        if (ev.game) renderGame(ev.game);
        if (ev.providers && !renderProviders(ev.providers, ev.last_provider, ev.last_model)) {
          welcome(app.mode === "host" ? "Başlamak için Gemini API anahtarınızı girin (ücretsiz)." :
            "Bu cihazda çalışmam için Gemini API anahtarınızı girin (ücretsiz) — ya da bilgisayardaki Jarvis'e bağlanın.", true);
        } else if (!messages.children.length) welcome(app.mode === "host" ? "Yazın, “Jarvis” deyin ya da CANLI düğmesiyle ekranı birlikte görelim." : "Yazın, mikrofona dokunun ya da CANLI ile sürekli sohbet edin.");
        (ev.confirms || []).forEach(showConfirm);
        refreshCore();
        break;
      case "providers": renderProviders(ev.providers); break;
      case "user_message":
        // ekran komutu ("parçalarına ayır"): süren görevin yanıt balonuna dokunmadan araya yazılır
        if (ev.screen) { delete addMsg("user", ev.text, { source: ev.source }).dataset.k; band.final("user", ev.text); break; }
        S.current = null; S.step = -1;
        if (ev.session === "live-task") { sys("▸ Görev: " + String(ev.text).replace(/\s+/g, " ").slice(0, 160)); break; }   // Canlı Mod'un verdiği iş: kullanıcının sözü değil
        if (ev.source === "live" || ev.session === "live") { liveFinal("user", ev); band.final("user", ev.text); break; }
        addMsg("user", ev.text + (ev.queued ? "\n\n_(sırada — görev sürerken eklendi)_" : ""), { source: ev.source });
        if (ev.text) { const f = splitFiles(ev.text); band.say([f.text, ...f.files.map((x) => "📎 " + x.name)].filter(Boolean).join("  ")); }
        break;
      case "text_delta": {
        const el = ensureAssistant();
        let t = el._raw;
        if (ev.step !== S.step && t) t += "\n\n";
        S.step = ev.step;
        setText(el, t + ev.text);
        app.onDelta?.(ev.text);
        break;
      }
      case "assistant_message": {
        if (!ev.final) break;
        if (ev.session === "screen") {
          const e = addMsg("assistant", ev.text); delete e.dataset.k;
          e.insertAdjacentHTML("beforeend", `<div class="meta">⚡ ekran komutu</div>`); band.final("assistant", spokenLine(ev.text));
          break;
        }
        let el;
        if (ev.session === "live" || /-live$/.test(ev.provider || "")) el = liveFinal("assistant", ev);
        else {
          el = ensureAssistant();
          if (!el._raw.trim() || !el._raw.includes(ev.text.slice(0, 40))) setText(el, (el._raw.trim() ? el._raw + "\n\n" : "") + ev.text);
        }
        el.classList.remove("typing");
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = [ev.fast ? "⚡ yerel komut" : ev.provider ? `${ev.provider} · ${ev.model || ""}` : "", ev.elapsed != null ? `${ev.elapsed} sn` : ""].filter(Boolean).join(" · ");
        if (meta.textContent) el.appendChild(meta);
        S.current = null; S.step = -1;
        if (ev.provider && !/-live$/.test(ev.provider)) { const b = $("#brain"); b.textContent = `${ev.provider} · ${ev.model || ""}`; }
        if (ev.provider) setLink({ brain: BRAINS[ev.provider] || ev.provider, model: ev.model || "", ...(ev.elapsed != null && !ev.fast ? { ms: ev.elapsed * 1000 } : {}) });
        if (ev.session !== "webagent") band.final("assistant", spokenLine(ev.text));
        app.onFinal?.(ev);
        break;
      }
      case "status": S.status = ev.state; if (ev.state === "idle") sub(""); refreshCore(); break;
      case "voice_state": S.voice = ev.state; if (ev.wake !== undefined) setLink({ wake: app.mode === "host" && !!ev.wake }); refreshCore(); break;
      case "voice_transcript": if (ev.text) sub("“" + ev.text + "”"); break;
      case "tool_start": actStart(ev); break;
      case "job": jobLine(ev); break;
      case "tool_end": actEnd(ev); break;
      case "plan": renderPlan(ev); break;
      case "game_state": renderGame(ev); break;
      case "llm_notice": sys("🔁 " + ev.text); app.refreshState?.(); break;
      case "game_step": gameStep(ev); break;
      case "web_agent_state": case "web_agent_step": case "web_agent_frame": web.handle(ev); break;
      case "confirm_request": showConfirm(ev); break;
      case "confirm_timeout": case "confirm_done": if (S.confirm?.id === ev.id) hideConfirm(); break;   // done: sesle ya da başka ekrandan yanıtlandı
      case "error": addMsg("error", "⚠ " + ev.message); blip(200, .15, .04, "square"); ws?.notify({ title: "HATA", text: ev.message, kind: "error", quiet: true }); break;
      case "reminder":      // sözünü care.js / PC söyler; burada ses, pencere ve bildirim
        blip(880, .2, .06); setTimeout(() => blip(1100, .25, .06), 260); navigator.vibrate?.([120, 80, 120]);
        ws?.notify({ title: "HATIRLATMA", text: ev.text, kind: "remind", quiet: true, ttl: 15000 });
        sysNotify(ev.text);
        break;
      case "artifact":
        if (ev.kind === "svg" && ev.svg) {
          const node = safeSvg(ev.svg);
          if (node) {
            const el = addMsg("assistant", `**${ev.title || "Bağlantı şeması"}**`); el.appendChild(node);
            if (ev.project) {
              const b = document.createElement("button");
              b.className = "btn primary sim-go"; b.textContent = "▶ SİMÜLE ET";
              b.onclick = () => simProjectByPath(ev.project, ev.title);
              el.appendChild(b);
            }
            scroll();
          }
        }
        break;
      case "sim_open": simOpen(ev); break;
      case "map_show":
        if (ev.prefer && (ev.prefer === "remote") !== app.isRemote()) break;  // haritayı isteyen cihazda aç
        $("#projects").classList.add("hidden");
        setTab("chat");
        openMap(ev).catch((e) => sys("🗺 " + e.message));
        break;
      case "nav_show":
        if (ev.prefer && (ev.prefer === "remote") !== app.isRemote()) break;  // navigasyonu isteyen cihazda aç
        $("#projects").classList.add("hidden");
        setTab("chat");
        import("./nav.js").then((n) => n.openNav({ to: ev.to, from: ev.from, mode: ev.mode, start: !!ev.start, home: app.settings?.homeLocation || "", work: app.settings?.workLocation || "", speak: (t) => (app.navSpeak ? app.navSpeak(t) : null) }))
          .catch((e) => sys("🧭 " + e.message));
        break;
      case "geo_request":
        if (!mediaMine(ev)) break;
        getLocation({ home: ev.home || "", allowGps: true })
          .then((c) => app.mediaResult(ev.id, c))
          .catch((e) => app.mediaResult(ev.id, { error: e.message }));
        break;
      case "sim_request": {
        if (!mediaMine(ev)) break;
        const kind = ev.sim || "arduino";
        sys(`🔌 ${kind === "pi" ? "Raspberry Pi" : "Arduino"} simülasyonu çalışıyor…`);
        simulate({ kind, code: ev.code, board: ev.board, seconds: ev.seconds, inputs: ev.inputs || [] })
          .then((sum) => {
            app.mediaResult(ev.id, { summary: formatSummary(sum, { name: ev.name, kind }), error_text: sum?.error || "" });
            if (ev.show) simOpen({ ...ev, kind });
          })
          .catch((e) => app.mediaResult(ev.id, { error: e.message }));
        break;
      }
      // PROJE MOTORU: PC, motoru bu pencerede adım adım yürütür (maker/run.js); taslak ve ilerleme sahneye yansır
      case "maker_step":
        if (ev.start && !mediaMine(ev)) break;
        import("./maker/run.js").then(async (m) => { if (ev.start || m.owns(ev.session)) app.mediaResult(ev.id, { step: await m.step(ev, { note: (t, f) => { sub("› " + t); bench.progress(f); }, draft: drawDraft }) }); }).catch((e) => app.mediaResult(ev.id, { error: e.message || String(e) }));
        break;
      case "dal_match": case "dal_step": case "proje_step": if (mediaMine(ev)) app.dal.istek(ev); break;
      case "maker_match": if (mediaMine(ev)) import("./maker/engine.js").then(async (m) => app.mediaResult(ev.id, { name: await m.direct(ev.text) })).catch((e) => app.mediaResult(ev.id, { error: e.message || String(e) })); break;
      case "project_note": sub("› " + ev.text); bench.progress(ev.f); break;
      case "project_draft": drawDraft(ev.project); break;
      case "project_ready":
        if (ev.prefer && (ev.prefer === "remote") !== app.isRemote()) break;
        bench.made(ev.path);
        if (ev.svg && !ws?.on) { const node = safeSvg(ev.svg); if (node) { const el = addMsg("assistant", `**${ev.name}**`); el.appendChild(node); const b = document.createElement("button"); b.className = "btn primary sim-go"; b.textContent = "▶ SİMÜLE ET"; b.onclick = () => simProjectByPath(ev.path, ev.name); el.appendChild(b); scroll(); } }
        break;
      case "model3d_render": {
        if (!mediaMine(ev)) break;
        sys("◈ 3D model çiziliyor…");
        model3d().then(({ renderPreview, b64 }) => renderPreview(ev.spec, { mode: "solid" }).then((r) => {
          const stl = r.stl && r.stl.byteLength < 15e6 ? b64(r.stl) : "";
          app.mediaResult(ev.id, { png: r.png, stl, spec: r.spec, warnings: r.warnings, stats: r.stats, parts: r.parts });
          model3dCard({ ...ev, spec: r.spec, png: r.png });
          panels.model(r.spec, { name: ev.name });
          if (ev.show !== false) open3d({ ...ev, spec: r.spec, warnings: r.warnings });
        })).catch((e) => app.mediaResult(ev.id, { error: e.message }));
        break;
      }
      case "chem_show": case "phys_show":
        if (ev.prefer && (ev.prefer === "remote") !== app.isRemote()) break;
        openScience(ev);
        break;
      case "model3d_progress":  // tasarım motoru tarifi yazarken: kaç parça yazıldı
        if (ev.prefer && (ev.prefer === "remote") !== app.isRemote()) break;
        sub(`› 3D tasarım · ${ev.parts | 0} parça`); bench.progress(1 - Math.exp(-(ev.parts | 0) / 9));
        break;
      case "model3d_show":
        if (ev.prefer && (ev.prefer === "remote") !== app.isRemote()) break;  // isteyen cihazda aç
        if (ev.png) model3dCard(ev);
        if (ev.show !== false) open3d(ev);
        panels.model(ev.spec, { name: ev.name });
        break;
      case "files_changed":
        if (!$("#projects").classList.contains("hidden")) openProjects();
        clearTimeout(S.filesT); S.filesT = setTimeout(() => { if (!bench.work) bench.refresh("", { quiet: true }); }, 900);
        break;
      case "panel_show": if (mediaMine(ev)) { panels.show(ev.panel || ev, { from: ws?.on ? "net" : "" }); if (!ws?.on) play("build"); } break;
      case "os_control": if (mediaMine(ev)) osControl(ev); break;
      case "panel_close": panels.close(ev.id || "all"); break;
      case "profile_changed":
        if (app.mode === "host" && hostSettings && ev.profile) { Object.assign(hostSettings.agent, { address: ev.profile.address, wit: ev.profile.wit, persona_note: ev.profile.persona_note, home: ev.profile.home }); }
        break;
      case "device_paired": sys(`📱 ${ev.name} eşleştirildi`); if (!$("#pair").classList.contains("hidden")) openPair(); break;
      case "settings_changed": app.refreshState?.(); break;
      case "gpt_account": gptAccount?.(ev); break;   // ChatGPT hesabına giriş bitti (Ayarlar açıksa güncellenir)
      case "live_state": {
        // "açıldı" yalnız gerçekten bağlanınca denir: bağlanırken düğme "bağlanıyor" gösterir, olmazsa yalnız sebebi yazılır
        const was = !!S.liveOpen, open = !!ev.active && !["connecting", "off"].includes(ev.state) || (was && !!ev.active);
        S.live = { ...ev, where: ev.where || "pc" }; S.liveOpen = open;
        if (was !== open) ws?.notify({ title: open ? "CANLI MOD AÇIK" : "CANLI MOD KAPANDI", text: open ? "Sizi dinliyorum; arayüz sesleri bu sırada susar." : "", kind: "live", quiet: true, ttl: 3500 });
        if (!was && open) { sweepSound(true); sys("◉ Canlı Mod açıldı — konuşabilirsiniz" + (ev.provider === "chatgpt" ? " (ChatGPT hesabınızla)" : ev.where === "device" ? "" : "; ekranınızı canlı görüyorum")); }
        if (was && !open) { sweepSound(false); sys("○ Canlı Mod kapandı"); }
        if (!ev.active) { S.livePartial = { user: null, assistant: null }; S.liveHear = false; }
        if (ev.note) sub(ev.note);
        setLink({ live: !!ev.active });
        refreshCore();
        break;
      }
      case "live_transcript": { const r = ev.role === "user" ? "user" : "assistant"; livePartial(r, ev.text); band.partial(r, ev.text); break; }
      case "live_drop": {   // yankı/gürültü sanılan söz: ekrandaki yarım balon da kalksın
        const r = ev.role === "assistant" ? "assistant" : "user", el = S.livePartial[r];
        S.livePartial[r] = null; band.drop(r);
        if (el?.classList.contains("live-partial")) el.remove();
        break;
      }
      case "live_level": {
        core.setLevel(Math.min(1, Math.max(ev.mic || 0, ev.out || 0) / 6000));
        // konuşma kapısı açık: Jarvis sizi duyuyor (ekranda "DUYUYORUM")
        if (ev.hear !== undefined && !!ev.hear !== !!S.liveHear) { S.liveHear = !!ev.hear; refreshCore(); }
        break;
      }
      case "live_camera": {
        const was = !!S.cam?.on;
        S.cam = { on: !!ev.on, facing: ev.facing, comment: ev.comment };
        if (ev.on && ev.stream) pip.show(ev); else pip.hide();
        if (!was && ev.on) { sys(ev.ask ? "📷 Kamera açık — “bu ne?”, “elimde ne var?” deyince Jarvis bakar" : "📷 Kamera açık — Jarvis sizi görüyor" + (ev.comment ? "; yeni bir şey olunca kendiliğinden yorum yapar" : "")); }
        if (was && !ev.on) sys("📷 Kamera kapandı");
        refreshCore();
        break;
      }
      case "screen": showFrame(ev.data); break;
      case "screen_error": $("#screen-hint").textContent = "Ekran alınamadı: " + ev.message; $("#screen-hint").classList.remove("hidden"); break;
      case "online": setConn("online", ev.label); break;
      case "offline": setConn("offline", ev.label); break;
      case "unauthorized": setConn("offline", "EŞLEŞTİRME GEREKLİ"); break;
    }
  }

  /** Söz bir ekran komutuysa ("parçalarına ayır", "paneli kapat") yapay zekâya gitmeden uygulanır → söylenecek yanıt; değilse "". */
  /** Söz bir Dal programıysa (dal/dallar.js) sohbete yazılır → söylenecek yanıt; değilse "" */
  function dalSaid(text, r, via = "ui") {
    if (!r) return ""; handle({ type: "user_message", text, source: via === "voice" ? "voice" : "ui", screen: true }); if (r.text) handle({ type: "assistant_message", text: r.text, final: true, fast: true, session: "screen", ok: r.ok !== false }); return r.text || "";
  }
  /** Dal penceresinin ekran işi (projeyi aç, kapla, render…): osControl'un sessiz hâli; olmazsa sebebini fırlatır */
  async function ekran(ev) { const t = await screen.run({ ...ev, dal: true }); ws?.log("sys", "OS · " + (ev.action || "") + " · " + t); sendScreen(); return t; }
  const bildir = (t) => { sysNotify(t); if (ws?.on) ws.notify({ title: "JARVIS", text: t, kind: "remind", quiet: true, ttl: 12000 }); else sys("✦ " + t); };
  async function screenCommand(text, via = "ui") {
    const r = await screen.say(text); if (!r) return ""; actNote("ekran · " + (ACTION_TR[r.cmd?.action] || r.cmd?.action || ""), r.text, r.ok);
    handle({ type: "user_message", text, source: via === "voice" ? "voice" : "ui", screen: true });
    handle({ type: "assistant_message", text: r.text, final: true, fast: true, session: "screen" });
    return r.text;
  }

  // ------------------------------------------------------------ yazma
  function submit(text) {
    text = (text ?? input.value).trim();
    if (!text && !S.attachments.length) return;
    if (S.reading) { sys("⏳ Ekler hâlâ hazırlanıyor, bir saniye…"); return; }
    app.send(text, S.attachments);
    input.value = ""; S.attachments = []; renderAttachments(); autosize();
    blip(990, .04, .03);
  }
  function autosize() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; }
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  $("#btn-send").onclick = () => submit();
  $("#btn-stop").onclick = () => app.stop();
  $("#btn-mic").onclick = () => app.mic();
  $("#btn-live").onclick = () => app.toggleLive();
  $("#btn-cam").onclick = () => app.liveCamera(!app.liveCamOn()).catch(camErr);
  $("#btn-attach").onclick = () => $("#file").click();
  // ekler: resim, PDF, Word, metin/kod dosyası (attach.js). Açılamayan dosya sessizce kaybolmaz: neden söylenir.
  async function addFiles(files) {
    files = [...files].filter(Boolean);
    if (!files.length) return;
    S.reading = (S.reading || 0) + 1;
    try {
      for (const f of files) {
        if (S.attachments.length >= MAX_FILES) { sys(`📎 Bir mesajda en çok ${MAX_FILES} ek olabilir; "${f.name}" eklenmedi.`); continue; }
        try {
          const a = await readAttachment(f);
          // PC bağlantısı tek mesajda ~16 MB taşır: eklerin toplamı sınırlı
          const total = S.attachments.reduce((n, x) => n + (x.data || x.text || "").length, 0) + (a.data || a.text || "").length;
          if (total > 14e6) { sys(`📎 "${f.name}" eklenmedi: eklerin toplamı çok büyük. Ayrı mesajlarla gönderin.`); continue; }
          S.attachments.push(a); renderAttachments();
        } catch (e) { sys("⚠️ " + e.message); }
      }
    } finally { S.reading--; }
  }
  function renderAttachments() {
    const p = $("#attach-preview");
    p.classList.toggle("hidden", !S.attachments.length);
    p.innerHTML = S.attachments.map((a, i) => `<span class="att" title="${esc(a.name)}">${a.kind === "image" ? `<img src="data:${a.mime};base64,${a.data}" alt="">` : `<span class="att-file">${a.kind === "pdf" ? "PDF" : "📄"}<small>${esc(a.name)}</small></span>`}<button class="att-x" data-i="${i}" title="Kaldır" aria-label="Eki kaldır">×</button></span>`).join("");
    p.querySelectorAll(".att-x").forEach((b) => (b.onclick = () => { S.attachments.splice(+b.dataset.i, 1); renderAttachments(); }));
  }
  $("#file").onchange = (e) => { const fl = [...e.target.files]; e.target.value = ""; addFiles(fl); };
  input.addEventListener("paste", (e) => {
    const fl = [...(e.clipboardData?.items || [])].filter((it) => it.kind === "file").map((it) => it.getAsFile());
    if (fl.length) { e.preventDefault(); addFiles(fl); }
  });
  // PC penceresinde/iPad'de sürükle-bırak
  const chatEl = $("#chat") || document.body;
  chatEl.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); chatEl.classList.add("drop-on"); } });
  chatEl.addEventListener("dragleave", () => chatEl.classList.remove("drop-on"));
  chatEl.addEventListener("drop", (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); chatEl.classList.remove("drop-on"); addFiles(e.dataTransfer.files); });
  $("#quick").innerHTML = QUICK.map(([l, q]) => `<button data-q="${esc(q)}">${esc(l)}</button>`).join("");
  $$("#quick button").forEach((b) => (b.onclick = () => {
    setTab("chat");
    if (b.dataset.q === "#web") { web.open(); return; }
    if (b.dataset.q === "#chem") { openScience({ type: "chem_show" }); return; }
    if (b.dataset.q === "#phys") { openScience({ type: "phys_show" }); return; }
    if (b.dataset.q === "#nav") { import("./nav.js").then((n) => n.openNav({ home: app.settings?.homeLocation || "", work: app.settings?.workLocation || "", speak: (t) => app.navSpeak?.(t) })); return; }
    submit(b.dataset.q);
  }));

  // ---------------------------------------------------------- modlar
  function setStepBtn(on) { S.stepMode = !!on; const b = $("#btn-step"); b.textContent = on ? "AÇIK" : "KAPALI"; b.classList.toggle("on", !!on); }
  $("#btn-step").onclick = async () => {
    try { const r = await app.setStepMode(!S.stepMode); setStepBtn(r ?? !S.stepMode); sys(S.stepMode ? "Adım onayı açık: PC'de her eylemden önce soracağım" : "Adım onayı kapalı"); }
    catch (e) { addMsg("error", "⚠ " + e.message); }
  };
  function setSpeakBtn() { $("#btn-speak").textContent = app.speakOn() ? "AÇIK" : "KAPALI"; }
  $("#btn-speak").onclick = () => { app.setSpeak(!app.speakOn()); setSpeakBtn(); };
  setSpeakBtn();

  // ---------------------------------------------------------- sekmeler
  function setTab(t) {
    document.body.dataset.tab = t;
    $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    if (t === "projects") { openProjects(); document.body.dataset.tab = "chat"; $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === "chat")); }
    if (t === "screen" && !S.screenOn && app.canScreen()) toggleScreen(true);
  }
  $$("#tabs button").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

  // ------------------------------------------------------------- saat
  const clock = () => ($("#clock").textContent = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  clock(); setInterval(clock, 1000);

  // ------------------------------------------------- uzak ekran + dokunma
  const img = $("#screen-img"), wrap = $("#screen-wrap");
  let frameUrl = null;
  function showFrame(b64) {
    if (!S.screenOn) return;
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u], { type: "image/jpeg" }));
    img.onload = () => { if (frameUrl) URL.revokeObjectURL(frameUrl); frameUrl = url; };
    img.src = url;
    $("#screen-hint").classList.add("hidden");
  }
  function toggleScreen(on = !S.screenOn) {
    if (on && !app.canScreen()) { sys("Ekran için PC bağlantısı gerekli"); return; }
    S.screenOn = on;
    app.screen(on); ws?.guest("screen", on);
    $("#btn-screen").textContent = on ? "KAPAT" : "AÇ";
    if (!on) { img.removeAttribute("src"); $("#screen-hint").classList.remove("hidden"); $("#screen-hint").innerHTML = "PC ekranı burada canlı görünür.<br>Dokun = tıkla · basılı tut = sağ tık · iki parmak = kaydır"; }
    else $("#screen-hint").textContent = "Görüntü bekleniyor…";
  }
  $("#btn-screen").onclick = () => toggleScreen();
  $("#btn-screen-full").onclick = () => { document.body.classList.toggle("screen-full"); if (matchMedia("(max-width: 760px)").matches) setTab("screen"); };
  function norm(cx, cy) {
    const r = img.getBoundingClientRect(), nw = img.naturalWidth || 16, nh = img.naturalHeight || 9;
    const s = Math.min(r.width / nw, r.height / nh), w = nw * s, h = nh * s;
    const ox = r.left + (r.width - w) / 2, oy = r.top + (r.height - h) / 2;
    const x = (cx - ox) / w, y = (cy - oy) / h;
    return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x: +x.toFixed(4), y: +y.toFixed(4) };
  }
  function ripple(cx, cy) {
    const r = wrap.getBoundingClientRect(), d = document.createElement("div");
    d.className = "tap"; d.style.left = cx - r.left + "px"; d.style.top = cy - r.top + "px";
    wrap.appendChild(d); setTimeout(() => d.remove(), 600);
  }
  const ptrs = new Map();
  let gesture = null;
  wrap.addEventListener("pointerdown", (e) => {
    if (!S.screenOn || !img.src || e.target.closest("#pad")) return;
    wrap.setPointerCapture?.(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      gesture = { kind: "tap", x0: e.clientX, y0: e.clientY, t0: Date.now(), lastY: e.clientY };
      gesture.timer = setTimeout(() => { if (gesture?.kind === "tap") { gesture.kind = "right"; navigator.vibrate?.(30); } }, 550);
    } else if (ptrs.size === 2 && gesture) { gesture.kind = "scroll"; clearTimeout(gesture.timer); gesture.lastY = [...ptrs.values()].reduce((a, p) => a + p.y, 0) / 2; gesture.acc = 0; }
  });
  wrap.addEventListener("pointermove", (e) => {
    if (!gesture || !ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === "scroll") {
      const y = [...ptrs.values()].reduce((a, p) => a + p.y, 0) / ptrs.size;
      gesture.acc += y - gesture.lastY; gesture.lastY = y;
      if (Math.abs(gesture.acc) > 36) {
        const c = norm(gesture.x0, gesture.y0) || { x: .5, y: .5 };
        app.input({ type: "scroll", ...c, dy: Math.round(gesture.acc / 36) });
        gesture.acc %= 36;
      }
    } else if (Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0) > 14 && gesture.kind !== "drag") { gesture.kind = "drag"; clearTimeout(gesture.timer); }
  });
  const endPtr = (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const p = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    if (!gesture || ptrs.size) return;
    clearTimeout(gesture.timer);
    const a = norm(gesture.x0, gesture.y0);
    if (a) {
      if (gesture.kind === "tap") { app.input({ type: "tap", ...a }); ripple(gesture.x0, gesture.y0); }
      else if (gesture.kind === "right") { app.input({ type: "right_click", ...a }); ripple(gesture.x0, gesture.y0); }
      else if (gesture.kind === "drag") { const b = norm(p.x, p.y); if (b) app.input({ type: "drag", x: a.x, y: a.y, x2: b.x, y2: b.y }); }
    }
    gesture = null;
  };
  wrap.addEventListener("pointerup", endPtr);
  wrap.addEventListener("pointercancel", (e) => { ptrs.delete(e.pointerId); gesture = null; });
  wrap.addEventListener("contextmenu", (e) => e.preventDefault());
  wrap.addEventListener("wheel", (e) => { if (!S.screenOn) return; e.preventDefault(); const c = norm(e.clientX, e.clientY); if (c) app.input({ type: "scroll", ...c, dy: e.deltaY > 0 ? -2 : 2 }); }, { passive: false });
  const rin = new RemoteInput({
    send: (ev) => app.input(ev),
    enabled: () => S.screenOn && app.pcConnected(),
    getPad: () => ({ ...DEFAULT_PAD, ...(app.settings?.pad || {}) }),
    notify: (t) => sys(t),
  });
  rin.installGlobal();
  $$("#screen-keys [data-k]").forEach((b) => rin.holdable(b, b.dataset.k, { tap: () => rin.combo(b.dataset.k) }));
  rin.mountTyping($("#screen-text"));
  $("#btn-kb").onclick = () => {
    if (!S.screenOn && app.canScreen()) toggleScreen(true);
    rin.kbOpen = !rin.kbOpen;
    if (rin.kbOpen && !$("#kbd").children.length) rin.mountKeyboard($("#kbd"));
    $("#kbd").classList.toggle("hidden", !rin.kbOpen);
    $("#btn-kb").classList.toggle("on", rin.kbOpen);
    if (!rin.kbOpen && rin.capture) rin.setCapture(false);
  };
  $("#btn-pad").onclick = () => {
    if (!S.screenOn && app.canScreen()) toggleScreen(true);
    rin.padOn = !rin.padOn;
    if (rin.padOn) { rin.mountPad($("#pad")); rin.pollGamepad(); sys("🎮 Kumanda açık: sol çubuk = WASD · sağ alan = fare/kamera (dokun = sol tık) · tuşlar basılı tutulabilir. Fiziksel klavye ve Bluetooth kumanda da çalışır."); }
    else rin.releaseAll();
    $("#pad").classList.toggle("hidden", !rin.padOn);
    $("#btn-pad").classList.toggle("on", rin.padOn);
    document.body.classList.toggle("pad-on", rin.padOn);
    if (rin.padOn && !rin.capture) rin.setCapture(true);
  };

  // ---------------------------------------------------------- modallar
  const closeOnBg = (id, onClose) => $(id).addEventListener("click", (e) => { if (e.target.id === id.slice(1)) { $(id).classList.add("hidden"); onClose?.(); } });
  let pairTimer = null;
  closeOnBg("#pair", () => clearInterval(pairTimer));
  closeOnBg("#projects");
  $("#btn-pair").onclick = () => openPair();
  if (app.mode === "host") Object.assign($("#btn-pair"), { textContent: "📱", title: "Telefona / iPad'e kur" });
  $("#btn-projects").onclick = () => openProjects();
  $("#btn-web").onclick = () => web.open();
  $("#btn-settings").onclick = () => openSettings();
  $("#settings-close").onclick = $("#settings-cancel").onclick = () => $("#settings").classList.add("hidden");
  $("#settings").addEventListener("click", (e) => { if (e.target.id === "settings") $("#settings").classList.add("hidden"); });

  // ------------------------------------------------------------ eşleştir
  let tsNote = "";   // Tailscale düğmesinin son sonucu (panel yenilense de kalsın)
  async function openPair(prefill = null) {
    const body = $("#pair-body");
    $("#pair").classList.remove("hidden");
    clearInterval(pairTimer);
    if (app.mode === "host") {
      const render = async () => {
        let d;
        try { d = await app.api("/api/pair/code"); } catch (e) { body.innerHTML = `<h2>TELEFONA KUR</h2><p class="muted">${esc(e.message)}</p>`; return; }
        const prevOpen = body.querySelector("details[data-k]") ? new Set($$("details[data-k]", body).filter((x) => x.open).map((x) => x.dataset.k)) : null;
        const ts = d.tailscale || {};
        const lan = `http://${d.ips[0]}:${d.port}`;
        const remote = ts.url && (ts.serving || ts.funnel) ? ts.url : "";
        // Kalıcı uygulama adresi (GitHub Pages) → yoksa PC'nin Tailscale HTTPS adresi → yoksa aynı Wi-Fi
        const appBase = d.app_live ? d.app_url : remote ? remote + "/" : "";
        const main = appBase ? pairLink(appBase, remote, d.code) : pairLink(lan + "/", lan, d.code);
        const ttl = `${Math.floor(d.expires_in / 60)}:${String(d.expires_in % 60).padStart(2, "0")}`;
        const chk = (state, html) => `<li class="${state === true ? "ok" : state === null ? "info" : ""}"><span class="ck">${state === true ? "✓" : state === null ? "•" : "○"}</span><div>${html}</div></li>`;
        body.innerHTML = `<h2>📱 TELEFONA / iPAD'E KUR</h2>
          ${appBase ? "" : `<div class="install-warn">${d.app_url ? `Telefon uygulamasının adresi (<span class="kv">${esc(d.app_url)}</span>) henüz yayında değil: depo ayarlarında GitHub Pages açılınca bu QR kalıcı uygulamayı açar.` : "Telefon uygulamasının kalıcı adresi yok."} Şimdilik QR, aynı Wi-Fi'da Jarvis'i telefon tarayıcısında açar.</div>`}
          <div class="phone-setup">
            <div class="qr-box">${qrSvg(main, { label: "Telefon kamerasıyla okutun" })}<div class="kv">${esc((appBase || lan + "/").replace(/^https?:\/\//, ""))}</div></div>
            <ol class="install-steps">
              <li><span class="n">1</span><div>Telefonun <b>kamerasını</b> açın, bu QR'a tutun, çıkan bağlantıya dokunun.</div></li>
              ${appBase ? `<li><span class="n">2</span><div>Safari'de <b>Paylaş → Ana Ekrana Ekle → Ekle</b>.<small>Telefon da ekranda adım adım gösterir.</small></div></li>
              <li><span class="n">3</span><div>Ana ekrandaki <b>Jarvis</b>'i açın, ücretsiz <b>Gemini anahtarını</b> yapıştırın.<small>PC kapalıyken de çalışır.</small></div></li>
              <li><span class="n">4</span><div>${remote ? "PC'yi telefondan yönetmek için uygulamada <b>QR OKUT</b>'a basıp bu QR'ı bir kez daha okutun." : "PC'yi telefondan yönetmek isterseniz aşağıdaki <b>Uzaktan bağlantı</b> adımlarını bir kez yapın."}</div></li>`
              : `<li><span class="n">2</span><div>Jarvis telefonda açılır ve bu PC'ye kendiliğinden bağlanır.<small>Telefon ile PC aynı Wi-Fi'da olmalı.</small></div></li>`}
            </ol>
          </div>
          <p class="muted pair-code">Eşleştirme kodu <b>${esc(d.code)}</b> · ${ttl} sonra yenilenir · QR kendiliğinden güncellenir</p>
          <details data-k="remote" ${remote ? "" : "open"}><summary>📶 Mobil veriyle / ev dışından bağlan ${ts.funnel ? "<b class=\"okc\">✓ açık</b>" : remote ? "<b class=\"okc\">✓ Tailscale ile</b>" : "(bir kez yapılır)"}</summary>
            <p class="muted">Telefon Wi-Fi'da da, 4.5G'de de aynı güvenli adresle bu PC'ye bağlanır. Telefona ek uygulama gerekmez; adrese yalnızca eşleştirdiğiniz cihazlar girebilir.</p>
            <ol class="checks">
              ${chk(!!ts.installed, `Bu PC'ye <b>Tailscale</b> kurun (ücretsiz). <a href="https://tailscale.com/download/windows" target="_blank" rel="noopener">İndir ↗</a>`)}
              ${chk(!!ts.running, `Tailscale'de oturum açın: saatin yanındaki Tailscale simgesi → <b>Log in</b> (Google hesabıyla olur).`)}
              ${chk(!!ts.funnel, ts.funnel ? `Mobil veri bağlantısı açık: <span class="kv">${esc(ts.url)}</span> <button class="mini" id="funnel-off">KAPAT</button>`
                : `<button class="btn gold" id="funnel-on" ${ts.running ? "" : "disabled"}>Mobil veri bağlantısını aç</button><small>İlk seferde Tailscale bir onay sayfası açabilir: <b>Enable</b> deyip düğmeye tekrar basın.</small><div class="muted" id="ts-res">${tsNote}</div>`)}
              ${chk(null, remote ? "Telefonda Jarvis → ⇄ → <b>PC'DEKİ QR'I OKUT</b> ile yukarıdaki QR'ı bir kez okutun. Adres değişmez; bir daha gerekmez." : "Açılınca yukarıdaki QR bu adresi içerir; telefonda bir kez okutun.")}
            </ol>
            <details data-k="ts-private"><summary>Daha gizli seçenek: yalnızca kendi cihazlarım</summary>
              <p class="muted">Adres internete açılmaz; telefona da <b>Tailscale</b> kurup <b>aynı hesapla</b> açmanız gerekir. <a href="https://tailscale.com/download/ios" target="_blank" rel="noopener">App Store ↗</a></p>
              ${ts.serving && !ts.funnel ? `<p>✓ Açık: <span class="kv">${esc(ts.url)}</span></p>` : `<button class="btn" id="ts-on" ${ts.running ? "" : "disabled"}>Yalnızca Tailscale ağımda aç</button>`}
            </details>
          </details>
          <details data-k="lan"><summary>Kurulumsuz hızlı yol (aynı Wi-Fi, tarayıcıda)</summary>
            <div class="phone-setup"><div class="qr-box sm">${qrSvg(pairLink(lan + "/", lan, d.code))}</div>
            <p class="muted">Telefon bu PC ile aynı Wi-Fi'daysa okutun: Jarvis telefonun tarayıcısında açılır ve PC'ye bağlanır. Bu yolda telefon mikrofonu, kamerası ve PC'siz kullanım olmaz.<br>${d.ips.map((ip) => `<span class="kv">http://${esc(ip)}:${d.port}</span>`).join(" · ")}</p></div>
          </details>
          <fieldset><legend>Eşleşmiş cihazlar</legend><div id="devices"><span class="muted">yükleniyor…</span></div></fieldset>
          <div class="row"><button class="btn" id="pair-close">Kapat</button></div>`;
        if (prevOpen) $$("details[data-k]", body).forEach((x) => (x.open = prevOpen.has(x.dataset.k)));
        $("#pair-close").onclick = () => { $("#pair").classList.add("hidden"); clearInterval(pairTimer); };
        const tunnel = (btn, path, body, busy) => btn && (btn.onclick = async () => {
          btn.disabled = true; btn.textContent = busy;
          try {
            const r = await app.api(path, { method: "POST", body, timeout: 40000 });
            tsNote = r.ok ? "" : esc(r.error || "Açılamadı") + (r.enable_url ? ` <a href="${esc(r.enable_url)}" target="_blank" rel="noopener">Tailscale onay sayfasını aç ↗</a>` : "");
          } catch (e) { tsNote = esc(e.message); }
          render();
        });
        tunnel($("#ts-on"), "/api/tunnel/tailscale", undefined, "açılıyor…");
        tunnel($("#funnel-on"), "/api/tunnel/funnel", { on: true }, "açılıyor…");
        tunnel($("#funnel-off"), "/api/tunnel/funnel", { on: false }, "kapanıyor…");
        const list = await app.api("/api/devices").catch(() => []);
        const dv = $("#devices");
        if (!dv) return;
        dv.innerHTML = list.length ? "" : '<span class="muted">Henüz yok.</span>';
        list.forEach((x) => {
          const row = document.createElement("div");
          row.className = "field";
          row.innerHTML = `<label>📱 ${esc(x.name)}</label><div><button class="mini">KALDIR</button></div>`;
          row.querySelector("button").onclick = async () => { await app.api(`/api/devices/${encodeURIComponent(x.name)}`, { method: "DELETE" }); render(); };
          dv.appendChild(row);
        });
      };
      await render();
      pairTimer = setInterval(() => { if (body.querySelector(".pair-code") && !document.hidden) render(); }, 15000);
      return;
    }
    // cihaz modu: PC'ye bağlan
    const s = app.settings;
    const connected = app.pcConnected();
    body.innerHTML = `<h2>PC BAĞLANTISI</h2>
      ${connected ? `<p>✓ <b>${esc(s.pc.name || "PC")}</b> bağlı · <span class="kv">${esc(s.pc.url)}</span></p>` : s.pc.token ? `<p class="muted">Kayıtlı PC: <span class="kv">${esc(s.pc.url)}</span> — şu an ulaşılamıyor. PC'de Jarvis açık mı?${/\.ts\.net/.test(s.pc.url) ? "" : " Ev dışından (mobil veriyle) bağlanmak için PC'de 📱 → <b>📶 Mobil veriyle bağlan</b>'ı açıp QR'ı yeniden okutun."}</p>` : '<p class="muted">PC olmadan da çalışırım; bağlanınca PC\'yi buradan yönetirsiniz.</p>'}
      <button class="btn primary wide" id="pc-scan">📷 PC'DEKİ QR'I OKUT</button>
      <p class="muted" style="font-size:12px">PC'de Jarvis → <b>📱</b> düğmesi QR'ı gösterir.</p>
      <details id="pc-manual" ${prefill?.error ? "open" : ""}><summary>Elle gir</summary>
      <div class="field"><label>PC adresi</label><input type="url" id="pc-url" value="${esc(prefill?.pc || s.pc.url)}" placeholder="https://pc-adi.tail1234.ts.net"></div>
      <div class="field"><label>6 haneli kod</label><input type="text" id="pc-code" inputmode="numeric" maxlength="6" placeholder="123456" value="${esc(prefill?.code || "")}"></div>
      <div class="field"><label>Bu cihazın adı</label><input type="text" id="pc-dev" value="${esc(deviceName())}"></div>
      </details>
      <div class="test-result" id="pc-res">${prefill?.error ? "✗ " + esc(prefill.error) : ""}</div>
      <div class="row">${s.pc.token ? '<button class="btn danger" id="pc-forget">Unut</button>' : ""}<button class="btn" id="pc-close">Kapat</button><button class="btn" id="pc-go">Eşleştir</button></div>`;
    $("#pc-close").onclick = () => $("#pair").classList.add("hidden");
    const f = $("#pc-forget"); if (f) f.onclick = () => { app.forgetPC(); $("#pair").classList.add("hidden"); };
    const go = async () => {
      const res = $("#pc-res");
      res.textContent = "bağlanılıyor…";
      try { await app.pairPC($("#pc-url").value.trim(), $("#pc-code").value.trim(), $("#pc-dev").value.trim() || deviceName()); res.textContent = "✓ eşleşti"; setTimeout(() => $("#pair").classList.add("hidden"), 700); }
      catch (e) { res.textContent = "✗ " + e.message; $("#pc-manual").open = true; }
    };
    $("#pc-go").onclick = go;
    $("#pc-scan").onclick = async () => {
      const res = $("#pc-res");
      const text = await scanQR();
      if (!text) return;
      const l = parsePairLink(text);
      if (!l) { res.textContent = "✗ Bu bir Jarvis QR'ı değil."; return; }
      if (!l.pc || !l.code) { res.innerHTML = "Bu QR yalnızca kurulum içindir. PC'yi telefondan yönetmek için PC'de 📱 → <b>Uzaktan bağlantı</b> adımlarını yapın, sonra yeni QR'ı okutun."; return; }
      if (location.protocol === "https:" && l.pc.startsWith("http:")) { res.innerHTML = "Bu QR aynı Wi-Fi'daki tarayıcı içindir. Uygulamadan bağlanmak için PC'de 📱 → <b>📶 Mobil veriyle bağlan</b> → <b>Mobil veri bağlantısını aç</b>'a basın, sonra yeni QR'ı okutun (bir kez)."; return; }
      $("#pc-url").value = l.pc; $("#pc-code").value = l.code;
      go();
    };
  }

  // ------------------------------------------------------------ projeler
  async function openProjects() {
    const body = $("#projects-body");
    $("#projects").classList.remove("hidden");
    body.innerHTML = `<h2>PROJELER</h2><p class="muted">yükleniyor…</p>`;
    let projects = [];
    try { projects = await app.projects(); } catch (e) { body.innerHTML = `<h2>PROJELER</h2><p class="muted">${esc(e.message)}</p>`; return; }
    body.innerHTML = `<h2>PROJELER <span class="muted" style="letter-spacing:0;font-family:var(--sans)">${esc(app.projectsWhere())}</span></h2>
      ${projects.length ? `<div class="proj-list">${projects.map((p, i) => `<div class="proj" data-i="${i}"><b>${esc(p.name)}</b> <span class="badge">${esc(p.board || p.kind || "")}</span><div class="muted">${esc(p.description || p.path)} · ${p.files.length} dosya</div></div>`).join("")}</div>` : '<p class="muted">Henüz proje yok. “Arduino ile park sensörü yap” deyin.</p>'}
      <div class="proj-view" id="proj-view"></div><div class="row"><button class="btn" id="proj-close">Kapat</button></div>`;
    $("#proj-close").onclick = () => $("#projects").classList.add("hidden");
    $$(".proj", body).forEach((d) => (d.onclick = () => viewProject(projects[+d.dataset.i])));
  }
  async function viewProject(p) {
    const v = $("#proj-view");
    const files = p.files;
    const simf = pickSimFile(files);
    const m3f = files.find((f) => /(^|\/)model\.json$/.test(f.name));
    v.innerHTML = `<div class="proj-tabs">${m3f ? '<button class="mini primary" id="proj-3d">◈ 3D GÖRÜNTÜLE</button>' : ""}${simf ? '<button class="mini primary" id="proj-sim">▶ SİMÜLE ET</button>' : ""}${files.map((f, i) => `<button class="mini" data-f="${i}">${esc(f.name)}</button>`).join("")}<button class="mini" id="proj-zip">⇩ ZIP</button>
      ${p.board ? `<a class="mini" href="https://wokwi.com/projects/new/${WOKWI_NEW[p.board] || "arduino-uno"}" target="_blank" rel="noopener" style="text-decoration:none;padding:2px 8px">WOKWI ↗</a>` : ""}</div><div id="proj-file"></div>`;
    const show = async (i) => {
      const f = files[i], out = $("#proj-file");
      const content = await app.readProjectFile(p, f);
      out.innerHTML = "";
      if (BINARY.test(f.name)) { out.className = "muted"; out.textContent = "İkili dosya (önizleme yok) — 3D modeller için ◈ 3D GÖRÜNTÜLE ile STL/GLB/PNG indirilebilir."; return; }
      if (f.name.endsWith(".svg")) { const n = safeSvg(content); if (n) out.appendChild(n); }
      else if (f.name.endsWith(".md")) { out.className = "msg assistant"; out.style.maxWidth = "100%"; out.innerHTML = md(content); }
      else { out.className = ""; const pre = document.createElement("pre"); pre.textContent = content; out.appendChild(pre); }
    };
    $$("[data-f]", v).forEach((b) => (b.onclick = () => show(+b.dataset.f)));
    if (simf) $("#proj-sim").onclick = () => simProject(p);
    if (m3f) $("#proj-3d").onclick = async () => {
      try { open3d({ spec: JSON.parse(await app.readProjectFile(p, m3f)), name: p.name, path: p.path }); } catch (e) { sys("◈ model.json okunamadı: " + e.message); }
    };
    $("#proj-zip").onclick = async () => {
      const entries = [];
      for (const f of files) if (!BINARY.test(f.name)) entries.push({ name: `${p.name}/${f.name}`, content: await app.readProjectFile(p, f) });
      const blob = new Blob([makeZip(entries)], { type: "application/zip" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${p.name}.zip` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    const first = files.findIndex((f) => f.name.endsWith(".svg"));
    const text0 = files.findIndex((f) => !BINARY.test(f.name));
    show(first >= 0 ? first : Math.max(0, text0));
  }

  // ---------------------------------------------------- harita karoları
  function mapTilesField() {
    let v = "dark";
    try { v = localStorage.getItem("jarvis.mapTiles") || "dark"; } catch { /* */ }
    const custom = !TILE_SOURCES[v];
    return fld("Harita görünümü", `<select id="ui-maptiles"><option value="dark" ${v === "dark" ? "selected" : ""}>Koyu (OpenStreetMap, anahtarsız)</option><option value="light" ${v === "light" ? "selected" : ""}>Açık (OpenStreetMap, anahtarsız)</option><option value="custom" ${custom ? "selected" : ""}>Özel karo adresi…</option></select>
      <input id="ui-maptiles-url" class="${custom ? "" : "hidden"}" value="${esc(custom ? v : "")}" placeholder="https://…/{z}/{x}/{y}.png?key=ANAHTAR" autocomplete="off" spellcheck="false">`,
    "Özel adres: MapTiler/Stadia/Mapbox gibi kendi anahtarınızla. Koyu boyamak için adresin sonuna #dark ekleyin.");
  }
  // Ekran ayarları (bu cihazda saklanır): Jarvis'in kendiliğinden açtığı paneller ve pencere saydamlığı
  const screenFields = () => fld("Otomatik paneller", `<select id="ui-autopanels">${[["all", "Göreve göre + boştayken"], ["task", "Yalnız göreve göre"], ["off", "Kapalı"]].map(([v, t]) => `<option value="${v}" ${autoMode() === v ? "selected" : ""}>${t}</option>`).join("")}</select>`, "Jarvis arama, hava, plan, devre, kod ve ölçümleri siz istemeden ekranda açar; iş bitince toplar. Sesle: “otomatik panelleri kapat”.")
    + (ws && Workshop.fits() ? fld("Pencere saydamlığı", `<select id="ui-glass">${GLASS.map((t, i) => `<option value="${i}" ${ws.glass() === i ? "selected" : ""}>${t.charAt(0) + t.slice(1).toLocaleLowerCase("tr")}</option>`).join("")}</select>`, "Sesle: “daha saydam yap”, “saydamlığı azalt”.") : "");
  function bindScreenFields() {
    const a = $("#ui-autopanels"), g = $("#ui-glass");
    if (a) a.onchange = () => screen.run({ action: "auto_panels", mode: a.value }).then(screenChanged);
    if (g) g.onchange = () => ws.glass(g.value);
  }
  function bindMapTiles() {
    const s = $("#ui-maptiles"), u = $("#ui-maptiles-url");
    if (!s) return;
    s.onchange = () => { u.classList.toggle("hidden", s.value !== "custom"); if (s.value !== "custom") setTileSource(s.value); else if (u.value) setTileSource(u.value.trim()); };
    u.onchange = () => { if (/^https:\/\/\S*\{z\}/.test(u.value.trim())) setTileSource(u.value.trim()); else sys("Karo adresi https:// ile başlamalı ve {z}/{x}/{y} içermeli."); };
  }

  // ------------------------------------------------------- bilim (kimya/fizik)
  function openScience(ev) {
    $("#projects").classList.add("hidden");
    const p = ev.type === "chem_show" ? import("./science/molview.js").then((m) => m.openChem(ev)) : import("./science/physview.js").then((m) => m.openPhysics(ev));
    p.catch((e) => sys("⚗ Bilim penceresi açılamadı: " + e.message));
  }

  // ------------------------------------------------------------ 3D tasarım
  function open3d(ev) {
    $("#projects").classList.add("hidden");
    model3d().then(({ openModel3d }) => openModel3d(ev)).catch((e) => sys("◈ 3D: " + e.message));
  }
  function model3dCard(ev) {
    const el = addMsg("assistant", `**◈ 3D TASARIM · ${String(ev.name || ev.spec?.name || "Model").replace(/[*_`]/g, "")}**`);
    el.classList.add("m3-card");
    if (ev.png) { const img = new Image(); img.src = ev.png; img.alt = "3D önizleme"; el.appendChild(img); }
    const b = document.createElement("button");
    b.className = "btn primary"; b.textContent = "◈ 3D GÖRÜNTÜLE";
    b.onclick = () => open3d({ ...ev, png: undefined, show: true });
    el.appendChild(b);
    scroll();
  }

  // --------------------------------------------------------- simülatör
  function simOpen(ev) {
    $("#projects").classList.add("hidden");
    setTab("chat");
    bench.startWork("simulate_project", { project: ev.name || "" });
    openSimulator({
      name: ev.name, kind: ev.kind, code: ev.code, board: ev.board, diagram: ev.diagram, file: ev.file, inputs: ev.inputs || [], components: ev.components, connections: ev.connections,
      onPins: (pins) => bench.livePins(pins),
      onClose: () => { bench.livePins(null); if (bench.work?.tool === "simulate_project") bench.endWork(true); },
    });
  }
  async function simProject(p) {
    const pick = pickSimFile(p.files);
    if (!pick) { sys("Bu projede simüle edilecek .ino ya da .py dosyası yok."); return; }
    const code = await app.readProjectFile(p, pick.file);
    let diagram = null;
    const dj = p.files.find((f) => /(^|\/)diagram\.json$/.test(f.name));
    if (dj) { try { diagram = JSON.parse(await app.readProjectFile(p, dj)); } catch { /* */ } }
    let board = p.board;
    if (!board && diagram?.parts?.[0]?.type) board = /esp32/.test(diagram.parts[0].type) ? "esp32" : /nano/.test(diagram.parts[0].type) ? "nano" : /mega/.test(diagram.parts[0].type) ? "mega" : /pico/.test(diagram.parts[0].type) ? "pico" : "uno";
    let meta = null; const mj = p.files.find((f) => /(^|\/)project\.json$/.test(f.name)); if (mj) { try { meta = JSON.parse(await app.readProjectFile(p, mj)); } catch { /* elle bozulmuş */ } }
    simOpen({ name: p.name, kind: pick.kind, code, board: board || "uno", diagram, file: pick.file.name, inputs: meta?.sim?.inputs, components: meta?.components, connections: meta?.connections });
  }
  async function simProjectByPath(path, title) {
    try {
      const list = await app.projects();
      const p = list.find((x) => x.path === path || x.path.endsWith("/" + path) || path.endsWith(x.path));
      if (p) return simProject(p);
      sys("Proje bulunamadı: " + path);
    } catch (e) { sys("Simülasyon açılamadı: " + e.message); }
  }

  // ------------------------------------------------------------- ayarlar
  const fld = (label, html, help = "") => `<div class="field"><label>${label}</label><div>${html}${help ? `<div class="muted" style="font-size:11px">${help}</div>` : ""}</div></div>`;
  const txt = (path, val, type = "text", ph = "") => `<input type="${type}" data-path="${path}" value="${esc(val ?? "")}" placeholder="${esc(ph)}" autocomplete="off" autocapitalize="off" spellcheck="false">`;
  const chk = (path, val) => `<input type="checkbox" data-path="${path}" ${val ? "checked" : ""}>`;
  const area = (path, val, ph = "", rows = 2) => `<textarea data-path="${path}" rows="${rows}" placeholder="${esc(ph)}" spellcheck="true">${esc(val ?? "")}</textarea>`;
  // Kişilik + ev bilgileri bölümü (PC ve cihaz ayarlarında aynı; yalnızca yol öneki farklı)
  const WIT_OPTS = [["az", "Az — resmi ve ağırbaşlı"], ["orta", "Orta — ara sıra kuru espri"], ["çok", "Çok — sık ve iğneleyici"]];
  const personaFields = (pre, v) => `<fieldset class="persona-set"><legend>Kişilik ve ev bilgilerim</legend>
      <p class="muted">Jarvis bu bilgilerle evinizi ve sizi tanır; her konuşmada hatırlar. Sesle de anlatabilirsiniz: "Jarvis, kedimizin adı Pamuk" dediğinizde kendisi kaydeder. Bu bilgiler istek başına yapay zekâ sağlayıcısına (ör. Gemini) gönderilir: şifre ya da kart bilgisi yazmayın.</p>
      ${fld("Hitap", txt(pre.address, v.address || "efendim", "text", "efendim, patron, Hasan Bey…"), "Jarvis size böyle seslenir.")}
      ${fld("Mizah", sel(pre.wit, v.wit || "orta", WIT_OPTS))}
      ${fld("Kişilik notu", txt(pre.note, v.note || "", "text", "ör. daha resmi ol, sabahları kısa konuş"))}
      ${fld("Kendiliğinden konuşma", `<select id="care-level">${[["normal", "Gerektiğinde (mola, pil, yağmur, randevu)"], ["az", "Yalnız önemli durumlarda"], ["off", "Hiç (yalnız kurduğum hatırlatmalar)"]].map(([k, t]) => `<option value="${k}" ${app.care?.steward.level === k ? "selected" : ""}>${t}</option>`).join("")}</select>`, "“Bir saat beni rahatsız etme” de diyebilirsiniz.")}
      ${fld("Açılışta karşılama", `<input type="checkbox" id="care-greet" ${app.care?.steward.brief ? "checked" : ""}>`, "Günün ilk açılışında saat, hava, hatırlatmalar ve yarım kalan iş; istediğiniz an “durum raporu” deyin.")}
      ${HOME_FIELDS.map(([k, label, ph]) => fld(label, area(pre.home + "." + k, v.home?.[k] || "", ph, k === "notes" ? 2 : 3))).join("")}
      <div class="prov-actions"><button type="button" id="persona-interview">🎙 Jarvis'e evimi tanıtayım</button></div>
    </fieldset>`;
  const INTERVIEW = "Sana evimi tanıtmak istiyorum. Bana sırayla, her seferinde TEK kısa soru sor: evim ve odalar, evde yaşayanlar (evcil hayvanlar dahil), cihazlar ve akıllı ev, günlük rutinlerim, tercihlerim. Her cevabımı home_profile ile ilgili bölüme düzgün bir satır olarak kaydet. Bitince kısa bir özet yap.";
  function bindInterview(root, save) {
    const lv = $("#care-level", root), gr = $("#care-greet", root); if (lv) lv.onchange = () => { app.care.steward.level = lv.value; }; if (gr) gr.onchange = () => { app.care.steward.brief = gr.checked; };
    const btn = $("#persona-interview", root);
    if (btn) btn.onclick = async () => { await save(); $("#settings").classList.add("hidden"); setTab("chat"); submit(INTERVIEW); };
  }
  const sel = (path, val, opts) => `<select data-path="${path}">${opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(val) ? "selected" : ""}>${esc(l)}</option>`; }).join("")}</select>`;
  const LIVE_VOICES = ["Charon", "Puck", "Kore", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr"];
  const HELP = {
    gemini: 'Ücretsiz anahtar: <a href="https://aistudio.google.com/apikey" target="_blank">aistudio.google.com/apikey</a> — Canlı Mod ve web araması için gerekli.',
    abacus: 'RouteLLM anahtarı: <a href="https://routellm.abacus.ai" target="_blank">routellm.abacus.ai</a> (model: route-llm).',
    freellmapi: '<a href="https://github.com/tashfeenahmed/freellmapi" target="_blank">FreeLLMAPI</a> sunucunuzun adresi + Keys sayfasındaki anahtar.',
    openrouter: '<a href="https://openrouter.ai/keys" target="_blank">openrouter.ai/keys</a>', ollama: "Yerel Ollama (anahtar gerekmez).",
  };
  const PROV_LABEL = {
    gemini: "Gemini — önerilen · ücretsiz modeller", claude: "Claude — hesabınızla (Claude Code)",
    chatgpt: "ChatGPT — hesabınızla (Codex)", abacus: "Abacus RouteLLM", freellmapi: "FreeLLMAPI",
    openrouter: "OpenRouter", ollama: "Ollama (yerel)",
  };
  HELP.claude = "Claude Pro/Max hesabınızla çalışır: PC'de Claude Code kurulu olmalı ve <b>Hesapla giriş yap</b> ile bir kez oturum açılmalı. Kullanım hesabınızın limitinden düşer.";
  HELP.chatgpt = "ChatGPT Plus/Pro hesabınızla çalışır: PC'de Codex CLI kurulu olmalı ve <b>Hesapla giriş yap</b> ile ChatGPT hesabınızla oturum açılmalı.";
  let hostSettings = null, gptAccount = null;

  function collect(root, base) {
    const out = structuredClone(base);
    $$("[data-path]", root).forEach((el) => {
      const path = el.dataset.path.split(".");
      let val = el.type === "checkbox" ? el.checked : el.value;
      if (el.type === "number" || el.type === "range") val = val === "" ? 0 : Number(val);
      let o = out;
      for (let i = 0; i < path.length - 1; i++) o = o[path[i]] = o[path[i]] ?? (/^\d+$/.test(path[i + 1]) ? [] : {});
      o[path[path.length - 1]] = val;
    });
    return out;
  }

  /** Ayarlar → "Verilerimi aktar / yedekle" düğmeleri (telefonda ve PC penceresinde). */
  function bindTransfer(root) {
    const out = $("#xfer-out", root);
    if (!out) return;
    const opt = () => ({ keys: !!$("#xfer-keys", root)?.checked, projects: !!$("#xfer-proj", root)?.checked });
    const run = (id, busy, fn) => {
      const btn = $("#" + id, root);
      if (!btn) return;
      btn.onclick = async () => {
        const btns = $$("#xfer-set button", root);
        btns.forEach((x) => (x.disabled = true));
        out.textContent = busy;
        let msg = "", refresh = false;
        try { msg = (await fn()) || ""; }
        catch (e) { msg = "✗ " + (e.message || e); }
        finally { btns.forEach((x) => (x.disabled = (x.id === "xfer-from-pc" || x.id === "xfer-to-pc") && !app.pcConnected())); }
        refresh = last?.profile || last?.keys?.length;
        last = null;
        // anahtar/kişilik geldiyse form eski değerleri gösteriyor: Kaydet onları ezmesin diye yeniden çiz
        if (refresh && btn.id !== "xfer-to-pc") { await openSettings(); const o2 = $("#xfer-out"); if (o2) o2.textContent = msg; }
        else out.textContent = msg;
      };
    };
    let last = null;
    const told = (r) => { last = r; return r ? "✓ " + xferSummary(r) : ""; };
    run("xfer-from-pc", "PC'den alınıyor…" + (opt().keys ? " (PC ekranında anahtar onayı bekleniyor)" : ""), async () => told(await app.transfer.fromPC(opt())));
    run("xfer-to-pc", "PC'ye gönderiliyor…", async () => told(await app.transfer.toPC(opt())));
    run("xfer-save", "Yedek hazırlanıyor…", async () => {
      const how = await app.transfer.backup(opt());
      return how === "cancel" ? "" : how === "share" ? "✓ Yedek paylaşıldı (Dosyalar'a kaydedin)." : "✓ Yedek dosyası indirildi." + (opt().keys ? " ⚠ İçinde API anahtarları var; kimseyle paylaşmayın." : "");
    });
    run("xfer-load", "Yedek dosyası seçin…", async () => told(await app.transfer.restore()));
  }

  async function openSettings() {
    const body = $("#settings-body");
    $("#settings").classList.remove("hidden");
    if (app.mode === "host") {
      body.innerHTML = '<p class="muted">yükleniyor…</p>';
      try { hostSettings = await app.api("/api/settings"); } catch (e) { body.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
      renderHostSettings();
    } else renderDeviceSettings();
  }

  function renderHostSettings() {
    const s = hostSettings, b = $("#settings-body");
    let html = `<fieldset><legend>Genel</legend>
      ${fld("Adınız", txt("agent.user_name", s.agent.user_name))}
      ${fld("Ev konumu", txt("agent.home_location", s.agent.home_location, "text", "ör. Kadıköy, İstanbul ya da 40.99,29.03"), "\"En yakın … bul\" aramalarında konum alınamazsa kullanılır.")}
      ${fld("İş konumu", txt("agent.work_location", s.agent.work_location || "", "text", "ör. Maslak, İstanbul"), "\"İşe yol tarifi\" için.")}
      ${fld("Çalışma klasörü", txt("workspace", s.workspace, "text", "~/JarvisProjects"))}
      ${fld("Hızlı yerel komutlar", chk("agent.fast_intents", s.agent.fast_intents))}
      ${fld("Adım onayı", chk("agent.step_confirm", s.agent.step_confirm), "PC'de her eylemden önce sorar (adım adım kontrol).")}
      ${fld("Maks. adım", txt("agent.max_steps", s.agent.max_steps, "number"))}
      ${fld("Arayüz sesleri", `<input type="checkbox" id="ui-sounds" ${soundsOn ? "checked" : ""}>`)}
      ${fld("Arayüz ses seviyesi", `<input type="range" id="ui-vol" min="0" max="1" step="0.05" value="${sfx.vol}" style="width:140px">`)}
      ${fld("Akıcılık", `<select id="ui-perf">${[["auto", "Otomatik (cihaza göre ayarlanır)"], ["high", "Yüksek kalite"], ["mid", "Dengeli"], ["low", "Pil tasarrufu / eski cihaz"]].map(([v, t]) => `<option value="${v}" ${perfMode() === v ? "selected" : ""}>${t}</option>`).join("")}</select>`)}
      ${fld("Görünüm", `<select id="ui-theme"><option value="film" ${filmTheme() ? "selected" : ""}>Atölye (film ekranları)</option><option value="classic" ${filmTheme() ? "" : "selected"}>Klasik HUD</option></select>`)}
      ${screenFields()}
      ${mapTilesField()}
    </fieldset>${personaFields({ address: "agent.address", wit: "agent.wit", note: "agent.persona_note", home: "agent.home" }, { address: s.agent.address, wit: s.agent.wit, note: s.agent.persona_note, home: s.agent.home })}<fieldset><legend>Yapay zekâ</legend>
      ${fld("Ana beyin", sel("_primary", s.llm.order[0] || "gemini", s.llm.providers.map((p) => [p.name, PROV_LABEL[p.name] || p.name])), "Önce bu denenir; dolu/hatalıysa sıradakine geçilir.")}`;
    const card = (p, i, hl = false) => {
      return `<div class="card${hl ? " hl" : ""}"><div class="prov-head"><b>${esc(hl ? PROV_LABEL[p.name] || p.name : p.name)}</b><span class="badge ${p.api_key_set ? "on" : ""}">${p.api_key_set ? "anahtar var" : "anahtar yok"}</span>
          <label style="margin-left:auto">${chk(`llm.providers.${i}.enabled`, p.enabled)} etkin</label></div>
        <div class="muted">${HELP[p.name] || ""}</div>
        ${fld("API anahtarı", txt(`llm.providers.${i}.api_key`, "", "password", p.api_key || "anahtarı yapıştırın"))}
        ${p.type === "openai" ? fld("Base URL", txt(`llm.providers.${i}.base_url`, p.base_url)) : ""}
        ${fld("Hızlı model", txt(`llm.providers.${i}.models.fast`, p.models.fast))}
        ${fld("Zeki model", txt(`llm.providers.${i}.models.smart`, p.models.smart))}
        ${fld("Araç modu", sel(`llm.providers.${i}.tools_mode`, p.tools_mode, ["native", "prompt"]))}
        <div class="prov-actions"><button data-test="${esc(p.name)}">Test et</button><button data-models="${esc(p.name)}">Modelleri listele</button></div>
        <div class="test-result" id="tr-${esc(p.name)}"></div></div>`;
    };
    const acct = (p, i) => `<div class="card acct"><div class="prov-head"><b>${esc(PROV_LABEL[p.name] || p.name)}</b><span class="badge" id="ab-${esc(p.name)}">…</span>
        <label style="margin-left:auto">${chk(`llm.providers.${i}.enabled`, p.enabled)} kullan</label></div>
        <div class="muted">${HELP[p.name] || ""}</div>
        ${fld("Hızlı model", txt(`llm.providers.${i}.models.fast`, p.models.fast, "text", p.type === "claude_cli" ? "haiku" : "hesabın varsayılanı"))}
        ${fld("Zeki model", txt(`llm.providers.${i}.models.smart`, p.models.smart, "text", p.type === "claude_cli" ? "sonnet / opus" : "hesabın varsayılanı"))}
        <div class="prov-actions"><button data-acct="${esc(p.name)}" data-act="login">Hesapla giriş yap</button><button data-acct="${esc(p.name)}" data-act="install">Kur</button><button data-acct="${esc(p.name)}" data-act="status">Durum</button><button data-test="${esc(p.name)}">Test et</button></div>
        <div class="test-result" id="tr-${esc(p.name)}"></div></div>`;
    const gi = s.llm.providers.findIndex((p) => p.type === "gemini");
    if (gi >= 0) {
      const g = s.llm.providers[gi], go = g.options || {};
      html += card(g, gi, true).replace('<div class="prov-actions">', `${fld("Yalnızca ücretsiz modeller", `<input type="checkbox" data-path="llm.providers.${gi}.options.free_only" ${go.free_only !== false ? "checked" : ""}>`, "Kota dolunca Jarvis sıradaki ücretsiz Gemini modeline kendisi geçer.")}
        ${fld("Otomatik model değiştir", `<input type="checkbox" data-path="llm.providers.${gi}.options.auto_switch" ${go.auto_switch !== false ? "checked" : ""}>`)}
        <div class="prov-actions"><button data-free="${esc(g.name)}">Ücretsiz model sırası</button>`);
    }
    html += `<h4 class="sub">Hesabımla kullan (API anahtarı gerekmez)</h4>`;
    s.llm.providers.forEach((p, i) => { if (p.type === "claude_cli" || p.type === "codex_cli") html += acct(p, i); });
    html += `<details class="more"><summary>Diğer sağlayıcılar (Abacus, FreeLLMAPI…) ve sıra</summary>
      ${fld("Sıra", txt("llm.order", s.llm.order.join(", ")))}`;
    s.llm.providers.forEach((p, i) => { if (p.type === "openai") html += card(p, i); });
    html += `</details>`;
    const gm = s.game || {};
    const ug = s.upgrade || {};
    html += `</fieldset><fieldset><legend>Kendini geliştirme</legend>
      <p class="muted">"Sağ üst köşeye alışkanlık takipçisi ekle" deyin: Jarvis kodu yazar, testleri çalıştırır ve <b>"Kurayım mı?"</b> diye sorar. Onaylamadan hiçbir şey kurulmaz.</p>
      ${fld("Etkin", chk("upgrade.enabled", ug.enabled ?? true))}
      ${fld("Kodu yazan", sel("upgrade.engine", ug.engine || "auto", [["auto", "Claude Code varsa o, yoksa Jarvis"], ["claude", "Claude Code (hesabınızla)"], ["jarvis", "Jarvis'in ana beyni"]]))}
      <div id="ext-list" class="muted">yükleniyor…</div>
      <div class="prov-actions"><input id="ext-req" placeholder="ör. ekranın üstüne yılbaşı ışıkları ekle" aria-label="Yeni özellik isteği"><button id="ext-make">Yaz ve test et</button></div>`;
    html += `</fieldset><fieldset><legend>Oyun modu</legend>
      ${fld("Beyin", sel("game.provider", gm.provider || "gemini", s.llm.providers.map((p) => [p.name, PROV_LABEL[p.name] || p.name])), "Hız için Gemini önerilir (hesap tabanlı beyinler her kararda birkaç saniye gecikir).")}
      ${fld("Model", txt("game.model", gm.model, "text", "boş = sağlayıcının hızlı modeli"))}
      ${fld("Kare genişliği", txt("game.frame_width", gm.frame_width, "number"))}
      ${fld("Hareket kareleri", chk("game.motion_frames", gm.motion_frames), "Her kararda 2 kare gönderir (hareket yönünü görür).")}
      ${fld("Maks. dakika", txt("game.max_minutes", gm.max_minutes, "number"))}
      ${fld("Ben dokununca duraklat", chk("game.pause_on_user_input", gm.pause_on_user_input))}
      ${fld("Oyun öndeyken oyna", chk("game.pause_when_unfocused", gm.pause_when_unfocused))}`;
    const lv = s.live || {};
    html += `</fieldset><fieldset><legend>Canlı Mod (ekranı canlı görür, sürekli dinler)</legend>
      ${gptFields(s, { fld, sel })}
      ${fld("Gemini modeli", txt("live.model", lv.model), "Kabul edilmezse yedek modeller denenir.")}
      ${fld("Gemini'nin sesi", sel("live.voice", lv.voice, LIVE_VOICES.includes(lv.voice) ? LIVE_VOICES : [lv.voice, ...LIVE_VOICES]))}
      ${fld("Ekranı gönder", chk("live.send_screen", lv.send_screen))}
      ${fld("Kare/sn", txt("live.fps", lv.fps, "number"))}
      ${fld("Kare genişliği", txt("live.frame_width", lv.frame_width, "number"))}
      ${fld("Ses çıkışı", sel("live.audio_mode", lv.audio_mode, [["speaker", "Hoparlör (yankı koruması)"], ["headphones", "Kulaklık (en hızlı)"]]))}
      ${fld("Söz kesme eşiği", txt("live.barge_in_level", lv.barge_in_level, "number"), "Hoparlörde Jarvis konuşurken sözünü kesmek için gereken ses yüksekliği.")}
      ${fld("Konuşma kapısı", chk("live.speech_gate", lv.speech_gate !== false), "Kimse konuşmuyorken ortam sesi gönderilmez; Jarvis gürültüden hayali cümleler duymaz.")}
      ${fld("Mikrofon hassasiyeti", sel("live.sensitivity", lv.sensitivity || "normal", [["high", "Yüksek — kısık sesle de duysun"], ["normal", "Normal"], ["low", "Düşük — gürültülü ortam"]]), "Jarvis bazen sizi duymuyorsa Yüksek; TV'den/gürültüden söz uyduruyorsa Düşük.")}
      ${fld("Konuşma eşiği", txt("live.min_speech", lv.min_speech ?? 380, "number"), "İnce ayar: konuşma sayılacak en düşük ses (varsayılan 380; hassasiyet bununla çarpılır).")}
      ${fld("Sessizlik (ms)", txt("live.silence_ms", lv.silence_ms, "number"))}
      ${fld("Açılışta başlat", chk("live.auto_start", lv.auto_start))}
      ${fld("“Hey Jarvis” deyince", sel("live.wake_opens", lv.wake_opens ? "true" : "false", [["false", "Tek komut dinle"], ["true", "Eller serbest: Canlı Mod'u aç"]]), "Eller serbest: ilk sözünüzle Canlı Mod açılır, uyandırma kelimesi gerekmeden konuşmaya devam edersiniz. Sesle: “eller serbest modu aç”.")}
      ${fld("Sessizlikte kapat (dk)", txt("live.idle_minutes", lv.idle_minutes ?? 3, "number"), "“Hey Jarvis” ile açılan Canlı Mod bu kadar sessizlikten sonra kapanır, yine “Hey Jarvis” beklenir (0: kapanmaz).")}
    </fieldset>${voiceFields(true, s, { fld, txt, chk, sel, esc })}<fieldset><legend>Dinleme ve konuşma</legend>
      ${fld("Ses etkin", chk("voice.enabled", s.voice.enabled))}
      ${fld("Uyandırma", sel("voice.wake_engine", s.voice.wake_engine, ["openwakeword", "none"]))}
      ${fld("Hassasiyet (0-1)", txt("voice.wake_threshold", s.voice.wake_threshold, "number"))}
      ${fld("Konuşma tanıma", sel("voice.stt_engine", s.voice.stt_engine, ["auto", "whisper", "gemini"]))}
      ${fld("Whisper modeli", sel("voice.whisper_model", s.voice.whisper_model, ["base", "small", "medium", "large-v3-turbo"]))}
      ${fld("Dil", sel("voice.language", s.voice.language, ["tr", "en", "auto"]))}
      ${fld("Takip dinlemesi (sn)", txt("voice.follow_up_seconds", s.voice.follow_up_seconds, "number"), "Yanıttan sonra “Hey Jarvis” demeden devam edebileceğiniz süre.")}
      ${fld("Ne zaman konuşsun", sel("voice.speak_mode", s.voice.speak_mode, [["voice_only", "sesli komutta"], ["always", "her zaman"], ["never", "asla"]]))}
    </fieldset><fieldset><legend>PC kontrolü</legend>
      ${fld("Monitör", txt("computer.monitor", s.computer.monitor, "number"))}
      ${fld("Görüntü genişliği", txt("computer.screenshot_max_width", s.computer.screenshot_max_width, "number"))}
      ${fld("Maks. öğe", txt("computer.uia_max_elements", s.computer.uia_max_elements, "number"))}
      ${fld("Web otomasyonu", chk("computer.browser_automation", s.computer.browser_automation))}
      ${fld("Tarayıcı", sel("computer.browser_channel", s.computer.browser_channel, ["msedge", "chrome"]))}
    </fieldset><fieldset><legend>Ekran katmanı (ekrana yazı/işaret)</legend>
      ${fld("Etkin", chk("overlay.enabled", s.overlay?.enabled ?? true), "Jarvis ekrana işaret, kutu, ok ve yazı çizebilir; tıklamaları engellemez, ekran görüntüsüne girmez.")}
      ${fld("Tıklayacağı yeri göster", chk("overlay.show_actions", s.overlay?.show_actions ?? true))}
      ${fld("Altyazı", sel("overlay.captions", s.overlay?.captions || "voice", [["voice", "sesli/canlı yanıtlarda"], ["always", "her yanıtta"], ["never", "kapalı"]]))}
      ${fld("Altyazı süresi (sn)", txt("overlay.caption_seconds", s.overlay?.caption_seconds ?? 9, "number"))}
      ${fld("Durum küresi", chk("overlay.status_orb", s.overlay?.status_orb ?? true), "Sağ altta: dinliyorum / düşünüyorum / konuşuyorum.")}
    </fieldset><fieldset><legend>Güvenlik</legend>
      ${fld("Tehlikeli işlemde onay", chk("safety.confirm_dangerous", s.safety.confirm_dangerous))}
      ${fld("Terminal onayı", sel("safety.shell_confirm", s.safety.shell_confirm, [["dangerous", "tehlikeliyse"], ["always", "her zaman"], ["never", "asla"]]))}
    </fieldset><fieldset><legend>Raspberry Pi</legend>
      ${fld("Adres", txt("pi.host", s.pi.host))}
      ${fld("Kullanıcı", txt("pi.username", s.pi.username))}
      ${fld("Şifre", txt("pi.password", s.pi.password, "password"))}
      ${fld("Pi Agent URL", txt("pi.agent_url", s.pi.agent_url, "text", "http://raspberrypi.local:8770"))}
      ${fld("Pi Agent token", txt("pi.agent_token", s.pi.agent_token, "password"))}
    </fieldset><fieldset><legend>Arduino</legend>
      ${fld("arduino-cli yolu", txt("arduino.cli_path", s.arduino.cli_path))}
      ${fld("Varsayılan kart (FQBN)", txt("arduino.default_fqbn", s.arduino.default_fqbn))}
    </fieldset><fieldset><legend>Uzaktan erişim (iPhone/iPad)</legend>
      ${fld("Ağdan erişime izin ver", chk("server.remote_enabled", s.server.remote_enabled))}
      ${fld("Port", txt("server.port", s.server.port, "number"))}
      ${fld("Tam ekran ATÖLYE ile aç", chk("server.workshop", s.server.workshop ?? false), "PC penceresi resimlerdeki gibi çok pencereli tam ekran arayüzle açılır (Ctrl+Alt+A ile her zaman açılıp kapanır).")}
      <p class="muted">Port/uzaktan erişim değişiklikleri yeniden başlatınca geçerli olur.</p>
    </fieldset><fieldset id="xfer-set"><legend>Verilerimi aktar / yedekle</legend>
      <p class="muted">Bu PC'nin sohbetleri, hafızası, kişilik ve ev bilgileri tek dosyada. Yeni PC'ye geçerken ya da telefona taşımak için kullanın (telefonda: Ayarlar → Verilerimi aktar → Yedekten yükle). Eşleşmiş telefon bağlıyken telefondan "PC'den al" da aynı işi yapar.</p>
      ${fld("API anahtarları da", `<input type="checkbox" id="xfer-keys">`, "Anahtarlı yedek dosyasını kimseyle paylaşmayın.")}
      <div class="prov-actions"><button id="xfer-save">💾 Yedek dosyası indir</button><button id="xfer-load">📂 Yedekten yükle</button></div>
      <div class="test-result" id="xfer-out"></div>
    </fieldset>`;
    const b2 = b; b2.innerHTML = html;
    bindTransfer(b);
    $("#ui-sounds").onchange = (e) => setSounds(e.target.checked);
    $("#ui-vol").oninput = (e) => { sfx.vol = +e.target.value; play("notify", { force: true }); };
    $("#ui-theme").onchange = (e) => setTheme(e.target.value === "film");
    $("#ui-perf") && ($("#ui-perf").onchange = (e) => setPerfMode(e.target.value));
    bindScreenFields();
    bindMapTiles();
    $$("[data-test]", b).forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.test);
      out.textContent = "test ediliyor…";
      await saveHost(false);
      const r = await app.api("/api/test_provider", { method: "POST", body: { name: btn.dataset.test } }).catch((e) => ({ ok: false, error: e.message }));
      $("#tr-" + btn.dataset.test).textContent = r.ok ? `✓ ${r.model} (${r.ms} ms): ${r.reply}` : `✗ ${r.error}`;
    }));
    const acctStatus = async (name) => {
      const badge = $("#ab-" + name);
      const r = await app.api("/api/account", { method: "POST", body: { name, action: "status" } }).catch((e) => ({ detail: e.message }));
      if (badge) { badge.textContent = !r.installed ? "kurulu değil" : r.logged_in ? "giriş yapıldı" : "giriş yok"; badge.className = "badge " + (r.logged_in ? "on" : r.installed ? "warn" : ""); }
      return r;
    };
    $$(".acct [data-acct]", b).forEach((btn) => (btn.onclick = async () => {
      const name = btn.dataset.acct, out = $("#tr-" + name);
      if (btn.dataset.act === "status") { out.textContent = "kontrol ediliyor…"; const r = await acctStatus(name); out.textContent = r.detail || ""; return; }
      await saveHost(false);
      const r = await app.api("/api/account", { method: "POST", body: { name, action: btn.dataset.act } }).catch((e) => ({ message: e.message }));
      $("#tr-" + name).textContent = r.message || "";
      if (btn.dataset.act === "login") setTimeout(() => acctStatus(name), 20000);
    }));
    s.llm.providers.filter((p) => p.type === "claude_cli" || p.type === "codex_cli").forEach((p) => acctStatus(p.name));
    const extList = async () => {
      const box = $("#ext-list");
      if (!box) return;
      const r = await app.api("/api/extensions").catch(() => ({ extensions: [] }));
      box.innerHTML = r.extensions.length ? r.extensions.map((x) => `<div class="ext-row"><b>${esc(x.title)}</b> <span class="muted">${esc(x.description || "")}</span>
        <span class="prov-actions"><button data-ext="${esc(x.slug)}" data-act="${x.enabled ? "disable" : "enable"}">${x.enabled ? "Gizle" : "Göster"}</button><button data-ext="${esc(x.slug)}" data-act="rollback">Önceki sürüm</button><button data-ext="${esc(x.slug)}" data-act="remove">Sil</button></span></div>`).join("") : "Henüz eklenmiş özellik yok.";
      $$("[data-ext]", box).forEach((btn) => (btn.onclick = async () => {
        if (btn.dataset.act === "remove" && !confirm("Silinsin mi?")) return;
        await app.api("/api/extensions", { method: "POST", body: { action: btn.dataset.act, slug: btn.dataset.ext } }).catch(() => {});
        extList();
      }));
    };
    extList();
    const mk = $("#ext-make");
    if (mk) mk.onclick = async () => {
      const req = $("#ext-req").value.trim();
      if (!req) return;
      await app.api("/api/extensions", { method: "POST", body: { action: "create", request: req } }).catch((e) => sys("✗ " + e.message));
      $("#ext-req").value = "";
      sys("🧩 Yazmaya başladım; testler geçince “Kurayım mı?” diye soracağım.");
    };
    $$("[data-free]", b).forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.free);
      out.textContent = "keşfediliyor…";
      const r = await app.api("/api/gemini/free").catch((e) => ({ error: e.message }));
      out.innerHTML = r.error ? "✗ " + esc(r.error) : r.chain.map((m, i) => `${i + 1}. ${esc(m)}${r.cooling[m] ? ` <span class="muted">(${esc(r.cooling[m].why)}, ${new Date(r.cooling[m].until * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}'e kadar)</span>` : ""}${m === r.model ? " ◀ şu an" : ""}`).join("<br>");
    }));
    $$("[data-models]", b).forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.models);
      out.textContent = "alınıyor…";
      const r = await app.api(`/api/models?provider=${encodeURIComponent(btn.dataset.models)}`).catch(() => ({ models: [] }));
      out.textContent = r.models.length ? r.models.join(", ") : "liste alınamadı (sağlayıcı etkin ve anahtarlı mı?)";
    }));
    $("#settings-save").onclick = () => saveHost(true);
    bindInterview(b, () => saveHost(false));
    // ses bölümü: anahtar yazıldıysa listelemeden önce kaydedilir; "Seç" hemen geçerli olur
    const put = (body) => app.api("/api/settings", { method: "PUT", body }).then((r) => { hostSettings = r; });
    const keep = async (n) => { const i = $(`[data-path="voice.${n}.api_key"]`, b), key = i?.value.trim(); if (key) { await put({ voice: { [n]: { api_key: key } } }); i.value = ""; i.placeholder = hostSettings.voice[n].api_key; } };
    gptAccount = bindGpt(b, { esc, host: true, pc: () => true, api: app.api });
    bindVoice(b, {
      esc, list: async (n, o) => { await keep(n); return app.voiceList(n, o); }, play: (n, id) => app.voicePreview(n, id),
      choose: (r) => put({ voice: { tts_engine: r.engine, ...(r.engine === "edge" ? { tts_voice: r.id } : { [r.engine]: { voice_id: r.id, voice_name: r.name } }) }, live: { voice_engine: ["cartesia", "fish"].includes(r.engine) ? "auto" : hostSettings.live.voice_engine } }),
    });
  }
  async function saveHost(close) {
    const c = collect($("#settings-body"), hostSettings);
    c.llm.order = String(c.llm.order).split(",").map((x) => x.trim()).filter(Boolean);
    if (c._primary) c.llm.order = [c._primary, ...c.llm.order.filter((n) => n !== c._primary)];
    delete c._primary;
    c.llm.providers = c.llm.providers.map((p) => { const o = { ...p }; if (!o.api_key) delete o.api_key; delete o.api_key_set; return o; });
    for (const n of ["cartesia", "fish"]) { if (!c.voice?.[n]?.api_key) delete c.voice?.[n]?.api_key; delete c.voice?.[n]?.api_key_set; }   // boş: kayıtlı anahtar kalsın
    delete c.server.devices;
    try {
      hostSettings = await app.api("/api/settings", { method: "PUT", body: c });
      if (close) $("#settings").classList.add("hidden"); else renderHostSettings();
      app.refreshState?.();
      sys("Ayarlar kaydedildi");
    } catch (e) { alert("Kaydedilemedi: " + e.message); }
  }

  function renderDeviceSettings() {
    const s = app.settings, b = $("#settings-body");
    let html = `<fieldset><legend>Genel</legend>
      ${fld("Adınız", txt("userName", s.userName))}
      ${fld("Ev konumu", txt("homeLocation", s.homeLocation, "text", "ör. Kadıköy, İstanbul ya da 40.99,29.03"), "\"Eve götür\" ve konum izni yoksa harita aramalarında kullanılır.")}
      ${fld("İş konumu", txt("workLocation", s.workLocation || "", "text", "ör. Maslak, İstanbul"), "\"İşe yol tarifi\" için.")}
      ${fld("Çalışma şekli", sel("mode", s.mode, [["auto", "Otomatik (PC varsa PC, yoksa bu cihaz)"], ["pc", "Her zaman PC"], ["local", "Her zaman bu cihaz"]]))}
      ${fld("Arayüz sesleri", `<input type="checkbox" id="ui-sounds" ${soundsOn ? "checked" : ""}>`)}
      ${fld("Arayüz ses seviyesi", `<input type="range" id="ui-vol" min="0" max="1" step="0.05" value="${sfx.vol}" style="width:140px">`)}
      ${fld("Akıcılık", `<select id="ui-perf">${[["auto", "Otomatik (cihaza göre ayarlanır)"], ["high", "Yüksek kalite"], ["mid", "Dengeli"], ["low", "Pil tasarrufu / eski cihaz"]].map(([v, t]) => `<option value="${v}" ${perfMode() === v ? "selected" : ""}>${t}</option>`).join("")}</select>`)}
      ${fld("Görünüm", `<select id="ui-theme"><option value="film" ${filmTheme() ? "selected" : ""}>Atölye (film ekranları)</option><option value="classic" ${filmTheme() ? "" : "selected"}>Klasik HUD</option></select>`)}
      ${screenFields()}
      ${mapTilesField()}
    </fieldset>${personaFields({ address: "address", wit: "wit", note: "personaNote", home: "home" }, { address: s.address, wit: s.wit, note: s.personaNote, home: s.home })}<fieldset><legend>Yapay zekâ (bu cihaz)</legend>
      ${fld("Ana beyin", sel("_primary", s.providers[0]?.name, s.providers.map((p) => [p.name, PROV_LABEL[p.name] || p.name])))}
      <p class="muted">Anahtarlar yalnızca bu cihazda saklanır ve doğrudan sağlayıcıya gönderilir. Claude/ChatGPT hesap modu PC'ye bağlıyken PC üzerinden çalışır.</p>`;
    const dcard = (p, i) => {
      const hl = p.kind === "gemini";
      return `<div class="card${hl ? " hl" : ""}"><div class="prov-head"><b>${esc(hl ? PROV_LABEL[p.name] || p.name : p.name)}</b><span class="badge ${p.apiKey ? "on" : ""}">${p.apiKey ? "anahtar var" : "anahtar yok"}</span>
        <label style="margin-left:auto">${chk(`providers.${i}.enabled`, p.enabled)} etkin</label></div>
        <div class="muted">${HELP[p.name] || ""}</div>
        ${fld("API anahtarı", txt(`providers.${i}.apiKey`, p.apiKey, "password"))}
        ${p.kind === "openai" ? fld("Base URL", txt(`providers.${i}.baseURL`, p.baseURL, "url", p.name === "freellmapi" ? "https://freellm.ornek.com/v1" : "")) : ""}
        ${fld("Hızlı model", txt(`providers.${i}.fast`, p.fast))}
        ${fld("Zeki model", txt(`providers.${i}.smart`, p.smart))}
        ${hl ? fld("Yalnızca ücretsiz modeller", `<input type="checkbox" data-path="providers.${i}.freeOnly" ${p.freeOnly !== false ? "checked" : ""}>`, "Kota dolunca sıradaki ücretsiz modele kendiliğinden geçer.") : ""}
        <div class="prov-actions"><button data-test="${i}">Test et</button><button data-models="${i}">Modelleri listele</button></div>
        <div class="test-result" id="tr-${i}"></div></div>`;
    };
    s.providers.forEach((p, i) => { if (p.kind === "gemini") html += dcard(p, i); });
    html += `<details class="more"><summary>Diğer sağlayıcılar (Abacus, FreeLLMAPI, OpenRouter)</summary>`;
    s.providers.forEach((p, i) => { if (p.kind !== "gemini") html += dcard(p, i); });
    html += `</details><p class="muted">Not: Tarayıcıdan doğrudan erişimde sağlayıcının CORS'a izin vermesi gerekir (Gemini izin verir). İzin vermeyen sağlayıcılar PC'ye bağlıyken PC üzerinden çalışır.</p>
      </fieldset><fieldset><legend>Canlı Mod (bu cihaz)</legend>
      ${gptFields(s, { fld, sel })}
      ${fld("Gemini modeli", txt("live.model", s.live.model))}
      ${fld("Gemini'nin sesi", sel("live.voice", s.live.voice, LIVE_VOICES))}
      ${fld("Açılışta başlat", chk("live.autoStart", !!s.live.autoStart), "Eller serbest: uygulama açılınca ekrana ilk dokunuşunuzla Canlı Mod başlar; sonrasında yalnızca konuşursunuz.")}
      ${fld("Kamerayla başla", chk("live.camera", s.live.camera), "PC bağlı değilken Canlı Mod kamera açık başlasın. Oturum sırasında 📷 düğmesiyle her zaman açıp kapatabilirsiniz (PC bağlıyken de).")}
      ${fld("Kamera yönü", sel("live.cameraFacing", s.live.cameraFacing || "user", [["user", "Ön kamera — Jarvis sizi görsün"], ["environment", "Arka kamera — çevreyi göstersin"]]))}
      ${fld("Kendiliğinden yorum", chk("live.camComment", s.live.camComment !== false), "Kamera açıkken sahnede yeni bir şey olunca (siz sessizken) Jarvis ara sıra kısa bir yorum yapar.")}
      ${fld("Konuşma kapısı", chk("live.speechGate", s.live.speechGate !== false), "Kimse konuşmuyorken ortam sesi gönderilmez; Jarvis gürültüden/TV'den hayali cümleler duymaz.")}
      ${fld("Mikrofon hassasiyeti", sel("live.micSensitivity", s.live.micSensitivity || "normal", [["high", "Yüksek — kısık sesle de duysun"], ["normal", "Normal"], ["low", "Düşük — gürültülü ortam"]]), "Jarvis bazen sizi duymuyorsa Yüksek; TV'den/gürültüden söz uyduruyorsa Düşük. Konuşurken üstte 'DUYUYORUM' yazar.")}
    </fieldset>${voiceFields(false, s, { fld, txt, chk, sel, esc }, { pc: app.pcConnected() })}<fieldset><legend>Dinleme ve konuşma</legend>
      ${fld("Yanıtları seslendir", chk("voice.speak", s.voice.speak))}
      ${fld("Yanıttan sonra yeniden dinle", chk("voice.follow", s.voice.follow !== false), "Sesle sorduysanız Jarvis yanıtını bitirince mikrofon kendiliğinden açılır; düğmeye yeniden basmanız gerekmez.")}
      ${fld("Dil", sel("voice.lang", s.voice.lang, [["tr-TR", "Türkçe"], ["en-US", "English (US)"], ["en-GB", "English (UK)"], ["de-DE", "Deutsch"]]))}
    </fieldset><fieldset><legend>Uzaktan kumanda (🎮)</legend>
      ${fld("Bakış hassasiyeti", txt("pad.sens", s.pad?.sens ?? 1.6, "number"))}
      ${fld("Tuşlar", txt("pad.buttons", s.pad?.buttons ?? "", "text", "space,shift,ctrl,e,r,f,q,tab,esc,1,2,3"), "Kumanda ekranındaki tuşlar (virgülle).")}
    </fieldset><fieldset><legend>PC</legend>
      <p class="muted">${app.pcConnected() ? "✓ Bağlı: " + esc(s.pc.url) : s.pc.token ? "Kayıtlı: " + esc(s.pc.url) + " (şu an ulaşılamıyor)" : "Eşleşmiş PC yok."}</p>
      <div class="prov-actions"><button id="set-pair">PC eşleştir / bağlantı</button></div>
    </fieldset><fieldset><legend>Raspberry Pi (Pi Agent)</legend>
      ${fld("Adres", txt("pi.url", s.pi.url, "url", "https://raspberrypi.tail1234.ts.net"))}
      ${fld("Token", txt("pi.token", s.pi.token, "password"))}
    </fieldset><fieldset id="xfer-set"><legend>Verilerimi aktar / yedekle</legend>
      <p class="muted">Sohbetler, hafıza, kişilik ve ev bilgileri PC ile bu cihaz arasında taşınır; aynı mesaj iki kez yazılmaz. Yeni telefona geçerken yedek dosyasını kullanın.</p>
      ${fld("API anahtarları da", `<input type="checkbox" id="xfer-keys">`, "PC'den alırken PC ekranında onay istenir. Anahtarlı yedek dosyasını kimseyle paylaşmayın.")}
      ${fld("Yedeğe projeler de", `<input type="checkbox" id="xfer-proj">`, "Bu cihazdaki 3D, kod ve devre projeleri (en çok 4 MB)")}
      <div class="prov-actions">
        <button id="xfer-from-pc" ${app.pcConnected() ? "" : "disabled"}>⬇ PC'den al</button>
        <button id="xfer-to-pc" ${app.pcConnected() ? "" : "disabled"}>⬆ PC'ye gönder</button>
        <button id="xfer-save">💾 Yedek dosyası indir</button>
        <button id="xfer-load">📂 Yedekten yükle</button>
      </div><div class="test-result" id="xfer-out">${app.pcConnected() ? "" : "PC'den al/gönder için önce PC'ye bağlanın."}</div>
    </fieldset><fieldset><legend>Veriler</legend>
      <div class="prov-actions"><button id="clr-hist">Sohbet geçmişini sil</button><button id="clr-mem">Hafızayı göster</button></div><div class="test-result" id="mem-out"></div>
    </fieldset><p class="muted" style="text-align:center">J.A.R.V.I.S. web uygulaması · ${location.protocol === "https:" ? "güvenli bağlantı" : "http"}</p>`;
    b.innerHTML = html;
    $("#ui-sounds").onchange = (e) => setSounds(e.target.checked);
    $("#ui-vol").oninput = (e) => { sfx.vol = +e.target.value; play("notify", { force: true }); };
    $("#ui-theme").onchange = (e) => setTheme(e.target.value === "film");
    $("#ui-perf") && ($("#ui-perf").onchange = (e) => setPerfMode(e.target.value));
    bindScreenFields();
    bindMapTiles();
    $("#set-pair").onclick = () => { $("#settings").classList.add("hidden"); openPair(); };
    $("#clr-hist").onclick = () => { memory.clearHistory(); messages.innerHTML = ""; sys("Sohbet geçmişi silindi"); };
    bindTransfer(b);
    $("#clr-mem").onclick = () => {
      const out = $("#mem-out"), f = memory.facts();
      out.innerHTML = f.length ? f.map((x) => `<div>#${x.id} ${esc(x.text)} <button class="mini" data-forget="${x.id}">sil</button></div>`).join("") : "Hafıza boş.";
      $$("[data-forget]", out).forEach((bt) => (bt.onclick = () => { memory.remove(+bt.dataset.forget); $("#clr-mem").click(); }));
    };
    const providerFor = (i) => { const cfg = collect(b, app.settings).providers[i]; return cfg.kind === "gemini" ? new GeminiProvider(cfg) : new OpenAIProvider(cfg); };
    $$("[data-test]", b).forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.test);
      out.textContent = "test ediliyor…";
      const t0 = performance.now();
      try {
        const r = await providerFor(+btn.dataset.test).chat([{ role: "user", text: "Sadece 'hazır' yaz." }], { tier: "fast" });
        out.textContent = `✓ ${r.model || ""} (${Math.round(performance.now() - t0)} ms): ${r.text.slice(0, 60)}`;
      } catch (e) { out.textContent = "✗ " + (e.message || e); }
    }));
    $$("[data-models]", b).forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.models);
      out.textContent = "alınıyor…";
      try { const m = await providerFor(+btn.dataset.models).listModels(); out.textContent = m.length ? m.join(", ") : "liste boş"; }
      catch (e) { out.textContent = "✗ " + (e.message || e); }
    }));
    const saveDevice = () => {
      const c = collect(b, app.settings);
      if (c._primary) { const i = c.providers.findIndex((p) => p.name === c._primary); if (i > 0) c.providers.unshift(...c.providers.splice(i, 1)); }
      delete c._primary;
      for (const def of DEFAULT_PROVIDERS) { const p = c.providers.find((x) => x.name === def.name); if (p) p.apiKey = String(p.apiKey || "").trim(); }
      c.address = String(c.address || "").trim() || "efendim";
      app.saveSettings(c);
      return app.pushProfile?.();   // PC bağlıysa kişilik + ev bilgileri PC'ye de yazılır
    };
    $("#settings-save").onclick = () => {
      saveDevice();
      $("#settings").classList.add("hidden");
      sys("Ayarlar kaydedildi");
    };
    bindInterview(b, saveDevice);
    const form = () => collect(b, app.settings).voice;
    gptAccount = bindGpt(b, { esc, host: false, pc: app.pcConnected, api: app.api });
    bindVoice(b, {
      esc, list: (n, o) => app.voiceList(n, o, form()), play: (n, id) => app.voicePreview(n, id, form()),
      choose: async (r) => {
        const v = form(), c = v[r.engine]; Object.assign(c, { voiceId: r.id, voiceName: r.name }); v.engine = r.engine;
        app.settings.voice = v; app.settings.live.voiceEngine = "auto"; app.saveSettings(app.settings);
        if (!c.apiKey) { const x = await app.voiceRun({ action: "use", engine: r.engine, voice: r.id }); if (!x.ok) throw new Error(x.text); }   // anahtar PC'de: ses orada seçilir
      },
    });
  }

  return {
    handle, setTheme, setConn, sys, addMsg, renderTelemetry, renderProviders, refreshCore, welcome, setTab, openPair, openSettings, toggleScreen, simOpen, screenCommand, dalSaid, dalBagla, dalAc, ekran, bildir, bench, proje,
    setStepBtn, setSpeakBtn, core, state: S, ext, web,
    setPartial(t) { sub(t ? "“" + t + "”" : ""); },
    setVoice(v) { S.voice = v; refreshCore(); },
  };
}

export function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad|Macintosh.*Mobile|Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  return "Tarayıcı";
}

/** Projeler: cihazdaki sanal dosya sisteminden gruplar. */
export async function localProjects() {
  const all = await fs.list("");
  const groups = new Map();
  for (const f of all) {
    const parts = f.path.split("/");
    const grouped = parts[0] === "arduino" || parts[0] === "pi" || parts[0] === "3d";
    const key = parts.length > 2 && grouped ? parts.slice(0, 2).join("/") : parts.length > 1 ? parts[0] : "(kök)";
    if (!groups.has(key)) groups.set(key, { path: key, name: key.split("/").pop(), files: [], kind: grouped ? parts[0] : "dosya" });
    groups.get(key).files.push({ name: f.path.slice(key === "(kök)" ? 0 : key.length + 1), path: f.path });
  }
  for (const g of groups.values()) {
    const pj = g.files.find((f) => f.name === "project.json");
    if (pj) { try { const m = JSON.parse(await fs.read(pj.path)); Object.assign(g, { name: m.name || g.name, board: m.board, description: m.description, fire: !!m.effect, ...(m.bos && !m.components ? { bos: true } : {}) }); } catch { /* */ } }
  }
  return [...groups.values()];
}
