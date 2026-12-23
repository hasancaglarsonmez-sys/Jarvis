"""Kendini geliştirme: üret → doğrula → arayüz testleri → 'Kurayım mı?' → onayla kur."""
import asyncio
import shutil
from pathlib import Path

import pytest

from jarvis.agent.events import EventBus
from jarvis.config import Config
from jarvis.upgrade import Upgrader, list_installed, slugify, validate

FIX = Path(__file__).parent / "fixtures" / "habit"


class FakeCore:
    def __init__(self):
        self.bus = EventBus()
        self.cfg = Config()
        self.router = None


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    import jarvis.upgrade as up
    monkeypatch.setattr(up, "data_dir", lambda: tmp_path)
    return tmp_path


def test_slug_and_fixture_validates(home):
    assert slugify("Sağ üst köşeye alışkanlık takipçisi!") == "sag-ust-koseye-aliskanlik-takipcisi"
    manifest, problems = validate(FIX)
    assert problems == [] and manifest["position"] == "top-right"


async def _flow(home, approve: bool, results):
    core = FakeCore()
    core.bus.bind_loop(asyncio.get_running_loop())
    upg = Upgrader(core)
    upg.clients = 1

    async def fake_gen(job, prompt, fix=False):
        job.engine = "test"
        for f in FIX.iterdir():
            shutil.copy(f, job.folder / f.name)
    upg._generate = fake_gen
    events = []

    async def on(ev):
        events.append(ev)
        if ev["type"] == "upgrade_test_request":
            assert set(ev["files"]) == {"manifest.json", "widget.js", "widget.css", "test.js"}
            upg.submit_results(ev["id"], results)
        if ev["type"] == "confirm_request":
            assert "Kurayım mı?" in ev["title"]
            core.bus.resolve_confirm(ev["id"], approve)
    core.bus.subscribe(on)
    job = upg.start("sağ üst köşeye alışkanlık takipçisi", "habit")
    for _ in range(200):
        await asyncio.sleep(0.01)
        if job.status in ("installed", "rejected", "failed"):
            break
    return job, events


async def test_upgrade_installs_only_after_approval(home):
    ok = [{"name": f"t{i}", "ok": True} for i in range(7)]
    job, events = await _flow(home, True, ok)
    assert job.status == "installed"
    msgs = [e["text"] for e in events if e["type"] == "assistant_message"]
    assert any("7 testin 7'i geçti. Kurayım mı?" in m for m in msgs)
    assert any(e["type"] == "extensions_changed" for e in events)
    assert [m["slug"] for m in list_installed()] == ["habit"]


async def test_upgrade_rejected_is_not_installed(home):
    job, events = await _flow(home, False, [{"name": "t", "ok": True}])
    assert job.status == "rejected" and list_installed() == []


async def test_upgrade_failing_tests_never_asks(home):
    bad = [{"name": "seri", "ok": False, "error": "1 ≠ 0"}]
    job, events = await _flow(home, True, bad)
    assert job.status == "failed"
    assert not any(e["type"] == "confirm_request" for e in events)
    assert list_installed() == []
    from jarvis.upgrade import load_lessons
    assert any("seri: 1 ≠ 0" in x for x in load_lessons())   # başarısızlık ders olarak saklanır


async def test_upgrade_without_ui_fails_clearly(home):
    core = FakeCore()
    upg = Upgrader(core)

    async def fake_gen(job, prompt, fix=False):
        for f in FIX.iterdir():
            shutil.copy(f, job.folder / f.name)
    upg._generate = fake_gen
    job = upg.start("x", "x")
    for _ in range(100):
        await asyncio.sleep(0.01)
        if job.status == "failed":
            break
    assert job.status == "failed" and "arayüzü açık" in job.message + str(job.public())


def _repo(tmp_path):
    import subprocess
    top = tmp_path / "repo"
    (top / "desktop" / "tests").mkdir(parents=True)
    (top / "desktop" / "calc.py").write_text("def add(a, b):\n    return a + b\n")
    (top / "desktop" / "tests" / "test_calc.py").write_text(
        "import sys, pathlib\nsys.path.insert(0, str(pathlib.Path(__file__).parents[1]))\n"
        "from calc import add\n\ndef test_add():\n    assert add(2, 3) == 5\n")
    g = ["git", "-c", "user.name=t", "-c", "user.email=t@t"]
    subprocess.run(g + ["init", "-q", "-b", "main"], cwd=top, check=True)
    subprocess.run(g + ["add", "-A"], cwd=top, check=True)
    subprocess.run(g + ["commit", "-qm", "ilk"], cwd=top, check=True)
    return top


async def _source_flow(home, monkeypatch, approve, body):
    import jarvis.upgrade as up
    top = _repo(home)
    monkeypatch.setattr(up, "source_checkout", lambda: (top, "desktop"))
    core = FakeCore()
    core.bus.bind_loop(asyncio.get_running_loop())
    upg = Upgrader(core)
    upg._claude = lambda: object()

    async def fake_src(job, claude, prompt):
        (job.folder / "desktop" / "calc.py").write_text(body)
        (job.folder / "desktop" / "tests" / "test_mul.py").write_text(
            "import sys, pathlib\nsys.path.insert(0, str(pathlib.Path(__file__).parents[1]))\n"
            "from calc import mul\n\ndef test_mul():\n    assert mul(2, 3) == 6\n")
    upg._gen_source = fake_src
    events = []

    async def on(ev):
        events.append(ev)
        if ev["type"] == "confirm_request":
            assert "Kurayım mı?" in ev["title"]
            core.bus.resolve_confirm(ev["id"], approve)
    core.bus.subscribe(on)
    job = upg.start("çarpma ekle", "mul", mode="source")
    for _ in range(3000):
        await asyncio.sleep(0.02)
        if job.finished:  # geçici çalışma ağacı temizliği de bitti
            break
    return top, job, events, upg


