// DÜNYA penceresi (film 1:28): siyah zemin, geniş mavi bant ve üstünde dönen gri-beyaz yerküre. Gündüz-gece sınırı ve güneşin tepede
// olduğu nokta saatten hesaplanır; işaretler gerçektir (saat dilimi meridyeni, Ayarlar'da enlem-boylam yazılıysa ev konumu).
// Kara verisi: Natural Earth 1:50m (kamu malı), 1° ızgara; satır satır koşu uzunlukları (2 karakter, 36 tabanı).

import { canvasFitter } from "./perf.js";
import { TAU, COND, clamp } from "./os-draw.js";

const LAND = "a0,a0,a0,a0,a0,a0,3y0b5r,2n01020k0c01020p5m,2i0q031d1x013e,2c0r021f1q0504070u062a,2c0n081a0u0f1v07020125,1w0205050203020i021g0w0b260523,1r0103030e020301020a071g0x040303260422,1m08040204010104020i081d02010y011b050v0d1v,1p01010b0309020c0l1424060q0p0n0802010w,1k0307030g01020801030n1123050q0r0r0113,1j09090204040105020c0l0z23030d010a1204050d0211,1i0h010303060102030f0j0y22040d0402010103011c0b060y,00021i03020f04020203030j0g0x22040b05011l020j0s01,0j0c0w0f0505030l0d0u010218091006012e0k,0h0o040f030g020806030301010a0c03010r150g0g010a050206012n020801,00020c1g01030105050302060204050a0e0q150o06020503010i012y,00050b240106040202090a0l1b0r0302020p012y,000906010227090c080k0b010z0s0101013s,000904280102090802020a0e0f0a0q0a030a053w,0601070401210204040d0d0c0h090o0b030b023y01,0i200402020109080d0a0l020q0c024d01,0f2108020402010105030g081c0c034e01,0e200g070m071b0c043s0302020a06,0f0h011h0g090n031c0d033q070909,0i0901020a190h0903021x0e053h010505030h,0m0401010e190f0a01041m0209030206053b0i030i,0m0201030g180f0f1j050e050101030101380h060h,0k020n1b0801020g1j040a03010504390i070h,0h030q1d070i1i040a0607380i070i,0f010v01011d020m1d090905023d0j060i,0d010x01021c030n1a040204063r01010d040k,1f1c020n1a040107023v0d030l,1g201a010406023u01020c020m,1g1x01021f02043w010210,1h1o030204041g01013x010210,1j1p05061c41020111,1k1n08041e3y030111,1k1p02011m12020b042d040111,1k1r1o0v030f042d17,1k1l01031q0e020e0909042d060111,1k1i1p0g0304020c0c07042c06050y,1j1i1q0c06010103040a0d070427090410,1k1i1p0c06010204030a0305040805240a0113,1k1f1s0a070205030105020o031w01070b0212,1k1e1t09080206010303030n051t020202030c0212,1l1c1u090g010403020n051s07040a0213,1l1b1v080e020602040n041t01020403090313,1m1a1y01060a0i020102012e0504060513,1n191y01040c0d010b2c0603040813,1n181y0i0p2c0602030617,1q131z0j0o2e09041a,1r111z0o05030c2e09021c,1r101z0q04070302022g08011d,1s01020w1z3o1m,1t01010j010406021z1m02201m,1u01010g0d021x1p021z1m,1t03010e0e031v1b010e031x1n,1v02010d0f021u1c020e0401021r1o,1w01020c0g011t1e020f0301021q1o,1w02020a2b1e020f02030a1g02011m,1x0202092a1g020l091d03021m,22080e0101041p1h030l091a05011n,2209080208021o1i020k0b0h050k1w,2209060409041l1i030j0e0e050f03011x,0o011e0905040e031h1i040h0f0c080d03021x,240901060a01030502011e1i030g0g0b0a0c03010b011m,270d201j030d0i0a0b0d0d021m,290b1z1k040a0k090c0e0c021m,2f091v1l03090m060i0b0b021m,2g091u1m02060p060i0b0b021m,2i071u1n01040s050i0b0b041k,2l041u1p0v050i0202070c0101021j,2m020b0101021h1n07010o050i0203060d0101021i,2m03070a010201011a1u0p040i0105040b0102031j,2o0202010304010a1b1t0p0301010h0205010h0101011i,2p03010j1b1r0r0102010h020n031i,2r01020j1a1r0u020h020l051h,2u0l1a1o0v020i020e0206021i,2v0o170a05181a0104030d031p,2u0q18010d161c0202040a041q,2v0q1p111e02020309051q,2u0r1p101g02010307071q,2t0t1n101i05050a08021f,2s0u1n0z1j050509020502021f,2g010a0x1l0y1l0405090901020101011b,2r101i0x1m050507020408031a,2r121h0v1o06030702030a03010513,2r161e0t1q040802030403010103020b10,2r171e0s1r030d040c0b06010r,2r1a1b0r1t020d0102010f0803030s,2r1a1b0r1u040p01030a07010o,2s191c0r1v070h0106090x,2t181c0r2106010203020b010104020209010m,2t181c0r270104010m030a010j,2u161d0s31010t,2u151f0r2h010101090111,2v131f0s08012906050111,2w111g0s07022806050310,2w111f0t07022303010705040z,2x101f0t0505210d04040z,2z0y1f0s0406220e03050x01,300x1f0q0606200o0v0201,310v1g0p0705210o0y,320u1h0m0905200r0w,320u1h0m09051x0v0f010f,320t1j0l08051v0y0g010e,320s1k0m07051u110t,310q1n0m08041u110t,310o1q0k09031u130s,310n1r0i0c011w130r,310n1r0i28140r,310n1r0i29130r,310m1t0g2a140q,310l1v0e2c120r,300m1v0e2c120r,300k1y0c2d120r,300k1y0b2f0a080i0s,300j1z092g090b0h0s,300i21022m040g01010e0t,2z0g5e0e0m0205,2z0g5h0a0o0105,2y0h5h0a0p0104,2y0g5k0201020r0402,2z0b6k0303,2y0c6l0203,2y095u030o0404,2y0a5t030n0306,2z085v010m0407,2y096h0309,2x086i0409,2x086j020a,2x096u,2w096v,2w083t0132,2x066x,2x0608036m,2x076w,2y066w,30060t0160,33026v,a0,a0,a0,a0,a0,a0,a0,3d026l,380501016l,38026q,360434070y0201010103010802050a02030915,3304330g01020h1s0y,35032x0t08210t,300301062n03030u072c0k,2w0203091w04020702010714032h010101010f,2x0701061e27032r0a,28040o0302061c28012u0a,1h020m0j0205010f19530d,1c0103010102010a0102091417530f,1002012517540h,0v27145d0h,0m2d135i02010d,0o2609010i06085n0d,0g040923040202020f080b5d0j,0u230c0306080c5f0j,0p2i0n5o0i,0q2k06660e,0b9h08,0008079l,00a0,00a0,00a0,00a0,00a0";
const D = Math.PI / 180;
let MASK = null;
function mask() {
  if (MASK) return MASK; MASK = new Uint8Array(360 * 180);
  LAND.split(",").forEach((row, y) => { let x = 0, v = 0; for (let i = 0; i < row.length; i += 2) { const n = parseInt(row.slice(i, i + 2), 36); if (v) MASK.fill(1, y * 360 + x, y * 360 + x + n); x += n; v ^= 1; } });
  return MASK;
}
/** Bu nokta kara mı? (derece) */
export const landAt = (lat, lon) => mask()[clamp(Math.floor(90 - lat), 0, 179) * 360 + ((Math.floor(lon + 180) % 360) + 360) % 360] === 1;

