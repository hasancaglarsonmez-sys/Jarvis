// Kurucunun blokları: plan ({ in, out, rules, maps, show }) → devre + tam .ino + montaj adımları + deneme senaryosu.
// Yapay zekâ gerekmez: her algılayıcı ve her çıkış burada bir kez doğru yazılmıştır, plan onları birbirine bağlar.
// Üretilen kod uzun delay() kullanmaz, eşiklerde iki sınır vardır (titremez), ayarlar en üsttedir.
// Her proje ayrıca check.js ile denetlenir ve simülatörde kuralları tek tek tetiklenerek denenir.
import { plain, upper, cap, ek, ekle, sure } from "./tr.js";

// ------------------------------------------------------------ kartlar
const S = (t) => t.split(" ");
const UNO = { avr: true, adcMax: 1023, i2c: ["A4", "A5"], spi: ["11", "12", "13", "10", "9"], adc: S("A0 A1 A2 A3"), pwm: S("5 6 9 10 3 11"), dig: S("7 8 4 2 12 3 9 10 11 6 5 13 A3 A2 A1 A0"), noPull: ["13"], max: 450 };
export const KARTLAR = {
  uno: { ...UNO, name: "Arduino Uno" }, nano: { ...UNO, name: "Arduino Nano", adc: S("A0 A1 A2 A3 A6 A7") },
  mega: { avr: true, name: "Arduino Mega", adcMax: 1023, i2c: ["20", "21"], spi: ["51", "50", "52", "53", "49"], adc: S("A0 A1 A2 A3 A4 A5 A6 A7"), pwm: S("5 6 7 8 9 10 11 12"), dig: S("22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39"), noPull: ["13"], max: 450 },
  esp32: { avr: false, name: "ESP32", adcMax: 4095, i2c: ["21", "22"], spi: ["23", "19", "18", "5", "4"], adc: S("34 35 36 39 32 33"), pwm: S("25 26 27 14 13 16 17 18 19 23 4 33 32"), dig: S("26 27 25 14 13 16 17 4 18 19 23 33 32"), only: S("34 35 36 39"), noPull: [], max: 700 },
};
export const RENK = { kirmizi: ["kırmızı", "red", [255, 20, 10]], yesil: ["yeşil", "green", [20, 230, 60]], mavi: ["mavi", "blue", [20, 90, 255]], sari: ["sarı", "yellow", [255, 170, 0]], turuncu: ["turuncu", "orange", [255, 90, 0]], mor: ["mor", "purple", [150, 30, 255]],
  pembe: ["pembe", "pink", [255, 50, 120]], beyaz: ["beyaz", "white", [255, 235, 200]], turkuaz: ["turkuaz", "blue", [0, 200, 220]], altin: ["altın rengi", "yellow", [255, 150, 20]] };

// ------------------------------------------------------------ algılayıcı bilgisi
/** v: koddaki değişken · lo/hi: eşik altı/üstü bayrağının adı · pay: titremeyi önleyen ikinci sınır · def: varsayılan koşul · ev: anlık olay (bir döngü sürer) · bool: var/yok */
export const IN = {
  distance: { t: "Mesafe", v: "mesafe", unit: "cm", min: 2, max: 400, lo: "yakin", hi: "uzak", pay: 3, def: ["<", 25], ayar: { "<": "YAKIN_CM", ">": "UZAK_CM" } },
  motion: { t: "Hareket", v: "hareket", bool: 1 },
  temp: { t: "Sıcaklık", v: "sicaklik", unit: "C", dec: 1, min: -20, max: 80, lo: "soguk", hi: "sicak", pay: 1, def: [">", 28], ayar: { "<": "SOGUK_DERECE", ">": "SICAK_DERECE" } },
  hum: { t: "Nem", v: "nem", unit: "%", min: 0, max: 100, lo: "havaKuru", hi: "havaNemli", pay: 3, def: [">", 65], ayar: { "<": "KURU_HAVA", ">": "NEMLI_HAVA" } },
  wtemp: { t: "Su sıcaklığı", v: "suDerece", unit: "C", dec: 1, min: -10, max: 120, lo: "suSoguk", hi: "suSicak", pay: 0.5, def: ["<", 24], ayar: { "<": "SU_SOGUK", ">": "SU_SICAK" } },
  light: { t: "Işık", v: "aydinlik", unit: "%", min: 0, max: 100, lo: "karanlik", hi: "isikVar", pay: 6, def: ["<", 30], ayar: { "<": "KARANLIK_ESIK", ">": "ISIK_ESIK" } },
  soil: { t: "Toprak nemi", v: "toprakNemi", unit: "%", min: 0, max: 100, lo: "toprakKuru", hi: "toprakIslak", pay: 6, def: ["<", 35], ayar: { "<": "KURU_TOPRAK", ">": "ISLAK_TOPRAK" } },
  gas: { t: "Gaz", v: "gaz", unit: "%", min: 0, max: 100, lo: "havaTemiz", hi: "gazVar", pay: 5, def: [">", 45], ayar: { "<": "TEMIZ_HAVA", ">": "GAZ_ESIK" } },
  flame: { t: "Alev", v: "alev", bool: 1 },
  sound: { t: "Ses", v: "sesDuzeyi", unit: "%", min: 0, max: 100, lo: "sessizlik", hi: "gurultu", pay: 8, def: [">", 55], ayar: { "<": "SESSIZ_ESIK", ">": "GURULTU_ESIK" } },
  clap: { t: "Alkış", v: "alkisGeldi", ev: 1 },
  touch: { t: "Dokunma", v: "dokunuldu", ev: 1, level: "dokunuyor" },
  button: { t: "Düğme", v: "dugmeBasildi", ev: 1, level: "dugmeBasili" },
  pot: { t: "Ayar düğmesi", v: "ayar", unit: "%", min: 0, max: 100, lo: "ayarDusuk", hi: "ayarYuksek", pay: 3, def: [">", 50], ayar: { "<": "AYAR_ALT", ">": "AYAR_UST" } },
  quake: { t: "Sarsıntı", v: "sarsinti", unit: "", dec: 1, min: 0, max: 40, lo: "sakin", hi: "sarsiliyor", pay: 0.3, def: [">", 1.2], ayar: { "<": "SAKIN_ESIK", ">": "SARSINTI_ESIK" } },
  tilt: { t: "Eğim", v: "egim", unit: " derece", min: 0, max: 180, lo: "duz", hi: "egik", pay: 3, def: [">", 25], ayar: { "<": "DUZ_ACI", ">": "EGIK_ACI" } },
  door: { t: "Kapı", v: "kapiAcik", bool: 1 },
  water: { t: "Su", v: "suDuzeyi", unit: "%", min: 0, max: 100, lo: "suAz", hi: "suVar", pay: 5, def: [">", 20], ayar: { "<": "SU_AZ", ">": "SU_ESIK" } },
  ir: { t: "Kumanda", v: "kumandaGeldi", ev: 1 },
  keypad: { t: "Şifre", v: "sifreDogru", ev: 1 },
  card: { t: "Kart", v: "kartDogru", ev: 1 },
  weight: { t: "Ağırlık", v: "agirlik", unit: " g", min: 0, max: 20000, lo: "hafif", hi: "agir", pay: 5, def: [">", 500], ayar: { "<": "HAFIF_GRAM", ">": "AGIR_GRAM" } },
  clock: { t: "Saat", v: "saatGeldi", ev: 1 },
  every: { t: "Zamanlayıcı", v: "sureGeldi", ev: 1 },
  phone: { t: "Telefon", v: "telefon", ev: 1 },
};
export const OUT = {
  led: "LED", strip: "Adreslenebilir LED", buzzer: "Buzzer", relay: "Röle", servo: "Servo", fan: "Fan", pump: "Su pompası", vib: "Titreşim", mist: "Buhar", lock: "Kilit", lcd: "LCD ekran", oled: "OLED ekran", seg: "4 haneli gösterge",
};
const HEAVY = { servo: 500, fan: 200, pump: 400, mist: 500, relay: 75, vib: 100, lock: 0 };
/** Uygulanan sabitin adı: aynı türden iki koşul varsa numaralanır. */
const OPS = { "<": "altinda", ">": "ustunde" };

// ------------------------------------------------------------ cümleler
const num = (v) => String(Math.round(v * 10) / 10).replace(".", ",");
/** Süreye ek: "10 saniyeden", "2 saatte". */
const sureEk = (ms, k) => { const w = sure(ms).split(" "), s = w.pop(); return [...w, ekle(s, k)].join(" "); };
/** Eşikli ölçümün üç sözü: geçince / üstündeyken / üstünde kalınca. */
const esik = (ad, v, birim, lt) => (birim === "%" ? [`${ad} yüzde ${ek(v, lt ? "in" : "i")} ${lt ? "altına inince" : "geçince"}`, `${ad} yüzde ${ek(v, "in")} ${lt ? "altındayken" : "üstündeyken"}`, (s) => `${ad} ${s} yüzde ${ek(v, "in")} ${lt ? "altında" : "üstünde"} kalınca`]
  : [`${ad} ${num(v)} ${birim === "g" ? (lt ? "gramın altına inince" : "gramı geçince") : lt ? "derecenin altına inince" : "dereceyi geçince"}`, `${ad} ${num(v)} ${birim === "g" ? "gramın" : "derecenin"} ${lt ? "altındayken" : "üstündeyken"}`, (s) => `${ad} ${s} ${num(v)} ${birim === "g" ? "gramın" : "derecenin"} ${lt ? "altında" : "üstünde"} kalınca`]);
/** Koşulun üç söylenişi: [olay "…ınca", durum "…yken", süreli (s) => "… kalınca"]. */
function condForms(P, c) {
  const i = P.in.find((x) => x.id === c.in) || {}, v = c.v, lt = c.op === "<", m = v >= 100 && v % 50 === 0 ? `${num(v / 100)} metreden` : `${num(v)} santimden`, w = i.who || "kapı", one = (t) => [t, t, () => t];
  const T = {
    distance: () => (i.who === "dolu" ? ["kutu dolunca", "kutu doluyken", (s) => `kutu ${s} dolu görününce`] : i.who === "su" ? (lt ? ["su yükselince", "su yüksekken", (s) => `su ${s} yüksek kalınca`] : ["su azalınca", "su azken", (s) => `su ${s} az kalınca`]) : lt ? [`${m} yakına gelince`, `${m} yakındayken`, (s) => `${m} yakında ${s} kalınca`] : [`${m} uzaklaşınca`, `${m} uzaktayken`, (s) => `${m} uzakta ${s} kalınca`]),
    motion: () => (c.not ? ["hareket kesilince", "hareket yokken", (s) => `${s} hareket olmayınca`] : ["hareket olunca", "hareket varken", (s) => `hareket ${s} sürünce`]), temp: () => esik("sıcaklık", v, "C", lt), wtemp: () => esik("su", v, "C", lt), hum: () => esik("nem", v, "%", lt), pot: () => esik("ayar düğmesi", v, "%", lt), weight: () => esik("ağırlık", v, "g", lt),
    light: () => (lt ? ["hava kararınca", "hava karanlıkken", (s) => `hava ${s} karanlık kalınca`] : ["ortam aydınlanınca", "ortam aydınlıkken", (s) => `ortam ${s} aydınlık kalınca`]), soil: () => (lt ? ["toprak kuruyunca", "toprak kuruyken", (s) => `toprak ${s} kuru kalınca`] : ["toprak ıslanınca", "toprak ıslakken", (s) => `toprak ${s} ıslak kalınca`]),
    gas: () => (lt ? ["hava temizlenince", "hava temizken", (s) => `hava ${s} temiz kalınca`] : ["gaz ya da duman gelince", "gaz varken", (s) => `gaz ${s} sürünce`]), flame: () => ["alev görünce", "alev varken", (s) => `alev ${s} sürünce`], sound: () => (lt ? ["ortalık sessizleşince", "ortalık sessizken", (s) => `ortalık ${s} sessiz kalınca`] : ["ses yükselince", "ses yüksekken", (s) => `ses ${s} yüksek kalınca`]),
    quake: () => ["sarsıntı olunca", "sarsıntı varken", (s) => `sarsıntı ${s} sürünce`], tilt: () => [`${num(v)} dereceden fazla eğilince`, "eğikken", (s) => `${s} eğik kalınca`], door: () => (c.not ? [`${w} kapanınca`, `${w} kapalıyken`, (s) => `${w} ${s} kapalı kalınca`] : [`${w} açılınca`, `${w} açıkken`, (_s, ms) => `${w} ${sureEk(ms, "den")} uzun açık kalınca`]), water: () => (lt ? ["su çekilince", "su yokken", (s) => `${s} su olmayınca`] : ["su değince", "su varken", (s) => `su ${s} kalınca`]),
    clap: () => one((i.n || 2) === 1 ? "alkışlayınca" : `${i.n || 2} kez alkışlayınca`), touch: () => one(c.level ? "dokunduğunuz sürece" : "dokununca"), button: () => one(c.level ? "düğmeye bastığınız sürece" : "düğmeye basınca"), ir: () => one("kumandaya basınca"), keypad: () => one("doğru şifre girilince"), card: () => one("tanınan kart okutulunca"), clock: () => one(`her gün saat ${i.at || "08:00"} olunca`), every: () => one(`${sureEk(i.ms || 60000, "de")} bir`), phone: () => one("telefondan açınca"),
  }[i.k]; return T ? T() : one("");
}
/** Koşul → söz: "25 santimden yakına gelince"; durum: "hava karanlıkken". */
export function condText(P, c, durum) {
  if (c.rule) { const q = P.rules.find((r) => r.id === c.rule); return q ? `${plainLow(q.t || q.id)} ${c.not ? "kapalıyken" : "çalışırken"}` : ""; }
  const F = condForms(P, c); return c.for ? F[2](sure(c.for), c.for) : F[durum ? 1 : 0];
}
const plainLow = (t) => String(t).replace(/^./, (c) => (c === "I" ? "ı" : c === "İ" ? "i" : c.toLowerCase()));
const ACT = { kapak: ["açılır", "kapanır"], kapı: ["açılır", "kapanır"], perde: ["açılır", "kapanır"], pencere: ["açılır", "kapanır"], çekmece: ["açılır", "kapanır"], kutu: ["açılır", "kapanır"], kasa: ["açılır", "kapanır"], "kasa kapısı": ["açılır", "kapanır"], kilit: ["açılır", "kapanır"], vana: ["açılır", "kapanır"], bariyer: ["kalkar", "iner"], kol: ["kalkar", "iner"], mama: ["dökülür", "kesilir"], "çamaşır askısı": ["içeri çekilir", "dışarı çıkar"], tente: ["kapanır", "açılır"] };
const isLight = (k) => k === "led" || k === "strip";
/** Kuralın yaptığı iş → ["kapak açılır", "yeşil ışık yanar"]. */
export function actText(P, r) {
  const o = [];
  for (const d of r.do) {
    const x = P.out.find((q) => q.id === d.out); if (!x || d.quiet) continue; const cc = d.color || x.color, c = cc && cc !== "beyaz" ? RENK[cc]?.[0] : "", isik = c ? `${c} ışık` : "ışık", ad = x.role || "kol", A = ACT[ad] || ["döner", "geri döner"];
    const T = { led: () => (d.inv ? `${isik} söner` : `${isik} ${d.fx === "blink" ? "yanıp söner" : d.fx === "breathe" ? "nefes alır gibi parlar" : "yanar"}`), strip: () => (d.inv ? `${isik} söner` : { alarm: "ışıklar kırmızı çakar", rainbow: "gökkuşağı ışıkları döner", flame: "ışık alev gibi titrer", breathe: `${isik} nefes alır gibi parlar`, chase: `${isik} şeritte koşar`, blink: `${isik} yanıp söner` }[d.fx] || `${isik} yanar`), relay: () => `${x.role && x.role !== "cihaz" ? x.role : "bağlı cihaz"} ${d.inv ? "kapanır" : x.role === "lamba" ? "yanar" : "çalışır"}`, servo: () => (d.fx === "wave" ? "kol selam verir" : `${ad} ${A[d.inv ? 1 : 0]}`),
      buzzer: () => ({ siren: "siren çalar", alarm: "alarm öter", bell: "zil çalar", melody: "melodi çalar" })[d.fx] || "bip sesi gelir", fan: () => (x.role === "motor" ? `motor ${d.inv ? "durur" : "döner"}` : `fan ${d.inv ? "durur" : "çalışır"}`), pump: () => (x.role === "sabun" ? "sıvı akar" : d.inv ? "pompa durur" : "pompa su verir"), vib: () => "titrer", mist: () => (d.inv ? "buhar kesilir" : "buhar çıkar"), lock: () => "kilit açılır" }[x.k];
    const t = T ? T() : ""; if (t && !o.includes(t)) o.push(t);
  }
  return o;
}
const join = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " ve " + a.at(-1) : a[0] || "");
/** Kural → tam cümle (küçük harfle başlar, noktasız). */
export function ruleText(P, r) {
  const act = join(actText(P, r)); if (!act) return ""; const last = r.if.length - 1, when = r.if.map((c, i) => condText(P, c, !r.any && i < last)).filter(Boolean).join(r.any ? " ya da " : " "), L = r.do.map((d) => ({ d, x: P.out.find((q) => q.id === d.out) })).filter((z) => z.x), sv = L.find((z) => z.x.k === "servo"), ses = L.some((z) => /siren|alarm|bell|melody/.test(z.d.fx || "") && z.x.k === "buzzer"), isik = L.find((z) => isLight(z.x.k)), inv = L.every((z) => z.d.inv);
  const stop = sv ? (sv.d.fx === "wave" ? "durur" : (ACT[sv.x.role] || ["döner", "geri döner"])[sv.d.inv ? 0 : 1]) : ses ? "susar" : isik && !L.some((z) => ["fan", "pump", "mist", "relay"].includes(z.x.k)) ? (inv ? "yanar" : "söner") : L.some((z) => z.x.k === "relay") ? "kapanır" : "durur", by = P.in.find((x) => x.id === (r.mode === "latch" ? r.reset?.in : r.if.find((c) => c.in)?.in))?.k;
  const tek = { touch: "yeniden dokununca", clap: "yeniden alkışlayınca", phone: "telefondan", every: "sonraki seferde", clock: "ertesi gün" }[by] || "yeniden basınca", kadar = { touch: "dokunana", clap: "alkışlayana", phone: "telefondan kapatana", ir: "kumandaya basana", card: "kartı okutana", keypad: "şifre girilene", clock: "saati gelene" }[by] || "düğmeye basana";
  const flow = L.some((z) => ["pump", "mist"].includes(z.x.k) || z.x.role === "mama"), end = { hold: r.ms >= 1000 ? `, ${sure(r.ms)} sonra ${stop}` : "", pulse: r.ms >= 1000 && !(ses && r.ms < 2000) ? (flow ? `, ${sure(r.ms)} sürer` : `, ${sure(r.ms)} sonra ${stop}`) : "", toggle: `, ${tek} ${stop}`, latch: r.reset ? `, ${kadar} kadar ${ses ? "susmaz" : sv ? "öyle kalır" : isik ? "sönmez" : "durmaz"}` : "" }[r.mode] || "";
  // "28 dereceyi geçince çalışır, 24 derecenin altına inince kapanır"
  const c0 = r.if[0], geri = r.mode === "while" && r.if.length === 1 && c0.op && c0.off >= 1 ? `, ${condText(P, { ...c0, op: c0.op === ">" ? "<" : ">", v: Math.round((c0.op === ">" ? c0.v - c0.off : c0.v + c0.off) * 10) / 10 }).replace(/^(?:sıcaklık|nem|su|ağırlık) /, "")} ${stop}` : "";
  return `${when ? when + " " : ""}${act}${end}${geri}`;
}
/** Sürekli bağ → cümle: "yaklaştıkça bip sesi sıklaşır". */
export function mapText(P, m) {
  const i = P.in.find((x) => x.id === m.in) || {}, o = P.out.find((x) => x.id === m.out) || {}, pot = i.k === "pot";
  const W = { distance: i.who === "su" ? "su yükseldikçe" : "yaklaştıkça", temp: "sıcaklık arttıkça", sound: "ses yükseldikçe", pot: "ayar düğmesini çevirdikçe", light: "hava karardıkça", hum: "nem arttıkça", weight: "ağırlık arttıkça", soil: "toprak ıslandıkça" }[i.k] || "değer arttıkça", kol = o.role || "kol";
  return `${W} ${{ rate: "bip sesi sıklaşır", gauge: m.good === "high" ? "ışıklı çubuk dolar" : "ışıklar çoğalıp yeşilden kırmızıya döner", vu: "ışıklar yeşilden kırmızıya yükselir", dim: pot ? "parlaklık değişir" : "ışık güçlenir", angle: `${kol} döner`, speed: pot ? `${o.role === "motor" ? "motorun" : "fanın"} hızı değişir` : `${o.role === "motor" ? "motor" : "fan"} hızlanır` }[m.as] || "çıkış değişir"}`;
}
const OLCU = { temp: "sıcaklık", hum: "nem", distance: "mesafe", light: "ışık düzeyi", soil: "toprak nemi", gas: "gaz düzeyi", weight: "ağırlık", wtemp: "su sıcaklığı", sound: "ses düzeyi", water: "su düzeyi", tilt: "eğim", pot: "ayar", quake: "sarsıntı", motion: "hareket", door: "kapı", flame: "alev" };
/** Ekranda ne yazdığı: "ekranda sıcaklık ve nem yazar". */
export function showText(P) {
  const L = (P.show || []).map((id) => P.in.find((x) => x.id === id)).filter((x) => x && OLCU[x.k]).map((x) => (x.who === "su" ? "su yüzeyine uzaklık" : OLCU[x.k])), scr = P.out.find((o) => ["lcd", "oled", "seg"].includes(o.k)); if (P.clock && P.in.some((x) => x.k === "clock")) L.unshift("saat"); if (!L.length) return "";
  return scr ? `${scr.k === "seg" ? "göstergede" : "ekranda"} ${join([...new Set(L)])} yazar${P.web ? ", telefondan da izlenir" : ""}` : P.web ? `telefonda ${join([...new Set(L)])} görünür` : "";
}

