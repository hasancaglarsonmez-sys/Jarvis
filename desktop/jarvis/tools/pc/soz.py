"""Windows'a doğrudan verilen Türkçe sözler: “chrome'u sola al”, “sesi kulaklığa ver”, “10 dakika sonra bilgisayarı kapat”.
Kurallar arayüzle ortaktır (ui/static/js/pc-rules.json); eşleşen söz yapay zekâya gitmeden, internet olmadan da yapılır."""

from __future__ import annotations

import json
import logging
import re
from functools import lru_cache
from pathlib import Path
from typing import Callable, Optional

from ...agent import osvoice
from ..registry import ToolResult, registry
from . import arka
from .ortak import GERI, _govde, esle, kucuk, yer_bul

log = logging.getLogger("jarvis.pc")
DOSYA = Path(__file__).resolve().parents[2] / "ui" / "static" / "js" / "pc-rules.json"

# ------------------------------------------------------------------ sayı sözcükleri (js/pc-voice.js ile aynı)
_BIR = {"bir": 1, "iki": 2, "üç": 3, "dört": 4, "beş": 5, "altı": 6, "yedi": 7, "sekiz": 8, "dokuz": 9}
_ON = {"on": 10, "yirmi": 20, "otuz": 30, "kırk": 40, "elli": 50, "altmış": 60, "yetmiş": 70, "seksen": 80, "doksan": 90, "yüz": 100}
_EK = {**{k + e: (v, e) for k, v in {**_BIR, **_ON}.items() if k not in ("bir", "on") for e in ("e", "a", "ye", "ya")}, "dörde": (4, "e")}
_OLCU = {"saniye", "sn", "dakika", "dk", "saat", "gün"}


def rakam(s: str) -> str:
    """“yüzde yirmi beş” → “yüzde 25”, “bir buçuk saat” → “90 dakika”, “ikiye” → “2ye”. Yalnız başına “bir” ve “altı” ölçü yoksa kalır."""
    w, out, i = s.split(" "), [], 0
    while i < len(w):
        top, j, ek = 0, i, ""
        while j < len(w) and not ek:
            v, e = _EK.get(w[j], (_ON.get(w[j]) or _BIR.get(w[j]), ""))
            if v is None or (j > i and (v >= 100 or (v >= 10 and top % 100) or top % 10)):
                break
            top, j, ek = top + v, j + 1, e
        sonra = w[j] if j < len(w) else ""
        if j > i and not (j == i + 1 and w[i] in ("bir", "altı") and sonra not in _OLCU and sonra != "buçuk"):
            if sonra == "buçuk" and j + 1 < len(w) and w[j + 1] in ("saat", "dakika", "dk"):
                out += [str(top * 60 + 30), "dakika" if w[j + 1] == "saat" else "saniye"]
                i = j + 2
                continue
            out.append(str(top) + ek)
            i = j
            continue
        if w[i] in ("yarım", "çeyrek") and i + 1 < len(w) and w[i + 1] in ("saat", "dakika", "dk"):
            out += ["30" if w[i] == "yarım" else "15", "dakika" if w[i + 1] == "saat" else "saniye"]
            i += 2
            continue
        m = re.fullmatch(r"(\d+)", w[i])
        if m and i + 2 < len(w) and w[i + 1] == "buçuk" and w[i + 2] in ("saat", "dakika", "dk"):
            out += [str(int(w[i]) * 60 + 30), "dakika" if w[i + 2] == "saat" else "saniye"]
            i += 3
            continue
        out.append(w[i])
        i += 1
    return " ".join(out)


@lru_cache(maxsize=1)
def _veri() -> dict:
    d = json.loads(DOSYA.read_text(encoding="utf-8"))

    def ac(s: str) -> str:
        for _ in range(4):
            s = re.sub(r"\{([A-Z]+)\}", lambda m: d["vars"].get(m.group(1), m.group(0)), s)
        return s
    return {**d, "fiil": set(d["fiil"].split()), "rules": [{**r, "rx": re.compile(ac(r["re"]))} for r in d["rules"]]}


_KIP = re.compile(r"(.+?)(?:y?[ıiuü]n(?:[ıiuü]z)?|y?[ae]l[ıi]m|y?[ıiuü]ver)")
_RICA = re.compile(r"m[ae]n[ıi] (?:istiyorum|rica ediyorum|rica ederim)$")


