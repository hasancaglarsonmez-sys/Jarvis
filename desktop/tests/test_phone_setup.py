"""Telefona kurulum: uygulama adresi, QR verisi, Tailscale etkinleştirme bağlantısı."""
import subprocess

from jarvis.server import pairing
from jarvis.server.pairing import _github_pages, app_url


def test_github_pages_address_from_remote():
    assert _github_pages("git@github.com:Sahip/Jarvis.git") == "https://sahip.github.io/Jarvis/"
    assert _github_pages("https://github.com/a-b/Jarvis\n") == "https://a-b.github.io/Jarvis/"
    assert _github_pages("https://gitlab.com/a/b") == ""


def test_configured_app_url_wins():
    assert app_url("https://jarvis.example.com/app") == "https://jarvis.example.com/app/"


def test_tailscale_https_disabled_gives_enable_link(monkeypatch):
    out = (b"Serve is not enabled on your tailnet.\nTo enable, visit:\n\n"
           b"         https://login.tailscale.com/f/serve?node=nABC123\n")

    def run(args, timeout=8.0):
        raise subprocess.TimeoutExpired(args, timeout, output=out)
    monkeypatch.setattr(pairing, "_tailscale_exe", lambda: "tailscale")
    monkeypatch.setattr(pairing, "_run", run)
    monkeypatch.setattr(pairing, "tailscale_info", lambda port, refresh=False: {"url": "https://pc.tail1.ts.net"})
    r = pairing.tailscale_serve(8765)
    assert r["ok"] is False
    assert r["enable_url"] == "https://login.tailscale.com/f/serve?node=nABC123"
    assert "Enable" in r["error"]


def test_funnel_status_and_enable_link(monkeypatch):
    assert pairing._funnel_on('{"AllowFunnel": {"pc.tail1.ts.net:443": true}}') is True
    assert pairing._funnel_on('{"Web": {}}') is False and pairing._funnel_on("bozuk") is False
    calls = []
    out = (b"Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n"
           b"         https://login.tailscale.com/f/funnel?node=nXYZ\n")

    def run(args, timeout=8.0):
        calls.append(args[1:])
        raise subprocess.TimeoutExpired(args, timeout, output=out)
    monkeypatch.setattr(pairing, "_tailscale_exe", lambda: "tailscale")
    monkeypatch.setattr(pairing, "_run", run)
    monkeypatch.setattr(pairing, "tailscale_info", lambda port, refresh=False: {"url": "https://pc.tail1.ts.net", "funnel": False})
    r = pairing.tailscale_funnel(8765, True)
    assert calls == [["funnel", "--bg", "8765"]]
    assert r["ok"] is False and r["enable_url"] == "https://login.tailscale.com/f/funnel?node=nXYZ"

    class R:
        def __init__(self, code):
            self.returncode, self.stdout, self.stderr = code, b"", b""
    seq = iter([R(1), R(0)])
    calls.clear()
    monkeypatch.setattr(pairing, "_run", lambda args, timeout=8.0: (calls.append(args[1:]), next(seq))[1])
    r = pairing.tailscale_funnel(8765, False)
    assert calls == [["funnel", "--https=443", "off"], ["funnel", "reset"]] and r["ok"] is True


def test_tunnel_requests_are_never_local_and_rate_limited(tmp_path, monkeypatch):
    """Funnel ile internete açılınca: tünelden gelen istek 127.0.0.1 görünse de yerel sayılmaz;
    eşleştirme denemeleri hem gerçek adrese göre hem toplamda sınırlıdır."""
    from types import SimpleNamespace
    from jarvis.server.api import client_id, is_trusted_local

    def conn(host, headers):
        return SimpleNamespace(client=SimpleNamespace(host=host), headers={"host": "127.0.0.1:8765", **headers})
    funnel = conn("127.0.0.1", {"tailscale-funnel-request": "?1", "x-forwarded-for": "203.0.113.9"})
    assert not is_trusted_local(funnel)
    assert client_id(funnel) == "proxy:203.0.113.9"
    assert client_id(conn("192.168.1.20", {})) == "192.168.1.20"
    assert is_trusted_local(conn("127.0.0.1", {}))

    p = pairing.Pairing()
    code, _ = p.current()
    wrong = "000000" if code != "000000" else "111111"
    for i in range(pairing.Pairing.PROXY_FAIL_LIMIT):
        assert not p.verify(wrong, f"proxy:198.51.100.{i}")
    assert not p.verify(code, "proxy:198.51.100.250"), "toplam sınır dolunca doğru kod da reddedilir"
    assert p.verify(code, "192.168.1.20"), "ev ağındaki cihaz etkilenmez"


def test_funnel_endpoint_is_local_only(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    from fastapi.testclient import TestClient
    from jarvis.app import JarvisCore
    from jarvis.config import Config
    from jarvis.server import api
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    core = JarvisCore(cfg)
    monkeypatch.setattr(api, "tailscale_funnel", lambda port, on: {"ok": True, "on": on})
    app = api.create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    assert local.post("/api/tunnel/funnel", json={"on": True}).json() == {"ok": True, "on": True}
    remote = TestClient(app, client=("192.168.1.50", 5000))
    assert remote.post("/api/tunnel/funnel", json={"on": True}).status_code == 403
    tunneled = TestClient(app, base_url="http://127.0.0.1:8765")
    r = tunneled.post("/api/tunnel/funnel", json={"on": False}, headers={"Tailscale-Funnel-Request": "?1"})
    assert r.status_code == 403
