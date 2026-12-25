// Données OpenStreetMap : tuiles raster, géocodage Nominatim et lieux Overpass.
// Données © contributeurs OpenStreetMap, licence ODbL : l'attribution reste
// visible sur la carte. Les politiques d'usage imposent un trafic modéré :
// tuiles visibles seulement, une recherche d'adresse à la demande, une
// requête Overpass par nouvelle partie.

import { POI_TYPES } from "./constants.js";
import { distanceMeters } from "./geo.js";
import { mulberry32, randomInt, seedFromLocation } from "./rng.js";

export const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_MAX_TILE_ZOOM = 19;
export const OSM_TILE_SIZE = 256;
export const OSM_ATTRIBUTION_HTML =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">contributeurs OpenStreetMap</a>';
export const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
// Instance principale puis miroirs publics listés par le wiki OSM : une
// erreur réseau, un statut HTTP ou une réponse non JSON passent au suivant.
export const OVERPASS_URLS = Object.freeze([
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter"
]);

const EARTH_CIRCUMFERENCE = 40075016.686;

/** Mètres couverts par un pixel de tuile à cette latitude et ce niveau. */
export function metersPerTilePixel(lat, zoom) {
  return (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180)) / (OSM_TILE_SIZE * 2 ** zoom);
}

/** Niveau de tuile le plus proche de l'échelle affichée (pixels écran par mètre). */
export function tileZoomForScale(lat, pixelsPerMeter) {
  const ideal = Math.log2((EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180) * pixelsPerMeter) / OSM_TILE_SIZE);
  return Math.max(1, Math.min(OSM_MAX_TILE_ZOOM, Math.round(ideal)));
}

