"""Canlı Mod protokol testi: sahte Gemini Live sunucusuyla kurulum, araç çağrısı,
döküm olayları, oturum devam ettirme (goAway) ve model yedeğine geçiş."""

import asyncio
import base64
import json

import pytest
import websockets

from jarvis.config import Config


class FakeSpeaker:
    def __init__(self):
        self.audio = bytearray()
        self.level = 0.0
        self.playing = False

    def start(self):
        pass

    def feed(self, pcm):
        self.audio.extend(pcm)

    def clear(self):
        self.audio.clear()

    def close(self):
        pass


class FakeMic:
    def __init__(self, device, loop):
        self.queue = asyncio.Queue()
        self.level = 0.0

    def start(self):
        for _ in range(3):
            self.queue.put_nowait(b"\x10\x00" * 1600)

    def close(self):
        pass


def make_core(tmp_path, monkeypatch, port, models=None):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    from jarvis.app import JarvisCore
    from jarvis.live import session as live
    monkeypatch.setattr(live, "WS_URL", f"ws://127.0.0.1:{port}/ws")
    monkeypatch.setattr(live, "Speaker", FakeSpeaker)
    monkeypatch.setattr(live, "Mic", FakeMic)
    monkeypatch.setattr(live.LiveSession, "_grab",
                        staticmethod(lambda screen, width, monitor: (b"\xff\xd8jpeg", "h")))
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    for p in cfg.llm.providers:
        if p.name == "gemini":
            p.api_key = "test-key"
    if models:
        cfg.live.model, cfg.live.fallback_models = models[0], models[1:]
    core = JarvisCore(cfg)
    events = []
    core.bus.subscribe(lambda ev: events.append(ev))
    return core, events


async def _recv_until(ws, pred, limit=50):
    for _ in range(limit):
        msg = json.loads(await asyncio.wait_for(ws.recv(), 5))
        if pred(msg):
            return msg
    raise AssertionError("beklenen mesaj gelmedi")


async def test_live_session_flow(tmp_path, monkeypatch):
    seen = {"setups": [], "tool_response": None, "audio": 0, "video": 0}
    second_connected = asyncio.Event()

    async def handler(ws):
        setup = json.loads(await ws.recv())["setup"]
        seen["setups"].append(setup)
        await ws.send(json.dumps({"setupComplete": {}}))
        if len(seen["setups"]) == 2:
            second_connected.set()
            await ws.wait_closed()
            return

        def media(m):
            ri = m.get("realtimeInput") or {}
            seen["audio"] += "audio" in ri
            seen["video"] += "video" in ri
            return seen["audio"] >= 1 and seen["video"] >= 1
        await _recv_until(ws, media)
        await ws.send(json.dumps({"serverContent": {"inputTranscription": {"text": "saat kaç"}}}))
        await ws.send(json.dumps({"toolCall": {"functionCalls": [
            {"id": "c1", "name": "current_time", "args": {}}]}}))
        msg = await _recv_until(ws, lambda m: "toolResponse" in m)
        seen["tool_response"] = msg["toolResponse"]
        pcm = base64.b64encode(b"\x01\x00" * 2400).decode()
        await ws.send(json.dumps({"serverContent": {
            "modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000",
                                                    "data": pcm}}]},
            "outputTranscription": {"text": "Saat on iki, efendim."}}}))
        await ws.send(json.dumps({"serverContent": {"turnComplete": True}}))
        await ws.send(json.dumps({"sessionResumptionUpdate": {"newHandle": "H1",
                                                              "resumable": True}}))
        await ws.send(json.dumps({"goAway": {"timeLeft": "1s"}}))
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        core, events = make_core(tmp_path, monkeypatch, port)
        await core.live.start()
        await asyncio.wait_for(second_connected.wait(), 10)
        await core.live.stop()

    first, second = seen["setups"]
    assert first["model"] == "models/gemini-live-1"
    assert first["generationConfig"]["responseModalities"] == ["AUDIO"]
    names = {d["name"] for d in first["tools"][0]["functionDeclarations"]}
    assert {"current_time", "delegate_task", "end_live", "show_plan"} <= names
    assert "load_tools" not in names
    assert first["contextWindowCompression"] == {"slidingWindow": {}}
    assert second["sessionResumption"] == {"handle": "H1"}  # kesintisiz devam
    fr = seen["tool_response"]["functionResponses"][0]
    assert fr["id"] == "c1" and fr["name"] == "current_time" and fr["response"]["result"]
    types = [e["type"] for e in events]
    assert "tool_start" in types and "tool_end" in types
    users = [e["text"] for e in events if e["type"] == "user_message"]
    bots = [e["text"] for e in events if e["type"] == "assistant_message"]
    assert "saat kaç" in users and "Saat on iki, efendim." in bots
    assert core.live.state == "off" and not core.live.active
    assert core.memory.history("default", 4)[-1] == ("assistant", "Saat on iki, efendim.")


