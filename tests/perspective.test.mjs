import test from "node:test";
import assert from "node:assert/strict";
import { groundMatrixCss, groundToScreen, immersiveCamera, screenToGround } from "../src/perspective.js";

const camera = immersiveCamera(1440, 1000);

test("l'ancre du sol tombe sur l'ancre écran à l'échelle 1", () => {
  const point = groundToScreen(camera, camera.anchorX, camera.anchorY);
  assert.ok(Math.abs(point.x - 720) < 1e-9);
  assert.ok(Math.abs(point.y - 680) < 1e-9);
  assert.ok(Math.abs(point.scale - 1) < 1e-9);
});

test("le sol couvre l'écran sous le bord lointain, qui reste sous l'horizon", () => {
  assert.ok(camera.horizonY > 200 && camera.horizonY < 300);
  assert.ok(camera.farEdgeY > camera.horizonY && camera.farEdgeY < 450);
  const bottomLeft = groundToScreen(camera, 0, camera.groundHeight);
  assert.ok(bottomLeft.y >= 1000 && bottomLeft.x <= 0);
  const farLeft = groundToScreen(camera, 0, 0);
  const farRight = groundToScreen(camera, camera.groundWidth, 0);
  assert.ok(farLeft.x <= 0 && farRight.x >= 1440);
});

test("écran ↔ sol sont inverses, rien au-dessus de l'horizon", () => {
  for (const [x, y] of [[100, 900], [720, 500], [1300, 420]]) {
    const ground = screenToGround(camera, x, y);
    const back = groundToScreen(camera, ground.x, ground.y);
    assert.ok(Math.abs(back.x - x) < 1e-6 && Math.abs(back.y - y) < 1e-6);
  }
  assert.equal(screenToGround(camera, 720, camera.horizonY - 5), null);
});

test("la matrice CSS applique la même homographie", () => {
  const m = groundMatrixCss(camera).slice(9, -1).split(",").map(Number);
  for (const [gx, gy] of [[0, 0], [camera.anchorX, camera.anchorY], [300, camera.groundHeight]]) {
    const x = m[0] * gx + m[4] * gy + m[12];
    const y = m[1] * gx + m[5] * gy + m[13];
    const w = m[3] * gx + m[7] * gy + m[15];
    const expected = groundToScreen(camera, gx, gy);
    assert.ok(Math.abs(x / w - expected.x) < 0.01 && Math.abs(y / w - expected.y) < 0.01);
  }
});

import { celestialPosition, skyColors, uprightFrame } from "../src/immersive.js";
import { UPRIGHT_ART, UPRIGHT_CELL } from "../src/art.js";

test("le ciel suit l'heure et la météo", () => {
  const noon = skyColors(12 * 60, "clear");
  const night = skyColors(23 * 60, "clear");
  const storm = skyColors(12 * 60, "storm");
  assert.equal(noon.darkness, 0);
  assert.equal(night.darkness, 1);
  assert.notEqual(noon.top, night.top);
  assert.notEqual(noon.top, storm.top);
  const sum = (rgb) => rgb.match(/\d+/g).map(Number).reduce((a, b) => a + b, 0);
  assert.ok(sum(storm.top) < sum(noon.top), "l'orage assombrit le ciel");
  assert.ok(sum(night.top) < sum(noon.top), "la nuit assombrit le ciel");
});

test("le soleil monte à midi, la lune la nuit", () => {
  const noon = celestialPosition(13 * 60);
  const dawn = celestialPosition(6 * 60 + 10);
  const midnight = celestialPosition(25 * 60);
  assert.ok(noon.sun && dawn.sun && !midnight.sun);
  assert.ok(noon.y < 0.25 && dawn.y > 0.9, "zénith à midi, horizon à l'aube");
  assert.ok(dawn.x < noon.x);
});

