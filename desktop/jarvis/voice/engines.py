"""Ses motorları: metni 24 kHz PCM16 sese çevirir ve parça parça (akış) verir.

- edge      Microsoft'un ücretsiz neural sesleri (anahtar istemez)
- sapi      Windows'un kendi sesleri (internetsiz)
- cartesia  Cartesia Sonic: çok hızlı; hesaptaki KLON sesler kullanılabilir (API anahtarı)
- fish      Fish Audio: hesaptaki kendi sesler + topluluk sesleri (API anahtarı)

Hepsinin arayüzü aynıdır: `stream(text)` ses parçaları verir, `voices(...)` ses listesini döndürür.
Cartesia ayrıca `turn(feed)` ile yazıyı akarken seslendirir (Canlı Mod'da en az gecikme).
Telefon tarafı: js/voices.js (aynı istekler, aynı alanlar)."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import sys
import uuid
from contextlib import aclosing
from typing import Any, AsyncIterator, Callable, Optional

log = logging.getLogger("jarvis.voice.engines")

SR = 24000
ENGINES = ("edge", "sapi", "cartesia", "fish")
LABELS = {"edge": "Microsoft (Edge)", "sapi": "Windows sesi", "cartesia": "Cartesia", "fish": "Fish Audio",
          "none": "Sessiz", "model": "Modelin kendi sesi"}

CARTESIA_URL = "https://api.cartesia.ai"
CARTESIA_WS = "wss://api.cartesia.ai"
CARTESIA_VERSION = "2026-08-14"
CARTESIA_MODELS = ("sonic-3.6", "sonic-3.5", "sonic-latest")
CARTESIA_CONNECT_S = 6.0
FISH_URL = "https://api.fish.audio"
FISH_MODELS = ("s3-pro", "s2.1-pro", "s2-pro", "s1")

# Kullanıcı Türkçe konuşurken Jarvis'in İngilizce bir cümlesi (ya da tersi) doğru dilde okunsun
_TR = re.compile(r"[çğışöüÇĞİŞÖÜ]")
_EN_WORDS = {"the", "is", "are", "you", "your", "and", "of", "to", "in", "sir", "i", "it", "that", "this", "for",
             "with", "have", "has", "was", "on", "be", "at", "all", "will", "not", "we", "my", "a", "an"}


class VoiceError(Exception):
    """Kullanıcıya gösterilebilir seslendirme hatası. auth=True: anahtar/kredi sorunu (yeniden denemek boş)."""

    def __init__(self, msg: str, auth: bool = False):
        super().__init__(msg)
        self.auth = auth


def guess_lang(text: str, default: str = "tr") -> str:
    """Metnin dili: "tr" ya da "en" (emin değilse varsayılan)."""
    if _TR.search(text):
        return "tr"
    words = re.findall(r"[a-z']+", text.lower())
    if len(words) >= 3 and sum(w in _EN_WORDS for w in words) / len(words) >= 0.28:
        return "en"
    return default if default in ("tr", "en", "de", "fr", "es", "it") else "tr"


def _http_reason(engine: str, status: int, body: str) -> VoiceError:
    name = LABELS[engine]
    short = re.sub(r"\s+", " ", body or "")[:180]
    if status in (401, 403):
        return VoiceError(f"{name} API anahtarı kabul edilmedi", auth=True)
    if status == 402:
        return VoiceError(f"{name} hesabında kredi kalmamış", auth=True)
    if status == 429:
        return VoiceError(f"{name} şu an çok yoğun ya da sınırınız doldu")
    if status == 404:
        return VoiceError(f"{name}: seçilen ses ya da model bulunamadı", auth=True)
    return VoiceError(f"{name} hata verdi (HTTP {status}) {short}".strip())


class Engine:
    name = ""

    async def stream(self, text: str) -> AsyncIterator[bytes]:   # pragma: no cover - arayüz
        raise NotImplementedError
        yield b""

    async def voices(self, own: bool = False, q: str = "", lang: str = "", limit: int = 100) -> list[dict]:
        return []

    async def warm(self):
        """Bağlantıyı önceden aç (ilk söz gecikmesin). Anahtar geçersizse VoiceError."""

    async def aclose(self):
        pass

    async def pcm(self, text: str) -> bytes:
        out = bytearray()
        async with aclosing(self.stream(text)) as chunks:
            async for chunk in chunks:
                out += chunk
        return bytes(out)


# ------------------------------------------------------------------ Edge
class EdgeEngine(Engine):
    name = "edge"

    def __init__(self, voice: str = "tr-TR-AhmetNeural", rate: str = "+10%"):
        self.voice, self.rate = voice or "tr-TR-AhmetNeural", rate or "+0%"

    async def stream(self, text: str) -> AsyncIterator[bytes]:
        import edge_tts  # type: ignore
        import miniaudio  # type: ignore
        com = edge_tts.Communicate(text, self.voice, rate=self.rate)
        data = bytearray()
        async for chunk in com.stream():
            if chunk.get("type") == "audio":
                data += chunk["data"]
        if not data:
            raise VoiceError("Microsoft sesi boş yanıt verdi")
        dec = miniaudio.decode(bytes(data), output_format=miniaudio.SampleFormat.SIGNED16,
                               nchannels=1, sample_rate=SR)
        pcm = dec.samples.tobytes() if hasattr(dec.samples, "tobytes") else bytes(dec.samples)
        for i in range(0, len(pcm), SR // 2):
            yield pcm[i:i + SR // 2]

    async def voices(self, own=False, q="", lang="", limit=100):
        import edge_tts  # type: ignore
        rows = await edge_tts.list_voices()
        out = []
        for v in rows:
            loc = str(v.get("Locale") or "")
            if lang and not loc.lower().startswith(lang.lower()):
                continue
            out.append(voice_item("edge", v.get("ShortName", ""), re.sub(r"Neural$|Multilingual", "", str(
                v.get("ShortName", "")).split("-")[-1]), loc, str(v.get("Gender") or "").lower(),
                desc=str(v.get("FriendlyName") or "")))
        return _filter(out, q)[:limit]


# ------------------------------------------------------------------ Windows
class SapiEngine(Engine):
    """Windows sesleri: SAPI belleğe 24 kHz PCM16 yazar, ses Jarvis'in çalarından çıkar (yankı kapısı tanır)."""
    name = "sapi"

    def __init__(self, voice: str = "", rate: str = "+0%"):
        self.voice = voice or ""
        m = re.search(r"-?\d+", rate or "")
        self.rate = max(-10, min(10, round(int(m.group()) / 10))) if m else 0

    async def stream(self, text: str) -> AsyncIterator[bytes]:
        pcm = await asyncio.to_thread(self._speak, text)
        if not pcm:
            raise VoiceError("Windows sesi boş yanıt verdi")
        yield pcm

    def _tokens(self, sp) -> list:
        toks = sp.GetVoices()
        return [toks.Item(i) for i in range(toks.Count)]

    def _speak(self, text: str) -> bytes:
        if sys.platform != "win32":
            raise VoiceError("Windows sesleri yalnızca Windows'ta çalışır")
        import comtypes  # type: ignore
        import comtypes.client  # type: ignore
        comtypes.CoInitialize()
        try:
            sp = comtypes.client.CreateObject("SAPI.SpVoice")
            mem = comtypes.client.CreateObject("SAPI.SpMemoryStream")
            mem.Format.Type = 26   # SAFT24kHz16BitMono
            pick = None
            for t in self._tokens(sp):
                desc = t.GetDescription()
                if self.voice and self.voice.lower() in (t.Id + " " + desc).lower():
                    pick = t
                    break
                if pick is None and re.search(r"turk|türk|tr-tr", desc, re.I):
                    pick = t
            if pick is not None:
                sp.Voice = pick
            sp.AudioOutputStream = mem
            sp.Rate = self.rate
            sp.Speak(text)
            return bytes(bytearray(mem.GetData()))
        finally:
            comtypes.CoUninitialize()

    async def voices(self, own=False, q="", lang="", limit=100):
        def read():
            if sys.platform != "win32":
                return []
            import comtypes  # type: ignore
            import comtypes.client  # type: ignore
            comtypes.CoInitialize()
            try:
                sp = comtypes.client.CreateObject("SAPI.SpVoice")
                return [voice_item("sapi", t.GetDescription(), t.GetDescription(), "", "") for t in self._tokens(sp)]
            finally:
                comtypes.CoUninitialize()
        try:
            return _filter(await asyncio.to_thread(read), q)[:limit]
        except Exception as e:
            log.info("Windows sesleri okunamadı: %s", e)
            return []


