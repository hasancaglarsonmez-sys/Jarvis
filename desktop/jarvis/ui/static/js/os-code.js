// Jarvis OS: KOD penceresi (kod harf harf yazılır; Jarvis kod yazınca onun kodu, boştayken açık projenin gerçek dosyaları),
// DİZİN terminali (projelerin gerçek dosya listesi) ve terminal komut satırı (jarvis@os:~$ …).
// Komutlar masaüstünü ve proje sahnesini yönetir; tanınmayan satır Jarvis'e gider.

import { highlight } from "./panels.js";
import { play } from "./sfx.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const EXT = { py: "py", ino: "cpp", cpp: "cpp", c: "c", h: "c", js: "js", mjs: "js", ts: "js", html: "html", css: "css", sh: "sh", json: "json" };
const CODE_KEYS = ["code", "content", "sketch", "source", "script", "program", "html", "text"];

/** Araç argümanlarında kod var mı? Varsa { text, lang, title }. */
export function codeFromArgs(name, args) {
  if (!args || typeof args !== "object") return null;
  for (const k of CODE_KEYS) {
    const v = args[k];
    if (typeof v !== "string" || v.split("\n").length < 3) continue;
    if (k === "text" && !/[;{}()=]/.test(v)) continue;   // düz yazı metni kod sayılmaz
    const path = String(args.path || args.filename || args.file || args.name || "");
    const ext = (path.match(/\.([a-z0-9]+)$/i)?.[1] || "").toLowerCase();
    const lang = String(args.lang || args.language || EXT[ext] || (/arduino|sketch/i.test(name) ? "cpp" : /python|pi_/i.test(name) ? "py" : "")).toLowerCase();
    return { text: v, lang, title: path || name };
  }
  return null;
}

/** Yanıttaki ``` çitli kod blokları. */
export function fencedCode(text) {
  const out = [];
  String(text || "").replace(/```([\w+-]*)\n([\s\S]*?)```/g, (_, lang, body) => { if (body.trim()) out.push({ lang: lang.toLowerCase(), text: body.replace(/\n$/, "") }); return ""; });
  return out;
}

/**
 * KOD penceresi. body: pencere gövdesi, source: codeSource() (boştayken yazılacak gerçek dosyalar).
 * Dönen nesne: push(text, lang, title) ve tick(zaman) (döngüden çağrılır).
 */
