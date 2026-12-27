"""Canlı Mod her şeyi kontrol eder: arka plan işleri, sohbetten bağımsız yan görev, sesle değişen ayarlar."""
import asyncio
import base64
import json
import os
import time
from pathlib import Path

import pytest
import websockets
from fastapi.testclient import TestClient

from jarvis.agent import jobs, options
from jarvis.agent.core import SIDE
from jarvis.agent.events import EventBus
from jarvis.llm.types import LLMResponse, ToolCall
from jarvis.tools.registry import Registry, ToolResult

from test_agent import make_agent
from test_live import _recv_until, _wait, make_core


@pytest.fixture(autouse=True)
def clean_registry():
    """Testlerin eklediği araçlar ortak kayıtta kalmasın."""
    from jarvis.tools import registry
    before = dict(registry.tools)
    yield
    if before:
        registry.tools.clear()
        registry.tools.update(before)
    else:
        for n in ("agir_is",):
            registry.tools.pop(n, None)


# ------------------------------------------------------------------ iş tahtası
async def test_quick_job_returns_result_and_slow_job_goes_to_background():
    bus, seen, told = EventBus(), [], []
    bus.bind_loop(asyncio.get_running_loop())
    bus.subscribe(seen.append)
    board = jobs.JobBoard(bus)

    async def deliver(job):
        told.append(job)
    board.deliver = deliver
    res, job = await board.run("kısa", asyncio.sleep(0, "tamam"), wait=1)
    assert res.text == "tamam" and not job.background and not told
    gate = asyncio.Event()

    async def work():
        jobs.progress("devre denetleniyor")
        await gate.wait()
        return ToolResult(text="bitti")
    res, job = await board.run("robot kol", work(), name="make_project", slow=True, wait=0.05)
    assert job.background and "Arka planda sürüyor" in res.text and "devre denetleniyor" in res.text
    assert "robot kol" in board.summary() and board.find("robot") == [job] and board.find(str(job.id)) == [job]
    gate.set()
    assert await _wait(lambda: told) and told[0] is job and job.state == "done"
    assert jobs.finished_text(job).startswith("[iş bitti]") and "bitti" in board.summary()
    assert await _wait(lambda: [e["state"] for e in seen if e["type"] == "job"][-1:] == ["done"])


async def test_cancelling_the_waiter_keeps_long_work_and_stops_quick_work():
    board, gate, log = jobs.JobBoard(EventBus()), asyncio.Event(), []

    async def work(tag):
        try:
            await gate.wait()
            log.append(tag + " bitti")
        except asyncio.CancelledError:
            log.append(tag + " durdu")
            raise
    a = asyncio.create_task(board.run("proje", work("uzun"), slow=True, wait=5))
    b = asyncio.create_task(board.run("tıkla", work("kısa"), wait=5))
    await asyncio.sleep(0.05)
    a.cancel(), b.cancel()
    await asyncio.gather(a, b, return_exceptions=True)
    await asyncio.sleep(0.02)
    assert log == ["kısa durdu"] and [j.title for j in board.running(background=True)] == ["proje"]
    gate.set()
    assert await _wait(lambda: "uzun bitti" in log)


async def test_waiting_for_confirmation_does_not_count_as_time():
    bus = EventBus()
    board = jobs.JobBoard(bus)

    async def work():
        return "onaylandı" if await bus.request_confirm("sil", "", timeout=5) else "hayır"
    t = asyncio.create_task(board.run("sil", work(), wait=0.2))
    await asyncio.sleep(0.5)
    assert not t.done()                        # soru yanıtlanmadan "arka planda" demez
    bus.resolve_confirm(None, True)
    res, job = await asyncio.wait_for(t, 2)
    assert res.text == "onaylandı" and not job.background


