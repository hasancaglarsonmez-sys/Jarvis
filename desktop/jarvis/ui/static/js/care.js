// Önce kullanıcı: ajanda, karşılama, brifing ve kendiliğinden uyarılar uygulamaya burada bağlanır (PC penceresi ve telefon aynı kod).
// Metinler js/steward.js'te gerçek verilerden kurulur; burada veri toplanır, doğru zamanda ve doğru yerden söylenir.
import { Agenda, BRIEF, dueText, labelText, whenText } from "./agenda.js";
import { brief, briefPanels, contextLines, goodnight, greeting, leaving, Steward, welcome } from "./steward.js";
import { homeWeather } from "./weather.js";

const MIN = 60e3, HOUR = 3600e3, GUIDE = "jarvis.guide.v1", wait = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms, other = null) => Promise.race([Promise.resolve(p).catch(() => other), wait(ms).then(() => other)]);

/** Yarım kalan montaj (os-control.js yazar): { name, i, steps, t }; iki haftadan eskisi unutulur. */
export function openGuide(store = globalThis.localStorage, now = Date.now()) {
  try { const g = JSON.parse(store?.getItem(GUIDE) || "null"); return g?.name && g.i > 0 && now - g.t < 14 * 864e5 ? g : null; } catch { return null; }
}
export function saveGuide(g, store = globalThis.localStorage, now = Date.now()) { try { if (g) store?.setItem(GUIDE, JSON.stringify({ ...g, t: now })); else store?.removeItem(GUIDE); } catch { /* kota */ } }

export class Care {
  /**
   * host: PC penceresi mi · user(): { address, wit, home } · pc(): bağlı PC ya da null · pcName()
   * tell(text, { key, aloud }): Jarvis söylesin · show(ev): arayüz olayı (panel, bildirim) · live(): Canlı Mod açık mı
   * lines(liste): yapay zekâya verilen durum değişti · store: localStorage benzeri
   */
  constructor(o) {
    this.o = o; this.host = !!o.host; this.items = []; this.missed = []; this.fired = new Set(); this.stats = null; this.battery = null; this.weather = null; this.touched = Date.now(); this.sig = ""; this.lines = []; this.u = null; this.greeted = 0; this.offAt = 0;
    this.steward = new Steward({ store: o.store, say: (text, n) => o.tell(text, { key: "care-" + n.id, aloud: n.aloud }) });
    this.agenda = this.host ? null : new Agenda({ store: o.store, fire: (x) => this.due(x) });
    if (this.agenda) this.agenda.onChange = () => { clearTimeout(this.syncT); this.syncT = setTimeout(() => this.sync(), 400); };
  }
  get user() { const u = { ...(this.o.user?.() || {}), ...(this.u || {}) }; return { ...u, address: String(u.address || "").trim() || "efendim" }; }
  /** Kullanıcı bir şey yaptı (dokunma, tuş, söz). */
  touch() { this.touched = Date.now(); }
  idle() { const s = this.stats?.idle_s; return this.host && s != null ? s * 1000 : Date.now() - this.touched; }
  facts(more = {}) {
    const u = this.user, s = this.stats || {}, g = openGuide(this.o.store);
    return { now: Date.now(), address: u.address, wit: u.wit, phone: !this.host, voice: !!this.o.live?.(), weather: this.weather, askHome: !u.home && !this.weather, agenda: this.host ? this.items : this.agenda.items, missed: this.host ? this.missed : this.agenda.missed,
      battery: this.host ? s.battery : this.battery, ...(this.host && this.stats ? { cpu: s.cpu, ram: s.ram, disk: s.disk } : {}), project: g ? { name: g.name, step: g.i + 1, steps: g.steps } : null, activeMs: this.steward.activeMs, offlineMs: this.offAt ? Date.now() - this.offAt : 0, ...more };
  }

  /** Sıradakiler listesi (boştaki panel). */
  rows() { const now = Date.now(); return (this.host ? this.items : this.agenda.items).filter((x) => x.at > now).slice(0, 10).map((x) => ({ label: labelText(x.text), value: whenText(x.at, now, x.repeat), status: "pending" })); }

