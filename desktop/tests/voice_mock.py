"""Cartesia ve Fish Audio'nun yerel taklidi (resmî istemci paketlerindeki istek/yanıt biçimleriyle).

Testler gerçek hizmete gitmeden aynı protokolü konuşur: ses yerine, söylenen yazının uzunluğuyla orantılı
bir ton üretilir. Elle denemek için:  python tests/voice_mock.py 8899"""

import asyncio
import base64
import json
import math
import struct
import sys
import time

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

SR = 24000
KEY = "sk_car_test_1234567890"
FISH_KEY = "fish_test_1234567890"
CHAR_S = 0.055      # karakter başına ses süresi

VOICES = [
    {"id": "own-klon-1", "name": "Benim klonum", "is_owner": True, "language": "tr", "gender": "masculine",
     "tagline": "Kendi kaydım", "description": "", "preview_file_url": None},
    {"id": "own-klon-2", "name": "Evdeki asistan", "is_owner": True, "language": "en", "gender": "masculine",
     "tagline": "", "description": "Sakin ve net", "preview_file_url": None},
    {"id": "lib-1", "name": "Emre", "is_owner": False, "language": "tr", "gender": "masculine",
     "tagline": "Sıcak anlatıcı", "description": "", "preview_file_url": None},
    {"id": "lib-2", "name": "Ayşe", "is_owner": False, "language": "tr", "gender": "feminine",
     "tagline": "", "description": "", "preview_file_url": None},
    {"id": "lib-3", "name": "Daniel", "is_owner": False, "language": "en", "gender": "masculine",
     "tagline": "", "description": "", "preview_file_url": None},
]
MODELS = [
    {"_id": "fish-own-1", "title": "Benim Fish sesim", "languages": ["tr"], "tags": ["male"], "self": True,
     "samples": [{"audio": "https://example.invalid/a.mp3"}]},
    {"_id": "fish-pub-1", "title": "Anlatıcı", "languages": ["tr", "en"], "tags": ["male", "calm"], "self": False,
     "samples": []},
]


def tone(text: str, freq: float = 220.0) -> bytes:
    n = max(1, int(len(text) * CHAR_S * SR))
    return b"".join(struct.pack("<h", int(6000 * math.sin(2 * math.pi * freq * i / SR))) for i in range(n))


