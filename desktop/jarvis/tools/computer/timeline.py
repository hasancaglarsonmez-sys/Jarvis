"""Zamanlı girdi dizileri: oyunlar için paralel/ardışık tuş basma, basılı tutma, fare.

Bir dizi "adım"dan oluşur. Her adım ya bir öncekinin bitişinde başlar ya da "at" (saniye) ile
dizinin başından itibaren belirli bir anda başlar (paralel eylemler). Örnek — sağa koşarken zıpla:

    [{"key": "d", "hold": 1.0}, {"key": "space", "at": 0.3}]

Adım türleri:
    {"key": "space"}                    tek basış (kombinasyon da olur: "ctrl+s", "shift+w")
    {"key": "w", "hold": 1.2}           basılı tut
    {"key": "e", "times": 3, "gap": .1} tekrar
    {"down": "shift"} / {"up": "shift"} kalıcı bas / bırak (dizi bitince de basılı kalır)
    {"mouse": [dx, dy], "duration": .3} göreli fare (kamera döndürme)
    {"move_to": [x, y]}                 imleci konuma götür
    {"click": "left", "x": .., "y": ..} tıkla (x,y yoksa imlecin olduğu yerde); "hold", "times"
    {"button_down": "left"} / {"button_up": "left"}
    {"drag": [[x1, y1], [x2, y2]], "duration": .4}
    {"scroll": -3}                      tekerlek (+ yukarı, - aşağı)
    {"type": "metin"}                   metin yaz
    {"wait": 0.5}                       bekle

Koordinatlar to_screen(x, y) ile ekran pikseline çevrilir (oyun modunda 0–1000 normalize).
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Optional, Protocol

from . import win32

MAX_DURATION = 20.0
MAX_EVENTS = 4000
MAX_STEPS = 60


class Device(Protocol):
    def key(self, key: win32.Key, down: bool) -> None: ...
    def rel(self, dx: int, dy: int) -> None: ...
    def abs(self, x: int, y: int) -> None: ...
    def button(self, name: str, down: bool) -> None: ...
    def wheel(self, amount: int) -> None: ...
    def text(self, s: str) -> None: ...


class Win32Device:
    def key(self, key, down):
        win32.key_event(key, down)

    def rel(self, dx, dy):
        win32.move_rel(dx, dy)

    def abs(self, x, y):
        win32.move(x, y)

    def button(self, name, down):
        win32.mouse_button(name, down)

    def wheel(self, amount):
        win32.scroll(amount)

    def text(self, s):
        win32.type_text(s)


@dataclass(order=True)
class Ev:
    t: float
    seq: int
    kind: str = field(compare=False)          # key | rel | abs | button | wheel | text
    a: Any = field(compare=False, default=None)
    b: Any = field(compare=False, default=None)
    persistent: bool = field(compare=False, default=False)


@dataclass
class Timeline:
    events: list[Ev] = field(default_factory=list)
    duration: float = 0.0
    warnings: list[str] = field(default_factory=list)
    summary: list[str] = field(default_factory=list)


def _num(v, default: float, lo: float, hi: float) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return default
    if x != x:  # NaN
        return default
    return max(lo, min(hi, x))


def _pair(v) -> Optional[tuple[float, float]]:
    if isinstance(v, dict):
        v = (v.get("x", v.get("dx")), v.get("y", v.get("dy")))
    if isinstance(v, (list, tuple)) and len(v) >= 2:
        try:
            return float(v[0]), float(v[1])
        except (TypeError, ValueError):
            return None
    return None


def _keys_of(v) -> list[win32.Key]:
    if isinstance(v, (list, tuple)):
        v = "+".join(str(x) for x in v)
    return win32.parse_keys(str(v))


def compile_steps(steps: list[dict], to_screen: Callable[[float, float], tuple[int, int]] | None
                  = None) -> Timeline:
    tl = Timeline()
    seq = 0
    cursor = 0.0
    mapper = to_screen or (lambda x, y: (int(x), int(y)))

    def add(t, kind, a=None, b=None, persistent=False):
        nonlocal seq
        if t > MAX_DURATION:
            return
        seq += 1
        tl.events.append(Ev(round(t, 4), seq, kind, a, b, persistent))

    def point(step) -> Optional[tuple[int, int]]:
        if step.get("x") is not None and step.get("y") is not None:
            p = (step["x"], step["y"])
        else:
            p = _pair(step.get("at_xy") or step.get("pos"))
        if p is None:
            return None
        try:
            return mapper(float(p[0]), float(p[1]))
        except (TypeError, ValueError):
            return None

    for i, step in enumerate((steps or [])[:MAX_STEPS]):
        if not isinstance(step, dict):
            tl.warnings.append(f"{i + 1}. adım geçersiz (nesne olmalı)")
            continue
        start = _num(step["at"], cursor, 0, MAX_DURATION) if step.get("at") is not None \
            else cursor
        end = start
        try:
            if step.get("key") is not None or step.get("keys") is not None or \
                    step.get("press") is not None:
                keys = _keys_of(step.get("key") or step.get("keys") or step.get("press"))
                hold = _num(step.get("hold"), 0.05, 0.01, 15)
                times = int(_num(step.get("times"), 1, 1, 50))
                gap = _num(step.get("gap"), 0.06, 0.0, 5)
                t = start
                for _ in range(times):
                    for k in keys:
                        add(t, "key", k, True)
                    for k in reversed(keys):
                        add(t + hold, "key", k, False)
                    t += hold + gap
                end = t - gap
                name = "+".join(k.name for k in keys)
                tl.summary.append(f"{name}" + (f" {hold:.1f}s" if hold > 0.2 else "") +
                                  (f" ×{times}" if times > 1 else ""))
            elif step.get("down") is not None:
                for k in _keys_of(step["down"]):
                    add(start, "key", k, True, persistent=True)
                end = start + 0.01
                tl.summary.append(f"bas↓ {step['down']}")
            elif step.get("up") is not None:
                for k in reversed(_keys_of(step["up"])):
                    add(start, "key", k, False, persistent=True)
                end = start + 0.01
                tl.summary.append(f"bırak↑ {step['up']}")
            elif step.get("mouse") is not None or step.get("look") is not None:
                d = _pair(step.get("mouse") if step.get("mouse") is not None else step["look"])
                if d is None:
                    raise ValueError("mouse için [dx, dy] gerekli")
                dx = int(_num(d[0], 0, -20000, 20000))
                dy = int(_num(d[1], 0, -20000, 20000))
                dur = _num(step.get("duration"), 0.12, 0.0, 5)
                n = max(1, min(int(dur * 125), 600))
                sx = sy = 0
                for j in range(1, n + 1):
                    tx, ty = round(dx * j / n), round(dy * j / n)
                    if tx != sx or ty != sy:
                        add(start + dur * j / n if n > 1 else start, "rel", tx - sx, ty - sy)
                        sx, sy = tx, ty
                end = start + dur
                tl.summary.append(f"fare {dx:+d},{dy:+d}")
            elif step.get("move_to") is not None:
                p = _pair(step["move_to"])
                if p is None:
                    raise ValueError("move_to için [x, y] gerekli")
                add(start, "abs", *mapper(p[0], p[1]))
                end = start + 0.02
                tl.summary.append("imleç→")
            elif step.get("click") is not None:
                btn = win32.button_name(step["click"])
                p = point(step)
                t = start
                if p:
                    add(t, "abs", *p)
                    t += 0.03
                hold = _num(step.get("hold"), 0.04, 0.01, 15)
                times = int(_num(step.get("times"), 1, 1, 10))
                for _ in range(times):
                    add(t, "button", btn, True)
                    add(t + hold, "button", btn, False)
                    t += hold + 0.06
                end = t - 0.06
                tl.summary.append(f"tık {btn}" + (" ×2" if times == 2 else "") +
                                  (f" {hold:.1f}s" if hold > 0.2 else ""))
            elif step.get("button_down") is not None:
                p = point(step)
                if p:
                    add(start, "abs", *p)
                add(start + (0.03 if p else 0), "button", win32.button_name(step["button_down"]),
                    True, persistent=True)
                end = start + 0.04
                tl.summary.append(f"düğme↓ {step['button_down']}")
            elif step.get("button_up") is not None:
                add(start, "button", win32.button_name(step["button_up"]), False,
                    persistent=True)
                end = start + 0.01
                tl.summary.append(f"düğme↑ {step['button_up']}")
            elif step.get("drag") is not None:
                pts = step["drag"]
                a, b = (_pair(pts[0]), _pair(pts[1])) if isinstance(pts, (list, tuple)) and \
                    len(pts) >= 2 else (None, None)
                if not a or not b:
                    raise ValueError("drag için [[x1,y1],[x2,y2]] gerekli")
                (x1, y1), (x2, y2) = mapper(*a), mapper(*b)
                dur = _num(step.get("duration"), 0.35, 0.05, 5)
                btn = win32.button_name(step.get("button") or "left")
                add(start, "abs", x1, y1)
                add(start + 0.04, "button", btn, True)
                n = max(6, int(dur * 60))
                for j in range(1, n + 1):
                    add(start + 0.05 + dur * j / n, "abs", int(x1 + (x2 - x1) * j / n),
                        int(y1 + (y2 - y1) * j / n))
                add(start + 0.08 + dur, "button", btn, False)
                end = start + 0.1 + dur
                tl.summary.append("sürükle")
            elif step.get("scroll") is not None:
                amount = int(_num(step["scroll"], 0, -30, 30))
                p = point(step)
                t = start
                if p:
                    add(t, "abs", *p)
                    t += 0.03
                for _ in range(abs(amount)):
                    add(t, "wheel", 1 if amount > 0 else -1)
                    t += 0.015
                end = t
                tl.summary.append(f"kaydır {amount:+d}")
            elif step.get("type") is not None:
                text = str(step["type"])[:500]
                add(start, "text", text)
                end = start + 0.01 * len(text) + 0.02
                tl.summary.append(f"yaz '{text[:20]}'")
            elif "wait" in step:
                end = start + _num(step["wait"], 0.3, 0, 10)
                tl.summary.append(f"bekle {end - start:.1f}s")
            else:
                tl.warnings.append(f"{i + 1}. adım tanınmadı: {list(step)[:4]}")
                continue
        except ValueError as e:
            tl.warnings.append(f"{i + 1}. adım: {e}")
            continue
        if step.get("at") is None:
            cursor = end
        tl.duration = max(tl.duration, end)
        if len(tl.events) > MAX_EVENTS:
            tl.warnings.append("Çok fazla olay; dizi kırpıldı.")
            tl.events = tl.events[:MAX_EVENTS]
            break
    tl.events.sort()
    tl.duration = min(tl.duration, MAX_DURATION)
    return tl


def _wait(deadline: float, abort: Optional[threading.Event]) -> bool:
    """deadline'a kadar bekler; abort gelirse False."""
    while True:
        left = deadline - time.perf_counter()
        if abort is not None and abort.is_set():
            return False
        if left <= 0:
            return True
        time.sleep(min(left, 0.01) if left > 0.003 else 0)


