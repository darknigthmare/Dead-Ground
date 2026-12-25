import test from "node:test";
import assert from "node:assert/strict";
import { isOsmWater } from "../src/maps/osm-map.js";

test("l'eau des tuiles OSM est reconnue à sa couleur, pas les parcs ni les routes", () => {
  assert.ok(isOsmWater(170, 211, 223), "eau #aad3df");
  assert.ok(isOsmWater(176, 214, 226), "bord anticrénelé");
  assert.equal(isOsmWater(200, 250, 205), false, "parc");
  assert.equal(isOsmWater(255, 255, 255), false, "route");
  assert.equal(isOsmWater(77, 128, 179), false, "nom écrit sur l'eau");
  assert.equal(isOsmWater(242, 239, 233), false, "fond urbain");
});
