"""Agent'a açılan PC kontrol araçları (Windows).

Koordinat sistemi: tüm x,y değerleri "görüntü koordinatı"dır = ekran pikseli × ölçek.
Ölçek, ekran görüntüsünün genişliği ayarlanan max_width'e sığacak şekilde hesaplanır; böylece
öğe ağacındaki @x,y değerleri ile ekran görüntüsündeki pikseller AYNI uzaydadır.
"""

from __future__ import annotations

import logging
import time
import webbrowser
from pathlib import Path
from typing import Annotated, Literal, Optional

from ...config import data_dir
from ..registry import ToolResult, tool
from . import apps, screen, uia, win32
from ...overlay import OVERLAY

log = logging.getLogger("jarvis.computer")
WIN = {"win32"}

_SETTINGS = {"monitor": 1, "max_width": 1366, "quality": 70, "max_elements": 250,
             "budget": 1.2, "delay": 0.04, "show_actions": False}
_APP_INDEX: Optional[apps.AppIndex] = None


def configure(cfg) -> None:
    c = cfg.computer
    _SETTINGS.update(monitor=c.monitor, max_width=c.screenshot_max_width,
                     quality=c.jpeg_quality, max_elements=c.uia_max_elements,
                     budget=c.uia_time_budget, delay=c.action_delay,
                     show_actions=cfg.overlay.enabled and cfg.overlay.show_actions)
    OVERLAY.enabled = cfg.overlay.enabled


def app_index() -> apps.AppIndex:
    global _APP_INDEX
    if _APP_INDEX is None:
        _APP_INDEX = apps.AppIndex(data_dir() / "app_index.json")
        _APP_INDEX.refresh_async()
    return _APP_INDEX


# ------------------------------------------------------------- koordinatlar
class Frame:
    def __init__(self):
        mons = screen.monitors()
        idx = _SETTINGS["monitor"]
        m = mons[idx] if 0 <= idx < len(mons) else mons[-1]
        self.left, self.top, self.w, self.h = m["left"], m["top"], m["width"], m["height"]
        self.scale = min(1.0, _SETTINGS["max_width"] / self.w)

    def to_img(self, x, y):
        return int((x - self.left) * self.scale), int((y - self.top) * self.scale)

    def to_screen(self, x, y):
        return int(self.left + float(x) / self.scale), int(self.top + float(y) / self.scale)


_FRAME: Optional[Frame] = None


def frame() -> Frame:
    global _FRAME
    if _FRAME is None:
        _FRAME = Frame()
    return _FRAME


def _elem_line(e: uia.Elem) -> str:
    line = e.line()
    cx, cy = e.center
    ix, iy = frame().to_img(cx, cy)
    return line.replace(f"@{cx},{cy}", f"@{ix},{iy}")


def describe(snap: uia.Snapshot, with_windows: bool = True) -> str:
    f = frame()
    lines = []
    if snap.window:
        w = snap.window
        l, t, r, b = w.rect
        lines.append(f'Aktif pencere: "{w.title}" ({w.process}) boyut {r - l}x{b - t}')
    else:
        lines.append("Aktif pencere yok (masaüstü).")
    lines.append(f"Görüntü koordinat alanı: {int(f.w * f.scale)}x{int(f.h * f.scale)}")
    if with_windows:
        try:
            others = [w.short() for w in win32.list_windows()
                      if not snap.window or w.hwnd != snap.window.hwnd][:12]
            if others:
                lines.append("Diğer pencereler: " + "; ".join(others))
        except Exception:
            pass
    foc = snap.focused
    if foc:
        lines.append(f"Klavye odağı: [{foc.id}] {foc.ctype} \"{foc.name[:50]}\"")
    lines.append(f"Öğeler ({len(snap.elements)}, {snap.took:.2f} sn, {snap.method}):")
    lines.extend(_elem_line(e) for e in snap.elements)
    if len(snap.elements) < 6:
        lines.append("(Öğe ağacı çok az. Görsel içerik olabilir: look(mode='screenshot') kullan.)")
    return "\n".join(lines)


