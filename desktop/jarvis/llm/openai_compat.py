"""OpenAI-uyumlu /v1/chat/completions sağlayıcısı.

Abacus.AI RouteLLM (https://routellm.abacus.ai/v1, model: route-llm),
FreeLLMAPI (http://localhost:3001/v1, model: auto / auto:fast / auto:smart),
OpenRouter, Groq, Ollama, LM Studio vb. hepsi bu sınıfla çalışır.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx

from .base import (Provider, StreamGuard, iter_sse, parse_prompt_tool_calls,
                   prompt_tools_instructions, render_prompt_tool_history)
from .errors import net_error
from .types import LLMError, LLMResponse, Message, TextCallback, ToolCall, ToolSpec, maybe_await

PRESETS: dict[str, dict[str, Any]] = {
    "abacus": {
        "base_url": "https://routellm.abacus.ai/v1",
        "models": {"fast": "route-llm", "smart": "route-llm"},
    },
    "freellmapi": {
        "base_url": "http://localhost:3001/v1",
        "models": {"fast": "auto:fast", "smart": "auto:smart"},
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "models": {"fast": "openrouter/auto", "smart": "openrouter/auto"},
    },
    "ollama": {
        "base_url": "http://localhost:11434/v1",
        "models": {"fast": "qwen3:8b", "smart": "qwen3:14b"},
    },
}


def _json_args(text: str) -> dict:
    if not text:
        return {}
    try:
        v = json.loads(text)
        return v if isinstance(v, dict) else {"input": v}
    except json.JSONDecodeError:
        # Kesilmiş JSON'u kurtarmayı dene
        for suffix in ("}", "\"}", "\"]}", "]}"):
            try:
                v = json.loads(text + suffix)
                return v if isinstance(v, dict) else {}
            except json.JSONDecodeError:
                continue
        return {"_raw": text}


class OpenAICompatProvider(Provider):
    kind = "openai"

    def __init__(self, name: str, *, base_url: str = "", **kw):
        super().__init__(name, **kw)
        preset = PRESETS.get(name.lower(), {})
        self.base_url = (base_url or preset.get("base_url") or "").rstrip("/")
        if not self.models and preset.get("models"):
            self.models = dict(preset["models"])

    @property
    def configured(self) -> bool:
        # Yerel sunucular (Ollama, FreeLLMAPI) anahtarsız da çalışabilir
        return bool(self.base_url) and (bool(self.api_key) or "localhost" in self.base_url
                                        or "127.0.0.1" in self.base_url)

    def default_model(self) -> str:
        return "auto"

    def _headers(self) -> dict:
        h = {"Content-Type": "application/json"}
        if self.api_key:
            h["Authorization"] = f"Bearer {self.api_key}"
        if "openrouter.ai" in self.base_url:
            h["X-Title"] = "Jarvis"
        return h

    # ------------------------------------------------------------------ convert
    def _convert(self, messages: list[Message], native: bool,
                 tools: list[ToolSpec] | None) -> list[dict]:
        if not native:
            messages = render_prompt_tool_history(messages)
        out: list[dict] = []
        system_chunks = [m.content for m in messages if m.role == "system" and m.content]
        if tools and not native:
            system_chunks.append(prompt_tools_instructions(tools))
        if system_chunks:
            out.append({"role": "system", "content": "\n\n".join(system_chunks)})
        pending_images: list = []
        for idx, m in enumerate(messages):
            if m.role == "system":
                continue
            if m.role == "user":
                out.append(self._user_content(m.content, m.images))
            elif m.role == "assistant":
                msg: dict[str, Any] = {"role": "assistant", "content": m.content or None}
                if native and m.tool_calls:
                    msg["tool_calls"] = [{
                        "id": c.id, "type": "function",
                        "function": {"name": c.name,
                                     "arguments": json.dumps(c.args, ensure_ascii=False)},
                    } for c in m.tool_calls]
                if msg["content"] is None and "tool_calls" not in msg:
                    msg["content"] = ""
                out.append(msg)
            elif m.role == "tool":
                out.append({"role": "tool", "tool_call_id": m.tool_call_id or "",
                            "content": m.content or ""})
                pending_images.extend(m.images)
            # Araç sonuçlarındaki görseller ayrı bir kullanıcı mesajıyla iletilir
            nxt_is_tool = idx + 1 < len(messages) and messages[idx + 1].role == "tool"
            if pending_images and not nxt_is_tool:
                out.append(self._user_content("[Araç çıktısındaki ekran görüntüsü]",
                                              pending_images))
                pending_images = []
        return out

    @staticmethod
    def _user_content(text: str, images) -> dict:
        if not images:
            return {"role": "user", "content": text or "."}
        parts: list[dict] = []
        if text:
            parts.append({"type": "text", "text": text})
        for img in images:
            if img.mime.startswith("image/"):
                parts.append({"type": "image_url", "image_url": {"url": img.data_url()}})
            else:   # PDF: OpenAI uyumlu uçlar resim alanında kabul etmez
                parts.append({"type": "text", "text": "(Kullanıcı bir PDF ekledi ama bu yapay zekâ sağlayıcısı PDF okuyamıyor: PDF için Gemini'yi seçmesini ya da metni yapıştırmasını söyle.)"})
        return {"role": "user", "content": parts}

    def _payload(self, messages, tools, model, temperature, max_tokens, stream: bool):
        native = bool(tools) and self.tools_mode == "native"
        payload: dict[str, Any] = {
            "model": model,
            "messages": self._convert(messages, native, tools),
            "stream": stream,
        }
        if native:
            payload["tools"] = [{"type": "function", "function": {
                "name": t.name, "description": t.description, "parameters": t.parameters,
            }} for t in tools]
            payload["tool_choice"] = "auto"
        if temperature is not None:
            payload["temperature"] = temperature
        if max_tokens:
            payload["max_tokens"] = max_tokens
        return payload, native

    # --------------------------------------------------------------------- chat
    async def chat(self, messages, tools=None, *, model=None, tier="smart", on_text=None,
                   temperature=None, max_tokens=None) -> LLMResponse:
        if not self.base_url:
            raise LLMError(f"{self.name}: base_url ayarlı değil", provider=self.name)
        model = model or self.model_for(tier)
        last: LLMError | None = None
        for attempt in range(3):
            payload, native = self._payload(messages, tools, model, temperature, max_tokens,
                                            stream=bool(on_text))
            try:
                if on_text:
                    return await self._stream(payload, native, on_text, model)
                return await self._once(payload, native, model)
            except LLMError as e:
                last = e
                if e.tools_unsupported and native:
                    # Bu sağlayıcı/model native araç desteklemiyor -> metin tabanlı moda geç
                    self.tools_mode = "prompt"
                    continue
                if e.status in (500, 502, 503) and attempt < 2:
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                if e.net == "cut" and not e.streamed and attempt < 1:
                    await self.renew()      # yanıt başlamadan kopan bağlantı: yenisiyle bir kez daha
                    continue
                raise
        raise last or LLMError(f"{self.name}: yanıt alınamadı", retryable=True)

    async def _once(self, payload: dict, native: bool, model: str) -> LLMResponse:
        try:
            r = await self.client.post(f"{self.base_url}/chat/completions",
                                       headers=self._headers(), json=payload)
        except httpx.HTTPError as e:
            raise net_error(self.name, e, url=self.base_url) from e
        if r.status_code != 200:
            raise self._http_error(r.status_code, r.text)
        data = r.json()
        if "error" in data and not data.get("choices"):
            raise LLMError(f"{self.name}: {data['error']}", retryable=True, provider=self.name)
        choice = (data.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        text = msg.get("content") or ""
        if isinstance(text, list):
            text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
        calls = [ToolCall(id=tc.get("id") or ToolCall(name="").id,
                          name=(tc.get("function") or {}).get("name", ""),
                          args=_json_args((tc.get("function") or {}).get("arguments", "")))
                 for tc in (msg.get("tool_calls") or [])]
        if not native:
            text, calls = parse_prompt_tool_calls(text)
        return LLMResponse(text=text.strip(), tool_calls=calls, provider=self.name,
                           model=data.get("model", model), usage=data.get("usage") or {})

    async def _stream(self, payload: dict, native: bool, on_text: TextCallback,
                      model: str) -> LLMResponse:
        text_parts: list[str] = []
        acc: dict[int, dict] = {}
        guard = StreamGuard(on_text) if not native else None
        served_model = model
        usage: dict = {}
        try:
            async with self.client.stream("POST", f"{self.base_url}/chat/completions",
                                          headers=self._headers(), json=payload) as r:
                if r.status_code != 200:
                    body = (await r.aread()).decode("utf-8", "replace")
                    raise self._http_error(r.status_code, body)
                async for event in iter_sse(r):
                    if event.strip() == "[DONE]":
                        break
                    try:
                        data = json.loads(event)
                    except json.JSONDecodeError:
                        continue
                    if data.get("error"):
                        raise LLMError(f"{self.name}: {data['error']}", retryable=True,
                                       provider=self.name)
                    served_model = data.get("model", served_model)
                    if data.get("usage"):
                        usage = data["usage"]
                    for choice in data.get("choices", [])[:1]:
                        delta = choice.get("delta") or choice.get("message") or {}
                        t = delta.get("content")
                        if t:
                            text_parts.append(t)
                            if guard:
                                await guard.feed(t)
                            else:
                                await maybe_await(on_text(t))
                        for tc in delta.get("tool_calls") or []:
                            i = tc.get("index", len(acc))
                            slot = acc.setdefault(i, {"id": "", "name": "", "args": ""})
                            if tc.get("id"):
                                slot["id"] = tc["id"]
                            fn = tc.get("function") or {}
                            if fn.get("name"):
                                slot["name"] += fn["name"]
                            if fn.get("arguments"):
                                slot["args"] += fn["arguments"]
        except httpx.HTTPError as e:
            raise net_error(self.name, e, url=self.base_url, streamed=bool(text_parts or acc)) from e
        if guard:
            await guard.flush()
        text = "".join(text_parts)
        calls = [ToolCall(id=s["id"] or ToolCall(name="").id, name=s["name"],
                          args=_json_args(s["args"]))
                 for _, s in sorted(acc.items()) if s["name"]]
        if not native:
            text, calls = parse_prompt_tool_calls(text)
        return LLMResponse(text=text.strip(), tool_calls=calls, provider=self.name,
                           model=served_model, usage=usage)

    async def list_models(self) -> list[str]:
        try:
            r = await self.client.get(f"{self.base_url}/models", headers=self._headers())
            r.raise_for_status()
            return sorted(m.get("id", "") for m in r.json().get("data", []) if m.get("id"))
        except (httpx.HTTPError, ValueError):
            return []
