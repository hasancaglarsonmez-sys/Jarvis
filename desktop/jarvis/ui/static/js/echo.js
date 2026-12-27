// Yankı koruması (jarvis/voice/echo.py ile aynı kurallar): Jarvis'in hoparlörden çıkan kendi
// sesini kullanıcı sesi sanmaması için. Seviyeler int16 RMS ölçeğindedir (0..32767).
export const TAIL_MS = 700;      // konuşma bittikten sonra yankı/oda yansıması için bekleme
const OPEN_CHUNKS = 2;           // araya girme için art arda gereken yüksek parça sayısı
const OPEN_CHUNKS_PLAYING = 3;   // Jarvis konuşurken araya girme: biraz daha uzun (≈0,3 sn) kanıt
const ECHO_CORR = 0.8;           // mikrofon zarfı hoparlörünkini bu kadar izliyorsa Jarvis'in kendi sesidir
const COUPLING_UP = 0.25, COUPLING_DOWN = 0.05;   // yankı oranı yükselince hızlı öğren
const SOFT_CHUNKS = 4;           // kısık ama SÜREN ve inip çıkan ses (≈0,4 sn) de konuşma sayılır
const SOFT_SWING = 1.35;         // konuşmada heceler seviyeyi oynatır; fan/klima uğultusu düz kalır
const HANGOVER_MS = 800;         // kullanıcı konuşmaya başlayınca kapının açık kalma süresi
const PREROLL = 5;               // açılınca sözün başı kaybolmasın diye geri verilen parça sayısı
const VAD_HANGOVER_MS = 1200;    // konuşma kapısı: sözler arası duraklamalarda kapanmasın
const AEC_TAIL_MS = 400;         // telefonun yankı engelleyicisi iyi çalışıyorsa kısa kuyruk yeter
export const MIN_SPEECH = 380;   // konuşma sayılacak en düşük seviye
/** Ayarlar → Mikrofon hassasiyeti: yüksek = kısık sesi de duy, düşük = gürültülü ortam. */
export const SENSITIVITY = { high: 0.6, normal: 1, low: 1.6 };

/** vad=true (Canlı Mod): Jarvis susarken de yalnızca konuşma geçer; ortam gürültüsü, uzaktaki
 *  TV/konuşmalar gönderilmez (yerine sessizlik) — Gemini "hayali" cümleler duymasın. */
