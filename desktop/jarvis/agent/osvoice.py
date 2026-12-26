"""Sesli/yazılı ekran komutları: "projeyi parçalarına ayır", "render al", "sonraki proje", "paneli sağa al"…

Kurallar arayüzle ortaktır (ui/static/js/voice-rules.json); böylece PC'de sohbet kutusu, "Hey Jarvis"
ve telefon aynı cümleleri anlar. Eşleşme yoksa None döner ve istek yapay zekâya gider.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Callable, Optional

RULES_FILE = Path(__file__).resolve().parent.parent / "ui" / "static" / "js" / "voice-rules.json"


def _to(repl: str) -> str:
    """JS yerine koyma biçimi ($1) → Python (\\g<1>)."""
    return re.sub(r"\$(\d)", r"\\g<\1>", repl)


@lru_cache(maxsize=1)
def _data() -> dict:
    d = json.loads(RULES_FILE.read_text(encoding="utf-8"))
    names = "|".join(p for p, _ in d["windows"])

    def expand(s: str) -> str:
        for _ in range(3):
            s = re.sub(r"\{([A-Z0-9]+)\}", lambda m: f"(?P<win>{names})" if m.group(1) == "W"
                       else d["vars"].get(m.group(1), m.group(0)), s)
        return s

    a = d["answer"]
    word = {k: re.compile(rf"(?:^| )(?:{a[k]})(?= |$)") for k in ("no", "yes", "weak")}
    return {
        "answer": {**word, "no0": re.compile(rf"(?:{a['no']})(?= |$)"),
                   "yes0": re.compile(rf"(?:{a['yes']})(?= |$)"),
                   "soft": re.compile(rf"(?:^| )(?:{a['weak']}|{a['fill']})(?= |$)")},
        "ask": d["ask"],
        "norm": [(re.compile(expand(p)), _to(r)) for p, r in d["norm"]],
        "windows": [(re.compile(p), i) for p, i in d["windows"]],
        "rules": [{**r, "rx": re.compile(expand(r["re"]))} for r in d["rules"]],
    }


def lower_tr(s: str) -> str:
    return s.replace("İ", "i").replace("I", "ı").lower().replace("i̇", "i")


def normalize(text: str) -> str:
    s = lower_tr(text or "")
    for rx, to in _data()["norm"]:
        s = rx.sub(to, s)
    return s


def parse(text: str, has: Optional[dict[str, Callable[[str], bool]]] = None) -> Optional[dict]:
    """Cümle bir ekran komutuysa {"action", "target", "mode", "n", "color", "say"}; değilse None.

    has: {"project": ad → bool, "part": ad → bool, "stage": … → bool}; koşullu kurallar yalnız karşılığı varsa eşleşir."""
    s = normalize(text)
    if not s or len(s) > 90 or re.search(r" (?:ve|sonra) ", s):
        return None
    d = _data()
    for rule in d["rules"]:
        m = rule["rx"].fullmatch(s)
        if not m:
            continue
        spoken = m.groupdict().get("win") or ""
        win = next((i for p, i in d["windows"] if spoken and p.fullmatch(spoken)), spoken)
        gi = m.re.groupindex.get("win")
        groups = [g for i, g in enumerate(m.groups(), 1) if g is not None and i != gi]

        def fill(v) -> str:
            v = str(v or "").replace("$w", win)
            return re.sub(r"\$(\d)", lambda k: groups[int(k.group(1)) - 1]
                          if int(k.group(1)) <= len(groups) else "", v).strip()

        out: dict = {"action": rule["do"]["action"], "say": fill(rule.get("say"))}
        for k in ("target", "mode", "n", "color"):
            if k in rule["do"]:
                out[k] = fill(rule["do"][k])
        if "n" in out:
            out["n"] = int(out["n"] or 0)
        need = rule.get("need")
        if need and not (has or {}).get(need, lambda _: False)(out.get("target", "")):
            continue
        return out
    return None


def confirm_answer(text: str) -> Optional[bool]:
    """Onay bekleyen işlem için söylenen söz: True (evet), False (hayır), None (yanıt değil).

    Yalnız açık yanıtlar sayılır: "bana bir panel yap" ya da "yapma" yanlışlıkla onay olmaz."""
    a = _data()["answer"]
    s = " ".join(re.sub(r"[^\w\s]|_", " ", lower_tr(text or "")).split())
    if not s:
        return None
    short = s.count(" ") < 6
    if a["no"].search(s):
        return False if short or a["no0"].match(s) else None
    if a["yes"].search(s) and (short or a["yes0"].match(s)):
        return True
    return True if a["weak"].search(s) and not a["soft"].sub("", s).strip() else None


def _args(detail: str) -> dict:
    try:
        d = json.loads(detail) if detail.startswith("{") else {}
    except json.JSONDecodeError:
        d = {}
    return d if isinstance(d, dict) else {}


def _cut(s: str, n: int = 90) -> str:
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0]


def confirm_question(title: str, detail: str = "") -> str:
    """Onay penceresinin sesli karşılığı: "Onayınız gerekiyor: eski.txt silinecek. Devam edeyim mi?"

    Soru metninde "evet", "hayır", "onayla" geçmez: hoparlörden dönen ses yanıt sanılmasın."""
    title, detail = " ".join(str(title or "").split()), str(detail or "").strip()
    m = re.match(r"([a-z0-9_]+): (.+)$", title)    # araç onayı: "delete_path: Bu işlem onay gerektiriyor."
    if m:
        name, why, a = m.group(1), m.group(2), _args(detail)
        x = next((str(a[k]) for k in ("path", "source", "command", "name") if str(a.get(k) or "").strip()), "")
        if name in ("delete_path", "delete_file", "write_file", "edit_file", "move_path"):
            x = re.split(r"[\\/]", x.rstrip("\\/"))[-1]
        ask = _data()["ask"]   # onay isteyen araçların söylenişi ({x}: dosya, program, komut…)
        what = (ask.get(f"{name}.{a.get('action')}") or ask.get(name) or "").replace("{x}", _cut(x, 70) or "dosya")
        if not what and "?" in why:
            return re.sub(r"\s*[—–]\s*", ", ", why)
        return f"Onayınız gerekiyor: {what or why.rstrip('.')}. Devam edeyim mi?"
    m = re.match(r"([^—–]+\?)\s*[—–]\s*(.+)$", title)   # "Kurayım mı? — Pomodoro sayacı"
    if m:
        return f"{_cut(m.group(2))}. {m.group(1).strip()}"
    line = "" if detail.startswith(("{", "[")) else _cut(re.split(r"(?<=[.!?])\s|\n", detail)[0], 120)
    line = line and line.rstrip(".") + "."
    if title.endswith("?"):
        return f"{line} {title}".strip()
    return f"Onayınız gerekiyor: {title.rstrip('.')}. {line} Devam edeyim mi?".replace("  ", " ")
