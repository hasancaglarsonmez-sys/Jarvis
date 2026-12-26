"""Kamera ve sinematik reklam stüdyosu.

Kamera: arayüze (PC penceresi ya da telefon) istek gider; arayüz kamerayı açar, geri sayımla fotoğraf
çeker ve gönderir. Reklam: ürün fotoğrafı → beyin (görüntülü) reklam senaryosu yazar → seslendirme
(edge-tts varsa) → arayüz tuvalde sinematik filmi oynatıp kaydeder (WebM/MP4) → dosya PC'ye kaydedilir.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import time
import uuid
from pathlib import Path
from typing import Any, Optional

from .config import data_dir

log = logging.getLogger("jarvis.media")

SHOTS = ("push-in", "pull-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "orbit", "macro",
         "split", "hero")
FX = ("light-sweep", "particles", "flare", "grid", "glitch", "rays", "none")
TRANSITIONS = ("flash", "fade", "glitch", "cut", "whip")
MOODS = ("epic", "tech", "luxury", "energetic", "calm")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")

AD_PROMPT = """Bu fotoğraftaki ürün için {seconds} saniyelik SİNEMATİK bir reklam filmi kurgula (Apple/Nike
lansman filmi kalitesinde, kısa ve etkileyici). Stil: {style}. {product_hint}
YALNIZCA şu JSON'u döndür:
{{"product": "ürün adı", "tagline": "kısa slogan",
 "palette": ["#rrggbb ana renk", "#rrggbb vurgu", "#rrggbb koyu zemin"],
 "mood": "epic|tech|luxury|energetic|calm", "bpm": 90-140,
 "box": [x0, y0, x1, y1],
 "scenes": [{{"t": saniye, "shot": "{shots}", "fx": "{fx}",
             "headline": "BÜYÜK KISA BAŞLIK (en çok 4 kelime)", "sub": "alt yazı (isteğe bağlı)",
             "transition": "{transitions}"}}],
 "endcard": {{"title": "ürün adı", "cta": "harekete geçirici kısa cümle"}},
 "voiceover": "Türkçe seslendirme metni"}}
