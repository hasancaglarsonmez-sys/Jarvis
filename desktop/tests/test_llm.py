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


# ------------------------------------------------------------ Gemini ücretsiz model havuzu
from jarvis.llm.gemini_free import classify_error, rank_models  # noqa: E402

LIST = {"models": [
    {"name": f"models/{n}", "supportedGenerationMethods": ["generateContent"]} for n in (
        "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3.5-flash",
        "gemini-3.5-flash-preview-11-2026", "gemini-flash-latest", "gemini-2.5-flash-image",
        "gemini-2.5-flash-preview-tts", "gemma-3-27b-it", "gemma-3-4b-it", "gemma-3n-e4b-it",
        "gemini-embedding-001")] + [{"name": "models/text-embedding-004",
                                     "supportedGenerationMethods": ["embedContent"]}]}


def test_rank_free_models():
    names = [m["name"].removeprefix("models/") for m in LIST["models"]]
    r = rank_models(names, free_only=True, tier="smart")
    assert r[0] == "gemini-flash-latest"
    assert r[1] == "gemini-3.5-flash"          # en yeni sürüm önce
    assert "gemini-2.5-pro" not in r            # ücretsiz modda pro yok
    assert r[-1] == "gemma-3-27b-it"            # Gemma son çare
    assert not any(x in " ".join(r) for x in ("image", "tts", "embedding", "4b", "e4b"))
    assert r.index("gemini-2.5-flash") < r.index("gemini-2.5-flash-lite")
    assert "gemini-2.5-pro" in rank_models(names, free_only=False, tier="smart")


def test_classify_quota_errors():
    per_min = json.dumps({"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "details": [
        {"@type": "type.googleapis.com/google.rpc.QuotaFailure", "violations": [
            {"quotaId": "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]},
        {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "37s"}]}})
    i = classify_error(429, "gemini HTTP 429: " + per_min, now=1000.0)
    assert i.kind == "minute" and i.retry_at == 1037.0
    per_day = per_min.replace("PerMinute", "PerDay")
    assert classify_error(429, per_day, now=0).kind == "day"
    zero = '{"error":{"code":429,"message":"Quota exceeded for metric: x, limit: 0, model: gemini-2.5-pro"}}'
    assert classify_error(429, zero).kind == "free_zero"
    assert classify_error(503, "The model is overloaded").kind == "overloaded"
    assert classify_error(404, "models/x is not found").kind == "gone"
    assert classify_error(400, "API key not valid. Please pass a valid API key.") is None
    assert classify_error(None, "bağlantı hatası") is None


@pytest.mark.asyncio
async def test_gemini_switches_to_next_free_model_when_quota_full():
    calls = []

    def handler(req: httpx.Request):
        if req.method == "GET":
            return httpx.Response(200, json=LIST)
        model = req.url.path.split("/models/")[1].split(":")[0]
        body = json.loads(req.content)
        calls.append((model, body))
        if model in ("gemini-flash-latest", "gemini-3.5-flash"):
            return httpx.Response(429, json={"error": {"code": 429, "status": "RESOURCE_EXHAUSTED",
                                                       "message": "quota", "details": [
                {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "40s"}]}})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [
            {"text": f"ok {model}"}]}, "finishReason": "STOP"}]})

    p = GeminiProvider("gemini", api_key="k", models={"fast": "gemini-flash-latest"})
    p._client = mock_client(handler)
    r = await p.chat([Message.system("sys"), Message.user("selam")], TOOLS, tier="fast")
    assert [c[0] for c in calls] == ["gemini-flash-latest", "gemini-3.5-flash",
                                     "gemini-3.5-flash-preview-11-2026"]
    assert r.text == "ok gemini-3.5-flash-preview-11-2026"
    assert "gemini-flash-latest" in r.raw["notice"]
    # İkinci çağrı soğumadaki modelleri hiç denemez
    calls.clear()
    await p.chat([Message.user("tekrar")], tier="fast")
    assert [c[0] for c in calls] == ["gemini-3.5-flash-preview-11-2026"]
    st = p.status_extra()
    assert st["model"] == "gemini-3.5-flash-preview-11-2026" and "gemini-flash-latest" in st["cooling"]


