"""PC kontrolünün ortak kuralları: ekrandaki yerler, pencere düzenleri, ad eşleştirme, geri alma. Saf mantık, her sistemde aynı."""

from __future__ import annotations

import difflib
import math
import re
import threading
import time
from typing import Callable, Iterable, Optional

Kutu = tuple[int, int, int, int]   # x, y, genişlik, yükseklik
Alan = tuple[int, int, int, int]   # sol, üst, sağ, alt (görev çubuğu hariç)

_TR = str.maketrans({"İ": "i", "I": "ı", "’": "'", "`": "'", "´": "'"})
_SADE = str.maketrans("ışğüöçâîû", "isguocaiu")


def kucuk(s: object) -> str:
    return re.sub(r"\s+", " ", str(s or "").translate(_TR).lower().replace("i̇", "i")).strip()


def sade(s: object) -> str:
    """Karşılaştırma için: küçük harf, Türkçe harfler sadeleşmiş, yalnız harf ve rakam"""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", kucuk(s).translate(_SADE)).split())


# ------------------------------------------------------------------ yerler
B3 = 1 / 3
YER: dict[str, tuple[float, float, float, float]] = {
    "full": (0, 0, 1, 1), "left": (0, 0, .5, 1), "right": (.5, 0, .5, 1), "top": (0, 0, 1, .5), "bottom": (0, .5, 1, .5),
    "top_left": (0, 0, .5, .5), "top_right": (.5, 0, .5, .5), "bottom_left": (0, .5, .5, .5), "bottom_right": (.5, .5, .5, .5),
    "left_third": (0, 0, B3, 1), "center_third": (B3, 0, B3, 1), "right_third": (2 * B3, 0, B3, 1),
    "left_two_thirds": (0, 0, 2 * B3, 1), "right_two_thirds": (B3, 0, 2 * B3, 1), "center": (1 / 6, .1, 2 * B3, .8),
}
YER_AD = {"full": "tam ekran", "left": "solda", "right": "sağda", "top": "üstte", "bottom": "altta", "top_left": "sol üstte",
          "top_right": "sağ üstte", "bottom_left": "sol altta", "bottom_right": "sağ altta", "left_third": "sol üçte birde",
          "center_third": "orta üçte birde", "right_third": "sağ üçte birde", "left_two_thirds": "solda, ekranın üçte ikisinde",
          "right_two_thirds": "sağda, ekranın üçte ikisinde", "center": "ortada"}
_YER_RE = [(re.compile(p), y) for p, y in [
    (r"(sol|left).*(üçte (iki|2)|two.?thirds)|üçte (iki|2).*sol", "left_two_thirds"),
    (r"(sağ|right).*(üçte (iki|2)|two.?thirds)|üçte (iki|2).*sağ", "right_two_thirds"),
    (r"(sol|left).*(üçte|third)", "left_third"), (r"(sağ|right).*(üçte|third)", "right_third"),
    (r"(orta|cent|mid).*(üçte|third)", "center_third"),
    (r"(üst|yukarı|top|upper).*(sol|left)|(sol|left).*(üst|yukarı|top|upper)", "top_left"),
    (r"(üst|yukarı|top|upper).*(sağ|right)|(sağ|right).*(üst|yukarı|top|upper)", "top_right"),
    (r"(alt|aşağı|bottom|lower).*(sol|left)|(sol|left).*(alt|aşağı|bottom|lower)", "bottom_left"),
    (r"(alt|aşağı|bottom|lower).*(sağ|right)|(sağ|right).*(alt|aşağı|bottom|lower)", "bottom_right"),
    (r"\bsol|left", "left"), (r"\bsağ|right", "right"), (r"\bort|center|centre|middle|merkez", "center"),
    (r"\büst|yukarı|top", "top"), (r"\balt|aşağı|bottom", "bottom"), (r"\btam|full|bütün|kapla|maximi[sz]e|büyük", "full")]]


def yer_bul(s: object) -> Optional[str]:
    """“sol üste”, “sağ üçte bire”, “ortaya”, “top-left” → YER anahtarı"""
    k = kucuk(s).replace("-", " ").replace("_", " ")
    if k.replace(" ", "_") in YER:
        return k.replace(" ", "_")
    return next((y for rx, y in _YER_RE if rx.search(k)), None)


