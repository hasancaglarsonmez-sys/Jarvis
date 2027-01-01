// Jarvis'in kendi açtığı film tarzı paneller — çizim (DOM/tuval) ve yönetici (PanelHost).
// Jarvis OS (atölye) açıkken her panel taşınabilir bir penceredir; telefonda sahnede açılır ve sohbette tek satırla anılır;
// klasik temada sohbet kartıdır. ⤢ ile tam ekran açılır. Tarifler panel-spec.js'te doğrulanır. Tamamen özgün tasarım.

import { animate, canvasFitter } from "./perf.js";
import { KINDS, MAX_PANELS, normalizePanel, layoutGraph, wireModel, presetSpec, panelSize, shapeFor } from "./panel-spec.js";
import { spectralSphere } from "./film.js";
import { panelCiz } from "./dal/panel-ui.js";

const TAU = Math.PI * 2;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pad2 = (n) => String(n).padStart(2, "0");
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const COND = '"Saira Semi Condensed","Bahnschrift SemiCondensed","Bahnschrift","DIN Condensed","Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif';
const MONO = 'ui-monospace,"Cascadia Mono",Consolas,"SF Mono",monospace';
const PAL = ["#9fdaee", "#f0b45a", "#7fe0a8", "#d98cf0", "#ff8a70", "#5cc8e4"];
const NF = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const NFC = new Intl.NumberFormat("tr-TR", { notation: "compact", maximumFractionDigits: 1 });
const fmt = (v) => (v == null || !Number.isFinite(v) ? "—" : Math.abs(v) >= 1e5 ? NFC.format(v) : NF.format(v));
const upper = (s) => String(s ?? "").toLocaleUpperCase("tr");
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** Satır içi sade biçim: **kalın**, `kod`. */
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");

