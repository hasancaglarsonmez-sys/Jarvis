"""Arduino / ESP32 / Pico araçları: proje + devre şeması üretimi, arduino-cli ile derleme/yükleme,
seri port izleme, MicroPython (mpremote)."""

from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from collections import deque
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from . import circuit, files
from .registry import ToolResult, tool

NO_WINDOW = files.NO_WINDOW
CAT = "arduino"
_CLI = "arduino-cli"
_DEFAULT_FQBN = "arduino:avr:uno"


def configure(cfg):
    global _CLI, _DEFAULT_FQBN
    _CLI = cfg.arduino.cli_path or "arduino-cli"
    _DEFAULT_FQBN = cfg.arduino.default_fqbn


def cli_path() -> str | None:
    found = shutil.which(_CLI)
    if found:
        return found
    if sys.platform == "win32":
        cands = [
            Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Arduino IDE" / "resources"
            / "app" / "lib" / "backend" / "resources" / "arduino-cli.exe",
            Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Arduino CLI"
            / "arduino-cli.exe",
            Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Links"
            / "arduino-cli.exe",
        ]
        for c in cands:
            if c.exists():
                return str(c)
    return None


def _cli(args: list[str], timeout: int = 600) -> tuple[int, str]:
    exe = cli_path()
    if not exe:
        raise RuntimeError("arduino-cli bulunamadı. 'arduino_setup' aracıyla kurabilirim.")
    r = subprocess.run([exe] + args, capture_output=True, timeout=timeout,
                       creationflags=NO_WINDOW)
    return r.returncode, (r.stdout + r.stderr).decode("utf-8", "replace")


_FOLD = str.maketrans("çğıöşüâîûÇĞİÖŞÜÂÎÛ", "cgiosuaiuCGIOSUAIU")


def _sketch_name(name: str) -> str:
    """Taslağın klasör ve dosya adı: "Akıllı Sera" → Akilli_Sera. Eskiden "Ak_ll__Sera" gibi açılmış klasör varsa o kullanılır."""
    old = re.sub(r"[^A-Za-z0-9_]", "_", name).strip("_")
    if old and (files.workspace() / "arduino" / old).is_dir():
        return old
    return re.sub(r"[^A-Za-z0-9_]", "_", name.translate(_FOLD)).strip("_") or "proje"


def _project_dir(project: str) -> Path:
    p = Path(project)
    if p.is_absolute() and p.exists():
        return p if p.is_dir() else p.parent
    for name in (project, _sketch_name(project)):
        cand = files.workspace() / "arduino" / name
        if cand.exists():
            return cand
    from . import maker     # söylenen ad: "akıllı sera" → arduino/Akilli_Sera
    return maker.find(project)[0] or files.resolve(project)


def _fqbn_for(board_or_fqbn: str) -> str:
    if not board_or_fqbn:
        return _DEFAULT_FQBN
    if ":" in board_or_fqbn:
        return board_or_fqbn
    return circuit.BOARDS.get(board_or_fqbn.lower(), {}).get("fqbn", _DEFAULT_FQBN)


def _ensure_core(fqbn: str) -> str:
    core = ":".join(fqbn.split(":")[:2])
    code, out = _cli(["core", "list", "--format", "json"], 120)
    if core in out:
        return ""
    url = next((b.get("url") for b in circuit.BOARDS.values()
                if b["core"] == core and b.get("url")), None)
    extra = ["--additional-urls", url] if url else []
    _cli(["core", "update-index"] + extra, 600)
    code, out = _cli(["core", "install", core] + extra, 1800)
    return f"Çekirdek kuruldu: {core}\n" if code == 0 else f"Çekirdek kurulamadı: {out[-800:]}\n"


