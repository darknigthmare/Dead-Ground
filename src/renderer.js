import { POI_TYPES, ZOMBIE_TYPES } from "./constants.js";
import { distanceMeters, latLngFromLocalMeters, localMeters, offsetMeters } from "./geo.js";
import { artImage, DECOR_ART, FX_ART, ICON_ART, MAP_ART, PROP_ART, STRUCTURE_MAP_ART, TEXTURE_ART } from "./art.js";
import { activeSkin } from "./arsenal.js";
import { DECOR_CELL_METERS, decorAt, decorClear, decorZones } from "./decor.js";
import {
  setViewBearing,
  viewHeading,
  drawSpriteFrame,
  smoothedHeading,
  stableAnimationOffset,
  spriteScaleForZoom
} from "./sprites.js";

const COLORS = Object.freeze({
  player: "#d8ff7a",
  playerInner: "#10170f",
  base: "#74f59d",
  wall: "#a8d76b",
  danger: "#ff4b55",
  dangerDark: "#661a21",
  selected: "#ffcf5a",
  poi: "#dbe8d8",
  looted: "#718078",
  tracer: "#ffe9a4",
  hit: "#ff6670",
  nest: "#ff635f",
  outpost: "#73f2aa",
  mission: "#72cfff",
  signal: "#ffd45d",
  vehicle: "#f3b968",
  poison: "#84ff75",
  armored: "#9ba6a5",
  alpha: "#ff3868",
  shadow: "rgba(0, 0, 0, .72)"
});

export function drawGameOverlay(ctx, project, state, viewport, options = {}) {
  const width = viewport.width;
  const height = viewport.height;
  if (options.clear !== false) ctx.clearRect(0, 0, width, height);
  if (!state) return;

  const visible = (point, padding = 70) =>
    point && point.x >= -padding && point.y >= -padding && point.x <= width + padding && point.y <= height + padding;

  setViewBearing(options.bearing ?? 0);
  try {
    drawWorld(ctx, project, state, viewport, options, visible);
  } finally {
    setViewBearing(0);
  }
}

function drawWorld(ctx, project, state, viewport, options, visible) {
  drawWeatherBackdrop(ctx, state, viewport, options);
  drawDecor(ctx, project, state, viewport, options);
  drawTrails(ctx, project, state, options);
  drawBase(ctx, project, state, visible, options);
  drawBaseSurvivors(ctx, project, state, visible, options);
  drawTravelPath(ctx, project, state);
  drawPois(ctx, project, state, visible, options);
  drawVehicle(ctx, project, state, visible, options);
  drawAnimatedCorpses(ctx, project, state, visible, options);
  drawZombies(ctx, project, state, visible, options);
  drawEffects(ctx, project, state, visible);
  drawPlayer(ctx, project, state, visible, options);
  drawNightLighting(ctx, project, state, viewport, options);
  // Vue immersive : figurines, pluie et ciel sont dessinés debout, à l'écran.
  if (options.billboards) return;
  drawInfectedEyes(ctx, state);
  drawCrows(ctx, state, viewport, options);
  drawWeatherForeground(ctx, state, viewport);
}

const CROW_CYCLE_MS = 48_000;
const CROW_FLIGHT_MS = 14_000;

/**
 * Vol de corbeaux d'ambiance : un passage de 14 s toutes les 48 s, de jour.
 * Renvoie null hors passage, sinon la progression (0→1) et le cap du vol.
 * @param {number} nowMs
 */
export function crowFlight(nowMs) {
  const cycle = Math.floor(nowMs / CROW_CYCLE_MS);
  const elapsed = nowMs - cycle * CROW_CYCLE_MS;
  if (elapsed > CROW_FLIGHT_MS) return null;
  const seed = Math.sin(cycle * 12.9898) * 43758.5453;
  const random = seed - Math.floor(seed);
  return { progress: elapsed / CROW_FLIGHT_MS, angle: -Math.PI * 0.85 + random * Math.PI * 0.7, lane: random };
}

