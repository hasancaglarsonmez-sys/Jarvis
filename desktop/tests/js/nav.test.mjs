// Yol tarifi/navigasyon çekirdeği: OSRM ayrıştırma, Türkçe tarif, rotaya oturtma, sesli uyarı, rotadan çıkma.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseOsrm, stepText, fmtDist, fmtDur, sayDist, NavState, pointAt, getRoutes, routeUrls, normMode, savedPlace, routeSummary, externalLinks } from "../../jarvis/ui/static/js/nav-core.js";

const OSRM = JSON.parse(fs.readFileSync(new URL("../fixtures/osrm_route.json", import.meta.url), "utf8"));

test("Türkçe tarif metinleri", () => {
  assert.equal(stepText({ type: "turn", modifier: "right", name: "Bahariye Caddesi" }), "Sağa dönün · Bahariye Caddesi");
  assert.equal(stepText({ type: "turn", modifier: "slight left", name: "" }), "Hafif sola dönün");
  assert.equal(stepText({ type: "roundabout", exit: 2, name: "Kuşdili Caddesi" }), "Döner kavşakta 2. çıkıştan çıkın · Kuşdili Caddesi");
  assert.equal(stepText({ type: "off ramp", modifier: "right", exits: "12", destinations: "Ankara" }), "Sağdaki 12 numaralı çıkışı kullanın · Ankara");
  assert.equal(stepText({ type: "fork", modifier: "slight left", name: "O-4" }), "Yol ayrımında soldan gidin · O-4");
  assert.equal(stepText({ type: "depart", bearing_after: 90, name: "Moda Caddesi" }), "Moda Caddesi üzerinde doğu yönünde ilerleyin");
  assert.equal(stepText({ type: "arrive", modifier: "right" }), "Varış noktanız sağınızda");
  assert.equal(stepText({ type: "turn", modifier: "left", name: "Söğütlüçeşme Caddesi", ref: "D 100" }), "Sola dönün · Söğütlüçeşme Caddesi (D 100)");
  assert.equal(stepText({ type: "end of road", modifier: "left" }), "Yolun sonunda sola dönün");
});

test("biçimler", () => {
  assert.equal(fmtDist(47), "50 m"); assert.equal(fmtDist(430), "450 m"); assert.equal(fmtDist(1530), "1,5 km"); assert.equal(fmtDist(452300), "452 km");
  assert.equal(fmtDur(60 * 12), "12 dk"); assert.equal(fmtDur(3600 * 5 + 600), "5 sa 10 dk"); assert.equal(fmtDur(3600 * 2), "2 sa");
  assert.equal(sayDist(200), "200 metre"); assert.equal(sayDist(1250), "1,3 kilometre");
  assert.equal(normMode("yürüyerek"), "walking"); assert.equal(normMode("bisikletle"), "cycling"); assert.equal(normMode("metroyla"), "transit"); assert.equal(normMode(""), "driving");
  assert.equal(savedPlace("eve", { home: "Kadıköy" }), "Kadıköy"); assert.equal(savedPlace("işe", {}), null); assert.equal(savedPlace("İstanbul"), undefined);
});

test("OSRM yanıtı ayrıştırılır; adımlar geometri üzerinde sıralı", () => {
  const [r, alt] = parseOsrm(OSRM, "driving");
  assert.ok(alt && alt.distance > r.distance);
  assert.equal(r.distance, 1500);
  assert.deepEqual(r.steps.map((s) => s.type), ["depart", "turn", "roundabout", "turn", "arrive"]);
  for (let i = 1; i < r.steps.length; i++) assert.ok(r.steps[i].at > r.steps[i - 1].at, "sıra");
  assert.ok(Math.abs(r.steps[1].at - 300) < 5 && Math.abs(r.steps[4].at - 1500) < 8);
  const txt = routeSummary(r, { toLabel: "Söğütlüçeşme", straight: 900 });
  assert.match(txt, /^Söğütlüçeşme: 1,5 km, yaklaşık 3 dk \(araç, Bahariye Caddesi, Kuşdili Caddesi üzerinden\)/);
  assert.match(txt, /2\. Sağa dönün · Bahariye Caddesi — 400 m/);
  assert.throws(() => parseOsrm({ code: "NoRoute" }), /rota bulunamadı/);
});