@pytest.mark.asyncio
async def test_gemini_gemma_fallback_uses_prompt_tools_and_no_system():
    calls = []

    def handler(req: httpx.Request):
        if req.method == "GET":
            return httpx.Response(200, json={"models": [
                {"name": "models/gemma-3-27b-it", "supportedGenerationMethods": ["generateContent"]}]})
        model = req.url.path.split("/models/")[1].split(":")[0]
        body = json.loads(req.content)
        calls.append((model, body))
        if model.startswith("gemini"):
            return httpx.Response(429, json={"error": {"code": 429, "message": "per day quota"}})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text":
            'Açıyorum <tool_call>{"name": "open_app", "arguments": {"name": "chrome"}}</tool_call>'}]},
            "finishReason": "STOP"}]})

    p = GeminiProvider("gemini", api_key="k", models={"smart": "gemini-flash-latest"})
    p._client = mock_client(handler)
    r = await p.chat([Message.system("SİSTEM"), Message.user("chrome aç")], TOOLS)
    model, body = calls[-1]
    assert model == "gemma-3-27b-it"
    assert "systemInstruction" not in body and "tools" not in body
    assert "SİSTEM" in body["contents"][0]["parts"][0]["text"]
    assert r.tool_calls[0].name == "open_app" and r.text == "Açıyorum"


@pytest.mark.asyncio
async def test_gemini_all_full_raises_with_retry_time_and_router_falls_back():
    def handler(req: httpx.Request):
        if req.method == "GET":
            return httpx.Response(200, json={"models": [
                {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]}]})
        return httpx.Response(429, json={"error": {"code": 429, "message": "limit exceeded per day"}})

    g = GeminiProvider("gemini", api_key="k", models={"fast": "gemini-flash-latest"})
    g._client = mock_client(handler)

    def oa(req):
        return httpx.Response(200, json={"choices": [{"message": {"content": "yedek"}}]})
    o = OpenAICompatProvider("abacus", api_key="k", base_url="https://x/v1",
                             models={"fast": "route-llm"})
    o._client = mock_client(oa)
    router = LLMRouter([g, o], ["gemini", "abacus"])
    notes = []
    router.on_notice = notes.append
    r = await router.chat([Message.user("selam")], tier="fast")
    assert r.text == "yedek" and r.provider == "abacus"
    assert router.status()[0]["cooldown"] > 800  # 15 dk sonra istek atmadan yeniden bakılır
    assert router.status()[0]["cooling"]["gemini-2.5-flash"]["why"] == "günlük kota doldu"


@pytest.mark.asyncio
async def test_fast_answers_think_little_and_learn_unsupported_setting():
    """Yavaş yanıt düzeltmesi: hızlı katmanda düşünme payı düşük (sınırsız düşünme 10-30 sn sürüyordu).
    Takma ad (gemini-flash-latest) düşünme düzeyini reddederse bütçe, o da reddedilirse ayarsız denenir
    ve bu model için öğrenilir (her mesajda boşa istek gitmez). Ağır işlerde (smart) sınır yok."""
    calls = []

    def handler(req: httpx.Request):
        model = req.url.path.split("/models/")[1].split(":")[0]
        body = json.loads(req.content)
        th = (body.get("generationConfig") or {}).get("thinkingConfig")
        calls.append((model, th))
        if model == "gemini-flash-latest" and th:
            return httpx.Response(400, json={"error": {"code": 400, "message": "Unable to submit request because thinking is not supported by this model."}})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "ok"}]}, "finishReason": "STOP"}]})

    p = GeminiProvider("gemini", api_key="k", models={"fast": "gemini-flash-latest", "smart": "gemini-3-pro"})
    p._client = mock_client(handler)
    assert (await p.chat([Message.user("selam")], tier="fast")).text == "ok"
    assert [c[1] for c in calls] == [{"thinkingLevel": "low"}, {"thinkingBudget": 512}, None]
    calls.clear()
    await p.chat([Message.user("tekrar")], tier="fast")
    assert calls == [("gemini-flash-latest", None)], "öğrenilen ayar unutuldu"
    calls.clear()
    p.models["fast"] = "gemini-2.5-flash"
    await p.chat([Message.user("hızlı")], tier="fast")
    assert calls == [("gemini-2.5-flash", {"thinkingBudget": 512})]
    calls.clear()
    await p.chat([Message.user("kod yaz")], tier="smart")
    assert calls == [("gemini-3-pro", None)]


