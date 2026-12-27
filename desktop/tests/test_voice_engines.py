"""Ses motorları: Cartesia (klon sesler), Fish Audio, yedeğe geçiş, Canlı Mod'da dış ses, tını."""

import asyncio
import base64
import sys
import time

import numpy as np
import pytest

from jarvis.config import Config
from jarvis.voice import engines, tts as T
from jarvis.voice.engines import CartesiaEngine, FishEngine, VoiceError, guess_lang
from jarvis.voice.timbre import Timbre, impulse
from jarvis.voice.tts import Chunker, LiveVoice

from voice_mock import FISH_KEY, KEY, Running, tone


def secs(pcm: bytes) -> float:
    return len(pcm) / 2 / 24000


async def until(cond, timeout=5.0):
    end = time.time() + timeout
    while not cond():
        if time.time() > end:
            raise AssertionError("beklenen durum gelmedi")
        await asyncio.sleep(0.01)


# ------------------------------------------------------------------ Cartesia
async def test_cartesia_streams_and_reuses_connection(monkeypatch):
    async with Running(monkeypatch) as m:
        e = CartesiaEngine(KEY, "own-klon-1", speed=0.9, emotion="calm")
        pcm = await e.pcm("Hizmetinizdeyim efendim.")
        assert pcm == tone("Hizmetinizdeyim efendim.")
        r = m.st.requests[0]
        assert r["voice"] == {"id": "own-klon-1"} and r["model_id"] == "sonic-3.6" and r["language"] == "tr"
        assert r["output_format"] == {"container": "raw", "encoding": "pcm_s16le", "sample_rate": 24000}
        assert r["generation_config"] == {"speed": 0.9, "emotion": "calm"} and r["continue"] is False
        await e.pcm("The systems are ready for you, sir.")
        assert m.st.requests[1]["language"] == "en"       # İngilizce cümle İngilizce okunur
        assert m.st.connects == 1                          # tek bağlantı: ikinci cümle beklemeden başlar
        # boşta kapanan bağlantı: kullanıcı fark etmeden yeniden bağlanır
        await m.st.sockets[0].close()
        await until(lambda: e._ws is None)
        assert await e.pcm("Devam.") == tone("Devam.") and m.st.connects == 2
        await e.aclose()


async def test_cartesia_errors_are_explained(monkeypatch):
    async with Running(monkeypatch) as m:
        with pytest.raises(VoiceError) as err:
            await CartesiaEngine("yanlis-anahtar", "own-klon-1").pcm("Merhaba")
        assert err.value.auth and "anahtar" in str(err.value)
        with pytest.raises(VoiceError) as err:
            await CartesiaEngine(KEY, "yok").pcm("Merhaba")
        assert err.value.auth and "bulunamadı" in str(err.value)
        m.st.credit = False
        with pytest.raises(VoiceError) as err:
            await CartesiaEngine(KEY, "own-klon-1").pcm("Merhaba")
        assert "kredi" in str(err.value)
    with pytest.raises(VoiceError) as err:
        await CartesiaEngine("", "x").pcm("Merhaba")
    assert "anahtarı girilmemiş" in str(err.value)
    with pytest.raises(VoiceError) as err:
        await CartesiaEngine(KEY, "").pcm("Merhaba")
    assert "ses seçilmemiş" in str(err.value)


async def test_cartesia_own_cloned_voices_are_listed(monkeypatch):
    async with Running(monkeypatch) as m:
        e = CartesiaEngine(KEY, "")
        own = await e.voices(own=True)
        assert [v["name"] for v in own] == ["Benim klonum", "Evdeki asistan"] and all(v["own"] for v in own)
        assert m.st.lists[0]["is_owner"] == "true" and own[0]["gender"] == "male"
        lib = await e.voices(lang="tr")
        assert {v["name"] for v in lib} >= {"Emre", "Ayşe"} and "Daniel" not in {v["name"] for v in lib}
        assert [v["id"] for v in await e.voices(q="emre")] == ["lib-1"]
        with pytest.raises(VoiceError):
            await CartesiaEngine("kotu", "").voices(own=True)


