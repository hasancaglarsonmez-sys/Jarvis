"""ChatGPT Live (hesapla): Codex programının yerine geçen betikle açılış, araçlar, onay, yazı, telefon, yedek yol."""

import asyncio
import base64
import sys
from pathlib import Path

import pytest

from jarvis.config import Config, ProviderConfig
from jarvis.live import chatgpt_live as gl
from jarvis.live.chatgpt_live import GptLiveError, explain
from jarvis.tools.registry import ToolResult

FAKE = [sys.executable, str(Path(__file__).with_name("fake_codex.py"))]
SDP = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n"


class Voice:
    """core.voice yerine: Canlı Mod açıkken uyandırma dinlemesi durmalı, kapanınca sürmeli."""
    paused = None
    muted = False
    state, wake_ready = "idle", True

    class tts:
        @staticmethod
        def stop():
            pass

    def set_paused(self, v):
        self.paused = v


def make_core(tmp_path, monkeypatch, *, login="chatgpt", fail="", gemini=False):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    monkeypatch.setenv("FAKE_LOGIN", login)
    monkeypatch.setenv("OPENAI_API_KEY", "ortamdaki-anahtar")   # hesap kullanılmalı, faturalı anahtar değil
    monkeypatch.setenv("FAKE_FAIL", fail) if fail else monkeypatch.delenv("FAKE_FAIL", raising=False)
    from jarvis.app import JarvisCore
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    cfg.live.provider = "chatgpt"
    cfg.llm.providers = [p for p in cfg.llm.providers if p.type != "codex_cli"] + [
        ProviderConfig(name="chatgpt", type="codex_cli", options={"command": FAKE})]
    for p in cfg.llm.providers:
        if p.name == "gemini":
            p.api_key = "test-key" if gemini else ""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    core = JarvisCore(cfg)
    core.voice = Voice()
    events = []
    core.bus.subscribe(lambda ev: events.append(ev))
    return core, events


async def wait(pred, t=8.0):
    for _ in range(int(t / 0.02)):
        r = pred()
        if r:
            return r
        await asyncio.sleep(0.02)
    raise AssertionError("beklenen olmadı")


def of(events, type_, **match):
    return [e for e in events if e["type"] == type_ and all(e.get(k) == v for k, v in match.items())]


async def open_host(core, events, first=""):
    await core.live.start(first)
    ev = (await wait(lambda: of(events, "gpt_live", ev="open")))[-1]
    r = await core.gpt_live.offer(ev["sid"], SDP, "host")
    return ev["sid"], r


async def sent(core):
    return (await core.gpt_live.link.call("test/log"))["log"]


async def emit(core, *messages):
    await core.gpt_live.link.call("test/emit", {"messages": list(messages)})


def say(role, text, thread="T1", kind="delta"):
    return {"method": f"thread/realtime/transcript/{kind}",
            "params": {"threadId": thread, "role": role, ("delta" if kind == "delta" else "text"): text}}


def test_explain():
    assert explain("You have hit your usage limit").code == "limit"
    assert explain("401 Unauthorized").code == "login"
    assert explain("unknown variant `v3`, expected `v1`").code == "old"
    assert explain("realtime conversation requires API key auth").code == "plan"
    assert explain("workspace routing discovery failed").code == "net"
    assert explain("garip bir şey").code == "error" and "garip" in str(explain("garip bir şey"))


