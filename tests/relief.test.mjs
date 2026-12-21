import test from "node:test";
import assert from "node:assert/strict";
import { sampleGrid, terrariumElevation, tileCoordinate } from "../src/elevation.js";
import {
  buildBuildingsQuery,
  buildingHeights,
  buildingMesh,
  buildingsNeedRefresh,
  parseBuildings,
  signedArea,
  triangulate
} from "../src/buildings.js";
import { terrainGrid, TERRAIN_COLUMNS, TERRAIN_ROWS } from "../src/immersive-gl.js";

test("Terrarium : décodage exact des altitudes", () => {
  assert.equal(terrariumElevation(128, 0, 0), 0);
  assert.equal(terrariumElevation(128, 250, 128), 250.5);
  assert.equal(terrariumElevation(127, 246, 0), -10);
});

test("dalles et échantillonnage bilinéaire", () => {
  const point = tileCoordinate({ lat: 0, lng: 0 }, 13);
  assert.equal(point.x, 4096);
  assert.ok(Math.abs(point.y - 4096) < 1e-6);
  const grid = new Float32Array([0, 10, 20, 30]);
  assert.equal(sampleGrid(grid, 2, 0, 0), 0);
  assert.equal(sampleGrid(grid, 2, 0.5, 0), 5);
  assert.equal(sampleGrid(grid, 2, 0.5, 0.5), 15);
});

test("hauteurs réelles des bâtiments : height, niveaux, base, type par défaut", () => {
  assert.equal(buildingHeights({ building: "yes", height: "24 m" }).height, 24);
  assert.ok(Math.abs(buildingHeights({ building: "apartments", "building:levels": "5" }).height - 16.3) < 1e-9);
  assert.equal(buildingHeights({ building: "house" }).height, 7);
  assert.equal(buildingHeights({ building: "church" }).height, 18);
  assert.equal(buildingHeights({ building: "yes" }).height, 8);
  const raised = buildingHeights({ building: "yes", height: "12", min_height: "4" });
  assert.equal(raised.base, 4);
  assert.equal(raised.height, 12);
});

const origin = { lat: 45.75, lng: 4.85 };
const square = (id, lat, lng, size, tags = {}) => ({
  type: "way", id, tags: { building: "yes", ...tags },
  geometry: [[0, 0], [0, size], [size, size], [size, 0], [0, 0]].map(([a, b]) => ({ lat: lat + a, lon: lng + b }))
});

test("emprises OSM converties en mètres, orientées, triées et filtrées", () => {
  const response = { elements: [
    square(1, 45.751, 4.85, 0.0002),
    square(2, 45.7502, 4.8501, 0.0001, { height: "30" }),
    square(3, 45.75, 4.85, 0.0000001),
    { type: "node", id: 4, lat: 45.75, lon: 4.85, tags: { building: "yes" } },
    square(5, 45.75, 4.85, 0.0001, { building: "no" })
  ] };
  const buildings = parseBuildings(response, origin);
  assert.deepEqual(buildings.map((b) => b.id), [2, 1]);
  assert.equal(buildings[0].height, 30);
  assert.ok(signedArea(buildings[0].footprint) > 0, "sens trigonométrique");
  assert.equal(buildings[0].footprint.length, 4, "anneau fermé dédoublonné");
  const side = Math.hypot(buildings[1].footprint[1].x - buildings[1].footprint[0].x, buildings[1].footprint[1].y - buildings[1].footprint[0].y);
  assert.ok(side > 15 && side < 23, `côté ≈ 22 m ou 15,6 m, obtenu ${side}`);
  assert.match(buildBuildingsQuery(origin), /way\["building"\]\(around:900,45\.750000,4\.850000\);out tags geom/);
});

test("triangulation en oreilles d'un polygone concave : aire conservée", () => {
  const shape = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 5, y: 4 }, { x: 0, y: 10 }];
  const triangles = triangulate(shape);
  assert.equal(triangles.length, 9);
  let area = 0;
  for (let i = 0; i < triangles.length; i += 3) area += signedArea([shape[triangles[i]], shape[triangles[i + 1]], shape[triangles[i + 2]]]);
  assert.ok(Math.abs(area - signedArea(shape)) < 1e-9);
});

test("maillage 3D : murs extérieurs, toit à la hauteur réelle posé sur le relief", () => {
  const [building] = parseBuildings({ elements: [square(9, 45.7501, 4.8501, 0.0001, { height: "20" })] }, origin);
  const mesh = buildingMesh([building], () => 170);
  const stride = 9;
  const vertices = mesh.length / stride;
  assert.equal(vertices, 4 * 6 + 6);
  const zs = [...Array(vertices).keys()].map((i) => mesh[i * stride + 2]);
  assert.equal(Math.min(...zs), 170);
  assert.equal(Math.max(...zs), 190);
  // Normale du premier mur orientée vers l'extérieur du centre.
  const nx = mesh[3];
  const ny = mesh[4];
  const midX = (mesh[0] + mesh[stride]) / 2 - building.center.x;
  const midY = (mesh[1] + mesh[stride + 1]) / 2 - building.center.y;
  assert.ok(nx * midX + ny * midY > 0);
});

test("rechargement des bâtiments seulement après un vrai déplacement", () => {
  assert.equal(buildingsNeedRefresh(null, origin), true);
  assert.equal(buildingsNeedRefresh(origin, { lat: 45.7501, lng: 4.85 }), false);
  assert.equal(buildingsNeedRefresh(origin, { lat: 45.755, lng: 4.85 }), true);
});

test("grille du relief : hauteurs échantillonnées, ombrage neutre sur terrain plat", () => {
  const flat = terrainGrid(1000, 600, () => 0, { x: -0.4, y: 0.5, z: 0.7 });
  assert.equal(flat.length, TERRAIN_COLUMNS * TERRAIN_ROWS * 6 * 6);
  for (let i = 0; i < flat.length; i += 6) {
    assert.equal(flat[i + 2], 0);
    assert.ok(Math.abs(flat[i + 5] - 1) < 1e-9);
  }
  const slope = terrainGrid(1000, 600, (gx) => gx * 0.3, { x: -0.6, y: 0, z: 0.8 });
  const shades = new Set();
  for (let i = 0; i < slope.length; i += 6) shades.add(Number(slope[i + 5].toFixed(3)));
  assert.ok(Math.max(...shades) > 1.05, "un versant face à la lumière s'éclaire");
});