async def test_cartesia_stops_generating_when_interrupted(monkeypatch):
    async with Running(monkeypatch) as m:
        m.st.delay = 0.03
        e = CartesiaEngine(KEY, "own-klon-1")
        gen = e.stream("Bu oldukça uzun bir cümle; yarıda kesilince kalanı üretilmemeli ve kredi harcanmamalı.")
        await gen.__anext__()
        await gen.aclose()
        await until(lambda: m.st.cancels)
        await e.aclose()


# ------------------------------------------------------------------ Fish Audio
async def test_fish_streams_with_model_header_and_plain_retry(monkeypatch):
    async with Running(monkeypatch) as m:
        e = FishEngine(FISH_KEY, "fish-own-1", speed=1.2)
        assert await e.pcm("Sistemler hazır efendim.") == tone("Sistemler hazır efendim.", 180)
        r = m.st.fish[0]
        assert r["_model"] == "s3-pro" and r["reference_id"] == "fish-own-1" and r["format"] == "pcm"
        assert r["sample_rate"] == 24000 and r["prosody"] == {"speed": 1.2} and r["language"] == "tr"
        m.st.strict = True
        assert await e.pcm("Tamam.") == tone("Tamam.", 180)      # sunucu ek alanları istemezse sade istek
        assert "chunk_length" not in m.st.fish[-1]
        own = await e.voices(own=True)
        assert [v["name"] for v in own] == ["Benim Fish sesim"] and own[0]["preview"].startswith("https://")
        m.st.credit = False
        with pytest.raises(VoiceError) as err:
            await e.pcm("x")
        assert "kredi" in str(err.value)
        await e.aclose()


# ------------------------------------------------------------------ akan yazı
def test_chunker_starts_early_and_keeps_abbreviations():
    c = Chunker()
    out = []
    for d in ["Elbette efendim, hemen", " bakıyorum; hava bugün", " 12.", "5 derece. Dr. Kaya", " aradı. 3. madde kal", "dı"]:
        out += c.push(d)
    assert out == ["Elbette efendim, hemen bakıyorum;", "hava bugün 12.5 derece.", "Dr. Kaya aradı."]
    assert c.sentence() == ""            # yarım cümle beklenir
    c.push(".")
    assert c.sentence() == "3. madde kaldı."
    assert c.flush() == ""
    c = Chunker(max_len=80)
    parts = c.push("kelime " * 40)
    assert parts and max(map(len, parts)) <= 80


async def test_live_voice_speaks_in_order_even_when_second_reply_is_faster(monkeypatch):
    async with Running(monkeypatch) as m:
        m.st.first_delay = {"Birinci": 0.4}
        got, fails = bytearray(), []
        v = LiveVoice(CartesiaEngine(KEY, "own-klon-1"), got.extend, fails.append)
        v.push("Birinci yanıt burada. ")
        v.end()
        v.push("İkinci yanıt hemen geldi.")
        v.end()
        await until(lambda: not v.busy)
        assert bytes(got) == tone("Birinci yanıt burada. ") + tone("İkinci yanıt hemen geldi. ") and not fails
        assert len({r["context_id"] for r in m.st.requests}) == 2
        await v.aclose()


async def test_live_voice_does_not_wait_for_turn_end(monkeypatch):
    """Sunucu turnComplete'i ses çalınıp bitene kadar geciktirir: tek cümlelik yanıt o kadar bekletilmez."""
    async with Running(monkeypatch) as m:
        got = bytearray()
        v = LiveVoice(CartesiaEngine(KEY, "own-klon-1"), got.extend, lambda e: None)
        t0 = time.time()
        for d in ("Saat", " on iki,", " efendim."):
            v.push(d)
        await until(lambda: len(got) > 0)
        assert time.time() - t0 < 1.0
        v.push(" Yarın toplantınız var")          # noktasız biten yazı: model bitirdiğini söyleyince okunur
        v.written()
        await until(lambda: not v.busy)
        assert bytes(got) == tone("Saat on iki, efendim. ") + tone("Yarın toplantınız var ")
        await v.aclose()