def test_account_and_login(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)

    async def go():
        a = await core.gpt_live.account()
        assert a["installed"] and a["logged_in"] and a["plan"] == "plus" and a["used"] == 37
        assert a["voice"] == "marin" and [v["id"] for v in a["voices"]] == ["marin", "cedar"]
        info = await core.gpt_live.link.call("test/log")
        assert info["keys"] == [] and info["argv"] == ["app-server", "--disable", "shell_tool", "--disable",
                                                      "unified_exec", "--disable", "apps"]
        assert (await core.gpt_live.login(device=True))["code"] == "ABCD-1234"
        assert (await core.gpt_live.login(device=False))["url"] == "https://example.com/login"
        await emit(core, {"method": "account/login/completed", "params": {"loginId": "L1", "success": True}})
        await wait(lambda: of(events, "gpt_live", ev="account", ok=True))
        await core.gpt_live.set_voice("cedar")
        assert [m["params"] for m in await sent(core) if m.get("method") == "account/voiceSettings/write"] == [
            {"voice": "cedar"}]
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_opens_even_if_account_info_is_unavailable(tmp_path, monkeypatch):
    """Hesap bilgisi (plan, kullanım) alınamadıysa bu "giriş yok" demek değildir: konuşma yine açılır."""
    monkeypatch.setenv("FAKE_ACCOUNT_FAIL", "workspace routing discovery failed")
    core, events = make_core(tmp_path, monkeypatch)

    async def go():
        a = await core.gpt_live.account()
        assert a["error"] == "net" and "ulaşılamıyor" in a["detail"] and not a["logged_in"]
        _, r = await open_host(core, events)
        assert r["sdp"] and not of(events, "error")
        await core.live.stop()
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_not_installed_or_not_logged_in(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch, login="none")

    async def go():
        a = await core.gpt_live.account()
        assert a["installed"] and not a["logged_in"] and core.gpt_live.available() is False
        await core.live.start("ışıkları kapat")
        err = (await wait(lambda: of(events, "error")))[0]
        assert "giriş" in err["message"] and not core.live.active and core.voice.paused is False
        await core.gpt_live.aclose()
    sent_ = []
    monkeypatch.setattr(core, "submit", lambda text, **kw: sent_.append(text))
    asyncio.run(go())
    assert sent_ == ["ışıkları kapat"]      # söylenen söz kaybolmaz, normal yoldan yapılır
    core.cfg.llm.providers[-1].options = {"command": ["/olmayan/codex"]}
    monkeypatch.setattr("jarvis.llm.cli_providers.shutil.which", lambda n: None)
    monkeypatch.setattr(gl.CodexProvider, "_candidates", lambda self: [])
    assert asyncio.run(core.gpt_live.account())["installed"] is False


