"""Pencere yerleşimi, sesle tıklama, ekran kaydı, dosya işleri ve geri alma araçları."""

from __future__ import annotations

import asyncio
import re
import time
from pathlib import Path
from typing import Literal, Optional

from ..registry import ToolResult, tool
from . import arka, dosya
from .kayit import KAYIT
from .ortak import GERI, YER, YER_AD, benzer, boyut, duzen, kucuk, kutu, sade, sec, sure_soz, sure_yaz, yer_bul
from .sistem import panel

WIN = {"win32"}


# ------------------------------------------------------------------ pencereler
def pencere(ad: str, L: Optional[list] = None):
    """Söylenen adın penceresi; ad boşsa öndeki (Jarvis öndeyse arkasındaki)"""
    B, k = arka.B, kucuk(ad)
    if not k or re.fullmatch(r"(bu|şu|aktif|öndeki|açık)( olan)?( pencere(yi|si)?)?|bunu|şunu|onu|pencereyi?", k):
        return B.aktif()
    hepsi = benzer(ad, "jarvis") > .8
    L = B.pencereler(True) if hepsi else L if L is not None else B.pencereler()
    return sec(ad, L, lambda w: (w.title, w.process), .62)


def _alan(w=None) -> tuple[int, tuple]:
    """Pencerenin bulunduğu monitörün sırası ve çalışma alanı"""
    A = arka.B.alanlar()
    if w is None:
        return 0, A[0]
    l, t, r, b = w.rect
    x, y = (l + r) / 2, (t + b) / 2
    return next(((i, a) for i, a in enumerate(A) if a[0] <= x < a[2] and a[1] <= y < a[3]), (0, A[0]))


def _koy(isler: list[tuple], ne: str):
    """[(pencere, kutu)] yerleştirir; eski yerler geri alınabilir. İlk pencere önde kalır."""
    B = arka.B
    eski = [B.durum(w) for w, _ in isler]
    for w, (x, y, g, h) in reversed(isler):
        B.odakla(w)
        B.yerlestir(w, x, y, g, h)
    GERI.ekle(ne, lambda: [B.yerine_koy(d) for d in eski] and "Pencereler eski yerinde.")


PENCERE_IS = Literal["focus", "minimize", "maximize", "restore", "close", "fullscreen", "left", "right", "top", "bottom", "top_left", "top_right", "bottom_left", "bottom_right",
                     "left_third", "center_third", "right_third", "left_two_thirds", "right_two_thirds", "center", "snap_left", "snap_right", "next_monitor", "pin", "unpin",
                     "show_desktop", "restore_all", "minimize_others", "new_desktop", "next_desktop", "previous_desktop", "close_desktop"]
_KISA = {"show_desktop": ("masaustu", "Masaüstü."), "restore_all": ("hepsini_ac", "Pencereleri geri getirdim."), "new_desktop": ("yeni_masaustu", "Yeni sanal masaüstü."),
         "next_desktop": ("sonraki_masaustu", "Sonraki masaüstü."), "previous_desktop": ("onceki_masaustu", "Önceki masaüstü."), "close_desktop": ("masaustu_kapat", "Masaüstünü kapattım; pencereleri yandakine geçti.")}


