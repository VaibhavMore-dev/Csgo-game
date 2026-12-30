export type Team = 'alpha' | 'beta';

export type WeaponId = 'rifle' | 'smg' | 'sniper' | 'pistol' | 'knife' | 'c4';

export type UtilityId = 'smoke' | 'flash' | 'he' | 'molotov';

export type SkinId =
  | 'carbon'
  | 'khaki'
  | 'cobalt'
  | 'amber'
  | 'damascus'
  | 'glacier';

export type UpscaleMode = 'native' | 'fsr_quality' | 'fsr_perf' | 'dlss_crisp';

export type ShadowQuality = 'off' | 'soft' | 'ultra';

export type GameMode = 'competitive' | 'deathmatch' | 'tdm' | 'elimination';

export type RoundPhase = 'freeze' | 'live' | 'post_round' | 'halftime';

export type BombStatus = 'carried' | 'dropped' | 'planted' | 'defused' | 'detonated';

export interface GraphicsSettings {
  upscaleMode: UpscaleMode;
  shadowQuality: ShadowQuality;
  reflectionsBoost: boolean;
  fov: number;
  mouseSensitivity: number;
  masterVolume: number;
  muted: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type BlockMaterialType =
  | 'stone'
  | 'concrete'
  | 'jersey'
  | 'container'
  | 'sandbag'
  | 'catwalk'
  | 'stair'
  | 'wood'
  | 'steel'
  | 'snow_rock'
  | 'pillar'
  | 'floor_trim'
  | 'glass'
  | 'metal_car';

export interface MapBlock {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  material: BlockMaterialType;
  colorVariant?: 'navy' | 'rust' | 'olive' | 'slate' | 'sand';
  walkable?: boolean;
  noShadow?: boolean;
  /** True for non-rendered collision parts belonging to detailed composite vehicle meshes. */
  collisionOnly?: boolean;
  /** True for intact vehicle windows that shatter realistically when shot. */
  breakable?: boolean;
}

export interface VehicleSpec {
  id: string;
  kind: 'mrap' | 'sedan' | 'cargo_truck';
  x: number;
  z: number;
  yaw: number;
  hasSmoke?: boolean;
  label?: string;
}

export interface WallStencil {
  id: string;
  text: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  width: number;
  height: number;
  color?: string;
}

export interface BombSiteZone {
  id: 'A' | 'B';
  label: string;
  x: number;
  z: number;
  radius: number;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ZoneCallout {
  id: string;
  label: string;
  x: number;
  z: number;
  radius: number;
}

export interface ArenaTheme {
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  groundColor: number;
  groundSecondary: number;
  sunColor: number;
  sunIntensity: number;
  sunPosition: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  ambientRimColor: number;
  primaryWallColor: number;
  secondaryWallColor: number;
  trimColor: number;
  accentColor: number;
}

export interface MapDefinition {
  id: string;
  name: string;
  subtitle: string;
  biome: 'desert' | 'industrial' | 'alpine';
  width: number;
  depth: number;
  theme: ArenaTheme;
  blocks: MapBlock[];
  vehicles?: VehicleSpec[];
  stencils?: WallStencil[];
  bombSites?: BombSiteZone[];
  alphaSpawns: SpawnPoint[];
  betaSpawns: SpawnPoint[];
  objectives: ZoneCallout[];
  isCustom?: boolean;
  createdBy?: string;
}

export interface AABB {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  material: BlockMaterialType;
  block: MapBlock;
}

/** Deterministic input packet sent from client -> authoritative server. */
export interface ClientInputFrame {
  seq: number;
  inputTick: number;
  clientTime: number;
  moveX: number;
  moveZ: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  jump: boolean;
  fire: boolean;
  weapon: WeaponId;
  dt: number;
}

/** Bitmask flags packed into binary snapshots. */
export const PLAYER_FLAG_ALIVE = 1 << 0;
export const PLAYER_FLAG_CROUCH = 1 << 1;
export const PLAYER_FLAG_SPRINT = 1 << 2;
export const PLAYER_FLAG_RELOAD = 1 << 3;
export const PLAYER_FLAG_PROTECTED = 1 << 4;
export const PLAYER_FLAG_GROUNDED = 1 << 5;

/** Authoritative state per connected human player broadcast at 60Hz. */
export interface PlayerSnapshot {
  id: string;
  name: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  armor: number;
  alive: boolean;
  crouching: boolean;
  sprinting: boolean;
  reloading: boolean;
  spawnProtected: boolean;
  grounded: boolean;
  weapon: WeaponId;
  skin: SkinId;
  ammo: number;
  reserve: number;
  kills: number;
  deaths: number;
  headshots: number;
  ping: number;
  lastProcessedSeq: number;
  hitFlash: number;
  respawnIn: number;
  speaking?: boolean;
}

export interface ServerSnapshotPacket {
  serverTick: number;
  serverTime: number;
  alphaScore: number;
  betaScore: number;
  timeRemaining: number;
  players: PlayerSnapshot[];
}

export interface TransformSample {
  time: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouching: boolean;
  alive: boolean;
  spawnProtected: boolean;
}

export interface KillFeedEntry {
  id: string;
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weapon: WeaponId;
  headshot: boolean;
  wallbang?: boolean;
  throughSmoke?: boolean;
  timestamp: number;
}

export interface RoomSummary {
  code: string;
  name: string;
  mapId: string;
  mapName: string;
  playerCount: number;
  maxPlayers: number;
  mode: GameMode;
  status: 'lobby' | 'playing';
  tickRate: number;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  team: Team;
  ready: boolean;
  isHost: boolean;
  skin: SkinId;
  ping: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  headshots: number;
  wins: number;
  matches: number;
  rating: number;
  favoriteWeapon: WeaponId;
  updatedAt: number;
  isSeed?: boolean;
}

export interface MatchResultSnapshot {
  won: boolean;
  alphaScore: number;
  betaScore: number;
  roundsPlayed: number;
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  durationSec: number;
  mapName: string;
}

export interface BombHudState {
  status: BombStatus;
  site: 'A' | 'B' | null;
  x: number;
  z: number;
  fuseRemaining: number;
  plantProgress: number;
  defuseProgress: number;
  carrierId: string | null;
  inSiteZone: 'A' | 'B' | null;
}

export interface HudState {
  hp: number;
  hpGhost: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  cash: number;
  inBuyZone: boolean;
  ammo: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  weapon: WeaponId;
  ownedWeapons: WeaponId[];
  utilities: Record<UtilityId, number>;
  skin: SkinId;
  scoped: boolean;
  mode: GameMode;
  roundNumber: number;
  roundPhase: RoundPhase;
  alphaScore: number;
  betaScore: number;
  roundTarget: number;
  timeRemaining: number;
  kills: number;
  deaths: number;
  headshots: number;
  alive: boolean;
  spawnProtected: boolean;
  respawnIn: number;
  fps: number;
  ping: number;
  zoneCallout: string;
  playersAliveAlpha: number;
  playersAliveBeta: number;
  totalPlayers: number;
  waitingForPlayers: boolean;
  killFeed: KillFeedEntry[];
  hitMarker: 'none' | 'hit' | 'headshot' | 'kill';
  damageFlash: number;
  flashAlpha: number;
  roundBanner: string;
  pointerLocked: boolean;
  voiceActive: boolean;
  voiceConnectedPeers: number;
  roomCode: string | null;
  playerTeam: Team;
  bomb: BombHudState;
  scoreboard: Array<{
    id: string;
    name: string;
    team: Team;
    kills: number;
    deaths: number;
    headshots: number;
    cash: number;
    ping: number;
    alive: boolean;
    speaking: boolean;
    isSelf: boolean;
  }>;
}

export const DEFAULT_GRAPHICS: GraphicsSettings = {
  upscaleMode: 'native',
  shadowQuality: 'soft',
  reflectionsBoost: true,
  fov: 95,
  mouseSensitivity: 1.0,
  masterVolume: 0.72,
  muted: false,
};
