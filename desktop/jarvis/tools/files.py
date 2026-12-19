"""Dosya sistemi ve terminal araçları."""

from __future__ import annotations

import fnmatch
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Literal

from .registry import ToolResult, tool

_WORKSPACE = Path.home() / "JarvisProjects"
NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "build", "dist",
             ".pio", ".idea", ".vs"}

DANGEROUS = re.compile(
    r"(\brm\s+-[a-z]*[rf]|\brmdir\b|\bdel\b|\berase\b|\bformat\s+[a-z]:|Remove-Item|\brd\s+/s|"
    r"shutdown|Restart-Computer|Stop-Computer|reg\s+(delete|add)|Set-ExecutionPolicy|diskpart|"
    r"bcdedit|cipher\s+/w|takeown|icacls|net\s+user|Stop-Process|taskkill|\bmkfs|\bdd\s+if=|"
    r"chmod\s+-R|chown|Clear-Content|Clear-RecycleBin|Format-Volume|Remove-Partition|"
    r"(curl|wget|iwr|Invoke-WebRequest).*\|\s*(sh|bash|iex|Invoke-Expression)|\biex\b|"
    r"Invoke-Expression|git\s+push\s+.*(--force|-f\b)|git\s+reset\s+--hard|git\s+clean\s+-[a-z]*f|"
    r"uninstall|Disable-|Set-MpPreference|netsh\s+advfirewall|schtasks\s+/create|"
    r"\bsc\s+(delete|config)|>\s*[A-Za-z]:\\Windows)", re.I)


def configure(cfg) -> None:
    global _WORKSPACE, _SHELL_CONFIRM
    _WORKSPACE = cfg.workspace_dir
    _SHELL_CONFIRM = cfg.safety.shell_confirm


_SHELL_CONFIRM = "dangerous"


def workspace() -> Path:
    _WORKSPACE.mkdir(parents=True, exist_ok=True)
    return _WORKSPACE


def resolve(path: str) -> Path:
    p = Path(os.path.expandvars(os.path.expanduser(path.strip().strip('"'))))
    if not p.is_absolute():
        p = workspace() / p
    return p.resolve()


def _inside_workspace(p: Path) -> bool:
    try:
        p.resolve().relative_to(workspace().resolve())
        return True
    except ValueError:
        return False


# ------------------------------------------------------------------ dosyalar
@tool("Bir metin dosyasını okur (satır numaralı). Büyük dosyalarda start_line/max_lines kullan.",
      category="files")
def read_file(path: str, start_line: int = 1, max_lines: int = 400) -> str:
    p = resolve(path)
    if not p.exists():
        return f"Dosya yok: {p}"
    if p.is_dir():
        return list_dir(str(p))
    data = p.read_bytes()
    if b"\x00" in data[:4096]:
        return f"İkili dosya ({len(data)} bayt): {p}"
    lines = data.decode("utf-8", "replace").splitlines()
    s = max(1, start_line)
    chunk = lines[s - 1: s - 1 + max_lines]
    body = "\n".join(f"{i:5d}| {l}" for i, l in enumerate(chunk, start=s))
    more = f"\n… ({len(lines) - (s - 1 + len(chunk))} satır daha)" if s - 1 + len(chunk) < len(lines) else ""
    return f"{p} ({len(lines)} satır)\n{body}{more}"


def _write_confirm(args):
    p = resolve(args.get("path", ""))
    if p.exists() and not _inside_workspace(p):
        return f"Çalışma klasörü dışındaki mevcut dosyanın üzerine yazılacak: {p}"
    return None


@tool("Dosya oluşturur veya üzerine yazar (klasörleri otomatik oluşturur). Göreli yollar "
      "çalışma klasörüne (JarvisProjects) göredir. Kodun TAMAMINI yaz.", category="files",
      confirm_if=_write_confirm)
def write_file(path: str, content: str) -> str:
    p = resolve(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content, encoding="utf-8", newline="\n")
    return f"Yazıldı: {p} ({len(content.splitlines())} satır)"


@tool("Dosyada metin değiştirir: old_text birebir bulunup new_text ile değiştirilir. "
      "Küçük düzeltmeler için write_file yerine bunu kullan.", category="files",
      confirm_if=lambda a: None if _inside_workspace(resolve(a.get("path", ""))) else
      "Çalışma klasörü dışındaki bir dosya düzenlenecek.")
def edit_file(path: str, old_text: str, new_text: str, replace_all: bool = False) -> str:
    p = resolve(path)
    text = p.read_text(encoding="utf-8")
    count = text.count(old_text)
    if count == 0:
        return "HATA: old_text dosyada bulunamadı. Önce read_file ile güncel içeriğe bak."
    if count > 1 and not replace_all:
        return f"HATA: old_text {count} kez geçiyor; daha fazla bağlam ekle veya replace_all=true."
    text = text.replace(old_text, new_text) if replace_all else text.replace(old_text, new_text, 1)
    p.write_text(text, encoding="utf-8", newline="\n")
    return f"Düzenlendi: {p} ({count if replace_all else 1} değişiklik)"


