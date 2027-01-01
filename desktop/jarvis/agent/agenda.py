"""Ajanda: kalıcı hatırlatmalar. Jarvis kapanıp açılınca kaybolmaz, saati kaçan söylenir, tekrarlayanlar kendini kurar.
Telefon eşi: ui/static/js/agenda.js — zaman sözleri iki tarafta aynı anlaşılır (tests/fixtures/when_cases.json)."""

from __future__ import annotations

import asyncio
import calendar
import datetime as dt
import json
import logging
import re
import secrets
import time
from pathlib import Path
from typing import Any, Optional

from .osvoice import lower_tr

log = logging.getLogger("jarvis.agenda")

REPEATS = {"daily": "her gün", "weekdays": "hafta içi her gün", "weekly": "her hafta", "monthly": "her ay"}
WEEK = ["pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi", "pazar"]      # datetime.weekday() sırası
MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]
NUM = {"yarım": .5, "bir": 1, "iki": 2, "üç": 3, "dört": 4, "beş": 5, "altı": 6, "yedi": 7, "sekiz": 8, "dokuz": 9,
       "on": 10, "on bir": 11, "on iki": 12, "on beş": 15, "yirmi": 20, "otuz": 30, "kırk": 40, "kırk beş": 45}
WAKE = "Uyanma vakti"
BRIEF = "brief"         # saati gelince hatırlatma yerine günlük brifing verilir
LATE_S = 120.0          # bundan eski: Jarvis kapalıyken kaçmış sayılır
_long = lambda keys: "|".join(sorted(keys, key=len, reverse=True))     # noqa: E731
_N = r"(\d+(?:[.,]\d+)?|" + _long(NUM) + ")"
_S, _E, _SUF = "(?<![a-zçğıöşü0-9])", "(?![a-zçğıöşü0-9])", "(?:'?(?:de|da|te|ta|e|a|ye|ya))?"
_UNIT = {"sn": 1, "saniye": 1, "dk": 60, "dakika": 60, "sa": 3600, "saat": 3600, "gün": 86400, "hafta": 7 * 86400}
_PART = "(sabah|öğleden sonra|öğleden önce|öğlen|öğle|ikindi|akşamüstü|akşam|gece)(?:leyin|a|e)?"
_DAYS = "pazartesi|salı|çarşamba|perşembe|cumartesi|cuma|pazar"
_SPAN = re.compile(rf"{_S}{_N}( buçuk)? ?(saniye|sn|dakika|dk|saat|sa|gün|hafta)(?: {_N} ?(dakika|dk))? (?:sonra(?:ya)?|içinde){_E}")
_ISO = re.compile(r"(\d{4})-(\d\d?)-(\d\d?)(?:[t ]+(\d\d?)[:.](\d\d)(?::\d\d)?)?")
_DMY = re.compile(r"(?<!\d)(\d\d?)[./](\d\d?)(?:[./](\d{4}))(?: (?:saat )?(\d\d?)[:.](\d\d))?")
_DAY = re.compile(rf"{_S}(bugün|yarın|öbür gün|ertesi gün|(?:haftaya |önümüzdeki |bu )?(?:{_DAYS})(?: günü)?){_E}")
_HM = re.compile(rf"{_S}(?:{_PART} )?(?:saat )?(\d\d?)[:.](\d\d){_SUF}{_E}")
_HALF = re.compile(rf"{_S}(?:{_PART} )?(?:saat )?(\d\d?|{_long([k for k, v in NUM.items() if 1 <= v <= 12])}) buçuk(?:ta|a)?{_E}")
_HOUR = re.compile(rf"{_S}(?:{_PART} (?:saat )?(\d\d?)(?:'?(?:de|da|te|ta|e|a|ye|ya))?|saat (\d\d?)(?:'?(?:de|da|te|ta|e|a|ye|ya))?|(\d\d?)'?(?:de|da|te|ta)){_E}")
# yazıyla saat ("yarın sekizde"); tek başına "bir", "onda", "ikide bir", "üçte biri" saat sayılmaz
_HOURW = {"bir": 1, "iki": 2, "üç": 3, "dört": 4, "beş": 5, "altı": 6, "yedi": 7, "sekiz": 8, "dokuz": 9, "on": 10,
          "on bir": 11, "on iki": 12, "on üç": 13, "on dört": 14, "on beş": 15, "on altı": 16, "on yedi": 17,
          "on sekiz": 18, "on dokuz": 19, "yirmi": 20, "yirmi bir": 21, "yirmi iki": 22, "yirmi üç": 23}
