"""Yankı koruması: Jarvis kendi sesini kullanıcı komutu sanmamalı."""
from types import SimpleNamespace

import numpy as np

from jarvis.agent.events import EventBus
from jarvis.config import Config
from jarvis.voice import echo
from jarvis.voice.echo import EchoGate, SpokenLog, is_echo


def test_gate_passes_everything_when_jarvis_is_silent():
    g = EchoGate(min_barge=1500)
    assert all(g.feed(300, 0, False, now=t * 0.1) for t in range(20))
    assert g.process(b"x", 5000, 0, False, now=3.0) == [b"x"]


def test_gate_blocks_own_voice_and_its_tail():
    g = EchoGate(min_barge=1500)
    t = 0.0
    for _ in range(30):          # Jarvis konuşuyor, mikrofon yankıyı duyuyor (çıkışın %30'u)
        t += 0.1
        assert g.process(b"e", 2400, 8000, True, now=t) == []
    # yankı oranı öğrenildi; eşik yankının belirgin üstünde
    assert g.threshold() > 2400 * 1.8
    # konuşma bitti: kuyruk süresi içinde hâlâ engellenir, sonra serbest
    assert g.process(b"e", 2400, 0, False, now=t + 0.3) == []
    assert g.process(b"u", 500, 0, False, now=t + echo.TAIL_S + 0.1) == [b"u"]


def test_gate_lets_user_barge_in_with_preroll():
    g = EchoGate(min_barge=1500)
    t = 0.0
    for _ in range(20):
        t += 0.1
        g.process(b"e", 1500, 6000, True, now=t)
    th = g.threshold()
    assert g.process(b"a", th * 1.5, 6000, True, now=t + 0.1) == []        # tek parça yetmez
    assert g.process(b"b", th * 1.6, 6000, True, now=t + 0.2) == []        # konuşurken iki de yetmez
    out = g.process(b"c", th * 1.4, 6000, True, now=t + 0.3)
    assert out[-1] == b"c" and b"a" in out and len(out) <= echo.PREROLL + 1  # sözün başı da gider
    # kullanıcı konuşmayı sürdürdükçe kapı açık kalır
    assert g.process(b"d", th * 0.9, 6000, True, now=t + 0.4) == [b"d"]


def test_loud_echo_that_follows_speaker_is_not_barge_in():
    """Hoparlör mikrofona yakın (dizüstü): yankı ilk eşiği aşar ama hoparlörün inip çıkışını
    izler — kendi sesi sayılır ve oran hızla öğrenilir; kullanıcı konuşunca yine araya girer."""
    g = EchoGate(min_barge=1500)
    t, sent = 0.0, []
    outs = [3000, 7000, 5000, 9000, 4000, 8000, 6000, 9500, 3500, 7500] * 3
    for o in outs:                       # yankı = hoparlörün 0,9 katı (varsayılan oran 0,35)
        t += 0.1
        sent += g.process(b"e", o * 0.9, o, True, now=t)
    assert sent.count(b"e") <= 3, "Jarvis kendi sesini kullanıcı sanmamalı"
    assert g.coupling > 0.6
    # kullanıcı Jarvis'in üstüne yüksek sesle konuşuyor: zarf hoparlörü izlemez
    got = []
    for k in range(5):
        t += 0.1
        got += g.process(b"u", 22000 + (k % 2) * 3000, 6000, True, now=t)
    assert b"u" in got


def test_learned_coupling_carries_over_and_penalize():
    g = EchoGate(coupling=1.2)
    assert g.coupling == 1.2
    g2 = EchoGate()
    before = g2.coupling
    g2.penalize()
    assert g2.coupling > before and g2.threshold() > EchoGate().threshold() - 1


def test_is_echo_text_rules():
    said = ["Spotify'ı açtım efendim, şimdi Daft Punk çalıyor.", "Başka bir isteğiniz var mı?"]
    assert is_echo("spotify'ı açtım efendim şimdi daft punk", said, during_playback=True)
    assert is_echo("başka bir isteğiniz var mı", said, during_playback=True)
    # kullanıcının gerçek komutları
    assert not is_echo("YouTube'u aç", said, during_playback=True)
    assert not is_echo("evet", said, during_playback=True)
    assert not is_echo("Daft Punk'ın başka bir şarkısını çal", said, during_playback=False)
    # sessizlikte: yalnızca uzun cümlenin neredeyse aynısı yankı sayılır
    assert is_echo("Spotify'ı açtım efendim, şimdi Daft Punk çalıyor", said, during_playback=False)
    assert not is_echo("İstanbul'da 12 derece mi", ["İstanbul'da hava 12 derece."], during_playback=False)
    # kısa söz: yalnızca konuşma sırasında ve son cümlede aynen geçiyorsa
    assert is_echo("var mı", said, during_playback=True)
    assert not is_echo("var mı", said, during_playback=False)
    assert is_echo("İSTANBUL", ["istanbul"], during_playback=True)      # Türkçe büyük/küçük harf


