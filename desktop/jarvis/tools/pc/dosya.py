"""Dosya işleri: indirilenleri düzenleme, son inen, zip, toplu adlandırma, yer kaplayanlar, aynı dosyalar, arama.
Taşıyan ve adlandıran her iş geri alınabilir (GERI); hiçbir iş kullanıcının dosyasını kendiliğinden silmez."""

from __future__ import annotations

import hashlib
import heapq
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Iterable, Iterator, Optional

from .ortak import GERI, boyut, sade

TURLER = {
    "Resimler": "jpg jpeg png gif webp bmp tif tiff heic heif svg ico avif raw cr2 nef psd ai",
    "Videolar": "mp4 mkv mov avi webm wmv m4v mpg mpeg flv 3gp ts",
    "Müzik": "mp3 wav flac m4a ogg opus aac wma mid midi",
    "Belgeler": "pdf doc docx odt rtf txt md xls xlsx ods csv ppt pptx odp epub mobi html htm",
    "Arşivler": "zip rar 7z tar gz tgz bz2 xz iso img",
    "Kurulumlar": "exe msi msix appx apk dmg deb rpm jar",
    "3B Modeller": "stl obj 3mf step stp gcode blend fbx glb gltf f3d scad dxf dwg",
    "Kodlar": "py js ts html css json xml yaml yml c cpp h hpp ino java cs go rs php sql sh bat ps1 ipynb toml hex bin elf",
}
TUR = {u: ad for ad, s in reversed(TURLER.items()) for u in s.split()}
YARIM = {".crdownload", ".part", ".partial", ".tmp", ".download", ".opdownload"}       # inmesi süren dosyalar
GIZLI = {"desktop.ini", "thumbs.db", ".ds_store"}
ATLA = {"node_modules", "__pycache__", "$recycle.bin", "system volume information", "windows", "winsxs", "programdata", "appdata", "site-packages", "proc", "sys", "dev"}

KLASOR_AD = [(r"indir|download", "indirilenler"), (r"masa|desktop", "masaustu"), (r"belge|dok[uü]man|document", "belgeler"),
             (r"resim|foto|g[oö]rsel|picture|image", "resimler"), (r"video|film|movie", "videolar"), (r"m[uü]zi[kğ]|[sş]ark[ıi]|music", "muzik")]
_EV = {"indirilenler": ("Downloads", "İndirilenler"), "masaustu": ("Desktop", "Masaüstü"), "belgeler": ("Documents", "Belgeler"), "resimler": ("Pictures", "Resimler"),
       "videolar": ("Videos", "Videolar"), "muzik": ("Music", "Müzik")}
_XDG = {"indirilenler": "DOWNLOAD", "masaustu": "DESKTOP", "belgeler": "DOCUMENTS", "resimler": "PICTURES", "videolar": "VIDEOS", "muzik": "MUSIC"}


def klasor(ad: str) -> Path:
    """indirilenler, masaustu, belgeler, resimler, videolar, muzik → kullanıcının gerçek klasörü"""
    y = None
    if sys.platform == "win32":
        from . import win
        y = win.klasor(ad)
    elif shutil.which("xdg-user-dir"):
        try:
            y = subprocess.run(["xdg-user-dir", _XDG[ad]], capture_output=True, timeout=3).stdout.decode().strip()
        except (OSError, subprocess.SubprocessError):
            pass
    if y and Path(y) != Path.home():
        return Path(y)
    ev = Path.home()
    return next((ev / a for a in _EV[ad] if (ev / a).is_dir()), ev / _EV[ad][0])


def adi(d: Path) -> str:
    """Kullanıcıya söylenen ad: Windows'un diskte İngilizce tuttuğu klasörler (Downloads) Türkçe söylenir"""
    return next((tr for ad, (_, tr) in _EV.items() if klasor(ad) == d), d.name or str(d))


def klasor_ad(s: str) -> Optional[str]:
    k = str(s or "").casefold().replace("i̇", "i")
    return next((ad for rx, ad in KLASOR_AD if re.search(rx, k)), None)