/** Güneşin tam tepede olduğu nokta (derece): mevsim eğikliği ve zaman denklemi, ~0,5° doğrulukla. */
export function sunAt(date = new Date()) {
  const n = date / 864e5 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * n) * D, L = 280.459 + 0.98564736 * n, l = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D, e = 23.439 * D;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / D, lat = Math.asin(Math.sin(e) * Math.sin(l)) / D, gmst = (18.697374558 + 24.06570982441908 * n) * 15, wrap = (v) => ((((v + 180) % 360) + 360) % 360) - 180;
  return { lat, lon: wrap(ra - gmst) };
}
/** O gün güneşin doğuşu ve batışı (yerel saat, dakika); kutup gündüzü/gecesinde null. */
export function sunTimes(lat, lon, date = new Date()) {
  const noon = new Date(date); noon.setHours(12, 0, 0, 0); const s = sunAt(noon), c = (Math.sin(-0.833 * D) - Math.sin(lat * D) * Math.sin(s.lat * D)) / (Math.cos(lat * D) * Math.cos(s.lat * D)); if (Math.abs(c) > 1) return null;
  const off = (((lon - s.lon + 540) % 360) - 180) * 4, mid = 720 - off, half = (Math.acos(c) / D) * 4; return { rise: mid - half, set: mid + half };
}
export const parsePlace = (s) => { const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(s || "")); return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? { lat: +m[1], lon: +m[2] } : null; };

