import { FallbackMapAdapter, WATER_MASK_COLOR } from "./fallback-map.js";
import {
  geocodeWithNominatim,
  metersPerTilePixel,
  OSM_ATTRIBUTION_HTML,
  OSM_TILE_SIZE,
  OSM_TILE_URL,
  searchOverpassPlaces,
  snapToGrid,
  tileUrl,
  tileZoomForScale,
  worldPixel
} from "../osm.js";
import { ElevationSampler } from "../elevation.js";
import { BUILDING_RADIUS, buildingsNeedRefresh, fetchBuildingTile, MAX_BUILDINGS } from "../buildings.js";
import { lookAhead, placeTile, streamingTiles } from "../streaming.js";
import { fetchGround, roadGroups } from "../ground.js";
import { artImage, TEXTURE_ART, TREE_ART } from "../art.js";
import { distanceMeters, localMeters } from "../geo.js";

/** Taille réelle (m) d'une répétition de texture du sol vectoriel. */
const GROUND_TEXTURE_METERS = Object.freeze({ asphalt: 9, paving: 6, grass: 10, water: 24, ground: 14 });
/** Couleurs unies des surfaces sans texture dédiée. */
const AREA_COLORS = Object.freeze({ sand: "#8d8063", rock: "#6c6a62", pitch: "#4f6338" });
const TREE_FILL = 0.98;
const MAX_TREE_FIGURES = 220;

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

/** Un pixel d'une tuile OSM standard est-il de l'eau (#aad3df, à l'anticrénelage près) ? */
export function isOsmWater(r, g, b) {
  return Math.abs(r - 170) <= 14 && Math.abs(g - 211) <= 12 && Math.abs(b - 223) <= 12;
}

const WATER_TILE_SIZE = 128;

/**
 * Eau d'une tuile, extraite avant l'étalonnage (l'original est ensuite libéré) :
 * pixels d'eau à la couleur repère, le reste transparent, et une carte 0/1
 * pour savoir où est l'eau sans relire le canvas ; null sans eau.
 * @returns {{ canvas: HTMLCanvasElement, flags: Uint8Array } | null}
 */