_HW, _HEK = "(" + _long(_HOURW) + ")", "'?(?:de|da|te|ta|ye|ya|e|a)"
_WORD = re.compile(rf"{_S}(?:{_PART} (?:saat {_HW}(?:{_HEK})?|{_HW}(?:{_HEK}| ?$))|saat {_HW}(?:{_HEK})?|{_HW}'?(?:de|da|te|ta)){_E}"
                   "(?! (?:bir|biri|birini|iki|ikisi|üç|üçü|dört))")
_PART_RE = re.compile(rf"{_S}{_PART}{_E}")
_EVERY = re.compile(rf"{_S}(her gün|hergün|hafta içi(?: her gün)?|her hafta|her ay|her (?:sabah|akşam|gece|öğlen)|her (?:{_DAYS})(?: günü)?){_E}")
_HOURS = {"sabah": 8, "öğleden önce": 10, "öğle": 12, "öğlen": 12, "ikindi": 16, "öğleden sonra": 15, "akşamüstü": 18,
          "akşam": 19, "gece": 22}


def _low(s: Any) -> str:
    return " ".join(re.sub("[’`´]", "'", lower_tr(str(s or ""))).split())


def _num(s: str) -> float:
    return NUM[s] if s in NUM else float(s.replace(",", "."))


def _turn(h: int, part: str) -> int:
    """"akşam 8" → 20, "gece 1" → 1, "sabah 7" → 7"""
    if not part:
        return h
    if part in ("sabah", "öğleden önce"):
        return h % 24
    if part == "gece":
        return h + 12 if 6 <= h < 12 else h % 24
    return h + 12 if h < 12 and not (part.startswith("öğle") and h >= 10) else h


