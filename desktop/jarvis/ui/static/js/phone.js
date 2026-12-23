// Telefona kurulum: QR üret / okut, "Ana Ekrana Ekle" rehberi, tek dokunuşla PC eşleştirme bağlantısı.
import qrcode from "./vendor/qrcode.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIPad = () => /iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
// Instagram, Facebook, Google uygulaması vb. içindeki tarayıcılar "Ana Ekrana Ekle" sunmaz
const inAppBrowser = () => /FBAN|FBAV|Instagram|Line\/|GSA\/|Snapchat|TikTok|musical_ly|Twitter/i.test(navigator.userAgent);

// ---------------------------------------------------------------- QR üret
export function qrSvg(text, { dark = "#01050a", light = "#ffffff", label = "QR kod" } = {}) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount(), m = 4;   // 4 modül sessiz kenar: telefon kamerası daha hızlı okur
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const w = n + 2 * m;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" shape-rendering="crispEdges" role="img" aria-label="${esc(label)}"><rect width="${w}" height="${w}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

// ------------------------------------------------------- eşleştirme bağlantısı
// <uygulama adresi>#pair=<PC adresi>&code=<6 hane> — telefon kamerasıyla okutulunca uygulama açılır ve PC'yi tanır
export function pairLink(base, pcUrl = "", code = "") {
  const h = new URLSearchParams();
  if (pcUrl) { h.set("pair", pcUrl.replace(/\/+$/, "")); if (code) h.set("code", code); }
  const b = String(base).replace(/#.*$/, "");
  return h.toString() ? `${b}#${h}` : b;
}

export function parsePairLink(text) {
  let u;
  try { u = new URL(String(text || "").trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = new URLSearchParams(u.hash.replace(/^#/, ""));
  const pc = h.get("pair") || "", code = (h.get("code") || "").replace(/\D/g, "");
  return { pc: /^https?:\/\//.test(pc) ? pc : "", code, app: u.origin + u.pathname };
}

// ---------------------------------------------------------------- QR okut
const SCAN_HELP = "PC'de Jarvis → 📱 düğmesine basın; ekrandaki QR'ı çerçeveye sığdırın.";

/** Kamerayla QR okur; okunan metni (ya da vazgeçilirse null) döndürür. Kamera yoksa bağlantı yapıştırılabilir. */
export function scanQR({ title = "PC'DEKİ QR'I OKUT", help = SCAN_HELP } = {}) {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "modal scan";
    box.innerHTML = `<div class="modal-card hud-box">
      <h2>${esc(title)}</h2>
      <div class="scan-view"><video playsinline muted autoplay></video><div class="scan-frame"></div></div>
      <p class="muted scan-msg">${esc(help)}</p>
      <details class="scan-paste"><summary>Kamera yok mu? Bağlantıyı yapıştır</summary>
        <div class="gem-row"><input type="url" placeholder="https://…#pair=…&code=…" autocapitalize="off" spellcheck="false"><button class="btn">Tamam</button></div></details>
      <div class="row"><button class="btn" data-x>Vazgeç</button></div></div>`;
    document.body.appendChild(box);
    const video = box.querySelector("video"), msg = box.querySelector(".scan-msg");
    let stream = null, timer = 0, done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      box.remove();
      resolve(val);
    };
    box.querySelector("[data-x]").onclick = () => finish(null);
    const paste = box.querySelector(".scan-paste input");
    box.querySelector(".scan-paste button").onclick = () => paste.value.trim() && finish(paste.value.trim());
    paste.addEventListener("keydown", (e) => { if (e.key === "Enter" && paste.value.trim()) finish(paste.value.trim()); });

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { msg.textContent = "Bu tarayıcı kameraya izin vermiyor; bağlantıyı yapıştırın."; box.querySelector(".scan-paste").open = true; return; }
      let jsQR;
      try {
        [stream, { default: jsQR }] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false }),
          import("./vendor/jsqr.js"),
        ]);
      } catch (e) {
        msg.textContent = e?.name === "NotAllowedError"
          ? "Kamera izni verilmedi. iPhone: Ayarlar → Safari → Kamera → İzin Ver (ya da bağlantıyı yapıştırın)."
          : "Kamera açılamadı: " + (e?.message || e);
        box.querySelector(".scan-paste").open = true;
        return;
      }
      if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      const cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
      const tick = () => {
        if (done) return;
        const vw = video.videoWidth, vh = video.videoHeight;
        if (vw && vh) {
          const k = Math.min(1, 720 / Math.max(vw, vh));
          cv.width = Math.round(vw * k); cv.height = Math.round(vh * k);
          g.drawImage(video, 0, 0, cv.width, cv.height);
          const img = g.getImageData(0, 0, cv.width, cv.height);
          const hit = jsQR(img.data, cv.width, cv.height, { inversionAttempts: "attemptBoth" });
          if (hit?.data) { navigator.vibrate?.(40); return finish(hit.data); }
        }
        timer = setTimeout(tick, 140);
      };
      tick();
    })();
  });
}

