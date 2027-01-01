// Jarvis'in kendi açtığı paneller — saf kısım (DOM yok; telefon araçları, Node testleri ve çizim kullanır).
// normalizePanel: araçtan gelen her şeyi güvenli, sınırlı bir panel tarifine çevirir.
// placeRect: paneli masaüstünde en az şey örtecek boş yere yerleştirir.
// layoutGraph: düğüm-bağlantı şemasını katmanlara dizer. wireModel: 3D tariften tel kafes çizgileri + etiket noktaları.
// Python eşi: jarvis/tools/panels.py (sınırlar aynı tutulur). Tüm çizimler özgündür.

import { normalizeSpec } from "./model3d/spec.js";

export const KINDS = {
  text: "METİN", list: "LİSTE", table: "TABLO", chart: "GRAFİK", stats: "GÖSTERGE",
  timeline: "ZAMAN ÇİZELGESİ", graph: "AKIŞ ŞEMASI", code: "KOD", blueprint: "ŞEMA", sphere: "KÜRE", media: "MEDYA", dal: "DAL PANELİ",
};
export const SHAPES = ["auto", "model", "core", "drone", "rocket", "rover", "arm", "gear", "chip"];
export const POSITIONS = ["auto", "left", "right", "center", "full"];
export const MAX_PANELS = 8;
export const LIMITS = { text: 2400, code: 12000, lines: 40, items: 40, columns: 12, rows: 80, labels: 60, series: 6, edges: 60, nodes: 40, callouts: 10 };

const ALIAS = {
  metin: "text", dialog: "text", diyalog: "text", note: "text", not: "text", mesaj: "text", message: "text", caption: "text",
  liste: "list", checklist: "list", todo: "list", adımlar: "list", steps: "list",
  tablo: "table", grid: "table",
  grafik: "chart", bar: "chart", line: "chart", area: "chart", çizgi: "chart", sütun: "chart", plot: "chart",
  gauge: "stats", gösterge: "stats", istatistik: "stats", kpi: "stats", metrics: "stats", ölçüm: "stats",
  gantt: "timeline", zaman: "timeline", çizelge: "timeline", takvim: "timeline", schedule: "timeline",
  flow: "graph", flowchart: "graph", diagram: "graph", diyagram: "graph", nodes: "graph", akış: "graph", ağ: "graph", network: "graph",
  terminal: "code", kod: "code", script: "code",
  şema: "blueprint", sema: "blueprint", schematic: "blueprint", wireframe: "blueprint", model: "blueprint", çizim: "blueprint", teknik: "blueprint",
  globe: "sphere", küre: "sphere", kure: "sphere", orb: "sphere",
  image: "media", images: "media", img: "media", resim: "media", görsel: "media", gorsel: "media", foto: "media", fotoğraf: "media", photo: "media",
  galeri: "media", gallery: "media", video: "media", videos: "media", videolar: "media", youtube: "media", film: "media",
};
const STATUS = [
  ["done", /^(done|ok|tamam(landı)?|bitti|tamamlandı|yapıldı|hazır|evet|✓|✔|\[x\])$/i],
  ["active", /^(active|aktif|sürüyor|devam|şimdi|çalışıyor|running|▶|►)$/i],
  ["warn", /^(warn|warning|uyarı|dikkat|risk|⚠)$/i],
  ["fail", /^(fail|failed|error|hata|başarısız|olmadı|hayır|✗|✘|x)$/i],
  ["skip", /^(skip|skipped|atlandı|geçildi)$/i],
];

const one = (v, n = 200) => (v == null ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, n);
const multi = (v, n) => (v == null ? "" : String(v)).replace(/\r\n?/g, "\n").replace(/\t/g, "  ").slice(0, n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const arr = (v) => (Array.isArray(v) ? v : v == null || v === "" ? [] : typeof v === "string" ? v.split(/\n/) : [v]);

/** "1.234,5", "3,5", "%45", "12 km", "1,234.5" → sayı (yoksa null). */
export function parseNum(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean" || v == null) return null;
  let s = String(v).trim().replace(/[%₺$€£\s\u00a0]/g, "").replace(/^\+/, "");
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?/.test(s) && !/^-?\d+\.\d+$/.test(s.split(/[a-zçğıöşü]/i)[0])) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d+,\d+/.test(s) && !/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/,/g, "");
  const m = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(s);
  return m ? parseFloat(m[0]) : null;
}

export function normStatus(v) {
  const s = one(v, 20);
  if (!s) return "";
  for (const [k, rx] of STATUS) if (rx.test(s)) return k;
  return ["done", "active", "warn", "fail", "skip", "pending"].includes(s) ? s : "pending";
}

/** "✓ Lehim yap | 5 dk" gibi bir satırdan durum + etiket + değer. */
function itemFromString(s) {
  let t = one(s, 240), status = "";
  const pre = /^(\[(x| )\]|✓|✔|▶|►|⚠|✗|✘|•|-|\*|\d{1,2}[.)])\s+/i.exec(t);
  if (pre) {
    const k = pre[1].toLowerCase();
    status = k === "[x]" || k === "✓" || k === "✔" ? "done" : k === "[ ]" ? "pending" : k === "▶" || k === "►" ? "active" : k === "⚠" ? "warn" : k === "✗" || k === "✘" ? "fail" : "";
    t = t.slice(pre[0].length);
  }
  const [label, value = "", note = ""] = t.split(/\s+\|\s+/);
  return { label: one(label, 120), value: one(value, 40), note: one(note, 160), status };
}

