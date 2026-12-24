// Kimya çekirdeği (arayüzden bağımsız, Node'da test edilir; Python eşi: jarvis/tools/science.py):
// periyodik tablo, formül ayrıştırma, molar kütle, tepkime denkleştirme (tam sayı, kesin),
// SDF/MOL (V2000) okuma, yerleşik küçük molekül kütüphanesi ve PubChem'den 3D molekül alma.

export const SYMBOLS = ("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr "
  + "Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os "
  + "Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc "
  + "Lv Ts Og").split(" ");
// Standart atom ağırlıkları (IUPAC, kısaltılmış); kararsız elementlerde en kararlı izotopun kütle numarası
export const MASSES = [1.008, 4.0026, 6.94, 9.0122, 10.81, 12.011, 14.007, 15.999, 18.998, 20.180, 22.990, 24.305, 26.982,
  28.085, 30.974, 32.06, 35.45, 39.948, 39.098, 40.078, 44.956, 47.867, 50.942, 51.996, 54.938, 55.845, 58.933, 58.693,
  63.546, 65.38, 69.723, 72.630, 74.922, 78.971, 79.904, 83.798, 85.468, 87.62, 88.906, 91.224, 92.906, 95.95, 98, 101.07,
  102.91, 106.42, 107.87, 112.41, 114.82, 118.71, 121.76, 127.60, 126.90, 131.29, 132.91, 137.33, 138.91, 140.12, 140.91,
  144.24, 145, 150.36, 151.96, 157.25, 158.93, 162.50, 164.93, 167.26, 168.93, 173.05, 174.97, 178.49, 180.95, 183.84,
  186.21, 190.23, 192.22, 195.08, 196.97, 200.59, 204.38, 207.2, 208.98, 209, 210, 222, 223, 226, 227, 232.04, 231.04,
  238.03, 237, 244, 243, 247, 247, 251, 252, 257, 258, 259, 266, 267, 268, 269, 270, 277, 278, 281, 282, 285, 286, 289,
  290, 293, 294, 294];
export const NAMES_TR = {
  H: "Hidrojen", He: "Helyum", Li: "Lityum", Be: "Berilyum", B: "Bor", C: "Karbon", N: "Azot", O: "Oksijen", F: "Flor",
  Ne: "Neon", Na: "Sodyum", Mg: "Magnezyum", Al: "Alüminyum", Si: "Silisyum", P: "Fosfor", S: "Kükürt", Cl: "Klor",
  Ar: "Argon", K: "Potasyum", Ca: "Kalsiyum", Ti: "Titanyum", Cr: "Krom", Mn: "Mangan", Fe: "Demir", Co: "Kobalt",
  Ni: "Nikel", Cu: "Bakır", Zn: "Çinko", As: "Arsenik", Se: "Selenyum", Br: "Brom", Ag: "Gümüş", Sn: "Kalay", I: "İyot",
  Xe: "Ksenon", Ba: "Baryum", W: "Tungsten", Pt: "Platin", Au: "Altın", Hg: "Cıva", Pb: "Kurşun", U: "Uranyum", Ra: "Radyum",
};
// CPK/Jmol renkleri ve kovalent yarıçaplar (Å)
const COLOR = { H: "#ffffff", C: "#909090", N: "#3050f8", O: "#ff0d0d", F: "#90e050", Cl: "#1ff01f", Br: "#a62929", I: "#940094",
  S: "#ffff30", P: "#ff8000", Na: "#ab5cf2", K: "#8f40d4", Li: "#cc80ff", Mg: "#8aff00", Ca: "#3dff00", Fe: "#e06633",
  Cu: "#c88033", Zn: "#7d80b0", Si: "#f0c8a0", B: "#ffb5b5", Al: "#bfa6a6", Au: "#ffd123", Ag: "#c0c0c0", He: "#d9ffff",
  Ne: "#b3e3f5", Ar: "#80d1e3", Ti: "#bfc2c7", Ni: "#50d050", Co: "#f090a0", Mn: "#9c7ac7", Cr: "#8a99c7", Pt: "#d0d0e0", Hg: "#b8b8d0", Pb: "#575961", Se: "#ffa100", As: "#bd80e3" };