test("les figurines debout : dos ou face, marche animée, immobile figée en mouvement réduit", () => {
  const back = uprightFrame({ figure: "player", front: false, moving: true, fast: false }, 250, 0, false);
  const front = uprightFrame({ figure: "player", front: true, moving: false, fast: false }, 250, 0, false);
  assert.equal(back.src, UPRIGHT_ART["player-back"]);
  assert.equal(front.src, UPRIGHT_ART["player-front"]);
  assert.equal(back.sy, UPRIGHT_CELL.height);
  assert.equal(front.sy, 0);
  const frames = new Set([0, 100, 200, 300, 400, 500, 600, 700].map((t) => uprightFrame({ figure: "walker", moving: true }, t, 0, false).sx));
  assert.ok(frames.size >= 6, "la marche défile");
  assert.equal(uprightFrame({ figure: "runner", moving: true }, 777, 0, true).sx, 0);
  assert.equal(uprightFrame({ figure: "inconnu", moving: false }, 0, 0, false).src, UPRIGHT_ART.walker);
});

import { setViewBearing, viewHeading } from "../src/sprites.js";
import { FallbackMapAdapter } from "../src/maps/fallback-map.js";

test("le cap de caméra convertit les caps du monde en caps écran", () => {
  setViewBearing(Math.PI / 2);
  assert.equal(viewHeading(Math.PI / 2), 0, "regard vers l'est : un cap est monte à l'écran");
  setViewBearing(0);
  assert.equal(viewHeading(1), 1);
});

test("caméra tournée : projection exacte autour du survivant, aller-retour sans perte", () => {
  const center = { lat: 45.75, lng: 4.85 };
  const adapter = Object.create(FallbackMapAdapter.prototype);
  adapter.camera = immersiveCamera(1440, 1000);
  adapter.width = adapter.camera.groundWidth;
  adapter.height = adapter.camera.groundHeight;
  adapter.pixelsPerMeter = 1.5;
  adapter.center = center;
  adapter.bearing = Math.PI / 2;
  adapter.targetBearing = Math.PI / 2;
  const north = { lat: center.lat + 0.0005, lng: center.lng };
  adapter.withGroundView(() => {
    const player = adapter.project(center);
    const ahead = adapter.project(north);
    assert.ok(Math.abs(player.x - adapter.camera.anchorX) < 1e-6 && Math.abs(player.y - adapter.camera.anchorY) < 1e-6);
    assert.ok(ahead.x < player.x - 40 && Math.abs(ahead.y - player.y) < 1, "regard vers l'est : le nord est à gauche");
    const back = adapter.unproject(ahead.x, ahead.y);
    assert.ok(Math.abs(back.lat - north.lat) < 1e-9 && Math.abs(back.lng - north.lng) < 1e-9);
  });
  adapter.resetBearing();
  assert.equal(adapter.targetBearing, 0);
  adapter.rotateBy(-Math.PI / 12);
  assert.ok(Math.abs(adapter.targetBearing + Math.PI / 12) < 1e-12);
});

import { cameraClipMatrix, groundToScreen3 } from "../src/perspective.js";

test("caméra 3D : h = 0 retombe sur le sol, la hauteur monte à l'écran, la matrice WebGL concorde", () => {
  const flat = groundToScreen(camera, 900, 1200);
  const same = groundToScreen3(camera, 900, 1200, 0);
  assert.ok(Math.abs(flat.x - same.x) < 1e-9 && Math.abs(flat.y - same.y) < 1e-9);
  const raised = groundToScreen3(camera, camera.anchorX, camera.anchorY, 40);
  assert.ok(raised.y < camera.screenAnchorY - 20, "un toit est plus haut à l'écran");
  const m = cameraClipMatrix(camera);
  for (const [gx, gy, h] of [[camera.anchorX, camera.anchorY, 0], [400, 300, 25], [3000, 1600, 60]]) {
    const clip = [0, 1, 2, 3].map((row) => m[row] * gx + m[4 + row] * gy + m[8 + row] * h + m[12 + row]);
    const expected = groundToScreen3(camera, gx, gy, h);
    const sx = ((clip[0] / clip[3]) + 1) / 2 * camera.width;
    const sy = (1 - clip[1] / clip[3]) / 2 * camera.height;
    assert.ok(Math.abs(sx - expected.x) < 0.05 && Math.abs(sy - expected.y) < 0.05, `${gx},${gy},${h}`);
    const depth = clip[2] / clip[3];
    assert.ok(depth > -1 && depth < 1);
  }
  const near = [0, 1, 2, 3].map((row) => m[row] * 0 + m[4 + row] * camera.groundHeight + m[12 + row]);
  const far = [0, 1, 2, 3].map((row) => m[4 + row] * 0 + m[12 + row]);
  assert.ok(near[2] / near[3] < far[2] / far[3], "le proche est devant le lointain");
});

