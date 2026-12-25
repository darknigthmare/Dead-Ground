/**
 * Atmosphère de la vue immersive WebGL : course du soleil et de la lune selon
 * l'heure de jeu et la latitude, couleur de la lumière après traversée de l'air
 * (masse d'air de Kasten-Young), lumière ambiante du ciel, et état météo
 * continu (couverture et épaisseur des nuages, brume, vent) qui glisse d'un
 * temps à l'autre au lieu de basculer. Calculs purs, sans WebGL : testables.
 * Repère : x est, y nord, z haut.
 */
import { nightDarkness } from "./renderer.js";

const SUNRISE = 6.25 * 60;
const SUNSET = 19.75 * 60;
const NIGHT_LENGTH = 1440 - (SUNSET - SUNRISE);
/** Épaisseur optique au zénith (Rayleigh + aérosols) par canal. */
const EXTINCTION = Object.freeze([0.1, 0.17, 0.32]);

/**
 * Météo → ciel : couverture nuageuse (0–1), densité, base et sommet des
 * nuages (m), brume (aérosols, 1 = air clair) et brouillard au sol (0–1).
 */
export const WEATHER_SKY = Object.freeze({
  clear: { coverage: 0.32, density: 0.6, bottom: 1500, top: 2600, haze: 1, fog: 0, wind: 6 },
  heat: { coverage: 0.12, density: 0.45, bottom: 2200, top: 3000, haze: 2.4, fog: 0.05, wind: 3 },
  rain: { coverage: 0.82, density: 1.1, bottom: 700, top: 3200, haze: 2, fog: 0.25, wind: 11 },
  storm: { coverage: 0.95, density: 1.6, bottom: 500, top: 5500, haze: 2.6, fog: 0.35, wind: 18 },
  fog: { coverage: 0.7, density: 0.9, bottom: 300, top: 1100, haze: 3, fog: 1, wind: 2 }
});

/**
 * Direction du soleil (vecteur unitaire vers lui) : lever 6 h 15 à l'est, plein
 * midi au sud (au nord dans l'hémisphère sud), coucher 19 h 45 à l'ouest ; la
 * nuit il passe sous l'horizon. Cohérent avec nightDarkness (nuit 20 h 30 – 5 h 30).
 * @param {number} totalMinutes
 * @param {number} [lat]
 */
export function sunDirection(totalMinutes, lat = 45) {
  const minute = ((Number(totalMinutes) % 1440) + 1440) % 1440;
  const highest = (Math.min(80, Math.max(25, 90 - Math.abs(lat) + 18)) * Math.PI) / 180;
  const deepest = (Math.min(60, Math.max(20, Math.abs(lat) + 5)) * Math.PI) / 180;
  let elevation;
  let azimuth;
  if (minute >= SUNRISE && minute <= SUNSET) {
    const t = (minute - SUNRISE) / (SUNSET - SUNRISE);
    elevation = highest * Math.sin(Math.PI * t);
    azimuth = Math.PI / 2 + Math.PI * t;
  } else {
    const t = (((minute - SUNSET) % 1440) + 1440) % 1440 / NIGHT_LENGTH;
    elevation = -deepest * Math.sin(Math.PI * t);
    azimuth = (Math.PI * 3) / 2 + Math.PI * t;
  }
  // Azimut compté depuis le nord, sens horaire ; hémisphère sud : midi au nord.
  if (lat < 0) azimuth = Math.PI - azimuth;
  return [Math.sin(azimuth) * Math.cos(elevation), Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)];
}

/** Masse d'air relative (1 au zénith, ≈ 38 à l'horizon), Kasten-Young. */
export function airMass(sinElevation) {
  const degrees = (Math.asin(Math.max(-1, Math.min(1, sinElevation))) * 180) / Math.PI;
  if (degrees <= -2) return 40;
  return 1 / (Math.max(0, Math.sin((Math.max(0, degrees) * Math.PI) / 180)) + 0.50572 * (Math.max(0, degrees) + 6.07995) ** -1.6364);
}

/** Couleur de la lumière solaire au sol (0–1 par canal) : blanche au zénith, rouge au ras de l'horizon. */
export function sunlightColor(sinElevation, haze = 1) {
  const mass = airMass(sinElevation);
  const fade = Math.max(0, Math.min(1, (sinElevation + 0.035) / 0.07));
  return EXTINCTION.map((tau, index) => Math.exp(-tau * mass * (index === 0 ? haze * 0.6 + 0.4 : haze * 0.85 + 0.15)) * fade);
}