# ------------------------------------------------------------------ yan görev
async def test_live_task_runs_beside_a_busy_chat(tmp_path):
    """Sohbette iş sürerken Canlı Mod'un verdiği görev beklemeden yürür; sohbetin durumunu değiştirmez."""
    reg, gate = Registry(), asyncio.Event()

    @reg.tool("bekle", category="files")
    async def slow() -> str:
        await gate.wait()
        return "tamam"

    @reg.tool("yaz", category="files")
    def note(text: str) -> str:
        return "yazıldı: " + text
    script = [LLMResponse(text="", tool_calls=[ToolCall(name="slow", args={})]),
              LLMResponse(text="Yazıyorum", tool_calls=[ToolCall(name="note", args={"text": "liste"})]),
              LLMResponse(text="Liste hazır."), LLMResponse(text="Sohbet bitti.")]
    agent, prov, bus, _ = make_agent(tmp_path, script, reg)
    agent.jobs, events = jobs.JobBoard(bus), []
    bus.subscribe(events.append)
    chat = asyncio.create_task(agent.handle("uzun iş yap"))
    assert await _wait(lambda: any(e["type"] == "tool_start" for e in events))
    n = len(events)
    assert await asyncio.wait_for(agent.handle("listeyi yaz", session=SIDE, source="live"), 3) == "Liste hazır."
    side = events[n:]
    assert agent.busy and not [e for e in side if e["type"] in ("status", "text_delta")]
    assert "Bu iş" in prov.seen[1][0][0].content      # yan görev notu istemde
    gate.set()
    assert await asyncio.wait_for(chat, 3) == "Sohbet bitti."


async def test_stop_button_can_spare_background_jobs(tmp_path):
    agent, _, bus, _ = make_agent(tmp_path, [])
    agent.jobs = jobs.JobBoard(bus)
    _, job = await agent.jobs.run("proje", asyncio.sleep(30), slow=True, wait=0.01)
    assert not agent.cancel(side=False) and job.running
    assert agent.cancel()
    assert await _wait(lambda: job.state == "cancelled")


# ------------------------------------------------------------------ Canlı Mod
async def test_live_long_tool_does_not_freeze_the_talk(tmp_path, monkeypatch):
    """Uzun araç: model hemen yanıt alır, konuşma sürer, iş bitince sonuç söz arasında modele gider."""
    from jarvis.live import session as live
    monkeypatch.setattr(jobs, "SLOW_WAIT_S", 0.15)
    monkeypatch.setattr(live, "NOTE_QUIET_S", 0.05)
    got, gate, names = {}, asyncio.Event(), []

    async def handler(ws):
        setup = json.loads(await ws.recv())["setup"]
        names.extend(d["name"] for t in setup["tools"] for d in t.get("functionDeclarations", []))
        await ws.send(json.dumps({"setupComplete": {}}))
        await ws.send(json.dumps({"toolCall": {"functionCalls": [
            {"id": "a", "name": "agir_is", "args": {"title": "robot kol"}},
            {"id": "b", "name": "agir_is", "args": {"title": "hava istasyonu"}}]}}))
        m = await _recv_until(ws, lambda m: "toolResponse" in m, 200)
        got["first"] = [r["response"]["result"] for r in m["toolResponse"]["functionResponses"]]
        gate.set()
        notes = []
        while len(notes) < 2:
            m = await _recv_until(ws, lambda m: "text" in (m.get("realtimeInput") or {}), 400)
            notes.append(m["realtimeInput"]["text"])
        got["late"] = notes
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1])

        @core.registry.tool("ağır iş", category="arduino")
        async def agir_is(title: str) -> str:
            await gate.wait()
            return title + " hazır"
        core.bus.bind_loop(asyncio.get_running_loop())
        await core.live.start()
        assert await _wait(lambda: "late" in got, 9)
        await core.live.stop()
    assert all("Arka planda sürüyor" in t for t in got["first"])          # ikisi yan yana başladı
    assert sorted("robot kol hazır" in t for t in got["late"]) == [False, True]
    assert all(t.startswith("[iş bitti]") for t in got["late"])
    assert {"jarvis_settings", "live_control", "background_tasks", "delegate_task", "arduino_upload",
            "arduino_compile", "simulate_project", "run_command", "camera_snapshot", "upgrade_self",
            "pi_gpio", "voice_control", "os_control", "make_3d_model"} <= set(names)
    assert not {"load_tools", "design_3d", "run_code"} & set(names) and len(names) <= 128
    assert [e["state"] for e in events if e["type"] == "job"].count("done") == 2


