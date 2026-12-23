"""Harita ve yakındaki yerler ("bana en yakın 5 yıldızlı restoranı bul").

Konum: arayüzden (PC penceresi ya da telefonun GPS'i) → ayarlardaki ev konumu → IP'den yaklaşık.
Arama: Gemini + Google Haritalar temellendirmesi (puan, yorum, adres) → yoksa OpenStreetMap (Overpass).
Sonuç arayüzde harita penceresinde gösterilir (map_show olayı)."""

from __future__ import annotations

import asyncio
import json
import math
import re
import time
import unicodedata

import httpx

from .registry import ToolResult, tool

CAT = "web"
UA = "Jarvis-Assistant/1.3 (desktop)"
GEMINI = "https://generativelanguage.googleapis.com/v1beta"
MAPS_MODELS = ["gemini-flash-latest", "gemini-2.5-flash", "gemini-pro-latest", "gemini-2.5-pro",
               "gemini-flash-lite-latest", "gemini-2.5-flash-lite"]

OSM_TAGS = [
    (r"restoran|restaurant|lokanta|yemek|kebap|balık", '["amenity"="restaurant"]'),
    (r"kafe|cafe|kahve|coffee", '["amenity"="cafe"]'),
    (r"eczane|pharmacy", '["amenity"="pharmacy"]'),
    (r"hastane|hospital|acil", '["amenity"="hospital"]'),
    (r"benzin|akaryakıt|fuel|petrol", '["amenity"="fuel"]'),
    (r"atm|bankamatik", '["amenity"="atm"]'),
    (r"\bbanka|\bbank\b", '["amenity"="bank"]'),
    (r"otel|hotel|konaklama|pansiyon", '["tourism"~"hotel|guest_house"]'),
    (r"süpermarket|market|bakkal|grocery", '["shop"~"supermarket|convenience"]'),
    (r"fırın|pastane|bakery|tatlı", '["shop"~"bakery|pastry|confectionery"]'),
    (r"\bbar\b|pub|meyhane", '["amenity"~"bar|pub"]'),
    (r"fast ?food|burger|döner|pizza|dürüm", '["amenity"="fast_food"]'),
    (r"müze|museum", '["tourism"="museum"]'),
    (r"otopark|parking", '["amenity"="parking"]'),
    (r"park\b|bahçe", '["leisure"="park"]'),
    (r"cami|mosque", '["amenity"="place_of_worship"]'),
    (r"spor salonu|gym|fitness", '["leisure"="fitness_centre"]'),
    (r"kuaför|berber|hairdresser", '["shop"="hairdresser"]'),
    (r"veteriner|\bvet\b", '["amenity"="veterinary"]'),
    (r"sinema|cinema", '["amenity"="cinema"]'),
    (r"kütüphane|library", '["amenity"="library"]'),
    (r"şarj|charging", '["amenity"="charging_station"]'),
]
_last_geo = [0.0]


def haversine(a: dict, b: dict) -> float:
    r = math.pi / 180
    dlat, dlng = (b["lat"] - a["lat"]) * r, (b["lng"] - a["lng"]) * r
    x = (math.sin(dlat / 2) ** 2 +
         math.cos(a["lat"] * r) * math.cos(b["lat"] * r) * math.sin(dlng / 2) ** 2)
    return 2 * 6371 * math.asin(math.sqrt(x))


def parse_latlng(s: str) -> dict | None:
    m = re.fullmatch(r"\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*", s or "")
    return {"lat": float(m.group(1)), "lng": float(m.group(2))} if m else None


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", str(s or "")).casefold()
    return re.sub(r"[^\w]+", " ", s).strip()


def _num(v):
    try:
        return None if v in (None, "") else float(v)
    except (TypeError, ValueError):
        return None


def parse_json_list(text: str) -> list[dict]:
    t = text or ""
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", t, re.I)
    body = m.group(1) if m else t[t.find("["): t.rfind("]") + 1]
    try:
        j = json.loads(body)
    except Exception:
        return []
    if isinstance(j, dict):
        j = j.get("places", [])
    return [x for x in j if isinstance(x, dict)] if isinstance(j, list) else []


