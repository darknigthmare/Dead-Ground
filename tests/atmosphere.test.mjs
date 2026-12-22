import test from "node:test";
import assert from "node:assert/strict";
import { airMass, atmosphereTarget, blendAtmosphere, fogColor, lightRig, skyRadiance, sunDirection, sunlightColor, WEATHER_SKY } from "../src/atmosphere.js";
import { cameraClipMatrix, immersiveCamera } from "../src/perspective.js";
import { invert4 } from "../src/immersive-gl.js";

test("le soleil se lève à l'est, culmine au sud et passe sous l'horizon la nuit", () => {
  const rise = sunDirection(6.5 * 60, 45);
  assert.ok(rise[0] > 0.9 && rise[2] > 0 && rise[2] < 0.15);
  const noon = sunDirection(13 * 60, 45);
  assert.ok(noon[1] < 0 && noon[2] > 0.8, "plein sud et haut dans l'hémisphère nord");
  assert.ok(sunDirection(13 * 60, -33)[1] > 0, "plein nord dans l'hémisphère sud");
  assert.ok(sunDirection(19.5 * 60, 45)[0] < -0.9, "couchant à l'ouest");
  assert.ok(sunDirection(0, 45)[2] < 0 && sunDirection(4 * 60, 45)[2] < 0);
  assert.ok(Math.abs(Math.hypot(...noon) - 1) < 1e-9);
});

test("la lumière rougit quand le soleil traverse plus d'air", () => {
  assert.ok(airMass(1) > 0.99 && airMass(1) < 1.01);
  assert.ok(airMass(Math.sin(0.02)) > 20);
  const high = sunlightColor(0.9);
  const low = sunlightColor(0.05);
  assert.ok(high[2] / high[0] > 0.6, "presque blanc à midi");
  assert.ok(low[2] / low[0] < 0.3, "rouge au ras de l'horizon");
  assert.deepEqual(sunlightColor(-0.2), [0, 0, 0]);
});

test("ciel bleu à midi, rouge au couchant, sombre la nuit, gris sous l'orage", () => {
  const noon = atmosphereTarget(13 * 60, "clear", 45);
  const zenith = skyRadiance([0, 0, 1], noon);
  assert.ok(zenith[2] > zenith[0] * 1.5, "zénith bleu");
  const dusk = atmosphereTarget(19.5 * 60, "clear", 45);
  const towardSun = skyRadiance([dusk.sun[0], dusk.sun[1], 0.05], dusk);
  assert.ok(towardSun[0] > towardSun[2] * 2, "horizon rouge côté soleil");
  const night = skyRadiance([0, 0, 1], atmosphereTarget(1 * 60, "clear", 45));
  assert.ok(Math.max(...night) < 0.12);
  const storm = skyRadiance([0, 0, 1], atmosphereTarget(13 * 60, "storm", 45));
  assert.ok(Math.max(...storm) - Math.min(...storm) < 0.06, "gris neutre");
  assert.ok(storm[2] < zenith[2]);
  // La brume prend la couleur du ciel près de l'horizon.
  const fog = fogColor(noon, [0, 1]);
  const horizon = skyRadiance([0, 0.995, 0.1], noon);
  fog.forEach((value, index) => assert.ok(Math.abs(value - horizon[index]) < 0.02));
});

test("la météo règle la couche nuageuse et l'éclairage", () => {
  assert.ok(WEATHER_SKY.storm.coverage > WEATHER_SKY.rain.coverage);
  assert.ok(WEATHER_SKY.rain.coverage > WEATHER_SKY.clear.coverage);
  assert.ok(WEATHER_SKY.clear.coverage > WEATHER_SKY.heat.coverage);
  assert.ok(WEATHER_SKY.fog.bottom < WEATHER_SKY.clear.bottom);
  for (const sky of Object.values(WEATHER_SKY)) assert.ok(sky.top > sky.bottom);
  const lit = (weather) => {
    const rig = lightRig(atmosphereTarget(13 * 60, weather, 45));
    return rig.ambient[1] + rig.sun[1] * rig.dir[2];
  };
  assert.ok(Math.abs(lit("clear") - 1) < 0.1, "sol plat ≈ 1 à midi par ciel clair");
  assert.ok(lit("storm") < lit("rain") && lit("rain") < lit("clear"));
  const night = lightRig(atmosphereTarget(1 * 60, "clear", 45));
  assert.ok(night.dir[2] > 0 && night.sun[0] < 0.1, "la lune éclaire faiblement");
  // Météo inconnue : ciel clair.
  assert.equal(atmosphereTarget(600, "inconnue", 45).coverage, WEATHER_SKY.clear.coverage);
});

