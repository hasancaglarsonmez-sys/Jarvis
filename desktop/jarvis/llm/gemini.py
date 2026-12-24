"""Google Gemini (generativelanguage REST API) sağlayıcısı.

- Native function calling (functionDeclarations)
- Gemini 3+ 'thoughtSignature' değerlerini geçmişte aynen geri gönderir
- Görsel girdi (inlineData)
- SSE akışı (streamGenerateContent?alt=sse)
- Ücretsiz model havuzu: kota dolunca / model yoğunsa sıradaki ücretsiz modele geçer
  (bkz. gemini_free.py); Gemma son çare olarak metin tabanlı araç moduyla kullanılır.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from typing import Any

import httpx

from .base import (Provider, StreamGuard, iter_sse, parse_prompt_tool_calls,
                   prompt_tools_instructions, render_prompt_tool_history)
from .gemini_free import ModelPool, classify_error, is_gemma
from .types import LLMError, LLMResponse, Message, TextCallback, ToolCall, ToolSpec, maybe_await

log = logging.getLogger("jarvis.llm.gemini")
MODELS_TTL = 6 * 3600
WAIT_MAX = 25.0  # tüm modeller doluysa en fazla bu kadar bekleyip yeniden dener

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

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self.pool = ModelPool()

    def default_model(self) -> str:
        return "gemini-flash-latest"

    @property
    def free_only(self) -> bool:
        return bool(self.options.get("free_only", True))

    @property
    def auto_switch(self) -> bool:
        return bool(self.options.get("auto_switch", True))

    def status_extra(self) -> dict:
        return {"free_only": self.free_only, **self.pool.status()}

    @property
    def base_url(self) -> str:
        return self.options.get("base_url", BASE_URL).rstrip("/")

    # ------------------------------------------------------------------ convert
    def _convert(self, messages: list[Message], native_tools: bool,
                 model: str = "") -> tuple[list[dict], str]:
        # Başka bir sağlayıcıdan gelen (imzasız) fonksiyon çağrıları için Gemini 3+'ün
        # belgelediği atlama imzası kullanılır.
        needs_sig = not model.startswith(("gemini-1", "gemini-2", "gemma"))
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
                if raw_parts and m.raw.get("gemini_model") not in (None, model):
                    # Başka modelin düşünce imzaları bu modelde geçersiz olabilir
                    raw_parts = None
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
        gemma = is_gemma(model)  # Gemma: sistem talimatı ve native araç çağrısı yok
        native = bool(tools) and self.tools_mode == "native" and not gemma
        contents, system = self._convert(messages, native, model)
        if tools and not native:
            system = system + "\n" + prompt_tools_instructions(tools)
        payload: dict[str, Any] = {"contents": contents}
        if system and gemma:
            head = {"text": "[TALİMATLAR]\n" + system + "\n[/TALİMATLAR]"}
            if contents and contents[0]["role"] == "user":
                contents[0]["parts"].insert(0, head)
            else:
                contents.insert(0, {"role": "user", "parts": [head]})
            thinking = None
        elif system:
            payload["systemInstruction"] = {"parts": [{"text": system}]}
        if native:
            payload["tools"] = [{"functionDeclarations": function_declarations(tools)}]
            payload["toolConfig"] = {"functionCallingConfig": {"mode": "AUTO"}}
        gen: dict[str, Any] = {}
        if temperature is not None:
            gen["temperature"] = temperature
        if max_tokens:
            gen["maxOutputTokens"] = max_tokens
        mode = self._think_mode(model)
        if thinking and mode != "none":
            if mode == "budget":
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
    async def _discover(self) -> list[str]:
        now = time.time()
        if now - self.pool.discovered_at < MODELS_TTL:
            return self.pool.discovered
        names = await self.list_models()
        self.pool.discovered = names
        # liste alınamadıysa 10 dk sonra yeniden dene
        self.pool.discovered_at = now if names else now - MODELS_TTL + 600
        return names

    async def model_chain(self, tier: str = "smart", model: str | None = None) -> list[str]:
        configured = model or self.model_for(tier)
        if not self.auto_switch:
            return [configured]
        await self._discover()
        return self.pool.chain(configured, tier=tier, free_only=self.free_only)

    async def chat(self, messages, tools=None, *, model=None, tier="smart", on_text=None,
                   temperature=None, max_tokens=None) -> LLMResponse:
        if not self.api_key:
            raise LLMError(f"{self.name}: API anahtarı yok", retryable=True, provider=self.name)
        thinking = self.options.get(f"thinking_{tier}", self.options.get("thinking"))
        if thinking is None and tier in ("game", "fast"):
            thinking = "low"  # hızlı yanıt / oyun kararları: az düşünme (sınırsız düşünme 10-30 sn sürebilir)
        first = model or self.model_for(tier)
        chain = [first]
        expanded = not self.auto_switch  # diğer modeller yalnızca gerekince keşfedilir
        tried: list[str] = []
        waited = False
        while True:
            m = next((x for x in chain if x not in tried and not self.pool.cooling(x)), None)
            if m is None:
                if not expanded:
                    chain, expanded = await self.model_chain(tier, model), True
                    continue
                soon_m, soon_t = self.pool.soonest(chain)
                delay = soon_t - time.time()
                if waited or delay > WAIT_MAX:
                    break
                # Hepsi dolu ama biri birazdan açılıyor: bekle ve onu dene
                await asyncio.sleep(max(0.0, delay))
                self.pool.cooldown.pop(soon_m, None)
                tried = [x for x in tried if x != soon_m]
                waited = True
                continue
            tried.append(m)
            try:
                resp = await self._chat_model(m, messages, tools, on_text, temperature,
                                              max_tokens, thinking)
            except LLMError as e:
                info = classify_error(e.status, str(e)) if self.auto_switch else None
                if info is None:
                    raise
                self.pool.mark(m, info)
                log.info("Gemini %s: %s → sıradaki model", m, info.detail)
                continue
            self.pool.last_used = m
            if m == first:
                self.pool.last_switch = ""
            else:
                why = self.pool.cooldown.get(first, (0, ""))[1] or "dolu"
                self.pool.last_switch = f"{first} {why} → {m}"
                resp.raw["notice"] = f"Gemini: {self.pool.last_switch}"
            return resp
        soon_m, soon_t = self.pool.soonest(chain)
        when = time.strftime("%H:%M", time.localtime(soon_t))
        raise LLMError(
            f"{self.name}: ücretsiz modellerin kotası şu an dolu ({', '.join(chain[:4])}). "
            f"En erken {soon_m} {when}'de açılıyor.", status=429, retryable=True,
            provider=self.name, retry_at=soon_t)

    def _think_mode(self, model: str) -> str:
        """2.x → bütçe, 3.x → düzey. "gemini-flash-latest" gibi takma adın sürümü bilinmez: düzey
        reddedilirse bütçe, o da reddedilirse ayarsız gönderilir (model başına öğrenilir)."""
        known = self.__dict__.setdefault("_think_modes", {})
        return known.get(model) or ("budget" if model.startswith("gemini-2") else "level")

    async def _chat_model(self, model, messages, tools, on_text, temperature, max_tokens,
                          thinking) -> LLMResponse:
        attempt_thinking = thinking
        for attempt in range(4):
            payload, native = self._payload(messages, tools, model, temperature, max_tokens,
                                            attempt_thinking)
            try:
                if on_text:
                    return await self._stream(model, payload, native, on_text)
                return await self._once(model, payload, native)
            except LLMError as e:
                body = str(e).lower()
                if e.status == 400 and attempt_thinking and "thinking" in body and \
                        self._think_mode(model) != "none":
                    # model bu düşünme ayarını desteklemiyor: sıradaki biçimi dene, öğren
                    nxt = {"level": "budget"}.get(self._think_mode(model), "none")
                    self.__dict__.setdefault("_think_modes", {})[model] = nxt
                    continue
                if e.status in (500, 503) and attempt == 0:
                    await asyncio.sleep(1.0)  # bir kez dene, sonra sıradaki modele geç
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
            raw["gemini_model"] = model
        else:
            text, calls = parse_prompt_tool_calls(text)
        if not text and not calls and finish not in ("STOP", ""):
            text = f"(Model yanıtı boş döndü: {finish})"
        return LLMResponse(text=text, tool_calls=calls, raw=raw, provider=self.name,
                           model=model, usage=usage)

    async def list_models(self) -> list[str]:
        if not self.api_key:
            return []
        names: list[str] = []
        token = ""
        try:
            for _ in range(5):
                params: dict[str, Any] = {"pageSize": 200}
                if token:
                    params["pageToken"] = token
                r = await self.client.get(f"{self.base_url}/models", headers=self._headers(),
                                          params=params)
                r.raise_for_status()
                data = r.json()
                for m in data.get("models", []):
                    if "generateContent" in m.get("supportedGenerationMethods", []):
                        names.append(m.get("name", "").removeprefix("models/"))
                token = data.get("nextPageToken") or ""
                if not token:
                    break
        except Exception:  # noqa: BLE001 — liste alınamazsa yedek adlar kullanılır
            return sorted(set(names))
        return sorted(set(names))

    async def transcribe(self, wav_bytes: bytes, language_hint: str = "tr") -> str:
        """Gemini ile ses -> metin (STT yedeği)."""
        chain = await self.model_chain("fast")
        model = next((m for m in chain if not self.pool.cooling(m) and not is_gemma(m)),
                     chain[0])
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
