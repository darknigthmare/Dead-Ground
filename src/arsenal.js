import {
  DEFAULT_MELEE_WEAPON_ID,
  DEFAULT_SKIN_ID,
  DEFAULT_WEAPON_ID,
  MELEE_WEAPONS,
  PLAYER_FIRE_RANGE_METERS,
  SKINS,
  WEAPONS
} from "./constants.js";
import { gameDay } from "./geo.js";

/** Condition de déblocage (`unlock` d'une arme ou d'un skin) remplie par l'état ? */
export function unlockMet(unlock, state) {
  if (!unlock) return true;
  if (!state) return false;
  switch (unlock.type) {
    case "workshop":
      return (state.base?.structures?.workshop ?? 0) >= unlock.min;
    case "structure":
      return (state.base?.structures?.[unlock.id] ?? 0) >= unlock.min;
    case "research":
      return state.research?.unlocked?.includes(unlock.id) ?? false;
    case "stat":
      return Number(state[unlock.stat] ?? 0) >= unlock.min;
    case "day":
      return gameDay(state.totalMinutes ?? 0) >= unlock.min;
    case "campaign":
      return Boolean(state.campaign?.evacuationCalled || state.campaign?.victoryAt != null);
    default:
      return false;
  }
}

const CATALOGS = Object.freeze({ weapon: WEAPONS, melee: MELEE_WEAPONS, skin: SKINS });

export function isUnlocked(kind, id, state) {
  const entry = Object.hasOwn(CATALOGS[kind] ?? {}, id) ? CATALOGS[kind][id] : null;
  return Boolean(entry) && unlockMet(entry.unlock, state);
}

/** Arme à feu active (défaut si l'identifiant est inconnu ou verrouillé). */
export function activeWeapon(state) {
  const id = state?.player?.weapon;
  return isUnlocked("weapon", id, state) ? { id, ...WEAPONS[id] } : { id: DEFAULT_WEAPON_ID, ...WEAPONS[DEFAULT_WEAPON_ID] };
}

export function activeMeleeWeapon(state) {
  const id = state?.player?.meleeWeapon;
  return isUnlocked("melee", id, state)
    ? { id, ...MELEE_WEAPONS[id] }
    : { id: DEFAULT_MELEE_WEAPON_ID, ...MELEE_WEAPONS[DEFAULT_MELEE_WEAPON_ID] };
}

export function activeSkin(state) {
  const id = state?.player?.skin;
  return isUnlocked("skin", id, state) ? { id, ...SKINS[id] } : { id: DEFAULT_SKIN_ID, ...SKINS[DEFAULT_SKIN_ID] };
}

export function weaponRange(weapon) {
  return PLAYER_FIRE_RANGE_METERS * (weapon?.rangeFactor ?? 1);
}

/** Armes à feu débloquées, dans l'ordre du catalogue. */
export function unlockedWeaponIds(state) {
  return Object.keys(WEAPONS).filter((id) => isUnlocked("weapon", id, state));
}

/** Identifiant de l'arme débloquée suivante (raccourci « X »). */
export function nextWeaponId(state) {
  const ids = unlockedWeaponIds(state);
  const index = ids.indexOf(activeWeapon(state).id);
  return ids[(index + 1) % ids.length] ?? DEFAULT_WEAPON_ID;
}