async def test_live_model_fallback(tmp_path, monkeypatch):
    models_tried = []
    ok = asyncio.Event()

    async def handler(ws):
        setup = json.loads(await ws.recv())["setup"]
        models_tried.append(setup["model"])
        if setup["model"] != "models/yedek-model":
            await ws.close(1008, "model is not found for API version v1beta")
            return
        await ws.send(json.dumps({"setupComplete": {}}))
        ok.set()
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        core, events = make_core(tmp_path, monkeypatch, port, ["olmayan-model", "yedek-model"])
        await core.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        assert core.live.model == "yedek-model"
        await core.live.stop()
    # önce tam kurulum, sonra sade kurulum, sonra yedek model
    assert models_tried[:3] == ["models/olmayan-model", "models/olmayan-model",
                                "models/yedek-model"]


async def test_live_requires_gemini_key(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch, 9)
    for p in core.cfg.llm.providers:
        p.api_key = ""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    core.cfg._env_keys = {}
    st = await core.live.start()
    assert not st["active"]
    assert any(e["type"] == "error" and "Gemini" in e["message"] for e in events)


@pytest.mark.parametrize("text,on", [("canlı moda geç", True), ("Canlı modu aç", True),
                                     ("canlı modu kapat", False), ("normal moda dön", False)])
async def test_live_voice_commands(tmp_path, monkeypatch, text, on):
    core, events = make_core(tmp_path, monkeypatch, 9)
    calls = []

    async def switch(v):
        calls.append(v)
    core.agent.on_live = switch
    await core.agent.handle(text, source="voice")
    await asyncio.sleep(0)
    assert calls == [on]


async def test_mute_never_swallows_real_answer(tmp_path, monkeypatch):
    """Gürültüden uydurulan söze verilen yanıt susturulur; ama kullanıcı hemen konuşursa
    (yanıt kesilse de, kesilmese de) gerçek söze verilen yanıt MUTLAKA seslendirilir."""
    core, events = make_core(tmp_path, monkeypatch, 1)
    s = core.live
    s.speaker = FakeSpeaker()
    pcm = base64.b64encode(b"\x01\x00" * 2400).decode()
    audio = {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": pcm}}]}}
    for interrupted in (True, False):
        s.speaker.audio.clear()
        await s._on_content({"inputTranscription": {"text": "Altyazı M.K."}})
        await s._on_content(audio)
        assert s._mute_turn and not s.speaker.audio            # gürültüye cevap yok
        if interrupted:
            await s._on_content({"interrupted": True})
        await s._on_content({"inputTranscription": {"text": "saat kaç"}})
        await s._on_content(audio)
        assert s.speaker.audio, "gerçek soruya verilen yanıt susturuldu"
        await s._on_content({"turnComplete": True})
    users = [e["text"] for e in events if e["type"] == "user_message"]
    assert users.count("saat kaç") == 2 and "Altyazı M.K." not in users


def test_server_vad_not_dampened_when_speech_gate_on():
    from jarvis.live.session import vad_config
    assert "startOfSpeechSensitivity" not in vad_config(True, 700)
    assert vad_config(False, 700)["startOfSpeechSensitivity"] == "START_SENSITIVITY_LOW"


def test_old_speech_threshold_is_migrated(tmp_path):
    import yaml
    from jarvis.config import load_config
    p = tmp_path / "config.yaml"
    p.write_text(yaml.safe_dump({"live": {"min_speech": 520.0}}), encoding="utf-8")
    assert load_config(p).live.min_speech == 380.0


async def test_level_loop_reports_hearing(tmp_path, monkeypatch):
    """PC Canlı Mod: konuşma kapısı açıkken arayüze 'duyuyorum' bilgisi gider (çökmeden)."""
    core, events = make_core(tmp_path, monkeypatch, 1)
    s = core.live
    s.mic, s.speaker = FakeMic(None, None), FakeSpeaker()
    s.mic.level = 900.0
    s._gate.vad = True
    s._gate.open_until = __import__("time").time() + 5
    task = asyncio.create_task(s._level_loop())
    await asyncio.sleep(0.3)
    task.cancel()
    lv = [e for e in events if e["type"] == "live_level"]
    assert lv and lv[-1]["hear"] is True