function item(raw) {
  if (raw == null) return null;
  if (typeof raw !== "object") return itemFromString(raw);
  const label = one(raw.label ?? raw.name ?? raw.title ?? raw.text ?? raw.id ?? "", 120);
  const value = raw.value ?? raw.val ?? raw.count ?? raw.amount ?? "";
  const it = { label, value: one(value, 40), note: one(raw.note ?? raw.detail ?? raw.desc ?? raw.description ?? "", 160), status: normStatus(raw.status ?? raw.state ?? (raw.done === true ? "done" : "")) };
  const num = parseNum(value);
  if (num != null) it.num = num;
  const max = parseNum(raw.max ?? raw.target ?? raw.limit);
  if (max != null && max !== 0) it.max = max;
  if (raw.unit) it.unit = one(raw.unit, 12);
  const start = parseNum(raw.start ?? raw.from), end = parseNum(raw.end ?? raw.to);
  if (start != null) it.start = start;
  if (end != null) it.end = end;
  let prog = parseNum(raw.progress ?? raw.percent ?? raw.pct);
  if (prog != null) { if (prog > 1) prog /= 100; it.progress = clamp(prog, 0, 1); }
  if (raw.group != null && raw.group !== "") it.group = one(raw.group, 30);
  if (raw.code) it.code = one(raw.code, 12);
  return it.label || it.value || it.note ? it : null;
}
const items = (v, n = LIMITS.items) => arr(v).map(item).filter(Boolean).slice(0, n);

function splitRow(r) {
  if (Array.isArray(r)) return r.map((c) => one(c, 80));
  if (r && typeof r === "object") return Object.values(r).map((c) => one(c, 80));
  const s = String(r ?? "");
  const sep = s.includes("|") ? "|" : s.includes("\t") ? "\t" : s.includes(";") ? ";" : null;
  const cells = sep ? s.split(sep) : [s];
  if (sep === "|" && /^\s*\|/.test(s)) cells.shift();
  if (sep === "|" && /\|\s*$/.test(s)) cells.pop();
  return cells.map((c) => one(c, 80));
}
const isRule = (cells) => cells.length && cells.every((c) => /^:?-{2,}:?$/.test(c) || c === "");   // markdown "|---|---|"

function guessKind(r) {
  if (r.rows || r.columns) return "table";
  if (r.series || r.values) return "chart";
  if (r.edges || r.links) return "graph";
  const its = arr(r.items);
  if (its.some((i) => i && typeof i === "object" && (i.start != null || i.end != null))) return "timeline";
  if (its.some((i) => i && typeof i === "object" && i.max != null)) return "stats";
  if (its.length) return "list";
  if (r.code || r.lang || r.language) return "code";
  return "text";
}

const ID_OK = /[^a-z0-9_-]/gi;
export const cleanId = (v) => one(v, 40).toLowerCase().replace(/\s+/g, "-").replace(ID_OK, "").slice(0, 32);

function chartType(v, kindRaw) {
  const s = String(v || kindRaw || "").toLowerCase();
  if (/line|çizgi/.test(s)) return "line";
  if (/area|alan/.test(s)) return "area";
  return "bar";
}

