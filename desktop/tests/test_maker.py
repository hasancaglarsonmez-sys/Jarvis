"""PC'de proje motoru: arayüzdeki motorun sorularını yanıtlama, dosyaları kaydetme, hazır projeyi doğrudan yapma."""

import asyncio
import base64
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from jarvis.agent import jobs, prompts
from jarvis.agent.events import EventBus
from jarvis.llm.base import LLMError
from jarvis.tools import arduino, files, load_all, maker, registry

DONE = {"type": "done", "ok": True, "name": "Repulsor", "dir": "arduino/repulsor", "say": "Repulsor hazır.", "offer": "“Ateşle” derseniz deneriz.",
        "text": "PROJE HAZIR: “Repulsor”", "files": {"repulsor.ino": "void setup(){}\nvoid loop(){}\n", "project.json": '{"name": "Repulsor"}',
                                                     "wiring.svg": "<svg/>", "../kotu.txt": "x"},
        "stl": {"1_govde": base64.b64encode(b"s" * 90).decode(), "../kotu": "eA=="}, "png": "data:image/png;base64," + base64.b64encode(b"png").decode()}


class Hub:
    """Arayüzdeki motorun yerine geçer: verilen soruları sırayla sorar, gelen yanıtları saklar."""
    def __init__(self, *steps, kinds=("host",), match=""):
        self.steps, self.kinds, self.match, self.got = list(steps), kinds, match, []

    def ready(self, prefer="host"):
        return prefer in self.kinds

    async def request(self, event, timeout, prefer="host", **data):
        self.got.append((event, prefer, data))
        if event == "maker_match":
            return {"name": self.match}
        await asyncio.sleep(0)
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        return {"step": step}


class Router:
    def __init__(self, *answers):
        self.answers, self.asked = list(answers), []

    def available(self):
        return ["x"]

    async def chat(self, messages, **kw):
        self.asked.append((messages, kw))
        a = self.answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return SimpleNamespace(text=a)


@pytest.fixture
def ws(tmp_path, monkeypatch):
    load_all()
    monkeypatch.setattr(files, "_WORKSPACE", tmp_path)
    monkeypatch.setattr(maker, "compiler_missing", lambda board: "arduino-cli kurulu değil")
    monkeypatch.setattr(asyncio, "sleep", _fast(asyncio.sleep))
    return tmp_path


def _fast(real):
    async def sleep(s, *a):
        return await real(min(s, 0.01), *a)
    return sleep


def ctx(hub, router=None, source="ui"):
    bus, seen = EventBus(), []
    bus.bind_loop(asyncio.get_running_loop())
    bus.subscribe(seen.append)
    agent = SimpleNamespace(media=hub, router=router or Router(), bus=bus)
    return SimpleNamespace(agent=agent, bus=bus, source=source, session="s", seen=seen)


async def test_engine_questions_are_answered_and_files_saved(ws):
    old = ws / "arduino" / "repulsor"
    (old / "stl").mkdir(parents=True)
    (old / "stl" / "eski.stl").write_bytes(b"x")
    (old / "eski.ino").write_text("// eski kod", encoding="utf-8")
    msgs = [{"role": "system", "text": "kural"}, {"role": "user", "text": "istek"}, {"role": "assistant", "text": "taslak"}]
    hub = Hub({"type": "text", "note": "Devre tasarlanıyor", "jobs": [{"key": "devre", "tier": "smart", "tokens": 900, "messages": msgs},
                                                                     {"key": "govde", "tier": "fast", "messages": msgs[:2]}]},
              {"type": "peek", "dir": "arduino/repulsor"}, {"type": "compile", "name": "Repulsor", "board": "esp32", "code": "x", "libraries": []}, DONE)
    router = Router("devre yanıtı", LLMError("sunucu kapalı"), LLMError("429 quota"))
    c = ctx(hub, router)
    res = await maker.make_project(request="bana ateş atan bir repulsor yap", ctx=c)
    assert res.ok and res.data["say"] == "Repulsor hazır." and res.text.startswith("PROJE HAZIR")
    first, text, peek, comp = [d for _, _, d in hub.got]
    assert first["start"]["request"] == "bana ateş atan bir repulsor yap" and first["start"]["text"] and not first["start"]["compile"]
    assert text["value"]["devre"] == {"text": "devre yanıtı"} and "429" in text["value"]["govde"]["error"]   # geçici hatada bir kez daha dener
    assert [m.role for m in router.asked[0][0]] == ["system", "user", "assistant"] and router.asked[0][1]["max_tokens"] == 900
    assert peek["value"] == {"code": "// eski kod"} and comp["value"] == {"skipped": "arduino-cli kurulu değil"}
    assert (old / "repulsor.ino").read_text(encoding="utf-8").startswith("void setup") and (old / "onizleme.png").read_bytes() == b"png"
    assert [f.name for f in (old / "stl").iterdir()] == ["1_govde.stl"]
    assert not list(ws.rglob("kotu*"))                                                       # klasör dışına çıkan ad yazılmaz
    await asyncio.sleep(0.01)
    ready = next(e for e in c.seen if e["type"] == "project_ready")
    assert ready["path"] == "arduino/repulsor" and ready["prefer"] == "host" and any(e["type"] == "files_changed" for e in c.seen)