const RCOV = { H: 0.31, He: 0.28, Li: 1.28, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11,
  P: 1.07, S: 1.05, Cl: 1.02, K: 2.03, Ca: 1.76, Fe: 1.32, Cu: 1.32, Zn: 1.22, Br: 1.20, I: 1.39, Ag: 1.45, Au: 1.36, Pt: 1.36 };
const RVDW = { H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8, Cl: 1.75, Br: 1.85, I: 1.98, Na: 2.27, K: 2.75 };
const INDEX = Object.fromEntries(SYMBOLS.map((s, i) => [s, i]));

export const element = (sym) => {
  const i = INDEX[sym];
  if (i === undefined) return null;
  return { symbol: sym, number: i + 1, mass: MASSES[i], name: NAMES_TR[sym] || sym, color: COLOR[sym] || "#ff1493", rcov: RCOV[sym] || 1.2, rvdw: RVDW[sym] || 1.9 };
};

// ------------------------------------------------------------ formül
/** "Ca(OH)2", "CuSO4·5H2O", "[Fe(CN)6]3-" → { Ca: 1, O: 2, H: 2 }. Bilinmeyen element → Error. */
export function parseFormula(text) {
  let s = String(text || "").trim().replace(/\s+/g, "").replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));
  s = s.replace(/\^?\d*[+-]$/, "").replace(/\((aq|s|l|g)\)$/i, "");   // yük ve hâl işareti
  if (!s) throw new Error("Formül boş.");
  const total = {};
  for (const part of s.split(/[·•*.]/)) {
    if (!part) continue;
    const m = /^(\d+)(.*)$/.exec(part);
    const mult = m ? +m[1] : 1, body = m ? m[2] : part;
    const stack = [{}];
    let i = 0;
    const num = () => { const r = /^\d+/.exec(body.slice(i)); if (!r) return 1; i += r[0].length; return +r[0]; };
    while (i < body.length) {
      const ch = body[i];
      if ("([{".includes(ch)) { stack.push({}); i++; continue; }
      if (")]}".includes(ch)) {
        i++; const n = num(), top = stack.pop();
        if (!stack.length) throw new Error(`Formülde fazladan kapanan parantez: ${text}`);
        for (const [k, v] of Object.entries(top)) stack.at(-1)[k] = (stack.at(-1)[k] || 0) + v * n;
        continue;
      }
      const e = /^[A-Z][a-z]?/.exec(body.slice(i));
      if (!e) throw new Error(`Formül okunamadı ("${body.slice(i, i + 4)}"): ${text}`);
      let sym = e[0];
      if (INDEX[sym] === undefined && sym.length === 2 && INDEX[sym[0]] !== undefined) sym = sym[0];   // ör. "Co" değil "C"+"o"? → tek harf
      if (INDEX[sym] === undefined) throw new Error(`Bilinmeyen element: ${sym}`);
      i += sym.length;
      const n = num();
      stack.at(-1)[sym] = (stack.at(-1)[sym] || 0) + n;
    }
    if (stack.length !== 1) throw new Error(`Kapanmamış parantez: ${text}`);
    for (const [k, v] of Object.entries(stack[0])) total[k] = (total[k] || 0) + v * mult;
  }
  if (!Object.keys(total).length) throw new Error("Formülde element yok.");
  return total;
}

/** Hill sırası: C, H, sonra alfabetik (karbon yoksa hepsi alfabetik). */
export function formulaString(counts, { sub = false } = {}) {
  const keys = Object.keys(counts).filter((k) => counts[k] > 0);
  const order = keys.includes("C") ? ["C", ...(keys.includes("H") ? ["H"] : []), ...keys.filter((k) => k !== "C" && k !== "H").sort()] : keys.sort();
  const digits = (n) => (n === 1 ? "" : sub ? String(n).replace(/\d/g, (d) => String.fromCharCode(0x2080 + +d)) : String(n));
  return order.map((k) => k + digits(counts[k])).join("");
}

