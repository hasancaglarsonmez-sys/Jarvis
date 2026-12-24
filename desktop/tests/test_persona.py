"""Jarvis kişiliği + ev bilgileri: istemlere girer, sesle güncellenir, telefonla eşitlenir.
Ayrıca sohbet geçmişi zaman damgasıyla döner (telefon iki geçmişi birleştirebilsin diye)."""
import asyncio
import json
import re
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from jarvis.agent import persona, prompts
from jarvis.agent.events import EventBus
from jarvis.agent.memory import Memory
from jarvis.config import Config

PERSONA_JS = Path(__file__).parents[1] / "jarvis" / "ui" / "static" / "js" / "persona.js"


def test_persona_text_matches_phone():
    js = PERSONA_JS.read_text(encoding="utf-8")
    text = re.search(r"export const PERSONA = `(.*?)`;", js, re.S).group(1)
    assert text.replace("\\\\", "\\") == persona.PERSONA
    wit = json.loads(re.search(r"export const WIT = (\{.*?\});", js, re.S).group(1))
    assert wit == persona.WIT
    fields = json.loads(re.search(r"export const HOME_FIELDS = (\[.*?\]);\n", js, re.S).group(1))
    assert [tuple(f) for f in fields] == persona.HOME_FIELDS


def test_prompt_is_jarvis_not_generic_assistant():
    cfg = Config()
    cfg.agent.address = "patron"
    cfg.agent.wit = "az"
    cfg.agent.home.people = "ben\neşim Ayşe\nkedimiz Pamuk"
    cfg.agent.home.devices = "salon ışığı (Tuya)"
    p = prompts.build_system_prompt(agent_cfg=cfg.agent, facts=["Arduino Uno'su var"])
    assert p.startswith("## Kimliğin: J.A.R.V.I.S.")
    assert 'kullanıcıya "patron" de (her yanıtta en az bir kez)' in p and "Mizah dozu: az" in p
    assert '"Hemen, patron. Ses yüzde kırkta' in p and "{HITAP}" not in p
    # kişilik hatırlatması istemin EN SONUNDA (uzun araç talimatlarından ve geçmişten sonra)
    tail = p[p.rindex("## Son hatırlatma"):]
    assert 'HER yanıtta en az bir kez "patron"' in tail and "## Kullanıcı hakkında" not in tail
    assert "Google tarafından eğitilmiş" in p   # yasak cümle olarak geçer
    assert "- Evde yaşayanlar: ben / eşim Ayşe / kedimiz Pamuk" in p
    assert p.index("## Ev bilgileri") < p.index("## Kullanıcı hakkında hatırladıkların")
    live = prompts.build_system_prompt(agent_cfg=cfg.agent, base=prompts.LIVE, source="voice")
    assert "## Kimliğin: J.A.R.V.I.S." in live and "CANLI MODDASIN" in live and "Pamuk" in live
    assert live.rstrip().endswith("Önceki yanıtların bu üsluba uymadıysa bu yanıtta uy.")
    assert "İyi dostum, toplantınıza" in persona.persona_block("iyi dostum")
    # eski tek satırlık genel tarif kalmadı
    assert "Zeki, hızlı, sakin ve hafif esprili bir İngiliz uşak" not in prompts.CORE
    assert persona.home_block({}) == ""


def test_update_home_modes():
    h = persona.update_home({}, "people", "eşim Ayşe")
    h = persona.update_home(h, "people", "kedimiz Pamuk")
    h = persona.update_home(h, "people", "Kedimiz Pamuk")          # tekrar eklenmez
    assert h["people"] == "eşim Ayşe\nkedimiz Pamuk"
    assert persona.update_home(h, "people", "yalnız yaşıyorum", "replace")["people"] == "yalnız yaşıyorum"
    assert persona.update_home(h, "people", mode="clear")["people"] == ""
    with pytest.raises(ValueError, match="Bilinmeyen bölüm"):
        persona.update_home(h, "garage", "x")