def _screenshot_part(snap: Optional[uia.Snapshot], marks: bool = True, grid: bool = False):
    shot = screen.capture(_SETTINGS["monitor"], _SETTINGS["max_width"])
    img = shot.image
    if marks and snap and snap.elements:
        img = screen.draw_marks(shot, [e for e in snap.elements if e.interactive])
    if grid:
        img = screen.draw_grid(screen.Shot(img, shot.scale, shot.left, shot.top,
                                           shot.width, shot.height))
    return screen.encode(img, _SETTINGS["quality"])


def _find_window(title: str) -> Optional[win32.WindowInfo]:
    q = apps.norm(title)
    wins = win32.list_windows()
    for w in wins:
        if q and q in apps.norm(w.title):
            return w
    for w in wins:
        if q and q in apps.norm(w.process):
            return w
    import difflib
    best, score = None, 0.0
    for w in wins:
        s = difflib.SequenceMatcher(None, q, apps.norm(w.title)).ratio()
        if s > score:
            best, score = w, s
    return best if score > 0.5 else None


# ------------------------------------------------------------------- look
@tool("""Ekrana bak: aktif pencerenin numaralı arayüz öğelerini (buton, metin kutusu, link, menü…)
ve konumlarını (@x,y) döndürür. mode: 'auto' (ağaç; öğe azsa ekran görüntüsü de ekler), 'tree',
'screenshot' (numaralı kutularla işaretli görüntü), 'both'. window: başka bir pencereye bakmak için
başlığından bir parça. grid=True koordinat ızgarası çizer.""",
      category="computer", thread="computer", platforms=WIN)
def look(mode: Literal["auto", "tree", "screenshot", "both"] = "auto",
         window: Annotated[str, "Pencere başlığı parçası (boş = aktif pencere)"] = "",
         grid: bool = False) -> ToolResult:
    global _FRAME
    _FRAME = Frame()
    hwnd = None
    if window:
        w = _find_window(window)
        if not w:
            return ToolResult.error(f"'{window}' başlıklı pencere bulunamadı.")
        hwnd = w.hwnd
    snap = uia.snapshot(hwnd, _SETTINGS["max_elements"], _SETTINGS["budget"])
    text = describe(snap)
    images = []
    if mode in ("screenshot", "both") or (mode == "auto" and len(snap.elements) < 6) or grid:
        images.append(_screenshot_part(snap, marks=True, grid=grid))
        text += "\n(Ekran görüntüsü ekte; renkli kutulardaki numaralar öğe id'leridir.)"
    if mode == "screenshot":
        # Görsel modda uzun listeyi kısalt
        text = "\n".join(text.splitlines()[:60])
    return ToolResult(text=text, images=images)


@tool("Aktif penceredeki TÜM öğeler arasında (kaydırma gerektirenler dahil) isim/değere göre "
      "arama yapar ve numaralarını verir. Listede göremediğin bir şeyi bulmak için kullan.",
      category="computer", thread="computer", platforms=WIN)
def find_elements(query: str, window: str = "") -> str:
    global _FRAME
    _FRAME = Frame()
    hwnd = _find_window(window).hwnd if window and _find_window(window) else None
    hits = uia.find(query, hwnd)
    if not hits:
        return f"'{query}' içeren öğe bulunamadı."
    return "\n".join(_elem_line(e) for e in hits)


@tool("Aktif pencerenin (veya verilen pencerenin) görünür metin içeriğini okur "
      "(belge, sayfa, sohbet metni vb.).", category="computer", thread="computer",
      platforms=WIN)
def read_screen_text(window: str = "") -> str:
    hwnd = _find_window(window).hwnd if window and _find_window(window) else None
    return uia.read_text(hwnd) or "(okunabilir metin bulunamadı)"