async def test_live_voice_cancel_silences_and_saves_credit(monkeypatch):
    async with Running(monkeypatch) as m:
        m.st.delay = 0.02
        got = bytearray()
        v = LiveVoice(CartesiaEngine(KEY, "own-klon-1"), got.extend, lambda e: None)
        v.push("Bu uzun bir yanıt ve kullanıcı araya girecek. Devamı da söylenmemeli. ")
        await until(lambda: got)
        v.cancel()
        n = len(got)
        await until(lambda: m.st.cancels)
        await asyncio.sleep(0.1)
        assert len(got) == n and not v.busy
        v.push("Yeni yanıt. ")
        v.end()
        await until(lambda: not v.busy)
        assert bytes(got[n:]) == tone("Yeni yanıt. ")
        await v.aclose()


async def test_live_voice_works_with_sentence_engines(monkeypatch):
    async with Running(monkeypatch) as m:
        got = bytearray()
        v = LiveVoice(FishEngine(FISH_KEY, "fish-own-1"), got.extend, lambda e: None)
        v.push("Birinci cümle. İkinci cümle")
        v.end()
        await until(lambda: not v.busy)
        assert bytes(got) == tone("Birinci cümle.", 180) + tone("İkinci cümle", 180)
        fails = []
        m.st.credit = False
        v.on_fail = fails.append
        v.push("Üçüncü. ")
        await until(lambda: fails)
        assert v.dead and not v.busy and "kredi" in str(fails[0])


# ------------------------------------------------------------------ normal konuşma
class FakePlayer:
    def __init__(self):
        self.audio, self.opened, self.level = bytearray(), False, 0.0
        self.until, self.cleared = 0.0, 0

    def start(self):
        self.opened = True

    def close(self):
        self.opened = False

    def feed(self, pcm):
        self.audio += pcm
        self.until = max(self.until, time.time()) + secs(pcm) / 40   # 40 kat hızlı çalar

    def clear(self):
        self.cleared += 1
        self.until = 0

    @property
    def pending(self):
        return max(0.0, self.until - time.time())

    @property
    def playing(self):
        return self.pending > 0


class Fake(engines.Engine):
    def __init__(self, name, freq=300, fail=None, slow=0.0):
        self.name, self.freq, self.fail, self.slow, self.said = name, freq, fail, slow, []

    async def stream(self, text):
        if self.fail:
            raise self.fail
        self.said.append(text)
        pcm = tone(text, self.freq)
        for i in range(0, len(pcm), 4800):
            if self.slow:
                await asyncio.sleep(self.slow)
            yield pcm[i:i + 4800]


def make_tts(monkeypatch, eng, others=None):
    monkeypatch.setattr(T, "Speaker", FakePlayer)
    table = {eng.name: eng, **(others or {})}
    t = T.TTS(eng.name, make=lambda n: table[n], timbre="kapalı")
    return t


async def test_tts_speaks_in_order_and_reports_state(monkeypatch):
    e = Fake("cartesia")
    t = make_tts(monkeypatch, e)
    states = []
    t.on_state = states.append
    t.say("**Birinci** cümle.")
    t.say("İkinci cümle.")
    assert t.speaking
    await until(lambda: not t.speaking)
    assert e.said == ["Birinci cümle.", "İkinci cümle."] and states[0] is True and states[-1] is False
    assert bytes(t.player.audio) == tone("Birinci cümle.", 300) + tone("İkinci cümle.", 300)


async def test_tts_stop_is_immediate_even_while_generating(monkeypatch):
    e = Fake("cartesia", slow=0.05)
    t = make_tts(monkeypatch, e)
    t.say("Çok uzun bir cümle daha ve daha ve daha ve daha uzun bir cümle.")
    t.say("Bu hiç söylenmemeli.")
    await until(lambda: len(t.player.audio) > 0)
    t.stop()
    n = len(t.player.audio)
    t.say("Onaylandı.")
    await until(lambda: not t.speaking)
    assert e.said[1:] == ["Onaylandı."] and bytes(t.player.audio[n:]) == tone("Onaylandı.", 300)