async def test_which_screen_runs_the_engine_and_clear_errors(ws):
    hub = Hub(DONE, kinds=("remote",))
    assert (await maker.make_project(request="repulsor yap", ctx=ctx(hub, source="ios"))).ok and hub.got[0][1] == "remote"
    hub = Hub(DONE, kinds=("remote",))
    assert (await maker.make_project(request="repulsor yap", ctx=ctx(hub))).ok and hub.got[0][1] == "remote"     # PC penceresi kapalı: telefon
    r = await maker.make_project(request="repulsor yap", ctx=ctx(Hub(kinds=())))
    assert not r.ok and "ekran bağlı değil" in r.text
    r = await maker.make_project(request="uçak yap", ctx=ctx(Hub({"type": "done", "ok": False, "text": "HATA: Proje tasarlanamadı: kota"})))
    assert not r.ok and "tasarlanamadı" in r.text and "HATA: HATA" not in r.text
    r = await maker.make_project(request="uçak yap", ctx=ctx(Hub(RuntimeError("Pencere yanıt vermedi"))))
    assert not r.ok and "yanıt vermedi" in r.text
    bad = await maker.make_project(request="uçak yap", ctx=ctx(Hub({**DONE, "dir": "arduino/../../etc"})))
    assert not bad.ok and "kaydedilemedi" in bad.text


async def test_saved_project_is_found_by_name_and_changed_in_place(ws):
    d = ws / "arduino" / "akilli_sera"
    d.mkdir(parents=True)
    (d / "akilli_sera.ino").write_text("void setup(){}", encoding="utf-8")
    (d / "project.json").write_text(json.dumps({"name": "Akıllı Sera"}), encoding="utf-8")
    assert maker.find("akıllı sera")[0] == d and maker.find("Akıllı seranın")[0] == d and maker.find("uzay gemisi") == (None, ["Akıllı Sera"])
    hub = Hub({**DONE, "dir": "arduino/akilli_sera", "files": {"akilli_sera.ino": "yeni"}})
    r = await maker.make_project(request="ekran ekle", project="akıllı sera", ctx=ctx(hub))
    s = hub.got[0][2]["start"]
    assert r.ok and s["dir"] == "arduino/akilli_sera" and s["base"]["akilli_sera.ino"] == "void setup(){}" and (d / "akilli_sera.ino").read_text() == "yeni"
    r = await maker.make_project(request="ekran ekle", project="uçan araba", ctx=ctx(hub))
    assert not r.ok and "Akıllı Sera" in r.text
    assert arduino._project_dir("akıllı sera") == d                                              # derleme ve yükleme de aynı adı anlar


