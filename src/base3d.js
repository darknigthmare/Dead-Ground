/**
 * Base du joueur en volumes 1:1 pour la vue immersive WebGL : palissade de
 * pieux (hauteur selon le niveau, brèches selon l'usure), porte au sud, tours
 * de guet, conteneur de commandement et abris des infrastructures.
 * Les pièces ont la forme des bâtiments OSM (emprise en mètres, hauteur) et
 * passent par le même maillage ; une teinte négative choisit le matériau
 * (−1 bois, −2 tôle) dans le nuanceur.
 */
import { localMeters } from "./geo.js";
import { insidePolygon } from "./ground.js";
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

  // Potager : trois bacs surélevés en bois sur la parcelle peinte au sol.
  if (level("garden") > 0) {
    const slot = BASE_STRUCTURE_SLOTS.garden;
    const gx = bx + Math.cos(slot.angle) * radius * slot.distance;
    const gy = by - Math.sin(slot.angle) * radius * slot.distance;
    for (let row = -1; row <= 1; row += 1) parts.push(box(-30 - row, gx, gy + row * 1.9, 3.2, 1.1, 0.55, 0, WOOD));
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

/**
 * Avant-postes : barricade basse de planches (rayon 7 m, 1,4 m), ouverte au sud.
 * @param {Array<{ id: string, pos: { lat: number, lng: number }, outpost?: unknown }>} pois
 * @param {{ lat: number, lng: number }} origin
 */
export function outpostParts(pois, origin) {
  const parts = [];
  const radius = 7;
  const count = 14;
  for (const poi of pois ?? []) {
    if (!poi?.outpost || !poi.pos) continue;
    const { x, y } = localMeters(origin, poi.pos);
    for (let index = 0; index < count; index += 1) {
      const angle = ((index + 0.5) / count) * Math.PI * 2;
      // Passage au sud (une planche retirée).
      if (Math.abs(Math.atan2(Math.sin(angle + Math.PI / 2), Math.cos(angle + Math.PI / 2))) < Math.PI / count + 0.01) continue;
      const span = ((Math.PI * 2 * radius) / count) + 0.1;
      parts.push(box(-300 - parts.length, x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, span, 0.3, 1.3 + hash(index) * 0.25, angle + Math.PI / 2, WOOD));
    }
  }
  return parts;
}

/** Clé de cache du maillage de la base : change quand ce qui est visible change. */
export function baseKey(base) {
  if (!base?.pos) return "none";
  const s = base.structures ?? {};
  const health = base.wallMaxHealth > 0 ? Math.round((10 * (base.wallHealth ?? 0)) / base.wallMaxHealth) : 10;
  return [base.pos.lat, base.pos.lng, base.radius, s.wall, s.watchtower, s.garden, ...Object.keys(SHELTERS).map((id) => s[id]), health].join(",");
}

export const PAINT = -3;
export const CAB = -3.3;
export const RUBBER = -4;

/**
 * Fourgon d'expédition en volumes (5,4 × 2 m, 2,3 m de haut) : caisse, cabine
 * et quatre roues, orienté selon son cap (0 = nord, sens horaire).
 * Garé à sa place une fois réparé, sous le survivant quand il conduit.
 * @param {{ vehicle?: any, player?: { pos: { lat: number, lng: number } } }} state
 * @param {{ lat: number, lng: number }} origin
 */
export function vehicleParts(state, origin) {
  const vehicle = state?.vehicle;
  if (!vehicle?.repaired) return [];
  const position = vehicle.active ? state.player?.pos : vehicle.pos;
  if (!position) return [];
  const { x, y } = localMeters(origin, position);
  const heading = Number(vehicle.heading ?? -0.32) || 0;
  const forward = { x: Math.sin(heading), y: Math.cos(heading) };
  const side = { x: forward.y, y: -forward.x };
  const angle = Math.atan2(forward.y, forward.x);
  const at = (along, across) => ({ x: x + forward.x * along + side.x * across, y: y + forward.y * along + side.y * across });
  const part = (id, along, across, length, width, base, top, tone) => {
    const center = at(along, across);
    const piece = box(id, center.x, center.y, length, width, top, angle, tone);
    piece.base = base;
    return piece;
  };
  const parts = [
    part(-200, -0.7, 0, 3.6, 2, 0.45, 2.35, PAINT),
    part(-201, 1.85, 0, 1.5, 1.9, 0.45, 1.95, CAB)
  ];
  for (const along of [-1.75, 1.75]) {
    for (const across of [-0.85, 0.85]) parts.push(part(-202 - parts.length, along, across, 0.72, 0.3, 0, 0.72, RUBBER));
  }
  // Pare-chocs avant et arrière, galerie de toit et ses jerricans.
  parts.push(part(-210, 2.68, 0, 0.18, 2.04, 0.32, 0.62, RUBBER));
  parts.push(part(-211, -2.58, 0, 0.18, 2.04, 0.32, 0.62, RUBBER));
  parts.push(part(-212, -0.7, 0, 3.2, 1.7, 2.35, 2.45, RUBBER));
  parts.push(part(-213, -1.6, 0.4, 0.5, 0.35, 2.45, 2.85, PAINT));
  parts.push(part(-214, -1.6, -0.4, 0.5, 0.35, 2.45, 2.85, PAINT));
  return parts;
}

/** Clé du fourgon : position et cap arrondis (le maillage est petit, refait à chaque changement). */
export function vehicleKey(state) {
  const parts = vehicleParts(state, { lat: 0, lng: 0 });
  return parts.length ? `${parts[0].center.x.toFixed(2)},${parts[0].center.y.toFixed(2)},${Number(state.vehicle.heading ?? 0).toFixed(3)}` : "none";
}

export const RUST = -5;
export const CHAR = -6;
export const CONCRETE = -7;
export const CANVAS = -8;

/** Boîte orientée posée sur une hauteur de base (m). */
function raised(id, x, y, length, width, base, top, angle, tone) {
  const piece = box(id, x, y, length, width, top, angle, tone);
  piece.base = base;
  return piece;
}

/**
 * Décor de rue en volumes : épaves (rouillées ou calcinées), barrières de
 * béton, tentes. Les débris restent peints au sol, les arbres morts sont des
 * figurines. Un décor tombé dans un bâtiment réel est retiré.
 * @param {Array<{ kind: string, x: number, y: number, rotation: number }>} decors mètres dans le repère du maillage
 * @param {Array<{ footprint: { x: number, y: number }[] }>} [buildings]
 */
export function decorParts(decors, buildings = []) {
  const boxes = buildings.map((building) => {
    const xs = building.footprint.map((point) => point.x);
    const ys = building.footprint.map((point) => point.y);
    return { ring: building.footprint, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  });
  const blocked = (x, y) => boxes.some((b) => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY && insidePolygon(x, y, b.ring));
  const parts = [];
  for (const decor of decors) {
    if (decor.kind === "debris" || decor.kind === "dead-tree" || blocked(decor.x, decor.y)) continue;
    const angle = decor.rotation;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const id = -1000 - parts.length;
    if (decor.kind === "car-wreck" || decor.kind === "burnt-car") {
      const tone = decor.kind === "car-wreck" ? RUST : CHAR;
      parts.push(raised(id, decor.x, decor.y, 4.3, 1.8, 0.32, 0.95, angle, tone));
      parts.push(raised(id - 1, decor.x - ux * 0.25, decor.y - uy * 0.25, 2.2, 1.6, 0.95, 1.42, angle, tone));
      // Roues (une manque parfois, l'épave penche alors sur son essieu).
      const wheels = [[1.35, 0.78], [1.35, -0.78], [-1.35, 0.78], [-1.35, -0.78]];
      wheels.forEach(([along, across], index) => {
        if (index === Math.floor(Math.abs(decor.rotation * 10)) % 6) return;
        const wx = decor.x + ux * along - uy * across;
        const wy = decor.y + uy * along + ux * across;
        parts.push(raised(id - 2 - index, wx, wy, 0.62, 0.22, 0, 0.62, angle, RUBBER));
      });
    } else if (decor.kind === "barricade") {
      for (const step of [-2.1, 0, 2.1]) parts.push(raised(id, decor.x + ux * step, decor.y + uy * step, 2, 0.6, 0, 0.9, angle, CONCRETE));
    } else if (decor.kind === "tent") {
      parts.push(raised(id, decor.x, decor.y, 2.6, 2, 0, 1.3, angle, CANVAS));
    }
  }
  return parts;
}
