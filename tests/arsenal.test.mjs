import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MELEE_WEAPON_ID,
  DEFAULT_SKIN_ID,
  DEFAULT_WEAPON_ID,
  MELEE_WEAPONS,
  PLAYER_FIRE_RANGE_METERS,
  SKINS,
  WEAPONS
} from "../src/constants.js";
import { activeSkin, activeWeapon, isUnlocked, nextWeaponId, weaponRange } from "../src/arsenal.js";
import { GameEngine } from "../src/engine.js";
import { destinationPoint } from "../src/geo.js";
import { figureFrame } from "../src/immersive.js";
import { migrateState, validateMigratedState } from "../src/migrations.js";
import { createInitialState } from "../src/world.js";

const START = { lat: 43.2965, lng: 5.3698 };

function createEngine() {
  const state = createInitialState({ start: START, difficultyId: "normal", seed: 4242 });
  state.tutorialVisible = false;
  state.zombies = [];
  const engine = new GameEngine(state);
  engine.random = () => 0; // tirs toujours au but, sans critique aléatoire
  return { state, engine };
}

function zombieAt(bearing, distance, id) {
  return {
    id,
    type: "walker",
    pos: destinationPoint(START, bearing, distance),
    health: 500,
    maxHealth: 500,
    attackCooldown: 5,
    screamCooldown: 9,
    target: null,
    heading: 0,
    wave: false,
    defenderPoiId: null,
    stagger: 0,
    dead: false
  };
}

test("catalogues d'arsenal cohérents et gelés", () => {
  for (const [catalog, fallback, fields] of [
    [WEAPONS, DEFAULT_WEAPON_ID, ["damage", "rangeFactor", "ammo", "cooldown", "autoCooldown", "noise", "targets", "sound"]],
    [MELEE_WEAPONS, DEFAULT_MELEE_WEAPON_ID, ["damage", "stamina", "cooldown", "noise"]],
    [SKINS, DEFAULT_SKIN_ID, ["tint", "emissive", "filter"]]
  ]) {
    assert.ok(Object.isFrozen(catalog));
    assert.equal(catalog[fallback].unlock, null, "l'élément par défaut est toujours disponible");
    for (const [id, entry] of Object.entries(catalog)) {
      assert.match(id, /^[a-z]+$/);
      assert.ok(entry.label && entry.description && entry.requirement, id);
      for (const field of fields) assert.ok(field in entry, `${id}.${field}`);
    }
  }
  assert.ok(Object.keys(WEAPONS).length >= 5);
  assert.ok(Object.keys(MELEE_WEAPONS).length >= 2);
  assert.ok(Object.keys(SKINS).length >= 8);
  for (const skin of Object.values(SKINS)) {
    assert.equal(skin.tint.length, 4);
    assert.equal(skin.emissive.length, 3);
    assert.ok(skin.tint[3] >= 0 && skin.tint[3] <= 1);
  }
  assert.ok(SKINS.neon.emissive.some((value) => value > 0));
  assert.ok(SKINS.gold.emissive.some((value) => value > 0));
  assert.equal(weaponRange(WEAPONS.pistol), PLAYER_FIRE_RANGE_METERS);
  assert.ok(weaponRange(WEAPONS.rifle) > weaponRange(WEAPONS.pistol) * 1.4);
  assert.ok(weaponRange(WEAPONS.shotgun) < weaponRange(WEAPONS.pistol) * 0.7);
});

test("déblocages dérivés de l'état (atelier, recherche, exploits, jour, campagne)", () => {
  const { state } = createEngine();
  assert.equal(isUnlocked("weapon", "pistol", state), true);
  assert.equal(isUnlocked("weapon", "shotgun", state), false);
  state.base.structures.workshop = 2;
  assert.equal(isUnlocked("weapon", "shotgun", state), true);
  assert.equal(isUnlocked("weapon", "smg", state), true);
  assert.equal(isUnlocked("weapon", "rifle", state), false);
  state.research.unlocked.push("ballistics");
  assert.equal(isUnlocked("weapon", "rifle", state), true);
  assert.equal(isUnlocked("melee", "machete", state), false);
  state.kills = 15;
  assert.equal(isUnlocked("melee", "machete", state), true);
  assert.equal(isUnlocked("skin", "frost", state), false);
  state.totalMinutes = 4 * 1440 + 10;
  assert.equal(isUnlocked("skin", "frost", state), true);
  assert.equal(isUnlocked("skin", "gold", state), false);
  state.campaign.evacuationCalled = true;
  assert.equal(isUnlocked("skin", "gold", state), true);
  assert.equal(isUnlocked("skin", "inconnu", state), false);
  assert.equal(isUnlocked("skin", "toString", state), false);
});

