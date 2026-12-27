// Kurucu: serbest Türkçe istek → plan. "Yaklaşınca kapağı açılan çöp kutusu yap, dolunca kırmızı ışık yansın" gibi
// cümlelerden algılayıcıları, çıkışları ve kuralları çıkarır; blocks.js bunlardan devreyi, kodu ve denemeyi üretir.
// Yapay zekâ gerekmez. Anlamadığı bir söz kalırsa onu `left` ile geri verir: üstüne düşmez, uydurmaz.
import { cap, plain, sure } from "./tr.js";
import { IN, KARTLAR, RENK, buildProject, mapText, ruleText, showText } from "./blocks.js";
import { HARD, isKey, leftover, read } from "./lex.js";

const HOT = new Set(["touch", "button", "clap", "ir", "phone"]);   // anlık komutlar
const DANGER = new Set(["gas", "flame", "quake", "water"]);
const RANGE = { distance: ["cm", 2, 400], temp: ["derece", -30, 90], wtemp: ["derece", -10, 110], hum: ["yuzde", 0, 100], light: ["yuzde", 0, 100], soil: ["yuzde", 0, 100], gas: ["yuzde", 0, 100], water: ["yuzde", 0, 100], sound: ["yuzde", 0, 100], weight: ["gram", 1, 20000], tilt: ["derece", 1, 180] };
/** Aynı işi gören çıkışlar tek sayılır: "kilit" ile "servo kilit", "ışık" ile "şerit". */
const CLASS = { led: "light", strip: "light", light: "light", relay: "relay", servo: "move", lock: "move", buzzer: "sound", fan: "air", pump: "water", mist: "mist", vib: "vib", lcd: "scr", oled: "scr", seg: "scr", show: "scr" };
const FAM = { light: ["light"], strip: ["light"], led: ["light"], relay: ["light"], buzzer: ["sound"] };
const SOUND = ["siren", "alarm", "bell", "melody", "beep"];

/** Çıkış türü ve koşula göre en doğru davranış. */
function modeOf(conds, acts, ms) {
  const k = conds[0]?.k, o = acts.map((a) => a.k), has = (...x) => o.some((y) => x.includes(y)), role = acts.find((a) => a.k === "servo")?.role, alarm = acts.some((a) => /siren|alarm/.test(a.fx || "")), any = (...x) => conds.some((c) => x.includes(c.k) && !c.not);
  if (!conds.length) return { mode: "always" }; if (conds.some((c) => c.level)) return { mode: "while" };
  if (acts.some((a) => a.role === "sabun")) return { mode: "pulse", ms: ms || 700, rest: 1500 }; if (k === "soil" && has("pump")) return { mode: "pulse", ms: ms || 4000, rest: 10000 };
  if (any("clock", "every")) { const c = conds.find((x) => x.k === "clock" || x.k === "every"), def = role === "mama" ? 2500 : has("pump") ? 5000 : has("buzzer") && !has("strip", "relay") ? 5000 : role === "kapak" ? 10000 : role === "kol" ? 5000 : role ? 432e5 : has("strip") || acts.some((a) => a.role === "lamba") ? 144e5 : 36e5; if (!ms && role && role !== "mama" && c.k === "every") return { mode: "toggle" }; return { mode: "pulse", ms: ms || Math.min(def, c.k === "every" ? Math.max(500, c.ms * 0.5) : def) }; }
  if (conds.some((c) => HOT.has(c.k))) { if (ms) return { mode: "pulse", ms }; if (o.every((x) => x === "buzzer") || role === "mama" || has("pump", "lock", "mist") || acts.some((a) => a.fx === "bell" || a.fx === "wave")) return { mode: "pulse", ms: { pump: 5000, lock: 4000, mist: 5000 }[o.find((x) => x !== "buzzer")] || (role === "mama" ? 2500 : 1200) }; return { mode: "toggle" }; }
  if (any("keypad", "card")) return { mode: "pulse", ms: ms || 4000 };
  if (any("quake")) return alarm ? { mode: "latch", ms: ms || 60000, reset: "button" } : { mode: "hold", ms: ms || 5000 }; if (any("tilt")) return { mode: "hold", ms: ms || 3000 };
  if (any("motion")) return alarm ? (ms ? { mode: "hold", ms } : { mode: "latch", ms: 120000, reset: "button" }) : { mode: "hold", ms: ms || (has("servo") ? 5000 : 15000) };
  if (any("distance") && !conds.some((c) => c.who) && (has("servo") || !has("buzzer"))) return { mode: "hold", ms: ms || (has("servo") ? 4000 : 3000) }; if (any("sound")) return { mode: "hold", ms: ms || 5000 };
  return ms ? { mode: "hold", ms } : { mode: "while" };
}

