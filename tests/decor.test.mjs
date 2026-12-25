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

test("les patrouilles des survivants restent dans l'enceinte et marquent des pauses", async () => {
  const { survivorPatrol } = await import("../src/renderer.js");
  let moving = 0;
  let still = 0;
  for (let index = 0; index < 6; index += 1) {
    for (let t = 0; t < 20000; t += 250) {
      const patrol = survivorPatrol(index, t);
      assert.ok(Math.hypot(patrol.x, patrol.y) < 0.75, "dans la palissade");
      assert.ok(Number.isFinite(patrol.heading));
      if (patrol.moving) moving += 1; else still += 1;
    }
  }
  assert.ok(moving > still && still > 0);
});

test("les traces s'espacent, s'effacent avec le temps et repartent après un saut", async () => {
  const { recordTrail } = await import("../src/renderer.js");
  const memory = { key: "", marks: [] };
  const origin = { lat: 45, lng: 5 };
  recordTrail(memory, origin, 0, false, 0);
  recordTrail(memory, { lat: 45.000005, lng: 5 }, 0, false, 100);
  assert.equal(memory.marks.length, 1, "pas trop rapprochés");
  recordTrail(memory, { lat: 45.00003, lng: 5 }, 0, false, 200);
  assert.equal(memory.marks.length, 2);
  recordTrail(memory, { lat: 45.01, lng: 5 }, 0, false, 300);
  assert.equal(memory.marks.length, 1, "un saut de carte efface la piste");
  recordTrail(memory, { lat: 45.01, lng: 5 }, 0, true, 30_000);
  assert.equal(memory.marks.length, 1, "les vieilles traces s'effacent");
  assert.equal(memory.marks[0].tyre, true);
});