# -------------------------------------------------------------------- act
ACTION_ITEM = {
    "type": "object",
    "properties": {
        "do": {"type": "string", "enum": [
            "click", "double_click", "right_click", "hover", "invoke", "type", "set_value",
            "key", "hold", "key_down", "key_up", "release_all", "mouse_move", "mouse_down",
            "mouse_up", "scroll", "drag", "wait", "focus_window", "toggle", "expand", "collapse",
            "select", "open_app", "open_url"],
            "description": "Eylem türü"},
        "id": {"type": "integer", "description": "look çıktısındaki öğe numarası"},
        "x": {"type": "number", "description": "Görüntü koordinatı x (id yoksa)"},
        "y": {"type": "number", "description": "Görüntü koordinatı y (id yoksa)"},
        "text": {"type": "string", "description": "Yazılacak metin (type/set_value)"},
        "clear": {"type": "boolean", "description": "Yazmadan önce alanı temizle"},
        "enter": {"type": "boolean", "description": "Yazdıktan sonra Enter'a bas"},
        "keys": {"type": "string",
                 "description": "Tuş/kısayol: enter, esc, tab, ctrl+s, alt+tab, win+d, f5…"},
        "repeat": {"type": "integer", "description": "Tuş tekrar sayısı"},
        "dx": {"type": "number", "description": "mouse_move: göreli yatay hareket (+ sağ)"},
        "dy": {"type": "number", "description": "mouse_move: göreli dikey hareket (+ aşağı)"},
        "button": {"type": "string", "enum": ["left", "right", "middle"],
                   "description": "mouse_down/mouse_up düğmesi"},
        "hold": {"type": "number", "description": "click: düğmeyi basılı tutma süresi (sn)"},
        "direction": {"type": "string", "enum": ["up", "down", "left", "right"]},
        "amount": {"type": "integer", "description": "Kaydırma miktarı (çentik, vars. 5)"},
        "to_id": {"type": "integer", "description": "drag hedef öğesi"},
        "to_x": {"type": "number"}, "to_y": {"type": "number"},
        "seconds": {"type": "number", "description": "wait/hold süresi (sn)"},
        "title": {"type": "string", "description": "focus_window için pencere başlığı"},
        "name": {"type": "string", "description": "open_app için uygulama adı"},
        "url": {"type": "string", "description": "open_url için adres"},
    },
    "required": ["do"],
}


class _Abort(Exception):
    pass


def _point(a: dict, id_key="id", x_key="x", y_key="y") -> tuple[int, int, Optional[uia.Elem]]:
    if a.get(id_key) is not None:
        el = uia.cached(a[id_key])
        if el is None:
            raise ValueError(f"{a[id_key]} numaralı öğe yok. Önce look ile güncel listeyi al.")
        if el.offscreen:
            uia.scroll_into_view(el)
        cx, cy = el.center
        return cx, cy, el
    if a.get(x_key) is not None and a.get(y_key) is not None:
        x, y = frame().to_screen(a[x_key], a[y_key])
        return x, y, None
    raise ValueError("Hedef yok: 'id' veya 'x','y' ver.")


def _check_failsafe():
    try:
        if win32.cursor_pos() == (0, 0):
            raise _Abort("Fare sol üst köşeye götürüldü: güvenlik durdurması.")
    except _Abort:
        raise
    except Exception:
        pass


_ACT_LABEL = {"click": "tıkla", "double_click": "çift tıkla", "right_click": "sağ tık",
              "hover": "üzerine gel", "type": "yaz", "set_value": "yaz"}


def _hint(x: int, y: int, do: str, el=None, text: str = ""):
    """Skydive gibi: tıklamadan hemen önce hedefi ekranda işaretle."""
    if not (_SETTINGS.get("show_actions") and OVERLAY.enabled):
        return
    name = (el.name[:28] if el is not None and el.name else "")
    label = _ACT_LABEL.get(do, do) + (f": {name}" if name else "") + (f" “{text[:24]}”" if text else "")
    OVERLAY.point(x, y, label, seconds=1.6)