def yer(s: str, yoksa: str = "indirilenler") -> Path:
    """“indirilenler”, “masaüstü/Fatura”, “C:\\Resimler” ya da boş → klasör/dosya yolu"""
    s = str(s or "").strip().strip('"')
    if not s:
        return klasor(yoksa)
    p = Path(os.path.expandvars(os.path.expanduser(s)))
    if p.is_absolute():
        return p
    bas, _, kalan = s.replace("\\", "/").partition("/")
    ad = klasor_ad(bas)
    if ad:
        return klasor(ad) / kalan if kalan else klasor(ad)
    from ..files import resolve
    return resolve(s)


def ac(p: Path) -> str:
    if not p.exists():
        raise FileNotFoundError(f"{p} yok")
    if sys.platform == "win32":
        os.startfile(str(p))  # type: ignore[attr-defined]
    else:
        subprocess.Popen(["xdg-open", str(p)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return p.name or str(p)


def _bos_ad(p: Path) -> Path:
    """Aynı adda dosya varsa “ad (2).uzantı”: hiçbir dosyanın üstüne yazılmaz"""
    if not p.exists():
        return p
    for i in range(2, 10000):
        y = p.with_name(f"{p.stem} ({i}){p.suffix}")
        if not y.exists():
            return y
    raise FileExistsError(str(p))


def _dosyalar(d: Path) -> list[Path]:
    out = []
    with os.scandir(d) as it:
        for e in it:
            if e.is_file(follow_symlinks=False) and not e.name.startswith((".", "~$")) and e.name.casefold() not in GIZLI and Path(e.name).suffix.casefold() not in YARIM:
                if getattr(e.stat(follow_symlinks=False), "st_file_attributes", 0) & 6:      # Windows'un gizli ve sistem dosyaları
                    continue
                out.append(Path(e.path))
    return out


def korunan(d: Path) -> bool:
    """Toplu taşıma ve adlandırma yapılmayacak yer mi: disk kökü, kullanıcı klasörünün kendisi, Windows ve program klasörleri"""
    d = d.resolve()
    if d == Path(d.anchor) or d == Path.home().resolve():
        return True
    kokler = [os.environ.get(k) for k in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "APPDATA", "LOCALAPPDATA")] if sys.platform == "win32" else \
        ["/usr", "/etc", "/bin", "/sbin", "/lib", "/boot", "/dev", "/proc", "/sys", "/var", "/opt"]
    return any(k and (Path(k).resolve() == d or Path(k).resolve() in d.parents) for k in kokler)


def son(d: Path, n: int = 10) -> list[tuple[Path, float, int]]:
    """Klasördeki en yeni dosyalar: (yol, zaman, boyut). İnmesi sürenler sayılmaz."""
    L = []
    for p in _dosyalar(d) if d.is_dir() else []:
        try:
            s = p.stat()
        except OSError:
            continue
        L.append((p, max(s.st_mtime, s.st_ctime), s.st_size))
    return sorted(L, key=lambda x: -x[1])[:n]


# ------------------------------------------------------------------ taşıma (geri alınabilir)
def _geri_tasi(tasinan: list[tuple[Path, Path]], acilan: list[Path]) -> str:
    n = 0
    for eski, yeni in reversed(tasinan):
        if yeni.exists() and not eski.exists():
            eski.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(yeni), str(eski))
            n += 1
    for k in acilan:
        try:
            k.rmdir()               # yalnız boşsa silinir
        except OSError:
            pass
    return f"{n} dosyayı eski yerine koydum."


def plan(d: Path) -> dict[str, list[Path]]:
    """Klasördeki dosyaların türe göre gideceği alt klasörler (hiçbir şey taşımaz)"""
    out: dict[str, list[Path]] = {}
    for p in _dosyalar(d):
        u = p.suffix.casefold().lstrip(".")
        if u in ("lnk", "url", "desktop"):       # masaüstü kısayolları yerinde kalır
            continue
        out.setdefault(TUR.get(u, "Diğer"), []).append(p)
    return out