function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, out = [];
  for (let v = a; v <= b + step / 2; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/** Tuval: boyut değişince ve giriş animasyonunda çizer; anim=true ise sürekli (süs, ağır pencerede durur). */
function canvasView(root, draw, { anim = false, intro = 900, fps = 30, decor = anim } = {}) {
  const c = document.createElement("canvas");
  c.className = "pn-cv";
  root.appendChild(c);
  c._k = () => Math.max(1, Math.min(1.7, c.clientHeight / 380, c.clientWidth / 560));   // büyük panelde yazı ve çizgiler de büyür
  const fit = canvasFitter(c);
  const t0 = performance.now();
  let lastKey = "";
  const loop = animate((now) => {
    const { g, W, H, dpr } = fit();
    const k = Math.min(1, (now - t0) / intro), key = W + "x" + H;
    if (!anim && k >= 1 && key === lastKey) return;
    lastKey = key;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (W > 4 && H > 4) draw(g, W / dpr, H / dpr, easeOut(k), (now - t0) / 1000);
  }, { fps, el: c, decor });
  return () => loop.stop();
}

// ======================================================================= türler
const R = {};

R.text = (root, p) => {
  const [head = "", ...rest] = p.lines || [];
  const time = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  root.innerHTML = `<div class="pn-meta"><span>JRV · İLETİ</span><span>${esc(time)}</span></div>
    <div class="pn-say"><span class="pn-typed"></span><i class="pn-cur"></i></div>
    ${rest.length ? `<div class="pn-more">${rest.map((l) => (!l ? "<br>" : /^[-•*]\s+/.test(l) ? `<p class="li">${md(l.replace(/^[-•*]\s+/, ""))}</p>` : `<p>${md(l)}</p>`)).join("")}</div>` : ""}`;
  const el = root.querySelector(".pn-typed"), full = upper(head);
  let i = 0;
  const step = Math.max(1, Math.ceil(full.length / 70));
  const timer = setInterval(() => { i = Math.min(full.length, i + step); el.textContent = full.slice(0, i); if (i >= full.length) clearInterval(timer); }, 22);
  return () => clearInterval(timer);
};

R.list = (root, p) => {
  const its = p.items || [];
  const done = its.filter((i) => i.status === "done").length, hasSt = its.some((i) => i.status && i.status !== "active");   // yalnız "active": başlık vurgusudur, ilerleme değil
  root.innerHTML = `${hasSt ? `<div class="pn-prog"><span>${done}/${its.length} TAMAM</span><i style="--p:${its.length ? (done / its.length) * 100 : 0}%"></i></div>` : ""}
    <ol class="pn-list">${its.map((it, i) => `<li class="st-${it.status || "none"}" style="--i:${i}"><span class="pn-n">${pad2(i + 1)}</span><span class="pn-mk"></span>
      <span class="pn-l">${md(it.label)}${it.note ? `<small>${md(it.note)}</small>` : ""}</span>${it.value ? `<span class="pn-v">${esc(it.value)}</span>` : ""}</li>`).join("") || `<li class="st-none"><span class="pn-l">—</span></li>`}</ol>`;
};

R.table = (root, p) => {
  const num = p.numeric || [];
  const max = p.columns.map((_, i) => (num[i] ? Math.max(1e-9, ...p.rows.map((r) => Math.abs(parse(r[i]) ?? 0))) : 0));
  root.innerHTML = `<div class="pn-tw"><table class="pn-table"><thead><tr>${p.columns.map((c, i) => `<th class="${num[i] ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${p.rows.map((r, ri) => `<tr style="--i:${ri}">${r.map((c, i) => (num[i] ? `<td class="num"><i style="width:${Math.round((Math.abs(parse(c) ?? 0) / max[i]) * 100)}%"></i><span>${esc(c)}</span></td>` : `<td>${esc(c)}</td>`)).join("")}</tr>`).join("")}</tbody></table></div>
    <div class="pn-tfoot">${p.rows.length} SATIR · ${p.columns.length} SÜTUN</div>`;
};
const parse = (c) => { const m = /-?\d+(?:[.,]\d+)*/.exec(String(c ?? "")); if (!m) return null; let s = m[0]; s = /^\-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", "."); const v = parseFloat(s); return Number.isFinite(v) ? v : null; };

R.chart = (root, p) => canvasView(root, (g, W, H, k) => {
  const S = p.series || [], n = p.labels?.length || 0;
  const vals = S.flatMap((s) => s.values).filter((v) => v != null);
  g.font = `600 10px ${COND}`;
  if (!vals.length || !n) { g.fillStyle = "#6c8a97"; g.textAlign = "center"; g.fillText("VERİ YOK", W / 2, H / 2); return; }
  const legend = S.length > 1 || S[0]?.name;
  const pad = { l: 46, r: 12, t: legend ? 26 : 14, b: 28 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), ph > 160 ? 5 : 3);
  const lo = ticks[0], hi = ticks.at(-1) === lo ? lo + 1 : ticks.at(-1);
  const Y = (v) => pad.t + ph - ((v - lo) / (hi - lo)) * ph;
  // ızgara + değer ekseni
  g.lineWidth = 1; g.textAlign = "right"; g.textBaseline = "middle";
  for (const t of ticks) {
    const y = Math.round(Y(t)) + 0.5;
    g.strokeStyle = t === 0 ? "rgba(214,242,252,.7)" : "rgba(176,226,244,.2)";
    g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke();
    g.fillStyle = "#c4e2ee"; g.fillText(fmt(t), pad.l - 6, y);
  }
  if (p.unit) { g.textAlign = "left"; g.fillStyle = "#9fdaee"; g.fillText(upper(p.unit), pad.l, pad.t - 12); }
  // etiketler
  const gw = pw / n, every = Math.max(1, Math.ceil((n * 46) / pw));
  g.textAlign = "center"; g.textBaseline = "top"; g.fillStyle = "#cfe8f2";
  for (let i = 0; i < n; i += every) g.fillText(String(p.labels[i]).slice(0, Math.max(3, Math.floor((gw * every) / 6))), pad.l + gw * (i + 0.5), H - pad.b + 8);
  const ys0 = Y(Math.max(lo, Math.min(0, hi)));
  if (p.chart === "bar") {
    const bw = (gw * 0.72) / S.length;
    S.forEach((s, si) => {
      const col = PAL[si % PAL.length];
      s.values.forEach((v, i) => {
        if (v == null) return;
        const x = pad.l + gw * i + gw * 0.14 + bw * si, y = ys0 + (Y(v) - ys0) * k, h = ys0 - y;
        const gr = g.createLinearGradient(0, y, 0, ys0);
        gr.addColorStop(0, rgba(col, 0.62)); gr.addColorStop(1, rgba(col, 0.12));
        g.fillStyle = gr; g.fillRect(x, Math.min(y, ys0), Math.max(1, bw - 2), Math.abs(h));
        g.fillStyle = col; g.fillRect(x, y - (h >= 0 ? 1 : 0), Math.max(1, bw - 2), 2);
        if (n * S.length <= 14 && k > 0.95) { g.fillStyle = "#e6f4f9"; g.textBaseline = "bottom"; g.fillText(fmt(v), x + (bw - 2) / 2, (h >= 0 ? y : ys0) - 3); }
      });
    });
  } else {
    g.save(); g.beginPath(); g.rect(pad.l - 4, 0, (pw + 8) * k, H); g.clip();
    S.forEach((s, si) => {
      const col = PAL[si % PAL.length], pts = s.values.map((v, i) => (v == null ? null : [pad.l + gw * (i + 0.5), Y(v)]));
      const runs = []; let cur = [];
      for (const q of pts) { if (q) cur.push(q); else if (cur.length) { runs.push(cur); cur = []; } }
      if (cur.length) runs.push(cur);
      for (const run of runs) {
        if (p.chart === "area" || si === 0) {
          const gr = g.createLinearGradient(0, pad.t, 0, pad.t + ph);
          gr.addColorStop(0, rgba(col, p.chart === "area" ? 0.4 : 0.26)); gr.addColorStop(1, rgba(col, 0.02));
          g.fillStyle = gr; g.beginPath(); g.moveTo(run[0][0], ys0);
          for (const [x, y] of run) g.lineTo(x, y);
          g.lineTo(run.at(-1)[0], ys0); g.closePath(); g.fill();
        }
        g.save(); g.shadowColor = rgba(col, 0.8); g.shadowBlur = 9; g.strokeStyle = col; g.lineWidth = 2.4; g.beginPath();
        run.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.restore();
        for (const [x, y] of run) { g.fillStyle = "#fbfeff"; g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill(); g.strokeStyle = col; g.lineWidth = 1.4; g.stroke(); }
      }
    });
    g.restore();
  }
  if (legend) {
    g.textBaseline = "middle"; g.textAlign = "left";
    let x = W - pad.r;
    for (let si = S.length - 1; si >= 0; si--) {
      const name = upper(S[si].name || `SERİ ${si + 1}`), w = g.measureText(name).width + 18;
      x -= w; g.fillStyle = PAL[si % PAL.length]; g.fillRect(x, 9, 9, 3); g.fillStyle = "#cfe6ee"; g.fillText(name, x + 13, 11);
    }
  }
}, { intro: 900 });

R.stats = (root, p) => {
  const its = p.items || [];
  root.innerHTML = `<div class="pn-stats">${its.map((it, i) => {
    const frac = it.max && it.num != null ? clamp(it.num / it.max, 0, 1) : null;
    return `<div class="pn-stat st-${it.status || "none"}" style="--i:${i}">
      ${frac != null ? `<svg class="pn-gauge" viewBox="0 0 64 64" aria-hidden="true"><circle class="tr" cx="32" cy="32" r="26"/><circle class="fg" cx="32" cy="32" r="26" pathLength="100" style="--p:${(frac * 100).toFixed(1)}"/></svg>` : ""}
      <div class="pn-sv"><b data-v="${esc(it.value)}">${esc(it.value || "—")}</b>${it.unit ? `<small>${esc(it.unit)}</small>` : ""}</div>
      <div class="pn-sl">${esc(it.label)}</div>${it.note ? `<div class="pn-sn">${esc(it.note)}</div>` : ""}
      ${frac != null ? `<div class="pn-sbar"><i style="--p:${(frac * 100).toFixed(1)}%"></i></div>` : ""}</div>`;
  }).join("")}</div>`;
  // sayılar sıfırdan sayarak gelir
  const els = [...root.querySelectorAll(".pn-sv b")], t0 = performance.now();
  let raf = 0;
  const tick = (now) => {
    const k = easeOut((now - t0) / 800);
    for (const b of els) {
      const s = b.dataset.v, m = /-?\d+(?:[.,]\d+)?/.exec(s);
      if (!m) continue;
      const dec = (m[0].split(/[.,]/)[1] || "").length, sep = m[0].includes(",") ? "," : ".", target = parseFloat(m[0].replace(",", "."));
      b.textContent = k >= 1 ? s : s.slice(0, m.index) + (target * k).toFixed(dec).replace(".", sep) + s.slice(m.index + m[0].length);
    }
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
};

R.timeline = (root, p) => {
  const its = p.items || [];
  if (!its.length) { root.innerHTML = `<div class="pn-empty">—</div>`; return; }
  const lo0 = Math.min(...its.map((i) => i.start)), hi0 = Math.max(...its.map((i) => i.end));
  const ticks = niceTicks(lo0, hi0, 5), lo = ticks[0], hi = ticks.at(-1) > lo ? ticks.at(-1) : lo + 1;
  const X = (v) => ((v - lo) / (hi - lo)) * 100;
  const unit = p.unit ? " " + esc(p.unit) : "";
  root.innerHTML = `<div class="pn-tl"><div class="pn-tl-row pn-tl-scale"><span class="pn-tl-l">${esc(upper(p.unit || ""))}</span><span class="pn-tl-track">${ticks.map((t) => `<em style="left:${X(t)}%">${fmt(t)}</em>`).join("")}</span></div>
    ${its.map((it, i) => `<div class="pn-tl-row st-${it.status || "none"}" style="--i:${i}"><span class="pn-tl-l" title="${esc(it.note)}">${esc(it.label)}</span>
      <span class="pn-tl-track">${ticks.map((t) => `<s style="left:${X(t)}%"></s>`).join("")}<i class="pn-tl-bar" style="left:${X(it.start)}%;width:${Math.max(0.8, X(it.end) - X(it.start))}%">${it.progress != null ? `<b style="width:${(it.progress * 100).toFixed(0)}%"></b>` : ""}</i>
      <u style="left:${Math.min(92, X(it.end))}%">${esc(it.value ? it.value + unit : fmt(it.end - it.start) + unit)}</u></span></div>`).join("")}</div>`;
};

R.graph = (root, p, env = {}) => {
  const nodes = p.nodes || [], edges = p.edges || [];
  const lay = layoutGraph(nodes, edges);
  const hasIn = new Set(edges.map((e) => e.to));
  const groups = [...new Set(nodes.map((n) => n.group).filter(Boolean))];
  return canvasView(root, (g, W, H, k, t) => {
    if (!nodes.length) { g.fillStyle = "#6c8a97"; g.font = `600 11px ${COND}`; g.textAlign = "center"; g.fillText("BOŞ ŞEMA", W / 2, H / 2); return; }
    g.font = `700 10.5px ${COND}`;
    const bw = clamp(Math.max(...nodes.map((n) => g.measureText(upper(n.label)).width)) + 22, 62, Math.min(180, W / Math.max(1, lay.layers) - 14));
    const bh = clamp(H / (lay.maxPerLayer * 1.9), 18, 26);
    const mx = 12 + bw / 2, my = 14 + bh / 2;
    const P = {};
    for (const n of nodes) { const [x, y] = lay.pos[n.id]; P[n.id] = [mx + x * (W - 2 * mx), my + y * (H - 2 * my)]; }
    // bağlantılar (giriş animasyonunda çizilerek gelir) + üzerinde akan veri darbeleri
    edges.forEach((e, i) => {
      const [x1, y1] = P[e.from], [x2, y2] = P[e.to];
      const a = [x1 + bw / 2, y1], b = [x2 - bw / 2, y2];
      const back = b[0] < a[0];
      const dx = back ? 60 : Math.max(24, (b[0] - a[0]) / 2);
      const c1 = [a[0] + dx, a[1]], c2 = [b[0] - dx, b[1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.3 + 20;
      g.strokeStyle = "rgba(124,200,228,.55)"; g.lineWidth = 1.2;
      g.setLineDash([len, len]); g.lineDashOffset = len * (1 - k);
      g.beginPath(); g.moveTo(...a); g.bezierCurveTo(...c1, ...c2, ...b); g.stroke(); g.setLineDash([]);
      if (k >= 1) {
        const u = (t * 0.45 + i * 0.37) % 1, v = 1 - u;
        const q = [0, 1].map((j) => v * v * v * a[j] + 3 * v * v * u * c1[j] + 3 * v * u * u * c2[j] + u * u * u * b[j]);
        g.fillStyle = "#e6f7fc"; g.beginPath(); g.arc(q[0], q[1], 1.8, 0, TAU); g.fill();
        g.fillStyle = "rgba(159,218,238,.25)"; g.beginPath(); g.arc(q[0], q[1], 4.5, 0, TAU); g.fill();
      }
      if (e.label && k >= 1) {
        const m = [0, 1].map((j) => 0.125 * a[j] + 0.375 * c1[j] + 0.375 * c2[j] + 0.125 * b[j]);
        g.font = `600 9px ${COND}`; const w = g.measureText(upper(e.label)).width + 8;
        g.fillStyle = "rgba(5,14,20,.9)"; g.fillRect(m[0] - w / 2, m[1] - 7, w, 13);
        g.fillStyle = "#9fdaee"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(upper(e.label), m[0], m[1]);
      }
      g.fillStyle = "#9fdaee"; g.beginPath(); g.arc(a[0], a[1], 2.2, 0, TAU); g.arc(b[0], b[1], 2.2, 0, TAU); g.fill();
    });
    // kutular: kaynak düğümler açık gri (başlık kutusu gibi), diğerleri koyu, gruplar renkli kenarlı
    g.font = `700 10.5px ${COND}`; g.textAlign = "center"; g.textBaseline = "middle";
    nodes.forEach((n, i) => {
      const s = easeOut(clamp(k * 1.6 - i * 0.05, 0, 1));
      if (s <= 0) return;
      const [x, y] = P[n.id], w = bw * (0.6 + 0.4 * s), h = bh;
      const src = !hasIn.has(n.id) && edges.length, col = n.group ? PAL[(groups.indexOf(n.group) + 1) % PAL.length] : "#8fc6d8";
      g.globalAlpha = s;
      if (src) { const gr = g.createLinearGradient(0, y - h / 2, 0, y + h / 2); gr.addColorStop(0, "#d4e3ea"); gr.addColorStop(1, "#9db7c3"); g.fillStyle = gr; }
      else g.fillStyle = "rgba(12,32,42,.96)";
      g.fillRect(x - w / 2, y - h / 2, w, h);
      g.strokeStyle = src ? "#e9f4f8" : col; g.lineWidth = 1; g.strokeRect(x - w / 2 + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
      if (!src) { g.fillStyle = col; g.fillRect(x - w / 2, y - h / 2, 3, h); }
      g.fillStyle = src ? "#0b1e27" : "#e3f2f8";
      let label = upper(n.label);
      while (label.length > 3 && g.measureText(label).width > w - 12) label = label.slice(0, -2) + "…";
      g.fillText(label, x + (src ? 0 : 1.5), y + 0.5);
      g.globalAlpha = 1;
    });
  }, { anim: edges.length > 0, intro: 1100, fps: 24, decor: !!env.compact });
};

const KW = /^(if|else|elif|for|while|do|return|function|def|class|import|from|export|const|let|var|async|await|try|except|catch|finally|throw|raise|new|true|false|True|False|None|null|undefined|void|int|float|double|char|bool|long|unsigned|public|private|static|struct|enum|loop|setup|in|not|and|or|lambda|yield|with|as|pass|break|continue|switch|case|default|typeof|this|self|print|include|define)$/;
const TOK = /(\/\/.*$|#(?!(?:include|define|ifn?def|if|endif|else|elif|pragma|undef)\b).*$|\/\*.*?\*\/)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][\w]*)\b/g;
export function highlight(line) {
  let out = "", last = 0;
  line.replace(TOK, (m, com, str, numb, word, idx) => {
    out += esc(line.slice(last, idx));
    if (com) out += `<i class="c">${esc(com)}</i>`;
    else if (str) out += `<i class="s">${esc(str)}</i>`;
    else if (numb) out += `<i class="n">${esc(numb)}</i>`;
    else if (KW.test(word)) out += `<i class="k">${esc(word)}</i>`;
    else out += esc(word);
    last = idx + m.length;
    return m;
  });
  return out + esc(line.slice(last));
}

R.code = (root, p) => {
  const lines = String(p.text || "").split("\n");
  root.innerHTML = `<div class="pn-codebar"><span>${esc(upper(p.lang || "KOD"))}</span><span>${lines.length} SATIR</span><button class="pn-copy" type="button">KOPYALA</button></div>
    <pre class="pn-code"><code>${lines.map((l) => `<span class="ln">${highlight(l) || " "}</span>`).join("")}</code></pre>`;
  const b = root.querySelector(".pn-copy");
  b.onclick = () => navigator.clipboard?.writeText(p.text || "").then(() => { b.textContent = "KOPYALANDI"; setTimeout(() => (b.textContent = "KOPYALA"), 1400); }).catch(() => {});
};

function calloutCode(label, i) {
  const l = upper(label).replace(/[^A-ZÇĞİÖŞÜ0-9]/g, "");
  return (l.replace(/[AEIİOÖUÜ]/g, "").slice(0, 3) || l.slice(0, 3) || "PRT") + "-" + pad2(i + 1);
}

R.blueprint = (root, p, env = {}) => {
  let wm;
  try { wm = wireModel(p.spec || presetSpec(p.shape)); } catch { wm = wireModel(presetSpec("core")); }
  // etiketler: verilen maddeler parçalara sırayla bağlanır; yoksa etiketli parçalar (ya da ilk parçalar)
  const anc = [...wm.anchors].sort((a, b) => b.labeled - a.labeled);
  const its = p.items?.length ? p.items : anc.slice(0, 8).map((a) => ({ label: a.label, note: a.note }));
  const calls = its.slice(0, 10).map((it, i) => ({ ...it, code: it.code || calloutCode(it.label, i), a: (anc[i % Math.max(1, anc.length)] || { p: wm.center }).p }));
  const name = upper(p.title || wm.name);
  const nums = [["X", wm.size[0]], ["Y", wm.size[1]], ["Z", wm.size[2]], ["PRÇ", wm.parts], ["ÖRN", wm.instances]];
  return canvasView(root, (g, W, H, k, t) => {
    const ruler = 30, inset = W > 420;
    const right = W - ruler - 6;
    // ince ızgara
    g.strokeStyle = "rgba(92,200,228,.06)"; g.lineWidth = 1; g.beginPath();
    for (let x = 0.5; x < right; x += 16) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (let y = 0.5; y < H; y += 16) { g.moveTo(0, y); g.lineTo(right, y); }
    g.stroke();
    // sağ cetvel
    const scaleMM = wm.radius * 2 / Math.max(1, H - 40);
    g.strokeStyle = "rgba(159,218,238,.55)"; g.fillStyle = "#7fa3b2"; g.font = `600 8.5px ${MONO}`; g.textAlign = "right"; g.textBaseline = "middle";
    g.beginPath(); g.moveTo(W - ruler + 0.5, 6); g.lineTo(W - ruler + 0.5, H - 6); g.stroke();
    for (let y = 10, i = 0; y < H - 8; y += 8, i++) {
      const big = i % 5 === 0;
      g.beginPath(); g.moveTo(W - ruler, y + 0.5); g.lineTo(W - ruler + (big ? 9 : 4), y + 0.5); g.stroke();
      if (big && i % 10 === 0) g.fillText(String(Math.round((H - y) * scaleMM)), W - 2, y);
    }
    // ana görünüm: yavaşça dönen tel kafes
    const cw = inset ? right * 0.74 : right, cx = cw * 0.5 + (inset ? 10 : 0), cy = H * 0.54;
    const s = (Math.min(cw * 0.62, H * 0.78) / 2) / wm.radius;
    const yaw = t * 0.32 + 0.6, pitch = -0.42;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const proj = (v) => {
      const x = v[0] - wm.center[0], y = v[1] - wm.center[1], z = v[2] - wm.center[2];
      const x1 = x * cyw + z * syw, z1 = -x * syw + z * cyw;
      const y2 = y * cp - z1 * sp;
      return [cx + x1 * s, cy - y2 * s];
    };
    const nl = Math.ceil(wm.lines.length * Math.min(1, k * 1.15));
    g.strokeStyle = "rgba(140,220,245,.82)"; g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i < nl; i++) {
      const l = wm.lines[i];
      const a = proj(l[0]); g.moveTo(a[0], a[1]);
      for (let j = 1; j < l.length; j++) { const b = proj(l[j]); g.lineTo(b[0], b[1]); }
    }
    g.stroke();
    // zemin halkası
    g.strokeStyle = "rgba(92,200,228,.18)"; g.beginPath(); g.ellipse(cx, cy + wm.radius * s * 0.92, wm.radius * s * 1.05, wm.radius * s * 0.22, 0, 0, TAU); g.stroke();
    // başlık
    g.textAlign = "left"; g.textBaseline = "top"; g.fillStyle = "#e6f4f9"; g.font = `700 11px ${COND}`;
    g.fillText(name.slice(0, 48), 10, 8);
    g.fillStyle = "#6c8a97"; g.font = `600 8.5px ${MONO}`;
    g.fillText(`ŞEMA · ${fmt(wm.size[0])}×${fmt(wm.size[1])}×${fmt(wm.size[2])} MM · YAW ${((yaw * 57.3) % 360).toFixed(1)}°`, 10, 23);
    // etiketler (sol/sağ sütun), bağlantı çizgisi + nokta
    if (k > 0.55) {
      const kk = easeOut((k - 0.55) / 0.45);
      const pts = calls.map((c) => ({ c, q: proj(c.a) }));
      const L = pts.filter((x) => x.q[0] < cx).sort((a, b) => a.q[1] - b.q[1]), Rr = pts.filter((x) => x.q[0] >= cx).sort((a, b) => a.q[1] - b.q[1]);
      const narrow = cw < 360, LW = narrow ? 84 : 112;
      const col = (arr, side) => {
        const top = 44, gap = Math.min(50, (H - top - 12) / Math.max(1, arr.length));
        arr.forEach(({ c, q }, i) => {
          const ly = top + gap * i + gap / 2;
          const x0 = side < 0 ? 10 : cw - 4, inner = side < 0 ? x0 + LW : x0 - LW, uy = ly + 10.5;
          // bağlantı: parça noktasından alt çizginin iç ucuna (giriş animasyonunda uzayarak)
          g.strokeStyle = `rgba(230,244,249,${0.5 * kk})`; g.lineWidth = 0.9;
          g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(q[0] + (inner - q[0]) * kk, q[1] + (uy - q[1]) * kk); g.stroke();
          g.strokeStyle = `rgba(159,218,238,${0.6 * kk})`;
          g.beginPath(); g.moveTo(x0, uy); g.lineTo(x0 + (inner - x0) * kk, uy); g.stroke();
          g.fillStyle = "#ffffff"; g.beginPath(); g.arc(q[0], q[1], 3.2, 0, TAU); g.fill();
          g.strokeStyle = "rgba(255,255,255,.32)"; g.beginPath(); g.arc(q[0], q[1], 6 + Math.sin(t * 3 + i) * 1.2, 0, TAU); g.stroke();
          g.globalAlpha = kk; g.textAlign = side < 0 ? "left" : "right"; g.textBaseline = "middle";
          const tx = side < 0 ? x0 + 9 : x0 - 9;
          g.fillStyle = "#ffffff"; g.beginPath(); g.arc(side < 0 ? x0 + 3 : x0 - 3, ly - 6, 2.6, 0, TAU); g.fill();
          g.font = `700 ${narrow ? 9 : 9.5}px ${COND}`; g.fillStyle = "#e6f4f9"; g.fillText(c.code, tx, ly - 6);
          g.font = `600 ${narrow ? 8.5 : 9}px ${COND}`; g.fillStyle = "#9fc9d8"; g.fillText(upper(c.label).slice(0, narrow ? 16 : 24), side < 0 ? x0 : x0, ly + 4);
          if (c.note && gap > 34) { g.font = `500 8px ${MONO}`; g.fillStyle = "#5f8291"; g.fillText(String(c.note).slice(0, narrow ? 18 : 26), x0, ly + 19); }
          g.globalAlpha = 1;
        });
      };
      col(L, -1); col(Rr, 1);
    }
    if (!inset) return;
    // sağ üst: yan görünüş (sabit, taramalı)
    const ix = right * 0.76, iw = right - ix - 4, ih = Math.min(H * 0.34, iw * 0.9), iy = 8;
    g.fillStyle = "rgba(20,60,78,.35)"; g.fillRect(ix, iy, iw, ih);
    g.strokeStyle = "rgba(159,218,238,.5)"; g.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);
    const s2 = Math.min(iw, ih) * 0.4 / wm.radius, icx = ix + iw / 2, icy = iy + ih / 2 + 4;
    g.strokeStyle = "rgba(140,220,245,.6)"; g.beginPath();
    for (let i = 0; i < nl; i += wm.lines.length > 300 ? 2 : 1) {
      const l = wm.lines[i];
      l.forEach((v, j) => { const X = icx + (v[2] - wm.center[2]) * s2, Y = icy - (v[1] - wm.center[1]) * s2; j ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    }
    g.stroke();
    const sy = iy + ((t * 0.35) % 1) * ih;
    g.fillStyle = "rgba(159,218,238,.16)"; g.fillRect(ix, sy - 6, iw, 12);
    g.strokeStyle = "rgba(230,244,249,.7)"; g.beginPath(); g.moveTo(ix, sy + 0.5); g.lineTo(ix + iw, sy + 0.5); g.stroke();
    g.fillStyle = "#9fdaee"; g.font = `600 8px ${COND}`; g.textAlign = "left"; g.textBaseline = "top"; g.fillText("YAN GÖRÜNÜŞ", ix + 5, iy + 4);
    // sağ alt: ölçü tablosu
    g.font = `500 9px ${MONO}`; g.textAlign = "right"; g.textBaseline = "alphabetic";
    nums.forEach(([kq, v], i) => {
      const y = H - 12 - (nums.length - 1 - i) * 13;
      g.fillStyle = "#5f8291"; g.fillText(kq, right - 64, y);
      g.fillStyle = "#cfe6ee"; g.fillText(fmt(v), right - 4, y);
    });
  }, { anim: true, intro: 1400, fps: 20, decor: !!env.compact });
};

R.sphere = (root, p) => {
  root.innerHTML = `<canvas class="pn-cv"></canvas>${p.items?.length ? `<div class="pn-sph-read">${p.items.map((it, i) => `<div style="--i:${i}"><span>${esc(upper(it.label))}</span><b>${esc(it.value)}${it.unit ? ` <small>${esc(it.unit)}</small>` : ""}</b></div>`).join("")}</div>` : ""}${p.text ? `<div class="pn-sph-cap">${esc(upper(p.text))}</div>` : ""}`;
  const sph = spectralSphere(root.querySelector("canvas"), { compact: true });
  sph.setMode("thinking");
  const tm = setTimeout(() => sph.setMode("idle"), 2200);
  return () => { clearTimeout(tm); sph.stop(); };
};

/** Paneli bir kutuya çizer. Dönen: { destroy() }. */

// ------------------------------------------------------------------ medya: resim / video
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const untag = (h) => String(h || "").replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();

/** Anahtarsız özgür lisanslı medya araması (Wikimedia Commons, CORS: origin=*). */
export async function searchMedia(query, media = "image", { limit = 8, fetchFn = (...a) => fetch(...a) } = {}) {
  const ft = media === "video" ? "filetype:video" : "filetype:bitmap";
  const u = `${COMMONS}?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=${limit}` +
    `&gsrsearch=${encodeURIComponent(`${query} ${ft}`)}&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=960` +
    `&iiextmetadatafilter=ObjectName|Artist|LicenseShortName`;
  const r = await fetchFn(u);
  if (!r.ok) throw new Error("HTTP " + r.status);
  const j = await r.json();
  const pages = Object.values(j?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const out = [];
  for (const pg of pages) {
    const ii = pg.imageinfo?.[0];
    if (!ii?.url) continue;
    const md = ii.extmetadata || {}, vid = /^video\/|\/ogg$/.test(ii.mime || "");
    if (media === "video" && !vid) continue;
    const url = vid ? ii.url : ii.thumburl || ii.url;
    if (!/^https:\/\//.test(url)) continue;
    out.push({ type: vid ? "video" : "image", url, thumb: ii.thumburl || "", page: ii.descriptionurl || "",
      caption: untag(md.ObjectName?.value || String(pg.title || "").replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, "")).slice(0, 120),
      credit: [untag(md.Artist?.value), untag(md.LicenseShortName?.value)].filter(Boolean).join(" · ").slice(0, 120) });
  }
  return out;
}

R.media = (root, p) => {
  root.innerHTML = `<div class="md-stage"><div class="md-main"></div><i class="md-scan" aria-hidden="true"></i><i class="md-cross" aria-hidden="true"></i>
    <div class="md-hud"><span class="md-q"></span><span class="md-n"></span></div></div><div class="md-strip"></div><div class="md-cap"></div>`;
  const main = root.querySelector(".md-main"), strip = root.querySelector(".md-strip"), cap = root.querySelector(".md-cap"), nEl = root.querySelector(".md-n");
  root.querySelector(".md-q").textContent = "◎ " + (p.query || p.title || "MEDYA").toLocaleUpperCase("tr");
  let alive = true, cur = -1, timer = 0, items = [];
  const wait = (t) => { main.innerHTML = `<div class="md-wait">${esc(t)}</div>`; };
  const show = (i) => {
    if (!items.length) return;
    cur = (i + items.length) % items.length;
    const m = items[cur];
    main.innerHTML = "";
    if (m.type === "youtube") {
      const b = document.createElement("button");
      b.className = "md-yt"; b.title = "Oynat";
      b.innerHTML = `<img alt="" referrerpolicy="no-referrer" src="${esc(m.thumb)}"><b>▶</b>`;
      b.onclick = () => { main.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${esc(m.id)}?autoplay=1&rel=0&playsinline=1" title="Video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`; stopCycle(); };
      main.appendChild(b);
    } else if (m.type === "video") {
      const v = document.createElement("video");
      Object.assign(v, { src: m.url, controls: true, muted: true, loop: true, playsInline: true, preload: "metadata" });
      if (m.thumb) v.poster = m.thumb;
      v.onplay = () => stopCycle();
      main.appendChild(v);
    } else {
      const im = new Image();
      im.alt = m.caption || ""; im.decoding = "async"; im.referrerPolicy = "no-referrer"; im.src = m.url;
      im.onerror = () => { if (items.length > 1) { items.splice(cur, 1); thumbs(); show(cur); } else wait("RESİM YÜKLENEMEDİ"); };
      main.appendChild(im);
    }
    cap.innerHTML = `${esc(m.caption || p.text || "")}${m.credit ? `<i>${esc(m.credit)}</i>` : ""}${m.page ? ` <a href="${esc(m.page)}" target="_blank" rel="noopener">kaynak ↗</a>` : ""}`;
    nEl.textContent = `${cur + 1}/${items.length}`;
    strip.querySelectorAll(".md-th").forEach((b, k) => b.classList.toggle("on", k === cur));
  };
  const thumbs = () => {
    strip.innerHTML = items.map((m, i) => `<button class="md-th" data-i="${i}" title="${esc(m.caption || "")}"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(m.thumb || (m.type === "image" ? m.url : ""))}">${m.type !== "image" ? "<b>▶</b>" : ""}</button>`).join("");
    strip.querySelectorAll(".md-th").forEach((b) => { b.onclick = () => { stopCycle(); show(+b.dataset.i); }; });
    strip.classList.toggle("hidden", items.length < 2);
  };
  const stopCycle = () => { clearInterval(timer); timer = 0; };
  const render = (list) => {
    items = list.slice();
    thumbs(); show(0);
    // film havası: resimler kendiliğinden sırayla değişir (video oynayınca durur)
    if (items.length > 1 && items.every((m) => m.type === "image")) timer = setInterval(() => alive && show(cur + 1), 6500);
  };
  if (p.items?.length) render(p.items);
  else if (p.query) {
    wait("ARANIYOR · " + p.query);
    searchMedia(p.query, p.media).then((list) => {
      if (!alive) return;
      p.items = list;
      if (list.length) render(list); else wait("SONUÇ YOK · " + p.query);
    }).catch((e) => { if (alive) wait("MEDYA ALINAMADI · " + e.message); });
  } else wait("MEDYA YOK");
  return () => { alive = false; stopCycle(); main.querySelectorAll("video").forEach((v) => v.pause()); };
};

