// Proje motoru: tek cümlelik istekten yapılabilir bir proje çıkarır (devre + kod + 3D gövde + montaj + denetim + simülasyon).
//  1) Kitaplıktaki hazır projeye (projects/*.json + *.ino) uyuyorsa hemen hazırdır.
//  2) Uyuyor ama ek istek varsa ya da kayıtlı bir proje değiştirilecekse metin modeli yalnız farkı (yama) yazar.
//  3) Kitaplıkta yoksa metin modeli projeyi parça tablosuna göre baştan yazar.
// Her yolda: otomatik düzeltme → devre denetimi → kartsız simülasyon → (PC'de) derleme. Bulunan hatalar modele geri verilip düzelttirilir.
// Metin modeli ve derleyici dışarıdadır: motor onları yield ile ister. Telefonda js/tools.js, PC'de jarvis/tools/maker.py yanıtlar;
// böylece kurallar ve istemler tek yerdedir. DOM gerektirmez (Node testleri de aynı kodu çalıştırır).
import { parseSpec, plainSpec, specHelp, fold3d } from "../model3d/spec.js";
import * as circuit from "../circuit.js";
import { setParts, parts, check, autofix, report, boardKey } from "./check.js";
import { trayModel } from "./body.js";
import { fromDiagram } from "../os-projects.js";

let READ = async (p) => { const r = await fetch(new URL(p, import.meta.url)); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.text(); };
/** Dosya okuyucu (testler Node'dan verir). */
export const setReader = (f) => { READ = f; LIB = null; };
let LIB = null;
/** Parça tablosu + kitaplık dizini. */
export async function library() {
  if (!parts()) setParts(JSON.parse(await READ("./parts.json")));
  LIB ||= JSON.parse(await READ("./projects/index.json")).projects;
  return LIB;
}
/** "bana ateş atan bir repulsor yap" gibi, kitaplıktaki bir projeyi ek istek olmadan yaptıran söz → projenin adı; değilse "" (yapay zekâ karar verir). */
export async function direct(request) {
  const t = fold3d(request); if (t.length > 90 || !/ (yap|yapsana|yapar|yapalim|yapin|kur|kursana|kuralim|tasarla|tasarlasana|uret|hazirla|insa et|yapmani istiyorum|yapabilir misin|yapar misin) (misin |misiniz |lutfen |hemen |simdi |bana )*$/.test(t) || / (nasil|neden|nedir|anlat|ne zaman|sil|kaldir|cizim|resim|3d|model|video|oyun|site|sayfa|program) /.test(t)) return "";
  const h = matchRecipe(await library(), request); return h && !h.extra.length ? h.name : "";
}
/** Kitaplıktaki projenin tamamı (kod dahil). */
export async function recipe(id) {
  const p = JSON.parse(await READ(`./projects/${id}.json`));
  p.code = await READ(`./projects/${id}.ino`); p.recipe = id;
  return p;
}

// ------------------------------------------------------------ istek → kitaplık
const STOP = new Set(("acaba ama artik asistan bana basit baska be ben benim beraber bi bir biraz bile birde boyle bu bul bunu buna cihaz cihazi cihazini calisan calisir calissin cok cunku daha de da devre devresi devreyi devresini diye dogru dur eder edebilir " +
  "ediyor efendim elektronik en et etsene ettir ev evde evet evim filmdeki gercek gercekten gibi guzel hadi havali hazir hazirla hemen her hizli icin ile ilgili insa ister istiyorum isterim isterdim iste jarvis kadar kendi kendim kolay kolayca kur kurar kuralim " +
  "kurulum kurulumu lazim lutfen makine mi misin misiniz mu musun muthis model nasil ne nolur o ol olan olarak olsun olustur oyle proje projesi projeyi projesini profesyonel sana sen sey simdi soyle su super tam tamamen tane tasarla tasarim tek tum uret ve ver veya versene " +
  "ya yani yap yapabilir yapalim yapar yaparak yapilir yapimi yapma yapmak yapmani yapsana yapisi yaz yeni arduino").split(" "));
const BOARDS = [[/\b(esp ?32 ?s3)\b/, "esp32s3"], [/\besp ?32/, "esp32"], [/\b(esp ?8266|nodemcu|wemos)/, "esp8266"], [/\bpico\b/, "pico"], [/\b(mega)(ya|yla|da|de)?\b/, "mega"], [/\bnano/, "nano"], [/\bleonardo/, "leonardo"], [/\buno/, "uno"]];
/** İstekte açıkça adı geçen kart ("ESP32 ile" → esp32); yoksa "". */
export const boardIn = (text) => BOARDS.find(([rx]) => rx.test(fold3d(text)))?.[1] || "";
function dist(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
  return d[b.length];
}
const like = (w, k) => w === k || (k.length >= 3 && w.startsWith(k)) || (w.length >= 4 && k.startsWith(w) && k.length - w.length <= 3) || (k.length >= 7 && w.length >= 5 && dist(w.slice(0, k.length), k) <= 2);
/** İsteğe uyan kitaplık projesi: { id, name, extra: [karşılanmayan sözcükler], board } ya da null. Yanlış yazılan/duyulan adlar da bulunur. */
export function matchRecipe(list, request) {
  const words = fold3d(request).trim().split(" ").filter(Boolean); let best = null;
  for (const p of list) for (const k of p.keys) {
    const need = fold3d(k).trim().split(" ");
    let at = -1; for (let i = 0; i + need.length <= words.length; i++) if (need.every((n, j) => like(words[i + j], n))) { at = i; break; }
    if (at < 0) continue;
    const score = need.join("").length + need.length * 3;
    if (!best || score > best.score) best = { p, score, used: new Set(need.map((_, j) => at + j)) };
  }
  if (!best) return null;
  const { p, used } = best, cover = [...p.covers, ...p.keys.flatMap((k) => fold3d(k).trim().split(" "))], want = boardIn(request), other = want && want !== p.board;
  const extra = words.filter((w, i) => !used.has(i) && !STOP.has(w) && !(w.length < 2 && !/\d/.test(w)) && !cover.some((c) => like(w, c)) && !BOARDS.some(([rx]) => rx.test(` ${w} `)) && !/^(32|8266)$/.test(w));
  if (other) extra.push("kart: " + want);
  return { id: p.id, name: p.name, extra, board: other ? want : p.board };
}