def parse_when(text: str, now: Optional[float] = None, morning: bool = False) -> Optional[dict]:
    """Zaman sözü → {"at": epoch sn, "repeat", "rest"} ya da None. "yarın 9'da dişçi" → yarın 09:00, rest "dişçi"."""
    now = time.time() if now is None else now
    base, t, repeat = dt.datetime.fromtimestamp(now), f" {_low(text)} ", ""
    today = base.replace(hour=0, minute=0, second=0, microsecond=0)

    def cut(m: re.Match):
        nonlocal t
        t = f" {' '.join((t[:m.start()] + ' ' + t[m.end():]).split())} "

    def done(at: float) -> dict:
        return {"at": round(at), "repeat": repeat, "rest": t.strip()}

    m = _SPAN.search(t)
    if m:
        s = (_num(m[1]) + (.5 if m[2] else 0)) * _UNIT[m[3]] + (_num(m[4]) * 60 if m[4] else 0)
        cut(m)
        return done(now + s) if s > 0 else None
    day: Optional[dt.datetime] = None
    fixed, part, wd = False, "", -1
    m = _EVERY.search(t)
    if m:
        w = m[1]
        if re.match("^her (sabah|akşam|gece|öğlen)", w):
            repeat, part = "daily", w[4:]
        elif w.startswith("hafta içi"):
            repeat = "weekdays"
        elif w.endswith("ay"):
            repeat = "monthly"
        elif w in ("her gün", "hergün"):
            repeat = "daily"
        else:
            repeat = "weekly"
        g = re.fullmatch(rf"her ({_DAYS})(?: günü)?", w)
        if g:
            wd = WEEK.index(g[1])
        cut(m)
        if part:
            t = f" {part}{t}"
    try:
        m = _ISO.search(t)
        if m:
            day, fixed = dt.datetime(int(m[1]), int(m[2]), int(m[3])), True
        else:
            m = _DMY.search(t)
            if m:
                day, fixed = dt.datetime(int(m[3]), int(m[2]), int(m[1])), True
        if m:
            cut(m)
            if m[4]:
                return done(day.replace(hour=int(m[4]), minute=int(m[5])).timestamp())
    except ValueError:
        return None
    if not fixed:
        m = _DAY.search(t)
        if m:
            w, fixed = re.sub(" günü$", "", m[1]), True
            cut(m)
            if w == "bugün":
                day = today
            elif w in ("yarın", "ertesi gün"):
                day = today + dt.timedelta(days=1)
            elif w == "öbür gün":
                day = today + dt.timedelta(days=2)
            else:
                far = w.startswith("haftaya")
                add = (WEEK.index(re.sub("^(haftaya|önümüzdeki|bu) ", "", w)) - base.weekday()) % 7
                day = today + dt.timedelta(days=add + 7 if far or not add else add)
    h: Optional[int] = None
    mi, sure = 0, False
    m = _HM.search(t)
    if m:
        part, h, mi = m[1] or part, int(m[2]), int(m[3])
        sure = bool(m[1]) or h > 12 or len(m[2]) == 2
    elif (m := _HALF.search(t)):
        part, h, mi = m[1] or part, int(_num(m[2])), 30
        sure = bool(m[1]) or h > 12
    elif (m := _HOUR.search(t)):
        part, h = m[1] or part, int(m[2] or m[3] or m[4])
        sure = bool(m[1]) or h > 12
    elif (m := _WORD.search(t)) and (not m[5] or m[5] not in ("bir", "iki", "on") or fixed or wd >= 0 or repeat):
        part, h = m[1] or part, _HOURW[m[2] or m[3] or m[4] or m[5]]
        sure = bool(m[1]) or h > 12
    elif (m := _PART_RE.search(t)):
        h, sure, part = _HOURS[m[1]], True, ""
    if m:
        cut(m)
    if part and h is not None:
        h, sure = _turn(h, part), True
    if h is None:
        if not fixed and wd < 0 and not repeat:
            return None
        h, sure = 9, True
    if h > 24 or mi > 59:
        return None
    h = 0 if h == 24 else h

    def at(d: dt.datetime, hh: int) -> float:
        return d.replace(hour=hh, minute=mi).timestamp()

    if wd >= 0:
        h = h + 12 if not sure and h < 7 else h
        add = (wd - base.weekday()) % 7
        if not add and at(today, h) <= now:
            add = 7
        return done(at(today + dt.timedelta(days=add), h))
    if day is not None:
        h = h + 12 if not sure and h < 7 else h
        v = at(day, h)
        if v <= now and not sure and h < 12:
            v = at(day, h + 12)
        return done(v) if v > now or repeat else None
    tomorrow = today + dt.timedelta(days=1)
    if sure or h > 12 or morning:
        tries = [at(today, h), at(tomorrow, h)]
    else:
        tries = [at(today, h), at(today, (h + 12) % 24), at(tomorrow, h + 12 if h < 7 and base.hour < 20 else h)]
    v = next(x for x in tries if x > now)
    if repeat == "weekdays":
        while dt.datetime.fromtimestamp(v).weekday() > 4:
            v = (dt.datetime.fromtimestamp(v) + dt.timedelta(days=1)).timestamp()
    return done(v)


