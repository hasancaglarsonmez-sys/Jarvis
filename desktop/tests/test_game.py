"""Oyun modu ve oyun uyumlu girdi motoru testleri (Windows gerektirmez: sahte ortam/aygıt)."""

import asyncio
import json

import pytest
from PIL import Image

from jarvis.agent.events import EventBus
from jarvis.config import Config
from jarvis.game.pilot import GamePilot, WindowRef, norm_mapper, parse_decision
from jarvis.tools.computer import timeline, win32


# ------------------------------------------------------------ girdi motoru
@pytest.fixture
def sink(monkeypatch):
    recs = []
    monkeypatch.setattr(win32, "_SINK", recs.extend)
    win32._HELD_KEYS.clear()
    win32._HELD_BUTTONS.clear()
    yield recs
    win32._HELD_KEYS.clear()
    win32._HELD_BUTTONS.clear()


def test_keys_use_scan_codes_for_games(sink):
    win32.press_combo("ctrl+c")
    assert sink == [("k", 0x11, 0x1D, 0x08), ("k", 0x43, 0x2E, 0x08),
                    ("k", 0x43, 0x2E, 0x0A), ("k", 0x11, 0x1D, 0x0A)]
    left = win32.resolve_key("left")
    assert (left.scan, left.ext) == (0x4B, True)           # genişletilmiş ok tuşu
    assert win32.resolve_key("volumeup").scan == 0           # medya tuşu VK ile gider
    raw = win32.resolve_key("sc:e048")
    assert (raw.scan, raw.ext) == (0x48, True)
    assert win32.resolve_key("boşluk").vk == 0x20            # Türkçe takma ad
    with pytest.raises(ValueError):
        win32.parse_keys("bilinmeyen")


def test_held_keys_are_tracked_and_released(sink):
    win32.key_down("w")
    win32.key_down("shift")
    win32.mouse_down("left")
    assert sorted(win32.held_keys()) == ["shift", "w"] and win32.held_buttons() == ["left"]
    sink.clear()
    assert win32.release_all() == 3
    ups = [r for r in sink if r[0] == "k"]
    assert all(r[3] & win32.KEYEVENTF_KEYUP for r in ups) and len(ups) == 2
    assert ("m", 0, 0, 0, win32.MOUSEEVENTF_LEFTUP) in sink
    assert win32.held_keys() == []
    # Basılı tutulan tuş kısayolla birlikte basılınca bırakılmaz (ör. shift basılıyken shift+w)
    win32.key_down("shift")
    sink.clear()
    win32.press_combo("shift+w")
    assert ("k", 0x10, 0x2A, 0x0A) not in sink and win32.held_keys() == ["shift"]


def test_relative_mouse_is_smooth_and_exact(sink):
    win32.move_rel_smooth(101, -37, 0.04)
    rel = [r for r in sink if r[0] == "m"]
    assert sum(r[1] for r in rel) == 101 and sum(r[2] for r in rel) == -37
    assert all(r[4] == win32.MOUSEEVENTF_MOVE for r in rel)


# ---------------------------------------------------------------- dizi
class FakeDevice:
    def __init__(self):
        self.log = []
        self.down = set()

    def key(self, k, d):
        self.log.append(("key", k.name, d))
        (self.down.add if d else self.down.discard)(k.name)

    def rel(self, dx, dy):
        self.log.append(("rel", dx, dy))

    def abs(self, x, y):
        self.log.append(("abs", x, y))

    def button(self, b, d):
        self.log.append(("btn", b, d))

    def wheel(self, a):
        self.log.append(("wheel", a))

    def text(self, t):
        self.log.append(("text", t))


def test_timeline_parallel_and_sequential():
    tl = timeline.compile_steps([
        {"key": "d", "hold": 0.3},
        {"key": "space", "at": 0.1},          # paralel: d basılıyken zıpla
        {"mouse": [90, -30], "duration": 0.05},
        {"click": "left", "x": 500, "y": 500},
        {"down": "shift"},
        {"nonsense": 1},
    ], norm_mapper((0, 0, 1001, 1001)))
    assert tl.warnings and "tanınmadı" in tl.warnings[0]
    kinds = [(e.t, e.kind, getattr(e.a, "name", e.a), e.b) for e in tl.events]
    # space, d'nin basılı olduğu aralıkta (0.1 sn) başlar
    assert (0.1, "key", "space", True) in kinds
    space_t = next(t for t, k, a, b in kinds if a == "space" and b)
    d_up = next(t for t, k, a, b in kinds if a == "d" and b is False)
    assert space_t < d_up
    # fare, d bittikten sonra başlar ve toplam hareket tam
    rel = [e for e in tl.events if e.kind == "rel"]
    assert rel[0].t >= 0.3 and sum(e.a for e in rel) == 90 and sum(e.b for e in rel) == -30
    dev = FakeDevice()
    res = timeline.run(tl, dev)
    assert not res["aborted"]
    assert ("abs", 500, 500) in dev.log
    assert dev.down == {"shift"}  # kalıcı 'down' bırakılmaz, geçiciler bırakılır


