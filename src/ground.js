/**
 * Sol réel de la vue immersive : rues, trottoirs, parcs, eau et arbres
 * d'OpenStreetMap, en mètres (x est, y nord) autour d'une origine. Le dessin
 * remplace les tuiles près du survivant (net, sans noms de rues géants).
 */
import { localMeters } from "./geo.js";
import { overpassRequest } from "./osm.js";
import { BUILDING_RADIUS, parseOsmNumber, signedArea } from "./buildings.js";

export const MAX_TREES = 700;

/** Largeur de chaussée (m) par type de voie, trottoirs non compris. */
export const ROAD_WIDTH = Object.freeze({
  motorway: 14, trunk: 12, primary: 10.5, secondary: 9, tertiary: 8,
  motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 6, tertiary_link: 6,
  residential: 6.5, unclassified: 6, living_street: 5, service: 4, road: 6,
  pedestrian: 5, footway: 2.2, path: 1.8, cycleway: 2, steps: 2.4, track: 3, bridleway: 2
});

/** Revêtement d'une voie : chaussée (avec trottoirs), dallage piéton ou terre. */
export function roadSurface(highway) {
  if (["pedestrian", "footway", "steps", "cycleway"].includes(highway)) return "paving";
  if (["path", "track", "bridleway"].includes(highway)) return "dirt";
  return "asphalt";
}

const AREA_KIND = Object.freeze({
  landuse: { grass: "grass", meadow: "grass", village_green: "grass", recreation_ground: "grass", cemetery: "grass", allotments: "grass", forest: "wood", orchard: "grass", plaza: "paving", basin: "water", reservoir: "water" },
  leisure: { park: "grass", garden: "grass", pitch: "pitch", playground: "paving", dog_park: "grass", common: "grass" },
  natural: { water: "water", wood: "wood", scrub: "grass", grassland: "grass", heath: "grass", sand: "sand", beach: "sand", bare_rock: "rock" },
  amenity: { parking: "asphalt", marketplace: "paving" }
});

/** Nature d'une surface OSM, ou null si elle n'est pas dessinée. */
export function areaKind(tags = {}) {
  if (tags.highway === "pedestrian" || tags["area:highway"] === "pedestrian") return "paving";
  if (tags.place === "square") return "paving";
  if (tags.waterway === "dock" || tags.waterway === "riverbank") return "water";
  for (const [key, kinds] of Object.entries(AREA_KIND)) {
    const kind = kinds[tags[key]];
    if (kind) return kind;
  }
  return null;
}

/** Requête Overpass : voies, surfaces et arbres autour du point. */
export function buildGroundQuery(center, radius = BUILDING_RADIUS) {
  const around = `(around:${Math.round(radius)},${center.lat.toFixed(6)},${center.lng.toFixed(6)})`;
  return "[out:json][timeout:25];(" +
    `way["highway"]${around};` +
    `way["landuse"~"^(grass|meadow|village_green|recreation_ground|cemetery|allotments|forest|orchard|plaza|basin|reservoir)$"]${around};` +
    `way["leisure"~"^(park|garden|pitch|playground|dog_park|common)$"]${around};` +
    `way["natural"~"^(water|wood|scrub|grassland|heath|sand|beach|bare_rock|tree_row)$"]${around};` +
    `way["amenity"~"^(parking|marketplace)$"]${around};` +
    `way["place"="square"]${around};way["waterway"~"^(dock|riverbank)$"]${around};` +
    `node["natural"="tree"]${around};` +
    ");out tags geom 9000;";
}

function hash(value) {
  let state = (Math.trunc(Number(value) || 0) ^ 0x9e3779b9) >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x45d9f3b) >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x45d9f3b) >>> 0;
  return ((state ^ (state >>> 16)) >>> 0) / 4294967296;
}

/** Arbre : espèce et hauteur réelle (étiquette height, sinon taille typique variée). */
export function treeOf(id, x, y, tags = {}) {
  const roll = hash(id);
  const leaf = tags.leaf_type;
  const kind = tags.leaf_cycle === "deciduous" && roll < 0.12 ? "bare"
    : leaf === "needleleaved" ? "pine"
      : leaf === "broadleaved" ? (roll < 0.06 ? "bare" : "plane")
        : roll < 0.62 ? "plane" : roll < 0.9 ? "pine" : "bare";
  const typical = kind === "plane" ? 13 : kind === "pine" ? 11 : 9;
  const tagged = parseOsmNumber(tags.height);
  const height = tagged > 1 && tagged < 60 ? tagged : typical * (0.75 + hash(id * 7 + 3) * 0.5);
  return { id: Math.trunc(Number(id) || 0), x, y, kind, height };
}

/**
 * Convertit la réponse Overpass en sol : voies (polylignes), surfaces (anneaux)
 * et arbres (isolés, en alignement ou semés dans les bois), en mètres.
 * @param {{ elements?: any[] }} response
 * @param {{ lat: number, lng: number }} origin
 */