// ------------------------------------------------------------ hazır tasarımlar
const IDS = { distance: "mesafe", motion: "pir", temp: "isi", hum: "nem", wtemp: "su", light: "ldr", soil: "toprak", gas: "gaz", flame: "alev", sound: "ses", clap: "alkis", touch: "dokunma", button: "dugme", pot: "ayar", quake: "ivme", tilt: "egim", door: "kapi", water: "suvar", ir: "kumanda", keypad: "tus", card: "kart", weight: "agirlik", clock: "saat", every: "sayac", phone: "telefon" };
const cond = (k, op, v, o = {}) => ({ k, op, v, ...o }), R = (id, ifs, mode, dos, say, o = {}) => ({ id, if: ifs, mode, do: dos, say, ...o });
const led = (color, fx) => ({ k: "led", color, fx }), bz = (fx) => ({ k: "buzzer", fx }), strip = (n, color, fx, o = {}) => ({ k: "strip", n, color, fx, ...o }), servo = (role, off, on) => ({ k: "servo", role, off, on });
/** rx: isteğin adı · make(x): plan taslağı (x.cm(25) istekteki ölçüyü, yoksa 25'i verir; x.trig ilk uyan koşulu) · ok: uygun mu · words: bu tasarımda anlaşılmış sayılan sözler */
const ARCH = [
  { id: "cop", rx: / (?:akilli )?cop (?:kutu|kova|tenek|bidon)\w*| cop kutusu/, name: "Akıllı çöp kutusu", body: "bin", make: (x) => ({ rules: [R("kapak", [cond("distance", "<", x.cm(25))], "hold", [servo("kapak", 0, 95), led("yesil"), bz("beep")], ["KAPAK ACILIYOR", "KAPAK KAPANIYOR"], { ms: x.ms(4000), t: "Kapak" }), ...(x.has(/ (?:dol|tas)(?:unca|ugunda|arsa|ursa|ugu zaman)| dolu\w*/) || x.all("level").length ? [R("dolu", [cond("distance", "<", 8, { id: "doluluk", who: "dolu", for: 3000 })], "while", [led(x.color("kirmizi"), x.blink())], ["KUTU DOLU", "KUTU BOSALDI"], { t: "Doluluk" })] : [])], skip: x.late(["light"], "level") }) },
  { id: "park", rx: / park (?:sensor|yardim|asist|et|uyari)\w*| garaj\w* (?:sensor|mesafe|park)\w*| geri vites\w*/, name: "Park sensörü", body: "wall", make: (x) => { const far = x.cm(80); return { maps: [{ k: "distance", o: bz(), as: "rate", lo: Math.max(5, Math.round(far * 0.15)), hi: far }, { k: "distance", o: strip(8, "yesil"), as: "gauge", lo: Math.max(5, Math.round(far * 0.1)), hi: far, rev: true, good: "low" }], show: ["distance"], screen: "seg", skip: ["buzzer", "light"] }; }, words: "araba\\w* arac\\w* duvar\\w* mesafe\\w*" },
  { id: "sera", rx: / sera(?:yi|nin|m|da)?(?= )/, ok: (x) => !(/ gosterge\w*| ekranda gor/.test(x.t.s) && !x.t.A.some((a) => a.k && a.k !== "show")), name: "Akıllı sera", body: "house", make: (x) => ({ rules: [R("fan", [cond("temp", ">", x.deg(28))], "while", [{ k: "fan" }], ["FAN CALISIYOR", "FAN DURDU"], { t: "Havalandırma" }), R("sulama", [cond("soil", "<", x.pct(35))], "pulse", [{ k: "pump" }], ["SULUYOR", "SULAMA BITTI"], { ms: x.ms(4000), rest: 10000, t: "Sulama" }), R("isik", [cond("light", "<", 30)], "while", [strip(8, "mor")], ["BITKI ISIGI ACIK", "BITKI ISIGI KAPALI"], { t: "Bitki ışığı" })], show: ["temp", "soil"], screen: "lcd" }), words: "bitki\\w* cicek\\w* domates\\w*" },
  { id: "sulama", rx: / sulama\w*| (?:cicek|bitki|saksi|bahce|cim|domates)\w* (?:\w+ )?(?:sula|su ver)\w*| sulayan| sulasin/, name: "Otomatik sulama", body: "pot", make: (x) => { const T = [...x.all("clock"), ...x.all("every")]; return T.length ? { rules: [R("sulama", T, "pulse", [{ k: "pump" }], ["SULUYOR", "SULAMA BITTI"], { ms: x.ms(8000), t: "Sulama", any: true })], show: ["soil"], screen: "lcd" } : { rules: [R("sulama", [cond("soil", "<", x.pct(35))], "pulse", [{ k: "pump" }], ["SULUYOR", "SUYUN CEKILMESI BEKLENIYOR"], { ms: x.ms(4000), rest: 10000, t: "Sulama", show: ["SULUYOR", "NEM YETERLI"] })], show: ["soil"], screen: "lcd" }; }, words: "bitki\\w* cice[kg]\\w* saksi\\w* toprak\\w* domates\\w*" },
  { id: "yangin", rx: / yangin\w* (?:alarm|dedekt|sensor|uyari|ihbar)\w*| (?:duman|alev) (?:alarm|dedekt|sensor)\w*/, name: "Yangın alarmı", body: "wall", make: () => ({ rules: [R("yangin", [cond("flame"), cond("gas", ">", 45)], "hold", [bz("siren"), led("kirmizi", "blink")], ["YANGIN TEHLIKESI", "ORTAM GUVENLI"], { ms: 5000, any: true, t: "Yangın alarmı" })] }) },
  { id: "gaz", rx: / (?:dogal)?gaz\w* (?:kaca\w* )?(?:alarm|kac|dedekt|sensor|sizin|uyari)\w*/, name: "Gaz alarmı", body: "wall", make: (x) => ({ rules: [R("gaz", [cond("gas", ">", x.pct(45))], "hold", [bz("siren"), led("kirmizi", "blink")], ["GAZ VAR HAVALANDIRIN", "HAVA TEMIZ"], { ms: 3000, t: "Gaz alarmı" }), R("temiz", [{ rule: "gaz", not: true }], "while", [led("yesil")], ["HAVA IYI", "HAVA KOTU"], { t: "Temiz hava" })] }) },
  { id: "deprem", rx: / deprem\w*/, name: "Deprem alarmı", body: "wall", make: (x) => ({ rules: [R("deprem", [cond("quake", ">", 1.2)], "latch", [bz("siren"), led("kirmizi", "blink")], ["SARSINTI VAR", "ALARM KAPANDI"], { ms: x.ms(60000), reset: { k: "button" }, t: "Deprem alarmı" })] }) },
  { id: "su", rx: / su (?:baskin|kac|sizin)\w*| su alarm\w*| yagmur (?:alarm|sensor|dedekt|uyari|haber)\w*/, name: "Su baskını alarmı", body: "puck", make: (x) => ({ name: x.has(/ yagmur/) ? "Yağmur habercisi" : undefined, rules: [R("su", [cond("water", ">", x.pct(20))], "while", [bz("alarm"), led("mavi", "blink")], ["SU VAR", "KURU"], { t: "Su alarmı" })] }) },
  { id: "hirsiz", rx: / hirsiz\w*| guvenlik (?:alarm|sistem)\w*| hareket alarm\w*| izinsiz gir\w*/, name: "Hırsız alarmı", body: "wall", make: (x) => ({ rules: [R("alarm", [cond("motion")], "latch", [bz("siren"), led("kirmizi", "blink")], ["HAREKET VAR ALARM CALIYOR", "ALARM SUSTU"], { ms: x.ms(120000), reset: { k: x.k("keypad") ? "keypad" : x.k("ir") ? "ir" : x.k("card") ? "card" : "button" }, t: "Alarm" })] }) },
  { id: "buzdolabi", rx: / buzdola[pb]\w*/, name: "Buzdolabı kapısı uyarısı", body: "puck", make: (x) => ({ rules: [R("kapi", [cond("door", null, null, { who: "buzdolabı", for: x.ms(30000), ...(x.all("door"), {}) })], "while", [bz("alarm"), led("kirmizi", "blink")], ["KAPI ACIK UNUTULDU", "KAPI KAPANDI"], { t: "Kapı uyarısı" })] }) },
  { id: "kapi", rx: / (?:kapi|pencere|cam) (?:ve \w+ )?(?:alarm|sensor|uyari)\w*/, name: "Kapı alarmı", body: "puck", make: (x) => ({ name: x.has(/ (?:pencere|cam) /) ? "Pencere alarmı" : undefined, rules: [R("kapi", [cond("door", null, null, { who: x.has(/ (?:pencere|cam) /) ? "pencere" : "kapı" })], "while", [bz("alarm"), led("kirmizi", "blink")], ["KAPI ACIK", "KAPI KAPALI"], { t: "Kapı alarmı" })] }) },
  { id: "kulucka", rx: / kulucka\w*| civciv\w*/, name: "Kuluçka makinesi", body: "house", make: (x) => ({ rules: [R("isitma", [cond("temp", "<", x.deg(37.5), { off: 0.4 })], "while", [{ k: "relay", role: "ısıtıcı" }], ["ISITICI ACIK", "ISITICI KAPALI"], { t: "Isıtma" }), R("cevir", [cond("every", null, null, { ms: 72e5 })], "toggle", [servo("yumurta tepsisi", 45, 135)], ["YUMURTALAR SAGA", "YUMURTALAR SOLA"], { t: "Yumurta çevirme" }), R("nem", [cond("hum", "<", x.pct(50))], "while", [led("sari")], ["NEM DUSUK SU EKLEYIN", "NEM YETERLI"], { t: "Nem uyarısı" })], show: ["temp", "hum"], screen: "lcd" }), words: "yumurta\\w*" },
  { id: "akvaryum", rx: / akvaryum\w*| balik tank\w*/, name: "Akvaryum kontrolü", body: "console", make: (x) => { const T = [...x.all("clock"), ...x.all("every")], yem = T.length || x.has(/ yem\w*| besle\w*/); return { rules: [...(yem ? [R("yem", T.length ? T : [cond("clock", null, null, { at: "09:00" })], "pulse", [servo("mama", 0, 80)], ["YEM VERILIYOR", "YEM VERILDI"], { ms: 1200, t: "Yem", any: true })] : []), R("isitma", [cond("wtemp", "<", x.deg(24))], "while", [{ k: "relay", role: "ısıtıcı" }], ["ISITICI ACIK", "SU YETERINCE SICAK"], { t: "Isıtıcı" })], show: ["wtemp"], screen: "lcd", skip: ["move"] }; }, words: "balik\\w* su yem\\w*", alias: { temp: "wtemp" } },
  { id: "mama", rx: / (?:kedi|kopek|balik|kus|tavuk|hayvan)\w* (?:mama|yem|besle)\w*| (?:mama|yem)(?:lik|leme)?\w* (?:makine|kab|ver|dok|otomat)\w*| mama\w*/, name: "Otomatik mama makinesi", body: "feeder", make: (x) => { const T = [...x.all("clock"), ...x.all("every")]; return { rules: [R("mama", [...(T.length ? T : [cond("clock", null, null, { at: "08:00" })]), cond("button")], "pulse", [servo("mama", 0, 90), bz("melody")], ["MAMA VERILIYOR", "MAMA VERILDI"], { ms: x.ms(2500), any: true, t: "Mama" })], clockShow: true, screen: "lcd", skip: ["move"] }; }, words: "kedi\\w* kopek\\w* balik\\w* kus\\w* tavuk\\w* hayvan\\w* mama\\w* yem\\w*" },
  { id: "ilac", rx: / ilac\w*/, name: "İlaç hatırlatıcı", body: "puck", make: (x) => { const T = [...x.all("clock"), ...x.all("every")]; return { rules: [R("ilac", T.length ? T : [cond("clock", null, null, { at: "09:00" })], "latch", [bz("melody"), led("yesil", "blink")], ["ILAC SAATI", "ILAC ALINDI"], { ms: 18e5, any: true, reset: { k: "button" }, t: "İlaç hatırlatma" })] }; } },
  { id: "suic", rx: / su ic\w*/, name: "Su içme hatırlatıcısı", body: "puck", make: (x) => ({ rules: [R("su", [x.k("every") || cond("every", null, null, { ms: 36e5 })], "pulse", [bz("melody"), strip(8, "mavi", "breathe", { shape: "ring" })], ["SU ICME ZAMANI", "BEKLIYOR"], { ms: 8000, t: "Hatırlatma" })] }) },
  { id: "saat", rx: / calar saat\w*| alarmli saat\w*| (?:masa|duvar|dijital) saat\w*/, name: "Çalar saat", body: "console", make: (x) => ({ rules: [R("alarm", x.all("clock", [cond("clock", null, null, { at: "07:00" })]), "latch", [bz("melody"), led("sari", "blink")], ["GUNAYDIN", "ALARM SUSTU"], { ms: 6e5, any: true, reset: { k: "button" }, t: "Alarm" })], clockShow: true, show: ["temp"], screen: "lcd", skip: ["sound"] }) },
  { id: "hava", rx: / hava (?:istasyon|durum|olc)\w*| meteoroloji\w*/, name: "Hava istasyonu", body: "console", make: () => ({ rules: [], show: ["temp", "hum", "light"], screen: "oled", web: true }), words: "sicakli\\w* nem\\w* isik\\w*" },
  { id: "termometre", rx: / termometre\w*| (?:sicakli[kg]|derece|isi)\w* (?:ve nem\w* )?(?:olcer|gosterge)\w*/, name: "Dijital termometre", body: "console", make: () => ({ rules: [], show: ["temp", "hum"], screen: "lcd" }), words: "sicakli\\w* nem\\w*" },
  { id: "terazi", rx: / terazi\w*| tarti(?!s)\w*| baskul\w*| agirlik (?:olcer|gosterge)\w*/, name: "Dijital terazi", body: "scale", make: () => ({ rules: [], show: ["weight"], screen: "lcd" }) },
  { id: "metre", rx: / mesafe (?:olc|sensor|gosterge)\w*| boy olc\w*| dijital metre\w*/, name: "Mesafe ölçer", body: "console", make: (x) => ({ rules: [], show: ["distance"], screen: "lcd", maps: [{ k: "distance", o: strip(8, "yesil"), as: "gauge", lo: 5, hi: x.cm(200), rev: true, good: "low" }] }) },
  { id: "gurultu", rx: / (?:gurultu|desibel|ses seviye|ses duzey)\w* (?:olc|goster)\w*/, name: "Gürültü göstergesi", body: "tower", make: () => ({ rules: [], maps: [{ k: "sound", o: strip(12, "yesil"), as: "vu", lo: 5, hi: 100, good: "low" }] }) },
  { id: "muzik", rx: / (?:muzi[kg]\w*|ritme|ritim\w*|sese) (?:gore |uygun |duyarli |ile |uyumlu )?(?:\w+ )?(?:isi[kg]|led|lamba|yan|dans|parla|renk)\w*| disko isi\w*| muzik isi\w*/, name: "Müzik ışığı", body: "tower", make: (x) => ({ rules: [], maps: [{ k: "sound", o: strip(x.led(16), "mavi"), as: "vu", lo: 5, hi: 95, good: "low" }], skip: ["light"] }) },
  { id: "perde", rx: / (?:perde|panjur)\w*/, name: "Akıllı perde", body: "motorbox", make: (x) => { const T = x.times(), h = !T.on && x.trig(["ir", "touch", "button", "clap", "phone"]); return { rules: [T.on ? R("perde", [T.on], "pulse", [{ ...servo("perde", 0, 170), inv: T.inv }], T.inv ? ["PERDE KAPALI", "PERDE ACIK"] : ["PERDE ACIK", "PERDE KAPALI"], { ms: x.ms(T.ms), t: "Perde" }) : h ? R("perde", [h], "toggle", [servo("perde", 0, 170)], ["PERDE ACIK", "PERDE KAPALI"], { t: "Perde" }) : R("perde", [cond("light", ">", x.pct(55))], "while", [servo("perde", 0, 170)], ["PERDE ACILIYOR", "PERDE KAPANIYOR"], { t: "Perde" })], skip: ["move"] }; } },
  { id: "kumes", rx: / kumes\w*/, name: "Kümes kapısı", body: "gate", make: (x) => { const T = x.times(); return { rules: [T.on ? R("kapi", [T.on], "pulse", [{ ...servo("kapı", 0, 100), inv: T.inv }], T.inv ? ["KAPI KAPANIYOR", "KAPI ACILIYOR"] : ["KAPI ACILIYOR", "KAPI KAPANIYOR"], { ms: T.ms, t: "Kümes kapısı" }) : R("kapi", [cond("light", ">", x.pct(40))], "while", [servo("kapı", 0, 100)], ["KAPI ACILIYOR", "KAPI KAPANIYOR"], { t: "Kümes kapısı" })], skip: ["move"] }; }, words: "tavuk\\w*" },
  { id: "bariyer", rx: / bariyer\w*| otopark\w*| turnike\w*/, name: "Otomatik bariyer", body: "gate", make: (x) => ({ name: x.has(/ turnike/) ? "Turnike" : undefined, rules: [R("bariyer", [x.trig(["card", "ir", "button", "phone", "keypad"]) || cond("distance", "<", x.cm(15))], "hold", [servo("bariyer", 0, 90), led("yesil"), bz("beep")], ["BARIYER KALKIYOR", "BARIYER INIYOR"], { ms: x.ms(5000), t: "Bariyer" })] }), words: "araba\\w* arac\\w*" },
  { id: "garaj", rx: / garaj(?: kapi\w*|i)?/, name: "Garaj kapısı", body: "gate", make: (x) => { const h = x.trig(["phone", "ir", "card", "button", "keypad", "clap"]); return { rules: [h ? R("kapi", [h], h.k === "card" || h.k === "keypad" ? "pulse" : "toggle", [servo("kapı", 0, 100), bz("beep")], ["KAPI ACILIYOR", "KAPI KAPANIYOR"], { ms: x.ms(h.k === "card" || h.k === "keypad" ? 6000 : undefined), t: "Garaj kapısı" }) : R("kapi", [cond("distance", "<", x.cm(20))], "hold", [servo("kapı", 0, 100), bz("beep")], ["KAPI ACILIYOR", "KAPI KAPANIYOR"], { ms: x.ms(6000), t: "Garaj kapısı" })] }; }, words: "araba\\w* arac\\w*" },
  { id: "kasa", rx: / (?:sifreli |elektronik |kartli |gizli )?kasa(?:si|yi|m)?(?= )| kumbara\w*/, name: "Şifreli kasa", body: "safe", make: (x) => { const by = x.trig(["card", "ir", "phone"]) || cond("keypad", null, null, { code: x.code("1234") }); x.k("keypad"); return { name: by.k === "card" ? "Kartlı kasa" : undefined, rules: [R("kilit", [by], "pulse", [servo("kasa kapısı", 0, 90), led("yesil"), bz("beep")], ["KASA ACILDI", "KASA KILITLENDI"], { ms: x.ms(6000), t: "Kasa" })], screen: by.k === "keypad" ? "lcd" : undefined, skip: ["move"] }; } },
  { id: "kilit", rx: / (?:sifreli|kartli|elektronik|akilli|rfid|kumandali|parolali) (?:\w+ )?(?:kili[td]|kapi)\w*| (?:kapi )?kili[td]\w*| (?:sifre|kart|rfid)\w* (?:\w+ )?(?:acilan|acan) (?:kapi|kilit)\w*/, name: "Akıllı kilit", body: "lockbox", make: (x) => { const by = x.trig(["card", "ir", "keypad", "touch", "clap", "button", "phone"]) || cond("keypad"); if (by.k === "keypad") by.code = x.code("1234"); return { name: { card: "Kartlı kilit", ir: "Kumandalı kilit", phone: "Telefondan kilit", clap: "Alkışlı kilit", touch: "Dokunmatik kilit", button: "Düğmeli kilit", keypad: "Şifreli kilit" }[by.k], rules: [R("kilit", [by], "pulse", [x.has(/ (?:solenoid|selenoid|elektrikli) /) ? { k: "lock" } : servo("kilit", 0, 90), led("yesil"), bz("beep")], ["KILIT ACILDI", "KILIT KAPANDI"], { ms: x.ms(4000), t: "Kilit" })], screen: by.k === "keypad" ? "lcd" : undefined, skip: ["move"] }; } },
  { id: "zil", rx: / (?:kapi )?zil(?:i|ini)?(?= (?:yap|tasarla|kur|sistem|devre|olsun))| kapi zil\w*/, ok: (x) => !x.t.C.some((c) => c.k === "door"), name: "Kapı zili", body: "puck", make: (x) => { const h = x.trig(["touch", "motion", "button", "distance"]); return { rules: [R("zil", [h?.k === "distance" ? cond("distance", "<", x.cm(10)) : h || cond("button")], "pulse", [bz("bell"), led("mavi")], ["ZIL CALIYOR", "ZIL HAZIR"], { ms: x.ms(1200), t: "Zil" })] }; } },
  { id: "sabun", rx: / (?:sabun|dezenfektan|kolonya|sampuan)\w*/, name: "Temassız sabunluk", body: "tower", make: (x) => ({ name: x.has(/ dezenfektan/) ? "Temassız dezenfektan" : x.has(/ kolonya/) ? "Temassız kolonyalık" : undefined, rules: [R("doz", [cond("distance", "<", x.cm(10))], "pulse", [{ k: "pump", role: "sabun" }, led("mavi")], ["SIVI VERILIYOR", "HAZIR"], { ms: x.ms(700), rest: 1500, t: "Doz" })], skip: ["water"] }), words: "sivi\\w*" },
  { id: "depo", rx: / su (?:depo|tank|seviye|bidon)\w*| (?:depo|tank)\w* (?:dol|seviye|bos)\w*/, name: "Su deposu göstergesi", body: "wall", make: (x) => { const lv = x.t.C.filter((c) => c.k === "level"), full = lv.some((c) => c.op === "<"), low = lv.some((c) => c.op === ">") || !full; for (const c of lv) c.done = true; return { rules: [...(low ? [R("azaldi", [cond("distance", ">", full ? 30 : x.cm(30), { who: "su" })], "while", [...(x.act("pump") ? [{ k: "pump" }] : []), led("kirmizi"), ...(x.act("pump") ? [] : [bz("alarm")])], ["SU AZALDI", "SU YETERLI"], { t: "Su azaldı" })] : []), ...(full ? [R("doldu", [cond("distance", "<", x.cm(8), { who: "su" })], "while", [led("mavi", "blink"), ...(x.act("pump") ? [] : [bz("alarm")])], ["DEPO DOLDU", "SU SEVIYESI NORMAL"], { t: "Depo doldu" })] : [])], maps: [{ k: "distance", o: strip(8, "mavi"), as: "gauge", lo: 5, hi: 40, rev: true, good: "high" }], show: ["distance"], screen: "lcd", skip: ["sound", "water", "light"] }; }, words: "su depo\\w* tank\\w*" },
  { id: "nemlendirici", rx: / nemlendirici\w*| buhar makine\w*/, name: "Akıllı nemlendirici", body: "tower", make: (x) => ({ rules: [R("buhar", [cond("hum", "<", x.pct(45))], "while", [{ k: "mist" }, led("mavi")], ["NEMLENDIRIYOR", "NEM YETERLI"], { t: "Buhar" })], show: ["hum", "temp"], screen: "oled" }) },
  { id: "banyo", rx: / (?:banyo|mutfak|tuvalet) (?:fan|havalandir|aspirat)\w*| nem alici\w*/, name: "Akıllı havalandırma", body: "fanbox", make: (x) => ({ rules: [R("fan", [cond("hum", ">", x.pct(65))], "while", [{ k: "fan" }], ["FAN CALISIYOR", "FAN DURDU"], { t: "Fan" })], show: ["hum", "temp"], screen: "lcd" }) },
  { id: "fan", rx: / (?:akilli |otomatik |sicaklik kontrollu )?(?:fan|vantilator)\w* (?:yap|tasarla|kontrol|sistem|kur)\w*| termostat\w*| (?:sicakliga|isiya) gore (?:\w+ )?(?:fan|vantilator)\w*/, name: "Akıllı fan", body: "fanbox", ok: (x) => !x.t.C.some((c) => !["temp", "phone", "hum"].includes(c.k)), make: (x) => ({ rules: [R("fan", [cond("temp", ">", x.deg(28))], "while", [{ k: "fan" }], ["FAN CALISIYOR", "FAN DURDU"], { t: "Fan" })], maps: x.t.C.some((c) => c.map) ? [{ k: "temp", o: { k: "fan" }, as: "speed", lo: 26, hi: 36 }] : [], show: ["temp", "hum"], screen: "lcd" }) },
  { id: "merdiven", rx: / (?:merdiven|koridor)\w*(?: (?:isi|lamba|aydinlat|led)\w*)?/, name: "Merdiven ışığı", body: "tower", make: (x) => ({ name: x.has(/ koridor/) ? "Koridor ışığı" : undefined, rules: [R("isik", [cond("light", "<", x.pct(35)), cond("motion")], "hold", [strip(x.led(20), x.color("beyaz"), x.fx("solid"))], ["ISIK ACIK", "ISIK KAPALI"], { ms: x.ms(20000), t: "Işık" })] }) },
  { id: "dolap", rx: / (?:dolap|cekmece|gardirop)\w* (?:isi|lamba|aydinlat|led)\w*/, name: "Dolap ışığı", body: "tower", make: (x) => ({ rules: [R("isik", [cond("door", null, null, { who: "dolap" })], "while", [strip(x.led(10), x.color("beyaz"))], ["ISIK ACIK", "ISIK KAPALI"], { t: "Işık" })] }) },
  { id: "gece", rx: / gece (?:lamba|isi)\w*| karanlikta (?:\w+ )?(?:yan|parla|isi)\w*/, name: "Gece lambası", body: "lamp", ok: (x) => !x.t.C.some((c) => ["touch", "clap", "ir", "phone", "button", "distance", "door", "sound"].includes(c.k) || (c.k === "motion" && x.t.A.some((a) => a.verb === "off" && a.p0 > c.p0))), make: (x) => { const m = x.k("motion"); return { rules: [R("isik", m ? [cond("light", "<", x.pct(35)), cond("motion")] : [cond("light", "<", x.pct(30))], m ? "hold" : "while", [strip(x.led(12), x.color("sari"), x.fx("solid"), { shape: "ring" })], ["ISIK ACIK", "ISIK KAPALI"], { ms: m ? x.ms(20000) : undefined, t: "Işık" })] }; } },
  { id: "bebek", rx: / bebe[kg]\w*/, name: "Bebek odası bekçisi", body: "console", make: (x) => ({ rules: [R("ses", [cond("sound", ">", 45)], "hold", [strip(8, "mavi", "breathe", { shape: "ring" })], ["BEBEK SES CIKARDI", "SESSIZ"], { ms: x.ms(15000), t: "Ses uyarısı" }), R("isi", [cond("temp", ">", x.deg(26))], "while", [led("kirmizi")], ["ODA COK SICAK", "ODA SICAKLIGI IYI"], { t: "Sıcaklık uyarısı" })], show: ["temp", "hum"], screen: "oled", web: true }), words: "sicakli\\w* ses\\w*" },
  { id: "masa", rx: / (?:masa|calisma|okuma) lamba\w*| abajur\w*| (?:bir |basit |guzel )?lamba (?:yap|tasarla|kur|uret)\w*/, name: "Dokunmatik masa lambası", body: "lamp", ok: (x) => !x.t.C.some((c) => c.k !== "touch" && !(c.k === "phone" && / (?:masa|calisma|okuma) lamba/.test(x.t.s))), make: (x) => ({ rules: [R("lamba", [cond("touch")], "toggle", [strip(x.led(16), x.color("beyaz"), x.fx("solid"), { shape: "ring" })], ["LAMBA ACIK", "LAMBA KAPALI"], { t: "Lamba" })], maps: [{ k: "pot", o: { k: "strip" }, as: "dim", lo: 0, hi: 100 }] }) },
];