@tool("""Tek pencere. title: uygulama ya da pencere adı ('chrome', 'spotify'); boşsa öndeki pencere. action: focus | minimize | maximize | restore | close | fullscreen (F11) |
yerleştirme: left, right, top, bottom, top_left…, left_third, center_third, right_third, left_two_thirds, right_two_thirds, center (çok geniş ekranda ortadaki yarı) |
next_monitor | pin (hep üstte) | unpin | minimize_others. Ada gerek olmayanlar: show_desktop | restore_all | new_desktop | next_desktop | previous_desktop | close_desktop
(sanal masaüstü). Birden çok pencereyi yerleştirmek için arrange_windows.""", category="apps", thread="computer", platforms=WIN)
def window_action(title: str = "", action: PENCERE_IS = "focus") -> str | ToolResult:
    B = arka.B
    if action in _KISA:
        B.tus(_KISA[action][0])
        return _KISA[action][1]
    w = pencere(title)
    if w is None:
        return ToolResult.error(f"{title} penceresi açık değil." if title else "Açık pencere yok.")
    ad = w.title[:60]
    if action == "focus":
        return f"{ad} önde." if B.odakla(w) else ToolResult.error(f"{ad} öne gelmedi.")
    if action == "close":
        if title and re.match(r"(chrome|msedge|firefox|brave|opera|vivaldi|chromium)", w.process, re.I) and benzer(title, "", w.process) < .8:
            B.odakla(w)                  # adı tarayıcının kendisi değil, açık sekmesi: “gmail'i kapat” bütün tarayıcıyı kapatmasın
            B.tus("sekme_kapat")
            return f"{re.split(r' [-–—] ', w.title)[0][:50]} sekmesini kapattım."
        B.kapat(w)
        return f"{ad} kapandı."
    if action in ("pin", "unpin"):
        B.ustte(w, action == "pin")
        if action == "pin":
            GERI.ekle(f"{ad} üstte", lambda: B.ustte(w, False) or f"{ad} artık üstte tutulmuyor.")
        return f"{ad} hep üstte kalacak." if action == "pin" else f"{ad} artık üstte tutulmuyor."
    if action == "fullscreen":
        B.odakla(w)
        B.tus("tam")
        return f"{ad} tam ekran."
    if action == "minimize_others":
        L = [x for x in B.pencereler() if x.hwnd != w.hwnd and not x.minimized]
        eski = [B.durum(x) for x in L]
        for x in L:
            B.goster(x, "min")
        GERI.ekle("pencereleri küçültme", lambda: [B.yerine_koy(d) for d in reversed(eski)] is not None and "Pencereleri geri getirdim.")
        return f"{ad} dışındaki {len(L)} pencereyi küçülttüm."
    eski = B.durum(w)
    geri = lambda: B.yerine_koy(eski) or f"{ad} eski yerinde."      # noqa: E731
    if action in ("minimize", "maximize", "restore"):
        B.goster(w, {"minimize": "min", "maximize": "max"}.get(action, "normal"))
        GERI.ekle(f"{ad} penceresi", geri)
        return f"{ad} {'küçüldü' if action == 'minimize' else 'büyüdü' if action == 'maximize' else 'eski boyutunda'}."
    i, alan = _alan(w)
    if action == "next_monitor":
        A = B.alanlar()
        if len(A) < 2:
            return ToolResult.error("Tek ekran bağlı.")
        yeni = A[(i + 1) % len(A)]
        l, t, r, b = w.rect
        ow, oh, yw, yh = alan[2] - alan[0], alan[3] - alan[1], yeni[2] - yeni[0], yeni[3] - yeni[1]
        g, h = min(yw, round((r - l) * yw / ow)), min(yh, round((b - t) * yh / oh))      # ekrana oranı aynı kalır
        x = yeni[0] + max(0, min(yw - g, round((l - alan[0]) * yw / ow)))
        y = yeni[1] + max(0, min(yh - h, round((t - alan[1]) * yh / oh)))
        B.odakla(w)
        B.yerlestir(w, x, y, g, h)
        if eski["kip"] == "max":
            B.goster(w, "max")
        GERI.ekle(f"{ad} penceresi", geri)
        return f"{ad} öteki ekranda."
    yer = {"snap_left": "left", "snap_right": "right"}.get(action, action)
    B.odakla(w)
    B.yerlestir(w, *kutu(yer, alan))
    GERI.ekle(f"{ad} penceresi", geri)
    return f"{ad} {YER_AD[yer]}."


