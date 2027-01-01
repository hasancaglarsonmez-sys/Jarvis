"""Proje dosyası: konuşarak yürütülen projenin kaydı projenin kendi klasöründe durur.

jarvis.json   notlar, malzeme, boya, render sürümleri, üretim (arayüzün yazdığı kayıt)
notlar.md     aynı kaydın okunur hâli
render/       render sürümleri (Mark_2_v01.png …)
uretim/       baskı dosyaları, malzeme listesi, montaj adımları, üretim raporu

"gizli" işaretli projeler yalnız bu bilgisayarın penceresinde görünür; "ortak" olanlar telefona da gider.
Mantığı js/akis.js'tedir; burası yalnız dosyaları yazar ve hiçbir yol çalışma klasörünün dışına çıkamaz."""

from __future__ import annotations

import base64
import binascii
import json
import re
import shutil
import threading
import unicodedata
from pathlib import Path
from typing import Any, Literal, Optional

from .registry import ToolResult, tool

KAYIT, NOTLAR, LISTE = "jarvis.json", "notlar.md", ".liste.json"
TURLER = ("arduino", "pi", "3d")
#: yeni dosyaya taşınmayanlar: eski projenin kendi kaydı ve çıktıları
TASINMAZ = {KAYIT, NOTLAR, "render", "uretim", "build", "node_modules", "__pycache__"}
EN_COK_DOSYA, EN_COK_BOY, RESIM_BOY, KAYIT_BOY = 600, 80_000_000, 24_000_000, 600_000
_KILIT = threading.RLock()
_PARCA = re.compile(r"[\w][\w .,()+&'’-]{0,89}")
_DOSYA = re.compile(r"[\w][\w .()+-]{0,89}\.[A-Za-z0-9]{1,8}")


def guvenli(ad: str) -> str:
    """Klasör adı; arayüzdeki circuit.js safeName ile aynı sonucu verir."""
    s = str(ad or "").lower().translate(str.maketrans("ığüşöç", "igusoc"))
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not "\u0300" <= c <= "\u036f")
    s = re.sub(r"_+", "_", re.sub(r"[^a-z0-9_-]+", "_", s))
    return (re.sub(r"^_|_$", "", s) or "proje")[:60]


def klasor(kok: Path, yol: str) -> Path:
    """"arduino/mark_2" → çalışma klasöründeki yeri. Dışarı taşan, gizli ya da projeye ait olmayan yol kabul edilmez."""
    parca = [p for p in str(yol or "").replace("\\", "/").split("/") if p]
    if not 1 <= len(parca) <= 2 or any(".." in p or not _PARCA.fullmatch(p) for p in parca) or parca[0] == "dallar":
        raise ValueError("geçersiz proje klasörü")
    if len(parca) == 1 and parca[0] in TURLER:
        raise ValueError("geçersiz proje klasörü")
    kok = Path(kok).resolve()
    d = (kok / "/".join(parca)).resolve()
    if kok not in d.parents:
        raise ValueError("geçersiz proje klasörü")
    return d


def _json(f: Path) -> dict:
    try:
        d = json.loads(f.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _yaz(f: Path, metin: str) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    g = f.with_name(f.name + ".tmp")
    g.write_text(metin, encoding="utf-8", newline="\n")
    g.replace(f)


def gizli(d: Path) -> bool:
    return bool(_json(d / KAYIT).get("ozel"))


def oku(kok: Path, yol: str) -> Optional[dict]:
    d = klasor(kok, yol)
    return _json(d / KAYIT) or None


def yaz(kok: Path, yol: str, kayit: Any, notlar: str = "") -> dict:
    d = klasor(kok, yol)
    if not isinstance(kayit, dict) or not isinstance(kayit.get("notlar", []), list) or not isinstance(kayit.get("surum", []), list):
        raise ValueError("geçersiz kayıt")
    metin = json.dumps(kayit, ensure_ascii=False, indent=1)
    if len(metin) > KAYIT_BOY or len(str(notlar)) > KAYIT_BOY:
        raise ValueError("kayıt çok büyük")
    if not d.is_dir():
        raise ValueError("bu proje artık klasörde yok")
    with _KILIT:
        _yaz(d / KAYIT, metin)
        if notlar:
            _yaz(d / NOTLAR, str(notlar))
    return {"ok": True}


def ac(kok: Path, ad: str, temel: str = "", tur: str = "arduino") -> dict:
    """Yeni proje dosyası → {yol, ad, var}. temel: dosyaları örnek alınacak projenin klasörü (aslına dokunulmaz)."""
    ad = re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f<>:\"/\\|?*]", " ", str(ad or ""))).strip()[:60]
    if not ad:
        raise ValueError("projenin adı yok")
    kok, es = Path(kok).resolve(), klasor(kok, temel) if temel else None
    if es is not None and not es.is_dir():
        raise ValueError("temel alınacak proje bulunamadı")
    ust = es.parent.relative_to(kok).as_posix() if es is not None else (tur if tur in TURLER else "arduino")
    yeni = guvenli(ad)
    yol = yeni if ust == "." else f"{ust}/{yeni}"
    d = klasor(kok, yol)
    with _KILIT:
        if d.is_dir() and any(not f.name.startswith(".") for f in d.iterdir()):
            return {"yol": yol, "ad": _json(d / "project.json").get("name") or _json(d / KAYIT).get("ad") or d.name, "var": True}
        d.mkdir(parents=True, exist_ok=True)
        if es is None:
            _yaz(d / "project.json", json.dumps({"name": ad, "bos": True}, ensure_ascii=False, indent=1))
        else:
            _kopyala(es, d, ad)
    return {"yol": yol, "ad": ad, "var": False}


