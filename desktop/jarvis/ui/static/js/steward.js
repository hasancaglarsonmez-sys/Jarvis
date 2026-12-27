// Önce kullanıcı: Jarvis'in sorulmadan gözettikleri. Karşılama, günlük brifing ve küçük uyarılar (geç saat, mola, pil,
// yağmur, dolan disk, yarım kalan montaj). Her cümle gerçek ölçümden kurulur; veri yoksa o cümle hiç söylenmez. Yapay zekâ gerekmez.
import { labelText as label, WAKE, whenText } from "./agenda.js";

const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, KEY = "jarvis.steward.v1";
const DAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"], up = (s) => String(s || "").toLocaleUpperCase("tr"), capt = (s) => (s ? s.charAt(0).toLocaleUpperCase("tr") + s.slice(1) : s);
const two = (n) => String(n).padStart(2, "0"), hm = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; }, deg = (n) => (n < 0 ? "eksi " + -n : String(n)) + " derece";
const COUNT = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz", "on"], count = (n) => COUNT[n] ?? String(n), clip = (s, n) => ((s = String(s || "").replace(/\s+/g, " ").trim()).length > n ? s.slice(0, n - 1) + "…" : s);
/** "İzmir" → "İzmir'de", "Muş" → "Muş'ta" */
export const locative = (s) => { s = String(s || "").trim(); const v = s.toLocaleLowerCase("tr").match(/[aeıioöuü](?=[^aeıioöuü]*$)/)?.[0] || "e"; return `${s}'${/[fstkçşhp]$/i.test(s) ? "t" : "d"}${/[aıou]/.test(v) ? "a" : "e"}`; };
export const dayPart = (h) => (h < 5 ? "gece" : h < 12 ? "sabah" : h < 18 ? "gün" : h < 23 ? "akşam" : "gece");
export const span = (ms) => { const m = Math.round(ms / MIN), h = Math.floor(m / 60), r = m % 60; return h ? `${count(h)} saat${r >= 5 ? ` ${r} dakika` : ""}` : `${m} dakika`; };
/** "iki saattir", "40 dakikadır" */
const since = (ms) => { const s = span(ms); return s + (/saat$/.test(s) ? "tir" : "dır"); };
const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " ve " + a.at(-1));
const pick = (f, a) => a[Math.floor(f.now / DAY) % a.length];     // gün boyunca aynı söz, ertesi gün başkası
const hourOf = (f) => new Date(f.now).getHours(), who = (f) => f.address || "efendim";
/** Bugünün (akşamsa yarın öğlene kadarın) hatırlatmaları */
const today = (f) => { const d = new Date(f.now), end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, d.getHours() >= 20 ? 12 : 0).getTime(); return (f.agenda || []).filter((x) => x.at > f.now && x.at < end && x.kind !== "brief"); };

