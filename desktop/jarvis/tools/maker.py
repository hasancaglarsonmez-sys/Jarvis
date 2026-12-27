"""Proje motoru: "bana ateş atan bir repulsor yap" → devre, tam kod, 3D gövde, malzeme, montaj, denetim ve simülasyon.

Motorun kuralları, istemleri ve hazır proje kitaplığı arayüzle ortaktır (ui/static/js/maker/engine.js) ve Jarvis penceresinde
çalışır. Motor metin modeline, derleyiciye ya da kayıtlı projeye gerek duyunca buraya sorar; dosyaları bu modül kaydeder."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
import shutil
import tempfile
import uuid
from pathlib import Path
from typing import Any, Literal, Optional

from ..agent import jobs, screen
from ..llm.base import LLMError, Message
from . import arduino, circuit, files
from .registry import ToolResult, tool

log = logging.getLogger("jarvis.maker")

STEP_S = 120.0           # motorun bir adımı (simülasyon, 3D çizim) için en uzun bekleme
MAX_STEPS = 40
COMPILE_S = 240
_DIR = re.compile(r"arduino/[A-Za-z0-9_ .-]{1,80}$")
# "… yap / kur / tasarla" ile biten söz: kitaplıktaki bir projeyi düz isteyebilir
_WISH = re.compile(r"\b(?:yap|kur|tasarla|üret|hazırla|inşa et)\w*(?:\s+(?:mısın|misin|musun|müsün|mısınız|misiniz|"
                   r"istiyorum|isterim|lütfen|hemen|şimdi|bana|efendim|jarvis))*[\s.!?…]*$", re.I)


def _hub(ctx) -> tuple[Any, str]:
    """(arayüz bağlantısı, "host" | "remote"): isteği yapan ekran bağlı değilse öbürü."""
    hub = getattr(getattr(ctx, "agent", None), "media", None)
    if hub is None:
        return None, ""
    first = screen.who(getattr(ctx, "source", ""))
    for kind in (first, screen.HOST if first == screen.REMOTE else screen.REMOTE):
        if hub.ready(kind):
            return hub, kind
    return None, ""


# ------------------------------------------------------------ motorun soruları
def _is_quota(e: Any) -> bool:
    return bool(re.search(r"kota|quota|resource_exhausted|\b429\b|anahtar|api key|\b40[13]\b", str(e), re.I))


async def _ask(router, job: dict) -> dict:
    """Bir metin işi: {"text"} ya da {"error"}. Anlık bağlantı hatasında bir kez daha dener."""
    msgs = []
    for m in job.get("messages") or []:
        role, text = m.get("role"), str(m.get("text") or "")
        msgs.append(Message.system(text) if role == "system" else Message.user(text) if role == "user"
                    else Message(role="assistant", content=text))

    async def quiet(_t: str) -> None:     # akış açık olsun: uzun yanıt bağlantı zaman aşımına düşmez
        return None

    limit = max(15.0, min(150.0, float(job.get("timeout") or 90)))
    loop = asyncio.get_running_loop()
    until = loop.time() + limit
    for again in (False, True):
        left = until - loop.time()
        if left < 8:
            break
        try:
            r = await asyncio.wait_for(router.chat(msgs, tier=str(job.get("tier") or "smart"),
                                                   max_tokens=int(job.get("tokens") or 8192), on_text=quiet), left)
            return {"text": r.text or ""}
        except asyncio.TimeoutError:
            return {"error": "zaman aşımı"}
        except LLMError as e:
            if again or _is_quota(e):
                return {"error": str(e)[:500]}
            await asyncio.sleep(1.5)
        except Exception as e:  # noqa: BLE001 - sağlayıcının beklenmeyen hatası motoru düşürmesin
            log.warning("proje metni yazdırılamadı: %s", e)
            return {"error": f"{type(e).__name__}: {e}"[:500]}
    return {"error": "zaman aşımı"}


def compiler_missing(board: str) -> str:
    """Gerçek derleme yapılamıyorsa sebebi (kurulum yapmaz: proje beklemesin); yapılabiliyorsa ""."""
    if not arduino.cli_path():
        return "arduino-cli kurulu değil"
    core = ":".join(arduino._fqbn_for(board).split(":")[:2])
    try:
        _, out = arduino._cli(["core", "list", "--format", "json"], 60)
    except Exception as e:  # noqa: BLE001
        return f"arduino-cli çalışmadı: {e}"
    return "" if core in out else f"{core} çekirdeği kurulu değil"


def compile_code(name: str, board: str, code: str, libraries: list[str], keep: Path) -> dict:
    """Kodu geçici klasörde gerçek derleyiciyle derler; başarılıysa çıktı keep klasörüne konur (yüklemede kullanılır)."""
    why = compiler_missing(board)
    if why:
        return {"skipped": why}
    safe = re.sub(r"[^A-Za-z0-9_]", "_", name) or "proje"
    root = Path(tempfile.mkdtemp(prefix="jarvis-derleme-"))
    try:
        sk = root / safe
        sk.mkdir()
        (sk / f"{safe}.ino").write_text(code, encoding="utf-8", newline="\n")
        for lib in libraries[:12]:
            arduino._cli(["lib", "install", str(lib)], 120)
        rc, out = arduino._cli(["compile", "--fqbn", arduino._fqbn_for(board), "--output-dir", str(root / "build"),
                                str(sk)], COMPILE_S)
        if rc == 0:
            shutil.copytree(root / "build", keep, dirs_exist_ok=True)
            return {"ok": True}
        miss = re.search(r"fatal error: (\S+\.h): No such file", out)
        if miss:
            return {"skipped": f"{miss.group(1)} kütüphanesi kurulamadı"}
        errs = [ln for ln in out.splitlines() if re.search(r":\d+:\d+: (fatal )?error:", ln)]
        return {"ok": False, "errors": "\n".join(errs[:20]) or out[-2500:]}
    except Exception as e:  # noqa: BLE001 - derleyici sorunu projeyi bozmasın
        return {"skipped": f"derleyici çalışmadı ({type(e).__name__})"}
    finally:
        shutil.rmtree(root, ignore_errors=True)


def _peek(rel: str) -> dict:
    d = _folder(rel)
    ino = next(iter(sorted(d.glob("*.ino"))), None) if d and d.is_dir() else None
    return {"code": ino.read_text(encoding="utf-8", errors="replace")} if ino else {}


def _folder(rel: str) -> Optional[Path]:
    """Motorun verdiği klasör ("arduino/repulsor") → çalışma klasöründeki yeri; dışarı taşan yol kabul edilmez."""
    rel = str(rel or "").replace("\\", "/").strip("/")
    if not _DIR.match(rel) or ".." in rel:
        return None
    return files.workspace() / rel


# ------------------------------------------------------------ dosyalar
def save(r: dict, build: Optional[Path] = None) -> Path:
    """Motorun sonucu → proje klasörü (metinler, 3D baskı STL'leri, önizleme, varsa derleme çıktısı)."""
    root = _folder(r.get("dir", ""))
    if root is None:
        raise ValueError("geçersiz proje klasörü")
    root.mkdir(parents=True, exist_ok=True)
    for name, text in (r.get("files") or {}).items():
        if re.fullmatch(r"[\w.-]{1,90}", name) and not name.startswith("."):
            (root / name).write_text(str(text), encoding="utf-8", newline="\n")
    stl = r.get("stl") if isinstance(r.get("stl"), dict) else {}
    if stl:
        (root / "stl").mkdir(exist_ok=True)
        for old in (root / "stl").glob("*.stl"):
            old.unlink()
        for name, data in stl.items():
            if re.fullmatch(r"[\w-]{1,60}", name):
                (root / "stl" / f"{name}.stl").write_bytes(base64.b64decode(data))
    png = str(r.get("png") or "")
    if png.startswith("data:image/png;base64,"):
        (root / "onizleme.png").write_bytes(base64.b64decode(png.split(",", 1)[1]))
    if build is not None and build.is_dir() and any(build.iterdir()):
        shutil.rmtree(root / "build", ignore_errors=True)
        shutil.copytree(build, root / "build")
    return root


def find(project: str) -> tuple[Optional[Path], list[str]]:
    """Kayıtlı projeyi adından bulur ("repulsor", "akıllı sera", "arduino/repulsor") → (klasör, bütün adlar)."""
    base = files.workspace() / "arduino"
    rows: list[tuple[Path, str]] = []
    for d in sorted(base.iterdir()) if base.is_dir() else []:
        if not d.is_dir() or d.name.startswith("."):
            continue
        name = d.name
        try:
            name = json.loads((d / "project.json").read_text(encoding="utf-8")).get("name") or d.name
        except (OSError, ValueError):
            pass
        rows.append((d, name))
    want = str(project).replace("\\", "/").rstrip("/").split("/")[-1].lower()
    for d, _n in rows:
        if d.name.lower() == want:
            return d, []
    best = max(rows, key=lambda x: screen.match(project, f"{x[1]} {x[0].name}"), default=None)
    ok = best is not None and screen.match(project, f"{best[1]} {best[0].name}") >= 0.5
    return (best[0] if ok else None), [n for _, n in rows]


def read(root: Path) -> dict[str, str]:
    """Değiştirilecek projenin motorun okuduğu dosyaları."""
    out = {}
    for f in [*sorted(root.glob("*.ino"))[:1], *(root / n for n in ("project.json", "diagram.json", "model.json"))]:
        if f.is_file() and f.stat().st_size < 1_500_000:
            out[f.name] = f.read_text(encoding="utf-8", errors="replace")
    return out


# ------------------------------------------------------------ motoru yürütme
async def run(start: dict, ctx) -> tuple[Optional[dict], str]:
    """Motoru sonuna kadar yürütür → (sonuç, hata). Sonuçta "path": kaydedilen klasör."""
    hub, kind = _hub(ctx)
    if hub is None:
        return None, "Proje motoru Jarvis ekranında çalışır; şu an ekran bağlı değil. Jarvis penceresini açın."
    router = getattr(getattr(ctx, "agent", None), "router", None)
    sid, build = uuid.uuid4().hex[:12], Path(tempfile.mkdtemp(prefix="jarvis-build-"))
    missing = await asyncio.to_thread(compiler_missing, start.get("board") or "uno")
    msg: dict = {"start": {**start, "text": router is not None and _has_brain(router), "compile": "arduino-cli" not in missing}}
    try:
        for _ in range(MAX_STEPS):
            q = await hub.request("maker_step", STEP_S, prefer=kind, session=sid, **msg)
            q = (q.get("step") if isinstance(q, dict) else None) or {}
            if q.get("note"):
                jobs.progress(q["note"])
            what = q.get("type")
            if what == "text":
                todo = [j for j in q.get("jobs") or [] if isinstance(j, dict)]
                got = await asyncio.gather(*(_ask(router, j) for j in todo))
                value: Any = {str(j.get("key")): r for j, r in zip(todo, got)}
            elif what == "compile":
                value = await asyncio.to_thread(compile_code, str(q.get("name") or "proje"), str(q.get("board") or ""),
                                                str(q.get("code") or ""), list(q.get("libraries") or []), build)
            elif what == "peek":
                value = await asyncio.to_thread(_peek, q.get("dir"))
            elif what == "done":
                if not q.get("files"):
                    return None, str(q.get("text") or "proje yapılamadı").removeprefix("HATA: ")
                q["path"] = await asyncio.to_thread(save, q, build)
                bus = getattr(ctx, "bus", None)
                if bus is not None:
                    await bus.emit("files_changed")
                    await bus.emit("project_ready", path=q["dir"], name=q.get("name", ""), prefer=kind,
                                   svg=str(q["files"].get("wiring.svg") or ""))
                return q, ""
            else:
                return None, "proje motoru beklenmeyen yanıt verdi"
            msg = {"value": value}
        return None, "proje motoru işi bitiremedi"
    except asyncio.CancelledError:
        bus = getattr(ctx, "bus", None)      # durduruldu: penceredeki motor da kapansın
        if bus is not None:
            asyncio.ensure_future(bus.emit("maker_step", id="", prefer=kind, session=sid, cancel=True))
        raise
    except RuntimeError as e:
        return None, str(e)
    except (ValueError, OSError) as e:      # disk dolu, klasör kilitli, bozuk yanıt
        log.warning("proje kaydedilemedi: %s", e)
        return None, f"Proje dosyaları kaydedilemedi: {e}"
    finally:
        shutil.rmtree(build, ignore_errors=True)


def _has_brain(router) -> bool:
    try:
        return bool(router.available())
    except Exception:  # noqa: BLE001 - tanınmayan yönlendirici: denensin
        return True


@tool("""PROJE YAPAR: elektronik cihaz, Arduino/ESP32/Pico devresi ya da kullanıcının "… yap / kur" dediği her gerçek alet
(repulsor, radar, robot kol, alarm, lamba, saat, sera, oyuncak…). request'e kullanıcının isteğini KENDİ SÖZLERİYLE yaz. Proje
motoru devreyi, tam kodu, 3D gövdeyi (baskı STL'leriyle), malzeme listesini ve montaj adımlarını hazırlar; devreyi denetler, kodu
simülatörde dener, derleyici kuruluysa derler, dosyaları kaydeder ve ekranda açar. Kayıtlı projeyi değiştirmek için project=proje
adı, request=değişiklik ("LED'leri mavi yap", "OLED ekran ekle"). Filmden ya da oyundan bir cihaz istenirse de kullan: aynı işi
yapan, güvenli ve özgün bir cihaz kurar; reddetme, yerine başka şey önerme. Parça ya da ayrıntı sorma: eksikleri motor tamamlar.
5-90 saniye sürer.""", category="project", thread="loop",
      params={"request": "Kullanıcının isteği, kendi sözleriyle ve bütün ayrıntılarıyla",
              "name": "Proje adı (yalnız kullanıcı ad verdiyse)", "board": "Kart (yalnız kullanıcı istediyse)",
              "project": "Değiştirilecek kayıtlı projenin adı (yeni projede boş)"})
async def make_project(request: str, name: str = "", board: Literal["uno", "nano", "mega", "esp32", "pico"] = "",
                       project: str = "", ctx=None) -> ToolResult:
    request = (request or name or "").strip()
    if not request:
        return ToolResult.error("Ne yapılacağı belirtilmedi.")
    start: dict = {"request": request[:1500], "name": (name or "").strip()[:60], "board": board or ""}
    if (project or "").strip():
        root, names = await asyncio.to_thread(find, project)
        if root is None:
            return ToolResult.error(f"“{project}” adlı kayıtlı proje yok."
                                    + (f" Kayıtlı projeler: {', '.join(names[:20])}." if names else ""))
        start.update(base=await asyncio.to_thread(read, root), dir=f"arduino/{root.name}")
    r, err = await run(start, ctx)
    if r is None:
        return ToolResult.error(err)
    return ToolResult(text=str(r.get("text") or ""), ok=True,
                      data={"path": str(r["path"]), "say": r.get("say", ""), "offer": r.get("offer", "")})


async def given(project: dict, ctx) -> tuple[Optional[dict], str]:
    """Sohbet modelinin kendi yazdığı proje (arduino_project): düzelt, denetle, simüle et, gövdesini kur, kaydet."""
    safe = arduino._sketch_name(str(project.get("name") or "proje"))
    return await run({"request": "", "given": project, "dir": f"arduino/{safe}"}, ctx)


async def direct(agent, text: str, ctx) -> Optional[str]:
    """"Bana ateş atan bir repulsor yap": kitaplıktaki projeyi düz isteyen söz yapay zekâya gitmeden yapılır (bekleme ve
    kota yok). Söz böyle değilse ya da olmadıysa None: istek her zamanki yoldan sürer."""
    if len(text) > 110 or not _WISH.search(text or ""):
        return None
    hub, kind = _hub(ctx)
    if hub is None:
        return None
    try:
        got = await hub.request("maker_match", 6, prefer=kind, text=text)
    except RuntimeError:
        return None
    if not (isinstance(got, dict) and got.get("name")):
        return None
    cid = "direct-" + uuid.uuid4().hex[:8]
    loop = asyncio.get_running_loop()
    t0 = loop.time()
    await agent.bus.emit("tool_start", id=cid, name="make_project", args={"request": text}, session=ctx.session)
    res = ToolResult.error("Durduruldu.")
    try:
        res = await make_project(request=text, ctx=ctx)
    except Exception as e:  # noqa: BLE001
        res = ToolResult.error(f"{type(e).__name__}: {e}")
    finally:
        await agent.bus.emit("tool_end", id=cid, name="make_project", ok=res.ok, result=res.text[:4000],
                             elapsed=round(loop.time() - t0, 2), has_image=False, session=ctx.session)
    if not res.ok:
        log.info("hazır proje açılamadı, yapay zekâya geçiliyor: %s", res.text)
        return None
    return f"{res.data['say']} {res.data['offer']}".strip()
