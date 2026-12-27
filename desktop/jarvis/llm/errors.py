"""Sağlayıcı hatalarının insanca açıklaması: ağ hatası neydi, sınır ne zaman açılır, kullanıcı ne yapabilir.

httpx'in zaman aşımı ve kopma hatalarının metni BOŞTUR ("akış hatası: " diye bitip hiçbir şey söylemezdi);
burada her hatanın türü adlandırılır. Telefon karşılığı: js/llm.js (netError, explainError)."""

from __future__ import annotations

import re
import time
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import httpx

from .types import LLMError

LABELS = {"chatgpt": "ChatGPT", "claude": "Claude", "gemini": "Gemini", "abacus": "Abacus.AI",
          "freellmapi": "FreeLLMAPI"}
_LOCAL = {"localhost", "127.0.0.1", "::1", "0.0.0.0"}


def label(name: str) -> str:
    return LABELS.get(name, name)


def net_kind(e: Exception) -> str:
    """connect: hiç bağlanılamadı · timeout: bağlandı ama yanıt gelmedi · cut: bağlantı koptu."""
    if isinstance(e, (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout, httpx.ProxyError)):
        return "connect"
    if isinstance(e, httpx.TimeoutException):
        return "timeout"
    return "cut"


def net_error(name: str, e: Exception, *, url: str = "", streamed: bool = False) -> LLMError:
    kind = net_kind(e)
    host = urlsplit(url).netloc if url else ""
    local = (urlsplit(url).hostname or "") in _LOCAL if url else False
    if kind == "connect" and local:
        say = f"program çalışmıyor ({host} yanıt vermiyor)"
    elif kind == "connect":
        say = "sunucuya bağlanamadım; internet bağlantınıza bakın"
    elif kind == "timeout":
        say = "zamanında yanıt vermedi"
    else:
        say = "bağlantı yanıt tamamlanmadan koptu" if streamed else "bağlantı yanıt gelmeden koptu"
    detail = " ".join(x for x in (type(e).__name__, str(e).strip()) if x)
    return LLMError(f"{name}: {say} [{detail}]", retryable=True, provider=name, say=say, net=kind,
                    streamed=streamed)


_MONTHS = {m: i + 1 for i, m in enumerate(
    "jan feb mar apr may jun jul aug sep oct nov dec".split())}
_AT = re.compile(r"(?:try again|resets?|available again)\s+(?:at|on)\s+"
                 r"(?:([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?,?\s*(?:at\s+)?)?"
                 r"(\d{1,2}):(\d{2})\s*([ap]\.?m)?", re.I)
_IN = re.compile(r"(\d+)\s*(d|h|m)(?:ays?|ours?|rs?|in(?:ute)?s?)?\b", re.I)


def retry_time(text: str, now: float | None = None) -> float | None:
    """"try again at 6:47 PM", "… at Dec 29th, 2026 6:47 PM", "try again in 3 hours 20 minutes" → zaman."""
    now = time.time() if now is None else now
    base = datetime.fromtimestamp(now)
    m = _AT.search(text or "")
    if m:
        mon, day, year, hh, mm, ap = m.groups()
        h = int(hh) % 12 + (12 if ap[0].lower() == "p" else 0) if ap else int(hh)
        if h > 23 or int(mm) > 59:
            return None
        try:
            if mon and mon.lower() in _MONTHS:
                at = datetime(int(year or base.year), _MONTHS[mon.lower()], int(day), h, int(mm))
                if not year and at < base:
                    at = at.replace(year=base.year + 1)
            else:
                at = base.replace(hour=h, minute=int(mm), second=0, microsecond=0)
                if at <= base:
                    at += timedelta(days=1)
        except ValueError:
            return None
        return at.timestamp()
    i = (text or "").lower().find("try again in ")
    if i >= 0:
        sec = sum(int(n) * {"d": 86400, "h": 3600, "m": 60}[u.lower()]
                  for n, u in _IN.findall(text[i + 13:i + 60]))
        return now + sec if sec else None
    return None


def when(at: float, now: float | None = None) -> str:
    """Saat sözü: bugünse "18:47", yarınsa "yarın 18:47", daha uzaksa "29.12. 18:47"."""
    t, n = datetime.fromtimestamp(at), datetime.fromtimestamp(time.time() if now is None else now)
    days = (t.date() - n.date()).days
    return ("" if days <= 0 else "yarın " if days == 1 else f"{t:%d.%m.} ") + f"{t:%H:%M}"


def explain(e: LLMError, now: float | None = None) -> str:
    """Tek cümlelik Türkçe sebep (sağlayıcı adı olmadan)."""
    if e.say:
        return e.say
    low = str(e).lower()
    if e.status == 429 or "usage limit" in low or "quota" in low:
        return "kullanım sınırı doldu" + (f"; {when(e.retry_at, now)} gibi yeniden açılır" if e.retry_at else
                                          "; biraz sonra yeniden açılır")
    if e.status in (401, 403):
        return ("oturum kapalı ya da anahtar kabul edilmedi; Ayarlar → Yapay zekâ bölümünden yeniden girin")
    if e.status in (500, 502, 503, 504, 529):
        return "sunucusu şu an yoğun"
    text = str(e)
    if e.provider and text.startswith(e.provider + ":"):
        text = text[len(e.provider) + 1:].strip()
    return text[:240]


def all_failed(errors: list[LLMError]) -> str:
    """Hiçbiri yanıt vermediğinde kullanıcıya gösterilecek metin."""
    lines = [f"- **{label(e.provider or 'Yapay zekâ')}:** {explain(e)}." for e in errors]
    tail = "Birazdan yeniden deneyin; sürerse Ayarlar → Yapay zekâ bölümünden başka bir sağlayıcı ekleyebilirsiniz."
    return ("Şu an hiçbir yapay zekâ servisinden yanıt alamıyorum:\n" + "\n".join(lines) + "\n\n" + tail)