export function parseGround(response, origin, { maxTrees = MAX_TREES } = {}) {
  const roads = [];
  const areas = [];
  const trees = [];
  const toLocal = (geometry) => geometry
    .filter((node) => Number.isFinite(Number(node?.lat)) && Number.isFinite(Number(node?.lon)))
    .map((node) => localMeters(origin, { lat: Number(node.lat), lng: Number(node.lon) }));
  for (const element of response?.elements ?? []) {
    const tags = element?.tags ?? {};
    if (element?.type === "node") {
      if (tags.natural === "tree" && Number.isFinite(Number(element.lat)) && Number.isFinite(Number(element.lon))) {
        const point = localMeters(origin, { lat: Number(element.lat), lng: Number(element.lon) });
        trees.push(treeOf(element.id, point.x, point.y, tags));
      }
      continue;
    }
    if (element?.type !== "way" || !Array.isArray(element.geometry)) continue;
    const points = toLocal(element.geometry);
    if (points.length < 2) continue;
    const closed = points.length > 3 && Math.hypot(points[0].x - points.at(-1).x, points[0].y - points.at(-1).y) < 0.01;
    if (tags.natural === "tree_row") {
      // Un arbre tous les 9 m le long de l'alignement.
      let start = 0;
      let next = 0;
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1];
        const b = points[index];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        for (; next <= start + length + 1e-6; next += 9) {
          const t = length ? (next - start) / length : 0;
          trees.push(treeOf(Number(element.id) * 131 + trees.length, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, tags));
        }
        start += length;
      }
      continue;
    }
    // Une voie fermée n'est une surface que si elle est piétonne ou marquée area=yes.
    const kind = closed && (tags.area === "yes" || !tags.highway || tags.highway === "pedestrian" && tags.area !== "no") ? areaKind(tags) : null;
    if (kind) {
      const ring = points.slice(0, -1);
      if (ring.length >= 3 && Math.abs(signedArea(ring)) >= 6) {
        areas.push({ kind, ring });
        if (kind === "wood") trees.push(...scatterTrees(element.id, ring));
        continue;
      }
    }
    const highway = tags.highway;
    if (!highway || ROAD_WIDTH[highway] === undefined || tags.area === "yes") continue;
    if (tags.tunnel === "yes" || tags.layer && Number(tags.layer) < 0) continue;
    const lanes = parseOsmNumber(tags.lanes);
    const tagged = parseOsmNumber(tags.width);
    const width = tagged > 1 && tagged < 40 ? tagged : lanes > 0 && roadSurface(highway) === "asphalt" ? Math.max(ROAD_WIDTH[highway], lanes * 3.2) : ROAD_WIDTH[highway];
    roads.push({ highway, surface: roadSurface(highway), width, lanes: lanes || 0, oneway: tags.oneway === "yes", points });
  }
  trees.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  return { roads, areas, trees: trees.slice(0, maxTrees) };
}

/** Arbres semés de façon stable dans un bois (≈ un pour 120 m², 60 au plus). */
function scatterTrees(id, ring) {
  const xs = ring.map((point) => point.x);
  const ys = ring.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const count = Math.min(60, Math.round(Math.abs(signedArea(ring)) / 120));
  const trees = [];
  for (let index = 0; trees.length < count && index < count * 4; index += 1) {
    const x = minX + hash(Number(id) * 31 + index * 2) * spanX;
    const y = minY + hash(Number(id) * 31 + index * 2 + 1) * spanY;
    if (insidePolygon(x, y, ring)) trees.push(treeOf(Number(id) * 977 + index, x, y, { leaf_type: index % 3 ? "broadleaved" : "needleleaved" }));
  }
  return trees;
}

export function insidePolygon(x, y, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const a = ring[index];
    const b = ring[previous];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Charge le sol réel autour d'un point.
 * @param {{ lat: number, lng: number }} center
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function fetchGround(center, options = {}) {
  const response = await overpassRequest(buildGroundQuery(center), options);
  return parseGround(response, center);
}

const SIDEWALK_ROADS = new Set(["trunk", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "road", "primary_link", "secondary_link", "tertiary_link"]);

/**
 * Regroupe les voies par apparence (revêtement, largeur arrondie, trottoirs,
 * marquage) : une seule passe de dessin par groupe.
 * @param {ReturnType<typeof parseGround>["roads"]} roads
 */
export function roadGroups(roads) {
  const groups = new Map();
  for (const road of roads) {
    const width = Math.round(road.width * 2) / 2;
    const sidewalk = road.surface === "asphalt" && SIDEWALK_ROADS.has(road.highway);
    const marking = road.surface === "asphalt" && road.highway !== "service" && (road.lanes >= 2 || width >= 8);
    const key = `${road.surface}|${width}|${sidewalk}|${marking}`;
    let group = groups.get(key);
    if (!group) {
      group = { surface: road.surface, width, sidewalk, marking, roads: [] };
      groups.set(key, group);
    }
    group.roads.push(road);
  }
  // Les plus larges d'abord : les petites voies passent par-dessus aux carrefours.
  return [...groups.values()].sort((a, b) => b.width - a.width);
}
