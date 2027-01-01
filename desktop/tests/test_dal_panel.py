"""Dal panellerinin PC uçları: saklanan değerler, veri getirme/yollama, bilgisayarın durumu, karttan gelen satırlar."""

import asyncio
import http.server
import json
import os
import sys
import threading
import time
import types

import pytest
from fastapi.testclient import TestClient

from jarvis.app import JarvisCore
from jarvis.config import Config
from jarvis.server.api import create_app
from jarvis.tools import arduino, dal, dal_veri


@pytest.fixture
def uygulama(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path / "ev"))
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "ayar.yaml"
    core = JarvisCore(cfg)
    with TestClient(create_app(core), base_url="http://127.0.0.1:8765") as c:
        yield core, c


def iste(c, **b):
    r = c.post("/api/dal", json=b)
    assert r.status_code == 200, r.text
    return r.json()


class Uc(http.server.BaseHTTPRequestHandler):
    """Evdeki cihaz (ESP32) yerine geçen küçük sunucu"""
    gelen = []

    def _yaz(self, kod, tur, metin, **bas):
        b = metin.encode("utf-8")
        self.send_response(kod)
        for k, v in {"Content-Type": tur, "Content-Length": str(len(b)), **bas}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        if self.path == "/veri":
            return self._yaz(200, "application/json", json.dumps({"sicaklik": 23.4, "oda": {"ad": "Çalışma"}}))
        if self.path == "/git":
            return self._yaz(302, "text/plain", "", Location="/veri")
        if self.path.startswith("/kapi"):
            return self._yaz(302, "text/plain", "", Location=self.path.split("=", 1)[1])
        if self.path == "/sayfa":
            return self._yaz(200, "text/html; charset=utf-8", "<title>x</title><script>gizli()</script><p>Merhaba <b>dünya</b></p>")
        if self.path == "/dongu":
            return self._yaz(302, "text/plain", "", Location="/dongu")
        self._yaz(404, "text/plain", "yok")

    def do_POST(self):
        Uc.gelen.append((self.path, self.headers["Content-Type"], self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8")))
        self._yaz(200, "application/json", '{"oldu": true}')

    def log_message(self, *a):
        pass


@pytest.fixture(scope="module")
def cihaz():
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Uc)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{s.server_address[1]}"
    s.shutdown()


# ---------------------------------------------------------------- hafıza
def test_hafiza_en_son_yazilan_kazanir(tmp_path):
    h = dal_veri.Hafiza(tmp_path / "dallar")
    eski, degisen = h.birles({"su": {"ad": "su", "v": 2, "t": 100}})
    assert not eski and list(degisen) == ["su"]
    eski, degisen = h.birles({"su": {"ad": "su", "v": 1, "t": 50}})
    assert eski["su"]["v"] == 2 and not degisen
    h.birles({"alisveris": {"ad": "Alışveriş", "v": ["süt", {"m": "ekmek", "ok": True}], "t": 120}})
    eski, _ = h.birles({}, hepsi=True)
    assert set(eski) == {"su", "alisveris"} and eski["alisveris"]["ad"] == "Alışveriş"
    h.birles({"su": {"ad": "su", "t": 200, "x": 1}})
    assert h.oku()["su"]["x"] == 1 and "v" in h.oku()["su"]
    # yeni nesne aynı dosyayı okur
    assert dal_veri.Hafiza(tmp_path / "dallar").oku()["alisveris"]["v"][1]["m"] == "ekmek"


def test_hafiza_bozuk_ve_buyuk_girdi(tmp_path):
    h = dal_veri.Hafiza(tmp_path)
    _, d = h.birles({"../x": {"v": 1, "t": 1}, "a b": {"v": 1, "t": 1}, "iyi": {"v": 1, "t": 1}, "buyuk": {"v": "x" * 70000, "t": 1}, "yanlis": 5})
    assert list(d) == ["iyi"]
    assert h.birles("saçma") == ({}, {}) and h.birles(None, True)[0]["iyi"]["v"] == 1
    _, d = h.birles({"gelecek": {"v": 1, "t": 9e15}})
    assert d["gelecek"]["t"] < (time.time() + 300) * 1000              # saati bozuk cihaz değeri kilitleyemez
    h.birles({f"k{i}": {"v": i, "t": 1000 + i} for i in range(400)})
    h.birles({f"m{i}": {"v": i, "t": 2000 + i} for i in range(400)})
    assert len(h.oku()) == dal_veri.EN_COK
    (tmp_path / ".hafiza.json").write_text("{bozuk", encoding="utf-8")
    assert h.oku() == {}


def test_hafiza_ucu_ve_olay(uygulama):
    core, c = uygulama
    olay = []
    core.bus.subscribe(lambda e: olay.append(e)) if hasattr(core.bus, "subscribe") else None
    assert iste(c, action="hafiza", items={"su": {"ad": "su", "v": 3, "t": 10}}) == {"items": {}}
    assert iste(c, action="hafiza", items={}, hepsi=True)["items"]["su"]["v"] == 3
    assert (core.cfg.workspace_dir / "dallar" / ".hafiza.json").is_file()
    assert c.get("/api/dal").json()["items"] == []                    # hafıza dosyası program sayılmaz


# ---------------------------------------------------------------- getir / gönder
def test_getir(cihaz):
    r = dal_veri.getir(cihaz + "/veri")
    assert r["ok"] and r["veri"]["sicaklik"] == 23.4 and r["veri"]["oda"]["ad"] == "Çalışma"
    assert dal_veri.getir(cihaz + "/git")["veri"]["sicaklik"] == 23.4
    s = dal_veri.getir(cihaz + "/sayfa")
    assert "Merhaba dünya" in s["metin"] and "gizli" not in s["metin"] and "veri" not in s
    assert dal_veri.getir(cihaz + "/olmayan")["durum"] == 404 and not dal_veri.getir(cihaz + "/olmayan")["ok"]
    assert "yönlendiriyor" in dal_veri.getir(cihaz + "/dongu")["hata"]
    for kotu in ("ftp://a/b", "file:///etc/passwd", "merhaba", "http://"):
        assert not dal_veri.getir(kotu)["ok"]
    assert "ulaşılamadı" in dal_veri.getir("http://127.0.0.1:9", sure=3)["hata"]


def test_jarvisin_kendi_kapisina_gidilemez(cihaz):
    """Sunucu bu bilgisayardan gelen isteğe güvenir: program ya da yönlendirme onu kullanamaz"""
    for a in ("http://127.0.0.1:8765/api/stats", "http://localhost:8765/", "http://[::1]:8765/", "http://0.0.0.0:8765/", f"{cihaz}/kapi?y=http://127.0.0.1:8765/api/stats"):
        r = dal_veri.getir(a, kapi=8765, sure=3)
        assert not r["ok"] and "kendi adresine" in r["hata"], a
    assert "gönderilemez" in dal_veri.getir("http://169.254.169.254/latest")["hata"]


def test_gonder_bir_kez_sorar(uygulama, cihaz, monkeypatch):
    core, c = uygulama
    soru, yanit = [], [False, True]

    async def onay(baslik, ayrinti="", *a, **k):
        soru.append((baslik, ayrinti))
        return yanit.pop(0)
    monkeypatch.setattr(core.bus, "request_confirm", onay)
    iste(c, action="yaz", item={"id": "isik", "kod": 'dal "Işık"\ndüğme "Aç" → gönder "http://x/led" {"durum": "ac"}\n', "at": 5})
    Uc.gelen.clear()
    r = iste(c, action="getir", id="isik", url=cihaz + "/led", yontem="POST", govde={"durum": "aç"})
    assert r["hata"] == "onaylanmadı" and not Uc.gelen and "“Işık” programı 127.0.0.1" in soru[0][0] and "aç" in soru[0][1]
    for _ in range(3):
        assert iste(c, action="getir", id="isik", url=cihaz + "/led", yontem="POST", govde={"durum": "aç"})["veri"] == {"oldu": True}
    assert len(soru) == 2 and len(Uc.gelen) == 3 and json.loads(Uc.gelen[0][2]) == {"durum": "aç"}
    assert dal.Store(core.cfg.workspace_dir / "dallar").may_send("isik", "127.0.0.1")        # yeniden açılınca da hatırlanır
    assert not dal.Store(core.cfg.workspace_dir / "dallar").may_send("baska", "127.0.0.1")
    assert iste(c, action="getir", id="isik", url=cihaz + "/led", yontem="POST", govde="düz yazı")["ok"] and Uc.gelen[-1][1].startswith("text/plain")
    assert iste(c, action="getir", url=cihaz + "/veri")["veri"]["sicaklik"] == 23.4 and len(soru) == 2       # yalnız okumak sorulmaz


# ---------------------------------------------------------------- bilgisayarın durumu
def test_durum(monkeypatch):
    sayim = {"parlaklik": 0, "ses": 0}

    class B:
        @staticmethod
        def ana_ses():
            sayim["ses"] += 1
            return types.SimpleNamespace(GetMasterVolumeLevelScalar=lambda: .42, GetMute=lambda: 0)

        @staticmethod
        def parlaklik():
            sayim["parlaklik"] += 1
            return [70, 55]
        karanlik = staticmethod(lambda: True)
        gece = staticmethod(lambda: None)
        wifi_durum = staticmethod(lambda: {"ad": "Ev"})
        medya = staticmethod(lambda: {"ad": "Back in Black", "sanatci": "AC/DC", "caliyor": True, "yer": 12.4, "uzunluk": 255})

        @staticmethod
        def mikrofon():
            raise OSError("yok")
    from jarvis.tools.pc import arka
    monkeypatch.setattr(arka, "B", B)
    d, yer = dal_veri.Durum(), []

    async def pc(fn, *a):
        yer.append(a[0])
        return fn(*a)

    async def kos():
        r = await d.al(["sessiz", "ses", "karanlik", "calan", "parlaklik", "wifi", "gece", "mikrofon", "olmayan"], pc)
        assert r == {"ses": 42, "sessiz": False, "karanlik": True, "parlaklik": 70, "wifi": True,
                     "calan": {"ad": "Back in Black", "sanatci": "AC/DC", "caliyor": True, "sn": 12, "toplam": 255}}
        await asyncio.gather(*(d.al(["parlaklik", "ses"], pc) for _ in range(5)))
        assert sayim == {"parlaklik": 1, "ses": 1} and yer.count("ses") == 1       # monitöre her seferinde sorulmaz
    asyncio.run(kos())


def test_durum_windows_degilse_bos(uygulama):
    if sys.platform != "win32":
        assert iste(uygulama[1], action="durum", adlar=["ses", "karanlik"]) == {}


# ---------------------------------------------------------------- kart (seri port)
@pytest.mark.skipif(sys.platform == "win32", reason="sanal seri port")
def test_kart_satirlari(monkeypatch):
    serial = pytest.importorskip("serial")
    import pty
    usta, uc = pty.openpty()
    port = os.ttyname(uc)
    uyu = time.sleep
    monkeypatch.setattr(arduino.time, "sleep", lambda s: uyu(min(s, .1)))
    try:
        ilk = arduino.satirlar(port)
        for _ in range(60):
            if port in arduino._OPEN:
                break
            time.sleep(.05)
        time.sleep(.1)
        os.write(usta, "sıcaklık: 23.4\r\nnem: 51\r\nyarım".encode("utf-8"))

        def bekle(son, n):
            t, L = time.time() + 4, []
            while time.time() < t and len(L) < n:
                r = arduino.satirlar(port, son=son)
                L, son = L + r["satir"], r["son"]
                time.sleep(.05)
            return [s for _, s in L], son
        L, son = bekle(ilk["son"], 3)
        assert L == ["sıcaklık: 23.4", "nem: 51", "yarım"]                # satır sonu gelmeyen yazı da bekletilmez
        # kod yüklenirken port bırakılır, panel onu yeniden açmaz
        with arduino._yukleme(port):
            r = arduino.satirlar(port, son=son)
            assert r["mesgul"] and r["satir"] == [] and port not in arduino._OPEN
            with pytest.raises(RuntimeError):
                arduino._serial(port, 9600)
        arduino.satirlar(port, son=son)
        time.sleep(.3)
        # başka araç da aynı portu panelle birlikte kullanabilir
        t = threading.Timer(.15, lambda: os.write(usta, b"tamam\n"))
        t.start()
        monkeypatch.setattr(arduino.time, "sleep", uyu)
        yanit = arduino.serial_write("AC", port, read_seconds=.6)
        t.join()                                                          # kapanan dosya numarasına yazmasın
        assert "tamam" in yanit
        assert os.read(usta, 100).strip().endswith(b"AC")
        arduino._POMPA[port].soran = 0
        for _ in range(40):
            if port not in arduino._POMPA:
                break
            time.sleep(.05)
        assert port not in arduino._POMPA and port not in arduino._OPEN      # kimse sormayınca port boşalır
    finally:
        os.close(usta)
        os.close(uc)
    assert serial


def test_kart_yoksa_anlasilir_hata(uygulama, monkeypatch):
    def yok():
        raise RuntimeError("Bağlı bir kart bulamadım (seri port yok).")
    monkeypatch.setattr(arduino, "_port_bul", yok)
    assert iste(uygulama[1], action="kart", son=7) == {"satir": [], "son": 7, "hata": "Bağlı bir kart bulamadım (seri port yok)."}