def test_host_conversation(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)
    core.memory.add_message("default", "user", "Dün servo projesini konuşmuştuk")
    core.memory.add_message("default", "assistant", "Evet efendim.")
    core.memory.add_message("default", "assistant", "Jarvis değilim, ChatGPT'yim. Ama yardımcı olabilirim.")

    async def go():
        sid, r = await open_host(core, events)
        assert r["sdp"] == "v=0 yanit" and r["voice"] == "" and r["timbre"] == core.cfg.voice.timbre
        assert core.live.active and core.live.status()["provider"] == "chatgpt" and core.voice.paused is True
        with pytest.raises(GptLiveError):       # ikinci pencere aynı oturumu alamaz
            await core.gpt_live.offer(sid, SDP, "host")
        log = await sent(core)
        th = next(m["params"] for m in log if m.get("method") == "thread/start")
        # Codex kendi başına dosya/komut çalıştıramaz; kullanıcının öteki MCP sunucuları kapalı
        assert th["environments"] == [] and th["sandbox"] == "read-only" and th["approvalPolicy"] == "never"
        assert th["config"] == {"mcp_servers.kisisel.enabled": False}
        names = {t["name"] for t in th["dynamicTools"]}
        assert {t.name for t in core.registry.specs()} - gl.SKIP_TOOLS <= names and "end_live" in names
        assert "iş bölümüsün" in th["baseInstructions"] and "J.A.R.V.I.S." in th["baseInstructions"]
        rt = next(m["params"] for m in log if m.get("method") == "thread/realtime/start")
        assert rt["version"] == "v3" and rt["transport"] == {"type": "webrtc", "sdp": SDP}
        # kimlik en başta ve ilk sözlerde; geçmişteki "Jarvis değilim" örnek olmaz
        assert rt["prompt"].startswith("## Identity, tone, and role\nYou are Jarvis") and "{HITAP}" not in rt["prompt"]
        assert [i["role"] for i in rt["initialItems"][:2]] == ["user", "assistant"] and "Sen Jarvis'sin" in rt["initialItems"][0]["text"]
        assert rt["initialItems"][2:] == [{"role": "user", "text": "Dün servo projesini konuşmuştuk"},
                                          {"role": "assistant", "text": "Evet efendim."}]
        assert "TEK Jarvis'siniz" in rt["prompt"]

        # konuşma: yazıya dökümler ekrana, sözün tamamı hafızaya
        await emit(core, say("user", "Ekranı "), say("user", "parlat"), say("user", "Ekranı parlat.", kind="done"),
                   {"method": "turn/started", "params": {"threadId": "T1", "turn": {"id": "D1"}}})
        await wait(lambda: of(events, "user_message", text="Ekranı parlat."))
        await wait(lambda: core.gpt_live.session.state == "acting")

        async def bright(name, args, ctx):
            assert ctx.source == "live"
            return ToolResult(text=f"{name} {args['level']}", ok=True, images=[gl_image()])
        monkeypatch.setattr(core.registry, "call", bright)
        await emit(core, {"id": 77, "method": "item/tool/call", "params": {
            "threadId": "T1", "turnId": "D1", "callId": "c1", "namespace": None, "tool": "system_brightness",
            "arguments": {"level": 80}}})
        await wait(lambda: of(events, "tool_end", name="system_brightness", ok=True))
        for _ in range(100):
            ans = next((m for m in await sent(core) if m.get("id") == 77 and "result" in m), None)
            if ans:
                break
            await asyncio.sleep(0.02)
        items = ans["result"]["contentItems"]
        assert ans["result"]["success"] and items[0]["text"] == "system_brightness 80"
        assert items[1]["imageUrl"].startswith("data:image/png;base64,")

        await emit(core, {"method": "turn/completed", "params": {"threadId": "T1", "turn": {"id": "D1", "status": "completed"}}},
                   say("assistant", "Parlattım efendim."))
        await core.gpt_live.client({"sid": sid, "do": "sound", "on": True})
        assert core.live.status()["state"] == "speaking"
        await emit(core, say("assistant", "Parlattım efendim.", kind="done"))
        await wait(lambda: of(events, "assistant_message", text="Parlattım efendim."))
        await core.gpt_live.client({"sid": sid, "do": "sound", "on": False})
        assert core.live.status()["state"] == "listening"
        assert core.memory.history("default", 2) == [("user", "Ekranı parlat."), ("assistant", "Parlattım efendim.")]

        # yazılan söz: iş modeli yapar, yanıtı Jarvis'in sesiyle söylenir; gönderilen resim de gider
        await core.live.camera_frame(b"\xff\xd8resim", force=True)
        await core.live.send_text("Bu ne?", "[sistem notu] resim")
        await wait(lambda: of(events, "user_message", text="Bu ne?"))
        for _ in range(200):
            log = await sent(core)
            spoken = [m["params"]["text"] for m in log if m.get("method") == "thread/realtime/appendSpeech"]
            if spoken:
                break
            await asyncio.sleep(0.02)
        assert spoken == ["Yaptım efendim: [sistem notu] resim Bu ne?"]
        inp = next(m["params"]["input"] for m in log if m.get("method") == "turn/start")
        assert inp[0]["type"] == "image" and base64.b64decode(inp[0]["url"].split(",")[1]) == b"\xff\xd8resim"

        await core.live.stop()
        assert not core.live.active and core.voice.paused is False
        assert of(events, "gpt_live", ev="closed", sid=sid) and of(events, "live_state", active=False)
        await wait(lambda: core.gpt_live.link)
        await asyncio.sleep(0.1)
        assert "thread/realtime/stop" in [m.get("method") for m in await sent(core)]
        await core.gpt_live.aclose()
    asyncio.run(go())


def gl_image():
    from jarvis.llm.types import ImagePart
    return ImagePart(b"\x89PNG", "image/png")