async def test_tts_falls_back_and_says_why_once(monkeypatch):
    bad = Fake("cartesia", fail=VoiceError("Cartesia API anahtarı kabul edilmedi", auth=True))
    edge = Fake("edge", 440)
    t = make_tts(monkeypatch, bad, {"edge": edge, "sapi": Fake("sapi")})
    notes = []
    t.on_notice = notes.append
    t.say("Bir.")
    t.say("İki.")
    await until(lambda: not t.speaking)
    assert edge.said == ["Bir.", "İki."] and len(notes) == 1
    assert "Cartesia" in notes[0] and "anahtarı kabul edilmedi" in notes[0]
    bad.fail = None
    t.configure("cartesia", "", "", "kapalı")      # anahtar düzeltildi: hemen yeniden denenir
    t.say("Üç.")
    await until(lambda: not t.speaking)
    assert bad.said == ["Üç."]


# ------------------------------------------------------------------ Canlı Mod
def live_core(tmp_path, monkeypatch, **voice):
    from test_live import FakeSpeaker, make_core
    core, events = make_core(tmp_path, monkeypatch, 1)
    v = core.cfg.voice
    v.tts_engine, v.timbre = "cartesia", "kapalı"
    v.cartesia.api_key, v.cartesia.voice_id = KEY, "own-klon-1"
    for k, x in voice.items():
        setattr(v.cartesia, k, x)
    s = core.live
    s._timbre.set_mode("kapalı")
    s.speaker = FakeSpeaker()
    return core, events, s


def audio_part(pcm=b"\x05\x00" * 2400):
    return {"modelTurn": {"parts": [{"inlineData": {"mimeType": "audio/pcm;rate=24000",
                                                    "data": base64.b64encode(pcm).decode()}}]}}


async def test_live_mode_speaks_with_cloned_voice(tmp_path, monkeypatch):
    async with Running(monkeypatch) as m:
        core, events, s = live_core(tmp_path, monkeypatch)
        assert s.voice_engine() == "cartesia"             # otomatik: seçili klon ses Canlı Mod'da da konuşur
        s._voice = s._make_voice()
        assert s.status()["voice"] == "cartesia"
        await s._on_content(audio_part())
        assert not s.speaker.audio and s.state == "speaking"       # modelin kendi sesi çalınmaz
        await s._on_content({"outputTranscription": {"text": "Hazırım efendim."}})
        await s._on_content({"generationComplete": True})
        await until(lambda: s.speaker.audio)
        await s._on_content({"turnComplete": True})
        await until(lambda: s.state == "listening")
        assert bytes(s.speaker.audio) == tone("Hazırım efendim. ")
        # araya girme: üretim de durur
        m.st.delay = 0.02
        await s._on_content({"outputTranscription": {"text": "Uzun bir açıklama yapıyorum ve sözüm kesilecek. "}})
        n = len(s.speaker.audio)
        await until(lambda: len(s.speaker.audio) > n)
        await s._on_content({"interrupted": True})
        assert not s.speaker.audio and not s._voice.busy
        await until(lambda: m.st.cancels)
        # sunucuya göre yanıt bitti, dış ses sürüyor: kullanıcı konuşunca yerelde susturulur
        await s._on_content({"outputTranscription": {"text": "Bu da oldukça uzun süren bir başka cümle olacak. "}})
        await until(lambda: s.speaker.audio)
        await s._on_content({"turnComplete": True})
        assert s._late_voice()
        await s._barge_late()
        assert not s.speaker.audio and not s._late_voice() and s.state == "listening"
        await s._voice.aclose()


async def test_live_mode_returns_to_model_voice_when_engine_fails(tmp_path, monkeypatch):
    async with Running(monkeypatch) as m:
        core, events, s = live_core(tmp_path, monkeypatch, voice_id="yok")
        s._voice = s._make_voice()
        await s._on_content(audio_part())
        await s._on_content({"outputTranscription": {"text": "Merhaba efendim. "}})
        await until(lambda: s._voice is None)
        assert bytes(s.speaker.audio) == b"\x05\x00" * 2400    # bekletilen model sesi duyulur: Jarvis susmaz
        await s._on_content(audio_part(b"\x06\x00" * 100))
        assert bytes(s.speaker.audio).endswith(b"\x06\x00" * 100)
        await asyncio.sleep(0.05)
        notes = [e["text"] for e in events if e["type"] == "llm_notice"]
        assert len(notes) == 1 and "Cartesia" in notes[0] and "modelin kendi sesiyle" in notes[0]


