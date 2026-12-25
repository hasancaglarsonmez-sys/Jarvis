// Jarvis'in açtığı ekran panelleri: biçim düzeltme, yerleşim, akış şeması, tel kafes çizim, renklendirme.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KINDS, LIMITS, MAX_PANELS, parseNum, normStatus, normalizePanel, panelSize, placeRect, layoutGraph,
  wireModel, presetSpec, shapeFor, cleanId, SHAPES,
} from "../../jarvis/ui/static/js/panel-spec.js";
import { highlight } from "../../jarvis/ui/static/js/panels.js";

test("sayılar Türkçe ve İngilizce biçimde okunur", () => {
  assert.deepEqual(["1.234,5", "3,5", "%45", "12 km", "1,234.5", "1.234", "yok", "-2.500,0"].map(parseNum), [1234.5, 3.5, 45, 12, 1234.5, 1.234, null, -2500]);
  assert.equal(normStatus("tamam"), "done");
  assert.equal(normStatus("sürüyor"), "active");
  assert.equal(normStatus("hata"), "fail");
});

test("tablo: satır metinleri hücrelere bölünür, sayı sütunları bulunur", () => {
  const p = normalizePanel({ kind: "tablo", title: "Malzeme", rows: ["Malzeme | Yoğunluk | Fiyat", "|---|---|---|", "Alüminyum | 2,70 | 180 ₺", "Titanyum | 4,43 | 1.450 ₺"] });
  assert.equal(p.kind, "table");
  assert.deepEqual(p.columns, ["Malzeme", "Yoğunluk", "Fiyat"]);
  assert.equal(p.rows.length, 2, "başlık ve markdown çizgisi satır sayılmaz");
  assert.deepEqual(p.numeric, [false, true, true]);
});

test("akış şeması: zincirler ve etiketler, ESP-32 bölünmez", () => {
  const p = normalizePanel({ kind: "graph", title: "Ev", edges: ["Sensör -> ESP-32 -> Röle", "ESP-32 -> Bulut: MQTT", "Bulut → Telefon"] });
  assert.deepEqual(p.nodes.map((n) => n.label), ["Sensör", "ESP-32", "Röle", "Bulut", "Telefon"]);
  const lbl = p.edges.find((e) => e.label);
  assert.equal(lbl.label, "MQTT");
  const L = layoutGraph(p.nodes, p.edges);
  const x = (label) => L.pos[p.nodes.find((n) => n.label === label).id][0];
  assert.ok(x("Sensör") < x("ESP-32") && x("ESP-32") < x("Röle") && x("Bulut") < x("Telefon"), "akış soldan sağa");
  // döngü olsa da yerleşim biter
  const c = normalizePanel({ kind: "graph", edges: ["A -> B -> C -> A"] });
  const LC = layoutGraph(c.nodes, c.edges);
  assert.equal(Object.keys(LC.pos).length, 3);
});

test("grafik, liste, gösterge, zaman çizelgesi", () => {
  const ch = normalizePanel({ kind: "chart", chart: "line", labels: ["a", "b", "c"], series: [{ name: "x", values: ["1,5", 2, "3"] }] });
  assert.equal(ch.chart, "line");
  assert.deepEqual(ch.series[0].values, [1.5, 2, 3]);
  const li = normalizePanel({ kind: "list", items: ["✓ Kartı bağla", "▶ Kodu yükle | 2 dk", "Test et"] });
  assert.deepEqual(li.items.map((i) => i.status), ["done", "active", ""].map((s) => s || li.items[2].status));
  assert.equal(li.items[1].value, "2 dk");
  const st = normalizePanel({ kind: "stats", items: [{ label: "CPU", value: "37%", max: 100 }] });
  assert.equal(st.items[0].num, 37);
  const tl = normalizePanel({ kind: "timeline", items: [{ label: "Tasarım", value: 2 }, { label: "Baskı", value: 3 }] });
  assert.deepEqual(tl.items.map((i) => [i.start, i.end]), [[0, 2], [2, 5]]);
});