def geocode(q: str, near: dict | None = None) -> dict | None:
    ll = parse_latlng(q)
    if ll:
        return {**ll, "label": q}
    wait = 1.1 - (time.time() - _last_geo[0])
    if wait > 0:
        time.sleep(wait)
    _last_geo[0] = time.time()
    params = {"format": "jsonv2", "limit": "1", "accept-language": "tr", "q": q}
    if near:
        d = 0.6
        params["viewbox"] = f"{near['lng'] - d},{near['lat'] + d},{near['lng'] + d},{near['lat'] - d}"
    r = httpx.get("https://nominatim.openstreetmap.org/search", params=params,
                  headers={"User-Agent": UA}, timeout=15)
    r.raise_for_status()
    j = r.json()
    if not j:
        return None
    return {"lat": float(j[0]["lat"]), "lng": float(j[0]["lon"]), "label": j[0].get("display_name", q)}


def ip_location() -> dict | None:
    try:
        j = httpx.get("https://ipapi.co/json/", headers={"User-Agent": UA}, timeout=10).json()
        if j.get("latitude"):
            label = ", ".join(x for x in (j.get("city"), j.get("country_name")) if x)
            return {"lat": j["latitude"], "lng": j["longitude"], "source": "ip", "accuracy": 5000,
                    "label": label + " (yaklaşık)"}
    except Exception:
        pass
    return None


def osm_places(query: str, center: dict, count: int, radius: int = 3000) -> list[dict]:
    tag = next((t for rx, t in OSM_TAGS if re.search(rx, query, re.I)), None)
    if not tag:
        g = geocode(query, near=center)
        return [{"name": g["label"].split(",")[0], "address": g["label"], "lat": g["lat"],
                 "lng": g["lng"]}] if g else []
    items: list[dict] = []
    for rad in (radius, radius * 3, radius * 8):
        q = (f'[out:json][timeout:20];nwr(around:{rad},{center["lat"]},{center["lng"]}){tag}["name"];'
             f"out center 60;")
        r = httpx.post("https://overpass-api.de/api/interpreter", data={"data": q},
                       headers={"User-Agent": UA}, timeout=30)
        r.raise_for_status()
        items = []
        for e in r.json().get("elements", []):
            t = e.get("tags", {})
            lat = e.get("lat", (e.get("center") or {}).get("lat"))
            lng = e.get("lon", (e.get("center") or {}).get("lon"))
            if lat is None:
                continue
            street = f'{t.get("addr:street", "")} {t.get("addr:housenumber", "")}'.strip()
            addr = ", ".join(x for x in (street, t.get("addr:district") or t.get("addr:suburb"),
                                         t.get("addr:city")) if x)
            items.append({"name": t.get("name"), "address": addr, "lat": lat, "lng": lng,
                          "cuisine": t.get("cuisine"), "phone": t.get("phone") or t.get("contact:phone"),
                          "hours": t.get("opening_hours")})
        if len(items) >= min(count, 3):
            break
    return items


