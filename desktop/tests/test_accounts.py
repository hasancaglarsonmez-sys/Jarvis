"""Hesapla çalışan beyinler: sahte Claude Code / Codex CLI ile uçtan uca."""
import json
import sys
import textwrap

import pytest

from jarvis.llm import ImagePart, Message, ToolSpec
from jarvis.llm.cli_providers import ClaudeCodeProvider, CodexProvider, account_status, flatten
from jarvis.llm.router import LLMRouter

TOOLS = [ToolSpec("open_app", "Uygulama aç", {
    "type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]})]


def fake(tmp_path, name, body):
    """Sahte CLI: Windows'ta betikler doğrudan çalışmadığı için [python, betik] olarak verilir."""
    p = tmp_path / (name + ".py")
    p.write_text(textwrap.dedent(body), encoding="utf-8")
    return [sys.executable, str(p)]


FAKE_CLAUDE = r'''
import json, sys, os
args = sys.argv[1:]
if args[:2] == ["auth", "status"]:
    print(json.dumps({"loggedIn": True, "authMethod": "claude.ai"}, indent=2)); sys.exit(0)
msg = json.loads(sys.stdin.readline())
sysprompt = open(args[args.index("--system-prompt-file") + 1], encoding="utf-8").read()
log = os.environ.get("FAKE_LOG")
if log:
    json.dump({"args": args, "msg": msg, "system": sysprompt,
               "api_key": os.environ.get("ANTHROPIC_API_KEY")}, open(log, "w"))
print(json.dumps({"type": "system", "subtype": "init", "model": "claude-test-1"}))
reply = 'Chrome açılıyor. <tool_call>{"name": "open_app", "arguments": {"name": "chrome"}}</tool_call>'
for piece in ("Chrome ", "açılıyor. "):
    print(json.dumps({"type": "stream_event", "event": {"type": "content_block_delta",
          "delta": {"type": "text_delta", "text": piece}}}))
print(json.dumps({"type": "assistant", "message": {"content": [{"type": "text", "text": reply}]}}))
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": reply,
                  "session_id": "s", "usage": {"output_tokens": 9}}))
'''

FAKE_CLAUDE_LOGGED_OUT = r'''
import json, sys
sys.stdin.read()
print(json.dumps({"type": "result", "subtype": "success", "is_error": True,
                  "result": "Not logged in · Please run /login", "session_id": "s", "usage": {}}))
sys.exit(1)
'''

FAKE_CODEX = r'''
import json, sys, os
args = sys.argv[1:]
prompt = sys.stdin.read()
log = os.environ.get("FAKE_LOG")
if log:
    json.dump({"args": args, "prompt": prompt}, open(log, "w"))
print(json.dumps({"type": "thread.started", "thread_id": "t"}))
print(json.dumps({"type": "item.completed", "item": {"type": "reasoning", "text": "düşünüyorum"}}))
print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "Merhaba efendim."}}))
print(json.dumps({"type": "turn.completed", "usage": {"output_tokens": 3}}))
'''


def test_flatten_keeps_history_and_last_images():
    msgs = [Message.system("SYS"), Message.user("ilk"), Message(role="assistant", content="cevap"),
            Message.user("ekrana bak", [ImagePart(b"a"), ImagePart(b"b")])]
    system, prompt, images = flatten(msgs, TOOLS)
    assert system.startswith("SYS") and "open_app" in system
    assert "[KULLANICI]\nilk" in prompt and "[JARVIS]\ncevap" in prompt
    assert prompt.rstrip().endswith("(2 görsel ekte: en güncel ekran/kamera görüntüleri.)")
    assert len(images) == 2


@pytest.mark.asyncio
async def test_claude_code_provider_streams_and_parses_tool_calls(tmp_path, monkeypatch):
    log = tmp_path / "log.json"
    monkeypatch.setenv("FAKE_LOG", str(log))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "faturali-anahtar")
    p = ClaudeCodeProvider("claude", options={"command": fake(tmp_path, "claude", FAKE_CLAUDE)},
                           models={"fast": "haiku", "smart": "sonnet"})
    assert p.configured and p.tools_mode == "prompt"
    seen = []
    r = await p.chat([Message.system("Sen Jarvis'sin"), Message.user("chrome aç", [ImagePart(b"x")])],
                     TOOLS, on_text=seen.append)
    assert r.text == "Chrome açılıyor." and r.tool_calls[0].name == "open_app"
    assert r.model == "claude:claude-test-1"
    assert "".join(seen).startswith("Chrome açılıyor.")
    data = json.loads(log.read_text())
    assert data["api_key"] is None                      # abonelik: API anahtarı aktarılmaz
    assert "--tools" in data["args"] and data["args"][data["args"].index("--tools") + 1] == ""
    assert data["args"][data["args"].index("--model") + 1] == "sonnet"
    assert "open_app" in data["system"] and "Sen Jarvis'sin" in data["system"]
    blocks = data["msg"]["message"]["content"]
    assert blocks[0]["type"] == "text" and blocks[1]["type"] == "image"
    st = await account_status(p)
    assert st == {"installed": True, "logged_in": True, "detail": st["detail"]}


@pytest.mark.asyncio
async def test_claude_logged_out_is_auth_error_and_router_falls_back(tmp_path):
    p = ClaudeCodeProvider("claude", options={"command": fake(tmp_path, "c2", FAKE_CLAUDE_LOGGED_OUT)})
    q = CodexProvider("chatgpt", options={"command": fake(tmp_path, "codex", FAKE_CODEX)})
    router = LLMRouter([p, q], ["claude", "chatgpt"])
    r = await router.chat([Message.user("selam")])
    assert r.text == "Merhaba efendim." and r.provider == "chatgpt"
    assert router.status()[0]["cooldown"] > 500           # giriş yok: 10 dk beklet


@pytest.mark.asyncio
async def test_codex_provider_passes_images_and_instructions(tmp_path, monkeypatch):
    log = tmp_path / "log.json"
    monkeypatch.setenv("FAKE_LOG", str(log))
    q = CodexProvider("chatgpt", options={"command": fake(tmp_path, "codex", FAKE_CODEX)},
                      models={"smart": "gpt-test"})
    r = await q.chat([Message.system("TALİMAT"), Message.user("ne görüyorsun", [ImagePart(b"img")])], TOOLS)
    assert r.text == "Merhaba efendim." and r.model == "chatgpt:gpt-test"
    data = json.loads(log.read_text())
    a = data["args"]
    assert a[:2] == ["exec", "--json"] and "read-only" in a and a[-1] == "-"
    assert any(x.startswith("--image=") for x in a) and a[a.index("-m") + 1] == "gpt-test"
    assert "TALİMAT" in data["prompt"] and "ne görüyorsun" in data["prompt"]
    from jarvis.llm.cli_providers import _work_dir
    assert not list(_work_dir().glob("codex_img_*"))


def test_missing_cli_not_configured():
    p = ClaudeCodeProvider("claude", options={"command": "/yok/claude"})
    p._candidates = lambda: []
    import shutil
    if not shutil.which("claude"):
        assert not p.configured
        assert p.status_extra()["installed"] is False
