"""Ses, parlaklık, ekran, medya, güç, ağ, uygulama kurma ve bilgisayar sağlığı araçları."""

from __future__ import annotations

import asyncio
import os
import re
import subprocess
import sys
import threading
import time
from typing import Literal, Optional

from ..registry import ToolResult, tool
from . import arka
from .kabuk import KabukHatasi
from .ortak import GERI, benzer, boyut, kucuk, sade, sec, sure_soz, sure_yaz

WIN = {"win32"}


def panel(ctx, tur: str, baslik: str, **alan):
    """Sonucu ekranda panel olarak gösterir (telefondan istendiyse telefonda)"""
    bus = getattr(ctx, "bus", None)
    if bus is not None:
        from .. import panels
        bus.emit_threadsafe("panel_show", panel=panels.normalize(tur, baslik, **alan), prefer="remote" if getattr(ctx, "source", "") == "ios" else "host")


# ------------------------------------------------------------------ ses
_AYGIT = [(r"kulakl|headphone|headset|earphone|airpod|buds", r"kulakl|headphone|headset|earphone|airpod|buds|wh-|wf-|arctis|hyperx|jbl|hands-free|freebuds|soundcore"),
          (r"hoparl|speaker|kolon", r"hoparl|speaker|kolon|soundbar"),
          (r"telev|\btv|hdmi|monit|ekran|displayport", r"\btv\b|hdmi|display audio|nvidia|amd high|monit|displayport|bravia|samsung|lg ")]


def aygit_bul(soz: str, L: list[dict]) -> Optional[dict]:
    """“kulaklık”, “televizyon”, “diğer” ya da aygıt adı → ses aygıtı"""
    k = kucuk(soz)
    if not k or not L:
        return None
    if re.match(r"(diğer|öbür|öteki|sonraki|başka)", k):
        i = next((i for i, a in enumerate(L) if a["secili"]), -1)
        return L[(i + 1) % len(L)] if len(L) > 1 else None
    a = sec(k, L, lambda x: x["ad"], .8)
    if a is None and " " in k:                 # “jbl kulaklığa” ↔ “Kulaklık (JBL Tune)”: sözcükler başka sırada
        a = next((x for x in L if all(benzer(w, x["ad"]) >= .78 for w in k.split())), None)
    if a:
        return a
    for soz_re, ad_re in _AYGIT:
        if re.search(soz_re, k):
            uyan = [x for x in L if re.search(ad_re, kucuk(x["ad"]))]
            return next((x for x in uyan if not x["secili"]), uyan[0] if uyan else None)
    return None


def oturum_bul(app: str, L: list[dict]) -> list[dict]:
    """“spotify”, “müzik”, “oyun”, “tarayıcı” → o uygulamanın ses oturumları"""
    k = sade(app)
    if re.match(r"(muzi|sark|parca)", k):        # çalan müzik uygulaması; yoksa ses çıkaran ilk program
        m = None
        try:
            m = arka.B.medya()
        except Exception:
            pass
        uyan = [s for s in L if m and m.get("uygulama") and benzer(m["uygulama"], s["ad"], s["ad"]) > .7]
        return uyan or [s for s in L if benzer("spotify", s["ad"], s["ad"]) > .9] or [s for s in L if s["caliyor"] and s["pid"]][:1]
    if re.match(r"(oyun|video|film|bu |bunu)", k):
        w = arka.B.aktif()
        return [s for s in L if w and sade(s["ad"]) == sade(re.sub(r"\.exe$", "", w.process, flags=re.I))]
    return [s for s in L if benzer(app, s["ad"], s["ad"]) >= .72]


def _yuzde(v) -> int:
    return max(0, min(100, int(v)))


@tool("""Ses. app boşsa bilgisayarın ana sesi; app verilirse yalnız o programın sesi ('spotify', 'müzik', 'oyun', 'chrome'…).
action: get | set (level 0-100) | up | down (step, vars. 10) | mute | unmute | apps (ses çıkaran programlar) | outputs (hoparlör/kulaklık listesi) |
output (device'a geç: 'kulaklık', 'hoparlör', 'televizyon', 'diğer' ya da aygıt adı) | mic_mute | mic_unmute | mic_level (level).""",
      category="system", thread="computer", platforms=WIN,
      confirm_if=lambda a: "Mikrofon kapanacak; sonra sizi duyamam, pencereden ya da telefondan açmanız gerekir." if a.get("action") == "mic_mute" else None)