test("caméra rapprochée (zoom) : ancre, couverture, inverse, CSS et WebGL concordent", () => {
  for (const [width, height] of [[1440, 1000], [390, 844]]) {
    const zoomed = immersiveCamera(width, height, 14);
    const anchor = groundToScreen(zoomed, zoomed.anchorX, zoomed.anchorY);
    assert.ok(Math.abs(anchor.x - width / 2) < 1e-9 && Math.abs(anchor.scale - 14) < 1e-9);
    assert.ok(zoomed.farEdgeY > zoomed.horizonY && zoomed.farEdgeY < zoomed.horizonY + 60, "le sol va presque à l'horizon");
    const bottomLeft = groundToScreen(zoomed, 0, zoomed.groundHeight);
    assert.ok(bottomLeft.y >= height && bottomLeft.x <= 0);
    assert.ok(groundToScreen(zoomed, 0, 0).x <= 0 && groundToScreen(zoomed, zoomed.groundWidth, 0).x >= width);
    for (const [x, y] of [[width * 0.1, height * 0.9], [width / 2, height / 2]]) {
      const ground = screenToGround(zoomed, x, y);
      const back = groundToScreen(zoomed, ground.x, ground.y);
      assert.ok(Math.abs(back.x - x) < 1e-6 && Math.abs(back.y - y) < 1e-6);
    }
    const css = groundMatrixCss(zoomed).slice(9, -1).split(",").map(Number);
    const m = cameraClipMatrix(zoomed);
    for (const [gx, gy, h] of [[zoomed.anchorX, zoomed.anchorY, 0], [zoomed.anchorX + 30, zoomed.anchorY - 200, 0], [40, 20, 30]]) {
      const expected = groundToScreen3(zoomed, gx, gy, h);
      if (!h) {
        const w = css[3] * gx + css[7] * gy + css[15];
        assert.ok(Math.abs((css[0] * gx + css[4] * gy + css[12]) / w - expected.x) < 0.01);
        assert.ok(Math.abs((css[1] * gx + css[5] * gy + css[13]) / w - expected.y) < 0.01);
      }
      const clip = [0, 1, 2, 3].map((row) => m[row] * gx + m[4 + row] * gy + m[8 + row] * h + m[12 + row]);
      assert.ok(Math.abs(((clip[0] / clip[3]) + 1) / 2 * width - expected.x) < 0.05);
      assert.ok(Math.abs((1 - clip[1] / clip[3]) / 2 * height - expected.y) < 0.05);
      assert.ok(Math.abs(clip[2] / clip[3]) < 1, "dans la plage de profondeur");
    }
  }
});

import { immersiveZoomFor } from "../src/perspective.js";
import { IMMERSIVE_CAMERA_METERS, IMMERSIVE_PIXELS_PER_METER } from "../src/maps/fallback-map.js";

test("échelle 1:1 : la caméra immersive est à la distance voulue et un humain y garde sa taille", () => {
  const ppm = IMMERSIVE_PIXELS_PER_METER;
  const near = immersiveCamera(1440, 1000, immersiveZoomFor(1000, ppm, 10));
  const far = immersiveCamera(1440, 1000, immersiveZoomFor(1000, ppm, 40));
  const tall = (camera) => camera.screenAnchorY - groundToScreen3(camera, camera.anchorX, camera.anchorY, 1.8 * ppm).y;
  // Quatre fois plus loin, à peu près quatre fois plus petit (perspective).
  assert.ok(Math.abs(tall(near) / tall(far) - 4) < 0.5, `${tall(near)} / ${tall(far)}`);
  assert.ok(tall(near) > 60 && tall(near) < 140, "un survivant de 1,8 m reste lisible à 10 m");
  // Un mètre au sol et un mètre de haut font la même taille à l'écran (au sinus de l'inclinaison près).
  const step = groundToScreen(near, near.anchorX + ppm, near.anchorY).x - near.screenAnchorX;
  assert.ok(Math.abs(tall(near) / 1.8 - step * near.sin) / step < 0.1);
});

