// Dal: Jarvis'in kodlama dili (js/dal/). Dil, çalıştırma, cümleden kurma, düzenleme, yerleşim, başlatanlar ve sahne seçimi.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { doldur, hesap, ifade, saatOku, saatYaz, siradaki, sure, sureYaz } from "../../jarvis/ui/static/js/dal/deger.js";
import { TUR, TURLER, malzemeBul } from "../../jarvis/ui/static/js/dal/dugum.js";
import { denetle, oku, yaz } from "../../jarvis/ui/static/js/dal/dil.js";
import { Kosu } from "../../jarvis/ui/static/js/dal/kos.js";
import { cevir, malzemeDali, sozUyar, yonet } from "../../jarvis/ui/static/js/dal/soz.js";
import { Duzen } from "../../jarvis/ui/static/js/dal/duzen.js";
import { PEN, yerlestir } from "../../jarvis/ui/static/js/dal/yerlesim.js";
import { Dallar } from "../../jarvis/ui/static/js/dal/dallar.js";
import { ORNEKLER, boya, zamanSozu } from "../../jarvis/ui/static/js/dal/pano.js";
import { SceneDirector } from "../../jarvis/ui/static/js/os-scenes.js";

const F = JSON.parse(readFileSync(new URL("../fixtures/dal_sozler.json", import.meta.url), "utf8"));
const hatalar = (p) => denetle(p).filter((h) => h.tur === "hata");
/** Sahte ev sahibi: yapılan her iş L'ye yazılır, beklemeler kısalır */
function ev(ek = {}) {
  const L = [];
  return Object.assign({
    L, yer: "pc", adres: "efendim", simdi: () => Date.now(), var: () => true,
    arac: async (ad, a) => { L.push(`${ad} ${JSON.stringify(a)}`); return { ok: true, text: `${ad} tamam` }; }, ekran: async (e) => { L.push(`ekran ${JSON.stringify(e)}`); return "ekran tamam"; },
    soyle: async (t) => { L.push(`SÖYLE ${t}`); }, sor: async () => "evet olur", dusun: async (m) => (/evet ya da hayır/.test(m) ? "Hayır." : "cevap"), gorev: async () => "görev bitti", bildir: (t) => L.push(`BİLDİR ${t}`),
    hava: async (y) => ({ place: y || "İzmir", temp: 18, feels: 17, desc: "parçalı bulutlu", hi: 21, lo: 11, wind: 9, hours: [{ p: 20 }, { p: 55 }], next: { hi: 19, desc: "yağmurlu" } }), ajanda: async () => [], sistem: async () => ({ cpu: 12, ram: 44, disk: 60, battery: { percent: 15, plugged: false } }),
    proje: async () => ({ ad: "Repulsor", parca: 12, olcu: "80×80×40 mm", hacim: 120 }), pano: async () => "kopya", panoya: async (t) => L.push(`PANO ${t}`), onay: async () => true, dal: async (ad) => ({ ok: true, text: `${ad} çalıştı` }),
    bekle: (ms, s) => new Promise((ok, no) => { const t = setTimeout(ok, Math.min(ms, 3)); s?.addEventListener("abort", () => { clearTimeout(t); no(new Error("durduruldu")); }); }),
  }, ek);
}
async function calis(kod, o = {}) { const p = oku(kod); assert.deepEqual(p.hata, [], kod); const h = ev(o.h), k = new Kosu(p, h, { gorsel: false, ...o }), r = await k.baslat(); return { r, L: h.L, hal: (id) => k.durum.get(id)?.durum, k }; }