GOOD = "def add(a, b):\n    return a + b\n\n\ndef mul(a, b):\n    return a * b\n"


async def test_source_upgrade_merges_after_approval_and_rolls_back(home, monkeypatch):
    top, job, events, upg = await _source_flow(home, monkeypatch, True, GOOD)
    assert job.status == "installed", job.message
    assert "def mul" in (top / "desktop" / "calc.py").read_text()
    msgs = [e["text"] for e in events if e["type"] == "assistant_message"]
    assert any("2 testin 2'i geçti. Kurayım mı?" in m for m in msgs)
    assert not (home / "upgrade_src" / job.folder.name).exists()  # geçici çalışma ağacı silindi
    assert "geri alındı" in upg.rollback_source()
    assert "def mul" not in (top / "desktop" / "calc.py").read_text()


async def test_source_upgrade_rejected_or_failing_never_merges(home, monkeypatch):
    top, job, events, _ = await _source_flow(home, monkeypatch, False, GOOD)
    assert job.status == "rejected" and "def mul" not in (top / "desktop" / "calc.py").read_text()


async def test_source_upgrade_failing_tests_not_offered(home, monkeypatch):
    bad = "def add(a, b):\n    return a + b\n\n\ndef mul(a, b):\n    return a + b\n"
    top, job, events, _ = await _source_flow(home, monkeypatch, True, bad)
    assert job.status == "failed"
    assert not any(e["type"] == "confirm_request" for e in events)
    assert "def mul" not in (top / "desktop" / "calc.py").read_text()


async def test_update_existing_keeps_files_bumps_version_previews_and_learns(home):
    """Kurulu uzantı aynı slug ile istenirse: mevcut dosyalar üzerinde güncellenir, plan çıkarılır,
    sürüm yükselir, kurmadan önce önizleme gönderilir, düzeltme gerektiren hata ders olarak saklanır."""
    import json as _json
    from jarvis import upgrade as up
    core = FakeCore()
    core.bus.bind_loop(asyncio.get_running_loop())
    prompts = []

    class Router:
        async def chat(self, msgs, **kw):
            prompts.append(msgs[-1].content if hasattr(msgs[-1], "content") else str(msgs[-1]))
            return type("R", (), {"text": "- sayaç büyüsün\n- 6 test"})()
    core.router = Router()
    upg = Upgrader(core)
    upg.clients = 1
    target = up.ext_root() / "habit"
    shutil.copytree(FIX, target)
    seen_base = {}
    gen_prompts = []

    async def fake_gen(job, prompt, fix=False):
        gen_prompts.append(prompt)
        if not seen_base:
            seen_base.update(up.read_files(job.folder))
        js = (job.folder / "widget.js").read_text(encoding="utf-8")
        (job.folder / "widget.js").write_text(js + "\n// büyük sayaç\n", encoding="utf-8")
    upg._generate = fake_gen
    calls = {"n": 0}
    events = []

    async def on(ev):
        events.append(ev)
        if ev["type"] == "upgrade_test_request":
            calls["n"] += 1
            res = [{"name": "sayaç", "ok": calls["n"] > 1, "error": "öğe bulunamadı: .jx-big"}]
            upg.submit_results(ev["id"], res + [{"name": f"t{i}", "ok": True} for i in range(5)])
        if ev["type"] == "confirm_request":
            assert "güncelleme v1.0.0 → v1.1.0: manifest.json (version), widget.js (+" in ev["detail"], ev["detail"]
            core.bus.resolve_confirm(ev["id"], True)
    core.bus.subscribe(on)
    job = upg.start("alışkanlık takipçisindeki sayacı büyüt", "habit")
    for _ in range(300):
        await asyncio.sleep(0.01)
        if job.status in ("installed", "rejected", "failed"):
            break
    assert job.status == "installed", job.message
    assert seen_base["widget.js"] == (FIX / "widget.js").read_text(encoding="utf-8")   # mevcut kod üzerinde
    assert "GÜNCELLE" in gen_prompts[0] and "TASARIM PLANI" in gen_prompts[0] and "sayaç büyüsün" in gen_prompts[0]
    assert "KURULU bir uzantının güncellemesi" in prompts[0]
    prev = [e for e in events if e["type"] == "upgrade_preview"]
    assert prev and prev[0]["files"]["widget.js"].endswith("// büyük sayaç\n")
    old_v = _json.loads((FIX / "manifest.json").read_text(encoding="utf-8"))["version"]
    new_v = _json.loads((target / "manifest.json").read_text(encoding="utf-8"))["version"]
    assert up.bump_version(new_v, old_v) == new_v and new_v != old_v
    assert any("güncellendi" in e.get("text", "") for e in events if e["type"] == "assistant_message")
    assert any(".jx-big" in x for x in up.load_lessons())
    assert "DAHA ÖNCEKİ İŞLERDE" in up.lessons_block()
    assert upg.rollback("habit") and "// büyük sayaç" not in (target / "widget.js").read_text(encoding="utf-8")


def test_lessons_dedupe_and_version_bump(home):
    from jarvis import upgrade as up
    up.add_lessons(["widget.js Jarvis.register çağırmıyor", "seri: 1 ≠ 0"])
    up.add_lessons(["widget.js Jarvis.register çağırmıyor", "seri: 2 ≠ 0"])
    assert len(up.load_lessons()) == 2
    assert up.bump_version("1.0.0", "1.0.0") == "1.1.0" and up.bump_version("2.0.0", "1.3.0") == "2.0.0"
    assert up.bump_version("", "1.2.5") == "1.3.0"