test("molette et pincement rapprochent la caméra immersive, dans ses bornes", () => {
  const adapter = Object.create(FallbackMapAdapter.prototype);
  let resized = 0;
  adapter.resize = () => { resized += 1; };
  adapter.camera = immersiveCamera(1440, 1000, 10);
  adapter.cameraMeters = 10;
  adapter.pixelsPerMeter = IMMERSIVE_PIXELS_PER_METER;
  adapter.pointers = new Map();
  adapter.pinch = null;
  adapter.wheel({ preventDefault() {}, deltaY: 400, clientX: 0, clientY: 0 });
  assert.ok(adapter.cameraMeters > 10 && resized === 1, "molette vers le bas : on recule");
  adapter.cameraMeters = 10;
  adapter.canvas = { setPointerCapture() {}, releasePointerCapture() {} };
  adapter.pointerDown({ pointerId: 1, clientX: 100, clientY: 500 });
  adapter.pointerDown({ pointerId: 2, clientX: 200, clientY: 500 });
  adapter.pointerMove({ pointerId: 2, clientX: 400, clientY: 500 });
  assert.ok(Math.abs(adapter.cameraMeters - 10 / 3) < 1e-9 || adapter.cameraMeters === IMMERSIVE_CAMERA_METERS.min);
  adapter.pointerMove({ pointerId: 2, clientX: 101, clientY: 500 });
  assert.equal(adapter.cameraMeters, IMMERSIVE_CAMERA_METERS.max);
  adapter.pointerUp({ pointerId: 2 });
  adapter.pointerUp({ pointerId: 1 });
  assert.equal(adapter.pinch, null);
});

import { screenToGround3, screenToRelief } from "../src/perspective.js";

test("clic sur le relief : l'écran retombe sur le point du sol surélevé visé", () => {
  const camera = immersiveCamera(1440, 1000, 12);
  for (const [gx, gy, h] of [[camera.anchorX + 20, camera.anchorY - 90, 30], [camera.anchorX - 40, camera.anchorY + 10, -12]]) {
    const screen = groundToScreen3(camera, gx, gy, h);
    const back = screenToGround3(camera, screen.x, screen.y, h);
    assert.ok(Math.abs(back.x - gx) < 1e-6 && Math.abs(back.y - gy) < 1e-6);
  }
  // Colline : le sol monte de 0,2 px par px vers le nord (gy décroissant).
  const hill = (gx, gy) => Math.max(0, (camera.anchorY - gy) * 0.2);
  const target = { x: camera.anchorX + 15, y: camera.anchorY - 150 };
  const screen = groundToScreen3(camera, target.x, target.y, hill(target.x, target.y));
  const flat = screenToGround(camera, screen.x, screen.y);
  const hit = screenToRelief(camera, screen.x, screen.y, hill);
  assert.ok(Math.hypot(flat.x - target.x, flat.y - target.y) > 5, "le sol plat se tromperait");
  assert.ok(Math.hypot(hit.x - target.x, hit.y - target.y) < 0.5, `${hit.x},${hit.y}`);
});

import { pinStyle } from "../src/immersive.js";

test("balises : couleur selon l'état, nom affiché de près ou sur sélection", () => {
  assert.equal(pinStyle({ selected: true, distance: 900 }).ring, "#ffcf5a");
  assert.ok(pinStyle({ selected: true, distance: 900 }).label);
  assert.ok(!pinStyle({ distance: 900 }).label);
  assert.ok(pinStyle({ distance: 120 }).label);
  assert.ok(pinStyle({ nest: true, distance: 50 }).pulse);
  assert.equal(pinStyle({ kind: "base", distance: 400 }).label, true);
});

test("vue du sol réentrante : un appel imbriqué (altitude des balises) ne décale pas deux fois", () => {
  const center = { lat: 45.75, lng: 4.85 };
  const adapter = Object.create(FallbackMapAdapter.prototype);
  adapter.camera = immersiveCamera(1440, 1000);
  adapter.width = adapter.camera.groundWidth;
  adapter.height = adapter.camera.groundHeight;
  adapter.pixelsPerMeter = 1.5;
  adapter.center = center;
  adapter.bearing = 0;
  const outer = adapter.withGroundView(() => ({ center: adapter.center, inner: adapter.withGroundView(() => adapter.center) }));
  assert.deepEqual(outer.inner, outer.center);
  assert.notDeepEqual(outer.center, center);
  assert.deepEqual(adapter.center, center);
});