// ------------------------------------------------ Dal paneli: bir programın canlı penceresi (düğme, sürgü, gösterge…)
let dalVer = null;
/** ui.js (2. monitörde os-screen2.js): fn(dal) → { canli, duzenle?, ara? } ya da null (programlar henüz yüklenmedi) */
export function dalPaneli(fn) { dalVer = fn; }
/** Yazı ve parça ölçeği: geniş ekranda uzaktan da okunur */
export const dalOlcek = (root) => (root?.closest?.(".s2-mini") ? 0.72 : root?.closest?.("#s2") ? clamp(innerHeight / 860, 1, 2.2) : !root || root.closest?.(".ws-win, .pn-full") ? clamp(innerHeight / 1180, 0.96, 1.7) : 1.06);
R.dal = (root, p) => {
  let c = null, t = 0, biten = false; const kur = () => { if (biten) return; const x = dalVer?.(p.dal); if (!x) { if (!root.firstChild) root.innerHTML = `<div class="pn-empty">PANEL HAZIRLANIYOR</div>`; t = setTimeout(kur, 400); return; } c = panelCiz(root, x.canli, { ...x, olcek: () => dalOlcek(root) }); };
  kur(); return () => { biten = true; clearTimeout(t); c?.durdur(); root.classList.remove("dp"); };
};
const YER_KEY = "jarvis.dal.yer.v1", yerler = () => { try { return JSON.parse(localStorage.getItem(YER_KEY) || "{}") || {}; } catch { return {}; } };
/** Kullanıcının panele verdiği yer, panel kapanıp açılınca da korunur */
const yerYaz = (id, r) => { const o = yerler(); delete o[id]; o[id] = r.map((v) => Math.round(v * 100) / 100); const k = Object.keys(o); for (const x of k.slice(0, Math.max(0, k.length - 40))) delete o[x]; try { localStorage.setItem(YER_KEY, JSON.stringify(o)); } catch { /* kota */ } };

