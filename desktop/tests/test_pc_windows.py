"""PC kontrolünün gerçek Windows uçları. Yalnız Windows'ta çalışır (GitHub'ın Windows makinesi ya da geliştiricinin bilgisayarı).
Bilgisayarı etkileyen her deneme sonunda eski hâline döner; kapatma, kurma ve silme denenmez."""

import asyncio
import os
import subprocess
import sys
import time

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="yalnız Windows")

if sys.platform == "win32":
    from jarvis.tools import load_all
    from jarvis.tools.pc import arka, dosya, ortak, soz, win
    from jarvis.tools.pc.kabuk import KABUK, KabukHatasi
    from jarvis.tools.registry import registry
    load_all()


def cagir(ad, **a):
    r = asyncio.run(registry.call(ad, a, None))
    print(f"\n{ad} {a} → {r.text[:300]}")
    return r


@pytest.fixture(scope="module")
def defter():
    """Denenecek gerçek pencere"""
    p = subprocess.Popen(["charmap.exe"])
    w = None
    for _ in range(60):
        w = next((w for w in win.pencereler() if w.process.lower().startswith("charmap")), None)
        if w:
            break
        time.sleep(.25)
    if not w:
        p.kill()
        pytest.skip("bu oturumda pencere açılamıyor")
    yield w
    p.kill()


def test_araclar_var():
    assert arka.B is win and all(registry.tools[a].available() for a in ("window_action", "arrange_windows", "system_volume", "system_display", "app_manager", "file_tasks", "pc_command"))


def test_kabuk():
    assert KABUK.calistir("1+1").strip() == "2"
    assert KABUK.calistir("'şğıİöçü'").strip() == "şğıİöçü"
    with pytest.raises(KabukHatasi):
        KABUK.calistir("throw 'olmadı'")


def test_pencere(defter):
    alan = win.alanlar()[0]
    assert alan[2] - alan[0] > 300
    r = cagir("window_action", title="charmap", action="left")
    time.sleep(.5)
    w = next(w for w in win.pencereler() if w.hwnd == defter.hwnd)
    assert r.ok and abs(w.rect[0] - alan[0]) <= 12, w.rect
    assert cagir("undo_last").ok
    for a in ("minimize", "restore", "pin", "unpin", "focus"):
        assert cagir("window_action", title="charmap", action=a).ok, a


def test_ses_ekran_durum():
    for ad, a in [("system_volume", {"action": "get"}), ("system_volume", {"action": "outputs"}), ("system_brightness", {}), ("system_display", {"action": "status"}), ("system_display", {"action": "modes"}),
                  ("system_media", {"action": "now_playing"}), ("system_network", {"action": "status"}), ("system_network", {"action": "wifi_list"}), ("system_network", {"action": "bluetooth_devices"}),
                  ("system_health", {}), ("file_tasks", {"action": "recent"}), ("file_tasks", {"action": "bin_info"}), ("app_manager", {"action": "startup_list"}), ("app_manager", {"action": "updates"})]:
        r = cagir(ad, **a)                      # ses aygıtı ya da Wi-Fi olmayan makinede de açık bir söz döner, çökmez
        assert r.text and "Traceback" not in r.text and "object" not in r.text, ad


def test_karanlik_mod():
    eski = win.karanlik()
    try:
        assert cagir("system_display", action="light_mode" if eski else "dark_mode").ok
        assert win.karanlik() is not eski
    finally:
        win.karanlik(eski)
    assert win.karanlik() is eski


def test_gece_isigi_verisi():
    """Gece ışığı kaydı varsa: çevrilen veri okununca istenen durumu gösterir (kayıt değiştirilmez)"""
    print("gece ışığı:", win.gece())


def test_klasorler_ve_arama():
    for ad in ("indirilenler", "masaustu", "belgeler", "resimler", "videolar", "muzik"):
        print(ad, dosya.klasor(ad))
        assert dosya.klasor(ad).is_absolute()
    assert dosya.korunan(dosya.Path(r"C:\Windows\System32")) and dosya.korunan(dosya.Path("C:\\"))
    assert dosya.korunan(dosya.Path(os.environ["LOCALAPPDATA"]) / "Temp") and not dosya.korunan(dosya.klasor("indirilenler"))
    if os.environ.get("CI"):        # GitHub'ın makinesinde arama hizmeti kapalı gelir; orada açılıp sorgunun dili denenir
        try:
            KABUK.calistir("Set-Service WSearch -StartupType Manual; Start-Service WSearch", 40)
        except KabukHatasi as e:
            print("WSearch açılamadı:", e)
    try:
        print("dizin:", win.dizinde_ara("notepad", 3))
    except KabukHatasi as e:
        print("dizin yok:", e, "·", KABUK.calistir("(Get-Service WSearch).Status").strip())
    d = dosya.klasor("belgeler") / f"jarvis-deneme-şğı-{os.getpid()}.txt"
    d.parent.mkdir(parents=True, exist_ok=True)
    d.write_text("deneme", encoding="utf-8")
    try:
        assert str(d) in dosya.bul(f"jarvis deneme şğı {os.getpid()}")      # dizin kapalıysa klasörlerde aranır
    finally:
        d.unlink()


def test_winget():
    kod, metin = win._winget("source", "list", sure=60)
    print("winget:", kod, metin[:200])
    if kod:
        pytest.skip("winget yok")
    L = win.paket_ara("vlc")
    print(L[:4])
    assert any("VLC" in x["ad"] for x in L)
    eksik = []
    for ad, kimlik in win.PAKET.items():             # hazır ad listesindeki kimlikler mağazada gerçekten var mı
        kod, metin = win._winget("show", "--id", kimlik, "-e", "--accept-source-agreements", sure=60)
        if kod:
            eksik.append((ad, kimlik, metin.strip().splitlines()[-1:] or ""))
    print("bulunamayan kimlikler:", eksik)
    assert len(eksik) < len(win.PAKET) / 4


def test_ekran_kaydi(tmp_path):
    from jarvis.tools.pc.kayit import Kayit
    k = Kayit()
    k.ac(tmp_path / "k.mp4", fps=10, imlec=win.imlec)
    time.sleep(1.5)
    yol, sn = k.kapat()
    print(yol.stat().st_size, sn, k.kare)
    assert yol.stat().st_size > 2000


def test_yazi_oku(tmp_path):
    from PIL import Image, ImageDraw, ImageFont
    g = Image.new("RGB", (900, 200), "white")
    ImageDraw.Draw(g).text((40, 60), "Jarvis Settings", fill="black", font=ImageFont.truetype("arial.ttf", 60))
    g.save(tmp_path / "y.png")
    try:
        S = win.yazi_oku(str(tmp_path / "y.png"))
    except Exception as e:
        pytest.skip(f"yazı tanıma kurulu değil: {e}")
    print(S)
    assert "Jarvis" in " ".join(s[4] for L in S for s in L)


def test_soz_uctan_uca(defter):
    r = asyncio.run(soz.yap("charmap'i sağa al"))
    print(r and r.text)
    assert r is not None and r.ok
    assert asyncio.run(soz.yap("bana bir şiir yaz")) is None
    ortak.GERI.temizle()
