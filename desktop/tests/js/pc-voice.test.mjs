// Bilgisayara doğrudan verilen sözler: arayüz ile PC (test_pc.py) aynı sözleri aynı araca göndermeli.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { setRules } from "../../jarvis/ui/static/js/os-voice.js";
import { emir, ham, parsePC, pcHelp, rakam, setPC } from "../../jarvis/ui/static/js/pc-voice.js";
import { cevir } from "../../jarvis/ui/static/js/dal/soz.js";

const oku = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), "utf8")), JS = "../../jarvis/ui/static/js/";
setRules(oku(JS + "voice-rules.json")); setPC(oku(JS + "pc-rules.json"));
const F = oku("../fixtures/pc_sozler.json"), ADLAR = [...F.yuklu, "gmail", "discord", "rapor", "vlc"], ad = (q) => ADLAR.some((a) => q.startsWith(a.slice(0, Math.max(3, a.length - 1))));
const HAS = { arka: () => true, pencere: ad, uygulama: ad, paket: ad, medya: () => true, calar: () => true, aygit: (q) => /kulakl|hopar|telev|jbl|lg tv/.test(q), ses: (q) => /^(müzi|şark|oyun|vide|film|tara)/.test(q) || ad(q) };

test("sözler PC'dekiyle aynı araca gider", () => {
  for (const [s, bek] of F.sozler) { if (bek && bek.length > 1) continue; assert.equal(parsePC(s, HAS)?.is ?? null, bek?.[0][0] ?? null, s); }
});
test("sayı sözcükleri, emir kipi ve söylendiği hâl", () => {
  for (const [a, b] of [["yüzde yirmi beş", "yüzde 25"], ["bir buçuk saat sonra", "90 dakika sonra"], ["yarım saat", "30 dakika"], ["ekranı üçe böl", "ekranı 3e böl"], ["bir sonraki şarkı", "bir sonraki şarkı"], ["ekranın altı", "ekranın altı"], ["altı dakika", "6 dakika"], ["iki buçuk dakika", "150 saniye"], ["yüz yirmi", "120"]]) assert.equal(rakam(a), b);
  for (const [a, b] of [["sesi kısalım", "sesi kıs"], ["ekranı kayded", "ekranı kaydet"], ["masaüstünü topl", "masaüstünü topla"], ["spotifyı sağa koyun", "spotifyı sağa koy"], ["bunu kapatmanı istiyorum", "bunu kapat"], ["bilgisayar uyumasın", "bilgisayar uyumasın"], ["altın", "altın"]]) assert.equal(emir(a), b);
  assert.equal(ham("chromeu", "Chrome'u sola al"), "Chrome'u");
});
test("yardım listesindeki örneklerin hepsi komuttur", () => {
  const h = { ...HAS, geri: () => true }; for (const [g, L] of pcHelp()) for (const s of L) assert.ok(parsePC(s, h), `${g}: ${s}`);
});
test("Dal: bilgisayar komutları basamak olur, uydurma adlar olmaz", () => {
  const kod = (s) => cevir(s, { now: 0 })?.kod ?? null;
  assert.match(kod("karanlık moda geç ve parlaklığı 40 yap"), /pc "Karanlık moda geç".*parlaklık 40/);
  assert.match(kod("her akşam 23:00'te gece ışığını aç"), /23:00 → pc "Gece ışığını aç"/);
  assert.match(kod("Chrome'u aç, sonra Chrome'u sol üçte bire al"), /aç Chrome → pc "Chrome'u sol üçte bire al"/);
  assert.equal(kod("çiçeği sağ üste al ve köpeği sol alta al"), null);
});