@tool("""Açık pencereleri düzenler. layout: columns (yan yana) | rows (alt alta) | grid (ızgara) | main (ilki büyük; çok geniş ekranda ortada, ötekiler yanlarda) | cascade (üst üste
basamaklı) | auto. windows: sırayla pencere adları; boşsa ekrandaki bütün pencereler. Belirli yer istenirse 'ad:yer' yaz: ['chrome:left_two_thirds', 'spotify:top_right'].
monitor: 1, 2… count: en öndeki bu kadar pencere (0: hepsi).""", category="apps", thread="computer", platforms=WIN)
def arrange_windows(layout: Literal["auto", "columns", "rows", "grid", "main", "cascade"] = "auto", windows: list[str] | None = None, monitor: int = 0, count: int = 0) -> str | ToolResult:
    B, A = arka.B, arka.B.alanlar()
    acik = B.pencereler()
    yok, secilen, yerler = [], [], []
    for s in windows or []:
        ad, _, y = str(s).partition(":")
        w = pencere(ad.strip(), [x for x in acik if x.hwnd not in {v.hwnd for v in secilen}])
        if w is None:
            yok.append(ad.strip())
        else:
            secilen.append(w)
            yerler.append(yer_bul(y) if y.strip() else None)
    if windows and not secilen:
        return ToolResult.error(f"{', '.join(yok)} açık değil.")
    i = monitor - 1 if 0 < monitor <= len(A) else _alan(secilen[0] if secilen else B.aktif())[0]
    if not secilen:
        secilen = [w for w in acik if not w.minimized and _alan(w)[0] == i][:count if 0 < count < 10 else 9]
        yerler = [None] * len(secilen)
    if not secilen:
        return ToolResult.error("Düzenlenecek açık pencere yok.")
    genis = (A[i][2] - A[i][0]) > (A[i][3] - A[i][1]) * 2.1
    if layout == "auto":
        layout = "columns" if len(secilen) <= (4 if genis else 2) else "grid"
    bos = [w for w, y in zip(secilen, yerler) if y is None]
    K = iter(duzen(layout, len(bos), A[i]) if len(bos) == len(secilen) else [kutu(y, A[i]) for y in YER if y not in yerler and y in ("right", "left", "top_right", "bottom_right", "top_left", "bottom_left")])
    _koy([(w, kutu(y, A[i]) if y else next(K, kutu("center", A[i]))) for w, y in zip(secilen, yerler)], "pencere düzeni")
    nasil = {"columns": "yan yana", "rows": "alt alta", "grid": "ızgara düzeninde", "main": "biri büyük, ötekiler yanında", "cascade": "basamaklı"}[layout]
    return f"{len(secilen)} pencere {nasil if len(bos) == len(secilen) else 'istediğiniz yerlerde'}." + (f" {', '.join(yok)} açık değil." if yok else "")


# ------------------------------------------------------------------ sesle tıklama
_etiket: dict = {"zaman": 0.0, "oge": {}}
ETIKET_SN = 45


def etiketler() -> bool:
    return bool(_etiket["oge"]) and time.time() - _etiket["zaman"] < ETIKET_SN


def _tikla(x: int, y: int, nasil: str, ad: str, el=None):
    from ..computer import win32
    from ..computer.tools import _hint
    _hint(x, y, {"double": "double_click", "right": "right_click"}.get(nasil, "click"), el, "")
    win32.click(x, y, button="right" if nasil == "right" else "left", clicks=2 if nasil == "double" else 1)


@tool("""Ekranda YAZISINI söyleyerek tıklar: öğenin adını bulur (düğme, bağlantı, menü, sekme), yoksa ekrandaki yazıyı okur. text: 'Gönder', 'Dosya menüsü', 'Kaydet'.
action: click | double | right | labels (tıklanabilen her şeye numara koyar; sonra text='12' ile tıklanır) | hide (numaraları kaldır) | scroll_up | scroll_down | scroll_top | scroll_bottom.""",
      category="computer", thread="computer", platforms=WIN)