# ------------------------------------------------------------- proje üretimi
COMPONENTS_SCHEMA = {
    "type": "array", "description": "Devre bileşenleri (Wokwi parça türleriyle)",
    "items": {"type": "object", "properties": {
        "id": {"type": "string", "description": "Kısa id, ör. led1, r1, servo1"},
        "type": {"type": "string", "description":
                 "Wokwi türü: wokwi-led, wokwi-resistor, wokwi-pushbutton, wokwi-servo, "
                 "wokwi-hc-sr04, wokwi-dht22, wokwi-lcd1602, board-ssd1306, wokwi-buzzer, "
                 "wokwi-potentiometer, wokwi-relay-module, wokwi-neopixel, "
                 "wokwi-photoresistor-sensor, wokwi-pir-motion-sensor, wokwi-rgb-led, "
                 "wokwi-membrane-keypad, wokwi-7segment, wokwi-stepper-motor, wokwi-a4988, "
                 "wokwi-mpu6050, wokwi-ds1307, wokwi-ir-receiver, wokwi-analog-joystick, "
                 "wokwi-ky-040, wokwi-ds18b20, wokwi-tm1637-7segment …"},
        "label": {"type": "string", "description": "İnsan okunur ad (BOM için)"},
        "attrs": {"type": "object", "description": "Wokwi özellikleri",
                  "properties": {"color": {"type": "string"}, "value": {"type": "string"},
                                 "pins": {"type": "string"}, "i2cAddress": {"type": "string"}}},
        "note": {"type": "string"}},
        "required": ["id", "type"]},
}
CONNECTIONS_SCHEMA = {
    "type": "array",
    "description": "Bağlantılar. Uç biçimi 'parca_id:pin'. Kart için 'board' kullan "
                   "(ör. board:13, board:GND.1, board:5V, led1:A, led1:C, r1:1, r1:2, "
                   "servo1:PWM, servo1:V+, servo1:GND)",
    "items": {"type": "object", "properties": {
        "from": {"type": "string"}, "to": {"type": "string"},
        "color": {"type": "string", "description": "black/red/green/blue/yellow/orange…"}},
        "required": ["from", "to"]},
}
BOM_SCHEMA = {"type": "array", "description": "Ek malzemeler (güç kaynağı, kablo, pil…)",
              "items": {"type": "object", "properties": {
                  "part": {"type": "string"}, "qty": {"type": "integer"},
                  "note": {"type": "string"}}, "required": ["part"]}}


@tool("""KENDİ YAZDIĞIN kod ve bağlantılarla Arduino/ESP32/Pico projesi oluşturur: .ino, Wokwi şeması, SVG bağlantı
şeması, malzeme listesi, README ve 3D montaj; devre denetlenir, kod simülatörde denenir, bulunan hatalar yanıtta
yazar (düzeltip aynı adla yeniden çağır). "… yap" denen cihazlarda bunun yerine make_project kullan; bu araç kodu
senin yazman gerektiğinde (ödev, küçük deneme, var olan kodu projeye çevirme) içindir. board: uno, nano, mega,
leonardo, esp32, esp32s3, esp8266, pico. Kod tam ve derlenebilir, pinler bağlantılarla tutarlı olmalı.""",
      category=CAT, thread="loop", params={"components": COMPONENTS_SCHEMA, "connections": CONNECTIONS_SCHEMA,
                            "extra_bom": BOM_SCHEMA})
async def arduino_project(name: str, board: str, code: str, description: str = "",
                          components: list[dict] | None = None,
                          connections: list[dict] | None = None,
                          libraries: list[str] | None = None, notes: str = "",
                          extra_bom: list[dict] | None = None, ctx=None) -> ToolResult:
    from . import maker
    if maker._hub(ctx)[0] is not None:   # proje motoru: denetim, simülasyon, 3D montaj
        r, err = await maker.given({"name": name, "board": board, "code": code, "description": description,
                                    "components": components or [], "connections": connections or [],
                                    "libraries": libraries or [], "notes": [notes] if notes else [],
                                    "bom_extra": extra_bom or []}, ctx)
        if r is not None:
            return ToolResult(text=str(r.get("text") or ""), ok=True, data={"path": str(r["path"])})
        if "eksik" in err:
            return ToolResult.error(err)
    return await asyncio.to_thread(write_project, name, board, code, description, components, connections, libraries,
                                   notes, extra_bom)


def write_project(name: str, board: str, code: str, description: str = "", components: list[dict] | None = None,
                  connections: list[dict] | None = None, libraries: list[str] | None = None, notes: str = "",
                  extra_bom: list[dict] | None = None) -> ToolResult:
    """Ekran bağlı değilken: dosyaları denetimsiz yazar."""
    components = components or []
    connections = connections or []
    libraries = libraries or []
    safe = _sketch_name(name)
    root = files.workspace() / "arduino" / safe
    root.mkdir(parents=True, exist_ok=True)
    (root / f"{safe}.ino").write_text(code, encoding="utf-8", newline="\n")
    diagram = circuit.wokwi_diagram(board, components, connections)
    (root / "diagram.json").write_text(circuit.to_json(diagram), encoding="utf-8")
    (root / "wokwi.toml").write_text(circuit.wokwi_toml(safe, board), encoding="utf-8")
    (root / "libraries.txt").write_text("\n".join(libraries) + ("\n" if libraries else ""),
                                        encoding="utf-8")
    svg = circuit.render_svg(board, components, connections, title=name)
    (root / "wiring.svg").write_text(svg, encoding="utf-8")
    (root / "README.md").write_text(
        circuit.readme(name, board, description, components, connections, libraries, notes,
                       extra_bom), encoding="utf-8")
    (root / "project.json").write_text(circuit.to_json({
        "name": name, "board": board, "fqbn": _fqbn_for(board), "libraries": libraries,
        "components": components, "connections": connections}), encoding="utf-8")
    items = circuit.bom(board, components, extra_bom)
    text = (f"Proje oluşturuldu: {root}\nDosyalar: {safe}.ino, diagram.json, wokwi.toml, "
            f"libraries.txt, wiring.svg, README.md\nBOM: " +
            ", ".join(f"{i['qty']}x {i['part']}" for i in items) +
            f"\nSonraki adım: arduino_compile(project='{safe}'); kart yoksa ya da önce denemek için "
            f"simulate_project(project='{safe}') ile kartsız simüle et.")
    return ToolResult(text=text, data={"path": str(root)})


