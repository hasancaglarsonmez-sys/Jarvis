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