@tool("Klasör içeriğini listeler.", category="files")
def list_dir(path: str = ".", depth: int = 1) -> str:
    root = resolve(path)
    if not root.exists():
        return f"Klasör yok: {root}"
    out = [str(root)]

    def walk(d: Path, level: int):
        try:
            items = sorted(d.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
        except PermissionError:
            return
        for it in items[:300]:
            if it.name in SKIP_DIRS:
                continue
            pad = "  " * level
            if it.is_dir():
                out.append(f"{pad}{it.name}/")
                if level < depth:
                    walk(it, level + 1)
            else:
                try:
                    size = it.stat().st_size
                except OSError:
                    size = 0
                out.append(f"{pad}{it.name} ({size} B)")

    walk(root, 1)
    return "\n".join(out[:600])


@tool("Dosya adı (glob) ve/veya içerik (metin/regex) ile arama yapar.", category="files")
def search_files(path: str = ".", name_glob: str = "*", content: str = "",
                 max_results: int = 60) -> str:
    root = resolve(path)
    rx = re.compile(content, re.I) if content else None
    results = []
    t0 = time.time()
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS and not d.startswith(".")]
        for fn in filenames:
            if not fnmatch.fnmatch(fn.lower(), name_glob.lower()):
                continue
            fp = Path(dirpath) / fn
            if rx is None:
                results.append(str(fp))
            else:
                try:
                    if fp.stat().st_size > 2_000_000:
                        continue
                    for i, line in enumerate(fp.read_text("utf-8", "ignore").splitlines(), 1):
                        if rx.search(line):
                            results.append(f"{fp}:{i}: {line.strip()[:160]}")
                            if len(results) >= max_results:
                                break
                except OSError:
                    continue
            if len(results) >= max_results or time.time() - t0 > 20:
                break
        if len(results) >= max_results or time.time() - t0 > 20:
            break
    return "\n".join(results) or "Sonuç yok."


@tool("Dosya veya klasörü siler (Geri Dönüşüm Kutusu'na gönderir, mümkünse).",
      category="files", danger="confirm")
def delete_path(path: str) -> str:
    p = resolve(path)
    if not p.exists():
        return f"Yok: {p}"
    try:
        from send2trash import send2trash  # type: ignore
        send2trash(str(p))
        return f"Geri Dönüşüm Kutusu'na taşındı: {p}"
    except ImportError:
        if p.is_dir():
            shutil.rmtree(p)
        else:
            p.unlink()
        return f"Silindi: {p}"


@tool("Dosya/klasör taşır veya yeniden adlandırır (copy=True ise kopyalar).", category="files",
      confirm_if=lambda a: None if _inside_workspace(resolve(a.get("source", ""))) else
      "Çalışma klasörü dışındaki dosya taşınacak/kopyalanacak.")
def move_path(source: str, destination: str, copy: bool = False) -> str:
    s, d = resolve(source), resolve(destination)
    d.parent.mkdir(parents=True, exist_ok=True)
    if copy:
        if s.is_dir():
            shutil.copytree(s, d, dirs_exist_ok=True)
        else:
            shutil.copy2(s, d)
        return f"Kopyalandı: {s} -> {d}"
    shutil.move(str(s), str(d))
    return f"Taşındı: {s} -> {d}"


@tool("Bir dosyayı/klasörü varsayılan programıyla açar (Gezgin, resim görüntüleyici vb.).",
      category="files")
def open_path(path: str) -> str:
    p = resolve(path)
    if sys.platform == "win32":
        os.startfile(str(p))  # type: ignore[attr-defined]
    else:
        subprocess.Popen(["xdg-open", str(p)])
    return f"Açıldı: {p}"


# ------------------------------------------------------------------ terminal
def _shell_confirm(args):
    cmd = args.get("command", "")
    if _SHELL_CONFIRM == "always":
        return "Terminal komutu çalıştırılacak."
    if _SHELL_CONFIRM == "never":
        return None
    if DANGEROUS.search(cmd):
        return "Potansiyel olarak tehlikeli komut."
    return None


def shell_argv(command: str) -> list[str]:
    if sys.platform == "win32":
        return ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
                "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; " + command]
    return ["bash", "-lc", command]


@tool("Terminal komutu çalıştırır (Windows'ta PowerShell). cwd verilmezse çalışma klasörü. "
      "Sunucu gibi uzun süren işler için background=True (çıktı log dosyasına yazılır).",
      category="code", confirm_if=_shell_confirm)
def run_command(command: str, cwd: str = "", timeout: int = 120,
                background: bool = False) -> ToolResult:
    wd = resolve(cwd) if cwd else workspace()
    wd.mkdir(parents=True, exist_ok=True)
    if background:
        log = workspace() / ".logs"
        log.mkdir(exist_ok=True)
        lf = log / f"bg_{int(time.time())}.log"
        fh = open(lf, "wb")
        proc = subprocess.Popen(shell_argv(command), cwd=wd, stdout=fh, stderr=subprocess.STDOUT,
                                creationflags=NO_WINDOW)
        return ToolResult(text=f"Arka planda başladı (pid {proc.pid}). Log: {lf}")
    try:
        r = subprocess.run(shell_argv(command), cwd=wd, capture_output=True,
                           timeout=max(1, min(timeout, 1800)), creationflags=NO_WINDOW)
    except subprocess.TimeoutExpired as e:
        out = (e.stdout or b"").decode("utf-8", "replace")
        return ToolResult(text=f"ZAMAN AŞIMI ({timeout} sn).\n{out[-6000:]}", ok=False)
    out = r.stdout.decode("utf-8", "replace")
    err = r.stderr.decode("utf-8", "replace")
    text = f"çıkış kodu: {r.returncode}\n"
    if out.strip():
        text += f"--- stdout ---\n{out[-9000:]}\n"
    if err.strip():
        text += f"--- stderr ---\n{err[-5000:]}\n"
    return ToolResult(text=text, ok=r.returncode == 0)