def kutu(yer: str, alan: Alan) -> Kutu:
    """Yerin ekrandaki dikdörtgeni; komşu pencereler arasında boşluk ya da taşma kalmaz. Çok geniş ekranda “orta” tam boy
    yarım ekrandır: bu ekranlarda ortaya alınan pencere asıl çalışma penceresidir."""
    l, t, r, b = alan
    W, H = r - l, b - t
    fx, fy, fw, fh = (.25, 0, .5, 1) if yer == "center" and W > H * 2.1 else YER[yer]
    x1, y1, x2, y2 = (round(W * fx), round(H * fy), round(W * (fx + fw)), round(H * (fy + fh)))
    return l + x1, t + y1, x2 - x1, y2 - y1


def duzen(ad: str, n: int, alan: Alan) -> list[Kutu]:
    """n pencerenin düzeni: columns (yan yana), rows (alt alta), grid, main (biri büyük, ötekiler yanında), cascade"""
    l, t, r, b = alan
    W, H = r - l, b - t
    genis = W > H * 2.1
    if n < 1:
        return []
    if n == 1:
        return [kutu("center" if genis else "full", alan)]
    if ad == "cascade":
        w, h = round(W * (.5 if genis else .62)), round(H * .74)
        dx, dy = min(44, (W - w) // max(1, n - 1)), min(40, (H - h) // max(1, n - 1))
        return [(l + dx * i, t + dy * i, w, h) for i in range(n)]
    if ad == "main":
        if genis and n > 2:          # ana pencere ortada, ötekiler iki yanda üst üste
            sag, sol = [i for i in range(1, n) if i % 2], [i for i in range(1, n) if not i % 2]
            out: list[Kutu] = [kutu("center", alan)] * n
            for L, x1, x2 in ((sol, 0, round(W * .25)), (sag, round(W * .75), W)):
                for k, i in enumerate(L):
                    y1, y2 = round(H * k / len(L)), round(H * (k + 1) / len(L))
                    out[i] = (l + x1, t + y1, x2 - x1, y2 - y1)
            return out
        a = round(W * .6)
        return [(l, t, a, H)] + [(l + a, t + round(H * k / (n - 1)), W - a, round(H * (k + 1) / (n - 1)) - round(H * k / (n - 1)))
                                 for k in range(n - 1)]
    if ad == "rows" and n <= 3:
        cols = 1
    elif ad == "columns" and n <= (5 if genis else 3):
        cols = n
    else:                            # ızgara: pencereler yaklaşık 16:10 kalsın
        cols = min(range(1, n + 1), key=lambda c: abs(math.log(W / c / max(1, H / math.ceil(n / c)) / 1.6)))
    rows = math.ceil(n / cols)
    out = []
    for i in range(n):
        y = i // cols
        say = n - y * cols if y == rows - 1 else cols     # son satırdaki pencereler satırı doldurur
        x = i - y * cols
        x1, x2, y1, y2 = round(W * x / say), round(W * (x + 1) / say), round(H * y / rows), round(H * (y + 1) / rows)
        out.append((l + x1, t + y1, x2 - x1, y2 - y1))
    return out


# ------------------------------------------------------------------ ad eşleştirme
# söylenen ad → süreç adında aranacaklar (Türkçe Windows'ta pencere başlığı başka olabiliyor)
SUREC = {
    "tarayici": "chrome msedge firefox brave opera vivaldi chromium", "internet": "chrome msedge firefox brave opera chromium", "krom": "chrome",
    "google chrome": "chrome", "chrome": "chrome chromium", "edge": "msedge", "microsoft edge": "msedge", "mozilla": "firefox",
    "vs code": "code", "vscode": "code", "visual studio code": "code", "kod editoru": "code", "dosya gezgini": "explorer nautilus thunar pcmanfm nemo dolphin",
    "gezgin": "explorer nautilus thunar pcmanfm", "klasor": "explorer nautilus thunar pcmanfm", "dosyalar": "explorer nautilus thunar pcmanfm",
    "not defteri": "notepad mousepad gedit", "hesap makinesi": "calculator calc gnome-calculator galculator", "gorev yoneticisi": "taskmgr gnome-system-monitor",
    "ayarlar": "systemsettings", "terminal": "windowsterminal cmd powershell xterm foot kitty", "komut istemi": "cmd", "word": "winword", "excel": "excel",
    "powerpoint": "powerpnt", "sunum": "powerpnt impress", "paint": "mspaint", "fotograflar": "photos", "muzik": "spotify", "spotifay": "spotify",
    "vatsap": "whatsapp", "diskord": "discord", "yutup": "youtube", "arduino": "arduino", "obs": "obs64 obs", "epic games": "epicgameslauncher",
}


def _govde(q: str) -> list[str]:
    """Söylenen adın olası yalın hâlleri: “defterini” → defterini, defteri; “chromeu” → chromeu, chrome"""
    out = [q]
    m = re.match(r"^(.*?)'[a-zçğıöşü]*$", q)
    if m and len(m.group(1)) > 1:
        out.insert(0, m.group(1))
    m = re.match(r"^(.{3,}?)(?:n[ıiuü]n|[ıiuü]n|n?[dt][ae]n?|[ny]?[ıiuüae])$", q)
    if m:
        out += [q[:-k] for k in range(1, len(q) - len(m.group(1)) + 1) if re.fullmatch(r"n[ıiuü]n|[ıiuü]n|n?[dt][ae]n?|[ny]?[ıiuüae]", q[-k:])]
    out += [x[:-1] + {"ğ": "k", "b": "p", "c": "ç", "d": "t"}[x[-1]] for x in out if len(x) > 3 and x[-1] in ("ğ" if x == q else "ğbcd")]
    return list(dict.fromkeys(out))


def esle(q: object, baslik: object, surec: object = "") -> tuple[float, str]:
    """Söylenen ad bu pencereye ne kadar uyuyor (0-1) ve adın uyan yalın hâli (“chromeu” → “chrome”)"""
    t, s = sade(baslik), sade(re.sub(r"\.exe$", "", str(surec or ""), flags=re.I)).replace(" ", "")
    enler = (0.0, "")
    for ham in _govde(kucuk(q)):
        k, en = sade(ham), 0.0
        if not k:
            continue
        for p in SUREC.get(k, k if " " not in k else "").split():
            if p == s:
                en = max(en, 1.0)
            elif len(p) > 2 and (s.startswith(p) or p in t.split()):
                en = max(en, .92)
        if t and (t == k or re.search(rf"(?:^| ){re.escape(k)}(?: |$)", t)):
            en = max(en, .97 if t.startswith(k) or t.endswith(k) else .9)
        elif len(k) > 3 and (k in t or k.replace(" ", "") in s):
            en = max(en, .8)
        else:
            r = max([difflib.SequenceMatcher(None, k, x).ratio() for x in {s, *t.split()} if len(x) > 2 and len(k) > 3] or [0])
            if r > .8:
                en = max(en, r * .85)
        if en > enler[0] + 1e-9:
            enler = (en, ham)
    return enler


def benzer(q: object, baslik: object, surec: object = "") -> float:
    return esle(q, baslik, surec)[0]


def sec(q: object, adaylar: Iterable, ad: Callable, esik: float = .6):
    """Adaylardan söylenen ada en çok uyan (eşitlikte ilk gelen: en üstteki pencere)"""
    en, puan = None, 0.0
    for a in adaylar:
        x = ad(a)
        p = benzer(q, *x) if isinstance(x, tuple) else benzer(q, x)
        if p > puan + 1e-9:
            en, puan = a, p
    return en if puan >= esik else None


# ------------------------------------------------------------------ geri alma
class Geri:
    """Jarvis'in PC'de değiştirdikleri (pencere yeri, ses, tema, taşınan dosyalar…) “geri al” ile eski hâline döner."""

    def __init__(self, en_cok: int = 20):
        self._l: list[tuple[float, str, Callable[[], Optional[str]]]] = []
        self._n, self._kilit = en_cok, threading.Lock()

    def ekle(self, ne: str, fn: Callable[[], Optional[str]]):
        with self._kilit:
            self._l = self._l[-(self._n - 1):] + [(time.time(), ne, fn)]

    def son(self, sn: float = 1e9) -> str:
        with self._kilit:
            return self._l[-1][1] if self._l and time.time() - self._l[-1][0] <= sn else ""

    def al(self) -> str:
        with self._kilit:
            if not self._l:
                return ""
            _, ne, fn = self._l.pop()
        return fn() or f"Geri aldım: {ne}."

    def temizle(self):
        with self._kilit:
            self._l.clear()


GERI = Geri()


# ------------------------------------------------------------------ yazı
def boyut(n: float) -> str:
    for b in ("bayt", "KB", "MB", "GB", "TB"):
        if n < 1024 or b == "TB":
            return f"{n:.0f} {b}" if b == "bayt" or n >= 100 else f"{n:.1f} {b}".replace(".", ",")
        n /= 1024
    return ""


def sure_yaz(sn: float) -> str:
    sn = int(max(0, sn))
    return f"{sn // 3600}:{sn % 3600 // 60:02d}:{sn % 60:02d}" if sn >= 3600 else f"{sn // 60}:{sn % 60:02d}"


def sure_soz(sn: float) -> str:
    sn = int(round(max(0, sn)))
    if sn < 60:
        return f"{sn} saniye"
    d, s = divmod(round(sn / 60), 60)[::-1]
    return " ".join(x for x in (f"{s} saat" if s else "", f"{d} dakika" if d else "") if x)
