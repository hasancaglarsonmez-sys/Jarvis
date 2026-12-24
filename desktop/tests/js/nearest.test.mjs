// Ekran görüntüsü: Kocaeli'de "en yakın Burger King" → Adana (851 km, "7 gün 21 sa" yaya).
import { test } from "node:test";
import assert from "node:assert/strict";
import { geocode, nearIntent, placeName, haversine } from "../../jarvis/ui/static/js/maps.js";
import { getRoutes, WALK_MAX } from "../../jarvis/ui/static/js/nav-core.js";

const HERE = { lat: 40.70, lng: 29.93 };
const row = (lat, lon, name, category = "amenity") => ({ lat: String(lat), lon: String(lon), display_name: name, category });
const ADANA = row(37.0, 35.32, "Burger King, Seyhan, Adana"), IZMIT = row(40.765, 29.94, "Burger King, İzmit, Kocaeli"), GOLCUK = row(40.72, 29.82, "Burger King, Gölcük, Kocaeli");
const json = (j) => ({ ok: true, status: 200, json: async () => j });

test("yakınlık isteği ve ad/tür ayrımı", () => {
  assert.deepEqual(nearIntent("en yakın Burger King"), { nearest: true, q: "Burger King" });
  assert.deepEqual(nearIntent("Burger King'e"), { nearest: false, q: "Burger King" });
  assert.equal(nearIntent("yakındaki eczane").q, "eczane");
  assert.equal(placeName("burger king"), "burger king");
  assert.equal(placeName("en yakın eczane"), "");
  assert.equal(placeName("5 yıldızlı restoran"), "");
});

test("marka adı: çevredeki en yakın şube, uzak şehirdeki değil; şehir adı genel aramayla", async () => {
  const calls = [];
  globalThis.fetch = async (u) => {
    const url = new URL(String(u)); calls.push(url);
    const q = url.searchParams.get("q"), bounded = url.searchParams.get("bounded") === "1";
    if (q === "Burger King") return json(bounded ? [GOLCUK, IZMIT] : [ADANA]);
    if (q === "İstanbul") return json(bounded ? [row(40.71, 29.95, "İstanbul Caddesi, Başiskele", "highway")] : [row(41.01, 28.97, "İstanbul, Türkiye", "boundary")]);
    return json([]);
  };
  const g = await geocode("Burger King", { near: HERE });
  assert.match(g.label, /İzmit/);
  assert.ok(haversine(HERE, g) < 15);
  assert.equal(calls[0].searchParams.get("bounded"), "1");
  const c = await geocode("İstanbul", { near: HERE });
  assert.equal(c.label, "İstanbul, Türkiye");
});

test("'en yakın Burger King': OpenStreetMap'te marka adıyla aranır (türle değil)", async () => {
  const qs = [];
  globalThis.fetch = async (u, o) => {
    if (String(u).includes("overpass")) {
      const q = decodeURIComponent(String(o.body).slice(5)); qs.push(q);
      return json({ elements: q.includes("around:5000") ? [] : [
        { lat: 40.765, lon: 29.94, tags: { name: "Burger King" } }, { lat: 40.72, lon: 29.82, tags: { brand: "Burger King", name: "Burger King" } }] });
    }
    return json([ADANA]);
  };
  const g = await geocode("en yakın Burger King", { near: HERE });
  assert.ok(g.label.startsWith("Burger King") && Math.abs(g.lat - 40.765) < 1e-6);
  assert.ok(qs[0].includes('"name"~"burger[ -]?king",i') && qs[0].includes('"brand"~'));
  assert.ok(!qs.some((q) => q.includes("fast_food")));
});

test("çok uzun yürüyüş rotası araca geçer; kullanıcı yürüyüşü seçtiyse geçmez", async () => {
  const route = (d, t) => ({ code: "Ok", routes: [{ distance: d, duration: t, geometry: { coordinates: [[29.93, 40.7], [35.32, 37]] },
    legs: [{ steps: [{ maneuver: { type: "depart", location: [29.93, 40.7] }, distance: d, duration: t, name: "D100" }, { maneuver: { type: "arrive", location: [35.32, 37] }, distance: 0, duration: 0 }] }] }] });
  const fetchFn = async (u) => json(u.includes("routed-foot") ? route(851000, 680000) : route(851000, 34000));
  const r = await getRoutes(HERE, { lat: 37, lng: 35.32 }, "walking", { fetchFn });
  assert.equal(r.switchedFrom, "walking"); assert.equal(r[0].mode, "driving"); assert.equal(r[0].duration, 34000);
  assert.ok(r.walkDistance > WALK_MAX);
  const w = await getRoutes(HERE, { lat: 37, lng: 35.32 }, "walking", { fetchFn, exact: true });
  assert.equal(w[0].duration, 680000);
});