/** Gelen (araç/UI) tarifi panel tarifine çevirir. Hata atmaz; eksikse boş ama geçerli panel döner. */
export function normalizePanel(raw0 = {}) {
  let raw = raw0;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { raw = { kind: "text", text: raw }; } }
  if (!raw || typeof raw !== "object") raw = {};
  const kindRaw = String(raw.kind || raw.type || "").toLowerCase().trim();
  let kind = KINDS[kindRaw] ? kindRaw : ALIAS[kindRaw] || "";
  if (!kind) kind = guessKind(raw);
  const p = {
    id: cleanId(raw.id),
    kind,
    title: one(raw.title, 70) || KINDS[kind],
    subtitle: one(raw.subtitle, 90),
    note: one(raw.note ?? raw.footer, 200),
    position: POSITIONS.includes(raw.position) ? raw.position : "auto",
    screen: [1, 2].includes(+raw.screen) ? +raw.screen : 0,   // 0: otomatik (2. monitör açıksa medya oraya)
  };
  switch (kind) {
    case "text": {
      const body = multi(raw.text ?? raw.body ?? raw.content ?? "", LIMITS.text);
      const lines = [...body.split("\n"), ...arr(raw.lines).map((l) => one(l, 240))].map((l) => l.trimEnd()).filter((l, i, a) => l || (i > 0 && a[i - 1]));
      p.lines = lines.slice(0, LIMITS.lines);
      if (!p.lines.length) p.lines = [p.title];
      break;
    }
    case "list": {
      p.items = items(raw.items?.length ? raw.items : raw.lines?.length ? raw.lines : raw.text ? String(raw.text).split("\n").filter((s) => s.trim()) : []);
      break;
    }
    case "table": {
      let cols = arr(raw.columns ?? raw.headers ?? raw.header).map((c) => one(c, 40)).slice(0, LIMITS.columns);
      let rows = arr(raw.rows ?? raw.data ?? (raw.text ? String(raw.text).split("\n") : [])).map(splitRow).filter((r) => r.some((c) => c) && !isRule(r));
      if (!cols.length && rows.length > 1) cols = rows.shift().slice(0, LIMITS.columns);
      const n = clamp(cols.length || Math.max(1, ...rows.map((r) => r.length)), 1, LIMITS.columns);
      if (!cols.length) cols = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
      p.columns = cols.slice(0, n);
      while (p.columns.length < n) p.columns.push("");
      p.rows = rows.slice(0, LIMITS.rows).map((r) => Array.from({ length: n }, (_, i) => r[i] ?? ""));
      // sayısal sütunlar: dolu hücrelerin %60'ı sayıysa sağa yaslanır, veri çubuğu çizilir
      p.numeric = p.columns.map((_, i) => {
        const cells = p.rows.map((r) => r[i]).filter((c) => c !== "");
        return cells.length > 0 && cells.filter((c) => parseNum(c) != null && /^[\s%₺$€£+-]*[\d.,]+\s*[%₺$€£a-zçğıöşü²³/]*$/i.test(c)).length / cells.length >= 0.6;
      });
      break;
    }
    case "chart": {
      p.chart = chartType(raw.chart ?? raw.style, kindRaw);
      let series = arr(raw.series).filter((s) => s && typeof s === "object").map((s, i) => ({
        name: one(s.name ?? s.label ?? `Seri ${i + 1}`, 30),
        values: arr(s.values ?? s.data).map(parseNum),
      }));
      if (!series.length) series = [{ name: one(raw.name ?? raw.unit ?? "", 30), values: arr(raw.values ?? raw.data).map(parseNum) }];
      series = series.filter((s) => s.values.some((v) => v != null)).slice(0, LIMITS.series);
      const n = Math.min(LIMITS.labels, Math.max(0, ...series.map((s) => s.values.length), arr(raw.labels).length));
      p.labels = Array.from({ length: n }, (_, i) => one(arr(raw.labels)[i] ?? String(i + 1), 24));
      p.series = series.map((s) => ({ name: s.name, values: Array.from({ length: n }, (_, i) => s.values[i] ?? null) }));
      p.unit = one(raw.unit, 12);
      break;
    }
    case "stats": p.items = items(raw.items, 12); break;
    case "timeline": {
      const its = items(raw.items, 24);
      let t = 0;
      for (const it of its) {   // başlangıç/bitiş yoksa ardışık sırala (value = süre)
        if (it.start == null) it.start = it.end != null ? Math.min(t, it.end) : t;
        if (it.end == null) it.end = it.start + Math.max(0.0001, it.num ?? 1);
        if (it.end < it.start) [it.start, it.end] = [it.end, it.start];
        t = Math.max(t, it.end);
      }
      p.items = its;
      p.unit = one(raw.unit, 12);
      break;
    }
    case "graph": {
      const nodes = new Map();
      const node = (label, extra = {}) => {
        const l = one(label, 40);
        if (!l) return null;
        const key = l.toLocaleLowerCase("tr");
        if (!nodes.has(key)) { if (nodes.size >= LIMITS.nodes) return null; nodes.set(key, { id: key, label: l, note: "", group: "" }); }
        const n = nodes.get(key);
        if (extra.note) n.note = extra.note;
        if (extra.group) n.group = extra.group;
        return n;
      };
      for (const it of items(raw.items ?? raw.nodes, LIMITS.nodes)) node(it.label, it);
      const edges = [];
      const link = (a, b, label = "") => {
        const na = node(a), nb = node(b);
        if (na && nb && na !== nb && edges.length < LIMITS.edges && !edges.some((e) => e.from === na.id && e.to === nb.id)) edges.push({ from: na.id, to: nb.id, label: one(label, 30) });
      };
      for (const e of arr(raw.edges ?? raw.links).slice(0, LIMITS.edges * 2)) {
        if (e && typeof e === "object" && !Array.isArray(e)) { link(e.from ?? e.source ?? e.a, e.to ?? e.target ?? e.b, e.label); continue; }
        if (Array.isArray(e)) { link(e[0], e[1], e[2]); continue; }
        // "A -> B -> C: etiket" zinciri; önce açık oklar, yoksa " - ", "—" ya da virgül (ad içindeki tire bölünmez: ESP-32)
        const s = String(e);
        const parts = [/\s*(?:-+>|→|⟶|=>|⇒)\s*/, /\s*>\s*/, /\s+[-—–]\s+|\s*[—–]\s*/, /\s*,\s*/].map((rx) => s.split(rx)).find((ps) => ps.length >= 2 && ps.every((x) => x.trim()));
        if (!parts) { node(s.split(/\s*:\s*/)[0]); continue; }
        for (let i = 1; i < parts.length; i++) {
          const [name, label = ""] = parts[i].split(/\s*:\s*/);
          link(parts[i - 1].split(/\s*:\s*/)[0], name, label);
        }
      }
      p.nodes = [...nodes.values()];
      p.edges = edges;
      break;
    }
    case "code": {
      p.text = multi(raw.text ?? raw.code ?? raw.content ?? arr(raw.lines).join("\n"), LIMITS.code);
      p.lang = one(raw.lang ?? raw.language ?? "", 20).toLowerCase();
      break;
    }
    case "blueprint": {
      const shape = String(raw.shape || "auto").toLowerCase();
      p.shape = SHAPES.includes(shape) ? shape : "auto";
      if (p.shape === "auto") p.shape = shapeFor(`${p.title} ${raw.text || ""}`);
      p.items = items(raw.items, LIMITS.callouts);
      if (raw.spec && typeof raw.spec === "object") p.spec = raw.spec;   // yalnız arayüzden (3D model şeması)
      p.text = one(raw.text, 200);
      break;
    }
    case "sphere": {
      p.items = items(raw.items, 8);
      p.text = one(raw.text, 200);
      break;
    }
    case "media": {
      const m = String(raw.media || "").toLowerCase();
      p.media = m === "video" || m === "image" ? m : /video|youtube|film/.test(kindRaw) ? "video" : "image";
      p.items = mediaItems(raw.items ?? raw.urls ?? raw.images ?? raw.videos ?? raw.url);
      p.query = one(raw.query ?? raw.search ?? raw.q ?? "", 120);
      p.text = one(raw.text ?? raw.caption ?? "", 300);
      if (!p.query && !p.items.length) p.query = p.title === KINDS.media ? "" : p.title;
      if (p.items.some((i) => i.type !== "image")) p.media = "video";
      break;
    }
    case "dal": {   // bir Dal programının canlı paneli: değerler ve düğmeler js/dal/panel-ui.js'te
      p.dal = one(raw.dal, 80);
      if (Array.isArray(raw.boy) && raw.boy.length === 2 && raw.boy.every(Number.isFinite)) p.boy = raw.boy.map((v) => clamp(v, 8, 96));
      break;
    }
  }
  return p;
}

