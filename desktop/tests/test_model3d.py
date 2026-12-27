"""3D tasarım aracı (PC): tarif denetimi, arayüzden önizleme/STL alma, kayıt, Projeler listesi."""
import base64
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from jarvis.agent.core import classify
from jarvis.agent.events import EventBus
from jarvis.server.api import list_projects
from jarvis.tools import files, model3d

DRONE = (Path(__file__).parent / "fixtures" / "drone.json").read_text(encoding="utf-8")
PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode()


class FakeHub:
    def __init__(self, reply=None, exc=None):
        self.reply, self.exc, self.calls = reply, exc, []

    async def request(self, kind, timeout, **payload):
        self.calls.append((kind, payload))
        if self.exc:
            raise self.exc
        return self.reply


def ctx(hub, source="ui"):
    return SimpleNamespace(agent=SimpleNamespace(media=hub), source=source, bus=EventBus())


@pytest.fixture()
def ws(tmp_path, monkeypatch):
    monkeypatch.setattr(files, "_WORKSPACE", tmp_path)
    return tmp_path


def test_parse_spec_checks():
    data, warn = model3d.parse_spec("```json\n" + DRONE + "\n```")
    assert len(data["parts"]) == 13 and warn == []
    data, warn = model3d.parse_spec({"parts": [{"shape": "box"}, {"shape": "blob"}, {"shape": "box", "material": "kryptonit"}]})
    assert len(data["parts"]) == 2 and any("blob" in w for w in warn) and any("kryptonit" in w for w in warn)
    for bad, msg in [("{", "JSON"), ({"parts": []}, "parts boş"), ({"parts": [{"shape": "lathe", "profile": [[1, 0]]}]}, "en az 2")]:
        with pytest.raises(ValueError, match=msg):
            model3d.parse_spec(bad)


def test_slug_turkish():
    assert model3d.slug("Keşif Dronu X4") == "kesif_dronu_x4"
    assert model3d.slug("Çağ İğne Şöğüt") == "cag_igne_sogut"
    assert model3d.slug("!!!") == "model"


async def test_design_3d_saves_preview_stl_and_returns_image(ws):
    hub = FakeHub({"png": PNG, "stl": base64.b64encode(b"solid").decode(),
                   "spec": json.loads(DRONE) | {"name": "Keşif Dronu X4"}, "warnings": ["uyarı1"],
                   "stats": {"size": [356, 87.2, 356], "instances": 33, "triangles": 30920},
                   "parts": [{"name": "Kol", "shape": "box", "count": 4, "dims": [92, 8, 14]}]})
    res = await model3d.design_3d("Keşif Dronu X4", DRONE, show=True, ctx=ctx(hub, "ios"))
    assert res.ok, res.text
    kind, payload = hub.calls[0]
    assert kind == "model3d_render" and payload["prefer"] == "remote" and payload["path"] == "3d/kesif_dronu_x4"
    folder = ws / "3d" / "kesif_dronu_x4"
    assert (folder / "preview.png").read_bytes().startswith(b"\x89PNG")
    assert (folder / "model.stl").read_bytes() == b"solid"
    assert json.loads((folder / "model.json").read_text(encoding="utf-8"))["name"] == "Keşif Dronu X4"
    assert json.loads((folder / "project.json").read_text(encoding="utf-8"))["kind"] == "3d"
    assert len(res.images) == 1 and res.images[0].mime == "image/png"
    assert "356 × 87.2 × 356 mm" in res.text and "Kol (box ×4" in res.text and "uyarı1" in res.text
    projects = list_projects(ws)
    assert [p["kind"] for p in projects] == ["3d"] and projects[0]["name"] == "Keşif Dronu X4"
    assert {f["name"] for f in projects[0]["files"]} >= {"model.json", "preview.png", "model.stl"}


async def test_design_3d_without_ui_still_saves(ws):
    res = await model3d.design_3d("Dişli", '{"parts":[{"shape":"gear","teeth":20}]}',
                                  ctx=ctx(FakeHub(exc=RuntimeError("Arayüz yok"))))
    assert res.ok and "Önizleme yapılamadı" in res.text and "Arayüz yok" in res.text
    assert (ws / "3d" / "disli" / "model.json").is_file()