def system_volume(action: Literal["get", "set", "up", "down", "mute", "unmute", "apps", "outputs", "output", "mic_mute", "mic_unmute", "mic_level"] = "get",
                  level: int | None = None, step: int = 10, app: str = "", device: str = "") -> str | ToolResult:
    B = arka.B
    if action in ("outputs", "output"):
        L = B.ses_aygitlari()
        if not L:
            return ToolResult.error("Açık bir ses çıkışı bulamadım.")
        if action == "outputs":
            return "Ses çıkışları: " + "; ".join(a["ad"] + (" (kullanılan)" if a["secili"] else "") for a in L)
        a, eski = aygit_bul(device, L), next((x for x in L if x["secili"]), None)
        if a is None:
            return ToolResult.error(f"“{device}” diye bir ses çıkışı bulamadım. Bağlı olanlar: " + ", ".join(x["ad"] for x in L) + ".")
        if a["secili"]:
            return f"Ses zaten {a['ad']} üzerinden geliyor."
        B.ses_aygiti_sec(a["id"])
        if eski:
            GERI.ekle("ses çıkışı", lambda: B.ses_aygiti_sec(eski["id"]) or f"Ses yine {eski['ad']} üzerinden.")
        return f"Ses artık {a['ad']} üzerinden."
    if action.startswith("mic_"):
        try:
            m = B.mikrofon()
        except OSError:
            return ToolResult.error("Takılı bir mikrofon bulamadım.")
        if action == "mic_level":
            m.SetMasterVolumeLevelScalar(_yuzde(level if level is not None else 80) / 100, None)
            return f"Mikrofon düzeyi yüzde {_yuzde(level if level is not None else 80)}."
        m.SetMute(int(action == "mic_mute"), None)
        return "Mikrofonu kapattım." if action == "mic_mute" else "Mikrofon açık."
    if action == "apps" or app:
        L = B.ses_oturumlari()
        if action == "apps":
            return "Ses çıkaran programlar: " + (", ".join(f"{s['ad']} yüzde {s['duzey']}{' (sessiz)' if s['sessiz'] else ''}" for s in L if s["pid"]) or "yok") + "."
        S = oturum_bul(app, L)
        if not S:
            return ToolResult.error(f"{app} şu an ses çıkarmıyor; sesi olan programlar: " + (", ".join(dict.fromkeys(s["ad"] for s in L if s["pid"])) or "yok") + ".")
        ad, cur = S[0]["ad"], S[0]["duzey"]
        if action == "get":
            return f"{ad} sesi yüzde {cur}{', kapalı' if S[0]['sessiz'] else ''}."
        eski = [(s["_v"], s["duzey"], s["sessiz"]) for s in S]
        GERI.ekle(f"{ad} sesi", lambda: [(v.SetMasterVolume(d / 100, None), v.SetMute(int(z), None)) for v, d, z in eski] and f"{ad} sesi yine yüzde {cur}.")
        if action in ("mute", "unmute"):
            for s in S:
                s["_v"].SetMute(int(action == "mute"), None)
            return f"{ad} sesini {'kapattım' if action == 'mute' else 'açtım'}."
        yeni = _yuzde(level if action == "set" and level is not None else cur + (step if action == "up" else -step if action == "down" else 0))
        for s in S:
            s["_v"].SetMasterVolume(yeni / 100, None)
            s["_v"].SetMute(0, None)
        return f"{ad} sesi yüzde {yeni}."
    try:
        v = B.ana_ses()
    except ImportError:
        return ToolResult.error("Ses denetimi için 'pycaw' paketi gerekli.")
    except OSError:
        return ToolResult.error("Bu bilgisayarda açık bir ses çıkışı yok.")
    cur, sessiz = round(v.GetMasterVolumeLevelScalar() * 100), bool(v.GetMute())
    if action == "get":
        return f"Ses yüzde {cur}{', ama kapalı' if sessiz else ''}."
    GERI.ekle("ses düzeyi", lambda: (v.SetMasterVolumeLevelScalar(cur / 100, None), v.SetMute(int(sessiz), None)) and f"Ses yine yüzde {cur}{', kapalı' if sessiz else ''}.")
    if action == "mute":
        v.SetMute(1, None)
        return "Sesi kapattım."
    v.SetMute(0, None)
    if action == "unmute" or (action == "up" and sessiz):
        return f"Ses açık, yüzde {cur}."
    yeni = _yuzde(level if action == "set" and level is not None else cur + (step if action == "up" else -step if action == "down" else 0))
    v.SetMasterVolumeLevelScalar(yeni / 100, None)
    return f"Ses yüzde {yeni}."


# ------------------------------------------------------------------ parlaklık ve ekran
@tool("Ekran parlaklığını okur ya da ayarlar: level 0-100 ya da change (+/- yüzde). Dizüstü ekranında ve DDC/CI destekleyen masaüstü monitörlerde çalışır.",
      category="system", thread="pool", platforms=WIN)
def system_brightness(level: int | None = None, change: int | None = None) -> str | ToolResult:
    B, L = arka.B, arka.B.parlaklik()
    if not L:
        return ToolResult.error("Bu ekranın parlaklığını değiştiremiyorum. Monitörün kendi menüsünden DDC/CI açılırsa yapabilirim.")
    if level is None and not change:
        return "Parlaklık yüzde " + " ve ".join(str(x) for x in L) + "."
    yeni, eski = _yuzde(level if level is not None else L[0] + change), L[0]
    if not B.parlaklik(yeni):
        return ToolResult.error("Ekran parlaklık isteğini kabul etmedi.")
    GERI.ekle("parlaklık", lambda: B.parlaklik(eski) and f"Parlaklık yine yüzde {eski}.")
    return f"Parlaklık yüzde {yeni}."


_COZ = {"fullhd": (1920, 1080), "1080": (1920, 1080), "2k": (2560, 1440), "qhd": (2560, 1440), "1440": (2560, 1440), "4k": (3840, 2160), "uhd": (3840, 2160),
        "2160": (3840, 2160), "hd": (1280, 720), "720": (1280, 720)}


def coz_oku(s: str) -> tuple[int, int, int]:
    """“1920x1080”, “2560 1440 144 hertz”, “full hd”, “4k” → (genişlik, yükseklik, Hz; 0: verilmedi)"""
    k = kucuk(s)
    hz = re.search(r"@\s*(\d{2,3})|(\d{2,3})\s*(?:hz|hertz)", k)
    k = re.sub(r"@\s*\d{2,3}|\d{2,3}\s*(?:hz|hertz)\S*", " ", k)
    m = re.search(r"(\d{3,4})\D{1,14}(\d{3,4})", k)
    w, h = (int(m.group(1)), int(m.group(2))) if m else next((v for a, v in _COZ.items() if a in re.sub(r"[^a-z0-9]", "", k)), (0, 0))
    return w, h, int(next(x for x in hz.groups() if x)) if hz else 0


