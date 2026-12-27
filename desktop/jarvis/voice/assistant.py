"""Sesli asistan döngüsü.

Mikrofon sürekli dinlenir → "Hey Jarvis" (veya kısayol / arayüzdeki mikrofon) → konuşma kaydı
(VAD ile otomatik bitiş) → STT → agent. Cevap metni akarken cümle cümle seslendirilir.
Cevaptan sonra birkaç saniye boyunca uyandırma kelimesi gerekmeden takip sorusu dinlenir.
Jarvis konuşurken "Hey Jarvis" denirse susar ve dinlemeye geçer (araya girme).

Yankı koruması (Jarvis kendi sesini komut sanmasın):
- Takip dinlemesi yalnızca cevap tamamen bitip ses de sustuktan sonra, kısa bir kuyruk süresinden
  sonra açılır (akan cevapta cümle arası boşluklar "bitti" sayılmaz).
- Jarvis konuşurken araya girme için uyandırma kelimesi daha emin ve sesin hoparlör yankısından
  belirgin şekilde yüksek olması gerekir; kullanıcı araya girince cevabın kalanı seslendirilmez.
- Tanınan cümle Jarvis'in az önce söylediklerinin tekrarıysa yok sayılır.

Eller serbest: ekran komutları ("parçalarına ayır", "sonraki proje") yürüyen görevi bölmeden yapılır ve
yanıtı söylenir; onay isteyen işler sesle sorulur ve sesle yanıtlanır. Ayar açıksa ("Hey Jarvis" →
Canlı Mod) ilk söz Canlı Mod'a verilir ve konuşma uyandırma kelimesi gerekmeden sürer."""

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

from ..agent.osvoice import confirm_answer, confirm_question
from .echo import TAIL_S, EchoGate, is_echo, is_hallucination
from .engines import make_engine
from .stt import SR, STT
from .tts import TTS, beep, split_sentences, speakable
from .wake import WakeWord

if TYPE_CHECKING:
    from ..app import JarvisCore

log = logging.getLogger("jarvis.voice")
MIN_VOICED_S = 0.15   # en az ≈2 ses parçası (80 ms): tek tık konuşma sayılmaz
CONFIRM_LISTEN_S = 15.0   # onay sorusundan sonra uyandırma kelimesiz dinleme


