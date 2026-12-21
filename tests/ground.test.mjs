import test from "node:test";
import assert from "node:assert/strict";
import { areaKind, buildGroundQuery, insidePolygon, parseGround, roadGroups, roadSurface, treeOf } from "../src/ground.js";

const origin = { lat: 43.2951, lng: 5.374 };
const meters = (x, y) => ({ lat: origin.lat + y / 111320, lon: origin.lng + x / (111320 * Math.cos((origin.lat * Math.PI) / 180)) });

test("requête du sol : voies, surfaces et arbres autour du point, géométrie incluse", () => {
  const query = buildGroundQuery(origin, 500);
  assert.match(query, /^\[out:json\]/);
  assert.match(query, /way\["highway"\]\(around:500,43\.295100,5\.374000\)/);
  assert.match(query, /node\["natural"="tree"\]/);
  assert.match(query, /out tags geom \d+;$/);
});

test("surfaces et revêtements OSM", () => {
  assert.equal(areaKind({ leisure: "park" }), "grass");
  assert.equal(areaKind({ natural: "water" }), "water");
  assert.equal(areaKind({ highway: "pedestrian", area: "yes" }), "paving");
  assert.equal(areaKind({ amenity: "parking" }), "asphalt");
  assert.equal(areaKind({ building: "yes" }), null);
  assert.equal(roadSurface("residential"), "asphalt");
  assert.equal(roadSurface("footway"), "paving");
  assert.equal(roadSurface("track"), "dirt");
});

test("le sol est converti en mètres : voies avec largeur réelle, surfaces, arbres", () => {
  const ground = parseGround({
    elements: [
      { type: "way", id: 1, tags: { highway: "primary", lanes: "4" }, geometry: [meters(0, 0), meters(100, 0)] },
      { type: "way", id: 2, tags: { highway: "residential", width: "7.5" }, geometry: [meters(0, 0), meters(0, 50)] },
      { type: "way", id: 3, tags: { highway: "footway" }, geometry: [meters(5, 5), meters(5, 40)] },
      { type: "way", id: 4, tags: { highway: "service", tunnel: "yes" }, geometry: [meters(0, 0), meters(9, 9)] },
      { type: "way", id: 5, tags: { leisure: "park" }, geometry: [meters(10, 10), meters(40, 10), meters(40, 40), meters(10, 40), meters(10, 10)] },
      { type: "way", id: 6, tags: { highway: "pedestrian", area: "yes" }, geometry: [meters(-30, -30), meters(-10, -30), meters(-10, -10), meters(-30, -10), meters(-30, -30)] },
      { type: "way", id: 7, tags: { natural: "tree_row" }, geometry: [meters(0, -60), meters(36, -60)] },
      { type: "node", id: 8, tags: { natural: "tree", height: "17", leaf_type: "needleleaved" }, ...meters(3, 4) },
      { type: "way", id: 9, tags: { building: "yes" }, geometry: [meters(0, 0), meters(1, 1)] }
    ]
  }, origin);
  const primary = ground.roads.find((road) => road.highway === "primary");
  assert.equal(primary.width, 12.8, "4 voies × 3,2 m");
  assert.ok(Math.abs(primary.points[1].x - 100) < 0.01 && Math.abs(primary.points[1].y) < 0.01);
  assert.equal(ground.roads.find((road) => road.highway === "residential").width, 7.5);
  assert.equal(ground.roads.find((road) => road.highway === "footway").surface, "paving");
  assert.ok(!ground.roads.some((road) => road.highway === "service"), "les tunnels ne sont pas dessinés au sol");
  assert.deepEqual(ground.areas.map((area) => area.kind).sort(), ["grass", "paving"]);
  assert.equal(ground.areas[0].ring.length, 4, "anneau sans point de fermeture dupliqué");
  const row = ground.trees.filter((tree) => Math.abs(tree.y + 60) < 0.01);
  assert.equal(row.length, 5, "un arbre tous les 9 m sur 36 m");
  const tagged = ground.trees.find((tree) => tree.id === 8);
  assert.equal(tagged.height, 17);
  assert.equal(tagged.kind, "pine");
  assert.ok(ground.trees[0] === tagged, "les arbres les plus proches d'abord");
});

test("arbres : hauteur typique variée et stable, bois semés à l'intérieur", () => {
  const a = treeOf(42, 0, 0);
  assert.deepEqual(treeOf(42, 0, 0), a);
  assert.ok(a.height > 6 && a.height < 20);
  const ground = parseGround({ elements: [{ type: "way", id: 77, tags: { natural: "wood" }, geometry: [meters(0, 0), meters(60, 0), meters(60, 60), meters(0, 60), meters(0, 0)] }] }, origin);
  assert.ok(ground.trees.length >= 20 && ground.trees.length <= 60, `${ground.trees.length} arbres`);
  const ring = ground.areas[0].ring;
  assert.ok(ground.trees.every((tree) => insidePolygon(tree.x, tree.y, ring)));
});

test("voies groupées par apparence, les plus larges d'abord, trottoirs et marquage", () => {
  const groups = roadGroups([
    { highway: "footway", surface: "paving", width: 2.2, lanes: 0, points: [] },
    { highway: "primary", surface: "asphalt", width: 10.5, lanes: 2, points: [] },
    { highway: "residential", surface: "asphalt", width: 6.5, lanes: 0, points: [] },
    { highway: "residential", surface: "asphalt", width: 6.4, lanes: 0, points: [] },
    { highway: "service", surface: "asphalt", width: 4, lanes: 0, points: [] }
  ]);
  assert.deepEqual(groups.map((group) => group.width), [10.5, 6.5, 4, 2]);
  assert.equal(groups[1].roads.length, 2);
  assert.ok(groups[0].sidewalk && groups[0].marking);
  assert.ok(groups[1].sidewalk && !groups[1].marking);
  assert.ok(!groups[2].sidewalk, "pas de trottoir le long d'une voie de service");
});
