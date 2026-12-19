import json

import httpx
import pytest

from jarvis.llm import ImagePart, Message, ToolSpec
from jarvis.llm.base import StreamGuard, parse_prompt_tool_calls
from jarvis.llm.gemini import GeminiProvider, to_gemini_schema
from jarvis.llm.openai_compat import OpenAICompatProvider
from jarvis.llm.router import LLMRouter
from jarvis.llm.types import LLMError, ToolCall

TOOLS = [ToolSpec("open_app", "Uygulama aç", {
    "type": "object", "properties": {"name": {"type": "string", "description": "ad"}},
    "required": ["name"]})]


def mock_client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_gemini_schema_conversion():
    s = to_gemini_schema({"type": "object", "additionalProperties": False, "properties": {
        "a": {"type": ["string", "null"], "default": "x"},
        "b": {"type": "array", "items": {"type": "object", "properties": {"c": {"type": "integer"}}}},
        "free": {"type": "object"},
        "e": {"type": "string", "enum": ["x", "y"]}}, "required": ["a", "zzz"]})
    assert s["type"] == "OBJECT"
    assert s["properties"]["a"] == {"type": "STRING", "nullable": True}
    assert s["properties"]["b"]["items"]["properties"]["c"]["type"] == "INTEGER"
    assert s["properties"]["free"]["type"] == "STRING"
    assert s["required"] == ["a"]
    assert "additionalProperties" not in s


@pytest.mark.asyncio
async def test_gemini_tool_call_roundtrip_preserves_signature():
    seen = []

    def handler(req: httpx.Request):
        body = json.loads(req.content)
        seen.append(body)
        if len(seen) == 1:
            return httpx.Response(200, json={"candidates": [{"content": {"role": "model", "parts": [
                {"functionCall": {"name": "open_app", "args": {"name": "chrome"}},
                 "thoughtSignature": "SIG123"}]}, "finishReason": "STOP"}]})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [
            {"text": "Chrome açıldı."}]}, "finishReason": "STOP"}]})

    p = GeminiProvider("gemini", api_key="k", models={"smart": "gemini-3-pro"})
    p._client = mock_client(handler)
    msgs = [Message.system("sys"), Message.user("chrome aç", [ImagePart(b"img")])]
    r1 = await p.chat(msgs, TOOLS)
    assert r1.tool_calls[0].name == "open_app" and r1.tool_calls[0].args == {"name": "chrome"}
    msgs.append(r1.to_message())
    msgs.append(Message.tool(r1.tool_calls[0], json.dumps({"ok": True})))
    r2 = await p.chat(msgs, TOOLS)
    assert r2.text == "Chrome açıldı."
    second = seen[1]
    assert second["systemInstruction"]["parts"][0]["text"] == "sys"
    model_turn = second["contents"][1]
    assert model_turn["role"] == "model"
    assert model_turn["parts"][0]["thoughtSignature"] == "SIG123"
    fr = second["contents"][2]["parts"][0]["functionResponse"]
    assert fr == {"name": "open_app", "response": {"ok": True}}
    assert second["contents"][0]["parts"][1]["inlineData"]["mimeType"] == "image/jpeg"
    assert second["tools"][0]["functionDeclarations"][0]["parameters"]["type"] == "OBJECT"


@pytest.mark.asyncio
async def test_gemini_stream():
    chunks = [
        {"candidates": [{"content": {"parts": [{"text": "Merha"}]}}]},
        {"candidates": [{"content": {"parts": [{"text": "ba!"}]}, "finishReason": "STOP"}]},
    ]
    sse = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks)

    def handler(req):
        assert "alt=sse" in str(req.url)
        return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})

    p = GeminiProvider("gemini", api_key="k")
    p._client = mock_client(handler)
    got = []
    r = await p.chat([Message.user("selam")], on_text=got.append)
    assert r.text == "Merhaba!" and "".join(got) == "Merhaba!"
    assert r.raw == {}  # araç yokken native değil


