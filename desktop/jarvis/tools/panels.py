"""Jarvis'in kendi açtığı ekran panelleri (Jarvis OS).

Jarvis bir şeyi konuşarak anlatmak yerine göstermek daha iyiyse (karşılaştırma, adımlar, sayılar,
akış, kod, parça listesi, şema) `show_panel` ile ekranda bir panel açar. Arayüz paneli Jarvis OS'ta
boş bir yere yerleşen pencere olarak, telefonda ya da klasik görünümde sohbette kart olarak çizer.
Ayrıntılı biçim düzeltmesi arayüzde (js/panel-spec.js) yapılır; burada yalnızca boyut sınırları
uygulanır ve modele kısa bir özet döner."""

from __future__ import annotations

import re
import time
import unicodedata
from typing import Any, Literal

from .registry import ToolResult, tool

CAT = "meta"

KINDS = {
    "text": "METİN", "list": "LİSTE", "table": "TABLO", "chart": "GRAFİK", "stats": "GÖSTERGE",
    "timeline": "ZAMAN ÇİZELGESİ", "graph": "AKIŞ ŞEMASI", "code": "KOD", "blueprint": "ŞEMA",
    "sphere": "KÜRE", "media": "MEDYA",
}
SCREENS = {"main": 1, "second": 2, "1": 1, "2": 2, 1: 1, 2: 2}
MEDIA_MAX = 12
SHAPES = ["auto", "model", "core", "drone", "rocket", "rover", "arm", "gear", "chip"]
POSITIONS = ["auto", "left", "right", "center", "full"]
LIMITS = {"text": 2400, "code": 12000, "items": 40, "columns": 12, "rows": 80, "labels": 60,
          "series": 6, "edges": 60}

ITEM_SCHEMA = {
    "type": "object",
    "properties": {
        "label": {"type": "string", "description": "satır / gösterge / adım adı"},
        "value": {"type": "string", "description": "değer, ör. '37%', '11,2', '2 gün'"},
        "note": {"type": "string", "description": "kısa açıklama"},
        "status": {"type": "string", "enum": ["done", "active", "pending", "warn", "fail", "skip"],
                   "description": "liste/zaman çizelgesi durumu"},
        "max": {"type": "number", "description": "gösterge en büyük değeri (yüzde halkası için)"},
        "unit": {"type": "string"},
        "start": {"type": "number", "description": "zaman çizelgesi başlangıcı"},
        "end": {"type": "number", "description": "zaman çizelgesi bitişi"},
        "progress": {"type": "number", "description": "0..100 ilerleme"},
    },
    "required": ["label"],
}
SERIES_SCHEMA = {
    "type": "object",
    "properties": {
        "name": {"type": "string"},
        "values": {"type": "array", "items": {"type": "number"}},
    },
    "required": ["values"],
}

_TR = str.maketrans({"ı": "i", "İ": "i", "ş": "s", "Ş": "s", "ğ": "g", "Ğ": "g", "ü": "u", "Ü": "u",
                     "ö": "o", "Ö": "o", "ç": "c", "Ç": "c"})


def panel_id(value: str, title: str = "") -> str:
    """Kararlı panel kimliği: verilen id ya da başlıktan (Türkçe harfler sadeleşir)."""
    s = (value or title or "").translate(_TR)
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9_-]+", "-", s).strip("-")[:32].strip("-")
    return s or "panel-" + format(int(time.time() * 1000) % 46656, "x")


def _s(v: Any, n: int) -> str:
    return str(v if v is not None else "").strip()[:n]


def _strs(v: Any, n: int, each: int = 240) -> list[str]:
    if isinstance(v, str):
        v = [x for x in v.splitlines() if x.strip()]
    if not isinstance(v, list):
        return []
    return [_s(x, each) for x in v[:n] if x is not None and str(x).strip()]


def _items(v: Any) -> list:
    if isinstance(v, str):
        v = [x for x in v.splitlines() if x.strip()]
    if not isinstance(v, list):
        return []
    out = []
    for it in v[:LIMITS["items"]]:
        if isinstance(it, dict):
            out.append({k: (_s(x, 200) if isinstance(x, str) else x) for k, x in it.items()
                        if k in ITEM_SCHEMA["properties"] or k in ("num", "group", "code")})
        elif it is not None and str(it).strip():
            out.append(_s(it, 240))
    return out