// ------------------------------------------------------------ taslak
/** Türlerle yazılan taslak → numaralı plan: in/out listeleri, kimlikler. */
class Draft {
  constructor(name, body) { this.p = { v: 1, name, body, board: "", in: [], out: [], rules: [], maps: [], show: [] }; this.fixed = new WeakSet(); }
  input(c, loose) {
    const w = { k: c.k }; for (const k of ["id", "who", "n", "at", "ms", "code"]) if (c[k] !== undefined) w[k] = c[k]; if (c.k === "every") w.ms = c.ms; else delete w.ms;
    const same = this.p.in.find((x) => x.k === w.k && (loose || ((x.who || "") === (w.who || "") && (w.k !== "clock" || x.at === w.at) && (w.k !== "every" || x.ms === w.ms)))); if (same) return same;
    const i = { id: w.id || IDS[w.k], ...w }; let n = 2; const base = i.id; while (this.p.in.some((x) => x.id === i.id) || this.p.out.some((x) => x.id === i.id)) i.id = base + n++; if (w.k === "clap") i.n = w.n || 2; this.p.in.push(i); return i;
  }
  cond(c) {
    if (c.rule) return { rule: c.rule, ...(c.not ? { not: true } : {}) }; const i = this.input(c), D = IN[c.k], o = { in: i.id };
    if (!D.ev && !D.bool) { o.op = c.op || D.def[0]; o.v = c.v ?? (o.op === D.def[0] ? D.def[1] : { distance: 60, temp: 18, hum: 40, wtemp: 30, light: 60, soil: 70, weight: 100, water: 10, sound: 10 }[c.k] ?? D.def[1]); if (c.off) o.off = c.off; if (c.user) this.fixed.add(o); }
    if (c.not) o.not = true; if (c.level) o.level = true; if (c.for) o.for = c.for; return o;
  }
  out(a) {
    const o = {}, fx = a.fx; for (const k of ["k", "role", "color", "n", "shape", "off", "on"]) if (a[k] !== undefined) o[k] = a[k];
    let x = this.p.out.find((q) => q.k === o.k && (o.k === "servo" ? (q.role || "") === (o.role || "") : o.k === "led" ? !o.color || q.color === o.color : true));
    if (!x) { const base = { led: { kirmizi: "kirmizi", yesil: "yesil", mavi: "mavi", sari: "sari" }[o.color] || "isik", strip: "serit", buzzer: "zil", relay: "role", servo: plain(o.role || "servo").split(" ")[0], fan: "fan", pump: "pompa", mist: "buhar", vib: "titresim", lock: "kilit", lcd: "ekran", oled: "ekran", seg: "gosterge" }[o.k]; let id = base, n = 2; while (this.p.out.some((q) => q.id === id) || this.p.in.some((q) => q.id === id)) id = base + n++; x = { id, ...o }; this.p.out.push(x); }
    else if (a.force) for (const k of ["n", "shape"]) if (o[k] !== undefined) x[k] = o[k];
    if (a.k === "strip" && a.color && x.color !== a.color && this.p.rules.length) { const d2 = { out: x.id, color: a.color }; if (fx && fx !== "solid") d2.fx = fx; return d2; }
    const d = { out: x.id }; if (fx && !(x.k === "strip" && fx === "solid")) d.fx = fx; if (a.inv) d.inv = true; if (a.quiet) d.quiet = true; return d;
  }
  rule(r) { const ids = this.p.rules.map((x) => x.id); let id = r.id, n = 2; while (ids.includes(id)) id = r.id + n++; const q = { id, if: r.if.map((c) => this.cond(c)), mode: r.mode, do: r.do.map((a) => this.out(a)), say: r.say, ...(r.t ? { t: r.t } : {}), ...(r.ms ? { ms: r.ms } : {}), ...(r.rest ? { rest: r.rest } : {}), ...(r.any && r.if.length > 1 ? { any: true } : {}), ...(r.show ? { show: r.show } : {}) }; if (r.reset) q.reset = this.cond(r.reset); this.p.rules.push(q); return q; }
  map(m) { const i = this.input({ k: m.k }, true), d = this.out(m.o); this.p.maps.push({ in: i.id, out: d.out, as: m.as, lo: m.lo, hi: m.hi, ...(m.rev ? { rev: true } : {}), ...(m.good ? { good: m.good } : {}) }); }
  show(k) { const i = this.input({ k }, true); if (!this.p.show.includes(i.id)) this.p.show.push(i.id); }
  screen(k) { if (k && !this.p.out.some((o) => CLASS[o.k] === "scr")) this.out({ k }); }
  kindOf(c) { return this.p.in.find((i) => i.id === c.in)?.k; }
}

