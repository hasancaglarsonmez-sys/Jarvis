// Kimya çekirdeği: formül, molar kütle, kesin denkleştirme, SDF okuma ve PubChem (sahte ağ ile).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../../jarvis/ui/static/js/science/chem.js";

const close = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test("periyodik tablo ve formül ayrıştırma", () => {
  assert.equal(C.SYMBOLS.length, 118);
  assert.equal(C.MASSES.length, 118);
  assert.deepEqual(C.parseFormula("Ca(OH)2"), { Ca: 1, O: 2, H: 2 });
  assert.deepEqual(C.parseFormula("K4[Fe(CN)6]"), { K: 4, Fe: 1, C: 6, N: 6 });
  assert.deepEqual(C.parseFormula("H₂O"), { H: 2, O: 1 });
  assert.deepEqual(C.parseFormula("CuSO4·5H2O"), { Cu: 1, S: 1, O: 9, H: 10 });
  assert.deepEqual(C.parseFormula("SO4^2-"), { S: 1, O: 4 });
  assert.throws(() => C.parseFormula("Xx2"), /Bilinmeyen element/);
  assert.throws(() => C.parseFormula("Ca(OH2"), /Kapanmamış/);
  assert.equal(C.formulaString(C.parseFormula("C2H5OH")), "C2H6O");
  assert.equal(C.formulaString(C.parseFormula("NaCl")), "ClNa");   // karbonsuz: alfabetik (Hill)
});

test("molar kütle ve bileşim", () => {
  close(C.molarMass("H2O"), 18.015);
  close(C.molarMass("C6H12O6"), 180.156);
  close(C.molarMass("CuSO4·5H2O"), 249.677);
  const comp = C.composition("H2O");
  close(comp.reduce((s, c) => s + c.percent, 0), 100, 1e-9);
  close(comp.find((c) => c.symbol === "O").percent, 88.81);
});

test("tepkime denkleştirme kesin ve doğru", () => {
  const cases = {
    "H2 + O2 -> H2O": [2, 1, 2],
    "C3H8 + O2 -> CO2 + H2O": [1, 5, 3, 4],
    "Fe + O2 = Fe2O3": [4, 3, 2],
    "KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2": [2, 16, 2, 2, 8, 5],
    "Cu + HNO3 -> Cu(NO3)2 + NO + H2O": [3, 8, 3, 2, 4],
    "C6H12O6 + O2 → CO2 + H2O": [1, 6, 6, 6],
  };
  for (const [eq, want] of Object.entries(cases)) assert.deepEqual(C.balance(eq).coeffs, want, eq);
  assert.equal(C.balance("H2 + O2 -> H2O").text, "2H₂ + O₂ → 2H₂O");
  assert.equal(C.balance("2 H2 + O2 -> H2O").plain, "2H2 + O2 -> 2H2O");   // verilen katsayılar yok sayılır
  assert.throws(() => C.balance("H2 -> O2"), /yalnızca bir tarafta/);
  assert.throws(() => C.balance("H2 + O2"), /girenler -> ürünler/);
});

const WATER_SDF = `962
  -OEChem-3D

  3  2  0     0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
    0.2774    0.8929    0.2544 H   0  0  0  0  0  0  0  0  0  0  0  0
    0.6068   -0.2383   -0.7169 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  1  3  1  0  0  0  0
M  END
$$$$
`;

test("SDF (V2000) okuma ve bağ çıkarımı", () => {
  const m = C.parseSDF(WATER_SDF);
  assert.equal(m.atoms.length, 3);
  assert.deepEqual(m.bonds.map((b) => [b.a, b.b, b.order]), [[0, 1, 1], [0, 2, 1]]);
  assert.equal(m.is3d, true);
  assert.equal(C.moleculeFormula(m), "H2O");
  assert.equal(C.inferBonds(m.atoms).length, 2);
});

test("PubChem: Türkçe ad → İngilizce, 3D SDF + özellikler; ağ yoksa kütüphane", async () => {
  const seen = [];
  const fake = async (url) => {
    seen.push(url);
    const ok = (body, text = false) => ({ ok: true, status: 200, json: async () => body, text: async () => (text ? body : JSON.stringify(body)) });
    if (url.includes("/compound/name/caffeine/cids/JSON")) return ok({ IdentifierList: { CID: [2519] } });
    if (url.includes("/cid/2519/SDF?record_type=3d")) return ok(WATER_SDF, true);
    if (url.includes("/cid/2519/property/")) return ok({ PropertyTable: { Properties: [{ Title: "Caffeine", MolecularFormula: "C8H10N4O2", MolecularWeight: "194.19", IUPACName: "1,3,7-trimethylpurine-2,6-dione" }] } });
    return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
  };
  const m = await C.fetchMolecule("Kafein", { fetch: fake });
  assert.ok(seen[0].includes("/name/caffeine/"), "Türkçe ad çevrilmeli: " + seen[0]);
  assert.equal(m.cid, 2519);
  assert.equal(m.formula, "C8H10N4O2");
  close(m.mass, 194.19);
  assert.match(C.describeMolecule(m), /molar kütle 194\.19 g\/mol/);
  await assert.rejects(C.fetchMolecule("yokboylebirmolekul", { fetch: fake }), /bulamadım/);
  const offline = async () => { throw new TypeError("Failed to fetch"); };
  const w = await C.fetchMolecule("su", { fetch: offline });
  assert.equal(w.formula, "H2O");
  assert.equal(w.atoms.length, 3);
  const b = await C.fetchMolecule("benzen", { prefer: "offline" });
  assert.equal(b.formula, "C6H6");
});
