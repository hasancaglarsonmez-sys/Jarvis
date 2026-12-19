"""Cihaz eşleştirme (6 haneli kod) ve Bonjour/mDNS yayını."""

from __future__ import annotations

import json
import logging
import secrets
import socket
import sys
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


# ------------------------------------------------------------- Tailscale (uzaktan HTTPS)
_TS_CACHE: dict = {"t": 0.0, "v": None}


def _tailscale_exe() -> str | None:
    import os
    import shutil
    exe = shutil.which("tailscale")
    if exe:
        return exe
    for p in (r"C:\Program Files\Tailscale\tailscale.exe",
              "/Applications/Tailscale.app/Contents/MacOS/Tailscale"):
        if os.path.exists(p):
            return p
    return None


def _run(args: list[str], timeout: float = 8.0):
    import subprocess
    flags = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW
    return subprocess.run(args, capture_output=True, timeout=timeout, creationflags=flags)


def tailscale_info(port: int, refresh: bool = False) -> dict | None:
    """Tailscale kuruluysa bu PC'nin https://<ad>.ts.net adresini ve 'serve' durumunu verir.

    Telefon, ev ağının dışındayken de (4.5G) bu güvenli adresle PC'ye bağlanabilir."""
    if not refresh and time.time() - _TS_CACHE["t"] < 30:
        return _TS_CACHE["v"]
    info = None
    exe = _tailscale_exe()
    if exe:
        try:
            st = json.loads(_run([exe, "status", "--json"]).stdout or b"{}")
            dns = ((st.get("Self") or {}).get("DNSName") or "").rstrip(".")
            serve = _run([exe, "serve", "status", "--json"]).stdout.decode("utf-8", "replace")
            info = {"installed": True, "running": st.get("BackendState") == "Running",
                    "dns": dns, "url": f"https://{dns}" if dns else "",
                    "serving": f":{port}" in serve or f"127.0.0.1:{port}" in serve}
        except Exception as e:
            info = {"installed": True, "running": False, "error": str(e)}
    _TS_CACHE.update(t=time.time(), v=info)
    return info


def tailscale_serve(port: int) -> dict:
    exe = _tailscale_exe()
    if not exe:
        return {"ok": False, "error": "Tailscale kurulu değil (https://tailscale.com/download)"}
    r = _run([exe, "serve", "--bg", str(port)], timeout=20)
    info = tailscale_info(port, refresh=True) or {}
    ok = r.returncode == 0
    return {"ok": ok, "url": info.get("url", ""),
            "output": (r.stdout + r.stderr).decode("utf-8", "replace")[-800:]}
