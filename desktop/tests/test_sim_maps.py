"""Kartsız simülasyon aracı ve harita/yakındaki yerler araçları (ağ yok: httpx taklit edilir)."""
import asyncio
import json
from types import SimpleNamespace

import httpx

from jarvis.agent.events import EventBus
from jarvis.config import Config
from jarvis.media import MediaHub
from jarvis.tools import load_all, maps
from jarvis.tools import files as files_mod

registry = load_all()


def _ctx(hub, bus, cfg=None, source="ui"):
    return SimpleNamespace(cfg=cfg or Config(), bus=bus, session="default", source=source,
                           agent=SimpleNamespace(media=hub), confirm=None, step_mode=False)


async def _hub():
    bus = EventBus()
    bus.bind_loop(asyncio.get_running_loop())
    hub = MediaHub(bus)
    hub.clients = 1
    return bus, hub


async def test_simulate_project_reads_files_and_asks_ui(tmp_path, monkeypatch):
    monkeypatch.setattr(files_mod, "workspace", lambda: tmp_path)
    proj = tmp_path / "arduino" / "blink"
    proj.mkdir(parents=True)
    (proj / "blink.ino").write_text("void setup(){pinMode(13,OUTPUT);}\nvoid loop(){}", encoding="utf-8")
    (proj / "diagram.json").write_text(json.dumps({"parts": [{"type": "wokwi-arduino-nano"}]}))
    (proj / "project.json").write_text(json.dumps({"board": "nano"}))
    bus, hub = await _hub()
    seen = {}

    async def ui(ev):
        if ev["type"] == "sim_request":
            seen.update(ev)
            hub.resolve(ev["id"], {"summary": "Simülasyon: blink — 5000 ms\nD13: 10 değişim"})
    bus.subscribe(ui)
    res = await registry.call("simulate_project", {"project": "blink", "seconds": 120,
                                                   "inputs": [{"at": 100, "pin": "2", "value": 0}]},
                              _ctx(hub, bus, source="ios"))
    assert res.ok, res.text
    assert seen["sim"] == "arduino" and seen["board"] == "nano" and seen["file"] == "blink.ino"
    assert seen["seconds"] == 60 and seen["prefer"] == "remote" and seen["show"] is True
    assert seen["diagram"]["parts"][0]["type"] == "wokwi-arduino-nano" and "pinMode(13" in seen["code"]
    assert seen["inputs"] == [{"at": 100, "pin": "2", "value": 0}]
    assert "D13: 10 değişim" in res.text and "simülatör kullanıcıya açıldı" in res.text


async def test_simulate_project_picks_python_main_and_needs_ui(tmp_path, monkeypatch):
    monkeypatch.setattr(files_mod, "workspace", lambda: tmp_path)
    proj = tmp_path / "pi" / "kapi"
    proj.mkdir(parents=True)
    (proj / "test_x.py").write_text("assert True")
    (proj / "helpers.py").write_text("X = 1")
    (proj / "main.py").write_text("from gpiozero import LED\nLED(17).on()")
    bus, hub = await _hub()
    seen = {}

    async def ui(ev):
        if ev["type"] == "sim_request":
            seen.update(ev)
            hub.resolve(ev["id"], {"summary": "ok", "error_text": "NameError (satır 2)"})
    bus.subscribe(ui)
    res = await registry.call("simulate_project", {"project": "kapi", "show": False}, _ctx(hub, bus))
    assert seen["sim"] == "pi" and seen["file"] == "main.py" and seen["prefer"] == "host"
    assert not res.ok and "açıldı" not in res.text
    hub.clients = 0
    res = await registry.call("simulate_project", {"code": "void setup(){}\nvoid loop(){}"}, _ctx(hub, bus))
    assert not res.ok and "arayüzü açık" in res.text


def test_parse_helpers():
    assert maps.parse_latlng("41.01, 28.97") == {"lat": 41.01, "lng": 28.97}
    assert maps.parse_latlng("Kadıköy") is None
    txt = 'İşte:\n```json\n[{"name":"A","rating":4.8}]\n```'
    assert maps.parse_json_list(txt) == [{"name": "A", "rating": 4.8}]
    assert maps.parse_json_list('{"places":[{"name":"B"}]}') == [{"name": "B"}]
    assert maps.parse_json_list("yok") == []
    d = maps.haversine({"lat": 41.0, "lng": 29.0}, {"lat": 41.01, "lng": 29.0})
    assert 1.0 < d < 1.2


class _Resp:
    def __init__(self, payload, status=200):
        self._p, self.status_code = payload, status

    def json(self):
        return self._p

    def raise_for_status(self):
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("x", request=None, response=None)


def _gemini_payload():
    places = [{"name": "Lokanta Üç", "rating": 4.9, "reviews": 812, "address": "Moda Cd. 3",
               "lat": 40.985, "lng": 29.027, "price": "₺₺₺", "open_now": True, "note": "Ödüllü"},
              {"name": "Orta Yer", "rating": 4.2, "reviews": 50, "address": "Bahariye", "lat": None,
               "lng": None}]
    return {"candidates": [{"content": {"parts": [{"text": "```json\n" + json.dumps(places) + "\n```"}]},
                            "groundingMetadata": {"groundingChunks": [
                                {"maps": {"uri": "https://maps.google.com/?cid=1", "title": "Lokanta Üç",
                                          "placeId": "places/abc"}}]}}]}


