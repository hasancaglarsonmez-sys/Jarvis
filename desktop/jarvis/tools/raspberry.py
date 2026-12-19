"""Raspberry Pi araçları: SSH (paramiko) ve/veya Jarvis Pi Agent (HTTP) üzerinden komut,
dosya, GPIO, kamera ve Python betikleri."""

from __future__ import annotations

import base64
import io
import posixpath
import socket
from typing import Literal

import httpx

from ..llm.types import ImagePart
from .registry import ToolResult, tool

CAT = "pi"
_CFG = None
_SSH = None


def configure(cfg):
    global _CFG
    _CFG = cfg


def _pi():
    if _CFG is None:
        raise RuntimeError("Pi ayarları yüklenmedi")
    return _CFG.pi


def _agent_url() -> str:
    return (_pi().agent_url or "").rstrip("/")


def _agent(method: str, path: str, **kw):
    url = _agent_url()
    headers = {"Authorization": f"Bearer {_pi().agent_token}"} if _pi().agent_token else {}
    r = httpx.request(method, url + path, headers=headers, timeout=kw.pop("timeout", 60), **kw)
    r.raise_for_status()
    return r


def _ssh():
    global _SSH
    import paramiko  # type: ignore
    if _SSH is not None and _SSH.get_transport() and _SSH.get_transport().is_active():
        return _SSH
    pi = _pi()
    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    kw = dict(hostname=pi.host, port=pi.port, username=pi.username, timeout=10)
    if pi.key_file:
        kw["key_filename"] = pi.key_file
    if pi.password:
        kw["password"] = pi.password
    cli.connect(**kw)
    _SSH = cli
    return cli


def _exec(cmd: str, timeout: int = 120) -> tuple[int, str]:
    if _agent_url():
        r = _agent("POST", "/run", json={"cmd": cmd, "timeout": timeout}, timeout=timeout + 10)
        d = r.json()
        return d.get("code", -1), (d.get("stdout", "") + d.get("stderr", ""))
    cli = _ssh()
    stdin, stdout, stderr = cli.exec_command(cmd, timeout=timeout)
    out = stdout.read().decode("utf-8", "replace") + stderr.read().decode("utf-8", "replace")
    return stdout.channel.recv_exit_status(), out


@tool("Raspberry Pi bağlantı ayarlarını kaydeder (SSH veya Jarvis Pi Agent).", category=CAT)
def pi_configure(host: str = "", username: str = "", password: str = "", port: int = 22,
                 agent_url: str = "", agent_token: str = "") -> str:
    global _SSH
    pi = _pi()
    for k, v in dict(host=host, username=username, password=password, agent_url=agent_url,
                     agent_token=agent_token).items():
        if v:
            setattr(pi, k, v)
    if port:
        pi.port = port
    _CFG.save()
    _SSH = None
    return f"Pi ayarları kaydedildi: {pi.username}@{pi.host}" + (
        f" (agent: {pi.agent_url})" if pi.agent_url else "")


@tool("Ağdaki Raspberry Pi'yi bulmaya çalışır (raspberrypi.local, Jarvis Pi Agent yayını).",
      category=CAT)
def pi_discover() -> str:
    found = []
    for name in ("raspberrypi.local", "raspberrypi", "pi.local", _pi().host):
        try:
            ip = socket.gethostbyname(name)
            found.append(f"{name} -> {ip}")
        except OSError:
            continue
    try:
        from zeroconf import ServiceBrowser, Zeroconf  # type: ignore
        import time
        zc = Zeroconf()
        services = []

        class L:
            def add_service(self, z, t, n):
                info = z.get_service_info(t, n)
                if info:
                    addrs = [socket.inet_ntoa(a) for a in info.addresses]
                    services.append(f"Jarvis Pi Agent: {n} -> http://{addrs[0]}:{info.port}")

            def update_service(self, *a):
                pass

            def remove_service(self, *a):
                pass

        ServiceBrowser(zc, "_jarvis-pi._tcp.local.", L())
        time.sleep(2.5)
        zc.close()
        found.extend(services)
    except Exception:
        pass
    return "\n".join(dict.fromkeys(found)) or "Pi bulunamadı. Aynı ağda ve açık olduğundan emin olun."


def _pi_confirm(args):
    from .files import DANGEROUS
    cmd = args.get("command", "")
    return "Pi'de tehlikeli olabilecek komut." if DANGEROUS.search(cmd) or "sudo reboot" in cmd \
        else None


@tool("Raspberry Pi'de kabuk komutu çalıştırır (ör. 'vcgencmd measure_temp', "
      "'sudo apt install -y python3-gpiozero').", category=CAT, confirm_if=_pi_confirm)
