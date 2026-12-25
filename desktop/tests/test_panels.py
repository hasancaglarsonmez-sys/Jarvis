"""Jarvis'in kendi açtığı ekran panelleri (show_panel / close_panel) ve Jarvis OS pencere komutu."""

import asyncio
from types import SimpleNamespace

from jarvis.agent.events import EventBus
from jarvis.llm.gemini import to_gemini_schema
from jarvis.tools import load_all
from jarvis.tools import panels


def _ctx(source="ui"):
    bus = EventBus()
    seen = []
    bus.subscribe(lambda ev: seen.append(ev))
    return SimpleNamespace(bus=bus, source=source), seen


def test_panel_id_is_ascii_and_stable():
    assert panels.panel_id("", "Malzeme Karşılaştırması") == "malzeme-karsilastirmasi"
    assert panels.panel_id("", "İŞLEMCİ ÖLÇÜM") == "islemci-olcum"
    assert panels.panel_id("Plan 2", "başka") == "plan-2"
    assert panels.panel_id("", "") .startswith("panel-")
    assert len(panels.panel_id("", "x" * 90)) <= 32


def test_show_table_panel_emits_event_and_summary():
    ctx, seen = _ctx()
    r = asyncio.run(panels.show_panel("table", "Malzeme karşılaştırması",
                                      columns=["Malzeme", "Yoğunluk"],
                                      rows=["Alüminyum | 2,70", "Titanyum | 4,43"], ctx=ctx))
    assert r.ok and "id=malzeme-karsilastirmasi" in r.text and "2 satır" in r.text
    ev = next(e for e in seen if e["type"] == "panel_show")
    assert ev["prefer"] == "host"
    p = ev["panel"]
    assert p["kind"] == "table" and p["columns"] == ["Malzeme", "Yoğunluk"] and len(p["rows"]) == 2
    assert "chart" not in p and "shape" not in p          # türüne ait olmayan alanlar gitmez


def test_phone_request_prefers_phone_and_update_keeps_id():
    ctx, seen = _ctx("ios")
    asyncio.run(panels.show_panel("list", "Kurulum adımları", id="kurulum",
                                  items=[{"label": "Kartı bağla", "status": "done"}, {"label": "Yükle", "status": "active"}],
                                  ctx=ctx))
    asyncio.run(panels.show_panel("list", "Kurulum adımları", id="kurulum",
                                  items=[{"label": "Kartı bağla", "status": "done"}, {"label": "Yükle", "status": "done"}],
                                  ctx=ctx))
    evs = [e for e in seen if e["type"] == "panel_show"]
    assert [e["panel"]["id"] for e in evs] == ["kurulum", "kurulum"]
    assert evs[0]["prefer"] == "remote"
    assert evs[1]["panel"]["items"][1]["status"] == "done"


def test_required_fields_per_kind():
    ctx, _ = _ctx()
    assert not asyncio.run(panels.show_panel("table", "Boş", ctx=ctx)).ok
    assert not asyncio.run(panels.show_panel("chart", "Boş", ctx=ctx)).ok
    assert not asyncio.run(panels.show_panel("graph", "Boş", ctx=ctx)).ok
    r = asyncio.run(panels.show_panel("chart", "Güç", labels=["00", "04"],
                                      series=[{"name": "Motor", "values": [12, 10]}], chart="line", ctx=ctx))
    assert r.ok and "1 seri" in r.text
    r = asyncio.run(panels.show_panel("graph", "Ağ", edges=["Sensör -> ESP32 -> Bulut"], ctx=ctx))
    assert r.ok and "1 bağlantı" in r.text
    r = asyncio.run(panels.show_panel("text", "Not", text="merhaba", ctx=SimpleNamespace(source="ui")))
    assert not r.ok, "ekran (bus) yoksa hata döner"


def test_limits_keep_payload_small():
    p = panels.normalize("table", "Büyük", rows=[f"{i} | {i * 2}" for i in range(500)],
                         columns=[f"c{i}" for i in range(30)])
    assert len(p["rows"]) == panels.LIMITS["rows"] and len(p["columns"]) == panels.LIMITS["columns"]
    p = panels.normalize("code", "Kod", text="x" * 50000)
    assert len(p["text"]) == panels.LIMITS["code"]
    p = panels.normalize("text", "Metin", text="y" * 50000)
    assert len(p["text"]) == panels.LIMITS["text"]
    p = panels.normalize("chart", "Seri", series=[1, 2, 3])
    assert p["series"] == [{"name": "", "values": [1, 2, 3]}]
    p = panels.normalize("bogus", "?")
    assert p["kind"] == "text"


def test_close_panel_events():
    ctx, seen = _ctx()
    asyncio.run(panels.close_panel(ctx=ctx))
    asyncio.run(panels.close_panel("Malzeme Karşılaştırması", ctx=ctx))
    assert [e["id"] for e in seen if e["type"] == "panel_close"] == ["all", "malzeme-karsilastirmasi"]


def test_schema_has_typed_items_for_gemini():
    reg = load_all()
    t = reg.tools["show_panel"]
    assert t.category == "meta" and t.parameters["required"] == ["kind", "title"]
    g = to_gemini_schema(t.parameters)
    items = g["properties"]["items"]["items"]
    assert items["type"] == "OBJECT" and "label" in items["properties"]
    assert g["properties"]["series"]["items"]["properties"]["values"]["type"] == "ARRAY"
    assert g["properties"]["rows"]["items"]["type"] == "STRING"
    assert set(g["properties"]["kind"]["enum"]) == set(panels.KINDS)
    assert "close_panel" in reg.tools


def test_window_endpoint_is_local_only(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    from fastapi.testclient import TestClient
    from jarvis.app import JarvisCore
    from jarvis.config import Config
    from jarvis.server import api
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    core = JarvisCore(cfg)
    seen = []
    core.bus.subscribe(lambda ev: seen.append(ev))
    app = api.create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    assert local.post("/api/app/window", json={"action": "fullscreen"}).json() == {"ok": True}
    assert any(e["type"] == "window_control" and e["action"] == "fullscreen" for e in seen)
    assert local.post("/api/app/window", json={"action": "rm -rf"}).status_code == 400
    remote = TestClient(app, client=("192.168.1.50", 5000))
    assert remote.post("/api/app/window", json={"action": "minimize"}).status_code == 403