test("gezinme: ilerleme, sesli uyarılar sırası, varış", () => {
  const [r] = parseOsrm(OSRM, "driving");
  const nav = new NavState(r);
  const said = [];
  let st;
  for (let d = 0; d <= 1500; d += 10) {
    const [lat, lng] = pointAt(r, d);
    st = nav.update({ lat, lng, accuracy: 8 });
    said.push(...st.say);
    if (d === 150) { assert.equal(st.idx, 0); assert.ok(Math.abs(st.toNext - 150) < 6); assert.match(st.next.text, /^Sağa dönün/); assert.ok(Math.abs(st.remain - 1350) < 8); }
    if (st.arrived) break;
  }
  assert.ok(st.arrived);
  assert.match(said[0], /^Rota başladı\. 3 dk, 1,5 kilometre\./);
  const i200 = said.findIndex((x) => /^200 metre sonra sağa dönün, Bahariye Caddesi\./.test(x));
  const iNow = said.findIndex((x) => /^Sağa dönün, Bahariye Caddesi\./.test(x));
  const iRb = said.findIndex((x) => /döner kavşakta 2\. çıkıştan çıkın/i.test(x));
  assert.ok(i200 > 0 && iNow > i200 && iRb > iNow, said.join(" | "));
  assert.equal(said.filter((x) => /^200 metre sonra sağa/.test(x)).length, 1, "aynı uyarı bir kez");
  assert.match(said.at(-1), /^Varış noktanız sağınızda\.$/);
  assert.equal(said.filter((x) => /Varış noktanız/.test(x)).length, 1);
  assert.ok(said.some((x) => /^200 metre sonra hedefinize varıyorsunuz/.test(x)));
});

test("rotadan çıkma 3 ardışık konumla algılanır; kaba GPS'te değil", () => {
  const [r] = parseOsrm(OSRM, "driving");
  const nav = new NavState(r);
  const [lat, lng] = pointAt(r, 100);
  nav.update({ lat, lng, accuracy: 5 });
  const away = { lat: lat, lng: lng + 0.0012, accuracy: 6 };   // ~100 m doğuda
  assert.equal(nav.update(away).offRoute, false);
  assert.equal(nav.update(away).offRoute, false);
  assert.equal(nav.update(away).offRoute, true);
  const nav2 = new NavState(r);
  for (let i = 0; i < 5; i++) assert.equal(nav2.update({ ...away, accuracy: 150 }).offRoute, false);
});

test("rota sunucusu: FOSSGIS → yedek; yürüyüş profili; dış bağlantılar", async () => {
  const from = { lat: 40.99, lng: 29.028 }, to = { lat: 40.997, lng: 29.0368 };
  assert.match(routeUrls(from, to, "walking")[0], /routing\.openstreetmap\.de\/routed-foot\/route\/v1\/driving\/29\.028000,40\.990000;29\.036800,40\.997000\?overview=full/);
  assert.equal(routeUrls(from, to, "walking").length, 1);
  const seen = [];
  const fetchFn = async (u) => { seen.push(u); if (u.includes("openstreetmap.de")) throw new Error("ağ yok"); return { ok: true, json: async () => OSRM }; };
  const routes = await getRoutes(from, to, "driving", { fetchFn });
  assert.equal(routes.length, 2);
  assert.match(seen[1], /router\.project-osrm\.org/);
  await assert.rejects(getRoutes(from, to, "transit", { fetchFn }), /Google\/Apple/);
  const l = externalLinks(from, to, "transit");
  assert.match(l.google, /travelmode=transit/); assert.match(l.apple, /dirflg=r/);
});