async def test_design_3d_errors_go_back_to_llm(ws):
    res = await model3d.design_3d("x", "{bozuk", ctx=ctx(FakeHub()))
    assert not res.ok and "JSON" in res.text and "Şekiller:" in res.text
    res = await model3d.design_3d("x", DRONE, ctx=ctx(FakeHub({"error": "tube için path"})))
    assert not res.ok and "Model çizilemedi" in res.text


async def test_open_3d_emits_show(ws):
    (ws / "3d" / "drone").mkdir(parents=True)
    (ws / "3d" / "drone" / "model.json").write_text(DRONE, encoding="utf-8")
    c = ctx(FakeHub())
    seen = []
    c.bus.subscribe(lambda ev: seen.append(ev))
    res = await model3d.open_3d("drone", mode="gold", ctx=c)
    assert res.ok and seen[-1]["type"] == "model3d_show" and seen[-1]["mode"] == "gold"
    assert seen[-1]["spec"]["name"] == "Keşif Dronu X4"
    res = await model3d.open_3d("uçak", ctx=c)
    assert not res.ok and "drone" in res.text


def test_keywords_route_to_design_tools():
    for text in ["bana bir drone 3d modeli yap", "dişli tasarla", "3D yazıcı için kasa", "hologramını göster"]:
        tier, cats = classify(text)
        assert "design" in cats and tier == "smart", text
    assert "design" not in classify("hangi model daha iyi")[1]


async def test_make_3d_model_for_live_writes_spec_itself(ws):
    """Canlı Mod'da ses modeli büyük JSON yazamıyor ("<ctrl46>" çöpü): make_3d_model yalnızca isteği alır,
    tarifi metin modeli yazar (bozuksa hatayı söyleyip düzelttirir) ve model kaydedilir/gösterilir."""
    from jarvis.live.session import LIVE_SKIP
    calls = []
    answers = ["Elbette efendim: {bozuk", "```json\n" + DRONE + "\n```"]

    class Router:
        async def chat(self, messages, tools=None, tier="fast", max_tokens=None, **kw):
            calls.append((tier, messages[-1].content))
            return SimpleNamespace(text=answers.pop(0))
    hub = FakeHub({"spec": json.loads(DRONE), "png": PNG, "warnings": []})
    c = SimpleNamespace(agent=SimpleNamespace(media=hub, router=Router()), source="ios", bus=EventBus())
    res = await model3d.make_3d_model("dört pervaneli keşif dronu", "Keşif dronu", ctx=c)
    assert res.ok, res.text
    assert (ws / "3d" / "kesif_dronu" / "model.json").exists()
    assert [t for t, _ in calls] == ["fast", "fast"] and "geçersiz" in calls[1][1]  # beklerken hızlı model
    assert hub.calls and hub.calls[0][1]["prefer"] == "remote"
    from jarvis.tools.registry import registry
    live_specs = {s.name: s for s in registry.specs() if s.name not in LIVE_SKIP}
    assert live_specs["make_3d_model"].parameters["required"] == ["request"]
    assert "design_3d" not in live_specs, "büyük tarifli araç ses modeline verilmez"
    bad = SimpleNamespace(agent=SimpleNamespace(media=hub, router=SimpleNamespace(chat=Router().chat)), source="ui", bus=EventBus())
    answers[:] = ["yok", "yine yok", "hâlâ yok"]
    r2 = await model3d.make_3d_model("x", ctx=bad)
    assert not r2.ok and "çıkaramadı" in r2.text and "JSON" in r2.text, r2.text


# ------------------------------------------------ v1.6.4: tasarım motoru zaman aşımı + hazır şablonlar
def test_match_template_picks_the_object():
    pick = lambda q: (model3d.match_template(q) or {}).get("name")
    assert pick("Jarvis bana şey yap, ampul üç boyutlu modeli oluştur.") == "Ampul"
    assert pick("bana yastık yap üç boyutlu model oluştur yastık") == "Yastık"
    assert pick("YASTIK") == "Yastık"
    assert pick("masa lambası tasarla") == "Masa lambası"
    assert pick("robot kol yap") == "Robot kol"
    assert pick("robot kollu araba") == "Araba"
    assert pick("uzay mekiği modeli") == "Roket"
    assert pick("sandalye") == "Sandalye"
    assert pick("evet bunu yap") is None
    assert pick("uçan halı") is None
    a, b = model3d.match_template("ampul"), model3d.match_template("ampul")
    a["name"] = "değişti"
    assert b["name"] == "Ampul", "her çağrı kopya döndürür"


