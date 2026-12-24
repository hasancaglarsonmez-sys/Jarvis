// Yol tarifi ve navigasyon çekirdeği (DOM'suz; Node testlerinde de çalışır).
// Rota: OSRM (anahtarsız) — FOSSGIS sunucuları (araç/yürüyüş/bisiklet), yedek: project-osrm (araç).
// Türkçe adım adım tarif, rotaya oturtma (snap), kalan mesafe/süre, sesli uyarı zamanlaması,
// rotadan çıkma algılama. Aynı kurallar PC'de jarvis/tools/maps.py içinde.

export const MODES = {
  driving: { label: "ARAÇ", icon: "🚗", fossgis: "car", gmaps: "driving", apple: "d", speech: [800, 200, 40], offRoute: 40, arrive: 30 },
  walking: { label: "YÜRÜYÜŞ", icon: "🚶", fossgis: "foot", gmaps: "walking", apple: "w", speech: [150, 40, 12], offRoute: 28, arrive: 15 },
  cycling: { label: "BİSİKLET", icon: "🚲", fossgis: "bike", gmaps: "bicycling", apple: "w", speech: [300, 80, 20], offRoute: 32, arrive: 20 },
  transit: { label: "TOPLU TAŞIMA", icon: "🚆", fossgis: "", gmaps: "transit", apple: "r", speech: [], offRoute: 0, arrive: 30 },
};
export function normMode(m) {
  const s = String(m || "").toLowerCase();
  if (/yür|yaya|walk|foot/.test(s)) return "walking";
  if (/bisik|bike|cycl/.test(s)) return "cycling";
  if (/toplu|otobüs|metro|tren|transit|bus/.test(s)) return "transit";
  return "driving";
}

export const ROUTE_ATTR = 'Rota: <a href="https://project-osrm.org" target="_blank">OSRM</a> · <a href="https://routing.openstreetmap.de" target="_blank">FOSSGIS</a> · © OpenStreetMap katkıcıları';

export function routeUrls(from, to, mode = "driving") {
  const ll = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  const q = "?overview=full&geometries=geojson&steps=true&alternatives=true";
  const m = MODES[mode] || MODES.driving;
  const urls = [];
  if (m.fossgis) urls.push(`https://routing.openstreetmap.de/routed-${m.fossgis}/route/v1/driving/${ll}${q}`);
  if (mode === "driving") urls.push(`https://router.project-osrm.org/route/v1/driving/${ll}${q}`);
  return urls;
}

export function externalLinks(from, to, mode = "driving") {
  const m = MODES[mode] || MODES.driving;
  const o = from ? `&origin=${from.lat},${from.lng}` : "";
  return {
    google: `https://www.google.com/maps/dir/?api=1${o}&destination=${to.lat},${to.lng}&travelmode=${m.gmaps}&dir_action=navigate`,
    apple: `https://maps.apple.com/?${from ? `saddr=${from.lat},${from.lng}&` : ""}daddr=${to.lat},${to.lng}&dirflg=${m.apple}`,
  };
}

// ----------------------------------------------------------------- Türkçe tarif
const SIDE = { left: "sol", right: "sağ", "slight left": "sol", "slight right": "sağ", "sharp left": "sol", "sharp right": "sağ" };
const TURN = {
  uturn: "U dönüşü yapın", "sharp right": "Keskin sağa dönün", right: "Sağa dönün", "slight right": "Hafif sağa dönün",
  straight: "Düz devam edin", "slight left": "Hafif sola dönün", left: "Sola dönün", "sharp left": "Keskin sola dönün",
};
const CONT = {
  uturn: "U dönüşü yapın", "sharp right": "Sağa doğru devam edin", right: "Sağa doğru devam edin", "slight right": "Hafif sağdan devam edin",
  straight: "Düz devam edin", "slight left": "Hafif soldan devam edin", left: "Sola doğru devam edin", "sharp left": "Sola doğru devam edin",
};
const COMPASS = ["kuzey", "kuzeydoğu", "doğu", "güneydoğu", "güney", "güneybatı", "batı", "kuzeybatı"];
export const compass = (deg) => COMPASS[Math.round((((deg || 0) % 360) + 360) % 360 / 45) % 8];

