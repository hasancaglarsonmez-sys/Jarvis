"""Windows arkası: pencere, ses, ekran, ağ, medya, uygulama ve açılış işleri. Ek program gerekmez: WinAPI (ctypes), COM (pycaw)
ve Windows PowerShell (kabuk.py). Linux eşi aynı işlev adlarını taşır; araclar.py hangisinde çalıştığını bilmez."""

from __future__ import annotations

import ctypes
import json
import logging
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Optional

from ..computer import win32
from .kabuk import KABUK, NO_WINDOW, KabukHatasi, tirnak
from .ortak import benzer, kucuk, sade

log = logging.getLogger("jarvis.pc")
IS_WINDOWS = sys.platform == "win32"
if IS_WINDOWS:
    import winreg
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32", use_last_error=True)      # kendi kopyamız: win32.py'nin işlev tanımlarına karışmasın
    user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, *[ctypes.c_int] * 4, wintypes.UINT]
    user32.IsZoomed.argtypes = user32.IsIconic.argtypes = [wintypes.HWND]
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]


def calistir(argv: list[str], sure: float = 15) -> tuple[int, str]:
    """Konsol programı (netsh, powercfg…): çıktısı Windows'un konsol kod sayfasındadır"""
    r = subprocess.run(argv, capture_output=True, timeout=sure, creationflags=NO_WINDOW)
    return r.returncode, ((r.stdout or b"") + (r.stderr or b"")).decode("oem" if IS_WINDOWS else "utf-8", "replace")


# ------------------------------------------------------------------ pencereler
def pencereler(hepsi: bool = False) -> list[win32.WindowInfo]:
    """Açık pencereler, en üstteki önce; Jarvis'in kendi pencereleri yalnız hepsi=True ise"""
    return [w for w in win32.list_windows() if hepsi or w.pid != os.getpid()]


def jarvis_onde() -> bool:
    w = win32.foreground_window()
    return bool(w and w.pid == os.getpid())


def aktif() -> Optional[win32.WindowInfo]:
    """Öndeki pencere; öndeki Jarvis'in kendisiyse hemen arkasındaki"""
    L = pencereler()
    return next((w for w in L if w.foreground), None) or next((w for w in L if not w.minimized), None)


def imlec() -> tuple[int, int]:
    return win32.cursor_pos()


def alanlar() -> list[tuple[int, int, int, int]]:
    return win32.monitor_work_areas()


def durum(w) -> dict:
    return {"id": w.hwnd, "kutu": w.rect, "kip": "max" if user32.IsZoomed(w.hwnd) else "min" if user32.IsIconic(w.hwnd) else ""}


def yerine_koy(d: dict):
    if not win32.is_window(d["id"]):
        return
    if d["kip"]:
        win32.show_window(d["id"], win32.SW_MAXIMIZE if d["kip"] == "max" else win32.SW_MINIMIZE)
        return
    if user32.IsZoomed(d["id"]) or user32.IsIconic(d["id"]):
        win32.show_window(d["id"], win32.SW_RESTORE)
    l, t, r, b = d["kutu"]
    user32.SetWindowPos(d["id"], None, l, t, r - l, b - t, 0x0004 | 0x0010)


def yerlestir(w, x: int, y: int, g: int, h: int) -> bool:
    return win32.place_window(w.hwnd, x, y, g, h)


def odakla(w) -> bool:
    return win32.focus_window(w.hwnd)


def goster(w, kip: str):
    win32.show_window(w.hwnd, {"min": win32.SW_MINIMIZE, "max": win32.SW_MAXIMIZE}.get(kip, win32.SW_RESTORE))


def kapat(w):
    win32.close_window(w.hwnd)


def ustte(w, acik: bool):
    user32.SetWindowPos(w.hwnd, -1 if acik else -2, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010)


TUS = {"masaustu": "win+d", "hepsini_kucult": "win+m", "hepsini_ac": "win+shift+m", "yeni_masaustu": "win+ctrl+d",
       "sonraki_masaustu": "win+ctrl+right", "onceki_masaustu": "win+ctrl+left", "masaustu_kapat": "win+ctrl+f4", "tam": "f11",
       "sekme_kapat": "ctrl+w"}


def tus(ad: str, kez: int = 1):
    win32.press_combo(TUS.get(ad, ad), kez)


# ------------------------------------------------------------------ ses
def _say():
    from comtypes import CLSCTX_INPROC_SERVER, CoCreateInstance  # type: ignore
    from pycaw.constants import CLSID_MMDeviceEnumerator  # type: ignore
    from pycaw.pycaw import IMMDeviceEnumerator  # type: ignore
    return CoCreateInstance(CLSID_MMDeviceEnumerator, IMMDeviceEnumerator, CLSCTX_INPROC_SERVER)


def ses_aygitlari(giris: bool = False) -> list[dict]:
    """Takılı ve açık hoparlör/kulaklıklar (giris: mikrofonlar) → [{id, ad, secili}]"""
    from pycaw.pycaw import AudioUtilities  # type: ignore
    say, yon = _say(), 1 if giris else 0
    try:
        secili = say.GetDefaultAudioEndpoint(yon, 1).GetId()
    except Exception:
        secili = ""
    L, out = say.EnumAudioEndpoints(yon, 1), []
    for i in range(L.GetCount()):
        d = AudioUtilities.CreateDevice(L.Item(i))
        if d is not None:
            out.append({"id": d.id, "ad": d.FriendlyName or "Ses aygıtı", "secili": d.id == secili})
    return out


