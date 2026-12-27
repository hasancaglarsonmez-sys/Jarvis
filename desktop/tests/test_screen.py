"""Sesle kullanım: ekran komutları, arayüzün gerçek yanıtı, sesli onay ve eller serbest konuşma.
Sesli komut ve onay cümleleri arayüz testiyle (tests/js/os-voice.test.mjs) ortaktır."""
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from jarvis.agent import osvoice, screen
from jarvis.agent.core import Agent, _preview_args
from jarvis.agent.events import EventBus
from jarvis.agent.memory import Memory
from jarvis.config import Config
from jarvis.media import MediaHub
from jarvis.tools import load_all, panels

FIX = Path(__file__).parent / "fixtures"
STATE = {"os": True, "desk": 2, "auto": "all", "focus": True, "visible": True,
         "project": {"name": "Mesafe Radarı", "summary": "ESP32 üzerinde 3 parça.",
                     "parts": ["ESP32 DevKit", "SG90 servo", "HC-SR04"]},
         "projects": ["Mesafe Radarı", "Çizgi İzleyen Robot"], "panels": ["Hava İstanbul"]}


def cases(name):
    return json.loads((FIX / name).read_text(encoding="utf-8"))


# ------------------------------------------------------------- cümleler
def test_voice_commands_match_the_ui():
    has = {"part": lambda p: "servo" in p, "project": lambda p: "radar" in p, "stage": lambda _: True,
           "focus": lambda _: True, "resume": lambda _: True, **{k: lambda _: True for k in screen.CAN}}
    for text, want in cases("voice_cases.json"):
        got = osvoice.parse(text, has)
        if got:
            got.pop("say")
        assert got == want, text


def test_confirm_answers_and_questions_match_the_ui():
    c = cases("confirm_cases.json")
    for text, want in c["answers"]:
        assert osvoice.confirm_answer(text) is want, text
    for title, detail, want in c["questions"]:
        assert osvoice.confirm_question(title, detail) == want
        assert osvoice.confirm_answer(want) is None   # hoparlörden dönen soru yanıt sayılmaz


# ------------------------------------------------------------- ekran durumu
def test_screen_state_is_trimmed_and_answers_conditions():
    s = screen.Screens()
    page = object()
    s.update("host", {**STATE, "project": {"name": "A\nB  C", "parts": ["x" * 90] * 50}, "projects": "bozuk"}, page)
    st = s.get("host")
    assert st["project"]["name"] == "A B C" and len(st["project"]["parts"]) == 24
    assert len(st["project"]["parts"][0]) == 40 and st["projects"] == []
    s.update("host", STATE, page)
    has = s.has("host")
    assert has["part"]("servo") and not has["part"]("motor") and has["focus"]("")
    assert has["stage"]("") and not s.has("remote")["stage"]("")   # boyanacak çizim var / yok
    assert has["project"]("mesafe radarı") and has["project"]("çizgi izleyen") and not has["project"]("uçak")
    text = s.prompt("host")
    assert "Mesafe Radarı" in text and "SG90 servo" in text and "masaüstü 2" in text and "Hava İstanbul" in text
    assert s.prompt("remote") == "" and not s.has("remote")["part"]("servo")
    s.drop(object())
    assert s.get("host")
    s.drop(page)                                   # pencere kapandı: eski durum kullanılmaz
    assert s.get("host") == {}


def test_match_like_the_ui():
    assert screen.match("robot kolu", "Masaüstü Robot Kol") > 0.8
    assert screen.match("mesafe radarı projesi", "Mesafe Radarı") == 1
    assert screen.match("drone", "Mesafe Radarı") == 0 and screen.match("", "x") == 0
    assert screen.sentence("ince ayar yapıldı") == "İnce ayar yapıldı." and screen.sentence("") == "Tamam, efendim."


# ------------------------------------------------------------- arayüzle konuşma
def ui(hub, reply=lambda ev: {"text": "tamam", "ok": True}, seen=None):
    """Bağlı arayüz: os_control isteğini görür ve yanıtlar."""
    async def on(ev):
        if ev["type"] == "os_control" and ev.get("id"):
            if seen is not None:
                seen.append(ev)
            hub.resolve(ev["id"], reply(ev))
    hub.bus.subscribe(on)


def hub_with(clients=1, local=1):
    hub = MediaHub(EventBus())
    hub.clients, hub.local = clients, local
    return hub


async def test_os_control_returns_what_the_screen_really_did():
    hub, seen = hub_with(), []
    ui(hub, lambda ev: {"text": "“uçak” adlı proje yok.", "ok": False} if ev["target"] == "uçak"
       else {"text": "Mesafe Radarı ekranda. 3 parça.", "ok": True}, seen)
    ctx = SimpleNamespace(bus=hub.bus, source="voice", agent=SimpleNamespace(media=hub))
    r = await panels.os_control("project_open", target="mesafe radarı", ctx=ctx)
    assert r.ok and "Mesafe Radarı ekranda. 3 parça." in r.text
    r = await panels.os_control("project_open", target="uçak", ctx=ctx)
    assert not r.ok and "uçak" in r.text
    assert [e["prefer"] for e in seen] == ["host", "host"]


