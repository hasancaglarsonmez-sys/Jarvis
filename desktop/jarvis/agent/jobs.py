"""Arka plan işleri: uzun süren araç ya da görev konuşmayı bekletmez.

Canlı Mod'da araç yanıtı gelmeden ses modeli konuşamaz; bir proje ya da derleme dakikalar sürünce Jarvis
donmuş gibi oluyordu. Burada iş birkaç saniyede bitmezse arka plana geçer, konuşma sürer; bitince sonucu
(o an nerede konuşuluyorsa orada) söylenir. Konuşma kapansa da iş kesilmez."""

from __future__ import annotations

import asyncio
import contextvars
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Optional

from ..tools.registry import ToolResult, normalize_result

log = logging.getLogger("jarvis.jobs")

SLOW_WAIT_S = 7.0        # uzun sürebilen araçta konuşma en çok bu kadar bekler
QUICK_WAIT_S = 45.0      # tıklama, arama gibi: sonucu sıradaki adım için gerekir
KEEP = 30                # biten işlerden saklanan
SLOW_CATEGORIES = {"code", "arduino", "circuit", "design", "live3d", "media", "pi", "upgrade", "project"}
SLOW = {"delegate_task", "make_project", "app_manager", "file_tasks", "system_network", "screen_record", "pc_command"}      # kurulum, disk taraması, hız ölçümü
NOW: contextvars.ContextVar[Optional["Job"]] = contextvars.ContextVar("jarvis_job", default=None)


@dataclass
class Job:
    id: int
    title: str
    name: str = ""                  # araç adı
    state: str = "running"          # running | done | failed | cancelled
    note: str = ""                  # son yapılan adım
    started: float = field(default_factory=time.time)
    ended: float = 0.0
    result: Optional[ToolResult] = None
    background: bool = False        # yanıtı beklenmeden sürüyor
    task: Optional[asyncio.Task] = None
    on_note: Optional[Callable[["Job"], None]] = None
    follow: Optional[asyncio.Task] = None

    @property
    def running(self) -> bool:
        return self.state == "running"

    @property
    def elapsed(self) -> float:
        return (self.ended or time.time()) - self.started

    def public(self) -> dict:
        return {"id": self.id, "title": self.title, "name": self.name, "state": self.state, "note": self.note,
                "elapsed": round(self.elapsed, 1), "background": self.background}


TITLES = {
    "delegate_task": "görev", "make_project": "proje", "project_file": "atölye", "make_3d_model": "3D model", "design_3d": "3D model",
    "ad_create": "reklam filmi", "camera_snapshot": "kamera", "upgrade_self": "yeni özellik",
    "arduino_project": "devre projesi", "arduino_compile": "derleme", "arduino_upload": "karta yükleme",
    "arduino_library": "kütüphane kurulumu", "arduino_setup": "Arduino kurulumu", "simulate_project": "simülasyon",
    "run_command": "komut", "run_code": "kod", "create_project": "kod projesi", "install_package": "kurulum",
    "git": "git", "write_file": "dosya", "edit_file": "dosya", "web_search": "araştırma", "fetch_url": "sayfa",
    "app_manager": "uygulama", "file_tasks": "dosyalar", "system_network": "ağ", "system_health": "bilgisayar kontrolü", "screen_record": "ekran kaydı", "pc_command": "bilgisayar",
    "pi_run": "Raspberry Pi", "pi_python": "Raspberry Pi", "look": "ekrana bakıyor", "act": "ekranda çalışıyor",
}


def title_of(name: str, args: Any = None) -> str:
    """İşin kullanıcıya söylenecek kısa adı: "proje: robot kol", "derleme: hava_istasyonu"."""
    args = args if isinstance(args, dict) else {}
    hint = next((str(args[k]) for k in ("task", "request", "title", "name", "product", "command", "query", "project",
                                        "path", "url", "text") if isinstance(args.get(k), str) and args[k].strip()), "")
    hint = " ".join(hint.replace("\\", "/").rstrip("/").split("/")[-1].split() if hint.count("/") > 1 else hint.split())
    base = TITLES.get(name, name.replace("_", " "))
    return f"{base}: {hint[:70]}{'…' if len(hint) > 70 else ''}" if hint else base


def is_slow(name: str, category: str = "") -> bool:
    return name in SLOW or category in SLOW_CATEGORIES


def progress(note: str):
    """Süren işin içinden: "devre denetleniyor" gibi kısa ilerleme (iş dışında çağrılırsa bir şey yapmaz)."""
    job = NOW.get()
    if job is not None and job.running and note:
        job.note = " ".join(str(note).split())[:160]
        if job.on_note:
            job.on_note(job)


def started_text(job: Job) -> str:
    """İş arka plana geçince modele verilen araç yanıtı."""
    return (f"Arka planda sürüyor (iş no {job.id}: {job.title})." + (f" Şu an: {job.note}." if job.note else "") +
            " Kullanıcıya TEK kısa cümleyle üzerinde çalıştığını söyle ve sohbete devam et. Bitince sonuç sana "
            "“[iş bitti]” diye gelecek; o zamana kadar bitmiş gibi konuşma, aynı işi yeniden başlatma.")


def finished_text(job: Job, limit: int = 6000) -> str:
    """Biten işin konuşan modele bildirimi."""
    text = (job.result.text if job.result else "")[:limit]
    if job.state == "cancelled":
        return f"[iş durduruldu] {job.title}. Kullanıcı istediği için durduruldu; gerekiyorsa tek kısa cümleyle söyle."
    head = "[iş bitti]" if job.state == "done" else "[iş yapılamadı]"
    how = ("Kullanıcıya sonucu bir-iki kısa cümleyle söyle." if job.state == "done"
           else "Kullanıcıya neyin olmadığını dürüstçe, kısaca söyle; istersen başka bir yol öner.")
    return f"{head} Az önce başlattığın iş (no {job.id}: {job.title}, {round(job.elapsed)} sn) sonucu:\n{text}\n{how}"


