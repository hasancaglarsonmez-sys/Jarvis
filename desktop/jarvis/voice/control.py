"""Jarvis'in sesini yönetmek: motor ve ses seçmek, hız, tını, Canlı Mod'da kimin konuşacağı.

`voice_control` aracı (normal sohbet, Canlı Mod) ve sesli kısa komutlar ("Cartesia'ya geç", "klon sesimi
kullan", "daha yavaş konuş") buradan geçer. Telefonun kendi sesi için aynı işi js/voices.js yapar."""

from __future__ import annotations

import re
from typing import Any, Optional

from .engines import ENGINES, LABELS, VoiceError, configured, make_engine
from .timbre import MODES

ALIASES = {
    "cartesia": ("cartesia", "kartezya", "cartezia", "kartesya", "cartasia"),
    "fish": ("fish audio", "fishaudio", "fish", "fiş odyo", "fiş audio", "fişodyo"),
    "edge": ("edge", "microsoft", "ahmet", "emel", "mikrosoft"),
    "sapi": ("sapi", "windows", "vindovs"),
    "model": ("model", "gemini", "kendi"),
}
STEP = 0.1
# "klon", "klon sesim", "klonladığım ses", "kendi sesim": ad değil, "klonlarımdan biri" demektir
OWN_ONLY = re.compile(r"(?:benim |kendi |su |o )?(?:(?:klon(?:ladigim|lanmis|lanan)?|kopya)(?: ses\w*)?|(?:benim|kendi) ses\w*)")


def engine_id(name: str) -> str:
    n = " ".join(str(name or "").lower().replace("i̇", "i").split())
    if not n:
        return ""
    if n in ENGINES or n in ("model", "none"):
        return n
    return next((k for k, names in ALIASES.items() if any(a in n for a in names)), "")


def current(cfg) -> dict:
    """Şu an seçili ses."""
    v = cfg.voice
    if v.tts_engine in ("cartesia", "fish"):
        s = getattr(v, v.tts_engine)
        return {"engine": v.tts_engine, "voice": s.voice_name or s.voice_id, "speed": s.speed}
    m = re.search(r"-?\d+", v.tts_rate or "")
    voice = v.sapi_voice if v.tts_engine == "sapi" else re.sub(r"^\w+-\w+-|Neural$", "", v.tts_voice)
    return {"engine": v.tts_engine, "voice": voice, "speed": round(1 + int(m.group()) / 100, 2) if m else 1.0}


def set_speed(cfg, speed: float) -> float:
    v = cfg.voice
    if v.tts_engine in ("cartesia", "fish"):
        lo, hi = (0.6, 1.5) if v.tts_engine == "cartesia" else (0.5, 2.0)
        s = getattr(v, v.tts_engine)
        s.speed = round(max(lo, min(hi, speed)), 2)
        return s.speed
    pct = max(-50, min(100, round((speed - 1) * 100)))
    v.tts_rate = f"{pct:+d}%"
    return round(1 + pct / 100, 2)


def summary(cfg) -> dict:
    """Arayüz ve telefon için: hangi motorlar hazır, ne seçili (anahtarlar yer almaz)."""
    v, cur = cfg.voice, current(cfg)
    names = {"cartesia": v.cartesia.voice_name or v.cartesia.voice_id, "fish": v.fish.voice_name or v.fish.voice_id,
             "edge": v.tts_voice, "sapi": v.sapi_voice}
    return {**cur, "timbre": v.timbre, "live_engine": cfg.live.voice_engine, "engines": [
        {"id": e, "label": LABELS[e], "ready": configured(cfg, e), "voice": names[e],
         "key": e in ("edge", "sapi") or bool(cfg.voice_key(e))} for e in ENGINES]}


def _fold(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(s or "").replace("İ", "i").lower().translate(
        str.maketrans("ıışğüöç", "iisguoc"))).strip()


def pick(rows: list[dict], name: str) -> Optional[dict]:
    """Söylenen ada en uygun ses ("benim klonum" ↔ "Benim klonum v2"); sıra da olur ("2.", "ikinci")."""
    want = _fold(name)
    if not want:
        return None
    exact = next((r for r in rows if r["id"] == name.strip() or _fold(r["name"]) == want), None)
    if exact:
        return exact
    order = {"birinci": 1, "ikinci": 2, "ucuncu": 3, "dorduncu": 4, "besinci": 5}
    m = re.fullmatch(r"(?:(\d{1,2})|(birinci|ikinci|ucuncu|dorduncu|besinci))(?: (?:ses|klon))?", want)
    if m:
        i = int(m.group(1) or order[m.group(2)])
        return rows[i - 1] if 0 < i <= len(rows) else None
    words = [w for w in want.split() if len(w) > 1 and w not in ("ses", "sesi", "sesini", "sesim", "olan")]

    def score(r: dict) -> float:
        have = _fold(r["name"]).split()
        hit = sum(1.0 if w in have else 0.75 if any(len(x) > 2 and (x.startswith(w) or w.startswith(x)) for x in have)
                  else 0.0 for w in words)
        return hit / len(words) if words else 0.0
    best = max(rows, key=score, default=None)
    return best if best is not None and score(best) >= 0.6 else None


