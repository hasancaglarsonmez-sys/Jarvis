// Jarvis OS ekranının saf hesapları: dağınık masaüstü ve telefon düzeni, örtülme payları, dünya penceresi, sesle boyama, otomatik paneller.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const js = (f) => import("../../jarvis/ui/static/js/" + f);
const { deskLayout, coverInsets, formOf, splitOf } = await js("os-layout.js");
const { deckKind, deckLayout } = await js("os-deck.js");
const { landAt, sunAt, sunTimes, parsePlace } = await js("os-globe.js");
const { PAINTS, parsePaint, mixCoat, paintNames } = await js("os-paint.js");
const D = await js("os-director.js");

const HOLO = new Set(["atolye", "net", "galeri"]);   // çerçevesiz sahneler: üstlerine pencere biner

test("masaüstü düzeni ekrana sığar, sohbeti hiçbir pencere örtmez, her pencere seçilecek kadar görünür", () => {
  for (const [w, h] of [[1920, 1006], [2560, 1366], [3440, 1366], [1536, 750], [1366, 694], [1180, 746], [1024, 694]]) {
    const o = deskLayout(w, h), split = splitOf(formOf(w, h)) * 100;
    for (const [id, q] of Object.entries(o)) assert.ok(q.vd ? q.rect[0] + q.rect[2] <= split + 0.6 : q.rect[0] >= split - 0.6, `${w}×${h} ${id}: sağ monitör sabit, sol monitör değişir (${q.rect})`);
    for (const [id, q] of Object.entries(o)) assert.ok(q.rect[0] >= 0 && q.rect[1] >= 0 && q.rect[0] + q.rect[2] <= 100.2 && q.rect[1] + q.rect[3] <= 100.2, `${w}×${h} ${id} taşıyor: ${q.rect}`);
    for (const vd of [1, 2, 3, 4]) {
      const on = Object.keys(o).filter((i) => i !== "game" && i !== "orb" && !o[i].shut && (!o[i].vd || o[i].vd === vd)); /* oyun penceresi oyun modunda, küre (orb) konuşurken ve ara sıra açılır */ assert.ok(on.includes("comms") && on.length >= 3, `${w}×${h} masaüstü ${vd}: ${on}`);
      for (const a of on) {
        if (a === "net") continue;   // arkadaki kablolu ağ: öteki pencerelerin aralarından görünür
        const A = o[a].rect, front = on.filter((b) => b !== a && !HOLO.has(b) && (b === "comms" ? a !== "comms" : a !== "comms" && (HOLO.has(a) || o[b].z > o[a].z))); let vis = 0;
        for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) { const x = A[0] + (A[2] * (i + 0.5)) / 40, y = A[1] + (A[3] * (j + 0.5)) / 40; if (!front.some((b) => { const B = o[b].rect; return x > B[0] && x < B[0] + B[2] && y > B[1] && y < B[1] + B[3]; })) vis++; }
        assert.ok(vis / 1600 > (a === "comms" ? 0.999 : 0.38), `${w}×${h} masaüstü ${vd}: ${a} yalnız %${Math.round(vis / 16)} görünüyor`);
      }
    }
  }
});

test("örtülme payı: tek pencere, yan yana pencereler ve köşe", () => {
  const box = [0, 0, 100, 100];
  assert.deepEqual(coverInsets(box, [[80, 0, 30, 60]]), { l: 0, r: 20, t: 0, b: 0 });
  assert.deepEqual(coverInsets(box, [[10, 80, 70, 40]]), { l: 0, r: 0, t: 0, b: 20 });
  // tek başına yetmeyen üç pencere sağ kenarı birlikte örtüyor: kenarın çoğunu kaplayan derinlik alınır
  assert.deepEqual(coverInsets(box, [[90, 2, 20, 30], [95, 34, 20, 30], [88, 66, 20, 30]]), { l: 0, r: 10, t: 0, b: 0 });
  // köşeden binen tek küçük pencere içeriği kaydırmaz; kenara değmeyen de sayılmaz
  assert.deepEqual(coverInsets(box, [[85, 0, 30, 25]]), { l: 0, r: 0, t: 0, b: 0 });
  assert.deepEqual(coverInsets(box, [[30, 30, 20, 60]]), { l: 0, r: 0, t: 0, b: 0 });
});

test("telefon sahnesi: boyuta göre düzen, öndeki pencere ve paneller", () => {
  assert.equal(deckKind(390, 120), "mini"); assert.equal(deckKind(390, 340), "half"); assert.equal(deckKind(390, 700), "full"); assert.equal(deckKind(844, 390), "wide");
  for (const [w, h] of [[390, 120], [390, 340], [390, 700], [844, 390], [1180, 700]]) for (const o of [{}, { gallery: true }, { panels: [{ id: "p1" }], front: "p1" }, { panels: [{ id: "a", auto: true }, { id: "b", auto: true }] }]) {
    const { kind, rects } = deckLayout(w, h, o); assert.ok(rects.main || o.front, `${kind}: proje sahnesi yok`); if (o.front) assert.ok(rects.p1, `${kind}: öndeki panel yok`);
    for (const [id, r] of Object.entries(rects)) assert.ok(r[0] >= 0 && r[0] + r[2] <= 100.5 && r[1] + r[3] <= 100.5 && r[2] > 10 && r[3] > 10, `${kind} ${id}: ${r}`);
  }
});