export function molarMass(f) {
  const counts = typeof f === "string" ? parseFormula(f) : f;
  return Object.entries(counts).reduce((s, [k, n]) => s + MASSES[INDEX[k]] * n, 0);
}

/** Kütlece yüzde bileşim. */
export function composition(f) {
  const counts = typeof f === "string" ? parseFormula(f) : f, M = molarMass(counts);
  return Object.entries(counts).map(([k, n]) => ({ symbol: k, name: NAMES_TR[k] || k, count: n, mass: MASSES[INDEX[k]] * n, percent: (MASSES[INDEX[k]] * n / M) * 100 }));
}

// ----------------------------------------------------- denkleştirme
const babs = (a) => (a < 0n ? -a : a);
const bgcd = (a, b) => { a = babs(a); b = babs(b); while (b) [a, b] = [b, a % b]; return a; };
const blcm = (a, b) => (a / bgcd(a, b)) * b;

/** "H2 + O2 -> H2O" → { coeffs: [2,1,2], text: "2H₂ + O₂ → 2H₂O", reactants, products }. Kesin (BigInt). */
export function balance(equation) {
  const sides = String(equation || "").split(/\s*(?:<=>|<->|⇌|→|->|=>|=)\s*/);
  if (sides.length !== 2) throw new Error('Tepkime "girenler -> ürünler" biçiminde olmalı (ör. "H2 + O2 -> H2O").');
  const split = (side) => side.split(/\s+\+\s+|\s*\+\s*(?=[A-Z(\[\d])/).map((x) => x.trim().replace(/^\d+\s*(?=[A-Z(\[])/, "")).filter(Boolean);
  const reactants = split(sides[0]), products = split(sides[1]);
  if (!reactants.length || !products.length) throw new Error("Tepkimenin iki tarafında da en az bir madde olmalı.");
  const species = [...reactants, ...products], counts = species.map(parseFormula);
  const elems = [...new Set(counts.flatMap((c) => Object.keys(c)))];
  for (const e of elems) {
    const l = reactants.some((_, j) => counts[j][e]), r = products.some((_, j) => counts[reactants.length + j][e]);
    if (!l || !r) throw new Error(`${e} yalnızca bir tarafta var; tepkime denkleşemez.`);
  }
  const n = species.length;
  // matris: satır = element, sütun = madde (ürünler eksi)
  const M = elems.map((e) => species.map((_, j) => BigInt((counts[j][e] || 0) * (j < reactants.length ? 1 : -1))));
  // kesirsiz Gauss–Jordan
  const piv = [];
  let r = 0;
  for (let c = 0; c < n && r < M.length; c++) {
    let p = r; while (p < M.length && M[p][c] === 0n) p++;
    if (p === M.length) continue;
    [M[r], M[p]] = [M[p], M[r]];
    for (let i = 0; i < M.length; i++) {
      if (i === r || M[i][c] === 0n) continue;
      const a = M[r][c], b = M[i][c];
      M[i] = M[i].map((v, k) => v * a - M[r][k] * b);
      const g = M[i].reduce((x, y) => bgcd(x, y), 0n) || 1n;
      M[i] = M[i].map((v) => v / g);
    }
    piv.push(c); r++;
  }
  const free = [...Array(n).keys()].filter((c) => !piv.includes(c));
  if (free.length !== 1) throw new Error(free.length ? "Tepkimenin tek bir denkleşmiş hâli yok (birden çok bağımsız tepkime olabilir)." : "Tepkime denkleşemez.");
  const f = free[0];
  // x_f = L (ortak payda), x_pivot = -M[r][f] * L / M[r][pivot]
  let L = 1n;
  piv.forEach((c, i) => { L = blcm(L, babs(M[i][c])); });
  const x = Array(n).fill(0n);
  x[f] = L;
  piv.forEach((c, i) => { x[c] = (-M[i][f] * L) / M[i][c]; });
  let g = x.reduce((a, b) => bgcd(a, b), 0n);
  if (x[0] < 0n) g = -g;
  const coeffs = x.map((v) => v / g);
  if (coeffs.some((v) => v <= 0n)) throw new Error("Bu maddelerle pozitif katsayılı bir denkleşme bulunamadı; formülleri kontrol edin.");
  const nums = coeffs.map(Number);
  const term = (k, s) => (k === 1 ? "" : k) + formulaSub(s);
  const text = reactants.map((s, i) => term(nums[i], s)).join(" + ") + " → " + products.map((s, i) => term(nums[reactants.length + i], s)).join(" + ");
  return { coeffs: nums, reactants, products, text, plain: text.replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080)).replace("→", "->") };
}
/** Yazılan formüldeki sayıları alt simge yapar (katsayı ve hidrat çarpanı hariç). */
export const formulaSub = (s) => String(s).replace(/([A-Za-z)\]])(\d+)/g, (_, a, d) => a + d.replace(/\d/g, (x) => String.fromCharCode(0x2080 + +x)));