function weatherText(f, full) {
  const w = f.weather; if (!w) return ""; const o = [`${w.place ? locative(w.place) : "Dışarıda"} hava ${deg(w.temp)}${w.desc ? ", " + w.desc : ""}${w.feels != null && Math.abs(w.feels - w.temp) >= 4 ? `; hissedilen ${deg(w.feels)}` : ""}.`];
  if (w.rain) o.push(`Saat ${hm(w.rain.at)} gibi ${w.rain.snow ? "kar" : "yağmur"} bekleniyor, ${w.rain.snow ? "yola çıkacaksanız payınızı bırakın" : "şemsiye yanınızda olsun"}.`);
  else if (w.wet) o.push("Çıkacaksanız şemsiyenizi unutmayın.");
  if (w.hi != null && w.hi >= 33 && hourOf(f) < 16) o.push(`Öğleden sonra ${deg(w.hi)} olacak; suyu eksik etmeyin.`);
  else if (w.lo != null && w.lo <= 0) o.push(`Gece ${deg(w.lo)} görülecek, buzlanmaya dikkat.`);
  if (full && hourOf(f) >= 18 && w.next) o.push(`Yarın ${w.next.desc || "hava"}, en yüksek ${deg(w.next.hi)}.`);
  return o.join(" ");
}
function agendaText(f, full) {
  const a = today(f), late = hourOf(f) >= 20, d0 = new Date(f.now).getDate(), t = (x) => `${new Date(x.at).getDate() !== d0 ? "yarın " : ""}${hm(x.at)} ${label(x.text)}`;
  if (a.length) return a.length === 1 ? `${late ? "Sırada" : "Bugün"} bir hatırlatmanız var: ${t(a[0])}.` : `${late ? "Sırada" : "Bugün"} ${count(a.length)} hatırlatmanız var: ${list([...a.slice(0, 3).map(t), ...(a.length > 3 ? [`${count(a.length - 3)} tane daha`] : [])])}.`;
  if (!full) return ""; const n = (f.agenda || []).find((x) => x.at > f.now && x.kind !== "brief"); return n ? `Bugün kurulu hatırlatmanız yok; sıradaki ${whenText(n.at, f.now, n.repeat)}, ${label(n.text)}.` : "Kurulu bir hatırlatmanız yok.";
}
const missedText = (f) => { const a = (f.missed || []).filter((x) => x.kind !== "brief").slice(-3).map((x) => `${whenText(x.at, f.now)} ${label(x.text)}`); return a.length ? `Saati geçen ${a.length > 1 ? count(a.length) + " hatırlatmanız" : "bir hatırlatmanız"} var: ${list(a)}.` : ""; };
const jobText = (f) => { const d = (f.jobs || []).filter((j) => j.state !== "running").slice(-3), run = (f.jobs || []).filter((j) => j.state === "running"); return [d.length && `Siz yokken ${list(d.map((j) => `“${clip(j.title, 50)}” ${j.state === "done" ? "tamamlandı" : "yapılamadı"}`))}.`, run.length && `“${clip(run[0].title, 50)}” hâlâ sürüyor.`].filter(Boolean).join(" "); };
const projectText = (f) => (f.project ? `${f.project.name} montajında ${f.project.step}. adımda kalmıştınız; “montaja devam et” demeniz yeterli.` : "");
function systemText(f, full) {
  const o = [], b = f.battery; if (b && !b.plugged && b.percent <= 25) o.push(`Pil yüzde ${b.percent}; şarja takmanızı öneririm.`); if (f.disk >= 90) o.push(`Disk yüzde ${Math.round(f.disk)} dolu, bir temizlik iyi olur.`);
  if (full && !o.length) o.push(f.cpu != null ? `İşlemci yüzde ${Math.round(f.cpu)}, bellek yüzde ${Math.round(f.ram)}; sistemler yolunda.` : "Sistemler yolunda."); return o.join(" ");
}
/** Kuru bir dokunuş: günde bir, yalnız karşılamada. */
function witText(f) {
  if (f.wit === "az") return ""; const d = new Date(f.now), h = hourOf(f), busy = today(f).length;
  if (dayPart(h) === "gece") return pick(f, ["Uyku denen o eski alışkanlığı bıraktığınızı varsayıyorum.", "Bu saatte açılan her projeye saygım sonsuz.", "Gece mesaisi için ışıkları kıstım sayın."]);
  if (d.getDay() === 1 && h < 12) return pick(f, ["Pazartesi; kusursuz sistem yoktur.", "Pazartesi olduğunu da ekleyeyim, haber benden olsun."]); if ([0, 6].includes(d.getDay()) && h < 14) return pick(f, ["Takvim bugün dinlenmenizi öneriyor; ben yalnızca iletiyorum.", "Hafta sonu; boş durmayacağınızı ikimiz de biliyoruz."]);
  if (!busy && h < 12) return pick(f, ["Programınız boş; bunu bir arıza saymıyorum.", "Bugün için planınız yoksa birkaç önerim olur.", ""]); return "";
}

