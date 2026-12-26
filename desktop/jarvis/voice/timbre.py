"""J.A.R.V.I.S. tınısı: seçilen sesi evin hoparlörlerinden konuşan bir yapay zekâ gibi duyurur.

Hangi motor seçilirse seçilsin (Edge, Cartesia, Fish, Canlı Mod'un kendi sesi) üstüne hafif bir işlem
eklenir: gürültülü baslar kesilir, konuşmanın anlaşılırlık bölgesi biraz öne çıkar ve kısa, temiz bir oda
yansıması gelir. Sesin kendisi değişmez; "tını" kapatılabilir (Ayarlar → Ses).

Doğrusal bir süzgeç olduğu için tek bir darbe yanıtına (FIR) indirgenir ve akan sese parça parça uygulanır.
Aynı değerler arayüzde js/timbre.js içinde de var (telefon)."""

from __future__ import annotations

import math

SR = 24000
MODES = ("jarvis", "oda", "kapalı")
# (tür, frekans Hz, Q, kazanç dB) — js/timbre.js ile aynı
FILTERS = (("highpass", 95.0, 0.7, 0.0), ("peaking", 320.0, 0.9, -1.6), ("peaking", 3300.0, 0.8, 2.6),
           ("highshelf", 7200.0, 0.7, 1.4))
# erken yansımalar: (ms, kazanç)
EARLY = ((7.3, 0.17), (11.9, 0.13), (17.7, 0.105), (23.3, 0.08), (31.1, 0.062), (41.7, 0.045))
TAIL_MS, TAIL_GAIN, TAIL_DECAY = 210.0, 0.034, 7.5   # çok kısa, ince bir kuyruk (e^-7.5 ile söner)
SEED = 20260418


def _biquad(kind: str, f: float, q: float, gain: float) -> tuple[float, ...]:
    """RBJ süzgeç katsayıları (a0'a bölünmüş): b0, b1, b2, a1, a2 — js/timbre.js ile aynı."""
    w = 2 * math.pi * f / SR
    c, s = math.cos(w), math.sin(w)
    if kind == "highpass":
        al = s / (2 * q)
        b0, b1, b2 = (1 + c) / 2, -(1 + c), (1 + c) / 2
        a0, a1, a2 = 1 + al, -2 * c, 1 - al
    elif kind == "peaking":
        a = 10 ** (gain / 40)
        al = s / (2 * q)
        b0, b1, b2 = 1 + al * a, -2 * c, 1 - al * a
        a0, a1, a2 = 1 + al / a, -2 * c, 1 - al / a
    else:  # highshelf
        a = 10 ** (gain / 40)
        al = s / 2 * math.sqrt(2)
        r = 2 * math.sqrt(a) * al
        b0 = a * ((a + 1) + (a - 1) * c + r)
        b1 = -2 * a * ((a - 1) + (a + 1) * c)
        b2 = a * ((a + 1) + (a - 1) * c - r)
        a0 = (a + 1) - (a - 1) * c + r
        a1 = 2 * ((a - 1) - (a + 1) * c)
        a2 = (a + 1) - (a - 1) * c - r
    return b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0


def noise(n: int, seed: int = SEED) -> list[float]:
    """Her yerde aynı çıkan gürültü (-1..1): JS tarafı da bu diziyi üretir."""
    out, x = [], seed & 0xFFFFFFFF
    for _ in range(n):
        x ^= (x << 13) & 0xFFFFFFFF
        x ^= x >> 17
        x ^= (x << 5) & 0xFFFFFFFF
        out.append(x / 0x7FFFFFFF - 1.0)
    return out


def impulse(mode: str = "jarvis"):
    """Süzgeç + yansımaların darbe yanıtı (numpy dizisi)."""
    import numpy as np
    n = int(SR * TAIL_MS / 1000)
    room = [0.0] * n
    room[0] = 1.0
    for ms, g in EARLY:
        room[int(SR * ms / 1000)] += g
    start = int(SR * 0.012)
    prev = 0.0
    for i, v in enumerate(noise(n - start)):
        prev = 0.62 * prev + 0.38 * v          # kuyruk yumuşak: tiz cızırtı olmasın
        room[start + i] += prev * TAIL_GAIN * math.exp(-TAIL_DECAY * i / (n - start))
    x = np.array(room)
    if mode == "jarvis":
        for spec in FILTERS:
            b0, b1, b2, a1, a2 = _biquad(*spec)
            y, x1, x2, y1, y2 = [], 0.0, 0.0, 0.0, 0.0
            for v in x.tolist():
                o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
                x2, x1, y2, y1 = x1, v, y1, o
                y.append(o)
            x = np.array(y)
    # yansımalar sesi yükseltmesin
    return x * (0.94 / math.sqrt(float(np.sum(x * x))))


class Timbre:
    """Akan PCM16 sese tınıyı uygular; parçalar arasında iz kalmaz (örtüşen toplama)."""

    def __init__(self, mode: str = "jarvis"):
        self._mode = ""
        self._ir = None
        self._tail = None
        self._fft: dict[int, object] = {}
        self._odd = b""
        self.set_mode(mode)

    @property
    def mode(self) -> str:
        return self._mode

    def set_mode(self, mode: str):
        mode = mode if mode in MODES else "jarvis"
        if mode == self._mode:
            return
        self._mode = mode
        self._ir = impulse(mode) if mode != "kapalı" else None
        self._fft.clear()
        self.reset()

    def reset(self):
        self._tail = None
        self._odd = b""

    def process(self, pcm: bytes) -> bytes:
        if self._ir is None or not pcm:
            return pcm
        import numpy as np
        pcm = self._odd + pcm
        self._odd = pcm[len(pcm) - len(pcm) % 2:]
        x = np.frombuffer(pcm[:len(pcm) - len(pcm) % 2], dtype=np.int16).astype(np.float64)
        if not x.size:
            return b""
        n, m = x.size, self._ir.size
        size = 1 << (n + m - 1).bit_length()
        ir = self._fft.get(size)
        if ir is None:
            ir = self._fft[size] = np.fft.rfft(self._ir, size)
        y = np.fft.irfft(np.fft.rfft(x, size) * ir, size)[:n + m - 1]
        if self._tail is not None:
            k = min(self._tail.size, y.size)
            y[:k] += self._tail[:k]
            if self._tail.size > y.size:
                y = np.concatenate([y, self._tail[k:]])
        self._tail = y[n:].copy()
        return np.clip(y[:n], -32767, 32767).astype(np.int16).tobytes()

    def flush(self) -> bytes:
        """Konuşma bitti: kalan kısa kuyruk."""
        import numpy as np
        tail, self._tail, self._odd = self._tail, None, b""
        if tail is None or not tail.size:
            return b""
        return np.clip(tail, -32767, 32767).astype(np.int16).tobytes()
