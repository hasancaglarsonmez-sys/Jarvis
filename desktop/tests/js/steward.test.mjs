// "Önce kullanıcı": karşılama, brifing ve kendiliğinden uyarılar gerçek veriden kurulur; veri yoksa uydurulmaz.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Steward, brief, briefPanels, contextLines, dayPart, goodnight, greeting, leaving, locative, span, welcome } from "../../jarvis/ui/static/js/steward.js";
import { Care, openGuide, saveGuide } from "../../jarvis/ui/static/js/care.js";
import { digest, homeWeather, placeNames } from "../../jarvis/ui/static/js/weather.js";
import { Agenda, direct, dueText, labelText, listText, nextTime, notedText, parseAsk, parseReminder, parseWhen, runTool, whenText } from "../../jarvis/ui/static/js/agenda.js";
import { normalizePanel } from "../../jarvis/ui/static/js/panel-spec.js";

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(), MIN = 60e3, HOUR = 36e5;
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const W = { place: "İzmir", temp: 9, feels: 4, code: 2, desc: "parçalı bulutlu", wet: false, hi: 13, lo: 6, rain: { at: at(28, 15), p: 70, snow: false }, hours: Array.from({ length: 24 }, (_, i) => ({ at: at(28, 8) + i * HOUR, temp: 9 + (i % 5), p: i * 4 })), next: { hi: 11, lo: 4, desc: "yağmurlu", p: 80 } };

test("zaman sözleri PC ile aynı (when_cases.json)", () => {
  const C = JSON.parse(fs.readFileSync(new URL("../fixtures/when_cases.json", import.meta.url), "utf8")), ms = (s) => { const [d, h] = s.split(" "), [Y, M, D] = d.split("-"), [H, I] = h.split(":"); return new Date(+Y, M - 1, +D, +H, +I).getTime(); }, f = (x) => { const d = new Date(x), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; }, now = ms(C.now);
  for (const [s, want, rep, rest] of C.when) { const w = parseWhen(s, now); assert.equal(w ? f(w.at) : null, want, s); if (w) assert.deepEqual([w.repeat, w.rest], [rep, rest], s); }
  for (const [s, want] of C.due) assert.equal(dueText({ text: s, at: ms("2026-12-28 07:05") }, "patron"), want);
  for (const [s, want] of C.reminder) { const r = parseReminder(s, now); assert.deepEqual(r && { ...r, at: f(r.at) }, want, s); }
  for (const [a, r, n, want] of C.next) { const x = nextTime(ms(a), r, ms(n)); assert.equal(x ? f(x) : null, want); }
  for (const [a, r, want] of C.text) assert.equal(whenText(ms(a), now, r), want);
  const it = ([text, a, repeat, , kind]) => ({ text, at: ms(a), repeat, ...(kind ? { kind } : {}) }); for (const c of C.noted) assert.equal(notedText(it(c), "efendim", c[3] ? ms(c[3]) : now), c[5]);
  for (const [s, want] of C.label) assert.equal(labelText(s), want); for (const [s, want] of C.ask) assert.deepEqual(parseAsk(s), want, s); for (const [L, want] of C.lists) assert.equal(listText(L.map(it), "patron", now), want);
});

test("ajanda kapanıp açılınca kaybolmaz, kaçan ayrıca söylenir, tekrarlayan yeniden kurulur", () => {
  const store = mem(), said = []; let now = at(27, 10); const a = new Agenda({ store, now: () => now, fire: (x) => said.push(x.text) });
  a.add("Diş hekimi", at(27, 14)); a.add("İlaç", at(27, 11), "daily"); a.add("İlaç", at(27, 11), "daily"); assert.equal(a.items.length, 2);
  now = at(27, 11); a.tick(); assert.deepEqual(said, ["İlaç"]); assert.equal(a.items[1].at, at(28, 11));
  now = at(27, 20); const b = new Agenda({ store, now: () => now, fire: (x) => said.push(x.text) }); b.tick();
  assert.deepEqual(said, ["İlaç"]); assert.deepEqual(b.takeMissed().map((x) => x.text), ["Diş hekimi"]); assert.deepEqual(b.takeMissed(), []);
  assert.deepEqual(b.cancel("ilaç").map((x) => x.text), ["İlaç"]); assert.equal(new Agenda({ store }).items.length, 0);
});

