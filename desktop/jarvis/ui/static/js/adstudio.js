// Kamera + sinematik reklam stüdyosu: tuvalde kamera hareketleri, ışık/parçacık efektleri, kinetik yazı,
// WebAudio ile üretilen müzik + seslendirme; MediaRecorder ile WebM/MP4 olarak kaydedilir.
// Tamamen özgün tasarım; harici kütüphane ya da varlık kullanmaz.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const lerp = (a, b, t) => a + (b - a) * t;
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgba = (h, a) => { const [r, g, b] = hexRgb(h); return `rgba(${r},${g},${b},${a})`; };
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export const ASPECTS = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [960, 960] };

// ------------------------------------------------------------- arayüz kabuğu
function modal(cls) {
  const m = document.createElement("div");
  m.className = "studio " + cls;
  m.innerHTML = `<div class="studio-win"><div class="studio-bar"><span class="studio-title"></span><button class="studio-x" aria-label="Kapat">✕</button></div><div class="studio-body"></div><div class="studio-foot"></div></div>`;
  document.body.appendChild(m);
  return { root: m, title: m.querySelector(".studio-title"), body: m.querySelector(".studio-body"), foot: m.querySelector(".studio-foot"), x: m.querySelector(".studio-x"), close: () => m.remove() };
}

/** Kamerayı açar, geri sayımla çeker → JPEG data URL. Kullanıcı "Çek" ile erken, "İptal" ile vazgeçebilir. */
export async function captureCamera({ facing = "environment", countdown = 3, width = 1280 } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("Bu tarayıcıda kamera kullanılamıyor (güvenli bağlantı/izin gerekli).");
  const ui = modal("cam");
  ui.title.textContent = "KAMERA · ÜRÜNÜ ÇERÇEVEYE GETİRİN";
  ui.body.innerHTML = `<div class="cam-view"><video playsinline muted autoplay></video><div class="cam-reticle"></div><div class="cam-count"></div><div class="cam-flash"></div></div>`;
  ui.foot.innerHTML = `<button class="cam-flip" aria-label="Kamerayı çevir">⟲ Çevir</button><button class="cam-shoot primary" aria-label="Şimdi çek">● Çek</button><button class="cam-cancel" aria-label="İptal">İptal</button>`;
  const video = ui.body.querySelector("video"), count = ui.body.querySelector(".cam-count");
  let stream = null, face = facing;
  const open = async () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: face, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    video.srcObject = stream;
    await video.play().catch(() => {});
  };
  try { await open(); } catch (e) { ui.close(); throw new Error("Kamera açılamadı: " + (e.message || e.name)); }
  try {
    await new Promise((resolve, reject) => {
      let n = Math.max(0, countdown | 0), timer = null;
      const shoot = () => { clearInterval(timer); resolve(); };
      const step = () => { if (n <= 0) return shoot(); count.textContent = n; count.classList.remove("pop"); void count.offsetWidth; count.classList.add("pop"); n--; };
      ui.foot.querySelector(".cam-shoot").onclick = shoot;
      ui.foot.querySelector(".cam-cancel").onclick = ui.x.onclick = () => { clearInterval(timer); reject(new Error("Kullanıcı kamerayı iptal etti.")); };
      ui.foot.querySelector(".cam-flip").onclick = async () => { face = face === "user" ? "environment" : "user"; await open().catch(() => {}); };
      const begin = () => { step(); timer = setInterval(step, 1000); };
      if (video.readyState >= 2) setTimeout(begin, 400); else video.onloadeddata = () => setTimeout(begin, 400);
    });
    count.textContent = "";
    const w = Math.min(width, video.videoWidth || width), h = Math.round(w * (video.videoHeight || 720) / (video.videoWidth || 1280));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (face === "user") { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(video, 0, 0, w, h);
    ui.body.querySelector(".cam-flash").classList.add("go");
    await new Promise((r) => setTimeout(r, 450));
    return c.toDataURL("image/jpeg", 0.9);
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    ui.close();
  }
}

