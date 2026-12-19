"""Sistem kontrolleri: ses, parlaklık, medya, güç, pano, sistem bilgisi, hatırlatıcı, ayar sayfaları."""

from __future__ import annotations

import asyncio
import datetime as dt
import os
import platform
import subprocess
import sys
import time
from typing import Literal

from .registry import tool

WIN = {"win32"}
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


def _ps(cmd: str, timeout: int = 20) -> str:
    out = subprocess.run(["powershell", "-NoProfile", "-Command", cmd], capture_output=True,
                         timeout=timeout, creationflags=NO_WINDOW)
    return (out.stdout or b"").decode("utf-8", "replace").strip()


def _endpoint_volume():
    from pycaw.pycaw import AudioUtilities  # type: ignore
    dev = AudioUtilities.GetSpeakers()
    vol = getattr(dev, "EndpointVolume", None)
    if vol is not None:
        return vol
    from ctypes import POINTER, cast
    from comtypes import CLSCTX_ALL  # type: ignore
    from pycaw.pycaw import IAudioEndpointVolume  # type: ignore
    iface = dev.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
    return cast(iface, POINTER(IAudioEndpointVolume))


@tool("Ses seviyesi: action=get|set|up|down|mute|unmute. set için level 0-100; up/down için "
      "step (vars. 10).", category="system", thread="computer", platforms=WIN)
