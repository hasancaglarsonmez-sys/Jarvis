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
    from jarvis.live.session import LIVE_CATEGORIES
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
    assert [t for t, _ in calls] == ["smart", "smart"] and "geçersiz" in calls[1][1]
    assert hub.calls and hub.calls[0][1]["prefer"] == "remote"
    from jarvis.tools.registry import registry
    live_specs = {s.name: s for s in registry.specs(LIVE_CATEGORIES)}
    assert live_specs["make_3d_model"].parameters["required"] == ["request"]
    assert "design_3d" not in live_specs, "büyük tarifli araç ses modeline verilmez"
    bad = SimpleNamespace(agent=SimpleNamespace(media=hub, router=SimpleNamespace(chat=Router().chat)), source="ui", bus=EventBus())
    answers[:] = ["yok", "yine yok"]
    r2 = await model3d.make_3d_model("x", ctx=bad)
    assert not r2.ok and "oluşturulamadı" in r2.text