# ------------------------------------------------------------------ Cartesia
class CartesiaEngine(Engine):
    name = "cartesia"

    def __init__(self, key: str, voice: str, model: str = "sonic-3.6", speed: float = 1.0, emotion: str = "",
                 lang: str = "tr", volume: float = 1.0):
        self.key, self.voice, self.model = key, voice, model or CARTESIA_MODELS[0]
        self.speed = max(0.6, min(1.5, float(speed or 1.0)))
        self.volume = max(0.5, min(2.0, float(volume or 1.0)))
        self.emotion, self.lang = emotion, lang or "tr"
        self._ws = None
        self._reader: Optional[asyncio.Task] = None
        self._ctx: dict[str, Callable[[dict], None]] = {}
        self._open = asyncio.Lock()

    def _headers(self) -> dict:
        return {"X-API-Key": self.key, "Cartesia-Version": CARTESIA_VERSION}

    def request(self, text: str, lang: str = "") -> dict:
        gen: dict[str, Any] = {}
        if abs(self.speed - 1) > 0.01:
            gen["speed"] = round(self.speed, 2)
        if abs(self.volume - 1) > 0.01:
            gen["volume"] = round(self.volume, 2)
        if self.emotion:
            gen["emotion"] = self.emotion
        out: dict[str, Any] = {
            "model_id": self.model, "transcript": text, "voice": {"id": self.voice},
            "language": lang or guess_lang(text, self.lang),
            "output_format": {"container": "raw", "encoding": "pcm_s16le", "sample_rate": SR}}
        if gen:
            out["generation_config"] = gen
        return out

    def _need(self):
        if not self.key:
            raise VoiceError("Cartesia API anahtarı girilmemiş (Ayarlar → Ses)", auth=True)
        if not self.voice:
            raise VoiceError("Cartesia için bir ses seçilmemiş (Ayarlar → Ses → Sesleri göster)", auth=True)

    # ---- tek WebSocket üstünde çok bağlam
    async def _connect(self):
        import websockets  # type: ignore
        self._need()
        async with self._open:
            if self._ws is not None:
                return self._ws
            url = f"{CARTESIA_WS}/tts/websocket?cartesia_version={CARTESIA_VERSION}"
            kw: dict[str, Any] = dict(max_size=None, open_timeout=CARTESIA_CONNECT_S, close_timeout=2, ping_interval=20)
            try:
                try:
                    ws = await websockets.connect(url, additional_headers=self._headers(), **kw)
                except TypeError:   # eski websockets sürümü
                    ws = await websockets.connect(url, extra_headers=self._headers(), **kw)
            except Exception as e:
                status = getattr(getattr(e, "response", None), "status_code", None) or getattr(e, "status_code", None)
                if status:
                    raise _http_reason("cartesia", int(status), "") from None
                raise VoiceError(f"Cartesia'ya bağlanılamadı ({type(e).__name__})") from None
            self._ws = ws
            self._reader = asyncio.create_task(self._read(ws), name="cartesia-ws")
            return ws

    async def _read(self, ws):
        try:
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (TypeError, ValueError):
                    continue
                cb = self._ctx.get(str(msg.get("context_id") or ""))
                if cb:
                    cb(msg)
        except Exception as e:
            log.debug("Cartesia bağlantısı koptu: %s", e)
        finally:
            if self._ws is ws:
                self._ws = None
            for cb in list(self._ctx.values()):
                cb({"type": "closed"})

    async def warm(self):
        await self._connect()

    async def _send(self, obj: dict):
        for attempt in range(2):
            ws = self._ws or await self._connect()
            try:
                await ws.send(json.dumps(obj))
                return
            except VoiceError:
                raise
            except Exception:       # boşta kapanmış bağlantı: bir kez yeniden bağlan
                if self._ws is ws:
                    self._ws = None
                if attempt:
                    raise VoiceError("Cartesia bağlantısı koptu") from None

    @staticmethod
    def _error(msg: dict) -> VoiceError:
        text = str(msg.get("message") or msg.get("error") or msg.get("title") or "bilinmeyen hata")
        code = int(msg.get("status_code") or 0)
        return _http_reason("cartesia", code, text) if code in (401, 402, 403, 404, 429) else \
            VoiceError("Cartesia: " + text[:200])

    async def stream(self, text: str) -> AsyncIterator[bytes]:
        q: asyncio.Queue = asyncio.Queue()
        cid = uuid.uuid4().hex
        self._need()
        await self._connect()
        self._ctx[cid] = q.put_nowait
        done = False
        try:
            await self._send({**self.request(text), "context_id": cid, "continue": False})
            while True:
                msg = await asyncio.wait_for(q.get(), 20)
                kind = msg.get("type")
                if kind == "chunk" and msg.get("data"):
                    yield base64.b64decode(msg["data"])
                elif kind == "done" or (kind == "chunk" and msg.get("done")):
                    done = True
                    return
                elif kind == "error":
                    done = True
                    raise self._error(msg)
                elif kind == "closed":
                    done = True
                    raise VoiceError("Cartesia bağlantısı koptu")
        except asyncio.TimeoutError:
            raise VoiceError("Cartesia yanıt vermedi") from None
        finally:
            self._ctx.pop(cid, None)
            if not done and self._ws is not None:   # araya girildi: kalanını üretmesin (kredi harcamasın)
                try:
                    await self._ws.send(json.dumps({"context_id": cid, "cancel": True}))
                except Exception:
                    pass

    def turn(self, feed: Callable[[bytes], None], fail: Callable[[Exception], None],
             done: Callable[[], None] = lambda: None) -> "CartesiaTurn":
        return CartesiaTurn(self, feed, fail, done)

    async def voices(self, own=False, q="", lang="", limit=100):
        if not self.key:
            raise VoiceError("Önce Cartesia API anahtarını girin", auth=True)
        params: list[tuple[str, str]] = [("limit", str(max(1, min(100, limit)))), ("expand[]", "preview_file_url")]
        if own:
            params.append(("is_owner", "true"))
        if q:
            params.append(("q", q))
        out, cursor = [], ""
        import httpx
        async with httpx.AsyncClient(timeout=15) as cl:
            for _ in range(3 if own else 1):   # kendi sesleri: bütün sayfalar (en çok 300)
                r = await cl.get(CARTESIA_URL + "/voices", headers=self._headers(),
                                 params=params + ([("starting_after", cursor)] if cursor else []))
                if r.status_code >= 400:
                    raise _http_reason("cartesia", r.status_code, r.text)
                data = r.json()
                rows = data.get("data") if isinstance(data, dict) else data
                out += [cartesia_voice(v) for v in rows or [] if isinstance(v, dict) and v.get("id")]
                if not (isinstance(data, dict) and data.get("has_more") and rows):
                    break
                cursor = str(rows[-1]["id"])
        if lang and not own:
            out = [v for v in out if not v["lang"] or v["lang"].lower().startswith(lang.lower())]
        return out

    async def aclose(self):
        ws, self._ws = self._ws, None
        if self._reader:
            self._reader.cancel()
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass


def cartesia_voice(v: dict) -> dict:
    own = bool(v.get("is_owner"))
    desc = str(v.get("tagline") or v.get("description") or "")
    return voice_item("cartesia", v["id"], str(v.get("name") or v["id"]), str(v.get("language") or ""),
                      str(v.get("gender") or "").replace("feminine", "female").replace("masculine", "male"),
                      own=own, desc=desc, preview=str(v.get("preview_file_url") or ""))


class CartesiaTurn:
    """Bir yanıtı akan yazıdan seslendirir: aynı bağlama parça parça yazı gider, ses sırayla gelir.

    feed(pcm): ses parçası · fail(hata) · done(): bağlam bitti (ses tamam, hata ya da iptal)."""
    WAIT_S = 15.0     # yazı gönderildikten sonra bu kadar süre hiçbir şey gelmezse bağlam bitmiş sayılır

    def __init__(self, engine: CartesiaEngine, feed, fail, done):
        self.e, self.feed, self.fail, self.done = engine, feed, fail, done
        self.cid = uuid.uuid4().hex
        self.lang = ""
        self.closed = self.ended = False
        self._sent = False
        self._chain: Optional[asyncio.Task] = None
        self._timer: Optional[asyncio.TimerHandle] = None

    def _on(self, msg: dict):
        kind = msg.get("type")
        if self.closed:
            return
        self._watch()
        if kind == "chunk" and msg.get("data"):
            self.feed(base64.b64decode(msg["data"]))
        if kind == "done" or (kind == "chunk" and msg.get("done")):
            self._finish()
        elif kind == "error":
            self._finish(self.e._error(msg))
        elif kind == "closed":
            self._finish(VoiceError("Cartesia bağlantısı koptu"))

    def _watch(self):
        if self._timer:
            self._timer.cancel()
        self._timer = asyncio.get_running_loop().call_later(self.WAIT_S, self._silent)

    def _silent(self):
        if not self.closed and self.ended:
            self._finish()

    def _finish(self, error: Optional[Exception] = None):
        if self.closed:
            return
        self.closed = True
        if self._timer:
            self._timer.cancel()
        self.e._ctx.pop(self.cid, None)
        if error is not None:
            self.fail(error)
        self.done()

    def _queue(self, step: Callable[[], Any]):
        prev = self._chain

        async def run():
            if prev is not None:
                await asyncio.gather(prev, return_exceptions=True)
            if self.closed:
                return
            try:
                await step()
            except Exception as e:
                self._finish(e if isinstance(e, VoiceError) else VoiceError(f"Cartesia: {type(e).__name__}"))
        self._chain = asyncio.create_task(run())

    def say(self, text: str):
        """Bir parça yazı (cümle ya da yan cümle)."""
        if self.closed or self.ended or not text.strip():
            return
        self.lang = self.lang or guess_lang(text, self.e.lang)

        async def go():
            await self.e._connect()
            self.e._ctx[self.cid] = self._on
            self._sent = True
            self._watch()
            await self.e._send({**self.e.request(text.strip() + " ", self.lang), "context_id": self.cid,
                                "continue": True, "max_buffer_delay_ms": 0})
        self._queue(go)

    def end(self):
        if self.ended or self.closed:
            return
        self.ended = True

        async def go():
            if not self._sent:
                self._finish()
                return
            self._watch()
            await self.e._send({**self.e.request("", self.lang), "context_id": self.cid, "continue": False})
        self._queue(go)

    def cancel(self):
        if self.closed:
            return
        sent = self._sent
        self._finish()
        if sent and self.e._ws is not None:
            async def go():
                try:
                    await self.e._send({"context_id": self.cid, "cancel": True})
                except Exception:
                    pass
            asyncio.create_task(go())