def normalize(kind: str, title: str, **f) -> dict:
    """Arayüze gidecek ham panel (boyut sınırlı). Biçim düzeltmesi arayüzde yapılır."""
    kind = kind if kind in KINDS else "text"
    p: dict[str, Any] = {"id": panel_id(f.get("id", ""), title), "kind": kind, "title": _s(title, 70)}
    for k in ("subtitle", "note"):
        if f.get(k):
            p[k] = _s(f[k], 200)
    if f.get("position") in POSITIONS:
        p["position"] = f["position"]
    text = f.get("text") or ""
    if text:
        p["text"] = str(text)[: LIMITS["code" if kind == "code" else "text"]]
    if f.get("items"):
        p["items"] = _items(f["items"])
    if f.get("columns"):
        p["columns"] = _strs(f["columns"], LIMITS["columns"], 40)
    if f.get("rows"):
        rows = f["rows"]
        if isinstance(rows, str):
            rows = rows.splitlines()
        p["rows"] = [r[: LIMITS["columns"]] if isinstance(r, list) else _s(r, 600)
                     for r in (rows if isinstance(rows, list) else [])[: LIMITS["rows"]]]
    if f.get("labels"):
        p["labels"] = _strs(f["labels"], LIMITS["labels"], 30)
    if f.get("series"):
        ser = []
        for s in (f["series"] if isinstance(f["series"], list) else [])[: LIMITS["series"]]:
            if isinstance(s, dict):
                ser.append({"name": _s(s.get("name", ""), 30),
                            "values": list(s.get("values") or s.get("data") or [])[: LIMITS["labels"]]})
            elif isinstance(s, (int, float)):
                ser.append(s)
        if ser and all(isinstance(x, (int, float)) for x in ser):
            ser = [{"name": "", "values": ser}]
        p["series"] = ser
    if f.get("values"):
        p["values"] = list(f["values"])[: LIMITS["labels"]]
    if f.get("edges"):
        p["edges"] = _strs(f["edges"], LIMITS["edges"], 200)
    for k in ("chart", "shape", "lang", "unit"):
        if f.get(k):
            p[k] = _s(f[k], 30)
    if f.get("screen") in SCREENS:
        p["screen"] = SCREENS[f["screen"]]
    if kind == "media":
        p["media"] = "video" if f.get("media") == "video" else "image"
        if f.get("query"):
            p["query"] = _s(f["query"], 120)
        urls = [str(u).strip()[:600] for u in (f.get("urls") or []) if isinstance(u, str)]
        p["urls"] = [u for u in urls if re.match(r"https?://[^\s]+$", u)][:MEDIA_MAX]
    return p


def summary(p: dict) -> str:
    """Modele dönen kısa özet (panelin ne gösterdiği)."""
    k = p["kind"]
    parts = []
    if p.get("rows"):
        parts.append(f"{len(p['rows'])} satır")
    if p.get("columns"):
        parts.append(f"{len(p['columns'])} sütun")
    if p.get("items"):
        parts.append(f"{len(p['items'])} öğe")
    if p.get("series"):
        parts.append(f"{len(p['series'])} seri")
    if p.get("edges"):
        parts.append(f"{len(p['edges'])} bağlantı")
    if k == "code" and p.get("text"):
        parts.append(f"{p['text'].count(chr(10)) + 1} satır kod")
    extra = f" ({', '.join(parts)})" if parts else ""
    return f"Panel ekranda açıldı: id={p['id']} · {KINDS[k]} · \"{p['title']}\"{extra}."