// --------------------------------------------------------------- SDF
/** MOL/SDF (V2000) → { title, atoms: [{el, x, y, z}], bonds: [{a, b, order}], is3d } */
export function parseSDF(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const ci = lines.findIndex((l) => /V2000/.test(l));
  if (ci < 0) throw new Error("SDF okunamadı (V2000 sayım satırı yok).");
  const na = parseInt(lines[ci].slice(0, 3), 10), nb = parseInt(lines[ci].slice(3, 6), 10);
  if (!(na > 0)) throw new Error("SDF'de atom yok.");
  const atoms = [], bonds = [];
  for (let i = 0; i < na; i++) {
    const l = lines[ci + 1 + i] || "";
    const x = parseFloat(l.slice(0, 10)), y = parseFloat(l.slice(10, 20)), z = parseFloat(l.slice(20, 30));
    let el = l.slice(31, 34).trim();
    if (!el) el = l.trim().split(/\s+/)[3];
    atoms.push({ el: el.length === 2 ? el[0].toUpperCase() + el[1].toLowerCase() : el.toUpperCase(), x, y, z });
  }
  for (let i = 0; i < nb; i++) {
    const l = lines[ci + 1 + na + i] || "";
    const a = parseInt(l.slice(0, 3), 10) - 1, b = parseInt(l.slice(3, 6), 10) - 1, order = parseInt(l.slice(6, 9), 10) || 1;
    if (a >= 0 && b >= 0 && a < na && b < na) bonds.push({ a, b, order: order === 4 ? 1.5 : order });
  }
  return { title: (lines[0] || "").trim(), atoms, bonds, is3d: atoms.some((p) => Math.abs(p.z) > 1e-4) };
}

/** Bağ bilgisi yoksa (ya da kütüphane molekülü) mesafeden bağ çıkarır. */
export function inferBonds(atoms) {
  const bonds = [];
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const a = atoms[i], b = atoms[j], d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const lim = ((element(a.el)?.rcov || 1.2) + (element(b.el)?.rcov || 1.2)) * 1.18;
    if (d > 0.4 && d < lim) bonds.push({ a: i, b: j, order: 1 });
  }
  return bonds;
}

export function moleculeFormula(mol) {
  const c = {}; for (const a of mol.atoms) c[a.el] = (c[a.el] || 0) + 1; return formulaString(c);
}

