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
 * @param {number} width largeur de l'écran (px CSS)
 * @param {number} height hauteur de l'écran (px CSS)
 */
export function immersiveCamera(width, height) {
  const tilt = IMMERSIVE_TILT;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const screenAnchorY = height * IMMERSIVE_ANCHOR_Y;
  const distance = (IMMERSIVE_ANCHOR_Y - IMMERSIVE_HORIZON_Y) * height * Math.tan(tilt);
  const k = sin / distance;
  const far = IMMERSIVE_DEPTH * height;
  const below = height - screenAnchorY;
  // Profondeur au sol nécessaire pour atteindre le bas de l'écran.
  const near = Math.ceil(below / (cos + below * k)) + 8;
  const farW = 1 + far * k;
  const groundWidth = Math.ceil(width * farW + 16);
  const groundHeight = Math.ceil(far + near);
  return {
    width,
    height,
    cos,
    sin,
    k,
    groundWidth,
    groundHeight,
    anchorX: groundWidth / 2,
    anchorY: far,
    screenAnchorX: width / 2,
    screenAnchorY,
    horizonY: screenAnchorY - cos / k,
    /** Ligne écran du bord lointain du sol dessiné (sous l'horizon). */
    farEdgeY: screenAnchorY - (far * cos) / farW
  };
}

/** Point du sol (px du canvas) → écran, avec l'échelle locale. */
export function groundToScreen(camera, gx, gy) {
  const v = gy - camera.anchorY;
  const w = 1 - v * camera.k;
  if (w <= 0.02) return null;
  return {
    x: camera.screenAnchorX + (gx - camera.anchorX) / w,
    y: camera.screenAnchorY + (v * camera.cos) / w,
    scale: 1 / w
  };
}

/** Écran → point du sol (px du canvas) ; null au-dessus de l'horizon. */
export function screenToGround(camera, sx, sy) {
  const dy = sy - camera.screenAnchorY;
  const denominator = camera.cos + dy * camera.k;
  if (denominator <= 1e-6) return null;
  const v = dy / denominator;
  const w = 1 - v * camera.k;
  return { x: camera.anchorX + (sx - camera.screenAnchorX) * w, y: camera.anchorY + v };
}

/** Matrice CSS (origine 0 0) qui pose le canvas du sol en perspective. */
export function groundMatrixCss(camera) {
  const { k, cos, anchorX, anchorY, screenAnchorX, screenAnchorY } = camera;
  const base = 1 + anchorY * k;
  const values = [
    1, 0, 0, 0,
    -screenAnchorX * k, cos - screenAnchorY * k, 0, -k,
    0, 0, 1, 0,
    screenAnchorX * base - anchorX, screenAnchorY * base - anchorY * cos, 0, base
  ];
  return `matrix3d(${values.map((value) => Number(value.toPrecision(10))).join(",")})`;
}