@tool("""Ekranda bir PANEL açar (Jarvis OS'ta pencere, telefonda sohbet kartı). Bir şeyi göstermek
anlatmaktan iyiyse KENDİLİĞİNDEN kullan: karşılaştırma → table; adımlar/kontrol listesi → list;
sayılar/ölçümler → stats; zaman içindeki değerler → chart; plan/takvim → timeline; bağlantılar,
veri akışı, devre/ağ yapısı → graph (edges: "A -> B -> C: etiket"); kod → code (text=kod, lang);
cihaz/proje şeması → blueprint (shape: drone, rocket, rover, arm, gear, chip, core; 3D model
gösterildiyse "model"; items = parça etiketleri); kısa duyuru → text. Aynı id ile çağırmak paneli
günceller (ör. adım durumu). Sesli yanıtta panelin içeriğini tekrar okuma; "ekranda gösterdim" de.""",
      category=CAT, thread="loop",
      params={
          "kind": "panel türü",
          "title": "kısa başlık",
          "text": "metin / kod / şema açıklaması (satırlar \\n ile)",
          "items": {"type": "array", "items": ITEM_SCHEMA,
                    "description": "list, stats, timeline, sphere ve blueprint (parça) öğeleri"},
          "columns": "table sütun başlıkları",
          "rows": "table satırları; her satır 'hücre | hücre | hücre'",
          "labels": "chart x ekseni etiketleri",
          "series": {"type": "array", "items": SERIES_SCHEMA, "description": "chart serileri"},
          "edges": "graph bağlantıları: 'Sensör -> ESP32 -> Bulut', 'ESP32 -> Röle: komut'",
          "chart": "chart biçimi",
          "shape": "blueprint şekli",
          "position": "yerleşim tercihi (auto: en az şey örtecek boş yer)",
          "id": "güncellemek ya da kapatmak için panel kimliği (boşsa başlıktan)",
          "screen": "auto: varsayılan; second: 2. monitörde aç (açıksa); main: hep ana ekranda",
      })
async def show_panel(kind: Literal["text", "list", "table", "chart", "stats", "timeline", "graph",
                                   "code", "blueprint", "sphere"],
                     title: str, text: str = "", items: list[dict] | None = None,
                     columns: list[str] | None = None, rows: list[str] | None = None,
                     labels: list[str] | None = None, series: list[dict] | None = None,
                     edges: list[str] | None = None,
                     chart: Literal["bar", "line", "area"] = "bar",
                     shape: Literal["auto", "model", "core", "drone", "rocket", "rover", "arm",
                                    "gear", "chip"] = "auto",
                     position: Literal["auto", "left", "right", "center", "full"] = "auto",
                     subtitle: str = "", note: str = "", lang: str = "", unit: str = "",
                     id: str = "", screen: Literal["auto", "main", "second"] = "auto",
                     ctx=None) -> ToolResult:
    p = normalize(kind, title, text=text, items=items, columns=columns, rows=rows, labels=labels,
                  series=series, edges=edges, chart=chart if kind == "chart" else "",
                  shape=shape if kind == "blueprint" else "", position=position, subtitle=subtitle,
                  note=note, lang=lang, unit=unit, id=id, screen=screen)
    if kind == "table" and not p.get("rows"):
        return ToolResult.error("table için rows gerekli ('a | b | c' biçiminde satırlar).")
    if kind == "chart" and not (p.get("series") or p.get("values")):
        return ToolResult.error("chart için series gerekli: [{name, values: [sayılar]}].")
    if kind == "graph" and not p.get("edges"):
        return ToolResult.error("graph için edges gerekli: 'A -> B -> C'.")
    bus = getattr(ctx, "bus", None)
    if bus is None:
        return ToolResult.error("Ekran bağlı değil; paneli gösteremedim.")
    prefer = "remote" if getattr(ctx, "source", "") == "ios" else "host"
    await bus.emit("panel_show", panel=p, prefer=prefer)
    return ToolResult(text=summary(p), data={"id": p["id"]})


