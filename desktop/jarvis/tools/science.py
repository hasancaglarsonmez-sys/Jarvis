"""Bilim araçları (PC): kimya (formül, molar kütle, kesin tepkime denkleştirme, PubChem'den molekül
bilgisi) ve fizik simülatörü (kapalı formüller + sürtünmeli atışta sayısal çözüm). Sonuçlar arayüzdeki
kimya laboratuvarında (3D molekül) ve fizik simülatöründe (canlı sahne + grafik) gösterilir.
Arayüz eşleri: ui/static/js/science/chem.js ve physics.js — kurallar ve tablolar aynı tutulur."""

from __future__ import annotations

import json
import math
import re
import urllib.parse
from fractions import Fraction
from math import gcd
from typing import Any, Literal

import httpx

from .registry import ToolResult, tool

SYMBOLS = (
    "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca "
    "Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr "
    "Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd "
    "Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg "
    "Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm "
    "Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og"
).split()

MASSES = [
    1.008, 4.0026, 6.94, 9.0122, 10.81, 12.011, 14.007, 15.999, 18.998, 20.18, 22.99, 24.305,
    26.982, 28.085, 30.974, 32.06, 35.45, 39.948, 39.098, 40.078, 44.956, 47.867, 50.942, 51.996,
    54.938, 55.845, 58.933, 58.693, 63.546, 65.38, 69.723, 72.63, 74.922, 78.971, 79.904, 83.798,
    85.468, 87.62, 88.906, 91.224, 92.906, 95.95, 98, 101.07, 102.91, 106.42, 107.87, 112.41,
    114.82, 118.71, 121.76, 127.6, 126.9, 131.29, 132.91, 137.33, 138.91, 140.12, 140.91, 144.24,
    145, 150.36, 151.96, 157.25, 158.93, 162.5, 164.93, 167.26, 168.93, 173.05, 174.97, 178.49,
    180.95, 183.84, 186.21, 190.23, 192.22, 195.08, 196.97, 200.59, 204.38, 207.2, 208.98, 209,
    210, 222, 223, 226, 227, 232.04, 231.04, 238.03, 237, 244, 243, 247,
    247, 251, 252, 257, 258, 259, 266, 267, 268, 269, 270, 277,
    278, 281, 282, 285, 286, 289, 290, 293, 294, 294,
]

INDEX = {s: i for i, s in enumerate(SYMBOLS)}
NAMES_TR = {
    "H": "Hidrojen", "He": "Helyum", "Li": "Lityum", "C": "Karbon", "N": "Azot", "O": "Oksijen", "F": "Flor",
    "Na": "Sodyum", "Mg": "Magnezyum", "Al": "Alüminyum", "Si": "Silisyum", "P": "Fosfor", "S": "Kükürt",
    "Cl": "Klor", "K": "Potasyum", "Ca": "Kalsiyum", "Fe": "Demir", "Cu": "Bakır", "Zn": "Çinko", "Ag": "Gümüş",
    "Au": "Altın", "Hg": "Cıva", "Pb": "Kurşun", "Mn": "Mangan", "Br": "Brom", "I": "İyot", "Ba": "Baryum",
}
SUB = str.maketrans("0123456789", "₀₁₂₃₄₅₆₇₈₉")
UNSUB = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")
PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"
UA = "Jarvis-Assistant (desktop)"
TR_EN = {
    "su": "water", "kafein": "caffeine", "glikoz": "glucose", "etanol": "ethanol", "alkol": "ethanol",
    "aspirin": "aspirin", "metan": "methane", "amonyak": "ammonia", "benzen": "benzene", "tuz": "sodium chloride",
    "sofra tuzu": "sodium chloride", "karbondioksit": "carbon dioxide", "karbon dioksit": "carbon dioxide",
    "oksijen": "oxygen", "azot": "nitrogen", "hidrojen": "hydrogen", "parasetamol": "acetaminophen",
    "sirke asidi": "acetic acid", "asetik asit": "acetic acid", "sakkaroz": "sucrose", "şeker": "sucrose",
    "kolesterol": "cholesterol", "dopamin": "dopamine", "serotonin": "serotonin", "adrenalin": "epinephrine",
    "nikotin": "nicotine", "propan": "propane", "bütan": "butane", "aseton": "acetone", "üre": "urea",
}


def _tr_lower(s: str) -> str:
    return str(s or "").replace("İ", "i").replace("I", "ı").lower().strip()


