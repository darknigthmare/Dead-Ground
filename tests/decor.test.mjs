import test from "node:test";
import assert from "node:assert/strict";

import { DECOR_CELL_METERS, DECOR_CHANCE, DECOR_KINDS, decorAt } from "../src/decor.js";

test("les décors sont déterministes, dans leur cellule et de densité modérée", () => {
  assert.deepEqual(decorAt(42, 3, -7), decorAt(42, 3, -7));
  let placed = 0;
  const kinds = new Set();
  for (let cx = -30; cx < 30; cx += 1) {
    for (let cy = -30; cy < 30; cy += 1) {
      const decor = decorAt(1234, cx, cy);
      if (!decor) continue;
      placed += 1;
      kinds.add(decor.kind);
      assert.ok(decor.x >= cx * DECOR_CELL_METERS && decor.x < (cx + 1) * DECOR_CELL_METERS);
      assert.ok(decor.y >= cy * DECOR_CELL_METERS && decor.y < (cy + 1) * DECOR_CELL_METERS);
      assert.ok(decor.rotation >= 0 && decor.rotation <= Math.PI * 2);
    }
  }
  const ratio = placed / 3600;
  assert.ok(Math.abs(ratio - DECOR_CHANCE) < 0.05, `densité ${ratio}`);
  assert.equal(kinds.size, DECOR_KINDS.length);
  assert.notDeepEqual(
    [0, 1, 2, 3, 4, 5].map((cx) => decorAt(1, cx, 0)?.kind ?? null),
    [0, 1, 2, 3, 4, 5].map((cx) => decorAt(2, cx, 0)?.kind ?? null)
  );
});