const mixVec = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t);

/**
 * État cible de l'atmosphère pour une heure, une météo et une latitude.
 * @param {number} totalMinutes
 * @param {string} weather
 * @param {number} [lat]
 */
export function atmosphereTarget(totalMinutes, weather, lat = 45) {
  const sky = WEATHER_SKY[weather] ?? WEATHER_SKY.clear;
  const sun = sunDirection(totalMinutes, lat);
  const moon = [-sun[0], -sun[1], Math.max(0.15, -sun[2] * 0.85)];
  const night = nightDarkness(totalMinutes);
  const sunColor = sunlightColor(sun[2], sky.haze);
  // Lumière du ciel : bleutée de jour, chaude au crépuscule, lune bleue la nuit.
  const day = Math.max(0, Math.min(1, (sun[2] + 0.1) / 0.35));
  const dayAmbient = mixVec([0.62, 0.52, 0.42], [0.42, 0.5, 0.62], Math.min(1, Math.max(0, sun[2] * 3)));
  const ambient = mixVec([0.05, 0.07, 0.12], dayAmbient, day);
  const overcast = sky.coverage * sky.density;
  return {
    sun,
    moon,
    night,
    sunColor,
    ambient,
    coverage: sky.coverage,
    density: sky.density,
    bottom: sky.bottom,
    top: sky.top,
    haze: sky.haze,
    fog: sky.fog,
    wind: sky.wind,
    // Sous un ciel couvert, le soleil direct s'efface au profit du ciel diffus.
    direct: Math.max(0.08, 1 - overcast * 0.75)
  };
}

const BLENDED = ["coverage", "density", "bottom", "top", "haze", "fog", "wind", "direct"];

/**
 * Glissement vers la cible : la météo change en une à deux minutes réelles,
 * l'heure (soleil, couleurs) suit immédiatement.
 * @param {ReturnType<typeof atmosphereTarget> | null} current
 * @param {ReturnType<typeof atmosphereTarget>} target
 * @param {number} dtSeconds
 */
export function blendAtmosphere(current, target, dtSeconds) {
  if (!current) return { ...target };
  const rate = 1 - Math.exp(-Math.max(0, dtSeconds) / 40);
  const next = { ...target };
  for (const key of BLENDED) next[key] = current[key] + (target[key] - current[key]) * rate;
  return next;
}

/** Coefficients de diffusion (épaisseur au zénith) : Rayleigh par canal, Mie gris. */
export const RAYLEIGH = Object.freeze([0.1, 0.24, 0.56]);
export const MIE = 0.1;
/** Absorption de l'ozone (bande de Chappuis) sur le trajet du soleil : crépuscules roses, pas verts. */
export const OZONE = Object.freeze([0.015, 0.06, 0.002]);
export const SKY_EXPOSURE = 4.2;
/** Taille (m) des cellules du champ de nuages. */
export const CLOUD_SCALE = 3200;
/** Fond du ciel nocturne (lumière des étoiles, halo lointain). */
const NIGHT_GLOW = Object.freeze([0.004, 0.007, 0.016]);

/**
 * Luminance du ciel dans une direction (x est, y nord, z haut), diffusion
 * simple dans une atmosphère homogène : bleu au zénith, blanchi à l'horizon,
 * rougi au crépuscule, halo de Mie autour du soleil. Même formule que le
 * shader du ciel (SKY_GLSL), pour que la brume au sol prenne la couleur du ciel.
 * @param {number[]} dir direction normalisée
 * @param {{ sun: number[], moon: number[], haze: number, coverage: number, density: number, fog?: number }} atm
 * @returns {number[]} couleur 0–1 après exposition
 */
