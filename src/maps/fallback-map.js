import { drawGameOverlay, drawSelectionOverlay } from "../renderer.js";
import {
  distanceMeters,
  latLngFromLocalMeters,
  localMeters
} from "../geo.js";
import { stableNoise } from "../rng.js";
import { artImage, TEXTURE_ART, TREE_ART } from "../art.js";
import { drawImmersiveScene, figureFrame, PIN_POLE_METERS } from "../immersive.js";
import { ImmersiveGL, terrainGrid } from "../immersive-gl.js";
import { atmosphereTarget, blendAtmosphere, fogColor, lightRig, skyOvercast, waterLook } from "../atmosphere.js";
import { buildingMesh, lodBuildings } from "../buildings.js";
import { baseKey, baseParts, decorParts, outpostParts, vehicleKey, vehicleParts } from "../base3d.js";
import { decorInDisk, decorZones } from "../decor.js";
import { nightDarkness } from "../renderer.js";
import { groundMatrixCss, groundToScreen3, immersiveCamera, immersiveZoomFor, screenToGround, screenToRelief } from "../perspective.js";

/** Vue immersive : résolution du sol (tuiles OSM 18-19) et caméra à 1:1. */
export const IMMERSIVE_PIXELS_PER_METER = 3.6;
export const IMMERSIVE_CAMERA_METERS = Object.freeze({ initial: 10, min: 4, max: 140 });
/** Les marqueurs 2D (icônes, épaves, effets) sont dessinés à ~10 px par mètre au zoom 17. */
const OVERLAY_UNITS_PER_METER = 10;
/** Taille réelle debout (m) ; les cases d'image ont ~11 % de marge au-dessus. */
const FIGURE_METERS = Object.freeze({
  player: 1.8, guard: 1.78, medic: 1.72, worker: 1.76, walker: 1.75, runner: 1.75, screamer: 1.75, spitter: 1.8, armored: 2.05, brute: 2.4, alpha: 2.7
});
const FIGURE_FILL = 0.89;
/** Rayon (m) du décor de rue construit en volumes autour de l'origine du maillage. */
/** Couleur de l'eau des tuiles OpenStreetMap : repère de l'eau dans le masque. */
export const WATER_MASK_COLOR = "#aad3df";
const DECOR_MESH_RADIUS = 600;
/** Sol fin autour du survivant (relief WebGL) : 1024 px à 14 px/m ≈ 73 m de côté. */
const DETAIL_SIZE = 1024;
const DETAIL_PIXELS_PER_METER = 14;

// Taille réelle couverte par une répétition de texture, en mètres.
const TEXTURE_METERS = Object.freeze({ ground: 48, asphalt: 14, roof: 22, tiles: 9, rubble: 30 });

/** Image entière d'un arbre, retournée une fois sur deux, assombrie la nuit. */
function treeFrame(figure, darkness) {
  const image = artImage(TREE_ART[figure.tree]);
  if (!image) return null;
  return { image, sx: 0, sy: 0, sw: image.width, sh: image.height, flip: figure.id % 2 === 1, tint: [0, 0, 0, 0], bright: 1 - darkness * 0.6 };
}

export class FallbackMapAdapter {
  constructor({ container, center, onClick, onStatus, seed = 1337, reducedMotion = false, immersive = false }) {
    this.container = container;
    this.origin = { ...center };
    this.center = { ...center };
    this.selection = { ...center };
    this.snapshot = null;
    this.mode = "select";
    this.onClick = onClick ?? (() => {});
    this.onStatus = onStatus ?? (() => {});
    this.seed = seed >>> 0;
    this.reducedMotion = Boolean(reducedMotion);
    this.immersive = Boolean(immersive);
    /** @type {ReturnType<typeof immersiveCamera> | null} */
    this.camera = null;
    /** Incrémenté quand une tuile arrive : invalide le fond de carte en cache. */
    this.terrainVersion = 0;
    /** @type {HTMLCanvasElement | null} */
    this.terrainCanvas = null;
    /** @type {CanvasRenderingContext2D | null} */
    this.terrainCtx = null;
    this.terrainKey = "";
    this.uprightDpr = 1;
    /** Cap de la caméra immersive (0 = regard vers le nord) et cap visé, lissé. */
    this.bearing = 0;
    this.targetBearing = 0;
    this.skyDrag = null;
    this.animationTimeMs = 0;
    /** @type {Map<string, CanvasPattern>} */
    this.patterns = new Map();
    this.pixelsPerMeter = 1.05;
    /** Échelle de la vue carte, mise de côté pendant la vue immersive. */
    this.flatPixelsPerMeter = null;
    /** Distance caméra–survivant de la vue immersive (m), molette pour la changer. */
    /** @type {number} */
    this.cameraMeters = IMMERSIVE_CAMERA_METERS.initial;
    /** Tuiles d'eau connues (carte OSM) : le décor 3D est refait quand il en arrive. */
    this.waterTilesVersion = 0;
    /** @type {((gx: number, gy: number) => number) | null} */
    this.reliefHeight = null;
    /** Balises cliquables de la dernière image (coordonnées écran). */
    /** @type {{ x: number, y: number, r: number, pos: { lat: number, lng: number } }[]} */
    this.pinHits = [];
    this.dragging = false;
    this.dragMoved = false;
    /** Doigts posés (pincement) et pincement en cours. */
    this.pointers = new Map();
    this.pinch = null;
    this.pointerStart = null;
    this.centerStart = null;
    this.destroyed = false;

    this.canvas = document.createElement("canvas");
    this.canvas.className = "map-surface fallback-map-surface";
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("aria-label", "Carte procédurale de secours");
    // Couche debout de la vue immersive : ciel, figurines et météo, au-dessus du sol incliné.
    this.upright = document.createElement("canvas");
    this.upright.className = "map-upright";
    this.upright.setAttribute("aria-hidden", "true");
    this.upright.hidden = true;
    // Bande du ciel : glisser horizontalement fait pivoter la caméra autour du survivant.
    this.skyGrip = document.createElement("div");
    this.skyGrip.className = "map-sky-grip";
    this.skyGrip.hidden = true;
    this.skyGrip.title = "Glisser pour tourner la caméra (Q / E)";
    this.compass = document.createElement("button");
    this.compass.type = "button";
    this.compass.className = "map-compass";
    this.compass.hidden = true;
    this.compass.setAttribute("aria-label", "Orienter la caméra vers le nord");
    this.compass.title = "Caméra vers le nord (Q / E pour tourner)";
    this.compass.innerHTML = '<span class="map-compass-needle" aria-hidden="true"><b>N</b></span>';
    // 3D WebGL (relief réel, bâtiments) entre le ciel et l'avant-plan (pluie, barres de vie).
    this.glCanvas = document.createElement("canvas");
    this.glCanvas.className = "map-upright map-gl";
    this.glCanvas.setAttribute("aria-hidden", "true");
    this.glCanvas.hidden = true;
    this.front = document.createElement("canvas");
    this.front.className = "map-upright";
    this.front.setAttribute("aria-hidden", "true");
    this.front.hidden = true;
    this.frontCtx = this.front.getContext("2d");
    /** @type {ImmersiveGL | null} */
    this.gl3d = null;
    this.glFailed = false;
    this.container.replaceChildren(this.canvas, this.upright, this.glCanvas, this.front, this.skyGrip, this.compass);
    this.ctx = this.canvas.getContext("2d");
    this.uprightCtx = this.upright.getContext("2d");
    this.compass.addEventListener("click", () => this.resetBearing());
    this.skyGrip.addEventListener("pointerdown", (event) => {
      this.skyGrip.setPointerCapture(event.pointerId);
      this.skyDrag = { x: event.clientX, bearing: this.targetBearing };
    });
    this.skyGrip.addEventListener("pointermove", (event) => {
      if (!this.skyDrag || !this.camera) return;
      // Le ciel suit le doigt : un écran de large ≈ un demi-tour.
      this.targetBearing = this.skyDrag.bearing - ((event.clientX - this.skyDrag.x) / this.camera.width) * Math.PI;
    });
    const endSkyDrag = () => { this.skyDrag = null; };
    this.skyGrip.addEventListener("pointerup", (event) => {
      // Simple tap dans le ciel : il vise peut-être une balise lointaine.
      if (this.skyDrag && Math.abs(event.clientX - this.skyDrag.x) < 5) this.tapPin(event.clientX, event.clientY);
      endSkyDrag();
    });
    this.skyGrip.addEventListener("pointercancel", endSkyDrag);

    this.boundPointerDown = (event) => this.pointerDown(event);
    this.boundPointerMove = (event) => this.pointerMove(event);
    this.boundPointerUp = (event) => this.pointerUp(event);
    this.boundWheel = (event) => this.wheel(event);
    this.canvas.addEventListener("pointerdown", this.boundPointerDown);
    this.canvas.addEventListener("pointermove", this.boundPointerMove);
    this.canvas.addEventListener("pointerup", this.boundPointerUp);
    this.canvas.addEventListener("pointercancel", this.boundPointerUp);
    this.canvas.addEventListener("wheel", this.boundWheel, { passive: false });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.onStatus({ provider: "fallback", ready: true, label: "Terrain de secours procédural" });

    const animate = () => {
      if (this.destroyed) return;
      this.render();
      this.frameHandle = requestAnimationFrame(animate);
    };
    this.frameHandle = requestAnimationFrame(animate);
  }

