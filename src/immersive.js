import { artImage, SKY_ART, UPRIGHT_ART, UPRIGHT_CELL, UPRIGHT_CLIPS } from "./art.js";
import { groundToScreen3 } from "./perspective.js";
import { drawWeatherForeground, nightDarkness } from "./renderer.js";

/** Teintes du ciel (haut, horizon) de jour selon la météo. */
const DAY_SKY = Object.freeze({
  clear: ["#5f86a6", "#cfd2bf"],
  rain: ["#4a5561", "#8d959a"],
  storm: ["#1f252d", "#4c535a"],
  fog: ["#97a29e", "#c9cdc5"],
  heat: ["#7d9cb0", "#e6c896"]
});
const NIGHT_SKY = ["#04070d", "#18202c"];
const DUSK_SKY = ["#3b4766", "#d98b55"];
const CLOUD_ALPHA = Object.freeze({ clear: 0.45, rain: 0.8, storm: 0.9, fog: 0.35, heat: 0.25 });

function hexToRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mix(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const channel = (i) => Math.round(ca[i] + (cb[i] - ca[i]) * t);
  return `rgb(${channel(0)},${channel(1)},${channel(2)})`;
}

function mixRgb(a, b, t) {
  const ca = a.match(/\d+/g).map(Number);
  const cb = hexToRgb(b);
  const channel = (i) => Math.round(ca[i] + (cb[i] - ca[i]) * t);
  return `rgb(${channel(0)},${channel(1)},${channel(2)})`;
}

/**
 * Couleurs du ciel pour une heure et une météo : jour, crépuscule puis nuit.
 * @param {number} totalMinutes
 * @param {string} weather
 * @returns {{ top: string, horizon: string, darkness: number }}
 */
export function skyColors(totalMinutes, weather) {
  const day = DAY_SKY[weather] ?? DAY_SKY.clear;
  const darkness = nightDarkness(totalMinutes);
  const twilight = Math.max(0, 1 - Math.abs(darkness * 2 - 1)) * (weather === "storm" ? 0.3 : 1);
  const top = mixRgb(mix(day[0], NIGHT_SKY[0], darkness), DUSK_SKY[0], twilight * 0.6);
  const horizon = mixRgb(mix(day[1], NIGHT_SKY[1], darkness), DUSK_SKY[1], twilight * 0.75);
  return { top, horizon, darkness };
}

/**
 * Position du soleil (jour) ou de la lune (nuit) dans le ciel, de 0 à 1 en x
 * et de 0 (zénith) à 1 (horizon) en y.
 * @param {number} totalMinutes
 */
export function celestialPosition(totalMinutes) {
  const minute = ((Number(totalMinutes) % 1440) + 1440) % 1440;
  const sunUp = minute >= 6 * 60 && minute < 20 * 60;
  const start = sunUp ? 6 * 60 : 20 * 60;
  const span = sunUp ? 14 * 60 : 10 * 60;
  const progress = (((minute - start) % 1440) + 1440) % 1440 / span;
  return { sun: sunUp, x: 0.08 + progress * 0.84, y: 1 - Math.sin(Math.PI * progress) * 0.82 };
}

