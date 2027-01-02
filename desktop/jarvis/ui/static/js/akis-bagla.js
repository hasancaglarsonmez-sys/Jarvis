// Proje akışını (akis.js) uygulamaya bağlar: ekrandaki proje, projenin dosyası, film odaları, ses, üretim çıktıları.
// Projeler bilgisayardaysa kayıt onun çalışma klasöründedir (tools/proje_kayit.py); telefon tek başınaysa telefonun kendi deposundadır. Mantık ikisinde aynıdır.

import { Akis } from "./akis.js";
import { safeName } from "./circuit.js";
import { sade } from "./dal/deger.js";
import { check, loadParts, parts } from "./maker/check.js";
import { findProject } from "./os-projects.js";
import { fs } from "./store.js";

const bekle = (ms) => new Promise((r) => setTimeout(r, ms)), kare = () => new Promise((r) => (typeof requestAnimationFrame === "function" && !document.hidden ? requestAnimationFrame(() => r()) : setTimeout(r, 30)));
const v2 = (n) => "V" + String(n).padStart(2, "0"), TASINMAZ = /^(?:jarvis\.json|notlar\.md|(?:render|uretim|build)\/)/, parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const dataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("resim okunamadı")); r.readAsDataURL(blob); });
const resimAdi = (ad, n, uz) => `${String(ad).replace(/[^\p{L}\p{N}-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "render"}_${v2(n).toLowerCase()}.${uz}`;

