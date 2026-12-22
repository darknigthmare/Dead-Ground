import test from "node:test";
import assert from "node:assert/strict";
import { lookAhead, placeTile, streamingTiles, tileBounds, tileOf } from "../src/streaming.js";
import { buildingMesh, buildTileQuery, lodBuildings, simplifyFootprint } from "../src/buildings.js";
import { boundsDistance, chunkVisible, meshBounds, mul4 } from "../src/immersive-gl.js";
import { cameraClipMatrix, immersiveCamera } from "../src/perspective.js";
import { distanceMeters, latLngFromLocalMeters, localMeters } from "../src/geo.js";

const MARSEILLE = { lat: 43.2965, lng: 5.3698 };

test("tuiles : grille fixe, le point est dans sa tuile, côté proche de 700 m", () => {
  const tile = tileOf(MARSEILLE);
  const bounds = tileBounds(tile.iy, tile.ix);
  assert.ok(MARSEILLE.lat >= bounds.south && MARSEILLE.lat < bounds.north);
  assert.ok(MARSEILLE.lng >= bounds.west && MARSEILLE.lng < bounds.east);
  const width = distanceMeters({ lat: bounds.center.lat, lng: bounds.west }, { lat: bounds.center.lat, lng: bounds.east });
  const height = distanceMeters({ lat: bounds.south, lng: bounds.center.lng }, { lat: bounds.north, lng: bounds.center.lng });
  assert.ok(Math.abs(width - 700) < 5 && Math.abs(height - 700) < 5);
  // Un pas de quelques mètres ne change pas de tuile ; la clé est stable.
  assert.equal(tileOf(latLngFromLocalMeters(MARSEILLE, 0.5, 0.5)).key, tile.key);
  assert.match(buildTileQuery(bounds), /way\["building"\]\([\d.,-]+\);out tags geom/);
});

test("streaming : tuiles proches d'abord, couverture du rayon, anticipation de la marche", () => {
  const tiles = streamingTiles(MARSEILLE, 900);
  assert.equal(tiles[0].key, tileOf(MARSEILLE).key, "la tuile du survivant passe en premier");
  for (let i = 1; i < tiles.length; i += 1) assert.ok(tiles[i].priority >= tiles[i - 1].priority);
  assert.equal(new Set(tiles.map((tile) => tile.key)).size, tiles.length);
  // Tout point du disque appartient à une tuile demandée.
  const keys = new Set(tiles.map((tile) => tile.key));
  for (let angle = 0; angle < 360; angle += 30) {
    for (const r of [200, 600, 880]) {
      const point = latLngFromLocalMeters(MARSEILLE, r * Math.cos((angle * Math.PI) / 180), r * Math.sin((angle * Math.PI) / 180));
      assert.ok(keys.has(tileOf(point).key), `${angle}° à ${r} m`);
    }
  }
  assert.ok(tiles.length <= 16);
  // En marchant vers l'est, les tuiles de l'est passent devant celles de l'ouest.
  const ahead = lookAhead(MARSEILLE, latLngFromLocalMeters(MARSEILLE, 40, 0));
  assert.ok(ahead.x > 399 && Math.abs(ahead.y) < 1);
  const order = streamingTiles(MARSEILLE, 900, ahead);
  const east = order.findIndex((tile) => localMeters(MARSEILLE, tile.bounds.center).x > 500);
  const west = order.findIndex((tile) => localMeters(MARSEILLE, tile.bounds.center).x < -500);
  assert.ok(east >= 0 && west >= 0 && east < west);
  assert.ok(order.length >= tiles.length, "les tuiles devant s'ajoutent");
  assert.equal(lookAhead(MARSEILLE, MARSEILLE), null);
  assert.equal(lookAhead(null, MARSEILLE), null);
});

test("chaque bâtiment n'appartient qu'à une tuile, replacé autour de l'origine", () => {
  const bounds = tileBounds(tileOf(MARSEILLE).iy, tileOf(MARSEILLE).ix);
  const make = (id, x, y) => ({ id, center: { x, y }, footprint: [{ x: x - 5, y: y - 5 }, { x: x + 5, y: y - 5 }, { x: x + 5, y: y + 5 }, { x: x - 5, y: y + 5 }], height: 10, base: 0 });
  const inside = make(1, 10, 20);
  const outside = make(2, 400, 0);
  const placed = placeTile([inside, outside], bounds, MARSEILLE);
  assert.deepEqual(placed.map((building) => building.id), [1]);
  const offset = localMeters(MARSEILLE, bounds.center);
  assert.ok(Math.abs(placed[0].center.x - (10 + offset.x)) < 1e-9);
  assert.ok(Math.abs(placed[0].footprint[0].y - (15 + offset.y)) < 1e-9);
  assert.equal(inside.center.x, 10, "les données de la tuile ne sont pas modifiées");
});

test("détail lointain : petits bâtiments bas retirés, emprises allégées", () => {
  const dense = [];
  for (let i = 0; i < 40; i += 1) dense.push({ x: i, y: 0 });
  dense.push({ x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 });
  const simple = simplifyFootprint(dense);
  assert.equal(simple.length, 4, "les sommets alignés disparaissent");
  const small = { id: 1, footprint: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], center: { x: 4, y: 4 }, height: 4, base: 0 };
  const tower = { ...small, id: 2, height: 40 };
  const big = { id: 3, footprint: dense, center: { x: 20, y: 10 }, height: 8, base: 0 };
  const lod = lodBuildings([small, tower, big]);
  assert.deepEqual(lod.map((building) => building.id), [2, 3]);
  const flat = () => 0;
  assert.ok(buildingMesh(lod, flat).length < buildingMesh([small, tower, big], flat).length / 3);
});

test("élimination : un morceau derrière la caméra ou hors champ n'est pas dessiné", () => {
  const camera = immersiveCamera(1440, 1000, 3);
  const cam = cameraClipMatrix(camera);
  // Repère des volumes = pixels du sol (modèle identité, 1 m = 1 px pour le test).
  const model = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, camera.anchorX, camera.anchorY, 0, 1]);
  const m = mul4(cam, model);
  // Devant le survivant (vers le haut de l'écran : gy décroît).
  assert.ok(chunkVisible(m, [-20, -200, 0, 20, -100, 30]));
  // Loin derrière la caméra.
  assert.equal(chunkVisible(m, [-20, 4000, 0, 20, 4100, 30]), false);
  // Très loin sur le côté.
  assert.equal(chunkVisible(m, [50000, -300, 0, 50100, -200, 30]), false);
  assert.equal(chunkVisible(m, meshBounds(new Float32Array(0))), false);
  const bounds = meshBounds(buildingMesh([{ id: 1, footprint: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }], center: { x: 5, y: 3 }, height: 12, base: 0 }], () => 100, { detail: false }));
  assert.deepEqual(bounds, [0, 0, 100, 10, 6, 112]);
  assert.equal(boundsDistance(bounds, [5, 3]), 0);
  assert.equal(boundsDistance(bounds, [13, 10]), 5);
});