  setMode(mode) {
    this.mode = mode;
    this.resize();
  }

  /** Vue immersive (sol incliné, ciel, figurines debout) en partie. */
  setImmersive(value) {
    this.immersive = Boolean(value);
    this.resize();
  }

  setSelection(position) {
    this.selection = { ...position };
  }

  setSnapshot(snapshot) {
    this.snapshot = snapshot;
  }

  setReducedMotion(value) {
    this.reducedMotion = Boolean(value);
  }

  setAnimationTime(value) {
    if (Number.isFinite(value)) this.animationTimeMs = value;
  }

  panTo(position, zoom) {
    this.center = { ...position };
    if (Number.isFinite(zoom)) {
      const scale = Math.max(0.45, Math.min(2.8, (zoom - 14) * 0.34));
      // En vue immersive, l'échelle est fixe : celle de la carte est retenue pour le retour.
      if (this.flatPixelsPerMeter !== null) this.flatPixelsPerMeter = scale;
      else this.pixelsPerMeter = scale;
    }
  }

  getCenter() {
    return { ...this.center };
  }

  /**
   * @param {string} _query
   * @returns {Promise<{ position: { lat: number, lng: number }, label: string } | null>}
   */
  async geocode(_query) {
    throw new Error("La recherche d’adresse nécessite Google Maps ou OpenStreetMap.");
  }