function drawCrows(ctx, state, viewport, options) {
  if (options.reducedMotion || nightDarkness(state.totalMinutes ?? 0) > 0.5 || state.weather?.type === "storm") return;
  const now = animationNow(options);
  const flight = crowFlight(now);
  if (!flight) return;
  const up = artImage(FX_ART["crow-up"]);
  const down = artImage(FX_ART["crow-down"]);
  if (!up || !down) return;
  const span = Math.hypot(viewport.width, viewport.height) + 200;
  const dx = Math.cos(flight.angle);
  const dy = Math.sin(flight.angle);
  const centerX = viewport.width / 2 - dy * (flight.lane - 0.5) * viewport.width * 0.35;
  const centerY = viewport.height / 2 + dx * (flight.lane - 0.5) * viewport.height * 0.35;
  const leadX = centerX + dx * (flight.progress - 0.5) * span;
  const leadY = centerY + dy * (flight.progress - 0.5) * span;
  const heading = flight.angle + Math.PI / 2;
  const size = 34;
  ctx.save();
  for (let index = 0; index < 5; index += 1) {
    const rank = Math.ceil(index / 2);
    const side = index === 0 ? 0 : index % 2 ? -1 : 1;
    const x = leadX - dx * rank * 26 - dy * side * rank * 22;
    const y = leadY - dy * rank * 26 + dx * side * rank * 22;
    const flap = Math.floor((now + index * 90) / 120) % 2 === 0;
    const image = flap ? up : down;
    // Ombre portée au sol (décalage fixe à l'écran), puis l'oiseau.
    for (const layer of [{ ox: 16, oy: 22, alpha: 0.2, filter: "brightness(0) blur(1px)" }, { ox: 0, oy: 0, alpha: 0.95, filter: "none" }]) {
      ctx.save();
      ctx.translate(x + layer.ox, y + layer.oy);
      ctx.rotate(heading);
      ctx.globalAlpha = layer.alpha;
      ctx.filter = layer.filter;
      ctx.drawImage(image, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }
  ctx.restore();
}

/**
 * Obscurité de 0 (jour) à 1 (nuit), avec crépuscule 19 h → 20 h 30 et aube 5 h 30 → 7 h.
 * @param {number} totalMinutes
 */
export function nightDarkness(totalMinutes) {
  const minute = ((Number(totalMinutes) % 1440) + 1440) % 1440;
  if (minute >= 20.5 * 60 || minute < 5.5 * 60) return 1;
  if (minute >= 19 * 60) return (minute - 19 * 60) / 90;
  if (minute < 7 * 60) return 1 - (minute - 5.5 * 60) / 90;
  return 0;
}

let nightLayer = null;

function nightCanvas(width, height) {
  if (!nightLayer) {
    if (typeof OffscreenCanvas !== "undefined") nightLayer = new OffscreenCanvas(1, 1);
    else if (typeof document !== "undefined") nightLayer = document.createElement("canvas");
    else return null;
  }
  if (nightLayer.width !== width || nightLayer.height !== height) {
    nightLayer.width = width;
    nightLayer.height = height;
  }
  return nightLayer;
}

// Nuit : un voile sombre percé par la lampe du survivant, la base, les
// avant-postes et les tirs récents, puis un halo chaud additif.
function drawNightLighting(ctx, project, state, viewport, options) {
  const darkness = nightDarkness(state.totalMinutes ?? 0);
  if (darkness <= 0) return;
  const width = Math.max(1, Math.ceil(viewport.width));
  const height = Math.max(1, Math.ceil(viewport.height));
  const layer = nightCanvas(width, height);
  const lctx = layer?.getContext("2d");
  if (!lctx) return;
  const scale = spriteScaleForZoom(options.zoom);
  const lights = [];
  const player = project(state.player.pos);
  if (player) {
    const heading = smoothedHeading("player", state.player.heading ?? 0, animationNow(options), options.reducedMotion);
    lights.push({ x: player.x, y: player.y, radius: 95 * scale, strength: 1 });
    if (state.player.health > 0) {
      const reach = 230 * scale;
      const lamp = viewHeading(heading);
      lights.push({ x: player.x + Math.sin(lamp) * reach * .55, y: player.y - Math.cos(lamp) * reach * .55, radius: reach * .62, strength: .85 });
    }
  }
  const base = project(state.base.pos);
  if (base) {
    const edge = project(offsetMeters(state.base.pos, state.base.radius, 0));
    const radius = edge ? Math.hypot(edge.x - base.x, edge.y - base.y) : 60;
    // Vue immersive (échelle réelle) : halo limité à l'enceinte, sinon toute la place est éclairée.
    const reach = options.billboards ? radius * 1.15 : Math.max(70, radius * 1.9);
    lights.push({ x: base.x, y: base.y, radius: reach, strength: (state.base.generatorOnline ? 1 : .8) * (options.billboards ? .75 : 1), warm: true });
  }
  for (const poi of state.pois) {
    if (!poi.outpost) continue;
    const point = project(poi.pos);
    if (point) lights.push({ x: point.x, y: point.y, radius: 70 * scale, strength: .8, warm: true });
  }
  for (const effect of state.effects ?? []) {
    if ((effect.type !== "tracer" || effect.weapon === "crossbow") && effect.type !== "explosion") continue;
    const point = project(effect.type === "explosion" ? effect.to : effect.from);
    const fade = 1 - effectProgress(effect);
    if (point && fade > 0) lights.push({ x: point.x, y: point.y, radius: (effect.type === "explosion" ? 160 : 70) * scale, strength: fade, warm: true });
  }
  const wave = state.wave?.active ? .06 : 0;
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.globalCompositeOperation = "source-over";
  lctx.clearRect(0, 0, width, height);
  // En vue immersive, le sol vu de près est plus clair : la nuit y est plus profonde.
  lctx.fillStyle = `rgba(2, 6, 12, ${((options.billboards ? .66 : .48) + wave) * darkness})`;
  lctx.fillRect(0, 0, width, height);
  lctx.globalCompositeOperation = "destination-out";
  for (const light of lights) {
    const gradient = lctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
    gradient.addColorStop(0, `rgba(0,0,0,${light.strength})`);
    gradient.addColorStop(.55, `rgba(0,0,0,${light.strength * .7})`);
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    lctx.fillStyle = gradient;
    lctx.fillRect(light.x - light.radius, light.y - light.radius, light.radius * 2, light.radius * 2);
  }
  ctx.save();
  ctx.drawImage(layer, 0, 0, viewport.width, viewport.height);
  const glow = artImage(FX_ART.glow);
  if (glow) {
    ctx.globalCompositeOperation = "lighter";
    for (const light of lights) {
      if (!light.warm) continue;
      const size = light.radius * 1.3;
      ctx.globalAlpha = .16 * darkness * light.strength;
      ctx.drawImage(glow, light.x - size / 2, light.y - size / 2, size, size);
    }
  }
  ctx.restore();
}

export function drawSelectionOverlay(ctx, project, position, viewport, options = {}) {
  if (options.clear !== false) ctx.clearRect(0, 0, viewport.width, viewport.height);
  if (!position) return;
  const point = project(position);
  if (!point) return;

  ctx.save();
  ctx.translate(point.x, point.y);
  ctx.strokeStyle = COLORS.selected;
  ctx.fillStyle = "rgba(255, 207, 90, .16)";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.arc(0, 0, 32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(-46, 0);
  ctx.lineTo(-12, 0);
  ctx.moveTo(12, 0);
  ctx.lineTo(46, 0);
  ctx.moveTo(0, -46);
  ctx.lineTo(0, -12);
  ctx.moveTo(0, 12);
  ctx.lineTo(0, 46);
  ctx.stroke();
  ctx.fillStyle = COLORS.selected;
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBase(ctx, project, state, visible, options = {}) {
  const center = project(state.base.pos);
  if (!center || !visible(center, 220)) return;
  const east = project(offsetMeters(state.base.pos, state.base.radius, 0));
  const radius = east ? Math.max(12, Math.hypot(east.x - center.x, east.y - center.y)) : 45;

  ctx.save();
  ctx.translate(center.x, center.y);
  const gradient = ctx.createRadialGradient(0, 0, radius * 0.15, 0, 0, radius * 1.5);
  gradient.addColorStop(0, state.base.generatorOnline ? "rgba(214,255,129,.24)" : "rgba(98,220,130,.18)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = state.wave.active ? COLORS.danger : COLORS.base;
  ctx.lineWidth = 2.5;
  ctx.setLineDash(state.base.wallMaxHealth > 0 ? [] : [8, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  if (state.base.wallMaxHealth > 0) {
    const healthRatio = Math.max(0, state.base.wallHealth / state.base.wallMaxHealth);
    ctx.strokeStyle = "rgba(0,0,0,.72)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 5, -Math.PI / 2, Math.PI * 1.5);
    ctx.stroke();
    ctx.strokeStyle = healthRatio < 0.25 ? COLORS.danger : COLORS.wall;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * healthRatio);
    ctx.stroke();
  }

  const baseArt = artImage(MAP_ART.base);
  // Vue immersive WebGL : la base est construite en volumes (base3d.js).
  if (options.base3d) {
    // Rien au sol : palissade, tours et abris sont debout.
  } else if (baseArt) {
    const size = Math.max(46, Math.min(260, radius * 2.1));
    ctx.shadowColor = COLORS.shadow;
    ctx.shadowBlur = 10;
    ctx.drawImage(baseArt, -size / 2, -size / 2, size, size);
    ctx.shadowBlur = 0;
  } else {
    ctx.fillStyle = "rgba(10, 20, 13, .9)";
    ctx.strokeStyle = COLORS.base;
    ctx.lineWidth = 2;
    polygon(ctx, 0, 0, 14, 6, Math.PI / 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS.base;
    ctx.font = "bold 14px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("B", 0, 0);
  }

  drawBaseStructures(ctx, state.base.structures ?? {}, radius, options.base3d ? BASE_3D_STRUCTURES : []);

  const trapArt = artImage(MAP_ART.trap);
  const traps = Math.min(12, Math.max(0, Math.floor(state.base.traps ?? 0)));
  if (trapArt && traps > 0) {
    const trapSize = Math.max(12, Math.min(30, radius * 0.32));
    for (let index = 0; index < traps; index += 1) {
      const angle = (index / traps) * Math.PI * 2 + 0.35;
      ctx.drawImage(trapArt, Math.cos(angle) * (radius + 12) - trapSize / 2, Math.sin(angle) * (radius + 12) - trapSize / 2, trapSize, trapSize);
    }
  }

  const beaconArt = state.campaign?.beaconBuilt ? artImage(MAP_ART.beacon) : null;
  if (beaconArt) {
    const beaconSize = Math.max(20, Math.min(56, radius * 0.6));
    ctx.drawImage(beaconArt, radius * 0.42 - beaconSize / 2, -radius * 0.42 - beaconSize / 2, beaconSize, beaconSize);
  }

  if (state.wave.active) {
    const pulse = 1 + Math.sin(performanceNow() * 0.006) * 0.08;
    ctx.strokeStyle = "rgba(255,75,85,.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.28 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    // Gyrophares : deux faisceaux rouges tournants pendant la vague.
    const spin = performanceNow() * 0.0032;
    const reach = radius * 2.4;
    ctx.globalCompositeOperation = "lighter";
    for (const offset of [0, Math.PI]) {
      const angle = spin + offset;
      const beam = ctx.createRadialGradient(0, 0, radius * 0.2, 0, 0, reach);
      beam.addColorStop(0, "rgba(255,60,70,.32)");
      beam.addColorStop(1, "rgba(255,60,70,0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, reach, angle - 0.22, angle + 0.22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }
  ctx.restore();
}

// Emplacements fixes autour de la palissade (angle écran, distance en rayons de base).
export const BASE_STRUCTURE_SLOTS = Object.freeze({
  workshop: { angle: Math.PI * 0.82, distance: 1.32 },
  infirmary: { angle: Math.PI * 1.12, distance: 1.32 },
  garden: { angle: Math.PI * 0.5, distance: 1.34 },
  generator: { angle: Math.PI * 1.42, distance: 1.3 },
  radio: { angle: Math.PI * 1.78, distance: 1.32 },
  watchtower: { angle: Math.PI * 0.25, distance: 1 }
});

/** Structures construites en volumes dans la vue immersive WebGL (voir base3d.js) : pas d'image au sol. */
export const BASE_3D_STRUCTURES = Object.freeze(["watchtower", "workshop", "infirmary", "generator", "radio"]);

// Traces de pas et de pneus : mémoire visuelle de courte durée, jamais sauvegardée.
const TRAIL_LIFETIME_MS = 22_000;
const TRAIL_LIMIT = 60;
const trail = { key: "", marks: [] };

/**
 * Ajoute une trace quand l'acteur a parcouru assez de distance ; purge les vieilles.
 * @param {{ key: string, marks: Array<{ pos: {lat:number,lng:number}, heading: number, tyre: boolean, at: number }> }} memory
 * @param {{lat:number,lng:number}} pos
 * @param {number} heading
 * @param {boolean} tyre
 * @param {number} now
 */
export function recordTrail(memory, pos, heading, tyre, now) {
  const last = memory.marks.at(-1);
  const spacing = tyre ? 3.2 : 1.8;
  if (!last || distanceMeters(last.pos, pos) >= spacing || last.tyre !== tyre) {
    if (!last || distanceMeters(last.pos, pos) < 40) memory.marks.push({ pos: { ...pos }, heading, tyre, at: now });
    else memory.marks = [{ pos: { ...pos }, heading, tyre, at: now }];
  }
  while (memory.marks.length > TRAIL_LIMIT || (memory.marks[0] && now - memory.marks[0].at > TRAIL_LIFETIME_MS)) memory.marks.shift();
  return memory;
}

function drawTrails(ctx, project, state, options) {
  const now = animationNow(options);
  const key = `${state.seed ?? 0}:${state.base?.pos?.lat}:${state.base?.pos?.lng}`;
  if (trail.key !== key || (trail.marks.at(-1)?.at ?? 0) > now) {
    trail.key = key;
    trail.marks = [];
  }
  if (state.player?.pos && state.player.health > 0) {
    recordTrail(trail, state.player.pos, state.player.heading ?? 0, Boolean(state.vehicle?.active), now);
  }
  const foot = artImage(FX_ART.footprints);
  const tyre = artImage(FX_ART.tyre);
  if (!foot && !tyre) return;
  const scale = spriteScaleForZoom(options.zoom);
  ctx.save();
  for (const mark of trail.marks.slice(0, -1)) {
    const image = mark.tyre ? tyre : foot;
    const point = image ? project(mark.pos) : null;
    if (!point) continue;
    const fade = 1 - (now - mark.at) / TRAIL_LIFETIME_MS;
    const size = (mark.tyre ? 40 : 16) * scale;
    ctx.globalAlpha = Math.max(0, fade) * 0.55;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.rotate(viewHeading(mark.heading));
    ctx.drawImage(image, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
  ctx.restore();
}

const NPC_ATLAS_BY_ROLE = Object.freeze({ guard: "npc-guard", scout: "npc-guard", medic: "npc-medic" });

/**
 * Patrouille décorative du survivant n°index : va-et-vient sur un arc de
 * l'enceinte, avec pauses naturelles quand la vitesse s'annule.
 * @param {number} index
 * @param {number} nowMs
 */
export function survivorPatrol(index, nowMs) {
  const ring = 0.28 + ((index * 0.37) % 0.42);
  const centerAngle = index * 2.399963;
  const omega = (Math.PI * 2) / (9000 + (index % 3) * 1700);
  const phase = nowMs * omega + index * 1.7;
  const swing = 0.55;
  const angle = centerAngle + swing * Math.sin(phase);
  const angularSpeed = swing * Math.cos(phase);
  // Tangente au cercle dans le sens du déplacement ; 0 = nord (haut de l'écran).
  const tangent = angle + (angularSpeed >= 0 ? Math.PI / 2 : -Math.PI / 2);
  return {
    x: Math.cos(angle) * ring,
    y: Math.sin(angle) * ring,
    heading: tangent + Math.PI / 2,
    moving: Math.abs(angularSpeed) > swing * 0.3
  };
}

function drawBaseSurvivors(ctx, project, state, visible, options) {
  const roster = Array.isArray(state.base?.roster) ? state.base.roster : [];
  if (!roster.length) return;
  const center = project(state.base.pos);
  if (!center || !visible(center, 220)) return;
  const east = project(offsetMeters(state.base.pos, state.base.radius, 0));
  const radius = east ? Math.max(12, Math.hypot(east.x - center.x, east.y - center.y)) : 45;
  const now = options.reducedMotion ? 0 : animationNow(options);
  const size = Math.max(22, Math.min(60, radius * 0.66));
  for (let index = 0; index < Math.min(6, roster.length); index += 1) {
    const survivor = roster[index];
    if (survivor?.injured) continue;
    const patrol = survivorPatrol(index, now);
    if (options.billboards) {
      // Vue immersive : survivant debout, allié (ni yeux luisants ni chevron d'alerte).
      const role = NPC_ATLAS_BY_ROLE[survivor?.role] ?? "npc-worker";
      options.billboards.push({
        id: `npc-${index}`, figure: role.slice(4), x: center.x + patrol.x * radius, y: center.y + patrol.y * radius,
        height: size, moving: patrol.moving, fast: false, heading: viewHeading(patrol.heading), hurt: false,
        boss: false, front: true, health: null, ally: true
      });
      continue;
    }
    ctx.save();
    ctx.translate(center.x + patrol.x * radius, center.y + patrol.y * radius);
    drawSpriteFrame(ctx, NPC_ATLAS_BY_ROLE[survivor?.role] ?? "npc-worker", patrol.moving ? "walk" : "idle", patrol.heading, now + index * 377, {
      displaySize: size,
      reducedMotion: options.reducedMotion
    });
    ctx.restore();
  }
}

/** @param {readonly string[]} [standing] structures debout en 3D, non peintes au sol */
function drawBaseStructures(ctx, structures, radius, standing = []) {
  const baseSize = Math.max(18, Math.min(62, radius * 0.52));
  ctx.save();
  ctx.shadowColor = COLORS.shadow;
  ctx.shadowBlur = 6;
  for (const [id, slot] of Object.entries(BASE_STRUCTURE_SLOTS)) {
    const level = Math.max(0, Math.floor(Number(structures[id]) || 0));
    if (standing.includes(id)) continue;
    const image = level > 0 ? artImage(STRUCTURE_MAP_ART[id]) : null;
    if (!image) continue;
    const size = baseSize * (1 + Math.min(3, level - 1) * 0.1);
    // Une tour de guet par niveau (jusqu'à quatre), sur les diagonales de la palissade.
    const copies = id === "watchtower" ? Math.min(4, level) : 1;
    for (let index = 0; index < copies; index += 1) {
      const angle = slot.angle + index * Math.PI / 2;
      ctx.drawImage(image, Math.cos(angle) * radius * slot.distance - size / 2, Math.sin(angle) * radius * slot.distance - size / 2, size, size);
    }
  }
  ctx.restore();
}

function drawTravelPath(ctx, project, state) {
  const target = state.player.target;
  if (!target) return;
  const start = project(state.player.pos);
  const end = project(target);
  if (!start || !end) return;
  ctx.save();
  ctx.strokeStyle = "rgba(216,255,122,.72)";
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 7]);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = COLORS.player;
  ctx.beginPath();
  ctx.arc(end.x, end.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPois(ctx, project, state, visible, options) {
  const zoom = options.zoom ?? 17;
  for (const poi of state.pois) {
    if (!poi.discovered) continue;
    const point = project(poi.pos);
    if (!point || !visible(point)) continue;
    const config = POI_TYPES[poi.type] ?? POI_TYPES.house;
    const selected = poi.id === state.selectedPoiId;
    const propArt = artImage(PROP_ART[poi.type] ?? PROP_ART.house);
    const radius = (selected ? 16 : 12) * (propArt ? 1.55 : 1);
    const hasNest = Boolean(poi.nest?.active);
    const hasSignal = Boolean(poi.campaignSignalPart && !poi.signalPartCollected);

    ctx.save();
    ctx.translate(point.x, point.y);

    if (poi.outpost) {
      const safePulse = 25 + Math.sin(performanceNow() * 0.002 + point.x) * 3;
      ctx.fillStyle = "rgba(116,245,157,.06)";
      ctx.strokeStyle = "rgba(116,245,157,.42)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, safePulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (hasNest) {
      const pulse = 1 + Math.sin(performanceNow() * 0.006 + point.y) * 0.13;
      ctx.strokeStyle = "rgba(255,75,85,.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, (radius + 7) * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (hasSignal || poi.missionMarker) {
      ctx.strokeStyle = hasSignal ? "rgba(255,207,90,.75)" : "rgba(108,167,255,.75)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 5 + Math.sin(performanceNow() * 0.004) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Pastille de mission flottante au-dessus de l'objectif.
    const missionIcon = poi.missionMarker ? artImage(ICON_ART.missions[poi.missionMarker]) : null;
    if (missionIcon) {
      const bob = options.reducedMotion ? 0 : Math.sin(performanceNow() * 0.003 + point.x) * 3;
      const badge = 26;
      const y = -radius * 1.25 - badge / 2 + bob;
      ctx.fillStyle = "rgba(6, 14, 22, .88)";
      ctx.strokeStyle = COLORS.mission;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, y, badge / 2 + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.drawImage(missionIcon, -badge / 2, y - badge / 2, badge, badge);
    }

    if (selected) {
      ctx.strokeStyle = COLORS.selected;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, radius + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (state.activity?.poiId === poi.id) {
      // Anneau de fouille / nettoyage : progression, rouge si des défenseurs bloquent.
      const ratio = Math.max(0, Math.min(1, state.activity.elapsed / Math.max(0.1, state.activity.duration)));
      const ring = radius * 1.32 + 6;
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(0,0,0,.6)";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 0, ring, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = state.activity.blocked ? COLORS.danger : COLORS.signal;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, ring, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
      if (!state.activity.blocked && !options.reducedMotion) {
        const sweep = performanceNow() * 0.004;
        ctx.globalCompositeOperation = "lighter";
        const beam = ctx.createRadialGradient(0, 0, 0, 0, 0, ring);
        beam.addColorStop(0, "rgba(255,230,160,.28)");
        beam.addColorStop(1, "rgba(255,230,160,0)");
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, ring, sweep - 0.35, sweep + 0.35);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (propArt) {
      drawPoiArt(ctx, propArt, poi, radius, hasNest, hasSignal, poi.vehicleWreck && !state.vehicle?.discovered);
      if (poi.outpost && options.billboards) {
        // Vue immersive : sentinelle debout, alliée, devant la barricade.
        const now = options.reducedMotion ? 0 : animationNow(options);
        options.billboards.push({
          id: `sentinel-${poi.id}`, figure: "guard", x: point.x - radius * 0.55, y: point.y + radius * 0.35, height: radius,
          moving: false, fast: false, heading: viewHeading(Math.sin(now / 2600 + point.x) * 1.4), hurt: false,
          boss: false, front: true, health: null, ally: true
        });
      } else if (poi.outpost) {
        // Sentinelle de l'avant-poste qui balaie lentement l'horizon.
        const now = options.reducedMotion ? 0 : animationNow(options);
        ctx.save();
        ctx.translate(-radius * 0.55, radius * 0.35);
        drawSpriteFrame(ctx, "npc-guard", "idle", Math.sin(now / 2600 + point.x) * 1.4, now, { displaySize: Math.max(18, radius * 0.9), reducedMotion: options.reducedMotion });
        ctx.restore();
      }
    } else {
    ctx.shadowColor = COLORS.shadow;
    ctx.shadowBlur = 8;
    ctx.fillStyle = poi.outpost
      ? "rgba(11,46,24,.94)"
      : hasNest
        ? "rgba(75,12,20,.94)"
        : poi.looted
          ? "rgba(35,44,40,.86)"
          : "rgba(15,24,18,.92)";
    ctx.strokeStyle = poi.outpost
      ? COLORS.base
      : hasNest
        ? COLORS.danger
        : poi.looted
          ? COLORS.looted
          : selected
            ? COLORS.selected
            : hasSignal
              ? COLORS.selected
              : COLORS.poi;
    ctx.lineWidth = selected ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.fillStyle = poi.outpost ? COLORS.base : hasNest ? "#ff9aa1" : poi.looted ? COLORS.looted : selected || hasSignal ? COLORS.selected : COLORS.poi;
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const icon = poi.outpost ? "⌂" : hasNest ? "⌬" : poi.vehicleWreck && !state.vehicle.discovered ? "▰" : poi.looted ? "✓" : config.icon;
    ctx.fillText(icon, 0, 0);
    }

    if (selected || zoom >= 18.2) {
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const text = poi.outpost ? "Avant-poste" : hasNest ? `Nid infecté ${poi.nest.strength}` : poi.looted ? "Fouillé" : config.label;
      const metrics = ctx.measureText(text);
      const boxWidth = metrics.width + 12;
      ctx.fillStyle = "rgba(5,9,7,.86)";
      roundRect(ctx, -boxWidth / 2, radius + 7, boxWidth, 20, 5);
      ctx.fill();
      ctx.fillStyle = hasNest ? "#ff9aa1" : selected ? COLORS.selected : "#f0f5eb";
      ctx.fillText(text, 0, radius + 17);
    }
    ctx.restore();
  }
}

const infectedEyes = [];

function drawInfectedEyes(ctx, state) {
  const darkness = nightDarkness(state.totalMinutes ?? 0);
  if (darkness > 0.2 && infectedEyes.length) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const eye of infectedEyes.slice(0, 260)) {
      ctx.globalAlpha = Math.min(1, darkness) * 0.9;
      ctx.shadowColor = eye.boss ? "rgba(255,40,60,1)" : "rgba(255,150,40,1)";
      ctx.shadowBlur = 6;
      ctx.fillStyle = eye.boss ? "#ff4258" : "#ffb347";
      ctx.beginPath();
      ctx.arc(eye.x, eye.y, eye.boss ? 1.9 : 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  infectedEyes.length = 0;
}

function drawZombies(ctx, project, state, visible, options) {
  const typeColors = {
    walker: "#c5303b",
    runner: "#e14a3b",
    brute: "#db6c48",
    screamer: "#b13ac6",
    spitter: "#70bd4d",
    armored: "#757c83",
    alpha: "#ff223d"
  };
  for (const zombie of state.zombies) {
    if (zombie.dead) continue;
    const point = project(zombie.pos);
    if (!point || !visible(point)) continue;
    const config = ZOMBIE_TYPES[zombie.type] ?? ZOMBIE_TYPES.walker;
    const size = config.radius;
    const hurt = zombie.health < zombie.maxHealth;
    const action = activeActorAnimation(state, zombie.id);
    const clip = action?.animation === "special"
      ? "special"
      : action?.animation === "attack"
        ? "attack"
        : action?.animation === "hurt" || zombie.stagger > 0
          ? "hurt"
          : zombieIsMoving(zombie, state, config)
            ? "move"
            : "idle";
    const heading = smoothedHeading(zombie.id, action?.heading ?? zombie.heading ?? 0, animationNow(options), options.reducedMotion);
    const progress = action ? effectProgress(action) : undefined;
    const scale = spriteScaleForZoom(options.zoom);

    const displaySize = Math.max(zombie.type === "alpha" ? 62 : 32, size * 4.8 + 12) * scale;
    const healthBar = hurt || ["brute", "armored", "alpha"].includes(zombie.type);
    if (options.billboards) {
      options.billboards.push({
        id: zombie.id, figure: zombie.type, x: point.x, y: point.y, height: displaySize * 1.7,
        moving: clip === "move" || clip === "attack", fast: zombie.type === "runner" || clip === "attack",
        heading: viewHeading(heading), hurt: clip === "hurt", boss: Boolean(config.boss), front: true,
        health: healthBar ? Math.max(0, zombie.health / zombie.maxHealth) : null
      });
      continue;
    }
    if (clip !== "hurt") {
      // Yeux luisants, dessinés après le voile de nuit.
      const headX = point.x + Math.sin(heading) * displaySize * 0.3;
      const headY = point.y - Math.cos(heading) * displaySize * 0.3;
      const spread = displaySize * 0.05;
      infectedEyes.push({ x: headX + Math.cos(heading) * spread, y: headY + Math.sin(heading) * spread, boss: Boolean(config.boss) });
      infectedEyes.push({ x: headX - Math.cos(heading) * spread, y: headY - Math.sin(heading) * spread, boss: Boolean(config.boss) });
    }
    ctx.save();
    ctx.translate(point.x, point.y);
    const spriteDrawn = drawSpriteFrame(ctx, zombie.type, clip, heading, animationNow(options), {
      displaySize,
      offset: stableAnimationOffset(zombie.id),
      progress,
      reducedMotion: options.reducedMotion,
      tint: config.boss ? "rgba(255,34,61,.8)" : "rgba(0,0,0,.7)",
      shadowBlur: config.boss ? 15 : 6
    });
    if (!spriteDrawn) {
      ctx.rotate(viewHeading(heading));
      ctx.shadowColor = config.boss ? "rgba(255,34,61,.9)" : "rgba(0,0,0,.8)";
      ctx.shadowBlur = config.boss ? 18 : 7;
      ctx.fillStyle = zombie.wave && zombie.type === "walker" ? "#ff3948" : typeColors[zombie.type] ?? "#c5303b";
      ctx.strokeStyle = config.boss ? "#ffcf5a" : "#320a0e";
      ctx.lineWidth = config.boss ? 2.4 : 1.5;

      if (zombie.type === "runner") {
        ctx.beginPath();
        ctx.moveTo(0, -size - 3);
        ctx.lineTo(size, size + 3);
        ctx.lineTo(0, size);
        ctx.lineTo(-size, size + 3);
        ctx.closePath();
      } else if (zombie.type === "brute" || zombie.type === "armored") {
        polygon(ctx, 0, 0, size + 2, zombie.type === "armored" ? 8 : 6, Math.PI / 6);
      } else if (zombie.type === "screamer") {
        polygon(ctx, 0, 0, size + 1, 4, Math.PI / 4);
      } else if (zombie.type === "spitter") {
        polygon(ctx, 0, 0, size + 1, 5, -Math.PI / 2);
      } else if (zombie.type === "alpha") {
        polygon(ctx, 0, 0, size + 2, 7, -Math.PI / 2);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, size, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      if (zombie.type === "armored") {
        ctx.strokeStyle = "rgba(225,235,239,.65)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-size * .65, -size * .2);
        ctx.lineTo(size * .65, -size * .2);
        ctx.stroke();
      }

      ctx.fillStyle = zombie.type === "spitter" ? "#d6ff9b" : "#f7e7c5";
      ctx.beginPath();
      ctx.arc(-2, -1, 1.1, 0, Math.PI * 2);
      ctx.arc(2, -1, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (healthBar) {
      const ratio = Math.max(0, zombie.health / zombie.maxHealth);
      const barWidth = config.boss ? 36 : 22;
      ctx.fillStyle = "rgba(0,0,0,.78)";
      ctx.fillRect(point.x - barWidth / 2, point.y - size - 11, barWidth, 4);
      ctx.fillStyle = ratio < 0.3 ? "#ff4b55" : config.boss ? "#ffcf5a" : "#d9ef79";
      ctx.fillRect(point.x - barWidth / 2, point.y - size - 11, barWidth * ratio, 4);
    }
  }
}

function drawVehicle(ctx, project, state, visible, options) {
  // Vue immersive WebGL : le fourgon est un volume (base3d.js).
  if (!state.vehicle?.repaired || state.vehicle.active || options.base3d) return;
  const parkedPosition = state.vehicle.pos;
  if (!parkedPosition) return;
  const point = project(parkedPosition);
  if (!point || !visible(point, 40)) return;

  const conditionRatio = Math.max(0, Math.min(1, state.vehicle.condition / Math.max(1, state.vehicle.maxCondition)));
  const heading = state.vehicle.heading ?? -0.32;
  const clip = conditionRatio <= 0 ? "disabled" : "parked";
  const scale = spriteScaleForZoom(options.zoom);
  ctx.save();
  ctx.translate(point.x, point.y);
  const spriteDrawn = drawSpriteFrame(ctx, "vehicle", clip, heading, animationNow(options), {
    displaySize: 58 * scale,
    reducedMotion: options.reducedMotion,
    tint: conditionRatio < 0.25 ? COLORS.danger : "rgba(0,0,0,.7)",
    shadowBlur: 8
  });
  if (!spriteDrawn) {
    ctx.rotate(viewHeading(heading));
    drawVehicleFallback(ctx, conditionRatio, 0.72);
  }
  ctx.restore();

  if (conditionRatio > 0 && conditionRatio < 0.35) drawVehicleSmoke(ctx, point, conditionRatio, options.reducedMotion);

  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,.78)";
  ctx.fillRect(point.x - 12, point.y + 16, 24, 4);
  ctx.fillStyle = conditionRatio < 0.25 ? COLORS.danger : COLORS.vehicle;
  ctx.fillRect(point.x - 12, point.y + 16, 24 * conditionRatio, 4);
  ctx.restore();
}

function drawPlayer(ctx, project, state, visible, options) {
  const point = project(state.player.pos);
  if (!point || !visible(point)) return;
  const action = activeActorAnimation(state, "player");
  const terminal = state.player.health <= 0 || state.player.infection >= 100;
  const clip = terminal
    ? "death"
    : action?.animation
      ? action.animation
      : state.player.invulnerability > 0
        ? "hurt"
        : state.player.target && !state.activity
          ? state.movementMode === "sprint" ? "sprint" : "walk"
          : "idle";
  const heading = smoothedHeading("player", action?.heading ?? state.player.heading ?? 0, animationNow(options), options.reducedMotion);
  const progress = action ? effectProgress(action) : undefined;
  const scale = spriteScaleForZoom(options.zoom);
  const useVehicle = state.vehicle.active && !terminal;
  ctx.save();
  ctx.translate(point.x, point.y);
  if (!options.reducedMotion && (clip === "sprint" || (useVehicle && state.player.target))) {
    // Poussière soulevée derrière le survivant ou le fourgon.
    const now = animationNow(options);
    for (let index = 0; index < 3; index += 1) {
      const phase = ((now / 520) + index / 3) % 1;
      const back = (14 + phase * 26) * scale;
      const side = Math.sin((index + 1) * 2.4) * 8 * scale;
      drawFxSprite(ctx, FX_ART.dust,
        -Math.sin(heading) * back + Math.cos(heading) * side,
        Math.cos(heading) * back + Math.sin(heading) * side,
        (16 + phase * 22) * scale, phase * 2 + index, (1 - phase) * .55);
    }
  }
  let spriteDrawn = false;
  if (options.billboards && !useVehicle && !terminal) {
    // Le survivant est vu de dos quand il s'éloigne de la caméra (vers le nord).
    options.billboards.push({
      id: "player", figure: "player", x: point.x, y: point.y, height: 48 * scale * 1.75,
      moving: clip === "walk" || clip === "sprint", fast: clip === "sprint", heading: viewHeading(heading),
      hurt: clip === "hurt", boss: false, front: Math.cos(viewHeading(heading)) < -0.2, health: null, player: true
    });
    spriteDrawn = true;
  } else if (useVehicle && options.base3d) {
    spriteDrawn = true;
  } else if (useVehicle) {
    const conditionRatio = Math.max(0, Math.min(1, state.vehicle.condition / Math.max(1, state.vehicle.maxCondition)));
    spriteDrawn = drawSpriteFrame(
      ctx,
      "vehicle",
      state.player.target ? "drive" : "idle",
      smoothedHeading("vehicle-active", state.vehicle.heading ?? state.player.heading ?? 0, animationNow(options), options.reducedMotion),
      animationNow(options),
      {
        displaySize: 62 * scale,
        offset: stableAnimationOffset("vehicle-active"),
        reducedMotion: options.reducedMotion,
        tint: conditionRatio < 0.25 ? COLORS.danger : "rgba(108,167,255,.75)",
        shadowBlur: 10
      }
    );
    if (conditionRatio < 0.35) drawVehicleSmoke(ctx, { x: 0, y: 0 }, conditionRatio, options.reducedMotion);
  } else {
    const skinFilter = terminal || clip === "hurt" ? "none" : activeSkin(state).filter;
    if (skinFilter !== "none") ctx.filter = skinFilter;
    spriteDrawn = drawSpriteFrame(ctx, "player", clip, heading, animationNow(options), {
      displaySize: 48 * scale,
      offset: stableAnimationOffset("player"),
      progress,
      reducedMotion: options.reducedMotion,
      tint: terminal ? COLORS.danger : "rgba(216,255,122,.75)",
      shadowBlur: 10
    });
    ctx.filter = "none";
  }
  if (!spriteDrawn) {
    ctx.rotate(viewHeading(useVehicle ? state.vehicle.heading ?? state.player.heading ?? 0 : heading));
    ctx.shadowColor = useVehicle ? "rgba(108,167,255,.9)" : "rgba(216,255,122,.8)";
    ctx.shadowBlur = 12;
    ctx.fillStyle = useVehicle ? "#80b5ff" : COLORS.player;
    ctx.strokeStyle = "rgba(0,0,0,.9)";
    ctx.lineWidth = 2;
    if (useVehicle) {
      drawVehicleFallback(ctx, Math.max(0, state.vehicle.condition / Math.max(1, state.vehicle.maxCondition)), 1);
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(8, 9);
      ctx.lineTo(0, 6);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = COLORS.playerInner;
      ctx.beginPath();
      ctx.arc(0, 1, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  if (state.player.infection > 55) {
    ctx.strokeStyle = `rgba(212,51,74,${Math.min(.8, state.player.infection / 120)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 19 + Math.sin(performanceNow() * .005) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (state.player.invulnerability > 0) {
    ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(point.x, point.y, 16 + state.player.invulnerability * 9, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawAnimatedCorpses(ctx, project, state, visible, options) {
  for (const effect of state.effects) {
    if (effect.type !== "kill" || !effect.entityType) continue;
    const point = project(effect.to);
    if (!point || !visible(point)) continue;
    ctx.save();
    ctx.translate(point.x, point.y);
    const alpha = Math.min(1, Math.max(0.22, effect.ttl / Math.max(0.01, effect.maxTtl) * 1.6));
    const stain = artImage(FX_ART.stain);
    if (stain) {
      const stainSize = (effect.entityType === "alpha" ? 54 : 32) * spriteScaleForZoom(options.zoom) * Math.min(1, effectProgress(effect) * 2.2);
      ctx.globalAlpha = alpha * .55;
      ctx.drawImage(stain, -stainSize / 2, -stainSize / 2, stainSize, stainSize);
      ctx.globalAlpha = 1;
    }
    const spriteDrawn = drawSpriteFrame(ctx, effect.entityType, "death", effect.heading ?? 0, animationNow(options), {
      displaySize: (effect.entityType === "alpha" ? 66 : effect.entityType === "armored" ? 52 : effect.entityType === "brute" ? 48 : 40) * spriteScaleForZoom(options.zoom),
      progress: effectProgress(effect),
      reducedMotion: options.reducedMotion,
      alpha,
      tint: effect.entityType === "alpha" ? "rgba(255,34,61,.75)" : "rgba(0,0,0,.62)",
      shadowBlur: effect.entityType === "alpha" ? 12 : 5
    });
    if (!spriteDrawn) {
      const size = effect.entityType === "alpha" ? 1.45 : effect.entityType === "brute" || effect.entityType === "armored" ? 1.18 : 1;
      ctx.rotate((effect.heading ?? 0) + Math.PI / 2);
      ctx.globalAlpha = alpha * .72;
      ctx.fillStyle = effect.entityType === "alpha" ? "#8b2632" : "#53262b";
      ctx.strokeStyle = "rgba(0,0,0,.82)";
      ctx.lineWidth = 2;
      roundRect(ctx, -7 * size, -12 * size, 14 * size, 24 * size, 6 * size);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -13 * size, 5 * size, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function activeActorAnimation(state, actorId) {
  for (let index = state.effects.length - 1; index >= 0; index -= 1) {
    const effect = state.effects[index];
    if (effect.actorId === actorId && effect.animation && effect.ttl > 0) return effect;
  }
  return null;
}

function effectProgress(effect) {
  return Math.max(0, Math.min(1, 1 - effect.ttl / Math.max(0.001, effect.maxTtl)));
}

function animationNow(options) {
  return Number.isFinite(options.animationTimeMs) ? options.animationTimeMs : performanceNow();
}

function zombieIsMoving(zombie, state, config) {
  if (zombie.stagger > 0 || !zombie.target) return false;
  const target = zombie.target === "player" ? state.player.pos : state.base.pos;
  const distance = distanceMeters(zombie.pos, target);
  const closeRange = zombie.target === "player"
    ? 1.7 + config.radius * 0.11
    : state.base.wallMaxHealth > 0 && state.base.wallHealth > 0
      ? state.base.radius + 1.5
      : 4.5;
  if (zombie.type === "spitter" && distance <= config.rangedRange && distance > closeRange + 3) return false;
  return distance > closeRange;
}

function drawVehicleFallback(ctx, conditionRatio, scale) {
  ctx.shadowColor = "rgba(0,0,0,.8)";
  ctx.shadowBlur = 9;
  ctx.fillStyle = conditionRatio <= 0 ? "#4b5457" : COLORS.vehicle;
  ctx.strokeStyle = conditionRatio < 0.25 ? COLORS.danger : "rgba(27,18,8,.92)";
  ctx.lineWidth = 1.8;
  roundRect(ctx, -10 * scale, -15 * scale, 20 * scale, 30 * scale, 5 * scale);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.fillStyle = "rgba(20,30,34,.84)";
  roundRect(ctx, -7 * scale, -9 * scale, 14 * scale, 7 * scale, 2 * scale);
  ctx.fill();
  ctx.fillStyle = "rgba(245,231,190,.85)";
  ctx.fillRect(-6.5 * scale, 5 * scale, 13 * scale, 3.5 * scale);
  ctx.fillStyle = "#15191b";
  ctx.fillRect(-12 * scale, -9 * scale, 3 * scale, 7 * scale);
  ctx.fillRect(9 * scale, -9 * scale, 3 * scale, 7 * scale);
  ctx.fillRect(-12 * scale, 5 * scale, 3 * scale, 7 * scale);
  ctx.fillRect(9 * scale, 5 * scale, 3 * scale, 7 * scale);
}

function drawVehicleSmoke(ctx, point, conditionRatio, reducedMotion) {
  const now = reducedMotion ? 0 : performanceNow();
  ctx.save();
  for (let index = 0; index < 3; index += 1) {
    const phase = ((now * 0.00035 + index * .31) % 1);
    ctx.globalAlpha = (1 - phase) * (0.52 - conditionRatio);
    ctx.fillStyle = "#77817c";
    ctx.beginPath();
    ctx.arc(
      point.x - 6 + Math.sin(index * 2.7 + phase * 4) * 4,
      point.y + 8 - phase * 21,
      3 + phase * 5,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }
  ctx.restore();
}

function drawEffects(ctx, project, state, visible) {
  for (const effect of state.effects) {
    const from = project(effect.from);
    const to = project(effect.to);
    if (!from || !to || (!visible(from) && !visible(to))) continue;
    const progress = 1 - effect.ttl / effect.maxTtl;
    const alpha = Math.max(0, effect.ttl / effect.maxTtl);
    ctx.save();
    ctx.globalAlpha = alpha;

    if (effect.type === "tracer") {
      // Carreau d'arbalète : trait fin et pâle, sans éclair de bouche.
      const bolt = effect.weapon === "crossbow";
      ctx.strokeStyle = bolt ? "#d9e4ee" : COLORS.tracer;
      ctx.lineWidth = bolt ? 1.4 : effect.weapon === "rifle" ? 3.2 : 2.5;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      if (progress < .45 && !bolt) {
        drawFxSprite(ctx, FX_ART.muzzle, from.x + Math.cos(angle) * 14, from.y + Math.sin(angle) * 14, 22 * (1 - progress), angle + Math.PI / 2, 1 - progress * 2);
      }
      drawFxSprite(ctx, FX_ART.spark, to.x, to.y, 10 + progress * 10, angle, 1 - progress);
    } else if (effect.type === "melee") {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(from.x, from.y, 12 + progress * 14, -1.2, 1.2);
      ctx.stroke();
    } else if (effect.type === "spit") {
      ctx.strokeStyle = COLORS.poison;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const x = from.x + (to.x - from.x) * progress;
      const y = from.y + (to.y - from.y) * progress;
      if (!drawFxSprite(ctx, FX_ART.acid, x, y, 14 + progress * 8, progress * 6, 1)) {
        ctx.fillStyle = COLORS.poison;
        ctx.beginPath();
        ctx.arc(x, y, 4 + progress * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (effect.type === "explosion") {
      const radius = 8 + progress * 34;
      drawFxSprite(ctx, FX_ART.blast, to.x, to.y, radius * 2.4, progress, 1 - progress * .6);
      drawFxSprite(ctx, FX_ART.smoke, to.x, to.y - progress * 12, radius * 2.8, -progress, progress * .7);
      ctx.fillStyle = `rgba(255,184,70,${Math.max(0, .28 - progress * .2)})`;
      ctx.strokeStyle = progress < .45 ? "#fff2aa" : "#ff8757";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(to.x, to.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      for (let ray = 0; ray < 8; ray += 1) {
        const angle = (ray / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(to.x + Math.cos(angle) * radius * .45, to.y + Math.sin(angle) * radius * .45);
        ctx.lineTo(to.x + Math.cos(angle) * radius * 1.3, to.y + Math.sin(angle) * radius * 1.3);
        ctx.stroke();
      }
    } else if (["hit", "kill", "impact", "player-hit", "scream"].includes(effect.type)) {
      if (effect.type === "hit" || effect.type === "impact") drawFxSprite(ctx, FX_ART.spark, to.x, to.y, 16 + progress * 10, progress * 2, 1);
      const baseRadius = effect.type === "scream" ? 18 : effect.type === "explosion" ? 12 : effect.type === "kill" ? 10 : 6;
      const growth = effect.type === "scream" ? 55 : effect.type === "explosion" ? 38 : 18;
      ctx.strokeStyle = effect.type === "player-hit" ? "#ffffff" : effect.type === "explosion" ? "#ffcf5a" : COLORS.hit;
      ctx.lineWidth = effect.type === "scream" || effect.type === "explosion" ? 3 : 2;
      ctx.beginPath();
      ctx.arc(to.x, to.y, baseRadius + progress * growth, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawWeatherBackdrop(ctx, state, viewport, options = {}) {
  const type = state.weather?.type ?? "clear";
  if (type === "clear") return;
  ctx.save();
  if (type === "fog") {
    ctx.fillStyle = "rgba(205,220,216,.12)";
    ctx.fillRect(0, 0, viewport.width, viewport.height);
  } else if (type === "heat") {
    ctx.fillStyle = "rgba(255,130,45,.07)";
    ctx.fillRect(0, 0, viewport.width, viewport.height);
  } else if (type === "storm") {
    const now = performanceNow();
    const flash = Math.sin(now * .0007) > .992 ? .16 : 0;
    if (flash > 0) {
      ctx.fillStyle = `rgba(220,235,255,${flash})`;
      ctx.fillRect(0, 0, viewport.width, viewport.height);
      // Un éclair peint, placé selon le cycle courant de l'orage.
      const cycle = Math.floor(now * .0007 / (Math.PI * 2));
      const bolt = options.billboards ? null : artImage(FX_ART.lightning);
      if (bolt) {
        const height = viewport.height * .55;
        ctx.globalAlpha = .8;
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(bolt, ((cycle * 0.618) % 1) * (viewport.width - height * .5), 0, height * .5, height);
      }
    }
  }
  ctx.restore();
}

export function drawWeatherForeground(ctx, state, viewport) {
  const type = state.weather?.type ?? "clear";
  if (!["rain", "storm", "fog"].includes(type)) return;
  const now = performanceNow();
  ctx.save();
  const fogTexture = type === "fog" ? artImage(TEXTURE_ART.fog) : null;
  if (fogTexture && typeof ctx.createPattern === "function" && typeof DOMMatrix !== "undefined") {
    // Deux nappes peintes qui dérivent à des vitesses différentes.
    for (const [speed, scale, alpha] of [[.018, 1.6, .34], [-.011, 2.4, .22]]) {
      const pattern = ctx.createPattern(fogTexture, "repeat");
      if (!pattern) break;
      pattern.setTransform(new DOMMatrix().translateSelf(now * speed, now * speed * .35).scaleSelf(scale, scale));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, viewport.width, viewport.height);
    }
  } else if (type === "fog") {
    ctx.globalAlpha = .12;
    for (let index = 0; index < 7; index += 1) {
      const y = ((index * 97 + now * .012) % (viewport.height + 160)) - 80;
      const gradient = ctx.createLinearGradient(0, y, viewport.width, y + 50);
      gradient.addColorStop(0, "rgba(220,230,227,0)");
      gradient.addColorStop(.5, "rgba(220,230,227,.55)");
      gradient.addColorStop(1, "rgba(220,230,227,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, y, viewport.width, 58);
    }
  } else if (artImage(TEXTURE_ART.rain) && typeof ctx.createPattern === "function" && typeof DOMMatrix !== "undefined") {
    const rain = artImage(TEXTURE_ART.rain);
    const layers = type === "storm" ? [[.42, 1, .55], [.3, 1.6, .35]] : [[.28, 1.2, .4]];
    ctx.globalCompositeOperation = "screen";
    for (const [speed, scale, alpha] of layers) {
      const pattern = ctx.createPattern(rain, "repeat");
      if (!pattern) break;
      pattern.setTransform(new DOMMatrix().translateSelf(-now * speed * .27, now * speed).scaleSelf(scale * .5, scale * .5));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, viewport.width, viewport.height);
    }
  } else {
    const count = type === "storm" ? 120 : 72;
    ctx.strokeStyle = type === "storm" ? "rgba(205,228,255,.42)" : "rgba(195,225,255,.3)";
    ctx.lineWidth = type === "storm" ? 1.4 : 1;
    for (let index = 0; index < count; index += 1) {
      const x = (index * 83 + now * .17) % (viewport.width + 160) - 80;
      const y = (index * 151 + now * (type === "storm" ? .42 : .28)) % (viewport.height + 100) - 50;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - (type === "storm" ? 12 : 8), y + (type === "storm" ? 30 : 20));
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Décors de rue déterministes : la grille visible est déduite de la projection
// locale (base, +100 m est, +100 m nord), sans dépendre du fournisseur de carte.
function drawDecor(ctx, project, state, viewport, options = {}) {
  const origin = state.base?.pos;
  if (!origin) return;
  const o = project(origin);
  const e = project(offsetMeters(origin, 100, 0));
  const n = project(offsetMeters(origin, 0, 100));
  if (!o || !e || !n) return;
  const ax = (e.x - o.x) / 100, ay = (e.y - o.y) / 100;
  const bx = (n.x - o.x) / 100, by = (n.y - o.y) / 100;
  const det = ax * by - bx * ay;
  const pxPerMeter = Math.hypot(ax, ay);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9 || pxPerMeter * DECOR_CELL_METERS < 22) return;
  const toLocal = (sx, sy) => {
    const dx = sx - o.x, dy = sy - o.y;
    return { x: (dx * by - bx * dy) / det, y: (ax * dy - dx * ay) / det };
  };
  const corners = [toLocal(0, 0), toLocal(viewport.width, 0), toLocal(0, viewport.height), toLocal(viewport.width, viewport.height)];
  const pad = 12;
  const minX = Math.floor((Math.min(...corners.map((c) => c.x)) - pad) / DECOR_CELL_METERS);
  const maxX = Math.floor((Math.max(...corners.map((c) => c.x)) + pad) / DECOR_CELL_METERS);
  const minY = Math.floor((Math.min(...corners.map((c) => c.y)) - pad) / DECOR_CELL_METERS);
  const maxY = Math.floor((Math.max(...corners.map((c) => c.y)) + pad) / DECOR_CELL_METERS);
  if ((maxX - minX + 1) * (maxY - minY + 1) > 2500) return;
  const keepClear = decorZones(state, localMeters);
  const mapRotation = Math.atan2(ay, ax);
  ctx.save();
  ctx.globalAlpha = .92;
  ctx.shadowColor = COLORS.shadow;
  ctx.shadowBlur = 6;
  for (let cx = minX; cx <= maxX; cx += 1) {
    for (let cy = minY; cy <= maxY; cy += 1) {
      const decor = decorAt(state.seed ?? 0, cx, cy);
      if (!decor) continue;
      if (!decorClear(decor, keepClear)) continue;
      // Vue immersive WebGL : seuls les débris restent peints, le reste est debout (base3d.js).
      if (options.base3d && decor.kind !== "debris") continue;
      const image = artImage(DECOR_ART[decor.kind]);
      if (!image) continue;
      const point = project(latLngFromLocalMeters(origin, decor.x, decor.y));
      if (!point) continue;
      // Même exagération que les sprites d’acteurs pour rester lisible.
      const size = decor.meters * pxPerMeter * 3.4;
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.rotate(decor.rotation + mapRotation);
      ctx.drawImage(image, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawPoiArt(ctx, image, poi, radius, hasNest, hasSignal, hasWreck = false) {
  const size = radius * 2.3;
  ctx.save();
  ctx.shadowColor = COLORS.shadow;
  ctx.shadowBlur = 9;
  if (poi.looted && !poi.outpost) ctx.globalAlpha *= .58;
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
  const overlay = hasNest ? artImage(MAP_ART.nest) : poi.outpost ? artImage(MAP_ART.outpost) : null;
  if (overlay) {
    const overlaySize = size * (hasNest ? .78 : .55);
    ctx.drawImage(overlay, hasNest ? -overlaySize / 2 : size * .18, hasNest ? -overlaySize / 2 : size * .1, overlaySize, overlaySize);
  }
  const wreck = hasWreck ? artImage(DECOR_ART["burnt-car"]) : null;
  if (wreck) ctx.drawImage(wreck, -size * .05, size * .02, size * .5, size * .5);
  const signal = hasSignal ? artImage(MAP_ART.signal) : null;
  if (signal) ctx.drawImage(signal, -size * .5, size * .12, size * .4, size * .4);
  if (poi.looted && !poi.outpost && !hasNest) {
    ctx.fillStyle = "rgba(5,9,7,.86)";
    ctx.beginPath();
    ctx.arc(size * .34, -size * .34, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.looted;
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✓", size * .34, -size * .34);
  }
}

function drawFxSprite(ctx, src, x, y, size, rotation, alpha) {
  const image = artImage(src);
  if (!image || alpha <= 0 || size <= 0) return false;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, alpha);
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
  ctx.restore();
  return true;
}

function polygon(ctx, x, y, radius, sides, rotation = 0) {
  ctx.beginPath();
  for (let index = 0; index < sides; index += 1) {
    const angle = rotation + (index / sides) * Math.PI * 2;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (index === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function performanceNow() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}
