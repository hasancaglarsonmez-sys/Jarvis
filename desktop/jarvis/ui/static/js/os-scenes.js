// Sahne yönetmeni: ekran işe göre yeniden kurulur, her an tek bir baskın görüntü vardır (film 1:03 sonrası).
//  ana   : dağınık açılış düzeni            proje : çizim ekranı kaplar, yakın plan ve görünüşler çevresine dizilir
//  ses   : büyük SES penceresi (yalnız istenince) ag  : Jarvis çalışırken bağlantı ağı bütün sahneyi kaplar
//  sonuc : açılan paneller sahnenin ortasına gelir, ötekiler geri çekilir       dal : bir program çalışırken ya da kurulurken dallı pencereler
// Konuşma sahneyi değiştirmez: küre kendi penceresinde çıkar (Workshop.orbTick). Sahne geçicidir: kullanıcının düzeni hiç değişmez, iş bitince geri gelir. Kararlar burada (saf mantık, Node testleri),
// yerleşimler os-layout.js sceneRects'te, hareket Workshop.scene ve Deck.scene'dedir.

const KEY = "jarvis.os.scenes";
export const SCENE_TR = { ana: "ana sahne", proje: "proje sahnesi", ses: "ses sahnesi", ag: "bağlantı ağı", dal: "dallı pencereler", sonuc: "sonuç sahnesi" };
/** Söylenen/istenen ad → sahne ("" yoksa). */
export const sceneOf = (s) => { const t = String(s || "").trim().toLocaleLowerCase("tr"); return SCENE_TR[t] ? t : /^(home|ana|başlangıç|normal)/.test(t) ? "ana" : /^(project|proje|çizim)/.test(t) ? "proje" : /^(voice|ses|konuşma)/.test(t) ? "ses" : /^(net|ağ|bağlantı)/.test(t) ? "ag" : /^(dal|kablo|program|blok|blueprint|branch)/.test(t) ? "dal" : /^(result|panel|sonuç)/.test(t) ? "sonuc" : ""; };
/** "all": işe göre + boştayken vitrin · "task": yalnız işe göre · "off": ekran hep sabit. */
export const sceneMode = () => { try { return localStorage.getItem(KEY) || "all"; } catch { return "all"; } };
export const setSceneMode = (m) => { try { localStorage.setItem(KEY, m); } catch { /* */ } };

const HOLD = { proje: 45000, sonuc: 45000, dal: 12000, kur: 150000, son: 11000 }, DWELL = 1500, HAND = 7000, THINK = 650;
const SHOW = [["proje", 26000], ["ag", 16000], ["dal", 18000], ["ana", 38000]], SHOW_AFTER = 150000;   // vitrin: kimse yokken sahneler sırayla

export class SceneDirector {
  /** set(ad, { why }): sahneyi kurar, kurduysa true · ctx(): { ok, live, busy, panels, away, dal } (ok: sahne değişebilir mi, away: kullanıcı kaç ms'dir dokunmadı, dal: { calisan, proje, sayi: kayıtlı program, dokunus: kaç ms'dir elle değiştirilmedi }) */
  constructor({ set, ctx = () => ({}), now = () => performance.now() }) {
    Object.assign(this, { set, ctx, now }); this.cur = "ana"; this.at = this.hand = this.act = this.heard = this.busyAt = -1e9; this.t = { proje: -1e9, ag: -1e9, sonuc: -1e9, dal: -1e9 }; this.dalKur = false; this.dalIste = -1e9; this.st = "idle"; this.pin = ""; this.show = -1; this.showT = 0;
  }
  start() { this.timer ||= setInterval(() => this.tick(), 250); return this; }
  stop() { clearInterval(this.timer); this.timer = 0; }