def emir(s: str) -> str:
    """Son sözcük emir kipine döner: “sesi kısalım” → “sesi kıs”, “kaydeder misin” (sadeleşince “kayded”) → “kaydet”"""
    F, r = _veri()["fiil"], _RICA.sub("", s)
    if r.rpartition(" ")[2] in F:
        return r
    on, _, f = s.rpartition(" ")
    m = _KIP.fullmatch(f)
    for k in (f, m.group(1)) if m else (f,):
        v = next((x for x in (k, k[:-1] + "t" if k.endswith("d") else "", *(k + u for u in "aeıiuüy")) if x in F), "")
        if v:
            return f"{on} {v}".strip()
    return s


def sadelestir(text: str) -> str:
    return emir(rakam(osvoice.normalize(text)))


def _saniye(s: str) -> int:
    m = re.match(r"(\d+)\s*(\S+)", s)
    return int(m.group(1)) * (3600 if m.group(2).startswith("saa") else 60 if m.group(2)[0] == "d" else 1) if m else 0


def _ham(s: str, text: str) -> str:
    """Sadeleşmiş parçanın söylendiği/yazıldığı hâli (büyük harf ve noktalama korunur)"""
    W, hedef = [(m.start(), m.end(), rakam(osvoice.normalize(m.group()))) for m in re.finditer(r"\S+", text)], s.split(" ")
    for i in range(len(W)):
        for j in range(len(W), i, -1):
            if [x for _, _, n in W[i:j] for x in n.split(" ") if x] == hedef and W[i][2] and W[j - 1][2]:
                return text[W[i][0]:W[j - 1][1]].strip("“”\"")
    return s


def _tur(arac: str, ad: str, v: str):
    """Metin değeri aracın beklediği türe çevirir"""
    t = registry.tools.get(arac)
    tip = ((t.parameters.get("properties") or {}).get(ad) or {}).get("type") if t else None
    if tip in ("integer", "number"):
        return int(float(v or 0))
    return v


def parse(text: str, has: dict[str, Callable], faz: Optional[int] = None, uzak: bool = False) -> Optional[dict]:
    """Söz bir PC komutuysa {"is": araç, "a": alanlar, "say": yanıt}; değilse None.
    has: koşulların denetimi; ad soranlar adın yalın hâlini de döndürebilir (“chromeu” → “chrome”).
    faz 1: Jarvis'in kendi ekran komutlarından önce bakılanlar, 2: kalanlar, None: hepsi. uzak: söz telefondan geldi; öndeki programla
    ilgili komutlar (“aşağı kaydır”, “pencereleri düzenle”) telefonun kendi ekranından sonra denenir."""
    s = sadelestir(text)
    if not s or len(s) > 110:
        return None
    for r in _veri()["rules"]:
        if faz and (faz == 1) != bool(r.get("once") and not (uzak and r.get("need") == "arka")):
            continue
        m = r["rx"].fullmatch(s)
        if not m:
            continue
        g = [x for x in m.groups() if x is not None]

        def doldur(v: str):
            v, _, cevir = v.partition("|")
            v = re.sub(r"\$(\d)", lambda k: g[int(k.group(1)) - 1] if int(k.group(1)) <= len(g) else "", v).strip()
            return yer_bul(v) if cevir == "yer" else str(_saniye(v)) if cevir == "sn" else _ham(v, text) if cevir == "ham" else v
        need, tamam = r.get("need") or [], True
        for n in [need] if isinstance(need, str) else need:
            ne, _, kim = n.partition(":")
            var = has[ne](doldur(kim)) if ne in has else False
            if not var:
                tamam = False
                break
            if isinstance(var, str) and kim[1:].isdigit():
                g[int(kim[1:]) - 1] = var
        if not tamam:
            continue
        a = {k: [doldur(x) for x in v] if isinstance(v, list) else doldur(v) for k, v in (r.get("a") or {}).items()}
        if any(v is None for v in a.values()):           # “şuraya al”: tanınan bir ekran yeri değil
            continue
        return {"is": r["is"], "a": {k: v if isinstance(v, list) else _tur(r["is"], k, v) for k, v in a.items()}, "say": doldur(r["say"]) if r.get("say") else ""}
    return None


_AYIR = re.compile(r"\s*(?:,|;|\bve sonra\b|\bsonra da\b|\bardından\b|\bsonra\b|\bve\b|\bbir de\b)\s*", re.I)


def coz(text: str, has: dict, faz: Optional[int] = None, uzak: bool = False) -> list[dict]:
    """Tek komut ya da “…, … ve …” ile sıralanmış komutlar. Parçalardan biri tanınmazsa hiçbiri yapılmaz."""
    a = parse(text, has, faz, uzak)
    if a or faz == 1:
        return [a] if a else []
    L = [p for p in _AYIR.split(text.strip().rstrip(".!?")) if p.strip()]
    if not 2 <= len(L) <= 6:
        return []
    out = []
    for p in L:
        a = parse(p, has)
        if a is None:
            return []
        out.append(a)
    return out


