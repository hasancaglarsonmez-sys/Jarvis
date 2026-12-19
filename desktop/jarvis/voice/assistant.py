"""Sesli asistan döngüsü.

Mikrofon sürekli dinlenir → "Hey Jarvis" (veya kısayol / arayüzdeki mikrofon) → konuşma kaydı
(VAD ile otomatik bitiş) → STT → agent. Cevap metni akarken cümle cümle seslendirilir.
Cevaptan sonra birkaç saniye boyunca uyandırma kelimesi gerekmeden takip sorusu dinlenir.
Jarvis konuşurken "Hey Jarvis" denirse susar ve dinlemeye geçer (araya girme)."""

from __future__ import annotations

import asyncio
import collections
import logging
import queue
import re
import threading
import time
from typing import TYPE_CHECKING, Optional

import numpy as np

from .stt import SR, STT
from .tts import TTS, beep, split_sentences, speakable
from .wake import WakeWord

if TYPE_CHECKING:
    from ..app import JarvisCore

log = logging.getLogger("jarvis.voice")

YES = re.compile(r"\b(evet|onayl[ıi]yorum|onayla|tamam|olur|yap|devam|yes|ok(ey)?|sure)\b", re.I)
NO = re.compile(r"\b(hay[ıi]r|iptal|vazge[çc]|dur|yapma|no|cancel|olmaz)\b", re.I)