def duzenle(d: Path) -> tuple[int, dict[str, int], list[str]]:
    """Dosyaları türüne göre alt klasörlere taşır → (taşınan, {klasör: sayı}, taşınamayanlar)"""
    tasinan, acilan, kalan, say = [], [], [], {}
    for ad, L in plan(d).items():
        hedef = d / ad
        if not hedef.exists():
            hedef.mkdir()
            acilan.append(hedef)
        for p in L:
            y = _bos_ad(hedef / p.name)
            try:
                shutil.move(str(p), str(y))
            except OSError:
                kalan.append(p.name)        # açık ya da kilitli dosya
                continue
            tasinan.append((p, y))
            say[ad] = say.get(ad, 0) + 1
    if tasinan:
        GERI.ekle(f"{d.name} klasörünü düzenleme", lambda: _geri_tasi(tasinan, acilan))
    return len(tasinan), say, kalan


def adlandir(d: Path, desen: str, uzanti: str = "") -> list[tuple[str, str]]:
    """Klasördeki dosyaları tarih sırasıyla adlandırır: “Tatil” → Tatil 1.jpg, Tatil 2.jpg; {n}, {ad}, {tarih} kullanılabilir"""
    desen = re.sub(r'[\\/:*?"<>|]', "-", desen).strip() or "Dosya"
    if "{" not in desen:
        desen += " {n}"
    secili = {u.strip(" .").casefold() for u in uzanti.split(",") if u.strip()}
    L = [p for p in _dosyalar(d) if (not secili or p.suffix.casefold().lstrip(".") in secili) and p.suffix.casefold() != ".lnk"]
    L.sort(key=lambda p: (p.stat().st_mtime, p.name))
    en = len(str(len(L)))
    yeni, gecici, sonuc = [], [], []
    for i, p in enumerate(L, 1):
        ad = desen.replace("{n}", str(i).zfill(en if en > 1 else 1)).replace("{ad}", p.stem).replace("{tarih}", time.strftime("%Y-%m-%d", time.localtime(p.stat().st_mtime)))
        yeni.append((p, p.with_name(ad + p.suffix)))
    for i, (p, y) in enumerate(yeni):          # önce geçici ada: “2.jpg → 1.jpg” zinciri birbirini ezmesin
        g = p.with_name(f".jarvis-{os.getpid()}-{i}{p.suffix}")
        p.rename(g)
        gecici.append((p, g, y))
    tasinan = []
    for p, g, y in gecici:
        y = _bos_ad(y)
        g.rename(y)
        tasinan.append((p, y))
        sonuc.append((p.name, y.name))

    def geri() -> str:
        ara = [(a, b, b.with_name(f".jarvis-geri-{i}{b.suffix}")) for i, (a, b) in enumerate(tasinan) if b.exists()]
        for _, b, g in ara:
            b.rename(g)
        for a, _, g in ara:
            g.rename(_bos_ad(a))
        return f"{len(ara)} dosyanın eski adını geri verdim."
    if tasinan:
        GERI.ekle(f"{d.name} içindeki dosyaları adlandırma", geri)
    return sonuc