@tool("""Ekran ayarları. action: dark_mode | light_mode (Windows teması) | night_light_on | night_light_off (göz yormayan sarımsı ışık) |
resolution (value: '2560x1440', 'full hd', '4k', isteğe bağlı '144 hz'; kullanıcı onaylamazsa kendiliğinden geri döner) | refresh_rate (value: 144) |
modes (ekranın desteklediği çözünürlükler) | extend | clone | pc_only | second_only (birden çok ekran) | wallpaper (value: resim yolu ya da 'son indirilen') | status.""",
      category="system", thread="loop", platforms=WIN)
async def system_display(action: Literal["status", "dark_mode", "light_mode", "night_light_on", "night_light_off", "resolution", "refresh_rate", "modes", "extend",
                                         "clone", "pc_only", "second_only", "wallpaper"] = "status", value: str = "", ctx=None) -> str | ToolResult:
    B, y = arka.B, asyncio.to_thread
    if action in ("dark_mode", "light_mode"):
        ac = action == "dark_mode"
        if await y(B.karanlik) == ac:
            return f"{'Karanlık' if ac else 'Açık'} tema zaten açık."
        await y(B.karanlik, ac)
        GERI.ekle("tema", lambda: B.karanlik(not ac) is not None and "Eski temaya döndüm.")
        return "Karanlık temaya geçtim." if ac else "Açık temaya geçtim."
    if action.startswith("night_light"):
        ac, once = action.endswith("_on"), await y(B.gece)
        if await y(B.gece, ac) is None:
            await y(_ayar_ac, "ms-settings:nightlight")
            return "Gece ışığını buradan değiştiremedim; Windows'un gece ışığı sayfasını açtım."
        if once is not None and once != ac:
            GERI.ekle("gece ışığı", lambda: B.gece(once) is not None and "Gece ışığı eski hâlinde.")
        return f"Gece ışığı {'açık' if ac else 'kapalı'}."
    if action in ("extend", "clone", "pc_only", "second_only"):
        ok = await y(B.yansit, {"extend": "extend", "clone": "clone", "pc_only": "pc", "second_only": "second"}[action])
        return {"extend": "Ekranları genişlettim.", "clone": "Görüntüyü iki ekrana da verdim.", "pc_only": "Yalnız ana ekran açık.",
                "second_only": "Yalnız ikinci ekran açık."}[action] if ok else ToolResult.error("Windows ekran düzenini değiştirmedi (ikinci ekran bağlı mı?).")
    if action == "wallpaper":
        from . import dosya
        p = next((a for a, _, _ in dosya.son(dosya.klasor("indirilenler"), 60) if dosya.TUR.get(a.suffix.lower()[1:]) == "Resimler"), None) \
            if re.search(r"son|last", kucuk(value)) else dosya.yer(value, "resimler")
        if p is None or not p.is_file():
            return ToolResult.error("Duvar kağıdı yapılacak resmi bulamadım.")
        return f"Duvar kağıdı {p.stem} oldu." if await y(B.duvar, str(p)) else ToolResult.error("Windows duvar kağıdını değiştirmedi.")
    w, h, hz = await y(B.cozunurluk)
    if action == "modes" or action == "status":
        ek = ""
        if action == "modes":
            L: dict[tuple, list] = {}
            for a, b, c in await y(B.cozunurlukler):
                L.setdefault((a, b), []).append(c)
            ek = " Seçenekler: " + "; ".join(f"{a}×{b} ({', '.join(map(str, sorted(c, reverse=True)))} Hz)" for (a, b), c in list(L.items())[:14]) + "."
        return f"Ekran {w}×{h}, {hz} Hz; tema {'karanlık' if await y(B.karanlik) else 'açık'}.{ek}"
    nw, nh, nhz = coz_oku(value)
    if action == "refresh_rate":
        m = re.search(r"\d{2,3}", value)
        nw, nh, nhz = w, h, int(m.group()) if m else 0
    if not nw or (action == "refresh_rate" and not nhz):
        return ToolResult.error("Hangi değere ayarlayayım? Örneğin 1920×1080 ya da 144 hertz.")
    if (nw, nh) == (w, h) and nhz in (0, hz):
        return f"Ekran zaten {w}×{h}, {hz} Hz."
    hata = await y(B.cozunurluk_yap, nw, nh, nhz, False)
    if hata:
        return ToolResult.error(f"{hata} (istenen: {nw}×{nh}{f', {nhz} Hz' if nhz else ''})")
    yeni = await y(B.cozunurluk)
    kalsin = ctx is None or await ctx.bus.request_confirm("Ekran ayarı böyle kalsın mı?", f"{yeni[0]}×{yeni[1]}, {yeni[2]} Hz. Yanıt gelmezse eski hâline döner.", 20)
    if not kalsin:
        await y(B.cozunurluk_yap, w, h, hz, False)
        return f"Ekranı eski hâline döndürdüm: {w}×{h}, {hz} Hz."
    await y(B.cozunurluk_yap, nw, nh, nhz, True)
    GERI.ekle("ekran çözünürlüğü", lambda: B.cozunurluk_yap(w, h, hz, True) or f"Ekran yine {w}×{h}, {hz} Hz.")
    return f"Ekran artık {yeni[0]}×{yeni[1]}, {yeni[2]} Hz."


def _ayar_ac(uri: str):
    os.startfile(uri)  # type: ignore[attr-defined]