// ------------------------------------------------------------ cümle → bölümler
/** Adın hemen önündeki renk o ışığındır: "yeşil led", "mavi bir ışık". */
function paint(t) { for (const a of t.A) if (!a.done && (CLASS[a.k] === "light" || (a.fam === "light" && a.verb === "on"))) { const c = t.colors.find((x) => !x.done && x.p1 <= a.p0 && /^(?: (?:bir|renk|renkli|tek|kucuk|buyuk|guclu|parlak|\d+))*$/.test(t.s.slice(x.p1, a.p0))); if (c) { a.color = c.c; c.done = true; t.mark(c.p0, c.p1); } } }
/** Koşul(lar) + ardından gelen işler. Türkçede koşul önce gelir: yeni bir koşul yeni bölüm açar. */
function clauses(t) {
  paint(t);
  const ev = [...t.C.filter((c) => !c.done).map((c) => ({ c, p: c.p0 })), ...t.A.filter((a) => !a.done).map((a) => ({ a, p: a.p0 }))];
  // ardında eylem olmayan renk de bir iştir: "yaklaşınca kırmızı, uzaklaşınca yeşil yansın"
  for (const c of t.colors.filter((x) => !x.done)) { const near = ev.some((e) => e.a && (e.a.fam === "light" || CLASS[e.a.k] === "light") && Math.abs(e.p - c.p1) < 26 && !ev.some((q) => q.c && q.p > Math.min(e.p, c.p0) && q.p < Math.max(e.p, c.p0))), prev = ev.filter((e) => e.p < c.p0).sort((x, y) => y.p - x.p)[0]; if (!near && prev?.c) ev.push({ a: { verb: "on", fam: "light", p0: c.p0, p1: c.p1, txt: t.s.slice(c.p0, c.p1) }, p: c.p0 }); }
  ev.sort((x, y) => x.p - y.p); const G = []; let g = null;
  for (const e of ev) { if (!g || (e.c && g.acts.length)) { g = { conds: [], acts: [], p0: e.p }; G.push(g); } (e.c ? g.conds : g.acts).push(e.c || e.a); }
  // "hareket olunca yanan, karanlıkta çalışan lamba": aynı adı niteleyen iki koşul birlikte aranır
  for (let i = 0; i < G.length - 1; i++) { const a = G[i], b = G[i + 1]; if (a.conds.length && a.acts.length && a.acts.every((x) => x.verb === "on" && /[ae]n$/.test(x.txt)) && b.acts.some((x) => x.k) && b.acts.every((x) => x.verb !== "off")) { b.conds.unshift(...a.conds); b.acts.unshift(...a.acts); b.p0 = a.p0; G.splice(i--, 1); } }
  G.forEach((x, i) => { const L = G[i - 1] && [...G[i - 1].conds, ...G[i - 1].acts].at(-1); x.p1 = G[i + 1]?.p0 ?? t.s.length; x.s0 = L ? L.p1 : 0; }); return G;
}
/** Bölümdeki ad ve eylemleri birleştirir: "yanan … lamba" tek ışıktır; adı söylenmeyen eylem en son anılan nesneye gider. */
function works(t, g, subject, ahead, based) {
  const N = g.acts.filter((a) => a.k).map((a) => ({ ...a })), lone = [], fits = (n, v) => v.fam === "any" || !!FAM[n.k]?.includes(v.fam);
  for (const v of g.acts.filter((a) => a.verb)) {
    const F = N.filter((n) => fits(n, v)), b = F.filter((n) => n.p0 < v.p0).at(-1), a = F.find((n) => n.p0 > v.p0), n = b && (!b.verbed || b.hit === v.verb || !a) ? b : a || b;
    if (n) { n.hit = n.verbed && n.hit !== v.verb ? "on" : v.verb; n.verbed = true; if (v.fx) n.fx = v.fx; if (v.color && !n.color) n.color = v.color; } else lone.push(v);
  }
  for (const v of lone) {
    const S = [...(subject || []), ...ahead].filter((n) => fits(n, v)), s = subject?.some((n) => fits(n, v)) ? subject.filter((n) => fits(n, v)) : S.slice(0, 1), dup = N.find((n) => n.ref && s.some((q) => q.k === n.k && q.role === n.role));
    if (dup) { dup.hit = dup.hit !== v.verb ? "on" : v.verb; if (v.fx) dup.fx = v.fx; if (v.color) dup.color = v.color; } else if (s.length) for (const q of s) N.push({ ...q, ref: true, hit: v.verb, verbed: true, fx: v.fx || (v.verb === "off" ? undefined : q.fx), ...(v.color ? { color: v.color } : {}), p0: v.p0, p1: v.p1 });
    else if (v.fam === "light") { const x = N.find((n) => n.k === "light"); if (x) { x.hit = x.hit && x.hit !== v.verb ? "on" : v.verb; if (v.fx) x.fx = v.fx; if (v.color && !x.color) x.color = v.color; } else N.push({ k: "light", verb0: true, hit: v.verb, fx: v.fx, color: v.color, p0: v.p0, p1: v.p1, txt: v.txt }); } else if (v.fam === "sound") N.push({ k: "buzzer", fx: "alarm", soft: true, hit: v.verb, p0: v.p0, p1: v.p1 }); else if (based) N.push({ k: "main", hit: v.verb, p0: v.p0, p1: v.p1 });
  }
  let O = N.filter((n) => !n.weak || n.hit); const names = N.filter((n) => n.k !== "show" && n.k !== "main" && !n.soft);
  // aynı işi gören sözler birleşir
  const snd = O.filter((n) => n.k === "buzzer"); if (snd.length > 1) { const hard = snd.filter((n) => !n.soft), L = hard.length ? hard : snd, best = SOUND.find((f) => L.some((n) => n.fx === f)); O = O.filter((n) => n.k !== "buzzer" || n === snd[0]); snd[0].fx = best; snd[0].hit = snd.find((n) => n.verbed)?.hit || "on"; }
  if (O.some((n) => n.soft && n.k === "buzzer" && n.fx === "alarm" && !n.verbed) && O.length > 1) O = O.filter((n) => !(n.soft && n.k === "buzzer" && !n.verbed));
  if (O.some((n) => n.k === "servo" && !n.generic)) O = O.filter((n) => !n.generic); if (O.some((n) => n.k === "lock")) O = O.filter((n) => !(n.k === "servo" && n.weak)); if (O.some((n) => n.k === "servo" && !n.weak)) O = O.filter((n) => !(n.k === "servo" && n.weak)); if (O.some((n) => n.k === "pump")) O = O.filter((n) => !(n.k === "servo" && n.role === "vana"));
  return { O, names };
}
/** Bölümün yakınındaki ölçü. */
const near = (t, g, u, lo, hi, before) => { const m = t.M.find((x) => x.u === u && !x.done && x.p0 >= g.p0 - 42 && x.p0 < g.p1 && +x.v >= lo && +x.v <= hi && (before == null || x.p0 <= before)); if (m) { m.done = true; t.mark(m.p0, m.p1); } return m?.v; };

