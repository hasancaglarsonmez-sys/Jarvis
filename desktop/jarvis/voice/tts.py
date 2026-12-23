"""Seslendirme: Edge neural sesler (tr-TR-AhmetNeural vb.) + SAPI yedeği.

Cümleler kuyruğa alınır; bir cümle çalarken sonraki sentezlenir (boşluksuz konuşma).
stop() ile anında susturulabilir (kullanıcı araya girdiğinde)."""

from __future__ import annotations

import asyncio
import logging
import queue
import re
import threading
import time
from typing import Optional

from .echo import SpokenLog

log = logging.getLogger("jarvis.tts")

_CODE_BLOCK = re.compile(r"```.*?```", re.S)
_MD = re.compile(r"[*_#>`|]+")
_URL = re.compile(r"https?://\S+")


def speakable(text: str) -> str:
    """Markdown/kod içeren metni seslendirmeye uygun hale getirir."""
    had_code = bool(_CODE_BLOCK.search(text))
    t = _CODE_BLOCK.sub(" ", text)
    t = _URL.sub("bağlantı", t)
    t = re.sub(r"^\s*[-*•]\s+", "", t, flags=re.M)
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)
    t = _MD.sub("", t)
    t = re.sub(r"\s+", " ", t).strip()
    if had_code and len(t) < 8:
        t = "Kodu ekranda gösterdim."
    return t


def split_sentences(buf: str) -> tuple[list[str], str]:
    """Tamamlanmış cümleleri ayırır; kalan (yarım) kısmı döndürür."""
    parts = re.split(r"(?<=[.!?…:;])\s+|\n+", buf)
    if len(parts) == 1:
        return [], buf
    done = [p for p in parts[:-1] if p.strip()]
    return done, parts[-1]


class TTS:
    def __init__(self, engine: str = "edge", voice: str = "tr-TR-AhmetNeural",
                 rate: str = "+10%"):
        self.engine = engine
        self.voice = voice
        self.rate = rate
        self.q: "queue.Queue[Optional[str]]" = queue.Queue()
        self._stop = threading.Event()
        self._speaking = threading.Event()
        self._gen = 0
        self._thread = threading.Thread(target=self._run, daemon=True, name="tts")
        self._thread.start()
        self.on_state = None  # callable(bool) konuşma başladı/bitti
        self.level = 0.0          # çalınan sesin seviyesi (yankı kapısı için)
        self.last_end = 0.0       # son konuşmanın bittiği an
        self.spoken = SpokenLog()  # son söylenenler (metin yankı filtresi)

    @property
    def speaking(self) -> bool:
        return self._speaking.is_set() or not self.q.empty()

    def say(self, text: str):
        if self.engine == "none":
            return
        t = speakable(text)
        if t:
            self.spoken.add(t)
            self.q.put(t)

    def stop(self):
        self._gen += 1
        try:
            while True:
                self.q.get_nowait()
        except queue.Empty:
            pass
        try:
            import sounddevice as sd
            sd.stop()
        except Exception:
            pass

    # ----------------------------------------------------------- worker
    def _run(self):
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        while True:
            text = self.q.get()
            if text is None:
                return
            gen = self._gen
            self._set_state(True)
            try:
                audio = loop.run_until_complete(self._synth(text))
                while audio is not None and gen == self._gen:
                    # Sonraki cümleyi çalarken sentezle
                    nxt = None
                    try:
                        nxt = self.q.get_nowait()
                    except queue.Empty:
                        pass
                    fut = None
                    if nxt:
                        fut = asyncio.run_coroutine_threadsafe(self._synth(nxt), _bg_loop())
                    self._play(audio)
                    audio = fut.result(timeout=30) if fut else None
            except Exception as e:
                log.warning("TTS hatası: %s", e)
            finally:
                if self.q.empty():
                    self._set_state(False)

    def _set_state(self, on: bool):
        (self._speaking.set if on else self._speaking.clear)()
        if not on:
            self.level = 0.0
            self.last_end = time.time()
        if self.on_state:
            try:
                self.on_state(on)
            except Exception:
                pass

    async def _synth(self, text: str):
        if self.engine == "edge":
            try:
                return await self._edge(text)
            except Exception as e:
                log.info("edge-tts kullanılamadı (%s), SAPI'ye geçiliyor", e)
        return ("sapi", text)

    async def _edge(self, text: str):
        import edge_tts  # type: ignore
        import miniaudio  # type: ignore
        import numpy as np
        com = edge_tts.Communicate(text, self.voice, rate=self.rate)
        data = bytearray()
        async for chunk in com.stream():
            if chunk.get("type") == "audio":
                data += chunk["data"]
        if not data:
            raise RuntimeError("boş ses")
        dec = miniaudio.decode(bytes(data), output_format=miniaudio.SampleFormat.SIGNED16,
                               nchannels=1, sample_rate=24000)
        return ("pcm", np.frombuffer(dec.samples, dtype=np.int16), 24000)

    def _play(self, audio):
        if audio[0] == "pcm":
            import sounddevice as sd
            _, arr, sr = audio
            import numpy as np
            self.level = float(np.sqrt(np.mean(arr.astype(np.float32) ** 2))) if arr.size else 0.0
            sd.play(arr, sr)
            sd.wait()
        else:
            self.level = 3000.0  # SAPI seviyesi bilinmiyor: tipik konuşma seviyesi say
            try:
                import pyttsx3  # type: ignore
                eng = pyttsx3.init()
                for v in eng.getProperty("voices"):
                    if "tr" in (v.id or "").lower() or "turk" in (v.name or "").lower():
                        eng.setProperty("voice", v.id)
                        break
                eng.say(audio[1])
                eng.runAndWait()
            except Exception as e:
                log.warning("SAPI seslendirme başarısız: %s", e)


_BG = None


def _bg_loop():
    """Önden sentez için ayrı bir olay döngüsü."""
    global _BG
    if _BG is None:
        _BG = asyncio.new_event_loop()
        threading.Thread(target=_BG.run_forever, daemon=True, name="tts-prefetch").start()
    return _BG


def beep(freq: float = 880, ms: int = 90, volume: float = 0.25):
    """Kısa 'dinliyorum' sesi."""
    try:
        import numpy as np
        import sounddevice as sd
        sr = 24000
        t = np.linspace(0, ms / 1000, int(sr * ms / 1000), False)
        env = np.minimum(1, np.minimum(t * 200, (ms / 1000 - t) * 200))
        tone = (np.sin(2 * np.pi * freq * t) * env * volume * 32767).astype(np.int16)
        sd.play(tone, sr)
    except Exception:
        pass