test("dil: program okunur, aynı biçimde yazılır; her pencere türünün sözü kendini bulur", () => {
  for (const o of ORNEKLER) { const p = oku(o.kod); assert.deepEqual(p.hata, [], o.ad); assert.deepEqual(hatalar(p), [], o.ad); const t = yaz(p); assert.equal(yaz(oku(t)), t, o.ad); }
  const p = oku('dal "Günaydın"\nsaat 08:00 hafta içi → hava → söyle "Günaydın {adres}. {hava}"\nhava → eğer yağış > 40 → söyle "Şemsiye."\ndeğilse → söyle "Hava güzel."\nr = proje Repulsor\nr + malzeme titanyum → kapla → render');
  assert.equal(p.ad, "Günaydın"); assert.equal(p.dugum.length, 10); assert.ok(p.kablo.some((k) => k.a === "eğer" && k.k === "hayır"));
  assert.equal(p.kablo.filter((k) => k.b === "kapla").length, 2, "iki pencere birden aynı pencereye bağlanır");
  for (const s of ["hava -> söyle", "hava => söyle", "hava ➜ söyle"]) assert.deepEqual(oku(s).kablo, [{ a: "hava", k: "", b: "söyle" }], s);
  for (const t of TURLER) assert.equal(TUR.get(t.tur), t, t.tur); assert.ok(TURLER.length > 60);
  assert.equal(malzemeBul("titanyumla")?.ad ?? malzemeBul("titanyum").ad, "Titanyum");
});

test("dil: yanlış satır, satır numarasıyla ve anlaşılır sözle söylenir", () => {
  const ilk = (kod) => { const p = oku(kod); return [...p.hata, ...hatalar(p)][0]; };
  const a = ilk('dal "x"\nsaat 08:00 → hvaa → söyle "a"'); assert.equal(a.satir, 2); assert.match(a.yazi, /hvaa/);
  assert.match(ilk("bekle → söyle \"a\"").yazi, /süre/); assert.ok(ilk("eğer yağış > → söyle \"a\"")); assert.ok(ilk("hava → söyle \"{yok.boyle}\""));
  const d = oku('a = hava → söyle "x"\nsöyle → a'); assert.ok([...d.hata, ...hatalar(d)].length, "kendine dönen kablo");
});

test("değerler: koşul, hesap, süre, saat ve bir sonraki zaman", () => {
  const g = (p) => ({ yağış: 60, "hava.derece": 18, saat: "09:20", durum: "hafif yağmurlu", pil: 15, şarj: false })[p], H = (s) => hesap(ifade(s), g);
  for (const [s, v] of [["yağış > 40", true], ["{hava.derece} * 1,8 + 32", 64.4], ["saat < 12:00 ve yağış >= 60", true], ['durum içerir "yağmur"', true], ["pil < 20 ve şarj değil", true], ["(1+2)*3", 9], ["yağış > %70 veya pil < 20", true], ["10 / 4", 2.5]]) assert.equal(typeof v === "number" ? Math.round(H(s) * 100) / 100 : H(s), v, s);
  for (const s of ["yağış >", "> 3", "(1", ""]) assert.throws(() => ifade(s), s);
  for (const [s, ms] of [["5 sn", 5e3], ["1 saat 30 dk", 54e5], ["yarım saat", 18e5], ["bir buçuk saat", 54e5], ["2,5 dk", 15e4]]) { assert.equal(sure(s), ms, s); assert.equal(sure(sureYaz(ms)), ms, s); }
  assert.ok(!sure("x")); assert.equal(saatYaz(saatOku("7.30 hafta içi")), "07:30 hafta içi"); assert.equal(saatOku("25:00"), null);
  const d = new Date(siradaki(saatOku("08:00 pzt"), new Date(2026, 11, 31, 20, 0).getTime())); assert.deepEqual([d.getDay(), d.getHours(), d.getDate()], [1, 8, 4]);
  assert.equal(doldur("Merhaba {hava.derece}°", g), "Merhaba 18°");
});

test("çalıştırma: kablolar sırayla akar, koşul bir çıkışı seçer, veriler yerine yazılır", async () => {
  const a = await calis('dal "G"\nsaat 08:00 → hava → söyle "Günaydın {adres}. {hava.derece} derece."\nhava → eğer yağış > 40 → söyle "Şemsiye."\ndeğilse → söyle "Hava güzel."\nsaat → aç Spotify + aç youtube.com → ses 30');
  assert.ok(a.r.ok, a.r.text); assert.ok(a.L.includes("SÖYLE Günaydın efendim. 18 derece.")); assert.ok(a.L.includes("SÖYLE Şemsiye.")); assert.ok(!a.L.some((x) => /Hava güzel/.test(x))); assert.ok(a.L.some((x) => /Spotify/.test(x)) && a.L.some((x) => /youtube/.test(x)));
  const ses = a.L.findIndex((x) => /system_volume/.test(x)), spo = a.L.findIndex((x) => /Spotify/.test(x)), yt = a.L.findIndex((x) => /youtube/.test(x)); assert.ok(ses > spo && ses > yt, "ses, iki uygulamayı da bekler");
  const b = await calis('değer "elma\\narmut\\nkiraz" → her biri → eğer {öğe} = armut → söyle "{sıra}: {öğe}"\ndeğilse → bildir "{öğe} değil"\nbitince → söyle "bitti"');
  assert.deepEqual(b.L, ["BİLDİR elma değil", "SÖYLE 2: armut", "BİLDİR kiraz değil", "SÖYLE bitti"]);
  const c = await calis("tekrar 3 → bildir \"{sıra}\""); assert.deepEqual(c.L, ["BİLDİR 1", "BİLDİR 2", "BİLDİR 3"]);
});

