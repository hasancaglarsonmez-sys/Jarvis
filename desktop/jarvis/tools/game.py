"""Oyun araçları: otonom oyun pilotu (game_start / game_control) ve tek seferlik oyun girdileri
(game_look / game_input). Koordinatlar oyun penceresinin çizim alanına göre 0–1000 normalizedir."""

from __future__ import annotations

from typing import Literal

from .computer import screen, timeline, win32
from .registry import ToolResult, tool

WIN = {"win32"}


def _pilot(ctx):
    return getattr(getattr(ctx, "agent", None), "game", None)


def _target_rect(window: str) -> tuple[tuple[int, int, int, int], str]:
    """Oyun penceresinin çizim alanı; pencere verilmezse etkin pencere."""
    from ..game.env import Win32GameEnv
    env = Win32GameEnv()
    w = env.find(window) if window else None
    if w is None:
        fg = win32.foreground_window()
        if fg is None:
            raise ValueError("Etkin pencere yok.")
        from ..game.pilot import WindowRef
        w = WindowRef(fg.hwnd, fg.title, fg.process, fg.pid)
    return env.rect(w), w.title


@tool("""Bir video oyununu OTONOM oynamaya başlar: oyun penceresini sürekli görür ve hedefe göre
klavye/fareyle oynar (gerçek zamanlı ve sıra tabanlı oyunlar). Arka planda çalışır; bu araç hemen
döner. goal: net hedef (ör. "Minecraft'ta 5 odun topla", "Satrançta beyazla kazan", "1. bölümü
bitir"). window: oyun penceresi başlığından bir parça (boşsa en üstteki pencere). controls:
bildiğin kontroller (ör. "WASD hareket, boşluk zıpla, sol tık vur, E envanter"). minutes: süre
sınırı. Oyun açık değilse önce open_app ile aç. Pilot çalışırken talimatları game_control ile ilet.""",
      category="game", thread="loop", platforms=WIN)
async def game_start(goal: str, window: str = "", controls: str = "", minutes: float = 0,
                     ctx=None) -> str:
    pilot = _pilot(ctx)
    if pilot is None:
        return "HATA: Oyun pilotu hazır değil."
    return await pilot.start(goal, window=window, minutes=minutes, controls=controls)


@tool("""Çalışan oyun pilotunu yönetir. action: status (durum), hint (text: pilota talimat/ipucu,
ör. "soldaki kapıya git", "daha yavaş oyna"), goal (text: yeni hedef), pause, resume, stop.""",
      category="game", thread="loop", platforms=WIN)
async def game_control(action: Literal["status", "hint", "goal", "pause", "resume",
                                       "stop"] = "status", text: str = "", ctx=None) -> str:
    pilot = _pilot(ctx)
    if pilot is None:
        return "HATA: Oyun pilotu hazır değil."
    if action == "stop":
        return await pilot.stop("kullanıcı istedi")
    if action == "pause":
        return pilot.pause(True, "kullanıcı istedi")
    if action == "resume":
        return pilot.pause(False)
    if action == "hint":
        return pilot.hint(text)
    if action == "goal":
        if not pilot.active:
            return "Pilot çalışmıyor; game_start ile başlat."
        return await pilot.start(text)
    s = pilot.status()
    if not s["active"]:
        return "Oyun pilotu çalışmıyor." + (f" Son bitiş: {s['end_reason']}." if s["end_reason"]
                                            else "")
    return (f"Oynuyor: \"{s['window']}\" · hedef: {s['goal']} · adım {s['step']} · "
            f"{'DURAKLATILDI (' + s['pause_reason'] + ')' if s['paused'] else 'aktif'} · "
            f"son gözlem: {s['observe']} · düşünce: {s['thought']} · "
            f"karar süresi {s['latency_ms']} ms · kalan {s['remaining']} sn")


@tool("""Oyun penceresinin görüntüsünü alır (yalnızca çizim alanı). grid=True ise 0–1000
koordinat ızgarası çizer; game_input'taki x,y değerleri bu ızgaraya göredir.""",
      category="game", thread="computer", platforms=WIN)
def game_look(window: str = "", grid: bool = True, width: int = 1024) -> ToolResult:
    from ..game.pilot import draw_norm_grid
    rect, title = _target_rect(window)
    l, t, r, b = rect
    img = screen.capture(region=(l, t, r - l, b - t), max_width=max(320, min(width, 1600))).image
    if grid:
        img = draw_norm_grid(img)
    return ToolResult(text=f"\"{title}\" çizim alanı {r - l}x{b - t} (koordinatlar 0–1000).",
                      images=[screen.encode(img, 70)])


@tool("""Oyuna ZAMANLI klavye/fare girdisi gönderir (tek seferlik hamleler; sürekli oynamak için
game_start). steps: adımlar listesi. Her adım öncekinin bitişinde başlar; "at": saniye verirsen
dizinin başından itibaren o anda (PARALEL) başlar.
Adımlar: {"key":"space"} · {"key":"w","hold":1.5} · {"key":"e","times":3} · {"key":"ctrl+s"} ·
{"down":"shift"} / {"up":"shift"} (kalıcı) · {"mouse":[dx,dy],"duration":0.3} (göreli: kamera) ·
{"move_to":[x,y]} · {"click":"left","x":500,"y":400,"hold":0.5} · {"button_down":"left"} ·
{"button_up":"left"} · {"drag":[[x1,y1],[x2,y2]]} · {"scroll":-3} · {"type":"metin"} ·
{"wait":0.4}. x,y: oyun penceresi çizim alanında 0–1000 normalize.
Örnek, koşarak zıpla: [{"key":"d","hold":1.0},{"key":"space","at":0.3}]""",
      category="game", thread="computer", platforms=WIN,
      params={"steps": {"type": "array", "items": {"type": "object"},
                        "description": "Zamanlı girdi adımları"}})
def game_input(steps: list[dict], window: str = "", focus: bool = True,
               observe: bool = True) -> ToolResult:
    from ..game.env import Win32GameEnv
    from ..game.pilot import norm_mapper
    env = Win32GameEnv()
    w = env.find(window) if window else None
    if w is not None and focus:
        env.focus(w)
    rect, title = (env.rect(w), w.title) if w is not None else _target_rect("")
    win32.precise_timer(True)
    try:
        tl = timeline.compile_steps(steps, norm_mapper(rect))
        res = timeline.run(tl, timeline.Win32Device())
    finally:
        win32.precise_timer(False)
    held = win32.held_keys() + win32.held_buttons()
    text = (f"\"{title}\": {res['events']} olay, {res['elapsed']} sn · " +
            (", ".join(tl.summary[:12]) or "eylem yok"))
    if tl.warnings:
        text += "\nUYARI: " + "; ".join(tl.warnings[:5])
    if held:
        text += "\nHâlâ basılı: " + ", ".join(held) + " (bırakmak için {\"up\":…} veya keyboard release_all)"
    images = []
    if observe:
        l, t, r, b = rect
        img = screen.capture(region=(l, t, r - l, b - t), max_width=1024).image
        images.append(screen.encode(img, 65))
    return ToolResult(text=text, images=images)