// ----------------------------------------------------------- film motoru
export class AdFilm {
  constructor(canvas, script, img) {
    this.c = canvas; this.g = canvas.getContext("2d");
    this.s = script; this.img = img;
    this.W = canvas.width; this.H = canvas.height;
    this.pal = script.palette; this.beat = 60 / (script.bpm || 110);
    let t = 0;
    this.timeline = script.scenes.map((sc, i) => { const o = { ...sc, i, start: t, end: t + sc.t }; t += sc.t; return o; });
    this.endStart = t; this.duration = script.duration || t + 3;
    const r = rng(script.product.length * 7919 + 13);
    this.parts = Array.from({ length: 90 }, () => ({ x: r(), y: r(), z: 0.2 + r() * 0.8, r: 1 + r() * 4, s: r() * 6.28 }));
    this.grain = this.makeGrain();
    const [x0, y0, x1, y1] = script.box;
    this.box = { x: x0 * img.width, y: y0 * img.height, w: (x1 - x0) * img.width, h: (y1 - y0) * img.height };
  }

  makeGrain() {
    const n = document.createElement("canvas"); n.width = n.height = 160;
    const g = n.getContext("2d"), d = g.createImageData(160, 160), r = rng(7);
    for (let i = 0; i < d.data.length; i += 4) { const v = r() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 22; }
    g.putImageData(d, 0, 0);
    return n;
  }

  sceneAt(t) { return this.timeline.find((s) => t >= s.start && t < s.end) || null; }

  /** Ürün kırpması: kutuyu tuval oranına genişletir, sahnenin kamera hareketini uygular. */
  shotRect(sc, p) {
    const { W, H, box, img } = this;
    const ar = W / H;
    let cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    let h = Math.max(box.h * 1.35, (box.w * 1.35) / ar), w = h * ar;
    let zoom = 1, dx = 0, dy = 0, rot = 0;
    const e = ease(p);
    switch (sc.shot) {
      case "push-in": zoom = lerp(1, 1.28, e); break;
      case "pull-out": zoom = lerp(1.4, 1.02, e); break;
      case "pan-left": dx = lerp(0.12, -0.12, e); zoom = 1.18; break;
      case "pan-right": dx = lerp(-0.12, 0.12, e); zoom = 1.18; break;
      case "tilt-up": dy = lerp(0.12, -0.1, e); zoom = 1.2; break;
      case "tilt-down": dy = lerp(-0.1, 0.12, e); zoom = 1.2; break;
      case "orbit": rot = lerp(-0.05, 0.05, e); zoom = lerp(1.12, 1.22, e); dx = Math.sin(e * Math.PI) * 0.05; break;
      case "macro": zoom = lerp(1.9, 2.25, e); dy = -0.12; dx = lerp(-0.05, 0.05, e); break;
      case "hero": zoom = lerp(0.96, 1.06, e); dy = lerp(0.06, 0, easeOut(p * 1.4)); break;
      default: zoom = lerp(1.05, 1.15, e);
    }
    w /= zoom; h /= zoom;
    cx += dx * w; cy += dy * h;
    // görüntü dışına taşma: kenarları kırp
    w = Math.min(w, img.width); h = Math.min(h, img.height);
    if (w / h > ar) w = h * ar; else h = w / ar;
    cx = clamp(cx, w / 2, img.width - w / 2); cy = clamp(cy, h / 2, img.height - h / 2);
    return { sx: cx - w / 2, sy: cy - h / 2, sw: w, sh: h, rot };
  }

