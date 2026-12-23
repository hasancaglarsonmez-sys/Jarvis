"""Yol tarifi / navigasyon (PC): OSRM ayrıştırma, Türkçe tarif, araçlar (ağ taklit edilir)."""
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from jarvis.agent.events import EventBus
from jarvis.tools import maps

OSRM = json.loads((Path(__file__).parent / "fixtures" / "osrm_route.json").read_text(encoding="utf-8"))
HERE = {"lat": 40.99, "lng": 29.028, "source": "gps", "label": "Bulunduğunuz konum"}


def test_step_text_matches_js_rules():
    assert maps.step_text({"type": "turn", "modifier": "right", "name": "Bahariye Caddesi"}) == "Sağa dönün · Bahariye Caddesi"
    assert maps.step_text({"type": "roundabout", "exit": 2, "name": "Kuşdili Caddesi"}) == "Döner kavşakta 2. çıkıştan çıkın · Kuşdili Caddesi"
    assert maps.step_text({"type": "off ramp", "modifier": "right", "exits": "12", "destinations": "Ankara"}) == "Sağdaki 12 numaralı çıkışı kullanın · Ankara"
    assert maps.step_text({"type": "depart", "bearing_after": 90, "name": "Moda Caddesi"}) == "Moda Caddesi üzerinde doğu yönünde ilerleyin"
    assert maps.step_text({"type": "arrive", "modifier": "left"}) == "Varış noktanız solunuzda"
    assert maps.step_text({"type": "turn", "modifier": "left", "name": "Söğütlüçeşme Caddesi", "ref": "D 100"}) == "Sola dönün · Söğütlüçeşme Caddesi (D 100)"
    assert maps.fmt_dist(1530) == "1,5 km" and maps.fmt_dist(452300) == "452 km" and maps.fmt_dist(430) == "450 m"
    assert maps.fmt_dur(18600) == "5 sa 10 dk" and maps.fmt_dur(720) == "12 dk"
    assert maps.norm_mode("yürüyerek") == "walking" and maps.norm_mode("metro") == "transit"


def test_parse_osrm_and_summary():
    best, alt = maps.parse_osrm(OSRM)
    assert [s["type"] for s in best["steps"]] == ["depart", "turn", "roundabout", "turn", "arrive"]
    txt = maps.route_summary(best, "Söğütlüçeşme", 900)
    assert txt.startswith("Söğütlüçeşme: 1,5 km, yaklaşık 3 dk (araç, Bahariye Caddesi, Kuşdili Caddesi üzerinden).")
    assert "2. Sağa dönün · Bahariye Caddesi — 400 m" in txt and "Kuş uçuşu 900 m" in txt
    with pytest.raises(RuntimeError, match="rota bulunamadı"):
        maps.parse_osrm({"code": "NoRoute"})


def ctx(source="ui", home="", work=""):
    agent_cfg = SimpleNamespace(home_location=home, work_location=work)
    return SimpleNamespace(cfg=SimpleNamespace(agent=agent_cfg, provider=lambda n: None),
                           source=source, bus=EventBus(), agent=None)


@pytest.fixture()
def net(monkeypatch):
    calls = {"geo": [], "route": []}

    def geocode(q, near=None):
        calls["geo"].append((q, near))
        return {"lat": 40.9971, "lng": 29.0368, "label": f"{q}, Kadıköy, İstanbul, Türkiye"}

    class Resp:
        status_code = 200

        def json(self):
            return OSRM

    def get(url, **kw):
        calls["route"].append(url)
        return Resp()

    async def locate(c):
        return dict(HERE)

    monkeypatch.setattr(maps, "geocode", geocode)
    monkeypatch.setattr(maps.httpx, "get", get)
    monkeypatch.setattr(maps, "locate", locate)
    return calls


async def test_get_directions_text_and_event(net):
    c = ctx(source="ios")
    seen = []
    c.bus.subscribe(seen.append)
    res = await maps.get_directions("Söğütlüçeşme", ctx=c)
    assert res.ok, res.text
    assert res.text.startswith("Söğütlüçeşme, Kadıköy: 1,5 km, yaklaşık 3 dk (araç")
    assert "Alternatif: 1,8 km" in res.text and "navigasyon penceresinde" in res.text
    assert net["geo"][0][1]["lat"] == HERE["lat"]            # hedef konuma yakın aranır
    assert "routed-car" in net["route"][0]
    ev = [e for e in seen if e["type"] == "nav_show"][0]
    assert ev["prefer"] == "remote" and ev["from"]["lat"] == HERE["lat"] and ev["mode"] == "driving"
    res = await maps.get_directions("Kadıköy", mode="yürüyerek", show=False, ctx=c)
    assert "routed-foot" in net["route"][-1] and "(yürüyüş" in res.text


async def test_saved_places_and_transit(net):
    res = await maps.get_directions("eve", ctx=ctx())
    assert not res.ok and "Ev adresi kayıtlı değil" in res.text
    res = await maps.get_directions("eve", ctx=ctx(home="Moda, Kadıköy"))
    assert res.ok and res.text.startswith("Ev: ") and net["geo"][-1][0] == "Moda, Kadıköy"
    res = await maps.get_directions("Taksim", mode="metroyla", ctx=ctx())
    assert res.ok and "travelmode=transit" in res.text and not any("transit" in u for u in net["route"])


async def test_start_navigation_emits_start(net):
    c = ctx(source="ios")
    seen = []
    c.bus.subscribe(seen.append)
    res = await maps.start_navigation("Galata Kulesi", mode="walking", ctx=c)
    assert res.ok and "telefonda" in res.text
    ev = seen[-1]
    assert ev["type"] == "nav_show" and ev["start"] is True and ev["mode"] == "walking"
