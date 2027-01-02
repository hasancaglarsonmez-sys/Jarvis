"""Dal'ın PC tarafı: programların dosyalarda saklanması, telefonla eşitlenmesi, tek pencerede çalışması, baştan onay,
sohbetten ve yapay zekâ aracından kullanım. Dilin kendisi: tests/js/dal.test.mjs."""
import asyncio
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from jarvis.config import Config
from jarvis.tools import dal, maker

SABAH = 'dal "Sabah"\nsaat 08:00 → hava → söyle "Günaydın."\n'
GECE = 'dal "Gece"\nsaat 23:30 → ses 10 → güç uyku\nkomut "backup.bat /q" → söyle "Yedek hazır."\n'


@pytest.fixture
def s(tmp_path):
    return dal.Store(tmp_path / "dallar")


# ------------------------------------------------------------- saklama
def test_programs_live_as_plain_files_and_can_be_edited_by_hand(s):
    assert s.items() == []
    assert s.save({"id": "sabah", "kod": SABAH, "at": 5, "acildi": 7, "cihaz": "pc"}) is True
    f = s.root / "sabah.dal"
    assert f.read_text(encoding="utf-8") == SABAH
    assert s.save({"id": "sabah", "kod": SABAH, "son": 99, "sonuc": "tamam", "kez": 1}) is False      # yalnız "son çalışma"
    it = s.get("sabah")
    assert (it["kod"], it["at"], it["acildi"], it["son"], it["kez"], it["cihaz"]) == (SABAH, 5, 7, 99, 1, "pc")
    f.write_text(SABAH.replace("08:00", "09:00"), encoding="utf-8")       # not defteriyle değiştirildi
    assert "09:00" in s.get("sabah")["kod"] and s.get("sabah")["at"] > 5
    (s.root / "Akşam İşi.dal").write_text('dal "Akşam"\nsöyle "a"\n', encoding="utf-8")
    assert {x["id"] for x in s.items()} == {"sabah", "aksam-isi"}
    f.unlink()
    assert s.get("sabah") is None
    assert [x["id"] for x in s.items(gone=True) if x.get("silindi")] == ["sabah"]


def test_bad_input_is_refused(s):
    for item in ({"id": "../kaç", "kod": SABAH}, {"id": "a", "kod": ""}, {"id": "a"}, {"id": "a", "kod": "x" * 50_000}, {}):
        with pytest.raises(ValueError):
            s.save(item)
    assert s.items() == [] and s.delete("yok") is False


def test_phone_and_pc_keep_the_newest_version(s):
    s.save({"id": "a", "kod": SABAH, "at": 100})
    s.save({"id": "b", "kod": GECE, "at": 100})
    items, changed = s.sync([{"id": "a", "kod": SABAH.replace("08:00", "07:00"), "at": 200}, {"id": "b", "kod": "eski", "at": 50},
                             {"id": "c", "kod": 'dal "C"\nsöyle "c"\n', "at": 10}, {"id": "../x", "kod": "y", "at": 999}, "bozuk"])
    by = {x["id"]: x for x in items}
    assert changed and "07:00" in by["a"]["kod"] and by["b"]["kod"] == GECE and set(by) == {"a", "b", "c"}
    items, changed = s.sync([{"id": "b", "silindi": True, "at": 300}])
    assert changed and {x["id"]: bool(x.get("silindi")) for x in items} == {"a": False, "b": True, "c": False}
    assert s.sync([{"id": "b", "silindi": True, "at": 300}])[1] is False                  # aynı haber ikinci kez iş açmaz


def test_only_one_window_runs_a_start(s):
    assert s.claim("sabah", "saat", 1000) is True
    assert s.claim("sabah", "saat", 1000) is False            # ikinci pencere, aynı an
    assert s.claim("sabah", "saat", 1500, gap=5000) is False  # yakın an da aynısıdır
    assert s.claim("sabah", "saat", 61_000) is True
    assert s.claim("gece", "saat", 1000) is True


# ------------------------------------------------------------- baştan onay
def test_approval_covers_only_what_the_code_says(s):
    assert dal.risky(SABAH) == ""
    assert "uyutur" in dal.risky(GECE) and "backup.bat /q" in dal.risky(GECE)
    s.save({"id": "gece", "kod": GECE})
    assert s.approved("gece", "system_power", {"action": "sleep"}) is False               # henüz sorulmadı
    s.approve("gece")
    assert s.approved("gece", "system_power", {"action": "sleep"}) is True
    assert s.approved("gece", "system_power", {"action": "shutdown"}) is False
    assert s.approved("gece", "run_command", {"command": "backup.bat /q"}) is True
    assert s.approved("gece", "run_command", {"command": "backup.bat /q & del x"}) is False
    assert s.approved("gece", "delete_file", {"path": "x"}) is False
    s.save({"id": "gece", "kod": GECE.replace("uyku", "kapat")})                          # program değişti: izin düşer
    assert s.approved("gece", "system_power", {"action": "shutdown"}) is False