def _kopyala(es: Path, d: Path, ad: str) -> None:
    eski_ad = str(_json(es / "project.json").get("name") or es.name)
    n = boy = 0
    for f in sorted(es.rglob("*")):
        r = f.relative_to(es)
        if r.parts[0] in TASINMAZ or any(p.startswith(".") or p in ("node_modules", "__pycache__") for p in r.parts) or f.is_symlink() or not f.is_file():
            continue
        boy += f.stat().st_size
        n += 1
        if n > EN_COK_DOSYA or boy > EN_COK_BOY:
            break
        h = d / r
        h.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, h)
    # Arduino IDE ana dosyanın adının klasörle aynı olmasını ister
    for f in list(d.glob("*.ino")):
        if f.stem == es.name or len(list(d.glob("*.ino"))) == 1:
            f.rename(d / f"{d.name}.ino")
            w = d / "wokwi.toml"
            if w.is_file():
                _yaz(w, w.read_text(encoding="utf-8", errors="replace").replace(f"build/{f.stem}.ino", f"build/{d.name}.ino"))
            break
    p = _json(d / "project.json")
    _yaz(d / "project.json", json.dumps({**p, "name": ad, "temel": eski_ad}, ensure_ascii=False, indent=1))
    r = d / "README.md"
    if r.is_file():
        m = r.read_text(encoding="utf-8", errors="replace")
        if m.startswith(f"# {eski_ad}"):
            _yaz(r, f"# {ad}" + m[len(eski_ad) + 2:])