def test_home_profile_tool_saves_config(tmp_path):
    from jarvis.agent.core import register_meta_tools
    from jarvis.tools.registry import Registry
    reg = Registry()
    register_meta_tools(reg, Memory(tmp_path / "m.db"))
    cfg = Config()
    cfg._path = tmp_path / "config.yaml"
    bus = EventBus()
    seen = []
    bus.subscribe(lambda ev: seen.append(ev))
    ctx = SimpleNamespace(cfg=cfg, bus=bus)
    fn = reg.tools["home_profile"].func
    assert "boş" in asyncio.run(fn(action="show", ctx=ctx))
    out = asyncio.run(fn(action="update", section="devices", text="Robot süpürge: Xiaomi", ctx=ctx))
    assert "Cihazlar" in out
    assert cfg.agent.home.devices == "Robot süpürge: Xiaomi"
    assert "Robot süpürge" in (tmp_path / "config.yaml").read_text(encoding="utf-8")
    assert any(e["type"] == "profile_changed" and e["profile"]["home"]["devices"] for e in seen)
    assert "Bilinmeyen bölüm" in asyncio.run(fn(action="update", section="x", text="y", ctx=ctx))


@pytest.fixture
def core(tmp_path, monkeypatch):
    monkeypatch.setenv("JARVIS_HOME", str(tmp_path))
    from jarvis.app import JarvisCore
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    return JarvisCore(cfg)


def test_profile_api_and_timed_history(core):
    from jarvis.server.api import create_app
    app = create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    remote = TestClient(app, client=("192.168.1.50", 5000))
    code = local.get("/api/pair/code").json()["code"]
    token = remote.post("/api/pair", json={"code": code, "device_name": "iPhone"}).json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    assert remote.get("/api/profile").status_code == 401
    p = remote.get("/api/profile", headers=h).json()
    assert p["address"] == "efendim" and set(p["home"]) == set(persona.HOME_KEYS)
    r = remote.put("/api/profile", headers=h, json={"address": "  ", "wit": "çok", "home": {"about": "3+1 daire", "evil": "x"}})
    assert r.status_code == 200
    p = r.json()
    assert p["address"] == "efendim" and p["wit"] == "çok" and p["home"]["about"] == "3+1 daire" and "evil" not in p["home"]
    assert core.cfg.agent.home.about == "3+1 daire"
    assert remote.put("/api/profile", headers=h, json={"wit": "abartı"}).json()["wit"] == "çok"
    # geçmiş zaman damgalı
    core.memory.add_message("default", "user", "alarm modülü kuralım")
    core.memory.add_message("default", "assistant", "Kurdum.")
    hist = remote.get("/api/history?limit=10", headers=h).json()
    assert [x["text"] for x in hist] == ["alarm modülü kuralım", "Kurdum."]
    assert all(x["t"] > 1_600_000_000_000 for x in hist)


def test_phone_conversations_sync_to_pc_memory(core):
    """Telefonda (Canlı Mod / PC'siz) geçen konuşma PC'nin hafızasına yazılır; tekrar gönderilirse çoğalmaz."""
    from jarvis.server.api import create_app
    app = create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    remote = TestClient(app, client=("192.168.1.50", 5000))
    code = local.get("/api/pair/code").json()["code"]
    h = {"Authorization": "Bearer " + remote.post("/api/pair", json={"code": code, "device_name": "iPhone"}).json()["token"]}
    assert remote.post("/api/history", json={"items": []}).status_code == 401
    core.memory.add_message("default", "user", "PC'de yazdığım söz")
    import time as _t
    t0 = int((_t.time() - 600) * 1000)   # telefonda 10 dk önce konuşulmuş
    items = [{"role": "user", "text": "Canlı modda: kedimizin adı Pamuk", "t": t0},
             {"role": "assistant", "text": "Not ettim, efendim.", "t": t0 + 1500},
             {"role": "system", "text": "yok sayılır"}, {"role": "user", "text": "  "}]
    assert remote.post("/api/history", headers=h, json={"items": items}).json()["added"] == 2
    assert remote.post("/api/history", headers=h, json={"items": items}).json()["added"] == 0   # çoğalmaz
    hist = remote.get("/api/history?limit=10", headers=h).json()
    assert [x["text"] for x in hist] == ["Canlı modda: kedimizin adı Pamuk", "Not ettim, efendim.", "PC'de yazdığım söz"]
    assert abs(hist[0]["t"] - t0) < 5
    # PC'deki ajan da görür (zaman sırasıyla)
    assert core.memory.history("default", 3)[0] == ("user", "Canlı modda: kedimizin adı Pamuk")
    found = remote.get("/api/history/search", params={"q": "pamuk"}, headers=h).json()
    assert found and found[0]["text"].startswith("Canlı modda")
    r = remote.post("/api/memory", headers=h, json={"text": "Kedinin adı Pamuk"})
    assert r.status_code == 200 and any(f["text"] == "Kedinin adı Pamuk" for f in remote.get("/api/memory", headers=h).json())
    assert remote.post("/api/memory", headers=h, json={"text": " "}).status_code == 400