  async searchNearbyPois() {
    return [];
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const immersive = this.immersive && this.mode === "game";
    if (immersive && this.flatPixelsPerMeter === null) {
      this.flatPixelsPerMeter = this.pixelsPerMeter;
      this.pixelsPerMeter = IMMERSIVE_PIXELS_PER_METER;
    } else if (!immersive && this.flatPixelsPerMeter !== null) {
      this.pixelsPerMeter = this.flatPixelsPerMeter;
      this.flatPixelsPerMeter = null;
    }
    const camera = immersive ? immersiveCamera(width, height, immersiveZoomFor(height, this.pixelsPerMeter, this.cameraMeters)) : null;
    this.camera = camera;
    this.reliefHeight = null;
    this.upright.hidden = !camera;
    if (!camera) {
      this.glCanvas.hidden = true;
      this.front.hidden = true;
      this.canvas.classList.remove("is-draped");
    }
    this.skyGrip.hidden = !camera;
    this.compass.hidden = !camera;
    if (camera) this.skyGrip.style.height = `${Math.max(0, Math.round(camera.farEdgeY))}px`;
    this.canvas.classList.toggle("is-tilted", Boolean(camera));
    if (camera) {
      // Le sol, bien plus grand que l'écran, est rendu à 1 px CSS par pixel.
      this.width = camera.groundWidth;
      this.height = camera.groundHeight;
      this.dpr = 1;
      this.canvas.style.transform = groundMatrixCss(camera);
      for (const layer of [this.upright, this.front]) {
        layer.width = Math.round(width * dpr);
        layer.height = Math.round(height * dpr);
        layer.style.width = `${width}px`;
        layer.style.height = `${height}px`;
      }
      this.uprightDpr = dpr;
    } else {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.canvas.style.transform = "";
    }
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  /** Centre de rendu : en vue immersive, décalé vers le nord pour ancrer le survivant bas à l'écran. */
  withGroundView(callback) {
    // Réentrant : un appel imbriqué (altitude du relief depuis les balises) ne décale pas deux fois.
    if (!this.camera || this.inGroundView) return callback();
    const saved = this.center;
    this.center = latLngFromLocalMeters(saved, 0, (this.camera.anchorY - this.height / 2) / this.pixelsPerMeter);
    this.inGroundView = true;
    try {
      return callback();
    } finally {
      this.center = saved;
      this.inGroundView = false;
    }
  }

  /** Fait pivoter la caméra immersive (radians, sens horaire). */
  rotateBy(delta) {
    if (this.camera && Number.isFinite(delta)) this.targetBearing += delta;
  }

  /** Revient au nord par le plus court chemin. */
  resetBearing() {
    this.targetBearing = Math.round(this.targetBearing / (Math.PI * 2)) * Math.PI * 2;
  }

  /** Rotation autour du survivant (ancre) dans le canvas du sol. */
  rotateAboutAnchor(x, y, angle) {
    if (!this.camera || !angle) return { x, y };
    const dx = x - this.camera.anchorX;
    const dy = y - this.camera.anchorY;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return { x: this.camera.anchorX + dx * cos - dy * sin, y: this.camera.anchorY + dx * sin + dy * cos };
  }

  /** Point écran (coordonnées client) → pixel du sol, ou null au-dessus de l'horizon. */
  groundPoint(clientX, clientY) {
    const rect = this.container.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (!this.camera) return { x, y };
    // Relief affiché : le clic vise le sol en pente, pas un plan plat.
    return this.reliefHeight ? screenToRelief(this.camera, x, y, this.reliefHeight) : screenToGround(this.camera, x, y);
  }

  /** Point écran (coordonnées client) → position, ou null au-dessus de l'horizon. */
  screenToLatLng(clientX, clientY) {
    const point = this.groundPoint(clientX, clientY);
    return point ? this.withGroundView(() => this.unproject(point.x, point.y)) : null;
  }

  project(position) {
    const local = localMeters(this.center, position);
    const point = {
      x: this.width / 2 + local.x * this.pixelsPerMeter,
      y: this.height / 2 - local.y * this.pixelsPerMeter
    };
    return this.camera && this.bearing ? this.rotateAboutAnchor(point.x, point.y, -this.bearing) : point;
  }

  unproject(screenX, screenY) {
    const { x, y } = this.camera && this.bearing ? this.rotateAboutAnchor(screenX, screenY, this.bearing) : { x: screenX, y: screenY };
    const localX = (x - this.width / 2) / this.pixelsPerMeter;
    const localY = -(y - this.height / 2) / this.pixelsPerMeter;
    return latLngFromLocalMeters(this.center, localX, localY);
  }

  render() {
    if (!this.ctx || !this.width || !this.height) return;
    if (this.camera) {
      this.renderImmersive();
      return;
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawTerrain();
    if (this.mode === "select") {
      drawSelectionOverlay(this.ctx, (position) => this.project(position), this.selection, {
        width: this.width,
        height: this.height
      }, { clear: false });
    } else {
      drawGameOverlay(
        this.ctx,
        (position) => this.project(position),
        this.snapshot,
        { width: this.width, height: this.height },
        {
          zoom: 14 + this.pixelsPerMeter / 0.34,
          clear: false,
          reducedMotion: this.reducedMotion,
          animationTimeMs: this.animationTimeMs
        }
      );
    }
  }

  renderImmersive() {
    const camera = this.camera;
    const turn = this.targetBearing - this.bearing;
    this.bearing = this.reducedMotion || Math.abs(turn) < 0.002 ? this.targetBearing : this.bearing + turn * 0.2;
    const needle = `rotate(${(-this.bearing).toFixed(3)}rad)`;
    const needleElement = /** @type {HTMLElement} */ (this.compass.firstElementChild);
    if (needleElement && needleElement.style.transform !== needle) needleElement.style.transform = needle;
    /** @type {Array<any>} */
    const billboards = [];
    // La couche tactique est dessinée à l'échelle réelle : ses tailles en pixels
    // (icônes, épaves, effets) sont ramenées en mètres, ses distances restent exactes.
    const unit = this.pixelsPerMeter / OVERLAY_UNITS_PER_METER;
    this.withGroundView(() => {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.drawTerrain();
      this.drawOverlay(billboards);
    });
    for (const figure of billboards) {
      figure.x *= unit;
      figure.y *= unit;
      figure.height = ((FIGURE_METERS[figure.figure] ?? 1.8) * this.pixelsPerMeter) / FIGURE_FILL;
    }
    const dpr = this.uprightDpr || 1;
    const sceneOptions = {
      reducedMotion: this.reducedMotion,
      animationTimeMs: this.animationTimeMs,
      parallaxX: localMeters(this.origin, this.center).x * this.pixelsPerMeter,
      bearing: this.bearing
    };
    const drawn3d = this.renderRelief(billboards, dpr, sceneOptions);
    if (!drawn3d) this.reliefHeight = null;
    this.glCanvas.hidden = !drawn3d;
    this.front.hidden = !drawn3d;
    this.canvas.classList.toggle("is-draped", drawn3d);
    this.uprightCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const realCity = drawn3d && (this.buildingSet()?.list?.length ?? 0) > 0;
    const pins = this.immersivePins();
    const hits = drawImmersiveScene(this.uprightCtx, camera, billboards, this.snapshot, { ...sceneOptions, skyline: !realCity, layer: drawn3d ? "sky" : undefined, glSky: drawn3d, pins: drawn3d ? [] : pins });
    this.pinHits = hits;
    if (drawn3d) {
      this.frontCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.pinHits = drawImmersiveScene(this.frontCtx, camera, billboards, this.snapshot, { ...sceneOptions, layer: "front", pins });
    }
  }

  /**
   * Balises debout des lieux découverts et de la base (au-delà de 60 m), posées
   * sur le relief, jusqu'à 1,5 km : on s'oriente dans la ville en 3D.
   */
  immersivePins() {
    const state = this.snapshot;
    const camera = this.camera;
    if (!state || !camera) return [];
    const ppm = this.pixelsPerMeter;
    const player = state.player?.pos ?? this.center;
    const entries = state.pois
      .filter((poi) => poi.discovered)
      .map((poi) => ({
        kind: "poi", pos: poi.pos, type: poi.type, name: poi.name, selected: poi.id === state.selectedPoiId,
        looted: Boolean(poi.looted), nest: Boolean(poi.nest?.active), outpost: Boolean(poi.outpost),
        mission: Boolean(poi.missionMarker || (poi.campaignSignalPart && !poi.signalPartCollected)), badgeMeters: 1.6
      }));
    if (state.base?.pos && distanceMeters(player, state.base.pos) > 60) {
      entries.push({ kind: "base", pos: state.base.pos, type: "base", name: "Base", selected: false, looted: false, nest: false, outpost: false, mission: false, badgeMeters: 2.2 });
    }
    return this.withGroundView(() => entries.flatMap((entry) => {
      const distance = distanceMeters(player, entry.pos);
      if (distance > 1500) return [];
      const point = this.project(entry.pos);
      const h = this.reliefHeight?.(point.x, point.y) ?? 0;
      const foot = groundToScreen3(camera, point.x, point.y, h);
      const top = groundToScreen3(camera, point.x, point.y, h + PIN_POLE_METERS * ppm);
      if (!foot || !top) return [];
      return [{ ...entry, distance, foot, top: { ...top, scale: top.scale * ppm } }];
    }));
  }

  /** Couche tactique de la vue immersive, ramenée à l'échelle réelle. */
  drawOverlay(billboards) {
    const unit = this.pixelsPerMeter / OVERLAY_UNITS_PER_METER;
    this.ctx.setTransform(unit, 0, 0, unit, 0, 0);
    drawGameOverlay(
      this.ctx,
      (position) => {
        const point = this.project(position);
        return { x: point.x / unit, y: point.y / unit };
      },
      this.snapshot,
      { width: this.width / unit, height: this.height / unit },
      {
        zoom: 17,
        clear: false,
        reducedMotion: this.reducedMotion,
        animationTimeMs: this.animationTimeMs,
        billboards,
        bearing: this.bearing,
        // Base en volumes WebGL (image précédente) : plus d'image de base peinte au sol.
        base3d: !this.glCanvas.hidden
      }
    );
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** Altitude réelle (m) d'un point, ou null : le terrain de secours est plat. */
  elevationAt(_position) {
    return null;
  }

  /** Décor debout du sol réel (arbres) : le terrain de secours n'en a pas. */
  groundFigures() {
    return [];
  }

  /**
   * Décor de rue (déterministe autour de la base) dans un disque autour d'un
   * point, en mètres dans le repère de ce point.
   */
  streetDecor(state, origin, radius) {
    if (!state.base?.pos) return [];
    const shift = localMeters(origin, state.base.pos);
    return decorInDisk(state.seed ?? 0, localMeters(state.base.pos, origin), radius, decorZones(state, localMeters))
      .map((decor) => ({ ...decor, x: decor.x + shift.x, y: decor.y + shift.y }))
      // Pas d'épave ni d'arbre mort sur l'eau (mer, port, rivières des tuiles).
      .filter((decor) => !this.isWater(latLngFromLocalMeters(origin, decor.x, decor.y)));
  }

  /**
   * Altitude de l'eau visible (m) : la plus basse des altitudes relevées sur
   * une grille 7×7 du sol, aux points qui sont dans l'eau ; null sans eau.
   * À appeler dans la vue du sol (withGroundView).
   */
  waterLevel(width, height, reference) {
    let level = Infinity;
    for (let i = 0; i < 7; i += 1) {
      for (let j = 0; j < 7; j += 1) {
        const position = this.unproject(((i + 0.5) / 7) * width, ((j + 0.5) / 7) * height);
        if (this.isWater(position)) level = Math.min(level, this.elevationAt(position) ?? reference);
      }
    }
    return Number.isFinite(level) ? level : null;
  }

  /** Point dans l'eau ? Le terrain de secours n'a pas d'eau repérée. */
  isWater(_position) {
    return false;
  }

  /** Arbres morts du décor, debout comme les vrais arbres (vue du sol en cours). */
  deadTrees(state) {
    const ppm = this.pixelsPerMeter;
    return this.streetDecor(state, this.center, 260)
      .filter((decor) => decor.kind === "dead-tree")
      .map((decor, index) => {
        const point = this.project(latLngFromLocalMeters(this.center, decor.x, decor.y));
        return { tree: "bare", id: index, x: point.x, y: point.y, height: (decor.meters * ppm) / 0.98 };
      });
  }

  /** Bâtiments réels chargés : le terrain de secours n'en a pas. */
  buildingSet() {
    return null;
  }

  /** Version des données d'altitude, pour invalider le maillage du sol. */
  elevationVersion() {
    return 0;
  }

  /**
   * Relief et bâtiments en WebGL. Renvoie false (la vue CSS inclinée reste
   * affichée) si WebGL manque ou si le sol dépasse la taille de texture.
   */
  renderRelief(billboards, dpr, sceneOptions) {
    const camera = this.camera;
    if (this.glFailed || !this.snapshot) return false;
    if (!this.gl3d) {
      try {
        this.gl3d = new ImmersiveGL(this.glCanvas);
      } catch (error) {
        console.warn("Relief 3D indisponible, vue inclinée simple.", error);
        this.glFailed = true;
        return false;
      }
    }
    if (!this.gl3d.supports(this.canvas.width, this.canvas.height)) return false;
    const ppm = this.pixelsPerMeter;
    const playerElevation = this.elevationAt(this.center);
    const reference = playerElevation ?? 0;
    // 1:1 : un mètre de dénivelé = un mètre au sol (pixelsPerMeter pixels).
    const heightAt = (position) => ((this.elevationAt(position) ?? reference) - reference) * ppm;
    /** Hauteur (px) d'un pixel du sol, pour viser le relief au clic. */
    this.reliefHeight = (gx, gy) => this.withGroundView(() => heightAt(this.unproject(gx, gy)));
    const buildings = this.buildingSet();
    const state = this.snapshot;
    const meshOrigin = buildings?.origin ?? state.base?.pos ?? this.center;
    const darkness = nightDarkness(state.totalMinutes ?? 0);
    // Atmosphère : soleil réel selon l'heure et la latitude, météo qui glisse.
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const elapsed = this.atmosphereClock ? (now - this.atmosphereClock) / 1000 : 0;
    this.atmosphereClock = now;
    this.atmosphere = blendAtmosphere(this.atmosphere ?? null, atmosphereTarget(state.totalMinutes ?? 0, state.weather?.type ?? "clear", this.center.lat), Math.min(elapsed, 5));
    const atmosphere = this.atmosphere;
    const rig = lightRig(atmosphere);
    // Direction vers la lumière (est, nord, haut) : soleil le jour, lune la nuit.
    const sun = rig.dir;
    const scene = this.withGroundView(() => {
      // Décor debout du sol réel (arbres) : dessiné en 3D seulement, sans marques.
      const decor = [...this.groundFigures(), ...this.deadTrees(state)];
      for (const figure of [...billboards, ...decor]) figure.h = heightAt(this.unproject(figure.x, figure.y));
      const lightGround = this.rotateAboutAnchor(sun[0], -sun[1], -this.bearing);
      const anchor = this.rotateAboutAnchor(0, 0, -this.bearing);
      const light = { x: lightGround.x - anchor.x, y: lightGround.y - anchor.y, z: sun[2] };
      // Repère des volumes (bâtiments OSM et base) : mètres autour de l'origine → pixels du sol.
      const origin = this.project(meshOrigin);
      const east = this.project(latLngFromLocalMeters(meshOrigin, 100, 0));
      const north = this.project(latLngFromLocalMeters(meshOrigin, 0, 100));
      const model = new Float32Array([
        (east.x - origin.x) / 100, (east.y - origin.y) / 100, 0, 0,
        (north.x - origin.x) / 100, (north.y - origin.y) / 100, 0, 0,
        0, 0, ppm, 0,
        origin.x, origin.y, -reference * ppm, 1
      ]);
      // Pixels du sol → mètres du monde (autour d'un repère fixe du quartier),
      // pour ancrer nuages et ombres au monde quand la caméra tourne ou avance.
      const worldRef = { lat: Math.round(this.center.lat * 20) / 20, lng: Math.round(this.center.lng * 20) / 20 };
      const ax = this.camera.anchorX;
      const ay = this.camera.anchorY;
      const at = (gx, gy) => localMeters(worldRef, this.unproject(gx, gy));
      const o = at(ax, ay);
      const ex = at(ax + 100, ay);
      const ey = at(ax, ay + 100);
      const a = (ex.x - o.x) / 100;
      const b = (ex.y - o.y) / 100;
      const c = (ey.x - o.x) / 100;
      const d = (ey.y - o.y) / 100;
      const groundWorld = new Float32Array([a, b, 0, c, d, 0, o.x - a * ax - c * ay, o.y - b * ax - d * ay, 1]);
      const toWorld = new Float32Array([a, b, 0, c, d, 0, 0, 0, 1 / ppm]);
      const width = this.width;
      const height = this.height;
      return {
        decor,
        model,
        groundWorld,
        toWorld,
        cameraWorld: [o.x, o.y, 2],
        forward: [-c, -d],
        waterLevel: this.waterLevel(width, height, reference),
        terrainGrid: () => this.withGroundView(() => terrainGrid(width, height, (gx, gy) => heightAt(this.unproject(gx, gy)), light))
      };
    });
    const elevationVersion = this.elevationVersion();
    try {
      this.render3d(scene, buildings, meshOrigin, reference, billboards, camera, dpr, darkness, sun, state, sceneOptions, elevationVersion, atmosphere, rig);
    } catch (error) {
      console.warn("Relief 3D interrompu, vue inclinée simple.", error);
      this.glFailed = true;
      return false;
    }
    return true;
  }

  /**
   * Sol fin (tuiles et couche tactique) centré sur le survivant, nord en haut,
   * et matrice pixel du sol → coordonnées de texture de ce sol fin.
   */
  drawDetail() {
    if (!this.detailCanvas) {
      this.detailCanvas = document.createElement("canvas");
      this.detailCanvas.width = DETAIL_SIZE;
      this.detailCanvas.height = DETAIL_SIZE;
      this.detailCtx = this.detailCanvas.getContext("2d");
    }
    if (!this.detailCtx) return null;
    // Repère du sol (tourné) → mètres autour du survivant → texture.
    const player = this.center;
    const matrix = this.withGroundView(() => {
      const anchor = { x: this.camera.anchorX, y: this.camera.anchorY };
      const uv = (gx, gy) => {
        const local = localMeters(player, this.unproject(gx, gy));
        return { x: 0.5 + (local.x * DETAIL_PIXELS_PER_METER) / DETAIL_SIZE, y: 0.5 - (local.y * DETAIL_PIXELS_PER_METER) / DETAIL_SIZE };
      };
      return { o: uv(anchor.x, anchor.y), ex: uv(anchor.x + 100, anchor.y), ey: uv(anchor.x, anchor.y + 100), anchor };
    });
    const saved = { ctx: this.ctx, width: this.width, height: this.height, dpr: this.dpr, ppm: this.pixelsPerMeter, bearing: this.bearing };
    try {
      this.ctx = this.detailCtx;
      this.width = DETAIL_SIZE;
      this.height = DETAIL_SIZE;
      this.dpr = 1;
      this.pixelsPerMeter = DETAIL_PIXELS_PER_METER;
      this.bearing = 0;
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.drawProceduralTerrain();
      this.drawOverlay([]);
    } finally {
      this.ctx = saved.ctx;
      this.width = saved.width;
      this.height = saved.height;
      this.dpr = saved.dpr;
      this.pixelsPerMeter = saved.ppm;
      this.bearing = saved.bearing;
    }
    const { o, ex, ey, anchor } = matrix;
    const a = (ex.x - o.x) / 100;
    const b = (ex.y - o.y) / 100;
    const c = (ey.x - o.x) / 100;
    const d = (ey.y - o.y) / 100;
    return {
      canvas: this.detailCanvas,
      matrix: new Float32Array([a, b, 0, c, d, 0, o.x - a * anchor.x - c * anchor.y, o.y - b * anchor.x - d * anchor.y, 1])
    };
  }

  /** Zone et clé de la carte d'ombre : refaite quand le soleil bouge ou que le survivant s'éloigne. */
  shadowFrame(meshOrigin, reference, sun) {
    const local = localMeters(meshOrigin, this.center);
    const cx = Math.round(local.x / 40) * 40;
    const cy = Math.round(local.y / 40) * 40;
    return {
      playerModel: [local.x, local.y],
      shadowCenter: [cx, cy, reference],
      shadowKey: `${sun.map((value) => Math.round(value * 300)).join(",")}|${cx},${cy}|${Math.round(reference)}`
    };
  }

  /** Survivant à l'écran, en pixels du tampon WebGL : centre et rayon de découpe des murs. */
  playerDisc(billboards, camera, dpr) {
    const player = billboards.find((figure) => figure.player);
    if (!player) return null;
    const screen = groundToScreen3(camera, player.x, player.y, (player.h ?? 0) + player.height * 0.5);
    if (!screen) return null;
    const radius = Math.max(48, player.height * screen.scale * 1.1);
    return [screen.x * dpr, (camera.height - screen.y) * dpr, radius * dpr];
  }

  render3d(scene, buildings, meshOrigin, reference, billboards, camera, dpr, darkness, sun, state, sceneOptions, elevationVersion, atmosphere, rig) {
    const ppm = this.pixelsPerMeter;
    const groundAt = (x, y) => this.elevationAt(latLngFromLocalMeters(meshOrigin, x, y)) ?? reference;
    const overcast = skyOvercast(atmosphere);
    const time = sceneOptions.reducedMotion ? 0 : (sceneOptions.animationTimeMs ?? 0) / 1000;
    // Vent d'ouest-sud-ouest ; la dérive est accélérée pour rester visible.
    const drift = atmosphere.wind * time * 6;
    const wall = typeof performance !== "undefined" ? performance.now() : 0;
    const flash = state.weather?.type === "storm" && !sceneOptions.reducedMotion && Math.sin(wall * 0.0007) > 0.992 ? 1 : 0;
    const flat = rig.ambient.map((value, index) => value + rig.sun[index] * Math.max(0, rig.dir[2]));
    const daylight = flat.map((value) => darkness + (1 - darkness) * Math.max(0.35, Math.min(1.15, value)));
    this.gl3d.render({
      camera,
      ground: this.canvas,
      dpr,
      terrainKey: [this.center.lat, this.center.lng, ppm, this.width, this.height, this.bearing.toFixed(4), elevationVersion].join("|"),
      terrainGrid: scene.terrainGrid,
      // Une tuile de bâtiments = un morceau (détail allégé au loin) ; base, avant-postes et décor = un morceau toujours dessiné.
      chunks: [
        ...(buildings?.tiles ?? []).map((tile) => ({
          key: `tile|${tile.key}|${tile.version}|${meshOrigin.lat},${meshOrigin.lng}|${elevationVersion}`,
          mesh: () => buildingMesh(tile.list, groundAt),
          lod: () => buildingMesh(lodBuildings(tile.list), groundAt, { detail: false })
        })),
        {
          key: `local|${buildings?.version ?? 0}|${this.waterTilesVersion ?? 0}|${meshOrigin.lat},${meshOrigin.lng}|${baseKey(state.base)}|${state.seed ?? 0},${state.pois.length}|${state.pois.filter((poi) => poi.outpost).map((poi) => poi.id).join(",")}|${elevationVersion}`,
          always: true,
          mesh: () => buildingMesh(
            [
              ...baseParts(state.base, meshOrigin),
              ...outpostParts(state.pois, meshOrigin),
              ...decorParts(this.streetDecor(state, meshOrigin, DECOR_MESH_RADIUS), buildings?.list)
            ],
            groundAt
          )
        }
      ],
      vehicleKey: `${vehicleKey(state)}|${meshOrigin.lat},${meshOrigin.lng}|${elevationVersion}`,
      vehicleMesh: () => buildingMesh(
        vehicleParts(state, meshOrigin),
        (x, y) => this.elevationAt(latLngFromLocalMeters(meshOrigin, x, y)) ?? reference
      ),
      model: scene.model,
      light: sun,
      night: darkness,
      fog: fogColor(atmosphere, scene.forward),
      atmosphere,
      rig,
      overcast,
      toWorld: scene.toWorld,
      groundWorld: scene.groundWorld,
      cameraWorld: scene.cameraWorld,
      cloudAmbient: atmosphere.ambient.map((value) => value * 0.25 * (1 - overcast * 0.5)),
      wind: [-0.88 * drift, -0.47 * drift],
      time,
      flash,
      stars: Math.max(0, (darkness - 0.3) / 0.7) * (1 - overcast),
      daylight,
      // Eau : masque du grand sol (mer, rivières, bassins) et reflets selon le temps.
      water: this.waterCanvas && this.waterVersion ? { mask: this.waterCanvas, key: this.waterVersion } : null,
      // Ciel reflété par l'eau et les vitres, houle et pluie.
      skyLook: waterLook(atmosphere),
      // Plan des reflets (altitude de l'eau visible) ; exposition un peu relevée la nuit (œil adapté).
      waterLevel: scene.waterLevel,
      exposure: 1.3 + darkness * 0.4,
      // Carte d'ombre centrée sur le survivant (repère des volumes, pas de 40 m).
      ...this.shadowFrame(meshOrigin, reference, sun),
      figures: [...billboards, ...scene.decor],
      detail: this.drawDetail(),
      pixelsPerMeter: ppm,
      player: this.playerDisc(billboards, camera, dpr),
      frameOf: (figure) => figure.tree ? treeFrame(figure, darkness) : figureFrame(figure, state, sceneOptions)
    });
  }

  /**
   * Fond de carte mis en cache : redessiné seulement quand la vue, la taille,
   * les textures ou les tuiles changent, puis recopié à chaque image.
   */
  /**
   * Dessin dans le masque de l'eau (demi-résolution du sol, même repère),
   * seulement pendant que le grand sol est redessiné en vue immersive.
   * @param {(mask: CanvasRenderingContext2D) => void} draw
   */
  maskDraw(draw) {
    const mask = this.maskCtx;
    if (!mask) return;
    const t = this.ctx.getTransform();
    mask.setTransform(t.a / 2, t.b / 2, t.c / 2, t.d / 2, t.e / 2, t.f / 2);
    draw(mask);
  }

  /** Masque de l'eau vidé, à la taille du sol : les couleurs OSM d'origine (eau #aad3df) y sont reportées. */
  prepareWaterMask() {
    if (!this.waterCanvas) {
      this.waterCanvas = document.createElement("canvas");
      this.waterCtx = this.waterCanvas.getContext("2d");
      this.waterVersion = 0;
    }
    if (!this.waterCtx) return null;
    const width = Math.max(1, Math.ceil(this.canvas.width / 2));
    const height = Math.max(1, Math.ceil(this.canvas.height / 2));
    if (this.waterCanvas.width !== width || this.waterCanvas.height !== height) {
      this.waterCanvas.width = width;
      this.waterCanvas.height = height;
    }
    this.waterCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.waterCtx.clearRect(0, 0, width, height);
    this.waterVersion += 1;
    return this.waterCtx;
  }

  drawTerrain() {
    const bearing = this.camera ? this.bearing : 0;
    const key = [this.center?.lat, this.center?.lng, this.pixelsPerMeter, this.width, this.height, this.dpr, this.patterns?.size, this.terrainVersion, bearing.toFixed(4)].join("|");
    if (!this.terrainCanvas && typeof document !== "undefined") {
      this.terrainCanvas = document.createElement("canvas");
      this.terrainCtx = this.terrainCanvas.getContext("2d");
    }
    if (!this.terrainCtx) {
      this.drawProceduralTerrain();
      return;
    }
    if (this.terrainKey !== key) {
      if (this.terrainCanvas.width !== this.canvas.width || this.terrainCanvas.height !== this.canvas.height) {
        this.terrainCanvas.width = this.canvas.width;
        this.terrainCanvas.height = this.canvas.height;
      }
      const target = this.ctx;
      const size = { width: this.width, height: this.height };
      const center = this.center;
      this.ctx = this.terrainCtx;
      this.maskCtx = this.camera ? this.prepareWaterMask() : null;
      try {
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        if (bearing) {
          // Caméra tournée : le terrain nord en haut est dessiné pivoté autour du
          // survivant, sur un cadre élargi qui couvre tout le trapèze visible.
          const camera = this.camera;
          this.ctx.clearRect(0, 0, size.width, size.height);
          const covered = [[0, camera.farEdgeY], [camera.width, camera.farEdgeY], [camera.width, camera.height], [0, camera.height]]
            .map(([x, y]) => screenToGround(camera, x, y))
            .map((point) => this.rotateAboutAnchor(point.x, point.y, bearing));
          const left = Math.min(...covered.map((point) => point.x)) - 48;
          const top = Math.min(...covered.map((point) => point.y)) - 48;
          const right = Math.max(...covered.map((point) => point.x)) + 48;
          const bottom = Math.max(...covered.map((point) => point.y)) + 48;
          this.ctx.translate(camera.anchorX, camera.anchorY);
          this.ctx.rotate(-bearing);
          this.ctx.translate(-camera.anchorX + left, -camera.anchorY + top);
          // Le terrain est centré sur son cadre : on recentre la vue sur ce cadre.
          this.center = latLngFromLocalMeters(
            center,
            ((left + right) / 2 - size.width / 2) / this.pixelsPerMeter,
            -((top + bottom) / 2 - size.height / 2) / this.pixelsPerMeter
          );
          this.width = right - left;
          this.height = bottom - top;
        }
        this.drawProceduralTerrain();
      } finally {
        this.ctx = target;
        this.maskCtx = null;
        this.width = size.width;
        this.height = size.height;
        this.center = center;
      }
      this.terrainKey = key;
    }
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.drawImage(this.terrainCanvas, 0, 0);
    this.ctx.restore();
  }

  drawProceduralTerrain() {
    const ctx = this.ctx;
    const width = this.width;
    const height = this.height;
    ctx.clearRect(0, 0, width, height);
    const centerFromOrigin = localMeters(this.origin, this.center);
    const ground = this.texturePattern(ctx, "ground", centerFromOrigin);
    const textured = Boolean(ground);
    ctx.fillStyle = ground ?? "#273226";
    ctx.fillRect(0, 0, width, height);

    const halfWorldX = width / (2 * this.pixelsPerMeter);
    const halfWorldY = height / (2 * this.pixelsPerMeter);
    const cellSize = 150;
    const minCellX = Math.floor((centerFromOrigin.x - halfWorldX) / cellSize) - 1;
    const maxCellX = Math.ceil((centerFromOrigin.x + halfWorldX) / cellSize) + 1;
    const minCellY = Math.floor((centerFromOrigin.y - halfWorldY) / cellSize) - 1;
    const maxCellY = Math.ceil((centerFromOrigin.y + halfWorldY) / cellSize) + 1;

    for (let cellY = minCellY; cellY <= maxCellY; cellY += 1) {
      for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
        const noise = stableNoise(cellX, cellY, this.seed);
        const x = width / 2 + (cellX * cellSize - centerFromOrigin.x) * this.pixelsPerMeter;
        const y = height / 2 - ((cellY + 1) * cellSize - centerFromOrigin.y) * this.pixelsPerMeter;
        const sizePx = cellSize * this.pixelsPerMeter + 1;
        const green = Math.round(37 + noise * 24);
        const red = Math.round(33 + noise * 18);
        const blue = Math.round(27 + noise * 12);
        ctx.fillStyle = textured ? `rgba(${red}, ${green}, ${blue}, .38)` : `rgb(${red}, ${green}, ${blue})`;
        ctx.fillRect(x, y, sizePx, sizePx);
        if (textured && noise < 0.16) {
          ctx.fillStyle = this.texturePattern(ctx, "rubble", centerFromOrigin);
          ctx.globalAlpha = .55;
          ctx.fillRect(x, y, sizePx, sizePx);
          ctx.globalAlpha = 1;
        }

        if (noise > 0.54) this.drawCellBuildings(ctx, cellX, cellY, x, y, sizePx, noise);
      }
    }

    this.drawRoads(ctx, centerFromOrigin);
    this.drawVignette(ctx, width, height);
  }

  /**
   * Motif de texture ancré au monde (il glisse avec la carte et suit le zoom),
   * ou ancré à l'origine locale du contexte quand centerFromOrigin est null.
   * @returns {CanvasPattern | null}
   */
  texturePattern(ctx, id, centerFromOrigin) {
    const image = artImage(TEXTURE_ART[id]);
    if (!image || typeof ctx.createPattern !== "function") return null;
    let pattern = this.patterns.get(id);
    if (!pattern) {
      pattern = ctx.createPattern(image, "repeat");
      if (!pattern) return null;
      this.patterns.set(id, pattern);
    }
    if (typeof DOMMatrix !== "undefined" && typeof pattern.setTransform === "function") {
      const scale = (TEXTURE_METERS[id] * this.pixelsPerMeter) / image.width;
      const matrix = new DOMMatrix();
      if (centerFromOrigin) {
        matrix.translateSelf(this.width / 2 - centerFromOrigin.x * this.pixelsPerMeter, this.height / 2 + centerFromOrigin.y * this.pixelsPerMeter);
      }
      pattern.setTransform(matrix.scaleSelf(scale, scale));
    }
    return pattern;
  }

  drawCellBuildings(ctx, cellX, cellY, x, y, sizePx, noise) {
    const count = 2 + Math.floor(noise * 5);
    for (let index = 0; index < count; index += 1) {
      const n1 = stableNoise(cellX * 11 + index, cellY * 17 - index, this.seed ^ 0x55aa);
      const n2 = stableNoise(cellX * 23 - index, cellY * 7 + index, this.seed ^ 0xaa55);
      const bx = x + (0.1 + n1 * 0.76) * sizePx;
      const by = y + (0.12 + n2 * 0.72) * sizePx;
      const bw = Math.max(4, (10 + n2 * 20) * this.pixelsPerMeter);
      const bh = Math.max(4, (8 + n1 * 18) * this.pixelsPerMeter);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate((n1 - 0.5) * 0.35);
      const roof = this.texturePattern(ctx, n2 > 0.55 ? "tiles" : "roof", null);
      ctx.fillStyle = "rgba(0,0,0,.45)";
      ctx.fillRect(-bw / 2 + 3, -bh / 2 + 3, bw, bh);
      ctx.fillStyle = roof ?? (noise > 0.78 ? "rgba(127,119,100,.58)" : "rgba(92,92,78,.55)");
      ctx.strokeStyle = "rgba(18,21,17,.62)";
      ctx.lineWidth = 1;
      ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
      ctx.restore();
    }
  }

  drawRoads(ctx, centerFromOrigin) {
    const width = this.width;
    const height = this.height;
    const p = this.pixelsPerMeter;
    const worldToScreen = (x, y) => ({
      x: width / 2 + (x - centerFromOrigin.x) * p,
      y: height / 2 - (y - centerFromOrigin.y) * p
    });

    const roads = [
      { a: [-2200, -260], b: [2200, 440], width: 18 },
      { a: [-480, -2200], b: [190, 2200], width: 13 },
      { a: [-2200, 760], b: [2200, 920], width: 9 },
      { a: [-1500, -1250], b: [1450, 1550], width: 8 }
    ];

    for (const road of roads) {
      const a = worldToScreen(road.a[0], road.a[1]);
      const b = worldToScreen(road.b[0], road.b[1]);
      ctx.strokeStyle = "rgba(18,20,18,.72)";
      ctx.lineWidth = road.width * p + 5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = this.texturePattern(ctx, "asphalt", centerFromOrigin) ?? "rgba(88,91,84,.88)";
      ctx.lineWidth = road.width * p;
      ctx.stroke();
      ctx.strokeStyle = "rgba(184,174,121,.45)";
      ctx.lineWidth = Math.max(1, p);
      ctx.setLineDash([12 * p, 10 * p]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawVignette(ctx, width, height) {
    if (this.camera) return;
    const gradient = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.18,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,.42)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  /** Écart entre deux doigts posés, ou null. */
  pinchSpan() {
    const points = [...this.pointers.values()];
    return points.length === 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : null;
  }

  pointerDown(event) {
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const span = this.pinchSpan();
    if (span) {
      // Deux doigts : pincer zoome la carte ou rapproche la caméra immersive.
      this.pinch = { span, meters: this.cameraMeters, ppm: this.pixelsPerMeter };
      this.dragging = false;
      this.dragMoved = true;
      return;
    }
    this.canvas.setPointerCapture(event.pointerId);
    this.dragging = true;
    this.dragMoved = false;
    this.pointerStart = { x: event.clientX, y: event.clientY };
    this.centerStart = { ...this.center };
  }

  pointerMove(event) {
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const span = this.pinch ? this.pinchSpan() : null;
    if (span && this.pinch) {
      const ratio = span / Math.max(1, this.pinch.span);
      if (this.camera) {
        const meters = Math.max(IMMERSIVE_CAMERA_METERS.min, Math.min(IMMERSIVE_CAMERA_METERS.max, this.pinch.meters / ratio));
        if (Math.abs(meters / this.cameraMeters - 1) > 0.02) {
          this.cameraMeters = meters;
          this.resize();
        }
      } else {
        this.pixelsPerMeter = Math.max(0.38, Math.min(2.8, this.pinch.ppm * ratio));
      }
      return;
    }
    if (!this.dragging || !this.pointerStart || !this.centerStart) return;
    if (Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) > 4) this.dragMoved = true;
    // Déplacement mesuré au sol : exact aussi sur le plan incliné.
    const from = this.groundPoint(this.pointerStart.x, this.pointerStart.y);
    const to = this.groundPoint(event.clientX, event.clientY);
    if (!from || !to) return;
    // Caméra tournée : le geste est ramené dans le repère nord en haut.
    const turn = this.camera ? this.bearing : 0;
    const dx = (to.x - from.x) * Math.cos(turn) - (to.y - from.y) * Math.sin(turn);
    const dy = (to.x - from.x) * Math.sin(turn) + (to.y - from.y) * Math.cos(turn);
    const east = -dx / this.pixelsPerMeter;
    const north = dy / this.pixelsPerMeter;
    this.center = latLngFromLocalMeters(this.centerStart, east, north);
  }

  /** Balise touchée : on vise le lieu lui-même. Renvoie true si une balise a été touchée. */
  tapPin(clientX, clientY) {
    if (!this.camera) return false;
    const rect = this.container.getBoundingClientRect();
    const pin = this.pinHits.find((hit) => Math.hypot(clientX - rect.left - hit.x, clientY - rect.top - hit.y) <= hit.r);
    if (pin) this.onClick(pin.pos);
    return Boolean(pin);
  }

  pointerUp(event) {
    this.pointers.delete(event.pointerId);
    if (this.pinch) {
      if (this.pointers.size === 0) this.pinch = null;
      return;
    }
    if (!this.dragging) return;
    this.dragging = false;
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {}
    if (!this.dragMoved) {
      if (this.tapPin(event.clientX, event.clientY)) return;
      const position = this.screenToLatLng(event.clientX, event.clientY);
      if (position) this.onClick(position);
    }
  }

  wheel(event) {
    event.preventDefault();
    if (this.camera) {
      // Vue immersive : la molette rapproche ou éloigne la caméra du survivant.
      const meters = this.cameraMeters * Math.exp(event.deltaY * 0.0015);
      this.cameraMeters = Math.max(IMMERSIVE_CAMERA_METERS.min, Math.min(IMMERSIVE_CAMERA_METERS.max, meters));
      this.resize();
      return;
    }
    const before = this.screenToLatLng(event.clientX, event.clientY);
    const factor = Math.exp(-event.deltaY * 0.0012);
    this.pixelsPerMeter = Math.max(0.38, Math.min(2.8, this.pixelsPerMeter * factor));
    const after = this.screenToLatLng(event.clientX, event.clientY);
    if (!before || !after) return;
    const delta = localMeters(after, before);
    this.center = latLngFromLocalMeters(this.center, delta.x, delta.y);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.frameHandle);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener("pointerdown", this.boundPointerDown);
    this.canvas.removeEventListener("pointermove", this.boundPointerMove);
    this.canvas.removeEventListener("pointerup", this.boundPointerUp);
    this.canvas.removeEventListener("pointercancel", this.boundPointerUp);
    this.canvas.removeEventListener("wheel", this.boundWheel);
    this.container.replaceChildren();
  }
}