test("sabah karşılaması: saat, hava, hatırlatmalar, yarım kalan iş; olmayan veri anılmaz", () => {
  const f = { now: at(28, 8, 12), address: "efendim", first: true, weather: W, agenda: [{ text: "Diş hekimi", at: at(28, 10, 30) }, { text: "çayı kapatmamı", at: at(28, 18) }, { text: "x", at: at(28, 19), kind: "brief" }, { text: "Sınav", at: at(30, 9) }], missed: [{ text: "İlaç", at: at(27, 22) }], project: { name: "Repulsor", step: 4, steps: 10 }, jobs: [{ title: "derleme: radar", state: "done" }] };
  const t = greeting(f); if (process.env.SHOW) console.log(t);
  assert.match(t, /^Günaydın, efendim\. Saat 08:12, günlerden pazartesi\. İzmir'de hava 9 derece, parçalı bulutlu; hissedilen 4 derece\. Saat 15:00 gibi yağmur bekleniyor, şemsiye yanınızda olsun\./);
  assert.match(t, /Bugün iki hatırlatmanız var: 10:30 Diş hekimi ve 18:00 çayı kapatma\./); assert.match(t, /Saati geçen bir hatırlatmanız var: 27 Aralık 22:00 İlaç\./); assert.match(t, /Repulsor montajında 4\. adımda/); assert.match(t, /Siz yokken “derleme: radar” tamamlandı/);
  const bare = greeting({ now: at(29, 14), address: "patron", first: true }); assert.equal(bare, "İyi günler, patron. Saat 14:00."); assert.doesNotMatch(bare, /derece|hatırlatma|undefined|null|NaN/);
});

test("aynı gün dönüşte: uzun aradan sonra kısa karşılama, kısa arada yalnız haber varsa", () => {
  assert.equal(greeting({ now: at(28, 14), first: false, away: HOUR }), ""); assert.match(greeting({ now: at(28, 14), first: false, away: HOUR, missed: [{ text: "İlaç", at: at(28, 13) }] }), /^Efendim, saati geçen bir hatırlatmanız var: bugün 13:00 İlaç\.$/);
  const t = greeting({ now: at(28, 14), first: false, away: 4 * HOUR, agenda: [{ text: "Toplantı", at: at(28, 15) }], battery: { percent: 18, plugged: false } }); assert.match(t, /^Tekrar hoş geldiniz, efendim\. Saat 15:00 için bir hatırlatmanız var: Toplantı\. Pil yüzde 18/);
  assert.match(greeting({ now: at(28, 14), first: false, away: 4 * HOUR }), /^Tekrar hoş geldiniz, efendim\. .+[.?]$/);
});

test("durum raporu ve pencereleri", () => {
  const f = { now: at(28, 19, 5), address: "efendim", weather: { ...W, rain: null }, agenda: [], cpu: 12.4, ram: 48.2, disk: 61, battery: { percent: 80, plugged: true } }, t = brief(f);
  assert.match(t, /^Saat 19:05, pazartesi, efendim\. İzmir'de hava/); assert.match(t, /Yarın yağmurlu, en yüksek 11 derece/); assert.match(t, /Kurulu bir hatırlatmanız yok/); assert.match(t, /İşlemci yüzde 12, bellek yüzde 48; sistemler yolunda/);
  const P = briefPanels({ ...f, agenda: [{ text: "Sınav", at: at(30, 9) }] }); assert.deepEqual(P.map((p) => p.id), ["brifing", "brifing-hava", "brifing-gun"]); for (const p of P) assert.ok(normalizePanel(p).title, p.id); assert.deepEqual(briefPanels({ now: at(28, 9) }), []);
  assert.match(brief({ now: at(28, 9), askHome: true }), /^Günaydın, efendim\. .*Ev konumunuzu söylerseniz/); assert.match(brief({ now: at(28, 9), greeted: true }), /^Saat 09:00, pazartesi, efendim\./);
});

test("yapay zekâya verilen durum kısa ve gerçek", () => {
  const L = contextLines({ now: at(28, 1, 20), activeMs: 160 * MIN, weather: W, battery: { percent: 18, plugged: false }, phone: true, agenda: [{ text: "Diş hekimi", at: at(28, 9) }], project: { name: "Repulsor", step: 4, steps: 10 } });
  assert.equal(L[0], "Vakit: gece (uyku saati); kullanıcı yaklaşık iki saat 30 dakikadır aralıksız çalışıyor."); assert.match(L.join("\n"), /Telefonun pili %18\.\nSıradaki hatırlatmalar: bugün 09:00 Diş hekimi\.\nYarım kalan iş: Repulsor montajı, 4\/10\. adım\./); assert.deepEqual(contextLines({ now: at(28, 10) }), ["Vakit: sabah."]);
});

test("kendiliğinden uyarılar: gerçek koşul, bekleme süresi, sessizlik ve düzey", () => {
  let now = at(28, 14); const said = [], s = new Steward({ store: mem(), now: () => now, say: (t, n) => said.push(n.id + ":" + n.aloud) }), f = (o) => ({ now, address: "efendim", ...o });
  assert.equal(s.check(f({})), null); assert.match(s.check(f({ battery: { percent: 17, plugged: false } })).text, /Pil yüzde 17, efendim/); now += 5 * MIN; assert.equal(s.check(f({ battery: { percent: 16, plugged: false } })), null);       // tekrar etmez
  assert.equal(s.check(f({ battery: { percent: 5, plugged: true } })), null); assert.match(s.check(f({ battery: { percent: 7, plugged: false } })).text, /yüzde 7.*kapanacağım/);
  now += 11 * MIN; assert.match(s.check(f({ activeMs: 125 * MIN })).text, /^İki saat 5 dakikadır ara vermediniz, efendim\./); now += 11 * MIN; assert.match(s.check(f({ weather: { rain: { at: now + 40 * MIN, snow: false } } })).text, /yağmur başlayacak/);
  s.hush(HOUR); now += 30 * MIN; assert.equal(s.check(f({ disk: 97 })), null); now += 31 * MIN; assert.match(s.check(f({ disk: 97 })).text, /Disk yüzde 97/);
  s.level = "az"; now += 5 * HOUR; assert.equal(s.check(f({ activeMs: 300 * MIN })), null); s.level = "off"; assert.equal(s.check(f({ battery: { percent: 3, plugged: false } })), null);
  now = at(29, 1, 30); s.level = "normal"; const n = s.check(f({ activeMs: 90 * MIN })); assert.equal(n.id, "late"); assert.equal(n.aloud, false); assert.deepEqual(said.slice(0, 2), ["battery:true", "battery-low:true"]);
});

test("çalışma süresi: kısa duraklama bölmez, uzun ara sıfırlar; günün ilk açılışı", () => {
  let now = at(28, 9); const store = mem(), s = new Steward({ store, now: () => now }); assert.deepEqual(s.arrive(), { first: true, away: null });
  for (let i = 0; i < 60; i++) { now += MIN; s.pulse(i % 7 ? 0 : 3 * MIN); } assert.equal(s.activeMs, 60 * MIN); now += MIN; s.pulse(9 * MIN); assert.equal(s.activeMs, 0);
  for (let i = 0; i < 4; i++) { now += MIN; s.pulse(0, 96); } assert.equal(s.hot, 4 * MIN); s.pulse(0, 20); assert.equal(s.hot, 0);
  now = at(28, 13); assert.equal(new Steward({ store, now: () => now }).arrive().first, false); now = at(29, 2); assert.equal(new Steward({ store, now: () => now }).arrive().first, false); now = at(29, 7); assert.equal(new Steward({ store, now: () => now }).arrive().first, true);
});

test("hava: yalnız ilçe/şehir adı gönderilir, veri saklanır, çevrimdışıyken uydurulmaz", async () => {
  assert.deepEqual(placeNames("Atatürk Cad. No 5, 35040 Bornova/İzmir, Türkiye"), ["İzmir", "Bornova"]); assert.deepEqual(placeNames("38.42, 27.14"), []); assert.deepEqual([locative("İzmir"), locative("Muş"), locative("Bursa"), locative("Gaziantep"), locative("Çankırı")], ["İzmir'de", "Muş'ta", "Bursa'da", "Gaziantep'te", "Çankırı'da"]);
  const now = at(28, 8), urls = [], time = Array.from({ length: 24 }, (_, i) => `2026-12-28T${String(i).padStart(2, "0")}:00`), raw = { current: { temperature_2m: 8.6, apparent_temperature: 4.2, weather_code: 2, wind_speed_10m: 9 }, hourly: { time, temperature_2m: time.map((_, i) => i), precipitation_probability: time.map((_, i) => (i >= 15 ? 80 : 5)), weather_code: time.map((_, i) => (i >= 15 ? 61 : 2)) }, daily: { time: ["2026-12-28", "2026-12-29"], temperature_2m_max: [13, 11], temperature_2m_min: [6, 4], weather_code: [61, 3], precipitation_probability_max: [80, 10] } };
  const fetcher = async (u) => { urls.push(String(u)); return { ok: true, json: async () => (/geocoding/.test(u) ? { results: [{ latitude: 38.4, longitude: 27.1, name: "İzmir", country_code: "TR" }] } : raw) }; }, store = mem();
  const w = await homeWeather("Gizli Sok. 12, Bornova, İzmir", { fetcher, store, now }); assert.equal(w.place, "İzmir"); assert.equal(w.temp, 9); assert.equal(new Date(w.rain.at).getHours(), 15); assert.ok(!urls.some((u) => /Gizli|12/.test(decodeURIComponent(u).split("&")[0].split("name=")[1] || ""))); const n = urls.length;
  await homeWeather("Gizli Sok. 12, Bornova, İzmir", { fetcher, store, now: now + 10 * MIN }); assert.equal(urls.length, n);        // 30 dk saklanır
  assert.equal(await homeWeather("Ankara", { fetcher: async () => { throw new Error("ağ yok"); }, store: mem(), now }), null); assert.equal(await homeWeather("", { fetcher, store }), null); assert.equal(digest({}, "", now), null);
  assert.equal(dayPart(8) + dayPart(13) + dayPart(20) + dayPart(2), "sabahgünakşamgece"); assert.equal(span(125 * MIN), "iki saat 5 dakika");
});

test("iyi geceler, çıkıyorum, geldim: yalnız bilinen şeyler söylenir", () => {
  const night = { now: at(28, 23, 30), address: "efendim", weather: { ...W, rain: null }, battery: { percent: 34, plugged: false }, agenda: [{ text: "Uyanma vakti", at: at(29, 6, 45) }, { text: "Diş hekimi", at: at(29, 9) }, { text: "Sınav", at: at(31, 9) }] };
  assert.equal(goodnight(night), "İyi geceler, efendim. Sizi saat 06:45 için uyandıracağım. Yarın ilk işiniz 09:00, Diş hekimi. Yarın yağmurlu, en yüksek 11 derece; şemsiyeyi kapının yanına koyun. Pil yüzde 34; uyumadan şarja takın.");
  assert.match(goodnight({ now: at(29, 2), address: "efendim", agenda: [{ text: "Uyanma vakti", at: at(29, 6) }] }), /Sizi saat 06:00 için uyandıracağım; geriye dört saat uyku kalıyor\.$/);
  assert.match(goodnight({ now: at(28, 23), address: "patron", agenda: [{ text: "Sınav", at: at(29, 9) }] }), /^İyi geceler, patron\. Yarın ilk işiniz 09:00, Sınav; alarm isterseniz/);
  assert.match(goodnight({ now: at(28, 23), address: "efendim" }), /^İyi geceler, efendim\. .+[.]$/);
  assert.match(leaving({ now: at(28, 9), address: "efendim", weather: W, phone: true, battery: { percent: 22, plugged: false } }), /^Güle güle, efendim\. İzmir'de hava .* şemsiye yanınızda olsun\. Pil yüzde 22; yanınıza şarj aleti alın\.$/);
  assert.equal(leaving({ now: at(28, 9), address: "efendim" }), "Güle güle, efendim. Burası bende."); assert.match(welcome({ now: at(28, 19), address: "efendim", missed: [{ text: "İlaç", at: at(28, 13) }] }), /^Hoş geldiniz, efendim\. Saati geçen bir hatırlatmanız var: bugün 13:00 İlaç\.$/);
});

test("randevudan yarım saat önce ve bağlantı kopunca/gelince haber verilir", () => {
  let now = at(28, 10); const s = new Steward({ store: mem(), now: () => now }), a = [{ id: "a1", text: "Diş hekimi", at: at(28, 10, 25), made: at(27, 20) }, { id: "a2", text: "Çayı kapatın", at: at(28, 10, 20), made: at(28, 9, 55) }], f = (o) => ({ now, address: "efendim", agenda: a, offlineMs: 0, ...o });
  const n = s.check(f({ weather: { ...W, rain: null, wet: true } })); assert.equal(n.id, "soon"); assert.equal(n.text, "25 dakika sonra Diş hekimi, efendim. Dışarısı için şemsiyenizi alın."); now += 11 * MIN; assert.equal(s.check(f()), null);   // az önce kurulan ve ikinci kez aynı iş söylenmez
  assert.equal(s.check(f({ offlineMs: 10e3 })), null); assert.equal(s.check(f({ offlineMs: 40e3 })).id, "offline"); now += MIN; assert.equal(s.check(f({ offlineMs: 100e3 })), null); now += MIN; assert.equal(s.check(f()).id, "online"); now += MIN; assert.equal(s.check(f()), null);
});

test("telefonda ajanda aracı: söz ve süreyle kurar, listeler, siler", () => {
  const now = at(28, 10), a = new Agenda({ store: mem(), now: () => now });
  assert.equal(runTool(a, "set_reminder", { message: "Diş hekimi", when: "yarın 9" }, now), "Hatırlatma kuruldu: yarın 09:00 — Diş hekimi"); assert.match(runTool(a, "set_reminder", { message: "Çay", minutes: 5 }, now), /10:05 — Çay$/);
  assert.match(runTool(a, "reminders", {}, now), /1\. .*Çay[\s\S]*2\. yarın 09:00 — Diş hekimi/); assert.equal(runTool(a, "reminders", { action: "cancel", which: "diş" }, now), "Silindi: Diş hekimi");
  assert.throws(() => runTool(a, "set_reminder", { message: "x", when: "dün" }, now), /anlayamadım|geçti/); assert.throws(() => runTool(a, "set_reminder", { message: "x" }, now), /Ne zaman/); assert.throws(() => runTool(a, "reminders", { action: "cancel", which: "toplantı" }, now), /Böyle bir hatırlatma yok/);
  runTool(a, "set_reminder", { kind: "brief", when: "her sabah 8" }, now); assert.equal(a.items.at(-1).kind, "brief"); assert.equal(a.items.at(-1).repeat, "daily");
});

/** PC'nin ajanda ucu (server/api.py + agent/agenda.py sync) */
const fakePC = (rows = [], extra = {}) => { const pc = { connected: true, rows, calls: [], n: 0, api: async (path, o = {}) => {
  pc.calls.push([path, o.body?.action || ""]); if (path === "/api/stats") return { cpu: 12, ram: 40, disk: 50, idle_s: 3, ...extra.stats }; if (path !== "/api/agenda") return {};
  if (o.body?.action === "seen") pc.missed = []; if (o.body?.action === "sync") { pc.rows = pc.rows.filter((x) => !o.body.gone.includes(x.id)); for (const x of o.body.items) if (!pc.rows.some((y) => y.text === x.text && y.at === x.at)) pc.rows.push({ id: "p" + ++pc.n, ...x }); }
  return { items: pc.rows, missed: pc.missed || [], ...(o.method ? {} : { user: { address: "patron", wit: "az", home: "" } }) }; } }; return pc; };
const make = (o) => { const said = [], shown = [], store = mem(); const c = new Care({ store, tell: async (t, x) => { said.push([t, x]); }, show: (e) => shown.push(e), user: () => ({ address: "efendim", wit: "az", home: "" }), ...o }); return { c, said, shown, store }; };
globalThis.navigator ??= {};

test("telefon ve PC tek ajanda: kurulan, silinen ve PC kapalıyken eklenen iki yanda da aynı olur", async () => {
  const soon = Math.round(Date.now() / 1000) + 7200, pc = fakePC([{ id: "x1", text: "Toplantı", at: soon, repeat: "" }]); let on = pc; const { c } = make({ pc: () => on, pcName: () => "Ev PC" });
  c.agenda.add("Çayı kapatın", Date.now() + HOUR); await c.sync(); assert.deepEqual(c.agenda.items.map((x) => [x.text, x.pc]), [["Çayı kapatın", 1], ["Toplantı", 1]]); assert.equal(pc.rows.length, 2);
  await c.sync(); assert.equal(pc.rows.length, 2); assert.equal(c.agenda.items.length, 2);                                     // yinelenmez
  on = null; c.agenda.cancel("toplantı"); c.agenda.add("İlaç", Date.now() + 3 * HOUR); await c.sync(); assert.equal(pc.rows.length, 2);   // PC kapalı: telefonda bekler
  on = pc; await c.sync(); assert.deepEqual(pc.rows.map((x) => x.text), ["Çayı kapatın", "İlaç"]); assert.deepEqual(c.agenda.items.map((x) => x.text), ["Çayı kapatın", "İlaç"]); clearTimeout(c.syncT); clearTimeout(c.agenda.t);
  const old = make({ pc: () => ({ connected: true, api: async () => { throw new Error("404"); } }) }); old.c.agenda.add("Süt", Date.now() + HOUR); await old.c.sync(); assert.equal(old.c.agenda.items.length, 1); clearTimeout(old.c.syncT);   // eski PC sürümü
});

test("hatırlatma bir kez söylenir; kullanıcı PC başındaysa telefon yalnız bildirir", async () => {
  const pc = fakePC(), { c, said, shown } = make({ pc: () => pc }), x = { id: "x1", text: "Diş hekimi", at: Date.now(), pc: 1 };
  c.touched = 0; c.fromPC({ id: "x1", text: "Diş hekimi", at: Math.round(x.at / 1000), idle_s: 5 }); c.due({ ...x, at: Math.round(x.at / 1000) * 1000 }); assert.equal(said.length, 1); assert.equal(said[0][1].aloud, false); assert.equal(shown[0].type, "reminder");
  c.touch(); c.fromPC({ id: "x2", text: "Çayı kapatın", at: Date.now() / 1000, idle_s: 5 }); assert.equal(said[1][1].aloud, true); assert.match(said[1][0], /çayı kapat/i);
});

test("açılış: günün ilk karşılaması bir kez, kaçanlar söylenince silinir; karşılama kapalıyken yalnız kaçanlar", async () => {
  const pc = fakePC(); pc.missed = [{ text: "İlaç", at: Date.now() / 1000 - 4000 }]; const { c, said, shown, store } = make({ host: true, pc: () => pc });
  await c.greet(); assert.equal(said.length, 1); assert.match(said[0][0], /patron\. Saat \d\d:\d\d.*Saati geçen bir hatırlatmanız var: .*İlaç/); assert.deepEqual(pc.missed, []); assert.ok(pc.calls.some(([, a]) => a === "seen"));   // hitap PC'nin ayarından
  await c.greet(); assert.equal(said.length, 1); const t = await c.brief(); assert.match(t, /İşlemci yüzde 12, bellek yüzde 40/); assert.ok(shown.some((e) => e.type === "panel_show" && e.panel.id === "brifing" && e.here)); assert.match(await c.brief("morning"), /az önce verdim/);
  saveGuide({ name: "Repulsor", i: 3, steps: 10 }, store); assert.equal(openGuide(store).i, 3); assert.match(await c.brief(), /Repulsor montajında 4\. adımda/); saveGuide(null, store); assert.equal(openGuide(store), null);
  pc.missed = [{ text: "Süt", at: Date.now() / 1000 - 400 }]; c.steward.brief = false; const d = make({ host: true, pc: () => pc, store }); await d.c.greet(); assert.match(d.said[0][0], /^Patron, saati geçen bir hatırlatmanız var/);
  assert.match(d.c.hush(90), /1 saat 30 dakika boyunca/); assert.ok(d.c.steward.quiet); assert.match(d.c.hush(0), /yine seslenirim/); assert.ok(!d.c.steward.quiet);
});

test("yapay zekâya verilen durum yalnız değişince gönderilir", () => {
  const got = [], { c } = make({ pc: () => null, lines: (L) => got.push(L) }); c.publish(); c.publish(); assert.equal(got.length, 1); assert.match(got[0][0], /^Vakit: /); c.battery = { percent: 50, plugged: false }; c.publish(); assert.equal(got.length, 2);
});
