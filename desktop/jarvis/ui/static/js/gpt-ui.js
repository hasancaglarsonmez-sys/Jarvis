// Ayarlar → Canlı Mod: konuşan model (Gemini ya da ChatGPT hesabı) ve ChatGPT hesabının durumu.
// PC penceresi ve telefon aynı bölümü kullanır; hesap her zaman PC'deki resmî Codex programındadır.
const PLAN = { free: "Ücretsiz", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro", team: "Business", business: "Business", enterprise: "Enterprise", edu: "Edu" };
const POLL_MS = 4000, POLL_MAX = 75;     // giriş sayfası açıkken durum bu aralıkla sorulur (en çok 5 dk)

/** Bölümün HTML'i. h: ui.js'in alan yardımcıları { fld, sel } */
export function gptFields(s, h) {
  const { fld, sel } = h;
  return `${fld("Konuşan model", sel("live.provider", s.live?.provider || "gemini", [["gemini", "Gemini Live — ücretsiz API anahtarıyla"], ["chatgpt", "ChatGPT Live — ChatGPT hesabınızla"]]), "ChatGPT seçiliyken açılamazsa ve Gemini anahtarı varsa konuşma Gemini ile sürer.")}
    <div class="card gpt-card" id="gpt-set"><div class="prov-head"><b>ChatGPT hesabı</b><span class="badge" id="gpt-badge">bakılıyor…</span></div>
      <div class="muted" id="gpt-info"></div><div id="gpt-more"></div><div class="prov-actions" id="gpt-acts"></div><div class="test-result" id="gpt-out"></div></div>`;
}

/** Hesap durumuna göre ne gösterilecek → { badge, on, info, acts: [[eylem, düğme yazısı]], voices } */
export function gptView(a, { host, pc = true, error = "" } = {}) {
  if (!host && !pc) return { badge: "PC bağlı değil", info: "Hesap girişi PC'deki Jarvis'te durur; telefonda ChatGPT Live kullanmak için PC açık ve bağlı olmalı. Ses telefondan doğrudan OpenAI'ye gider.", acts: [] };
  if (error) return { badge: "ulaşılamadı", info: /40[45]/.test(error) ? "PC'deki Jarvis bu özelliği tanımıyor; PC sürümünü güncelleyin." : error, acts: [["status", "Yeniden dene"]] };
  if (!a.installed) return { badge: "kurulu değil", info: "ChatGPT Live, OpenAI'nin ücretsiz Codex programı üzerinden çalışır; PC'de henüz kurulu değil." + (host ? "" : " Kurulum bilgisayardan yapılır: PC'deki Jarvis → Ayarlar → Canlı Mod."), acts: host ? [["install", "Codex'i kur"], ["status", "Yeniden bak"]] : [["status", "Yeniden bak"]] };
  if (a.error === "net" || a.error === "error") return { badge: "ulaşılamadı", info: a.detail, acts: [["status", "Yeniden dene"]] };
  if (!a.logged_in) return { badge: "giriş yok", info: (a.detail || "ChatGPT hesabına giriş yapılmamış.") + " Şifreniz Jarvis'e verilmez; giriş OpenAI'nin kendi sayfasında yapılır.", acts: [["login", "ChatGPT hesabıyla giriş yap"], ["status", "Yeniden bak"]] };
  const used = a.used == null ? "" : ` · kullanım %${a.used}`;
  return { badge: PLAN[a.plan] || a.plan || "girişli", on: true, info: `Girişli${a.email ? ": " + a.email : ""}${used}. Konuşma, planınızın kullanım hakkından düşer.`, acts: [["status", "Yenile"]], voices: a.voices || [], voice: a.voice || "" };
}

/** d: { esc, host, pc(): PC bağlı mı, api(yol, {method, body, timeout}) } → olay gelince çağrılacak işlev */
export function bindGpt(root, d) {
  const box = root.querySelector("#gpt-set"); if (!box) return () => {};
  const $ = (id) => box.querySelector(id), out = (t) => { $("#gpt-out").textContent = t; };
  let poll = null, left = 0;
  const post = (body) => d.api("/api/live/gpt", { method: "POST", body, timeout: 60000 });
  const draw = (v) => {
    const b = $("#gpt-badge"); b.textContent = v.badge; b.classList.toggle("on", !!v.on); $("#gpt-info").textContent = v.info;
    $("#gpt-more").innerHTML = v.voices?.length ? `<div class="field"><label>ChatGPT'nin sesi</label><div><select id="gpt-voice">${v.voices.map((x) => `<option value="${d.esc(x.id)}" ${x.id === v.voice ? "selected" : ""}>${d.esc(x.name)}${x.note ? " — " + d.esc(x.note) : ""}</option>`).join("")}</select><small class="muted">Bu, hesabınızın ortak ayarıdır: ChatGPT uygulamalarınızda da değişir. “Canlı Mod'da konuşan” ayarında klon sesiniz seçiliyse Jarvis onunla konuşur.</small></div></div>` : "";
    $("#gpt-acts").innerHTML = v.acts.map(([a, t]) => `<button type="button" data-gpt="${a}">${t}</button>`).join("");
    const sel = $("#gpt-voice"); if (sel) sel.onchange = async () => { sel.disabled = true; const r = await post({ action: "voice", voice: sel.value }).catch((e) => ({ error: e.message })); sel.disabled = false; out(r.error ? "✗ " + r.error : "✓ Ses değişti; sonraki konuşmada geçerli."); };
    box.querySelectorAll("[data-gpt]").forEach((x) => (x.onclick = () => act(x.dataset.gpt, x)));
  };
  const load = async () => {
    if (!d.host && !d.pc()) { draw(gptView(null, { host: false, pc: false })); return null; }
    let a = null, error = "";
    try { a = await d.api("/api/live/gpt", { timeout: 70000 }); } catch (e) { error = e.message || String(e); }
    if (!box.isConnected) { clearInterval(poll); return null; }
    draw(gptView(a, { host: d.host, error })); return a;
  };
  const watch = () => {
    clearInterval(poll); left = POLL_MAX;
    poll = setInterval(async () => { if (--left < 0 || !box.isConnected) { clearInterval(poll); return; } const a = await load(); if (a?.logged_in) { clearInterval(poll); $("#gpt-more .gpt-code")?.remove(); out("✓ Giriş tamam. “Konuşan model”i ChatGPT Live yapıp kaydedin."); } }, POLL_MS);
  };
  async function act(name, btn) {
    btn.disabled = true; out(name === "status" ? "" : "…");
    const r = name === "status" ? await load() : await post({ action: name }).catch((e) => ({ error: e.message || String(e) }));
    btn.disabled = false;
    if (name === "status") return;
    if (r.error) { out("✗ " + r.error); return; }
    if (name === "install") { out(r.message || r.detail || "Kurulum penceresi açıldı; bitince “Yeniden bak”a basın."); return; }
    if (r.code) out(""), ($("#gpt-out").innerHTML = `<div class="gpt-code">1. <a href="${d.esc(r.url)}" target="_blank" rel="noopener">Giriş sayfasını aç ↗</a><br>2. Şu kodu yazın: <b>${d.esc(r.code)}</b><br><span class="muted">Giriş bitince burası kendiliğinden güncellenir.</span></div>`);
    else if (r.opened) out("Tarayıcıda açılan OpenAI sayfasında giriş yapın; bitince burası kendiliğinden güncellenir.");
    else $("#gpt-out").innerHTML = `<a href="${d.esc(r.url)}" target="_blank" rel="noopener">Giriş sayfasını aç ↗</a>`;
    watch();
  }
  load();
  return (ev) => { if (!box.isConnected) return; if (ev.ok) load().then(() => out("✓ Giriş tamam. “Konuşan model”i ChatGPT Live yapıp kaydedin.")); else out("✗ Giriş tamamlanamadı" + (ev.error ? ": " + ev.error : ".")); };
}
