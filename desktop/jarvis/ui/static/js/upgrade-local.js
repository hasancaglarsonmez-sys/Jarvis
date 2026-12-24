// Kendini geliştirme — PC'siz (telefon/iPad): jarvis/upgrade.py ile aynı akış.
// plan → kod (Gemini vb.) → doğrulama → korumalı çerçevede testler → en çok 4 düzeltme turu →
// canlı önizleme + "Kurayım mı?" → kurulum (eski sürüm yedeklenir). Kurulu uzantı istenirse
// mevcut dosyalar üzerinde güncellenir. Düzeltme gerektiren hatalar ders olarak saklanır.

const KEY = "jarvis.localExt", LESSONS = "jarvis.upgradeLessons";
export const FILES = ["manifest.json", "widget.js", "widget.css", "test.js"];
const POSITIONS = ["top-left", "top-right", "bottom-left", "bottom-right", "top", "bottom", "center", "fullscreen", "left", "right"];
const MAX_FILE = 120000, MIN_TESTS = 3, ROUNDS = 4, MAX_LESSONS = 12;

export function slugify(t) {
  const tr = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", İ: "i", Ö: "o", Ş: "s", Ü: "u" };
  const s = String(t || "").replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => tr[c]).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, 40).replace(/-+$/, "") || "uzanti";
}

// ------------------------------------------------------------------ depo
function db() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } }
function save(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { throw new Error("Cihaz deposu dolu: bazı uzantıları kaldırın."); }
}
export function localExtensions() {
  return Object.entries(db()).map(([slug, e]) => ({ ...e.manifest, slug, enabled: e.enabled !== false, installed: e.installed || 0, files: e.files, local: true }));
}
export function installLocal(slug, manifest, files) {
  const d = db(), old = d[slug];
  d[slug] = { manifest, files, enabled: true, installed: Date.now(), backup: old ? { manifest: old.manifest, files: old.files } : old?.backup };
  save(d);
}
export function manageLocal(slug, action) {
  const d = db(), e = d[slugify(slug)] || d[slug];
  if (!e) return false;
  const k = d[slug] ? slug : slugify(slug);
  if (action === "enable" || action === "disable") e.enabled = action === "enable";
  else if (action === "remove") delete d[k];
  else if (action === "rollback") { if (!e.backup) return false; Object.assign(e, { manifest: e.backup.manifest, files: e.backup.files, backup: null, installed: Date.now() }); }
  save(d);
  return true;
}

// ----------------------------------------------------------------- dersler
export function loadLessons() { try { const v = JSON.parse(localStorage.getItem(LESSONS) || "[]"); return Array.isArray(v) ? v.slice(-MAX_LESSONS) : []; } catch { return []; } }
const lessonKey = (s) => String(s).toLowerCase().replace(/[\d\W_]+/gu, " ").trim().slice(0, 60);
export function addLessons(items) {
  const cur = loadLessons(), keys = new Set(cur.map(lessonKey));
  for (let it of items) {
    it = String(it).replace(/\s+/g, " ").trim().slice(0, 160);
    if (it && !keys.has(lessonKey(it))) { cur.push(it); keys.add(lessonKey(it)); }
  }
  try { localStorage.setItem(LESSONS, JSON.stringify(cur.slice(-MAX_LESSONS))); } catch { /* */ }
  return cur.slice(-MAX_LESSONS);
}
const lessonsBlock = () => { const l = loadLessons(); return l.length ? "\n\nDAHA ÖNCEKİ İŞLERDE YAPTIĞIN HATALAR (bunları baştan önle):\n" + l.map((x) => "- " + x).join("\n") : ""; };

export function bumpVersion(v, old) {
  const parts = (x) => [...(String(x || "").match(/\d+/g) || []).slice(0, 3).map(Number), 0, 0, 0].slice(0, 3);
  if (!old) return v || "1.0.0";
  const a = parts(v), b = parts(old);
  for (let i = 0; i < 3; i++) { if (a[i] > b[i]) return a.join("."); if (a[i] < b[i]) break; }
  return `${b[0]}.${b[1] + 1}.0`;
}

