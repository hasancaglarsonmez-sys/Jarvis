"""Harita ve yakındaki yerler ("bana en yakın 5 yıldızlı restoranı bul").

Konum: arayüzden (PC penceresi ya da telefonun GPS'i) → ayarlardaki ev konumu → IP'den yaklaşık.
Arama: Gemini + Google Haritalar temellendirmesi (puan, yorum, adres) → yoksa OpenStreetMap (Overpass).
Sonuç arayüzde harita penceresinde gösterilir (map_show olayı).
Yol tarifi/navigasyon: OSRM (anahtarsız; FOSSGIS araç/yürüyüş/bisiklet, yedek project-osrm),
Türkçe adım adım tarif; arayüzde navigasyon penceresi (nav_show olayı, js/nav.js). Tarif kuralları
js/nav-core.js ile aynıdır."""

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
UA = "Jarvis-Assistant/1.4 (desktop)"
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


def _nominatim(q: str, limit: int = 1, near: dict | None = None, d: float = 0.6,
               bounded: bool = False) -> list[dict]:
    wait = 1.1 - (time.time() - _last_geo[0])
    if wait > 0:
        time.sleep(wait)
    _last_geo[0] = time.time()
    params = {"format": "jsonv2", "limit": str(limit), "accept-language": "tr", "q": q}
    if near:
        params["viewbox"] = f"{near['lng'] - d},{near['lat'] + d},{near['lng'] + d},{near['lat'] - d}"
        if bounded:
            params["bounded"] = "1"
    r = httpx.get("https://nominatim.openstreetmap.org/search", params=params,
                  headers={"User-Agent": UA}, timeout=15)
    r.raise_for_status()
    j = r.json()
    return j if isinstance(j, list) else []


# "en yakın Burger King", "yakındaki eczane" → yakınlık isteği; "Burger King'e" → "Burger King" (maps.js ile aynı)
_NEAR = re.compile(r"(^|\s)(en\s+yakın(daki|ı)?|yakın(ım)?daki|yakınımda|yakında(ki)?|bana\s+yakın|"
                   r"civar(ım)?daki|etraftaki|nearest|nearby|closest)(?=\s|$|[,.!?])", re.I)
_STOP = re.compile(r"^(en|bir|bana|beni|bize|bul|göster|götür|açık|iyi|güzel|ucuz|uygun|popüler|meşhur|"
                   r"ünlü|şube|şubesi|nerede|var|mı|mi|yer|yeri|yerler|nöbetçi|\d+|yıldızlı|puanlı|saat|"
                   r"the|a)$")
# yakında aynı adlı sokak/semt/köy çıksa da bunlar "yer adı": genel aramaya bırakılır
_AREA = {"highway", "place", "boundary", "landuse", "natural", "waterway", "railway"}


def _tr_lower(s: str) -> str:
    return str(s or "").replace("İ", "i").replace("I", "ı").lower()


def near_intent(q: str) -> tuple[bool, str]:
    raw = str(q or "")
    nearest = bool(_NEAR.search(raw))
    clean = _NEAR.sub(" ", raw)
    clean = re.sub(r"['’][a-zçğıöşü]{1,4}(?=\s|$|[,.!?])", "", clean, flags=re.I)
    clean = re.sub(r"\s+", " ", clean).strip()
    return nearest, clean or raw.strip()


def place_name(q: str) -> str:
    """Tür sözcükleri dışında bir ad var mı? "burger king" → ad; "5 yıldızlı restoran" → "" (yalnız tür)."""
    words = [w for w in re.split(r"[\s,.;:!?]+", _tr_lower(near_intent(q)[1])) if w and not _STOP.match(w)]
    named = any(not any(re.search(rx, w, re.I) for rx, _ in OSM_TAGS) for w in words)
    return " ".join(words) if named and words else ""


def _geo(r: dict) -> dict:
    return {"lat": float(r["lat"]), "lng": float(r["lon"]), "label": r.get("display_name", "")}


