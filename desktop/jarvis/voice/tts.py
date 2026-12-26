"""Seslendirme: seçilen motorla (Edge, Windows, Cartesia, Fish Audio) akan konuşma.

Cümleler kuyruğa alınır; ses geldikçe çalınır, bir cümle çalarken sonraki hazırlanır (boşluksuz konuşma).
stop() ile anında susturulabilir (kullanıcı araya girdiğinde). Seçilen motor yanıt vermezse Jarvis
sessiz kalmaz: Microsoft sesine, o da olmazsa Windows sesine geçer ve nedenini bir kez bildirir.

LiveVoice: Canlı Mod'da modelin yazısını akarken aynı motorlarla söyler."""

from __future__ import annotations

import asyncio
import logging
import queue
import re
import threading
import time
from contextlib import aclosing
from typing import Callable, Optional

from .echo import SpokenLog
from .engines import LABELS, EdgeEngine, Engine, SapiEngine, VoiceError, make_engine
from .player import Speaker
from .timbre import Timbre

log = logging.getLogger("jarvis.tts")

_CODE_BLOCK = re.compile(r"```.*?```", re.S)
_MD = re.compile(r"[*_#>`|]+")
_URL = re.compile(r"https?://\S+")
AHEAD_S = 14.0        # çalınandan en çok bu kadar ileriye ses hazırla (araya girilirse kredi boşa gitmesin)
KEEP_OPEN_S = 25.0    # sustuktan sonra ses aygıtı bu kadar açık kalır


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


_END = re.compile(r"[.!?…]+[\"'”’)\]]*\s+|\n+")
_CLAUSE = re.compile(r"[,;:—–]\s+")
# nokta cümle sonu değil: "3. madde", "Dr. Kaya", "vb. şeyler"
_NOT_END = re.compile(r"(?:^|\s)(?:\d+|dr|prof|doç|av|sn|no|örn|vb|vs|bkz|yy|mr|mrs|ms|st)\.\s*$", re.I)


class Chunker:
    """Akan yazıyı söylenecek parçalara böler: ilk parça kısa (ses çabuk başlasın), sonrası cümle cümle."""

    def __init__(self, first_min: int = 24, max_len: int = 240):
        self.first_min, self.max_len = first_min, max_len
        self.buf = ""
        self.count = 0

    def push(self, delta: str) -> list[str]:
        self.buf += delta
        out: list[str] = []
        while True:
            cut = self._cut()
            if not cut:
                return out
            part, self.buf = self.buf[:cut].strip(), self.buf[cut:]
            if part:
                out.append(part)
                self.count += 1

    def _cut(self) -> int:
        for m in _END.finditer(self.buf):
            if not _NOT_END.search(self.buf[:m.end()]) and m.start() > 0:
                return m.end()
        if self.count == 0:   # ilk söz: uzun cümleyi bekleme, virgülde başla
            for m in _CLAUSE.finditer(self.buf):
                if m.start() >= self.first_min:
                    return m.end()
        if len(self.buf) > self.max_len:
            i = self.buf.rfind(" ", 60, self.max_len)
            return i + 1 if i > 0 else self.max_len
        return 0

    def sentence(self) -> str:
        """Tampondaki yazı bitmiş bir cümleyse (ardından boşluk gelmemiş olsa da) onu alır."""
        t = self.buf.rstrip()
        if not re.search(r"[.!?…][\"'”’)\]]*$", t) or _NOT_END.search(t):
            return ""
        self.buf = ""
        self.count += 1
        return t.strip()

    def flush(self) -> str:
        part, self.buf, self.count = self.buf.strip(), "", 0
        return part


