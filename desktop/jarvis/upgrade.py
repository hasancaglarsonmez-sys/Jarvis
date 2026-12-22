"""Kendini geliştirme: sesli/yazılı istekle arayüze yeni özellik (uzantı) yazar, test eder,
"Kurayım mı?" diye sorar ve YALNIZCA onay verilirse kurar.

Uzantılar arayüzde korumalı (sandbox) bir iframe içinde, ağ erişimi olmadan çalışır.
Kod üretimi: Claude Code (kullanıcının hesabıyla, yalnızca dosya yazma araçlarıyla, geçici
klasörde) varsa o; yoksa Jarvis'in kendi beyni (JSON olarak dosyalar).
Testler arayüzde (gerçek tarayıcı motorunda) çalışır; sonuçlar sunucuya döner.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import shutil
import subprocess
import sys
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from .config import data_dir

log = logging.getLogger("jarvis.upgrade")

FILES = ("manifest.json", "widget.js", "widget.css", "test.js")
POSITIONS = ("top-left", "top-right", "bottom-left", "bottom-right", "top", "bottom", "center",
             "fullscreen", "left", "right")
MAX_FILE = 120_000
MIN_TESTS = 3
TEST_TIMEOUT = 45.0

SPEC = """Jarvis'in HUD arayüzü için bir UZANTI (widget) yaz. Kullanıcının isteği: "{request}"

Bu klasöre TAM OLARAK şu 4 dosyayı yaz:
1) manifest.json — {{"slug": "{slug}", "title": "kısa Türkçe ad", "description": "1 cümle",
   "version": "1.0.0", "position": "top-left|top-right|bottom-left|bottom-right|top|bottom|center|fullscreen|left|right",
   "width": 320 (piksel) ya da "100%", "height": 240 ya da "100%", "click_through": false}}
   (Ekranın tamamını süsleyen, tıklanmayan efektlerde click_through: true.)
2) widget.js — KLASİK script (import/export YOK). Şunu çağır:
   Jarvis.register({{ mount(root, api) {{ ... }}, unmount() {{ ... }} }});
   root: widget'ın içine çizeceği boş div. api.storage.get(key, varsayılan) / api.storage.set(key, değer)
   kalıcı veri (JSON); api.say(metin) Jarvis'e söyletir; api.send(metin) Jarvis'e komut gönderir;
   api.on(olay, fn) olay dinler ('assistant_message' {{text}}, 'status' {{state}});
   api.theme = {{cy, ice, panel, gold, ok, red, mono}} renkler/yazı tipi.
   AĞ İSTEĞİ YOK (fetch/XHR/WebSocket/harici kaynak engellidir), harici kütüphane yok.