def test_timeline_abort_releases_temporary_keys():
    import threading
    tl = timeline.compile_steps([{"key": "w", "hold": 5}, {"click": "left", "hold": 4, "at": 0.0}])
    abort = threading.Event()
    dev = FakeDevice()
    threading.Timer(0.1, abort.set).start()
    res = timeline.run(tl, dev, abort)
    assert res["aborted"] and res["elapsed"] < 1.0
    assert dev.down == set() and ("btn", "left", False) in dev.log


def test_parse_decision_is_forgiving():
    d = parse_decision('```json\n{"observe":"menü","actions":[{"key":"enter"}],"hold":"w, shift",'
                       '"status":"PLAYING","next":{"until_change":true,"timeout":99},}\n```')
    assert d["hold"] == ["w", "shift"] and d["status"] == "playing"
    assert d["next"]["until_change"] and d["next"]["timeout"] == 20
    d = parse_decision('Tamam: {"actions": {"key":"space"}, "status": "uçuyor"}')
    assert d["actions"] == [{"key": "space"}] and d["status"] == "playing"
    with pytest.raises(ValueError):
        parse_decision("bilmiyorum")


# ---------------------------------------------------------------- pilot
class FakeEnv:
    def __init__(self, foreground=True):
        self.device = FakeDevice()
        self.foreground = foreground
        self.frames = 0
        self.prepared = self.finished = False
        self.on_activity = None

    def find(self, title=""):
        return WindowRef(hwnd=42, title="Süper Oyun", process="superoyun.exe", pid=7)

    def input_blocked(self, w):
        return False

    def alive(self, w):
        return True

    def focus(self, w):
        self.device.log.append(("focus",))

    def is_foreground(self, w):
        return self.foreground

    def rect(self, w):
        return (100, 50, 1101, 651)

    def grab(self, rect, width):
        self.frames += 1
        shade = (self.frames * 40) % 255
        return Image.new("RGB", (320, 180), (shade, 80, 120))

    def held(self):
        return sorted(self.device.down)

    def release_all(self):
        for n in list(self.device.down):
            self.device.log.append(("release", n))
        self.device.down.clear()

    def prepare(self, cb):
        self.prepared, self.on_activity = True, cb

    def ignore_user(self, s):
        pass

    def finish(self):
        self.finished = True


def _cfg(tmp_path):
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg.game.motion_gap = 0.05
    return cfg


async def _bus():
    bus = EventBus()
    bus.bind_loop(asyncio.get_running_loop())
    events = []
    bus.subscribe(events.append)
    return bus, events


async def _wait_done(pilot, timeout=5):
    for _ in range(int(timeout / 0.05)):
        if not pilot.active:
            return
        await asyncio.sleep(0.05)
    raise AssertionError("pilot bitmedi")


@pytest.mark.asyncio
async def test_pilot_plays_holds_and_finishes(tmp_path):
    bus, events = await _bus()
    seen = []
    decisions = [
        {"observe": "karakter yolda", "thought": "ileri koş ve zıpla", "hold": ["w"],
         "actions": [{"key": "space", "at": 0.02}], "notes": "W ileri, boşluk zıplar",
         "status": "playing"},
        {"observe": "bayrak", "thought": "bitti", "hold": [], "actions": [], "status": "done"},
    ]

    async def llm(messages):
        seen.append(messages)
        return json.dumps(decisions[len(seen) - 1])

    env = FakeEnv()
    notes = tmp_path / "notes.json"
    pilot = GamePilot(bus, _cfg(tmp_path), llm=llm, env=env, notes_path=notes)
    msg = await pilot.start("bölümü bitir", controls="WASD")
    assert "başladı" in msg and pilot.active
    await _wait_done(pilot)
    log = env.device.log
    assert log[0] == ("focus",)
    w_down = log.index(("key", "w", True))
    assert ("key", "space", True) in log[w_down:]
    assert ("key", "w", False) in log[w_down:]            # ikinci kararda hold boş → bırakıldı
    assert env.device.down == set() and env.prepared and env.finished
    # Model hedefi, kontrolleri ve 2 kareyi (hareket) aldı
    sys_msg, user_msg = seen[0]
    assert "WASD" in sys_msg.content and "HEDEF: bölümü bitir" in user_msg.content
    assert len(user_msg.images) == 2 and user_msg.images[0].mime == "image/jpeg"
    # İkinci adımda önceki hamle ve notlar bağlamda
    assert "ileri koş" in seen[1][1].content and "W ileri" in seen[1][1].content
    assert json.loads(notes.read_text(encoding="utf-8"))["superoyun"] == "W ileri, boşluk zıplar"
    types = [e["type"] for e in events]
    assert "game_step" in types and types.count("game_state") >= 2
    final = [e for e in events if e["type"] == "assistant_message"][-1]
    assert "hedef tamamlandı" in final["text"]
    assert pilot.status()["active"] is False and pilot.end_reason == "hedef tamamlandı"


