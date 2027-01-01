"""Agent döngüsü: kullanıcı isteği -> (hızlı yerel komut | LLM + araçlar döngüsü) -> cevap."""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Literal, Optional

from ..llm import LLMError, LLMRouter, Message
from ..llm.types import ImagePart
from ..tools.registry import Registry, ToolResult
from . import jobs, osvoice, persona, prompts, screen
from .events import EventBus
from .memory import Memory

if TYPE_CHECKING:
    from ..config import Config

log = logging.getLogger("jarvis.agent")

SIDE = "live-task"      # Canlı Mod'un verdiği işlerin oturumu: sohbetteki görevden bağımsız yürür
ALWAYS_CATEGORIES = {"computer", "apps", "system", "web", "files", "memory", "meta", "project"}

KEYWORDS = {
    "media": r"kamera|webcam|fotoğraf(ımı)? çek|reklam|tanıtım (film|video)|elimde(ki)? |bunu gör|"
             r"ürün(ü|ümü)? (göster|tanıt)|commercial|\bad\b",
    "upgrade": r"arayüze .*(ekle|koy|yap)|özellik ekle|kendini (geliştir|güncelle|yükselt)|widget|"
               r"uzantı|eklenti|alışkanlık takip|habit|yılbaşı ışık|köşeye .*(ekle|koy)|"
               r"(kendine|sana) .*(özellik|ekle)|upgrade",
    "code": r"kod|program|script|betik|python|javascript|typescript|java\b|c\+\+|c#|html|css|"
            r"react|flutter|swift|api|github|git\b|derle|debug|hata ayıkla|fonksiyon|class|"
            r"uygulama (yaz|geliştir|yap)|web ?sitesi (yap|yaz)|proje oluştur|terminal|komut",
    "arduino": r"arduino|esp32|esp8266|devre|sensör|sensor|led\b|servo|motor|breadboard|"
               r"\bpin\b|röle|buzzer|ultrasonik|hc-sr04|lcd|oled|dht|wokwi|micropython|pico|"
               r"lehim|direnç|transist|potansiyometre|seri port|serial|mikrodenetleyici|kart|"
               r"simüle|simülasyon|simulat",
    "pi": r"raspberry|\bpi\b|gpio|ssh|raspbian|pi os|gpiozero",
    "browser": r"site|sayfa|tarayıcı|browser|form doldur|giriş yap|login|sipariş|bilet|web ajan|"
               r"web agent|internetten (bul|bak|araştır)|sepete ekle|en ucuz|fiyat(ına|larına)? bak|"
               r"rezervasyon|gmail|instagram|twitter|linkedin|amazon|trendyol|hepsiburada|"
               r"youtube|google'?da",
    "game": r"\boyun|\boyna(?!t)|\bgame\b|\bplay\b|minecraft|roblox|fortnite|valorant|"
            r"satranç|chess|steam\b|seviye(?:yi)? geç|bölüm(?:ü)? geç|level|gta|fifa|"
            r"pubg|zelda|mario|tetris|yılan oyunu",
}
KEYWORDS["circuit"] = KEYWORDS["arduino"]
KEYWORDS["science"] = (r"kimya|molekül|molekul|atom|element|bileşik|tepkime|reaksiyon|denkleş|formül|molar|"
                       r"\bmol\b|pubchem|kafein|glikoz|fizik|simülat|simülasyon|sarkaç|eğik atış|menzil|"
                       r"yörünge|gezegen|çarpışma|momentum|yay sabiti|ivme|yerçekimi|sürtünme|eğik düzlem|"
                       r"periyot|hız(ı)? (hesapla|bul)|chemistry|physics|molecule")
KEYWORDS["design"] = (r"\b3 ?d\b|üç boyut|3 boyut|tasarla|tasarım|modelle|\bmodel(i|ini|ini)? (yap|çiz|göster|aç)|"
                      r"\bstl\b|\bcad\b|\bglb\b|dişli|mekanik parça|prototip|hologram|holo\b|maket|"
                      r"kasa(sı)? (yap|tasarla)|muhafaza|enclosure|3d yazıcı|yazıcıdan bas")

FAST_HINT = re.compile(
    r"\b(aç|kapat|başlat|tıkla|yaz|git|ara|oynat|durdur|ses|pencere|küçült|büyüt|kaydır|"
    r"geç|kopyala|yapıştır|open|close|click|type|play|pause|scroll|switch)\b", re.I)

LIVE_ON = re.compile(r"(canl[ıi]\s*mod\w*\s*(geç|aç|başlat|gir|etkinleştir|açıl|aktif))|"
                     r"(live mode\s*(on|start)?)|(beni canl[ıi] dinle)", re.I)
