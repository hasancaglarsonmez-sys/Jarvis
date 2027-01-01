"""Dal panellerinin bilgisayardaki uçları.

Hafiza   programların sakladığı değerler ("artır su 1", yapılacaklar): dallar/.hafiza.json, bütün pencereler ve telefon ortak kullanır
getir    internetten ya da evdeki cihazdan (ESP32, akıllı ev) veri alır, "gönder" ile yollar
durum    bilgisayarın o anki hâli: ses, parlaklık, tema, çalan parça, Wi-Fi (sürgü ve anahtarlar gerçeği göstersin)
Karttan gelen satırlar arduino.satirlar() ile okunur."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import re
import socket
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import urljoin, urlsplit

log = logging.getLogger("jarvis.dal")

EN_COK, DEGER, YANIT = 400, 60_000, 3_000_000


# ------------------------------------------------------------ hafıza
class Hafiza:
    """{anahtar: {ad, v, t, x}} — t yazıldığı an (ms), x silindi. En son yazılan kazanır."""

    def __init__(self, root: Path):
        self.path = Path(root) / ".hafiza.json"
        self.lock = threading.RLock()

    def oku(self) -> dict[str, dict]:
        try:
            d = json.loads(self.path.read_text(encoding="utf-8"))
            return d if isinstance(d, dict) else {}
        except (OSError, ValueError):
            return {}

    def birles(self, gelen: Any, hepsi: bool = False) -> tuple[dict, dict]:
        """→ (gönderende eski kalanlar, burada değişenler)"""
        with self.lock:
            bende, degisen, gelen = self.oku(), {}, gelen if isinstance(gelen, dict) else {}
            sinir = time.time() * 1000 + 120_000             # saati ileride olan cihaz ötekileri sonsuza dek ezmesin
            for k, x in list(gelen.items())[:EN_COK]:
                if not isinstance(x, dict) or not re.fullmatch(r"\w{1,80}", k) or len(json.dumps(x.get("v"), ensure_ascii=False)) > DEGER:
                    continue
                t = min(float(x.get("t") or 0), sinir)
                if t > float((bende.get(k) or {}).get("t") or 0):
                    bende[k] = degisen[k] = {"ad": str(x.get("ad") or k)[:80], "v": x.get("v"), "t": t, **({"x": 1} if x.get("x") else {})}
            if degisen:
                for k in sorted(bende, key=lambda q: bende[q].get("t", 0))[:max(0, len(bende) - EN_COK)]:
                    del bende[k]
                self.path.parent.mkdir(parents=True, exist_ok=True)
                g = self.path.with_suffix(".tmp")
                g.write_text(json.dumps(bende, ensure_ascii=False, indent=1), encoding="utf-8")
                g.replace(self.path)
            eski = {k: x for k, x in bende.items() if (hepsi or k in gelen) and float(x.get("t") or 0) > float((gelen.get(k) or {}).get("t") or 0 if isinstance(gelen.get(k), dict) else 0)}
            return eski, degisen


_hafizalar: dict[str, Hafiza] = {}


def hafiza(root: Path) -> Hafiza:
    return _hafizalar.setdefault(str(root), Hafiza(root))


# ------------------------------------------------------------ getir / gönder
def sunucu(url: str) -> str:
    return (urlsplit(url).hostname or "").lower()


def _denetle(url: str, kapi: int):
    u = urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ValueError("Adres http:// ya da https:// ile başlamalı")
    port = u.port or (443 if u.scheme == "https" else 80)
    try:
        ipler = {ipaddress.ip_address(a[4][0].split("%")[0]) for a in socket.getaddrinfo(u.hostname, port, type=socket.SOCK_STREAM)}
    except (OSError, UnicodeError):
        raise ConnectionError(f"{u.hostname} bulunamadı") from None
    # Jarvis'in kendi kapısı bilgisayardan gelen isteğe güvenir: program onu kendi adına kullanamaz
    if kapi and port == kapi and any(not i.is_global for i in ipler):
        raise PermissionError("Jarvis'in kendi adresine istek gönderilemez")
    if any(str(i) == "169.254.169.254" for i in ipler):
        raise PermissionError("Bu adrese istek gönderilemez")


def getir(url: str, yontem: str = "GET", govde: Any = None, kapi: int = 0, sure: float = 20) -> dict:
    """→ {ok, durum, metin, veri?}. veri: yanıt JSON ise çözülmüş hâli."""
    import httpx
    from .web import UA, metne
    bas = {"User-Agent": UA, "Accept": "application/json, text/plain;q=0.9, */*;q=0.5", "Accept-Language": "tr,en;q=0.8"}
    gonder: dict[str, Any] = {}
    if yontem != "GET" and govde is not None:
        if isinstance(govde, (dict, list)):
            gonder["json"] = govde
        else:
            gonder["content"] = str(govde).encode("utf-8")
            bas["Content-Type"] = "text/plain; charset=utf-8"
    try:
        with httpx.Client(timeout=sure, headers=bas) as c:
            for _ in range(6):
                _denetle(url, kapi)
                with c.stream(yontem, url, **gonder) as r:
                    if r.is_redirect and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        if r.status_code in (301, 302, 303):
                            yontem, gonder = "GET", {}
                        continue
                    b = bytearray()
                    for p in r.iter_bytes():
                        b += p
                        if len(b) > YANIT:
                            return {"ok": False, "durum": r.status_code, "metin": "", "hata": "Yanıt çok büyük"}
                    tur, metin = r.headers.get("content-type", ""), bytes(b).decode(r.encoding or "utf-8", "replace")
                    out: dict[str, Any] = {"ok": r.is_success, "durum": r.status_code}
                    try:
                        out["veri"] = json.loads(metin)
                    except ValueError:
                        if "html" in tur:
                            metin = metne(metin)
                    out["metin"] = metin[:200_000]
                    return out
            return {"ok": False, "durum": 0, "metin": "", "hata": "Adres sürekli başka yere yönlendiriyor"}
    except httpx.TimeoutException:
        return {"ok": False, "durum": 0, "metin": "", "hata": f"{sunucu(url)} zamanında yanıt vermedi"}
    except (httpx.HTTPError, httpx.InvalidURL) as e:
        log.debug("getir %s: %s", url, e)
        return {"ok": False, "durum": 0, "metin": "", "hata": f"{sunucu(url)} adresine ulaşılamadı"}
    except (ValueError, PermissionError, ConnectionError) as e:
        return {"ok": False, "durum": 0, "metin": "", "hata": str(e)}


# ------------------------------------------------------------ bilgisayarın o anki hâli
class Durum:
    """İstenen değerler; her biri kendi süresi kadar saklanır (parlaklık monitöre sorulur, sık sorulmaz)."""
    SURE = {"ses": .6, "mikrofon": 2, "parlaklik": 15, "karanlik": 2, "gece": 8, "calan": 1.5, "wifi": 10}

    def __init__(self):
        self.son: dict[str, tuple[float, dict]] = {}
        self.kilit: dict[str, asyncio.Lock] = {}

    @staticmethod
    def _oku(ad: str) -> dict:
        from .pc import arka
        B = arka.B
        if B is None:
            return {}
        if ad == "ses":
            v = B.ana_ses()
            return {"ses": round(v.GetMasterVolumeLevelScalar() * 100), "sessiz": bool(v.GetMute())}
        if ad == "mikrofon":
            return {"mikrofon": bool(B.mikrofon().GetMute())}
        if ad == "parlaklik":
            L = B.parlaklik()
            return {"parlaklik": L[0]} if L else {}
        if ad == "karanlik":
            return {"karanlik": bool(B.karanlik())}
        if ad == "gece":
            g = B.gece()
            return {} if g is None else {"gece": bool(g)}
        if ad == "wifi":
            return {"wifi": bool(B.wifi_durum())}
        if ad == "calan":
            m = B.medya()
            return {"calan": {"ad": m.get("ad") or "", "sanatci": m.get("sanatci") or "", "caliyor": bool(m.get("caliyor")), "sn": round(float(m.get("yer") or 0)), "toplam": round(float(m.get("uzunluk") or 0))} if m and m.get("ad") else None}
        return {}

    async def al(self, adlar: Any, on_computer: Optional[Callable] = None) -> dict:
        istenen = {"sessiz": "ses"}
        L = list(dict.fromkeys(istenen.get(str(a), str(a)) for a in (adlar if isinstance(adlar, list) else list(self.SURE))))
        out: dict[str, Any] = {}
        for ad, d in zip(L, await asyncio.gather(*(self._bir(a, on_computer) for a in L if a in self.SURE))):
            out.update(d)
        return out

    async def _bir(self, ad: str, on_computer) -> dict:
        async with self.kilit.setdefault(ad, asyncio.Lock()):
            t, d = self.son.get(ad, (0.0, {}))
            if time.monotonic() - t < self.SURE[ad] and t:
                return d
            try:        # ses arayüzü PC iş parçacığını ister; ötekiler onu bekletmesin
                d = await (on_computer(self._oku, ad) if ad in ("ses", "mikrofon") and on_computer else asyncio.to_thread(self._oku, ad))
            except Exception as e:
                log.debug("%s okunamadı: %s", ad, e)
                d = {}
            self.son[ad] = (time.monotonic(), d)
            return d


DURUM = Durum()
