import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  ART_ASSET_PATHS,
  BESTIARY_ART,
  DECOR_ART,
  DIFFICULTY_ART,
  TUTORIAL_ART,
  ICON_ART,
  iconMarkup,
  PROP_ART,
  STRUCTURE_MAP_ART
} from "../src/art.js";
import { BASE_STRUCTURE_SLOTS } from "../src/renderer.js";
import {
  CRAFTING_RECIPES,
  MISSION_TYPES,
  POI_TYPES,
  RESEARCH_TECHS,
  DIFFICULTIES,
  RESOURCE_META,
  STRUCTURES,
  SURVIVOR_ROLES,
  TUTORIAL_STEPS,
  WEATHER_TYPES,
  ZOMBIE_TYPES
} from "../src/constants.js";
import { DECOR_KINDS } from "../src/decor.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("chaque système de jeu possède son illustration ou son icône", () => {
  assert.deepEqual(Object.keys(PROP_ART).sort(), Object.keys(POI_TYPES).sort());
  assert.deepEqual(Object.keys(ICON_ART.resources).sort(), Object.keys(RESOURCE_META).sort());
  assert.deepEqual(Object.keys(ICON_ART.structures).sort(), Object.keys(STRUCTURES).sort());
  assert.deepEqual(Object.keys(ICON_ART.research).sort(), Object.keys(RESEARCH_TECHS).sort());
  assert.deepEqual(Object.keys(ICON_ART.recipes).sort(), Object.keys(CRAFTING_RECIPES).sort());
  assert.deepEqual(Object.keys(ICON_ART.weather).sort(), Object.keys(WEATHER_TYPES).sort());
  assert.deepEqual(Object.keys(ICON_ART.missions).sort(), Object.keys(MISSION_TYPES).sort());
  assert.deepEqual(Object.keys(ICON_ART.roles).sort(), Object.keys(SURVIVOR_ROLES).sort());
  assert.deepEqual(Object.keys(DIFFICULTY_ART).sort(), Object.values(DIFFICULTIES).map((item) => item.id).sort());
  assert.equal(TUTORIAL_ART.length, TUTORIAL_STEPS.length);
  assert.deepEqual(Object.keys(BESTIARY_ART).sort(), Object.keys(ZOMBIE_TYPES).sort());
  assert.deepEqual(
    [...Object.keys(STRUCTURE_MAP_ART), "wall"].sort(),
    Object.keys(STRUCTURES).sort(),
    "chaque infrastructure (hors palissade, déjà dessinée) a son décor de carte"
  );
  assert.deepEqual(Object.keys(BASE_STRUCTURE_SLOTS).sort(), Object.keys(STRUCTURE_MAP_ART).sort());
  assert.deepEqual(Object.keys(ICON_ART.ui), ["sound-on", "sound-off", "pause", "play", "settings", "search", "locate"]);
  assert.deepEqual(Object.keys(ICON_ART.conditions), ["bleeding", "sprain", "fracture", "vehicle"]);
  assert.deepEqual(Object.keys(DECOR_ART).sort(), DECOR_KINDS.map((kind) => kind.id).sort());
  assert.deepEqual(Object.keys(ICON_ART.vitals), ["health", "stamina", "infection", "noise", "threat", "infected"]);
});

test("les fichiers du pack existent, sont des WebP légers et sont tous mis en cache hors ligne", async () => {
  assert.equal(new Set(ART_ASSET_PATHS).size, ART_ASSET_PATHS.length);
  const worker = await readFile(path.join(root, "service-worker.js"), "utf8");
  let total = 0;
  for (const assetPath of ART_ASSET_PATHS) {
    assert.match(assetPath, /^\.\/src\/assets\/(?:props|fx|textures|icons|visuals|sprites)\/[\w-]+\.webp$/);
    const buffer = await readFile(path.join(root, assetPath.slice(2)));
    assert.equal(buffer.subarray(0, 4).toString("ascii"), "RIFF", `${assetPath}: RIFF`);
    assert.equal(buffer.subarray(8, 12).toString("ascii"), "WEBP", `${assetPath}: WEBP`);
    const { size } = await stat(path.join(root, assetPath.slice(2)));
    assert.ok(size > 800, `${assetPath} paraît vide`);
    assert.ok(size < 160_000, `${assetPath} est trop lourd`);
    total += size;
    assert.ok(worker.includes(`"${assetPath}"`), `${assetPath} absent du shell PWA`);
  }
  // 2,9 Mo de pack 2D + ~1,1 Mo de figurines et de ciel + ~0,25 Mo de sol et d'arbres (vue immersive).
  assert.ok(total < 4_400_000, `poids total du pack ${total}`);
});

test("les icônes restent décoratives et gardent le glyphe historique en secours", () => {
  const markup = iconMarkup(ICON_ART.resources.food, "🥫");
  assert.match(markup, /^<img class="art-icon" src="\.\/src\/assets\/icons\/res-food\.webp" alt=""/);
  assert.equal(iconMarkup(undefined, "✚"), "✚");
});

test("les alertes majeures reçoivent une illustration, pas les messages courants", async () => {
  const { eventArtForNotice, ART_ASSET_PATHS: paths } = await import("../src/art.js");
  const { VISUAL_ASSET_PATHS } = await import("../src/visuals.js");
  const known = new Set([...paths, ...VISUAL_ASSET_PATHS]);
  for (const title of ["VAGUE 3", "SIÈGE FINAL", "NID ÉRADIQUÉ", "SURVIVANT SECOURU", "AUBE SÉCURISÉE", "ALPHA ÉLIMINÉ", "BALISE PRÊTE", "FOURGON LOCALISÉ", "RECHERCHE TERMINÉE", "NOUVELLES TRANSMISSIONS"]) {
    const art = eventArtForNotice(title);
    assert.ok(art && known.has(art), `${title} → ${art}`);
  }
  for (const title of ["Tir manqué", "Ressources insuffisantes", "Retour à la base", ""]) {
    assert.equal(eventArtForNotice(title), null);
  }
});