def run(tl: Timeline, device: Device | None = None,
        abort: Optional[threading.Event] = None) -> dict:
    """Diziyi gerçek zamanda uygular. Geçici basılan tuş/düğmeler dizi bitince (veya iptalde)
    mutlaka bırakılır; 'down'/'button_down' ile kalıcı basılanlar bırakılmaz."""
    device = device or Win32Device()
    temp_keys: dict[tuple, win32.Key] = {}
    temp_buttons: set[str] = set()
    done = 0
    t0 = time.perf_counter()
    aborted = False
    try:
        for ev in tl.events:
            if not _wait(t0 + ev.t, abort):
                aborted = True
                break
            if ev.kind == "key":
                device.key(ev.a, ev.b)
                if not ev.persistent:
                    if ev.b:
                        temp_keys[ev.a.ident] = ev.a
                    else:
                        temp_keys.pop(ev.a.ident, None)
            elif ev.kind == "button":
                device.button(ev.a, ev.b)
                if not ev.persistent:
                    (temp_buttons.add if ev.b else temp_buttons.discard)(ev.a)
            elif ev.kind == "rel":
                device.rel(ev.a, ev.b)
            elif ev.kind == "abs":
                device.abs(ev.a, ev.b)
            elif ev.kind == "wheel":
                device.wheel(ev.a)
            elif ev.kind == "text":
                device.text(ev.a)
            done += 1
        if not aborted:
            _wait(t0 + tl.duration, abort)
    finally:
        for k in reversed(list(temp_keys.values())):
            try:
                device.key(k, False)
            except Exception:
                pass
        for b in temp_buttons:
            try:
                device.button(b, False)
            except Exception:
                pass
    return {"events": done, "total": len(tl.events), "aborted": aborted,
            "elapsed": round(time.perf_counter() - t0, 3)}