test("sınırlar ve bilinmeyen tür", () => {
  const big = normalizePanel({ kind: "table", rows: Array.from({ length: 500 }, (_, i) => `${i} | ${i * 2}`), columns: ["a", "b"] });
  assert.equal(big.rows.length, LIMITS.rows);
  const t = normalizePanel({ kind: "bilinmeyen", text: "merhaba" });
  assert.equal(t.kind, "text");
  assert.ok(KINDS[normalizePanel("düz metin").kind]);
  assert.equal(cleanId("Malzeme Tablosu!"), "malzeme-tablosu");
  assert.equal(MAX_PANELS, 8);
});

test("yerleşim: en az örten boş yer, sohbet ve diğer paneller korunur", () => {
  const comms = { rect: [34, 50, 32, 50], weight: 9 };
  const decor = { rect: [0, 0, 100, 100], weight: 0.5 };
  const r = placeRect([30, 40], [decor, comms], "auto");
  const ov = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  assert.equal(ov(r, comms.rect), 0, "sohbeti örtmez");
  assert.ok(r[0] + r[2] > 60 && r[1] < 5, "tercih: sağ üst");
  const l = placeRect([30, 40], [decor], "left");
  assert.ok(l[0] < 2 && l[1] < 2);
  // yer kalmazsa küçülür
  const full = [{ rect: [0, 0, 100, 60], weight: 8 }, { rect: [0, 60, 60, 40], weight: 8 }];
  const s = placeRect([50, 50], full, "auto");
  assert.ok(s[2] < 50 && s[3] < 50, "panel küçüldü");
  assert.equal(ov(s, full[0].rect) + ov(s, full[1].rect) < 0.5 * s[2] * s[3], true);
  assert.deepEqual(placeRect([30, 30], [], "full"), [1, 1, 98, 98]);
  const [w, h] = panelSize(normalizePanel({ kind: "stats", items: [1, 2, 3, 4].map((i) => ({ label: "s" + i, value: i })) }));
  assert.ok(w >= 30 && h <= 24, "4 gösterge tek sıra");
});

test("tel kafes: hazır şemalar ve 3D tarif çizilir", () => {
  for (const s of SHAPES.filter((x) => x !== "auto" && x !== "model")) {
    const m = wireModel(presetSpec(s));
    assert.ok(m.lines.length > 4, s + " çizgisi var");
    assert.ok(m.anchors.length >= 2, s + " etiketleri var");
    assert.ok(m.radius > 0 && Number.isFinite(m.center[0]));
  }
  const spec = { name: "Masa", parts: [
    { id: "top", shape: "box", size: [120, 4, 60], pos: [0, 74, 0], label: "Tabla" },
    { id: "leg", shape: "cylinder", radius: 2, height: 72, pos: [55, 36, 25], mirror: ["x", "z"], label: "Ayak" },
  ] };
  const m = wireModel(spec);
  assert.ok(m.instances >= 5, "aynalanan ayaklar 4 kopya + tabla");
  assert.deepEqual(m.anchors.filter((a) => a.labeled).map((a) => a.label).sort(), ["Ayak", "Tabla"]);
  assert.equal(shapeFor("Arduino hava istasyonu"), "chip");
  assert.equal(shapeFor("dört pervaneli drone"), "drone");
});

test("kod renklendirme: yorum, metin, sayı, anahtar kelime; HTML kaçar", () => {
  assert.equal(highlight("const x = 5; // not"), '<i class="k">const</i> x = <i class="n">5</i>; <i class="c">// not</i>');
  assert.equal(highlight("#include <Servo.h>"), '#<i class="k">include</i> &lt;Servo.h&gt;');
  assert.equal(highlight("x = 1  # yorum"), 'x = <i class="n">1</i>  <i class="c"># yorum</i>');
  assert.ok(highlight('print("<b>")').includes("&lt;b&gt;"));
});
