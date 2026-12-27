"""Windows düşük seviye yardımcıları (ctypes): SendInput ile klavye/fare, pencere yönetimi, DPI.

pyautogui yerine doğrudan SendInput kullanılır: daha hızlı, Türkçe karakterleri (KEYEVENTF_UNICODE)
sorunsuz yazar ve ek bağımlılık gerektirmez.

Oyun uyumluluğu:
- Tuşlar donanım TARAMA KODU (KEYEVENTF_SCANCODE) ile gönderilir. DirectInput/Raw Input kullanan
  oyunlar yalnızca sanal tuş kodu (VK) gönderilen girdileri çoğu zaman görmez; tarama kodu ile
  gerçek klavye gibi algılanır. Medya tuşları gibi tarama kodu olmayanlar VK ile gider.
- Basılı tutulan tuşlar/fare düğmeleri takip edilir; release_all() hepsini bırakır (durdurma,
  bağlantı kopması, hata durumunda tuş takılı kalmaz).
- Göreli fare hareketi (MOUSEEVENTF_MOVE dx,dy) birinci şahıs oyunlarda kamerayı döndürür;
  imleci ışınlayan SetCursorPos oyunlarda işe yaramaz.
- Gönderilen her girdi dwExtraInfo=JARVIS_TAG ile işaretlenir; UserActivityWatcher kullanıcının
  GERÇEK klavye/fare kullanımını ayırt eder (oyun modunda kullanıcı devralınca duraklatma).
"""

from __future__ import annotations

import ctypes
import sys
import threading
import time
from dataclasses import dataclass
from typing import Callable, Optional

IS_WINDOWS = sys.platform == "win32"
JARVIS_TAG = 0x4A525653  # "JRVS": kendi girdilerimizi tanımak için dwExtraInfo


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
    user32.IsWindow.argtypes = (wintypes.HWND,)
    user32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    user32.GetWindowThreadProcessId.restype = wintypes.DWORD
    user32.GetForegroundWindow.restype = wintypes.HWND
    user32.SetForegroundWindow.argtypes = (wintypes.HWND,)
    user32.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
    user32.IsIconic.argtypes = (wintypes.HWND,)
    user32.GetWindowRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    user32.GetClientRect.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.RECT))
    user32.ClientToScreen.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.POINT))
    user32.PostMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM,
                                    wintypes.LPARAM)
    user32.GetWindow.argtypes = (wintypes.HWND, wintypes.UINT)
    user32.GetWindow.restype = wintypes.HWND
    user32.GetWindowLongW.argtypes = (wintypes.HWND, ctypes.c_int)
    user32.GetWindowLongW.restype = wintypes.LONG
    user32.AttachThreadInput.argtypes = (wintypes.DWORD, wintypes.DWORD, wintypes.BOOL)
    user32.VkKeyScanW.argtypes = (wintypes.WCHAR,)
    user32.VkKeyScanW.restype = ctypes.c_short
    user32.MapVirtualKeyW.argtypes = (wintypes.UINT, wintypes.UINT)
    user32.MapVirtualKeyW.restype = wintypes.UINT
    user32.BringWindowToTop.argtypes = (wintypes.HWND,)
    user32.SetCursorPos.argtypes = (ctypes.c_int, ctypes.c_int)
    user32.GetSystemMetrics.argtypes = (ctypes.c_int,)
    user32.LockWorkStation.restype = wintypes.BOOL
    kernel32.GetCurrentThreadId.restype = wintypes.DWORD

INPUT_MOUSE, INPUT_KEYBOARD = 0, 1
KEYEVENTF_EXTENDEDKEY = 0x0001
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
KEYEVENTF_SCANCODE = 0x0008
MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP = 0x0002, 0x0004
MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP = 0x0008, 0x0010
MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP = 0x0020, 0x0040
MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP = 0x0080, 0x0100
MOUSEEVENTF_WHEEL, MOUSEEVENTF_HWHEEL = 0x0800, 0x1000
MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_ABSOLUTE = 0x4000, 0x8000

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
    "altgr": 0xA5, "numenter": 0x0D, "multiply": 0x6A, "add": 0x6B, "subtract": 0x6D,
    "decimal": 0x6E, "divide": 0x6F,
}
for _i in range(1, 25):
    VK[f"f{_i}"] = 0x6F + _i