@pytest.mark.asyncio
async def test_pilot_pauses_when_unfocused_and_on_user_input(tmp_path):
    bus, events = await _bus()
    calls = []

    async def llm(messages):
        calls.append(1)
        await asyncio.sleep(0.05)
        return '{"hold":["d"],"actions":[{"key":"d","hold":0.2}],"status":"playing"}'

    env = FakeEnv(foreground=False)
    pilot = GamePilot(bus, _cfg(tmp_path), llm=llm, env=env)
    await pilot.start("oyna")
    await asyncio.sleep(0.4)
    st = pilot.status()
    assert st["paused"] and "önde değil" in st["pause_reason"] and calls == []
    # Devam → odaklanır; kullanıcı klavyeye dokununca duraklar ve tuşlar bırakılır
    env.foreground = True
    assert "devam" in pilot.pause(False).lower()
    for _ in range(40):
        if calls:
            break
        await asyncio.sleep(0.05)
    assert calls
    env.on_activity("keyboard")
    await asyncio.sleep(0.3)
    assert pilot.paused and "klavye" in pilot.pause_reason
    assert "d" not in env.device.down
    assert "durdu" in await pilot.stop()
    assert not pilot.active and env.device.down == set()


@pytest.mark.asyncio
async def test_pilot_stops_after_repeated_llm_errors(tmp_path):
    bus, events = await _bus()

    async def llm(messages):
        raise RuntimeError("kota doldu")

    pilot = GamePilot(bus, _cfg(tmp_path), llm=llm, env=FakeEnv())
    await pilot.start("oyna")
    await _wait_done(pilot, 10)
    assert "yanıt vermiyor" in pilot.end_reason
    assert sum(1 for e in events if e["type"] == "game_step" and e.get("error")) == 3


@pytest.mark.asyncio
async def test_pilot_need_user_pauses_and_unsupported_platform(tmp_path):
    bus, _ = await _bus()

    async def llm(messages):
        return '{"status":"need_user","say":"Satın alma ekranı açıldı"}'

    pilot = GamePilot(bus, _cfg(tmp_path), llm=llm, env=FakeEnv())
    await pilot.start("oyna")
    for _ in range(60):
        if pilot.paused:
            break
        await asyncio.sleep(0.05)
    assert pilot.paused and "Satın alma" in pilot.pause_reason
    assert "hint" not in pilot.hint("mağazayı kapat")
    assert pilot.hints == ["mağazayı kapat"]
    await pilot.stop()
    none_env = GamePilot(bus, _cfg(tmp_path), llm=llm, env=None)
    assert (await none_env.start("oyna")).startswith("HATA")


@pytest.mark.asyncio
async def test_agent_stop_word_stops_game(tmp_path):
    from jarvis.agent.core import Agent
    from jarvis.agent.memory import Memory
    from jarvis.llm.router import LLMRouter
    from jarvis.tools.registry import Registry
    bus, _ = await _bus()

    async def llm(messages):
        await asyncio.sleep(0.05)
        return '{"hold":[],"actions":[{"wait":0.1}],"status":"playing"}'

    cfg = _cfg(tmp_path)
    agent = Agent(cfg, LLMRouter([]), Registry(), Memory(tmp_path / "m.db"), bus)
    agent.game = GamePilot(bus, cfg, llm=llm, env=FakeEnv())
    await agent.game.start("oyna")
    reply = await agent.handle("dur")
    assert reply == "Oyunu durdurdum, efendim."
    await _wait_done(agent.game)
    assert agent.game.end_reason == "kullanıcı durdurdu"


def test_game_category_classification():
    from jarvis.agent.core import classify
    assert "game" in classify("Minecraft'ta bana ev yap, oyunu sen oyna")[1]
    assert "game" in classify("satranç oyna")[1]
    assert "game" not in classify("şarkıyı oynat")[1]
