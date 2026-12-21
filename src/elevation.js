/**
 * Relief réel 1:1 : dalles d'altitude Terrarium (AWS Open Data, Mapzen,
 * sans clé, CORS ouvert). Altitude = R·256 + G + B/256 − 32768 mètres.
 * Les dalles restent en mémoire de session, jamais dans la sauvegarde.
 */

export const TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const ELEVATION_ZOOM = 13;
const TILE = 256;
const MAX_TILES = 48;

/** Altitude en mètres d'un pixel Terrarium. */
export function terrariumElevation(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

/** Position fractionnaire dans la grille de dalles Web Mercator au zoom donné. */
export function tileCoordinate(position, zoom) {
  const scale = 2 ** zoom;
  const lat = Math.max(-85.05, Math.min(85.05, position.lat)) * Math.PI / 180;
  return {
    x: ((position.lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale
  };
}

/** Échantillon bilinéaire d'une grille d'altitudes carrée (size × size). */
export function sampleGrid(heights, size, fx, fy) {
  const x = Math.max(0, Math.min(size - 1.001, fx));
  const y = Math.max(0, Math.min(size - 1.001, fy));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const at = (ix, iy) => heights[iy * size + ix];
  const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
  const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
  return top * (1 - ty) + bottom * ty;
}

export class ElevationSampler {
  /**
   * @param {{ url?: string, zoom?: number, onUpdate?: () => void }} [options]
   */
  constructor({ url = TERRARIUM_URL, zoom = ELEVATION_ZOOM, onUpdate = () => {} } = {}) {
    this.url = url;
    this.zoom = zoom;
    this.onUpdate = onUpdate;
    /** @type {Map<string, { heights: Float32Array | null, failed: boolean }>} */
    this.tiles = new Map();
    this.version = 0;
  }

  /** Altitude en mètres, ou null tant que la dalle n'est pas chargée. */
  elevation(position) {
    const point = tileCoordinate(position, this.zoom);
    const tx = Math.floor(point.x);
    const ty = Math.floor(point.y);
    const record = this.tile(tx, ty);
    if (!record?.heights) return null;
    return sampleGrid(record.heights, TILE, (point.x - tx) * TILE - 0.5, (point.y - ty) * TILE - 0.5);
  }

  tile(x, y) {
    const limit = 2 ** this.zoom;
    if (y < 0 || y >= limit) return null;
    const wrapped = ((x % limit) + limit) % limit;
    const key = `${wrapped}/${y}`;
    let record = this.tiles.get(key);
    if (record) {
      this.tiles.delete(key);
      this.tiles.set(key, record);
      return record;
    }
    record = { heights: null, failed: false };
    this.tiles.set(key, record);
    while (this.tiles.size > MAX_TILES) this.tiles.delete(this.tiles.keys().next().value);
    if (typeof Image === "undefined" || typeof document === "undefined") return record;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.addEventListener("load", () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = TILE;
        canvas.height = TILE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, TILE, TILE).data;
        const heights = new Float32Array(TILE * TILE);
        for (let index = 0; index < heights.length; index += 1) {
          heights[index] = terrariumElevation(pixels[index * 4], pixels[index * 4 + 1], pixels[index * 4 + 2]);
        }
        record.heights = heights;
        this.version += 1;
        this.onUpdate();
      } catch {
        record.failed = true;
      }
    }, { once: true });
    image.addEventListener("error", () => { record.failed = true; }, { once: true });
    image.src = this.url.replace("{z}", String(this.zoom)).replace("{x}", String(wrapped)).replace("{y}", String(y));
    return record;
  }
}