for _i in range(10):
    VK[f"num{_i}"] = 0x60 + _i
    VK[str(_i)] = 0x30 + _i
for _c in "abcdefghijklmnopqrstuvwxyz":
    VK[_c] = ord(_c.upper())

_ALIASES = {"control": "ctrl", "ctl": "ctrl", "option": "alt", "esc": "esc", "escape": "esc",
            "windows": "win", "başlat": "win", "sil": "delete", "giriş": "enter",
            "boşluk": "space", "spacebar": "space", "return": "enter", "arrowup": "up",
            "arrowdown": "down", "arrowleft": "left", "arrowright": "right", "yukarı": "up",
            "aşağı": "down", "sol": "left", "sağ": "right", "pgup": "pageup", "pgdn": "pagedown"}

# Tarama kodu kümesi 1 (US fiziksel konumları). Windows'ta MapVirtualKeyW etkin klavye
# düzenine göre doğru kodu verir; bu tablo diğer platformlarda (testler) ve yedek olarak kullanılır.
# 0xE0xx = genişletilmiş tuş.
_SCAN_FALLBACK: dict[int, int] = {
    0x08: 0x0E, 0x09: 0x0F, 0x0D: 0x1C, 0x10: 0x2A, 0x11: 0x1D, 0x12: 0x38, 0x14: 0x3A,
    0x1B: 0x01, 0x20: 0x39, 0x21: 0xE049, 0x22: 0xE051, 0x23: 0xE04F, 0x24: 0xE047,
    0x25: 0xE04B, 0x26: 0xE048, 0x27: 0xE04D, 0x28: 0xE050, 0x2C: 0xE037, 0x2D: 0xE052,
    0x2E: 0xE053, 0x5B: 0xE05B, 0x5C: 0xE05C, 0x5D: 0xE05D, 0x91: 0x46, 0xA0: 0x2A,
    0xA1: 0x36, 0xA2: 0x1D, 0xA3: 0xE01D, 0xA4: 0x38, 0xA5: 0xE038, 0xBB: 0x0D, 0xBD: 0x0C,
    0xBC: 0x33, 0xBE: 0x34, 0x6A: 0x37, 0x6B: 0x4E, 0x6D: 0x4A, 0x6E: 0x53, 0x6F: 0xE035,
    0x70: 0x3B, 0x71: 0x3C, 0x72: 0x3D, 0x73: 0x3E, 0x74: 0x3F, 0x75: 0x40, 0x76: 0x41,
    0x77: 0x42, 0x78: 0x43, 0x79: 0x44, 0x7A: 0x57, 0x7B: 0x58,
    0x60: 0x52, 0x61: 0x4F, 0x62: 0x50, 0x63: 0x51, 0x64: 0x4B, 0x65: 0x4C, 0x66: 0x4D,
    0x67: 0x47, 0x68: 0x48, 0x69: 0x49,
}
for _d, _s in zip("1234567890", range(0x02, 0x0C)):
    _SCAN_FALLBACK[ord(_d)] = _s
for _c, _s in zip("qwertyuiop", range(0x10, 0x1A)):
    _SCAN_FALLBACK[ord(_c.upper())] = _s
for _c, _s in zip("asdfghjkl", range(0x1E, 0x27)):
    _SCAN_FALLBACK[ord(_c.upper())] = _s
for _c, _s in zip("zxcvbnm", range(0x2C, 0x33)):
    _SCAN_FALLBACK[ord(_c.upper())] = _s

# Tarama kodu olmayan / VK ile daha güvenilir çalışan tuşlar (medya, tarayıcı, NumLock, Pause)
_VK_ONLY = {0x13, 0x90, 0xA6, 0xA7, 0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3}
# VK yolunda genişletilmiş bayrağı gerekenler
_EXTENDED = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B, 0x5C, 0x5D,
             0x6F, 0x90, 0xA3, 0xA5, 0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3, 0xA6, 0xA7}

