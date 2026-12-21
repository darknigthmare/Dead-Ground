import { drawGameOverlay, drawSelectionOverlay } from "../renderer.js";
import {
  latLngFromLocalMeters,
  localMeters
} from "../geo.js";
import { stableNoise } from "../rng.js";
import { artImage, TEXTURE_ART } from "../art.js";
import { drawImmersiveScene } from "../immersive.js";
import { groundMatrixCss, immersiveCamera, screenToGround } from "../perspective.js";

// Taille réelle couverte par une répétition de texture, en mètres.
const TEXTURE_METERS = Object.freeze({ ground: 48, asphalt: 14, roof: 22, tiles: 9, rubble: 30 });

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
    this.animationTimeMs = 0;
    /** @type {Map<string, CanvasPattern>} */
    this.patterns = new Map();
    this.pixelsPerMeter = 1.05;
    this.dragging = false;
    this.dragMoved = false;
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
    this.container.replaceChildren(this.canvas, this.upright);
    this.ctx = this.canvas.getContext("2d");
    this.uprightCtx = this.upright.getContext("2d");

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
      this.pixelsPerMeter = Math.max(0.45, Math.min(2.8, (zoom - 14) * 0.34));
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
    const camera = this.immersive && this.mode === "game" ? immersiveCamera(width, height) : null;
    this.camera = camera;
    this.upright.hidden = !camera;
    this.canvas.classList.toggle("is-tilted", Boolean(camera));
    if (camera) {
      // Le sol, bien plus grand que l'écran, est rendu à 1 px CSS par pixel.
      this.width = camera.groundWidth;
      this.height = camera.groundHeight;
      this.dpr = 1;
      this.canvas.style.transform = groundMatrixCss(camera);
      this.upright.width = Math.round(width * dpr);
      this.upright.height = Math.round(height * dpr);
      this.upright.style.width = `${width}px`;
      this.upright.style.height = `${height}px`;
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
    if (!this.camera) return callback();
    const saved = this.center;
    this.center = latLngFromLocalMeters(saved, 0, (this.camera.anchorY - this.height / 2) / this.pixelsPerMeter);
    try {
      return callback();
    } finally {
      this.center = saved;
    }
  }

  /** Point écran (coordonnées client) → pixel du sol, ou null au-dessus de l'horizon. */
  groundPoint(clientX, clientY) {
    const rect = this.container.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return this.camera ? screenToGround(this.camera, x, y) : { x, y };
  }

  /** Point écran (coordonnées client) → position, ou null au-dessus de l'horizon. */
  screenToLatLng(clientX, clientY) {
    const point = this.groundPoint(clientX, clientY);
    return point ? this.withGroundView(() => this.unproject(point.x, point.y)) : null;
  }

  project(position) {
    const local = localMeters(this.center, position);
    return {
      x: this.width / 2 + local.x * this.pixelsPerMeter,
      y: this.height / 2 - local.y * this.pixelsPerMeter
    };
  }

  unproject(x, y) {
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
    /** @type {Array<any>} */
    const billboards = [];
    this.withGroundView(() => {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.drawTerrain();
      drawGameOverlay(
        this.ctx,
        (position) => this.project(position),
        this.snapshot,
        { width: this.width, height: this.height },
        {
          zoom: 14 + this.pixelsPerMeter / 0.34,
          clear: false,
          reducedMotion: this.reducedMotion,
          animationTimeMs: this.animationTimeMs,
          billboards
        }
      );
    });
    const dpr = this.uprightDpr || 1;
    this.uprightCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawImmersiveScene(this.uprightCtx, camera, billboards, this.snapshot, {
      reducedMotion: this.reducedMotion,
      animationTimeMs: this.animationTimeMs,
      parallaxX: localMeters(this.origin, this.center).x * this.pixelsPerMeter
    });
  }

  /**
   * Fond de carte mis en cache : redessiné seulement quand la vue, la taille,
   * les textures ou les tuiles changent, puis recopié à chaque image.
   */
  drawTerrain() {
    const key = [this.center?.lat, this.center?.lng, this.pixelsPerMeter, this.width, this.height, this.dpr, this.patterns?.size, this.terrainVersion].join("|");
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
      this.ctx = this.terrainCtx;
      try {
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.drawProceduralTerrain();
      } finally {
        this.ctx = target;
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

  pointerDown(event) {
    this.canvas.setPointerCapture(event.pointerId);
    this.dragging = true;
    this.dragMoved = false;
    this.pointerStart = { x: event.clientX, y: event.clientY };
    this.centerStart = { ...this.center };
  }

  pointerMove(event) {
    if (!this.dragging || !this.pointerStart || !this.centerStart) return;
    if (Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) > 4) this.dragMoved = true;
    // Déplacement mesuré au sol : exact aussi sur le plan incliné.
    const from = this.groundPoint(this.pointerStart.x, this.pointerStart.y);
    const to = this.groundPoint(event.clientX, event.clientY);
    if (!from || !to) return;
    const east = -(to.x - from.x) / this.pixelsPerMeter;
    const north = (to.y - from.y) / this.pixelsPerMeter;
    this.center = latLngFromLocalMeters(this.centerStart, east, north);
  }

  pointerUp(event) {
    if (!this.dragging) return;
    this.dragging = false;
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {}
    if (!this.dragMoved) {
      const position = this.screenToLatLng(event.clientX, event.clientY);
      if (position) this.onClick(position);
    }
  }

  wheel(event) {
    event.preventDefault();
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