def next_time(at: float, repeat: str, now: Optional[float] = None) -> float:
    """Tekrarlayan hatırlatmanın bir sonraki zamanı (now'dan sonra)."""
    if repeat not in REPEATS:
        return 0
    now, first = time.time() if now is None else now, dt.datetime.fromtimestamp(at)
    d = first
    for _ in range(4000):
        if repeat == "monthly":
            y, mo = d.year + d.month // 12, d.month % 12 + 1
            d = d.replace(year=y, month=mo, day=min(first.day, calendar.monthrange(y, mo)[1]))
        else:
            d += dt.timedelta(days=7 if repeat == "weekly" else 1)
            while repeat == "weekdays" and d.weekday() > 4:
                d += dt.timedelta(days=1)
        if d.timestamp() > now:
            break
    return d.timestamp()


def when_text(at: float, now: Optional[float] = None, repeat: str = "") -> str:
    """Söylenecek zaman: "bugün 18:30", "yarın 09:00", "cuma 14:00", "3 Ocak 10:00"."""
    now = time.time() if now is None else now
    d, n = dt.datetime.fromtimestamp(at), dt.datetime.fromtimestamp(now)
    hm = f"{d:%H:%M}"
    if repeat:
        return {"weekly": f"her {WEEK[d.weekday()]}", "monthly": f"her ayın {d.day}. günü"}.get(repeat, REPEATS.get(repeat, "")) + " " + hm
    if d.date() == n.date():
        return "bugün " + hm
    if d.date() == (n + dt.timedelta(days=1)).date():
        return "yarın " + hm
    if at > now and at - now < 6 * 86400:
        return f"{WEEK[d.weekday()]} {hm}"
    return f"{d.day} {MONTHS[d.month - 1]} {hm}"


def _cap(s: str) -> str:
    return {"i": "İ", "ı": "I"}.get(s[0], s[0].upper()) + s[1:] if s else s


def due_text(x: dict, address: str = "efendim") -> str:
    """Saati gelince söylenen. "çayı kapatmamı" → "Efendim, çayı kapatmanız gerekiyordu." """
    text, d = re.sub(r"[.!]+$", "", str(x.get("text") or "").strip()), dt.datetime.fromtimestamp(x["at"])
    if text == WAKE:
        return f"Günaydın, {address}. Saat {d:%H:%M}; uyanma vakti." if d.hour < 12 else f"Saat {d:%H:%M}, {address}; uyanma vakti."
    m = re.fullmatch(r"(.*\S)(ma|me)(?:m[ıi]|y[ıi])", text, re.I)
    if m:
        what = m[1] if re.search("['’]", m[1]) else lower_tr(m[1][0]) + m[1][1:]
        return f"{_cap(address)}, {what}{m[2]}{'nız' if m[2].lower() == 'ma' else 'niz'} gerekiyordu."
    return f"{_cap(address)}, hatırlatmamı istemiştiniz: {label_text(text)}."


_STEM_Y = re.compile("olay|saray|tramvay|alay|uzay|deney|yüzey|düzey|kuzey|güney|birey|kolay", re.I)   # "y" köktendir


def label_text(text: str) -> str:
    """Listede ad gibi dursun: "çayı kapatmamı" → "çayı kapatma", "dişçiyi" → "dişçi"."""
    raw = " ".join(str(text or "").split())
    s = re.sub(r"(ma|me)(?:m[ıi]|y[ıi])$", r"\1", raw, flags=re.I)
    m = s == raw and re.fullmatch(r"(.*?[aeıioöuü][^ ]*[aeıioöuü])y[ıiuü]", raw.split(" ")[-1], re.I)
    if m and not _STEM_Y.fullmatch(m[1] + "y"):
        s = raw[:-2]
    return s[:59] + "…" if len(s) > 60 else s


