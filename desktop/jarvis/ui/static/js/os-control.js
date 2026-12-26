// Ekranın tek komut kapısı: Jarvis'in aracı (os_control), sesli/yazılı komut, komut satırı ve telefon aynı işlevi kullanır.
//  - Proje sahnesi ve panel komutları burada çalışır; pencere komutları Workshop.control'e geçer.
//  - Her komut gerçek sonucunu döndürür ("Mesafe Radar ekranda. ESP32 üzerinde 4 parça…"): Jarvis bunu söyler.

import { autoMode, setAutoMode } from "./os-director.js";
import { helpItems, parseVoice } from "./os-voice.js";
import { findProject } from "./os-projects.js";
import { isPhone } from "./os-deck.js";

const VIEWS = ["top", "front", "side", "iso"];
/** Ekran eylemlerinin Türkçe adı (aktivite ve günlük için). */
export const ACTION_TR = { open_app: "aç", close_window: "kapat", minimize_window: "küçült", restore_window: "geri getir", focus_window: "öne al", maximize_window: "büyüt", snap_window: "taşı", minimize_all: "hepsini küçült", arrange: "düzenle", switch_desktop: "masaüstü", move_to_desktop: "masaüstüne taşı", notify: "bildirim", notes: "bildirimler", fullscreen: "tam ekran", reset_layout: "yerleşimi sıfırla", second_screen: "2. monitör", glass: "saydamlık", projects: "projeler", project_open: "proje aç", project_view: "görünüm", project_part: "parça göster", project_paint: "boya", clear_screen: "temizle", keep_panels: "paneli tut", auto_panels: "otomatik panel", voice_help: "sesli komutlar", hands_free: "eller serbest", voice: "ses" };
const fail = (t) => { throw new Error(t); };
const isPanel = (t) => !t || /^(son |bu |açık )?panel(i|e)?$/i.test(t);

/**
 * d: { ws, bench, panels, director, deck, files(), tab(ad), handsFree(açık), voice(iş) }
 *  deck: Jarvis OS kapalıyken telefon sahnesi (os-deck.js) · files: o da kapalıysa (klasik görünüm) proje listesi · tab: telefonun alt sekmesi.
 */
