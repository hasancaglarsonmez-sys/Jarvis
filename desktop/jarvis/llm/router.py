"""Sağlayıcılar arası yönlendirme: sıra, otomatik yedekleme (failover), geçici soğuma (cooldown)
ve bir görev boyunca aynı sağlayıcıda kalma (sticky)."""

from __future__ import annotations

import logging
import time
from typing import TYPE_CHECKING, Optional

from .base import Provider
from .cli_providers import ClaudeCodeProvider, CodexProvider
from .errors import all_failed
from .gemini import GeminiProvider
from .openai_compat import OpenAICompatProvider
from .types import LLMError, LLMResponse, Message, TextCallback, ToolSpec

if TYPE_CHECKING:
    from ..config import Config

log = logging.getLogger("jarvis.llm")


class LLMRouter:
    def __init__(self, providers: list[Provider], order: list[str] | None = None,
                 temperature: float | None = 0.4):
        self.providers = {p.name: p for p in providers}
        self.order = [n for n in (order or []) if n in self.providers]
        self.order += [n for n in self.providers if n not in self.order]
        self.temperature = temperature
        self._cooldown: dict[str, float] = {}
        self.last_provider: Optional[str] = None
        self.last_model: Optional[str] = None
        self.on_notice = None  # callable(str): model değişimi gibi bildirimler

    def available(self) -> list[Provider]:
        return [self.providers[n] for n in self.order if self.providers[n].configured]

    def get(self, name: str) -> Optional[Provider]:
        return self.providers.get(name)

    def status(self) -> list[dict]:
        now = time.time()
        return [{
            "name": p.name, "kind": p.kind, "configured": p.configured,
            "models": p.models, "tools_mode": p.tools_mode,
            "cooldown": max(0, int(self._cooldown.get(p.name, 0) - now)),
            **p.status_extra(),
        } for p in (self.providers[n] for n in self.order)]

    async def chat(self, messages: list[Message], tools: list[ToolSpec] | None = None, *,
                   tier: str = "smart", on_text: TextCallback | None = None,
                   prefer: str | None = None, temperature: float | None = None,
                   max_tokens: int | None = None) -> LLMResponse:
        candidates = self.available()
        if not candidates:
            raise LLMError(
                "Hiçbir yapay zekâ sağlayıcısı ayarlı değil. Ayarlar'dan Gemini, Abacus.AI "
                "veya FreeLLMAPI anahtarı ekleyin.", provider="router")
        if prefer and prefer in self.providers:
            candidates.sort(key=lambda p: 0 if p.name == prefer else 1)
        now = time.time()
        ready = [p for p in candidates if self._cooldown.get(p.name, 0) <= now]
        if not ready:  # hepsi soğumadaysa yine de en erken açılanı dene
            ready = sorted(candidates, key=lambda p: self._cooldown.get(p.name, 0))
        errors: list[LLMError] = []
        for p in ready:
            try:
                resp = await p.chat(messages, tools, tier=tier, on_text=on_text,
                                    temperature=self.temperature if temperature is None
                                    else temperature, max_tokens=max_tokens)
                self.last_provider, self.last_model = p.name, resp.model
                if resp.raw.get("notice"):
                    log.info("%s", resp.raw["notice"])
                    if self.on_notice:
                        self.on_notice(resp.raw["notice"])
                return resp
            except LLMError as e:
                log.warning("LLM sağlayıcı hatası (%s): %s", p.name, e)
                errors.append(e if e.provider else LLMError(str(e), status=e.status, provider=p.name,
                                                            retry_at=e.retry_at, say=e.say))
                if e.retry_at:
                    self._cooldown[p.name] = min(e.retry_at, time.time() + 900)
                elif e.status == 429:
                    self._cooldown[p.name] = time.time() + 45
                elif e.status in (401, 403):
                    self._cooldown[p.name] = time.time() + 600
                elif e.net == "connect":
                    self._cooldown[p.name] = time.time() + 60   # kapalı program her sözde beklenmesin
                elif e.retryable:
                    self._cooldown[p.name] = time.time() + 10
                continue
        raise LLMError("Tüm sağlayıcılar başarısız oldu:\n- " + "\n- ".join(map(str, errors)),
                       provider="router", say=all_failed(errors))

    async def aclose(self):
        for p in self.providers.values():
            await p.aclose()


def build_provider(pc, api_key: str) -> Provider:
    common = dict(api_key=api_key, models=pc.models, tools_mode=pc.tools_mode,
                  options=pc.options)
    if pc.type == "gemini":
        opts = dict(pc.options)
        if pc.base_url:
            opts["base_url"] = pc.base_url
        common["options"] = opts
        return GeminiProvider(pc.name, **common)
    if pc.type == "claude_cli":
        return ClaudeCodeProvider(pc.name, **common)
    if pc.type == "codex_cli":
        return CodexProvider(pc.name, **common)
    return OpenAICompatProvider(pc.name, base_url=pc.base_url, **common)


def build_router(cfg: "Config") -> LLMRouter:
    providers = []
    for pc in cfg.llm.providers:
        if not pc.enabled:
            continue
        providers.append(build_provider(pc, cfg.effective_key(pc)))
    return LLMRouter(providers, cfg.llm.order, cfg.llm.temperature)
