"""Sohbet geçmişi kalıcılığı: yeniden açılışta kaybolmamalı, Jarvis eski konuşmaları bulabilmeli."""

import asyncio

import pytest
import yaml

from jarvis.agent.core import history_for
from jarvis.agent.memory import Memory
from jarvis.config import load_config
from jarvis.llm.types import LLMResponse

from test_agent import make_agent


@pytest.mark.asyncio
async def test_upgrade_and_webagent_messages_survive_restart(tmp_path):
    agent, prov, bus, reg = make_agent(tmp_path, [LLMResponse(text="Alarm modülünü yazıyorum.")])
    await agent.handle("bana alarm modülü yap")
    # kendini geliştirme kendi oturumunda konuşur; kurulum uygulamayı yeniden başlatır
    await bus.emit("assistant_message", session="upgrade", final=True, text="Alarm hazır: 4 testin 4'ü geçti. Kurayım mı?")
    await bus.emit("upgrade_progress", id="x1", slug="alarm", request="alarm modülü", status="installed")
    await bus.emit("assistant_message", session="upgrade", final=True, text="Alarm kuruldu efendim.")
    await bus.emit("assistant_message", session="webagent", final=True, text="✅ Web ajanı: en ucuz fiyat 499 TL")
    agent.memory._db.close()

    mem = Memory(tmp_path / "mem.db")   # yeniden açılış
    texts = [t for _, t in mem.history("default", 50)]
    assert texts[0] == "bana alarm modülü yap"
    assert "[Kendini geliştirme] Alarm kuruldu efendim." in texts
    assert any(t.startswith("[Web ajanı]") for t in texts)
    assert any("alarm modülü" in f for _, f in mem.facts())
    found = mem.search_messages("ALARM kurulumu")
    assert found and "Alarm" in found[0][2]


@pytest.mark.asyncio
async def test_user_message_kept_when_turn_is_cancelled(tmp_path):
    agent, prov, bus, reg = make_agent(tmp_path, [])

    async def slow(*a, **k):
        await asyncio.sleep(10)
    prov.chat = slow
    task = asyncio.create_task(agent.handle("uzun bir iş yap"))
    await asyncio.sleep(0.05)
    agent.cancel()
    await task
    assert agent.memory.history("default") == [("user", "uzun bir iş yap"), ("assistant", "Görev durduruldu.")]


@pytest.mark.asyncio
async def test_history_sent_to_model_is_long_and_without_duplicate(tmp_path):
    script = [LLMResponse(text=f"cevap {i}") for i in range(25)]
    agent, prov, bus, reg = make_agent(tmp_path, script)
    for i in range(25):
        await agent.handle(f"soru {i}")
    msgs = prov.seen[-1][0]
    users = [m.content for m in msgs if m.role == "user"]
    assert users[-1] == "soru 24" and users.count("soru 24") == 1   # şimdiki söz bir kez
    assert "soru 5" in users    # 40 mesajlık pencere: eski 8 soru-cevap sınırı kalktı
    roles = [m.role for m in msgs[1:]]
    assert all(a != b for a, b in zip(roles, roles[1:]))   # ardışık aynı rol yok


def test_history_for_merges_and_marks_unanswered(tmp_path):
    mem = Memory(tmp_path / "m.db")
    mem.add_message("default", "assistant", "[Web ajanı] açılışta kalan not")
    mem.add_message("default", "user", "ilk soru")
    mem.add_message("default", "assistant", "ilk cevap")
    mem.add_message("default", "assistant", "[Kendini geliştirme] kuruldu")
    mem.add_message("default", "user", "kapanmadan önceki soru")      # yanıt yazılamadan kapandı
    mem.add_message("default", "user", "yeni soru")                    # şimdiki söz
    h = history_for(mem, "default", 40, "yeni soru")
    assert h[0] == ("user", "ilk soru")
    assert h[1][0] == "assistant" and "ilk cevap" in h[1][1] and "kuruldu" in h[1][1]
    assert h[2] == ("user", "kapanmadan önceki soru")
    assert h[3][0] == "assistant" and "yanıt veremedim" in h[3][1]
    assert all(c != "yeni soru" for _, c in h)


def test_search_messages_turkish_case(tmp_path):
    mem = Memory(tmp_path / "m.db")
    mem.add_message("default", "user", "İstanbul'daki ofis için ışık kontrolü")
    mem.add_message("default", "user", "başka bir şey")
    rows = mem.search_messages("istanbul IŞIK")
    assert len(rows) == 1 and "ofis" in rows[0][2]


def test_old_history_default_is_migrated(tmp_path):
    p = tmp_path / "config.yaml"
    p.write_text(yaml.safe_dump({"agent": {"history_turns": 16}}), encoding="utf-8")
    assert load_config(p).agent.history_turns == 40
    p.write_text(yaml.safe_dump({"agent": {"history_turns": 24}}), encoding="utf-8")
    assert load_config(p).agent.history_turns == 24   # kullanıcının bilinçli seçimi korunur
