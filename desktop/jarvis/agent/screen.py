"""Jarvis OS ekranı: komutu arayüze iletir, GERÇEK sonucu alır ve ekranda ne olduğunu bilir.

Arayüz (PC penceresi ya da bağlı telefon) her değişiklikte {"type": "os_state"} ile durumunu
bildirir: sahnedeki proje, parçaları, açık paneller. Böylece "parçalarına ayır", "servoyu göster",
"radar projesini aç" yapay zekâya gitmeden anında çalışır; yapay zekâ da "bunu", "ekrandaki proje"
gibi sözleri anlar.
"""

from __future__ import annotations

import re
from typing import Any, Callable, Optional

from .osvoice import lower_tr

HOST, REMOTE = "host", "remote"   # PC penceresi / bağlı telefon-tablet
WAIT_S = 10.0                     # arayüzün yanıtı için en uzun bekleme (proje çizimi yüklenebilir)
# Pencere küçültülmüş/gizliyken de anlamlı olan sözler: önce Jarvis penceresi öne getirilir
OPENS = {"projects", "project_open", "project_run", "project_steps", "open_app", "voice_help", "switch_desktop", "notes", "brief"}
QUIET = {"clear_screen", "auto_panels", "keep_panels", "second_screen", "hands_free", "quiet"}

_FOLD = str.maketrans("ışğüöç", "isguoc")
_SKIP = {"proje", "projesi", "projeyi", "projem", "projesini"}


def who(source: str) -> str:
    """İsteği kim yaptıysa onun ekranı: telefondan geldiyse telefon, yoksa PC penceresi."""
    return REMOTE if source == "ios" else HOST


def _words(s: Any) -> list[str]:
    return re.sub(r"[^a-z0-9]+", " ", lower_tr(str(s or "")).translate(_FOLD)).split()


def match(q: str, name: str, near: float = 0.8) -> float:
    """Söylenen adın kelimelerinden ne kadarı bu adda geçiyor (0-1): "robot kolu" ↔ "Masaüstü Robot Kol".
    Arayüzdeki eşleştirmeyle (os-projects.js findProject, os-bench.js findPart) aynı kuraldır."""
    want = [w for w in _words(q) if len(w) > 1 and w not in _SKIP]
    if not want:
        return 0.0
    have = _words(name)

    def hit(w: str) -> float:
        if w in have:
            return 1.0
        return near if len(w) > 2 and any(
            len(x) > 2 and (x.startswith(w[:max(3, len(w) - 2)]) or w.startswith(x)) for x in have) else 0.0
    return sum(hit(w) for w in want) / len(want)


# Ekrandaki projeyle yapılabilenler (os-control.js able): ateşleme efekti, çalıştırma, gövde↔devre, montaj adımları, süren anlatım
CAN = ("fire", "run", "face", "steps", "guide")


def _clean(s: Any) -> dict:
    """Arayüzden gelen durumu kırpar (istemlere girer: kısa ve tek satır kalmalı)."""
    s = s if isinstance(s, dict) else {}

    def t(v: Any, n: int) -> str:
        return " ".join(str(v or "").split())[:n]

    def many(v: Any, n: int, m: int) -> list[str]:
        return [x for x in (t(i, m) for i in v[:n]) if x] if isinstance(v, list) else []

    p = s.get("project") if isinstance(s.get("project"), dict) else {}
    try:
        desk = int(s.get("desk") or 0)
    except (TypeError, ValueError):
        desk = 0
    return {
        "os": bool(s.get("os")), "deck": bool(s.get("deck")), "desk": desk, "auto": t(s.get("auto"), 8),
        "focus": s.get("focus") is not False, "visible": s.get("visible") is not False,
        "project": {"name": t(p.get("name"), 60), "summary": t(p.get("summary"), 260),
                    "parts": many(p.get("parts"), 24, 40), "step": t(s.get("step"), 80),
                    "can": [x for x in many(s.get("can"), 8, 8) if x in CAN]} if t(p.get("name"), 60) else None,
        "projects": many(s.get("projects"), 30, 60), "panels": many(s.get("panels"), 8, 60),
        "care": many(s.get("care"), 7, 220), "dal": t(s.get("dal"), 700), "dalli": isinstance(s.get("dal"), str), "resume": "resume" in many(s.get("can"), 8, 8),
    }


DECK = ("Telefon sahnesi açık: os_control open_app ile yakın plan, parçalar, görünüşler, kod, bağlantı, işlemler, terminal, "
        "dizin, telemetri, dünya ya da yetenekler penceresi öne gelir; fullscreen sahneyi büyütür, switch_desktop n=3 "
        "projeler, n=4 veri ekranı")


def care_block(lines: list[str]) -> list[str]:
    """Kullanıcının o anki durumu (arayüz gerçek ölçümlerden yazar). Telefon eşi: js/persona.js careBlock"""
    return ["", "## Kullanıcının durumu", *("- " + x for x in lines), CARE_NOTE] if lines else []


CARE_NOTE = "- Bunları sıralamadan, yalnız yeri geldiğinde kullan: yanıtını ve önerini saate, havaya ve yorgunluğa göre ayarla."


