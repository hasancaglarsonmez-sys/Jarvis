// PC'siz web ajanı (telefon): ara → oku → sonuç + bağlantılar; soru sor/bekle; tekrarı engelle; durdur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LocalWebAgent, parseStep, describeStep } from "../../jarvis/ui/static/js/webagent-local.js";

function harness(steps, { search, read } = {}) {
  const events = [], seen = [], calls = [];
  const queue = steps.map((s) => (typeof s === "string" ? s : JSON.stringify(s)));
  const agent = new LocalWebAgent({
    chat: async (msgs) => { seen.push(msgs); return { text: queue.shift() ?? JSON.stringify({ action: { do: "fail", reason: "senaryo bitti" } }) }; },
    search: search || (async (q) => { calls.push(["search", q]); return `Sonuç: SSD A 2.150 TL, SSD B 1.899 TL\nKaynaklar:\n- Mağaza https://magaza.test/ssd`; }),
    read: read || (async (u, q) => { calls.push(["read", u, q]); return "Sayfa: SSD B 1.899 TL, stokta"; }),
    emit: (ev) => events.push(ev),
  });
  return { agent, events, seen, calls };
}
const until = async (agent) => { for (let i = 0; i < 200 && agent.active; i++) await new Promise((r) => setTimeout(r, 5)); };

test("arar, okur, kaynaklı sonuç ve bağlantı verir", async () => {
  const h = harness([
    { thought: "ara", action: { do: "search", query: "1 TB SSD fiyat" }, say: "arıyorum" },
    "```json\n" + JSON.stringify({ action: { do: "read", url: "https://magaza.test/ssd", question: "en ucuz?" } }) + "\n```",
    { action: { do: "done", answer: "En ucuz: SSD B — 1.899 TL", links: [{ title: "SSD B", url: "https://magaza.test/ssd" }, { title: "kötü", url: "javascript:alert(1)" }] } },
  ]);
  const msg = h.agent.start("En ucuz 1 TB SSD'yi bul");
  assert.match(msg, /araştırma modu/);
  await until(h.agent);
  assert.equal(h.agent.status_, "done");
  assert.deepEqual(h.calls, [["search", "1 TB SSD fiyat"], ["read", "https://magaza.test/ssd", "en ucuz?"]]);
  assert.deepEqual(h.agent.links, [{ title: "SSD B", url: "https://magaza.test/ssd" }]);
  assert.ok(h.agent.sources.includes("https://magaza.test/ssd"));
  // arama sonucu sonraki adımda modele gider
  assert.match(h.seen[1][1].text, /SSD B 1\.899 TL/);
  const final = h.events.filter((e) => e.type === "assistant_message").at(-1);
  assert.equal(final.session, "webagent");
  assert.match(final.text, /^✅ Web ajanı: En ucuz: SSD B — 1\.899 TL\n\n- SSD B: https:\/\/magaza\.test\/ssd$/);
  const steps = h.events.filter((e) => e.type === "web_agent_step");
  assert.equal(steps.length, 3);
  assert.ok(steps.every((e) => e.local));
  assert.ok(h.events.some((e) => e.type === "web_agent_state" && e.local && e.active && e.status === "running"));
  assert.ok(h.events.at(-1).type === "web_agent_state" && !h.events.at(-1).active);
});

test("soru sorar, cevabı bekler ve devam eder; tekrarlanan aramayı engeller", async () => {
  const h = harness([
    { action: { do: "ask", question: "Hangi şehir?" } },
    { action: { do: "search", query: "hava" } },
    { action: { do: "search", query: "Hava " } },
    { action: { do: "done", answer: "İzmir 24°C" } },
  ]);
  h.agent.start("hava nasıl");
  for (let i = 0; i < 100 && h.agent.status_ !== "need_user"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(h.agent.question, "Hangi şehir?");
  assert.ok(h.events.some((e) => e.type === "assistant_message" && /soruyor: Hangi şehir/.test(e.text)));
  h.agent.hint("İzmir");
  await until(h.agent);
  assert.equal(h.agent.result, "İzmir 24°C");
  assert.match(h.seen[1][1].text, /İzmir/);
  assert.equal(h.calls.filter((c) => c[0] === "search").length, 1);
  assert.match(h.seen[3][1].text, /ZATEN YAPTIN/);
});

test("geçersiz yanıtı düzeltir, adım sınırında durur, durdurulabilir", async () => {
  const h = harness(["merhaba", ...Array.from({ length: 12 }, (_, i) => ({ action: { do: "search", query: "q" + i } }))]);
  h.agent.start("sonsuz");
  await until(h.agent);
  assert.equal(h.agent.status_, "stuck");
  assert.match(h.seen[1][1].text, /geçersizdi/);
  assert.match(h.seen.at(-1)[1].text, /SON ADIM/);

  let release;
  const slow = harness([{ action: { do: "search", query: "yavaş" } }], { search: (q, signal) => new Promise((ok, no) => { release = ok; signal.addEventListener("abort", () => no(Object.assign(new Error("abort"), { name: "AbortError" }))); }) });
  slow.agent.start("bekle");
  for (let i = 0; i < 50 && !release; i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(slow.agent.active);
  assert.match(slow.agent.stop("test"), /durdu/);
  await until(slow.agent);
  assert.equal(slow.agent.status_, "stopped");
  assert.ok(!slow.events.some((e) => e.type === "assistant_message"));
});

test("parseStep doğrular, describeStep okunur", () => {
  assert.equal(parseStep('{"action":{"do":"google","query":"x"}}').action.do, "search");
  assert.equal(parseStep('{"do":"open","url":"https://a.test"}').action.do, "read");
  for (const bad of ["selam", '{"action":{"do":"tıkla"}}', '{"action":{"do":"read","url":"a.test"}}', '{"action":{"do":"search"}}']) assert.throws(() => parseStep(bad));
  assert.equal(describeStep({ do: "read", url: "https://www.ornek.com/urun/1" }), "oku: www.ornek.com/urun/1");
});