// ------------------------------------------------- yerleşik kütüphane (çevrimdışı)
const A = (el, x, y, z = 0) => ({ el, x, y, z });
const B = (a, b, order = 1) => ({ a, b, order });
function benzene() {
  const atoms = [], bonds = [];
  for (let k = 0; k < 6; k++) { const t = (k * Math.PI) / 3; atoms.push(A("C", 1.39 * Math.cos(t), 1.39 * Math.sin(t))); }
  for (let k = 0; k < 6; k++) { const t = (k * Math.PI) / 3; atoms.push(A("H", 2.48 * Math.cos(t), 2.48 * Math.sin(t))); }
  for (let k = 0; k < 6; k++) { bonds.push(B(k, (k + 1) % 6, k % 2 ? 1 : 2)); bonds.push(B(k, k + 6)); }
  return { atoms, bonds };
}
const t = 0.629;
export const LIBRARY = {
  water: { tr: ["su", "h2o"], title: "Su", atoms: [A("O", 0, 0), A("H", 0.757, 0.586), A("H", -0.757, 0.586)], bonds: [B(0, 1), B(0, 2)] },
  "carbon dioxide": { tr: ["karbondioksit", "karbon dioksit", "co2"], title: "Karbondioksit", atoms: [A("C", 0, 0), A("O", 1.16, 0), A("O", -1.16, 0)], bonds: [B(0, 1, 2), B(0, 2, 2)] },
  methane: { tr: ["metan", "ch4"], title: "Metan", atoms: [A("C", 0, 0, 0), A("H", t, t, t), A("H", -t, -t, t), A("H", -t, t, -t), A("H", t, -t, -t)], bonds: [B(0, 1), B(0, 2), B(0, 3), B(0, 4)] },
  ammonia: { tr: ["amonyak", "nh3"], title: "Amonyak", atoms: [A("N", 0, 0, 0.12), A("H", 0.94, 0, -0.26), A("H", -0.47, 0.814, -0.26), A("H", -0.47, -0.814, -0.26)], bonds: [B(0, 1), B(0, 2), B(0, 3)] },
  oxygen: { tr: ["oksijen", "oksijen gazı", "o2"], title: "Oksijen (O₂)", atoms: [A("O", 0.604, 0), A("O", -0.604, 0)], bonds: [B(0, 1, 2)] },
  nitrogen: { tr: ["azot", "azot gazı", "nitrojen", "n2"], title: "Azot (N₂)", atoms: [A("N", 0.549, 0), A("N", -0.549, 0)], bonds: [B(0, 1, 3)] },
  hydrogen: { tr: ["hidrojen", "hidrojen gazı", "h2"], title: "Hidrojen (H₂)", atoms: [A("H", 0.37, 0), A("H", -0.37, 0)], bonds: [B(0, 1)] },
  "hydrogen chloride": { tr: ["hidrojen klorür", "hcl"], title: "Hidrojen klorür", atoms: [A("H", -0.64, 0), A("Cl", 0.64, 0)], bonds: [B(0, 1)] },
  "sodium chloride": { tr: ["tuz", "sofra tuzu", "sodyum klorür", "nacl"], title: "Sodyum klorür (iyon çifti)", atoms: [A("Na", -1.18, 0), A("Cl", 1.18, 0)], bonds: [B(0, 1)] },
  ethene: { tr: ["eten", "etilen", "c2h4"], title: "Eten (etilen)", atoms: [A("C", 0.667, 0), A("C", -0.667, 0), A("H", 1.23, 0.92), A("H", 1.23, -0.92), A("H", -1.23, 0.92), A("H", -1.23, -0.92)], bonds: [B(0, 1, 2), B(0, 2), B(0, 3), B(1, 4), B(1, 5)] },
  ethyne: { tr: ["etin", "asetilen", "c2h2"], title: "Etin (asetilen)", atoms: [A("C", 0.6, 0), A("C", -0.6, 0), A("H", 1.66, 0), A("H", -1.66, 0)], bonds: [B(0, 1, 3), B(0, 2), B(1, 3)] },
  benzene: { tr: ["benzen", "c6h6"], title: "Benzen", ...benzene() },
};
// PubChem için Türkçe → İngilizce adlar
export const TR_EN = {
  su: "water", alkol: "ethanol", etanol: "ethanol", "etil alkol": "ethanol", metanol: "methanol", glikoz: "glucose", "üzüm şekeri": "glucose",
  fruktoz: "fructose", şeker: "sucrose", sakaroz: "sucrose", kafein: "caffeine", aspirin: "aspirin", parasetamol: "acetaminophen",
  ibuprofen: "ibuprofen", nikotin: "nicotine", dopamin: "dopamine", serotonin: "serotonin", adrenalin: "epinephrine", melatonin: "melatonin",
  kolesterol: "cholesterol", "c vitamini": "ascorbic acid", "askorbik asit": "ascorbic acid", aseton: "acetone", ozon: "ozone",
  "sülfürik asit": "sulfuric acid", "nitrik asit": "nitric acid", "hidroklorik asit": "hydrochloric acid", "tuz ruhu": "hydrochloric acid",
  "asetik asit": "acetic acid", sirke: "acetic acid", "sitrik asit": "citric acid", "limon asidi": "citric acid", "hidrojen peroksit": "hydrogen peroxide",
  "oksijenli su": "hydrogen peroxide", propan: "propane", bütan: "butane", oktan: "octane", "karbon monoksit": "carbon monoxide",
  "kükürt dioksit": "sulfur dioxide", "sodyum bikarbonat": "sodium bicarbonate", "karbonat": "sodium bicarbonate", "kalsiyum karbonat": "calcium carbonate",
  "sodyum hidroksit": "sodium hydroxide", "kostik": "sodium hydroxide", üre: "urea", gliserin: "glycerol", "laktik asit": "lactic acid",
  penisilin: "penicillin g", testosteron: "testosterone", östrojen: "estradiol", insülin: "insulin", hemoglobin: "heme", klorofil: "chlorophyll a",
  "tnt": "trinitrotoluene", naftalin: "naphthalene", "dna bazı adenin": "adenine", adenin: "adenine", guanin: "guanine", sitozin: "cytosine", timin: "thymine",
};
const trLower = (s) => String(s || "").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr").trim();