test("équiper une arme verrouillée est refusé, une arme débloquée est acceptée", () => {
  const { state, engine } = createEngine();
  assert.equal(engine.equip("weapon", "rifle"), false);
  assert.equal(state.player.weapon, "pistol");
  assert.equal(engine.equip("skin", "gold"), false);
  assert.equal(engine.equip("weapon", "bazooka"), false);
  state.base.structures.workshop = 1;
  assert.equal(engine.equip("weapon", "smg"), true);
  assert.equal(state.player.weapon, "smg");
  assert.equal(activeWeapon(state).id, "smg");
  // Arme active devenue verrouillée (état incohérent) : retour au pistolet.
  state.base.structures.workshop = 0;
  assert.equal(activeWeapon(state).id, "pistol");
});

test("la touche X fait défiler les armes débloquées", () => {
  const { state, engine } = createEngine();
  state.base.structures.workshop = 2;
  assert.equal(nextWeaponId(state), "smg");
  assert.equal(engine.cycleWeapon(), true);
  assert.equal(state.player.weapon, "smg");
  engine.cycleWeapon();
  assert.equal(state.player.weapon, "shotgun");
  engine.cycleWeapon();
  assert.equal(state.player.weapon, "pistol");
});

test("le fusil à pompe touche jusqu'à 3 infectés dans le cône et consomme 2 munitions", () => {
  const { state, engine } = createEngine();
  state.base.structures.workshop = 2;
  engine.equip("weapon", "shotgun");
  state.resources.ammo = 10;
  state.zombies = [
    zombieAt(0, 12, "z-a"),
    zombieAt(0.12, 18, "z-b"),
    zombieAt(-0.1, 22, "z-c"),
    zombieAt(0.05, 26, "z-d"),
    zombieAt(Math.PI / 2, 14, "z-side")
  ];
  assert.equal(engine.fire(), true);
  assert.equal(state.resources.ammo, 8);
  const hit = state.zombies.filter((zombie) => zombie.health < 500).map((zombie) => zombie.id);
  assert.deepEqual(hit.sort(), ["z-a", "z-b", "z-c"]);
  assert.ok(state.player.fireCooldown > WEAPONS.pistol.cooldown);
  // Hors de portée courte : pas de tir.
  state.zombies = [zombieAt(0, weaponRange(WEAPONS.shotgun) + 6, "z-far")];
  state.player.fireCooldown = 0;
  assert.equal(engine.fire(), false);
  // Une seule munition : tir refusé.
  state.zombies = [zombieAt(0, 10, "z-near")];
  state.resources.ammo = 1;
  assert.equal(engine.fire(), false);
  assert.equal(state.resources.ammo, 1);
});

test("l'arbalète est presque silencieuse et peut récupérer son carreau", () => {
  const { state, engine } = createEngine();
  state.zombies = [zombieAt(0, 30, "z-1")];
  state.noise = 0;
  state.resources.ammo = 5;
  assert.equal(engine.fire(), true);
  const pistolNoise = state.noise;

  const second = createEngine();
  second.state.nestsCleared = 1;
  assert.equal(second.engine.equip("weapon", "crossbow"), true);
  second.state.zombies = [zombieAt(0, 30, "z-2")];
  second.state.noise = 0;
  second.state.resources.ammo = 5;
  assert.equal(second.engine.fire(), true);
  assert.ok(second.state.noise < pistolNoise * 0.25, `${second.state.noise} vs ${pistolNoise}`);
  assert.equal(second.state.resources.ammo, 5, "random() = 0 : carreau récupéré");
  second.engine.random = () => 0.99;
  second.state.player.fireCooldown = 0;
  second.state.zombies = [zombieAt(0, 30, "z-3")];
  second.engine.fire();
  assert.equal(second.state.resources.ammo, 4, "carreau perdu");
});

test("la carabine tire plus loin que le pistolet et frappe plus fort", () => {
  const { state, engine } = createEngine();
  const distance = PLAYER_FIRE_RANGE_METERS + 30;
  state.zombies = [zombieAt(0, distance, "z-far")];
  assert.equal(engine.fire(), false, "hors de portée du pistolet");
  state.research.unlocked.push("ballistics");
  assert.equal(engine.equip("weapon", "rifle"), true);
  assert.equal(engine.fire(), true);
  assert.ok(state.zombies[0].health < 500 - WEAPONS.pistol.damage * 1.5);
});

