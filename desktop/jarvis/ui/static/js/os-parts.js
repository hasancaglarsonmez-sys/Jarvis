// Jarvis OS elektronik parça kütüphanesi: projelerdeki kartlar ve modüller, gerçek mm ölçüleriyle 3D tarif olarak.
// Tarif biçimi model3d/spec.js ile aynıdır; böylece kartlar, sensörler ve Jarvis'in kendi 3D modelleri aynı çizim
// hattından (teknik çizgi → render, patlatılmış görünüm) geçer. Her parça bacaklarının yerini de verir: kablolar
// projedeki gerçek bağlantılara göre doğru bacaktan doğru bacağa gider. Çizimler özgündür, marka/logo içermez.
//
// Birim mm · x sağ, y yukarı, z izleyiciye doğru · baskı devrenin üstü y=0.

const D = 2.54;
/** Kutu: y taban yüksekliğidir. ex: patlatılmış görünümde kaç mm yükselir. */
const B = (id, sx, sy, sz, x, y, z, material, o = {}) => part({ id, shape: "box", size: [sx, sy, sz], pos: [x, y + sy / 2, z], material }, o);
const C = (id, r, h, x, y, z, material, o = {}) => part({ id, shape: "cylinder", r, h, pos: [x, y + h / 2, z], material, segments: o.seg || (r < 1.5 ? 12 : r < 5 ? 24 : 40) }, o);
const L = (id, profile, x, y, z, material, o = {}) => part({ id, shape: "lathe", profile, pos: [x, y, z], material, segments: 32 }, o);
const X = (id, points, depth, x, y, z, material, o = {}) => part({ id, shape: "extrude", points, depth, axis: "y", pos: [x, y + depth / 2, z], material, holes: o.holes }, o);
function part(p, { ex = null, seg, holes, ...o }) { if (ex !== null) p.explode = Array.isArray(ex) ? ex : [0, ex, 0]; return Object.assign(p, o); }
const rowX = (n, step = D) => ({ array: { count: n, step: [step, 0, 0] } });
const rowZ = (n, step = D) => ({ array: { count: n, step: [0, 0, step] } });

/** Baskı devre: köşesi kesik/delikli levha. pts: [x,z] çokgeni ya da [genişlik, derinlik]. */
function pcb(w, d, color, { holes = [], pts = null, h = 1.6, r = 1.2 } = {}) {
  const x = w / 2, z = d / 2;
  return X("pcb", pts || [[-x + r, -z], [x - r, -z], [x, -z + r], [x, z - r], [x - r, z], [-x + r, z], [-x, z - r], [-x, -z + r]], h, 0, -h, 0, "pcb",
    { color, holes: holes.map(([a, b, q]) => ({ circle: [a, b, q] })), ex: 0 });
}

/** Dişi pin sırası (şerit + delikler). names: null olan yer boş delik. */
function strip(P, pins, id, names, x0, z, { ex = 16, axis = "x", h = 8.5 } = {}) {
  const n = names.length, mid = ((n - 1) * D) / 2, ax = axis === "x";
  P.push(B(id, ax ? n * D : 2.5, h, ax ? 2.5 : n * D, x0 + (ax ? mid : 0), 0, z + (ax ? 0 : mid), "rubber", { ex }));
  P.push(B(id + "-d", 1.1, 0.3, 1.1, x0, h, z, "gold", { ex, ...(ax ? rowX(n) : rowZ(n)) }));
  names.forEach((s, i) => s != null && pins.push([s, [x0 + (ax ? i * D : 0), h + 0.6, z + (ax ? 0 : i * D)]]));
}
/** Kart kenarında lehim pedleri + alta inen erkek pinler. */
function legs(P, pins, id, names, x0, z, { ex = -9 } = {}) {
  const n = names.length;
  P.push(C(id + "-p", 0.95, 0.35, x0, 0, z, "gold", { ex: 3, ...rowX(n) }));
  P.push(B(id + "-s", n * D, 2.2, 2.4, x0 + ((n - 1) * D) / 2, -3.8, z, "rubber", { ex }));
  P.push(B(id + "-b", 0.64, 7.5, 0.64, x0, -10.6, z, "gold", { ex, ...rowX(n) }));
  names.forEach((s, i) => s != null && pins.push([s, [x0 + i * D, 1, z]]));
}
/** Modülün kısa erkek pin sırası (yatay duran modüller): kablo ucu. */
function head(P, pins, names, x0, z, y = 0, { step = D } = {}) {
  const n = names.length;
  P.push(B("pinler", n * step, 2.4, 2.4, x0 + ((n - 1) * step) / 2, y, z, "rubber", { ex: 7 }));
  P.push(B("pinler-u", 0.64, 8, 0.64, x0, y, z, "gold", { ex: 7, ...rowX(n, step) }));
  names.forEach((s, i) => pins.push([s, [x0 + i * step, y + 8, z]]));
}
/** Ayakta duran modülün alt bacakları. */
function feet(P, pins, names, x0, { z = 0, y = 0, len = 6, step = D } = {}) {
  P.push(B("bacak", 0.64, len, 0.64, x0, y, z, "gold", rowX(names.length, step)));
  names.forEach((s, i) => pins.push([s, [x0 + i * step, y + 0.4, z]]));
}
const chip = (P, id, w, d, x, z, { h = 1, y = 0, ex = 11, label, pins = true } = {}) => {
  P.push(B(id, w, h, d, x, y + 0.1, z, "carbon", { ex, label }));
  if (pins) P.push(B(id + "-a", w + 1.6, 0.25, d * 0.82, x, y, z, "steel", { ex }));
};
const usb = (P, id, x, z, { w = 7.5, d = 5.6, h = 2.6, ex = 8 } = {}) => {
  P.push(B(id, w, h, d, x, 0, z, "steel", { ex: [-6, ex, 0] }), B(id + "-ic", 0.6, h * 0.5, d * 0.66, x - w / 2, h * 0.25, z, "carbon", { ex: [-6, ex, 0] }));
};

// ================================================================= kartlar
const BOARD = {};

function unoLike(P, pins, w) {
  // sol taraf (USB, güç, reset) Uno ve Mega'da aynıdır; x0: kartın sol kenarı
  const x0 = -w / 2, X0 = (mil) => x0 + mil * 0.0254, Z = (mil) => 26.7 - mil * 0.0254;
  strip(P, pins, "dij-a", ["SCL", "SDA", "AREF", "GND.1", "13", "12", "11", "10", "9", "8"], X0(740), Z(2000), { ex: 17 });
  strip(P, pins, "dij-b", ["7", "6", "5", "4", "3", "2", "1", "0"], X0(1800), Z(2000), { ex: 17 });
  strip(P, pins, "guc", [null, "IOREF", "RESET", "3.3V", "5V", "GND.2", "GND.3", "VIN"], X0(1100), Z(100), { ex: 17 });
  P.push(B("usb", 16.2, 10.9, 12, x0 + 1.9, 0, Z(1500), "steel", { ex: [-10, 9, 0], label: "USB" }), B("usb-ic", 0.6, 7, 8.4, x0 - 6.3, 2, Z(1500), "carbon", { ex: [-10, 9, 0] }));
  P.push(B("jak", 13.6, 10.8, 9, x0 + 5, 0, Z(300), "rubber", { ex: [-10, 9, 0], label: "Güç girişi" }), C("jak-ic", 3.2, 0.6, x0 - 1.9, 5.1, Z(300), "steel", { axis: "x", ex: [-10, 9, 0] }));
  P.push(C("kon1", 3.2, 5.6, X0(720), 0, Z(560), "aluminum", { ex: 13, label: "Kondansatör" }), C("kon2", 3.2, 5.6, X0(720), 0, Z(850), "aluminum", { ex: 13 }));
  P.push(B("reg", 6.6, 1.7, 3.6, X0(980), 0, Z(330), "carbon", { ex: 10, label: "Regülatör" }));
  P.push({ ...C("kristal", 1.9, 9.6, X0(980), 0, Z(1050), "steel", { ex: 13, axis: "x", label: "Kristal 16 MHz" }) });
  chip(P, "usbmcu", 5, 5, X0(800), Z(1580), { h: 0.9 });
  P.push(B("reset", 6, 3.4, 6, X0(260), 0, Z(1960), "steel", { ex: 12 }), C("reset-b", 1.7, 1.2, X0(260), 3.4, Z(1960), "red", { ex: 14 }));
  P.push(B("led", 1.6, 0.8, 0.9, X0(1080), 0, Z(1760), "led", { color: "#ffb347", ex: 8, ...rowZ(3, 2.4) }));
}
const unoPcb = (w) => {
  const x = -w / 2, z = 26.7, p = (a, b) => [x + a * 0.0254, z - b * 0.0254], W = w / 0.0254;
  return [p(0, 0), p(W - 100, 0), p(W - 100, 60), p(W, 160), p(W, 1450), p(W - 100, 1550), p(W - 100, 2040), p(W - 160, 2100), p(0, 2100)];
};
const unoHoles = (w) => [[600, 2000], [550, 100], [2600, 1400], [2600, 300]].map(([a, b]) => [-w / 2 + a * 0.0254, 26.7 - b * 0.0254, 1.6]);

