// Köprü: Dal pencerelerinin işlerini bu cihazda gerçekten yapan uçlar. Bilgisayarda işleri PC'deki Jarvis'in araçları yapar; telefonda cihazın kendi araçları,
// olmayanları bağlı PC. Ekranı, sesi ve verileri uygulama verir (main.js); tarayıcı yoksa da yüklenebilir (Node testleri).

import { homeWeather } from "../weather.js";
import { Hafiza } from "./hafiza.js";

const uyu = (ms, signal) => new Promise((ok) => { if (signal?.aborted) return ok(); const t = setTimeout(son, Math.max(0, ms)); function son() { clearTimeout(t); signal?.removeEventListener("abort", son); ok(); } signal?.addEventListener("abort", son); });
const kes = (p, signal) => (signal ? Promise.race([p, new Promise((_, no) => { const x = () => no(new Error("durduruldu")); if (signal.aborted) x(); else signal.addEventListener("abort", x, { once: true }); })]) : p);
const METIN = "Sen Jarvis'sin; Dal programının “düşün” penceresi senden bir metin istiyor. Yalnız istenen metni ver: Türkçe, açık, giriş ve kapanış sözü yok, biçim işareti (yıldız, diyez) yok.";

/**
 * o: { host, pc() → bağlı PCBackend | null, yerel() → LocalBackend | null, care() → Care, ekran(ev) → metin, bench() → proje tezgâhı,
 *      tell(text, { aloud }), konusuyor() → bool, bildir(text), onay(baslik, ayrinti) → bool, hitap(), ev(), store → localStorage }
 */