function waterTile(image) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = WATER_TILE_SIZE;
  canvas.height = WATER_TILE_SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, WATER_TILE_SIZE, WATER_TILE_SIZE);
    const data = ctx.getImageData(0, 0, WATER_TILE_SIZE, WATER_TILE_SIZE);
    const pixels = data.data;
    const size = WATER_TILE_SIZE;
    const flags = new Uint8Array(size * size);
    for (let i = 0; i < flags.length; i += 1) flags[i] = isOsmWater(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]) ? 1 : 0;
    // Un pixel d'eau isolé (texte, icône) n'est pas de l'eau : au moins deux voisins d'eau.
    const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 1 : flags[y * size + x]);
    let water = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const i = index / 4;
      const x = i % size;
      const y = (i - x) / size;
      const kept = flags[i] && at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) >= 2;
      if (kept) {
        pixels[index] = 170;
        pixels[index + 1] = 211;
        pixels[index + 2] = 223;
        pixels[index + 3] = 255;
        water += 1;
      } else pixels[index + 3] = 0;
    }
    if (!water) return null;
    ctx.putImageData(data, 0, 0);
    const kept = new Uint8Array(size * size);
    for (let i = 0; i < kept.length; i += 1) kept[i] = pixels[i * 4 + 3] ? 1 : 0;
    return { canvas, flags: kept };
  } catch {
    return null;
  }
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
    /** @type {Map<string, { image: HTMLImageElement, graded: HTMLCanvasElement | null, water: { canvas: HTMLCanvasElement, flags: Uint8Array } | null, ready: boolean, failed: boolean }>} */
    this.tiles = new Map();
    /** Nombre de tuiles chargées qui contiennent de l'eau (le décor évite l'eau). */
    this.waterTilesVersion = 0;
    this.canvas.setAttribute("aria-label", "Carte OpenStreetMap");
    this.attribution = document.createElement("div");
    this.attribution.className = "osm-attribution";
    this.attribution.innerHTML = OSM_ATTRIBUTION_HTML;
    this.container.append(this.attribution);
    // Vue immersive : relief réel (dalles Terrarium) et bâtiments OSM 1:1,
    // chargés seulement quand la vue immersive est affichée.
    this.elevation = new ElevationSampler();
    /** @type {{ origin: { lat: number, lng: number }, list: any[], tiles: any[], version: number } | null} */
    this.buildings = null;
    /** Tuiles de bâtiments chargées (mètres autour du centre de chaque tuile). */
    /** @type {Map<string, { key: string, list: any[], bounds: any, version: number }>} */
    this.buildingTiles = new Map();
    this.buildingOrigin = null;
    this.buildingsDirty = false;
    this.motion = null;
    this.buildingsLoading = false;
    this.buildingsRetryAt = 0;
    this.buildingsVersion = 0;
    // Sol réel (voies, surfaces, arbres), chargé avec les bâtiments.
    /** @type {any} */
    this.ground = null;
    this.groundLoading = false;
    this.groundRetryAt = 0;
    /** @type {{ version: number, roads: any[], areas: Map<string, Path2D> } | null} */
    this.groundPaths = null;
    /** @type {Map<string, CanvasPattern>} */
    this.meterPatterns = new Map();
    /** @type {{ version: number, path: Path2D } | null} */
    this.footprints = null;
    this.onStatus({ provider: "osm", ready: true, label: "OpenStreetMap" });
  }

  elevationAt(position) {
    return this.elevation.elevation(position);
  }

  elevationVersion() {
    return this.elevation.version;
  }

  /**
   * Bâtiments en streaming : tuiles chargées une à une, la plus urgente
   * d'abord (proche, puis devant le survivant), lointaines oubliées.
   */
  buildingSet() {
    const center = this.center;
    const now = Date.now();
    // Direction de marche mesurée toutes les 3 s pour anticiper les tuiles suivantes.
    if (!this.motion || now - this.motion.at > 3000) {
      this.motion = { at: now, pos: center, ahead: lookAhead(this.motion?.pos ?? null, center) };
    }
    // Origine commune des maillages, gardée tant que le survivant reste dans le quartier.
    if (!this.buildingOrigin || distanceMeters(this.buildingOrigin, center) > BUILDING_RADIUS * 1.6) {
      this.buildingOrigin = snapToGrid(center);
      this.buildingsDirty = true;
    }
    const wanted = streamingTiles(center, BUILDING_RADIUS, this.motion.ahead);
    if (!this.buildingsLoading && now >= this.buildingsRetryAt) {
      const next = wanted.find((tile) => !this.buildingTiles.has(tile.key));
      if (next) {
        this.buildingsLoading = true;
        fetchBuildingTile(next.bounds)
          .then((list) => {
            if (this.destroyed) return;
            this.buildingsVersion += 1;
            this.buildingTiles.set(next.key, { key: next.key, list, bounds: next.bounds, version: this.buildingsVersion });
            this.buildingsDirty = true;
          })
          .catch((error) => {
            console.warn("Bâtiments OpenStreetMap indisponibles.", error);
            this.buildingsRetryAt = Date.now() + 60_000;
          })
          .finally(() => { this.buildingsLoading = false; });
      }
    }
    if (this.buildingsDirty) {
      this.buildingsDirty = false;
      // Les tuiles trop lointaines sont oubliées (mémoire bornée).
      for (const [key, tile] of this.buildingTiles) {
        if (distanceMeters(tile.bounds.center, center) > BUILDING_RADIUS * 2.2) this.buildingTiles.delete(key);
      }
      const origin = this.buildingOrigin;
      const tiles = [...this.buildingTiles.values()].map((tile) => ({ key: tile.key, version: tile.version, list: placeTile(tile.list, tile.bounds, origin) }));
      const list = tiles.flatMap((tile) => tile.list);
      for (const building of list) building.distance = Math.hypot(building.center.x, building.center.y);
      list.sort((a, b) => a.distance - b.distance);
      this.buildingsVersion += 1;
      this.buildings = list.length ? { origin, list: list.slice(0, MAX_BUILDINGS * 3), tiles, version: this.buildingsVersion } : null;
    }
    return this.buildings;
  }

  /** Sol réel autour du survivant (chargé à la demande, comme les bâtiments). */
  groundSet() {
    const center = snapToGrid(this.center);
    if (!this.groundLoading && Date.now() >= this.groundRetryAt && buildingsNeedRefresh(this.ground?.origin, center)) {
      this.groundLoading = true;
      fetchGround(center)
        .then((ground) => {
          if (this.destroyed) return;
          this.ground = { ...ground, origin: center, version: (this.ground?.version ?? 0) + 1 };
          this.terrainVersion += 1;
        })
        .catch((error) => {
          console.warn("Sol OpenStreetMap indisponible.", error);
          this.groundRetryAt = Date.now() + 60_000;
        })
        .finally(() => { this.groundLoading = false; });
    }
    return this.ground;
  }

  /** Motif de texture dont une répétition couvre `meters` mètres (repère en mètres). */
  meterPattern(ctx, id) {
    const image = artImage(TEXTURE_ART[id]);
    if (!image || typeof ctx.createPattern !== "function") return null;
    let pattern = this.meterPatterns.get(id);
    if (!pattern) {
      pattern = ctx.createPattern(image, "repeat");
      if (!pattern) return null;
      if (typeof DOMMatrix !== "undefined") pattern.setTransform(new DOMMatrix().scaleSelf(GROUND_TEXTURE_METERS[id] / image.width));
      this.meterPatterns.set(id, pattern);
    }
    return pattern;
  }

  /** Chemins du sol en mètres autour de l'origine du sol, construits une fois par chargement. */
  groundPathsFor(ground) {
    if (this.groundPaths?.version === ground.version) return this.groundPaths;
    const areas = new Map();
    for (const area of ground.areas) {
      let path = areas.get(area.kind);
      if (!path) areas.set(area.kind, (path = new Path2D()));
      area.ring.forEach((point, index) => (index ? path.lineTo(point.x, point.y) : path.moveTo(point.x, point.y)));
      path.closePath();
    }
    const roads = roadGroups(ground.roads).map((group) => {
      const path = new Path2D();
      for (const road of group.roads) road.points.forEach((point, index) => (index ? path.lineTo(point.x, point.y) : path.moveTo(point.x, point.y)));
      return { ...group, path };
    });
    this.groundPaths = { version: ground.version, roads, areas };
    return this.groundPaths;
  }

  /**
   * Vue immersive : rues, trottoirs, parcs et eau dessinés en vrai sur les
   * tuiles (repère en mètres), nets de près et sans noms de rues géants.
   */
  drawVectorGround(ctx) {
    const ground = this.groundSet();
    if (!ground || typeof Path2D === "undefined") return;
    const paths = this.groundPathsFor(ground);
    const ppm = this.pixelsPerMeter;
    const offset = localMeters(this.center, ground.origin);
    ctx.save();
    ctx.translate(this.width / 2 + offset.x * ppm, this.height / 2 - offset.y * ppm);
    ctx.scale(ppm, -ppm);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const fill = (kind, style) => {
      const path = paths.areas.get(kind);
      if (!path || !style) return;
      ctx.fillStyle = style;
      ctx.fill(path);
    };
    // Fond urbain sous toute la zone chargée : là où OSM ne décrit aucune surface
    // (cours, places sans contour), plus de tuile ni de nom de rue géant au sol.
    ctx.fillStyle = this.meterPattern(ctx, "paving") ?? "#6f6e68";
    ctx.beginPath();
    ctx.arc(0, 0, BUILDING_RADIUS * 0.96, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(40, 38, 32, .28)";
    ctx.fill();
    fill("water", this.meterPattern(ctx, "water") ?? "#1d2b2c");
    const water = paths.areas.get("water");
    if (water) this.maskDraw((mask) => { mask.fillStyle = WATER_MASK_COLOR; mask.fill(water); });
    fill("grass", this.meterPattern(ctx, "grass") ?? "#4a5a33");
    fill("pitch", AREA_COLORS.pitch);
    fill("wood", this.meterPattern(ctx, "grass") ?? "#3a4a2a");
    if (paths.areas.has("wood")) {
      ctx.globalAlpha = 0.35;
      fill("wood", "#16200f");
      ctx.globalAlpha = 1;
    }
    fill("sand", AREA_COLORS.sand);
    fill("rock", AREA_COLORS.rock);
    fill("asphalt", this.meterPattern(ctx, "asphalt") ?? "#3d3f3d");
    fill("paving", this.meterPattern(ctx, "paving") ?? "#77766f");
    const asphalt = this.meterPattern(ctx, "asphalt") ?? "#3d3f3d";
    const paving = this.meterPattern(ctx, "paving") ?? "#77766f";
    // Trottoirs, bordures, chaussées puis marquages.
    for (const group of paths.roads) {
      if (!group.sidewalk) continue;
      ctx.strokeStyle = paving;
      ctx.lineWidth = group.width + 4.4;
      ctx.stroke(group.path);
    }
    for (const group of paths.roads) {
      if (!group.sidewalk) continue;
      ctx.strokeStyle = "rgba(24,24,22,.85)";
      ctx.lineWidth = group.width + 0.5;
      ctx.stroke(group.path);
    }
    for (const group of paths.roads) {
      ctx.strokeStyle = group.surface === "asphalt" ? asphalt : group.surface === "paving" ? paving : "#6e5f45";
      ctx.lineWidth = group.width;
      ctx.stroke(group.path);
    }
    ctx.setLineDash([3, 6]);
    ctx.strokeStyle = "rgba(214,208,182,.5)";
    ctx.lineWidth = 0.16;
    for (const group of paths.roads) if (group.marking) ctx.stroke(group.path);
    ctx.setLineDash([]);
    ctx.restore();
    this.drawFootprints(ctx);
  }

  /** Emprises des bâtiments au sol (sous les murs 3D, visibles à travers la découpe). */
  drawFootprints(ctx) {
    const buildings = this.buildings;
    if (!buildings?.list?.length) return;
    if (this.footprints?.version !== buildings.version) {
      const path = new Path2D();
      for (const building of buildings.list) {
        building.footprint.forEach((point, index) => (index ? path.lineTo(point.x, point.y) : path.moveTo(point.x, point.y)));
        path.closePath();
      }
      this.footprints = { version: buildings.version, path };
    }
    const path = this.footprints?.path;
    if (!path) return;
    const ppm = this.pixelsPerMeter;
    const offset = localMeters(this.center, buildings.origin);
    ctx.save();
    ctx.translate(this.width / 2 + offset.x * ppm, this.height / 2 - offset.y * ppm);
    ctx.scale(ppm, -ppm);
    ctx.fillStyle = "#2b2a27";
    ctx.fill(path);
    ctx.restore();
  }

  /** Arbres réels proches du survivant, en panneaux debout (pixels du sol, à appeler dans withGroundView). */
  groundFigures() {
    const ground = this.ground;
    if (!ground?.trees?.length || !this.camera) return [];
    const ppm = this.pixelsPerMeter;
    const offset = localMeters(this.center, ground.origin);
    const figures = [];
    for (const tree of ground.trees) {
      const east = offset.x + tree.x;
      const north = offset.y + tree.y;
      const point = this.rotateAboutAnchor(this.width / 2 + east * ppm, this.height / 2 - north * ppm, -this.bearing);
      if (point.x < -60 || point.y < -60 || point.x > this.width + 60 || point.y > this.height + 60) continue;
      figures.push({ distance: Math.hypot(point.x - this.camera.anchorX, point.y - this.camera.anchorY), tree: tree.kind, id: tree.id, x: point.x, y: point.y, height: (tree.height * ppm) / TREE_FILL });
    }
    figures.sort((a, b) => a.distance - b.distance);
    return figures.slice(0, MAX_TREE_FIGURES);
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
    if (this.camera) this.drawVectorGround(ctx);
    if (drawn > 0) {
      ctx.fillStyle = "rgba(14, 22, 15, .22)";
      ctx.fillRect(0, 0, this.width, this.height);
      this.drawVignette(ctx, this.width, this.height);
    }
  }

  /** Ce point est-il dans l'eau, d'après la tuile chargée la plus détaillée ? */
  isWater(position) {
    for (let z = 19; z >= 13; z -= 1) {
      const pixel = worldPixel(position, z);
      const x = Math.floor(pixel.x / OSM_TILE_SIZE);
      const y = Math.floor(pixel.y / OSM_TILE_SIZE);
      const record = this.tiles.get(`${z}/${x}/${y}`);
      if (!record?.ready) continue;
      if (!record.water) return false;
      const scale = WATER_TILE_SIZE / OSM_TILE_SIZE;
      const px = Math.min(WATER_TILE_SIZE - 1, Math.floor((pixel.x - x * OSM_TILE_SIZE) * scale));
      const py = Math.min(WATER_TILE_SIZE - 1, Math.floor((pixel.y - y * OSM_TILE_SIZE) * scale));
      return record.water.flags[py * WATER_TILE_SIZE + px] === 1;
    }
    return false;
  }

  /** Dessine la tuile, ou la portion agrandie de sa tuile parente déjà chargée. */
  drawTile(ctx, z, x, y, sx, sy, span) {
    const tile = this.tile(z, x, y);
    if (tile.ready) {
      ctx.drawImage(tile.graded ?? tile.image, sx, sy, span + 0.6, span + 0.6);
      // Couleurs d'origine dans le masque de l'eau : la mer et les rivières des tuiles y gardent leur bleu.
      if (tile.water) this.maskDraw((mask) => mask.drawImage(tile.water.canvas, sx, sy, span + 0.6, span + 0.6));
      return true;
    }
    if (z <= 1) return false;
    const parent = this.tiles.get(`${z - 1}/${x >> 1}/${y >> 1}`);
    if (!parent?.ready) return false;
    const half = OSM_TILE_SIZE / 2;
    ctx.drawImage(parent.graded ?? parent.image, (x & 1) * half, (y & 1) * half, half, half, sx, sy, span + 0.6, span + 0.6);
    const w = WATER_TILE_SIZE / 2;
    if (parent.water) this.maskDraw((mask) => mask.drawImage(parent.water.canvas, (x & 1) * w, (y & 1) * w, w, w, sx, sy, span + 0.6, span + 0.6));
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
    record = { image, graded: null, water: null, ready: false, failed: false };
    image.addEventListener("load", () => {
      record.water = waterTile(image);
      if (record.water) this.waterTilesVersion += 1;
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
