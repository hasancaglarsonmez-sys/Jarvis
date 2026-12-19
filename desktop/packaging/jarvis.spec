# PyInstaller: pyinstaller packaging/jarvis.spec  (desktop/ klasöründen)
import os
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, ".."))
hidden = collect_submodules("uvicorn") + collect_submodules("jarvis") + ["pystray._win32"]
datas = [(os.path.join(ROOT, "jarvis", "ui", "static"), os.path.join("jarvis", "ui", "static"))]
for pkg in ("openwakeword", "faster_whisper", "edge_tts", "webview"):
    try:
        datas += collect_data_files(pkg)
    except Exception:
        pass

a = Analysis([os.path.join(ROOT, "jarvis", "__main__.py")], pathex=[ROOT], datas=datas,
             hiddenimports=hidden, excludes=["tkinter", "matplotlib", "pytest"])
pyz = PYZ(a.pure)
icon = os.path.join(SPECPATH, "jarvis.ico")
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="Jarvis", console=False, icon=icon)
# Aynı dosyaları paylaşan konsollu sürüm: sorun giderme için (JarvisConsole.exe --console)
exe_console = EXE(pyz, a.scripts, [], exclude_binaries=True, name="JarvisConsole", console=True,
                  icon=icon)
coll = COLLECT(exe, exe_console, a.binaries, a.datas, name="Jarvis")