async def voices(cfg, engine: str, own: bool = False, q: str = "", lang: str = "") -> list[dict]:
    eng = make_engine(cfg, engine)
    try:
        return await eng.voices(own=own, q=q, lang=lang) if eng else []
    finally:
        if eng:
            await eng.aclose()


def select(cfg, engine: str, voice: Optional[dict] = None):
    """Motoru (ve sesi) seçer; ayar dosyasına çağıran yazar."""
    v = cfg.voice
    if voice:
        if engine in ("cartesia", "fish"):
            s = getattr(v, engine)
            s.voice_id, s.voice_name = voice["id"], voice["name"]
        elif engine == "edge":
            v.tts_voice = voice["id"]
        elif engine == "sapi":
            v.sapi_voice = voice["id"]
    v.tts_engine = engine


def _names(rows: list[dict], n: int = 8) -> str:
    return ", ".join(f"“{r['name']}”" for r in rows[:n]) + (f" ve {len(rows) - n} ses daha" if len(rows) > n else "")


def describe(cfg) -> str:
    c = current(cfg)
    ready = [LABELS[e] for e in ENGINES if configured(cfg, e)]
    live = cfg.live.voice_engine
    who = "aynı ses" if live == "auto" and c["engine"] in ("cartesia", "fish") else LABELS.get(
        "model" if live == "auto" else live, live)
    return (f"Şu an {LABELS[c['engine']]}{' · ' + c['voice'] if c['voice'] else ''} sesiyle konuşuyorum (hız {str(c['speed']).removesuffix('.0').replace('.', ',')}). "
            f"Canlı Mod'da konuşan: {who}. Hazır motorlar: {', '.join(ready)}. Tını: {cfg.voice.timbre}.")


def _use(cfg, engine: str, voice: Optional[dict], where: str):
    select(cfg, engine, voice)
    if where == "live" and engine in ("edge", "sapi"):
        cfg.live.voice_engine = engine       # bu sesler Canlı Mod'da yalnız istenince konuşur
    elif engine in ("cartesia", "fish"):
        cfg.live.voice_engine = "auto"
    cfg.save()


async def _use_named(cfg, eid: str, voice: str, where: str) -> tuple[bool, str, Optional[list[dict]]]:
    """Adı söylenen sese geç: önce kullanıcının klonları, sonra ses kitaplığı."""
    anon = bool(OWN_ONLY.fullmatch(_fold(voice)))
    paid = [e for e in ("cartesia", "fish") if cfg.voice_key(e)]
    order = [eid] if eid else sorted(paid, key=lambda e: e != cfg.voice.tts_engine) + ([] if anon else ["edge"])
    mine: list[dict] = []
    errors: list[str] = []
    for e in order:
        try:
            if e in ("cartesia", "fish"):
                mine += [r for r in await voices(cfg, e, own=True) if r["own"]]
        except VoiceError as ex:
            errors.append(str(ex))
    hit = None
    if anon:   # daha önce seçilmiş klon, yoksa tek klon
        chosen = {cfg.voice.cartesia.voice_id, cfg.voice.fish.voice_id} - {""}
        known = [r for r in mine if r["id"] in chosen]
        hit = known[0] if known else mine[0] if len(mine) == 1 else None
        if hit is None and mine:
            return False, f"{len(mine)} klon sesiniz var: {_names(mine)}. Hangisini kullanayım?", mine
    else:
        hit = pick(mine, voice)
        for e in order if hit is None else []:
            try:
                rows = await voices(cfg, e, q="" if e in ("edge", "sapi") else voice, lang="tr" if e == "edge" else "")
            except VoiceError as ex:
                errors.append(str(ex))
                continue
            hit = pick(rows, voice)
            if hit:
                break
    if hit:
        _use(cfg, hit["engine"], hit, where)
        return True, f"Artık {LABELS[hit['engine']]} · “{hit['name']}” sesiyle konuşuyorum.", None
    if errors:
        return False, f"Ses seçilemedi: {'; '.join(dict.fromkeys(errors))}.", None
    if anon:
        return False, ("Hesabınızda klon ses bulamadım." if paid else
                       "Klon sesler için Ayarlar → Ses bölümünden Cartesia ya da Fish Audio anahtarını girin."), None
    return False, f"“{voice}” adında bir ses bulamadım.", None