/** Uygulama açılınca söylenen. f.first: günün ilk açılışı · f.away: son görüşmeden beri (ms). Söylenecek bir şey yoksa "". */
export function greeting(f) {
  const A = who(f), h = hourOf(f), P = dayPart(h), news = [missedText(f), jobText(f)].filter(Boolean);
  if (f.first) {
    const hello = P === "sabah" ? `Günaydın, ${A}.` : P === "gün" ? `İyi günler, ${A}.` : P === "akşam" ? `İyi akşamlar, ${A}.` : `Hoş geldiniz, ${A}.`;
    return [hello, `Saat ${hm(f.now)}${P === "sabah" ? `, günlerden ${DAYS[new Date(f.now).getDay()]}` : ""}.`, weatherText(f), ...news, agendaText(f), projectText(f), systemText(f), witText(f)].filter(Boolean).join(" ");
  }
  if ((f.away ?? 0) < 3 * HOUR) return news.length ? `${capt(A)}, ${news.join(" ").replace(/^(Saati|Siz)/, (x) => x.toLowerCase())}` : "";
  const next = (f.agenda || []).find((x) => x.at > f.now && x.at - f.now < 3 * HOUR && x.kind !== "brief"), rain = f.weather?.rain && f.weather.rain.at - f.now < 3 * HOUR ? `Saat ${hm(f.weather.rain.at)} gibi ${f.weather.rain.snow ? "kar" : "yağmur"} bekleniyor.` : "";
  const more = [...news, next && `Saat ${hm(next.at)} için bir hatırlatmanız var: ${label(next.text)}.`, rain, projectText(f), systemText(f)].filter(Boolean);
  return `Tekrar hoş geldiniz, ${A}. ${more.length ? more.join(" ") : pick(f, ["Her şey bıraktığınız gibi.", "Yokluğunuzda olay çıkmadı; biraz sıkıcıydı.", "Nerede kalmıştık?"])}`;
}
/** "Durum raporu", "brifing ver": hepsi. → söylenecek metin */
export function brief(f) {
  const hello = dayPart(hourOf(f)) === "sabah" && !f.greeted, A = who(f);      // greeted: az önce selam verildi
  return [`${hello ? "Günaydın, " + A + ". " : ""}Saat ${hm(f.now)}, ${DAYS[new Date(f.now).getDay()]}${hello ? "" : ", " + A}.`, weatherText(f, true) || (f.askHome ? "Ev konumunuzu söylerseniz havayı da eklerim." : ""), agendaText(f, true), missedText(f), jobText(f), projectText(f), systemText(f, true)].filter(Boolean).join(" ");
}
/** "İyi geceler": alarm, yarının ilk işi, yarınki hava. */
export function goodnight(f) {
  const A = who(f), d = new Date(f.now), h = d.getHours(), day = h < 5 ? "Bugün" : "Yarın", m0 = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (h < 5 ? 0 : 1)).getTime(), w = f.weather, b = f.battery, o = [`İyi geceler, ${A}.`];
  const next = (f.agenda || []).filter((x) => x.at > f.now && x.at < m0 + DAY && x.kind !== "brief"), alarm = next.find((x) => x.text === WAKE), first = next.find((x) => x !== alarm), n = alarm ? Math.floor((alarm.at - f.now) / HOUR) : 0;
  if (alarm) o.push(`Sizi saat ${hm(alarm.at)} için uyandıracağım${n > 0 && n < 7 ? `; geriye ${count(n)} saat uyku kalıyor` : ""}.`);
  if (first) o.push(`${day} ilk işiniz ${hm(first.at)}, ${label(first.text)}${alarm ? "" : "; alarm isterseniz saati söylemeniz yeterli"}.`);
  if (w?.next && h >= 17) o.push(`Yarın ${w.next.desc || "hava"}, en yüksek ${deg(w.next.hi)}${w.next.p >= 55 ? "; şemsiyeyi kapının yanına koyun" : ""}.`);
  if (b && !b.plugged && b.percent < 50) o.push(`Pil yüzde ${b.percent}; uyumadan şarja takın.`);
  if (o.length === 1) o.push(pick(f, ["Burası bende.", "Sistemler nöbette; siz dinlenin.", "Sabah görüşmek üzere."])); return o.join(" ");
}
/** "Ben çıkıyorum": dışarının havası, günün kalanı, pil. */
export function leaving(f) {
  const A = who(f), b = f.battery, o = [`Güle güle, ${A}.`, weatherText(f), agendaText(f), b && !b.plugged && b.percent < 40 ? `Pil yüzde ${b.percent}; ${f.phone ? "yanınıza şarj aleti alın" : "bilgisayarı şarjda bırakın"}.` : ""].filter(Boolean);
  if (o.length === 1) o.push("Burası bende."); return o.join(" ");
}
/** "Ben geldim": yokken olanlar ve sıradakiler. */
export function welcome(f) {
  const o = [`Hoş geldiniz, ${who(f)}.`, missedText(f), jobText(f), agendaText(f), projectText(f), systemText(f)].filter(Boolean); if (o.length === 1) o.push(pick(f, ["Her şey bıraktığınız gibi.", "Yokluğunuzda olay çıkmadı; biraz sıkıcıydı.", "Sistemler sizi bekliyordu."])); return o.join(" ");
}
/** Brifing pencereleri: durum, hava eğrisi, günün hatırlatmaları (veri yoksa o pencere açılmaz). */
export function briefPanels(f) {
  const w = f.weather, o = [], d = new Date(f.now), S = [w && { label: "Hava", value: String(w.temp), unit: "°C", max: 45, note: w.desc }, w?.hi != null && { label: "En yüksek", value: String(w.hi), unit: "°C", max: 45, note: `en düşük ${w.lo}°` }, f.battery && { label: "Pil", value: String(f.battery.percent), unit: "%", max: 100, note: f.battery.plugged ? "şarjda" : "" },
    f.cpu != null && { label: "İşlemci", value: String(Math.round(f.cpu)), unit: "%", max: 100 }, f.ram != null && { label: "Bellek", value: String(Math.round(f.ram)), unit: "%", max: 100 }, f.disk != null && { label: "Disk", value: String(Math.round(f.disk)), unit: "%", max: 100 }].filter(Boolean);
  if (S.length) o.push({ id: "brifing", kind: "stats", title: `BRİFİNG · ${d.getDate()} ${up(d.toLocaleDateString("tr-TR", { month: "long" }))} ${up(DAYS[d.getDay()])}`, items: S.slice(0, 6), note: hm(f.now) });
  if (w?.hours?.length > 5) { const H = w.hours.filter((_, i) => i % 2 === 0).slice(0, 12); o.push({ id: "brifing-hava", kind: "chart", title: "HAVA" + (w.place ? " · " + up(w.place) : ""), chart: "line", labels: H.map((x) => hm(x.at)), series: [{ name: "Sıcaklık °C", values: H.map((x) => x.temp) }, ...(H.some((x) => x.p > 9) ? [{ name: "Yağış %", values: H.map((x) => x.p) }] : [])] }); }
  const A = [...(f.missed || []).map((x) => ({ label: label(x.text), value: hm(x.at), note: "saati geçti", status: "failed" })), ...(f.agenda || []).filter((x) => x.at > f.now && x.at - f.now < 7 * DAY).slice(0, 8).map((x, i) => ({ label: label(x.text), value: whenText(x.at, f.now, x.repeat), status: i ? "" : "active" }))];
  if (f.project) A.push({ label: `${f.project.name} montajı`, value: `${f.project.step}/${f.project.steps}`, note: "yarım kaldı" }); if (A.length) o.push({ id: "brifing-gun", kind: "list", title: "SIRADAKİLER", items: A.slice(0, 9) });
  return o;
}
/** Yapay zekâya verilen kısa durum: kullanıcıyı görmeden konuşmasın. En çok 7 kısa satır. */
export function contextLines(f) {
  const h = hourOf(f), w = f.weather, b = f.battery, a = (f.agenda || []).filter((x) => x.at > f.now && x.kind !== "brief").slice(0, 4), L = [`Vakit: ${dayPart(h)}${h < 5 ? " (uyku saati)" : ""}${f.activeMs >= 40 * MIN ? `; kullanıcı yaklaşık ${since(Math.round(f.activeMs / (30 * MIN)) * 30 * MIN)} aralıksız çalışıyor` : ""}.`];   // yarım saatlik basamak: durum her dakika değişip yeniden gönderilmesin
  if (w) L.push(`Hava${w.place ? " (" + w.place + ")" : ""}: ${w.temp}°, ${w.desc}${w.rain ? `; ${hm(w.rain.at)} gibi ${w.rain.snow ? "kar" : "yağmur"} bekleniyor` : ""}.`); if (b) L.push(`${f.phone ? "Telefonun" : "Bilgisayarın"} pili %${b.percent}${b.plugged ? ", şarjda" : ""}.`);
  if (f.disk >= 90) L.push(`Disk %${Math.round(f.disk)} dolu.`); if (a.length) L.push("Sıradaki hatırlatmalar: " + a.map((x) => `${whenText(x.at, f.now, x.repeat)} ${label(x.text)}`).join("; ") + "."); if (f.project) L.push(`Yarım kalan iş: ${f.project.name} montajı, ${f.project.step}/${f.project.steps}. adım.`);
  return L.map((x) => clip(x, 220)).slice(0, 7);
}

