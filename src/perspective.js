/**
 * Vue immersive : le sol (carte + couche tactique) est un plan incliné vu par
 * une caméra en perspective, avec le survivant ancré dans le tiers bas de
 * l'écran et un ciel au-dessus de l'horizon. Tout est une homographie du plan
 * du sol vers l'écran, appliquée en CSS (matrix3d) au canvas du sol et en JS
 * aux figurines debout, pour qu'elles tombent exactement au même endroit.
 */

export const IMMERSIVE_TILT = (55 * Math.PI) / 180;
export const IMMERSIVE_ANCHOR_Y = 0.68;
export const IMMERSIVE_HORIZON_Y = 0.24;
/** Profondeur dessinée au-delà de l'ancre, en hauteurs d'écran. */
export const IMMERSIVE_DEPTH = 1.2;

/**
 * Calcule la caméra pour un écran donné : taille du canvas du sol, ancre,
 * coefficients de l'homographie et position de l'horizon.
 * zoom grossit le sol autour du survivant (caméra rapprochée) sans changer
 * l'horizon : un pixel du sol vaut zoom pixels d'écran à l'ancre.
 * @param {number} width largeur de l'écran (px CSS)
 * @param {number} height hauteur de l'écran (px CSS)
 * @param {number} [zoom]
 */
export function immersiveCamera(width, height, zoom = 1) {
  const tilt = IMMERSIVE_TILT;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const screenAnchorY = height * IMMERSIVE_ANCHOR_Y;
  const distance = (IMMERSIVE_ANCHOR_Y - IMMERSIVE_HORIZON_Y) * height * Math.tan(tilt);
  const k = sin / distance;
  const far = IMMERSIVE_DEPTH * height;
  const below = height - screenAnchorY;
  // Profondeur au sol nécessaire pour atteindre le bas de l'écran.
  const near = Math.ceil(below / (cos + below * k) / zoom) + 8;
  const farW = 1 + far * k * zoom;
  const groundWidth = Math.ceil((width * farW) / zoom + 16);
  const groundHeight = Math.ceil(far + near);
  return {
    width,
    height,
    cos,
    sin,
    k,
    zoom,
    farW,
    groundWidth,
    groundHeight,
    anchorX: groundWidth / 2,
    anchorY: far,
    screenAnchorX: width / 2,
    screenAnchorY,
    horizonY: screenAnchorY - cos / k,
    /** Ligne écran du bord lointain du sol dessiné (sous l'horizon). */
    farEdgeY: screenAnchorY - (far * zoom * cos) / farW
  };
}

/**
 * Grossissement qui place la caméra à `meters` mètres du survivant quand le sol
 * est dessiné à pixelsPerMeter (même géométrie d'écran, horizon inchangé).
 */
export function immersiveZoomFor(height, pixelsPerMeter, meters) {
  const distance = (IMMERSIVE_ANCHOR_Y - IMMERSIVE_HORIZON_Y) * height * Math.tan(IMMERSIVE_TILT);
  return Math.max(1, distance / (pixelsPerMeter * meters));
}

/** Point du sol (px du canvas) → écran, avec l'échelle locale. */
export function groundToScreen(camera, gx, gy) {
  return groundToScreen3(camera, gx, gy, 0);
}

/** Écran → point du sol (px du canvas) ; null au-dessus de l'horizon. */
export function screenToGround(camera, sx, sy) {
  const zoom = camera.zoom ?? 1;
  const dy = sy - camera.screenAnchorY;
  const denominator = camera.cos + dy * camera.k;
  if (denominator <= 1e-6) return null;
  const v = dy / denominator;
  const w = 1 - v * camera.k;
  return { x: camera.anchorX + ((sx - camera.screenAnchorX) * w) / zoom, y: camera.anchorY + v / zoom };
}

/** Matrice CSS (origine 0 0) qui pose le canvas du sol en perspective. */
export function groundMatrixCss(camera) {
  const { k, cos, anchorX, anchorY, screenAnchorX, screenAnchorY } = camera;
  const z = camera.zoom ?? 1;
  // Homographie (colonnes) appliquée au sol grossi de z autour de l'ancre.
  const values = [
    z, 0, 0, 0,
    -screenAnchorX * k * z, z * (cos - screenAnchorY * k), 0, -k * z,
    0, 0, 1, 0,
    screenAnchorX * (1 + anchorY * k * z) - anchorX * z, screenAnchorY * (1 + anchorY * k * z) - anchorY * z * cos, 0, 1 + anchorY * k * z
  ];
  return `matrix3d(${values.map((value) => Number(value.toPrecision(10))).join(",")})`;
}

/**
 * Point du sol surélevé de h pixels (relief, toits) → écran. Même caméra que
 * groundToScreen : h = 0 donne exactement le même point.
 */
