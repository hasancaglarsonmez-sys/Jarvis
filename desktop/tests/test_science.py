"""Bilim araçları (PC): kimya (formül, molar kütle, kesin denkleştirme, PubChem sahte ağla) ve fizik
(kapalı formüller, sürtünmeli atışta RK4). Tablolar arayüzdeki chem.js ile birebir aynı olmalı."""
import asyncio
import json
import math
import re
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from jarvis.agent.core import classify
from jarvis.agent.events import EventBus
from jarvis.tools import science as sc

CHEM_JS = Path(__file__).parents[1] / "jarvis" / "ui" / "static" / "js" / "science" / "chem.js"


def test_tables_match_js():
    js = CHEM_JS.read_text(encoding="utf-8")
    syms = re.search(r"export const SYMBOLS = \((.*?)\)\.split", js, re.S).group(1)
    js_syms = "".join(re.findall(r'"([^"]*)"', syms)).split()
    js_mass = [float(x) for x in re.search(r"export const MASSES = \[(.*?)\]", js, re.S).group(1).replace("\n", "").split(",") if x.strip()]
    assert js_syms == sc.SYMBOLS and len(sc.SYMBOLS) == 118
    assert js_mass == [float(m) for m in sc.MASSES]


def test_formula_and_mass():
    assert sc.parse_formula("Ca(OH)2") == {"Ca": 1, "O": 2, "H": 2}
    assert sc.parse_formula("K4[Fe(CN)6]") == {"K": 4, "Fe": 1, "C": 6, "N": 6}
    assert sc.parse_formula("CuSO4·5H2O") == {"Cu": 1, "S": 1, "O": 9, "H": 10}
    assert sc.parse_formula("H₂O") == {"H": 2, "O": 1}
    assert sc.formula_string(sc.parse_formula("C2H5OH")) == "C2H6O"
    assert sc.formula_string({"C": 6, "H": 12, "O": 6}, sub=True) == "C₆H₁₂O₆"
    assert sc.molar_mass("C6H12O6") == pytest.approx(180.156, abs=0.01)
    assert sc.molar_mass("CuSO4·5H2O") == pytest.approx(249.677, abs=0.01)
    assert sum(c["percent"] for c in sc.composition("H2SO4")) == pytest.approx(100)
    with pytest.raises(ValueError, match="Bilinmeyen element"):
        sc.parse_formula("Qq")


@pytest.mark.parametrize("eq,want", [
    ("H2 + O2 -> H2O", [2, 1, 2]),
    ("C3H8 + O2 -> CO2 + H2O", [1, 5, 3, 4]),
    ("Fe + O2 = Fe2O3", [4, 3, 2]),
    ("KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2", [2, 16, 2, 2, 8, 5]),
    ("Cu + HNO3 → Cu(NO3)2 + NO + H2O", [3, 8, 3, 2, 4]),
    ("Al + CuSO4 -> Al2(SO4)3 + Cu", [2, 3, 1, 3]),
])
def test_balance(eq, want):
    r = sc.balance(eq)
    assert r["coeffs"] == want
    # atom korunumu
    left, right = {}, {}
    nr = len(r["reactants"])
    for i, (k, s) in enumerate(zip(r["coeffs"], r["reactants"] + r["products"])):
        side = left if i < nr else right
        for e, n in sc.parse_formula(s).items():
            side[e] = side.get(e, 0) + n * k
    assert left == right


def test_balance_errors_and_text():
    assert sc.balance("H2 + O2 -> H2O")["text"] == "2H₂ + O₂ → 2H₂O"
    with pytest.raises(ValueError, match="yalnızca bir tarafta"):
        sc.balance("H2 -> O2")
    with pytest.raises(ValueError, match="girenler"):
        sc.balance("H2 + O2")


def _ctx():
    bus = EventBus()
    seen = []
    bus.subscribe(lambda ev: seen.append(ev))
    return SimpleNamespace(bus=bus, source="ui"), seen


def test_chemistry_tool_balance_and_mass():
    ctx, seen = _ctx()
    r = asyncio.run(sc.chemistry("balance", "C3H8 + O2 -> CO2 + H2O", ctx=ctx))
    assert "C3H8 + 5O2 -> 3CO2 + 4H2O" in r.text
    assert any(ev.get("type") == "chem_show" and ev.get("equation") for ev in seen)
    r = asyncio.run(sc.chemistry("mass", "NaCl", show=False, ctx=ctx))
    assert "58.44" in r.text and "Na %39.34" in r.text
    r = asyncio.run(sc.chemistry("balance", "H2 -> O2", ctx=ctx))
    assert not r.ok and "yalnızca bir tarafta" in r.text