def _run_action(a: dict) -> str:
    do = a.get("do", "")
    _check_failsafe()
    if do in ("click", "double_click", "right_click", "hover"):
        x, y, el = _point(a)
        _hint(x, y, do, el)
        if el is not None and (el.rect[2] - el.rect[0] < 2 or el.rect[3] - el.rect[1] < 2):
            return f"{do} -> desen ile: {uia.invoke(el)}"
        if do == "hover":
            win32.glide(x, y, 0.12)
        else:
            win32.click(x, y, button="right" if do == "right_click" else "left",
                        clicks=2 if do == "double_click" else 1,
                        hold=min(float(a.get("hold") or 0), 10))
        return f"{do} ({x},{y})" + (f" '{el.name[:30]}'" if el else "")
    if do == "invoke":
        _, _, el = _point(a)
        if el is None:
            raise ValueError("invoke için id gerekli")
        return "invoke -> " + uia.invoke(el)
    if do in ("type", "set_value"):
        text = str(a.get("text", ""))
        el = None
        if a.get("id") is not None or a.get("x") is not None:
            x, y, el = _point(a)
            _hint(x, y, do, el, text)
            if do == "set_value" and el is not None and uia.set_value(el, text):
                if a.get("enter"):
                    win32.press_combo("enter")
                return f"set_value '{text[:40]}'"
            win32.click(x, y)
            time.sleep(0.08)
        if a.get("clear") or do == "set_value":
            win32.press_combo("ctrl+a")
            win32.press_combo("backspace")
        win32.type_text(text)
        if a.get("enter"):
            time.sleep(0.05)
            win32.press_combo("enter")
        return f"yazıldı ({len(text)} karakter)" + (" + enter" if a.get("enter") else "")
    if do == "key":
        keys = a.get("keys") or a.get("text") or ""
        win32.press_combo(keys, int(a.get("repeat") or 1))
        return f"tuş {keys}"
    if do == "hold":
        keys = a.get("keys") or a.get("text") or ""
        secs = min(max(float(a.get("seconds") or 0.5), 0.02), 15)
        win32.press_combo(keys, int(a.get("repeat") or 1), hold=secs)
        return f"basılı tutuldu {keys} {secs:.1f} sn"
    if do in ("key_down", "key_up"):
        keys = a.get("keys") or a.get("text") or ""
        (win32.key_down if do == "key_down" else win32.key_up)(keys)
        return f"{do} {keys}"
    if do == "release_all":
        return f"bırakıldı ({win32.release_all()})"
    if do == "mouse_move":
        dx, dy = int(a.get("dx") or 0), int(a.get("dy") or 0)
        win32.move_rel_smooth(dx, dy, min(float(a.get("seconds") or 0.15), 5))
        return f"fare göreli {dx:+d},{dy:+d}"
    if do in ("mouse_down", "mouse_up"):
        if a.get("id") is not None or a.get("x") is not None:
            x, y, _ = _point(a)
            win32.move(x, y)
            time.sleep(0.02)
        win32.mouse_button(a.get("button") or "left", do == "mouse_down")
        return f"{do} {a.get('button') or 'left'}"
    if do == "scroll":
        direction = a.get("direction", "down")
        amount = int(a.get("amount") or 5)
        x = y = None
        if a.get("id") is not None or a.get("x") is not None:
            x, y, _ = _point(a)
        else:
            fg = win32.foreground_window()
            if fg:
                l, t, r, b = fg.rect
                x, y = (l + r) // 2, (t + b) // 2
        sign = 1 if direction in ("up", "left") else -1
        win32.scroll(sign * amount, x, y, horizontal=direction in ("left", "right"))
        return f"kaydırıldı {direction} {amount}"
    if do == "drag":
        x1, y1, _ = _point(a)
        x2, y2, _ = _point(a, "to_id", "to_x", "to_y")
        win32.drag(x1, y1, x2, y2)
        return f"sürüklendi ({x1},{y1})->({x2},{y2})"
    if do == "wait":
        time.sleep(min(float(a.get("seconds") or 1), 15))
        return "beklendi"
    if do == "focus_window":
        w = _find_window(a.get("title") or a.get("name") or "")
        if not w:
            raise ValueError(f"Pencere bulunamadı: {a.get('title')}")
        win32.focus_window(w.hwnd)
        return f"odaklandı: {w.title}"
    if do in ("toggle", "expand", "collapse", "select"):
        _, _, el = _point(a)
        if el is None:
            raise ValueError(f"{do} için id gerekli")
        if do == "toggle":
            return "toggle -> " + uia.invoke(el)
        if do in ("expand", "collapse"):
            if not uia.expand(el, do == "expand"):
                x, y = el.center
                win32.click(x, y)
            return do
        uia.invoke(el)
        return "seçildi"
    if do == "open_app":
        return open_app(a.get("name") or a.get("text") or "")
    if do == "open_url":
        return open_url(a.get("url") or a.get("text") or "")
    raise ValueError(f"Bilinmeyen eylem: {do}")