export function groundToScreen3(camera, gx, gy, h) {
  const zoom = camera.zoom ?? 1;
  const v = (gy - camera.anchorY) * zoom;
  const lift = h * zoom;
  const cot = camera.cos / camera.sin;
  const w = 1 - v * camera.k - lift * camera.k * cot;
  if (w <= 0.02) return null;
  return {
    x: camera.screenAnchorX + ((gx - camera.anchorX) * zoom) / w,
    y: camera.screenAnchorY + (v * camera.cos - lift * camera.sin) / w,
    scale: zoom / w
  };
}

/**
 * Écran → point du sol surélevé de h pixels (inverse de groundToScreen3 à h
 * donné) ; null au-dessus de l'horizon de ce plan.
 */
export function screenToGround3(camera, sx, sy, h) {
  const zoom = camera.zoom ?? 1;
  const lift = h * zoom;
  const cot = camera.cos / camera.sin;
  const dy = sy - camera.screenAnchorY;
  const denominator = camera.cos + dy * camera.k;
  if (denominator <= 1e-6) return null;
  const v = (dy * (1 - lift * camera.k * cot) + lift * camera.sin) / denominator;
  const w = 1 - v * camera.k - lift * camera.k * cot;
  if (w <= 0.02) return null;
  return { x: camera.anchorX + ((sx - camera.screenAnchorX) * w) / zoom, y: camera.anchorY + v / zoom };
}

/**
 * Écran → sol en relief : on cherche la hauteur h où le rayon de l'écran
 * coupe la surface h(gx, gy) (pixels du sol), par la méthode de la sécante.
 * Exact sur un sol plat ; retombe sur le sol plat si le rayon ne converge pas.
 * @param {(gx: number, gy: number) => number} heightAt
 */
export function screenToRelief(camera, sx, sy, heightAt, iterations = 10) {
  const flat = screenToGround(camera, sx, sy);
  if (!flat) return null;
  const gap = (h) => {
    const point = screenToGround3(camera, sx, sy, h);
    return point ? heightAt(point.x, point.y) - h : NaN;
  };
  let h0 = 0;
  let f0 = gap(h0);
  let h1 = f0;
  for (let guard = 0; guard < 30 && !Number.isFinite(gap(h1)); guard += 1) h1 /= 2;
  let f1 = gap(h1);
  for (let index = 0; index < iterations && Number.isFinite(f1) && Math.abs(f1) > 0.01; index += 1) {
    if (Math.abs(f1 - f0) < 1e-9) break;
    let next = h1 - (f1 * (h1 - h0)) / (f1 - f0);
    // Au-delà de l'horizon du plan : on se rapproche de moitié jusqu'à revenir.
    for (let guard = 0; guard < 30 && !Number.isFinite(gap(next)); guard += 1) next = (next + h1) / 2;
    h0 = h1;
    f0 = f1;
    h1 = next;
    f1 = gap(h1);
  }
  if (!Number.isFinite(f1) || Math.abs(f1) > 1) return flat;
  return screenToGround3(camera, sx, sy, h1) ?? flat;
}

/** Plage de profondeur WebGL (w de la caméra) : du très proche à l'horizon. */
export const DEPTH_NEAR_W = 0.2;
export const DEPTH_FAR_W = 96;

/**
 * Matrice WebGL (colonne par colonne) : (gx, gy, h, 1) en pixels du sol →
 * espace de découpe, cohérente avec groundToScreen3. La profondeur suit 1/w.
 */
export function cameraClipMatrix(camera) {
  const { k, cos, sin, anchorX: ax, anchorY: ay, screenAnchorX: sax, screenAnchorY: say, width, height } = camera;
  const z = camera.zoom ?? 1;
  const kc = (k * cos) / sin;
  // Lignes (sur gx, gy, h, 1) du numérateur et de w, sol grossi de z autour de l'ancre.
  const w = [0, -k * z, -kc * z, 1 + k * ay * z];
  const X = [z, -sax * k * z, -sax * kc * z, sax * (1 + k * ay * z) - ax * z];
  const Y = [0, z * (cos - say * k), -z * (sin + say * kc), say * (1 + k * ay * z) - ay * z * cos];
  const beta = -2 / (1 / DEPTH_NEAR_W - 1 / DEPTH_FAR_W);
  const alpha = 1 - beta / DEPTH_FAR_W;
  const rows = [
    X.map((value, i) => (2 / width) * value - w[i]),
    Y.map((value, i) => w[i] - (2 / height) * value),
    w.map((value, i) => alpha * value + (i === 3 ? beta : 0)),
    w
  ];
  const matrix = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) for (let row = 0; row < 4; row += 1) matrix[col * 4 + row] = rows[row][col];
  return matrix;
}