def pi_run(command: str, timeout: int = 120) -> ToolResult:
    code, out = _exec(command, timeout)
    return ToolResult(text=f"çıkış {code}\n{out[-8000:]}", ok=code == 0)


@tool("Raspberry Pi'ye dosya yazar (ör. Python betiği).", category=CAT)
def pi_write_file(remote_path: str, content: str) -> str:
    if _agent_url():
        _agent("POST", "/file", json={"path": remote_path, "content": content})
        return f"Yazıldı: {remote_path}"
    sftp = _ssh().open_sftp()
    try:
        d = posixpath.dirname(remote_path)
        if d:
            _exec(f"mkdir -p '{d}'", 20)
        with sftp.file(remote_path, "w") as f:
            f.write(content)
    finally:
        sftp.close()
    return f"Yazıldı: {remote_path}"


@tool("Raspberry Pi'de Python kodu çalıştırır (GPIO için gpiozero kullan). background=True "
      "ise servis gibi arka planda sürer.", category=CAT)
def pi_python(code: str, background: bool = False, timeout: int = 60) -> ToolResult:
    if _agent_url():
        r = _agent("POST", "/python", json={"code": code, "background": background,
                                            "timeout": timeout}, timeout=timeout + 10)
        d = r.json()
        return ToolResult(text=f"çıkış {d.get('code')}\n{d.get('stdout', '')}{d.get('stderr', '')}",
                          ok=d.get("code") in (0, None))
    path = "/tmp/jarvis_job.py"
    pi_write_file(path, code)
    if background:
        code_, out = _exec(f"nohup python3 {path} > /tmp/jarvis_job.log 2>&1 & echo $!", 15)
        return ToolResult(text=f"Arka planda başladı, pid {out.strip()} (log: /tmp/jarvis_job.log)")
    rc, out = _exec(f"timeout {timeout} python3 {path}", timeout + 5)
    return ToolResult(text=f"çıkış {rc}\n{out[-8000:]}", ok=rc == 0)


@tool("Raspberry Pi GPIO kontrolü (BCM pin numarası): write (value 0/1), read, pwm "
      "(value 0.0-1.0), servo (value -1..1). Jarvis Pi Agent gerekir, yoksa SSH ile gpiozero "
      "kullanılır.", category=CAT)
def pi_gpio(pin: int, action: Literal["write", "read", "pwm", "servo"] = "write",
            value: float = 1) -> str:
    if _agent_url():
        r = _agent("POST", "/gpio", json={"pin": pin, "action": action, "value": value})
        return str(r.json())
    snippets = {
        "write": f"from gpiozero import LED\nfrom signal import pause\nimport time\n"
                 f"d=LED({pin})\nd.{'on' if value else 'off'}()\ntime.sleep(0.2)\nprint('ok')",
        "read": f"from gpiozero import Button\nprint(int(Button({pin}).is_pressed))",
        "pwm": f"from gpiozero import PWMLED\nimport time\nd=PWMLED({pin})\nd.value={value}\n"
               f"time.sleep(5)\nprint('ok')",
        "servo": f"from gpiozero import Servo\nimport time\ns=Servo({pin})\ns.value={value}\n"
                 f"time.sleep(1)\nprint('ok')",
    }
    rc, out = _exec("python3 - <<'EOF'\n" + snippets[action] + "\nEOF", 30)
    return out.strip() or f"çıkış {rc}"


@tool("Raspberry Pi kamerasından fotoğraf çeker ve gösterir.", category=CAT)
def pi_camera(width: int = 1280, height: int = 720) -> ToolResult:
    if _agent_url():
        r = _agent("GET", f"/camera.jpg?w={width}&h={height}", timeout=30)
        return ToolResult(text="Pi kamera görüntüsü", images=[ImagePart(r.content, "image/jpeg")])
    rc, out = _exec(f"(rpicam-still || libcamera-still) -n -t 800 --width {width} "
                    f"--height {height} -o /tmp/jarvis_cam.jpg >/dev/null 2>&1; "
                    "base64 -w0 /tmp/jarvis_cam.jpg", 30)
    try:
        data = base64.b64decode(out.strip().splitlines()[-1])
    except Exception:
        return ToolResult.error("Kamera görüntüsü alınamadı: " + out[-500:])
    return ToolResult(text="Pi kamera görüntüsü", images=[ImagePart(data, "image/jpeg")])


@tool("Raspberry Pi sistem durumu (sıcaklık, CPU, RAM, disk, IP).", category=CAT)
def pi_status() -> str:
    if _agent_url():
        return str(_agent("GET", "/info").json())
    rc, out = _exec("echo host: $(hostname); vcgencmd measure_temp 2>/dev/null; "
                    "uptime; free -h | head -2; df -h / | tail -1; hostname -I", 20)
    return out
