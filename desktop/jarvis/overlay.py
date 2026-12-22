"""Ekran üstü saydam katman: Jarvis ekrana yazı, işaret, kutu, ok ve altyazı çizer.

Windows'ta her zaman üstte, tıklamaları geçiren (WS_EX_TRANSPARENT) ve ekran
görüntülerine GİRMEYEN (WDA_EXCLUDEFROMCAPTURE) bir pencere kullanılır; böylece Jarvis'in
kendi gördüğü ekran görüntüsü işaretlerle kirlenmez. Çizim mantığı (öğeler, süreler,
yerleşim) platformdan bağımsızdır ve test edilebilir; tkinter yalnızca Windows'ta açılır.
"""

from __future__ import annotations

import itertools
import logging
import math
import queue
import sys
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Optional

log = logging.getLogger("jarvis.overlay")

KEY = "#010203"          # saydam renk anahtarı
CY, CY2, ICE, GOLD, OK, RED = "#5ad8ff", "#9beaff", "#e8f9ff", "#ffc35a", "#57ffb0", "#ff4a3d"
PANEL = "#04121f"
FONT = ("Segoe UI Semibold", 12)
MONO = ("Consolas", 10)
CAPTION_FONT = ("Segoe UI Semibold", 15)
STATES = {
    "listening": ("DİNLİYORUM", CY), "thinking": ("DÜŞÜNÜYORUM", GOLD),
    "acting": ("UYGULUYORUM", GOLD), "speaking": ("KONUŞUYORUM", OK),
    "live": ("CANLI · EKRANI GÖRÜYORUM", OK), "game": ("OYNUYORUM", OK),
}
_ids = itertools.count(1)


@dataclass
class Item:
    kind: str                      # point | box | arrow | text | caption | status
    x: float = 0
    y: float = 0
    x2: float = 0
    y2: float = 0
    text: str = ""
    color: str = CY
    expires: float = 0.0          # 0 = süresiz
    born: float = field(default_factory=time.time)
    id: int = field(default_factory=lambda: next(_ids))


def wrap(text: str, width: int) -> list[str]:
    """Basit kelime kaydırma (karakter sayısına göre)."""
    lines: list[str] = []
    for para in str(text).splitlines() or [""]:
        line = ""
        for word in para.split():
            if len(line) + len(word) + 1 > width and line:
                lines.append(line)
                line = word
            else:
                line = f"{line} {word}".strip()
        lines.append(line)
    return [ln for ln in lines if ln] or [""]


class Scene:
    """Çizilecek öğeler (iş parçacığı güvenli)."""

    def __init__(self):
        self.items: dict[int, Item] = {}
        self.lock = threading.Lock()
        self.version = 0

    def add(self, item: Item) -> int:
        with self.lock:
            if item.kind in ("caption", "status"):  # bunlardan tek tane olur
                for k in [k for k, v in self.items.items() if v.kind == item.kind]:
                    del self.items[k]
            self.items[item.id] = item
            self.version += 1
        return item.id

    def remove(self, kind: Optional[str] = None, keep: tuple[str, ...] = ()):
        with self.lock:
            for k in [k for k, v in self.items.items()
                      if (kind is None or v.kind == kind) and v.kind not in keep]:
                del self.items[k]
            self.version += 1

    def live(self, now: float | None = None) -> list[Item]:
        now = time.time() if now is None else now
        with self.lock:
            dead = [k for k, v in self.items.items() if v.expires and v.expires <= now]
            for k in dead:
                del self.items[k]
            if dead:
                self.version += 1
            return list(self.items.values())


def _label(c, x, y, text, color, font=FONT, pad=6, anchor_left=True, max_chars=48):
    lines = wrap(text, max_chars)
    lh = 18 if font is FONT else 14
    w = max(len(ln) for ln in lines) * (8 if font is FONT else 7) + pad * 2
    h = lh * len(lines) + pad * 2
    x0 = x if anchor_left else x - w
    c.create_rectangle(x0, y, x0 + w, y + h, fill=PANEL, outline=color, width=1)
    c.create_line(x0, y, x0 + 10, y, fill=color, width=3)
    for i, ln in enumerate(lines):
        c.create_text(x0 + pad, y + pad + i * lh, text=ln, anchor="nw", fill=ICE, font=font)
    return w, h