/** Işık türünü ve rengini seçer: tek başına bir ışık halka/şerit, başkalarının yanındaki küçük bir LED olur. */
function lights(t, g, O, conds, based) {
  const L = O.filter((n) => CLASS[n.k] === "light"), small = O.filter((n) => n.k !== "show").length > 1 || based || conds.some((c) => DANGER.has(c.k)), out = [];
  const cols = t.colors.filter((c) => !c.done && c.p0 >= g.s0 && c.p0 < g.p1);
  for (const n of L) { const c = !n.color && cols.filter((x) => !x.done).sort((x, y) => Math.abs(x.p1 - n.p0) - Math.abs(y.p1 - n.p0))[0]; if (c) { c.done = true; t.mark(c.p0, c.p1); n.color = c.c; } n.n = n.n || near(t, g, "led", 1, 60); }
  for (const c of cols.filter((x) => !x.done)) if (L.length) { c.done = true; t.mark(c.p0, c.p1); L.push({ ...L.at(-1), color: c.c, n: undefined, extra: true }); }
  for (const n of L) {
    const twin = out.find((x) => (!x.color || !n.color || x.color === n.color) && !n.extra); if (twin) { twin.color ||= n.color; twin.n ||= n.n; twin.lamp ||= n.lamp; twin.led ||= n.led; twin.shape ||= n.shape; if (n.k === "strip") twin.k = "strip"; if (n.fx) twin.fx = n.fx; if (n.hit && n.verbed) twin.hit = n.hit; continue; } out.push(n);
  }
  for (const n of out) if (n.k === "light") { const big = n.lamp || (n.n || 0) > 1 || /rainbow|flame|breathe|chase/.test(n.fx || "") || (!small && !n.led); n.k = big && out.length === 1 ? "strip" : "led"; }
  for (const n of out) { if (n.k === "strip") { n.n ||= 12; if (n.fx === "blink" && (n.color === "kirmizi" || (!n.color && conds.some((c) => DANGER.has(c.k) || ["door", "motion"].includes(c.k))))) n.fx = "alarm"; n.color ||= "beyaz"; } else n.color ||= conds.some((c) => DANGER.has(c.k) || ["door", "motion"].includes(c.k)) ? "kirmizi" : "yesil"; }
  return [...O.filter((n) => CLASS[n.k] !== "light"), ...out];
}
const WORDS = [[/ topra[kg]\w* nem\w*/, "soil"], [/ su(?:yun|yu)? (?:sicakli|isi|derece)\w*/, "wtemp"], [/ (?:sicakli[kg]|derece|isi)\w*/, "temp"], [/ nem\w*/, "hum"], [/ mesafe\w*| uzakli[kg]\w*/, "distance"], [/ (?:isik|aydinlik) (?:seviye|siddet|miktar|duzey)\w*/, "light"], [/ agirli[kg]\w*| gram\w*/, "weight"], [/ gaz (?:seviye|miktar|duzey)\w*| hava kalite\w*/, "gas"]];
const SAYS = { strip: "ISIK", led: "ISIK", fan: "FAN", pump: "POMPA", mist: "BUHAR", vib: "TITRESIM", lock: "KILIT" };
/** Kuralın seri ekrandaki ve LCD'deki sözleri (açık, kapalı), adı ve kimliği. */
function wording(lead) {
  const role = lead.role, U = plain(role || "").toUpperCase(), al = /siren|alarm/.test(lead.fx || "");
  if (lead.k === "servo") return { id: plain(role).split(" ")[0], t: cap(role), say: { perde: ["PERDE ACIK", "PERDE KAPALI"], mama: ["MAMA VERILIYOR", "MAMA VERILDI"], bariyer: ["BARIYER KALKTI", "BARIYER INDI"], kol: lead.fx === "wave" ? ["SELAM VERIYOR", "KOL INDI"] : ["KOL KALKTI", "KOL INDI"] }[role] || [`${U} ACILIYOR`, `${U} KAPANIYOR`] };
  if (lead.k === "buzzer") return al ? { id: "alarm", t: "Alarm", say: ["ALARM CALIYOR", "ALARM SUSTU"] } : lead.fx === "bell" ? { id: "zil", t: "Zil", say: ["ZIL CALIYOR", "ZIL SUSTU"] } : { id: "bip", t: "Ses", say: ["SES CALIYOR", "SES SUSTU"] };
  if (lead.k === "relay") return { id: plain(role || "cihaz").split(" ")[0], t: cap(role || "cihaz"), say: [`${U || "CIHAZ"} ACIK`, `${U || "CIHAZ"} KAPALI`] }; if (lead.k === "fan" && role === "motor") return { id: "motor", t: "Motor", say: ["MOTOR DONUYOR", "MOTOR DURDU"] }; if (lead.role === "sabun") return { id: "doz", t: "Doz", say: ["SIVI VERILIYOR", "HAZIR"] };
  const N = SAYS[lead.k]; return { id: { strip: "isik", led: "isik", fan: "fan", pump: "pompa", mist: "buhar", vib: "titresim", lock: "kilit" }[lead.k], t: { strip: "Işık", led: "Işık", fan: "Fan", pump: "Pompa", mist: "Buhar", vib: "Titreşim", lock: "Kilit" }[lead.k], say: lead.k === "fan" || lead.k === "pump" ? [`${N} CALISIYOR`, `${N} DURDU`] : [`${N} ACIK`, `${N} KAPALI`] };
}

/** İki saat arası (ms). */
const gap = (a, b) => { const f = (x) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; }; return ((f(b) - f(a) + 1440) % 1440 || 720) * 6e4; };
/** Kapatan koşul: "tekrar basınca sönsün", "26 derecenin altına inince dursun", "ışık gelince kapansın". */
function oppose(D, r, conds, ms) {
  const c = conds[0], q = r.if.find((z) => D.kindOf(z) === c.k), inv = { "<": ">", ">": "<" };
  if (q && c.k === "clock") { r.ms = gap(D.p.in.find((i) => i.id === q.in).at, c.at); r.mode = "pulse"; return; }
  if (q && HOT.has(c.k)) { r.mode = "toggle"; delete r.ms; return; }
  if (q && c.k === "motion") { if (ms) { r.ms = ms; r.mode = "hold"; } return; }
  if (q && q.v != null) { if (c.v != null && c.v !== q.v) q.off = Math.round(Math.abs(c.v - q.v) * 10) / 10; if (r.mode === "hold" && !ms) { r.mode = "while"; delete r.ms; } return; }
  if (q) return;
  if (HOT.has(c.k) || c.k === "card" || c.k === "keypad") { r.mode = "latch"; if (r.ms && r.ms < 60000) delete r.ms; r.reset = D.cond(c); return; }
  const x = D.cond(c); if (x.op) { x.op = inv[x.op]; r.if.unshift(x); } else r.if.unshift({ ...x, not: !x.not }); if (x.not === false) delete x.not;
}

