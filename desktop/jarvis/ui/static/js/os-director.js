// Otomatik panel yönetmeni: Jarvis çalışırken gereken pencereleri kendisi açar, günceller, iş bitince toplar.
//  - Göreve bağlı: araç çağrısının gerçek verisi (arama sonuçları, program çıktısı, derleme, dosyalar, bağlantılar, hava…)
//  - Yanıttaki tablo ve listeler de kendiliğinden panel olur
//  - Boşta: açık projenin parçaları ve bağlantıları, PC ölçümleri, son işler sırayla gösterilir
// Hiçbir değer uydurulmaz: veri yoksa panel açılmaz. startPanels/endPanels/textPanels/idlePanels saf işlevlerdir (Node testleri).

import { projectFromArgs, looseArray, langOf, base } from "./os-projects.js";

// ------------------------------------------------------------- araç adları
const LABEL = {
  read_file: "DOSYA OKUMA", write_file: "DOSYA YAZMA", save_file: "DOSYA YAZMA", edit_file: "DOSYA DÜZENLEME", list_dir: "KLASÖR", list_files: "KLASÖR", search_files: "DOSYA ARAMA", delete_path: "SİLME", move_path: "TAŞIMA", open_path: "DOSYA AÇMA",
  run_command: "TERMİNAL", create_project: "YENİ PROJE", run_code: "KOD ÇALIŞTIRMA", run_javascript: "KOD ÇALIŞTIRMA", open_in_vscode: "VS CODE", install_package: "PAKET KURULUMU", git: "GIT",
  make_project: "PROJE YAPIMI", project_file: "ATÖLYE", arduino_project: "DEVRE PROJESİ", arduino_compile: "DERLEME", arduino_boards: "BAĞLI KARTLAR", arduino_upload: "KARTA YÜKLEME", arduino_library: "KÜTÜPHANE", arduino_setup: "ARDUINO KURULUMU", serial_read: "SERİ PORT", serial_write: "SERİ PORT", micropython_run: "MICROPYTHON", simulate_project: "SİMÜLASYON", simulate_circuit: "SİMÜLASYON",
  browser_open: "TARAYICI", browser_snapshot: "SAYFA İNCELEME", browser_click: "TIKLAMA", browser_type: "FORM DOLDURMA", browser_read: "SAYFA OKUMA", browser_screenshot: "SAYFA GÖRÜNTÜSÜ", web_agent_start: "WEB AJANI", web_agent_control: "WEB AJANI",
  game_start: "OYUN", game_control: "OYUN", game_look: "OYUN EKRANI", game_input: "OYUN",
  find_places: "YAKIN YERLER", show_map: "HARİTA", get_directions: "YOL TARİFİ", start_navigation: "NAVİGASYON", where_am_i: "KONUM", web_search: "WEB ARAMASI", fetch_url: "SAYFA OKUMA", read_url: "SAYFA OKUMA", weather: "HAVA DURUMU",
  camera_snapshot: "KAMERA", pi_camera: "PI KAMERASI", ad_create: "REKLAM FİLMİ", design_3d: "3D TASARIM", make_3d_model: "3D TASARIM", open_3d: "3D GÖRÜNTÜLEME",
  show_panel: "PANEL", show_media: "GÖRSEL", close_panel: "PANEL KAPATMA", os_control: "EKRAN KONTROLÜ", load_tools: "ARAÇ YÜKLEME", show_plan: "GÖREV PLANI", update_plan: "GÖREV PLANI", delegate_task: "GÖREV", pc_task: "PC GÖREVİ",
  pi_configure: "PI AYARI", pi_discover: "PI ARAMA", pi_run: "PI TERMİNALİ", pi_write_file: "PI DOSYASI", pi_python: "PI PYTHON", pi_gpio: "PI PİNLERİ", pi_status: "PI DURUMU", chemistry: "KİMYA", physics_sim: "FİZİK",
  system_volume: "SES DÜZEYİ", system_brightness: "PARLAKLIK", system_media: "MÜZİK", system_power: "GÜÇ", system_display: "EKRAN", system_network: "AĞ", system_health: "BİLGİSAYAR SAĞLIĞI", clipboard_get: "PANO", clipboard_set: "PANO", system_info: "SİSTEM DURUMU", open_settings: "AYARLAR", set_reminder: "HATIRLATICI", current_time: "SAAT",
  upgrade_self: "KENDİNİ GELİŞTİRME", upgrade_list: "UZANTILAR", upgrade_manage: "UZANTILAR", look: "EKRANA BAKMA", find_elements: "EKRAN ÖĞESİ", read_screen_text: "EKRAN OKUMA", act: "PC EYLEMİ", press_keys: "KLAVYE", keyboard: "KLAVYE", type_text: "YAZMA", save_screenshot: "EKRAN GÖRÜNTÜSÜ", screen_annotate: "EKRANA İŞARET", screen_caption: "EKRANA YAZI", screen_clear: "EKRAN TEMİZLEME",
  open_app: "UYGULAMA AÇMA", close_app: "UYGULAMA KAPATMA", list_windows: "AÇIK PENCERELER", window_action: "PENCERE", arrange_windows: "PENCERE DÜZENİ", click_text: "TIKLAMA", screen_record: "EKRAN KAYDI", file_tasks: "DOSYALAR", undo_last: "GERİ ALMA", pc_command: "BİLGİSAYAR", app_manager: "UYGULAMALAR", open_url: "SİTE AÇMA", installed_apps: "UYGULAMALAR", remember: "HAFIZAYA YAZMA", recall: "HAFIZA", forget: "HAFIZADAN SİLME", conversation_search: "ESKİ KONUŞMALAR", home_profile: "EV BİLGİLERİ",
  live_control: "CANLI MOD", jarvis_settings: "JARVIS AYARLARI", background_tasks: "ARKA PLAN İŞLERİ", voice_control: "SES AYARI", transfer_to_pc: "PC'YE AKTARMA", transfer_to_phone: "TELEFONA AKTARMA",
};
/** Aracın ekranda görünen Türkçe adı ("web_search" → "WEB ARAMASI"). */
export const toolLabel = (n) => LABEL[n] || String(n || "ARAÇ").replace(/^ext_/, "").replace(/_/g, " ").toLocaleUpperCase("tr").slice(0, 24);

