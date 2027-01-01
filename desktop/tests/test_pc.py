"""PC kontrolü: sözler, pencere yerleşimi, araçlar (sahte bir bilgisayarda), dosya işleri ve ekran kaydı.
Gerçek Windows denemeleri test_pc_windows.py'de (yalnız Windows'ta çalışır)."""

import asyncio
import json
import time
import types
import zipfile
from pathlib import Path

import pytest

from jarvis.tools import load_all
from jarvis.tools.pc import arka, araclar, dosya, kayit, ortak, sistem, soz, win
from jarvis.tools.registry import ToolDef, registry

FIX = Path(__file__).parent / "fixtures"
SOZLER = json.loads((FIX / "pc_sozler.json").read_text(encoding="utf-8"))
load_all()


# ------------------------------------------------------------------ sahte bilgisayar
class Pencere:
    def __init__(self, n, title, process, rect, minimized=False):
        self.hwnd, self.title, self.process, self.rect, self.minimized, self.pid = n, title, process, rect, minimized, 1000 + n
        self.kip, self.ust = "", False

    @property
    def foreground(self):
        return arka.B.on is self


class Ses:
    def __init__(self, v=.4):
        self.v, self.m = v, 0

    def GetMasterVolumeLevelScalar(self): return self.v
    def SetMasterVolumeLevelScalar(self, v, _): self.v = v
    def SetMasterVolume(self, v, _): self.v = v
    def GetMute(self): return self.m
    def SetMute(self, m, _): self.m = m


class Sahte:
    """Windows'un yerine: pencereler, ses aygıtları, tema… bellekte"""
    GUC, PAKET = win.GUC, win.PAKET

    def __init__(self, ekranlar=((0, 0, 3440, 1400),)):
        self.ekranlar = list(ekranlar)
        self.L = [Pencere(i + 1, t, p, (100 * i, 50, 100 * i + 900, 700)) for i, (t, p) in enumerate(SOZLER["acik"])]
        self.on, self.jarvis, self.is_, self.ses, self.mik = self.L[0], False, [], Ses(), Ses(1)
        self.cikis = [{"id": "a", "ad": "Hoparlör (Realtek)", "secili": True}, {"id": "b", "ad": "Kulaklık (JBL Tune)", "secili": False}, {"id": "c", "ad": "LG TV (NVIDIA High Definition Audio)", "secili": False}]
        self.oturum = {"Spotify": Ses(.8), "chrome": Ses(.5)}
        self.isik, self.tema, self.gecei, self.coz, self.radyolar = 70, False, False, (3440, 1440, 60), {"WiFi": True, "Bluetooth": False}
        self.med = {"ad": "Back in Black", "sanatci": "AC/DC", "uygulama": "Spotify", "caliyor": True, "yer": 40.0, "uzunluk": 255.0}
        self.coplu = (3, 5_000_000)

    def pencereler(self, hepsi=False): return sorted(self.L, key=lambda w: w is not self.on)
    def aktif(self): return self.on
    def jarvis_onde(self): return self.jarvis
    def alanlar(self): return self.ekranlar
    def durum(self, w): return {"w": w, "kutu": w.rect, "kip": w.kip}
    def yerine_koy(self, d): d["w"].rect, d["w"].kip = d["kutu"], d["kip"]
    def yerlestir(self, w, x, y, g, h): w.rect, w.kip = (x, y, x + g, y + h), ""; return True
    def odakla(self, w): self.on = w; return True
    def goster(self, w, kip): w.kip, w.minimized = kip, kip == "min"
    def kapat(self, w): self.L.remove(w)
    def ustte(self, w, acik): w.ust = acik
    def tus(self, ad, kez=1): self.is_.append(ad)
    def ses_aygitlari(self, giris=False): return self.cikis
    def ses_aygiti_sec(self, k): [a.update(secili=a["id"] == k) for a in self.cikis]
    def ana_ses(self): return self.ses
    def mikrofon(self): return self.mik
    def ses_oturumlari(self): return [{"ad": a, "pid": i + 5, "duzey": round(v.v * 100), "sessiz": bool(v.m), "caliyor": a == "Spotify", "_v": v} for i, (a, v) in enumerate(self.oturum.items())]

    def parlaklik(self, duzey=None):
        self.isik = self.isik if duzey is None else duzey
        return [self.isik]

    def karanlik(self, ac=None):
        self.tema = self.tema if ac is None else ac
        return self.tema

    def gece(self, ac=None):
        self.gecei = self.gecei if ac is None else ac
        return self.gecei

    def cozunurluk(self): return self.coz
    def cozunurlukler(self): return [(3440, 1440, 60), (1920, 1080, 60)]

    def cozunurluk_yap(self, w, h, hz=0, kalici=True):
        if (w, h) not in ((3440, 1440), (1920, 1080)):
            return "Ekran bu çözünürlüğü desteklemiyor."
        self.coz = (w, h, hz or 60)
        return ""

    def medya(self): return self.med

    def medya_yap(self, is_, sn=0):
        self.is_.append((is_, sn))
        return True

    def guc(self, is_, sn): self.is_.append((is_, sn)); return True
    def guc_plani(self, ad): return ad != "saver"
    def uyanik(self, ac=None): self.is_.append(("uyanik", ac)); return ac
    def ekran_kapat(self, sonra=0): self.is_.append("ekran_kapat")

    def radyo(self, tur, ac=None):
        self.radyolar[tur] = self.radyolar[tur] if ac is None else ac
        return self.radyolar[tur]

    def paket_ara(self, ad, n=8): return [{"ad": "Discord", "id": "Discord.Discord", "surum": "1.0"}] if "disc" in ad else []
    def paket_yap(self, is_, kimlik="", ad=""): self.is_.append((is_, kimlik)); return True, ""
    def paket_listesi(self, guncel=False): return [{"ad": "Steam", "id": "Valve.Steam", "surum": "1", "yeni": "2"}]
    def cop(self): return self.coplu

    def cop_bosalt(self):
        self.coplu = (0, 0)
        return True


