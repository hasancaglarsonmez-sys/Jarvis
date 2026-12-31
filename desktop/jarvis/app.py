"""Jarvis başlatıcı: çekirdek nesneler, sunucu, ses, kısayollar, tepsi simgesi ve pencere."""

from __future__ import annotations

import argparse
import asyncio
import logging
import logging.handlers
import socket
import sys
import os
import threading
import time
import webbrowser
from typing import Optional

from . import __version__
from .agent.core import Agent, register_meta_tools
from .agent import screen
from .agent.agenda import BRIEF, Agenda, due_text, list_text
from .agent.events import EventBus
from .agent import options
from .agent.intents import FastIntents
from .agent.jobs import Job, JobBoard
from .agent.memory import Memory
from .config import Config, data_dir, load_config
from .game.env import default_env
from .game.pilot import GamePilot, router_llm
from .llm.router import build_router
from .live.chatgpt_live import ChatGptLive
from .live.session import LiveSession
from .llm.types import ImagePart
from .server.pairing import Advertiser, Pairing
from .tools import load_all

log = logging.getLogger("jarvis")


def setup_logging(verbose: bool = False):
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s")
    root = logging.getLogger()
    root.setLevel(logging.DEBUG if verbose else logging.INFO)
    fh = logging.handlers.RotatingFileHandler(data_dir() / "jarvis.log", maxBytes=2_000_000,
                                              backupCount=3, encoding="utf-8")
    fh.setFormatter(fmt)
    root.addHandler(fh)
    if sys.stderr is not None:
        sh = logging.StreamHandler()
        sh.setFormatter(fmt)
        root.addHandler(sh)
    for noisy in ("httpx", "httpcore", "uvicorn.access", "comtypes", "PIL"):
        logging.getLogger(noisy).setLevel(logging.WARNING)


