"""FastAPI uygulaması: REST + WebSocket.

Yerel istekler (127.0.0.1) doğrudan yetkilidir; ağdaki cihazlar (iPhone/iPad) eşleştirme
ile alınan token'ı kullanır (Authorization: Bearer … veya ?token=…)."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import secrets
import socket
import sys
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Request, UploadFile, WebSocket, \
    WebSocketDisconnect
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .. import __version__
from ..llm.types import ImagePart
from .pairing import lan_ips, tailscale_info, tailscale_serve

if TYPE_CHECKING:
    from ..app import JarvisCore

log = logging.getLogger("jarvis.api")
STATIC = Path(__file__).resolve().parent.parent / "ui" / "static"
LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}
PROXY_HEADERS = ("x-forwarded-for", "forwarded", "x-real-ip", "cf-connecting-ip",
                 "tailscale-user-login", "x-forwarded-host")


def is_trusted_local(conn) -> bool:
    """Yalnızca bu bilgisayardaki Jarvis arayüzünden gelen bağlantılar token'sız yetkilidir.

    Tünel/proxy (Tailscale serve, cloudflared) üzerinden gelenler ve başka bir web sitesinin
    tarayıcıdan 127.0.0.1'e yaptığı istekler (Origin farklı) yerel sayılmaz."""
    host = conn.client.host if conn.client else ""
    if host not in LOCAL_HOSTS:
        return False
    headers = conn.headers
    if any(h in headers for h in PROXY_HEADERS):
        return False
    hosthdr = headers.get("host", "")
    hostname = urlparse("//" + hosthdr).hostname if hosthdr else "localhost"
    if (hostname or "") not in LOCAL_HOSTS:
        return False
    origin = headers.get("origin")
    if origin and origin != "null" and (urlparse(origin).hostname or "") not in LOCAL_HOSTS:
        return False
    return True


class ChatIn(BaseModel):
    text: str
    session: str = "default"
    source: str = "ui"
    wait: bool = False
    images: list[str] = []  # base64 JPEG/PNG


class PairIn(BaseModel):
    code: str
    device_name: str = "iPhone"


class ConfirmIn(BaseModel):
    id: Optional[str] = None
    approved: bool


class ToolCallIn(BaseModel):
    name: str
    args: dict[str, Any] = {}


class InputIn(BaseModel):
    type: str  # tap | double_tap | right_click | move | scroll | key | text | drag
    x: float | None = None  # 0..1 (ekran genişliğine oranla)
    y: float | None = None
    x2: float | None = None
    y2: float | None = None
    dy: float | None = None
    keys: str | None = None
    text: str | None = None


def _decode_images(items: list[str]) -> list[ImagePart]:
    out = []
    for s in items[:4]:
        if "," in s and s.startswith("data:"):
            head, s = s.split(",", 1)
            mime = head[5:].split(";")[0]
        else:
            mime = "image/jpeg"
        try:
            out.append(ImagePart(base64.b64decode(s), mime))
        except Exception:
            continue
    return out