# ------------------------------------------------------------------ medya
@tool("""Çalan müzik/video (Spotify, YouTube, VLC…). action: play | pause | play_pause | next | previous | stop | now_playing (ne çalıyor) |
forward | back (seconds, vars. 10) | restart (baştan) | seek (seconds: parçanın başından).""", category="system", thread="pool", platforms=WIN)
def system_media(action: Literal["play", "pause", "play_pause", "next", "previous", "stop", "now_playing", "forward", "back", "restart", "seek"] = "play_pause",
                 seconds: float = 10) -> str | ToolResult:
    B = arka.B
    try:
        m = B.medya()
    except (KabukHatasi, OSError, ValueError):
        m = None
    if action == "now_playing":
        if not m or not (m.get("ad") or "").strip():
            return "Şu an çalan bir şey yok."
        ne = f"{m['ad']}{' — ' + m['sanatci'] if m.get('sanatci') else ''}"
        yer = f", {sure_yaz(m['yer'])} / {sure_yaz(m['uzunluk'])}" if (m.get("uzunluk") or 0) > 1 else ""
        return f"{'Çalan' if m['caliyor'] else 'Duraklatılmış'}: {ne} ({m['uygulama']}{yer})."
    if not m:
        if action in ("pause", "stop", "forward", "back", "seek", "restart"):
            return "Şu an çalan bir şey yok."
        B.tus({"next": "nexttrack", "previous": "prevtrack"}.get(action, "playpause"))      # oynatıcı kendini Windows'a bildirmiyor: klavyenin medya tuşu
        return {"next": "Sonraki parçaya geçtim.", "previous": "Önceki parçaya döndüm."}.get(action, "Oynatmayı başlattım.")
    if action == "pause" and not m["caliyor"]:
        return "Zaten duraklatılmış."
    if action == "play" and m["caliyor"]:
        return "Zaten çalıyor."
    is_, sn = {"play_pause": ("toggle", 0), "forward": ("seek", m["yer"] + seconds), "back": ("seek", max(0, m["yer"] - seconds)), "restart": ("seek", 0),
               "seek": ("seek", seconds)}.get(action, (action, 0))
    if not B.medya_yap(is_, sn):
        if is_ == "seek":
            return ToolResult.error(f"{m['uygulama']} ileri ya da geri sarmaya dışarıdan izin vermiyor.")
        B.tus({"next": "nexttrack", "previous": "prevtrack", "stop": "mediastop"}.get(is_, "playpause"))
    return {"play": "Devam ediyor.", "pause": "Duraklattım.", "toggle": "Duraklattım." if m["caliyor"] else "Devam ediyor.", "next": "Sonraki parçaya geçtim.",
            "previous": "Önceki parçaya döndüm.", "stop": "Durdurdum.", "seek": f"{sure_yaz(sn)} konumundan sürüyor."}[is_]


# ------------------------------------------------------------------ güç
_GUC_SOZ = {"shutdown": "Bilgisayar kapanacak", "restart": "Bilgisayar yeniden başlayacak", "logoff": "Oturum kapanacak", "sleep": "Bilgisayar uyuyacak",
            "hibernate": "Bilgisayar hazırda bekletmeye geçecek"}
_bekleyen: dict[str, threading.Timer] = {}


def _guc_onay(a: dict) -> Optional[str]:
    s, sn = _GUC_SOZ.get(a.get("action") or ""), a.get("delay_seconds") or 0
    return s and f"{s}{f' ({sure_soz(sn)} sonra)' if sn > 20 else ''}."


@tool("""Güç. action: lock | screen_off (yalnız ekran kapanır) | screen_on | sleep | hibernate | shutdown | restart | logoff | cancel (bekleyen kapatmayı iptal) |
keep_awake (uyumasın, ekran kapanmasın) | allow_sleep | performance | balanced | saver (güç planı). delay_seconds: şu kadar saniye sonra (kapatma ve yeniden
başlatmada vars. 20); '10 dakika sonra kapat' = shutdown, 600.""", category="system", thread="computer", platforms=WIN, confirm_if=_guc_onay)
def system_power(action: Literal["lock", "screen_off", "screen_on", "sleep", "hibernate", "shutdown", "restart", "logoff", "cancel", "keep_awake", "allow_sleep",
                                 "performance", "balanced", "saver"], delay_seconds: int | None = None) -> str | ToolResult:
    B = arka.B
    sn = max(0, int(delay_seconds)) if delay_seconds is not None else 20 if action in ("shutdown", "restart") else 0
    if action == "cancel":
        n = [t.cancel() for t in _bekleyen.values() if t.is_alive()]
        _bekleyen.clear()
        return "İptal ettim." if B.guc("cancel", 0) or n else "Bekleyen bir kapatma yok."
    if action in ("keep_awake", "allow_sleep"):
        B.uyanik(action == "keep_awake")
        return "Ben açık olduğum sürece bilgisayar uyumayacak." if action == "keep_awake" else "Bilgisayar yine kendi ayarına göre uyuyacak."
    if action in B.GUC:
        return f"Güç planı: {B.GUC[action][1]}." if B.guc_plani(action) else ToolResult.error("Bu bilgisayarda o güç planı yok.")
    if action == "screen_on":
        B.ekran_ac()
        return "Ekran açık."
    if action in ("shutdown", "restart"):
        if not B.guc(action, sn):
            return ToolResult.error("Windows kapatma isteğini kabul etmedi.")
        return f"{sure_soz(sn)} sonra {'kapanıyor' if action == 'shutdown' else 'yeniden başlıyor'}. Vazgeçerseniz “kapatmayı iptal et” deyin."
    def yap():
        if action == "screen_off":
            B.ekran_kapat()
        else:
            B.guc(action, 0)
    if sn > 2:
        _bekleyen.pop(action, threading.Timer(0, int)).cancel()
        t = _bekleyen[action] = threading.Timer(sn, yap)
        t.daemon = True
        t.start()
        s = _GUC_SOZ.get(action, "ekran kapanacak" if action == "screen_off" else "ekran kilitlenecek")
        return f"{sure_soz(sn)} sonra {s[0].lower() + s[1:]}."
    if action in ("sleep", "hibernate"):       # yanıt söylenebilsin diye az sonra
        threading.Timer(3, yap).start()
    else:
        yap()
    return {"lock": "Ekranı kilitledim.", "screen_off": "Ekranı kapatıyorum; fareye dokununca açılır.", "logoff": "Oturumu kapatıyorum.", "sleep": "Bilgisayarı uyutuyorum.",
            "hibernate": "Bilgisayarı hazırda bekletmeye alıyorum."}[action]


