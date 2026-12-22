/**
 * Bâtiments réels 1:1 depuis OpenStreetMap (Overpass) : emprise exacte en
 * mètres locaux et hauteur tirée des étiquettes (height, building:levels,
 * min_height), sinon d'une valeur typique du type de bâtiment.
 * Données de session uniquement : rien n'entre dans la sauvegarde.
 */
import { distanceMeters, localMeters } from "./geo.js";
import { overpassRequest } from "./osm.js";

export const BUILDING_RADIUS = 900;
export const MAX_BUILDINGS = 2500;
const LEVEL_HEIGHT = 3.1;

/** Hauteur typique quand OSM ne précise ni hauteur ni niveaux. */
const TYPICAL_HEIGHT = Object.freeze({
  house: 7, detached: 7, semidetached_house: 7, terrace: 8, bungalow: 4,
  residential: 10, apartments: 15, dormitory: 13,
  garage: 3, garages: 3, shed: 3, carport: 3, hut: 3, roof: 4, kiosk: 3,
  commercial: 10, retail: 7, supermarket: 8, office: 14, hotel: 18,
  industrial: 9, warehouse: 9, factory: 11, hangar: 9,
  school: 10, university: 14, hospital: 18, public: 10, civic: 10, government: 12,
  church: 18, cathedral: 30, chapel: 8, mosque: 14, temple: 12, synagogue: 12,
  train_station: 12, transportation: 8, stadium: 18, tower: 30
});