3) widget.css — yalnızca .jx- önekli sınıflar. HUD teması: koyu lacivert zemin (#04121f, yarı saydam),
   camgöbeği ince çizgiler (#5ad8ff), açık metin (#e8f9ff), büyük harf aralıklı monospace başlıklar.
4) test.js — KLASİK script. En az 6 test:
   JarvisTest.add("ne test ediliyor", async (t) => {{ ... }});
   t.root (bağlanmış widget), t.api, t.assert(koşul, mesaj), t.equal(a, b, mesaj), t.$(seçici), t.$$(seçici),
   await t.click(seçici), await t.type(seçici, metin), await t.wait(ms), await t.remount() (kalıcı veri korunur),
   t.said (api.say ile söylenenler dizisi).
Kurallar: arayüz metinleri Türkçe; düğmelerde aria-label; animasyonlar CSS ya da requestAnimationFrame;
her dosya 60 KB'tan küçük; unmount tüm zamanlayıcıları/dinleyicileri temizlesin."""

FIX = """Testler başarısız oldu. Hataları düzelt (dosyaları güncelle). Testleri zayıflatma; kodu düzelt.
Başarısız testler:
{failures}"""


SOURCE_SPEC = """Sen Jarvis'in kendi kaynak kodu üzerinde çalışıyorsun (Python masaüstü uygulaması, klasör: {rel}).
Kullanıcının isteği: "{request}"
- İsteği mevcut mimariye uygun, küçük ve odaklı değişikliklerle uygula (araçlar jarvis/tools/,
  ajan jarvis/agent/, arayüz jarvis/ui/static/).
- {rel}/tests/ altına bu değişikliği doğrulayan pytest testleri ekle.
- Gizli bilgi, API anahtarı, ağdan indirme ekleme; mevcut testleri silme ya da zayıflatma.
- Testleri ben çalıştıracağım; sen yalnızca dosyaları düzenle. İş bitince kısaca ne yaptığını yaz."""

GIT_ID = ["-c", "user.name=Jarvis", "-c", "user.email=jarvis@localhost"]
UPGRADE_MARK = "Jarvis kendini geliştirme:"


def _git(cwd: Path, *args: str, check: bool = True) -> str:
    r = subprocess.run(["git", *GIT_ID, *args], cwd=str(cwd), capture_output=True, text=True,
                       timeout=120, encoding="utf-8", errors="replace")
    if check and r.returncode:
        raise RuntimeError(f"git {args[0]}: {(r.stderr or r.stdout).strip()[:300]}")
    return r.stdout.strip()


def _force_remove(func, path, _exc):
    """rmtree yardımcısı: salt okunur dosyaları yazılabilir yapıp yeniden dener."""
    import os
    import stat
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except OSError:
        pass


def source_checkout() -> Optional[tuple[Path, str]]:
    """Kaynaktan çalışıyorsa (git deposu) (depo kökü, masaüstü klasörünün göreli yolu)."""
    if getattr(sys, "frozen", False) or not shutil.which("git"):
        return None
    desktop = Path(__file__).resolve().parents[1]
    try:
        top = Path(_git(desktop, "rev-parse", "--show-toplevel"))
    except (RuntimeError, OSError, subprocess.SubprocessError):
        return None
    return top, desktop.relative_to(top).as_posix() if desktop != top else "."


def _pytest_summary(out: str) -> tuple[int, int]:
    passed = int(m.group(1)) if (m := re.search(r"(\d+) passed", out)) else 0
    failed = sum(int(x) for x in re.findall(r"(\d+) (?:failed|error)", out))
    return passed, failed


def slugify(text: str) -> str:
    tr = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")
    s = re.sub(r"[^a-z0-9]+", "-", text.translate(tr).lower()).strip("-")
    return (s[:40].rstrip("-") or "uzanti")


def ext_root() -> Path:
    d = data_dir() / "extensions"
    d.mkdir(parents=True, exist_ok=True)
    return d


def validate(folder: Path) -> tuple[dict, list[str]]:
    """Dosyaları ve manifest'i denetler: (manifest, sorunlar)."""
    problems: list[str] = []
    manifest: dict = {}
    for f in FILES:
        p = folder / f
        if not p.exists():
            problems.append(f"{f} yok")
        elif p.stat().st_size > MAX_FILE:
            problems.append(f"{f} çok büyük")
    try:
        manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        problems.append(f"manifest.json okunamadı: {e}")
        return manifest, problems
    if manifest.get("position") not in POSITIONS:
        manifest["position"] = "top-right"
    for k, d in (("width", 320), ("height", 240)):
        v = manifest.get(k, d)
        if not (isinstance(v, (int, float)) and 40 <= v <= 4000) and v != "100%":
            manifest[k] = d
    manifest["click_through"] = bool(manifest.get("click_through"))
    manifest.setdefault("title", manifest.get("slug", folder.name))
    manifest.setdefault("version", "1.0.0")
    js = (folder / "widget.js").read_text(encoding="utf-8") if (folder / "widget.js").exists() else ""
    tests = (folder / "test.js").read_text(encoding="utf-8") if (folder / "test.js").exists() else ""
    if js and "Jarvis.register" not in js:
        problems.append("widget.js Jarvis.register çağırmıyor")
    if re.search(r"^\s*(import|export)\s", js + "\n" + tests, re.M):
        problems.append("import/export kullanılmış (klasik script olmalı)")
    n_tests = len(re.findall(r"JarvisTest\.add\s*\(", tests))
    if tests and n_tests < MIN_TESTS:
        problems.append(f"yalnızca {n_tests} test var (en az {MIN_TESTS})")
    return manifest, problems


def read_files(folder: Path) -> dict[str, str]:
    return {f: (folder / f).read_text(encoding="utf-8") for f in FILES if (folder / f).exists()}


def list_installed() -> list[dict]:
    out = []
    for d in sorted(ext_root().iterdir()):
        if not d.is_dir() or d.name.startswith("."):
            continue
        manifest, problems = validate(d)
        if problems:
            continue
        state = json.loads((d / ".state.json").read_text()) if (d / ".state.json").exists() else {}
        out.append({**manifest, "slug": d.name, "enabled": state.get("enabled", True),
                    "installed": state.get("installed", 0)})
    return out


def _loose_json(text: str) -> Any:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("JSON bulunamadı")
    raw = m.group(0)
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return json.loads(re.sub(r",\s*([}\]])", r"\1", raw))


@dataclass
class Job:
    id: str
    request: str
    slug: str
    folder: Path
    status: str = "writing"     # writing | testing | fixing | waiting | installed | rejected | failed
    engine: str = ""
    mode: str = "widget"        # widget (arayüz uzantısı) | source (kendi kaynak kodu)
    finished: bool = False      # temizlik dahil her şey bitti
    results: list = field(default_factory=list)
    message: str = ""
    started: float = field(default_factory=time.time)
    future: Optional[asyncio.Future] = None

    def public(self) -> dict:
        passed = sum(1 for r in self.results if r.get("ok"))
        return {"id": self.id, "request": self.request, "slug": self.slug, "status": self.status,
                "mode": self.mode,
                "engine": self.engine, "passed": passed, "total": len(self.results),
                "message": self.message}


class Upgrader:
    def __init__(self, core):
        self.core = core
        self.jobs: dict[str, Job] = {}
        self.clients = 0  # test çalıştırabilecek bağlı arayüz sayısı (WS)

    @property
    def bus(self):
        return self.core.bus

    async def _progress(self, job: Job, step: str, detail: str = ""):
        job.message = step
        await self.bus.emit("upgrade_progress", **job.public(), step=step, detail=detail)

    # ------------------------------------------------------------------ akış
    def start(self, request: str, slug: str = "", mode: str = "widget") -> Job:
        slug = slugify(slug or request)
        if mode == "source":
            job = Job(uuid.uuid4().hex[:10], request, slug, data_dir() / "upgrade_src" / slug,
                      mode="source")
            job.folder = job.folder.with_name(f"{slug}-{job.id[:6]}")
            self.jobs[job.id] = job
            asyncio.get_running_loop().create_task(self._run_source(job))
            return job
        folder = data_dir() / "extensions_staging" / f"{slug}-{uuid.uuid4().hex[:6]}"
        folder.mkdir(parents=True, exist_ok=True)
        job = Job(uuid.uuid4().hex[:10], request, slug, folder)
        self.jobs[job.id] = job
        asyncio.get_running_loop().create_task(self._run(job))
        return job

    async def _run(self, job: Job):
        try:
            await self._progress(job, "Kod yazılıyor…")
            await self._generate(job, SPEC.format(request=job.request, slug=job.slug))
            for round_ in range(3):
                manifest, problems = validate(job.folder)
                if problems:
                    if round_ == 2:
                        raise RuntimeError("; ".join(problems))
                    job.status = "fixing"
                    await self._progress(job, "Dosyalar düzeltiliyor…", "; ".join(problems))
                    await self._generate(job, FIX.format(failures="\n".join(problems)), fix=True)
                    continue
                job.status = "testing"
                await self._progress(job, "Testler çalıştırılıyor…")
                job.results = await self._run_tests(job, manifest)
                failed = [r for r in job.results if not r.get("ok")]
                if not failed:
                    break
                if round_ == 2:
                    raise RuntimeError(f"{len(failed)} test hâlâ başarısız: "
                                       + "; ".join(f"{r['name']}: {r.get('error', '')}"
                                                   for r in failed[:3]))
                job.status = "fixing"
                await self._progress(job, f"{len(failed)} test başarısız, düzeltiliyor…")
                await self._generate(job, FIX.format(failures="\n".join(
                    f"- {r['name']}: {r.get('error', '')}" for r in failed)), fix=True)
            await self._ask_and_install(job, manifest)
        except Exception as e:  # noqa: BLE001
            job.status = "failed"
            await self._progress(job, f"Başarısız: {str(e)[:300]}")
            await self.bus.emit("assistant_message", session="upgrade", final=True,
                                text=f"Yeni özelliği hazırlayamadım: {str(e)[:300]}")
            shutil.rmtree(job.folder, ignore_errors=True)

    async def _ask_and_install(self, job: Job, manifest: dict):
        job.status = "waiting"
        n = len(job.results)
        title = manifest.get("title", job.slug)
        summary = f"{title} hazır: {n} testin {n}'i geçti. Kurayım mı?"
        await self._progress(job, summary)
        await self.bus.emit("assistant_message", session="upgrade", final=True, text=summary)
        ok = await self.bus.request_confirm(f"Kurayım mı? — {title}",
                                            f"{manifest.get('description', '')}\n"
                                            f"{n}/{n} test geçti · motor: {job.engine}",
                                            timeout=600)
        if not ok:
            job.status = "rejected"
            await self._progress(job, "Kurulmadı")
            await self.bus.emit("assistant_message", session="upgrade", final=True,
                                text=f"Peki efendim, {title} kurulmadı.")
            shutil.rmtree(job.folder, ignore_errors=True)
            return
        self.install(job.folder, job.slug)
        job.status = "installed"
        await self._progress(job, "Kuruldu")
        await self.bus.emit("extensions_changed")
        await self.bus.emit("assistant_message", session="upgrade", final=True,
                            text=f"{title} kuruldu efendim.")

    # ------------------------------------------------- kaynak kodu modu
    async def _run_source(self, job: Job):
        src = source_checkout()
        branch = f"jarvis-upgrade/{job.slug}-{job.id[:6]}"
        top = None
        try:
            if src is None:
                raise RuntimeError("Kaynak kodu modu yalnızca Jarvis kaynaktan (git deposu) "
                                   "çalışırken kullanılabilir; kurulu sürümde arayüz uzantısı yapılır.")
            top, rel = src
            claude = self._claude()
            if claude is None:
                raise RuntimeError("Kaynak kodu modu için Claude Code gerekli (Ayarlar → Claude → Kur).")
            job.engine = "Claude Code"
            job.folder.parent.mkdir(parents=True, exist_ok=True)
            await asyncio.to_thread(_git, top, "worktree", "add", "-b", branch, str(job.folder), "HEAD")
            await self._progress(job, "Kaynak kod düzenleniyor…", branch)
            await self._gen_source(job, claude, SOURCE_SPEC.format(request=job.request, rel=rel))
            out = ""
            for round_ in range(3):
                job.status = "testing"
                await self._progress(job, "Tüm testler çalıştırılıyor…")
                code, out = await self._pytest(job.folder / rel)
                passed, failed = _pytest_summary(out)
                job.results = [{"name": f"test {i + 1}", "ok": True} for i in range(passed)] + \
                              [{"name": "başarısız", "ok": False, "error": ""}] * failed
                if code == 0 and passed:
                    break
                if round_ == 2:
                    raise RuntimeError(f"Testler geçmedi ({passed} geçti, {failed} başarısız).")
                job.status = "fixing"
                await self._progress(job, f"{failed or 'bazı'} test başarısız, düzeltiliyor…")
                await self._gen_source(job, claude, FIX.format(failures=out[-6000:]))
            await asyncio.to_thread(_git, job.folder, "add", "-A")
            if not await asyncio.to_thread(_git, job.folder, "status", "--porcelain"):
                raise RuntimeError("Hiçbir dosya değişmedi.")
            await asyncio.to_thread(_git, job.folder, "commit", "-q", "-m",
                                    f"{UPGRADE_MARK} {job.request[:120]}")
            stat = await asyncio.to_thread(_git, job.folder, "diff", "--stat", "HEAD~1", "HEAD")
            n = len(job.results)
            job.status = "waiting"
            summary = f"Kod değişikliği hazır: {n} testin {n}'i geçti. Kurayım mı?"
            await self._progress(job, summary, stat.splitlines()[-1] if stat else "")
            await self.bus.emit("assistant_message", session="upgrade", final=True, text=summary)
            ok = await self.bus.request_confirm(f"Kurayım mı? — {job.request[:80]}",
                                                f"{n}/{n} test geçti\n{stat[-1500:]}", timeout=900)
            if not ok:
                job.status = "rejected"
                await self._progress(job, "Kurulmadı")
                await self.bus.emit("assistant_message", session="upgrade", final=True,
                                    text="Peki efendim, kod değişikliği kurulmadı.")
                return
            try:
                await asyncio.to_thread(_git, top, "merge", "--no-ff", "--no-edit", branch)
            except RuntimeError as e:
                await asyncio.to_thread(_git, top, "merge", "--abort", check=False)
                raise RuntimeError(f"Birleştirilemedi (çalışma klasöründe kaydedilmemiş değişiklik "
                                   f"olabilir): {e}") from e
            job.status = "installed"
            await self._progress(job, "Kuruldu — yeniden başlatınca etkin olur")
            await self.bus.emit("assistant_message", session="upgrade", final=True,
                                text="Kuruldu efendim. Değişiklikler Jarvis yeniden başlatılınca "
                                     "etkin olacak; geri almak isterseniz söylemeniz yeterli.")
        except Exception as e:  # noqa: BLE001
            job.status = "failed"
            await self._progress(job, f"Başarısız: {str(e)[:300]}")
            await self.bus.emit("assistant_message", session="upgrade", final=True,
                                text=f"Kod değişikliğini yapamadım: {str(e)[:300]}")
        finally:
            if top is not None:
                await asyncio.to_thread(_git, top, "worktree", "remove", "--force", str(job.folder),
                                        check=False)
                if job.folder.exists():  # Windows'ta kilitli/salt okunur dosyalar kalabilir
                    await asyncio.to_thread(shutil.rmtree, job.folder, False, _force_remove)
                    await asyncio.to_thread(_git, top, "worktree", "prune", check=False)
                await asyncio.to_thread(_git, top, "branch", "-D", branch, check=False)
            job.finished = True

    async def _pytest(self, cwd: Path) -> tuple[int, str]:
        proc = await asyncio.create_subprocess_exec(
            sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", cwd=str(cwd),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), 900)
        except asyncio.TimeoutError:
            proc.kill()
            return 1, "pytest zaman aşımı"
        return proc.returncode or 0, out.decode("utf-8", "replace")

    async def _gen_source(self, job: Job, claude, prompt: str):
        await self._gen_claude(job, claude, prompt, tools="Read,Write,Edit,Glob,Grep",
                               require_files=False)

    def rollback_source(self) -> str:
        src = source_checkout()
        if src is None:
            return "Kaynak kodu modu yok."
        top, _ = src
        log_ = _git(top, "log", "--merges", "--format=%H %s", "-n", "50")
        sha = next((ln.split()[0] for ln in log_.splitlines()
                    if "jarvis-upgrade/" in ln), None)
        if not sha:
            return "Geri alınacak kendini geliştirme değişikliği yok."
        _git(top, "revert", "-m", "1", "--no-edit", sha)
        return f"Son kod değişikliği geri alındı ({sha[:8]}). Yeniden başlatınca etkin olur."

    def install(self, folder: Path, slug: str):
        target = ext_root() / slug
        if target.exists():  # eski sürüm yedeklenir (geri alma için)
            backup = data_dir() / "extensions_backup" / f"{slug}-{int(time.time())}"
            backup.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(target), str(backup))
        shutil.move(str(folder), str(target))
        (target / ".state.json").write_text(json.dumps({"enabled": True,
                                                        "installed": int(time.time())}))

    def set_enabled(self, slug: str, on: bool) -> bool:
        d = ext_root() / slugify(slug)
        if not d.exists():
            return False
        st = json.loads((d / ".state.json").read_text()) if (d / ".state.json").exists() else {}
        st["enabled"] = on
        (d / ".state.json").write_text(json.dumps(st))
        return True

    def remove(self, slug: str) -> bool:
        d = ext_root() / slugify(slug)
        if not d.exists():
            return False
        shutil.rmtree(d)
        return True

    def rollback(self, slug: str) -> bool:
        slug = slugify(slug)
        backups = sorted((data_dir() / "extensions_backup").glob(f"{slug}-*"))
        if not backups:
            return False
        target = ext_root() / slug
        if target.exists():
            shutil.rmtree(target)
        shutil.move(str(backups[-1]), str(target))
        return True

    # ------------------------------------------------------------- testler
    async def _run_tests(self, job: Job, manifest: dict) -> list[dict]:
        if self.clients <= 0:
            raise RuntimeError("Testleri çalıştırmak için Jarvis arayüzü açık olmalı "
                               "(PC'de arayüz penceresi ya da bağlı telefon).")
        job.future = asyncio.get_running_loop().create_future()
        await self.bus.emit("upgrade_test_request", id=job.id, slug=job.slug, manifest=manifest,
                            files=read_files(job.folder))
        try:
            results = await asyncio.wait_for(job.future, TEST_TIMEOUT)
        except asyncio.TimeoutError as e:
            raise RuntimeError("Arayüz testleri zamanında çalıştırmadı.") from e
        finally:
            job.future = None
        if not results:
            return [{"name": "testler", "ok": False, "error": "hiç test çalışmadı"}]
        return results

    def submit_results(self, job_id: str, results: list[dict]) -> bool:
        job = self.jobs.get(job_id)
        if not job or not job.future or job.future.done():
            return False
        clean = [{"name": str(r.get("name", "?"))[:120], "ok": bool(r.get("ok")),
                  "error": str(r.get("error", ""))[:400]} for r in results[:100]]
        job.future.set_result(clean)
        return True

    # ---------------------------------------------------------- kod üretimi
    def _claude(self):
        p = self.core.router.get("claude")
        if p is None:
            from .llm.cli_providers import ClaudeCodeProvider
            pc = next((x for x in self.core.cfg.llm.providers if x.name == "claude"), None)
            p = ClaudeCodeProvider("claude", options=dict(pc.options) if pc else {},
                                   models=dict(pc.models) if pc else {})
        return p if p.command() else None

    async def _generate(self, job: Job, prompt: str, fix: bool = False):
        engine = self.core.cfg.upgrade.engine
        claude = self._claude() if engine in ("auto", "claude") else None
        if claude is not None:
            job.engine = "Claude Code"
            await self._gen_claude(job, claude, prompt)
        else:
            if engine == "claude":
                raise RuntimeError("Claude Code kurulu değil (Ayarlar → Claude → Kur).")
            job.engine = "Jarvis"
            await self._gen_llm(job, prompt, fix)

    async def _gen_claude(self, job: Job, p, prompt: str, tools: str = "Read,Write,Edit,Glob",
                          require_files: bool = True):
        cmd = p.command()
        model = p.model_for("smart")
        args = [*cmd, "-p", "--output-format", "stream-json", "--verbose",
                "--tools", tools, "--permission-mode", "acceptEdits",
                "--no-session-persistence", "--setting-sources", "", "--strict-mcp-config",
                "--model", model]
        state: dict[str, Any] = {"error": None}

        async def on_line(line: str):
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                return
            if ev.get("type") == "assistant":
                for b in (ev.get("message") or {}).get("content") or []:
                    if b.get("type") == "tool_use":
                        target = (b.get("input") or {}).get("file_path", "")
                        await self._progress(job, job.message, f"{b.get('name')} {Path(target).name}")
            elif ev.get("type") == "result" and (ev.get("is_error")
                                                 or ev.get("subtype") != "success"):
                state["error"] = str(ev.get("result") or ev.get("subtype"))

        full = prompt + "\n\nDosyaları bu çalışma klasörüne yaz. İş bitince kısaca 'tamam' de."
        code, err = await p._run(args, full.encode("utf-8"), on_line, timeout=600,
                                 cwd=job.folder)
        if state["error"]:
            raise RuntimeError(f"Claude Code: {state['error'][:300]}")
        if code and (not require_files or not any((job.folder / f).exists() for f in FILES)):
            raise RuntimeError(f"Claude Code çıkış kodu {code}: {err[-300:]}")

    async def _gen_llm(self, job: Job, prompt: str, fix: bool):
        from .llm.types import Message
        current = ""
        if fix:
            current = "\n\nŞU ANKİ DOSYALAR:\n" + json.dumps(read_files(job.folder),
                                                            ensure_ascii=False)[:60000]
        sys_msg = ("Sen deneyimli bir ön yüz geliştiricisisin. Yanıtın YALNIZCA tek bir JSON nesnesi: "
                   '{"manifest.json": {...}, "widget.js": "...", "widget.css": "...", "test.js": "..."}')
        resp = await self.core.router.chat([Message.system(sys_msg), Message.user(prompt + current)],
                                           tier="smart", max_tokens=16000)
        data = _loose_json(resp.text)
        for f in FILES:
            v = data.get(f)
            if v is None:
                continue
            text = json.dumps(v, ensure_ascii=False, indent=2) if isinstance(v, dict) else str(v)
            (job.folder / f).write_text(text, encoding="utf-8")