def geocode(q: str, near: dict | None = None, quick: bool = False) -> dict | None:
    """Adres/yer adı → koordinat. near verilince Google Haritalar gibi: işletme/mekân adları (ör. "Burger
    King") önce çevrede aranır ve EN YAKINI seçilir; şehir/semt/sokak adları genel aramayla bulunur.
    "en yakın …" isteğinde OpenStreetMap'te tür/marka araması yapılır."""
    ll = parse_latlng(q)
    if ll:
        return {**ll, "label": q}
    if not near:
        j = _nominatim(q)
        return _geo(j[0]) if j else None
    nearest, name = near_intent(q)
    if nearest:
        try:
            p = (osm_places(name, near, 1) or [None])[0]
        except httpx.HTTPError:
            p = None
        if p:
            return {"lat": p["lat"], "lng": p["lng"],
                    "label": ", ".join(x for x in (p.get("name"), p.get("address")) if x) or name}
    for d in ((0.5,) if quick else (0.3, 1.5)):
        found = [r for r in _nominatim(name, 10, near, d, bounded=True)
                 if nearest or r.get("category") not in _AREA]
        if found:
            found.sort(key=lambda r: haversine(near, {"lat": float(r["lat"]), "lng": float(r["lon"])}))
            return _geo(found[0])
    j = _nominatim(name, 1, near)
    return _geo(j[0]) if j else None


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


def _overpass(q: str) -> dict:
    r = httpx.post("https://overpass-api.de/api/interpreter", data={"data": q},
                   headers={"User-Agent": UA}, timeout=30)
    r.raise_for_status()
    return r.json()


def _sort_near(items: list[dict], center: dict) -> list[dict]:
    for p in items:
        p["distance_km"] = round(haversine(center, p), 2)
    return sorted(items, key=lambda p: p["distance_km"])


def osm_places(query: str, center: dict, count: int, radius: int = 3000) -> list[dict]:
    """Yakındaki yerler (OpenStreetMap). Ad/marka varsa ("Burger King") önce adla, yoksa türle ("eczane")
    arar; en yakın önce."""
    name = place_name(query)
    if name:
        rx = "[ -]?".join(re.escape(w).replace('"', '\\"') for w in name.split())
        for rad in (5000, 25000, 80000):
            around = f'around:{rad},{center["lat"]},{center["lng"]}'
            items = _osm_items(_overpass(f'[out:json][timeout:25];(nwr({around})["name"~"{rx}",i];'
                                         f'nwr({around})["brand"~"{rx}",i];);out center 60;'))
            if items:
                return _sort_near(items, center)
    tag = next((t for rx_, t in OSM_TAGS if re.search(rx_, query, re.I)), None)
    if not tag:
        if name:
            return []
        g = geocode(query, near=center, quick=True)
        return [{"name": g["label"].split(",")[0], "address": g["label"], "lat": g["lat"],
                 "lng": g["lng"]}] if g else []
    items: list[dict] = []
    for rad in (radius, radius * 3, radius * 8):
        q = (f'[out:json][timeout:20];nwr(around:{rad},{center["lat"]},{center["lng"]}){tag}["name"];'
             f"out center 60;")
        items = _osm_items(_overpass(q))
        if len(items) >= min(count, 3):
            break
    return _sort_near(items, center)


def _osm_items(j: dict) -> list[dict]:
    items = []
    for e in j.get("elements", []):
        t = e.get("tags", {})
        lat = e.get("lat", (e.get("center") or {}).get("lat"))
        lng = e.get("lon", (e.get("center") or {}).get("lon"))
        if lat is None or not t.get("name"):
            continue
        street = f'{t.get("addr:street", "")} {t.get("addr:housenumber", "")}'.strip()
        addr = ", ".join(x for x in (street, t.get("addr:district") or t.get("addr:suburb"),
                                     t.get("addr:city")) if x)
        items.append({"name": t.get("name"), "address": addr, "lat": lat, "lng": lng,
                      "cuisine": t.get("cuisine"), "phone": t.get("phone") or t.get("contact:phone"),
                      "hours": t.get("opening_hours")})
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
                g = geocode(f'{p["name"]}, {p.get("address", "")}'.strip(", "), near=center, quick=True)
            except Exception:
                g = None
            if g:
                p["lat"], p["lng"] = g["lat"], g["lng"]
        if p.get("lat") is not None:
            p["distance_km"] = round(haversine(center, p), 2)
    places = [p for p in places if p.get("lat") is not None]
    if min_rating and source == "google":
        places = [p for p in places if p.get("rating") is None or p["rating"] >= min_rating]
    nearest = near_intent(query)[0]
    if source == "osm" or nearest:
        places.sort(key=lambda p: p.get("distance_km", 1e9))
    # "en yakın" istendi ama gelenler uzak: OpenStreetMap daha yakınını biliyor olabilir
    if nearest and source == "google" and (not places or places[0]["distance_km"] > 25):
        try:
            o = osm_places(query, center, count)
        except httpx.HTTPError:
            o = []
        if o and (not places or o[0]["distance_km"] < places[0]["distance_km"] / 2):
            places, source = o, "osm"
            note = "Google sonuçları uzaktı; OpenStreetMap'teki en yakın yerler gösterildi."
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