def test_templates_are_valid_and_shared_with_ui():
    ts = model3d.templates()
    assert len(ts) >= 20 and len({t["id"] for t in ts}) == len(ts)
    for t in ts:
        data, warnings = model3d.parse_spec(json.dumps(t["spec"]))
        assert not warnings, (t["id"], warnings)
        for k in t["keys"]:
            assert model3d.fold(k.rstrip("$")) == " " + k.rstrip("$") + " ", (t["id"], k)


class StreamRouter:
    """Akışla yanıt veren sahte yönlendirici: her çağrıda sıradaki davranışı uygular."""

    def __init__(self, *steps):
        self.steps, self.calls = list(steps), []

    async def chat(self, messages, tools=None, tier="smart", max_tokens=None, on_text=None, **kw):
        self.calls.append({"tier": tier, "max_tokens": max_tokens, "last": messages[-1].content})
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        if isinstance(step, float):
            import asyncio
            await asyncio.sleep(step)
            step = DRONE
        for i in range(0, len(step), 300):
            await on_text(step[i:i + 300])
        return SimpleNamespace(text=step)


async def test_design_spec_fast_streaming_with_progress():
    r, seen = StreamRouter(DRONE), []
    spec, err = await model3d.design_spec(r, "drone", on_progress=lambda n: seen.append(n))
    assert spec and not err
    assert r.calls[0]["tier"] == "fast" and r.calls[0]["max_tokens"] == model3d.DESIGN_TOKENS
    assert seen and seen == sorted(seen) and seen[-1] >= 3, seen


async def test_design_spec_timeout_retries_shorter(monkeypatch):
    monkeypatch.setattr(model3d, "DESIGN_TIMEOUT", 0.05)
    r = StreamRouter(1.0, DRONE)
    spec, err = await model3d.design_spec(r, "drone")
    assert spec and len(r.calls) == 2 and "sade tut" in r.calls[1]["last"]


async def test_design_spec_quota_and_connection_errors(monkeypatch):
    from jarvis.llm.types import LLMError
    quota = LLMError("Tüm sağlayıcılar başarısız oldu:\n- gemini: ücretsiz modellerin kotası şu an dolu "
                     "(gemini-flash-latest). En erken gemini-flash-latest 14:05'te açılıyor.")
    r = StreamRouter(quota)
    spec, err = await model3d.design_spec(r, "drone")
    assert spec is None and len(r.calls) == 1 and "kota" in err and "Tüm sağlayıcılar" not in err

    async def fast_sleep(_s):
        return None
    monkeypatch.setattr(model3d.asyncio, "sleep", fast_sleep)
    r = StreamRouter(LLMError("gemini: bağlantı hatası: "), LLMError("gemini: bağlantı hatası: "))
    spec, err = await model3d.design_spec(r, "drone")
    assert spec is None and len(r.calls) == 2 and "bağlanılamadı" in err


async def test_make_3d_model_falls_back_to_template(ws):
    from jarvis.llm.types import LLMError
    hub = FakeHub({"spec": None, "png": PNG, "warnings": []})
    router = StreamRouter(LLMError("Tüm sağlayıcılar başarısız oldu:\n- gemini: ücretsiz modellerin kotası şu an dolu."))
    bus, got = EventBus(), []
    c = SimpleNamespace(agent=SimpleNamespace(media=hub, router=router), source="ios", bus=bus)
    res = await model3d.make_3d_model("Jarvis bana şey yap, ampul üç boyutlu modeli oluştur.", ctx=c)
    assert res.ok, res.text
    assert "hazır şablon" in res.text and "kota" in res.text and "Ampul" in res.text
    saved = json.loads((ws / "3d" / "ampul" / "model.json").read_text(encoding="utf-8"))
    assert saved["name"] == "Ampul" and len(saved["parts"]) >= 6
    assert hub.calls and hub.calls[0][1]["prefer"] == "remote"
    nothing = SimpleNamespace(agent=SimpleNamespace(media=hub, router=StreamRouter(LLMError("kota dolu"))), source="ui", bus=bus)
    r2 = await model3d.make_3d_model("uçan halı", ctx=nothing)
    assert not r2.ok and "çıkaramadı" in r2.text and "kota" in r2.text
