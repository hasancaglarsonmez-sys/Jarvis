// Jarvis OS: KOD penceresi (kod harf harf yazılır; Jarvis kod yazınca onun kodu, boştayken özgün sistem kodu)
// ve terminal komut satırı (jarvis@os:~$ …). Komutlar masaüstünü yönetir; tanınmayan satır Jarvis'e gider.

import { highlight } from "./panels.js";
import { CODE } from "./os-ambient.js";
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
 * KOD penceresi. body: pencere gövdesi. Dönen nesne: push(text, lang, title) ve tick(zaman) (döngüden çağrılır).
 */
export function codeWindow(body) {
  body.innerHTML = `<div class="wsk"><div class="wsk-tab"><b class="wsk-file">—</b><i class="wsk-st">BEKLEMEDE</i><span class="wsk-n">0</span></div><div class="wsk-scroll"><div class="wsk-pre"></div></div></div>`;
  const pre = body.querySelector(".wsk-pre"), file = body.querySelector(".wsk-file"), st = body.querySelector(".wsk-st"), cnt = body.querySelector(".wsk-n"), scroll = body.querySelector(".wsk-scroll");
  const queue = [], MAXL = 120;
  let job = null, pos = 0, lineEl = null, lineTxt = "", lineNo = 0, idle = Math.floor(Math.random() * CODE.length), last = 0, carry = 0, typedSince = 0, hold = 0;
  const newLine = () => {
    if (lineEl) lineEl.innerHTML = `<i>${String(lineNo).padStart(3, " ")}</i>${highlight(lineTxt)}`;
    lineNo++; lineTxt = "";
    lineEl = document.createElement("div"); lineEl.className = "ln";
    pre.appendChild(lineEl);
    while (pre.childElementCount > MAXL) pre.firstElementChild.remove();
  };
  const begin = (j) => {
    job = j; pos = 0;
    file.textContent = j.title; st.textContent = j.real ? "JARVIS YAZIYOR" : "SİSTEM KODU"; st.classList.toggle("on", !!j.real);
    if (lineEl && lineTxt) newLine();
    const sep = document.createElement("div"); sep.className = "sep"; sep.textContent = `── ${j.title} ${j.lang ? "· " + j.lang.toUpperCase() + " " : ""}──`;
    pre.appendChild(sep); lineEl = null; lineNo = 1; newLine();
  };
  const api = {
    get busy() { return !!job?.real; },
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
        else { const sn = CODE[idle++ % CODE.length]; begin({ text: sn.text, lang: sn.lang, title: sn.file, real: false }); }
      }
      const rate = job.real ? 320 : 38;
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
        else hold = time + 1.5;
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
};
const MODES = { dağınık: "collage", collage: "collage", film: "collage", ızgara: "tile", izgara: "tile", tile: "tile", grid: "tile", odak: "focus", focus: "focus", sıfırla: "reset", reset: "reset" };

export const CLI_HELP = [
  "komutlar:",
  "  aç <uygulama>          harita, 3d, kimya, fizik, simülatör, web ajanı, navigasyon…",
  "  kapat|küçült|büyüt|odak <pencere>",
  "  düzen [dağınık|ızgara|odak|sıfırla]",
  "  masaüstü <1-4>   ·   taşı <pencere> <1-4>",
  "  bildir <metin>   ·   ekran2 (2. monitör)   ·   tam (F11)",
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
  const ctl = (o) => { try { return "✓ " + (ws.control(o) ?? "tamam"); } catch (e) { return "✗ " + e.message; } };
  switch (cmd) {
    case "help": return CLI_HELP;
    case "open": return [arg ? ctl({ action: "open_app", target: arg }) : "✗ kullanım: aç <uygulama>"];
    case "close": return [ctl({ action: "close_window", target: arg })];
    case "min": return [ctl({ action: "minimize_window", target: arg })];
    case "max": return [ctl({ action: "maximize_window", target: arg })];
    case "focus": return [ctl({ action: "focus_window", target: arg })];
    case "arrange": return [ctl({ action: "arrange", mode: MODES[(args[0] || "").toLocaleLowerCase("tr")] || "collage" })];
    case "desk": return [ctl({ action: "switch_desktop", n: +args[0] })];
    case "move": return [ctl({ action: "move_to_desktop", target: args.slice(0, -1).join(" "), n: +args.at(-1) })];
    case "notify": return [ctl({ action: "notify", title: "NOT", text: arg || "—" })];
    case "screen2": return ["▸ 2. monitör: " + (await ws.openScreen2?.())];
    case "full": ws.fullscreen?.(); return ["✓ tam ekran değişti"];
    case "reset": return [ctl({ action: "reset_layout" })];
    case "code": return [ctl({ action: "open_app", target: "kod" })];
    case "clear": ws.lines.length = 0; return [];
    case "list": return [ctl({ action: "list" })];
    case "status": {
      const vis = [...ws.wins.values()].filter((w) => !w.hidden && ws.onDesk?.(w)).length;
      return [`masaüstü ${ws.vd} · ${vis} pencere görünür · toplam ${ws.wins.size}`, `durum ${String(ws.state || "idle").toUpperCase()} · 2. monitör ${ws.s2Live?.() ? "BAĞLI" : "kapalı"}`, `sürüm ${document.querySelector("#ver,.ver")?.textContent || ""}`.trim()];
    }
    case "diag": {
      const steps = ["sensör veriyolu", "servo zinciri", "güç hücreleri", "ağ bağlantısı", "görüş modülü", "hafıza dizini", "ses motoru", "hologram"];
      for (const s of steps) { await new Promise((r) => setTimeout(r, 160 + Math.random() * 220)); print(`[ OK ] ${s.padEnd(16)} ${(Math.random() * 9 + 0.3).toFixed(2)} ms`); play("tick"); }
      return ["tanı tamam · 0 hata"];
    }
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
