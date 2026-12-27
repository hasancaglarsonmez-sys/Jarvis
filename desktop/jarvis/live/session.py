"""Canlı Mod: Gemini Live API ile gerçek zamanlı konuşma + canlı ekran + PC kontrolü.

Akış (tek WebSocket, çift yönlü):
  mikrofon (PCM16 16 kHz, 100 ms parçalar)  ──►  Gemini Live
  ekran (JPEG, ~1 kare/sn, yalnız değişince) ──►
  ◄── ses (PCM16 24 kHz) → hoparlör           (kullanıcı araya girince "interrupted" → susar)
  ◄── toolCall → araç kaydı (look/act/open_app…) → toolResponse
  ◄── metin dökümleri (kullanıcı + Jarvis) → HUD sohbet akışı

Sunucu bağlantıyı periyodik olarak yeniler (goAway); oturum devam ettirme tutamacıyla
kesintisiz sürdürülür. Bağlam penceresi sıkıştırması sayesinde süre sınırı yoktur.

Ses motoru: istenirse modelin sesi yerine Cartesia, Fish Audio, Microsoft ya da Windows sesi konuşur
(live.voice_engine). Modelin kendi sesi çalınmaz; yazıya dökümü akarken seçilen motorla söylenir.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import re
import time
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Optional

from ..agent import prompts
from ..agent.jobs import Job, care_text, finished_text, is_slow, title_of
from ..agent.osvoice import confirm_answer, confirm_question
from ..agent.persona import bad_example
from ..llm.gemini import function_declarations, learn_refused
from ..llm.types import ToolSpec
from ..tools.registry import ToolResult
from ..voice import engines
from ..voice.echo import SENSITIVITY, EchoGate, SpokenLog, is_echo, is_hallucination
from ..voice.player import Speaker, rms as _rms
from ..voice.timbre import Timbre
from ..voice.tts import LiveVoice, failure_note, say_direct, synth
from .refusal import refusal_kind, refusal_text

if TYPE_CHECKING:
    from ..app import JarvisCore

log = logging.getLogger("jarvis.live")

WS_URL = ("wss://generativelanguage.googleapis.com/ws/"
          "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent")
IN_RATE, OUT_RATE = 16000, 24000
CHUNK = 1600  # 100 ms
# Ses modeli araç çağrısını bozunca transkripte "<ctrl46>" gibi iç belirteçler sızar: kullanıcıya gösterme
CTRL_TOKENS = re.compile(r"<(?:ctrl|unused)\d+>", re.I)


def strip_ctrl(text: str | None) -> str:
    return CTRL_TOKENS.sub("", text or "")


# Model yalnızca "<ctrl46>" üretip susarsa (araç çağrısını beceremedi) kullanıcı hiçbir şey duymaz:
# bir kez bu notla yeniden denetilir
BLANK_RETRY = ("[sistem notu] Son yanıtın sese dönüşmedi (yalnızca iç belirteç çıktı), kullanıcı hiçbir "
               "şey duymadı. Son isteğe şimdi kısa ve sesli yanıt ver; bir iş gerekiyorsa uygun aracı çağır "
               "(3D model için make_3d_model, isteği düz cümleyle yaz).")


# Canlı Mod'da Jarvis'in bütün araçları açıktır. Yalnız şunlar ses modeline doğrudan verilmez: uzun kod ya da
# büyük JSON tarif yazmak gerekir, ses modeli bunu iyi yapamaz. O işler make_project, make_3d_model ve
# delegate_task ile güçlü metin modeline yaptırılır.
LIVE_SKIP = {"load_tools", "design_3d", "arduino_project", "create_project", "run_code", "micropython_run",
             "pi_python", "pi_write_file", "upgrade_rollback_source"}
LIVE_MAX_TOOLS = 126     # Gemini bir istekte en çok 128 işlev kabul ediyor
MUTE_GRACE_S = 5.0       # "beni dinleme": önce Jarvis'in kısa yanıtı bitsin
NOTE_QUIET_S = 1.2       # biten iş, konuşma arasında söylenir: bu kadar sessizlik beklenir
YES_SETTLE_S = 0.7   # "yap" + "ma" gibi parça parça gelen sözün devamı beklenir; "hayır" beklemez
IDLE_NOTE = "Sessizlik oldu; “Hey Jarvis” deyince yine buradayım."


class SetupRejected(Exception):
    """Google kurulumu reddetti: sebebine göre sıradaki deneme (bkz. attempts, LiveSession._after_refusal)."""


@dataclass(frozen=True)
class Attempt:
    """Bir kurulum denemesi. tools: full (bütün tarifler) · simple (yalnız tür ve açıklama) · none (araçsız)."""
    model: str
    think: bool = False     # "düşünmeden yanıt" ayarı gönderilsin mi (hızlı yanıt)
    minimal: bool = False   # yazı dökümü, oturum sürdürme gibi isteğe bağlı alanlar olmadan
    tools: str = "full"


def attempts(models: list[str]) -> list[Attempt]:
    """Denenecek kurulumlar, en iyiden en sadeye. Hiçbiri olmazsa Jarvis araçsız da olsa konuşabilsin."""
    out: list[Attempt] = []
    for m in models:
        if m not in NO_THINK_LIVE:
            out.append(Attempt(m, think=True))
        out += [Attempt(m), Attempt(m, minimal=True)]
    for m in models[:1]:
        out += [Attempt(m, tools="simple"), Attempt(m, minimal=True, tools="simple"),
                Attempt(m, minimal=True, tools="none")]
    return out


# ------------------------------------------------------------------- ses
class Mic:
    def __init__(self, device: Optional[int], loop: asyncio.AbstractEventLoop):
        self.device = device
        self.loop = loop
        self.queue: asyncio.Queue[bytes] = asyncio.Queue(maxsize=50)
        self._stream = None
        self.level = 0.0

    def start(self):
        import sounddevice as sd  # type: ignore
        self._stream = sd.RawInputStream(samplerate=IN_RATE, channels=1, dtype="int16",
                                         blocksize=CHUNK, device=self.device,
                                         callback=self._cb)
        self._stream.start()

    def _cb(self, indata, frames, time_info, status):
        data = bytes(indata)
        self.level = _rms(data)
        self.loop.call_soon_threadsafe(self._put, data)

    def _put(self, data: bytes):
        if self.queue.full():
            try:
                self.queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        self.queue.put_nowait(data)

    def close(self):
        if self._stream is not None:
            try:
                self._stream.stop()
                self._stream.close()
            except Exception:
                pass
            self._stream = None


# --------------------------------------------------------------- oturum
def vad_config(speech_gate: bool, silence_ms: float) -> dict:
    """Sunucu konuşma algılayıcısı. Konuşma kapısı açıkken sunucuya zaten yalnızca konuşma (ya da tam
    sessizlik) gider: algılayıcıyı ayrıca kısmak kısa/kısık sözleri kaçırır ("evet", "dur"). Kapı
    kapalıysa gürültüden hayali söz duyulmasın diye düşük hassasiyet."""
    if speech_gate:
        return {"silenceDurationMs": int(silence_ms), "prefixPaddingMs": 120}
    return {"startOfSpeechSensitivity": "START_SENSITIVITY_LOW",
            "silenceDurationMs": int(silence_ms), "prefixPaddingMs": 300}


MUTE_MAX_S = 10.0   # gürültüye verilen yanıtın susturulması en çok bu kadar sürer
SPARE_MAX = OUT_RATE * 2 * 25   # dış ses başlamazsa çalınmak üzere saklanan model sesi (en çok 25 sn)
# Hızlı yanıt: yerel ses modelinin yanıttan önceki düşünmesi kapalı. Kabul etmeyen model öğrenilir
# (bu oturum boyunca bir daha denenmez). live-web.js ile aynı.
LIVE_THINKING = {"thinkingBudget": 0}
NO_THINK_LIVE: set[str] = set()
DEFAULT_VOICE = "Charon"
TOOL_LEVELS = ("full", "simple", "none")
# Jarvis'in sözünü kesen sesin yazısı geç gelir: kesintiden bu kadar sonrasına kadar gelen yazı,
# yankı denetiminde "Jarvis konuşurken duyuldu" sayılır (ör. "Efendim stabilite")
CUT_ECHO_S = 4.0
RESUME_CUT = ("[sistem notu] Az önce duyduğun söz senin kendi sesinin yankısıydı, kullanıcı bir şey "
              "söylemedi; onu yok say. Kesilen cevabını kaldığın yerden kısaca tamamla, baştan başlama.")
CAM_HOLD_S = 3.0      # kamera karesi gelirken ekran gönderimi bu kadar durur
CAM_IDLE_S = 3.0      # boştayken kamera karesi en çok bu sıklıkla (bağlam şişip yanıt yavaşlamasın)
CAM_COMMENT_GAP_S = 25.0   # kendiliğinden kamera yorumları arası en az süre
CAM_QUIET_S = 6.0     # kullanıcı bu kadar süredir konuşmuyorsa yorum yapılabilir
CAM_NUDGE = ("[kamera] (sistem notu — kullanıcı bunu söylemedi) Kamerada yeni bir şey oldu. "
             "Gördüğün yeni şeyi TEK kısa, doğal ve sıcak cümleyle yorumla ya da kısa bir soru sor. "
             "Görünüş hakkında kırıcı olma, kimlik tahmini yapma. Bu notu anma.")


class LiveSession:
    def __init__(self, core: "JarvisCore"):
        self.core = core
        self.state = "off"  # off | connecting | listening | speaking | acting | error
        self.model = ""
        self._task: Optional[asyncio.Task] = None
        self._ws = None
        self._handle: Optional[str] = None
        self._stopping = False
        self._frame_now = asyncio.Event()
        self._last_frame_hash = ""
        self._last_frame_at = 0.0
        self._user_text = ""
        self._bot_text = ""
        self._user_in_guard = False
        self._bot_log = SpokenLog()
        self._gate = EchoGate(min_barge=core.cfg.live.barge_in_level)
        self._mute_turn = False
        self._mute_at = 0.0
        self._cut_at = 0.0          # Jarvis konuşurken sözü kesildi (yankı olabilir)
        self._cam_sent_at = 0.0     # son kamera karesi
        self._resume_cut = False    # yankıyla kesilen cevap tamamlatılacak
        self._turn_junk = self._turn_ok = False   # bu turda yalnız iç belirteç mi geldi / gerçek yanıt mı
        self._blank_retried = False               # boş yanıt için yeniden deneme (kullanıcı sözü başına bir)
        self._cam_until = 0.0
        self._cam_comment_at = 0.0
        self._user_at = 0.0
        self._session_at = 0.0
        self._tool_tasks: dict[str, asyncio.Task] = {}
        self.speaker: Optional[Speaker] = None
        self.mic: Optional[Mic] = None
        self._first = ""          # "Hey Jarvis" ile söylenen ilk söz: bağlanınca verilir
        self._idle_s = 0.0        # bu kadar sessizlikte kapan (0: kapanma)
        self._busy_at = 0.0       # son konuşma ya da iş
        self._hold_mic = False    # onay sorusu başka ses yolundan okunuyor: mikrofonu gönderme
        self._mute = (0.0, 0.0)   # "beş dakika beni dinleme": bu aralıkta mikrofon yerine sessizlik gider
        self._yes_task: Optional[asyncio.Task] = None
        self._voice: Optional[LiveVoice] = None   # dış ses motoru (None: modelin kendi sesi)
        self._voice_off = False   # bu oturumda dış ses çalışmadı: modelin kendi sesi
        self._spare = bytearray()  # dış ses hiç başlayamazsa çalınacak model sesi
        self._timbre = Timbre(core.cfg.voice.timbre)
        self._voice_name = core.cfg.live.voice   # kurulumda bildirilen model sesi
        self._bad_voice = ""      # Google'ın kabul etmediği ses adı (yerine DEFAULT_VOICE konuşur)
        self._decls: list[dict] = []   # son kurulumda gönderilen araç tarifleri (ret sırası bunlara göre)
        self._drops = 0           # bu açılışta araç yüzünden kaç kez reddedildi
        self._unthink = ""        # "düşünmeden" ayarıyla reddedilen model (onsuz açılırsa öğrenilir)
        self._opened = False      # bu açılışta gerçekten bağlanıldı mı
        self._turn_over = True    # sunucuya göre yanıt bitti (dış ses hâlâ konuşuyor olabilir)
        self._turn_no = 0
        self._ctx = None
        self._unsub = None
        self._late_jobs: list[Job | str] = []   # henüz söylenmemiş: arka planda biten işler ve kendiliğinden sözler
        self._late_now = asyncio.Event()

    # ---------------------------------------------------------- dış arayüz
    @property
    def running(self) -> bool:
        """Buradaki (Gemini) oturum açık mı?"""
        return self._task is not None and not self._task.done()

    @property
    def gpt(self):
        """ChatGPT Live; PC'de konuşuluyorsa onu, yoksa None verir."""
        g = getattr(self.core, "gpt_live", None)
        return g if g is not None and g.host_active else None

    @property
    def active(self) -> bool:
        return self.running or self.gpt is not None

    def ready(self) -> bool:
        """Sorulmadan bilinebildiği kadarıyla Canlı Mod açılabilir mi?"""
        g = getattr(self.core, "gpt_live", None)
        return bool(self.api_key() or (g and g.available() and (self.core.cfg.live.provider == "chatgpt"
                                                                or g.logged_in)))

    def status(self) -> dict:
        if self.gpt and not self.running:
            return self.gpt.status()
        return {"active": self.running, "state": self.state, "model": self.model, "provider": "gemini",
                "screen": self.core.cfg.live.send_screen,
                "camera": time.time() < self._cam_until,
                "voice": self._voice.engine.name if self._voice else "model",
                "mic_level": round(self.mic.level if self.mic else 0.0),
                "out_level": round(self.speaker.level if self.speaker else 0.0)}

    def api_key(self) -> str:
        for pc in self.core.cfg.llm.providers:
            if pc.type == "gemini" and pc.enabled:
                key = self.core.cfg.effective_key(pc)
                if key:
                    return key
        return ""

    async def start(self, first: str = "") -> dict:
        """first: "Hey Jarvis" ile söylenen ilk söz (eller serbest); bağlantı kurulunca verilir ve
        uzun sessizlikte oturum kendiliğinden kapanıp uyandırma kelimesine dönülür."""
        if self.active:
            if first:
                await self.send_text(first)
            return self.status()
        idle = max(0.0, self.core.cfg.live.idle_minutes) * 60 if first else 0.0
        g = getattr(self.core, "gpt_live", None)
        use = self.core.cfg.live.provider == "chatgpt"
        if g and not use and not self.api_key() and g.available():
            use = (await g.account())["logged_in"]     # Gemini anahtarı yok ama ChatGPT hesabı var
        if g and use:
            g.open(first.strip(), idle)
            return self.status()
        return await self.start_gemini(first)

    async def start_gemini(self, first: str = "") -> dict:
        if not self.api_key():
            await self.core.bus.emit("error", message="Canlı Mod için Ayarlar'dan bir Gemini API anahtarı girin "
                                                      "(aistudio.google.com) ya da ChatGPT hesabıyla giriş yapın "
                                                      "(Ayarlar → Canlı Mod).")
            return self.status()
        self._stopping = False
        self._handle = None
        self._first = first.strip()
        self._idle_s = max(0.0, self.core.cfg.live.idle_minutes) * 60 if first else 0.0
        self._busy_at = time.time()
        self._task = asyncio.create_task(self._run(), name="jarvis-live")
        return self.status()

    async def stop(self) -> dict:
        if self.gpt:
            await self.gpt.stop()
        self._stopping = True
        if self._ws is not None:
            try:
                await self._ws.close()
            except Exception:
                pass
        if self._task is not None:
            try:
                await asyncio.wait_for(asyncio.shield(self._task), 5)
            except Exception:
                self._task.cancel()
        return self.status()

    async def toggle(self) -> dict:
        return await (self.stop() if self.active else self.start())

    async def send_text(self, text: str, note: str = ""):
        """Canlı oturuma yazılı mesaj (HUD'dan veya iPhone'dan). note: yalnızca modele giden ön bilgi
        (ör. "az önceki kare kullanıcının gönderdiği resim"); sohbette görünmez."""
        if self.gpt:
            await self.gpt.send_text(text, note)
            return
        if self._mute[1] > time.time():
            await self.mute(0)
        if self._ws is not None and text.strip():
            await self._send({"realtimeInput": {"text": (note.strip() + " " if note.strip() else "") + text}})
            self.core.memory.add_message("default", "user", text.strip())   # yazılan da sohbete/hafızaya girer
            await self.core.bus.emit("user_message", text=text, source="live", session="live")

    async def camera_frame(self, jpeg: bytes, comment: bool = False, force: bool = False) -> bool:
        """Arayüzün yakaladığı kamera karesi (PC web kamerası ya da telefon). Kamera açıkken ekran
        gönderimi durur; Jarvis kullanıcıyı görür. comment=True: sahne değişti — kullanıcı
        sessizse ve Jarvis konuşmuyorsa ara sıra kendiliğinden kısa bir yorum yapar."""
        media = getattr(self.core, "media", None)
        if jpeg and not force and media is not None:
            media.live_frame = (jpeg, time.time())      # "elimde ne var?": camera_snapshot bu kareye bakar
        if self.gpt and jpeg:
            if force:       # ses modeli görüntü almaz: gönderilen resmi iş modeli, arkadan gelen yazıyla görür
                self.gpt.image(jpeg)
            return force
        if self._ws is None or not jpeg:
            return False
        now = time.time()
        # force: kullanıcının gönderdiği resim — her zaman gider, ekran karesi bir süre onu ezmesin
        self._cam_until = now + (CAM_HOLD_S * 2 if force else CAM_HOLD_S)
        # her kare modelin belleğini doldurur: boştayken (kimse konuşmuyor, sahne aynı) 3 sn'de bir yeter
        busy = self._gate.is_open() or self.state == "acting" or now - self._user_at < 5
        if force or busy or comment or now - self._cam_sent_at >= CAM_IDLE_S:
            await self._send_frame(jpeg)
            self._cam_sent_at = now
        if comment and self.state == "listening" and now - self._cam_comment_at > CAM_COMMENT_GAP_S \
                and now - self._user_at > CAM_QUIET_S and now - self._session_at > 8 \
                and not (self.speaker and self.speaker.playing):
            self._cam_comment_at = now
            await self._send({"realtimeInput": {"text": CAM_NUDGE}})
        return True

    # ------------------------------------------------------------ ses motoru
    def voice_engine(self) -> str:
        """Canlı Mod'da konuşacak ses motoru; "" = modelin kendi sesi."""
        cfg = self.core.cfg
        want = cfg.live.voice_engine
        if want == "auto":   # klon ses seçilmişse Canlı Mod da onunla konuşur
            want = cfg.voice.tts_engine if cfg.voice.tts_engine in ("cartesia", "fish") else "model"
        return want if want in engines.ENGINES and engines.configured(cfg, want) else ""

    def _make_voice(self) -> Optional[LiveVoice]:
        name = "" if self._voice_off else self.voice_engine()
        eng = engines.make_engine(self.core.cfg, name) if name else None
        if eng is None:
            return None
        voice = LiveVoice(eng, self._play, self._voice_failed, self._spare.clear)

        async def warm():
            try:
                await eng.warm()
            except Exception as e:
                if not voice.dead:
                    voice.dead = True
                    self._voice_failed(e)
        self._warm = asyncio.create_task(warm())
        return voice

    async def refresh_voice(self):
        """Ses ayarı değişti: konuşma kesilmeden yeni sesle sürer. Modelin kendi sesi değiştiyse
        bağlantı (oturum devam ettirilerek) yenilenir."""
        self._timbre.set_mode(self.core.cfg.voice.timbre)
        if self.gpt:
            await self.gpt.voice_changed()
        if not self.running:
            return
        self._voice_off = False
        old, self._voice = self._voice, self._make_voice()
        if old is not None:
            await old.aclose()
        if self._voice is None and self._ws is not None and self._voice_name != self._model_voice():
            log.info("Canlı Mod: ses değişti, bağlantı yenileniyor")
            asyncio.create_task(self._renew())

    async def _renew(self):
        """Bağlantıyı söz arasında yeniler: süren yanıt ve araç sonucu yarıda kalmasın."""
        ws, end = self._ws, time.time() + 12
        while self._ws is ws and time.time() < end and not self._quiet():
            await asyncio.sleep(0.2)
        if ws is not None and self._ws is ws:
            await ws.close()

    async def options_changed(self, key: str):
        """Sesle değişen ayar (jarvis_settings) açık oturumda da hemen geçerli olsun."""
        cfg = self.core.cfg.live
        if key == "gemini_voice":
            await self.refresh_voice()
        elif key == "mic_sensitivity" and self.gpt:
            await self.gpt.voice_changed()
        elif key == "mic_sensitivity" and self._gate is not None:
            self._gate.min_speech = cfg.min_speech * SENSITIVITY.get(cfg.sensitivity, 1.0)
        elif key == "idle_minutes" and self._idle_s > 0:
            self._idle_s = max(0.0, cfg.idle_minutes) * 60 or 1e9

    async def cannot_use(self, provider: str) -> str:
        """Bu yapay zekâyla Canlı Mod açılabilir mi? Açılamazsa sebebi."""
        if provider != "chatgpt":
            return "" if self.api_key() else "Gemini Live için önce Ayarlar ekranından Gemini API anahtarını girin."
        g = getattr(self.core, "gpt_live", None)
        if g is None or not g.available():
            return "ChatGPT Live için önce bilgisayara Codex kurulmalı (Ayarlar → Canlı Mod)."
        a = await g.account()
        # hesap bilgisi şu an okunamıyorsa bağlantı yine de denenir (CANLI düğmesiyle aynı)
        if not a["logged_in"] and a.get("error", "login") == "login":
            return "ChatGPT hesabıyla giriş yapılmamış; Ayarlar → Canlı Mod bölümünden giriş yapın."
        return ""

    async def switch(self):
        """Seçili yapay zekâya geçer (Gemini ↔ ChatGPT): Jarvis sözünü bitirince konuşma orada sürer."""
        await asyncio.sleep(1.0)
        end = time.time() + 14
        while self.active and time.time() < end and not (
                self.gpt.status()["state"] == "listening" if self.gpt else self._quiet()):
            await asyncio.sleep(0.2)
        if self.active:
            await self.stop()
            await self.start()

    async def mute(self, seconds: float):
        """"Beş dakika beni dinleme": yanıt bitince mikrofon kapanır; süre dolunca ya da yazınca açılır. 0: aç."""
        if self.gpt:
            await self.gpt.mute(seconds)
        else:
            start = time.time() + MUTE_GRACE_S
            self._mute = (start, start + seconds) if seconds > 0 else (0.0, 0.0)
        if self.active:
            m = f"{seconds / 60:g}".replace(".", ",")
            await self.core.bus.emit("live_state", **self.status(), note=(
                f"🔇 Mikrofon {m} dakika kapalı; yazarsanız ya da süre dolunca açılır" if seconds > 0
                else "🎙 Mikrofon açık"))

    def _play(self, pcm: bytes):
        if self.speaker:
            self.speaker.feed(self._timbre.process(pcm))

    def hush(self):
        """Durdur düğmesi / kısayolu: Canlı Mod'un sesini kes (ChatGPT Live'da süren iş de kesilir)."""
        if self.gpt:
            asyncio.ensure_future(self.gpt.interrupt())
        if self.running:
            self._hush()

    def _hush(self):
        """Çalan ve hazırlanan bütün sesi bırak (araya girildi ya da yanıt susturuldu)."""
        if self._voice is not None:
            self._voice.cancel()
        self._spare.clear()
        self._timbre.reset()
        if self.speaker:
            self.speaker.clear()

    def _voice_failed(self, e: Exception):
        """Dış ses konuşamadı: bu oturumda modelin kendi sesine dön; susmuş olma."""
        name = self._voice.engine.name if self._voice else ""
        log.info("Canlı Mod dış sesi kullanılamadı (%s): %s", name, e)
        self._voice, self._voice_off = None, True
        spare = bytes(self._spare)
        self._spare.clear()
        if spare:
            self._play(spare)
        note = failure_note(name, e).replace("şimdilik yedek sesle", "bu oturumda modelin kendi sesiyle")
        asyncio.create_task(self.core.bus.emit("llm_notice", text=note))

    def _late_voice(self) -> bool:
        """Sunucuya göre yanıt bitti ama dış ses hâlâ konuşuyor mu? (o zaman sunucu "kesildi" demez)"""
        return bool(self._voice is not None and self._turn_over and
                    (self._voice.busy or (self.speaker and self.speaker.playing)))

    async def _barge_late(self):
        self._cut_at = time.time()
        self._hush()
        await self._set_state("listening")

    # ------------------------------------------------------------- yaşam
    async def _set_state(self, s: str):
        if s != self.state:
            self.state = s
            await self.core.bus.emit("live_state", **self.status())

    async def _run(self):
        from ..agent.core import ToolContext
        core = self.core
        cfg = core.cfg.live
        loop = asyncio.get_running_loop()
        self._ctx = ToolContext(core.cfg, core.bus, core.agent, session="live", source="live",
                                loop=loop)
        self._opened = False
        await self._set_state("connecting")
        if core.voice:
            core.voice.set_paused(True)
            core.voice.tts.stop()
        self._unsub = core.bus.subscribe(self._on_bus)
        try:
            self.speaker = Speaker()
            self._voice_off, self._turn_over = False, True
            self._timbre.set_mode(core.cfg.voice.timbre)
            self._voice = self._make_voice()
            self.mic = Mic(core.cfg.voice.input_device, loop)
            try:
                self.speaker.start()
                self.mic.start()
            except Exception as e:
                raise RuntimeError(f"Ses aygıtı açılamadı: {e}") from e
            models = list(dict.fromkeys(m for m in [cfg.model, *cfg.fallback_models] if m))
            plan, failures, self._drops = attempts(models), 0, 0
            while not self._stopping:
                at = plan[0]
                try:
                    self.model = at.model
                    await self._session(at.model, at.minimal, at.think, at.tools)
                    failures = 0
                except SetupRejected as e:
                    log.warning("Live kurulumu reddedildi (%s): %s", at, e)
                    plan = self._after_refusal(plan, str(e))
                    if not plan:
                        raise RuntimeError(refusal_text(str(e), cfg.model)) from e
                    if plan[0].model != at.model:
                        self._handle = None
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    if self._stopping:
                        break
                    if self._opened and time.time() - self._session_at > 30:
                        failures = 0        # uzun süredir konuşuluyordu: saatler içindeki kopmalar birikmesin
                    failures += 1
                    log.info("Live bağlantısı koptu (%s), yeniden bağlanılıyor…", e)
                    if failures > 4:
                        raise RuntimeError(refusal_text(str(e), cfg.model) if refusal_kind(str(e)) != "other" else
                                           f"Google'a bağlanamıyorum; internet bağlantınıza bakın. ({e})") from e
                    await self._set_state("connecting")
                    await asyncio.sleep(min(8, 0.8 * failures))
        except asyncio.CancelledError:
            pass
        except Exception as e:
            log.warning("Canlı Mod hatası: %s", e)
            await core.bus.emit("error", message=f"Canlı Mod {'kapandı' if self._opened else 'açılamadı'}: {e}")
        finally:
            # Kapatılırken yarım kalan söz ve yanıt da sohbete/hafızaya yazılsın (eskiden kayboluyordu)
            try:
                if self._user_text.strip():
                    await self._flush_user()
                if self._bot_text.strip():
                    await self._flush_bot(interrupted=True)
            except Exception as e:   # kayıt hatası kapanışı engellemesin
                log.debug("Canlı Mod kapanış kaydı: %s", e)
            for t in self._tool_tasks.values():
                t.cancel()       # uzun iş kesilmez, arka planda sürer (jobs.run)
            self._tool_tasks.clear()
            left, self._late_jobs = self._late_jobs, []
            for job in left:     # konuşma kapanırken söylenemeyen sonuç sohbete yazılsın
                asyncio.create_task(core.announce(job) if isinstance(job, str) else core.job_done(job))
            voice, self._voice = self._voice, None
            if voice is not None:
                try:
                    await voice.aclose()
                except Exception as e:
                    log.debug("dış ses kapatılamadı: %s", e)
            if self.mic:
                self.mic.close()
            if self.speaker:
                self.speaker.close()
            self.mic = self.speaker = None
            self._ws = None
            if self._yes_task:
                self._yes_task.cancel()
                self._yes_task = None
            if self._unsub:
                self._unsub()
                self._unsub = None
            if core.voice:
                core.voice.set_paused(False)
            self.state = "off"
            note = {"note": IDLE_NOTE} if self._idle_s < 0 else {}
            # active burada elle: bu görev daha bitmediği için status() "açık" diyordu; hata verince CANLI
            # düğmesi kırmızı kalıyor, arayüz kapandığını hiç öğrenmiyordu
            await core.bus.emit("live_state", **{**self.status(), "active": False}, **note)
            lost, self._first = self._first, ""
            if lost and not self._idle_s < 0:   # bağlanılamadı: söylenen söz kaybolmasın, normal yoldan yapılsın
                core.submit(lost, source="voice")

    # ------------------------------------------------------------ kurulum
    def _model_voice(self) -> str:
        want = self.core.cfg.live.voice or DEFAULT_VOICE
        return DEFAULT_VOICE if want == self._bad_voice else want

    def _after_refusal(self, plan: list[Attempt], reason: str) -> list[Attempt]:
        """Reddedilen denemeden sonra kalan plan (boşsa vazgeçilir). Sebep belliyse boşuna denenmez."""
        at, kind = plan[0], refusal_kind(reason)
        if kind in ("key", "region", "access"):
            return []
        if kind in ("model", "quota"):          # bu model olmuyor: sıradaki modele geç
            return [a for a in plan if a.model != at.model]
        if kind == "voice" and self._voice_name != DEFAULT_VOICE:
            self._bad_voice = self._voice_name  # seçili ses kaldırılmış olabilir: varsayılanla aynı deneme
            return plan
        if kind == "tools":
            self._drops += 1
            if self._drops <= 12 and at.tools != "none" and learn_refused(reason, self._decls):
                # beğenilmeyen araç sadeleştirildi/ayıklandı: aynı deneme yinelenir. Ret sebebi yalnız ilk
                # sorunu gösterir; üst üste gelirse bütün tarifler sadeleştirilir
                return plan if self._drops < 4 or at.tools != "full" else \
                    [Attempt(at.model, at.think, at.minimal, "simple"), *plan[1:]]
            fewer = [a for a in plan[1:] if TOOL_LEVELS.index(a.tools) > TOOL_LEVELS.index(at.tools)]
            return fewer or [a for a in plan[1:] if a.model != at.model]
        if at.think:
            self._unthink = at.model            # bu ayarsız açılırsa öğrenilir (_session)
        return plan[1:]

    def tool_specs(self, remote: bool = False) -> list[ToolSpec]:
        """Canlı Mod araçları; remote=True: telefondaki Canlı Mod için (end_live orada)."""
        specs = self._tool_specs()
        return [s for s in specs if s.name != "end_live"] if remote else specs

    def system_prompt(self) -> str:
        """Telefondaki Canlı Mod için: ekran durumu da telefonun ekranınınkidir."""
        return self._system_prompt("remote")

    def _tool_specs(self) -> list[ToolSpec]:
        specs = [s for s in self.core.registry.specs() if s.name not in LIVE_SKIP][:LIVE_MAX_TOOLS - 2]
        specs.append(ToolSpec(
            "delegate_task",
            "Düşünme, kod yazma ya da birçok adım isteyen işi (program yazıp çalıştırma, var olan projeyi "
            "değiştirme, Raspberry Pi betiği, derin araştırma, çok dosyalı iş) bütün araçları kullanan güçlü "
            "ajana verir. Konuşma beklemez: iş arka planda sürer, bitince sonuç sana gelir. Aynı anda birkaç iş "
            "verebilirsin. Görevi kullanıcının verdiği bütün ayrıntılarla, eksiksiz tarif et.",
            {"type": "object", "properties": {"task": {"type": "string",
                                                       "description": "Görevin tam tarifi"}},
             "required": ["task"]}))
        specs.append(ToolSpec(
            "end_live", "Canlı modu kapatır (kullanıcı 'canlı modu kapat' derse).",
            {"type": "object", "properties": {"reason": {"type": "string",
                                                         "description": "Kısa sebep"}}}))
        return specs

    def _system_prompt(self, screen: str = "host") -> str:
        core = self.core
        facts = [t for _, t in core.memory.facts(30)]
        recent = core.memory.history("default", 30)
        extra = ""
        if recent:
            lines = [("Kullanıcı" if r == "user" else "Jarvis", " ".join(t.split())[:360]) for r, t in recent
                     if r == "user" or not bad_example(t)]
            extra = ("## Son konuşma (yazılı sohbet ve önceki Canlı Mod oturumları; daha eskisi için "
                     "conversation_search)\n" + "\n".join(f"- {who}: {t}" for who, t in lines))
        seen = core.agent.screens.prompt(screen)
        if seen:
            extra = (extra + "\n" + seen).strip()
        return prompts.build_system_prompt(
            user_name=core.cfg.agent.user_name, facts=facts, source="voice", extra=extra,
            workspace=str(core.cfg.workspace_dir), base=prompts.LIVE, agent_cfg=core.cfg.agent)

    def _setup(self, model: str, minimal: bool, think: bool = False, tools: str = "full") -> dict:
        cfg = self.core.cfg.live
        self._voice_name = self._model_voice()
        gen: dict[str, Any] = {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": self._voice_name}}},
        }
        self._decls = [] if tools == "none" else function_declarations(self._tool_specs(), tools == "simple")
        setup: dict[str, Any] = {
            "model": model if model.startswith("models/") else f"models/{model}",
            "generationConfig": gen,
            "systemInstruction": {"parts": [{"text": self._system_prompt()}]},
        }
        if self._decls:
            setup["tools"] = [{"functionDeclarations": self._decls}]
        if think:
            # Yerel ses modeli yanıttan önce varsayılan olarak düşünür: her yanıt 1-3 sn gecikiyordu
            gen["thinkingConfig"] = dict(LIVE_THINKING)
        if not minimal:
            setup["inputAudioTranscription"] = {}
            setup["outputAudioTranscription"] = {}
            setup["contextWindowCompression"] = {"slidingWindow": {}}
            setup["sessionResumption"] = {"handle": self._handle} if self._handle else {}
            setup["realtimeInputConfig"] = {
                "automaticActivityDetection": vad_config(cfg.speech_gate, cfg.silence_ms),
                "activityHandling": "START_OF_ACTIVITY_INTERRUPTS",
            }
            if cfg.media_resolution:
                gen["mediaResolution"] = cfg.media_resolution
        return {"setup": setup}

    async def _session(self, model: str, minimal: bool, think: bool = False, tools: str = "full"):
        import websockets  # type: ignore
        url = f"{WS_URL}?key={self.api_key()}"
        try:
            ws = await websockets.connect(url, max_size=None, ping_interval=20,
                                          open_timeout=20, close_timeout=3)
        except Exception as e:
            raise ConnectionError(f"bağlanılamadı: {type(e).__name__}") from None
        self._ws = ws
        try:
            await ws.send(json.dumps(self._setup(model, minimal, think, tools)))
            try:
                first = json.loads(await asyncio.wait_for(ws.recv(), 20))
            except websockets.ConnectionClosed as e:
                if getattr(e, "rcvd", None) is None:     # kapanış iletisi yok: ret değil, kopan bağlantı
                    raise ConnectionError(f"bağlantı koptu: {e}") from None
                reason = e.rcvd.reason or str(e)
                if refusal_kind(reason) == "busy":       # sunucu yoğun: kurulumda sorun yok, birazdan yine dene
                    raise ConnectionError(reason) from None
                raise SetupRejected(reason) from None
            if "setupComplete" not in first:
                raise SetupRejected(json.dumps(first)[:300])
            log.info("Canlı Mod bağlandı: %s%s", model, " (devam)" if self._handle else "")
            if not think and self._unthink == model:
                NO_THINK_LIVE.add(model)      # ret gerçekten düşünme ayarındandı: bir daha gönderme
            self._unthink = ""
            if tools == "none" and not self._opened:
                await self.core.bus.emit("llm_notice", text="Google araç listesini kabul etmedi: Canlı Mod bu kez "
                                         "yalnız konuşuyor. Bilgisayar işleri için yazılı sohbeti kullanın.")
            self._opened = True
            await self._set_state("listening")
            self._session_at = time.time()
            self._last_frame_hash = ""
            self._frame_now.set()
            first, self._first = self._first, ""
            tasks = [asyncio.create_task(self._mic_loop()),
                     asyncio.create_task(self._screen_loop()),
                     asyncio.create_task(self._recv_loop(ws)),
                     asyncio.create_task(self._level_loop())]
            tasks.append(asyncio.create_task(self._late_loop()))
            if self._idle_s > 0:
                tasks.append(asyncio.create_task(self._idle_loop()))
            if first:
                await self.send_text(first)
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
            for t in done:
                exc = t.exception()
                if exc and not isinstance(exc, asyncio.CancelledError):
                    raise exc
        finally:
            self._ws = None
            try:
                await ws.close()
            except Exception:
                pass

    async def _send(self, obj: dict):
        ws = self._ws
        if ws is None:
            return
        try:
            await ws.send(json.dumps(obj))
        except Exception as e:
            log.debug("live gönderim hatası: %s", e)

    # ------------------------------------------------------------ gönderim
    async def _level_loop(self):
        """HUD reaktörü ses seviyesiyle atsın diye (~8/sn)."""
        last = (-1, -1, False)
        while True:
            await asyncio.sleep(0.12)
            hear = bool(self.core.cfg.live.speech_gate and self._gate.is_open())
            lv = (round(self.mic.level) if self.mic else 0,
                  round(self.speaker.level) if self.speaker else 0, hear)
            if lv != last and (max(lv[:2]) > 120 or max(last[:2]) > 120 or hear != last[2]):
                last = lv
                try:
                    await self.core.bus.emit("live_level", mic=lv[0], out=lv[1], hear=hear)
                except Exception:
                    pass

    async def _idle_loop(self):
        """Eller serbest oturum: uzun süre konuşma ve iş yoksa kapanır; "Hey Jarvis" yine dinler."""
        while True:
            await asyncio.sleep(2)
            core, now = self.core, time.time()
            if self.state != "listening" or self._tool_tasks or (self.speaker and self.speaker.playing) \
                    or (self._voice and self._voice.busy) \
                    or core.bus.pending_confirms() or core.agent.busy or core.jobs.running() \
                    or (core.game and core.game.active) or (core.web and core.web.active):
                self._busy_at = now
            if now - max(self._busy_at, self._user_at) > self._idle_s:
                log.info("Canlı Mod: %.0f sn sessizlik, uyandırma kelimesine dönülüyor", self._idle_s)
                self._idle_s = -1.0   # kapanış notu ekrana yazılsın
                self._stopping = True
                asyncio.create_task(self.stop())
                return

    async def _mic_loop(self):
        cfg = self.core.cfg.live
        assert self.mic is not None
        # öğrenilen hoparlör→mikrofon yankı oranı bir sonraki oturuma devredilir
        self._gate = EchoGate(min_barge=cfg.barge_in_level, vad=cfg.speech_gate,
                              min_speech=cfg.min_speech, sensitivity=cfg.sensitivity,
                              coupling=self._gate.coupling if self._gate else None)
        while True:
            pcm = await self.mic.queue.get()
            if (self.core.voice and self.core.voice.muted) or self._hold_mic:
                continue
            if self._mute[0] <= time.time() < self._mute[1]:
                await self._send_audio(bytes(len(pcm)))
                continue
            chunks = [pcm]
            speaker_mode = cfg.audio_mode == "speaker" and self.speaker
            if speaker_mode:
                # Yankı kapısı: Jarvis konuşurken (ve hemen ardından) hoparlörden mikrofona dönen
                # kendi sesi gönderilmez; kullanıcı yankıdan belirgin yüksek konuşursa araya girer.
                chunks = self._gate.process(pcm, _rms(pcm), self.speaker.level, self.speaker.playing)
            elif cfg.speech_gate:
                chunks = self._gate.process(pcm, _rms(pcm))
            if self._gate.just_opened and self._late_voice():
                await self._barge_late()   # dış ses sürerken kullanıcı araya girdi
            if not chunks and cfg.speech_gate and not self._gate.guarded() and not (
                    speaker_mode and self.speaker.playing):
                # Konuşma kapısı kapalı: ortam gürültüsü yerine sessizlik (hayali cümle duyulmasın)
                chunks = [bytes(len(pcm))]
            for c in chunks:
                await self._send_audio(c)

    async def _send_audio(self, pcm: bytes):
        await self._send({"realtimeInput": {"audio": {
            "data": base64.b64encode(pcm).decode(), "mimeType": f"audio/pcm;rate={IN_RATE}"}}})

    async def _screen_loop(self):
        cfg = self.core.cfg.live
        from ..tools.computer import screen
        interval = 1.0 / max(0.2, min(cfg.fps, 4.0))
        while True:
            try:
                await asyncio.wait_for(self._frame_now.wait(), interval)
            except asyncio.TimeoutError:
                pass
            forced = self._frame_now.is_set()
            self._frame_now.clear()
            if not cfg.send_screen or time.time() < self._cam_until:
                continue   # kamera açıkken görüntü kanalı kameranın
            try:
                data, digest = await asyncio.to_thread(self._grab, screen, cfg.frame_width,
                                                       self.core.cfg.computer.monitor)
            except Exception as e:
                log.debug("ekran yakalanamadı: %s", e)
                await asyncio.sleep(2)
                continue
            # Değişmeyen ekranı tekrar gönderme (token tasarrufu); 15 sn'de bir tazele.
            if not forced and digest == self._last_frame_hash and \
                    time.time() - self._last_frame_at < 15:
                continue
            self._last_frame_hash, self._last_frame_at = digest, time.time()
            await self._send_frame(data)

    @staticmethod
    def _grab(screen, width: int, monitor: int) -> tuple[bytes, str]:
        shot = screen.capture(monitor, max_width=width)
        small = shot.image.convert("L").resize((48, 27))
        digest = hashlib.md5(small.tobytes()).hexdigest()
        return screen.encode(shot.image, 65).data, digest

    async def _send_frame(self, jpeg: bytes, mime: str = "image/jpeg"):
        await self._send({"realtimeInput": {"video": {
            "data": base64.b64encode(jpeg).decode(), "mimeType": mime}}})

    # ------------------------------------------------------------- alım
    async def _recv_loop(self, ws):
        bus = self.core.bus
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except (TypeError, json.JSONDecodeError):
                continue
            if "serverContent" in msg:
                await self._on_content(msg["serverContent"])
            if "toolCall" in msg:
                self._turn_ok = True
                calls = msg["toolCall"].get("functionCalls") or []
                t = asyncio.create_task(self._run_tools(calls))
                for c in calls:
                    self._tool_tasks[c.get("id") or c.get("name", "")] = t
            if "toolCallCancellation" in msg:
                for cid in msg["toolCallCancellation"].get("ids") or []:
                    t = self._tool_tasks.pop(cid, None)
                    if t:
                        t.cancel()
            if "sessionResumptionUpdate" in msg:
                upd = msg["sessionResumptionUpdate"]
                if upd.get("resumable") and upd.get("newHandle"):
                    self._handle = upd["newHandle"]
            if "goAway" in msg:
                log.info("Live sunucusu bağlantıyı yeniliyor (%s)", msg["goAway"].get("timeLeft"))
                await bus.emit("live_state", **self.status(), note="yeniden bağlanıyor")
                return  # dış döngü tutamaçla yeniden bağlanır

    async def _on_content(self, sc: dict):
        bus = self.core.bus
        if sc.get("interrupted"):
            # sözü kesen ses Jarvis konuşurken geldi: yazısı yankı denetiminde öyle sayılır
            if self.speaker and (self.speaker.playing or self._gate.guarded()):
                self._cut_at = time.time()
                if self._user_text.strip():
                    self._user_in_guard = True
            self._hush()
            self._turn_over = True
            # susturulan (gürültüye verilen) yanıt kesildiyse susturma da biter: kullanıcının
            # gerçek sözüne verilecek yanıt duyulmalı
            self._mute_turn = False
            self._turn_junk = self._turn_ok = False
            await self._flush_bot(interrupted=True)
            await self._set_state("listening")
        if self._mute_turn and time.time() - self._mute_at > MUTE_MAX_S:
            self._mute_turn = self._resume_cut = False
        it = strip_ctrl((sc.get("inputTranscription") or {}).get("text"))
        if it:
            if self.speaker and (self.speaker.playing or self._gate.guarded() or
                                 time.time() - self._cut_at < CUT_ECHO_S):
                self._user_in_guard = True
            self._user_text += it
            self._user_at = time.time()
            if self._late_voice() and self.core.cfg.live.audio_mode != "speaker":
                await self._barge_late()   # kulaklıkta yankı yok: duyulan söz kullanıcınındır
            await bus.emit("live_transcript", role="user", text=it)
            await self._maybe_voice_confirm(it)
        turn = sc.get("modelTurn")
        if turn:
            if self._user_text.strip():
                await self._flush_user()
            for part in turn.get("parts") or []:
                if self._mute_turn:
                    continue  # gürültüden uydurulmuş söze verilen yanıt seslendirilmez
                inline = part.get("inlineData")
                if CTRL_TOKENS.search(part.get("text") or ""):
                    self._turn_junk = True
                if inline and str(inline.get("mimeType", "")).startswith("audio/") and self.speaker:
                    self._turn_ok = True
                    self._turn_over = False
                    pcm = base64.b64decode(inline.get("data", ""))
                    if self._voice is None:
                        self._play(pcm)
                    elif len(self._spare) < SPARE_MAX:
                        self._spare.extend(pcm)
                    if self.state != "acting":
                        await self._set_state("speaking")
                elif strip_ctrl(part.get("text")).strip() and not part.get("thought"):
                    self._turn_ok = True
                    self._bot_text += strip_ctrl(part["text"])
                    await bus.emit("live_transcript", role="assistant", text=strip_ctrl(part["text"]))
        raw_ot = (sc.get("outputTranscription") or {}).get("text") or ""
        if CTRL_TOKENS.search(raw_ot) and not self._mute_turn:
            self._turn_junk = True
        ot = strip_ctrl(raw_ot)
        if ot.strip() and self._voice is not None and self._user_text.strip():
            await self._flush_user()   # söz yankı/uydurma çıkarsa yanıtı dış sesle de söylenmesin
        if ot.strip() and not self._mute_turn:
            self._turn_ok = True
            self._bot_text += ot
            if self._voice is not None:
                self._turn_over = False
                self._voice.push(ot)
            await bus.emit("live_transcript", role="assistant", text=ot)
        if sc.get("generationComplete") and self._voice is not None:
            self._voice.written()   # sunucu, sesin çalınması bitene kadar turnComplete yollamaz
        if sc.get("turnComplete"):
            if self._user_text.strip():
                await self._flush_user()
            if self._mute_turn:
                self._mute_turn, self._bot_text = False, ""
                await self._set_state("listening")
                if self._resume_cut:   # yankı Jarvis'in sözünü kesmişti: cevabını tamamlasın
                    self._resume_cut = False
                    await self._send({"realtimeInput": {"text": RESUME_CUT}})
            else:
                if self._voice is not None:
                    self._voice.end()
                await self._flush_bot()
                if self._turn_junk and not self._turn_ok and not self._blank_retried:
                    log.info("Canlı Mod: yanıt yalnızca iç belirteçti, yeniden isteniyor")
                    self._blank_retried = True
                    await self._send({"realtimeInput": {"text": BLANK_RETRY}})
            self._turn_junk = self._turn_ok = False
            self._turn_over = True
            self._turn_no += 1
            if self.state == "speaking":
                asyncio.create_task(self._idle_after_audio(self._turn_no))

    async def _idle_after_audio(self, turn: int):
        while self._voice is not None and self._voice.busy:
            await asyncio.sleep(0.1)
        if turn == self._turn_no and self._turn_over and self.speaker:
            self.speaker.feed(self._timbre.flush())   # son hecenin kısa oda yansıması
            self._spare.clear()
        while self.speaker and self.speaker.playing:
            await asyncio.sleep(0.15)
        if self.state == "speaking" and turn == self._turn_no and self._turn_over:
            await self._set_state("listening")

    async def _flush_user(self):
        text = re.sub(r"\s+", " ", self._user_text).strip()
        self._user_text = ""
        guarded, self._user_in_guard = self._user_in_guard, False
        if text and self.core.cfg.live.audio_mode == "speaker" and is_echo(
                text, self._bot_log.recent() + [self._bot_text], during_playback=guarded):
            # Ses zaten modele gitti: kendi sözüne vereceği yanıt seslendirilmez, kapı da sıkılaşır
            log.info("Canlı Mod: kendi sesim kullanıcı sözü sanılmadı: %s", text)
            await self.core.bus.emit("live_drop", role="user", text=text)   # ekrandaki yarım balon kalksın
            self._gate.penalize()
            self._mute_turn, self._mute_at = True, time.time()
            self._resume_cut = time.time() - self._cut_at < CUT_ECHO_S + 2
            return
        if text and is_hallucination(text):
            log.info("Canlı Mod: gürültüden uydurulmuş söz yok sayıldı: %s", text)
            await self.core.bus.emit("live_drop", role="user", text=text)
            self._mute_turn, self._mute_at = True, time.time()
            self._hush()
            return
        if text:
            self._mute_turn = False   # gerçek söz: yanıtı mutlaka seslendir
            self._blank_retried = False
            self.core.memory.add_message("default", "user", text)
            await self.core.bus.emit("user_message", text=text, source="live", session="live")

    async def _flush_bot(self, interrupted: bool = False):
        text = re.sub(r"\s+", " ", self._bot_text).strip()
        self._bot_text = ""
        if text:
            self._bot_log.add(text)
            self.core.memory.add_message("default", "assistant", text)
            await self.core.bus.emit("assistant_message", text=text + (" …" if interrupted else ""),
                                     session="live", final=True, provider="gemini-live",
                                     model=self.model)

    # ------------------------------------------------------------- araçlar
    async def _tool(self, name: str, args: dict, cid) -> ToolResult:
        """Tek araç: ekrana başladığını/bittiğini bildirir, çalıştırır."""
        from ..agent.core import RESULT_CHARS, _preview_args
        bus, t0 = self.core.bus, time.time()
        await bus.emit("tool_start", id=cid, name=name, args=_preview_args(args), session="live")
        res = ToolResult.error("Durduruldu.")
        try:
            if name == "delegate_task":
                res = ToolResult(text=await self.core.agent.run_task(str(args.get("task", ""))))
            elif name == "end_live":
                res = ToolResult(text="Canlı mod birkaç saniye içinde kapanacak. Kısaca veda et.")
                asyncio.get_running_loop().call_later(4.0, lambda: asyncio.ensure_future(self.stop()))
            else:
                res = await self.core.registry.call(name, args, self._ctx)
        except Exception as e:
            res = ToolResult.error(f"{type(e).__name__}: {e}")
        finally:
            await bus.emit("tool_end", id=cid, name=name, ok=res.ok, result=res.text[:RESULT_CHARS],
                           elapsed=round(time.time() - t0, 2), has_image=bool(res.images), session="live")
        return res

    def take(self, job: Job | str) -> bool:
        """Biten işi bu konuşmada söyleyebilir miyim? (söz arasında söylenmek üzere sıraya girer)"""
        if not self.running or self._stopping:
            return False
        self._late_jobs.append(job)
        self._late_now.set()
        return True

    def tell(self, text: str) -> bool:
        """Hatırlatma, brifing, uyarı: konuşma sürüyorsa söz arasında burada söylenir."""
        return self.take(text)

    async def _late(self, job: Job):
        """Arka planda biten iş: konuşma sürüyorsa söz arasında burada, kapandıysa sohbette söylenir."""
        if not self.take(job):
            await self.core.job_done(job)

    async def _late_loop(self):
        while True:
            if not self._late_jobs:      # bağlantı yenilenmeden önce sırada kalan sonuç varsa beklemez
                await self._late_now.wait()
            self._late_now.clear()
            while self._late_jobs:
                while not self._quiet():
                    await asyncio.sleep(0.2)
                job = self._late_jobs[0]
                note = care_text(job) if isinstance(job, str) else finished_text(job)
                for img in (job.result.images if not isinstance(job, str) and job.result else [])[-1:]:
                    await self._send_frame(img.data, img.mime if img.mime in ("image/jpeg", "image/png")
                                           else "image/jpeg")
                await self._send({"realtimeInput": {"text": note}})
                self._late_jobs.pop(0)
                await asyncio.sleep(2.0)       # sıradaki sonuç bu yanıtın üstüne binmesin

    def _quiet(self) -> bool:
        """Söz arası: kimse konuşmuyor, yanıt ya da onay beklenmiyor."""
        return (self.state == "listening" and not self._tool_tasks
                and not (self._gate and self._gate.is_open())
                and not (self.speaker and self.speaker.playing) and not (self._voice and self._voice.busy)
                and not self.core.bus.pending_confirms() and time.time() - self._user_at > NOTE_QUIET_S)

    async def _run_tools(self, calls: list[dict]):
        await self._set_state("acting")

        def slow(c) -> bool:
            tool = self.core.registry.tools.get(c.get("name", ""))
            return is_slow(c.get("name", ""), tool.category if tool else "")

        async def one(c: dict) -> ToolResult:
            name, args = c.get("name", ""), c.get("args") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            res, _ = await self.core.jobs.run(title_of(name, args), self._tool(name, args, c.get("id")),
                                              name=name, slow=slow(c), late=self._late)
            return res
        # uzun işler yan yana başlar, ekran adımları (tıkla, yaz) sırayla yapılır
        tasks = {i: asyncio.create_task(one(c)) for i, c in enumerate(calls) if slow(c)}
        try:
            results = [await (tasks[i] if i in tasks else one(c)) for i, c in enumerate(calls)]
        except asyncio.CancelledError:
            for t in tasks.values():
                t.cancel()       # uzun iş kesilmez, arka planda sürer (jobs.run)
            raise
        finally:
            for c in calls:
                self._tool_tasks.pop(c.get("id") or c.get("name", ""), None)
        await self._send({"toolResponse": {"functionResponses": [
            {"id": c.get("id"), "name": c.get("name", ""),
             "response": {"result": r.text[:9000]} if r.ok else {"error": r.text[:4000]}}
            for c, r in zip(calls, results)]}})
        # Araç görüntüleri (ör. işaretli ekran görüntüsü) canlı görüntü karesi olarak gider.
        for img in [i for r in results for i in r.images][-1:]:
            await self._send_frame(img.data, img.mime if img.mime in ("image/jpeg", "image/png")
                                   else "image/jpeg")
        self._frame_now.set()  # eylemin sonucu hemen görülsün
        if self.state == "acting":
            await self._set_state("listening")

    # --------------------------------------------------------- onaylar
    async def _on_bus(self, ev: dict):
        if not self.running:
            return
        t = ev.get("type")
        if t == "confirm_request":
            # Model araç yanıtını beklerken konuşamaz: soruyu Jarvis'in sesiyle burası sorar.
            if self._user_text.strip():
                await self._flush_user()   # işi isteyen söz ("evet, şunu sil") onay sanılmasın
            asyncio.create_task(self._ask(confirm_question(ev.get("title", ""), ev.get("detail", ""))))
        elif t in ("confirm_done", "confirm_timeout") and self._yes_task:
            self._yes_task.cancel()
            self._yes_task = None

    async def _ask(self, question: str):
        """Onay sorusunu seslendirir; ses Canlı Mod hoparlöründen çıkar ki yankı kapısı onu tanısın."""
        from ..voice.tts import beep
        try:
            await asyncio.to_thread(beep, 880, 120)
            pcm = b""
            if self._voice is not None:   # soru da aynı sesle sorulur
                try:
                    pcm = await self._voice.engine.pcm(question)
                except Exception as e:
                    log.info("onay sorusu dış sesle okunamadı: %s", e)
            elif self.core.cfg.voice.tts_engine == "none":
                return
            pcm = pcm or await synth(self.core.cfg, question)
            if not self.core.bus.pending_confirms() or not self.speaker:
                return   # bu sırada ekrandan yanıtlandı
            self._bot_log.add(question)
            if pcm:
                self._play(pcm)
                return
            self._hold_mic = True   # Windows sesi: seviyesi bilinmediği için bitene dek mikrofon bekler
            try:
                await asyncio.to_thread(say_direct, question)
            finally:
                self._hold_mic = False
        except Exception as e:  # soru okunamasa da onay penceresi ekranda
            log.info("onay sorusu seslendirilemedi: %s", e)

    async def _maybe_voice_confirm(self, heard: str):
        bus = self.core.bus
        pend = bus.pending_confirms()
        if not pend:
            return
        if self._yes_task:
            self._yes_task.cancel()
            self._yes_task = None
        text = self._user_text[-120:]
        ans = confirm_answer(text)
        if ans is None or is_echo(text, self._bot_log.recent()[-1:], during_playback=self._user_in_guard):
            return
        if not ans:
            bus.resolve_confirm(pend[-1]["id"], False)
            self._user_text = ""
            return

        async def settle():
            await asyncio.sleep(YES_SETTLE_S)
            if confirm_answer(self._user_text[-120:]) and bus.resolve_confirm(pend[-1]["id"], True):
                self._user_text = ""
        self._yes_task = asyncio.create_task(settle())
