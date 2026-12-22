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

test("fourgon 3D : garé une fois réparé, sous le survivant quand il conduit, orienté selon son cap", async () => {
  const { vehicleParts, vehicleKey, PAINT, RUBBER } = await import("../src/base3d.js");
  assert.deepEqual(vehicleParts({ vehicle: { repaired: false, pos } }, pos), []);
  const parked = vehicleParts({ vehicle: { repaired: true, active: false, pos, heading: 0 } }, pos);
  assert.equal(parked.length, 11);
  assert.equal(parked.filter((part) => part.tone === PAINT).length, 3, "caisse et deux jerricans");
  assert.equal(parked.filter((part) => part.tone === RUBBER && part.base === 0).length, 4, "quatre roues au sol");
  // Pare-chocs aux deux bouts, galerie posée sur le toit.
  const ends = parked.filter((part) => part.id === -210 || part.id === -211).map((part) => part.center.y);
  assert.ok(Math.max(...ends) > 2.5 && Math.min(...ends) < -2.4);
  assert.equal(parked.find((part) => part.id === -212).base, 2.35);
  // Cap nord : la cabine est devant (au nord) de la caisse.
  assert.ok(parked[1].center.y > parked[0].center.y + 2 && Math.abs(parked[1].center.x) < 1e-9);
  const east = vehicleParts({ vehicle: { repaired: true, active: false, pos, heading: Math.PI / 2 } }, pos);
  assert.ok(east[1].center.x > east[0].center.x + 2);
  const player = { pos: { lat: pos.lat + 0.001, lng: pos.lng } };
  const driving = vehicleParts({ vehicle: { repaired: true, active: true, pos, heading: 0 }, player }, pos);
  assert.ok(driving[0].center.y > 100, "le fourgon suit le survivant");
  assert.notEqual(vehicleKey({ vehicle: { repaired: true, active: true, pos, heading: 0 }, player }), vehicleKey({ vehicle: { repaired: true, active: false, pos, heading: 0 }, player }));
  assert.ok(signedArea(parked[2].footprint) > 0);
});

test("avant-postes 3D : barricade de planches à 7 m, ouverte au sud ; potager en bacs", async () => {
  const { outpostParts } = await import("../src/base3d.js");
  assert.deepEqual(outpostParts([{ id: "a", pos }], pos), []);
  const planks = outpostParts([{ id: "a", pos, outpost: true }, { id: "b", pos: { lat: pos.lat + 0.001, lng: pos.lng }, outpost: true }], pos);
  assert.equal(planks.length, 26);
  const first = planks.slice(0, 13);
  assert.ok(first.every((plank) => Math.abs(Math.hypot(plank.center.x, plank.center.y) - 7) < 0.01 && plank.tone === WOOD));
  assert.ok(first.every((plank) => Math.hypot(plank.center.x, plank.center.y + 7) > 1), "passage au sud");
  const garden = baseParts(base({ structures: { garden: 1 } }), pos).filter((part) => part.id <= -29 && part.id >= -31);
  assert.equal(garden.length, 3);
  assert.notEqual(baseKey(base({ structures: { garden: 1 } })), baseKey(base()));
});

test("décor de rue 3D : épaves, barrières et tentes debout, débris et arbres morts exclus, rien dans un bâtiment", async () => {
  const { decorParts, RUST, CHAR, CONCRETE, CANVAS } = await import("../src/base3d.js");
  const decors = [
    { kind: "car-wreck", x: 0, y: 0, rotation: 0 },
    { kind: "burnt-car", x: 20, y: 0, rotation: 1 },
    { kind: "barricade", x: 40, y: 0, rotation: 0 },
    { kind: "tent", x: 60, y: 0, rotation: 0 },
    { kind: "debris", x: 80, y: 0, rotation: 0 },
    { kind: "dead-tree", x: 100, y: 0, rotation: 0 },
    { kind: "car-wreck", x: 200, y: 200, rotation: 0 }
  ];
  const house = { footprint: [{ x: 190, y: 190 }, { x: 210, y: 190 }, { x: 210, y: 210 }, { x: 190, y: 210 }] };
  const parts = decorParts(decors, [house]);
  const count = (tone) => parts.filter((part) => part.tone === tone).length;
  assert.deepEqual([count(RUST), count(CHAR), count(CONCRETE), count(CANVAS)], [2, 2, 3, 1]);
  assert.ok(parts.every((part) => signedArea(part.footprint) > 0 && part.height > part.base));
  assert.ok(parts.every((part) => part.center.x < 150), "l'épave dans le bâtiment est retirée");
});

test("décor dans un disque : déterministe, hors base et hors lieux", async () => {
  const { decorInDisk, decorZones } = await import("../src/decor.js");
  const { localMeters } = await import("../src/geo.js");
  const state = { base: { pos, radius: 34 }, pois: [{ pos: { lat: pos.lat + 0.002, lng: pos.lng } }] };
  const zones = decorZones(state, localMeters);
  const found = decorInDisk(77, { x: 0, y: 0 }, 500, zones);
  assert.ok(found.length > 10);
  assert.deepEqual(found, decorInDisk(77, { x: 0, y: 0 }, 500, zones));
  const poi = localMeters(pos, state.pois[0].pos);
  assert.ok(found.every((decor) => Math.hypot(decor.x, decor.y) <= 500 && Math.hypot(decor.x, decor.y) >= 59 && Math.hypot(decor.x - poi.x, decor.y - poi.y) >= 38));
});