/** YouTube bağlantısından (watch, youtu.be, shorts, embed, live) 11 karakterlik video kimliği. */
export function youtubeId(u) {
  const m = String(u || "").match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : "";
}
const VIDEO_EXT = /\.(mp4|webm|ogv|ogg|mov|m4v)(\?|#|$)/i;

/** Medya öğeleri: dize (adres) ya da {url, caption, thumb, credit, page, type}; yalnızca https/http, en çok 12. */
export function mediaItems(v) {
  const out = [];
  for (const it of arr(v)) {
    const o = typeof it === "string" ? { url: it } : it && typeof it === "object" ? it : null;
    if (!o) continue;
    const url = one(o.url ?? o.src ?? o.href ?? "", 600);
    if (!/^https?:\/\//i.test(url)) continue;
    const yt = youtubeId(url);
    const type = yt ? "youtube" : o.type === "video" || VIDEO_EXT.test(url) ? "video" : "image";
    const thumb = one(o.thumb ?? o.thumbnail ?? "", 600);
    out.push({ type, url, id: yt || undefined, thumb: /^https?:\/\//i.test(thumb) ? thumb : yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : "",
      caption: one(o.caption ?? o.title ?? "", 120), credit: one(o.credit ?? "", 120), page: /^https?:\/\//i.test(String(o.page || "")) ? one(o.page, 600) : "" });
    if (out.length >= 12) break;
  }
  return out;
}

/** Başlıktan uygun hazır şema biçimi. */
export function shapeFor(s) {
  const t = String(s || "").toLocaleLowerCase("tr");
  if (/drone|dron|quad|uçan|multikopter/.test(t)) return "drone";
  if (/roket|rocket|füze|uzay aracı|mekik/.test(t)) return "rocket";
  if (/araba|araç|rover|tekerlek|robot araba|otomobil|kart(ing)?\b/.test(t)) return "rover";
  if (/robot kol|kol\b|arm\b|manipülatör|vinç/.test(t)) return "arm";
  if (/dişli|gear|şanzıman|redüktör|motor/.test(t)) return "gear";
  if (/devre|kart|çip|chip|arduino|esp32|pcb|raspberry|işlemci|sensör/.test(t)) return "chip";
  return "core";
}

// ------------------------------------------------------------ yerleşim
/** Türüne göre önerilen boyut (çalışma alanının yüzdesi). */
export function panelSize(p) {
  switch (p.kind) {
    case "table": return [clamp(18 + (p.columns?.length || 3) * 5.5, 26, 46), clamp(16 + (p.rows?.length || 4) * 3.4, 26, 62)];
    case "chart": return [34, 40];
    case "graph": return [clamp(26 + (p.nodes?.length || 4) * 1.6, 32, 50), clamp(30 + (p.nodes?.length || 4) * 1.2, 36, 58)];
    case "blueprint": return [40, 56];
    case "sphere": return [26, 42];
    case "code": return [36, clamp(14 + (String(p.text || "").split("\n").length) * 2.2, 26, 64)];
    case "stats": { const n = p.items?.length || 3; return [clamp(8 + Math.min(n, 4) * 8, 22, 42), clamp(8 + Math.ceil(n / 4) * 11, 18, 50)]; }
    case "timeline": return [38, clamp(18 + (p.items?.length || 4) * 4.2, 26, 64)];
    case "list": return [28, clamp(14 + (p.items?.length || 4) * 4.6, 24, 64)];
    case "dal": return p.boy || [30, 46];
    case "media": return p.items?.length === 1 && p.media === "image" ? [28, 42] : [36, 50];
    default: return [clamp(20 + String((p.lines || []).join(" ")).length / 30, 26, 40), clamp(18 + (p.lines?.length || 1) * 4, 22, 46)];
  }
}

const overlap = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));

/** Ağırlığı bu ve üstü olan pencereler (sohbet, diğer paneller) "sert" engeldir: örtülmemeleri için panel küçülebilir. */
export const HARD_WEIGHT = 5;

function bestSpot(w, h, obstacles, anchor, step) {
  let best = null;
  for (let y = 0.6; y <= 100 - h - 0.4 + 1e-9; y += step) {
    for (let x = 0.4; x <= 100 - w - 0.4 + 1e-9; x += step) {
      const r = [x, y, w, h];
      let cost = 0, hard = 0;
      for (const o of obstacles) {
        if (!(o.weight > 0)) continue;
        const a = overlap(r, o.rect);
        cost += a * o.weight;
        if (o.weight >= HARD_WEIGHT) hard += a;
      }
      cost += (Math.abs(x - anchor[0]) + Math.abs(y - anchor[1])) * 0.35;
      if (!best || cost < best.cost - 1e-6) best = { cost, hard, r };
    }
  }
  return best || { cost: 0, hard: 0, r: [100 - w - 0.4, 0.6, w, h] };
}

/**
 * Boş yer bulur: alan 0..100 × 0..100 (çalışma alanı yüzdesi). obstacles: [{rect:[x,y,w,h], weight}].
 * Ağırlıklı örtüşmesi en az olan konum seçilir; eşitlikte tercih edilen tarafa (position) yakın olan.
 * Sığmıyorsa (sohbeti ya da başka paneli çok örtecekse) panel %85'e, sonra %72'ye küçülür.
 */
export function placeRect([w, h], obstacles = [], position = "auto", step = 2) {
  if (position === "full") return [1, 1, 98, 98];
  w = clamp(w, 8, 98); h = clamp(h, 8, 98);
  let pick = null;
  for (const k of [1, 0.85, 0.72]) {
    const ww = Math.max(8, w * k), hh = Math.max(8, h * k);
    const anchor = position === "left" ? [0, 0] : position === "center" ? [50 - ww / 2, 50 - hh / 2] : [100 - ww, 0];
    const b = bestSpot(ww, hh, obstacles, anchor, step);
    b.ratio = b.hard / (ww * hh);
    if (!pick || b.ratio < pick.ratio - 0.02) pick = b;
    if (b.ratio <= 0.08) break;
  }
  return pick.r.map((v) => Math.round(v * 10) / 10);
}

// ------------------------------------------------------- akış şeması
/** Katmanlı yerleşim: kaynaklardan en uzun yol (döngüler kırılır), katman içi sıra ağırlık merkeziyle.
 *  Dönen konumlar 0..1 aralığında: { id: [x, y] }, ayrıca katman sayısı. */
export function layoutGraph(nodes, edges) {
  const ids = nodes.map((n) => n.id), out = new Map(ids.map((i) => [i, []])), inc = new Map(ids.map((i) => [i, []]));
  for (const e of edges) { if (out.has(e.from) && out.has(e.to)) { out.get(e.from).push(e.to); inc.get(e.to).push(e.from); } }
  // döngü kırma: DFS'te geri kenarları say ama kullanma
  const state = new Map(), keep = new Set();
  const dfs = (u) => {
    state.set(u, 1);
    for (const v of out.get(u)) {
      if (state.get(v) === 1) continue;   // geri kenar
      keep.add(u + "→" + v);
      if (!state.get(v)) dfs(v);
    }
    state.set(u, 2);
  };
  for (const i of ids) if (!inc.get(i).length && !state.get(i)) dfs(i);
  for (const i of ids) if (!state.get(i)) dfs(i);
  const level = new Map(ids.map((i) => [i, 0]));
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const e of edges) {
      if (!keep.has(e.from + "→" + e.to)) continue;
      if (level.get(e.to) < level.get(e.from) + 1) { level.set(e.to, level.get(e.from) + 1); changed = true; }
    }
    if (!changed) break;
  }
  const L = Math.max(0, ...level.values()) + 1;
  const layers = Array.from({ length: L }, () => []);
  for (const i of ids) layers[level.get(i)].push(i);
  const pos = new Map();
  const setY = () => layers.forEach((ly) => ly.forEach((id, k) => pos.set(id, (k + 0.5) / ly.length)));
  setY();
  for (let it = 0; it < 4; it++) {   // ağırlık merkezi (barycenter) ile kesişmeleri azalt
    for (let l = 1; l < L; l++) layers[l].sort((a, b) => bary(a, inc) - bary(b, inc));
    setY();
    for (let l = L - 2; l >= 0; l--) layers[l].sort((a, b) => bary(a, out) - bary(b, out));
    setY();
  }
  function bary(id, nb) { const ns = nb.get(id).filter((n) => pos.has(n)); return ns.length ? ns.reduce((s, n) => s + pos.get(n), 0) / ns.length : pos.get(id); }
  const res = {};
  for (const i of ids) res[i] = [L === 1 ? 0.5 : level.get(i) / (L - 1), pos.get(i)];
  return { pos: res, layers: L, maxPerLayer: Math.max(1, ...layers.map((l) => l.length)) };
}