# ------------------------------------------------------------------ Fish Audio
class FishEngine(Engine):
    name = "fish"

    def __init__(self, key: str, voice: str, model: str = "s3-pro", speed: float = 1.0, latency: str = "balanced",
                 lang: str = "tr"):
        self.key, self.voice, self.model = key, voice, model or FISH_MODELS[0]
        self.speed = max(0.5, min(2.0, float(speed or 1.0)))
        self.latency = latency if latency in ("normal", "balanced", "low") else "balanced"
        self.lang = lang or "tr"
        self._cl = None
        self._plain = False   # sunucu ek alanları kabul etmedi: sade istek

    def request(self, text: str) -> dict:
        out: dict[str, Any] = {"text": text, "format": "pcm", "sample_rate": SR, "latency": self.latency,
                               "normalize": True}
        if self.voice:
            out["reference_id"] = self.voice
        if self._plain:
            return out
        out["chunk_length"] = 200
        out["language"] = guess_lang(text, self.lang)
        if abs(self.speed - 1) > 0.01:
            out["prosody"] = {"speed": round(self.speed, 2)}
        return out

    def _client(self):
        import httpx
        if self._cl is None:
            self._cl = httpx.AsyncClient(timeout=httpx.Timeout(30, connect=8))
        return self._cl

    async def stream(self, text: str) -> AsyncIterator[bytes]:
        import httpx
        if not self.key:
            raise VoiceError("Fish Audio API anahtarı girilmemiş (Ayarlar → Ses)", auth=True)
        for attempt in range(2):
            odd = b""
            try:
                async with self._client().stream(
                        "POST", FISH_URL + "/v1/tts", json=self.request(text),
                        headers={"Authorization": f"Bearer {self.key}", "model": self.model}) as r:
                    if r.status_code >= 400:
                        body = (await r.aread()).decode("utf-8", "replace")
                        if r.status_code in (400, 422) and not self._plain and attempt == 0:
                            self._plain = True
                            continue
                        raise _http_reason("fish", r.status_code, body)
                    async for chunk in r.aiter_bytes():
                        chunk = odd + chunk
                        cut = len(chunk) - len(chunk) % 2
                        odd = chunk[cut:]
                        if cut:
                            yield chunk[:cut]
                    return
            except httpx.HTTPError as e:
                raise VoiceError(f"Fish Audio'ya bağlanılamadı ({type(e).__name__})") from None

    async def voices(self, own=False, q="", lang="", limit=100):
        import httpx
        if not self.key:
            raise VoiceError("Önce Fish Audio API anahtarını girin", auth=True)
        params: dict[str, Any] = {"page_size": max(1, min(100, limit)), "page_number": 1,
                                  "sort_by": "created_at" if own else "task_count"}
        if own:
            params["self"] = "true"
        if q:
            params["title"] = q
        if lang and not own:
            params["language"] = lang
        out: list[dict] = []
        async with httpx.AsyncClient(timeout=15) as cl:
            for page in range(1, (4 if own else 2)):
                params["page_number"] = page
                r = await cl.get(FISH_URL + "/model", params=params,
                                 headers={"Authorization": f"Bearer {self.key}"})
                if r.status_code >= 400:
                    raise _http_reason("fish", r.status_code, r.text)
                data = r.json()
                rows = data.get("items") or []
                out += [fish_voice(v, own) for v in rows if isinstance(v, dict) and (v.get("_id") or v.get("id"))]
                if not data.get("has_more") or not rows:
                    break
        return out

    async def aclose(self):
        cl, self._cl = self._cl, None
        if cl is not None:
            await cl.aclose()