LIVE_OFF = re.compile(r"canl[ıi]\s*mod\w*\s*(kapat|bitir|çık|durdur|sonlandır)|normal moda (dön|geç)",
                      re.I)
STOP_WORDS = re.compile(r"^\s*(dur|durdur|iptal|vazgeç|stop|cancel|bekle|yeter)[.!]*\s*$", re.I)


@dataclass
class ToolContext:
    cfg: "Config"
    bus: EventBus
    agent: "Agent"
    session: str = "default"
    source: str = "ui"
    loop: Optional[asyncio.AbstractEventLoop] = None
    state: dict = field(default_factory=dict)

    @property
    def step_mode(self) -> bool:
        """Adım adım onay modu: her PC eyleminden önce kullanıcıya sorulur."""
        return bool(self.state.get("step_mode", self.cfg.agent.step_confirm))

    async def confirm(self, title: str, detail: str = "", *, force: bool = False) -> bool:
        if not force and not self.cfg.safety.confirm_dangerous:
            return True
        return await self.bus.request_confirm(title, detail, self.cfg.safety.confirm_timeout)

    def confirm_sync(self, title: str, detail: str = "") -> bool:
        """Thread içinden onay iste."""
        if self.loop is None:
            return False
        fut = asyncio.run_coroutine_threadsafe(self.confirm(title, detail), self.loop)
        return bool(fut.result())

    def emit(self, type_: str, **data):
        self.bus.emit_threadsafe(type_, **data)


def classify(text: str) -> tuple[str, set[str]]:
    low = text.lower()
    cats = set(ALWAYS_CATEGORIES)
    for cat, pat in KEYWORDS.items():
        if re.search(pat, low):
            cats.add(cat)
    heavy = cats & {"code", "arduino", "pi", "circuit", "design", "science"}
    # Sıradan sohbet ve PC işleri hızlı modelle: eskiden varsayılan "smart" (Pro) idi; Pro uzun düşünür
    # ve ücretsiz kotası çabuk dolar → yanıtlar bazen 20-40 sn sürüyordu. Ağır işler yine "smart".
    tier = "smart" if heavy or len(text) > 220 else "fast"
    return tier, cats


def history_for(memory: Memory, session: str, n: int, current: str = "") -> list[tuple[str, str]]:
    """Modele gidecek sohbet geçmişi: son n mesaj (görev başında kaydedilen şimdiki söz hariç);
    eski mesajlar kısaltılır, ardışık aynı roller birleşir, yanıtsız kalmış söz işaretlenir."""
    rows = memory.history(session, n + 1)
    if rows and current and rows[-1] == ("user", current):
        rows = rows[:-1]
    rows = rows[-n:]
    out: list[list[str]] = []
    for i, (role, content) in enumerate(rows):
        if role not in ("user", "assistant") or role == "assistant" and persona.bad_example(content):
            continue
        if i < len(rows) - 8 and len(content) > 1500:
            content = content[:1500] + " …"
        if out and out[-1][0] == role:
            out[-1][1] += "\n\n" + content
        else:
            out.append([role, content])
    while out and out[0][0] != "user":   # bazı sağlayıcılar kullanıcıyla başlamayı ister
        out.pop(0)
    if out and out[-1][0] == "user":
        out.append(["assistant", "(Bu mesaja yanıt veremedim — uygulama kapanmış ya da görev "
                                 "durdurulmuş olabilir.)"])
    return [(r, c) for r, c in out]


def _sig(call) -> str:
    return call.name + json.dumps(call.args, sort_keys=True, ensure_ascii=False)[:300]


