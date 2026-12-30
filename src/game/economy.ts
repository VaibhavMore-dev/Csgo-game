import type { BlockMaterialType, UtilityId, WeaponId } from './types';
import { UTILITIES, WEAPONS } from './weapons';

// CS:GO-style competitive round & bomb timings (MR8 snappy format)
export const STARTING_CASH = 800;
export const MAX_CASH = 16000;
export const ROUND_WIN_BONUS = 3250;
export const ROUND_LOSS_BASE = 1400;
export const ROUND_LOSS_STEP = 500;
export const MAX_LOSS_STREAK = 4;
export const BOMB_PLANT_BONUS_INDIVIDUAL = 300;
export const BOMB_PLANT_TEAM_BONUS = 800;
export const FREEZE_TIME_SEC = 5;
export const ROUND_LIVE_SEC = 115;
export const POST_ROUND_SEC = 3.5;
export const C4_PLANT_SEC = 2.6;
export const C4_DEFUSE_SEC = 10.0;
export const C4_DEFUSE_KIT_SEC = 5.0;
export const C4_FUSE_SEC = 40.0;
export const HALFTIME_AFTER_ROUND = 6;
export const COMP_WIN_ROUNDS = 9;

export const PRICE_KEVLAR = 650;
export const PRICE_HELMET_UPGRADE = 350;
export const PRICE_KEVLAR_HELMET = 1000;
export const PRICE_DEFUSE_KIT = 400;

export type BuyItemId =
  | WeaponId
  | UtilityId
  | 'kevlar'
  | 'kevlar_helmet'
  | 'defuse_kit';

export interface PlayerEconState {
  cash: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  ownedWeapons: WeaponId[];
  utilities: Record<UtilityId, number>;
}

export function freshUtilities(): Record<UtilityId, number> {
  return { smoke: 0, flash: 0, he: 0, molotov: 0 };
}

export function computeLossBonus(lossStreak: number, bombPlantedOnLoss = false): number {
  const capped = Math.max(0, Math.min(MAX_LOSS_STREAK, Math.floor(lossStreak)));
  return ROUND_LOSS_BASE + capped * ROUND_LOSS_STEP + (bombPlantedOnLoss ? BOMB_PLANT_TEAM_BONUS : 0);
}

export function getBuyItemPrice(item: BuyItemId, state: PlayerEconState): number {
  if (item === 'kevlar') return PRICE_KEVLAR;
  if (item === 'kevlar_helmet') {
    return state.armor >= 85 && !state.hasHelmet ? PRICE_HELMET_UPGRADE : PRICE_KEVLAR_HELMET;
  }
  if (item === 'defuse_kit') return PRICE_DEFUSE_KIT;
  if (item === 'smoke' || item === 'flash' || item === 'he' || item === 'molotov') {
    return UTILITIES[item].price;
  }
  return WEAPONS[item]?.price ?? 0;
}

export function canBuyItem(
  item: BuyItemId,
  state: PlayerEconState,
  team: 'alpha' | 'beta',
): { ok: boolean; reason?: string; price: number } {
  const price = getBuyItemPrice(item, state);
  if (item === 'knife' || item === 'c4') {
    return { ok: false, reason: 'Not purchasable', price: 0 };
  }
  if (item === 'defuse_kit') {
    if (team !== 'beta') return { ok: false, reason: 'Defenders only', price };
    if (state.hasDefuseKit) return { ok: false, reason: 'Already owned', price };
  }
  if (item === 'kevlar' && state.armor >= 100) {
    return { ok: false, reason: 'Armor full', price };
  }
  if (item === 'kevlar_helmet' && state.armor >= 100 && state.hasHelmet) {
    return { ok: false, reason: 'Already equipped', price };
  }
  if (item === 'smoke' || item === 'flash' || item === 'he' || item === 'molotov') {
    if (state.utilities[item] >= UTILITIES[item].maxCarry) {
      return { ok: false, reason: 'Max carry', price };
    }
  }
  if (state.cash < price) {
    return { ok: false, reason: 'Insufficient funds', price };
  }
  return { ok: true, price };
}

export function applyBuyItem(
  item: BuyItemId,
  state: PlayerEconState,
  team: 'alpha' | 'beta',
): { ok: boolean; next: PlayerEconState; equippedWeapon?: WeaponId; reason?: string } {
  const check = canBuyItem(item, state, team);
  if (!check.ok) return { ok: false, next: state, reason: check.reason };

  const next: PlayerEconState = {
    ...state,
    cash: state.cash - check.price,
    ownedWeapons: [...state.ownedWeapons],
    utilities: { ...state.utilities },
  };

  if (item === 'kevlar') {
    next.armor = 100;
    return { ok: true, next };
  }
  if (item === 'kevlar_helmet') {
    next.armor = 100;
    next.hasHelmet = true;
    return { ok: true, next };
  }
  if (item === 'defuse_kit') {
    next.hasDefuseKit = true;
    return { ok: true, next };
  }
  if (item === 'smoke' || item === 'flash' || item === 'he' || item === 'molotov') {
    next.utilities[item] = Math.min(UTILITIES[item].maxCarry, next.utilities[item] + 1);
    return { ok: true, next };
  }

  // Replacing slot 1 primary or slot 2 secondary cleanly
  const slot = WEAPONS[item].slot;
  next.ownedWeapons = next.ownedWeapons.filter((w) => WEAPONS[w].slot !== slot);
  next.ownedWeapons.push(item);
  return { ok: true, next, equippedWeapon: item };
}

/**
 * Physical material penetration table for wallbanging (thickness factor & base pass-through).
 * Higher passFactor = easier to shoot through (glass > wood > sheet car metal > concrete).
 */
export const MATERIAL_PENETRATION: Record<BlockMaterialType, { passFactor: number; maxThickness: number }> = {
  glass: { passFactor: 0.96, maxThickness: 0.5 },
  wood: { passFactor: 0.72, maxThickness: 2.0 },
  sandbag: { passFactor: 0.48, maxThickness: 1.2 },
  metal_car: { passFactor: 0.54, maxThickness: 1.4 },
  container: { passFactor: 0.34, maxThickness: 0.9 },
  catwalk: { passFactor: 0.52, maxThickness: 0.6 },
  stair: { passFactor: 0.32, maxThickness: 0.8 },
  jersey: { passFactor: 0.25, maxThickness: 1.0 },
  concrete: { passFactor: 0.22, maxThickness: 0.9 },
  stone: { passFactor: 0.14, maxThickness: 0.7 },
  pillar: { passFactor: 0.14, maxThickness: 0.7 },
  floor_trim: { passFactor: 0.2, maxThickness: 0.6 },
  steel: { passFactor: 0.08, maxThickness: 0.4 },
  snow_rock: { passFactor: 0.12, maxThickness: 0.7 },
};

export function computePenetratedDamage(
  incomingDamage: number,
  weaponPenetration: number,
  material: BlockMaterialType,
  thickness: number,
): number {
  const entry = MATERIAL_PENETRATION[material];
  if (!entry || weaponPenetration <= 0) return 0;
  if (material === 'glass') return Math.round(incomingDamage * 0.96);
  const effMax = entry.maxThickness * weaponPenetration;
  if (thickness > effMax) return 0;
  const atten = Math.max(0.18, 1 - thickness / (effMax * 1.15));
  const dmg = Math.round(incomingDamage * entry.passFactor * atten);
  return dmg >= 4 ? dmg : 0;
}
