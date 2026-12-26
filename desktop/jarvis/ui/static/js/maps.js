// Harita ve yakındaki yerler: "bana en yakın 5 yıldızlı restoranı bul" gibi istekler.
// 1) Konum: cihaz GPS'i → ayarlardaki ev konumu → IP'den yaklaşık konum.
// 2) Yer arama: Gemini + Google Haritalar (puan, yorum sayısı, adres) → yoksa OpenStreetMap (puansız).
// 3) Gösterim: Leaflet ile koyu, atölye görünümlü harita penceresi + liste + yol tarifi bağlantıları.

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NOMINATIM = "https://nominatim.openstreetmap.org";

export function haversine(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const parseLatLng = (s) => {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(s || ""));
  return m ? { lat: +m[1], lng: +m[2] } : null;
};

/** Cihaz konumu. home: ayarlardaki ev konumu (adres ya da "enlem,boylam"). */
export async function getLocation({ home = "", timeout = 9000, allowGps = true } = {}) {
  if (allowGps && typeof navigator !== "undefined" && navigator.geolocation) {
    try {
      const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout, maximumAge: 120000, enableHighAccuracy: false }));
      return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0), source: "gps", label: "Bulunduğunuz konum" };
    } catch { /* izin yok / zaman aşımı */ }
  }
  if (home) {
    const ll = parseLatLng(home);
    if (ll) return { ...ll, source: "home", label: "Ev konumu" };
    const g = await geocode(home).catch(() => null);
    if (g) return { ...g, source: "home", label: g.label || home };
  }
  try {
    const j = await (await fetch("https://ipapi.co/json/")).json();
    if (j.latitude) return { lat: j.latitude, lng: j.longitude, source: "ip", accuracy: 5000, label: [j.city, j.country_name].filter(Boolean).join(", ") + " (yaklaşık)" };
  } catch { /* */ }
  throw new Error("Konum alınamadı. Konum iznini açın ya da Ayarlar → Ev konumu alanına adresinizi yazın.");
}

let lastGeo = 0;
async function nominatim(q, { limit = 1, near = null, d = 0.6, bounded = false } = {}) {
  const wait = 1100 - (Date.now() - lastGeo);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGeo = Date.now();
  const u = new URL(NOMINATIM + "/search");
  u.searchParams.set("format", "jsonv2"); u.searchParams.set("limit", String(limit)); u.searchParams.set("accept-language", "tr"); u.searchParams.set("q", q);
  if (near) u.searchParams.set("viewbox", `${near.lng - d},${near.lat + d},${near.lng + d},${near.lat - d}`);
  if (near && bounded) u.searchParams.set("bounded", "1");
  const j = await (await fetch(u)).json();
  return Array.isArray(j) ? j : [];
}