async def test_unfinished_job_is_told_in_chat_after_live_closes(tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, "SLOW_WAIT_S", 0.05)
    gate, answered = asyncio.Event(), asyncio.Event()

    async def handler(ws):
        await ws.recv()
        await ws.send(json.dumps({"setupComplete": {}}))
        await ws.send(json.dumps({"toolCall": {"functionCalls": [{"id": "a", "name": "agir_is", "args": {}}]}}))
        await _recv_until(ws, lambda m: "toolResponse" in m, 200)
        answered.set()
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1])

        @core.registry.tool("ağır iş", category="arduino")
        async def agir_is() -> str:
            await gate.wait()
            return "proje hazır"
        await core.live.start()
        await asyncio.wait_for(answered.wait(), 5)
        await core.live.stop()
        gate.set()
        assert await _wait(lambda: any(e["type"] == "assistant_message" and "proje hazır" in e["text"] for e in events))
    assert "[Arka plan işi]" in core.memory.history("default")[-1][1]


async def test_mute_sends_silence_until_time_is_up(tmp_path, monkeypatch):
    from jarvis.live import session as live
    monkeypatch.setattr(live, "MUTE_GRACE_S", 0.0)
    core, _ = make_core(tmp_path, monkeypatch, 9)
    sent = []

    async def send(msg):
        sent.append(msg)
    s = core.live
    monkeypatch.setattr(s, "_send", send)
    s.mic, s._ws = type("M", (), {"queue": asyncio.Queue()})(), object()
    core.cfg.live.audio_mode, core.cfg.live.speech_gate = "headphones", False
    await s.mute(0.3)
    loop = asyncio.create_task(s._mic_loop())
    s.mic.queue.put_nowait(b"\x10\x20" * 800)
    heard = lambda i: set(base64.b64decode(sent[i]["realtimeInput"]["audio"]["data"]))
    assert await _wait(lambda: len(sent) == 1) and heard(0) == {0}
    await asyncio.sleep(0.35)
    s.mic.queue.put_nowait(b"\x10\x20" * 800)
    assert await _wait(lambda: len(sent) == 2) and heard(1) == {0x10, 0x20}
    loop.cancel()


# ------------------------------------------------------------------ ayarlar
@pytest.mark.parametrize("said,key", [
    ("wit", "wit"), ("mizah", "wit"), ("mizah dozu", "wit"), ("hitap", "address"), ("mikrofon hassasiyeti", "mic_sensitivity"),
    ("hassasiyet", "mic_sensitivity"), ("tema", "theme"), ("altyazı", "captions"), ("arayüz sesi", ""), ("ana beyin", "brain"),
    ("görüntü kalitesi", "quality"), ("ev konumu", "home_location"), ("arayüz sesleri", "ui_sounds"), ("saçma ayar", ""),
    ("varsayılan kart", "board"), ("ses çıkışı", "audio_output")])
def test_option_names_as_people_say_them(said, key):
    assert options.find(said) == key


@pytest.mark.parametrize("said", ["api anahtarı", "şifre", "uzaktan erişim", "güvenlik modu", "remote", "token"])
def test_locked_options_are_refused(said):
    with pytest.raises(options.OptionError):
        options.find(said)


@pytest.mark.parametrize("key,said,value", [
    ("wit", "çok", "çok"), ("wit", "AZ", "az"), ("mic_sensitivity", "yüksek", "high"), ("mic_sensitivity", "hassas", "high"),
    ("board", "esp32", "esp32:esp32:esp32"), ("board", "uno", "arduino:avr:uno"), ("captions", "kapalı", "never"),
    ("send_screen", "aç", True), ("send_screen", "Kapalı", False), ("idle_minutes", "2,5 dakika", 2.5), ("ui_volume", "%140", 100),
    ("live_provider", "chatgpt", "chatgpt"), ("brain", "claude", "claude"), ("theme", "klasik", "classic"),
    ("quality", "düşük", "low"), ("address", "", "efendim"), ("address", "patron", "patron")])
def test_option_values_as_people_say_them(key, said, value):
    assert options.parse(key, said) == value