class JarvisCore:
    """Sunucu, ses ve arayüzün paylaştığı çekirdek."""

    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.bus = EventBus()
        self.memory = Memory(data_dir() / "memory.db")
        self.router = build_router(cfg)
        self._wire_router()
        from .overlay import OVERLAY, attach_bus
        OVERLAY.enabled = cfg.overlay.enabled
        self.overlay = OVERLAY
        attach_bus(self.bus, OVERLAY, cfg)
        from .upgrade import Upgrader
        self.upgrader = Upgrader(self)
        self.registry = load_all(cfg)
        register_meta_tools(self.registry, self.memory)
        self.agent = Agent(cfg, self.router, self.registry, self.memory, self.bus)
        self.agent.upgrader = self.upgrader
        self.jobs = JobBoard(self.bus)      # uzun işler konuşmayı bekletmeden arka planda sürer
        self.jobs.deliver = self.job_done
        self.agent.jobs = self.jobs
        self.agenda = Agenda(data_dir() / "agenda.json", self.bus, self.reminder)      # kalıcı hatırlatmalar
        self.agent.agenda = self.agenda
        self._said: dict[str, float] = {}      # kendiliğinden söylenenler: aynı söz birkaç pencereden iki kez gelmesin
        from .media import MediaHub
        self.media = MediaHub(self.bus)
        self.agent.media = self.media
        self.agent.intents = FastIntents(self.registry)
        self.pairing = Pairing()
        self.gpt_live = ChatGptLive(self)   # hesapla ChatGPT Live (PC penceresi ya da telefon)
        self.live = LiveSession(self)
        self.agent.on_live = self._live_switch
        self.agent.refresh_voice = self.refresh_voice
        self._voices: dict = {}   # telefona/arayüze ses üreten motorlar (bağlantı açık kalsın)
        self.game = GamePilot(self.bus, cfg, llm=router_llm(lambda: self.router, cfg),
                              env=default_env(), notes_path=data_dir() / "game_notes.json")
        self.agent.game = self.game
        from .webagent import WebAgent, router_llm as web_llm
        self.web = WebAgent(self.bus, web_llm(lambda: self.router))
        self.agent.web = self.web
        self.agent.live = self.live
        self.agent.options_changed = self.options_changed
        # Uzaktan girdi tek iş parçacığında, sırayla (tuş bas/bırak sırası bozulmasın)
        import concurrent.futures
        self.input_exec = concurrent.futures.ThreadPoolExecutor(1, thread_name_prefix="jarvis-input")
        self.voice = None
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self.started = time.time()

    # ------------------------------------------------------------- lifecycle
    def start_loop(self) -> asyncio.AbstractEventLoop:
        ready = threading.Event()

        def run():
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            self.loop = loop
            self.bus.bind_loop(loop)
            ready.set()
            loop.run_forever()

        threading.Thread(target=run, daemon=True, name="jarvis-loop").start()
        ready.wait()
        self.loop.call_soon_threadsafe(self.agenda.start)
        return self.loop

    def submit(self, text: str, *, source: str = "ui", session: str = "default",
               images: list[ImagePart] | None = None):
        coro = self.agent.handle(text, images=images, session=session, source=source)
        if self.loop and threading.current_thread().name != "jarvis-loop":
            asyncio.run_coroutine_threadsafe(coro, self.loop)
        else:
            asyncio.get_running_loop().create_task(coro)

    async def _live_switch(self, on: bool):
        if on:
            await self.live.start()
        else:
            await self.live.stop()

    async def job_done(self, job: Job):
        """Arka planda biten iş: konuşma sürüyorsa orada, değilse sohbette (sesli kullanımda okunarak) bildirilir."""
        if self.live.take(job):
            return
        if await self.gpt_live.job_done(job) or job.state == "cancelled":
            return
        text = (job.result.text if job.result else "").strip()
        said = text
        if job.name != "delegate_task":     # görevin yanıtı sohbete zaten yazıldı
            said = f"{'✓' if job.state == 'done' else '✗'} {job.title}\n\n{text[:1500]}"
            await self.bus.emit("assistant_message", text=said, session="live-task", final=True)
        self.memory.add_message("default", "assistant", f"[Arka plan işi] {said[:1500]}")
        v = self.cfg.voice
        if self.voice and not self.voice.muted and v.speak_mode != "never" and v.tts_engine != "none":
            first = " ".join(text.split("\n")[0].split())[:220]
            self.voice.say(first if job.name == "delegate_task" and first
                           else f"{job.title} {'tamamlandı' if job.state == 'done' else 'yapılamadı'} efendim.")

    async def reminder(self, item: dict):
        """Saati gelen hatırlatma. Günlük brifingi ekran hazırlar (hava, sistem, sıradakiler); ekran yoksa kısası söylenir."""
        if item.get("kind") == BRIEF:
            done = await screen.control(self.bus, self.media, action="brief", mode="auto")
            if done and done[0]:
                await self.announce(done[1])
                return
            await self.announce(f"Brifing saatiniz geldi. {list_text(self.agenda.items, self.address())}")
            return
        await self.announce(due_text(item, self.address()))

    def address(self) -> str:
        return (self.cfg.agent.address or "").strip() or "efendim"

    async def announce(self, text: str, key: str = "", aloud: bool = True) -> bool:
        """Jarvis'in kendiliğinden söylediği (karşılama, brifing, uyarı, hatırlatma). Canlı Mod açıksa konuşmanın
        arasında orada, değilse sohbette ve normal sesle. key: aynı uyarı 10 dakika içinde bir kez söylenir."""
        text, now = str(text or "").strip()[:2000], time.time()
        if not text or (key and now - self._said.get(key, 0) < 600):
            return False
        if key:
            self._said[key] = now
        if self.live.tell(text) or self.gpt_live.tell(text):
            return True
        self.memory.add_message("default", "assistant", text)
        await self.bus.emit("assistant_message", text=text, session="care", final=True)
        v = self.cfg.voice
        if aloud and self.voice and not self.voice.muted and v.speak_mode != "never" and v.tts_engine != "none":
            self.voice.say(text)
        return True

    def talking(self) -> bool:
        """Jarvis şu an sesli konuşuyor mu? (normal ses, Canlı Mod)"""
        return bool(self.voice and self.voice.tts.speaking) or self.live.status().get("state") == "speaking"

    def hands_free_ready(self) -> bool:
        """"Hey Jarvis" ile kesintisiz konuşma (Canlı Mod) açık ve kullanılabilir mi?"""
        return bool(self.cfg.live.wake_opens and self.loop and not self.live.active and self.live.ready())

    def hands_free(self, text: str):
        """Uyandırma kelimesinden sonraki ilk söz: ekran komutuysa hemen yapılır, değilse Canlı Mod bu
        sözle açılır; konuşma artık uyandırma kelimesi gerekmeden sürer."""
        async def go():
            for step in (lambda: self.agent.dal_command(text, "voice", 1), lambda: self.agent.screen_command(text, "voice"),
                         lambda: self.agent.dal_command(text, "voice", 2)):
                if await step() is not None:
                    break
            else:
                await self.live.start(first=text)
        if self.loop:
            asyncio.run_coroutine_threadsafe(go(), self.loop)

    def live_toggle_threadsafe(self):
        if self.loop:
            asyncio.run_coroutine_threadsafe(self.live.toggle(), self.loop)

    def _wire_router(self, old=None):
        """Model değişim bildirimlerini arayüze iletir; yeniden yüklemede soğuma bilgisi korunur."""
        def notice(text: str):
            self.bus.emit_threadsafe("llm_notice", text=text)
        self.router.on_notice = notice
        if old is not None:
            for name, p in self.router.providers.items():
                prev = old.providers.get(name)
                if prev is not None and hasattr(p, "pool") and hasattr(prev, "pool"):
                    p.pool = prev.pool

    async def reload(self):
        """Ayarlar değişince LLM sağlayıcılarını ve araç ayarlarını yeniler."""
        old = self.router
        self.router = build_router(self.cfg)
        self._wire_router(old)
        self.agent.router = self.router
        load_all(self.cfg)
        if self.voice:
            self.voice.cfg = self.cfg.voice   # takip süresi, ne zaman konuşsun… yeniden başlatmadan geçerli olsun
            self.voice.stt.gemini = self.router.get("gemini")
        await self.refresh_voice()
        asyncio.create_task(self._close_router(old))
        await self.bus.emit("settings_changed")

    async def _close_router(self, old):
        """Eski bağlantılar süren işler bitince kapanır (ayar kaydetmek yürüyen görevi kesmesin)."""
        end = time.time() + 900
        while time.time() < end and (self.agent.busy or self.jobs.running()):
            await asyncio.sleep(1)
        await old.aclose()

    async def options_changed(self, key: str, value) -> str:
        """jarvis_settings: ayarı yazar ve yeniden başlatmadan geçerli kılar. Dönen: söylenecek ek not."""
        cfg, live, note = self.cfg, self.live, ""
        if key == "live_provider":
            why = await live.cannot_use(value)
            if why:
                raise options.OptionError(why)
        options.put(cfg, key, value)
        cfg.save()
        if key == "brain":
            old = self.router
            self.router = build_router(cfg)
            self._wire_router(old)
            self.agent.router = self.router
            asyncio.create_task(self._close_router(old))
        elif key == "live_provider" and live.active:
            asyncio.create_task(live.switch())
            note = "Sözün bitince bağlantı yenilenecek ve orada süreceğiz."
        elif key in ("gemini_voice", "mic_sensitivity", "idle_minutes"):
            await live.options_changed(key)
        elif key == "screen_marks":
            self.overlay.enabled = value
        elif key == "status_orb" and not value:
            self.overlay.status(None)
        elif key == "board":
            load_all(cfg)
        if options.TABLE[key].get("profile"):
            from .agent.core import profile_dict
            await self.bus.emit("profile_changed", profile=profile_dict(cfg))
        await self.bus.emit("settings_changed")
        return note

    async def refresh_voice(self):
        """Ses ayarı (motor, ses, hız, tını) değişti: normal konuşma ve açık Canlı Mod yeni sesi kullanır."""
        v = self.cfg.voice
        if self.voice:
            self.voice.tts.configure(v.tts_engine, v.tts_voice, v.tts_rate, v.timbre)
        old, self._voices = self._voices, {}
        for eng in old.values():
            try:
                await eng.aclose()
            except Exception as e:
                log.debug("ses motoru kapatılamadı: %s", e)
        await self.live.refresh_voice()

    def voice_engine(self, name: str = "", voice: str = ""):
        """Arayüze ve telefona ses üreten motor (bağlantısı açık tutulur). voice: önizlenen başka bir ses."""
        from .voice.engines import make_engine
        name = name or self.cfg.voice.tts_engine
        key = (name, voice)
        if key not in self._voices:
            eng = make_engine(self.cfg, name, voice)
            if eng is None or voice:
                return eng
            self._voices[key] = eng
        return self._voices[key]

    def state(self) -> dict:
        return {
            "version": __version__, "host": socket.gethostname(), "platform": sys.platform,
            "status": self.bus.state, "busy": self.agent.busy,
            "confirms": self.bus.pending_confirms(), "providers": self.router.status(),
            "voice": None if not self.voice else {"state": self.voice.state, "muted": self.voice.muted,
                                                  "wake": self.voice.wake_ready},
            "last_provider": self.router.last_provider, "last_model": self.router.last_model,
            "live": self.live.status(), "step_confirm": self.cfg.agent.step_confirm,
            "game": self.game.status(),
            "uptime": int(time.time() - self.started),
        }

    # -------------------------------------------------------- uzaktan ekran
    def screen_jpeg(self, width: int = 1280, quality: int = 60) -> bytes:
        from .tools.computer import screen
        shot = screen.capture(self.cfg.computer.monitor, max(320, min(width, 2560)))
        return screen.encode(shot.image, max(20, min(quality, 95))).data

    def remote_input(self, msg: dict) -> str:
        """iPad/iPhone'dan doğrudan kontrol: dokunmatik (x,y 0..1 oranında), klavye (basılı tutma
        dahil), oyun kumandası (göreli fare, düğme bas/bırak)."""
        from .tools.computer import screen, win32
        t = msg.get("type") or msg.get("action")
        if t == "input":
            t = msg.get("action")
        if self.game.active and not self.game.paused and t not in ("release", "release_all"):
            self.game.pause(True, "telefondan/tabletten kontrol ediyorsunuz")
        if t == "key_down":
            win32.key_down(str(msg.get("keys", "")))
            return "down"
        if t == "key_up":
            win32.key_up(str(msg.get("keys", "")))
            return "up"
        if t == "release":
            for k in msg.get("keys") or []:
                try:
                    win32.key_up(str(k))
                except Exception:
                    pass
            for b in msg.get("buttons") or []:
                try:
                    win32.mouse_up(str(b))
                except Exception:
                    pass
            return "released"
        if t == "release_all":
            return f"released {win32.release_all()}"
        if t == "mouse_rel":
            dx = max(-4000, min(4000, int(float(msg.get("dx", 0)))))
            dy = max(-4000, min(4000, int(float(msg.get("dy", 0)))))
            win32.move_rel(dx, dy)
            return "rel"
        if t == "button":
            win32.mouse_button(str(msg.get("button") or "left"), bool(msg.get("down")))
            return "button"
        if t == "hold":
            win32.press_combo(str(msg.get("keys", "")), hold=min(float(msg.get("seconds", 0.3)), 10))
            return "hold"
        mons = screen.monitors()
        idx = self.cfg.computer.monitor
        m = mons[idx] if 0 <= idx < len(mons) else mons[-1]

        def pt(x, y):
            return int(m["left"] + float(x) * m["width"]), int(m["top"] + float(y) * m["height"])

        if t in ("tap", "double_tap", "right_click", "move"):
            x, y = pt(msg.get("x", 0.5), msg.get("y", 0.5))
            if t == "move":
                win32.move(x, y)
            else:
                win32.click(x, y, "right" if t == "right_click" else "left",
                            2 if t == "double_tap" else 1)
            return f"{t} {x},{y}"
        if t == "drag":
            x1, y1 = pt(msg.get("x", 0), msg.get("y", 0))
            x2, y2 = pt(msg.get("x2", 0), msg.get("y2", 0))
            win32.drag(x1, y1, x2, y2)
            return "drag"
        if t == "scroll":
            x, y = pt(msg.get("x", 0.5), msg.get("y", 0.5))
            win32.scroll(int(round(float(msg.get("dy", 0)))), x, y)
            return "scroll"
        if t == "key":
            win32.press_combo(str(msg.get("keys", "")), int(msg.get("repeat") or 1))
            return "key"
        if t == "text":
            win32.type_text(str(msg.get("text", "")))
            return "text"
        return "bilinmeyen giriş"


