// Jarvis OS v1.7: film düzeni (dağınık yerleşim), komut satırı, KOD penceresi, resim/video paneli, 2. monitör araçları.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { snapZone, tileRects, collageRects, wrapDesk, unsnapRect } = await import("../../jarvis/ui/static/js/os-layout.js");
const { parseCli, execCli, cmdLine, codeFromArgs, fencedCode, CLI_HELP } = await import("../../jarvis/ui/static/js/os-code.js");
const { normalizePanel, youtubeId, mediaItems } = await import("../../jarvis/ui/static/js/panel-spec.js");
const { searchMedia } = await import("../../jarvis/ui/static/js/panels.js");
const { buildTools } = await import("../../jarvis/ui/static/js/tools.js");

const inside = ([x, y, w, h], [ax, ay, aw, ah]) => x >= ax - 1e-6 && y >= ay - 1e-6 && x + w <= ax + aw + 0.11 && y + h <= ay + ah + 0.11;
const overlap = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));

test("yerleşim: yapıştırma bölgeleri, ızgara örtüşmez, masaüstü numarası dolanır", () => {
  assert.equal(snapZone(5, 500, 1920, 1000), "left");
  assert.equal(snapZone(1915, 500, 1920, 1000), "right");
  assert.equal(snapZone(900, 3, 1920, 1000), "max");
  assert.equal(snapZone(4, 20, 1920, 1000), "tl");
  assert.equal(snapZone(900, 500, 1920, 1000), null);
  const R = tileRects(7, [0, 0, 100, 100]);
  assert.equal(R.length, 7);
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) assert.equal(overlap(R[i], R[j]), 0);
  assert.deepEqual([0, 1, 4, 5, -1].map(wrapDesk), [4, 1, 4, 1, 3]);
  assert.deepEqual(unsnapRect([0, 0, 50, 100], [10, 10, 30, 40], 25), [10, 0, 30, 40]);
});

test("dağınık (film) düzen: pencereler alanda kalır, üst üste biner, aynı tohumla aynı sonuç", () => {
  const area = [46.8, 1.5, 52.7, 96];
  const A = collageRects(6, area, 11), B = collageRects(6, area, 11), C = collageRects(6, area, 12);
  assert.deepEqual(A, B, "düzen zıplamaz");
  assert.notDeepEqual(A, C);
  for (const r of A) assert.ok(inside(r, area), `alan dışında: ${r}`);
  let ov = 0;
  for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) ov += overlap(A[i], A[j]);
  assert.ok(ov > 0, "film havası: kenarlar üst üste biner");
  assert.deepEqual(collageRects(0), []);
});

test("komut satırı: Türkçe komutlar masaüstünü yönetir, bilinmeyen satır Jarvis'e gider", async () => {
  assert.deepEqual(parseCli("aç harita"), { cmd: "open", args: ["harita"], raw: "aç harita" });
  assert.equal(parseCli("DÜZEN ızgara").cmd, "arrange");
  assert.equal(parseCli("ekran2").cmd, "screen2");
  assert.equal(parseCli("hava nasıl").cmd, "");
  const calls = [], sent = [];
  const ws = { control: (o) => { calls.push(o); return "tamam"; }, lines: [1, 2], wins: new Map(), vd: 1, state: "idle",
    onCommand: (t) => sent.push(t), openScreen2: async () => "açıldı", fullscreen: () => calls.push({ action: "F11" }) };
  assert.deepEqual(await execCli(ws, "düzen ızgara"), ["✓ tamam"]);
  await execCli(ws, "düzen");
  await execCli(ws, "masaüstü 3");
  await execCli(ws, "taşı terminal 2");
  await execCli(ws, "tam");
  assert.deepEqual(calls.map((c) => [c.action, c.mode || c.target || c.n || ""]), [
    ["arrange", "tile"], ["arrange", "collage"], ["switch_desktop", 3], ["move_to_desktop", "terminal"], ["F11", ""]]);
  assert.equal(calls[3].n, 2);
  assert.deepEqual(await execCli(ws, "ekran2"), ["▸ 2. monitör: açıldı"]);
  assert.deepEqual(await execCli(ws, "hava nasıl"), ["→ Jarvis'e iletildi"]);
  assert.deepEqual(sent, ["hava nasıl"]);
  assert.equal(await execCli(ws, "yardım"), CLI_HELP);
  await execCli(ws, "temizle");
  assert.equal(ws.lines.length, 0);
  const bad = { control: () => { throw new Error("pencere yok: xyz"); } };
  assert.deepEqual(await execCli(bad, "kapat xyz"), ["✗ pencere yok: xyz"]);
});

test("KOD penceresi: araç argümanındaki kod ve yanıttaki çitli kod bulunur; araç çağrısı kabuk satırı olur", () => {
  const sk = "void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {}";
  assert.deepEqual(codeFromArgs("arduino_compile", { sketch: sk }), { text: sk, lang: "cpp", title: "arduino_compile" });
  assert.equal(codeFromArgs("write_file", { path: "app/main.py", content: "import os\nprint(1)\nx = 2" }).lang, "py");
  assert.equal(codeFromArgs("note", { text: "bugün\nhava\ngüzel" }), null, "düz yazı kod sayılmaz");
  assert.equal(codeFromArgs("x", { code: "tek satır" }), null);
  assert.deepEqual(fencedCode("Şöyle:\n```python\nprint('a')\n```\nve\n```\nls -la\n```"), [{ lang: "python", text: "print('a')" }, { lang: "", text: "ls -la" }]);
  assert.equal(cmdLine("os_control", { action: "open_app", target: "web ajanı", n: 0, title: "" }), 'os_control --action=open_app --target="web ajanı" --n=0');
  assert.ok(cmdLine("x", { a: "y".repeat(500) }).length <= 220);
});