async def test_settings_tool_changes_and_refuses(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch, 9)
    call = lambda **a: core.registry.call("jarvis_settings", a, core.agent._ctx("default", "ui"))
    r = await call(action="set", key="hitap", value="patron")
    assert r.ok and core.cfg.agent.address == "patron" and "patron" in r.text
    assert any(e["type"] == "profile_changed" for e in events)
    r = await call(action="get", key="hitap")
    assert "patron" in r.text
    r = await call(action="set", key="api anahtarı", value="x")
    assert not r.ok and "Ayarlar ekranından" in r.text
    r = await call(action="set", key="mizah", value="bayağı")
    assert not r.ok and "az, orta, çok" in r.text and core.cfg.agent.wit == "orta"
    r = await call(action="set", key="live_provider", value="chatgpt")
    assert not r.ok and core.cfg.live.provider == "gemini"        # giriş yapılmamış: ayar değişmez
    r = await call(action="set", key="theme", value="klasik")
    assert not r.ok and "penceresi" in r.text                     # ekranın ayarı, pencere kapalı
    r = await call(action="list")
    assert "Mizah dozu: orta" in r.text and "Hitap: “patron”" in r.text
    assert "patron" in (tmp_path / "config.yaml").read_text(encoding="utf-8")


async def test_turning_step_questions_off_needs_a_yes(tmp_path, monkeypatch):
    core, _ = make_core(tmp_path, monkeypatch, 9)
    core.cfg.agent.step_confirm = True
    t = asyncio.create_task(core.registry.call("jarvis_settings", {"action": "set", "key": "step_confirm", "value": "kapat"},
                                               core.agent._ctx("default", "ui")))
    assert await _wait(core.bus.pending_confirms)
    core.bus.resolve_confirm(None, False)
    await t
    assert core.cfg.agent.step_confirm is True


# ------------------------------------------------------------------ telefon → PC aracı
def test_phone_sees_every_pc_tool(tmp_path, monkeypatch):
    """Telefondaki Canlı Mod'a verilen PC araçları (Windows'takiler dahil); JS testi aynı listeyle toplam sayıyı
    denetler: Gemini bir istekte en çok 128 araç kabul ediyor."""
    from jarvis.tools.registry import ToolDef
    core, _ = make_core(tmp_path, monkeypatch, 9)
    monkeypatch.setattr(ToolDef, "available", lambda self: True)
    core.cfg.computer.browser_automation = True
    assert len(core.live.tool_specs()) <= 126 and "end_live" in {t.name for t in core.live.tool_specs()}
    names = sorted(t.name for t in core.live.tool_specs(remote=True))
    path = Path(__file__).parent / "fixtures" / "pc_tools.json"
    if os.environ.get("UPDATE_FIXTURES"):
        path.write_text(json.dumps(names, indent=0) + "\n", encoding="utf-8")
    assert json.loads(path.read_text(encoding="utf-8")) == names, "UPDATE_FIXTURES=1 pytest tests/test_jobs.py ile yenileyin"


def test_phone_tool_call_moves_to_background(tmp_path, monkeypatch):
    from jarvis.server.api import create_app
    monkeypatch.setattr(jobs, "SLOW_WAIT_S", 0.1)
    core, events = make_core(tmp_path, monkeypatch, 9)

    @core.registry.tool("ağır iş", category="arduino")
    async def agir_is() -> str:
        await asyncio.sleep(0.6)
        return "bitti"
    with TestClient(create_app(core), base_url="http://127.0.0.1:8765") as c:
        r = c.post("/api/tools/call", json={"name": "agir_is", "args": {}, "background": True}).json()
        assert r["ok"] and r["job"] and "Arka planda sürüyor" in r["text"]
        r = c.post("/api/tools/call", json={"name": "agir_is", "args": {}}).json()       # eski telefon sürümü: bekler
        assert r["text"] == "bitti" and not r["job"]
        for _ in range(60):
            if any(e["type"] == "assistant_message" and "bitti" in e["text"] for e in events):
                break
            time.sleep(0.05)
        else:
            raise AssertionError("sonuç sohbete yazılmadı")