def care_text(text: str) -> str:
    """Kendiliğinden söylenecek söz (hatırlatma, brifing, uyarı): konuşan modele bildirim."""
    return (f"[bilgi] {text}\nBunu şimdi kullanıcıya sen söylüyormuş gibi, kısaca ve kendi üslubunla ilet; sayıları ve "
            "saatleri değiştirme, bu nottan söz etme.")


class JobBoard:
    def __init__(self, bus):
        self.bus = bus
        self.items: list[Job] = []
        self._n = 0
        self.deliver: Optional[Callable[[Job], Awaitable[None]]] = None   # app.py: bitince nereye söylensin

    # ------------------------------------------------------------ durum
    def running(self, background: bool = False) -> list[Job]:
        return [j for j in self.items if j.running and (j.background or not background)]

    def get(self, jid: int) -> Optional[Job]:
        return next((j for j in self.items if j.id == jid), None)

    def find(self, text: str = "") -> list[Job]:
        """"3", "derleme", "" (hepsi) → süren arka plan işleri."""
        rows, t = self.running(background=True), str(text or "").strip().lower().lstrip("#")
        if not t:
            return rows
        if t.isdigit():
            return [j for j in rows if j.id == int(t)]
        return [j for j in rows if t in (j.title + " " + j.name + " " + j.note).lower()] or \
            ([rows[0]] if len(rows) == 1 else [])

    def summary(self) -> str:
        rows = [f"no {j.id}: {j.title} — {round(j.elapsed)} sn'dir sürüyor" + (f", şu an: {j.note}" if j.note else "")
                for j in self.running(background=True)]
        done = [j for j in self.items if not j.running and j.background and time.time() - j.ended < 900][-4:]
        rows += [f"no {j.id}: {j.title} — " + {"done": "bitti", "failed": "yapılamadı",
                                               "cancelled": "durduruldu"}[j.state] for j in done]
        return "\n".join(rows)

    # ------------------------------------------------------------ çalıştır
    def _emit(self, job: Job):
        if job.background:
            self.bus.emit_threadsafe("job", **job.public())

    def start(self, title: str, coro, name: str = "", background: bool = False) -> Job:
        self._n += 1
        job = Job(self._n, " ".join(str(title or name or "iş").split())[:120], name, background=background,
                  on_note=self._emit)

        async def run():
            NOW.set(job)
            try:
                job.result = normalize_result(await coro)
                job.state = "done" if job.result.ok else "failed"
            except asyncio.CancelledError:
                job.state, job.result = "cancelled", ToolResult.error("Durduruldu.")
            except Exception as e:
                log.exception("arka plan işi")
                job.state, job.result = "failed", ToolResult.error(f"{type(e).__name__}: {e}")
            finally:
                job.ended = time.time()
                self._emit(job)
            return job.result
        job.task = asyncio.create_task(run(), name=f"jarvis-job-{job.id}")
        self.items.append(job)
        self.items = [j for j in self.items if j.running] + [j for j in self.items if not j.running][-KEEP:] \
            if len(self.items) > KEEP * 2 else self.items
        self._emit(job)
        return job

    async def wait(self, job: Job, seconds: float) -> bool:
        """Bitmesini en çok bu kadar bekler. Onay sorusu yanıtlanana dek süre sayılmaz (yanıt bekleniyor)."""
        end = time.time() + seconds
        while not job.task.done():
            if self.bus.pending_confirms():
                end = time.time() + seconds
            left = end - time.time()
            if left <= 0:
                return False
            await asyncio.wait({job.task}, timeout=min(left, 0.25))
        return True

    def to_background(self, job: Job, late: Optional[Callable[[Job], Awaitable[None]]] = None):
        """Yanıtı artık beklenmiyor: sürsün, bitince haber verilsin."""
        job.background = True
        self._emit(job)
        tell = late or self.deliver

        async def follow():
            await asyncio.wait({job.task})
            if tell is not None:
                try:
                    await tell(job)
                except Exception:
                    log.exception("biten iş bildirilemedi")
        job.follow = asyncio.create_task(follow())

    async def run(self, title: str, coro, *, name: str = "", slow: bool = False,
                  wait: Optional[float] = None,
                  late: Optional[Callable[[Job], Awaitable[None]]] = None) -> tuple[ToolResult, Job]:
        """İşi yapar. Kısa sürede biterse sonucunu, bitmezse "arka planda sürüyor" yanıtını döndürür.

        Bekleyen taraf vazgeçerse (konuşma kapandı, kullanıcı araya girdi) uzun iş kesilmez, arka planda
        sürer; kısa eylem (tıklama, yazma) ise durur."""
        job = self.start(title, coro, name)
        try:
            done = await self.wait(job, wait if wait is not None else SLOW_WAIT_S if slow else QUICK_WAIT_S)
        except asyncio.CancelledError:
            if slow:
                self.to_background(job, late)
            else:
                job.task.cancel()
            raise
        if done:
            return job.result, job
        self.to_background(job, late)
        return ToolResult(text=started_text(job)), job

    def cancel(self, jobs: Optional[list[Job]] = None) -> list[Job]:
        rows = [j for j in (self.running() if jobs is None else jobs) if j.running]
        for j in rows:
            j.task.cancel()
        return rows