@pytest.mark.asyncio
async def test_openai_stream_tool_calls():
    events = [
        {"choices": [{"delta": {"content": "Açıyorum "}}]},
        {"choices": [{"delta": {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": "open_app", "arguments": "{\"na"}}]}}]},
        {"choices": [{"delta": {"tool_calls": [{"index": 0, "function": {"arguments": "me\": \"spotify\"}"}}]}}]},
    ]
    sse = "".join(f"data: {json.dumps(e)}\n\n" for e in events) + "data: [DONE]\n\n"
    bodies = []

    def handler(req):
        bodies.append(json.loads(req.content))
        assert req.headers["authorization"] == "Bearer key"
        return httpx.Response(200, text=sse)

    p = OpenAICompatProvider("abacus", api_key="key")
    assert p.base_url == "https://routellm.abacus.ai/v1"
    p._client = mock_client(handler)
    out = []
    r = await p.chat([Message.user("spotify aç")], TOOLS, on_text=out.append)
    assert r.tool_calls[0].id == "c1" and r.tool_calls[0].args == {"name": "spotify"}
    assert bodies[0]["model"] == "route-llm" and bodies[0]["tools"][0]["function"]["name"] == "open_app"


@pytest.mark.asyncio
async def test_openai_falls_back_to_prompt_tools():
    calls = []

    def handler(req):
        body = json.loads(req.content)
        calls.append(body)
        if "tools" in body:
            return httpx.Response(400, text='{"error": "tools are not supported for this model"}')
        return httpx.Response(200, json={"choices": [{"message": {"content":
            'Tamam <tool_call>{"name": "open_app", "arguments": {"name": "notepad"}}</tool_call>'}}]})

    p = OpenAICompatProvider("freellmapi", api_key="")
    assert p.configured  # localhost anahtarsız çalışabilir
    p._client = mock_client(handler)
    r = await p.chat([Message.user("not defteri aç")], TOOLS)
    assert p.tools_mode == "prompt"
    assert r.text == "Tamam" and r.tool_calls[0].args == {"name": "notepad"}
    assert "ARAÇ KULLANIMI" in calls[1]["messages"][0]["content"]


def test_openai_history_conversion_with_images():
    p = OpenAICompatProvider("x", base_url="http://h/v1", api_key="k")
    call = ToolCall(name="screenshot", args={}, id="c9")
    msgs = [Message.user("bak"), Message(role="assistant", content="", tool_calls=[call]),
            Message.tool(call, "ok", [ImagePart(b"png", "image/png")])]
    out = p._convert(msgs, True, TOOLS)
    assert out[1]["tool_calls"][0]["id"] == "c9"
    assert out[2] == {"role": "tool", "tool_call_id": "c9", "content": "ok"}
    assert out[3]["role"] == "user" and out[3]["content"][1]["type"] == "image_url"


def test_prompt_parser_and_guard():
    text, calls = parse_prompt_tool_calls('A <tool_call>{"name":"x","arguments":{"a":1,},}</tool_call> B')
    assert text == "A  B" and calls[0].args == {"a": 1}


@pytest.mark.asyncio
async def test_stream_guard_hides_tool_blocks():
    out = []
    g = StreamGuard(out.append)
    for piece in ["Merhaba <tool", "_call>{\"name\":", "\"x\"}</tool_call> dünya"]:
        await g.feed(piece)
    await g.flush()
    assert "".join(out) == "Merhaba  dünya"


@pytest.mark.asyncio
async def test_router_failover():
    class Bad(OpenAICompatProvider):
        async def chat(self, *a, **k):
            raise LLMError("rate", status=429, retryable=True)

    class Good(OpenAICompatProvider):
        async def chat(self, *a, **k):
            from jarvis.llm.types import LLMResponse
            return LLMResponse(text="ok", provider=self.name, model="m")

    r = LLMRouter([Bad("a", base_url="http://x", api_key="1"), Good("b", base_url="http://y", api_key="1")], ["a", "b"])
    resp = await r.chat([Message.user("hi")])
    assert resp.text == "ok" and r.last_provider == "b"
    assert r.status()[0]["cooldown"] > 0
