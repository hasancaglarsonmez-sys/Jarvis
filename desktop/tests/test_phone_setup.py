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