def gemini_places(key: str, query: str, center: dict, count: int,
                  models: list[str] | None = None) -> tuple[list[dict], str]:
    prompt = (f'Konumum: {center["lat"]:.5f}, {center["lng"]:.5f}'
              f'{" (" + center["label"] + ")" if center.get("label") else ""}.\nİstek: "{query}".\n'
              f"Google Haritalar verisini kullanarak isteğe en uygun en fazla {count} yeri bul. "
              '"5 yıldızlı", "en iyi" gibi ifadelerde puanı en yüksek (tercihen 4.5 ve üzeri, yorum '
              'sayısı yeterli) yerleri seç; "en yakın" denirse uzaklığı da gözet.\n'
              "YALNIZCA şu biçimde bir JSON dizisi döndür, başka metin yazma:\n"
              '[{"name":"","rating":4.7,"reviews":1234,"address":"","lat":0,"lng":0,"price":"₺₺",'
              '"open_now":true,"type":"","note":"kısa neden (Türkçe)"}]\nBilmediğin alanı null bırak.')
    body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}], "tools": [{"googleMaps": {}}],
            "toolConfig": {"retrievalConfig": {"latLng": {"latitude": center["lat"],
                                                          "longitude": center["lng"]},
                                               "languageCode": "tr"}}}
    last = "model yok"
    for model in models or MAPS_MODELS:
        try:
            r = httpx.post(f"{GEMINI}/models/{model}:generateContent", json=body, timeout=60,
                           headers={"x-goog-api-key": key})
        except httpx.HTTPError as e:
            last = str(e)
            continue
        if r.status_code != 200:
            last = f"{model}: HTTP {r.status_code}"
            continue
        cand = (r.json().get("candidates") or [{}])[0]
        text = "".join(p.get("text", "") for p in (cand.get("content") or {}).get("parts", [])
                       if not p.get("thought"))
        chunks = [c["maps"] for c in (cand.get("groundingMetadata") or {}).get("groundingChunks", [])
                  if c.get("maps")]
        out = []
        for p in parse_json_list(text)[:count]:
            if not p.get("name"):
                continue
            n = _norm(p["name"])
            ch = (next((c for c in chunks if _norm(c.get("title")) == n), None) or
                  next((c for c in chunks if n and (_norm(c.get("title")) in n or n in _norm(c.get("title")))),
                       None)) or {}
            out.append({"name": str(p["name"]), "rating": _num(p.get("rating")),
                        "reviews": _num(p.get("reviews")), "address": p.get("address") or "",
                        "lat": _num(p.get("lat")), "lng": _num(p.get("lng")), "price": p.get("price") or "",
                        "open_now": p.get("open_now"), "type": p.get("type") or "",
                        "note": p.get("note") or "", "uri": ch.get("uri", ""),
                        "placeId": ch.get("placeId", "")})
        if out:
            return out, model
        last = f"{model}: sonuç çözümlenemedi"
    raise RuntimeError(last)


def search(query: str, center: dict, count: int = 5, min_rating: float = 0,
           gemini_key: str = "") -> dict:
    count = max(1, min(10, int(count or 5)))
    places, source, note = [], "osm", ""
    if gemini_key:
        try:
            places, _model = gemini_places(gemini_key, query, center, count)
            source = "google"
        except Exception as e:
            note = f"Google Haritalar araması yapılamadı ({str(e)[:120]}); OpenStreetMap kullanıldı."
    else:
        note = "Gemini anahtarı olmadığı için OpenStreetMap kullanıldı (puan bilgisi yok)."
    if not places:
        places, source = osm_places(query, center, count), "osm"
    for p in places:
        if p.get("lat") is None or p.get("lng") is None:
            try:
                g = geocode(f'{p["name"]}, {p.get("address", "")}'.strip(", "), near=center)
            except Exception:
                g = None
            if g:
                p["lat"], p["lng"] = g["lat"], g["lng"]
        if p.get("lat") is not None:
            p["distance_km"] = round(haversine(center, p), 2)
    places = [p for p in places if p.get("lat") is not None]
    if min_rating and source == "google":
        places = [p for p in places if p.get("rating") is None or p["rating"] >= min_rating]
    if source == "osm":
        places.sort(key=lambda p: p.get("distance_km", 1e9))
    return {"center": center, "places": places[:count], "source": source, "note": note}


def places_text(res: dict, query: str) -> str:
    if not res["places"]:
        return f'"{query}" için yakında bir yer bulunamadı. {res.get("note", "")}'.strip()
    src = "Google Haritalar" if res["source"] == "google" else "OpenStreetMap"
    lines = [f'"{query}" — {res["center"].get("label") or "konum"} çevresinde {len(res["places"])} '
             f"sonuç ({src}):"]
    for i, p in enumerate(res["places"], 1):
        bits = []
        if p.get("rating") is not None:
            rv = f' ({int(p["reviews"])} yorum)' if p.get("reviews") else ""
            bits.append(f'★ {p["rating"]}{rv}')
        if p.get("distance_km") is not None:
            bits.append(f'{p["distance_km"]} km')
        if p.get("price"):
            bits.append(p["price"])
        if p.get("open_now") is True:
            bits.append("şu an açık")
        elif p.get("open_now") is False:
            bits.append("şu an kapalı")
        line = f'{i}. {p["name"]}' + (" — " + " · ".join(bits) if bits else "")
        for extra in (p.get("address"), p.get("note"), p.get("uri")):
            if extra:
                line += f"\n   {extra}"
        lines.append(line)
    if res.get("note"):
        lines.append(res["note"])
    return "\n".join(lines)


