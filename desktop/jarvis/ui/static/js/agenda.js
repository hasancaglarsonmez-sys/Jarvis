// Ajanda: kalıcı hatırlatmalar. Uygulama kapanıp açılınca kaybolmaz, saati kaçan söylenir, tekrarlayanlar kendini kurar.
// PC eşi: jarvis/agent/agenda.py — zaman sözleri iki tarafta aynı anlaşılır (tests/fixtures/when_cases.json).
const MIN = 60e3, DAY = 864e5, lower = (s) => String(s ?? "").toLocaleLowerCase("tr").replace(/[’`´]/g, "'").replace(/\s+/g, " ").trim();
export const BRIEF = "brief";   // saati gelince hatırlatma yerine günlük brifing verilir
export const REPEATS = { daily: "her gün", weekdays: "hafta içi her gün", weekly: "her hafta", monthly: "her ay" };
const WEEK = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];
const NUM = { yarım: .5, bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, "on bir": 11, "on iki": 12, "on beş": 15, yirmi: 20, otuz: 30, kırk: 40, "kırk beş": 45 };
const N = "(\\d+(?:[.,]\\d+)?|" + Object.keys(NUM).sort((a, b) => b.length - a.length).join("|") + ")", num = (s) => NUM[s] ?? parseFloat(String(s).replace(",", "."));
const S = "(?<![a-zçğıöşü0-9])", E = "(?![a-zçğıöşü0-9])", SUF = "(?:'?(?:de|da|te|ta|e|a|ye|ya))?";
const UNIT = { sn: 1e3, saniye: 1e3, dk: MIN, dakika: MIN, sa: 36e5, saat: 36e5, gün: DAY, hafta: 7 * DAY };
const PART = "(sabah|öğleden sonra|öğleden önce|öğlen|öğle|ikindi|akşamüstü|akşam|gece)(?:leyin|a|e)?";
const SAAT = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, "on bir": 11, "on iki": 12, "on üç": 13, "on dört": 14, "on beş": 15, "on altı": 16, "on yedi": 17, "on sekiz": 18, "on dokuz": 19, yirmi: 20, "yirmi bir": 21, "yirmi iki": 22, "yirmi üç": 23 };
const HW = "(" + Object.keys(SAAT).sort((a, b) => b.length - a.length).join("|") + ")", HEK = "'?(?:de|da|te|ta|ye|ya|e|a)", KESIR = "(?! (?:bir|biri|birini|iki|ikisi|üç|üçü|dört))";
const RX = {
  span: new RegExp(`${S}${N}( buçuk)? ?(saniye|sn|dakika|dk|saat|sa|gün|hafta)(?: ${N} ?(dakika|dk))? (?:sonra(?:ya)?|içinde)${E}`),
  iso: /(\d{4})-(\d\d?)-(\d\d?)(?:[t ]+(\d\d?)[:.](\d\d)(?::\d\d)?)?/,
  dmy: /(?<!\d)(\d\d?)[./](\d\d?)(?:[./](\d{4}))(?: (?:saat )?(\d\d?)[:.](\d\d))?/,
  day: new RegExp(`${S}(bugün|yarın|öbür gün|ertesi gün|(?:haftaya |önümüzdeki |bu )?(?:pazartesi|salı|çarşamba|perşembe|cumartesi|cuma|pazar)(?: günü)?)${E}`),
  hm: new RegExp(`${S}(?:${PART} )?(?:saat )?(\\d\\d?)[:.](\\d\\d)${SUF}${E}`),
  half: new RegExp(`${S}(?:${PART} )?(?:saat )?(\\d\\d?|${Object.keys(NUM).filter((k) => NUM[k] >= 1 && NUM[k] <= 12).sort((a, b) => b.length - a.length).join("|")}) buçuk(?:ta|a)?${E}`),
  hour: new RegExp(`${S}(?:${PART} (?:saat )?(\\d\\d?)(?:'?(?:de|da|te|ta|e|a|ye|ya))?|saat (\\d\\d?)(?:'?(?:de|da|te|ta|e|a|ye|ya))?|(\\d\\d?)'?(?:de|da|te|ta))${E}`),
  // yazıyla saat; tek başına söz ("bir", "onda", "ikide bir", "üçte biri") saat sayılmaz: önünde gün/dilim/"saat" ya da belirgin ek gerekir
  word: new RegExp(`${S}(?:${PART} (?:saat ${HW}(?:${HEK})?|${HW}(?:${HEK}| ?$))|saat ${HW}(?:${HEK})?|${HW}'?(?:de|da|te|ta))${E}${KESIR}`),
  part: new RegExp(`${S}${PART}${E}`),
  every: new RegExp(`${S}(her gün|hergün|hafta içi(?: her gün)?|her hafta|her ay|her (?:sabah|akşam|gece|öğlen)|her (?:pazartesi|salı|çarşamba|perşembe|cumartesi|cuma|pazar)(?: günü)?)${E}`),
};
const HOURS = { sabah: 8, "öğleden önce": 10, öğle: 12, öğlen: 12, ikindi: 16, "öğleden sonra": 15, akşamüstü: 18, akşam: 19, gece: 22 };
/** "akşam 8" → 20, "gece 1" → 1, "sabah 7" → 7 */
const turn = (h, part) => (!part ? h : part === "sabah" || part === "öğleden önce" ? h % 24 : part === "gece" ? (h >= 6 && h < 12 ? h + 12 : h % 24) : h < 12 && !(part.startsWith("öğle") && h >= 10) ? h + 12 : h);

/** Zaman sözü → { at (ms), repeat, rest: sözün geri kalanı } ya da null. "yarın 9'da dişçi" → at: yarın 09:00, rest: "dişçi" */
export function parseWhen(text, now = Date.now(), { morning = false } = {}) {
  let t = " " + lower(text) + " ", repeat = "", m; const base = new Date(now), cut = (x) => { t = (t.slice(0, x.index) + " " + t.slice(x.index + x[0].length)).replace(/\s+/g, " "); t = " " + t.trim() + " "; };
  const done = (at) => ({ at: Math.round(at), repeat, rest: t.trim() });
  if ((m = RX.span.exec(t))) { const k = UNIT[m[3]], ms = (num(m[1]) + (m[2] ? .5 : 0)) * k + (m[4] ? num(m[4]) * MIN : 0); cut(m); return ms > 0 ? done(now + ms) : null; }
  let day = null, fixed = false, part = "", wd = -1;      // day: günün başı
  const start = (d, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
  if ((m = RX.every.exec(t))) {
    const w = m[1]; repeat = /gün$/.test(w) && !/^hafta|^her (pazar|sal|çar|per|cum)/.test(w) ? "daily" : /^hafta içi/.test(w) ? "weekdays" : /ay$/.test(w) ? "monthly" : /^her (sabah|akşam|gece|öğlen)/.test(w) ? "daily" : "weekly";
    if (/^her (sabah|akşam|gece|öğlen)/.test(w)) part = w.slice(4); const g = WEEK.findIndex((d) => new RegExp(`^her ${d}(?: günü)?$`).test(w)); if (g >= 0) wd = g; cut(m);
    if (part) t = " " + part + t;       // "her sabah 7'de" → "sabah 7'de"
  }
  if ((m = RX.iso.exec(t)) || (m = RX.dmy.exec(t))) {
    const [y, mo, d] = m[1].length === 4 ? [+m[1], +m[2], +m[3]] : [+m[3], +m[2], +m[1]]; day = new Date(y, mo - 1, d); fixed = true; cut(m);
    if (day.getDate() !== d || day.getMonth() !== mo - 1 || (m[4] && (+m[4] > 23 || +m[5] > 59))) return null;       // 31 Şubat gibi olmayan gün
    if (m[4]) return done(new Date(y, mo - 1, d, +m[4], +m[5]).getTime());
  }
  else if ((m = RX.day.exec(t))) {
    const w = m[1].replace(/ günü$/, ""); fixed = true; cut(m);
    if (w === "bugün") day = start(base); else if (w === "yarın" || w === "ertesi gün") day = start(base, 1); else if (w === "öbür gün") day = start(base, 2);
    else { const g = WEEK.indexOf(w.replace(/^(haftaya|önümüzdeki|bu) /, "")); let add = (g - base.getDay() + 7) % 7; if (!add || /^haftaya/.test(w)) add += add && /^haftaya/.test(w) ? 7 : add ? 0 : 7; day = start(base, add); }
  }
  let h = null, mi = 0, sure = false;
  if ((m = RX.hm.exec(t))) { part = m[1] || part; h = +m[2]; mi = +m[3]; sure = !!m[1] || h > 12 || m[2].length === 2; cut(m); }
  else if ((m = RX.half.exec(t))) { part = m[1] || part; h = num(m[2]); mi = 30; sure = !!m[1] || h > 12; cut(m); }
  else if ((m = RX.hour.exec(t))) { part = m[1] || part; h = +(m[2] ?? m[3] ?? m[4]); sure = !!m[1] || h > 12; cut(m); }
  else if ((m = RX.word.exec(t)) && (!m[5] || !/^(?:bir|iki|on)$/.test(m[5]) || fixed || wd >= 0 || repeat)) { part = m[1] || part; h = SAAT[m[2] ?? m[3] ?? m[4] ?? m[5]]; sure = !!m[1] || h > 12; cut(m); }
  else if ((m = RX.part.exec(t))) { part = m[1]; h = HOURS[part]; sure = true; cut(m); part = ""; }
  if (part && h != null) { h = turn(h, part); sure = true; }
  if (h == null) { if (!fixed && wd < 0 && !repeat) return null; h = 9; sure = true; }
  if (h > 24 || mi > 59) return null; if (h === 24) h = 0;
  const at = (d, hh = h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mi).getTime();
  if (wd >= 0) { let add = (wd - base.getDay() + 7) % 7; if (!sure && h < 7) h += 12; if (!add && at(start(base)) <= now) add = 7; return done(at(start(base, add))); }
  if (day) { if (!sure && h < 7) h += 12; let v = at(day); if (v <= now && !sure && h < 12) v = at(day, h + 12); return v > now || repeat ? done(v) : null; }
  const today = start(base), noon = h < 7 && !morning && base.getHours() < 20 ? h + 12 : h, tries = sure || h > 12 || morning ? [at(today), at(start(base, 1))] : [at(today), at(today, h + 12), at(start(base, 1), noon)]; let v = tries.find((x) => x > now);
  if (repeat === "weekdays") while ([0, 6].includes(new Date(v).getDay())) v += DAY;
  return done(v);
}
/** Tekrarlayan hatırlatmanın bir sonraki zamanı (now'dan sonra). */
export function nextTime(at, repeat, now = Date.now()) {
  if (!REPEATS[repeat]) return 0; const d = new Date(at); let i = 0;
  do {
    if (repeat === "monthly") { const want = new Date(at).getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(want, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
    else do d.setDate(d.getDate() + (repeat === "weekly" ? 7 : 1)); while (repeat === "weekdays" && [0, 6].includes(d.getDay()));
  } while (d.getTime() <= now && ++i < 4000);
  return d.getTime();
}
const two = (n) => String(n).padStart(2, "0"), sameDay = (a, b) => a.toDateString() === b.toDateString();
/** Söylenecek zaman: "bugün 18:30", "yarın 09:00", "cuma 14:00", "3 Ocak 10:00" */
export function whenText(at, now = Date.now(), repeat = "") {
  const d = new Date(at), n = new Date(now), hm = `${two(d.getHours())}:${two(d.getMinutes())}`, t = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  if (repeat) return `${repeat === "weekly" ? "her " + WEEK[d.getDay()] : repeat === "monthly" ? `her ayın ${d.getDate()}. günü` : REPEATS[repeat]} ${hm}`;
  return (sameDay(d, n) ? "bugün" : sameDay(d, t) ? "yarın" : at > now && at - now < 6 * DAY ? WEEK[d.getDay()] : d.toLocaleDateString("tr-TR", { day: "numeric", month: "long" })) + " " + hm;
}
export const WAKE = "Uyanma vakti";
const up1 = (s) => (s ? s.charAt(0).toLocaleUpperCase("tr") + s.slice(1) : s);
const STEM_Y = /(?:^| )(?:olay|saray|tramvay|alay|uzay|deney|yüzey|düzey|kuzey|güney|birey|kolay)$/i;   // bu sözcüklerde "y" köktendir
/** Listede ad gibi dursun: "çayı kapatmamı" → "çayı kapatma", "dişçiyi" → "dişçi" */
export function labelText(t) {
  const s = String(t || "").replace(/\s+/g, " ").trim(), v = s.replace(/(ma|me)(?:m[ıi]|y[ıi])$/i, "$1"), m = v === s && /^(.*?[aeıioöuü][^ ]*[aeıioöuü])y[ıiuü]$/i.exec(s.split(" ").at(-1)), r = m && !STEM_Y.test(m[1] + "y") ? s.slice(0, -2) : v;
  return r.length > 60 ? r.slice(0, 59) + "…" : r;
}
/** Saati gelince söylenen. "çayı kapatmamı" → "Efendim, çayı kapatmanız gerekiyordu." */
export function dueText(x, address = "efendim") {
  const text = String(x.text || "").trim().replace(/[.!]+$/, ""), d = new Date(x.at), hm = `${two(d.getHours())}:${two(d.getMinutes())}`, m = /^(.*\S)(ma|me)(?:m[ıi]|y[ıi])$/i.exec(text);
  if (text === WAKE) return d.getHours() < 12 ? `Günaydın, ${address}. Saat ${hm}; uyanma vakti.` : `Saat ${hm}, ${address}; uyanma vakti.`;
  if (m) return `${up1(address)}, ${/['’]/.test(m[1]) ? m[1] : m[1].charAt(0).toLocaleLowerCase("tr") + m[1].slice(1)}${m[2]}${m[2].toLowerCase() === "ma" ? "nız" : "niz"} gerekiyordu.`;
  return `${up1(address)}, hatırlatmamı istemiştiniz: ${labelText(text)}.`;
}
/** Hatırlatma kurulunca söylenen. Alarm uykudan az zaman bırakıyorsa bir söz daha eklenir. */
export function notedText(x, address = "efendim", now = Date.now()) {
  const left = x.at - now, h = new Date(now).getHours(), when = up1(whenText(x.at, now, x.repeat)), n = Math.floor(left / 36e5 + 0.01);
  if (x.kind === BRIEF) return `${when} için günlük brifing kuruldu, ${address}.`;
  if (x.text === WAKE) return `${when} için alarm kuruldu, ${address}.` + (!x.repeat && (h >= 21 || h < 5) && n >= 1 && n < 6 ? ` Geriye ${n} saat uyku kalıyor; hemen yatmanızı öneririm.` : "");
  return !x.repeat && left < 36e5 ? `${left < 9e4 ? Math.round(left / 1e3) + " saniye" : Math.round(left / 6e4) + " dakika"} sonra hatırlatacağım, ${address}: ${labelText(x.text)}.` : `${when} için not aldım, ${address}: ${labelText(x.text)}.`;
}
/** "Hatırlatmalarım neler" → { list: true } · "dişçi hatırlatmasını sil" → { cancel: "dişçi" } · değilse null */
export function parseAsk(said) {
  const t = lower(said).replace(/[.!?]+$/, "").replace(/^(?:hey )?jarvis,? /, "");
  if (/^(?:kurulu |bütün |tüm )?(?:hatırlatma|hatırlatıcı|alarm)(?:lar)?(?:ım|ımı|ı|yı)?(?: (?:neler|göster|oku|say|listele|var mı|ne|nedir))+$/.test(t)) return { list: true };
  const m = /^(?:(.{2,60}?) )?(hatırlatma|hatırlatıcı|alarm)(lar)?(?:ı|yı|ımı|ını|sını)? (?:sil|iptal et|kaldır|kapat)$/.exec(t); if (!m) return null;
  const every = m[1] ? /^(?:bütün|tüm|hepsi)$/.test(m[1]) : !!m[3], one = every ? "" : m[1] || "";
  return { cancel: m[2] === "alarm" ? one || lower(WAKE) : every ? "hepsi" : one };   // "alarmı kapat" yalnız alarmı siler, öteki hatırlatmalar kalır
}
/** "Hatırlatmalarım neler" sorusunun yanıtı */
export function listText(items, address = "efendim", now = Date.now()) {
  const L = items.map((x) => `${whenText(x.at, now, x.repeat)} ${labelText(x.text)}`), n = L.length; if (!n) return `Kurulu bir hatırlatmanız yok, ${address}.`;
  const a = [...L.slice(0, 5), ...(n > 5 ? [`${n - 5} tane daha`] : [])]; return `Kurulu ${n} hatırlatmanız var, ${address}: ${a.length < 2 ? a[0] : a.slice(0, -1).join(", ") + " ve " + a.at(-1)}.`;
}
/** Yapay zekâya gitmeden: hatırlatma kurar, listeler ya da siler. → { name, args, result, say } ya da null (emin değil) */
export function direct(agenda, said, address = "efendim", now = Date.now()) {
  const r = parseReminder(said, now); if (r) { const x = agenda.add(r.text, r.at, r.repeat); return { name: "set_reminder", args: { message: x.text }, result: `Hatırlatma kuruldu: ${whenText(x.at, now, x.repeat)} — ${x.text}`, say: notedText(x, address, now) }; }
  const q = parseAsk(said); if (!q) return null; if (q.list) return { name: "reminders", args: { action: "list" }, result: tableText(agenda.items, now), say: listText(agenda.items, address, now) };
  if (!agenda.items.length) return { name: "reminders", args: { action: "cancel" }, result: "Kurulu hatırlatma yok.", say: listText([], address, now) };
  const hit = agenda.cancel(q.cancel); return hit.length ? { name: "reminders", args: { action: "cancel", which: q.cancel }, result: "Silindi: " + hit.map((x) => x.text).join(", "), say: `Silindi, ${address}: ${hit.map((x) => labelText(x.text)).join(", ")}.` } : null;
}
export const tableText = (items, now = Date.now()) => (items.length ? items.map((x, i) => `${i + 1}. ${whenText(x.at, now, x.repeat)} — ${x.text}`).join("\n") : "Kurulu hatırlatma yok.");
/** "10 dakika sonra çayı kapatmamı hatırlat" → { text, at, repeat }: yapay zekâya gitmeden kurulur. Emin değilse null. */
export function parseReminder(said, now = Date.now()) {
  const t = lower(said).replace(/[.!?]+$/, "").replace(/^(?:hey )?jarvis,? /, ""), m = /^(.{3,110}?),? ?(?:diye |için )?(hatırlat|uyandır|alarm kur)(?:ır mısın|abilir misin|ır misin|ın|ırsın|sana|ur musun)?(?: lütfen)?$/.exec(t); if (!m || t.length > 120) return null;
  const wake = m[2] !== "hatırlat", w = parseWhen(m[1], now, { morning: wake }); if (!w) return null;
  const text = w.rest.replace(/^(?:bana|beni|bir)(?= |$) ?/, "").replace(/ (?:bana|beni)(?= |$)/g, "").replace(/^(?:için|diye) | (?:için|diye)$/g, "").trim();
  if (!wake && text.length < 2) return null; if (wake && text) return null;
  const form = Object.fromEntries(String(said).replace(/\s+/g, " ").trim().replace(/[.!?,]+(?= |$)/g, "").split(" ").map((w) => [lower(w), w]));   // "Ayşe'yi" büyük harfini korusun
  return { text: wake ? WAKE : text.split(" ").map((w) => form[w] ?? w).join(" "), at: w.at, repeat: w.repeat };
}

const KEY = "jarvis.agenda.v1", id = () => Math.random().toString(36).slice(2, 8);
export class Agenda {
  /** fire(item, late): saati geldi · store: localStorage benzeri · now(): ms */
  constructor({ fire = () => {}, store = globalThis.localStorage, now = Date.now } = {}) {
    Object.assign(this, { fire, store, now }); this.items = []; this.missed = []; this.gone = []; this.src = ""; this.onChange = null;   // gone: PC'deki listeden de silinecekler · src: eşitlenen PC
    try { const d = JSON.parse(store?.getItem(KEY) || "{}"); for (const k of ["items", "missed", "gone"]) if (Array.isArray(d[k])) this[k] = d[k]; this.src = d.src || ""; } catch { /* bozuk kayıt: baştan */ }
  }
  save() { try { this.store?.setItem(KEY, JSON.stringify({ items: this.items, missed: this.missed, gone: this.gone, src: this.src })); } catch { /* kota */ } }
  add(text, at, repeat = "", kind = "") {
    text = String(text || "").trim().slice(0, 200) || "Hatırlatma"; const it = { id: id(), text, at: Math.round(at), repeat: REPEATS[repeat] ? repeat : "", made: this.now(), ...(kind ? { kind } : {}) };
    const same = this.items.find((x) => x.text === text && x.at === it.at && x.repeat === it.repeat); if (same) return same;
    this.items.push(it); this.items.sort((a, b) => a.at - b.at); this.items = this.items.slice(0, 200); this.save(); this.arm(); this.onChange?.(); return it;
  }
  list(within = Infinity) { const end = this.now() + within; return this.items.filter((x) => x.at <= end); }
  /** "dişçi", "2", "hepsi" → silinenler */
  cancel(which = "") {
    const q = lower(which), L = this.items, hit = /^(hepsi(ni)?|tümü(nü)?|all)$/.test(q) ? [...L] : /^\d+$/.test(q) ? [L[+q - 1]].filter(Boolean) : q ? L.filter((x) => x.id === q || lower(x.text).includes(q)) : L.length === 1 ? [...L] : [];
    this.items = L.filter((x) => !hit.includes(x)); if (hit.length) { this.gone.push(...hit.filter((x) => x.pc).map((x) => x.id)); this.save(); this.arm(); this.onChange?.(); } return hit;
  }
  /** PC ile eşitleme: önce { items, gone } PC'ye gider, dönen ortak liste buraya yazılır. src: PC'nin adı (başka PC'ye geçilince buradakiler ona da gider) */
  outgoing(src) { if (this.src !== src) { for (const x of this.items) delete x.pc; this.gone = []; this.src = src; } this.sent = new Set(this.items.map((x) => x.id)); return { items: this.items.filter((x) => !x.pc).map(({ text, at, repeat, kind, made }) => ({ text, at: at / 1000, repeat, kind, made: (made || Date.now()) / 1000 })), gone: [...this.gone] }; }
  adopt(list) {
    const late = this.items.filter((x) => !x.pc && !this.sent?.has(x.id));      // istek sürerken kurulanlar kaybolmasın
    this.items = [...list.map((x) => ({ id: x.id, text: x.text, at: x.at * 1000, repeat: x.repeat || "", ...(x.made ? { made: x.made * 1000 } : {}), ...(x.kind ? { kind: x.kind } : {}), pc: 1 })), ...late].sort((a, b) => a.at - b.at); this.gone = []; this.save(); this.arm();
  }
  /** Saati gelenleri söyler. Uygulama kapalıyken geçenler (2 dakikadan eski) "missed" listesine girer. */
  tick() {
    const n = this.now(), due = this.items.filter((x) => x.at <= n); if (!due.length) { this.arm(); return []; }
    for (const x of due) {
      const late = n - x.at > 12e4; if (late) this.missed.push({ text: x.text, at: x.at, ...(x.kind ? { kind: x.kind } : {}) });
      if (x.repeat) x.at = nextTime(x.at, x.repeat, n); else this.items = this.items.filter((y) => y !== x);
      if (!late) this.fire({ ...x }, false);
    }
    this.missed = this.missed.slice(-10); this.items.sort((a, b) => a.at - b.at); this.save(); this.arm(); return due;
  }
  /** Kaçanları bir kez verir (karşılamada söylenir). */
  takeMissed() { const m = this.missed; if (m.length) { this.missed = []; this.save(); } return m; }
  start() { this.on = true; this.tick(); return this; }
  arm() { if (!this.on) return; clearTimeout(this.timer); if (this.items.length) this.timer = setTimeout(() => this.tick(), Math.max(200, Math.min(3e4, this.items[0].at - this.now()))); }
}

/** set_reminder ve reminders araçları (PC eşi: tools/agenda.py). Yapılamazsa hata atar. */
export function runTool(agenda, name, a = {}, now = Date.now()) {
  if (name === "reminders") {
    if (a.action !== "cancel") return tableText(agenda.items, now); const hit = agenda.cancel(a.which);
    if (!hit.length) throw new Error("Böyle bir hatırlatma yok." + (agenda.items.length ? "\nKurulu olanlar:\n" + tableText(agenda.items, now) : "")); return "Silindi: " + hit.map((x) => x.text).join(", ");
  }
  let at, rep = a.repeat || "";
  if (String(a.when || "").trim()) {
    const w = parseWhen(a.when, now); if (!w) throw new Error(`Zamanı anlayamadım ya da geçmişte kalmış: "${a.when}". Örnek: "2026-12-28 09:00".`); if (w.at <= now) throw new Error(`Bu zaman geçti (${whenText(w.at, now)}). Şu anki saate göre yeniden ver.`); at = w.at; rep ||= w.repeat;
  } else { const ms = (Number(a.minutes || 0) * 60 + Number(a.seconds || 0)) * 1000; if (!(ms > 0)) throw new Error("Ne zaman hatırlatılacağı belirtilmedi (when ya da minutes)."); at = now + ms; }
  if (rep && !REPEATS[rep]) throw new Error("repeat: daily, weekdays, weekly ya da monthly olmalı.");
  const x = agenda.add(a.message || a.text || (a.kind ? "Günlük brifing" : ""), at, rep, a.kind === BRIEF ? BRIEF : ""); return `Hatırlatma kuruldu: ${whenText(x.at, now, x.repeat)} — ${x.text}`;
}