def ses_aygiti_sec(kimlik: str):
    """Varsayılan çıkışı değiştirir. Windows'un Ayarlar penceresinin de kullandığı IPolicyConfig arayüzü."""
    import comtypes  # type: ignore
    from comtypes import COMMETHOD, GUID, HRESULT  # type: ignore

    class IPolicyConfig(comtypes.IUnknown):
        _iid_ = GUID("{f8679f50-850a-41cf-9c72-430f290290c8}")
        _methods_ = [*[COMMETHOD([], HRESULT, f"_bos{i}") for i in range(10)],
                     COMMETHOD([], HRESULT, "SetDefaultEndpoint", (["in"], ctypes.c_wchar_p, "aygit"), (["in"], ctypes.c_uint, "rol"))]
    p = comtypes.CoCreateInstance(GUID("{870af99c-171d-4f9e-af0d-e63df40c2bc9}"), IPolicyConfig, comtypes.CLSCTX_ALL)
    for rol in (0, 1, 2):        # konsol, müzik/film, görüşme
        p.SetDefaultEndpoint(kimlik, rol)


def _aygitli(fn):
    """Ses aygıtı takılı değilken Windows'un verdiği COM hatası → OSError"""
    try:
        return fn()
    except Exception as e:
        if type(e).__name__ != "COMError":
            raise
        raise OSError("ses aygıtı yok") from e


def ana_ses():
    from ..system import _endpoint_volume
    return _aygitli(_endpoint_volume)


def mikrofon():
    from ctypes import POINTER, cast
    from comtypes import CLSCTX_ALL  # type: ignore
    from pycaw.pycaw import IAudioEndpointVolume  # type: ignore
    dev = _aygitli(lambda: _say().GetDefaultAudioEndpoint(1, 1))
    return cast(dev.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None), POINTER(IAudioEndpointVolume))


def ses_oturumlari() -> list[dict]:
    """Ses çıkaran uygulamalar → [{ad, pid, duzey 0-100, sessiz, caliyor, _v}]"""
    from pycaw.pycaw import AudioUtilities  # type: ignore
    out = []
    try:
        hepsi = _aygitli(AudioUtilities.GetAllSessions)
    except OSError:
        return []
    for s in hepsi:
        try:
            v, p = s.SimpleAudioVolume, s.Process
            ad = re.sub(r"\.exe$", "", p.name(), flags=re.I) if p else "Sistem sesleri"
            out.append({"ad": ad, "pid": p.pid if p else 0, "duzey": round(v.GetMasterVolume() * 100), "sessiz": bool(v.GetMute()),
                        "caliyor": int(getattr(s, "State", 0) or 0) == 1, "_v": v})
        except Exception as e:
            log.debug("ses oturumu okunamadı: %s", e)
    return out


# ------------------------------------------------------------------ ekran
def _fiziksel():
    """DDC/CI ile konuşulabilen monitörler: (tutamaç, ad) — masaüstü bilgisayarlarda parlaklık buradan değişir"""
    dx = ctypes.WinDLL("dxva2", use_last_error=True)

    class PM(ctypes.Structure):
        _fields_ = [("h", wintypes.HANDLE), ("ad", wintypes.WCHAR * 128)]
    hm: list = []
    tip = ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
    user32.EnumDisplayMonitors(None, None, tip(lambda h, a, b, c: hm.append(h) or 1), 0)
    dx.GetNumberOfPhysicalMonitorsFromHMONITOR.argtypes = [wintypes.HMONITOR, ctypes.POINTER(wintypes.DWORD)]
    dx.GetPhysicalMonitorsFromHMONITOR.argtypes = [wintypes.HMONITOR, wintypes.DWORD, ctypes.POINTER(PM)]
    dx.DestroyPhysicalMonitor.argtypes = [wintypes.HANDLE]
    dw = ctypes.POINTER(wintypes.DWORD)
    dx.GetMonitorBrightness.argtypes, dx.SetMonitorBrightness.argtypes = [wintypes.HANDLE, dw, dw, dw], [wintypes.HANDLE, wintypes.DWORD]
    for m in hm:
        n = wintypes.DWORD()
        if not dx.GetNumberOfPhysicalMonitorsFromHMONITOR(m, ctypes.byref(n)) or not n.value:
            continue
        dizi = (PM * n.value)()
        if dx.GetPhysicalMonitorsFromHMONITOR(m, n.value, dizi):
            for p in dizi:
                try:
                    yield dx, p.h, p.ad
                finally:
                    dx.DestroyPhysicalMonitor(p.h)


