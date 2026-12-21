// Décors de rue non interactifs (épaves, barricades, débris…) répartis de
// façon déterministe sur une grille métrique centrée sur la base. Purement
// visuels : ils ne modifient ni la sauvegarde ni le moteur.

export const DECOR_CELL_METERS = 45;
export const DECOR_CHANCE = 0.22;
export const DECOR_KINDS = Object.freeze([
  { id: "car-wreck", meters: 5.2 },
  { id: "burnt-car", meters: 5.2 },
  { id: "barricade", meters: 6 },
  { id: "debris", meters: 4.5 },
  { id: "tent", meters: 4.2 },
  { id: "dead-tree", meters: 9 }
]);

function hash(seed, x, y) {
  let h = (seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Décor de la cellule (cx, cy), ou null. Position en mètres locaux.
 * @param {number} seed
 * @param {number} cx
 * @param {number} cy
 */
export function decorAt(seed, cx, cy) {
  const h = hash(seed >>> 0, cx, cy);
  if ((h % 1000) / 1000 >= DECOR_CHANCE) return null;
  const kind = DECOR_KINDS[(h >>> 10) % DECOR_KINDS.length];
  const jitter = (bits) => (((h >>> bits) & 0xff) / 255 - 0.5) * DECOR_CELL_METERS * 0.7;
  return {
    kind: kind.id,
    meters: kind.meters,
    x: (cx + 0.5) * DECOR_CELL_METERS + jitter(3),
    y: (cy + 0.5) * DECOR_CELL_METERS + jitter(11),
    rotation: (((h >>> 19) & 0xff) / 255) * Math.PI * 2
  };
}

/**
 * Zones sans décor : la base (et ses abords) et chaque lieu, en mètres autour de la base.
 * @param {{ base: { pos: { lat: number, lng: number }, radius?: number }, pois: Array<{ pos: { lat: number, lng: number } }> }} state
 * @param {(origin: any, point: any) => { x: number, y: number }} toLocal
 */
export function decorZones(state, toLocal) {
  return [
    { pos: { x: 0, y: 0 }, radius: (state.base.radius ?? 40) + 25 },
    ...state.pois.map((poi) => ({ pos: toLocal(state.base.pos, poi.pos), radius: 38 }))
  ];
}

/** Le décor tombe-t-il hors des zones réservées ? */
export function decorClear(decor, zones) {
  return !zones.some((zone) => Math.hypot(zone.pos.x - decor.x, zone.pos.y - decor.y) < zone.radius);
}

/**
 * Décors dans un disque (mètres autour de la base), hors zones réservées.
 * @param {number} seed
 * @param {{ x: number, y: number }} center
 * @param {number} radius
 * @param {ReturnType<typeof decorZones>} zones
 */
export function decorInDisk(seed, center, radius, zones) {
  const found = [];
  const min = (value) => Math.floor((value - radius) / DECOR_CELL_METERS);
  const max = (value) => Math.floor((value + radius) / DECOR_CELL_METERS);
  for (let cx = min(center.x); cx <= max(center.x); cx += 1) {
    for (let cy = min(center.y); cy <= max(center.y); cy += 1) {
      const decor = decorAt(seed, cx, cy);
      if (decor && Math.hypot(decor.x - center.x, decor.y - center.y) <= radius && decorClear(decor, zones)) found.push(decor);
    }
  }
  return found;
}