def test_spoken_log_forgets_old_lines():
    log = SpokenLog(keep_s=10)
    log.add("eski", now=0)
    log.add("yeni", now=8)
    assert log.recent(now=12) == ["yeni"]


def _assistant(monkeypatch):
    from jarvis.voice import assistant as va
    cfg = Config()
    cfg.voice.tts_engine = "none"
    cfg.voice.stt_engine = "gemini"
    submitted = []
    core = SimpleNamespace(cfg=cfg, bus=EventBus(), router=SimpleNamespace(get=lambda n: None), loop=None,
                           submit=lambda text, source="": submitted.append(text))
    monkeypatch.setattr(va, "beep", lambda *a, **k: None)
    v = va.VoiceAssistant(core)
    return v, submitted


async def test_follow_up_listening_waits_for_whole_answer(monkeypatch):
    v, _ = _assistant(monkeypatch)
    await v._on_event({"type": "user_message", "text": "hava nasıl", "source": "voice"})
    # akan cevapta cümle arası: ses kısa süre durdu ama cevap bitmedi → mikrofon açılmamalı
    v._on_tts_state(True)
    v._on_tts_state(False)
    assert v._follow_until == 0
    await v._on_event({"type": "assistant_message", "final": True, "text": "12 derece."})
    now = __import__("time").time()
    assert v._follow_from >= now + echo.TAIL_S - 0.05            # kuyruk süresi beklenir
    assert v._follow_until - v._follow_from == v.cfg.follow_up_seconds


async def test_barge_in_hushes_rest_of_answer(monkeypatch):
    v, _ = _assistant(monkeypatch)
    v.cfg.tts_engine = "edge"               # (TTS nesnesi sessiz kuruldu; yalnızca karar sınanır)
    await v._on_event({"type": "user_message", "text": "anlat", "source": "voice"})
    assert v._should_speak()
    v._hush_turn = True                     # kullanıcı araya girdi
    assert not v._should_speak()
    await v._on_event({"type": "user_message", "text": "dur", "source": "voice"})
    assert v._should_speak()                # yeni soru: cevap yine seslendirilir


def test_own_voice_transcript_is_not_submitted(monkeypatch):
    v, submitted = _assistant(monkeypatch)
    v.tts.spoken.add("Bugün İstanbul'da hava parçalı bulutlu ve on iki derece.")
    monkeypatch.setattr(v, "_record", lambda floor, first=None: np.ones(16000, dtype=np.int16))
    monkeypatch.setattr(v.stt, "transcribe", lambda pcm: "İstanbul'da hava parçalı bulutlu")
    v._heard_in_tail = True
    v._handle_utterance(200.0)
    assert submitted == [] and v.state == "idle"
    monkeypatch.setattr(v.stt, "transcribe", lambda pcm: "Hey Jarvis, Spotify'ı aç")
    v._heard_in_tail = False
    v._handle_utterance(200.0)
    assert submitted == ["Spotify'ı aç"]


def test_speech_gate_blocks_noise_and_passes_speech():
    from jarvis.voice.echo import EchoGate
    g = EchoGate(vad=True)
    t = 100.0
    # sessiz oda + arada tek tık: hiçbir şey geçmez, gürültü tabanı öğrenilir
    sent = []
    for i in range(30):
        sent += g.process(b"n%d" % i, 120 + (900 if i == 10 else 0), now=t)
        t += 0.1
    assert sent == []
    # konuşma başlayınca baştaki parçalar (ön tampon) da gider
    out = g.process(b"s0", 2500, now=t); t += 0.1
    out += g.process(b"s1", 2600, now=t); t += 0.1
    assert out == [b"n26", b"n27", b"n28", b"n29", b"s0", b"s1"]   # ≈0,5 sn ön tampon
    # sözler arası kısa duraklama kapıyı kapatmaz; uzun sessizlik kapatır
    assert g.process(b"p", 150, now=t) == [b"p"]
    t += 1.5
    assert g.process(b"q", 150, now=t) == []


