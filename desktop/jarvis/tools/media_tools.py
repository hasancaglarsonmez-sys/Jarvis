"""Kamera ve sinematik reklam araçları."""

from __future__ import annotations

import base64
import time
from typing import Literal

from ..llm.types import ImagePart, Message
from .registry import ToolResult, tool

LIVE_FRAME_S = 3.0      # Canlı Mod'un açık kamerasından gelen kare bu kadar tazeyse yeniden çekilmez


def _hub(ctx):
    return getattr(getattr(ctx, "agent", None), "media", None)


def _prefer(ctx) -> str:
    return "remote" if getattr(ctx, "source", "") == "ios" else "host"


@tool("""Kamerayı açıp fotoğraf çeker ve görüntüyü sana verir (PC'nin web kamerası ya da kullanıcının telefonu:
isteği kim yaptıysa onun kamerası). "Kameraya bak", "elimde ne var", "bunu gör" gibi isteklerde kullan.
facing: telefonda "environment" (arka) ya da "user" (ön/selfie). countdown: çekimden önce geri sayım (sn).""",
      category="media", thread="loop")
async def camera_snapshot(facing: Literal["environment", "user"] = "environment", countdown: int = 3,
                          ctx=None) -> ToolResult:
    hub = _hub(ctx)
    if hub is None:
        return ToolResult.error("Kamera modülü hazır değil.")
    live = getattr(hub, "live_frame", None)
    if live and time.time() - live[1] < LIVE_FRAME_S and _prefer(ctx) == "host":
        # Canlı Mod'da kamera zaten açık: geri sayımla ikinci kez açma, o anki görüntüye bak
        hub.last_photo = (live[0], "image/jpeg", time.time())
        return ToolResult(text="Açık olan kameradan o anki görüntü (aşağıda). Gördüğünü kısaca anlat.",
                          images=[ImagePart(live[0], "image/jpeg")])
    try:
        data, mime = await hub.snapshot(_prefer(ctx), facing, countdown)
    except RuntimeError as e:
        return ToolResult.error(str(e))
    return ToolResult(text="Kamera fotoğrafı çekildi (aşağıda). Gördüğünü kısaca anlat.",
                      images=[ImagePart(data, mime)])


@tool("""SİNEMATİK REKLAM FİLMİ üretir: kameradan ürün fotoğrafı çeker (ya da son çekileni kullanır), ürünü
analiz edip senaryo yazar, seslendirir, ışık/kamera hareketi/yazı efektleriyle filmi oluşturur ve video dosyası
olarak kaydeder (yaklaşık 1 dakikada). "Bunun reklamını yap", "bu ürün için tanıtım videosu" gibi isteklerde
kullan. Kullanıcıdan önce ürünü kameraya göstermesini iste (geri sayım var). product: ürün adı biliniyorsa.
style: ör. "sinematik, premium", "enerjik spor", "lüks", "teknoloji lansmanı". seconds: 10-45.
aspect: "16:9" (YouTube/yatay), "9:16" (Reels/TikTok/Shorts dikey) ya da "1:1" (gönderi).
new_photo: true ise yeni fotoğraf çeker (varsayılan: son 10 dakikadaki fotoğraf varsa onu kullanır).""",
      category="media", thread="loop")
async def ad_create(product: str = "", style: str = "sinematik, premium", seconds: int = 20,
                    aspect: Literal["16:9", "9:16", "1:1"] = "16:9", new_photo: bool = False,
                    voiceover: bool = True, ctx=None) -> ToolResult:
    from ..media import AD_PROMPT, FX, SHOTS, TRANSITIONS, _loose_json, normalize_script, synth_voice
    hub = _hub(ctx)
    if hub is None:
        return ToolResult.error("Reklam stüdyosu hazır değil.")
    seconds = max(10, min(45, int(seconds or 20)))
    try:
        if new_photo or not hub.last_photo or time.time() - hub.last_photo[2] > 600:
            await ctx.bus.emit("assistant_message", session=ctx.session, final=False,
                               text="Ürünü kameraya gösterin efendim…")
            data, mime = await hub.snapshot(_prefer(ctx), "environment", 3)
        else:
            data, mime, _ = hub.last_photo
        prompt = AD_PROMPT.format(seconds=seconds, style=style, body=seconds - 3,
                                  words=int(seconds * 2.3), shots="|".join(SHOTS), fx="|".join(FX),
                                  transitions="|".join(TRANSITIONS),
                                  product_hint=f"Ürün: {product}." if product else "")
        resp = await ctx.agent.router.chat([Message.user(prompt, images=[ImagePart(data, mime)])],
                                           tier="smart", max_tokens=3000)
        script = normalize_script(_loose_json(resp.text), seconds, product)
        voice = await synth_voice(script["voiceover"], ctx.cfg.voice.tts_voice) if voiceover else None
        res = await hub.request(
            "ad_render", script["duration"] + 120, prefer=_prefer(ctx), script=script, aspect=aspect,
            image=f"data:{mime};base64,{base64.b64encode(data).decode()}",
            voice=f"data:{voice[1]};base64,{base64.b64encode(voice[0]).decode()}" if voice else None)
        path = hub.save_video(res["data"], res.get("mime", "video/webm"), script["product"])
    except (RuntimeError, ValueError, KeyError) as e:
        return ToolResult.error(f"Reklam üretilemedi: {e}")
    await ctx.bus.emit("ad_saved", path=str(path), product=script["product"])
    scenes = " → ".join(s["headline"] for s in script["scenes"] if s["headline"])
    return ToolResult(text=f"Reklam hazır ve kaydedildi: {path} ({script['duration']:.0f} sn, "
                           f"{'seslendirmeli' if voice else 'seslendirmesiz'}). Ürün: {script['product']} — "
                           f"'{script['tagline']}'. Sahneler: {scenes}. Kullanıcıya kısaca söyle.")