export function skyRadiance(dir, atm) {
  const z = Math.max(dir[2], 0);
  const radiance = [0, 0, 0];
  const light = (body, power, tint) => {
    const mu = dir[0] * body[0] + dir[1] * body[1] + dir[2] * body[2];
    const viewMass = 1 / (z + 0.1);
    const bodyMass = 1 / (Math.max(body[2], -0.05) + 0.06);
    const fade = Math.max(0, Math.min(1, (body[2] + 0.12) / 0.14));
    const g = 0.76;
    const phaseR = 0.75 * (1 + mu * mu);
    const phaseM = (0.08 * (1 - g * g)) / (1 + g * g - 2 * g * mu) ** 1.5;
    for (let c = 0; c < 3; c += 1) {
      const r = RAYLEIGH[c];
      const m = MIE * atm.haze;
      const total = r + m;
      const scatter = ((r * phaseR + m * phaseM) / total) * (1 - Math.exp(-total * viewMass));
      radiance[c] += power * tint[c] * fade * scatter * Math.exp(-(total * 0.7 + OZONE[c]) * bodyMass);
    }
  };
  light(atm.sun, 1, [1, 1, 1]);
  light(atm.moon, 0.035, [0.75, 0.85, 1]);
  const overcast = skyOvercast(atm);
  const grey = (radiance[0] + radiance[1] + radiance[2]) / 3;
  return radiance.map((value, c) => {
    const mixed = (value + (grey * 0.8 - value) * overcast) * (1 - overcast * 0.5);
    return 1 - Math.exp(-(mixed + NIGHT_GLOW[c]) * SKY_EXPOSURE);
  });
}

/** Ciel couvert (0–1) : la lumière passe par les nuages, grise et plus faible. */
export function skyOvercast(atm) {
  return Math.max(0, Math.min(1, (atm.coverage * atm.density - 0.2) * 1.1 + (atm.fog ?? 0) * 0.5));
}

/** Couleur de la brume au sol : le ciel juste au-dessus de l'horizon, devant la caméra. */
export function fogColor(atm, forward = [0, 1]) {
  const length = Math.hypot(forward[0], forward[1]) || 1;
  return skyRadiance([forward[0] / length * 0.995, forward[1] / length * 0.995, 0.1], atm);
}

let noonReference = null;

/**
 * Éclairage des volumes et du sol : lumière du ciel (ambiante) et soleil
 * direct teinté, normalisés pour qu'un sol plat à midi par ciel clair vaille 1.
 * @param {ReturnType<typeof atmosphereTarget>} atm
 * @returns {{ ambient: number[], sun: number[], dir: number[] }}
 */
export function lightRig(atm) {
  if (!noonReference) {
    const noon = atmosphereTarget(13 * 60, "clear", 45);
    noonReference = noon.ambient[1] * 0.45 + noon.sunColor[1] * noon.direct * Math.max(0, noon.sun[2]);
  }
  // Sous l'horizon, le soleil n'éclaire plus ; la lune prend un faible relais.
  const sunUp = atm.sun[2] > 0;
  const dir = sunUp ? atm.sun : atm.moon;
  const power = sunUp ? atm.direct : atm.direct * 0.06 * atm.night;
  const tint = sunUp ? atm.sunColor : [0.7, 0.8, 1];
  return {
    // Par ciel couvert, la lumière perdue par le soleil revient en partie, diffuse.
    ambient: atm.ambient.map((value) => (value * 0.45 * (1 - atm.coverage * 0.25) + (1 - atm.direct) * 0.3 * Math.max(0, Math.min(1, (atm.sun[2] + 0.1) / 0.35))) / noonReference),
    sun: tint.map((value) => (value * power) / noonReference),
    dir
  };
}

/**
 * Réglages de l'eau pour une atmosphère : houle selon le vent, ronds de pluie,
 * couleurs du ciel et des nuages qui s'y reflètent (déjà exposées, 0–1).
 * @param {ReturnType<typeof atmosphereTarget>} atm
 */
export function waterLook(atm) {
  const overcast = skyOvercast(atm);
  const cloud = atm.sunColor.map((value, index) => {
    const light = value * Math.max(0, atm.sun[2]) * 1.4 * (1 - overcast * 0.6) + atm.ambient[index] * 0.45 * (1 - overcast * 0.3);
    return 1 - Math.exp(-light * 2.2);
  });
  return {
    waveAmp: 0.6 + atm.wind / 9,
    rain: Math.max(0, Math.min(1, (atm.coverage - 0.7) / 0.2)),
    zenith: skyRadiance([0, 0, 1], atm),
    horizon: skyRadiance([0, 0.995, 0.1], atm),
    cloud
  };
}