class TTS:
    def __init__(self, engine: str = "edge", voice: str = "tr-TR-AhmetNeural", rate: str = "+10%",
                 make: Optional[Callable[[str], Optional[Engine]]] = None, timbre: str = "jarvis"):
        """make(motor adı) → Engine: ayarlara göre motor kurar (yoksa yalnız Edge/Windows)."""
        self.engine = engine
        self.voice = voice
        self.rate = rate
        self._make = make
        self._eng: Optional[Engine] = None
        self.timbre = Timbre(timbre)
        self.player = Speaker()
        self.q: "queue.Queue[str]" = queue.Queue()
        self._speaking = threading.Event()
        self._gen = 0
        self._dead: dict[str, float] = {}   # anahtar/kredi hatası veren motor: bu ana kadar denenmez
        self.on_state = None  # callable(bool) konuşma başladı/bitti
        self.on_notice = None  # callable(str) yedek sese geçildi
        self.last_end = 0.0       # son konuşmanın bittiği an
        self.spoken = SpokenLog()  # son söylenenler (metin yankı filtresi)
        self._flat = 0.0
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._wake: Optional[asyncio.Event] = None
        self._cur: Optional[asyncio.Task] = None
        self._cur_gen = 0
        self._stale = False       # ayar değişti: sonraki cümlede motor yeniden kurulur
        threading.Thread(target=lambda: asyncio.run(self._main()), daemon=True, name="tts").start()

    @property
    def speaking(self) -> bool:
        return self._speaking.is_set() or not self.q.empty()

    @property
    def level(self) -> float:
        """Çalınan sesin seviyesi (yankı kapısı için)."""
        return self._flat or self.player.level

    def say(self, text: str):
        if self.engine == "none":
            return
        t = speakable(text)
        if t:
            self.spoken.add(t)
            self.q.put(t)
            self._call(self._wake and self._wake.set)

    def stop(self):
        self._gen += 1
        gen = self._gen
        try:
            while True:
                self.q.get_nowait()
        except queue.Empty:
            pass
        self.player.clear()
        self._call(lambda: self._cancel(gen))

    def configure(self, engine: str, voice: str, rate: str, timbre: str = "jarvis"):
        """Ayarlar değişti: sıradaki cümle yeni sesle söylenir."""
        self.engine, self.voice, self.rate = engine, voice, rate
        self.timbre.set_mode(timbre)
        self._dead.clear()
        self._stale = True

    def warm(self):
        """Yanıt hazırlanırken ses bağlantısını önceden aç (ilk cümle gecikmesin)."""
        def go():
            self._cur_warm = asyncio.create_task(self._warm())
        if self.engine in ("cartesia", "fish"):
            self._call(go)

    # ----------------------------------------------------------- iş parçacığı
    def _call(self, fn):
        loop = self._loop
        if loop is not None and fn:
            try:
                loop.call_soon_threadsafe(fn)
            except RuntimeError:   # program kapanıyor
                pass

    def _cancel(self, gen: int):
        """Süren cümleyi bırak (stop()'tan sonra başlamış yeni bir cümleye dokunma)."""
        if self._cur is not None and not self._cur.done() and self._cur_gen < gen:
            self._cur.cancel()

    def _drop_engine(self):
        old, self._eng = self._eng, None
        if old is not None:
            self._closing = asyncio.create_task(old.aclose())

    async def _warm(self):
        try:
            if self.engine in self._order()[:1]:
                await self._engine(self.engine).warm()
        except Exception as e:
            log.debug("ses bağlantısı önceden açılamadı: %s", e)

    async def _main(self):
        self._wake = asyncio.Event()
        self._loop = asyncio.get_running_loop()
        while True:
            self._wake.clear()
            try:
                text = self.q.get_nowait()
            except queue.Empty:
                try:
                    await asyncio.wait_for(self._wake.wait(), KEEP_OPEN_S)
                except asyncio.TimeoutError:
                    self.player.close()   # uzun sessizlik: ses aygıtını bırak (kulaklık değişmiş olabilir)
                continue
            self._set_state(True)
            try:
                await self._talk(text)
            except Exception as e:
                log.warning("TTS hatası: %s", e)
            finally:
                if self.q.empty():
                    self._set_state(False)

    async def _talk(self, text: Optional[str]):
        """Kuyruk boşalana kadar: sentezle → çalara ver; ses bitene dek yeni cümle beklenir."""
        while text is not None:
            gen = self._cur_gen = self._gen
            self._cur = asyncio.create_task(self._speak(text, gen))
            try:
                await self._cur
            except asyncio.CancelledError:
                self.timbre.reset()
            if self.q.empty():
                tail = self.timbre.flush()
                if tail and gen == self._gen and self.player.opened:
                    self.player.feed(tail)
            text = None
            while text is None:
                try:
                    text = self.q.get_nowait()
                except queue.Empty:
                    if not (self.player.opened and self.player.playing):
                        return
                    await asyncio.sleep(0.03)

    async def _speak(self, text: str, gen: int):
        async with aclosing(self.audio(text)) as chunks:
            async for pcm in chunks:
                if gen != self._gen:
                    self.timbre.reset()
                    return
                if isinstance(pcm, tuple):      # son çare: Windows sesi doğrudan hoparlörden
                    await asyncio.to_thread(self._say_direct, pcm[1])
                    return
                if not self.player.opened:
                    self.player.start()
                self.player.feed(self.timbre.process(pcm))
                while self.player.pending > AHEAD_S and gen == self._gen:
                    await asyncio.sleep(0.1)

    # ----------------------------------------------------------- motorlar
    def _engine(self, name: str) -> Optional[Engine]:
        if self._stale or self._eng is None or self._eng.name != name:
            self._stale = False
            self._drop_engine()
            if self._make is not None:
                self._eng = self._make(name)
            else:
                self._eng = EdgeEngine(self.voice, self.rate) if name == "edge" else SapiEngine(rate=self.rate)
        return self._eng

    def _order(self) -> list[str]:
        now = time.time()
        order = [self.engine] + [n for n in ("edge", "sapi") if n != self.engine]
        return [n for n in order if self._dead.get(n, 0) < now]

    async def audio(self, text: str):
        """Metnin ses parçaları (PCM16 24 kHz bytes); hiçbir motor olmazsa ("sapi", metin)."""
        for name in self._order():
            started = False
            try:
                async with aclosing(self._engine(name).stream(text)) as chunks:
                    async for chunk in chunks:
                        started = True
                        yield chunk
                return
            except Exception as e:
                self._drop_engine()
                log.info("%s seslendiremedi: %s", LABELS.get(name, name), e)
                if name in ("cartesia", "fish"):
                    self._dead[name] = time.time() + (600 if getattr(e, "auth", False) else 45)
                    self._notice(name, e)
                if started:
                    return   # cümlenin yarısı söylendi: baştan başka sesle tekrarlama
        yield ("sapi", text)

    def _notice(self, name: str, e: Exception):
        if self.on_notice:
            try:
                self.on_notice(failure_note(name, e))
            except Exception:
                pass

    def _set_state(self, on: bool):
        (self._speaking.set if on else self._speaking.clear)()
        if not on:
            self.last_end = time.time()
        if self.on_state:
            try:
                self.on_state(on)
            except Exception:
                pass

    def _say_direct(self, text: str):
        """Ses çalardan geçmez; seviyesi bilinmediği için tipik değer bildirilir."""
        self._flat = 3000.0
        try:
            say_direct(text)
        finally:
            self._flat = 0.0