export function renderPanel(root, p, { compact = false } = {}) {
  root.innerHTML = "";
  root.classList.add("pn-root");
  root.dataset.kind = p.kind;
  root.classList.toggle("compact", compact);
  let stop = null;
  try { stop = (R[p.kind] || R.text)(root, p, { compact }); } catch (e) { root.innerHTML = `<div class="pn-empty">PANEL ÇİZİLEMEDİ: ${esc(e.message)}</div>`; }
  return { destroy() { try { stop?.(); } catch { /* */ } root.innerHTML = ""; } };
}

// ===================================================================== yönetici
const STORE = "jarvis.panels.v1";

/**
 * Panelleri yönetir. Jarvis OS açıksa her panel bir penceredir; telefonda (ve film temalı klasik görünümde) sahnedeki
 * sayfa + sohbette küçük bir satırdır; klasik temada sohbet kartıdır. Aynı id ile gelen panel günceller.
 * workshop: Workshop · addCard(el): sohbete ekler · deck: telefon sahnesi (os-deck.js)
 */
export class PanelHost {
  constructor({ workshop = null, addCard = null, deck = null } = {}) {
    this.ws = workshop;
    this.addCard = addCard;
    this.deck = deck;
    this.panels = new Map();
    this.seq = 0; this.autoSeq = 0;
    this.lastModel = null;
    try { for (const p of JSON.parse(localStorage.getItem(STORE) || "[]")) if (p?.id) this.panels.set(p.id, { p, restored: true, idle: p.kind === "dal" }); } catch { /* */ }
    this.seq = this.panels.size;
    this.codeSeq = Math.max(0, ...[...this.panels.values()].map((e) => parseInt(String(e.p.code || "").slice(2), 10) || 0));
  }