def create_app(core: "JarvisCore") -> FastAPI:
    app = FastAPI(title="Jarvis", version=__version__, docs_url="/api/docs")
    # Mobil web uygulaması (GitHub Pages vb.) başka bir kökenden token ile bağlanır.
    # Çerez kullanılmadığı için '*' güvenli; yerel yetki ayrıca Origin ile denetlenir.
    from fastapi.middleware.cors import CORSMiddleware
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"],
                       allow_headers=["*"], max_age=3600)

    @app.middleware("http")
    async def private_network(request: Request, call_next):
        # Chrome: herkese açık siteden (GitHub Pages) yerel ağdaki PC'ye ön kontrol izni.
        resp = await call_next(request)
        if request.headers.get("access-control-request-private-network"):
            resp.headers["Access-Control-Allow-Private-Network"] = "true"
        return resp

    # ----------------------------------------------------------------- auth
    def _token_ok(token: str | None) -> bool:
        if not token:
            return False
        return any(secrets.compare_digest(token, d.token) for d in core.cfg.server.devices)

    async def auth(request: Request):
        if is_trusted_local(request):
            return "local"
        tok = request.headers.get("authorization", "").removeprefix("Bearer ").strip() or \
            request.query_params.get("token")
        if not core.cfg.server.remote_enabled:
            raise HTTPException(403, "Uzaktan erişim kapalı")
        if _token_ok(tok):
            return "device"
        raise HTTPException(401, "Geçersiz veya eksik token. Önce eşleştirin.")

    async def local_only(request: Request):
        if not is_trusted_local(request):
            raise HTTPException(403, "Bu işlem yalnızca bilgisayardan yapılabilir")
        return "local"

    @app.get("/api/health")
    async def health():
        return {"name": "Jarvis", "version": __version__, "host": socket.gethostname(),
                "platform": sys.platform, "pairing": True}

    # ------------------------------------------------------------- pairing
    @app.get("/api/pair/code", dependencies=[Depends(local_only)])
    async def pair_code():
        code, ttl = core.pairing.current()
        ts = await asyncio.to_thread(tailscale_info, core.cfg.server.port)
        return {"code": code, "expires_in": ttl, "ips": lan_ips(),
                "port": core.cfg.server.port, "tailscale": ts}

    @app.post("/api/tunnel/tailscale", dependencies=[Depends(local_only)])
    async def tunnel_tailscale():
        return await asyncio.to_thread(tailscale_serve, core.cfg.server.port)

    @app.post("/api/pair")
    async def pair(body: PairIn, request: Request):
        client = request.client.host if request.client else "?"
        if not core.cfg.server.remote_enabled:
            raise HTTPException(403, "Uzaktan erişim kapalı")
        if not core.pairing.verify(body.code, client):
            raise HTTPException(401, "Kod hatalı veya süresi doldu")
        token = core.cfg.add_device(body.device_name[:60] or "cihaz")
        await core.bus.emit("device_paired", name=body.device_name)
        return {"token": token, "name": "Jarvis", "host": socket.gethostname()}

    @app.get("/api/devices", dependencies=[Depends(local_only)])
    async def devices():
        return [{"name": d.name, "created": d.created} for d in core.cfg.server.devices]

    @app.delete("/api/devices/{name}", dependencies=[Depends(local_only)])
    async def remove_device(name: str):
        core.cfg.server.devices = [d for d in core.cfg.server.devices if d.name != name]
        core.cfg.save()
        return {"ok": True}

    # ----------------------------------------------------------------- chat
    @app.post("/api/chat", dependencies=[Depends(auth)])
    async def chat(body: ChatIn):
        images = _decode_images(body.images)
        if body.wait:
            reply = await core.agent.handle(body.text, images=images, session=body.session,
                                            source=body.source)
            return {"reply": reply, "provider": core.router.last_provider}
        core.submit(body.text, source=body.source, session=body.session, images=images)
        return JSONResponse({"accepted": True}, status_code=202)

    @app.post("/api/chat/upload", dependencies=[Depends(auth)])
    async def chat_upload(text: str = "", session: str = "default", source: str = "ios",
                          file: UploadFile | None = None):
        images = []
        if file is not None:
            images.append(ImagePart(await file.read(), file.content_type or "image/jpeg"))
        core.submit(text or "Bu görsele bak.", source=source, session=session, images=images)
        return JSONResponse({"accepted": True}, status_code=202)

    @app.post("/api/stop", dependencies=[Depends(auth)])
    async def stop():
        core.voice and core.voice.tts.stop()
        return {"stopped": core.agent.cancel()}

    @app.post("/api/confirm", dependencies=[Depends(auth)])
    async def confirm(body: ConfirmIn):
        return {"ok": core.bus.resolve_confirm(body.id, body.approved)}

    @app.get("/api/state", dependencies=[Depends(auth)])
    async def state():
        return core.state()

    @app.get("/api/history", dependencies=[Depends(auth)])
    async def history(session: str = "default", limit: int = 50):
        return [{"role": r, "text": t} for r, t in core.memory.history(session, limit)]

    @app.delete("/api/history", dependencies=[Depends(auth)])
    async def clear_history(session: str = "default"):
        core.memory.clear_history(session)
        return {"ok": True}

    @app.get("/api/memory", dependencies=[Depends(auth)])
    async def memory_list():
        return [{"id": i, "text": t} for i, t in core.memory.facts(200)]

    @app.delete("/api/memory/{fid}", dependencies=[Depends(auth)])
    async def memory_delete(fid: int):
        return {"ok": core.memory.delete_fact(fid)}

    # ------------------------------------------------------------- settings
    @app.get("/api/settings", dependencies=[Depends(local_only)])
    async def get_settings():
        return core.cfg.public_dict()

    @app.put("/api/settings", dependencies=[Depends(local_only)])
    async def put_settings(patch: dict[str, Any]):
        core.cfg.update_from(patch)
        await core.reload()
        return core.cfg.public_dict()

    @app.get("/api/models", dependencies=[Depends(local_only)])
    async def models(provider: str):
        p = core.router.get(provider)
        return {"models": await p.list_models() if p else []}

    @app.post("/api/test_provider", dependencies=[Depends(local_only)])
    async def test_provider(body: dict[str, Any]):
        from ..llm.types import Message
        p = core.router.get(body.get("name", ""))
        if p is None:
            return {"ok": False, "error": "Sağlayıcı etkin değil"}
        t0 = time.time()
        try:
            r = await p.chat([Message.user("Sadece 'hazır' yaz.")], tier="fast", max_tokens=20)
            return {"ok": True, "reply": r.text[:80], "model": r.model,
                    "ms": int((time.time() - t0) * 1000)}
        except Exception as e:
            return {"ok": False, "error": str(e)[:400]}

    # ---------------------------------------------------------------- voice
    @app.get("/api/live", dependencies=[Depends(auth)])
    async def live_status():
        return core.live.status()

    @app.post("/api/live", dependencies=[Depends(auth)])
    async def live_control(body: dict[str, Any]):
        action = body.get("action", "toggle")
        if action == "start":
            return await core.live.start()
        if action == "stop":
            return await core.live.stop()
        if action == "text":
            await core.live.send_text(str(body.get("text", "")))
            return core.live.status()
        return await core.live.toggle()

    @app.post("/api/step_mode", dependencies=[Depends(auth)])
    async def step_mode(body: dict[str, Any]):
        core.cfg.agent.step_confirm = bool(body.get("enabled"))
        core.cfg.save()
        await core.bus.emit("settings_changed")
        return {"step_confirm": core.cfg.agent.step_confirm}

    @app.post("/api/voice/ptt", dependencies=[Depends(auth)])
    async def ptt():
        if not core.voice:
            raise HTTPException(409, "Ses devre dışı")
        core.voice.push_to_talk()
        return {"ok": True}

    @app.post("/api/voice/mute", dependencies=[Depends(auth)])
    async def mute(body: dict[str, Any]):
        if core.voice:
            core.voice.set_muted(bool(body.get("muted", True)))
        return {"muted": bool(core.voice and core.voice.muted)}

    @app.post("/api/voice/say", dependencies=[Depends(auth)])
    async def say(body: dict[str, Any]):
        if core.voice:
            core.voice.say(str(body.get("text", "")))
        return {"ok": True}

    # ------------------------------------------------------- screen / input
    @app.get("/api/screen.jpg", dependencies=[Depends(auth)])
    async def screen_jpg(w: int = 1280, q: int = 60):
        data = await asyncio.to_thread(core.screen_jpeg, w, q)
        return Response(content=data, media_type="image/jpeg",
                        headers={"Cache-Control": "no-store"})

    @app.post("/api/input", dependencies=[Depends(auth)])
    async def remote_input(body: InputIn):
        return {"ok": True, "result": await asyncio.to_thread(core.remote_input,
                                                               body.model_dump())}

    @app.get("/api/stats", dependencies=[Depends(auth)])
    async def stats():
        return await asyncio.to_thread(system_stats, core)

    # ------------------------------------------- uzak araçlar (telefon Canlı Mod)
    @app.get("/api/tools/specs", dependencies=[Depends(auth)])
    async def tool_specs():
        """Telefondaki Canlı Mod'un PC'yi yönetmesi için araç tanımları + sistem talimatı."""
        specs = core.live.tool_specs(remote=True)
        prompt = core.live.system_prompt() + (
            "\n\n## Uzaktan kullanım\nKullanıcı şu an iPhone/iPad'inden konuşuyor; bilgisayarın "
            "başında olmayabilir. PC ekranını sana canlı gönderiyorum. Her eylemden sonra "
            "sonucu ekrandan doğrula ve kısaca söyle.")
        return {"tools": [{"name": t.name, "description": t.description,
                           "parameters": t.parameters} for t in specs], "prompt": prompt}

    remote_state: dict = {}  # uzaktan çağrılar arasında kalıcı (ör. show_plan → update_plan)

    @app.post("/api/tools/call", dependencies=[Depends(auth)])
    async def tool_call(body: ToolCallIn):
        from ..agent.core import ToolContext
        if body.name == "delegate_task":
            text = await core.agent.handle(str(body.args.get("task", "")), session="live-task",
                                           source="ios")
            return {"ok": True, "text": text, "images": []}
        if body.name not in {t.name for t in core.live.tool_specs(remote=True)}:
            raise HTTPException(404, f"'{body.name}' uzaktan kullanılamaz")
        ctx = ToolContext(core.cfg, core.bus, core.agent, session="remote-live", source="ios",
                          loop=asyncio.get_running_loop(), state=remote_state)
        try:
            res = await core.registry.call(body.name, body.args, ctx)
        except Exception as e:  # araç hatası istemciye metin olarak döner
            return {"ok": False, "text": f"{type(e).__name__}: {e}", "images": []}
        return {"ok": res.ok, "text": res.text,
                "images": [{"data": base64.b64encode(i.data).decode(), "mime": i.mime}
                           for i in res.images[-1:]]}

    # ------------------------------------------------------------ projeler
    @app.get("/api/projects", dependencies=[Depends(auth)])
    async def projects():
        return await asyncio.to_thread(list_projects, core.cfg.workspace_dir)

    @app.get("/api/projects/file", dependencies=[Depends(auth)])
    async def project_file(path: str):
        root = core.cfg.workspace_dir.resolve()
        target = (root / path).resolve()
        if root not in target.parents or not target.is_file():
            raise HTTPException(404, "Dosya yok")
        if target.stat().st_size > 2_000_000:
            raise HTTPException(413, "Dosya çok büyük")
        return Response(target.read_bytes(), media_type="text/plain; charset=utf-8")

    # ------------------------------------------------------------ websocket
    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        token = websocket.query_params.get("token") or \
            websocket.headers.get("authorization", "").removeprefix("Bearer ").strip()
        if not is_trusted_local(websocket) and \
                not (core.cfg.server.remote_enabled and _token_ok(token)):
            await websocket.close(code=4401)
            return
        await websocket.accept()
        send_lock = asyncio.Lock()
        screen_task: Optional[asyncio.Task] = None

        async def send(obj: dict):
            async with send_lock:
                await websocket.send_text(json.dumps(obj, ensure_ascii=False, default=str))

        async def forward(ev: dict):
            try:
                await send(ev)
            except Exception:
                pass

        unsubscribe = core.bus.subscribe(forward)

        async def stream_screen(fps: float, width: int, quality: int):
            interval = 1.0 / max(0.2, min(fps, 8))
            while True:
                t0 = time.time()
                try:
                    data = await asyncio.to_thread(core.screen_jpeg, width, quality)
                    await send({"type": "screen", "data": base64.b64encode(data).decode(),
                                "ts": time.time()})
                except Exception as e:
                    await send({"type": "screen_error", "message": str(e)})
                    await asyncio.sleep(2)
                await asyncio.sleep(max(0.0, interval - (time.time() - t0)))

        try:
            await send({"type": "hello", **core.state(),
                        "history": [{"role": r, "text": t}
                                    for r, t in core.memory.history("default", 30)]})
            while True:
                raw = await websocket.receive_text()
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                kind = msg.get("type")
                if kind == "chat":
                    core.submit(msg.get("text", ""), source=msg.get("source", "ios"),
                                session=msg.get("session", "default"),
                                images=_decode_images(msg.get("images") or []))
                elif kind == "stop":
                    core.agent.cancel()
                    if core.voice:
                        core.voice.tts.stop()
                    if core.live.speaker:
                        core.live.speaker.clear()
                elif kind == "confirm":
                    core.bus.resolve_confirm(msg.get("id"), bool(msg.get("approved")))
                elif kind == "screen_subscribe":
                    if screen_task:
                        screen_task.cancel()
                    screen_task = asyncio.create_task(stream_screen(
                        float(msg.get("fps", 2)), int(msg.get("width", 960)),
                        int(msg.get("quality", 55))))
                elif kind == "screen_unsubscribe":
                    if screen_task:
                        screen_task.cancel()
                        screen_task = None
                elif kind == "input":
                    res = await asyncio.to_thread(core.remote_input, msg)
                    await send({"type": "input_result", "result": res})
                elif kind == "ptt" and core.voice:
                    core.voice.push_to_talk()
                elif kind in ("live_start", "live_stop", "live_toggle"):
                    action = kind.removeprefix("live_")
                    await (core.live.start() if action == "start" else core.live.stop()
                           if action == "stop" else core.live.toggle())
                elif kind == "live_text":
                    await core.live.send_text(str(msg.get("text", "")))
                elif kind == "ping":
                    await send({"type": "pong", "ts": time.time()})
        except WebSocketDisconnect:
            pass
        except Exception as e:
            log.debug("ws hatası: %s", e)
        finally:
            unsubscribe()
            if screen_task:
                screen_task.cancel()

    # Arayüz (PWA ile aynı dosyalar) kökten sunulur — en sonda, API yollarını gölgelemesin.
    if STATIC.exists():
        app.mount("/", NoCacheStatic(directory=str(STATIC), html=True), name="ui")
    return app