# ---------------------------------------------------------------- sunucu
def start_server(core: JarvisCore):
    import uvicorn
    from .server.api import create_app

    app = create_app(core)
    cfg = core.cfg.server
    host = cfg.host if cfg.remote_enabled else "127.0.0.1"
    # log_config=None: günlüğü kendimiz kuruyoruz; pencereli exe'de (sys.stdout yok) uvicorn'un
    # renkli biçimlendiricisi sys.stdout.isatty() çağırıp çökmesin.
    config = uvicorn.Config(app, host=host, port=cfg.port, log_level="warning", log_config=None,
                            access_log=False, loop="none", lifespan="off", ws_ping_interval=20)
    server = uvicorn.Server(config)
    asyncio.run_coroutine_threadsafe(server.serve(), core.loop)
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    return server


def start_hotkeys(core: JarvisCore):
    """Ctrl+Alt+J: bas-konuş · Ctrl+Alt+L: Canlı Mod · Ctrl+Alt+X: durdur · Ctrl+Alt+H: göster."""
    if sys.platform != "win32":
        return

    def run():
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        MOD = 0x0002 | 0x0001 | 0x4000  # CTRL | ALT | NOREPEAT
        keys = {1: ord("J"), 2: ord("X"), 3: ord("H"), 4: ord("L")}
        for hid, vk in keys.items():
            if not user32.RegisterHotKey(None, hid, MOD, vk):
                log.warning("Kısayol kaydedilemedi: Ctrl+Alt+%s", chr(vk))
        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            if msg.message == 0x0312:  # WM_HOTKEY
                if msg.wParam == 1 and core.voice:
                    core.voice.push_to_talk()
                elif msg.wParam == 2:
                    core.loop.call_soon_threadsafe(core.agent.cancel)
                    if core.voice:
                        core.voice.tts.stop()
                    core.loop.call_soon_threadsafe(core.live.hush)
                elif msg.wParam == 3:
                    core.bus.emit_threadsafe("show_window")
                elif msg.wParam == 4:
                    core.live_toggle_threadsafe()

    threading.Thread(target=run, daemon=True, name="hotkeys").start()