class VoiceAssistant:
    def __init__(self, core: "JarvisCore"):
        self.core = core
        cfg = core.cfg.voice
        self.cfg = cfg
        self.tts = TTS(cfg.tts_engine, cfg.tts_voice, cfg.tts_rate)
        self.stt = STT(cfg.stt_engine, cfg.whisper_model, cfg.language,
                       gemini=core.router.get("gemini"), loop=core.loop)
        self.wake: Optional[WakeWord] = None
        self.muted = False
        self.paused = False
        self.state = "idle"
        self._ptt = threading.Event()
        self._q: "queue.Queue[np.ndarray]" = queue.Queue(maxsize=400)
        self._running = False
        self._follow_until = 0.0
        self._source = "ui"
        self._sentence_buf = ""
        self._spoken_any = False
        self.tts.on_state = self._on_tts_state
        core.bus.subscribe(self._on_event)

    # ---------------------------------------------------------------- public
    def start(self):
        self._running = True
        threading.Thread(target=self._run, daemon=True, name="voice").start()

    def stop(self):
        self._running = False

    def push_to_talk(self):
        self.tts.stop()
        self._ptt.set()

    def set_muted(self, muted: bool):
        self.muted = muted
        self._emit("voice_state", muted=muted, state=self.state)

    def set_paused(self, paused: bool):
        """Canlı Mod mikrofonu ve sesi kendisi yönetirken normal dinlemeyi duraklatır."""
        self.paused = paused
        if paused:
            self.tts.stop()
        self._emit("voice_state", muted=self.muted, state="live" if paused else self.state)

    def say(self, text: str):
        self.tts.say(text)

    # ---------------------------------------------------------------- events
    def _emit(self, type_, **data):
        self.core.bus.emit_threadsafe(type_, **data)

    def _set_state(self, s: str):
        self.state = s
        self._emit("voice_state", state=s, muted=self.muted)

    def _on_tts_state(self, speaking: bool):
        if speaking:
            self._set_state("speaking")
        elif self.state == "speaking":
            self._set_state("idle")
            self._follow_until = time.time() + self.cfg.follow_up_seconds

    def _should_speak(self) -> bool:
        if self.paused:
            return False
        mode = getattr(self.cfg, "speak_mode", "voice_only")
        if mode == "never" or self.cfg.tts_engine == "none":
            return False
        if mode == "always":
            return self._source != "ios"
        return self._source == "voice"

    async def _on_event(self, ev: dict):
        t = ev.get("type")
        if t == "user_message" and not ev.get("queued"):
            self._source = ev.get("source", "ui")
            self._sentence_buf = ""
            self._spoken_any = False
        elif t == "text_delta" and self._should_speak():
            self._sentence_buf += ev.get("text", "")
            # Kod blokları içindeyken seslendirme yapma
            if self._sentence_buf.count("```") % 2 == 1:
                return
            done, rest = split_sentences(self._sentence_buf)
            self._sentence_buf = rest
            for s in done:
                if speakable(s):
                    self._spoken_any = True
                    self.tts.say(s)
        elif t == "assistant_step":
            # Adım bitti: yarım kalan cümleyi de söyle
            if self._should_speak() and self._sentence_buf.strip():
                self.tts.say(self._sentence_buf)
                self._spoken_any = True
            self._sentence_buf = ""
        elif t == "assistant_message" and ev.get("final"):
            if self._should_speak():
                if self._sentence_buf.strip():
                    self.tts.say(self._sentence_buf)
                elif not self._spoken_any:
                    self.tts.say(ev.get("text", ""))
            self._sentence_buf = ""
            self._follow_until = time.time() + self.cfg.follow_up_seconds
        elif t == "confirm_request" and self._source == "voice":
            self.tts.say(f"Onay gerekiyor: {ev.get('title', '')}. Onaylıyor musunuz?")
            self._follow_until = time.time() + 15
        elif t == "reminder":
            self.tts.say(f"Hatırlatma: {ev.get('text', '')}")

    # ---------------------------------------------------------------- audio
    def _callback(self, indata, frames, time_info, status):
        try:
            self._q.put_nowait(indata[:, 0].copy())
        except queue.Full:
            pass

    def _run(self):
        try:
            import sounddevice as sd
        except Exception as e:
            log.warning("sounddevice yok, ses devre dışı: %s", e)
            return
        if self.cfg.wake_engine == "openwakeword":
            self.wake = WakeWord(self.cfg.wake_threshold)
        self.stt.preload()
        while self._running:
            try:
                with sd.InputStream(samplerate=SR, channels=1, dtype="int16",
                                    blocksize=WakeWord.FRAME, device=self.cfg.input_device,
                                    callback=self._callback):
                    self._set_state("idle")
                    log.info("Mikrofon dinleniyor")
                    self._listen_loop()
            except Exception as e:
                log.warning("Mikrofon hatası: %s — 3 sn sonra yeniden denenecek", e)
                self._set_state("mic_error")
                time.sleep(3)

    def _listen_loop(self):
        floor = 200.0
        while self._running:
            try:
                frame = self._q.get(timeout=0.5)
            except queue.Empty:
                continue
            if self.muted or self.paused:
                continue
            rms = float(np.sqrt(np.mean(frame.astype(np.float32) ** 2)))
            if self.state != "speaking":
                floor = 0.97 * floor + 0.03 * min(rms, floor * 3 + 50)
            triggered = False
            if self._ptt.is_set():
                self._ptt.clear()
                triggered = True
            elif self.wake and self.wake.available:
                if self.wake.detect(frame) is not None:
                    triggered = True
                    self.tts.stop()
            if (not triggered and time.time() < self._follow_until
                    and self.state not in ("speaking",) and rms > max(floor * 3.2, 450)):
                triggered = True  # takip sorusu: uyandırma kelimesine gerek yok
                self._q.put(frame)  # bu çerçeveyi kayda dahil et
            if triggered:
                self._follow_until = 0
                self._handle_utterance(floor)
                if self.wake:
                    self.wake.reset()

    def _record(self, floor: float) -> np.ndarray:
        threshold = max(floor * 2.6, 380)
        frames: list[np.ndarray] = []
        pre = collections.deque(maxlen=4)
        started = False
        silence = 0.0
        t0 = time.time()
        frame_s = WakeWord.FRAME / SR
        while self._running:
            try:
                f = self._q.get(timeout=1.0)
            except queue.Empty:
                break
            rms = float(np.sqrt(np.mean(f.astype(np.float32) ** 2)))
            if not started:
                pre.append(f)
                if rms > threshold:
                    started = True
                    frames.extend(pre)
                elif time.time() - t0 > 6:
                    return np.zeros(0, dtype=np.int16)
                continue
            frames.append(f)
            silence = silence + frame_s if rms < threshold else 0.0
            if silence >= self.cfg.silence_seconds or len(frames) * frame_s > 25:
                break
        return np.concatenate(frames) if frames else np.zeros(0, dtype=np.int16)

    def _handle_utterance(self, floor: float):
        # Kuyruktaki eski sesleri at (uyandırma kelimesinin kendisi)
        self._set_state("listening")
        beep(988, 70)
        pcm = self._record(floor)
        if pcm.size == 0:
            self._set_state("idle")
            return
        self._set_state("transcribing")
        text = self.stt.transcribe(pcm).strip()
        text = re.sub(r"^(hey\s+)?jarvis[,.!\s]*", "", text, flags=re.I).strip()
        if not text:
            self._set_state("idle")
            return
        log.info("Duyulan: %s", text)
        self._emit("voice_transcript", text=text)
        bus = self.core.bus
        if bus.pending_confirms():
            if YES.search(text) and not NO.search(text):
                bus.resolve_confirm(None, True)
                self.tts.say("Onaylandı.")
                self._set_state("idle")
                return
            if NO.search(text):
                bus.resolve_confirm(None, False)
                self.tts.say("İptal edildi.")
                self._set_state("idle")
                return
        self._set_state("processing")
        self._source = "voice"
        self.core.submit(text, source="voice")
