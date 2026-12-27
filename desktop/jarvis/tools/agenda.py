"""Hatırlatma araçları: kalıcı ajanda (agent/agenda.py)."""

from __future__ import annotations

import time
import uuid
from typing import Literal, Optional

from ..agent.agenda import BRIEF, REPEATS, parse_when, table_text, when_text
from .registry import ToolResult, tool



def _agenda(ctx):
    a = getattr(getattr(ctx, "agent", None), "agenda", None)
    if a is None:
        raise RuntimeError("Ajanda hazır değil.")
    return a


@tool("""Hatırlatma ya da alarm kurar; zamanı gelince Jarvis sesle ve bildirimle söyler. Jarvis kapatılsa da kaybolmaz.
Zamanı when ile ver: "2026-12-28 09:00", "yarın 9", "18:30", "20 dakika sonra", "cuma 14:00". Kısa süreler için minutes
ya da seconds da olur. repeat: daily (her gün), weekdays (hafta içi), weekly, monthly. kind="brief": o saatte hatırlatma
yerine günlük brifing verilir ("her sabah 8'de brifing ver"). Kullanıcı bir randevu, sınav, son tarih ya da "unutmayayım"
dediği bir şey anlatırsa kurmayı kendin öner. message kısa olsun ("Diş hekimi", "Çayı kapatın").""",
      category="system", thread="loop",
      params={"message": "ne hatırlatılacak", "minutes": "kaç dakika sonra", "seconds": "kaç saniye sonra",
              "when": "ne zaman (tarih-saat ya da söz)", "repeat": "tekrar", "kind": "brief: günlük brifing"})
async def set_reminder(message: str, minutes: float = 0, seconds: float = 0, when: str = "",
                       repeat: Literal["", "daily", "weekdays", "weekly", "monthly"] = "",
                       kind: Literal["", "brief"] = "", ctx=None) -> ToolResult:
    now, rep = time.time(), repeat
    if when.strip():
        w = parse_when(when, now)
        if not w:
            return ToolResult.error(f"Zamanı anlayamadım ya da geçmişte kalmış: {when!r}. Örnek: \"2026-12-28 09:00\".")
        if w["at"] <= now:
            return ToolResult.error(f"Bu zaman geçti ({when_text(w['at'], now)}). Şu anki saate göre yeniden ver.")
        at, rep = w["at"], repeat or w["repeat"]
    else:
        delay = float(minutes or 0) * 60 + float(seconds or 0)
        if delay <= 0:
            return ToolResult.error("Ne zaman hatırlatılacağı belirtilmedi (when ya da minutes).")
        at = now + delay
    if rep and rep not in REPEATS:
        return ToolResult.error("repeat: daily, weekdays, weekly ya da monthly olmalı.")
    it = _agenda(ctx).add(message or ("Günlük brifing" if kind else ""), at, rep, BRIEF if kind == BRIEF else "")
    return ToolResult(text=f"Hatırlatma kuruldu: {when_text(it['at'], now, it['repeat'])} — {it['text']}",
                      data={"items": _agenda(ctx).items[:12]})


@tool("""Kurulu hatırlatmalar: action="list" sıradakileri zamanlarıyla verir ("bugün neyim var", "hatırlatmalarım"),
action="cancel" siler (which: adı, sıra numarası ya da "hepsi").""", category="system", thread="loop",
      params={"action": "list ya da cancel", "which": "silinecek hatırlatma: ad, numara ya da hepsi"})
async def reminders(action: Literal["list", "cancel"] = "list", which: str = "", ctx=None) -> ToolResult:
    a = _agenda(ctx)
    if action == "cancel":
        hit = a.cancel(which)
        if not hit:
            return ToolResult.error("Böyle bir hatırlatma yok." + ("\nKurulu olanlar:\n" + table_text(a.items) if a.items else ""))
        return ToolResult(text="Silindi: " + ", ".join(x["text"] for x in hit), data={"items": a.items[:12]})
    return ToolResult(text=table_text(a.items), data={"items": a.items[:12]})


async def direct(agent, text: str, ctx) -> Optional[str]:
    """"10 dakika sonra çayı kapatmamı hatırlat", "hatırlatmalarım neler", "dişçi hatırlatmasını sil": yapay zekâya
    gitmeden yapılır. Söz böyle değilse None: istek her zamanki yoldan sürer."""
    a = getattr(agent, "agenda", None)
    done = a.direct(text, address=(getattr(agent.cfg.agent, "address", "") or "").strip() or "efendim") if a else None
    if not done:
        return None
    cid = "direct-" + uuid.uuid4().hex[:8]       # ekranda hatırlatma paneli açılsın
    await agent.bus.emit("tool_start", id=cid, name=done["name"], args=done["args"], session=ctx.session)
    await agent.bus.emit("tool_end", id=cid, name=done["name"], ok=True, result=done["result"], elapsed=0,
                         has_image=False, session=ctx.session)
    return done["say"]
