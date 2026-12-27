"""ChatGPT Live: kullanıcının kendi ChatGPT hesabıyla gerçek zamanlı konuşma (API anahtarı gerekmez).

Resmî Codex programının uygulama sunucusu kullanılır (`codex app-server`; stdio üzerinden satır satır
JSON-RPC). Giriş ve bağlantı o programın işidir: Jarvis hiçbir oturum belirtecini görmez, saklamaz.

  ses    : Jarvis penceresi ya da telefon  ⇄ WebRTC ⇄  OpenAI (gpt-live, tam çift yönlü)
  beyin  : ses modeli iş gerekince Codex iş parçacığına devreder; o da Jarvis'in araçlarını çağırır
  burası : yazıya dökümleri alır, araçları çalıştırır, onayı sesle sorar, sohbeti hafızaya yazar

Oturumun iki yeri vardır:
  host   : ses Jarvis'in PC penceresinde; olaylar bütün ekranlara Canlı Mod olayı olarak gider
  device : ses telefonda; olaylar yalnız o oturuma (sid) `gpt_live` olarak gider, telefon kendi
           ekranında gösterir. Telefonun kendi araçları (kamera, konum, panel…) telefonda çalışır.

Codex'in kendi komut/dosya araçları kapalıdır (environments boş, salt okunur): bilgisayarda yapılan
her iş Jarvis'in araç kaydından ve onay düzeninden geçer.
"""

from __future__ import annotations

import asyncio
import base64
import collections
import json
import logging
import re
import sys
import time
import uuid
from typing import TYPE_CHECKING, Any, Optional

from .. import __version__
from ..agent import persona, prompts
from ..agent.jobs import Job, finished_text, is_slow, title_of
from ..agent.osvoice import confirm_answer, confirm_question
from ..llm.cli_providers import CodexProvider, _work_dir
from ..llm.types import ImagePart
from ..tools.registry import ToolResult
from ..voice.echo import SpokenLog, is_echo

if TYPE_CHECKING:
    from ..app import JarvisCore

log = logging.getLogger("jarvis.live.chatgpt")

WINDOW_WAIT_S = 9.0     # Jarvis penceresi ses bağlantısını bu sürede hazırlamalı
ANSWER_WAIT_S = 30.0    # OpenAI'nin ses bağlantısına yanıtı
LINGER_S = 600.0        # iş bitince program bu kadar açık bekler (sonraki açılış hızlı olsun)
DEVICE_TOOL_S = 300.0   # telefonun kendi yaptığı araç işi
WORK_WAIT_S = 25.0      # uzun sürebilen işi iş modeli bu kadar bekler; sonra iş arka planda sürer (jobs.py)
TOOL_WAIT_S = 60.0
REOPEN_MAX = 3          # kendiliğinden kopan oturum en çok bu kadar yeniden açılır
YES_SETTLE_S = 0.7      # "yap" + "ma" gibi parça parça gelen sözün devamı beklenir
RESULT_MAX = 12000
FIX_MAX = 3             # art arda bu kadar "Jarvis değilim" düzeltilir; sonra söz olduğu gibi bırakılır
QUIET_WAIT_S = 8.0      # kısılan yanlış sözün bitmesi en çok bu kadar beklenir
JOB_NOTE_S = 10.0       # süren işin adımı ses modeline en sık bu kadar arayla bildirilir
NOT_CHATGPT = ("[Jarvis sistemi] Az önce kendinden Jarvis değilmişsin gibi söz ettin; bu yanlıştı. Sen Jarvis'sin ve kullanıcı "
               "seninle konuşuyor. Bundan sonra hep Jarvis olarak konuş. Bu nottan söz etme.")
IDLE_NOTE = "Sessizlik oldu; “Hey Jarvis” deyince yine buradayım."
# Araç kaydında olup burada gereksiz olanlar: bütün araçlar zaten yüklü; make_3d_model'in yerine güçlü
# metin modeli design_3d'yi doğrudan kullanır
SKIP_TOOLS = {"load_tools", "make_3d_model"}
# Codex'in Jarvis'te işi olmayan yetenekleri. Adlar sürümden sürüme değişir: yalnız programın bildikleri kapatılır
FEATURES_OFF = ("shell_tool", "unified_exec", "multi_agent", "apps", "plugins", "remote_plugin", "goals",
                "tool_suggest", "sleep_tool", "image_generation", "hooks", "view_image")


def data_url(img: ImagePart) -> str:
    return f"data:{img.mime};base64," + base64.b64encode(img.data).decode()


class GptLiveError(RuntimeError):
    """Kullanıcıya söylenecek sebep. code: missing | login | net | window | taken | limit | plan | old | error"""

    def __init__(self, text: str, code: str = "error"):
        super().__init__(text)
        self.code = code


def explain(message: str) -> GptLiveError:
    """Programın İngilizce hatasını kullanıcının anlayacağı sebebe çevirir."""
    raw = " ".join(str(message or "").split())
    low = raw.lower()

    def has(*words: str) -> bool:
        return any(w in low for w in words)
    if has("usage limit", "rate limit", "limit reached", "too many requests", "429", "quota"):
        return GptLiveError("ChatGPT hesabınızın kullanım sınırı doldu; bir süre sonra yeniden açılır.", "limit")
    if has("not logged in", "unauthorized", "401", "please log in", "sign in again", "token expired",
           "refresh token", "authentication required"):
        return GptLiveError("ChatGPT oturumunuz geçerli değil: Ayarlar → Canlı Mod → “Hesapla giriş yap”.", "login")
    if has("workspace routing", "backend origin", "error sending request", "dns error", "timed out", "connection refused"):
        return GptLiveError("ChatGPT hesabına şu an ulaşılamıyor (internet bağlantısı ya da OpenAI tarafı).", "net")
    if has("unknown variant", "method not found", "unknown method", "unknown field", "not supported in this version",
           "experimentalapi"):
        return GptLiveError("Kurulu Codex programı ChatGPT Live'ı tanımıyor. Güncelleyin: npm i -g @openai/codex", "old")
    if has("403", "forbidden", "not enabled", "not available", "not eligible", "requires api key", "not entitled"):
        return GptLiveError("ChatGPT Live bu hesapta ya da planda açık görünmüyor.", "plan")
    return GptLiveError(raw[:300] or "bilinmeyen hata")