@tool("""Bilgisayarda bir veya daha fazla eylemi SIRAYLA ve HIZLA uygular, sonunda yeni ekran durumunu
döndürür. Öğelere look'taki numarayla ('id') hedef ver; numara yoksa görüntü koordinatı (x,y) kullan.
Örnek: [{"do":"click","id":7},{"do":"type","text":"merhaba","enter":true}]
Eylemler: click (hold: basılı tut), double_click, right_click, hover, invoke (pencere arkada olsa
bile tetikle), type (id verilirse önce tıklar; clear/enter), set_value, key (keys:'ctrl+s', repeat),
hold (keys'i seconds boyunca basılı tut), key_down/key_up (basılı bırak/bırak), release_all,
mouse_move (dx,dy göreli; oyun kamerası), mouse_down/mouse_up (button), scroll (direction, amount),
drag (id/x,y -> to_id/to_x,to_y), wait (seconds), focus_window (title), toggle, expand, collapse,
select, open_app (name), open_url (url). observe: sonunda dönecek durum ('tree','screenshot','none').
Tuşlar donanım tarama koduyla gider; oyunlarda da çalışır.""",
      category="computer", thread="computer", platforms=WIN,
      params={"actions": {"type": "array", "items": ACTION_ITEM,
                          "description": "Sırayla uygulanacak eylemler"}})
def act(actions: list[dict], observe: Literal["tree", "screenshot", "none"] = "tree") -> ToolResult:
    done: list[str] = []
    error = None
    for i, a in enumerate(actions or []):
        try:
            done.append(f"{i + 1}. {_run_action(a)}")
        except _Abort as e:
            error = str(e)
            win32.release_all()
            break
        except Exception as e:
            error = f"{i + 1}. eylem ({a.get('do')}) başarısız: {e}"
            break
        time.sleep(_SETTINGS["delay"])
    last = (actions or [{}])[-1].get("do") if actions else ""
    time.sleep(0.9 if last in ("open_app", "open_url", "key") else 0.35)
    text = "Yapılanlar:\n" + "\n".join(done) if done else "Hiçbir eylem uygulanmadı."
    if error:
        text += f"\nHATA: {error}"
    images = []
    if observe != "none":
        try:
            snap = uia.snapshot(None, _SETTINGS["max_elements"], _SETTINGS["budget"])
            text += "\n\n--- Yeni durum ---\n" + describe(snap, with_windows=False)
            if observe == "screenshot" or len(snap.elements) < 6:
                images.append(_screenshot_part(snap))
        except Exception as e:
            text += f"\n(Durum okunamadı: {e})"
    return ToolResult(text=text, images=images, ok=error is None)