test("çalıştırma: hata kablosu, yalnız tetikleyen kol, durdurma", async () => {
  const bozuk = { arac: async (ad) => (ad === "run_command" ? { ok: false, text: "HATA: izin yok" } : { ok: true, text: ad }) };
  const a = await calis('komut "dir" → söyle "oldu"\nkomut.hata → söyle "olmadı: {girdi}"', { h: bozuk }); assert.ok(a.L.some((x) => /^SÖYLE olmadı: .*izin yok/.test(x)), a.L.join()); assert.ok(!a.L.includes("SÖYLE oldu"));
  const b = await calis('komut "dir" → söyle "oldu"', { h: bozuk }); assert.equal(b.r.ok, false); assert.equal(b.hal("komut"), "hata");
  const c = await calis('saat 08:00 → söyle "sabah"\ngece = saat 22:00 → söyle "gece"', { tetik: "gece" }); assert.deepEqual(c.L, ["SÖYLE gece"]);
  const p = oku('bekle 10 dk → söyle "a"'), h = ev({ bekle: (ms, s) => new Promise((ok, no) => s.addEventListener("abort", () => no(new Error("x")))) }), k = new Kosu(p, h, { gorsel: false }); setTimeout(() => k.durdur("istek üzerine durduruldu"), 10); const r = await k.baslat(); assert.ok(r.durduruldu); assert.deepEqual(h.L, []);
});

test("“titanyum yap” sahnesi: proje ve malzeme birlikte kaplamaya bağlanır, sonra render, sonra söz", async () => {
  const a = await calis(malzemeDali("Repulsor", malzemeBul("titanyum"))); assert.ok(a.r.ok, a.r.text);
  const i = (re) => a.L.findIndex((x) => re.test(x)); assert.ok(i(/titanyum/) >= 0 && i(/render/) > i(/project_paint/), a.L.join("\n")); assert.match(a.L.at(-1), /^SÖYLE Repulsor titanyum oldu efendim\./);
});

test("konuşulan cümle programa döner; anlaşılmayan söz yapay zekâya kalır", () => {
  const now = new Date(F.now).getTime(), f = (s) => s.toLocaleLowerCase("tr"), projeVar = (a) => F.projeler.find((p) => f(a).split(" ").filter((w) => w !== "projesi").every((w) => f(p).split(" ").some((x) => w.startsWith(x)))) || "";
  for (const [s, kod, kaydet] of F.sozler) { const c = cevir(s, { now, projeVar }); assert.deepEqual(c ? c.kod.trimEnd().split("\n") : null, kod, s); if (c) { assert.equal(!!c.kaydet, kaydet, s); assert.deepEqual(hatalar(oku(c.kod)), [], s); } }
  assert.equal(cevir("sesi 40 yap"), null, "tek iş doğrudan komuttur"); assert.match(cevir("sesi 40 yap", { tek: true }).kod, /^ses 40$/m);
  assert.ok(sozUyar("film modu", "Jarvis, Film Modu!")); assert.equal(sozUyar("* hakkında bilgi ver", "Nikola Tesla hakkında bilgi ver").girdi, "Nikola Tesla"); assert.equal(sozUyar("film modu", "film modunu aç"), null);
  const A = ["Günaydın", "Film modu", "Çalışma Modu"]; for (const [s, is, ad] of [["dallarımı göster", "liste", ""], ["dallarım neler", "liste", ""], ["günaydın dalını çalıştır", "calistir", "Günaydın"], ["film modu", "calistir", "Film modu"], ["çalışma modu dalını sil", "sil", "Çalışma Modu"], ["dalı durdur", "dur", ""], ["bunu akşam rutini diye kaydet", "kaydet", "Akşam rutini"], ["yeni dal", "yeni", ""]]) { const y = yonet(s, A); assert.deepEqual([y?.is, y?.ad], [is, ad], s); }
  assert.equal(yonet("spotify'ı başlat", A), null);
});