// "en yakın Burger King", "yakındaki eczane" → yakınlık isteği; "Burger King'e" → "Burger King"
const NEAR_RX = /(^|\s)(en\s+yakın(daki|ı)?|yakın(ım)?daki|yakınımda|yakında(ki)?|bana\s+yakın|civar(ım)?daki|etraftaki|nearest|nearby|closest)(?=\s|$|[,.!?])/giu;
export function nearIntent(q) {
  const raw = String(q || "");
  const nearest = new RegExp(NEAR_RX.source, "iu").test(raw);
  const clean = raw.replace(NEAR_RX, " ").replace(/['’][a-zçğıöşü]{1,4}(?=\s|$|[,.!?])/giu, "").replace(/\s+/g, " ").trim();
  return { nearest, q: clean || raw.trim() };
}
// tür sözcükleri dışında bir ad var mı? ("burger king" → ad; "5 yıldızlı restoran" → yalnız tür)
const STOP = /^(en|bir|bana|beni|bize|bul|göster|götür|açık|iyi|güzel|ucuz|uygun|popüler|meşhur|ünlü|şube|şubesi|nerede|var|mı|mi|yer|yeri|yerler|nöbetçi|\d+|yıldızlı|puanlı|saat|the|a)$/u;
export function placeName(q) {
  const words = nearIntent(q).q.toLocaleLowerCase("tr").split(/[\s,.;:!?]+/).filter(Boolean).filter((w) => !STOP.test(w));
  const named = words.some((w) => !OSM_TAGS.some(([re]) => re.test(w)));
  return named && words.length ? words.join(" ") : "";
}
const dKm = (a, r) => haversine(a, { lat: +r.lat, lng: +r.lon });
const fmtGeo = (r) => ({ lat: +r.lat, lng: +r.lon, label: r.display_name });
// yakında aynı adlı sokak/semt/köy çıksa da bu türler "yer adı" sayılır: genel aramaya bırakılır
const AREA = new Set(["highway", "place", "boundary", "landuse", "natural", "waterway", "railway"]);

/**
 * Adres/yer adı → koordinat (OpenStreetMap Nominatim, saniyede en fazla 1 istek).
 * near verilince Google Haritalar gibi davranır: işletme/mekân adları (ör. "Burger King") önce çevrede aranır ve
 * EN YAKINI seçilir; şehir/semt/sokak adları ("İstanbul", "Kadıköy") genel aramayla bulunur.
 * "en yakın …" isteğinde (ör. "en yakın eczane") OpenStreetMap'te tür/marka araması yapılır.
 */
export async function geocode(q, { near, quick = false } = {}) {
  const ll = parseLatLng(q);
  if (ll) return { ...ll, label: q };
  if (!near) { const r = (await nominatim(q))[0]; return r ? fmtGeo(r) : null; }
  const { nearest, q: name } = nearIntent(q);
  if (nearest) {
    const p = (await osmPlaces(name, near, 1).catch(() => []))[0];
    if (p) return { lat: p.lat, lng: p.lng, label: [p.name, p.address].filter(Boolean).join(", ") || name };
  }
  for (const d of quick ? [0.5] : [0.3, 1.5]) {
    const list = (await nominatim(name, { limit: 10, near, d, bounded: true })).filter((r) => nearest || !AREA.has(r.category));
    if (list.length) return fmtGeo(list.sort((a, b) => dKm(near, a) - dKm(near, b))[0]);
  }
  const r = (await nominatim(name, { near }))[0];
  return r ? fmtGeo(r) : null;
}

/** Koordinat → adres (OpenStreetMap Nominatim). */
export async function reverseGeocode(c) {
  const wait = 1100 - (Date.now() - lastGeo);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastGeo = Date.now();
  const u = new URL(NOMINATIM + "/reverse");
  u.searchParams.set("format", "jsonv2"); u.searchParams.set("zoom", "18"); u.searchParams.set("accept-language", "tr");
  u.searchParams.set("lat", c.lat); u.searchParams.set("lon", c.lng);
  const j = await (await fetch(u)).json();
  return j?.display_name ? { label: j.display_name, address: j.address || {} } : null;
}

// ------------------------------------------------------------ OpenStreetMap yedeği
const OSM_TAGS = [
  [/restoran|restaurant|lokanta|yemek|kebap|balık/i, '["amenity"="restaurant"]'],
  [/kafe|cafe|kahve|coffee/i, '["amenity"="cafe"]'],
  [/eczane|pharmacy/i, '["amenity"="pharmacy"]'],
  [/hastane|hospital|acil/i, '["amenity"="hospital"]'],
  [/benzin|akaryakıt|fuel|petrol/i, '["amenity"="fuel"]'],
  [/atm|bankamatik/i, '["amenity"="atm"]'],
  [/\bbanka|\bbank\b/i, '["amenity"="bank"]'],
  [/otel|hotel|konaklama|pansiyon/i, '["tourism"~"hotel|guest_house"]'],
  [/süpermarket|market|bakkal|grocery/i, '["shop"~"supermarket|convenience"]'],
  [/fırın|pastane|bakery|tatlı/i, '["shop"~"bakery|pastry|confectionery"]'],
  [/\bbar\b|pub|meyhane/i, '["amenity"~"bar|pub"]'],
  [/fast ?food|burger|döner|pizza|dürüm/i, '["amenity"="fast_food"]'],
  [/müze|museum/i, '["tourism"="museum"]'],
  [/otopark|parking/i, '["amenity"="parking"]'],
  [/park\b|bahçe/i, '["leisure"="park"]'],
  [/cami|mosque/i, '["amenity"="place_of_worship"]'],
  [/spor salonu|gym|fitness/i, '["leisure"="fitness_centre"]'],
  [/kuaför|berber|hairdresser/i, '["shop"="hairdresser"]'],
  [/veteriner|\bvet\b/i, '["amenity"="veterinary"]'],
  [/sinema|cinema/i, '["amenity"="cinema"]'],
  [/kütüphane|library/i, '["amenity"="library"]'],
  [/şarj|charging/i, '["amenity"="charging_station"]'],
];
async function overpass(q) {
  const resp = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  if (!resp.ok) throw new Error("OpenStreetMap yanıt vermedi (" + resp.status + ")");
  return resp.json();
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\"]/g, "\\$&");
/** Yakındaki yerler (OpenStreetMap). Ad/marka varsa ("Burger King") önce adla, yoksa türle ("eczane") arar; en yakın önce. */
export async function osmPlaces(query, center, count, radius = 3000) {
  const name = placeName(query);
  if (name) {
    // marka/ad: name ya da brand etiketinde geçen yerler, giderek genişleyen çevrede
    const re = reEsc(name).replace(/\s+/g, "[ -]?");
    for (const r of [5000, 25000, 80000]) {
      const q = `[out:json][timeout:25];(nwr(around:${r},${center.lat},${center.lng})["name"~"${re}",i];nwr(around:${r},${center.lat},${center.lng})["brand"~"${re}",i];);out center 60;`;
      const items = osmItems(await overpass(q));
      if (items.length) return sortNear(items, center);
    }
  }
  const tag = OSM_TAGS.find(([re]) => re.test(query))?.[1];
  if (!tag) {
    if (name) return [];
    const g = await geocode(query, { near: center, quick: true });
    return g ? [{ name: g.label.split(",")[0], address: g.label, lat: g.lat, lng: g.lng }] : [];
  }
  for (const r of [radius, radius * 3, radius * 8]) {
    const q = `[out:json][timeout:20];nwr(around:${r},${center.lat},${center.lng})${tag}["name"];out center 60;`;
    const items = osmItems(await overpass(q));
    if (items.length >= Math.min(count, 3) || r === radius * 8) return sortNear(items, center);
  }
  return [];
}
const sortNear = (items, c) => items.map((p) => ({ ...p, distance_km: +haversine(c, p).toFixed(2) })).sort((a, b) => a.distance_km - b.distance_km);
function osmItems(j) {
    return (j.elements || []).map((e) => {
      const t = e.tags || {};
      const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
      const addr = [t["addr:street"] && `${t["addr:street"]} ${t["addr:housenumber"] || ""}`.trim(), t["addr:district"] || t["addr:suburb"], t["addr:city"]].filter(Boolean).join(", ");
      return { name: t.name, address: addr, lat, lng, cuisine: t.cuisine, phone: t.phone || t["contact:phone"], website: t.website || t["contact:website"], hours: t.opening_hours };
    }).filter((p) => p.lat != null && p.name);
}

// ------------------------------------------------------------ Gemini + Google Haritalar
function parseJsonList(text) {
  const t = String(text || "");
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  const body = fence ? fence[1] : t.slice(t.indexOf("["), t.lastIndexOf("]") + 1);
  try { const j = JSON.parse(body); return Array.isArray(j) ? j : Array.isArray(j?.places) ? j.places : []; } catch { return []; }
}
const norm = (s) => String(s || "").toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

async function geminiPlaces(gemini, query, center, count, signal) {
  const prompt = `Konumum: ${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}${center.label ? ` (${center.label})` : ""}.
İstek: "${query}".
Google Haritalar verisini kullanarak isteğe en uygun en fazla ${count} yeri bul. "5 yıldızlı", "en iyi" gibi ifadelerde puanı en yüksek (tercihen 4.5 ve üzeri, yorum sayısı yeterli) yerleri seç; "en yakın" denirse uzaklığı da gözet.
YALNIZCA şu biçimde bir JSON dizisi döndür, başka metin yazma:
[{"name":"","rating":4.7,"reviews":1234,"address":"","lat":0,"lng":0,"price":"₺₺","open_now":true,"type":"","note":"kısa neden (Türkçe)"}]
Bilmediğin alanı null bırak.`;
  const r = await gemini.mapsGrounded(prompt, { lat: center.lat, lng: center.lng, signal });
  const list = parseJsonList(r.text);
  const chunks = r.chunks || [];
  const out = list.filter((p) => p && p.name).slice(0, count).map((p) => {
    const n = norm(p.name);
    const ch = chunks.find((c) => norm(c.title) === n) || chunks.find((c) => norm(c.title).includes(n) || n.includes(norm(c.title)));
    return {
      name: String(p.name), rating: num(p.rating), reviews: num(p.reviews), address: p.address || "", lat: num(p.lat), lng: num(p.lng),
      price: p.price || "", open_now: p.open_now ?? null, type: p.type || "", note: p.note || "", uri: ch?.uri || "", placeId: ch?.placeId || "",
    };
  });
  return { places: out, model: r.model, widget: r.widget || "", chunks };
}
const num = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

/**
 * Yakındaki yerleri bulur. { query, near, count, minRating, gemini, home, signal }
 * Dönüş: { center, places: [...], source: "google"|"osm", note }
 */
export async function findPlaces({ query, near = "", count = 5, minRating = 0, gemini = null, home = "", center = null, signal } = {}) {
  count = Math.max(1, Math.min(10, Number(count) || 5));
  if (!center) center = near ? await geocode(near) : await getLocation({ home });
  if (!center) throw new Error(`"${near}" bulunamadı.`);
  if (center.label === undefined) center.label = near;
  let places = [], source = "osm", note = "", model = "";
  if (gemini?.configured) {
    try {
      const g = await geminiPlaces(gemini, query, center, count, signal);
      places = g.places; model = g.model;
      if (places.length) source = "google";
    } catch (e) { note = "Google Haritalar araması yapılamadı (" + String(e.message || e).slice(0, 120) + "); OpenStreetMap kullanıldı."; }
  } else note = "Gemini anahtarı olmadığı için OpenStreetMap kullanıldı (puan bilgisi yok).";
  if (!places.length) {
    places = await osmPlaces(query, center, count);
    source = "osm";
  }
  // koordinatı olmayanları adresten bul
  for (const p of places) {
    if (p.lat == null || p.lng == null) {
      const g = await geocode(`${p.name}${p.address ? ", " + p.address : ""}`, { near: center, quick: true }).catch(() => null);
      if (g) { p.lat = g.lat; p.lng = g.lng; }
    }
    if (p.lat != null) p.distance_km = +haversine(center, p).toFixed(2);
  }
  places = places.filter((p) => p.lat != null);
  if (minRating && source === "google") places = places.filter((p) => p.rating == null || p.rating >= minRating);
  const { nearest } = nearIntent(query);
  if (source === "osm" || nearest) places.sort((a, b) => a.distance_km - b.distance_km);
  // "en yakın" istendi ama gelenler uzak: OpenStreetMap daha yakınını biliyor olabilir
  if (nearest && source === "google" && (!places.length || places[0].distance_km > 25)) {
    const o = await osmPlaces(query, center, count).catch(() => []);
    if (o.length && (!places.length || o[0].distance_km < places[0].distance_km / 2)) { places = o; source = "osm"; note = "Google sonuçları uzaktı; OpenStreetMap'teki en yakın yerler gösterildi."; }
  }
  places = places.slice(0, count);
  return { center, places, source, note, model };
}

export function placesText(res, query) {
  if (!res.places.length) return `"${query}" için yakında bir yer bulunamadı.${res.note ? " " + res.note : ""}`;
  const L = [`"${query}" — ${res.center.label || "konum"} çevresinde ${res.places.length} sonuç (${res.source === "google" ? "Google Haritalar" : "OpenStreetMap"}):`];
  res.places.forEach((p, i) => {
    const bits = [p.rating != null ? `★ ${p.rating}${p.reviews ? ` (${p.reviews} yorum)` : ""}` : "", p.distance_km != null ? `${p.distance_km} km` : "", p.price, p.open_now === true ? "şu an açık" : p.open_now === false ? "şu an kapalı" : ""].filter(Boolean).join(" · ");
    L.push(`${i + 1}. ${p.name}${bits ? " — " + bits : ""}${p.address ? `\n   ${p.address}` : ""}${p.note ? `\n   ${p.note}` : ""}${p.uri ? `\n   ${p.uri}` : ""}`);
  });
  if (res.note) L.push(res.note);
  L.push("Sonuçlar kullanıcıya haritada gösterildi.");
  return L.join("\n");
}

// ------------------------------------------------------------ harita penceresi
let leaflet = null;
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leaflet ??= new Promise((res, rej) => {
    const base = new URL("./vendor/leaflet/", import.meta.url).href;
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = base + "leaflet.css";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = base + "leaflet.js";
    s.onload = () => res(window.L);
    s.onerror = () => { leaflet = null; rej(new Error("Harita kütüphanesi yüklenemedi.")); };
    document.head.appendChild(s);
  });
  return leaflet;
}
const dirUrl = (p, from) => `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat},${from.lng}` : ""}&destination=${p.lat},${p.lng}${p.placeId ? `&destination_place_id=${encodeURIComponent(p.placeId)}` : ""}`;
const stars = (r) => (r == null ? "" : "★".repeat(Math.round(r)) + "☆".repeat(5 - Math.round(r)));

/** Harita penceresini açar. { title, center, places, source, here, zoom } */
// Harita karoları: anahtar gerektirmeyen OpenStreetMap (koyu görünüm CSS filtresiyle). CARTO artık anahtar
// istiyor ve karolara "API KEY REQUIRED" yazısı basıyor; bu yüzden varsayılan değil. Kullanıcı Ayarlar'dan
// kendi anahtarlı adresini (MapTiler, Stadia, Mapbox…) girebilir: localStorage "jarvis.mapTiles".
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> katkıcıları';
export const TILE_SOURCES = {
  dark: { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", dark: true, maxZoom: 19, attribution: OSM_ATTR },
  light: { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", dark: false, maxZoom: 19, attribution: OSM_ATTR },
};
const TILE_FALLBACK = { url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", subdomains: "abc", maxZoom: 19, attribution: OSM_ATTR + ' · <a href="https://www.openstreetmap.fr" target="_blank">OSM France</a>' };
export function tileSource() {
  let v = "";
  try { v = localStorage.getItem("jarvis.mapTiles") || ""; } catch { /* */ }
  if (TILE_SOURCES[v]) return TILE_SOURCES[v];
  if (/^https:\/\/\S+\{z\}\S*\{x\}\S*\{y\}/.test(v)) {
    return { url: v, dark: /[?&#]dark\b/.test(v), maxZoom: 20, subdomains: "abc", attribution: OSM_ATTR + " · " + (v.match(/^https:\/\/([^/]+)/)?.[1] || "") };
  }
  return TILE_SOURCES.dark;
}
export function setTileSource(v) { try { localStorage.setItem("jarvis.mapTiles", v || "dark"); } catch { /* */ } }
export function addTiles(L, map, root) {
  const src = tileSource();
  root.querySelector(".leaflet-tile-pane")?.classList.toggle("dark-tiles", !!src.dark);
  let ok = 0, bad = 0, layer = L.tileLayer(src.url, { maxZoom: src.maxZoom, subdomains: src.subdomains || "abc", attribution: src.attribution }).addTo(map);
  layer.on("tileload", () => ok++);
  layer.on("tileerror", () => {
    // ana kaynak hiç açılmıyorsa (engellenmiş ağ vb.) yedek OSM sunucusuna geç
    if (++bad >= 6 && !ok && layer._jarvisPrimary !== false) {
      map.removeLayer(layer);
      layer = L.tileLayer(TILE_FALLBACK.url, { maxZoom: TILE_FALLBACK.maxZoom, subdomains: TILE_FALLBACK.subdomains, attribution: TILE_FALLBACK.attribution }).addTo(map);
      layer._jarvisPrimary = false;
    }
  });
  return layer;
}

export async function openMap({ title = "HARİTA", center, places = [], source = "", here = null, zoom } = {}) {
  document.getElementById("map")?.remove();
  const root = document.createElement("div");
  root.id = "map"; root.className = "modal";
  root.innerHTML = `<div class="hud-box map-box">
    <h3>HARİTA · ${esc(String(title).toUpperCase().slice(0, 60))} <span class="hm">${places.length ? places.length + " SONUÇ" : ""}</span></h3>
    <div class="map-body"><div id="map-canvas"></div>
      <div class="map-list">${places.map((p, i) => `<div class="map-item" data-i="${i}">
        <div class="map-n">${i + 1}</div><div class="map-info"><b>${esc(p.name)}</b>
        ${p.rating != null ? `<div class="map-stars">${stars(p.rating)} <span>${p.rating}${p.reviews ? ` · ${p.reviews} yorum` : ""}</span></div>` : ""}
        <div class="muted">${esc([p.distance_km != null ? p.distance_km + " km" : "", p.price, p.open_now === true ? "AÇIK" : p.open_now === false ? "KAPALI" : ""].filter(Boolean).join(" · "))}</div>
        ${p.address ? `<div class="muted">${esc(p.address)}</div>` : ""}${p.note ? `<div class="map-note">${esc(p.note)}</div>` : ""}
        <div class="map-links"><a href="#" data-nav="${i}">🧭 YOL TARİFİ</a><a href="${esc(dirUrl(p, here || center))}" target="_blank" rel="noopener">GOOGLE ↗</a>${p.uri ? `<a href="${esc(p.uri)}" target="_blank" rel="noopener">GOOGLE HARİTALAR ↗</a>` : ""}</div></div></div>`).join("")}</div></div>
    <div class="map-foot"><span class="muted">${source === "google" ? "Yer bilgileri: Google Haritalar" : source === "osm" ? "Yer bilgileri: © OpenStreetMap katkıcıları (puan yok)" : ""}</span><span class="grow"></span><button class="btn" id="map-close">KAPAT</button></div>
  </div>`;
  (document.getElementById("app") || document.body).appendChild(root);
  root.querySelector("#map-close").onclick = () => root.remove();
  root.addEventListener("click", (e) => { if (e.target === root) root.remove(); });
  let L;
  try { L = await loadLeaflet(); } catch (e) { root.querySelector("#map-canvas").innerHTML = `<div class="muted" style="padding:20px">${esc(e.message)}</div>`; return root; }
  const m = L.map(root.querySelector("#map-canvas"), { zoomControl: true, attributionControl: true }).setView([center.lat, center.lng], zoom || 14);
  addTiles(L, m, root);
  const pin = (html, cls) => L.divIcon({ className: "map-pin " + cls, html, iconSize: [28, 28], iconAnchor: [14, 14] });
  const me = here || (center.source ? center : null);
  if (me) L.marker([me.lat, me.lng], { icon: pin("", "me") }).addTo(m).bindTooltip(me.label || "Siz");
  else if (!places.length && !center.overview) L.marker([center.lat, center.lng], { icon: pin("", "spot") }).addTo(m).bindTooltip(center.label || "");
  const marks = places.map((p, i) => L.marker([p.lat, p.lng], { icon: pin(String(i + 1), "place") }).addTo(m)
    .bindPopup(`<b>${esc(p.name)}</b>${p.rating != null ? `<br>★ ${p.rating}${p.reviews ? ` (${p.reviews})` : ""}` : ""}${p.distance_km != null ? `<br>${p.distance_km} km` : ""}`));
  const pts = [...places.map((p) => [p.lat, p.lng]), ...(me ? [[me.lat, me.lng]] : [])];
  if (pts.length > 1) m.fitBounds(pts, { padding: [36, 36], maxZoom: 16 });
  root.querySelectorAll("[data-nav]").forEach((a) => (a.onclick = (e) => {
    e.preventDefault();
    const p = places[+a.dataset.nav];
    root.remove();
    import("./nav.js").then((n) => n.openNav({ to: { lat: p.lat, lng: p.lng, label: p.name }, from: here || (center.source ? center : null) }));
  }));
  root.querySelectorAll(".map-item").forEach((el) => (el.onclick = (e) => {
    if (e.target.closest("a")) return;
    const i = +el.dataset.i; m.setView([places[i].lat, places[i].lng], 16); marks[i].openPopup();
    root.querySelectorAll(".map-item").forEach((x) => x.classList.toggle("on", x === el));
  }));
  setTimeout(() => m.invalidateSize(), 60);
  return root;
}
