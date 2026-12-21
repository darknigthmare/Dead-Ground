const SPRITE_ROOT = "./src/assets/sprites";

export const SPRITE_DIRECTIONS = Object.freeze(["n", "ne", "e", "se", "s", "sw", "w", "nw"]);

// Chaque atlas contient une seule direction (nord) : le moteur la fait pivoter
// en continu selon le cap lissé de l'acteur, sans saut de 45°.
export const SPRITE_ATLASES = Object.freeze({
  player: Object.freeze({
    id: "player",
    src: `${SPRITE_ROOT}/player-survivor.png`,
    cell: 96,
    directions: 1,
    displaySize: 48,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 6, loop: true }),
      walk: Object.freeze({ row: 1, frames: 12, fps: 12, loop: true }),
      sprint: Object.freeze({ row: 2, frames: 12, fps: 18, loop: true }),
      fire: Object.freeze({ row: 3, frames: 6, fps: 20, loop: false }),
      melee: Object.freeze({ row: 4, frames: 8, fps: 16, loop: false }),
      hurt: Object.freeze({ row: 5, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 6, frames: 12, fps: 12, loop: false })
    })
  }),
  walker: Object.freeze({
    id: "walker",
    src: `${SPRITE_ROOT}/infected-walker.png`,
    cell: 96,
    directions: 1,
    displaySize: 36,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 6, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 9, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 12, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 12, fps: 12, loop: false })
    })
  }),
  runner: Object.freeze({
    id: "runner",
    src: `${SPRITE_ROOT}/infected-runner.png`,
    cell: 96,
    directions: 1,
    displaySize: 34,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 8, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 18, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 16, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 12, fps: 12, loop: false })
    })
  }),
  brute: Object.freeze({
    id: "brute",
    src: `${SPRITE_ROOT}/infected-brute.png`,
    cell: 96,
    directions: 1,
    displaySize: 48,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 4, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 7, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 9, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 12, fps: 12, loop: false })
    })
  }),
  screamer: Object.freeze({
    id: "screamer",
    src: `${SPRITE_ROOT}/infected-screamer.png`,
    cell: 96,
    directions: 1,
    displaySize: 42,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 6, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 10, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 12, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 12, fps: 12, loop: false }),
      special: Object.freeze({ row: 5, frames: 10, fps: 14, loop: false })
    })
  }),
  spitter: Object.freeze({
    id: "spitter",
    src: `${SPRITE_ROOT}/infected-spitter.png`,
    cell: 96,
    directions: 1,
    displaySize: 42,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 6, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 8, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 12, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 12, fps: 12, loop: false }),
      special: Object.freeze({ row: 5, frames: 10, fps: 14, loop: false })
    })
  }),
  armored: Object.freeze({
    id: "armored",
    src: `${SPRITE_ROOT}/infected-armored.png`,
    cell: 96,
    directions: 1,
    displaySize: 52,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 4, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 6, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 9, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 12, fps: 12, loop: false })
    })
  }),
  alpha: Object.freeze({
    id: "alpha",
    src: `${SPRITE_ROOT}/infected-alpha.png`,
    cell: 96,
    directions: 1,
    displaySize: 66,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 5, loop: true }),
      move: Object.freeze({ row: 1, frames: 12, fps: 8, loop: true }),
      attack: Object.freeze({ row: 2, frames: 8, fps: 11, loop: false }),
      hurt: Object.freeze({ row: 3, frames: 5, fps: 14, loop: false }),
      death: Object.freeze({ row: 4, frames: 14, fps: 11, loop: false })
    })
  }),
  vehicle: Object.freeze({
    id: "vehicle",
    src: `${SPRITE_ROOT}/vehicle-expedition.png`,
    cell: 96,
    directions: 1,
    displaySize: 62,
    anchorY: 0.5,
    clips: Object.freeze({
      parked: Object.freeze({ row: 0, frames: 1, fps: 1, loop: false }),
      idle: Object.freeze({ row: 1, frames: 4, fps: 8, loop: true }),
      drive: Object.freeze({ row: 2, frames: 6, fps: 14, loop: true }),
      disabled: Object.freeze({ row: 3, frames: 1, fps: 1, loop: false })
    })
  }),
  // Survivants non joueurs : patrouilles décoratives dans l'enceinte.
  "npc-guard": Object.freeze({
    id: "npc-guard",
    src: `${SPRITE_ROOT}/npc-guard.png`,
    cell: 96,
    directions: 1,
    displaySize: 40,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 5, loop: true }),
      walk: Object.freeze({ row: 1, frames: 12, fps: 10, loop: true })
    })
  }),
  "npc-medic": Object.freeze({
    id: "npc-medic",
    src: `${SPRITE_ROOT}/npc-medic.png`,
    cell: 96,
    directions: 1,
    displaySize: 40,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 5, loop: true }),
      walk: Object.freeze({ row: 1, frames: 12, fps: 10, loop: true })
    })
  }),
  "npc-worker": Object.freeze({
    id: "npc-worker",
    src: `${SPRITE_ROOT}/npc-worker.png`,
    cell: 96,
    directions: 1,
    displaySize: 40,
    anchorY: 0.5,
    clips: Object.freeze({
      idle: Object.freeze({ row: 0, frames: 8, fps: 5, loop: true }),
      walk: Object.freeze({ row: 1, frames: 12, fps: 10, loop: true })
    })
  })
});

export const SPRITE_ASSET_PATHS = Object.freeze(
  Object.values(SPRITE_ATLASES).map((atlas) => atlas.src)
);

const imageRecords = new Map();

