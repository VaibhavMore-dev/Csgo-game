import type { SkinId, UtilityId, WeaponId } from './types';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  slot: number;
  role: string;
  price: number;
  killReward: number;
  moveSpeedMult: number;
  damage: number;
  headshotMultiplier: number;
  legMultiplier: number;
  fireRateRps: number;
  automatic: boolean;
  magSize: number;
  reserveAmmo: number;
  reloadTime: number;
  /** Strictly 0.0 for all weapons — zero-recoil precision gunplay. */
  recoilPitch: 0;
  recoilYaw: 0;
  baseSpread: 0;
  moveSpread: 0;
  range: number;
  damageFalloffStart: number;
  scopeFov: number | null;
  muzzleColor: number;
  tracerColor: number;
  barrelLength: number;
  viewmodelKickZ: number;
  boltTravel: number;
  penetrationPower: number;
}

export const WEAPON_ORDER: WeaponId[] = ['rifle', 'smg', 'sniper', 'pistol', 'knife'];

export const WEAPON_ID_TO_INDEX: Record<WeaponId, number> = {
  rifle: 0,
  smg: 1,
  sniper: 2,
  pistol: 3,
  knife: 4,
  c4: 5,
};

export const WEAPON_INDEX_TO_ID: WeaponId[] = ['rifle', 'smg', 'sniper', 'pistol', 'knife', 'c4'];

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  rifle: {
    id: 'rifle',
    name: 'M4-T Carbine',
    shortName: 'M4-T',
    slot: 1,
    role: 'Zero-Recoil Auto',
    price: 2900,
    killReward: 300,
    moveSpeedMult: 0.94,
    damage: 34,
    headshotMultiplier: 3.1,
    legMultiplier: 0.75,
    fireRateRps: 10.0,
    automatic: true,
    magSize: 30,
    reserveAmmo: 120,
    reloadTime: 1.55,
    recoilPitch: 0,
    recoilYaw: 0,
    baseSpread: 0,
    moveSpread: 0,
    range: 240,
    damageFalloffStart: 85,
    scopeFov: null,
    muzzleColor: 0xffd27a,
    tracerColor: 0xffe4aa,
    barrelLength: 0.68,
    viewmodelKickZ: 0.032,
    boltTravel: 0.048,
    penetrationPower: 1.0,
  },
  smg: {
    id: 'smg',
    name: 'MP-9 Tactical',
    shortName: 'MP-9',
    slot: 1,
    role: 'High-ROF CQB',
    price: 1250,
    killReward: 600,
    moveSpeedMult: 1.02,
    damage: 24,
    headshotMultiplier: 2.5,
    legMultiplier: 0.78,
    fireRateRps: 14.5,
    automatic: true,
    magSize: 36,
    reserveAmmo: 144,
    reloadTime: 1.25,
    recoilPitch: 0,
    recoilYaw: 0,
    baseSpread: 0,
    moveSpread: 0,
    range: 180,
    damageFalloffStart: 48,
    scopeFov: null,
    muzzleColor: 0xffc66d,
    tracerColor: 0xffe6b3,
    barrelLength: 0.44,
    viewmodelKickZ: 0.022,
    boltTravel: 0.035,
    penetrationPower: 0.62,
  },
  sniper: {
    id: 'sniper',
    name: 'SR-50 Marksman',
    shortName: 'SR-50',
    slot: 1,
    role: 'Scoped Precision',
    price: 4750,
    killReward: 100,
    moveSpeedMult: 0.86,
    damage: 104,
    headshotMultiplier: 2.8,
    legMultiplier: 0.8,
    fireRateRps: 0.9,
    automatic: false,
    magSize: 6,
    reserveAmmo: 30,
    reloadTime: 2.0,
    recoilPitch: 0,
    recoilYaw: 0,
    baseSpread: 0,
    moveSpread: 0,
    range: 340,
    damageFalloffStart: 220,
    scopeFov: 26,
    muzzleColor: 0xfff0b8,
    tracerColor: 0xfff5d8,
    barrelLength: 0.92,
    viewmodelKickZ: 0.055,
    boltTravel: 0.068,
    penetrationPower: 1.85,
  },
  pistol: {
    id: 'pistol',
    name: 'USP-45 Tactical',
    shortName: 'USP-45',
    slot: 2,
    role: 'Precision Sidearm',
    price: 200,
    killReward: 300,
    moveSpeedMult: 1.04,
    damage: 29,
    headshotMultiplier: 2.9,
    legMultiplier: 0.75,
    fireRateRps: 6.2,
    automatic: false,
    magSize: 12,
    reserveAmmo: 60,
    reloadTime: 1.05,
    recoilPitch: 0,
    recoilYaw: 0,
    baseSpread: 0,
    moveSpread: 0,
    range: 170,
    damageFalloffStart: 50,
    scopeFov: null,
    muzzleColor: 0xffcf78,
    tracerColor: 0xffe5b0,
    barrelLength: 0.28,
    viewmodelKickZ: 0.024,
    boltTravel: 0.038,
    penetrationPower: 0.55,
  },
  knife: {
    id: 'knife',
    name: 'M9 Combat Knife',
    shortName: 'Knife',
    slot: 3,
    role: 'Max Speed Melee',
    price: 0,
    killReward: 1500,
    moveSpeedMult: 1.14,
    damage: 55,
    headshotMultiplier: 1.8,
    legMultiplier: 1.0,
    fireRateRps: 1.8,
    automatic: false,
    magSize: 0,
    reserveAmmo: 0,
    reloadTime: 0.1,
    recoilPitch: 0,
    recoilYaw: 0,
    baseSpread: 0,
    moveSpread: 0,
    range: 2.6,
    damageFalloffStart: 2.6,
    scopeFov: null,
    muzzleColor: 0xffffff,
    tracerColor: 0xffffff,
    barrelLength: 0.22,
    viewmodelKickZ: 0.015,
    boltTravel: 0,
    penetrationPower: 0,
  },
  c4: {
    id: 'c4',
    name: 'C4 Explosive',
    shortName: 'C4',
    slot: 5,
    role: 'Site Objective',
    price: 0,
    killReward: 0,
    moveSpeedMult: 1.0,
    damage: 0,
    headshotMultiplier: 1.0,
    legMultiplier: 1.0,
    fireRateRps: 0.5,
    automatic: false,
    magSize: 0,
    reserveAmmo: 0,
    reloadTime: 0.1,
    recoilPitch: 0,
    recoilYaw: 0,
    baseSpread: 0,
    moveSpread: 0,
    range: 0,
    damageFalloffStart: 0,
    scopeFov: null,
    muzzleColor: 0xff3b2f,
    tracerColor: 0xff3b2f,
    barrelLength: 0,
    viewmodelKickZ: 0,
    boltTravel: 0,
    penetrationPower: 0,
  },
};