# ------------------------------------------------------------------ program
class CodexLink:
    """`codex app-server` süreci: istek/yanıt, bildirimler ve programın bizden istedikleri."""

    def __init__(self, cmd: list[str], env: dict, on_note, on_request, on_exit):
        self.cmd, self.env = cmd, env
        self.on_note, self.on_request, self.on_exit = on_note, on_request, on_exit
        self.proc: Optional[asyncio.subprocess.Process] = None
        self._id = 0
        self._wait: dict[int, asyncio.Future] = {}
        self._tasks: set[asyncio.Task] = set()
        self._err: collections.deque[str] = collections.deque(maxlen=12)

    @property
    def alive(self) -> bool:
        return self.proc is not None and self.proc.returncode is None

    def _kw(self) -> dict[str, Any]:
        kw: dict[str, Any] = {"env": self.env, "cwd": str(_work_dir())}
        if sys.platform == "win32":
            kw["creationflags"] = 0x08000000   # CREATE_NO_WINDOW
        return kw

    async def _flags(self) -> list[str]:
        """Programın bildiği gereksiz yetenekleri kapatan bayraklar."""
        proc = None
        try:
            proc = await asyncio.create_subprocess_exec(
                *self.cmd, "features", "list", stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, **self._kw())
            out, _ = await asyncio.wait_for(proc.communicate(), 12)
        except (OSError, ValueError, asyncio.TimeoutError) as e:
            if proc is not None and proc.returncode is None:
                proc.kill()
            log.info("Codex yetenek listesi alınamadı: %s", e)
            return []
        known = {ln.split()[0] for ln in out.decode("utf-8", "replace").splitlines() if ln.strip()}
        return [x for f in FEATURES_OFF if f in known for x in ("--disable", f)]

    async def start(self):
        flags = await self._flags()
        try:
            self.proc = await asyncio.create_subprocess_exec(
                *self.cmd, "app-server", *flags, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                limit=64 * 1024 * 1024, **self._kw())
        except (OSError, ValueError) as e:
            raise GptLiveError(f"Codex programı başlatılamadı: {e}") from e
        self._spawn(self._read())
        self._spawn(self._read_err())
        await self.call("initialize", {
            "clientInfo": {"name": "jarvis", "title": "Jarvis", "version": __version__},
            "capabilities": {"experimentalApi": True, "requestAttestation": False}}, 30)
        await self.note("initialized")

    def _spawn(self, coro):
        t = asyncio.create_task(coro)
        self._tasks.add(t)
        t.add_done_callback(self._tasks.discard)

    async def _write(self, obj: dict):
        if not self.alive or self.proc.stdin is None:
            raise GptLiveError(self._why())
        try:
            self.proc.stdin.write((json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8"))
            await self.proc.stdin.drain()
        except (OSError, RuntimeError) as e:
            raise GptLiveError(self._why()) from e

    def _why(self) -> str:
        last = next((x for x in reversed(self._err) if x.strip()), "")
        return "Codex programı kapandı" + (f": {last[:200]}" if last else ".")

    async def call(self, method: str, params: Optional[dict] = None, timeout: float = 30.0) -> dict:
        self._id += 1
        i, fut = self._id, asyncio.get_running_loop().create_future()
        self._wait[i] = fut
        try:
            await self._write({"jsonrpc": "2.0", "id": i, "method": method, "params": params})
            return await asyncio.wait_for(fut, timeout) or {}
        except asyncio.TimeoutError:
            raise GptLiveError(f"Codex programı yanıt vermedi ({method}).") from None
        finally:
            self._wait.pop(i, None)

    async def note(self, method: str, params: Optional[dict] = None):
        await self._write({"jsonrpc": "2.0", "method": method, **({"params": params} if params else {})})

    async def _serve(self, msg: dict):
        try:
            res = await self.on_request(msg.get("method", ""), msg.get("params") or {})
            out = {"result": res} if res is not None else \
                {"error": {"code": -32601, "message": "Jarvis bunu desteklemiyor"}}
        except asyncio.CancelledError:
            out = {"error": {"code": -32000, "message": "iptal edildi"}}
        except Exception as e:
            out = {"error": {"code": -32000, "message": f"{type(e).__name__}: {e}"[:300]}}
        try:
            await self._write({"jsonrpc": "2.0", "id": msg["id"], **out})
        except GptLiveError:
            pass

    async def _read(self):
        assert self.proc and self.proc.stdout
        try:
            async for raw in self.proc.stdout:
                try:
                    msg = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(msg, dict):
                    continue
                if "method" in msg:
                    if "id" in msg:
                        self._spawn(self._serve(msg))
                        continue
                    try:   # sıra korunur; burada programa istek atıp beklenmez (kilitlenir)
                        await self.on_note(msg["method"], msg.get("params") or {})
                    except Exception:
                        log.exception("Codex bildirimi işlenemedi: %s", msg.get("method"))
                    continue
                fut = self._wait.get(msg.get("id"))
                if fut is None or fut.done():
                    continue
                if "error" in msg:
                    fut.set_exception(explain((msg["error"] or {}).get("message", "")))
                else:
                    fut.set_result(msg.get("result"))
        except (OSError, ValueError) as e:
            log.info("Codex programının çıktısı okunamadı: %s", e)
        finally:
            for fut in self._wait.values():
                if not fut.done():
                    fut.set_exception(GptLiveError(self._why()))
            asyncio.get_running_loop().create_task(self.on_exit(self))

    async def _read_err(self):
        assert self.proc and self.proc.stderr
        try:
            async for raw in self.proc.stderr:
                line = raw.decode("utf-8", "replace").rstrip()
                if line:
                    self._err.append(re.sub(r"\x1b\[[0-9;]*m", "", line)[:400])
        except (OSError, ValueError):
            pass

    async def close(self):
        proc, self.proc = self.proc, None
        if proc is None or proc.returncode is not None:
            return
        try:
            if proc.stdin:
                proc.stdin.close()     # program giriş kapanınca kendisi düzgünce biter
            await asyncio.wait_for(proc.wait(), 4)
        except (asyncio.TimeoutError, OSError):
            try:
                proc.kill()
                await proc.wait()
            except (OSError, ProcessLookupError):
                pass


# ------------------------------------------------------------------- oturum
class Session:
    def __init__(self, sid: str, where: str, *, first: str = "", idle_s: float = 0.0,
                 tools: Optional[list[dict]] = None, history: Optional[list[dict]] = None,
                 note: str = "", again: int = 0):
        loop = asyncio.get_running_loop()
        self.sid, self.where = sid, where           # where: host (PC penceresi) | device (telefon)
        self.first, self.idle_s = first, idle_s
        self.local = {str(t.get("name")): t for t in tools or [] if t.get("name")}
        self.history, self.note, self.again = history, note[:4000], again
        self.thread = self.model = self.mic = ""
        self.state = "connecting"
        self.offered = asyncio.Event()
        self.ready = asyncio.Event()                # ses bağlantısı kuruldu (arayüz bildirir)
        self.answer: asyncio.Future = loop.create_future()
        self.user_text = self.bot_text = ""
        self.asked = ""                             # kullanıcının son sözü
        self.wrong = False                          # süren yanıtta kendini Jarvis saymadı: duyurulmuyor
        self.fixes = 0
        self.quiet = asyncio.Event()                # kısılan yanıtın sesi bitti (arayüz bildirir)
        self.bot_at = 0.0
        self.told: tuple[str, float] = ("", 0.0)    # ses modeline bildirilen son iş adımı
        self.turn = ""                              # süren iş turu
        self.turns: dict[str, asyncio.Future] = {}  # kendi başlattığımız turların sonucu
        self.jobs = 0
        self.sound = False                          # hoparlörden Jarvis'in sesi çıkıyor
        self.calls: dict[str, asyncio.Future] = {}  # telefonun yaptığı araç işleri
        self.tasks: set[asyncio.Task] = set()
        self.ctx = None
        self.image: Optional[tuple[bytes, float]] = None   # kullanıcının gönderdiği resim (yazısı birazdan gelir)
        self.began = 0.0
        self.touched = time.time()
        self.said = SpokenLog()
        self.yes: Optional[asyncio.Task] = None
        self.closing = False
        self.muted = 0.0        # "beni dinleme": mikrofon bu ana kadar kapalı

    @property
    def host(self) -> bool:
        return self.where == "host"


class ChatGptLive:
    def __init__(self, core: "JarvisCore"):
        self.core = core
        self.link: Optional[CodexLink] = None
        self.session: Optional[Session] = None
        self.logged_in: Optional[bool] = None    # son bilinen giriş durumu (None: henüz sorulmadı)
        self._lock = asyncio.Lock()
        self._linger: Optional[asyncio.TimerHandle] = None
        self._unsub = None
        self._opening: Optional[asyncio.Task] = None

    # ------------------------------------------------------------- program
    def provider(self) -> CodexProvider:
        """Ayarlardaki ChatGPT (Codex) sağlayıcısı; yoksa varsayılan kurulum yeri."""
        for pc in self.core.cfg.llm.providers:
            if pc.type == "codex_cli":
                return CodexProvider(pc.name, options=dict(getattr(pc, "options", None) or {}))
        return CodexProvider("chatgpt")

    def installed(self) -> bool:
        return bool(self.provider().command())

    def available(self) -> bool:
        """Sorulmadan bilinebildiği kadarıyla açılabilir mi? (kurulu ve girişi yok denmemiş)"""
        return self.logged_in is not False and self.installed()

    async def _ensure(self) -> CodexLink:
        async with self._lock:
            self._keep()
            if self.link is not None and self.link.alive:
                return self.link
            p = self.provider()
            cmd = p.command()
            if not cmd:
                raise GptLiveError("Codex programı kurulu değil. " + p.install_hint, "missing")
            link = CodexLink(cmd, p._env(), self._note, self._request, self._exited)
            try:
                await link.start()
            except BaseException:
                await link.close()
                raise
            self.link = link
            return link

    def _keep(self):
        if self._linger is not None:
            self._linger.cancel()
            self._linger = None

    def _linger_later(self):
        self._keep()

        def close():
            if self.session is None and self.link is not None:
                link, self.link = self.link, None
                asyncio.ensure_future(link.close())
        self._linger = asyncio.get_running_loop().call_later(LINGER_S, close)

    async def _exited(self, link: CodexLink):
        if link is not self.link:
            return
        self.link = None
        if self.session is not None:
            await self._lost(self.session, link._why())

    async def aclose(self):
        self._keep()
        await self.stop()
        link, self.link = self.link, None
        if link is not None:
            await link.close()

    # --------------------------------------------------------------- hesap
    async def _account(self, link: CodexLink) -> dict:
        r = await link.call("account/read", {"refreshToken": False}, 25)
        a = r.get("account") or {}
        self.logged_in = a.get("type") == "chatgpt"
        return a

    async def _check_login(self, link: CodexLink):
        """Açmadan önce: giriş kesin yoksa söyle. Hesap bilgisi alınamadıysa asıl bağlantı yine denenir."""
        try:
            await self._account(link)
        except GptLiveError as e:
            if e.code == "login":
                raise
            log.info("hesap bilgisi okunamadı, bağlantı yine de deneniyor: %s", e)
            self.logged_in = None
        if self.logged_in is False:
            raise GptLiveError("ChatGPT hesabına giriş yapılmamış (Ayarlar → Canlı Mod → Hesapla giriş yap).", "login")

    async def account(self) -> dict:
        """Ayarlar ekranı için: kurulu mu, girişli mi, plan, ChatGPT sesi, kalan kullanım."""
        out: dict[str, Any] = {"installed": self.installed(), "logged_in": False, "email": "", "plan": "",
                               "voice": "", "voices": [], "used": None, "detail": ""}
        if not out["installed"]:
            out["detail"] = self.provider().install_hint
            return out
        try:
            link = await self._ensure()
            a = await self._account(link)
        except GptLiveError as e:
            out["detail"], out["error"] = str(e), e.code
            return out
        finally:
            if self.session is None:
                self._linger_later()
        out["logged_in"] = bool(self.logged_in)
        out["email"], out["plan"] = a.get("email") or "", a.get("planType") or ""
        if not self.logged_in:
            out["detail"] = "Codex bir API anahtarıyla girişli; ChatGPT Live için ChatGPT hesabıyla giriş gerekir." \
                if a.get("type") == "apiKey" else "ChatGPT hesabına giriş yapılmamış."
            return out
        voices, limits = await asyncio.gather(link.call("account/voiceSettings/read", {}, 15),
                                              link.call("account/rateLimits/read", None, 15),
                                              return_exceptions=True)
        if isinstance(voices, dict):
            out["voice"] = voices.get("selected") or ""
            out["voices"] = [{"id": v.get("voice"), "name": v.get("name") or v.get("voice"),
                              "note": v.get("description") or ""} for v in voices.get("voices") or [] if v.get("voice")]
        if isinstance(limits, dict):
            win = (limits.get("rateLimits") or {}).get("primary") or {}
            if isinstance(win.get("usedPercent"), (int, float)):
                out["used"] = round(win["usedPercent"])
                out["resets_at"] = win.get("resetsAt")
        return out

    async def login(self, device: bool) -> dict:
        """Giriş: PC'de tarayıcı sayfası, telefonda kısa kod. Belirteci resmî program saklar."""
        link = await self._ensure()
        self._linger_later()
        r = await link.call("account/login/start",
                            {"type": "chatgptDeviceCode"} if device else {"type": "chatgpt"}, 40)
        return {"id": r.get("loginId") or "", "url": r.get("verificationUrl") or r.get("authUrl") or "",
                "code": r.get("userCode") or ""}

    async def set_voice(self, voice: str) -> dict:
        """ChatGPT sesi hesabın ortak ayarıdır: yalnız kullanıcı isteyince değişir."""
        link = await self._ensure()
        await link.call("account/voiceSettings/write", {"voice": voice}, 20)
        return await self.account()

    # ------------------------------------------------------------- açılış
    @property
    def host_active(self) -> bool:
        return bool(self.session and self.session.host)

    def status(self) -> dict:
        s = self.session
        return {"active": True, "state": s.state if s else "off", "model": "ChatGPT Live", "provider": "chatgpt",
                "screen": False, "camera": False, "voice": self.core.live.voice_engine() or "model",
                "mic_level": 0, "out_level": 0,
                # ses bağlantısını kuracak pencere bekleniyor (sayfa yeni açıldıysa "hello" ile öğrenir)
                "waiting": s.sid if s and s.host and not s.offered.is_set() else "", "mic": s.mic if s else ""}

    def open(self, first: str = "", idle_s: float = 0.0, again: int = 0):
        """PC'de başlat (düğme, kısayol, tepsi, "Hey Jarvis"): ses bağlantısını Jarvis penceresi kurar."""
        s = self.session = Session("pc-" + uuid.uuid4().hex[:12], "host", first=first, idle_s=idle_s, again=again)
        self._begin(s)
        self._opening = asyncio.create_task(self._open_host(s), name="jarvis-gpt-live")

    def _begin(self, s: Session):
        from ..agent.core import ToolContext
        core = self.core
        s.ctx = ToolContext(core.cfg, core.bus, core.agent, session="live" if s.host else "remote-live",
                            source="live" if s.host else "ios", loop=asyncio.get_running_loop())
        if s.host and core.voice:
            core.voice.set_paused(True)
            core.voice.tts.stop()
        if self._unsub is None:
            self._unsub = core.bus.subscribe(self._on_bus)

    async def _open_host(self, s: Session):
        core = self.core
        await core.bus.emit("live_state", **self.status())
        try:
            link = await self._ensure()
            await self._check_login(link)
            s.mic = await asyncio.to_thread(self._mic_name)
            await core.bus.emit("gpt_live", sid=s.sid, ev="open", where="host", mic=s.mic)
            try:
                await asyncio.wait_for(s.offered.wait(), WINDOW_WAIT_S)
            except asyncio.TimeoutError:
                raise GptLiveError("Jarvis penceresi açık değil ya da mikrofon izni verilmedi.", "window") from None
        except GptLiveError as e:
            await self._failed(s, e)

    async def _failed(self, s: Session, e: GptLiveError):
        """PC'de açılamadı: Gemini anahtarı varsa konuşma yarıda kalmasın, onunla sürsün."""
        if s.closing:
            return
        core, first = self.core, s.first
        gem = bool(core.live.api_key())
        await self._end(s, quiet=gem)
        if gem:
            await core.bus.emit("llm_notice", text=f"ChatGPT Live açılamadı: {e} Gemini Live ile sürüyorum.")
            await core.live.start_gemini(first)
            return
        await core.bus.emit("error", message=f"ChatGPT Live açılamadı: {e}")
        if first:   # söylenen söz kaybolmasın, normal yoldan yapılsın
            core.submit(first, source="voice")

    def _mic_name(self) -> str:
        """Ayarlardaki mikrofonun adı: pencere aynı aygıtı seçsin (boş: Windows'un varsayılanı)."""
        idx = self.core.cfg.voice.input_device
        if idx is None:
            return ""
        try:
            import sounddevice as sd  # type: ignore
            return str(sd.query_devices(idx)["name"])
        except Exception as e:
            log.debug("mikrofon adı okunamadı: %s", e)
            return ""

    async def offer(self, sid: str, sdp: str, where: str = "device", *, tools: Optional[list[dict]] = None,
                    history: Optional[list[dict]] = None, note: str = "", first: str = "", again: int = 0) -> dict:
        """Arayüzün ses bağlantısı teklifi → OpenAI'nin yanıtı."""
        if where == "host":
            s = self.session
            if s is None or not s.host or s.sid != sid or s.offered.is_set():
                raise GptLiveError("Bu konuşma başka bir pencerede açıldı.", "taken")
        else:
            if self.session is not None:   # aynı anda tek konuşma: PC'deki telefona geçer
                await self.stop("Konuşma telefonda sürüyor.")
            # telefonun aracı PC'dekinin yerine yalnız o cihaza ait bir işse geçer (ses, kamera: "own")
            here = {t.name for t in self.core.registry.specs()}
            tools = [t for t in tools or [] if t.get("own") or t.get("name") not in here]
            s = self.session = Session(sid, "device", first=first.strip(), tools=tools, history=history, note=note,
                                       again=again)
            self._begin(s)
        s.offered.set()
        try:
            return await self._connect(s, sdp)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            err = e if isinstance(e, GptLiveError) else GptLiveError(f"{type(e).__name__}: {e}")
            log.info("ChatGPT Live açılamadı: %s", err)
            if s.host:
                asyncio.create_task(self._failed(s, err))
            else:
                await self._end(s, quiet=True)
            raise err from e

    async def _connect(self, s: Session, sdp: str) -> dict:
        link = await self._ensure()
        if not s.host:
            await self._check_login(link)
        th = await link.call("thread/start", self._thread(s, await self._foreign(link)), 40)
        s.thread = str((th.get("thread") or {}).get("id") or "")
        s.model = str(th.get("model") or "")
        if not s.thread:
            raise GptLiveError("Codex oturum açamadı.")
        await link.call("thread/realtime/start", self._realtime(s, sdp), 40)
        try:
            answer = await asyncio.wait_for(asyncio.shield(s.answer), ANSWER_WAIT_S)
        except asyncio.TimeoutError:
            raise GptLiveError("OpenAI ses bağlantısına yanıt vermedi.") from None
        if s.closing:
            raise GptLiveError("Konuşma kapatıldı.")
        s.began = s.touched = time.time()
        log.info("ChatGPT Live bağlandı (%s, iş modeli: %s)", s.where, s.model or "varsayılan")
        await self._refresh(s)
        if s.first:
            first, s.first = s.first, ""
            self._spawn(s, self._opening_words(s, first))
        if s.idle_s > 0:
            self._spawn(s, self._idle_loop(s))
        return {"sid": s.sid, "sdp": answer, "model": s.model, **self.voice_info()}

    def voice_info(self) -> dict:
        """PC penceresi bu sesle konuşur (telefon kendi ses ayarını kullanır)."""
        return {"voice": self.core.live.voice_engine(), "timbre": self.core.cfg.voice.timbre,
                "sensitivity": self.core.cfg.live.sensitivity}

    async def _foreign(self, link: CodexLink) -> list[str]:
        """Kullanıcının Codex ayarındaki MCP sunucuları: Jarvis oturumunda çalıştırılmaz."""
        try:
            r = await link.call("config/read", {"includeLayers": False}, 15)
        except GptLiveError as e:
            log.info("Codex ayarı okunamadı: %s", e)
            return []
        servers = (r.get("config") or {}).get("mcp_servers")
        return [str(k) for k in servers] if isinstance(servers, dict) else []

    def tool_specs(self, s: Session) -> list[dict]:
        """Bütün araçlar: Jarvis'in araç kaydı + (telefonda) telefonun kendi araçları."""
        out = [{"type": "function", "name": t.name, "description": t.description, "inputSchema": t.parameters}
               for t in self.core.registry.specs() if t.name not in SKIP_TOOLS and t.name not in s.local]
        out += [{"type": "function", "name": n, "description": str(t.get("description") or n)[:4000],
                 "inputSchema": t.get("parameters") or {"type": "object", "properties": {}}}
                for n, t in s.local.items()]
        out.append({"type": "function", "name": "end_live",
                    "description": "Canlı sesli konuşmayı kapatır (kullanıcı 'canlı modu kapat', 'görüşürüz' derse).",
                    "inputSchema": {"type": "object", "properties": {}}})
        return out

    def _thread(self, s: Session, foreign: list[str]) -> dict:
        core = self.core
        extra = s.note if not s.host else ""
        seen = core.agent.screens.prompt("host" if s.host else "remote")
        if seen:
            extra = (extra + "\n" + seen).strip()
        if not s.host:
            extra = ("Kullanıcı şu an iPhone/iPad'inden konuşuyor; bilgisayarın başında olmayabilir. PC araçları "
                     "bilgisayarda, telefon araçları (kamera, konum, telefon ekranı) telefonda çalışır.\n" + extra).strip()
        base = prompts.build_system_prompt(
            user_name=core.cfg.agent.user_name, facts=[t for _, t in core.memory.facts(30)], source="voice",
            extra=extra, workspace=str(core.cfg.workspace_dir), base=prompts.CORE + "\n" + prompts.GPT_WORKER,
            agent_cfg=core.cfg.agent)
        out = {"ephemeral": True, "environments": [], "approvalPolicy": "never", "sandbox": "read-only",
               "cwd": str(_work_dir()), "baseInstructions": base, "dynamicTools": self.tool_specs(s),
               "config": {f"mcp_servers.{n}.enabled": False for n in foreign}}
        if core.cfg.live.chatgpt_model:
            out["model"] = core.cfg.live.chatgpt_model
        return out

    def _recent(self, s: Session) -> list[dict]:
        """Son konuşma, ses modeline geçmiş olarak verilir (yaklaşık 8 bin belirteç sınırının çok altında)."""
        rows = [(m.get("role"), m.get("text")) for m in s.history] if s.history is not None \
            else self.core.memory.history("default", 24)
        out: list[dict] = []
        left = 9000
        for role, text in reversed(rows[-24:]):
            t = " ".join(str(text or "").split())[:500]
            if role not in ("user", "assistant") or not t or left < len(t) or role == "assistant" and persona.bad_example(t):
                continue
            left -= len(t)
            out.append({"role": role, "text": t})
        return persona.first_words(self.core.cfg.agent.address) + out[::-1]

    def _realtime(self, s: Session, sdp: str) -> dict:
        core = self.core
        prompt = persona.identity_block(core.cfg.agent.address) + "\n\n" + prompts.build_system_prompt(
            user_name=core.cfg.agent.user_name, facts=[t for _, t in core.memory.facts(30)], source="voice",
            extra=s.note, base=prompts.GPT_VOICE, agent_cfg=core.cfg.agent)
        if s.again:
            prompt += "\n\n(Bağlantı az önce koptu ve yenilendi: selam verme, yalnızca dinlemeyi sürdür.)"
        return {"threadId": s.thread, "outputModality": "audio", "version": "v3",
                "transport": {"type": "webrtc", "sdp": sdp}, "prompt": prompt,
                "includeStartupContext": False, "initialItems": self._recent(s)}

    # -------------------------------------------------------------- kapanış
    async def stop(self, note: str = "", sid: str = ""):
        s = self.session
        if s is not None and (not sid or s.sid == sid):
            await self._end(s, note=note)

    async def _end(self, s: Session, *, note: str = "", quiet: bool = False, again: bool = False):
        """quiet: ekranda "kapandı" denmez (hemen başka bir oturum açılacak)."""
        if s.closing:
            return
        s.closing = True
        core, link = self.core, self.link
        try:
            await self._flush(s, "user")
            await self._flush(s, "assistant", cut=True)
        except Exception as e:   # kayıt hatası kapanışı engellemesin
            log.debug("ChatGPT Live kapanış kaydı: %s", e)
        me = asyncio.current_task()
        for t in [*s.tasks, *([s.yes] if s.yes else [])]:
            if t is not me:
                t.cancel()
        for fut in [*s.calls.values(), *s.turns.values(), s.answer]:
            if not fut.done():
                fut.cancel()
        if self.session is s:
            self.session = None
        if link is not None and link.alive and s.thread:
            asyncio.create_task(self._hang_up(link, s.thread))
        s.state = "off"
        await core.bus.emit("gpt_live", sid=s.sid, ev="closed", note=note, again=again)
        if self.session is None and self._unsub is not None:
            self._unsub()
            self._unsub = None
        if s.host:
            if core.voice and not quiet:
                core.voice.set_paused(False)
            if not quiet:
                await core.bus.emit("live_state", **{**self.status(), "active": False, "state": "off"},
                                    **({"note": note} if note else {}))
        self._linger_later()

    @staticmethod
    async def _hang_up(link: CodexLink, thread: str):
        for method in ("thread/realtime/stop", "thread/unsubscribe"):
            try:
                await link.call(method, {"threadId": thread}, 5)
            except GptLiveError as e:
                log.debug("%s: %s", method, e)

    async def _lost(self, s: Session, why: str):
        """Bağlantı kendiliğinden koptu: uzun süren konuşma kesilmesin, sessizce yeniden açılır."""
        if s.closing:
            return
        err = explain(why)
        if not s.began:                 # daha açılırken koptu: teklifi bekleyen (_connect) hatayı alır
            if not s.answer.done():
                s.answer.set_exception(err)
                s.answer.exception()
            return
        lasted = time.time() - s.began if s.began else 0.0
        if err.code == "error" and lasted > 20 and s.again < REOPEN_MAX:
            log.info("ChatGPT Live koptu (%s), yeniden açılıyor", why)
            await self._end(s, quiet=True, again=True)
            if s.host:
                self.open(idle_s=s.idle_s, again=1 if lasted > 600 else s.again + 1)
            return
        await self._end(s, note=f"ChatGPT Live kapandı: {err}")
        if s.host:
            await self.core.bus.emit("error", message=f"ChatGPT Live: {err}")

    async def _idle_loop(self, s: Session):
        """"Hey Jarvis" ile açılan oturum: uzun süre konuşma ve iş yoksa kapanır."""
        core = self.core
        while not s.closing:
            await asyncio.sleep(2)
            now = time.time()
            if s.state != "listening" or s.jobs or core.bus.pending_confirms() or core.agent.busy \
                    or core.jobs.running() \
                    or (core.game and core.game.active) or (core.web and core.web.active):
                s.touched = now
            if now - s.touched > s.idle_s:
                log.info("ChatGPT Live: %.0f sn sessizlik, uyandırma kelimesine dönülüyor", s.idle_s)
                await self._end(s, note=IDLE_NOTE)
                return

    # ------------------------------------------------------------- olaylar
    def _spawn(self, s: Session, coro) -> asyncio.Task:
        async def run():
            try:
                await coro
            except (asyncio.CancelledError, GptLiveError) as e:
                if isinstance(e, GptLiveError):
                    log.info("ChatGPT Live: %s", e)
            except Exception:
                log.exception("ChatGPT Live görevi")
        t = asyncio.create_task(run())
        s.tasks.add(t)
        t.add_done_callback(s.tasks.discard)
        return t

    async def _out(self, s: Session, type_: str, **data):
        """host: Canlı Mod olayı olarak bütün ekranlara; device: yalnız o telefonun oturumuna."""
        if s.host:
            await self.core.bus.emit(type_, **data)
        else:
            await self.core.bus.emit("gpt_live", sid=s.sid, ev=type_, **data)

    async def _refresh(self, s: Session):
        """Durum: konuşuyor (ses çıkıyor) > çalışıyor (iş sürüyor) > dinliyor."""
        if s.closing or not s.began:
            return
        state = "speaking" if s.sound else "acting" if s.turn or s.jobs else "listening"
        if state != s.state:
            s.state = state
            s.touched = time.time()
            await self._out(s, "live_state", **self.status())

    async def _note(self, method: str, p: dict):
        if method == "account/login/completed":
            self.logged_in = True if p.get("success") else self.logged_in
            await self.core.bus.emit("gpt_live", sid="", ev="account", ok=bool(p.get("success")),
                                     error=str(p.get("error") or "")[:300])
            return
        if method == "account/updated":
            self.logged_in = p.get("authMode") == "chatgpt" if p.get("authMode") else False
            return
        s = self.session
        if s is None or s.closing or not s.thread or p.get("threadId") != s.thread:
            return
        if method == "thread/realtime/transcript/delta":
            await self._delta(s, str(p.get("role")), str(p.get("delta") or ""))
        elif method == "thread/realtime/transcript/done":
            await self._done(s, str(p.get("role")), str(p.get("text") or ""))
        elif method == "thread/realtime/sdp":
            if not s.answer.done():
                s.answer.set_result(str(p.get("sdp") or ""))
        elif method == "thread/realtime/error":
            await self._lost(s, str(p.get("message") or "bağlantı hatası"))
        elif method == "thread/realtime/closed":
            if p.get("reason") == "requested":
                await self._end(s)
            else:
                await self._lost(s, str(p.get("reason") or "bağlantı kapandı"))
        elif method == "turn/started":
            s.turn = str((p.get("turn") or {}).get("id") or "")
            await self._refresh(s)
        elif method == "turn/completed":
            await self._turn_done(s, p.get("turn") or {})

    async def _turn_done(self, s: Session, turn: dict):
        tid = str(turn.get("id") or "")
        if tid == s.turn:
            s.turn = ""
        fut = s.turns.setdefault(tid, asyncio.get_running_loop().create_future())
        if not fut.done():
            fut.set_result(turn)
        if len(s.turns) > 40:
            for k in [k for k, f in s.turns.items() if f.done()][:20]:
                s.turns.pop(k, None)
        if turn.get("status") == "failed":
            err = explain(str((turn.get("error") or {}).get("message") or "iş yapılamadı"))
            await self._out(s, "error", message=f"ChatGPT Live: {err}")
            self._spawn(s, self.speak(s, f"Bunu yapamadım: {err}"))
        await self._refresh(s)

    async def _delta(self, s: Session, role: str, text: str):
        if not text or role not in ("user", "assistant"):
            return
        s.touched = time.time()
        if role == "user":
            if s.bot_text.strip():
                await self._flush(s, "assistant", cut=s.sound)
            s.user_text += text
        else:
            if s.user_text.strip():
                await self._flush(s, "user")
            s.bot_text += text
            s.bot_at = time.time()
            if not s.wrong and self._misnamed(s, partial=True):
                await self._hide(s)
            if s.wrong:
                return
        await self._out(s, "live_transcript", role=role, text=text)
        if role == "user" and s.host:
            await self._maybe_confirm(s)

    async def _done(self, s: Session, role: str, text: str):
        """Sözün tamamı geldi: parça parça gelen yazının yerine geçer."""
        if role == "user":
            s.user_text = text or s.user_text
            if s.host and self.core.bus.pending_confirms():
                return          # onay yanıtı olabilir: hemen sohbete yazılmaz (_maybe_confirm karar verir)
        elif role == "assistant":
            s.bot_text = text or s.bot_text
            if not s.wrong and self._misnamed(s):
                await self._hide(s)
        else:
            return
        await self._flush(s, role)

    # ------------------------------------------------- "Jarvis değilim, ChatGPT'yim"
    @staticmethod
    def _misnamed(s: Session, partial: bool = False) -> bool:
        return s.fixes < FIX_MAX and persona.denies(s.bot_text, partial) and not persona.asks_tech(s.asked)

    async def _hide(self, s: Session):
        """Yanlış söz duyulmasın ve ekranda kalmasın; yanıt bitince doğrusu söylenir (_as_jarvis)."""
        s.wrong = True
        s.quiet.clear()
        await self.core.bus.emit("gpt_live", sid=s.sid, ev="hush", reply=True)
        await self._out(s, "live_drop", role="assistant", text=s.bot_text)

    async def _as_jarvis(self, s: Session, text: str, silent: bool):
        """Modele kim olduğu hatırlatılır, sözün doğrusu Jarvis olarak söyletilir."""
        log.info("ChatGPT Live kendini Jarvis saymadı, düzeltiliyor: %s", text[:120])
        await self._context(s, NOT_CHATGPT)
        if silent:              # kullanıcı bu arada konuşmaya başladı
            return
        try:
            await asyncio.wait_for(s.quiet.wait(), QUIET_WAIT_S)
        except asyncio.TimeoutError:
            pass
        said, t0 = persona.as_jarvis(text, self.core.cfg.agent.address), time.time()
        if s.user_text.strip():
            return
        await self.speak(s, said)
        while time.time() - t0 < QUIET_WAIT_S:
            await asyncio.sleep(0.1)
            if s.bot_at > t0:
                return
        s.bot_text = said       # ses modeli söylemedi: hiç değilse yazısı görünsün
        await self._flush(s, "assistant")

    async def _flush(self, s: Session, role: str, cut: bool = False):
        attr = "user_text" if role == "user" else "bot_text"
        text = re.sub(r"\s+", " ", getattr(s, attr)).strip()
        setattr(s, attr, "")
        if role == "assistant" and s.wrong:
            s.wrong = False
            s.fixes += 1
            if text and not s.closing:
                self._spawn(s, self._as_jarvis(s, text, cut))
            return
        if not text:
            return
        if role == "assistant":
            s.said.add(text)
            s.fixes = 0
        else:
            s.asked = text
        if s.host:   # telefon kendi sohbetini kendisi saklar ve PC ile eşitler
            self.core.memory.add_message("default", role, text)
        if role == "user":
            await self._out(s, "user_message", text=text, source="live", session="live")
        else:
            await self._out(s, "assistant_message", text=text + (" …" if cut else ""), session="live", final=True,
                            provider="chatgpt-live", model=s.model)

    # --------------------------------------------------- arayüzden gelenler
    async def client(self, msg: dict):
        """`/ws` üzerinden {type:"gpt_live", sid, do, …}: oturumun sahibi olan pencere/telefon."""
        s = self.session
        if s is None or s.closing or str(msg.get("sid") or "") != s.sid:
            return
        do = msg.get("do")
        if do == "ready":
            s.ready.set()
        elif do == "sound":
            s.sound = bool(msg.get("on"))
            await self._refresh(s)
        elif do == "quiet":
            s.quiet.set()
        elif do == "level":        # ses dalgası bütün ekranlarda oynasın (2. monitör dahil)
            if s.host:
                await self.core.bus.emit("live_level", mic=float(msg.get("mic") or 0), out=float(msg.get("out") or 0),
                                         hear=bool(msg.get("hear")))
        elif do == "text":
            await self.send_text(str(msg.get("text") or ""), str(msg.get("note") or "")[:400])
        elif do == "image":
            self.image(base64.b64decode(str(msg.get("data") or ""), validate=False))
        elif do == "say":
            await self.speak(s, str(msg.get("text") or ""))
        elif do == "interrupt":
            await self.interrupt()
        elif do == "context":      # sessiz bilgi (telefon kamerası açıldı…)
            self._spawn(s, self._context(s, str(msg.get("text") or "")[:1000]))
        elif do == "flush":        # telefonda uygulama arka plana atılıyor: yarım kalan söz kaybolmasın
            await self._flush(s, "user")
            await self._flush(s, "assistant")
        elif do == "result":
            fut = s.calls.get(str(msg.get("id") or ""))
            if fut is not None and not fut.done():
                fut.set_result(msg)
        elif do == "failed":       # pencere ses bağlantısını kuramadı (mikrofon izni, ağ…)
            err = GptLiveError(str(msg.get("error") or "ses bağlantısı kurulamadı")[:300], "window")
            if s.host:
                await self._failed(s, err)
            else:
                await self._end(s, note=str(err))
        elif do == "lost":
            await self._lost(s, str(msg.get("error") or "ses bağlantısı koptu"))
        elif do == "stop":
            await self._end(s)

    def image(self, jpeg: bytes):
        """Kullanıcının gönderdiği resim: arkasından gelen yazıyla birlikte iş modeline gider."""
        if self.session is not None and jpeg:
            self.session.image = (jpeg, time.time())

    async def send_text(self, text: str, note: str = ""):
        """Yazılan söz: işi yapan modele gider, yanıtı Jarvis'in sesiyle söylenir."""
        s = self.session
        if s is None or not text.strip():
            return
        s.touched = time.time()
        if s.muted > time.time():
            await self.mute(0)
        await self._flush(s, "user")
        s.asked = text.strip()
        if s.host:
            self.core.memory.add_message("default", "user", text.strip())
        await self._out(s, "user_message", text=text, source="live", session="live")
        self._spawn(s, self._ask(s, text, note))

    async def _opening_words(self, s: Session, first: str):
        """"Hey Jarvis" ile birlikte söylenen ilk söz: ses bağlantısı kurulunca yapılır."""
        try:
            await asyncio.wait_for(s.ready.wait(), 6)
        except asyncio.TimeoutError:
            pass
        await self.send_text(first)

    async def _ask(self, s: Session, text: str, note: str = ""):
        link = await self._ensure()
        items: list[dict] = []
        if s.image and time.time() - s.image[1] < 20:
            items.append({"type": "image", "url": data_url(ImagePart(s.image[0], "image/jpeg"))})
        s.image = None
        items.append({"type": "text", "text": (note.strip() + "\n" if note.strip() else "") + text, "text_elements": []})
        await self._context(s, f"[Kullanıcı yazdı] {text}")
        await self._turn(s, items)

    async def _turn(self, s: Session, items: list[dict]):
        """İş modeline söz (yazılan ya da biten işin sonucu); yanıtı Jarvis'in sesiyle söylenir."""
        link = await self._ensure()
        if s.turn:   # süren işe ek istek: aynı tura katılır, yanıtı o turun yanıtıyla söylenir
            try:
                await link.call("turn/steer", {"threadId": s.thread, "expectedTurnId": s.turn, "input": items}, 20)
                return
            except GptLiveError as e:
                log.debug("süren işe eklenemedi: %s", e)
        r = await link.call("turn/start", {"threadId": s.thread, "input": items}, 40)
        tid = str((r.get("turn") or {}).get("id") or "")
        turn = await s.turns.setdefault(tid, asyncio.get_running_loop().create_future())
        said = next((str(i.get("text") or "") for i in reversed(turn.get("items") or [])
                     if i.get("type") == "agentMessage" and str(i.get("text") or "").strip()), "")
        if said:
            await self.speak(s, said)

    async def _context(self, s: Session, text: str):
        link = await self._ensure()
        await link.call("thread/realtime/appendText", {"threadId": s.thread, "role": "user", "text": text}, 15)

    async def speak(self, s: Session, text: str):
        """Jarvis'in sesiyle söyletir (onay sorusu, hatırlatma, yazılı sorunun yanıtı)."""
        text = " ".join(text.split())[:1500]
        if text and not s.closing:
            link = await self._ensure()
            await link.call("thread/realtime/appendSpeech", {"threadId": s.thread, "text": text}, 15)

    async def interrupt(self):
        """Durdur düğmesi / kısayol: süren iş kesilir, ses susar."""
        s = self.session
        if s is None:
            return
        await self.core.bus.emit("gpt_live", sid=s.sid, ev="hush")
        if s.turn and self.link is not None:
            try:
                await self.link.call("turn/interrupt", {"threadId": s.thread, "turnId": s.turn}, 10)
            except GptLiveError as e:
                log.debug("iş kesilemedi: %s", e)

    async def mute(self, seconds: float):
        """"Beş dakika beni dinleme": mikrofonu taşıyan ekran (PC penceresi ya da telefon) sesi göndermez."""
        s = self.session
        if s is not None:
            s.muted = time.time() + seconds if seconds > 0 else 0.0
            await self.core.bus.emit("gpt_live", sid=s.sid, ev="mute", ms=round(seconds * 1000))

    async def voice_changed(self):
        if self.host_active:
            await self.core.bus.emit("gpt_live", sid=self.session.sid, ev="voice", **self.voice_info())

    # -------------------------------------------------------------- araçlar
    async def _request(self, method: str, p: dict) -> Optional[dict]:
        s = self.session
        if method == "item/tool/call":
            if s is None or p.get("threadId") != s.thread:
                return {"contentItems": [{"type": "inputText", "text": "Konuşma kapandı."}], "success": False}
            task = self._spawn_call(s, p)
            return await task
        if method in ("item/commandExecution/requestApproval", "item/fileChange/requestApproval"):
            return {"decision": "decline"}
        if method in ("applyPatchApproval", "execCommandApproval"):
            return {"decision": "denied"}
        return None

    def _spawn_call(self, s: Session, p: dict) -> asyncio.Task:
        t = asyncio.create_task(self._call(s, p))
        s.tasks.add(t)
        t.add_done_callback(s.tasks.discard)
        return t

    async def _call(self, s: Session, p: dict) -> dict:
        name, cid, args = str(p.get("tool") or ""), str(p.get("callId") or uuid.uuid4().hex), p.get("arguments")
        if isinstance(args, str):
            try:
                args = json.loads(args)
            except ValueError:
                args = {}
        args = args if isinstance(args, dict) else {}
        s.jobs += 1
        await self._refresh(s)
        tool = self.core.registry.tools.get(name)
        try:
            res, _ = await self.core.jobs.run(title_of(name, args), self._tool(s, name, args, cid), name=name,
                                              slow=is_slow(name, tool.category if tool else ""), wait=self._patience(name))
        finally:
            s.jobs -= 1
        await self._refresh(s)
        items: list[dict] = [{"type": "inputText", "text": res.text[:RESULT_MAX] or "Tamam."}]
        items += [{"type": "inputImage", "imageUrl": data_url(i)} for i in res.images[-2:]]
        return {"contentItems": items, "success": res.ok}

    def _patience(self, name: str) -> float:
        """İş sürerken ses modeli zaten konuşabilir; ama iş modeli meşgulken yeni istekleri yapamaz."""
        tool = self.core.registry.tools.get(name)
        return WORK_WAIT_S if is_slow(name, tool.category if tool else "") else TOOL_WAIT_S

    async def _tool(self, s: Session, name: str, args: dict, cid: str) -> ToolResult:
        from ..agent.core import RESULT_CHARS, _preview_args
        bus, t0 = self.core.bus, time.time()
        mine = name not in s.local    # telefonun kendi aracını telefon çalıştırır ve kendi ekranında gösterir
        if mine:
            await bus.emit("tool_start", id=cid, name=name, args=_preview_args(args), session="live")
        res = ToolResult.error("Durduruldu.")
        try:
            if name == "end_live":
                res = ToolResult(text="Konuşma birkaç saniye içinde kapanacak. Tek kısa cümleyle veda et.")
                asyncio.get_running_loop().call_later(6.0, lambda: asyncio.ensure_future(self.stop(sid=s.sid)))
            elif mine:
                res = await self.core.registry.call(name, args, s.ctx)
            else:
                text, ok, images = await self._device_call(s, cid, name, args)
                res = ToolResult(text=text, ok=ok, images=images)
        except Exception as e:
            res = ToolResult.error(f"{type(e).__name__}: {e}")
        finally:
            if mine:
                await bus.emit("tool_end", id=cid, name=name, ok=res.ok, result=res.text[:RESULT_CHARS],
                               elapsed=round(time.time() - t0, 2), has_image=bool(res.images), session="live")
        return res

    async def job_done(self, job: Job) -> bool:
        """Arka planda biten iş: konuşma sürüyorsa iş modeli sonucu görür, Jarvis kısaca söyler."""
        s = self.session
        if s is None or s.closing or not s.began:
            return False
        items = [{"type": "image", "url": data_url(i)} for i in (job.result.images if job.result else [])[-1:]]
        items.append({"type": "text", "text": finished_text(job), "text_elements": []})
        self._spawn(s, self._turn(s, items))
        return True

    def tell(self, text: str) -> bool:
        """Hatırlatma, brifing, uyarı: konuşma sürüyorsa Jarvis'in sesiyle orada söylenir."""
        s = self.session
        if s is None or s.closing or not s.began:
            return False
        self._spawn(s, self.speak(s, text))
        return True

    async def _device_call(self, s: Session, cid: str, name: str, args: dict) -> tuple[str, bool, list]:
        fut = s.calls[cid] = asyncio.get_running_loop().create_future()
        try:
            await self.core.bus.emit("gpt_live", sid=s.sid, ev="tool", id=cid, name=name, args=args)
            r = await asyncio.wait_for(fut, DEVICE_TOOL_S)
        except asyncio.TimeoutError:
            return "Telefon yanıt vermedi.", False, []
        finally:
            s.calls.pop(cid, None)
        images = []
        for i in (r.get("images") or [])[:2]:
            try:
                images.append(ImagePart(base64.b64decode(i.get("data") or ""), i.get("mime") or "image/jpeg"))
            except (ValueError, AttributeError):
                pass
        return str(r.get("text") or ""), r.get("ok") is not False, images

    # --------------------------------------------------------------- onay
    async def _on_bus(self, ev: dict):
        s = self.session
        if s is None or s.closing:
            return
        t = ev.get("type")
        if t == "job":
            return self._job_note(s, ev)
        if not s.host:
            return      # telefonda soruyu telefon sorar ve yanıtı o dinler
        if t == "confirm_request":
            await self._flush(s, "user")     # işi isteyen söz ("evet, şunu sil") onay sanılmasın
            q = confirm_question(ev.get("title", ""), ev.get("detail", ""))
            s.said.add(q)
            self._spawn(s, self.speak(s, q))
        elif t in ("confirm_done", "confirm_timeout") and s.yes:
            s.yes.cancel()
            s.yes = None

    def _job_note(self, s: Session, ev: dict):
        """"Servo ne oldu?" sorusuna "henüz sonuç yok" değil, işin gerçekten nerede olduğu söylenebilsin."""
        note = str(ev.get("note") or "")
        if not s.began or ev.get("state") != "running" or not note or note == s.told[0] \
                or time.time() - s.told[1] < JOB_NOTE_S:
            return
        s.told = (note, time.time())
        self._spawn(s, self._context(s, f"[iş durumu] {ev.get('title')}: şu an {note} ({round(ev.get('elapsed') or 0)} "
                                        "sn'dir sürüyor). Kendiliğinden söyleme; işin durumu sorulursa bunu söyle."))

    async def _maybe_confirm(self, s: Session):
        bus = self.core.bus
        pend = bus.pending_confirms()
        if not pend:
            return
        if s.yes:
            s.yes.cancel()
            s.yes = None
        text = s.user_text[-120:]
        ans = confirm_answer(text)
        if ans is None or is_echo(text, s.said.recent()[-1:], during_playback=s.sound):
            return
        if not ans:
            bus.resolve_confirm(pend[-1]["id"], False)
            s.user_text = ""
            return

        async def settle():
            await asyncio.sleep(YES_SETTLE_S)
            if confirm_answer(s.user_text[-120:]) and bus.resolve_confirm(pend[-1]["id"], True):
                s.user_text = ""
        s.yes = asyncio.create_task(settle())