  // ------------------------------------------------------------ veriler
  async refresh(ms = 3500) {
    const pc = this.o.pc?.();
    if (this.host) {
      const [a, s] = await Promise.all([within(pc?.api("/api/agenda", { timeout: ms }), ms), within(pc?.api("/api/stats", { timeout: ms }), ms)]);
      if (a) { this.items = (a.items || []).map((x) => ({ ...x, at: x.at * 1000, made: (x.made || 0) * 1000 })); this.missed = (a.missed || []).map((x) => ({ ...x, at: x.at * 1000 })); if (a.user) this.u = a.user; } if (s) this.stats = s;
    } else { this.agenda.tick(); await within(this.sync(), ms); try { const b = await navigator.getBattery?.(); if (b) this.battery = { percent: Math.round(b.level * 100), plugged: b.charging }; } catch { /* iPhone pil bilgisini vermez */ } }
    this.weather = await within(this.where().then((h) => homeWeather(h, { store: this.o.store })), ms, this.weather) || this.weather;
  }
  /** Hava için yer: kayıtlı ev; yoksa telefonda konum izni ZATEN verilmişse yaklaşık konum (yeniden izin istenmez). */
  async where() {
    const h = this.user.home; if (h || this.host) return h || "";
    try { if ((await navigator.permissions.query({ name: "geolocation" })).state !== "granted") return ""; const p = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 5000, maximumAge: HOUR })); return `${p.coords.latitude.toFixed(2)}, ${p.coords.longitude.toFixed(2)}`; } catch { return ""; }
  }
  /** Telefon: hatırlatmalar PC ile ortaktır; PC kapalıyken kurulanlar bağlanınca ona da geçer. */
  async sync() {
    const pc = this.o.pc?.(); if (this.host) return this.refresh(); if (!pc?.connected) return;
    const r = await pc.api("/api/agenda", { method: "POST", body: { action: "sync", ...this.agenda.outgoing(this.o.pcName?.() || "PC") }, timeout: 8000 }).catch(() => null);
    if (Array.isArray(r?.items)) this.agenda.adopt(r.items);          // eski PC sürümü tanımazsa telefondakiler telefonda kalır
  }

  // ------------------------------------------------------------ söylenenler
  /**
   * Saati gelen hatırlatma: ekranda ve sesle. Aynısı PC'den de gelirse ikinci kez söylenmez; kullanıcı PC'nin başındaysa
   * telefon yalnız bildirir, sözü PC söyler (ev: PC'nin haberi; ortak listedekiler için kısa süre beklenir).
   */
  due(x, ev = null) {
    const id = `${x.id}@${Math.round(x.at / 1000)}`; if (this.fired.has(id)) return; if (!ev && x.pc && this.o.pc?.()?.connected) { setTimeout(() => this.due(x, {}), 2500); return; } this.fired.add(id);
    const aloud = !(ev?.idle_s < 120 && Date.now() - this.touched > MIN); this.o.show({ type: "reminder", text: x.text, kind: x.kind || "" });
    if (x.kind === BRIEF) this.brief().then((t) => this.o.tell(t, { aloud })); else this.o.tell(dueText(x, this.user.address), { aloud });
  }
  /** PC'den gelen "reminder" olayı (telefonda). */
  fromPC(ev) { this.due({ id: ev.id, text: ev.text, at: (ev.at || Date.now() / 1000) * 1000, kind: ev.kind }, ev); this.agenda.tick(); }
  /** Açılışta ya da uzun aradan sonra: günaydın / hoş geldiniz; kaçan hatırlatmalar her durumda söylenir. */
  async greet() {
    await this.refresh(); const s = this.steward, a = s.arrive(), quiet = !s.brief || s.level === "off", text = greeting(this.facts(quiet ? { first: false, away: 0 } : a));
    if (!text) return ""; this.seen();
    this.greeted = Date.now(); await this.o.tell(text, { key: "greet", aloud: true }); return text;
  }
  /** "Durum raporu", "günaydın" (morning), "iyi geceler" (night), "ben çıkıyorum" (leave), "ben geldim" (back): söylenecek metin; veriler pencere olarak açılır. */
  async brief(mode = "") {
    const A = this.user.address, soon = Date.now() - this.greeted < 15 * MIN; if (mode === "morning" && soon) return `Günaydın, ${A}. Günün özetini az önce verdim; tekrarı için “durum raporu” demeniz yeterli.`;
    await this.refresh(4500); const f = this.facts({ greeted: soon }), text = mode === "night" ? goodnight(f) : mode === "leave" ? leaving(f) : mode === "back" ? welcome(f) : mode === "morning" ? greeting({ ...f, first: true }) : brief(f);
    if (mode !== "night") for (const p of briefPanels(f)) this.o.show({ type: "panel_show", panel: p, here: true }); if (mode === "morning" || mode === "back") { this.steward.arrive(); this.greeted = Date.now(); }
    if (mode !== "night" && mode !== "leave") this.seen(); return text;
  }
  /** Kaçan hatırlatmalar söylendi: bir daha söylenmez. */
  seen() { if (!this.host) { this.agenda.takeMissed(); return; } if (this.missed.length) { this.missed = []; this.o.pc?.()?.api("/api/agenda", { method: "POST", body: { action: "seen" } }).catch(() => {}); } }
  /** "Bir saat beni rahatsız etme" / "yeniden konuşabilirsin" → söylenecek yanıt */
  hush(minutes) {
    const A = this.user.address; this.steward.hush(minutes * MIN); if (!minutes) return `Elbette, ${A}; gerektiğinde yine seslenirim.`;
    const h = minutes / 60, t = minutes < 60 ? `${minutes} dakika` : Number.isInteger(h) ? `${h} saat` : `${Math.floor(h)} saat ${minutes % 60} dakika`; return `Anlaşıldı, ${A}. ${t} boyunca kendiliğimden konuşmam; kurduğunuz hatırlatmalar yine çalar.`;
  }

  // ------------------------------------------------------------ gözetim
  async start() { this.agenda?.start(); await this.greet().catch((e) => console.warn("karşılama:", e)); this.publish(); this.timer = setInterval(() => this.tick().catch(() => {}), 30e3); }
  async tick() {
    this.offAt = globalThis.navigator?.onLine === false ? this.offAt || Date.now() : 0; if (this.busy) return; this.busy = true;
    try {
      const idle = this.idle(), seen = this.steward.d.seen, t = Date.now(); if (t - (this.freshAt || 0) > 10 * MIN) { this.freshAt = t; await this.refresh(); }
      if (idle < MIN && seen && t - seen >= 3 * HOUR) await this.greet();        // uygulama açık kalmış, kullanıcı yeni geldi
      this.steward.pulse(idle, this.host ? this.stats?.cpu ?? null : null); if (idle < 10 * MIN) this.steward.check(this.facts()); this.publish();
    } finally { this.busy = false; }
  }
  /** Yapay zekâ kullanıcının durumunu bilsin (yalnız değişince bildirilir). */
  publish() { const L = contextLines(this.facts()), s = L.join("\n"); if (s !== this.sig) { this.sig = s; this.lines = L; this.o.lines?.(L); } }
}