# ------------------------------------------------------------------ yol tarifi / navigasyon
MODES = {
    "driving": {"label": "araç", "fossgis": "car", "gmaps": "driving"},
    "walking": {"label": "yürüyüş", "fossgis": "foot", "gmaps": "walking"},
    "cycling": {"label": "bisiklet", "fossgis": "bike", "gmaps": "bicycling"},
    "transit": {"label": "toplu taşıma", "fossgis": "", "gmaps": "transit"},
}


def norm_mode(m: str) -> str:
    s = str(m or "").lower()
    if re.search(r"yür|yaya|walk|foot", s):
        return "walking"
    if re.search(r"bisik|bike|cycl", s):
        return "cycling"
    if re.search(r"toplu|otobüs|metro|tren|transit|bus", s):
        return "transit"
    return "driving"


def route_urls(a: dict, b: dict, mode: str = "driving") -> list[str]:
    ll = f"{a['lng']:.6f},{a['lat']:.6f};{b['lng']:.6f},{b['lat']:.6f}"
    q = "?overview=full&geometries=geojson&steps=true&alternatives=true"
    m = MODES.get(mode, MODES["driving"])
    urls = []
    if m["fossgis"]:
        urls.append(f"https://routing.openstreetmap.de/routed-{m['fossgis']}/route/v1/driving/{ll}{q}")
    if mode == "driving":
        urls.append(f"https://router.project-osrm.org/route/v1/driving/{ll}{q}")
    return urls


def gmaps_link(a: dict | None, b: dict, mode: str = "driving") -> str:
    o = f"&origin={a['lat']},{a['lng']}" if a else ""
    return (f"https://www.google.com/maps/dir/?api=1{o}&destination={b['lat']},{b['lng']}"
            f"&travelmode={MODES.get(mode, MODES['driving'])['gmaps']}")


_SIDE = {"left": "sol", "right": "sağ", "slight left": "sol", "slight right": "sağ",
         "sharp left": "sol", "sharp right": "sağ"}
_TURN = {"uturn": "U dönüşü yapın", "sharp right": "Keskin sağa dönün", "right": "Sağa dönün",
         "slight right": "Hafif sağa dönün", "straight": "Düz devam edin",
         "slight left": "Hafif sola dönün", "left": "Sola dönün", "sharp left": "Keskin sola dönün"}
_CONT = {"uturn": "U dönüşü yapın", "sharp right": "Sağa doğru devam edin",
         "right": "Sağa doğru devam edin", "slight right": "Hafif sağdan devam edin",
         "straight": "Düz devam edin", "slight left": "Hafif soldan devam edin",
         "left": "Sola doğru devam edin", "sharp left": "Sola doğru devam edin"}
_COMPASS = ["kuzey", "kuzeydoğu", "doğu", "güneydoğu", "güney", "güneybatı", "batı", "kuzeybatı"]


def compass(deg) -> str:
    return _COMPASS[round(((float(deg or 0) % 360) + 360) % 360 / 45) % 8]


def _road(st: dict) -> str:
    name, ref = (st.get("name") or "").strip(), (st.get("ref") or "").strip()
    if name and ref and ref not in name:
        return f"{name} ({ref})"
    return name or ref


