"""Windows düşük seviye yardımcıları (ctypes): SendInput ile klavye/fare, pencere yönetimi, DPI.

pyautogui yerine doğrudan SendInput kullanılır: daha hızlı, Türkçe karakterleri (KEYEVENTF_UNICODE)
sorunsuz yazar ve ek bağımlılık gerektirmez.
"""

from __future__ import annotations

import ctypes
import sys
import time
from dataclasses import dataclass
from typing import Optional

IS_WINDOWS = sys.platform == "win32"


class NotSupported(RuntimeError):
    pass


def _require():
    if not IS_WINDOWS:
        raise NotSupported("Bu işlem yalnızca Windows'ta çalışır.")


if IS_WINDOWS:
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    try:
        dwmapi = ctypes.WinDLL("dwmapi")
    except OSError:  # pragma: no cover
        dwmapi = None

    ULONG_PTR = ctypes.c_size_t

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG),
                    ("mouseData", wintypes.DWORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ULONG_PTR)]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD),
                    ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD),
                    ("dwExtraInfo", ULONG_PTR)]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [("uMsg", wintypes.DWORD), ("wParamL", wintypes.WORD),
                    ("wParamH", wintypes.WORD)]

    class _INPUTUNION(ctypes.Union):
        _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]

    class INPUT(ctypes.Structure):
        _anonymous_ = ("u",)
        _fields_ = [("type", wintypes.DWORD), ("u", _INPUTUNION)]

    user32.SendInput.argtypes = (wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int)
    user32.SendInput.restype = wintypes.UINT
    user32.GetWindowTextLengthW.argtypes = (wintypes.HWND,)
    user32.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    user32.GetClassNameW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    user32.IsWindowVisible.argtypes = (wintypes.HWND,)
    user32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    user32.GetWindowThreadProcessId.restype = wintypes.DWORD
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.SetForegroundWindow.argtypes = (wintypes.HWND,)
    user32.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
    user32.IsIconic.argtypes = (wintypes.HWND,)
    user32.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    user32.PostMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM,
                                    wintypes.LPARAM)
    user32.GetWindow.argtypes = (wintypes.HWND, wintypes.UINT)
    user32.GetWindow.restype = wintypes.HWND
    user32.GetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int)
    user32.GetWindowLongW.restype = wintypes.LONG
    user32.AttachThreadInput.argtypes = (wintypes.DWORD, wintypes.DWORD, wintypes.BOOL)
    user32.VkKeyScanW.argtypes = (wintypes.WCHAR,)
    user32.VkKeyScanW.restype = ctypes.c_short
    user32.BringWindowToTop.argtypes = (wintypes.HWND,)
    user32.SetCursorPos.argtypes = (ctypes.c_int, ctypes.c_int)
    user32.LockWorkStation.restype = wintypes.BOOL
    kernel32.GetCurrentThreadId.restype = wintypes.DWORD

INPUT_MOUSE, INPUT_KEYBOARD = 0, 1
KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP = 0x0002, 0x0004
MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP = 0x0008, 0x0010
MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP = 0x0020, 0x0040
MOUSEEVENTF_WHEEL, MOUSEEVENTF_HWHEEL = 0x0800, 0x1000