test("düzenleme: pencere ekle, kablo tak/çıkar, alan değiştir, sil, geri al; yazı hep geçerli kalır", () => {
  const D = new Duzen('dal "x"\nsaat 08:00 → hava → söyle "Günaydın"\n'), gecerli = (ne) => { assert.deepEqual(D.p.hata, [], ne); assert.equal(yaz(oku(D.kod)).trim(), yaz(D.p).trim(), ne); };
  const id = D.ekle("bildir", { kaynak: { a: "söyle", k: "" } }); gecerli("ekle"); assert.ok(D.p.kablo.some((k) => k.a === "söyle" && k.b === id)); D.geri(); assert.ok(!D.bul(id)); D.ileri(); assert.ok(D.bul(id));
  assert.equal(D.alan("hava", "yer", "Ankara"), ""); assert.match(D.kod, /hava Ankara/); gecerli("alan");
  const k = D.p.kablo.find((x) => x.a === "hava" && x.b === "söyle"); D.cikar(k); gecerli("çıkar"); assert.ok(!D.p.kablo.some((x) => x.a === "hava" && x.b === "söyle")); assert.equal(D.tak("hava", "", "söyle"), ""); gecerli("tak");
  assert.ok(D.takilirMi("söyle", "", "saat"), "başlatana kablo girmez"); assert.ok(D.takilirMi("söyle", "", "hava"), "halka kurulmaz");
  D.sil("hava"); gecerli("sil"); assert.ok(!/hava/.test(D.kod)); D.geri(); assert.match(D.kod, /hava Ankara/);
  D.tasi("hava", 40, 60, new Map([["saat", { x: 0, y: 0 }], ["hava", { x: 40, y: 60 }]])); assert.match(D.kod, /^#: .*hava=40,60/m); gecerli("taşı");
  // iki ayrı yazı işi tek geri almada birleşmez (kutudan çıkınca yeni adım başlar)
  const ilk = D.kod; D.metin(ilk + "bekle 5 sn\n"); D.metin(ilk + "bekle 5 sn → render\n"); D.is = ""; D.metin(ilk + "patlat\n"); D.geri(); assert.match(D.kod, /bekle 5 sn → render/); D.geri(); assert.equal(D.kod, ilk);
});

test("düzenleme: rastgele işlemler programı bozmaz", () => {
  let s = 20270101; const r = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; }, turler = ["hava", "söyle", "bekle", "render", "eğer", "bildir", "haber", "özetle", "tekrar"], D = new Duzen('dal "r"\nbaşla → hava → söyle "a"\n');
  for (let i = 0; i < 500; i++) {
    const P = D.p.dugum, a = P[r(P.length)], b = P[r(P.length)], is = r(6);
    if (is === 0 || P.length < 3) D.ekle(turler[r(turler.length)], r(2) && a ? { kaynak: { a: a.id, k: "" } } : { x: r(600), y: r(600) }); else if (is === 1 && a && P.length > 8) D.sil(a.id); else if (is === 2 && a && b && !D.takilirMi(a.id, "", b.id)) D.tak(a.id, "", b.id); else if (is === 3 && D.p.kablo.length) D.cikar(D.p.kablo[r(D.p.kablo.length)]); else if (is === 4) D.geri(); else if (a && P.length < 60) D.cogalt(a.id);
    assert.deepEqual(D.p.hata.filter((h) => h.tur === "hata"), [], `${i}. adım\n${D.kod}`); const t = yaz(oku(D.kod)); assert.equal(yaz(oku(t)), t, `${i}. adım`);
  }
});

test("yerleşim: pencereler üst üste binmez, film gibi yukarıdan aşağı akar", () => {
  for (const o of [...ORNEKLER.map((x) => x.kod), ...F.sozler.filter((x) => x[1]).map((x) => x[1].join("\n"))]) { const p = oku(o), y = yerlestir(p, { en: 900, boy: 1000 }), V = [...y.yer.values()]; assert.equal(V.length, p.dugum.length); for (let i = 0; i < V.length; i++) for (let j = i + 1; j < V.length; j++) assert.ok(Math.abs(V[i].x - V[j].x) >= PEN.w || Math.abs(V[i].y - V[j].y) >= PEN.h, o); }
});

