"""Cihaz eşleştirme (6 haneli kod) ve Bonjour/mDNS yayını."""

from __future__ import annotations

import json
import logging
import re
import secrets
import socket
import sys
import threading
import time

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

    PROXY_FAIL_LIMIT = 20   # internetten (tünel) gelen hatalı denemeler: 10 dakikada en çok

    def verify(self, code: str, client: str) -> bool:
        with self._lock:
            now = time.time()
            fails = [t for t in self._fails.get(client, []) if now - t < 60]
            self._fails[client] = fails
            if len(fails) >= 5:
                return False
            # tünel üzerinden gelenlerin toplamı da sınırlı: adresini değiştiren saldırgan kod deneyemesin
            proxied = client.startswith("proxy:")
            if proxied:
                recent = [t for k, v in self._fails.items() if k.startswith("proxy:") for t in v if now - t < 600]
                if len(recent) >= self.PROXY_FAIL_LIMIT:
                    return False
            if now < self._expires and secrets.compare_digest(code.strip(), self._code):
                self._rotate()
                return True
            fails.append(now)
            if len(self._fails) > 500:   # bellek şişmesin
                self._fails = {k: v for k, v in self._fails.items() if v and now - v[-1] < 600}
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
                    "state": st.get("BackendState", ""),
                    "dns": dns, "url": f"https://{dns}" if dns else "",
                    "serving": f":{port}" in serve or f"127.0.0.1:{port}" in serve,
                    "funnel": _funnel_on(serve)}
        except Exception as e:
            info = {"installed": True, "running": False, "error": str(e)}
    _TS_CACHE.update(t=time.time(), v=info)
    return info


def _funnel_on(serve_json: str) -> bool:
    """`tailscale serve status --json` çıktısında internete açık (Funnel) bir adres var mı?"""
    try:
        data = json.loads(serve_json or "{}")
    except ValueError:
        return False
    return any(bool(v) for v in (data.get("AllowFunnel") or {}).values())


def _enable_result(ok: bool, text: str, port: int, what: str) -> dict:
    info = tailscale_info(port, refresh=True) or {}
    res = {"ok": ok, "url": info.get("url", ""), "funnel": bool(info.get("funnel")),
           "output": text[-800:]}
    link = re.search(r"https://login\.tailscale\.com/\S+", text)
    if not ok and link:
        res["enable_url"] = link.group(0).rstrip(".,)")
        res["error"] = (f"Tailscale'de {what} kapalı. Açılan sayfada 'Enable' deyin, "
                        "sonra düğmeye tekrar basın.")
    elif not ok:
        res["error"] = text.strip()[-300:] or "Tailscale yanıt vermedi"
    return res


def _run_text(args: list[str], timeout: float) -> tuple[bool, str]:
    import subprocess
    try:
        r = _run(args, timeout=timeout)
        ok, out = r.returncode == 0, (r.stdout or b"") + (r.stderr or b"")
    except subprocess.TimeoutExpired as e:
        # özellik ağda kapalıysa Tailscale bir etkinleştirme bağlantısı yazıp bekler
        ok, out = False, (e.stdout or b"") + (e.stderr or b"")
    return ok, out.decode("utf-8", "replace") if isinstance(out, bytes) else str(out)


def tailscale_funnel(port: int, on: bool = True) -> dict:
    """Mobil veriyle (ev dışından) bağlantı: Tailscale Funnel bu PC'ye kalıcı, herkese açık bir
    https://<ad>.ts.net adresi verir; telefona Tailscale kurmak gerekmez. Adrese yalnızca
    eşleştirilmiş cihazlar (token) erişebilir."""
    exe = _tailscale_exe()
    if not exe:
        return {"ok": False, "error": "Tailscale kurulu değil (https://tailscale.com/download)"}
    if on:
        ok, text = _run_text([exe, "funnel", "--bg", str(port)], timeout=20)
        return _enable_result(ok, text, port, "Funnel (internete açık adres)")
    ok, text = _run_text([exe, "funnel", "--https=443", "off"], timeout=15)
    if not ok:
        ok, text = _run_text([exe, "funnel", "reset"], timeout=15)
    res = _enable_result(ok, text, port, "Funnel")
    res.pop("enable_url", None)
    return res


def tailscale_serve(port: int) -> dict:
    exe = _tailscale_exe()
    if not exe:
        return {"ok": False, "error": "Tailscale kurulu değil (https://tailscale.com/download)"}
    ok, text = _run_text([exe, "serve", "--bg", str(port)], timeout=20)
    return _enable_result(ok, text, port, "HTTPS")


# ------------------------------------------------------------- telefon uygulaması adresi
_APP_CACHE: dict = {}


def _github_pages(remote: str) -> str:
    """git@github.com:sahip/Depo.git → https://sahip.github.io/Depo/"""
    m = re.search(r"github\.com[:/]+([^/\s]+)/([^/\s]+?)(?:\.git)?/?$", remote.strip())
    return f"https://{m.group(1).lower()}.github.io/{m.group(2)}/" if m else ""


def app_url(configured: str = "") -> str:
    """Telefon uygulamasının (PWA) kalıcı adresi: ayar → derleme bilgisi → git deposu."""
    if configured.strip():
        u = configured.strip()
        return u if u.endswith("/") else u + "/"
    if "auto" not in _APP_CACHE:
        url = ""
        try:
            from .. import _build  # CI derlemesinde yazılır (Jarvis.exe)
            url = getattr(_build, "APP_URL", "")
        except ImportError:
            try:
                from pathlib import Path
                here = Path(__file__).resolve().parent
                r = _run(["git", "-C", str(here), "config", "--get", "remote.origin.url"], timeout=4)
                url = _github_pages(r.stdout.decode("utf-8", "replace")) if r.returncode == 0 else ""
            except Exception:
                url = ""
        _APP_CACHE["auto"] = url
    return _APP_CACHE["auto"]


def url_live(url: str, ttl: float = 600) -> bool:
    """Adres gerçekten yayında mı (ör. GitHub Pages açılmış mı)? 10 dk önbellekli."""
    if not url:
        return False
    hit = _APP_CACHE.get(("live", url))
    if hit and time.time() - hit[0] < (ttl if hit[1] else 60):
        return hit[1]
    import urllib.request
    ok = False
    try:
        req = urllib.request.Request(url + "manifest.webmanifest", method="GET",
                                     headers={"User-Agent": "Jarvis"})
        with urllib.request.urlopen(req, timeout=4) as r:
            ok = r.status == 200 and b"Jarvis" in r.read(4096)
    except Exception:
        ok = False
    _APP_CACHE[("live", url)] = (time.time(), ok)
    return ok
