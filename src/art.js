// Pack graphique 2.3 : décors cartographiques, effets, icônes, textures et
// illustrations générés avec gpt-image-2 puis normalisés par
// scripts/build_art_pack.py. Toutes les images sont décoratives : le texte
// HTML et le fallback vectoriel restent la source d'information.

const ROOT = "./src/assets";

const names = (prefix, folder, ids) =>
  Object.freeze(Object.fromEntries(ids.map((id) => [id, `${ROOT}/${folder}/${prefix}${id}.webp`])));

export const PROP_ART = names("poi-", "props", [
  "house", "market", "pharmacy", "police", "warehouse", "fuel", "clinic", "hardware", "school", "bunker"
]);

export const MAP_ART = Object.freeze({
  base: `${ROOT}/props/base.webp`,
  outpost: `${ROOT}/props/outpost.webp`,
  nest: `${ROOT}/props/nest.webp`,
  beacon: `${ROOT}/props/beacon.webp`,
  trap: `${ROOT}/props/trap.webp`,
  signal: `${ROOT}/props/signal-crate.webp`
});

export const FX_ART = names("fx-", "fx", ["muzzle", "smoke", "acid", "spark", "stain", "blast", "lightning", "dust", "glow", "crow-up", "crow-down", "footprints", "tyre"]);

export const TEXTURE_ART = names("tex-", "textures", ["ground", "asphalt", "roof", "tiles", "rubble", "fog", "rain", "grass", "paving", "water"]);

export const ICON_ART = Object.freeze({
  resources: names("res-", "icons", ["food", "water", "wood", "metal", "ammo", "medicine", "fuel", "parts", "intel"]),
  structures: names("st-", "icons", ["wall", "watchtower", "workshop", "infirmary", "garden", "generator", "radio"]),
  research: names("rs-", "icons", [
    "ballistics", "triage", "mechanics", "radioNetwork", "fortification", "virology", "logistics", "evacuationProtocol"
  ]),
  recipes: names("cr-", "icons", ["ammoCrate", "fieldKit", "repairKit", "trap", "antidote"]),
  weather: names("wx-", "icons", ["clear", "rain", "fog", "storm", "heat"]),
  missions: names("ms-", "icons", ["rescue", "supply", "nest", "intel", "vehicle"]),
  actions: names("act-", "icons", ["fire", "melee", "heal", "antidote", "sprint", "auto", "return"]),
  roles: names("role-", "icons", ["idle", "guard", "medic", "engineer", "scout", "farmer"]),
  vitals: names("vit-", "icons", ["health", "stamina", "infection", "noise", "threat", "infected"]),
  conditions: names("cond-", "icons", ["bleeding", "sprain", "fracture", "vehicle"]),
  ui: names("ui-", "icons", ["sound-on", "sound-off", "pause", "play", "settings", "search", "locate"])
});

// Illustrations des alertes majeures, choisies d'après le titre de la notification.
export const EVENT_ART = names("evt-", "visuals", ["wave", "nest", "rescue", "dawn"]);

const EVENT_RULES = [
  [/^(VAGUE|SIÈGE FINAL)/, EVENT_ART.wave],
  [/^(NID ÉRADIQUÉ|SECTEUR ASSAINI|NETTOYAGE DU NID)/, EVENT_ART.nest],
  [/^SURVIVANT SECOURU/, EVENT_ART.rescue],
  [/^(AUBE SÉCURISÉE|Récolte matinale)/, EVENT_ART.dawn],
  [/^ALPHA ÉLIMINÉ/, `${ROOT}/visuals/bestiary-alpha.webp`],
  [/^(BALISE PRÊTE|MODULE DE SIGNAL|ÉVACUATION RÉUSSIE)/, `${ROOT}/visuals/tutorial-4.webp`],
  [/^(AVANT-POSTE ACTIF|RÉSEAU D’AVANT-POSTES)/, `${ROOT}/visuals/panel-outposts.webp`],
  [/^(FOURGON LOCALISÉ|FOURGON OPÉRATIONNEL|VÉHICULE RÉCUPÉRÉ)/, `${ROOT}/visuals/vehicle-expedition-top.webp`],
  [/^(RECHERCHE TERMINÉE|ARCHIVES RÉCUPÉRÉES)/, `${ROOT}/visuals/panel-research.webp`],
  [/^NOUVELLES TRANSMISSIONS/, `${ROOT}/visuals/missions-radio-desk.webp`]
];