function drawSky(ctx, camera, state, options) {
  const weather = state.weather?.type ?? "clear";
  const colors = skyColors(state.totalMinutes ?? 0, weather);
  // L'horizon visuel est posé sur le bord lointain du sol dessiné : le quartier
  // en silhouette et une brume fine masquent la coupure.
  const horizon = camera.farEdgeY;
  const fogBottom = horizon + camera.height * 0.05;
  const now = options.animationTimeMs ?? 0;

  const gradient = ctx.createLinearGradient(0, 0, 0, horizon);
  gradient.addColorStop(0, colors.top);
  gradient.addColorStop(1, colors.horizon);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, camera.width, horizon + 1);

  // Étoiles par nuit claire.
  if (colors.darkness > 0.3 && weather !== "storm" && weather !== "rain") {
    ctx.fillStyle = "#e9eef7";
    for (let index = 0; index < 90; index += 1) {
      const x = ((index * 7919) % 997) / 997 * camera.width;
      const y = ((index * 104729) % 991) / 991 * horizon * 0.9;
      const twinkle = options.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(now * 0.002 + index);
      ctx.globalAlpha = (colors.darkness - 0.3) * twinkle * (weather === "fog" ? 0.3 : 0.9);
      ctx.fillRect(x, y, index % 7 === 0 ? 2 : 1.2, index % 7 === 0 ? 2 : 1.2);
    }
    ctx.globalAlpha = 1;
  }

  // Soleil ou lune, voilés par la météo.
  const body = celestialPosition(state.totalMinutes ?? 0);
  const veil = weather === "storm" || weather === "rain" ? 0.25 : weather === "fog" ? 0.45 : 1;
  // Quand la caméra pivote, le soleil et le décor du ciel défilent (champ ≈ 90°).
  const turn = (options.bearing ?? 0) * (camera.width / (Math.PI / 2));
  const round = camera.width * 4;
  let bx = (((body.x * camera.width - turn) % round) + round) % round;
  if (bx > camera.width * 2.5) bx -= round;
  const by = 18 + body.y * (horizon - 30);
  const radius = body.sun ? 22 : 14;
  const halo = ctx.createRadialGradient(bx, by, 0, bx, by, radius * 5);
  halo.addColorStop(0, body.sun ? "rgba(255,236,190,.55)" : "rgba(210,225,255,.35)");
  halo.addColorStop(1, "rgba(255,236,190,0)");
  ctx.globalAlpha = veil;
  ctx.fillStyle = halo;
  ctx.fillRect(bx - radius * 5, by - radius * 5, radius * 10, radius * 10);
  ctx.fillStyle = body.sun ? "#fff1c9" : "#e4ebf5";
  ctx.beginPath();
  ctx.arc(bx, by, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Nuages peints qui dérivent, plus denses par pluie et orage.
  const clouds = artImage(SKY_ART.clouds);
  if (clouds) {
    const height = horizon * 0.95;
    const width = clouds.width * (height / clouds.height);
    const drift = options.reducedMotion ? 0 : now * 0.006;
    const offset = -(((drift + (options.parallaxX ?? 0) * 0.15 + turn) % width) + width) % width;
    ctx.globalAlpha = (CLOUD_ALPHA[weather] ?? 0.45) * (1 - colors.darkness * 0.55);
    if (weather === "storm" || weather === "rain" || colors.darkness > 0.5) ctx.filter = "brightness(.55)";
    for (let x = offset; x < camera.width; x += width) ctx.drawImage(clouds, x, horizon * 0.02, width, height);
    ctx.filter = "none";
    ctx.globalAlpha = 1;
  }

  // Éclair d'orage dans le ciel.
  if (weather === "storm" && !options.reducedMotion) {
    const wall = performance.now();
    if (Math.sin(wall * 0.0007) > 0.992) {
      ctx.fillStyle = "rgba(220,235,255,.22)";
      ctx.fillRect(0, 0, camera.width, horizon);
    }
  }

  // Silhouette lointaine du quartier, posée sur l'horizon, puis brume.
  const skyline = artImage(SKY_ART.skyline);
  const fogTop = horizon - camera.height * 0.035;
  const fog = ctx.createLinearGradient(0, fogTop, 0, fogBottom);
  fog.addColorStop(0, colors.horizon.replace("rgb", "rgba").replace(")", ",0)"));
  fog.addColorStop(0.45, colors.horizon);
  fog.addColorStop(1, colors.horizon.replace("rgb", "rgba").replace(")", ",0)"));
  // Avec les vrais bâtiments en 3D, la silhouette peinte n'a plus lieu d'être.
  if (skyline && options.skyline !== false) {
    const height = Math.max(40, camera.height * 0.12);
    const width = skyline.width * (height / skyline.height);
    const scroll = (options.parallaxX ?? 0) * 0.4 + turn;
    const offset = -((scroll % width) + width) % width;
    ctx.filter = `brightness(${(1 - colors.darkness * 0.7).toFixed(2)})`;
    ctx.globalAlpha = weather === "fog" ? 0.45 : 0.9;
    const tile = Math.floor(scroll / width);
    for (let x = offset, index = tile; x < camera.width; x += width, index += 1) {
      // Une répétition sur deux en miroir : la répétition se voit moins.
      ctx.save();
      ctx.translate(x + (index % 2 ? width : 0), horizon - height * 0.62);
      ctx.scale(index % 2 ? -1 : 1, 1);
      ctx.drawImage(skyline, 0, 0, width, height);
      ctx.restore();
    }
    ctx.filter = "none";
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = fog;
  ctx.globalAlpha = 0.8;
  ctx.fillRect(0, fogTop, camera.width, fogBottom - fogTop);
  ctx.globalAlpha = 1;
}

/**
 * Image et cadre d'une figurine debout.
 * @param {{ figure: string, front: boolean, moving: boolean, fast: boolean }} figure
 * @param {number} nowMs
 * @param {number} offset
 * @param {boolean} reducedMotion
 */
export function uprightFrame(figure, nowMs, offset, reducedMotion) {
  const key = figure.figure === "player" ? (figure.front ? "player-front" : "player-back") : figure.figure;
  const clip = figure.moving ? UPRIGHT_CLIPS.walk : UPRIGHT_CLIPS.idle;
  const fps = clip.fps * (figure.fast ? 1.7 : 1);
  const frame = reducedMotion ? 0 : Math.floor(((nowMs + offset) / 1000) * fps) % clip.frames;
  return { src: UPRIGHT_ART[key] ?? UPRIGHT_ART.walker, sx: frame * UPRIGHT_CELL.width, sy: clip.row * UPRIGHT_CELL.height };
}

function idOffset(id) {
  let hash = 0;
  for (const char of String(id)) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 1000;
}

/**
 * Image d'une figurine pour le rendu WebGL : cadre de l'atlas, miroir,
 * teinte (blessure, alpha) et luminosité de nuit.
 */
export function figureFrame(figure, state, options = {}) {
  const darkness = nightDarkness(state?.totalMinutes ?? 0);
  const frame = uprightFrame(figure, options.animationTimeMs ?? 0, idOffset(figure.id), options.reducedMotion);
  const image = artImage(frame.src);
  return {
    image,
    sx: frame.sx,
    sy: frame.sy,
    sw: UPRIGHT_CELL.width,
    sh: UPRIGHT_CELL.height,
    flip: figure.front ? Math.sin(figure.heading) > 0.15 : Math.sin(figure.heading) < -0.15,
    tint: figure.hurt ? [1, 0.2, 0.18, 0.55] : figure.boss ? [1, 0.25, 0.3, 0.18] : [0, 0, 0, 0],
    bright: figure.player ? 1 - darkness * 0.25 : 1 - darkness * 0.55
  };
}

function drawFigures(ctx, camera, figures, state, options, marksOnly = false) {
  const darkness = nightDarkness(state.totalMinutes ?? 0);
  const now = options.animationTimeMs ?? 0;
  const placed = [];
  for (const figure of figures) {
    const screen = groundToScreen3(camera, figure.x, figure.y, figure.h ?? 0);
    if (!screen || screen.y < camera.farEdgeY - 4 || screen.y > camera.height + 200) continue;
    const height = figure.height * screen.scale;
    if (screen.x < -height || screen.x > camera.width + height) continue;
    placed.push({ figure, x: screen.x, y: screen.y, height });
  }
  placed.sort((a, b) => a.y - b.y);
  for (const { figure, x, y, height } of placed) {
    const width = height * (UPRIGHT_CELL.width / UPRIGHT_CELL.height);
    // Brume lointaine : les figurines près de l'horizon s'effacent.
    const distanceFade = Math.min(1, Math.max(0, (y - camera.farEdgeY) / (camera.height * 0.12)));
    ctx.globalAlpha = distanceFade;
    const frame = uprightFrame(figure, now, idOffset(figure.id), options.reducedMotion);
    const image = artImage(frame.src);
    if (!marksOnly) {
      ctx.fillStyle = "rgba(0,0,0,.42)";
      ctx.beginPath();
      ctx.ellipse(x, y, width * 0.32, width * 0.32 * camera.cos * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!image) continue;
    const flip = figure.front ? Math.sin(figure.heading) > 0.15 : Math.sin(figure.heading) < -0.15;
    const lit = figure.player ? 1 - darkness * 0.25 : 1 - darkness * 0.55;
    const filters = [];
    if (lit < 0.99) filters.push(`brightness(${lit.toFixed(2)})`);
    if (figure.hurt) filters.push("sepia(1) saturate(4) hue-rotate(-40deg)");
    if (figure.boss) filters.push("drop-shadow(0 0 6px rgba(255,34,61,.85))");
    else if (figure.player) filters.push("drop-shadow(0 0 4px rgba(216,255,122,.55))");
    if (!marksOnly) {
      ctx.filter = filters.length ? filters.join(" ") : "none";
      ctx.save();
      ctx.translate(x, y);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(image, frame.sx, frame.sy, UPRIGHT_CELL.width, UPRIGHT_CELL.height, -width / 2, -height * 0.985, width, height);
      ctx.restore();
      ctx.filter = "none";
    }
    // Yeux luisants des infectés, la nuit, vus de face.
    if (!figure.player && darkness > 0.2) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = darkness * 0.9 * distanceFade;
      ctx.fillStyle = figure.boss ? "#ff4258" : "#ffb347";
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 6;
      const eyeY = y - height * 0.86;
      const spread = width * 0.06;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x + side * spread, eyeY, Math.max(1.2, height * 0.012), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    if (figure.health !== null && figure.health !== undefined) {
      const barWidth = Math.max(18, width * 0.55);
      ctx.fillStyle = "rgba(0,0,0,.78)";
      ctx.fillRect(x - barWidth / 2, y - height - 8, barWidth, 4);
      ctx.fillStyle = figure.health < 0.3 ? "#ff4b55" : figure.boss ? "#ffcf5a" : "#d9ef79";
      ctx.fillRect(x - barWidth / 2, y - height - 8, barWidth * figure.health, 4);
    }
    ctx.globalAlpha = 1;
  }
}

/**
 * Couche debout de la vue immersive : ciel, horizon, figurines et météo.
 * @param {CanvasRenderingContext2D} ctx
 * @param {ReturnType<import("./perspective.js").immersiveCamera>} camera
 * @param {Array<any>} figures
 * @param {any} state
 * @param {{ reducedMotion?: boolean, animationTimeMs?: number, parallaxX?: number, bearing?: number, skyline?: boolean, layer?: "sky" | "front" }} options
 */
export function drawImmersiveScene(ctx, camera, figures, state, options = {}) {
  ctx.clearRect(0, 0, camera.width, camera.height);
  if (!state) return;
  // Avec WebGL : le ciel passe sous la 3D, les marques et la météo au-dessus.
  if (options.layer !== "front") drawSky(ctx, camera, state, options);
  if (options.layer === "sky") return;
  drawFigures(ctx, camera, figures, state, options, options.layer === "front");
  drawWeatherForeground(ctx, state, { width: camera.width, height: camera.height });
}