// --------------------------------------------------------------- doğrulama
export function validateExt(files) {
  const problems = [];
  for (const f of FILES) {
    if (files[f] == null || files[f] === "") problems.push(`${f} yok`);
    else if (String(files[f]).length > MAX_FILE) problems.push(`${f} çok büyük`);
  }
  let manifest = {};
  try { manifest = JSON.parse(files["manifest.json"] || ""); } catch (e) { problems.push("manifest.json okunamadı: " + e.message); return { manifest, problems }; }
  if (!POSITIONS.includes(manifest.position)) manifest.position = "top-right";
  for (const [k, d] of [["width", 320], ["height", 240]]) {
    const v = manifest[k] ?? d;
    if (!((typeof v === "number" && v >= 40 && v <= 4000) || v === "100%")) manifest[k] = d;
  }
  manifest.click_through = !!manifest.click_through;
  manifest.title ??= manifest.slug || "uzantı";
  manifest.version ??= "1.0.0";
  const js = files["widget.js"] || "", tests = files["test.js"] || "";
  if (js && !js.includes("Jarvis.register")) problems.push("widget.js Jarvis.register çağırmıyor");
  if (/^\s*(import|export)\s/m.test(js + "\n" + tests)) problems.push("import/export kullanılmış (klasik script olmalı)");
  const n = (tests.match(/JarvisTest\.add\s*\(/g) || []).length;
  if (tests && n < MIN_TESTS) problems.push(`yalnızca ${n} test var (en az ${MIN_TESTS})`);
  return { manifest, problems };
}

function manifestKeys(a, b) {
  try {
    const x = JSON.parse(a || "{}"), y = JSON.parse(b || "{}");
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
  } catch { return null; }
}
export function diffSummary(old, cur) {
  const out = [];
  for (const f of FILES) {
    if ((old[f] || "") === (cur[f] || "")) continue;
    if (f === "manifest.json") {
      const keys = manifestKeys(old[f], cur[f]);
      if (keys) { if (keys.length) out.push(`manifest.json (${keys.join(", ")})`); continue; }
    }
    const a = new Set(String(old[f] || "").split("\n")), b = new Set(String(cur[f] || "").split("\n"));
    const plus = [...b].filter((x) => !a.has(x)).length, minus = [...a].filter((x) => !b.has(x)).length;
    out.push(`${f} (+${plus}/−${minus})`);
  }
  return out.join(", ") || "değişiklik yok";
}

// ----------------------------------------------------------------- istemler
const SPEC = (request, slug) => `Jarvis'in HUD arayüzü için bir UZANTI (widget) yaz. Kullanıcının isteği: "${request}"
Şu 4 dosyayı üret:
1) manifest.json — {"slug": "${slug}", "title": "kısa Türkçe ad", "description": "1 cümle", "version": "1.0.0",
   "position": "top-left|top-right|bottom-left|bottom-right|top|bottom|center|fullscreen|left|right",
   "width": 320 ya da "100%", "height": 240 ya da "100%", "click_through": false}  (tıklanmayan tam ekran efektlerde click_through: true)
2) widget.js — KLASİK script (import/export YOK): Jarvis.register({ mount(root, api) { ... }, unmount() { ... } });
   api.storage.get(key, varsayılan) / api.storage.set(key, değer) kalıcı veri; api.say(metin) Jarvis'e söyletir;
   api.send(metin) Jarvis'e komut gönderir; api.on(olay, fn) ('assistant_message' {text}, 'status' {state});
   api.theme = {cy, ice, panel, gold, ok, red, mono}. AĞ İSTEĞİ YOK (fetch/XHR/WebSocket engelli), harici kütüphane yok.
3) widget.css — yalnızca .jx- önekli sınıflar. Tema: koyu lacivert yarı saydam zemin (#04121f), camgöbeği ince çizgiler (#5ad8ff), açık metin (#e8f9ff).
4) test.js — KLASİK script, en az 6 test: JarvisTest.add("ne test ediliyor", async (t) => { ... });
   t.root, t.api, t.assert(koşul, mesaj), t.equal(a, b, mesaj), t.$(seçici), t.$$(seçici), await t.click(seçici),
   await t.type(seçici, metin), await t.wait(ms), await t.remount() (kalıcı veri korunur), t.said (api.say ile söylenenler).
Kurallar: Türkçe arayüz; düğmelerde aria-label; her dosya 60 KB'tan küçük; unmount tüm zamanlayıcıları/dinleyicileri temizlesin.`;
const EDIT_SPEC = (request) => `Jarvis'te KURULU bir uzantıyı GÜNCELLE (sıfırdan yazma). Kullanıcının isteği: "${request}"
Mevcut dosyalar aşağıda. İsteneni uygula; çalışan diğer davranışları ve kayıtlı verileri (storage anahtarları) KORU.
manifest.json'da "version" değerini yükselt. test.js'i yeni davranışa göre güncelle (en az 6 test).
Kurallar aynı: klasik script, Jarvis.register({mount, unmount}), ağ isteği yok, .jx- önekli CSS, Türkçe arayüz.`;
const PLAN = (request, current) => `Bir arayüz uzantısı (widget) yazılacak. İstek: "${request}"
${current}Kodu YAZMA. Yalnızca kısa bir tasarım planı ver (en çok 12 madde, Türkçe): özellikler; ekrandaki yer/boyut ve görünüm;
kalıcı veriler (storage anahtarları), zamanlayıcılar, olaylar; uç durumlar; en az 6 test senaryosu.`;
const FIX = (failures) => `Testler başarısız oldu. Önce KÖK nedeni bul (seçici, olay bağlama, zamanlayıcı, mount sırası), sonra kodu düzelt; testleri zayıflatma.
Başarısız olanlar:\n${failures}`;
const SYS = "Sen deneyimli bir ön yüz geliştiricisisin. Önce isteği ve planı dikkatle düşün, sonra çalışan, test edilmiş kod yaz. Yanıtın YALNIZCA tek bir JSON nesnesi: {\"manifest.json\": {...}, \"widget.js\": \"...\", \"widget.css\": \"...\", \"test.js\": \"...\"}";

export function looseJson(text) {
  const t = String(text || "");
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  const body = fence ? fence[1] : t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1);
  try { return JSON.parse(body); } catch { return JSON.parse(body.replace(/,\s*([}\]])/g, "$1")); }
}
function toFiles(data, base = {}) {
  const out = { ...base };
  for (const f of FILES) {
    const v = data?.[f];
    if (v == null) continue;
    out[f] = typeof v === "object" ? JSON.stringify(v, null, 2) : String(v);
  }
  return out;
}

