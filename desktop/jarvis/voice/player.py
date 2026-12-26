"""Hoparlör: 24 kHz PCM16 sesi geldikçe çalar (akış), anında susturulabilir.

Normal seslendirme (tts.py) ve Canlı Mod (live/session.py) aynı çaları kullanır. `level` o anda
gerçekten çalınan sesin seviyesidir (yankı kapısı bununla çalışır)."""

from __future__ import annotations

import threading
import time

SR = 24000


def rms(pcm: bytes) -> float:
    import numpy as np
    if not pcm:
        return 0.0
    a = np.frombuffer(pcm[:len(pcm) - len(pcm) % 2], dtype=np.int16).astype(np.float32)
    return float(np.sqrt(np.mean(a * a))) if a.size else 0.0


class Speaker:
    """24 kHz PCM16 çalar; tampon boşaltılarak anında susturulabilir (araya girme)."""

    def __init__(self):
        self._buf = bytearray()
        self._lock = threading.Lock()
        self._stream = None
        self.last_audio = 0.0
        self.level = 0.0

    @property
    def opened(self) -> bool:
        return self._stream is not None

    def start(self):
        import sounddevice as sd  # type: ignore
        self._stream = sd.RawOutputStream(samplerate=SR, channels=1, dtype="int16",
                                          blocksize=1200, callback=self._cb)
        self._stream.start()

    def _cb(self, outdata, frames, time_info, status):
        n = len(outdata)
        with self._lock:
            chunk = bytes(self._buf[:n])
            del self._buf[:n]
        outdata[:len(chunk)] = chunk
        if len(chunk) < n:
            outdata[len(chunk):] = b"\x00" * (n - len(chunk))
        if chunk:
            self.last_audio = time.time()
            self.level = rms(chunk)
        else:
            self.level = 0.0

    def feed(self, pcm: bytes):
        with self._lock:
            self._buf.extend(pcm)

    def clear(self):
        with self._lock:
            self._buf.clear()

    @property
    def pending(self) -> float:
        """Sırada bekleyen sesin süresi (sn)."""
        with self._lock:
            return len(self._buf) / 2 / SR

    @property
    def playing(self) -> bool:
        # çıkış gecikmesi (Bluetooth hoparlör/kulaklıkta 0,2 sn'yi bulur): ses hâlâ duyuluyor olabilir
        return self.pending > 0 or time.time() - self.last_audio < 0.25 + self.latency

    @property
    def latency(self) -> float:
        try:
            return min(0.5, float(self._stream.latency)) if self._stream is not None else 0.0
        except Exception:
            return 0.0

    def close(self):
        if self._stream is not None:
            try:
                self._stream.stop()
                self._stream.close()
            except Exception:
                pass
            self._stream = None