async def test_live_voice_choice_and_echo_filter(tmp_path, monkeypatch):
    async with Running(monkeypatch):
        core, events, s = live_core(tmp_path, monkeypatch)
        for want, got in (("auto", "cartesia"), ("model", ""), ("edge", "edge"), ("fish", ""), ("cartesia", "cartesia")):
            core.cfg.live.voice_engine = want
            assert s.voice_engine() == got, want          # fish anahtarı yok: modelin kendi sesi
        core.cfg.live.voice_engine = "auto"
        core.cfg.voice.tts_engine = "edge"
        assert s.voice_engine() == ""                       # yalnız Cartesia/Fish kendiliğinden devralır
        # kendi sesinin yankısına verilen yanıt dış sesle de söylenmez
        core.cfg.voice.tts_engine = "cartesia"
        s._voice = s._make_voice()
        s._bot_log.add("Efendim, stabilite ve optimizasyon çalışmaları sürüyor")
        s.speaker.playing = True
        await s._on_content({"inputTranscription": {"text": "stabilite ve optimizasyon çalışmaları"}})
        s.speaker.playing = False
        await s._on_content({"outputTranscription": {"text": "Evet, sürüyor. "}})
        await asyncio.sleep(0.2)
        assert not s.speaker.audio and s._mute_turn
        await s._voice.aclose()


# ------------------------------------------------------------------ ayarlar
def test_voice_keys_are_masked_and_kept(tmp_path, monkeypatch):
    cfg = Config()
    cfg._path = tmp_path / "config.yaml"
    cfg.update_from({"voice": {"tts_engine": "cartesia", "cartesia": {"api_key": " " + KEY + " ", "voice_id": "own-klon-1"}}})
    pub = cfg.public_dict()["voice"]["cartesia"]
    assert KEY not in str(cfg.public_dict()) and pub["api_key_set"] and "…" in pub["api_key"]
    cfg.update_from({"voice": {"cartesia": {**pub, "speed": 0.9}, "fish": {"api_key": ""}}})     # arayüz maskeyi geri yollar
    assert cfg.voice.cartesia.api_key == KEY and cfg.voice.cartesia.speed == 0.9
    from jarvis.config import load_config
    again = load_config(tmp_path / "config.yaml")
    assert again.voice_key("cartesia") == KEY and again.voice.tts_engine == "cartesia"
    monkeypatch.setenv("FISH_API_KEY", FISH_KEY)
    again.apply_env()
    assert again.voice_key("fish") == FISH_KEY and engines.configured(again, "fish")


def test_guess_lang():
    assert guess_lang("Hava bugün güzel") == "tr" and guess_lang("Tamam efendim") == "tr"
    assert guess_lang("All systems are online, sir. I have prepared the report for you.") == "en"
    assert guess_lang("OK", "en") == "en"


# ------------------------------------------------------------------ tını
def test_timbre_is_seamless_and_does_not_clip():
    rng = np.random.default_rng(1)
    x = (rng.normal(0, 4000, 24000)).clip(-32000, 32000).astype(np.int16)
    whole = Timbre("jarvis")
    a = whole.process(x.tobytes()) + whole.flush()
    parts = Timbre("jarvis")
    b, raw, i = b"", x.tobytes(), 0
    for n in (1001, 7, 4096, 333, 20000):        # tek sayıda bayt da gelebilir
        b += parts.process(raw[i:i + n])
        i += n
    b += parts.process(raw[i:]) + parts.flush()
    a, b = np.frombuffer(a, np.int16).astype(int), np.frombuffer(b, np.int16).astype(int)
    assert a.size == b.size == 24000 + impulse().size - 1 and np.abs(a - b).max() <= 1
    level = lambda v: float(np.sqrt(np.mean(np.square(v.astype(float)))))
    assert 0.7 < level(a[:24000]) / level(x) < 1.35
    off = Timbre("kapalı")
    assert off.process(raw) == raw and off.flush() == b""


@pytest.mark.skipif(sys.platform != "win32", reason="Windows sesi yalnızca Windows'ta")
async def test_windows_voice_becomes_pcm():
    e = engines.SapiEngine()
    if not await e.voices():
        pytest.skip("bu bilgisayarda kurulu Windows sesi yok")
    pcm = await e.pcm("Merhaba efendim.")
    assert secs(pcm) > 0.3 and np.abs(np.frombuffer(pcm, np.int16)).max() > 500