export class EchoGate {
  constructor({ minBarge = 1500, ratio = 2.2, tailMs = TAIL_MS, vad = false, minSpeech = MIN_SPEECH, sensitivity = "normal", coupling = null } = {}) {
    const k = SENSITIVITY[sensitivity] || (Number(sensitivity) > 0 ? Number(sensitivity) : 1);
    this.minBarge = minBarge; this.ratio = ratio; this.tailMs = tailMs; this.vad = vad; this.minSpeech = minSpeech * k; this.justOpened = false;
    // yankı oranı öğrenilir; önceki oturumdan devralınabilir
    this.floor = 150; this.coupling = coupling > 0 ? Math.min(3, Math.max(0.02, coupling)) : 0.35; this.echo = 0; this.lastPlay = -1e9;
    this.outHist = []; this.pairs = []; this.hot = 0; this.soft = 0; this.lv = []; this.openUntil = 0; this.pre = [];
  }
  /** Mikrofon hassasiyeti (high | normal | low) konuşma sürerken değişti. */
  setSensitivity(v) { this.minSpeech = MIN_SPEECH * (SENSITIVITY[v] || 1); }
  /** Metin filtresi kendi sesini yakaladı: kapı yankıyı kaçırmış demektir — oranı yükselt. */
  penalize() { this.coupling = Math.min(3, Math.max(this.coupling * 1.6, 0.6)); this.echo = Math.max(this.echo, this.floor * 4); }
  learn(mic) {
    const o = this.outHist.length ? Math.max(...this.outHist) : 0;
    if (o > 300) { const c = Math.min(3, Math.max(0.02, mic / o)), a = c > this.coupling ? COUPLING_UP : COUPLING_DOWN; this.coupling = (1 - a) * this.coupling + a * c; }
  }
  /** Mikrofon seviyesi hoparlörün inip çıkışını (0–2 parça gecikmeyle) izliyor mu? (echo.py → echo_like) */
  echoLike() {
    if (this.pairs.length < 6) return false;
    const mic = this.pairs.map((p) => p[0]), out = this.pairs.map((p) => p[1]), om = Math.max(...out);
    if (om < 300 || mic.at(-1) > 4 * Math.max(this.coupling, 0.35) * om) return false;
    let best = 0;
    for (let lag = 0; lag < 3; lag++) best = Math.max(best, corr(mic.slice(lag), out.slice(0, out.length - lag)));
    return best >= ECHO_CORR;
  }
  /** Yankı engelleyici (telefon) Jarvis'in sesini zaten siliyorsa kuyruğu kısalt: hemen cevap verilebilsin. */
  tail() { return this.coupling < 0.12 && this.echo < this.floor * 2 ? Math.min(this.tailMs, AEC_TAIL_MS) : this.tailMs; }
  guarded(now = performance.now()) { return now - this.lastPlay < this.tail(); }
  speechThreshold() { return Math.max(this.minSpeech, this.floor * 3); }
  softThreshold() { return Math.max(this.speechThreshold() * 0.55, this.floor * 2.5); }
  /** Kapı şu an açık mı (kullanıcı konuşuyor)? Arayüzde "duyuyorum" göstergesi için. */
  isOpen(now = performance.now()) { return now < this.openUntil; }
  threshold() {
    const out = this.outHist.length ? Math.max(...this.outHist) : 0;
    const expected = Math.max(this.echo, this.coupling * out);
    return Math.max(this.minBarge, this.floor * 4, expected * this.ratio + this.floor);
  }
  /** Bu parça geçsin mi? */
  feed(mic, out = 0, playing = false, now = performance.now()) {
    this.justOpened = false;
    if (playing) {
      this.lastPlay = now; this.outHist.push(out); if (this.outHist.length > 6) this.outHist.shift();
      this.pairs.push([mic, out]); if (this.pairs.length > 10) this.pairs.shift();
    } else if (!this.guarded(now)) { this.outHist = []; this.pairs = []; }
    if (!this.guarded(now)) {
      this.echo *= 0.9;
      const learn = () => { this.floor = 0.97 * this.floor + 0.03 * Math.min(mic, this.floor * 3 + 50); };
      if (!this.vad) { learn(); this.hot = 0; return true; }
      const th = this.speechThreshold(), soft = this.softThreshold();
      if (now < this.openUntil) { if (mic > soft * 0.8) this.openUntil = now + VAD_HANGOVER_MS; return true; }
      if (mic > th) { this.hot++; this.soft++; }
      else if (mic > soft) { this.hot = 0; this.soft++; }
      else { this.hot = 0; this.soft = 0; }
      this.lv.push(mic); if (this.lv.length > SOFT_CHUNKS) this.lv.shift();
      const swing = this.lv.length ? Math.max(...this.lv) / Math.max(1, Math.min(...this.lv)) : 1;
      if (this.hot >= OPEN_CHUNKS || (this.soft >= SOFT_CHUNKS && swing >= SOFT_SWING)) {
        this.hot = 0; this.soft = 0; this.lv = []; this.openUntil = now + VAD_HANGOVER_MS; this.justOpened = true; return true;
      }
      if (mic <= th) learn();   // düz uğultu tabana katılır (eşik onun üstüne çıkar)
      return false;
    }
    this.soft = 0;
    if (now < this.openUntil) {
      if (mic > this.threshold() * 0.6) this.openUntil = now + HANGOVER_MS;
      return true;
    }
    const th = this.threshold();
    if (mic > th && playing && this.echoLike()) { this.hot = 0; this.learn(mic); return false; }   // hoparlörü izleyen ses: yankı
    if (mic > th) {
      if (++this.hot >= (playing ? OPEN_CHUNKS_PLAYING : OPEN_CHUNKS)) { this.hot = 0; this.openUntil = now + HANGOVER_MS; this.justOpened = true; return true; }
    } else {
      this.hot = 0;
      if (playing) { this.echo = this.echo ? 0.9 * this.echo + 0.1 * mic : mic; this.learn(mic); }
    }
    return false;
  }
  /** feed + ön tampon: gönderilecek parçalar (boşsa bu parça yerine sessizlik gönderilmeli). */
  process(chunk, mic, out = 0, playing = false, now = performance.now()) {
    if (!this.feed(mic, out, playing, now)) { this.pre.push(chunk); if (this.pre.length > PREROLL) this.pre.shift(); return []; }
    if (this.justOpened) { const o = [...this.pre, chunk]; this.pre = []; return o; }
    this.pre = [];
    return [chunk];
  }
}

