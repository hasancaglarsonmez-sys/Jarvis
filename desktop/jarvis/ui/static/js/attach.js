// Jarvis'e eklenen dosyalar: resim (küçültülmüş JPEG), PDF (modele olduğu gibi), Word (.docx metni),
// metin/kod dosyaları (içerik mesaja eklenir). Sohbette, Canlı Mod'da, PC'de ve telefonda aynı biçim.

export const MAX_PDF = 10 * 1024 * 1024;     // Gemini satır içi sınırı ve PC bağlantısı için
export const MAX_TEXT = 60000;               // mesaja eklenen dosya metni (karakter)
export const MAX_FILES = 4;
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|ya?ml|toml|ini|cfg|conf|log|py|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|c|h|cpp|hpp|cc|ino|java|kt|swift|go|rs|rb|php|sh|bat|ps1|sql|lua|m|r|tex|srt|vtt|gcode|nc|scad|kicad_sch|kicad_pcb|net|cir|sp|v|vhd|svg|env|gitignore)$/i;
export const FILE_START = "----- DOSYA BAŞI -----", FILE_END = "----- DOSYA SONU -----";

const ext = (name) => (/\.([a-z0-9_]+)$/i.exec(name || "")?.[1] || "").toLowerCase();
export function kindOf(file) {
  const t = String(file.type || "").toLowerCase(), n = file.name || "";
  if (t.startsWith("image/") || /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif|tiff?)$/i.test(n)) return t === "image/svg+xml" ? "text" : "image";
  if (t === "application/pdf" || /\.pdf$/i.test(n)) return "pdf";
  if (/\.docx$/i.test(n) || t.includes("wordprocessingml")) return "docx";
  if (t.startsWith("text/") || /json|xml|javascript|x-sh|x-python|yaml|csv/.test(t) || TEXT_EXT.test(n)) return "text";
  return "other";
}

const toB64 = (buf) => {
  const b = new Uint8Array(buf); let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
};

async function decodeImage(file) {
  // createImageBitmap bazı iPhone fotoğraflarını (HEIC) açamaz: <img> ile ikinci deneme
  try { return await createImageBitmap(file); } catch { /* */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch { return null; } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

async function readImage(file) {
  const img = await decodeImage(file);
  const w = img?.width || img?.naturalWidth, h = img?.height || img?.naturalHeight;
  if (!img || !w || !h) throw new Error(`"${file.name || "resim"}" açılamadı. Fotoğrafı JPEG/PNG olarak gönderin (Ayarlar → Kamera → Biçimler → En Uyumlu).`);
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.82);
  return { kind: "image", name: file.name || "resim.jpg", mime: "image/jpeg", data: url.split(",")[1] };
}

/** Küçük ZIP okuyucu (yalnızca .docx metni için): adı verilen girdinin baytları. */
export async function unzipEntry(buf, want) {
  const b = new Uint8Array(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("ZIP değil");
  let p = dv.getUint32(eocd + 16, true);
  const n = dv.getUint16(eocd + 10, true), dec = new TextDecoder();
  for (let k = 0; k < n && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name !== want) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = b.subarray(start, start + size);
    if (method === 0) return raw;
    if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error("sıkıştırma desteklenmiyor");
    const out = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(out).arrayBuffer());
  }
  return null;
}

export function docxText(xml) {
  return xml.replace(/<w:tab\/>/g, "\t").replace(/<w:br[^>]*\/>/g, "\n").replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n").trim();
}

function clip(text, name) {
  const t = String(text).replace(/\r\n?/g, "\n");
  return t.length > MAX_TEXT ? t.slice(0, MAX_TEXT) + `\n…(${name}: ilk ${MAX_TEXT} karakter gönderildi, dosya daha uzun)` : t;
}

/** Bir dosyayı ek nesnesine çevirir. Desteklenmiyorsa ya da açılamıyorsa Türkçe açıklamalı hata atar. */
export async function readAttachment(file) {
  const name = file.name || "dosya", kind = kindOf(file);
  if (kind === "image") return readImage(file);
  if (kind === "pdf") {
    if (file.size > MAX_PDF) throw new Error(`"${name}" çok büyük (${(file.size / 1048576).toFixed(1)} MB). PDF en çok 10 MB olabilir.`);
    return { kind: "pdf", name, mime: "application/pdf", data: toB64(await file.arrayBuffer()) };
  }
  if (kind === "docx") {
    const xml = await unzipEntry(await file.arrayBuffer(), "word/document.xml").catch(() => null);
    if (!xml) throw new Error(`"${name}" okunamadı. Word belgesini PDF olarak kaydedip gönderin.`);
    return { kind: "text", name, text: clip(docxText(new TextDecoder().decode(xml)), name) };
  }
  if (kind === "text" || file.size < 400000) {
    const text = await file.text();
    // ikili dosya (ör. .zip, .exe) metin gibi okunmasın
    const bad = (text.slice(0, 4000).match(/[\u0000-\u0008\u000e-\u001f\ufffd]/g) || []).length;
    if (kind === "text" || bad < 4) return { kind: "text", name, text: clip(text, name) };
  }
  throw new Error(`"${name}" türü (.${ext(name) || "?"}) okunamıyor. Resim, PDF, Word (.docx) ya da metin/kod dosyası gönderin.`);
}

/**
 * Yazılan söz + ekler → modele gidecek metin ve medya (resim/PDF).
 * Metin dosyaları içerikleriyle, resim/PDF'ler adlarıyla metne işaretlenir; sohbet balonu bunları çip olarak gösterir.
 */
export function compose(text, atts = []) {
  const lines = [], media = [];
  for (const a of atts) {
    if (a.kind === "text") lines.push(`[📎 ${a.name}]\n${FILE_START}\n${a.text}\n${FILE_END}`);
    else { lines.push(`[📎 ${a.name}]`); media.push({ data: a.data, mime: a.mime, name: a.name }); }
  }
  const base = String(text || "").trim() || (atts.every((a) => a.kind === "image") ? "Bu görsele bak." : atts.length > 1 ? "Bu dosyaları incele." : "Bu dosyayı incele.");
  return { text: lines.length ? `${base}\n\n${lines.join("\n\n")}` : base, media };
}

const BLOCK = new RegExp(`^\\[📎 ([^\\]\\n]{1,200})\\](?:\\n${FILE_START}\\n[\\s\\S]*?\\n${FILE_END})?$`, "gm");
/** Sohbet balonu için: dosya içeriklerini metinden ayırır → {text, files:[{name, lines}]} */
export function splitFiles(text) {
  const files = [];
  const rest = String(text || "").replace(BLOCK, (m, name) => {
    const body = m.includes(FILE_START) ? m.slice(m.indexOf(FILE_START) + FILE_START.length, m.lastIndexOf(FILE_END)) : "";
    files.push({ name, lines: body ? body.trim().split("\n").length : 0 });
    return "";
  }).trim();
  return { text: rest, files };
}
