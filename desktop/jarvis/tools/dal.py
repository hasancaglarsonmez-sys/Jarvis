"""Dal: Jarvis'in dallı pencerelerle yazılan programları ("her sabah 8'de havayı söyle", "film modu dediğimde…").

Dilin kendisi (okuma, denetleme, çalıştırma, cümleden kurma) arayüzle ortaktır ve Jarvis penceresinde yürür
(ui/static/js/dal/). Bu modül programları çalışma klasöründe düz metin olarak saklar (dallar/<ad>.dal; elle de
düzenlenebilir), aynı anda açık pencerelerden yalnız birinin çalıştırmasını sağlar ve yapay zekânın "dal" aracını sunar."""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any, Literal, Optional

from . import maker
from .registry import ToolResult, tool

log = logging.getLogger("jarvis.dal")

_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,60}$")
_ASCII = str.maketrans("ışğüöçİIŞĞÜÖÇ", "isguociisguoc")
MAX_CODE, MAX_ITEMS = 40_000, 400
STEP_S = 600.0            # çalışan dalın sonucu en çok bu kadar beklenir
MATCH_S = 7.0             # "bu söz bir dal mı?" sorusu sohbeti geciktirmesin
_FIELDS = {"at": int, "acildi": int, "cihaz": str, "son": int, "sonuc": str, "kez": int}
# Kullanıcının baştan onayladığı dalda, kendisi başında değilken de yapılabilenler: yalnız kodda açıkça yazılı olan iş
_POWER = {"shutdown": "kapat", "restart": "yeniden", "sleep": "uyku", "hibernate": "uyku", "logoff": "oturum",
          "lock": "kilitle", "cancel": "iptal"}