Kurallar: box ürünün fotoğraftaki konumu (0-1 arası oranlar). 4-6 sahne; sürelerin toplamı ≈ {body} sn
(sonra 3 sn son kart gelir). Seslendirme saniyede en çok 2.3 kelime ({words} kelimeyi geçmesin).
Ürünü fotoğrafta gördüğün gibi doğru tanımla; uydurma teknik özellik yazma. Metinler Türkçe."""


def _clamp(v: Any, lo: float, hi: float, d: float) -> float:
    try:
        return max(lo, min(hi, float(v)))
    except (TypeError, ValueError):
        return d


def _loose_json(text: str) -> dict:
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        raise ValueError("senaryo JSON'u bulunamadı")
    raw = m.group(0)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return json.loads(re.sub(r",\s*([}\]])", r"\1", raw))


def normalize_script(data: dict, seconds: float = 20, product: str = "") -> dict:
    """Beynin yazdığı senaryoyu oynatıcının her zaman çalıştırabileceği biçime getirir."""
    seconds = _clamp(seconds, 8, 60, 20)
    body = max(4.0, seconds - 3)
    pal = [c for c in (data.get("palette") or []) if isinstance(c, str) and HEX.match(c)]
    pal = (pal + ["#5ad8ff", "#ffc35a", "#03070d"])[:3]
    box = data.get("box") or [0.2, 0.15, 0.8, 0.85]
    try:
        x0, y0, x1, y1 = (_clamp(v, 0, 1, d) for v, d in zip(box, (0.2, 0.15, 0.8, 0.85)))
    except (TypeError, ValueError):
        x0, y0, x1, y1 = 0.2, 0.15, 0.8, 0.85
    if x1 - x0 < 0.08 or y1 - y0 < 0.08:
        x0, y0, x1, y1 = 0.2, 0.15, 0.8, 0.85
    name = str(data.get("product") or product or "Ürün").strip()[:40]
    scenes = []
    for s in (data.get("scenes") or [])[:8]:
        if not isinstance(s, dict):
            continue
        scenes.append({
            "t": _clamp(s.get("t"), 1.2, 8, 3.5),
            "shot": s.get("shot") if s.get("shot") in SHOTS else SHOTS[len(scenes) % len(SHOTS)],
            "fx": s.get("fx") if s.get("fx") in FX else "light-sweep",
            "headline": str(s.get("headline") or "").strip()[:48],
            "sub": str(s.get("sub") or "").strip()[:90],
            "transition": s.get("transition") if s.get("transition") in TRANSITIONS else "fade",
        })
    if not scenes:
        scenes = [{"t": body / 4, "shot": sh, "fx": fx, "headline": h, "sub": "", "transition": tr}
                  for sh, fx, h, tr in (("hero", "rays", name.upper(), "flash"),
                                        ("macro", "light-sweep", "HER AYRINTI", "fade"),
                                        ("orbit", "particles", "YENİ BİR DENEYİM", "glitch"),
                                        ("push-in", "flare", "ŞİMDİ", "flash"))]
    total = sum(s["t"] for s in scenes)
    for s in scenes:  # toplam süreyi hedefe ölçekle
        s["t"] = round(s["t"] * body / total, 2)
    end = data.get("endcard") if isinstance(data.get("endcard"), dict) else {}
    words = int(seconds * 2.3)
    vo = " ".join(str(data.get("voiceover") or "").split()[:words])
    return {
        "product": name, "tagline": str(data.get("tagline") or "").strip()[:70],
        "palette": pal, "mood": data.get("mood") if data.get("mood") in MOODS else "epic",
        "bpm": int(_clamp(data.get("bpm"), 70, 150, 110)), "box": [x0, y0, x1, y1],
        "scenes": scenes, "endcard": {"title": str(end.get("title") or name)[:40],
                                      "cta": str(end.get("cta") or "")[:60]},
        "voiceover": vo, "duration": round(sum(s["t"] for s in scenes) + 3, 2),
    }


async def synth_voice(text: str, voice: str = "tr-TR-AhmetNeural", rate: str = "+0%"
                      ) -> Optional[tuple[bytes, str]]:
    """Seslendirme (mp3). edge-tts yoksa None: film müzikle ama sessiz anlatımla üretilir."""
    if not text.strip():
        return None
    try:
        import edge_tts  # type: ignore
    except ImportError:
        return None
    try:
        com = edge_tts.Communicate(text, voice, rate=rate)
        data = bytearray()
        async for chunk in com.stream():
            if chunk.get("type") == "audio":
                data += chunk["data"]
        return (bytes(data), "audio/mpeg") if data else None
    except Exception as e:  # noqa: BLE001
        log.info("seslendirme üretilemedi: %s", e)
        return None


def ads_dir() -> Path:
    d = data_dir() / "ads"
    d.mkdir(parents=True, exist_ok=True)
    return d


def videos_dir() -> Path:
    """Kullanıcının Videolar klasörü (Windows: Videos\\Jarvis); yoksa veri klasörü."""
    home = Path.home() / "Videos"
    if home.exists():
        d = home / "Jarvis"
        try:
            d.mkdir(exist_ok=True)
            return d
        except OSError:
            pass
    return ads_dir()


class MediaHub:
    """Arayüzden kamera karesi / işlenmiş video gibi yanıt beklenen istekler."""

    def __init__(self, bus):
        self.bus = bus
        self.pending: dict[str, asyncio.Future] = {}
        self.last_photo: Optional[tuple[bytes, str, float]] = None
        self.clients = 0        # bağlı arayüzler (PC penceresi + telefonlar)
        self.local = 0          # bunlardan kaçı bu bilgisayardaki Jarvis penceresi

    def ready(self, prefer: str = "host") -> bool:
        """İsteği yapacak ekran bağlı mı? ("host": PC penceresi, "remote": telefon/tablet)"""
        return (self.clients - self.local if prefer == "remote" else self.local) > 0

    async def request(self, kind: str, timeout: float, **payload) -> Any:
        if self.clients <= 0:
            raise RuntimeError("Bunun için Jarvis arayüzü açık olmalı (PC penceresi ya da bağlı telefon).")
        rid = uuid.uuid4().hex[:10]
        fut = asyncio.get_running_loop().create_future()
        self.pending[rid] = fut
        try:
            await self.bus.emit(kind, id=rid, **payload)
            return await asyncio.wait_for(fut, timeout)
        except asyncio.TimeoutError as e:
            raise RuntimeError("Arayüz zamanında yanıt vermedi.") from e
        finally:
            self.pending.pop(rid, None)

    def resolve(self, rid: str, result: Any) -> bool:
        fut = self.pending.get(rid)
        if fut is None or fut.done():
            return False
        if isinstance(result, dict) and result.get("error"):
            fut.set_exception(RuntimeError(str(result["error"])[:300]))
        else:
            fut.set_result(result)
        return True

    async def snapshot(self, prefer: str = "host", facing: str = "environment",
                       countdown: int = 3) -> tuple[bytes, str]:
        res = await self.request("camera_request", 60, prefer=prefer, facing=facing,
                                 countdown=int(_clamp(countdown, 0, 10, 3)))
        url = str((res or {}).get("data", ""))
        m = re.match(r"data:(image/[\w+.-]+);base64,(.*)$", url, re.S)
        if not m:
            raise RuntimeError("Kameradan görüntü gelmedi.")
        photo = (base64.b64decode(m.group(2)), m.group(1))
        self.last_photo = (*photo, time.time())
        return photo

    def save_video(self, data: bytes, mime: str, name: str) -> Path:
        ext = ".mp4" if "mp4" in mime else ".webm"
        slug = re.sub(r"[^\w-]+", "-", name.lower(), flags=re.U).strip("-")[:30] or "reklam"
        path = videos_dir() / f"{slug}-{time.strftime('%Y%m%d-%H%M%S')}{ext}"
        path.write_bytes(data)
        return path
