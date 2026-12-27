"""Kamera + sinematik reklam: senaryo normalleştirme, arayüzle istek/yanıt, araç akışı."""
import asyncio
import base64
import json
import time
from types import SimpleNamespace

import pytest

from jarvis.tools import load_all
from jarvis.agent.events import EventBus
from jarvis.config import Config
from jarvis.llm.types import LLMResponse
from jarvis.media import MediaHub, normalize_script
registry = load_all()

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0fakejpeg").decode()


def test_normalize_script_repairs_garbage():
    s = normalize_script({"palette": ["red", "#112233"], "box": [0.5, 0.5, 0.51, 0.52],
                          "scenes": [{"t": 99, "shot": "dolly", "headline": "A" * 100},
                                     {"t": "x", "fx": "flare", "transition": "flash"}],
                          "voiceover": "kelime " * 200, "mood": "weird", "bpm": 999}, seconds=20)
    assert s["palette"][0] == "#112233" and len(s["palette"]) == 3
    assert s["box"] == [0.2, 0.15, 0.8, 0.85]          # çok küçük kutu → varsayılan
    assert abs(sum(x["t"] for x in s["scenes"]) - 17) < 0.05 and s["duration"] == pytest.approx(20, abs=0.05)
    assert s["scenes"][0]["shot"] in ("push-in", "pull-out", "pan-left") and len(s["scenes"][0]["headline"]) == 48
    assert s["scenes"][1]["fx"] == "flare" and s["mood"] == "epic" and s["bpm"] == 150
    assert len(s["voiceover"].split()) == 46


def test_normalize_script_empty_gets_default_scenes():
    s = normalize_script({}, seconds=12, product="Kulaklık")
    assert s["product"] == "Kulaklık" and len(s["scenes"]) == 4 and s["endcard"]["title"] == "Kulaklık"


async def test_hub_requires_ui_and_resolves_errors():
    hub = MediaHub(EventBus())
    with pytest.raises(RuntimeError, match="arayüzü açık"):
        await hub.snapshot()
    hub.clients = 1

    async def on(ev):
        if ev["type"] == "camera_request":
            hub.resolve(ev["id"], {"error": "Kullanıcı kamerayı iptal etti."})
    hub.bus.subscribe(on)
    with pytest.raises(RuntimeError, match="iptal"):
        await hub.snapshot()


class FakeRouter:
    def __init__(self):
        self.seen = []

    async def chat(self, messages, tools=None, **kw):
        self.seen.append(messages)
        return LLMResponse(text="İşte senaryo:\n" + json.dumps({
            "product": "Termos", "tagline": "Sıcaklık seninle", "palette": ["#ff8800", "#ffffff", "#050505"],
            "mood": "luxury", "box": [0.3, 0.2, 0.7, 0.9],
            "scenes": [{"t": 4, "shot": "hero", "fx": "rays", "headline": "TERMOS", "transition": "flash"},
                       {"t": 4, "shot": "macro", "fx": "light-sweep", "headline": "SAATLERCE SICAK"}],
            "endcard": {"title": "Termos", "cta": "Hemen keşfet"}, "voiceover": "Sıcaklık her yerde seninle."}))


async def test_ad_create_flow_saves_video(tmp_path, monkeypatch):
    import jarvis.media as media
    monkeypatch.setattr(media, "videos_dir", lambda: tmp_path)

    async def no_voice(*a, **k):
        return (b"ID3fake", "audio/mpeg")
    monkeypatch.setattr(media, "synth_voice", no_voice)
    bus = EventBus()
    bus.bind_loop(asyncio.get_running_loop())
    hub = MediaHub(bus)
    hub.clients = 1
    seen = {}

    async def ui(ev):
        if ev["type"] == "camera_request":
            seen["prefer"] = ev["prefer"]
            hub.resolve(ev["id"], {"data": "data:image/jpeg;base64," + JPEG})
        elif ev["type"] == "ad_render":
            seen["script"], seen["aspect"], seen["voice"] = ev["script"], ev["aspect"], ev["voice"]
            hub.resolve(ev["id"], {"data": b"\x1aE\xdf\xa3webm", "mime": "video/webm"})
        elif ev["type"] == "ad_saved":
            seen["saved"] = ev["path"]
    bus.subscribe(ui)
    router = FakeRouter()
    ctx = SimpleNamespace(cfg=Config(), bus=bus, session="default", source="ios",
                          agent=SimpleNamespace(media=hub, router=router), confirm=None, step_mode=False)
    res = await registry.call("ad_create", {"seconds": 15, "aspect": "9:16"}, ctx)
    assert res.ok, res.text
    assert seen["prefer"] == "remote"                       # telefondan istendi → telefonun kamerası
    assert seen["aspect"] == "9:16" and seen["voice"].startswith("data:audio/mpeg;base64,")
    assert seen["script"]["product"] == "Termos" and seen["script"]["duration"] == pytest.approx(15, abs=0.05)
    assert router.seen[0][0].images and "15 saniyelik" in router.seen[0][0].content
    files = list(tmp_path.glob("termos-*.webm"))
    assert len(files) == 1 and files[0].read_bytes().endswith(b"webm") and seen["saved"] == str(files[0])
    assert "Reklam hazır" in res.text and "seslendirmeli" in res.text
    # ikinci reklam: son 10 dakikadaki fotoğraf tekrar kullanılır (kamera yeniden açılmaz)
    seen.pop("prefer")
    res2 = await registry.call("ad_create", {"style": "enerjik"}, ctx)
    assert res2.ok and "prefer" not in seen


async def test_camera_tool_returns_image():
    bus = EventBus()
    bus.bind_loop(asyncio.get_running_loop())
    hub = MediaHub(bus)
    hub.clients = 1

    async def ui(ev):
        if ev["type"] == "camera_request":
            assert ev["prefer"] == "host" and ev["countdown"] == 2
            hub.resolve(ev["id"], {"data": "data:image/jpeg;base64," + JPEG})
    bus.subscribe(ui)
    ctx = SimpleNamespace(cfg=Config(), bus=bus, session="default", source="voice",
                          agent=SimpleNamespace(media=hub), confirm=None, step_mode=False)
    res = await registry.call("camera_snapshot", {"countdown": 2}, ctx)
    assert res.ok and res.images[0].data.startswith(b"\xff\xd8") and hub.last_photo


async def test_camera_tool_uses_the_open_live_camera():
    """Canlı Mod'un kamerası açıkken geri sayımla ikinci kez çekim yapılmaz; kare eskiyse yapılır."""
    asked = []

    async def snapshot(prefer, facing, countdown):
        asked.append(prefer)
        return b"yeni", "image/jpeg"
    hub = SimpleNamespace(live_frame=(b"o anki", time.time()), last_photo=None, snapshot=snapshot)
    ctx = SimpleNamespace(cfg=Config(), agent=SimpleNamespace(media=hub), source="live", session="live",
                          confirm=None, step_mode=False)

    async def look(c):
        return await registry.call("camera_snapshot", {}, c)
    r = await look(ctx)
    assert r.images[0].data == b"o anki" and asked == [] and hub.last_photo[0] == b"o anki"
    hub.live_frame = (b"eski", time.time() - 30)
    r = await look(ctx)
    assert r.images[0].data == b"yeni" and asked == ["host"]
    hub.live_frame, ctx.source = (b"PC kamerasi", time.time()), "ios"      # telefondan sorulursa telefonun kamerası
    assert (await look(ctx)).images[0].data == b"yeni" and asked[-1] == "remote"
