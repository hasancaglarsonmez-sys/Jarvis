"""Oyun pilotunun Windows ortamı: pencere bulma/odak, çizim alanı yakalama, girdi aygıtı,
kullanıcı devralma algılayıcısı. Testlerde aynı arayüzü uygulayan sahte bir ortam kullanılır."""

from __future__ import annotations

import sys
import time
from typing import Callable, Optional

from ..tools.computer import timeline, win32
from .pilot import WindowRef

_SELF_TITLES = ("j.a.r.v.i.s", "jarvis console")


def _is_self(w) -> bool:
    t = (w.title or "").lower()
    return any(s in t for s in _SELF_TITLES)


class Win32GameEnv:
    def __init__(self):
        self.device = timeline.Win32Device()
        self.watcher: Optional[win32.UserActivityWatcher] = None

    # ---------------------------------------------------------- pencere
    def find(self, title: str = "") -> Optional[WindowRef]:
        from ..tools.computer import tools as ct
        if title:
            w = ct._find_window(title)
        else:
            # Z sırasında en üstteki, Jarvis'in kendisi olmayan, simge durumunda olmayan pencere
            w = next((x for x in win32.list_windows() if not x.minimized and not _is_self(x)),
                     None)
        if w is None:
            return None
        return WindowRef(hwnd=w.hwnd, title=w.title, process=w.process, pid=w.pid)

    def input_blocked(self, w: WindowRef) -> bool:
        return bool(win32.process_elevated(w.pid)) and not win32.is_admin()

    def alive(self, w: WindowRef) -> bool:
        return win32.is_window(w.hwnd)

    def focus(self, w: WindowRef):
        win32.focus_window(w.hwnd)

    def is_foreground(self, w: WindowRef) -> bool:
        fg = win32.foreground_hwnd()
        if fg == w.hwnd:
            return True
        try:
            import ctypes
            from ctypes import wintypes
            pid = wintypes.DWORD()
            win32.user32.GetWindowThreadProcessId(fg, ctypes.byref(pid))
            return bool(w.pid) and pid.value == w.pid
        except Exception:
            return False

    def rect(self, w: WindowRef) -> tuple[int, int, int, int]:
        l, t, r, b = win32.client_rect(w.hwnd)
        if r - l < 50 or b - t < 50:
            l, t, r, b = win32.window_rect(w.hwnd)
        return l, t, r, b

    def grab(self, rect, width: int):
        from ..tools.computer import screen
        l, t, r, b = rect
        return screen.capture(region=(l, t, r - l, b - t), max_width=width).image

    # ------------------------------------------------------------ girdi
    def held(self) -> list[str]:
        return win32.held_keys() + [f"fare:{b}" for b in win32.held_buttons()]

    def release_all(self):
        win32.release_all()

    def prepare(self, on_activity: Callable[[str], None]):
        win32.precise_timer(True)
        self.watcher = win32.UserActivityWatcher(on_activity)
        self.watcher.start()
        self.watcher.ignore_until = time.time() + 1.5

    def ignore_user(self, seconds: float):
        if self.watcher:
            self.watcher.ignore_until = time.time() + seconds

    def finish(self):
        win32.precise_timer(False)
        if self.watcher:
            self.watcher.stop()
            self.watcher = None


def default_env():
    return Win32GameEnv() if sys.platform == "win32" else None