def failure_note(name: str, e: Exception) -> str:
    why = str(e) if isinstance(e, VoiceError) else type(e).__name__
    return f"{LABELS.get(name, name)} sesi kullanılamadı ({why}); şimdilik yedek sesle konuşuyorum."


def say_direct(text: str):
    """pyttsx3 ile doğrudan konuş (Windows sesi, internet yokken son çare); bitince döner."""
    try:
        import pyttsx3  # type: ignore
        eng = pyttsx3.init()
        for v in eng.getProperty("voices"):
            if "tr" in (v.id or "").lower() or "turk" in (v.name or "").lower():
                eng.setProperty("voice", v.id)
                break
        eng.say(text)
        eng.runAndWait()
    except Exception as e:
        log.warning("Windows seslendirmesi başarısız: %s", e)


async def synth(cfg, text: str) -> bytes:
    """Tek seferlik seslendirme (ör. Canlı Mod'un onay sorusu): seçili motor, olmazsa Edge, sonra Windows.
    Hiçbiri olmazsa boş döner."""
    seen = []
    for name in (cfg.voice.tts_engine, "edge", "sapi"):
        if name in seen or name == "none":
            continue
        seen.append(name)
        eng = make_engine(cfg, name)
        try:
            return await eng.pcm(speakable(text))
        except Exception as e:
            log.info("%s seslendiremedi: %s", LABELS.get(name, name), e)
        finally:
            await eng.aclose()
    return b""


class _Slot:
    """Bir yanıtın sesi: sırası gelene kadar tamponda bekler (iki yanıt üst üste binmesin)."""
    __slots__ = ("turn", "buf", "done")

    def __init__(self):
        self.turn, self.buf, self.done = None, [], False


