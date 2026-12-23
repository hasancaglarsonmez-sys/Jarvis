import pytest


@pytest.fixture(autouse=True)
def _no_network_app_check(monkeypatch):
    """Testler internete çıkmasın: telefon uygulaması adresinin yayında olup olmadığı sorulmaz."""
    monkeypatch.setattr("jarvis.server.api.url_live", lambda url, ttl=600: url.startswith("https://live."))