export function codeWindow(body, source = null) {
  body.innerHTML = `<div class="wsk"><div class="wsk-tab"><b class="wsk-file">—</b><i class="wsk-st">BEKLEMEDE</i><span class="wsk-n">0</span></div><div class="wsk-scroll"><div class="wsk-pre"></div></div></div>`;
  const pre = body.querySelector(".wsk-pre"), file = body.querySelector(".wsk-file"), st = body.querySelector(".wsk-st"), cnt = body.querySelector(".wsk-n"), scroll = body.querySelector(".wsk-scroll");
  const queue = [], MAXL = 120;
  let job = null, pos = 0, lineEl = null, lineTxt = "", lineNo = 0, last = 0, carry = 0, typedSince = 0, hold = 0;
  const newLine = () => {
    if (lineEl) lineEl.innerHTML = `<i>${String(lineNo).padStart(3, " ")}</i>${highlight(lineTxt)}`;
    lineNo++; lineTxt = "";
    lineEl = document.createElement("div"); lineEl.className = "ln";
    pre.appendChild(lineEl);
    while (pre.childElementCount > MAXL) pre.firstElementChild.remove();
  };
  const begin = (j) => {
    job = j; pos = 0;
    file.textContent = j.title; st.textContent = j.real ? "JARVIS YAZIYOR" : (j.project || "PROJE").toLocaleUpperCase("tr").slice(0, 26); st.classList.toggle("on", !!j.real);
    if (lineEl && lineTxt) newLine();
    const sep = document.createElement("div"); sep.className = "sep"; sep.textContent = `── ${j.title} ${j.lang ? "· " + j.lang.toUpperCase() + " " : ""}──`;
    pre.appendChild(sep); lineEl = null; lineNo = 1; newLine();
  };
  const api = {
    get busy() { return !!job?.real; },
    /** Yazılan dosyanın yüzde kaçı ekranda. */
    progress: () => (job ? (pos / Math.max(1, job.text.length)) * 100 : 100),
    info: () => (job ? { file: job.title, pos, total: job.text.length, real: job.real } : null),
    /** Ekrana başka proje geldi: boşta yazılan dosya bırakılır, yenisinin kodu yazılır. */
    fresh() { if (job && !job.real) job = null; if (!job) hold = Math.min(hold, last + (queue.length ? 0 : 0.6)); },
    push(text, lang = "", title = "") {
      const t = String(text || "").replace(/\r/g, "").slice(0, 24000);
      if (!t.trim()) return;
      queue.push({ text: t, lang, title: title || (lang ? lang.toUpperCase() + " KODU" : "KOD"), real: true });
      if (job && !job.real) job = null;   // boşta yazılan örneği bırak
    },
    tick(time) {
      if (!pre.isConnected) return;
      const dt = last ? Math.min(0.2, time - last) : 0;
      last = time;
      if (!job) {
        const next = queue.shift();
        if (next) begin(next);
        else if (time < hold) return;   // Jarvis'in kodu bir süre ekranda kalsın
        else { const f = source?.next(); if (!f) { hold = time + 0.4; return; } begin({ text: f.text.slice(0, 9000), lang: f.lang, title: f.title, project: f.project, real: false }); }
      }
      const rate = job.real ? 420 : 130;
      let n = calm() ? job.text.length : Math.floor((carry += dt * rate));
      carry -= n;
      if (n <= 0) return;
      let typed = 0;
      while (n-- > 0 && pos < job.text.length) {
        const ch = job.text[pos++];
        if (ch === "\n") newLine(); else { lineTxt += ch; typed++; }
      }
      if (lineEl) lineEl.innerHTML = `<i>${String(lineNo).padStart(3, " ")}</i>${esc(lineTxt)}<b class="cur">▮</b>`;
      cnt.textContent = `${pos}/${job.text.length}`;
      scroll.scrollTop = scroll.scrollHeight;
      if (job.real && (typedSince += typed) > 14) { typedSince = 0; play("type"); }
      if (pos >= job.text.length) {
        if (job.real) { st.textContent = "TAMAM"; hold = time + 9; }
        else hold = time + 3;
        job = null;
      }
    },
  };
  return api;
}

// ------------------------------------------------------------------ komut satırı
const CMDS = {
  yardım: "help", help: "help", "?": "help", aç: "open", open: "open", kapat: "close", close: "close", küçült: "min", min: "min",
  büyüt: "max", max: "max", odak: "focus", focus: "focus", düzen: "arrange", arrange: "arrange", diz: "arrange",
  masaüstü: "desk", desk: "desk", md: "desk", taşı: "move", move: "move", bildir: "notify", notify: "notify",
  ekran2: "screen2", monitör2: "screen2", monitor2: "screen2", "2.monitör": "screen2", tam: "full", f11: "full", fullscreen: "full",
  temizle: "clear", clear: "clear", cls: "clear", durum: "status", status: "status", ls: "list", liste: "list", ps: "list",
  tanı: "diag", diag: "diag", sıfırla: "reset", reset: "reset", kod: "code", code: "code",
  proje: "project", project: "project", dir: "dir", dizin: "dir", çizim: "view", görünüm: "view", view: "view", parça: "part", part: "part", boya: "paint", renk: "paint", paint: "paint",
};
const VIEWS = { parçala: "explode", patlat: "explode", birleştir: "assemble", topla: "assemble", render: "render", çizgi: "lines", döndür: "spin", dur: "stop", yaklaş: "zoom_in", uzaklaş: "zoom_out", üst: "top", ön: "front", yan: "side", perspektif: "iso", sıfırla: "reset" };
const MODES = { dağınık: "collage", collage: "collage", film: "collage", ızgara: "tile", izgara: "tile", tile: "tile", grid: "tile", odak: "focus", focus: "focus", sıfırla: "reset", reset: "reset" };