/** Position en pixels globaux Web Mercator au niveau donné. */
export function worldPixel(position, zoom) {
  const scale = OSM_TILE_SIZE * 2 ** zoom;
  const lat = Math.max(-85.0511, Math.min(85.0511, position.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((position.lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
  };
}

export function tileUrl(z, x, y, template = OSM_TILE_URL) {
  return template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}

// ------------------------------------------------------------------ lieux

/** Correspondance des étiquettes OSM vers les types de lieux du jeu. */
const TAG_TYPES = Object.freeze([
  ["amenity", "pharmacy", "pharmacy"],
  ["shop", "chemist", "pharmacy"],
  ["amenity", "police", "police"],
  ["amenity", "fire_station", "police"],
  ["amenity", "hospital", "clinic"],
  ["amenity", "clinic", "clinic"],
  ["amenity", "doctors", "clinic"],
  ["amenity", "fuel", "fuel"],
  ["shop", "hardware", "hardware"],
  ["shop", "doityourself", "hardware"],
  ["shop", "trade", "hardware"],
  ["shop", "wholesale", "warehouse"],
  ["shop", "supermarket", "market"],
  ["shop", "convenience", "market"],
  ["shop", "greengrocer", "market"],
  ["shop", "bakery", "market"],
  ["amenity", "marketplace", "market"],
  ["amenity", "school", "school"],
  ["amenity", "kindergarten", "school"],
  ["amenity", "college", "school"],
  ["amenity", "university", "school"],
  ["amenity", "shelter", "bunker"],
  ["military", "bunker", "bunker"],
  ["tourism", "hotel", "house"],
  ["tourism", "guest_house", "house"]
]);

export function osmPoiType(tags = {}) {
  for (const [key, value, type] of TAG_TYPES) {
    if (tags[key] === value) return type;
  }
  return null;
}

/** Requête Overpass QL limitée aux catégories utiles autour du point. */
export function buildOverpassQuery(center, radius = 1500, limit = 80) {
  const around = `(around:${Math.round(radius)},${center.lat.toFixed(6)},${center.lng.toFixed(6)})`;
  const byKey = new Map();
  for (const [key, value] of TAG_TYPES) {
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(value);
  }
  const clauses = [...byKey].map(([key, values]) => `nwr["${key}"~"^(${values.join("|")})$"]${around};`);
  return `[out:json][timeout:20];(${clauses.join("")});out center ${limit};`;
}

/**
 * Convertit la réponse Overpass en lieux du jeu, typés selon leurs étiquettes.
 * @param {{ elements?: any[] }} response
 * @param {{ lat: number, lng: number }} origin
 */
export function normalizeOsmPlaces(response, origin, { maxCount = 22 } = {}) {
  const candidates = [];
  for (const element of response?.elements ?? []) {
    const type = osmPoiType(element?.tags);
    const lat = Number(element?.lat ?? element?.center?.lat);
    const lng = Number(element?.lon ?? element?.center?.lon);
    if (!type || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const pos = { lat, lng };
    const distance = distanceMeters(origin, pos);
    if (distance < 70 || distance > 1700) continue;
    const osmId = `${String(element.type ?? "node").slice(0, 8)}/${Math.trunc(Number(element.id) || 0)}`;
    candidates.push({ type, pos, distance, osmId, name: String(element.tags?.name ?? "").trim() });
  }

  // Variété avant proximité : un lieu par type d'abord, puis les plus proches.
  candidates.sort((a, b) => a.distance - b.distance);
  const picked = [];
  const usedTypes = new Set();
  for (const pass of [0, 1]) {
    for (const candidate of candidates) {
      if (picked.length >= maxCount) break;
      if (picked.includes(candidate)) continue;
      if (pass === 0 && usedTypes.has(candidate.type)) continue;
      if (picked.some((item) => item.osmId === candidate.osmId || distanceMeters(item.pos, candidate.pos) < 22)) continue;
      picked.push(candidate);
      usedTypes.add(candidate.type);
    }
  }

  return picked
    .sort((a, b) => a.distance - b.distance)
    .map((candidate, index) => {
      const config = POI_TYPES[candidate.type];
      const random = mulberry32((seedFromLocation(origin) ^ hashString(candidate.osmId)) >>> 0);
      const danger = Math.max(1, Math.min(5, config.danger + randomInt(random, 0, 1)));
      return {
        id: `osm-${candidate.osmId.replace("/", "-")}`,
        type: candidate.type,
        name: candidate.name ? `${config.label} — ${candidate.name.slice(0, 60)}` : `${config.label} — site réel ${index + 1}`,
        pos: candidate.pos,
        danger,
        looted: false,
        discovered: candidate.distance <= 420,
        visited: false,
        currentThreat: danger + randomInt(random, 0, 2),
        lootSeed: Math.floor(random() * 0xffffffff) >>> 0,
        source: "openstreetmap",
        realPlace: true,
        osmId: candidate.osmId,
        outpost: false,
        campaignSignalPart: false,
        signalPartCollected: false,
        vehicleWreck: false,
        missionMarker: null,
        nest: { active: false, strength: 0 }
      };
    });
}

/** Premier résultat Nominatim au format des adaptateurs de carte. */
export function parseNominatimResult(results) {
  const first = Array.isArray(results) ? results[0] : null;
  const lat = Number(first?.lat);
  const lng = Number(first?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { position: { lat, lng }, label: String(first.display_name ?? "").slice(0, 200) };
}

export async function geocodeWithNominatim(query, fetchImpl = globalThis.fetch) {
  const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&limit=1&accept-language=fr&q=${encodeURIComponent(String(query).slice(0, 200))}`;
  const response = await fetchImpl(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Nominatim a répondu ${response.status}.`);
  return parseNominatimResult(await response.json());
}

/**
 * @param {{ lat: number, lng: number }} center
 * @param {{ radius?: number, fetchImpl?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function searchOverpassPlaces(center, { radius = 1500, fetchImpl = globalThis.fetch, signal = undefined } = {}) {
  return overpassRequest(buildOverpassQuery(center, radius), { fetchImpl, signal });
}

// Réponses Overpass gardées sur l'appareil (Cache API, hors cache de l'application) :
// un retour au même endroit ne dépend plus d'Overpass, souvent saturé.
export const OVERPASS_CACHE_NAME = "osm-overpass-v1";
export const OVERPASS_CACHE_FRESH_MS = 7 * 24 * 3600_000;
export const OVERPASS_CACHE_KEEP_MS = 30 * 24 * 3600_000;
export const OVERPASS_CACHE_MAX_ENTRIES = 64;

/** Clé de cache d'une requête (URL fictive, jamais appelée). */
export function overpassCacheKey(query) {
  return `https://overpass.cache.invalid/${hashString(query).toString(36)}-${String(query).length}`;
}

/**
 * Centre arrondi à une grille (100 m par défaut) : les requêtes d'un même
 * quartier sont identiques et retrouvent leur réponse en cache.
 * @param {{ lat: number, lng: number }} center
 */
export function snapToGrid(center, meters = 100) {
  const latStep = meters / 111_320;
  const lat = Math.round(center.lat / latStep) * latStep;
  // Pas en longitude tiré de la latitude arrondie : la grille ne dépend que de la case.
  const lngStep = meters / (111_320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { lat: Number(lat.toFixed(6)), lng: Number((Math.round(center.lng / lngStep) * lngStep).toFixed(6)) };
}

async function openOverpassCache(cacheStorage) {
  try {
    return cacheStorage ? await cacheStorage.open(OVERPASS_CACHE_NAME) : null;
  } catch {
    return null;
  }
}

async function readCached(store, key, now) {
  try {
    const response = store ? await store.match(key) : null;
    if (!response) return null;
    const age = now - Number(response.headers.get("x-cached-at") || 0);
    return { age, data: await response.json() };
  } catch {
    return null;
  }
}

async function writeCached(store, key, data, now) {
  if (!store) return;
  try {
    await store.put(key, new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json", "x-cached-at": String(now) }
    }));
    const keys = await store.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - OVERPASS_CACHE_MAX_ENTRIES))) await store.delete(old);
  } catch {
    // Quota plein ou cache indisponible : le jeu continue sans.
  }
}

/**
 * Requête Overpass QL : réponse récente en cache d'abord (7 jours), sinon
 * l'instance principale puis les miroirs, deux tours ; si tout échoue, une
 * réponse plus ancienne (30 jours au plus) vaut mieux que rien.
 * @param {string} query
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal, cacheStorage?: CacheStorage | null, now?: () => number }} [options]
 */
export async function overpassRequest(query, { fetchImpl = globalThis.fetch, signal = undefined, cacheStorage = globalThis.caches, now = Date.now } = {}) {
  const key = overpassCacheKey(query);
  const store = await openOverpassCache(cacheStorage);
  const cached = await readCached(store, key, now());
  if (cached && cached.age >= 0 && cached.age < OVERPASS_CACHE_FRESH_MS) return cached.data;
  const body = `data=${encodeURIComponent(query)}`;
  let lastError = null;
  for (const [pass, url] of [...OVERPASS_URLS, ...OVERPASS_URLS].entries()) {
    if (pass === OVERPASS_URLS.length) await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal
      });
      if (!response.ok) throw new Error(`Overpass a répondu ${response.status}.`);
      const data = await response.json();
      await writeCached(store, key, data, now());
      return data;
    } catch (error) {
      if (signal?.aborted) throw error;
      lastError = error;
    }
  }
  if (cached && cached.age < OVERPASS_CACHE_KEEP_MS) return cached.data;
  throw new Error(`Overpass indisponible (${lastError?.message ?? "aucune réponse"}).`);
}

function hashString(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