class Ctx:
    """Onayları kaydeder ve yanıtlar; olaylar listede kalır"""
    def __init__(self, yanit=True, source="ui"):
        self.sorulan, self.yanit, self.source, self.olay = [], yanit, source, []
        self.bus = types.SimpleNamespace(emit_threadsafe=lambda t, **k: self.olay.append((t, k)), request_confirm=self._sor)

    async def _sor(self, baslik, ayrinti="", sure=90, **_):
        self.sorulan.append(baslik)
        return self.yanit

    async def confirm(self, baslik, ayrinti="", **_):
        return await self._sor(baslik, ayrinti)


@pytest.fixture
def pc(monkeypatch):
    b = Sahte()
    monkeypatch.setattr(arka, "B", b)
    monkeypatch.setattr(ToolDef, "available", lambda self: True)
    import jarvis.tools.computer.tools as ct
    puan = lambda q: max(1.0 if ortak.kucuk(q) == y else .86 if ortak.benzer(q, y) >= .84 else 0.0 for y in SOZLER["yuklu"])      # noqa: E731
    monkeypatch.setattr(ct, "app_index", lambda: types.SimpleNamespace(resolve=lambda q: (q, None, puan(q))))
    ortak.GERI.temizle()
    yield b
    ortak.GERI.temizle()


def cagir(ad, ctx=None, **a):
    return asyncio.run(registry.call(ad, a, ctx))


def de(s, ctx=None, faz=None):
    return asyncio.run(soz.yap(s, ctx, faz))


# ------------------------------------------------------------------ sözler
def test_sozler(pc):
    """Arayüzle ortak liste: her söz doğru araca, doğru değerlerle gider; komut olmayanlar yapay zekâya kalır"""
    has = soz.varmi()
    for s, bek in SOZLER["sozler"]:
        cikan = [[a["is"], a["a"]] for a in soz.coz(s, has)] or None
        assert cikan == bek, s


