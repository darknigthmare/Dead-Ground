import { FallbackMapAdapter } from "./fallback-map.js";
import {
  geocodeWithNominatim,
  metersPerTilePixel,
  OSM_ATTRIBUTION_HTML,
  OSM_TILE_SIZE,
  OSM_TILE_URL,
  searchOverpassPlaces,
  tileUrl,
  tileZoomForScale,
  worldPixel
} from "../osm.js";
import { ElevationSampler } from "../elevation.js";
import { buildingsNeedRefresh, fetchBuildings } from "../buildings.js";

// Caméra immersive tournée : jusqu'à ~250 tuiles visibles à la fois.
const MAX_CACHED_TILES = 384;

/**
 * Étalonnage tactique appliqué une seule fois par tuile (un filtre canvas à
 * chaque image coûte cher) : désaturée et assombrie comme le satellite.
 * @param {HTMLImageElement} image
 */
function gradeTile(image) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = OSM_TILE_SIZE;
  canvas.height = OSM_TILE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx || !("filter" in ctx)) return null;
  ctx.filter = "grayscale(.45) sepia(.18) brightness(.62) contrast(1.08)";
  try {
    ctx.drawImage(image, 0, 0, OSM_TILE_SIZE, OSM_TILE_SIZE);
  } catch {
    return null;
  }
  return canvas;
}

/**
 * Carte OpenStreetMap : tuiles raster sous la couche tactique, terrain
 * procédural en secours tant qu'une tuile manque (hors ligne compris).
 * Hérite de la projection, du déplacement et du zoom du terrain de secours.
 */
export class OsmMapAdapter extends FallbackMapAdapter {
  constructor(options) {
    super(options);
    this.provider = "osm";
    this.tileTemplate = options.tileUrl || OSM_TILE_URL;
    /** @type {Map<string, { image: HTMLImageElement, graded: HTMLCanvasElement | null, ready: boolean, failed: boolean }>} */
    this.tiles = new Map();
    this.canvas.setAttribute("aria-label", "Carte OpenStreetMap");
    this.attribution = document.createElement("div");
    this.attribution.className = "osm-attribution";
    this.attribution.innerHTML = OSM_ATTRIBUTION_HTML;
    this.container.append(this.attribution);
    // Vue immersive : relief réel (dalles Terrarium) et bâtiments OSM 1:1,
    // chargés seulement quand la vue immersive est affichée.
    this.elevation = new ElevationSampler();
    /** @type {{ origin: { lat: number, lng: number }, list: any[], version: number } | null} */
    this.buildings = null;
    this.buildingsLoading = false;
    this.buildingsRetryAt = 0;
    this.buildingsVersion = 0;
    this.onStatus({ provider: "osm", ready: true, label: "OpenStreetMap" });
  }

  elevationAt(position) {
    return this.elevation.elevation(position);
  }

  elevationVersion() {
    return this.elevation.version;
  }

  buildingSet() {
    const center = { ...this.center };
    if (!this.buildingsLoading && Date.now() >= this.buildingsRetryAt && buildingsNeedRefresh(this.buildings?.origin, center)) {
      this.buildingsLoading = true;
      fetchBuildings(center)
        .then((list) => {
          if (this.destroyed) return;
          this.buildingsVersion += 1;
          this.buildings = { origin: center, list, version: this.buildingsVersion };
        })
        .catch((error) => {
          console.warn("Bâtiments OpenStreetMap indisponibles.", error);
          this.buildingsRetryAt = Date.now() + 60_000;
        })
        .finally(() => { this.buildingsLoading = false; });
    }
    return this.buildings;
  }

  async geocode(query) {
    return geocodeWithNominatim(query);
  }

  async searchNearbyPois(center, { radius = 1500 } = {}) {
    return searchOverpassPlaces(center, { radius });
  }

  drawProceduralTerrain() {
    super.drawProceduralTerrain();
    const ctx = this.ctx;
    const zoom = tileZoomForScale(this.center.lat, this.pixelsPerMeter);
    const scale = this.pixelsPerMeter * metersPerTilePixel(this.center.lat, zoom);
    const center = worldPixel(this.center, zoom);
    const tileSpan = OSM_TILE_SIZE * scale;
    const minX = Math.floor((center.x - this.width / 2 / scale) / OSM_TILE_SIZE);
    const maxX = Math.floor((center.x + this.width / 2 / scale) / OSM_TILE_SIZE);
    const minY = Math.floor((center.y - this.height / 2 / scale) / OSM_TILE_SIZE);
    const maxY = Math.floor((center.y + this.height / 2 / scale) / OSM_TILE_SIZE);
    const limit = 2 ** zoom;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    let drawn = 0;
    for (let y = minY; y <= maxY; y += 1) {
      if (y < 0 || y >= limit) continue;
      for (let x = minX; x <= maxX; x += 1) {
        const wrappedX = ((x % limit) + limit) % limit;
        const sx = this.width / 2 + (x * OSM_TILE_SIZE - center.x) * scale;
        const sy = this.height / 2 + (y * OSM_TILE_SIZE - center.y) * scale;
        if (this.drawTile(ctx, zoom, wrappedX, y, sx, sy, tileSpan)) drawn += 1;
      }
    }
    ctx.restore();
    if (drawn > 0) {
      ctx.fillStyle = "rgba(14, 22, 15, .22)";
      ctx.fillRect(0, 0, this.width, this.height);
      this.drawVignette(ctx, this.width, this.height);
    }
  }

  /** Dessine la tuile, ou la portion agrandie de sa tuile parente déjà chargée. */
  drawTile(ctx, z, x, y, sx, sy, span) {
    const tile = this.tile(z, x, y);
    if (tile.ready) {
      ctx.drawImage(tile.graded ?? tile.image, sx, sy, span + 0.6, span + 0.6);
      return true;
    }
    if (z <= 1) return false;
    const parent = this.tiles.get(`${z - 1}/${x >> 1}/${y >> 1}`);
    if (!parent?.ready) return false;
    const half = OSM_TILE_SIZE / 2;
    ctx.drawImage(parent.graded ?? parent.image, (x & 1) * half, (y & 1) * half, half, half, sx, sy, span + 0.6, span + 0.6);
    return true;
  }

  tile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    let record = this.tiles.get(key);
    if (record) {
      // Remise en fin d'ordre d'insertion : éviction LRU.
      this.tiles.delete(key);
      this.tiles.set(key, record);
      return record;
    }
    const image = new Image();
    // CORS : le sol reste lisible par WebGL (texture du relief 3D).
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    record = { image, graded: null, ready: false, failed: false };
    image.addEventListener("load", () => {
      record.graded = gradeTile(image);
      // L'original n'est plus utile une fois étalonné : la mémoire reste bornée.
      if (record.graded) image.removeAttribute("src");
      record.ready = true;
      this.terrainVersion += 1;
    }, { once: true });
    image.addEventListener("error", () => { record.failed = true; }, { once: true });
    image.src = tileUrl(z, x, y, this.tileTemplate);
    this.tiles.set(key, record);
    while (this.tiles.size > MAX_CACHED_TILES) {
      const oldest = this.tiles.keys().next().value;
      const evicted = this.tiles.get(oldest);
      if (evicted && !evicted.ready) evicted.image.src = "";
      this.tiles.delete(oldest);
    }
    return record;
  }

  destroy() {
    for (const record of this.tiles.values()) if (!record.ready) record.image.src = "";
    this.tiles.clear();
    super.destroy();
  }
}