@tool("Arduino projesini arduino-cli ile derler; eksik çekirdek ve kütüphaneleri otomatik "
      "kurar. Hata varsa satır numaralarıyla döndürür (düzeltip tekrar derle).", category=CAT)
def arduino_compile(project: str, fqbn: str = "") -> ToolResult:
    root = _project_dir(project)
    meta = {}
    if (root / "project.json").exists():
        meta = json.loads((root / "project.json").read_text(encoding="utf-8"))
    fq = fqbn or meta.get("fqbn") or _DEFAULT_FQBN
    log = _ensure_core(fq)
    libs = meta.get("libraries") or []
    if (root / "libraries.txt").exists():
        libs += [l.strip() for l in (root / "libraries.txt").read_text().splitlines()
                 if l.strip() and not l.startswith("#")]
    for lib in dict.fromkeys(libs):
        code, out = _cli(["lib", "install", lib], 600)
        if code != 0 and "already installed" not in out.lower():
            log += f"Kütüphane kurulamadı ({lib}): {out[-300:]}\n"
    code, out = _cli(["compile", "--fqbn", fq, "--output-dir", str(root / "build"),
                      "--warnings", "default", str(root)], 1800)
    errors = [l for l in out.splitlines() if re.search(r":\d+:\d+: (fatal )?error:", l)]
    if code == 0:
        size = [l for l in out.splitlines() if "Sketch uses" in l or "Taslak" in l or
                "Global variables" in l]
        return ToolResult(text=log + "DERLEME BAŞARILI ✔\n" + "\n".join(size))
    summary = "\n".join(errors[:25]) or out[-4000:]
    return ToolResult(text=log + f"DERLEME HATASI:\n{summary}", ok=False)


def _detect_port() -> tuple[str, str]:
    code, out = _cli(["board", "list", "--format", "json"], 60)
    try:
        data = json.loads(out)
    except json.JSONDecodeError:
        return "", ""
    ports = data.get("detected_ports", data) if isinstance(data, dict) else data
    best = ("", "")
    for p in ports or []:
        addr = (p.get("port") or {}).get("address") or p.get("address", "")
        boards = p.get("matching_boards") or p.get("boards") or []
        if boards:
            return addr, boards[0].get("fqbn", "")
        proto = (p.get("port") or {}).get("protocol", "")
        if proto == "serial" and not best[0]:
            best = (addr, "")
    return best


@tool("Bilgisayara bağlı Arduino/ESP kartlarını ve seri portları listeler.", category=CAT)
def arduino_boards() -> str:
    code, out = _cli(["board", "list"], 60)
    return out.strip() or "Bağlı kart bulunamadı."


@tool("Derlenmiş projeyi bağlı karta yükler (port boşsa otomatik bulunur).", category=CAT)
def arduino_upload(project: str, port: str = "", fqbn: str = "") -> ToolResult:
    root = _project_dir(project)
    meta = {}
    if (root / "project.json").exists():
        meta = json.loads((root / "project.json").read_text(encoding="utf-8"))
    det_port, det_fqbn = ("", "")
    if not port:
        det_port, det_fqbn = _detect_port()
        port = det_port
    if not port:
        return ToolResult.error("Bağlı kart bulunamadı. USB kablosunu ve sürücüyü kontrol et.")
    fq = fqbn or meta.get("fqbn") or det_fqbn or _DEFAULT_FQBN
    if not (root / "build").exists():
        res = arduino_compile(str(root), fq)
        if not res.ok:
            return res
    with _yukleme(port):
        code, out = _cli(["upload", "-p", port, "--fqbn", fq, "--input-dir", str(root / "build"),
                          str(root)], 600)
    if code == 0:
        return ToolResult(text=f"YÜKLEME BAŞARILI ✔ ({port}, {fq})")
    return ToolResult(text=f"YÜKLEME HATASI ({port}):\n{out[-3000:]}", ok=False)