export const CLI_HELP = [
  "komutlar:",
  "  aç <uygulama>          harita, 3d, kimya, fizik, simülatör, web ajanı, navigasyon…",
  "  kapat|küçült|büyüt|odak <pencere>",
  "  düzen [dağınık|ızgara|odak|sıfırla]",
  "  masaüstü <1-4>   ·   taşı <pencere> <1-4>",
  "  bildir <metin>   ·   ekran2 (2. monitör)   ·   tam (F11)",
  "  proje [ad|sonraki|önceki]   ·   dir [proje]",
  "  çizim <parçala|birleştir|render|döndür|üst|ön|yan>   ·   parça <ad>",
  "  boya <altın|kırmızı|… |gerçek>   (yalnız ekrandaki önizleme)",
  "  durum · liste · tanı · kod · temizle",
  "  başka her şey Jarvis'e gider (ör. \"hava nasıl\")",
];

/** "aç harita" → { cmd: "open", args: ["harita"], raw }. Bilinmeyen komutta cmd "". */
export function parseCli(line) {
  const raw = String(line || "").trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  const head = (parts.shift() || "").toLocaleLowerCase("tr");
  return { cmd: CMDS[head] || "", args: parts, raw };
}

/** Komutu çalıştırır; yazdırılacak satırları döndürür (Promise). ws: Workshop, print(satır): anlık yazdırma. */
export async function execCli(ws, line, print = () => {}) {
  const { cmd, args, raw } = parseCli(line);
  const arg = args.join(" ");
  const ctl = async (o) => { try { return "✓ " + ((await ws.control(o)) ?? "tamam"); } catch (e) { return "✗ " + e.message; } };
  switch (cmd) {
    case "help": return CLI_HELP;
    case "open": return [arg ? await ctl({ action: "open_app", target: arg }) : "✗ kullanım: aç <uygulama>"];
    case "close": return [await ctl({ action: "close_window", target: arg })];
    case "min": return [await ctl({ action: "minimize_window", target: arg })];
    case "max": return [await ctl({ action: "maximize_window", target: arg })];
    case "focus": return [await ctl({ action: "focus_window", target: arg })];
    case "arrange": return [await ctl({ action: "arrange", mode: MODES[(args[0] || "").toLocaleLowerCase("tr")] || "collage" })];
    case "desk": return [await ctl({ action: "switch_desktop", n: +args[0] })];
    case "move": return [await ctl({ action: "move_to_desktop", target: args.slice(0, -1).join(" "), n: +args.at(-1) })];
    case "notify": return [await ctl({ action: "notify", title: "NOT", text: arg || "—" })];
    case "screen2": return ["▸ 2. monitör: " + (await ws.openScreen2?.())];
    case "full": ws.fullscreen?.(); return ["✓ tam ekran değişti"];
    case "reset": return [await ctl({ action: "reset_layout" })];
    case "code": return [await ctl({ action: "open_app", target: "kod" })];
    case "clear": ws.lines.length = 0; return [];
    case "list": return [await ctl({ action: "list" })];
    case "status": {
      const vis = [...ws.wins.values()].filter((w) => !w.hidden && ws.onDesk?.(w)).length;
      return [`masaüstü ${ws.vd} · ${vis} pencere görünür · toplam ${ws.wins.size}`, `durum ${String(ws.state || "idle").toUpperCase()} · 2. monitör ${ws.s2Live?.() ? "BAĞLI" : "kapalı"}`, `sürüm ${document.querySelector("#ver,.ver")?.textContent || ""}`.trim()];
    }
    case "project": return [await ctl({ action: "project_open", target: { sonraki: "next", önceki: "prev" }[arg.toLocaleLowerCase("tr")] || arg })];
    case "view": return [await ctl({ action: "project_view", mode: VIEWS[(args[0] || "").toLocaleLowerCase("tr")] || args[0] || "" })];
    case "part": return [await ctl({ action: "project_part", target: arg })];
    case "paint": return [await ctl({ action: "project_paint", color: arg })];
    case "dir": return dirLines(ws.bench, arg).map(([, t]) => t);
    case "diag": return diagnose(ws, print);
    default:
      if (!raw) return [];
      if (ws.onCommand) { ws.onCommand(raw); return ["→ Jarvis'e iletildi"]; }
      return [`✗ bilinmeyen komut: ${raw.split(/\s+/)[0]} (yardım yazın)`];
  }
}