# Test kancası: ayarlanırsa SendInput yerine girdi kayıtları (tuple) buraya gönderilir.
_SINK: Optional[Callable[[list], None]] = None


@dataclass(frozen=True)
class Key:
    vk: int
    scan: int = 0          # 0 = tarama kodu yok (VK ile gönder)
    ext: bool = False      # genişletilmiş (E0) tuş
    name: str = ""

    @property
    def ident(self) -> tuple:
        return ("sc", self.scan, self.ext) if self.scan else ("vk", self.vk)


def _scan_for(vk: int) -> tuple[int, bool]:
    if vk in _VK_ONLY:
        return 0, False
    code = 0
    if IS_WINDOWS and _SINK is None:
        try:
            code = int(user32.MapVirtualKeyW(vk, 4))  # MAPVK_VK_TO_VSC_EX
        except Exception:
            code = 0
    if not code:
        code = _SCAN_FALLBACK.get(vk, 0)
    if not code:
        return 0, False
    return code & 0xFF, (code & 0xFF00) in (0xE000, 0xE100)


def resolve_key(raw: str) -> Key:
    """'w', 'shift', 'f5', 'num4', 'sc:1e' (ham tarama kodu), 'sc:e048' (genişletilmiş)."""
    raw = raw.strip().lower()
    name = _ALIASES.get(raw, raw)
    if name.startswith("sc:"):
        code = int(name[3:], 16)
        scan, ext = code & 0xFF, (code & 0xFF00) == 0xE000
        vk = 0
        if IS_WINDOWS and _SINK is None:
            try:
                vk = int(user32.MapVirtualKeyW(code if ext else scan, 3))  # VSC_TO_VK_EX
            except Exception:
                vk = 0
        if not scan:
            raise ValueError(f"Geçersiz tarama kodu: {raw}")
        return Key(vk=vk, scan=scan, ext=ext, name=name)
    if name in VK:
        vk = VK[name]
    elif len(name) == 1 and IS_WINDOWS:
        res = user32.VkKeyScanW(name)
        if res == -1:
            raise ValueError(f"Bilinmeyen tuş: {raw}")
        vk = res & 0xFF
    else:
        raise ValueError(f"Bilinmeyen tuş: {raw}")
    scan, ext = _scan_for(vk)
    return Key(vk=vk, scan=scan, ext=ext, name=name)


def parse_keys(combo: str) -> list[Key]:
    """'ctrl+shift+esc' -> [Key(ctrl), Key(shift), Key(esc)]. '+' tuşu için 'plus' yaz."""
    keys = []
    for raw in str(combo).replace(" ", "").lower().split("+"):
        if raw:
            keys.append(resolve_key(raw))
    if not keys:
        raise ValueError("Tuş belirtilmedi.")
    return keys


def parse_combo(combo: str) -> list[int]:
    """'ctrl+shift+esc' -> [0x11, 0x10, 0x1B] (geriye uyumluluk)."""
    return [k.vk for k in parse_keys(combo)]


# ------------------------------------------------------------ gönderim
def _send(items: list) -> int:
    """items: ("k", vk, scan, flags) veya ("m", dx, dy, data, flags) kayıtları."""
    if not items:
        return 0
    if _SINK is not None:
        _SINK(list(items))
        return len(items)
    _require()
    n = len(items)
    arr = (INPUT * n)()
    for i, it in enumerate(items):
        if it[0] == "k":
            _, vk, scan, flags = it
            arr[i].type = INPUT_KEYBOARD
            arr[i].ki = KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags, time=0,
                                   dwExtraInfo=JARVIS_TAG)
        else:
            _, dx, dy, data, flags = it
            arr[i].type = INPUT_MOUSE
            arr[i].mi = MOUSEINPUT(dx=int(dx), dy=int(dy), mouseData=int(data) & 0xFFFFFFFF,
                                   dwFlags=flags, time=0, dwExtraInfo=JARVIS_TAG)
    return user32.SendInput(n, arr, ctypes.sizeof(INPUT))