function roadName(st) {
  const name = (st.name || "").trim(), ref = (st.ref || "").trim();
  if (name && ref && !name.includes(ref)) return `${name} (${ref})`;
  return name || ref;
}

/** OSRM adımı → Türkçe talimat. { type, modifier, exit, name, ref, destinations, exits, rotary_name, bearing_after } */
export function stepText(st) {
  const type = st.type, mod = st.modifier || "straight", road = roadName(st);
  const withRoad = (t) => (road ? `${t} · ${road}` : t);
  switch (type) {
    case "depart": return road ? `${road} üzerinde ${compass(st.bearing_after)} yönünde ilerleyin` : `${compass(st.bearing_after)[0].toUpperCase() + compass(st.bearing_after).slice(1)} yönünde ilerleyin`;
    case "arrive": return mod === "left" || mod === "slight left" || mod === "sharp left" ? "Varış noktanız solunuzda" : mod === "right" || mod === "slight right" || mod === "sharp right" ? "Varış noktanız sağınızda" : "Varış noktanıza ulaştınız";
    case "turn": return withRoad(TURN[mod] || "Dönün");
    case "end of road": return withRoad(`Yolun sonunda ${mod.includes("left") ? "sola" : mod.includes("right") ? "sağa" : "düz"} ${mod.includes("left") || mod.includes("right") ? "dönün" : "devam edin"}`);
    case "fork": return withRoad(`Yol ayrımında ${SIDE[mod] ? SIDE[mod] + "dan" : "düz"} gidin`);
    case "merge": return withRoad(SIDE[mod] ? `${SIDE[mod] === "sol" ? "Soldan" : "Sağdan"} ana yola katılın` : "Ana yola katılın");
    case "on ramp": return withRoad(SIDE[mod] ? `${SIDE[mod] === "sol" ? "Soldaki" : "Sağdaki"} bağlantı yoluna girin` : "Bağlantı yoluna girin");
    case "off ramp": {
      const dest = (st.exits ? `${st.exits} numaralı ` : "") + "çıkışı";
      const t = SIDE[mod] ? `${SIDE[mod] === "sol" ? "Soldaki" : "Sağdaki"} ${dest} kullanın` : `${dest[0].toUpperCase() + dest.slice(1)} kullanın`;
      return st.destinations ? `${t} · ${st.destinations}` : withRoad(t);
    }
    case "roundabout": case "rotary": {
      const where = st.rotary_name ? `${st.rotary_name} kavşağında` : "Döner kavşakta";
      return withRoad(st.exit ? `${where} ${st.exit}. çıkıştan çıkın` : `${where} devam edin`);
    }
    case "roundabout turn": return withRoad(`Kavşakta ${TURN[mod]?.toLowerCase() || "devam edin"}`);
    case "exit roundabout": case "exit rotary": return withRoad("Döner kavşaktan çıkın");
    case "new name": return withRoad("Düz devam edin");
    case "continue": return withRoad(CONT[mod] || "Devam edin");
    default: return withRoad(CONT[mod] || "Devam edin");
  }
}

/** Ok simgesi için yön anahtarı. */
export function arrowKind(st) {
  if (!st) return "straight";
  if (st.type === "arrive") return "arrive";
  if (st.type === "roundabout" || st.type === "rotary") return "roundabout";
  const m = st.modifier || "straight";
  if (st.type === "fork" || st.type === "off ramp" || st.type === "on ramp" || st.type === "merge") return m.includes("left") ? "slight left" : m.includes("right") ? "slight right" : "straight";
  return m;
}

// ----------------------------------------------------------------- biçim
export function fmtDist(m) {
  m = Math.max(0, m || 0);
  if (m < 1000) return `${m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace(".", ",")} km`;
}
export function fmtDur(s) {
  const min = Math.max(1, Math.round((s || 0) / 60));
  if (min < 60) return `${min} dk`;
  const h = Math.floor(min / 60), r = min % 60;
  if (h >= 24) { const d = Math.floor(h / 24); return `${d} gün ${h % 24} sa`; }
  return r ? `${h} sa ${r} dk` : `${h} sa`;
}
/** Konuşma için mesafe ("200 metre", "1,5 kilometre"). */
export function sayDist(m) {
  if (m < 1000) return `${m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50} metre`;
  return `${(Math.round(m / 100) / 10).toString().replace(".", ",")} kilometre`;
}

