/**
 * Streaming des bâtiments OSM par tuiles : la ville est découpée en carrés
 * d'environ BUILDING_TILE_METERS de côté (grille fixe en degrés), chargés un
 * par un du plus proche au plus lointain, en anticipant la direction de marche.
 * Chaque tuile garde les bâtiments dont le centre lui appartient (aucun
 * doublon entre tuiles) et devient un morceau de maillage indépendant.
 * Calculs purs, sans réseau : testables.
 */
import { localMeters } from "./geo.js";

export const BUILDING_TILE_METERS = 700;
const METERS_PER_DEGREE = 111320;

/** Pas de la grille en latitude, et en longitude pour une rangée donnée. */
function steps(iy, tileMeters) {
  const latStep = tileMeters / METERS_PER_DEGREE;
  const rowLat = (iy + 0.5) * latStep;
  const lngStep = tileMeters / (METERS_PER_DEGREE * Math.max(0.05, Math.cos((rowLat * Math.PI) / 180)));
  return { latStep, lngStep };
}

/**
 * Limites d'une tuile (degrés) et son centre.
 * @param {number} iy rangée
 * @param {number} ix colonne
 */
export function tileBounds(iy, ix, tileMeters = BUILDING_TILE_METERS) {
  const { latStep, lngStep } = steps(iy, tileMeters);
  const south = iy * latStep;
  const west = ix * lngStep;
  return {
    south,
    north: south + latStep,
    west,
    east: west + lngStep,
    center: { lat: south + latStep / 2, lng: west + lngStep / 2 }
  };
}

/** Tuile qui contient un point. */
export function tileOf(position, tileMeters = BUILDING_TILE_METERS) {
  const iy = Math.floor(position.lat / steps(0, tileMeters).latStep);
  const ix = Math.floor(position.lng / steps(iy, tileMeters).lngStep);
  return { iy, ix, key: `${iy}:${ix}` };
}

/** Distance (m) d'un point local au rectangle [minX, maxX] × [minY, maxY]. */
function boxDistance(point, box) {
  const dx = Math.max(box.minX - point.x, 0, point.x - box.maxX);
  const dy = Math.max(box.minY - point.y, 0, point.y - box.maxY);
  return Math.hypot(dx, dy);
}

/**
 * Tuiles à charger autour du survivant, de la plus urgente à la moins urgente :
 * celles qui touchent le disque de rayon `radius`, plus celles devant lui
 * (`ahead`, déplacement prévu en mètres est/nord), à moitié rayon.
 * @param {{ lat: number, lng: number }} center
 * @param {number} radius
 * @param {{ x: number, y: number } | null} [ahead]
 */
export function streamingTiles(center, radius, ahead = null, tileMeters = BUILDING_TILE_METERS) {
  const reach = radius + Math.hypot(ahead?.x ?? 0, ahead?.y ?? 0);
  const { latStep } = steps(0, tileMeters);
  const firstRow = Math.floor((center.lat - reach / METERS_PER_DEGREE) / latStep);
  const lastRow = Math.floor((center.lat + reach / METERS_PER_DEGREE) / latStep);
  const tiles = [];
  for (let iy = firstRow; iy <= lastRow; iy += 1) {
    const { lngStep } = steps(iy, tileMeters);
    const spread = reach / (METERS_PER_DEGREE * Math.max(0.05, Math.cos((center.lat * Math.PI) / 180)));
    for (let ix = Math.floor((center.lng - spread) / lngStep); ix <= Math.floor((center.lng + spread) / lngStep); ix += 1) {
      const bounds = tileBounds(iy, ix, tileMeters);
      const sw = localMeters(center, { lat: bounds.south, lng: bounds.west });
      const ne = localMeters(center, { lat: bounds.north, lng: bounds.east });
      const box = { minX: sw.x, minY: sw.y, maxX: ne.x, maxY: ne.y };
      const near = boxDistance({ x: 0, y: 0 }, box);
      const front = ahead ? boxDistance(ahead, box) : Infinity;
      if (near > radius && front > radius * 0.5) continue;
      // Les tuiles devant le survivant passent avant celles de derrière, à distance égale.
      tiles.push({ key: `${iy}:${ix}`, iy, ix, bounds, priority: Math.min(near, front * 0.75 + tileMeters * 0.25) });
    }
  }
  return tiles.sort((a, b) => a.priority - b.priority);
}

/**
 * Déplacement prévu à partir de deux positions successives : quelques
 * centaines de mètres dans la direction de marche, rien à l'arrêt.
 * @param {{ lat: number, lng: number } | null} previous
 * @param {{ lat: number, lng: number }} current
 */
export function lookAhead(previous, current, meters = 400) {
  if (!previous) return null;
  const move = localMeters(previous, current);
  const length = Math.hypot(move.x, move.y);
  if (length < 5) return null;
  return { x: (move.x / length) * meters, y: (move.y / length) * meters };
}

/**
 * Garde les bâtiments d'une tuile dont le centre lui appartient, ramenés en
 * mètres autour de `origin`.
 * @param {Array<any>} buildings bâtiments relatifs au centre de la tuile
 * @param {ReturnType<typeof tileBounds>} bounds
 * @param {{ lat: number, lng: number }} origin
 */
export function placeTile(buildings, bounds, origin) {
  const offset = localMeters(origin, bounds.center);
  const sw = localMeters(bounds.center, { lat: bounds.south, lng: bounds.west });
  const ne = localMeters(bounds.center, { lat: bounds.north, lng: bounds.east });
  return buildings
    .filter((building) => building.center.x >= sw.x && building.center.x < ne.x && building.center.y >= sw.y && building.center.y < ne.y)
    .map((building) => ({
      ...building,
      footprint: building.footprint.map((point) => ({ x: point.x + offset.x, y: point.y + offset.y })),
      center: { x: building.center.x + offset.x, y: building.center.y + offset.y }
    }));
}