const two = (n) => String(n).padStart(2, "0"), hm = (m) => `${two(Math.floor((((m % 1440) + 1440) % 1440) / 60))}:${two(Math.floor((((m % 1440) + 1440) % 1440) % 60))}`;
const deg = (v, a, b) => `${Math.abs(v).toFixed(1).replace(".", ",")}° ${v >= 0 ? a : b}`;

/** Yerküreyi N×N görüntüye çizer; lon0: ortadaki boylam. tilt: kameranın enlemi. */
function sphere(N, tilt = 16) {
  const c = document.createElement("canvas"); c.width = c.height = N; const g = c.getContext("2d"), im = g.createImageData(N, N), d = im.data, n = N * N, R = N / 2, st = Math.sin(tilt * D), ct = Math.cos(tilt * D), LAT = new Int16Array(n).fill(-1), LON = new Float32Array(n), Z = new Float32Array(n), A = new Uint8Array(n), M = mask(), SN = new Float32Array(180), CS = new Float32Array(180), CO = new Float32Array(720);
  for (let i = 0; i < 180; i++) { SN[i] = Math.sin((89.5 - i) * D); CS[i] = Math.cos((89.5 - i) * D); } for (let i = 0; i < 720; i++) CO[i] = Math.cos(i * 0.5 * D);
  for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++, k++) { const u = (x + 0.5 - R) / (R - 0.5), v = (R - y - 0.5) / (R - 0.5), q = u * u + v * v, r = Math.sqrt(q); if (r > 1 + 1.2 / R) continue; const z = Math.sqrt(Math.max(0, 1 - q)), Y = clamp(v * ct + z * st, -1, 1), W = z * ct - v * st; LAT[k] = clamp(Math.floor(90 - Math.asin(Y) / D), 0, 179); LON[k] = Math.atan2(u, W) / D; Z[k] = 0.34 + 0.66 * Math.pow(z, 0.55); A[k] = Math.round(255 * clamp((1 - r) * R + 0.9, 0, 1)); }
  return { c, draw(lon0, sun) {
    const sl = Math.sin(sun.lat * D), cl = Math.cos(sun.lat * D);
    for (let k = 0, o = 0; k < n; k++, o += 4) {
      const la = LAT[k]; if (la < 0) continue; let lo = lon0 + LON[k]; lo -= Math.floor(lo / 360) * 360; const on = M[la * 360 + ((lo + 180) % 360 | 0)], h = Math.abs(lo - sun.lon) % 360, s = SN[la] * sl + CS[la] * cl * CO[(h * 2 | 0) % 720], t = s < -0.08 ? 0 : s > 0.14 ? 1 : (s + 0.08) / 0.22, f = Z[k] * (0.72 + 0.28 * Math.max(0, s));
      const a = on ? 92 + 158 * t : 12 + 26 * t, e = on ? 1 : 1 + 2.6 * Math.max(0, 0.52 - Z[k]); d[o] = a * f * e; d[o + 1] = (on ? a + 4 : a + 13) * f * e; d[o + 2] = (on ? a + 7 : a + 24) * f * e; d[o + 3] = A[k];
    }
    g.putImageData(im, 0, 0);
  } };
}