# ------------------------------------------------------------------ ağ
async def hiz_olc(sure: float = 8.0) -> dict:
    """İndirme hızı (Mbit/s) ve gecikme (ms). Yalnız kullanıcı isteyince, Cloudflare'in herkese açık ölçüm sunucusuyla."""
    import httpx
    url = "https://speed.cloudflare.com/__down"
    async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "Mozilla/5.0"}) as c:
        g = []
        for _ in range(4):
            t = time.perf_counter()
            await c.get(url, params={"bytes": 0})
            g.append((time.perf_counter() - t) * 1000)
        say, bas = [0], time.perf_counter()

        async def cek():
            while time.perf_counter() - bas < sure:
                async with c.stream("GET", url, params={"bytes": 50_000_000}) as r:
                    r.raise_for_status()
                    async for b in r.aiter_raw():
                        say[0] += len(b)
                        if time.perf_counter() - bas >= sure:
                            return
        await asyncio.gather(*(cek() for _ in range(4)))
        return {"indirme": say[0] * 8 / 1e6 / (time.perf_counter() - bas), "gecikme": min(g[1:])}


def _yerel_ip() -> str:
    import socket
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))          # paket gitmez; yalnız hangi adaptörden çıkılacağı öğrenilir
            return s.getsockname()[0]
    except OSError:
        return ""


@tool("""Ağ. action: status (bağlı ağ, sinyal, IP) | wifi_on | wifi_off | wifi_list (çevredeki ağlar) | wifi_connect (name: daha önce bağlanılmış ağ; parola asla istenmez) |
bluetooth_on | bluetooth_off | bluetooth_devices | speed_test (internet hızı) | ip.""", category="system", thread="loop", platforms=WIN,
      confirm_if=lambda a: "Kablosuz ağ kapanacak; internet kesilirse yapay zekâ ve telefon bağlantısı da durur." if a.get("action") == "wifi_off" else None)
async def system_network(action: Literal["status", "wifi_on", "wifi_off", "wifi_list", "wifi_connect", "bluetooth_on", "bluetooth_off", "bluetooth_devices",
                                         "speed_test", "ip"] = "status", name: str = "", ctx=None) -> str | ToolResult:
    B, y = arka.B, asyncio.to_thread
    if action == "speed_test":
        try:
            r = await hiz_olc()
        except Exception as e:
            return ToolResult.error(f"Hız ölçülemedi: {type(e).__name__}.")
        panel(ctx, "stats", "İNTERNET HIZI", id="internet-hizi", items=[{"label": "İndirme", "value": f"{r['indirme']:.0f} Mbit/s", "max": 1000}, {"label": "Gecikme", "value": f"{r['gecikme']:.0f} ms"}])
        return f"İnternet hızı {r['indirme']:.0f} megabit, gecikme {r['gecikme']:.0f} milisaniye."
    if action in ("wifi_on", "wifi_off", "bluetooth_on", "bluetooth_off"):
        tur, ac = ("WiFi", "Wi-Fi") if action.startswith("wifi") else ("Bluetooth", "Bluetooth"), action.endswith("_on")
        once = await y(B.radyo, tur[0])
        if once is None:
            return ToolResult.error(f"Bu bilgisayarda {tur[1]} yok ya da Windows erişimi vermiyor.")
        if once == ac:
            return f"{tur[1]} zaten {'açık' if ac else 'kapalı'}."
        if await y(B.radyo, tur[0], ac) != ac:
            return ToolResult.error(f"{tur[1]} {'açılmadı' if ac else 'kapanmadı'}; Windows izin vermedi.")
        GERI.ekle(tur[1], lambda: B.radyo(tur[0], once) is not None and f"{tur[1]} yine {'açık' if once else 'kapalı'}.")
        return f"{tur[1]} {'açık' if ac else 'kapalı'}."
    if action == "bluetooth_devices":
        L = await y(B.bluetooth_aygitlar)
        return "Bluetooth aygıtları: " + "; ".join(a["ad"] + (" (bağlı)" if a["bagli"] else "") for a in L) if L else "Eşleşmiş Bluetooth aygıtı yok."
    if action == "wifi_list":
        try:
            L = await y(B.wifi_aglar)
        except PermissionError as e:
            await y(_ayar_ac, "ms-settings:privacy-location")
            return ToolResult.error(f"{e} Konum ayarını açtım; izin verince yeniden isteyin.")
        kayitli, bagli = set(await y(B.wifi_kayitli)), (await y(B.wifi_durum)).get("ad")
        if not L:
            return "Çevrede kablosuz ağ görünmüyor."
        panel(ctx, "table", "KABLOSUZ AĞLAR", id="wifi", columns=["Ağ", "Sinyal", "Durum"],
              rows=[[a["ad"], f"%{a['sinyal']}", "bağlı" if a["ad"] == bagli else "kayıtlı" if a["ad"] in kayitli else "parolalı" if a["sifreli"] else "açık ağ"] for a in L[:20]])
        return f"{len(L)} ağ var: " + ", ".join(f"{a['ad']} yüzde {a['sinyal']}{' (bağlı)' if a['ad'] == bagli else ' (kayıtlı)' if a['ad'] in kayitli else ''}" for a in L[:6]) + "."
    if action == "wifi_connect":
        kayitli = await y(B.wifi_kayitli)
        ad = sec(name, kayitli, lambda s: s, .72)
        if not ad:
            await y(_ayar_ac, "ms-availablenetworks:")
            return f"{name or 'Bu ağ'} kayıtlı değil. Ağ listesini açtım; parolayı oraya siz yazın, sonraki sefer ben bağlarım."
        hata = await y(B.wifi_baglan, ad)
        return ToolResult.error(f"{ad} ağına bağlanamadım: {hata}") if hata else f"{ad} ağına bağlandım."
    ip, w = await y(_yerel_ip), await y(B.wifi_durum)
    if action == "ip":
        return f"Yerel IP adresiniz {ip}." if ip else "Bir ağa bağlı değilsiniz."
    return (f"{w['ad']} ağına bağlısınız, sinyal yüzde {w['sinyal']}" if w else "Kabloyla bağlısınız" if ip else "Bir ağa bağlı değilsiniz") + (f"; yerel IP {ip}." if ip else ".")


