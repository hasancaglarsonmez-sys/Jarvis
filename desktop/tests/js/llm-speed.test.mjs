// Yavaş yanıt düzeltmesi (telefon): hızlı katmanda düşünme payı düşük; desteklemeyen model bir kez öğrenilir.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { GeminiProvider, thinkingFor } = await import("../../jarvis/ui/static/js/llm.js");

test("hızlı yanıt az düşünür; takma ad reddederse bütçe, sonra ayarsız (öğrenilir)", async () => {
  const calls = [];
  globalThis.fetch = async (url, o) => {
    const model = String(url).split("/models/")[1].split(":")[0], th = JSON.parse(o.body).generationConfig?.thinkingConfig || null;
    calls.push([model, th]);
    if (model === "gemini-flash-latest" && th) return new Response(JSON.stringify({ error: { code: 400, message: "thinking is not supported by this model" } }), { status: 400 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] }), { status: 200 });
  };
  const p = new GeminiProvider({ name: "gemini", kind: "gemini", apiKey: "k", baseURL: "https://generativelanguage.googleapis.com/v1beta", fast: "gemini-flash-latest", smart: "gemini-3-pro", autoSwitch: false });
  assert.equal((await p.chat([{ role: "user", text: "selam" }], { tier: "fast" })).text, "ok");
  assert.deepEqual(calls.map((c) => c[1]), [{ thinkingLevel: "low" }, { thinkingBudget: 512 }, null]);
  calls.length = 0;
  await p.chat([{ role: "user", text: "tekrar" }], { tier: "fast" });
  assert.deepEqual(calls, [["gemini-flash-latest", null]]);
  calls.length = 0;
  await p.chat([{ role: "user", text: "kod" }], { tier: "smart" });
  assert.deepEqual(calls, [["gemini-3-pro", null]], "ağır işte sınır yok");
  assert.deepEqual(thinkingFor("gemini-2.5-flash", "fast"), { thinkingBudget: 512 });
  assert.equal(thinkingFor("gemini-2.5-flash", "smart"), null);
});