@tool("Arduino kütüphanesi arar veya kurar.", category=CAT)
def arduino_library(action: Literal["search", "install", "list"], name: str = "") -> str:
    if action == "list":
        return _cli(["lib", "list"], 120)[1][-6000:]
    if action == "search":
        return _cli(["lib", "search", name, "--omit-releases-details"], 120)[1][-5000:]
    code, out = _cli(["lib", "install", name], 600)
    return out[-2000:]


@tool("arduino-cli'yi kurar/hazırlar (Windows'ta winget ile) ve AVR çekirdeğini yükler.",
      category=CAT, danger="confirm")
def arduino_setup() -> str:
    log = []
    if not cli_path():
        if sys.platform == "win32":
            r = subprocess.run(["winget", "install", "-e", "--id", "ArduinoSA.CLI",
                                "--accept-package-agreements", "--accept-source-agreements"],
                               capture_output=True, timeout=900, creationflags=NO_WINDOW)
            log.append((r.stdout + r.stderr).decode("utf-8", "replace")[-800:])
        else:
            return "Bu sistemde arduino-cli'yi https://arduino.github.io/arduino-cli/ adresinden kurun."
    if not cli_path():
        return "\n".join(log) + "\narduino-cli kurulamadı; Jarvis'i yeniden başlatmanız gerekebilir."
    _cli(["config", "init"], 60)
    _cli(["core", "update-index"], 600)
    code, out = _cli(["core", "install", "arduino:avr"], 1800)
    log.append(out[-600:])
    return "\n".join(log) + "\narduino-cli hazır ✔"


# --------------------------------------------------------------- seri port
_OPEN: dict[str, object] = {}
_POMPA: dict[str, "Pompa"] = {}
_MESGUL: set[str] = set()            # kod yüklenen portlar: dinleyen panel yüklemeyi bozmasın


def _close_serial(port: str):
    s = _OPEN.pop(port, None)
    if s is not None:
        try:
            s.close()
        except Exception:
            pass


@contextmanager
def _yukleme(port: str):
    """Kod yüklenirken port boşaltılır ve kimse yeniden açmaz"""
    _MESGUL.add(port)
    p = _POMPA.get(port)
    _close_serial(port)
    if p:
        p.is_.join(2.5)
    try:
        yield
    finally:
        _MESGUL.discard(port)


def _port_bul() -> str:
    from serial.tools import list_ports
    cands = [p.device for p in list_ports.comports()
             if any(k in (p.description or "").lower()
                    for k in ("arduino", "ch340", "cp210", "usb", "uart", "esp", "serial"))]
    if not cands:
        cands = [p.device for p in list_ports.comports()]
    if not cands:
        raise RuntimeError("Bağlı bir kart bulamadım (seri port yok).")
    return cands[0]


def _serial(port: str, baud: int):
    import serial  # pyserial
    port = port or _port_bul()
    if port in _MESGUL:
        raise RuntimeError(f"{port} şu an kod yüklemek için kullanılıyor.")
    s = _OPEN.get(port)
    if s is None or not s.is_open or s.baudrate != baud:
        _close_serial(port)
        s = serial.Serial(port, baud, timeout=0.2)
        _OPEN[port] = s
        time.sleep(1.8)  # çoğu Arduino port açılınca resetlenir
    return s


class Pompa:
    """Portu arkada satır satır okur (Dal panellerindeki “seri”). BOS saniye soran olmazsa durur, portu kendisi açtıysa bırakır."""
    BOS = 15.0

    def __init__(self, port: str, baud: int):
        self.port, self.baud, self.hata, self.acik = port, baud, "", True
        self.satir: deque[tuple[int, str]] = deque(maxlen=400)
        self.n = int(time.time() * 1000)          # yeniden başlayınca da artan sıra numarası
        self.soran = time.time()
        self.is_ = threading.Thread(target=self._oku, daemon=True, name=f"seri-{port}")
        self.is_.start()

    def _ekle(self, b: bytes):
        s = b.decode("utf-8", "replace").strip("\r\n\x00 ")
        if s:
            self.n += 1
            self.satir.append((self.n, s[:500]))

    def _oku(self):
        vardi, kalan, t = self.port in _OPEN, b"", time.time()
        try:
            s = _serial(self.port, self.baud)
            while time.time() - self.soran < self.BOS and self.acik:
                b = s.read(4096)
                if b:
                    kalan, t = kalan + b, time.time()
                    *L, kalan = kalan.split(b"\n")
                    for x in L:
                        self._ekle(x)
                elif kalan and time.time() - t > .6:          # satır sonu göndermeyen kart
                    self._ekle(kalan)
                    kalan = b""
        except Exception as e:                                # kablo çıktı ya da port yükleme için kapandı
            self.hata = "" if self.port in _MESGUL else f"{self.port} okunamıyor: {e}"
        finally:
            self.acik = False
            if _POMPA.get(self.port) is self:
                del _POMPA[self.port]
                if not vardi:
                    _close_serial(self.port)

    def sonra(self, n: int) -> list[tuple[int, str]]:
        return [x for x in list(self.satir) if x[0] > n]


