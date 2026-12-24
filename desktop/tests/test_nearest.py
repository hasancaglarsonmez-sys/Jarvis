"""Ekran görüntüsü: Kocaeli'de "en yakın Burger King" → Adana'ya 851 km, "7 gün 21 sa" (yaya).
Hedef çözümlemesi en yakın şubeyi seçmeli, şehir adları yine genel aramayla bulunmalı, uzak yürüyüş
rotası araca geçmeli."""

from jarvis.tools import maps

HERE = {"lat": 40.70, "lng": 29.93}           # Başiskele, Kocaeli
ADANA_BK = {"lat": "37.00", "lon": "35.32", "display_name": "Burger King, Seyhan, Adana",
            "category": "amenity", "type": "fast_food"}
IZMIT_BK = {"lat": "40.765", "lon": "29.94", "display_name": "Burger King, İzmit, Kocaeli",
            "category": "amenity", "type": "fast_food"}
GOLCUK_BK = {"lat": "40.72", "lon": "29.82", "display_name": "Burger King, Gölcük, Kocaeli",
             "category": "amenity", "type": "fast_food"}


def fake_nominatim(db):
    calls = []

    def nomi(q, limit=1, near=None, d=0.6, bounded=False):
        calls.append((q, bounded, d))
        rows = db.get(q, {})
        return list(rows.get("bounded" if bounded else "all", []))[:limit]
    return nomi, calls


def test_near_intent_and_place_name():
    assert maps.near_intent("en yakın Burger King") == (True, "Burger King")
    assert maps.near_intent("Burger King'e") == (False, "Burger King")
    assert maps.near_intent("yakındaki eczane") == (True, "eczane")
    assert maps.place_name("burger king") == "burger king"
    assert maps.place_name("Starbucks") == "starbucks"
    assert maps.place_name("en yakın eczane") == ""
    assert maps.place_name("5 yıldızlı restoran") == ""


def test_brand_name_picks_nearest_branch_not_far_city(monkeypatch):
    nomi, calls = fake_nominatim({"Burger King": {"bounded": [IZMIT_BK, GOLCUK_BK], "all": [ADANA_BK]}})
    monkeypatch.setattr(maps, "_nominatim", nomi)
    g = maps.geocode("Burger King", near=HERE)
    assert "İzmit" in g["label"], g           # en yakın şube (Gölcük'ten de yakın)
    assert maps.haversine(HERE, g) < 15
    assert calls[0][1] is True                 # önce çevrede arandı


def test_city_name_still_found_by_general_search(monkeypatch):
    street = {"lat": "40.71", "lon": "29.95", "display_name": "İstanbul Caddesi, Başiskele",
              "category": "highway", "type": "residential"}
    city = {"lat": "41.01", "lon": "28.97", "display_name": "İstanbul, Türkiye",
            "category": "boundary", "type": "administrative"}
    nomi, _ = fake_nominatim({"İstanbul": {"bounded": [street], "all": [city]}})
    monkeypatch.setattr(maps, "_nominatim", nomi)
    g = maps.geocode("İstanbul", near=HERE)
    assert g["label"] == "İstanbul, Türkiye"


def test_en_yakin_uses_osm_brand_search(monkeypatch):
    queries = []

    def overpass(q):
        queries.append(q)
        if "around:5000" in q:
            return {"elements": []}
        return {"elements": [
            {"lat": 40.765, "lon": 29.94, "tags": {"name": "Burger King", "amenity": "fast_food"}},
            {"lat": 40.72, "lon": 29.82, "tags": {"name": "Burger King", "brand": "Burger King"}},
        ]}
    monkeypatch.setattr(maps, "_overpass", overpass)
    monkeypatch.setattr(maps, "_nominatim", lambda *a, **k: [ADANA_BK])
    g = maps.geocode("en yakın Burger King", near=HERE)
    assert g["label"].startswith("Burger King") and maps.haversine(HERE, g) < 15
    assert '"name"~"burger[ -]?king",i' in queries[0] and '"brand"~' in queries[0]
    # ad/marka filtresiyle arandı: "burger" sözcüğü yüzünden yakındaki herhangi bir fast-food'a gidilmez
    assert not any("fast_food" in q for q in queries)
    assert "İzmit" not in g["label"] and abs(g["lat"] - 40.765) < 1e-6


def test_long_walking_route_switches_to_driving(monkeypatch):
    def route(dist, dur):
        return {"code": "Ok", "routes": [{"distance": dist, "duration": dur, "legs": [{"steps": [
            {"maneuver": {"type": "depart", "location": [29.93, 40.70]}, "distance": dist, "duration": dur,
             "name": "D100"},
            {"maneuver": {"type": "arrive", "location": [35.32, 37.0]}, "distance": 0, "duration": 0,
             "name": ""}]}],
            "geometry": {"coordinates": [[29.93, 40.70], [35.32, 37.0]]}}]}

    class R:
        status_code = 200

        def __init__(self, j):
            self._j = j

        def json(self):
            return self._j
    seen = []

    def get(url, **k):
        seen.append(url)
        return R(route(851000, 680000) if "routed-foot" in url else route(851000, 34000))
    monkeypatch.setattr(maps.httpx, "get", get)
    a, b = HERE, {"lat": 37.0, "lng": 35.32}
    r = maps.get_routes(a, b, "walking")
    assert r[0]["switched_from"] == "walking" and r[0]["duration"] == 34000
    assert maps.get_routes(a, b, "walking", exact=True)[0]["duration"] == 680000   # açıkça yürüyüş
    short = maps.get_routes(a, b, "driving")
    assert "switched_from" not in short[0]
