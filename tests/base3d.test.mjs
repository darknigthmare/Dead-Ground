import test from "node:test";
import assert from "node:assert/strict";

import { BASE_3D_STRUCTURES, baseKey, baseParts, METAL, WOOD } from "../src/base3d.js";
import { buildingMesh, signedArea } from "../src/buildings.js";

const pos = { lat: 43.2965, lng: 5.3698 };
const base = (overrides = {}) => ({ pos, radius: 34, wallHealth: 0, wallMaxHealth: 0, structures: {}, ...overrides });

test("base 3D : conteneur seul sans palissade, puis pieux à 34 m avec une porte au sud", () => {
  assert.equal(baseParts(base(), pos).length, 1);
  const parts = baseParts(base({ structures: { wall: 1 }, wallHealth: 100, wallMaxHealth: 100 }), pos);
  const stakes = parts.filter((part) => part.id <= -100);
  assert.ok(stakes.length > 70 && stakes.length < 86, `pieux : ${stakes.length}`);
  for (const stake of stakes) {
    assert.ok(Math.abs(Math.hypot(stake.center.x, stake.center.y) - 34) < 0.01);
    assert.ok(signedArea(stake.footprint) > 0, "emprise au sens trigonométrique");
    assert.equal(stake.tone, WOOD);
    assert.ok(stake.height >= 1.9 && stake.height <= 2.2);
  }
  // Porte : aucun pieu à moins de 2,4 m du point sud.
  assert.ok(stakes.every((stake) => Math.hypot(stake.center.x, stake.center.y + 34) > 2.4));
  assert.ok(stakes.some((stake) => stake.center.y > 33), "pieux au nord");
});

test("base 3D : la palissade monte avec le niveau et s'ouvre de brèches quand elle s'use", () => {
  const solid = baseParts(base({ structures: { wall: 3 }, wallHealth: 100, wallMaxHealth: 100 }), pos).filter((part) => part.id <= -100);
  assert.ok(Math.max(...solid.map((stake) => stake.height)) > 3.2);
  const worn = baseParts(base({ structures: { wall: 3 }, wallHealth: 10, wallMaxHealth: 100 }), pos).filter((part) => part.id <= -100);
  assert.ok(worn.length < solid.length * 0.7, `${worn.length} / ${solid.length}`);
  assert.notEqual(baseKey(base({ structures: { wall: 3 }, wallHealth: 10, wallMaxHealth: 100 })), baseKey(base({ structures: { wall: 3 }, wallHealth: 100, wallMaxHealth: 100 })));
});

test("base 3D : tours de guet sur les diagonales et abris en tôle, maillage complet", () => {
  const structures = { watchtower: 2, workshop: 1, infirmary: 1, generator: 1, radio: 1, garden: 1 };
  const parts = baseParts(base({ structures }), pos);
  const towers = parts.filter((part) => part.id <= -10 && part.id > -20);
  assert.equal(towers.length, 2);
  // Cabines perchées sur quatre pieds chacune.
  assert.ok(towers.every((tower) => tower.base > 4 && tower.height - tower.base > 2));
  assert.equal(parts.filter((part) => part.id <= -50 && part.id > -60).length, 8);
  // Première tour au sud-est, sur la palissade.
  assert.ok(towers[0].center.x > 20 && towers[0].center.y < -20);
  assert.ok(Math.abs(Math.hypot(towers[0].center.x, towers[0].center.y) - 34) < 0.01);
  assert.equal(parts.filter((part) => part.tone === METAL).length, 5);
  assert.deepEqual([...BASE_3D_STRUCTURES].sort(), ["generator", "infirmary", "radio", "watchtower", "workshop"]);
  const mesh = buildingMesh(parts, () => 12);
  assert.equal(mesh.length % 9, 0);
  // Teinte imposée transmise au nuanceur, sol à 12 m.
  assert.ok(mesh.some((value, index) => index % 9 === 8 && value === METAL));
  assert.equal(Math.min(...mesh.filter((_, index) => index % 9 === 2)), 12);
});