def fish_voice(v: dict, own: bool = False) -> dict:
    tags = [str(t).lower() for t in v.get("tags") or []]
    gender = "male" if "male" in tags else "female" if "female" in tags else ""
    preview = next((str(s.get("audio")) for s in v.get("samples") or [] if isinstance(s, dict) and s.get("audio")), "")
    return voice_item("fish", str(v.get("_id") or v.get("id")), str(v.get("title") or "Adsız ses"),
                      ",".join(str(x) for x in (v.get("languages") or [])[:4]), gender, own=own,
                      desc=str(v.get("description") or "")[:160], preview=preview if preview.startswith("https://") else "")


# ------------------------------------------------------------------ ortak
def voice_item(engine: str, vid: str, name: str, lang: str = "", gender: str = "", own: bool = False,
               desc: str = "", preview: str = "") -> dict:
    return {"engine": engine, "id": vid, "name": name[:80], "lang": lang, "gender": gender, "own": own,
            "desc": desc[:160], "preview": preview}


def _fold(s: str) -> str:
    return s.replace("İ", "i").replace("I", "ı").lower()


def _filter(rows: list[dict], q: str) -> list[dict]:
    words = _fold(q or "").split()
    return [r for r in rows if all(w in _fold(f"{r['name']} {r['desc']} {r['lang']} {r['id']}") for w in words)]