# ------------------------------------------------------------------ uygulama kurma ve yönetme
DOKUNMA = {"system", "registry", "smss", "csrss", "wininit", "winlogon", "services", "lsass", "svchost", "dwm", "fontdrvhost", "sihost", "memory compression", "jarvis", "systemd",
           "init", "xorg", "jarvisconsole"}


def _surec_ad(ad: str) -> str:
    return re.sub(r"\.exe$", "", ad or "", flags=re.I)


def surecler(sn: float = .8) -> list[dict]:
    """Programlar (aynı adlı süreçler toplanmış) → [{ad, cpu (bilgisayarın yüzdesi), ram (bayt), n, pids}]"""
    import psutil
    P, cek = [], psutil.cpu_count() or 1
    for p in psutil.process_iter(["name", "memory_info"]):
        try:
            p.cpu_percent(None)
            P.append(p)
        except psutil.Error:
            continue
    time.sleep(sn)
    out: dict[str, dict] = {}
    for p in P:
        try:
            ad = _surec_ad(p.info["name"])
            if not ad or ad.lower() in ("system idle process", "idle"):
                continue
            d = out.setdefault(ad.lower(), {"ad": ad, "cpu": 0.0, "ram": 0, "n": 0, "pids": []})
            d["cpu"] += p.cpu_percent(None) / cek
            d["ram"] += p.info["memory_info"].rss if p.info["memory_info"] else 0
            d["n"] += 1
            d["pids"].append(p.pid)
        except psutil.Error:
            continue
    return list(out.values())


async def _onay(ctx, soru: str, ayrinti: str = "") -> bool:
    return True if ctx is None else await ctx.confirm(soru, ayrinti)


@tool("""Uygulama kurma ve yönetme (Windows Paket Yöneticisi). action: search | install | uninstall | update (name) | update_all | updates (yeni sürümü olanlar) | installed |
startup_list (açılışta başlayanlar) | startup_on | startup_off (name) | processes (en çok kaynak kullananlar) | kill (name: yanıt vermeyen programı sonlandırır).""",
      category="apps", thread="loop", platforms=WIN)