def parlaklik(duzey: Optional[int] = None) -> list[int]:
    """Bütün ekranların parlaklığı (yüzde). duzey verilirse ayarlar; dönen değer ayarlanan ekranların yeni değeridir."""
    out = []
    try:
        for dx, h, _ in _fiziksel():
            a, b, c = wintypes.DWORD(), wintypes.DWORD(), wintypes.DWORD()
            for _i in range(3):           # monitör meşgulken ilk istek boşa gidebilir
                if dx.GetMonitorBrightness(h, ctypes.byref(a), ctypes.byref(b), ctypes.byref(c)) and c.value > a.value:
                    break
                time.sleep(.06)
            else:
                continue
            if duzey is None:
                out.append(round((b.value - a.value) * 100 / (c.value - a.value)))
            elif dx.SetMonitorBrightness(h, a.value + round((c.value - a.value) * duzey / 100)):
                out.append(duzey)
    except OSError as e:
        log.debug("DDC/CI yok: %s", e)
    try:                                   # dizüstünün kendi ekranı
        t = KABUK.calistir("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness).CurrentBrightness", 8)
        for s in t.split():
            if duzey is not None:
                KABUK.calistir("Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness "
                               f"-Arguments @{{Timeout=1; Brightness={int(duzey)}}} | Out-Null", 8)
            out.append(int(s) if duzey is None else duzey)
            break
    except (KabukHatasi, OSError, ValueError):
        pass
    return out


_TEMA = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"


def karanlik(ac: Optional[bool] = None) -> bool:
    """Windows'un karanlık teması (uygulamalar + görev çubuğu)"""
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, _TEMA, 0, winreg.KEY_READ | winreg.KEY_WRITE) as k:
        if ac is None:
            try:
                return winreg.QueryValueEx(k, "AppsUseLightTheme")[0] == 0
            except OSError:
                return False
        for ad in ("AppsUseLightTheme", "SystemUsesLightTheme"):
            winreg.SetValueEx(k, ad, 0, winreg.REG_DWORD, 0 if ac else 1)
    sonuc = ctypes.c_size_t()
    for ad in ("ImmersiveColorSet", "WindowsThemeElement"):
        user32.SendMessageTimeoutW(wintypes.HWND(0xFFFF), 0x001A, 0, ctypes.c_wchar_p(ad), 0x0002, 400, ctypes.byref(sonuc))
    return ac


_GECE = (r"Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current"
         r"\default$windows.data.bluelightreduction.bluelightreductionstate\windows.data.bluelightreduction.bluelightreductionstate")


def gece_veri(veri: bytes, ac: bool) -> Optional[bytes]:
    """Gece ışığı kaydının açık/kapalı hâli. Tanınmayan biçimde None (kayıt bozulmasın)."""
    d = bytearray(veri)
    if len(d) < 25 or d[18] not in (0x13, 0x15):
        return None
    if (d[18] == 0x15) == ac:
        return bytes(d)
    if ac:
        d[18] = 0x15
        d[23:23] = b"\x10\x00"
    else:
        d[18] = 0x13
        del d[23:25]
    for i in range(10, 15):               # Windows kaydın değiştiğini bu sayaçtan anlar
        if d[i] != 0xFF:
            d[i] += 1
            break
    return bytes(d)


def gece(ac: Optional[bool] = None) -> Optional[bool]:
    """Gece ışığı; okunamıyorsa None"""
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _GECE, 0, winreg.KEY_READ | (winreg.KEY_WRITE if ac is not None else 0)) as k:
            v, tip = winreg.QueryValueEx(k, "Data")
            if ac is None:
                return v[18] == 0x15 if len(v) > 24 and v[18] in (0x13, 0x15) else None
            yeni = gece_veri(v, ac)
            if yeni is None:
                return None
            winreg.SetValueEx(k, "Data", 0, tip, yeni)
            return ac
    except OSError:
        return None


class _DevMode(ctypes.Structure):
    _fields_ = [("ad", ctypes.c_wchar * 32), ("surum", ctypes.c_ushort), ("surucu", ctypes.c_ushort), ("dmSize", ctypes.c_ushort), ("ek", ctypes.c_ushort),
                ("dmFields", ctypes.c_uint32), ("x", ctypes.c_int32), ("y", ctypes.c_int32), ("yon", ctypes.c_uint32), ("sabit", ctypes.c_uint32),
                ("_a", ctypes.c_short * 5), ("bicim", ctypes.c_wchar * 32), ("lp", ctypes.c_ushort), ("bit", ctypes.c_uint32), ("w", ctypes.c_uint32),
                ("h", ctypes.c_uint32), ("bayrak", ctypes.c_uint32), ("hz", ctypes.c_uint32), ("_b", ctypes.c_uint32 * 8)]


def _kip(i: int) -> Optional[_DevMode]:
    d = _DevMode()
    d.dmSize = ctypes.sizeof(_DevMode)
    return d if user32.EnumDisplaySettingsW(None, ctypes.c_uint32(i & 0xFFFFFFFF), ctypes.byref(d)) else None


def cozunurluk() -> tuple[int, int, int]:
    d = _kip(-1)
    return (d.w, d.h, d.hz) if d else (0, 0, 0)


def cozunurlukler() -> list[tuple[int, int, int]]:
    out, i = set(), 0
    while (d := _kip(i)) is not None and i < 2000:
        if d.bit == 32:
            out.add((d.w, d.h, d.hz))
        i += 1
    return sorted(out, reverse=True)


