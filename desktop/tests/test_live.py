"""Canlı Mod protokol testi: sahte Gemini Live sunucusuyla kurulum, araç çağrısı,
döküm olayları, oturum devam ettirme (goAway) ve model yedeğine geçiş."""

import asyncio
import base64
import json

import pytest
import websockets

from gemini_rules import live_reason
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
    # "böyle bir model yok" denince aynı modelle boşuna denenmez: hemen yedeğe geçilir
    assert models_tried == ["models/olmayan-model", "models/yedek-model"]


async def test_live_answers_without_thinking_delay(tmp_path, monkeypatch):
    """Canlı Mod yavaşlığı: ses modeli yanıttan önce düşünmesin. Model bu ayarı reddederse
    sade kuruluma düşmeden (yazı dökümü kaybolmadan) ayarsız tam kurulumla bağlanır ve öğrenilir."""
    from jarvis.live import session as live
    live.NO_THINK_LIVE.clear()
    setups = []
    ok = asyncio.Event()

    async def handler(ws):
        setup = json.loads(await ws.recv())["setup"]
        setups.append(setup)
        if "thinkingConfig" in setup["generationConfig"] and setup["model"].endswith("eski-model"):
            await ws.close(1007, "Invalid JSON payload: unknown field thinkingConfig")
            return
        await ws.send(json.dumps({"setupComplete": {}}))
        ok.set()
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        core, events = make_core(tmp_path, monkeypatch, port, ["eski-model"])
        await core.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        await core.live.stop()
        assert [s["generationConfig"].get("thinkingConfig") for s in setups] == [{"thinkingBudget": 0}, None]
        assert "inputAudioTranscription" in setups[1], "sade kuruluma düşüp döküm kaybolmamalı"
        assert "eski-model" in live.NO_THINK_LIVE
        setups.clear(); ok.clear()
        core2, _ = make_core(tmp_path / "b", monkeypatch, port, ["yeni-model"])
        await core2.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        await core2.live.stop()
        assert setups[0]["generationConfig"]["thinkingConfig"] == {"thinkingBudget": 0}


def fresh(monkeypatch):
    """Öğrenilen retler testten teste taşınmasın."""
    from jarvis.live import session as live
    from jarvis.llm import gemini
    monkeypatch.setattr(gemini, "REFUSED", {})
    monkeypatch.setattr(live, "NO_THINK_LIVE", set())
    monkeypatch.setattr(live.asyncio, "sleep", _nap)
    return gemini


_sleep = asyncio.sleep


async def _nap(t, *a):
    await _sleep(min(t, 0.02))


def google(setups, ok, extra=lambda setup: ""):
    """Gerçek Google kadar katı sahte sunucu: araç kurallarına uymayan kurulumu aynı biçimde reddeder."""
    async def handler(ws):
        setup = json.loads(await ws.recv())["setup"]
        setups.append(setup)
        why = extra(setup) or live_reason(setup)
        if why:
            await ws.close(1007, why)
            return
        await ws.send(json.dumps({"setupComplete": {}}))
        ok.set()
        await ws.wait_closed()
    return handler


def decls(setup):
    return [d for t in setup.get("tools") or [] for d in t["functionDeclarations"]]


