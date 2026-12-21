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