def allow_own_media(window, url: str) -> bool:
    """Windows penceresi (WebView2): Jarvis'in KENDİ sayfası mikrofon ya da kamera isteyince ayrıca sorulmaz.

    Canlı Mod'u sesle açınca ekranda "izin ver" kutusu beklememek için. Başka adresler ve öteki izin türleri
    (konum, bildirim, pano…) olduğu gibi sorulur. Kurulamazsa WebView2'nin kendi izin kutusu çıkar."""
    if sys.platform != "win32" or getattr(window, "_jarvis_media", None):
        return False
    try:
        from Microsoft.Web.WebView2.Core import (  # type: ignore
            CoreWebView2PermissionKind as Kind, CoreWebView2PermissionState as State)
        from System import Action  # type: ignore
        base, form = url.rstrip("/") + "/", window.native

        def on_request(_sender, args):
            if str(args.Uri).startswith(base) and args.PermissionKind in (Kind.Microphone, Kind.Camera):
                args.State = State.Allow

        def attach():
            form.webview.CoreWebView2.PermissionRequested += on_request
        form.Invoke(Action(attach))
        window._jarvis_media = on_request      # .NET tarafı zayıf tutabilir: işlevi canlı tut
        return True
    except Exception as e:
        log.info("Pencerenin mikrofon izni ayarlanamadı (%s); ilk kullanımda pencere sorar", e)
        return False