def _key_rec(key: Key | int, up: bool = False) -> tuple:
    if isinstance(key, int):
        scan, ext = _scan_for(key)
        key = Key(vk=key, scan=scan, ext=ext)
    flags = KEYEVENTF_KEYUP if up else 0
    if key.scan:
        flags |= KEYEVENTF_SCANCODE
        if key.ext:
            flags |= KEYEVENTF_EXTENDEDKEY
        return ("k", key.vk, key.scan, flags)
    if key.vk in _EXTENDED:
        flags |= KEYEVENTF_EXTENDEDKEY
    return ("k", key.vk, 0, flags)


def _unicode_rec(unit: int, up: bool = False) -> tuple:
    return ("k", 0, unit, KEYEVENTF_UNICODE | (KEYEVENTF_KEYUP if up else 0))


# --------------------------------------------------- basılı tuş takibi
_LOCK = threading.RLock()
_HELD_KEYS: dict[tuple, Key] = {}
_HELD_BUTTONS: set[str] = set()


def key_event(key: Key, down: bool):
    """Tek tuş olayı (basılı durum takibiyle)."""
    with _LOCK:
        if down:
            _HELD_KEYS[key.ident] = key
        else:
            _HELD_KEYS.pop(key.ident, None)
        _send([_key_rec(key, up=not down)])


def key_down(combo: str):
    for k in parse_keys(combo):
        key_event(k, True)


def key_up(combo: str):
    for k in reversed(parse_keys(combo)):
        key_event(k, False)


def held_keys() -> list[str]:
    with _LOCK:
        return [k.name or hex(k.vk) for k in _HELD_KEYS.values()]


def held_buttons() -> list[str]:
    with _LOCK:
        return sorted(_HELD_BUTTONS)


def release_all() -> int:
    """Basılı kalan tüm tuşları ve fare düğmelerini bırakır. Bırakılan sayısını döndürür."""
    with _LOCK:
        keys = list(_HELD_KEYS.values())
        buttons = list(_HELD_BUTTONS)
        _HELD_KEYS.clear()
        _HELD_BUTTONS.clear()
        recs = [_key_rec(k, up=True) for k in reversed(keys)]
        recs += [_mouse_rec(_BUTTONS[b][1], data=_BUTTONS[b][2]) for b in buttons if b in _BUTTONS]
        try:
            _send(recs)
        except NotSupported:
            pass
    return len(keys) + len(buttons)


def press_combo(combo: str, repeat: int = 1, hold: float = 0.0):
    """Kısayol bas: 'ctrl+c', 'alt+tab', 'win+d', 'enter'. hold>0 ise o kadar saniye basılı tutar."""
    keys = parse_keys(combo)
    for i in range(max(1, int(repeat))):
        if hold > 0:
            for k in keys:
                key_event(k, True)
                time.sleep(0.008)
            time.sleep(min(float(hold), 30.0))
            for k in reversed(keys):
                key_event(k, False)
        else:
            with _LOCK:
                held = {k.ident for k in keys if k.ident in _HELD_KEYS}
                recs = [_key_rec(k) for k in keys] + \
                       [_key_rec(k, up=True) for k in reversed(keys) if k.ident not in held]
                _send(recs)
        if repeat > 1 and i < repeat - 1:
            time.sleep(0.03)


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
            batch.extend([_key_rec(vk), _key_rec(vk, up=True)])
            continue
        code = ord(ch)
        if code > 0xFFFF:  # UTF-16 vekil çiftleri
            code -= 0x10000
            units = [0xD800 + (code >> 10), 0xDC00 + (code & 0x3FF)]
        else:
            units = [code]
        for u in units:
            batch.append(_unicode_rec(u))
            batch.append(_unicode_rec(u, up=True))
        if interval:
            flush()
            time.sleep(interval)
    flush()


# ------------------------------------------------------------------- mouse
def _mouse_rec(flags: int, dx: int = 0, dy: int = 0, data: int = 0) -> tuple:
    return ("m", int(dx), int(dy), int(data), flags)


