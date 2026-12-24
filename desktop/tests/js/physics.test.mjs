// Fizik simülatörü: RK4 sayısal sonuçlar kapalı formüllerle örtüşmeli.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../../jarvis/ui/static/js/science/physics.js";

const rel = (a, b, tol) => assert.ok(Math.abs(a - b) <= Math.abs(b) * tol + 1e-9, `${a} ≈ ${b} (±%${tol * 100})`);
const get = (rows, label) => rows.find((r) => r[0] === label)?.[1];

test("eğik atış: menzil v²sin2θ/g, uçuş süresi, tepe", () => {
  const r = P.simulate("projectile", { v0: 20, angle: 30, g: 9.81 });
  rel(get(r.analytic.rows, "Menzil"), (400 * Math.sin(Math.PI / 3)) / 9.81, 1e-12);
  rel(get(r.measured, "Menzil"), get(r.analytic.rows, "Menzil"), 1e-3);
  rel(get(r.measured, "Uçuş süresi"), get(r.analytic.rows, "Uçuş süresi"), 1e-3);
  rel(get(r.measured, "En yüksek nokta"), get(r.analytic.rows, "En yüksek nokta"), 1e-3);
  const d = P.simulate("projectile", { v0: 20, angle: 30, drag: 0.05 });
  assert.ok(get(d.measured, "Menzil") < get(d.analytic.rows, "Menzil") * 0.9, "hava direnci menzili kısaltmalı");
});

test("sarkaç: büyük açıda kesin periyot (AGM), küçük açıda 2π√(L/g)", () => {
  for (const th of [5, 60, 150]) {
    const r = P.simulate("pendulum", { L: 1.5, theta0: th });
    rel(get(r.measured, "Periyot (kesin)"), get(r.analytic.rows, "Periyot (kesin)"), 2e-3);
  }
  const small = P.PRESETS.pendulum.analytic(P.normalizeParams("pendulum", { L: 1, theta0: 2, g: 9.81 }));
  rel(get(small.rows, "Periyot (kesin)"), 2 * Math.PI * Math.sqrt(1 / 9.81), 1e-3);
});

test("yay, yörünge (Kepler), eğik düzlem, çarpışma", () => {
  const s = P.simulate("spring", { m: 2, k: 50, x0: 0.2 });
  rel(get(s.measured, "Periyot"), 2 * Math.PI * Math.sqrt(2 / 50), 3e-3);
  const o = P.simulate("orbit", { r0: 1, vf: 0.8 });
  rel(get(o.measured, "Periyot"), get(o.analytic.rows, "Periyot"), 3e-3);
  rel(P.simulate("orbit", { r0: 4, vf: 1 }).analytic.rows[0][1], 8, 1e-9);   // T² = a³ → 4 AU'da 8 yıl
  const i = P.simulate("incline", { angle: 30, mu: 0.2, L: 5 });
  rel(get(i.measured, "Aşağı varış süresi"), get(i.analytic.rows, "Aşağı varış süresi"), 2e-3);
  assert.match(P.describe("incline", { angle: 10, mu: 0.5 }), /sürtünme kaymayı engelliyor/);
  const c = P.simulate("collision", { m1: 1, v1: 3, m2: 1, v2: 0, e: 1 });
  rel(get(c.measured, "Son hız 2"), 3, 1e-9);   // eşit kütle esnek: hızlar takas
  const c2 = P.PRESETS.collision.analytic(P.normalizeParams("collision", { m1: 2, v1: 4, m2: 1, v2: -2, e: 0 }));
  rel(c2.u1, c2.u2, 1e-12);
  rel(get(c2.rows, "Toplam momentum"), 6, 1e-12);
});

test("parametreler sınırlanır; metinden sahne tahmini", () => {
  assert.equal(P.normalizeParams("projectile", { v0: 9999, angle: -5 }).v0, 100);
  assert.equal(P.normalizeParams("projectile", { angle: -5 }).angle, 0);
  assert.throws(() => P.normalizeParams("warp", {}), /Bilinmeyen sahne/);
  assert.equal(P.guessKind("Sarkacın periyodu ne olur"), "pendulum");
  assert.equal(P.guessKind("dünya güneş yörüngesi"), "orbit");
  assert.equal(P.guessKind("iki bilardo topu çarpışma"), "collision");
});
