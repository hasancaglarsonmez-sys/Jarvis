"""Pano, sistem bilgisi, saat ve Windows ayar sayfaları (ses, ekran, medya, güç, ağ: tools/pc/sistem.py)."""

from __future__ import annotations

import datetime as dt
import os
import platform
import subprocess
import sys
import time
from .registry import tool

WIN = {"win32"}
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0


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


@tool("Şu anki tarih ve saati verir.", category="system", thread="loop")
def current_time() -> str:
    now = dt.datetime.now()
    days = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"]
    return f"{now:%d.%m.%Y %H:%M:%S} {days[now.weekday()]}"