async def test_os_control_says_when_no_screen_is_open():
    hub = hub_with(clients=1, local=1)              # yalnız PC penceresi bağlı, istek telefondan
    ctx = SimpleNamespace(bus=hub.bus, source="ios", agent=SimpleNamespace(media=hub))
    r = await panels.os_control("clear_screen", ctx=ctx)
    assert not r.ok and "Telefonun" in r.text
    assert hub.ready("host") and not hub.ready("remote")


async def test_paint_color_reaches_the_screen():
    hub, seen = hub_with(), []
    ui(hub, lambda ev: {"text": "gövde altın renginde", "ok": True}, seen)
    ctx = SimpleNamespace(bus=hub.bus, source="voice", agent=SimpleNamespace(media=hub))
    r = await panels.os_control("project_paint", target="gövde", color="altın", ctx=ctx)
    assert r.ok and r.text == "Gövde altın renginde."
    assert (seen[0]["color"], seen[0]["target"]) == ("altın", "gövde")
    r = await panels.os_control("project_paint", ctx=ctx)          # renk söylenmemiş: ekrana hiç gitmez
    assert not r.ok and "color" in r.text and len(seen) == 1


def test_os_control_actions_cover_every_voice_rule():
    rules = json.loads(osvoice.RULES_FILE.read_text(encoding="utf-8"))["rules"]
    assert {r["do"]["action"] for r in rules} - {"voice"} <= set(panels.OS_ACTIONS)
    modes = {r["do"]["mode"].partition(":")[0] for r in rules if r["do"]["action"] == "voice"}   # voice_control işleri
    assert modes == {"use", "list", "status", "speed", "timbre"}
    js = (osvoice.RULES_FILE.parent / "tools.js").read_text(encoding="utf-8")
    line = next(x for x in js.splitlines() if "const OS_ACTIONS" in x)
    assert json.loads(line[line.index("["):line.index("]") + 1]) == list(panels.OS_ACTIONS)   # telefon ile PC aynı


# ------------------------------------------------------------- yapay zekâya gitmeden
class Brain:
    """Çağrılırsa test düşer: ekran komutları yapay zekâya gitmemeli."""
    last_provider = last_model = ""

    def __init__(self, allow=False):
        self.allow, self.seen, self.gate = allow, [], asyncio.Event()

    async def chat(self, messages, tools=None, **kw):
        assert self.allow, "yapay zekâ çağrıldı"
        self.seen.append(messages)
        await self.gate.wait()
        from jarvis.llm.types import LLMResponse
        return LLMResponse(text="Bitti.", provider="t", model="m")


def make_agent(tmp_path, monkeypatch, allow=False):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    cfg = Config(workspace=str(tmp_path / "ws"))
    hub, brain, seen = hub_with(), Brain(allow), []
    agent = Agent(cfg, brain, load_all(), Memory(tmp_path / "m.db"), hub.bus)
    agent.media = hub
    agent.screens.update("host", STATE)
    hub.bus.subscribe(lambda ev: seen.append(ev))
    return agent, hub, brain, seen


async def test_screen_command_runs_without_the_model(tmp_path, monkeypatch):
    agent, hub, _, seen = make_agent(tmp_path, monkeypatch)
    ui(hub, lambda ev: {"text": f"{ev['action']}:{ev['mode'] or ev['target']}", "ok": True})
    assert await agent.handle("Jarvis, parçalarına ayır", source="voice") == "Parçalarına ayırıyorum."
    assert await agent.handle("Servoyu göster", source="ui") == "Project_part:servoyu."
    said = [e for e in seen if e["type"] == "assistant_message"]
    assert all(e["session"] == "screen" and e["final"] and e["ok"] for e in said) and len(said) == 2
    assert agent.memory.history("default", 5) == []   # anlık ekran işleri sohbet hafızasını doldurmaz


async def test_screen_command_does_not_disturb_a_running_task(tmp_path, monkeypatch):
    agent, hub, brain, seen = make_agent(tmp_path, monkeypatch, allow=True)
    ui(hub)
    task = asyncio.create_task(agent.handle("Bana uzun bir rapor yaz", source="ui"))
    for _ in range(200):
        if brain.seen:
            break
        await asyncio.sleep(0.01)
    assert agent.busy
    assert await agent.handle("paneli büyüt", source="ui") == "Büyüttüm."
    assert agent.busy and not agent._inbox            # görev sürüyor, söz modele iletilmedi
    brain.gate.set()
    assert await asyncio.wait_for(task, 5) == "Bitti."
    system = brain.seen[0][0]
    assert "## Ekranda şu an" in str(getattr(system, "text", system)) and "Mesafe Radarı" in str(getattr(system, "text", system))


