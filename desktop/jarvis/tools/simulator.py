"""Kartsız simülasyon: Arduino (.ino) ve Raspberry Pi (Python) projelerini arayüzdeki simülatörde
çalıştırır (sanal zaman, sanal pinler, servo/LCD/OLED/NeoPixel/buzzer, seri port)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from . import files
from .registry import ToolResult, tool

INPUTS_SCHEMA = {
    "type": "array", "description": "Zamanlanmış girdiler (buton basma, sensör değerleri, seri metin)",
    "items": {"type": "object", "properties": {
        "at": {"type": "number", "description": "Simülasyonun kaçıncı ms'sinde"},
        "pin": {"type": "string", "description": "Pin, ör. 2, A0, GPIO17"},
        "value": {"type": "number", "description": "Dijital 0/1 ya da analog 0-1023"},
        "distance_cm": {"type": "number", "description": "Mesafe sensörü (cm)"},
        "temp": {"type": "number", "description": "Sıcaklık °C"},
        "hum": {"type": "number", "description": "Nem %"},
        "serial": {"type": "string", "description": "Seri porta gönderilecek metin"},
        "motion": {"type": "integer", "description": "PIR hareket 1/0"},
        "key": {"type": "string", "description": "Tuş takımında basılan tuş"},
        "http": {"type": "string", "description": "Cihazın web sunucusuna istek, ör. /ates?guc=80"},
        "accel": {"type": "array", "items": {"type": "number"}, "description": "İvme x,y,z (m/s²)"}}},
}
_SKIP_PY = ("test_", "setup.py")


def _pick(root: Path) -> tuple[Path | None, str]:
    inos = sorted(root.glob("*.ino")) or sorted(root.rglob("*.ino"))
    if inos:
        return inos[0], "arduino"
    pys = [p for p in sorted(root.rglob("*.py")) if not p.name.startswith(_SKIP_PY)
           and ".venv" not in p.parts and "__pycache__" not in p.parts]
    for name in ("main.py", "app.py", "run.py"):
        for p in pys:
            if p.name == name:
                return p, "pi"
    return (pys[0], "pi") if pys else (None, "")


def _project_root(project: str) -> Path:
    p = Path(project)
    if p.is_absolute() and p.exists():
        return p if p.is_dir() else p.parent
    ws = files.workspace()
    for cand in (ws / project, ws / "arduino" / project, ws / "pi" / project):
        if cand.exists():
            return cand if cand.is_dir() else cand.parent
    from . import maker    # söylenen ad: "akıllı sera" → arduino/Akilli_Sera
    return maker.find(project)[0] or files.resolve(project)


def _detect(code: str) -> str:
    if "void setup" in code or "void loop" in code or "#include" in code:
        return "arduino"
    return "pi"


@tool("""Arduino (.ino, C++) ya da Raspberry Pi (Python: gpiozero, RPi.GPIO) projesini GERÇEK KART
OLMADAN simüle eder. Kodu sanal zamanda çalıştırır; pin değişimlerini, seri çıktıyı ve servo/LCD/OLED/
NeoPixel/buzzer/motor durumunu döndürür. show=true ise kullanıcıya etkileşimli simülatör panelini açar
(butona basma, potansiyometre, mesafe ve sıcaklık kaydırıcıları, seri monitör). Proje oluşturduktan
sonra kodun beklendiği gibi çalıştığını doğrulamak için ve kullanıcı "simüle et", "kartım yok, dene"
dediğinde kullan. project: proje klasörü (ör. park_sensoru) ya da code. inputs ile zamanlanmış
olaylar ver (ör. {"at":1000,"pin":"2","value":0} = 1. saniyede butona bas). seconds: sanal süre (en
fazla 60).""", category="arduino", thread="loop", params={"inputs": INPUTS_SCHEMA})
async def simulate_project(project: str = "", code: str = "",
                           kind: Literal["auto", "arduino", "pi"] = "auto", board: str = "",
                           seconds: float = 5, inputs: list[dict] | None = None, show: bool = True,
                           ctx=None) -> ToolResult:
    hub = getattr(getattr(ctx, "agent", None), "media", None)
    if hub is None:
        return ToolResult.error("Simülatör hazır değil (arayüz bağlantısı yok).")
    name, diagram, file, meta = "kod", None, "", {}
    if project:
        root = _project_root(project)
        if not root.exists():
            return ToolResult.error(f"Proje bulunamadı: {project}")
        src, k = _pick(root)
        if src is None and not code:
            return ToolResult.error(f"{root} içinde .ino ya da .py dosyası yok.")
        if src is not None:
            code = src.read_text(encoding="utf-8", errors="replace")
            file = src.name
            if kind == "auto":
                kind = k
        name = root.name
        dj, pj = root / "diagram.json", root / "project.json"
        try:
            diagram = json.loads(dj.read_text(encoding="utf-8")) if dj.exists() else None
        except Exception:
            diagram = None
        try:
            meta = json.loads(pj.read_text(encoding="utf-8")) if pj.exists() else {}
        except (OSError, ValueError):
            meta = {}
        board = board or meta.get("board", "")
        if inputs is None and isinstance(meta.get("sim"), dict):   # projenin kendi denemesi (düğmeye bas, bırak…)
            inputs, seconds = meta["sim"].get("inputs"), max(float(seconds or 5), float(meta["sim"].get("seconds") or 0))
    if not code.strip():
        return ToolResult.error("Simüle edilecek kod yok (project ya da code ver).")
    if kind == "auto":
        kind = "arduino" if file.endswith(".ino") else _detect(code)
    seconds = max(0.5, min(60.0, float(seconds or 5)))
    prefer = "remote" if getattr(ctx, "source", "") == "ios" else "host"
    try:
        res = await hub.request("sim_request", 150, prefer=prefer, sim=kind, code=code,
                                board=board or "uno", name=name, seconds=seconds,
                                inputs=inputs or [], show=bool(show), diagram=diagram, file=file,
                                components=meta.get("components"), connections=meta.get("connections"))
    except RuntimeError as e:
        return ToolResult.error(f"Simülasyon çalışmadı: {e}")
    summary = (res or {}).get("summary") or "Simülasyon sonucu alınamadı."
    if show:
        summary += "\nEtkileşimli simülatör kullanıcıya açıldı."
    return ToolResult(text=summary, ok=not (res or {}).get("error_text"))