// ------------------------------------------------------------------ gözetim
const active = (f) => f.activeMs || 0;
/** Saatler önce kurulmuş, yarım saat içinde olan iş (randevu): hazırlanmaya vakit kalsın. */
const ahead = (f) => (f.agenda || []).find((x) => !x.repeat && x.kind !== "brief" && x.text !== WAKE && x.made && x.at - x.made > 2 * HOUR && x.at - f.now > 10 * MIN && x.at - f.now <= 31 * MIN);
/** Kendiliğinden söylenenler. urgent: "yalnız önemli durumlar"da da söylenir · cool: aynı uyarı en erken ne zaman yinelenir */
const RULES = [
  { id: "soon", cool: DAY, key: (f) => "soon:" + ahead(f)?.id, on: (f) => !!ahead(f), text: (f) => { const x = ahead(f), w = f.weather, wet = w?.wet || (w?.rain && w.rain.at < x.at + HOUR); return `${capt(span(x.at - f.now))} sonra ${label(x.text)}, ${who(f)}.${wet ? " Dışarısı için şemsiyenizi alın." : ""}`; } },
  { id: "offline", urgent: true, cool: 30 * MIN, on: (f) => f.offlineMs >= 25e3, text: (f) => `İnternet bağlantısı kesildi, ${who(f)}. Projeler, ekran ve hatırlatmalar çalışmayı sürdürüyor; bağlantı gelince haber veririm.` },
  { id: "online", urgent: true, cool: 0, on: (f, last) => f.offlineMs === 0 && (last.offline || 0) > (last.online || 0), text: (f) => `Bağlantı geri geldi, ${who(f)}.` },
  { id: "battery-low", urgent: true, cool: 3 * HOUR, on: (f) => f.battery && !f.battery.plugged && f.battery.percent <= 8, text: (f) => `Pil yüzde ${f.battery.percent}, ${who(f)}. Şarja takmazsanız birazdan veda etmeden kapanacağım.` },
  { id: "battery", urgent: true, cool: 3 * HOUR, on: (f) => f.battery && !f.battery.plugged && f.battery.percent <= 20, text: (f) => `Pil yüzde ${f.battery.percent}, ${who(f)}; şarja takmanızı öneririm.` },
  { id: "disk", urgent: true, cool: DAY, on: (f) => f.disk >= 93, text: (f) => `Disk yüzde ${Math.round(f.disk)} dolu, ${who(f)}. İsterseniz en çok yer kaplayanları bulayım.` },
  { id: "cpu", cool: 2 * HOUR, on: (f) => f.hotMs >= 3 * MIN, text: (f) => `İşlemci ${since(f.hotMs)} yüzde doksanın üstünde, ${who(f)}. İsterseniz neyin yorduğuna bakayım.` },
  { id: "rain", cool: 8 * HOUR, on: (f) => { const r = f.weather?.rain, h = hourOf(f); return r && r.at - f.now > 0 && r.at - f.now <= 75 * MIN && h >= 7 && h < 22; }, text: (f) => `Saat ${hm(f.weather.rain.at)} gibi ${f.weather.rain.snow ? "kar" : "yağmur"} başlayacak görünüyor, ${who(f)}. Çıkacaksanız ${f.weather.rain.snow ? "kalın giyinin" : "şemsiye alın"}.` },
  { id: "late", cool: 20 * HOUR, on: (f) => { const d = new Date(f.now), m = d.getHours() * 60 + d.getMinutes(); return m >= 30 && m < 300 && active(f) >= 40 * MIN; }, text: (f) => `Saat ${hm(f.now)}, ${who(f)}. ${pick(f, ["Kalanını yarına bırakmak isterseniz kaldığınız yeri not ederim.", "Bu işin sabah da burada olacağını hatırlatayım; ben beklerim.", "Yarınki siz, biraz uyku için teşekkür edecektir."])}` },
  { id: "break", cool: 2 * HOUR, on: (f) => active(f) >= 2 * HOUR && hourOf(f) >= 5, text: (f) => `${capt(since(active(f)))} ara vermediniz, ${who(f)}. ${pick(f, ["Beş dakika ve bir bardak su öneririm; burası bende.", "Gözlerinizi biraz dinlendirin; bir şey olursa seslenirim.", "Kısa bir mola, sonraki hatayı daha hızlı bulduruyor."])}` },
];
export const LEVELS = ["normal", "az", "off"];
export class Steward {
  /** say(text, { id, urgent, aloud }): söyle · store: localStorage benzeri */
  constructor({ say = () => {}, store = globalThis.localStorage, now = Date.now } = {}) {
    Object.assign(this, { say, store, now }); this.d = { last: {}, seen: 0, day: "", level: "normal", brief: true, quiet: 0 }; try { Object.assign(this.d, JSON.parse(store?.getItem(KEY) || "{}")); } catch { /* bozuk kayıt */ }
    if (!LEVELS.includes(this.d.level)) this.d.level = "normal"; this.d.last ||= {}; this.activeMs = 0; this.idleSince = 0; this.t = this.now(); this.hot = 0; this.told = -1e12;
  }
  save() { try { this.store?.setItem(KEY, JSON.stringify(this.d)); } catch { /* kota */ } }
  get level() { return this.d.level; } set level(v) { this.d.level = LEVELS.includes(v) ? v : "normal"; this.save(); }
  get brief() { return this.d.brief !== false; } set brief(v) { this.d.brief = !!v; this.save(); }
  /** "Bir saat beni rahatsız etme": süre dolana kadar kendiliğinden konuşmaz. 0: yeniden konuşabilir */
  hush(ms) { this.d.quiet = ms > 0 ? this.now() + ms : 0; this.save(); }
  get quiet() { return this.now() < (this.d.quiet || 0); }
  /** Açılış: bugünün ilk görüşmesi mi, ne kadar ara verildi? */
  arrive() { const t = this.now(), day = new Date(t - 4 * HOUR).toDateString(), r = { first: this.d.day !== day, away: this.d.seen ? t - this.d.seen : null }; this.d.day = day; this.d.seen = t; this.save(); return r; }
  /** idle: son girişten beri ms. Beş dakikadan kısa duraklama çalışmayı bölmez; sekiz dakikalık ara mola sayılır. */
  pulse(idle, cpu = null) {
    const t = this.now(), dt = Math.min(Math.max(0, t - this.t), 2 * MIN); this.t = t; if (idle < 5 * MIN) { this.activeMs += dt; this.d.seen = t; if (t - (this.savedAt || 0) > MIN) { this.savedAt = t; this.save(); } } else if (idle >= 8 * MIN) this.activeMs = 0;
    this.hot = cpu != null && cpu >= 90 ? this.hot + dt : 0; return this.activeMs;
  }
  /** Şu an söylenecek bir şey var mı? En çok biri; iki uyarı arasında en az 10 dakika. → { id, text, urgent } ya da null */
  check(f) {
    f = { ...f, activeMs: f.activeMs ?? this.activeMs, hotMs: f.hotMs ?? this.hot }; const t = f.now; if (this.d.level === "off" || this.quiet) return null;
    for (const r of RULES) {
      if (this.d.level === "az" && !r.urgent) continue; const k = r.key ? r.key(f) : r.id; if (t - (this.d.last[k] || 0) < r.cool || (!r.urgent && t - this.told < 10 * MIN)) continue; let ok = false; try { ok = !!r.on(f, this.d.last); } catch { /* eksik veri */ } if (!ok) continue;
      if (r.id === "battery-low") this.d.last.battery = t; this.d.last[k] = t; for (const x of Object.keys(this.d.last)) if (t - this.d.last[x] > 3 * DAY) delete this.d.last[x]; this.told = t; this.save(); const h = hourOf(f), n = { id: r.id, text: r.text(f), urgent: !!r.urgent, aloud: !!f.voice || (h >= 8 && h < 23) }; this.say(n.text, n); return n;
    }
    return null;
  }
}