def test_spoken_confirmation(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)
    monkeypatch.setattr(gl, "YES_SETTLE_S", 0.15)

    async def go():
        await open_host(core, events)

        async def ask_and(*words):
            task = asyncio.create_task(core.bus.request_confirm("delete_path: Bu işlem onay gerektiriyor.",
                                                                '{"path": "C:/x/eski.txt"}', 5))
            for _ in range(200):
                q = [m["params"]["text"] for m in await sent(core) if m.get("method") == "thread/realtime/appendSpeech"]
                if q and "eski.txt" in q[-1]:
                    break
                await asyncio.sleep(0.02)
            await emit(core, *[say("user", w) for w in words])
            return await task
        assert await ask_and("evet ", "sil") is True
        assert await ask_and("ya", "p", "ma") is False
        await core.gpt_live.aclose()
    asyncio.run(go())


async def spoken(core, n=1, method="thread/realtime/appendSpeech"):
    for _ in range(300):
        out = [m["params"]["text"] for m in await sent(core) if m.get("method") == method]
        if len(out) >= n:
            return out
        await asyncio.sleep(0.02)
    raise AssertionError("söylenmedi")


def test_it_never_stops_being_jarvis(tmp_path, monkeypatch):
    """"Jarvis değilim, ChatGPT'yim": söz duyulmaz, yazılmaz; doğrusu Jarvis olarak söylenir."""
    core, events = make_core(tmp_path, monkeypatch)
    said = lambda: [t for r, t in core.memory.history("default", 20) if r == "assistant"]

    async def go():
        sid, _ = await open_host(core, events)
        await emit(core, say("user", "Jarvis servo ne oldu", kind="done"),
                   say("assistant", "Jarvis değilim,"), say("assistant", " ChatGPT'yim. Ama projede"))
        await wait(lambda: of(events, "gpt_live", ev="hush", sid=sid, reply=True))
        assert of(events, "live_drop", role="assistant") and not of(events, "live_transcript", role="assistant")
        await emit(core, say("assistant", "Jarvis değilim, ChatGPT'yim. Ama projede yardımcı olabilirim.", kind="done"))
        await spoken(core, method="thread/realtime/appendText")
        await asyncio.sleep(0.1)
        assert not [m for m in await sent(core) if m.get("method") == "thread/realtime/appendSpeech"]   # yanlış sözün sesi sürüyor
        await core.gpt_live.client({"sid": sid, "do": "quiet"})
        assert await spoken(core) == ["Jarvis hizmetinizde, efendim. Projede yardımcı olabilirim."]
        assert not of(events, "assistant_message") and said() == []
        await emit(core, say("assistant", "Jarvis hizmetinizde, efendim. Projede yardımcı olabilirim.", kind="done"))
        await wait(lambda: of(events, "assistant_message", text="Jarvis hizmetinizde, efendim. Projede yardımcı olabilirim."))
        assert len(said()) == 1 and core.gpt_live.session.fixes == 0

        # ardındaki teknoloji açıkça sorulunca verilen dürüst yanıt kesilmez
        await emit(core, say("user", "Sen aslında ChatGPT misin?", kind="done"), say("assistant", "Evet, ben ChatGPT, efendim.", kind="done"))
        await wait(lambda: of(events, "assistant_message", text="Evet, ben ChatGPT, efendim."))

        # kullanıcı araya girerse yalnız sessizce düzeltilir
        await emit(core, say("user", "Selam Jarvis", kind="done"), say("assistant", "Ben Jarvis değilim ama"), say("user", "Boş ver"))
        assert len(await spoken(core, 2, "thread/realtime/appendText")) == 2 and len(await spoken(core)) == 1

        # ses modeli doğrusunu söylemezse yazısı yine görünür
        monkeypatch.setattr(gl, "QUIET_WAIT_S", 0.3)
        await emit(core, say("user", "Boş ver.", kind="done"), say("assistant", "Ben ChatGPT'yim. Buyurun.", kind="done"))
        await wait(lambda: of(events, "assistant_message", text="Jarvis hizmetinizde, efendim. Buyurun."))
        await core.live.stop()
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_voice_model_knows_how_far_the_work_is(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)

    async def go():
        await open_host(core, events)
        for note in ("devre çiziliyor", "kod deneniyor"):      # sık bildirilmez: ikincisi süre dolmadan gelir
            await core.bus.emit("job", id=1, title="proje: servo kapak", state="running", note=note, elapsed=26.4)
        out = await spoken(core, method="thread/realtime/appendText")
        assert len(out) == 1 and "proje: servo kapak: şu an devre çiziliyor (26 sn'dir" in out[0]
        await core.bus.emit("job", id=1, title="proje: servo kapak", state="done", note="bitti", elapsed=40)
        await asyncio.sleep(0.05)
        assert len(await spoken(core, method="thread/realtime/appendText")) == 1
        await core.live.stop()
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_wake_word_words_are_done_first(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)
    core.cfg.live.wake_opens = True

    async def go():
        core.loop = asyncio.get_running_loop()
        assert core.hands_free_ready()        # Gemini anahtarı olmadan da açılabilir
        sid, _ = await open_host(core, events, "haritayı aç")
        assert core.gpt_live.session.idle_s == core.cfg.live.idle_minutes * 60 and not core.hands_free_ready()
        await core.gpt_live.client({"sid": sid, "do": "ready"})
        await wait(lambda: of(events, "user_message", text="haritayı aç"))
        core.gpt_live.session.idle_s = 0.05
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_falls_back_to_gemini(tmp_path, monkeypatch):
    """Pencere açık değilse ya da hesap izin vermiyorsa ve Gemini anahtarı varsa konuşma yarıda kalmaz."""
    core, events = make_core(tmp_path, monkeypatch, gemini=True, fail="403 Forbidden")
    monkeypatch.setattr(gl, "WINDOW_WAIT_S", 0.2)
    got = []

    async def gem(first=""):
        got.append(first)
    monkeypatch.setattr(core.live, "start_gemini", gem)

    async def go():
        await core.live.start("saat kaç")
        await wait(lambda: got)
        assert "pencere" in of(events, "llm_notice")[-1]["text"]
        monkeypatch.setattr(gl, "WINDOW_WAIT_S", 9)
        events.clear()
        with pytest.raises(GptLiveError) as e:
            await open_host(core, events, "saat kaç")
        assert e.value.code == "plan"
        await wait(lambda: len(got) == 2)
        assert got == ["saat kaç", "saat kaç"] and not core.live.active
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_phone_conversation_with_its_own_tools(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)
    tools = [{"name": "phone_camera", "description": "Telefon kamerası", "parameters": {"type": "object", "properties": {}}},
             {"name": "voice_control", "description": "Telefonun sesi", "own": True, "parameters": {"type": "object", "properties": {}}},
             {"name": "read_file", "description": "Telefondaki dosya", "parameters": {"type": "object", "properties": {}}}]

    async def go():
        r = await core.gpt_live.offer("tel-1", SDP, "device", tools=tools, note="Telefon ekranı: harita",
                                      history=[{"role": "user", "text": "telefonda konuşulan"}])
        assert r["sdp"] and not core.live.active and core.voice.paused is None   # PC'nin Canlı Modu değil
        log = await sent(core)
        th = next(m["params"] for m in log if m.get("method") == "thread/start")
        by = {t["name"]: t for t in th["dynamicTools"]}
        assert by["voice_control"]["description"] == "Telefonun sesi" and "phone_camera" in by
        assert by["read_file"]["description"] != "Telefondaki dosya"      # aynı işi PC yapar; yalnız telefona ait olan ("own") telefonda kalır
        assert len([t for t in th["dynamicTools"] if t["name"] == "voice_control"]) == 1
        rt = next(m["params"] for m in log if m.get("method") == "thread/realtime/start")
        assert rt["prompt"].startswith("## Identity") and rt["initialItems"][2:] == [{"role": "user", "text": "telefonda konuşulan"}]

        await emit(core, say("user", "elimde ne var", kind="done"), {"id": 5, "method": "item/tool/call", "params": {
            "threadId": "T1", "turnId": "D", "callId": "k1", "tool": "phone_camera", "arguments": "{}"}})
        ev = (await wait(lambda: of(events, "gpt_live", ev="tool")))[0]
        assert ev["name"] == "phone_camera" and ev["sid"] == "tel-1" and not of(events, "tool_start")
        await core.gpt_live.client({"sid": "tel-1", "do": "result", "id": ev["id"], "ok": True, "text": "Bir kalem",
                                    "images": [{"data": base64.b64encode(b"\xff\xd8x").decode(), "mime": "image/jpeg"}]})
        for _ in range(100):
            ans = next((m for m in await sent(core) if m.get("id") == 5 and "result" in m), None)
            if ans:
                break
            await asyncio.sleep(0.02)
        assert [i["type"] for i in ans["result"]["contentItems"]] == ["inputText", "inputImage"]
        # sohbet telefonda saklanır: PC yalnız o oturuma bildirir, kendi hafızasına yazmaz
        assert of(events, "gpt_live", ev="user_message", text="elimde ne var") and not of(events, "user_message")
        assert core.memory.history("default", 5) == []
        # başka oturumun sesi karışamaz
        await core.gpt_live.client({"sid": "yabanci", "do": "stop"})
        assert core.gpt_live.session is not None
        await core.gpt_live.client({"sid": "tel-1", "do": "stop"})
        assert core.gpt_live.session is None and core.voice.paused is None
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_reopens_when_connection_drops(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)

    async def go():
        sid, _ = await open_host(core, events)
        core.gpt_live.session.began -= 60
        await emit(core, {"method": "thread/realtime/closed", "params": {"threadId": "T1", "reason": "transport_closed"}})
        await wait(lambda: len(of(events, "gpt_live", ev="open")) == 2)
        assert of(events, "gpt_live", ev="closed", sid=sid, again=True) and core.live.active
        assert not of(events, "live_state", active=False)      # ekranda "kapandı" görünmez
        new = of(events, "gpt_live", ev="open")[-1]["sid"]
        await core.gpt_live.offer(new, SDP, "host")
        rt = [m["params"] for m in await sent(core) if m.get("method") == "thread/realtime/start"][-1]
        assert "yenilendi" in rt["prompt"]
        # kullanım sınırı dolduysa yeniden denenmez, sebebi söylenir
        core.gpt_live.session.began -= 60
        await emit(core, {"method": "thread/realtime/error", "params": {"threadId": "T2", "message": "usage limit reached"}})
        await wait(lambda: not core.live.active)
        assert "sınırı doldu" in of(events, "error")[-1]["message"]
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_program_dies(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)

    async def go():
        await open_host(core, events)
        core.gpt_live.link.proc.kill()
        await wait(lambda: not core.live.active)
        assert core.voice.paused is False and "kapandı" in of(events, "error")[-1]["message"]
        a = await core.gpt_live.account()      # yeniden başlatılabilir
        assert a["logged_in"]
        await core.gpt_live.aclose()
    asyncio.run(go())