def step_text(st: dict) -> str:
    """OSRM adımı → Türkçe talimat (js/nav-core.js stepText ile aynı)."""
    typ, mod, road = st.get("type"), st.get("modifier") or "straight", _road(st)

    def with_road(t: str) -> str:
        return f"{t} · {road}" if road else t

    side = _SIDE.get(mod)
    if typ == "depart":
        c = compass(st.get("bearing_after"))
        return f"{road} üzerinde {c} yönünde ilerleyin" if road else f"{c.capitalize()} yönünde ilerleyin"
    if typ == "arrive":
        return ("Varış noktanız solunuzda" if "left" in mod else
                "Varış noktanız sağınızda" if "right" in mod else "Varış noktanıza ulaştınız")
    if typ == "turn":
        return with_road(_TURN.get(mod, "Dönün"))
    if typ == "end of road":
        if "left" in mod or "right" in mod:
            return with_road(f"Yolun sonunda {'sola' if 'left' in mod else 'sağa'} dönün")
        return with_road("Yolun sonunda düz devam edin")
    if typ == "fork":
        return with_road(f"Yol ayrımında {side + 'dan' if side else 'düz'} gidin")
    if typ == "merge":
        return with_road(f"{'Soldan' if side == 'sol' else 'Sağdan'} ana yola katılın" if side else "Ana yola katılın")
    if typ == "on ramp":
        return with_road(f"{'Soldaki' if side == 'sol' else 'Sağdaki'} bağlantı yoluna girin" if side else "Bağlantı yoluna girin")
    if typ == "off ramp":
        dest = (f"{st['exits']} numaralı " if st.get("exits") else "") + "çıkışı"
        t = (f"{'Soldaki' if side == 'sol' else 'Sağdaki'} {dest} kullanın" if side
             else f"{dest[0].upper() + dest[1:]} kullanın")
        return f"{t} · {st['destinations']}" if st.get("destinations") else with_road(t)
    if typ in ("roundabout", "rotary"):
        where = f"{st['rotary_name']} kavşağında" if st.get("rotary_name") else "Döner kavşakta"
        return with_road(f"{where} {st['exit']}. çıkıştan çıkın" if st.get("exit") else f"{where} devam edin")
    if typ == "roundabout turn":
        return with_road(f"Kavşakta {_TURN.get(mod, 'Devam edin').lower()}")
    if typ in ("exit roundabout", "exit rotary"):
        return with_road("Döner kavşaktan çıkın")
    if typ == "new name":
        return with_road("Düz devam edin")
    return with_road(_CONT.get(mod, "Devam edin"))


def fmt_dist(m: float) -> str:
    m = max(0.0, float(m or 0))
    if m < 1000:
        return f"{round(m / 10) * 10 if m < 100 else round(m / 50) * 50} m"
    return f"{m / 1000:.{1 if m < 10000 else 0}f} km".replace(".", ",")


def fmt_dur(s: float) -> str:
    mins = max(1, round((s or 0) / 60))
    if mins < 60:
        return f"{mins} dk"
    h, r = divmod(mins, 60)
    if h >= 24:
        return f"{h // 24} gün {h % 24} sa"
    return f"{h} sa {r} dk" if r else f"{h} sa"


def parse_osrm(j: dict, mode: str = "driving") -> list[dict]:
    if not isinstance(j, dict) or j.get("code") != "Ok" or not j.get("routes"):
        code = (j or {}).get("code") if isinstance(j, dict) else None
        raise RuntimeError("Bu iki nokta arasında rota bulunamadı." if code == "NoRoute"
                           else (j or {}).get("message") or "Rota hesaplanamadı.")
    out = []
    for r in j["routes"]:
        steps = []
        for leg in r.get("legs") or []:
            for s in leg.get("steps") or []:
                man = s.get("maneuver") or {}
                st = {"type": man.get("type"), "modifier": man.get("modifier"), "exit": man.get("exit"),
                      "bearing_after": man.get("bearing_after"), "name": s.get("name") or "",
                      "ref": s.get("ref") or "", "destinations": s.get("destinations") or "",
                      "exits": s.get("exits") or "", "rotary_name": s.get("rotary_name") or "",
                      "distance": float(s.get("distance") or 0), "duration": float(s.get("duration") or 0)}
                st["text"] = step_text(st)
                steps.append(st)
        steps = [s for i, s in enumerate(steps)
                 if s["type"] in ("arrive", "depart") or s["distance"] > 0 or i == len(steps) - 1]
        out.append({"mode": mode, "distance": float(r.get("distance") or 0),
                    "duration": float(r.get("duration") or 0), "steps": steps,
                    "summary": ", ".join(l.get("summary") for l in r.get("legs") or [] if l.get("summary"))})
    return out


WALK_MAX = 25000   # yürüyüş rotası bundan uzunsa araç rotası verilir (nav-core.js ile aynı)


