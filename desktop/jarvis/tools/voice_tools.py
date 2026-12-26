"""Jarvis'in kendi sesini yönetmesi: Cartesia / Fish Audio (klon sesler), Microsoft, Windows."""

from __future__ import annotations

from typing import Literal

from ..agent import screen
from ..voice import control
from ..voice.engines import LABELS
from .registry import ToolResult, tool


async def apply(cfg, bus, media, agent, *, action: str, engine: str = "", voice: str = "", speed: str = "",
                where: str = "", prefer: str = "host") -> ToolResult:
    """Ses işini isteği yapanın cihazında yapar: telefondan geldiyse telefonun sesi değişir."""
    if prefer == "remote":
        if media is None or not media.ready("remote"):
            return ToolResult.error("Telefonun Jarvis ekranı şu an bağlı değil.")
        try:
            res = await media.request("voice_control", 25, prefer="remote", action=action, engine=engine, voice=voice,
                                      speed=str(speed or ""), where=where)
        except RuntimeError as e:
            return ToolResult.error(str(e))
        res = res if isinstance(res, dict) else {}
        return ToolResult(text=" ".join(str(res.get("text") or "Tamam.").split())[:900], ok=res.get("ok") is not False)
    ok, text, rows = await control.run(cfg, action, engine=engine, voice=voice, speed=speed or None, where=where)
    if ok and action != "status" and action != "list" and getattr(agent, "refresh_voice", None):
        await agent.refresh_voice()
        await bus.emit("voice_changed", voice=control.summary(cfg))
    if rows:
        from .panels import normalize
        items = [{"label": r["name"], "value": LABELS.get(r["engine"], ""),
                  "note": " · ".join(x for x in ("klon" if r["own"] else "", r["lang"], r["desc"]) if x)[:120]}
                 for r in rows[:30]]
        await bus.emit("panel_show", panel=normalize("list", "SESLER", items=items, id="sesler"), prefer="host")
    return ToolResult(text=text, ok=ok)


@tool("""Jarvis'in KENDİ SESİNİ değiştirir (konuşma sesi; bilgisayarın ses seviyesi DEĞİL). action:
status = şu anki ses ve hazır motorlar; list = kullanılabilir sesler (önce kullanıcının klonladıkları; voice
verilirse kitaplıkta arar); use = engine ve/veya voice adıyla sese geç (voice="klon" kullanıcının klon sesi);
speed = konuşma hızı (speed: 0.6-1.5, "faster", "slower", "normal"); timbre = J.A.R.V.I.S. tınısı
(voice: jarvis | oda | kapalı). engine: cartesia, fish, edge (Microsoft), sapi (Windows), model (Canlı Mod'da
modelin kendi sesi). where="live" yalnız Canlı Mod'da konuşan sesi seçer. Değişiklik hemen geçerlidir: yanıtını
yeni sesinle verirsin. Örnek: "Cartesia'daki klon sesimle konuş" → use, engine="cartesia", voice="klon".""",
      category="meta", thread="loop",
      params={"action": "yapılacak iş", "engine": "ses motoru (boş: seçili olan)",
              "voice": "ses adı, 'klon' ya da arama sözü", "speed": "hız: sayı, faster, slower, normal",
              "where": "live: yalnız Canlı Mod sesi"})
async def voice_control(action: Literal["status", "list", "use", "speed", "timbre"],
                        engine: Literal["", "cartesia", "fish", "edge", "sapi", "model"] = "",
                        voice: str = "", speed: str = "", where: Literal["", "live"] = "", ctx=None) -> ToolResult:
    agent = getattr(ctx, "agent", None)
    if getattr(ctx, "source", "") == "live" and engine in ("edge", "sapi"):
        where = "live"      # Canlı Mod'da istendi: orada da bu sesle konuşulsun
    return await apply(ctx.cfg, ctx.bus, getattr(agent, "media", None), agent, action=action, engine=engine,
                       voice=str(voice or "")[:80], speed=str(speed or "")[:12], where=where,
                       prefer=screen.who(getattr(ctx, "source", "")))