def test_kurallar_gercek_araclara_gider():
    """Kural dosyasındaki her araç, alan ve seçenek gerçekten var"""
    for r in soz._veri()["rules"]:
        t = registry.tools[r["is"]]
        P = t.parameters["properties"]
        for k, v in (r.get("a") or {}).items():
            assert k in P, (r["is"], k)
            if P[k].get("enum") and isinstance(v, str) and "$" not in v:
                assert v in P[k]["enum"], (r["is"], k, v)


def test_jarvis_ondeyken_kendi_pencereleri(pc):
    """“Pencereleri düzenle” Jarvis öndeyken Jarvis'in pencereleri içindir; başka program öndeyse o programın"""
    for s in ("pencereleri düzenle", "tam ekran yap", "aşağı kaydır", "yeni sekme", "bunu sağa al"):
        pc.jarvis = False
        assert soz.coz(s, soz.varmi(), 1), s
        pc.jarvis = True
        assert not soz.coz(s, soz.varmi()), s
    assert soz.coz("chrome'u sola al", soz.varmi())
    pc.jarvis = False                       # telefondan: önce telefonun kendi ekranı denenir
    assert not soz.coz("pencereleri düzenle", soz.varmi(), 1, True) and soz.coz("pencereleri düzenle", soz.varmi(), 2, True)


# ------------------------------------------------------------------ pencereler
def test_yerler():
    for s, y in [("sola", "left"), ("sağ üste", "top_right"), ("ekranın sol alt köşesine", "bottom_left"), ("sağ üçte bire", "right_third"), ("solda üçte ikiye", "left_two_thirds"), ("ortaya", "center"), ("bana", None)]:
        assert ortak.yer_bul(s) == y, s
    alan = (0, 0, 3440, 1400)
    assert ortak.kutu("left", alan) == (0, 0, 1720, 1400) and ortak.kutu("right", alan) == (1720, 0, 1720, 1400)
    assert ortak.kutu("center", alan) == (860, 0, 1720, 1400)            # çok geniş ekranda orta yarı
    for ad in ("columns", "rows", "grid", "main"):
        for n in range(1, 9):
            for a in (alan, (0, 0, 1920, 1040), (-1080, 0, 0, 1880)):
                K = ortak.duzen(ad, n, a)
                assert len(K) == n
                top = sum(w * h for _, _, w, h in K)
                assert n == 1 or abs(top - (a[2] - a[0]) * (a[3] - a[1])) < 8 * n * max(a[2] - a[0], a[3] - a[1]) / 100      # boşluk ve taşma yok
                assert all(a[0] <= x and a[1] <= y and x + w <= a[2] and y + h <= a[3] for x, y, w, h in K)


def test_pencere_araclari(pc):
    w = {p.process.lower().split(".")[0]: p for p in pc.L}
    assert "solda" in cagir("window_action", title="chrome'u", action="left").text and w["chrome"].rect == (0, 0, 1720, 1400)
    cagir("window_action", title="spotify", action="top_right")
    assert w["spotify"].rect == (1720, 0, 3440, 700) and pc.on is w["spotify"]
    assert "eski" in cagir("undo_last").text and w["spotify"].rect == (100, 50, 1000, 700)
    assert cagir("window_action", title="photoshop", action="left").ok is False
    assert "Tek ekran" in cagir("window_action", title="chrome", action="next_monitor").text
    pc.ekranlar = [(0, 0, 3440, 1400), (3440, 0, 5360, 1040)]
    cagir("window_action", title="chrome", action="next_monitor")
    assert w["chrome"].rect == (3440, 0, 4400, 1040)                    # ekrana oranı aynı kaldı
    r = cagir("arrange_windows", windows=["chrome:sola", "spotify:sağa"], monitor=1)
    assert r.ok and w["chrome"].rect == (0, 0, 1720, 1400) and w["spotify"].rect == (1720, 0, 3440, 1400) and pc.on is w["chrome"]
    cagir("arrange_windows", layout="columns", count=3, monitor=1)
    assert sorted(p.rect[2] - p.rect[0] for p in pc.L if p.rect[3] == 1400) == [1146, 1147, 1147]
    cagir("undo_last")
    assert w["chrome"].rect == (0, 0, 1720, 1400)
    cagir("window_action", title="gmail", action="close")
    assert pc.is_[-1] == "sekme_kapat" and w["chrome"] in pc.L          # sekme kapandı, tarayıcı değil
    cagir("window_action", title="discord", action="close")
    assert w["discord"] not in pc.L