def render(c, items: list[Item], screen: tuple[int, int, int, int], now: float | None = None):
    """Öğeleri tkinter Canvas benzeri bir yüzeye çizer (koordinatlar ekran pikseli)."""
    now = time.time() if now is None else now
    vx, vy, vw, vh = screen
    for it in items:
        x, y, x2, y2 = it.x - vx, it.y - vy, it.x2 - vx, it.y2 - vy
        age = now - it.born
        if it.kind == "point":
            r = 9 + 7 * (0.5 + 0.5 * math.sin(age * 6))
            c.create_oval(x - r, y - r, x + r, y + r, outline=it.color, width=2)
            c.create_oval(x - 3, y - 3, x + 3, y + 3, fill=ICE, outline=ICE)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                c.create_line(x + dx * 22, y + dy * 22, x + dx * 30, y + dy * 30,
                              fill=it.color, width=2)
            if it.text:
                lx = x + 34 if x + 300 < vw else x - 34
                c.create_line(x + (22 if lx > x else -22), y, lx, y - 14, fill=it.color)
                _label(c, lx, y - 26, it.text, it.color, anchor_left=lx > x)
        elif it.kind == "box":
            c.create_rectangle(x, y, x2, y2, outline=it.color, width=2)
            L = max(8, min(22, (x2 - x) / 4, (y2 - y) / 4))
            for cx, cy, sx, sy in ((x, y, 1, 1), (x2, y, -1, 1), (x, y2, 1, -1), (x2, y2, -1, -1)):
                c.create_line(cx, cy, cx + sx * L, cy, fill=ICE, width=3)
                c.create_line(cx, cy, cx, cy + sy * L, fill=ICE, width=3)
            if it.text:
                _label(c, x, max(0, y - 34), it.text, it.color)
        elif it.kind == "arrow":
            c.create_line(x, y, x2, y2, fill=it.color, width=4, arrow="last",
                          arrowshape=(18, 22, 7))
            if it.text:
                _label(c, x + 8, y + 8, it.text, it.color)
        elif it.kind == "text":
            _label(c, x, y, it.text, it.color)
        elif it.kind == "caption":
            lines = wrap(it.text, max(30, int(vw * 0.55 / 9)))[-4:]
            h = 26 * len(lines) + 22
            w = min(vw - 80, max(len(ln) for ln in lines) * 9 + 120)
            x0, y0 = (vw - w) / 2, vh - h - 70
            c.create_rectangle(x0, y0, x0 + w, y0 + h, fill=PANEL, outline=CY, width=1)
            c.create_line(x0, y0, x0 + 64, y0, fill=CY, width=3)
            c.create_line(x0 + w - 64, y0 + h, x0 + w, y0 + h, fill=CY, width=3)
            c.create_text(x0 + 14, y0 + 11, text="JARVIS ›", anchor="nw", fill=CY, font=MONO)
            for i, ln in enumerate(lines):
                c.create_text(x0 + 92, y0 + 10 + i * 26, text=ln, anchor="nw", fill=ICE,
                              font=CAPTION_FONT)
        elif it.kind == "status":
            label, color = STATES.get(it.text, (it.text.upper(), CY))
            cx, cy, r = vw - 70, vh - 120, 26
            start = (age * 220) % 360
            c.create_oval(cx - r, cy - r, cx + r, cy + r, outline=PANEL, width=8)
            c.create_arc(cx - r, cy - r, cx + r, cy + r, start=start, extent=110,
                         style="arc", outline=color, width=4)
            c.create_arc(cx - r + 8, cy - r + 8, cx + r - 8, cy + r - 8, start=-start * 1.4,
                         extent=70, style="arc", outline=CY2, width=2)
            pr = 4 + 3 * (0.5 + 0.5 * math.sin(age * 5))
            c.create_oval(cx - pr, cy - pr, cx + pr, cy + pr, fill=color, outline=color)
            _label(c, cx - r - 12, cy - 12, label, color, font=MONO, anchor_left=False)


