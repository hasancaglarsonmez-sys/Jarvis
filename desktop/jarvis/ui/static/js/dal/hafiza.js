// Hafıza: Dal programlarının sakladığı değerler ("artır su 1", {hafıza.su}, yapılacaklar). Bütün programlar ve cihazlar ortak kullanır, kapanınca kaybolmaz.
// Her değer yazıldığı anla saklanır; PC bağlıysa iki taraf eşitlenir, en son yazılan kazanır. Saf mantık (Node testleri).

import { sade, sayi, yazi } from "./deger.js";
import { yolBul } from "./parca.js";

const KEY = "jarvis.dal.hafiza.v1", EN = 400, k_ = (ad) => sade(ad).trim().replace(/\s+/g, "_"), metin = (x) => (x && typeof x === "object" ? x.m ?? "" : x);

export class Hafiza {
  /** store: localStorage · pc() → bağlı PC (api) | null · simdi() */
  constructor({ store = globalThis.localStorage, pc = () => null, simdi = () => Date.now() } = {}) {
    this.store = store; this.pc = pc; this.simdi = simdi; this.L = {}; this.dinleyen = new Set(); this.yeni = new Set(); try { const o = JSON.parse(store?.getItem(KEY) || "{}"); if (o && typeof o === "object" && !Array.isArray(o)) this.L = o; } catch { /* bozuk kayıt */ }
  }
  on(fn) { this.dinleyen.add(fn); return () => this.dinleyen.delete(fn); }
  haber(k) { for (const fn of this.dinleyen) { try { fn(k); } catch (e) { console.error("hafıza:", e); } } }
  /** Saklanan değer (sayı, yazı ya da liste); yoksa undefined */
  al(ad) { const x = this.L[k_(ad)]; return x && !x.x ? x.v : undefined; }
  /** {hafıza.alışveriş}, {hafıza.alışveriş.sayı}: listenin işaretlenmemişleri */
  goster(yol) { const [a, ...r] = String(yol).split("."), v = this.al(a), L = Array.isArray(v) ? v.filter((x) => !x?.ok).map(metin) : v; return r.length ? yolBul(L, r.join(".")) ?? "" : L ?? ""; }
  adlar() { return Object.values(this.L).filter((x) => !x.x).map((x) => x.ad); }
  koy(ad, x) { const k = k_(ad); if (!k) return; this.L[k] = { ad: this.L[k]?.ad || String(ad).trim(), ...x, t: Math.max(this.simdi(), (this.L[k]?.t || 0) + 1) }; const A = Object.keys(this.L); if (A.length > EN) for (const q of A.sort((p, q) => this.L[p].t - this.L[q].t).slice(0, A.length - EN)) delete this.L[q]; this.sakla(); this.yeni.add(k); this.haber(k); this.gonderSoon(); }
  sakla() { try { this.store?.setItem(KEY, JSON.stringify(this.L)); } catch { /* kota */ } }
  async yaz(ad, v) { this.koy(ad, { v: v === undefined ? "" : v }); return v; }
  async artir(ad, n = 1) { const s = this.al(ad), v = +((sayi(s) ?? 0) + n).toFixed(6); this.koy(ad, { v }); return v; }
  liste(ad) { const v = this.al(ad); return Array.isArray(v) ? [...v] : v === undefined || v === "" ? [] : yazi(v).split(/\n+/).filter(Boolean); }
  async ekle(ad, v) { const L = this.liste(ad), t = yazi(v).trim(); if (t && !L.some((x) => sade(metin(x)) === sade(t) && !x?.ok)) L.push(t); this.koy(ad, { v: L.slice(-300) }); return L; }
  /** Listedeki satırı işaretler, değiştirir ya da siler (yapılacaklar) */
  async satir(ad, i, { ok, m, sil } = {}) { const L = this.liste(ad); if (!(i in L)) return L; if (sil) L.splice(i, 1); else { const x = L[i], y = { m: m ?? metin(x), ok: ok ?? !!x?.ok }; L[i] = y.ok ? { m: y.m, ok: true } : y.m; } this.koy(ad, { v: L }); return L; }
  async cikar(ad, v) { const q = sade(yazi(v)).trim(), L = this.liste(ad), i = L.findIndex((x) => sade(metin(x)) === q), j = i >= 0 ? i : L.findIndex((x) => sade(metin(x)).includes(q)); return j < 0 ? "" : (await this.satir(ad, j, { sil: true }), metin(L[j])); }
  async sil(ad) { const k = k_(ad); if (this.L[k] && !this.L[k].x) this.koy(ad, { v: undefined, x: 1 }); }

  // ------------------------------------------------------------ öbür cihazlar
  /** Dışarıdan gelen değerler: yeni olan kazanır → değişenler */
  birles(o) { const D = []; for (const [k, x] of Object.entries(o || {})) if (x && typeof x === "object" && (x.t || 0) > (this.L[k]?.t || 0)) { this.L[k] = { ad: x.ad || k, v: x.v, t: x.t, ...(x.x ? { x: 1 } : {}) }; D.push(k); } if (D.length) { this.sakla(); for (const k of D) this.haber(k); } return D; }
  gonderSoon() { clearTimeout(this.gT); this.gT = setTimeout(() => this.gonder().catch(() => {}), 250); this.gT?.unref?.(); }
  async gonder() { const p = this.pc(); if (!p || !this.yeni.size) return; const A = [...this.yeni], o = Object.fromEntries(A.map((k) => [k, this.L[k]]).filter(([, x]) => x)); this.yeni.clear(); try { this.birles((await p.api("/api/dal", { method: "POST", body: { action: "hafiza", items: o }, timeout: 15e3 })).items); } catch (e) { for (const k of A) this.yeni.add(k); throw e; } }
  /** Açılışta ve PC bağlanınca: iki tarafın hepsi karşılaştırılır */
  async esitle() { const p = this.pc(); if (!p) return false; const r = await p.api("/api/dal", { method: "POST", body: { action: "hafiza", items: this.L, hepsi: true }, timeout: 15e3 }); this.yeni.clear(); this.birles(r.items); return true; }
}
export { metin as satirMetni };