class VoiceAssistant:
    def __init__(self, core: "JarvisCore"):
        self.core = core
        cfg = core.cfg.voice
        self.cfg = cfg
        self.tts = TTS(cfg.tts_engine, cfg.tts_voice, cfg.tts_rate, timbre=cfg.timbre,
                       make=lambda name: make_engine(core.cfg, name))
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
        self._turn_active = False      # bir cevap üretiliyor (henüz son mesaj gelmedi)
        self._hush_turn = False        # kullanıcı araya girdi: bu cevabın kalanını seslendirme
        self._screen_source = "ui"     # son ekran komutunu kim verdi
        self._asking = False           # onay sorusu soruldu, yanıt bekleniyor
        self._held_source: Optional[str] = None   # görev sürerken sesle komut verildi: görevin asıl kaynağı
        self._follow_from = 0.0        # takip dinlemesi en erken ne zaman açılır
        self._follow_len = cfg.follow_up_seconds
        self._recent_rms: collections.deque = collections.deque(maxlen=14)
        self._heard_in_tail = False
        self.gate = EchoGate(min_barge=900.0)
        self.tts.on_state = self._on_tts_state
        self.tts.on_notice = lambda text: self._emit("llm_notice", text=text)
        core.bus.subscribe(self._on_event)

    # ---------------------------------------------------------------- public
    @property
    def wake_ready(self) -> bool:
        """"Hey Jarvis" gerçekten dinleniyor mu? (arayüz "düğmeye basın" yerine bunu gösterir)"""
        return bool(self.wake and self.wake.available and not self.muted)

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
        self._emit("voice_state", muted=muted, state=self.state, wake=self.wake_ready)

    def set_paused(self, paused: bool):
        """Canlı Mod mikrofonu ve sesi kendisi yönetirken normal dinlemeyi duraklatır."""
        self.paused = paused
        if paused:
            self.tts.stop()
        self._emit("voice_state", muted=self.muted, state="live" if paused else self.state,
                   wake=self.wake_ready)

    def say(self, text: str):
        self.tts.say(text)

    # ---------------------------------------------------------------- events
    def _emit(self, type_, **data):
        self.core.bus.emit_threadsafe(type_, **data)

    def _set_state(self, s: str):
        self.state = s
        self._emit("voice_state", state=s, muted=self.muted, wake=self.wake_ready)

    def _on_tts_state(self, speaking: bool):
        if speaking:
            if self.state not in ("listening", "transcribing"):
                self._set_state("speaking")
            return
        if self.state == "speaking":
            self._set_state("idle")
        self._arm_follow()

    def _arm_follow(self, seconds: Optional[float] = None):
        """Takip dinlemesini (uyandırma kelimesiz) ancak cevap ve ses tamamen bitince aç."""
        if seconds is not None:
            self._follow_len = seconds
        if self._turn_active or self.tts.speaking or self._source != "voice":
            return
        now = time.time()
        self._follow_from = now + TAIL_S
        self._follow_until = self._follow_from + self._follow_len
        self._follow_len = self.cfg.follow_up_seconds

    def _speaks_to(self, source: str) -> bool:
        """Bu kaynaktan gelen isteğin yanıtı bu bilgisayarda seslendirilir mi?"""
        mode = getattr(self.cfg, "speak_mode", "voice_only")
        if mode == "never" or self.cfg.tts_engine == "none":
            return False
        return source != "ios" if mode == "always" else source == "voice"

    def _should_speak(self) -> bool:
        if self.paused or self._hush_turn or self.state in ("listening", "transcribing"):
            return False
        return self._speaks_to(self._source)

    def _on_screen_event(self, t: str, ev: dict):
        """Ekran komutu ("render al") ve yanıtı: yürüyen görevin seslendirme durumunu bozmaz."""
        if t == "user_message":
            self._screen_source = ev.get("source", "ui")
        elif t == "assistant_message" and ev.get("final"):
            if not self._turn_active:
                self._source = self._screen_source
            elif self._held_source is not None:
                self._source = self._held_source   # süren görev eskisi gibi (sesli/sessiz) devam eder
            self._held_source = None
            if not self.paused and self._speaks_to(self._screen_source):
                self.tts.say(ev.get("text", ""))
            self._settle()
            self._arm_follow()   # ardından "sonraki", "render al" uyandırma kelimesi gerekmeden söylenebilir

    def _settle(self):
        """Söylenecek bir şey yoksa "işleniyor" durumunda takılı kalma."""
        if self.state == "processing" and not self.tts.speaking and not self._turn_active:
            self._set_state("idle")

    async def _on_event(self, ev: dict):
        t = ev.get("type")
        if ev.get("session") in ("live", "live-task"):
            return  # Canlı Mod kendi sesini kendisi çalar ve dinler; arka plan işini app.job_done söyler
        if ev.get("session") == "screen":
            return self._on_screen_event(t, ev)
        if t == "user_message" and not ev.get("queued"):
            self._source = ev.get("source", "ui")
            self._sentence_buf = ""
            self._spoken_any = False
            self._turn_active = True
            self._hush_turn = False
            self._follow_until = 0
            if self._speaks_to(self._source) and not self.paused:
                self.tts.warm()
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
        elif t == "status" and ev.get("state") == "idle" and self._turn_active:
            self._turn_active = False  # güvenlik: cevap mesajı kaçırıldıysa
            self._arm_follow()
        elif t == "assistant_message" and ev.get("final"):
            if self._should_speak():
                if self._sentence_buf.strip():
                    self.tts.say(self._sentence_buf)
                elif not self._spoken_any:
                    self.tts.say(ev.get("text", ""))
            self._sentence_buf = ""
            self._turn_active = False
            self._settle()
            self._arm_follow()  # ses hâlâ çalıyorsa TTS susunca açılır
        elif t == "confirm_request" and not self.paused and self._speaks_to(self._source):
            self.tts.say(confirm_question(ev.get("title", ""), ev.get("detail", "")))
            # onay cevabı beklenir: konuşma biter bitmez (kuyruktan sonra) uyandırma kelimesiz dinle
            self._asking = True
            self._source = "voice"
            self._turn_active = False
            self._follow_len = CONFIRM_LISTEN_S
        elif t in ("confirm_done", "confirm_timeout") and self._asking:
            # ekrandan yanıtlandı ya da süre doldu: soruyu kes, görev sürüyor
            self._asking = False
            if t == "confirm_done":
                self.tts.stop()
            self._follow_until = 0
            self._follow_len = self.cfg.follow_up_seconds
            self._turn_active = True
        elif t == "reminder":
            pass      # app.reminder → announce: Canlı Mod açıksa orada, değilse normal sesle söylenir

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
        while self._running:
            try:
                frame = self._q.get(timeout=0.5)
            except queue.Empty:
                continue
            if self.muted or self.paused:
                continue
            rms = float(np.sqrt(np.mean(frame.astype(np.float32) ** 2)))
            self._recent_rms.append(rms)
            playing = self.tts.speaking
            self.gate.feed(rms, self.tts.level, playing)
            guarded = playing or self.gate.guarded()
            floor = self.gate.floor
            now = time.time()
            triggered = barge = woke = False
            if self._ptt.is_set():
                self._ptt.clear()
                triggered = True
                barge = playing
            elif self.wake and self.wake.available:
                score = self.wake.detect(frame)
                if score is not None:
                    if not guarded:
                        triggered = woke = True
                    elif (score >= max(self.cfg.wake_threshold, 0.8)
                          and max(self._recent_rms) > self.gate.threshold()):
                        # Jarvis konuşurken: emin bir "Hey Jarvis" ve yankıdan yüksek ses
                        triggered = barge = woke = True
                    else:
                        log.debug("konuşma sırasında zayıf uyandırma yok sayıldı (%.2f)", score)
            follow = False
            if (not triggered and self._follow_from <= now < self._follow_until
                    and not guarded and self.state not in ("speaking",)
                    and rms > max(floor * 3.2, 450)):
                triggered = follow = True  # takip sorusu: uyandırma kelimesine gerek yok
            if triggered:
                if barge or playing:
                    self._hush_turn = True  # cevabın kalanını seslendirme
                    self.tts.stop()
                self._heard_in_tail = guarded
                self._follow_until = 0
                self._handle_utterance(floor, first=frame if follow else None, woke=woke)
                if self.wake:
                    self.wake.reset()

    def _record(self, floor: float, first: Optional[np.ndarray] = None) -> np.ndarray:
        threshold = max(floor * 2.6, 380)
        frames: list[np.ndarray] = []
        pre = collections.deque(maxlen=4)
        if first is not None:
            pre.append(first)
        started = False
        silence = 0.0
        voiced = 0.0
        t0 = time.time()
        frame_s = WakeWord.FRAME / SR
        while self._running:
            try:
                f = self._q.get(timeout=1.0)
            except queue.Empty:
                break
            if self.tts.speaking:
                # Kayıt sırasında Jarvis'in sesi çıkarsa (ör. hatırlatma) o parçaları alma
                self._heard_in_tail = True
                continue
            rms = float(np.sqrt(np.mean(f.astype(np.float32) ** 2)))
            if not started:
                pre.append(f)
                if rms > threshold:
                    started = True
                    voiced += frame_s          # başlatan parça da konuşmadır
                    frames.extend(pre)
                elif time.time() - t0 > 6:
                    return np.zeros(0, dtype=np.int16)
                continue
            frames.append(f)
            if rms >= threshold:
                voiced += frame_s
            silence = silence + frame_s if rms < threshold else 0.0
            if silence >= self.cfg.silence_seconds or len(frames) * frame_s > 25:
                break
        if voiced < MIN_VOICED_S:
            # yalnızca bir tık/çarpma sesi (tek parça): konuşma yok (tanıyıcı boşluğa cümle uydurmasın).
            # "evet", "dur" gibi kısa sözler en az iki parça sürer ve geçer.
            return np.zeros(0, dtype=np.int16)
        return np.concatenate(frames) if frames else np.zeros(0, dtype=np.int16)

    def _drain(self):
        try:
            while True:
                self._q.get_nowait()
        except queue.Empty:
            pass

    def _handle_utterance(self, floor: float, first: Optional[np.ndarray] = None, woke: bool = False):
        self._set_state("listening")
        if first is None:
            # Uyandırma/kısayol: "dinliyorum" bip'i çal; bip'in ve uyandırma kelimesinin kendisi
            # kayda girmesin diye o sıradaki sesleri at.
            beep(988, 70)
            time.sleep(0.16)
            self._drain()
        # Takip sorusunda bip yok: kullanıcı zaten konuşuyor (bip sözünü bölüp kayda girerdi).
        pcm = self._record(floor, first)
        if pcm.size == 0:
            self._set_state("idle")
            return
        self._set_state("transcribing")
        text = self.stt.transcribe(pcm).strip()
        text = re.sub(r"^(hey\s+)?jarvis[,.!\s]*", "", text, flags=re.I).strip()
        if not text:
            self._set_state("idle")
            return
        if is_hallucination(text, getattr(self.stt, "prompt", "")):
            log.info("Gürültüden uydurulmuş söz yok sayıldı: %s", text)
            self._set_state("idle")
            return
        recent = self.tts.spoken.recent()
        during = self._heard_in_tail
        if is_echo(text, recent, during_playback=during):
            log.info("Kendi sesim yok sayıldı (yankı): %s", text)
            self._set_state("idle")
            return
        log.info("Duyulan: %s", text)
        self._emit("voice_transcript", text=text)
        self._route(text, woke)

    def _route(self, text: str, woke: bool = False):
        """Duyulan söz: bekleyen onayın yanıtı mı, Canlı Mod'a verilecek ilk söz mü, normal istek mi?"""
        bus = self.core.bus
        ans = confirm_answer(text) if bus.pending_confirms() else None
        if ans is not None:
            self._asking = False
            self._turn_active = True   # onaydan sonra görev sürer; cümle aralarında dinleme
            bus.resolve_confirm(None, ans)
            self.tts.say("Onaylandı." if ans else "İptal edildi.")
            self._set_state("idle")
            return
        self._set_state("processing")
        if woke and self.core.hands_free_ready():
            self.core.hands_free(text)
            return
        self._held_source = self._source if self._turn_active else None
        self._source = "voice"
        self.core.submit(text, source="voice")
