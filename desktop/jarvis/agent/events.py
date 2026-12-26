"""Olay yolu: agent durumunu arayüze, iOS istemcilerine ve ses döngüsüne yayınlar; onay isteklerini
yönetir."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from typing import Any, Awaitable, Callable

log = logging.getLogger("jarvis.events")

Subscriber = Callable[[dict], Awaitable[None] | None]


class EventBus:
    def __init__(self):
        self._subs: list[Subscriber] = []
        self._pending: dict[str, asyncio.Future] = {}
        self._pending_info: dict[str, dict] = {}
        self.loop: asyncio.AbstractEventLoop | None = None
        self.state = "idle"

    def bind_loop(self, loop: asyncio.AbstractEventLoop):
        self.loop = loop

    def subscribe(self, fn: Subscriber) -> Callable[[], None]:
        self._subs.append(fn)
        return lambda: self._subs.remove(fn) if fn in self._subs else None

    async def emit(self, type_: str, **data: Any):
        event = {"type": type_, "ts": time.time(), **data}
        if type_ == "status":
            self.state = data.get("state", self.state)
        for fn in list(self._subs):
            try:
                r = fn(event)
                if asyncio.iscoroutine(r):
                    await r
            except Exception as e:  # bir abonenin hatası diğerlerini durdurmamalı
                log.debug("abone hatası: %s", e)

    def emit_threadsafe(self, type_: str, **data: Any):
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(self.emit(type_, **data), self.loop)

    # ---------------------------------------------------------------- confirm
    async def request_confirm(self, title: str, detail: str = "", timeout: float = 90.0,
                              local_only: bool = False) -> bool:
        """local_only: yalnızca bu bilgisayardan (PC penceresi/sesi) onaylanabilir; eşleşmiş
        telefondan gelen "evet" sayılmaz (ör. API anahtarlarını telefona vermek)."""
        cid = uuid.uuid4().hex[:10]
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        self._pending[cid] = fut
        self._pending_info[cid] = {"id": cid, "title": title, "detail": detail}
        if local_only:
            self._pending_info[cid]["local_only"] = True
        await self.emit("confirm_request", id=cid, title=title, detail=detail, local_only=local_only)
        try:
            ok = bool(await asyncio.wait_for(fut, timeout))
            # sesle ya da başka bir ekrandan yanıtlandıysa açık kalan onay pencereleri kapansın
            await self.emit("confirm_done", id=cid, approved=ok)
            return ok
        except asyncio.TimeoutError:
            await self.emit("confirm_timeout", id=cid)
            return False
        finally:
            self._pending.pop(cid, None)
            self._pending_info.pop(cid, None)

    def resolve_confirm(self, cid: str | None, approved: bool, local: bool = True) -> bool:
        """local=False: eşleşmiş cihazdan gelen yanıt; local_only onayları onaylayamaz (reddedebilir)."""
        if cid is None:  # en son bekleyen onay (sesle "evet" dendiğinde)
            if not self._pending:
                return False
            cid = list(self._pending)[-1]
        if approved and not local and (self._pending_info.get(cid) or {}).get("local_only"):
            return False
        fut = self._pending.get(cid)
        if fut and not fut.done():
            fut.get_loop().call_soon_threadsafe(
                lambda: fut.done() or fut.set_result(approved))
            return True
        return False

    def pending_confirms(self) -> list[dict]:
        return list(self._pending_info.values())