def satirlar(port: str = "", baud: int = 9600, son: int = 0) -> dict:
    """Karttan son numarasından sonra gelen satırlar → {satir: [[no, yazı]], son, port, mesgul?}"""
    port = port or next(iter(_POMPA), "") or next(iter(_MESGUL), "") or _port_bul()
    if port in _MESGUL:
        return {"satir": [], "son": son, "port": port, "mesgul": True}
    p = _POMPA.get(port)
    if p and p.baud != baud:
        p.acik, p = False, None
        _close_serial(port)
    if p is None:
        p = _POMPA[port] = Pompa(port, baud)
    p.soran = time.time()
    if p.hata:
        raise RuntimeError(p.hata)
    return {"satir": p.sonra(son), "son": p.n, "port": port}


def _dinle(s, sure: float, en: int = 20000) -> str:
    """sure boyunca gelen yazı; portu o sırada bir panel dinliyorsa onun satırları"""
    p, end = _POMPA.get(s.port), time.time() + sure
    if p and p.acik:
        n, p.soran = p.n, time.time() + sure
        time.sleep(sure)
        return "\n".join(x for _, x in p.sonra(n))
    buf = bytearray()
    while time.time() < end and len(buf) < en:
        buf += s.read(4096)
    return buf.decode("utf-8", "replace")


@tool("Seri porttan (Serial Monitor gibi) belirtilen süre boyunca veri okur.", category=CAT)
def serial_read(port: str = "", baud: int = 9600, seconds: float = 5.0) -> str:
    s = _serial(port, baud)
    text = _dinle(s, min(seconds, 60))
    return f"[{s.port} @ {baud}]\n{text[-8000:]}" if text else f"[{s.port}] veri gelmedi."


@tool("Seri porta veri gönderir ve kısa süre yanıtı okur.", category=CAT)
def serial_write(data: str, port: str = "", baud: int = 9600, newline: bool = True,
                 read_seconds: float = 1.5) -> str:
    s = _serial(port, baud)
    s.write((data + ("\n" if newline else "")).encode("utf-8"))
    s.flush()
    return f"Gönderildi. Yanıt: {_dinle(s, read_seconds)[-4000:] or '(yok)'}"


# -------------------------------------------------------------- MicroPython
def _mpremote() -> list[str]:
    exe = shutil.which("mpremote")
    if exe:
        return [exe]
    from .coding import python_exe
    return python_exe() + ["-m", "mpremote"]


@tool("MicroPython kartında (Pico, ESP32) kod çalıştırır veya main.py olarak yükler "
      "(mpremote gerekir: pip install mpremote).", category=CAT)
def micropython_run(code: str, port: str = "", save_as_main: bool = False,
                    timeout: int = 30) -> ToolResult:
    tmp = files.workspace() / ".scratch" / f"mp_{int(time.time())}.py"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(code, encoding="utf-8")
    conn = ["connect", port] if port else []
    if save_as_main:
        argv = _mpremote() + conn + ["fs", "cp", str(tmp), ":main.py", "+", "reset"]
    else:
        argv = _mpremote() + conn + ["run", str(tmp)]
    try:
        with _yukleme(port or next(iter(_POMPA), "")):
            r = subprocess.run(argv, capture_output=True, timeout=timeout, creationflags=NO_WINDOW)
    except subprocess.TimeoutExpired as e:
        return ToolResult(text="Zaman aşımı (program çalışmaya devam ediyor olabilir):\n" +
                          (e.stdout or b"").decode("utf-8", "replace")[-3000:])
    out = (r.stdout + r.stderr).decode("utf-8", "replace")
    return ToolResult(text=f"çıkış {r.returncode}\n{out[-6000:]}", ok=r.returncode == 0)