// ------------------------------------------------------------------- akış
/**
 * deps: { chat(messages, opts) → {text}, emit(ev), confirm(title, detail) → Promise<bool>, runTests({manifest, files}) → results }
 */
export class LocalUpgrader {
  constructor(deps) { this.deps = deps; this.jobs = new Map(); }

  start(request, slug = "") {
    slug = slugify(slug || request);
    const existing = db()[slug];
    const job = { id: Math.random().toString(36).slice(2, 12), request, slug, status: "writing", engine: "Jarvis (cihaz)", results: [], message: "",
      base: existing ? { ...existing.files } : null, fixes: [], plan: "" };
    this.jobs.set(job.id, job);
    job.done = this.run(job);
    return job;
  }

  progress(job, step, detail = "") {
    job.message = step;
    const passed = job.results.filter((r) => r.ok).length;
    this.deps.emit({ type: "upgrade_progress", id: job.id, slug: job.slug, request: job.request, status: job.status, engine: job.engine, update: !!job.base,
      passed, total: job.results.length, step, detail, message: step });
  }
  say(text) { this.deps.emit({ type: "assistant_message", session: "upgrade", final: true, text }); }

  async gen(job, prompt, files) {
    const current = files ? "\n\nŞU ANKİ DOSYALAR:\n" + JSON.stringify(files).slice(0, 60000) : "";
    const r = await this.deps.chat([{ role: "system", text: SYS }, { role: "user", text: prompt + current }], { tier: "smart" });
    return toFiles(looseJson(r.text), files || {});
  }