/**
 * Illustration d'une notification majeure, ou null pour les messages courants.
 * @param {string} title
 */
export function eventArtForNotice(title) {
  const text = String(title ?? "");
  return EVENT_RULES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

// Infrastructures construites, dessinées autour de la base sur la carte.
export const STRUCTURE_MAP_ART = names("map-", "props", ["watchtower", "workshop", "infirmary", "garden", "generator", "radio"]);

export const DECOR_ART = names("decor-", "props", ["car-wreck", "burnt-car", "barricade", "debris", "tent", "dead-tree"]);

export const BESTIARY_ART = names("bestiary-", "visuals", [
  "walker", "runner", "brute", "screamer", "spitter", "armored", "alpha"
]);

export const PANEL_ART = names("panel-", "visuals", [
  "research", "workshop", "community", "base", "outposts", "threat"
]);

export const LOADING_ART = `${ROOT}/visuals/loading-briefing.webp`;

export const DIFFICULTY_ART = names("difficulty-", "visuals", ["easy", "normal", "hard"]);

export const TUTORIAL_ART = Object.freeze([1, 2, 3, 4].map((step) => `${ROOT}/visuals/tutorial-${step}.webp`));

// Vue immersive : figurines debout (inactif 4 images, marche 8 images) et ciel.
export const UPRIGHT_ART = names("up-", "sprites", ["player-back", "player-front", "walker", "runner", "brute", "screamer", "spitter", "armored", "alpha", "guard", "medic", "worker"]);
export const UPRIGHT_CELL = Object.freeze({ width: 128, height: 256 });
export const UPRIGHT_CLIPS = Object.freeze({
  idle: Object.freeze({ row: 0, frames: 4, fps: 4 }),
  walk: Object.freeze({ row: 1, frames: 8, fps: 10 })
});
export const SKY_ART = names("sky-", "visuals", ["clouds", "skyline"]);
// Arbres debout de la vue immersive (sol réel OSM), 512 px de haut, pied en bas au centre.
export const TREE_ART = names("up-tree-", "sprites", ["plane", "pine", "bare"]);

export const ART_ASSET_PATHS = Object.freeze([
  ...Object.values(PROP_ART),
  ...Object.values(MAP_ART),
  ...Object.values(FX_ART),
  ...Object.values(TEXTURE_ART),
  ...Object.values(ICON_ART).flatMap((group) => Object.values(group)),
  ...Object.values(PANEL_ART),
  LOADING_ART,
  ...Object.values(DIFFICULTY_ART),
  ...TUTORIAL_ART,
  ...Object.values(BESTIARY_ART),
  ...Object.values(DECOR_ART),
  ...Object.values(STRUCTURE_MAP_ART),
  ...Object.values(EVENT_ART),
  ...Object.values(UPRIGHT_ART),
  ...Object.values(SKY_ART),
  ...Object.values(TREE_ART)
]);

/**
 * Balise <img> d'icône décorative, ou le glyphe historique si l'icône manque.
 * @param {string | undefined} src
 * @param {string} glyph
 */
export function iconMarkup(src, glyph) {
  if (!src) return glyph;
  return `<img class="art-icon" src="${src}" alt="" width="96" height="96" loading="lazy" decoding="async" />`;
}

const images = new Map();

/**
 * Image prête à dessiner sur un canvas, ou null tant qu'elle n'est pas décodée
 * (le rendu vectoriel prend alors le relais).
 * @param {string | undefined} src
 */
export function artImage(src) {
  if (!src || typeof Image === "undefined") return null;
  let record = images.get(src);
  if (!record) {
    const image = new Image();
    image.decoding = "async";
    record = { image, ready: false };
    image.addEventListener("load", () => { record.ready = true; }, { once: true });
    image.src = src;
    images.set(src, record);
  }
  return record.ready ? record.image : null;
}

export function preloadMapArt() {
  for (const src of [...Object.values(PROP_ART), ...Object.values(MAP_ART), ...Object.values(FX_ART), ...Object.values(TEXTURE_ART), ...Object.values(DECOR_ART), ...Object.values(STRUCTURE_MAP_ART), ...Object.values(UPRIGHT_ART), ...Object.values(SKY_ART), ...Object.values(TREE_ART)]) {
    artImage(src);
  }
}