/** Cümledeki bölümleri plana işler. Yeni bir bağ kurulduysa true. */
function extend(D, t, ctx, based, skip = [], alias = {}) {
  const p = D.p, G = clauses(t), later = (i) => G.slice(i + 1).flatMap((x) => x.acts.filter((a) => a.k && a.k !== "show" && !a.soft)); let link = false, subject = null;
  if (t.C.some((c) => c.k === "wtemp") || / su(?:yun|yu|nun)? (?:sicakli|isi|derece)/.test(t.s)) for (const g of G) for (const c of g.conds) if (c.k === "temp" && !/ (?:hava|oda|ortam)/.test(c.txt)) c.k = "wtemp";   // konu suysa derece de suyundur
  const anyCond = G.some((g) => g.conds.some((c) => !c.what && c.k !== "phone")) || G.some((g) => g.conds.some((c) => c.k === "phone"));
  const deny = [];
  G.forEach((g, gi) => {
    let conds = g.conds.map((c) => ({ ...c, k: alias[c.k] || c.k })); const neg = g.acts.some((a) => a.verb === "neg"); g.acts = g.acts.filter((a) => a.verb !== "neg");
    for (const c of conds.filter((x) => x.what)) D.show(c.k); conds = conds.filter((c) => !c.what);
    if (conds.some((c) => c.k === "phone")) { p.web = true; if (based || conds.length > 1 || G.some((x) => x !== g && x.conds.some((q) => q.k !== "phone" && !q.what))) conds = conds.filter((c) => c.k !== "phone"); }
    for (const c of conds) {
      if (c.k === "level") { c.k = "distance"; c.who = "su"; c.v = near(t, g, "cm", 2, 400) ?? (c.op === ">" ? 30 : 8); }
      else if (RANGE[c.k]) { const [u, lo, hi] = RANGE[c.k], v = near(t, g, u, lo, hi); if (v !== undefined) { c.v = v; c.user = true; if (c.k === "temp" && v >= 70) c.k = "wtemp"; } else if (c.far) c.v = c.far; }
      if (c.k === "clap") c.n = near(t, g, "kez", 1, 4) ?? c.n ?? 2; if (c.k === "keypad") c.code = ctx.code("1234"); if (c.who) c.who = { kapi: "kapı", buzdolab: "buzdolabı", buzdolap: "buzdolabı", dolab: "dolap", kapag: "kapak", cekmece: "çekmece", cam: "pencere" }[c.who] || c.who;
      if (c.k === "door" && c.open) c.for = near(t, g, "sure", 500, 36e5, c.p1) || 10000;
      if (!IN[c.k].ev && c.k !== "motion" && / (?:saniye|dakika)\w* (?:boyunca|surerse)/.test(t.s.slice(Math.max(0, g.p0 - 30), c.p1 + 4))) { const v = near(t, g, "sure", 500, 36e5, c.p1); if (v) c.for = v; }
    }
    if (neg && conds.length && !g.acts.length) { deny.push(...conds.filter((c) => !IN[c.k].ev)); return; }
    let ms = near(t, g, "sure", 100, 864e5); const seg = t.s.slice(Math.max(0, g.p0 - 1), g.p1 + 1), { O, names } = works(t, g, subject, later(gi), based);
    if (names.length) subject = names; if (conds.length && !g.acts.length && subject) O.push(...subject.map((n) => ({ ...n, hit: "on" })));
    const shows = O.filter((a) => a.k === "show"), wide = t.s.slice(Math.max(0, g.s0 - 1), g.p1 + 1); let work = O.filter((a) => a.k !== "show");
    // hazır tasarımın kendi parçaları yeniden eklenmez
    if (based) { const mine = (a) => a.k === "main" || skip.includes(CLASS[a.k]) || skip.includes(a.k), M = work.filter(mine); work = work.filter((a) => !mine(a)); if (M.length && !work.length && p.rules[0]) g.main = M.some((a) => a.hit === "on") ? "on" : M.some((a) => a.hit === "off") ? "off" : ""; }
    // --- gösterge: ne ölçülecekse ekrana
    if (shows.length) {
      const S = shows.filter((a) => !a.soft), K = [...new Set([...conds.map((c) => c.k), ...WORDS.filter(([r]) => r.test(wide)).map(([, k]) => k), ...(based ? [] : p.in.map((i) => i.k))])].filter((k) => IN[k] && !IN[k].ev && !(k === "hum" && !/ (?!topra)\w+ nem/.test(wide)) && !(k === "temp" && / su(?:yun|yu)? (?:sicakli|isi|derece)/.test(wide)));
      if (K.length || based) { if (!p.web || S.length) D.screen(S.some((a) => a.oled) || (p.web && !S.some((a) => a.lcd)) ? "oled" : S.some((a) => a.seg) && K.length === 1 ? "seg" : "lcd"); for (const k of K.slice(0, 3)) D.show(k); link = true; }
    }
    // başında koşul yokken anılan nesne yalnız konudur: "garaj kapısı yap, araba yaklaşınca açılsın"
    if (!conds.length && !based && !p.rules.length && anyCond && !work.every((a) => a.hit === "off")) return;
    // --- sürekli bağlar: "müziğe göre", "yaklaştıkça"
    const cont = conds.find((c) => c.map);
    if (cont) {
      work = lights(t, g, work, conds, based); conds = conds.filter((c) => !c.map);
      for (const a of work) {
        const as = { buzzer: "rate", strip: cont.k === "sound" ? "vu" : cont.k === "pot" || cont.k === "light" ? "dim" : "gauge", led: "dim", servo: "angle", fan: "speed" }[a.k]; if (!as || (as === "rate" && cont.k !== "distance")) continue; const [lo, hi] = { distance: [5, 60], temp: [24, 36], sound: [5, 95], pot: [0, 100], light: [0, 100] }[cont.k];
        if (p.maps.some((m) => CLASS[p.out.find((o) => o.id === m.out)?.k] === CLASS[a.k])) continue; D.map({ k: cont.k, o: a, as, lo, hi, rev: cont.k === "light" || (cont.k === "distance" && as !== "angle"), good: "low" }); link = true;
        if ((as === "dim" || as === "speed") && !p.rules.length) { const w = wording(a); D.rule({ id: w.id, if: [], mode: "always", do: [a], say: w.say, t: w.t }); }
      }
      if (!conds.length) return;
    }
    if (!work.length && !g.main) { if (based && conds.length) turn(D, t, p.rules[0], conds, ms) && (link = true); else if (ms && p.rules.length && !conds.length) { p.rules.at(-1).ms = ms; link = true; } return; }
    const off = g.main ? g.main === "off" : work.every((a) => a.hit === "off"), target = off && [...p.rules].reverse().find((r) => g.main || r.do.some((d) => work.some((a) => CLASS[a.k] === CLASS[p.out.find((o) => o.id === d.out)?.k] && !d.inv)));
    if (off && target) { if (conds.length) oppose(D, target, conds, ms); else if (ms) { target.ms = ms; target.mode = target.mode === "toggle" ? "pulse" : target.mode === "while" ? "hold" : target.mode; } link = true; return; }
    if (g.main) { if (conds.length) turn(D, t, p.rules[0], conds, ms); else if (ms) p.rules[0].ms = ms; link = true; return; }
    work = lights(t, g, work, conds, based); for (const a of work) if (a.hit === "off") a.inv = true;
    if (!conds.length && !based && !p.rules.length && !work.some((a) => CLASS[a.k] === "light" && !a.inv)) return;   // koşulsuz pompa, siren, röle kurulmaz
    // --- aynı koşullu kural varsa oraya eklenir
    const same = (r) => r.if.some((z) => { const i = p.in.find((q) => q.id === z.in), c = i && conds.find((q) => q.k === i.k && (q.who || "") === (i.who || "")); return c && (c.op ?? z.op) === z.op && !c.not === !z.not && !(c.user && D.fixed.has(z) && c.v !== z.v) && (!["clock", "every"].includes(c.k) || based); }), own = (r) => r.do.some((d) => work.some((a) => CLASS[a.k] === CLASS[p.out.find((o) => o.id === d.out)?.k]));
    let host = conds.length ? p.rules.find(same) : based || p.rules.length ? p.rules[0] : null;
    if (!host && based && conds.length && p.rules.length && work.every((a) => own({ do: p.rules[0].do }) && p.rules[0].do.some((d) => CLASS[p.out.find((o) => o.id === d.out)?.k] === CLASS[a.k])) && !g.kept) { turn(D, t, p.rules[0], conds, ms); ms = undefined; if (D.amending && conds.some((c) => c.too)) { link = true; return; } host = p.rules[0]; }
    if (host) {
      for (const c of conds) { const i = p.in.find((q) => q.k === c.k && (q.who || "") === (c.who || "") && (c.k !== "clock" || q.at === c.at)), z = i && host.if.find((q) => q.in === i.id); if (z) { if (c.v != null && c.user) { z.v = c.v; delete z.off; D.fixed.add(z); } if (c.for) z.for = c.for; if (c.n) i.n = c.n; } else { host.if.push(D.cond(c)); if (IN[c.k].ev) host.any = true; } }
      for (const a of work) {
        const mine = host.do.map((d) => ({ d, o: p.out.find((x) => x.id === d.out) })).find(({ o }) => CLASS[o.k] === CLASS[a.k] && !(o.k === "led" && a.color && a.color !== o.color && host.do.length > 1 && a.k === "led" && !based));
        if (mine) { if (a.fx && !(!D.amending && mine.o.k === "buzzer" && SOUND.indexOf(a.fx) > SOUND.indexOf(mine.d.fx))) mine.d.fx = a.fx; if (a.color && mine.o.k === a.k && t.colors.some((c) => c.done && c.c === a.color)) mine.o.color = a.color; if (a.n && mine.o.k === "strip" && a.k === "strip" && a.n !== 12) mine.o.n = a.n; if (a.fx === "solid") delete mine.d.fx; }
        else host.do.push(D.out({ ...a, force: true }));
      }
      if (ms && ["hold", "pulse", "latch"].includes(host.mode)) host.ms = ms; else if (ms && host.mode === "while") { host.mode = "hold"; host.ms = ms; } link = true; return;
    }
    if (conds.some((c) => c.k === "temp" && c.op === ">" && !c.user) && work.some((a) => a.role === "ısıtıcı" || a.role === "soba" || a.role === "kombi")) conds.find((c) => c.k === "temp").op = "<";
    if (/ derece(?:de| ol)/.test(seg) && work.some((a) => ["ısıtıcı", "soba", "kombi"].includes(a.role))) for (const c of conds) if (c.k === "temp") c.op = "<";
    const any = conds.length > 1 && (/ (?:ya da|veya|yahut) /.test(seg) || conds.filter((c) => IN[c.k].ev).length > 1 || conds.every((c) => DANGER.has(c.k))), md = modeOf(conds, work, ms); if (/ (?:tekrar|bir daha|yeniden|ikinci kez|acilip kapan|acip kapat|ac kapa)/.test(seg) && conds.some((c) => HOT.has(c.k))) { md.mode = "toggle"; delete md.ms; }
    const lead = work.find((a) => a.k !== "buzzer" && !a.inv) || work.find((a) => !a.inv) || work[0], w = wording(lead); if (work.every((a) => a.inv)) { w.say = [...w.say].reverse(); if (md.mode === "toggle") for (const a of work) a.inv = false; }
    if (conds.length > 1 && !any) conds.sort((x, y) => (IN[x.k].ev ? 2 : x.k === "motion" || x.k === "distance" ? 1 : 0) - (IN[y.k].ev ? 2 : y.k === "motion" || y.k === "distance" ? 1 : 0));
    D.rule({ id: w.id, if: conds, mode: md.mode, ms: md.ms, rest: md.rest, any, do: work, say: p.rules.some((r) => r.say[0] === w.say[0]) ? w.say.map((x) => `${x} ${p.rules.length + 1}`) : w.say, t: p.rules.some((r) => r.t === w.t) ? `${w.t} ${p.rules.length + 1}` : w.t, reset: md.reset ? { k: md.reset } : undefined }); link = true;
  });
  for (const c of deny) if (p.rules[0]) { const x = D.cond(c); if (x.op) x.op = { "<": ">", ">": "<" }[x.op]; else if (x.not) delete x.not; else x.not = true; if (!p.rules[0].any) { p.rules[0].if.unshift(x); link = true; } }
  return link;
}
/** Aynı işi başka bir koşul da başlatsın: "alkışlayınca da açılsın". */
function also(D, r, conds, ms) {
  const p = D.p, ev = conds.every((c) => IN[c.k].ev), acts = r.do.map((d) => ({ ...p.out.find((o) => o.id === d.out), fx: d.fx }));
  if ((r.any || r.if.length < 2) && (["hold", "pulse", "latch", "toggle"].includes(r.mode) || !ev)) { r.if.push(...conds.map((c) => D.cond(c))); if (r.if.length > 1) r.any = true; if (ms) r.ms = ms; return true; }
  const md = modeOf(conds, acts, ms); let id = r.id, n = 2; while (p.rules.some((q) => q.id === id)) id = r.id + n++; p.rules.push({ id, if: conds.map((c) => D.cond(c)), mode: md.mode, ...(md.ms ? { ms: md.ms } : {}), do: JSON.parse(JSON.stringify(r.do)), say: r.say.map((x) => `${x} ${n - 1}`), t: `${r.t || cap(r.id)} ${n - 1}`, ...(conds.length > 1 && ev ? { any: true } : {}), ...(md.reset ? { reset: D.cond({ k: md.reset }) } : {}) }); return true;
}
/** Söylenen koşul asıl kuralı nasıl değiştirir: "…da" → ya da · karanlık, "sadece" → ayrıca aranır · yoksa yerine geçer. */
function turn(D, t, r, conds, ms) {
  if (!r || !conds.length) return false; const kinds = r.if.map((c) => D.kindOf(c));
  if (D.amending && conds.some((c) => c.too)) return also(D, r, conds, ms);
  if (D.amending && !r.any && conds.every((c) => !IN[c.k].ev && !kinds.includes(c.k)) && (/ (?:sadece|yalniz\w*|yalnizca|ancak|tek) /.test(t.s) || (conds.every((c) => c.k === "light") && !kinds.every((k) => k === "distance")))) { r.if.unshift(...conds.map((c) => D.cond(c))); if (ms) r.ms = ms; return true; }
  return retarget(D, r, conds, ms);
}
/** Hazır tasarımın ilk kuralına kullanıcının söylediği koşulu koyar: "alkışlayınca açılan çöp kutusu". */
function retarget(D, r, conds, ms) {
  if (!r || !conds.length) return false; const p = D.p, kinds = r.if.map((c) => D.kindOf(c)), hit = conds.filter((c) => kinds.includes(c.k));
  if (hit.length) { for (const c of hit) { const z = r.if.find((q) => D.kindOf(q) === c.k), i = p.in.find((q) => q.id === z.in); if (c.user) { z.v = c.v; D.fixed.add(z); } if (c.op && c.op !== z.op && !c.user) z.op = c.op; if (c.n) i.n = c.n; if (c.for) z.for = c.for; } for (const c of conds.filter((q) => !hit.includes(q))) r.if.unshift(D.cond(c)); }
  else { const old = r.if.map((c) => c.in); r.if = conds.map((c) => D.cond(c)); if (conds.length > 1 && conds.every((c) => IN[c.k].ev)) r.any = true; else delete r.any; const live = new Set([...p.rules.flatMap((q) => [...q.if.map((c) => c.in), q.reset?.in]), ...p.maps.map((m) => m.in), ...p.show]); p.in = p.in.filter((i) => live.has(i.id) || !old.includes(i.id)); const acts = r.do.map((d) => ({ ...p.out.find((o) => o.id === d.out), fx: d.fx })), md = modeOf(conds, acts, ms); if (conds.some((c) => IN[c.k].ev) || r.mode === "while" || r.mode === "toggle") { r.mode = md.mode; if (md.ms) r.ms = ms || (["hold", "pulse"].includes(r.mode) && r.ms) || md.ms; else delete r.ms; } }
  if (ms) r.ms = ms; return true;
}

/** İstekteki ölçü ve bilgileri okur; okunan yer anlaşılmış sayılır. */
function helper(t) {
  const take = (u, d, lo = -1e9, hi = 1e12) => { const m = t.M.find((x) => x.u === u && !x.done && +x.v >= lo && +x.v <= hi); if (!m) return d; m.done = true; t.mark(m.p0, m.p1); return m.v; }, use = (c) => { c.done = true; const { p0: _a, p1: _b, txt: _c, done: _d, ...o } = c; return o; };
  return { t, cm: (d) => take("cm", d, 2, 400), deg: (d) => take("derece", d, -30, 110), pct: (d) => take("yuzde", d, 0, 100), ms: (d) => take("sure", d, 100, 864e5), led: (d) => take("led", d, 1, 60), code: (d) => String(take("sifre", d)),
    has: (r) => { const m = r.exec(t.s); if (m) t.mark(m.index, m.index + m[0].length); return !!m; }, k: (k) => { const c = t.C.find((x) => x.k === k && !x.what); return c ? use(c) : null; }, all: (k, d = []) => { const l = t.C.filter((x) => x.k === k && !x.what).map(use); return l.length ? l : d; }, /** Saatli iş: açılış saati, süresi; yalnız kapanış söylendiyse ters çalışır. */
    times: () => { const L = t.C.filter((c) => c.k === "clock").map((c, i, l) => ({ c, off: t.A.find((a) => a.verb && a.p0 > c.p0 && a.p0 < (l[i + 1]?.p0 ?? 1e9))?.verb === "off" })), on = L.find((x) => !x.off), off = L.find((x) => x !== on && (x.off || on)); for (const x of L) x.c.done = true; if (!L.length) return {}; for (const a of t.A) if (a.verb) a.done = true; return on ? { on: use(on.c), ms: off ? gap(on.c.at, off.c.at) : 432e5 } : { on: use(L[0].c), inv: true, ms: 432e5 }; }, trig: (ks) => { const c = t.C.find((x) => ks.includes(x.k) && !x.what); if (!c) return null; const o = use(c); if (o.k === "clap") o.n = take("kez", o.n || 2, 1, 4); if (o.k === "phone") t.web = true; return o; }, act: (k) => t.A.some((a) => a.k === k),
    color: (d) => { const c = t.colors.find((x) => !x.done); if (!c) return d; c.done = true; t.mark(c.p0, c.p1); return c.c; }, fx: (d) => t.A.find((x) => x.fam === "light" && x.fx && x.fx !== "blink")?.fx || d, blink: () => (t.A.some((x) => x.fx === "blink") ? "blink" : undefined),
    /** Bir koşuldan sonraki işleri tasarım kendisi yaptıysa yeniden eklenmesin. */
    late: (cls, k) => { const c = t.C.find((x) => x.k === k); if (c) { c.done = true; for (const a of t.A) if (a.p0 > c.p0 && (cls.includes(a.fam) || cls.includes(CLASS[a.k]))) a.done = true; } return []; } };
}