# ------------------------------------------------------------- sohbet ve araç
class Hub:
    def __init__(self, answer):
        self.answer, self.calls = answer, []

    async def request(self, type, seconds, prefer="", **msg):
        self.calls.append((type, prefer, msg))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_sentences_go_to_the_open_window(monkeypatch):
    hub = Hub({"al": True, "ok": True, "text": "Kurdum, efendim."})
    monkeypatch.setattr(maker, "_hub", lambda ctx: (hub, "host"))
    screens = SimpleNamespace(get=lambda kind: {"dalli": True})
    go = lambda text, **k: asyncio.run(dal.direct(SimpleNamespace(screens=screens), text, None, **k))   # noqa: E731
    assert go("her sabah 8'de havayı söyle", phase=2)["text"] == "Kurdum, efendim."
    assert hub.calls[-1] == ("dal_match", "host", {"text": "her sabah 8'de havayı söyle", "faz": 2, "kaynak": ""})
    hub.answer = {"al": False}
    assert go("merhaba") is None
    hub.answer = RuntimeError("pencere yanıt vermedi")
    assert go("merhaba") is None
    n = len(hub.calls)
    assert go("  ") is None and go("x" * 500) is None
    screens.get = lambda kind: {"projects": ["Repulsor"]}     # eski sürüm pencere: sohbet beklemez
    assert go("her sabah 8'de havayı söyle") is None and len(hub.calls) == n
    screens.get = lambda kind: {}                             # yeni açılan pencere durumunu henüz bildirmedi: yine de sorulur
    hub.answer = {"al": True, "ok": True, "text": "Repulsor ekranda."}
    assert go("repulsor'u göster", phase=1)["text"] == "Repulsor ekranda." and len(hub.calls) == n + 1


def test_ai_tool_reports_the_windows_answer(monkeypatch):
    hub = Hub({"ok": False, "text": "Satır 2: “foo” diye bir pencere yok"})
    monkeypatch.setattr(maker, "_hub", lambda ctx: (hub, "host"))
    r = asyncio.run(dal.dal(islem="yaz", kod="foo"))
    assert r.ok is False and "Satır 2" in r.text and hub.calls[-1][0] == "dal_step"
    hub.answer = {"ok": True, "text": "“Sabah” dalı kaydedildi"}
    assert asyncio.run(dal.dal(islem="yaz", kod=SABAH)).ok is True
    monkeypatch.setattr(maker, "_hub", lambda ctx: (None, ""))
    assert "açık değil" in asyncio.run(dal.dal()).text


# ------------------------------------------------------------- sunucu
def test_endpoints_and_project_list(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    from jarvis.app import JarvisCore
    from jarvis.server.api import create_app
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    core = JarvisCore(cfg)
    seen, real = [], core.bus.emit

    async def emit(name, *a, **k):
        seen.append(name)
        return await real(name, *a, **k)
    monkeypatch.setattr(core.bus, "emit", emit)
    with TestClient(create_app(core), base_url="http://127.0.0.1:8765") as c:
        assert c.get("/api/dal").json() == {"items": []}
        assert c.post("/api/dal", json={"action": "yaz", "item": {"id": "sabah", "kod": SABAH}}).json() == {"ok": True}
        assert [x["id"] for x in c.get("/api/dal").json()["items"]] == ["sabah"] and seen.count("dal_changed") == 1
        assert c.post("/api/dal", json={"action": "yaz", "item": {"id": "..", "kod": "x"}}).status_code == 400
        assert c.post("/api/dal", json={"action": "bilinmeyen"}).status_code == 400
        al = {"action": "al", "id": "sabah", "tetik": "saat", "an": 1000}
        assert [c.post("/api/dal", json=al).json()["ok"] for _ in range(2)] == [True, False]
        assert c.post("/api/dal", json={"action": "izin", "id": "sabah"}).json() == {"ok": False}     # sorulacak riskli iş yok
        assert "dallar" not in [p["name"] for p in c.get("/api/projects").json()]                     # kayıtlı programlar proje değildir
        assert c.post("/api/dal", json={"action": "sil", "id": "sabah"}).json() == {"ok": True}
        assert c.get("/api/dal").json() == {"items": []}
        assert TestClient(c.app, client=("192.168.1.50", 5000)).get("/api/dal").status_code == 401