class Agent:
    def __init__(self, cfg: "Config", router: LLMRouter, registry: Registry, memory: Memory,
                 bus: EventBus):
        self.cfg = cfg
        self.router = router
        self.registry = registry
        self.memory = memory
        self.bus = bus
        self._task: Optional[asyncio.Task] = None
        self._inbox: list[tuple[str, list[ImagePart]]] = []
        self._side: set[asyncio.Task] = set()   # Canlı Mod'un verdiği, yan yana süren işler
        self.jobs: Optional[jobs.JobBoard] = None   # app.py: arka plan işleri
        self.intents = None  # app.py tarafından atanır (FastIntents)
        self.on_live = None  # app.py: Canlı Mod aç/kapat (async callable)
        self.game = None  # app.py: GamePilot (otonom oyun modu)
        self.web = None   # app.py: WebAgent (otonom web ajanı)
        self.media = None  # app.py: MediaHub (arayüzden yanıt beklenen istekler)
        self.refresh_voice = None  # app.py: ses ayarı değişince konuşan motorları yeniler
        self.screens = screen.Screens()   # bağlı arayüzlerin bildirdiği ekran durumu
        self.last_reply = ""
        bus.subscribe(self._journal)

    # Kendini geliştirme ve web ajanı kendi oturumlarında konuşur; bu mesajlar da ana sohbet
    # geçmişine yazılır: uygulama yeniden açılınca (kurulum yeniden başlatır) sohbetten kaybolmasın,
    # Jarvis de ne kurduğunu/ne bulduğunu hatırlasın.
    JOURNAL = {"upgrade": "Kendini geliştirme", "webagent": "Web ajanı"}

    def _journal(self, ev: dict):
        t = ev.get("type")
        if t == "assistant_message" and ev.get("session") in self.JOURNAL and ev.get("text"):
            self.memory.add_message("default", "assistant",
                                    f"[{self.JOURNAL[ev['session']]}] {ev['text']}")
        elif t == "upgrade_progress" and ev.get("status") == "installed":
            what = (ev.get("request") or ev.get("slug") or "").strip()[:180]
            if what:
                self.memory.add_fact(f"Kendime eklediğim özellik ({time.strftime('%d.%m.%Y')}): "
                                     f"{what} [{ev.get('slug', '')}]")

    @property
    def busy(self) -> bool:
        return self._task is not None and not self._task.done()

    def cancel(self, side: bool = True) -> bool:
        """Yürüyen görevi, (side) arka plan işlerini ve (varsa) oyun pilotunu durdurur."""
        stopped = bool(side and self.jobs and self.jobs.cancel(self.jobs.running(background=True)))
        for t in list(self._side) if side else []:
            t.cancel()
            stopped = True
        if self.game is not None and self.game.active:
            self.game.request_stop("kullanıcı durdurdu")
            stopped = True
        if self.busy:
            self._task.cancel()
            stopped = True
        return stopped

    async def handle(self, text: str, *, images: list[ImagePart] | None = None,
                     session: str = "default", source: str = "ui") -> str:
        text = (text or "").strip()
        if not text and not images:
            return ""
        if session == SIDE:
            return await self.run_task(text, images=images, source=source)
        if self.on_live and len(text) < 60 and (LIVE_OFF.search(text) or LIVE_ON.search(text)):
            on = not LIVE_OFF.search(text)
            reply = "Canlı moda geçiyorum, efendim. Sizi dinliyor ve ekranı izliyorum." if on \
                else "Canlı moddan çıkıyorum."
            await self.bus.emit("user_message", text=text, source=source, session=session)
            await self.bus.emit("assistant_message", text=reply, session=session, final=True,
                                fast=True)
            asyncio.get_running_loop().create_task(self.on_live(on))
            return reply
        if STOP_WORDS.match(text):
            playing = self.game is not None and self.game.active
            stopped = self.cancel()
            reply = ("Oyunu durdurdum, efendim." if playing else "Durdurdum, efendim.") \
                if stopped else "Şu an yürüyen bir görev yok."
            await self.bus.emit("assistant_message", text=reply, session=session, final=True)
            return reply
        if not images and session == "default" and source != "live":
            reply = await self.direct(text, source)
            if reply is not None:
                return reply
        if self.busy:
            # Görev sürerken gelen mesaj, bir sonraki adımda modele iletilir
            self._inbox.append((text, list(images or [])))
            self.memory.add_message(session, "user", text)
            await self.bus.emit("user_message", text=text, source=source, session=session,
                                queued=True)
            return ""
        self._task = asyncio.create_task(self._run(text, images or [], session, source, self._inbox))
        try:
            return await self._task
        except asyncio.CancelledError:
            if self._task and self._task.cancelled():
                return "Durduruldu."
            raise

    async def run_task(self, text: str, *, images: list[ImagePart] | None = None, source: str = "live") -> str:
        """Canlı Mod'dan verilen iş: sohbette süren görev varken de hemen başlar (eskiden boş yanıt dönerdi)."""
        t = asyncio.create_task(self._run(text, images or [], SIDE, source, []))
        self._side.add(t)
        t.add_done_callback(self._side.discard)
        try:
            return await t
        except asyncio.CancelledError:
            t.cancel()
            raise

    async def direct(self, text: str, source: str) -> Optional[str]:
        """Yapay zekâya gitmeden yapılabilen söz: kayıtlı dal, öndeki program, Jarvis'in ekranı, yeni dal, bilgisayar. Hiçbiri değilse None."""
        for step in (lambda: self.dal_command(text, source, 1), lambda: self.pc_command(text, source, 1), lambda: self.screen_command(text, source),
                     lambda: self.dal_command(text, source, 2), lambda: self.pc_command(text, source, 2)):
            reply = await step()
            if reply is not None:
                return reply
        return None

    async def pc_command(self, text: str, source: str, phase: int) -> Optional[str]:
        """"Chrome'u sola al", "sesi kulaklığa ver", "10 dakika sonra bilgisayarı kapat": bilgisayarda hemen yapılır. phase 1: öndeki programla
        ilgili sözler (Jarvis'in kendi pencereleri önde değilse), 2: kalanlar."""
        from ..tools.pc import soz
        L = await soz.hazirla(text, phase, source == "ios")
        if not L:
            return None
        await self.bus.emit("user_message", text=text, source=source, session="screen", screen=True)
        isi = soz.uygula(L, self._ctx("screen", source))
        if self.jobs is None:
            r = await isi
        else:                          # kurulum, disk taraması… uzun sürerse bitince ayrıca söylenir (app.job_done)
            title = jobs.title_of(L[0]["is"], L[0]["a"])
            r, job = await self.jobs.run(title, isi, name=L[0]["is"], slow=jobs.is_slow(L[0]["is"], ""))
            if job.running:
                r = ToolResult(text=f"{title}: üzerinde çalışıyorum; bitince söylerim.")
        reply = r.text.removeprefix("HATA: ")
        self.memory.add_message("default", "user", text)
        self.memory.add_message("default", "assistant", reply)
        await self.bus.emit("assistant_message", text=reply, session="screen", source=source, final=True, fast=True, ok=r.ok)
        return reply

    async def dal_command(self, text: str, source: str, phase: int) -> Optional[str]:
        """Dal (dallı pencerelerle program): kullanıcının başlatan sözü ("film modu") ya da çok basamaklı, saatli, koşullu
        cümlesi yapay zekâya gitmeden pencerede kurulur ve çalışır. Söz dal değilse None. phase: 1 kayıtlı dallar, 2 yeni cümle."""
        from ..tools import dal
        r = await dal.direct(self, text, self._ctx("screen", source), phase)
        if r is None:
            return None
        await self.bus.emit("user_message", text=text, source=source, session="screen", screen=True)
        reply = str(r.get("text") or "")
        if reply:
            self.memory.add_message("default", "user", text)
            self.memory.add_message("default", "assistant", reply)
            await self.bus.emit("assistant_message", text=reply, session="screen", source=source, final=True, fast=True,
                                ok=r.get("ok") is not False)
        return reply

    async def screen_command(self, text: str, source: str) -> Optional[str]:
        """"Parçalarına ayır", "render al", "paneli sağa al"…: yapay zekâya gitmeden ve süren görevi
        bölmeden ekranda anında yapılır. Söz bir ekran komutu değilse (ya da ekran yoksa) None döner."""
        kind = screen.who(source)
        cmd = osvoice.parse(text, self.screens.has(kind))
        if cmd is None:
            return None
        if cmd["action"] == "voice":
            return await self._voice_command(cmd, text, source, kind)
        if self.media is None or not self.media.ready(kind):
            return None
        act = cmd["action"]
        if not self.screens.get(kind).get("visible", True) and act not in screen.QUIET:
            if act not in screen.OPENS:
                return None   # Jarvis penceresi görünmüyor: söz büyük olasılıkla öndeki program için
            await self.bus.emit("show_window")
        await self.bus.emit("user_message", text=text, source=source, session="screen", screen=True)
        ok, out = await screen.control(self.bus, self.media, action=act, target=cmd.get("target", ""),
                                       n=cmd.get("n", 0), mode=cmd.get("mode", ""), color=cmd.get("color", ""),
                                       prefer=kind)
        reply = cmd["say"] if ok and cmd.get("say") else screen.sentence(out)
        await self.bus.emit("assistant_message", text=reply, session="screen", source=source, final=True,
                            fast=True, ok=ok)
        return reply

    async def _voice_command(self, cmd: dict, text: str, source: str, kind: str) -> Optional[str]:
        """"Cartesia'ya geç", "klon sesimi kullan", "daha yavaş konuş": ses hemen değişir."""
        from ..tools.voice_tools import apply
        what, _, engine = cmd.get("mode", "").partition(":")
        target = cmd.get("target", "")
        res = await apply(self.cfg, self.bus, self.media, self, action=what, prefer=kind,
                          engine=engine, where="live" if cmd.get("n") == 1 else "",
                          voice="" if what == "speed" else target, speed=target if what == "speed" else "")
        if not res.ok and what == "use" and not engine and "bulamadım" in res.text and "klon" not in target:
            return None   # öyle bir ses yok: söz belki başka bir şey istiyordu, yapay zekâ yanıtlasın
        reply = res.text.removeprefix("HATA: ")
        await self.bus.emit("user_message", text=text, source=source, session="screen", screen=True)
        await self.bus.emit("assistant_message", text=reply, session="screen", source=source, final=True,
                            fast=True, ok=res.ok)
        return reply

    # ------------------------------------------------------------------ main
    async def _status(self, session: str, state: str, **kw):
        if session != SIDE:      # yan iş, sohbetin "düşünüyor / hazır" durumunu değiştirmez
            await self.bus.emit("status", state=state, **kw)

    async def _run(self, text: str, images: list[ImagePart], session: str, source: str,
                   inbox: list[tuple[str, list[ImagePart]]]) -> str:
        bus = self.bus
        self.memory.add_message(session, "user", text or ("[görsel]" if images else ""))
        await bus.emit("user_message", text=text, source=source, session=session)
        await self._status(session, "thinking")
        started = time.time()
        try:
            if self.cfg.agent.fast_intents and self.intents and not images:
                handled = await self.intents.try_handle(text, self._ctx(session, source))
                if handled is not None:
                    await self._finish(session, text, handled, started, fast=True)
                    return handled
            if not images:   # hatırlatma ve kitaplıktaki projeyi düz isteyen söz: yapay zekâyı beklemez
                from ..tools import agenda, maker
                noted = await agenda.direct(self, text, self._ctx(session, source))
                if noted is not None:
                    await self._finish(session, text, noted, started, fast=True)
                    return noted
                made = await maker.direct(self, text, self._ctx(session, source))
                if made is not None:
                    await self._finish(session, text, made, started, fast=True)
                    return made
            reply = await self._llm_loop(text, images, session, source, inbox)
            await self._finish(session, text, reply, started)
            return reply
        except asyncio.CancelledError:
            self.memory.add_message(session, "assistant", "Görev durduruldu.")
            await bus.emit("assistant_message", text="Görev durduruldu.", session=session,
                           final=True)
            await self._status(session, "idle")
            raise
        except LLMError as e:
            log.warning("yanıt alınamadı: %s", e)
            msg = e.say or f"{persona.FAILED}: {e}"
            await self._finish(session, text, msg, started, keep=False)
            return msg
        except Exception as e:  # pragma: no cover - beklenmeyen hatalar
            log.exception("agent hatası")
            msg = f"Beklenmeyen bir hata oluştu: {type(e).__name__}: {e}"
            await bus.emit("error", message=msg)
            await self._finish(session, text, msg, started)
            return msg
        finally:
            inbox.clear()

    async def _finish(self, session: str, user_text: str, reply: str, started: float,
                      fast: bool = False, keep: bool = True):
        if keep:       # "servise ulaşamadım" yazısı Jarvis'in sözü değil: sonraki konuşmanın bağlamına girmesin
            self.memory.add_message(session, "assistant", reply)
        self.last_reply = reply
        await self.bus.emit("assistant_message", text=reply, session=session, final=True,
                            elapsed=round(time.time() - started, 2), fast=fast,
                            provider=self.router.last_provider if keep else None,
                            model=self.router.last_model if keep else None)
        await self._status(session, "idle")

    def _ctx(self, session: str, source: str) -> ToolContext:
        return ToolContext(cfg=self.cfg, bus=self.bus, agent=self, session=session,
                           source=source, loop=asyncio.get_running_loop())

    def _build_messages(self, text, images, session, source, cats) -> list[Message]:
        facts = [t for _, t in self.memory.facts(40)]
        all_cats = set(self.registry.categories())
        hidden = sorted(all_cats - cats - {"meta"})
        extra = ""
        if self.game is not None and self.game.active:
            g = self.game.status()
            extra = (f"## Oyun pilotu ŞU AN ÇALIŞIYOR\n- Pencere: \"{g['window']}\" · hedef: "
                     f"{g['goal']} · adım {g['step']} · "
                     f"{'duraklatıldı: ' + g['pause_reason'] if g['paused'] else 'oynuyor'}\n"
                     "- Kullanıcının oyunla ilgili isteklerini game_control ile ilet (hint/goal/"
                     "pause/resume/stop). Pilot oynarken kendin oyuna tuş/fare gönderme.")
        if self.web is not None and self.web.active:
            w = self.web.status()
            extra += (f"\n## Web ajanı ŞU AN ÇALIŞIYOR\n- Hedef: {w['goal']} · adım {w['step']} · "
                      f"sayfa: {w['title']}" + (f"\n- AJANIN SORUSU: {w['question']} → kullanıcının "
                                                 "cevabını web_agent_control(hint, text) ile ilet"
                                                 if w["question"] else "")
                      + "\n- Kullanıcının bu işle ilgili isteklerini web_agent_control ile ilet; "
                        "ajan çalışırken tarayıcıya kendin dokunma.")
        seen = self.screens.prompt(screen.who(source))
        if seen:
            extra = (extra + "\n" + seen).strip()
        if session == SIDE:
            extra = (extra + "\n" + prompts.SIDE_NOTE).strip()
        system = prompts.build_system_prompt(
            user_name=self.cfg.agent.user_name, facts=facts, source=source, extra=extra,
            workspace=str(self.cfg.workspace_dir), hidden_categories=hidden, agent_cfg=self.cfg.agent)
        msgs = [Message.system(system)]
        for role, content in history_for(self.memory, session, self.cfg.agent.history_turns, text):
            msgs.append(Message(role=role, content=content))
        msgs.append(Message.user(text, images))
        return msgs

    def _trim(self, messages: list[Message]):
        """Eski ekran görüntülerini ve uzun araç çıktılarını kırparak bağlamı küçük tutar."""
        keep_imgs = self.cfg.agent.keep_screenshots
        seen_imgs = 0
        tool_seen = 0
        for m in reversed(messages):
            if m.images:
                if seen_imgs >= keep_imgs and m.role == "tool":
                    m.images = []
                    m.content += "\n[eski ekran görüntüsü kaldırıldı]"
                else:
                    seen_imgs += 1
            if m.role == "tool":
                tool_seen += 1
                if tool_seen > 4 and len(m.content) > 1500 and not m.raw.get("trimmed"):
                    m.content = m.content[:1500] + "\n…[eski çıktı kısaltıldı]"
                    m.raw["trimmed"] = True

    async def _llm_loop(self, text, images, session, source, inbox) -> str:
        tier, cats = classify(text)
        if self.game is not None and self.game.active:
            cats.add("game")
        if self.web is not None and self.web.active:
            cats.add("browser")
        if not self.cfg.computer.browser_automation:
            cats.discard("browser")
        messages = self._build_messages(text, images, session, source, cats)
        ctx = self._ctx(session, source)
        tools = self.registry.specs(cats)
        prefer = None
        repeats: dict[str, int] = {}
        last_text = ""
        for step in range(self.cfg.agent.max_steps):
            while inbox:
                t, imgs = inbox.pop(0)
                messages.append(Message.user(f"[Kullanıcı görev sırasında ekledi]: {t}", imgs))
            self._trim(messages)
            await self._status(session, "thinking", step=step)

            async def on_text(delta: str, _step=step):
                await self.bus.emit("text_delta", text=delta, step=_step, session=session)

            resp = await self.router.chat(messages, tools, tier=tier,
                                          on_text=None if session == SIDE else on_text, prefer=prefer)
            prefer = self.router.last_provider
            messages.append(resp.to_message())
            if resp.text:
                last_text = resp.text
                if session == SIDE:
                    jobs.progress(resp.text)
                else:
                    await self.bus.emit("assistant_step", text=resp.text, step=step,
                                        session=session)
            if not resp.tool_calls:
                return resp.text or last_text or "Tamam."
            await self._status(session, "acting", step=step)
            for call in resp.tool_calls:
                sig = _sig(call)
                repeats[sig] = repeats.get(sig, 0) + 1
                if call.name == "load_tools":
                    new = set(call.args.get("categories") or [])
                    cats |= new & set(self.registry.categories())
                    tools = self.registry.specs(cats)
                    result = ToolResult(text="Yüklendi: " + ", ".join(sorted(new)) +
                                        ". Artık bu araçları kullanabilirsin.")
                else:
                    await self.bus.emit("tool_start", id=call.id, name=call.name,
                                        args=_preview_args(call.args), session=session)
                    if session == SIDE:
                        jobs.progress(jobs.title_of(call.name, call.args))
                    t0 = time.time()
                    result = await self.registry.call(call.name, call.args, ctx)
                    await self.bus.emit(
                        "tool_end", id=call.id, name=call.name, ok=result.ok,
                        result=result.text[:RESULT_CHARS], elapsed=round(time.time() - t0, 2),
                        has_image=bool(result.images), session=session)
                content = result.text
                if repeats[sig] >= 3:
                    content += ("\n\n[UYARI: Aynı eylemi 3 kez tekrarladın. Ekran durumunu "
                                "yeniden değerlendir ve FARKLI bir yaklaşım dene.]")
                messages.append(Message.tool(call, content, result.images))
        return (last_text + "\n\n" if last_text else "") + \
            "Adım sınırına ulaştım; görevin bir kısmı tamamlanmamış olabilir."