  /** project: proje komutu ya da yapımı · tool: başka bir araç · panel: iş paneli açıldı · dal, tetik: program başladı (elle, kendiliğinden) · kur: kullanıcı bir programı açtı, kuruyor · say: yeni istek · hand: pencereye dokunuldu */
  on(kind) {
    const t = this.now(); this.act = t;
    if (kind === "project" || kind === "panel" || kind === "tool") this.t[{ project: "proje", panel: "sonuc", tool: "ag" }[kind]] = t;
    if (kind === "tetik") { this.t.dal = t; return; }   // saatinde kendiliğinden başlayan program: kullanıcı ekrana dokunuyorsa bekler
    if (kind === "dal" || kind === "kur") { this.t.dal = t; this.dalIste = kind === "kur" ? t : -1e9; this.dalKur = kind === "kur" || (this.dalKur && (this.ctx().dal?.dokunus ?? 1e9) < HOLD.kur); this.pin = ""; this.hand = -1e9; this.tick(true); return; }
    if (kind === "say") { this.heard = t; if (this.cur === "proje") this.t.proje = Math.max(this.t.proje, t - 12000); }   // proje ekrandayken sorulan soru sahneyi dağıtmaz
    if (kind === "hand") this.hand = t; if (kind === "project") { this.hand = -1e9; this.tick(true); }
  }
  state(st) { if (st === this.st) return; this.st = st; const t = this.now(); if (st === "thinking" || st === "acting") { if (t - this.busyAt > 1e8) this.busyAt = t; } else this.busyAt = -1e9; if (st !== "idle") this.act = t; if (st === "listening" || st === "speaking") this.heard = t; }
  /** Kullanıcı sahneyi kendisi seçti: başka bir iş gelene kadar kalır. "" → yeniden işe göre. */
  hold(name) { this.pin = name; this.pinT = this.now(); return name ? this.go(name, "user") : (this.tick(true), true); }

  /** DAL sahnesi kapatıldı. */
  birakDal() { this.t.dal = this.dalT = -1e9; this.dalKur = false; this.pin = ""; this.hand = -1e9; this.at = -1e9; this.tick(true); if (this.cur === "dal") this.go("ana"); }
  /** Şu an hangi sahne olmalı. */
  want() {
    const t = this.now(), c = this.ctx(), T = this.t, busy = c.busy || this.st === "thinking" || this.st === "acting", mine = T.proje >= T.ag && T.proje >= T.sonuc, d = c.dal;
    if (busy) { this.act = t; if (this.busyAt < -1e8) this.busyAt = t; } else this.busyAt = -1e9;
    if (this.pin && t - this.pinT < 600000 && Math.max(T.proje, T.ag, T.sonuc, T.dal) <= this.pinT) return this.pin; this.pin = "";
    // program: pencereleri görünür, çalışan basamak projeyse (kapla, render…) proje öne gelir, bitince sonucu durur
    if (d && T.dal > -1e8) { if (d.calisan) { this.act = t; this.dalT = t; return d.proje && t - T.dal > 1600 && !(t - this.dalIste < HOLD.dal) ? "proje" : "dal"; } const son = Math.max(T.dal, this.dalT ?? -1e9); if (!(mine && T.proje > T.dal) && Math.max(T.sonuc, T.ag) <= son + 400) { if (t - son < HOLD.dal || (this.dalKur && Math.min(t - T.dal, d.dokunus) < HOLD.kur)) { this.act = t; return "dal"; } } }
    if (busy) return mine && t - T.proje < 90000 ? "proje" : t - this.busyAt > THINK || T.ag > this.busyAt ? "ag" : this.cur;
    if (mine && t - T.proje < HOLD.proje * (c.live ? 2 : 1)) return "proje";
    if (c.panels > 0 && T.sonuc > -1e8 && t - Math.max(T.sonuc, T.ag) < HOLD.sonuc) return "sonuc";
    if (t - this.act < HOLD.son) return this.cur === "ag" || (this.cur === "sonuc" && !c.panels) ? (t - this.act < 1200 ? this.cur : "ana") : this.cur;
    if (sceneMode() === "all" && !c.live && this.st === "idle" && c.away > SHOW_AFTER) { if (this.show < 0 || t - this.showT > SHOW[this.show][1]) { this.show = (this.show + 1) % SHOW.length; if (SHOW[this.show][0] === "dal" && !d?.sayi) this.show = (this.show + 1) % SHOW.length; this.showT = t; } return SHOW[this.show][0]; }
    this.show = -1; return "ana";
  }
  tick(now = false) {
    const c = this.ctx(), t = this.now(); if (c.ok === false) { this.cur = "ana"; return; } if (sceneMode() === "off" && !this.pin) { if (this.cur !== "ana") this.go("ana", "off"); return; }
    const w = this.want(); if (w === this.cur || (!now && (t - this.at < DWELL || t - this.hand < HAND))) return; this.go(w, this.show >= 0 ? "show" : "auto");
  }
  go(name, why = "auto") { if (this.set(name, { why }) === false) return false; this.cur = name; this.at = this.now(); return true; }
  /** Sahne dışarıdan bozuldu (masaüstü değişti, düzen sıfırlandı): ana düzendeyiz. quiet: bir süre kendiliğinden değişmesin. */
  reset({ quiet = 0 } = {}) { this.cur = "ana"; this.pin = ""; this.t = { proje: -1e9, ag: -1e9, sonuc: -1e9, dal: -1e9 }; this.dalT = -1e9; this.at = this.now(); if (quiet) this.hand = this.now() + quiet - HAND; }
}