// ----------------------------------------------------------- tel kafes
const D2R = Math.PI / 180;
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul3 = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]];
const app3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
function rot(axis, a) {
  const c = Math.cos(a), s = Math.sin(a);
  if (axis === "x") return [1, 0, 0, 0, c, -s, 0, s, c];
  if (axis === "y") return [c, 0, s, 0, 1, 0, -s, 0, c];
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}
/** Afin dönüşüm {m (3x3), t}: önce b sonra a. */
const compose = (a, b) => ({ m: mul3(a.m, b.m), t: app3(a.m, b.t).map((v, i) => v + a.t[i]) });
const apply = (T, v) => app3(T.m, v).map((x, i) => x + T.t[i]);
const ID = { m: I3, t: [0, 0, 0] };
const tr = (v) => ({ m: I3, t: [...v] });
/** three.js düzeni: T · R(XYZ: Rx·Ry·Rz) · S */
function localT(p) {
  const R = mul3(mul3(rot("x", p.rot[0] * D2R), rot("y", p.rot[1] * D2R)), rot("z", p.rot[2] * D2R));
  const S = [p.scale[0], 0, 0, 0, p.scale[1], 0, 0, 0, p.scale[2]];
  return { m: mul3(R, S), t: [...p.pos] };
}

const circle = (r, n, y = 0, a0 = 0, a1 = Math.PI * 2) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [r * Math.cos(a), y, r * Math.sin(a)]; });
const oY = (pl, axis) => (axis === "x" ? pl.map(([x, y, z]) => [y, -x, z]) : axis === "z" ? pl.map(([x, y, z]) => [x, -z, y]) : pl);
const oZ = (pl, axis) => (axis === "y" ? pl.map(([x, y, z]) => [x, -z, y]) : axis === "x" ? pl.map(([x, y, z]) => [z, y, -x]) : pl);