def test_speech_gate_adapts_to_noisy_room():
    from jarvis.voice.echo import EchoGate
    g = EchoGate(vad=True)
    t = 0.0
    for _ in range(200):           # sürekli 400'lük uğultu (fan, klima)
        assert g.process(b"x", 400, now=t) == []
        t += 0.1
    assert g.speech_threshold() > 1000
    assert g.process(b"a", 2200, now=t) == [] and g.process(b"b", 2200, now=t + 0.1)


def test_hallucination_filter():
    from jarvis.voice.echo import is_hallucination as h
    for t in ["Altyazı M.K.", "İzlediğiniz için teşekkürler.", "[Müzik]", "♪♪", "...", "Thanks for watching!"]:
        assert h(t), t
    for t in ["Spotify'ı aç", "evet", "teşekkürler Jarvis", "İstanbul'a kaç km var"]:
        assert not h(t), t
    assert h("Jarvis, bilgisayar, aç, kapat.", "Jarvis, bilgisayar, Arduino, Raspberry Pi, aç, kapat.")


def _quiet_gate(**kw):
    g = EchoGate(vad=True, **kw)
    t = 0.0
    for _ in range(60):
        g.process(b"n", 90, now=t)
        t += 0.1
    return g, t


def test_soft_speech_passes_but_hum_and_click_do_not():
    """v1.4.0 kısık sesi hiç geçirmiyordu ("bazen dinlemiyor")."""
    g, t = _quiet_gate()
    out = []
    for i, v in enumerate([260, 340, 290, 360, 300, 330]):
        out += g.process(b"k%d" % i, v, now=t + i * 0.1)
    assert b"k0" in out and b"k3" in out and out[-1] == b"k5"
    g, t = _quiet_gate()                      # fan/klima: düz uğultu konuşma değildir
    for i in range(120):
        assert g.process(b"h", 330, now=t + i * 0.1) == []
    assert g.speech_threshold() > 800
    g, t = _quiet_gate()                      # tek tık
    assert g.process(b"c", 3000, now=t) == [] and g.process(b"n", 90, now=t + 0.1) == []
    assert EchoGate(vad=True, sensitivity="high").min_speech < EchoGate(vad=True).min_speech
    assert EchoGate(vad=True, sensitivity="low").min_speech > EchoGate(vad=True).min_speech


def test_short_tail_when_echo_is_cancelled():
    g = EchoGate(vad=True)
    t = 0.0
    for _ in range(40):                       # kulaklık/yankı engelleyici: mikrofon yankı duymuyor
        g.process(b"e", 60, 6000, True, now=t)
        t += 0.1
    assert g.tail() < echo.TAIL_S and not g.guarded(t + g.tail() + 0.01)
    h = EchoGate(vad=True)
    t = 0.0
    for _ in range(40):                       # hoparlör: yankı var → tam kuyruk
        h.process(b"e", 2400, 6000, True, now=t)
        t += 0.1
    assert h.tail() == echo.TAIL_S


def test_recorder_keeps_short_words_drops_single_click(monkeypatch):
    from jarvis.voice.wake import WakeWord
    v, _ = _assistant(monkeypatch)
    v._running = True
    loud = np.full(WakeWord.FRAME, 2000, dtype=np.int16)
    quiet = np.zeros(WakeWord.FRAME, dtype=np.int16)
    n_sil = int(v.cfg.silence_seconds / (WakeWord.FRAME / 16000)) + 3

    def run(n_loud):
        while not v._q.empty():
            v._q.get_nowait()
        for f in [quiet] * 2 + [loud] * n_loud + [quiet] * n_sil:
            v._q.put(f)
        return v._record(100.0)
    assert len(run(2)) > 0        # "evet", "dur": ≈160 ms (v1.4.0 bunu atıyordu)
    assert len(run(1)) == 0       # tek tık


def test_echo_like_follows_speaker_envelope():
    g = EchoGate()
    outs = [3000, 7000, 5000, 9000, 4000, 8000, 6000, 9500]
    for o in outs:
        g._pairs.append((o * 0.9, o))
    assert g.echo_like()                       # mikrofon hoparlörü izliyor → yankı
    g._pairs.clear()
    for k, o in enumerate(outs):               # kullanıcı üstüne konuşuyor: zarf bağımsız
        g._pairs.append((14000 if k % 3 else 6000, o))
    assert not g.echo_like()
    g._pairs.clear()
    for o in [6000] * 8:                       # düz hoparlör: karar verilemez → yankı sayma
        g._pairs.append((5000, o))
    assert not g.echo_like()
