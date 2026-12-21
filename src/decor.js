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