/** Parçanın yerel tel kafes çizgileri (her biri nokta dizisi) + yerel merkez + ölçü notu. */
export function partWires(part, n = 20) {
  const g = part.geo || {}, ax = part.axis, L = [];
  let center = [0, 0, 0], note = "";
  const f = (v) => (Math.round(v * 10) / 10).toLocaleString("tr-TR");
  switch (part.shape) {
    case "box": {
      const [x, y, z] = g.size.map((v) => v / 2);
      const ring = (yy) => [[-x, yy, -z], [x, yy, -z], [x, yy, z], [-x, yy, z], [-x, yy, -z]];
      L.push(ring(-y), ring(y));
      for (const [a, b] of [[-x, -z], [x, -z], [x, z], [-x, z]]) L.push([[a, -y, b], [a, y, b]]);
      note = `${f(g.size[0])}×${f(g.size[1])}×${f(g.size[2])} mm`;
      break;
    }
    case "cylinder": case "cone": case "prism": {
      const sides = part.shape === "prism" ? g.sides : n, r2 = part.shape === "prism" ? g.r : g.r2;
      const ls = [circle(g.r, sides, -g.h / 2)];
      if (r2 > 0.001) ls.push(circle(r2, sides, g.h / 2));
      const k = part.shape === "prism" ? Math.min(8, g.sides) : 4;
      for (let i = 0; i < k; i++) { const a = (i / k) * Math.PI * 2; ls.push([[g.r * Math.cos(a), -g.h / 2, g.r * Math.sin(a)], [r2 * Math.cos(a), g.h / 2, r2 * Math.sin(a)]]); }
      L.push(...ls.map((l) => oY(l, ax)));
      note = part.shape === "prism" ? `${g.sides} kenar · ${f(g.h)} mm` : `Ø${f(g.r * 2)}×${f(g.h)} mm`;
      break;
    }
    case "sphere": {
      const r = g.r, c = circle(r, n * 2);
      L.push(c, c.map(([x, y, z]) => [x, z, y]), c.map(([x, y, z]) => [y, z, x]));
      note = `Ø${f(r * 2)} mm`;
      break;
    }
    case "capsule": {
      const r = g.r, hy = Math.max(0, g.h / 2 - r);
      const ls = [circle(r, n, -hy), circle(r, n, hy)];
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; ls.push([[r * Math.cos(a), -hy, r * Math.sin(a)], [r * Math.cos(a), hy, r * Math.sin(a)]]); }
      const cap = (s) => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI; return [r * Math.cos(a), s * (hy + r * Math.sin(a)), 0]; });
      ls.push(cap(1), cap(-1), cap(1).map(([x, y]) => [0, y, x]), cap(-1).map(([x, y]) => [0, y, x]));
      L.push(...ls.map((l) => oY(l, ax)));
      note = `Ø${f(r * 2)}×${f(g.h)} mm`;
      break;
    }
    case "torus": {
      const a1 = g.arc * D2R, k = Math.max(6, Math.round((n * 2 * g.arc) / 360));
      const ls = [circle(g.r + g.tube, k, 0, 0, a1), circle(g.r - g.tube, k, 0, 0, a1), circle(g.r, k, g.tube, 0, a1), circle(g.r, k, -g.tube, 0, a1)];
      L.push(...ls.map((l) => oY(l, ax)));
      note = `Ø${f(g.r * 2)} · ${f(g.tube * 2)} mm`;
      break;
    }
    case "tube": {
      const pl = g.path.map((p) => [...p]);
      if (g.closed) pl.push([...pl[0]]);
      L.push(pl);
      center = g.path.reduce((s, p) => s.map((v, i) => v + p[i] / g.path.length), [0, 0, 0]);
      note = `Ø${f(g.r * 2)} boru`;
      break;
    }
    case "extrude": {
      const d = g.depth / 2, pts = g.points;
      const face = (z, poly) => [...poly.map(([x, y]) => [x, y, z]), [poly[0][0], poly[0][1], z]];
      const ls = [face(-d, pts), face(d, pts)];
      const k = Math.max(1, Math.floor(pts.length / 8));
      for (let i = 0; i < pts.length; i += k) ls.push([[pts[i][0], pts[i][1], -d], [pts[i][0], pts[i][1], d]]);
      for (const h of g.holes || []) {
        if (h.circle) { const [cx, cy, r] = h.circle; const c = Array.from({ length: 17 }, (_, i) => [cx + r * Math.cos((i / 16) * Math.PI * 2), cy + r * Math.sin((i / 16) * Math.PI * 2)]); ls.push(face(-d, c), face(d, c)); }
        else if (h.length >= 3) ls.push(face(-d, h), face(d, h));
      }
      L.push(...ls.map((l) => oZ(l, ax || "z")));
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      center = oZ([[cx, cy, 0]], ax || "z")[0];
      note = `${f(g.depth)} mm profil`;
      break;
    }
    case "lathe": {
      const pr = g.profile, ls = [];
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; ls.push(pr.map(([r, y]) => [r * Math.cos(a), y, r * Math.sin(a)])); }
      const k = Math.max(1, Math.floor(pr.length / 5));
      for (let i = 0; i < pr.length; i += k) if (pr[i][0] > 0.01) ls.push(circle(pr[i][0], n, pr[i][1]));
      L.push(...ls.map((l) => oY(l, ax)));
      center = oY([[0, pr.reduce((s, p) => s + p[1], 0) / pr.length, 0]], ax)[0];
      note = `döner gövde · ${pr.length} nokta`;
      break;
    }
    case "gear": {
      const m = g.module, rp = (m * g.teeth) / 2, ra = rp + m, rf = Math.max(rp - 1.25 * m, m * 0.5), t = g.thickness / 2;
      const prof = [];
      const T = Math.min(g.teeth, 90);
      for (let i = 0; i < T; i++) {
        const a = (i / T) * Math.PI * 2, w = Math.PI / T;
        for (const [r, da] of [[rf, -w * 0.55], [ra, -w * 0.25], [ra, w * 0.25], [rf, w * 0.55]]) prof.push([r * Math.cos(a + da), r * Math.sin(a + da)]);
      }
      prof.push(prof[0]);
      const ls = [prof.map(([x, z]) => [x, -t, z]), prof.map(([x, z]) => [x, t, z])];
      if (g.bore > 0) ls.push(circle(g.bore / 2, 16, -t), circle(g.bore / 2, 16, t));
      L.push(...ls.map((l) => oY(l, ax)));
      note = `${g.teeth} diş · m${f(m)}`;
      break;
    }
    case "spring": {
      const k = Math.min(600, Math.round(g.turns * 18));
      L.push(oY(Array.from({ length: k + 1 }, (_, i) => { const tt = i / k, a = Math.PI * 2 * g.turns * tt; return [g.r * Math.cos(a), -g.h / 2 + g.h * tt, g.r * Math.sin(a)]; }), ax));
      note = `${f(g.turns)} tur · Ø${f(g.r * 2)}`;
      break;
    }
  }
  return { lines: L, center, note };
}