/** Telefonun kendi deposu: bilgisayardaki proje_kayit.py ile aynı işler */
export const cihazDeposu = {
  async ac({ ad, temel = "", tur = "arduino" }) {
    ad = String(ad || "").replace(/[\x00-\x1f<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60); if (!ad) return { hata: "projenin adı yok" }; const ust = temel ? temel.split("/").slice(0, -1).join("/") : ["arduino", "pi", "3d"].includes(tur) ? tur : "arduino", yol = (ust ? ust + "/" : "") + safeName(ad), var_ = await fs.list(yol);
    if (var_.length) return { yol, ad: parse(await fs.read(`${yol}/project.json`))?.name || ad, var: true }; if (!temel) { await fs.write(`${yol}/project.json`, JSON.stringify({ name: ad, bos: true }, null, 1)); return { yol, ad, var: false }; }
    const L = (await fs.list(temel)).map((f) => ({ ad: f.path.slice(temel.length + 1), m: f.content })).filter((f) => !TASINMAZ.test(f.ad)), ino = L.filter((f) => /^[^/]+\.ino$/.test(f.ad)), eski = temel.split("/").pop(), es = parse(L.find((f) => f.ad === "project.json")?.m) || {}, yeni = yol.split("/").pop(); if (!L.length) return { hata: "temel alınacak proje bulunamadı" };
    const ana = ino.find((f) => f.ad === eski + ".ino") || (ino.length === 1 ? ino[0] : null); for (const f of L) { let a = f.ad, m = f.m; if (f === ana) a = yeni + ".ino"; else if (a === "wokwi.toml" && ana) m = m.replace(`build/${ana.ad}`, `build/${yeni}.ino`); else if (a === "project.json") m = JSON.stringify({ ...es, name: ad, temel: es.name || eski }, null, 1); else if (a === "README.md" && m.startsWith(`# ${es.name || eski}`)) m = `# ${ad}` + m.slice((es.name || eski).length + 2); await fs.write(`${yol}/${a}`, m); }
    return { yol, ad, var: false };
  },
  async oku(yol) { return parse(await fs.read(`${yol}/jarvis.json`)); },
  async yaz(yol, kayit, notlar) { await fs.write(`${yol}/jarvis.json`, JSON.stringify(kayit, null, 1)); await fs.write(`${yol}/notlar.md`, notlar); },
  async resim(yol, ad, veri) { await fs.write(`${yol}/render/${ad}`, veri); return { dosya: `render/${ad}` }; },
  async uret(yol, D) { for (const f of await fs.list(`${yol}/uretim`)) await fs.remove(f.path); let n = 0, boy = 0; for (const [ad, v] of Object.entries(D)) { const m = typeof v === "string" ? v : `data:application/octet-stream;base64,${v.b64}`; if ((boy += m.length) > 14e6) break; await fs.write(`${yol}/uretim/${ad}`, m); n++; } return { klasor: `${yol}/uretim`, dosya: n }; },
};
/** İki kaydın birleşimi: yeni olanın her şeyi, ötekinin eksik notları (telefonda ve bilgisayarda ayrı ayrı not alınmış olabilir) */
export function birles(a, b) {
  if (!a || !b) return a || b; const [y, e] = (a.an || 0) >= (b.an || 0) ? [a, b] : [b, a], N = new Map([...(e.notlar || []), ...(y.notlar || [])].map((n) => [n.z, n])); return { ...y, notlar: [...N.values()].sort((p, q) => p.z - q.z).slice(-200) };
}
/** 3D baskının kabaca süresi (dakika): duvarlar dolu, içi yüzde 20; ev tipi yazıcı saniyede yaklaşık 7 mm³ döker */
export function baskiSuresi(parca) {
  const P = (parca || []).filter((q) => q.cm3 > 0 && !/^(?:pcb|glass|rubber|led|energy)$/.test(q.malzeme)), B = P.some((q) => q.baski) ? P.filter((q) => q.baski) : P; let mm3 = 0; for (const q of B) { const duvar = Math.min(q.cm3, q.alan * 0.12); mm3 += (duvar + (q.cm3 - duvar) * 0.2) * 1000; } return (mm3 / 7 / 60) * 1.25;
}
const yaz = (s) => (typeof s === "string" ? s : [s?.t, s?.d].filter(Boolean).join(": "));
const csv = (L) => "\ufeff" + L.map((r) => r.map((x) => { const s = String(x ?? ""); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(";")).join("\r\n") + "\r\n";   // Excel'in Türkçe ayarı noktalı virgül bekler

/** Jarvis'in kendi pencereleriyle aynı adı taşıyan projeler "… projesini göster" diye açılır */
const GENEL = /^(?:hava|saat|takvim|ajanda|not|notlar|harita|dunya|ekran|pencere|pencereler|ayarlar|panel|paneller|haber|haberler|kamera|muzik|ses|proje|projeler|dal|dallar|sistem|devre|govde|kod|terminal|model|kure|radar)$/;
/**
 * o: { host, bench(), depo() → projeler bilgisayardaysa PCBackend | null, kopru(): Dal köprüsü, dal(): Dallar, dalAcik(): dallı pencereler gösterilebilir mi, sahne(): proje sahnesini öne getirir,
 *      gorunur(): çizim ekranda mı, panel(p), zeka(), canli(): Canlı Mod açık mı, dinle(): mikrofonu açar, hitap() }
 */
export function akisKur(o) {
  const B = () => o.bench?.(), H = () => o.kopru(), pc = () => o.depo(), istek = (body, timeout = 60e3) => pc().api("/api/projects/kayit", { method: "POST", body, timeout }); let guc = { k: "", ma: 0 };
  const satir = () => { const b = B(), p = b?.prj; return p && !p.sample && !p.draft ? p.src || b.list[b.i] || null : null; };
  /** Devrenin çektiği akım (proje denetçisinin hesabı) */
  const akim = (p) => { const c = p.circuit || p.net, k = `${p.id}|${p.files?.length}`; if (!c || !parts()?.boards?.[c.board]) return 0; if (guc.k === k) return guc.ma; guc = { k, ma: 0 }; try { const r = check({ board: c.board, components: c.comps, connections: c.conns, code: (p.code || []).map((x) => x.text).join("\n"), libraries: p.libs || [] }); guc.ma = Math.max(0, ...r.power.map((x) => x.ma || 0)); } catch { /* denetlenemedi */ } return guc.ma; };
  const govdeye = async () => { const b = B(), c = b?.bedenC(); if (c && b.at !== c) await b.face("body", { by: "" }); return b; };
  const oda = async (ad, x) => { const b = await govdeye(); if (!b?.prj || (!b.sc && ad !== "not") || !o.gorunur()) return null; o.sahne(); b.tut(); return b.odaAc(ad, x); };

  const akis = new Akis({
    pc: !!o.host, hitap: o.hitap, zeka: o.zeka,
    proje() {
      const b = B(), p = b?.prj; if (!p) return null; const s = satir(), c = b.bedenC(), kod = (p.code || []).find((x) => /\.ino$/i.test(x.name)) || p.code?.[0], N = (c?.prj.dims || p.dims || []).map((v) => Math.round(v)), ma = akim(p);
      return { ad: p.name, yol: s?.path || "", ornek: !!p.sample, taslak: !!p.draft, cizilir: !!(c?.sc ? !c.sc.flat : c || (b.sc && !b.sc.flat)), boyali: !!(c || b.at)?.coat, kat: (c || b.at)?.kat || [], parca: b.parcalar(), olcu: N.length === 3 ? N : null, kod: kod?.text || "", kart: (p.circuit || p.net)?.layout?.boardName || "", guc: ma ? { ma } : null, bom: (p.bom || []).length, adim: (p.steps || []).length, tur: s?.kind || "arduino" };
    },
    kat: () => { const b = B(); return (b?.bedenC() || b?.at)?.kat || []; },
    async hazirla() { const b = B(); if (!b) return; if (!b.list.length) await b.refresh("", { quiet: true }).catch(() => {}); const c = b.bedenC(); if (c && !c.sc) await b.scene(c).catch(() => {}); await loadParts().catch(() => {}); },
    parcaBul: (s) => { const b = B(), c = b?.bedenC(), q = c?.sc ? b.findPart(s, c.sc) : null; return q?.name || ""; },
    async bul(ad) { const b = B(), i = b ? findProject(b.list, ad) : -1, p = b?.list[i]; return p ? { yol: p.path, ad: p.name, tur: p.kind } : null; },
    /** Tam adıyla (sonundaki -i, -yi eki sayılmadan) söylenen proje → { yol, ad } */
    async tam(s) { const b = B(); if (b && !b.list.length) await b.refresh("", { quiet: true }).catch(() => {}); const q = sade(s).replace(/['’]/g, ""); let iyi = null; for (const p of b?.list || []) { if (p.sample || !p.path) continue; for (const ad of [sade(p.name), sade(p.path.split("/").pop().replace(/_/g, " "))]) if (ad.length > 2 && !GENEL.test(ad) && q.startsWith(ad) && /^(?: ?[yn]?[iu])?$/.test(q.slice(ad.length)) && (!iyi || ad.length > iyi.n)) iyi = { yol: p.path, ad: p.name, n: ad.length }; } return iyi; },
    async goster(ad) { const b = B(), i = b ? findProject(b.list, ad) : -1; if (i < 0) return false; await b.select(i, { by: "user" }); o.sahne(); return true; },

    // ------------------------------------------------ dosya
    async ac(x) { const r = await (pc() ? istek({ islem: "ac", ad: x.ad, temel: x.temel || "", tur: x.tur || "" }) : cihazDeposu.ac(x)).catch((e) => ({ hata: e.message })); if (r?.yol) { const b = B(); await b?.refresh(r.yol, { quiet: true }).catch(() => {}); o.sahne(); } return r; },
    oku: async (yol) => (pc() ? (await istek({ islem: "oku", yol }, 9000)).kayit : cihazDeposu.oku(yol)),
    yaz: async (yol, kayit, notlar) => { await (pc() ? istek({ islem: "yaz", yol, kayit, notlar }, 15000) : cihazDeposu.yaz(yol, kayit, notlar)); },
    degisti: (yol, k) => { const b = B(); if (!b) return; b.kayitlar.set(yol, k); b.onChange(b, "kayit"); },

    // ------------------------------------------------ ekran
    async yapilandir({ m, parca, ad }) {
      const b = await govdeye(), d = o.dal?.(), t = (s) => `"${String(s).replace(/["“”{}]/g, "'")}"`; if (!b?.sc) return { hata: `Proje ekranda değil, ${o.hitap()}.` }; b.tut(); const duz = async () => { await b.cmd("paint", { color: m.soz, part: parca || "", lines: true, akis: true }); return {}; };
      if (!d || !o.dalAcik()) { o.sahne(); return duz(); } const r = await d.calistir({ ad: m.ad, kod: `dal ${t(m.ad)}\nproje ${t(ad)} + malzeme ${m.soz} → yapılandır${parca ? ` parça=${t(parca)}` : ""}` }, { elle: true }); if (r.ok) return {}; if (r.durduruldu) return { kesildi: true }; return duz();
    },
    async sahne(ad, x = {}) {
      if (ad === "not") { oda("not", x); return {}; } if (x.bak) { oda("galeri", x); return {}; }
      if (ad === "yerlestir") return (await oda(ad, x)) || {};
      if (ad === "boya") { const surer = oda(ad, x), b = await govdeye(), sur = () => b.cmd("paint", { color: x.soz, part: x.parca || "", akis: true }); if (!b?.sc) return { hata: `Proje ekranda değil, ${o.hitap()}.` }; if (!o.gorunur()) { await sur(); return {}; } await bekle(1500); if (b.oda?.ad !== "boya") return { kesildi: true }; const r = await sur(); if (r?.ok === false) return { hata: r.text }; return (await surer) || {}; }
      return render(ad, x);
    },
    geri: async (s) => { const b = await govdeye(); o.sahne(); b.tut(); b.kaplaKat(s.kat || []); },
    panel: o.panel, sureTahmin: () => baskiSuresi(B()?.parcalar() || []),

    // ------------------------------------------------ üretim
    uret: (yol, x) => uret(yol, x),

    // ------------------------------------------------ söz
    async soyle(metin, { dinle = false } = {}) { await H().soyle(metin); if (dinle && akis.sesli && !o.canli()) o.dinle?.(); },
    dusun: (istem) => H().dusun(istem), ajanda: () => H().ajanda(), notDefteri: async (t) => { const L = await H().hafiza.ekle("notlar", t); return L?.length || 0; },
    async yap(is, ad = "", yol = "") { const r = await H().arac("make_project", { request: is, ...(ad ? { name: ad } : {}), ...(yol ? { project: yol.split("/").pop() } : {}) }).catch((e) => ({ ok: false, text: e.message })); await bekle(600); await H().soyle(r.ok ? `${ad || akis.P()?.ad || "Proje"} hazır, ${o.hitap()}. Ekranda.` : `Yapamadım, ${o.hitap()}. ${String(r.text || "").replace(/^HATA:\s*/, "").split("\n")[0].slice(0, 200)}`); },
  });

  /** Render: resim ekran dışında geçiş geçiş çizilir (odadaki çubuk bunu gösterir), projenin render klasörüne yazılır */
  async function render(ad, x) {
    const b = await govdeye(); if (!b?.sc || b.sc.flat) return { hata: `Çizilecek bir model yok, ${o.hitap()}.` }; const acik = o.gorunur(), surer = oda(ad, { ...x, sure: 600 }), q0 = Date.now(), alt = [v2(x.n), x.malzeme, x.boya].filter(Boolean).join(" · "), yerel = !pc(), is = b.resimAc({ ad: x.ad, alt: alt + " · JARVIS", ...(yerel ? { w: 1600, h: 1200, n: 10, tur: "image/jpeg" } : {}) }); await bekle(acik ? 260 : 0);
    const R = b.oda; if (acik && (!R || R.ad !== ad)) { is?.birak(); return { kesildi: true }; } if (R) Object.assign(R, { pas: 0, cv: is?.cv || null }); let dosya = "";
    if (is) {
      const sure = acik ? 5200 : 0;   // geçişler süreye yayılır: ekran akıcı kalır
      for (let surdu = true; surdu;) { if (R?.bitti) { is.birak(); return { kesildi: true }; } surdu = is.adim(); if (R) R.pas = is.i / is.n; const hedef = q0 + 260 + (sure * is.i) / is.n; do await kare(); while (Date.now() < hedef && !R?.bitti); }
      try { const blob = await is.son(); if (blob) { const uz = yerel ? "jpg" : "png", a = resimAdi(x.ad, x.n, uz), url = await dataUrl(blob), yol = x.yol || satir()?.path; dosya = (yerel ? await cihazDeposu.resim(yol, a, url) : await istek({ islem: "resim", yol, ad: a, veri: url }, 90e3)).dosya; } } catch (e) { console.warn("Render kaydedilemedi:", e.message); }
    } else await bekle(acik ? 4200 : 0);
    if (R) { R.pas = 1; R.dosya = dosya; R.tamam = R.t; await bekle(900); R.bitir({ dosya }); const s = await surer; if (s?.kesildi) return s; } return { dosya };
  }

  async function uret(yol, x) {
    const b = await govdeye(), p = b.prj, c = b.bedenC(), spec = c?.prj.spec || null, D = {}, is = [], adim = (ad) => { const q = { ad, durum: "is", son: "" }; is.push(q); return q; }, parca = b.parcalar(), dk = baskiSuresi(parca); oda("uret", { ...x, is, sure: 900 }).then(() => {}); await bekle(500); const R = b.oda, sonuc = { stl: 0, derleme: "yok", kalem: 0, adim: 0 }; let neden = "";
    try {
      if (spec) {
        const q = adim("BASKI PARÇALARI"); await kare(); const { stlGruplari, b64 } = await import("./model3d/viewer.js"), S = await stlGruplari(spec, (ad, i, n) => { q.son = `${ad} · ${i}/${n}`; return kare(); }); for (const [ad, buf] of Object.entries(S)) { D[`stl/${safeName(ad)}.stl`] = { b64: b64(buf) }; sonuc.stl++; } q.durum = "tamam"; q.son = `${sonuc.stl} STL dosyası`;
      }
      const ino = (p.code || []).find((f) => /\.ino$/i.test(f.name)); if (ino) { const q = adim("KOD"); if (pc()) { const r = await istek({ islem: "derle", yol }, 400e3).catch((e) => ({ durum: "yok", neden: e.message })); sonuc.derleme = r.durum; neden = r.neden || ""; q.durum = r.durum === "hata" ? "hata" : "tamam"; q.son = { geçti: "derlendi", hata: "derlenmedi", yok: "derleyici yok; Arduino IDE ile yüklenir" }[r.durum]; } else { q.durum = "tamam"; q.son = "Arduino IDE ile yüklenir"; } D[`kod/${ino.name.split("/").pop()}`] = ino.text; }
      const q2 = adim("MALZEME LİSTESİ"), L = p.bom || [], dev = p.circuit || p.net; if (L.length) { D["malzeme-listesi.csv"] = csv([["Parça", "Adet", "Açıklama"], ...L.map((y) => [y.part, y.qty ?? 1, y.note || ""])]); sonuc.kalem = L.length; } if (dev?.conns?.length) D["baglantilar.csv"] = csv([["Nereden", "Nereye", "Renk"], ...dev.conns.map((y) => [y.from ?? y.a, y.to ?? y.b, y.color || ""])]); q2.durum = "tamam"; q2.son = L.length ? `${L.length} kalem` : "liste yok"; await bekle(420);
      const q3 = adim("MONTAJ"), A = p.steps || []; if (A.length) { D["montaj.md"] = `# ${x.ad}: montaj\n\n${A.map((s, i) => `${i + 1}. ${yaz(s)}`).join("\n")}\n${(p.tests || []).length ? `\n## Deneme\n\n${p.tests.map((s) => `- ${yaz(s)}`).join("\n")}\n` : ""}${(p.safety || []).length ? `\n## Güvenlik\n\n${p.safety.map((s) => `- ${yaz(s)}`).join("\n")}\n` : ""}`; sonuc.adim = A.length; } q3.durum = "tamam"; q3.son = A.length ? `${A.length} adım` : "adım yok"; await bekle(420);
      const q4 = adim("RAPOR"), ma = akim(p), t = b.govde(), gun = new Date().toLocaleString("tr-TR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }), kg = (g) => (g >= 1000 ? `${(g / 1000).toFixed(2).replace(".", ",")} kg` : `${Math.round(g)} g`);
      D["uretim.md"] = [`# ${x.ad}: üretim`, "", gun, "", ...(x.surum ? [`Render sürümü: ${v2(x.surum.n)}`] : []), ...(x.malzeme ? [`Seçilen gövde malzemesi: ${x.malzeme}`] : []), ...(x.boya ? [`Boya: ${x.boya}`] : []), ...(t ? [`Gövde hacmi: ${t.cm3.toFixed(1).replace(".", ",")} cm³; seçilen malzemeyle dolu ağırlığı ${kg(t.gram)}`] : []), "",
        ...(sonuc.stl ? ["## Baskı", "", `${sonuc.stl} dosya, stl klasöründe. Ev tipi yazıcıda toplam yaklaşık ${Math.max(0.1, dk / 60).toFixed(1).replace(".", ",")} saat (0,2 mm katman, %20 doluluk; kestirim).`, "", "Ev tipi yazıcı plastik basar: seçilen malzemenin görünümü için baskıyı astarlayıp boyayın. Gerçek metal gövde için aynı STL dosyaları metal baskı ya da CNC hizmetine verilebilir.", ""] : []),
        ...(ino ? ["## Kod", "", sonuc.derleme === "geçti" ? "Derlendi; çıktısı projenin build klasöründe. Karta yüklemek için “karta yükle” demeniz yeterli." : sonuc.derleme === "hata" ? `Derlenmedi:\n\n\`\`\`\n${neden.slice(0, 2500)}\n\`\`\`` : `Derleme denenmedi${neden ? ` (${neden})` : ""}. kod klasöründeki dosyayı Arduino IDE ile yükleyin.`, ""] : []), ...(ma ? ["## Güç", "", `Devrenin hesaplanan akımı yaklaşık ${Math.round(ma)} mA.`, ""] : []), ...(x.notlar?.length ? ["## Notlarınız", "", ...x.notlar.map((n) => `- ${n.t}`), ""] : [])].join("\n");
      const r = await (pc() ? istek({ islem: "uret", yol, dosyalar: D }, 180e3) : cihazDeposu.uret(yol, D)); q4.durum = "tamam"; q4.son = `${r.dosya} dosya`; sonuc.ozet = { stl: sonuc.stl, dosya: r.dosya, dk: Math.round(dk) }; if (R) { R.pas = 1; R.tamam = R.t; } return sonuc;
    } catch (e) { const q = is.at(-1); if (q) { q.durum = "hata"; q.son = e.message.slice(0, 80); } return { ...sonuc, hata: e.message }; } finally { setTimeout(() => R?.bitir({}), 1200); }
  }

  // ------------------------------------------------ telefon ↔ bilgisayar: "telefonuma da koy" denen projeler
  async function ortak() {
    const p = o.host ? null : o.bagliPC?.(); if (!p) return 0; let n = 0; const r = await p.api("/api/projects/ortak", { timeout: 20e3 }).catch(() => null);
    for (const q of r?.items || []) {
      if (!/^(?:arduino|pi|3d)\/[\w .-]{1,80}$/.test(q.yol || "")) continue; const uzak = parse(q.dosyalar?.["jarvis.json"]) || {}, yerel = await cihazDeposu.oku(q.yol), b = birles(uzak, yerel), { notlarMd } = await import("./akis.js");
      if (!yerel || (yerel.an || 0) < (uzak.an || 0)) { for (const [ad, m] of Object.entries(q.dosyalar || {})) if (ad !== "jarvis.json" && ad !== "notlar.md") await fs.write(`${q.yol}/${ad}`, m); await cihazDeposu.yaz(q.yol, b, notlarMd(b)); n++; }
      if (yerel && (b.notlar || []).length > (uzak.notlar || []).length) await p.api("/api/projects/kayit", { method: "POST", body: { islem: "yaz", yol: q.yol, kayit: b, notlar: notlarMd(b) }, timeout: 15e3 }).catch(() => {});
    }
    return n;
  }
  return Object.assign(akis, {
    ortak,
    /** sesli: söz mikrofondan geldi; Jarvis sonradan soru sorarsa mikrofonu kendisi açar */
    soyle(text, { sesli = false } = {}) { akis.sesli = sesli; return Akis.prototype.soyle.call(akis, text); },
    /** Tezgâhta başka proje açıldı: kaydı varsa (notlar, sürümler) çizim de onu gösterir */
    async projeDegisti() { const b = B(), yol = satir()?.path; if (!yol || b.kayitlar.has(yol)) return; b.kayitlar.set(yol, null); const k = (satir().files || []).some((f) => f.name === "jarvis.json") ? await akis.kayit({ yol }).catch(() => null) : null; if (k) { b.kayitlar.set(yol, k); b.onChange(b, "kayit"); } },
  });
}
