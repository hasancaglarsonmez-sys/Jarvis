"""Uygulama dizini: Başlat menüsü kısayolları + Get-StartApps (UWP dahil) + Türkçe takma adlar.
Bulanık eşleştirme ile 'not defteri', 'hesap makinesi', 'vs code' gibi adları çözer."""

from __future__ import annotations

import difflib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

log = logging.getLogger("jarvis.apps")

# takma ad -> (komut / URI / uygulama adı)
ALIASES: dict[str, str] = {
    "not defteri": "notepad", "notepad": "notepad",
    "hesap makinesi": "calc", "hesaplama": "calc", "calculator": "calc",
    "dosya gezgini": "explorer", "gezgin": "explorer", "dosyalar": "explorer",
    "file explorer": "explorer", "bilgisayarım": "explorer",
    "ayarlar": "ms-settings:", "settings": "ms-settings:",
    "görev yöneticisi": "taskmgr", "task manager": "taskmgr",
    "komut istemi": "cmd", "cmd": "cmd", "terminal": "wt", "powershell": "powershell",
    "paint": "mspaint", "boya": "mspaint",
    "kamera": "microsoft.windows.camera:", "camera": "microsoft.windows.camera:",
    "mağaza": "ms-windows-store:", "microsoft store": "ms-windows-store:",
    "saat": "ms-clock:", "alarm": "ms-clock:", "alarmlar": "ms-clock:",
    "fotoğraflar": "ms-photos:", "photos": "ms-photos:",
    "takvim": "outlookcal:", "posta": "outlookmail:", "mail": "outlookmail:",
    "denetim masası": "control", "control panel": "control",
    "ekran alıntısı": "ms-screenclip:", "ekran alıntısı aracı": "snippingtool",
    "snipping tool": "snippingtool",
    "word": "winword", "excel": "excel", "powerpoint": "powerpnt", "outlook": "outlook",
    "vs code": "code", "vscode": "code", "visual studio code": "code", "kod editörü": "code",
    "chrome": "chrome", "google chrome": "chrome", "edge": "msedge",
    "microsoft edge": "msedge", "firefox": "firefox", "tarayıcı": "msedge",
    "spotify": "spotify:", "discord": "discord", "steam": "steam:", "whatsapp": "whatsapp:",
    "telegram": "telegram", "zoom": "zoommtg:", "teams": "msteams:",
    "arduino": "Arduino IDE", "arduino ide": "Arduino IDE",
    "kayıt defteri": "regedit", "regedit": "regedit",
    "bluetooth": "ms-settings:bluetooth", "wifi": "ms-settings:network-wifi",
    "ses ayarları": "ms-settings:sound", "ekran ayarları": "ms-settings:display",
    "güncellemeler": "ms-settings:windowsupdate", "windows update": "ms-settings:windowsupdate",
    "xbox": "xbox:", "harita": "bingmaps:", "haritalar": "bingmaps:",
    "hava durumu": "bingweather:", "notlar": "onenote:", "onenote": "onenote:",
    "kayıt cihazı": "ms-callrecording:", "ses kaydedici": "ms-callrecording:",
}

_TR_MAP = str.maketrans({"İ": "i", "I": "ı", "Ş": "ş", "Ğ": "ğ", "Ü": "ü", "Ö": "ö",
                         "Ç": "ç", "’": "'", "`": "'"})
_SUFFIX = re.compile(r"(?:'(?:y?[ıiuü]|n[ıiuü]|[ıiuü]n[ıiuü]|y?[ae]|d[ae]|t[ae]|l[ae]r[ıi]?)$)")


def norm(s: str) -> str:
    s = s.translate(_TR_MAP).lower().strip()
    s = re.sub(r"\s+", " ", s)
    return s