/** Bir parçanın ebeveynine göre örnek dönüşümleri (dizi + ayna dahil). */
function partInstances(p) {
  const M = localT(p), out = [];
  const a = p.array, count = a?.count || 1;
  for (let i = 0; i < count; i++) {
    let A = ID;
    if (a?.radial) {
      const step = Math.abs(a.angle) >= 360 ? a.angle / count : a.angle / Math.max(1, count - 1);
      A = compose(compose(tr(a.center), { m: rot(a.radial, ((a.start || 0) + step * i) * D2R), t: [0, 0, 0] }), tr(a.center.map((v) => -v)));
    } else if (a?.step) A = tr(a.step.map((v) => v * i));
    out.push(compose(A, M));
  }
  for (const m of p.mirror || []) {
    const S = { m: [m === "x" ? -1 : 1, 0, 0, 0, m === "y" ? -1 : 1, 0, 0, 0, m === "z" ? -1 : 1], t: [0, 0, 0] };
    for (const T of [...out]) out.push(compose(S, T));
  }
  return out;
}

/**
 * 3D tariften tel kafes: { lines: [[[x,y,z]…]…], anchors: [{id,label,note,p}], center, radius, size, parts, instances }.
 * Çok büyük modellerde örnek ve nokta sayısı sınırlanır (çizim akıcı kalsın).
 */
export function wireModel(spec0, { maxInstances = 500, maxPoints = 40000 } = {}) {
  const spec = spec0?.parts?.[0]?.geo ? spec0 : normalizeSpec(spec0).spec;
  const byId = new Map(spec.parts.map((p) => [p.id, p]));
  const children = new Map();
  for (const p of spec.parts) { const k = p.parent && byId.has(p.parent) ? p.parent : ""; if (!children.has(k)) children.set(k, []); children.get(k).push(p); }
  const lines = [], anchors = [], seenAnchor = new Set();
  let points = 0, inst = 0;
  const visit = (pid, W, depth) => {
    for (const p of children.get(pid) || []) {
      const wires = partWires(p);
      for (const T of partInstances(p)) {
        if (inst >= maxInstances) return;
        const WT = compose(W, T);
        inst++;
        for (const l of wires.lines) {
          if (points + l.length > maxPoints) break;
          lines.push(l.map((v) => apply(WT, v)));
          points += l.length;
        }
        if (!seenAnchor.has(p.id)) { seenAnchor.add(p.id); anchors.push({ id: p.id, label: p.label || p.name || p.id, note: p.note || wires.note, p: apply(WT, wires.center), labeled: !!p.label }); }
        if (depth < 40) visit(p.id, WT, depth + 1);
      }
    }
  };
  visit("", ID, 0);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const l of lines) for (const v of l) for (let i = 0; i < 3; i++) { if (v[i] < lo[i]) lo[i] = v[i]; if (v[i] > hi[i]) hi[i] = v[i]; }
  if (!lines.length) { lo.fill(-1); hi.fill(1); }
  const center = lo.map((v, i) => (v + hi[i]) / 2);
  let radius = 0;
  for (const l of lines) for (const v of l) radius = Math.max(radius, Math.hypot(v[0] - center[0], v[1] - center[1], v[2] - center[2]));
  return { name: spec.name, lines, anchors, center, radius: radius || 1, size: hi.map((v, i) => Math.round((v - lo[i]) * 10) / 10), parts: spec.parts.length, instances: inst };
}

