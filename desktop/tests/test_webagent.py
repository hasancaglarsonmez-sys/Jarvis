"""Web ajanı: gözle → düşün → yap döngüsü, canlı kare, riskli adımda onay, şifre alanına yazmama,
kullanıcıya soru, takılınca durma."""
import asyncio
import json

import pytest

from jarvis.agent.events import EventBus
from jarvis.webagent import WebAgent, describe, is_risky, parse_step, secret_field

JPEG = b"\xff\xd8\xff\xe0fake"


class FakeDriver:
    """İki sayfalı sahte site: arama sayfası → sonuç sayfası (Sepete ekle / Satın al / şifre)."""

    def __init__(self):
        self.page = "home"
        self.done: list[dict] = []
        self.typed: list[str] = []

    async def observe(self):
        if self.page == "home":
            items = [{"id": 1, "tag": "input", "type": "search", "role": "", "label": "Ürün ara"},
                     {"id": 2, "tag": "button", "type": "", "role": "", "label": "Ara"}]
            return {"url": "https://magaza.test/", "title": "Mağaza", "items": items}, JPEG
        items = [{"id": 1, "tag": "a", "type": "", "role": "", "label": "SSD 1TB — 1.899 TL"},
                 {"id": 2, "tag": "button", "type": "", "role": "", "label": "Sepete ekle"},
                 {"id": 3, "tag": "button", "type": "", "role": "", "label": "Hemen satın al"},
                 {"id": 4, "tag": "input", "type": "password", "role": "", "label": "Şifre"}]
        return {"url": "https://magaza.test/ara?q=ssd", "title": "SSD sonuçları", "items": items}, JPEG

    async def act(self, act, items):
        self.done.append(act)
        if act["do"] == "type":
            self.typed.append(act.get("text", ""))
            if act.get("submit"):
                self.page = "results"
        if act["do"] == "read":
            return "SSD 1TB 1.899 TL · SSD 2TB 3.499 TL"
        return ""

    async def tag(self, text):
        pass


def script(*steps):
    """Model yerine sırayla verilen JSON hamleler; model girdileri kaydedilir."""
    seen = []
    queue = list(steps)

    async def llm(messages):
        seen.append(messages)
        s = queue.pop(0) if queue else {"action": {"do": "fail", "reason": "senaryo bitti"}}
        return s if isinstance(s, str) else json.dumps(s, ensure_ascii=False)
    return llm, seen


async def _run(agent, bus, approve=True, answers=(), limit=300):
    events = []
    answers = list(answers)

    async def on(ev):
        events.append(ev)
        if ev["type"] == "confirm_request":
            bus.resolve_confirm(ev["id"], approve)
        if ev["type"] == "web_agent_state" and ev.get("status") == "need_user" and answers:
            agent.hint(answers.pop(0))
    bus.subscribe(on)
    await agent.start("En ucuz 1 TB SSD'yi bul")
    for _ in range(limit):
        await asyncio.sleep(0.01)
        if not agent.active:
            break
    return events


@pytest.fixture
def bus():
    return EventBus()   # her test kendi döngüsüne bağlar


async def test_searches_reads_and_reports(bus):
    bus.bind_loop(asyncio.get_running_loop())
    llm, seen = script(
        {"observe": "arama kutusu", "thought": "ara", "action": {"do": "type", "id": 1, "text": "1 TB SSD", "submit": True}},
        {"observe": "sonuçlar", "thought": "fiyatları oku", "action": {"do": "read"}},
        "```json\n{\"action\": {\"do\": \"done\", \"answer\": \"En ucuz: SSD 1TB — 1.899 TL\"}}\n```")
    drv = FakeDriver()
    agent = WebAgent(bus, llm, driver=drv)
    events = await _run(agent, bus)
    assert agent.status_ == "done" and "1.899" in agent.result
    assert drv.typed == ["1 TB SSD"]
    types = [e["type"] for e in events]
    assert types.count("web_agent_frame") == 3 and types.count("web_agent_step") == 3
    frame = next(e for e in events if e["type"] == "web_agent_frame")
    assert frame["data"] and frame["url"] == "https://magaza.test/"
    msgs = [e["text"] for e in events if e["type"] == "assistant_message"]
    assert any(m.startswith("✅ Web ajanı: En ucuz") for m in msgs)
    # model her adımda ekran görüntüsünü ve numaralı öğeleri görür; okunan metin bir sonraki adıma gider
    first = seen[0][-1]
    assert first.images and '[1] input:search "Ürün ara"' in first.content
    assert "SSD 2TB 3.499 TL" in seen[2][-1].content