export function kopruKur(o) {
  let adlar = null, adT = 0; const araclar = async () => { const pc = o.pc(); if (!pc) return; if (adlar && Date.now() - adT < 10 * 60e3) return; try { const r = await pc.api("/api/tools/specs", { timeout: 9000 }), L = r.tools || r; if (Array.isArray(L)) { adlar = new Set(L.map((t) => t.name)); adT = Date.now(); } } catch { /* sonra yeniden denenir */ } };
  const kasa = new Map(), depo = { getItem: (k) => kasa.get(k + "|" + depo.yer) ?? null, setItem: (k, v) => kasa.set(k + "|" + depo.yer, v), yer: "" }, yerelArac = (ad) => (o.host ? null : o.yerel()?.allTools?.find((t) => t.name === ad)), pcVar = (ad) => !!o.pc() && (adlar ? adlar.has(ad) : true);
  const store = o.store || globalThis.localStorage, hafiza = new Hafiza({ store, pc: () => o.pc() }), kunye = (u) => { try { return new URL(u).hostname; } catch { return ""; } }, IZ = "jarvis.dal.adres.v1", izinler = () => { try { return JSON.parse(store?.getItem(IZ) || "[]"); } catch { return []; } }; let sis = null, sisT = 0;
  return {
    hafiza, yer: o.host ? "pc" : "telefon", araclar, izinli: "", get adres() { return o.hitap(); }, get ev() { return o.ev() || ""; }, simdi: () => Date.now(),
    /** ms bekler; saniyede bir kalan süre tik'e verilir (penceredeki sayaç) */
    async bekle(ms, signal, tik) { const son = Date.now() + ms; for (;;) { const k = son - Date.now(); if (k <= 0 || signal?.aborted) return; tik?.(k); await uyu(Math.min(k, 1000), signal); } },
    var: (ad) => !!yerelArac(ad) || pcVar(ad),
    async arac(ad, args, { signal, note } = {}) {
      const t = yerelArac(ad), pc = o.pc(); if (t && !(pc && /^(?:pi_|make_project)/.test(ad))) {
        const y = o.yerel(), ctx = y.toolCtx({ signal, note }); if (t.confirm) { const neden = t.confirm(args); if (neden && !(await o.onay(`${ad}: ${neden}`, JSON.stringify(args, null, 1)))) return { ok: false, text: "onaylanmadı" }; }
        const r = await kes(Promise.resolve(t.run(args, ctx)), signal), text = typeof r === "string" ? r : r?.text || ""; return { ok: !/^HATA:/.test(text), text };
      }
      if (!pc) return { ok: false, text: "Bilgisayardaki Jarvis bağlı değil" }; const r = await kes(pc.api("/api/tools/call", { method: "POST", body: { name: ad, args, background: false, ...(this.izinli ? { dal: this.izinli } : {}) }, timeout: 3600e3 }), signal).catch((e) => ({ ok: false, text: /HTTP 404/.test(e.message) ? `“${ad}” bu bilgisayarda yok` : e.message })); return { ok: r.ok !== false && !/^HATA:/.test(r.text || ""), text: r.text || "" };
    },
    async ekran(ev) { const t = await o.ekran(ev); return String(t ?? ""); },
    /** Seslendirir ve söz bitene kadar bekler: sıradaki pencere sözün üstüne binmez */
    async soyle(text, { signal } = {}) {
      await o.tell(text, { aloud: true }); const bas = Date.now(), tahmin = Math.min(24e3, 700 + String(text).length * 62), en = Math.min(60e3, tahmin * 2 + 4000); let konustu = false;
      while (!signal?.aborted && Date.now() - bas < en) { const k = o.konusuyor?.(); if (k) konustu = true; else if (konustu || (k === false && Date.now() - bas > 2600) || Date.now() - bas > tahmin) break; await uyu(160, signal); }
    },
    sor: async (q) => q,          // dallar.js yanıtı bekleyen sorusunu buraya koyar (main.js bağlar)
    async dusun(prompt, { signal } = {}) {
      const y = o.yerel(), pc = o.pc(); if (!o.host && y?.router && (y.router.providers.some((p) => p.configured) || !pc)) { const r = await y.router.chat([{ role: "system", text: METIN }, { role: "user", text: prompt }], { tier: prompt.length > 1800 ? "smart" : "fast", signal }); return String(r.text || "").trim(); }
      if (!pc) throw new Error("Yapay zekâya ulaşılamadı: bilgisayardaki Jarvis bağlı değil"); const r = await kes(pc.api("/api/dal", { method: "POST", body: { action: "dusun", text: prompt, system: METIN }, timeout: 170e3 }), signal); if (r.error || !r.text) throw new Error(r.error || "yanıt gelmedi"); return String(r.text).trim();
    },
    async gorev(text, { signal, note } = {}) { const pc = o.pc(), y = o.yerel(); if (o.host || pc) { if (!o.host) return String(await kes(pc.task(text), signal)); const r = await this.arac("delegate_task", { task: text }, { signal, note }); if (!r.ok) throw new Error(r.text || "yapılamadı"); return r.text; } return String(await y.task(text, { signal, note })); },
    bildir: async (text) => { o.bildir(text); },
    async hava(yer) { const e = String(yer || "").trim(), c = o.care(); if (!e && c?.weather && Date.now() - (c.weather.t || 0) < 30 * 60e3) return c.weather; const q = e || (await c?.where?.()) || o.ev() || ""; if (!q) return null; if (!e) return (await homeWeather(q, {})) || c?.weather || null; depo.yer = q; return homeWeather(q, { store: depo }); },
    async ajanda() { const c = o.care(), pc = o.pc(); if (o.host && pc) { const a = await pc.api("/api/agenda", { timeout: 6000 }).catch(() => null); if (a) return (a.items || []).map((x) => ({ at: x.at * 1000, text: x.text })); } return ((o.host ? c?.items : c?.agenda?.items) || []).map((x) => ({ at: x.at, text: x.text })); },
    /** İnternetten ya da evdeki cihazdan veri → { metin, veri? }. PC bağlıysa o getirir (yerel ağ ve her site); telefon tek başınaysa yalnız izin veren https adresleri */
    async getir(url, { yontem = "GET", govde, signal } = {}) {
      const pc = o.pc(), ev = kunye(url); if (pc) { const r = await kes(pc.api("/api/dal", { method: "POST", body: { action: "getir", url, yontem, ...(govde !== undefined ? { govde } : {}), ...(this.izinli ? { id: this.izinli } : {}) }, timeout: yontem === "POST" ? 150e3 : 32e3 }), signal); if (!r.ok) throw new Error(r.hata || `${ev} ${r.durum} yanıtı verdi`); return { metin: r.metin || "", ...(r.veri !== undefined ? { veri: r.veri } : {}) }; }
      if (o.host) throw new Error("Jarvis'in sunucusuna ulaşılamadı"); if (/^http:/i.test(url) && globalThis.location?.protocol === "https:") throw new Error(`${ev} adresine yalnız bilgisayar bağlıyken ulaşabiliyorum`);
      if (yontem !== "GET" && !izinler().includes(ev)) { if (!(await o.onay(`Dal programı ${ev} adresine bilgi yollayacak. İzin veriyor musunuz?`, (typeof govde === "string" ? govde : JSON.stringify(govde ?? "")).slice(0, 600)))) throw new Error("onaylanmadı"); try { store?.setItem(IZ, JSON.stringify([...izinler(), ev].slice(-60))); } catch { /* kota */ } }
      const B = yontem === "GET" ? {} : typeof govde === "object" ? { body: JSON.stringify(govde), headers: { "Content-Type": "application/json" } } : { body: String(govde ?? ""), headers: { "Content-Type": "text/plain;charset=utf-8" } }; let r; try { r = await fetch(url, { method: yontem, signal: signal || undefined, ...B }); } catch { throw new Error(signal?.aborted ? "durduruldu" : `${ev} adresine telefondan ulaşılamadı; bilgisayar bağlıysa o getirir`); }
      if (!r.ok) throw new Error(`${ev} ${r.status} yanıtı verdi`); const metin = (await r.text()).slice(0, 2e5); let veri; try { veri = JSON.parse(metin); } catch { /* düz yazı */ } return { metin, ...(veri !== undefined ? { veri } : {}) };
    },
    /** Bilgisayarın o anki hâli: { ses, sessiz, parlaklik, karanlik, gece, wifi, mikrofon, calan }; yalnız istenenler */
    async durum(adlar = []) { const pc = o.pc(); return pc ? (await pc.api("/api/dal", { method: "POST", body: { action: "durum", adlar }, timeout: 15e3 })) || {} : {}; },
    /** Karta bağlı porttan son numarasından sonra gelen satırlar → { satir: [[no, yazı]], son } */
    async kartSatir({ port = "", hiz = 9600, son = 0 } = {}) { const pc = o.pc(); if (!pc) throw new Error("Karttan veri okumak için bilgisayar bağlı olmalı"); const r = await pc.api("/api/dal", { method: "POST", body: { action: "kart", port, hiz, son }, timeout: 12e3 }); if (r.hata) throw new Error(r.hata); return r; },
    sistem() { if (!sis || Date.now() - sisT > 900) { sisT = Date.now(); sis = this.sistemOku(); sis.catch(() => { sis = null; }); } return sis; },   // panelin parçaları aynı anda sorunca bir kez okunur
    async sistemOku() {
      const pc = o.pc(), s = pc ? await pc.api("/api/stats", { timeout: 8000 }).catch(() => null) : null; if (o.host || s) return s || {}; const c = o.care(); if (c?.battery) return { battery: c.battery };
      try { const b = await navigator.getBattery?.(); if (b) return { battery: { percent: Math.round(b.level * 100), plugged: b.charging } }; } catch { /* iPhone pil bilgisini vermez */ } return {};
    },
    /** Ekrandaki projenin gerçek değerleri; hacim çizilen parçaların geometrisinden (cm³) */
    async proje() { const b = o.bench?.(), p = b?.prj; if (!p) return null; const sc = b.sc, h = sc?.cm3?.() || 0, G = b.govde?.() || null; return { ad: p.name, ...(G?.cm3 ? { govde: G.cm3, agirlik: G.gram, dayanim: G.mpa } : {}), parca: sc ? sc.parts.length : (p.code || []).length, olcu: sc ? b.dims() : "", hacim: h ? Math.round(h * 10) / 10 : "", kart: p.circuit?.board || p.net?.board || p.src?.board || "", adim: p.steps?.length || p.guide?.length || "", tur: p.kindName || "" }; },
    async pano() { if (this.var("clipboard_get")) { const r = await this.arac("clipboard_get", {}); if (r.ok) return /^\(?pano boş\)?$/i.test(r.text) ? "" : r.text; } if (!globalThis.navigator?.clipboard?.readText) throw new Error("Pano bu cihazda okunamıyor"); return navigator.clipboard.readText(); },
    async panoya(t) { if (this.var("clipboard_set")) { const r = await this.arac("clipboard_set", { text: t }); if (r.ok) return; } if (!globalThis.navigator?.clipboard?.writeText) throw new Error("Pano bu cihazda yazılamıyor"); await navigator.clipboard.writeText(t); },
    onay: (baslik, ayrinti) => o.onay(baslik, ayrinti),
  };
}