export interface UtilitySpec {
  id: UtilityId;
  name: string;
  shortName: string;
  price: number;
  maxCarry: number;
  role: string;
}

export const UTILITIES: Record<UtilityId, UtilitySpec> = {
  smoke: {
    id: 'smoke',
    name: 'M18 Smoke',
    shortName: 'Smoke',
    price: 300,
    maxCarry: 1,
    role: 'Blocks sightlines & kills fire',
  },
  flash: {
    id: 'flash',
    name: 'M84 Flashbang',
    shortName: 'Flash',
    price: 200,
    maxCarry: 2,
    role: 'Blinds enemies facing blast',
  },
  he: {
    id: 'he',
    name: 'M67 HE Grenade',
    shortName: 'HE',
    price: 300,
    maxCarry: 1,
    role: 'Cover-occluded blast damage',
  },
  molotov: {
    id: 'molotov',
    name: 'Incendiary',
    shortName: 'Molly',
    price: 400,
    maxCarry: 1,
    role: 'Denies choke points with fire',
  },
};

export const UTILITY_ORDER: UtilityId[] = ['smoke', 'flash', 'he', 'molotov'];

export interface SkinSpec {
  id: SkinId;
  name: string;
  finish: string;
  primary: string;
  secondary: string;
  accent: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  pattern: 'carbon' | 'camo' | 'anodized' | 'hazard' | 'damascus' | 'fade';
}

export const SKINS: SkinSpec[] = [
  {
    id: 'carbon',
    name: 'Anodized Carbon',
    finish: 'Matte weave & blued gunmetal',
    primary: '#292e36',
    secondary: '#171a1f',
    accent: '#7f8a99',
    metalness: 0.72,
    roughness: 0.34,
    clearcoat: 0.18,
    pattern: 'carbon',
  },
  {
    id: 'khaki',
    name: 'FDE Tactical',
    finish: 'Flat dark earth ceramic coat',
    primary: '#8f7d5d',
    secondary: '#3a3329',
    accent: '#c4b18a',
    metalness: 0.22,
    roughness: 0.64,
    clearcoat: 0.06,
    pattern: 'camo',
  },
  {
    id: 'cobalt',
    name: 'Cobalt Alloy',
    finish: 'Brushed deep navy receiver',
    primary: '#1f446b',
    secondary: '#171f29',
    accent: '#5ea0d8',
    metalness: 0.88,
    roughness: 0.24,
    clearcoat: 0.65,
    pattern: 'anodized',
  },
  {
    id: 'amber',
    name: 'Range Enamel',
    finish: 'Industrial amber & steel',
    primary: '#c97a22',
    secondary: '#1d2026',
    accent: '#e8bc54',
    metalness: 0.45,
    roughness: 0.34,
    clearcoat: 0.55,
    pattern: 'hazard',
  },
  {
    id: 'damascus',
    name: 'Damascus Steel',
    finish: 'Acid-etched folded grain',
    primary: '#727b87',
    secondary: '#252a30',
    accent: '#c7cfd8',
    metalness: 0.92,
    roughness: 0.22,
    clearcoat: 0.38,
    pattern: 'damascus',
  },
  {
    id: 'glacier',
    name: 'Titanium Slate',
    finish: 'Bead-blasted cool alloy',
    primary: '#8ab0bf',
    secondary: '#293545',
    accent: '#d4e6ed',
    metalness: 0.82,
    roughness: 0.22,
    clearcoat: 0.78,
    pattern: 'fade',
  },
];

export function getSkinById(id: SkinId): SkinSpec {
  return SKINS.find((s) => s.id === id) ?? SKINS[0];
}
