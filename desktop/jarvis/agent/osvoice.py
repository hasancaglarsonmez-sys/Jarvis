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

    return {
        "norm": [(re.compile(p), _to(r)) for p, r in d["norm"]],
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
    """Cümle bir ekran komutuysa {"action", "target", "mode", "n", "say"}; değilse None.

    has: {"project": ad → bool, "part": ad → bool}; koşullu kurallar yalnız karşılığı varsa eşleşir."""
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
        for k in ("target", "mode", "n"):
            if k in rule["do"]:
                out[k] = fill(rule["do"][k])
        if "n" in out:
            out["n"] = int(out["n"] or 0)
        need = rule.get("need")
        if need and not (has or {}).get(need, lambda _: False)(out.get("target", "")):
            continue
        return out
    return None