def test_pubchem_info_with_fake_network():
    calls = []

    def handler(req: httpx.Request):
        calls.append(str(req.url))
        if "/compound/name/caffeine/cids/JSON" in str(req.url):
            return httpx.Response(200, json={"IdentifierList": {"CID": [2519]}})
        if "/cid/2519/property/" in str(req.url):
            return httpx.Response(200, json={"PropertyTable": {"Properties": [
                {"Title": "Caffeine", "MolecularFormula": "C8H10N4O2", "MolecularWeight": "194.19",
                 "IUPACName": "1,3,7-trimethylpurine-2,6-dione"}]}})
        if "/fastformula/C6H6/" in str(req.url):
            return httpx.Response(200, json={"IdentifierList": {"CID": [241]}})
        if "/cid/241/property/" in str(req.url):
            return httpx.Response(200, json={"PropertyTable": {"Properties": [
                {"Title": "Benzene", "MolecularFormula": "C6H6", "MolecularWeight": "78.11"}]}})
        return httpx.Response(404, json={})

    async def run(q):
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            return await sc.pubchem_info(q, client=c)

    info = asyncio.run(run("Kafein"))
    assert info["cid"] == 2519 and info["formula"] == "C8H10N4O2" and info["mass"] == pytest.approx(194.19)
    assert "/name/caffeine/" in calls[0]
    assert asyncio.run(run("C6H6"))["title"] == "Benzene"
    with pytest.raises(ValueError, match="bulunamadı"):
        asyncio.run(run("yokboylebirsey"))


def test_physics_analytic():
    p = sc.normalize("projectile", {"v0": 20, "angle": 30})
    rows = dict((l, v) for l, v, _ in sc.analytic("projectile", p))
    assert rows["Menzil"] == pytest.approx(400 * math.sin(math.pi / 3) / 9.81)
    T, R, H = sc._drag_flight({**p, "drag": 0})
    assert R == pytest.approx(rows["Menzil"], rel=1e-3) and T == pytest.approx(rows["Uçuş süresi"], rel=1e-3)
    assert sc._drag_flight({**p, "drag": 0.05})[1] < rows["Menzil"] * 0.9
    pend = dict((l, v) for l, v, _ in sc.analytic("pendulum", sc.normalize("pendulum", {"L": 1, "theta0": 2})))
    assert pend["Periyot (kesin)"] == pytest.approx(2 * math.pi * math.sqrt(1 / 9.81), rel=1e-3)
    orb = dict((l, v) for l, v, _ in sc.analytic("orbit", sc.normalize("orbit", {"r0": 4})))
    assert orb["Periyot"] == pytest.approx(8)
    col = dict((l, v) for l, v, _ in sc.analytic("collision", sc.normalize("collision", {"m1": 1, "v1": 3, "m2": 1, "v2": 0})))
    assert col["Son hız 1"] == pytest.approx(0) and col["Son hız 2"] == pytest.approx(3)
    assert sc.normalize("projectile", {"v0": 1e6})["v0"] == 100
    with pytest.raises(ValueError):
        sc.normalize("warp", {})


def test_physics_tool_emits_and_parses_params():
    ctx, seen = _ctx()
    r = asyncio.run(sc.physics_sim("projectile", json.dumps({"v0": 20, "angle": 30}), ctx=ctx))
    assert "Menzil: 35.31 m" in r.text
    ev = next(e for e in seen if e.get("type") == "phys_show")
    assert ev["scene"] == "projectile" and ev["params"]["v0"] == 20
    r = asyncio.run(sc.physics_sim("pendulum", "L=1, theta0=10", show=False, ctx=ctx))
    assert "L=1" in r.text and "Periyot (kesin): 2.0" in r.text


def test_science_category_keywords():
    assert "science" in classify("kafeinin molekül yapısını göster")[1]
    assert "science" in classify("şu tepkimeyi denkleştir: H2 + O2 -> H2O")[1]
    assert "science" in classify("sarkaç periyodunu hesapla")[1]
    assert "science" not in classify("Spotify'ı aç")[1]