_BUTTONS = {
    "left": (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0),
    "right": (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 0),
    "middle": (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, 0),
    "x1": (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 1),
    "x2": (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 2),
}
_BUTTON_ALIASES = {"sol": "left", "sağ": "right", "orta": "middle", "l": "left", "r": "right",
                   "m": "middle", "back": "x1", "forward": "x2", "true": "left", "1": "left",
                   "2": "right", "3": "middle"}


def button_name(b) -> str:
    s = str(b if b not in (None, True) else "left").strip().lower()
    s = _BUTTON_ALIASES.get(s, s)
    if s not in _BUTTONS:
        raise ValueError(f"Bilinmeyen fare düğmesi: {b}")
    return s


def virtual_screen() -> tuple[int, int, int, int]:
    """Tüm monitörleri kapsayan sanal ekran: (sol, üst, genişlik, yükseklik)."""
    _require()
    return (user32.GetSystemMetrics(76), user32.GetSystemMetrics(77),
            max(1, user32.GetSystemMetrics(78)), max(1, user32.GetSystemMetrics(79)))


def _abs_rec(x: int, y: int, vs: tuple[int, int, int, int]) -> tuple:
    vx, vy, vw, vh = vs
    nx = round((x - vx) * 65535 / max(1, vw - 1))
    ny = round((y - vy) * 65535 / max(1, vh - 1))
    return _mouse_rec(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
                      max(0, min(65535, nx)), max(0, min(65535, ny)))


def move(x: int, y: int):
    """İmleci (x,y) ekran pikseline götürür: gerçek fare hareketi gibi (hover efektleri çalışır)."""
    x, y = int(x), int(y)
    if _SINK is not None:
        _send([_abs_rec(x, y, (0, 0, 1920, 1080))])
        return
    _require()
    try:
        _send([_abs_rec(x, y, virtual_screen())])
        cx, cy = cursor_pos()
        if abs(cx - x) > 1 or abs(cy - y) > 1:
            user32.SetCursorPos(x, y)
    except Exception:
        user32.SetCursorPos(x, y)


def move_rel(dx: int, dy: int):
    """Göreli fare hareketi (oyunlarda kamera/nişan). Pozitif dx sağa, pozitif dy aşağı."""
    _send([_mouse_rec(MOUSEEVENTF_MOVE, int(dx), int(dy))])


def move_rel_smooth(dx: int, dy: int, duration: float = 0.15, rate: int = 125):
    """Göreli hareketi süreye yayar (oyun kamerası için doğal dönüş)."""
    steps = max(1, int(max(0.0, duration) * rate))
    sx = sy = 0
    t0 = time.perf_counter()
    for i in range(1, steps + 1):
        tx, ty = round(dx * i / steps), round(dy * i / steps)
        if tx != sx or ty != sy:
            move_rel(tx - sx, ty - sy)
            sx, sy = tx, ty
        if steps > 1:
            _sleep_until(t0 + duration * i / steps)


def idle_seconds() -> Optional[float]:
    """Son klavye/fare hareketinden beri geçen süre (Jarvis'in kendi girdileri de sayılır). Windows değilse None."""
    if not IS_WINDOWS:
        return None

    class LASTINPUTINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.UINT), ("dwTime", wintypes.DWORD)]
    info = LASTINPUTINFO(ctypes.sizeof(LASTINPUTINFO), 0)
    if not user32.GetLastInputInfo(ctypes.byref(info)):
        return None
    return ((kernel32.GetTickCount() - info.dwTime) & 0xFFFFFFFF) / 1000.0      # sayaç 49 günde bir başa döner


def cursor_pos() -> tuple[int, int]:
    _require()
    pt = wintypes.POINT()
    user32.GetCursorPos(ctypes.byref(pt))
    return pt.x, pt.y


def mouse_button(button: str, down: bool):
    b = button_name(button)
    d, u, data = _BUTTONS[b]
    with _LOCK:
        if down:
            _HELD_BUTTONS.add(b)
        else:
            _HELD_BUTTONS.discard(b)
        _send([_mouse_rec(d if down else u, data=data)])