class Screens:
    """Bağlı arayüzlerin son bildirdiği ekran durumu ("host": PC penceresi, "remote": telefon)."""

    def __init__(self):
        self._s: dict[str, dict] = {}
        self._by: dict[str, Any] = {}

    def update(self, kind: str, state: Any, by: Any = None):
        self._s[kind], self._by[kind] = _clean(state), by

    def drop(self, by: Any):
        """Arayüz bağlantısı kapandı: onun bildirdiği durum artık geçerli değil."""
        for k in [k for k, v in self._by.items() if v is by]:
            self._s.pop(k, None)
            self._by.pop(k, None)

    def get(self, kind: str) -> dict:
        return self._s.get(kind) or {}

    def has(self, kind: str) -> dict[str, Callable[[str], bool]]:
        """Koşullu sesli komutlar için: böyle bir proje/parça gerçekten var mı, Jarvis önde mi?"""
        s = self.get(kind)
        parts = (s.get("project") or {}).get("parts") or []
        can = (s.get("project") or {}).get("can") or []
        return {
            "project": lambda q: any(match(q, n) >= 0.5 for n in s.get("projects") or []),
            "part": lambda q: any(match(q, n, 1.0) > 0.45 for n in parts),
            "stage": lambda _q: bool(parts),   # sahnede parçaları olan (boyanabilir, çizilmiş) bir proje var
            "focus": lambda _q: s.get("focus", True),
            "deck": lambda _q: bool(s.get("deck")),   # telefon sahnesi: "terminali aç" oradaki penceredir
            "resume": lambda _q: bool(s.get("resume")),   # yarım kalmış montaj var: "kaldığımız yerden devam edelim"
            **{k: (lambda _q, k=k: k in can) for k in CAN},   # "ateşle", "devreyi göster", "montajı anlat", "sonraki adım"
        }

    def prompt(self, kind: str) -> str:
        """Yapay zekâya verilen kısa "ekranda ne var" bilgisi."""
        s = self.get(kind)
        if not s:
            return ""
        desk = {1: "ana sahne", 2: "proje atölyesi", 3: "projeler", 4: "veri"}.get(s["desk"], "")
        out = ["## Ekranda şu an", "- " + ("Jarvis OS açık" + (f", masaüstü {s['desk']} ({desk})" if desk else "")
               if s["os"] else DECK if s["deck"] else "Jarvis arayüzü açık (pencere düzeni yok)")]
        if s["project"]:
            p = s["project"]
            out.append(f"- Sahnedeki proje çizimi: \"{p['name']}\"" + (f" — {p['summary']}" if p["summary"] else "")
                       + (f" Parçaları: {', '.join(p['parts'])}." if p["parts"] else "")
                       + (" Ateşlenebilir (project_run)." if "fire" in p["can"] else "")
                       + (f" Montaj anlatımı sürüyor: adım {p['step']} (sıradaki: project_steps next)." if p["step"] else ""))
        if s["projects"]:
            out.append("- Kayıtlı projeler: " + ", ".join(s["projects"][:14]) + ".")
        if s["panels"]:
            out.append("- Açık paneller: " + ", ".join(s["panels"]) + ".")
        if s["dal"]:
            out.append("- " + s["dal"] + ". (dal aracı: islem=calistir, ad)")
        out.append("- Otomatik paneller " + ("KAPALI: panelleri yalnız istenince aç." if s["auto"] == "off" else
                   "açık: arama, hava, plan, kod, devre ve ölçüm sonuçları ekranda kendiliğinden panel olur; aynı "
                   "veriyi show_panel ile ikinci kez açma."))
        out.append("- Kullanıcı \"bunu\", \"şunu\", \"ekrandaki\" derse bunları kasteder; os_control ile yönet.")
        return "\n".join(out + care_block(s["care"]))


async def control(bus, media, *, action: str, target: str = "", n: int = 0, mode: str = "", title: str = "",
                  text: str = "", color: str = "", prefer: str = HOST) -> Optional[tuple[bool, str]]:
    """Ekran komutunu arayüzde çalıştırır → (oldu mu, arayüzün yanıtı).
    media yoksa komut yalnızca duyurulur ve None döner (yanıt beklenmez)."""
    data = {"action": action, "target": target, "n": n, "mode": mode, "title": title, "text": text,
            "color": color, "prefer": prefer}
    if media is None:
        await bus.emit("os_control", **data)
        return None
    if not media.ready(prefer):
        return False, ("Telefonun Jarvis ekranı şu an bağlı değil." if prefer == REMOTE else
                       "Jarvis'in ekranı şu an açık değil.")
    try:
        res = await media.request("os_control", WAIT_S, **data)
    except RuntimeError as e:
        return False, str(e)
    res = res if isinstance(res, dict) else {}
    return res.get("ok") is not False, " ".join(str(res.get("text") or "").split())[:1600]


def sentence(s: str) -> str:
    """Arayüzün kısa yanıtını söylenecek cümleye çevirir ("yerleşim sıfırlandı" → "Yerleşim sıfırlandı.")."""
    s = " ".join(str(s or "").split())
    if not s:
        return "Tamam, efendim."
    first = {"i": "İ", "ı": "I"}.get(s[0], s[0].upper())
    s = first + s[1:]
    return s if s[-1] in ".!?…”" else s + "."