VK: dict[str, int] = {
    "backspace": 0x08, "tab": 0x09, "enter": 0x0D, "return": 0x0D, "shift": 0x10,
    "ctrl": 0x11, "control": 0x11, "alt": 0x12, "pause": 0x13, "capslock": 0x14,
    "esc": 0x1B, "escape": 0x1B, "space": 0x20, "pageup": 0x21, "pgup": 0x21,
    "pagedown": 0x22, "pgdn": 0x22, "end": 0x23, "home": 0x24, "left": 0x25, "up": 0x26,
    "right": 0x27, "down": 0x28, "printscreen": 0x2C, "prtsc": 0x2C, "insert": 0x2D,
    "ins": 0x2D, "delete": 0x2E, "del": 0x2E, "win": 0x5B, "windows": 0x5B, "lwin": 0x5B,
    "rwin": 0x5C, "cmd": 0x5B, "super": 0x5B, "apps": 0x5D, "menu": 0x5D,
    "numlock": 0x90, "scrolllock": 0x91, "volumemute": 0xAD, "volumedown": 0xAE,
    "volumeup": 0xAF, "nexttrack": 0xB0, "prevtrack": 0xB1, "mediastop": 0xB2,
    "playpause": 0xB3, "browserback": 0xA6, "browserforward": 0xA7,
    "plus": 0xBB, "minus": 0xBD, "comma": 0xBC, "period": 0xBE,
    "lshift": 0xA0, "rshift": 0xA1, "lctrl": 0xA2, "rctrl": 0xA3, "lalt": 0xA4, "ralt": 0xA5,
    "altgr": 0xA5,
}
for _i in range(1, 25):
    VK[f"f{_i}"] = 0x6F + _i
for _i in range(10):
    VK[f"num{_i}"] = 0x60 + _i
    VK[str(_i)] = 0x30 + _i
for _c in "abcdefghijklmnopqrstuvwxyz":
    VK[_c] = ord(_c.upper())

_EXTENDED = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B, 0x5C, 0x5D,
             0x6F, 0x90, 0xA3, 0xA5, 0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3, 0xA6, 0xA7}

_ALIASES = {"control": "ctrl", "ctl": "ctrl", "option": "alt", "esc": "esc",
            "windows": "win", "başlat": "win", "sil": "delete", "giriş": "enter"}


def _send(inputs: list) -> int:
    _require()
    n = len(inputs)
    if n == 0:
        return 0
    arr = (INPUT * n)(*inputs)
    sent = user32.SendInput(n, arr, ctypes.sizeof(INPUT))
    return sent


def _key_input(vk: int, up: bool = False, scan: int = 0, unicode: bool = False):
    flags = 0
    if unicode:
        flags |= KEYEVENTF_UNICODE
    elif vk in _EXTENDED:
        flags |= KEYEVENTF_EXTENDEDKEY
    if up:
        flags |= KEYEVENTF_KEYUP
    inp = INPUT(type=INPUT_KEYBOARD)
    inp.ki = KEYBDINPUT(wVk=0 if unicode else vk, wScan=scan, dwFlags=flags, time=0,
                        dwExtraInfo=0)
    return inp


def parse_combo(combo: str) -> list[int]:
    """'ctrl+shift+esc' -> [0x11, 0x10, 0x1B]."""
    keys = []
    for raw in combo.replace(" ", "").lower().split("+"):
        if not raw:
            continue
        name = _ALIASES.get(raw, raw)
        if name in VK:
            keys.append(VK[name])
        elif len(name) == 1 and IS_WINDOWS:
            res = user32.VkKeyScanW(name)
            if res == -1:
                raise ValueError(f"Bilinmeyen tuş: {raw}")
            keys.append(res & 0xFF)
        else:
            raise ValueError(f"Bilinmeyen tuş: {raw}")
    return keys


def press_combo(combo: str, repeat: int = 1):
    """Kısayol bas: 'ctrl+c', 'alt+tab', 'win+d', 'enter'."""
    keys = parse_combo(combo)
    for _ in range(max(1, repeat)):
        inputs = [_key_input(k) for k in keys] + [_key_input(k, up=True) for k in reversed(keys)]
        _send(inputs)
        if repeat > 1:
            time.sleep(0.03)


def key_down(combo: str):
    _send([_key_input(k) for k in parse_combo(combo)])


def key_up(combo: str):
    _send([_key_input(k, up=True) for k in reversed(parse_combo(combo))])


