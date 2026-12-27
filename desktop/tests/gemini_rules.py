"""Google'ın araç tarifi (functionDeclarations) kuralları: sahte sunucular gerçek kadar katı olsun.

v1.9.0'da tek bir boş seçenek ("enum": ["", …]) Canlı Mod'u hiç açtırmadı; sahte sunucu her şeyi kabul ettiği
için testler görmedi. Kurallar: generativelanguage v1beta tanımı (Schema, FunctionDeclaration) + gerçek hata metinleri.
JS karşılığı: tests/js/gemini-rules.mjs."""

import re

KEYS = {"type", "format", "title", "description", "nullable", "enum", "maxItems", "minItems", "properties",
        "required", "minProperties", "maxProperties", "minLength", "maxLength", "pattern", "example", "anyOf",
        "propertyOrdering", "default", "items", "minimum", "maximum"}
TYPES = {"STRING", "NUMBER", "INTEGER", "BOOLEAN", "ARRAY", "OBJECT"}


def _schema(s, at, out):
    if not isinstance(s, dict):
        out.append(f"{at}: must be an object")
        return
    for k in s:
        if k not in KEYS:
            out.append(f'{at}: Unknown name "{k}": Cannot find field.')
    t = s.get("type")
    if t not in TYPES and "anyOf" not in s:
        out.append(f"{at}.type: must be specified")
    if "enum" in s:
        if t != "STRING":
            out.append(f"{at}.enum: only allowed for STRING type")
        if not s["enum"]:
            out.append(f"{at}.enum: cannot be empty")
        for i, v in enumerate(s["enum"]):
            if not isinstance(v, str):
                out.append(f"{at}.enum[{i}]: Invalid value (TYPE_STRING)")
            elif not v:
                out.append(f"{at}.enum[{i}]: cannot be empty")
        if len(set(s["enum"])) != len(s["enum"]):
            out.append(f"{at}.enum: duplicate values")
    if t == "ARRAY":
        if "items" not in s:
            out.append(f"{at}.items: missing field.")
        else:
            _schema(s["items"], f"{at}.items", out)
    if t == "OBJECT":
        if not s.get("properties"):
            out.append(f"{at}.properties: should be non-empty for OBJECT type")
        for k, v in (s.get("properties") or {}).items():
            if not k:
                out.append(f"{at}.properties: empty name")
            _schema(v, f"{at}.properties[{k}]", out)
    if "required" in s:
        if not s["required"]:
            out.append(f"{at}.required: cannot be empty")
        for i, r in enumerate(s["required"]):
            if r not in (s.get("properties") or {}):
                out.append(f"{at}.required[{i}]: property is not defined")
    if not isinstance(s.get("description", ""), str):
        out.append(f"{at}.description: Invalid value (TYPE_STRING)")
    for k in ("minimum", "maximum"):
        if k in s and (t not in ("NUMBER", "INTEGER") or not isinstance(s[k], (int, float))):
            out.append(f"{at}.{k}: only allowed for NUMBER type")
    for v in s.get("anyOf") or []:
        _schema(v, f"{at}.any_of", out)


def problems(decls, base="GenerateContentRequest.tools[0]"):
    """Google'ın reddedeceği her şey, onun yazdığı biçimde (boş liste: kabul edilir)."""
    out, seen = [], set()
    if len(decls) > 128:
        out.append(f"{base}: at most 128 function declarations are supported")
    for i, d in enumerate(decls):
        at = f"{base}.function_declarations[{i}]"
        name = d.get("name", "")
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$", name):
            out.append(f"{at}.name: Invalid function name.")
        if name in seen:
            out.append(f"{at}.name: Duplicate function declaration found: {name}")
        seen.add(name)
        if not (isinstance(d.get("description"), str) and d["description"].strip()):
            out.append(f"{at}.description: cannot be empty")
        if "parameters" in d:
            _schema(d["parameters"], f"{at}.parameters", out)
            if d["parameters"].get("type") != "OBJECT":
                out.append(f"{at}.parameters.type: should be OBJECT")
        if set(d) - {"name", "description", "parameters", "behavior"}:
            out.append(f"{at}: Unknown name")
    return out


def rest_error(decls):
    """REST yanıtı: bütün sorunlar tek metinde (HTTP 400 gövdesi) ya da None."""
    bad = problems(decls)
    return bad and {"error": {"code": 400, "message": "".join(f"* {b}\n" for b in bad), "status": "INVALID_ARGUMENT"}}


def live_reason(setup):
    """Canlı bağlantının kapanış sebebi: 123 karakterde kesilir, yani yalnız ilk sorun görünür ('' = kabul)."""
    tools = setup.get("tools") or []
    bad = [b for i, t in enumerate(tools) for b in problems(
        t.get("functionDeclarations") or [], f"BidiGenerateContentRequest.setup.tools[{i}]")]
    return "".join(f"* {b}\n" for b in bad)[:123]
