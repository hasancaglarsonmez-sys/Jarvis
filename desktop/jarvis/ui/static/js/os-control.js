// Ekranın tek komut kapısı: Jarvis'in aracı (os_control), sesli/yazılı komut, komut satırı ve telefon aynı işlevi kullanır.
//  - Proje sahnesi ve panel komutları burada çalışır; pencere komutları Workshop.control'e geçer.
//  - Her komut gerçek sonucunu döndürür ("Mesafe Radar ekranda. ESP32 üzerinde 4 parça…"): Jarvis bunu söyler.

import { autoMode, setAutoMode } from "./os-director.js";
import { helpItems, parseVoice } from "./os-voice.js";
import { findProject } from "./os-projects.js";

const VIEWS = ["top", "front", "side", "iso"];
/** Ekran eylemlerinin Türkçe adı (aktivite ve günlük için). */
export const ACTION_TR = { open_app: "aç", close_window: "kapat", minimize_window: "küçült", restore_window: "geri getir", focus_window: "öne al", maximize_window: "büyüt", snap_window: "taşı", minimize_all: "hepsini küçült", arrange: "düzenle", switch_desktop: "masaüstü", move_to_desktop: "masaüstüne taşı", notify: "bildirim", notes: "bildirimler", fullscreen: "tam ekran", reset_layout: "yerleşimi sıfırla", second_screen: "2. monitör", glass: "saydamlık", projects: "projeler", project_open: "proje aç", project_view: "görünüm", project_part: "parça göster", project_paint: "boya", clear_screen: "temizle", keep_panels: "paneli tut", auto_panels: "otomatik panel", voice_help: "sesli komutlar", hands_free: "eller serbest" };
const fail = (t) => { throw new Error(t); };
const isPanel = (t) => !t || /^(son |bu |açık )?panel(i|e)?$/i.test(t);

/**
 * d: { ws, bench, panels, director, deck, files(), handsFree(açık) }
 *  deck: Jarvis OS kapalıyken telefon sahnesi (os-deck.js) · files: o da kapalıysa (klasik görünüm) proje listesi.
 */
