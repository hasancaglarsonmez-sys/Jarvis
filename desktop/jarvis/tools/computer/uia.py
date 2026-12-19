"""Windows UI Automation: pencerenin erişilebilirlik ağacını hızlıca (tek COM çağrısı +
önbellek) okur, öğeleri numaralandırır ve öğelere desen (pattern) tabanlı eylemler uygular.

Piksel tahmini yerine gerçek arayüz öğeleriyle çalışmak, kontrolü hem çok daha hızlı hem de
çok daha isabetli yapar."""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import Any, Optional

from . import win32

log = logging.getLogger("jarvis.uia")

CONTROL_TYPES = {
    50000: "Button", 50001: "Calendar", 50002: "CheckBox", 50003: "ComboBox", 50004: "Edit",
    50005: "Link", 50006: "Image", 50007: "ListItem", 50008: "List", 50009: "Menu",
    50010: "MenuBar", 50011: "MenuItem", 50012: "ProgressBar", 50013: "RadioButton",
    50014: "ScrollBar", 50015: "Slider", 50016: "Spinner", 50017: "StatusBar", 50018: "Tab",
    50019: "TabItem", 50020: "Text", 50021: "ToolBar", 50022: "ToolTip", 50023: "Tree",
    50024: "TreeItem", 50025: "Custom", 50026: "Group", 50027: "Thumb", 50028: "DataGrid",
    50029: "DataItem", 50030: "Document", 50031: "SplitButton", 50032: "Window",
    50033: "Pane", 50034: "Header", 50035: "HeaderItem", 50036: "Table", 50037: "TitleBar",
    50038: "Separator", 50039: "SemanticZoom", 50040: "AppBar",
}
INTERACTIVE = {"Button", "CheckBox", "ComboBox", "Edit", "Link", "ListItem", "MenuItem",
               "RadioButton", "Slider", "Spinner", "TabItem", "TreeItem", "DataItem",
               "SplitButton", "HeaderItem", "Document"}
CONTEXT = {"Text", "Image", "StatusBar", "ProgressBar", "Group", "TitleBar"}

P_NAME, P_CTYPE, P_RECT = 30005, 30003, 30001
P_OFFSCREEN, P_ENABLED, P_AUTOID, P_CLASS = 30022, 30010, 30011, 30012
P_HASFOCUS, P_FOCUSABLE, P_VALUE = 30008, 30009, 30045
P_INVOKE_AVAIL, P_VALUE_AVAIL, P_TOGGLE_AVAIL = 30031, 30043, 30041
P_TOGGLE_STATE, P_EXPAND_AVAIL, P_EXPAND_STATE = 30086, 30028, 30070
P_SELITEM_AVAIL, P_SELECTED, P_HELP = 30036, 30079, 30013
CACHED_PROPS = [P_NAME, P_CTYPE, P_RECT, P_OFFSCREEN, P_ENABLED, P_AUTOID, P_CLASS,
                P_HASFOCUS, P_FOCUSABLE, P_VALUE, P_INVOKE_AVAIL, P_VALUE_AVAIL,
                P_TOGGLE_AVAIL, P_TOGGLE_STATE, P_EXPAND_AVAIL, P_EXPAND_STATE,
                P_SELITEM_AVAIL, P_SELECTED]


