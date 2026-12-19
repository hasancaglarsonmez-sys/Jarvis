"""Google Gemini (generativelanguage REST API) sağlayıcısı.

- Native function calling (functionDeclarations)
- Gemini 3+ 'thoughtSignature' değerlerini geçmişte aynen geri gönderir
- Görsel girdi (inlineData)
- SSE akışı (streamGenerateContent?alt=sse)
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

import httpx

from .base import (Provider, StreamGuard, iter_sse, parse_prompt_tool_calls,
                   prompt_tools_instructions, render_prompt_tool_history)
from .types import LLMError, LLMResponse, Message, TextCallback, ToolCall, ToolSpec, maybe_await

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

_ALLOWED_SCHEMA_KEYS = {"type", "description", "enum", "properties", "required", "items",
                        "nullable", "minimum", "maximum", "minItems", "maxItems", "anyOf"}


def to_gemini_schema(schema: Any) -> Any:
    """JSON Schema -> Gemini Schema (OpenAPI alt kümesi)."""
    if not isinstance(schema, dict):
        return schema
    out: dict[str, Any] = {}
    typ = schema.get("type")
    if isinstance(typ, list):  # ["string", "null"]
        non_null = [t for t in typ if t != "null"]
        typ = non_null[0] if non_null else "string"
        out["nullable"] = True
    for key, value in schema.items():
        if key not in _ALLOWED_SCHEMA_KEYS or key == "type":
            continue
        if key == "properties":
            out["properties"] = {k: to_gemini_schema(v) for k, v in value.items()}
        elif key == "items":
            out["items"] = to_gemini_schema(value)
        elif key == "anyOf":
            out["anyOf"] = [to_gemini_schema(v) for v in value]
        elif key == "enum":
            out["enum"] = [str(v) for v in value]
        else:
            out[key] = value
    if typ:
        out["type"] = str(typ).upper()
    elif "properties" in out:
        out["type"] = "OBJECT"
    elif "anyOf" not in out:
        out["type"] = "STRING"
    if out.get("type") == "OBJECT" and not out.get("properties"):
        # Gemini boş OBJECT kabul etmez -> serbest JSON metni
        out = {"type": "STRING", "description": (schema.get("description", "") +
                                                 " (JSON metni olarak)").strip()}
    if "required" in out and "properties" in out:
        out["required"] = [r for r in out["required"] if r in out["properties"]]
        if not out["required"]:
            out.pop("required")
    return out


def function_declarations(tools) -> list[dict]:
    """ToolSpec listesi -> Gemini functionDeclarations (REST ve Live API ortak)."""
    decls = []
    for t in tools:
        d: dict[str, Any] = {"name": t.name, "description": t.description}
        params = to_gemini_schema(t.parameters)
        if params.get("type") == "OBJECT" and params.get("properties"):
            d["parameters"] = params
        decls.append(d)
    return decls


def _result_object(content: str) -> dict:
    try:
        parsed = json.loads(content)
        if isinstance(parsed, dict):
            return parsed
        return {"result": parsed}
    except (json.JSONDecodeError, TypeError):
        return {"result": content}


class GeminiProvider(Provider):
    kind = "gemini"

    def default_model(self) -> str:
        return "gemini-flash-latest"

    @property
    def base_url(self) -> str:
        return self.options.get("base_url", BASE_URL).rstrip("/")

    # ------------------------------------------------------------------ convert
    def _convert(self, messages: list[Message], native_tools: bool,
                 model: str = "") -> tuple[list[dict], str]:
        # Başka bir sağlayıcıdan gelen (imzasız) fonksiyon çağrıları için Gemini 3+'ün
        # belgelediği atlama imzası kullanılır.
        needs_sig = not model.startswith(("gemini-1", "gemini-2"))
        system_parts: list[str] = []
        contents: list[dict] = []
        if not native_tools:
            messages = render_prompt_tool_history(messages)

        def push(role: str, parts: list[dict]):
            if not parts:
                return
            if contents and contents[-1]["role"] == role:
                contents[-1]["parts"].extend(parts)
            else:
                contents.append({"role": role, "parts": list(parts)})

        for m in messages:
            if m.role == "system":
                system_parts.append(m.content)
                continue
            if m.role == "user":
                parts: list[dict] = []
                if m.content:
                    parts.append({"text": m.content})
                for img in m.images:
                    parts.append({"inlineData": {"mimeType": img.mime, "data": img.b64()}})
                push("user", parts or [{"text": "."}])
            elif m.role == "assistant":
                raw_parts = m.raw.get("gemini_parts") if native_tools else None
                if raw_parts:
                    push("model", raw_parts)
                    continue
                parts = []
                if m.content:
                    parts.append({"text": m.content})
                if native_tools:
                    for i, c in enumerate(m.tool_calls):
                        fc: dict[str, Any] = {"name": c.name, "args": c.args}
                        if c.provider_id:
                            fc["id"] = c.provider_id
                        part: dict[str, Any] = {"functionCall": fc}
                        if needs_sig and i == 0:
                            part["thoughtSignature"] = "skip_thought_signature_validator"
                        parts.append(part)
                push("model", parts or [{"text": "."}])
            elif m.role == "tool":
                fr: dict[str, Any] = {"name": m.name or "tool",
                                      "response": _result_object(m.content)}
                pid = m.raw.get("provider_id")
                if pid:
                    fr["id"] = pid
                parts = [{"functionResponse": fr}]
                for img in m.images:
                    parts.append({"inlineData": {"mimeType": img.mime, "data": img.b64()}})
                push("user", parts)
        return contents, "\n\n".join(p for p in system_parts if p)

    def _payload(self, messages, tools, model, temperature, max_tokens, thinking: str | None):
        native = bool(tools) and self.tools_mode == "native"
        contents, system = self._convert(messages, native, model)
        if tools and not native:
            system = system + "\n" + prompt_tools_instructions(tools)
        payload: dict[str, Any] = {"contents": contents}
        if system:
            payload["systemInstruction"] = {"parts": [{"text": system}]}
        if native:
            payload["tools"] = [{"functionDeclarations": function_declarations(tools)}]
            payload["toolConfig"] = {"functionCallingConfig": {"mode": "AUTO"}}
        gen: dict[str, Any] = {}
        if temperature is not None:
            gen["temperature"] = temperature
        if max_tokens:
            gen["maxOutputTokens"] = max_tokens
        if thinking:
            if model.startswith("gemini-2"):
                gen["thinkingConfig"] = {"thinkingBudget": {"low": 512, "medium": 4096,
                                                            "high": -1}.get(thinking, -1)}
            else:
                gen["thinkingConfig"] = {"thinkingLevel": thinking}
        if gen:
            payload["generationConfig"] = gen
        payload["safetySettings"] = [
            {"category": c, "threshold": "BLOCK_ONLY_HIGH"} for c in (
                "HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_HATE_SPEECH",
                "HARM_CATEGORY_SEXUALLY_EXPLICIT", "HARM_CATEGORY_DANGEROUS_CONTENT")]
        return payload, native

    # --------------------------------------------------------------------- chat
    async def chat(self, messages, tools=None, *, model=None, tier="smart", on_text=None,
                   temperature=None, max_tokens=None) -> LLMResponse:
        if not self.api_key:
            raise LLMError(f"{self.name}: API anahtarı yok", retryable=True, provider=self.name)
        model = model or self.model_for(tier)
        thinking = self.options.get(f"thinking_{tier}", self.options.get("thinking"))
        attempt_thinking = thinking
        for attempt in range(3):
            payload, native = self._payload(messages, tools, model, temperature, max_tokens,
                                            attempt_thinking)
            try:
                if on_text:
                    return await self._stream(model, payload, native, on_text)
                return await self._once(model, payload, native)
            except LLMError as e:
                body = str(e).lower()
                if e.status == 400 and attempt_thinking and "thinking" in body:
                    attempt_thinking = None  # model düşünme ayarını desteklemiyor
                    continue
                if e.status in (500, 503) and attempt < 2:
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                raise
        raise LLMError(f"{self.name}: yanıt alınamadı", retryable=True, provider=self.name)

    def _headers(self):
        return {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

    async def _once(self, model: str, payload: dict, native: bool) -> LLMResponse:
        url = f"{self.base_url}/models/{model}:generateContent"
        try:
            r = await self.client.post(url, headers=self._headers(), json=payload)
        except httpx.HTTPError as e:
            raise LLMError(f"{self.name}: bağlantı hatası: {e}", retryable=True,
                           provider=self.name) from e
        if r.status_code != 200:
            raise self._http_error(r.status_code, r.text)
        data = r.json()
        return self._parse([data], model, native)

    async def _stream(self, model: str, payload: dict, native: bool,
                      on_text: TextCallback) -> LLMResponse:
        url = f"{self.base_url}/models/{model}:streamGenerateContent?alt=sse"
        chunks: list[dict] = []
        guard = StreamGuard(on_text) if not native else None
        try:
            async with self.client.stream("POST", url, headers=self._headers(),
                                          json=payload) as r:
                if r.status_code != 200:
                    body = (await r.aread()).decode("utf-8", "replace")
                    raise self._http_error(r.status_code, body)
                async for event in iter_sse(r):
                    try:
                        data = json.loads(event)
                    except json.JSONDecodeError:
                        continue
                    chunks.append(data)
                    for cand in data.get("candidates", [])[:1]:
                        for part in cand.get("content", {}).get("parts", []):
                            if part.get("thought"):
                                continue
                            t = part.get("text")
                            if t:
                                if guard:
                                    await guard.feed(t)
                                else:
                                    await maybe_await(on_text(t))
        except httpx.HTTPError as e:
            raise LLMError(f"{self.name}: akış hatası: {e}", retryable=True,
                           provider=self.name) from e
        if guard:
            await guard.flush()
        return self._parse(chunks, model, native)

    def _parse(self, chunks: list[dict], model: str, native: bool) -> LLMResponse:
        parts: list[dict] = []
        usage: dict = {}
        finish = ""
        block_reason = ""
        for data in chunks:
            if "usageMetadata" in data:
                usage = data["usageMetadata"]
            pf = data.get("promptFeedback") or {}
            if pf.get("blockReason"):
                block_reason = pf["blockReason"]
            for cand in data.get("candidates", [])[:1]:
                finish = cand.get("finishReason", finish)
                for part in cand.get("content", {}).get("parts", []):
                    # Ardışık düz metin parçalarını birleştir (imza taşımayanlar)
                    if (parts and "text" in part and "text" in parts[-1]
                            and not part.get("thought") and not parts[-1].get("thought")
                            and "thoughtSignature" not in parts[-1]
                            and "thoughtSignature" not in part):
                        parts[-1]["text"] += part["text"]
                    else:
                        parts.append(dict(part))
        if block_reason and not parts:
            raise LLMError(f"{self.name}: istek engellendi ({block_reason})", status=400,
                           provider=self.name)
        text_chunks: list[str] = []
        calls: list[ToolCall] = []
        for p in parts:
            if p.get("thought"):
                continue
            if "text" in p:
                text_chunks.append(p["text"])
            fc = p.get("functionCall")
            if fc:
                calls.append(ToolCall(name=fc.get("name", ""), args=fc.get("args") or {},
                                      provider_id=fc.get("id")))
        text = "".join(text_chunks).strip()
        raw: dict[str, Any] = {}
        if native:
            raw["gemini_parts"] = parts
        else:
            text, calls = parse_prompt_tool_calls(text)
        if not text and not calls and finish not in ("STOP", ""):
            text = f"(Model yanıtı boş döndü: {finish})"
        return LLMResponse(text=text, tool_calls=calls, raw=raw, provider=self.name,
                           model=model, usage=usage)

    async def list_models(self) -> list[str]:
        if not self.api_key:
            return []
        try:
            r = await self.client.get(f"{self.base_url}/models", headers=self._headers(),
                                      params={"pageSize": 200})
            r.raise_for_status()
        except httpx.HTTPError:
            return []
        names = []
        for m in r.json().get("models", []):
            if "generateContent" in m.get("supportedGenerationMethods", []):
                names.append(m.get("name", "").removeprefix("models/"))
        return sorted(names)

    async def transcribe(self, wav_bytes: bytes, language_hint: str = "tr") -> str:
        """Gemini ile ses -> metin (STT yedeği)."""
        model = self.model_for("fast")
        payload = {
            "contents": [{"role": "user", "parts": [
                {"text": "Bu ses kaydını kelimesi kelimesine yazıya dök. Sadece metni yaz, "
                         f"açıklama ekleme. Muhtemel dil: {language_hint}."},
                {"inlineData": {"mimeType": "audio/wav",
                                "data": __import__("base64").b64encode(wav_bytes).decode()}},
            ]}],
            "generationConfig": {"temperature": 0},
        }
        resp = await self._once(model, payload, native=True)
        return resp.text.strip()