def cozunurluk_yap(w: int, h: int, hz: int = 0, kalici: bool = True) -> str:
    """"" = oldu; değilse neden olmadığı"""
    d = _kip(-1)
    if d is None:
        return "Ekran ayarı okunamadı."
    d.w, d.h, d.dmFields = w, h, 0x80000 | 0x100000 | (0x400000 if hz else 0)
    if hz:
        d.hz = hz
    if user32.ChangeDisplaySettingsW(ctypes.byref(d), 2) != 0:          # CDS_TEST: ekranın desteklemediği ayar hiç denenmez
        return "Ekran bu ayarı desteklemiyor."
    return "" if user32.ChangeDisplaySettingsW(ctypes.byref(d), 1 if kalici else 0) == 0 else "Windows ayarı uygulamadı."


def yansit(kip: str) -> bool:
    """Birden çok ekran: pc (yalnız ana ekran), clone (aynısı), extend (genişlet), second (yalnız ikinci)"""
    f = {"pc": 1, "clone": 2, "extend": 4, "second": 8}[kip]
    return user32.SetDisplayConfig(0, None, 0, None, 0x80 | f) == 0


def ekran_kapat(sonra: float = 1.5):
    """Monitörü uyutur; fare ya da klavyeye dokununca açılır"""
    threading.Timer(sonra, lambda: user32.PostMessageW(wintypes.HWND(0xFFFF), 0x0112, 0xF170, 2)).start()


def ekran_ac():
    """Uyuyan monitörü uyandırır: küçük bir fare hareketi (gidip gelir)"""
    for dx in (1, -1):
        user32.mouse_event(0x0001, dx, 0, 0, 0)
        time.sleep(.05)


def duvar(yol: str) -> bool:
    return bool(user32.SystemParametersInfoW(20, 0, ctypes.c_wchar_p(yol), 3))


_uyanik: Optional[threading.Event] = None


def uyanik(ac: Optional[bool] = None) -> bool:
    """Bilgisayarın ve ekranın kendiliğinden uyumasını engeller (Jarvis açık kaldığı sürece)"""
    global _uyanik
    if ac is None or ac == (_uyanik is not None):
        return _uyanik is not None
    if not ac:
        _uyanik.set()
        _uyanik = None
        return False
    dur = _uyanik = threading.Event()

    def tut():
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000003)      # SÜREKLİ | SİSTEM | EKRAN: bu iş parçacığı yaşadıkça geçerli
        dur.wait()
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)
    threading.Thread(target=tut, daemon=True, name="jarvis-uyanik").start()
    return True


GUC = {"performance": ("SCHEME_MIN", "Yüksek performans"), "balanced": ("SCHEME_BALANCED", "Dengeli"), "saver": ("SCHEME_MAX", "Güç tasarrufu")}


def guc_plani(ad: str) -> bool:
    return calistir(["powercfg", "/setactive", GUC[ad][0]])[0] == 0


def guc(is_: str, sn: int) -> bool:
    """shutdown, restart (sn saniye sonra), logoff, cancel, lock, sleep, hibernate"""
    if is_ == "lock":
        win32.lock_workstation()
        return True
    if is_ in ("sleep", "hibernate"):
        return bool(ctypes.windll.powrprof.SetSuspendState(int(is_ == "hibernate"), 0, 0))
    return calistir(["shutdown", *{"shutdown": ["/s", "/t", str(sn)], "restart": ["/r", "/t", str(sn)], "logoff": ["/l"], "cancel": ["/a"]}[is_]])[0] == 0


def yeniden_gerek() -> bool:
    """Windows güncellemesi yeniden başlatma bekliyor mu"""
    for yol in (r"SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired",
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending"):
        try:
            winreg.CloseKey(winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, yol))
            return True
        except OSError:
            continue
    return False


# ------------------------------------------------------------------ ağ
_RADYO = r"""
[void][Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime]
[void][Windows.Devices.Radios.RadioAccessStatus,Windows.System.Devices,ContentType=WindowsRuntime]
[void][Windows.Devices.Radios.RadioState,Windows.System.Devices,ContentType=WindowsRuntime]
[void](Bekle ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]))
$r = Bekle ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
"""


def radyo(tur: str, ac: Optional[bool] = None) -> Optional[bool]:
    """tur: WiFi | Bluetooth. Açık mı (ac verilirse değiştirir); bilgisayarda yoksa None"""
    if ac is not None:
        KABUK.calistir(_RADYO + f"foreach ($x in @($r | Where-Object {{ $_.Kind -eq '{tur}' }})) {{ [void](Bekle ($x.SetStateAsync('{'On' if ac else 'Off'}')) "
                       "([Windows.Devices.Radios.RadioAccessStatus])) }")
    t = KABUK.calistir(_RADYO + f"@($r | Where-Object {{ $_.Kind -eq '{tur}' }}) | ForEach-Object {{ [string]$_.State }}").split()
    return None if not t else "On" in t