def strip_suffix(word: str) -> list[str]:
    """'chrome'u' -> ['chrome'], 'not defterini' -> ['not defterini', 'not defteri']."""
    w = norm(word).strip(" .!?")
    out = [w]
    w2 = _SUFFIX.sub("", w)
    if w2 != w:
        out.append(w2)
    for suf in ("nı", "ni", "nu", "nü", "yı", "yi", "yu", "yü", "ı", "i", "u", "ü"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            out.append(w[: -len(suf)])
    return list(dict.fromkeys(out))


@dataclass
class AppEntry:
    name: str
    target: str  # AppID (shell:AppsFolder) veya .lnk yolu
    kind: str    # appid | lnk


class AppIndex:
    def __init__(self, cache_file: Path):
        self.cache_file = cache_file
        self.entries: list[AppEntry] = []
        self._loaded = threading.Event()
        try:
            data = json.loads(cache_file.read_text(encoding="utf-8"))
            self.entries = [AppEntry(**d) for d in data]
            self._loaded.set()
        except Exception:
            pass

    def refresh_async(self):
        threading.Thread(target=self.refresh, daemon=True, name="app-index").start()

    def refresh(self):
        if sys.platform != "win32":
            self._loaded.set()
            return
        entries: dict[str, AppEntry] = {}
        try:
            ps = ("[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; "
                  "Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress")
            out = subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                                 capture_output=True, timeout=30,
                                 creationflags=0x08000000).stdout
            data = json.loads(out.decode("utf-8", "replace") or "[]")
            if isinstance(data, dict):
                data = [data]
            for d in data:
                if d.get("Name") and d.get("AppID"):
                    entries[norm(d["Name"])] = AppEntry(d["Name"], d["AppID"], "appid")
        except Exception as e:
            log.warning("Get-StartApps okunamadı: %s", e)
        roots = [Path(os.environ.get("ProgramData", r"C:\ProgramData")),
                 Path(os.environ.get("APPDATA", ""))]
        for root in roots:
            sm = root / "Microsoft" / "Windows" / "Start Menu" / "Programs"
            if not sm.exists():
                continue
            for lnk in sm.rglob("*.lnk"):
                name = lnk.stem
                low = norm(name)
                if any(w in low for w in ("uninstall", "kaldır", "readme", "help")):
                    continue
                entries.setdefault(low, AppEntry(name, str(lnk), "lnk"))
        self.entries = list(entries.values())
        try:
            self.cache_file.write_text(json.dumps([e.__dict__ for e in self.entries],
                                                  ensure_ascii=False), encoding="utf-8")
        except Exception:
            pass
        self._loaded.set()

    def resolve(self, query: str) -> tuple[Optional[str], Optional[AppEntry], float]:
        """(alias_komutu, dizin_girdisi, skor) döndürür."""
        self._loaded.wait(timeout=8)
        best: tuple[Optional[str], Optional[AppEntry], float] = (None, None, 0.0)
        for cand in strip_suffix(query):
            if cand in ALIASES:
                return ALIASES[cand], None, 1.0
            for e in self.entries:
                n = norm(e.name)
                if n == cand:
                    return None, e, 1.0
                score = difflib.SequenceMatcher(None, cand, n).ratio()
                if cand and (n.startswith(cand + " ") or f" {cand}" in f" {n}"):
                    score = max(score, 0.86 if len(cand) >= 4 else 0.7)
                if score > best[2]:
                    best = (None, e, score)
            for alias, cmd in ALIASES.items():
                score = difflib.SequenceMatcher(None, cand, alias).ratio()
                if score > best[2] and score >= 0.85:
                    best = (cmd, None, score)
        return best

    def names(self) -> list[str]:
        return sorted(e.name for e in self.entries)


def launch(cmd: Optional[str], entry: Optional[AppEntry]) -> str:
    if entry is not None:
        if entry.kind == "appid":
            subprocess.Popen(["explorer.exe", f"shell:AppsFolder\\{entry.target}"])
        else:
            os.startfile(entry.target)  # type: ignore[attr-defined]
        return entry.name
    assert cmd
    # Bir alias, dizindeki bir uygulama adına işaret edebilir (ör. 'Arduino IDE')
    if ":" in cmd and not os.path.exists(cmd):
        os.startfile(cmd)  # URI (ms-settings:, spotify: …)
        return cmd
    exe = shutil.which(cmd)
    if exe:
        subprocess.Popen([exe], creationflags=0x00000008 if sys.platform == "win32" else 0)
        return cmd
    os.startfile(cmd)  # App Paths kayıt defteri (chrome, winword, …)
    return cmd


def wait_for_window(before: set[int], hint: str, timeout: float = 6.0):
    """Yeni açılan pencereyi bekler ve öne getirir."""
    from . import win32
    t0 = time.time()
    hint_n = norm(hint)
    while time.time() - t0 < timeout:
        time.sleep(0.25)
        try:
            wins = win32.list_windows()
        except Exception:
            return None
        new = [w for w in wins if w.hwnd not in before]
        match = [w for w in new if hint_n[:5] in norm(w.title + " " + w.process)] or new
        if match:
            w = match[0]
            win32.focus_window(w.hwnd)
            return w
    return None