# işin içinde onay soran eylemler (ötekiler aracın confirm_if kuralındadır)
_SORAN = {"app_manager": {"install", "uninstall", "update_all", "kill"}, "file_tasks": {"organize", "rename", "empty_bin", "clean_temp"}}


def sorar(text: str) -> bool:
    """Bu söz yapılırken kullanıcıya sorulur mu (kapatma, kurma, silme…)? Kendiliğinden çalışan dallar baştan onaylansın diye."""
    hep = dict.fromkeys(("arka", "pencere", "uygulama", "ses", "aygit", "paket", "medya", "calar", "geri"), lambda q: q or True)
    for a in coz(text, hep):
        t = registry.tools.get(a["is"])
        if a["a"].get("action") in _SORAN.get(a["is"], ()) or (t is not None and t.confirm_if is not None and t.confirm_if(a["a"])):
            return True
    return False


# ------------------------------------------------------------------ gerçekte var mı
def _yalin(q: str, adaylar, esik: float) -> str:
    """Söylenen ada uyan biri varsa adın yalın hâli"""
    return max((esle(q, *a) for a in adaylar), default=(0, ""), key=lambda x: x[0] if x[0] >= esik else 0)[1] if any(esle(q, *a)[0] >= esik for a in adaylar) else ""


def varmi() -> dict[str, Callable]:
    """Kuralların koşulları, PC'nin o anki durumundan. Pencere listesi bir söz boyunca bir kez okunur."""
    B, saklanan = arka.B, {}

    def pencereler():
        if "p" not in saklanan:
            saklanan["p"] = [(w.title, w.process) for w in B.pencereler()] + [("jarvis",)]
        return saklanan["p"]

    def pencere(q: str) -> str:
        return _yalin(q, pencereler(), .78)

    def uygulama(q: str) -> str:
        v = pencere(q)
        if v:
            return v
        from ..computer.tools import app_index
        D = app_index()
        return max(((D.resolve(k)[2], -i, k) for i, k in enumerate(_govde(kucuk(q)))), default=(0, 0, ""))[2] if D.resolve(q)[2] >= .84 else ""

    def ses(q: str) -> str:
        m = re.match(r"(müzik|müziğ|şarkı|parça|oyun|video|film|tarayıcı)", kucuk(q))
        return m.group(1).replace("ğ", "k") if m else pencere(q) or _yalin(q, [(s["ad"], s["ad"]) for s in B.ses_oturumlari()], .78)

    def aygit(q: str) -> bool:
        from .sistem import aygit_bul
        return aygit_bul(q, B.ses_aygitlari()) is not None

    def medya(_: str) -> bool:
        m = B.medya()
        return bool(m and m.get("caliyor"))

    def calar(_: str) -> bool:
        return bool(B.medya())

    def etiket(_: str) -> bool:
        from .araclar import etiketler
        return etiketler()

    def paket(q: str) -> str:
        return next((k for k in _govde(kucuk(q)) if k in B.PAKET), "")
    return {"arka": lambda _: not B.jarvis_onde(), "pencere": pencere, "uygulama": uygulama, "ses": ses, "aygit": aygit, "paket": paket, "medya": medya, "calar": calar,
            "etiket": etiket, "geri": lambda _: bool(GERI.son(900))}


async def hazirla(text: str, faz: Optional[int] = None, uzak: bool = False) -> list[dict]:
    """Söz → yapılacak işler; PC komutu değilse (ya da bu sistemde PC araçları yoksa) []"""
    if arka.B is None or not str(text or "").strip():
        return []
    try:
        L = await registry.on_computer(coz, text, varmi(), faz, uzak)
    except Exception:
        log.exception("PC sözü çözülemedi")
        return []
    return L if all((t := registry.tools.get(a["is"])) and t.available() for a in L) else []


async def uygula(L: list[dict], ctx=None) -> ToolResult:
    son, soz = None, []
    for a in L:
        son = await registry.call(a["is"], a["a"], ctx)
        soz.append(a["say"] if son.ok and a["say"] else son.text.removeprefix("HATA: ").split("\n")[0])
        if not son.ok:
            break
    return ToolResult(text=" ".join(soz), ok=son.ok, data=son.data, images=son.images)


async def yap(text: str, ctx=None, faz: Optional[int] = None) -> Optional[ToolResult]:
    L = await hazirla(text, faz, getattr(ctx, "source", "") == "ios")
    return await uygula(L, ctx) if L else None