  /** Jarvis'in kendiliğinden açtığı paneller geçicidir: saklanmaz. */
  save() {
    const keep = [...this.panels.values()].filter((e) => !e.closed && !e.p.auto && !String(e.p.dal || "").startsWith("~")).slice(-MAX_PANELS).map((e) => {
      const { spec, ...rest } = e.p;   // 3D tarif büyük olabilir: yalnız küçükse sakla
      return spec && JSON.stringify(spec).length < 60000 ? e.p : rest;
    });
    try { localStorage.setItem(STORE, JSON.stringify(keep)); } catch { /* kota */ }
  }

  /** Şu an ekranda duran paneller (en yeni en sonda) ve sonuncusu. */
  open() { return [...this.panels.values()].filter((e) => !e.closed && !e.restored); }
  last() { return this.open().at(-1) || null; }

  /**
   * Paneli gösterir. o.auto: Jarvis görev sürerken ya da boşta kendisi açtı (sohbete yazılmaz, odağı çalmaz)
   * o.from: kablonun çıktığı pencere
   */
  show(raw, { auto = false, from = "" } = {}) {
    const p = normalizePanel(raw);
    if (p.kind === "blueprint" && p.shape === "model" && !p.spec) {
      if (this.lastModel) p.spec = this.lastModel;
      else p.shape = shapeFor(p.title);
    }
    if (!p.id) p.id = "p" + (++this.seq) + "-" + Date.now().toString(36).slice(-3);
    const prev = this.panels.get(p.id);
    p.code = prev?.p.code || (auto ? "J-" + pad2((this.autoSeq = (this.autoSeq % 99) + 1)) : "P-" + pad2(++this.codeSeq));
    if (raw?.bad) p.bad = true;
    // 2. monitör açıkken bilgi panelleri oraya, işin kendisi ana ekrana
    if (auto) { p.auto = true; if (!p.screen) p.screen = raw.work ? 1 : 2; }
    const e = prev || {};
    e.p = p; e.closed = false; e.restored = false; e.from = from; e.idle = !!raw?.idle || p.kind === "dal";
    this.panels.delete(p.id); this.panels.set(p.id, e);   // en sona (en yeni)
    if (this.ws?.toScreen2?.(p)) { e.s2 = true; if (e.win) { this.ws.removeWindow("pn-" + p.id); e.win = false; } this.save(); return p; }
    e.s2 = false;
    if (this.ws?.on) this.toWindow(e);
    else if (this.deck?.on()) this.toDeck(e);
    else if (!auto) this.toCard(e);
    // çok panel: önce Jarvis'in kendiliğinden açtıkları, sonra en eskiler kapanır
    const live = this.open().sort((a, b) => !!b.p.auto - !!a.p.auto);
    for (const old of live.slice(0, Math.max(0, live.length - MAX_PANELS))) if (old !== e) this.close(old.p.id, { soft: true });
    this.save();
    return p;
  }