/** Araç çağrısını kabuk satırına çevirir: os_control --action=open_app --target=harita */
export function cmdLine(name, args) {
  const parts = Object.entries(args || {}).filter(([, v]) => v !== "" && v != null).slice(0, 8).map(([k, v]) => {
    let s = typeof v === "string" ? v : JSON.stringify(v);
    s = s.replace(/\s+/g, " ").slice(0, 48);
    return `--${k}=${/[\s"]/.test(s) ? JSON.stringify(s) : s}`;
  });
  return `${name} ${parts.join(" ")}`.trim().slice(0, 220);
}

/** Bu cihazda o anda yapılan ölçümler: açılış ekranı ve "tanı" komutu aynılarını kullanır. */
export const PROBES = {
  "yerel depo": () => { localStorage.setItem("jarvis.diag", "1"); if (localStorage.getItem("jarvis.diag") !== "1") throw new Error("yazılamıyor"); localStorage.removeItem("jarvis.diag"); return `${localStorage.length} kayıt`; },
  "3B çizim": () => { const g = document.createElement("canvas").getContext("webgl2"); if (!g) throw new Error("WebGL yok"); const v = g.getParameter(g.VERSION); g.getExtension("WEBGL_lose_context")?.loseContext(); return v; },
  "ses": () => { const A = window.AudioContext || window.webkitAudioContext; if (!A) throw new Error("ses motoru yok"); return "hazır"; },
  "ağ": () => { if (navigator.onLine === false) throw new Error("çevrimdışı"); return navigator.connection?.effectiveType || "çevrimiçi"; },
};
/** Tek ölçüm → { ok, ms, text } */
export async function probe(fn) { const t0 = performance.now(); try { const text = (await fn()) ?? ""; return { ok: true, ms: performance.now() - t0, text }; } catch (e) { return { ok: false, ms: performance.now() - t0, text: e.message || String(e) }; } }
export const probeLine = (name, r) => `${r.ok ? "[ OK ]" : "[HATA]"} ${name.padEnd(14)} ${r.ms.toFixed(1).padStart(7)} ms  ${r.text}`;

