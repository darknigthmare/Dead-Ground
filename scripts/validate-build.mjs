import { access, readFile, readdir } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const workerPlaceholder = "__DEAD_GROUND_BUILD_VERSION__";

function normalizeBuildVersion(value) {
  return String(value)
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .slice(0, 64) || "dev";
}

async function listFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.posix.join(prefix, entry.name);
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(absolute, relative));
    else files.push(relative);
  }
  return files;
}

const required = [
  "index.html",
  "legal.css",
  "privacy.html",
  "styles.css",
  "terms.html",
  "config.local.js",
  "manifest.webmanifest",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
  "apple-touch-icon.png",
  "og-cover.jpg",
  "service-worker.js",
  "src/main.js",
  "src/constants.js",
  "src/arsenal.js",
  "src/geo.js",
  "src/rng.js",
  "src/world.js",
  "src/real-places.js",
  "src/engine.js",
  "src/storage.js",
  "src/migrations.js",
  "src/audio.js",
  "src/renderer.js",
  "src/ui.js",
  "src/visuals.js",
  "src/sprites.js",
  "src/art.js",
  "src/assets/visuals/menu-sector-fall.webp",
  "src/assets/visuals/missions-radio-desk.webp",
  "src/assets/visuals/survivor-01.webp",
  "src/assets/visuals/survivor-02.webp",
  "src/assets/visuals/survivor-03.webp",
  "src/assets/visuals/survivor-04.webp",
  "src/assets/visuals/survivor-05.webp",
  "src/assets/visuals/survivor-06.webp",
  "src/assets/visuals/vehicle-expedition-top.webp",
  "src/assets/visuals/ending-zone-fallen.webp",
  "src/assets/visuals/ending-convoy-evacuation.webp",
  "src/assets/sprites/atlas-manifest.json",
  "src/assets/sprites/player-survivor.png",
  "src/assets/sprites/infected-walker.png",
  "src/assets/sprites/infected-runner.png",
  "src/assets/sprites/infected-brute.png",
  "src/assets/sprites/infected-screamer.png",
  "src/assets/sprites/infected-spitter.png",
  "src/assets/sprites/infected-armored.png",
  "src/assets/sprites/infected-alpha.png",
  "src/assets/sprites/vehicle-expedition.png",
  "src/assets/sprites/npc-guard.png",
  "src/assets/sprites/npc-medic.png",
  "src/assets/sprites/npc-worker.png",
  "src/assets/sprites/up-player-back.webp",
  "src/assets/sprites/up-player-front.webp",
  "src/assets/sprites/up-walker.webp",
  "src/assets/sprites/up-runner.webp",
  "src/assets/sprites/up-brute.webp",
  "src/assets/sprites/up-screamer.webp",
  "src/assets/sprites/up-spitter.webp",
  "src/assets/sprites/up-armored.webp",
  "src/assets/sprites/up-alpha.webp",
  "src/assets/sprites/up-guard.webp",
  "src/assets/sprites/up-medic.webp",
  "src/assets/sprites/up-worker.webp",
  "src/assets/visuals/sky-clouds.webp",
  "src/assets/visuals/sky-skyline.webp",
  "src/assets/sprites/up-tree-plane.webp",
  "src/assets/sprites/up-tree-pine.webp",
  "src/assets/sprites/up-tree-bare.webp",
  "src/assets/textures/tex-grass.webp",
  "src/assets/textures/tex-paving.webp",
  "src/assets/textures/tex-water.webp",
  "src/assets/visuals/survivor-07.webp",
  "src/assets/visuals/survivor-08.webp",
  "src/assets/visuals/survivor-09.webp",
  "src/assets/visuals/survivor-10.webp",
  "src/assets/visuals/survivor-11.webp",
  "src/assets/visuals/survivor-12.webp",
  "src/assets/textures/tex-fog.webp",
  "src/assets/icons/act-fire.webp",
  "src/assets/icons/act-melee.webp",
  "src/assets/icons/act-heal.webp",
  "src/assets/icons/act-antidote.webp",
  "src/assets/icons/act-sprint.webp",
  "src/assets/icons/act-auto.webp",
  "src/assets/icons/act-return.webp",
  "src/assets/icons/role-idle.webp",
  "src/assets/icons/role-guard.webp",
  "src/assets/icons/role-medic.webp",
  "src/assets/icons/role-engineer.webp",
  "src/assets/icons/role-scout.webp",
  "src/assets/icons/role-farmer.webp",
  "src/assets/visuals/difficulty-easy.webp",
  "src/assets/visuals/difficulty-normal.webp",
  "src/assets/visuals/difficulty-hard.webp",
  "src/assets/visuals/tutorial-1.webp",
  "src/assets/visuals/tutorial-2.webp",
  "src/assets/visuals/tutorial-3.webp",
  "src/assets/visuals/tutorial-4.webp",
  "src/assets/icons/vit-health.webp",
  "src/assets/icons/vit-stamina.webp",
  "src/assets/icons/vit-infection.webp",
  "src/assets/icons/vit-noise.webp",
  "src/assets/icons/vit-threat.webp",
  "src/assets/icons/vit-infected.webp",
  "src/assets/visuals/bestiary-walker.webp",
  "src/assets/visuals/bestiary-runner.webp",
  "src/assets/visuals/bestiary-brute.webp",
  "src/assets/visuals/bestiary-screamer.webp",
  "src/assets/visuals/bestiary-spitter.webp",
  "src/assets/visuals/bestiary-armored.webp",
  "src/assets/visuals/bestiary-alpha.webp",
  "src/assets/icons/cond-bleeding.webp",
  "src/assets/icons/cond-sprain.webp",
  "src/assets/icons/cond-fracture.webp",
  "src/assets/icons/cond-vehicle.webp",
  "src/assets/props/decor-car-wreck.webp",
  "src/assets/props/decor-burnt-car.webp",
  "src/assets/props/decor-barricade.webp",
  "src/assets/props/decor-debris.webp",
  "src/assets/props/decor-tent.webp",
  "src/assets/props/decor-dead-tree.webp",
  "src/assets/icons/ui-sound-on.webp",
  "src/assets/icons/ui-sound-off.webp",
  "src/assets/icons/ui-pause.webp",
  "src/assets/icons/ui-play.webp",
  "src/assets/icons/ui-settings.webp",
  "src/assets/icons/ui-search.webp",
  "src/assets/icons/ui-locate.webp",
  "src/assets/fx/fx-lightning.webp",
  "src/assets/fx/fx-dust.webp",
  "src/assets/fx/fx-glow.webp",
  "src/assets/fx/fx-crow-up.webp",
  "src/assets/fx/fx-crow-down.webp",
  "src/assets/fx/fx-footprints.webp",
  "src/assets/fx/fx-tyre.webp",
  "src/assets/textures/tex-rain.webp",
  "src/assets/props/map-watchtower.webp",
  "src/assets/props/map-workshop.webp",
  "src/assets/props/map-infirmary.webp",
  "src/assets/props/map-garden.webp",
  "src/assets/props/map-generator.webp",
  "src/assets/props/map-radio.webp",
  "src/assets/visuals/evt-wave.webp",
  "src/assets/visuals/evt-nest.webp",
  "src/assets/visuals/evt-rescue.webp",
  "src/assets/visuals/evt-dawn.webp",
  "src/assets/props/poi-house.webp",
  "src/assets/props/poi-market.webp",
  "src/assets/props/poi-pharmacy.webp",
  "src/assets/props/poi-police.webp",
  "src/assets/props/poi-warehouse.webp",
  "src/assets/props/poi-fuel.webp",
  "src/assets/props/poi-clinic.webp",
  "src/assets/props/poi-hardware.webp",
  "src/assets/props/poi-school.webp",
  "src/assets/props/poi-bunker.webp",
  "src/assets/props/base.webp",
  "src/assets/props/outpost.webp",
  "src/assets/props/nest.webp",
  "src/assets/props/beacon.webp",
  "src/assets/props/trap.webp",
  "src/assets/props/signal-crate.webp",
  "src/assets/fx/fx-muzzle.webp",
  "src/assets/fx/fx-smoke.webp",
  "src/assets/fx/fx-acid.webp",
  "src/assets/fx/fx-spark.webp",
  "src/assets/fx/fx-stain.webp",
  "src/assets/fx/fx-blast.webp",
  "src/assets/textures/tex-ground.webp",
  "src/assets/textures/tex-asphalt.webp",
  "src/assets/textures/tex-roof.webp",
  "src/assets/textures/tex-tiles.webp",
  "src/assets/textures/tex-rubble.webp",
  "src/assets/icons/res-food.webp",
  "src/assets/icons/res-water.webp",
  "src/assets/icons/res-wood.webp",
  "src/assets/icons/res-metal.webp",
  "src/assets/icons/res-ammo.webp",
  "src/assets/icons/res-medicine.webp",
  "src/assets/icons/res-fuel.webp",
  "src/assets/icons/res-parts.webp",
  "src/assets/icons/res-intel.webp",
  "src/assets/icons/st-wall.webp",
  "src/assets/icons/st-watchtower.webp",
  "src/assets/icons/st-workshop.webp",
  "src/assets/icons/st-infirmary.webp",
  "src/assets/icons/st-garden.webp",
  "src/assets/icons/st-generator.webp",
  "src/assets/icons/st-radio.webp",
  "src/assets/icons/rs-ballistics.webp",
  "src/assets/icons/rs-triage.webp",
  "src/assets/icons/rs-mechanics.webp",
  "src/assets/icons/rs-radioNetwork.webp",
  "src/assets/icons/rs-fortification.webp",
  "src/assets/icons/rs-virology.webp",
  "src/assets/icons/rs-logistics.webp",
  "src/assets/icons/rs-evacuationProtocol.webp",
  "src/assets/icons/cr-ammoCrate.webp",
  "src/assets/icons/cr-fieldKit.webp",
  "src/assets/icons/cr-repairKit.webp",
  "src/assets/icons/cr-trap.webp",
  "src/assets/icons/cr-antidote.webp",
  "src/assets/icons/wx-clear.webp",
  "src/assets/icons/wx-rain.webp",
  "src/assets/icons/wx-fog.webp",
  "src/assets/icons/wx-storm.webp",
  "src/assets/icons/wx-heat.webp",
  "src/assets/icons/ms-rescue.webp",
  "src/assets/icons/ms-supply.webp",
  "src/assets/icons/ms-nest.webp",
  "src/assets/icons/ms-intel.webp",
  "src/assets/icons/ms-vehicle.webp",
  "src/assets/visuals/panel-research.webp",
  "src/assets/visuals/panel-workshop.webp",
  "src/assets/visuals/panel-community.webp",
  "src/assets/visuals/panel-base.webp",
  "src/assets/visuals/panel-outposts.webp",
  "src/assets/visuals/panel-threat.webp",
  "src/assets/visuals/loading-briefing.webp",
  "src/maps/google-map.js",
  "src/maps/fallback-map.js",
  "src/maps/osm-map.js",
  "src/osm.js",
  "src/decor.js",
  "src/perspective.js",
  "src/immersive.js",
  "src/immersive-gl.js",
  "src/elevation.js",
  "src/buildings.js",
  "src/ground.js",
  "src/base3d.js",
  "src/atmosphere.js",
  "src/streaming.js"
];