def _sha(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


class Store:
    """dallar/*.dal dosyaları + yanlarındaki .dallar.json (son çalışma, kurulduğu cihaz, silinenler)."""

    def __init__(self, root: Path):
        self.root = Path(root)
        self.lock = threading.RLock()
        self.claims: dict[str, int] = {}
        self.sends: set[tuple[str, str]] = set()

    @property
    def meta_path(self) -> Path:
        return self.root / ".dallar.json"

    def _meta(self) -> dict[str, dict]:
        try:
            m = json.loads(self.meta_path.read_text(encoding="utf-8"))
            return m if isinstance(m, dict) else {}
        except (OSError, ValueError):
            return {}

    def _put(self, meta: dict[str, dict]):
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self.meta_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.meta_path)

    def _files(self) -> dict[str, Path]:
        out: dict[str, Path] = {}
        if self.root.is_dir():
            for f in sorted(self.root.glob("*.dal"))[:MAX_ITEMS]:
                k = re.sub(r"[^a-z0-9]+", "-", f.stem.translate(_ASCII).lower()).strip("-")
                if k and _ID.match(k) and k not in out:
                    out[k] = f
        return out

    def items(self, gone: bool = False) -> list[dict]:
        """Bütün dallar; dosya elle değiştirilmişse yeni hâli ve değişme zamanıyla."""
        with self.lock:
            meta, out, files, dirty = self._meta(), [], self._files(), False
            for k, f in files.items():
                try:
                    code, mt = f.read_text(encoding="utf-8-sig", errors="replace")[:MAX_CODE], int(f.stat().st_mtime * 1000)
                except OSError:
                    continue
                m = meta.get(k) or {}
                if m.get("sha") != _sha(code) or m.get("silindi"):
                    m = {**m, "sha": _sha(code), "at": mt, "acildi": mt, "silindi": False}
                    m.setdefault("cihaz", "pc")
                    meta[k], dirty = m, True
                out.append({"id": k, "kod": code, **{x: m[x] for x in _FIELDS if x in m}})
            for k in [k for k, m in meta.items() if k not in files and not m.get("silindi")]:
                meta[k], dirty = {"silindi": True, "at": int(time.time() * 1000)}, True      # dosyası elle silinmiş
            if gone:
                out += [{"id": k, "kod": "", "silindi": True, "at": m.get("at", 0)} for k, m in meta.items()
                        if m.get("silindi")]
            if dirty:
                self._put(meta)
            return out

    def get(self, k: str) -> Optional[dict]:
        return next((x for x in self.items() if x["id"] == k), None)

    def save(self, item: dict) -> bool:
        """Kaydeder → program metni değişti mi (yalnız "son çalışma" güncellenmişse False)."""
        k, code = str(item.get("id") or ""), item.get("kod")
        if not _ID.match(k) or not isinstance(code, str) or not code.strip() or len(code) > MAX_CODE:
            raise ValueError("geçersiz dal")
        with self.lock:
            meta, files = self._meta(), self._files()
            if k not in files and len(files) >= MAX_ITEMS:
                raise ValueError("çok fazla dal var")
            old = meta.get(k) or {}
            changed = old.get("sha") != _sha(code) or bool(old.get("silindi")) or k not in files
            if changed:
                self.root.mkdir(parents=True, exist_ok=True)
                f = files.get(k) or self.root / f"{k}.dal"
                f.write_text(code, encoding="utf-8", newline="\n")
            m = {**({} if old.get("silindi") else old), "sha": _sha(code), "silindi": False}
            for x, typ in _FIELDS.items():
                if x in item and item[x] is not None:
                    m[x] = typ(item[x]) if typ is int else str(item[x])[:200]
            m.setdefault("at", int(time.time() * 1000))
            meta[k] = m
            self._put(meta)
            return changed

    def delete(self, k: str, at: int = 0) -> bool:
        with self.lock:
            meta, files = self._meta(), self._files()
            had = k in files
            if had:
                files[k].unlink(missing_ok=True)
            if had or k in meta:
                meta[k] = {"silindi": True, "at": int(at or time.time() * 1000)}
                self._put(meta)
            return had

    def sync(self, theirs: Any) -> tuple[list[dict], bool]:
        """Telefonla eşitleme: en son değişen kazanır, silinenler iki tarafta da silinir → (son liste, burada değişti mi)."""
        with self.lock:
            mine, changed = {x["id"]: x for x in self.items(gone=True)}, False
            for x in theirs[:MAX_ITEMS] if isinstance(theirs, list) else []:
                if not isinstance(x, dict) or not _ID.match(str(x.get("id") or "")):
                    continue
                k, at = x["id"], int(x.get("at") or 0)
                if k in mine and at <= int(mine[k].get("at") or 0):
                    continue
                try:
                    changed |= self.delete(k, at) if x.get("silindi") else self.save(x)
                except (ValueError, TypeError):
                    continue
            return self.items(gone=True), changed

    # ------------------------------------------------ çalıştırma hakkı ve baştan onay
    def claim(self, k: str, trigger: str, slot: int, gap: int = 0) -> bool:
        """Birden çok Jarvis penceresi açıkken aynı başlangıcı yalnız biri çalıştırır (gap: ms; bu kadar yakındaki de aynısıdır)."""
        with self.lock:
            key = f"{k}/{trigger}"
            last = self.claims.get(key, 0)
            if last >= slot or (last and slot - last < gap):
                return False
            self.claims[key] = slot
            for old in [q for q in self.claims if q.startswith("istek/") and q != key][:-40]:   # tek kullanımlık kayıtlar birikmesin
                del self.claims[old]
            return True

    def approve(self, k: str):
        with self.lock:
            meta = self._meta()
            if k in meta:
                meta[k]["izin"] = meta[k].get("sha", "")
                self._put(meta)

    def approved(self, k: str, name: str, args: dict) -> bool:
        """Dalın bugünkü metni onaylanmış ve istenen iş o metinde açıkça yazıyor mu?"""
        it = self.get(k) if _ID.match(str(k or "")) else None
        m = self._meta().get(k) or {}
        if not it or not m.get("izin") or m["izin"] != _sha(it["kod"]):
            return False
        code = it["kod"]
        if name == "system_power":
            w = _POWER.get(str(args.get("action")))
            return bool(w and re.search(rf"(?:^|[\s→>+=])güç\s+\"?{w}", code, re.M))
        if name == "pc_command":
            return f'pc "{str(args.get("text") or "").strip()}"' in code
        cmd = str(args.get("command") or "").strip()
        return name == "run_command" and len(cmd) > 1 and cmd in code.replace('\\"', '"').replace("\\\\", "\\")


    # ------------------------------------------------ "gönder": hangi program hangi adrese bilgi yollayabilir
    def may_send(self, k: str, host: str) -> bool:
        return (k, host) in self.sends or host in (self._meta().get(k) or {}).get("adres", [])

    def allow_send(self, k: str, host: str):
        with self.lock:
            self.sends.add((k, host))           # kaydedilmemiş program: bu oturum için
            meta = self._meta()
            if k in meta and host not in meta[k].setdefault("adres", []):
                meta[k]["adres"] = (meta[k]["adres"] + [host])[-20:]
                self._put(meta)


def title(code: str, k: str = "") -> str:
    m = re.search(r'^\s*dal\s+"([^"]{1,60})"', code, re.M)
    return m.group(1) if m else k