async def test_find_places_google_flow_shows_map(monkeypatch):
    calls = []

    def fake_post(url, json=None, data=None, headers=None, timeout=None):
        calls.append(url)
        if "gemini-flash-latest" in url:
            return _Resp({"error": "unsupported"}, 400)          # ilk model desteklemiyor → sıradaki
        assert json["tools"] == [{"googleMaps": {}}]
        assert json["toolConfig"]["retrievalConfig"]["latLng"] == {"latitude": 40.99, "longitude": 29.03}
        assert headers["x-goog-api-key"] == "AIza-test"
        return _Resp(_gemini_payload())

    def fake_get(url, params=None, headers=None, timeout=None):
        assert "nominatim" in url and "Jarvis" in headers["User-Agent"]
        return _Resp([{"lat": "40.99", "lon": "29.031", "display_name": "Orta Yer, Bahariye"}])

    monkeypatch.setattr(maps.httpx, "post", fake_post)
    monkeypatch.setattr(maps.httpx, "get", fake_get)
    monkeypatch.setattr(maps.time, "sleep", lambda s: None)
    bus, hub = await _hub()
    shown = {}

    async def ui(ev):
        if ev["type"] == "geo_request":
            hub.resolve(ev["id"], {"lat": 40.99, "lng": 29.03, "source": "gps", "label": "Bulunduğunuz konum"})
        elif ev["type"] == "map_show":
            shown.update(ev)
    bus.subscribe(ui)
    cfg = Config()
    cfg.provider("gemini").api_key = "AIza-test"
    res = await registry.call("find_places", {"query": "en yakın 5 yıldızlı restoran", "min_rating": 4.5},
                              _ctx(hub, bus, cfg))
    assert res.ok, res.text
    assert len(calls) == 2 and "gemini-2.5-flash" in calls[1]
    assert [p["name"] for p in shown["places"]] == ["Lokanta Üç"]         # 4.2 puan elendi
    p = shown["places"][0]
    assert p["uri"] == "https://maps.google.com/?cid=1" and p["placeId"] == "places/abc"
    assert p["distance_km"] < 1 and shown["source"] == "google" and shown["here"]["source"] == "gps"
    assert "★ 4.9 (812 yorum)" in res.text and "Google Haritalar" in res.text and "haritada" in res.text


async def test_find_places_osm_fallback_without_key(monkeypatch):
    def fake_post(url, json=None, data=None, headers=None, timeout=None):
        assert "overpass" in url and '"amenity"="pharmacy"' in data["data"]
        return _Resp({"elements": [
            {"type": "node", "lat": 41.02, "lon": 29.0, "tags": {"name": "Uzak Eczane"}},
            {"type": "way", "center": {"lat": 41.0005, "lon": 29.0}, "tags": {
                "name": "Yakın Eczane", "addr:street": "Çarşı Sk.", "addr:housenumber": "4"}}]})
    monkeypatch.setattr(maps.httpx, "post", fake_post)
    bus, hub = await _hub()
    hub.clients = 0                                   # arayüz yok → ev konumu kullanılır
    shown = {}
    bus.subscribe(lambda ev: shown.update(ev) if ev["type"] == "map_show" else None)
    cfg = Config()
    cfg.agent.home_location = "41.0, 29.0"
    for p in cfg.llm.providers:
        p.api_key = ""
    cfg._env_keys = {}
    res = await registry.call("find_places", {"query": "yakında eczane", "count": 2}, _ctx(hub, bus, cfg))
    assert res.ok, res.text
    assert [p["name"] for p in shown["places"]] == ["Yakın Eczane", "Uzak Eczane"]
    assert shown["places"][0]["address"] == "Çarşı Sk. 4" and shown["source"] == "osm"
    assert "OpenStreetMap" in res.text


async def test_show_map_place(monkeypatch):
    monkeypatch.setattr(maps.httpx, "get", lambda url, **k: _Resp([{"lat": "41.0256", "lon": "28.9741",
                                                                   "display_name": "Galata Kulesi"}]))
    monkeypatch.setattr(maps.time, "sleep", lambda s: None)
    bus, hub = await _hub()
    shown = {}
    bus.subscribe(lambda ev: shown.update(ev) if ev["type"] == "map_show" else None)
    res = await registry.call("show_map", {"place": "Galata Kulesi"}, _ctx(hub, bus))
    assert res.ok and "Galata Kulesi" in res.text and shown["center"]["lat"] == 41.0256 and shown["places"] == []


def test_new_tools_are_selected_by_keywords():
    from jarvis.agent.core import classify
    tier, cats = classify("şu kodu simüle et")
    assert "arduino" in cats and tier == "smart"
    assert "web" in classify("bana en yakın 5 yıldızlı restoranı bul")[1]