def make_app():
    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    st = app.state
    st.requests, st.cancels, st.sockets = [], [], []
    st.fish, st.lists, st.connects = [], [], 0
    st.strict = False          # Fish: ek alanları reddet (eski sunucu)
    st.credit = True
    st.delay = 0.0             # ses parçaları arası bekleme
    st.first_delay = {}        # yazının başı → ilk sesten önce bekleme

    @app.websocket("/tts/websocket")
    async def cartesia_ws(ws: WebSocket):
        key = ws.headers.get("x-api-key") or ws.query_params.get("api_key") or ""
        if key != KEY:
            await ws.close(code=1008)
            return
        await ws.accept()
        st.connects += 1
        st.sockets.append(ws)
        jobs: dict[str, asyncio.Task] = {}
        text: dict[str, list] = {}

        async def speak(cid):
            q = text[cid]
            while True:
                while not q:
                    await asyncio.sleep(0.005)
                item = q.pop(0)
                if item is None:
                    await ws.send_text(json.dumps({"type": "done", "context_id": cid, "done": True, "status_code": 200}))
                    return
                for head, wait in st.first_delay.items():
                    if item.startswith(head):
                        await asyncio.sleep(wait)
                pcm = tone(item)
                for i in range(0, len(pcm), 9600):
                    await ws.send_text(json.dumps({
                        "type": "chunk", "context_id": cid, "done": False, "status_code": 206, "step_time": 9.0,
                        "data": base64.b64encode(pcm[i:i + 9600]).decode()}))
                    if st.delay:
                        await asyncio.sleep(st.delay)
        try:
            while True:
                m = json.loads(await ws.receive_text())
                cid = m.get("context_id")
                if m.get("cancel"):
                    st.cancels.append(cid)
                    t = jobs.pop(cid, None)
                    if t:
                        t.cancel()
                    continue
                st.requests.append({**m, "_t": time.time()})
                bad = None
                if not (m.get("model_id") and (m.get("voice") or {}).get("id") and m.get("output_format")):
                    bad = (400, "invalid request")
                elif m["voice"]["id"] == "yok":
                    bad = (404, "voice not found")
                elif not st.credit:
                    bad = (402, "credit limit reached")
                if bad:
                    await ws.send_text(json.dumps({"type": "error", "context_id": cid, "done": True,
                                                   "status_code": bad[0], "message": bad[1], "title": "Error"}))
                    continue
                q = text.setdefault(cid, [])
                if m["transcript"].strip():
                    q.append(m["transcript"])
                if not m.get("continue"):
                    q.append(None)
                if cid not in jobs:
                    jobs[cid] = asyncio.create_task(speak(cid))
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            for t in jobs.values():
                t.cancel()

    @app.get("/voices")
    async def voices(request: Request):
        q = request.query_params
        st.lists.append(dict(q))
        if request.headers.get("x-api-key") != KEY:
            return JSONResponse({"error": "unauthorized"}, 401)
        rows = [v for v in VOICES if not (q.get("is_owner") == "true" and not v["is_owner"])]
        if q.get("q"):
            rows = [v for v in rows if q["q"].lower() in v["name"].lower()]
        return {"data": rows, "has_more": False}

    @app.post("/v1/tts")
    async def fish_tts(request: Request):
        body = await request.json()
        st.fish.append({**body, "_model": request.headers.get("model")})
        if request.headers.get("authorization") != f"Bearer {FISH_KEY}":
            return JSONResponse({"message": "invalid token"}, 401)
        if not st.credit:
            return JSONResponse({"message": "insufficient balance"}, 402)
        if st.strict and set(body) - {"text", "format", "sample_rate", "reference_id", "latency", "normalize"}:
            return JSONResponse({"message": "unknown field"}, 422)
        pcm = tone(body["text"], 180)

        async def gen():
            for i in range(0, len(pcm), 7001):     # tek sayıda bayt: parçalar örnek ortasından bölünebilir
                yield pcm[i:i + 7001]
                if st.delay:
                    await asyncio.sleep(st.delay)
        return StreamingResponse(gen(), media_type="audio/pcm")

    @app.get("/model")
    async def fish_models(request: Request):
        q = request.query_params
        st.lists.append(dict(q))
        if request.headers.get("authorization") != f"Bearer {FISH_KEY}":
            return JSONResponse({"message": "invalid token"}, 401)
        rows = [m for m in MODELS if not (q.get("self") == "true" and not m["self"])]
        if q.get("title"):
            rows = [m for m in rows if q["title"].lower() in m["title"].lower()]
        return {"total": len(rows), "items": rows, "has_more": False}
    return app


class Running:
    """Çalışan taklit sunucu: `async with Running(monkeypatch) as mock:`"""

    def __init__(self, monkeypatch=None):
        self.mp = monkeypatch
        self.app = make_app()
        self.st = self.app.state

    async def __aenter__(self):
        import uvicorn
        self.server = uvicorn.Server(uvicorn.Config(self.app, host="127.0.0.1", port=0, log_level="error",
                                                    lifespan="off", ws_ping_interval=None))
        self.task = asyncio.create_task(self.server.serve())
        while not self.server.started:
            await asyncio.sleep(0.01)
        self.port = self.server.servers[0].sockets[0].getsockname()[1]
        if self.mp:
            from jarvis.voice import engines
            self.mp.setattr(engines, "CARTESIA_URL", f"http://127.0.0.1:{self.port}")
            self.mp.setattr(engines, "CARTESIA_WS", f"ws://127.0.0.1:{self.port}")
            self.mp.setattr(engines, "FISH_URL", f"http://127.0.0.1:{self.port}")
        return self

    async def __aexit__(self, *exc):
        self.server.should_exit = True
        self.server.force_exit = True
        await asyncio.wait_for(self.task, 5)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(make_app(), host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8899)