def start_tray(core: JarvisCore, url: str, on_quit, on_show):
    try:
        import pystray  # type: ignore
        from PIL import Image, ImageDraw
    except Exception:
        return None
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse((4, 4, 60, 60), outline=(0, 200, 255, 255), width=5)
    d.ellipse((20, 20, 44, 44), fill=(120, 230, 255, 255))

    def toggle_mute(icon, item):
        if core.voice:
            core.voice.set_muted(not core.voice.muted)

    menu = pystray.Menu(
        pystray.MenuItem("Jarvis'i göster", lambda i, it: on_show(), default=True),
        pystray.MenuItem("Tarayıcıda aç", lambda i, it: webbrowser.open(url)),
        pystray.MenuItem("Dinle (Ctrl+Alt+J)",
                         lambda i, it: core.voice and core.voice.push_to_talk()),
        pystray.MenuItem("Canlı Mod (Ctrl+Alt+L)", lambda i, it: core.live_toggle_threadsafe(),
                         checked=lambda it: core.live.active),
        pystray.MenuItem("Mikrofonu sustur", toggle_mute,
                         checked=lambda it: bool(core.voice and core.voice.muted)),
        pystray.MenuItem("Görevi durdur", lambda i, it: core.loop.call_soon_threadsafe(
            core.agent.cancel)),
        pystray.MenuItem("Çıkış", lambda i, it: on_quit()),
    )
    icon = pystray.Icon("jarvis", img, "J.A.R.V.I.S.", menu)
    threading.Thread(target=icon.run, daemon=True, name="tray").start()
    return icon