async def test_live_setup_passes_google_rules_first_time(tmp_path, monkeypatch):
    """v1.9.0'da bir aracın boş seçeneği (enum[0]: cannot be empty) yüzünden Canlı Mod hiç açılmıyordu."""
    fresh(monkeypatch)
    setups, ok = [], asyncio.Event()
    async with websockets.serve(google(setups, ok), "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1], ["m"])
        await core.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        await core.live.stop()
    assert len(setups) == 1 and len(decls(setups[0])) > 60
    where = next(d for d in decls(setups[0]) if d["name"] == "jarvis_settings")["parameters"]["properties"]["where"]
    assert where["enum"] == ["pc", "phone"]
    assert not [e for e in events if e["type"] == "error"]


async def test_live_survives_a_tool_google_dislikes(tmp_path, monkeypatch):
    """Bilinmeyen bir kural bir aracı reddettirirse o araç sadeleşir, yine olmazsa çıkar; gerisi çalışır."""
    gemini = fresh(monkeypatch)
    setups, ok = [], asyncio.Event()

    def picky(setup):
        for i, d in enumerate(decls(setup)):
            if d["name"] == "current_time" or (d["name"] == "delegate_task" and "enum" in json.dumps(d)):
                return f"* BidiGenerateContentRequest.setup.tools[0].function_declarations[{i}].parameters: yeni bir kural"
        return ""

    async with websockets.serve(google(setups, ok, picky), "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1], ["m"])
        await core.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        await core.live.stop()
        assert len(setups) == 3 and gemini.REFUSED == {"current_time": 2}
        names = {d["name"] for d in decls(setups[-1])}
        assert "current_time" not in names and {"delegate_task", "end_live", "show_plan"} <= names
        assert "thinkingConfig" in setups[-1]["generationConfig"], "araç yüzünden hızlı yanıt ayarı kaybolmasın"
        from jarvis.live import session as live
        assert not live.NO_THINK_LIVE
        assert not [e for e in events if e["type"] == "error"]


async def test_live_talks_even_without_tools(tmp_path, monkeypatch):
    """Hiçbir araç tarifi kabul edilmezse bile konuşma açılır ve kullanıcıya söylenir."""
    fresh(monkeypatch)
    setups, ok = [], asyncio.Event()
    async with websockets.serve(google(setups, ok, lambda s: "Function calling is not supported" if decls(s) else ""),
                                "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1], ["m", "n"])
        await core.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        await core.live.stop()
    assert "tools" not in setups[-1] and setups[-1]["model"] == "models/m" and len(setups) <= 3
    assert any(e["type"] == "llm_notice" and "araç" in e["text"] for e in events)


@pytest.mark.parametrize("reason,tries,says", [
    ("API key not valid. Please pass a valid API key.", 1, "anahtarı kabul edilmedi"),
    ("User location is not supported for the API use.", 1, "bölgede"),
    ("You exceeded your current quota, please check your plan and billing details.", 2, "kotanız"),
    ("models/m is not found for API version v1beta, or is not supported for bidiGenerateContent.", 2, "“m” modeli"),
    ("The service is currently unavailable.", 5, "yoğun"),
])
async def test_live_failure_is_told_once_and_page_learns_it_closed(tmp_path, monkeypatch, reason, tries, says):
    fresh(monkeypatch)
    setups = []
    async with websockets.serve(google(setups, asyncio.Event(), lambda s: reason), "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1], ["m", "n"])
        await core.live.start()
        await asyncio.wait_for(core.live._task, 10)
    assert len(setups) == tries, "sebep belliyken boşuna denenmez"
    errors = [e["message"] for e in events if e["type"] == "error"]
    assert len(errors) == 1 and errors[0].startswith("Canlı Mod açılamadı: ") and says in errors[0]
    states = [(e["active"], e["state"]) for e in events if e["type"] == "live_state"]
    assert states[0] == (True, "connecting") and states[-1] == (False, "off"), "CANLI düğmesi açık kalıyordu"
    assert "listening" not in [s for _, s in states]


async def test_live_replaces_a_voice_google_removed(tmp_path, monkeypatch):
    fresh(monkeypatch)
    setups, ok = [], asyncio.Event()
    voice = lambda s: s["generationConfig"]["speechConfig"]["voiceConfig"]["prebuiltVoiceConfig"]["voiceName"]  # noqa: E731
    async with websockets.serve(google(setups, ok, lambda s: "Requested voice api_name 'Eski' is not available"
                                       if voice(s) == "Eski" else ""), "127.0.0.1", 0) as server:
        core, _ = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1], ["m"])
        core.cfg.live.voice = "Eski"
        await core.live.start()
        await asyncio.wait_for(ok.wait(), 10)
        await core.live.stop()
    assert [voice(s) for s in setups] == ["Eski", "Charon"]


def test_live_refusal_reasons():
    import pathlib

    from jarvis.live.refusal import refusal_kind, refusal_text
    cases = json.loads((pathlib.Path(__file__).parent / "fixtures/live_refusals.json").read_text(encoding="utf-8"))
    assert {c["reason"]: refusal_kind(c["reason"]) for c in cases} == {c["reason"]: c["kind"] for c in cases}
    assert "model adını" in refusal_text(cases[2]["reason"], "x") and "model adını" not in refusal_text(cases[0]["reason"], "x")
    assert "cannot be empty" in refusal_text(cases[0]["reason"])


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


async def test_camera_frames_and_spontaneous_comment(tmp_path, monkeypatch):
    """PC Canlı Mod kamerası: kamera karesi gönderilir, ekran gönderimi o sırada durur; sahne
    değişince ve kullanıcı sessizken (en çok 25 sn'de bir) kendiliğinden yorum notu gider."""
    import time as _t

    from jarvis.live import session as live
    core, events = make_core(tmp_path, monkeypatch, 1)
    s = core.live
    sent = []

    async def send(obj):
        sent.append(obj)
    s._send = send
    assert await s.camera_frame(b"\xff\xd8cam") is False          # oturum yokken bir şey gitmez
    s._ws, s.state, s.speaker = object(), "listening", FakeSpeaker()
    s._session_at = _t.time() - 30
    assert await s.camera_frame(b"\xff\xd8cam", comment=True)
    assert sent[0]["realtimeInput"]["video"]["mimeType"] == "image/jpeg"
    assert sent[1]["realtimeInput"]["text"] == live.CAM_NUDGE and s.status()["camera"]
    sent.clear()
    await s.camera_frame(b"\xff\xd8cam", comment=True)             # 25 sn dolmadı → yorum yok
    assert len(sent) == 1
    s._cam_comment_at -= 30
    s._user_at = _t.time()                                         # kullanıcı az önce konuştu → yorum yok
    await s.camera_frame(b"\xff\xd8cam", comment=True)
    assert all("text" not in m["realtimeInput"] for m in sent)
    s._user_at -= 10
    s.state = "speaking"                                           # Jarvis konuşurken → yorum yok
    await s.camera_frame(b"\xff\xd8cam", comment=True)
    assert all("text" not in m["realtimeInput"] for m in sent)
    # kamera açıkken ekran döngüsü kare göndermez
    sent.clear()
    s._frame_now.set()
    task = asyncio.create_task(s._screen_loop())
    await asyncio.sleep(0.2)
    task.cancel()
    assert not sent
    s._cam_until = 0
    s._frame_now.set()
    task = asyncio.create_task(s._screen_loop())
    await asyncio.sleep(0.2)
    task.cancel()
    assert sent and sent[0]["realtimeInput"]["video"]["data"]


def test_live_frame_over_websocket(tmp_path, monkeypatch):
    """Arayüzün web kamerası WS 'live_frame' ile Canlı Mod'a ulaşır (yalnızca JPEG)."""
    from fastapi.testclient import TestClient

    from jarvis.server.api import create_app
    core, _ = make_core(tmp_path, monkeypatch, 1)
    got = []

    async def camera_frame(jpeg, comment=False, force=False):
        got.append((jpeg[:2], comment))
        return True
    core.live.camera_frame = camera_frame
    with TestClient(create_app(core), base_url="http://127.0.0.1:8765") as client:
        with client.websocket_connect("/ws", headers={"host": "127.0.0.1:8765"}) as ws:
            ws.receive_json()
            ws.send_text(json.dumps({"type": "live_frame", "data": base64.b64encode(b"\xff\xd8x").decode(), "comment": True}))
            ws.send_text(json.dumps({"type": "live_frame", "data": base64.b64encode(b"GIF89a").decode()}))
            ws.send_text(json.dumps({"type": "chat", "text": "", "source": "ui"}))
            for _ in range(5):
                if got:
                    break
                __import__("time").sleep(0.05)
    assert got == [(b"\xff\xd8", True)]


async def test_live_is_linked_to_chat_and_memory(tmp_path, monkeypatch):
    """Canlı Mod yazılı sohbetin devamıdır: önceki konuşma istemde, yazılan mesaj da sohbete kaydedilir."""
    got, done = {}, asyncio.Event()

    async def handler(ws):
        got["setup"] = json.loads(await ws.recv())["setup"]
        await ws.send(json.dumps({"setupComplete": {}}))
        msg = await _recv_until(ws, lambda m: "text" in (m.get("realtimeInput") or {}), limit=200)
        got["text"] = msg["realtimeInput"]["text"]
        done.set()
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        core, events = make_core(tmp_path, monkeypatch, port)
        core.memory.add_message("default", "user", "Garaj kapısı için alarm modülü kuralım")
        core.memory.add_message("default", "assistant", "Kurdum: kapı açılınca bildirim gelecek.")
        await core.live.start()
        for _ in range(100):
            if core.live._ws is not None:
                break
            await asyncio.sleep(0.05)
        await core.live.send_text("alarmı gece de açık bırak")
        await asyncio.wait_for(done.wait(), 5)
        await core.live.stop()

    sys_text = got["setup"]["systemInstruction"]["parts"][0]["text"]
    assert "alarm modülü" in sys_text and "Kurdum: kapı açılınca" in sys_text
    assert got["text"] == "alarmı gece de açık bırak"
    assert core.memory.history("default", 3)[-1] == ("user", "alarmı gece de açık bırak")


async def test_live_stop_keeps_half_finished_turn(tmp_path, monkeypatch):
    """Canlı Mod yanıt ortasında kapatılırsa söz ve yarım yanıt yine sohbete/hafızaya yazılır."""
    sent = asyncio.Event()

    async def handler(ws):
        await ws.recv()
        await ws.send(json.dumps({"setupComplete": {}}))
        await ws.send(json.dumps({"serverContent": {"inputTranscription": {"text": "garaj alarmını kur"}}}))
        await ws.send(json.dumps({"serverContent": {"outputTranscription": {"text": "Kuruyorum, efendim; sensör"}}}))
        sent.set()
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        core, events = make_core(tmp_path, monkeypatch, port)
        await core.live.start()
        await asyncio.wait_for(sent.wait(), 5)
        await asyncio.sleep(0.3)
        await core.live.stop()

    hist = core.memory.history("default", 5)
    assert ("user", "garaj alarmını kur") in hist
    assert any(r == "assistant" and t.startswith("Kuruyorum, efendim; sensör") for r, t in hist)


def test_live_strips_leaked_control_tokens():
    from jarvis.live.session import strip_ctrl
    assert strip_ctrl("<ctrl46><ctrl46>") == ""
    assert strip_ctrl("Hazırlıyorum<ctrl46>, efendim.") == "Hazırlıyorum, efendim."
    assert strip_ctrl(None) == ""


async def test_blank_ctrl_only_reply_is_retried_once(tmp_path, monkeypatch):
    """Ekran görüntüsü: "bana yastık yap üç boyutlu model oluştur" → yanıt yalnızca <ctrl46>…, ses yok.
    Boş balon çıkmamalı ve model bir kez (kullanıcı sözü başına) yeniden denetilmeli."""
    from jarvis.live import session as live
    core, events = make_core(tmp_path, monkeypatch, 1)
    s = core.live
    s.speaker = FakeSpeaker()
    sent = []

    async def send(obj):
        sent.append(obj)
    s._send = send
    await s._on_content({"inputTranscription": {"text": "bana yastık yap üç boyutlu model oluştur"}})
    await s._on_content({"outputTranscription": {"text": "<ctrl46><ctrl46><ctrl46>"}})
    await s._on_content({"turnComplete": True})
    assert not [e for e in events if e["type"] == "assistant_message"], "boş/çöp balon çıktı"
    assert [m["realtimeInput"]["text"] for m in sent] == [live.BLANK_RETRY]
    await s._on_content({"outputTranscription": {"text": "<ctrl46>"}})   # yine boş: ikinci kez sorulmaz
    await s._on_content({"turnComplete": True})
    assert len(sent) == 1
    # yeni kullanıcı sözü → yeniden deneme hakkı yenilenir; gerçek yanıtta deneme yok
    sent.clear()
    await s._on_content({"inputTranscription": {"text": "Saat kaç?"}})
    await s._on_content({"outputTranscription": {"text": "Saat on, efendim.<ctrl46>"}})
    await s._on_content({"turnComplete": True})
    assert not sent
    assert [e["text"] for e in events if e["type"] == "assistant_message"] == ["Saat on, efendim."]


async def test_own_voice_cutting_jarvis_off_is_echo_and_reply_resumes(tmp_path, monkeypatch):
    """Ekran görüntüsündeki hata: Jarvis "Efendim, stabilite ve…" derken kendi sesi sözünü kesti ve
    yazısı ("Efendim stabilite") kesintiden sonra geldi. Bu söz kullanıcı mesajı olmamalı, ekrandaki
    yarım balon kalkmalı, cevaba verilen yanıt susturulmalı ve Jarvis kesilen cevabını tamamlamalı."""
    import time as _t

    from jarvis.live import session as live
    core, events = make_core(tmp_path, monkeypatch, 1)
    s = core.live
    s.speaker = FakeSpeaker()
    sent = []

    async def send(obj):
        sent.append(obj)
    s._send = send
    core.cfg.live.audio_mode = "speaker"
    pcm = base64.b64encode(b"\x01\x00" * 2400).decode()
    audio = {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": pcm}}]}}
    await s._on_content({"inputTranscription": {"text": "Hatayı çözdün mü?"}})
    await s._on_content(audio)
    await s._on_content({"outputTranscription": {"text": "Efendim, stabilite ve optimizasyon çalışmaları"}})
    s.speaker.playing = True
    await s._on_content({"interrupted": True})              # yankı sunucunun konuşma algılayıcısını tetikledi
    s.speaker.playing = False
    s._gate.last_play = _t.time() - 5                        # yankı kuyruğu çoktan bitti…
    await s._on_content({"inputTranscription": {"text": "Efendim stabilite"}})   # …yazı geç geldi
    s.speaker.audio.clear()
    await s._on_content(audio)                               # kendi sözüne verdiği yanıt
    assert not s.speaker.audio, "yankıya verilen yanıt seslendirildi"
    await s._on_content({"turnComplete": True})
    users = [e["text"] for e in events if e["type"] == "user_message"]
    assert users == ["Hatayı çözdün mü?"]
    assert [e["text"] for e in events if e["type"] == "live_drop"] == ["Efendim stabilite"]
    assert sent and sent[-1]["realtimeInput"]["text"] == live.RESUME_CUT
    assert ("user", "Efendim stabilite") not in core.memory.history("default", 10)
    # kesintiden çok sonra (sessizlikte) söylenen kısa söz yankı sayılmaz
    sent.clear()
    s._cut_at = _t.time() - 30
    await s._on_content({"inputTranscription": {"text": "optimizasyon"}})
    await s._on_content(audio)
    assert s.speaker.audio and "optimizasyon" in [e["text"] for e in events if e["type"] == "user_message"]
    assert not sent


async def test_user_sent_image_reaches_live_and_note_stays_hidden(tmp_path, monkeypatch):
    """Canlı Mod açıkken gönderilen resim kayboluyordu: artık kare olarak gider (kamera seyreltmesine
    takılmaz) ve "bu kare kullanıcının resmi" notu yalnızca modele gider, sohbete/hafızaya girmez."""
    import time as _t
    core, events = make_core(tmp_path, monkeypatch, 1)
    s = core.live
    s._ws = object()
    sent, frames = [], []

    async def send(obj):
        sent.append(obj)

    async def send_frame(jpeg, mime="image/jpeg"):
        frames.append(jpeg)
    s._send, s._send_frame = send, send_frame
    jpeg = b"\xff\xd8resim"
    s._cam_sent_at = _t.time()            # kamera az önce kare yolladı: normal kare seyreltilir…
    assert await s.camera_frame(jpeg) and frames == []
    assert await s.camera_frame(jpeg, force=True) and frames == [jpeg]   # …kullanıcının resmi değil
    await s.send_text("Bu görsele bak.", "[sistem notu] Kullanıcı bir resim gönderdi.")
    assert sent[-1]["realtimeInput"]["text"] == "[sistem notu] Kullanıcı bir resim gönderdi. Bu görsele bak."
    assert [e["text"] for e in events if e["type"] == "user_message"] == ["Bu görsele bak."]
    assert core.memory.history("default", 2)[-1] == ("user", "Bu görsele bak.")


def test_pdf_attachment_kept_for_gemini_and_explained_to_other_providers():
    from jarvis.llm.openai_compat import OpenAICompatProvider
    from jarvis.llm.types import ImagePart
    from jarvis.server.api import _decode_images
    imgs = _decode_images(["data:application/pdf;base64,JVBERi0=", "data:image/png;base64,iVBO"])
    assert [i.mime for i in imgs] == ["application/pdf", "image/png"]
    assert imgs[0].data == b"%PDF-"
    msg = OpenAICompatProvider._user_content("özetle", [ImagePart(b"%PDF-", "application/pdf"),
                                                        ImagePart(b"\x89PNG", "image/png")])
    kinds = [p["type"] for p in msg["content"]]
    assert kinds == ["text", "text", "image_url"]
    assert "PDF" in msg["content"][1]["text"]


async def _wait(cond, timeout=6.0):
    for _ in range(int(timeout / 0.02)):
        if cond():
            return True
        await asyncio.sleep(0.02)
    return False


async def test_hey_jarvis_opens_live_with_the_first_sentence_and_closes_when_quiet(tmp_path, monkeypatch):
    """Eller serbest: "Hey Jarvis" sonrası ilk söz Canlı Mod'a verilir; uzun sessizlikte kapanıp notunu yazar."""
    got = {}

    async def handler(ws):
        await ws.recv()
        await ws.send(json.dumps({"setupComplete": {}}))
        msg = await _recv_until(ws, lambda m: "text" in (m.get("realtimeInput") or {}), limit=200)
        got["text"] = msg["realtimeInput"]["text"]
        await ws.wait_closed()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1])
        core.loop = asyncio.get_running_loop()
        assert not core.hands_free_ready()                 # ayar kapalı: "Hey Jarvis" tek komut dinler
        core.cfg.live.wake_opens, core.cfg.live.idle_minutes = True, 0.02     # 1,2 sn sessizlik
        assert core.hands_free_ready()
        core.hands_free("bugün ne yapacağız")
        assert await _wait(lambda: "text" in got)
        assert got["text"] == "bugün ne yapacağız" and core.live.active and not core.hands_free_ready()
        assert await _wait(lambda: not core.live.active, 10)
        last = [e for e in events if e["type"] == "live_state"][-1]
        assert last["state"] == "off" and "Hey Jarvis" in last["note"]


async def test_first_sentence_is_not_lost_when_live_cannot_connect(tmp_path, monkeypatch):
    core, _ = make_core(tmp_path, monkeypatch, 9)          # bu kapıda sunucu yok
    sent = []
    monkeypatch.setattr(core, "submit", lambda text, source="": sent.append((text, source)))
    await core.live.start(first="ışıkları kapat")
    await core.live.stop()
    assert await _wait(lambda: sent) and sent == [("ışıkları kapat", "voice")]


async def test_spoken_confirmation_in_live(tmp_path, monkeypatch):
    """Canlı Mod'da onay: soru Jarvis'in sesiyle sorulur; "hayır" anında, "evet" sözün devamı beklenerek geçer."""
    from jarvis.live import session as live
    monkeypatch.setattr(live, "YES_SETTLE_S", 0.15)
    ready, say = asyncio.Event(), asyncio.Queue()

    async def handler(ws):
        await ws.recv()
        await ws.send(json.dumps({"setupComplete": {}}))
        ready.set()
        while (t := await say.get()) is not None:
            await ws.send(json.dumps({"serverContent": {"inputTranscription": {"text": t}}}))

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        core, events = make_core(tmp_path, monkeypatch, server.sockets[0].getsockname()[1])
        asked = []

        async def ask(q):
            asked.append(q)
        monkeypatch.setattr(core.live, "_ask", ask)
        await core.live.start()
        await asyncio.wait_for(ready.wait(), 5)

        async def confirm():
            t = asyncio.create_task(core.bus.request_confirm("delete_path: Onay gerekli.", '{"path": "eski.txt"}', timeout=6))
            assert await _wait(core.bus.pending_confirms)
            await asyncio.sleep(0.05)
            return t

        say.put_nowait("Evet, eski dosyayı sil")            # işi isteyen söz onay sayılmaz
        await asyncio.sleep(0.2)
        t = await confirm()
        assert asked == ["Onayınız gerekiyor: eski.txt silinecek. Devam edeyim mi?"]
        await asyncio.sleep(0.3)
        assert not t.done()
        say.put_nowait("yap")                               # "yap" + "ma": yarım söz onay olmaz
        await asyncio.sleep(0.05)
        say.put_nowait("ma")
        assert await asyncio.wait_for(t, 3) is False
        t = await confirm()
        say.put_nowait("evet")
        assert await asyncio.wait_for(t, 3) is True
        t = await confirm()
        say.put_nowait("bana bir panel yap")                # yeni istek: onay beklemeye devam eder
        await asyncio.sleep(0.4)
        assert not t.done()
        core.bus.resolve_confirm(None, False)
        await t
        say.put_nowait(None)
        await core.live.stop()