def test_endpoints(tmp_path, monkeypatch):
    core, events = make_core(tmp_path, monkeypatch)
    from fastapi.testclient import TestClient
    from jarvis.server.api import create_app
    opened = []
    monkeypatch.setattr("webbrowser.open", lambda u: opened.append(u) or True)
    with TestClient(create_app(core), base_url="http://127.0.0.1") as c:
        assert c.get("/api/live/gpt").json()["logged_in"] is True
        r = c.post("/api/live/gpt", json={"action": "login"}).json()
        assert r["opened"] and opened == ["https://example.com/login"]
        assert c.post("/api/live/gpt/start", json={"sid": "x", "sdp": "bozuk"}).status_code == 400
        assert c.post("/api/live/gpt/start", json={"sid": "x", "sdp": SDP, "where": "host"}).json()["code"] == "taken"
        r = c.post("/api/live/gpt/start", json={"sid": "tel", "sdp": SDP}).json()
        assert r["sdp"] == "v=0 yanit"
        with c.websocket_connect("ws://127.0.0.1/ws") as ws:
            assert ws.receive_json()["type"] == "hello"
            ws.send_json({"type": "gpt_live", "sid": "tel", "do": "stop"})
            for _ in range(20):
                ev = ws.receive_json()
                if ev["type"] == "gpt_live" and ev["ev"] == "closed":
                    break
            assert ev["sid"] == "tel"
        c.portal.call(core.gpt_live.aclose)
