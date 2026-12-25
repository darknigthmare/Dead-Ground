import test from "node:test";
import assert from "node:assert/strict";

import { nightDarkness } from "../src/renderer.js";

test("l'obscurité suit le cycle jour/nuit avec crépuscule et aube progressifs", () => {
  assert.equal(nightDarkness(12 * 60), 0);
  assert.equal(nightDarkness(23 * 60), 1);
  assert.equal(nightDarkness(3 * 60 + 1440 * 4), 1);
  assert.equal(nightDarkness(19 * 60 + 45), 0.5);
  assert.equal(nightDarkness(6 * 60 + 15), 0.5);
  assert.equal(nightDarkness(7 * 60), 0);
  assert.equal(nightDarkness(-60), 1);
});

test("les corbeaux passent périodiquement, puis le ciel reste vide", async () => {
  const { crowFlight } = await import("../src/renderer.js");
  assert.equal(crowFlight(0).progress, 0);
  assert.ok(crowFlight(7_000).progress > 0.49 && crowFlight(7_000).progress < 0.51);
  assert.equal(crowFlight(20_000), null);
  const a = crowFlight(48_000 * 3 + 1000);
  const b = crowFlight(48_000 * 4 + 1000);
  assert.ok(a && b && a.angle !== b.angle, "chaque passage prend un autre cap");
});