test("dünya: kara haritası, güneşin yeri ve doğuş-batış", () => {
  for (const [la, lo, land] of [[41, 29, 1], [39, 35, 1], [0, -30, 0], [40, -100, 1], [-25, 135, 1], [-85, 10, 1], [30, -40, 0], [64.9, -18.5, 1], [66, 179.5, 1]]) assert.equal(landAt(la, lo), !!land, `${la}, ${lo}`);
  const near = (d, lat, lon) => { const s = sunAt(new Date(d)); assert.ok(Math.abs(s.lat - lat) < 0.4 && Math.abs(s.lon - lon) < 0.6, `${d}: ${s.lat}, ${s.lon}`); };
  near("2026-06-21T12:00:00Z", 23.44, 0.45); near("2026-12-21T12:00:00Z", -23.44, -0.5); near("2026-03-20T12:00:00Z", 0, 1.85); near("2026-11-03T18:00:00Z", -15.2, -94.1);
  const day = (lat, m) => { const s = sunTimes(lat, 0, new Date(2026, m, 21, 12)); return s && s.set - s.rise; };
  assert.ok(Math.abs(day(0, 5) - 727) < 4 && day(41, 5) > 890 && day(41, 11) < 570, "gün uzunluğu"); assert.equal(day(80, 5), null, "kutup gündüzü");
  assert.deepEqual(parsePlace("40.99, 29.03"), { lat: 40.99, lon: 29.03 }); assert.equal(parsePlace("Kadıköy, İstanbul"), null); assert.equal(parsePlace("120,20"), null); assert.equal(parsePlace(undefined), null);
});

test("sesle boyama: renkler, ikinci renk, tek parça ve gerçek renge dönüş", () => {
  const ids = (t) => { const q = parsePaint(t); return q && (q.real ? "gerçek" : (q.add ? "+" : "") + q.colors.map((c) => c.id).join(",")); };
  for (const [t, w] of [["altın", "altin"], ["altın kırmızı", "altin,kirmizi"], ["+kırmızı", "+kirmizi"], ["biraz mavi ekle", "+mavi"], ["siyaha", "siyah"], ["çeliğe", "celik"], ["gerçek", "gerçek"], ["uçuk eflatun", null], ["", null]]) assert.equal(ids(t), w, t);
  const parts = [{ index: 0, group: 0 }, { index: 1, group: 0, second: true }, { index: 2, group: 1 }, { index: 3, group: 1, lit: true }], [gold, red] = ["altin", "kirmizi"].map((i) => PAINTS.find((p) => p.id === i));
  let c = mixCoat(parts, null, { colors: [gold] }); assert.equal(c.at.size, 3); assert.ok(c.full, "ışıklı parça boyanmaz ama boya tam sayılır"); assert.equal(c.name, "ALTIN"); assert.equal(c.data[3 * 4 + 3], 0);
  c = mixCoat(parts, c, { colors: [red], add: true }); assert.equal(c.at.get(1), red); assert.equal(c.at.get(0), gold); assert.equal(c.name, "ALTIN + KIRMIZI");
  const one = mixCoat(parts, null, { colors: [red] }, { group: 0 }); assert.equal(one.at.size, 2); assert.match(one.name, /^GERÇEK RENK \+ KIRMIZI$/); assert.equal(mixCoat(parts, c, { real: true }), null); assert.equal(paintNames({ colors: [gold, red] }), "Altın ve Kırmızı");
});

test("araç sonuçları kendiliğinden panele dönüşür, değerler gerçek çıktıdan gelir", () => {
  const ids = (l) => l.map((p) => p.id + ":" + p.kind);
  const hava = D.endPanels("weather", {}, { result: "Istanbul: 12°C (hissedilen 10°C), Açık, nem %71, rüzgar 14 km/s\n2026-12-26: 8–13°C\n2026-12-27: 6–11°C" });
  assert.deepEqual(ids(hava), ["hava:stats", "hava-gun:chart"]); assert.deepEqual(hava[0].items.map((i) => i.value), ["12", "10", "71", "14"]);
  assert.deepEqual(ids(D.endPanels("run_code", { language: "python" }, { ok: false, result: "çıkış kodu: 1\n--- hata ---\nNameError: x\n" })), ["cikti:code"]);
  const seri = D.endPanels("serial_read", {}, { result: "[COM5 @ 9600]\nMesafe: 12 cm\nMesafe: 14 cm\nMesafe: 13 cm" }); assert.deepEqual(seri[0].series[0].values, [12, 14, 13]);
  assert.deepEqual(D.endPanels("web_search", {}, { ok: false, result: "internet yok" }), []); assert.equal(D.planPanel({ title: "Kurulum", steps: [{ text: "İndir", status: "done" }, { text: "Kur", status: "active" }] }).items[0].status, "done");
});