# ----------------------------------------------------------- uygulamalar
@tool("Bir uygulamayı adıyla açar (Türkçe adlar da olur: 'not defteri', 'hesap makinesi', "
      "'ayarlar', 'vs code', 'spotify'...). Uygulama penceresini öne getirir.",
      category="apps", thread="computer", platforms=WIN)
def open_app(name: str) -> str:
    idx = app_index()
    cmd, entry, score = idx.resolve(name)
    before = {w.hwnd for w in win32.list_windows()}
    launched = None
    if score >= 0.62:
        # Alias, dizindeki bir uygulama adını gösterebilir
        if cmd and ":" not in cmd and not __import__("shutil").which(cmd):
            c2, e2, s2 = idx.resolve(cmd)
            if e2 is not None and s2 >= 0.8:
                cmd, entry = None, e2
        try:
            launched = apps.launch(cmd, entry)
        except OSError as e:
            log.info("doğrudan başlatma başarısız (%s), Başlat menüsü deneniyor", e)
    if not launched:
        # İnsan gibi: Başlat menüsünde ara
        win32.press_combo("win")
        time.sleep(0.6)
        win32.type_text(name)
        time.sleep(0.9)
        win32.press_combo("enter")
        launched = f"{name} (Başlat menüsünden arandı)"
    w = apps.wait_for_window(before, entry.name if entry else (cmd or name))
    if w:
        return f"Açıldı: {launched} -> pencere \"{w.title}\""
    return f"Başlatıldı: {launched} (pencere henüz görünmedi, zaten açık olabilir)"


@tool("Bir uygulamayı/pencereyi kapatır (önce kibarca; force=True ise süreci sonlandırır).",
      category="apps", thread="computer", platforms=WIN,
      confirm_if=lambda a: "Süreç zorla sonlandırılacak." if a.get("force") else None)
def close_app(name: str, force: bool = False) -> str:
    import psutil
    q = apps.norm(name)
    closed = []
    for w in win32.list_windows():
        if q in apps.norm(w.title) or q in apps.norm(w.process).replace(".exe", ""):
            win32.close_window(w.hwnd)
            closed.append(w.title)
    if force:
        for p in psutil.process_iter(["name"]):
            if q in apps.norm(p.info["name"] or "").replace(".exe", ""):
                try:
                    p.kill()
                    closed.append(p.info["name"])
                except Exception:
                    pass
    return ("Kapatıldı: " + ", ".join(closed)) if closed else f"'{name}' bulunamadı."


@tool("Açık pencereleri listeler.", category="apps", thread="computer", platforms=WIN)
def list_windows() -> str:
    return "\n".join(w.short() for w in win32.list_windows()) or "Açık pencere yok."


@tool("Pencere işlemi: focus (öne getir), minimize, maximize, restore, close, snap_left, "
      "snap_right, fullscreen (F11).", category="apps", thread="computer", platforms=WIN)
def window_action(title: str, action: Literal["focus", "minimize", "maximize", "restore",
                                              "close", "snap_left", "snap_right",
                                              "fullscreen"] = "focus") -> str:
    w = _find_window(title)
    if not w:
        return f"'{title}' penceresi bulunamadı."
    if action == "close":
        win32.close_window(w.hwnd)
    elif action == "minimize":
        win32.show_window(w.hwnd, win32.SW_MINIMIZE)
    elif action == "maximize":
        win32.show_window(w.hwnd, win32.SW_MAXIMIZE)
    elif action == "restore":
        win32.show_window(w.hwnd, win32.SW_RESTORE)
    else:
        win32.focus_window(w.hwnd)
        if action == "snap_left":
            win32.press_combo("win+left")
        elif action == "snap_right":
            win32.press_combo("win+right")
        elif action == "fullscreen":
            win32.press_combo("f11")
    return f"{action}: {w.title}"


@tool("Bir web adresini varsayılan tarayıcıda açar. Arama için: "
      "https://www.google.com/search?q=..., YouTube: https://www.youtube.com/results?search_query=...",
      category="apps", thread="computer")