def test_everyday_chat_uses_fast_model():
    from jarvis.agent.core import classify
    for text in ("nasılsın jarvis", "bugün hava nasıl", "bana bir fıkra anlat", "salon ışığını kapat"):
        assert classify(text)[0] == "fast", text
    assert classify("arduino ile servo kontrol eden devre yap")[0] == "smart"
    assert classify("x" * 300)[0] == "smart"


# ------------------------------------------------ kullanıcının ekranındaki hatalar (v1.9.0)
def fresh_gemini(monkeypatch, handler, **kw):
    """Bağlantı yenilense de aynı sahte sunucuya giden sağlayıcı; öğrenilen retler temiz, beklemeler kısa."""
    import asyncio

    from jarvis.llm import gemini
    sleep = asyncio.sleep
    monkeypatch.setattr(gemini, "REFUSED", {})
    monkeypatch.setattr(gemini.asyncio, "sleep", lambda t, *a: sleep(min(t, 0.01)))
    p = GeminiProvider("gemini", api_key="k", models=kw.pop("models", {"fast": "gemini-a", "smart": "gemini-a"}), **kw)
    monkeypatch.setattr(p, "_new_client", lambda: mock_client(handler))
    return p


def ok_reply(text="Buyurun."):
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}]})


def test_every_pc_tool_obeys_google_rules():
    """Tek bir araç tarifi bile kurala uymazsa Google bütün isteği reddeder: Canlı Mod ve sohbet birlikte susar."""
    from gemini_rules import problems

    from jarvis.config import Config
    from jarvis.llm.gemini import function_declarations
    from jarvis.tools import load_all
    specs = [t.spec() for t in load_all(Config()).tools.values()]
    assert len(specs) > 90
    for simple in (False, True):
        for i in range(0, len(specs), 120):
            assert problems(function_declarations(specs[i:i + 120], simple)) == []
    assert not [s.name for s in specs if '""' in json.dumps(s.parameters["properties"])], "boş seçenek kayda girmesin"


def test_gemini_schema_repairs_what_google_refuses():
    from gemini_rules import problems

    from jarvis.llm.gemini import function_declarations
    odd = {"type": "object", "properties": {
        "where": {"type": "string", "enum": ["", "pc", "phone", None, "pc"], "description": "cihaz"},
        "yalniz_bos": {"type": "string", "enum": [""]},
        "n": {"type": "integer", "enum": [1, 2]},
        "list": {"type": "array"},
        "any": {"anyOf": [{"type": "string"}, {"type": "integer"}]},
        "free": True, "obj": {"type": "object", "properties": {}}}, "required": ["yok"]}
    tools = [ToolSpec("a", "", odd), ToolSpec("a", "çift", odd), ToolSpec("geçersiz ad", "x", odd), ToolSpec("b", "b", {})]
    d = function_declarations(tools)
    assert [x["name"] for x in d] == ["a", "b"] and problems(d) == []
    props = d[0]["parameters"]["properties"]
    assert props["where"]["enum"] == ["pc", "phone"] and "enum" not in props["yalniz_bos"]
    assert props["n"]["type"] == "INTEGER" and "Seçenekler: 1, 2" in props["n"]["description"]
    s = function_declarations(tools, True)
    assert problems(s) == [] and s[0]["parameters"]["properties"]["where"] == {
        "type": "STRING", "description": "cihaz Seçenekler: pc, phone"}


@pytest.mark.asyncio
async def test_gemini_chat_survives_a_refused_tool(monkeypatch):
    seen = []

    def handler(req):
        names = [d["name"] for d in json.loads(req.content)["tools"][0]["functionDeclarations"]]
        seen.append(names)
        if "kotu" in names:
            return httpx.Response(400, json={"error": {"code": 400, "status": "INVALID_ARGUMENT", "message":
                "* GenerateContentRequest.tools[0].function_declarations[1].parameters.properties[x]: yeni kural\n"}})
        return ok_reply()

    p = fresh_gemini(monkeypatch, handler)
    tools = [*TOOLS, ToolSpec("kotu", "k", {"type": "object", "properties": {"x": {"type": "string"}}})]
    assert (await p.chat([Message.user("merhaba")], tools)).text == "Buyurun."
    assert seen == [["open_app", "kotu"], ["open_app", "kotu"], ["open_app"]]
    await p.chat([Message.user("tekrar")], tools)
    assert seen[3] == ["open_app"], "öğrenilen ret yeniden denenmez"


