// Hava durumu (Open-Meteo, anahtarsız): weather aracı ve günlük brifing aynı veriyi kullanır.
export const WMO = { 0: "açık", 1: "çoğunlukla açık", 2: "parçalı bulutlu", 3: "kapalı", 45: "sisli", 48: "kırağılı sis", 51: "hafif çiseleme", 53: "çiseleme", 55: "yoğun çiseleme", 56: "donan çiseleme", 57: "donan çiseleme", 61: "hafif yağmurlu", 63: "yağmurlu", 65: "kuvvetli yağmurlu", 66: "donan yağmur", 67: "donan yağmur", 71: "hafif karlı", 73: "karlı", 75: "yoğun karlı", 77: "kar taneli", 80: "hafif sağanak", 81: "sağanak yağışlı", 82: "şiddetli sağanak", 85: "kar sağanağı", 86: "yoğun kar sağanağı", 95: "gök gürültülü fırtına", 96: "dolulu fırtına", 99: "şiddetli dolulu fırtına" };
const wet = (c) => c >= 51, snow = (c) => (c >= 71 && c <= 77) || c === 85 || c === 86, KEY = "jarvis.weather.v1", FRESH = 30 * 60e3, OLD = 3 * 3600e3;

/** Ev konumundan yalnız ilçe/şehir adı: açık adres (sokak, no, posta kodu) hava servisine gönderilmez. "Atatürk Cad. No 5, Bornova/İzmir" → ["İzmir", "Bornova"] */
export function placeNames(home) {
  const s = String(home || "").trim(); if (/^-?\d+(\.\d+)?\s*[,;]\s*-?\d+(\.\d+)?$/.test(s)) return [];
  return s.split(/[,/\n]+/).map((x) => x.replace(/\b\d{4,6}\b/g, "").trim()).filter((x) => x.length > 2 && !/\d|\b(cad|cadde|sok|sokak|sk|mah|mahalle|bulvar|blv|apt|no|daire|kat)/i.test(x) && !/^(türkiye|turkey|tr)$/i.test(x)).reverse().slice(0, 3);
}
const get = async (url, f) => { const r = await f(url, { signal: globalThis.AbortSignal?.timeout?.(9000) }); if (!r.ok) throw new Error("hava servisi HTTP " + r.status); return r.json(); };

/** Yanıt → { place, temp, feels, code, desc, wet, hi, lo, rain: { at, p, snow } | null, hours: [{ at, temp, p }], next: { hi, lo, desc, p } } */
export function digest(w, place = "", now = Date.now()) {
  const c = w?.current || {}, d = w?.daily || {}, H = w?.hourly || {}, ms = (s) => new Date(s).getTime(), n = (v) => (typeof v === "number" ? Math.round(v) : null);
  const hours = (H.time || []).map((t, i) => ({ at: ms(t), temp: n(H.temperature_2m?.[i]), p: H.precipitation_probability?.[i] ?? 0, code: H.weather_code?.[i] ?? 0 })).filter((x) => x.at > now - 3600e3 && x.at < now + 24 * 3600e3 && x.temp != null);
  const day = new Date(now).toDateString(), raining = wet(c.weather_code || 0), first = raining ? null : hours.find((x) => x.at > now && x.p >= 55 && wet(x.code) && (new Date(x.at).toDateString() === day || x.at - now < 8 * 3600e3));
  if (n(c.temperature_2m) == null) return null;
  return { place, temp: n(c.temperature_2m), feels: n(c.apparent_temperature), code: c.weather_code || 0, desc: WMO[c.weather_code] || "", wet: raining, hi: n(d.temperature_2m_max?.[0]), lo: n(d.temperature_2m_min?.[0]), wind: n(c.wind_speed_10m),
    rain: first ? { at: first.at, p: first.p, snow: snow(first.code) } : null, hours, next: d.time?.[1] ? { hi: n(d.temperature_2m_max?.[1]), lo: n(d.temperature_2m_min?.[1]), desc: WMO[d.weather_code?.[1]] || "", p: d.precipitation_probability_max?.[1] ?? 0 } : null, t: now };
}

/** Kayıtlı ev konumunun havası; 30 dk saklanır. Konum yoksa ya da servise ulaşılamıyorsa null (eski veri en çok 3 saat). */
export async function homeWeather(home, { fetcher = globalThis.fetch?.bind(globalThis), store = globalThis.localStorage, now = Date.now() } = {}) {
  home = String(home || "").trim(); if (!home || !fetcher) return null; let old = null;
  try { old = JSON.parse(store?.getItem(KEY) || "null"); } catch { /* bozuk kayıt */ }
  if (old?.home !== home) old = null; if (old?.w && now - old.w.t < FRESH) return digest(old.raw, old.w.place, now) || old.w;
  try {
    let at = old?.at || null; const m = /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/.exec(home); if (m) at = { lat: +(+m[1]).toFixed(2), lon: +(+m[2]).toFixed(2), place: "" };
    for (const q of at ? [] : placeNames(home)) { const r = (await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=3&language=tr`, fetcher)).results || [], x = r.find((y) => y.country_code === "TR") || r[0]; if (x) { at = { lat: x.latitude, lon: x.longitude, place: x.name }; break; } }
    if (!at) return null;
    const raw = await get(`https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lon}&current=temperature_2m,apparent_temperature,wind_speed_10m,weather_code&hourly=temperature_2m,precipitation_probability,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=auto&forecast_days=2`, fetcher);
    const w = digest(raw, at.place, now); if (w) { try { store?.setItem(KEY, JSON.stringify({ home, at, w, raw })); } catch { /* kota */ } } return w;
  } catch { return old?.w && now - old.w.t < OLD ? old.w : null; }
}
