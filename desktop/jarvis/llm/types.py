"""Sağlayıcıdan bağımsız mesaj / araç tipleri."""

from __future__ import annotations

import base64
import uuid
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Optional

TextCallback = Callable[[str], Awaitable[None] | None]


@dataclass
class ImagePart:
    data: bytes
    mime: str = "image/jpeg"

    def b64(self) -> str:
        return base64.b64encode(self.data).decode("ascii")

    def data_url(self) -> str:
        return f"data:{self.mime};base64,{self.b64()}"


@dataclass
class ToolCall:
    name: str
    args: dict[str, Any] = field(default_factory=dict)
    id: str = field(default_factory=lambda: "call_" + uuid.uuid4().hex[:12])
    # Sağlayıcı kendi id'sini verdiyse (Gemini functionCall.id) burada tutulur
    provider_id: Optional[str] = None


@dataclass
class Message:
    role: str  # system | user | assistant | tool
    content: str = ""
    images: list[ImagePart] = field(default_factory=list)
    tool_calls: list[ToolCall] = field(default_factory=list)
    tool_call_id: Optional[str] = None
    name: Optional[str] = None  # tool mesajlarında araç adı
    # Sağlayıcıya özel ham veri (ör. Gemini parts + thoughtSignature). Anahtar: sağlayıcı türü
    raw: dict[str, Any] = field(default_factory=dict)

    @staticmethod
    def system(text: str) -> "Message":
        return Message(role="system", content=text)

    @staticmethod
    def user(text: str, images: list[ImagePart] | None = None) -> "Message":
        return Message(role="user", content=text, images=list(images or []))

    @staticmethod
    def tool(call: ToolCall, content: str, images: list[ImagePart] | None = None) -> "Message":
        return Message(
            role="tool",
            content=content,
            tool_call_id=call.id,
            name=call.name,
            images=list(images or []),
            raw={"provider_id": call.provider_id} if call.provider_id else {},
        )


@dataclass
class ToolSpec:
    name: str
    description: str
    parameters: dict[str, Any] = field(
        default_factory=lambda: {"type": "object", "properties": {}}
    )


@dataclass
class LLMResponse:
    text: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)
    raw: dict[str, Any] = field(default_factory=dict)
    provider: str = ""
    model: str = ""
    usage: dict[str, Any] = field(default_factory=dict)

    def to_message(self) -> Message:
        return Message(
            role="assistant",
            content=self.text,
            tool_calls=list(self.tool_calls),
            raw=dict(self.raw),
        )


class LLMError(Exception):
    """Sağlayıcı hatası. retryable=True ise router başka sağlayıcıya geçebilir.
    say: kullanıcıya söylenecek kısa sebep (llm/errors.py); net: ağ hatasının türü (connect, timeout, cut)."""

    def __init__(self, message: str, *, status: int | None = None, retryable: bool = False,
                 tools_unsupported: bool = False, provider: str = "",
                 retry_at: float | None = None, say: str = "", net: str = "", streamed: bool = False):
        super().__init__(message)
        self.retry_at = retry_at
        self.say = say
        self.net = net
        self.streamed = streamed   # yanıtın bir bölümü kullanıcıya gitmişti (aynı istek yinelenmez)
        self.status = status
        self.retryable = retryable
        self.tools_unsupported = tools_unsupported
        self.provider = provider


async def maybe_await(value):
    if hasattr(value, "__await__"):
        return await value
    return value