def type_text(text: str, interval: float = 0.0):
    """Unicode metin yazar (Türkçe karakterler dahil). \\n -> Enter, \\t -> Tab."""
    batch: list = []

    def flush():
        if batch:
            for i in range(0, len(batch), 200):
                _send(batch[i:i + 200])
            batch.clear()

    for ch in text:
        if ch == "\r":
            continue
        if ch in "\n\t":
            vk = 0x0D if ch == "\n" else 0x09
            batch.extend([_key_input(vk), _key_input(vk, up=True)])
            continue
        code = ord(ch)
        if code > 0xFFFF:  # UTF-16 vekil çiftleri
            code -= 0x10000
            units = [0xD800 + (code >> 10), 0xDC00 + (code & 0x3FF)]
        else:
            units = [code]
        for u in units:
            batch.append(_key_input(0, scan=u, unicode=True))
            batch.append(_key_input(0, scan=u, unicode=True, up=True))
        if interval:
            flush()
            time.sleep(interval)
    flush()


# ------------------------------------------------------------------- mouse
def move(x: int, y: int):
    _require()
    user32.SetCursorPos(int(x), int(y))


def cursor_pos() -> tuple[int, int]:
    _require()
    pt = wintypes.POINT()
    user32.GetCursorPos(ctypes.byref(pt))
    return pt.x, pt.y


def _mouse(flags: int, data: int = 0):
    inp = INPUT(type=INPUT_MOUSE)
    inp.mi = MOUSEINPUT(dx=0, dy=0, mouseData=data & 0xFFFFFFFF, dwFlags=flags, time=0,
                        dwExtraInfo=0)
    return inp


_BUTTONS = {
    "left": (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
    "right": (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
    "middle": (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP),
}


def click(x: int, y: int, button: str = "left", clicks: int = 1):
    move(x, y)
    time.sleep(0.02)
    down, up = _BUTTONS.get(button, _BUTTONS["left"])
    for i in range(max(1, clicks)):
        _send([_mouse(down), _mouse(up)])
        if clicks > 1:
            time.sleep(0.06)


def mouse_down(button: str = "left"):
    _send([_mouse(_BUTTONS[button][0])])


def mouse_up(button: str = "left"):
    _send([_mouse(_BUTTONS[button][1])])


def drag(x1: int, y1: int, x2: int, y2: int, duration: float = 0.35, button: str = "left"):
    move(x1, y1)
    time.sleep(0.05)
    mouse_down(button)
    steps = max(8, int(duration * 60))
    for i in range(1, steps + 1):
        move(int(x1 + (x2 - x1) * i / steps), int(y1 + (y2 - y1) * i / steps))
        time.sleep(duration / steps)
    mouse_up(button)


def scroll(amount: int, x: int | None = None, y: int | None = None, horizontal: bool = False):
    """amount > 0 yukarı (veya sağ), < 0 aşağı. 1 birim = 1 tekerlek çentiği."""
    if x is not None and y is not None:
        move(x, y)
        time.sleep(0.02)
    flag = MOUSEEVENTF_HWHEEL if horizontal else MOUSEEVENTF_WHEEL
    step = 1 if amount > 0 else -1
    for _ in range(abs(int(amount))):
        _send([_mouse(flag, 120 * step)])
        time.sleep(0.01)


# ----------------------------------------------------------------- windows
@dataclass
class WindowInfo:
    hwnd: int
    title: str
    class_name: str
    pid: int
    process: str
    rect: tuple[int, int, int, int]
    minimized: bool
    foreground: bool = False

    def short(self) -> str:
        flag = " [aktif]" if self.foreground else (" [simge]" if self.minimized else "")
        return f'"{self.title}" ({self.process}){flag}'


def set_dpi_aware():
    if not IS_WINDOWS:
        return
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)  # PER_MONITOR_AWARE
    except Exception:
        try:
            user32.SetProcessDPIAware()
        except Exception:
            pass


def _window_text(hwnd) -> str:
    n = user32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(n + 1)
    user32.GetWindowTextW(hwnd, buf, n + 1)
    return buf.value


def _class_name(hwnd) -> str:
    buf = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, buf, 256)
    return buf.value