def make_engine(cfg, name: str = "", voice: str = "") -> Optional[Engine]:
    """Ayarlardan motor kurar. cfg: Config; name boşsa seçili motor; voice: başka bir sesle (önizleme)."""
    v = cfg.voice
    name = name or v.tts_engine
    lang = v.language if v.language in ("tr", "en") else "tr"
    if name == "cartesia":
        c = v.cartesia
        return CartesiaEngine(cfg.voice_key("cartesia"), voice or c.voice_id, c.model, c.speed, c.emotion, lang, c.volume)
    if name == "fish":
        f = v.fish
        return FishEngine(cfg.voice_key("fish"), voice or f.voice_id, f.model, f.speed, f.latency, lang)
    if name == "sapi":
        return SapiEngine(voice or v.sapi_voice, v.tts_rate)
    if name == "none":
        return None
    return EdgeEngine(voice or v.tts_voice, v.tts_rate)


def configured(cfg, name: str) -> bool:
    """Motor kullanılmaya hazır mı (anahtar ve ses var mı)?"""
    if name == "cartesia":
        return bool(cfg.voice_key("cartesia") and cfg.voice.cartesia.voice_id)
    if name == "fish":
        return bool(cfg.voice_key("fish"))
    if name == "sapi":
        return sys.platform == "win32"
    return name == "edge"
