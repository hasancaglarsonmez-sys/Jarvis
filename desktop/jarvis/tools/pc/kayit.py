"""Ekran kaydı: mss ile yakalar, H.264 MP4 yazar (PyAV; konuşma tanımayla birlikte zaten kurulu). Ses kaydedilmez."""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Optional

EN_COK_SN = 2 * 3600


class Kayit:
    def __init__(self):
        self._dur: Optional[threading.Event] = None
        self._is: Optional[threading.Thread] = None
        self.yol: Optional[Path] = None
        self.basla = self.bitis = 0.0
        self.hata = ""
        self.kare = 0

    @property
    def suruyor(self) -> bool:
        return self._is is not None and self._is.is_alive()

    @property
    def acik(self) -> bool:
        """Başlamış ve sonucu henüz alınmamış bir kayıt var mı (süresi dolup durmuş olabilir)"""
        return self._is is not None

    @property
    def sure(self) -> float:
        return ((time.time() if self.suruyor else self.bitis) - self.basla) if self.basla else 0.0

    def ac(self, yol: Path, monitor: int = 1, fps: int = 25, saniye: float = 0, imlec=None):
        """imlec: () → (x, y) ekran koordinatı; verilirse fare imleci de çizilir"""
        import av  # noqa: F401  (kurulu değilse kayıt başlamadan belli olsun)
        if self.suruyor:
            raise RuntimeError("Ekran zaten kaydediliyor.")
        yol.parent.mkdir(parents=True, exist_ok=True)
        self.yol, self.hata, self.kare, self.basla, self.bitis = yol, "", 0, time.time(), 0.0
        self._dur, hazir = threading.Event(), threading.Event()
        self._is = threading.Thread(target=self._kos, args=(yol, monitor, fps, min(saniye or EN_COK_SN, EN_COK_SN), imlec, hazir), daemon=True, name="jarvis-kayit")
        self._is.start()
        hazir.wait(8)
        if self.hata:
            raise RuntimeError(self.hata)

    def kapat(self, bekle: float = 20) -> tuple[Path, float]:
        if self._is is None or self.yol is None:
            raise RuntimeError("Süren bir ekran kaydı yok.")
        self._dur.set()
        self._is.join(bekle)
        self._is = None
        if self.hata:
            raise RuntimeError(self.hata)
        return self.yol, self.sure

    def _kos(self, yol, monitor, fps, saniye, imlec, hazir):
        try:
            self._cek(yol, monitor, fps, saniye, imlec, hazir)
        except Exception as e:
            self.hata = f"Ekran kaydı durdu: {e}"
        finally:
            self.bitis = time.time()
            hazir.set()

    def _cek(self, yol, monitor, fps, saniye, imlec, hazir):
        from fractions import Fraction
        import av
        import mss
        import numpy as np
        with getattr(mss, "MSS", mss.mss)() as s, av.open(str(yol), "w", options={"movflags": "+faststart"}) as kap:
            m = s.monitors[monitor if 0 <= monitor < len(s.monitors) else -1]
            oran = min(1.0, 1920 / m["width"])
            w, h = round(m["width"] * oran) // 2 * 2, round(m["height"] * oran) // 2 * 2
            iz = None
            for kod, sec in (("libx264", {"preset": "veryfast", "crf": "23"}), ("h264_mf", {}), ("libopenh264", {}), ("mpeg4", {"qscale": "4"})):
                try:
                    iz = kap.add_stream(kod, rate=fps, options=sec)
                    iz.codec_context.width, iz.codec_context.height, iz.codec_context.pix_fmt = w, h, "yuv420p"
                    if not sec:
                        iz.bit_rate = 8_000_000
                    iz.codec_context.time_base = iz.time_base = Fraction(1, 1000)       # gerçek saat: yavaş yakalama filmi hızlandırmaz
                    iz.codec_context.open()
                    break
                except Exception:
                    iz = None
            if iz is None:
                raise RuntimeError("video kodlayıcısı bulunamadı")
            hazir.set()
            bas = time.perf_counter()
            son = -1
            while not self._dur.is_set() and (t := time.perf_counter() - bas) < saniye:
                resim = np.frombuffer(s.grab(m).bgra, np.uint8).reshape(m["height"], m["width"], 4)
                if imlec is not None:
                    resim = _imlec(resim.copy(), imlec, m)
                kare = av.VideoFrame.from_ndarray(resim, format="bgra").reformat(w, h, "yuv420p")
                kare.pts = son = max(son + 1, round(t * 1000))
                kare.time_base = Fraction(1, 1000)
                for p in iz.encode(kare):
                    kap.mux(p)
                self.kare += 1
                bekle = bas + self.kare / fps - time.perf_counter()
                if bekle > 0:
                    self._dur.wait(bekle)
                elif bekle < -1:                 # bilgisayar yetişemiyorsa geriden koşma
                    bas_kare = (time.perf_counter() - bas) * fps
                    self.kare = int(bas_kare)
            for p in iz.encode(None):
                kap.mux(p)


_OK = ["#", "##", "#.#", "#..#", "#...#", "#....#", "#.....#", "#......#", "#.......#", "#........#", "#.........#", "#......#####", "#...#..#", "#..##..#", "#.#  #..#",
       "##  #..#", "#    #..#", "     #..#", "      ##"]


def _imlec(a, imlec, m):
    """Yakalanan karede fare imleci olmaz: küçük bir ok çizilir"""
    try:
        x, y = imlec()
    except Exception:
        return a
    x, y = x - m["left"], y - m["top"]
    for j, s in enumerate(_OK):
        for i, c in enumerate(s):
            if c != " " and 0 <= x + i < a.shape[1] and 0 <= y + j < a.shape[0]:
                a[y + j, x + i, :3] = 0 if c == "#" else 255
    return a


KAYIT = Kayit()