function startImageLoad(atlas) {
  const existing = imageRecords.get(atlas.id);
  if (existing) return existing.promise;
  if (typeof Image === "undefined") return Promise.resolve(null);

  const image = new Image();
  image.decoding = "async";
  const record = { image, ready: false, failed: false, promise: null };
  record.promise = new Promise((resolve) => {
    image.addEventListener("load", () => {
      record.ready = true;
      resolve(image);
    }, { once: true });
    image.addEventListener("error", () => {
      record.failed = true;
      resolve(null);
    }, { once: true });
  });
  imageRecords.set(atlas.id, record);
  image.src = atlas.src;
  return record.promise;
}

export function preloadSpriteAtlases() {
  return Promise.all(Object.values(SPRITE_ATLASES).map(startImageLoad));
}

export function spriteAtlasStatus() {
  const records = Object.values(SPRITE_ATLASES).map((atlas) => {
    const record = imageRecords.get(atlas.id);
    return {
      id: atlas.id,
      src: atlas.src,
      ready: record?.ready === true,
      failed: record?.failed === true
    };
  });
  return {
    total: records.length,
    ready: records.filter((item) => item.ready).length,
    failed: records.filter((item) => item.failed).length,
    records
  };
}

export function installSpriteAtlasForTests(id, image) {
  imageRecords.set(id, {
    image,
    ready: true,
    failed: false,
    promise: Promise.resolve(image)
  });
}

export function resetSpriteAtlasesForTests() {
  imageRecords.clear();
}

export function directionIndexForHeading(heading) {
  const fullTurn = Math.PI * 2;
  const normalized = ((Number(heading) || 0) % fullTurn + fullTurn) % fullTurn;
  return Math.round(normalized / (Math.PI / 4)) % 8;
}

export function stableAnimationOffset(id) {
  const text = String(id ?? "");
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export function spriteScaleForZoom(zoom) {
  const normalized = Number(zoom ?? 17);
  return Math.max(0.72, Math.min(1.6, 0.88 + (normalized - 17) * 0.22));
}

export function frameIndexForClip(clip, nowMs, options = {}) {
  if (!clip || clip.frames <= 1) return 0;
  if (options.reducedMotion) return clip.loop ? 0 : clip.frames - 1;
  if (Number.isFinite(options.progress)) {
    const progress = Math.max(0, Math.min(0.999999, options.progress));
    return Math.min(clip.frames - 1, Math.floor(progress * clip.frames));
  }
  if (!clip.loop) return clip.frames - 1;
  const offset = Number(options.offset) || 0;
  return Math.floor((nowMs / 1000 + offset) * clip.fps) % clip.frames;
}

let currentViewBearing = 0;

/**
 * Cap de la caméra (0 = nord en haut) pendant le dessin d'une couche : les
 * caps du monde sont convertis en caps à l'écran.
 * @param {number} bearing
 */
export function setViewBearing(bearing) {
  currentViewBearing = Number.isFinite(bearing) ? bearing : 0;
}

/** Cap du monde → cap à l'écran pour la caméra courante. */
export function viewHeading(heading) {
  return heading - currentViewBearing;
}

export function drawSpriteFrame(ctx, atlasId, clipId, worldHeading, nowMs, options = {}) {
  const heading = Number.isFinite(worldHeading) ? viewHeading(worldHeading) : worldHeading;
  const atlas = SPRITE_ATLASES[atlasId];
  const clip = atlas?.clips?.[clipId];
  const record = atlas ? imageRecords.get(atlas.id) : null;
  if (!atlas || !clip || !record?.ready || !record.image || typeof ctx.drawImage !== "function") return false;

  const direction = atlas.directions === 1 ? 0 : directionIndexForHeading(heading);
  const clipCount = Object.keys(atlas.clips).length;
  const row = direction * clipCount + clip.row;
  const frame = frameIndexForClip(clip, nowMs, options);
  const displaySize = options.displaySize ?? atlas.displaySize;
  const anchorY = options.anchorY ?? atlas.anchorY;

  ctx.save();
  if (Number.isFinite(options.alpha)) ctx.globalAlpha = (Number(ctx.globalAlpha) || 1) * options.alpha;
  if (options.tint) {
    ctx.shadowColor = options.tint;
    ctx.shadowBlur = options.shadowBlur ?? 8;
  }
  ctx.imageSmoothingEnabled = true;
  if (atlas.directions === 1 && Number.isFinite(heading)) ctx.rotate(heading);
  try {
    ctx.drawImage(
      record.image,
      frame * atlas.cell,
      row * atlas.cell,
      atlas.cell,
      atlas.cell,
      -displaySize / 2,
      -displaySize * anchorY,
      displaySize,
      displaySize
    );
  } catch {
    ctx.restore();
    return false;
  }
  ctx.restore();
  return true;
}

const headingRecords = new Map();

/**
 * Cap affiché lissé (chemin angulaire le plus court) pour que les acteurs
 * pivotent sans à-coups. Purement visuel : aucune donnée de jeu n'est modifiée.
 * @param {string} key
 * @param {number} target
 * @param {number} nowMs
 * @param {boolean} [reducedMotion]
 */
export function smoothedHeading(key, target, nowMs, reducedMotion = false) {
  const goal = Number.isFinite(target) ? target : 0;
  const record = headingRecords.get(key);
  if (!record || reducedMotion || !Number.isFinite(nowMs)) {
    headingRecords.set(key, { value: goal, time: nowMs });
    if (headingRecords.size > 400) headingRecords.delete(headingRecords.keys().next().value);
    return goal;
  }
  const dt = Math.max(0, Math.min(0.25, (nowMs - record.time) / 1000));
  const delta = Math.atan2(Math.sin(goal - record.value), Math.cos(goal - record.value));
  record.value += delta * (1 - Math.exp(-dt * 14));
  record.time = nowMs;
  return record.value;
}