function corr(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 4) return 0;
  a = a.slice(-n); b = b.slice(-n);
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let va = 0, vb = 0, cv = 0;
  for (let i = 0; i < n; i++) { va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; cv += (a[i] - ma) * (b[i] - mb); }
  if (va <= 1e-9 || vb <= (0.15 * mb) ** 2 * n) return 0;   // hoparlör düz: karar verilemez
  return cv / Math.sqrt(va * vb);
}

export function normalizeWords(text) {
  return String(text || "").normalize("NFKC").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter(Boolean);
}
const bigrams = (w) => new Set(w.slice(1).map((x, i) => w[i] + " " + x));

/** Duyulan söz Jarvis'in az önce söylediklerinin (recent) tekrarı mı? (echo.py → is_echo) */
export function isEcho(heard, recent = [], duringPlayback = false) {
  const h = normalizeWords(heard);
  const spoken = recent.filter(Boolean).map(normalizeWords).filter((x) => x.length);
  if (!h.length || !spoken.length) return false;
  if (h.length >= 3) {
    const hb = bigrams(h), rb = new Set();
    for (const s of spoken) for (const b of bigrams(s)) rb.add(b);
    let n = 0; for (const b of hb) if (rb.has(b)) n++;
    const share = n / hb.size;
    return duringPlayback ? share >= 0.6 : h.length >= 5 && share >= 0.85;
  }
  if (!duringPlayback) return false;
  return (" " + spoken.at(-1).join(" ") + " ").includes(" " + h.join(" ") + " ");
}

const HALLU = new RegExp("^(altyaz[ıi]\\s*(m\\.?\\s*k\\.?)?|altyaz[ıi].*(taraf[ıi]ndan|yap[ıi]ld[ıi])|izledi[ğg]iniz i[çc]in te[şs]ekk[üu]r\\S*|"
  + "abone ol\\S*|kanal[ıi]ma abone\\S*|(beğenmeyi|like).*unutmay\\S*|te[şs]ekk[üu]rler herkese|"
  + "m[üu]zik|alk[ıi][şs]|g[üu]l[üu][şs]me|sessizlik|thank you( for watching)?|thanks for watching|"
  + "subtitles? by.*|please subscribe.*|you|bye)$", "iu");

/** Konuşma tanımanın sessizlik/gürültüde uydurduğu kalıp cümle mi? (echo.py → is_hallucination) */
export function isHallucination(text, prompt = "") {
  const t = String(text || "").normalize("NFKC").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr").replace(/[[\]()♪*.…!,]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || !/[\p{L}\p{N}]/u.test(t)) return true;
  if (HALLU.test(t)) return true;
  if (prompt) {
    const pw = new Set(normalizeWords(prompt)), tw = normalizeWords(t);
    if (tw.length >= 2 && tw.filter((w) => pw.has(w)).length / tw.length >= 0.8) return true;
  }
  return false;
}

/** Son ~45 sn'de söylenenler. */
export class SpokenLog {
  constructor(keepMs = 45000) { this.keepMs = keepMs; this.items = []; }
  add(text) { if (text && String(text).trim()) { this.items.push([Date.now(), String(text)]); if (this.items.length > 60) this.items.shift(); } }
  recent() { const now = Date.now(); this.items = this.items.filter(([t]) => now - t < this.keepMs); return this.items.map(([, t]) => t); }
}