@tool("""Ekranda RESİM ya da VİDEO paneli açar (Jarvis OS'ta pencere; 2. monitör açıksa orada, telefonda
kart). Görmek anlatmaktan iyiyse KENDİLİĞİNDEN kullan: bir nesneyi, cihazı, elektronik parçayı, hayvanı,
bitkiyi, yeri, yapıyı, gök cismini, bilim olayını ya da projeyi anlatırken query ile resim aç (ör.
"Arduino Uno", "Galata Tower", "mitochondria"); bir işin nasıl olduğu (süreç, deney, montaj, hareket) için
media="video". Elinde bağlantı varsa urls ver (resim, mp4/webm ya da YouTube). Arama Wikimedia Commons'ta
(özgür lisanslı görseller) yapılır; özel adlar ve İngilizce terimler daha iyi sonuç verir. Sesli yanıtta
görseli uzun uzun tarif etme; "ekranda gösteriyorum" de.""", category=CAT, thread="loop",
      params={
          "query": "aranacak şey: kısa, özel ad ya da İngilizce terim (ör. 'Raspberry Pi 5')",
          "media": "image (resim, varsayılan) ya da video",
          "urls": "doğrudan gösterilecek http(s) bağlantıları (en çok 12): resim, mp4/webm ya da YouTube",
          "title": "panel başlığı (boşsa query)",
          "note": "kısa açıklama (görselin altında)",
          "screen": "auto: 2. monitör açıksa orada; main: ana ekran; second: 2. monitör",
          "id": "güncellemek için panel kimliği",
      })
async def show_media(query: str = "", media: Literal["image", "video"] = "image",
                     urls: list[str] | None = None, title: str = "", note: str = "",
                     screen: Literal["auto", "main", "second"] = "auto", id: str = "",
                     ctx=None) -> ToolResult:
    q = _s(query, 120).strip()
    p = normalize("media", title or q or "MEDYA", note=note, id=id or ("medya-" + (q or title)),
                  media=media, query=q, urls=urls or [], screen=screen)
    if not q and not p["urls"]:
        return ToolResult.error("query (aranacak şey) ya da http(s) urls gerekli.")
    bus = getattr(ctx, "bus", None)
    if bus is None:
        return ToolResult.error("Ekran bağlı değil; görseli gösteremedim.")
    prefer = "remote" if getattr(ctx, "source", "") == "ios" else "host"
    await bus.emit("panel_show", panel=p, prefer=prefer)
    what = "video" if p["media"] == "video" else "resim"
    src = f"{len(p['urls'])} bağlantı" if p["urls"] else f"\"{q}\" aranıyor (Wikimedia Commons)"
    return ToolResult(text=f"Medya paneli açıldı: id={p['id']} · {what} · {src}. Kullanıcıya kısaca "
                           "\"ekranda gösteriyorum\" de; sonuç bulunamazsa panel bunu yazar.",
                      data={"id": p["id"]})


@tool("""Jarvis'in açtığı bir paneli kapatır (id), ya da id="all" ile hepsini. İş bittiğinde ya da
kullanıcı "kapat", "temizle" dediğinde kullan.""", category=CAT, thread="loop")
async def close_panel(id: str = "all", ctx=None) -> ToolResult:
    pid = "all" if not id or id == "all" else panel_id(id)
    bus = getattr(ctx, "bus", None)
    if bus is None:
        return ToolResult.error("Ekran bağlı değil.")
    await bus.emit("panel_close", id=pid)
    return ToolResult(text="Tüm paneller kapatıldı." if pid == "all" else f"Panel kapatıldı: {pid}.")


# ---------------------------------------------------------------- Jarvis OS kontrolü
OS_ACTIONS = ["open_app", "close_window", "minimize_window", "restore_window", "focus_window", "maximize_window",
              "snap_window", "minimize_all", "arrange", "switch_desktop", "move_to_desktop", "notify", "notes",
              "fullscreen", "reset_layout", "second_screen", "glass", "projects", "project_open", "project_view",
              "project_run", "project_steps", "project_part", "project_paint", "clear_screen", "keep_panels",
              "auto_panels", "voice_help", "hands_free", "brief", "quiet"]
ARRANGE_MODES = ("collage", "tile", "focus", "reset")
VIEW_MODES = ("explode", "assemble", "render", "lines", "spin", "stop", "zoom_in", "zoom_out", "top", "front",
              "side", "iso", "reset", "body", "circuit")