async def app_manager(action: Literal["search", "install", "uninstall", "update", "update_all", "updates", "installed", "startup_list", "startup_on", "startup_off",
                                      "processes", "kill"], name: str = "", ctx=None) -> str | ToolResult:
    B, y = arka.B, asyncio.to_thread
    if action == "processes":
        L = await y(surecler)
        en = sorted(L, key=lambda p: -p["ram"])[:10]
        panel(ctx, "table", "ÇALIŞAN PROGRAMLAR", id="surecler", columns=["Program", "İşlemci", "Bellek"], rows=[[p["ad"], f"%{p['cpu']:.0f}", boyut(p["ram"])] for p in en])
        c = max(L, key=lambda p: p["cpu"])
        return f"Belleği en çok kullananlar: {', '.join(p['ad'] + ' ' + boyut(p['ram']) for p in en[:4])}. İşlemciyi en çok kullanan: {c['ad']}, yüzde {c['cpu']:.0f}."
    if action == "kill":
        L = await y(surecler, .05)
        p = sec(name, [x for x in L if x["ad"].lower() not in DOKUNMA], lambda x: (x["ad"], x["ad"]), .72)
        if p is None:
            w = sec(name, await y(B.pencereler), lambda w: (w.title, w.process), .72)
            p = w and next((x for x in L if w.pid in x["pids"] and x["ad"].lower() not in DOKUNMA), None)
        if p is None:
            return ToolResult.error(f"{name} diye çalışan bir program bulamadım (Windows'un kendi süreçlerine dokunmam).")
        if not await _onay(ctx, f"{p['ad']} zorla kapatılacak", "Kaydedilmemiş işler kaybolur."):
            return ToolResult(text="Vazgeçtim, açık bıraktım.", ok=False)
        import psutil
        n = 0
        for pid in p["pids"]:
            try:
                psutil.Process(pid).kill()
                n += 1
            except psutil.NoSuchProcess:
                n += 1
            except psutil.Error:
                continue
        return f"{p['ad']} kapandı." if n else ToolResult.error(f"{p['ad']} için Windows izin vermedi (yönetici olarak çalışıyor).")
    if action.startswith("startup"):
        L = await y(B.acilis_listesi)
        if action == "startup_list":
            panel(ctx, "list", "AÇILIŞTA BAŞLAYANLAR", id="acilis", items=[{"label": a["ad"], "value": "açık" if a["acik"] else "kapalı", "status": "done" if a["acik"] else "skip"} for a in L])
            ac = [a["ad"] for a in L if a["acik"]]
            return f"Açılışta {len(ac)} program başlıyor: {', '.join(ac)}." if ac else "Açılışta kendiliğinden başlayan program yok."
        a, ac = sec(name, L, lambda a: (a["ad"], os.path.basename(a["komut"].strip('"').split(".exe")[0])), .72), action == "startup_on"
        if a is None and ac:
            from ..computer.tools import app_index
            _, giris, puan = app_index().resolve(name)
            if giris is None or puan < .8:
                return ToolResult.error(f"{name} diye bir program bulamadım.")
            komut = f'explorer.exe "{"shell:AppsFolder" + chr(92) if giris.kind == "appid" else ""}{giris.target}"'
            await y(B.acilis_ekle, giris.name, komut)
            GERI.ekle(f"{giris.name} açılışta başlasın", lambda: B.acilis_sil(giris.name) or f"{giris.name} açılışta başlamayacak.")
            return f"{giris.name} artık bilgisayar açılınca başlayacak."
        if a is None:
            return ToolResult.error(f"{name} açılışta başlayanlar arasında yok.")
        if a["acik"] == ac:
            return f"{a['ad']} zaten açılışta {'başlıyor' if ac else 'başlamıyor'}."
        try:
            await y(B.acilis_ayarla, a, ac)
        except PermissionError:
            return ToolResult.error(f"{a['ad']} bütün kullanıcılar için ayarlanmış; değiştirmek yönetici izni istiyor.")
        GERI.ekle(f"{a['ad']} açılış ayarı", lambda: B.acilis_ayarla(a, not ac) or f"{a['ad']} eski açılış ayarında.")
        return f"{a['ad']} bundan sonra açılışta {'başlayacak' if ac else 'başlamayacak'}."
    try:
        if action in ("updates", "installed"):
            L = await y(B.paket_listesi, action == "updates")
            if action == "updates":
                panel(ctx, "table", "UYGULAMA GÜNCELLEMELERİ", id="guncelleme", columns=["Uygulama", "Kurulu", "Yeni"], rows=[[p["ad"], p["surum"], p["yeni"]] for p in L[:40]] or [["Hepsi güncel", "", ""]])
                return f"{len(L)} uygulamanın yeni sürümü var: {', '.join(p['ad'] for p in L[:8])}." if L else "Bütün uygulamalar güncel."
            L = [p for p in L if not name or benzer(name, p["ad"]) > .6]
            return f"{len(L)} uygulama: " + ", ".join(p["ad"] for p in L[:60])
        if action == "update_all":
            L = await y(B.paket_listesi, True)
            if not L:
                return "Bütün uygulamalar güncel."
            if not await _onay(ctx, f"{len(L)} uygulama güncellenecek", ", ".join(p["ad"] for p in L[:12]) + ". Açık olanlar kapanıp açılabilir."):
                return ToolResult(text="Güncellemeyi yapmadım.", ok=False)
            _, son = await y(B.paket_yap, "upgrade")
            kalan = await y(B.paket_listesi, True)
            return f"{len(L) - len(kalan)} uygulama güncellendi." + (f" Güncellenemeyen: {', '.join(p['ad'] for p in kalan[:8])}." if kalan else "")
        if not name.strip():
            return ToolResult.error("Hangi uygulama?")
        if action == "search":
            L = await y(B.paket_ara, name)
            return "\n".join(f"{p['ad']} · {p['id']} · {p['surum']}" for p in L) or f"{name} bulunamadı."
        if action == "install":
            L = await y(B.paket_ara, name)
            p = L[0] if L else None
            if p is None:
                return ToolResult.error(f"{name} paket deposunda yok.")
            if not await _onay(ctx, f"{p['ad']} kurulacak", f"Kaynak: Windows Paket Yöneticisi, {p['id']} {p['surum']}."):
                return ToolResult(text="Kurmadım.", ok=False)
            ok, son = await y(B.paket_yap, "install", p["id"], p["ad"])
            return f"{p['ad']} kuruldu." if ok else ToolResult.error(f"{p['ad']} kurulamadı: {son}")
        p = sec(name, await y(B.paket_listesi), lambda p: p["ad"], .72)
        if p is None:
            return ToolResult.error(f"{name} kurulu görünmüyor.")
        if action == "uninstall":
            if not await _onay(ctx, f"{p['ad']} bilgisayardan kaldırılacak", ""):
                return ToolResult(text="Kaldırmadım.", ok=False)
            ok, son = await y(B.paket_yap, "uninstall", p["id"], p["ad"])
            return f"{p['ad']} kaldırıldı." if ok else ToolResult.error(f"{p['ad']} kaldırılamadı: {son}")
        ok, son = await y(B.paket_yap, "upgrade", p["id"], p["ad"])
        return f"{p['ad']} güncel." if ok else ToolResult.error(f"{p['ad']} güncellenemedi: {son}")
    except FileNotFoundError as e:
        return ToolResult.error(str(e))
    except subprocess.TimeoutExpired:
        return ToolResult.error("Paket yöneticisi çok uzun sürdü; birazdan yeniden deneyebilirim.")