@dataclass
class Elem:
    id: int
    ctype: str
    name: str
    rect: tuple[int, int, int, int]
    value: str = ""
    automation_id: str = ""
    class_name: str = ""
    enabled: bool = True
    focused: bool = False
    toggle: Optional[int] = None
    expanded: Optional[int] = None
    selected: Optional[bool] = None
    patterns: set = field(default_factory=set)
    offscreen: bool = False
    com: Any = None

    @property
    def center(self) -> tuple[int, int]:
        l, t, r, b = self.rect
        return (l + r) // 2, (t + b) // 2

    @property
    def interactive(self) -> bool:
        return self.ctype in INTERACTIVE or bool(self.patterns & {"invoke", "toggle", "value"})

    def key(self) -> tuple:
        l, t, r, b = self.rect
        return (self.ctype, self.name[:60], self.automation_id, l // 8, t // 8)

    def line(self) -> str:
        name = self.name.replace("\n", " ").strip()
        if len(name) > 90:
            name = name[:87] + "…"
        s = f"[{self.id}] {self.ctype}"
        if name:
            s += f' "{name}"'
        if self.value and self.value != self.name:
            v = self.value.replace("\n", " ")
            s += f' value="{v[:80] + "…" if len(v) > 80 else v}"'
        cx, cy = self.center
        s += f" @{cx},{cy}"
        flags = []
        if self.focused:
            flags.append("odak")
        if not self.enabled:
            flags.append("pasif")
        if self.toggle == 1:
            flags.append("işaretli")
        if self.expanded == 1:
            flags.append("açık")
        elif self.expanded == 0 and self.ctype in ("ComboBox", "TreeItem", "MenuItem",
                                                    "SplitButton"):
            flags.append("kapalı")
        if self.selected:
            flags.append("seçili")
        if self.offscreen:
            flags.append("görünmüyor")
        if flags:
            s += " [" + ", ".join(flags) + "]"
        return s


@dataclass
class Snapshot:
    window: Optional[win32.WindowInfo]
    elements: list[Elem]
    took: float
    method: str

    @property
    def focused(self) -> Optional[Elem]:
        return next((e for e in self.elements if e.focused), None)


# Son anlık görüntünün öğeleri (id -> Elem); act/click bu tabloyu kullanır
_CACHE: dict[int, Elem] = {}
_KEYMAP: dict[tuple, int] = {}
_CACHE_HWND: Optional[int] = None
_NEXT_ID = 1


def cached(eid: int) -> Optional[Elem]:
    return _CACHE.get(int(eid))


def _auto():
    import uiautomation as auto  # type: ignore
    return auto


def _uia():
    auto = _auto()
    return auto._AutomationClient.instance().IUIAutomation


def _safe(fn, default=None):
    try:
        return fn()
    except Exception:
        return default


def _from_cached(el) -> Optional[dict]:
    try:
        ct = el.CachedControlType
        r = el.CachedBoundingRectangle
        rect = (int(r.left), int(r.top), int(r.right), int(r.bottom))
    except Exception:
        return None
    value = _safe(lambda: el.GetCachedPropertyValue(P_VALUE), "")
    toggle = _safe(lambda: el.GetCachedPropertyValue(P_TOGGLE_STATE))
    expand = _safe(lambda: el.GetCachedPropertyValue(P_EXPAND_STATE))
    selected = _safe(lambda: el.GetCachedPropertyValue(P_SELECTED))
    pats = set()
    for pid, pname in ((P_INVOKE_AVAIL, "invoke"), (P_VALUE_AVAIL, "value"),
                       (P_TOGGLE_AVAIL, "toggle"), (P_EXPAND_AVAIL, "expand"),
                       (P_SELITEM_AVAIL, "select")):
        if _safe(lambda pid=pid: el.GetCachedPropertyValue(pid)) is True:
            pats.add(pname)
    return dict(
        ctype=CONTROL_TYPES.get(ct, "Custom"),
        name=_safe(lambda: el.CachedName, "") or "",
        rect=rect,
        value=value if isinstance(value, str) else "",
        automation_id=_safe(lambda: el.CachedAutomationId, "") or "",
        class_name=_safe(lambda: el.CachedClassName, "") or "",
        enabled=bool(_safe(lambda: el.CachedIsEnabled, True)),
        focused=bool(_safe(lambda: el.CachedHasKeyboardFocus, False)),
        toggle=toggle if isinstance(toggle, int) and "toggle" in pats else None,
        expanded=expand if isinstance(expand, int) and "expand" in pats else None,
        selected=selected if isinstance(selected, bool) and "select" in pats else None,
        patterns=pats, com=el)


def _collect_fast(root_el, include_offscreen: bool = False) -> list[dict]:
    uia = _uia()
    cr = uia.CreateCacheRequest()
    for pid in CACHED_PROPS:
        cr.AddProperty(pid)
    cond = uia.ControlViewCondition
    if not include_offscreen:
        cond = uia.CreateAndCondition(cond, uia.CreatePropertyCondition(P_OFFSCREEN, False))
    arr = root_el.FindAllBuildCache(4, cond, cr)  # TreeScope_Descendants
    out = []
    for i in range(arr.Length):
        d = _from_cached(arr.GetElement(i))
        if d:
            out.append(d)
    return out


def _collect_walk(root_ctrl, budget: float, max_nodes: int = 3000) -> list[dict]:
    """Yedek yöntem: ağacı tek tek gez (yavaş ama her durumda çalışır)."""
    t0 = time.time()
    out = []
    queue = [(root_ctrl, 0)]
    while queue and time.time() - t0 < budget and len(out) < max_nodes:
        ctrl, depth = queue.pop(0)
        for ch in _safe(ctrl.GetChildren, []) or []:
            if _safe(lambda: ch.IsOffscreen, False):
                continue
            r = _safe(lambda: ch.BoundingRectangle)
            if r is None:
                continue
            out.append(dict(
                ctype=CONTROL_TYPES.get(_safe(lambda: ch.ControlType, 50025), "Custom"),
                name=_safe(lambda: ch.Name, "") or "",
                rect=(int(r.left), int(r.top), int(r.right), int(r.bottom)),
                automation_id=_safe(lambda: ch.AutomationId, "") or "",
                class_name=_safe(lambda: ch.ClassName, "") or "",
                enabled=bool(_safe(lambda: ch.IsEnabled, True)),
                focused=bool(_safe(lambda: ch.HasKeyboardFocus, False)),
                com=_safe(lambda: ch.Element)))
            if depth < 30:
                queue.append((ch, depth + 1))
    return out


def _root_for(hwnd: int):
    auto = _auto()
    return auto.ControlFromHandle(hwnd)


def snapshot(hwnd: int | None = None, max_elements: int = 250, time_budget: float = 1.2,
             include_text: bool = True) -> Snapshot:
    global _CACHE, _KEYMAP, _CACHE_HWND, _NEXT_ID
    win32._require()
    t0 = time.time()
    win = None
    if hwnd is None:
        win = win32.foreground_window()
        hwnd = win.hwnd if win else None
    else:
        win = next((w for w in win32.list_windows() if w.hwnd == hwnd), None)
    if not hwnd:
        return Snapshot(window=None, elements=[], took=0, method="none")
    root = _root_for(hwnd)
    method = "cache"
    try:
        raw = _collect_fast(root.Element)
    except Exception as e:
        log.debug("hızlı UIA başarısız, yürüyüş yöntemine geçiliyor: %s", e)
        method = "walk"
        raw = _collect_walk(root, time_budget)

    wl, wt, wr, wb = win.rect if win else (-10 ** 6, -10 ** 6, 10 ** 6, 10 ** 6)
    seen = set()
    interactive: list[dict] = []
    context: list[dict] = []
    for d in raw:
        l, t, r, b = d["rect"]
        if r - l < 4 or b - t < 4:
            continue
        cx, cy = (l + r) // 2, (t + b) // 2
        if not (wl - 2 <= cx <= wr + 2 and wt - 2 <= cy <= wb + 2):
            continue
        sig = (d["ctype"], d["name"], l, t, r, b)
        if sig in seen:
            continue
        seen.add(sig)
        ctype = d["ctype"]
        pats = d.get("patterns") or set()
        if ctype in INTERACTIVE or pats & {"invoke", "toggle", "value", "select", "expand"}:
            if ctype in ("Pane", "Group", "Custom") and not d["name"] and "invoke" not in pats:
                continue
            interactive.append(d)
        elif include_text and ctype in CONTEXT and d["name"].strip():
            context.append(d)
    # Öncelik: etkileşimli öğeler; kalan yer metin/bağlam öğelerine
    budget_ctx = max(0, min(len(context), max_elements - len(interactive), 80))
    chosen = interactive[:max_elements] + context[:budget_ctx]
    chosen.sort(key=lambda d: (d["rect"][1] // 12, d["rect"][0]))

    if _CACHE_HWND != hwnd:
        _KEYMAP, _NEXT_ID = {}, 1
    new_cache: dict[int, Elem] = {}
    new_keymap: dict[tuple, int] = {}
    for d in chosen:
        el = Elem(id=0, **{k: v for k, v in d.items() if k in Elem.__dataclass_fields__})
        k = el.key()
        eid = _KEYMAP.get(k)
        if eid is None or eid in new_cache:
            eid = _NEXT_ID
            _NEXT_ID += 1
        el.id = eid
        new_cache[eid] = el
        new_keymap[k] = eid
    _CACHE, _KEYMAP, _CACHE_HWND = new_cache, new_keymap, hwnd
    elements = sorted(new_cache.values(), key=lambda e: (e.rect[1] // 12, e.rect[0]))
    return Snapshot(window=win, elements=elements, took=time.time() - t0, method=method)


def find(query: str, hwnd: int | None = None, limit: int = 25) -> list[Elem]:
    """Tüm ağaçta (görünmeyenler dahil) isim/değer/otomasyon kimliğine göre arar."""
    global _NEXT_ID
    win32._require()
    hwnd = hwnd or (win32.foreground_window().hwnd if win32.foreground_window() else None)
    if not hwnd:
        return []
    root = _root_for(hwnd)
    try:
        raw = _collect_fast(root.Element, include_offscreen=True)
    except Exception:
        raw = _collect_walk(root, 3.0, 6000)
    q = query.casefold()
    hits = []
    for d in raw:
        hay = " ".join([d.get("name", ""), d.get("value", "") or "",
                        d.get("automation_id", "")]).casefold()
        if q in hay:
            hits.append(d)
    out = []
    for d in hits[:limit]:
        el = Elem(id=0, **{k: v for k, v in d.items() if k in Elem.__dataclass_fields__})
        l, t, r, b = el.rect
        el.offscreen = r - l < 1 or b - t < 1
        existing = _KEYMAP.get(el.key())
        if existing and existing in _CACHE:
            el.id = existing
        else:
            el.id = _NEXT_ID
            _NEXT_ID += 1
            _KEYMAP[el.key()] = el.id
        _CACHE[el.id] = el
        out.append(el)
    return out


# ---------------------------------------------------------------- eylemler
def _control(el: Elem):
    auto = _auto()
    if el.com is None:
        raise RuntimeError("Öğe artık mevcut değil; look ile yeniden bak.")
    return auto.Control.CreateControlFromElement(el.com)


def scroll_into_view(el: Elem) -> bool:
    try:
        c = _control(el)
        c.GetScrollItemPattern().ScrollIntoView()
        time.sleep(0.15)
        r = c.BoundingRectangle
        el.rect = (int(r.left), int(r.top), int(r.right), int(r.bottom))
        el.offscreen = False
        return True
    except Exception:
        return False


def invoke(el: Elem) -> str:
    c = _control(el)
    if "invoke" in el.patterns or el.ctype in ("Button", "MenuItem", "Link", "SplitButton"):
        try:
            c.GetInvokePattern().Invoke()
            return "invoke"
        except Exception:
            pass
    if "toggle" in el.patterns:
        try:
            c.GetTogglePattern().Toggle()
            return "toggle"
        except Exception:
            pass
    if "select" in el.patterns:
        try:
            c.GetSelectionItemPattern().Select()
            return "select"
        except Exception:
            pass
    if "expand" in el.patterns:
        try:
            p = c.GetExpandCollapsePattern()
            (p.Collapse if el.expanded == 1 else p.Expand)()
            return "expand"
        except Exception:
            pass
    raise RuntimeError("Öğe desen ile tetiklenemedi")


def set_value(el: Elem, text: str) -> bool:
    try:
        _control(el).GetValuePattern().SetValue(text)
        return True
    except Exception:
        return False


def focus(el: Elem) -> bool:
    try:
        _control(el).SetFocus()
        return True
    except Exception:
        return False


def expand(el: Elem, open_: bool = True) -> bool:
    try:
        p = _control(el).GetExpandCollapsePattern()
        (p.Expand if open_ else p.Collapse)()
        return True
    except Exception:
        return False


def read_text(hwnd: int | None = None, max_chars: int = 12000) -> str:
    """Penceredeki görünür metinleri (Document/Text/Edit) okur."""
    snap = snapshot(hwnd, max_elements=600)
    parts = []
    for e in snap.elements:
        if e.ctype in ("Text", "Document", "Edit", "ListItem", "DataItem", "Link") and e.name:
            parts.append(e.name if not e.value else f"{e.name}: {e.value}")
        elif e.value:
            parts.append(e.value)
        # Document öğelerinin tam metni (TextPattern)
        if e.ctype in ("Document", "Edit") and e.com is not None:
            try:
                txt = _control(e).GetTextPattern().DocumentRange.GetText(max_chars)
                if txt and txt not in parts:
                    parts.append(txt)
            except Exception:
                pass
    out = "\n".join(parts)
    return out[:max_chars]