test("le tir automatique du joueur utilise l'arme active", () => {
  const { state, engine } = createEngine();
  state.research.unlocked.push("ballistics");
  engine.equip("weapon", "rifle");
  state.autoFire = true;
  state.zombies = [zombieAt(0, PLAYER_FIRE_RANGE_METERS + 25, "z-auto")];
  state.zombies[0].health = 5000;
  engine.step(0.05);
  assert.ok(state.zombies[0].health < 5000);
  assert.equal(state.player.fireCooldown > 1, true, "cadence automatique de la carabine");
});

test("la machette frappe plus fort et coûte plus d'endurance", () => {
  const { state, engine } = createEngine();
  state.kills = 20;
  assert.equal(engine.equip("melee", "machete"), true);
  state.zombies = [zombieAt(0, 2, "z-m")];
  state.player.stamina = 100;
  assert.equal(engine.melee(), true);
  assert.equal(state.player.stamina, 100 - MELEE_WEAPONS.machete.stamina);
  assert.ok(500 - state.zombies[0].health >= MELEE_WEAPONS.machete.damage);
});

test("migration : anciennes sauvegardes sans arsenal et identifiants invalides", () => {
  const legacy = createInitialState({ start: START, difficultyId: "normal", seed: 99 });
  delete legacy.player.weapon;
  delete legacy.player.meleeWeapon;
  delete legacy.player.skin;
  const migrated = migrateState(JSON.parse(JSON.stringify(legacy)));
  assert.ok(migrated);
  assert.equal(migrated.player.weapon, DEFAULT_WEAPON_ID);
  assert.equal(migrated.player.meleeWeapon, DEFAULT_MELEE_WEAPON_ID);
  assert.equal(migrated.player.skin, DEFAULT_SKIN_ID);
  assert.equal(validateMigratedState(migrated), true);

  const hostile = JSON.parse(JSON.stringify(legacy));
  hostile.player.weapon = "x".repeat(5000);
  hostile.player.meleeWeapon = { evil: true };
  hostile.player.skin = "__proto__";
  const cleaned = migrateState(hostile);
  assert.equal(cleaned.player.weapon, DEFAULT_WEAPON_ID);
  assert.equal(cleaned.player.meleeWeapon, DEFAULT_MELEE_WEAPON_ID);
  assert.equal(cleaned.player.skin, DEFAULT_SKIN_ID);

  const kept = JSON.parse(JSON.stringify(legacy));
  kept.player.weapon = "shotgun";
  kept.player.skin = "neon";
  const restored = migrateState(kept);
  assert.equal(restored.player.weapon, "shotgun");
  assert.equal(restored.player.skin, "neon");
  restored.player.skin = "inconnu";
  assert.equal(validateMigratedState(restored), false);
});

test("figureFrame applique la teinte et la lueur du skin au seul joueur", () => {
  const { state } = createEngine();
  const player = { id: "player", figure: "player", player: true, heading: 0, front: false };
  const walker = { id: "z-1", figure: "walker", heading: 0, front: true };
  assert.deepEqual(figureFrame(player, state).emissive, [0, 0, 0]);
  assert.deepEqual(figureFrame(walker, state).emissive, [0, 0, 0]);
  assert.deepEqual(figureFrame(player, state).tint, [0, 0, 0, 0]);

  state.nestsCleared = 2;
  state.player.skin = "neon";
  assert.equal(activeSkin(state).id, "neon");
  const frame = figureFrame(player, state);
  assert.deepEqual(frame.tint, [...SKINS.neon.tint]);
  assert.deepEqual(frame.emissive, [...SKINS.neon.emissive]);
  assert.deepEqual(figureFrame(walker, state).emissive, [0, 0, 0]);
  // La teinte rouge de blessure reste prioritaire.
  const hurt = figureFrame({ ...player, hurt: true }, state);
  assert.deepEqual(hurt.tint, [1, 0.2, 0.18, 0.55]);
  assert.deepEqual(hurt.emissive, [0, 0, 0]);
  // Skin verrouillé : rendu par défaut.
  state.nestsCleared = 0;
  assert.deepEqual(figureFrame(player, state).emissive, [0, 0, 0]);
});
