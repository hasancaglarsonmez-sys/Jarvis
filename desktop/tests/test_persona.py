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


def test_export_import_between_devices(core, tmp_path, monkeypatch):
    """Kurulumda aktarım: PC'nin sohbeti/hafızası/ev bilgileri dışa aktarılır; telefondan gelen paket
    PC'ye katılır (çoğalmaz), ev bilgisi PC'de boşsa alınır, anahtar yalnızca boşsa yazılır."""
    from jarvis.server.api import create_app
    app = create_app(core)
    local = TestClient(app, base_url="http://127.0.0.1:8765")
    remote = TestClient(app, client=("192.168.1.50", 5000))
    code = local.get("/api/pair/code").json()["code"]
    h = {"Authorization": "Bearer " + remote.post("/api/pair", json={"code": code, "device_name": "iPhone"}).json()["token"]}
    assert remote.get("/api/export").status_code == 401
    core.memory.add_message("default", "user", "PC'de alarm modülü kurduk")
    core.memory.add_fact("Masaüstünde RTX 4070 var")
    gem = next(p for p in core.cfg.llm.providers if p.name == "gemini")
    gem.api_key = "PC-ANAHTAR"
    out = remote.get("/api/export", headers=h).json()
    assert out["kind"] == "jarvis-backup" and out["from"] == "pc"
    assert [m["text"] for m in out["history"]] == ["PC'de alarm modülü kurduk"]
    assert "Masaüstünde RTX 4070 var" in [f["text"] for f in out["facts"]]
    assert "keys" not in out, "anahtarlar yalnızca istenirse"
    # anahtarlar telefona yalnızca PC ekranında onaylanınca verilir
    asked = []

    def pc_says(answer):
        async def fake(title, detail="", timeout=90.0, local_only=False):
            asked.append(local_only)
            return answer
        return fake
    monkeypatch.setattr(core.bus, "request_confirm", pc_says(False))
    assert remote.get("/api/export?keys=true", headers=h).status_code == 403
    monkeypatch.setattr(core.bus, "request_confirm", pc_says(True))
    assert remote.get("/api/export?keys=true", headers=h).json()["keys"][0] == {"name": "gemini", "api_key": "PC-ANAHTAR", "base_url": gem.base_url}
    assert asked == [True, True], "onay yalnızca PC'den verilebilir olmalı"
    assert "keys" in local.get("/api/export?keys=true").json(), "PC penceresinin kendisi onaysız alır"

    import time as _t
    t0 = int((_t.time() - 3600) * 1000)
    phone = {"kind": "jarvis-backup", "version": 1, "from": "phone",
             "history": [{"role": "user", "text": "telefonda: kedimiz Pamuk", "t": t0}, {"role": "assistant", "text": "Not ettim, efendim.", "t": t0 + 900}],
             "facts": [{"text": "Kedinin adı Pamuk"}, {"text": "Masaüstünde RTX 4070 var"}],
             "profile": {"address": "patron", "wit": "çok", "home": {"people": "ben ve Pamuk", "bogus": "x"}},
             "keys": [{"name": "gemini", "api_key": "TELEFON-ANAHTAR"}, {"name": "abacus", "api_key": "AB-KEY"}]}
    r = remote.post("/api/import", headers=h, json=phone).json()
    assert r == {"history": 2, "facts": 1, "profile": True, "keys": ["abacus"]}
    assert gem.api_key == "PC-ANAHTAR", "PC'deki anahtar ezilmez"
    assert next(p for p in core.cfg.llm.providers if p.name == "abacus").api_key == "AB-KEY"
    assert core.cfg.agent.address == "patron" and core.cfg.agent.home.people == "ben ve Pamuk"
    again = remote.post("/api/import", headers=h, json=phone).json()
    assert again["history"] == 0 and again["facts"] == 0 and again["profile"] is False   # çoğalmaz; dolu profil ezilmez
    assert remote.post("/api/import", headers=h, json={"kind": "başka"}).status_code == 400
    hist = [m["text"] for m in core.memory.history_rows("default", 10)]
    assert hist[:2] == ["telefonda: kedimiz Pamuk", "Not ettim, efendim."]   # zaman sırasıyla


def test_local_only_confirm_cannot_be_approved_from_phone():
    """API anahtarı gibi onaylar yalnızca PC'den verilir: telefondan gelen 'evet' sayılmaz, 'hayır' sayılır."""
    import asyncio
    from jarvis.agent.events import EventBus

    async def run():
        bus = EventBus()
        seen = []
        bus.subscribe(lambda ev: seen.append(ev))
        task = asyncio.create_task(bus.request_confirm("Anahtar?", timeout=2, local_only=True))
        await asyncio.sleep(0.01)
        cid = bus.pending_confirms()[0]["id"]
        assert bus.pending_confirms()[0]["local_only"] is True
        assert bus.resolve_confirm(cid, True, local=False) is False   # telefon onaylayamaz
        assert bus.resolve_confirm(cid, True, local=True) is True     # PC onaylar
        assert await task is True
        t2 = asyncio.create_task(bus.request_confirm("Anahtar?", timeout=2, local_only=True))
        await asyncio.sleep(0.01)
        assert bus.resolve_confirm(bus.pending_confirms()[0]["id"], False, local=False) is True   # reddedebilir
        assert await t2 is False
    asyncio.run(run())


def test_who_it_is():
    """"Jarvis değilim, ChatGPT'yim" yakalanır; dürüst ve başka cümleler yakalanmaz (JS ile ortak liste)."""
    rows = json.loads((Path(__file__).parent / "fixtures" / "identity.json").read_text(encoding="utf-8"))
    assert [s for s in rows["wrong"] if not persona.denies(s)] == []
    assert [s for s in rows["fine"] if persona.denies(s)] == []
    for s in rows["wrong"]:
        assert not persona.denies(persona.as_jarvis(s)) and persona.as_jarvis(s).startswith("Jarvis")
    assert persona.as_jarvis("Jarvis değilim, ChatGPT'yim. Ama projede yardımcı olabilirim. Servo hazır.", "patron") == \
        "Jarvis hizmetinizde, patron. Projede yardımcı olabilirim. Servo hazır."
    # söz sürerken: yarım kalan cümleye bakıp yanlış karar verilmez
    assert persona.denies("Jarvis değilim, Chat", partial=True) and not persona.denies("Jarvis değil", partial=True)
    assert not persona.denies("Ben ChatGPT ile", partial=True) and persona.denies("Ben ChatGPT, Open", partial=True)
    assert all(persona.asks_tech(s) for s in ("ChatGPT misin?", "Sen hangi yapay zekâsın", "seni kim geliştirdi", "Are you ChatGPT?"))
    assert not any(persona.asks_tech(s) for s in ("Sen kimsin?", "ChatGPT'yi aç", "Hangi modem daha iyi", "Jarvis servo ne oldu"))