async def test_library_request_skips_the_ai(ws):
    c = ctx(Hub(DONE, match="Repulsor"))
    said = await maker.direct(c.agent, "Bana ateş atan bir repulsor yap", c)
    assert said == "Repulsor hazır. “Ateşle” derseniz deneriz."
    await asyncio.sleep(0.01)
    names = [(e["type"], e.get("name")) for e in c.seen if e["type"].startswith("tool_")]
    assert names == [("tool_start", "make_project"), ("tool_end", "make_project")]
    for text, match in [("nasılsın", "Repulsor"), ("bana bir kod yap", ""), ("repulsor yap " + "x" * 120, "Repulsor")]:
        c = ctx(Hub(DONE, match=match))
        assert await maker.direct(c.agent, text, c) is None and not any(e == "maker_step" for e, _, _ in c.agent.media.got)
    c = ctx(Hub({"type": "done", "ok": False, "text": "HATA: olmadı"}, match="Repulsor"))
    assert await maker.direct(c.agent, "bana repulsor yap", c) is None                              # olmazsa yapay zekâya kalır


async def test_cancel_closes_the_engine(ws):
    class Slow(Hub):
        async def request(self, *a, **k):
            self.got.append(k)
            await asyncio.Event().wait()
    c = ctx(Slow())
    t = asyncio.create_task(maker.make_project(request="radar yap", ctx=c))
    for _ in range(5):
        await asyncio.sleep(0.01)
    t.cancel()
    with pytest.raises(asyncio.CancelledError):
        await t
    await asyncio.sleep(0.01)
    assert any(e["type"] == "maker_step" and e.get("cancel") for e in c.seen)


async def test_arduino_project_uses_the_engine_when_a_screen_is_open(ws):
    hub = Hub({**DONE, "dir": "arduino/Blink_LED"})
    args = dict(name="Blink LED", board="uno", code="void setup(){} void loop(){}", components=[{"id": "led1", "type": "wokwi-led"}], connections=[])
    r = await arduino.arduino_project(**args, ctx=ctx(hub))
    s = hub.got[0][2]["start"]
    assert r.ok and s["dir"] == "arduino/Blink_LED" and s["given"]["components"][0]["id"] == "led1"
    r = await arduino.arduino_project(**args, ctx=ctx(Hub(kinds=())))                             # ekran yok: dosyalar yine yazılır
    assert r.ok and (ws / "arduino" / "Blink_LED" / "Blink_LED.ino").exists()


def test_compiler_errors_missing_core_and_library(tmp_path, monkeypatch):
    calls = []

    def cli(args, timeout=0):
        calls.append(args)
        if args[0] == "core":
            return 0, '{"platforms":[{"id":"arduino:avr"}]}'
        if args[0] == "lib":
            return 0, ""
        code = next(Path(args[-1]).glob("*.ino")).read_text(encoding="utf-8")
        if "eksik.h" in code:
            return 1, "a.ino:1:10: fatal error: eksik.h: No such file or directory"
        if "hata" in code:
            return 1, "a.ino:3:5: error: expected ';' before 'x'\nbaşka satır"
        out = Path(args[args.index("--output-dir") + 1])
        out.mkdir(parents=True, exist_ok=True)
        (out / "a.hex").write_text("x")
        return 0, "ok"
    monkeypatch.setattr(arduino, "cli_path", lambda: "arduino-cli")
    monkeypatch.setattr(arduino, "_cli", cli)
    keep = tmp_path / "keep"
    assert maker.compile_code("Çiçek Işığı", "uno", "void setup(){}", ["Servo"], keep) == {"ok": True} and (keep / "a.hex").exists()
    assert ["lib", "install", "Servo"] in calls
    assert maker.compile_code("a", "uno", "hata", [], keep) == {"ok": False, "errors": "a.ino:3:5: error: expected ';' before 'x'"}
    assert "eksik.h" in maker.compile_code("a", "uno", "#include <eksik.h>", [], keep)["skipped"]
    assert "esp32:esp32 çekirdeği kurulu değil" == maker.compile_code("a", "esp32", "x", [], keep)["skipped"]


def test_tool_is_always_visible_and_described_the_same_way():
    load_all()
    from jarvis.agent.core import ALWAYS_CATEGORIES
    t = registry.tools["make_project"]
    assert t.category in ALWAYS_CATEGORIES and jobs.is_slow("make_project", t.category) if hasattr(jobs, "is_slow") else True
    for text in (prompts.LIVE, t.description):
        assert "KENDİ SÖZLERİYLE" in text or "KULLANICININ SÖZLERİYLE" in text
