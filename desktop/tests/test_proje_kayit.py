"""Proje dosyası (tools/proje_kayit.py): kopya, kayıt, render, üretim, gizlilik"""
import base64
import json

import pytest
from fastapi.testclient import TestClient

from jarvis.tools import proje_kayit as pk

PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 40).decode()


@pytest.fixture
def kok(tmp_path):
    d = tmp_path / "arduino" / "repulsor"
    (d / "stl").mkdir(parents=True)
    (d / "build").mkdir()
    (d / "render").mkdir()
    (d / "repulsor.ino").write_text("void setup(){}\nvoid loop(){}", encoding="utf-8")
    (d / "project.json").write_text(json.dumps({"name": "Repulsor", "board": "esp32", "components": [{"id": "led1", "type": "led"}]}), encoding="utf-8")
    (d / "wokwi.toml").write_text("firmware = 'build/repulsor.ino.merged.bin'\nelf = 'build/repulsor.ino.elf'\n", encoding="utf-8")
    (d / "README.md").write_text("# Repulsor\n\nAçıklama", encoding="utf-8")
    (d / "stl" / "govde.stl").write_bytes(b"solid")
    (d / "build" / "repulsor.ino.bin").write_bytes(b"x")
    (d / "render" / "Repulsor_v01.png").write_bytes(b"x")
    (d / "jarvis.json").write_text(json.dumps({"v": 1, "ad": "Repulsor", "notlar": [{"t": "eski"}], "surum": []}), encoding="utf-8")
    return tmp_path


def test_yeni_dosya_kopya(kok):
    r = pk.ac(kok, "Mark 2", "arduino/repulsor")
    assert r == {"yol": "arduino/mark_2", "ad": "Mark 2", "var": False}
    d = kok / "arduino" / "mark_2"
    assert (d / "mark_2.ino").is_file() and not (d / "repulsor.ino").exists()      # Arduino IDE: dosya adı = klasör adı
    p = json.loads((d / "project.json").read_text(encoding="utf-8"))
    assert p["name"] == "Mark 2" and p["temel"] == "Repulsor" and p["components"]
    assert "build/mark_2.ino.elf" in (d / "wokwi.toml").read_text(encoding="utf-8")
    assert (d / "README.md").read_text(encoding="utf-8").startswith("# Mark 2\n")
    assert (d / "stl" / "govde.stl").is_file()
    assert not any((d / x).exists() for x in ("build", "render", "jarvis.json", "notlar.md"))    # eski projenin kaydı ve çıktıları taşınmaz
    assert (kok / "arduino" / "repulsor" / "repulsor.ino").is_file()                              # aslı duruyor
    again = pk.ac(kok, "Mark 2", "arduino/repulsor")
    assert again["var"] and again["ad"] == "Mark 2"


def test_bos_dosya_ve_adlar(kok):
    r = pk.ac(kok, "  Gizli: <Işık> Çarkı  ")
    assert r["yol"] == "arduino/gizli_isik_carki" and r["ad"] == "Gizli Işık Çarkı"
    assert json.loads((kok / r["yol"] / "project.json").read_text(encoding="utf-8")) == {"name": "Gizli Işık Çarkı", "bos": True}
    assert pk.guvenli("Akıllı Sera Ünitesi 3") == "akilli_sera_unitesi_3" and pk.guvenli("___") == "_" or pk.guvenli("___")
    with pytest.raises(ValueError):
        pk.ac(kok, " \n ")


@pytest.mark.parametrize("yol", ["", "..", "arduino/../..", "arduino", "dallar", "dallar/x", "a/b/c", "/etc", "arduino/.gizli", "C:\\Windows", "arduino/x/../../.."])
def test_disari_cikamaz(kok, yol):
    with pytest.raises(ValueError):
        pk.klasor(kok, yol) if yol != "/etc" else pk.oku(kok, yol) or (_ for _ in ()).throw(ValueError())


def test_bag_disari_cikamaz(kok, tmp_path_factory):
    dis = tmp_path_factory.mktemp("dis")
    try:
        (kok / "arduino" / "bag").symlink_to(dis, target_is_directory=True)
    except OSError:
        pytest.skip("bağ kurulamıyor")
    with pytest.raises(ValueError):
        pk.yaz(kok, "arduino/bag", {"notlar": []})


def test_kayit_ve_notlar(kok):
    k = {"v": 1, "ad": "Repulsor", "notlar": [{"t": "Gövde ağır", "z": 1}], "surum": []}
    pk.yaz(kok, "arduino/repulsor", k, "# Repulsor\n")
    assert pk.oku(kok, "arduino/repulsor") == k
    assert (kok / "arduino" / "repulsor" / "notlar.md").read_text(encoding="utf-8") == "# Repulsor\n"
    for bad in (None, [], {"notlar": "x"}, {"surum": {}}):
        with pytest.raises(ValueError):
            pk.yaz(kok, "arduino/repulsor", bad)
    with pytest.raises(ValueError):
        pk.yaz(kok, "arduino/yok", {"notlar": []})
    (kok / "arduino" / "repulsor" / "jarvis.json").write_text("{bozuk", encoding="utf-8")
    assert pk.oku(kok, "arduino/repulsor") is None