/** Gerçek sistem denetimi: her satır o anda yapılan bir ölçümdür. */
export async function diagnose(ws, print = () => {}) {
  let bad = 0; const step = async (name, fn) => { const r = await probe(fn); if (!r.ok) bad++; print(probeLine(name, r)); play("tick"); await new Promise((f) => setTimeout(f, 90)); };
  await step("ekran", () => `${innerWidth}×${innerHeight} · ${Math.round((ws.ltele?.fps || 0) * 0.3)} kare/sn`);
  for (const k of Object.keys(PROBES)) await step(k, PROBES[k]);
  await step("sunucu", async () => { const r = await fetch("manifest.webmanifest", { cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); return location.host; });
  await step("projeler", async () => { await ws.bench?.refresh(); return (ws.bench?.list.length || 0) + " proje"; });
  await step("yapay zekâ", () => { if (!ws.link?.brain) throw new Error("bağlı model yok"); return [ws.link.brain, ws.link.model].filter(Boolean).join(" · "); });
  return [bad ? `denetim bitti · ${bad} sorun` : "denetim tamam · sorun yok"];
}

// ------------------------------------------------------------------ DİZİN
const KB = (n) => (Number.isFinite(n) ? n.toLocaleString("tr-TR") : "");
const when = (t) => (t ? new Date(t * (t < 1e12 ? 1000 : 1)).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " ") : "");
/** Projelerin ya da tek projenin gerçek dosya listesi, "dir" biçiminde: [tür, satır][] (k: komut, h: başlık, d: klasör, f: dosya, s: özet). */
export function dirLines(bench, query = "") {
  const all = bench?.list || [], q = query.toLocaleLowerCase("tr"), one = q ? all.filter((p) => p.name.toLocaleLowerCase("tr").includes(q) || p.path.toLocaleLowerCase("tr").includes(q)) : all, out = [];
  if (!all.length) return [["s", "Henüz proje yok."]]; if (!one.length) return [["s", "Bulunamadı: " + query]];
  if (!q) { out.push(["k", "dir projeler"], ["h", ""]); for (const p of one) out.push(["d", `${when(p.mtime).padEnd(18)}<DIR>  ${String((p.files || []).length).padStart(4)}  ${p.name}`]); out.push(["s", `        ${one.length} klasör`], ["h", ""]); }
  for (const p of one.slice(0, q ? 1 : 12)) {
    const f = p.files || [], sum = f.reduce((a, x) => a + (x.size || 0), 0); out.push(["k", "dir " + p.path], ["h", ` ${p.name}${p.board ? " · " + p.board : ""}`], ["h", ""]);
    for (const x of f.slice(0, 40)) out.push(["f", `${when(x.mtime || p.mtime).padEnd(18)}${KB(x.size).padStart(11)}  ${x.name}`]); out.push(["s", `${String(f.length).padStart(9)} dosya${sum ? KB(sum).padStart(14) + " bayt" : ""}`], ["h", ""]);
  }
  return out;
}

/** TERMİNAL satırları: [saat, tür, metin]; en yeni 120 satır. fresh: son satır yeni geldi (parlar). */
export function logHtml(lines, fresh = false, max = 120) {
  const K = { you: "SEN", ai: "JRV", ok: " OK", err: "ERR", sys: "SYS", llm: "LLM", up: "UPG" }, rows = lines.slice(-max), n = rows.length;
  return rows.map(([t, k, x], i) => {
    const nw = i === n - 1 && fresh ? " nw" : "";
    if (k === "tool" || k === "cmd") {
      const sp = x.indexOf(" "), name = sp < 0 ? x : x.slice(0, sp), rest = sp < 0 ? "" : x.slice(sp);
      return `<span class="ln${nw}"><span class="ps">${k === "cmd" ? "sen@jarvis" : "jarvis@os"}:~$</span> <span class="cm">${esc(name)}</span><span class="ar">${esc(rest)}</span></span>`;
    }
    if (k === "out") return `<span class="ln out${nw}">${esc(x)}</span>`;
    return `<span class="ln${nw}"><span class="t">${t}</span> <span class="k k-${k}">${K[k] || k}</span> ${esc(x)}</span>`;
  }).join("\n") + `\n<span class="cur">▮</span>`;
}

/** DİZİN penceresi: siyah terminalde proje klasörleri sırayla listelenir. */
export function dirWindow(body, ws) {
  body.innerHTML = `<pre class="wsd"></pre>`; const pre = body.querySelector("pre"); let rows = [], i = 0, next = 0, sig = "";
  return (time) => {
    if (time < next) return; const b = ws.bench, s = (b?.list || []).map((p) => p.path + (p.files || []).length).join("|"); if (s !== sig) { sig = s; rows = []; i = 0; pre.textContent = ""; }
    if (i >= rows.length) { if (rows.length && i > 0) { i = 0; next = time + 6; if (pre.childElementCount > 160) pre.textContent = ""; rows = []; return; } rows = dirLines(b); i = 0; if (!b?.list.length) { next = time + 4; pre.textContent = ""; } }
    const [k, t] = rows[i++] || ["h", ""], el = document.createElement("span"); el.className = "d-" + k; el.innerHTML = (k === "k" ? `<b>jarvis&gt;</b> ` : "") + esc(t) + "\n"; pre.appendChild(el); while (pre.childElementCount > 240) pre.firstElementChild.remove(); body.scrollTop = 1e9; next = time + (k === "k" ? 0.5 : calm() ? 0 : 0.045);
  };
}