/** Kütüphanede ara (ad, Türkçe ad ya da formül). */
export function libraryMolecule(query) {
  const q = trLower(query);
  for (const [en, m] of Object.entries(LIBRARY)) {
    if (q === en || m.tr.includes(q) || trLower(m.title) === q) return { title: m.title, name: en, atoms: m.atoms.map((a) => ({ ...a })), bonds: m.bonds.map((b) => ({ ...b })), source: "yerleşik", is3d: m.atoms.some((a) => a.z) };
  }
  return null;
}

const looksLikeFormula = (q) => /^([A-Z][a-z]?\d*|[()[\]]\d*)+$/.test(String(q).trim()) && /\d|[A-Z].*[A-Z]/.test(String(q).trim());

/**
 * Molekül getir: önce yerleşik kütüphane, sonra PubChem (ad → CID, formül → CID; 3D, yoksa 2D).
 * Dönen: { title, formula, mass, iupac, cid, atoms, bonds, source, is3d }
 */
export async function fetchMolecule(query, { fetch: f = globalThis.fetch, signal, prefer = "auto" } = {}) {
  const q = String(query || "").trim();
  if (!q) throw new Error("Hangi molekül? (ad, formül ya da PubChem CID)");
  const lib = prefer !== "pubchem" ? libraryMolecule(q) : null;
  const finish = (m, extra = {}) => {
    const formula = extra.formula || moleculeFormula(m);
    let mass = Number(extra.mass); if (!(mass > 0)) { try { mass = molarMass(formula); } catch { mass = 0; } }
    return { ...m, ...extra, formula, mass };
  };
  if (lib && prefer !== "pubchem") {
    if (!f || prefer === "offline") return finish(lib);
  }
  const base = "https://pubchem.ncbi.nlm.nih.gov/rest/pug";
  const get = async (path, kind = "json") => {
    const r = await f(base + path, { signal });
    if (!r.ok) { const e = new Error(`PubChem ${r.status}`); e.status = r.status; throw e; }
    return kind === "json" ? r.json() : r.text();
  };
  try {
    let cid = /^\d+$/.test(q) ? +q : 0;
    if (!cid) {
      const name = TR_EN[trLower(q)] || q;
      const path = looksLikeFormula(q) && !TR_EN[trLower(q)] ? `/compound/fastformula/${encodeURIComponent(q)}/cids/JSON?MaxRecords=1` : `/compound/name/${encodeURIComponent(name)}/cids/JSON`;
      try { cid = (await get(path)).IdentifierList?.CID?.[0] || 0; }
      catch (e) { if (e.status !== 404) throw e; }
      if (!cid && path.includes("/name/") && looksLikeFormula(q)) cid = (await get(`/compound/fastformula/${encodeURIComponent(q)}/cids/JSON?MaxRecords=1`).catch(() => ({}))).IdentifierList?.CID?.[0] || 0;
    }
    if (!cid) { if (lib) return finish(lib); throw new Error(`"${q}" adında bir molekül bulamadım. İngilizce adını ya da formülünü deneyin.`); }
    let sdf, is3d = true;
    try { sdf = await get(`/compound/cid/${cid}/SDF?record_type=3d`, "text"); }
    catch (e) { if (e.status !== 404) throw e; sdf = await get(`/compound/cid/${cid}/SDF?record_type=2d`, "text"); is3d = false; }
    const mol = parseSDF(sdf);
    if (!mol.bonds.length && mol.atoms.length > 1) mol.bonds = inferBonds(mol.atoms);
    let props = {};
    try { props = (await get(`/compound/cid/${cid}/property/Title,MolecularFormula,MolecularWeight,IUPACName/JSON`)).PropertyTable?.Properties?.[0] || {}; } catch { /* özellikler isteğe bağlı */ }
    const title = lib?.title && trLower(q) !== String(props.Title || "").toLowerCase() ? lib.title : props.Title || mol.title || q;
    return finish({ ...mol, title, cid, source: "PubChem", is3d: is3d && mol.is3d }, { formula: props.MolecularFormula, mass: props.MolecularWeight, iupac: props.IUPACName || "" });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    if (lib) return finish(lib);
    throw new Error(/PubChem|fetch|network|Failed/i.test(e.message) ? `Molekül verisine ulaşılamadı (${e.message}). İnternet bağlantısını kontrol edin; çevrimdışı yalnızca temel moleküller var.` : e.message);
  }
}