def mouse_down(button: str = "left"):
    mouse_button(button, True)


def mouse_up(button: str = "left"):
    mouse_button(button, False)


def click(x: int | None, y: int | None, button: str = "left", clicks: int = 1,
          hold: float = 0.0):
    """(x,y) yoksa imlecin olduğu yerde tıklar. hold>0: düğmeyi o kadar saniye basılı tutar."""
    if x is not None and y is not None:
        move(x, y)
        time.sleep(0.02)
    b = button_name(button)
    d, u, data = _BUTTONS[b]
    for i in range(max(1, int(clicks))):
        if hold > 0:
            mouse_button(b, True)
            time.sleep(min(float(hold), 30.0))
            mouse_button(b, False)
        else:
            _send([_mouse_rec(d, data=data), _mouse_rec(u, data=data)])
        if clicks > 1:
            time.sleep(0.06)


def glide(x: int, y: int, duration: float = 0.25):
    """İmleci insan gibi yumuşak bir eğriyle hedefe götürür."""
    try:
        sx, sy = cursor_pos()
    except Exception:
        move(x, y)
        return
    steps = max(6, int(duration * 90))
    t0 = time.perf_counter()
    for i in range(1, steps + 1):
        p = i / steps
        e = p * p * (3 - 2 * p)  # smoothstep
        move(int(sx + (x - sx) * e), int(sy + (y - sy) * e))
        _sleep_until(t0 + duration * p)


def drag(x1: int, y1: int, x2: int, y2: int, duration: float = 0.35, button: str = "left"):
    move(x1, y1)
    time.sleep(0.05)
    mouse_down(button)
    try:
        steps = max(8, int(duration * 60))
        for i in range(1, steps + 1):
            move(int(x1 + (x2 - x1) * i / steps), int(y1 + (y2 - y1) * i / steps))
            time.sleep(duration / steps)
    finally:
        mouse_up(button)


def scroll(amount: int, x: int | None = None, y: int | None = None, horizontal: bool = False):
    """amount > 0 yukarı (veya sağ), < 0 aşağı. 1 birim = 1 tekerlek çentiği."""
    if x is not None and y is not None:
        move(x, y)
        time.sleep(0.02)
    flag = MOUSEEVENTF_HWHEEL if horizontal else MOUSEEVENTF_WHEEL
    step = 1 if amount > 0 else -1
    for _ in range(abs(int(amount))):
        _send([_mouse_rec(flag, data=120 * step)])
        time.sleep(0.01)


# ----------------------------------------------------------- zamanlama
def _sleep_until(deadline: float):
    while True:
        left = deadline - time.perf_counter()
        if left <= 0:
            return
        time.sleep(left if left > 0.003 else 0)


_TIMER_REFS = 0


def precise_timer(on: bool):
    """Windows zamanlayıcı çözünürlüğünü 1 ms'ye indirir (oyun girdilerinde hassas süre)."""
    global _TIMER_REFS
    if not IS_WINDOWS:
        return
    try:
        winmm = ctypes.WinDLL("winmm")
        if on:
            _TIMER_REFS += 1
            if _TIMER_REFS == 1:
                winmm.timeBeginPeriod(1)
        elif _TIMER_REFS > 0:
            _TIMER_REFS -= 1
            if _TIMER_REFS == 0:
                winmm.timeEndPeriod(1)
    except Exception:
        pass