  /** Jarvis'in kapattığı (ya da kullanıcının ✕'ladığı) panel; "all" hepsini kapatır. soft: sohbetteki satır/kart kalır. */
  close(id, { soft = false } = {}) {
    const all = !id || id === "all", ids = all ? [...this.panels.keys()] : [id];
    this.ws?.s2Close?.(all ? "all" : id);
    for (const i of ids) {
      const e = this.panels.get(i);
      if (!e) continue;
      e.winCtrl?.destroy(); e.winCtrl = null;
      if (e.win) this.ws?.removeWindow("pn-" + i);
      e.win = false;
      this.deck?.remove(i);
      if (this.fullOf === i) this.exitFull();
      const acikti = !e.closed;
      if (e.p.auto) this.panels.delete(i);
      else if (!soft) { e.cardCtrl?.destroy(); e.cardCtrl = null; e.card?.remove(); e.card = null; this.panels.delete(i); }
      else e.closed = true;
      if (acikti && e.p.kind === "dal") this.onDal?.(e.p.dal);   // panel ekrandan kalktı: canlı değerleri boşuna okunmasın
    }
    this.save();
  }
  /** "Ekranı temizle": ekrandaki bütün paneller kapanır (sohbetteki satırları kalır) → kaç panel. */
  closeAll() { const l = this.open(); for (const e of l) this.close(e.p.id, { soft: true }); return l.length; }

