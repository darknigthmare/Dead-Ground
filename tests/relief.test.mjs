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
  const mesh = buildingMesh([building], () => 170, { detail: false });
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

test("toits : pignons des maisons, acrotère et équipements des terrasses, rien sur les pièces imposées", async () => {
  const { roofShape, roofClutter } = await import("../src/buildings.js");
  const rect = (w, d) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
  const house = { id: 3, footprint: rect(12, 8), center: { x: 6, y: 4 }, height: 9, base: 0, kind: "house", roof: null };
  assert.equal(roofShape(house), "gable");
  assert.equal(roofShape({ ...house, roof: "flat" }), "flat");
  assert.equal(roofShape({ ...house, kind: "apartments" }), "flat");
  assert.equal(roofShape({ ...house, kind: "yes", roof: "hipped" }), "gable");
  assert.equal(roofShape({ ...house, tone: -1 }), null);
  const mesh = buildingMesh([house], () => 0);
  const stride = 9;
  let sloped = 0;
  let maxZ = 0;
  for (let i = 0; i < mesh.length; i += stride) {
    if (mesh[i + 5] > 0.3 && mesh[i + 5] < 0.95) sloped += 1;
    maxZ = Math.max(maxZ, mesh[i + 2]);
  }
  assert.equal(sloped, 12, "deux pans de deux triangles");
  assert.equal(maxZ, 9, "faîtage à la hauteur OSM");
  const block = { id: 77, footprint: rect(30, 20), center: { x: 15, y: 10 }, height: 18, base: 0, kind: "apartments", roof: null };
  const clutter = roofClutter(block);
  assert.ok(clutter.length >= 2 && clutter.some((item) => item.tone === -7));
  for (const item of clutter) for (const point of item.footprint) assert.ok(point.x > 0 && point.x < 30 && point.y > 0 && point.y < 20);
  assert.deepEqual(roofClutter(block), clutter, "déterministe");
  const full = buildingMesh([block], () => 0);
  const plain = buildingMesh([block], () => 0, { detail: false });
  assert.ok(full.length > plain.length);
  const part = { id: -1, footprint: rect(6, 2), center: { x: 3, y: 1 }, height: 2.6, base: 0, tone: -2 };
  assert.equal(buildingMesh([part], () => 0).length, buildingMesh([part], () => 0, { detail: false }).length);
});

test("rendu HDR : courbe ACES, miroir de l'eau, brume selon la météo, soleil à l'écran", async () => {
  const { acesFilm, mirrorMatrix, transformPoint, volumeParams, sunScreen } = await import("../src/immersive-gl.js");
  assert.equal(acesFilm(0), 0);
  assert.ok(acesFilm(0.18) > 0.18 && acesFilm(0.18) < 0.3, "gris moyen légèrement relevé");
  assert.ok(acesFilm(8) > 0.95 && acesFilm(8) <= 1, "les hautes lumières s'écrasent sans couper");
  for (let x = 0; x < 4; x += 0.25) assert.ok(acesFilm(x + 0.25) >= acesFilm(x), "croissante");
  const mirrored = transformPoint(mirrorMatrix(2), [5, -3, 10]);
  assert.deepEqual(mirrored, [5, -3, -6], "symétrique par rapport au plan z = 2");
  const rig = { sun: [1, 0.9, 0.8] };
  const clear = volumeParams({ fog: 0, haze: 1 }, rig);
  const fog = volumeParams({ fog: 1, haze: 3 }, rig);
  assert.ok(fog.density > clear.density * 3);
  assert.ok(fog.scatter[0] > clear.scatter[0]);
  assert.deepEqual(volumeParams(null, rig), { density: 0, scatter: [0, 0, 0] });
  // Caméra identité : un soleil droit devant (+z, w = 1) tombe au centre de l'écran.
  const cam = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.equal(sunScreen(cam, [0, 0, 0], [0, 0, -1]), null, "soleil couché");
  const persp = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0]);
  const sun = sunScreen(persp, [0, 0, 0], [0, 0, 1]);
  assert.ok(sun && Math.abs(sun[0] - 0.5) < 1e-6 && Math.abs(sun[1] - 0.5) < 1e-6 && sun[2] > 0);
});