# ------------------------------------------------ yetki (UIPI) denetimi
def is_admin() -> bool:
    if not IS_WINDOWS:
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def process_elevated(pid: int) -> Optional[bool]:
    """Süreç yönetici olarak mı çalışıyor? (Yönetici süreçlere yönetici olmayan Jarvis'in
    girdisi Windows tarafından engellenir.) Bilinmiyorsa None."""
    if not IS_WINDOWS or not pid:
        return None
    h = kernel32.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    if not h:
        return None
    tok = wintypes.HANDLE()
    try:
        advapi = ctypes.WinDLL("advapi32", use_last_error=True)
        if not advapi.OpenProcessToken(h, 0x0008, ctypes.byref(tok)):  # TOKEN_QUERY
            return True if ctypes.get_last_error() == 5 else None
        val, ret = wintypes.DWORD(0), wintypes.DWORD(0)
        ok = advapi.GetTokenInformation(tok, 20, ctypes.byref(val), 4, ctypes.byref(ret))
        return bool(val.value) if ok else None
    except Exception:
        return None
    finally:
        if tok:
            kernel32.CloseHandle(tok)
        kernel32.CloseHandle(h)


# --------------------------------------------- kullanıcı devralma algılayıcı
class UserActivityWatcher:
    """Kullanıcının GERÇEK klavye/fare kullanımını (Jarvis'in kendi girdileri hariç) algılar.

    Düşük seviye kancalar (WH_KEYBOARD_LL / WH_MOUSE_LL) ayrı bir iş parçacığında çalışır;
    enjekte edilmiş olaylar (LLKHF_INJECTED / LLMHF_INJECTED) yok sayılır. Yalnızca oyun modu
    sırasında açık tutulur. on_activity(kind) iş parçacığından çağrılır, hızlı olmalıdır."""

    def __init__(self, on_activity: Callable[[str], None], mouse_threshold: int = 60):
        self.on_activity = on_activity
        self.mouse_threshold = mouse_threshold
        self._thread: Optional[threading.Thread] = None
        self._tid = 0
        self._last_pt: Optional[tuple[int, int]] = None
        self._acc = 0
        self.ignore_until = 0.0

    def start(self) -> bool:
        if not IS_WINDOWS or self._thread:
            return False
        ready = threading.Event()
        self._thread = threading.Thread(target=self._run, args=(ready,), daemon=True,
                                        name="jarvis-user-watch")
        self._thread.start()
        ready.wait(2)
        return True

    def stop(self):
        if self._tid:
            try:
                user32.PostThreadMessageW(self._tid, 0x0012, 0, 0)  # WM_QUIT
            except Exception:
                pass
        self._thread = None
        self._tid = 0

    def _fire(self, kind: str):
        if time.time() < self.ignore_until:
            return
        try:
            self.on_activity(kind)
        except Exception:
            pass

    def _run(self, ready: threading.Event):  # pragma: no cover - yalnızca Windows
        LRESULT = ctypes.c_ssize_t
        HOOKPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)

        class KBDLL(ctypes.Structure):
            _fields_ = [("vkCode", wintypes.DWORD), ("scanCode", wintypes.DWORD),
                        ("flags", wintypes.DWORD), ("time", wintypes.DWORD),
                        ("dwExtraInfo", ULONG_PTR)]

        class MSLL(ctypes.Structure):
            _fields_ = [("pt", wintypes.POINT), ("mouseData", wintypes.DWORD),
                        ("flags", wintypes.DWORD), ("time", wintypes.DWORD),
                        ("dwExtraInfo", ULONG_PTR)]

        user32.CallNextHookEx.argtypes = (wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM,
                                          wintypes.LPARAM)
        user32.CallNextHookEx.restype = LRESULT
        user32.SetWindowsHookExW.argtypes = (ctypes.c_int, HOOKPROC, wintypes.HINSTANCE,
                                             wintypes.DWORD)
        user32.SetWindowsHookExW.restype = wintypes.HHOOK

        def kb(n, w, l):
            if n == 0:
                info = ctypes.cast(l, ctypes.POINTER(KBDLL)).contents
                if not info.flags & 0x10 and info.dwExtraInfo != JARVIS_TAG and \
                        w in (0x0100, 0x0104):  # WM_KEYDOWN, WM_SYSKEYDOWN
                    self._fire("keyboard")
            return user32.CallNextHookEx(None, n, w, l)

        def ms(n, w, l):
            if n == 0:
                info = ctypes.cast(l, ctypes.POINTER(MSLL)).contents
                if not info.flags & 0x01 and info.dwExtraInfo != JARVIS_TAG:
                    if w == 0x0200:  # WM_MOUSEMOVE
                        p = (info.pt.x, info.pt.y)
                        if self._last_pt:
                            self._acc += abs(p[0] - self._last_pt[0]) + abs(p[1] - self._last_pt[1])
                        self._last_pt = p
                        if self._acc >= self.mouse_threshold:
                            self._acc = 0
                            self._fire("mouse")
                    elif w in (0x0201, 0x0204, 0x0207, 0x020A):
                        self._fire("mouse")
            return user32.CallNextHookEx(None, n, w, l)

        self._kb_proc, self._ms_proc = HOOKPROC(kb), HOOKPROC(ms)  # referansları canlı tut
        self._tid = kernel32.GetCurrentThreadId()
        hk = user32.SetWindowsHookExW(13, self._kb_proc, None, 0)
        hm = user32.SetWindowsHookExW(14, self._ms_proc, None, 0)
        ready.set()
        msg = wintypes.MSG()
        try:
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                pass
        finally:
            if hk:
                user32.UnhookWindowsHookEx(hk)
            if hm:
                user32.UnhookWindowsHookEx(hm)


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