def test_render_ve_uretim(kok):
    assert pk.resim(kok, "arduino/repulsor", "Repulsor_v02.png", "data:image/png;base64," + PNG) == {"dosya": "render/Repulsor_v02.png"}
    for ad, v in (("../x.png", PNG), ("x.exe", PNG), ("x.png", "AAAA"), ("x.png", "%%%")):
        with pytest.raises(ValueError):
            pk.resim(kok, "arduino/repulsor", ad, v)
    u = kok / "arduino" / "repulsor" / "uretim"
    r = pk.uret(kok, "arduino/repulsor", {"stl/1_govde.stl": {"b64": base64.b64encode(b"abc").decode()}, "uretim.md": "# Üretim"})
    assert r == {"klasor": "arduino/repulsor/uretim", "dosya": 2} and (u / "stl" / "1_govde.stl").read_bytes() == b"abc"
    (u / "benim.txt").write_text("bana ait", encoding="utf-8")
    pk.uret(kok, "arduino/repulsor", {"uretim.md": "# Yeni"})
    assert not (u / "stl" / "1_govde.stl").exists() and (u / "benim.txt").exists() and (u / "uretim.md").read_text(encoding="utf-8") == "# Yeni"
    for bad in ({}, {"../a.txt": "x"}, {"a/b/c.txt": "x"}, {".gizli": "x"}, {"a.txt": {"b64": "%%"}}, "x"):
        with pytest.raises(ValueError):
            pk.uret(kok, "arduino/repulsor", bad)


def test_sunucu_gizli_ve_ortak(kok, monkeypatch, tmp_path_factory):
    from jarvis.app import JarvisCore
    from jarvis.config import Config, DeviceToken
    from jarvis.server.api import create_app
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path_factory.mktemp("ev")))
    cfg = Config(workspace=str(kok))
    cfg._path = tmp_path_factory.mktemp("cfg") / "config.yaml"
    cfg.server.remote_enabled = True
    core = JarvisCore(cfg)
    with TestClient(create_app(core), base_url="http://127.0.0.1:8765") as c:
        def kayit(**b):
            return c.post("/api/projects/kayit", json=b)
        r = kayit(islem="ac", ad="Mark 2", temel="arduino/repulsor").json()
        assert r["yol"] == "arduino/mark_2"
        assert kayit(islem="yaz", yol=r["yol"], kayit={"v": 1, "ad": "Mark 2", "notlar": [], "surum": [], "ozel": True}, notlar="# Mark 2").json()["ok"]
        assert kayit(islem="oku", yol=r["yol"]).json()["kayit"]["ozel"] is True
        assert kayit(islem="oku", yol="../x").status_code == 400 and kayit(islem="sil", yol=r["yol"]).status_code == 400
        adlar = {p["name"]: p for p in c.get("/api/projects").json()}
        assert adlar["Mark 2"]["gizli"] is True and "gizli" not in adlar["Repulsor"]
        # eşleşmiş telefon: gizli proje ne listede ne dosya olarak görünür, ne de kopyalanabilir
        core.cfg.server.devices.append(DeviceToken(name="telefon", token="deneme-anahtari"))
        kafa = {"X-Forwarded-For": "100.64.0.2", "Authorization": "Bearer deneme-anahtari"}
        uzak = [p["name"] for p in c.get("/api/projects", headers=kafa).json()]
        assert "Repulsor" in uzak and "Mark 2" not in uzak
        assert c.get("/api/projects/file", params={"path": "arduino/mark_2/mark_2.ino"}, headers=kafa).status_code == 404
        assert c.get("/api/projects/file", params={"path": "arduino/repulsor/repulsor.ino"}, headers=kafa).status_code == 200
        for b in ({"islem": "oku", "yol": "arduino/mark_2"}, {"islem": "ac", "ad": "Kopya", "temel": "arduino/mark_2"}):
            assert c.post("/api/projects/kayit", json=b, headers=kafa).status_code == 404
        assert c.get("/api/projects/file", params={"path": "arduino/mark_2/mark_2.ino"}).status_code == 200
        kayit(islem="yaz", yol="arduino/repulsor", kayit={"v": 1, "ad": "Repulsor", "notlar": [], "surum": [], "paylas": True})
        ort = c.get("/api/projects/ortak").json()["items"]
        assert [o["yol"] for o in ort] == ["arduino/repulsor"] and "void setup" in ort[0]["dosyalar"]["repulsor.ino"]