  async run(job) {
    try {
      this.progress(job, "Plan çıkarılıyor…");
      try {
        const cur = job.base ? "Bu KURULU bir uzantının güncellemesi. Mevcut widget.js (kısaltılmış):\n" + String(job.base["widget.js"] || "").slice(0, 6000) + "\n" : "";
        job.plan = String((await this.deps.chat([{ role: "user", text: PLAN(job.request, cur) }], { tier: "smart" })).text || "").trim().slice(0, 3000);
      } catch { job.plan = ""; }
      this.progress(job, job.base ? "Kod güncelleniyor…" : "Kod yazılıyor…", job.plan.split("\n")[0]?.slice(0, 120) || "");
      let spec = job.base ? EDIT_SPEC(job.request) : SPEC(job.request, job.slug);
      if (job.plan) spec += "\n\nTASARIM PLANI (buna uy):\n" + job.plan;
      let files = await this.gen(job, spec + lessonsBlock(), job.base);
      let manifest = {};
      for (let round = 0; round < ROUNDS; round++) {
        const v = validateExt(files);
        manifest = v.manifest;
        if (v.problems.length) {
          job.fixes.push(...v.problems);
          if (round === ROUNDS - 1) throw new Error(v.problems.join("; "));
          job.status = "fixing"; this.progress(job, "Dosyalar düzeltiliyor…", v.problems.join("; "));
          files = await this.gen(job, FIX(v.problems.join("\n")), files);
          continue;
        }
        job.status = "testing"; this.progress(job, "Testler çalıştırılıyor…");
        job.results = (await this.deps.runTests({ manifest, files })) || [];
        if (!job.results.length) job.results = [{ name: "testler", ok: false, error: "hiç test çalışmadı" }];
        const failed = job.results.filter((r) => !r.ok);
        if (!failed.length) break;
        job.fixes.push(...failed.slice(0, 4).map((r) => `${r.name}: ${r.error || ""}`));
        if (round === ROUNDS - 1) throw new Error(`${failed.length} test hâlâ başarısız: ` + failed.slice(0, 3).map((r) => `${r.name}: ${r.error || ""}`).join("; "));
        job.status = "fixing"; this.progress(job, `${failed.length} test başarısız, düzeltiliyor…`, `tur ${round + 2}/${ROUNDS}`);
        files = await this.gen(job, FIX(failed.map((r) => `- ${r.name}: ${r.error || ""}`).join("\n")), files);
      }
      if (job.fixes.length) addLessons(job.fixes);
      let change = "";
      if (job.base) {
        let oldV = "1.0.0";
        try { oldV = JSON.parse(job.base["manifest.json"] || "{}").version || oldV; } catch { /* */ }
        manifest.version = bumpVersion(manifest.version, oldV);
        files["manifest.json"] = String(files["manifest.json"]).replace(/("version"\s*:\s*)"[^"]*"/, `$1"${manifest.version}"`);
        change = `güncelleme v${oldV} → v${manifest.version}: ${diffSummary(job.base, files)}`;
      }
      const n = job.results.length, title = manifest.title || job.slug;
      job.status = "waiting";
      const summary = job.base ? `${title} güncellemesi hazır: ${n} testin ${n}'i geçti. Kurayım mı?` : `${title} hazır: ${n} testin ${n}'i geçti. Kurayım mı?`;
      this.progress(job, summary, change);
      this.deps.emit({ type: "upgrade_preview", id: job.id, slug: job.slug, manifest, files, change, passed: n });
      this.say(summary);
      const ok = await this.deps.confirm(`Kurayım mı? — ${title}`, `${manifest.description || ""}\n${n}/${n} test geçti · motor: ${job.engine}${change ? "\n" + change : ""}`);
      if (!ok) { job.status = "rejected"; this.progress(job, "Kurulmadı"); this.say(`Peki efendim, ${title} kurulmadı.`); return job; }
      installLocal(job.slug, manifest, files);
      job.status = "installed"; this.progress(job, "Kuruldu");
      this.deps.emit({ type: "extensions_changed" });
      this.say(`${title} ${job.base ? "güncellendi" : "kuruldu"} efendim.${job.base ? " Beğenmezseniz 'eski sürüme dön' demeniz yeterli." : ""}`);
    } catch (e) {
      if (job.fixes.length) addLessons(job.fixes);
      job.status = "failed";
      this.progress(job, "Başarısız: " + String(e.message || e).slice(0, 300));
      this.say("Yeni özelliği hazırlayamadım: " + String(e.message || e).slice(0, 300));
    }
    return job;
  }
}

/** Tek örnek: main.js bağımlılıkları verir, tools.js kullanır. */
let instance = null;
export function configureLocalUpgrader(deps) { instance = new LocalUpgrader(deps); return instance; }
export function localUpgrader() { return instance; }
