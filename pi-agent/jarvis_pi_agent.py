#!/usr/bin/env python3
"""Jarvis Pi Agent — Raspberry Pi üzerinde çalışan küçük HTTP servisi.

Jarvis'in Windows sürümü ve iPhone/iPad uygulaması (PC olmadan da) bu servis üzerinden Pi'de
komut çalıştırır, dosya yazar, GPIO'yu kontrol eder ve kameradan fotoğraf alır.

Kurulum: bkz. install.sh  —  Çalıştırma: python3 jarvis_pi_agent.py --port 8770 --token GIZLI
Sadece Python standart kütüphanesi gerekir; gpiozero ve zeroconf varsa otomatik kullanılır.
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

VERSION = "1.0.0"
TOKEN = os.environ.get("JARVIS_PI_TOKEN", "")
DEVICES: dict[int, object] = {}
LOCK = threading.Lock()


def sh(cmd: str, timeout: int = 120) -> dict:
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, timeout=timeout,
                           executable="/bin/bash")
        return {"code": r.returncode, "stdout": r.stdout.decode("utf-8", "replace")[-20000:],
                "stderr": r.stderr.decode("utf-8", "replace")[-8000:]}
    except subprocess.TimeoutExpired as e:
        return {"code": -1, "stdout": (e.stdout or b"").decode("utf-8", "replace"),
                "stderr": f"zaman aşımı ({timeout} sn)"}


def info() -> dict:
    d = {"agent": VERSION, "hostname": socket.gethostname()}
    try:
        d["temp_c"] = round(int(Path("/sys/class/thermal/thermal_zone0/temp").read_text()) / 1000, 1)
    except Exception:
        pass
    try:
        d["model"] = Path("/proc/device-tree/model").read_text().strip("\x00")
    except Exception:
        pass
    try:
        load = os.getloadavg()
        d["load"] = [round(x, 2) for x in load]
        mem = {}
        for line in Path("/proc/meminfo").read_text().splitlines()[:3]:
            k, v = line.split(":")
            mem[k] = int(v.strip().split()[0]) // 1024
        d["mem_mb"] = mem
        du = shutil.disk_usage("/")
        d["disk_free_gb"] = round(du.free / 2**30, 1)
    except Exception:
        pass
    d["ip"] = sh("hostname -I", 5)["stdout"].strip()
    try:
        import gpiozero  # noqa: F401
        d["gpiozero"] = True
    except Exception:
        d["gpiozero"] = False
    return d


def gpio(pin: int, action: str, value: float) -> dict:
    from gpiozero import LED, PWMLED, Button, Servo  # type: ignore
    with LOCK:
        dev = DEVICES.get(pin)
        want = {"write": LED, "pwm": PWMLED, "read": Button, "servo": Servo}[action]
        if dev is not None and not isinstance(dev, want):
            dev.close()
            dev = None
        if dev is None:
            dev = want(pin)
            DEVICES[pin] = dev
        if action == "write":
            dev.on() if value else dev.off()
            return {"pin": pin, "value": int(bool(value))}
        if action == "pwm":
            dev.value = max(0.0, min(1.0, float(value)))
            return {"pin": pin, "value": dev.value}
        if action == "servo":
            dev.value = max(-1.0, min(1.0, float(value)))
            return {"pin": pin, "value": dev.value}
        return {"pin": pin, "value": int(dev.is_pressed)}


def camera(w: int, h: int) -> bytes:
    out = Path(tempfile.gettempdir()) / "jarvis_cam.jpg"
    for exe in ("rpicam-still", "libcamera-still"):
        if shutil.which(exe):
            sh(f"{exe} -n -t 700 --width {w} --height {h} -o {out}", 20)
            break
    else:
        if shutil.which("fswebcam"):
            sh(f"fswebcam -r {w}x{h} --no-banner {out}", 20)
    return out.read_bytes()


class Handler(BaseHTTPRequestHandler):
    server_version = f"JarvisPiAgent/{VERSION}"

    def log_message(self, fmt, *args):
        sys.stderr.write("[pi-agent] " + fmt % args + "\n")

    def _auth(self) -> bool:
        return bool(TOKEN) and secrets.compare_digest(
            self.headers.get("Authorization", ""), f"Bearer {TOKEN}")

    def _cors(self):
        # Jarvis web uygulaması (iPhone/iPad) başka bir kökenden token ile erişir.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Max-Age", "3600")
        if self.headers.get("Access-Control-Request-Private-Network"):
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _send(self, code: int, body, ctype: str = "application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _json(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path == "/health":
            return self._send(200, {"ok": True, "agent": VERSION})
        if not self._auth():
            return self._send(401, {"error": "yetkisiz"})
        try:
            if u.path == "/info":
                return self._send(200, info())
            if u.path == "/file":
                return self._send(200, {"content": Path(q["path"]).read_text("utf-8", "replace")})
            if u.path == "/camera.jpg":
                return self._send(200, camera(int(q.get("w", 1280)), int(q.get("h", 720))),
                                  "image/jpeg")
            if u.path.startswith("/gpio/"):
                return self._send(200, gpio(int(u.path.split("/")[-1]), "read", 0))
        except Exception as e:
            return self._send(500, {"error": f"{type(e).__name__}: {e}"})
        self._send(404, {"error": "bulunamadı"})

    def do_POST(self):
        if not self._auth():
            return self._send(401, {"error": "yetkisiz"})
        u = urlparse(self.path)
        try:
            body = self._json()
            if u.path == "/run":
                return self._send(200, sh(body["cmd"], int(body.get("timeout", 120))))
            if u.path == "/file":
                p = Path(body["path"]).expanduser()
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(body.get("content", ""), encoding="utf-8")
                return self._send(200, {"ok": True, "path": str(p)})
            if u.path == "/python":
                path = Path(tempfile.gettempdir()) / f"jarvis_{int(time.time() * 1000)}.py"
                path.write_text(body["code"], encoding="utf-8")
                if body.get("background"):
                    log = path.with_suffix(".log")
                    proc = subprocess.Popen([sys.executable, str(path)], stdout=open(log, "wb"),
                                            stderr=subprocess.STDOUT, start_new_session=True)
                    return self._send(200, {"code": 0, "stdout": f"pid {proc.pid}, log {log}"})
                return self._send(200, sh(f"{sys.executable} {path}",
                                          int(body.get("timeout", 60))))
            if u.path == "/gpio":
                return self._send(200, gpio(int(body["pin"]), body.get("action", "write"),
                                            float(body.get("value", 1))))
        except Exception as e:
            return self._send(500, {"error": f"{type(e).__name__}: {e}"})
        self._send(404, {"error": "bulunamadı"})


def advertise(port: int):
    try:
        from zeroconf import ServiceInfo, Zeroconf  # type: ignore
    except ImportError:
        return None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
    except OSError:
        ip = "127.0.0.1"
    name = socket.gethostname()
    zc = Zeroconf()
    zc.register_service(ServiceInfo("_jarvis-pi._tcp.local.", f"{name}._jarvis-pi._tcp.local.",
                                    addresses=[socket.inet_aton(ip)], port=port,
                                    properties={"version": VERSION}))
    return zc


def main():
    global TOKEN
    ap = argparse.ArgumentParser(description="Jarvis Pi Agent")
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--token", default=TOKEN, help="Bearer token (verilmezse üretilir)")
    args = ap.parse_args()
    TOKEN = args.token
    if not TOKEN:  # token'sız ajan ağdaki herkese (ve web sitelerine) kabuk açardı
        TOKEN = secrets.token_urlsafe(24)
        print(f"Token verilmedi; bu oturum için üretildi: {TOKEN}", flush=True)
    zc = advertise(args.port)
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Jarvis Pi Agent {VERSION} http://{args.host}:{args.port} (token açık)", flush=True)
    try:
        srv.serve_forever()
    finally:
        if zc:
            zc.close()


if __name__ == "__main__":
    main()