def client_rect(hwnd) -> tuple[int, int, int, int]:
    """Pencerenin çizim alanı (başlık çubuğu/kenarlık hariç) ekran koordinatlarında."""
    _require()
    r = wintypes.RECT()
    user32.GetClientRect(hwnd, ctypes.byref(r))
    pt = wintypes.POINT(0, 0)
    user32.ClientToScreen(hwnd, ctypes.byref(pt))
    return pt.x, pt.y, pt.x + r.right, pt.y + r.bottom


def is_window(hwnd) -> bool:
    _require()
    return bool(user32.IsWindow(hwnd))


def foreground_hwnd() -> int:
    _require()
    return int(user32.GetForegroundWindow() or 0)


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
        _send([_key_rec(0x12), _key_rec(0x12, up=True)])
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


# --------------------------------------------------------- pencere yerleşimi
def monitor_work_areas() -> list[tuple[int, int, int, int]]:
    """Monitörlerin görev çubuğu hariç çalışma alanları (sol, üst, sağ, alt); birincil önce."""
    _require()

    class MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT),
                    ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]

    found: list[tuple[int, int, int, int, bool]] = []
    proc_t = ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HMONITOR, wintypes.HDC,
                                ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)

    def cb(hmon, hdc, lprc, lparam):
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            r = mi.rcWork
            found.append((r.left, r.top, r.right, r.bottom, bool(mi.dwFlags & 1)))
        return 1

    user32.EnumDisplayMonitors(None, None, proc_t(cb), 0)
    found.sort(key=lambda m: (not m[4], m[0], m[1]))
    return [m[:4] for m in found] or [(0, 0, user32.GetSystemMetrics(0),
                                       user32.GetSystemMetrics(1))]


def _frame_margins(hwnd) -> tuple[int, int, int, int]:
    """Windows 10/11'in görünmez pencere kenarları (DWM gölge payı)."""
    try:
        r = wintypes.RECT()
        f = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(r))
        ctypes.windll.dwmapi.DwmGetWindowAttribute(wintypes.HWND(hwnd), 9, ctypes.byref(f),
                                                   ctypes.sizeof(f))
        return (f.left - r.left, f.top - r.top, r.right - f.right, r.bottom - f.bottom)
    except Exception:
        return (0, 0, 0, 0)


def place_window(hwnd: int, x: int, y: int, w: int, h: int) -> bool:
    """Pencereyi görünür kenarları tam (x, y, w, h) olacak şekilde yerleştirir."""
    _require()
    if user32.IsIconic(hwnd) or user32.IsZoomed(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
        time.sleep(0.05)
    dl, dt, dr, db = _frame_margins(hwnd)
    return bool(user32.SetWindowPos(hwnd, None, x - dl, y - dt, w + dl + dr, h + dt + db,
                                    0x0004 | 0x0010))  # NOZORDER | NOACTIVATE