# Araç olaylarının arayüze giden boyu: ekran, süren işin kodunu/devresini/parça listesini canlı çizer ve
# sonuçtan panel çıkarır (os-director.js, os-bench.js); 300-400 karakterlik özet buna yetmiyordu.
ARG_CHARS, ARGS_TOTAL, RESULT_CHARS = 6000, 14000, 4000


def _preview_args(args: dict) -> dict:
    out: dict = {}
    left = ARGS_TOTAL
    for k, v in args.items():
        s = v if isinstance(v, (int, float, bool)) else json.dumps(v, ensure_ascii=False) \
            if not isinstance(v, str) else v
        if isinstance(s, str):
            cap = max(300, min(ARG_CHARS, left))
            left -= min(len(s), cap)
            if len(s) > cap:
                s = s[:cap] + "…"
        out[k] = s
    return out


def profile_dict(cfg) -> dict:
    """Kişilik + ev profili (telefonla eşitleme ve arayüz için)."""
    a = cfg.agent
    return {"address": a.address, "wit": a.wit, "persona_note": a.persona_note, "home": a.home.model_dump()}


def register_meta_tools(registry: Registry, memory: Memory):
    @registry.tool("Ek araç gruplarını yükler. Gruplar: code (kodlama/terminal), arduino (devre, kart, derleme, "
                   "simülasyon), design (3D model/tasarım), science (kimya, fizik), pi (Raspberry Pi), browser "
                   "(web otomasyonu), game (video oyunu oynama), upgrade (kendine/arayüze yeni özellik ekleme), "
                   "media (kamera, sinematik reklam filmi).",
                   category="meta", thread="loop")
    def load_tools(categories: list[str]) -> str:  # agent döngüsü özel olarak işler
        return "ok"

    @registry.tool("Kullanıcı hakkında kalıcı bir bilgi/tercih kaydet (ör. 'Kullanıcının adı "
                   "Ayşe', 'Arduino Uno'su var'). Kullanıcı 'unutma/hatırla' dediğinde kullan.",
                   category="memory", thread="loop")
    def remember(fact: str) -> str:
        fid = memory.add_fact(fact)
        return f"Kaydedildi (#{fid})."

    @registry.tool("Hafızada kayıtlı bilgileri arar.", category="memory", thread="loop")
    def recall(query: str) -> str:
        rows = memory.search_facts(query) or memory.facts(20)
        return "\n".join(f"#{i}: {t}" for i, t in rows) or "Kayıtlı bilgi yok."

    @registry.tool("Eski konuşmalarda (tüm sohbet geçmişi, kendini geliştirme ve web ajanı "
                   "kayıtları dahil) kelimeyle arar. Kullanıcı 'hatırlıyor musun', 'daha önce/geçen "
                   "sefer ne konuşmuştuk', 'kurduğumuz X' dediğinde ya da geçmişte konuşulan bir "
                   "şeyi bilmediğinde önce bunu kullan.", category="memory", thread="loop")
    def conversation_search(query: str, limit: int = 12) -> str:
        rows = memory.search_messages(query, max(1, min(30, int(limit or 12))))
        if not rows:
            return "Eski konuşmalarda bununla ilgili bir şey bulamadım."
        return "\n".join(f"[{time.strftime('%d.%m.%Y %H:%M', time.localtime(c))}] "
                         f"{'Kullanıcı' if r == 'user' else 'Jarvis'}: {t[:400]}"
                         for c, r, t in rows)

    @registry.tool("EV BİLGİLERİ profili: kullanıcının evini tanıttığı bölümleri okur/günceller "
                   "(about: ev ve odalar, people: evde yaşayanlar, devices: cihazlar ve akıllı ev, "
                   "routines: rutinler, preferences: tercihler, notes: diğer). Kullanıcı evini, "
                   "odalarını, ailesini, evcil hayvanını, cihazlarını ya da alışkanlıklarını anlatınca "
                   "update ile ilgili bölüme kısa ve düzgün bir satır olarak kaydet (append ekler, "
                   "replace değiştirir, clear siler). Şifre ve kart bilgisi kaydetme.",
                   category="memory", thread="loop")
    async def home_profile(action: Literal["show", "update"] = "show", section: str = "",
                           text: str = "", mode: Literal["append", "replace", "clear"] = "append",
                           ctx=None) -> str:
        cfg = ctx.cfg
        if action == "update":
            try:
                new = persona.update_home(cfg.agent.home.model_dump(), section, text, mode)
            except ValueError as e:
                return str(e)
            cfg.agent.home = type(cfg.agent.home)(**new)
            cfg.save()
            await ctx.bus.emit("profile_changed", profile=profile_dict(cfg))
            label = dict((k, l) for k, l, _ in persona.HOME_FIELDS)[section]
            return f"Ev bilgileri güncellendi ({label})."
        return persona.home_block(cfg.agent.home) or "Ev bilgileri henüz boş. Kullanıcıya evini anlatmasını önerebilirsin."

    @registry.tool("Hafızadaki bir bilgiyi siler (id ile).", category="memory", thread="loop")
    def forget(fact_id: int) -> str:
        return "Silindi." if memory.delete_fact(fact_id) else "Bulunamadı."

    @registry.tool("Arka planda SÜREN İŞLER (proje, kod, derleme, 3D model, reklam filmi, araştırma, web ajanı, "
                   "oyun): action=list durumlarını söyler (\"ne durumda?\", \"bitti mi?\"), cancel durdurur. "
                   "which: iş numarası ya da adından bir söz; boş = hepsi.", category="meta", thread="loop")
    async def background_tasks(action: Literal["list", "cancel"] = "list", which: str = "", ctx=None) -> ToolResult:
        agent = getattr(ctx, "agent", None)
        board = getattr(agent, "jobs", None)
        web, game = getattr(agent, "web", None), getattr(agent, "game", None)
        if action == "cancel":
            names = [j.title for j in board.cancel(board.find(which))] if board else []
            low = which.lower()
            if web is not None and web.active and (not which or "web" in low or "ajan" in low):
                await web.stop("kullanıcı durdurdu")
                names.append("web ajanı")
            if game is not None and game.active and (not which or "oyun" in low):
                game.request_stop("kullanıcı durdurdu")
                names.append("oyun")
            return ToolResult(text="Durduruldu: " + ", ".join(names)) if names else \
                ToolResult.error("Durdurulacak bir iş yok." if not which else f"“{which}” adında süren bir iş yok.")
        rows = [board.summary()] if board else []
        if web is not None and web.active:
            w = web.status()
            rows.append(f"web ajanı: {w['goal']} — adım {w['step']}, sayfa: {w['title']}")
        if game is not None and game.active:
            g = game.status()
            rows.append(f"oyun: {g['goal']} — adım {g['step']}")
        if agent is not None and agent.busy:
            rows.append("yazılı sohbetteki görev de sürüyor")
        return ToolResult(text="\n".join(r for r in rows if r) or "Şu an arka planda süren bir iş yok.")

    @registry.tool("Çok adımlı bir görevin adımlarını kullanıcıya canlı kontrol listesi olarak "
                   "gösterir. 3+ adımlı işlere başlamadan önce çağır.", category="meta",
                   thread="loop")
    async def show_plan(steps: list[str], title: str = "", ctx=None) -> str:
        steps = [str(s).strip() for s in steps if str(s).strip()][:20]
        plan = {"title": title, "steps": [{"text": s, "status": "pending"} for s in steps]}
        if plan["steps"]:
            plan["steps"][0]["status"] = "active"
        if ctx is not None:
            ctx.state["plan"] = plan
            await ctx.bus.emit("plan", session=ctx.session, **plan)
        return f"Plan gösterildi ({len(steps)} adım). 1. adımla başla; bitince update_plan çağır."

    @registry.tool("Plan adımının durumunu günceller (index 1'den başlar). Bir adım 'done' "
                   "olunca sıradaki otomatik 'active' olur.", category="meta", thread="loop")
    async def update_plan(index: int, status: Literal["active", "done", "failed", "skipped"] = "done",
                          note: str = "", ctx=None) -> str:
        plan = (ctx.state.get("plan") if ctx is not None else None) or {"title": "", "steps": []}
        steps = plan["steps"]
        i = int(index) - 1
        if not 0 <= i < len(steps):
            return f"Geçersiz adım numarası: {index} (plan {len(steps)} adım)."
        steps[i]["status"] = status
        if note:
            steps[i]["note"] = note[:200]
        if status in ("done", "skipped") and i + 1 < len(steps) and \
                steps[i + 1]["status"] == "pending":
            steps[i + 1]["status"] = "active"
        await ctx.bus.emit("plan", session=ctx.session, **plan)
        left = sum(1 for s in steps if s["status"] in ("pending", "active"))
        return f"Adım {index}: {status}. Kalan: {left}."
