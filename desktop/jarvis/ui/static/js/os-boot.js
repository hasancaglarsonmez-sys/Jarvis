// Açılış (Atölye görünümü): karanlıkta birbiri üstüne açılan küçük terminaller, kutulu tel küre, kablolar ve bölmeli çubuk.
// Yazılan her satır gerçektir: denetimler o anda yapılır, dosya penceresi bu açılışta yüklenen kendi dosyalarını sayar,
// kaynak penceresinde ve arkada Jarvis'in kendi arayüz kodu akar.
// Dokununca atlanır; hareket azaltılmışsa beklemeden geçer. Klasik görünümde eski açılış çalışır (hud.js bootSequence).

import { threadBall } from "./film.js";
import { cable } from "./os-stage.js";
import { codeWindow, probe, probeLine } from "./os-code.js";
import { ambient, codeSource } from "./os-ambient.js";
import { animate, canvasFitter } from "./perf.js";
import { play } from "./sfx.js";

const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
/** Bu sayfanın yüklediği dosyalar: [ad, ms, KB]. */
const loaded = () => performance.getEntriesByType("resource").filter((r) => /\.(js|css|json)(\?|$)/.test(r.name)).map((r) => [r.name.split("?")[0].split("/").slice(-2).join("/"), Math.round(r.duration), (r.decodedBodySize || 0) / 1024]);

/** checks: [ad, işlev][]; işlev gerçek bir ölçüm yapıp kısa metin döndürür ya da hata atar. */
export async function filmBoot(checks) {
  const boot = document.getElementById("boot"), done = () => boot.classList.add("done");
  if (!boot) return; if (sessionStorage.getItem("jarvis.booted")) return done();
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, win = (id, code, title, x = "") => `<section class="bt" id="${id}"><header><span>${code}</span>${title}<i></i></header>${x}</section>`;
  boot.classList.add("film");
  boot.innerHTML = `<canvas id="bt-bg"></canvas><canvas id="bt-amb"></canvas>${win("bt-src", "K-02", "KAYNAK", '<div class="bt-b"></div>')}${win("bt-mod", "D-01", "DOSYALAR", "<pre></pre>")}${win("bt-term", "T-00", "AÇILIŞ DENETİMİ", "<pre></pre>")}
    ${win("bt-core", "C-00", "ÇEKİRDEK", "<canvas></canvas>")}<div id="bt-name"><span>BAĞLANTI</span><em></em><b>J.A.R.V.I.S.</b></div><div id="bt-bar"><i></i></div>`;
  const $ = (s) => boot.querySelector(s), log = $("#bt-term pre"), mod = $("#bt-mod pre"), bar = $("#bt-bar i"), st = $("#bt-name em"), files = loaded(); let skip = calm, f = 0;
  boot.onclick = () => (skip = true);
  const sleep = (ms) => new Promise((r) => (skip ? r() : setTimeout(r, ms)));
  // kablolar + küre
  const bg = canvasFitter($("#bt-bg"), 1.5), core = canvasFitter($("#bt-core canvas"), 1.5), ball = threadBall(420), t0 = performance.now(); let last = 0, lv = 0;
  const src = codeSource(() => null), amb = ambient($("#bt-amb"), { state: "thinking" }, { columns: 6, source: src, alpha: 0.2 }), code = codeWindow($("#bt-src .bt-b"), { next: () => { const f = src.next(); return f && { ...f, project: "JARVIS" }; } });
  const mid = (id, fx, fy) => { const e = $(id); return [e.offsetLeft + e.offsetWidth * fx, e.offsetTop + e.offsetHeight * fy]; };
  const loop = animate((now) => {
    const t = (now - t0) / 1000, dt = Math.min(0.1, t - last); last = t; lv *= 1 - dt * 3; amb(t); code.tick(t * 3);
    { const { g, W, H, dpr } = bg(); g.clearRect(0, 0, W, H);
      g.fillStyle = "rgba(30,80,134,.3)"; g.fillRect(W * 0.2, H * 0.3, W * 0.62 * Math.min(1, t * 2.4), H * 0.34); g.fillStyle = "rgba(74,98,100,.34)"; g.fillRect(W * 0.38, H * 0.1, W * 0.5 * Math.min(1, t * 1.9), H * 0.11);
      g.fillStyle = "rgba(28,96,126,.3)"; g.fillRect(0, H * 0.47, W * Math.min(1, t * 1.6), H * 0.06); g.fillStyle = "rgba(214,236,242,.4)"; g.fillRect(0, H * 0.47, W * Math.min(1, t * 1.6), dpr);
      const [x, y] = mid("#bt-core", 0.5, 0.5); for (const [id, fx, fy, d] of [["#bt-mod", 0.96, 0.4, 0.25], ["#bt-src", 0.9, 0.12, 0.35], ["#bt-term", 0.05, 0.4, 0.45], ["#bt-name", 0.5, 0.05, 0.7]]) { const [a, b] = mid(id, fx, fy); if (t > d) cable(g, x * dpr, y * dpr, a * dpr, b * dpr, dpr, { a: 0.75, w: 1.3, f: Math.min(1, (t - d) * 3), time: t * 1.6, dots: 3, vert: id === "#bt-name" }); } }
    { const { g, W, H, dpr } = core(); g.clearRect(0, 0, W, H); ball.draw(g, W / 2, H / 2, Math.min(W, H) * 0.34 * Math.min(1, 0.25 + t * 1.3), dpr, t, dt, { mode: "thinking", level: lv }); }
  }, { fps: 30 });
  const list = (n) => { for (const end = Math.min(files.length, f + n); f < end; f++) mod.insertAdjacentHTML("beforeend", `${esc(files[f][0].slice(0, 24).padEnd(25))}<i>${String(files[f][1]).padStart(4)} ms ${files[f][2] ? files[f][2].toFixed(1).padStart(6) + " KB" : ""}</i>\n`); mod.scrollTop = 1e6; $("#bt-mod header i").textContent = f + " / " + files.length; };
  play("boot", { force: true });
  await sleep(260); let bad = 0;
  for (let i = 0; i < checks.length; i++) {
    const [name, fn] = checks[i]; st.textContent = name.toLocaleUpperCase("tr");
    const r = await probe(fn); if (!r.ok) bad++;
    log.insertAdjacentHTML("beforeend", `<span class="${r.ok ? "" : "no"}">${esc(probeLine(name, r))}</span>\n`); log.scrollTop = 1e6;
    list(Math.ceil(files.length / checks.length)); bar.style.width = `${((i + 1) / checks.length) * 100}%`; lv = 0.9; play("tick");
    await sleep(120);
  }
  st.textContent = bad ? `HAZIR · ${bad} UYARI` : "HAZIR"; boot.classList.add("ok"); play("ready", { force: true });
  await sleep(520); sessionStorage.setItem("jarvis.booted", "1"); boot.classList.add("out"); await sleep(260); done();
  setTimeout(() => { loop?.stop?.(); boot.innerHTML = ""; }, 900);
}
