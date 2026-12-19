"""Konuşma tanıma: faster-whisper (yerel, çevrimdışı) veya Gemini (bulut)."""

from __future__ import annotations

import asyncio
import io
import logging
import threading
import wave
from typing import Optional

import numpy as np

log = logging.getLogger("jarvis.stt")
SR = 16000


def to_wav(pcm: np.ndarray, sr: int = SR) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.astype(np.int16).tobytes())
    return buf.getvalue()


class STT:
    def __init__(self, engine: str = "auto", model: str = "small", language: str = "tr",
                 gemini=None, loop: Optional[asyncio.AbstractEventLoop] = None):
        self.engine = engine
        self.model_name = model
        self.language = None if language in ("", "auto") else language
        self.gemini = gemini  # GeminiProvider (yedek)
        self.loop = loop
        self._model = None
        self._lock = threading.Lock()
        if engine == "auto":
            try:
                import faster_whisper  # noqa: F401
                self.engine = "whisper"
            except ImportError:
                self.engine = "gemini"

    def preload(self):
        if self.engine == "whisper":
            threading.Thread(target=self._load, daemon=True, name="whisper-load").start()

    def _load(self):
        with self._lock:
            if self._model is None:
                from faster_whisper import WhisperModel  # type: ignore
                device = "cpu"
                compute = "int8"
                try:
                    import ctranslate2  # type: ignore
                    if ctranslate2.get_cuda_device_count() > 0:
                        device, compute = "cuda", "float16"
                except Exception:
                    pass
                log.info("Whisper modeli yükleniyor: %s (%s)", self.model_name, device)
                self._model = WhisperModel(self.model_name, device=device, compute_type=compute)
        return self._model

    def transcribe(self, pcm: np.ndarray) -> str:
        if pcm.size < SR * 0.3:
            return ""
        if self.engine == "whisper":
            try:
                model = self._load()
                audio = pcm.astype(np.float32) / 32768.0
                segments, _ = model.transcribe(
                    audio, language=self.language, beam_size=1, vad_filter=True,
                    initial_prompt="Jarvis, bilgisayar, Arduino, Raspberry Pi, aç, kapat.")
                return " ".join(s.text.strip() for s in segments).strip()
            except Exception as e:
                log.warning("Whisper başarısız (%s); Gemini deneniyor", e)
        if self.gemini is not None and self.gemini.configured and self.loop is not None:
            fut = asyncio.run_coroutine_threadsafe(
                self.gemini.transcribe(to_wav(pcm), self.language or "tr"), self.loop)
            try:
                return fut.result(timeout=30)
            except Exception as e:
                log.warning("Gemini STT başarısız: %s", e)
        return ""