async def test_hidden_window_only_takes_commands_that_make_sense(tmp_path, monkeypatch):
    agent, hub, _, seen = make_agent(tmp_path, monkeypatch)
    ui(hub)
    agent.screens.update("host", {**STATE, "visible": False})
    assert await agent.screen_command("Yaklaştır", "voice") is None          # öndeki program için söylenmiş olabilir
    assert await agent.screen_command("Projelerimi göster", "voice")         # pencere öne gelir ve gösterir
    assert any(e["type"] == "show_window" for e in seen)
    hub.local = 0
    assert await agent.screen_command("Projelerimi göster", "voice") is None  # açık pencere yok → normal yol


def test_long_tool_arguments_reach_the_screen():
    out = _preview_args({"code": "x" * 9000, "n": 3, "rows": ["a", "b"], "more": "y" * 9000, "tail": "z" * 5000})
    assert len(out["code"]) == 6001 and out["n"] == 3 and out["rows"] == '["a", "b"]'
    assert sum(len(v) for v in out.values() if isinstance(v, str)) < 15000


# ------------------------------------------------------------- sesle onay
async def test_confirm_done_tells_other_screens():
    bus, seen = EventBus(), []
    bus.subscribe(lambda ev: seen.append(ev))
    t = asyncio.create_task(bus.request_confirm("Silinsin mi?", "", timeout=5))
    await asyncio.sleep(0.02)
    cid = bus.pending_confirms()[0]["id"]
    bus.resolve_confirm(cid, True)
    assert await t is True
    await asyncio.sleep(0.01)
    assert [(e["id"], e["approved"]) for e in seen if e["type"] == "confirm_done"] == [(cid, True)]


@pytest.fixture
def voice(monkeypatch):
    from jarvis.voice import assistant as va
    cfg = Config()
    cfg.voice.tts_engine, cfg.voice.stt_engine = "none", "gemini"
    log = SimpleNamespace(submitted=[], live=[], said=[])
    core = SimpleNamespace(cfg=cfg, bus=EventBus(), router=SimpleNamespace(get=lambda n: None), loop=None,
                           submit=lambda text, source="": log.submitted.append(text),
                           hands_free_ready=lambda: log.ready, hands_free=log.live.append)
    log.ready = False
    monkeypatch.setattr(va, "beep", lambda *a, **k: None)
    v = va.VoiceAssistant(core)
    v.cfg.tts_engine = "edge"
    monkeypatch.setattr(v.tts, "say", log.said.append)
    monkeypatch.setattr(v.tts, "stop", lambda: log.said.append("<sus>"))
    return v, log


async def test_question_is_asked_and_answered_by_voice(voice):
    v, log = voice
    bus = v.core.bus
    await v._on_event({"type": "user_message", "text": "eski raporu sil", "source": "voice"})
    asking = asyncio.create_task(bus.request_confirm("delete_path: Bu işlem onay gerektiriyor.", '{"path": "C:/x/eski.txt"}', timeout=5))
    await asyncio.sleep(0.02)
    assert log.said == ["Onayınız gerekiyor: eski.txt silinecek. Devam edeyim mi?"]
    assert v._follow_len == 15                       # uyandırma kelimesi gerekmeden dinlenir
    v._route("Bana bir panel yap")                   # yanıt değil: onay sayılmaz, istek olarak gider
    assert bus.pending_confirms() and log.submitted == ["Bana bir panel yap"]
    v._route("Hayır, vazgeç")
    assert await asking is False and log.said[-1] == "İptal edildi."


async def test_answer_on_screen_silences_the_question(voice):
    v, log = voice
    await v._on_event({"type": "user_message", "text": "kapat", "source": "voice"})
    await v._on_event({"type": "confirm_request", "id": "1", "title": "Bilgisayar kapatılsın mı?", "detail": ""})
    await v._on_event({"type": "confirm_done", "id": "1", "approved": True})
    assert log.said[-1] == "<sus>" and v._follow_until == 0 and v._turn_active


async def test_screen_reply_is_spoken_without_touching_the_task(voice):
    v, log = voice
    await v._on_event({"type": "user_message", "text": "rapor yaz", "source": "ui"})   # yazıyla verilen, sessiz görev
    v._route("Paneli büyüt")
    await v._on_event({"type": "user_message", "text": "Paneli büyüt", "source": "voice", "session": "screen"})
    await v._on_event({"type": "assistant_message", "final": True, "text": "Büyüttüm.", "session": "screen"})
    assert log.said == ["Büyüttüm."]
    assert v._source == "ui" and v._turn_active      # görev sürüyor ve eskisi gibi sessiz


def test_hands_free_gives_the_first_sentence_to_live(voice):
    v, log = voice
    log.ready = True
    v._route("Bana bir mesafe radarı yap", woke=True)
    assert log.live == ["Bana bir mesafe radarı yap"] and log.submitted == []
    v._route("Hava nasıl", woke=False)               # takip sorusu: Canlı Mod ayrıca açılmaz
    assert log.submitted == ["Hava nasıl"]
