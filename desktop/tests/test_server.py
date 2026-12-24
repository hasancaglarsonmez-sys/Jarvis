import json

import pytest
from fastapi.testclient import TestClient

from jarvis.config import Config
from jarvis.llm.base import Provider
from jarvis.llm.router import LLMRouter
from jarvis.llm.types import LLMResponse


class Echo(Provider):
    kind = "fake"

    async def chat(self, messages, tools=None, **kw):
        text = "Yankı: " + messages[-1].content
        if kw.get("on_text"):
            await kw["on_text"](text)
        return LLMResponse(text=text, provider="echo", model="m")


@pytest.fixture
def core(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    from jarvis.app import JarvisCore
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    c = JarvisCore(cfg)
    c.router = LLMRouter([Echo("echo", api_key="x")])
    c.agent.router = c.router
    c.agent.intents = None
    return c


def test_pairing_and_auth(core):
    from jarvis.server.api import create_app
    app = create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    remote = TestClient(app, client=("192.168.1.50", 5000))
    assert local.get("/api/health").json()["name"] == "Jarvis"
    assert remote.get("/api/state").status_code == 401
    assert remote.get("/api/pair/code").status_code == 403
    code = local.get("/api/pair/code").json()["code"]
    assert remote.post("/api/pair", json={"code": "000000" if code != "000000" else "111111",
                                          "device_name": "iPhone"}).status_code == 401
    r = remote.post("/api/pair", json={"code": code, "device_name": "iPhone 16"})
    assert r.status_code == 200
    token = r.json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    st = remote.get("/api/state", headers=h).json()
    assert st["providers"][0]["name"] == "echo"
    # Ayarlar yalnızca yerelden
    assert remote.get("/api/settings", headers=h).status_code == 403
    s = local.get("/api/settings").json()
    assert "api_key" in s["llm"]["providers"][0]
    assert [d["name"] for d in s["server"]["devices"]] == ["iPhone 16"]
    assert "token" not in json.dumps(s["server"]["devices"])
    # Bekleyen sohbet
    r = remote.post("/api/chat", headers=h, json={"text": "merhaba", "wait": True})
    assert r.json()["reply"] == "Yankı: merhaba"


def test_websocket_chat(core):
    from jarvis.server.api import create_app
    app = create_app(core)
    with TestClient(app, base_url="http://127.0.0.1:8765") as client:
        with client.websocket_connect("/ws", headers={"host": "127.0.0.1:8765"}) as ws:
            hello = ws.receive_json()
            assert hello["type"] == "hello"
            ws.send_text(json.dumps({"type": "chat", "text": "selam", "source": "ui"}))
            seen = []
            for _ in range(20):
                ev = ws.receive_json()
                seen.append(ev["type"])
                if ev["type"] == "assistant_message" and ev.get("final"):
                    assert ev["text"] == "Yankı: selam"
                    break
            assert "user_message" in seen and "text_delta" in seen


def test_remote_ws_rejected_without_token(core):
    from jarvis.server.api import create_app
    from starlette.websockets import WebSocketDisconnect
    app = create_app(core)
    client = TestClient(app, client=("10.0.0.9", 1234))
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws") as ws:
            ws.receive_json()


def test_settings_update_keeps_masked_key(core):
    from jarvis.server.api import create_app
    core.cfg.provider("gemini").api_key = "AIzaSECRETKEY123456"
    client = TestClient(create_app(core), base_url="http://127.0.0.1:8765")
    s = client.get("/api/settings").json()
    g = next(p for p in s["llm"]["providers"] if p["name"] == "gemini")
    assert g["api_key"].startswith("AIza") and "…" in g["api_key"]
    r = client.put("/api/settings", json={"agent": {"user_name": "Çağlar"},
                                          "llm": {"providers": [{"name": "gemini", "api_key": g["api_key"],
                                                                 "models": {"fast": "gemini-flash-latest"}}]}})
    assert r.status_code == 200
    assert core.cfg.provider("gemini").api_key == "AIzaSECRETKEY123456"
    assert core.cfg.agent.user_name == "Çağlar"


def test_proxy_and_foreign_origin_not_trusted(core):
    """Tünel (Tailscale/cloudflared) veya başka bir siteden gelen yerel istekler token ister."""
    from jarvis.server.api import create_app
    app = create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    assert local.get("/api/state").status_code == 200
    assert local.get("/api/state", headers={"x-forwarded-for": "1.2.3.4"}).status_code == 401
    assert local.get("/api/state", headers={"origin": "https://evil.example"}).status_code == 401
    assert local.get("/api/pair/code", headers={"origin": "https://evil.example"}).status_code == 403
    tunneled = TestClient(app, base_url="https://pc.tail1234.ts.net")
    assert tunneled.get("/api/state").status_code == 401
    # CORS ön kontrolü mobil web uygulaması için açık
    r = local.options("/api/chat", headers={"origin": "https://example.github.io",
                                            "access-control-request-method": "POST"})
    assert r.status_code == 200


def test_ui_served_from_root_and_api_not_shadowed(core):
    from jarvis.server.api import create_app
    c = TestClient(create_app(core), base_url="http://127.0.0.1:8765")
    r = c.get("/")
    assert r.status_code == 200 and "J.A.R.V.I.S." in r.text and 'src="js/main.js"' in r.text
    assert c.get("/js/main.js").status_code == 200
    assert c.get("/manifest.webmanifest").json()["short_name"] == "Jarvis"
    assert c.get("/api/health").json()["name"] == "Jarvis"
    assert c.get("/api/nope").status_code == 404


def test_stats_projects_and_remote_tools(core):
    from jarvis.server.api import create_app
    c = TestClient(create_app(core), base_url="http://127.0.0.1:8765")
    s = c.get("/api/stats").json()
    assert 0 <= s["ram"] <= 100 and "cpu" in s and s["live"]["active"] is False

    ws = core.cfg.workspace_dir
    proj = ws / "arduino" / "Park"
    proj.mkdir(parents=True)
    (proj / "project.json").write_text('{"name": "Park sensörü", "board": "uno"}', encoding="utf-8")
    (proj / "Park.ino").write_text("void setup(){}\nvoid loop(){}\n", encoding="utf-8")
    plist = c.get("/api/projects").json()
    assert plist[0]["name"] == "Park sensörü" and plist[0]["board"] == "uno"
    assert {f["name"] for f in plist[0]["files"]} == {"project.json", "Park.ino"}
    assert "void loop" in c.get("/api/projects/file", params={"path": "arduino/Park/Park.ino"}).text
    assert c.get("/api/projects/file", params={"path": "../config.yaml"}).status_code == 404

    specs = c.get("/api/tools/specs").json()
    names = {t["name"] for t in specs["tools"]}
    assert "current_time" in names and "delegate_task" in names and "end_live" not in names
    assert "Uzaktan kullanım" in specs["prompt"]
    r = c.post("/api/tools/call", json={"name": "current_time", "args": {}}).json()
    assert r["ok"] and r["text"]
    r = c.post("/api/tools/call", json={"name": "delegate_task", "args": {"task": "selam"}}).json()
    assert r["text"] == "Yankı: selam"
    assert c.post("/api/tools/call", json={"name": "run_shell", "args": {}}).status_code == 404

    remote = TestClient(create_app(core), client=("192.168.1.50", 5000))
    assert remote.get("/api/tools/specs").status_code == 401
    assert remote.get("/api/projects").status_code == 401


def test_game_api_and_remote_input_routing(core):
    from jarvis.server.api import create_app
    calls = []
    core.remote_input = lambda msg: calls.append(dict(msg)) or "ok"
    app = create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    st = local.get("/api/game").json()
    assert st["active"] is False and "supported" in st
    assert "game" in local.get("/api/state").json()
    if not st["supported"]:  # Windows dışı: anlaşılır hata
        assert local.post("/api/game", json={"action": "start", "goal": "x"}).json()[
            "message"].startswith("HATA")
    # REST girdisi
    r = local.post("/api/input", json={"type": "key_down", "keys": "w"}).json()
    assert r == {"ok": True, "result": "ok"} and calls[-1] == {"type": "key_down", "keys": "w"}
    # WS: eylem 'action' alanında gelir; basılı kalanlar bağlantı kopunca bırakılır
    with local.websocket_connect("/ws", headers={"host": "127.0.0.1:8765"}) as ws:
        ws.receive_json()  # hello
        ws.send_json({"type": "input", "action": "tap", "x": 0.5, "y": 0.5})
        while True:
            m = ws.receive_json()
            if m["type"] == "input_result":
                break
        assert m["action"] == "tap" and m["result"] == "ok"
        ws.send_json({"type": "input", "action": "key_down", "keys": "shift"})
        ws.send_json({"type": "input", "action": "button", "button": "left", "down": True})
        ws.send_json({"type": "input", "action": "mouse_rel", "dx": 5, "dy": -3})
        ws.send_json({"type": "ping"})
        while ws.receive_json()["type"] != "pong":
            pass
    import time
    for _ in range(50):
        if calls and calls[-1].get("type") == "release":
            break
        time.sleep(0.02)
    rel = calls[-1]
    assert rel["type"] == "release" and rel["keys"] == ["shift"] and rel["buttons"] == ["left"]
    acts = [c.get("action") for c in calls if c.get("type") == "input"]
    assert acts == ["tap", "key_down", "button", "mouse_rel"]


def test_pair_code_carries_app_address(core):
    from jarvis.server.api import create_app
    core.cfg.server.app_url = "https://live.example.io/Jarvis/"
    local = TestClient(create_app(core), base_url="http://127.0.0.1:8765")
    d = local.get("/api/pair/code").json()
    assert d["app_url"] == "https://live.example.io/Jarvis/" and d["app_live"] is True
    assert len(d["code"]) == 6 and d["port"]


def test_webagent_endpoint_and_remote_tools(core):
    """Telefon PC'deki web ajanını HTTP ile başlatır/yönetir; araçlar telefondaki Canlı Mod'a açıktır."""
    import asyncio

    from jarvis.server.api import create_app

    class Drv:
        async def observe(self):
            return {"url": "https://a.test/", "title": "A", "items": []}, b"\xff\xd8"

        async def act(self, act, items):
            await asyncio.sleep(0.05)
            return ""

        async def tag(self, text):
            pass

    async def llm(messages):
        return '{"action": {"do": "wait", "seconds": 0.5}}'
    core.web.llm, core.web._driver = llm, Drv()
    with TestClient(create_app(core), base_url="http://127.0.0.1:8765") as client:
        r = client.post("/api/webagent", json={"action": "start", "goal": "a.test'te ara"}).json()
        assert r["active"] and r["goal"] == "a.test'te ara" and "başladı" in r["message"]
        assert client.post("/api/webagent", json={"action": "hint", "text": "ikinciyi seç"}).json()["message"].startswith("İletildi")
        r = client.post("/api/webagent", json={"action": "stop"}).json()
        assert not r["active"] and r["status"] == "stopped"
        names = {t["name"] for t in client.get("/api/tools/specs").json()["tools"]}
        assert {"web_agent_start", "web_agent_control"} <= names