test("dallar: saati gelen, söylenen, boşta/olay başlatanları bir kez çalışır; aynı anda iki kopya çalışmaz", async () => {
  let now = new Date(2026, 11, 31, 7, 50).getTime(), bos = 0, pil = { percent: 50, plugged: true }; const L = [], kap = new Map(), nefes = () => new Promise((r) => setTimeout(r, 12));
  const depo = { liste: async () => [...kap.values()], yaz: async (r) => { kap.set(r.id, { ...kap.get(r.id), ...r }); }, sil: async (id) => { kap.delete(id); }, al: async () => true };
  const d = new Dallar({ h: ev({ simdi: () => now, bekle: async () => {}, soyle: async (t) => L.push(t) }), depo, soyle: () => {}, hitap: () => "efendim", bosta: () => bos, pil: () => pil }); await d.yukle();
  for (const s of ["her sabah 8'de günaydın de", "film modu dediğimde sesi 40 yap ve hazır de", "pil 20'nin altına düşünce pil bitiyor de", "15 dakika dokunmazsam uyuyorum de", "ben dönünce hoş geldiniz de", "proje bitince bitti efendim de"]) { const r = await d.soyle(s); assert.ok(r?.ok, s); }
  assert.equal(d.hepsi().length, 6); L.length = 0; const git = async (dk) => { now += dk * 60e3; await d.tik(); await nefes(); return L.splice(0); };
  assert.deepEqual(await git(5), []); assert.deepEqual(await git(6), ["Günaydın."]); assert.deepEqual(await git(1), []); bos = 16 * 60e3; assert.deepEqual(await git(1), ["Uyuyorum."]); assert.deepEqual(await git(1), []); bos = 0; assert.deepEqual(await git(1), ["Hoş geldiniz."]); pil = { percent: 18, plugged: false }; assert.deepEqual(await git(1), ["Pil bitiyor."]); assert.deepEqual(await git(1), []);
  await d.olay("proje bitti"); await nefes(); assert.deepEqual(L.splice(0), ["Bitti efendim."]); assert.ok((await d.soyle("Jarvis, film modu")).ok); await nefes(); assert.deepEqual(L.splice(0), ["Hazır."]);
  assert.match((await d.arac({ islem: "yaz", kod: 'dal "Deneme"\nfoo → bar\n' })).text, /foo/); assert.ok((await d.arac({ islem: "yaz", kod: 'dal "Deneme"\nsaat 10:00 → söyle "x"\n' })).ok); assert.equal(kap.size, 7); await d.soyle("deneme dalını sil"); assert.ok(!d.bul("Deneme"));
  assert.equal(await d.soyle("merhaba nasılsın"), null);
});

test("dallı pencere ekranı: sahne seçimi ve listedeki zaman sözü", () => {
  let now = 1e6, dal = { calisan: false, proje: false, sayi: 2, dokunus: 1e9 }; const S = [], s = new SceneDirector({ set: (ad) => { S.push(ad); return true; }, ctx: () => ({ ok: true, live: false, busy: false, panels: 0, away: 0, dal }), now: () => now });
  const git = (ms) => { for (let i = 0; i < ms; i += 500) { now += 500; s.tick(); } return s.cur; };
  git(3000); dal = { ...dal, calisan: true }; s.on("dal"); assert.equal(s.cur, "dal", "program başlayınca dallı pencereler gelir"); dal.proje = true; assert.equal(git(4000), "proje", "proje işi başlayınca proje sahnesi"); s.on("kur"); assert.equal(git(4000), "dal", "dallarımı göster denince çalışırken de gösterilir"); dal = { ...dal, calisan: false, proje: false }; git(200000); assert.notEqual(s.cur, "dal");
  const n = new Date(2027, 0, 1, 7, 0).getTime(); assert.match(zamanSozu(n + 36e5, n), /bugün 08:00/); assert.match(boya('hava → söyle "a"'), /söyle/); assert.ok(!/<script/.test(boya('söyle "<script>"')));
});