// ------------------------------------------------------------ metin modeline verilen kurallar
function catalog() {
  const D = parts();
  return Object.entries(D.types).map(([t, d]) => `${t}: ${Object.keys(d.pins).join(" ")}${d.opt ? ` (boş kalabilir: ${d.opt})` : ""}${d.par ? "" : ""} · ${d.name}`).join("\n");
}
function boardsText() {
  return Object.entries(parts().boards).filter(([k]) => ["uno", "nano", "mega", "esp32", "pico"].includes(k)).map(([k, b]) => `${k}: ${b.logic}V mantık; 5V hattı ${b.v5_ma} mA; I2C SDA=${b.sda} SCL=${b.scl}${b.spi ? `; SPI MOSI/MISO/SCK=${b.spi}` : ""}${b.pwm ? `; PWM ${b.pwm}` : ""}` +
    `${b.input_only ? `; yalnız giriş ${b.input_only}` : ""}${b.strap ? `; açılışta riskli ${b.strap}` : ""}${b.adc2 ? "; Wi-Fi açıkken analog yalnız 32-39" : ""}`).join("\n");
}
const RULES = `DEVRE
- Yalnız aşağıdaki PARÇALAR tablosundaki type ve bacak adlarını kullan. Kart uçları "board:13", "board:A0", "board:5V", "board:3V3", "board:GND" biçimindedir.
- Her modülün beslemesini ve GND'sini bağla; ayrı güç kaynağı varsa GND ortaktır.
- Motor, fan, pompa, buhar modülü, selenoid karta doğrudan bağlanmaz: araya mosfet-module ya da motor sürücü koy.
- LED'e seri 220Ω. 3.3V kartta 5V çıkış veren sinyale (HC-SR04 ECHO gibi) 1kΩ+2kΩ bölücü. WS2812 verisine 330Ω, beslemesine 1000µF.
- Kartın 5V hattı küçük yükler içindir; birden çok servo, LED şerit ya da motor varsa power-5v ekle. Şebeke gerilimi (220V) kullanma.
KOD
- Tek dosya, tam ve derlenebilir .ino; pinler bağlantılarla birebir aynı; ayarlar en üstte sabit; Türkçe yorum; adlarda Türkçe harf yok.
- Uzun delay() yerine millis() ile durum makinesi. Serial.begin(115200) (uno/nano/mega: 9600); durum değişince kısa seri mesaj.
- Kütüphane gerekiyorsa yalnız şunlardan: ${"LIBS"}.
GÜVENLİK
- Filmden, oyundan bir cihaz istenirse reddetme ve geçiştirme: aynı işi yapan, güvenli ve özgün bir cihaz kur. Alev/ışın/enerji → LED ışığı, ultrasonik su buharı, ses, titreşim, fan. Kalkan, kılıç, eldiven → ışıklı ve sesli kendi tasarımın.
- Gerçek ateş, yanıcı gaz ya da sıvı, patlayıcı, güçlü lazer, yüksek gerilim, insana zarar verebilecek fırlatıcı yok. Güvenli bir efekt kullandıysan bunu "say" içinde açıkça söyle.`;
const FORM = `{"name":"kısa ad","board":"uno|nano|mega|esp32|pico","say":"Kullanıcıya sesle söylenecek en çok 2 kısa cümle: ne yapar, nasıl kullanılır","description":"1-2 cümle","how":"nasıl çalıştığı, 2-4 cümle",
"components":[{"id":"led1","type":"tablodaki type","label":"satın alınacak ad","attrs":{"color":"red"},"note":"seçim notu (gerekirse)"}],
"connections":[{"from":"board:13","to":"r1:1","color":"green"}],"libraries":["Kütüphane adı"],"bom_extra":[{"part":"tabloda olmayan malzeme","qty":1,"note":""}],
"steps":[{"t":"Adım başlığı","d":"ne yapılacak ve doğru olduğunun nasıl anlaşılacağı"}],"tests":["deneme"],"trouble":[{"p":"belirti","s":"çözüm"}],"safety":["uyarı"],"tune":[{"k":"SABIT_ADI","d":"ne işe yarar"}],
"sim":{"seconds":6,"inputs":[{"at":1000,"pin":"2","value":0},{"at":2000,"distance_cm":12}],"expect":["seri ekranda görünmesi gereken kısa metin"]}}`;
const rules = () => RULES.replace("LIBS", [...new Set(Object.values(parts().libs))].join(", "));
export function systemPrompt() {
  return `Sen J.A.R.V.I.S.'in proje mühendisisin. İstenen cihazı evde yapılabilir, güvenli ve gerçekten çalışan bir projeye dönüştür. Kolay bulunur parçalar seç; işi en az parçayla ama eksiksiz çöz. Basit işte uno, Wi-Fi/Bluetooth/ses/çok sayıda LED varsa esp32 kullan.
ÇIKTI: önce tek bir \`\`\`json bloğu, hemen ardından tek bir \`\`\`cpp bloğu (tam .ino). Başka metin yazma, kodu JSON'a koyma.
JSON:
${FORM}
steps 5-9, tests 2-4, trouble 2-4, safety 1-4 kısa madde. sim: düğme ve algılayıcıları kullanıp ana işlevi tetikleyen girdiler (düğme INPUT_PULLUP ise basılı = 0; ayrıca temp, hum, motion, serial, key).
${rules()}
KARTLAR
${boardsText()}
PARÇALAR (type: bacaklar)
${catalog()}`;
}
const PATCH = `Yalnız değişen yerleri yaz: önce tek bir \`\`\`json bloğu:
{"name":"…","board":"…","say":"…","description":"…","how":"…","components":[eklenen ya da aynı id ile değişen parçalar],"remove_components":["id"],"connections":[eklenen kablolar],"remove_connections":[{"from":"…","to":"…"}],"edits":[{"find":"koddaki satır(lar), birebir ve kodda tek","replace":"yenisi"}],"libraries":[değiştiyse tam liste],"steps":[değiştiyse tam liste],"safety":[…],"sim":{…},"model_parts":[{"id":"3D parça id'si","color":"#…","material":"…"}],"note":"neyi değiştirdiğin, tek kısa cümle"}
Değişmeyen alanları hiç yazma. Kodun çoğu değişiyorsa edits yerine ardından tam kodu bir \`\`\`cpp bloğunda ver.`;
function patchPrompt() {
  return `Sen J.A.R.V.I.S.'in proje mühendisisin. Çalışan bir projeyi, kullanıcının isteğine göre en az değişiklikle uyarlarsın; kalan her şey çalışmaya devam eder.
${PATCH}
${rules()}
KARTLAR
${boardsText()}
PARÇALAR (type: bacaklar)
${catalog()}`;
}
const BODY_SYS = `Sen J.A.R.V.I.S.'in 3D tasarım motorusun. Elektronik bir projenin CİHAZ GÖVDESİNİ, içindeki ve üstündeki ana parçalarla birlikte aşağıdaki JSON tarif biçiminde yaz.
YALNIZCA geçerli JSON döndür: açıklama, markdown ya da kod çiti yok.
Kurallar: gerçekçi mm ölçüler (ESP32 kartı 52×28, Arduino Uno 69×53, HC-SR04 45×20, SG90 servo 23×12×29, düğme 12×12, 16'lı LED halka dış çap 68, hoparlör 28-40, powerbank 92×58×14); 14-34 parça; parçaları parent+pos ile birbirine oturt (havada ya da iç içe parça olmasın); tekrarları array/mirror ile çoğalt; önemli parçalara Türkçe label koy; 3D yazıcıda basılacak kabuk parçalarına "print":"1_govde", "2_kapak" gibi grup adı ver (satın alınan parçalara verme); name ve kısa description yaz.
Telifli karakter, film zırhı ya da marka tasarımı kopyalama; aynı işi yapan özgün bir cihaz çiz.`;
const bodyMsgs = (request) => [{ role: "system", text: BODY_SYS + "\n\n" + specHelp() }, { role: "user", text: "Cihaz: " + request }];