# ------------------------------------------------------------------ ses, ekran, güç, ağ
def test_ses(pc):
    assert cagir("system_volume", action="up").text == "Ses yüzde 50." and round(pc.ses.v, 2) == .5
    assert cagir("system_volume", action="set", level=30).text == "Ses yüzde 30."
    assert cagir("system_volume", action="mute").ok and pc.ses.m == 1
    assert cagir("undo_last").text == "Ses yine yüzde 30." and pc.ses.m == 0
    assert "JBL" in cagir("system_volume", action="output", device="jbl kulaklığa").text and pc.cikis[1]["secili"]
    assert "LG TV" in cagir("system_volume", action="output", device="televizyon").text
    assert cagir("system_volume", action="output", device="bulaşık makinesi").ok is False
    assert cagir("system_volume", app="spotify'ın", action="down", step=20).text == "Spotify sesi yüzde 60."
    assert cagir("system_volume", app="müzik", action="set", level=25).text == "Spotify sesi yüzde 25." and round(pc.oturum["Spotify"].v, 2) == .25
    c = Ctx(False)
    assert cagir("system_volume", c, action="mic_mute").ok is False and pc.mik.m == 0 and c.sorulan


def test_ekran(pc):
    assert cagir("system_brightness", change=-30).text == "Parlaklık yüzde 40."
    assert cagir("system_display", action="dark_mode").text == "Karanlık temaya geçtim." and pc.tema
    assert "zaten" in cagir("system_display", action="dark_mode").text
    for s, b in [("full hd", (1920, 1080, 0)), ("4k", (3840, 2160, 0)), ("2560 1440 144 hertz", (2560, 1440, 144)), ("1920x1080 @ 60", (1920, 1080, 60)), ("hd", (1280, 720, 0))]:
        assert sistem.coz_oku(s) == b, s
    c = Ctx(False)                           # yanıt gelmezse ekran eski hâline döner
    assert "eski hâline" in cagir("system_display", c, action="resolution", value="full hd").text and pc.coz == (3440, 1440, 60)
    assert cagir("system_display", Ctx(), action="resolution", value="full hd").ok and pc.coz[:2] == (1920, 1080)
    assert cagir("system_display", Ctx(), action="resolution", value="8000x600").ok is False


def test_medya_guc_ag(pc):
    assert "Back in Black" in cagir("system_media", action="now_playing").text
    cagir("system_media", action="forward", seconds=30)
    assert pc.is_[-1] == ("seek", 70.0)
    assert "zaten" in cagir("system_media", action="play").text.lower()
    pc.med = None
    assert cagir("system_media", action="pause").text == "Şu an çalan bir şey yok."
    c = Ctx(False)
    assert cagir("system_power", c, action="shutdown").ok is False and ("shutdown", 20) not in pc.is_ and "kapanacak" in c.sorulan[0]
    r = cagir("system_power", Ctx(), action="shutdown", delay_seconds=600)
    assert r.text.startswith("10 dakika sonra kapanıyor") and pc.is_[-1] == ("shutdown", 600)
    assert cagir("system_power", Ctx(), action="sleep", delay_seconds=3600).text == "1 saat sonra bilgisayar uyuyacak."
    assert cagir("system_power", action="cancel").text == "İptal ettim." and not sistem._bekleyen
    assert cagir("system_power", action="performance").text == "Güç planı: Yüksek performans."
    assert cagir("system_network", action="bluetooth_on").text == "Bluetooth açık." and pc.radyolar["Bluetooth"]
    c = Ctx(False)
    assert cagir("system_network", c, action="wifi_off").ok is False and pc.radyolar["WiFi"]


def test_uygulama(pc):
    c = Ctx()
    assert cagir("app_manager", c, action="install", name="discord").text == "Discord kuruldu." and c.sorulan == ["Discord kurulacak"]
    assert cagir("app_manager", Ctx(False), action="uninstall", name="steam").text == "Kaldırmadım."
    assert cagir("app_manager", Ctx(), action="install", name="olmayan").ok is False


