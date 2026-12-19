/* J.A.R.V.I.S. masaüstü arayüzü */
(() => {
  const $ = (s) => document.querySelector(s);
  const messages = $("#messages"), activity = $("#activity"), input = $("#input");
  const reactor = $("#reactor");
  let ws = null, current = null, currentStep = -1, attachments = [], lastState = "idle";
  let voiceState = "idle", voiceMuted = false, pendingConfirm = null;

  // ------------------------------------------------------------ markdown
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>')
      .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank">$2</a>');
  }
  function md(text) {
    const parts = String(text || "").split(/```/);
    let html = "";
    parts.forEach((p, i) => {
      if (i % 2 === 1) {
        const nl = p.indexOf("\n");
        const lang = nl > 0 ? p.slice(0, nl).trim() : "";
        const code = nl > 0 ? p.slice(nl + 1) : p;
        html += `<pre><button class="copy">kopyala</button><code data-lang="${esc(lang)}">${esc(code)}</code></pre>`;
        return;
      }
      if (parts.length > 1) p = p.replace(i > 0 ? /^\n+/ : /$^/, "").replace(i < parts.length - 1 ? /\n+$/ : /$^/, "");
      const lines = esc(p).split("\n");
      let inList = false, inTable = false;
      for (let line of lines) {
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
  messages.addEventListener("click", (e) => {
    if (e.target.classList.contains("copy")) {
      navigator.clipboard.writeText(e.target.nextElementSibling.textContent);
      e.target.textContent = "kopyalandı ✓";
      setTimeout(() => (e.target.textContent = "kopyala"), 1500);
    }
  });

  // ------------------------------------------------------------- render
  const scroll = () => { const c = $("#chat"); c.scrollTop = c.scrollHeight; };
  function addMsg(role, text, extra = {}) {
    const el = document.createElement("div");
    el.className = `msg ${role}`;
    if (extra.source && extra.source !== "ui") {
      el.innerHTML = `<div class="src">${extra.source === "voice" ? "🎤 sesli" : extra.source === "ios" ? "📱 iPhone/iPad" : esc(extra.source)}</div>`;
    }
    const body = document.createElement("div");
    body.className = "body";
    body.innerHTML = md(text);
    el.appendChild(body);
    el._raw = text;
    messages.appendChild(el);
    scroll();
    return el;
  }
  function ensureAssistant() {
    if (!current) { current = addMsg("assistant", ""); current._raw = ""; current.classList.add("typing"); }
    return current;
  }
  function setText(el, text) { el._raw = text; el.querySelector(".body").innerHTML = md(text); scroll(); }
  function addActivity(ev) {
    const el = document.createElement("div");
    el.className = "act run";
    el.id = "act-" + ev.id;
    const args = Object.entries(ev.args || {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
    el.innerHTML = `<div class="name">⚙ ${esc(ev.name)}</div><div class="args">${esc(args)}</div>`;
    activity.prepend(el);
    while (activity.children.length > 60) activity.lastChild.remove();
  }
  function endActivity(ev) {
    const el = document.getElementById("act-" + ev.id);
    if (!el) return;
    el.className = "act " + (ev.ok ? "ok" : "fail");
    el.querySelector(".name").textContent = `${ev.ok ? "✓" : "✗"} ${ev.name} · ${ev.elapsed}s`;
    el.title = ev.result || "";
  }
  function setReactor(state) {
    reactor.className = "reactor " + state;
    const labels = { idle: "Hazır", thinking: "Düşünüyor…", acting: "Uyguluyor…", listening: "Dinliyor…",
      speaking: "Konuşuyor…", transcribing: "Anlıyor…", processing: "İşliyor…", offline: "Bağlantı yok", mic_error: "Mikrofon hatası" };
    $("#status-text").textContent = labels[state] || state;
    $("#btn-stop").classList.toggle("hidden", !(state === "thinking" || state === "acting"));
  }
  function refreshReactor() {
    if (["listening", "transcribing"].includes(voiceState)) setReactor("listening");
    else if (voiceState === "speaking" && lastState === "idle") setReactor("speaking");
    else setReactor(lastState);
    $("#btn-mic").classList.toggle("on", voiceState === "listening");
    $("#btn-mute").textContent = voiceMuted ? "🔇" : "🎙️";
  }

  // ---------------------------------------------------------- websocket
  function connect() {
    ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => {};
    ws.onclose = () => { setReactor("offline"); setTimeout(connect, 1500); };
    ws.onmessage = (m) => handle(JSON.parse(m.data));
  }
  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

  function handle(ev) {
    switch (ev.type) {
      case "hello":
        messages.innerHTML = "";
        (ev.history || []).forEach((h) => addMsg(h.role, h.text));
        lastState = ev.busy ? "thinking" : "idle";
        if (ev.voice) { voiceState = ev.voice.state; voiceMuted = ev.voice.muted; }
        refreshReactor();
        updateProviders(ev.providers, ev.last_provider, ev.last_model);
        (ev.confirms || []).forEach(showConfirm);
        break;
      case "user_message":
        current = null; currentStep = -1;
        addMsg("user", ev.text, { source: ev.source });
        break;
      case "text_delta": {
        const el = ensureAssistant();
        let t = el._raw;
        if (ev.step !== currentStep && t) t += "\n\n";
        currentStep = ev.step;
        setText(el, t + ev.text);
        break;
      }
      case "assistant_message":
        if (ev.final) {
          const el = ensureAssistant();
          if (!el._raw.trim() || !el._raw.includes(ev.text.slice(0, 40))) {
            setText(el, (el._raw.trim() ? el._raw + "\n\n" : "") + ev.text);
          }
          el.classList.remove("typing");
          const meta = document.createElement("div");
          meta.className = "meta";
          meta.textContent = [ev.fast ? "⚡ yerel komut" : (ev.provider ? `${ev.provider} · ${ev.model || ""}` : ""),
            ev.elapsed != null ? `${ev.elapsed} sn` : ""].filter(Boolean).join(" · ");
          el.appendChild(meta);
          current = null; currentStep = -1;
          if (ev.provider) $("#provider-text").textContent = `${ev.provider} · ${ev.model || ""}`;
        }
        break;
      case "status": lastState = ev.state; refreshReactor(); break;
      case "voice_state": voiceState = ev.state; voiceMuted = ev.muted; refreshReactor(); break;
      case "voice_transcript": break;
      case "tool_start": addActivity(ev); break;
      case "tool_end": endActivity(ev); break;
      case "confirm_request": showConfirm(ev); break;
      case "confirm_timeout": if (pendingConfirm && pendingConfirm.id === ev.id) hideConfirm(); break;
      case "error": addMsg("error", "⚠ " + ev.message); break;
      case "reminder":
        addMsg("assistant", "⏰ **Hatırlatma:** " + ev.text);
        if (window.Notification && Notification.permission === "granted") new Notification("Jarvis", { body: ev.text });
        break;
      case "device_paired": addMsg("assistant", `📱 **${esc(ev.name)}** eşleştirildi.`); loadDevices(); break;
      case "settings_changed": loadState(); break;
    }
  }

  // ----------------------------------------------------------- confirm
  function showConfirm(ev) {
    pendingConfirm = ev;
    $("#confirm-title").textContent = ev.title;
    $("#confirm-detail").textContent = ev.detail || "";
    $("#confirm").classList.remove("hidden");
  }
  function hideConfirm() { $("#confirm").classList.add("hidden"); pendingConfirm = null; }
  $("#confirm-yes").onclick = () => { send({ type: "confirm", id: pendingConfirm.id, approved: true }); hideConfirm(); };
  $("#confirm-no").onclick = () => { send({ type: "confirm", id: pendingConfirm.id, approved: false }); hideConfirm(); };

  // ------------------------------------------------------------- input
  function submit(text) {
    text = (text ?? input.value).trim();
    if (!text && !attachments.length) return;
    send({ type: "chat", text: text || "Bu görsele bak.", source: "ui", images: attachments });
    input.value = ""; attachments = []; $("#attach-preview").classList.add("hidden"); autosize();
  }
  function autosize() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 180) + "px"; }
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } });
  $("#btn-send").onclick = () => submit();
  $("#btn-stop").onclick = () => send({ type: "stop" });
  $("#btn-mic").onclick = () => fetch("/api/voice/ptt", { method: "POST" }).then((r) => { if (!r.ok) alert("Ses devre dışı (Ayarlar > Ses)."); });
  $("#btn-mute").onclick = () => fetch("/api/voice/mute", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ muted: !voiceMuted }) });
  document.querySelectorAll("#quick button").forEach((b) => (b.onclick = () => submit(b.dataset.q)));
  $("#btn-attach").onclick = () => $("#file").click();
  function addImage(file) {
    const r = new FileReader();
    r.onload = () => {
      attachments.push(r.result);
      const p = $("#attach-preview");
      p.classList.remove("hidden");
      p.innerHTML = attachments.map((a) => `<img src="${a}">`).join(" ");
    };
    r.readAsDataURL(file);
  }
  $("#file").onchange = (e) => { [...e.target.files].forEach(addImage); e.target.value = ""; };
  input.addEventListener("paste", (e) => {
    for (const it of e.clipboardData.items) if (it.type.startsWith("image/")) addImage(it.getAsFile());
  });

  // ----------------------------------------------------------- providers
  function updateProviders(list, lastP, lastM) {
    const on = (list || []).filter((p) => p.configured);
    $("#welcome").classList.toggle("hidden", on.length > 0);
    $("#provider-text").textContent = lastP ? `${lastP} · ${lastM || ""}` : (on.length ? on.map((p) => p.name).join(" → ") : "sağlayıcı yok");
  }
  async function loadState() {
    try { const s = await (await fetch("/api/state")).json(); updateProviders(s.providers, s.last_provider, s.last_model); } catch {}
  }

  // ------------------------------------------------------------- pairing
  let pairTimer = null;
  async function loadPair() {
    const d = await (await fetch("/api/pair/code")).json();
    $("#pair-code").textContent = d.code;
    $("#pair-ttl").textContent = `${Math.floor(d.expires_in / 60)}:${String(d.expires_in % 60).padStart(2, "0")}`;
    $("#pair-ips").textContent = d.ips.map((ip) => `${ip}:${d.port}`).join(", ");
  }
  async function loadDevices() {
    const list = await (await fetch("/api/devices")).json();
    $("#devices").innerHTML = list.length ? "" : '<p class="muted">Henüz yok.</p>';
    list.forEach((d) => {
      const row = document.createElement("div");
      row.className = "field";
      row.innerHTML = `<label>${esc(d.name)}</label><div><button class="danger">Kaldır</button></div>`;
      row.querySelector("button").onclick = async () => { await fetch(`/api/devices/${encodeURIComponent(d.name)}`, { method: "DELETE" }); loadDevices(); };
      $("#devices").appendChild(row);
    });
  }
  $("#btn-pair").onclick = () => { $("#pair").classList.remove("hidden"); loadPair(); loadDevices(); pairTimer = setInterval(loadPair, 1000); };
  $("#pair-close").onclick = () => { $("#pair").classList.add("hidden"); clearInterval(pairTimer); };

  // ------------------------------------------------------------- settings
  const VOICES = ["tr-TR-AhmetNeural", "tr-TR-EmelNeural", "en-GB-RyanNeural", "en-GB-ThomasNeural",
    "en-US-AndrewMultilingualNeural", "en-US-BrianMultilingualNeural", "en-US-GuyNeural", "de-DE-ConradNeural"];
  let settings = null;
  const f = (label, html) => `<div class="field"><label>${label}</label><div>${html}</div></div>`;
  const txt = (path, val, type = "text", ph = "") => `<input type="${type}" data-path="${path}" value="${esc(val ?? "")}" placeholder="${esc(ph)}">`;
  const chk = (path, val) => `<input type="checkbox" data-path="${path}" ${val ? "checked" : ""}>`;
  const sel = (path, val, opts) => `<select data-path="${path}">${opts.map((o) => `<option ${o === val ? "selected" : ""}>${o}</option>`).join("")}</select>`;

  function renderSettings() {
    const s = settings, b = $("#settings-body");
    const provHelp = {
      gemini: 'Ücretsiz anahtar: <a href="https://aistudio.google.com/apikey" target="_blank">aistudio.google.com/apikey</a>',
      abacus: 'RouteLLM anahtarı: <a href="https://routellm.abacus.ai" target="_blank">routellm.abacus.ai</a> (model: route-llm veya belirli bir model)',
      freellmapi: 'Bilgisayarınızda <a href="https://github.com/tashfeenahmed/freellmapi" target="_blank">FreeLLMAPI</a> çalıştırın; anahtar panelin Keys sayfasında.',
      openrouter: '<a href="https://openrouter.ai/keys" target="_blank">openrouter.ai/keys</a>', ollama: "Yerel Ollama (anahtar gerekmez).",
    };
    let html = `<fieldset><legend>Genel</legend>
      ${f("Adınız", txt("agent.user_name", s.agent.user_name))}
      ${f("Çalışma klasörü", txt("workspace", s.workspace, "text", "~/JarvisProjects"))}
      ${f("Hızlı yerel komutlar", chk("agent.fast_intents", s.agent.fast_intents))}
      ${f("Maks. adım", txt("agent.max_steps", s.agent.max_steps, "number"))}
    </fieldset><fieldset><legend>Yapay zekâ sağlayıcıları (sırayla denenir)</legend>
      ${f("Sıra", txt("llm.order", s.llm.order.join(", ")))}`;
    s.llm.providers.forEach((p, i) => {
      html += `<div class="card" style="padding:10px 12px;margin:10px 0">
        <div class="prov-head"><b>${esc(p.name)}</b><span class="badge ${p.api_key_set ? "on" : ""}">${p.api_key_set ? "anahtar var" : "anahtar yok"}</span>
          <label style="margin-left:auto">${chk(`prov.${i}.enabled`, p.enabled)} etkin</label></div>
        <div class="muted">${provHelp[p.name] || ""}</div>
        ${f("API anahtarı", txt(`prov.${i}.api_key`, "", "password", p.api_key || "anahtarı yapıştırın"))}
        ${p.type === "openai" ? f("Base URL", txt(`prov.${i}.base_url`, p.base_url)) : ""}
        ${f("Hızlı model", txt(`prov.${i}.models.fast`, p.models.fast))}
        ${f("Zeki model", txt(`prov.${i}.models.smart`, p.models.smart))}
        ${f("Araç modu", sel(`prov.${i}.tools_mode`, p.tools_mode, ["native", "prompt"]))}
        <div class="prov-actions"><button data-test="${esc(p.name)}">Test et</button><button data-models="${esc(p.name)}">Modelleri listele</button></div>
        <div class="test-result" id="tr-${esc(p.name)}"></div></div>`;
    });
    html += `</fieldset><fieldset><legend>Ses</legend>
      ${f("Ses etkin", chk("voice.enabled", s.voice.enabled))}
      ${f("Uyandırma", sel("voice.wake_engine", s.voice.wake_engine, ["openwakeword", "none"]))}
      ${f("Hassasiyet (0-1)", txt("voice.wake_threshold", s.voice.wake_threshold, "number"))}
      ${f("Konuşma tanıma", sel("voice.stt_engine", s.voice.stt_engine, ["auto", "whisper", "gemini"]))}
      ${f("Whisper modeli", sel("voice.whisper_model", s.voice.whisper_model, ["base", "small", "medium", "large-v3-turbo"]))}
      ${f("Dil", sel("voice.language", s.voice.language, ["tr", "en", "auto"]))}
      ${f("Seslendirme", sel("voice.tts_engine", s.voice.tts_engine, ["edge", "sapi", "none"]))}
      ${f("Ses", sel("voice.tts_voice", s.voice.tts_voice, VOICES.includes(s.voice.tts_voice) ? VOICES : [s.voice.tts_voice, ...VOICES]))}
      ${f("Hız", txt("voice.tts_rate", s.voice.tts_rate))}
      ${f("Ne zaman konuşsun", sel("voice.speak_mode", s.voice.speak_mode, ["voice_only", "always", "never"]))}
    </fieldset><fieldset><legend>PC kontrolü</legend>
      ${f("Monitör", txt("computer.monitor", s.computer.monitor, "number"))}
      ${f("Görüntü genişliği", txt("computer.screenshot_max_width", s.computer.screenshot_max_width, "number"))}
      ${f("Maks. öğe", txt("computer.uia_max_elements", s.computer.uia_max_elements, "number"))}
      ${f("Web otomasyonu", chk("computer.browser_automation", s.computer.browser_automation))}
      ${f("Tarayıcı", sel("computer.browser_channel", s.computer.browser_channel, ["msedge", "chrome"]))}
    </fieldset><fieldset><legend>Güvenlik</legend>
      ${f("Tehlikeli işlemde onay", chk("safety.confirm_dangerous", s.safety.confirm_dangerous))}
      ${f("Terminal onayı", sel("safety.shell_confirm", s.safety.shell_confirm, ["dangerous", "always", "never"]))}
    </fieldset><fieldset><legend>Raspberry Pi</legend>
      ${f("Adres", txt("pi.host", s.pi.host))}
      ${f("Kullanıcı", txt("pi.username", s.pi.username))}
      ${f("Şifre", txt("pi.password", s.pi.password, "password"))}
      ${f("Pi Agent URL", txt("pi.agent_url", s.pi.agent_url, "text", "http://raspberrypi.local:8770"))}
      ${f("Pi Agent token", txt("pi.agent_token", s.pi.agent_token, "password"))}
    </fieldset><fieldset><legend>Arduino</legend>
      ${f("arduino-cli yolu", txt("arduino.cli_path", s.arduino.cli_path))}
      ${f("Varsayılan kart (FQBN)", txt("arduino.default_fqbn", s.arduino.default_fqbn))}
    </fieldset><fieldset><legend>Uzaktan erişim (iPhone/iPad)</legend>
      ${f("Ağdan erişime izin ver", chk("server.remote_enabled", s.server.remote_enabled))}
      ${f("Port", txt("server.port", s.server.port, "number"))}
      <p class="muted">Port/uzaktan erişim değişiklikleri yeniden başlatınca geçerli olur.</p>
    </fieldset>`;
    b.innerHTML = html;
    b.querySelectorAll("[data-test]").forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.test);
      out.textContent = "test ediliyor…";
      await save(false);
      const r = await (await fetch("/api/test_provider", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: btn.dataset.test }) })).json();
      out.textContent = r.ok ? `✓ ${r.model} (${r.ms} ms): ${r.reply}` : `✗ ${r.error}`;
    }));
    b.querySelectorAll("[data-models]").forEach((btn) => (btn.onclick = async () => {
      const out = $("#tr-" + btn.dataset.models);
      const r = await (await fetch(`/api/models?provider=${encodeURIComponent(btn.dataset.models)}`)).json();
      out.textContent = r.models.length ? r.models.join(", ") : "liste alınamadı";
    }));
  }

  function collect() {
    const patch = { llm: { providers: settings.llm.providers.map((p) => ({ name: p.name, models: { ...p.models } })) } };
    document.querySelectorAll("#settings-body [data-path]").forEach((el) => {
      const path = el.dataset.path.split(".");
      let val = el.type === "checkbox" ? el.checked : el.value;
      if (el.type === "number") val = Number(val);
      if (path[0] === "prov") {
        const p = patch.llm.providers[+path[1]];
        if (path[2] === "models") p.models[path[3]] = val; else if (!(path[2] === "api_key" && !val)) p[path[2]] = val;
        return;
      }
      if (el.dataset.path === "llm.order") { patch.llm.order = val.split(",").map((x) => x.trim()).filter(Boolean); return; }
      let o = patch;
      for (let i = 0; i < path.length - 1; i++) o = o[path[i]] = o[path[i]] || {};
      o[path[path.length - 1]] = val;
    });
    return patch;
  }
  async function save(close = true) {
    const r = await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(collect()) });
    if (!r.ok) { alert("Kaydedilemedi: " + (await r.text())); return; }
    settings = await r.json();
    if (close) { $("#settings").classList.add("hidden"); } else { renderSettings(); }
    loadState();
  }
  async function openSettings() {
    settings = await (await fetch("/api/settings")).json();
    renderSettings();
    $("#settings").classList.remove("hidden");
  }
  $("#btn-settings").onclick = openSettings;
  $("#btn-open-settings").onclick = openSettings;
  $("#settings-close").onclick = () => $("#settings").classList.add("hidden");
  $("#settings-save").onclick = () => save(true);

  if (window.Notification && Notification.permission === "default") Notification.requestPermission();
  connect();
  loadState();
  input.focus();
})();
