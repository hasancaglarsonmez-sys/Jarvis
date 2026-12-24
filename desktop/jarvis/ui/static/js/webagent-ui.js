// WEB AJANI penceresi (masaüstü + telefon): canlı tarayıcı görüntüsü (PC), adımlar, soru/ipucu,
// duraklat/durdur. PC bağlıysa ajan PC'nin tarayıcısını fare/klavyeyle kullanır; değilse telefonda
// araştırma ajanı çalışır (arar + okur). Olaylar: web_agent_state / web_agent_step / web_agent_frame.

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const BADGE = { idle: "HAZIR", running: "ÇALIŞIYOR", need_user: "SİZİ BEKLİYOR", done: "BİTTİ", failed: "HATA", stuck: "TAKILDI", stopped: "DURDU" };

export function webAgentPanel(app, { sys, sub } = {}) {
  const root = document.createElement("div");
  root.id = "webagent";
  root.className = "wa hidden";
  root.innerHTML = `
    <div class="wa-head"><b>WEB AJANI</b><span class="badge" data-k="badge">HAZIR</span><span class="wa-mode" data-k="mode"></span>
      <button class="icon" data-k="min" title="Küçült">▁</button><button class="icon" data-k="close" title="Kapat">✕</button></div>
    <div class="wa-body">
      <div class="wa-goal" data-k="goal"></div>
      <div class="wa-view" data-k="view"><img data-k="frame" alt=""><div class="wa-url" data-k="url"></div>
        <div class="wa-empty" data-k="empty"></div><i class="b a"></i><i class="b b2"></i><i class="b c"></i><i class="b d"></i></div>
      <div class="wa-q hidden" data-k="q"></div>
      <ol class="wa-steps" data-k="steps"></ol>
      <div class="wa-links" data-k="links"></div>
      <div class="wa-row"><input data-k="input" placeholder="Hedef: ör. Trendyol'da en ucuz 1 TB SSD'yi bul" enterkeyhint="go"><button class="mini" data-k="go">BAŞLAT</button></div>
      <div class="wa-row"><button class="mini" data-k="pause" disabled>DURAKLAT</button><button class="mini" data-k="stop" disabled>DURDUR</button><span class="wa-meta" data-k="meta"></span></div>
    </div>`;
  document.body.appendChild(root);
  // pencere açıkken kamera önizlemesi yana kayar (üst üste binmesin)
  new MutationObserver(() => document.body.classList.toggle("wa-open", !root.classList.contains("hidden") && !root.classList.contains("mini")))
    .observe(root, { attributes: true, attributeFilter: ["class"] });
  const $ = (k) => root.querySelector(`[data-k="${k}"]`);
  let S = { active: false, status: "idle", steps: [] };
  let lastFrame = 0;

  const pc = () => app.pcConnected?.();
  function modeText() {
    return pc() ? "PC TARAYICISI · fare + klavye" : "TELEFON · araştırma (tıklama/yazma için PC gerekir)";
  }
  function emptyText() {
    if (S.local || !pc()) return "Bu cihazda: internette arar, sayfaları okur, karşılaştırır.\nSitelerde tıklama/yazma (sepete ekleme, form) için PC'de Jarvis'i açıp eşleştirin.";
    return "Ajan çalışınca PC'deki tarayıcı burada canlı görünür.";
  }

  function render(s) {
    S = { ...S, ...s };
    const st = S.status || "idle";
    $("badge").textContent = S.paused ? "DURAKLADI" : BADGE[st] || st.toUpperCase();
    $("badge").className = "badge " + ({ running: "on", need_user: "warn", done: "on", failed: "bad", stuck: "warn" }[st] || "");
    $("mode").textContent = S.local ? "TELEFON · araştırma" : S.active || S.url ? "PC TARAYICISI" : modeText();
    root.classList.toggle("running", !!S.active && !S.paused);
    $("goal").innerHTML = S.goal ? `<span>HEDEF</span> ${esc(S.goal)}` : "";
    $("pause").disabled = $("stop").disabled = !S.active;
    $("pause").textContent = S.paused ? "DEVAM" : "DURAKLAT";
    $("go").textContent = S.active ? (st === "need_user" ? "YANITLA" : "İPUCU") : "BAŞLAT";
    $("input").placeholder = S.active ? (st === "need_user" ? "Cevabınız… (ör. ikinciyi seç, giriş yaptım devam)" : "Ajana not: ör. sadece Samsung olsun") : "Hedef: ör. Trendyol'da en ucuz 1 TB SSD'yi bul";
    $("q").classList.toggle("hidden", !S.question);
    $("q").innerHTML = S.question ? `<b>?</b> ${esc(S.question)}` : "";
    $("meta").textContent = S.active ? `#${S.step || 0}${S.elapsed ? " · " + S.elapsed + " sn" : ""}` : S.result ? (BADGE[st] || "") : "";
    if (S.url) $("url").textContent = (S.title ? S.title + " — " : "") + S.url;
    const hasFrame = !!$("frame").getAttribute("src");
    $("empty").textContent = hasFrame ? "" : emptyText();
    $("view").classList.toggle("noframe", !hasFrame);
    const steps = S.steps || [];
    $("steps").innerHTML = steps.slice(-8).map((x) => `<li><b>#${x.step}</b> ${esc(x.action || "")}${x.thought ? `<em>${esc(x.thought)}</em>` : ""}</li>`).join("")
      + (!S.active && S.result ? `<li class="res ${st}"><b>${st === "done" ? "✓" : "!"}</b> ${esc(S.result)}</li>` : "");
    $("steps").scrollTop = 1e6;
    const links = S.links || [];
    $("links").innerHTML = links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">↗ ${esc(l.title || l.url.replace(/^https?:\/\//, "").slice(0, 40))}</a>`).join("");
  }

  async function act(action, body = {}) {
    try {
      const r = await app.webagent(action, body);
      if (r?.message && action !== "status") sub?.("🌐 " + r.message.split(".")[0]);
      if (r) render(r);
      return r;
    } catch (e) { sys?.("⚠ Web ajanı: " + (e.message || e)); }
  }
  function submit() {
    const t = $("input").value.trim();
    if (!t) return;
    $("input").value = "";
    if (S.active) act("hint", { text: t });
    else { $("frame").removeAttribute("src"); $("url").textContent = ""; S = { status: "idle", steps: [], local: !pc() }; act("start", { goal: t }); }
  }
  $("go").onclick = submit;
  $("input").addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  $("pause").onclick = () => act(S.paused ? "resume" : "pause");
  $("stop").onclick = () => act("stop");
  $("close").onclick = () => root.classList.add("hidden");
  $("min").onclick = () => root.classList.toggle("mini");
  root.querySelector(".wa-head").addEventListener("click", (e) => { if (e.target === e.currentTarget && root.classList.contains("mini")) root.classList.remove("mini"); });

  function show() { root.classList.remove("hidden", "mini"); render({}); }

  return {
    el: root,
    get state() { return S; },
    open(goal) {
      show();
      if (goal) { $("input").value = goal; submit(); } else if (!S.active) act("status").catch(() => {});
      setTimeout(() => $("input").focus(), 50);
    },
    handle(ev) {
      if (ev.type === "web_agent_state") {
        if (ev.active && root.classList.contains("hidden")) show();
        render(ev);
        if (ev.status === "need_user" && ev.question) root.classList.remove("mini");
      } else if (ev.type === "web_agent_step") {
        const steps = [...(S.steps || []).filter((x) => x.step !== ev.step), { step: ev.step, thought: ev.thought, action: ev.action }];
        render({ steps, step: ev.step, url: ev.url || S.url, active: true, status: S.status === "idle" ? "running" : S.status });
        if (ev.say) sub?.("🌐 " + ev.say);
      } else if (ev.type === "web_agent_frame") {
        const now = performance.now();
        if (now - lastFrame < 150) return;   // telefonda kare yığılmasın
        lastFrame = now;
        $("frame").src = "data:image/jpeg;base64," + ev.data;
        if (root.classList.contains("hidden")) show();
        render({ url: ev.url, title: ev.title });
      }
    },
  };
}