def console(core: JarvisCore):
    """Terminal modu (test / sunucu için)."""
    print(f"J.A.R.V.I.S. {__version__} — çıkmak için 'q'. Sağlayıcılar: " +
          ", ".join(p["name"] for p in core.router.status() if p["configured"]))

    def printer(ev):
        t = ev["type"]
        if t == "text_delta":
            print(ev["text"], end="", flush=True)
        elif t == "tool_start":
            print(f"\n  ⚙ {ev['name']} {str(ev.get('args'))[:400]}", flush=True)
        elif t == "tool_end":
            print(f"  {'✓' if ev['ok'] else '✗'} {ev['result'][:160]}", flush=True)
        elif t == "assistant_message" and ev.get("final"):
            print(f"\n» {ev['text']}\n", flush=True)
        elif t == "confirm_request":
            ans = input(f"\n⚠ {ev['title']}\n{ev['detail']}\nOnaylıyor musun? (e/h) ")
            core.bus.resolve_confirm(ev["id"], ans.strip().lower().startswith("e"))

    core.bus.subscribe(printer)
    while True:
        try:
            text = input("Sen: ").strip()
        except (EOFError, KeyboardInterrupt):
            break
        if text.lower() in ("q", "quit", "exit", "çık"):
            break
        if text:
            fut = asyncio.run_coroutine_threadsafe(core.agent.handle(text, source="ui"),
                                                   core.loop)
            try:
                fut.result()
            except Exception as e:
                print("Hata:", e)