def parse_formula(text: str) -> dict[str, int]:
    """'Ca(OH)2', 'CuSO4·5H2O', 'H₂O' → {'Ca': 1, 'O': 2, 'H': 2}."""
    s = re.sub(r"\s+", "", str(text or "")).translate(UNSUB)
    s = re.sub(r"\^?\d*[+-]$", "", s)
    s = re.sub(r"\((aq|s|l|g)\)$", "", s, flags=re.I)
    if not s:
        raise ValueError("Formül boş.")
    total: dict[str, int] = {}
    for part in re.split(r"[·•*.]", s):
        if not part:
            continue
        m = re.match(r"^(\d+)(.*)$", part)
        mult, body = (int(m.group(1)), m.group(2)) if m else (1, part)
        stack: list[dict[str, int]] = [{}]
        i = 0

        def num() -> int:
            nonlocal i
            r = re.match(r"\d+", body[i:])
            if not r:
                return 1
            i += len(r.group(0))
            return int(r.group(0))

        while i < len(body):
            ch = body[i]
            if ch in "([{":
                stack.append({})
                i += 1
                continue
            if ch in ")]}":
                i += 1
                n = num()
                top = stack.pop()
                if not stack:
                    raise ValueError(f"Formülde fazladan kapanan parantez: {text}")
                for k, v in top.items():
                    stack[-1][k] = stack[-1].get(k, 0) + v * n
                continue
            e = re.match(r"[A-Z][a-z]?", body[i:])
            if not e:
                raise ValueError(f'Formül okunamadı ("{body[i:i + 4]}"): {text}')
            sym = e.group(0)
            if sym not in INDEX and len(sym) == 2 and sym[0] in INDEX:
                sym = sym[0]
            if sym not in INDEX:
                raise ValueError(f"Bilinmeyen element: {sym}")
            i += len(sym)
            n = num()
            stack[-1][sym] = stack[-1].get(sym, 0) + n
        if len(stack) != 1:
            raise ValueError(f"Kapanmamış parantez: {text}")
        for k, v in stack[0].items():
            total[k] = total.get(k, 0) + v * mult
    if not total:
        raise ValueError("Formülde element yok.")
    return total


def formula_string(counts: dict[str, int], sub: bool = False) -> str:
    """Hill sırası: C, H, sonra alfabetik."""
    keys = [k for k, v in counts.items() if v > 0]
    order = (["C"] + (["H"] if "H" in keys else []) + sorted(k for k in keys if k not in ("C", "H"))
             if "C" in keys else sorted(keys))
    out = "".join(k + ("" if counts[k] == 1 else str(counts[k])) for k in order)
    return out.translate(SUB) if sub else out


def molar_mass(f: str | dict[str, int]) -> float:
    counts = parse_formula(f) if isinstance(f, str) else f
    return sum(MASSES[INDEX[k]] * n for k, n in counts.items())


def composition(f: str | dict[str, int]) -> list[dict[str, Any]]:
    counts = parse_formula(f) if isinstance(f, str) else f
    M = molar_mass(counts)
    return [{"symbol": k, "name": NAMES_TR.get(k, k), "count": n, "mass": MASSES[INDEX[k]] * n,
             "percent": MASSES[INDEX[k]] * n / M * 100} for k, n in counts.items()]


def _sub_formula(s: str) -> str:
    return re.sub(r"([A-Za-z)\]])(\d+)", lambda m: m.group(1) + m.group(2).translate(SUB), s)


