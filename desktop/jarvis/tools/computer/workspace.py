"""Çalışma düzenleri: "çalışmaya başlıyorum, her şeyi ayarla" → tarayıcıda sekmeler,
uygulamalar ve pencere yerleşimi tek komutla. Düzenler data_dir()/workspaces.json'da durur."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import time
import webbrowser
from pathlib import Path
from typing import Optional

from ...config import data_dir
from ..registry import tool
from . import apps, win32

log = logging.getLogger("jarvis.workspace")
WIN = ("win32",)

SITES = {
    "instagram": "https://www.instagram.com", "x": "https://x.com", "twitter": "https://x.com",
    "gmail": "https://mail.google.com", "mail": "https://mail.google.com",
    "youtube": "https://www.youtube.com", "github": "https://github.com",
    "chatgpt": "https://chatgpt.com", "claude": "https://claude.ai",
    "gemini": "https://gemini.google.com", "whatsapp": "https://web.whatsapp.com",
    "linkedin": "https://www.linkedin.com", "spotify": "https://open.spotify.com",
    "notion": "https://www.notion.so", "takvim": "https://calendar.google.com",
    "calendar": "https://calendar.google.com", "drive": "https://drive.google.com",
    "tiktok": "https://www.tiktok.com", "facebook": "https://www.facebook.com",
    "reddit": "https://www.reddit.com", "netflix": "https://www.netflix.com",
    "outlook": "https://outlook.live.com", "figma": "https://www.figma.com",
    "canva": "https://www.canva.com", "wokwi": "https://wokwi.com",
}
BROWSERS = {
    "brave": ("brave.exe", [r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe",
                            r"%PROGRAMFILES%\BraveSoftware\Brave-Browser\Application\brave.exe",
                            r"%PROGRAMFILES(X86)%\BraveSoftware\Brave-Browser\Application\brave.exe"]),
    "chrome": ("chrome.exe", [r"%PROGRAMFILES%\Google\Chrome\Application\chrome.exe",
                              r"%PROGRAMFILES(X86)%\Google\Chrome\Application\chrome.exe",
                              r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"]),
    "edge": ("msedge.exe", [r"%PROGRAMFILES(X86)%\Microsoft\Edge\Application\msedge.exe",
                            r"%PROGRAMFILES%\Microsoft\Edge\Application\msedge.exe"]),
    "firefox": ("firefox.exe", [r"%PROGRAMFILES%\Mozilla Firefox\firefox.exe",
                                r"%PROGRAMFILES(X86)%\Mozilla Firefox\firefox.exe"]),
    "opera": ("opera.exe", [r"%LOCALAPPDATA%\Programs\Opera\opera.exe",
                            r"%LOCALAPPDATA%\Programs\Opera GX\opera.exe"]),
}
_BROWSER_ALIASES = {"google chrome": "chrome", "microsoft edge": "edge", "msedge": "edge",
                    "brave browser": "brave", "mozilla": "firefox", "opera gx": "opera"}
POSITIONS = ("left", "right", "full", "top-left", "top-right", "bottom-left", "bottom-right",
             "center", "left-wide", "right-narrow", "back", "rect")
_POS_TR = {"sol": "left", "sağ": "right", "sag": "right", "tam": "full", "tam ekran": "full",
           "max": "full", "maximize": "full", "orta": "center", "arka": "back", "arkada": "back",
           "geri": "back", "sol üst": "top-left", "sağ üst": "top-right", "sol alt": "bottom-left",
           "sağ alt": "bottom-right"}


def store_path() -> Path:
    return data_dir() / "workspaces.json"


def load_profiles() -> dict:
    try:
        return json.loads(store_path().read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def save_profiles(p: dict) -> None:
    store_path().write_text(json.dumps(p, ensure_ascii=False, indent=2), encoding="utf-8")


def site_url(s: str) -> str:
    s = str(s).strip()
    key = s.lower().removeprefix("www.")
    if key in SITES:
        return SITES[key]
    if "://" in s:
        return s
    if "." in s and " " not in s:
        return "https://" + s
    return "https://www.google.com/search?q=" + s.replace(" ", "+")


def norm_position(p: str) -> str:
    p = str(p or "full").strip().lower()
    p = _POS_TR.get(p, p)
    return p if p in POSITIONS else "full"


def layout_rect(position: str, area: tuple[int, int, int, int], gap: int = 0):
    """Çalışma alanında konumun dikdörtgeni: (x, y, w, h). 'back' tam alandır."""
    left, top, right, bottom = area
    W, H = right - left, bottom - top
    hw, hh = W // 2, H // 2
    table = {
        "full": (left, top, W, H), "back": (left, top, W, H),
        "left": (left, top, hw, H), "right": (left + hw, top, W - hw, H),
        "top-left": (left, top, hw, hh), "top-right": (left + hw, top, W - hw, hh),
        "bottom-left": (left, top + hh, hw, H - hh),
        "bottom-right": (left + hw, top + hh, W - hw, H - hh),
        "center": (left + W // 6, top + H // 8, W * 2 // 3, H * 3 // 4),
        "left-wide": (left, top, W * 2 // 3, H), "right-narrow": (left + W * 2 // 3, top, W - W * 2 // 3, H),
    }
    x, y, w, h = table.get(position, table["full"])
    return x + gap, y + gap, w - 2 * gap, h - 2 * gap


def find_browser(name: str = "") -> tuple[str, Optional[str], str]:
    """(anahtar, exe yolu | None, süreç adı). Ad boşsa kurulu ilk tarayıcı (Brave öncelikli)."""
    name = _BROWSER_ALIASES.get(str(name).lower().strip(), str(name).lower().strip())
    order = [name] if name in BROWSERS else ["brave", "chrome", "edge", "firefox", "opera"]
    for key in order:
        proc, paths = BROWSERS[key]
        for p in paths:
            full = os.path.expandvars(p)
            if os.path.exists(full):
                return key, full, proc
    return (name or "default"), None, ""


def _match(w, hint: str) -> bool:
    h = apps.norm(hint).replace(".exe", "")
    return bool(h) and (h in apps.norm(w.process).replace(".exe", "") or h in apps.norm(w.title))


def _wait_windows(hint: str, before: set[int], timeout: float = 10.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        wins = [w for w in win32.list_windows() if not w.minimized or w.hwnd not in before]
        new = [w for w in wins if w.hwnd not in before and _match(w, hint)]
        if new:
            return new[0]
        time.sleep(0.3)
    old = [w for w in win32.list_windows() if _match(w, hint)]
    return old[0] if old else None


def _launch_app(spec: dict) -> str:
    if spec.get("exe") and os.path.exists(spec["exe"]):
        subprocess.Popen([spec["exe"]], cwd=str(Path(spec["exe"]).parent))
        return spec["exe"]
    name = spec["name"]
    if apps.norm(name) in ("finder", "dosya gezgini", "explorer", "dosyalar", "file explorer"):
        subprocess.Popen(["explorer.exe", spec.get("path") or str(Path.home())])
        return "explorer.exe"
    from .tools import app_index
    cmd, entry, score = app_index().resolve(name)
    if score < 0.55:
        raise OSError(f"'{name}' bulunamadı")
    return apps.launch(cmd, entry)


def _app_specs(raw) -> list[dict]:
    out = []
    for a in raw or []:
        if isinstance(a, str):
            a = {"name": a}
        if not isinstance(a, dict) or not (a.get("name") or a.get("exe")):
            continue
        a = dict(a)
        a["name"] = a.get("name") or Path(a["exe"]).stem
        a["position"] = norm_position(a.get("position", "full"))
        out.append(a)
    return out


@tool("""Çalışma düzenini KURAR: tarayıcıda sekmeleri açar, uygulamaları başlatır, pencereleri yerleştirir.
"Çalışmaya başlıyorum, her şeyi ayarla" gibi isteklerde kullan. name: kayıtlı düzen adı (workspace_list).
tabs: site adları ya da adresler (ör. ["instagram","x","gmail"]). browser: brave|chrome|edge|firefox|opera (boş=kurulu ilk).
apps: [{"name":"capcut","position":"right"}, {"name":"dosya gezgini","position":"back"}] — position: left, right,
full, top-left, top-right, bottom-left, bottom-right, center, left-wide, right-narrow, back (arkada kalsın);
monitor: 0=birincil. browser_position: tarayıcının konumu (varsayılan full). save_as: bu düzeni bu adla kaydet.""",
      category="apps", thread="computer", platforms=WIN)
def workspace_setup(name: str = "", tabs: Optional[list[str]] = None, browser: str = "",
                    apps: Optional[list[dict]] = None, browser_position: str = "",
                    save_as: str = "") -> str:
    profiles = load_profiles()
    prof = dict(profiles.get(name, {})) if name else {}
    if name and not prof and not (tabs or apps):
        known = ", ".join(profiles) or "yok"
        return f"'{name}' adlı düzen yok (kayıtlı: {known}). Sekmeleri/uygulamaları söyleyin, kurup kaydedeyim."
    if tabs is not None:
        prof["tabs"] = tabs
    if browser:
        prof["browser"] = browser
    if apps is not None:
        prof["apps"] = apps
    if browser_position:
        prof["browser_position"] = browser_position
    specs = _app_specs(prof.get("apps"))
    areas = win32.monitor_work_areas()
    report: list[str] = []
    placed: list[tuple[int, str]] = []
    before = {w.hwnd for w in win32.list_windows()}

    urls = [site_url(t) for t in prof.get("tabs") or []]
    if urls:
        key, exe, proc = find_browser(prof.get("browser", ""))
        if exe:
            flag = "-new-window" if key == "firefox" else "--new-window"
            subprocess.Popen([exe, flag, *urls])
            report.append(f"{key}: {len(urls)} sekme")
            w = _wait_windows(proc, before)
            if w:
                placed.append((w.hwnd, norm_position(prof.get("browser_position", "full"))))
        else:
            webbrowser.open_new(urls[0])
            for u in urls[1:]:
                webbrowser.open_new_tab(u)
            report.append(f"varsayılan tarayıcı: {len(urls)} sekme")
    for s in specs:
        try:
            launched = _launch_app(s)
        except OSError as e:
            report.append(f"{s['name']}: açılamadı ({e})")
            continue
        w = _wait_windows(s.get("process") or s["name"], before) or \
            _wait_windows(Path(str(launched)).stem, before, 2)
        if w is None:
            report.append(f"{s['name']}: başlatıldı (pencere görünmedi)")
            continue
        before.add(w.hwnd)
        if s["position"] == "rect" and s.get("rect"):
            x, y, r, b = s["rect"]
            win32.place_window(w.hwnd, x, y, r - x, b - y)
            report.append(f"{s['name']}: kayıtlı konum")
        else:
            placed.append((w.hwnd, s["position"]))
            report.append(f"{s['name']}: {s['position']}")
        s["_hwnd"] = w.hwnd
    mon = {s.get("_hwnd"): int(s.get("monitor") or 0) for s in specs}
    for hwnd, pos in placed:
        area = areas[min(mon.get(hwnd, 0), len(areas) - 1)]
        win32.place_window(hwnd, *layout_rect(pos, area))
    # Önce "arka" pencereler, sonra öndekiler odaklanır → doğru üst üste sıra
    for hwnd, pos in sorted(placed, key=lambda p: p[1] != "back"):
        if pos != "back":
            win32.focus_window(hwnd)
    if save_as:
        prof.pop("_hwnd", None)
        prof["apps"] = [{k: v for k, v in s.items() if not k.startswith("_")} for s in specs]
        profiles[save_as] = prof
        save_profiles(profiles)
        report.append(f"'{save_as}' olarak kaydedildi")
    return "Çalışma düzeni hazır: " + "; ".join(report) if report else "Kurulacak bir şey yok."


@tool("""Şu anki pencere yerleşimini (açık uygulamalar, yerleri) bir çalışma düzeni olarak KAYDEDER.
Sonra workspace_setup(name=...) ile aynısı tek komutla kurulur. tabs/browser: tarayıcıda açılacak sekmeler
(açık sekmeler okunamaz; kullanıcı söylediyse ver).""", category="apps", thread="computer", platforms=WIN)
def workspace_save(name: str, tabs: Optional[list[str]] = None, browser: str = "") -> str:
    import psutil
    skip = ("jarvis", "explorer.exe:program manager", "textinputhost", "shellexperiencehost",
            "searchhost", "startmenuexperiencehost", "applicationframehost")
    found: list[dict] = []
    seen: set[str] = set()
    browsers = {v[0] for v in BROWSERS.values()}
    for w in win32.list_windows():
        tag = f"{w.process.lower()}:{w.title.lower()}"
        if w.minimized or any(s in tag for s in skip) or w.process.lower() in seen:
            continue
        if tabs and w.process.lower() in browsers:
            continue  # tarayıcı sekmelerle ayrıca açılacak
        try:
            exe = psutil.Process(w.pid).exe()
        except Exception:  # noqa: BLE001
            exe = ""
        seen.add(w.process.lower())
        found.append({"name": Path(exe).stem if exe else w.process.replace(".exe", ""),
                      "exe": exe, "process": w.process, "position": "rect", "rect": list(w.rect)})
    profiles = load_profiles()
    prof = {"apps": found[:12]}
    if tabs:
        prof["tabs"] = tabs
    if browser:
        prof["browser"] = browser
    profiles[name] = prof
    save_profiles(profiles)
    names = ", ".join(a["name"] for a in found[:12]) or "uygulama yok"
    return f"'{name}' düzeni kaydedildi: {names}" + (f" + {len(tabs)} sekme" if tabs else "")


@tool("Kayıtlı çalışma düzenlerini listeler.", category="apps", platforms=WIN)
def workspace_list() -> str:
    p = load_profiles()
    if not p:
        return "Kayıtlı çalışma düzeni yok."
    return "\n".join(f"- {k}: {len(v.get('tabs') or [])} sekme, "
                     f"{', '.join(a.get('name', '?') for a in v.get('apps') or []) or 'uygulama yok'}"
                     for k, v in p.items())