def test_saglik():
    o = {"cpu": 96, "ram": 88, "surec": [{"ad": "chrome", "cpu": 61, "ram": 6e9}, {"ad": "oyun", "cpu": 20, "ram": 3e9}], "disk": [("C:", 97, 2 ** 30)], "acik_gun": 12, "acilis": 14, "yenile": True,
         "pil": None, "isi": 0, "gpu": None}
    L = sistem.saglik(o)
    assert L[0][0] == "fail" and any("chrome" in b for _, b, _ in L) and any("14 program" in b for _, b, _ in L) and len(L) == 6
    assert sistem.saglik({**o, "cpu": 5, "ram": 30, "disk": [("C:", 40, 2 ** 38)], "acik_gun": 1, "acilis": 3, "yenile": False}) == []


# ------------------------------------------------------------------ cümleler uçtan uca
def test_cumle_yapilir(pc):
    r = de("Chrome'u sola, Spotify'ı sağa al")
    assert r.ok and pc.L[0].rect == (0, 0, 1720, 1400) and pc.L[1].rect == (1720, 0, 3440, 1400)
    r = de("karanlık moda geç, sesi 20 yap ve parlaklığı yarıya indir")
    assert r.text == "Karanlık temaya geçtim. Ses yüzde 20. Parlaklık yüzde 50." and pc.tema and pc.isik == 50
    assert de("geri al").text == "Parlaklık yine yüzde 70." and pc.isik == 70
    assert de("bana bir şiir yaz") is None
    c = Ctx(False)
    r = de("bilgisayarı kapat ve sesi kıs", c)
    assert r.ok is False and round(pc.ses.v, 2) == .2          # onaylanmayan adımda durur, sonrakini yapmaz


def test_baska_sistemde_sessiz(monkeypatch):
    monkeypatch.setattr(arka, "B", None)
    assert de("sesi kıs") is None


def test_dal_onayi(tmp_path):
    from jarvis.tools.dal import Store, risky
    kod = 'dal "Gece"\nsaat 23:00 → pc "Karanlık moda geç" → pc "Bilgisayarı uyut"\n'
    assert risky(kod) == "bilgisayara şunu yaptırır: Bilgisayarı uyut"
    s = Store(tmp_path)
    s.save({"id": "gece", "ad": "Gece", "kod": kod})
    assert not s.approved("gece", "pc_command", {"text": "Bilgisayarı uyut"})
    s.approve("gece")
    assert s.approved("gece", "pc_command", {"text": "Bilgisayarı uyut"}) and not s.approved("gece", "pc_command", {"text": "Bilgisayarı kapat"})


# ------------------------------------------------------------------ sohbet
@pytest.mark.asyncio
async def test_sohbetten(pc, tmp_path, monkeypatch):
    """Yazılan ya da söylenen komut yapay zekâya gitmeden yapılır; yanıt sohbete ve hafızaya düşer"""
    from jarvis.app import JarvisCore
    from jarvis.config import Config
    cfg = Config(workspace=str(tmp_path))
    cfg._path = tmp_path / "c.yaml"
    core = JarvisCore(cfg)
    core.bus.bind_loop(asyncio.get_running_loop())
    olay = []
    emit = core.bus.emit

    async def dinle(t, **k):
        olay.append((t, k))
        return await emit(t, **k)
    monkeypatch.setattr(core.bus, "emit", dinle)

    async def olmaz(*a, **k):
        raise AssertionError("yapay zekâya gitti")
    monkeypatch.setattr(core.agent, "_llm_loop", olmaz)
    assert await core.agent.handle("Chrome'u sol üçte bire al", source="ui") == "Gmail - Google Chrome sol üçte birde."
    assert [t for t, _ in olay if t.endswith("_message")] == ["user_message", "assistant_message"] and olay[-1][1]["ok"]
    assert core.memory.history("default", 2)[-1][1].startswith("Gmail")
    assert await core.agent.direct("bana bir repulsor yap", "ui") is None
    assert await core.agent.direct("sesi bulaşık makinesine ver", "voice") is None          # öyle bir ses aygıtı yok: söz yapay zekâya kalır