/** Hazır şema modelleri (özgün, sade 3D tarifler). */
export function presetSpec(shape) {
  const P = {
    core: { name: "ÇEKİRDEK MODÜLÜ", parts: [
      { id: "kure", shape: "sphere", r: 22, label: "Enerji çekirdeği", note: "Ø44 · plazma odası" },
      { id: "halka", shape: "torus", r: 38, tube: 2.5, label: "Manyetik halka" },
      { id: "halka2", shape: "torus", r: 38, tube: 2.5, rot: [90, 0, 0] },
      { id: "kol", shape: "cylinder", r: 2, h: 34, axis: "x", pos: [30, 0, 0], array: { count: 6, radial: "y" }, label: "Destek kolu" },
      { id: "taban", shape: "cylinder", r: 46, r2: 40, h: 8, pos: [0, -42, 0], label: "Taban plakası" },
      { id: "sensor", shape: "box", size: [10, 6, 10], pos: [0, 30, 0], label: "Sensör kafası" }] },
    drone: { name: "KEŞİF DRONU", parts: [
      { id: "govde", shape: "box", size: [56, 16, 56], radius: 4, label: "Gövde", note: "karbon · 56×16×56" },
      { id: "kol", shape: "cylinder", r: 3, h: 60, axis: "x", pos: [44, 0, 0], array: { count: 4, radial: "y", start: 45 }, label: "Kol" },
      { id: "motor", shape: "cylinder", r: 9, h: 10, pos: [76, 8, 0], array: { count: 4, radial: "y", start: 45 }, label: "Motor" },
      { id: "pervane", shape: "torus", r: 24, tube: 1, pos: [76, 15, 0], array: { count: 4, radial: "y", start: 45 }, label: "Pervane koruması" },
      { id: "kamera", shape: "sphere", r: 8, pos: [0, -12, 26], label: "Kamera" },
      { id: "pil", shape: "box", size: [30, 10, 44], pos: [0, 13, 0], label: "Pil 3S" }] },
    rocket: { name: "SONDA ROKETİ", parts: [
      { id: "govde", shape: "cylinder", r: 14, h: 120, label: "Gövde tüpü", note: "Ø28 × 120 mm" },
      { id: "burun", shape: "cone", r: 14, h: 40, pos: [0, 80, 0], label: "Burun konisi" },
      { id: "kanat", shape: "box", size: [2, 30, 26], pos: [0, -48, 22], array: { count: 4, radial: "y" }, label: "Kanatçık" },
      { id: "nozul", shape: "cone", r: 8, r2: 11, h: 14, pos: [0, -67, 0], label: "Nozul" },
      { id: "ayrilma", shape: "torus", r: 14.5, tube: 1, pos: [0, 30, 0], label: "Ayrılma halkası" }] },
    rover: { name: "ARAZİ ARACI", parts: [
      { id: "sasi", shape: "box", size: [120, 14, 70], label: "Şasi" },
      { id: "kabin", shape: "box", size: [56, 30, 60], pos: [-10, 22, 0], label: "Elektronik kabini" },
      { id: "teker", shape: "cylinder", r: 20, h: 14, axis: "z", pos: [44, -10, 44], mirror: ["x", "z"], label: "Teker" },
      { id: "anten", shape: "cylinder", r: 1.2, h: 40, pos: [20, 50, 20], label: "Anten" },
      { id: "kamera", shape: "box", size: [12, 10, 16], pos: [52, 18, 0], label: "Ön kamera" }] },
    arm: { name: "ROBOT KOL", parts: [
      { id: "taban", shape: "cylinder", r: 30, h: 14, label: "Döner taban" },
      { id: "omuz", shape: "sphere", r: 12, pos: [0, 16, 0], label: "Omuz eklemi" },
      { id: "kol1", shape: "box", size: [14, 80, 14], pos: [0, 56, 0], rot: [0, 0, -20], label: "Üst kol" },
      { id: "dirsek", shape: "sphere", r: 10, pos: [27, 92, 0], label: "Dirsek" },
      { id: "kol2", shape: "box", size: [12, 64, 12], pos: [52, 110, 0], rot: [0, 0, -60], label: "Ön kol" },
      { id: "tutucu", shape: "box", size: [6, 18, 4], pos: [82, 124, 6], mirror: ["z"], label: "Tutucu" }] },
    gear: { name: "DİŞLİ GRUBU", parts: [
      { id: "d1", shape: "gear", teeth: 24, module: 2, thickness: 8, bore: 6, label: "Ana dişli" },
      { id: "d2", shape: "gear", teeth: 12, module: 2, thickness: 8, bore: 4, pos: [36, 0, 0], rot: [0, 15, 0], label: "Pinyon" },
      { id: "mil", shape: "cylinder", r: 3, h: 40, label: "Mil" },
      { id: "mil2", shape: "cylinder", r: 2, h: 30, pos: [36, 0, 0] },
      { id: "yatak", shape: "box", size: [80, 4, 40], pos: [18, -14, 0], label: "Yatak plakası" }] },
    chip: { name: "DENETLEYİCİ KARTI", parts: [
      { id: "pcb", shape: "box", size: [100, 2, 60], label: "Baskı devre", note: "100×60 mm" },
      { id: "mcu", shape: "box", size: [20, 3, 20], pos: [-10, 2.5, 0], label: "Mikrodenetleyici" },
      { id: "pin", shape: "box", size: [2.5, 8, 2.5], pos: [-45, 5, -26], array: { count: 14, step: [6.5, 0, 0] }, mirror: ["z"], label: "Pin sırası" },
      { id: "usb", shape: "box", size: [12, 6, 10], pos: [44, 4, 0], label: "USB bağlantısı" },
      { id: "kond", shape: "cylinder", r: 4, h: 10, pos: [20, 6, 14], label: "Kondansatör" },
      { id: "kristal", shape: "box", size: [10, 3, 4], pos: [16, 2.5, -12], label: "Kristal" }] },
  };
  return P[shape] || P.core;
}