def risky(code: str) -> str:
    """Dal, kullanıcı başında değilken güç işlemi ya da komut çalıştıracaksa onay sorusunun ayrıntısı; değilse ""."""
    out = []
    for w, say in (("kapat", "bilgisayarı kapatır"), ("yeniden", "bilgisayarı yeniden başlatır"), ("uyku", "bilgisayarı uyutur"),
                   ("oturum", "oturumu kapatır")):
        if re.search(rf"(?:^|[\s→>+=])güç\s+\"?{w}", code, re.M):
            out.append(say)
    from .pc.soz import sorar
    out += [f"bilgisayara şunu yaptırır: {c}" for c in re.findall(r'(?:^|[\s→>+=])pc\s+"((?:[^"\\]|\\.)+)"', code, re.M) if sorar(c)][:4]
    out += [f"komut çalıştırır: {c}" for c in re.findall(r'(?:^|[\s→>+=])komut\s+"((?:[^"\\]|\\.)+)"', code, re.M)[:4]]
    return "; ".join(out)


_stores: dict[str, Store] = {}


def store(workspace: Path) -> Store:
    return _stores.setdefault(str(workspace), Store(Path(workspace) / "dallar"))


# ------------------------------------------------------------ sohbet: söz bir dal mı?
async def direct(agent, text: str, ctx, phase: int = 0) -> Optional[dict]:
    """Söz kayıtlı bir dalı başlatıyor ya da kurulacak bir programsa pencere hemen yapar → {"text", "ok", "sessiz"}.
    phase 1: başlatan sözler ve dal yönetimi · 2: çok basamaklı cümle. Pencere yoksa ya da söz dal değilse None."""
    if not text.strip() or len(text) > 420:
        return None
    hub, kind = maker._hub(ctx)
    st = {} if hub is None else agent.screens.get(kind)
    if hub is None or (st and not st.get("dalli")):   # açık pencere Dal'ı bilmiyorsa (eski sürüm) beklenmez; henüz durum göndermediyse sorulur
        return None
    try:
        r = await hub.request("dal_match", MATCH_S, prefer=kind, text=text, faz=phase, kaynak=getattr(ctx, "source", "") or "")
    except RuntimeError:
        return None
    return r if isinstance(r, dict) and r.get("al") else None


@tool("""Dal: Jarvis'in dallı pencere ve kablolardan oluşan programlama dili. Birden çok basamaklı, koşullu, saatli, tekrarlı ya da
söze bağlı her istek için kullan ("her sabah 8'de…", "film modu dediğimde…", "yağmur yağacaksa…", "proje bitince…", "önce… sonra…"):
program ekranda pencere pencere kurulur, çalışır ve saklanır; sonra kendiliğinden ya da adı söylenince yine çalışır.
islem: yap (istek = kullanıcının sözleri; önce bunu dene) · yaz (kod = Dal programı; ilk satır dal "Ad"; aynı ad üzerine yazar) ·
calistir · dur · listele · goster (kodu) · sil · ac · kapat (kendiliğinden çalışma) · rehber (dilin tamamı ve bütün pencereler).
Örnek kod:
dal "Sabah"
saat 08:00 hafta içi → hava → söyle "Günaydın efendim. {hava}" → aç Spotify
hava → eğer yağış > 40 → söyle "Şemsiyenizi alın."
değilse → söyle "Hava güzel."
Yanlış varsa satır numarasıyla döner; düzeltip yeniden gönder.""", name="dal", category="system", thread="loop",
      params={"islem": "yapılacak iş", "istek": "islem=yap: kullanıcının sözleri", "kod": "islem=yaz: Dal programı",
              "ad": "dalın adı", "girdi": "islem=calistir: dala verilecek söz (isteğe bağlı)"})
async def dal(islem: Literal["yap", "yaz", "calistir", "dur", "listele", "goster", "sil", "ac", "kapat", "rehber"] = "listele",
              istek: str = "", kod: str = "", ad: str = "", girdi: str = "", ctx=None) -> ToolResult:
    hub, kind = maker._hub(ctx)
    if hub is None:
        return ToolResult.error("Jarvis penceresi açık değil; dallar orada çalışır.")
    try:
        r = await hub.request("dal_step", STEP_S, prefer=kind, islem=islem, istek=istek, kod=kod, ad=ad, girdi=girdi)
    except RuntimeError as e:
        return ToolResult.error(str(e))
    text = str((r or {}).get("text") or "tamam")
    return ToolResult(text=text) if (r or {}).get("ok") else ToolResult.error(text)