def open_url(url: str) -> str:
    if not url.startswith(("http://", "https://", "file:", "mailto:")) and "://" not in url:
        url = "https://" + url
    webbrowser.open(url)
    return f"Açıldı: {url}"


@tool("Klavye kısayolu/tuş gönderir (ör. 'ctrl+c', 'alt+tab', 'win+d', 'enter', 'volumeup').",
      category="computer", thread="computer", platforms=WIN)
def press_keys(keys: str, repeat: int = 1) -> str:
    win32.press_combo(keys, repeat)
    return f"Basıldı: {keys}"


@tool("""Tam klavye kontrolü (her uygulamada ve OYUNLARDA çalışır; tuşlar donanım tarama koduyla gider).
action:
- press: keys'i bas (kısayol da olur: 'ctrl+shift+t'), repeat kadar
- hold: keys'i seconds boyunca basılı tut (ör. oyunda ileri yürümek: keys='w', seconds=2)
- down / up: tuşu basılı bırak / bırak (down'dan sonra mutlaka up veya release_all çağır)
- sequence: sequence listesindeki tuşları/kısayolları sırayla bas, aralarında delay sn
  (ör. ["alt","d","down","down","enter"] menüde gezinme, ["tab","tab","space"] form)
- type: text'i yaz (Türkçe karakterler dahil; \n = Enter)
- release_all: basılı kalan bütün tuş ve fare düğmelerini bırak
Tuş adları: a-z, 0-9, f1-f24, enter, esc, tab, space, backspace, delete, insert, home, end,
pageup, pagedown, up/down/left/right, shift/ctrl/alt/win (lshift, rctrl, ralt…), num0-num9,
capslock, printscreen, volumeup/volumedown/volumemute, playpause, nexttrack, prevtrack.
Ham tarama kodu: 'sc:1e' (A tuşunun fiziksel konumu), genişletilmiş: 'sc:e048'.""",
      category="computer", thread="computer", platforms=WIN)
def keyboard(action: Literal["press", "hold", "down", "up", "sequence", "type",
                             "release_all"] = "press",
             keys: str = "", text: str = "", seconds: float = 0.5, repeat: int = 1,
             sequence: Optional[list[str]] = None, delay: float = 0.08) -> str:
    if action == "release_all":
        return f"Bırakıldı: {win32.release_all()} tuş/düğme."
    if action == "type":
        win32.type_text(text or keys)
        return f"Yazıldı ({len(text or keys)} karakter)."
    if action == "sequence":
        items = [str(k) for k in (sequence or []) if str(k).strip()][:60]
        if not items and keys:
            items = [k for k in keys.replace(",", " ").split() if k]
        for i, k in enumerate(items):
            win32.press_combo(k)
            if i < len(items) - 1:
                time.sleep(min(max(float(delay), 0.0), 3.0))
        return "Sırayla basıldı: " + " → ".join(items)
    if not keys:
        return "HATA: keys gerekli."
    if action == "hold":
        secs = min(max(float(seconds), 0.02), 30.0)
        win32.press_combo(keys, max(1, int(repeat)), hold=secs)
        return f"{keys} {secs:.2f} sn basılı tutuldu."
    if action == "down":
        win32.key_down(keys)
        return f"Basılı: {', '.join(win32.held_keys())} (bırakmak için up/release_all)."
    if action == "up":
        win32.key_up(keys)
        held = win32.held_keys()
        return f"Bırakıldı: {keys}." + (f" Hâlâ basılı: {', '.join(held)}" if held else "")
    win32.press_combo(keys, max(1, int(repeat)))
    return f"Basıldı: {keys}" + (f" ×{repeat}" if repeat > 1 else "")


@tool("Odaktaki alana metin yazar (Türkçe karakter destekli).", category="computer",
      thread="computer", platforms=WIN)
