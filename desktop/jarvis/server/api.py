"""FastAPI uygulaması: REST + WebSocket.

Yerel istekler (127.0.0.1) doğrudan yetkilidir; ağdaki cihazlar (iPhone/iPad) eşleştirme
ile alınan token'ı kullanır (Authorization: Bearer … veya ?token=…)."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import mimetypes
import re
import secrets
import socket
import sys
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Request, UploadFile, WebSocket, \
    WebSocketDisconnect
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .. import __version__
from ..llm.types import ImagePart
from .pairing import app_url, lan_ips, tailscale_funnel, tailscale_info, tailscale_serve, url_live

if TYPE_CHECKING:
    from ..app import JarvisCore

log = logging.getLogger("jarvis.api")
STATIC = Path(__file__).resolve().parent.parent / "ui" / "static"
LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}
PROXY_HEADERS = ("x-forwarded-for", "forwarded", "x-real-ip", "cf-connecting-ip",
                 "tailscale-user-login", "x-forwarded-host", "x-forwarded-proto",
                 "tailscale-funnel-request")


def client_id(conn) -> str:
    """Deneme sınırı için istemci: tünelden (Tailscale Funnel/serve, cloudflared) gelenlerin hepsi
    127.0.0.1 görünür; gerçek adres yönlendirme başlığındadır. 'proxy:' öneki tünel trafiğini ayırır."""
    host = conn.client.host if conn.client else "?"
    h = conn.headers
    fwd = h.get("cf-connecting-ip") or h.get("x-real-ip") or (h.get("x-forwarded-for") or "").split(",")[0].strip()
    if host in LOCAL_HOSTS and (fwd or any(k in h for k in PROXY_HEADERS)):
        return "proxy:" + (fwd or "?")
    return host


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
    background: bool = False    # uzun iş konuşmayı bekletmesin: bitince telefona `job_result` olayı gider
    dal: str = ""               # çağıran kayıtlı dal (yalnız bu bilgisayardaki pencere): baştan onaylanan iş yeniden sorulmaz


class InputIn(BaseModel):
    # tap | double_tap | right_click | move | scroll | key | text | drag | key_down | key_up |
    # hold | mouse_rel | button | release | release_all
    type: str
    x: float | None = None  # 0..1 (ekran genişliğine oranla)
    y: float | None = None
    x2: float | None = None
    y2: float | None = None
    dx: float | None = None
    dy: float | None = None
    keys: str | None = None
    text: str | None = None
    button: str | None = None
    down: bool | None = None
    seconds: float | None = None
    repeat: int | None = None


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

    # -------------------------------------------- tek kopya (yeni sürüm açılınca)
    @app.post("/api/app/show", dependencies=[Depends(local_only)])
    async def app_show():
        await core.bus.emit("show_window")
        return {"ok": True}

    @app.post("/api/app/window", dependencies=[Depends(local_only)])
    async def app_window(body: dict[str, Any] | None = None):
        action = str((body or {}).get("action", ""))
        if action not in ("fullscreen", "maximize", "minimize", "restore", "screen2", "fullscreen2"):
            raise HTTPException(400, "action: fullscreen | maximize | minimize | restore | screen2 | fullscreen2")
        await core.bus.emit("window_control", action=action)
        return {"ok": True}

    @app.post("/api/app/quit", dependencies=[Depends(local_only)])
    async def app_quit():
        await core.bus.emit("quit_app")
        return {"ok": True}

    # ------------------------------------------------------------- pairing
    @app.get("/api/pair/code", dependencies=[Depends(local_only)])
    async def pair_code():
        code, ttl = core.pairing.current()
        ts = await asyncio.to_thread(tailscale_info, core.cfg.server.port)
        url = await asyncio.to_thread(app_url, core.cfg.server.app_url)
        live = await asyncio.to_thread(url_live, url) if url else False
        return {"code": code, "expires_in": ttl, "ips": lan_ips(),
                "port": core.cfg.server.port, "tailscale": ts,
                "app_url": url, "app_live": live}

    @app.post("/api/tunnel/tailscale", dependencies=[Depends(local_only)])
    async def tunnel_tailscale():
        return await asyncio.to_thread(tailscale_serve, core.cfg.server.port)

    @app.post("/api/tunnel/funnel", dependencies=[Depends(local_only)])
    async def tunnel_funnel(body: dict[str, Any] | None = None):
        """Mobil veriyle bağlantı (Tailscale Funnel): aç/kapat. Yalnızca bu bilgisayardan."""
        on = bool((body or {}).get("on", True))
        if on and not core.cfg.server.remote_enabled:
            raise HTTPException(400, "Önce Ayarlar'da uzaktan erişimi açın")
        return await asyncio.to_thread(tailscale_funnel, core.cfg.server.port, on)

    @app.post("/api/pair")
    async def pair(body: PairIn, request: Request):
        client = client_id(request)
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
    async def confirm(body: ConfirmIn, request: Request):
        return {"ok": core.bus.resolve_confirm(body.id, body.approved, local=is_trusted_local(request))}

    @app.get("/api/state", dependencies=[Depends(auth)])
    async def state():
        return core.state()

    @app.get("/api/history", dependencies=[Depends(auth)])
    async def history(session: str = "default", limit: int = 50):
        return core.memory.history_rows(session, max(1, min(400, limit)))

    @app.post("/api/history", dependencies=[Depends(auth)])
    async def history_append(body: dict[str, Any]):
        """Telefonun kendi yaptığı konuşmalar (Canlı Mod, PC'siz sohbet) PC'nin hafızasına da yazılır.
        body: {"items": [{"role", "text", "t" (ms)}]} ya da tek {"role", "text", "t"}."""
        items = body.get("items") if isinstance(body.get("items"), list) else [body]
        added = 0
        for it in items[:200]:
            role = it.get("role") if isinstance(it, dict) else None
            text = str((it or {}).get("text") or "").strip()[:3000]
            if role not in ("user", "assistant") or not text:
                continue
            t = (it.get("t") or 0) / 1000
            t = t if 1_000_000_000 < t < time.time() + 300 else None
            if core.memory.add_message_once("default", role, text, t):
                added += 1
        return {"ok": True, "added": added}

    # ------------------------------------------------- veri aktarımı (telefon ⇄ PC, yedek)
    @app.get("/api/export")
    async def export_data(request: Request, keys: bool = False, who: str = Depends(auth)):
        """Sohbet, hafıza, kişilik/ev bilgileri; keys=true ise API anahtarları da. Anahtarlar
        telefona yalnızca PC ekranında onaylanınca verilir (ayarlar zaten yalnızca bu PC'den okunur)."""
        from ..agent.transfer import export_bundle
        if keys and who != "local":
            ok = await core.bus.request_confirm(
                "API anahtarları telefona aktarılsın mı?",
                "Eşleşmiş bir telefon/iPad bu PC'deki yapay zekâ API anahtarlarını istiyor. "
                "Yalnızca bu PC'den onaylanabilir.",
                timeout=120, local_only=True)
            if not ok:
                raise HTTPException(403, "API anahtarı aktarımı PC'de onaylanmadı")
        return export_bundle(core, include_keys=keys)

    @app.post("/api/import", dependencies=[Depends(auth)])
    async def import_data(body: dict[str, Any], replace_profile: bool = False):
        from ..agent.transfer import import_bundle
        try:
            res = import_bundle(core, body, replace_profile=replace_profile)
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        if res["keys"]:
            await core.reload()   # yeni anahtarla sağlayıcılar hemen çalışsın
        if res["profile"]:
            from ..agent.core import profile_dict
            await core.bus.emit("profile_changed", profile=profile_dict(core.cfg))
        return res

    @app.get("/api/history/search", dependencies=[Depends(auth)])
    async def history_search(q: str, limit: int = 12):
        rows = core.memory.search_messages(q, max(1, min(30, limit)))
        return [{"role": r, "text": t, "t": int(c * 1000)} for c, r, t in rows]

    @app.delete("/api/history", dependencies=[Depends(auth)])
    async def clear_history(session: str = "default"):
        core.memory.clear_history(session)
        return {"ok": True}

    @app.get("/api/memory", dependencies=[Depends(auth)])
    async def memory_list():
        return [{"id": i, "text": t} for i, t in core.memory.facts(200)]

    @app.post("/api/memory", dependencies=[Depends(auth)])
    async def memory_add(body: dict[str, Any]):
        text = str(body.get("text") or "").strip()[:500]
        if not text:
            raise HTTPException(400, "boş bilgi")
        return {"id": core.memory.add_fact(text)}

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

    # ------------------------------------------------ kişilik + ev bilgileri (telefonla eşitlenir)
    @app.get("/api/profile", dependencies=[Depends(auth)])
    async def get_profile():
        from ..agent.core import profile_dict
        return profile_dict(core.cfg)

    @app.put("/api/profile", dependencies=[Depends(auth)])
    async def put_profile(patch: dict[str, Any]):
        from ..agent.core import profile_dict
        from ..agent.persona import HOME_KEYS, HOME_LIMIT
        a = core.cfg.agent
        if "address" in patch:
            a.address = str(patch["address"] or "").strip()[:60] or "efendim"
        if patch.get("wit") in ("az", "orta", "çok"):
            a.wit = patch["wit"]
        if "persona_note" in patch:
            a.persona_note = str(patch["persona_note"] or "")[:600]
        home = patch.get("home")
        if isinstance(home, dict):
            cur = a.home.model_dump()
            cur.update({k: str(home[k] or "")[:HOME_LIMIT] for k in HOME_KEYS if k in home})
            a.home = type(a.home)(**cur)
        core.cfg.save()
        data = profile_dict(core.cfg)
        await core.bus.emit("profile_changed", profile=data)
        return data

    @app.get("/api/models", dependencies=[Depends(local_only)])
    async def models(provider: str):
        p = core.router.get(provider)
        return {"models": await p.list_models() if p else []}

    # ------------------------------------------------------ medya (reklam videosu yükleme)
    @app.post("/api/media/{rid}", dependencies=[Depends(auth)])
    async def media_upload(rid: str, request: Request):
        data = await request.body()
        if len(data) > 300 * 1024 * 1024:
            raise HTTPException(413, "dosya çok büyük")
        mime = request.headers.get("content-type", "video/webm").split(";")[0]
        ok = core.media.resolve(rid, {"data": data, "mime": mime} if data else {"error": "boş video"})
        return {"ok": ok}

    # ------------------------------------------------------ uzantılar (kendini geliştirme)
    @app.get("/api/extensions", dependencies=[Depends(auth)])
    async def extensions():
        from ..upgrade import ext_root, list_installed, read_files
        return {"extensions": [{**m, "files": read_files(ext_root() / m["slug"])}
                               for m in list_installed()],
                "jobs": [j.public() for j in core.upgrader.jobs.values()]}

    @app.post("/api/extensions", dependencies=[Depends(auth)])
    async def extensions_action(body: dict[str, Any]):
        action, slug = body.get("action", ""), str(body.get("slug", ""))
        up = core.upgrader
        if action == "create":
            job = up.start(str(body.get("request", "")), slug)
            return job.public()
        if action == "test_result":
            return {"ok": up.submit_results(str(body.get("id", "")), body.get("results") or [])}
        ok = {"enable": lambda: up.set_enabled(slug, True),
              "disable": lambda: up.set_enabled(slug, False),
              "remove": lambda: up.remove(slug), "rollback": lambda: up.rollback(slug)}.get(
            action, lambda: False)()
        if ok:
            await core.bus.emit("extensions_changed")
        return {"ok": ok}

    @app.get("/api/gemini/free", dependencies=[Depends(auth)])
    async def gemini_free(tier: str = "smart"):
        """Gemini'nin deneyeceği ücretsiz model sırası ve doluluk durumu."""
        g = core.router.get("gemini")
        if g is None or not hasattr(g, "pool"):
            raise HTTPException(409, "Gemini etkin değil")
        chain = await g.model_chain(tier)
        return {"chain": chain, **g.pool.status()}

    @app.post("/api/account", dependencies=[Depends(local_only)])
    async def account(body: dict[str, Any]):
        """Hesapla çalışan beyinler (Claude Code / Codex): durum, giriş, kurulum."""
        from ..config import ProviderConfig
        from ..llm.cli_providers import (CLIProvider, account_status, open_install_window,
                                         open_login_window)
        from ..llm.router import build_provider
        name = str(body.get("name", ""))
        p = core.router.get(name)
        if p is None:  # devre dışıysa da durum/giriş yapılabilsin
            pc = next((x for x in core.cfg.llm.providers if x.name == name), None)
            if pc is None:
                pc = ProviderConfig(name=name, type="claude_cli" if name == "claude" else "codex_cli")
            p = build_provider(pc, "")
        if not isinstance(p, CLIProvider):
            raise HTTPException(400, "Bu sağlayıcı hesap tabanlı değil")
        action = body.get("action", "status")
        if action == "login":
            return open_login_window(p)
        if action == "install":
            return open_install_window(p)
        return await account_status(p)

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

    # ------------------------------------------------ ChatGPT Live (hesapla)
    @app.get("/api/live/gpt", dependencies=[Depends(auth)])
    async def gpt_account():
        """Kurulu mu, girişli mi, plan, ChatGPT sesi ve kalan kullanım (Ayarlar ekranı)."""
        return await core.gpt_live.account()

    @app.post("/api/live/gpt", dependencies=[Depends(auth)])
    async def gpt_action(request: Request, body: dict[str, Any]):
        from ..live.chatgpt_live import GptLiveError
        from ..llm.cli_providers import open_install_window
        action, local = body.get("action", "status"), is_trusted_local(request)
        gpt = core.gpt_live
        try:
            if action == "login":   # PC'de tarayıcı sayfası açılır; telefonda sayfa adresi + kısa kod gösterilir
                r = await gpt.login(device=not local or bool(body.get("device")))
                if local and r["url"] and not r["code"]:
                    import webbrowser
                    r["opened"] = await asyncio.to_thread(webbrowser.open, r["url"])
                return r
            if action == "voice":
                return await gpt.set_voice(str(body.get("voice", ""))[:80])
            if action == "install":
                if not local:
                    return {"error": "Kurulum bilgisayardan başlatılır.", "code": "local"}
                return open_install_window(gpt.provider())
        except GptLiveError as e:
            return {"error": str(e), "code": e.code}
        return await gpt.account()

    @app.post("/api/live/gpt/start", dependencies=[Depends(auth)])
    async def gpt_start(request: Request, body: dict[str, Any]):
        """Ses bağlantısı teklifi (WebRTC SDP) → OpenAI'nin yanıtı. where=host yalnız PC'nin kendi penceresi."""
        from ..live.chatgpt_live import GptLiveError
        host = body.get("where") == "host" and is_trusted_local(request)
        sid, sdp = str(body.get("sid") or "")[:60], str(body.get("sdp") or "")
        if not sid or "m=audio" not in sdp:
            raise HTTPException(400, "Ses bağlantısı bilgisi eksik")
        try:
            return await core.gpt_live.offer(
                sid, sdp, "host" if host else "device", tools=[t for t in body.get("tools") or [] if isinstance(t, dict)][:120],
                history=body.get("history") if isinstance(body.get("history"), list) else None,
                note=str(body.get("note") or ""), first=str(body.get("first") or "")[:2000],
                again=int(bool(body.get("again"))))
        except GptLiveError as e:
            return {"error": str(e), "code": e.code}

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
    # ------------------------------------------------- ses motorları (Cartesia, Fish Audio, Edge, Windows)
    @app.get("/api/voice/config", dependencies=[Depends(auth)])
    async def voice_config():
        """Hangi motorlar hazır, ne seçili (anahtarlar yer almaz). Telefon buna göre PC'nin sesini kullanır."""
        from ..voice.control import summary
        return summary(core.cfg)

    @app.get("/api/voice/voices", dependencies=[Depends(auth)])
    async def voice_list(engine: str = "", own: bool = False, q: str = "", lang: str = ""):
        """Ses listesi; own=true: yalnız kullanıcının hesabındaki (klonladığı) sesler."""
        from ..voice.engines import VoiceError
        eng = core.voice_engine(engine)
        if eng is None:
            raise HTTPException(400, "Bu motorun ses listesi yok")
        try:
            return {"voices": await eng.voices(own=own, q=q[:80], lang=lang[:8])}
        except VoiceError as e:
            raise HTTPException(502, str(e)) from e
        except Exception as e:
            log.info("ses listesi alınamadı (%s): %s", engine, e)
            raise HTTPException(502, f"Ses listesi alınamadı ({type(e).__name__})") from e

    @app.post("/api/voice/control", dependencies=[Depends(auth)])
    async def voice_control(body: dict[str, Any]):
        """PC'deki sesi değiştirir (telefon PC'nin sesiyle konuşuyorsa hız ve klon ses buradan ayarlanır)."""
        from ..tools.voice_tools import apply
        if body.get("action") not in ("status", "list", "use", "speed", "timbre"):
            raise HTTPException(400, "Bilinmeyen ses işi")
        arg = {k: str(body.get(k) or "")[:80] for k in ("engine", "voice", "speed", "where")}
        res = await apply(core.cfg, core.bus, core.media, core.agent, action=body["action"], prefer="host", **arg)
        return {"ok": res.ok, "text": res.text.removeprefix("HATA: ")}

    @app.post("/api/voice/synth", dependencies=[Depends(auth)])
    async def voice_synth(body: dict[str, Any]):
        """Metni PC'nin ses motoruyla söyler ve sesi akıtır (PCM16, 24 kHz, tek kanal). Telefon ve Jarvis
        penceresi böylece PC'deki anahtarla klon sesi kullanır; anahtar cihaza verilmez."""
        from ..voice.engines import ENGINES, VoiceError
        from ..voice.tts import speakable
        text = speakable(str(body.get("text") or ""))[:1500]
        if not text:
            raise HTTPException(400, "metin gerekli")
        name = str(body.get("engine") or core.cfg.voice.tts_engine)
        order = [name] if body.get("engine") or name not in ENGINES else [name, "edge"]
        order = [n for n in dict.fromkeys(order) if n in ENGINES] or ["edge"]
        why = ""
        for n in order:
            eng = core.voice_engine(n, str(body.get("voice") or "")[:80])
            stream = eng.stream(text)
            try:
                first = await stream.__anext__()
            except StopAsyncIteration:
                continue
            except Exception as e:
                why = str(e) if isinstance(e, VoiceError) else f"ses üretilemedi ({type(e).__name__})"
                log.info("ses üretilemedi (%s): %s", n, e)
                continue

            async def chunks(first=first, stream=stream):
                try:
                    yield first
                    async for pcm in stream:
                        yield pcm
                except Exception as e:   # yarıda koptu: duyulan kadarı kalır
                    log.info("ses akışı yarıda kaldı: %s", e)
                finally:
                    await stream.aclose()
            return StreamingResponse(chunks(), media_type="audio/pcm;rate=24000",
                                     headers={"X-Voice-Engine": n, "Cache-Control": "no-store"})
        raise HTTPException(502, why or "ses üretilemedi")

    @app.get("/api/screen.jpg", dependencies=[Depends(auth)])
    async def screen_jpg(w: int = 1280, q: int = 60):
        data = await asyncio.to_thread(core.screen_jpeg, w, q)
        return Response(content=data, media_type="image/jpeg",
                        headers={"Cache-Control": "no-store"})

    async def run_input(msg: dict):
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(core.input_exec, core.remote_input, msg)

    @app.post("/api/input", dependencies=[Depends(auth)])
    async def remote_input(body: InputIn):
        try:
            return {"ok": True, "result": await run_input(body.model_dump(exclude_none=True))}
        except Exception as e:
            return {"ok": False, "error": f"{type(e).__name__}: {e}"}

    # ----------------------------------------------------------------- oyun
    @app.get("/api/game", dependencies=[Depends(auth)])
    async def game_status():
        return core.game.status()

    @app.post("/api/game", dependencies=[Depends(auth)])
    async def game_action(body: dict[str, Any]):
        action = str(body.get("action", "status"))
        g = core.game
        if action == "start":
            msg = await g.start(str(body.get("goal", "")), window=str(body.get("window", "")),
                                minutes=float(body.get("minutes") or 0),
                                controls=str(body.get("controls", "")))
        elif action == "stop":
            msg = await g.stop("kullanıcı durdurdu")
        elif action in ("pause", "resume"):
            msg = g.pause(action == "pause", "arayüzden duraklatıldı")
        elif action == "hint":
            msg = g.hint(str(body.get("text", "")))
        else:
            msg = ""
        return {**g.status(), "message": msg}

    # ------------------------------------------------------------ web ajanı
    @app.get("/api/webagent", dependencies=[Depends(auth)])
    async def webagent_status():
        return core.web.status()

    @app.post("/api/webagent", dependencies=[Depends(auth)])
    async def webagent_action(body: dict[str, Any]):
        action = str(body.get("action", "status"))
        w = core.web
        if action == "start":
            msg = await w.start(str(body.get("goal", "")), url=str(body.get("url", "")))
        elif action == "stop":
            msg = await w.stop("kullanıcı durdurdu")
        elif action in ("pause", "resume"):
            msg = w.pause(action == "pause")
        elif action == "hint":
            msg = w.hint(str(body.get("text", "")))
        else:
            msg = ""
        return {**w.status(), "message": msg}

    @app.get("/api/stats", dependencies=[Depends(auth)])
    async def stats():
        return await asyncio.to_thread(system_stats, core)

    # ------------------------------------------- hatırlatmalar ve kendiliğinden sözler
    @app.get("/api/agenda", dependencies=[Depends(auth)])
    async def agenda():
        """PC penceresi: hatırlatmalar, kaçanlar ve karşılama/brifing için kullanıcının hitabı, mizah dozu, ev konumu"""
        a = core.cfg.agent
        return {**core.agenda.state(), "user": {"address": core.address(), "wit": a.wit, "home": a.home_location}}

    @app.post("/api/agenda", dependencies=[Depends(auth)])
    async def agenda_action(body: dict[str, Any]):
        """seen: kaçan hatırlatmalar kullanıcıya söylendi · sync: telefonda kurulan ve silinenler ortak listeye işlenir"""
        action = body.get("action")
        if action == "seen":
            core.agenda.take_missed()
        elif action == "sync":
            return core.agenda.sync(body.get("items"), body.get("gone"))
        else:
            raise HTTPException(400, "Bilinmeyen işlem")
        return core.agenda.state()

    @app.post("/api/say", dependencies=[Depends(auth)])
    async def say(body: dict[str, Any]):
        """Karşılama, brifing, uyarı: metni ekran gerçek verilerden kurar, Jarvis söyler (Canlı Mod açıksa orada)."""
        ok = await core.announce(str(body.get("text") or ""), str(body.get("key") or "")[:40], body.get("aloud") is not False)
        return {"ok": ok}

    # ------------------------------------------- Dal programları (dallı pencereler; pencerede ve telefonda çalışır)
    def dal_store():
        from ..tools import dal
        return dal.store(core.cfg.workspace_dir)

    @app.get("/api/dal", dependencies=[Depends(auth)])
    async def dal_items():
        return {"items": await asyncio.to_thread(dal_store().items)}

    @app.post("/api/dal", dependencies=[Depends(auth)])
    async def dal_action(body: dict[str, Any]):
        from ..tools import arduino, dal, dal_veri, maker
        s, act, k = dal_store(), body.get("action"), str(body.get("id") or "")
        if act == "dusun":            # “düşün” penceresi: araçsız, düz metin
            msgs = [{"role": "system", "text": str(body.get("system") or "")[:4000]}, {"role": "user", "text": str(body.get("text") or "")[:60000]}]
            return await maker._ask(core.router, {"messages": msgs, "timeout": 150, "tokens": 4096,
                                                  "tier": "smart" if len(msgs[1]["text"]) > 1800 else "fast"})
        if act == "hafiza":           # programların sakladığı değerler: en son yazılan kazanır, öteki pencereler ve telefon da duyar
            eski, degisen = await asyncio.to_thread(dal_veri.hafiza(s.root).birles, body.get("items"), bool(body.get("hepsi")))
            if degisen:
                await core.bus.emit("dal_hafiza", items=degisen)
            return {"items": eski}
        if act == "durum":
            return await dal_veri.DURUM.al(body.get("adlar"), core.registry.on_computer)
        if act == "kart":
            try:
                return await asyncio.to_thread(arduino.satirlar, str(body.get("port") or ""), int(body.get("hiz") or 9600), int(body.get("son") or 0))
            except Exception as e:
                return {"satir": [], "son": int(body.get("son") or 0), "hata": str(e)[:200]}
        if act == "getir":
            url, yontem = str(body.get("url") or "").strip()[:4000], "POST" if body.get("yontem") == "POST" else "GET"
            if yontem == "POST" and not s.may_send(k, dal_veri.sunucu(url)):      # her program + adres için bir kez sorulur
                it = await asyncio.to_thread(s.get, k) if k else None
                govde = body.get("govde")
                ayrinti = (govde if isinstance(govde, str) else json.dumps(govde, ensure_ascii=False))[:600]
                if not await core.bus.request_confirm(f"“{dal.title(it['kod'], k) if it else 'Dal'}” programı {dal_veri.sunucu(url)} adresine bilgi yollayacak. İzin veriyor musunuz?", ayrinti, 120):
                    return {"ok": False, "durum": 0, "metin": "", "hata": "onaylanmadı"}
                await asyncio.to_thread(s.allow_send, k, dal_veri.sunucu(url))
            return await asyncio.to_thread(dal_veri.getir, url, yontem, body.get("govde"), core.cfg.server.port)
        if act == "al":
            return {"ok": s.claim(k, str(body.get("tetik") or ""), int(body.get("an") or 0), int(body.get("bosluk") or 0))}
        if act == "izin":             # kullanıcı yokken güç işlemi / komut çalıştıracak dal: bir kez, kurulurken sorulur
            it = await asyncio.to_thread(s.get, k)
            what = dal.risky(it["kod"]) if it else ""
            name = dal.title(it["kod"], k) if it else k
            ok = bool(what) and await core.bus.request_confirm(f"“{name}” dalı siz başında değilken de {what}. İzin veriyor musunuz?", "", 120)
            if ok:
                await asyncio.to_thread(s.approve, k)
            return {"ok": ok}
        if act == "esitle":
            items, changed = await asyncio.to_thread(s.sync, body.get("items"))
            if changed:
                await core.bus.emit("dal_changed")
            return {"items": items}
        if act not in ("yaz", "sil"):
            raise HTTPException(400, "action: yaz, sil, al, izin, esitle, dusun, hafiza, durum, kart, getir")
        try:
            changed = await asyncio.to_thread(s.save, body.get("item") or {}) if act == "yaz" else await asyncio.to_thread(s.delete, k)
        except (ValueError, TypeError) as e:
            raise HTTPException(400, str(e))
        if changed:
            await core.bus.emit("dal_changed")
        return {"ok": True}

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
    async def tool_call(body: ToolCallIn, request: Request):
        from ..agent.core import ToolContext
        from ..agent.jobs import is_slow, title_of
        from ..tools.registry import ToolResult
        if body.name not in {t.name for t in core.live.tool_specs(remote=True)}:
            raise HTTPException(404, f"'{body.name}' uzaktan kullanılamaz")

        async def work() -> ToolResult:
            if body.name == "delegate_task":
                return ToolResult(text=await core.agent.run_task(str(body.args.get("task", "")), source="ios"))
            ctx = ToolContext(core.cfg, core.bus, core.agent, session="remote-live", source="ios",
                              loop=asyncio.get_running_loop(), state=remote_state)
            if body.dal and is_trusted_local(request) and await asyncio.to_thread(dal_store().approved, body.dal, body.name, body.args):
                async def given(*_a, **_k) -> bool:
                    return True
                ctx.confirm = given
            return await core.registry.call(body.name, body.args, ctx)
        tool = core.registry.tools.get(body.name)
        slow = is_slow(body.name, tool.category if tool else "")
        res, job = await core.jobs.run(title_of(body.name, body.args), work(), name=body.name, slow=slow,
                                       wait=None if body.background else 3600.0, late=late_to_phone)
        return {"ok": res.ok, "text": res.text, "job": job.id if job.background else 0,
                "images": [{"data": base64.b64encode(i.data).decode(), "mime": i.mime}
                           for i in res.images[-1:]]}

    async def late_to_phone(job):
        """Telefondan verilen iş bitti: konuşma orada sürüyorsa telefonda, sürmüyorsa sohbette söylenir."""
        from ..agent.jobs import finished_text
        taken = False
        if core.media.ready("remote"):
            imgs = [{"data": base64.b64encode(i.data).decode(), "mime": i.mime}
                    for i in (job.result.images if job.result else [])[-1:]]
            try:
                r = await core.media.request("job_result", 20, prefer="remote", job=job.id, title=job.title,
                                             state=job.state, text=finished_text(job), images=imgs)
                taken = isinstance(r, dict) and bool(r.get("ok"))
            except RuntimeError:
                pass
        if not taken:
            await core.job_done(job)

    # ------------------------------------------------------------ projeler
    def private(path: str) -> bool:
        """Dosya "gizli" işaretli bir projede mi? (tools/proje_kayit.py) Böyle projeler yalnız bu bilgisayarda görünür."""
        from ..tools import proje_kayit
        root, p = core.cfg.workspace_dir.resolve(), (core.cfg.workspace_dir / path).resolve()
        return any(proje_kayit.gizli(d) for d in (p, *p.parents) if root in d.parents)

    @app.get("/api/projects", dependencies=[Depends(auth)])
    async def projects(request: Request):
        return await asyncio.to_thread(list_projects, core.cfg.workspace_dir, is_trusted_local(request))

    @app.get("/api/projects/ortak", dependencies=[Depends(auth)])
    async def shared_projects():
        """Telefonda da durması istenen projeler, metin dosyalarıyla"""
        from ..tools import proje_kayit
        return {"items": await asyncio.to_thread(proje_kayit.ortaklar, core.cfg.workspace_dir)}

    @app.post("/api/projects/kayit", dependencies=[Depends(auth)])
    async def project_record(body: dict[str, Any], request: Request):
        """Konuşarak yürütülen projenin dosyası: aç, oku, yaz, render sürümü, üretim çıktıları (js/akis.js)"""
        from ..tools import proje_kayit
        if not is_trusted_local(request) and any(private(str(body.get(k))) for k in ("yol", "temel") if body.get(k)):
            raise HTTPException(404, "Proje yok")
        try:
            return await asyncio.to_thread(proje_kayit.yap, core.cfg.workspace_dir, body)
        except ValueError as e:
            raise HTTPException(400, str(e))
        except OSError as e:
            raise HTTPException(500, f"Dosya yazılamadı: {e.strerror or e}")

    @app.get("/api/projects/file", dependencies=[Depends(auth)])
    async def project_file(path: str, request: Request):
        root = core.cfg.workspace_dir.resolve()
        target = (root / path).resolve()
        if root not in target.parents or not target.is_file() or (not is_trusted_local(request) and private(path)):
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
        ws_local = is_trusted_local(websocket)
        await websocket.accept()
        send_lock = asyncio.Lock()
        screen_task: Optional[asyncio.Task] = None
        held_keys: set[str] = set()      # bu bağlantının basılı tuttukları (kopunca bırakılır)
        held_buttons: set[str] = set()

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

        core.upgrader.clients += 1
        core.media.clients += 1
        core.media.local += int(ws_local)
        try:
            await send({"type": "hello", **core.state(),
                        "history": core.memory.history_rows("default", 100)})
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
                    # Jarvis konuşurken "durdur" yalnız sözü keser; susarken basılırsa arka plan işleri de durur
                    core.agent.cancel(side=not core.talking())
                    if core.voice:
                        core.voice.tts.stop()
                    core.live.hush()
                elif kind == "confirm":
                    core.bus.resolve_confirm(msg.get("id"), bool(msg.get("approved")), local=ws_local)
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
                    act = msg.get("action")
                    if act == "key_down":
                        held_keys.add(str(msg.get("keys", "")))
                    elif act == "key_up":
                        held_keys.discard(str(msg.get("keys", "")))
                    elif act == "button":
                        (held_buttons.add if msg.get("down") else held_buttons.discard)(
                            str(msg.get("button") or "left"))
                    elif act == "release_all":
                        held_keys.clear()
                        held_buttons.clear()
                    fut = asyncio.get_running_loop().run_in_executor(
                        core.input_exec, core.remote_input, msg)
                    if act in ("key_down", "key_up", "mouse_rel", "button"):
                        # Hızlı oyun girdileri: yanıt beklenmez (sıra tek iş parçacığında korunur)
                        fut.add_done_callback(lambda f: f.exception())
                    else:
                        try:
                            res = await fut
                        except Exception as e:
                            res = f"HATA: {e}"
                        await send({"type": "input_result", "action": act, "result": res})
                elif kind == "ptt" and core.voice:
                    core.voice.push_to_talk()
                elif kind in ("live_start", "live_stop", "live_toggle"):
                    action = kind.removeprefix("live_")
                    await (core.live.start() if action == "start" else core.live.stop()
                           if action == "stop" else core.live.toggle())
                elif kind == "gpt_live":     # ChatGPT Live: sesi taşıyan pencere/telefon
                    await core.gpt_live.client(msg)
                elif kind == "live_text":
                    await core.live.send_text(str(msg.get("text", "")), str(msg.get("note", ""))[:400])
                elif kind == "live_frame":
                    # arayüzün web kamerası → Canlı Mod (Jarvis kullanıcıyı görür)
                    try:
                        jpeg = base64.b64decode(str(msg.get("data", "")), validate=False)
                    except Exception:
                        jpeg = b""
                    if jpeg[:2] == b"\xff\xd8" and len(jpeg) < 2_000_000:
                        await core.live.camera_frame(jpeg, bool(msg.get("comment")),
                                                     force=bool(msg.get("force")))
                elif kind == "media_result":
                    core.media.resolve(str(msg.get("id", "")), msg)
                elif kind == "os_state":
                    # ekranda ne var (sahnedeki proje, açık paneller): "bunu parçala" sözü anlaşılsın
                    core.agent.screens.update("host" if ws_local else "remote", msg.get("state"),
                                              by=websocket)
                elif kind == "upgrade_test_result":
                    core.upgrader.submit_results(str(msg.get("id", "")), msg.get("results") or [])
                elif kind == "ping":
                    await send({"type": "pong", "ts": time.time()})
        except WebSocketDisconnect:
            pass
        except Exception as e:
            log.debug("ws hatası: %s", e)
        finally:
            core.upgrader.clients -= 1
            core.media.clients -= 1
            core.media.local -= int(ws_local)
            core.agent.screens.drop(websocket)
            unsubscribe()
            if screen_task:
                screen_task.cancel()
            if held_keys or held_buttons:
                # Bağlantı koptu: telefonda basılı kalan tuşlar PC'de takılı kalmasın
                asyncio.get_running_loop().run_in_executor(
                    core.input_exec, core.remote_input,
                    {"type": "release", "keys": list(held_keys), "buttons": list(held_buttons)})

    # Arayüz (PWA ile aynı dosyalar) kökten sunulur — en sonda, API yollarını gölgelemesin.
    if STATIC.exists():
        app.mount("/", NoCacheStatic(directory=str(STATIC), html=True), name="ui")
    return app


# Windows kayıt defteri .js'i bazen text/plain gösterir; o zaman modüller yüklenmez.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("application/manifest+json", ".webmanifest")


class NoCacheStatic(StaticFiles):
    """Güncellemeden sonra eski arayüz dosyaları önbellekte kalmasın."""

    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "no-cache"
        return resp


def system_stats(core) -> dict:
    import psutil
    from ..tools.computer import win32
    from ..tools.system import islemci_yuku
    idle = win32.idle_seconds()
    vm = psutil.virtual_memory()
    try:
        disk = psutil.disk_usage(str(core.cfg.workspace_dir.anchor or "/")).percent
    except Exception:
        disk = None
    bat = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    return {
        "cpu": islemci_yuku(), "ram": vm.percent,
        "ram_total_gb": round(vm.total / 2**30, 1), "disk": disk,
        "battery": None if bat is None else {"percent": round(bat.percent),
                                             "plugged": bool(bat.power_plugged)},
        "uptime": int(time.time() - core.started), "host": socket.gethostname(),
        "idle_s": None if idle is None else round(idle), "live": core.live.status(), "busy": core.agent.busy,
    }


def list_projects(workspace: Path, local: bool = True) -> list[dict]:
    """Çalışma klasöründeki projeler (arduino/<ad>/ ve diğer üst klasörler). local: False ise "gizli" projeler listelenmez."""
    from ..tools import proje_kayit
    out: list[dict] = []
    if not workspace.exists():
        return out
    dirs: list[tuple[Path, str]] = []
    grouped = {"arduino": "arduino", "pi": "pi", "3d": "3d"}  # bu klasörlerin her alt klasörü bir proje
    for top, kind in grouped.items():
        if (workspace / top).is_dir():
            dirs += [(d, kind) for d in (workspace / top).iterdir() if d.is_dir() and not d.name.startswith(".")]
    dirs += [(d, "klasör") for d in workspace.iterdir()   # dallar/ proje değil, kayıtlı programlar (tools/dal.py)
             if d.is_dir() and d.name not in (*grouped, "dallar") and not d.name.startswith(".")]
    for d, kind in sorted(dirs, key=lambda x: -x[0].stat().st_mtime)[:60]:
        if not local and proje_kayit.gizli(d):
            continue
        meta: dict = {}
        pj = d / "project.json"
        if pj.is_file():
            try:
                meta = json.loads(pj.read_text(encoding="utf-8"))
            except Exception:
                meta = {}
        files = []
        for f in sorted(d.rglob("*")):
            if any(p.startswith(".") or p in ("build", "__pycache__", "node_modules", "uretim")
                   for p in f.relative_to(d).parts):
                continue
            try:
                st = f.stat()
            except OSError:   # bu sırada silinmiş dosya
                continue
            if f.is_file() and st.st_size < 2_000_000:
                files.append({"name": f.relative_to(d).as_posix(), "path": f.relative_to(workspace).as_posix(),
                              "size": st.st_size, "mtime": int(st.st_mtime)})
            if len(files) >= 80:
                break
        out.append({
            "name": meta.get("name") or d.name, "board": meta.get("board", ""), "kind": kind,
            "description": meta.get("description", ""), "fire": bool(meta.get("effect")),
            **({"bos": True} if meta.get("bos") and not meta.get("components") else {}), **({"gizli": True} if proje_kayit.gizli(d) else {}),
            "path": d.relative_to(workspace).as_posix(),
            "mtime": max((f["mtime"] for f in files), default=int(d.stat().st_mtime)),
            "files": files,
        })
    return out