def system_volume(action: Literal["get", "set", "up", "down", "mute", "unmute"] = "get",
                  level: int | None = None, step: int = 10) -> str:
    try:
        vol = _endpoint_volume()
        cur = round(vol.GetMasterVolumeLevelScalar() * 100)
        if action == "get":
            muted = bool(vol.GetMute())
            return f"Ses seviyesi %{cur}" + (" (sessiz)" if muted else "")
        if action == "mute":
            vol.SetMute(1, None)
            return "Ses kapatıldı."
        if action == "unmute":
            vol.SetMute(0, None)
            return f"Ses açıldı (%{cur})."
        if action == "set":
            new = max(0, min(100, int(level if level is not None else cur)))
        elif action == "up":
            new = min(100, cur + step)
        else:
            new = max(0, cur - step)
        vol.SetMute(0, None)
        vol.SetMasterVolumeLevelScalar(new / 100.0, None)
        return f"Ses seviyesi %{new}."
    except ImportError:
        from .computer import win32
        if action in ("mute", "unmute"):
            win32.press_combo("volumemute")
            return "Ses aç/kapa tuşu gönderildi."
        if action in ("up", "down"):
            win32.press_combo("volumeup" if action == "up" else "volumedown",
                              max(1, step // 2))
            return f"Ses {'artırıldı' if action == 'up' else 'azaltıldı'}."
        return "Hassas ses kontrolü için 'pycaw' paketi gerekli."


@tool("Ekran parlaklığını ayarlar/okur (dizüstü ekranlarda). level 0-100.",
      category="system", thread="pool", platforms=WIN)
def system_brightness(level: int | None = None) -> str:
    if level is None:
        cur = _ps("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness)"
                  ".CurrentBrightness")
        return f"Parlaklık %{cur}" if cur else "Parlaklık okunamadı (harici monitör olabilir)."
    level = max(0, min(100, int(level)))
    _ps("(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods)"
        f".WmiSetBrightness(1, {level})")
    return f"Parlaklık %{level} yapıldı."


@tool("Medya kontrolü (Spotify, YouTube vb. için): play_pause, next, previous, stop.",
      category="system", thread="computer", platforms=WIN)
def system_media(action: Literal["play_pause", "next", "previous", "stop"] = "play_pause") -> str:
    from .computer import win32
    key = {"play_pause": "playpause", "next": "nexttrack", "previous": "prevtrack",
           "stop": "mediastop"}[action]
    win32.press_combo(key)
    return {"play_pause": "Oynat/duraklat.", "next": "Sonraki parça.",
            "previous": "Önceki parça.", "stop": "Durduruldu."}[action]


def _power_confirm(args):
    a = args.get("action")
    if a in ("shutdown", "restart", "logoff", "sleep", "hibernate"):
        return f"Bilgisayar '{a}' yapılacak."
    return None


@tool("Güç işlemleri: lock (kilitle), sleep, hibernate, shutdown, restart, logoff, "
      "cancel (planlı kapatmayı iptal).", category="system", thread="computer",
      platforms=WIN, confirm_if=_power_confirm)
def system_power(action: Literal["lock", "sleep", "hibernate", "shutdown", "restart", "logoff",
                                 "cancel"], delay_seconds: int = 20) -> str:
    if action == "lock":
        from .computer import win32
        win32.lock_workstation()
        return "Ekran kilitlendi."
    cmds = {
        "shutdown": ["shutdown", "/s", "/t", str(delay_seconds)],
        "restart": ["shutdown", "/r", "/t", str(delay_seconds)],
        "logoff": ["shutdown", "/l"],
        "cancel": ["shutdown", "/a"],
        "hibernate": ["shutdown", "/h"],
        "sleep": ["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"],
    }
    subprocess.Popen(cmds[action], creationflags=NO_WINDOW)
    if action in ("shutdown", "restart"):
        return f"{delay_seconds} saniye içinde {action}. İptal için 'kapatmayı iptal et' deyin."
    return f"{action} komutu verildi."


@tool("Panodaki metni okur.", category="system", thread="computer")
def clipboard_get() -> str:
    import pyperclip
    return pyperclip.paste() or "(pano boş)"


@tool("Panoya metin kopyalar.", category="system", thread="computer")
def clipboard_set(text: str) -> str:
    import pyperclip
    pyperclip.copy(text)
    return "Panoya kopyalandı."


@tool("Sistem durumu: CPU, RAM, disk, pil, çalışma süresi, IP, Wi-Fi ve en çok kaynak "
      "kullanan süreçler.", category="system", thread="pool")
def system_info(top_processes: int = 5) -> str:
    import socket
    import psutil
    lines = [f"Sistem: {platform.system()} {platform.release()} ({platform.machine()})",
             f"CPU: %{psutil.cpu_percent(interval=0.4)} ({psutil.cpu_count()} çekirdek)"]
    vm = psutil.virtual_memory()
    lines.append(f"RAM: %{vm.percent} ({vm.used / 2**30:.1f}/{vm.total / 2**30:.1f} GB)")
    try:
        du = psutil.disk_usage(os.environ.get("SystemDrive", "C:") + "\\"
                               if sys.platform == "win32" else "/")
        lines.append(f"Disk: %{du.percent} dolu ({du.free / 2**30:.0f} GB boş)")
    except Exception:
        pass
    bat = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    if bat:
        lines.append(f"Pil: %{bat.percent:.0f}" + (" (şarjda)" if bat.power_plugged else ""))
    up = time.time() - psutil.boot_time()
    lines.append(f"Açık kalma: {int(up // 3600)} sa {int(up % 3600 // 60)} dk")
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        lines.append(f"Yerel IP: {s.getsockname()[0]}")
        s.close()
    except Exception:
        pass
    if sys.platform == "win32":
        try:
            out = subprocess.run(["netsh", "wlan", "show", "interfaces"], capture_output=True,
                                 timeout=5, creationflags=NO_WINDOW).stdout.decode("utf-8",
                                                                                   "replace")
            for line in out.splitlines():
                if line.strip().startswith("SSID") and "BSSID" not in line:
                    lines.append("Wi-Fi: " + line.split(":", 1)[1].strip())
                    break
        except Exception:
            pass
    procs = []
    for p in psutil.process_iter(["name", "memory_percent", "cpu_percent"]):
        procs.append(p.info)
    procs.sort(key=lambda p: p.get("memory_percent") or 0, reverse=True)
    lines.append("En çok RAM kullananlar: " + ", ".join(
        f"{p['name']} %{(p['memory_percent'] or 0):.1f}" for p in procs[:top_processes]))
    return "\n".join(lines)


SETTINGS_PAGES = {
    "display": "ms-settings:display", "ekran": "ms-settings:display",
    "sound": "ms-settings:sound", "ses": "ms-settings:sound",
    "bluetooth": "ms-settings:bluetooth", "wifi": "ms-settings:network-wifi",
    "network": "ms-settings:network", "ağ": "ms-settings:network",
    "battery": "ms-settings:batterysaver", "pil": "ms-settings:batterysaver",
    "update": "ms-settings:windowsupdate", "güncelleme": "ms-settings:windowsupdate",
    "apps": "ms-settings:appsfeatures", "uygulamalar": "ms-settings:appsfeatures",
    "personalization": "ms-settings:personalization", "kişiselleştirme":
        "ms-settings:personalization", "background": "ms-settings:personalization-background",
    "dark_mode": "ms-settings:colors", "renkler": "ms-settings:colors",
    "notifications": "ms-settings:notifications", "bildirimler": "ms-settings:notifications",
    "mouse": "ms-settings:mousetouchpad", "keyboard": "ms-settings:keyboard",
    "language": "ms-settings:regionlanguage", "dil": "ms-settings:regionlanguage",
    "privacy": "ms-settings:privacy", "storage": "ms-settings:storagesense",
    "depolama": "ms-settings:storagesense", "power": "ms-settings:powersleep",
    "güç": "ms-settings:powersleep", "printers": "ms-settings:printers",
    "yazıcılar": "ms-settings:printers", "vpn": "ms-settings:network-vpn",
    "hotspot": "ms-settings:network-mobilehotspot", "night_light": "ms-settings:nightlight",
    "gece ışığı": "ms-settings:nightlight", "about": "ms-settings:about",
    "hakkında": "ms-settings:about",
}


@tool("Windows Ayarlar uygulamasında belirli bir sayfayı açar: display, sound, bluetooth, "
      "wifi, network, battery, update, apps, personalization, dark_mode, notifications, "
      "mouse, keyboard, language, privacy, storage, power, printers, vpn, hotspot, "
      "night_light, about (Türkçe adlar da olur).", category="system", thread="pool",
      platforms=WIN)
def open_settings(page: str) -> str:
    uri = SETTINGS_PAGES.get(page.lower().strip(), page if page.startswith("ms-settings:")
                             else "ms-settings:")
    os.startfile(uri)  # type: ignore[attr-defined]
    return f"Ayarlar açıldı: {uri}"


@tool("Belirli bir süre sonra hatırlatma yapar (sesli + bildirim). minutes veya seconds ver.",
      category="system", thread="loop")
async def set_reminder(message: str, minutes: float = 0, seconds: float = 0, ctx=None) -> str:
    delay = minutes * 60 + seconds
    if delay <= 0:
        return "Süre belirtilmedi."
    due = dt.datetime.now() + dt.timedelta(seconds=delay)

    async def fire():
        await asyncio.sleep(delay)
        await ctx.bus.emit("reminder", text=message)

    asyncio.get_running_loop().create_task(fire())
    return f"Hatırlatıcı kuruldu: {due:%H:%M:%S} — {message}"


@tool("Şu anki tarih ve saati verir.", category="system", thread="loop")
def current_time() -> str:
    now = dt.datetime.now()
    days = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"]
    return f"{now:%d.%m.%Y %H:%M:%S} {days[now.weekday()]}"