# ------------------------------------------------------------------ sesle / araçla yönetim
def talk_core(tmp_path, monkeypatch, cartesia=KEY, fish=""):
    from test_live import make_core
    core, events = make_core(tmp_path, monkeypatch, 1)
    core.cfg.voice.cartesia.api_key, core.cfg.voice.fish.api_key = cartesia, fish
    return core, events


async def say(core, text, source="voice"):
    return await core.agent.screen_command(text, source)


async def test_voice_is_changed_by_talking(tmp_path, monkeypatch):
    async with Running(monkeypatch):
        core, events = talk_core(tmp_path, monkeypatch, fish=FISH_KEY)
        v = core.cfg.voice
        # birden çok klon ses var (Cartesia 2, Fish 1): hangisi olduğu sorulur, ad söylenince seçilir
        r = await say(core, "Klonladığım sesi kullan")
        assert "3 klon sesiniz var" in r and "Benim klonum" in r and v.tts_engine == "edge"
        assert any(e["type"] == "panel_show" and e["panel"]["title"] == "SESLER" for e in events)
        r = await say(core, "Evdeki asistan sesine geç")
        assert "Evdeki asistan" in r and (v.tts_engine, v.cartesia.voice_id) == ("cartesia", "own-klon-2")
        assert core.live.voice_engine() == "cartesia"
        assert "0,9" in await say(core, "Biraz daha yavaş konuş") and v.cartesia.speed == 0.9
        await say(core, "Konuşma hızını yüzde 110 yap")
        assert v.cartesia.speed == 1.1
        await say(core, "Canlı modda kendi sesinle konuş")
        assert core.live.voice_engine() == "" and v.tts_engine == "cartesia"
        assert "Benim Fish sesim" in await say(core, "Fish Audio'ya geç")      # hesapta tek ses: kendiliğinden seçilir
        assert (v.tts_engine, v.fish.voice_id, core.live.voice_engine()) == ("fish", "fish-own-1", "fish")
        await say(core, "Normal sesine dön")
        assert v.tts_engine == "edge" and core.live.voice_engine() == ""
        await say(core, "Canlı modda Cartesia ile konuş")
        assert core.live.voice_engine() == "cartesia" and v.tts_engine == "edge"
        assert "Microsoft" in await say(core, "Hangi sesle konuşuyorsun?")
        await say(core, "Jarvis tınısını kapat")
        assert v.timbre == "kapalı" and core.live._timbre.mode == "kapalı"
        users = [e["text"] for e in events if e["type"] == "user_message"]
        assert users[0] == "Klonladığım sesi kullan"
        assert [e for e in events if e["type"] == "voice_changed"]


async def test_voice_commands_without_key_say_what_to_do(tmp_path, monkeypatch):
    async with Running(monkeypatch):
        core, events = talk_core(tmp_path, monkeypatch, cartesia="")
        assert "API anahtarını girin" in await say(core, "Cartesia'ya geç")
        assert "anahtarını girin" in await say(core, "Klon sesimi kullan")
        monkeypatch.setattr(engines.EdgeEngine, "voices", lambda self, **k: asyncio.sleep(0, []))
        assert await say(core, "Zeynep sesine geç") is None           # öyle bir ses yok: yapay zekâ yanıtlar
        assert not [e for e in events if e.get("text") == "Zeynep sesine geç"]


async def test_voice_tool_changes_the_phones_voice_from_the_phone(tmp_path, monkeypatch):
    from jarvis.agent.core import ToolContext
    async with Running(monkeypatch):
        core, events = talk_core(tmp_path, monkeypatch)
        call = lambda src, **a: core.registry.call("voice_control", a, ToolContext(core.cfg, core.bus, core.agent, source=src))
        res = await call("ui", action="use", engine="cartesia", voice="klonum")
        assert res.ok and "Benim klonum" in res.text and core.cfg.voice.cartesia.voice_id == "own-klon-1"
        assert "bağlı değil" in (await call("ios", action="speed", speed="slower")).text
        core.media.clients = 1                       # telefon bağlı

        async def phone(ev):
            if ev["type"] == "voice_control":
                assert ev["prefer"] == "remote" and ev["speed"] == "slower"
                core.media.resolve(ev["id"], {"ok": True, "text": "Telefonda hız 0,9."})
        core.bus.subscribe(phone)
        res = await call("ios", action="speed", speed="slower")
        assert res.ok and res.text == "Telefonda hız 0,9." and core.cfg.voice.cartesia.speed == 1.0
        assert "voice_control" in {s.name for s in core.live.tool_specs(remote=True)}