# ------------------------------------------------------------------ dosyalar
@pytest.fixture
def ev(tmp_path, monkeypatch):
    for a in ("İndirilenler", "Masaüstü"):
        (tmp_path / a).mkdir()
    monkeypatch.setattr(dosya, "klasor", lambda ad: tmp_path / {"indirilenler": "İndirilenler", "masaustu": "Masaüstü"}.get(ad, ad))
    for k in ("LOCALAPPDATA", "APPDATA"):              # Windows'ta pytest'in geçici klasörü AppData içindedir; orası korunan yer
        monkeypatch.setenv(k, str(tmp_path.parent / "program verisi"))
    ortak.GERI.temizle()
    return tmp_path


def test_indirilenleri_duzenle(pc, ev):
    d = ev / "İndirilenler"
    for i, ad in enumerate(["a.jpg", "b.PDF", "c.mp4", "oyun.exe", "x.bilinmeyen", "iniyor.crdownload", "desktop.ini"]):
        (d / ad).write_bytes(b"x" * (i + 1))
    c = Ctx()
    r = de("indirilenleri düzenle", c)
    assert r.ok and c.sorulan == ["İndirilenler içindeki 5 dosya klasörlere ayrılacak"]
    assert (d / "Resimler/a.jpg").exists() and (d / "Belgeler/b.PDF").exists() and (d / "Kurulumlar/oyun.exe").exists() and (d / "Diğer/x.bilinmeyen").exists()
    assert (d / "iniyor.crdownload").exists() and (d / "desktop.ini").exists()
    assert "zaten düzenli" in de("indirilenleri düzenle", Ctx()).text
    assert de("geri al").text == "5 dosyayı eski yerine koydum." and (d / "a.jpg").exists() and not (d / "Resimler").exists()
    assert de("indirilenleri düzenle", Ctx(False)).ok is False and (d / "a.jpg").exists()


def test_adlandir_geri_al(pc, ev):
    d = ev / "İndirilenler"
    for i, ad in enumerate(["3.jpg", "1.jpg", "2.jpg"]):
        (d / ad).write_text(ad)
        import os
        os.utime(d / ad, (1000 + i, 1000 + i))
    assert cagir("file_tasks", Ctx(), action="rename", path="indirilenler", name="Tatil", ext="jpg").ok
    assert [(d / f"Tatil {i}.jpg").read_text() for i in (1, 2, 3)] == ["3.jpg", "1.jpg", "2.jpg"]
    cagir("undo_last")
    assert sorted(p.name for p in d.iterdir()) == ["1.jpg", "2.jpg", "3.jpg"] and (d / "1.jpg").read_text() == "1.jpg"


def test_arsiv_kopya_arama(pc, ev):
    d = ev / "İndirilenler"
    (d / "Proje").mkdir()
    (d / "Proje/oku.txt").write_text("merhaba")
    z = dosya.zip_yap(d / "Proje")
    k, n = dosya.zip_ac(z)
    assert k.name == "Proje (2)" and n == 1 and (k / "oku.txt").exists()          # iç içe klasör açılmaz, eskisinin üstüne yazılmaz
    with zipfile.ZipFile(d / "kotu.zip", "w") as f:
        f.writestr("../../disari.txt", "x")
    assert cagir("file_tasks", action="unzip", path=str(d / "kotu.zip")).ok is False and not (ev / "disari.txt").exists()
    for ad in ("film.bin", "film kopya.bin"):
        (d / ad).write_bytes(b"q" * 90_000)
    (d / "baska.bin").write_bytes(b"w" * 90_000)
    r = cagir("file_tasks", Ctx(), action="duplicates")
    assert "1 dosyanın kopyası" in r.text
    assert dosya.bul("FİLM kopya", ev) == [str(d / "film kopya.bin")]
    assert cagir("file_tasks", Ctx(), action="new_folder", name="Ödevler 2026").ok and (ev / "Masaüstü/Ödevler 2026").is_dir()
    assert de("masaüstüne Ders Notları adında klasör aç", Ctx()).ok and (ev / "Masaüstü/Ders Notları").is_dir()