# ------------------------------------------------------------------ arşiv
def zip_yap(p: Path, hedef: Optional[Path] = None) -> Path:
    y = _bos_ad(hedef or p.with_name((p.stem if p.is_file() else p.name) + ".zip"))
    with zipfile.ZipFile(y, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        if p.is_file():
            z.write(p, p.name)
        else:
            for f in sorted(p.rglob("*")):
                if f.is_file() and f != y:
                    z.write(f, f"{p.name}/{f.relative_to(p).as_posix()}")
    return y


def zip_ac(p: Path, hedef: Optional[Path] = None) -> tuple[Path, int]:
    """Arşivi kendi adındaki yeni klasöre açar → (klasör, dosya sayısı). Klasör dışına yazmaya çalışan arşiv açılmaz."""
    ad = re.sub(r"\.(zip|tar|tgz|gz|bz2|xz)$", "", re.sub(r"\.(gz|bz2|xz)$", "", p.name, flags=re.I), flags=re.I) or p.stem
    d = _bos_ad(hedef or p.with_name(ad))
    bos = shutil.disk_usage(p.parent).free
    if zipfile.is_zipfile(p):
        with zipfile.ZipFile(p) as z:
            L = z.infolist()
            if any(x.flag_bits & 1 for x in L):
                raise ValueError("Arşiv parolalı; parolayı arşiv programında girmeniz gerekiyor.")
            if sum(x.file_size for x in L) > bos * .9:
                raise ValueError(f"Açılınca {boyut(sum(x.file_size for x in L))} olacak; diskte o kadar yer yok.")
            for x in L:
                y = (d / x.filename).resolve()
                if d.resolve() not in (y, *y.parents):
                    raise ValueError("Arşiv klasörünün dışına dosya yazmaya çalışıyor; güvenli değil, açmadım.")
            d.mkdir(parents=True)
            z.extractall(d)
    else:
        import tarfile
        if not tarfile.is_tarfile(p):
            raise ValueError("Bu arşiv türünü açamıyorum (zip ve tar açılır; rar ve 7z için 7-Zip kurabilirim).")
        d.mkdir(parents=True)
        with tarfile.open(p) as t:
            t.extractall(d, filter="data")
    ic = list(d.iterdir())
    if len(ic) == 1 and ic[0].is_dir() and ic[0].name.casefold() in (d.name.casefold(), ad.casefold()):     # Proje/Proje/… → Proje/…
        ara = d.with_name(f".jarvis-ac-{os.getpid()}")
        ic[0].rename(ara)
        d.rmdir()
        ara.rename(d)
    return d, sum(1 for f in d.rglob("*") if f.is_file())


# ------------------------------------------------------------------ gezme
def gez(kok: Path, sure: float = 15.0, atla: Iterable[str] = ATLA) -> Iterator[os.DirEntry]:
    """Alt klasörlerdeki dosyalar; süre dolunca durur, açılamayan klasörü geçer"""
    bit, atla = time.time() + sure, set(atla)
    yigin = [str(kok)]
    while yigin and time.time() < bit:
        d = yigin.pop()
        try:
            with os.scandir(d) as it:
                for e in it:
                    try:
                        if e.is_dir(follow_symlinks=False):
                            if e.name.casefold() not in atla and not e.name.startswith("."):
                                yigin.append(e.path)
                        elif e.is_file(follow_symlinks=False):
                            yield e
                    except OSError:
                        continue
        except OSError:
            continue


def buyukler(kok: Path, n: int = 15, sure: float = 15.0) -> list[tuple[int, str]]:
    return heapq.nlargest(n, ((e.stat(follow_symlinks=False).st_size, e.path) for e in gez(kok, sure)))


def klasorler(kok: Path, n: int = 15, sure: float = 20.0) -> list[tuple[int, str]]:
    """Doğrudan alt klasörlerin boyutları, büyükten küçüğe"""
    bit, L = time.time() + sure, []
    alt = [Path(e.path) for e in os.scandir(kok) if e.is_dir(follow_symlinks=False)] if kok.is_dir() else []
    for d in alt:
        kalan = bit - time.time()
        if kalan <= 0:
            break
        L.append((sum(e.stat(follow_symlinks=False).st_size for e in gez(d, kalan, ())), str(d)))
    return sorted(L, reverse=True)[:n]


def _ozet(yol: str, hepsi: bool) -> str:
    h = hashlib.blake2b(digest_size=20)
    with open(yol, "rb") as f:
        while True:
            b = f.read(1 << 20 if hepsi else 1 << 16)
            h.update(b)
            if not hepsi or not b:
                return h.hexdigest()


def kopyalar(kok: Path, sure: float = 25.0, en_az: int = 50_000) -> list[tuple[int, list[str]]]:
    """İçeriği birebir aynı dosyalar: [(boyut, [yollar])], boşa giden yere göre. Yalnız bulur, silmez."""
    bit = time.time() + sure
    boy: dict[int, list[str]] = {}
    for e in gez(kok, sure * .5):
        b = e.stat(follow_symlinks=False).st_size
        if b >= en_az:
            boy.setdefault(b, []).append(e.path)
    out = []
    for b, L in sorted(boy.items(), key=lambda x: -x[0] * (len(x[1]) - 1)):
        if len(L) < 2:
            continue
        if time.time() > bit:
            break
        grup: dict[str, list[str]] = {}
        for hepsi in (False, True):
            aday = [x for g in grup.values() if len(g) > 1 for x in g] if hepsi else L
            grup = {}
            for y in aday:
                try:
                    grup.setdefault(_ozet(y, hepsi), []).append(y)
                except OSError:
                    continue
        out += [(b, g) for g in grup.values() if len(g) > 1]
    return sorted(out, key=lambda x: -x[0] * (len(x[1]) - 1))


def bul(ad: str, kok: Optional[Path] = None, n: int = 20, sure: float = 8.0) -> list[str]:
    """Adında geçen dosya ve klasörler, en yeni önce. Önce Windows'un arama dizini, sonra kullanıcının klasörleri."""
    sozler = sade(ad).split()
    if not sozler:
        return []
    if sys.platform == "win32" and kok is None:
        from . import win
        try:
            L = win.dizinde_ara(ad, n)
            if L:
                return L
        except Exception:
            pass                     # dizin kapalı olabilir: klasörlerde aranır
    kokler = [kok] if kok else list(dict.fromkeys([*(klasor(k) for k in _EV), Path.home()]))
    bulunan: dict[str, float] = {}
    bit = time.time() + sure
    for k in kokler:
        for e in gez(k, bit - time.time()):
            if all(s in sade(e.name) for s in sozler):
                bulunan[e.path] = e.stat(follow_symlinks=False).st_mtime
    return sorted(bulunan, key=lambda y: -bulunan[y])[:n]


# ------------------------------------------------------------------ temizlik
def gecici_yerler() -> list[Path]:
    L = [Path(tempfile.gettempdir())]
    if sys.platform == "win32":
        L.append(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "Temp")
    return [p for p in dict.fromkeys(L) if p.is_dir()]


def _agac(p: Path) -> tuple[int, float]:
    """(toplam bayt, en son değişme)"""
    try:
        if p.is_symlink() or p.is_file():
            s = p.lstat()
            return s.st_size, s.st_mtime
        t, son_ = 0, p.stat().st_mtime
        for d, _, fs in os.walk(p):
            for f in fs:
                try:
                    s = os.lstat(os.path.join(d, f))
                except OSError:
                    continue
                t, son_ = t + s.st_size, max(son_, s.st_mtime)
        return t, son_
    except OSError:
        return 0, time.time()


def gecici_eski(gun: float = 2.0) -> list[tuple[Path, int]]:
    """Son iki gündür dokunulmamış geçici dosyalar. Çalışan programların açtığı klasörler (_MEI…) ve Jarvis'inkiler sayılmaz."""
    once, out = time.time() - gun * 86400, []
    for k in gecici_yerler():
        try:
            L = list(k.iterdir())
        except OSError:
            continue
        for p in L:
            if p.name.startswith(("_MEI", "jarvis", ".X", "systemd", "snap")):
                continue
            b, z = _agac(p)
            if z < once:
                out.append((p, b))
    return out


def temizle(L: list[tuple[Path, int]]) -> int:
    """Silinebilenleri siler → boşalan bayt (kullanımdaki dosyalar atlanır)"""
    top = 0
    for p, b in L:
        try:
            shutil.rmtree(p) if p.is_dir() and not p.is_symlink() else p.unlink()
            top += b
        except OSError:
            continue
    return top