/** DÜNYA penceresi. ws.home(): Ayarlar'daki ev konumu (metin). */
export function globeScene(c, ws) {
  const fit = canvasFitter(c, 1.5), tilt = 16; let S = null, last = -1, sun = null, sunT = -99;
  return (t) => {
    const { g, W, H, dpr } = fit(); if (W < 60 || H < 60) return; const now = new Date(), zone = -now.getTimezoneOffset() / 60, home = parsePlace(ws.home?.()), slim = W < 430 * dpr, foot = (slim ? 20 : 26) * dpr, by = Math.round(H * (slim ? 0.5 : 0.47)), R = slim ? Math.min((H - foot) * 0.4, W * 0.24) : Math.min(H * 0.375, W * 0.235), cx = Math.round(W * (slim ? 0.29 : 0.4)), cy = Math.round(slim ? (H - foot) * 0.5 : H * 0.46);   // slim: telefon penceresi, yazılar kürenin sağında
    if (t - sunT > 20) { sun = sunAt(now); sunT = t; }
    // kamera güneş ile ev/saat dilimi arasına bakar ve ağır ağır salınır: aydınlık yüz de bulunduğunuz yer de ekranda kalır
    const me = home ? home.lon : zone * 15, gap = ((((sun.lon - me + 180) % 360) + 360) % 360) - 180, lon0 = me + gap * 0.5 + (Math.abs(gap) < 50 ? 34 : 0) + Math.sin(t * 0.07) * 34, N = clamp(Math.round(R * 2), 60, 300);
    g.clearRect(0, 0, W, H); g.fillStyle = "rgba(3,7,10,.9)"; g.fillRect(0, 0, W, H);
    let q = g.createLinearGradient(0, by, W, H); q.addColorStop(0, "#2f7fa8"); q.addColorStop(0.55, "#23699a"); q.addColorStop(1, "#1b5488"); g.fillStyle = q; g.fillRect(0, by, W, H - by); g.fillStyle = "rgba(10,30,52,.32)"; g.fillRect(W * 0.22, by, W * 0.13, H - by); g.fillRect(W * 0.62, by, W * 0.09, H - by); g.fillStyle = "rgba(190,236,250,.7)"; g.fillRect(0, by, W, 1.4 * dpr);
    if (!S || S.c.width !== N) { S = sphere(N, tilt); last = -1; } if (t - last > 0.09 || t < last) { S.draw(lon0, sun); last = t; } g.imageSmoothingQuality = "high"; g.drawImage(S.c, cx - R, cy - R, R * 2, R * 2);
    { const h = g.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.16); h.addColorStop(0, "rgba(150,216,240,.34)"); h.addColorStop(1, "rgba(150,216,240,0)"); g.fillStyle = h; g.beginPath(); g.arc(cx, cy, R * 1.16, 0, TAU); g.arc(cx, cy, R * 0.985, 0, TAU, true); g.fill(); } g.strokeStyle = "rgba(206,232,242,.4)"; g.lineWidth = 1.2 * dpr; g.beginPath(); g.ellipse(cx, cy, R * 1.34, R * 0.34, -0.16, 0, TAU); g.stroke();
    // işaretler: küre üstündeki nokta + yanda etiketi (arka yüzdeyken soluk, kürenin kenarında)
    const pt = (lat, lon) => { const a = lat * D, b = (lon - lon0) * D, x = Math.cos(a) * Math.sin(b), y0 = Math.sin(a), z0 = Math.cos(a) * Math.cos(b), st = Math.sin(tilt * D), ct = Math.cos(tilt * D); return [cx + x * R, cy - (y0 * ct - z0 * st) * R, z0 * ct + y0 * st]; };
    const mark = (lat, lon, tx, ty, name, val, side) => {
      g.font = `600 ${Math.round(12.5 * dpr)}px ${COND}`; { const w = g.measureText(val).width + 9 * dpr; tx = side < 0 ? Math.max(tx, w) : Math.min(tx, W - w); }
      const [x, y, z] = pt(lat, lon), on = z > 0.02, ax = on ? x : cx + side * R * 1.02, ay = on ? y : cy; g.strokeStyle = `rgba(226,240,244,${on ? 0.7 : 0.25})`; g.lineWidth = dpr; g.beginPath(); g.moveTo(ax, ay); g.lineTo(tx - side * 16 * dpr, ty); g.lineTo(tx - side * 5 * dpr, ty); g.stroke(); g.fillStyle = "#f0f6f8"; g.beginPath(); g.arc(ax, ay, (on ? 3.2 : 1.8) * dpr, 0, TAU); g.arc(tx - side * 5 * dpr, ty, 2.2 * dpr, 0, TAU); g.fill();
      g.textAlign = side > 0 ? "left" : "right"; g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(160,198,208,.95)"; g.fillText(name, tx + side * 3 * dpr, ty - 1 * dpr); g.font = `600 ${Math.round(12.5 * dpr)}px ${COND}`; g.fillStyle = "#eef6f8"; g.fillText(val, tx + side * 3 * dpr, ty + 12 * dpr); g.textAlign = "left";
    };
    g.textBaseline = "alphabetic"; const row = (k, v, x, y, s) => { g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.fillStyle = "rgba(170,206,216,.9)"; g.fillText(k, x, y - s * 0.95); g.font = `300 ${Math.round(s)}px ${COND}`; g.fillStyle = "#f2f8fa"; g.fillText(v, x, y); }, T = (d, u) => (u ? `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}` : `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`), utc = `UTC${zone >= 0 ? "+" : "−"}${String(Math.abs(zone)).replace(".", ",")}`;
    if (slim) {
      const x = cx + R * 1.34 + 12 * dpr, h = H - foot, fs = clamp(h * 0.17, 15 * dpr, 25 * dpr), tip = (lat, lon, ty, k, v) => { const [px, py, z] = pt(lat, lon), on = z > 0.02, ax = on ? px : cx + R * 1.02, ay = on ? py : cy; g.strokeStyle = `rgba(226,240,244,${on ? 0.7 : 0.25})`; g.lineWidth = dpr; g.beginPath(); g.moveTo(ax, ay); g.lineTo(x - 11 * dpr, ty); g.lineTo(x - 4 * dpr, ty); g.stroke(); g.fillStyle = "#f0f6f8"; g.beginPath(); g.arc(ax, ay, (on ? 2.8 : 1.6) * dpr, 0, TAU); g.fill(); g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(160,198,208,.95)"; g.fillText(k, x, ty - 1 * dpr); g.font = `600 ${Math.round(11 * dpr)}px ${COND}`; g.fillStyle = "#eef6f8"; g.fillText(v, x, ty + 10.5 * dpr, W - x - 5 * dpr); };
      if (h > 104 * dpr) { tip(sun.lat, sun.lon, h * 0.12 + 2 * dpr, "GÜNEŞ TEPEDE", `${deg(sun.lat, "K", "G")} ${deg(sun.lon, "D", "B")}`); if (home) tip(home.lat, home.lon, h * 0.32, "EV KONUMU", `${deg(home.lat, "K", "G")} ${deg(home.lon, "D", "B")}`); else tip(0, zone * 15, h * 0.32, "SAAT DİLİMİ", utc); }
      row("YEREL SAAT", T(now), x, h * 0.7, fs); const s = home && h > 150 * dpr ? sunTimes(home.lat, home.lon, now) : null; if (s) { g.font = `500 ${Math.round(8.5 * dpr)}px ${COND}`; g.fillStyle = "rgba(170,206,216,.9)"; g.fillText(`DOĞUŞ ${hm(s.rise)} · BATIŞ ${hm(s.set)}`, x, h * 0.84, W - x - 5 * dpr); } else row("UTC", T(now, 1), x, h * 0.94, fs * 0.66);
      return hours(g, W, H, dpr, foot, now);
    }
    const sd = gap < 0 ? 1 : -1, X = (s) => cx + s * (R * 1.6 + 8 * dpr); mark(sun.lat, sun.lon, X(-sd), cy - R * 0.72, "GÜNEŞ TEPEDE", `${deg(sun.lat, "K", "G")} · ${deg(sun.lon, "D", "B")}`, -sd);
    if (home) { const s = sunTimes(home.lat, home.lon, now); mark(home.lat, home.lon, X(sd), cy - R * 0.5, "EV KONUMU", `${deg(home.lat, "K", "G")} · ${deg(home.lon, "D", "B")}`, sd); if (s) { g.font = `500 ${Math.round(9 * dpr)}px ${COND}`; g.textAlign = sd > 0 ? "left" : "right"; g.fillStyle = "rgba(160,198,208,.95)"; g.fillText(`DOĞUŞ ${hm(s.rise)} · BATIŞ ${hm(s.set)}`, X(sd) + sd * 3 * dpr, cy - R * 0.5 + 25 * dpr); g.textAlign = "left"; } }
    else mark(0, zone * 15, X(sd), cy - R * 0.5, "SAAT DİLİMİ", `${utc} · ${deg(zone * 15, "D", "B")}`, sd);
    // saatler
    const fs = clamp(H * 0.09, 16 * dpr, 30 * dpr);
    row("YEREL SAAT", T(now), W * 0.735, by + fs * 1.65, fs); row("UTC", T(now, 1), W * 0.735, by + fs * 3.1, fs * 0.72);
    hours(g, W, H, dpr, foot, now);
  };
  /** Günün 24 saati: geçen saatler dolu, şimdiki beyaz. */
  function hours(g, W, H, dpr, foot, now) {
    const h = now.getHours(), m = now.getMinutes(), x0 = 12 * dpr, w = (W - 24 * dpr) / 24, y = H - foot + (foot > 22 * dpr ? 6 : 10) * dpr; g.font = `500 ${Math.round(8 * dpr)}px ${COND}`; for (let i = 0; i < 24; i++) { g.fillStyle = i < h ? "rgba(92,190,214,.95)" : "rgba(8,26,44,.85)"; g.fillRect(x0 + i * w, y, w - 2 * dpr, 6 * dpr); if (i === h) { g.fillStyle = "#eef6f8"; g.fillRect(x0 + i * w, y, (w - 2 * dpr) * (m / 60), 6 * dpr); } if (i % 6 === 0) { g.fillStyle = "rgba(190,214,222,.8)"; g.fillText(two(i), x0 + i * w, y - 3 * dpr); } }
  };
}