class Overlay:
    """Ekran katmanı denetleyicisi. API iş parçacığı güvenlidir; Windows dışında sessizce çalışır
    (öğeler tutulur, çizilmez)."""

    def __init__(self, enabled: bool = True):
        self.enabled = enabled
        self.scene = Scene()
        self._thread: Optional[threading.Thread] = None
        self._cmd: queue.Queue = queue.Queue()
        self.available = sys.platform == "win32"
        self.started = False

    # -------------------------------------------------------------- çizim API
    def _add(self, item: Item) -> int:
        if not self.enabled:
            return 0
        self.start()
        return self.scene.add(item)

    @staticmethod
    def _exp(seconds: float | None) -> float:
        return time.time() + seconds if seconds and seconds > 0 else 0.0

    def point(self, x, y, text="", seconds=4.0, color=CY) -> int:
        return self._add(Item("point", x, y, text=text, color=color, expires=self._exp(seconds)))

    def box(self, x, y, x2, y2, text="", seconds=8.0, color=CY) -> int:
        x, x2 = sorted((x, x2))
        y, y2 = sorted((y, y2))
        return self._add(Item("box", x, y, x2, y2, text, color, self._exp(seconds)))

    def arrow(self, x, y, x2, y2, text="", seconds=8.0, color=GOLD) -> int:
        return self._add(Item("arrow", x, y, x2, y2, text, color, self._exp(seconds)))

    def text(self, x, y, text, seconds=8.0, color=CY) -> int:
        return self._add(Item("text", x, y, text=text, color=color, expires=self._exp(seconds)))

    def caption(self, text: str, seconds: float = 9.0) -> int:
        text = " ".join(str(text).split())
        if not text:
            return 0
        if len(text) > 320:
            text = text[:317] + "…"
        return self._add(Item("caption", text=text, expires=self._exp(seconds)))

    def caption_append(self, more: str, seconds: float = 8.0) -> int:
        cur = next((i for i in self.scene.live() if i.kind == "caption"), None)
        base = cur.text if cur and time.time() - cur.born < 20 else ""
        return self.caption((base + " " + more).strip()[-320:], seconds)

    def status(self, state: str | None):
        if not state or state == "idle":
            self.scene.remove("status")
            return 0
        return self._add(Item("status", text=state, expires=self._exp(120)))

    def clear(self, keep_status: bool = True):
        self.scene.remove(keep=("status",) if keep_status else ())

    def items(self) -> list[dict]:
        return [{"kind": i.kind, "x": i.x, "y": i.y, "x2": i.x2, "y2": i.y2, "text": i.text}
                for i in self.scene.live()]

    # ---------------------------------------------------------------- pencere
    def start(self):
        if self.started or not self.available or not self.enabled:
            return
        self.started = True
        self._thread = threading.Thread(target=self._run, name="jarvis-overlay", daemon=True)
        self._thread.start()

    def stop(self):
        self._cmd.put("quit")

    def _run(self):  # pragma: no cover - yalnızca Windows
        try:
            import ctypes
            import tkinter as tk

            from .tools.computer import win32
            win32.set_dpi_aware()
            screen = win32.virtual_screen()
            root = tk.Tk()
            root.withdraw()
            root.overrideredirect(True)
            vx, vy, vw, vh = screen
            root.geometry(f"{vw}x{vh}+{vx}+{vy}")
            root.configure(bg=KEY)
            root.attributes("-topmost", True)
            root.attributes("-transparentcolor", KEY)
            canvas = tk.Canvas(root, bg=KEY, highlightthickness=0, width=vw, height=vh)
            canvas.pack(fill="both", expand=True)
            u = ctypes.windll.user32
            shown = {"on": False, "hwnd": 0}

            def show(on: bool):
                if on == shown["on"]:
                    return
                shown["on"] = on
                if not on:
                    root.withdraw()
                    return
                root.deiconify()
                root.update_idletasks()
                hwnd = u.GetParent(root.winfo_id()) or root.winfo_id()
                if hwnd != shown["hwnd"]:
                    shown["hwnd"] = hwnd
                    ex = u.GetWindowLongW(hwnd, -20)
                    # LAYERED | TRANSPARENT (tık geçirir) | TOOLWINDOW | NOACTIVATE | TOPMOST
                    u.SetWindowLongW(hwnd, -20, ex | 0x80000 | 0x20 | 0x80 | 0x08000000 | 0x8)
                    try:  # ekran görüntülerine girmesin (Windows 10 2004+)
                        u.SetWindowDisplayAffinity(hwnd, 0x11)
                    except Exception:  # noqa: BLE001
                        pass
                u.SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010)  # TOPMOST

            last = {"v": -1, "anim": False}

            def tick():
                try:
                    while True:
                        if self._cmd.get_nowait() == "quit":
                            root.destroy()
                            return
                except queue.Empty:
                    pass
                items = self.scene.live()
                show(bool(items))
                anim = any(i.kind in ("point", "status") for i in items)
                if items and (anim or self.scene.version != last["v"]):
                    canvas.delete("all")
                    render(canvas, items, screen)
                    last["v"] = self.scene.version
                elif not items and last["v"] != self.scene.version:
                    canvas.delete("all")
                    last["v"] = self.scene.version
                root.after(33 if anim else 120, tick)

            root.after(50, tick)
            root.mainloop()
        except Exception as e:  # noqa: BLE001
            log.warning("Ekran katmanı açılamadı: %s", e)
            self.available = False


OVERLAY = Overlay(enabled=False)  # app açılışta ayara göre etkinleştirir


def attach_bus(bus, overlay: Overlay, cfg) -> Any:
    """Olaylardan altyazı ve durum küresini besler."""
    sources: dict[str, str] = {}

    def on_event(ev: dict):
        oc = cfg.overlay
        if not overlay.enabled:
            return
        t = ev.get("type")
        if t == "user_message":
            sources[str(ev.get("session") or "")] = str(ev.get("source") or "")
        elif t == "assistant_message" and ev.get("final") and oc.captions != "never":
            sess = str(ev.get("session") or "")
            spoken = sources.get(sess) in ("voice", "live") or sess in ("voice", "live", "game") \
                or sess.startswith(("voice", "live"))
            if oc.captions == "always" or spoken:
                overlay.caption(ev.get("text", ""), oc.caption_seconds)
        elif t == "live_transcript" and ev.get("role") == "assistant" and oc.captions != "never":
            overlay.caption_append(ev.get("text", ""), oc.caption_seconds)
        elif t in ("status", "voice_state") and oc.status_orb:
            st = ev.get("state")
            overlay.status(None if st in ("idle", "muted", "wake", None) else st)
        elif t == "live_state" and oc.status_orb:
            overlay.status("live" if ev.get("active") else None)
        elif t == "game_state" and oc.status_orb:
            overlay.status("game" if ev.get("active") and not ev.get("paused") else None)
    return bus.subscribe(on_event)
