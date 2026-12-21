import test from "node:test";
import assert from "node:assert/strict";

import { OVERPASS_CACHE_FRESH_MS, OVERPASS_CACHE_MAX_ENTRIES, overpassRequest, snapToGrid } from "../src/osm.js";
import { distanceMeters } from "../src/geo.js";

/** CacheStorage minimal en mémoire, ordre d'insertion conservé comme la Cache API. */
function memoryCaches() {
  const entries = new Map();
  const store = {
    match: async (key) => entries.get(key)?.clone() ?? undefined,
    put: async (key, response) => { entries.delete(key); entries.set(key, response); },
    keys: async () => [...entries.keys()],
    delete: async (key) => entries.delete(key)
  };
  return { entries, open: async () => store };
}

const ok = (data) => async () => ({ ok: true, json: async () => data });
const down = async () => ({ ok: false, status: 504, json: async () => ({}) });

test("Overpass en cache : réponse récente servie sans réseau, ancienne en secours seulement", async () => {
  const cacheStorage = memoryCaches();
  let clock = 1_000_000;
  const now = () => clock;
  let calls = 0;
  const counting = async () => { calls += 1; return { ok: true, json: async () => ({ elements: [{ id: calls }] }) }; };
  const first = await overpassRequest("q1", { fetchImpl: counting, cacheStorage, now });
  assert.equal(calls, 1);
  assert.deepEqual(await overpassRequest("q1", { fetchImpl: counting, cacheStorage, now }), first, "réponse en cache");
  assert.equal(calls, 1);
  // Au-delà de 7 jours : on redemande, et on garde l'ancienne si Overpass tombe.
  clock += OVERPASS_CACHE_FRESH_MS + 1;
  const stale = await overpassRequest("q1", { fetchImpl: down, cacheStorage, now });
  assert.deepEqual(stale, first);
  const fresh = await overpassRequest("q1", { fetchImpl: counting, cacheStorage, now });
  assert.deepEqual(fresh, { elements: [{ id: 2 }] });
  // Sans cache ni réseau : erreur claire.
  await assert.rejects(overpassRequest("q2", { fetchImpl: down, cacheStorage: null, now }), /Overpass indisponible/);
});

test("Overpass en cache : nombre d'entrées borné, les plus anciennes partent", async () => {
  const cacheStorage = memoryCaches();
  for (let index = 0; index < OVERPASS_CACHE_MAX_ENTRIES + 4; index += 1) {
    await overpassRequest(`query-${index}`, { fetchImpl: ok({ index }), cacheStorage });
  }
  assert.equal(cacheStorage.entries.size, OVERPASS_CACHE_MAX_ENTRIES);
  assert.deepEqual(await overpassRequest("query-19", { fetchImpl: down, cacheStorage }), { index: 19 });
});

test("centre arrondi à 100 m : même quartier, même requête", () => {
  const a = snapToGrid({ lat: 43.29651, lng: 5.36981 });
  const b = snapToGrid({ lat: 43.29653, lng: 5.36984 });
  assert.deepEqual(a, b);
  assert.ok(distanceMeters(a, { lat: 43.29651, lng: 5.36981 }) <= 71);
});
