"""Resmî Codex programının testteki yerine geçen betik: `features list` ve `app-server` (stdio JSON-RPC).

Test, `test/emit` isteğiyle programın göndereceği bildirimleri/istekleri yazdırır, `test/log` ile Jarvis'in
gönderdiği her şeyi okur. Durum ortam değişkenleriyle seçilir: FAKE_LOGIN=chatgpt|apiKey|none, FAKE_FAIL=<hata>."""

import json
import os
import sys

FEATURES = "shell_tool stable true\nunified_exec stable true\napps stable true\nbilinmeyen_yeni stable true\n"
LOG: list = []


def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def note(method, **params):
    out({"jsonrpc": "2.0", "method": method, "params": params})


def account():
    kind = os.environ.get("FAKE_LOGIN", "chatgpt")
    if kind == "none":
        return {"account": None, "requiresOpenaiAuth": True}
    if kind == "apiKey":
        return {"account": {"type": "apiKey"}, "requiresOpenaiAuth": True}
    return {"account": {"type": "chatgpt", "email": "deneme@example.com", "planType": "plus", "workspaceName": None},
            "requiresOpenaiAuth": True}


def serve():
    n = 0
    for line in sys.stdin:
        m = json.loads(line)
        LOG.append(m)
        method, p, i = m.get("method"), m.get("params") or {}, m.get("id")
        if method is None or i is None:
            continue
        if method == "test/emit":
            for x in p["messages"]:
                out({"jsonrpc": "2.0", **x})
            res = {}
        elif method == "test/log":
            res = {"log": LOG[:-1], "argv": sys.argv[1:], "keys": sorted(k for k in os.environ if k.endswith("API_KEY"))}
        elif method == "account/read" and os.environ.get("FAKE_ACCOUNT_FAIL"):
            out({"id": i, "error": {"code": -32603, "message": os.environ["FAKE_ACCOUNT_FAIL"]}})
            continue
        elif method == "account/read":
            res = account()
        elif method == "account/voiceSettings/read":
            res = {"selected": "marin", "voices": [
                {"voice": "marin", "name": "Marin", "description": "Sakin", "accent": None, "previewUrl": None},
                {"voice": "cedar", "name": "Cedar", "description": "Tok", "accent": None, "previewUrl": None}]}
        elif method == "account/rateLimits/read":
            res = {"rateLimits": {"primary": {"usedPercent": 37.4, "windowDurationMins": 300, "resetsAt": 1800000000}}}
        elif method == "account/login/start":
            res = {"type": "chatgptDeviceCode", "loginId": "L1", "verificationUrl": "https://example.com/device",
                   "userCode": "ABCD-1234"} if p.get("type") == "chatgptDeviceCode" else \
                {"type": "chatgpt", "loginId": "L1", "authUrl": "https://example.com/login"}
        elif method == "config/read":
            res = {"config": {"mcp_servers": {"kisisel": {"command": "x"}}}, "origins": {}}
        elif method == "thread/start":
            n += 1
            res = {"thread": {"id": f"T{n}"}, "model": "gpt-deneme"}
        elif method == "thread/realtime/start":
            if os.environ.get("FAKE_FAIL"):
                out({"id": i, "result": {}})
                note("thread/realtime/error", threadId=p["threadId"], message=os.environ["FAKE_FAIL"])
                note("thread/realtime/closed", threadId=p["threadId"], reason="error")
                continue
            out({"id": i, "result": {}})
            note("thread/realtime/started", threadId=p["threadId"], realtimeSessionId="R1", version="v3")
            note("thread/realtime/sdp", threadId=p["threadId"], sdp="v=0 yanit")
            continue
        elif method == "turn/start":
            n += 1
            tid = f"U{n}"
            said = "Yaptım efendim: " + p["input"][-1]["text"]
            # gerçek program gibi: yanıttan hemen sonra tur başlar ve biter
            out({"id": i, "result": {"turn": {"id": tid, "items": []}}})
            note("turn/started", threadId=p["threadId"], turn={"id": tid})
            note("turn/completed", threadId=p["threadId"], turn={
                "id": tid, "status": "completed", "items": [{"type": "agentMessage", "id": "m", "text": said}]})
            continue
        else:
            res = {}
        out({"id": i, "result": res})


if __name__ == "__main__":
    if sys.argv[1:3] == ["features", "list"]:
        sys.stdout.write(FEATURES)
    elif "app-server" in sys.argv:
        serve()
    else:
        sys.exit("bilinmeyen komut")