async def run(cfg, action: str, *, engine: str = "", voice: str = "", speed: Any = None,
              where: str = "") -> tuple[bool, str, Optional[list[dict]]]:
    """Bir ses işini yapar → (oldu mu, söylenecek söz, listelenen sesler). Değişiklik cfg'ye yazılır."""
    eid = engine_id(engine)
    if engine and not eid:
        return False, f"“{engine}” adında bir ses motoru yok. Seçenekler: Cartesia, Fish Audio, Microsoft, Windows.", None
    if action == "status":
        return True, describe(cfg), None

    if action == "list":
        targets = [eid] if eid and eid != "model" else [e for e in ("cartesia", "fish") if cfg.voice_key(e)] or ["edge"]
        rows, errors = [], []
        for e in targets:
            try:
                got = await voices(cfg, e, own=e in ("cartesia", "fish") and not voice, q="" if e == "edge" else voice,
                                   lang="tr" if e == "edge" else "")
                rows += got
            except VoiceError as ex:
                errors.append(str(ex))
        if not rows:
            why = "; ".join(errors) or ("hesabınızda klon ses görünmüyor; bir arama sözü verirseniz ses kitaplığında ararım"
                                        if targets != ["edge"] else "ses bulunamadı")
            return False, f"Ses listelenemedi: {why}.", None
        own = [r for r in rows if r["own"]]
        head = f"{len(own)} klon sesiniz var: {_names(own)}" if own else f"{len(rows)} ses buldum: {_names(rows)}"
        return True, head + ". Hangisiyle konuşayım?", rows

    if action == "speed":
        cur = current(cfg)["speed"]
        word = str(speed if speed is not None else voice).strip().lower().replace(",", ".")
        if word in ("faster", "hızlı", "+"):
            new = cur + STEP
        elif word in ("slower", "yavaş", "-"):
            new = cur - STEP
        elif word in ("normal", ""):
            new = 1.0
        else:
            try:
                new = float(word.rstrip("%"))
            except ValueError:
                return False, "Hız için bir sayı (0,6–1,5) ya da daha hızlı / daha yavaş söyleyin.", None
            new = new / 100 if new > 5 else new
        got = set_speed(cfg, new)
        cfg.save()
        return True, f"Konuşma hızım artık {str(got).replace('.', ',')}.", None

    if action == "timbre":
        word = _fold(voice or str(speed or ""))
        mode = "kapalı" if re.search(r"kapa|yok|off|sade|dogal", word) else "oda" if "oda" in word else "jarvis"
        if mode not in MODES:
            return False, "Tını seçenekleri: jarvis, oda, kapalı.", None
        cfg.voice.timbre = mode
        cfg.save()
        return True, {"jarvis": "J.A.R.V.I.S. tınısı açık.", "oda": "Hafif oda yansıması açık.",
                      "kapalı": "Tını kapandı; ses işlenmeden çıkıyor."}[mode], None

    if action != "use":
        return False, "Bilinmeyen ses işi.", None

    # ---- motor / ses seçimi
    if eid == "model" or where == "live" and not voice and (not eid or configured(cfg, eid)):
        cfg.live.voice_engine = eid or "auto"
        cfg.save()
        return True, ("Canlı Mod'da modelin kendi sesiyle konuşacağım." if eid == "model" else
                      f"Canlı Mod'da {LABELS[eid]} sesiyle konuşacağım." if eid else
                      "Canlı Mod'da seçili sesle konuşacağım."), None
    if voice:
        return await _use_named(cfg, eid, voice, where)
    if not eid:
        return False, "Hangi sesi kullanayım? Örneğin: Cartesia, Fish Audio, Microsoft ya da bir ses adı.", None
    if eid in ("cartesia", "fish"):
        if not cfg.voice_key(eid):
            return False, f"{LABELS[eid]} için önce Ayarlar → Ses bölümünden API anahtarını girin.", None
        sec = getattr(cfg.voice, eid)
        if not sec.voice_id:
            try:
                mine = await voices(cfg, eid, own=True)
            except VoiceError as ex:
                return False, f"{LABELS[eid]} açılamadı: {ex}.", None
            if len(mine) == 1:
                _use(cfg, eid, mine[0], where)
                return True, f"Artık {LABELS[eid]} · “{mine[0]['name']}” sesiyle konuşuyorum.", None
            if mine:
                return False, f"{LABELS[eid]} hesabınızda {len(mine)} ses var: {_names(mine)}. Hangisini kullanayım?", mine
            if eid == "cartesia":
                return False, "Cartesia'da kendi sesiniz görünmüyor; Ayarlar → Ses bölümünden bir ses seçin.", None
    elif not configured(cfg, eid):
        return False, f"{LABELS[eid]} bu bilgisayarda kullanılamıyor.", None
    _use(cfg, eid, None, where)
    name = current(cfg)["voice"]
    return True, f"Artık {LABELS[eid]}{f' · “{name}”' if name else ''} sesiyle konuşuyorum.", None