// ------------------------------------------------- "Ana Ekrana Ekle" rehberi
const SHARE_ICON = `<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const ADD_ICON = `<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;

let deferredPrompt = null;   // Android/Chrome "Uygulamayı yükle"
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; document.dispatchEvent(new Event("jarvis-installable")); });

/** Kurulum rehberi gösterilmeli mi? (iPhone/iPad'de Safari sekmesindeysek) */
export const needsInstall = () => !isStandalone() && (isIOS() || !!deferredPrompt);

/**
 * Tam ekran "telefona kur" rehberi. iPhone/iPad'de Paylaş → Ana Ekrana Ekle adımlarını, Android'de Yükle düğmesini gösterir.
 * onSkip: "tarayıcıda devam et" seçilince çağrılır.
 */
export function installGuide({ pairing = false, onSkip } = {}) {
  if (document.getElementById("install")) return;
  const ios = isIOS(), ipad = isIPad(), inApp = inAppBrowser();
  const box = document.createElement("div");
  box.id = "install";
  box.className = "install" + (ios && !ipad ? " iphone" : "");
  const steps = ios
    ? `<li><span class="n">1</span><div>${ipad ? "Sağ üstteki" : "Alttaki"} <b>Paylaş</b> düğmesine dokunun ${SHARE_ICON}<small>Görmüyorsanız önce <b>•••</b> düğmesine dokunun.</small></div></li>
       <li><span class="n">2</span><div>Listeden <b>Ana Ekrana Ekle</b>'yi seçin ${ADD_ICON}<small>Yoksa listeyi yukarı kaydırın ya da <b>Daha Fazla</b>'ya bakın.</small></div></li>
       <li><span class="n">3</span><div>Sağ üstte <b>Ekle</b>'ye dokunun.</div></li>
       <li><span class="n">4</span><div>Ana ekranda çıkan <b>Jarvis</b> simgesini açın.${pairing ? "<small>PC'ye bağlanmak için uygulamada <b>QR OKUT</b>'a basıp PC'deki aynı kodu okutun.</small>" : ""}</div></li>`
    : `<li><span class="n">1</span><div><b>Yükle</b>'ye dokunun; Jarvis ana ekrana uygulama olarak eklenir.</div></li>`;
  box.innerHTML = `<div class="install-card hud-box">
      <div class="install-logo">J.A.R.V.I.S.</div>
      <h2>TELEFONA KUR</h2>
      <p class="muted">App Store gerekmez, ücretsiz. ${ios ? "4 adım, 20 saniye:" : ""}</p>
      ${inApp ? `<div class="install-warn">Bu sayfa başka bir uygulamanın içinde açıldı; oradan kurulamaz.<br>Menüden <b>Safari'de Aç</b>'ı seçin ya da bağlantıyı kopyalayıp Safari'ye yapıştırın.<div class="row"><button class="btn" data-copy>Bağlantıyı kopyala</button></div></div>` : ""}
      <ol class="install-steps">${steps}</ol>
      <div class="row">${!ios && deferredPrompt ? '<button class="btn primary" data-install>Yükle</button>' : ""}<button class="btn" data-skip>${pairing ? "Kurmadan tarayıcıda kullan" : "Şimdilik tarayıcıda devam et"}</button></div>
    </div>
    ${ios && !ipad && !inApp ? '<div class="install-arrow" aria-hidden="true">⬇</div>' : ""}`;
  document.body.appendChild(box);
  const close = () => box.remove();
  box.querySelector("[data-skip]").onclick = () => { sessionStorage.setItem("jarvis.installSkip", "1"); close(); onSkip?.(); };
  const cp = box.querySelector("[data-copy]");
  if (cp) cp.onclick = async () => { try { await navigator.clipboard.writeText(location.href); cp.textContent = "✓ Kopyalandı"; } catch { prompt("Bağlantı:", location.href); } };
  const ins = box.querySelector("[data-install]");
  if (ins) ins.onclick = async () => { deferredPrompt.prompt(); const r = await deferredPrompt.userChoice.catch(() => null); deferredPrompt = null; if (r?.outcome === "accepted") { close(); onSkip?.(); } };
}