def test_sistem_klasoru_korunur(pc):
    assert dosya.korunan(Path.home()) and dosya.korunan(Path(Path.cwd().anchor))
    assert cagir("file_tasks", Ctx(), action="organize", path=str(Path.home())).ok is False


def test_cop_ve_gecici(pc, ev, monkeypatch):
    c = Ctx()
    assert de("çöp kutusunu boşalt", c).ok and c.sorulan and pc.coplu == (0, 0)
    assert de("çöp kutusunu boşalt", c).text == "Geri dönüşüm kutusu boş."
    g = ev / "gecici"
    g.mkdir()
    import os
    for ad, gun in (("eski.tmp", 5), ("yeni.tmp", 0), ("_MEI123", 9)):
        (g / ad).write_bytes(b"0" * 2_000_000)
        os.utime(g / ad, (time.time() - gun * 86400,) * 2)
    monkeypatch.setattr(dosya, "gecici_yerler", lambda: [g])
    assert "1,9 MB yer açtım" in de("geçici dosyaları temizle", Ctx()).text
    assert sorted(p.name for p in g.iterdir()) == ["_MEI123", "yeni.tmp"]


# ------------------------------------------------------------------ Windows yazıları (saf çözücüler)
def test_windows_ciktilari():
    t = ("Ad              Kimlik            Sürüm   Kullanılabilir Kaynak\n----------------------------------------------------------\n"
         "Google Chrome   Google.Chrome     120.0   121.0          winget\nVisual Studio…  Microsoft.VSCode  1.90    1.95           winget\n2 yükseltme kullanılabilir.\n")
    assert [x[1] for x in win.tablo(t)] == ["Google.Chrome", "Microsoft.VSCode"]
    v = bytes.fromhex("43424100") + bytes(40)
    assert win.gece_veri(v, True) is None or isinstance(win.gece_veri(v, True), bytes)        # tanınmayan veri bozulmaz
    S = [[(10, 10, 60, 20, "Dosya"), (80, 10, 60, 20, "Düzen")], [(300, 400, 50, 24, "Mesaj"), (355, 400, 70, 24, "gönder")]]
    assert araclar.satirda_bul("düzen", S)[:3] == (110, 20, "Düzen") and araclar.satirda_bul("mesaj gönder", S)[2] == "Mesaj gönder"
    assert araclar.satirda_bul("yazdır", S) is None


# ------------------------------------------------------------------ ekran kaydı (sahte ekran, gerçek kodlayıcı)
def test_ekran_kaydi(tmp_path, monkeypatch):
    av = pytest.importorskip("av")
    mss = pytest.importorskip("mss")
    import numpy as np

    class Ekran:
        monitors = [{"left": 0, "top": 0, "width": 2560, "height": 1080}] * 2
        n = 0

        def __enter__(self): return self
        def __exit__(self, *a): pass

        def grab(self, m):
            Ekran.n += 1
            a = np.zeros((m["height"], m["width"], 4), np.uint8)
            a[:, :(Ekran.n * 20) % m["width"]] = (200, 120, 30, 255)
            return types.SimpleNamespace(bgra=a.tobytes())
    for a in ("mss", "MSS"):                 # eski ve yeni sürümdeki ad
        monkeypatch.setattr(mss, a, Ekran, raising=False)
    k = kayit.Kayit()
    k.ac(tmp_path / "v" / "kayit.mp4", fps=10, imlec=lambda: (100, 100))
    with pytest.raises(RuntimeError):
        k.ac(tmp_path / "ikinci.mp4")
    time.sleep(1.2)
    yol, sn = k.kapat()
    assert not k.acik and 1 < sn < 4
    with av.open(str(yol)) as v:
        s = v.streams.video[0]
        kare = list(v.decode(s))
    assert (s.codec_context.width, s.codec_context.height) == (1920, 810) and len(kare) >= 3 and .8 < float(kare[-1].time) < 3.5