def click_text(text: str = "", action: Literal["click", "double", "right", "labels", "hide", "scroll_up", "scroll_down", "scroll_top", "scroll_bottom"] = "click") -> str | ToolResult:
    from ...overlay import OVERLAY
    from ..computer import uia, win32
    B = arka.B
    if action == "hide":
        _etiket["oge"] = {}
        OVERLAY.clear()
        return "Numaraları kaldırdım."
    w = B.aktif()
    if w is None:
        return ToolResult.error("Açık pencere yok.")
    if not w.foreground:
        B.odakla(w)
        time.sleep(.15)
    if action.startswith("scroll"):
        l, t, r, b = w.rect
        if action in ("scroll_top", "scroll_bottom"):
            win32.press_combo("ctrl+home" if action == "scroll_top" else "ctrl+end")
            return "Başa döndüm." if action == "scroll_top" else "Sona indim."
        win32.scroll(6 if action == "scroll_up" else -6, (l + r) // 2, (t + b) // 2)
        return "Yukarı kaydırdım." if action == "scroll_up" else "Aşağı kaydırdım."
    if action == "labels":
        L = sorted((e for e in uia.snapshot(w.hwnd, 400, 2.0).elements if e.interactive and not e.offscreen and e.enabled and e.rect[2] - e.rect[0] > 5), key=lambda e: (e.rect[1] // 24, e.rect[0]))[:150]
        if not L:
            return ToolResult.error("Bu pencerede numaralanacak bir şey görünmüyor; yazısını söyleyin, ekrandan okuyup tıklayayım.")
        _etiket.update(zaman=time.time(), oge=dict(enumerate(L, 1)))
        OVERLAY.clear()
        for i, e in _etiket["oge"].items():
            OVERLAY.text(e.rect[0], e.rect[1], str(i), seconds=ETIKET_SN)
        return f"{len(L)} yeri numaraladım; numarasını söyleyin."
    m = re.fullmatch(r"\s*(\d{1,3})\D{0,3}\s*", text or "")
    if m and etiketler():
        e = _etiket["oge"].get(int(m.group(1)))
        if e is None:
            return ToolResult.error(f"{m.group(1)} numara yok.")
        _etiket["oge"] = {}
        OVERLAY.clear()
        time.sleep(.05)
        _tikla(*e.center, action, e.name, e)
        return f"{e.name[:50] or m.group(1)} tıklandı."
    if not text.strip():
        return ToolResult.error("Neye tıklayayım?")
    q = re.sub(r"\s+(?:düğmesi|butonu|tuşu|bağlantısı|linki|menüsü|sekmesi|yazısı|simgesi|ikonu|seçeneği)(?:ne|na|nin|nın)?$", "", kucuk(text))

    def puan(e) -> float:
        return benzer(q, e.name) + (.05 if e.interactive else 0) - (.3 if not e.enabled else 0) - min(.1, max(0, len(e.name) - len(q)) / 400)
    L = uia.snapshot(w.hwnd, 600, 2.0).elements
    e = max((e for e in L if e.name), key=puan, default=None)
    if e is None or puan(e) < .72:                     # görünmeyenler: kaydırma gerektiren öğe
        G = uia.find(q, w.hwnd, 10)
        e = max(G, key=puan, default=None)
        if e is not None and (puan(e) < .72 or (e.offscreen and not uia.scroll_into_view(e))):
            e = None
    if e is not None:
        _tikla(*e.center, action, e.name, e)
        return f"{e.name[:60]} tıklandı."
    yer_ = _yazidan_bul(q, w.rect)
    if yer_:
        _tikla(yer_[0], yer_[1], action, yer_[2])
        return f"{yer_[2][:60]} tıklandı."
    return ToolResult.error(f"Ekranda “{text}” göremiyorum. “Numaraları göster” derseniz tıklanabilen her yere numara koyarım.")


def satirda_bul(q: str, satirlar: list[list[tuple[int, int, int, int, str]]]) -> Optional[tuple[int, int, str, float]]:
    """Okunan yazılarda aranan söz → (x, y, yazı, puan): ardışık sözcüklerin ortası"""
    n, en = max(1, len(sade(q).split())), None
    for s in satirlar:
        for i in range(len(s)):
            for k in {n, n + 1, max(1, n - 1)}:
                p = s[i:i + k]
                if len(p) < k:
                    continue
                yazi = " ".join(x[4] for x in p)
                a = benzer(q, yazi) if abs(len(sade(yazi)) - len(sade(q))) <= max(2, len(sade(q)) // 3) else 0
                if a > .72 and (en is None or a > en[3]):
                    en = ((p[0][0] + p[-1][0] + p[-1][2]) // 2, p[0][1] + p[0][3] // 2, yazi, a)
    return en


def _yazidan_bul(q: str, rect) -> Optional[tuple[int, int, str]]:
    """Ekran görüntüsündeki yazılardan: oyun, uzak masaüstü, resim gibi öğe ağacı olmayan pencereler"""
    import tempfile
    from PIL import ImageGrab
    l, t, r, b = rect
    yol = Path(tempfile.gettempdir()) / "jarvis-oku.png"
    try:
        im = ImageGrab.grab(bbox=(l, t, r, b), all_screens=True)
        kat = 2 if im.width < 1400 else 1              # küçük yazı büyütülünce daha doğru okunur
        im.resize((im.width * kat, im.height * kat)).save(yol)
        h = satirda_bul(q, arka.B.yazi_oku(str(yol)))
    except Exception:
        return None
    finally:
        yol.unlink(missing_ok=True)
    return (l + h[0] // kat, t + h[1] // kat, h[2]) if h else None


# ------------------------------------------------------------------ ekran kaydı
@tool("""Ekranı videoya kaydeder (MP4, sessiz). action: start | stop (durdurur, Videolar/Jarvis klasörüne kaydeder) | status. seconds: bu kadar sonra kendiliğinden durur (0: durdurulana dek).""",
      category="computer", thread="loop", platforms=WIN)
async def screen_record(action: Literal["start", "stop", "status"] = "start", seconds: int = 0, ctx=None) -> str | ToolResult:
    def bitti() -> str:
        yol, sn = KAYIT.kapat()
        panel(ctx, "list", "EKRAN KAYDI", id="kayit", items=[{"label": yol.name, "value": f"{sure_yaz(sn)} · {boyut(yol.stat().st_size)}", "note": str(yol.parent), "status": "done"}])
        return f"Ekran kaydı hazır: {sure_soz(sn)}, {boyut(yol.stat().st_size)}. Videolar klasöründeki Jarvis içinde."
    if action == "status":
        return f"Ekran kaydediliyor: {sure_yaz(KAYIT.sure)}." if KAYIT.suruyor else "Ekran kaydedilmiyor."
    if action == "stop":
        if not KAYIT.acik:
            return "Süren bir ekran kaydı yok."
        try:
            return await asyncio.to_thread(bitti)
        except RuntimeError as e:
            return ToolResult.error(str(e))
    if KAYIT.suruyor:
        return f"Ekran zaten kaydediliyor: {sure_yaz(KAYIT.sure)}."
    yol = dosya.klasor("videolar") / "Jarvis" / time.strftime("Ekran %Y-%m-%d %H.%M.%S.mp4")
    try:
        await asyncio.to_thread(KAYIT.ac, yol, 1, 25, seconds, getattr(arka.B, "imlec", None))
        if not seconds:
            return "Ekranı kaydediyorum. Bitince “kaydı durdur” deyin."
        while KAYIT.suruyor:                     # süreli kayıt: bitince kendisi haber verir
            await asyncio.sleep(.25)
        return await asyncio.to_thread(bitti) if KAYIT.acik else "Ekran kaydı bitti."
    except ImportError:
        return ToolResult.error("Video yazmak için 'av' paketi gerekli.")
    except RuntimeError as e:
        return ToolResult.error(str(e))


# ------------------------------------------------------------------ dosyalar
@tool("""Dosya işleri. path: klasör ya da dosya ('indirilenler', 'masaüstü', 'belgeler/Fatura', tam yol; boşsa İndirilenler). action: recent (son inenler) | open_last (son ineni aç) |
organize (türüne göre alt klasörlere ayır) | rename (name: 'Tatil' → Tatil 1.jpg, Tatil 2.jpg; ext: 'jpg') | zip | unzip (path: arşiv ya da 'son') | large (en büyük dosyalar) | folders (klasör boyutları) |
duplicates (birebir aynı dosyalar) | find (name) | new_folder (name) | open (klasörü aç) | bin_info | empty_bin (geri dönüşüm kutusunu boşalt) | clean_temp (eski geçici dosyalar).
Taşıma ve adlandırma undo_last ile geri alınır.""", category="files", thread="loop")
async def file_tasks(action: Literal["recent", "open_last", "organize", "rename", "zip", "unzip", "large", "folders", "duplicates", "find", "new_folder", "open", "bin_info", "empty_bin",
                                     "clean_temp"], path: str = "", name: str = "", ext: str = "", ctx=None) -> str | ToolResult:
    y = asyncio.to_thread

    def tablo(baslik: str, L: list[tuple[int, str]], kimlik: str):
        panel(ctx, "table", baslik, id=kimlik, columns=["Ad", "Boyut", "Yer"], rows=[[Path(p).name, boyut(b), str(Path(p).parent)] for b, p in L])

    async def onay(soru: str, ek: str) -> bool:
        return True if ctx is None else await ctx.confirm(soru, ek)
    if action in ("bin_info", "empty_bin", "clean_temp"):
        if action == "clean_temp":
            L = await y(dosya.gecici_eski)
            top = sum(b for _, b in L)
            if not L or top < 1_000_000:
                return "Temizlenecek eski geçici dosya yok."
            if not await onay(f"{boyut(top)} geçici dosya silinecek", "Yalnız iki gündür dokunulmamış olanlar. Geri alınamaz."):
                return ToolResult(text="Silmedim.", ok=False)
            return f"{boyut(await y(dosya.temizle, L))} yer açtım."
        B = arka.B
        if B is None:
            return ToolResult.error("Geri dönüşüm kutusuna bu sistemde erişemiyorum.")
        n, b = await y(B.cop)
        if not n:
            return "Geri dönüşüm kutusu boş."
        if action == "bin_info":
            return f"Geri dönüşüm kutusunda {n} öğe var, {boyut(b)}."
        if not await onay(f"Geri dönüşüm kutusundaki {n} öğe kalıcı olarak silinecek", f"{boyut(b)}. Geri alınamaz."):
            return ToolResult(text="Boşaltmadım.", ok=False)
        return f"Geri dönüşüm kutusunu boşalttım, {boyut(b)} yer açıldı." if await y(B.cop_bosalt) else ToolResult.error("Windows kutuyu boşaltmadı.")
    if action == "find":
        if not name.strip():
            return ToolResult.error("Hangi dosyayı arayayım?")
        L = await y(dosya.bul, name, dosya.yer(path) if path else None)
        if not L:
            return f"Adında “{name}” geçen dosya bulamadım."
        panel(ctx, "table", f"“{name}” ARAMASI", id="dosya-ara", columns=["Ad", "Klasör"], rows=[[Path(p).name, str(Path(p).parent)] for p in L[:30]])
        return ToolResult(text=f"{len(L)} sonuç. " + "\n".join(L[:12]), data={"paths": L})
    d = dosya.yer("" if action == "unzip" and re.fullmatch(r"\s*son.*|", path) else path)
    if action in ("recent", "open_last"):
        L = await y(dosya.son, d, 12)
        if not L:
            return f"{dosya.adi(d)} klasöründe dosya yok."
        if action == "open_last":
            return f"{await y(dosya.ac, L[0][0])} açılıyor."
        panel(ctx, "table", "SON İNENLER", id="son-inenler", columns=["Ad", "Boyut", "Ne zaman"], rows=[[p.name, boyut(b), time.strftime("%d.%m %H:%M", time.localtime(z))] for p, z, b in L])
        return "Son inenler: " + ", ".join(p.name for p, _, _ in L[:5]) + "."
    if action == "new_folder":
        ad = re.sub(r'[\\/:*?"<>|]', "-", name).strip()
        if not ad:
            return ToolResult.error("Klasörün adı ne olsun?")
        k = (dosya.yer(path, "masaustu") if path else dosya.klasor("masaustu")) / ad
        if k.exists():
            return f"{ad} klasörü zaten var."
        k.mkdir(parents=True)
        GERI.ekle(f"{ad} klasörü", lambda: k.rmdir() or f"{ad} klasörünü kaldırdım.")
        return f"{ad} klasörünü {dosya.adi(k.parent)} içinde açtım."
    if action == "unzip":
        if d.is_dir():
            son = next((p for p, _, _ in await y(dosya.son, d, 200) if re.search(r"\.(zip|tar|tgz|gz|bz2|xz)$", p.name, re.I)), None)
            if son is None:
                return ToolResult.error(f"{dosya.adi(d)} içinde açılacak arşiv yok.")
            d = son
        try:
            k, n = await y(dosya.zip_ac, d)
        except (ValueError, OSError) as e:
            return ToolResult.error(str(e))
        await y(dosya.ac, k)
        return f"{d.name} açıldı: {n} dosya, {k.name} klasöründe."
    if not d.exists():
        return ToolResult.error(f"{d} yok.")
    if action == "open":
        return f"{await y(dosya.ac, d) and dosya.adi(d)} açık."
    if action == "zip":
        z = await y(dosya.zip_yap, d)
        return f"{z.name} hazır, {boyut(z.stat().st_size)}, {z.parent.name} içinde."
    if not d.is_dir():
        d = d.parent
    if action in ("organize", "rename") and dosya.korunan(d):
        return ToolResult.error(f"{d} bir sistem klasörü; oradaki dosyalara topluca dokunmam.")
    if action == "organize":
        P = await y(dosya.plan, d)
        n = sum(len(v) for v in P.values())
        if not n:
            return f"{d.name} zaten düzenli."
        if not await onay(f"{d.name} içindeki {n} dosya klasörlere ayrılacak", ", ".join(f"{k} {len(v)}" for k, v in P.items()) + ". “Geri al” derseniz eski yerlerine döner."):
            return ToolResult(text="Dokunmadım.", ok=False)
        n, say, kalan = await y(dosya.duzenle, d)
        panel(ctx, "table", f"{d.name.upper()} DÜZENLENDİ", id="duzenle", columns=["Klasör", "Dosya"], rows=[[k, str(v)] for k, v in sorted(say.items(), key=lambda x: -x[1])])
        return f"{n} dosyayı {len(say)} klasöre ayırdım: {', '.join(f'{k} {v}' for k, v in say.items())}." + (f" {len(kalan)} dosya açık olduğu için yerinde kaldı." if kalan else "")
    if action == "rename":
        if not name.strip():
            return ToolResult.error("Dosyaların yeni adı ne olsun?")
        n = len([p for p in dosya._dosyalar(d) if not ext or p.suffix.lower().lstrip(".") in ext.lower().replace(" ", "").replace(".", "").split(",")])
        if not n:
            return ToolResult.error("Adı değişecek dosya yok.")
        if not await onay(f"{d.name} içindeki {n} dosyanın adı değişecek", f"Yeni ad: {name}. “Geri al” derseniz eski adlarına döner."):
            return ToolResult(text="Adlara dokunmadım.", ok=False)
        L = await y(dosya.adlandir, d, name, ext)
        return f"{len(L)} dosyayı adlandırdım: {L[0][1]} … {L[-1][1]}."
    if action in ("large", "folders"):
        L = await y(dosya.buyukler if action == "large" else dosya.klasorler, d if path else Path.home())
        if not L:
            return "Büyük dosya bulamadım."
        tablo("YER KAPLAYANLAR", L, "buyuk")
        return f"En çok yer kaplayanlar: {', '.join(f'{Path(p).name} {boyut(b)}' for b, p in L[:5])}. Listesi ekranda."
    L = await y(dosya.kopyalar, d if path else dosya.klasor("indirilenler"))
    if not L:
        return "Birebir aynı dosya yok."
    bos = sum(b * (len(g) - 1) for b, g in L)
    panel(ctx, "table", "AYNI DOSYALAR", id="kopya", columns=["Ad", "Boyut", "Kopya", "Yerler"], rows=[[Path(g[0]).name, boyut(b), str(len(g)), " · ".join(Path(x).parent.name for x in g[:4])] for b, g in L[:40]])
    return ToolResult(text=f"{len(L)} dosyanın kopyası var, toplam {boyut(bos)} boşa gidiyor. Listesi ekranda; hangilerini sileceğimi söyleyin.", data={"groups": [[b, g] for b, g in L[:60]]})


# ------------------------------------------------------------------ geri alma ve tek cümle
@tool("Jarvis'in PC'de son yaptığı değişikliği geri alır: pencere yeri, ses, tema, parlaklık, düzenlenen/adlandırılan dosyalar, açılış ayarı… Kullanıcı 'geri al', 'eski haline getir' deyince kullan.",
      category="system", thread="computer")
def undo_last() -> str:
    return GERI.al() or "Geri alınacak bir değişiklik yok."


@tool("""Kısa bir PC komutunu Türkçe cümlesiyle hemen yapar: 'chrome'u sola, spotify'ı sağa al', 'sesi kulaklığa ver', 'karanlık moda geç', 'parlaklığı 60 yap', '30 saniye ileri sar',
'ekranı kaydet', 'indirilenleri düzenle', 'gönder düğmesine tıkla', 'yeni sekme', '10 dakika sonra bilgisayarı kapat'. Kullanıcının sözü bunlara benziyorsa aynen ver; tanımazsa söyler,
o zaman öteki araçları kullan.""", category="system", thread="loop")
async def pc_command(text: str, ctx=None) -> ToolResult:
    from . import soz
    r = await soz.yap(text, ctx)
    return r if r is not None else ToolResult.error("Bu cümleyi hazır komut olarak tanımıyorum; uygun aracı kullan.")