def ag_oku(metin: str) -> list[dict]:
    """netsh ağ listesi → [{ad, sinyal, sifreli}], güçlüden zayıfa. Windows'un dili ne olursa olsun çalışır: SSID satırı ağı başlatır,
    her erişim noktasının ilk yüzdesi sinyaldir."""
    L: list[dict] = []
    bekle = False
    for s in metin.splitlines():
        m = re.match(r"\s*SSID\s+\d+\s*:\s*(.*?)\s*$", s)
        if m:
            L.append({"ad": m.group(1), "sinyal": 0, "sifreli": False})
            bekle = True
        elif L:
            if re.match(r"\s*BSSID", s):
                bekle = True
            p = re.search(r"(\d{1,3})\s*%|%\s*(\d{1,3})", s)
            if p and bekle:
                L[-1]["sinyal"], bekle = max(L[-1]["sinyal"], int(p.group(1) or p.group(2))), False
            if re.search(r"WPA|WEP|RSNA|SAE", s):
                L[-1]["sifreli"] = True
    en: dict[str, dict] = {}
    for a in L:
        if a["ad"] and (a["ad"] not in en or en[a["ad"]]["sinyal"] < a["sinyal"]):
            en[a["ad"]] = a
    return sorted(en.values(), key=lambda a: -a["sinyal"])


def wifi_durum() -> dict:
    """{ad, sinyal} — bağlı değilse boş"""
    _, t = calistir(["netsh", "wlan", "show", "interfaces"], 8)
    m, p = re.search(r"^\s*SSID\s*:\s*(.+?)\s*$", t, re.M), re.search(r"(\d{1,3})\s*%|%\s*(\d{1,3})", t)
    return {"ad": m.group(1), "sinyal": int(p.group(1) or p.group(2)) if p else 0} if m else {}


def wifi_aglar() -> list[dict]:
    kod, t = calistir(["netsh", "wlan", "show", "networks", "mode=bssid"], 12)
    L = ag_oku(t)
    if not L and re.search(r"ms-settings:privacy-location|location|konum", t, re.I):
        raise PermissionError("Windows ağ listesini konum izni kapalıyken vermiyor.")
    return L


def wifi_kayitli() -> list[str]:
    _, t = calistir(["netsh", "wlan", "show", "profiles"], 8)
    return [m.strip() for m in re.findall(r"^\s{2,}[^:\n]+?\s*:\s*(\S.*)$", t, re.M)]


def wifi_baglan(ad: str) -> str:
    """"" = bağlandı; değilse neden"""
    kod, t = calistir(["netsh", "wlan", "connect", f"name={ad}"], 15)
    if kod:
        return " ".join(t.split())[:160] or "bağlanılamadı"
    for _ in range(16):
        time.sleep(.5)
        if wifi_durum().get("ad") == ad:
            return ""
    return "ağ yanıt vermedi"


def bluetooth_aygitlar() -> list[dict]:
    """Eşleşmiş Bluetooth aygıtları → [{ad, bagli}]"""
    t = KABUK.calistir(r"""Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match '^BTHENUM\\DEV_|^BTHLE\\DEV_' } | ForEach-Object {
      $b = (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName '{83DA6326-97A6-4088-9453-A1923F573B29} 15' -ErrorAction SilentlyContinue).Data; '{0}|{1}' -f [bool]$b, $_.FriendlyName }""", 20)
    return [{"ad": s.partition("|")[2], "bagli": s.startswith("True")} for s in t.splitlines() if "|" in s]


# ------------------------------------------------------------------ medya
_MEDYA = r"""
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$m = Bekle ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$s = $m.GetCurrentSession()
"""


def medya() -> Optional[dict]:
    """Çalan (ya da duraklatılmış) parça: {ad, sanatci, album, uygulama, caliyor, yer, uzunluk}; yoksa None"""
    t = KABUK.calistir(_MEDYA + r"""if ($s) {
      $p = Bekle ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]); $t = $s.GetTimelineProperties()
      $c = [string]$s.GetPlaybackInfo().PlaybackStatus -eq 'Playing'; $y = $t.Position.TotalSeconds; if ($c -and $t.LastUpdatedTime.Year -gt 2000) { $y += ([DateTimeOffset]::Now - $t.LastUpdatedTime).TotalSeconds }
      @{ ad = $p.Title; sanatci = $p.Artist; album = $p.AlbumTitle; uygulama = $s.SourceAppUserModelId; caliyor = $c; yer = $y; uzunluk = $t.EndTime.TotalSeconds } | ConvertTo-Json -Compress }""", 12)
    if not t:
        return None
    d = json.loads(t)
    d["uygulama"] = re.sub(r"(?:\.exe$|_[a-z0-9]{13}!.*$|!.*$)", "", str(d.get("uygulama") or ""), flags=re.I).split(".")[-1]
    return d


def medya_yap(is_: str, sn: float = 0) -> bool:
    """play, pause, toggle, next, previous, stop, seek (sn: parçanın başından saniye). Oynatıcı yoksa False."""
    cagri = {"play": "TryPlayAsync()", "pause": "TryPauseAsync()", "toggle": "TryTogglePlayPauseAsync()", "next": "TrySkipNextAsync()",
             "previous": "TrySkipPreviousAsync()", "stop": "TryStopAsync()", "seek": f"TryChangePlaybackPositionAsync([int64]{int(max(0, sn) * 1e7)})"}[is_]
    return KABUK.calistir(_MEDYA + f"if ($s) {{ [string](Bekle ($s.{cagri}) ([bool])) }} else {{ 'yok' }}", 12).strip() == "True"


