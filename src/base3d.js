/**
 * Base du joueur en volumes 1:1 pour la vue immersive WebGL : palissade de
 * pieux (hauteur selon le niveau, brèches selon l'usure), porte au sud, tours
 * de guet, conteneur de commandement et abris des infrastructures.
 * Les pièces ont la forme des bâtiments OSM (emprise en mètres, hauteur) et
 * passent par le même maillage ; une teinte négative choisit le matériau
 * (−1 bois, −2 tôle) dans le nuanceur.
 */
import { localMeters } from "./geo.js";
import { BASE_3D_STRUCTURES, BASE_STRUCTURE_SLOTS } from "./renderer.js";

export const WOOD = -1;
export const METAL = -2;
const STAKE_SPAN = 2.5;
const STAKE_DEPTH = 0.35;
const GATE_HALF_WIDTH = 2.4;

/** Abris des infrastructures : emprise (m), hauteur (m), matériau. Le potager reste au sol. */
const SHELTERS = Object.freeze({
  workshop: { w: 6, d: 4, h: 3, tone: METAL },
  infirmary: { w: 6, d: 5, h: 3.2, tone: METAL },
  generator: { w: 2.2, d: 1.4, h: 1.7, tone: METAL },
  radio: { w: 0.7, d: 0.7, h: 12, tone: METAL }
});

export { BASE_3D_STRUCTURES };

function hash(index) {
  return ((Math.imul(index + 1, 2654435761) >>> 0) % 10007) / 10007;
}

/** Boîte orientée : emprise rectangulaire au sens trigonométrique. */
function box(id, cx, cy, width, depth, height, angle, tone) {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({
    x: cx + (ux * a * width) / 2 - (uy * b * depth) / 2,
    y: cy + (uy * a * width) / 2 + (ux * b * depth) / 2
  }));
  return { id, footprint: corners, center: { x: cx, y: cy }, height, base: 0, tone };
}

/**
 * Pièces de la base en mètres autour d'une origine (x est, y nord).
 * @param {{ pos: { lat: number, lng: number }, radius: number, wallHealth?: number,
 *   wallMaxHealth?: number, structures?: Record<string, number> }} base
 * @param {{ lat: number, lng: number }} origin
 */
export function baseParts(base, origin) {
  const parts = [];
  if (!base?.pos) return parts;
  const { x: bx, y: by } = localMeters(origin, base.pos);
  const radius = Math.max(8, Number(base.radius) || 34);
  const structures = base.structures ?? {};
  const level = (id) => Math.max(0, Math.floor(Number(structures[id]) || 0));

  // Conteneur de commandement, décalé au nord du centre où le survivant apparaît.
  parts.push(box(-1, bx, by + 9, 6.1, 2.45, 2.6, 0, METAL));

  const wall = Math.min(3, level("wall"));
  if (wall > 0) {
    const health = base.wallMaxHealth > 0 ? Math.max(0, Math.min(1, (base.wallHealth ?? 0) / base.wallMaxHealth)) : 1;
    const count = Math.max(12, Math.round((Math.PI * 2 * radius) / STAKE_SPAN));
    const step = (Math.PI * 2) / count;
    const gate = -Math.PI / 2;
    const gateAngle = GATE_HALF_WIDTH / radius;
    // Usure : sous 55 % de solidité, des pans tombent (toujours les mêmes).
    const missing = Math.max(0, (0.55 - health) * 1.2);
    for (let index = 0; index < count; index += 1) {
      const angle = (index + 0.5) * step;
      const fromGate = Math.abs(Math.atan2(Math.sin(angle - gate), Math.cos(angle - gate)));
      if (fromGate < gateAngle + step / 2) continue;
      if (hash(index) < missing) continue;
      const height = (2.2 + 0.6 * (wall - 1)) * (0.88 + hash(index + 97) * 0.12);
      const x = bx + Math.cos(angle) * radius;
      const y = by + Math.sin(angle) * radius;
      parts.push(box(-100 - index, x, y, STAKE_SPAN + 0.12, STAKE_DEPTH, height, angle + Math.PI / 2, WOOD));
    }
  }

  // Tours de guet sur les diagonales de la palissade, une par niveau jusqu'à quatre.
  const towers = Math.min(4, level("watchtower"));
  for (let index = 0; index < towers; index += 1) {
    const slot = BASE_STRUCTURE_SLOTS.watchtower;
    // Angles d'écran (y vers le bas) : le nord est l'opposé de y.
    const angle = slot.angle + (index * Math.PI) / 2;
    const x = bx + Math.cos(angle) * radius * slot.distance;
    const y = by - Math.sin(angle) * radius * slot.distance;
    // Cabine perchée sur quatre pieds : plus haute à chaque niveau.
    const deck = 3.6 + 0.6 * level("watchtower");
    const cabin = box(-10 - index, x, y, 3, 3, deck + 2.4, -angle, WOOD);
    cabin.base = deck;
    parts.push(cabin);
    for (const corner of cabin.footprint) {
      parts.push(box(-50 - index, x + (corner.x - x) * 0.85, y + (corner.y - y) * 0.85, 0.3, 0.3, deck, -angle, WOOD));
    }
  }

  for (const [id, shape] of Object.entries(SHELTERS)) {
    if (level(id) <= 0) continue;
    const slot = BASE_STRUCTURE_SLOTS[id];
    const x = bx + Math.cos(slot.angle) * radius * slot.distance;
    const y = by - Math.sin(slot.angle) * radius * slot.distance;
    parts.push(box(-20 - parts.length, x, y, shape.w, shape.d, shape.h, -slot.angle + Math.PI / 2, shape.tone));
  }
  return parts;
}

/** Clé de cache du maillage de la base : change quand ce qui est visible change. */
export function baseKey(base) {
  if (!base?.pos) return "none";
  const s = base.structures ?? {};
  const health = base.wallMaxHealth > 0 ? Math.round((10 * (base.wallHealth ?? 0)) / base.wallMaxHealth) : 10;
  return [base.pos.lat, base.pos.lng, base.radius, s.wall, s.watchtower, ...Object.keys(SHELTERS).map((id) => s[id]), health].join(",");
}
