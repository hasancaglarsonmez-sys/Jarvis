"""Cihaz eşleştirme (6 haneli kod) ve Bonjour/mDNS yayını."""

from __future__ import annotations

import logging
import secrets
import socket
import threading
import time
from typing import Optional

log = logging.getLogger("jarvis.pairing")
SERVICE_TYPE = "_jarvis._tcp.local."


class Pairing:
    TTL = 300

    def __init__(self):
        self._code = ""
        self._expires = 0.0
        self._fails: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def current(self) -> tuple[str, int]:
        with self._lock:
            if time.time() >= self._expires:
                self._rotate()
            return self._code, int(self._expires - time.time())

    def _rotate(self):
        self._code = f"{secrets.randbelow(10 ** 6):06d}"
        self._expires = time.time() + self.TTL

    def verify(self, code: str, client: str) -> bool:
        with self._lock:
            now = time.time()
            fails = [t for t in self._fails.get(client, []) if now - t < 60]
            self._fails[client] = fails
            if len(fails) >= 5:
                return False
            if now < self._expires and secrets.compare_digest(code.strip(), self._code):
                self._rotate()
                return True
            fails.append(now)
            return False


def lan_ips() -> list[str]:
    ips: list[str] = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ips.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return ips or ["127.0.0.1"]


class Advertiser:
    def __init__(self, port: int, name: str, version: str):
        self.port = port
        self.name = name
        self.version = version
        self._zc = None
        self._info = None

    def start(self):
        threading.Thread(target=self._register, daemon=True, name="mdns").start()

    def _register(self):
        try:
            from zeroconf import ServiceInfo, Zeroconf  # type: ignore
            ips = lan_ips()
            safe = "".join(c for c in self.name if c.isalnum() or c in "- ")[:40] or "Jarvis"
            self._info = ServiceInfo(
                SERVICE_TYPE, f"{safe}.{SERVICE_TYPE}",
                addresses=[socket.inet_aton(ip) for ip in ips if ":" not in ip],
                port=self.port,
                properties={"version": self.version, "name": self.name, "api": "1"},
                server=f"{socket.gethostname()}.local.")
            self._zc = Zeroconf()
            self._zc.register_service(self._info, allow_name_change=True)
            log.info("Bonjour yayını: %s %s:%s", SERVICE_TYPE, ips, self.port)
        except Exception as e:
            log.warning("mDNS yayını başlatılamadı: %s", e)

    def stop(self):
        if self._zc:
            try:
                self._zc.unregister_service(self._info)
                self._zc.close()
            except Exception:
                pass