# ------------------------------------------------------------------ ekrandaki yazı (OCR)
_OCR = r"""
[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics,ContentType=WindowsRuntime]
$a = Bekle ((Bekle ([Windows.Storage.StorageFile]::GetFileFromPathAsync(%s)) ([Windows.Storage.StorageFile])).OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $d = Bekle ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($a)) ([Windows.Graphics.Imaging.BitmapDecoder]); $b = Bekle ($d.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $o = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages(); if (-not $o) { throw 'Windows metin tanıma dili kurulu değil' }
  (Bekle ($o.RecognizeAsync($b)) ([Windows.Media.Ocr.OcrResult])).Lines | ForEach-Object { ($_.Words | ForEach-Object { '{0}|{1}|{2}|{3}|{4}' -f [int]$_.BoundingRect.X, [int]$_.BoundingRect.Y, [int]$_.BoundingRect.Width, [int]$_.BoundingRect.Height, $_.Text }) -join "`t" }
} finally { $a.Dispose() }
"""


def yazi_oku(resim: str) -> list[list[tuple[int, int, int, int, str]]]:
    """Resimdeki satırlar → her satır [(x, y, genişlik, yükseklik, sözcük)]"""
    out = []
    for satir in KABUK.calistir(_OCR % tirnak(str(Path(resim).resolve())), 25).splitlines():
        L = [p.split("|", 4) for p in satir.split("\t") if p.count("|") >= 4]
        if L:
            out.append([(int(a), int(b), int(c), int(d), e) for a, b, c, d, e in L])
    return out


# ------------------------------------------------------------------ uygulama kurma (winget)
# çok istenenler: söylenen ad → kesin paket kimliği (aramada yanlış pakete gitmesin)
PAKET = {
    "discord": "Discord.Discord", "spotify": "Spotify.Spotify", "vlc": "VideoLAN.VLC", "chrome": "Google.Chrome", "google chrome": "Google.Chrome",
    "firefox": "Mozilla.Firefox", "brave": "Brave.Brave", "opera": "Opera.Opera", "opera gx": "Opera.OperaGX", "steam": "Valve.Steam",
    "epic games": "EpicGames.EpicGamesLauncher", "7zip": "7zip.7zip", "7 zip": "7zip.7zip", "winrar": "RARLab.WinRAR", "vs code": "Microsoft.VisualStudioCode",
    "visual studio code": "Microsoft.VisualStudioCode", "obs": "OBSProject.OBSStudio", "obs studio": "OBSProject.OBSStudio", "gimp": "GIMP.GIMP.3",
    "blender": "BlenderFoundation.Blender", "notepad++": "Notepad++.Notepad++", "git": "Git.Git", "python": "Python.Python.3.13", "node": "OpenJS.NodeJS.LTS",
    "node js": "OpenJS.NodeJS.LTS", "arduino": "ArduinoSA.IDE.stable", "arduino ide": "ArduinoSA.IDE.stable", "zoom": "Zoom.Zoom", "telegram": "Telegram.TelegramDesktop",
    "whatsapp": "9NKSQGP7F2NH", "audacity": "Audacity.Audacity", "inkscape": "Inkscape.Inkscape", "libreoffice": "TheDocumentFoundation.LibreOffice",
    "qbittorrent": "qBittorrent.qBittorrent", "teamviewer": "TeamViewer.TeamViewer", "anydesk": "AnyDesk.AnyDesk", "powertoys": "Microsoft.PowerToys",
    "sharex": "ShareX.ShareX", "freecad": "FreeCAD.FreeCAD", "kicad": "KiCad.KiCad", "cura": "Ultimaker.Cura", "prusaslicer": "Prusa3D.PrusaSlicer",
    "bambu studio": "Bambulab.Bambustudio", "notion": "Notion.Notion", "figma": "Figma.Figma", "capcut": "ByteDance.CapCut", "handbrake": "HandBrake.HandBrake",
    "kdenlive": "KDE.Kdenlive", "krita": "KDE.Krita", "putty": "PuTTY.PuTTY", "filezilla": "TimKosse.FileZilla.Client", "raspberry pi imager": "RaspberryPiFoundation.RaspberryPiImager",
    "twitch": "Twitch.Twitch", "signal": "OpenWhisperSystems.Signal", "roblox": "Roblox.Roblox", "minecraft": "Mojang.MinecraftLauncher", "ea app": "ElectronicArts.EADesktop",
    "battle net": "Blizzard.BattleNet", "nvidia app": "Nvidia.NvidiaApp", "google drive": "Google.GoogleDrive", "dropbox": "Dropbox.Dropbox", "obsidian": "Obsidian.Obsidian",
}


def tablo(metin: str) -> list[list[str]]:
    """winget tablosu → satırlar (sütun başları başlık satırından okunur; Windows'un dili önemli değil)"""
    L = [s.rpartition("\r")[2] if not s.endswith("\r") else s.rstrip("\r").rpartition("\r")[2] for s in metin.split("\n")]
    for i, s in enumerate(L):
        if i and re.fullmatch(r"-{10,}\s*", s):
            bas = [m.start() for m in re.finditer(r"(?<!\S)\S", L[i - 1])]
            out = []
            for r in L[i + 1:]:
                if len(bas) < 2 or len(r) <= bas[1] or any(len(r) >= b and r[b - 1] != " " for b in bas[1:]):
                    break                          # “3 yükseltme kullanılabilir.” gibi alt yazı
                out.append([r[a:b].strip() for a, b in zip(bas, [*bas[1:], None])])
            return out
    return []