// ------------------------------------------------------------ dışa açılan işler
/** İstek → { plan, left, name, arch } ya da null (kurucunun işi değil). opts: { board } */
export function compose(request, opts = {}) {
  const t = read(request); if (HARD.test(t.s) || t.s.length > 700) return null; const ctx = helper(t), arch = ARCH.find((a) => a.rx.test(t.s) && (!a.ok || a.ok(ctx))), D = new Draft(arch?.name || "", arch?.body || ""), p = D.p; let skip = [];
  if (arch) {
    const zone = [...t.s.matchAll(new RegExp(arch.rx.source, "g"))].map((m) => [m.index, m.index + m[0].length]), a = arch.make(ctx), pc = !opts.board || opts.board === "esp32"; for (const [x, y] of zone) t.mark(x, y);
    // adın içindeki sözler ("gaz alarmı"nın alarmı, "gece lambası"nın lambası) yeniden yorumlanmaz
    for (const x of [...t.C, ...t.A]) if (zone.some(([m, n]) => x.p0 >= m && x.p1 <= n)) x.done = true;
    if (a.name) p.name = a.name; for (const r of a.rules || []) D.rule(r); for (const m of a.maps || []) D.map(m); D.screen(a.screen); for (const k of a.show || []) D.show(k); if (a.clockShow) p.clock = true; if ((a.web && pc) || t.web) p.web = true; skip = a.skip || [];
    if (arch.words) for (const m of t.s.matchAll(new RegExp(` (?:${arch.words.split(" ").join("|")})(?= )`, "g"))) t.mark(m.index, m.index + m[0].length);
  }
  const link = extend(D, t, ctx, !!arch, skip, arch?.alias); if ((!arch && !link) || (!p.out.length && !(p.web && p.show.length)) || (!p.rules.length && !p.maps.length && !p.show.length)) return null;
  if (p.in.some((i) => i.k === "phone")) p.web = true; if (/ (?:powerbank|pil(?:li|le)?|batarya\w*|tasinabilir) /.test(t.s)) p.power = "powerbank";
  const rest = leftover(t), left = rest.filter(isKey); if (!arch && left.length && p.rules.some((r) => r.mode === "always")) return null;   // koşulu anlaşılmadı
  p.board = KARTLAR[opts.board] ? opts.board : p.web ? "esp32" : "uno"; if (p.web) p.board = "esp32"; if (!p.name) p.name = nameOf(p); if (!p.body) p.body = bodyOf(p); return { plan: tidy(p), left, soft: rest.filter((w) => !isKey(w)), name: p.name, arch: arch?.id || "" };
}
/** Kullanılmayan girişleri atar, boş alanları temizler. */
function tidy(p) { const live = new Set([...p.rules.flatMap((r) => [...r.if.map((c) => c.in), ...(r.reset ? [r.reset.in] : [])]), ...p.maps.map((m) => m.in), ...p.show]), on = new Set([...p.rules.flatMap((r) => r.do.map((d) => d.out)), ...p.maps.map((m) => m.out)]); p.in = p.in.filter((i) => live.has(i.id)); p.out = p.out.filter((o) => on.has(o.id) || CLASS[o.k] === "scr"); return p; }

const SOLO = { rainbow: "Gökkuşağı lambası", flame: "Titrek mum lambası", breathe: "Nefes alan lamba", chase: "Kayan ışık", alarm: "Yanıp sönen ışık", blink: "Yanıp sönen ışık" };
const FROM = { distance: "Yaklaşınca çalışan", motion: "Hareket sensörlü", temp: "Sıcaklık kontrollü", hum: "Nem kontrollü", wtemp: "Su sıcaklığı kontrollü", light: "Karanlıkta çalışan", soil: "Toprak nemi kontrollü", gas: "Gaz sensörlü", flame: "Alev sensörlü", sound: "Sese duyarlı", clap: "Alkışlı", touch: "Dokunmatik", button: "Düğmeli", pot: "Ayarlanabilir", quake: "Sarsıntı sensörlü", tilt: "Eğim sensörlü", door: "Kapı sensörlü", water: "Su sensörlü", ir: "Kumandalı", keypad: "Şifreli", card: "Kartlı", weight: "Ağırlık sensörlü", clock: "Zaman ayarlı", every: "Zamanlayıcılı", phone: "Telefondan kontrollü" };
function nameOf(p) {
  const r = p.rules[0], kinds = r?.if.map((c) => p.in.find((x) => x.id === c.in)?.k) || [], ik = kinds.find((k) => k && k !== "light") || kinds[0] || p.in.find((x) => x.id === p.maps[0]?.in)?.k || p.in[0]?.k, outs = (r ? r.do.map((d) => p.out.find((o) => o.id === d.out)) : [p.out.find((o) => o.id === p.maps[0]?.out)]).filter(Boolean), o = outs.find((x) => x.k !== "buzzer") || outs[0], al = r?.do.some((d) => /siren|alarm/.test(d.fx || ""));
  if (!r && !p.maps.length) return `${cap({ temp: "sıcaklık", hum: "nem", distance: "mesafe", light: "ışık", soil: "toprak nemi", weight: "ağırlık", gas: "gaz", wtemp: "su sıcaklığı" }[ik] || "ölçüm")} göstergesi`;
  if (r?.mode === "always" && !p.maps.length) return SOLO[r.do[0]?.fx] || (o?.k === "led" ? "LED devresi" : "LED lamba"); if (p.in.some((i) => i.who === "su")) return outs.some((x) => x.k === "pump") ? "Otomatik su doldurucu" : "Su düzeyi alarmı";
  const noun = al && !outs.some((x) => ["servo", "relay", "fan", "pump", "strip"].includes(x.k)) ? "alarm" : o?.k === "servo" ? { mama: "mama makinesi", kol: "kol" }[o.role] || o.role : o?.k === "relay" ? o.role || "röle" : o?.k === "fan" ? o.role || "fan" : o?.k === "buzzer" ? (r?.do.some((d) => d.fx === "bell") ? "zil" : r?.do.some((d) => d.fx === "melody") ? "müzik kutusu" : "uyarı") : o?.role === "sabun" ? "sabunluk" : { led: "ışık", strip: "lamba", pump: "su pompası", mist: "buhar makinesi", vib: "titreşim", lock: "kilit" }[o?.k] || "gösterge";
  let a = FROM[ik] || { strip: "Renkli", led: "Işıklı" }[o?.k] || "Sürekli çalışan"; if (ik === "light" && r?.if[0]?.op === ">") a = "Aydınlıkta çalışan"; return `${a} ${noun}`.slice(0, 40);
}
function bodyOf(p) { const o = p.out, i = p.in, s = o.find((x) => x.k === "servo"); return s ? { kapak: "bin", kapı: "gate", bariyer: "gate", mama: "feeder", perde: "motorbox", pencere: "motorbox", kilit: "lockbox" }[s.role] || "console" : o.some((x) => x.k === "lock") ? "lockbox" : o.some((x) => x.k === "fan") ? "fanbox" : i.some((x) => x.k === "soil") ? "pot" : o.some((x) => x.k === "pump" || x.k === "mist") ? "tower" : o.some((x) => x.k === "strip") && !o.some((x) => CLASS[x.k] === "scr") ? "lamp" : i.some((x) => ["motion", "gas", "flame", "quake"].includes(x.k)) ? "wall" : i.length + o.length <= 3 ? "puck" : "console"; }