test("la météo glisse vers sa cible au lieu de basculer", () => {
  const clear = atmosphereTarget(13 * 60, "clear", 45);
  const storm = atmosphereTarget(13 * 60, "storm", 45);
  assert.equal(blendAtmosphere(null, storm, 1).coverage, storm.coverage);
  const step = blendAtmosphere(clear, storm, 1);
  assert.ok(step.coverage > clear.coverage && step.coverage < storm.coverage);
  assert.deepEqual(step.sun, storm.sun, "l'heure suit immédiatement");
  let current = clear;
  for (let i = 0; i < 300; i += 1) current = blendAtmosphere(current, storm, 1);
  assert.ok(Math.abs(current.coverage - storm.coverage) < 0.01);
  assert.equal(blendAtmosphere(clear, storm, -5).coverage, clear.coverage);
});

test("l'inverse de la caméra ramène l'écran vers le monde (rayons du ciel)", () => {
  const camera = immersiveCamera(1440, 1000, 3);
  const cam = cameraClipMatrix(camera);
  const inverse = invert4(cam);
  assert.ok(inverse);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += cam[k * 4 + row] * inverse[col * 4 + k];
      assert.ok(Math.abs(sum - (row === col ? 1 : 0)) < 1e-3, `${row},${col}`);
    }
  }
  assert.equal(invert4(new Float32Array(16)), null);
});

test("la carte d'ombre projette le long des rayons du soleil", async () => {
  const { shadowMatrix } = await import("../src/immersive-gl.js");
  const apply = (m, p) => [0, 1, 2].map((row) => m[row] * p[0] + m[4 + row] * p[1] + m[8 + row] * p[2] + m[12 + row]);
  for (const sun of [[0.24, -0.48, 0.85], [-0.9, 0.1, 0.42], [0, 0, 1]]) {
    const length = Math.hypot(...sun);
    const m = shadowMatrix(sun, [10, -20, 50], 260, 390);
    const center = apply(m, [10, -20, 50]);
    center.forEach((value) => assert.ok(Math.abs(value) < 1e-5));
    // Un toit et le point du sol qu'il ombre tombent au même texel ; le sol est plus profond.
    const roof = [40, 30, 80];
    const ground = roof.map((value, index) => value - (sun[index] / length) * 60);
    const a = apply(m, roof);
    const b = apply(m, ground);
    assert.ok(Math.abs(a[0] - b[0]) < 1e-5 && Math.abs(a[1] - b[1]) < 1e-5);
    assert.ok(b[2] > a[2]);
    // Bord de la zone : rayon 260 m.
    const side = apply(m, [10 + 260 * (sun[2] === 1 ? 1 : sun[1] / Math.hypot(sun[0], sun[1])), -20 - 260 * (sun[2] === 1 ? 0 : sun[0] / Math.hypot(sun[0], sun[1])), 50]);
    assert.ok(Math.abs(Math.abs(side[0]) - 1) < 1e-4);
  }
});

test("eau : houle selon le vent, ronds de pluie sous l'averse, reflets du ciel", async () => {
  const { waterLook } = await import("../src/atmosphere.js");
  const clear = waterLook(atmosphereTarget(13 * 60, "clear", 45));
  const storm = waterLook(atmosphereTarget(13 * 60, "storm", 45));
  const rain = waterLook(atmosphereTarget(13 * 60, "rain", 45));
  assert.ok(storm.waveAmp > clear.waveAmp);
  assert.equal(clear.rain, 0);
  assert.ok(rain.rain > 0 && storm.rain === 1);
  assert.ok(clear.zenith[2] > clear.zenith[0], "le ciel bleu se reflète");
  for (const look of [clear, storm, rain]) for (const value of [...look.cloud, ...look.horizon]) assert.ok(value >= 0 && value <= 1);
  const night = waterLook(atmosphereTarget(1 * 60, "clear", 45));
  assert.ok(Math.max(...night.cloud) < Math.max(...clear.cloud));
});
