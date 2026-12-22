"""Tek kopya: aynı portta açık kalmış Jarvis (çoğunlukla tepside unutulmuş ESKİ sürüm) yeni sürümü
gölgelemesin. Aynı sürüm açıksa onun penceresi öne getirilir; farklı sürümse kapatılıp yerini yeni alır."""

from __future__ import annotations

import json
import logging
import os
import socket
import time
import urllib.request
from typing import Optional

log = logging.getLogger("jarvis.instance")


def _url(port: int, path: str) -> str:
    return f"http://127.0.0.1:{port}{path}"


def probe(port: int, timeout: float = 1.0) -> Optional[dict]:
    """Portta Jarvis çalışıyorsa sağlık bilgisi (sürüm dahil), yoksa None."""
    try:
        with urllib.request.urlopen(_url(port, "/api/health"), timeout=timeout) as r:
            data = json.loads(r.read().decode("utf-8"))
        return data if isinstance(data, dict) and data.get("name") == "Jarvis" else None
    except (OSError, ValueError):
        return None


def port_free(port: int) -> bool:
    # Önce bağlanmayı dene: Windows, 127.0.0.1'de dinlenen portu 0.0.0.0'a bağlamaya izin verebilir
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as c:
        c.settimeout(0.5)
        if c.connect_ex(("127.0.0.1", port)) == 0:
            return False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if os.name == "nt":
            s.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", -5), 1)
        else:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("", port))
            return True
        except OSError:
            return False


def _post(port: int, path: str) -> bool:
    req = urllib.request.Request(_url(port, path), data=b"{}", method="POST",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=2) as r:
            return r.status < 400
    except (OSError, ValueError):
        return False


def _wait_free(port: int, seconds: float) -> bool:
    end = time.time() + seconds
    while time.time() < end:
        if port_free(port) and probe(port, 0.3) is None:
            return True
        time.sleep(0.2)
    return False


def _kill_listener(port: int) -> bool:
    """Eski sürümlerde kapatma uç noktası yok: portu dinleyen Jarvis sürecini sonlandır."""
    try:
        import psutil
    except ImportError:
        return False
    me = os.getpid()
    for p in psutil.process_iter(["pid", "name", "cmdline"]):
        try:
            if p.pid == me:
                continue
            ident = " ".join([p.info.get("name") or ""] + list(p.info.get("cmdline") or [])).lower()
            if "jarvis" not in ident:
                continue  # yalnızca Jarvis'e dokun
            conns = (getattr(p, "net_connections", None) or p.connections)(kind="tcp")
            if not any(c.laddr and c.laddr.port == port and c.status == psutil.CONN_LISTEN
                       for c in conns):
                continue
            log.info("Eski Jarvis kapatılıyor (pid %s)", p.pid)
            p.terminate()
            try:
                p.wait(4)
            except psutil.TimeoutExpired:
                p.kill()
            return True
        except (psutil.Error, OSError):
            continue
    return False


def handover(port: int, version: str, replace: bool = False) -> str:
    """Başlamadan önce portu hazırlar. Dönüş:
    "free" (boş, başla) · "shown" (aynı sürüm açık, penceresi öne getirildi: bu kopya çıkmalı) ·
    "replaced" (eski sürüm kapatıldı, başla) · "busy" (port başka bir programda ya da kapatılamadı)."""
    info = probe(port)
    if info is None:
        return "free" if port_free(port) else "busy"
    if info.get("version") == version and not replace:
        _post(port, "/api/app/show")
        return "shown"
    log.info("Portta Jarvis %s açık; %s sürümü yerini alıyor", info.get("version"), version)
    if _post(port, "/api/app/quit") and _wait_free(port, 6):
        return "replaced"
    if _kill_listener(port) and _wait_free(port, 6):
        return "replaced"
    return "busy"
