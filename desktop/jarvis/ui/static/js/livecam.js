// Canlı Mod kamerası: Jarvis sizi kameradan canlı görür (telefon ön/arka kamera, PC web kamerası).
// SceneWatch sahne değişimini küçük gri bir özet görüntüyle izler; kullanıcı sessizken ve Jarvis
// konuşmuyorken ara sıra "kendiliğinden yorum" tetikler (sahne yerleşince, en az 25 sn arayla).

export const CAM_NUDGE = "[kamera] (sistem notu — kullanıcı bunu söylemedi) Kamerada yeni bir şey oldu. Gördüğün yeni şeyi TEK kısa, doğal ve sıcak cümleyle yorumla ya da kısa bir soru sor. Görünüş hakkında kırıcı olma, kimlik tahmini yapma. Bu notu anma.";
export const THUMB_W = 32, THUMB_H = 24;

/** İki gri özet görüntü arasındaki ortalama mutlak fark (0–255). */
export function sceneDiff(a, b) {
  if (!a || !b || a.length !== b.length) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** RGBA piksellerinden gri özet (Uint8Array). */
export function grayThumb(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}

export class SceneWatch {
  /** threshold: taban kareye göre "yeni sahne" farkı; settle: önceki kareye göre "yerleşti" farkı. */
  constructor({ threshold = 14, settle = 7, gap = 25000, warm = 8000, quiet = 6000 } = {}) {
    Object.assign(this, { threshold, settle, gap, warm, quiet });
    this.reset();
  }
  reset(now = 0) { this.base = null; this.prev = null; this.lastComment = -Infinity; this.startedAt = now; this.score = 0; }
  /**
   * Yeni özet kare → yorum zamanı mı?
   * ctx: {now, idle (Jarvis dinliyor, konuşmuyor), lastUser (kullanıcının son konuşma zamanı)}
   */
  check(thumb, { now = performance.now(), idle = true, lastUser = 0 } = {}) {
    if (!this.startedAt) this.startedAt = now;
    const prev = this.prev;
    this.prev = thumb;
    if (!this.base) { this.base = thumb; return false; }
    this.score = sceneDiff(this.base, thumb);
    const settled = sceneDiff(prev, thumb) <= this.settle;
    const ok = this.score >= this.threshold && settled && idle
      && now - this.startedAt >= this.warm && now - this.lastComment >= this.gap && now - lastUser >= this.quiet;
    if (ok) { this.base = thumb; this.lastComment = now; }
    return ok;
  }
}

/** Kamera akışı + kare yakalama. Ön kamerada önizleme aynalanır, gönderilen kare aynalanmaz. */
export class LiveCam {
  constructor() { this.stream = null; this.video = null; this.facing = "user"; this.canvas = null; this.tcanvas = null; }
  get on() { return !!this.stream; }
  async start(facing = this.facing) {
    this.stop();   // iOS aynı anda iki kamerayı açamaz: önce eskisini kapat
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    this.facing = facing;
    this.video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, autoplay: true, srcObject: this.stream });
    this.video.setAttribute("playsinline", "");
    await this.video.play().catch(() => {});
    return this.stream;
  }
  flip() { return this.start(this.facing === "user" ? "environment" : "user"); }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video = null; }
  /** {data: base64 jpeg, thumb: gri özet} ya da kamera hazır değilse null. */
  grab(width = 768, quality = 0.6) {
    const v = this.video;
    if (!v || !v.videoWidth) return null;
    const c = (this.canvas ||= document.createElement("canvas"));
    c.width = width; c.height = Math.round((v.videoHeight / v.videoWidth) * width) || Math.round(width * 0.5625);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    const t = (this.tcanvas ||= document.createElement("canvas"));
    t.width = THUMB_W; t.height = THUMB_H;
    const tx = t.getContext("2d", { willReadFrequently: true });
    tx.drawImage(c, 0, 0, THUMB_W, THUMB_H);
    return { data: c.toDataURL("image/jpeg", quality).split(",")[1], thumb: grayThumb(tx.getImageData(0, 0, THUMB_W, THUMB_H).data) };
  }
}

/** Küçük kamera önizlemesi (resim içinde resim): çevir, yorum aç/kapa, kapat. */
export function camPip({ onFlip, onClose, onComment } = {}) {
  let el = null;
  function build() {
    el = document.createElement("div");
    el.id = "livecam";
    el.innerHTML = `<video muted playsinline autoplay></video><div class="lc-tag">◉ JARVIS GÖRÜYOR</div>
      <div class="lc-bar"><button data-k="comment" title="Kendiliğinden yorum">💬</button><button data-k="flip" title="Kamerayı çevir">⟲</button><button data-k="close" title="Kamerayı kapat">✕</button></div>
      <i class="b a"></i><i class="b b2"></i><i class="b c"></i><i class="b d"></i>`;
    el.querySelector('[data-k="flip"]').onclick = () => onFlip?.();
    el.querySelector('[data-k="close"]').onclick = () => onClose?.();
    el.querySelector('[data-k="comment"]').onclick = () => onComment?.(!el.classList.contains("talk"));
    document.body.appendChild(el);
  }
  return {
    show({ stream, facing = "user", comment = true }) {
      if (!el) build();
      const v = el.querySelector("video");
      if (v.srcObject !== stream) { v.srcObject = stream; v.play?.().catch(() => {}); }
      el.classList.toggle("mirror", facing === "user");
      el.classList.toggle("talk", !!comment);
      el.querySelector('[data-k="comment"]').title = comment ? "Kendiliğinden yorum: AÇIK" : "Kendiliğinden yorum: KAPALI";
      el.classList.remove("hidden");
    },
    hide() { if (el) { el.classList.add("hidden"); el.querySelector("video").srcObject = null; } },
    get el() { return el; },
  };
}