@pytest.mark.asyncio
async def test_gemini_retries_a_dropped_connection_and_names_the_error(monkeypatch):
    """"gemini: akış hatası: " (boş) — httpx'in kopma/zaman aşımı hatasında metin yok; yeniden denenmiyordu da."""
    left = [2]

    def handler(req):
        if left[0]:
            left[0] -= 1
            raise httpx.ReadError("")
        return ok_reply()

    p = fresh_gemini(monkeypatch, handler)
    assert (await p.chat([Message.user("merhaba")], on_text=lambda t: None)).text == ""   # SSE değil: boş ama hatasız
    left[0] = 2
    assert (await p.chat([Message.user("merhaba")])).text == "Buyurun."
    left[0] = 99
    with pytest.raises(LLMError) as e:
        await p.chat([Message.user("merhaba")])
    assert left[0] == 96 and e.value.net == "cut" and "bağlantı yanıt gelmeden koptu" in str(e.value) and "ReadError" in str(e.value)


@pytest.mark.asyncio
async def test_silent_model_is_left_for_the_next_one(monkeypatch):
    asked = []

    def handler(req):
        m = req.url.path.split("/models/")[1].split(":")[0]
        asked.append((m, req.extensions["timeout"]["read"]))
        if m == "gemini-a":
            raise httpx.ReadTimeout("")
        return ok_reply("Yedekten.")

    p = fresh_gemini(monkeypatch, handler)
    p.pool.discovered, p.pool.discovered_at = ["gemini-3-flash"], 9e12
    assert (await p.chat([Message.user("merhaba")], tier="fast")).text == "Yedekten."
    assert asked[0] == ("gemini-a", 45.0) and asked[1][0] != "gemini-a" and len(asked) == 2


def test_limit_time_from_text():
    from datetime import datetime

    from jarvis.llm.errors import retry_time, when
    now = datetime(2026, 12, 27, 15, 0).timestamp()
    said = ("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit "
            "https://chatgpt.com/settings/usage to purchase more credits or try again at 6:47 PM.")
    at = lambda *a: datetime(*a).timestamp()  # noqa: E731
    assert retry_time(said, now) == at(2026, 12, 27, 18, 47) and when(retry_time(said, now), now) == "18:47"
    assert retry_time("try again at 9:05 AM.", now) == at(2026, 12, 28, 9, 5)
    assert when(at(2026, 12, 28, 9, 5), now) == "yarın 09:05"
    assert retry_time("or try again at Jan 2nd, 2027 6:47 PM.", now) == at(2027, 1, 2, 18, 47)
    assert when(at(2027, 1, 2, 18, 47), now) == "02.01. 18:47"
    assert retry_time("try again in 3 hours 20 minutes", now) == now + 12000
    assert retry_time("try again later", now) is None and retry_time("", now) is None


@pytest.mark.asyncio
async def test_all_failed_message_tells_reasons_plainly(monkeypatch):
    """Kullanıcının ekranındaki durum: ChatGPT sınırı dolu, Gemini bağlantısı kopuyor, FreeLLMAPI kapalı."""
    from jarvis.llm.cli_providers import CodexProvider

    def refuse(req):
        raise httpx.ConnectError("All connection attempts failed")

    def cut(req):
        raise httpx.ReadError("")

    gpt = CodexProvider("chatgpt")

    async def limit(*a, **k):
        raise gpt._error("You've hit your usage limit. Visit https://chatgpt.com/settings/usage or try again at 6:47 PM.")
    gpt.chat = limit
    monkeypatch.setattr(type(gpt), "configured", property(lambda self: True))
    free = OpenAICompatProvider("freellmapi", api_key="")
    free._client = mock_client(refuse)
    r = LLMRouter([gpt, fresh_gemini(monkeypatch, cut), free])
    with pytest.raises(LLMError) as e:
        await r.chat([Message.user("Merhaba")], TOOLS)
    say = e.value.say
    assert "- **ChatGPT:** kullanım sınırı doldu; " in say and "18:47 gibi yeniden açılır." in say
    assert "- **Gemini:** bağlantı yanıt gelmeden koptu." in say
    assert "- **FreeLLMAPI:** program çalışmıyor (localhost:3001 yanıt vermiyor)." in say
    assert "http" not in say and "[" not in say
    assert r._cooldown["chatgpt"] > r._cooldown["freellmapi"] > r._cooldown["gemini"]