// ----------------------------------------------------------------- geometri
const R = 6371000, D2R = Math.PI / 180;
export function dist(a, b) {
  const dLat = (b[0] - a[0]) * D2R, dLng = (b[1] - a[1]) * D2R;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * D2R) * Math.cos(b[0] * D2R) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
export function bearing(a, b) {
  const y = Math.sin((b[1] - a[1]) * D2R) * Math.cos(b[0] * D2R);
  const x = Math.cos(a[0] * D2R) * Math.sin(b[0] * D2R) - Math.sin(a[0] * D2R) * Math.cos(b[0] * D2R) * Math.cos((b[1] - a[1]) * D2R);
  return ((Math.atan2(y, x) / D2R) + 360) % 360;
}
/** p'nin [a,b] doğru parçasına izdüşümü: { t (0..1), d (m) } — yerel düzlem yaklaşımı. */
function project(p, a, b) {
  const k = Math.cos(a[0] * D2R) * 111320, ky = 110540;
  const ax = 0, ay = 0, bx = (b[1] - a[1]) * k, by = (b[0] - a[0]) * ky, px = (p[1] - a[1]) * k, py = (p[0] - a[0]) * ky;
  const L2 = bx * bx + by * by;
  let t = L2 ? ((px - ax) * bx + (py - ay) * by) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { t, d: Math.hypot(px - bx * t, py - by * t) };
}

/** OSRM rotası → gezinme için hazır rota. */
export function parseRoute(r, mode = "driving") {
  const geom = (r.geometry?.coordinates || []).map(([lng, lat]) => [lat, lng]);
  const cum = [0];
  for (let i = 1; i < geom.length; i++) cum.push(cum[i - 1] + dist(geom[i - 1], geom[i]));
  const steps = [];
  let gi = 0;
  for (const leg of r.legs || []) {
    for (const s of leg.steps || []) {
      const loc = [s.maneuver.location[1], s.maneuver.location[0]];
      // manevra noktasını geometride ileri doğru ara (rota kendini keserse yanlış eşleşmesin)
      let best = gi, bd = Infinity;
      for (let i = gi; i < Math.min(geom.length, gi + 4000); i++) { const d = dist(geom[i], loc); if (d < bd) { bd = d; best = i; } if (bd < 1) break; }
      gi = best;
      const st = { type: s.maneuver.type, modifier: s.maneuver.modifier, exit: s.maneuver.exit, bearing_after: s.maneuver.bearing_after,
        name: s.name || "", ref: s.ref || "", destinations: s.destinations || "", exits: s.exits || "", rotary_name: s.rotary_name || "",
        distance: s.distance || 0, duration: s.duration || 0, loc, at: cum[best] ?? 0 };
      st.text = stepText(st);
      steps.push(st);
    }
  }
  // ardışık "devam" adımlarını değil, yalnız anlamsız sıfır uzunluklu ara adımları at (varış hariç)
  const clean = steps.filter((s, i) => s.type === "arrive" || s.type === "depart" || s.distance > 0 || i === steps.length - 1);
  return { mode, distance: r.distance || cum.at(-1) || 0, duration: r.duration || 0, geom, cum, steps: clean,
    summary: (r.legs || []).map((l) => l.summary).filter(Boolean).join(", ") };
}

/** OSRM yanıtı → rotalar (ilk en iyi). */
export function parseOsrm(j, mode) {
  if (!j || j.code !== "Ok" || !j.routes?.length) throw new Error(j?.message || (j?.code === "NoRoute" ? "Bu iki nokta arasında rota bulunamadı." : "Rota hesaplanamadı."));
  return j.routes.map((r) => parseRoute(r, mode));
}

