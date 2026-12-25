import test from "node:test";
import assert from "node:assert/strict";

import { distanceMeters } from "../src/geo.js";
import { migrateState, sanitizeGoogleContentForStorage, validateMigratedState } from "../src/migrations.js";
import {
  buildOverpassQuery,
  metersPerTilePixel,
  normalizeOsmPlaces,
  osmPoiType,
  parseNominatimResult,
  tileUrl,
  tileZoomForScale,
  worldPixel
} from "../src/osm.js";
import { createInitialState } from "../src/world.js";

const start = { lat: 43.2965, lng: 5.3698 };

function element(id, tags, bearingDeg, distance) {
  const rad = (bearingDeg * Math.PI) / 180;
  return {
    type: "node",
    id,
    lat: start.lat + (Math.cos(rad) * distance) / 111320,
    lon: start.lng + (Math.sin(rad) * distance) / (111320 * Math.cos((start.lat * Math.PI) / 180)),
    tags
  };
}

test("la projection Web Mercator place les tuiles connues et suit l'échelle affichée", () => {
  const origin = worldPixel({ lat: 0, lng: 0 }, 1);
  assert.deepEqual(origin, { x: 256, y: 256 });
  const paris = worldPixel({ lat: 48.8566, lng: 2.3522 }, 12);
  assert.equal(Math.floor(paris.x / 256), 2074);
  assert.equal(Math.floor(paris.y / 256), 1409);
  assert.equal(tileUrl(12, 2074, 1409), "https://tile.openstreetmap.org/12/2074/1409.png");

  for (const ppm of [0.5, 1.36, 2.04]) {
    const zoom = tileZoomForScale(start.lat, ppm);
    const ratio = ppm * metersPerTilePixel(start.lat, zoom);
    assert.ok(ratio > 0.7 && ratio < 1.42, `tuile z${zoom} affichée à ×${ratio}`);
  }
  assert.equal(tileZoomForScale(start.lat, 1000), 19);
});

test("les étiquettes OSM donnent des types de lieux cohérents et la requête reste bornée", () => {
  assert.equal(osmPoiType({ amenity: "pharmacy" }), "pharmacy");
  assert.equal(osmPoiType({ shop: "supermarket" }), "market");
  assert.equal(osmPoiType({ amenity: "fuel" }), "fuel");
  assert.equal(osmPoiType({ amenity: "bench" }), null);
  const query = buildOverpassQuery(start, 1500, 80);
  assert.match(query, /^\[out:json\]\[timeout:20\];/);
  assert.match(query, /around:1500,43\.296500,5\.369800/);
  assert.match(query, /out center 80;$/);
});

test("les lieux Overpass deviennent des objectifs réels variés, nommés et dédoublonnés", () => {
  const response = {
    elements: [
      element(1, { shop: "supermarket", name: "Marché du Port" }, 10, 300),
      element(2, { shop: "convenience" }, 40, 200),
      element(3, { amenity: "pharmacy", name: "Pharmacie Centrale" }, 90, 900),
      element(4, { amenity: "fuel" }, 180, 1200),
      element(5, { amenity: "pharmacy" }, 90, 905),
      element(6, { amenity: "bench" }, 0, 150),
      element(7, { amenity: "school" }, 270, 40),
      { type: "way", id: 8, center: { lat: start.lat + 0.004, lon: start.lng }, tags: { amenity: "police" } }
    ]
  };
  const places = normalizeOsmPlaces(response, start, { maxCount: 10 });
  const types = places.map((place) => place.type);
  assert.deepEqual([...types].sort(), ["fuel", "market", "market", "pharmacy", "police"]);
  assert.ok(places.every((place) => place.source === "openstreetmap" && place.realPlace));
  assert.ok(places.some((place) => place.name === "Supérette pillée — Marché du Port"));
  assert.ok(places.some((place) => place.osmId === "way/8"));
  for (let index = 1; index < places.length; index += 1) {
    assert.ok(distanceMeters(start, places[index - 1].pos) <= distanceMeters(start, places[index].pos));
  }
});

test("Nominatim renvoie la position au format des adaptateurs", () => {
  assert.deepEqual(parseNominatimResult([{ lat: "43.3", lon: "5.4", display_name: "Marseille" }]), {
    position: { lat: 43.3, lng: 5.4 },
    label: "Marseille"
  });
  assert.equal(parseNominatimResult([]), null);
});

test("les lieux OSM survivent à la sauvegarde sans être traités comme des lieux Google", () => {
  const realPois = normalizeOsmPlaces({
    elements: [element(11, { amenity: "pharmacy", name: "Pharmacie du Port" }, 45, 350)]
  }, start);
  const state = createInitialState({ start, difficultyId: "normal", seed: 99, realPois });
  assert.equal(state.worldSource, "hybrid-openstreetmap");
  const stored = sanitizeGoogleContentForStorage(JSON.parse(JSON.stringify(state)), Date.now() + 90 * 24 * 3600 * 1000);
  const restored = migrateState(stored);
  assert.equal(validateMigratedState(restored), true);
  const poi = restored.pois.find((item) => item.osmId === "node/11");
  assert.ok(poi, "lieu OSM conservé");
  assert.equal(poi.source, "openstreetmap");
  assert.equal(poi.realPlace, true);
  assert.equal(poi.type, "pharmacy");
  assert.equal(poi.name, "Pharmacie — Pharmacie du Port");
  assert.equal(poi.placeId, null);
  assert.equal(restored.worldSource, "hybrid-openstreetmap");
});

test("Overpass bascule sur le miroir quand l'instance principale échoue", async () => {
  const { searchOverpassPlaces, OVERPASS_URLS } = await import("../src/osm.js");
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === OVERPASS_URLS[0]) throw new TypeError("connexion réinitialisée");
    return { ok: true, json: async () => ({ elements: [] }) };
  };
  assert.deepEqual(await searchOverpassPlaces(start, { fetchImpl }), { elements: [] });
  assert.deepEqual(calls, OVERPASS_URLS.slice(0, 2));
});
