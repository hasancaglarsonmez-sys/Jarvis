"""Kodlama araçları: proje oluşturma, kod çalıştırma, VS Code, paket kurulumu."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Literal

from . import files
from .registry import ToolResult, tool

NO_WINDOW = files.NO_WINDOW


def python_exe() -> list[str]:
    """Kullanıcı kodunu çalıştırmak için Python yorumlayıcısı."""
    if not getattr(sys, "frozen", False):
        return [sys.executable]
    if sys.platform == "win32" and shutil.which("py"):
        return ["py", "-3"]
    for name in ("python3", "python"):
        exe = shutil.which(name)
        if exe and "WindowsApps" not in exe:
            return [exe]
    raise RuntimeError("Python bulunamadı. https://www.python.org adresinden kurun "
                       "(veya 'winget install Python.Python.3.12').")


FILES_SCHEMA = {
    "type": "array",
    "description": "Oluşturulacak dosyalar",
    "items": {"type": "object", "properties": {
        "path": {"type": "string", "description": "Proje klasörüne göre yol (ör. src/main.py)"},
        "content": {"type": "string", "description": "Dosyanın TAM içeriği"}},
        "required": ["path", "content"]},
}


@tool("Çalışma klasöründe çok dosyalı bir proje oluşturur (tüm dosyaların tam içeriğiyle). "
      "open_editor=True ise VS Code'da açar.", category="code", params={"files": FILES_SCHEMA})
def create_project(name: str, files: list[dict], open_editor: bool = False) -> str:
    root = workspace_project(name)
    written = []
    for f in files:
        rel = str(f.get("path", "")).lstrip("/\\")
        if not rel or ".." in Path(rel).parts:
            continue
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(str(f.get("content", "")), encoding="utf-8", newline="\n")
        written.append(rel)
    msg = f"Proje oluşturuldu: {root}\nDosyalar: " + ", ".join(written)
    if open_editor:
        msg += "\n" + open_in_vscode(str(root))
    return msg


def workspace_project(name: str) -> Path:
    safe = "".join(c if c.isalnum() or c in "-_ ." else "_" for c in name).strip() or "proje"
    root = files.workspace() / safe
    root.mkdir(parents=True, exist_ok=True)
    return root


@tool("Kısa bir kod parçasını çalıştırır ve çıktısını döndürür (python, node, powershell, "
      "bash, cmd). Hesaplama, veri işleme, test ve otomasyon için idealdir.", category="code",
      confirm_if=lambda a: files._shell_confirm({"command": a.get("code", "")}))
def run_code(language: Literal["python", "node", "powershell", "bash", "cmd"], code: str,
             timeout: int = 90, cwd: str = "") -> ToolResult:
    scratch = files.workspace() / ".scratch"
    scratch.mkdir(exist_ok=True)
    stamp = int(time.time() * 1000)
    ext = {"python": ".py", "node": ".js", "powershell": ".ps1", "bash": ".sh", "cmd": ".bat"}
    path = scratch / f"run_{stamp}{ext[language]}"
    path.write_text(code, encoding="utf-8")
    if language == "python":
        argv = python_exe() + ["-X", "utf8", str(path)]
    elif language == "node":
        argv = [shutil.which("node") or "node", str(path)]
    elif language == "powershell":
        argv = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(path)]
    elif language == "bash":
        argv = [shutil.which("bash") or "bash", str(path)]
    else:
        argv = ["cmd", "/c", str(path)]
    wd = files.resolve(cwd) if cwd else files.workspace()
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    try:
        r = subprocess.run(argv, cwd=wd, capture_output=True, timeout=timeout, env=env,
                           creationflags=NO_WINDOW)
    except subprocess.TimeoutExpired:
        return ToolResult(text=f"ZAMAN AŞIMI ({timeout} sn)", ok=False)
    except FileNotFoundError as e:
        return ToolResult.error(f"Yorumlayıcı bulunamadı: {e}")
    out = r.stdout.decode("utf-8", "replace")
    err = r.stderr.decode("utf-8", "replace")
    text = f"çıkış kodu: {r.returncode}\n"
    if out.strip():
        text += f"--- çıktı ---\n{out[-9000:]}\n"
    if err.strip():
        text += f"--- hata ---\n{err[-5000:]}\n"
    return ToolResult(text=text, ok=r.returncode == 0)


@tool("Bir dosya veya klasörü Visual Studio Code'da açar.", category="code")
def open_in_vscode(path: str) -> str:
    p = files.resolve(path)
    code = shutil.which("code") or shutil.which("code.cmd")
    if not code and sys.platform == "win32":
        cand = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Microsoft VS Code" / \
            "bin" / "code.cmd"
        code = str(cand) if cand.exists() else None
    if not code:
        return "VS Code bulunamadı. 'winget install Microsoft.VisualStudioCode' ile kurulabilir."
    subprocess.Popen([code, str(p)], creationflags=NO_WINDOW, shell=False)
    return f"VS Code'da açıldı: {p}"


@tool("Paket/program kurar: pip (Python paketi), npm (Node paketi, global=False ise projeye), "
      "winget (Windows programı, ör. 'Arduino.ArduinoIDE', 'Microsoft.VisualStudioCode').",
      category="code", danger="confirm")
def install_package(manager: Literal["pip", "npm", "winget"], name: str, cwd: str = "",
                    global_install: bool = False) -> ToolResult:
    if manager == "pip":
        argv = python_exe() + ["-m", "pip", "install", "--upgrade", name]
    elif manager == "npm":
        argv = [shutil.which("npm") or "npm", "install"] + (["-g"] if global_install else []) + [name]
    else:
        argv = ["winget", "install", "-e", "--id", name, "--accept-package-agreements",
                "--accept-source-agreements"]
    wd = files.resolve(cwd) if cwd else files.workspace()
    r = subprocess.run(argv, cwd=wd, capture_output=True, timeout=900, creationflags=NO_WINDOW,
                       shell=(manager == "npm" and sys.platform == "win32"))
    out = (r.stdout + r.stderr).decode("utf-8", "replace")
    return ToolResult(text=f"çıkış kodu {r.returncode}\n{out[-5000:]}", ok=r.returncode == 0)


@tool("Git işlemleri (status, diff, log, add, commit, init, clone, pull). Uzak depoya push "
      "onay ister.", category="code",
      confirm_if=lambda a: "Uzak depoya gönderim yapılacak." if
      str(a.get("args", "")).strip().startswith("push") else None)
def git(args: str, cwd: str = "") -> ToolResult:
    exe = shutil.which("git")
    if not exe:
        return ToolResult.error("git kurulu değil (winget install Git.Git).")
    import shlex
    wd = files.resolve(cwd) if cwd else files.workspace()
    r = subprocess.run([exe] + shlex.split(args, posix=True), cwd=wd, capture_output=True,
                       timeout=300, creationflags=NO_WINDOW)
    out = (r.stdout + r.stderr).decode("utf-8", "replace")
    return ToolResult(text=f"çıkış kodu {r.returncode}\n{out[-8000:]}", ok=r.returncode == 0)