for (const relativePath of required) {
  await access(path.join(dist, relativePath), fsConstants.R_OK);
}

const moduleFiles = required.filter((item) => item.endsWith(".js") && item.startsWith("src/"));
const importPattern = /(?:from\s*|import\s*)["'](\.{1,2}\/[^"']+)["']/g;
for (const relativePath of moduleFiles) {
  const absolutePath = path.join(dist, relativePath);
  const source = await readFile(absolutePath, "utf8");
  for (const match of source.matchAll(importPattern)) {
    const target = path.resolve(path.dirname(absolutePath), match[1]);
    await access(target, fsConstants.R_OK);
  }
}

const distFiles = await listFiles(dist);
const temporaryFiles = distFiles.filter((file) => /\.(?:tmp|bak|orig|d\.ts)$|~$/i.test(file));
if (temporaryFiles.length > 0) {
  throw new Error(`Fichiers temporaires présents dans dist : ${temporaryFiles.join(", ")}`);
}

const worker = await readFile(path.join(dist, "service-worker.js"), "utf8");
const packageData = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const expectedBuildVersion = normalizeBuildVersion(
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  packageData.version ||
  "dev"
);
const injectedBuildVersion = worker.match(/^const BUILD_VERSION = "([^"]+)";$/m)?.[1];
if (worker.includes(workerPlaceholder) || injectedBuildVersion !== expectedBuildVersion) {
  throw new Error(`Version PWA incorrecte : attendu ${expectedBuildVersion}, reçu ${injectedBuildVersion ?? "aucune"}.`);
}
for (const strategyMarker of [
  'event.request.mode === "navigate"',
  'requestUrl.pathname.endsWith("/config.local.js")',
  "event.waitUntil(revalidation"
]) {
  if (!worker.includes(strategyMarker)) {
    throw new Error(`Stratégie PWA absente du build : ${strategyMarker}`);
  }
}
const shellExpected = required.filter((item) => item !== "service-worker.js");
for (const relativePath of shellExpected) {
  const shellPath = `./${relativePath}`;
  if (!worker.includes(`"${shellPath}"`)) {
    throw new Error(`Le service worker ne référence pas ${shellPath}.`);
  }
}

const html = await readFile(path.join(dist, "index.html"), "utf8");
for (const reference of [
  "./styles.css",
  "./config.local.js",
  "./src/main.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icon-192.png",
  "./apple-touch-icon.png",
  "./og-cover.jpg"
]) {
  if (!html.includes(reference)) throw new Error(`Référence HTML absente : ${reference}`);
}

const runtimeConfig = await readFile(path.join(dist, "config.local.js"), "utf8");
if (!runtimeConfig.includes("window.DEAD_GROUND_CONFIG")) {
  throw new Error("Configuration navigateur générée invalide.");
}

const manifest = JSON.parse(await readFile(path.join(dist, "manifest.webmanifest"), "utf8"));
for (const icon of ["./icon-192.png", "./icon-512.png", "./icon.svg"]) {
  if (!manifest.icons?.some((entry) => entry.src === icon)) {
    throw new Error(`Icône PWA absente du manifeste : ${icon}`);
  }
}

console.log(`Validation statique réussie : ${required.length} fichiers, imports ES et shell PWA ${injectedBuildVersion} cohérents.`);
