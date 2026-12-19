"""Uyandırma kelimesi: openWakeWord 'hey jarvis' modeli (çevrimdışı, düşük CPU)."""

from __future__ import annotations

import logging
from typing import Optional

import numpy as np

log = logging.getLogger("jarvis.wake")


class WakeWord:
    FRAME = 1280  # 80 ms @ 16 kHz

    def __init__(self, threshold: float = 0.5):
        self.threshold = threshold
        self.model = None
        try:
            import openwakeword  # type: ignore
            from openwakeword.model import Model  # type: ignore
            try:
                openwakeword.utils.download_models(model_names=["hey_jarvis"])
            except Exception as e:  # zaten indirilmiş olabilir
                log.debug("model indirme: %s", e)
            try:
                self.model = Model(wakeword_models=["hey_jarvis"], inference_framework="onnx")
            except TypeError:
                self.model = Model(wakeword_models=["hey_jarvis"])
            log.info("Uyandırma kelimesi hazır: 'Hey Jarvis'")
        except Exception as e:
            log.warning("openWakeWord yüklenemedi (%s). Sadece bas-konuş/kısayol kullanılabilir.", e)

    @property
    def available(self) -> bool:
        return self.model is not None

    def detect(self, frame: np.ndarray) -> Optional[float]:
        if self.model is None:
            return None
        scores = self.model.predict(frame)
        score = max(scores.values()) if scores else 0.0
        return float(score) if score >= self.threshold else None

    def reset(self):
        if self.model is not None:
            try:
                self.model.reset()
            except Exception:
                pass