def type_text(text: str, enter: bool = False) -> str:
    win32.type_text(text)
    if enter:
        win32.press_combo("enter")
    return f"Yazıldı ({len(text)} karakter)."


@tool("Ekran görüntüsünü Resimler klasörüne kaydeder ve yolunu döndürür.",
      category="computer", thread="computer")
def save_screenshot() -> str:
    return "Kaydedildi: " + screen.save_screenshot()


@tool("Yüklü uygulamaların adlarını listeler (filter ile süz).", category="apps",
      thread="computer", platforms=WIN)
def installed_apps(filter: str = "") -> str:
    names = app_index().names()
    if filter:
        f = apps.norm(filter)
        names = [n for n in names if f in apps.norm(n)]
    return ", ".join(names[:300]) or "Bulunamadı."


# ------------------------------------------------------------- ekran katmanı
def _overlay_xy(it: dict, kx="x", ky="y") -> tuple[int, int]:
    if it.get("id") is not None and kx == "x":
        el = uia.cached(it["id"])
        if el is None:
            raise ValueError(f"{it['id']} numaralı öğe yok (önce look).")
        return el.center
    return frame().to_screen(it.get(kx, 0), it.get(ky, 0))


@tool("""Ekrana YAZI ve İŞARET çizer (Skydive gibi): saydam katman, tıklamaları engellemez, ekran görüntüsüne
girmez. Kullanıcıya bir yeri göstermek, adım adım anlatmak, "şuraya tıklayın" demek için kullan.
items: [{"type":"point","id":12,"text":"Buraya tıklayın"}, {"type":"box","x":..,"y":..,"x2":..,"y2":..,"text":".."},
{"type":"arrow","x":..,"y":..,"x2":..,"y2":..}, {"type":"text","x":..,"y":..,"text":".."}] — koordinatlar look/screenshot
görüntüsündeki koordinatlardır; "id" verilirse öğenin kendisi işaretlenir (box için öğe çerçevesi).""",
      category="computer", thread="computer", platforms=WIN)
def screen_annotate(items: list[dict], seconds: float = 8.0, clear: bool = True) -> str:
    if not OVERLAY.enabled:
        return "Ekran katmanı ayarlardan kapalı."
    if clear:
        OVERLAY.clear()
    n = 0
    secs = min(max(float(seconds or 8), 1), 120)
    for it in items[:30]:
        kind, text = it.get("type", "point"), str(it.get("text", ""))
        if kind == "box" and it.get("id") is not None:
            el = uia.cached(it["id"])
            if el is None:
                continue
            OVERLAY.box(*el.rect, text=text, seconds=secs)
        elif kind in ("box", "arrow"):
            x, y = _overlay_xy(it)
            x2, y2 = frame().to_screen(it.get("x2", 0), it.get("y2", 0))
            (OVERLAY.box if kind == "box" else OVERLAY.arrow)(x, y, x2, y2, text=text, seconds=secs)
        elif kind == "text":
            OVERLAY.text(*_overlay_xy(it), text, seconds=secs)
        else:
            OVERLAY.point(*_overlay_xy(it), text, seconds=secs)
        n += 1
    return f"Ekrana {n} işaret çizildi ({secs:.0f} sn)."


@tool("Ekranın altına altyazı/metin yazar (kullanıcıya ekranda mesaj göstermek için). "
      "Boş metin altyazıyı kaldırır.", category="computer", platforms=WIN)
def screen_caption(text: str, seconds: float = 10.0) -> str:
    if not text.strip():
        OVERLAY.scene.remove("caption")
        return "Altyazı kaldırıldı."
    OVERLAY.caption(text, min(max(float(seconds or 10), 2), 300))
    return "Ekrana yazıldı."


@tool("Ekrana çizilen tüm işaretleri ve yazıları siler.", category="computer", platforms=WIN)
def screen_clear() -> str:
    OVERLAY.clear()
    return "Ekran temizlendi."