class LiveVoice:
    """Canlı Mod'da dış ses: modelin yazısını akarken seçilen motorla söyler.

    push(yazı) → end() (yanıt bitti) · cancel() (araya girildi). Ses feed(pcm) ile Canlı Mod'un hoparlörüne
    gider; böylece yankı kapısı ve söz kesme aynen çalışır. Motor hata verirse on_fail(hata) bir kez
    çağrılır (Canlı Mod modelin kendi sesine döner)."""
    QUIET_S = 0.3      # yazı bu kadar süre gelmezse: biten cümle beklemeden söylenir

    def __init__(self, engine: Engine, feed: Callable[[bytes], None], on_fail: Callable[[Exception], None],
                 on_first: Optional[Callable[[], None]] = None):
        self.engine = engine
        self._feed, self.on_fail, self.on_first = feed, on_fail, on_first
        self.chunks = Chunker()
        self.gen = 0
        self._q: list[str] = []
        self._task: Optional[asyncio.Task] = None
        self._slots: list[_Slot] = []     # sırayla çalınacak akan bağlamlar (Cartesia); ilki çalan
        self._open: Optional[_Slot] = None
        self._heard = False               # bu yanıtta ses gelmeye başladı mı
        self._timer: Optional[asyncio.TimerHandle] = None
        self._whole = False               # model yazıyı bitirdi: kalan söz de beklemeden söylenir
        self.dead = False

    @property
    def busy(self) -> bool:
        """Söylenecek ya da hazırlanan söz var mı?"""
        return bool(self._timer or self._q or self._slots or (self._task and not self._task.done()))

    def push(self, delta: str):
        if self.dead:
            return
        for part in self.chunks.push(delta):
            self._say(part)
        self._arm()

    def written(self):
        """Model yanıtı üretmeyi bitirdi (yazının son parçaları birazdan gelebilir)."""
        self._whole = True
        self._arm()

    def _arm(self):
        if self._timer:
            self._timer.cancel()
        self._timer = asyncio.get_running_loop().call_later(self.QUIET_S, self._quiet) if not self.dead else None

    def _quiet(self):
        self._timer = None
        if self._whole:
            self.end()
            return
        rest = self.chunks.sentence()
        if rest:
            self._say(rest)

    def end(self):
        """Yanıt tamamlandı: kalan yarım cümleyi de söyle."""
        self._whole = False
        if self._timer:
            self._timer.cancel()
            self._timer = None
        if self.dead:
            return
        rest = self.chunks.flush()
        if rest:
            self._say(rest)
        if self._open is not None:
            self._open.turn.end()
            self._open = None
        self._heard = False

    def cancel(self):
        """Araya girildi: hazırlanan ve sıradaki her şeyi bırak."""
        self.gen += 1
        self._whole = False
        if self._timer:
            self._timer.cancel()
            self._timer = None
        self.chunks.flush()
        self._q.clear()
        if self._task:
            self._task.cancel()
            self._task = None
        slots, self._slots, self._open, self._heard = self._slots, [], None, False
        for s in slots:
            s.turn.cancel()

    async def aclose(self):
        self.cancel()
        self.dead = True
        await self.engine.aclose()

    # ------------------------------------------------------------ iç
    def _out(self, pcm: bytes):
        if not self._heard:
            self._heard = True
            if self.on_first:
                self.on_first()
        self._feed(pcm)

    def _failed(self, gen: int, e: Exception):
        if gen != self.gen or self.dead:
            return
        self.dead = True
        self.cancel()
        self.on_fail(e if isinstance(e, VoiceError) else
                     VoiceError(f"{LABELS.get(self.engine.name, '')}: {type(e).__name__}"))

    def _slot(self) -> _Slot:
        """Akan yazı için yeni bağlam; sesi, önceki yanıtların sesi bitince çalınır."""
        s, gen = _Slot(), self.gen

        def feed(pcm: bytes):
            if gen != self.gen:
                return
            if self._slots and self._slots[0] is s:
                self._out(pcm)
            else:
                s.buf.append(pcm)

        def done():
            if gen != self.gen:
                return
            s.done = True
            if self._open is s:
                self._open = None
            while self._slots and self._slots[0].done:
                self._slots.pop(0)
                if self._slots:
                    for pcm in self._slots[0].buf:
                        self._out(pcm)
                    self._slots[0].buf.clear()
        s.turn = self.engine.turn(feed, lambda e: self._failed(gen, e), done)
        self._slots.append(s)
        return s

    def _say(self, text: str):
        text = speakable(text)
        if not text:
            return
        if hasattr(self.engine, "turn"):
            if self._open is None:
                self._open = self._slot()
            self._open.turn.say(text)
            return
        self._q.append(text)
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._work(self.gen))

    async def _work(self, gen: int):
        try:
            while self._q and gen == self.gen:
                async with aclosing(self.engine.stream(self._q.pop(0))) as chunks:
                    async for pcm in chunks:
                        if gen != self.gen:
                            return
                        self._out(pcm)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            self._task = None
            self._failed(gen, e)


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
