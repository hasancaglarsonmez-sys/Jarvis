"""Hızlı yerel komutlar: sık kullanılan basit istekler LLM'e gitmeden ~50 ms'de yürütülür.

Örnekler: "saat kaç", "enter'a bas", "google'da arduino servo ara", "chrome'u aç". Bilgisayara doğrudan verilen sözler ("sesi %30 yap",
"chrome'u sola al", "ekranı kilitle") js/pc-rules.json'dadır (tools/pc/soz.py). Emin olunamayan her şey LLM agent'ına bırakılır (None döner)."""

from __future__ import annotations

import datetime as dt
import re
import sys
from typing import Awaitable, Callable, Optional
from urllib.parse import quote_plus

Handler = Callable[[re.Match, "FastIntents", object], Awaitable[Optional[str]]]

class FastIntents:
    def __init__(self, registry):
        self.registry = registry
        self.rules: list[tuple[re.Pattern, Handler]] = []
        self._build()

    async def call(self, name: str, ctx, **args) -> str:
        res = await self.registry.call(name, args, ctx)
        return res.text if res.ok else ""

    def rule(self, pattern: str):
        def deco(fn: Handler):
            self.rules.append((re.compile(pattern, re.I), fn))
            return fn
        return deco

    async def try_handle(self, text: str, ctx) -> Optional[str]:
        t = text.strip().rstrip(".!?").strip()
        t = re.sub(r"^(jarvis|hey jarvis|cervis)[,\s]+", "", t, flags=re.I)
        t = re.sub(r"\s+(lütfen|please|hemen|bakalım)$", "", t, flags=re.I)
        pilot = getattr(getattr(ctx, "agent", None), "game", None)
        if not (pilot is not None and pilot.active):
            from ..tools.pc import soz
            r = await soz.yap(text, ctx)
            if r is not None and r.ok:
                return r.text
        if len(t) > 90 or " ve " in t or " sonra " in t or " and " in t:
            return None  # birleşik istekler agent'a
        for pat, fn in self.rules:
            m = pat.fullmatch(t)
            if m:
                try:
                    out = await fn(m, self, ctx)
                except Exception:
                    return None
                if out:
                    return out
        return None

    # ------------------------------------------------------------------ rules
    def _build(self):
        win = sys.platform == "win32"
        r = self.rule

        # ---- oyun modu (pilot çalışırken): durdur / duraklat / devam
        def _pilot(ctx):
            g = getattr(getattr(ctx, "agent", None), "game", None)
            return g if g is not None and g.active else None

        @r(r"(?:oyunu|oynamayı|oyun modunu)\s+(?:durdur|bitir|bırak|kapat|sonlandır)|oynamayı bırak")
        async def game_stop(m, s, ctx):
            g = _pilot(ctx)
            return await g.stop("kullanıcı istedi") if g else None

        @r(r"(?:oyunu\s+)?(?:duraklat|beklet)|oyunu durdur(?:up)? bekle|pause (?:the )?game")
        async def game_pause(m, s, ctx):
            g = _pilot(ctx)
            return g.pause(True, "kullanıcı istedi") if g else None

        @r(r"(?:oyuna\s+)?devam(?:\s+et)?|oynamaya devam(?:\s+et)?|resume(?: (?:the )?game)?")
        async def game_resume(m, s, ctx):
            g = _pilot(ctx)
            return g.pause(False) if g and g.paused else None

        # ---- klavye: "enter'a bas", "ctrl+c bas", "w tuşunu 3 saniye basılı tut"
        def _keyname(raw: str) -> Optional[str]:
            from ..tools.computer import win32
            k = raw.strip().lower()
            k = re.sub(r"\s*(?:tuşuna|tuşlarına|tuşunu|tuşlarını|tuşu|tuşları|tuş)$", "", k)
            if "'" in k or "’" in k:
                k = re.split(r"['’]", k)[0]
            k = re.sub(r"\s*\+\s*", "+", k).replace(" ", "")
            try:
                win32.parse_keys(k)
            except Exception:
                return None
            return k

        @r(r"(.{1,30}?)\s+(\d+(?:[.,]\d+)?)\s*(?:saniye|sn|s)\s+(?:basılı\s+tut|bas(?:ılı)?)")
        async def key_hold(m, s, ctx):
            k = _keyname(m.group(1))
            if not win or not k:
                return None
            secs = min(30.0, float(m.group(2).replace(",", ".")))
            return await s.call("keyboard", ctx, action="hold", keys=k, seconds=secs)

        @r(r"(.{1,30}?)\s+(?:(\d{1,2})\s*(?:kere|kez|defa)\s+)?bas(?:ar mısın|abilir misin|ın)?")
        async def key_press(m, s, ctx):
            k = _keyname(m.group(1))
            if not win or not k:
                return None
            n = int(m.group(2) or 1)
            return await s.call("keyboard", ctx, action="press", keys=k, repeat=min(n, 50))

        @r(r"(?:müziği|şarkıyı|videoyu|medyayı)?\s*(?:durdur|duraklat|devam ettir|devam et|oynat|pause|play)")
        async def play_pause(m, s, ctx):
            return await s.call("system_media", ctx, action="play_pause") if win else None

        @r(r"saat kaç|saati söyle|what time is it")
        async def time_(m, s, ctx):
            return f"Saat {dt.datetime.now():%H:%M}, efendim."

        @r(r"(?:bugün )?(?:tarih ne|bugün ayın kaçı|bugün günlerden ne|hangi gündeyiz|bugünün tarihi)")
        async def date_(m, s, ctx):
            return await s.call("current_time", ctx)

        @r(r"(?:google'?da|google ile)\s+(.+?)\s+(?:ara|arat|search)|(.+?)\s+(?:diye\s+)?google'?da\s+(?:ara|arat)")
        async def google(m, s, ctx):
            q = m.group(1) or m.group(2)
            await s.call("open_url", ctx, url="https://www.google.com/search?q=" + quote_plus(q))
            return f"Google'da \"{q}\" aranıyor."

        @r(r"(?:youtube'?da)\s+(.+?)\s+(?:ara|arat)|(.+?)\s+youtube'?da\s+(?:ara|arat)")
        async def youtube(m, s, ctx):
            q = m.group(1) or m.group(2)
            await s.call("open_url", ctx,
                         url="https://www.youtube.com/results?search_query=" + quote_plus(q))
            return f"YouTube'da \"{q}\" aranıyor."

        @r(r"(?:open|launch|start)\s+(.+)")
        async def open_en(m, s, ctx):
            return await _open(m.group(1), s, ctx)

        @r(r"(.+?)\s+(?:uygulamasını\s+)?(?:aç|başlat|çalıştır)(?:ar mısın|abilir misin|ır mısın)?")
        async def open_tr(m, s, ctx):
            return await _open(m.group(1), s, ctx)

        async def _open(name: str, s, ctx):
            if not win:
                return None
            from ..tools.computer.tools import app_index
            # "web sitesi" gibi ifadeler LLM'e kalsın
            if re.search(r"\.(com|net|org|tr|io)\b", name):
                url = name.strip()
                await s.call("open_url", ctx, url=url)
                return f"{url} açılıyor."
            cmd, entry, score = app_index().resolve(name)
            if score < 0.84:
                return None
            out = await s.call("open_app", ctx, name=name)
            return out or None