async def test_voice_api_streams_pc_voice_to_the_phone(tmp_path, monkeypatch):
    import httpx
    from jarvis.server.api import create_app
    async with Running(monkeypatch) as m:
        core, events = talk_core(tmp_path, monkeypatch)
        core.cfg.voice.tts_engine, core.cfg.voice.cartesia.voice_id = "cartesia", "own-klon-1"
        core.cfg.server.remote_enabled = True
        tok = core.cfg.add_device("iPhone")
        tr = httpx.ASGITransport(app=create_app(core), client=("192.168.1.20", 5000))
        async with httpx.AsyncClient(transport=tr, base_url="http://192.168.1.5:8765") as cl:
            assert (await cl.post("/api/voice/synth", json={"text": "x"})).status_code == 401
            h = {"Authorization": "Bearer " + tok}
            conf = (await cl.get("/api/voice/config", headers=h)).json()
            assert conf["engine"] == "cartesia" and KEY not in str(conf)
            windows = ["sapi"] if sys.platform == "win32" else []      # Windows'un kendi sesi yalnız orada hazırdır
            assert [e["id"] for e in conf["engines"] if e["ready"]] == ["edge", *windows, "cartesia"]
            rows = (await cl.get("/api/voice/voices?engine=cartesia&own=true", headers=h)).json()["voices"]
            assert [r["id"] for r in rows] == ["own-klon-1", "own-klon-2"]
            r = await cl.post("/api/voice/synth", json={"text": "**Hazırım** efendim."}, headers=h)
            assert r.headers["x-voice-engine"] == "cartesia" and r.content == tone("Hazırım efendim.")
            await cl.post("/api/voice/synth", json={"text": "Devam."}, headers=h)
            assert m.st.connects == 1                       # bağlantı açık kalır: ikinci cümle hızlı başlar
            r = await cl.post("/api/voice/synth", json={"text": "Deneme", "engine": "cartesia", "voice": "yok"}, headers=h)
            assert r.status_code == 502 and "bulunamadı" in r.json()["detail"]
            assert (await cl.get("/api/voice/voices?engine=fish", headers=h)).status_code == 502
            # telefon PC'nin sesiyle konuşuyorsa hız ve klon ses telefondan değişir
            ctl = lambda **b: cl.post("/api/voice/control", json=b, headers=h)
            r = (await ctl(action="speed", speed="slower")).json()
            assert r["ok"] and "0,9" in r["text"] and core.cfg.voice.cartesia.speed == 0.9
            r = (await ctl(action="use", engine="cartesia", voice="own-klon-2")).json()
            assert r["ok"] and core.cfg.voice.cartesia.voice_id == "own-klon-2"
            r = (await ctl(action="use", engine="fish")).json()
            assert not r["ok"] and "API anahtarını girin" in r["text"] and not r["text"].startswith("HATA")
            assert (await ctl(action="sil")).status_code == 400
        await core.refresh_voice()


async def test_voice_keys_travel_with_the_key_backup(tmp_path, monkeypatch):
    from jarvis.agent.transfer import export_bundle, import_bundle
    core, _ = talk_core(tmp_path, monkeypatch)
    core.cfg.voice.cartesia.voice_id, core.cfg.voice.cartesia.voice_name = "own-klon-1", "Benim klonum"
    assert "voices" not in export_bundle(core) and KEY not in str(export_bundle(core))
    data = export_bundle(core, include_keys=True)
    core.cfg.voice.cartesia.api_key = core.cfg.voice.cartesia.voice_id = ""
    assert import_bundle(core, data)["keys"][-1] == "cartesia"
    assert core.cfg.voice.cartesia.api_key == KEY and core.cfg.voice.cartesia.voice_name == "Benim klonum"