def get_routes(a: dict, b: dict, mode: str = "driving", exact: bool = False) -> list[dict]:
    """Rotalar (ilk en iyi). Yürüyüş rotası WALK_MAX'tan uzunsa araç rotası döner; ilk rotada
    switched_from="walking" ve walk_distance olur. exact: kullanıcı yürüyüşü açıkça istedi."""
    if mode == "transit":
        raise RuntimeError("Toplu taşıma rotası için Google Haritalar bağlantısı kullanılır.")
    last: Exception | None = None
    for u in route_urls(a, b, mode):
        try:
            r = httpx.get(u, headers={"User-Agent": UA}, timeout=20)
            if r.status_code >= 500:
                raise RuntimeError(f"Rota sunucusu {r.status_code}")
            routes = parse_osrm(r.json(), mode)
        except (httpx.HTTPError, RuntimeError, ValueError) as e:
            last = e
            if isinstance(e, RuntimeError) and "bulunamadı" in str(e):
                raise
            continue
        if mode == "walking" and not exact and routes[0]["distance"] > WALK_MAX:
            try:
                car = get_routes(a, b, "driving")
                car[0]["switched_from"], car[0]["walk_distance"] = "walking", routes[0]["distance"]
                return car
            except RuntimeError:
                pass
        return routes
    raise RuntimeError(f"Rota hesaplanamadı: {last}")


def route_summary(route: dict, to_label: str = "", straight_m: float | None = None,
                  max_steps: int = 8) -> str:
    m = MODES.get(route["mode"], MODES["driving"])
    via = f", {route['summary']} üzerinden" if route.get("summary") else ""
    lines = [f"{to_label + ': ' if to_label else ''}{fmt_dist(route['distance'])}, yaklaşık "
             f"{fmt_dur(route['duration'])} ({m['label']}{via})."]
    if straight_m is not None:
        lines.append(f"Kuş uçuşu {fmt_dist(straight_m)}.")
    lines.append("Tarif:")
    for i, s in enumerate(route["steps"][:max_steps]):
        d = f" — {fmt_dist(s['distance'])}" if s["distance"] and s["type"] != "arrive" else ""
        lines.append(f"{i + 1}. {s['text']}{d}")
    if len(route["steps"]) > max_steps:
        lines.append(f"… {len(route['steps']) - max_steps} adım daha (tamamı ekranda).")
    return "\n".join(lines)


def reverse_geocode(c: dict) -> str:
    wait = 1.1 - (time.time() - _last_geo[0])
    if wait > 0:
        time.sleep(wait)
    _last_geo[0] = time.time()
    r = httpx.get("https://nominatim.openstreetmap.org/reverse",
                  params={"format": "jsonv2", "zoom": "18", "accept-language": "tr",
                          "lat": c["lat"], "lon": c["lng"]},
                  headers={"User-Agent": UA}, timeout=15)
    r.raise_for_status()
    return (r.json() or {}).get("display_name", "")


_HOME = re.compile(r"^(ev|eve|evim|evime|home)$")
_WORK = re.compile(r"^(iş|işe|işim|işime|ofis|ofise|work)$")


async def resolve_place(q: str, ctx, near: dict | None = None) -> dict:
    """'eve' / 'işe' / 'enlem,boylam' / adres → {lat, lng, label}."""
    cfg = getattr(ctx, "cfg", None)
    agent_cfg = getattr(cfg, "agent", None)
    s = str(q or "").strip()
    low = s.replace("İ", "i").replace("I", "ı").lower()
    saved_label = ""
    if _HOME.match(low) or _WORK.match(low):
        is_home = bool(_HOME.match(low))
        saved = getattr(agent_cfg, "home_location" if is_home else "work_location", "") or ""
        if not saved:
            raise RuntimeError(("Ev" if is_home else "İş") + " adresi kayıtlı değil; kullanıcıdan adresi iste "
                               f"(Ayarlar → {'Ev' if is_home else 'İş'} konumu).")
        s, saved_label = saved, ("Ev" if is_home else "İş")
    g = await asyncio.to_thread(geocode, s, near)
    if not g:
        raise RuntimeError(f'"{q}" bulunamadı; daha açık bir adres/yer adı dene.')
    label = saved_label or ", ".join(x.strip() for x in str(g.get("label") or q).split(",")[:2])
    return {"lat": g["lat"], "lng": g["lng"], "label": label}


async def _nav_show(ctx, **ev) -> None:
    bus = getattr(ctx, "bus", None)
    if bus is not None:
        prefer = "remote" if getattr(ctx, "source", "") == "ios" else "host"
        await bus.emit("nav_show", prefer=prefer, **ev)


