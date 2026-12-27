"""Hesapla (abonelikle) çalışan beyinler: Claude ve ChatGPT.

API anahtarı yerine kullanıcının kendi bilgisayarında kurulu ve KENDİ hesabıyla giriş
yapılmış resmi araçlar kullanılır:

- Claude  → Claude Code CLI (`claude -p`, Claude Pro/Max hesabı; giriş: `claude auth login`)
- ChatGPT → Codex CLI (`codex exec`, ChatGPT Plus/Pro hesabı; giriş: `codex login`)

Jarvis hiçbir oturum belirtecini okumaz ya da saklamaz; sadece resmi aracı alt süreç olarak
çalıştırır ve çıktısını okur. Araçların kendi yerleşik araçları kapatılır; Jarvis'in araçları
metin tabanlı <tool_call> biçimiyle çağrılır.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Optional

from .base import (Provider, StreamGuard, parse_prompt_tool_calls, prompt_tools_instructions,
                   render_prompt_tool_history)
from .errors import retry_time
from .types import LLMError, LLMResponse, Message

log = logging.getLogger("jarvis.llm.cli")
IS_WIN = sys.platform == "win32"
MAX_HISTORY = 40
MAX_MSG_CHARS = 8000
MAX_IMAGES = 3


def _work_dir() -> Path:
    try:
        from ..config import data_dir
        d = data_dir() / "cli_work"
    except Exception:  # noqa: BLE001
        d = Path(tempfile.gettempdir()) / "jarvis_cli_work"
    d.mkdir(parents=True, exist_ok=True)
    return d


def flatten(messages: list[Message], tools=None) -> tuple[str, str, list]:
    """Sohbeti tek istemli metne çevirir: (sistem, istem, son görseller)."""
    msgs = render_prompt_tool_history(messages)
    system = "\n\n".join(m.content for m in msgs if m.role == "system" and m.content)
    if tools:
        system += "\n" + prompt_tools_instructions(tools)
    convo = [m for m in msgs if m.role != "system"][-MAX_HISTORY:]
    images: list = []
    for m in reversed(convo):
        for img in reversed(m.images):
            if len(images) < MAX_IMAGES:
                images.insert(0, img)
    lines: list[str] = []
    for m in convo[:-1]:
        who = "JARVIS" if m.role == "assistant" else "KULLANICI"
        text = (m.content or "").strip()
        if len(text) > MAX_MSG_CHARS:
            text = text[:MAX_MSG_CHARS] + " …(kısaltıldı)"
        if m.images:
            text += f" [{len(m.images)} görsel]"
        lines.append(f"[{who}]\n{text}")
    last = convo[-1].content if convo else ""
    prompt = ""
    if lines:
        prompt = ("Önceki konuşma (yalnızca bağlam için):\n<gecmis>\n" + "\n\n".join(lines)
                  + "\n</gecmis>\n\n")
    prompt += f"[KULLANICI]\n{last}"
    if images:
        prompt += f"\n\n({len(images)} görsel ekte: en güncel ekran/kamera görüntüleri.)"
    return system, prompt, images


def _classify(text: str, code: Optional[int]) -> tuple[int, bool]:
    low = text.lower()
    if any(k in low for k in ("not logged in", "/login", "please log in", "authenticat",
                              "codex login", "unauthorized", "invalid api key")):
        return 401, False
    if any(k in low for k in ("usage limit", "rate limit", "limit reached", "429",
                              "too many requests", "quota")):
        return 429, True
    if any(k in low for k in ("overloaded", "529", "503", "timeout", "timed out")):
        return 503, True
    return (code or 1) + 1000, True


class CLIProvider(Provider):
    """Resmi bir CLI'yi alt süreç olarak çalıştıran sağlayıcı tabanı."""
    kind = "cli"
    binary = ""
    npm_package = ""
    install_hint = ""
    login_args: list[str] = []
    status_args: list[str] = []

    def __init__(self, name: str, **kw):
        kw["tools_mode"] = "prompt"
        super().__init__(name, **kw)
        self.timeout = float(self.options.get("timeout", 240))
        self._path_cache: tuple[float, list[str] | None] = (0.0, None)

    # ---------------------------------------------------------------- binary
    def _candidates(self) -> list[str]:
        return []

    def command(self) -> Optional[list[str]]:
        """Çalıştırılacak komutun başı (örn. ['C:/.../claude.exe'] veya ['node', 'codex.js'])."""
        now = time.time()
        if now - self._path_cache[0] < 30:
            return self._path_cache[1]
        cmd = self._resolve()
        self._path_cache = (now, cmd)
        return cmd

    def _resolve(self) -> Optional[list[str]]:
        custom = self.options.get("command")
        if isinstance(custom, (list, tuple)):  # ör. ["node", "C:/.../cli.js"] ya da ["python", "betik.py"]
            if custom and (Path(str(custom[0])).exists() or shutil.which(str(custom[0]))):
                return [str(x) for x in custom]
            custom = ""
        custom = str(custom or "").strip()
        paths = [custom] if custom else []
        found = shutil.which(self.binary)
        if found:
            paths.append(found)
        paths += self._candidates()
        for p in paths:
            if not p or not Path(p).exists():
                continue
            if IS_WIN and p.lower().endswith((".cmd", ".bat")):
                # npm kabuğu: cmd.exe'den geçmeden asıl programı çalıştır (güvenli argümanlar)
                real = self._unwrap_npm(Path(p))
                if real:
                    return real
                continue
            return [p]
        return None

    def _unwrap_npm(self, shim: Path) -> Optional[list[str]]:
        return None

    @property
    def configured(self) -> bool:
        return bool(self.command())

    def status_extra(self) -> dict:
        cmd = self.command()
        return {"account": True, "installed": bool(cmd), "cli": " ".join(cmd or []),
                "install": self.install_hint}

    # --------------------------------------------------------------- process
    def _env(self) -> dict:
        env = dict(os.environ)
        if not self.options.get("use_api_key_env"):
            # Hesap (abonelik) kullanılsın: ortamdaki API anahtarı faturalı API'ye kaçırmasın
            for k in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CODEX_API_KEY"):
                env.pop(k, None)
        env.setdefault("NO_COLOR", "1")
        return env

    async def _run(self, args: list[str], stdin: bytes, on_line, timeout: float | None = None,
                   cwd: Path | None = None) -> tuple[int, str]:
        kw: dict[str, Any] = {}
        if IS_WIN:
            kw["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
        try:
            proc = await asyncio.create_subprocess_exec(
                *args, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE, cwd=str(cwd or _work_dir()), env=self._env(),
                limit=16 * 1024 * 1024, **kw)
        except (OSError, ValueError) as e:
            raise LLMError(f"{self.name}: {self.binary} başlatılamadı: {e}", retryable=True,
                           provider=self.name) from e
        err_chunks: list[bytes] = []

        async def pump_err():
            assert proc.stderr
            while True:
                b = await proc.stderr.read(4096)
                if not b:
                    break
                if sum(map(len, err_chunks)) < 64 * 1024:
                    err_chunks.append(b)

        async def pump_out():
            assert proc.stdout
            async for raw in proc.stdout:
                line = raw.decode("utf-8", "replace").strip()
                if line:
                    await on_line(line)

        try:
            assert proc.stdin
            proc.stdin.write(stdin)
            await proc.stdin.drain()
            proc.stdin.close()
            await asyncio.wait_for(asyncio.gather(pump_out(), pump_err(), proc.wait()),
                                   timeout or self.timeout)
        except asyncio.TimeoutError as e:
            proc.kill()
            raise LLMError(f"{self.name}: yanıt zaman aşımı", status=504, retryable=True,
                           provider=self.name) from e
        except BaseException:
            if proc.returncode is None:
                proc.kill()
            raise
        return proc.returncode or 0, b"".join(err_chunks).decode("utf-8", "replace")

    def _error(self, text: str, code: Optional[int] = None, retry_at: float | None = None):
        status, retryable = _classify(text, code)
        if status == 429 and not retry_at:
            retry_at = retry_time(text)      # "… try again at 6:47 PM."
        hint = ""
        if status == 401:
            hint = f" — Ayarlar → {self.name} → 'Hesapla giriş yap' ile oturum açın."
        return LLMError(f"{self.name}: {text.strip()[:500]}{hint}", status=status,
                        retryable=retryable, provider=self.name, retry_at=retry_at)

    async def run_text(self, prompt: str, *, model: str | None = None,
                       on_text=None) -> LLMResponse:
        return await self.chat([Message.user(prompt)], model=model, on_text=on_text)


class ClaudeCodeProvider(CLIProvider):
    kind = "claude_cli"
    binary = "claude"
    npm_package = "@anthropic-ai/claude-code"
    install_hint = ("PowerShell: irm https://claude.ai/install.ps1 | iex   (ya da: npm i -g "
                    "@anthropic-ai/claude-code) — sonra 'Hesapla giriş yap'.")
    login_args = ["auth", "login"]
    status_args = ["auth", "status"]

    def default_model(self) -> str:
        return "sonnet"

    def model_for(self, tier: str) -> str:
        if tier in ("fast", "game"):
            return self.models.get(tier) or self.models.get("fast") or "haiku"
        return super().model_for(tier)

    def _candidates(self) -> list[str]:
        home = Path.home()
        out = [str(home / ".local" / "bin" / ("claude.exe" if IS_WIN else "claude")),
               str(home / ".claude" / "local" / "claude")]
        if IS_WIN:
            appdata = os.environ.get("APPDATA", "")
            if appdata:
                out.append(str(Path(appdata) / "npm" / "claude.cmd"))
        return out

    def _unwrap_npm(self, shim: Path) -> Optional[list[str]]:
        exe = shim.parent / "node_modules" / "@anthropic-ai" / "claude-code" / "bin" / "claude.exe"
        if exe.exists():
            return [str(exe)]
        js = exe.parent.parent / "cli.js"  # eski sürümler
        node = shutil.which("node")
        return [node, str(js)] if js.exists() and node else None

    async def chat(self, messages, tools=None, *, model=None, tier="smart", on_text=None,
                   temperature=None, max_tokens=None) -> LLMResponse:
        cmd = self.command()
        if not cmd:
            raise LLMError(f"{self.name}: Claude Code kurulu değil. {self.install_hint}",
                           retryable=True, provider=self.name)
        model = model or self.model_for(tier)
        system, prompt, images = flatten(messages, tools)
        work = _work_dir()
        sys_file = work / f"claude_sys_{os.getpid()}_{id(messages)}.txt"
        sys_file.write_text(system or "Sen Jarvis'sin; Türkçe, kısa ve net yanıt ver.",
                            encoding="utf-8")
        content: list[dict] = [{"type": "text", "text": prompt}]
        for img in images:
            # Claude: resim "image", PDF "document" bloğu
            content.append({"type": "image" if img.mime.startswith("image/") else "document",
                            "source": {"type": "base64", "media_type": img.mime, "data": img.b64()}})
        stdin = (json.dumps({"type": "user", "message": {"role": "user", "content": content}},
                            ensure_ascii=False) + "\n").encode("utf-8")
        args = [*cmd, "-p", "--input-format", "stream-json", "--output-format", "stream-json",
                "--verbose", "--tools", "", "--no-session-persistence", "--setting-sources", "",
                "--strict-mcp-config", "--disable-slash-commands", "--model", model,
                "--system-prompt-file", str(sys_file)]
        if on_text:
            args.append("--include-partial-messages")
        effort = self.options.get(f"effort_{tier}") or self.options.get("effort")
        if effort:
            args += ["--effort", str(effort)]
        guard = StreamGuard(on_text) if on_text else None
        state: dict[str, Any] = {"text": [], "result": None, "error": None, "usage": {},
                                 "model": model, "partial": False, "reset": None}

        async def on_line(line: str):
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                return
            t = ev.get("type")
            if t == "system" and ev.get("subtype") == "init":
                state["model"] = ev.get("model") or model
            elif t == "stream_event":
                d = (ev.get("event") or {}).get("delta") or {}
                if d.get("type") == "text_delta" and d.get("text") and guard:
                    state["partial"] = True
                    await guard.feed(d["text"])
            elif t == "assistant":
                for b in (ev.get("message") or {}).get("content") or []:
                    if b.get("type") == "text":
                        state["text"].append(b.get("text", ""))
            elif t == "rate_limit_event":
                info = ev.get("rate_limit_info") or {}
                if info.get("status") not in (None, "allowed", "allowed_warning"):
                    state["reset"] = info.get("resetsAt")
            elif t == "result" or ("result" in ev and "session_id" in ev and "usage" in ev):
                state["usage"] = ev.get("usage") or {}
                if ev.get("is_error") or str(ev.get("subtype", "success")) != "success":
                    state["error"] = str(ev.get("result") or ev.get("subtype") or "hata")
                else:
                    state["result"] = ev.get("result")

        try:
            code, err = await self._run(args, stdin, on_line)
        finally:
            sys_file.unlink(missing_ok=True)
        if state["error"] or (code and state["result"] is None):
            raise self._error(state["error"] or err or f"çıkış kodu {code}", code,
                              retry_at=float(state["reset"]) if state["reset"] else None)
        text = state["result"] if isinstance(state["result"], str) else "".join(state["text"])
        if guard and not state["partial"]:
            await guard.feed(text)
        if guard:
            await guard.flush()
        visible, calls = parse_prompt_tool_calls(text or "")
        return LLMResponse(text=visible, tool_calls=calls, provider=self.name,
                           model=f"claude:{state['model']}", usage=state["usage"])


class CodexProvider(CLIProvider):
    kind = "codex_cli"
    binary = "codex"
    npm_package = "@openai/codex"
    install_hint = "npm i -g @openai/codex — sonra 'Hesapla giriş yap' (ChatGPT hesabı)."
    login_args = ["login"]
    status_args = ["login", "status"]

    def default_model(self) -> str:
        return ""  # Codex'in hesabınıza göre seçtiği varsayılan model

    def model_for(self, tier: str) -> str:
        return self.models.get(tier) or self.models.get("smart") or self.models.get("fast") or ""

    def _candidates(self) -> list[str]:
        if IS_WIN:
            appdata = os.environ.get("APPDATA", "")
            return [str(Path(appdata) / "npm" / "codex.cmd")] if appdata else []
        return [str(Path.home() / ".local" / "bin" / "codex")]

    def _unwrap_npm(self, shim: Path) -> Optional[list[str]]:
        js = shim.parent / "node_modules" / "@openai" / "codex" / "bin" / "codex.js"
        node = shutil.which("node")
        return [node, str(js)] if js.exists() and node else None

    async def chat(self, messages, tools=None, *, model=None, tier="smart", on_text=None,
                   temperature=None, max_tokens=None) -> LLMResponse:
        cmd = self.command()
        if not cmd:
            raise LLMError(f"{self.name}: Codex CLI kurulu değil. {self.install_hint}",
                           retryable=True, provider=self.name)
        model = model or self.model_for(tier)
        system, prompt, images = flatten(messages, tools)
        work = _work_dir()
        files: list[Path] = []
        if any(not i.mime.startswith("image/") for i in images):
            prompt += "\n\n(Kullanıcı bir PDF ekledi ama bu yapay zekâ sağlayıcısı PDF okuyamıyor: PDF için Gemini'yi seçmesini ya da metni yapıştırmasını söyle.)"
            images = [i for i in images if i.mime.startswith("image/")]
        for i, img in enumerate(images):
            ext = "png" if "png" in img.mime else "jpg"
            f = work / f"codex_img_{os.getpid()}_{id(messages)}_{i}.{ext}"
            f.write_bytes(base64.b64decode(img.b64()))
            files.append(f)
        full = ("## TALİMATLAR (bunlara uy)\n" + system +
                "\n\nÖNEMLİ: Bu oturumda komut çalıştırma, dosya okuma/yazma YAPMA; yalnızca "
                "metinle yanıt ver. Bilgisayarda işlem gerekiyorsa yukarıdaki <tool_call> "
                "biçimini kullan — Jarvis çalıştırır.\n\n" + prompt)
        args = [*cmd, "exec", "--json", "--skip-git-repo-check", "--ephemeral", "-s", "read-only",
                "-C", str(work)]
        if model:
            args += ["-m", model]
        args += [f"--image={f}" for f in files]
        args.append("-")
        guard = StreamGuard(on_text) if on_text else None
        state: dict[str, Any] = {"text": [], "error": None, "usage": {}}

        async def on_line(line: str):
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                return
            t = ev.get("type") or (ev.get("msg") or {}).get("type")
            item = ev.get("item") or {}
            if t == "item.completed" and item.get("type") in ("agent_message", "assistant_message"):
                txt = item.get("text") or ""
                state["text"].append(txt)
                if guard:
                    await guard.feed(txt + "\n")
            elif t == "agent_message":  # eski olay biçimi
                txt = (ev.get("msg") or {}).get("message", "")
                state["text"].append(txt)
                if guard:
                    await guard.feed(txt + "\n")
            elif t == "turn.completed":
                state["usage"] = ev.get("usage") or {}
            elif t in ("turn.failed", "error"):
                e = ev.get("error") or {}
                state["error"] = (e.get("message") if isinstance(e, dict) else str(e)) \
                    or ev.get("message") or "hata"

        try:
            code, err = await self._run(args, full.encode("utf-8"), on_line)
        finally:
            for f in files:
                f.unlink(missing_ok=True)
        if state["error"] or (code and not state["text"]):
            raise self._error(state["error"] or err or f"çıkış kodu {code}", code)
        if guard:
            await guard.flush()
        visible, calls = parse_prompt_tool_calls("\n".join(state["text"]).strip())
        return LLMResponse(text=visible, tool_calls=calls, provider=self.name,
                           model=f"chatgpt:{model or 'varsayılan'}", usage=state["usage"])


# ------------------------------------------------------------- hesap yönetimi
async def account_status(p: CLIProvider) -> dict:
    cmd = p.command()
    if not cmd:
        return {"installed": False, "logged_in": False, "detail": p.install_hint}
    out: list[str] = []

    async def grab(line):
        out.append(line)
    try:
        code, err = await p._run([*cmd, *p.status_args], b"", grab, timeout=25)
    except LLMError as e:
        return {"installed": True, "logged_in": False, "detail": str(e)}
    text = "\n".join(out) + "\n" + err
    logged = False
    try:
        logged = bool(json.loads("\n".join(out)).get("loggedIn"))
    except (json.JSONDecodeError, AttributeError):
        low = text.lower()
        logged = code == 0 and "not logged in" not in low and "logged in" in low
    return {"installed": True, "logged_in": logged, "detail": text.strip()[-300:]}


def open_login_window(p: CLIProvider) -> dict:
    """Resmi aracın giriş akışını yeni bir konsol penceresinde açar (tarayıcıdan giriş)."""
    cmd = p.command()
    if not cmd:
        return {"ok": False, "message": p.install_hint}
    args = [*cmd, *p.login_args]
    if IS_WIN:
        import subprocess
        subprocess.Popen(args, creationflags=0x00000010)  # CREATE_NEW_CONSOLE
        return {"ok": True, "message": "Giriş penceresi açıldı: tarayıcıda hesabınızla onaylayın."}
    return {"ok": False, "message": "Terminalde çalıştırın: " + " ".join(args)}


def open_install_window(p: CLIProvider) -> dict:
    npm = shutil.which("npm")
    if IS_WIN:
        import subprocess
        if p.kind == "claude_cli":
            ps = "irm https://claude.ai/install.ps1 | iex; Write-Host; Read-Host 'Bitti, Enter'"
            subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
                              "-Command", ps], creationflags=0x00000010)
            return {"ok": True, "message": "Claude Code kuruluyor (yeni pencere)."}
        if npm:
            subprocess.Popen([npm, "i", "-g", p.npm_package], creationflags=0x00000010)
            return {"ok": True, "message": f"{p.npm_package} kuruluyor (yeni pencere)."}
    return {"ok": False, "message": p.install_hint + ("" if npm else " (Node.js gerekli: nodejs.org)")}