/** Yürüyüş rotası bundan uzunsa araç rotasına geçilir (851 km'ye "7 gün yürüyüş" gösterilmesin). */
export const WALK_MAX = 25000;

/**
 * Rota hesapla (ağ). fetchFn testte değiştirilebilir.
 * Yürüyüş rotası WALK_MAX'tan uzunsa araç rotası döner (routes.switchedFrom = "walking"); exact: kullanıcı
 * yürüyüşü kendisi seçtiyse geçilmez.
 */
export async function getRoutes(from, to, mode = "driving", { fetchFn = fetch, signal, exact = false } = {}) {
  if (mode === "transit") throw new Error("Toplu taşıma rotası için Google/Apple Haritalar açılır.");
  let last;
  for (const u of routeUrls(from, to, mode)) {
    let routes;
    try {
      const res = await fetchFn(u, { signal });
      if (!res.ok && res.status !== 400) throw new Error(`Rota sunucusu ${res.status}`);
      routes = parseOsrm(await res.json(), mode);
    } catch (e) { last = e; if (signal?.aborted) throw e; continue; }
    if (mode === "walking" && !exact && routes[0].distance > WALK_MAX) {
      const car = await getRoutes(from, to, "driving", { fetchFn, signal }).catch(() => null);
      if (car) { car.switchedFrom = "walking"; car.walkDistance = routes[0].distance; return car; }
    }
    return routes;
  }
  throw last || new Error("Rota hesaplanamadı.");
}

/** Rotanın sözlü/yazılı özeti. */
export function routeSummary(route, { toLabel = "", straight = null, maxSteps = 8 } = {}) {
  const m = MODES[route.mode] || MODES.driving;
  const lines = [`${toLabel ? toLabel + ": " : ""}${fmtDist(route.distance)}, yaklaşık ${fmtDur(route.duration)} (${m.label.toLowerCase()}${route.summary ? ", " + route.summary + " üzerinden" : ""}).`];
  if (straight != null) lines.push(`Kuş uçuşu ${fmtDist(straight)}.`);
  const st = route.steps;
  lines.push("Tarif:");
  st.slice(0, maxSteps).forEach((s, i) => lines.push(`${i + 1}. ${s.text}${s.distance && s.type !== "arrive" ? ` — ${fmtDist(s.distance)}` : ""}`));
  if (st.length > maxSteps) lines.push(`… ${st.length - maxSteps} adım daha (tamamı ekranda).`);
  return lines.join("\n");
}

// ----------------------------------------------------------------- gezinme durumu
/**
 * Konum güncellemelerinden gezinme durumunu üretir (DOM'suz).
 * update({lat,lng,accuracy}) → { s, cross, idx, next, toNext, remain, remainDur, offRoute, arrived, say[] }
 */