@tool("""Yol tarifi ve mesafe/süre (Google Haritalar gibi): "İstanbul'a kaç km", "Kadıköy'e nasıl
giderim", "eve ne kadar sürer", "yürüyerek kaç dakika". Konumu kendisi alır (kullanıcıya konum SORMA).
destination: yer adı, adres, "en yakın …", "enlem,boylam", "eve" ya da "işe". mode: driving (varsayılan) |
walking (YALNIZCA kullanıcı yürüyerek derse) | cycling | transit. Mesafe, süre, kuş uçuşu ve Türkçe adım adım tarif döndürür; rotayı navigasyon
penceresinde gösterir.""", category=CAT, thread="loop")
async def get_directions(destination: str, origin: str = "", mode: str = "driving", show: bool = True,
                         ctx=None) -> ToolResult:
    mode = norm_mode(mode)
    try:
        frm = await resolve_place(origin, ctx) if origin else await locate(ctx)
        to = await resolve_place(destination, ctx, near=frm)
        straight = haversine(frm, to) * 1000
        if show:
            await _nav_show(ctx, to=to, **{"from": frm}, mode=mode)
        if mode == "transit":
            return ToolResult(text=f"{to['label']}: kuş uçuşu {fmt_dist(straight)}. Toplu taşıma rotası "
                                   f"(hat/saat) için Google Haritalar: {gmaps_link(frm, to, 'transit')}")
        routes = await asyncio.to_thread(get_routes, frm, to, mode)
    except (RuntimeError, httpx.HTTPError) as e:
        return ToolResult.error(f"Yol tarifi alınamadı: {e}")
    best, alts = routes[0], routes[1:]
    text = route_summary(best, to["label"], straight)
    if best.get("switched_from"):
        mode = "driving"
        text = f"Yürüyerek {fmt_dist(best['walk_distance'])}, çok uzak: araç rotası verildi.\n" + text
    if alts:
        text += "\nAlternatif: " + "; ".join(f"{fmt_dist(r['distance'])} / {fmt_dur(r['duration'])}"
                                             for r in alts)
    if frm.get("source") == "ip":
        text += "\n(Not: konum IP'den yaklaşık alındı; kesin değil.)"
    if show:
        text += "\nRota navigasyon penceresinde gösterildi; kullanıcı BAŞLAT'a basabilir."
    return ToolResult(text=text, data={"distance_m": best["distance"], "duration_s": best["duration"],
                                       "mode": mode, "to": to})


@tool("""Adım adım sesli NAVİGASYONU başlatır ("beni Galata Kulesi'ne götür", "eve navigasyon başlat",
"en yakın Burger King'e götür"). "En yakın …" isteğinde destination'a isteği olduğu gibi yaz (ör. "en yakın
Burger King"): araç kullanıcının çevresindeki EN YAKIN şubeyi seçer. mode: driving (varsayılan); walking
YALNIZCA kullanıcı yürüyerek derse. Telefondan istendiyse telefonda açılır (GPS ile canlı takip, sesli
yönlendirme, rotadan çıkınca yeniden hesaplar).""",
      category=CAT, thread="loop")
async def start_navigation(destination: str, mode: str = "driving", ctx=None) -> ToolResult:
    mode = norm_mode(mode)
    try:
        try:
            frm = await locate(ctx)
        except RuntimeError:
            frm = None
        to = await resolve_place(destination, ctx, near=frm)
    except (RuntimeError, httpx.HTTPError) as e:
        return ToolResult.error(f"Navigasyon başlatılamadı: {e}")
    await _nav_show(ctx, to=to, **{"from": frm}, mode=mode, start=True)
    where = "telefonda" if getattr(ctx, "source", "") == "ios" else "ekranda"
    return ToolResult(text=f"{to['label']} için navigasyon {where} başlatıldı"
                           f"{' (toplu taşıma: Google Haritalar açılır)' if mode == 'transit' else '; sesli yönlendirme açık'}.")


@tool("""Kullanıcının şu anki konumunu adresiyle söyler ("neredeyim", "hangi sokaktayım").""",
      category=CAT, thread="loop")
async def where_am_i(ctx=None) -> ToolResult:
    try:
        c = await locate(ctx)
        label = await asyncio.to_thread(reverse_geocode, c)
    except (RuntimeError, httpx.HTTPError) as e:
        return ToolResult.error(str(e))
    await _show(ctx, title="KONUMUNUZ", center={**c, "label": label or c.get("label", "")}, places=[],
                zoom=16, here=c)
    extra = ", IP'den yaklaşık" if c.get("source") == "ip" else ""
    return ToolResult(text=f"{label or c.get('label', '')} ({c['lat']:.5f}, {c['lng']:.5f}{extra}).")