def _is_cloaked(hwnd) -> bool:
    if dwmapi is None:
        return False
    val = ctypes.c_int(0)
    try:
        dwmapi.DwmGetWindowAttribute(wintypes.HWND(hwnd), 14, ctypes.byref(val),
                                     ctypes.sizeof(val))
    except Exception:
        return False
    return val.value != 0


def _proc_name(pid: int) -> str:
    try:
        import psutil
        return psutil.Process(pid).name()
    except Exception:
        return "?"


def window_rect(hwnd) -> tuple[int, int, int, int]:
    r = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r.left, r.top, r.right, r.bottom


def list_windows() -> list[WindowInfo]:
    _require()
    fg = user32.GetForegroundWindow()
    result: list[WindowInfo] = []
    proto = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, _):
        if not user32.IsWindowVisible(hwnd) or user32.GetWindowTextLengthW(hwnd) == 0:
            return True
        ex = user32.GetWindowLongW(hwnd, -20)
        if ex & 0x80 and not ex & 0x40000:  # WS_EX_TOOLWINDOW ve APPWINDOW değil
            return True
        if _is_cloaked(hwnd):
            return True
        title = _window_text(hwnd)
        cls = _class_name(hwnd)
        if cls in ("Progman", "WorkerW", "Shell_TrayWnd") or title in ("Program Manager",):
            return True
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        result.append(WindowInfo(hwnd=int(hwnd), title=title, class_name=cls, pid=pid.value,
                                 process=_proc_name(pid.value), rect=window_rect(hwnd),
                                 minimized=bool(user32.IsIconic(hwnd)),
                                 foreground=(hwnd == fg)))
        return True

    user32.EnumWindows(proto(cb), 0)
    return result


def foreground_window() -> Optional[WindowInfo]:
    _require()
    fg = user32.GetForegroundWindow()
    for w in list_windows():
        if w.hwnd == fg:
            return w
    if fg:
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(fg, ctypes.byref(pid))
        return WindowInfo(hwnd=int(fg), title=_window_text(fg), class_name=_class_name(fg),
                          pid=pid.value, process=_proc_name(pid.value), rect=window_rect(fg),
                          minimized=False, foreground=True)
    return None


SW_MINIMIZE, SW_MAXIMIZE, SW_RESTORE, SW_SHOW = 6, 3, 9, 5


def focus_window(hwnd: int) -> bool:
    _require()
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    fg = user32.GetForegroundWindow()
    if fg == hwnd:
        return True
    cur_thread = kernel32.GetCurrentThreadId()
    fg_thread = user32.GetWindowThreadProcessId(fg, None) if fg else 0
    attached = False
    if fg_thread and fg_thread != cur_thread:
        attached = bool(user32.AttachThreadInput(cur_thread, fg_thread, True))
    try:
        user32.BringWindowToTop(hwnd)
        ok = bool(user32.SetForegroundWindow(hwnd))
    finally:
        if attached:
            user32.AttachThreadInput(cur_thread, fg_thread, False)
    if not ok or user32.GetForegroundWindow() != hwnd:
        # Alt tuşu hilesi: Windows'un ön plan kilidini aşar
        _send([_key_input(0x12), _key_input(0x12, up=True)])
        ok = bool(user32.SetForegroundWindow(hwnd))
    time.sleep(0.05)
    return ok or user32.GetForegroundWindow() == hwnd


def show_window(hwnd: int, cmd: int):
    _require()
    user32.ShowWindow(hwnd, cmd)


def close_window(hwnd: int):
    _require()
    user32.PostMessageW(hwnd, 0x0010, 0, 0)  # WM_CLOSE


def lock_workstation():
    _require()
    user32.LockWorkStation()


def screen_size() -> tuple[int, int]:
    _require()
    return user32.GetSystemMetrics(0), user32.GetSystemMetrics(1)