  frame(p, buttons) {
    return `<div class="pn-card${p.bad ? " bad" : ""}" data-kind="${p.kind}"><header class="pn-head"><span class="pn-id">${esc(p.code)}</span><span class="pn-title">${esc(upper(p.title))}</span><span class="pn-kind">${KINDS[p.kind]}</span>
      ${buttons}</header>${p.subtitle ? `<div class="pn-sub">${esc(p.subtitle)}</div>` : ""}<div class="pn-body"></div>${p.note ? `<footer class="pn-foot">${esc(p.note)}</footer>` : ""}</div>`;
  }

  /** Telefon: panel sahnede açılır; Jarvis'in bilerek açtıkları sohbette tek satırla anılır (dokununca geri gelir). */
  toDeck(e) {
    const p = e.p; this.deck.show(e, { auto: !!p.auto }); if (p.auto) return;
    let el = e.card; if (el?.classList.contains("panel")) { e.cardCtrl?.destroy(); e.cardCtrl = null; el.remove(); el = null; }
    if (!el?.isConnected) { el = document.createElement("div"); el.className = "msg panel-chip"; e.card = el; this.addCard?.(el); }
    el.innerHTML = `<button type="button"><b>${esc(p.code)}</b><span>${esc(upper(p.title))}</span><i>${KINDS[p.kind]}</i></button>`;
    el.firstElementChild.onclick = () => { if (!this.panels.has(p.id)) this.panels.set(p.id, e); e.closed = false; if (this.ws?.on) this.toWindow(e); else if (this.deck.on()) this.deck.show(e, { by: "user" }); else this.fullscreen(e); };
  }