def _b64(veri: str, en_cok: int) -> bytes:
    s = str(veri or "")
    s = s.split(",", 1)[1] if s.startswith("data:") and "," in s else s
    if len(s) > en_cok * 4 // 3 + 8:
        raise ValueError("dosya çok büyük")
    try:
        return base64.b64decode(s, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("bozuk dosya") from None


def resim(kok: Path, yol: str, ad: str, veri: str) -> dict:
    """Render sürümü → render/<ad>.png"""
    d = klasor(kok, yol)
    if not d.is_dir() or not _DOSYA.fullmatch(str(ad)) or not str(ad).lower().endswith(".png"):
        raise ValueError("geçersiz resim adı")
    b = _b64(veri, RESIM_BOY)
    if b[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("resim PNG değil")
    (d / "render").mkdir(exist_ok=True)
    (d / "render" / ad).write_bytes(b)
    return {"dosya": f"render/{ad}"}


def uret(kok: Path, yol: str, dosyalar: Any) -> dict:
    """Üretim çıktıları → uretim/. Değer metinse yazı, {"b64": …} ise ikili dosya. Önceki üretimin artık gerekmeyen dosyaları silinir;
    klasöre sizin koyduklarınıza dokunulmaz (.liste.json yalnız Jarvis'in yazdıklarını tutar)."""
    d = klasor(kok, yol)
    if not d.is_dir() or not isinstance(dosyalar, dict) or not 0 < len(dosyalar) <= 200:
        raise ValueError("üretilecek dosya yok")
    hazir: dict[str, bytes] = {}
    for ad, v in dosyalar.items():
        p = str(ad).split("/")
        if len(p) > 2 or not _DOSYA.fullmatch(p[-1]) or (len(p) == 2 and not re.fullmatch(r"[\w-]{1,40}", p[0])):
            raise ValueError(f"geçersiz dosya adı: {ad}")
        hazir["/".join(p)] = _b64(v.get("b64", ""), EN_COK_BOY) if isinstance(v, dict) else str(v).encode("utf-8")
    if sum(map(len, hazir.values())) > EN_COK_BOY:
        raise ValueError("üretim dosyaları çok büyük")
    u = d / "uretim"
    with _KILIT:
        eski = _json(u / LISTE).get("dosyalar") or []
        for ad in eski if isinstance(eski, list) else []:
            f = (u / str(ad)).resolve()
            if str(ad) not in hazir and u.resolve() in f.parents and f.is_file():
                f.unlink()
        for ad, b in hazir.items():
            f = u / ad
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(b)
        _yaz(u / LISTE, json.dumps({"dosyalar": sorted(hazir)}, ensure_ascii=False))
    return {"klasor": f"{yol}/uretim", "dosya": len(hazir)}


def derle(kok: Path, yol: str) -> dict:
    """Projenin kodu gerçek derleyiciyle denenir → {durum: geçti | hata | yok, neden}. Kurulum yapmaz: derleyici yoksa "yok" döner."""
    from . import maker
    d = klasor(kok, yol)
    ino = next(iter(sorted(d.glob("*.ino"))), None) if d.is_dir() else None
    if ino is None:
        return {"durum": "yok", "neden": "projede .ino dosyası yok"}
    m = _json(d / "project.json")
    lib = [str(x) for x in m.get("libraries") or [] if isinstance(x, str)]
    r = maker.compile_code(ino.stem, str(m.get("board") or "uno"), ino.read_text(encoding="utf-8", errors="replace"), lib, d / "build")
    return {"durum": "yok" if r.get("skipped") else "geçti" if r.get("ok") else "hata", "neden": str(r.get("skipped") or r.get("errors") or "")[:4000]}


def ortaklar(kok: Path, en_cok: int = 24) -> list[dict]:
    """Telefonda da durması istenen projeler: [{yol, ad, an, dosyalar: {ad: metin}}] (yalnız metin dosyaları)."""
    out: list[dict] = []
    kok = Path(kok)
    for d in [x for t in TURLER if (kok / t).is_dir() for x in sorted((kok / t).iterdir()) if x.is_dir()]:
        k = _json(d / KAYIT)
        if not k.get("paylas") or k.get("ozel"):
            continue
        ds: dict[str, str] = {}
        for f in sorted(d.iterdir()):
            if f.is_file() and not f.is_symlink() and not f.name.startswith(".") and f.suffix.lower() in {".ino", ".py", ".json", ".md", ".txt", ".toml", ".h", ".cpp", ".svg"} and f.stat().st_size <= 400_000:
                ds[f.name] = f.read_text(encoding="utf-8", errors="replace")
        out.append({"yol": d.relative_to(kok).as_posix(), "ad": k.get("ad") or d.name, "an": k.get("an") or 0, "dosyalar": ds})
        if len(out) >= en_cok:
            break
    return out


def yap(kok: Path, b: dict) -> Any:
    """Arayüzün tek isteği (POST /api/projects/kayit)."""
    i, yol = str(b.get("islem") or ""), str(b.get("yol") or "")
    if i == "ac":
        return ac(kok, b.get("ad", ""), str(b.get("temel") or ""), str(b.get("tur") or ""))
    if i == "oku":
        return {"kayit": oku(kok, yol)}
    if i == "yaz":
        return yaz(kok, yol, b.get("kayit"), str(b.get("notlar") or ""))
    if i == "resim":
        return resim(kok, yol, str(b.get("ad") or ""), str(b.get("veri") or ""))
    if i == "uret":
        return uret(kok, yol, b.get("dosyalar"))
    if i == "derle":
        return derle(kok, yol)
    raise ValueError("bilinmeyen işlem")


@tool("""ATÖLYE: ekrandaki (ya da adı verilen) projenin dosyasıyla çalışır; her adım ekranda sahnesiyle yapılır, sonuç kaydedilir ve
gerçek sayılarla döner. islem:
ac (yeni proje dosyası: ad; temel = örnek alınacak proje ya da "bos") · not (metin = kullanıcının gözlemi, kendi sözleriyle) · notlar ·
malzeme (metin = titanyum, altın titanyum, karbon…; parca = yalnız o parça; ağırlığı ve dayanımı gerçek hacimden hesaplar; metin boşsa karşılaştırır) ·
render (yeni sürüm resmi alır, V01, V02…) · boya (metin = "kırmızı", "altın"…; parca) · surum (no = o sürüme döner; no yoksa listeler) ·
uret (baskı dosyaları, malzeme listesi, montaj, rapor) · durum (bütün sayılar) · gizle (yalnız bu bilgisayarda) · paylas (telefona da).
"Yeni proje dosyası aç", "not al", "metali değiştir", "render al", "biraz kırmızı ekle", "bunu üret" gibi sözlerde kullan. Projeyi YAPMAK ya da
devresini değiştirmek için make_project.""", name="project_file", category="project", thread="loop",
      params={"islem": "yapılacak iş", "ad": "projenin adı (boş: ekrandaki proje)", "metin": "not, malzeme ya da renk",
              "temel": "islem=ac: örnek alınacak proje adı ya da bos", "parca": "yalnız bu parça (isteğe bağlı)", "no": "islem=surum: sürüm numarası"})
async def project_file(islem: Literal["ac", "not", "notlar", "malzeme", "render", "boya", "surum", "uret", "durum", "gizle", "paylas"] = "durum",
                       ad: str = "", metin: str = "", temel: str = "", parca: str = "", no: int = 0, ctx=None) -> ToolResult:
    from . import maker
    hub, kind = maker._hub(ctx)
    if hub is None:
        return ToolResult.error("Jarvis penceresi açık değil; proje dosyaları orada açılır.")
    try:
        r = await hub.request("proje_step", 480.0 if islem == "uret" else 90.0, prefer=kind, islem=islem, ad=ad, metin=metin, temel=temel, parca=parca, no=int(no or 0))
    except RuntimeError as e:
        return ToolResult.error(str(e))
    text = str((r or {}).get("text") or "tamam")
    return ToolResult(text=text) if (r or {}).get("ok") else ToolResult.error(text)