// ------------------------------------------------------- araç çıktısı okuma
const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const up = (s) => String(s ?? "").toLocaleUpperCase("tr");
const num = (s) => { const v = parseFloat(String(s).replace(",", ".")); return Number.isFinite(v) ? v : null; };
const host = (u) => { try { return new URL(String(u).trim()).hostname.replace(/^www\./, ""); } catch { return ""; } };
const LANG = { py: "py", ino: "cpp", cpp: "cpp", c: "c", h: "c", js: "js", mjs: "js", ts: "js", html: "html", css: "css", sh: "sh", json: "json", md: "md" };
const langCode = (n) => LANG[(String(n).match(/\.([a-z0-9]+)$/i)?.[1] || "").toLowerCase()] || "";
const plain = (s) => String(s || "").replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^#+\s*/, "").trim();
const bytes = (n) => (n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB");

export function parseSearch(t) {
  const out = [];
  for (const b of String(t || "").split(/\n{2,}/)) { const [h, u = "", ...s] = b.split("\n"), m = /^\s*\d+[.)]\s+(.+)/.exec(h); if (m && /^https?:/.test(u.trim())) out.push({ label: clip(plain(m[1]), 110), value: host(u), note: clip(s.join(" "), 150) }); }
  return out;
}
/** "Şehir: 12°C (hissedilen 10°C), açık, nem %40, rüzgar 12 km/s" + günlük satırlar. */
export function parseWeather(t) {
  const [first = "", ...rest] = String(t || "").split("\n"), m = /^(.*?):\s*(-?[\d.,]+)\s*°C(?:\s*\(hissedilen\s*(-?[\d.,]+)°C\))?,?\s*(.*)$/.exec(first); if (!m) return null;
  const wet = /nem\s*%\s*([\d.,]+)/.exec(first), wind = /rüzg[aâ]r\s*([\d.,]+)/.exec(first), days = [];
  for (const l of rest) { const d = /^(\d{4})-(\d\d)-(\d\d):\s*(-?[\d.,]+)\s*(?:–|…|-|\.\.\.)\s*(-?[\d.,]+)\s*°C(?:,\s*([^,]*))?(?:.*?yağış[^%]*%\s*([\d.,]+))?/.exec(l); if (d) days.push({ day: new Date(+d[1], d[2] - 1, +d[3]).toLocaleDateString("tr-TR", { weekday: "short", day: "2-digit" }), lo: num(d[4]), hi: num(d[5]), desc: d[6] || "", rain: d[7] ? num(d[7]) : null }); }
  return { place: m[1].trim(), t: num(m[2]), feels: num(m[3]), desc: clip(m[4].replace(/,?\s*nem.*$/, ""), 40), humidity: wet ? num(wet[1]) : null, wind: wind ? num(wind[1]) : null, days };
}
/** Program/komut çıktısı: çıkış kodu + çıktı + hata. */
export function parseRun(t) {
  const s = String(t || ""), code = /çıkış kodu:\s*(-?\d+)/.exec(s), part = (re) => { const m = re.exec(s); return m ? m[1].replace(/\s+$/, "") : ""; };
  return { code: code ? +code[1] : null, out: part(/--- (?:çıktı|stdout) ---\n([\s\S]*?)(?=\n--- (?:hata|stderr) ---|$)/), err: part(/--- (?:hata|stderr) ---\n([\s\S]*)$/), raw: s };
}
/** Derleme sonucu: program belleği ve değişken belleği yüzdeleri. */
export function parseCompile(t) {
  const s = String(t || ""), f = /(?:Sketch uses|kullan\w*)\s+([\d.,]+)\s+(?:bytes|bayt)\s*\(?%?(\d+)%?\)?[^\n]*?(?:Maximum is|en fazla|Maksimum)\s+([\d.,]+)/i.exec(s), r = /Global variables use\s+([\d.,]+)\s+bytes\s*\((\d+)%\)([^\n]*)/i.exec(s);
  return { ok: !/HATA/.test(s) && /BAŞARILI/.test(s), flash: f && { pct: +f[2], used: f[1], max: f[3] }, ram: r && { pct: +r[2], used: r[1], max: /Maximum is\s+([\d.,]+\d)/i.exec(r[3])?.[1] || "" }, errors: s.split("\n").filter((l) => /:\d+:\d+:\s*(fatal )?error:/.test(l)) };
}
/** Seri port satırlarındaki sayılar → seriler ("Mesafe: 12 cm" → Mesafe). */
export function parseSerial(t) {
  const lines = String(t || "").split(/\r?\n/).filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim())), S = new Map();
  for (const l of lines) { let hit = false; l.replace(/([A-Za-zÇĞİÖŞÜçğıöşü_][A-Za-zÇĞİÖŞÜçğıöşü_ ]{0,18}?)\s*[:=]\s*(-?\d+(?:[.,]\d+)?)/g, (_, k, v) => { hit = true; const n = k.trim(); if (S.size < 4 || S.has(n)) S.set(n, [...(S.get(n) || []), num(v)]); return ""; }); if (!hit) { const m = /^\s*(-?\d+(?:[.,]\d+)?)\b/.exec(l); if (m) S.set("Değer", [...(S.get("Değer") || []), num(m[1])]); } }
  return { lines, series: [...S].filter(([, v]) => v.length >= 3).map(([name, v]) => ({ name, values: v.slice(-60) })) };
}
/** Sistem durumu satırları → göstergeler + en çok bellek kullananlar. */
export function parseSystem(t) {
  const s = String(t || ""), items = [], add = (label, re, o = {}) => { const m = re.exec(s); if (m) items.push({ label, value: m[1].replace(".", ",") + (o.unit ? "" : ""), max: o.max, unit: o.unit, note: clip(m[2] || "", 60) }); };
  add("İşlemci", /CPU:\s*%([\d.]+)\s*(?:\(([^)]*)\))?/, { max: 100, unit: "%" }); add("Bellek", /RAM:\s*%([\d.]+)\s*(?:\(([^)]*)\))?/, { max: 100, unit: "%" }); add("Disk", /Disk:\s*%([\d.]+)[^(\n]*(?:\(([^)]*)\))?/, { max: 100, unit: "%" }); add("Pil", /Pil:\s*%([\d.]+)\s*(?:\(([^)]*)\))?/, { max: 100, unit: "%" });
  const upT = /Açık kalma:\s*(.+)/.exec(s), net = /Wi-Fi:\s*(.+)/.exec(s); if (upT) items.push({ label: "Açık kalma", value: clip(upT[1], 24) }); if (net) items.push({ label: "Wi-Fi", value: clip(net[1], 24) });
  const top = (/En çok RAM kullananlar:\s*(.+)/.exec(s)?.[1] || "").split(/,\s*/).map((x) => /^(.+?)\s*%([\d.]+)$/.exec(x.trim())).filter(Boolean).map((m) => [m[1], num(m[2])]);
  return { items, top };
}
/** Raspberry Pi durumu: hem komut çıktısı hem ajanın JSON'u. */
export function parsePi(t) {
  const s = String(t || ""), items = [], temp = /(?:temp(?:erature)?['"]?\s*[=:]\s*['"]?)(-?[\d.]+)/i.exec(s), mem = /Mem:\s+(\S+)\s+(\S+)/.exec(s), disk = /(\d+)%\s+\/\s*$/m.exec(s), load = /load average:\s*([\d.,]+)/.exec(s), nm = /host(?:name)?['"]?\s*[:=]\s*['"]?([\w.-]+)/i.exec(s), model = /model['"]?\s*[:=]\s*['"]([^'"]+)/i.exec(s);
  if (temp) items.push({ label: "Sıcaklık", value: temp[1], max: 85, unit: "°C" }); if (load) items.push({ label: "Yük", value: load[1].replace(/,$/, "") }); if (mem) items.push({ label: "Bellek", value: mem[2], note: "toplam " + mem[1] }); if (disk) items.push({ label: "Disk", value: disk[1], max: 100, unit: "%" }); if (model) items.push({ label: "Model", value: clip(model[1], 30) });
  return { name: nm?.[1] || "", items };
}
function parseDir(t) {
  const [root = "", ...l] = String(t || "").split("\n"); if (/^📄/.test(root)) { l.unshift(root); }
  const items = l.map((x) => { const m = /^(\s*)(?:📄\s*)?(.+?)(?:\s+\((\d+)\s*(?:B|krk)\))?\s*$/.exec(x); return m && m[2] ? { label: m[1].replace(/ {2}/g, "") + m[2], value: m[3] ? bytes(+m[3]) : m[2].endsWith("/") ? "klasör" : "" } : null; }).filter(Boolean);
  return { root: /^📄/.test(root) ? "Projeler" : root, items };
}
function parsePlaces(t) {
  const out = []; let cur = null;
  for (const l of String(t || "").split("\n")) { const m = /^(\d+)\.\s+(.+?)(?:\s+—\s+(.+))?$/.exec(l); if (m) { const bits = (m[3] || "").split(" · "), km = bits.find((b) => /\bkm$|\bm$/.test(b)) || ""; cur = { label: clip(m[2], 80), value: km, note: bits.filter((b) => b !== km).join(" · ") }; out.push(cur); } else if (cur && /^\s{2,}\S/.test(l) && !/https?:/.test(l)) cur.note = clip([cur.note, l.trim()].filter(Boolean).join(" · "), 150); }
  return out;
}

// ----------------------------------------------- panel tarifleri (saf işlevler)
/** dup: model aynı veriyi kendi paneliyle gösterirse kapanır · work: işin kendisi (ana ekranda kalır). */
const P = (id, kind, title, o) => ({ id, kind, title, ...o });
const outPanel = (r, title, lang = "sh") => { const bad = r.code != null && r.code !== 0, text = [r.out, r.err && (r.out ? "\n" : "") + r.err].filter(Boolean).join("\n"); return text.trim() ? [P("cikti", "code", (bad ? "HATA · " : "ÇIKTI · ") + title, { lang, text: text.slice(-3600), note: r.code == null ? "" : "çıkış kodu " + r.code, work: true, bad })] : []; };
/** Devre projesinin bağlantıları: "Kart:9 → Servo" biçiminde kısa tablo. */
export function wiringRows(prj) {
  const L = prj?.circuit?.layout; if (!L) return []; const nm = (id) => L.items.find((x) => x.id === id)?.name || id, bid = L.items[0]?.id;
  return L.wires.map((w) => { const [ap, an] = w.from.split(":"), [bp, bn] = w.to.split(":"); return ap === bid ? [an, nm(bp), bn] : bp === bid ? [bn, nm(ap), an] : [nm(ap) + " " + an, nm(bp), bn]; });
}
export const bomRows = (prj) => (prj?.bom || []).map((b) => [clip(b.part, 60), String(b.qty ?? 1), clip(b.note, 40)]);

/** Araç BAŞLARKEN bilinen veriler: dosyalar, bağlantılar, parça listesi. ctx: { phone } */
export function startPanels(name, args = {}, ctx = {}) {
  const a = args || {}, nm = clip(a.name || a.project || "", 40);
  if (name === "arduino_project") {
    const prj = projectFromArgs(name, a), wires = wiringRows(prj), bom = bomRows(prj), o = [];
    if (wires.length) o.push(P("baglanti", "table", "BAĞLANTILAR · " + up(nm), { columns: ["KART PİNİ", "PARÇA", "UÇ"], rows: wires, work: true }));
    if (bom.length) o.push(P("parca", "table", "MALZEME LİSTESİ", { columns: ["PARÇA", "ADET", "NOT"], rows: bom, work: true }));
    return o;
  }
  if (name === "create_project") { const f = looseArray(a.files).filter((x) => x.path); return f.length ? [P("dosyalar", "list", "DOSYALAR · " + up(nm), { items: f.slice(0, 30).map((x) => ({ label: x.path, value: x.content ? String(x.content).split("\n").length + " satır" : "", note: langOf(x.path), status: "active" })), work: true })] : []; }
  if (ctx.phone && ["write_file", "save_file", "run_code", "run_javascript", "pi_python", "micropython_run"].includes(name)) { const t = a.content || a.code; if (typeof t === "string" && t.trim().length > 20) return [P("kod", "code", a.path ? base(a.path) : "KOD", { lang: a.language || langCode(a.path) || (/python/.test(name) ? "py" : "js"), text: t.slice(0, 6000), work: true })]; }
  return [];
}

/** Araç BİTİNCE sonuçtan üretilen paneller. */
export function endPanels(name, args = {}, ev = {}, ctx = {}) {
  const a = args || {}, r = String(ev.result ?? ev.text ?? ""), ok = ev.ok !== false; if (!r.trim()) return [];
  switch (name) {
    case "web_search": { const it = parseSearch(r); return it.length ? [P("arama", "list", "ARAMA · " + clip(up(a.query), 46), { items: it, note: it.length + " kaynak", dup: true })] : ok ? textPanels(r, { prefix: "ARAMA · " + clip(up(a.query), 40), id: "arama" }) : []; }
    case "fetch_url": case "read_url": case "browser_read": { if (!ok) return []; const m = /^#\s*(.*)\n(\S+)\n\n([\s\S]*)$/.exec(r), body = (m ? m[3] : r).split("\n").map((l) => clip(plain(l), 220)).filter((l) => l.length > 24).slice(0, 9); return body.length ? [P("sayfa", "text", m?.[1] ? clip(m[1], 66) : "SAYFA · " + host(a.url), { text: body.join("\n"), subtitle: host(m?.[2] || a.url), dup: true })] : []; }
    case "weather": {
      const w = parseWeather(r); if (!w) return []; const S = [{ label: "Sıcaklık", value: String(w.t).replace(".", ","), unit: "°C", max: 45, note: w.desc }]; if (w.feels != null) S.push({ label: "Hissedilen", value: String(w.feels).replace(".", ","), unit: "°C", max: 45 }); if (w.humidity != null) S.push({ label: "Nem", value: String(w.humidity), unit: "%", max: 100 }); if (w.wind != null) S.push({ label: "Rüzgâr", value: String(w.wind).replace(".", ","), unit: "km/s", max: 80 });
      const o = [P("hava", "stats", "HAVA · " + clip(up(w.place), 40), { items: S, dup: true })]; if (w.days.length > 1) o.push(P("hava-gun", "chart", `${w.days.length} GÜNLÜK SICAKLIK`, { chart: "line", unit: "°C", labels: w.days.map((d) => d.day), series: [{ name: "En yüksek", values: w.days.map((d) => d.hi) }, { name: "En düşük", values: w.days.map((d) => d.lo) }], dup: true })); return o;
    }
    case "run_code": case "run_javascript": case "pi_python": case "micropython_run": { const q = parseRun(r); if (q.code == null) q.out = r; return outPanel(q, up(a.language || { run_javascript: "JavaScript", micropython_run: "MicroPython" }[name] || "Python")); }
    case "run_command": case "pi_run": { const q = parseRun(r); return q.code == null ? [] : outPanel(q, clip(a.command, 40)); }
    case "git": { const q = parseRun(r); return outPanel(q.code == null ? { out: r, err: "", code: null } : q, "GIT " + clip(a.args, 30)); }
    case "arduino_compile": {
      const c = parseCompile(r), nm = up(clip(a.project, 36)); if (c.ok && (c.flash || c.ram)) return [P("derleme", "stats", "DERLEME TAMAM · " + nm, { items: [c.flash && { label: "Program belleği", value: String(c.flash.pct), unit: "%", max: 100, note: `${c.flash.used} / ${c.flash.max} bayt` }, c.ram && { label: "Değişken belleği", value: String(c.ram.pct), unit: "%", max: 100, note: c.ram.max ? `${c.ram.used} / ${c.ram.max} bayt` : c.ram.used + " bayt" }].filter(Boolean), work: true })];
      return !ok ? [P("derleme", "code", "DERLEME HATASI · " + nm, { lang: "sh", text: (c.errors.length ? c.errors : r.split("\n").slice(-24)).join("\n"), work: true, bad: true })] : [];
    }
    case "arduino_upload": return ok ? [] : [P("derleme", "code", "YÜKLEME HATASI", { lang: "sh", text: r.slice(-2400), work: true, bad: true })];
    case "arduino_boards": return [P("kartlar", "code", "BAĞLI KARTLAR", { lang: "sh", text: r.slice(0, 2400), dup: true })];
    case "serial_read": case "serial_write": { const s = parseSerial(r); if (s.series.length) { const n = Math.max(...s.series.map((x) => x.values.length)); return [P("seri", "chart", "SERİ PORT", { chart: "line", labels: Array.from({ length: n }, (_, i) => String(i + 1)), series: s.series, note: s.lines.length + " satır okundu", work: true })]; } return s.lines.length > 1 ? [P("seri", "code", "SERİ PORT", { lang: "sh", text: s.lines.slice(-40).join("\n"), work: true })] : []; }
    case "system_info": { const s = parseSystem(r), o = []; if (s.items.length) o.push(P("sistem", "stats", "SİSTEM DURUMU", { items: s.items, dup: true })); if (s.top.length > 1) o.push(P("surec", "chart", "BELLEK KULLANAN PROGRAMLAR", { chart: "bar", unit: "%", labels: s.top.map((x) => x[0].replace(/\.exe$/i, "")), series: [{ name: "Bellek", values: s.top.map((x) => x[1]) }], dup: true })); return o; }
    case "pi_status": { const s = parsePi(r); return s.items.length ? [P("pi", "stats", "RASPBERRY PI" + (s.name ? " · " + s.name.toUpperCase() : ""), { items: s.items, dup: true })] : []; }
    case "list_dir": case "list_files": { const d = parseDir(r); return d.items.length ? [P("klasor", "list", "KLASÖR · " + clip(base(d.root.replace(/\\/g, "/")) || d.root, 40), { items: d.items.slice(0, 36), subtitle: clip(d.root, 80), note: d.items.length + " öğe", dup: true })] : []; }
    case "search_files": { const it = r.split("\n").filter((l) => /[\\/]/.test(l)).slice(0, 30).map((l) => { const m = /^(.*?)(?::(\d+):\s?(.*))?$/.exec(l), f = m[1].replace(/\\/g, "/"); return { label: base(f) + (m[2] ? ":" + m[2] : ""), note: clip(m[3] || f, 130) }; }); return it.length ? [P("klasor", "list", "BULUNAN DOSYALAR", { items: it, note: it.length + " sonuç", dup: true })] : []; }
    case "read_file": { const m = /^(.*) \((\d+) satır\)\n([\s\S]*)$/.exec(r), f = String(m?.[1] || a.path || "").replace(/\\/g, "/"), t = (m ? m[3].replace(/^\s*\d+\| ?/gm, "") : r).slice(0, 6000); return ok && t.split("\n").length > 2 ? [P("okuma", "code", base(f) || "DOSYA", { lang: langCode(f), text: t, note: m ? m[2] + " satır" : "", work: true })] : []; }
    case "find_places": { const it = parsePlaces(r); return it.length ? [P("yer", "list", "YAKIN YERLER · " + clip(up(a.query), 36), { items: it, dup: true })] : []; }
    case "get_directions": { const m = /^(?:(.*?):\s*)?([\d.,]+\s*(?:km|m)),\s*yaklaşık\s+(.+?)\s*\(([^)]*)\)/m.exec(r), s = /Kuş uçuşu\s+([\d.,]+\s*k?m)/.exec(r); return m ? [P("yol", "stats", "YOL · " + clip(up(m[1] || a.destination), 40), { items: [{ label: "Mesafe", value: m[2] }, { label: "Süre", value: m[3] }, ...(s ? [{ label: "Kuş uçuşu", value: s[1] }] : [])], note: clip(m[4], 80), dup: true })] : []; }
    case "recall": { const it = r.split("\n").map((l) => /^(?:PC)?#(\d+):\s*(.+)/.exec(l)).filter(Boolean).map((m) => ({ label: clip(m[2], 118), value: "#" + m[1] })); return it.length > 1 ? [P("hafiza", "list", "HAFIZA" + (a.query ? " · " + clip(up(a.query), 34) : ""), { items: it.slice(0, 20), dup: true })] : []; }
    case "conversation_search": { const it = r.split("\n").map((l) => /^\[([^\]]+)\]\s*(Kullanıcı|Jarvis):\s*(.+)/.exec(l)).filter(Boolean).map((m) => ({ label: clip(m[3], 118), value: m[1].slice(0, 10), note: m[2] })); return it.length ? [P("hafiza", "list", "ESKİ KONUŞMALAR", { items: it.slice(0, 14), dup: true })] : []; }
    case "list_windows": { const it = r.split("\n").filter((l) => l.trim()); return it.length > 1 ? [P("pencereler", "list", "AÇIK PENCERELER", { items: it.slice(0, 24).map((l) => clip(l, 110)), note: it.length + " pencere", dup: true })] : []; }
    case "installed_apps": { const it = r.split(/,\s*/).filter(Boolean); return it.length > 3 ? [P("uygulamalar", "list", "UYGULAMALAR", { items: it.slice(0, 36), note: it.length + " program", dup: true })] : []; }
    case "create_project": { const m = /Dosyalar:\s*(.+)/.exec(r); return ok && m ? [P("dosyalar", "list", "DOSYALAR · " + up(clip(a.name, 40)), { items: m[1].split(/,\s*/).slice(0, 30).map((f) => ({ label: f, note: langOf(f), status: "done" })), work: true })] : []; }
    case "delegate_task": case "pc_task": return ok ? textPanels(r) : [];
    case "simulate_project": case "simulate_circuit": { const l = r.split("\n").filter((x) => x.trim()); return ok && l.length > 2 ? [P("cikti", "code", "SİMÜLASYON · " + up(clip(a.project || a.name, 34)), { lang: "sh", text: l.slice(0, 44).join("\n"), work: true })] : []; }
  }
  return [];
}

/** Görev planı → durumlu liste. */
export const planPanel = (p) => (p?.steps?.length > 1 ? P("plan", "list", "GÖREV PLANI" + (p.title ? " · " + clip(up(p.title), 40) : ""), { items: p.steps.map((s) => ({ label: s.text, note: s.note || "", status: s.status === "failed" ? "fail" : s.status === "skipped" ? "skip" : s.status || "pending" })), work: true }) : null);

/** Yanıt metnindeki tablo, liste ve (telefonda) kod blokları → paneller. */
export function textPanels(text, { prefix = "", id = "yanit", code = false } = {}) {
  const src = String(text || "").replace(/\r/g, ""), out = [], fences = [], body = src.replace(/```([\w+-]*)\n([\s\S]*?)```/g, (_, l, t) => { if (t.trim()) fences.push([l, t]); return "\n"; }), L = body.split("\n");
  /** Tablonun/listenin başlığı: üstündeki başlık, kalın satır ya da ":" ile biten cümle (düz cümle başlık sayılmaz). */
  const titleAt = (i) => {
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      const raw = L[k].trim(); if (!raw) continue; const t = plain(raw).replace(/[:：]\s*$/, "").split(/(?<=[.!?…])\s+/).pop();
      return t && (/^#{1,6}\s/.test(raw) || /^\*\*[^*]+\*\*\s*:?$/.test(raw) || /[:：]$/.test(raw) || (t.length <= 44 && !/[.!?…]$/.test(t))) && !/^[|\-*•]/.test(raw) ? clip(t, 64) : "";
    }
    return "";
  };
  for (let i = 0; i < L.length; i++) {
    if (/^\s*\|.*\|\s*$/.test(L[i]) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(L[i + 1] || "") && /-{2,}/.test(L[i + 1])) {
      const cells = (s) => s.trim().replace(/^\||\|$/g, "").split("|").map((c) => plain(c)), cols = cells(L[i]), rows = []; let k = i + 2; while (k < L.length && /^\s*\|/.test(L[k])) rows.push(cells(L[k++]));
      if (rows.length) out.push(P(`${id}-tablo${out.length || ""}`, "table", titleAt(i) || prefix || "TABLO", { columns: cols, rows, dup: true })); i = k - 1; continue;
    }
    const li = /^\s*(?:[-*•]|\d+[.)])\s+(.+)/;
    if (li.test(L[i]) && !out.some((p) => p.kind === "list")) {
      const it = []; let k = i; while (k < L.length && (li.test(L[k]) || (it.length && (/^\s{2,}\S/.test(L[k]) || (!L[k].trim() && li.test(L[k + 1] || "")))))) { const m = li.exec(L[k]); if (m && !/^\s{3,}/.test(L[k])) it.push(m[1]); k++; }
      if (it.length >= 3) out.push(P(id + "-liste", "list", titleAt(i) || prefix || "ÖZET", { items: it.slice(0, 24).map((s) => { const m = /^\*\*(.+?)\*\*\s*[:—–-]?\s*(.*)$/.exec(s); return m ? { label: clip(plain(m[1]), 110), note: clip(plain(m[2]), 150) } : { label: clip(plain(s), 118) }; }), dup: true })); i = Math.max(i, k - 1);
    }
  }
  if (code) for (const [l, t] of fences.slice(0, 2)) out.push(P(`${id}-kod${out.length || ""}`, "code", "KOD" + (l ? " · " + up(l) : ""), { lang: l, text: t.slice(0, 8000), work: true }));
  return out.slice(0, 3);
}

/** Boştayken dönen gerçek paneller. ctx: { bench, tele, procs, reminders } → tarif listesi (veri yoksa atlanır). */
export function idlePanels(ctx = {}) {
  const b = ctx.bench, p = b?.prj && !b.prj.sample && !b.prj.draft ? b.prj : null, o = [], nm = p ? clip(up(p.name), 40) : "";
  if (p?.circuit) {
    const L = p.circuit.layout, bid = L.items[0]?.id, edges = [...new Map(L.wires.map((w) => { const [ap, an] = w.from.split(":"), [bp, bn] = w.to.split(":"), id = ap === bid ? bp : bp === bid ? ap : null, pin = ap === bid ? an : bn; return id && !/^(gnd|vcc|vin|5v|3v3|3\.3v)/i.test(pin) ? [id, `${L.boardName} -> ${L.items.find((x) => x.id === id)?.name || id}: ${pin}`] : null; }).filter(Boolean)).values()];
    if (edges.length > 1) o.push(P("bosta-ag", "graph", "BAĞLANTI AĞI · " + nm, { edges }));
    const rows = bomRows(p); if (rows.length > 1) o.push(P("bosta-parca", "table", "MALZEME · " + nm, { columns: ["PARÇA", "ADET", "NOT"], rows }));
  }
  if (p?.spec && p.spec.parts?.length > 2) o.push(P("bosta-parca", "table", "PARÇALAR · " + nm, { columns: ["PARÇA", "ADET", "MALZEME"], rows: bomRows(p).slice(0, 14) }));
  if (p?.graph?.edges?.length) o.push(P("bosta-ag", "graph", "MODÜLLER · " + nm, { edges: p.graph.edges.slice(0, 24).map((e) => `${base(e.from)} -> ${base(e.to)}`) }));
  if (p?.code?.length) { const c = p.code[(ctx.turn || 0) % p.code.length]; o.push(P("bosta-kod", "code", up(base(c.name)), { lang: langCode(c.name), text: c.text.slice(0, 2600), note: c.text.split("\n").length + " satır · " + p.name })); }
  if (p?.code?.length > 2) o.push(P("bosta-satir", "chart", "KOD SATIRLARI · " + nm, { chart: "bar", labels: p.code.slice(0, 10).map((c) => base(c.name)), series: [{ name: "Satır", values: p.code.slice(0, 10).map((c) => c.text.split("\n").length) }] }));
  const T = ctx.tele; if (T?.cpu?.length > 12) { const n = Math.min(48, T.cpu.length), cut = (v) => v.slice(-n).map((x) => Math.round(x)); o.push(P("bosta-pc", "chart", "İŞLEMCİ · BELLEK", { chart: "area", unit: "%", labels: Array.from({ length: n }, (_, i) => String(i - n + 1)), series: [{ name: "İşlemci", values: cut(T.cpu) }, { name: "Bellek", values: cut(T.ram) }] })); }
  const done = (ctx.procs || []).filter((q) => q.t1).slice(-8); if (done.length > 2) { const t0 = done[0].t0; o.push(P("bosta-is", "timeline", "SON İŞLER", { unit: " sn", items: done.map((q) => ({ label: toolLabel(q.name), start: Math.round((q.t0 - t0) / 100) / 10, end: Math.round((q.t1 - t0) / 100) / 10, status: q.ok === false ? "fail" : "done" })) })); }
  if (ctx.reminders?.length) o.push(P("hatirlatma", "list", "SIRADAKİLER", { items: ctx.reminders.slice(0, 10) }));
  if (b?.list?.length > 1) o.push(P("bosta-proje", "list", "PROJELER", { items: b.list.slice(0, 10).map((q, i) => ({ label: q.name, value: (q.files || []).length + " dosya", note: clip(q.description, 80), status: i === b.i ? "active" : "done" })), note: `“${b.list[0].name} projesini göster” diyebilirsiniz` }));
  return o;
}

// ------------------------------------------------------------------ yönetmen
const MODE_KEY = "jarvis.autopanels";
/** "all": göreve bağlı + boşta · "task": yalnız görevde · "off": kapalı */
export const autoMode = () => { try { const m = localStorage.getItem(MODE_KEY); return ["all", "task", "off"].includes(m) ? m : "all"; } catch { return "all"; } };
export const setAutoMode = (m) => { try { localStorage.setItem(MODE_KEY, m); } catch { /* */ } };

export class Director {
  /** show(panel) · close(id) · ctx(): { phone, busy, idleOk, bench, tele, procs } · max(): aynı anda en çok */
  constructor({ show, close, ctx = () => ({}), max = () => 4, onOpen = () => {}, now = () => performance.now() }) {
    Object.assign(this, { show, close, ctx, max, onOpen, now });
    this.live = new Map(); this.queue = []; this.calls = new Map(); this.reminders = []; this.lastOpen = -1e9; this.lastAct = now(); this.ended = -1e9; this.turn = 0; this.idleAt = 0; this.idleN = 0;
  }
  start() { this.timer ||= setInterval(() => this.tick(), 220); return this; }
  stop() { clearInterval(this.timer); this.timer = 0; }

  handle(ev) {
    if (autoMode() === "off") return; const t = this.now(), phone = !!this.ctx().phone;
    switch (ev.type) {
      case "project_ready": this.settle(); break;
      case "user_message": if (!ev.screen) this.fresh(); break;
      case "live_transcript": this.lastAct = t; if (ev.role === "user" && !this.talking) { this.talking = true; this.fresh(); } if (ev.role !== "user") this.talking = false; break;
      case "tool_start":
        this.lastAct = t; this.ended = -1e9; this.calls.set(ev.id || ev.name, ev); if (this.calls.size > 24) this.calls.delete(this.calls.keys().next().value);
        this.push(startPanels(ev.name, ev.args, { phone }), ev.name); break;
      case "tool_end": {
        const c = this.calls.get(ev.id) || this.calls.get(ev.name); this.lastAct = this.ended = t; if ((ev.name === "set_reminder" || ev.name === "reminders") && ev.ok !== false) this.remind(ev);
        this.push(endPanels(ev.name, c?.args || ev.args, ev, { phone }), ev.name); break;
      }
      case "plan": { this.lastAct = t; const p = this.ctx().planShown ? null : planPanel(ev); if (p) this.push([p], "plan"); break; }
      case "assistant_message": if (ev.final !== false && ev.session !== "screen") { this.lastAct = this.ended = t; this.talking = false; if (!this.own && ev.text) this.push(textPanels(ev.text, { code: phone }), "yanıt"); } break;
      case "panel_show": this.lastAct = t; this.own = true; this.queue = this.queue.filter((q) => !q.p.dup); for (const [id, w] of this.live) if (w.p.dup && !w.keep) this.drop(id); break;   // model kendi panelini açtı: aynı veriyi iki kez gösterme
      case "reminder": for (const r of this.reminders) if (r.label === ev.text) r.status = "done"; this.lastAct = t; break;
    }
  }
  /** Yeni istek: önceki görevin panelleri yer açar. */
  fresh() { const t = this.now(); this.until = 0; this.lastAct = this.freshAt = t; this.own = false; this.turn++; for (const w of this.live.values()) w.old = true; this.queue = this.queue.filter((q) => !q.idle); }
  /** "Hatırlatma kuruldu: yarın 09:00 — Diş hekimi" ve reminders listesi → SIRADAKİLER paneli (tools/agenda.py, agenda.js aynı biçimi yazar). */
  remind(ev) {
    const r = String(ev.result || ""), rows = [...r.matchAll(/^(?:Hatırlatma kuruldu: |\d+\. )(.+?) — (.+)$/gmu)].map((m) => ({ label: clip(m[2], 110), value: m[1], status: "pending" })), gone = /^Silindi: (.+)$/m.exec(r)?.[1].split(", ");
    if (gone) { this.reminders = this.reminders.filter((x) => !gone.includes(x.label)); return; } if (!rows.length) return;
    this.reminders = ev.name === "reminders" ? rows : [...this.reminders.filter((x) => !rows.some((y) => y.label === x.label && y.value === x.value)), ...rows].slice(-12);
    this.push([P("hatirlatma", "list", "SIRADAKİLER", { items: this.reminders.slice(), dup: ev.name === "reminders" })], ev.name);
  }
  push(list, from = "", idle = false) { for (const p of list || []) this.queue.push({ p: { ...p, id: "oto-" + p.id, auto: true, idle }, from, idle }); if (this.queue.length > 8) this.queue.splice(0, this.queue.length - 8); }
  drop(id) { this.live.delete(id); this.close(id); }
  /** Kullanıcı dokundu ya da "kalsın" dedi: panel kendiliğinden kapanmaz. */
  keep(id) { if (id) { const w = this.live.get(id); if (w) w.keep = true; return !!w; } for (const w of this.live.values()) w.keep = true; return this.live.size > 0; }
  closed(id) { this.live.delete(id); }
  /** Proje motorunun taslağı hazır: kabloları ve malzemesi iş sürerken yanında açılır. */
  project(prj) {
    if (autoMode() === "off" || !prj) return; const nm = up(clip(prj.name, 40)), phone = !!this.ctx().phone, wires = wiringRows(prj), bom = bomRows(prj); this.lastAct = this.now();
    this.push([!phone && wires.length && P("baglanti", "table", "BAĞLANTILAR · " + nm, { columns: ["KART PİNİ", "PARÇA", "UÇ"], rows: wires, work: true }), bom.length && P("parca", "table", "MALZEME LİSTESİ · " + nm, { columns: ["PARÇA", "ADET", "NOT"], rows: bom, work: true })].filter(Boolean), "make_project");
  }
  /** Proje bitti: kablo ve malzeme tabloları birkaç saniye sonra çekilir, sahne projeye kalır. now: hemen ("ateşle", "devreyi göster"). */
  settle(now = false) {
    const mine = (id) => /^oto-(baglanti|parca|bosta)/.test(id), t = this.now(); if (now) this.queue = this.queue.filter((q) => !mine(q.p.id));
    for (const [id, w] of [...this.live]) if (mine(id) && !w.keep) { if (now) this.drop(id); else w.until = t + 7000; }
    this.until = now ? 0 : t + 7000;
  }
  /** Sahnede başka bir proje açıldı: boştayken açılıp eskisini anlatan paneller hemen çekilir. */
  stage() { this.queue = this.queue.filter((q) => !q.idle); for (const [id, w] of [...this.live]) if (w.idle && !w.keep) this.drop(id); }
  clear() { this.queue = []; for (const id of [...this.live.keys()]) this.drop(id); this.idleAt = this.now() + 45000; }

  tick() {
    const t = this.now(), c = this.ctx(), mode = autoMode();
    if (mode === "off") { if (this.live.size) this.clear(); return; }
    if (c.busy) this.lastAct = t;
    // sıradaki panel: birbiri ardına, filmdeki gibi kademeli açılır
    if (this.queue.length && t - this.lastOpen > 260) {
      const { p, from, idle } = this.queue.shift(), sig = JSON.stringify(p), cur = this.live.get(p.id);
      if (cur?.sig === sig) cur.t = t;
      else {
        const old = [...this.live].filter(([id, w]) => id !== p.id && !w.keep), task = old.filter(([, w]) => !w.idle);
        if (!idle) for (const [id, w] of old) if (w.idle || w.old) this.drop(id);
        if (!cur && !idle && task.filter(([, w]) => !w.old).length >= this.max()) this.drop(task.filter(([, w]) => !w.old).sort((a, b) => a[1].t - b[1].t)[0][0]);
        this.live.set(p.id, { p, sig, t, idle, keep: cur?.keep }); this.lastOpen = t; this.show(p, { from, fresh: !cur }); this.onOpen(p, from);
      }
    }
    if (t < (this.until || 0) + 400) for (const [id, w] of [...this.live]) if (/^oto-(baglanti|parca)$/.test(id) && !w.keep) { w.until ||= this.until; if (t >= w.until) this.drop(id); }
    // toplama: görev bitince 45 sn, boştakiler 24 sn sonra
    for (const [id, w] of this.live) { if (w.keep) continue; if (w.idle ? t - w.t > 24000 || (w.old && t - this.freshAt > 9000) : !c.busy && (w.old ? t - this.lastAct > 9000 : t - Math.max(w.t, this.ended) > 45000)) { this.drop(id); break; } }
    if (mode === "all" && !this.queue.length && !c.busy && c.idleOk !== false && t - this.lastAct > 20000 && t > this.idleAt && ![...this.live.values()].some((w) => !w.idle && !w.keep)) {
      const all = idlePanels({ ...c, reminders: c.reminders || this.reminders, turn: this.idleN }); this.idleAt = t + (all.length > 2 ? 13000 : 70000);
      if (all.length) { let q = all[this.idleN++ % all.length]; if (this.live.has("oto-" + q.id)) q = all[this.idleN++ % all.length]; if (!this.live.has("oto-" + q.id)) this.push([q], "boşta", true); }
    }
  }
}