# Arayüz yanıt veremezse (eski arayüz, test) söylenecek sözler; normalde ekranın gerçek yanıtı kullanılır
_OS_DONE = {
    "open_app": "Ekranda açıldı: {target}.", "close_window": "Kapatıldı: {target}.",
    "minimize_window": "Küçültüldü: {target}.", "restore_window": "Eski boyutunda: {target}.",
    "focus_window": "Öne alındı: {target}.", "maximize_window": "Büyütüldü: {target}.",
    "snap_window": "Taşındı: {target}.", "minimize_all": "Pencereler küçültüldü (tekrar çağırınca geri gelir).",
    "arrange": "Pencereler düzenlendi.", "switch_desktop": "Masaüstü {n} açıldı.",
    "move_to_desktop": "{target} → masaüstü {n}.", "notify": "Bildirim gösterildi.",
    "notes": "Bildirimler ekranda.", "fullscreen": "Tam ekran değiştirildi.",
    "reset_layout": "Yerleşim sıfırlandı.", "glass": "Saydamlık değişti.",
    "second_screen": "2. monitör ekranı açılıyor (resim, video ve kod panelleri orada açılır).",
    "projects": "Projeler ekranda.", "project_open": "Proje ekranda.", "project_view": "Proje çizimi değişti.",
    "project_run": "Proje ekranda çalışıyor.", "project_steps": "Montaj adımları ekranda.",
    "project_part": "Parça işaretlendi: {target}.", "project_paint": "Renk değişti (yalnız ekranda).",
    "clear_screen": "Paneller toplandı.",
    "keep_panels": "Panel açık kalacak.", "auto_panels": "Otomatik panel ayarı değişti.",
    "voice_help": "Sesli komutlar ekranda.", "hands_free": "Eller serbest ayarı değişti.",
    "brief": "Günün özeti ekranda.", "quiet": "Kendiliğinden konuşma ayarı değişti.",
}


@tool("""Jarvis OS ekranını YÖNETİR. Dönen yanıt ekranın gerçek sonucudur; olmadıysa öyle söyle.
PENCERE: open_app, close_window, minimize_window, restore_window, focus_window, maximize_window (target),
snap_window (mode: sağa|sola|yukarı|aşağı|ortaya), move_to_desktop (target, n), switch_desktop n=1-4
(1 ana sahne, 2 proje atölyesi, 3 projeler, 4 veri), arrange (mode: collage = film gibi dağınık, üst üste;
tile = ızgara; focus = odaktaki büyük; reset), minimize_all, reset_layout, fullscreen, second_screen
(2. monitör), glass (saydamlık; mode: more|less|off), notify (title, text), notes (bildirim geçmişi).
PROJELER (yapılan projelerin büyük teknik çizimi): projects = hepsini göster; project_open target="proje adı"
ya da next|prev|latest; project_view mode=explode (parçalarına ayır)|assemble|render|lines|spin|stop|
zoom_in|zoom_out|top|front|side|iso|reset|body (3D gövdesi)|circuit (devresi); project_run = projeyi
çalıştırır ("ateşle", "çalıştır": efekti varsa ekranda ateşler, yoksa simülatörde çalışır; mode=sim: simülatör;
target boşsa ekrandaki proje); project_steps target=start|next|prev|repeat|stop|adım no = montajı adım adım
anlatır, dönen adımı kullanıcıya oku; project_part target="servo" = parçayı işaretler, yerini ve bağlantısını söyler; project_paint color="altın" (ya da "altın kırmızı" ana + ikinci renk, "+kırmızı"
ikinci rengi ekler, "gerçek" kendi rengine döner; target="gövde" yalnız o parça) = renderın rengini
değiştirir: yalnız ekrandaki önizlemedir, projenin dosyası değişmez.
PANELLER: close_window target="panel", clear_screen (hepsini topla), keep_panels (açık kalsın),
auto_panels mode=on|task|off, voice_help (söylenebilecekler), hands_free mode=on|off ("Hey Jarvis" deyince
tek komut yerine kesintisiz konuşma: Canlı Mod).
GÜN: brief = günün özeti (hava, hatırlatmalar, yarım kalan iş, sistem) ekranda açılır, dönen metni kullanıcıya söyle;
mode=morning ("günaydın")|night ("iyi geceler")|leave ("ben çıkıyorum")|back ("ben geldim"). quiet = kendiliğinden
konuşmayı susturur ("beni rahatsız etme"; n: dakika, boşsa 60; mode=off yeniden açar).
Örnek: "haritayı aç" → open_app target="harita"; "bunu parçala" → project_view mode="explode"; "sohbeti
büyüt" → maximize_window target="sohbet"; "2. monitörü aç" → second_screen. Uygulamalar: sohbet, canlı
mod, harita, navigasyon, 3d, kimya, fizik, simülatör, web ajanı, projeler, ekran, eşleştir, ayarlar.
Pencereler: sohbet, terminal, kod, sistem, telemetri, proje, bağlantı, ses, çekirdekler, modlar, ekran,
aktivite, işlemler, hızlı komut ya da açık panel başlığı. Bilgisayardaki (Windows) programlar için bu
aracı DEĞİL, PC kontrol araçlarını kullan.""",
      category=CAT, thread="loop",
      params={
          "action": "yapılacak iş",
          "target": "uygulama, pencere, proje ya da parça adı; pencere işlerinde boşsa odaktaki pencere",
          "n": "masaüstü numarası (1-4); quiet için dakika",
          "mode": "biçim: arrange, snap_window, project_view, glass, auto_panels ve brief için (yukarıya bak)",
          "title": "bildirim başlığı",
          "text": "bildirim metni",
          "color": "project_paint için renk: altın, çelik, kırmızı, siyah… (yukarıya bak)",
      })