// ------------------------------------------------------------ sesle değişiklik
const DROP = / (?:olmasin|kaldir\w*|cikar(?:sana|in|t)?\w*|istemiyorum|sil|gerek yok|gereksiz|iptal\w*)(?= )/, LABEL = { led: "ışık", strip: "LED şerit", buzzer: "ses", lcd: "LCD ekran", oled: "OLED ekran", seg: "gösterge", fan: "fan", pump: "pompa", vib: "titreşim", mist: "buhar", lock: "kilit" }, label = (o) => LABEL[o.k] || o.role || { servo: "servo", relay: "röle" }[o.k];
const WHO = { hum: / nem/, soil: / topra[kg]/, light: / isi[kg]| karanlik| aydinlik/, gas: / gaz/, wtemp: / su/, temp: / sicakli| isi/, sound: / ses/, water: / su/ };
/** Çöp kutusunun doluluk kuralı (hazır tasarım da "dolunca…" değişikliği de bunu kurar). */
const FULL = / (?:dol|tas)(?:unca|ugunda|arsa|ursa|ugu zaman)\w*| dolu(?:ysa| ol\w*)/;
const small = (s) => s.toLocaleLowerCase("tr");
/** Kurulmuş planı değiştirir: "mesafeyi 40 santim yap", "rengini mavi yap", "buzzer ekle", "ekranı kaldır", "alkışlayınca da açılsın". → { plan, what, left } ya da null */
export function amend(plan, request, opts = {}) {
  if (!plan?.rules) return null; const t = read(request); if (HARD.test(t.s)) return null;
  const D = new Draft(); D.p = JSON.parse(JSON.stringify(plan)); D.amending = true; const p = D.p, before = JSON.stringify(p), what = [], ctx = helper(t), T = (...k) => p.rules.flatMap((r) => r.if.map((c) => ({ r, c, i: p.in.find((x) => x.id === c.in) }))).filter((x) => x.i && k.includes(x.i.k)), eat = (l) => { for (const x of l) { x.done = true; t.mark(x.p0, x.p1); } };
  for (const c of t.C) c.too = c.k === "clock" ? / (?:de|da|te|ta) (?:de|da)$/.test(c.txt) : /^ (?:de|da|dahi) /.test(t.s.slice(c.p1, c.p1 + 6)) || / (?:ayrica|bir de|hem de) /.test(t.s);
  // ad: "adını Bekçi koy"
  const nm = /(?:^|\s)ad[ıi](?:n[ıi])?\s+["“']?(.{2,40}?)["”']?\s+(?:koy|olsun|yap|ver|değiştir)/i.exec(String(request)); if (nm) { p.name = cap(nm[1].trim()); return { plan: tidy(p), what: [`adı ${p.name}`], left: [] }; }
  // --- çıkarılacaklar: "sesi olmasın", "alarmı kaldır titreşim ekle"
  const dm = DROP.exec(t.s), kill = new Set(); let gone = [];
  if (dm) {
    t.mark(dm.index, dm.index + dm[0].length); const from = Math.max(0, t.s.lastIndexOf(" ekle", dm.index)), mine = t.A.filter((a) => a.k && a.p0 < dm.index + dm[0].length && a.p0 >= from);
    for (const a of mine) for (const o of p.out) if (CLASS[o.k] === CLASS[a.k] && (a.k !== "servo" || !a.role || a.generic || o.role === a.role)) kill.add(o.id); if (/ ses\w*/.test(t.s.slice(from, dm.index + 1))) for (const o of p.out) if (o.k === "buzzer") kill.add(o.id);
    gone = p.out.filter((o) => kill.has(o.id)); if (!gone.length) return null; eat(mine); eat(t.C.filter((c) => c.k === "sound" && c.p0 < dm.index)); for (const a of t.A) if (a.verb && a.p0 < dm.index + dm[0].length) a.done = true;
  }
  // --- sayılar: hangi ayara ait olduğu biriminden bellidir
  const offs = t.A.some((a) => a.verb === "off"), num = (u, ks, lo, hi, say) => { const L2 = T(...ks), m = t.M.find((x) => x.u === u && !x.done && x.v >= lo && x.v <= hi); if (!m || !L2.length) return; const q = L2.find(({ i }) => WHO[i.k]?.test(t.s)) || L2[0], c = t.C.find((x) => x.k === q.i.k && x.op); if (c && ((offs && c.op !== q.c.op) || c.too)) return; if (t.C.some((x) => RANGE[x.k]?.[0] === u && x.op && !ks.some((k) => k === x.k && L2.some(({ i }) => i.k === k)) && !(x.k === "temp" && q.i.k === "wtemp"))) return; q.c.v = m.v; delete q.c.off; eat([m]); eat(t.C.filter((x) => x.k === q.i.k)); what.push(say(m.v)); };
  num("cm", ["distance"], 2, 400, (v) => `mesafe ${v} santim`); num("derece", ["temp", "wtemp", "tilt"], -30, 180, (v) => `eşik ${v} derece`); num("yuzde", ["hum", "soil", "light", "gas", "water", "sound"], 0, 100, (v) => `eşik yüzde ${v}`); num("gram", ["weight"], 1, 20000, (v) => `eşik ${v} gram`);
  const ev = p.in.find((i) => i.k === "every"), e2 = t.C.find((c) => c.k === "every"), sr = t.M.find((x) => x.u === "sure" && !x.done), timed = p.rules.filter((r) => r.ms); if (ev && e2 && !e2.too) { ev.ms = e2.ms; eat([e2]); what.push(`aralık ${sure(e2.ms)}`); } else if (sr && timed.length && !t.C.length) { const r = timed.find((x) => new RegExp(` ${plain(x.t || x.id).split(" ")[0]}`).test(t.s)) || timed[0]; r.ms = sr.v; eat([sr]); eat(t.A.filter((a) => a.verb)); what.push(`süre ${sure(sr.v)}`); }
  else if (timed.length && !t.C.length && / daha (?:gec|uzun|yavas|cabuk|erken|kisa|hizli)/.test(t.s)) { const long = / daha (?:gec|uzun|yavas)/.test(t.s); timed[0].ms = Math.round(timed[0].ms * (long ? 2 : 0.5) / 100) * 100; ctx.has(/ daha (?:gec|uzun|yavas|cabuk|erken|kisa|hizli)\w*/); eat(t.A.filter((a) => a.verb)); what.push(`süre ${sure(timed[0].ms)}`); }
  const ck = p.in.find((i) => i.k === "clock"), c2 = t.C.find((c) => c.k === "clock"); if (ck && c2 && !c2.too && !/ ekle| ayrica/.test(t.s) && !offs) { ck.at = c2.at; eat([c2]); what.push(`saat ${c2.at}`); }
  const kp = p.in.find((i) => i.k === "keypad"), cm = kp && / (\d{3,8})(?= )/.exec(t.s); if (cm) { kp.code = cm[1]; t.mark(cm.index, cm.index + cm[0].length); eat(t.C.filter((c) => c.k === "keypad")); what.push("şifre değişti"); }
  const cl = p.in.find((i) => i.k === "clap"), kz = t.M.find((x) => x.u === "kez"); if (cl && kz) { cl.n = Math.min(4, kz.v); eat([kz]); eat(t.C.filter((c) => c.k === "clap")); what.push(`${cl.n} alkış`); }
  const st = p.out.find((o) => o.k === "strip"), ln = t.M.find((x) => x.u === "led"); if (st && ln && ln.v > 0) { st.n = Math.min(60, ln.v); eat([ln]); eat(t.A.filter((a) => CLASS[a.k] === "light")); what.push(`${st.n} LED`); }
  // --- kutu dolunca
  if (p.body === "bin" && FULL.test(t.s) && !p.in.some((i) => i.who === "dolu")) { ctx.has(FULL); const c = ctx.color("kirmizi"); D.rule(R("dolu", [cond("distance", "<", 8, { id: "doluluk", who: "dolu", for: 3000 })], "while", [led(c, ctx.blink()), ...(t.A.some((a) => a.k === "buzzer") ? [bz("alarm")] : [])], ["KUTU DOLU", "KUTU BOSALDI"], { t: "Doluluk" })); eat(t.A); eat(t.C.filter((x) => x.k === "level")); what.push("doluluk uyarısı eklendi"); }
  // --- ayar düğmesi: "parlaklığını ayarlayabileyim"
  if (/ (?:parlakli|hizi|ses|siddet)\w* (?:\w+ )?ayar\w*| ayar dugme\w*| potansiyometre\w*/.test(t.s) && !p.in.some((i) => i.k === "pot")) { const o = p.out.find((x) => x.k === "strip") || p.out.find((x) => x.k === "fan") || p.out.find((x) => x.k === "led"); if (o) { ctx.has(/ (?:parlakli|hizi|siddet)\w* (?:\w+ )?ayar\w*| ayar dugme\w*| potansiyometre\w*/); eat(t.C.filter((c) => c.k === "pot")); eat(t.A); D.map({ k: "pot", o: { k: o.k, color: o.color }, as: o.k === "fan" ? "speed" : "dim", lo: 0, hi: 100 }); what.push(o.k === "fan" ? "hız düğmesi eklendi" : "parlaklık düğmesi eklendi"); } }
  // --- renk ve ışık efekti
  const lit = p.out.filter((o) => CLASS[o.k] === "light" && !kill.has(o.id)), adds = / (?:ekle|ayrica|bir de|de yan|da yan)/.test(t.s), col = t.colors.find((c) => !c.done), fx = t.A.find((a) => !a.done && a.fam === "light" && a.fx); if (lit.length && !adds && !t.C.some((c) => !c.done) && (col || fx)) { const o = lit.find((x) => x.k === "strip") || lit[0]; if (col) { o.color = col.c; eat([col]); for (const r of p.rules) for (const d of r.do) if (d.out === o.id) delete d.color; what.push(`renk ${RENK[col.c][0]}`); } for (const r of p.rules) for (const d of r.do) if (d.out === o.id) { if (fx) d.fx = fx.fx; else if (d.fx === "rainbow") delete d.fx; } if (fx) what.push({ blink: "ışık yanıp sönüyor", rainbow: "ışık gökkuşağı", flame: "ışık alev gibi", breathe: "ışık nefes alıyor", chase: "ışık dönüyor" }[fx.fx]); eat(t.A.filter((a) => a.fam === "light" || CLASS[a.k] === "light")); }
  // --- duyarlık
  const hs = ctx.has(/ (?:daha )?(?:az|dusuk) hassas\w*| (?:cok|fazla) hassas\w*/) ? -1 : ctx.has(/ (?:daha )?hassas\w*/) ? 1 : 0; if (hs) for (const { c, i } of T("distance", "temp", "hum", "light", "soil", "gas", "sound", "quake", "water").slice(0, 1)) { const up = (c.op === "<") === (hs > 0); c.v = Math.round(c.v * (up ? 1.3 : 0.75) * 10) / 10; if (!IN[i.k].dec) c.v = Math.round(c.v); what.push(`eşik ${String(c.v).replace(".", ",")}`); }
  // --- yeni bağlar ve parçalar
  t.C = t.C.filter((c) => !c.done); t.A = t.A.filter((a) => !a.done); const mid = JSON.stringify(p); if (t.C.length || t.A.length) { extend(D, t, ctx, true); if (JSON.stringify(p) !== mid) { const o = JSON.parse(mid), nO = p.out.filter((x) => !o.out.some((y) => y.id === x.id)), nI = p.in.filter((x) => !o.in.some((y) => y.id === x.id)), L3 = [...nI.map((x) => small(IN[x.k].t)), ...nO.map(label)], mt = p.rules.find((r) => o.rules.some((q) => q.id === r.id && q.ms !== r.ms)); what.push(L3.length ? `${L3.join(", ")} eklendi` : p.web && !o.web ? "telefondan kontrol eklendi" : mt?.ms ? `süre ${sure(mt.ms)}` : "davranış değişti"); } }
  if (kill.size) {
    p.out = p.out.filter((o) => !kill.has(o.id)); p.maps = p.maps.filter((x) => !kill.has(x.out)); for (const r of p.rules) r.do = r.do.filter((d) => !kill.has(d.out)); const dead = new Set(p.rules.filter((r) => !r.do.length).map((r) => r.id)); p.rules = p.rules.filter((r) => !dead.has(r.id)).map((r) => ({ ...r, if: r.if.filter((c) => !dead.has(c.rule)) })).filter((r) => r.if.length || r.mode === "always");
    if (gone.some((o) => CLASS[o.k] === "scr") && !p.out.some((o) => CLASS[o.k] === "scr")) { if (!p.web) p.show = []; delete p.clock; } if ((!p.rules.length && !p.maps.length && !p.show.length) || (!p.out.length && !p.web)) return null; what.unshift(`${gone.map(label).join(", ")} çıkarıldı`);
  }
  if (/ (?:powerbank|pil(?:li|le)?|batarya\w*|tasinabilir) /.test(t.s) && p.power !== "powerbank") { p.power = "powerbank"; what.push("taşınabilir besleme"); }
  if (KARTLAR[opts.board] && opts.board !== p.board && !(p.web && opts.board !== "esp32")) { p.board = opts.board; what.push(`kart ${KARTLAR[opts.board].name}`); }
  if (p.in.some((i) => i.k === "phone")) p.web = true; if (p.web) p.board = "esp32"; tidy(p); if (JSON.stringify(p) === before) return null; delete p.about; delete p.saying; return { plan: p, what: [...new Set(what)], left: leftover(t).filter(isKey) };
}

/** Plan → proje; pin ya da zamanlayıcı yetmezse daha uygun karta geçer. */
export function construct(plan) {
  const has = (k) => plan.out.some((o) => o.k === k), ir = plan.in.some((i) => i.k === "ir"), tight = ir && has("servo") && has("buzzer");   // Uno'da kumanda, servo ve buzzer aynı zamanlayıcılara kalır
  for (const b of new Set([plan.board || "uno", "esp32", "mega"])) { if ((plan.web && b !== "esp32") || (tight && KARTLAR[b]?.avr && b !== "mega")) continue; const p = buildProject({ ...plan, board: b }); if (p) { if (plan.board && b !== plan.board) p.note = `${KARTLAR[plan.board]?.name || "Seçilen kart"} bu parçalara yetmedi; ${KARTLAR[b].name} kullandım.`; return p; } }
  return null;
}
/** Planın kısa özeti (Jarvis'in anlatımı ve testler için). */
export const summary = (p) => [...p.rules.map((r) => ruleText(p, r)), ...p.maps.map((m) => mapText(p, m)), showText(p)].filter(Boolean).join(" | ");
