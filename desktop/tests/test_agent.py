import asyncio
import json

import pytest

from jarvis.agent.core import Agent, classify, register_meta_tools
from jarvis.agent.events import EventBus
from jarvis.agent.intents import FastIntents
from jarvis.agent.memory import Memory
from jarvis.config import Config
from jarvis.llm.router import LLMRouter
from jarvis.llm.types import LLMResponse, ToolCall
from jarvis.llm.base import Provider
from jarvis.tools.registry import Registry, ToolResult, build_schema


class ScriptedProvider(Provider):
    kind = "fake"

    def __init__(self, script):
        super().__init__("fake", api_key="x")
        self.script = list(script)
        self.seen = []

    async def chat(self, messages, tools=None, **kw):
        self.seen.append((list(messages), [t.name for t in tools or []]))
        if kw.get("on_text"):
            await kw["on_text"]("…")
        return self.script.pop(0)


def make_agent(tmp_path, script, registry=None):
    cfg = Config(workspace=str(tmp_path / "ws"))
    cfg._path = tmp_path / "config.yaml"
    reg = registry or Registry()
    mem = Memory(tmp_path / "mem.db")
    register_meta_tools(reg, mem)
    bus = EventBus()
    prov = ScriptedProvider(script)
    agent = Agent(cfg, LLMRouter([prov]), reg, mem, bus)
    return agent, prov, bus, reg


@pytest.mark.asyncio
async def test_agent_tool_loop(tmp_path):
    reg = Registry()

    @reg.tool("toplar", category="files")
    def add(a: int, b: int = 2) -> str:
        return str(a + b)

    script = [
        LLMResponse(text="Hesaplıyorum", tool_calls=[ToolCall(name="add", args={"a": 40})]),
        LLMResponse(text="Sonuç 42."),
    ]
    agent, prov, bus, _ = make_agent(tmp_path, script, reg)
    events = []
    bus.subscribe(events.append)
    reply = await agent.handle("40 ile 2'yi topla")
    assert reply == "Sonuç 42."
    second_call_msgs = prov.seen[1][0]
    assert second_call_msgs[-1].role == "tool" and second_call_msgs[-1].content == "42"
    types = [e["type"] for e in events]
    assert "tool_start" in types and "tool_end" in types and types[-1] == "status"
    assert agent.memory.history("default")[-1] == ("assistant", "Sonuç 42.")


@pytest.mark.asyncio
async def test_confirmation_flow(tmp_path):
    reg = Registry()
    ran = []

    @reg.tool("tehlikeli", category="files", danger="confirm")
    def wipe() -> str:
        ran.append(1)
        return "silindi"

    script = [LLMResponse(tool_calls=[ToolCall(name="wipe")]), LLMResponse(text="Tamam")]
    agent, prov, bus, _ = make_agent(tmp_path, script, reg)

    async def auto_deny(ev):
        if ev["type"] == "confirm_request":
            bus.resolve_confirm(ev["id"], False)

    bus.subscribe(auto_deny)
    await agent.handle("her şeyi sil")
    assert ran == []
    assert "ONAYLAMADI" in prov.seen[1][0][-1].content


@pytest.mark.asyncio
async def test_load_tools_and_unknown_tool(tmp_path):
    reg = Registry()

    @reg.tool("kod", category="code")
    def compile_it() -> str:
        return "ok"

    script = [
        LLMResponse(tool_calls=[ToolCall(name="load_tools", args={"categories": ["code"]}),
                                ToolCall(name="nope")]),
        LLMResponse(tool_calls=[ToolCall(name="compile_it")]),
        LLMResponse(text="bitti"),
    ]
    agent, prov, bus, _ = make_agent(tmp_path, script, reg)
    assert await agent.handle("merhaba") == "bitti"
    assert "compile_it" not in prov.seen[0][1]
    assert "compile_it" in prov.seen[1][1]
    assert "araç yok" in prov.seen[1][0][-1].content


@pytest.mark.asyncio
async def test_stop_cancels_running_task(tmp_path):
    reg = Registry()

    @reg.tool("yavaş", category="files")
    async def slow() -> str:
        await asyncio.sleep(10)
        return "x"

    script = [LLMResponse(tool_calls=[ToolCall(name="slow")]), LLMResponse(text="-")]
    agent, prov, bus, _ = make_agent(tmp_path, script, reg)
    task = asyncio.create_task(agent.handle("yavaş bir şey yap"))
    await asyncio.sleep(0.1)
    assert agent.busy
    assert await agent.handle("dur") == "Durdurdum, efendim."
    assert await task == "Durduruldu."


def test_classify():
    tier, cats = classify("arduino ile servo kontrol eden devre yap")
    assert tier == "smart" and "arduino" in cats
    tier, cats = classify("chrome'u aç")
    assert tier == "fast" and "code" not in cats


def test_schema_inference():
    from typing import Literal

    def f(name: str, mode: Literal["a", "b"] = "a", n: int | None = None, tags: list[str] = None):
        pass

    s, ctx = build_schema(f)
    assert s["required"] == ["name"]
    assert s["properties"]["mode"]["enum"] == ["a", "b"]
    assert s["properties"]["n"]["type"] == "integer"
    assert s["properties"]["tags"] == {"type": "array", "items": {"type": "string"}}


@pytest.mark.asyncio
async def test_fast_intents(tmp_path, monkeypatch):
    reg = Registry()
    calls = []

    @reg.tool("url", category="apps")
    def open_url(url: str) -> str:
        calls.append(("url", url))
        return "ok"

    import jarvis.agent.intents as mod
    monkeypatch.setattr(mod.sys, "platform", "win32")  # sadece kural eşleşmesini test ediyoruz
    fi2 = FastIntents(reg)
    monkeypatch.undo()
    from jarvis.tools.pc import soz                    # ses, pencere, ağ… sözleri: tests/test_pc.py

    async def pc(text, ctx, faz=None):
        from jarvis.tools.registry import ToolResult
        return ToolResult(text="Ses yüzde 35.") if "sesi" in text.lower() else None
    monkeypatch.setattr(soz, "yap", pc)
    assert await fi2.try_handle("Sesi %35 yap", None) == "Ses yüzde 35."
    out = await fi2.try_handle("google'da arduino servo ara", None)
    assert "arduino servo" in out and calls[-1][1].endswith("arduino+servo")
    assert await fi2.try_handle("bir python oyunu yaz ve çalıştır", None) is None


@pytest.mark.asyncio
async def test_keyboard_fast_intents(monkeypatch):
    reg = Registry()
    calls = []

    @reg.tool("klavye", category="computer")
    def keyboard(action: str = "press", keys: str = "", seconds: float = 0.5,
                 repeat: int = 1) -> str:
        calls.append((action, keys, seconds, repeat))
        return f"{action} {keys}"

    import jarvis.agent.intents as mod
    monkeypatch.setattr(mod.sys, "platform", "win32")
    fi = FastIntents(reg)
    monkeypatch.undo()
    assert await fi.try_handle("enter'a bas", None) == "press enter"
    assert await fi.try_handle("ctrl + s tuşuna bas", None) == "press ctrl+s"
    assert await fi.try_handle("f5'e 3 kere bas", None) == "press f5"
    assert calls[-1] == ("press", "f5", 0.5, 3)
    assert await fi.try_handle("w tuşunu 2,5 saniye basılı tut", None) == "hold w"
    assert calls[-1] == ("hold", "w", 2.5, 1)
    assert await fi.try_handle("kaydet butonuna bas", None) is None  # tuş değil → LLM
