"""Gemini ücretsiz model havuzu.

Google'ın ücretsiz katmanında her modelin ayrı dakikalık/günlük kotası vardır. Bir model
dolunca (HTTP 429), yoğunsa (503) ya da kaldırılmışsa (404) Jarvis o modeli soğumaya alır
ve sıradaki ücretsiz modelle devam eder. Model adları sabit yazılmaz: anahtarın erişebildiği
modeller ListModels ile keşfedilir, sürüme göre sıralanır; liste alınamazsa takma adlar
(…-latest) ve bilinen adlar denenir.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field

# Liste alınamazsa denenecekler (ilk ikisi Google'ın her zaman en yeni modele giden takma adları)
FALLBACK_MODELS = [
    "gemini-flash-latest", "gemini-flash-lite-latest",
    "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-2.0-flash-lite",
    "gemma-3-27b-it",
]
_EXCLUDE = ("image", "tts", "audio", "live", "embed", "computer-use", "robotics", "aqa",
            "imagen", "veo", "learnlm", "-thinking-exp", "nano", "deep-research", "lyria")
MAX_CHAIN = 8
_VER = re.compile(r"(?:gemini|gemma)-(\d+(?:\.\d+)?)")
_SIZE = re.compile(r"-(\d+)b\b")


def is_pro(model: str) -> bool:
    return "-pro" in model or model.endswith("pro")


def is_gemma(model: str) -> bool:
    return model.startswith("gemma")


def usable(model: str, free_only: bool = True) -> bool:
    m = model.lower()
    if any(x in m for x in _EXCLUDE):
        return False
    if m.startswith("gemma"):
        if "3n" in m or "-e2b" in m or "-e4b" in m:
            return False
        size = _SIZE.search(m)
        return bool(size) and int(size.group(1)) >= 12
    if not m.startswith("gemini"):
        return False
    if "flash" in m:
        return True
    return (not free_only) and "pro" in m


def _key(model: str, tier: str):
    m = model.lower()
    ver = _VER.search(m)
    v = float(ver.group(1)) if ver else 0.0
    gemma = m.startswith("gemma")
    lite = "lite" in m
    preview = any(x in m for x in ("preview", "exp"))
    alias = m.endswith("-latest")
    pro = is_pro(m)
    # Hızlı katmanlarda hafif (lite) modeller öne alınmaz ama ağır pro geriye itilir
    pro_rank = (0 if tier == "smart" else 1) if pro else (1 if tier == "smart" else 0)
    return (gemma, not alias, pro_rank, -v, lite, preview, len(m), m)


def rank_models(names: list[str], *, free_only: bool = True, tier: str = "smart") -> list[str]:
    """Kullanılabilir modelleri iyi→zayıf sıralar; aynı aileden en fazla 2 sürüm tutar."""
    seen: set[str] = set()
    out: list[str] = []
    family_count: dict[tuple, int] = {}
    for n in sorted({x for x in names if usable(x, free_only)}, key=lambda x: _key(x, tier)):
        ver = _VER.search(n)
        fam = (ver.group(1) if ver else n, "lite" in n, is_pro(n), is_gemma(n))
        if family_count.get(fam, 0) >= 2 and not n.endswith("-latest"):
            continue
        family_count[fam] = family_count.get(fam, 0) + 1
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out


def _next_pacific_midnight(now: float) -> float:
    """Günlük kotalar Pasifik saatiyle gece yarısı yenilenir (~08:00 UTC kışın)."""
    day = 86400
    reset = (now // day) * day + 8 * 3600
    return reset + day if reset <= now else reset


@dataclass
class QuotaInfo:
    kind: str            # minute | day | free_zero | overloaded | gone | other
    retry_at: float
    detail: str = ""


def classify_error(status: int | None, body: str, now: float | None = None) -> QuotaInfo | None:
    """Gemini hata gövdesinden: bu model başka modelle aşılabilir mi, ne zaman açılır?

    None dönerse hata modelden bağımsızdır (geçersiz anahtar, bağlantı vb.)."""
    now = time.time() if now is None else now
    low = (body or "").lower()
    retry_delay = None
    quota_ids: list[str] = []
    try:
        j = json.loads(body[body.find("{"):]) if "{" in (body or "") else {}
        for d in (j.get("error") or {}).get("details") or []:
            t = d.get("@type", "")
            if t.endswith("RetryInfo"):
                m = re.match(r"([\d.]+)s", str(d.get("retryDelay", "")))
                if m:
                    retry_delay = float(m.group(1))
            if t.endswith("QuotaFailure"):
                quota_ids += [v.get("quotaId", "") for v in d.get("violations") or []]
    except (json.JSONDecodeError, AttributeError, TypeError, ValueError):
        pass
    if status == 429 or "resource_exhausted" in low or "quota" in low and status in (400, 403):
        ids = " ".join(quota_ids).lower()
        if re.search(r"limit\"?:\s*0\b", low):
            return QuotaInfo("free_zero", now + 86400, "ücretsiz katmanda yok")
        if "perday" in ids or "per day" in low or "daily" in low:
            return QuotaInfo("day", _next_pacific_midnight(now), "günlük kota doldu")
        return QuotaInfo("minute", now + max(5.0, min(retry_delay or 60.0, 3600.0)),
                         "dakikalık kota doldu")
    if status in (500, 502, 503, 504) or "overloaded" in low or "unavailable" in low:
        return QuotaInfo("overloaded", now + (retry_delay or 30.0), "yoğun")
    if status == 404 or (status == 400 and any(k in low for k in (
            "not found", "is not supported", "not supported for", "unsupported model",
            "is not available", "no longer available", "deprecated"))):
        return QuotaInfo("gone", now + 86400, "erişilemiyor")
    if status == 403 and "model" in low and "api key" not in low:
        return QuotaInfo("gone", now + 86400, "bu anahtara kapalı")
    return None


@dataclass
class ModelPool:
    """Model başına soğuma zamanları + keşfedilen model listesi önbelleği."""
    cooldown: dict[str, tuple[float, str]] = field(default_factory=dict)
    discovered: list[str] = field(default_factory=list)
    discovered_at: float = 0.0
    last_used: str = ""
    last_switch: str = ""

    def cooling(self, model: str, now: float | None = None) -> bool:
        now = time.time() if now is None else now
        until = self.cooldown.get(model, (0.0, ""))[0]
        return until > now

    def mark(self, model: str, info: QuotaInfo):
        self.cooldown[model] = (info.retry_at, info.detail)

    def soonest(self, models: list[str]) -> tuple[str, float]:
        best = min(models, key=lambda m: self.cooldown.get(m, (0.0, ""))[0])
        return best, self.cooldown.get(best, (0.0, ""))[0]

    def chain(self, configured: str, *, tier: str, free_only: bool) -> list[str]:
        names = self.discovered or FALLBACK_MODELS
        ranked = rank_models(names, free_only=free_only, tier=tier)
        out: list[str] = []
        if configured:  # ayarlardaki model her zaman önce denenir
            out.append(configured)
        for m in ranked:
            if m not in out:
                out.append(m)
        return out[:MAX_CHAIN]

    def status(self, now: float | None = None) -> dict:
        now = time.time() if now is None else now
        cool = {m: {"until": int(t), "why": why} for m, (t, why) in self.cooldown.items()
                if t > now}
        return {"model": self.last_used, "switch": self.last_switch, "cooling": cool}