class NoCacheStatic(StaticFiles):
    """Güncellemeden sonra eski arayüz dosyaları önbellekte kalmasın."""

    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


def system_stats(core) -> dict:
    import psutil
    vm = psutil.virtual_memory()
    try:
        disk = psutil.disk_usage(str(core.cfg.workspace_dir.anchor or "/")).percent
    except Exception:
        disk = None
    bat = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    return {
        "cpu": psutil.cpu_percent(interval=None), "ram": vm.percent,
        "ram_total_gb": round(vm.total / 2**30, 1), "disk": disk,
        "battery": None if bat is None else {"percent": round(bat.percent),
                                             "plugged": bool(bat.power_plugged)},
        "uptime": int(time.time() - core.started), "host": socket.gethostname(),
        "live": core.live.status(), "busy": core.agent.busy,
    }


def list_projects(workspace: Path) -> list[dict]:
    """Çalışma klasöründeki projeler (arduino/<ad>/ ve diğer üst klasörler)."""
    out: list[dict] = []
    if not workspace.exists():
        return out
    dirs: list[tuple[Path, str]] = []
    ard = workspace / "arduino"
    if ard.is_dir():
        dirs += [(d, "arduino") for d in ard.iterdir() if d.is_dir()]
    dirs += [(d, "klasör") for d in workspace.iterdir()
             if d.is_dir() and d.name != "arduino" and not d.name.startswith(".")]
    for d, kind in sorted(dirs, key=lambda x: -x[0].stat().st_mtime)[:60]:
        meta: dict = {}
        pj = d / "project.json"
        if pj.is_file():
            try:
                meta = json.loads(pj.read_text(encoding="utf-8"))
            except Exception:
                meta = {}
        files = [f for f in sorted(d.rglob("*")) if f.is_file() and f.stat().st_size < 2_000_000
                 and not any(p.startswith(".") or p in ("build", "__pycache__", "node_modules")
                             for p in f.relative_to(d).parts)][:80]
        out.append({
            "name": meta.get("name") or d.name, "board": meta.get("board", ""), "kind": kind,
            "description": meta.get("description", ""),
            "path": d.relative_to(workspace).as_posix(),
            "files": [{"name": f.relative_to(d).as_posix(),
                       "path": f.relative_to(workspace).as_posix()} for f in files],
        })
    return out