  drawProduct(sc, p, alpha = 1) {
    const { g, W, H, img } = this;
    const r = this.shotRect(sc, p);
    g.save();
    g.globalAlpha = alpha;
    g.translate(W / 2, H / 2); g.rotate(r.rot); g.scale(1 + Math.abs(r.rot), 1 + Math.abs(r.rot)); g.translate(-W / 2, -H / 2);
    g.filter = sc.shot === "macro" ? "contrast(1.2) saturate(1.25) brightness(0.95)" : "contrast(1.15) saturate(1.2) brightness(0.92)";
    if (sc.shot === "split") {
      // üç pano: aynı ürün, üç farklı yakınlıkta; panolar sırayla kayarak gelir
      const n = 3, cx = r.sx + r.sw / 2, cy = r.sy + r.sh / 2, as = W / n / H;
      for (let k = 0; k < n; k++) {
        const pk = easeOut((p - k * 0.08) * 1.8), z = [1, 1.7, 2.6][k] * lerp(1, 1.08, p);
        let sh = Math.min(r.sh / z, img.height), sw = sh * as;
        if (sw > img.width) { sw = img.width; sh = sw / as; }
        const sx = clamp(cx - sw / 2, 0, img.width - sw), sy = clamp(cy - sh / 2 - (k === 2 ? sh * 0.15 : 0), 0, img.height - sh);
        const x = (W / n) * k;
        g.save();
        g.beginPath(); g.rect(x + 2, 0, W / n - 4, H); g.clip();
        g.drawImage(img, sx, sy, sw, sh, x, lerp(k % 2 ? -H : H, 0, pk), W / n, H);
        g.restore();
      }
    } else g.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, W, H);
    g.filter = "none";
    g.restore();
    // spot ışığı: ürünün dışını karart (sinematik derinlik)
    const v = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.18, W / 2, H / 2, Math.max(W, H) * 0.72);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(0.65, rgba(this.pal[2], 0.45)); v.addColorStop(1, rgba(this.pal[2], 0.96));
    g.fillStyle = v; g.fillRect(0, 0, W, H);
    if (sc.shot === "macro") { // sığ alan derinliği: kenarlarda bulanıklık hissi
      g.save(); g.globalAlpha = 0.5; g.filter = "blur(10px)";
      g.beginPath(); g.rect(0, 0, W, H); g.arc(W / 2, H / 2, Math.min(W, H) * 0.36, 0, 6.29, true); g.clip();
      g.drawImage(this.c, 0, 0); g.restore();
    }
  }

  background(t) {
    const { g, W, H, pal } = this;
    g.fillStyle = pal[2]; g.fillRect(0, 0, W, H);
    const pulse = 0.5 + 0.5 * Math.cos(((t % this.beat) / this.beat) * 6.283);
    const gr = g.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, Math.max(W, H) * 0.7);
    gr.addColorStop(0, rgba(pal[0], 0.18 + pulse * 0.06)); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }

  fxBehind(sc, t, p) {
    const { g, W, H, pal } = this;
    g.save(); g.globalCompositeOperation = "lighter";
    if (sc.fx === "rays" || sc.shot === "hero") {
      for (let k = 0; k < 9; k++) {
        const a = Math.PI / 2 + (k - 4) * 0.16 + Math.sin(t * 0.4 + k) * 0.03, L = Math.max(W, H) * 2;
        g.beginPath(); g.moveTo(W / 2, -H * 0.15);
        g.lineTo(W / 2 + Math.cos(a - 0.04) * L, -H * 0.15 + Math.sin(a - 0.04) * L);
        g.lineTo(W / 2 + Math.cos(a + 0.04) * L, -H * 0.15 + Math.sin(a + 0.04) * L);
        g.closePath(); g.fillStyle = rgba(pal[0], 0.035 + 0.02 * Math.sin(t * 2 + k)); g.fill();
      }
    }
    if (sc.fx === "grid") {
      g.strokeStyle = rgba(pal[0], 0.22); g.lineWidth = 1;
      const hy = H * 0.62, off = (t * 0.6) % 1;
      for (let k = 0; k < 14; k++) { const z = (k + off) / 14, y = hy + (H - hy) * z * z; g.globalAlpha = z; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.globalAlpha = 1;
      for (let k = -12; k <= 12; k++) { g.beginPath(); g.moveTo(W / 2 + k * 6, hy); g.lineTo(W / 2 + k * W * 0.16, H); g.stroke(); }
    }
    g.restore();
  }

  fxFront(sc, t, p) {
    const { g, W, H, pal } = this;
    g.save(); g.globalCompositeOperation = "lighter";
    if (sc.fx === "light-sweep" || sc.shot === "macro") {
      const x = lerp(-W * 0.4, W * 1.4, ease(clamp(p * 1.25 - 0.1, 0, 1)));
      const lg = g.createLinearGradient(x - W * 0.18, 0, x + W * 0.18, H * 0.3);
      lg.addColorStop(0, "rgba(255,255,255,0)"); lg.addColorStop(0.5, "rgba(255,255,255,0.22)"); lg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = lg; g.fillRect(0, 0, W, H);
    }
    if (sc.fx === "particles" || sc.fx === "rays" || sc.shot === "orbit") {
      for (const q of this.parts) {
        const x = ((q.x + t * 0.02 * q.z + Math.sin(t * 0.5 + q.s) * 0.01) % 1) * W;
        const y = ((q.y - t * 0.035 * q.z + 1) % 1) * H;
        const rr = q.r * q.z * (W / 1280) * 2;
        const bg = g.createRadialGradient(x, y, 0, x, y, rr * 3);
        bg.addColorStop(0, rgba(q.z > 0.6 ? pal[1] : pal[0], 0.35 * q.z)); bg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = bg; g.fillRect(x - rr * 3, y - rr * 3, rr * 6, rr * 6);
      }
    }
    if (sc.fx === "flare") {
      const fx = lerp(W * 0.15, W * 0.85, ease(p)), fy = H * 0.32;
      const st = g.createLinearGradient(0, fy, W, fy);
      st.addColorStop(0, "rgba(0,0,0,0)"); st.addColorStop(fx / W, rgba(pal[0], 0.55)); st.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = st; g.fillRect(0, fy - 2, W, 4);
      const core = g.createRadialGradient(fx, fy, 0, fx, fy, W * 0.08);
      core.addColorStop(0, "rgba(255,255,255,0.8)"); core.addColorStop(0.2, rgba(pal[0], 0.35)); core.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = core; g.fillRect(fx - W * 0.08, fy - W * 0.08, W * 0.16, W * 0.16);
      for (let k = 1; k <= 4; k++) { // karşı taraftaki yansıma halkaları
        const gx = lerp(fx, W - fx, k / 4), gy = lerp(fy, H - fy, k / 4), rr = W * (0.012 + k * 0.008);
        g.beginPath(); g.arc(gx, gy, rr, 0, 6.29); g.fillStyle = rgba(k % 2 ? pal[1] : pal[0], 0.08); g.fill();
      }
    }
    g.restore();
  }

  text(sc, t, p) {
    if (!sc.headline && !sc.sub) return;
    const { g, W, H, pal } = this;
    const vertical = H > W, base = Math.min(W, H);
    const size = Math.round(base * (vertical ? 0.1 : 0.085));
    const lt = t - sc.start, out = clamp((sc.end - t) / 0.35, 0, 1);
    const y = sc.i % 2 ? H * (vertical ? 0.2 : 0.22) : H * (vertical ? 0.8 : 0.76);
    // okunabilirlik için yazının arkasına yumuşak koyu bant
    const band = g.createLinearGradient(0, y - size * 1.6, 0, y + size * 2.2);
    band.addColorStop(0, "rgba(0,0,0,0)"); band.addColorStop(0.5, `rgba(0,0,0,${0.45 * out})`); band.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = band; g.fillRect(0, y - size * 1.6, W, size * 3.8);
    g.save();
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `800 ${size}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    const letters = [...sc.headline.toUpperCase()];
    const spacing = size * 0.12 * (1 + 0.6 * (1 - easeOut(lt / 1.2)));
    const widths = letters.map((ch) => g.measureText(ch).width + spacing);
    let total = widths.reduce((a, b) => a + b, 0) - spacing;
    let scale = Math.min(1, (W * 0.88) / total);
    g.translate(W / 2, y); g.scale(scale, scale);
    let x = -total / 2;
    letters.forEach((ch, k) => {
      const a = easeOut((lt - 0.15 - k * 0.035) / 0.4) * out;
      g.globalAlpha = a;
      g.shadowColor = rgba(pal[0], 0.8); g.shadowBlur = size * 0.35;
      g.fillStyle = "#ffffff";
      g.fillText(ch, x + widths[k] / 2 - spacing / 2, (1 - a) * size * 0.4);
      x += widths[k];
    });
    g.shadowBlur = 0;
    // vurgu çizgisi
    const lw = total * easeOut((lt - 0.3) / 0.6);
    g.globalAlpha = out; g.fillStyle = pal[0]; g.fillRect(-lw / 2, size * 0.68, lw, Math.max(2, size * 0.045));
    g.restore();
    if (sc.sub) {
      g.save(); g.textAlign = "center"; g.textBaseline = "middle";
      const ss = Math.round(size * 0.34);
      g.font = `500 ${ss}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
      g.globalAlpha = easeOut((lt - 0.7) / 0.5) * out;
      g.fillStyle = "rgba(235,248,255,0.92)";
      g.fillText(sc.sub, W / 2, y + size * 1.15, W * 0.86);
      g.restore();
    }
  }

  endcard(t) {
    const { g, W, H, pal, s } = this;
    const lt = t - this.endStart, base = Math.min(W, H);
    this.background(t);
    // ürün, ışık halkası içinde
    const R = base * 0.2, cx = W / 2, cy = H * (H > W ? 0.38 : 0.36);
    const a = easeOut(lt / 0.6);
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let k = 0; k < 3; k++) {
      g.beginPath(); g.arc(cx, cy, R * (1.15 + k * 0.14) * (0.9 + 0.1 * a), -1.57 + lt * (k % 2 ? -0.8 : 0.6), -1.57 + lt * (k % 2 ? -0.8 : 0.6) + 6.28 * a * (0.55 + k * 0.15));
      g.strokeStyle = rgba(k === 1 ? pal[1] : pal[0], 0.55 - k * 0.12); g.lineWidth = Math.max(1.5, base * (0.006 - k * 0.0015)); g.stroke();
    }
    g.restore();
    g.save(); g.globalAlpha = a;
    g.beginPath(); g.arc(cx, cy, R * a, 0, 6.29); g.clip();
    const b = this.box, side = Math.max(b.w, b.h) * 1.1;
    g.filter = "contrast(1.15) saturate(1.2)";
    g.drawImage(this.img, b.x + b.w / 2 - side / 2, b.y + b.h / 2 - side / 2, side, side, cx - R, cy - R, R * 2, R * 2);
    g.filter = "none"; g.restore();
    const tsz = Math.round(base * 0.085);
    g.save(); g.textAlign = "center"; g.textBaseline = "middle";
    g.globalAlpha = easeOut((lt - 0.35) / 0.5);
    g.font = `800 ${tsz}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    g.fillStyle = "#fff"; g.shadowColor = rgba(pal[0], 0.9); g.shadowBlur = tsz * 0.4;
    g.fillText(s.endcard.title.toUpperCase(), W / 2, cy + R + tsz * 1.1, W * 0.9);
    g.shadowBlur = 0;
    if (s.tagline) { g.globalAlpha = easeOut((lt - 0.7) / 0.5); g.font = `500 ${Math.round(tsz * 0.36)}px "Segoe UI", Arial, sans-serif`; g.fillStyle = "rgba(235,248,255,.9)"; g.fillText(s.tagline, W / 2, cy + R + tsz * 1.95, W * 0.9); }
    if (s.endcard.cta) {
      g.globalAlpha = easeOut((lt - 1.1) / 0.5);
      const fs = Math.round(tsz * 0.3); g.font = `700 ${fs}px "Segoe UI", Arial, sans-serif`;
      const tw = g.measureText(s.endcard.cta).width + fs * 2.4, py = cy + R + tsz * 2.85;
      g.strokeStyle = pal[1]; g.lineWidth = 2; g.beginPath(); g.roundRect?.(W / 2 - tw / 2, py - fs, tw, fs * 2, fs); g.stroke();
      g.fillStyle = pal[1]; g.fillText(s.endcard.cta, W / 2, py);
    }
    g.restore();
  }

  transition(t) {
    const { g, W, H } = this;
    for (const sc of this.timeline) {
      const d = t - sc.end; // sahne sonuna göre zaman
      if (d < -0.25 || d > 0.3) continue;
      const k = 1 - Math.abs(d) / (d < 0 ? 0.25 : 0.3);
      if (sc.transition === "flash") { g.fillStyle = `rgba(255,255,255,${0.85 * k * k})`; g.fillRect(0, 0, W, H); }
      else if (sc.transition === "fade") { g.fillStyle = `rgba(0,0,0,${0.9 * k})`; g.fillRect(0, 0, W, H); }
      else if (sc.transition === "glitch" && k > 0.2) {
        const r = rng(Math.floor(t * 60));
        for (let n = 0; n < 7; n++) { const y = r() * H, h = 6 + r() * H * 0.06; g.drawImage(this.c, 0, y, W, h, (r() - 0.5) * W * 0.12 * k, y, W, h); }
        g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.25 * k; g.drawImage(this.c, 6 * k, 0); g.restore();
      } else if (sc.transition === "whip") {
        g.save(); g.globalAlpha = 0.18 * k;
        for (let n = 1; n <= 5; n++) g.drawImage(this.c, n * W * 0.03 * k * (d < 0 ? -1 : 1), 0);
        g.restore();
      }
    }
  }

  frame(t) {
    const { g, W, H } = this;
    if (t >= this.endStart) this.endcard(t);
    else {
      const sc = this.sceneAt(t) || this.timeline[0];
      const p = clamp((t - sc.start) / (sc.end - sc.start), 0, 1);
      this.background(t);
      this.fxBehind(sc, t, p);
      this.drawProduct(sc, p, easeOut((t - sc.start) / 0.35 + (sc.i ? 1 : 0)));
      this.fxFront(sc, t, p);
      this.text(sc, t, p);
    }
    this.transition(t);
    // sinema şeritleri, film greni, açılış/kapanış
    const bar = H > W ? 0 : H * 0.075 * easeOut(t / 0.8);
    g.fillStyle = "#000"; g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar);
    g.save(); g.globalCompositeOperation = "overlay"; g.globalAlpha = 0.5;
    const ox = (t * 977) % 160, oy = (t * 613) % 160;
    for (let x = -ox; x < W; x += 160) for (let y = -oy; y < H; y += 160) g.drawImage(this.grain, x, y);
    g.restore();
    const fade = Math.max(clamp(1 - t / 0.5, 0, 1), clamp((t - (this.duration - 0.45)) / 0.45, 0, 1));
    if (fade > 0) { g.fillStyle = `rgba(0,0,0,${fade})`; g.fillRect(0, 0, W, H); }
  }
}

// ------------------------------------------------------------------ müzik
const CHORDS = { epic: [0, 3, 7, 10], tech: [0, 3, 7, 14], luxury: [0, 4, 7, 11], energetic: [0, 4, 7, 12], calm: [0, 4, 7, 9] };

export function scoreMusic(ac, out, script, t0) {
  const dur = script.duration, beat = 60 / (script.bpm || 110), mood = script.mood || "epic";
  const end = t0 + dur;
  const noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const nd = noise.getChannelData(0); const r = rng(5);
  for (let i = 0; i < nd.length; i++) nd[i] = r() * 2 - 1;
  // ped: akor, alçak geçiren süzgeçle açılıp kapanır
  const root = mood === "luxury" || mood === "calm" ? 55 * Math.pow(2, 5 / 12) : 55;
  const pad = ac.createGain(); pad.gain.setValueAtTime(0, t0); pad.gain.linearRampToValueAtTime(0.16, t0 + 2.5);
  pad.gain.setValueAtTime(0.16, end - 1.2); pad.gain.linearRampToValueAtTime(0, end);
  const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 4;
  lp.frequency.setValueAtTime(300, t0); lp.frequency.linearRampToValueAtTime(1800, script.duration > 6 ? end - 3 : end); lp.frequency.linearRampToValueAtTime(700, end);
  lp.connect(pad); pad.connect(out);
  for (const semi of CHORDS[mood] || CHORDS.epic) for (const det of [-7, 7]) {
    const o = ac.createOscillator(); o.type = "sawtooth";
    o.frequency.value = root * 2 * Math.pow(2, semi / 12); o.detune.value = det;
    const gg = ac.createGain(); gg.gain.value = 0.12; o.connect(gg); gg.connect(lp);
    o.start(t0); o.stop(end + 0.1);
  }
  const sub = ac.createOscillator(); sub.type = "sine"; sub.frequency.value = root;
  const sg = ac.createGain(); sg.gain.setValueAtTime(0, t0); sg.gain.linearRampToValueAtTime(0.18, t0 + 3); sg.gain.linearRampToValueAtTime(0, end);
  sub.connect(sg); sg.connect(out); sub.start(t0); sub.stop(end + 0.1);
  // ritim: vuruş (perde düşen sinüs) + tıkırtı (gürültü)
  const kick = (t, v = 0.9) => {
    const o = ac.createOscillator(), gg = ac.createGain();
    o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.28);
    gg.gain.setValueAtTime(v, t); gg.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(gg); gg.connect(out); o.start(t); o.stop(t + 0.5);
  };
  const hat = (t, v = 0.12) => {
    const s = ac.createBufferSource(); s.buffer = noise;
    const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 7000;
    const gg = ac.createGain(); gg.gain.setValueAtTime(v, t); gg.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    s.connect(hp); hp.connect(gg); gg.connect(out); s.start(t, r()); s.stop(t + 0.08);
  };
  const endStart = t0 + dur - 3;
  const every = mood === "energetic" ? 1 : mood === "calm" || mood === "luxury" ? 4 : 2;
  for (let t = t0 + 1.5, n = 0; t < endStart - 0.3; t += beat, n++) {
    const build = (t - t0) / dur;
    if (n % every === 0) kick(t, 0.5 + build * 0.5);
    if ((mood === "tech" || mood === "energetic" || build > 0.5) && mood !== "calm") hat(t + beat / 2, 0.05 + build * 0.08);
  }
  // yükselen gürültü + son kartta büyük darbe
  const riser = ac.createBufferSource(); riser.buffer = noise; riser.loop = true;
  const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 2;
  bp.frequency.setValueAtTime(400, endStart - 2.2); bp.frequency.exponentialRampToValueAtTime(7000, endStart);
  const rg = ac.createGain(); rg.gain.setValueAtTime(0.0001, endStart - 2.2); rg.gain.exponentialRampToValueAtTime(0.25, endStart - 0.05); rg.gain.linearRampToValueAtTime(0, endStart + 0.05);
  riser.connect(bp); bp.connect(rg); rg.connect(out); riser.start(Math.max(t0, endStart - 2.2)); riser.stop(endStart + 0.1);
  const boom = ac.createOscillator(), bg = ac.createGain();
  boom.frequency.setValueAtTime(70, endStart); boom.frequency.exponentialRampToValueAtTime(28, endStart + 1.6);
  bg.gain.setValueAtTime(1, endStart); bg.gain.exponentialRampToValueAtTime(0.001, endStart + 2.6);
  boom.connect(bg); bg.connect(out); boom.start(endStart); boom.stop(endStart + 2.7);
  return { endStart };
}

function pickMime() {
  const opts = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1,mp4a", "video/mp4"];
  return opts.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || "";
}

const loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("fotoğraf yüklenemedi")); i.src = src; });

/** Filmi oynatıp kaydeder; stüdyo penceresinde canlı gösterir. → {blob, mime, url} */
export async function renderAd({ script, image, voice = null, aspect = "16:9", onSaved = null }) {
  if (!window.MediaRecorder) throw new Error("Bu tarayıcı video kaydını desteklemiyor.");
  const [W, H] = ASPECTS[aspect] || ASPECTS["16:9"];
  const img = await loadImage(image);
  const ui = modal("film");
  ui.title.textContent = `REKLAM STÜDYOSU · ${script.product.toUpperCase()}`;
  ui.body.innerHTML = `<canvas class="film-canvas" width="${W}" height="${H}"></canvas><div class="film-prog"><i></i></div>`;
  ui.foot.innerHTML = `<span class="film-state">● KAYIT</span>`;
  const canvas = ui.body.querySelector("canvas"), bar = ui.body.querySelector(".film-prog i");
  const film = new AdFilm(canvas, script, img);
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  await ac.resume().catch(() => {});
  const dest = ac.createMediaStreamDestination();
  const master = ac.createGain(); master.gain.value = 0.9;
  master.connect(dest); master.connect(ac.destination);
  const music = ac.createGain(); music.gain.value = 1; music.connect(master);
  let voiceBuf = null;
  if (voice) {
    try { voiceBuf = await ac.decodeAudioData(await (await fetch(voice)).arrayBuffer()); } catch { voiceBuf = null; }
  }
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  film.frame(0);
  const t0 = ac.currentTime + 0.15;
  scoreMusic(ac, music, script, t0);
  if (voiceBuf) {
    const vs = ac.createBufferSource(); vs.buffer = voiceBuf;
    const vg = ac.createGain(); vg.gain.value = 1.15; vs.connect(vg); vg.connect(master);
    const vt = t0 + 0.7, vend = Math.min(vt + voiceBuf.duration, t0 + script.duration - 0.3);
    vs.start(vt); vs.stop(vend);
    music.gain.setValueAtTime(1, vt - 0.2); music.gain.linearRampToValueAtTime(0.42, vt); // anlatım sırasında müziği kıs
    music.gain.setValueAtTime(0.42, vend); music.gain.linearRampToValueAtTime(1, vend + 0.4);
  }
  let cancelled = false;
  ui.x.onclick = () => { cancelled = true; };
  rec.start(500);
  await new Promise((done) => {
    const loop = () => {
      const t = ac.currentTime - t0;
      if (cancelled || t >= script.duration + 0.1) return done();
      film.frame(Math.max(0, t));
      bar.style.width = `${clamp(t / script.duration, 0, 1) * 100}%`;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  rec.stop(); await stopped;
  stream.getTracks().forEach((t) => t.stop());
  ac.close().catch(() => {});
  if (cancelled) { ui.close(); throw new Error("Kullanıcı kaydı durdurdu."); }
  const type = (mime || "video/webm").split(";")[0];
  const blob = new Blob(chunks, { type });
  const url = URL.createObjectURL(blob);
  const ext = type.includes("mp4") ? "mp4" : "webm";
  const name = `${script.product.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "reklam"}-reklam.${ext}`;
  ui.body.innerHTML = `<video class="film-canvas" src="${url}" controls playsinline autoplay></video>`;
  ui.foot.innerHTML = `<a class="btn primary" href="${url}" download="${name}">⤓ İndir</a><span class="film-state ok">✓ HAZIR · ${script.duration.toFixed(0)} SN</span><span class="film-path"></span>`;
  ui.x.onclick = () => { ui.close(); URL.revokeObjectURL(url); };
  if (onSaved) onSaved((path) => { ui.foot.querySelector(".film-path").textContent = "PC'ye kaydedildi: " + path; });
  return { blob, mime: type, url, name };
}

/** Senaryoyu tarayıcıda normalleştirir (PC'siz modda; sunucudaki normalize_script ile aynı kurallar). */
export function normalizeScript(d = {}, seconds = 20, product = "") {
  const SH = ["push-in", "pull-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "orbit", "macro", "split", "hero"];
  const FX = ["light-sweep", "particles", "flare", "grid", "glitch", "rays", "none"];
  const TR = ["flash", "fade", "glitch", "cut", "whip"];
  const num = (v, a, b, def) => (Number.isFinite(+v) ? clamp(+v, a, b) : def);
  seconds = num(seconds, 8, 60, 20);
  const body = Math.max(4, seconds - 3);
  const pal = [...(d.palette || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)), "#5ad8ff", "#ffc35a", "#03070d"].slice(0, 3);
  let box = Array.isArray(d.box) && d.box.length === 4 ? d.box.map((v, i) => num(v, 0, 1, [0.2, 0.15, 0.8, 0.85][i])) : [0.2, 0.15, 0.8, 0.85];
  if (box[2] - box[0] < 0.08 || box[3] - box[1] < 0.08) box = [0.2, 0.15, 0.8, 0.85];
  const name = String(d.product || product || "Ürün").trim().slice(0, 40);
  let scenes = (d.scenes || []).filter((s) => s && typeof s === "object").slice(0, 8).map((s, i) => ({
    t: num(s.t, 1.2, 8, 3.5), shot: SH.includes(s.shot) ? s.shot : SH[i % SH.length], fx: FX.includes(s.fx) ? s.fx : "light-sweep",
    headline: String(s.headline || "").trim().slice(0, 48), sub: String(s.sub || "").trim().slice(0, 90), transition: TR.includes(s.transition) ? s.transition : "fade",
  }));
  if (!scenes.length) scenes = [["hero", "rays", name.toUpperCase(), "flash"], ["macro", "light-sweep", "HER AYRINTI", "fade"], ["orbit", "particles", "YENİ BİR DENEYİM", "glitch"], ["push-in", "flare", "ŞİMDİ", "flash"]]
    .map(([shot, fx, headline, transition]) => ({ t: body / 4, shot, fx, headline, sub: "", transition }));
  const total = scenes.reduce((a, s) => a + s.t, 0);
  scenes.forEach((s) => (s.t = Math.round((s.t * body / total) * 100) / 100));
  const end = d.endcard && typeof d.endcard === "object" ? d.endcard : {};
  return {
    product: name, tagline: String(d.tagline || "").slice(0, 70), palette: pal,
    mood: ["epic", "tech", "luxury", "energetic", "calm"].includes(d.mood) ? d.mood : "epic", bpm: Math.round(num(d.bpm, 70, 150, 110)), box, scenes,
    endcard: { title: String(end.title || name).slice(0, 40), cta: String(end.cta || "").slice(0, 60) },
    voiceover: String(d.voiceover || "").split(/\s+/).filter(Boolean).slice(0, Math.floor(seconds * 2.3)).join(" "),
    duration: Math.round((scenes.reduce((a, s) => a + s.t, 0) + 3) * 100) / 100,
  };
}