// ------------------------------------------------------------ kayıt yeri
/** PC penceresi: dallar çalışma klasöründeki .dal dosyalarıdır (dallar/…). Birden çok pencere açıksa bir ana yalnız biri sahip çıkar (al). */
export function depoPC(pc) {
  const post = (body) => pc().api("/api/dal", { method: "POST", body, timeout: 15e3 }); return { liste: async () => (await pc().api("/api/dal", { timeout: 9000 })).items, yaz: (r) => post({ action: "yaz", item: r }), sil: (id) => post({ action: "sil", id }), al: async (id, tetik, an, bosluk = 0) => !!(await post({ action: "al", id, tetik, an, bosluk })).ok, izin: (id) => post({ action: "izin", id }) };
}
const KEY = "jarvis.dal.v1", AT = "jarvis.dal.al.v1";
/** Telefon: cihazın belleği; PC bağlıyken iki taraf eşitlenir (en son değişen kazanır, silinenler de taşınır). */
export function depoYerel({ store = globalThis.localStorage, pc = () => null, simdi = () => Date.now() } = {}) {
  const oku = () => { try { const o = JSON.parse(store?.getItem(KEY) || "[]"); return Array.isArray(o) ? o : []; } catch { return []; } }, koy = (L) => { try { store?.setItem(KEY, JSON.stringify(L.slice(-400))); } catch { /* kota */ } }, bir = (r) => { const L = oku(), i = L.findIndex((x) => x.id === r.id); const { yalnizSon, ...x } = r; if (i >= 0) L[i] = { ...L[i], ...x }; else L.push(x); koy(L); };
  const d = {
    async liste() { await d.esitle().catch(() => {}); return oku().filter((r) => !r.silindi); }, async yaz(r) { bir(r); const p = pc(); if (p) p.api("/api/dal", { method: "POST", body: { action: "yaz", item: r }, timeout: 15e3 }).catch(() => {}); }, async sil(id) { bir({ id, silindi: true, kod: "", at: simdi() }); const p = pc(); if (p) p.api("/api/dal", { method: "POST", body: { action: "sil", id }, timeout: 15e3 }).catch(() => {}); },
    async al(id, tetik, an, bosluk = 0) { try { const o = JSON.parse(store?.getItem(AT) || "{}"), k = `${id}/${tetik}`; if (o[k] >= an || an - (o[k] || 0) < bosluk) return false; o[k] = an; const L = Object.entries(o); store?.setItem(AT, JSON.stringify(Object.fromEntries(L.slice(-120)))); } catch { /* kota */ } return true; },
    async esitle() { const p = pc(); if (!p) return false; const r = await p.api("/api/dal", { method: "POST", body: { action: "esitle", items: oku() }, timeout: 15e3 }); if (Array.isArray(r?.items)) { koy(r.items); return true; } return false; },
  }; return d;
}