export function screenControl(d) {
  const { ws, bench, panels, director } = d;
  const os = () => !!ws?.on, deck = () => (!os() && d.deck?.on() ? d.deck : null);
  const cmd = async (a, arg) => { const r = await bench.cmd(a, arg); if (!r?.ok) fail(r?.text || "yapılamadı"); return r.text; };
  /** Proje komutu gelince proje sahnesi göz önünde olsun. */
  const stage = () => {
    if (!os()) return deck() ? deck().scene() : d.files?.();
    if (ws.vd > 2) ws.setDesk(2);
    const w = ws.wins.get(ws.vd === 2 ? "atolye" : "proje"); if (w?.hidden) ws.show(w.id, true);
  };
  const ready = async () => { if (!bench.prj || !bench.list.length) await bench.refresh(); };

  /** Komutu uygular; sonuç metni (ya da sözü) döner. Pencere komutuysa undefined. */
  function control(ev = {}) {
    const a = String(ev.action || "").toLowerCase(), t = String(ev.target ?? "").trim(), m = String(ev.mode ?? "").trim();
    switch (a) {
      case "clear_screen": { const n = os() ? ws.closePanels() : panels.closeAll(); director?.clear(); return n ? n + " panel kapatıldı" : "açık panel yoktu"; }
      case "keep_panels": { const w = os() ? ws.lastPanel() : null, id = w ? w.id.replace(/^pn-/, "") : panels.last()?.p.id; if (!id) fail("Açık panel yok, efendim."); director?.keep(id); return "panel açık kalacak"; }
      case "auto_panels": { const on = /^(off|kapal[ıi]|kapat)$/i.test(m) ? "off" : /^(task|görev)/i.test(m) ? "task" : "all"; setAutoMode(on); if (on === "off") director?.clear(); d.onMode?.(on); return on === "off" ? "otomatik paneller kapalı" : "otomatik paneller açık"; }
      case "hands_free": { const on = !/^(off|kapal[ıi]|kapat)$/i.test(m); if (!d.handsFree) fail("Bu ekranda ayarlanamıyor, efendim."); return Promise.resolve(d.handsFree(on)).then((x) => x || (on ? "eller serbest açık" : "eller serbest kapalı")); }
      case "voice_help": panels.show({ id: "sesli-komutlar", kind: "list", title: "SESLE YAPABİLECEKLERİNİZ", items: helpItems().flatMap(([g, l]) => [{ label: g, status: "active" }, ...l.map((x) => ({ label: "“" + x + "”" }))]).slice(0, 40), note: "Düğmeye basmanız gerekmez: söylemeniz yeter." }); return "sesli komutlar ekranda";
      case "projects": return ready().then(() => { if (os()) { ws.setDesk(3); if (ws.wins.get("galeri")?.hidden) ws.show("galeri", true); } else if (deck()) deck().gallery(); else d.files?.(); return cmd("list"); });
      case "project_open": return ready().then(async () => { const text = t === "next" || t === "prev" ? await cmd(t) : await cmd("open", t); stage(); return text; });
      case "project_view": return ready().then(async () => { const v = m || t; stage(); return VIEWS.includes(v) ? cmd("view", v) : cmd(v); });
      case "project_paint": return ready().then(async () => { const text = await cmd("paint", { color: String(ev.color || m || ""), part: t }); stage(); return text; });
      case "project_part": return ready().then(async () => { const text = await cmd("part", t); stage(); return text; });
      case "open_app":
        if (/^(projeler(im)?|proje galerisi|galeri)$/i.test(t)) return control({ action: "projects" });
        if (deck() && /^(sohbet|chat|mesajlar|comms|yazışma)$/i.test(t)) { deck().setSize("mini"); return "sohbet açık"; }
        return undefined;
      // telefonda "tam ekran": sahne sohbetin yerini de kaplar
      case "fullscreen": if (!deck()) return undefined; deck().max(deck().size !== "full"); return deck().size === "full" ? "sahne tam boy" : "sohbet geri geldi";
      case "focus_window": if (!deck() || !/^(next|prev)$/.test(t)) return undefined; deck().step(t === "next" ? 1 : -1); return "sahne değişti";
      // Jarvis OS kapalıyken "paneli kapat/büyüt/küçült": sahnedeki ya da sohbetteki son panel
      case "close_window": case "minimize_window": if (os() || !isPanel(t)) return undefined; { const e = panels.last(); if (!e) fail("Açık panel yok, efendim."); panels.close(e.p.id, { soft: true }); return "kapatıldı: " + e.p.title; }
      case "maximize_window": if (os() || !isPanel(t)) return undefined; { const e = panels.last(); if (!e) fail("Açık panel yok, efendim."); if (deck()) { deck().max(true); deck().show(e, { by: "user" }); } else panels.fullscreen(e); return "büyütüldü: " + e.p.title; }
      case "restore_window": if (os() || !isPanel(t)) return undefined; if (deck()?.size === "full") { deck().max(false); return "eski boyutunda"; } return panels.exitFull() ? "eski boyutunda" : fail("Büyütülmüş panel yok, efendim.");
      case "switch_desktop": case "arrange": case "snap_window": case "reset_layout": case "minimize_all": case "notes": if (os()) return undefined; return fail("Bu ekranda pencere düzeni yok, efendim.");
    }
    return undefined;
  }

  /** Her komut için söz: önce sahne/panel, sonra pencereler. */
  const run = async (ev) => String((await (control(ev) ?? ws.control(ev))) ?? "tamam");

  /** Söylenen/yazılan cümle ekran komutuysa uygular → { text, cmd }; değilse null (istek yapay zekâya gider). */
  async function say(text) {
    const c = parseVoice(text, { project: (q) => findProject(bench.list, q) >= 0, part: (q) => !!bench.findPart(q), stage: () => !!bench.sc, focus: () => true }); if (!c) return null;
    try { const r = await run(c); return { text: c.say || cap(r), cmd: c, ok: true }; } catch (e) { return { text: cap(e.message), cmd: c, ok: false }; }
  }

  /** Jarvis'e bildirilen ekran durumu: "bunu parçala", "ekrandaki proje" gibi sözleri anlayabilsin. */
  function state() {
    const p = bench.prj && !bench.prj.sample ? bench.prj : null;
    return {
      os: os(), desk: os() ? ws.vd : 0, auto: autoMode(), focus: document.hasFocus?.() !== false, visible: document.visibilityState !== "hidden",
      project: p ? { name: p.name, summary: bench.summary(), parts: bench.items().map((x) => x.name).slice(0, 24) } : null,
      projects: bench.list.slice(0, 30).map((x) => x.name), panels: panels.open().map((e) => e.p.title).slice(0, 8),
    };
  }
  return { control, run, say, state };
}

const cap = (s) => { s = String(s || "").trim(); s = s.charAt(0).toLocaleUpperCase("tr") + s.slice(1); return /[.!?…”]$/.test(s) ? s : s + "."; };