async def os_control(action: Literal["open_app", "close_window", "minimize_window", "restore_window",
                                     "focus_window", "maximize_window", "snap_window", "minimize_all",
                                     "arrange", "switch_desktop", "move_to_desktop", "notify", "notes",
                                     "fullscreen", "reset_layout", "second_screen", "glass", "projects",
                                     "project_open", "project_view", "project_run", "project_steps",
                                     "project_part", "project_paint",
                                     "clear_screen", "keep_panels", "auto_panels", "voice_help", "hands_free",
                                     "brief", "quiet"],
                     target: str = "", n: int = 0,
                     mode: Literal["collage", "tile", "focus", "reset", "explode", "assemble", "render", "lines",
                                   "spin", "stop", "zoom_in", "zoom_out", "top", "front", "side", "iso",
                                   "body", "circuit", "fire", "sim", "sağa", "sola", "yukarı", "aşağı", "ortaya", "more", "less", "on", "task",
                                   "off", "morning", "night", "leave", "back"] = "",
                     title: str = "", text: str = "", color: str = "", ctx=None) -> ToolResult:
    if action not in OS_ACTIONS:
        return ToolResult.error("Bilinmeyen eylem: " + str(action))
    try:
        n = int(n or 0)
    except (TypeError, ValueError):
        n = 0
    target, mode = _s(target, 80), _s(mode, 20)
    if action in ("switch_desktop", "move_to_desktop") and not 1 <= n <= 4:
        return ToolResult.error("n 1-4 arası masaüstü numarası olmalı.")
    if action in ("open_app", "move_to_desktop", "project_part") and not target:
        return ToolResult.error(f"{action} için target (uygulama/pencere/parça adı) gerekli.")
    if action == "notify" and not (str(title).strip() or str(text).strip()):
        return ToolResult.error("notify için title ya da text gerekli.")
    if action == "arrange" and mode not in ARRANGE_MODES:
        mode = "collage"
    if action == "project_view" and mode not in VIEW_MODES:
        return ToolResult.error("project_view için mode gerekli: " + ", ".join(VIEW_MODES))
    color = _s(color or (text if action == "project_paint" else ""), 40)
    if action == "project_paint" and not color:
        return ToolResult.error("project_paint için color gerekli (altın, kırmızı, +kırmızı, gerçek…).")
    bus = getattr(ctx, "bus", None)
    if bus is None:
        return ToolResult.error("Ekran bağlı değil.")
    from ..agent import screen
    done = await screen.control(bus, getattr(getattr(ctx, "agent", None), "media", None), action=action,
                                target=target, n=n, mode=mode, title=_s(title, 60), text=_s(text, 240),
                                color=color, prefer=screen.who(getattr(ctx, "source", "")))
    canned = _OS_DONE[action].format(target=target or "odaktaki pencere", n=n)
    if done is None:
        return ToolResult(text=canned, data={"action": action})
    ok, out = done
    if not ok:
        return ToolResult.error(out or "Ekranda yapılamadı.")
    return ToolResult(text=screen.sentence(out) if out else canned, data={"action": action})
