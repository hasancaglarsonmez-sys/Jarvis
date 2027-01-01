// Dal'ı uygulamaya bağlar: köprü + kayıt + zamanlama, uygulamanın olayları (proje bitti, internet kesildi…) ve PC'den gelen istekler (sohbet, yapay zekâ aracı).

import { PanoDepo } from "./canli.js";
import { Dallar } from "./dallar.js";
import { depoPC, depoYerel, kopruKur } from "./kopru.js";

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
/** Bu telefonun kimliği: burada kurulan dalların saati burada gelir */
function cihazKimligi(store = globalThis.localStorage) { try { let k = store.getItem("jarvis.dal.cihaz"); if (!k) store.setItem("jarvis.dal.cihaz", (k = "tel-" + Math.random().toString(36).slice(2, 8))); return k; } catch { return "tel"; } }

/**
 * o: köprünün istedikleri (kopru.js) + { akis() → proje akışı (akis-bagla.js), care(), canli() → Canlı Mod açık mı, dinle() → mikrofonu aç, sonuc(id, veri), haber() → ekran durumu değişti }
 */
export function dalKur(o) {
  const h = kopruKur(o), pc = () => o.pc(), cihaz = o.host ? "pc" : cihazKimligi();
  const d = new Dallar({ h, cihaz, depo: o.host ? depoPC(pc) : depoYerel({ pc }), soyle: (t, x) => o.tell(t, x), hitap: o.hitap, bosta: () => o.care()?.idle?.() ?? 0, pil: () => (o.host ? o.care()?.stats?.battery : o.care()?.battery) || null, pcVar: () => !!pc(), pano: new PanoDepo(o.store), pcDurum: o.pcDurum });
  const esitle = () => h.hafiza.esitle().catch(() => {}); if (typeof addEventListener === "function") for (const k of ["pagehide", "beforeunload"]) addEventListener(k, () => { for (const c of d.canlilar.values()) c.sakla(); d.o.pano.bas(); });
  // soru: önce yanıt beklenmeye başlanır, sonra Jarvis sorar; sözü bitince mikrofon açılır
  h.sor = async (q, x = {}) => { const y = d.sor(q, x); h.soyle(q, x).then(() => { if (d.bekleyen && !x.signal?.aborted && !o.canli()) o.dinle?.(); }).catch(() => {}); return y; };
  d.on((ev) => { if (ev.tur === "liste") o.haber?.(); });
  let duyulan = "", duyT = 0;
  return Object.assign(d, {
    kopru: h,
    async ac_() { for (let i = 0; i < 4; i++) { try { await d.yukle(); break; } catch (e) { if (i === 3) console.warn("Dallar yüklenemedi:", e.message); await bekle(2500); } } h.araclar(); esitle(); d.basla(); setInterval(() => { d.yukle().catch(() => {}); esitle(); }, 5 * 60e3); if (typeof addEventListener === "function") { addEventListener("online", () => d.olay("internet geldi")); addEventListener("offline", () => d.olay("internet gitti")); } },
    /** Uygulamadan geçen her olay: dalları başlatanlar ayıklanır */
    olayGeldi(ev, from) {
      if (ev.type === "tool_end" && ev.name === "make_project" && ev.ok !== false) d.olay("proje bitti", ev.project || ""); else if (ev.type === "job" && (ev.state === "done" || ev.state === "failed")) d.olay(ev.state === "done" ? "görev bitti" : "görev olmadı", ev.title || "");
      else if (ev.type === "dal_changed" && from === "pc") d.yukle().catch(() => {}); else if (ev.type === "dal_hafiza" && from === "pc") h.hafiza.birles(ev.items);
      else if (ev.type === "live_transcript" && ev.role === "user" && d.bekleyen) { duyulan += ev.text; clearTimeout(duyT); duyT = setTimeout(() => { const t = duyulan.trim(); duyulan = ""; if (t) d.yanit(t); }, 1100); }   // Canlı Mod: sorunun yanıtı konuşmanın dökümünden
    },
    /** PC'den gelen istek: "bu söz bir dal mı?" (dal_match) ya da yapay zekânın aracı (dal_step). Açık pencerelerden yalnız biri yapar. */
    async istek(ev) {
      try {
        if (o.host && ev.id) { if (document.hidden) await bekle(140); else if (!document.hasFocus()) await bekle(35); if (!(await pc().api("/api/dal", { method: "POST", body: { action: "al", id: "istek", tetik: ev.id, an: 1 }, timeout: 4000 })).ok) return; }
        if (ev.type === "proje_step") { o.sonuc(ev.id, await o.akis().arac(ev)); return; }
        if (ev.type === "dal_match" && ev.faz === 1) { const r = await o.akis?.()?.soyle(ev.text, { sesli: ev.kaynak === "voice" }).catch((e) => { console.warn("Proje akışı:", e); return null; }); if (r) { o.sonuc(ev.id, { al: true, ok: r.ok !== false, text: r.text || "" }); return; } }   // proje konuşması: not, malzeme, render, boya, üretim
        if (!d.hazir) await d.yukle().catch(() => {}); if (ev.type === "dal_match") { const r = await d.soyle(ev.text, ev.faz === 3 ? { faz: 2, tek: true } : { faz: ev.faz || 0 }); o.sonuc(ev.id, r ? { al: true, ok: r.ok !== false, text: r.text || "" } : { al: false }); return; }
        o.sonuc(ev.id, await d.arac(ev));
      } catch (e) { o.sonuc(ev.id, ev.type === "dal_match" ? { al: false } : { ok: false, text: e.message || String(e) }); }
    },
  });
}
