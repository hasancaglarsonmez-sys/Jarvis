import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf, compose, splitFiles, readAttachment, unzipEntry, docxText, FILE_START, MAX_TEXT } from "../../jarvis/ui/static/js/attach.js";
import { makeZip } from "../../jarvis/ui/static/js/zip.js";

const file = (parts, name, type = "") => new File(parts, name, { type });

test("ek türleri: resim, PDF, Word, kod/metin, bilinmeyen", () => {
  assert.equal(kindOf({ name: "IMG_1516.HEIC", type: "" }), "image");
  assert.equal(kindOf({ name: "a.jpg", type: "image/jpeg" }), "image");
  assert.equal(kindOf({ name: "rapor.pdf", type: "application/pdf" }), "pdf");
  assert.equal(kindOf({ name: "ödev.docx", type: "" }), "docx");
  assert.equal(kindOf({ name: "blink.ino", type: "" }), "text");
  assert.equal(kindOf({ name: "veri.csv", type: "text/csv" }), "text");
  assert.equal(kindOf({ name: "x.zip", type: "application/zip" }), "other");
});

test("metin dosyası mesaja eklenir; balonda içerik yerine çip görünür", async () => {
  const a = await readAttachment(file(["void setup(){}\nvoid loop(){}\n"], "blink.ino"));
  assert.equal(a.kind, "text");
  const img = { kind: "image", name: "foto.jpg", mime: "image/jpeg", data: "AAAA" };
  const { text, media } = compose("Bu kodda hata var mı?", [a, img]);
  assert.ok(text.startsWith("Bu kodda hata var mı?"));
  assert.ok(text.includes(FILE_START) && text.includes("void loop(){}"), "kod modele gitmeli");
  assert.deepEqual(media.map((m) => m.mime), ["image/jpeg"]);
  const s = splitFiles(text);
  assert.equal(s.text, "Bu kodda hata var mı?");
  assert.deepEqual(s.files, [{ name: "blink.ino", lines: 2 }, { name: "foto.jpg", lines: 0 }]);
  assert.equal(compose("", [img]).text.split("\n")[0], "Bu görsele bak.");
  assert.equal(compose("", [a]).text.split("\n")[0], "Bu dosyayı incele.");
});

test("PDF modele olduğu gibi gider; ikili ve çok büyük dosya açıklamalı hata verir", async () => {
  const pdf = await readAttachment(file(["%PDF-1.4 deneme"], "rapor.pdf", "application/pdf"));
  assert.equal(pdf.mime, "application/pdf");
  assert.equal(Buffer.from(pdf.data, "base64").toString(), "%PDF-1.4 deneme");
  await assert.rejects(readAttachment(file([new Uint8Array([0, 1, 2, 3, 0, 5, 6, 0, 7, 8, 0, 0])], "program.exe")), /okunamıyor/);
  const big = { name: "dev.pdf", type: "application/pdf", size: 11 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(0) };
  await assert.rejects(readAttachment(big), /çok büyük/);
  const long = await readAttachment(file(["a".repeat(MAX_TEXT + 50)], "uzun.txt", "text/plain"));
  assert.ok(long.text.length < MAX_TEXT + 200 && long.text.includes("ilk 60000 karakter"));
});

test("Word (.docx) metni çıkarılır (sıkıştırmasız ve sıkıştırılmış)", async () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Merhaba</w:t></w:r><w:r><w:tab/><w:t>Jarvis &amp; ekip</w:t></w:r></w:p><w:p><w:r><w:t>İkinci satır</w:t></w:r></w:p></w:body></w:document>';
  assert.equal(docxText(xml), "Merhaba\tJarvis & ekip\nİkinci satır");
  const zip = makeZip([{ name: "[Content_Types].xml", content: "<x/>" }, { name: "word/document.xml", content: xml }]);
  const a = await readAttachment(file([zip], "ödev.docx"));
  assert.equal(a.kind, "text");
  assert.ok(a.text.includes("İkinci satır"));
  // deflate ile sıkıştırılmış girdi (Word'ün kaydettiği gibi)
  const raw = new TextEncoder().encode(xml);
  const comp = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  // makeZip sıkıştırmaz: aynı yapıyı deflate'li elle kur
  const name = new TextEncoder().encode("word/document.xml");
  const lh = new Uint8Array(30 + name.length), ch = new Uint8Array(46 + name.length), e = new Uint8Array(22);
  const L = new DataView(lh.buffer), C = new DataView(ch.buffer), E = new DataView(e.buffer);
  L.setUint32(0, 0x04034b50, true); L.setUint16(8, 8, true); L.setUint32(18, comp.length, true); L.setUint32(22, raw.length, true); L.setUint16(26, name.length, true); lh.set(name, 30);
  C.setUint32(0, 0x02014b50, true); C.setUint16(10, 8, true); C.setUint32(20, comp.length, true); C.setUint32(24, raw.length, true); C.setUint16(28, name.length, true); C.setUint32(42, 0, true); ch.set(name, 46);
  E.setUint32(0, 0x06054b50, true); E.setUint16(8, 1, true); E.setUint16(10, 1, true); E.setUint32(12, ch.length, true); E.setUint32(16, lh.length + comp.length, true);
  const buf = new Uint8Array([...lh, ...comp, ...ch, ...e]);
  assert.equal(new TextDecoder().decode(await unzipEntry(buf.buffer, "word/document.xml")), xml);
});