export class NavState {
  constructor(route) { this.setRoute(route); }
  setRoute(route) {
    this.route = route; this.seg = 0; this.offCount = 0; this.spoken = new Set(); this.arrived = false; this.lastIdx = -1;
    this.firstSaid = false;
  }
  snap(p) {
    const g = this.route.geom;
    if (g.length < 2) return { s: 0, cross: g.length ? dist(p, g[0]) : 0, seg: 0 };
    const scan = (from, to) => {
      let best = { cross: Infinity, s: 0, seg: from };
      for (let i = Math.max(0, from); i < Math.min(g.length - 1, to); i++) {
        const pr = project(p, g[i], g[i + 1]);
        if (pr.d < best.cross) best = { cross: pr.d, s: this.route.cum[i] + pr.t * (this.route.cum[i + 1] - this.route.cum[i]), seg: i };
      }
      return best;
    };
    let b = scan(this.seg - 30, this.seg + 400);
    if (b.cross > 60) { const all = scan(0, g.length); if (all.cross < b.cross) b = all; }
    this.seg = b.seg;
    return b;
  }
  update(fix) {
    const r = this.route, m = MODES[r.mode] || MODES.driving, p = [fix.lat, fix.lng];
    const { s, cross } = this.snap(p);
    const steps = r.steps;
    let idx = 0;
    for (let i = 0; i < steps.length; i++) if (steps[i].at <= s + 3) idx = i;
    if (idx >= steps.length - 1) idx = Math.max(0, steps.length - 2);
    const next = steps[idx + 1] || steps[idx];
    const toNext = Math.max(0, next.at - s);
    const total = r.cum.at(-1) || r.distance;
    const remain = Math.max(0, total - s);
    const cur = steps[idx], span = Math.max(1, next.at - cur.at), frac = Math.min(1, Math.max(0, (s - cur.at) / span));
    let remainDur = cur.duration * (1 - frac);
    for (let i = idx + 1; i < steps.length; i++) remainDur += steps[i].duration;
    if (!(remainDur > 0) && r.distance) remainDur = r.duration * (remain / r.distance);
    const acc = fix.accuracy || 10;
    const off = m.offRoute && cross > Math.max(m.offRoute, acc * 1.2) && acc < 100;
    this.offCount = off ? this.offCount + 1 : 0;
    const dest = r.geom.at(-1);
    const arrived = !this.arrived && (remain < m.arrive || (dest && dist(p, dest) < m.arrive));
    if (arrived) this.arrived = true;
    // sesli uyarılar
    const say = [];
    if (!this.firstSaid) {
      this.firstSaid = true;
      say.push(`Rota başladı. ${fmtDur(remainDur)}, ${sayDist(remain)}. ${steps[0]?.type === "depart" ? steps[0].text.split(" · ")[0] + "." : ""}`.trim());
    }
    if (arrived) say.push((steps.at(-1)?.text || "Varış noktanıza ulaştınız") + ".");
    else if (this.offCount < 3) {
      const key = (t) => `${idx + 1}:${t}`;
      if (idx !== this.lastIdx) {
        // yeni adıma geçildi: uzun düzlükse haber ver; zaten geçilmiş eşikleri işaretle
        this.lastIdx = idx;
        for (const t of m.speech) if (toNext < t * 0.7) this.spoken.add(key(t));
        if (idx > 0 && toNext > (m.speech[0] || 800) * 1.8 && next.type !== "arrive") say.push(`${sayDist(toNext)} boyunca devam edin.`);
      }
      for (const t of m.speech) {
        if (toNext <= t && !this.spoken.has(key(t))) {
          for (const u of m.speech) if (u >= t) this.spoken.add(key(u));
          const what = (next.text || "").split(" · ")[0];
          const road = (next.text || "").split(" · ")[1];
          if (next.type === "arrive") { if (t !== m.speech.at(-1)) say.push(`${sayDist(toNext)} sonra hedefinize varıyorsunuz.`); break; }
          if (t === m.speech.at(-1)) say.push(`${what}${road ? ", " + road : ""}.`);
          else say.push(`${sayDist(toNext)} sonra ${what.charAt(0).toLowerCase() + what.slice(1)}${road && t === m.speech[1] ? ", " + road : ""}.`);
          break;
        }
      }
    }
    return { s, cross, idx, cur, next, toNext, remain, remainDur, offRoute: this.offCount >= 3, arrived, say };
  }
}

/** Rotanın üzerinde, başlangıçtan d metre ilerideki nokta (önizleme/benzetim için). */
export function pointAt(route, d) {
  const { geom: g, cum } = route;
  if (!g.length) return null;
  if (d <= 0) return g[0];
  for (let i = 1; i < g.length; i++) {
    if (cum[i] >= d) { const t = (d - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]); return [g[i - 1][0] + (g[i][0] - g[i - 1][0]) * t, g[i - 1][1] + (g[i][1] - g[i - 1][1]) * t]; }
  }
  return g.at(-1);
}

// ----------------------------------------------------------------- hedef çözümleme
/** "eve", "işe" gibi kayıtlı yerler. */
export function savedPlace(q, { home = "", work = "" } = {}) {
  const s = String(q || "").toLocaleLowerCase("tr").trim();
  if (/^(ev|eve|evim|evime|home)$/.test(s)) return home || null;
  if (/^(iş|işe|işim|işime|ofis|ofise|work)$/.test(s)) return work || null;
  return undefined;
}