/** Görüntüleyici için: koordinatları merkeze alır, sınır yarıçapını hesaplar. */
export function centerMolecule(mol) {
  const n = mol.atoms.length || 1;
  const c = mol.atoms.reduce((s, a) => [s[0] + a.x / n, s[1] + a.y / n, s[2] + a.z / n], [0, 0, 0]);
  const atoms = mol.atoms.map((a) => ({ ...a, x: a.x - c[0], y: a.y - c[1], z: a.z - c[2] }));
  const radius = Math.max(1, ...atoms.map((a) => Math.hypot(a.x, a.y, a.z) + (element(a.el)?.rvdw || 1.8)));
  return { ...mol, atoms, radius };
}

/** Kısa Türkçe özet (yapay zekâya ve sohbete). */
export function describeMolecule(m) {
  const comp = (() => { try { return composition(m.formula); } catch { return []; } })();
  const counts = comp.map((c) => `${c.count} ${c.name.toLocaleLowerCase("tr")}`).join(", ");
  return `${m.title}${m.iupac && m.iupac.toLowerCase() !== String(m.title).toLowerCase() ? ` (${m.iupac})` : ""} · formül ${m.formula} · molar kütle ${(+m.mass).toFixed(2)} g/mol`
    + (counts ? ` · ${counts} atomu` : "") + ` · ${m.atoms.length} atom, ${m.bonds.length} bağ · ${m.is3d ? "3D yapı" : "2D yapı"} · kaynak: ${m.source}${m.cid ? " (CID " + m.cid + ")" : ""}`;
}