def main(argv: list[str] | None = None):
    ap = argparse.ArgumentParser(prog="jarvis", description="J.A.R.V.I.S. masaüstü asistanı")
    ap.add_argument("--console", action="store_true", help="Terminal modunda çalıştır")
    ap.add_argument("--no-window", action="store_true", help="Pencere açma (sadece tepsi)")
    ap.add_argument("--atolye", action="store_true", help="Tam ekran ATÖLYE arayüzüyle aç")
    ap.add_argument("--replace", action="store_true", help="Açık Jarvis aynı sürüm olsa da yerini al")
    ap.add_argument("--no-voice", action="store_true", help="Sesi devre dışı bırak")
    ap.add_argument("--port", type=int, help="Sunucu portu")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args(argv)

    setup_logging(args.verbose)
    from .tools.computer import win32
    win32.set_dpi_aware()
    cfg = load_config()
    if args.port:
        cfg.server.port = args.port
    from .instance import handover
    state = handover(cfg.server.port, __version__, replace=args.replace)
    if state == "shown":
        log.info("Jarvis %s zaten açık; penceresi öne getirildi", __version__)
        return
    if state == "busy":
        log.warning("Port %s kullanımda (başka bir program). Ayarlardan portu değiştirin.",
                    cfg.server.port)
    core = JarvisCore(cfg)
    core.start_loop()
    server = start_server(core)
    url = f"http://127.0.0.1:{cfg.server.port}"
    log.info("Jarvis %s hazır: %s", __version__, url)
    adv = None
    if cfg.server.remote_enabled:
        adv = Advertiser(cfg.server.port, f"Jarvis {socket.gethostname()}", __version__)
        adv.start()
    if cfg.voice.enabled and not args.no_voice:
        try:
            from .voice.assistant import VoiceAssistant
            core.voice = VoiceAssistant(core)
            core.voice.start()
        except Exception as e:
            log.warning("Ses başlatılamadı: %s", e)
    start_hotkeys(core)
    if cfg.live.auto_start:
        core.live_toggle_threadsafe()
    if sys.platform == "win32":
        from .tools.computer.tools import app_index
        app_index()  # uygulama dizinini arka planda hazırla

    if args.console:
        console(core)
        return

    stop = threading.Event()
    window_ref: dict = {}

    def show():
        w = window_ref.get("w")
        if w is not None:
            try:
                w.show()
                w.restore()
                return
            except Exception:
                pass
        webbrowser.open(url)

    def quit_():
        stop.set()
        for key in ("w2", "w"):
            w = window_ref.get(key)
            if w is not None:
                try:
                    w.destroy()
                except Exception:
                    pass

    core.bus.subscribe(lambda ev: show() if ev["type"] == "show_window" else None)

    def open_screen2():
        """2. monitör: ikinci pencere (resim/video/kod ekranı). İkinci ekran varsa orada tam ekran açılır;
        tek ekranda normal pencere olur (2. monitöre sürüklenip F11). Açıksa öne getirilir."""
        import webview  # type: ignore
        w2 = window_ref.get("w2")
        if w2 is not None:
            try:
                w2.show()
                w2.restore()
                return
            except Exception:
                window_ref.pop("w2", None)
        try:
            screens = list(webview.screens)
        except Exception:
            screens = []
        other = screens[1] if len(screens) > 1 else None
        title, page = "J.A.R.V.I.S. · Monitör 2", url + "/screen2.html"
        opts = dict(width=1280, height=800, background_color="#0b2f86", text_select=True)
        try:  # pywebview 5+: pencereyi seçilen ekranda aç
            w2 = webview.create_window(title, page, screen=other, fullscreen=other is not None, **opts)
        except TypeError:  # eski pywebview: ekran seçimi yok, konumla
            pos = {"x": int(other.x), "y": int(other.y)} if other is not None and hasattr(other, "x") else {}
            w2 = webview.create_window(title, page, **opts, **pos)
        window_ref["w2"] = w2
        try:
            w2.events.closed += lambda: window_ref.pop("w2", None)
        except Exception:  # pragma: no cover
            pass

    def window_control(ev):
        # Jarvis OS görev çubuğu: ⛶ gerçek tam ekran, büyüt/küçült; ⧉ 2. monitör penceresi
        if ev["type"] != "window_control":
            return
        action = ev.get("action")
        try:
            if action == "screen2":
                open_screen2()
                return
            if action == "fullscreen2":
                w2 = window_ref.get("w2")
                if w2 is not None:
                    w2.toggle_fullscreen()
                return
        except Exception as e:  # pragma: no cover
            log.info("2. monitör penceresi açılamadı: %s", e)
            return
        w = window_ref.get("w")
        if w is None:
            return
        fn = {"fullscreen": "toggle_fullscreen", "maximize": "maximize", "minimize": "minimize",
              "restore": "restore"}.get(action)
        try:
            if fn:
                getattr(w, fn)()
        except Exception as e:  # pragma: no cover
            log.info("Pencere komutu uygulanamadı (%s): %s", fn, e)
    core.bus.subscribe(window_control)

    def quit_for_update(ev):
        # Yeni sürüm açılıyor: bu (eski) kopya kapanıp portu bıraksın
        if ev["type"] != "quit_app":
            return
        log.info("Yeni Jarvis açılıyor; bu kopya kapanıyor")
        threading.Timer(0.3, quit_).start()
        threading.Timer(5, lambda: os._exit(0)).start()  # takılırsa yine de çık
    core.bus.subscribe(quit_for_update)
    tray = start_tray(core, url, quit_, show)
    use_window = cfg.server.open_window and not args.no_window
    if use_window:
        try:
            if sys.platform == "win32":
                # Jarvis OS açılış/arayüz sesleri ilk tıklamayı beklemeden çalabilsin (WebView2)
                extra = os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "")
                if "autoplay-policy" not in extra:
                    os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = " ".join(
                        x for x in (extra, "--disable-features=ElasticOverscroll",
                                    "--autoplay-policy=no-user-gesture-required") if x)
            import webview  # type: ignore
            full = cfg.server.workshop or args.atolye
            opts = dict(width=1180, height=800, min_size=(760, 520), background_color="#05080f",
                        text_select=True, fullscreen=full)
            try:  # Jarvis OS geniş ekranda büyütülmüş açılır (pywebview 5+)
                w = webview.create_window("J.A.R.V.I.S.", url + ("#atolye" if full else ""),
                                          maximized=not full, **opts)
            except TypeError:
                w = webview.create_window("J.A.R.V.I.S.", url + ("#atolye" if full else ""), **opts)
            window_ref["w"] = w
            w.events.loaded += lambda: allow_own_media(w, url)
            # Pencere kapatılınca tepsiye küçül (tepsi varsa)
            if tray is not None:
                def on_closing():
                    if stop.is_set():
                        return True
                    w.hide()
                    return False
                w.events.closing += on_closing
            webview.start(private_mode=False)
            if tray is None:
                stop.set()
        except Exception as e:
            log.info("Masaüstü penceresi açılamadı (%s), tarayıcı kullanılıyor", e)
            webbrowser.open(url)
    elif not tray:
        webbrowser.open(url)
    try:
        while not stop.is_set():
            stop.wait(1)
    except KeyboardInterrupt:
        pass
    if adv:
        adv.stop()
    if tray:
        tray.stop()
    server.should_exit = True


if __name__ == "__main__":
    main()