  toCard(e) {
    const p = e.p;
    let el = e.card;
    if (!el || !el.isConnected || !el.classList.contains("panel")) {
      el?.remove(); el = document.createElement("div");
      el.className = "msg panel";
      e.card = el;
      this.addCard?.(el);
    }
    el.innerHTML = this.frame(p, `<button class="pn-b" data-a="full" title="Büyüt" aria-label="Büyüt">⤢</button><button class="pn-b" data-a="x" title="Kapat" aria-label="Kapat">✕</button>`);
    e.cardCtrl?.destroy();
    e.cardCtrl = renderPanel(el.querySelector(".pn-body"), p, { compact: true });
    el.querySelector('[data-a="full"]').onclick = () => this.fullscreen(e);
    el.querySelector('[data-a="x"]').onclick = () => this.close(p.id);
  }

  fullscreen(e) {
    const p = e.p; this.exitFull();
    const m = document.createElement("div");
    m.className = "pn-full"; m.innerHTML = this.frame(p, `<button class="pn-b" data-a="x" title="Kapat" aria-label="Kapat">✕</button>`);
    document.body.appendChild(m); this.fullOf = p.id;
    const ctrl = renderPanel(m.querySelector(".pn-body"), p), key = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); this.exitFull(); } };
    this.fullOff = () => { ctrl.destroy(); m.remove(); removeEventListener("keydown", key, true); };
    addEventListener("keydown", key, true);
    m.querySelector('[data-a="x"]').onclick = () => this.exitFull();
    m.addEventListener("click", (ev) => { if (ev.target === m) this.exitFull(); });
  }
  exitFull() { const f = this.fullOff; this.fullOff = null; this.fullOf = ""; f?.(); return !!f; }

  toWindow(e) {
    const p = e.p, auto = !!p.auto, size = panelSize(p).map((v, i) => (auto ? Math.min(v * 0.86, i ? 38 : 31) : v));   // kendiliğinden açılanlar küçük kalır: sahne görünsün
    const body = this.ws.panelWindow({
      id: "pn-" + p.id, title: upper(p.title), code: p.code, kind: KINDS[p.kind], size, position: p.position, soft: auto, idle: e.idle, quiet: false, from: e.from, bad: p.bad,
      ...(p.kind === "dal" ? { kalici: true, rect: yerler()[p.dal], onPlace: (r) => yerYaz(p.dal, r) } : {}),
      subtitle: p.subtitle, note: p.note, onClose: () => { e.winCtrl?.destroy(); e.winCtrl = null; e.win = false; if (p.auto) this.panels.delete(p.id); else e.closed = true; this.onClosed?.(p.id); this.save(); },
    });
    if (!body) return auto ? null : this.toCard(e);
    e.winCtrl?.destroy();
    e.winCtrl = renderPanel(body, p);
    e.win = true;
    if (["list", "table", "stats", "timeline", "code"].includes(p.kind) || (p.kind === "dal" && !yerler()[p.dal])) this.ws.fitPanel("pn-" + p.id);
  }

  /** Jarvis OS açıldı: açık paneller pencere olur (son MAX_PANELS). */
  mount() {
    this.deck?.clear?.();
    for (const e of [...this.panels.values()].filter((x) => !x.closed && !(x.s2 && this.ws?.s2Live?.())).slice(-MAX_PANELS)) { e.restored = false; this.toWindow(e); }
  }

  /** Telefon: programlar yüklenince kapatılmamış Dal panelleri sekmeleriyle geri gelir (Jarvis OS'ta mount açar). */
  dalGeri() { if (this.ws?.on || !this.deck?.on()) return; for (const e of this.panels.values()) if (e.p.kind === "dal" && e.restored && !e.closed) { e.restored = false; this.deck.show(e, { arka: true }); } }

  /** Jarvis OS kapanıyor: pencere çizimleri durur (satırlar sohbette kalır). */
  unmount() {
    for (const [id, e] of [...this.panels]) { e.winCtrl?.destroy(); e.winCtrl = null; e.win = false; if (e.p.auto) this.panels.delete(id); }
  }

  /** 3D model gösterildi: "model" şemaları bunu çizer (büyük çizimi proje sahnesi yapar). */
  model(spec) { if (spec?.parts?.length) this.lastModel = spec; }

  /** Örnek paneller (başlat menüsünden): Jarvis'in neler açabildiğini gösterir. Değerler örnektir ve öyle yazılır. */
  demo() {
    const D = [
      { id: "demo-mesaj", kind: "text", title: "Jarvis · İleti", text: "Masaüstü robot kolunun gövdesini yeniden ölçülendirdim.\nDuvar kalınlığı **2,4 mm** oldu.\n- Ağırlık hedefi korunuyor\n- Sonraki adım: servo yuvasını denemek" },
      { id: "demo-tablo", kind: "table", title: "Malzeme karşılaştırması", columns: ["Malzeme", "Yoğunluk g/cm³", "Dayanım MPa", "Fiyat ₺/kg"], rows: ["Alüminyum 6061 | 2,70 | 310 | 180", "Titanyum Gr5 | 4,43 | 950 | 1450", "Karbon fiber | 1,60 | 600 | 900", "Paslanmaz 316 | 8,00 | 580 | 260"] },
      { id: "demo-grafik", kind: "chart", title: "Güç tüketimi", chart: "line", unit: "W", labels: ["00", "04", "08", "12", "16", "20", "24"], series: [{ name: "Motor", values: [12, 10, 34, 48, 41, 29, 14] }, { name: "Elektronik", values: [6, 6, 9, 11, 10, 8, 6] }] },
      { id: "demo-akis", kind: "graph", title: "Akıllı ev ağı", edges: ["Sensörler -> ESP32 -> MQTT Sunucu", "MQTT Sunucu -> Jarvis", "Jarvis -> Telefon", "Jarvis -> Röle Kartı: komut", "Kamera -> Jarvis"] },
      { id: "demo-sema", kind: "blueprint", title: "Keşif dronu", shape: "drone", position: "left" },
      { id: "demo-gosterge", kind: "stats", title: "Gösterge", items: [{ label: "İşlemci", value: "37%", max: 100 }, { label: "Bellek", value: "11,2", max: 32, unit: "GB" }, { label: "Sıcaklık", value: "54", max: 95, unit: "°C" }, { label: "Ağ", value: "182", unit: "Mb/sn" }] },
    ];
    for (const d of D) this.show({ ...d, note: "Örnek panel: değerler gerçek ölçüm değildir" });
  }
}