def noted_text(x: dict, address: str = "efendim", now: Optional[float] = None) -> str:
    """Hatırlatma kurulunca söylenen. Alarm uykudan az zaman bırakıyorsa bir söz daha eklenir."""
    now = time.time() if now is None else now
    left, h, rep = x["at"] - now, dt.datetime.fromtimestamp(now).hour, x.get("repeat", "")
    when, n = _cap(when_text(x["at"], now, rep)), int(left / 3600 + .01)
    if x.get("kind") == BRIEF:
        return f"{when} için günlük brifing kuruldu, {address}."
    if x["text"] == WAKE:
        few = not rep and (h >= 21 or h < 5) and 1 <= n < 6
        return f"{when} için alarm kuruldu, {address}." + (
            f" Geriye {n} saat uyku kalıyor; hemen yatmanızı öneririm." if few else "")
    if not rep and left < 3600:
        soon = f"{round(left)} saniye" if left < 90 else f"{round(left / 60)} dakika"
        return f"{soon} sonra hatırlatacağım, {address}: {label_text(x['text'])}."
    return f"{when} için not aldım, {address}: {label_text(x['text'])}."


def parse_ask(said: str) -> Optional[dict]:
    """"Hatırlatmalarım neler" → {"list": True} · "dişçi hatırlatmasını sil" → {"cancel": "dişçi"} · değilse None"""
    t = re.sub(r"^(?:hey )?jarvis,? ", "", re.sub(r"[.!?]+$", "", _low(said)))
    if re.fullmatch(r"(?:kurulu |bütün |tüm )?(?:hatırlatma|hatırlatıcı|alarm)(?:lar)?(?:ım|ımı|ı|yı)?"
                    r"(?: (?:neler|göster|oku|say|listele|var mı|ne|nedir))+", t):
        return {"list": True}
    m = re.fullmatch(r"(?:(.{2,60}?) )?(hatırlatma|hatırlatıcı|alarm)(lar)?(?:ı|yı|ımı|ını|sını)? "
                     r"(?:sil|iptal et|kaldır|kapat)", t)
    if not m:
        return None
    every = bool(re.fullmatch("bütün|tüm|hepsi", m[1])) if m[1] else bool(m[3])
    one = "" if every else m[1] or ""
    if m[2] == "alarm":      # "alarmı kapat" yalnız alarmı siler, öteki hatırlatmalar kalır
        return {"cancel": one or _low(WAKE)}
    return {"cancel": "hepsi" if every else one}


def list_text(items: list[dict], address: str = "efendim", now: Optional[float] = None) -> str:
    """"Hatırlatmalarım neler" sorusunun yanıtı"""
    rows = [f"{when_text(x['at'], now, x.get('repeat', ''))} {label_text(x['text'])}" for x in items]
    if not rows:
        return f"Kurulu bir hatırlatmanız yok, {address}."
    a = rows[:5] + ([f"{len(rows) - 5} tane daha"] if len(rows) > 5 else [])
    return f"Kurulu {len(rows)} hatırlatmanız var, {address}: {a[0] if len(a) < 2 else ', '.join(a[:-1]) + ' ve ' + a[-1]}."


def table_text(items: list[dict], now: Optional[float] = None) -> str:
    return "\n".join(f"{i}. {when_text(x['at'], now, x.get('repeat', ''))} — {x['text']}"
                     for i, x in enumerate(items, 1)) or "Kurulu hatırlatma yok."


def parse_reminder(said: str, now: Optional[float] = None) -> Optional[dict]:
    """"10 dakika sonra çayı kapatmamı hatırlat" → {"text", "at", "repeat"}: yapay zekâya gitmeden kurulur. Emin değilse None."""
    t = re.sub(r"^(?:hey )?jarvis,? ", "", re.sub(r"[.!?]+$", "", _low(said)))
    m = re.fullmatch(r"(.{3,110}?),? ?(?:diye |için )?(hatırlat|uyandır|alarm kur)"
                     r"(?:ır mısın|abilir misin|ır misin|ın|ırsın|sana|ur musun)?(?: lütfen)?", t)
    if not m or len(t) > 120:
        return None
    wake = m[2] != "hatırlat"
    w = parse_when(m[1], now, morning=wake)
    if not w:
        return None
    text = re.sub(r"^(?:bana|beni|bir)(?= |$) ?", "", w["rest"])
    text = re.sub(r" (?:bana|beni)(?= |$)", "", text)
    text = re.sub(r"^(?:için|diye) | (?:için|diye)$", "", text).strip()
    form = {_low(w): w for w in re.sub(r"[.!?,]+(?= |$)", "", " ".join(str(said).split())).split(" ")}
    text = " ".join(form.get(w, w) for w in text.split(" "))      # "Ayşe'yi" büyük harfini korusun
    if wake and text or not wake and len(text) < 2:
        return None
    return {"text": WAKE if wake else text, "at": w["at"], "repeat": w["repeat"]}