export function screenControl(d) {
  const { ws, bench, panels, director } = d;
  const os = () => !!ws?.on, deck = () => (!os() && d.deck?.on() ? d.deck : null);
  const cmd = async (a, arg) => { const r = await bench.cmd(a, arg); if (!r?.ok) fail(r?.text || "yapılamadı"); return r.text; };
  /** Proje komutu gelince proje sahnesi göz önünde olsun. */
  const stage = () => {
    if (!os()) { if (!deck()) return d.files?.(); d.tab?.("chat"); return deck().scene(); }
    if (ws.vd > 2) ws.setDesk(2);
    const w = ws.wins.get(ws.vd === 2 ? "atolye" : "proje"); if (w?.hidden) ws.show(w.id, true);
  };
  /** Telefon sahnesindeki pencere ya da açık panel: önce sohbet sekmesine dönülür. */
  const page = (t) => { const id = deck()?.find(t); if (id) d.tab?.("chat"); return id || ""; };
  const ready = async () => { if (!bench.prj || !bench.list.length) await bench.refresh(); };

  /** Komutu uygular; sonuç metni (ya da sözü) döner. Pencere komutuysa undefined. */
  function control(ev = {}) {
    const a = String(ev.action || "").toLowerCase(), t = String(ev.target ?? "").trim(), m = String(ev.mode ?? "").trim();
    switch (a) {
      case "clear_screen": { const n = os() ? ws.closePanels() : panels.closeAll(); director?.clear(); return n ? n + " panel kapatıldı" : "açık panel yoktu"; }
      case "keep_panels": { const w = os() ? ws.lastPanel() : null, id = w ? w.id.replace(/^pn-/, "") : panels.last()?.p.id; if (!id) fail("Açık panel yok, efendim."); director?.keep(id); return "panel açık kalacak"; }
      case "auto_panels": { const on = /^(off|kapal[ıi]|kapat)$/i.test(m) ? "off" : /^(task|görev)/i.test(m) ? "task" : "all"; setAutoMode(on); if (on === "off") director?.clear(); d.onMode?.(on); return on === "off" ? "otomatik paneller kapalı" : "otomatik paneller açık"; }
      case "hands_free": { const on = !/^(off|kapal[ıi]|kapat)$/i.test(m); if (!d.handsFree) fail("Bu ekranda ayarlanamıyor, efendim."); return Promise.resolve(d.handsFree(on)).then((x) => x || (on ? "eller serbest açık" : "eller serbest kapalı")); }
      case "voice_help": panels.show({ id: "sesli-komutlar", kind: "list", title: "SESLE YAPABİLECEKLERİNİZ", items: helpItems(!!deck()).flatMap(([g, l]) => [{ label: g, status: "active" }, ...l.map((x) => ({ label: "“" + x + "”" }))]).slice(0, 40), note: "Düğmeye basmanız gerekmez: söylemeniz yeter." }); return "sesli komutlar ekranda";
      case "projects": return ready().then(() => { if (os()) { ws.setDesk(3); if (ws.wins.get("galeri")?.hidden) ws.show("galeri", true); } else if (deck()) { d.tab?.("chat"); deck().gallery(); } else d.files?.(); return cmd("list"); });
      case "project_open": return ready().then(async () => { const text = t === "next" || t === "prev" ? await cmd(t) : await cmd("open", t); stage(); return text; });
      case "project_view": return ready().then(async () => { const v = m || t; stage(); return VIEWS.includes(v) ? cmd("view", v) : cmd(v); });
      case "project_paint": return ready().then(async () => { const text = await cmd("paint", { color: String(ev.color || m || ""), part: t }); stage(); return text; });
      case "project_part": return ready().then(async () => { const text = await cmd("part", t); stage(); return text; });
      case "open_app":
        if (/^(projeler(im)?|proje galerisi|galeri)$/i.test(t)) return control({ action: "projects" });
        if (!deck()) return undefined;
        if (/^(sohbet|chat|mesajlar|comms|yazışma)$/i.test(t)) { d.tab?.("chat"); deck().setSize("mini"); return "sohbet açık"; }
        if (/^ekran$/i.test(t) && isPhone()) { d.tab?.("screen"); return "ekran sekmesi açık"; }
        if (/^(hızlı komut(lar)?|aktivite)$/i.test(t) && isPhone()) { d.tab?.("system"); return "sistem sekmesi açık"; }
        { const id = page(t); if (!id) return undefined; deck().open(id); return deck().name(id) + " ekranda"; }
      // telefonda "tam ekran": sahne sohbetin yerini de kaplar
      case "fullscreen": if (!deck()) return undefined; deck().max(deck().size !== "full"); return deck().size === "full" ? "sahne tam boy" : "sohbet geri geldi";
      case "focus_window": { if (!deck()) return undefined; if (/^(next|prev)$/.test(t)) { d.tab?.("chat"); return deck().name(deck().step(t === "next" ? 1 : -1)) + " ekranda"; } return control({ action: "open_app", target: t }); }
      // Jarvis OS kapalıyken "paneli kapat/büyüt/küçült": sahnedeki ya da sohbetteki son panel
      case "close_window": case "minimize_window": if (os()) return undefined; if (!isPanel(t)) { const id = page(t); if (!id) return undefined; if (deck().pages.has(id)) panels.close(id, { soft: true }); else deck().scene(); return "kapatıldı"; } { const e = panels.last(); if (!e) fail("Açık panel yok, efendim."); panels.close(e.p.id, { soft: true }); return "kapatıldı: " + e.p.title; }
      case "maximize_window": if (os()) return undefined; if (!isPanel(t)) { const id = page(t); if (!id) return undefined; deck().open(id); deck().max(true); return "büyütüldü: " + deck().name(id); } { const e = panels.last(); if (!e) fail("Açık panel yok, efendim."); if (deck()) { deck().max(true); deck().show(e, { by: "user" }); } else panels.fullscreen(e); return "büyütüldü: " + e.p.title; }
      case "restore_window": if (os() || (!isPanel(t) && !page(t))) return undefined; if (deck()?.size === "full") { deck().max(false); return "eski boyutunda"; } return panels.exitFull() ? "eski boyutunda" : fail("Büyütülmüş panel yok, efendim.");
      // PC'nin masaüstleri telefonda sahnedir: ana, proje (tam boy), projeler, veri
      case "switch_desktop": if (!deck()) return os() ? undefined : fail("Bu ekranda pencere düzeni yok, efendim."); return ready().then(() => { d.tab?.("chat"); return deck().desk(+ev.n || +t || 1); });
      case "minimize_all": case "reset_layout": case "arrange": if (!deck()) return os() ? undefined : fail("Bu ekranda pencere düzeni yok, efendim."); d.tab?.("chat"); if (a !== "minimize_all") deck().setSize("half"); deck().scene(); return a === "minimize_all" ? "yalnız proje sahnesi" : "sahne ilk düzeninde";
      case "snap_window": case "move_to_desktop": if (os()) return undefined; return fail(deck() ? "Bu ekranda pencereler kendiliğinden yerleşir, efendim; büyütüp küçültebilir, birinden ötekine geçebilirsiniz." : "Bu ekranda pencere düzeni yok, efendim.");
      case "notes": if (os()) return undefined; return fail("Bildirim listesi PC'deki Jarvis OS ekranında, efendim.");
      case "second_screen": if (os() || !isPhone()) return undefined; return fail("İkinci monitör PC'de açılır, efendim.");
      case "list": if (!deck()) return undefined; return "sahnedeki pencereler: " + deck().order().map((id) => deck().name(id)).join(", ");
    }
    return undefined;
  }

  /** Her komut için söz: önce sahne/panel, sonra pencereler. */
  const run = async (ev) => String((await (control(ev) ?? ws.control(ev))) ?? "tamam");

  /** "Cartesia'ya geç", "klon sesimi kullan", "daha yavaş konuş": bu cihazdaki Jarvis'in sesi (voice-control.js). */
  async function voice(c) {
    const [action, engine = ""] = c.mode.split(":"), t = c.target || "", r = await d.voice?.({ action, engine, voice: action === "speed" ? "" : t, speed: action === "speed" ? t : "", where: c.n === 1 ? "live" : "" });
    // öyle bir ses yok: söz belki başka bir şey istiyordu, yapay zekâ yanıtlasın
    return !r || (!r.ok && action === "use" && !engine && /bulamadım/.test(r.text) && !/klon/.test(t)) ? null : { text: r.text, cmd: c, ok: r.ok };
  }

  /** Söylenen/yazılan cümle ekran komutuysa uygular → { text, cmd }; değilse null (istek yapay zekâya gider). */
  async function say(text) {
    const c = parseVoice(text, { project: (q) => findProject(bench.list, q) >= 0, part: (q) => !!bench.findPart(q), stage: () => !!bench.sc, focus: () => true, deck: () => !!deck() }); if (!c) return null;
    if (c.action === "voice") return voice(c);
    try { const r = await run(c); return { text: c.say || cap(r), cmd: c, ok: true }; } catch (e) { return { text: cap(e.message), cmd: c, ok: false }; }
  }

  /** Jarvis'e bildirilen ekran durumu: "bunu parçala", "ekrandaki proje" gibi sözleri anlayabilsin. */
  function state() {
    const p = bench.prj && !bench.prj.sample ? bench.prj : null;
    return {
      os: os(), deck: !!deck(), desk: os() ? ws.vd : 0, auto: autoMode(), focus: document.hasFocus?.() !== false, visible: document.visibilityState !== "hidden",
      project: p ? { name: p.name, summary: bench.summary(), parts: bench.items().map((x) => x.name).slice(0, 24) } : null,
      projects: bench.list.slice(0, 30).map((x) => x.name), panels: panels.open().map((e) => e.p.title).slice(0, 8),
    };
  }
  return { control, run, say, state };
}

const cap = (s) => { s = String(s || "").trim(); s = s.charAt(0).toLocaleUpperCase("tr") + s.slice(1); return /[.!?…”]$/.test(s) ? s : s + "."; };