BOARD.uno = () => {
  const w = 68.6, P = [pcb(w, 53.4, "#0f6f86", { pts: unoPcb(w), holes: unoHoles(w) })], pins = [], X0 = (m) => -w / 2 + m * 0.0254, Z = (m) => 26.7 - m * 0.0254;
  unoLike(P, pins, w);
  strip(P, pins, "analog", ["A0", "A1", "A2", "A3", "A4", "A5"], X0(2000), Z(100), { ex: 17 });
  P.push(B("soket", 36, 2.6, 9.4, X0(1930), 0, Z(620), "rubber", { ex: 9 }), B("mcu", 35, 3.6, 7, X0(1930), 2.8, Z(620), "carbon", { ex: 21, label: "ATmega328P" }),
    C("mcu-c", 1.1, 0.2, X0(1930) - 16.4, 6.4, Z(620), "plastic", { ex: 21 }), B("mcu-b", 0.7, 2.2, 8.8, X0(1930) - 16.5, 1.8, Z(620), "steel", { ex: 15, ...rowX(14) }));
  P.push(B("icsp", 0.64, 8, 0.64, X0(2520), 0, Z(1140), "gold", { ex: 13, ...rowZ(3) }), B("icsp2", 0.64, 8, 0.64, X0(2420), 0, Z(1140), "gold", { ex: 13, ...rowZ(3) }));
  return { name: "Arduino Uno", parts: P, pins, size: [w, 53.4] };
};
BOARD.leonardo = () => {
  const w = 68.6, P = [pcb(w, 53.4, "#0f6f86", { pts: unoPcb(w), holes: unoHoles(w) })], pins = [], X0 = (m) => -w / 2 + m * 0.0254, Z = (m) => 26.7 - m * 0.0254;
  unoLike(P, pins, w);
  strip(P, pins, "analog", ["A0", "A1", "A2", "A3", "A4", "A5"], X0(2000), Z(100), { ex: 17 });
  chip(P, "mcu", 7, 7, X0(1800), Z(1050), { h: 1.1, ex: 20, label: "ATmega32U4" });
  return { name: "Arduino Leonardo", parts: P, pins, size: [w, 53.4] };
};
BOARD.mega = () => {
  const w = 101.6, P = [pcb(w, 53.4, "#0f6f86", { pts: unoPcb(w), holes: unoHoles(w) })], pins = [], X0 = (m) => -w / 2 + m * 0.0254, Z = (m) => 26.7 - m * 0.0254;
  unoLike(P, pins, w);
  strip(P, pins, "hab", ["14", "15", "16", "17", "18", "19", "20", "21"], X0(2700), Z(2000), { ex: 17 });
  strip(P, pins, "an-a", ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7"], X0(1950), Z(100), { ex: 17 });
  strip(P, pins, "an-b", ["A8", "A9", "A10", "A11", "A12", "A13", "A14", "A15"], X0(2850), Z(100), { ex: 17 });
  const cift = (o) => ["5V.2", ...Array.from({ length: 16 }, (_, i) => String(22 + o + i * 2)), "GND.4"].map((s) => (o ? s.replace("5V.2", "5V.3").replace("GND.4", "GND.5") : s));
  strip(P, pins, "cift-a", cift(0), X0(3700), Z(1880), { axis: "z", ex: 17 });
  strip(P, pins, "cift-b", cift(1), X0(3800), Z(1880), { axis: "z", ex: 17 });
  chip(P, "mcu", 14, 14, X0(2250), Z(1080), { h: 1.2, ex: 20, label: "ATmega2560" });
  return { name: "Arduino Mega 2560", parts: P, pins, size: [w, 53.4] };
};
BOARD.nano = () => {
  const P = [pcb(45, 18, "#12657c", { r: 0.5 })], pins = [], x0 = -7 * D;
  legs(P, pins, "ust", ["13", "3.3V", "AREF", "A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7", "5V", "RESET", "GND.1", "VIN"], x0, -7.62);
  legs(P, pins, "alt", ["12", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2", "GND.2", "RESET.2", "0", "1"], x0, 7.62);
  usb(P, "usb", -20, 0, { w: 9, d: 7.6, h: 3.9 });
  P.push({ ...B("mcu", 7, 1, 7, 2, 0.1, 0, "carbon", { ex: 15, label: "ATmega328P" }), rot: [0, 45, 0] });
  P.push(B("reset", 3.4, 1.8, 3, 11, 0, 0, "steel", { ex: 11 }), B("led", 1.4, 0.7, 0.8, 15, 0, -3, "led", { color: "#ffb347", ex: 9, ...rowZ(4, 2) }), B("kristal", 3.2, 1, 1.4, -5.5, 0, 3.6, "steel", { ex: 9 }));
  return { name: "Arduino Nano", parts: P, pins, size: [45, 18] };
};

function wroom(P, x, ex = 14) {
  // kablosuz modül: metal kapak + anten izi
  P.push(B("modul", 25.5, 0.8, 18, x, 0, 0, "carbon", { ex }), B("kapak", 17.6, 2.3, 15.8, x - 3, 0.8, 0, "aluminum", { ex: ex + 5, label: "ESP32 modülü" }));
  P.push({ id: "anten", shape: "tube", smooth: false, r: 0.28, material: "gold", explode: [0, ex, 0], label: "Anten", pos: [x + 9, 1, 0],
    path: [[-1.8, 0, -7.4], [2.6, 0, -7.4], [2.6, 0, -5], [-1.4, 0, -5], [-1.4, 0, -2.6], [2.6, 0, -2.6], [2.6, 0, -0.2], [-1.4, 0, -0.2], [-1.4, 0, 2.2], [2.6, 0, 2.2], [2.6, 0, 6.8]] });
}
function espBoard(name, left, right, w, d, zr, { dual = false, color = "#16191d", label = "ESP32 modülü" } = {}) {
  const P = [pcb(w, d, color, { r: 1 })], pins = [], n = left.length, x0 = ((n - 1) * D) / 2;
  // sıra modül ucundan (sağ) USB ucuna (sol) iner: listeyi soldan sağa çevir
  legs(P, pins, "ust", [...left].reverse(), -x0, -zr);
  legs(P, pins, "alt", [...right].reverse(), -x0, zr);
  wroom(P, w / 2 - 11.5);
  P.find((p) => p.id === "kapak").label = label;
  const ux = -w / 2 + 2.6;
  if (dual) { usb(P, "usb", ux, -5.6, { w: 7.2, d: 7.4 }); usb(P, "usb2", ux, 5.6, { w: 7.2, d: 7.4 }); } else usb(P, "usb", ux, 0);
  P.find((p) => p.id === "usb").label = "USB";
  for (const s of [-1, 1]) P.push(B(s < 0 ? "en" : "boot", 4, 1.9, 3, -w / 2 + (dual ? 12.5 : 5), 0, s * (dual ? 6.4 : 8), "steel", { ex: 11 }), C(s < 0 ? "en-b" : "boot-b", 0.9, 0.7, -w / 2 + (dual ? 12.5 : 5), 1.9, s * (dual ? 6.4 : 8), "carbon", { ex: 12 }));
  chip(P, "kopru", 5, 5, -w / 2 + (dual ? 18 : 13.5), 1.5, { h: 0.9, ex: 12, label: "USB köprüsü" });
  P.push(B("reg", 6.4, 1.6, 3.5, -w / 2 + (dual ? 24.5 : 19.6), 0, -3.6, "carbon", { ex: 10, label: "Regülatör 3.3V" }), B("led", 1.6, 0.8, 0.9, -w / 2 + (dual ? 24 : 18.6), 0, 4.6, "led", { color: "#ff5a4a", ex: 9 }));
  P.push(B("smd", 1.5, 0.6, 0.8, -w / 2 + (dual ? 27 : 22.5), 0, 1.6, "aluminum", { ex: 7, ...rowZ(4, 1.7) }));
  return { name, parts: P, pins, size: [w, d] };
}
BOARD.esp32 = () => espBoard("ESP32 DevKit",
  ["3V3", "EN", "36", "39", "34", "35", "32", "33", "25", "26", "27", "14", "12", "GND.1", "13", "9", "10", "11", "5V"],
  ["GND.2", "23", "22", "1", "3", "21", "GND.3", "19", "18", "5", "17", "16", "4", "0", "2", "15", "8", "7", "6"], 54.4, 27.9, 12.4);
BOARD.esp32s3 = () => espBoard("ESP32-S3 DevKit",
  ["3V3", "3V3.2", "RST", "4", "5", "6", "7", "15", "16", "17", "18", "8", "3", "46", "9", "10", "11", "12", "13", "14", "5V", "GND.1"],
  ["GND.2", "43", "44", "1", "2", "42", "41", "40", "39", "38", "37", "36", "35", "0", "45", "48", "47", "21", "20", "19", "GND.3", "GND.4"], 63, 28, 12.4, { dual: true, label: "ESP32-S3 modülü" });
BOARD.esp8266 = () => espBoard("NodeMCU ESP8266",
  ["A0", "RSV", "RSV.2", "SD3", "SD2", "SD1", "CMD", "SD0", "CLK", "GND.1", "3V3", "EN", "RST", "GND.2", "VIN"],
  ["D0", "D1", "D2", "D3", "D4", "3V3.2", "GND.3", "D5", "D6", "D7", "D8", "RX", "TX", "GND.4", "3V3.3"], 48.5, 26, 11.4, { label: "ESP8266 modülü" });
BOARD.pico = () => {
  const P = [pcb(51, 21, "#1c7a46", { r: 0.8, holes: [[-23.5, -5.7, 1.05], [-23.5, 5.7, 1.05], [23.5, -5.7, 1.05], [23.5, 5.7, 1.05]] })], pins = [], x0 = -9.5 * D;
  legs(P, pins, "alt", ["0", "1", "GND.1", "2", "3", "4", "5", "GND.2", "6", "7", "8", "9", "GND.3", "10", "11", "12", "13", "GND.4", "14", "15"], x0, 8.89);
  legs(P, pins, "ust", ["VBUS", "VSYS", "GND.5", "3V3_EN", "3V3", "ADC_VREF", "28", "GND.6", "27", "26", "RUN", "22", "GND.7", "21", "20", "19", "18", "GND.8", "17", "16"], x0, -8.89);
  usb(P, "usb", -23.4, 0, { w: 7.4, d: 7.6 });
  P.find((p) => p.id === "usb").label = "USB";
  chip(P, "mcu", 7, 7, 1.5, 0, { ex: 17, label: "RP2040" });
  chip(P, "flash", 4, 3, 11, 2.2, { h: 0.8, ex: 11, label: "Flash 2 MB" });
  P.push(B("bootsel", 4, 2, 3.4, -12.4, 0, -3.6, "steel", { ex: 11, label: "BOOTSEL" }), C("bootsel-b", 1, 0.6, -12.4, 2, -3.6, "plastic", { ex: 12 }), B("led", 1.4, 0.7, 0.8, -17.6, 0, 6, "led", { color: "#7dff9a", ex: 8 }), B("kristal", 3.2, 0.9, 2.5, 3, 0, 6, "steel", { ex: 10 }));
  return { name: "Raspberry Pi Pico", parts: P, pins, size: [51, 21] };
};
BOARD.pi = () => {
  const w = 85, d = 56, P = [pcb(w, d, "#1d7a45", { r: 3, holes: [[-39, -24.5, 1.35], [19, -24.5, 1.35], [-39, 24.5, 1.35], [19, 24.5, 1.35]] })], pins = [];
  const N = [["3V3", "5V"], ["2", "5V.2"], ["3", "GND.1"], ["4", "14"], ["GND.2", "15"], ["17", "18"], ["27", "GND.3"], ["22", "23"], ["3V3.2", "24"], ["10", "GND.4"], ["9", "25"], ["11", "8"], ["GND.5", "7"], ["0", "1"], ["5", "GND.6"], ["6", "12"], ["13", "GND.7"], ["19", "16"], ["26", "20"], ["GND.8", "21"]];
  const x0 = -34.2;
  P.push(B("gpio", 50.8, 2.5, 5, x0 + 9.5 * D, 0, -24.5, "rubber", { ex: 14, label: "GPIO 40 pin" }), B("gpio-a", 0.64, 8.5, 0.64, x0, 0, -23.23, "gold", { ex: 14, ...rowX(20) }), B("gpio-b", 0.64, 8.5, 0.64, x0, 0, -25.77, "gold", { ex: 14, ...rowX(20) }));
  N.forEach(([a, b], i) => pins.push([a, [x0 + i * D, 8.8, -23.23]], [b, [x0 + i * D, 8.8, -25.77]]));
  P.push(B("soc", 15, 2.2, 15, -13, 0, -2, "aluminum", { ex: 19, label: "İşlemci" }), B("ram", 11, 1.2, 14, 3.5, 0, -2, "carbon", { ex: 15, label: "RAM" }));
  P.push(B("wifi", 12, 1.6, 9.6, -32, 0, -10, "steel", { ex: 13, label: "Wi-Fi / BT" }));
  P.push(B("eth", 21.3, 13.5, 16, 34.4, 0, -17.6, "steel", { ex: [12, 9, 0], label: "Ethernet" }));
  for (const [i, z] of [[1, 1.2], [2, 19]]) P.push(B("usb" + i, 17.4, 15.6, 13.2, 36.2, 0, z, "steel", { ex: [12, 9, 0], ...(i === 1 ? { label: "USB 3" } : {}) }), B("usb" + i + "-ic", 0.5, 5, 11, 45, 1.6, z, i === 1 ? "energy" : "carbon", { ex: [12, 9, 0], array: { count: 2, step: [0, 7.4, 0] } }));
  P.push(B("usbc", 9, 3.2, 7.4, -31.3, 0, 25.4, "steel", { ex: [0, 7, 8], label: "USB-C güç" }), B("hdmi", 7, 3, 7.6, -16.5, 0, 25.2, "steel", { ex: [0, 7, 8], array: { count: 2, step: [13.4, 0, 0] } }), C("ses", 3.2, 12, 11, 3.2, 27, "rubber", { ex: [0, 7, 8], axis: "z" }));
  P.push(B("cam", 2.6, 5.4, 20, 2.6, 0, 14.6, "plastic", { ex: 11 }), B("dsi", 2.6, 5.4, 20, -40.6, 0, 1.5, "plastic", { ex: 11 }));
  chip(P, "pmic", 5, 5, -27, 12, { ex: 10 });
  return { name: "Raspberry Pi", parts: P, pins, size: [w, d] };
};

const BOARD_ALIAS = { "arduino-uno": "uno", "arduino-nano": "nano", "arduino-mega": "mega", "esp32-devkit-v1": "esp32", "esp32-devkit-c-v4": "esp32", "esp32-s3-devkitc-1": "esp32s3", "pi-pico": "pico", "pi-pico-w": "pico", picow: "pico", rp2040: "pico",
  raspberry: "pi", "raspberry-pi": "pi", rpi: "pi", pi4: "pi", pi5: "pi", nodemcu: "esp8266", nodemcuv2: "esp8266", "esp32-s3": "esp32s3", esp: "esp32" };
/** "wokwi-arduino-uno", "Arduino Uno", "esp32s3"… → kart anahtarı. */
export function boardKey(k) {
  const s = String(k || "").toLowerCase().replace(/^(wokwi|board)-/, "").replace(/\s+/g, "-");
  if (BOARD[s]) return s;
  if (BOARD_ALIAS[s]) return BOARD_ALIAS[s];
  for (const [rx, v] of [[/s3/, "esp32s3"], [/esp32/, "esp32"], [/8266|nodemcu|wemos|d1-mini/, "esp8266"], [/pico|rp2040/, "pico"], [/raspberry|(^|-)pi($|-|\d)/, "pi"], [/mega/, "mega"], [/nano/, "nano"], [/leonardo|micro/, "leonardo"]]) if (rx.test(s)) return v;
  return "uno";
}
const cache = new Map();
/** Kartın 3D tarifi ve bacakları: { name, spec, pins: [[ad, [x,y,z]]…], size }. */
export function boardModel(k) {
  const key = boardKey(k);
  if (!cache.has(key)) { const b = BOARD[key](); cache.set(key, { key, name: b.name, spec: { name: b.name, parts: b.parts }, pins: b.pins, size: b.size }); }
  return cache.get(key);
}

const ROOT = (s) => s.replace(/\.\d+$/, "");
const NODEMCU = { 16: "D0", 5: "D1", 4: "D2", 0: "D3", 2: "D4", 14: "D5", 12: "D6", 13: "D7", 15: "D8", 3: "RX", 1: "TX" };
/** Bacak adı eşleme ("GPIO21", "D13", "3.3V", "GND"…). Aynı adlı birden çok bacaktan near'a en yakını döner. */
export function findPin(board, name, near = null) {
  const m = typeof board === "string" ? boardModel(board) : board;
  let s = String(name || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!s) return null;
  const has = (q) => m.pins.filter(([n]) => n === q || ROOT(n) === q);
  const tries = [s];
  const num = /^(?:GPIO|GP|IO|BCM|PIN|D)_?(\d+)$/.exec(s)?.[1];
  if (num) tries.push(num);
  if (m.key === "esp8266" && /^\d+$/.test(num || s)) tries.push(NODEMCU[num || s] || "");
  if (/^(3[.,]?3V?|3V3|3V)$/.test(s)) tries.push("3V3", "3.3V");
  if (/^(5V|\+5V|VCC|VDD|V\+|VBUS|VIN|VSYS)$/.test(s)) tries.push("5V", "VBUS", "VIN", "VSYS", "3V3", "3.3V");
  if (/^(GND|VSS|V-|-|COM|AGND)/.test(s)) tries.push("GND");
  if (s === "VP") tries.push("36"); if (s === "VN") tries.push("39");
  if (s === "SDA") tries.push({ uno: "A4", nano: "A4", mega: "20", leonardo: "2", esp32: "21", esp32s3: "8", esp8266: "D2", pico: "4", pi: "2" }[m.key]);
  if (s === "SCL") tries.push({ uno: "A5", nano: "A5", mega: "21", leonardo: "3", esp32: "22", esp32s3: "9", esp8266: "D1", pico: "5", pi: "3" }[m.key]);
  if (/^TX/.test(s)) tries.push({ esp32: "1", esp32s3: "43", pico: "0", pi: "14" }[m.key] || "1"); if (/^RX/.test(s)) tries.push({ esp32: "3", esp32s3: "44", pico: "1", pi: "15" }[m.key] || "0");
  for (const q of tries) {
    const c = q ? has(q) : [];
    if (!c.length) continue;
    if (c.length === 1 || !near) return { name: c[0][0], p: c[0][1] };
    const d = (p) => (p[0] - near[0]) ** 2 + (p[2] - near[2]) ** 2;
    const best = c.reduce((a, b) => (d(b[1]) < d(a[1]) ? b : a));
    return { name: best[0], p: best[1] };
  }
  return null;
}

// ================================================================= modüller
const LEDC = { red: "#ff4a3d", green: "#5dff86", blue: "#4d8dff", yellow: "#ffd84a", white: "#f2f7ff", orange: "#ff9a3d", purple: "#b46bff", kırmızı: "#ff4a3d", yeşil: "#5dff86", mavi: "#4d8dff", sarı: "#ffd84a", beyaz: "#f2f7ff" };
const BAND = ["#15110f", "#6b3f22", "#c22f22", "#e67a1f", "#e8cf2f", "#2f8f43", "#2a55c4", "#7b3fb5", "#7d8488", "#eef0f0"];
/** Direnç değeri → renk halkaları (gerçek 4 bantlı kod). */
export function resistorBands(v) {
  const m = /([\d.,]+)\s*([kKmM]?)/.exec(String(v ?? "220"));
  let n = m ? parseFloat(m[1].replace(",", ".")) * (/k/i.test(m[2]) ? 1e3 : m[2] === "M" ? 1e6 : 1) : 220;
  if (!(n > 0)) n = 220;
  let e = Math.floor(Math.log10(n)) - 1, d = Math.round(n / 10 ** e);
  if (d >= 100) { d = Math.round(d / 10); e++; }
  return [BAND[Math.floor(d / 10)], BAND[d % 10], e === -1 ? "#c9a23a" : BAND[Math.max(0, Math.min(9, e))], "#c9a23a"];
}
const BLUE = "#1b5fa8", GREEN = "#1f7a45", BLACK = "#171a1e", PURPLE = "#5a2f8a", RED = "#a3232a";
const moduleBoard = (P, w, d, color, y = 0, holes = 2) => {
  const h = holes ? [[-w / 2 + 2.2, -d / 2 + 2.2, 1.1], [w / 2 - 2.2, -d / 2 + 2.2, 1.1]] : [];
  P.push(pcb(w, d, color, { holes: h, h: 1.4, r: 0.8 }));
};

/** Her modül: (c) → { parts, pins, k: sahnedeki büyütme }. c: { type, label, value, attrs, id }. */
const COMP = {
  led(c) {
    const col = LEDC[String(c.attrs?.color || "red").toLowerCase()] || (/^#/.test(c.attrs?.color || "") ? c.attrs.color : LEDC.red);
    const P = [L("mercek", [[0, 9.2], [1, 9], [1.9, 8.2], [2.5, 6.8], [2.5, 1], [3, 1], [3, 0], [0, 0]], 0, 9, 0, "led", { color: col, opacity: 0.86, ex: 5 }), C("anot", 0.32, 9, 1.27, 0, 0, "steel", { ex: -3 }), C("katot", 0.32, 9, -1.27, 0, 0, "steel", { ex: -3 })];
    return { parts: P, pins: [["A", [1.27, 0.5, 0]], ["C", [-1.27, 0.5, 0]]], k: 2 };
  },
  rgbled(c) { const r = COMP.led({ ...c, attrs: { color: "white" } }); return { ...r, pins: [["R", [2, 0.5, 0]], ["COM", [0.7, 0.5, 0]], ["G", [-0.7, 0.5, 0]], ["B", [-2, 0.5, 0]]] }; },
  resistor(c) {
    const b = resistorBands(c.attrs?.value ?? c.value), P = [L("govde", [[0, -3.3], [1, -3.2], [1.3, -2.6], [1, -1.9], [1, 1.9], [1.3, 2.6], [1, 3.2], [0, 3.3]], 0, 3, 0, "plastic", { color: "#d8c39a", axis: "x", ex: 0 })];
    b.forEach((col, i) => P.push(C("bant" + i, i === 0 || i === 3 ? 1.34 : 1.06, 0.55, [-2.5, -1.1, 0.1, 2.5][i], 2.7, 0, "plastic", { color: col, axis: "x", ex: 0 })));
    P.push({ id: "tel", shape: "tube", smooth: false, r: 0.3, material: "steel", explode: [0, 0, 0], path: [[-7, 0, 0], [-7, 3, 0], [7, 3, 0], [7, 0, 0]] });
    return { parts: P, pins: [["1", [-7, 0.3, 0]], ["2", [7, 0.3, 0]]], k: 1.9 };
  },
  button() {
    const P = [B("govde", 6, 3.5, 6, 0, 1, 0, "carbon", { ex: 0 }), B("plaka", 6, 0.3, 6, 0, 4.5, 0, "steel", { ex: 4 }), C("tus", 1.75, 1.5, 0, 4.7, 0, "red", { ex: 8 }), B("bacak", 0.7, 3.4, 0.4, -3.2, 0, -2.25, "steel", { ex: -3, mirror: ["x", "z"] })];
    return { parts: P, pins: [["1.L", [-3.2, 0.4, -2.25]], ["2.L", [-3.2, 0.4, 2.25]], ["1.R", [3.2, 0.4, -2.25]], ["2.R", [3.2, 0.4, 2.25]]], k: 2.1 };
  },
  servo() {
    const P = [B("govde", 22.8, 15.9, 12.2, 0, 0, 0, "plastic", { color: "#2b6fc9", ex: 0, label: "Gövde" }), B("flans", 32.2, 2.5, 12.2, 0, 15.9, 0, "plastic", { color: "#2b6fc9", ex: 5 }), B("ust", 22.8, 4.3, 12.2, 0, 18.4, 0, "plastic", { color: "#2b6fc9", ex: 9 }),
      C("disli", 5.9, 4, 5.4, 22.7, 0, "plastic", { color: "#2b6fc9", ex: 13, label: "Dişli kutusu" }), C("mil", 2.3, 3.2, 5.4, 26.7, 0, "plastic", { ex: 17 }),
      X("kol", [[-2.6, -2.2], [12, -1.4], [14, 0], [12, 1.4], [-2.6, 2.2], [-3.6, 0]], 1.6, 5.4, 29.9, 0, "plastic", { ex: 24, label: "Kol", holes: [[0, 0, 0.9], [11.4, 0, 0.6], [8.4, 0, 0.6]].map(([a, b, r]) => ({ circle: [a, b, r] })) }),
      C("vida", 1.2, 0.8, 5.4, 31.5, 0, "steel", { ex: 29 }), C("delik", 1.1, 2.7, -14, 15.8, 0, "carbon", { ex: 5, mirror: ["x"] }),
      B("fis", 2.6, 2.6, 7.8, -22, 0, 0, "rubber", { ex: [-6, 0, 0] })];
    ["#8a5a2b", "#d23b2e", "#e8a020"].forEach((col, i) => P.push({ id: "kablo" + i, shape: "tube", r: 0.6, material: "plastic", color: col, explode: [0, 0, 0], path: [[-11.4, 3, (i - 1) * 1.4], [-15, 3, (i - 1) * 1.8], [-21, 1.3, (i - 1) * 2.54]] }));
    return { parts: P, pins: [["GND", [-23.4, 1.3, -2.54]], ["V+", [-23.4, 1.3, 0]], ["PWM", [-23.4, 1.3, 2.54]]], k: 1, motion: { part: ["kol", "vida", "mil"], kind: "swing", pivot: [5.4, 0, 0], axis: "y" } };
  },
  hcsr04() {
    const P = [{ ...pcb(45, 20, BLUE, { holes: [[-20.4, -8, 1], [20.4, -8, 1], [-20.4, 8, 1], [20.4, 8, 1]] }), rot: [90, 0, 0], pos: [0, 16, 0] }];
    for (const s of [-1, 1]) P.push(C(s < 0 ? "verici" : "alici", 8, 12, s * 13, 10, 7, "aluminum", { axis: "z", ex: [0, 0, 11], label: s < 0 ? "Verici" : "Alıcı" }), C(s < 0 ? "ag1" : "ag2", 6.4, 0.5, s * 13, 15.75, 13.2, "carbon", { axis: "z", ex: [0, 0, 20] }),
      { id: s < 0 ? "hal1" : "hal2", shape: "torus", r: 7.2, tube: 0.5, axis: "z", pos: [s * 13, 16, 13.1], material: "steel", explode: [0, 0, 16] });
    P.push(B("kristal", 9, 3.4, 3.4, 0, 20.6, 2.4, "steel", { ex: [0, 0, 8] }), B("cip", 6, 4, 1.2, 0, 12.6, 1.4, "carbon", { ex: [0, 0, 6] }));
    const pins = []; feet(P, pins, ["VCC", "TRIG", "ECHO", "GND"], -1.5 * D, { len: 8 });
    return { parts: P, pins, k: 1 };
  },
  dht() {
    const P = [B("govde", 15.1, 20, 7.7, 0, 6, 0, "plastic", { ex: 0 }), B("kulak", 15.1, 5, 2.2, 0, 26, -2.6, "plastic", { ex: 0 }), C("delik", 1.6, 2.3, 0, 27.4, -2.6, "carbon", { axis: "z", ex: 0 })];
    for (let r = 0; r < 5; r++) P.push(B("izgara" + r, 2.6, 1.5, 0.5, -4.2, 9.4 + r * 3, 3.8, "carbon", { ex: [0, 0, 5], ...rowX(3, 4.2) }));
    const pins = []; feet(P, pins, ["VCC", "SDA", "NC", "GND"], -1.5 * D);
    return { parts: P, pins, k: 1.15 };
  },
  lcd() {
    const P = [{ ...pcb(80, 36, GREEN, { holes: [[-37.5, -15.5, 1.5], [37.5, -15.5, 1.5], [-37.5, 15.5, 1.5], [37.5, 15.5, 1.5]] }), rot: [90, 0, 0], pos: [0, 24, 0] }];
    P.push(B("cerceve", 71.2, 24.2, 7, 0, 11.9, 4.4, "steel", { ex: [0, 0, 9], label: "Çerçeve" }), B("cam", 64.5, 15, 0.5, 0, 16.5, 8, "led", { color: "#4fa3ff", ex: [0, 0, 16], label: "16×2 ekran" }));
    for (let r = 0; r < 2; r++) P.push(B("hucre" + r, 2.8, 5.2, 0.25, -28.1, 24.6 - r * 6.4, 8.4, "carbon", { color: "#173a63", ex: [0, 0, 16.4], ...rowX(16, 3.75) }));
    P.push(B("i2c", 42, 19, 1.4, -14, 14, -4, "pcb", { color: BLACK, ex: [0, 0, -9], label: "I2C çevirici" }));
    const pins = []; feet(P, pins, ["GND", "VCC", "SDA", "SCL"], -31, { z: -3 });
    return { parts: P, pins, k: 0.82 };
  },
  oled() {
    const P = [{ ...pcb(27, 27.5, BLUE, { holes: [[-11.4, -11.6, 1.1], [11.4, -11.6, 1.1], [-11.4, 11.6, 1.1], [11.4, 11.6, 1.1]] }), rot: [90, 0, 0], pos: [0, 20, 0] }];
    P.push(B("cam", 26.6, 19.2, 1.4, 0, 10.6, 1.1, "glass", { color: "#0d1b26", opacity: 0.92, ex: [0, 0, 7] }), B("ekran", 21.7, 10.9, 0.2, 0, 16.6, 1.95, "led", { color: "#8fd8ff", ex: [0, 0, 12], label: "0.96\" OLED" }), B("serit", 12, 4.6, 0.3, 0, 7.6, 1, "gold", { ex: [0, 0, 4] }));
    const pins = []; feet(P, pins, ["GND", "VCC", "SCL", "SDA"], -1.5 * D, { len: 8 });
    return { parts: P, pins, k: 1.2 };
  },
  buzzer() {
    const P = [C("govde", 6, 8.6, 0, 4, 0, "rubber", { ex: 0 }), C("delik", 1.3, 0.3, 0, 12.6, 0, "carbon", { ex: 6 }), { id: "halka", shape: "torus", r: 4, tube: 0.22, pos: [0, 12.7, 0], material: "steel", explode: [0, 3, 0] }, C("bacak", 0.35, 4.4, -3.8, 0, 0, "steel", { ex: -4, mirror: ["x"] })];
    return { parts: P, pins: [["1", [-3.8, 0.4, 0]], ["2", [3.8, 0.4, 0]]], k: 1.35 };
  },
  pot() {
    const P = [C("govde", 8.4, 6.5, 0, 3, 0, "aluminum", { ex: 0 }), C("bilezik", 3.4, 6, 0, 9.5, 0, "brass", { ex: 7 }), C("mil", 2.9, 9, 0, 15.5, 0, "aluminum", { ex: 14 }), B("isaret", 0.7, 0.4, 5, 0, 24.5, 0, "carbon", { ex: 14 }), B("bacak", 1.6, 0.5, 6, -5, 3, 9.6, "steel", { ex: 0, ...rowX(3, 5) })];
    return { parts: P, pins: [["GND", [-5, 3.6, 12]], ["SIG", [0, 3.6, 12]], ["VCC", [5, 3.6, 12]]], k: 1.05, motion: { part: ["mil", "isaret"], kind: "swing", pivot: [0, 0, 0], axis: "y" } };
  },
  soil() {
    const P = [X("sonda", [[-10, -8], [-10, 14], [-6.2, 44], [-3.8, 44], [-2.4, 16], [2.4, 16], [3.8, 44], [6.2, 44], [10, 14], [10, -8]], 1.5, 0, -1.5, -10, "pcb", { color: BLACK, ex: 0, label: "Sonda" })];
    P.push(B("iz", 2, 0.2, 24, -5.2, 0, 16, "gold", { ex: 3, mirror: ["x"] })); chip(P, "cip", 5, 4, 3, -11, { ex: 8 });
    const pins = []; head(P, pins, ["GND", "VCC", "SIG"], -D, -16);
    return { parts: P, pins, k: 0.9 };
  },
  relay() {
    const P = []; moduleBoard(P, 43, 17.5, BLUE);
    P.push(B("role", 19, 15.5, 15.4, 0.5, 0, 0, "plastic", { color: "#2a62b8", ex: 14, label: "Röle 10A" }), B("klemens", 8, 10, 15, -16, 0, 0, "plastic", { color: "#2f8f5b", ex: 9, label: "Klemens" }), C("vida", 2, 0.5, -16, 10, -5, "steel", { ex: 14, ...rowZ(3, 5) }), B("yarik", 3, 0.2, 0.5, -16, 10.5, -5, "carbon", { ex: 14, ...rowZ(3, 5) }));
    chip(P, "opto", 4.6, 6.4, 13, -3.4, { h: 2.6, ex: 9, label: "Optokuplör" }); P.push(B("led", 1.6, 0.8, 0.9, 13, 0, 5.6, "led", { color: "#ff5a4a", ex: 7 }));
    const pins = [["NC", [-20, 4, -5]], ["COM", [-20, 4, 0]], ["NO", [-20, 4, 5]]];
    P.push(B("pinler", 2.4, 2.4, 3 * D, 19.4, 0, 0, "rubber", { ex: 6 }), B("pinler-u", 0.64, 8, 0.64, 19.4, 0, -D, "gold", { ex: 6, ...rowZ(3) }));
    ["GND", "VCC", "IN"].forEach((s, i) => pins.push([s, [19.4, 8, (i - 1) * D]]));
    return { parts: P, pins, k: 1 };
  },
  neopixel() {
    const P = [X("pcb", Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * 6.2832) * 5, Math.sin((i / 24) * 6.2832) * 5]), 1.2, 0, -1.2, 0, "pcb", { color: BLACK, ex: 0 }), B("led", 5, 1.6, 5, 0, 0, 0, "plastic", { ex: 4 }), C("isik", 1.9, 0.3, 0, 1.6, 0, "led", { color: "#ff6ad5", ex: 7 })];
    return { parts: P, pins: [["VDD", [-4, 0.6, -3]], ["DOUT", [4, 0.6, -3]], ["VSS", [4, 0.6, 3]], ["DIN", [-4, 0.6, 3]]], k: 1.9 };
  },
  ring() {
    const P = [L("pcb", [[18.5, 0], [26, 0], [26, 1.6], [18.5, 1.6], [18.5, 0]], 0, -1.6, 0, "pcb", { color: BLACK, ex: 0 }), B("led", 5, 1.6, 5, 22.2, 0, 0, "plastic", { ex: 5, array: { count: 16, radial: "y" } }), C("isik", 1.9, 0.3, 22.2, 1.6, 0, "led", { color: "#7fe0ff", ex: 9, array: { count: 16, radial: "y" }, label: "16 × WS2812" })];
    return { parts: P, pins: [["GND", [-6, 0.6, 21]], ["VCC", [-2, 0.6, 22]], ["DIN", [2, 0.6, 22]], ["DOUT", [6, 0.6, 21]]], k: 0.9 };
  },
  ldr() {
    const P = []; moduleBoard(P, 30, 14, BLUE);
    P.push(C("ldr", 2.6, 2, 13, 3, 0, "plastic", { color: "#c9502f", axis: "x", ex: [7, 0, 0], label: "LDR" }), B("trim", 9.5, 4.8, 4.6, -2, 0, -3.4, "plastic", { color: "#2a62b8", ex: 9 }), C("trim-v", 1.1, 0.4, 1.4, 4.8, -3.4, "brass", { ex: 11 }));
    chip(P, "cip", 5, 4, 0, 3, { ex: 8 });
    const pins = []; P.push(B("pinler", 2.4, 2.4, 4 * D, -13.6, 0, 0, "rubber", { ex: 5 }), B("pinler-u", 0.64, 8, 0.64, -13.6, 0, -1.5 * D, "gold", { ex: 5, ...rowZ(4) }));
    ["VCC", "GND", "DO", "AO"].forEach((s, i) => pins.push([s, [-13.6, 8, (i - 1.5) * D]]));
    return { parts: P, pins, k: 1.25 };
  },
  pir() {
    const P = []; moduleBoard(P, 32.6, 24.6, GREEN);
    P.push(B("taban", 23.2, 2, 23.2, 0, 0, 0, "plastic", { ex: 5 }), L("kubbe", [[11.4, 0], [11.4, 3], [10.6, 6.4], [8.4, 9.6], [5, 11.8], [0, 12.6]], 0, 2, 0, "plastic", { ex: 13, label: "Fresnel mercek" }), C("sensor", 4.6, 4, 0, 2, 0, "steel", { ex: 8 }));
    const pins = []; head(P, pins, ["VCC", "OUT", "GND"], -D, 11);
    return { parts: P, pins, k: 1.05 };
  },
  ir() {
    const P = [B("govde", 5.8, 6.8, 4, 0, 7, 0, "carbon", { ex: 0 }), { id: "mercek", shape: "sphere", r: 2.4, pos: [0, 10.6, 2], material: "carbon", explode: [0, 0, 4] }, B("bacak", 0.5, 7, 0.5, -D, 0, 0, "steel", { ex: -3, ...rowX(3) })];
    return { parts: P, pins: [["DAT", [-D, 0.4, 0]], ["GND", [0, 0.4, 0]], ["VCC", [D, 0.4, 0]]], k: 2 };
  },
  keypad() {
    const P = [B("taban", 69, 1.2, 70, 0, 0, 0, "rubber", { ex: 0 }), B("kuyruk", 20, 0.4, 16, 0, 0.3, 42, "plastic", { ex: 0 })];
    for (let r = 0; r < 4; r++) P.push(B("tus" + r, 12.4, 1, 12, -24, 1.2, -24 + r * 16, r === 3 ? "red" : "plastic", { ex: 6, ...rowX(4, 16) }));
    return { parts: P, pins: ["R1", "R2", "R3", "R4", "C1", "C2", "C3", "C4"].map((s, i) => [s, [(i - 3.5) * D, 1, 50]]), k: 0.72 };
  },
  seg7() {
    const P = [B("govde", 12.6, 8, 19, 0, 3, 0, "carbon", { ex: 0 })], S = [[0, -6.8, 6, 1.2], [3.6, -3.4, 1.2, 5.6], [3.6, 3.4, 1.2, 5.6], [0, 6.8, 6, 1.2], [-3.6, 3.4, 1.2, 5.6], [-3.6, -3.4, 1.2, 5.6], [0, 0, 6, 1.2]];
    S.forEach(([x, z, w, d], i) => P.push(B("seg" + i, w, 0.3, d, x, 11, z, "led", { color: "#ff4a3d", ex: 4 })));
    P.push(B("bacak", 0.5, 3.4, 0.5, -5.08, 0, 7.6, "steel", { ex: -3, ...rowX(5), mirror: ["z"] }));
    return { parts: P, pins: ["E", "D", "COM", "C", "DP"].map((s, i) => [s, [(i - 2) * D, 0.5, 7.6]]).concat(["G", "F", "COM.2", "A", "B"].map((s, i) => [s, [(i - 2) * D, 0.5, -7.6]])), k: 1.35 };
  },
  slide() {
    const P = [B("govde", 8.6, 3.8, 3.6, 0, 2.4, 0, "steel", { ex: 0 }), B("topuz", 1.6, 4, 1.5, -1.4, 6.2, 0, "carbon", { ex: 5 }), B("bacak", 0.6, 2.6, 0.4, -D, 0, 0, "steel", { ex: -3, ...rowX(3) })];
    return { parts: P, pins: [["1", [-D, 0.4, 0]], ["2", [0, 0.4, 0]], ["3", [D, 0.4, 0]]], k: 2 };
  },
  stepper() {
    const s = 21.15, e = 4, K = [[-s + e, -s], [s - e, -s], [s, -s + e], [s, s - e], [s - e, s], [-s + e, s], [-s, s - e], [-s, -s + e]], in2 = K.map(([a, b]) => [a * 0.97, b * 0.97]);
    const P = [X("alt", K, 9, 0, 0, 0, "aluminum", { ex: 0 }), X("sac", in2, 17, 0, 9, 0, "carbon", { ex: 9, label: "Stator" }), X("ust", K, 9, 0, 26, 0, "aluminum", { ex: 18 }), C("gobek", 11, 2, 0, 35, 0, "steel", { ex: 22 }), C("mil", 2.5, 20, 0, 37, 0, "steel", { ex: 32, label: "Mil Ø5" }), C("vida", 1.8, 0.4, 15.5, 35, 15.5, "carbon", { ex: 20, mirror: ["x", "z"] }), B("fis", 14, 5, 6, 0, 2, 23, "plastic", { ex: [0, 0, 6] })];
    return { parts: P, pins: [["A-", [-3.8, 4.6, 26.4]], ["A+", [-1.3, 4.6, 26.4]], ["B+", [1.3, 4.6, 26.4]], ["B-", [3.8, 4.6, 26.4]]], k: 0.95, motion: { part: ["mil"], kind: "spin", pivot: [0, 0, 0], axis: "y" } };
  },
  a4988() {
    const P = [pcb(20.3, 15.2, RED, { h: 1.4, r: 0.4 })], pins = [];
    P.push(B("sogutucu", 9, 1.4, 9, 0, 1.2, 0, "aluminum", { ex: 11 }), B("kanat", 1, 5, 9, -4, 2.6, 0, "aluminum", { ex: 11, ...rowX(5, 2) }), C("trim", 1.4, 1.2, -7.4, 0, 0, "brass", { ex: 7 })); chip(P, "surucu", 5, 5, 0, 0, { ex: 5 });
    [["ENABLE", "MS1", "MS2", "MS3", "RESET", "SLEEP", "STEP", "DIR"], ["VMOT", "GND.1", "2B", "2A", "1A", "1B", "VDD", "GND.2"]].forEach((r, k) => { const z = k ? -6.35 : 6.35; P.push(B("pin" + k, 0.64, 7, 0.64, -3.5 * D, -6, z, "gold", { ex: -5, ...rowX(8) })); r.forEach((s, i) => pins.push([s, [(i - 3.5) * D, 0.8, z]])); });
    return { parts: P, pins, k: 1.5 };
  },
  sd() {
    const P = []; moduleBoard(P, 42, 24, BLUE);
    P.push(B("yuva", 15, 2.2, 14.6, 12, 0, 0, "steel", { ex: 9 }), B("kart", 15, 0.8, 11, 22, 0.8, 0, "carbon", { ex: [12, 9, 0], label: "microSD" })); chip(P, "cip", 8, 4, -3, 0, { ex: 9 });
    const pins = []; P.push(B("pinler", 2.4, 2.4, 6 * D, -18.6, 0, 0, "rubber", { ex: 5 }), B("pinler-u", 0.64, 8, 0.64, -18.6, 0, -2.5 * D, "gold", { ex: 5, ...rowZ(6) }));
    ["GND", "VCC", "MISO", "MOSI", "SCK", "CS"].forEach((s, i) => pins.push([s, [-18.6, 8, (i - 2.5) * D]]));
    return { parts: P, pins, k: 1 };
  },
  rtc() {
    const P = []; moduleBoard(P, 38, 22, BLUE);
    P.push(C("pil", 10, 3.2, -6, 1, 0, "steel", { ex: 13, label: "CR2032" }), C("yuva", 10.8, 1, -6, 0, 0, "carbon", { ex: 6 })); chip(P, "cip", 7.5, 10, 10, 0, { h: 2, ex: 9, label: "DS3231" });
    const pins = []; P.push(B("pinler", 2.4, 2.4, 5 * D, 17, 0, 0, "rubber", { ex: 5 }), B("pinler-u", 0.64, 8, 0.64, 17, 0, -2 * D, "gold", { ex: 5, ...rowZ(5) }));
    ["GND", "5V", "SDA", "SCL", "SQW"].forEach((s, i) => pins.push([s, [17, 8, (i - 2) * D]]));
    return { parts: P, pins, k: 1.05 };
  },
  imu() {
    const P = []; moduleBoard(P, 21, 16, BLUE);
    chip(P, "cip", 4, 4, 0, -1, { ex: 9, label: "MPU6050" }); P.push(B("reg", 3, 1.2, 1.6, -5.6, 0, -2, "carbon", { ex: 7 }), B("smd", 1.4, 0.6, 0.8, 4.6, 0, -4, "aluminum", { ex: 5, ...rowZ(3, 1.8) }), B("led", 1.4, 0.7, 0.8, 7.4, 0, 0, "led", { color: "#5dff86", ex: 5 }));
    const pins = []; head(P, pins, ["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"], -3.5 * D, 6.4);
    return { parts: P, pins, k: 1.5 };
  },
  loadcell() {
    const P = [B("cubuk", 80, 12.7, 12.7, 0, 0, -20, "aluminum", { ex: 0, label: "Yük hücresi" }), C("goz", 5, 12.9, -5, -0.1, -20, "carbon", { axis: "z", ex: 0 }), C("goz2", 5, 12.9, 5, -0.1, -20, "carbon", { axis: "z", ex: 0 }), C("vida", 2, 0.3, -33, 12.7, -20, "carbon", { ex: 0, mirror: ["x"] }), B("pcb", 34, 1.4, 21, 0, 0, 8, "pcb", { color: GREEN, ex: 0 })];
    P.push(B("cip", 10, 1.5, 4, 0, 1.4, 8, "carbon", { ex: 8, label: "HX711" })); const pins = []; head(P, pins, ["VCC", "SCK", "DT", "GND"], -1.5 * D, 16, 1.4);
    return { parts: P, pins, k: 0.85 };
  },
  joystick() {
    const P = []; moduleBoard(P, 34, 26, BLACK);
    P.push(B("taban", 17, 9, 17, 2, 0, 0, "carbon", { ex: 6 }), { id: "kure", shape: "sphere", r: 6.6, pos: [2, 10, 0], material: "rubber", explode: [0, 11, 0] }, C("sap", 2.6, 8, 2, 13, 0, "rubber", { ex: 16 }), L("baslik", [[0, 0], [8.6, 0.6], [9.4, 2.4], [8, 3.6], [5.6, 3.2], [0, 2.6]], 2, 21, 0, "rubber", { ex: 23, label: "Başlık" }), B("pot", 3, 7, 10, -9, 0, 0, "aluminum", { ex: [-6, 5, 0] }));
    const pins = []; P.push(B("pinler", 2.4, 2.4, 5 * D, -15, 0, 0, "rubber", { ex: 5 }), B("pinler-u", 0.64, 8, 0.64, -15, 0, -2 * D, "gold", { ex: 5, ...rowZ(5) }));
    ["GND", "VCC", "HORZ", "VERT", "SEL"].forEach((s, i) => pins.push([s, [-15, 8, (i - 2) * D]]));
    return { parts: P, pins, k: 1.05 };
  },
  tft() {
    const P = [{ ...pcb(50, 74, RED, { holes: [[-22, -34, 1.5], [22, -34, 1.5], [-22, 34, 1.5], [22, 34, 1.5]] }), rot: [90, 0, 0], pos: [0, 44, 0] }];
    P.push(B("panel", 46, 58, 2.6, 0, 16, 1.9, "carbon", { ex: [0, 0, 8] }), B("ekran", 41, 50, 0.3, 0, 21, 3.3, "led", { color: "#3f8fd8", ex: [0, 0, 15], label: "TFT ekran" }));
    const pins = []; feet(P, pins, ["VCC", "GND", "CS", "RST", "D/C", "MOSI", "SCK", "LED", "MISO"], -4 * D, { len: 9 });
    return { parts: P, pins, k: 0.8 };
  },
  matrix() {
    const P = []; moduleBoard(P, 32, 50, GREEN);
    P.push(B("blok", 32, 6, 32, 0, 3, -8, "carbon", { ex: 10 })); for (let r = 0; r < 8; r++) P.push(C("nokta" + r, 1.5, 0.3, -14, 9, -22 + r * 4, "led", { color: "#ff4a3d", ex: 14, seg: 14, ...rowX(8, 4) }));
    chip(P, "cip", 7, 17, 0, 15, { h: 3, ex: 6 }); const pins = []; head(P, pins, ["V+", "GND", "DIN", "CS", "CLK"], -2 * D, 23);
    return { parts: P, pins, k: 0.9 };
  },
  encoder() {
    const P = []; moduleBoard(P, 19, 27, BLACK);
    P.push(B("govde", 12, 6.6, 13, 0, 0, -3, "steel", { ex: 7 }), C("dis", 3.5, 6.4, 0, 6.6, -3, "brass", { ex: 12 }), C("mil", 3, 9, 0, 13, -3, "aluminum", { ex: 18 }), L("topuz", [[0, 0], [7, 0], [7.4, 1], [6.6, 11], [5.6, 12], [0, 12]], 0, 13.5, -3, "rubber", { ex: 27, label: "Topuz" }));
    const pins = []; head(P, pins, ["CLK", "DT", "SW", "VCC", "GND"], -2 * D, 11);
    return { parts: P, pins, k: 1.05, motion: { part: ["topuz", "mil"], kind: "spin", pivot: [0, 0, -3], axis: "y" } };
  },
  gas() {
    const P = []; moduleBoard(P, 34, 20, BLUE);
    P.push(C("govde", 8.6, 9, -5, 1, 0, "steel", { ex: 9 }), L("kafes", [[8.2, 0], [8.2, 4], [6, 6.4], [0, 7]], -5, 10, 0, "steel", { ex: 16, label: "Isıtıcılı sensör" }), { id: "cember", shape: "torus", r: 8.5, tube: 0.5, pos: [-5, 10, 0], material: "copper", explode: [0, 12, 0] }, B("trim", 6.6, 4.6, 6.6, 8, 0, 3.6, "plastic", { color: "#2a62b8", ex: 7 }), B("led", 1.6, 0.8, 0.9, 8, 0, -5, "led", { color: "#ff5a4a", ex: 5 }));
    const pins = []; P.push(B("pinler", 2.4, 2.4, 4 * D, 15, 0, 0, "rubber", { ex: 5 }), B("pinler-u", 0.64, 8, 0.64, 15, 0, -1.5 * D, "gold", { ex: 5, ...rowZ(4) }));
    ["AOUT", "DOUT", "GND", "VCC"].forEach((s, i) => pins.push([s, [15, 8, (i - 1.5) * D]]));
    return { parts: P, pins, k: 1.05 };
  },
  to92() {
    const P = [X("govde", [[-2.4, 1.6], [2.4, 1.6], [2.4, 0], [2, -1.4], [0.9, -2.2], [-0.9, -2.2], [-2, -1.4], [-2.4, 0]], 4.8, 0, 8, 0, "carbon", { ex: 0 }), B("bacak", 0.45, 8, 0.45, -1.27, 0, 0, "steel", { ex: -3, ...rowX(3, 1.27) })];
    return { parts: P, pins: [["GND", [-1.27, 0.4, 0]], ["DQ", [0, 0.4, 0]], ["VCC", [1.27, 0.4, 0]]], k: 2.1 };
  },
  motor(c) {
    const pump = /pompa|pump/i.test(c.label || ""), fan = /fan|pervane|vantil/i.test(c.label || "");
    const P = [C("govde", 10, 25, 0, 2, 0, "steel", { axis: "x", ex: 0, label: "Motor" }), C("arka", 9.4, 2.4, -13.4, 2.6, 0, "carbon", { axis: "x", ex: [-7, 0, 0] }), C("bilezik", 3.2, 2, 13.4, 8.8, 0, "steel", { axis: "x", ex: [5, 0, 0] })];
    P[0].pos = [0, 12, 0]; P[1].pos = [-13.6, 12, 0]; P[2].pos = [13.4, 12, 0];
    if (pump) P.push({ ...C("carter", 12, 8, 0, 0, 0, "plastic", { color: "#2c3338", axis: "x", ex: [12, 0, 0], label: "Pompa gövdesi" }), pos: [18.6, 12, 0] }, { ...C("cikis", 3.2, 12, 0, 0, 0, "plastic", { ex: [12, 8, 0], label: "Çıkış" }), pos: [18.6, 28, 0] }, { ...C("giris", 3.4, 9, 0, 0, 0, "plastic", { axis: "x", ex: [20, 0, 0] }), pos: [26.6, 12, 0] });
    else P.push({ ...C("mil", 1.2, 12, 0, 0, 0, "steel", { axis: "x", ex: [9, 0, 0] }), pos: [19, 12, 0] }, { id: "kanat", shape: "box", size: [1.4, fan ? 17 : 13, 5], pos: [23, 12 + (fan ? 9 : 7), 0], rot: [0, 24, 0], array: { count: fan ? 3 : 2, radial: "x", center: [0, 12, 0] }, material: "plastic", explode: [16, 0, 0], label: "Pervane" }, { ...C("gobek", 2.6, 4, 0, 0, 0, "plastic", { axis: "x", ex: [16, 0, 0] }), pos: [23, 12, 0] });
    P.push(B("uc", 3, 4, 0.6, -15.4, 10, -4, "gold", { ex: [-9, 0, 0], ...rowZ(2, 8) }));
    return { parts: P, pins: [["1", [-17, 12, -4]], ["2", [-17, 12, 4]]], k: 1.05, motion: pump ? null : { part: ["kanat", "gobek", "mil"], kind: "spin", pivot: [0, 12, 0], axis: "x" } };
  },
  display4() {
    const P = [{ ...pcb(42, 24, BLUE, { holes: [[-19, -10, 1.1], [19, -10, 1.1]] }), rot: [90, 0, 0], pos: [0, 18, 0] }, B("blok", 30.4, 14, 7, 0, 11.4, 4.2, "carbon", { ex: [0, 0, 9] })];
    for (let d = 0; d < 4; d++) { const x = -11.1 + d * 7.4; P.push(B("y" + d, 3.2, 0.8, 0.2, x, 13, 7.8, "led", { color: "#ff4a3d", ex: [0, 0, 13], array: { count: 3, step: [0, 4.9, 0] } }), B("d" + d, 0.8, 4, 0.2, x - 1.9, 13.6, 7.8, "led", { color: "#ff4a3d", ex: [0, 0, 13], array: { count: 2, step: [3.8, 0, 0] } }), B("u" + d, 0.8, 4, 0.2, x - 1.9, 18.5, 7.8, "led", { color: "#ff4a3d", ex: [0, 0, 13], array: { count: 2, step: [3.8, 0, 0] } })); }
    const pins = []; feet(P, pins, ["CLK", "DIO", "VCC", "GND"], -1.5 * D, { len: 7 });
    return { parts: P, pins, k: 1.05 };
  },
  breadboard() {
    const P = [B("govde", 83, 8.5, 55, 0, 0, 0, "plastic", { ex: 0 }), B("kanal", 81, 0.2, 2.6, 0, 8.4, 0, "carbon", { ex: 0 })];
    for (const [i, z] of [[0, -11.5], [1, 11.5]]) P.push(B("delik" + i, 1, 0.15, 11, -36.8, 8.5, z, "carbon", { ex: 0, ...rowX(30) }));
    P.push(B("hat-a", 80, 0.15, 0.6, 0, 8.5, -25.4, "red", { ex: 0 }), B("hat-b", 80, 0.15, 0.6, 0, 8.5, 25.4, "plastic", { color: "#2f6fd0", ex: 0 }));
    return { parts: P, pins: [["+", [-38, 8.8, -24]], ["-", [-38, 8.8, 24]]], k: 0.85 };
  },
  battery(c) {
    const n = /9\s*v/i.test(c.label || "") ? 0 : 2;
    if (!n) return { parts: [B("govde", 26.5, 17.5, 46, 0, 0, 0, "carbon", { ex: 0, label: "9V pil" }), C("arti", 3, 2, -6, 10, -24, "steel", { axis: "z", ex: [0, 0, -5] }), { id: "eksi", shape: "prism", r: 4, h: 2, sides: 6, axis: "z", pos: [6, 11, -24], material: "steel", explode: [0, 0, -5] }], pins: [["+", [-6, 11, -25.4]], ["-", [6, 11, -25.4]]], k: 1 };
    const P = [B("yuva", 77, 5, 41, 0, 0, 0, "carbon", { ex: 0 }), { ...C("hucre", 9.2, 65, 0, 0, 0, "plastic", { color: "#3a78c9", axis: "x", ex: 12, label: "18650 Li-ion" }), pos: [0, 11, -10], array: { count: 2, step: [0, 0, 20] } }, { ...C("uc", 2.8, 1.6, 0, 0, 0, "steel", { axis: "x", ex: 12 }), pos: [33.2, 11, -10], array: { count: 2, step: [0, 0, 20] } }];
    return { parts: P, pins: [["+", [38.5, 4, -10]], ["-", [38.5, 4, 10]]], k: 0.9 };
  },
  camera() {
    const P = [{ ...pcb(25, 24, GREEN, { holes: [[-10.5, -9, 1.1], [10.5, -9, 1.1], [-10.5, 4, 1.1], [10.5, 4, 1.1]] }), rot: [90, 0, 0], pos: [0, 16, 0] }, B("modul", 8.6, 8.6, 4.6, 0, 12, 3, "carbon", { ex: [0, 0, 7] }), C("mercek", 3.6, 2.6, 0, 12.7, 6.4, "carbon", { axis: "z", ex: [0, 0, 12], label: "Mercek" }), C("cam", 2.2, 0.3, 0, 16.15, 7.9, "glass", { axis: "z", ex: [0, 0, 16] }), B("serit", 16, 0.3, 26, 0, 3, -14, "plastic", { ex: 0 })];
    return { parts: P, pins: [["CSI", [0, 3.4, -26]]], k: 1.3 };
  },
  l298() {
    const P = []; moduleBoard(P, 43, 43, RED);
    P.push(B("sogutucu", 23, 3, 16, 0, 0, -12, "carbon", { ex: 12 }), B("kanat", 1.2, 24, 16, -10.8, 3, -12, "carbon", { ex: 12, ...rowX(7, 3.6), label: "Soğutucu" }), B("surucu", 20, 17, 4.6, 0, 3, -1.6, "carbon", { ex: 9, label: "L298N" }), B("kl", 10, 10, 8, -17, 0, 0, "plastic", { color: "#2f8f5b", ex: 7, mirror: ["x"] }), B("kl2", 15, 10, 8, -11, 0, 16.4, "plastic", { color: "#2f8f5b", ex: 7 }), C("kon", 4, 8, 9, 0, 4, "aluminum", { ex: 9 }));
    const pins = [["OUT1", [-22, 4, -2.5]], ["OUT2", [-22, 4, 2.5]], ["OUT3", [22, 4, -2.5]], ["OUT4", [22, 4, 2.5]], ["12V", [-16, 4, 20.6]], ["GND", [-11, 4, 20.6]], ["5V", [-6, 4, 20.6]]]; head(P, pins, ["ENA", "IN1", "IN2", "IN3", "IN4", "ENB"], 5, 17.6);
    return { parts: P, pins, k: 0.95 };
  },
  speaker() {
    const P = [L("sasi", [[20, 9], [18.4, 9], [9, 3], [9, 0], [0, 0]], 0, 0, 0, "steel", { ex: 0 }), C("miknatis", 8, 5, 0, -5, 0, "carbon", { ex: -8, label: "Mıknatıs" }), L("kon", [[18, 8.6], [6, 4.4], [0, 4.4]], 0, 0, 0, "carbon", { ex: 7, label: "Koni" }), { id: "toz", shape: "sphere", r: 5, scale: [1, 0.5, 1], pos: [0, 5, 0], material: "rubber", explode: [0, 12, 0] }];
    return { parts: P.map((p) => ({ ...p, pos: [p.pos[0], p.pos[1] + 5, p.pos[2]] })), pins: [["+", [-9, 4, 6]], ["-", [9, 4, 6]]], k: 1 };
  },
  rfid() {
    const P = []; moduleBoard(P, 60, 40, BLUE);
    for (let i = 0; i < 3; i++) P.push({ id: "bobin" + i, shape: "tube", smooth: false, closed: true, r: 0.3, material: "copper", explode: [0, 5, 0], pos: [8, 0.3, 0], path: [[-18 + i * 2, 0, -15 + i * 2], [18 - i * 2, 0, -15 + i * 2], [18 - i * 2, 0, 15 - i * 2], [-18 + i * 2, 0, 15 - i * 2]] });
    chip(P, "cip", 5, 5, -18, 4, { ex: 9, label: "RC522" }); P.push(B("kristal", 5, 2, 3, -18, 0, -6, "steel", { ex: 9 })); const pins = [];
    P.push(B("pinler", 2.4, 2.4, 8 * D, -27.4, 0, 0, "rubber", { ex: 5 }), B("pinler-u", 0.64, 8, 0.64, -27.4, 0, -3.5 * D, "gold", { ex: 5, ...rowZ(8) })); ["SDA", "SCK", "MOSI", "MISO", "IRQ", "GND", "RST", "3.3V"].forEach((s, i) => pins.push([s, [-27.4, 8, (i - 3.5) * D]]));
    return { parts: P, pins, k: 0.85 };
  },
  radio() {
    const P = []; moduleBoard(P, 29, 15.4, BLACK, 0, 0);
    chip(P, "cip", 4, 4, -2, 0, { ex: 9 }); P.push(B("kristal", 4.6, 1.4, 2, -2, 0, 5, "steel", { ex: 7 }), { id: "anten", shape: "tube", smooth: false, r: 0.3, material: "gold", explode: [0, 4, 0], pos: [6, 0.3, 0], path: [[0, 0, -6], [6, 0, -6], [6, 0, -3.6], [0, 0, -3.6], [0, 0, -1.2], [6, 0, -1.2], [6, 0, 1.2], [0, 0, 1.2], [0, 0, 3.6], [6, 0, 3.6], [6, 0, 6]] });
    const pins = []; P.push(B("pin-a", 0.64, 8, 0.64, -12.6, 0, -1.5 * D, "gold", { ex: 6, ...rowZ(4) }), B("pin-b", 0.64, 8, 0.64, -10, 0, -1.5 * D, "gold", { ex: 6, ...rowZ(4) })); ["GND", "CE", "SCK", "MISO"].forEach((s, i) => pins.push([s, [-12.6, 8, (i - 1.5) * D]])); ["VCC", "CSN", "MOSI", "IRQ"].forEach((s, i) => pins.push([s, [-10, 8, (i - 1.5) * D]]));
    return { parts: P, pins, k: 1.3 };
  },
  gps() {
    const P = []; moduleBoard(P, 27, 35, BLUE);
    P.push(B("anten", 25, 7, 25, 0, 0, -4, "plastic", { color: "#b99b6a", ex: 10, label: "Seramik anten" }), C("nokta", 1, 0.3, 2, 7, -4, "steel", { ex: 10 })); const pins = []; head(P, pins, ["VCC", "RX", "TX", "GND"], -1.5 * D, 14.6);
    return { parts: P, pins, k: 1 };
  },
  diode() {
    const P = [C("govde", 1.35, 5.2, 0, 3, 0, "carbon", { axis: "x", ex: 0 }), C("cizgi", 1.42, 0.8, 1.7, 3, 0, "steel", { axis: "x", ex: 0 })];
    P.forEach((p) => { p.pos[1] = 3; }); P.push({ id: "tel", shape: "tube", smooth: false, r: 0.35, material: "steel", explode: [0, 0, 0], path: [[-7, 0, 0], [-7, 3, 0], [7, 3, 0], [7, 0, 0]] });
    return { parts: P, pins: [["A", [-7, 0.3, 0]], ["C", [7, 0.3, 0]]], k: 1.9 };
  },
  capacitor(c) {
    const big = parseFloat(String(c.attrs?.value ?? c.value ?? "").replace(",", ".")) >= 47, r = big ? 4 : 2.4, h = big ? 12 : 4;
    const P = big ? [L("govde", [[0, 0], [r, 0], [r, 1.2], [r * 0.93, 1.7], [r, 2.2], [r, h], [r * 0.9, h + 0.4], [0, h + 0.4]], 0, 3, 0, "plastic", { color: "#23456e", ex: 0 }), B("serit", 0.4, h - 2.6, 3, -r + 0.1, 5.4, 0, "plastic", { color: "#d9e2ea", ex: 0 }), C("tepe", r * 0.82, 0.2, 0, h + 3.4, 0, "aluminum", { ex: 5 })]
      : [B("govde", 5, h, 2.4, 0, 3, 0, "plastic", { color: "#c98a35", ex: 0 })];
    P.push(B("bacak", 0.5, 3.4, 0.5, 1.7, 0, 0, "steel", { ex: -3, mirror: ["x"] }));
    return { parts: P, pins: [["+", [1.7, 0.4, 0]], ["-", [-1.7, 0.4, 0]]], k: 1.6 };
  },
  mosfet() {
    const P = []; moduleBoard(P, 34, 17, BLUE, 0, 0);
    P.push(B("klemens-a", 7.6, 10, 10.2, -12.6, 0, 0, "plastic", { color: "#2f8f5b", ex: 9, label: "Güç girişi" }), B("klemens-b", 7.6, 10, 10.2, 12.6, 0, 0, "plastic", { color: "#2f8f5b", ex: 9, label: "Yük çıkışı" }), C("vida", 1.8, 0.4, -12.6, 10, -2.54, "steel", { ex: 13, mirror: ["x", "z"] }));
    P.push(B("mosfet-a", 6.4, 2.2, 6, -3, 0, -3.6, "carbon", { ex: 11, label: "MOSFET" }), B("mosfet-b", 6.4, 2.2, 6, 4.4, 0, -3.6, "carbon", { ex: 11 }), B("led", 1.4, 0.7, 0.8, 5.6, 0, 5, "led", { color: "#ff5a4a", ex: 6 }));
    const pins = [["VIN+", [-16, 4, -2.54]], ["VIN-", [-16, 4, 2.54]], ["OUT+", [16, 4, -2.54]], ["OUT-", [16, 4, 2.54]]]; head(P, pins, ["PWM", "GND"], -D / 2, 6.6);
    return { parts: P, pins, k: 1.05 };
  },
  mist() {
    const P = []; moduleBoard(P, 30, 18, GREEN);
    P.push(B("bobin", 8, 5, 8, -5, 0, 0, "carbon", { ex: 10, label: "Bobin" })); chip(P, "cip", 5, 4, 6, -2, { ex: 8 });
    P.push(C("disk", 10, 0.8, 34, 0.4, 0, "brass", { ex: 6, label: "Ultrasonik disk 20 mm" }), C("disk-o", 4.6, 1, 34, 0.4, 0, "steel", { ex: 9 }), { id: "kenar", shape: "torus", r: 10, tube: 0.9, pos: [34, 0.8, 0], material: "rubber", explode: [0, 3, 0] });
    for (const [i, z] of [[0, -2], [1, 2]]) P.push({ id: "kablo" + i, shape: "tube", r: 0.6, material: "plastic", color: i ? "#20262b" : "#c8372d", explode: [0, 0, 0], path: [[14, 0.8, z], [19, 3, z * 1.4], [25, 1, z]] });
    const pins = []; head(P, pins, ["+", "-"], -D / 2, 7);
    return { parts: P, pins, k: 0.95 };
  },
  fan() {
    const s = 15, K = [[-s, -s + 2], [-s + 2, -s], [s - 2, -s], [s, -s + 2], [s, s - 2], [s - 2, s], [-s + 2, s], [-s, s - 2]];
    const P = [{ ...X("cerceve", K, 10, 0, 0, 0, "plastic", { color: "#23282d", ex: 0, label: "Fan 30×30", holes: [{ circle: [0, 0, 13.6] }, ...[[-12, -12], [12, -12], [-12, 12], [12, 12]].map(([a, b]) => ({ circle: [a, b, 1.6] }))] }) }];
    P.push(C("gobek", 6, 8, 0, 1, 0, "plastic", { color: "#454c54", ex: 9 }), { ...B("kanat", 7.4, 5.6, 1.1, 9.4, 2.2, 0, "plastic", { color: "#5b646d", ex: 9 }), rot: [30, 0, 0], array: { count: 7, radial: "y" } }, B("kol", 13, 1.2, 1.8, 0, 0, 0, "plastic", { color: "#23282d", ex: -4, array: { count: 3, radial: "y" } }));
    for (const [i, z] of [[0, -1.3], [1, 1.3]]) P.push({ id: "kablo" + i, shape: "tube", r: 0.6, material: "plastic", color: i ? "#20262b" : "#c8372d", explode: [0, 0, 0], path: [[-14, 1, z], [-19, 1.6, z], [-24, 1, z * 1.2]] });
    return { parts: P, pins: [["+", [-24, 1, -1.6]], ["-", [-24, 1, 1.6]]], k: 1, motion: { part: ["kanat", "gobek"], kind: "spin", pivot: [0, 0, 0], axis: "y" } };
  },
  vib() {
    const P = []; moduleBoard(P, 23, 21, BLUE);
    P.push(C("motor", 5, 2.8, 0, 0, -1, "steel", { ex: 9, label: "Titreşim motoru" }), C("kapak", 3.2, 0.3, 0, 2.8, -1, "brass", { ex: 13 }), B("tr", 2.8, 1.1, 1.4, 7, 0, 4, "carbon", { ex: 6 }));
    const pins = []; head(P, pins, ["GND", "VCC", "IN"], -D, 8.6);
    return { parts: P, pins, k: 1.4 };
  },
  amp() {
    const P = []; moduleBoard(P, 19, 18, PURPLE, 0, 0);
    chip(P, "cip", 3.2, 3.2, 0, -1, { ex: 9, label: "MAX98357A" }); P.push(B("smd", 1.4, 0.7, 0.8, -5, 0, -2, "aluminum", { ex: 6, ...rowZ(3, 1.8) }), B("klemens", 7, 8.4, 6.4, 0, 0, -5.6, "plastic", { color: "#2a62b8", ex: 8, label: "Hoparlör" }));
    const pins = [["OUT+", [-1.8, 4, -9]], ["OUT-", [1.8, 4, -9]]]; head(P, pins, ["LRC", "BCLK", "DIN", "GAIN", "SD", "GND", "VIN"], -3 * D, 7);
    return { parts: P, pins, k: 1.45 };
  },
  powerbank(c) {
    const v12 = /12/.test(c.type || c.label || "");
    const P = v12 ? [B("govde", 62, 30, 38, 0, 0, 0, "carbon", { ex: 0, label: "12V adaptör" }), C("fis", 2.6, 10, 0, 0, 0, "steel", { axis: "x", ex: [6, 0, 0] })] : [{ ...B("govde", 92, 14, 58, 0, 0, 0, "aluminum", { color: "#5a636d", ex: 0, label: "5V powerbank" }), radius: 5 }, B("usb", 1, 5, 13, 46, 4.6, -8, "carbon", { ex: [6, 0, 0] })];
    if (v12) P[1].pos = [36, 15, 0]; else P.push(...[0, 1, 2, 3].map((i) => C("led" + i, 0.9, 0.3, 30, 14, 12 + i * 4, "led", { color: "#7fe0ff", ex: 3 })));
    return { parts: P, pins: [[v12 ? "12V" : "5V", [v12 ? 41 : 47, v12 ? 15 : 7, -11]], ["GND", [v12 ? 41 : 47, v12 ? 15 : 7, -5]]], k: 0.72 };
  },
  buck() {
    const P = []; moduleBoard(P, 43, 21, BLUE);
    P.push(B("bobin", 12, 7, 12, 3, 0, 0, "carbon", { ex: 10, label: "Bobin" }), C("kon1", 4, 9, -13, 0, 3, "aluminum", { ex: 12 }), C("kon2", 4, 9, 15.4, 0, 3, "aluminum", { ex: 12 }), B("cip", 10, 4.4, 9, -7, 0, -4, "carbon", { ex: 9, label: "LM2596" }), B("trim", 9.5, 9, 4.4, 5, 0, -8, "plastic", { color: "#2a62b8", ex: 8 }));
    return { parts: P, pins: [["IN+", [-20, 0.6, -8]], ["IN-", [-20, 0.6, 8]], ["OUT+", [20, 0.6, -8]], ["OUT-", [20, 0.6, 8]]], k: 0.95 };
  },
  reed() {   // iki plastik blok: kablolu anahtar ve karşısındaki mıknatıs
    const W = { color: "#e9edf0" }, P = [{ ...B("anahtar", 28, 8, 13, 0, 0, 0, "plastic", { ...W, ex: 0, label: "Anahtar" }), radius: 1.2 }, { ...B("miknatis", 28, 8, 13, 0, 0, 20, "plastic", { ...W, ex: [0, 0, 10], label: "Mıknatıs" }), radius: 1.2 }];
    P.push(C("vida", 1.7, 0.4, -10, 7.9, 0, "steel", { ex: 5, mirror: ["x"] }), C("vida2", 1.7, 0.4, -10, 7.9, 20, "steel", { ex: [0, 5, 10], mirror: ["x"] }));
    [-1.6, 1.6].forEach((z, i) => P.push({ id: "kablo" + i, shape: "tube", r: 0.7, material: "plastic", color: "#f3f4f4", explode: [0, 0, 0], path: [[-13.6, 3, z], [-19, 3, z * 1.3], [-26, 1, z * 1.6]] }));
    return { parts: P, pins: [["1", [-26, 1, -2.6]], ["2", [-26, 1, 2.6]]], k: 1.05 };
  },
  water() {
    const P = [X("sonda", [[-10, -31], [10, -31], [10, 31], [-10, 31]], 1.5, 0, 0, 0, "pcb", { color: RED, ex: 0, label: "Sonda" }), { ...B("iz", 0.9, 0.2, 38, -7.2, 1.5, 9, "gold", { ex: 3 }), ...rowX(9, 1.8) }];
    chip(P, "cip", 3, 3, 0, -17, { y: 1.5, ex: 7 });
    const pins = []; head(P, pins, ["S", "+", "-"], -D, -27);
    return { parts: P, pins, k: 0.9 };
  },
  lock() {
    const P = [B("govde", 27, 28, 16, 0, 0, 0, "steel", { ex: 0, label: "Solenoid kilit" }), B("dil", 10, 10, 8, 18, 9, 0, "aluminum", { ex: [9, 0, 0], label: "Dil" }), B("flans", 2, 28, 34, 13.4, 0, 0, "steel", { ex: [3, 0, 0] })];
    return { parts: P, pins: [["+", [-14, 6, -4]], ["-", [-14, 6, 4]]], k: 0.95 };
  },
  uln() {
    const P = []; moduleBoard(P, 32, 35, GREEN);
    P.push(B("cip", 19, 4, 7, 0, 0, -3, "carbon", { ex: 9, label: "ULN2003" }), B("fis", 14, 7, 6, 0, 0, -13, "plastic", { ex: 8 }), B("led", 1.4, 0.7, 0.8, -7, 0, 6, "led", { color: "#ff5a4a", ex: 6, ...rowX(4, 4.6) }));
    const pins = []; head(P, pins, ["IN1", "IN2", "IN3", "IN4", "GND", "VCC"], -2.5 * D, 13);
    return { parts: P, pins, k: 1 };
  },
  power() { return COMP.powerbank({}); },
  generic(c, names) {
    const n = Math.max(3, Math.min(10, names?.length || 4)), w = Math.max(24, n * D + 6), P = []; moduleBoard(P, w, 20, BLUE);
    chip(P, "cip", 7, 7, 0, -2.5, { ex: 10, label: String(c.label || "").slice(0, 24) || undefined }); P.push(B("smd", 1.6, 0.7, 0.9, w / 2 - 5, 0, -5, "aluminum", { ex: 6, ...rowZ(3, 2) }), B("reg", 3, 1.3, 1.8, -w / 2 + 5, 0, -3, "carbon", { ex: 7 }));
    const pins = []; head(P, pins, Array.from({ length: n }, (_, i) => names?.[i] || "P" + (i + 1)), (-(n - 1) * D) / 2, 7.6);
    return { parts: P, pins, k: 1.15 };
  },
};

const TYPES = { led: "led", resistor: "resistor", pushbutton: "button", "pushbutton-6mm": "button", servo: "servo", "hc-sr04": "hcsr04", dht22: "dht", dht11: "dht", lcd1602: "lcd", lcd2004: "lcd", ssd1306: "oled", buzzer: "buzzer", potentiometer: "pot", "slide-potentiometer": "pot",
  "relay-module": "relay", neopixel: "neopixel", "led-ring": "ring", "photoresistor-sensor": "ldr", "pir-motion-sensor": "pir", "ir-receiver": "ir", "membrane-keypad": "keypad", "7segment": "seg7", "rgb-led": "rgbled", "slide-switch": "slide", "stepper-motor": "stepper",
  a4988: "a4988", "microsd-card": "sd", ds1307: "rtc", mpu6050: "imu", hx711: "loadcell", "analog-joystick": "joystick", ili9341: "tft", "max7219-matrix": "matrix", "ky-040": "encoder", "gas-sensor": "gas", "ntc-temperature-sensor": "to92", ds18b20: "to92", "dc-motor": "motor",
  "tm1637-7segment": "display4", diode: "diode", capacitor: "capacitor", "mosfet-module": "mosfet", "mist-module": "mist", "fan-5v": "fan", "pump-5v": "motor", "vibration-module": "vib", "i2s-amp": "amp", speaker: "speaker",
  "power-5v": "powerbank", "power-12v": "powerbank", "battery-9v": "battery", "battery-2s": "battery", "battery-4aa": "battery", "buck-5v": "buck", "solenoid-lock": "lock", ds3231: "rtc", "reed-switch": "reed", "water-sensor": "water", uln2003: "uln", l298n: "l298", "soil-moisture": "soil", bme280: "imu", "rfid-rc522": "rfid",
  nrf24l01: "radio", "bluetooth-hc05": "radio", "gps-neo6m": "gps", "line-sensor": "ldr", "sound-sensor": "ldr", "flame-sensor": "ldr", breadboard: "breadboard", "breadboard-half": "breadboard", "breadboard-mini": "breadboard" };
// etiketten/tipten tahmin: önce daha özel olanlar
const GUESS = [[/toprak|soil|nem sens/i, "soil"], [/su seviye|su kaça|yağmur sens|water|rain/i, "water"], [/manyetik|reed|kapı sens/i, "reed"], [/l298|l293|motor sür|motor driver/i, "l298"], [/a4988|drv8825|tmc22/i, "a4988"], [/step|nema/i, "stepper"], [/servo|sg90|mg99/i, "servo"], [/pompa|pump|fan|pervane|dc motor|\bmotor/i, "motor"], [/röle|relay/i, "relay"],
  [/hc-?sr|ultrason/i, "hcsr04"], [/dht|sht|am23|sıcaklık.*nem/i, "dht"], [/ds18|lm35|ntc|sıcaklık/i, "to92"], [/bme|bmp|basınç/i, "imu"], [/oled|ssd13/i, "oled"], [/tft|ili9|st77|ekran/i, "tft"], [/lcd/i, "lcd"], [/matris|matrix|max72/i, "matrix"], [/tm16|7.?seg|gösterge/i, "display4"],
  [/neopixel|ws28|şerit|strip/i, "ring"], [/pil|batarya|battery|lipo|18650|güç kayn|adaptör/i, "battery"], [/pir|hareket/i, "pir"], [/kamera|camera|ov\d/i, "camera"], [/mq-?\d|gaz|duman|gas/i, "gas"], [/mpu|imu|jiro|gyro|ivme|accel/i, "imu"], [/rfid|rc522|nfc/i, "rfid"], [/nrf|lora|rf\b|bluetooth|hc-?0[56]/i, "radio"],
  [/gps|neo-?6/i, "gps"], [/hoparl|speaker/i, "speaker"], [/buzzer|zil/i, "buzzer"], [/ldr|ışık/i, "ldr"], [/joystick/i, "joystick"], [/enkoder|encoder|ky-?040/i, "encoder"], [/tuş takım|keypad/i, "keypad"], [/buton|button|düğme/i, "button"], [/anahtar|switch/i, "slide"], [/potans|\bpot\b/i, "pot"],
  [/ağırlık|yük hüc|hx711|load/i, "loadcell"], [/sd kart|microsd/i, "sd"], [/rtc|ds1307|ds3231|saat/i, "rtc"], [/ir al|kızılöt/i, "ir"], [/direnç|resist/i, "resistor"], [/\bled\b/i, "led"], [/breadboard/i, "breadboard"]];

/** Bileşenin hangi çizimle gösterileceği. */
export function compKind(c) {
  const t = String(c?.type || "").toLowerCase().replace(/^(wokwi|board)-/, ""), lab = String(c?.label || "");
  // etiketi başka bir parçayı anlatıyorsa (ör. potansiyometreyle simüle edilen toprak sensörü) etiket kazanır
  if (lab && ["potentiometer", "led", "dc-motor", ""].includes(t)) { const g = GUESS.find(([rx]) => rx.test(lab)); if (g) return g[1]; }
  if (TYPES[t]) return TYPES[t];
  if (Object.hasOwn(COMP, t)) return t;
  return GUESS.find(([rx]) => rx.test(t + " " + lab))?.[1] || "generic";
}
/** Bileşenin 3D tarifi: { kind, name, spec, pins, k, motion }. names: projede kullanılan bacak adları (genel modülde). */
export function compModel(c, names = []) {
  const kind = compKind(c), m = COMP[kind](c || {}, names);
  return { kind, name: c?.label || kind, spec: { name: c?.label || kind, parts: m.parts }, pins: m.pins, k: m.k || 1, motion: m.motion || null };
}
/** Bileşen bacağı: ad tutmazsa boştaki sıradaki bacak (kablo yine doğru parçaya gider). */
export function compPin(model, name, used = new Set()) {
  const s = String(name || "").toUpperCase().replace(/\s+/g, ""), P = model.pins;
  const al = { "V+": ["VCC", "VDD", "5V", "+", "1"], VCC: ["V+", "VDD", "5V", "3.3V", "+", "12V"], VDD: ["VCC", "V+"], VIN: ["VCC", "V+"], "3V3": ["VCC", "3.3V"], "5V": ["VCC", "V+"], GND: ["VSS", "V-", "-", "C", "COM"], SIG: ["OUT", "PWM", "AO", "AOUT", "DO"], OUT: ["SIG", "DO", "DOUT", "DAT"], DATA: ["SDA", "DAT", "DQ", "OUT", "DIN"],
    SDA: ["DATA", "DQ"], PWM: ["SIG", "SIGNAL"], IN: ["SIG", "IN1"], S: ["SIG", "OUT"], AO: ["AOUT", "SIG"], DO: ["DOUT", "OUT"], A: ["1", "+"], C: ["2", "-", "GND"], K: ["C"], "+": ["1", "VCC", "A"], "-": ["2", "GND", "C"], BTN: ["1.L"], CLK: ["SCK"], SCK: ["CLK"], DIN: ["MOSI", "DATA"] }[s] || [];
  for (const q of [s, ...al]) { const h = P.find(([n]) => n === q || ROOT(n) === q); if (h) return { name: h[0], p: h[1] }; }
  const free = P.find(([n]) => !used.has(n)) || P[0];
  return free ? { name: free[0], p: free[1] } : { name: s, p: [0, 1, 0] };
}
export const BOARD_KEYS = Object.keys(BOARD);
export const COMP_KINDS = Object.keys(COMP);