class Agenda:
    """Hatırlatmaların deposu ve saati. Olay döngüsünde çalışır; dosya: <veri klasörü>/agenda.json"""

    def __init__(self, path: Path, bus=None, fire=None):
        """bus: ekranlara "reminder" olayı · fire(item): söyleyen (app.reminder)"""
        self.path, self.bus, self.fire = Path(path), bus, fire
        self.items: list[dict] = []
        self.missed: list[dict] = []
        self._wake: Optional[asyncio.Event] = None
        self._task: Optional[asyncio.Task] = None
        try:
            data = json.loads(self.path.read_text(encoding="utf-8")) if self.path.exists() else {}
            self.items = [x for x in data.get("items", []) if isinstance(x, dict) and x.get("text") and x.get("at")]
            self.missed = [x for x in data.get("missed", []) if isinstance(x, dict)]
        except (OSError, ValueError, AttributeError) as e:
            log.warning("ajanda okunamadı: %s", e)

    def save(self):
        try:
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"items": self.items, "missed": self.missed}, ensure_ascii=False, indent=1),
                           encoding="utf-8")
            tmp.replace(self.path)
        except OSError as e:
            log.warning("ajanda yazılamadı: %s", e)

    def add(self, text: str, at: float, repeat: str = "", kind: str = "", made: float = 0) -> dict:
        text = " ".join(str(text or "").split())[:200] or "Hatırlatma"
        repeat = repeat if repeat in REPEATS else ""
        for x in self.items:
            if (x["text"], x["at"], x.get("repeat", "")) == (text, round(at), repeat):
                return x
        it = {"id": secrets.token_hex(3), "text": text, "at": round(at), "repeat": repeat, "made": round(made or time.time())}
        if kind:
            it["kind"] = kind
        self.items = sorted([*self.items, it], key=lambda x: x["at"])[:200]
        self.save()
        self._poke()
        return it

    def cancel(self, which: str = "") -> list[dict]:
        """"dişçi", "2", "hepsi" → silinenler"""
        q, rows = _low(which), self.items
        if re.fullmatch(r"hepsi(?:ni)?|tümü(?:nü)?|all", q):
            hit = list(rows)
        elif q.isdigit():
            hit = rows[int(q) - 1:int(q)] if int(q) else []
        elif q:
            hit = [x for x in rows if x["id"] == q or q in _low(x["text"])]
        else:
            hit = list(rows) if len(rows) == 1 else []
        if hit:
            self.items = [x for x in rows if x not in hit]
            self.save()
            self._poke()
        return hit

    def tick(self, now: Optional[float] = None) -> list[dict]:
        """Saati gelenler (söylenecek). Jarvis kapalıyken geçenler "missed" listesine girer."""
        now, fire = time.time() if now is None else now, []
        due = [x for x in self.items if x["at"] <= now]
        for x in due:
            if now - x["at"] > LATE_S:
                self.missed.append({k: x[k] for k in ("text", "at", "kind") if k in x})
            else:
                fire.append(dict(x))
            if x.get("repeat"):
                x["at"] = round(next_time(x["at"], x["repeat"], now))
            else:
                self.items = [y for y in self.items if y is not x]
        if due:
            self.missed = self.missed[-10:]
            self.items.sort(key=lambda x: x["at"])
            self.save()
        return fire

    def take_missed(self) -> list[dict]:
        """Kaçanları bir kez verir (karşılamada söylenir)."""
        m, self.missed = self.missed, []
        if m:
            self.save()
        return m

    def direct(self, said: str, address: str = "efendim", now: Optional[float] = None) -> Optional[dict]:
        """Yapay zekâya gitmeden: kurar, listeler ya da siler. → {"name", "args", "result", "say"}; emin değilse None"""
        now = time.time() if now is None else now
        r = parse_reminder(said, now)
        if r:
            x = self.add(r["text"], r["at"], r["repeat"])
            return {"name": "set_reminder", "args": {"message": x["text"]}, "say": noted_text(x, address, now),
                    "result": f"Hatırlatma kuruldu: {when_text(x['at'], now, x['repeat'])} — {x['text']}"}
        q = parse_ask(said)
        if not q:
            return None
        if q.get("list") or not self.items:
            return {"name": "reminders", "args": {"action": "list" if q.get("list") else "cancel"},
                    "say": list_text(self.items, address, now), "result": table_text(self.items, now)}
        hit = self.cancel(q["cancel"])
        return {"name": "reminders", "args": {"action": "cancel", "which": q["cancel"]},
                "say": f"Silindi, {address}: {', '.join(label_text(x['text']) for x in hit)}.",
                "result": "Silindi: " + ", ".join(x["text"] for x in hit)} if hit else None

    def sync(self, items: Any = None, gone: Any = None) -> dict:
        """Telefonla eşitleme: PC yokken telefonda kurulanlar eklenir, silinenler silinir; ortak liste döner."""
        drop = {str(x) for x in gone[:200]} if isinstance(gone, list) else set()
        if drop & {x["id"] for x in self.items}:
            self.items = [x for x in self.items if x["id"] not in drop]
            self.save()
            self._poke()
        for x in items[:200] if isinstance(items, list) else []:
            try:
                at, text, made = float(x["at"]), str(x["text"]).strip(), float(x.get("made") or 0)
            except (TypeError, ValueError, KeyError):
                continue
            if text and time.time() < at < time.time() + 5 * 366 * 86400:
                self.add(text, at, str(x.get("repeat") or ""), BRIEF if x.get("kind") == BRIEF else "",
                         min(made, time.time()))
        return self.state()

    def state(self) -> dict:
        return {"items": self.items, "missed": self.missed}

    # ------------------------------------------------------------ zamanlayıcı
    def _poke(self):
        """Liste değişti: saat yeniden kurulur, açık ekranlar ve telefon güncel listeyi alır."""
        if self._wake is not None:
            self._wake.set()
        if self.bus is not None:
            self.bus.emit_threadsafe("agenda_changed")

    def start(self):
        """Olay döngüsünde çağrılır; ikinci çağrı bir şey yapmaz."""
        if self._task is None or self._task.done():
            self._wake = asyncio.Event()
            self._task = asyncio.get_running_loop().create_task(self._run())

    async def _run(self):
        from ..tools.computer import win32
        while True:
            self._wake.clear()
            for x in self.tick():
                # idle_s: kullanıcı PC'nin başındaysa telefon aynı sözü bir daha söylemez, yalnız bildirir (js/care.js)
                await self.bus.emit("reminder", text=x["text"], at=x["at"], kind=x.get("kind", ""), id=x["id"],
                                    idle_s=win32.idle_seconds())
                if self.fire:
                    asyncio.create_task(self.fire(x))
            left = min(30.0, max(0.05, self.items[0]["at"] - time.time())) if self.items else 3600.0
            try:
                await asyncio.wait_for(self._wake.wait(), left)      # bilgisayar uykudan uyanınca en geç 30 sn'de bakılır
            except asyncio.TimeoutError:
                pass