def _winget(*argv: str, sure: float = 60) -> tuple[int, str]:
    exe = shutil.which("winget") or os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe")
    if not os.path.exists(exe):
        raise FileNotFoundError("Windows Paket Yöneticisi (winget) bu bilgisayarda yok. Microsoft Store'dan “Uygulama Yükleyicisi” kurulunca çalışır.")
    r = subprocess.run([exe, *argv, "--accept-source-agreements", "--disable-interactivity"], capture_output=True, timeout=sure, creationflags=NO_WINDOW)
    return r.returncode, (r.stdout or b"").decode("utf-8", "replace")


def paket_ara(ad: str, n: int = 8) -> list[dict]:
    """[{ad, id, surum}] — en uygunu önce"""
    k, L = PAKET.get(kucuk(ad)), []
    for argv in ([["--id", k, "--exact"]] if k else []) + [["--query", ad]]:
        _, t = _winget("search", *argv, "--count", "25", sure=40)
        L = [{"ad": r[0], "id": r[1], "surum": r[2] if len(r) > 2 else ""} for r in tablo(t) if len(r) > 1 and r[1]]
        if L:
            break
    return sorted(L, key=lambda p: -max(benzer(ad, p["ad"]), 1.01 if sade(p["ad"]) == sade(ad) else 0))[:n]


def paket_listesi(guncel: bool = False) -> list[dict]:
    """Kurulu uygulamalar; guncel=True ise yalnız yeni sürümü çıkmış olanlar ({yeni})"""
    _, t = _winget("upgrade" if guncel else "list", sure=90)
    return [{"ad": r[0], "id": r[1], "surum": r[2] if len(r) > 2 else "", **({"yeni": r[3] if len(r) > 3 else ""} if guncel else {})} for r in tablo(t) if len(r) > 1 and r[1]]


def paket_yap(is_: str, kimlik: str = "", ad: str = "") -> tuple[bool, str]:
    """install | uninstall | upgrade (kimlik boşsa hepsi). Dar tabloda “…” ile kesilen kimliğin yerine ad kullanılır."""
    ek = [] if is_ == "uninstall" else ["--accept-package-agreements"]
    neyi = ["--all"] if not kimlik else ["--name", ad.rstrip("…")] if "…" in kimlik else ["--id", kimlik, "--exact"]
    kod, t = _winget(is_, *neyi, "--silent", *ek, sure=1500)
    satir = [s.strip() for s in t.replace("\r", "\n").splitlines() if re.search(r"[A-Za-zÇĞİÖŞÜçğıöşü]{4}", s)]
    zaten = kod & 0xFFFFFFFF in (0x8A150061, 0x8A15002B)       # kurulu / yeni sürüm yok
    return kod == 0 or zaten, satir[-1][:240] if satir else ""


# ------------------------------------------------------------------ bilgisayar açılınca başlayanlar
_RUN = r"Software\Microsoft\Windows\CurrentVersion\Run"
_ONAY = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved"


def acilis_listesi() -> list[dict]:
    """[{ad, komut, acik, kok, kol}]"""
    out = []
    for kok, kok_ad in ((winreg.HKEY_CURRENT_USER, "kullanıcı"), (winreg.HKEY_LOCAL_MACHINE, "bilgisayar")):
        for alt, kol in ((_RUN, "Run"), (_RUN.replace("Software", r"Software\WOW6432Node"), "Run32")):
            if kok == winreg.HKEY_CURRENT_USER and kol == "Run32":
                continue
            out += [{"ad": ad, "komut": str(v), "kok": kok_ad, "kol": kol} for ad, v in _degerler(kok, alt) if ad]
    for kok, kok_ad, env in ((winreg.HKEY_CURRENT_USER, "kullanıcı", "APPDATA"), (winreg.HKEY_LOCAL_MACHINE, "bilgisayar", "ProgramData")):
        k = Path(os.environ.get(env, "")) / r"Microsoft\Windows\Start Menu\Programs\StartUp"
        if k.is_dir():
            out += [{"ad": f.stem, "dosya": f.name, "komut": str(f), "kok": kok_ad, "kol": "StartupFolder"} for f in k.iterdir() if f.name.lower() != "desktop.ini"]
    for a in out:
        v = dict(_degerler(_kok(a), rf"{_ONAY}\{a['kol']}")).get(a.get("dosya") or a["ad"])
        a["acik"] = not (isinstance(v, bytes) and v and v[0] & 1)
    return out


def _kok(a: dict):
    return winreg.HKEY_CURRENT_USER if a["kok"] == "kullanıcı" else winreg.HKEY_LOCAL_MACHINE


def _degerler(kok, yol: str) -> list[tuple[str, object]]:
    try:
        with winreg.OpenKey(kok, yol) as k:
            return [winreg.EnumValue(k, i)[:2] for i in range(winreg.QueryInfoKey(k)[1])]
    except OSError:
        return []