def balance(equation: str) -> dict[str, Any]:
    """'C3H8 + O2 -> CO2 + H2O' → {'coeffs': [1, 5, 3, 4], 'plain': 'C3H8 + 5O2 -> 3CO2 + 4H2O', ...}.
    Kesin: kesirli Gauss–Jordan ile sıfır uzayı (tek boyutlu olmalı)."""
    sides = re.split(r"\s*(?:<=>|<->|⇌|→|->|=>|=)\s*", str(equation or ""))
    if len(sides) != 2:
        raise ValueError('Tepkime "girenler -> ürünler" biçiminde olmalı (ör. "H2 + O2 -> H2O").')

    def split(side: str) -> list[str]:
        parts = re.split(r"\s+\+\s+|\s*\+\s*(?=[A-Z(\[\d])", side)
        return [re.sub(r"^\d+\s*(?=[A-Z(\[])", "", x.strip()) for x in parts if x.strip()]

    reactants, products = split(sides[0]), split(sides[1])
    if not reactants or not products:
        raise ValueError("Tepkimenin iki tarafında da en az bir madde olmalı.")
    species = reactants + products
    counts = [parse_formula(s) for s in species]
    elems = list(dict.fromkeys(e for c in counts for e in c))
    nr = len(reactants)
    for e in elems:
        if not any(e in counts[j] for j in range(nr)) or not any(e in counts[j] for j in range(nr, len(species))):
            raise ValueError(f"{e} yalnızca bir tarafta var; tepkime denkleşemez.")
    n = len(species)
    M = [[Fraction(counts[j].get(e, 0) * (1 if j < nr else -1)) for j in range(n)] for e in elems]
    piv: list[int] = []
    r = 0
    for c in range(n):
        if r >= len(M):
            break
        p = next((i for i in range(r, len(M)) if M[i][c] != 0), None)
        if p is None:
            continue
        M[r], M[p] = M[p], M[r]
        M[r] = [v / M[r][c] for v in M[r]]
        for i in range(len(M)):
            if i != r and M[i][c] != 0:
                f = M[i][c]
                M[i] = [a - f * b for a, b in zip(M[i], M[r])]
        piv.append(c)
        r += 1
    free = [c for c in range(n) if c not in piv]
    if len(free) != 1:
        raise ValueError("Tepkimenin tek bir denkleşmiş hâli yok (birden çok bağımsız tepkime olabilir)."
                         if free else "Tepkime denkleşemez.")
    fc = free[0]
    x = [Fraction(0)] * n
    x[fc] = Fraction(1)
    for i, c in enumerate(piv):
        x[c] = -M[i][fc]
    den = 1
    for v in x:
        den = den * v.denominator // gcd(den, v.denominator)
    ints = [int(v * den) for v in x]
    g = 0
    for v in ints:
        g = gcd(g, abs(v))
    g = g or 1
    if ints[0] < 0:
        g = -g
    coeffs = [v // g for v in ints]
    if any(v <= 0 for v in coeffs):
        raise ValueError("Bu maddelerle pozitif katsayılı bir denkleşme bulunamadı; formülleri kontrol edin.")

    def term(k: int, s: str) -> str:
        return ("" if k == 1 else str(k)) + s

    plain = (" + ".join(term(coeffs[i], s) for i, s in enumerate(reactants)) + " -> "
             + " + ".join(term(coeffs[nr + i], s) for i, s in enumerate(products)))
    text = (" + ".join(term(coeffs[i], _sub_formula(s)) for i, s in enumerate(reactants)) + " → "
            + " + ".join(term(coeffs[nr + i], _sub_formula(s)) for i, s in enumerate(products)))
    return {"coeffs": coeffs, "reactants": reactants, "products": products, "plain": plain, "text": text}


def _looks_like_formula(q: str) -> bool:
    q = q.strip()
    return bool(re.fullmatch(r"([A-Z][a-z]?\d*|[()\[\]]\d*)+", q)) and bool(re.search(r"\d|[A-Z].*[A-Z]", q))


async def pubchem_info(query: str, client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    """PubChem'den ad/formül/CID ile özellikler: {'cid', 'title', 'formula', 'mass', 'iupac'}."""
    q = str(query or "").strip()
    name = TR_EN.get(_tr_lower(q), q)
    own = client is None
    client = client or httpx.AsyncClient(timeout=20, headers={"User-Agent": UA})
    try:
        if re.fullmatch(r"\d+", q):
            cid = int(q)
        else:
            path = (f"/compound/fastformula/{q}/cids/JSON?MaxRecords=1" if _looks_like_formula(q)
                    else f"/compound/name/{urllib.parse.quote(name, safe='')}/cids/JSON")
            r = await client.get(PUBCHEM + path)
            if r.status_code == 404:
                raise ValueError(f"PubChem'de bulunamadı: {q}")
            r.raise_for_status()
            ids = r.json().get("IdentifierList", {}).get("CID") or []
            if not ids:
                raise ValueError(f"PubChem'de bulunamadı: {q}")
            cid = int(ids[0])
        r = await client.get(f"{PUBCHEM}/compound/cid/{cid}/property/Title,MolecularFormula,MolecularWeight,IUPACName/JSON")
        r.raise_for_status()
        p = (r.json().get("PropertyTable", {}).get("Properties") or [{}])[0]
        return {"cid": cid, "title": p.get("Title") or q, "formula": p.get("MolecularFormula", ""),
                "mass": float(p.get("MolecularWeight") or 0), "iupac": p.get("IUPACName", "")}
    finally:
        if own:
            await client.aclose()


def _prefer(ctx) -> str:
    return "remote" if getattr(ctx, "source", "") == "ios" else "host"


@tool("""KİMYA laboratuvarı: (1) molecule — molekülün 3D yapısını holografik kimya penceresinde gösterir
(top-çubuk/dolgu, CPK renkleri, PubChem) ve formül, molar kütle, IUPAC adı döndürür: "kafeinin yapısını göster",
"glikoz molekülü". (2) balance — tepkime denkleştirir ("C3H8 + O2 -> CO2 + H2O"). (3) mass — formülün molar
kütlesi ve kütlece yüzde bileşimi. Sayısal sonucu bu araçtan al, kafadan hesaplama.""",
      category="science", thread="loop")
async def chemistry(task: Literal["molecule", "balance", "mass"], query: str, show: bool = True,
                    ctx=None) -> ToolResult:
    q = str(query or "").strip()
    try:
        if task == "balance":
            r = balance(q)
            if show and ctx:
                await ctx.bus.emit("chem_show", equation=q, prefer=_prefer(ctx))
            return ToolResult(text=f"Denkleşmiş tepkime: {r['plain']} (katsayılar {':'.join(map(str, r['coeffs']))})")
        if task == "mass":
            c = parse_formula(q)
            comp = ", ".join(f"{x['symbol']} %{x['percent']:.2f}" for x in composition(c))
            return ToolResult(text=f"{formula_string(c)}: molar kütle {molar_mass(c):.3f} g/mol · bileşim: {comp}")
    except ValueError as e:
        return ToolResult.error(str(e))
    # molecule: ekranda arayüz kendisi PubChem'den 3D yapıyı alır; burada özet bilgi
    if show and ctx:
        await ctx.bus.emit("chem_show", query=q, prefer=_prefer(ctx))
    try:
        info = await pubchem_info(q)
    except (ValueError, httpx.HTTPError) as e:
        try:
            c = parse_formula(q)
            return ToolResult(text=f"{formula_string(c)}: molar kütle {molar_mass(c):.3f} g/mol (PubChem'e ulaşılamadı: {e})"
                              + (" · kimya penceresinde gösteriliyor" if show else ""))
        except ValueError:
            return ToolResult.error(f"Molekül bilgisi alınamadı: {e}")
    return ToolResult(text=(f"{info['title']} — formül {info['formula']}, molar kütle {info['mass']:.3f} g/mol"
                            + (f", IUPAC: {info['iupac']}" if info["iupac"] else "") + f" (PubChem CID {info['cid']})"
                            + (" · kimya penceresinde 3D gösteriliyor" if show else "")))


# --------------------------------------------------------------------------- fizik
D2R = math.pi / 180
PARAMS: dict[str, dict[str, tuple[float, float, float]]] = {   # anahtar: (en az, en çok, varsayılan)
    "projectile": {"v0": (1, 100, 25), "angle": (0, 90, 45), "h0": (0, 100, 0), "g": (0.5, 30, 9.81), "drag": (0, 0.2, 0)},
    "pendulum": {"L": (0.1, 10, 2), "theta0": (1, 175, 30), "g": (0.5, 30, 9.81), "b": (0, 1, 0)},
    "spring": {"m": (0.05, 20, 1), "k": (1, 500, 40), "x0": (-1, 1, 0.3), "c": (0, 10, 0)},
    "orbit": {"r0": (0.2, 5, 1), "vf": (0.2, 1.6, 1), "M": (0.1, 5, 1)},
    "collision": {"m1": (0.1, 10, 2), "v1": (-10, 10, 4), "m2": (0.1, 10, 1), "v2": (-10, 10, -2), "e": (0, 1, 1)},
    "incline": {"angle": (0, 80, 30), "mu": (0, 1.5, 0.2), "L": (0.5, 20, 5), "g": (0.5, 30, 9.81)},
}
TITLES = {"projectile": "EĞİK ATIŞ", "pendulum": "SARKAÇ", "spring": "YAY–KÜTLE", "orbit": "YÖRÜNGE",
          "collision": "ÇARPIŞMA", "incline": "EĞİK DÜZLEM"}


def normalize(scene: str, given: dict | None) -> dict[str, float]:
    if scene not in PARAMS:
        raise ValueError(f"Bilinmeyen sahne: {scene}. Seçenekler: {', '.join(PARAMS)}")
    out = {}
    for k, (lo, hi, d) in PARAMS[scene].items():
        try:
            v = float((given or {}).get(k, d))
        except (TypeError, ValueError):
            v = d
        out[k] = min(hi, max(lo, v)) if math.isfinite(v) else d
    return out


def _agm(a: float, b: float) -> float:
    for _ in range(40):
        if abs(a - b) <= 1e-15:
            break
        a, b = (a + b) / 2, math.sqrt(a * b)
    return a


def _drag_flight(p: dict[str, float], dt: float = 1 / 2000) -> tuple[float, float, float]:
    """Hava dirençli atış (F = −k·m·|v|·v): RK4 → (uçuş süresi, menzil, tepe)."""
    def f(y):
        x, h, vx, vy = y
        v = math.hypot(vx, vy)
        return [vx, vy, -p["drag"] * v * vx, -p["g"] - p["drag"] * v * vy]
    th = p["angle"] * D2R
    y = [0.0, p["h0"], p["v0"] * math.cos(th), p["v0"] * math.sin(th)]
    t, top = 0.0, p["h0"]
    while t < 600:
        k1 = f(y)
        k2 = f([a + dt / 2 * b for a, b in zip(y, k1)])
        k3 = f([a + dt / 2 * b for a, b in zip(y, k2)])
        k4 = f([a + dt * b for a, b in zip(y, k3)])
        ny = [a + dt / 6 * (b + 2 * c + 2 * d + e) for a, b, c, d, e in zip(y, k1, k2, k3, k4)]
        top = max(top, ny[1])
        if t > 0.01 and ny[1] <= 0:
            fr = y[1] / (y[1] - ny[1])
            return t + dt * fr, y[0] + (ny[0] - y[0]) * fr, top
        y, t = ny, t + dt
    return t, y[0], top


def analytic(scene: str, p: dict[str, float]) -> list[tuple[str, float, str]]:
    """Kapalı formül sonuçları (arayüzdeki physics.js ile aynı)."""
    if scene == "projectile":
        th = p["angle"] * D2R
        vx, vy = p["v0"] * math.cos(th), p["v0"] * math.sin(th)
        T = (vy + math.sqrt(vy * vy + 2 * p["g"] * p["h0"])) / p["g"]
        return [("Uçuş süresi", T, "s"), ("Menzil", vx * T, "m"), ("En yüksek nokta", p["h0"] + vy * vy / (2 * p["g"]), "m"),
                ("Tepeye varış", vy / p["g"], "s"), ("Yere çarpma hızı", math.hypot(vx, vy - p["g"] * T), "m/s")]
    if scene == "pendulum":
        T0 = 2 * math.pi * math.sqrt(p["L"] / p["g"])
        T = T0 / _agm(1, math.cos(p["theta0"] * D2R / 2))
        vmax = math.sqrt(2 * p["g"] * p["L"] * (1 - math.cos(p["theta0"] * D2R)))
        return [("Periyot (kesin)", T, "s"), ("Periyot (küçük açı)", T0, "s"), ("Frekans", 1 / T, "Hz"), ("En büyük hız", vmax, "m/s")]
    if scene == "spring":
        w0 = math.sqrt(p["k"] / p["m"])
        return [("Periyot", 2 * math.pi / w0, "s"), ("Açısal frekans", w0, "rad/s"), ("En büyük hız", abs(p["x0"]) * w0, "m/s"),
                ("Toplam enerji", 0.5 * p["k"] * p["x0"] ** 2, "J"), ("Sönüm oranı ζ", p["c"] / (2 * math.sqrt(p["k"] * p["m"])), "")]
    if scene == "orbit":
        GM = 4 * math.pi ** 2 * p["M"]
        v = p["vf"] * math.sqrt(GM / p["r0"])
        a_inv = 2 / p["r0"] - v * v / GM
        esc = math.sqrt(2 * GM / p["r0"])
        if a_inv <= 0:
            return [("Kaçış hızı", esc, "AU/yıl"), ("Durum", math.nan, "kaçış (kapalı yörünge yok)")]
        a = 1 / a_inv
        h = p["r0"] * v
        e = math.sqrt(max(0.0, 1 - h * h / (GM * a)))
        return [("Periyot", math.sqrt(a ** 3 / p["M"]), "yıl"), ("Yarı büyük eksen", a, "AU"), ("Basıklık e", e, ""),
                ("En yakın", a * (1 - e), "AU"), ("En uzak", a * (1 + e), "AU"), ("Kaçış hızı", esc, "AU/yıl")]
    if scene == "collision":
        M = p["m1"] + p["m2"]
        P = p["m1"] * p["v1"] + p["m2"] * p["v2"]
        u1 = (P - p["m2"] * p["e"] * (p["v1"] - p["v2"])) / M
        u2 = (P + p["m1"] * p["e"] * (p["v1"] - p["v2"])) / M
        K0 = 0.5 * p["m1"] * p["v1"] ** 2 + 0.5 * p["m2"] * p["v2"] ** 2
        K1 = 0.5 * p["m1"] * u1 ** 2 + 0.5 * p["m2"] * u2 ** 2
        return [("Son hız 1", u1, "m/s"), ("Son hız 2", u2, "m/s"), ("Toplam momentum", P, "kg·m/s"),
                ("Kinetik enerji önce", K0, "J"), ("Kinetik enerji sonra", K1, "J"), ("Enerji kaybı", K0 - K1, "J")]
    a = p["g"] * (math.sin(p["angle"] * D2R) - p["mu"] * math.cos(p["angle"] * D2R))
    if a <= 0:
        return [("İvme", 0.0, "m/s²"), ("Durum", math.nan, "sürtünme kaymayı engelliyor (tanθ ≤ μ)")]
    T = math.sqrt(2 * p["L"] / a)
    return [("İvme", a, "m/s²"), ("Aşağı varış süresi", T, "s"), ("Son hız", a * T, "m/s"),
            ("Kayma sınır açısı", math.atan(p["mu"]) / D2R, "°")]


def _fmt(v: float) -> str:
    if not math.isfinite(v):
        return "—"
    return f"{v:.0f}" if abs(v) >= 1000 else f"{v:.2f}" if abs(v) >= 10 else f"{v:.3f}"


def describe(scene: str, p: dict[str, float]) -> str:
    rows = analytic(scene, p)
    txt = " · ".join(f"{l}: {_fmt(v)}{' ' + u if u else ''}" if math.isfinite(v) else f"{l}: {u}" for l, v, u in rows)
    ps = ", ".join(f"{k}={v:g}" for k, v in p.items())
    extra = ""
    if scene == "projectile" and p["drag"] > 0:
        T, R, H = _drag_flight(p)
        extra = f" | hava dirençli (sayısal): uçuş {_fmt(T)} s · menzil {_fmt(R)} m · tepe {_fmt(H)} m (kapalı formül sürtünmesiz hâli verir)"
    elif (scene == "pendulum" and p["b"] > 0) or (scene == "spring" and p["c"] > 0):
        extra = " (sönüm açık: periyot sönümsüz hâl içindir; genlik zamanla azalır)"
    return f"{TITLES[scene]} ({ps}) → {txt}{extra}"


@tool("""FİZİK simülatörü: sahneyi ekranda canlı canlandırır (RK4), kaydırıcılar, canlı grafik ve kapalı formül ↔
ölçülen karşılaştırması gösterir. Sahneler ve parametreler: projectile (eğik atış: v0 m/s, angle °, h0 m, g, drag),
pendulum (sarkaç: L m, theta0 °, g, b), spring (yay-kütle: m kg, k N/m, x0 m, c), orbit (yörünge: r0 AU, vf dairesel
hızın katı, M güneş kütlesi), collision (çarpışma: m1, v1, m2, v2, e esneklik), incline (eğik düzlem: angle °, mu,
L m, g). Menzil, periyot, son hız gibi sayısal sonuçları bu araçtan al.""", category="science", thread="loop")
async def physics_sim(scene: Literal["projectile", "pendulum", "spring", "orbit", "collision", "incline"],
                      params: str = "", show: bool = True, ctx=None) -> ToolResult:
    """params: JSON metni, ör. {"v0": 30, "angle": 40}."""
    given: dict = {}
    if isinstance(params, dict):
        given = params
    elif params:
        try:
            given = json.loads(params)
        except json.JSONDecodeError:
            # "v0=30, angle=40" biçimi
            given = {k: v for k, v in re.findall(r"(\w+)\s*[=:]\s*(-?[\d.]+)", params)}
    try:
        p = normalize(scene, given if isinstance(given, dict) else {})
    except ValueError as e:
        return ToolResult.error(str(e))
    if show and ctx:
        await ctx.bus.emit("phys_show", scene=scene, params=p, prefer=_prefer(ctx))
    return ToolResult(text=describe(scene, p) + (" · fizik simülatöründe gösteriliyor" if show else ""))