// ------------------------------------------------------------ üretici
const RESERVED = S("setup loop simdi renk satir tonVer nefes altinda ustunde lcd ekran serit sunucu elle saatci mpu dht okuyucu tuslar terazi gosterge olc karar uygula bildir melodi yazi");
const clr = ["green", "blue", "yellow", "orange", "purple", "white"];

/** Bir komutla başlayıp kendi akışında süren kurallar: telefondaki düğme bir kez etki eder. */
const EVENTY = new Set(["pulse", "toggle", "latch"]);

/** Plan → kitaplık biçiminde proje: { name, board, say, description, how, components, connections, code, libraries, steps, tests, trouble, safety, tune, sim, bom_extra, plan, device? } */
export function buildProject(P) {
  const key = KARTLAR[P.board] ? P.board : "uno", B = KARTLAR[key], avr = B.avr, used = new Set(RESERVED), out = (k) => P.out.filter((o) => o.k === k), has = (k) => P.out.some((o) => o.k === k), hasIn = (...k) => P.in.some((i) => k.includes(i.k));
  const uniq = (n) => { let x = n, i = 2; while (used.has(x)) x = n + i++; used.add(x); return x; };
  const g = { inc: [], libs: new Set(), pins: [], sets: [], objs: [], state: [], fns: new Map(), setup: [], olc: [], karar: [], uygula: [], log: [], comps: [], wires: [], steps: [], tests: [], trouble: [], safety: [], tune: [], bom: [], how: [], idle: [], n: 0 };
  const inc = (h, lib) => { const l = `#include <${h}>`; if (!g.inc.includes(l)) g.inc.push(l); if (lib) g.libs.add(lib); };
  const fn = (n, body) => { if (!g.fns.has(n)) g.fns.set(n, body.trim()); };
  const comp = (id, type, label, attrs, note) => { if (!g.comps.some((c) => c.id === id)) g.comps.push({ id, type, label, ...(attrs ? { attrs } : {}), ...(note ? { note } : {}) }); return id; };
  const wire = (from, to, color) => g.wires.push({ from, to, color: color || clr[g.n++ % clr.length] });
  const set = (n, type, v, note, tune) => { const x = uniq(n); g.sets.push([`const ${type} ${x} = ${v};`, note]); if (tune) g.tune.push({ k: x, d: tune }); return x; };
  const say = (t) => (P.quiet ? "" : `Serial.println(F("${t}"));`);

  // ---------- pin dağıtımı: önce sabit hatlar, sonra analog, PWM, en son sayısal
  const need = [], servo = has("servo"), ton = has("buzzer"), ir = hasIn("ir"), i2c = has("lcd") || has("oled") || hasIn("quake", "tilt", "clock"), spi = hasIn("card");
  const pin = (n, cap, note) => { const x = uniq("PIN_" + n); need.push({ n: x, cap, note }); return x; };
  const at = new Map(), taken = new Set(avr ? ["0", "1"] : []), take = (p) => { taken.add(p); return p; };
  const banned = new Set(avr ? [...(servo && key !== "mega" ? ["9", "10"] : []), ...((ton || ir) && key !== "mega" ? ["3", "11"] : [])] : []);
  const allocate = () => {
    if (i2c) B.i2c.forEach(take); if (spi) B.spi.forEach(take);
    const left = (l) => l.filter((p) => !taken.has(p)), want = (c) => need.filter((q) => q.cap === c);
    for (const q of want("adc")) { const p = left(B.adc)[0]; if (!p) return false; at.set(q.n, take(p)); }
    for (const q of want("pwm")) { const p = left(B.pwm).filter((x) => !banned.has(x))[0]; if (!p) return false; at.set(q.n, take(p)); }
    for (const q of [...want("up"), ...want("dig"), ...want("in")]) {
      let l = left(q.cap === "in" && B.only ? [...B.only.filter((p) => !B.adc.includes(p) || need.filter((z) => z.cap === "adc").length < 3), ...B.dig] : B.dig); if (q.cap === "up") l = l.filter((p) => !B.noPull.includes(p) && !(B.only || []).includes(p));
      if (!l[0]) return false; at.set(q.n, take(l[0]));
    }
    return true;
  };
  const no = (n) => at.get(n), ep = (n) => "board:" + no(n), simPin = (n) => { const p = no(n); return avr ? (/^A/.test(p) ? p : "D" + p) : "GPIO" + p; };

  // ---------- besleme: ağır yük varsa ayrı 5V kaynak; kilit varsa 12V + düşürücü
  const px = P.out.filter((o) => o.k === "strip").reduce((a, o) => a + (o.n || 12), 0), load = P.out.reduce((a, o) => a + (HEAVY[o.k] || 0), 0) + px * 24, v12 = has("lock");
  const dis = !v12 && (has("fan") || has("pump") || has("mist") || px > 8 || P.out.filter((o) => o.k === "servo").length > 1 || load > 560 || P.power === "powerbank"), G5 = v12 ? "dusur:OUT+" : dis ? "guc:5V" : "board:5V", GG = v12 ? "dusur:OUT-" : dis ? "guc:GND" : "board:GND";
  const v5 = (e, heavy) => wire(heavy ? G5 : "board:5V", e, "red"), v3 = (e) => wire("board:3V3", e, "orange"), gnd = (e, heavy) => wire(heavy ? GG : "board:GND", e, "black"), low = (e) => (avr ? v5(e) : v3(e));
  if (v12) {
    comp("guc12", "power-12v", "12V adaptör (en az 2A)"); comp("dusur", "buck-5v", "Voltaj düşürücü (LM2596)", null, "kartı bağlamadan önce çıkışını ölçü aletiyle 5V'a ayarlayın");
    wire("guc12:+", "dusur:IN+", "red"); wire("guc12:-", "dusur:IN-", "black"); wire("dusur:OUT+", "board:5V", "red"); wire("dusur:OUT-", "board:GND", "black");
    g.steps.push({ t: "Beslemeyi hazırlayın", d: "12V adaptörü voltaj düşürücünün girişine bağlayın. Kartı takmadan önce çıkışı ölçü aletiyle 5,0V'a ayarlayın; sonra kartın 5V ve GND uçlarına bağlayın." }); g.safety.push("Voltaj düşürücüyü 5V'a ayarlamadan kartı bağlamayın; 12V kartı anında bozar.");
  } else if (dis) {
    const ma = Math.max(2000, Math.ceil((load + 300) / 500) * 500);
    comp("guc", "power-5v", `USB powerbank ya da 5V adaptör (en az ${String(ma / 1000).replace(".", ",")}A) + USB çıkış kartı`, { ma: String(ma) }); wire("guc:5V", "board:5V", "red"); wire("guc:GND", "board:GND", "black");
    g.steps.push({ t: "Beslemeyi kurun", d: "5V kaynağın artısını ve eksisini breadboard'un iki yan hattına, oradan kartın 5V ve GND uçlarına bağlayın. Bütün eksiler (GND) aynı hatta birleşir." });
  } else g.steps.push({ t: "Kartı hazırlayın", d: "Kartın 5V ve GND uçlarını breadboard'un artı ve eksi hatlarına bağlayın. Parçalar beslemeyi bu hatlardan alır." });
  const drive = (id, pinName, loadId, title, heavyV = G5, heavyG = GG) => {   // yük ↔ kart arasına MOSFET modülü
    const m = `mos_${id}`; comp(m, "mosfet-module", `MOSFET modülü (${title})`, null, "D4184 ya da LR7843; IRF520 almayın"); wire(heavyV, `${m}:VIN+`, "red"); wire(heavyG, `${m}:VIN-`, "black"); wire(ep(pinName), `${m}:PWM`); wire(`${m}:OUT+`, `${loadId}:+`, "red"); wire(`${m}:OUT-`, `${loadId}:-`, "black"); return m;
  };
  const diode = (id, loadId) => { const d = `d_${id}`; comp(d, "diode", "1N4007 diyot", null, "motorun ürettiği ters gerilimi söndürür; gümüş çizgili uç artıya bakar"); wire(`${loadId}:-`, `${d}:A`, "black"); wire(`${d}:C`, `${loadId}:+`, "red"); };
  const res = (id, v, a, b, color) => { comp(id, "wokwi-resistor", `Direnç ${v >= 1000 ? v / 1000 + "kΩ" : v + "Ω"}`, { value: String(v) }); wire(a, `${id}:1`, color); wire(`${id}:2`, b, color); };
  /** 5V çıkış veren sinyal: 3.3V kartta 1k + 2k bölücüyle girer. */
  const in5 = (id, from, pinName, color = "yellow") => { if (avr) { wire(from, ep(pinName), color); return ""; } const a = `r_${id}a`, b = `r_${id}b`; comp(a, "wokwi-resistor", "Direnç 1kΩ", { value: "1000" }, "gerilim bölücü (üst)"); comp(b, "wokwi-resistor", "Direnç 2kΩ", { value: "2000" }, "gerilim bölücü (alt)"); wire(from, `${a}:1`, color); wire(`${a}:2`, ep(pinName), color); wire(`${a}:2`, `${b}:1`, color); wire(`${b}:2`, "board:GND", "black"); return " ESP32 3,3V'luk olduğundan bu uç 1kΩ + 2kΩ bölücüden geçer."; };
  const lateSim = [], emit = [];   // pinler dağıtıldıktan sonra çalışacak işler

  // ---------- algılayıcılar
  const M0 = {}, V = {};   // M0: paylaşılan donanım (DHT, mikrofon, ivme) · in.id → { v, level, simIdle(t), simHit(t, c), simOff(t) }
  const clim = P.in.filter((i) => i.k === "temp" || i.k === "hum");
  const idxName = (i, base) => { const same = P.in.filter((x) => x.k === i.k); return same.length > 1 && same.indexOf(i) > 0 ? base + (same.indexOf(i) + 1) : base; };
  for (const i of P.in) {
    const D = IN[i.k], N = upper(i.id).replace(/\W/g, ""), v = uniq(idxName(i, D.v)), me = (V[i.id] = { v, D, i, last: null });
    if (i.k === "distance") {
      const t = pin("TRIG", "dig"), e = pin("ECHO", "in"), z = uniq(v + "Okuma"), who = i.who === "dolu" ? " (doluluk)" : i.who === "su" ? " (su seviyesi)" : "";
      fn("mesafeOlc", `// Ultrasonik ölçüm (cm). Yankı gelmezse 400 kabul edilir.\nfloat mesafeOlc(int trig, int echo) {\n  digitalWrite(trig, LOW);\n  delayMicroseconds(3);\n  digitalWrite(trig, HIGH);\n  delayMicroseconds(10);\n  digitalWrite(trig, LOW);\n  unsigned long gecen = pulseIn(echo, HIGH, 25000UL);\n  if (gecen == 0) return 400.0;\n  return gecen * 0.0343 / 2.0;\n}`);
      g.state.push([`float ${v} = 400;`, `cm${who}`], [`unsigned long ${z} = 0;`]); g.setup.push(`pinMode(${t}, OUTPUT);`, `pinMode(${e}, INPUT);`); g.olc.push(`if (simdi - ${z} >= 70) {   // saniyede 14 ölçüm, yumuşatılır\n  ${z} = simdi;\n  ${v} += (mesafeOlc(${t}, ${e}) - ${v}) * 0.6;\n}`); g.log.push([v, 0]);
      emit.push(() => { const id = i.id; comp(id, "wokwi-hc-sr04", `HC-SR04 ultrasonik sensör${who}`); v5(`${id}:VCC`); gnd(`${id}:GND`); wire(ep(t), `${id}:TRIG`); const x = in5(id, `${id}:ECHO`, e);
        g.steps.push({ t: `Mesafe sensörünü bağlayın${who}`, d: `VCC → 5V, GND → GND, TRIG → ${no(t)}, ECHO → ${no(e)}.${x} Seri ekranda “${v}” satırı, elinizi yaklaştırınca küçülmeli.` }); });
      if (!i.who) g.trouble.push({ p: "Mesafe hep 400 görünüyor", s: "TRIG ile ECHO yer değiştirmiş ya da sensör 5V almıyor olabilir. Kumaş ve eğik yüzeyler sesi az yansıtır; düz bir elle deneyin." });
      me.sim = (x) => ({ distance_cm: Math.round(x), pin: simPin(e) }); g.how.push("Ultrasonik sensör ses gönderip yankının dönüş süresinden mesafeyi hesaplar."); me.settle = 600;
    } else if (i.k === "motion") {
      const p = pin("HAREKET", "in"); g.state.push([`bool ${v} = false;`]); g.setup.push(`pinMode(${p}, INPUT);`); g.olc.push(`${v} = digitalRead(${p}) == HIGH;`);
      emit.push(() => { const id = i.id; comp(id, "wokwi-pir-motion-sensor", "HC-SR501 hareket sensörü (PIR)", null, "üstündeki iki vida: menzil ve bekleme süresi"); v5(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:OUT`, ep(p)); g.steps.push({ t: "Hareket sensörünü bağlayın", d: `VCC → 5V, GND → GND, OUT → ${no(p)}. Bekleme vidasını (Tx) en sola çevirin. Sensör açıldıktan sonra 30-60 saniye ısınır, bu sürede yanlış algılayabilir.` }); });
      g.trouble.push({ p: "Kimse yokken hareket algılıyor", s: "PIR ilk bir dakikada kararsızdır. Güneş alan pencereye, petek ve klimaya bakmasın; menzil vidasını kısın." }); me.sim = (x) => ({ motion: x ? 1 : 0, pin: simPin(p) }); g.how.push("PIR sensör insan vücudunun yaydığı ısının yer değiştirmesini görür."); me.settle = 200;
    } else if (i.k === "temp" || i.k === "hum") {
      if (!M0.dht) {
        const p = pin("DHT", "dig"); M0.dht = { p }; inc("DHT.h", "DHT sensor library"); g.libs.add("Adafruit Unified Sensor"); g.objs.push(`DHT dht(${p}, DHT22);`); g.setup.push("dht.begin();");
        const T = clim.find((x) => x.k === "temp"), H = clim.find((x) => x.k === "hum"), z = uniq("dhtOkuma"), il = uniq("dhtIlk"); g.state.push([`unsigned long ${z} = 0;`], [`bool ${il} = true;`]);
        M0.dht.body = (tv, hv) => `if (${il} || simdi - ${z} >= 2000) {   // DHT22 iki saniyede bir okunur\n  ${il} = false;\n  ${z} = simdi;\n${tv ? `  float t = dht.readTemperature();\n  if (!isnan(t)) ${tv} = t;\n` : ""}${hv ? `  float h = dht.readHumidity();\n  if (!isnan(h)) ${hv} = h;\n` : ""}}`;
        M0.dht.T = T?.id; M0.dht.H = H?.id; g.olc.push(() => M0.dht.body(V[M0.dht.T]?.v, V[M0.dht.H]?.v));
        emit.push(() => { comp("dht", "wokwi-dht22", "DHT22 sıcaklık/nem sensörü"); low("dht:VCC"); gnd("dht:GND"); wire("dht:SDA", ep(p)); comp("r_dht", "wokwi-resistor", "Direnç 10kΩ", { value: "10000" }, "veri hattını besleme hattına çeker (hazır modülde varsa gerekmez)"); wire("dht:VCC", "r_dht:1", avr ? "red" : "orange"); wire("r_dht:2", "dht:SDA");
          g.steps.push({ t: "Sıcaklık sensörünü bağlayın", d: `DHT22'nin 1. bacağı ${avr ? "5V" : "3V3"}, 2. bacağı ${no(p)}, 4. bacağı GND. 1 ile 2 arasına 10kΩ direnç koyun. Sensöre nefes verince nem hemen yükselmeli.` }); });
        g.trouble.push({ p: "Sıcaklık okunmuyor (nan)", s: "DHT22'nin veri direncini ve bacak sırasını kontrol edin; kabloyu 1 metreden kısa tutun." }); g.how.push("DHT22 sıcaklığı ve nemi iki saniyede bir sayısal olarak gönderir.");
      }
      g.state.push([`float ${v} = NAN;`, i.k === "temp" ? "derece (NAN: henüz okunmadı)" : "% (NAN: henüz okunmadı)"]); g.log.push([v, 1]); me.sim = (x) => (i.k === "temp" ? { temp: x } : { hum: x }); me.settle = 2300; me.nan = true;
    } else if (i.k === "wtemp") {
      const p = pin("SU_ISI", "dig"), z = uniq("suIsiOkuma"); inc("OneWire.h", "OneWire"); inc("DallasTemperature.h", "DallasTemperature"); g.objs.push(`OneWire hat(${p});`, "DallasTemperature suIsi(&hat);"); g.setup.push("suIsi.begin();", "suIsi.setWaitForConversion(false);", "suIsi.requestTemperatures();"); g.state.push([`float ${v} = NAN;`, "derece"], [`unsigned long ${z} = 0;`]);
      g.olc.push(`if (simdi - ${z} >= 1000) {\n  ${z} = simdi;\n  float t = suIsi.getTempCByIndex(0);\n  if (t > -50) ${v} = t;   // -127: sensör bulunamadı\n  suIsi.requestTemperatures();\n}`); g.log.push([v, 1]);
      emit.push(() => { const id = i.id; comp(id, "wokwi-ds18b20", "DS18B20 su geçirmez sıcaklık sensörü"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:DQ`, ep(p)); comp("r_su", "wokwi-resistor", "Direnç 4.7kΩ", { value: "4700" }, "veri hattını besleme hattına çeker"); wire(`${id}:VCC`, "r_su:1", "red"); wire("r_su:2", `${id}:DQ`); g.steps.push({ t: "Su sıcaklık sensörünü bağlayın", d: `Kırmızı → ${avr ? "5V" : "3V3"}, siyah → GND, sarı → ${no(p)}. Sarı ile kırmızı arasına 4,7kΩ direnç koyun. Metal ucu avucunuzda ısıtın: “${v}” yükselmeli.` }); });
      g.trouble.push({ p: "Su sıcaklığı -127 ya da nan", s: "4,7kΩ direnç eksik ya da sarı kablo yanlış pinde." }); me.sim = (x) => ({ water_temp: x }); me.settle = 1300; me.nan = true; g.how.push("DS18B20 su geçirmez kılıfıyla sıvının sıcaklığını ölçer.");
    } else if (["light", "gas", "water", "pot"].includes(i.k)) {
      const p = pin({ light: "ISIK", gas: "GAZ", water: "SU", pot: "AYAR" }[i.k], "adc"); g.state.push([`float ${v} = ${i.k === "light" ? 50 : 0};`, { light: "% (0 karanlık, 100 çok aydınlık)", gas: "% (temiz havada 10-30)", water: "% (0 kuru)", pot: "%" }[i.k]]); g.sets.push([`const int ADC_TAVAN = ${B.adcMax};`, "analog okumanın en büyük değeri"]);
      const oku = `analogRead(${p}) * 100.0 / ADC_TAVAN`; g.olc.push(i.k === "light" ? `${v} += (100.0 - ${oku} - ${v}) * 0.2;   // modül karanlıkta yüksek değer verir` : `${v} += (${oku} - ${v}) * ${i.k === "gas" ? "0.1" : "0.3"};`); g.log.push([v, 0]);
      emit.push(() => { const id = i.id;
        if (i.k === "light") { comp(id, "wokwi-photoresistor-sensor", "LDR ışık sensörü modülü (4 bacaklı)"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:AO`, ep(p)); g.steps.push({ t: "Işık sensörünü bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, AO → ${no(p)}. Parmağınızla kapatınca “${v}” 0'a yaklaşmalı. Lambanın kendi ışığını görmeyecek yere bakmalı.` }); g.trouble.push({ p: "Işık değeri ters çalışıyor", s: `Modülünüz aydınlıkta yüksek veriyorsa ölçüm satırındaki “100.0 -” kısmını silin.` }); g.how.push("LDR, üstüne düşen ışığa göre direncini değiştirir; kart bunu yüzdeye çevirir."); }
        else if (i.k === "gas") { comp(id, "wokwi-gas-sensor", "MQ-2 gaz/duman sensörü"); v5(`${id}:VCC`); gnd(`${id}:GND`); const x = in5(id, `${id}:AOUT`, p); g.steps.push({ t: "Gaz sensörünü bağlayın", d: `VCC → 5V, GND → GND, AO → ${no(p)}.${x} Sensör çalışırken ısınır, bu normaldir. İlk kullanımda 24 saat, sonra her açılışta 2-3 dakika ısınınca doğru ölçer.` }); g.trouble.push({ p: "Gaz alarmı sürekli çalıyor", s: "Sensör ısınana kadar yüksek okur. Seri ekrandaki temiz hava değerine bakıp GAZ_ESIK'i onun 15-20 üstüne ayarlayın." }); g.safety.push("Bu devre hobi amaçlıdır; evde sertifikalı gaz ve duman dedektörü de bulunsun."); g.how.push("MQ-2 ısıtılmış yüzeyiyle yanıcı gaz ve dumanı algılar, yoğunluğa göre gerilim verir."); }
        else if (i.k === "water") { comp(id, "water-sensor", "Su seviyesi/kaçak sensörü"); low(`${id}:+`); gnd(`${id}:-`); wire(`${id}:S`, ep(p)); g.steps.push({ t: "Su sensörünü bağlayın", d: `+ → ${avr ? "5V" : "3V3"}, - → GND, S → ${no(p)}. Yalnız çizgili kısmı ıslanabilir; ıslak bezle dokununca “${v}” yükselmeli.` }); g.trouble.push({ p: "Su sensörü zamanla kararıyor", s: "Sürekli akım çizgileri aşındırır; kuru ve temiz tutun, yılda bir değiştirin." }); g.how.push("Sensörün açık bakır çizgileri arasına su girince iletkenlik, yani okunan değer artar."); }
        else { comp(id, "wokwi-potentiometer", "Potansiyometre 10K (ayar düğmesi)"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:SIG`, ep(p)); g.steps.push({ t: "Ayar düğmesini bağlayın", d: `Yan bacaklar ${avr ? "5V" : "3V3"} ve GND, orta bacak ${no(p)}. Çevirdikçe “${v}” 0 ile 100 arasında değişmeli.` }); } });
      me.sim = (x) => ({ pin: simPin(p), value: Math.max(2, Math.round((i.k === "light" ? 100 - x : x) * 10.23)), analog: true }); me.settle = i.k === "gas" ? 900 : 500;
    } else if (i.k === "soil") {
      const p = pin("TOPRAK", "adc"), k = set("TOPRAK_KURU", "int", avr ? 560 : 2700, "sensör havadayken okunan ham değer", "sensör havadayken seri ekrandaki ham değer"), w = set("TOPRAK_ISLAK", "int", avr ? 270 : 1250, "sensör suda okunan ham değer", "sensör suyun içindeyken ham değer"); g.state.push([`float ${v} = 50;`, "%"]);
      g.olc.push(`int toprakHam = analogRead(${p});\n${v} += (constrain((toprakHam - ${k}) * 100.0 / (${w} - ${k}), 0, 100) - ${v}) * 0.1;`); g.log.push([v, 0]);
      emit.push(() => { const id = i.id; comp(id, "soil-moisture", "Kapasitif toprak nem sensörü v1.2", null, "dirençli (iki çatallı) olanı almayın, birkaç haftada çürür"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:AOUT`, ep(p)); g.steps.push({ t: "Toprak sensörünü bağlayıp ayarlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, AOUT → ${no(p)}. Önce havada, sonra bir bardak suda ölçüp ${k} ve ${w} değerlerini yazın. Toprağa çizginin üstüne kadar batırın.` }); });
      g.trouble.push({ p: "Toprak nemi hep %0 ya da %100", s: `${k} ve ${w} sizin sensörünüze göre ayarlanmalı: havadaki ve sudaki ham değeri yazın.` }); me.sim = (x) => ({ pin: simPin(p), value: Math.round(((avr ? 560 : 2700) + ((avr ? 270 : 1250) - (avr ? 560 : 2700)) * (x / 100)) / (avr ? 1 : 4095 / 1023)), analog: true }); me.settle = 1100; g.how.push("Kapasitif sensör toprağa akım vermeden nemini ölçer, bu yüzden çürümez.");
    } else if (i.k === "flame") {
      const p = pin("ALEV", "up"); g.state.push([`bool ${v} = false;`]); g.setup.push(`pinMode(${p}, INPUT_PULLUP);`); g.olc.push(`${v} = digitalRead(${p}) == LOW;   // modül alev görünce LOW verir`);
      emit.push(() => { const id = i.id; comp(id, "flame-sensor", "Alev sensörü modülü (kızılötesi)"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:DO`, ep(p)); g.steps.push({ t: "Alev sensörünü bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, DO → ${no(p)}. Üstündeki vidayı, oda ışığında modülün ışığı sönük kalacak kadar kısın.` }); });
      g.trouble.push({ p: "Güneş ışığında alev alarmı veriyor", s: "Sensör kızılötesi görür; güneşe bakmayacak yere çevirin ve duyarlık vidasını kısın." }); g.safety.push("Denemeyi yetişkin gözetiminde, bir çakmakla ve en az 30 santim uzaktan yapın."); me.sim = (x) => ({ pin: simPin(p), value: x ? 0 : 1 }); me.settle = 200; g.how.push("Alev sensörü ateşin yaydığı kızılötesi ışığı görür.");
    } else if (i.k === "sound" || i.k === "clap") {
      if (!M0.mic) {
        const p = pin("SES", "adc"), o = uniq("sesOrta"), tp = uniq("sesTepe"); M0.mic = { p, o, tp }; g.state.push([`float ${o} = ${Math.round(B.adcMax / 2)};`, "mikrofonun sessizlikteki değeri"], [`int ${tp} = 0;`]); g.setup.push(`${o} = analogRead(${p});`); g.olc.push(`int sesHam = analogRead(${p});\n${o} += (sesHam - ${o}) * 0.005;\n${tp} = abs(sesHam - (int)${o});   // sessizlikten sapma`);
        emit.push(() => { comp("mikrofon", "sound-sensor", "Ses sensörü modülü (mikrofonlu)"); low("mikrofon:VCC"); gnd("mikrofon:GND"); wire("mikrofon:AO", ep(p)); g.steps.push({ t: "Ses sensörünü bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, AO → ${no(p)}. Hoparlör ve buzzer'dan uzağa koyun.` }); }); g.how.push("Mikrofon ses basıncını gerilime çevirir; kart sessizlikten ne kadar saptığına bakar.");
      }
      if (i.k === "clap") {
        const n = Math.max(1, Math.min(4, i.n || 2)), E = set("ALKIS_ESIK", "int", avr ? 140 : 560, "alkış sayılması için gereken ses tepesi", "alkışı duymuyorsa küçültün, kendiliğinden açılıyorsa büyütün"), A = set("ALKIS_SAYISI", "int", n, "kaç alkışta çalışsın", "kaç alkışta çalışacağı"), z = uniq("alkisSon"), c = uniq("alkisSayac"); g.state.push([`bool ${v} = false;`], [`unsigned long ${z} = 0;`], [`int ${c} = 0;`]);
        g.olc.push(() => `${v} = false;\nif (${M0.mic.tp} > ${E} && simdi - ${z} > 140) {   // yeni bir alkış\n  ${z} = simdi;\n  ${c}++;\n}\nif (${c} > 0 && simdi - ${z} > 550) {   // ardından sessizlik: sayım bitti\n  ${v} = ${c} == ${A};\n  ${c} = 0;\n}`);
        g.trouble.push({ p: "Alkışı duymuyor", s: `${E} değerini küçültün; mikrofon modülünün vidasını da çevirerek duyarlığı artırın.` }); me.fire = (t) => Array.from({ length: n }, (_, j) => [{ at: t + j * 260, pin: simPin(M0.mic.p), value: 980, analog: true }, { at: t + j * 260 + 30, pin: simPin(M0.mic.p), value: 512, analog: true }]).flat(); me.idle = () => [{ pin: simPin(M0.mic.p), value: 512, analog: true }]; me.lag = n * 260 + 700;
      } else {
        const T = set("SES_TAVAN", "int", avr ? 260 : 1040, "bu sapma %100 sayılır", "müzik az hareket ettiriyorsa küçültün"), z = uniq("sesPencere"), e = uniq("sesEnCok"); g.state.push([`float ${v} = 0;`, "%"], [`unsigned long ${z} = 0;`], [`int ${e} = 0;`]);
        g.olc.push(() => `if (${M0.mic.tp} > ${e}) ${e} = ${M0.mic.tp};\nif (simdi - ${z} >= 25) {   // 25 ms'nin en yüksek sesi\n  ${z} = simdi;\n  float duzey = constrain(${e} * 100.0 / ${T}, 0, 100);\n  ${v} += (duzey - ${v}) * (duzey > ${v} ? 0.7 : 0.15);   // hızlı yükselir, yavaş iner\n  ${e} = 0;\n}`); g.log.push([v, 0]);
        me.fire = (t, x) => { const a = Math.max(20, Math.min(500, (x / 100) * 260 + 20)); return Array.from({ length: 36 }, (_, j) => ({ at: t + j * 22, pin: simPin(M0.mic.p), value: Math.round(512 + (j % 2 ? a : -a)), analog: true })); }; me.idle = () => [{ pin: simPin(M0.mic.p), value: 512, analog: true }]; me.lag = 500;
      }
    } else if (i.k === "touch" || i.k === "button") {
      const tch = i.k === "touch", p = pin(tch ? "DOKUN" : "DUGME", tch ? "in" : "up"), b = uniq(idxName(i, D.level)), o = uniq(v + "Once"), z = uniq(v + "Son"); me.level = b; g.state.push([`bool ${b} = false, ${v} = false, ${o} = false;`], [`unsigned long ${z} = 0;`]); g.setup.push(`pinMode(${p}, ${tch ? "INPUT" : "INPUT_PULLUP"});`);
      g.olc.push(`${b} = digitalRead(${p}) == ${tch ? "HIGH" : "LOW"};\n${v} = ${b} && !${o} && simdi - ${z} > 40;   // yalnız basıldığı anda true\nif (${b} != ${o}) {\n  ${o} = ${b};\n  ${z} = simdi;\n}`);
      emit.push(() => { const id = i.id; if (tch) { comp(id, "touch-ttp223", "TTP223 dokunmatik sensör"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:SIG`, ep(p)); g.steps.push({ t: "Dokunmatik sensörü bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, SIG → ${no(p)}. İnce plastiğin (2-3 mm) arkasından da çalışır, gövdenin içine yapıştırabilirsiniz.` }); g.how.push("Dokunmatik sensör parmağınızın elektrik sığasını algılar, basılan bir düğmesi yoktur."); }
        else { comp(id, "wokwi-pushbutton", `Düğme${i.who ? ` (${i.who})` : ""}`, { color: "blue" }); wire(ep(p), `${id}:1.l`); gnd(`${id}:2.l`); g.steps.push({ t: `Düğmeyi bağlayın${i.who ? ` (${i.who})` : ""}`, d: `Bir ucu ${no(p)}, çaprazındaki ucu GND. Direnç gerekmez, kartın içindeki direnç kullanılır.` }); } });
      me.fire = (t) => [{ at: t, pin: simPin(p), value: tch ? 1 : 0 }, { at: t + 160, pin: simPin(p), value: tch ? 0 : 1 }]; me.idle = () => [{ pin: simPin(p), value: tch ? 0 : 1 }]; me.lag = 300; me.sim = (x) => ({ pin: simPin(p), value: x ? (tch ? 1 : 0) : tch ? 0 : 1 }); me.settle = 200;
    } else if (i.k === "quake" || i.k === "tilt") {
      if (!M0.mpu) {
        M0.mpu = 1; inc("Wire.h"); inc("Adafruit_MPU6050.h", "Adafruit MPU6050"); g.libs.add("Adafruit Unified Sensor"); g.objs.push("Adafruit_MPU6050 mpu;"); g.setup.push(`if (!mpu.begin()) Serial.println(F("MPU6050 bulunamadi: SDA ve SCL kablolarina bakin"));`, "mpu.setAccelerometerRange(MPU6050_RANGE_4_G);", "mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);"); g.olc.push("sensors_event_t ivme, donus, isi;\nmpu.getEvent(&ivme, &donus, &isi);\nfloat ax = ivme.acceleration.x, ay = ivme.acceleration.y, az = ivme.acceleration.z;");
        emit.push(() => { comp("mpu", "wokwi-mpu6050", "MPU6050 ivme/eğim sensörü"); low("mpu:VCC"); gnd("mpu:GND"); wire(`board:${B.i2c[0]}`, "mpu:SDA", "blue"); wire(`board:${B.i2c[1]}`, "mpu:SCL", "yellow"); g.steps.push({ t: "Hareket (ivme) sensörünü bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, SDA → ${B.i2c[0]}, SCL → ${B.i2c[1]}. Kutuya sıkıca vidalayın; gevşek durursa kendi titreşimini ölçer.` }); }); g.trouble.push({ p: "Seri ekranda “MPU6050 bulunamadi”", s: `SDA ${B.i2c[0]}, SCL ${B.i2c[1]} olmalı. Modülün AD0 ucu boş ya da GND'de kalsın.` });
      }
      if (i.k === "quake") { const o = uniq("dx"), q = uniq("dy"), r = uniq("dz"); g.state.push([`float ${v} = 0;`, "m/s2, yerçekimi çıkarılmış"], [`float ${o} = 0, ${q} = 0, ${r} = 9.81;`, "yavaş ortalama: durağan hâl"]); g.olc.push(`${o} += (ax - ${o}) * 0.02;\n${q} += (ay - ${q}) * 0.02;\n${r} += (az - ${r}) * 0.02;\n${v} += (fabs(ax - ${o}) + fabs(ay - ${q}) + fabs(az - ${r}) - ${v}) * 0.3;`); g.how.push("İvme sensörü duruşun yavaş ortalamasını çıkarır; kalan hızlı değişim sarsıntıdır."); me.fire = (t) => Array.from({ length: 24 }, (_, j) => ({ at: t + j * 45, accel: [j % 2 ? 6 : -6, 0.4, 9.81] })).concat({ at: t + 1100, accel: [0, 0, 9.81] }); me.idle = () => [{ accel: [0, 0, 9.81] }]; me.lag = 1300; g.trouble.push({ p: "Adım atınca da alarm çalıyor", s: "SARSINTI_ESIK'i büyütün (1.8 gibi) ya da cihazı taşıyıcı duvara sabitleyin." }); }
      else { g.state.push([`float ${v} = 0;`, "derece, dik duruştan sapma"]); g.olc.push(`float boy = sqrt(ax * ax + ay * ay + az * az);\nif (boy > 1) ${v} += (acos(constrain(az / boy, -1.0, 1.0)) * 57.3 - ${v}) * 0.1;`); me.sim = (x) => ({ accel: [Math.round(981 * Math.sin((x * Math.PI) / 180)) / 100, 0, Math.round(981 * Math.cos((x * Math.PI) / 180)) / 100] }); me.settle = 900; g.how.push("İvme sensörü yerçekiminin yönünden cihazın kaç derece eğildiğini bulur."); }
      g.log.push([v, 1]);
    } else if (i.k === "door") {
      const p = pin("KAPI", "up"); g.state.push([`bool ${v} = false;`]); g.setup.push(`pinMode(${p}, INPUT_PULLUP);`); g.olc.push(`${v} = digitalRead(${p}) == HIGH;   // mıknatıs uzaklaşınca devre açılır`);
      emit.push(() => { const id = i.id; comp(id, "reed-switch", "Manyetik kapı sensörü (mıknatıslı)"); wire(ep(p), `${id}:1`); gnd(`${id}:2`); g.steps.push({ t: "Kapı sensörünü takın", d: `Kablolu parça kasaya, mıknatıs kapıya; kapalıyken araları 1 santimden az olsun. Kablolardan biri ${no(p)}, öbürü GND (yönü fark etmez).` }); });
      g.trouble.push({ p: "Kapı kapalıyken açık görünüyor", s: "Mıknatısı sensöre yaklaştırın; arası 1 santimi geçmesin. Kablolardan biri kopuksa da açık görünür." }); me.sim = (x) => ({ pin: simPin(p), value: x ? 1 : 0 }); me.settle = 200; g.how.push("Kapıdaki mıknatıs uzaklaşınca kasadaki manyetik anahtar açılır.");
    } else if (i.k === "ir") {
      const p = pin("KUMANDA", "in"), K = set("KUMANDA_TUSU", "int", 0, "0: her tuş çalıştırır. Seri ekranda yazan tuş kodunu buraya yazarsanız yalnız o tuş", "yalnız bir tuşun çalıştırması için o tuşun kodu"); inc("IRremote.hpp", "IRremote"); if (avr && ton && !servo) g.pre = ["#define IR_USE_AVR_TIMER1   // buzzer'ın sesi 2. zamanlayıcıyı kullanır; kumanda 1.ye geçer"]; g.state.push([`bool ${v} = false;`], ["unsigned long kumandaSon = 0;"]); g.setup.push(`IrReceiver.begin(${p}, DISABLE_LED_FEEDBACK);`);
      g.olc.push(`${v} = false;\nif (IrReceiver.decode()) {\n  int tus = IrReceiver.decodedIRData.command;\n  if (simdi - kumandaSon > 350) {   // basılı tutunca bir kez sayılır\n    Serial.print(F("KUMANDA TUSU 0x"));\n    Serial.println(tus, HEX);\n    ${v} = ${K} == 0 || tus == ${K};\n  }\n  kumandaSon = simdi;\n  IrReceiver.resume();\n}`);
      emit.push(() => { const id = i.id; comp(id, "wokwi-ir-receiver", "VS1838B kızılötesi alıcı"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:DAT`, ep(p)); g.steps.push({ t: "Kumanda alıcısını bağlayın", d: `Bombeli yüz size bakarken soldan sağa: sinyal → ${no(p)}, GND, ${avr ? "5V" : "3V3"}. Evdeki herhangi bir kumandaya basınca seri ekranda tuş kodu yazmalı.` }); }); g.trouble.push({ p: "Kumandaya tepki vermiyor", s: "Bacak sırası üreticiye göre değişir, modülün yazısına bakın. Kumandanın pilini telefon kamerasıyla deneyin: ucundaki ışık mor görünmeli." }); me.fire = (t) => [{ at: t, ir: 0x45 }]; me.lag = 200; g.how.push("Alıcı, televizyon kumandasının kızılötesi ışığını çözer; evdeki eski bir kumanda yeterlidir.");
    } else if (i.k === "keypad") {
      const R = [1, 2, 3, 4].map((n) => pin("SATIR" + n, "dig")), C = [1, 2, 3].map((n) => pin("SUTUN" + n, "dig")), SF = set("SIFRE", "char*", `"${String(i.code || "1234").replace(/\D/g, "").slice(0, 8) || "1234"}"`, "giriş: şifre, sonra # · silmek için *", "kapıyı açan şifre"), bad = uniq("sifreYanlis"); inc("Keypad.h", "Keypad"); me.bad = bad;
      g.objs.push(() => `char TUSLAR[4][3] = { { '1', '2', '3' }, { '4', '5', '6' }, { '7', '8', '9' }, { '*', '0', '#' } };\nbyte satirPin[4] = { ${R.join(", ")} };\nbyte sutunPin[3] = { ${C.join(", ")} };\nKeypad tuslar = Keypad(makeKeymap(TUSLAR), satirPin, sutunPin, 4, 3);`); g.state.push([`bool ${v} = false, ${bad} = false;`], ["String girilen = \"\";"]);
      g.olc.push(`${v} = false;\n${bad} = false;\nchar tus = tuslar.getKey();\nif (tus) {\n  if (tus == '#') {\n    ${v} = girilen == ${SF};\n    ${bad} = !${v};\n    ${say("SIFRE YANLIS") ? `if (${bad}) Serial.println(F("SIFRE YANLIS"));\n    ` : ""}girilen = "";\n  } else if (tus == '*') {\n    girilen = "";\n  } else if (girilen.length() < 8) {\n    girilen += tus;\n  }\n}`);
      emit.push(() => { const id = i.id; comp(id, "wokwi-membrane-keypad", "4x3 tuş takımı"); R.forEach((p, j) => wire(ep(p), `${id}:R${j + 1}`)); C.forEach((p, j) => wire(ep(p), `${id}:C${j + 1}`)); g.steps.push({ t: "Tuş takımını bağlayın", d: `Tuşlar size bakarken soldan sağa: 4 satır (${R.map(no).join(", ")}), 3 sütun (${C.map(no).join(", ")}). Şifre ${String(i.code || "1234")}; yazıp # tuşuna basın.` }); }); g.trouble.push({ p: "Tuşlar yanlış rakam veriyor", s: "Satır ve sütun kabloları kaymış olabilir; sırayla yeniden takın." }); me.fire = (t) => [{ at: t, key: `${i.code || "1234"}#` }]; me.lag = 300;
    } else if (i.k === "card") {
      const [mo, mi, sk, ss, rst] = B.spi; inc("SPI.h"); inc("MFRC522.h", "MFRC522"); inc("EEPROM.h"); g.fixed = [["PIN_SS", ss, "kart okuyucu SDA"], ["PIN_RST", rst, "kart okuyucu RST"]]; g.objs.push("MFRC522 okuyucu(PIN_SS, PIN_RST);"); const bad = uniq("kartYabanci"), kay = uniq("kayitliKart"); me.bad = bad; g.state.push([`bool ${v} = false, ${bad} = false;`], [`String ${kay} = "";`, "ilk okutulan kart hafızaya yazılır"]); if (!avr) g.setup.push("EEPROM.begin(32);"); g.setup.push("SPI.begin();", "okuyucu.PCD_Init();", `${kay} = kartHafizadan();`, `if (${kay} == "") Serial.println(F("KART YOK: ilk okutulan kart kaydedilir"));`);
      fn("kartHafizadan", `// Kayıtlı kart numarası kart kapansa da silinmez (EEPROM)\nString kartHafizadan() {\n  String no = "";\n  int uzun = EEPROM.read(0);\n  if (uzun < 1 || uzun > 20) return no;\n  for (int i = 0; i < uzun; i++) no += (char)EEPROM.read(1 + i);\n  return no;\n}\nvoid kartHafizaya(String no) {\n  EEPROM.write(0, no.length());\n  for (int i = 0; i < (int)no.length(); i++) EEPROM.write(1 + i, no[i]);${avr ? "" : "\n  EEPROM.commit();"}\n}`);
      g.olc.push(`${v} = false;\n${bad} = false;\nif (okuyucu.PICC_IsNewCardPresent() && okuyucu.PICC_ReadCardSerial()) {\n  String no = "";\n  for (byte i = 0; i < okuyucu.uid.size; i++) {\n    if (okuyucu.uid.uidByte[i] < 16) no += "0";\n    no += String(okuyucu.uid.uidByte[i], HEX);\n  }\n  okuyucu.PICC_HaltA();\n  okuyucu.PCD_StopCrypto1();\n  Serial.print(F("KART "));\n  Serial.println(no);\n  if (${kay} == "") {\n    ${kay} = no;\n    kartHafizaya(no);\n    Serial.println(F("BU KART KAYDEDILDI"));\n  }\n  ${v} = no == ${kay};\n  ${bad} = !${v};\n}`);
      emit.push(() => { const id = i.id; comp(id, "rfid-rc522", "RC522 kart okuyucu + kart/anahtarlık"); v3(`${id}:3.3V`); gnd(`${id}:GND`); wire(`board:${ss}`, `${id}:SDA`); wire(`board:${sk}`, `${id}:SCK`); wire(`board:${mo}`, `${id}:MOSI`); wire(`board:${mi}`, `${id}:MISO`); wire(`board:${rst}`, `${id}:RST`); g.steps.push({ t: "Kart okuyucuyu bağlayın", d: `Besleme yalnız 3.3V (5V bozar). SDA → ${ss}, SCK → ${sk}, MOSI → ${mo}, MISO → ${mi}, RST → ${rst}. İlk okuttuğunuz kart anahtar kart olarak kaydedilir.` }); }); g.trouble.push({ p: "Kart okunmuyor", s: "Okuyucunun beslemesi 3.3V olmalı; lehimsiz bacaklar en sık sebeptir. Kartı 2-3 santime yaklaştırın." }); me.fire = (t) => [{ at: t, card: "A1B2C3D4" }]; me.lag = 300; g.how.push("Okuyucunun manyetik alanı kartın çipini besler, kart da kendi numarasını gönderir.");
    } else if (i.k === "weight") {
      const a = pin("DT", "in"), b = pin("SCK", "dig"), K = set("KALIBRASYON", "float", "420.0", "bilinen bir ağırlıkla ayarlanır", "bildiğiniz bir ağırlığı koyun; ekrandaki değer doğru olana kadar değiştirin"); inc("HX711.h", "HX711 Arduino Library"); g.objs.push("HX711 terazi;"); g.setup.push(`terazi.begin(${a}, ${b});`, `terazi.set_scale(${K});`, "terazi.tare();   // açılışta kefe boş olmalı"); g.state.push([`float ${v} = 0;`, "gram"]); g.olc.push(`if (terazi.is_ready()) ${v} += (terazi.get_units(1) - ${v}) * 0.4;`); g.log.push([v, 0]);
      emit.push(() => { const id = i.id; comp(id, "wokwi-hx711", "HX711 yükselteç + yük hücresi"); low(`${id}:VCC`); gnd(`${id}:GND`); wire(`${id}:DT`, ep(a)); wire(ep(b), `${id}:SCK`); g.steps.push({ t: "Yük hücresini bağlayın", d: `Yük hücresinin kırmızı, siyah, beyaz, yeşil telleri HX711'in E+, E-, A-, A+ uçlarına; HX711 DT → ${no(a)}, SCK → ${no(b)}. Hücrenin bir ucunu tabana, öbür ucunu kefeye vidalayın; ortası boşta kalsın.` }); }); g.bom.push({ part: "Yük hücresi 5 kg (çubuk tipi)", qty: 1, note: "HX711 ile birlikte satılır" }); g.trouble.push({ p: "Ağırlık yanlış", s: `Bildiğiniz bir ağırlığı koyup ${K} değerini değiştirin; eksi görünüyorsa beyaz ve yeşil telleri değiştirin.` }); me.sim = (x) => ({ weight: x }); me.settle = 500; g.how.push("Yük hücresi bükülünce direnci çok az değişir; HX711 bu farkı büyütüp grama çevirtir.");
    } else if (i.k === "clock") {
      const [h, m] = String(i.at || "08:00").split(":").map(Number), H = set("SAAT", "int", h, "çalışma saati", "çalışacağı saat"), M = set("DAKIKA", "int", m || 0, "çalışma dakikası", "çalışacağı dakika"), y = uniq("sonGun"), pad = (n) => String(n).padStart(2, "0");
      if (!M0.rtc) {   // saat modülü bir tanedir; kaç çalışma saati olursa olsun paylaşılır
        M0.rtc = true; inc("Wire.h"); inc("RTClib.h", "RTClib"); g.objs.push("RTC_DS3231 saatci;"); g.setup.push(`if (!saatci.begin()) Serial.println(F("SAAT MODULU YOK: SDA ve SCL kablolarina bakin"));`, "if (saatci.lostPower()) saatci.adjust(DateTime(F(__DATE__), F(__TIME__)));   // pil yeni takıldıysa saati bilgisayardan alır"); g.state.push(["unsigned long saatOkuma = 0;"], ["int saatSimdi = 0, dakikaSimdi = 0, bugun = 0;"]);
        g.olc.push("bool saatOkundu = simdi - saatOkuma >= 500;   // saniyede iki kez\nif (saatOkundu) {\n  saatOkuma = simdi;\n  DateTime an = saatci.now();\n  saatSimdi = an.hour();\n  dakikaSimdi = an.minute();\n  bugun = an.day();\n}");
        emit.push(() => { comp("rtc", "ds3231", "DS3231 saat modülü + CR2032 pil"); low("rtc:VCC"); gnd("rtc:GND"); wire(`board:${B.i2c[0]}`, "rtc:SDA", "blue"); wire(`board:${B.i2c[1]}`, "rtc:SCL", "yellow"); g.steps.push({ t: "Saat modülünü bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, SDA → ${B.i2c[0]}, SCL → ${B.i2c[1]}. Pilini takın; kod ilk yüklendiğinde saati bilgisayardan alır, elektrik kesilse de unutmaz.` }); });
        g.trouble.push({ p: "Saat yanlış", s: "Pili takılıyken kodu yeniden yükleyin. Pilsiz kalmışsa saat baştan başlar." }); g.how.push("DS3231 pilli bir saat çipidir, elektrik kesilse de saati şaşmaz.");
      }
      g.state.push([`bool ${v} = false;`], [`int ${y} = -1;`, "bugün çalıştı mı"]); g.olc.push(`${v} = saatOkundu && saatSimdi == ${H} && dakikaSimdi == ${M} && bugun != ${y};   // günde bir kez\nif (${v}) ${y} = bugun;`);
      me.fire = (t) => [{ at: t, clock: `${pad(h)}:${pad(m || 0)}` }]; me.idle = () => [{ clock: `${pad((h + 23) % 24)}:10` }]; me.lag = 800;
    } else if (i.k === "every") {
      const ms = Math.max(500, i.ms || 60000), T = set("ARALIK_MS", "unsigned long", `${ms}UL`, `${sureEk(ms, "de")} bir`, "kaç milisaniyede bir çalışacağı"), z = uniq("aralikSon"); g.state.push([`bool ${v} = false;`], [`unsigned long ${z} = 0;`]); g.olc.push(`${v} = simdi - ${z} >= ${T};\nif (${v}) ${z} = simdi;`); me.lag = ms; me.fire = () => []; me.auto = ms;
    } else if (i.k === "phone") { me.v = "false"; me.fire = (t, _x, k) => [{ at: t, http: `/ac?k=${k}&v=1` }]; me.release = (t, k) => [{ at: t, http: `/ac?k=${k}&v=0` }]; me.lag = 250; }
  }
  if (g.sets.filter((x) => /ADC_TAVAN/.test(x[0])).length > 1) { let one = false; g.sets = g.sets.filter((x) => !/ADC_TAVAN/.test(x[0]) || (!one && (one = true))); }

  // ---------- eşik bayrakları ve kurallar
  const flags = new Map(), web = !!P.web && !avr, R = P.rules.map((r, k) => ({ ...r, k, base: uniq(plain(r.id).replace(/\W/g, "") || "is" + (k + 1)) }));
  for (const r of R) { r.on = uniq(r.base + "Acik"); r.son = uniq(r.base + "Son"); }
  const flag = (c) => {
    const x = V[c.in]; if (!x) return "false"; const D = x.D;
    if (D.ev) return c.level && x.level ? x.level : x.v; if (D.bool) return (c.not ? "!" : "") + x.v;
    const k = `${c.in}${c.op}${c.v}/${c.off || ""}`; if (flags.has(k)) return flags.get(k); const n = uniq(c.op === "<" ? D.lo : D.hi), E = set(D.ayar[c.op], D.dec ? "float" : "int", D.dec ? (Number.isInteger(c.v) ? c.v + ".0" : c.v) : Math.round(c.v), `${D.t.toLowerCase()} ${c.op === "<" ? "bunun altına inince" : "bunu geçince"}`, `${D.t} eşiği${D.unit.trim() ? ` (${D.unit.trim() === "C" ? "derece" : D.unit.trim()})` : ""}`);
    fn(OPS[c.op], c.op === "<" ? "// Eşiğin altında mı? Geri dönüş sınırı biraz yukarıdadır, eşikte titremez.\nbool altinda(float deger, float esik, float pay, bool onceki) {\n  return onceki ? deger < esik + pay : deger < esik;\n}" : "// Eşiğin üstünde mi? Geri dönüş sınırı biraz aşağıdadır, eşikte titremez.\nbool ustunde(float deger, float esik, float pay, bool onceki) {\n  return onceki ? deger > esik - pay : deger > esik;\n}");
    g.state.push([`bool ${n} = false;`]); g.flags = g.flags || []; g.flags.push(`${n} = ${OPS[c.op]}(${x.v}, ${E}, ${c.off || D.pay}, ${n});`); flags.set(k, n); return n;
  };
  const expr = (c) => {
    if (c.rule) { const q = R.find((z) => z.id === c.rule); return q ? (c.not ? "!" : "") + q.on : "true"; }
    const f = flag(c); if (!c.for) return f; const z = uniq(f.replace(/\W/g, "") + "Bas"), T = set(upper(f.replace(/\W/g, "")) + "_SURE", "unsigned long", `${c.for}UL`, "bu kadar kesintisiz sürmeli", "ne kadar sürerse sayılacağı"); g.state.push([`unsigned long ${z} = 0;`]); g.karar.push(`if (!${f}) ${z} = simdi;   // koşul bozulunca süre baştan başlar`); return `(${f} && simdi - ${z} >= ${T})`;
  };
  for (const r of R) {
    const N = upper(r.base), txt = ruleText(P, r), cs = r.if.map(expr), cond = cs.length ? (cs.length > 1 ? cs.join(r.any ? " || " : " && ") : cs[0]) : "false", many = cs.length > 1, C = many ? `(${cond})` : cond, y = uniq(r.base + "Yeni"), L = [];
    g.state.push([`bool ${r.on} = ${r.start ? "true" : "false"};`, txt ? cap(txt) : r.t || ""]);
    const MS = r.ms ? set(`${N}_MS`, "unsigned long", `${r.ms}UL`, `${sure(r.ms)}`, `${r.t || r.id} süresi (milisaniye)`) : "0";
    if (txt) L.push(`// ${cap(txt)}`);
    const past = r.mode === "pulse" && r.rest ? `0UL - ${set(`${N}_ARA_MS`, "unsigned long", `${r.rest}UL`, "tekrar etmeden önceki bekleme", "iki çalışma arasındaki bekleme")}` : "0"; g.state.push([`unsigned long ${r.son} = ${past};`]);
    if (r.mode === "hold") { const s = uniq(r.base + "Gordu"); g.state.push([`unsigned long ${s} = 0;`]); L.push(`if (${cond}) ${s} = simdi;`, `bool ${y} = ${C} || (${r.on} && simdi - ${s} < ${MS});`); }
    else if (r.mode === "pulse") { if (r.rest) L.push(`bool ${y} = ${r.on} ? simdi - ${r.son} < ${MS} : ${C} && simdi - ${r.son} >= ${past.replace("0UL - ", "")};`); else { const o = uniq(r.base + "Once"); g.state.push([`bool ${o} = false;`]); L.push(`bool ${y} = ${r.on} ? simdi - ${r.son} < ${MS} : ${C} && !${o};`, `${o} = ${cond};`); } }
    else if (r.mode === "toggle") L.push(`bool ${y} = ${C} ? !${r.on} : ${r.on};`, ...(r.ms ? [`if (${r.on} && simdi - ${r.son} >= ${MS}) ${y} = false;   // unutulursa kendisi kapanır`] : []));
    else if (r.mode === "latch") { const rs = r.reset ? expr(r.reset) : ""; L.push(`bool ${y} = ${many || cs.length ? `${r.on} || ${C}` : r.on};`, ...(rs ? [`if (${rs}) ${y} = false;`] : []), ...(r.ms ? [`if (${r.on} && simdi - ${r.son} >= ${MS}) ${y} = false;`] : [])); }
    else if (r.mode === "cycle") { const O = set(`${N}_ARA_MS`, "unsigned long", `${r.rest || r.ms || 500}UL`, "kapalı kalma süresi", "kapalı kalma süresi"); L.push(`bool ${y} = simdi - ${r.son} >= (${r.on} ? ${MS} : ${O}) ? !${r.on} : ${r.on};`); }
    else if (r.mode === "always") L.push(`bool ${y} = true;`);
    else L.push(`bool ${y} = ${cond};`);
    if (r.block) { const q = R.find((z) => z.id === r.block); if (q) L.push(`if (${q.on}) ${y} = false;`); }
    if (web) L.push(EVENTY.has(r.mode) ? `if (elle[${r.k}] >= 0) {   // telefondan bir kez\n  ${y} = elle[${r.k}] == 1;\n  elle[${r.k}] = -1;\n}` : `if (elle[${r.k}] >= 0) ${y} = elle[${r.k}] == 1;   // telefondan elle`);
    const [a, b] = r.say || [`${N} ACIK`, `${N} KAPALI`]; L.push(`if (${y} != ${r.on}) {\n  ${r.on} = ${y};\n  ${r.son} = simdi;\n  Serial.println(${r.on} ? F("${a}") : F("${b}"));\n}`); g.karar.push(L.join("\n"));
  }

  // ---------- çıkışlar
  const doers = (o) => R.flatMap((r) => r.do.filter((d) => d.out === o.id).map((d) => ({ r, d, on: (d.inv ? "!" : "") + r.on }))), mapsTo = (o) => P.maps.filter((m) => m.out === o.id), any = (l) => l.map((x) => x.on).join(" || ") || "false";
  const scale = (m, a, b) => { const x = V[m.in]; return `constrain(map(${x.v}, ${Math.round(m.lo)}, ${Math.round(m.hi)}, ${a}, ${b}), ${m.rev ? b : a}, ${m.rev ? a : b})`; };
  for (const o of P.out) {
    const id = o.id, L = doers(o), M = mapsTo(o), role = o.role || "", nm = upper(id).replace(/\W/g, "") || id.toUpperCase();
    if (o.k === "led") {
      const dim = M.find((m) => m.as === "dim"), breathe = L.some((x) => x.d.fx === "breathe"), p = pin(nm, dim || breathe ? "pwm" : "dig"), c = RENK[o.color] || RENK.beyaz; g.setup.push(`pinMode(${p}, OUTPUT);`);
      if (dim) g.uygula.push(L.length ? `analogWrite(${p}, ${any(L)} ? ${scale(dim, dim.rev ? 255 : 0, dim.rev ? 0 : 255)} : 0);` : `analogWrite(${p}, ${scale(dim, dim.rev ? 255 : 0, dim.rev ? 0 : 255)});`);
      else if (breathe) { fn("nefes", "// 0-255 arası yumuşak nefes parlaklığı\nint nefes(unsigned long t) {\n  long x = t % 3000;\n  if (x > 1500) x = 3000 - x;\n  return x * x / 8824;\n}"); g.uygula.push(`analogWrite(${p}, ${any(L)} ? nefes(simdi) : 0);`); }
      else g.uygula.push(`digitalWrite(${p}, ${L.map((x) => (x.d.fx === "blink" ? `(${x.on} && simdi % 400 < 200)` : x.on)).join(" || ") || "LOW"});`);
      emit.push(() => { comp(id, "wokwi-led", `${cap(c[0])} LED 5 mm`, { color: c[1] }); res(`r_${id}`, 220, ep(p), `${id}:A`, c[1] === "white" ? "white" : c[1]); gnd(`${id}:C`); g.steps.push({ t: `${cap(c[0])} LED'i bağlayın`, d: `${no(p)} → 220Ω direnç → LED'in uzun bacağı; kısa bacak GND.` }); });
    } else if (o.k === "strip") {
      const n = Math.max(1, Math.min(60, o.n || 12)), p = pin("SERIT", "dig"), c = RENK[o.color] || RENK.beyaz, gauge = M.find((m) => m.as === "gauge" || m.as === "vu"), dim = M.find((m) => m.as === "dim"), alarm = L.filter((x) => x.d.fx === "alarm"), rest = L.filter((x) => x.d.fx !== "alarm"), fx = rest[0]?.d.fx || "solid", kap = [];
      const A = set("LED_SAYISI", "int", n, "", "bağladığınız LED sayısı"), Pk = set("PARLAKLIK", "int", Math.min(200, n > 24 ? 90 : 140), "0-255; büyütürseniz akım artar", "ışığın en yüksek gücü (0-255)");
      const renk = !gauge && rest.length && ["solid", "blink", "breathe", "chase"].includes(fx) ? [set("RENK_K", "int", c[2][0], `${c[0]}`, "ışığın kırmızısı (0-255)"), set("RENK_Y", "int", c[2][1], "", "ışığın yeşili (0-255)"), set("RENK_M", "int", c[2][2], "", "ışığın mavisi (0-255)")] : [];
      inc("Adafruit_NeoPixel.h", "Adafruit NeoPixel"); g.objs.push(`Adafruit_NeoPixel serit(${A}, ${p}, NEO_GRB + NEO_KHZ800);`); g.setup.push("serit.begin();", `serit.setBrightness(${Pk});`, "serit.show();");
      kap.push("static unsigned long son = 0;", "if (simdi - son < 25) return;   // saniyede 40 kare", "son = simdi;"); if (avr && ir) kap.push("if (!IrReceiver.isIdle()) return;   // kumanda sinyali gelirken çizilmez, tuş kaçmasın");
      const cakti = alarm.length ? "cakti || " : ""; if (alarm.length) kap.push("static bool cakti = false;", `if (${any(alarm)}) {   // kırmızı çakar\n  uint32_t r = simdi % 260 < 130 ? serit.Color(255, 0, 0) : 0;\n  for (int i = 0; i < ${A}; i++) serit.setPixelColor(i, r);\n  serit.show();\n  cakti = true;\n  return;\n}`);
      if (gauge) {
        const lo = gauge.rev ? A : "0", hi = gauge.rev ? "0" : A, val = scale(gauge, lo, hi); kap.push("static int eski = -1;", `int dolu = ${rest.length ? `(${any(rest)}) ? ${val} : 0` : val};   // değere göre kaç LED yanacak`, `if (!(${cakti}dolu != eski)) return;   // değişmediyse şeride veri gönderilmez`, "eski = dolu;", ...(cakti ? ["cakti = false;"] : []), `for (int i = 0; i < ${A}; i++) {\n  long hue = ${gauge.good === "high" ? `map(i, 0, ${A}, 0, 21000)` : `map(i, 0, ${A}, 21000, 0)`};   // ${gauge.good === "high" ? "kırmızıdan yeşile" : "yeşilden kırmızıya"}\n  serit.setPixelColor(i, i < dolu ? serit.ColorHSV(hue, 255, 255) : 0);\n}`, "serit.show();");
      } else if (rest.length) {
        g.state.push(["float seritGuc = 0;", "yumuşak açılıp kapanma (0-1)"]);
        const own = renk.length ? rest.filter((x) => x.d.color && RENK[x.d.color] && x.d.color !== o.color) : [];
        if (own.length) { g.state.push([`int rk = ${renk[0]}, ry = ${renk[1]}, rm = ${renk[2]};`, "rengi son çalışan kural belirler"]); kap.push("int rkOnce = rk, ryOnce = ry, rmOnce = rm;", ...rest.map((x) => { const q = RENK[x.d.color]?.[2]; return own.includes(x) ? `if (${x.on}) { rk = ${q[0]}; ry = ${q[1]}; rm = ${q[2]}; }   // ${RENK[x.d.color][0]}` : `if (${x.on}) { rk = ${renk[0]}; ry = ${renk[1]}; rm = ${renk[2]}; }`; })); renk.splice(0, 3, "rk", "ry", "rm"); }
        const degisti = own.length ? "rk != rkOnce || ry != ryOnce || rm != rmOnce || " : "";
        const T = any(rest), [RR, RG, RB] = renk, K = { blink: `serit.Color(${RR} * g, ${RG} * g, ${RB} * g)`, solid: `serit.Color(${RR} * g, ${RG} * g, ${RB} * g)`, breathe: `serit.Color(${RR} * g, ${RG} * g, ${RB} * g)`, rainbow: `serit.ColorHSV((simdi * 14 + i * 65536UL / ${A}) % 65536UL, 255, 255 * g)`, flame: "serit.Color(255 * g * k, 95 * g * k * k, 12 * g * k * k)", chase: `serit.Color(${RR} * g * k, ${RG} * g * k, ${RB} * g * k)` }[fx];
        kap.push("static float eski = -1;", `float hedef = ${T} ? ${dim ? `${scale(dim, dim.rev ? 100 : 4, dim.rev ? 4 : 100)} / 100.0` : "1.0"} : 0.0;`, "seritGuc += (hedef - seritGuc) * 0.12;", "if (fabs(hedef - seritGuc) < 0.01) seritGuc = hedef;", fx === "solid" ? `if (!(${cakti}${degisti}seritGuc != eski)) return;   // değişmediyse şeride veri gönderilmez` : `if (!(${cakti}seritGuc > 0 || eski > 0)) return;   // sönükken şeride veri gönderilmez`, "eski = seritGuc;", ...(cakti ? ["cakti = false;"] : []), "float g = seritGuc;");
        if (fx === "blink") kap.push("if (simdi % 700 >= 350) g = 0;   // yanıp söner");
        if (fx === "breathe") kap.push("long n = simdi % 4000;\nif (n > 2000) n = 4000 - n;\ng *= 0.35 + 0.65 * n / 2000.0;   // nefes alır gibi");
        const per = fx === "flame" ? "  float k = random(45, 100) / 100.0;   // her LED ayrı titrer\n" : fx === "chase" ? `  int uzak = (int)(simdi / 60 + ${A} - i) % ${A};\n  float k = uzak < 5 ? 1.0 - uzak * 0.2 : 0.04;   // kuyruklu nokta\n` : ""; kap.push(`for (int i = 0; i < ${A}; i++) {\n${per}  serit.setPixelColor(i, ${K});\n}`, "serit.show();");
      } else if (alarm.length) kap.push("if (!cakti) return;", "cakti = false;", "serit.clear();", "serit.show();");
      fn("seritCiz", `// Işık efekti: her karede bütün LED'ler yeniden boyanır\nvoid seritCiz(unsigned long simdi) {\n${kap.join("\n").split("\n").map((l) => "  " + l).join("\n")}\n}`); g.uygula.push("seritCiz(simdi);");
      emit.push(() => {
        const ring = o.shape === "ring"; comp(id, ring ? "wokwi-led-ring" : "wokwi-led-strip", ring ? `WS2812B LED halka, ${n} LED` : `WS2812B LED şerit, ${n} LED`, { pixels: String(n) }); const heavy = dis || v12; res(`r_${id}`, 330, ep(p), `${id}:DIN`, "green"); gnd(`${id}:GND`, heavy);
        if (avr) wire(heavy ? G5 : "board:5V", `${id}:VCC`, "red"); else { comp(`d_${id}`, "diode", "1N4007 diyot", null, "LED beslemesini 4,3V'a indirir; ESP32'nin 3,3V verisi böyle güvenle okunur"); wire(heavy ? G5 : "board:5V", `d_${id}:A`, "red"); wire(`d_${id}:C`, `${id}:VCC`, "red"); }
        if (n > 8) { comp(`c_${id}`, "capacitor", "Kondansatör 1000µF 10V", { value: "1000µF" }, "ani akımda gerilimi tutar; şeritli bacak eksi"); wire(heavy ? G5 : "board:5V", `c_${id}:+`, "red"); wire(`c_${id}:-`, heavy ? GG : "board:GND", "black"); }
        g.steps.push({ t: ring ? "LED halkayı bağlayın" : "LED şeridi bağlayın", d: `${no(p)} → 330Ω → DIN (DOUT değil). Besleme ${avr ? "5V" : "1N4007 diyottan geçen 5V"}, GND ortak.${n > 8 ? " Besleme uçlarına 1000µF kondansatörü ekleyin (şeritli bacak GND)." : ""} Şerit üstündeki ok yönü veri yönüdür.` });
      });
      g.trouble.push({ p: "LED şerit yanmıyor ya da ilk LED yanıp gerisi sönük", s: "Veri DIN'e girmeli, ok yönü karttan dışarı bakmalı. GND'ler ortak mı bakın." }); g.how.push("Şeritteki her LED'in içinde küçük bir çip vardır; tek kabloyla hepsinin rengi ayrı ayrı ayarlanır.");
    } else if (o.k === "buzzer") {
      const p = pin("BUZZER", "dig"), order = L.sort((a, b) => ({ siren: 0, alarm: 1 }[a.d.fx] ?? 2) - ({ siren: 0, alarm: 1 }[b.d.fx] ?? 2)), S2 = [], rate = M.find((m) => m.as === "rate");
      fn("tonVer", `// Aynı nota yeniden başlatılmaz (cızırtı olmasın)\nvoid tonVer(int hz) {\n  static int son = 0;\n  if (hz == son) return;\n  son = hz;\n  if (hz > 0) tone(${p}, hz);\n  else noTone(${p});\n}`);
      for (const { d, r, on } of order) {
        if (d.fx === "siren") S2.push(`if (${on}) return simdi % 600 < 300 ? 1950 : 1350;   // iki tonlu siren`); else if (d.fx === "alarm") S2.push(`if (${on}) return simdi % 500 < 250 ? 2200 : 0;   // kesik alarm`);
        else if (d.fx === "bell") S2.push(`if (${on}) {   // ding dong\n  unsigned long t = simdi - ${r.son};\n  return t < 380 ? 988 : t < 950 ? 784 : 0;\n}`); else if (d.fx === "melody") { fn("melodi", "// Kısa ezgi: { frekans, süre }\nconst int NOTALAR[] = { 523, 659, 784, 1047, 0, 784, 1047 };\nconst int VURUSLAR[] = { 140, 140, 140, 260, 60, 140, 420 };\nint melodi(unsigned long t) {\n  for (int i = 0; i < 7; i++) {\n    if (t < (unsigned long)VURUSLAR[i]) return NOTALAR[i];\n    t -= VURUSLAR[i];\n  }\n  return 0;\n}"); S2.push(`if (${on}) return melodi(simdi - ${r.son});`); }
        else S2.push(`if (${on} && simdi - ${r.son} < 120) return 1760;   // kısa bip`);
      }
      if (rate) { const x = V[rate.in]; g.state.push(["unsigned long bipSon = 0;"]); S2.push(`if (${x.v} < ${Math.round(rate.hi)}) {   // yaklaştıkça sıklaşan bip\n  if (${x.v} < ${Math.round(rate.lo)}) return 1975;\n  unsigned long ara = map(${x.v}, ${Math.round(rate.lo)}, ${Math.round(rate.hi)}, 110, 900);\n  if (simdi - bipSon >= ara) bipSon = simdi;\n  return simdi - bipSon < 70 ? 1975 : 0;\n}`); }
      fn("sesSec", `// Şu an çalınacak frekans (0: sessiz)\nint sesSec(unsigned long simdi) {\n${S2.join("\n").split("\n").map((l) => "  " + l).join("\n")}\n  return 0;\n}`); g.uygula.push("tonVer(sesSec(simdi));"); g.setup.push(`pinMode(${p}, OUTPUT);`);
      emit.push(() => { comp(id, "wokwi-buzzer", "Pasif buzzer", null, "“pasif” olanı alın; aktif buzzer tek ton çıkarır"); wire(ep(p), `${id}:2`, "purple"); gnd(`${id}:1`); g.steps.push({ t: "Buzzer'ı bağlayın", d: `Artı (uzun) bacak ${no(p)}, öbür bacak GND.` }); }); g.trouble.push({ p: "Buzzer tek ton çalıyor ya da çok kısık", s: "Aktif buzzer almış olabilirsiniz; pasif olanı takın. Üstündeki koruma etiketini sökün." });
    } else if (o.k === "relay") {
      const p = pin("ROLE", "dig"), T = set("ROLE_DUSUK", "bool", "false", "modülünüz LOW ile çekiyorsa true yapın", "röle ters çalışıyorsa true yapın"); g.setup.push(`digitalWrite(${p}, ${T} ? HIGH : LOW);`, `pinMode(${p}, OUTPUT);`); g.uygula.push(`digitalWrite(${p}, (${any(L)}) != ${T} ? HIGH : LOW);`);
      emit.push(() => { comp(id, "wokwi-relay-module", `Röle modülü 5V${avr ? "" : " (3.3V tetiklemeli)"}`, null, `${role || "yük"} için`); v5(`${id}:VCC`, true); gnd(`${id}:GND`, true); wire(ep(p), `${id}:IN`); g.steps.push({ t: "Röleyi bağlayın", d: `VCC → 5V, GND → GND, IN → ${no(p)}. Önce yük bağlamadan deneyin: kural çalışınca “tık” sesi gelmeli. Açacağınız cihazın yalnız artı kablosunu COM ile NO arasından geçirin.` }); }); g.safety.push("Şebeke gerilimi (220V) öldürür. Prize bağlı bir cihaz yönetecekseniz röle bağlantısını yalnız ehil bir elektrikçi yapsın ya da hazır akıllı priz kullanın; denemeleri 5-12V yükle yapın."); g.trouble.push({ p: "Röle ters çalışıyor", s: "Modülünüz düşük tetiklemelidir; kodda ROLE_DUSUK değerini true yapın." }); g.how.push("Röle, kartın küçük sinyaliyle ayrı bir devreyi açıp kapatan elektrikli anahtardır.");
    } else if (o.k === "servo") {
      const p = pin(nm, avr ? "dig" : "pwm"), a0 = o.off ?? 0, a1 = o.on ?? 90, A = set(`${nm}_KAPALI`, "int", a0, "servo açısı (derece)", `${role || "servo"} kapalı/başlangıç açısı`), Z = set(`${nm}_ACIK`, "int", a1, "servo açısı (derece)", `${role || "servo"} açık açısı`), s = uniq(plain(id).replace(/\W/g, "") + "Servo"), av = uniq(plain(id).replace(/\W/g, "") + "Aci"), f = uniq(plain(id).replace(/\W/g, "") + "Sur"), m = M.find((q) => q.as === "angle");
      if (avr) inc("Servo.h", "Servo"); else inc("ESP32Servo.h", "ESP32Servo"); g.objs.push(`Servo ${s};`); g.state.push([`int ${av} = ${A};`, "servonun şimdiki açısı"]); g.setup.push(`${s}.attach(${p}${avr ? "" : ", 500, 2400"});`, `${s}.write(${A});`); const wave = L.filter((x) => x.d.fx === "wave"), kalan = L.filter((x) => x.d.fx !== "wave"), son = `(${any(kalan)}) ? ${Z} : ${A}`, hedef = wave.length ? `(${any(wave)}) ? (simdi / 450 % 2 ? ${Z} : ${A}) : ${kalan.length ? son : A}` : son;
      fn(f, `// ${cap(role || "servo")} hedefe yumuşak gider (ani hareket akımı artırır)\nvoid ${f}(int hedef, unsigned long simdi) {\n  static unsigned long son = 0;\n  if (${av} == hedef || simdi - son < 12) return;\n  son = simdi;\n  int adim = hedef > ${av} ? min(3, hedef - ${av}) : -min(3, ${av} - hedef);\n  ${av} += adim;\n  ${s}.write(${av});\n}`); g.uygula.push(m ? `${f}(constrain(map(${V[m.in].v}, ${Math.round(m.lo)}, ${Math.round(m.hi)}, ${m.rev ? Z : A}, ${m.rev ? A : Z}), min(${A}, ${Z}), max(${A}, ${Z})), simdi);` : `${f}(${hedef}, simdi);`);
      emit.push(() => { comp(id, "wokwi-servo", `SG90 servo motor (${role || "kol"})`); v5(`${id}:V+`, true); gnd(`${id}:GND`, true); wire(ep(p), `${id}:PWM`, "orange"); g.steps.push({ t: `Servoyu bağlayın (${role || "kol"})`, d: `Kırmızı → 5V, kahverengi → GND, turuncu → ${no(p)}. Kodu yükleyip servo durunca kolunu kapalı konuma göre takın; elle zorlamayın.` }); }); g.trouble.push({ p: "Servo titriyor ya da kart yeniden başlıyor", s: "Servo ani akım çeker; bilgisayarın USB'si yetmeyebilir. En az 2A'lik bir USB adaptör kullanın." }, { p: `${cap(role || "kol")} ters yöne dönüyor`, s: `${A} ile ${Z} değerlerini yer değiştirin.` }); g.how.push("Servo, kendisine söylenen açıya gidip orada duran bir motordur.");
    } else if (o.k === "fan" || o.k === "pump" || o.k === "mist" || o.k === "vib" || o.k === "lock") {
      const sp = M.find((m) => m.as === "speed"), p = pin({ fan: "FAN", pump: "POMPA", mist: "BUHAR", vib: "TITRESIM", lock: "KILIT" }[o.k], sp ? "pwm" : "dig"); g.setup.push(`pinMode(${p}, OUTPUT);`); g.uygula.push(sp ? `analogWrite(${p}, ${any(L)} ? ${scale(sp, sp.rev ? 255 : 110, sp.rev ? 110 : 255)} : 0);` : `digitalWrite(${p}, ${L.map((x) => (x.d.fx === "blink" ? `(${x.on} && simdi % 700 < 350)` : x.on)).join(" || ") || "LOW"});`);
      emit.push(() => {
        if (o.k === "vib") { comp(id, "vibration-module", "Titreşim motoru modülü"); v5(`${id}:VCC`); gnd(`${id}:GND`); wire(ep(p), `${id}:IN`); g.steps.push({ t: "Titreşim motorunu bağlayın", d: `VCC → 5V, GND → GND, IN → ${no(p)}. Gövdeye yapıştırın, serbest kalırsa sesi çok çıkar.` }); return; }
        const T = { fan: ["fan-5v", "Fan 5V 30x30 mm", "Fanı"], pump: ["pump-5v", "Mini dalgıç pompa 5V + 6 mm hortum", "Pompayı"], mist: ["mist-module", "Ultrasonik buhar modülü 5V + 20 mm disk", "Buhar modülünü"], lock: ["solenoid-lock", "Solenoid kilit 12V", "Kilidi"] }[o.k]; comp(id, T[0], T[1]); const m = o.k === "lock" ? drive(id, p, id, "kilit", "guc12:+", "guc12:-") : drive(id, p, id, { fan: "fan", pump: "pompa", mist: "buhar" }[o.k]); if (o.k === "pump" || o.k === "lock") diode(id, id);
        g.steps.push({ t: `${T[2]} bağlayın`, d: `MOSFET modülü: VIN+ ${o.k === "lock" ? "12V" : "5V"}, VIN- GND, PWM ucu ${no(p)}. ${{ fan: "Fanın kırmızı ve siyah kabloları OUT+ ve OUT- uçlarına.", pump: "Pompanın iki kablosu OUT uçlarına, araya ters diyot (çizgili uç OUT+). Pompayı susuz çalıştırmayın, hemen bozulur.", mist: "Buhar modülünün beslemesi OUT uçlarına. Fitili ıslatıp diske değdirin; susuz çalıştırmayın.", lock: "Kilidin iki kablosu OUT uçlarına, araya ters diyot (çizgili uç OUT+). Kilit ısınır; kodda en çok birkaç saniye açık kalır." }[o.k]}` });
      });
      if (o.k === "pump") { g.safety.push("Su ile elektroniği ayırın: kart ve kaynak su haznesinden yüksekte dursun, hortum bağlantılarını denemeden bırakmayın."); g.trouble.push({ p: "Pompa çalışıyor ama su gelmiyor", s: "Pompa suyun içinde mi, hortum bükülmüş mü bakın. İlk çalışmada hortumu suyla doldurun." }); g.how.push("Pompa kartın veremeyeceği kadar akım çeker; MOSFET modülü onu kaynaktan açıp kapatır."); }
      if (o.k === "fan") g.how.push("Fanın akımını MOSFET modülü anahtarlar, kart yalnız sinyal verir."); if (o.k === "mist") { g.safety.push("Hazneye yalnız temiz su koyun; parfüm, kolonya, alkol gibi yanıcı sıvı koymayın."); g.how.push("Ultrasonik disk suyu saniyede yaklaşık 110 bin kez titreştirip ince buhara çevirir."); } if (o.k === "lock") g.how.push("Solenoid kilidin dili akım verilince içeri çekilir, akım kesilince yayla geri çıkar.");
    }
  }

  // ---------- ekran
  const scr = P.out.find((o) => o.k === "lcd" || o.k === "oled" || o.k === "seg"), shows = (P.show || []).map((s) => V[s]).filter((x) => x && !x.D.ev), main = R.find((r) => r.do.some((d) => !["lcd", "oled", "seg"].includes(P.out.find((o) => o.id === d.out)?.k))) || R[0], al = R.filter((r) => r.do.some((d) => /siren|alarm/.test(d.fx || "")));
  const SHORT = { distance: "MESAFE", temp: "ISI", hum: "NEM", wtemp: "SU ISI", light: "ISIK", soil: "TOPRAK", gas: "GAZ", sound: "SES", pot: "AYAR", quake: "SARSINTI", tilt: "EGIM", water: "SU", weight: "AGIRLIK", motion: "HAREKET", door: "KAPI", flame: "ALEV" };
  const val = (x) => (x.D.bool ? `String(${x.v} ? "VAR" : "YOK")` : x.nan ? `(isnan(${x.v}) ? String("--") : String(${x.v}, ${x.D.dec || 0}))` : `String(${x.v}, ${x.D.dec || 0})`), unitOf = (x) => (x.D.bool ? "" : x.D.unit === "C" ? " C" : x.D.unit === "cm" ? " cm" : x.D.unit);
  if (scr) {
    const st = main ? `(${main.on} ? "${upper(main.show?.[0] || main.say?.[0] || "CALISIYOR")}" : "${upper(main.show?.[1] || main.say?.[1] || "BEKLIYOR")}")` : `"HAZIR"`, z = uniq("ekranSon"), kart = P.in.find((x) => x.k === "keypad") ? `(girilen.length() ? "SIFRE: " + yildiz(girilen.length()) : String${st})` : `String${st}`; g.state.push([`unsigned long ${z} = 0;`]); if (P.in.some((x) => x.k === "keypad")) fn("yildiz", "// Girilen rakamlar yerine yıldız\nString yildiz(int n) {\n  String s = \"\";\n  for (int i = 0; i < n; i++) s += \"*\";\n  return s;\n}");
    if (scr.k === "lcd") {
      inc("Wire.h"); inc("LiquidCrystal_I2C.h", "LiquidCrystal I2C"); const AD = set("LCD_ADRES", "int", "0x27", "ekran boşsa 0x3F deneyin", "ekran boş kalırsa 0x3F yapın"); g.objs.push(`LiquidCrystal_I2C lcd(${AD}, 16, 2);`); g.setup.push("lcd.init();", "lcd.backlight();", `satir(0, "${upper(P.name).slice(0, 16)}");`, `satir(1, "HAZIRLANIYOR");`);
      if (P.clock && hasIn("clock")) fn("ikili", "// 7 → 07\nString ikili(int n) { return (n < 10 ? \"0\" : \"\") + String(n); }");
      fn("satir", "// Satırı 16 karaktere tamamlar: ekran silinmeden yenilenir, titremez\nvoid satir(int y, String s) {\n  while (s.length() < 16) s += \" \";\n  lcd.setCursor(0, y);\n  lcd.print(s.substring(0, 16));\n}");
      const s2 = shows.slice(0, 2), l0 = P.clock && hasIn("clock") ? `"SAAT " + ikili(saatSimdi) + ":" + ikili(dakikaSimdi)${s2[0] ? ` + " ${SHORT[s2[0].i.k].slice(0, 3)}:" + ${val(s2[0])}` : ""}` : !s2.length ? `"${upper(P.name).slice(0, 16)}"` : s2.length === 1 ? `"${SHORT[s2[0].i.k]}: " + ${val(s2[0])} + "${unitOf(s2[0])}"` : `"${SHORT[s2[0].i.k].slice(0, 4)}:" + ${val(s2[0])} + "${unitOf(s2[0]).replace(" ", "")} ${SHORT[s2[1].i.k].slice(0, 4)}:" + ${val(s2[1])} + "${unitOf(s2[1]).replace(" ", "")}"`, l1 = shows.length > 2 ? `"${SHORT[shows[2].i.k].slice(0, 4)}:" + ${val(shows[2])} + "${unitOf(shows[2]).replace(" ", "")} " + ${kart}` : main || !shows.length ? kart : `"${upper(P.name).slice(0, 16)}"`;
      fn("ekranYaz", `// Ekranı saniyede dört kez tazeler\nvoid ekranYaz(unsigned long simdi) {\n  if (simdi - ${z} < 250) return;\n  ${z} = simdi;\n  satir(0, ${l0});\n  satir(1, ${l1});\n}`); g.uygula.push("ekranYaz(simdi);");
      emit.push(() => { comp(scr.id, "wokwi-lcd1602", "16x2 LCD ekran (I2C)"); v5(`${scr.id}:VCC`); gnd(`${scr.id}:GND`); wire(`board:${B.i2c[0]}`, `${scr.id}:SDA`, "blue"); wire(`board:${B.i2c[1]}`, `${scr.id}:SCL`, "yellow"); g.steps.push({ t: "Ekranı bağlayın", d: `VCC → 5V, GND → GND, SDA → ${B.i2c[0]}, SCL → ${B.i2c[1]}. Işık var yazı yoksa arkasındaki mavi vidayı yavaşça çevirin.` }); }); g.trouble.push({ p: "LCD ışıklı ama yazı yok", s: "Arkadaki kontrast vidasını çevirin. Yine yoksa kodda LCD_ADRES değerini 0x3F yapın." });
    } else if (scr.k === "oled") {
      inc("Wire.h"); inc("Adafruit_GFX.h", "Adafruit GFX Library"); inc("Adafruit_SSD1306.h", "Adafruit SSD1306"); g.objs.push("Adafruit_SSD1306 ekran(128, 64, &Wire, -1);"); g.setup.push(`if (!ekran.begin(SSD1306_SWITCHCAPVCC, 0x3C)) Serial.println(F("OLED bulunamadi: SDA ve SCL kablolarina bakin"));`);
      const a = shows[0], rest = shows.slice(1, 4), D = [`ekran.clearDisplay();`, `ekran.setTextColor(SSD1306_WHITE);`, `ekran.setTextSize(1);`, `ekran.setCursor(0, 0);`, `ekran.print(F("${upper(P.name).slice(0, 21)}"));`, `ekran.drawLine(0, 10, 127, 10, SSD1306_WHITE);`]; if (a) D.push(`ekran.setTextSize(3);`, `ekran.setCursor(0, 17);`, `ekran.print(${val(a)});`, `ekran.setTextSize(1);`, `ekran.print(F(" ${(unitOf(a).trim() || SHORT[a.i.k]).slice(0, 7)}"));`); else D.push("ekran.setTextSize(2);", "ekran.setCursor(0, 22);", `ekran.print(${kart});`); if (rest.length) D.push("ekran.setTextSize(1);", "ekran.setCursor(0, 44);", ...rest.map((x, j) => `ekran.print("${j ? "  " : ""}${SHORT[x.i.k].slice(0, 5)} " + ${val(x)} + "${unitOf(x).replace(" ", "")}");`)); if (a && main) D.push("ekran.setTextSize(1);", "ekran.setCursor(0, 56);", `ekran.print(${kart});`); D.push("ekran.display();");
      fn("ekranYaz", `// Ekranı saniyede dört kez baştan çizer\nvoid ekranYaz(unsigned long simdi) {\n  if (simdi - ${z} < 250) return;\n  ${z} = simdi;\n${D.map((l) => "  " + l).join("\n")}\n}`); g.uygula.push("ekranYaz(simdi);");
      emit.push(() => { comp(scr.id, "board-ssd1306", "0.96\" OLED ekran (SSD1306, I2C)"); low(`${scr.id}:VCC`); gnd(`${scr.id}:GND`); wire(`board:${B.i2c[0]}`, `${scr.id}:SDA`, "blue"); wire(`board:${B.i2c[1]}`, `${scr.id}:SCL`, "yellow"); g.steps.push({ t: "Ekranı bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, SDA → ${B.i2c[0]}, SCL → ${B.i2c[1]}. Kod yüklenince proje adı görünmeli.` }); }); g.trouble.push({ p: "OLED boş", s: `SDA ${B.i2c[0]}, SCL ${B.i2c[1]} olmalı; bazı ekranların adresi 0x3D'dir.` });
    } else {
      const a = shows[0], c = pin("GOSTERGE_CLK", "dig"), d = pin("GOSTERGE_DIO", "dig"); inc("TM1637Display.h", "TM1637"); g.objs.push(`TM1637Display gosterge(${c}, ${d});`); g.setup.push("gosterge.setBrightness(5);"); if (a) { fn("ekranYaz", `// Göstergeyi saniyede dört kez tazeler\nvoid ekranYaz(unsigned long simdi) {\n  if (simdi - ${z} < 250) return;\n  ${z} = simdi;\n  gosterge.showNumberDec(${a.nan ? `isnan(${a.v}) ? 0 : (int)${a.v}` : `(int)${a.v}`});\n}`); g.uygula.push("ekranYaz(simdi);"); }
      emit.push(() => { comp(scr.id, "wokwi-tm1637-7segment", "TM1637 4 haneli gösterge"); low(`${scr.id}:VCC`); gnd(`${scr.id}:GND`); wire(ep(c), `${scr.id}:CLK`); wire(ep(d), `${scr.id}:DIO`); g.steps.push({ t: "Göstergeyi bağlayın", d: `VCC → ${avr ? "5V" : "3V3"}, GND → GND, CLK → ${no(c)}, DIO → ${no(d)}.` }); });
    }
  }

  // ---------- telefon sayfası (ESP32)
  const slug = plain(P.name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "jarvis";
  if (web) {
    inc("WiFi.h"); inc("WebServer.h"); inc("ESPmDNS.h"); const ag = set("AG_ADI", "char*", `"JARVIS-${upper(P.name).replace(/[^A-Z0-9]+/g, "-").replace(/-$/, "").slice(0, 20)}"`, "telefonda görünecek Wi-Fi adı", "cihazın kendi Wi-Fi adı"), sf = set("AG_SIFRE", "char*", "\"jarvis1234\"", "en az 8 karakter; değiştirin", "cihazın Wi-Fi şifresi (değiştirin)"), ev = set("EV_AGI", "char*", "\"\"", "doldurursanız ev ağına da bağlanır", `ev Wi-Fi adınız; doldurursanız http://${slug}.local ile açılır`), es = set("EV_SIFRE", "char*", "\"\"", "ev ağının şifresi");
    g.objs.push("WebServer sunucu(80);"); g.state.push([`int elle[${R.length}] = { ${R.map(() => "-1").join(", ")} };`, "telefon: -1 otomatik, 0 kapalı, 1 açık"]); const J = [...shows.map((x) => `j += "\\"${x.v}\\":" + ${x.D.bool ? `String(${x.v} ? 1 : 0)` : x.nan ? `(isnan(${x.v}) ? String("null") : String(${x.v}, 1))` : `String(${x.v}, 1)`} + ",";`), ...R.map((r) => `j += "\\"k${r.k}\\":" + String(${r.on} ? 1 : 0) + ",\\"e${r.k}\\":" + String(elle[${r.k}]) + ",";`)];
    fn("sayfa", `// Telefonda açılan sayfa\nconst char SAYFA[] PROGMEM = R"HTML(${page(P, R, shows)})HTML";\nvoid sayfaVer() { sunucu.send_P(200, "text/html; charset=utf-8", SAYFA); }\nvoid durumVer() {\n  String j = "{";\n${J.map((l) => "  " + l).join("\n")}\n  j += "\\"ok\\":1}";\n  sunucu.send(200, "application/json", j);\n}\nvoid komutAl() {   // /ac?k=0&v=1  (v: 1 aç, 0 kapat, -1 otomatik)\n  int k = sunucu.arg("k").toInt(), v = sunucu.arg("v").toInt();\n  if (k >= 0 && k < ${R.length}) elle[k] = v;\n  durumVer();\n}`);
    g.setup.push(`if (strlen(${ev}) > 0) {   // ev ağı\n  WiFi.begin(${ev}, ${es});\n  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) delay(250);\n}`, `if (WiFi.status() == WL_CONNECTED) {\n  Serial.print(F("ADRES http://"));\n  Serial.println(WiFi.localIP());\n} else {   // kendi ağını kurar\n  WiFi.softAP(${ag}, ${sf});\n  Serial.print(F("ADRES http://"));\n  Serial.println(WiFi.softAPIP());\n}`, `MDNS.begin("${slug}");`, "sunucu.on(\"/\", sayfaVer);", "sunucu.on(\"/durum\", durumVer);", "sunucu.on(\"/ac\", komutAl);", "sunucu.begin();"); g.loop = ["sunucu.handleClient();"];
    g.steps.push({ late: 1, t: "Telefondan bağlanın", d: `Telefonun Wi-Fi listesinden “JARVIS-…” ağını seçin (şifre jarvis1234), tarayıcıda 192.168.4.1 adresini açın. “İnternet yok” uyarısında bağlı kalmayı seçin.` }); g.trouble.push({ p: "Telefonda sayfa açılmıyor", s: "Telefon internetsiz ağdan kendiliğinden ayrılabilir; mobil veriyi kapatıp yeniden bağlanın, adresin başına http:// yazın." }); g.safety.push("AG_SIFRE'yi değiştirin; şifreyi bilen herkes cihazı yönetebilir."); g.how.push("ESP32 kendi Wi-Fi ağını kurar ve telefona küçük bir kumanda sayfası gönderir.");
  }

  if (!allocate()) return null;   // pin yetmedi: çağıran daha büyük kart dener
  for (const f of emit) f();

  // ---------- kod
  const line = ([c, n]) => (n ? `${c}${" ".repeat(Math.max(1, 40 - c.length))}// ${n}` : c), ind = (l, n = 2) => String(typeof l === "function" ? l() : l).split("\n").map((x) => (x ? " ".repeat(n) + x : x)).join("\n"), txts = [...R.map((r) => ruleText(P, r)), ...P.maps.map((m) => mapText(P, m)), showText(P)].filter(Boolean), desc = P.about || txts.slice(0, 5).map((t) => cap(t) + ".").join(" ");
  const pinLines = [...(g.fixed || []).map(([n, p, t]) => [`const int ${n} = ${p};`, t]), ...need.map((q) => [`const int ${q.n} = ${no(q.n)};`, q.note])];
  const logs = g.log.slice(0, 5).map(([v, d], j) => `Serial.print(F("${j ? " " : ""}${v}:"));\nSerial.print(${v}, ${d});`);
  const code = [
    `/*\n  ${upper(P.name)}\n${wrap(plainKeep(desc)).map((l) => "  " + l).join("\n")}\n\n  Kart: ${B.name}. Bu dosyayı Jarvis kurdu; ayarlar aşağıda, tek yerdedir.\n*/`,
    [...(g.pre || []), ...g.inc].join("\n"), `// ---------- Pinler (devre şemasıyla aynı) ----------\n${pinLines.map(line).join("\n")}`, g.sets.length ? `// ---------- Ayarlar (buradan değiştirin) ----------\n${g.sets.map(line).join("\n")}` : "", g.objs.length ? g.objs.map((o) => (typeof o === "function" ? o() : o)).join("\n") : "", `// ---------- Durum ----------\n${g.state.map(line).join("\n")}`, ...g.fns.values(),
    `// ---------- 1) Algılayıcıları oku ----------\nvoid olc(unsigned long simdi) {\n${g.olc.map((l) => ind(l)).join("\n") || "  (void)simdi;"}\n${(g.flags || []).map((l) => ind(l)).join("\n")}\n}`, g.karar.length ? `// ---------- 2) Ne yapılacağına karar ver ----------\nvoid karar(unsigned long simdi) {\n${g.karar.map((l) => ind(l)).join("\n\n")}\n}` : "", `// ---------- 3) Çıkışlara uygula ----------\nvoid uygula(unsigned long simdi) {\n${g.uygula.map((l) => ind(l)).join("\n") || "  (void)simdi;"}\n}`,
    logs.length ? `// ---------- 4) Seri ekrana ölçümleri yaz (saniyede bir) ----------\nvoid bildir(unsigned long simdi) {\n  static unsigned long son = 0;\n  if (simdi - son < 1000) return;\n  son = simdi;\n${logs.map((l) => ind(l)).join("\n")}\n  Serial.println();\n}` : "",
    `void setup() {\n  Serial.begin(${avr ? 9600 : 115200});\n${g.setup.map((l) => ind(l)).join("\n")}\n  Serial.println(F("HAZIR"));\n}`, `void loop() {\n  unsigned long simdi = millis();\n${(g.loop || []).map((l) => ind(l)).join("\n")}${g.loop ? "\n" : ""}  olc(simdi);${g.karar.length ? "\n  karar(simdi);" : ""}\n  uygula(simdi);${logs.length ? "\n  bildir(simdi);" : ""}\n}`,
  ].filter(Boolean).join("\n\n").replace(/\n{3,}/g, "\n\n").replace(/\n\n}/g, "\n}") + "\n";

  // ---------- deneme senaryosu: her kural sırayla tetiklenir, seri ekranda sözü beklenir
  const sim = scenario(P, R, V);
  // ---------- anlatım
  const dene = [...R.map((r) => testOf(P, r, V)), ...P.maps.map((m) => mapTest(P, m)), showTest(P)].filter(Boolean), late = g.steps.filter((s) => s.late).map(({ late: _l, ...s }) => s), steps = [...g.steps.filter((s) => !s.late), { t: "Kodu yükleyin", d: `Kartı bilgisayara takıp “${P.name} kodunu karta yükle” deyin. Seri ekranda (${avr ? 9600 : 115200}) HAZIR yazmalı.` }, ...late, { t: "Deneyin", d: cap(dene[0] || "seri ekrandaki ölçümleri izleyin.") }, { t: "Gövdeyi basıp yerleştirin", d: "stl klasöründeki parçaları PLA ya da PETG ile basın (0,2 mm katman, %20 dolgu). Kartı tabandaki ayaklara, parçaları kendi yuvalarına oturtun; kabloları gövdeye sabitleyin." }];
  const tests = dedupe(dene, (x) => x).slice(0, 6).map(cap); if (tests.length < 2) tests.push("Kartın USB'sini çıkarıp takın: cihaz kendiliğinden yeniden çalışmaya başlamalı."); const trouble = dedupe(g.trouble, (t) => t.p).slice(0, 7); for (const t of [{ p: "Hiçbir şey olmuyor", s: "Seri ekranda HAZIR yazıyor mu bakın. Yazmıyorsa kod yüklenmemiştir; yazıyorsa GND hatlarının ortak olduğunu kontrol edin." }, { p: "Kod karta yüklenmiyor", s: "USB kablosu yalnız şarj kablosu olabilir, veri taşıyan bir kabloyla deneyin. Doğru kart ve kapı seçili mi bakın." }]) if (trouble.length < 2) trouble.push(t);
  g.safety.push("Kabloları takıp sökerken beslemeyi çıkarın."); const say1 = P.say || sayOf(P, txts), libs = [...g.libs];
  return { name: P.name, board: key, say: say1, description: desc, how: P.how || dedupe(g.how, (x) => x).slice(0, 4).join(" ") || "Kart saniyede binlerce kez düğmelere ve algılayıcılara bakar, kurala uyunca çıkışı açar.", components: g.comps, connections: g.wires, libraries: libs, bom_extra: [...g.bom, { part: "Breadboard (830 delik)", qty: 1, note: "" }, { part: "Jumper kablo seti", qty: 1, note: "" }], steps, tests, trouble, safety: dedupe(g.safety, (x) => x).slice(0, 6), tune: g.tune.slice(0, 10), sim, code, plan: P, ...(web ? { device: { host: `${slug}.local`, state: "/durum", set: "/ac" } } : {}) };
}
const dedupe = (l, k) => { const s = new Set(); return l.filter((x) => { const y = k(x); if (s.has(y)) return false; s.add(y); return true; }); };
const plainKeep = (t) => String(t).replace(/\*\//g, "");
function wrap(t, n = 84) { const o = [""]; for (const w of String(t).split(/\s+/)) { if (o.at(-1).length + w.length + 1 > n) o.push(w); else o[o.length - 1] += (o.at(-1) ? " " : "") + w; } return o; }

/** Jarvis'in söyleyeceği kısa söz (en çok ~240 harf). */
function sayOf(P, txts) {
  if (!txts.length) return `${P.name} hazır.`;
  let s = `${P.name} hazır`, n = 0; for (const t of txts) { const add = n ? `. ${cap(t)}` : `: ${t}`; if ((s + add).length > 235 || n >= 3) break; s += add; n++; }
  return s + ".";
}
/** Kural → kullanıcının yapacağı deneme. */
function testOf(P, r, V) {
  if (!r) return ""; const x = r.if.map((c) => ({ c, i: P.in.find((q) => q.id === c.in) })).filter((q) => q.i), act = join(actText(P, r)); if (!act) return "";
  const D = { distance: (c) => `elinizi sensöre ${c.op === "<" ? `${Math.max(3, Math.round(c.v * 0.6))} santime kadar yaklaştırın` : "yaklaştırıp geri çekin"}`, motion: (c) => (c.not ? "sensörün önünde kıpırdamadan bekleyin" : "sensörün önünden geçin"), temp: (c) => (c.op === ">" ? "sensörü saç kurutma makinesiyle uzaktan ısıtın" : "sensörün yanına buzlu bir bardak tutun"), hum: (c) => (c.op === ">" ? "sensöre nefes verin" : "sensörü kuru havada bekletin"), wtemp: () => "metal ucu ılık ya da soğuk suya batırın", light: (c) => (c.op === "<" ? "ışık sensörünü elinizle kapatın" : "sensöre telefonun fenerini tutun"), soil: (c) => (c.op === "<" ? "sensörü topraktan çıkarıp kurulayın" : "sensörü ıslak toprağa batırın"), gas: () => "sensöre yakmadan, 1 saniye çakmak gazı verin",
    flame: () => "30 santim uzaktan çakmak gösterin", sound: () => "mikrofona yakın müzik çalın", clap: (_c, i) => `${i.n || 2} kez alkışlayın`, touch: () => "dokunmatik yüzeye dokunun", button: () => "düğmeye basın", pot: () => "ayar düğmesini çevirin", quake: () => "masayı sallayın", tilt: () => "cihazı yana yatırın", door: (_c, i) => `mıknatısı uzaklaştırıp ${ekle(i.who || "kapı", "i")} açın`, water: () => "sensöre ıslak bez değdirin", ir: () => "kumandada bir tuşa basın", keypad: (_c, i) => `${i.code || "1234"} yazıp # tuşuna basın`, card: () => "kaydettiğiniz kartı okutun", weight: () => "kefeye bir şey koyun", clock: () => "kodda SAAT ve DAKIKA değerini bir dakika sonrasına ayarlayıp yükleyin", every: () => "süreyi bekleyin", phone: () => "telefondaki sayfada AÇ düğmesine basın" };
  if (r.mode === "always") return `beslemeyi takın: ${act}.`;
  const how = [...new Set(x.map(({ c, i }) => D[i.k]?.(c, i)).filter(Boolean))].slice(0, 2).join(", "); return how ? `${how}: ${act}.` : "";
}

/** Sürekli bağın denemesi. */
function mapTest(P, m) { const i = P.in.find((x) => x.id === m.in) || {}, how = { distance: i.who === "su" ? "depoya su ekleyin" : "elinizi sensöre yavaşça yaklaştırın", temp: "sensörü saç kurutma makinesiyle uzaktan ısıtın", sound: "müzik açın", pot: "ayar düğmesini çevirin", light: "ışık sensörünü elinizle yavaşça kapatın", hum: "sensöre nefes verin" }[i.k]; return how ? `${how}: ${mapText(P, m).replace(/^.*?(?:dıkça|dikçe|dukça|dükçe|tıkça|tikçe|tukça|tükçe) /, "")}.` : ""; }
/** Ekran denemesi. */
function showTest(P) { const T = { hum: "sensöre nefes verin: ekrandaki nem yükselmeli.", temp: "sensörü avucunuza alın: ekrandaki sıcaklık yavaşça artmalı.", distance: "elinizi sensöre yaklaştırıp uzaklaştırın: ekrandaki sayı değişmeli.", weight: "bildiğiniz bir ağırlığı koyun: ekranda gramı yazmalı.", soil: "sensörü ıslak beze değdirin: ekrandaki nem artmalı.", light: "sensörü elinizle kapatın: ekrandaki ışık düzeyi düşmeli.", wtemp: "metal ucu ılık suya batırın: ekrandaki derece artmalı.", gas: "sensörü 5 dakika ısıtın: ekrandaki gaz düzeyi durulmalı." }; for (const id of P.show || []) { const t = T[P.in.find((x) => x.id === id)?.k]; if (t) return t; } return ""; }

/** Kuralları tek tek tetikleyen simülasyon girdileri ve beklenen seri yazılar. */
function scenario(P, R, V) {
  const inputs = [], expect = [], X = Object.fromEntries(P.in.map((i) => [i.id, V[i.id]])), conds = R.flatMap((r) => [...r.if, ...(r.reset ? [r.reset] : [])]).filter((c) => c.in && X[c.in]);
  // eşiklerin hiçbirinin tutmadığı durağan değer
  const calm = (id) => { const x = X[id], D = x.D, cs = conds.filter((c) => c.in === id && c.v != null), lo = Math.max(-1e9, ...cs.filter((c) => c.op === "<").map((c) => c.v + (c.off || D.pay) * 1.6)), hi = Math.min(1e9, ...cs.filter((c) => c.op === ">").map((c) => c.v - (c.off || D.pay) * 1.6)); const mid = { distance: 120, temp: 23, hum: 48, wtemp: 25, light: 55, soil: 60, gas: 15, pot: 50, tilt: 2, water: 0, weight: 0 }[x.i.k] ?? 0; if (lo > hi) return (lo + hi) / 2; return Math.min(D.max, Math.max(D.min, mid < lo ? lo + D.pay * 2 : mid > hi ? Math.max(D.min, hi - D.pay * 2) : mid)); };
  const hit = (c) => { const D = X[c.in].D, far = Math.max(D.pay * 3, Math.abs(c.v) * 0.35); return Math.min(D.max, Math.max(D.min, c.op === "<" ? Math.max(D.min, c.v - far) : c.v + far)); };
  const setLevel = (t, c, on) => { const x = X[c.in], D = x.D; if (D.bool) return [{ at: t, ...x.sim(on ? (c.not ? 0 : 1) : c.not ? 1 : 0) }]; if (c.level && x.sim) return [{ at: t, ...x.sim(on ? 1 : 0) }]; if (x.fire && !x.sim) return on ? x.fire(t, hit(c)) : []; return [{ at: t, ...x.sim(on ? hit(c) : calm(c.in)) }]; };
  for (const i of P.in) { const x = X[i.id]; if (x.idle) inputs.push(...x.idle().map((e) => ({ at: 0, ...e }))); else if (x.sim) inputs.push({ at: 0, ...x.sim(x.D.bool ? (conds.some((c) => c.in === i.id && c.not) && !conds.some((c) => c.in === i.id && !c.not) ? 1 : 0) : calm(i.id)) }); }
  let t = P.in.some((i) => ["temp", "hum", "wtemp"].includes(i.k)) ? 1300 : 900;
  const isEv = (c) => !c.rule && X[c.in]?.D.ev && !c.level, live = (c) => (c.rule ? R.find((q) => q.id === c.rule)?.start : true);
  for (const r of R) {
    if (t > 26000) break; if (r.mode === "always" || r.mode === "cycle") { expect.push(r.say?.[0] || `${upper(r.base)} ACIK`); t += 400; continue; }
    const cs = (r.any ? r.if.slice(0, 1) : r.if).filter((c) => !c.rule); if (!cs.length || r.if.some((c) => c.rule && !c.not && !live(c))) continue;
    const auto = cs.find((c) => X[c.in]?.auto); if (auto) { if (X[auto.in].auto < 12000) { t = Math.max(t, X[auto.in].auto + 400); expect.push(r.say?.[0] || `${upper(r.base)} ACIK`); } continue; }
    const lv = cs.filter((c) => !isEv(c)), ev = cs.filter(isEv), wait = Math.max(200, ...lv.map((c) => (X[c.in].settle || X[c.in].lag || 400) + (c.for ? c.for + 300 : 0))); if (wait > 20000) continue;
    for (const c of lv) inputs.push(...setLevel(t, c, true)); let u = t + (lv.length ? wait : 0); for (const c of ev) { inputs.push(...X[c.in].fire(u, 0, r.k)); u += X[c.in].lag || 300; }
    expect.push(r.say?.[0] || `${upper(r.base)} ACIK`); u += 700; for (const c of lv) inputs.push(...setLevel(u, c, false)); if (lv.length) u += Math.max(...lv.map((c) => X[c.in].settle || 300));
    if (r.mode === "latch" && r.reset && isEv(r.reset)) { inputs.push(...X[r.reset.in].fire(u, 0, r.k)); u += 500; expect.push(r.say?.[1] || `${upper(r.base)} KAPALI`); }
    else if (r.mode === "toggle" && ev.length) { u += 300; inputs.push(...X[ev[0].in].fire(u, 0, r.k)); if (X[ev[0].in].release) { inputs.splice(-1); inputs.push(...X[ev[0].in].release(u, r.k)); } u += (X[ev[0].in].lag || 300) + 200; expect.push(r.say?.[1] || `${upper(r.base)} KAPALI`); }
    else if (["hold", "pulse"].includes(r.mode) && r.ms <= 6000) { u += r.ms + 500; expect.push(r.say?.[1] || `${upper(r.base)} KAPALI`); } else if (r.mode === "while" && !ev.length) { u += 300; expect.push(r.say?.[1] || `${upper(r.base)} KAPALI`); }
    t = Math.round(u + 400);
  }
  for (const m of P.maps) { const x = X[m.in]; if (!x || t > 24000) continue; const f = (v, w) => (x.sim ? [{ at: w, ...x.sim(v) }] : x.fire(w, v)); inputs.push(...f(m.lo + (m.hi - m.lo) * 0.2, t), ...f(m.lo + (m.hi - m.lo) * 0.8, t + 1200)); t += 2600; }
  return { seconds: Math.max(4, Math.min(30, Math.ceil(t / 1000) + 1)), inputs: inputs.sort((a, b) => a.at - b.at).slice(0, 160), expect: [...new Set(expect)].slice(0, 8) };
}

/** Telefon sayfası: koyu zemin, camgöbeği; her kural için AÇ / KAPAT / OTOMATİK. */
function page(P, R, shows) {
  const ad = (r) => cap(r.t || r.id), L = shows.map((x) => [x.v, x.D.t, x.D.unit === "C" ? "°C" : x.D.unit.trim(), x.D.bool ? 1 : 0]);
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${P.name}</title>
<style>body{margin:0;background:#04090d;color:#d9f6ff;font:16px system-ui;padding:22px;max-width:520px;margin:auto}h1{font-size:20px;letter-spacing:3px;color:#5fd8ff;border-bottom:1px solid #17485c;padding-bottom:12px}
.c{border:1px solid #17485c;background:#08151c;margin:12px 0;padding:14px;border-left:3px solid #1f6f8b}.c.on{border-left-color:#5fd8ff;box-shadow:0 0 22px #0d4a60}.v{font-size:30px;color:#fff}button{background:#0b2530;color:#9fe8ff;border:1px solid #1f6f8b;padding:12px 14px;margin:8px 6px 0 0;font-size:15px}button.s{background:#5fd8ff;color:#04090d}</style>
<h1>${P.name.replace(/</g, "")}</h1><div id="o"></div><div id="k"></div><script>
const O=${JSON.stringify(L)},K=${JSON.stringify(R.filter((r) => actText(P, r).length).map((r) => [r.k, ad(r), EVENTY.has(r.mode) ? 0 : 1]))};
async function al(u){try{ciz(await(await fetch(u||"/durum")).json())}catch(e){}}
function ciz(j){o.innerHTML=O.map(([v,t,b,w])=>'<div class="c">'+t+'<div class="v">'+(j[v]==null?"--":w?(j[v]?"VAR":"YOK"):j[v]+" "+b)+'</div></div>').join("");
k.innerHTML=K.map(([n,t,a])=>'<div class="c '+(j["k"+n]?"on":"")+'">'+t+": "+(j["k"+n]?"AÇIK":"KAPALI")+"<br>"+[[1,"AÇ"],[0,"KAPAT"],[-1,"OTOMATİK"]].slice(0,2+a).map(([v,y])=>'<button class="'+(j["e"+n]==v?"s":"")+'" onclick="al(\\'/ac?k='+n+'&v='+v+'\\')">'+y+"</button>").join("")+"</div>").join("")}
al();setInterval(al,1500);
</script></html>`;
}
