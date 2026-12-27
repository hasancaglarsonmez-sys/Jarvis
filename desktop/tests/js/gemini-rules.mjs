// Google'ın araç tarifi kuralları (tests/gemini_rules.py ile aynı): sahte sunucular gerçek kadar katı olsun.
const KEYS = new Set(["type", "format", "title", "description", "nullable", "enum", "maxItems", "minItems", "properties", "required", "minProperties", "maxProperties", "minLength", "maxLength", "pattern", "example", "anyOf", "propertyOrdering", "default", "items", "minimum", "maximum"]);
const TYPES = new Set(["STRING", "NUMBER", "INTEGER", "BOOLEAN", "ARRAY", "OBJECT"]);

function schema(s, at, out) {
  if (!s || typeof s !== "object" || Array.isArray(s)) { out.push(`${at}: must be an object`); return; }
  for (const k of Object.keys(s)) if (!KEYS.has(k)) out.push(`${at}: Unknown name "${k}": Cannot find field.`);
  const t = s.type;
  if (!TYPES.has(t) && !s.anyOf) out.push(`${at}.type: must be specified`);
  if ("enum" in s) {
    if (t !== "STRING") out.push(`${at}.enum: only allowed for STRING type`);
    if (!s.enum.length) out.push(`${at}.enum: cannot be empty`);
    s.enum.forEach((v, i) => { if (typeof v !== "string") out.push(`${at}.enum[${i}]: Invalid value (TYPE_STRING)`); else if (!v) out.push(`${at}.enum[${i}]: cannot be empty`); });
    if (new Set(s.enum).size !== s.enum.length) out.push(`${at}.enum: duplicate values`);
  }
  if (t === "ARRAY") { if (!s.items) out.push(`${at}.items: missing field.`); else schema(s.items, `${at}.items`, out); }
  if (t === "OBJECT") {
    if (!Object.keys(s.properties || {}).length) out.push(`${at}.properties: should be non-empty for OBJECT type`);
    for (const [k, v] of Object.entries(s.properties || {})) { if (!k) out.push(`${at}.properties: empty name`); schema(v, `${at}.properties[${k}]`, out); }
  }
  if (s.required) { if (!s.required.length) out.push(`${at}.required: cannot be empty`); s.required.forEach((r, i) => { if (!(r in (s.properties || {}))) out.push(`${at}.required[${i}]: property is not defined`); }); }
  if (typeof (s.description ?? "") !== "string") out.push(`${at}.description: Invalid value (TYPE_STRING)`);
  for (const k of ["minimum", "maximum"]) if (k in s && (!["NUMBER", "INTEGER"].includes(t) || typeof s[k] !== "number")) out.push(`${at}.${k}: only allowed for NUMBER type`);
}
export function problems(decls, base = "GenerateContentRequest.tools[0]") {
  const out = [], seen = new Set();
  if (decls.length > 128) out.push(`${base}: at most 128 function declarations are supported`);
  decls.forEach((d, i) => {
    const at = `${base}.function_declarations[${i}]`;
    if (!/^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/.test(d.name || "")) out.push(`${at}.name: Invalid function name.`);
    if (seen.has(d.name)) out.push(`${at}.name: Duplicate function declaration found: ${d.name}`);
    seen.add(d.name);
    if (typeof d.description !== "string" || !d.description.trim()) out.push(`${at}.description: cannot be empty`);
    if (d.parameters) { schema(d.parameters, `${at}.parameters`, out); if (d.parameters.type !== "OBJECT") out.push(`${at}.parameters.type: should be OBJECT`); }
  });
  return out;
}
export const liveReason = (setup) => (setup.tools || []).flatMap((t, i) => problems(t.functionDeclarations || [], `BidiGenerateContentRequest.setup.tools[${i}]`)).map((b) => `* ${b}\n`).join("").slice(0, 123);