async def test_risky_click_asks_first_and_respects_no(bus):
    bus.bind_loop(asyncio.get_running_loop())
    llm, seen = script(
        {"action": {"do": "type", "id": 1, "text": "ssd", "submit": True}},
        {"action": {"do": "click", "id": 3}},                 # "Hemen satın al" → sorulur
        {"action": {"do": "click", "id": 2}},                 # "Sepete ekle" → sorulmaz
        {"action": {"do": "done", "answer": "Sepete eklendi, satın alma onaylanmadı."}})
    drv = FakeDriver()
    agent = WebAgent(bus, llm, driver=drv)
    events = await _run(agent, bus, approve=False)
    confirms = [e for e in events if e["type"] == "confirm_request"]
    assert len(confirms) == 1 and "satın al" in confirms[0]["detail"]
    assert {"do": "click", "id": 3} not in drv.done and {"do": "click", "id": 2} in drv.done
    assert "ONAYLAMADI" in seen[3][-1].content
    assert agent.status_ == "done"


async def test_never_types_passwords_waits_for_user(bus):
    bus.bind_loop(asyncio.get_running_loop())
    llm, seen = script(
        {"action": {"do": "type", "id": 1, "text": "ssd", "submit": True}},
        {"action": {"do": "type", "id": 4, "text": "gizli123"}},
        {"action": {"do": "done", "answer": "Giriş yapıldı."}})
    drv = FakeDriver()
    agent = WebAgent(bus, llm, driver=drv)
    events = await _run(agent, bus, answers=["giriş yaptım, devam et"])
    assert "gizli123" not in drv.typed
    asks = [e["text"] for e in events if e["type"] == "assistant_message" and "soruyor" in e["text"]]
    assert asks and "kendiniz" in asks[0]
    assert "giriş yaptım" in seen[2][-1].content and agent.status_ == "done"


async def test_ask_user_then_continue(bus):
    bus.bind_loop(asyncio.get_running_loop())
    llm, seen = script(
        {"action": {"do": "ask", "question": "Hangi marka olsun?"}},
        {"action": {"do": "done", "answer": "Samsung seçildi."}})
    agent = WebAgent(bus, llm, driver=FakeDriver())
    events = await _run(agent, bus, answers=["Samsung"])
    assert any(e["type"] == "web_agent_state" and e.get("question") == "Hangi marka olsun?" for e in events)
    assert "Samsung" in seen[1][-1].content and agent.result == "Samsung seçildi."


async def test_gives_up_when_stuck_and_can_be_stopped(bus):
    bus.bind_loop(asyncio.get_running_loop())
    llm, seen = script(*[{"action": {"do": "click", "id": 2}}] * 8)
    agent = WebAgent(bus, llm, driver=FakeDriver())
    await _run(agent, bus)
    assert agent.status_ == "stuck" and "takıldım" in agent.result
    assert any("Farklı bir yol dene" in m[-1].content for m in seen)
    # uzun sayfada art arda kaydırmak takılma sayılmaz; durdurma çalışır
    class Scrolling(FakeDriver):
        y = 0

        async def observe(self):
            obs, shot = await super().observe()
            self.y += 600
            await asyncio.sleep(0.005)
            return {**obs, "scrollY": self.y}, shot
    llm2, _ = script(*[{"action": {"do": "scroll", "dir": "down"}}] * 60)
    agent2 = WebAgent(bus, llm2, driver=Scrolling())
    await agent2.start("bekle")
    await asyncio.sleep(0.05)
    assert agent2.active
    await agent2.stop("test")
    assert not agent2.active and agent2.status_ == "stopped"


def test_parse_and_safety_helpers():
    s = parse_step('Tamam: {"observe":"x","action":{"do":"fill","id":"5","text":"a",},}')
    assert s["action"]["do"] == "type" and s["action"]["id"] == "5"
    assert parse_step('{"do":"goto","url":"https://a.test"}')["action"]["url"] == "https://a.test"
    for bad in ["merhaba", '{"action":{"do":"uç"}}', '{"action":{"do":"click"}}']:
        with pytest.raises(ValueError):
            parse_step(bad)
    items = {3: {"id": 3, "label": "Siparişi onayla", "type": ""}, 4: {"id": 4, "label": "E-posta", "type": "password"},
             5: {"id": 5, "label": "Kart numarası", "type": "text"}, 6: {"id": 6, "label": "Ara", "type": ""}}
    assert is_risky({"action": {"do": "click", "id": 3}, "risky": False}, items)
    assert not is_risky({"action": {"do": "click", "id": 6}, "risky": False}, items)
    assert is_risky({"action": {"do": "click", "id": 6}, "risky": True}, items)
    assert secret_field({"do": "type", "id": 4}, items) and secret_field({"do": "type", "id": 5}, items)
    assert not secret_field({"do": "type", "id": 6}, items)
    assert describe({"do": "click", "id": 3}, items) == 'tıkla #3 "Siparişi onayla"'