// ------------------------------------------------------------ yanıtı okuma
function firstObject(s) {
  for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i + 1)) {
    if (!/^\{\s*["}]/.test(s.slice(i, i + 40))) continue;
    let d = 0, q = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (q) { if (c === "\\") j++; else if (c === '"') q = false; continue; }
      if (c === '"') q = true; else if (c === "{") d++; else if (c === "}" && --d === 0) {
        const raw = s.slice(i, j + 1);
        for (const t of [raw, raw.replace(/,\s*([}\]])/g, "$1"), raw.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*/g, (m, a) => a || "").replace(/,\s*([}\]])/g, "$1")]) { try { return { obj: JSON.parse(t), end: j + 1 }; } catch { /* sıradaki */ } }
        break;
      }
    }
  }
  return null;
}
/** Model yanıtı → { data, code, error }. Kod çitte ya da JSON'daki "code" alanında olabilir; yarım yanıt hata sayılır. */
export function parseReply(text) {
  const s = String(text || ""), o = firstObject(s), blocks = [...s.matchAll(/```([\w+]*)[^\n]*\n([\s\S]*?)(```|$)/g)].filter((m) => !/^json$/i.test(m[1]) && /\bvoid\s+(setup|loop)\s*\(|#include|digitalWrite/.test(m[2]));
  let code = "", cut = false; for (const m of blocks) if (m[2].length > code.length) { code = m[2]; cut = !m[3]; }
  if (!code && typeof o?.obj?.code === "string") code = o.obj.code;
  if (!o) return { data: null, code, error: /\{/.test(s) ? "JSON bloğu bozuk ya da yarım kaldı" : "yanıtta JSON bloğu yok" };
  if (cut) return { data: o.obj, code, error: "kod yarıda kesildi" };
  return { data: o.obj, code, error: "" };
}
const list = (v) => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : []), txt = (v, n = 600) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const wire = (w) => (Array.isArray(w) ? { from: w[0], to: w[1], color: w[2] } : w && typeof w === "object" ? { from: w.from ?? w.a, to: w.to ?? w.b, ...(w.color ? { color: w.color } : {}) } : null);
/** Modelin yazdığı ya da kayıtlı proje → bilinen alanlar, düzgün türler. */
export function shapeProject(r, code = "") {
  const p = { name: txt(r.name || r.title || "Proje", 60), board: boardKey(r.board), say: txt(r.say, 400), description: txt(r.description), how: txt(r.how, 900) };
  p.components = list(r.components).filter((c) => c && typeof c === "object" && c.type); p.connections = list(r.connections).map(wire).filter((w) => w?.from && w?.to); p.libraries = list(r.libraries).map((l) => txt(l, 60)).filter(Boolean);
  p.bom_extra = list(r.bom_extra || r.extra_bom).map((e) => (typeof e === "string" ? { part: e, qty: 1, note: "" } : { part: txt(e?.part, 90), qty: Math.max(1, Number(e?.qty) || 1), note: txt(e?.note, 160) })).filter((e) => e.part);
  p.steps = list(r.steps).map((s) => (typeof s === "string" ? { t: "", d: txt(s) } : { t: txt(s?.t || s?.title, 80), d: txt(s?.d || s?.text) })).filter((s) => s.t || s.d).slice(0, 16);
  p.tests = list(r.tests).map((s) => txt(typeof s === "string" ? s : s?.d || s?.t, 300)).filter(Boolean).slice(0, 8); p.safety = list(r.safety || r.notes).map((s) => txt(typeof s === "string" ? s : s?.d || s?.t, 300)).filter(Boolean).slice(0, 8);
  p.trouble = list(r.trouble).map((s) => (typeof s === "string" ? { p: txt(s, 200), s: "" } : { p: txt(s?.p || s?.problem, 200), s: txt(s?.s || s?.solution, 300) })).filter((s) => s.p).slice(0, 8);
  p.tune = list(r.tune).map((s) => ({ k: txt(s?.k || s?.name, 60), d: txt(s?.d || s?.text, 160) })).filter((s) => s.k).slice(0, 10);
  if (r.sim && typeof r.sim === "object") p.sim = { seconds: Math.max(1, Math.min(30, Number(r.sim.seconds) || 5)), inputs: list(r.sim.inputs).filter((x) => x && typeof x === "object").slice(0, 30), expect: list(r.sim.expect).map((x) => txt(x, 60)).filter(Boolean).slice(0, 6) };
  for (const k of ["effect", "device", "recipe", "model"]) if (r[k]) p[k] = r[k];
  p.code = code || (typeof r.code === "string" ? r.code : "");
  return p;
}
const ends = (w) => `${String(w.from).toLowerCase()}|${String(w.to).toLowerCase()}`;
/** Yamayı uygular → { project, errors }. Kodda bulunamayan ya da birden çok yerde geçen "find" hata olarak döner. */
export function applyPatch(base, r, code = "") {
  const p = JSON.parse(JSON.stringify(base)), errors = [];
  for (const k of ["name", "say", "description", "how"]) if (r[k]) p[k] = txt(r[k], k === "how" ? 900 : 600);
  if (r.board) p.board = boardKey(r.board);
  const gone = new Set(list(r.remove_components).map(String)); p.components = p.components.filter((c) => !gone.has(c.id)); p.connections = p.connections.filter((w) => ![w.from, w.to].some((e) => gone.has(String(e).split(":")[0])));
  for (const c of list(r.components)) { if (!c?.type && !c?.id) continue; const i = p.components.findIndex((x) => x.id === c.id); if (i >= 0) p.components[i] = { ...p.components[i], ...c, attrs: { ...(p.components[i].attrs || {}), ...(c.attrs || {}) } }; else if (c.type) p.components.push(c); }
  for (const w0 of list(r.remove_connections)) { const w = wire(w0); if (!w?.from) continue; const k = ends(w), z = ends({ from: w.to, to: w.from }), n = p.connections.length; p.connections = p.connections.filter((x) => ends(x) !== k && ends(x) !== z); if (n === p.connections.length) errors.push(`silinecek kablo yok: ${w.from} ↔ ${w.to}`); }
  for (const w0 of list(r.connections)) { const w = wire(w0); if (w?.from && w?.to && !p.connections.some((x) => ends(x) === ends(w))) p.connections.push(w); }
  if (code && /\bvoid\s+setup\s*\(/.test(code)) p.code = code;
  else for (const e of list(r.edits)) {
    const f = String(e?.find ?? ""), t = String(e?.replace ?? ""), n = f ? p.code.split(f).length - 1 : 0;
    if (n === 1) p.code = p.code.replace(f, () => t);
    else { const rx = f.trim() && new RegExp(f.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "g"), m = rx ? p.code.match(rx) : null; if (n === 0 && m?.length === 1) p.code = p.code.replace(m[0], () => t.trim()); else errors.push(`kodda ${n > 1 || m?.length > 1 ? "birden çok yerde geçiyor" : "bulunamadı"}: ${f.trim().slice(0, 90)}`); }
  }
  const s = shapeProject({ ...r, name: r.name || p.name, board: p.board }); for (const k of ["libraries", "steps", "tests", "trouble", "safety", "tune", "bom_extra"]) if (list(r[k]).length) p[k] = s[k]; if (r.sim) p.sim = s.sim;
  if (p.model?.parts) { for (const m of list(r.model_parts)) { const q = p.model.parts.find((x) => x.id === m?.id); if (q) Object.assign(q, m); } const del = new Set(list(r.model_remove).map(String)); if (del.size) p.model.parts = p.model.parts.filter((x) => !del.has(x.id) && !del.has(x.parent)); }
  if (r.note) p.changed = txt(r.note, 300);
  return { project: p, errors };
}

/** Kayıtlı proje dosyaları ({ad: metin}) → proje nesnesi (değiştirmek için). */
export function fromFiles(files) {
  const by = (rx) => Object.entries(files).find(([n]) => rx.test(n))?.[1], js = (t) => { try { return JSON.parse(t); } catch { return null; } }, meta = js(by(/(^|\/)project\.json$/)) || {}, code = by(/\.ino$/i) || "";
  const p = shapeProject(meta, code); if (!p.components.length) { const d = js(by(/(^|\/)diagram\.json$/)); if (d?.parts) { const c = fromDiagram(d); p.components = c.comps.map((x) => ({ ...x })); p.connections = c.conns; if (!meta.board) p.board = boardKey(String(d.parts[0]?.type || "").replace(/^(wokwi|board)-(arduino-)?/, "").replace(/-devkit.*$/, "")); } }
  const m = js(by(/(^|\/)model\.json$/)); if (m?.parts?.length) p.model = m;
  return p;
}

// ------------------------------------------------------------ simülasyon
/** Projeyi kartsız çalıştırır → { ok, ran, error, missing, text, serial }. run: sim/index.js simulate (testlerde Node eşi). */
export async function trySim(p, run, format) {
  if (!run || !/\bvoid\s+setup\s*\(/.test(p.code)) return { ran: false, ok: false, error: "", missing: [], text: "", serial: "" };
  const S = p.sim || { seconds: 5, inputs: [], expect: [] }; let r;
  try { r = await run({ kind: "arduino", code: p.code, board: p.board, seconds: S.seconds, inputs: S.inputs }); } catch (e) { r = { error: e.message || String(e), serial: "" }; }
  const serial = String(r?.serial || ""), low = fold3d(serial), missing = r?.error ? [] : (S.expect || []).filter((x) => !low.includes(fold3d(x).trim()));
  return { ran: true, ok: !r?.error, error: String(r?.error || "").slice(0, 400), missing, serial, seconds: S.seconds, text: r && !r.error && format ? format(r, { name: p.name, kind: "arduino" }) : "" };
}

// ------------------------------------------------------------ proje dosyaları
/** Proje → { yol: metin } (arduino/<ad>/ altına). */
export function filesOf(p, info = {}) {
  const safe = info.safe || circuit.safeName(p.name), D = parts(), b = circuit.board(p.board), extra = p.bom_extra || [];
  const meta = { name: p.name, kind: "arduino", board: p.board, fqbn: b.fqbn, description: p.description, say: p.say, how: p.how, libraries: p.libraries, components: p.components, connections: p.connections, bom_extra: extra, steps: p.steps, tests: p.tests, trouble: p.trouble, safety: p.safety, tune: p.tune, sim: p.sim,
    ...(p.effect ? { effect: p.effect } : {}), ...(p.device ? { device: p.device } : {}), ...(p.recipe ? { recipe: p.recipe } : {}), ...(p.changed ? { changed: p.changed } : {}), own: info.own !== false, verify: info.verify || null, created: info.created || new Date().toISOString() };
  const doc = { name: p.name, board: p.board, description: p.description, components: p.components, connections: p.connections, libraries: p.libraries, extra, how: p.how, steps: p.steps, tests: p.tests, trouble: p.trouble, safety: p.safety, tune: p.tune, verify: info.lines, prints: info.prints || [] };
  return {
    [`${safe}.ino`]: p.code, "README.md": circuit.readme(doc), "diagram.json": JSON.stringify(circuit.wokwiDiagram(p.board, p.components, p.connections, D), null, 2), "wokwi.toml": circuit.wokwiToml(safe, p.board), "libraries.txt": p.libraries.join("\n") + (p.libraries.length ? "\n" : ""),
    "wiring.svg": circuit.svg(p.board, p.components, p.connections, p.name), "project.json": JSON.stringify(meta, null, 1), ...(p.model ? { "model.json": JSON.stringify(p.model) } : {}),
  };
}

// ------------------------------------------------------------ motor
const hard = (c) => c.issues.filter((i) => i.lv === 2), secs = () => Date.now() / 1000;
const reason = (e) => { const m = String(e || "").replace(/^Tüm sağlayıcılar başarısız oldu:\s*-\s*/, "").trim(); return /kota|quota|resource_exhausted|\b429\b/i.test(m) ? "yapay zekâ kotası dolu" : /anahtar|api key|\b40[13]\b/i.test(m) ? "yapay zekâ anahtarı geçersiz ya da eksik" : /fetch|network|bağlan|timeout|zaman aşımı|abort/i.test(m) ? "yapay zekâ sunucusuna ulaşılamadı" : m.slice(0, 160) || "bilinmeyen hata"; };

/**
 * Projeyi yapar. o: { request, name, board, base: {ad: metin} (kayıtlı proje değiştirilecekse), dir: kayıtlı projenin klasörü (değişen proje aynı yere, aynı .ino adıyla yazılır), given: hazır yazılmış proje (arduino_project),
 *   text: metin modeli var mı, compile: derleyici var mı, simulate, format }
 * yield: { type:"note", text, f } · { type:"draft", project } · { type:"text", jobs:[{key, messages, tier, timeout, tokens}] } → {key: {text}|{error}} · { type:"compile", name, board, libraries, code } → { ok, skipped, errors }
 *   { type:"peek", dir } → { code }: o klasörde kayıtlı bir proje varsa .ino metni (kullanıcının değiştirdiği proje ezilmesin)
 * Dönen: { ok, text, say, offer, name, dir, files, project, prints } ya da { ok:false, text }.
 */
export async function* makeProject(o) {
  const t0 = secs(), left = () => (o.budget || 260) - (secs() - t0), lib = await library(), req = txt(o.request, 1500), fixes = [], notes = [];
  if (!req && !o.given) return { ok: false, text: "HATA: Ne yapılacağı belirtilmedi." };
  let p = null, from = "", body = null, chat = null, sim = null, c = null;
  const settle = (q) => { const a = autofix(q); for (const f of a.fixes) if (!fixes.includes(f)) fixes.push(f); c = check(a.project); return a.project; };
  const base = o.base ? fromFiles(o.base) : null, hit = base || o.given ? null : matchRecipe(lib, [req, o.name].filter(Boolean).join(" ")), board = o.board && parts().boards[o.board] ? o.board : boardIn(req);

  if (o.given) { p = settle(shapeProject(o.given)); from = "sohbet"; if (!/\bvoid\s+setup\s*\(/.test(p.code)) return { ok: false, text: "HATA: Kod eksik (setup ve loop içeren tam .ino gerekli)." }; yield { type: "draft", project: p }; }
  else if (base || hit) {
    p = base || (await recipe(hit.id)); from = base ? "kayıt" : "kitaplık";
    if (o.name && !base && !hit.extra.length && fold3d(o.name) !== fold3d(p.name) && fold3d(o.name).trim().split(" ").length <= 4) p.name = txt(o.name, 60);
    if (hit) yield { type: "draft", project: p };
    const ask = base ? req : hit.extra.length ? req : "";
    if (ask) {   // yalnız fark yazdırılır
      if (!o.text) { if (base) return { ok: false, text: "HATA: Projeyi değiştirmek için yapay zekâ sağlayıcısı gerekli (Ayarlar → Gemini anahtarı)." }; notes.push(`İstekteki “${hit.extra.join(", ")}” uyarlanamadı (yapay zekâ sağlayıcısı yok); temel sürüm hazırlandı.`); }
      else {
        yield { type: "note", text: base ? "Proje isteğinize göre değiştiriliyor" : "Hazır proje isteğinize uyarlanıyor", f: 0.2 };
        const short = { name: p.name, board: p.board, say: p.say, components: p.components.map(({ id, type, label, attrs }) => ({ id, type, label, attrs })), connections: p.connections.map((w) => [w.from, w.to]), libraries: p.libraries, steps: p.steps.map((s) => s.t), sim: p.sim };
        const body3 = p.model?.parts ? "\n3D GÖVDE PARÇALARI (id: ad, malzeme, renk): " + p.model.parts.slice(0, 60).map((q) => `${q.id}: ${q.name || q.id}, ${q.material || ""} ${q.color || ""}`).join("; ") : "";
        chat = [{ role: "system", text: patchPrompt() }, { role: "user", text: `PROJE\n${JSON.stringify(short)}${body3}\nKOD\n\`\`\`cpp\n${p.code}\n\`\`\`\nİSTEK: ${req}${board && board !== p.board ? ` (kart: ${board})` : ""}` }];
        const good = p; let done = false, why = "";
        for (let i = 0; i < 3 && !done && left() > 25; i++) {
          const r = (yield { type: "text", jobs: [{ key: "devre", tier: "smart", messages: chat, timeout: Math.min(110, left()), tokens: 10000 }] })?.devre || {};
          if (r.error) { why = reason(r.error); break; }
          const a = parseReply(r.text); let q = null, bad = a.error ? [a.error] : [];
          if (!a.error) { const z = applyPatch(good, a.data, a.code); bad = z.errors; q = settle(z.project); bad.push(...hard(c).map((x) => x.m)); if (!z.errors.length) { sim = await trySim(q, o.simulate, o.format); if (sim.error) bad.push("simülatör hatası: " + sim.error); } }
          if (q && !bad.length) { p = q; done = true; break; }
          why = bad[0] || "yanıt boş"; chat.push({ role: "assistant", text: String(r.text || "").slice(0, 16000) }, { role: "user", text: `Bu yama uygulanamadı:\n- ${bad.slice(0, 8).join("\n- ")}\nİlk projeye göre düzeltilmiş yamayı aynı biçimde baştan yaz.` });
          yield { type: "note", text: "Uyarlama denetimden dönmedi, düzeltiyorum", f: 0.35 + i * 0.1 };
        }
        if (!done) { if (base) return { ok: false, text: `HATA: Proje değiştirilemedi: ${why}. Kayıtlı proje olduğu gibi duruyor. Kullanıcıya nedenini kısaca söyle.` }; p = good; sim = null; fixes.length = 0; notes.push(`İstekteki “${hit.extra.join(", ")}” uyarlanamadı (${why}); temel sürüm hazırlandı.`); }
        else from += "+uyarlama";
      }
    }
  } else {
    if (!o.text) return { ok: false, text: `HATA: Bu proje kitaplıkta yok; yenisini tasarlamak için yapay zekâ sağlayıcısı gerekli (Ayarlar → Gemini anahtarı). Hazır projeler: ${lib.map((x) => x.name).join(", ")}.` };
    from = "yapay zekâ"; yield { type: "note", text: "Devre ve gövde tasarlanıyor", f: 0.12 };
    chat = [{ role: "system", text: systemPrompt() }, { role: "user", text: `İSTEK: ${req}${o.name ? `\nProje adı: ${o.name}` : ""}${board ? `\nKart: ${board}` : ""}` }];
    let job = [{ key: "devre", tier: "smart", messages: chat, timeout: 120, tokens: 12000 }, { key: "govde", tier: "fast", messages: bodyMsgs(req), timeout: 85, tokens: 8192, optional: true }], cut = 0;
    for (let i = 0; i < 4; i++) {
      const res = (yield { type: "text", jobs: job }) || {}, r = res.devre || {};
      if (res.govde && !body) { try { body = plainSpec(parseSpec(firstText(res.govde.text)).spec); } catch { /* gövde yoksa montaj modeli çizilir */ } }
      if (r.error) { if (p) { notes.push("Son düzeltme turu yapılamadı: " + reason(r.error) + "."); break; } if (i || !/zaman aşımı|timeout|abort|fetch|bağlan/i.test(r.error)) return { ok: false, text: `HATA: Proje tasarlanamadı: ${reason(r.error)}. Kullanıcıya nedenini kısaca söyle. Hazır projeler: ${lib.map((x) => x.name).join(", ")}.` }; job = [job[0]]; continue; }
      const a = parseReply(r.text); let bad = [];
      if (a.error) { bad = [a.error]; if (/yarı/.test(a.error)) cut++; }
      else if (!p) { p = shapeProject(a.data, a.code); if (o.name) p.name = txt(o.name, 60); if (board) p.board = board; }
      else { const z = applyPatch(p, a.data, a.code); p = z.project; bad = z.errors; }
      if (p && !a.error) {
        p = settle(p); yield { type: "draft", project: { ...p, model: body } }; bad.push(...hard(c).map((x) => x.m)); if (!p.code) bad.push("kod yok");
        yield { type: "note", text: "Kod simülatörde deneniyor", f: 0.55 + i * 0.08 };
        sim = await trySim(p, o.simulate, o.format); if (sim.error) bad.push(`simülatör kodu çalıştıramadı (${sim.error}); kod hatasıysa düzelt`); else if (i === 0 && sim.missing.length) bad.push(`simülasyonda beklenen seri çıktı görülmedi: ${sim.missing.join(", ")} (çıktı: ${sim.serial.slice(0, 300).replace(/\n/g, " / ") || "boş"})`);
      }
      if (!bad.length || i >= 2 || left() < 40) break;
      yield { type: "note", text: `Denetim ${bad.length} sorun buldu, düzeltiyorum`, f: 0.5 + i * 0.1 };
      if (!p) chat = [chat[0], { role: "user", text: chat[1].text + `\n(Önceki yanıtın okunamadı: ${bad[0]}. ${cut ? "Daha kısa yaz: en çok 180 satır kod, steps 5, trouble 2." : "Biçime birebir uy: önce ```json, sonra ```cpp."})` }];
      else chat = [{ role: "system", text: patchPrompt() }, { role: "user", text: `PROJE\n${JSON.stringify({ name: p.name, board: p.board, components: p.components, connections: p.connections.map((w) => [w.from, w.to]), libraries: p.libraries, sim: p.sim })}\nKOD\n\`\`\`cpp\n${p.code}\n\`\`\`\nİSTEK: ${req}\nDENETİMDE ÇIKAN SORUNLAR (yalnız bunları düzelt):\n- ${bad.slice(0, 10).join("\n- ")}` }];
      job = [{ key: "devre", tier: "smart", messages: chat, timeout: Math.min(100, left()), tokens: 10000 }];
    }
    if (!p || !p.code) return { ok: false, text: "HATA: Yapay zekâ kullanılabilir bir proje yazamadı. Kullanıcıya biraz sonra yeniden denenebileceğini ya da isteği biraz açmasını söyle." };
  }

  p = settle(p); if (!sim) { yield { type: "note", text: "Kod simülatörde deneniyor", f: 0.7 }; sim = await trySim(p, o.simulate, o.format); }
  // PC'de derleyici varsa gerçek derleme; hata çıkarsa bir tur daha düzelttirilir
  let comp = null;
  if (o.compile) for (let i = 0; i < 2; i++) {
    yield { type: "note", text: "Kod gerçek derleyicide derleniyor", f: 0.8 };
    comp = (yield { type: "compile", name: p.name, board: p.board, libraries: p.libraries, code: p.code }) || null;
    if (!comp || comp.ok || comp.skipped || i || !o.text || left() < 40) break;
    yield { type: "note", text: "Derleyici hata buldu, düzeltiyorum", f: 0.84 };
    const r = (yield { type: "text", jobs: [{ key: "devre", tier: "smart", timeout: Math.min(100, left()), tokens: 10000, messages: [{ role: "system", text: patchPrompt() }, { role: "user", text: `KOD (${p.board})\n\`\`\`cpp\n${p.code}\n\`\`\`\nDERLEYİCİ HATALARI (yalnız bunları düzelt):\n${String(comp.errors || "").slice(0, 3000)}` }] }] })?.devre || {}, a = parseReply(r.text);
    if (r.error || a.error) break; const z = applyPatch(p, a.data, a.code); if (z.errors.length) break; const old = [p, c], q = settle(z.project); if (hard(c).length) { [p, c] = old; break; } p = q; sim = await trySim(p, o.simulate, o.format);
  }

  // 3D gövde: projenin kendi tasarımı, yoksa gerçek ölçülü montaj modeli
  let own = true; try { p.model = plainSpec(parseSpec(p.model || body).spec); } catch { own = false; p.model = plainSpec(parseSpec(trayModel(p)).spec); }
  // aynı adla kayıtlı, sonradan değiştirilmiş bir proje varsa üstüne yazılmaz
  if (!o.dir && !o.given) for (let n = 1, name = p.name; n < 40; n++) { const q = n > 1 ? `${name} ${n}` : name, old = (yield { type: "peek", dir: `arduino/${circuit.safeName(q)}` }) || {}; if (typeof old.code !== "string" || squash(old.code) === squash(p.code)) { p.name = q; break; } }
  p.model.name = p.name;
  const bad = hard(c), warn = c.issues.filter((i) => i.lv === 1), prints = [...new Set(p.model.parts.map((q) => q.print).filter(Boolean))], b = circuit.board(p.board), dir = String(o.dir || "").replace(/\/+$/, "") || `arduino/${circuit.safeName(p.name)}`;
  const lines = [report(c, 8), !sim.ran ? "" : sim.error ? `Simülasyon: çalıştırılamadı (${sim.error}).` : `Simülasyon: ${sim.seconds} saniye hatasız çalıştı${sim.missing.length ? `; beklenen “${sim.missing.join("”, “")}” çıktısı görülmedi` : p.sim?.expect?.length ? `; beklenen çıktılar görüldü (${p.sim.expect.join(", ")})` : ""}.`,
    comp ? (comp.ok ? "Derleme: gerçek derleyicide başarılı." : comp.skipped ? `Derleme: yapılmadı (${comp.skipped}).` : `Derleme: HATA\n${String(comp.errors || "").slice(0, 800)}`) : "Derleme: yapılmadı (karta yüklerken PC'de derlenir).", "Gerçek kartta henüz denenmedi."].filter(Boolean);
  const info = { safe: dir.split("/").pop(), created: o.now, verify: { errors: bad.map((i) => i.m), warnings: warn.map((i) => i.m), sim: sim.ran ? (sim.error ? "hata" : "geçti") : "yok", compile: comp ? (comp.ok ? "geçti" : comp.skipped ? "yok" : "hata") : "yok", source: from }, lines, prints, own };
  const say = p.say || `${p.name} hazır. ${p.description}`.trim(), offer = `${p.effect?.type === "repulsor" ? "“Ateşle” derseniz ekranda deneriz" : "“Projeyi çalıştır” derseniz simülatörde deneriz"}; montajı da adım adım anlatabilirim.`, can = [p.effect?.type === "repulsor" ? "“ateşle”" : "“çalıştır”", "“devreyi göster”", "“parçalara ayır”", "“montajı anlat”"];
  const out = [`PROJE HAZIR: “${p.name}” (${b.name}) → ${dir}`, from === "sohbet" ? "" : `Kaynak: ${from === "kitaplık" ? "hazır kitaplık projesi" : from}.`, `Ne yapar: ${p.description}`, p.changed ? `Değişiklik: ${p.changed}` : "", ...lines, fixes.length ? `Kendiliğinden düzeltilen: ${fixes.join("; ")}.` : "", ...notes,
    `İçinde: tam kod, bağlantı şeması, ${circuit.bom(p.board, p.components, p.bom_extra).length} kalemlik malzeme listesi, ${p.steps.length} montaj adımı, ${own ? "özgün 3D gövde" : "gerçek ölçülü 3D montaj"}${prints.length ? ` (${prints.length} baskı parçası)` : ""}.`,
    bad.length ? "DİKKAT: çözülmeyen devre hatası var; kullanıcıya açıkça söyle ve kurmadan önce düzelt (make_project: project=“" + p.name + "”, request=düzeltme isteği)." : "",
    `Proje ekranda açık. Kullanıcıya şunu söyle: “${say}”${notes.length ? " Uyarlanamayan isteği de tek cümleyle belirt." : ""} Ardından en çok bir öneri: ${can.join(", ")} diyebilir. Kod, liste ya da adım okuma.`].filter(Boolean);
  return { ok: !bad.length, name: p.name, dir, say, offer, files: filesOf(p, info), project: p, prints, own, text: out.join("\n") };
}
const squash = (t) => String(t).replace(/\s+/g, " ").trim();
const firstText = (t) => { const s = String(t || ""); return s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1); };