def _gemini_key(ctx) -> str:
    cfg = getattr(ctx, "cfg", None)
    if cfg is None:
        return ""
    p = cfg.provider("gemini")
    return cfg.effective_key(p) if p is not None and p.enabled else ""


async def locate(ctx) -> dict:
    """Kullanıcının konumu: arayüz (GPS/tarayıcı) → ev konumu → IP."""
    cfg = getattr(ctx, "cfg", None)
    home = getattr(getattr(cfg, "agent", None), "home_location", "") if cfg else ""
    hub = getattr(getattr(ctx, "agent", None), "media", None)
    if hub is not None and hub.clients > 0:
        prefer = "remote" if getattr(ctx, "source", "") == "ios" else "host"
        try:
            c = await hub.request("geo_request", 20, prefer=prefer, home=home)
            if isinstance(c, dict) and c.get("lat") is not None:
                return c
        except RuntimeError:
            pass
    if home:
        ll = parse_latlng(home)
        if ll:
            return {**ll, "source": "home", "label": "Ev konumu"}
        g = await asyncio.to_thread(geocode, home)
        if g:
            return {**g, "source": "home"}
    c = await asyncio.to_thread(ip_location)
    if c:
        return c
    raise RuntimeError("Konum alınamadı. Ayarlar → Ev konumu alanına adresinizi yazın.")


async def _show(ctx, **ev) -> None:
    bus = getattr(ctx, "bus", None)
    if bus is not None:
        prefer = "remote" if getattr(ctx, "source", "") == "ios" else "host"
        await bus.emit("map_show", prefer=prefer, **ev)


@tool("""Yakındaki yerleri bulur ve HARİTADA gösterir: restoran, kafe, eczane, otel, benzinlik, market…
"Bana en yakın 5 yıldızlı restoranı bul", "yakında açık eczane var mı", "Kadıköy'de iyi bir kahveci"
gibi isteklerde kullan. query: kullanıcının isteği (ör. "en yüksek puanlı restoran"). near: belirli bir
yer/adres çevresinde (boşsa kullanıcının konumu). Puan, yorum sayısı, adres, uzaklık ve Google
Haritalar bağlantısı döndürür (Gemini anahtarı varsa Google Haritalar verisiyle, yoksa OpenStreetMap).""",
      category=CAT, thread="loop")
async def find_places(query: str, near: str = "", count: int = 5, min_rating: float = 0,
                      ctx=None) -> ToolResult:
    try:
        if near:
            center = await asyncio.to_thread(geocode, near)
            if not center:
                return ToolResult.error(f'"{near}" bulunamadı.')
        else:
            center = await locate(ctx)
        res = await asyncio.to_thread(search, query, center, count, min_rating, _gemini_key(ctx))
    except (RuntimeError, httpx.HTTPError) as e:
        return ToolResult.error(f"Yer araması yapılamadı: {e}")
    await _show(ctx, title=query, center=res["center"], places=res["places"], source=res["source"],
                here=res["center"] if res["center"].get("source") else None)
    return ToolResult(text=places_text(res, query) + "\nSonuçlar kullanıcıya haritada gösterildi.",
                      data={"places": res["places"], "source": res["source"]})


@tool("""Bir yeri, adresi ya da kullanıcının konumunu haritada gösterir ("haritada Galata Kulesi'ni
göster", "neredeyim", "haritayı aç"). place boşsa kullanıcının konumu.""", category=CAT, thread="loop")
async def show_map(place: str = "", zoom: int = 15, ctx=None) -> ToolResult:
    try:
        c = (await asyncio.to_thread(geocode, place)) if place else await locate(ctx)
    except (RuntimeError, httpx.HTTPError) as e:
        return ToolResult.error(str(e))
    if not c:
        return ToolResult.error(f'"{place}" bulunamadı.')
    await _show(ctx, title=place or "KONUMUNUZ", center=c, places=[], zoom=zoom,
                here=None if place else c)
    return ToolResult(text=f'{c.get("label") or place} haritada gösterildi '
                           f'({c["lat"]:.5f}, {c["lng"]:.5f}).')