def acilis_ayarla(a: dict, acik: bool):
    """Görev Yöneticisi'nin “Başlangıç” sekmesiyle aynı yer: kayıt silinmez, yalnız kapatılır"""
    zaman = int((time.time() + 11644473600) * 1e7)
    with winreg.CreateKeyEx(_kok(a), rf"{_ONAY}\{a['kol']}", 0, winreg.KEY_WRITE) as k:
        winreg.SetValueEx(k, a.get("dosya") or a["ad"], 0, winreg.REG_BINARY, struct.pack("<IQ", 2 if acik else 3, 0 if acik else zaman))


def acilis_ekle(ad: str, komut: str):
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, _RUN, 0, winreg.KEY_WRITE) as k:
        winreg.SetValueEx(k, ad, 0, winreg.REG_SZ, komut)


def acilis_sil(ad: str):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN, 0, winreg.KEY_WRITE) as k:
        winreg.DeleteValue(k, ad)


# ------------------------------------------------------------------ çöp kutusu, ekran kartı, dizinli arama
class _Cop(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_uint32), ("_p", ctypes.c_uint32), ("boyut", ctypes.c_int64), ("sayi", ctypes.c_int64)]


def cop() -> tuple[int, int]:
    """(kaç öğe, toplam bayt)"""
    c = _Cop()
    c.cb = ctypes.sizeof(_Cop)
    return (c.sayi, c.boyut) if ctypes.windll.shell32.SHQueryRecycleBinW(None, ctypes.byref(c)) == 0 else (0, 0)


def cop_bosalt() -> bool:
    return ctypes.windll.shell32.SHEmptyRecycleBinW(None, None, 7) in (0, -2147418113)


def gpu() -> Optional[dict]:
    """{ad, yuk, isi?, bellek?}"""
    nv = shutil.which("nvidia-smi")
    if nv:
        try:
            r = subprocess.run([nv, "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"], capture_output=True, timeout=6, creationflags=NO_WINDOW)
            a = [x.strip() for x in r.stdout.decode("utf-8", "replace").splitlines()[0].split(",")]
            return {"ad": a[0], "yuk": int(a[1]), "isi": int(a[2]), "bellek": round(int(a[3]) * 100 / max(1, int(a[4])))}
        except (OSError, ValueError, IndexError, subprocess.SubprocessError):
            pass
    try:
        t = KABUK.calistir("$v = (Get-CimInstance Win32_VideoController | Where-Object { $_.AdapterRAM } | Select-Object -First 1).Name; $u = (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine "
                           "-ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*engtype_3D' } | Measure-Object UtilizationPercentage -Sum).Sum; '{0}|{1}' -f $v, [int]$u", 15)
        ad, _, yuk = t.partition("|")
        return {"ad": ad.strip(), "yuk": min(100, int(yuk or 0))} if ad.strip() else None
    except (KabukHatasi, ValueError, OSError):
        return None


def dizinde_ara(ad: str, n: int = 30) -> list[str]:
    """Windows'un arama dizini: dosya adında geçen bütün sözcükler, en yeni önce"""
    kosul = " AND ".join("System.FileName LIKE '%" + re.sub(r"[%_'\[\]\"`;]", "", s) + "%'" for s in ad.split()[:6] if re.sub(r"[%_'\[\]\"`;]", "", s))
    if not kosul:
        return []
    sql = f"SELECT TOP {int(n)} System.ItemPathDisplay FROM SYSTEMINDEX WHERE SCOPE='file:' AND {kosul} ORDER BY System.DateModified DESC"
    t = KABUK.calistir("$c = New-Object -ComObject ADODB.Connection; $c.Open(\"Provider=Search.CollatorDSO;Extended Properties='Application=Windows';\"); "
                       f"$r = $c.Execute({tirnak(sql)}); while (-not $r.EOF) {{ [string]$r.Fields.Item(0).Value; $r.MoveNext() }}; $c.Close()", 12)
    return [s for s in t.splitlines() if s.strip()]


_KLASOR = {"indirilenler": "374DE290-123F-4565-9164-39C4925E467B", "masaustu": "B4BFCC3A-DB2C-424C-B029-7FE99A87C641", "belgeler": "FDD39AD0-238F-46AF-ADB4-6C85480369C7",
           "resimler": "33E28130-4E1E-4676-835A-98395C3BC3BB", "videolar": "18989B1D-99B5-455B-841C-AB7C74E4DDFC", "muzik": "4BD8D571-6D19-48D3-BE97-422220080E43"}


def klasor(ad: str) -> Optional[str]:
    """Kullanıcının gerçek klasörü (OneDrive'a taşınmış olsa da doğru yer)"""
    import uuid
    if ad not in _KLASOR:
        return None
    g = (ctypes.c_byte * 16).from_buffer_copy(uuid.UUID(_KLASOR[ad]).bytes_le)
    p = ctypes.c_wchar_p()
    if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(g), 0, None, ctypes.byref(p)) != 0:
        return None
    try:
        return p.value
    finally:
        ctypes.windll.ole32.CoTaskMemFree(p)