/** Nombre décimal d'une étiquette OSM (« 12 m », « 12.5 », « 3;4 »). */
export function parseOsmNumber(value) {
  const match = String(value ?? "").replace(",", ".").match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

/**
 * Hauteur et base (mètres) d'un bâtiment selon ses étiquettes OSM.
 * @param {Record<string, string>} tags
 */
export function buildingHeights(tags = {}) {
  const levels = parseOsmNumber(tags["building:levels"]);
  const roofLevels = parseOsmNumber(tags["roof:levels"]) ?? 0;
  const minLevel = parseOsmNumber(tags["building:min_level"]);
  let height = parseOsmNumber(tags.height);
  if (!(height > 0) && levels > 0) height = (levels + roofLevels) * LEVEL_HEIGHT + (roofLevels ? 0 : 0.8);
  if (!(height > 0)) height = TYPICAL_HEIGHT[tags.building] ?? 8;
  let base = parseOsmNumber(tags.min_height);
  if (!(base >= 0) && minLevel > 0) base = minLevel * LEVEL_HEIGHT;
  base = Math.max(0, base ?? 0);
  height = Math.max(base + 2, Math.min(height, 600));
  return { height, base };
}

/** Requête Overpass : chemins « building » autour du point, géométrie incluse. */
export function buildBuildingsQuery(center, radius = BUILDING_RADIUS) {
  const around = `(around:${Math.round(radius)},${center.lat.toFixed(6)},${center.lng.toFixed(6)})`;
  return `[out:json][timeout:25];way["building"]${around};out tags geom ${MAX_BUILDINGS * 2};`;
}

/** Requête Overpass d'une tuile (sud, ouest, nord, est), géométrie incluse. */
export function buildTileQuery(bounds) {
  const box = [bounds.south, bounds.west, bounds.north, bounds.east].map((value) => value.toFixed(6)).join(",");
  return `[out:json][timeout:25];way["building"](${box});out tags geom ${MAX_BUILDINGS * 2};`;
}

/** Aire signée d'un polygone (positive dans le sens trigonométrique). */
export function signedArea(points) {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/**
 * Convertit la réponse Overpass en bâtiments : emprise en mètres (x est,
 * y nord) relative à l'origine, sens trigonométrique, les plus proches d'abord.
 * @param {{ elements?: any[] }} response
 * @param {{ lat: number, lng: number }} origin
 */
export function parseBuildings(response, origin, { maxCount = MAX_BUILDINGS } = {}) {
  const buildings = [];
  for (const element of response?.elements ?? []) {
    if (element?.type !== "way" || !Array.isArray(element.geometry) || !element.tags?.building) continue;
    if (element.tags.building === "no" || element.tags["building:part"]) continue;
    const ring = element.geometry
      .filter((node) => Number.isFinite(Number(node?.lat)) && Number.isFinite(Number(node?.lon)))
      .map((node) => localMeters(origin, { lat: Number(node.lat), lng: Number(node.lon) }));
    if (ring.length > 1 && Math.hypot(ring[0].x - ring.at(-1).x, ring[0].y - ring.at(-1).y) < 0.01) ring.pop();
    if (ring.length < 3) continue;
    const area = signedArea(ring);
    if (Math.abs(area) < 4) continue;
    if (area < 0) ring.reverse();
    const center = ring.reduce((sum, point) => ({ x: sum.x + point.x / ring.length, y: sum.y + point.y / ring.length }), { x: 0, y: 0 });
    const { height, base } = buildingHeights(element.tags);
    buildings.push({ id: Math.trunc(Number(element.id) || 0), footprint: ring, center, distance: Math.hypot(center.x, center.y), height, base });
  }
  buildings.sort((a, b) => a.distance - b.distance);
  return buildings.slice(0, maxCount);
}

function pointInTriangle(p, a, b, c) {
  const d1 = (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
  const d2 = (p.x - c.x) * (b.y - c.y) - (b.x - c.x) * (p.y - c.y);
  const d3 = (p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

/**
 * Triangulation par oreilles d'un polygone simple au sens trigonométrique.
 * Renvoie des indices de sommets par triplets.
 * @param {{ x: number, y: number }[]} points
 */
export function triangulate(points) {
  const indices = points.map((_, index) => index);
  const triangles = [];
  let guard = 0;
  while (indices.length > 3 && guard < points.length * points.length) {
    guard += 1;
    let clipped = false;
    for (let index = 0; index < indices.length; index += 1) {
      const ia = indices[(index + indices.length - 1) % indices.length];
      const ib = indices[index];
      const ic = indices[(index + 1) % indices.length];
      const a = points[ia];
      const b = points[ib];
      const c = points[ic];
      if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) <= 1e-9) continue;
      if (indices.some((other) => other !== ia && other !== ib && other !== ic && pointInTriangle(points[other], a, b, c))) continue;
      triangles.push(ia, ib, ic);
      indices.splice(index, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (indices.length === 3) triangles.push(...indices);
  return triangles;
}

/**
 * Maillage des bâtiments (mètres : est, nord, altitude) pour WebGL.
 * Par sommet : position (3), normale (3), coordonnées de façade (2 : abscisse
 * le long du mur et hauteur depuis la base, −1 pour les toits), teinte (1).
 * @param {Array<{ id: number, footprint: { x: number, y: number }[], center: { x: number, y: number },
 *   height: number, base: number, tone?: number }>} buildings
 * @param {(x: number, y: number) => number} groundAt altitude du sol (m)
 */
export function buildingMesh(buildings, groundAt) {
  const data = [];
  const push = (x, y, z, nx, ny, nz, s, t, tone) => data.push(x, y, z, nx, ny, nz, s, t, tone);
  for (const building of buildings) {
    const ground = groundAt(building.center.x, building.center.y);
    const bottom = ground + building.base;
    const top = ground + building.height;
    // Teinte de façade ; négative = matériau imposé (bois, tôle) pour les pièces de la base.
    const tone = building.tone ?? ((building.id * 2654435761) >>> 0) / 4294967296;
    const ring = building.footprint;
    let along = 0;
    for (let index = 0; index < ring.length; index += 1) {
      const a = ring[index];
      const b = ring[(index + 1) % ring.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 0.01) continue;
      // Normale extérieure d'un polygone au sens trigonométrique.
      const nx = (b.y - a.y) / length;
      const ny = -(b.x - a.x) / length;
      const height = top - bottom;
      const s0 = along;
      const s1 = along + length;
      push(a.x, a.y, bottom, nx, ny, 0, s0, building.base, tone);
      push(b.x, b.y, bottom, nx, ny, 0, s1, building.base, tone);
      push(b.x, b.y, top, nx, ny, 0, s1, building.base + height, tone);
      push(a.x, a.y, bottom, nx, ny, 0, s0, building.base, tone);
      push(b.x, b.y, top, nx, ny, 0, s1, building.base + height, tone);
      push(a.x, a.y, top, nx, ny, 0, s0, building.base + height, tone);
      along = s1;
    }
    for (const index of triangulate(ring)) push(ring[index].x, ring[index].y, top, 0, 0, 1, -1, -1, tone);
  }
  return new Float32Array(data);
}

/**
 * Charge les bâtiments réels autour d'un point.
 * @param {{ lat: number, lng: number }} center
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function fetchBuildings(center, options = {}) {
  const response = await overpassRequest(buildBuildingsQuery(center), options);
  return parseBuildings(response, center);
}

/**
 * Charge les bâtiments d'une tuile, en mètres autour de son centre.
 * @param {{ south: number, west: number, north: number, east: number, center: { lat: number, lng: number } }} bounds
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function fetchBuildingTile(bounds, options = {}) {
  const response = await overpassRequest(buildTileQuery(bounds), options);
  return parseBuildings(response, bounds.center, { maxCount: MAX_BUILDINGS * 2 });
}

/**
 * Emprise allégée : on retire les sommets presque alignés (moins de `degrees`
 * de virage), fréquents dans les tracés OSM. L'aire reste proche.
 * @param {{ x: number, y: number }[]} ring
 */
export function simplifyFootprint(ring, degrees = 14) {
  if (ring.length <= 4) return ring;
  const limit = Math.sin((degrees * Math.PI) / 180);
  const kept = ring.filter((point, index) => {
    const prev = ring[(index + ring.length - 1) % ring.length];
    const next = ring[(index + 1) % ring.length];
    const ax = point.x - prev.x;
    const ay = point.y - prev.y;
    const bx = next.x - point.x;
    const by = next.y - point.y;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < 0.01 || lb < 0.01) return false;
    return Math.abs(ax * by - ay * bx) / (la * lb) >= limit;
  });
  return kept.length >= 3 ? kept : ring;
}

/**
 * Niveau de détail lointain : petits bâtiments bas retirés (invisibles à
 * plusieurs centaines de mètres), emprises allégées pour les autres.
 * @param {Array<any>} buildings
 */
export function lodBuildings(buildings, { minArea = 140, keepHeight = 12 } = {}) {
  return buildings
    .filter((building) => building.height >= keepHeight || Math.abs(signedArea(building.footprint)) >= minArea)
    .map((building) => ({ ...building, footprint: simplifyFootprint(building.footprint) }));
}

/** Faut-il recharger les bâtiments (le joueur s'est éloigné de la zone chargée) ? */
export function buildingsNeedRefresh(loadedCenter, center) {
  return !loadedCenter || distanceMeters(loadedCenter, center) > BUILDING_RADIUS * 0.45;
}