test("medya paneli: bağlantılar, YouTube, video; arama yoksa başlık aranır; ekran seçimi", () => {
  assert.equal(youtubeId("https://youtu.be/dQw4w9WgXcQ?t=3"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeId("https://example.com/v.mp4"), "");
  const items = mediaItems(["https://youtu.be/dQw4w9WgXcQ", "javascript:alert(1)", "https://x.test/a.webm", { url: "https://x.test/k.jpg", caption: "Kedi" }]);
  assert.deepEqual(items.map((i) => i.type), ["youtube", "video", "image"]);
  assert.match(items[0].thumb, /^https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\//);
  assert.equal(items[2].caption, "Kedi");
  const p = normalizePanel({ kind: "media", title: "Montaj", urls: ["https://x.test/a.mp4"], screen: 2 });
  assert.equal(p.kind, "media"); assert.equal(p.media, "video"); assert.equal(p.screen, 2); assert.equal(p.items.length, 1);
  const q = normalizePanel({ kind: "resim", title: "Galata Kulesi" });
  assert.equal(q.kind, "media"); assert.equal(q.media, "image"); assert.equal(q.query, "Galata Kulesi"); assert.equal(q.screen, 0);
});

test("resim araması (Wikimedia Commons): özgür görseller, https, video türü süzülür", async () => {
  let url = "";
  const page = (i, mime, u) => ({ index: i, title: `File:X${i}.jpg`, imageinfo: [{ url: u, thumburl: u.replace("/a/", "/t/"), mime, descriptionurl: "https://commons.wikimedia.org/wiki/File:X.jpg",
    extmetadata: { ObjectName: { value: `<b>Kule</b> ${i}` }, Artist: { value: "<a href='#'>Ali</a>" }, LicenseShortName: { value: "CC BY-SA 4.0" } } }] });
  const json = { query: { pages: { 2: page(2, "image/jpeg", "https://up.test/a/2.jpg"), 1: page(1, "image/png", "https://up.test/a/1.png"), 3: page(3, "video/webm", "https://up.test/a/3.webm"), 4: page(4, "image/jpeg", "http://up.test/a/4.jpg") } } };
  const fetchFn = async (u) => { url = u; return { ok: true, json: async () => json }; };
  const imgs = await searchMedia("Galata Tower", "image", { fetchFn });
  assert.match(decodeURIComponent(url), /gsrsearch=Galata Tower filetype:bitmap/);
  assert.match(url, /origin=\*/, "tarayıcıdan anahtarsız CORS");
  assert.deepEqual(imgs.map((m) => m.caption), ["Kule 1", "Kule 2", "Kule 3"], "sıralı, etiketsiz; http olan atlanır");
  assert.equal(imgs[0].url, "https://up.test/t/1.png", "resimde küçük boy (thumburl)");
  assert.equal(imgs[0].credit, "Ali · CC BY-SA 4.0");
  const vids = await searchMedia("mitosis", "video", { fetchFn });
  assert.match(decodeURIComponent(url), /filetype:video/);
  assert.deepEqual(vids.map((m) => [m.type, m.url]), [["video", "https://up.test/a/3.webm"]]);
  await assert.rejects(searchMedia("x", "image", { fetchFn: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
});

test("telefon araçları: show_media paneli, os_control 2. monitör ve dağınık düzen", () => {
  const T = Object.fromEntries(buildTools().map((t) => [t.name, t]));
  const evs = [], ctx = { emit: (e) => evs.push(e) };
  const r = T.show_media.run({ query: "Arduino Uno", note: "kart" }, ctx);
  assert.match(r, /^Medya paneli açıldı: id=medya-arduino-uno · resim/);
  assert.deepEqual([evs[0].type, evs[0].panel.kind, evs[0].panel.query, evs[0].panel.screen], ["panel_show", "media", "Arduino Uno", 0]);
  T.show_media.run({ urls: ["https://youtu.be/dQw4w9WgXcQ", "ftp://x"], media: "video", title: "Montaj", screen: "second" }, ctx);
  assert.deepEqual([evs[1].panel.urls, evs[1].panel.media, evs[1].panel.screen], [["https://youtu.be/dQw4w9WgXcQ"], "video", 2]);
  assert.match(T.show_media.run({}, ctx), /^HATA/);
  assert.match(T.os_control.run({ action: "second_screen" }, ctx), /2\. monitör/);
  T.os_control.run({ action: "arrange" }, ctx);
  T.os_control.run({ action: "arrange", mode: "tile" }, ctx);
  assert.deepEqual(evs.filter((e) => e.type === "os_control").map((e) => e.action + ":" + e.mode), ["second_screen:collage", "arrange:collage", "arrange:tile"]);
  assert.ok(T.os_control.parameters.properties.mode.enum.includes("collage"));
  T.show_panel.run({ kind: "code", title: "radar.ino", text: "void setup() {}", screen: "second" }, ctx);
  assert.equal(evs.at(-1).panel.screen, 2);
});