# ------------------------------------------------------------------ bilgisayarın sağlığı
def saglik(o: dict) -> list[tuple[str, str, str]]:
    """Ölçümlerden bulgular → [(durum warn|fail|done, bulgu, öneri)], önemlisi önce. Saf mantık."""
    L = []
    cok = sorted(o["surec"], key=lambda p: -p["ram"])
    if o["cpu"] >= 80:
        c = max(o["surec"], key=lambda p: p["cpu"], default=None)
        L.append(("fail" if o["cpu"] >= 93 else "warn", f"İşlemci yüzde {o['cpu']:.0f} dolu" + (f", en çok {c['ad']} kullanıyor (yüzde {c['cpu']:.0f})" if c else ""), f"{c['ad']} kapatılırsa rahatlar" if c else ""))
    if o["ram"] >= 82:
        L.append(("fail" if o["ram"] >= 92 else "warn", f"Bellek yüzde {o['ram']:.0f} dolu; en çok {', '.join(p['ad'] + ' ' + boyut(p['ram']) for p in cok[:2])}", "kullanmadıklarınızı kapatabilirim"))
    for ad, dolu, bos in o["disk"]:
        if dolu >= 90 or bos < 10 * 2 ** 30:
            L.append(("fail" if dolu >= 96 or bos < 4 * 2 ** 30 else "warn", f"{ad} diski yüzde {dolu:.0f} dolu, {boyut(bos)} boş", "“geçici dosyaları temizle” ya da “yer kaplayan dosyaları göster” deyin"))
    g = o.get("gpu") or {}
    if g.get("isi", 0) >= 85:
        L.append(("warn", f"Ekran kartı {g['isi']} derece", "kasanın havalandırmasına bakın"))
    if o.get("isi", 0) >= 90:
        L.append(("warn", f"İşlemci {o['isi']:.0f} derece", "fan ve termal macuna bakın"))
    if o["acik_gun"] >= 7:
        L.append(("warn", f"Bilgisayar {o['acik_gun']:.0f} gündür yeniden başlamadı", "bir yeniden başlatma iyi gelir"))
    if o.get("acilis", 0) >= 10:
        L.append(("warn", f"Açılışta {o['acilis']} program başlıyor", "“açılış programlarını göster” deyin, gereksizleri kapatayım"))
    if o.get("yenile"):
        L.append(("warn", "Windows güncellemesi yeniden başlatma bekliyor", "uygun olunca yeniden başlatın"))
    p = o.get("pil")
    if p and p[0] < 15 and not p[1]:
        L.append(("fail", f"Pil yüzde {p[0]:.0f}", "şarja takın"))
    return sorted(L, key=lambda x: {"fail": 0, "warn": 1}.get(x[0], 2))


def olc() -> dict:
    import psutil
    psutil.cpu_percent(None)
    S = surecler(1.2)
    disk = []
    for d in psutil.disk_partitions(all=False):
        if "cdrom" in d.opts or not d.fstype or d.fstype in ("squashfs", "overlay"):
            continue
        try:
            u = psutil.disk_usage(d.mountpoint)
        except OSError:
            continue
        if u.total > 2 ** 30 and not any(a[3] == (u.total, u.free) for a in disk):
            disk.append((d.mountpoint.rstrip("\\"), u.percent, u.free, (u.total, u.free)))
    pil = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    isi = [x.current for L in (psutil.sensors_temperatures() if hasattr(psutil, "sensors_temperatures") else {}).values() for x in L if x.current]
    o = {"cpu": psutil.cpu_percent(None), "ram": psutil.virtual_memory().percent, "surec": S, "disk": [d[:3] for d in disk], "acik_gun": (time.time() - psutil.boot_time()) / 86400,
         "pil": (pil.percent, pil.power_plugged) if pil else None, "isi": max(isi) if isi else 0}
    for ad, fn in (("gpu", lambda: arka.B.gpu()), ("acilis", lambda: sum(a["acik"] for a in arka.B.acilis_listesi())), ("yenile", lambda: arka.B.yeniden_gerek())):
        try:
            o[ad] = fn()
        except Exception:
            o[ad] = None
    o["acilis"] = o["acilis"] or 0
    return o


@tool("""Bilgisayarın sağlığı: neden yavaş, ne yoruyor, disk/bellek/işlemci/ekran kartı/ısı/açılış programları/güncelleme. Ölçer, sorunları önem sırasıyla söyler ve ekranda gösterir.
"Bilgisayar neden yavaş / kasıyor / ısınıyor / diskim neden dolu" sorularında kullan.""", category="system", thread="pool")
def system_health(ctx=None) -> ToolResult:
    o = olc()
    L = saglik(o)
    g = o.get("gpu") or {}
    panel(ctx, "stats", "BİLGİSAYAR SAĞLIĞI", id="saglik", items=[
        {"label": "İşlemci", "value": f"{o['cpu']:.0f}%", "max": 100, "note": max(o["surec"], key=lambda p: p["cpu"], default={"ad": ""})["ad"]},
        {"label": "Bellek", "value": f"{o['ram']:.0f}%", "max": 100, "note": max(o["surec"], key=lambda p: p["ram"], default={"ad": ""})["ad"]},
        *({"label": f"Disk {a}", "value": f"{d:.0f}%", "max": 100, "note": f"{boyut(b)} boş"} for a, d, b in o["disk"][:3]),
        *([{"label": "Ekran kartı", "value": f"{g['yuk']}%", "max": 100, "note": g["ad"]}] if g else [])],
        note="; ".join(b for _, b, _ in L) or "Her şey yolunda.")
    if not L:
        t = f"Bilgisayar iyi durumda: işlemci yüzde {o['cpu']:.0f}, bellek yüzde {o['ram']:.0f} dolu."
    else:
        t = " ".join(f"{b}{' — ' + n if n else ''}." for _, b, n in L[:4])
    return ToolResult(text=t, data={"cpu": o["cpu"], "ram": o["ram"], "disk": o["disk"], "gpu": g or None, "bulgular": [list(x) for x in L]})
