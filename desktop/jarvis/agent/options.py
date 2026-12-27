"""Jarvis'in kendi ayarları sesle/yazıyla: "bana patron de", "mizahı artır", "mikrofonu hassas yap"…

Ayarlar tek tabloda durur (ui/static/js/options.json); telefon aynı tabloyu js/options.js ile okur. Anahtarlar,
uzaktan erişim ve güvenlik ayarları bilerek yoktur: onlar yalnız Ayarlar ekranından, elle değişir."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Optional

DATA = json.loads((Path(__file__).parent.parent / "ui" / "static" / "js" / "options.json").read_text(encoding="utf-8"))
TABLE: dict[str, dict] = DATA["options"]
KEYS = tuple(TABLE)
LOCKED_TEXT = ("Bu ayarı sesle değiştirmem: API anahtarları, şifreler, uzaktan erişim ve güvenlik ayarları yalnız "
               "Ayarlar ekranından, elinizle değişir.")


class OptionError(ValueError):
    """Kullanıcıya söylenecek sebep."""


def fold(s: Any) -> str:
    t = str(s if s is not None else "").replace("İ", "i").replace("I", "ı").lower()
    return re.sub(r"[^a-z0-9]+", " ", t.translate(str.maketrans("ıışğüöçâî", "iisguocai"))).strip()


def find(key: str) -> str:
    """Ayar adı: "wit", "mizah", "mikrofon hassasiyeti" → tablodaki anahtar. Bulunamazsa ""."""
    k = str(key or "").strip()
    if k in TABLE:
        return k
    want = fold(k)
    if not want:
        return ""
    if any(w in want for w in DATA["locked"]):
        raise OptionError(LOCKED_TEXT)
    for i, o in TABLE.items():
        if want in (fold(i), fold(o["label"])):
            return i
    words = [w for w in want.split() if len(w) > 2]
    rows = [(sum(any(x.startswith(w[:5]) for x in (fold(o["label"]) + " " + fold(i)).split()) for w in words), i)
            for i, o in TABLE.items()]
    best = max(rows, default=(0, ""))
    return best[1] if words and best[0] >= max(1, len(words) - 1) and [r[0] for r in rows].count(best[0]) == 1 else ""


def parse(key: str, value: Any) -> Any:
    """Söylenen değer → ayarın değeri ("açık" → True, "yüksek" → "high", "esp32" → FQBN)."""
    o, raw = TABLE[key], str(value if value is not None else "").strip()
    if o["type"] == "text":
        return raw[:o["max"]] or o.get("empty", "")
    want = fold(raw)
    if o["type"] == "bool":
        if want in DATA["on"]:
            return True
        if want in DATA["off"]:
            return False
        raise OptionError(f"{o['label']} için “açık” ya da “kapalı” deyin.")
    if o["type"] == "number":
        m = re.search(r"-?\d+(?:[.,]\d+)?", raw)
        x = float(m.group().replace(",", ".")) if m else 0.0 if want in DATA["off"] else None
        if x is None:
            raise OptionError(f"{o['label']} için bir sayı söyleyin ({o['min']}–{o['max']}).")
        x = max(o["min"], min(o["max"], x))
        return int(x) if o.get("whole") or x == int(x) else x
    vals = o["values"]
    hit = next((v for v in vals if raw == v), None) or next((v for v, t in vals.items() if want in (fold(v), fold(t))), None)
    if hit is None and want:
        near = [v for v, t in vals.items() if any(w.startswith(want[:4]) for w in (fold(v) + " " + fold(t)).split())]
        hit = min(near, key=lambda v: len(vals[v])) if near else None
    if hit is None:
        raise OptionError(f"{o['label']} şunlardan biri olabilir: " + ", ".join(vals.values()) + ".")
    return hit


def show(key: str, value: Any) -> str:
    o = TABLE[key]
    if o["type"] == "bool":
        return "açık" if value else "kapalı"
    if o["type"] == "choice":
        return o["values"].get(value, str(value or "seçilmedi"))
    if o["type"] == "number":
        n = f"{value:g}".replace(".", ",") if isinstance(value, (int, float)) else str(value)
        return "%" + n if o.get("unit") == "%" else n + (" " + o["unit"] if o.get("unit") else "")
    return f"“{value}”" if value else "boş"


def get(cfg, key: str) -> Any:
    path = TABLE[key]["pc"]
    if key == "brain":
        return next((n for n in cfg.llm.order if (p := cfg.provider(n)) and p.enabled), cfg.llm.order[0])
    sec, name = path.split(".")
    return getattr(getattr(cfg, sec), name)


def put(cfg, key: str, value: Any) -> None:
    """Değeri ayara yazar (dosyaya çağıran kaydeder)."""
    if key == "brain":
        p = cfg.provider(value)
        if p is None:
            raise OptionError(f"“{TABLE[key]['values'].get(value, value)}” bu bilgisayarda tanımlı değil.")
        if p.type == "openai" and not cfg.effective_key(p) and "localhost" not in p.base_url:
            raise OptionError(f"{TABLE[key]['values'][value]} için önce Ayarlar ekranından API anahtarını girin.")
        if p.type == "gemini" and not cfg.effective_key(p):
            raise OptionError("Gemini için önce Ayarlar ekranından API anahtarını girin.")
        p.enabled = True
        cfg.llm.order = [value] + [n for n in cfg.llm.order if n != value]
        return
    sec, name = TABLE[key]["pc"].split(".")
    setattr(getattr(cfg, sec), name, value)


def on_pc(key: str) -> bool:
    return "pc" in TABLE[key]


def guide() -> str:
    """Araç tanımı için kısa liste: hangi ayar hangi değerleri alır."""
    out = []
    for i, o in TABLE.items():
        kind = ("|".join(o["values"]) if o["type"] == "choice" and i != "board" else "Arduino Uno, ESP32, Pico…" if i == "board"
                else "açık|kapalı" if o["type"] == "bool" else f"{o['min']}-{o['max']}" if o["type"] == "number" else "metin")
        out.append(f"{i} ({o['label']}: {kind})")
    return "; ".join(out)


def listing(values: dict[str, Any]) -> str:
    return "\n".join(f"{TABLE[k]['label']}: {show(k, v)}" for k, v in values.items())


def match_locked(text: str) -> Optional[str]:
    try:
        find(text)
    except OptionError as e:
        return str(e)
    return None
