"""Sağlayıcı temel sınıfı, SSE okuyucu ve metin tabanlı araç çağrısı (prompt tools) yardımcıları."""

from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from typing import Any, AsyncIterator, Optional

import httpx

from .types import LLMError, LLMResponse, Message, TextCallback, ToolCall, ToolSpec, maybe_await


class Provider(ABC):
    kind: str = "base"

    def __init__(self, name: str, *, api_key: str = "", models: dict[str, str] | None = None,
                 timeout: float = 120.0, tools_mode: str = "native", options: dict | None = None):
        self.name = name
        self.api_key = api_key or ""
        self.models = dict(models or {})
        self.timeout = timeout
        # native: sağlayıcının kendi function-calling'i | prompt: metin tabanlı araç çağrısı
        self.tools_mode = tools_mode
        self.options = dict(options or {})
        self._client: Optional[httpx.AsyncClient] = None

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    def model_for(self, tier: str) -> str:
        if tier in ("game", "vision"):  # hız öncelikli: oyun/görsel kararlar hızlı modelle
            return (self.models.get(tier) or self.models.get("vision") or self.models.get("fast")
                    or self.models.get("smart") or self.default_model())
        return (self.models.get(tier) or self.models.get("smart") or self.models.get("fast")
                or self.default_model())

    def default_model(self) -> str:
        return ""

    def status_extra(self) -> dict:
        """Arayüzde gösterilecek ek durum (ör. Gemini'nin o an kullandığı ücretsiz model)."""
        return {}

    def _new_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=httpx.Timeout(self.timeout, connect=15.0))

    @property
    def client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = self._new_client()
        return self._client

    async def renew(self):
        """Kopan bağlantının havuzunu bırak: sıradaki istek yeni bağlantıyla gider."""
        old, self._client = self._client, None
        if old is not None:
            try:
                await old.aclose()
            except Exception:
                pass

    async def aclose(self):
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    @abstractmethod
    async def chat(self, messages: list[Message], tools: list[ToolSpec] | None = None, *,
                   model: str | None = None, tier: str = "smart",
                   on_text: TextCallback | None = None, temperature: float | None = None,
                   max_tokens: int | None = None) -> LLMResponse:
        ...

    async def list_models(self) -> list[str]:
        return []

    def _http_error(self, status: int, body: str) -> LLMError:
        lowered = body.lower()
        retryable = status in (408, 409, 425, 429) or status >= 500
        tools_unsupported = status in (400, 404, 422) and any(
            k in lowered for k in ("tool", "function call", "function_call", "functions are not"))
        msg = f"{self.name} HTTP {status}: {body[:600]}"
        return LLMError(msg, status=status, retryable=retryable,
                        tools_unsupported=tools_unsupported, provider=self.name)


async def iter_sse(response: httpx.Response) -> AsyncIterator[str]:
    """SSE 'data:' satırlarını (birleştirilmiş olay verisi olarak) üretir."""
    buf: list[str] = []
    async for line in response.aiter_lines():
        if line == "":
            if buf:
                yield "\n".join(buf)
                buf = []
            continue
        if line.startswith(":"):
            continue
        if line.startswith("data:"):
            buf.append(line[5:].lstrip())
    if buf:
        yield "\n".join(buf)


# ---------------------------------------------------------------------------
# Metin tabanlı araç çağrısı (native function-calling desteklemeyen modeller için)
# ---------------------------------------------------------------------------

_TOOL_RE = re.compile(r"<tool_call>\s*(.*?)\s*</tool_call>", re.DOTALL)


def prompt_tools_instructions(tools: list[ToolSpec]) -> str:
    lines = [
        "",
        "## ARAÇ KULLANIMI",
        "Bir araç çağırmak için yanıtına TAM OLARAK şu biçimde blok(lar) ekle:",
        '<tool_call>{"name": "arac_adi", "arguments": {"param": "deger"}}</tool_call>',
        "Bir yanıtta birden fazla <tool_call> bloğu olabilir. Araç sonuçları sana",
        "'TOOL_RESULT' mesajı olarak gelecek. Araç gerekmiyorsa normal cevap ver.",
        "Mevcut araçlar (JSON şema):",
    ]
    for t in tools:
        lines.append(json.dumps({"name": t.name, "description": t.description,
                                 "parameters": t.parameters}, ensure_ascii=False))
    return "\n".join(lines)


def _loose_json(text: str) -> Any:
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        cleaned = re.sub(r",\s*([}\]])", r"\1", text.strip())
        cleaned = cleaned.strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:]
        return json.loads(cleaned)


def parse_prompt_tool_calls(text: str) -> tuple[str, list[ToolCall]]:
    calls: list[ToolCall] = []
    for m in _TOOL_RE.finditer(text):
        try:
            obj = _loose_json(m.group(1))
        except Exception:
            continue
        if not isinstance(obj, dict) or "name" not in obj:
            continue
        args = obj.get("arguments") or obj.get("args") or obj.get("parameters") or {}
        if isinstance(args, str):
            try:
                args = _loose_json(args)
            except Exception:
                args = {"input": args}
        calls.append(ToolCall(name=str(obj["name"]), args=args if isinstance(args, dict) else {}))
    visible = _TOOL_RE.sub("", text).strip()
    return visible, calls


def render_prompt_tool_history(messages: list[Message]) -> list[Message]:
    """Araç çağrılı geçmişi, metin tabanlı araç modunda düz metne çevirir."""
    out: list[Message] = []
    for m in messages:
        if m.role == "assistant" and m.tool_calls:
            blocks = "\n".join(
                "<tool_call>" + json.dumps({"name": c.name, "arguments": c.args}, ensure_ascii=False)
                + "</tool_call>" for c in m.tool_calls)
            out.append(Message(role="assistant", content=(m.content + "\n" + blocks).strip()))
        elif m.role == "tool":
            out.append(Message(role="user", content=f"TOOL_RESULT ({m.name}):\n{m.content}",
                               images=m.images))
        else:
            out.append(m)
    return out


class StreamGuard:
    """Metin akışında <tool_call> bloklarını kullanıcıya göstermeden iletir."""

    def __init__(self, cb: TextCallback | None):
        self.cb = cb
        self.pending = ""
        self.in_tool = False

    async def feed(self, delta: str):
        if not self.cb or not delta:
            return
        self.pending += delta
        out = []
        while self.pending:
            if self.in_tool:
                end = self.pending.find("</tool_call>")
                if end < 0:
                    self.pending = self.pending[-20:]
                    break
                self.pending = self.pending[end + len("</tool_call>"):]
                self.in_tool = False
            else:
                start = self.pending.find("<tool_call>")
                if start < 0:
                    # Etiketin başı kısmen gelmiş olabilir: son 11 karakteri tut
                    safe = len(self.pending) - 11
                    if safe > 0:
                        out.append(self.pending[:safe])
                        self.pending = self.pending[safe:]
                    break
                out.append(self.pending[:start])
                self.pending = self.pending[start + len("<tool_call>"):]
                self.in_tool = True
        text = "".join(out)
        if text:
            await maybe_await(self.cb(text))

    async def flush(self):
        if self.cb and self.pending and not self.in_tool and "<tool_call" not in self.pending:
            await maybe_await(self.cb(self.pending))
        self.pending = ""
