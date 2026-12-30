import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import { fileURLToPath } from 'url';
import type {
  AABB,
  BombStatus,
  ClientInputFrame,
  GameMode,
  KillFeedEntry,
  LeaderboardEntry,
  LobbyPlayer,
  MapDefinition,
  PlayerSnapshot,
  RoomSummary,
  RoundPhase,
  SkinId,
  Team,
  TransformSample,
  UtilityId,
  WeaponId,
} from './src/game/types';
import { BUILTIN_MAPS, getMapById } from './src/game/maps';
import { UTILITIES, WEAPONS } from './src/game/weapons';
import {
  BOMB_PLANT_BONUS_INDIVIDUAL,
  C4_DEFUSE_KIT_SEC,
  C4_DEFUSE_SEC,
  C4_FUSE_SEC,
  C4_PLANT_SEC,
  COMP_WIN_ROUNDS,
  FREEZE_TIME_SEC,
  HALFTIME_AFTER_ROUND,
  MAX_CASH,
  POST_ROUND_SEC,
  ROUND_LIVE_SEC,
  ROUND_WIN_BONUS,
  STARTING_CASH,
  applyBuyItem,
  computeLossBonus,
  computePenetratedDamage,
  freshUtilities,
  type BuyItemId,
} from './src/game/economy';
import { expandVehiclesToBlocks } from './src/game/vehicleCollision';
import {
  LAG_COMP_HISTORY_MS,
  PLAYER_CROUCH_EYE,
  PLAYER_EYE_HEIGHT,
  RESPAWN_DELAY_SEC,
  SPAWN_PROTECTION_SEC,
  applyDamageWithArmor,
  buildAABBs,
  clampPitch,
  computeWeaponDamage,
  forwardFromYawPitch,
  generateRoomCode,
  rayIntersectPlayer,
  raycastWorld,
  sampleTransformAtTime,
  selectSafeSpawn,
  validateCustomMapInput,
} from './src/game/physics';
import { stepPlayerMovement } from './src/game/movement';
import {
  decodeClientInput,
  encodeServerSnapshot,
  OP_CLIENT_INPUT,
} from './src/game/protocol';
import {
  INITIAL_LEADERBOARD_SEED,
  sortLeaderboard,
  upsertLeaderboardEntry,
} from './src/game/leaderboardLogic';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const TICK_RATE = 60;
const FIXED_DT = 1 / TICK_RATE;
const MAX_ROOM_PLAYERS = 10;
const MATCH_DURATION_SEC = 480;
const DATA_DIR = path.resolve(__dirname, 'data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');
const CUSTOM_MAPS_FILE = path.join(DATA_DIR, 'custom_maps.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  } catch (err) {
    console.warn(`Failed reading ${filePath}:`, err);
  }
  return fallback;
}

function saveJsonFile<T>(filePath: string, data: T): void {
  try {
    ensureDataDir();
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.warn(`Failed writing ${filePath}:`, err);
  }
}

let leaderboard: LeaderboardEntry[] = sortLeaderboard(
  loadJsonFile<LeaderboardEntry[]>(LEADERBOARD_FILE, INITIAL_LEADERBOARD_SEED),
);
let customMaps: MapDefinition[] = loadJsonFile<MapDefinition[]>(CUSTOM_MAPS_FILE, []);

interface WeaponAmmoState {
  ammo: number;
  reserve: number;
}

interface ConnectedClient {
  id: string;
  slot: number;
  name: string;
  ws: WebSocket;
  roomCode: string | null;
  team: Team;
  skin: SkinId;
  ready: boolean;
  ping: number;

  // Authoritative simulation state
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  cash: number;
  ownedWeapons: WeaponId[];
  utilities: Record<UtilityId, number>;
  alive: boolean;
  weapon: WeaponId;
  ammoByWeapon: Record<WeaponId, WeaponAmmoState>;
  reloading: boolean;
  reloadTimer: number;
  fireCooldown: number;
  spawnProtectTimer: number;
  respawnTimer: number;
  hitFlash: number;
  planting: boolean;
  defusing: boolean;
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  lastProcessedSeq: number;
  speaking: boolean;
  inputQueue: ClientInputFrame[];
  history: TransformSample[];
}

interface ActiveUtilityProjectile {
  id: string;
  kind: UtilityId;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
}

interface ActiveHazardZone {
  id: string;
  kind: 'smoke' | 'molotov';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  remaining: number;
}

interface DroppedWeaponState {
  id: string;
  weapon: WeaponId;
  x: number;
  y: number;
  z: number;
  ammo: number;
  reserve: number;
}

interface BombState {
  status: BombStatus;
  site: 'A' | 'B' | null;
  x: number;
  y: number;
  z: number;
  fuseRemaining: number;
  carrierId: string | null;
  planterId: string | null;
  defuserId: string | null;
  plantProgress: number;
  defuseProgress: number;
  beepTimer: number;
  plantedThisRound: boolean;
}

interface RoomState {
  code: string;
  name: string;
  hostId: string;
  mapId: string;
  map: MapDefinition;
  allAabbs: AABB[];
  aabbs: AABB[];
  shatteredGlass: Set<string>;
  mode: GameMode;
  roundTarget: number;
  roundNumber: number;
  roundPhase: RoundPhase;
  phaseTimer: number;
  alphaLossStreak: number;
  betaLossStreak: number;
  swappedHalftime: boolean;
  bomb: BombState;
  utilProjectiles: ActiveUtilityProjectile[];
  hazards: ActiveHazardZone[];
  droppedWeapons: DroppedWeaponState[];
  status: 'lobby' | 'playing';
  clients: Map<string, ConnectedClient>;
  slotById: Map<string, number>;
  nextSlot: number;
  scores: { alpha: number; beta: number };
  timeRemaining: number;
  serverTick: number;
  killFeed: KillFeedEntry[];
  createdAt: number;
  matchStartedAt: number;
}

const clients = new Map<string, ConnectedClient>();
const rooms = new Map<string, RoomState>();

function freshAmmoMap(): Record<WeaponId, WeaponAmmoState> {
  return {
    rifle: { ammo: WEAPONS.rifle.magSize, reserve: WEAPONS.rifle.reserveAmmo },
    smg: { ammo: WEAPONS.smg.magSize, reserve: WEAPONS.smg.reserveAmmo },
    sniper: { ammo: WEAPONS.sniper.magSize, reserve: WEAPONS.sniper.reserveAmmo },
    pistol: { ammo: WEAPONS.pistol.magSize, reserve: WEAPONS.pistol.reserveAmmo },
    knife: { ammo: 0, reserve: 0 },
    c4: { ammo: 0, reserve: 0 },
  };
}

function freshBombState(): BombState {
  return {
    status: 'carried',
    site: null,
    x: 0,
    y: 0,
    z: 0,
    fuseRemaining: C4_FUSE_SEC,
    carrierId: null,
    planterId: null,
    defuserId: null,
    plantProgress: 0,
    defuseProgress: 0,
    beepTimer: 0,
    plantedThisRound: false,
  };
}

function buildMapAllAABBs(map: MapDefinition): AABB[] {
  return buildAABBs([...map.blocks, ...expandVehiclesToBlocks(map.vehicles)]);
}

function rebuildActiveAABBs(room: RoomState) {
  room.aabbs = room.allAabbs.filter((b) => !room.shatteredGlass.has(b.id));
}

function isPlayerInBuyZone(room: RoomState, c: ConnectedClient): boolean {
  if (room.mode !== 'competitive') return false;
  if (room.roundPhase === 'freeze') return true;
  if (room.roundPhase !== 'live') return false;
  const spawns = c.team === 'alpha' ? room.map.alphaSpawns : room.map.betaSpawns;
  for (const sp of spawns) {
    const dx = c.x - sp.x;
    const dz = c.z - sp.z;
    if (dx * dx + dz * dz <= 14 * 14) return true;
  }
  return false;
}

function getBombSiteAt(room: RoomState, x: number, z: number): 'A' | 'B' | null {
  if (!room.map.bombSites) return null;
  for (const site of room.map.bombSites) {
    const dx = x - site.x;
    const dz = z - site.z;
    if (dx * dx + dz * dz <= site.radius * site.radius) return site.id;
  }
  return null;
}

function segmentIntersectsSphere(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number,
  sx: number, sy: number, sz: number,
  r: number,
): boolean {
  const fx = ox - sx;
  const fy = oy - sy;
  const fz = oz - sz;
  const proj = -(fx * dx + fy * dy + fz * dz);
  const clamped = Math.max(0, Math.min(maxDist, proj));
  const cx = ox + dx * clamped - sx;
  const cy = oy + dy * clamped - sy;
  const cz = oz + dz * clamped - sz;
  return cx * cx + cy * cy + cz * cz <= r * r;
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomJson(room: RoomState, payload: unknown, excludeId?: string) {
  const msg = JSON.stringify(payload);
  for (const c of room.clients.values()) {
    if (excludeId && c.id === excludeId) continue;
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(msg);
    }
  }
}

function getRoomSummary(room: RoomState): RoomSummary {
  return {
    code: room.code,
    name: room.name,
    mapId: room.mapId,
    mapName: room.map.name,
    playerCount: room.clients.size,
    maxPlayers: MAX_ROOM_PLAYERS,
    mode: room.mode,
    status: room.status,
    tickRate: TICK_RATE,
  };
}

function getLobbyPlayers(room: RoomState): LobbyPlayer[] {
  return Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    name: c.name,
    team: c.team,
    ready: c.ready,
    isHost: c.id === room.hostId,
    skin: c.skin,
    ping: c.ping,
  }));
}

function buildSlotRoster(room: RoomState) {
  const roster: Array<{ id: string; slot: number; name: string; team: Team; skin: SkinId }> = [];
  for (const c of room.clients.values()) {
    roster.push({
      id: c.id,
      slot: room.slotById.get(c.id) ?? 0,
      name: c.name,
      team: c.team,
      skin: c.skin,
    });
  }
  return roster;
}

function broadcastLobbyState(room: RoomState) {
  broadcastRoomJson(room, {
    type: 'room:update',
    room: getRoomSummary(room),
    hostId: room.hostId,
    roundTarget: room.roundTarget,
    players: getLobbyPlayers(room),
    roster: buildSlotRoster(room),
    scores: room.scores,
    customMap: room.map.isCustom ? room.map : null,
  });
}

function broadcastEconomyForClient(room: RoomState, c: ConnectedClient, equippedWeapon?: WeaponId) {
  const cashByPlayer: Record<string, number> = {};
  for (const p of room.clients.values()) cashByPlayer[p.id] = p.cash;
  sendJson(c.ws, {
    type: 'economy:update',
    cash: c.cash,
    armor: c.armor,
    hasHelmet: c.hasHelmet,
    hasDefuseKit: c.hasDefuseKit,
    ownedWeapons: c.ownedWeapons,
    utilities: c.utilities,
    equippedWeapon,
    inBuyZone: isPlayerInBuyZone(room, c),
    cashByPlayer,
  });
}

function broadcastBombState(room: RoomState) {
  broadcastRoomJson(room, {
    type: 'bomb:update',
    status: room.bomb.status,
    site: room.bomb.site,
    x: room.bomb.x,
    y: room.bomb.y,
    z: room.bomb.z,
    fuseRemaining: Math.max(0, room.bomb.fuseRemaining),
    carrierId: room.bomb.carrierId,
    plantProgress: Math.max(0, Math.min(1, room.bomb.plantProgress)),
    defuseProgress: Math.max(0, Math.min(1, room.bomb.defuseProgress)),
    defuserId: room.bomb.defuserId,
  });
}

function broadcastRoundState(
  room: RoomState,
  opts?: { banner?: string; winner?: Team; reason?: string; swappedSides?: boolean },
) {
  broadcastRoomJson(room, {
    type: 'round:update',
    roundNumber: room.roundNumber,
    roundPhase: room.roundPhase,
    phaseTimeRemaining: Math.max(0, room.phaseTimer),
    scores: room.scores,
    banner: opts?.banner,
    winner: opts?.winner,
    reason: opts?.reason,
    swappedSides: opts?.swappedSides,
  });
}

function spawnClientInRoom(room: RoomState, c: ConnectedClient, protect = true, keepLoadout = false) {
  const spawns = c.team === 'alpha' ? room.map.alphaSpawns : room.map.betaSpawns;
  const enemyPos: Array<{ x: number; z: number }> = [];
  for (const other of room.clients.values()) {
    if (other.id !== c.id && other.team !== c.team && other.alive) {
      enemyPos.push({ x: other.x, z: other.z });
    }
  }
  const sp = selectSafeSpawn(spawns, enemyPos);
  c.x = sp.x;
  c.y = sp.y;
  c.z = sp.z;
  c.vx = 0;
  c.vy = 0;
  c.vz = 0;
  c.yaw = sp.yaw;
  c.pitch = 0;
  c.grounded = true;
  c.crouching = false;
  c.sprinting = false;
  c.hp = 100;
  if (!keepLoadout) {
    if (room.mode === 'competitive') {
      c.armor = 0;
      c.hasHelmet = false;
      c.hasDefuseKit = false;
      c.ownedWeapons = ['pistol', 'knife'];
      c.utilities = freshUtilities();
      c.weapon = 'pistol';
    } else {
      c.armor = 100;
      c.hasHelmet = true;
      c.hasDefuseKit = false;
      c.ownedWeapons = ['rifle', 'smg', 'sniper', 'pistol', 'knife'];
      c.utilities = { smoke: 1, flash: 1, he: 1, molotov: 0 };
      if (c.weapon === 'c4') c.weapon = 'rifle';
    }
  } else {
    if (!c.ownedWeapons.includes('pistol')) c.ownedWeapons.push('pistol');
    if (!c.ownedWeapons.includes('knife')) c.ownedWeapons.push('knife');
    const primary = c.ownedWeapons.find((w) => WEAPONS[w].slot === 1);
    c.weapon = primary || 'pistol';
  }
  c.alive = true;
  c.reloading = false;
  c.reloadTimer = 0;
  c.fireCooldown = 0;
  c.respawnTimer = 0;
  c.spawnProtectTimer = protect && room.mode !== 'competitive' ? SPAWN_PROTECTION_SEC : 0;
  c.hitFlash = 0;
  c.planting = false;
  c.defusing = false;
  c.ammoByWeapon = freshAmmoMap();
  c.inputQueue.length = 0;
}

function resetClientStats(c: ConnectedClient) {
  c.kills = 0;
  c.deaths = 0;
  c.headshots = 0;
  c.damageDealt = 0;
  c.lastProcessedSeq = 0;
  c.history.length = 0;
}

function pickBalancedTeam(room: RoomState): Team {
  let alpha = 0;
  let beta = 0;
  for (const c of room.clients.values()) {
    if (c.team === 'alpha') alpha++;
    else beta++;
  }
  return alpha <= beta ? 'alpha' : 'beta';
}

function leaveRoom(client: ConnectedClient) {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  client.ready = false;
  client.inputQueue.length = 0;
  client.history.length = 0;
  if (!room) return;

  room.clients.delete(client.id);
  room.slotById.delete(client.id);
  broadcastRoomJson(room, { type: 'peer:left', peerId: client.id });
  if (room.clients.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === client.id) {
    const nextHost = room.clients.values().next().value;
    if (nextHost) room.hostId = nextHost.id;
  }
  broadcastLobbyState(room);
}

function createRoom(
  host: ConnectedClient,
  options: { name?: string; mapId?: string; mode?: GameMode; roundTarget?: number },
): RoomState {
  let code = generateRoomCode();
  while (rooms.has(code)) code = generateRoomCode();
  const map = getMapById(options.mapId || BUILTIN_MAPS[0].id, customMaps);
  const allAabbs = buildMapAllAABBs(map);
  const mode: GameMode =
    options.mode === 'competitive' ||
    options.mode === 'deathmatch' ||
    options.mode === 'elimination'
      ? options.mode
      : 'competitive';
  const defaultTarget = mode === 'competitive' ? COMP_WIN_ROUNDS : 25;
  const room: RoomState = {
    code,
    name: (options.name || `${host.name}'s Sector`).slice(0, 32),
    hostId: host.id,
    mapId: map.id,
    map,
    allAabbs,
    aabbs: allAabbs,
    shatteredGlass: new Set(),
    mode,
    roundTarget: Math.max(5, Math.min(50, Number(options.roundTarget) || defaultTarget)),
    roundNumber: 1,
    roundPhase: mode === 'competitive' ? 'freeze' : 'live',
    phaseTimer: mode === 'competitive' ? FREEZE_TIME_SEC : MATCH_DURATION_SEC,
    alphaLossStreak: 0,
    betaLossStreak: 0,
    swappedHalftime: false,
    bomb: freshBombState(),
    utilProjectiles: [],
    hazards: [],
    droppedWeapons: [],
    status: 'lobby',
    clients: new Map(),
    slotById: new Map(),
    nextSlot: 1,
    scores: { alpha: 0, beta: 0 },
    timeRemaining: mode === 'competitive' ? FREEZE_TIME_SEC : MATCH_DURATION_SEC,
    serverTick: 0,
    killFeed: [],
    createdAt: Date.now(),
    matchStartedAt: 0,
  };
  rooms.set(code, room);
  host.roomCode = code;
  host.team = 'alpha';
  host.ready = true;
  host.slot = room.nextSlot++;
  room.clients.set(host.id, host);
  room.slotById.set(host.id, host.slot);
  return room;
}

function assignBombCarrier(room: RoomState) {
  room.bomb = freshBombState();
  for (const c of room.clients.values()) {
    c.ownedWeapons = c.ownedWeapons.filter((w) => w !== 'c4');
  }
  const attackers = Array.from(room.clients.values()).filter((c) => c.team === 'alpha' && c.alive);
  if (attackers.length > 0) {
    const carrier = attackers[Math.floor(Math.random() * attackers.length)];
    carrier.ownedWeapons.push('c4');
    room.bomb.carrierId = carrier.id;
    room.bomb.status = 'carried';
    room.bomb.x = carrier.x;
    room.bomb.y = carrier.y;
    room.bomb.z = carrier.z;
  }
  broadcastBombState(room);
}

function startNextCompetitiveRound(room: RoomState, resetEcon = false) {
  room.shatteredGlass.clear();
  rebuildActiveAABBs(room);
  room.utilProjectiles = [];
  room.hazards = [];
  room.droppedWeapons = [];
  room.roundPhase = 'freeze';
  room.phaseTimer = FREEZE_TIME_SEC;
  room.timeRemaining = FREEZE_TIME_SEC;
  for (const c of room.clients.values()) {
    const survived = c.alive && !resetEcon;
    if (resetEcon) c.cash = STARTING_CASH;
    spawnClientInRoom(room, c, false, survived);
  }
  assignBombCarrier(room);
  for (const c of room.clients.values()) {
    broadcastEconomyForClient(room, c, c.weapon);
  }
  broadcastRoundState(room, {
    banner: resetEcon ? 'PISTOL ROUND — BUY PHASE' : `ROUND ${room.roundNumber} — BUY PHASE`,
  });
}

function endCompetitiveRound(room: RoomState, winner: Team, reason: string) {
  if (room.roundPhase === 'post_round' || room.roundPhase === 'halftime') return;
  if (winner === 'alpha') {
    room.scores.alpha++;
    room.alphaLossStreak = 0;
    room.betaLossStreak = Math.min(4, room.betaLossStreak + 1);
  } else {
    room.scores.beta++;
    room.betaLossStreak = 0;
    room.alphaLossStreak = Math.min(4, room.alphaLossStreak + 1);
  }

  for (const c of room.clients.values()) {
    if (c.team === winner) {
      c.cash = Math.min(MAX_CASH, c.cash + ROUND_WIN_BONUS);
    } else {
      const streak = c.team === 'alpha' ? room.alphaLossStreak : room.betaLossStreak;
      const plantedBonus = c.team === 'alpha' && room.bomb.plantedThisRound;
      c.cash = Math.min(MAX_CASH, c.cash + computeLossBonus(streak, plantedBonus));
    }
    broadcastEconomyForClient(room, c);
  }

  if (room.scores.alpha >= room.roundTarget || room.scores.beta >= room.roundTarget) {
    finishMatch(room);
    return;
  }

  const label = winner === 'alpha' ? 'ATTACKERS WIN' : 'DEFENDERS WIN';
  room.roundPhase = 'post_round';
  room.phaseTimer = POST_ROUND_SEC;
  room.timeRemaining = POST_ROUND_SEC;
  broadcastRoundState(room, { banner: `${label} — ${reason}`, winner, reason });
}

function startMatchInRoom(room: RoomState) {
  room.map = getMapById(room.mapId, customMaps);
  room.allAabbs = buildMapAllAABBs(room.map);
  room.shatteredGlass.clear();
  rebuildActiveAABBs(room);
  room.status = 'playing';
  room.scores = { alpha: 0, beta: 0 };
  room.roundNumber = 1;
  room.alphaLossStreak = 0;
  room.betaLossStreak = 0;
  room.swappedHalftime = false;
  room.utilProjectiles = [];
  room.hazards = [];
  room.droppedWeapons = [];
  room.killFeed = [];
  room.matchStartedAt = Date.now();
  for (const c of room.clients.values()) {
    resetClientStats(c);
    c.cash = STARTING_CASH;
    spawnClientInRoom(room, c, room.mode !== 'competitive', false);
  }
  broadcastRoomJson(room, {
    type: 'match:start',
    roomCode: room.code,
    mapId: room.mapId,
    mode: room.mode,
    roundTarget: room.roundTarget,
    hostId: room.hostId,
    roster: buildSlotRoster(room),
    customMap: room.map.isCustom ? room.map : null,
  });
  if (room.mode === 'competitive') {
    room.roundPhase = 'freeze';
    room.phaseTimer = FREEZE_TIME_SEC;
    room.timeRemaining = FREEZE_TIME_SEC;
    assignBombCarrier(room);
    for (const c of room.clients.values()) broadcastEconomyForClient(room, c, c.weapon);
    broadcastRoundState(room, { banner: 'ROUND 1 — BUY PHASE' });
  } else {
    room.roundPhase = 'live';
    room.phaseTimer = MATCH_DURATION_SEC;
    room.timeRemaining = MATCH_DURATION_SEC;
    for (const c of room.clients.values()) broadcastEconomyForClient(room, c, c.weapon);
  }
  broadcastLobbyState(room);
}

function joinRoom(client: ConnectedClient, code: string): RoomState | null {
  const normalized = code.trim().toUpperCase();
  const room = rooms.get(normalized);
  if (!room || room.clients.size >= MAX_ROOM_PLAYERS) return null;
  leaveRoom(client);
  client.roomCode = room.code;
  client.team = pickBalancedTeam(room);
  client.ready = true;
  client.slot = room.nextSlot++;
  room.clients.set(client.id, client);
  room.slotById.set(client.id, client.slot);
  resetClientStats(client);
  spawnClientInRoom(room, client, true);
  broadcastRoomJson(
    room,
    { type: 'peer:joined', peerId: client.id, name: client.name, team: client.team, slot: client.slot },
    client.id,
  );
  broadcastLobbyState(room);

  // If joining an active match, immediately launch them into the live match
  if (room.status === 'playing') {
    sendJson(client.ws, {
      type: 'match:start',
      roomCode: room.code,
      mapId: room.mapId,
      mode: room.mode,
      roundTarget: room.roundTarget,
      hostId: room.hostId,
      roster: buildSlotRoster(room),
      customMap: room.map.isCustom ? room.map : null,
    });
    broadcastEconomyForClient(room, client, client.weapon);
    if (room.mode === 'competitive') {
      sendJson(client.ws, {
        type: 'round:update',
        roundNumber: room.roundNumber,
        roundPhase: room.roundPhase,
        phaseTimeRemaining: room.phaseTimer,
        scores: room.scores,
      });
      broadcastBombState(room);
    }
  }
  return room;
}

/** Execute an authoritative lag-compensated hitscan/melee shot with wallbanging & glass shattering. */
function handleAuthoritativeShot(
  room: RoomState,
  shooter: ConnectedClient,
  payload: {
    seq?: number;
    renderTime?: number;
    yaw?: number;
    pitch?: number;
    weapon?: WeaponId;
  },
) {
  if (room.status !== 'playing' || !shooter.alive || shooter.reloading) return;
  if (room.mode === 'competitive' && room.roundPhase === 'freeze') return;
  if (shooter.fireCooldown > 0.015) return;

  const weaponId: WeaponId =
    payload.weapon && WEAPONS[payload.weapon] ? payload.weapon : shooter.weapon;
  if (weaponId === 'c4') return;
  if (!shooter.ownedWeapons.includes(weaponId)) return;
  shooter.weapon = weaponId;
  const spec = WEAPONS[weaponId];
  const isKnife = weaponId === 'knife';
  const ammoState = shooter.ammoByWeapon[weaponId];
  if (!isKnife) {
    if (!ammoState || ammoState.ammo <= 0) {
      triggerReload(shooter);
      return;
    }
    ammoState.ammo--;
  }

  shooter.fireCooldown = 1 / spec.fireRateRps;
  shooter.spawnProtectTimer = 0;

  const yaw = Number.isFinite(payload.yaw) ? Number(payload.yaw) : shooter.yaw;
  const pitch = clampPitch(Number.isFinite(payload.pitch) ? Number(payload.pitch) : shooter.pitch);
  shooter.yaw = yaw;
  shooter.pitch = pitch;

  const eyeY = shooter.y + (shooter.crouching ? PLAYER_CROUCH_EYE : PLAYER_EYE_HEIGHT);
  const origin = { x: shooter.x, y: eyeY, z: shooter.z };
  const dir = forwardFromYawPitch(yaw, pitch, { x: 0, y: 0, z: -1 });

  // 1) Multi-layer penetration raycast (shatters vehicle glass, allows thin cover wallbangs!)
  const now = Date.now();
  const estRtt = Math.max(10, Math.min(240, shooter.ping));
  const rawRenderTime =
    Number.isFinite(payload.renderTime) && Number(payload.renderTime) > 0
      ? Number(payload.renderTime)
      : now - estRtt * 0.5 - 90;
  const rewindTime = Math.max(now - 500, Math.min(now, rawRenderTime));

  let rayOrigin = origin;
  let remainingRange = spec.range;
  let totalDist = 0;
  let penMult = 1.0;
  let wallbang = false;
  let worldHitPoint = {
    x: origin.x + dir.x * spec.range,
    y: origin.y + dir.y * spec.range,
    z: origin.z + dir.z * spec.range,
  };
  let worldHitNormal = { x: 0, y: 1, z: 0 };
  let worldHitMat = 'none';
  let hitTarget: ConnectedClient | null = null;
  let hitZone: 'head' | 'body' | 'legs' = 'body';
  let hitPoint = worldHitPoint;
  let hitDist = spec.range;
  let hadWorldHit = false;

  const maxPenSteps = isKnife ? 1 : 3;
  for (let step = 0; step < maxPenSteps && remainingRange > 0.2; step++) {
    const wHit = raycastWorld(rayOrigin, dir, room.aabbs, remainingRange);
    const maxSeg = wHit ? wHit.t : remainingRange;

    // Check players inside this clear segment
    for (const target of room.clients.values()) {
      if (target.id === shooter.id || target.team === shooter.team) continue;
      const sample =
        sampleTransformAtTime(target.history, rewindTime) ?? {
          time: now,
          x: target.x,
          y: target.y,
          z: target.z,
          yaw: target.yaw,
          pitch: target.pitch,
          crouching: target.crouching,
          alive: target.alive,
          spawnProtected: target.spawnProtectTimer > 0,
        };
      if (!sample.alive || sample.spawnProtected) continue;
      const pHit = rayIntersectPlayer(
        rayOrigin,
        dir,
        sample.x,
        sample.y,
        sample.z,
        sample.crouching,
        maxSeg,
      );
      if (pHit && totalDist + pHit.t < hitDist) {
        hitDist = totalDist + pHit.t;
        hitTarget = target;
        hitZone = pHit.zone;
        hitPoint = pHit.point;
      }
    }

    if (hitTarget) break;
    if (!wHit) break;

    hadWorldHit = true;
    worldHitPoint = wHit.point;
    worldHitNormal = wHit.normal;
    worldHitMat = wHit.material;
    const hitAabb = room.aabbs.find((a) => a.id === wHit.id);

    // Glass shatters instantly and transmits almost full energy
    if (hitAabb?.block.breakable && hitAabb.material === 'glass') {
      room.shatteredGlass.add(hitAabb.id);
      rebuildActiveAABBs(room);
      broadcastRoomJson(room, {
        type: 'glass:shatter',
        id: hitAabb.id,
        x: wHit.point.x,
        y: wHit.point.y,
        z: wHit.point.z,
      });
      penMult *= 0.96;
      rayOrigin = {
        x: wHit.point.x + dir.x * 0.14,
        y: wHit.point.y + dir.y * 0.14,
        z: wHit.point.z + dir.z * 0.14,
      };
      totalDist += wHit.t + 0.14;
      remainingRange -= wHit.t + 0.14;
      continue;
    }

    // Attempt thin-material wallbang penetration (wood, sheet car metal, sandbag, etc.)
    if (!isKnife && hitAabb) {
      const estThick = Math.min(
        hitAabb.maxX - hitAabb.minX,
        hitAabb.maxZ - hitAabb.minZ,
        Math.max(0.18, hitAabb.maxY - hitAabb.minY),
      );
      const testDmg = computePenetratedDamage(100, spec.penetrationPower, hitAabb.material, estThick);
      if (testDmg > 0) {
        penMult *= testDmg / 100;
        wallbang = true;
        rayOrigin = {
          x: wHit.point.x + dir.x * (estThick + 0.08),
          y: wHit.point.y + dir.y * (estThick + 0.08),
          z: wHit.point.z + dir.z * (estThick + 0.08),
        };
        totalDist += wHit.t + estThick + 0.08;
        remainingRange -= wHit.t + estThick + 0.08;
        continue;
      }
    }
    break;
  }

  const finalPoint = hitTarget ? hitPoint : worldHitPoint;
  const finalMat = hitTarget ? 'flesh' : worldHitMat;
  const finalNormal = hitTarget
    ? { x: -dir.x, y: -dir.y, z: -dir.z }
    : worldHitNormal;

  // Smoke check for kill feed badge
  const throughSmoke = room.hazards.some(
    (h) =>
      h.kind === 'smoke' &&
      segmentIntersectsSphere(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, hitDist, h.x, h.y + 1.4, h.z, h.radius),
  );

  // Broadcast visual tracer + muzzle flash + impact decal to OTHER clients
  broadcastRoomJson(
    room,
    {
      type: 'shot:fx',
      shooterId: shooter.id,
      weapon: weaponId,
      origin: [origin.x, origin.y - 0.08, origin.z],
      hitPoint: [finalPoint.x, finalPoint.y, finalPoint.z],
      normal: [finalNormal.x, finalNormal.y, finalNormal.z],
      material: finalMat,
      seq: payload.seq ?? 0,
    },
    shooter.id,
  );

  if (!hitTarget && hadWorldHit) {
    sendJson(shooter.ws, {
      type: 'shot:impact',
      hitPoint: [worldHitPoint.x, worldHitPoint.y, worldHitPoint.z],
      normal: [worldHitNormal.x, worldHitNormal.y, worldHitNormal.z],
      material: worldHitMat,
    });
  }

  if (hitTarget) {
    const rawBase = computeWeaponDamage(weaponId, hitDist, hitZone);
    const rawDamage = Math.max(1, Math.round(rawBase * penMult));
    const hsNoHelmetBonus = hitZone === 'head' && !hitTarget.hasHelmet ? 1.25 : 1.0;
    const dmgRes = applyDamageWithArmor(hitTarget.hp, hitTarget.armor, Math.round(rawDamage * hsNoHelmetBonus));
    hitTarget.hp = dmgRes.hp;
    hitTarget.armor = dmgRes.armor;
    hitTarget.hitFlash = 1.0;
    shooter.damageDealt += dmgRes.dealt;
    const isHeadshot = hitZone === 'head';
    const killed = hitTarget.hp <= 0;

    sendJson(shooter.ws, {
      type: 'hit:confirm',
      targetId: hitTarget.id,
      damage: dmgRes.dealt,
      headshot: isHeadshot,
      kill: killed,
      wallbang,
      throughSmoke,
      hitPoint: [hitPoint.x, hitPoint.y, hitPoint.z],
    });

    sendJson(hitTarget.ws, {
      type: 'player:hurt',
      attackerId: shooter.id,
      damage: dmgRes.dealt,
      headshot: isHeadshot,
      from: [origin.x, origin.y, origin.z],
    });

    if (killed) {
      handlePlayerKilled(room, shooter, hitTarget, weaponId, isHeadshot, wallbang, throughSmoke);
    }
  }

  if (!isKnife && ammoState.ammo === 0 && ammoState.reserve > 0) {
    triggerReload(shooter);
  }
}

function handlePlayerKilled(
  room: RoomState,
  shooter: ConnectedClient | null,
  victim: ConnectedClient,
  weaponId: WeaponId,
  isHeadshot: boolean,
  wallbang: boolean,
  throughSmoke: boolean,
) {
  const now = Date.now();
  victim.alive = false;
  victim.deaths++;
  victim.respawnTimer = room.mode === 'competitive' ? 999 : RESPAWN_DELAY_SEC;
  victim.vx = 0;
  victim.vy = 0;
  victim.vz = 0;
  victim.planting = false;
  victim.defusing = false;

  // Drop C4 or primary weapon on death in competitive mode
  if (room.mode === 'competitive') {
    if (room.bomb.carrierId === victim.id && room.bomb.status === 'carried') {
      victim.ownedWeapons = victim.ownedWeapons.filter((w) => w !== 'c4');
      room.bomb.carrierId = null;
      room.bomb.status = 'dropped';
      room.bomb.x = victim.x;
      room.bomb.y = victim.y;
      room.bomb.z = victim.z;
      broadcastBombState(room);
    }
    const primary = victim.ownedWeapons.find((w) => WEAPONS[w].slot === 1);
    if (primary) {
      const dId = `dw-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const st = victim.ammoByWeapon[primary];
      room.droppedWeapons.push({
        id: dId,
        weapon: primary,
        x: victim.x,
        y: victim.y,
        z: victim.z,
        ammo: st.ammo,
        reserve: st.reserve,
      });
      broadcastRoomJson(room, { type: 'weapon:drop', id: dId, weapon: primary, x: victim.x, y: victim.y, z: victim.z });
    }
  }

  if (shooter && shooter.id !== victim.id) {
    shooter.kills++;
    if (isHeadshot) shooter.headshots++;
    if (room.mode === 'competitive') {
      shooter.cash = Math.min(MAX_CASH, shooter.cash + (WEAPONS[weaponId]?.killReward ?? 300));
      broadcastEconomyForClient(room, shooter);
    } else {
      if (shooter.team === 'alpha') room.scores.alpha++;
      else room.scores.beta++;
    }
  }

  const entry: KillFeedEntry = {
    id: `k-${now}-${Math.random().toString(36).slice(2, 6)}`,
    killerName: shooter ? shooter.name : 'ENVIRONMENT',
    killerTeam: shooter ? shooter.team : victim.team === 'alpha' ? 'beta' : 'alpha',
    victimName: victim.name,
    victimTeam: victim.team,
    weapon: weaponId,
    headshot: isHeadshot,
    wallbang,
    throughSmoke,
    timestamp: now,
  };
  room.killFeed = [entry, ...room.killFeed].slice(0, 5);
  broadcastRoomJson(room, {
    type: 'match:kill',
    entry,
    scores: room.scores,
    victimId: victim.id,
  });

  if (room.mode === 'competitive') {
    checkCompetitiveElimination(room);
  } else if (room.scores.alpha >= room.roundTarget || room.scores.beta >= room.roundTarget) {
    finishMatch(room);
  }
}

function checkCompetitiveElimination(room: RoomState) {
  if (room.roundPhase !== 'live' || room.clients.size < 2) return;
  let alphaAlive = 0;
  let betaAlive = 0;
  for (const c of room.clients.values()) {
    if (!c.alive) continue;
    if (c.team === 'alpha') alphaAlive++;
    else betaAlive++;
  }
  if (betaAlive === 0) {
    endCompetitiveRound(room, 'alpha', 'DEFENDERS ELIMINATED');
  } else if (alphaAlive === 0 && room.bomb.status !== 'planted') {
    endCompetitiveRound(room, 'beta', 'ATTACKERS ELIMINATED');
  }
}

function triggerReload(c: ConnectedClient) {
  if (!c.alive || c.reloading) return;
  const spec = WEAPONS[c.weapon];
  const st = c.ammoByWeapon[c.weapon];
  if (!st || st.ammo >= spec.magSize || st.reserve <= 0) return;
  c.reloading = true;
  c.reloadTimer = spec.reloadTime;
}

function finishMatch(room: RoomState) {
  room.status = 'lobby';
  const durationSec = Math.max(1, Math.round((Date.now() - room.matchStartedAt) / 1000));
  const winningTeam: Team = room.scores.alpha >= room.scores.beta ? 'alpha' : 'beta';

  // Persist every real human player's match stats to server leaderboard
  for (const c of room.clients.values()) {
    leaderboard = upsertLeaderboardEntry(leaderboard, {
      name: c.name,
      kills: c.kills,
      deaths: c.deaths,
      headshots: c.headshots,
      won: c.team === winningTeam,
      favoriteWeapon: c.weapon,
    });
  }
  saveJsonFile(LEADERBOARD_FILE, leaderboard);

  broadcastRoomJson(room, {
    type: 'match:end',
    scores: room.scores,
    winningTeam,
    durationSec,
    mapName: room.map.name,
    stats: Array.from(room.clients.values()).map((c) => ({
      id: c.id,
      name: c.name,
      team: c.team,
      kills: c.kills,
      deaths: c.deaths,
      headshots: c.headshots,
      damageDealt: c.damageDealt,
    })),
  });
  broadcastLobbyState(room);
}

function tickUtilitiesAndHazards(room: RoomState, dt: number) {
  for (let i = room.utilProjectiles.length - 1; i >= 0; i--) {
    const p = room.utilProjectiles[i];
    p.fuse -= dt;
    p.vy -= 18 * dt;
    const speed = Math.hypot(p.vx, p.vy, p.vz);
    if (speed > 0.05) {
      const stepDist = speed * dt;
      const dir = { x: p.vx / speed, y: p.vy / speed, z: p.vz / speed };
      const hit = raycastWorld({ x: p.x, y: p.y, z: p.z }, dir, room.aabbs, stepDist + 0.14);
      if (hit) {
        const dot = p.vx * hit.normal.x + p.vy * hit.normal.y + p.vz * hit.normal.z;
        p.vx = (p.vx - 2 * dot * hit.normal.x) * 0.48;
        p.vy = (p.vy - 2 * dot * hit.normal.y) * 0.42;
        p.vz = (p.vz - 2 * dot * hit.normal.z) * 0.48;
        p.x = hit.point.x + hit.normal.x * 0.15;
        p.y = hit.point.y + hit.normal.y * 0.15;
        p.z = hit.point.z + hit.normal.z * 0.15;
        if (p.kind === 'molotov' && hit.normal.y > 0.5) p.fuse = 0;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
    }
    if (p.y < 0.12) {
      p.y = 0.12;
      p.vy = Math.abs(p.vy) * 0.35;
      p.vx *= 0.65;
      p.vz *= 0.65;
      if (p.kind === 'molotov') p.fuse = 0;
    }

    if (p.fuse <= 0) {
      room.utilProjectiles.splice(i, 1);
      detonateUtility(room, p);
    }
  }

  for (let i = room.hazards.length - 1; i >= 0; i--) {
    const h = room.hazards[i];
    h.remaining -= dt;
    if (h.kind === 'molotov' && room.serverTick % 12 === 0) {
      const owner = room.clients.get(h.ownerId) ?? null;
      for (const c of room.clients.values()) {
        if (!c.alive) continue;
        const d = Math.hypot(c.x - h.x, c.z - h.z);
        if (d <= h.radius && Math.abs(c.y - h.y) < 1.8) {
          c.hp = Math.max(0, c.hp - 7);
          c.hitFlash = 0.7;
          if (c.hp <= 0) handlePlayerKilled(room, owner, c, 'knife', false, false, false);
        }
      }
    }
    if (h.remaining <= 0) room.hazards.splice(i, 1);
  }
}

function detonateUtility(room: RoomState, p: ActiveUtilityProjectile) {
  if (p.kind === 'smoke') {
    const radius = 4.6;
    const durationSec = 16;
    let extinguished = false;
    room.hazards = room.hazards.filter((h) => {
      if (h.kind === 'molotov' && Math.hypot(h.x - p.x, h.z - p.z) < radius + 1.5) {
        extinguished = true;
        return false;
      }
      return true;
    });
    room.hazards.push({ id: p.id, kind: 'smoke', ownerId: p.ownerId, x: p.x, y: p.y, z: p.z, radius, remaining: durationSec });
    broadcastRoomJson(room, { type: 'util:detonate', id: p.id, kind: 'smoke', x: p.x, y: p.y, z: p.z, radius, durationSec, extinguished });
  } else if (p.kind === 'molotov') {
    const inSmoke = room.hazards.some((h) => h.kind === 'smoke' && Math.hypot(h.x - p.x, h.z - p.z) < h.radius);
    if (!inSmoke) {
      const radius = 3.5;
      const durationSec = 7;
      room.hazards.push({ id: p.id, kind: 'molotov', ownerId: p.ownerId, x: p.x, y: p.y, z: p.z, radius, remaining: durationSec });
      broadcastRoomJson(room, { type: 'util:detonate', id: p.id, kind: 'molotov', x: p.x, y: p.y, z: p.z, radius, durationSec });
    }
  } else if (p.kind === 'flash') {
    broadcastRoomJson(room, { type: 'util:detonate', id: p.id, kind: 'flash', x: p.x, y: p.y, z: p.z, radius: 18, durationSec: 0.4 });
    for (const c of room.clients.values()) {
      if (!c.alive) continue;
      const ex = c.x;
      const ey = c.y + PLAYER_EYE_HEIGHT;
      const ez = c.z;
      const tx = p.x - ex;
      const ty = p.y - ey;
      const tz = p.z - ez;
      const dist = Math.hypot(tx, ty, tz);
      if (dist > 28) continue;
      const occ = raycastWorld({ x: ex, y: ey, z: ez }, { x: tx / dist, y: ty / dist, z: tz / dist }, room.aabbs, Math.max(0.1, dist - 0.3));
      if (occ) continue;
      const fwd = forwardFromYawPitch(c.yaw, c.pitch, { x: 0, y: 0, z: -1 });
      const lookDot = (fwd.x * tx + fwd.y * ty + fwd.z * tz) / Math.max(0.01, dist);
      const facing = lookDot > 0.2 ? 1.0 : 0.28;
      const falloff = Math.max(0, 1 - dist / 28);
      const intensity = Math.min(1, falloff * facing * 1.15);
      if (intensity > 0.1) {
        sendJson(c.ws, { type: 'flash:apply', intensity, durationSec: 0.9 + intensity * 1.8 });
      }
    }
  } else if (p.kind === 'he') {
    const owner = room.clients.get(p.ownerId) ?? null;
    broadcastRoomJson(room, { type: 'util:detonate', id: p.id, kind: 'he', x: p.x, y: p.y, z: p.z, radius: 9, durationSec: 0.5 });
    for (const c of room.clients.values()) {
      if (!c.alive) continue;
      const tx = c.x - p.x;
      const ty = c.y + 1.0 - p.y;
      const tz = c.z - p.z;
      const dist = Math.hypot(tx, ty, tz);
      if (dist > 9.5) continue;
      const occ = raycastWorld({ x: p.x, y: p.y + 0.15, z: p.z }, { x: tx / Math.max(0.01, dist), y: ty / Math.max(0.01, dist), z: tz / Math.max(0.01, dist) }, room.aabbs, Math.max(0.1, dist - 0.4));
      const mult = occ ? 0.32 : 1.0;
      const dmg = Math.round((1 - dist / 9.5) * 92 * mult);
      if (dmg > 0) {
        const res = applyDamageWithArmor(c.hp, c.armor, dmg);
        c.hp = res.hp;
        c.armor = res.armor;
        c.hitFlash = 1.0;
        if (owner) owner.damageDealt += res.dealt;
        sendJson(c.ws, { type: 'player:hurt', attackerId: p.ownerId, damage: res.dealt, headshot: false, from: [p.x, p.y, p.z] });
        if (c.hp <= 0) handlePlayerKilled(room, owner, c, 'he' as unknown as WeaponId, false, false, false);
      }
    }
  }
}

/** Fixed 60Hz authoritative simulation tick across all active rooms. */
function tickServer(dt: number) {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status !== 'playing') continue;
    room.serverTick++;

    if (room.mode === 'competitive') {
      room.phaseTimer = Math.max(0, room.phaseTimer - dt);
      room.timeRemaining = room.bomb.status === 'planted' ? room.bomb.fuseRemaining : room.phaseTimer;

      if (room.roundPhase === 'freeze' && room.phaseTimer <= 0) {
        room.roundPhase = 'live';
        room.phaseTimer = ROUND_LIVE_SEC;
        room.timeRemaining = ROUND_LIVE_SEC;
        broadcastRoundState(room, { banner: 'ROUND LIVE' });
      } else if (room.roundPhase === 'live') {
        // C4 Plant / Defuse / Fuse logic
        if (room.bomb.status === 'planted') {
          room.bomb.fuseRemaining = Math.max(0, room.bomb.fuseRemaining - dt);
          room.bomb.beepTimer -= dt;
          if (room.bomb.beepTimer <= 0) {
            const pct = room.bomb.fuseRemaining / C4_FUSE_SEC;
            const intervalSec = Math.max(0.16, 0.16 + pct * 0.92);
            room.bomb.beepTimer = intervalSec;
            broadcastRoomJson(room, { type: 'bomb:beep', intervalSec, urgent: room.bomb.fuseRemaining < 10 });
          }
          // Check defuser
          const defuser = room.bomb.defuserId ? room.clients.get(room.bomb.defuserId) : null;
          if (defuser && defuser.alive && defuser.defusing && Math.hypot(defuser.x - room.bomb.x, defuser.z - room.bomb.z) < 2.8) {
            const dur = defuser.hasDefuseKit ? C4_DEFUSE_KIT_SEC : C4_DEFUSE_SEC;
            room.bomb.defuseProgress += dt / dur;
            if (room.bomb.defuseProgress >= 1) {
              room.bomb.status = 'defused';
              room.bomb.defuseProgress = 1;
              broadcastBombState(room);
              endCompetitiveRound(room, 'beta', 'BOMB DEFUSED');
            }
          } else {
            room.bomb.defuserId = null;
            room.bomb.defuseProgress = 0;
          }
          if (room.bomb.status === 'planted' && room.bomb.fuseRemaining <= 0) {
            room.bomb.status = 'detonated';
            broadcastBombState(room);
            for (const c of room.clients.values()) {
              if (!c.alive) continue;
              const d = Math.hypot(c.x - room.bomb.x, c.z - room.bomb.z);
              if (d < 28) {
                c.hp = 0;
                c.alive = false;
              }
            }
            endCompetitiveRound(room, 'alpha', 'TARGET DESTROYED');
          }
        } else {
          // Check planter
          const planter = room.bomb.planterId ? room.clients.get(room.bomb.planterId) : null;
          if (planter && planter.alive && planter.planting && room.bomb.carrierId === planter.id && getBombSiteAt(room, planter.x, planter.z)) {
            room.bomb.plantProgress += dt / C4_PLANT_SEC;
            if (room.bomb.plantProgress >= 1) {
              const site = getBombSiteAt(room, planter.x, planter.z)!;
              planter.ownedWeapons = planter.ownedWeapons.filter((w) => w !== 'c4');
              if (planter.weapon === 'c4') planter.weapon = 'pistol';
              planter.cash = Math.min(MAX_CASH, planter.cash + BOMB_PLANT_BONUS_INDIVIDUAL);
              broadcastEconomyForClient(room, planter, planter.weapon);
              room.bomb.status = 'planted';
              room.bomb.site = site;
              room.bomb.x = planter.x;
              room.bomb.y = planter.y;
              room.bomb.z = planter.z;
              room.bomb.carrierId = null;
              room.bomb.planterId = null;
              room.bomb.plantProgress = 1;
              room.bomb.fuseRemaining = C4_FUSE_SEC;
              room.bomb.beepTimer = 0.85;
              room.bomb.plantedThisRound = true;
              broadcastBombState(room);
              broadcastRoundState(room, { banner: `BOMB PLANTED AT SITE ${site}` });
            }
          } else {
            room.bomb.planterId = null;
            room.bomb.plantProgress = 0;
          }

          if (room.phaseTimer <= 0 && room.bomb.status !== 'planted') {
            endCompetitiveRound(room, 'beta', 'TIME EXPIRED');
          }
        }
        if (room.serverTick % 12 === 0) broadcastBombState(room);
      } else if (room.roundPhase === 'post_round' && room.phaseTimer <= 0) {
        if (!room.swappedHalftime && room.roundNumber === HALFTIME_AFTER_ROUND) {
          room.swappedHalftime = true;
          const prevAlpha = room.scores.alpha;
          room.scores.alpha = room.scores.beta;
          room.scores.beta = prevAlpha;
          for (const c of room.clients.values()) {
            c.team = c.team === 'alpha' ? 'beta' : 'alpha';
          }
          room.roundNumber++;
          startNextCompetitiveRound(room, true);
          broadcastRoundState(room, { banner: 'HALFTIME — SIDES SWAPPED', swappedSides: true });
        } else {
          room.roundNumber++;
          startNextCompetitiveRound(room, false);
        }
      }
    } else if (room.clients.size >= 2) {
      room.timeRemaining = Math.max(0, room.timeRemaining - dt);
      if (room.timeRemaining <= 0) {
        finishMatch(room);
        continue;
      }
    }

    tickUtilitiesAndHazards(room, dt);

    const halfX = room.map.width * 0.5 - 1.5;
    const halfZ = room.map.depth * 0.5 - 1.5;
    const snapshots: PlayerSnapshot[] = [];

    for (const c of room.clients.values()) {
      if (c.fireCooldown > 0) c.fireCooldown = Math.max(0, c.fireCooldown - dt);
      if (c.hitFlash > 0) c.hitFlash = Math.max(0, c.hitFlash - dt * 6);
      if (c.spawnProtectTimer > 0) c.spawnProtectTimer = Math.max(0, c.spawnProtectTimer - dt);

      if (!c.alive) {
        if (room.mode !== 'competitive') {
          c.respawnTimer -= dt;
          if (c.respawnTimer <= 0) spawnClientInRoom(room, c, true, false);
        }
      } else {
        if (c.reloading) {
          c.reloadTimer -= dt;
          if (c.reloadTimer <= 0) {
            const spec = WEAPONS[c.weapon];
            const st = c.ammoByWeapon[c.weapon];
            const need = spec.magSize - st.ammo;
            const take = Math.min(need, st.reserve);
            st.ammo += take;
            st.reserve -= take;
            c.reloading = false;
            c.reloadTimer = 0;
          }
        }

        const frozen = room.mode === 'competitive' && (room.roundPhase === 'freeze' || room.roundPhase === 'halftime');
        const maxProcess = Math.min(4, c.inputQueue.length);
        if (maxProcess > 0) {
          for (let i = 0; i < maxProcess; i++) {
            const inp = c.inputQueue.shift()!;
            if (inp.weapon && WEAPONS[inp.weapon] && inp.weapon !== c.weapon && c.ownedWeapons.includes(inp.weapon)) {
              c.weapon = inp.weapon;
              c.reloading = false;
              c.reloadTimer = 0;
            }
            c.yaw = Number.isFinite(inp.yaw) ? inp.yaw : c.yaw;
            c.pitch = clampPitch(inp.pitch);
            const stepDt = Math.max(0.008, Math.min(0.05, inp.dt || FIXED_DT));
            if (!frozen && !c.planting) {
              stepPlayerMovement(
                c,
                {
                  moveX: Math.max(-1, Math.min(1, inp.moveX)),
                  moveZ: Math.max(-1, Math.min(1, inp.moveZ)),
                  yaw: c.yaw,
                  crouch: inp.crouch,
                  sprint: inp.sprint,
                  jump: inp.jump,
                },
                stepDt,
                room.aabbs,
                halfX,
                halfZ,
              );
            }
            c.lastProcessedSeq = inp.seq;
          }
        } else if (!frozen) {
          stepPlayerMovement(
            c,
            { moveX: 0, moveZ: 0, yaw: c.yaw, crouch: c.crouching, sprint: false, jump: false },
            dt,
            room.aabbs,
            halfX,
            halfZ,
          );
        }

        // Dropped C4 auto-pickup for Attackers
        if (room.mode === 'competitive' && c.team === 'alpha' && room.bomb.status === 'dropped') {
          if (Math.hypot(c.x - room.bomb.x, c.z - room.bomb.z) < 1.8) {
            room.bomb.status = 'carried';
            room.bomb.carrierId = c.id;
            if (!c.ownedWeapons.includes('c4')) c.ownedWeapons.push('c4');
            broadcastEconomyForClient(room, c);
            broadcastBombState(room);
          }
        }

        // Dropped weapon auto-pickup if player lacks primary
        for (let di = room.droppedWeapons.length - 1; di >= 0; di--) {
          const dw = room.droppedWeapons[di];
          if (Math.hypot(c.x - dw.x, c.z - dw.z) < 1.65) {
            const slot = WEAPONS[dw.weapon].slot;
            if (slot === 1 && !c.ownedWeapons.some((w) => WEAPONS[w].slot === 1)) {
              room.droppedWeapons.splice(di, 1);
              c.ownedWeapons.push(dw.weapon);
              c.ammoByWeapon[dw.weapon] = { ammo: dw.ammo, reserve: dw.reserve };
              c.weapon = dw.weapon;
              broadcastRoomJson(room, { type: 'weapon:pickup', id: dw.id, playerId: c.id, weapon: dw.weapon });
              broadcastEconomyForClient(room, c, dw.weapon);
            }
          }
        }
      }

      // Push into 520ms lag-compensation ring buffer
      c.history.push({
        time: now,
        x: c.x,
        y: c.y,
        z: c.z,
        yaw: c.yaw,
        pitch: c.pitch,
        crouching: c.crouching,
        alive: c.alive,
        spawnProtected: c.spawnProtectTimer > 0,
      });
      const cutoff = now - LAG_COMP_HISTORY_MS;
      while (c.history.length > 0 && c.history[0].time < cutoff) {
        c.history.shift();
      }

      const st = c.ammoByWeapon[c.weapon];
      snapshots.push({
        id: c.id,
        name: c.name,
        team: c.team,
        x: c.x,
        y: c.y,
        z: c.z,
        vx: c.vx,
        vy: c.vy,
        vz: c.vz,
        yaw: c.yaw,
        pitch: c.pitch,
        hp: c.hp,
        armor: c.armor,
        alive: c.alive,
        crouching: c.crouching,
        sprinting: c.sprinting,
        reloading: c.reloading,
        spawnProtected: c.spawnProtectTimer > 0,
        grounded: c.grounded,
        weapon: c.weapon,
        skin: c.skin,
        ammo: st.ammo,
        reserve: st.reserve,
        kills: c.kills,
        deaths: c.deaths,
        headshots: c.headshots,
        ping: c.ping,
        lastProcessedSeq: c.lastProcessedSeq,
        hitFlash: c.hitFlash,
        respawnIn: Math.max(0, c.respawnTimer),
        speaking: c.speaking,
      });
    }

    // Broadcast compact binary snapshot to every real connected player in the room
    const bin = encodeServerSnapshot(
      {
        serverTick: room.serverTick,
        serverTime: now,
        alphaScore: room.scores.alpha,
        betaScore: room.scores.beta,
        timeRemaining: room.timeRemaining,
        players: snapshots,
      },
      room.slotById,
    );
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(bin, { binary: true });
      }
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      tickRate: TICK_RATE,
      mode: 'human-pvp-only',
      rooms: rooms.size,
      playersOnline: clients.size,
      mapsCount: BUILTIN_MAPS.length + customMaps.length,
    });
  });

  app.get('/api/rooms', (_req, res) => {
    const list = Array.from(rooms.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 32)
      .map(getRoomSummary);
    res.json({ rooms: list, onlinePlayers: clients.size });
  });

  app.get('/api/leaderboard', (_req, res) => {
    res.json({ entries: sortLeaderboard(leaderboard).slice(0, 50) });
  });

  app.get('/api/maps', (_req, res) => {
    res.json({ builtin: BUILTIN_MAPS, custom: customMaps });
  });

  app.post('/api/maps', (req, res) => {
    const validated = validateCustomMapInput(req.body);
    if (!validated) {
      res.status(400).json({ error: 'Invalid custom map payload' });
      return;
    }
    customMaps = [validated, ...customMaps.filter((m) => m.name !== validated.name)].slice(0, 25);
    saveJsonFile(CUSTOM_MAPS_FILE, customMaps);
    res.status(201).json({ map: validated, custom: customMaps });
  });

  app.delete('/api/maps/:id', (req, res) => {
    const targetId = String(req.params.id);
    const before = customMaps.length;
    customMaps = customMaps.filter((m) => m.id !== targetId);
    if (customMaps.length !== before) saveJsonFile(CUSTOM_MAPS_FILE, customMaps);
    res.json({ custom: customMaps });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });

  wss.on('connection', (ws) => {
    const id = `p-${Math.random().toString(36).slice(2, 10)}`;
    const client: ConnectedClient = {
      id,
      slot: 0,
      name: `Operator-${id.slice(-3).toUpperCase()}`,
      ws,
      roomCode: null,
      team: 'alpha',
      skin: 'carbon',
      ready: false,
      ping: 15,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0,
      grounded: true,
      crouching: false,
      sprinting: false,
      hp: 100,
      armor: 100,
      hasHelmet: false,
      hasDefuseKit: false,
      cash: STARTING_CASH,
      ownedWeapons: ['pistol', 'knife'],
      utilities: freshUtilities(),
      alive: true,
      weapon: 'rifle',
      ammoByWeapon: freshAmmoMap(),
      reloading: false,
      reloadTimer: 0,
      fireCooldown: 0,
      spawnProtectTimer: 0,
      respawnTimer: 0,
      hitFlash: 0,
      planting: false,
      defusing: false,
      kills: 0,
      deaths: 0,
      headshots: 0,
      damageDealt: 0,
      lastProcessedSeq: 0,
      speaking: false,
      inputQueue: [],
      history: [],
    };
    clients.set(id, client);
    sendJson(ws, { type: 'welcome', id, tickRate: TICK_RATE, serverTime: Date.now() });

    ws.on('message', (raw, isBinary) => {
      // === Ultra-fast binary input path (60Hz zero-JSON overhead) ===
      if (isBinary) {
        if (!client.roomCode) return;
        const u8 =
          raw instanceof Buffer
            ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
            : new Uint8Array(raw as ArrayBuffer);
        if (u8.byteLength > 0 && u8[0] === OP_CLIENT_INPUT) {
          const frame = decodeClientInput(u8);
          if (frame && client.inputQueue.length < 32) {
            client.inputQueue.push(frame);
          }
        }
        return;
      }

      // === Control / Event JSON messages ===
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = String(msg.type || '');

      if (type === 'ping') {
        sendJson(ws, { type: 'pong', ts: msg.ts, serverTime: Date.now() });
        if (Number.isFinite(Number(msg.rtt))) {
          client.ping = Math.max(1, Math.min(999, Math.round(Number(msg.rtt))));
        }
        return;
      }

      if (type === 'profile:update') {
        if (typeof msg.name === 'string' && msg.name.trim()) {
          client.name = msg.name.trim().slice(0, 20);
        }
        if (typeof msg.skin === 'string') client.skin = msg.skin as SkinId;
        if (client.roomCode) {
          const r = rooms.get(client.roomCode);
          if (r) broadcastLobbyState(r);
        }
        return;
      }

      if (type === 'room:create') {
        leaveRoom(client);
        if (typeof msg.name === 'string' && msg.name.trim()) {
          client.name = msg.name.trim().slice(0, 20);
        }
        if (typeof msg.skin === 'string') client.skin = msg.skin as SkinId;
        const room = createRoom(client, {
          name: typeof msg.roomName === 'string' ? msg.roomName : undefined,
          mapId: typeof msg.mapId === 'string' ? msg.mapId : undefined,
          mode: msg.mode as GameMode,
          roundTarget: Number(msg.roundTarget) || 20,
        });
        broadcastLobbyState(room);
        return;
      }

      if (type === 'room:join') {
        const code = String(msg.code || '');
        if (typeof msg.name === 'string' && msg.name.trim()) {
          client.name = msg.name.trim().slice(0, 20);
        }
        if (typeof msg.skin === 'string') client.skin = msg.skin as SkinId;
        const room = joinRoom(client, code);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: `Room ${code.toUpperCase()} not found or full.` });
        }
        return;
      }

      if (type === 'room:leave') {
        leaveRoom(client);
        sendJson(ws, { type: 'room:left' });
        return;
      }

      if (type === 'matchmaking:join') {
        leaveRoom(client);
        if (typeof msg.name === 'string' && msg.name.trim()) {
          client.name = msg.name.trim().slice(0, 20);
        }
        if (typeof msg.skin === 'string') client.skin = msg.skin as SkinId;
        const reqMode: GameMode = msg.mode === 'deathmatch' ? 'deathmatch' : 'competitive';
        const openRoom = Array.from(rooms.values()).find(
          (r) => r.mode === reqMode && r.clients.size < MAX_ROOM_PLAYERS,
        );
        if (openRoom) {
          joinRoom(client, openRoom.code);
          if (openRoom.status === 'lobby' && openRoom.clients.size >= 2) {
            startMatchInRoom(openRoom);
          }
        } else {
          const room = createRoom(client, {
            name: reqMode === 'competitive' ? '5v5 Competitive Defusal' : 'Deathmatch Warmup',
            mapId: typeof msg.mapId === 'string' ? msg.mapId : BUILTIN_MAPS[0].id,
            mode: reqMode,
            roundTarget: reqMode === 'competitive' ? COMP_WIN_ROUNDS : 25,
          });
          startMatchInRoom(room);
        }
        return;
      }

      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room) return;

      if (type === 'room:config' && room.hostId === client.id) {
        if (typeof msg.mapId === 'string') {
          const m = getMapById(msg.mapId, customMaps);
          room.mapId = m.id;
          room.map = m;
          room.allAabbs = buildMapAllAABBs(m);
          room.shatteredGlass.clear();
          rebuildActiveAABBs(room);
        }
        if (
          msg.mode === 'competitive' ||
          msg.mode === 'deathmatch' ||
          msg.mode === 'tdm' ||
          msg.mode === 'elimination'
        ) {
          room.mode = msg.mode;
        }
        if (Number.isFinite(Number(msg.roundTarget))) {
          room.roundTarget = Math.max(5, Math.min(50, Number(msg.roundTarget)));
        }
        broadcastLobbyState(room);
        return;
      }

      if (type === 'room:team') {
        client.team = msg.team === 'beta' ? 'beta' : 'alpha';
        if (room.status === 'playing') spawnClientInRoom(room, client, true, false);
        broadcastLobbyState(room);
        return;
      }

      if (type === 'match:start' && room.hostId === client.id) {
        startMatchInRoom(room);
        return;
      }

      if (type === 'buy:item') {
        if (room.status !== 'playing' || !client.alive || !isPlayerInBuyZone(room, client)) {
          sendJson(client.ws, { type: 'buy:error', message: 'Not in Buy Zone' });
          return;
        }
        const item = String(msg.item || '') as BuyItemId;
        const res = applyBuyItem(
          item,
          {
            cash: client.cash,
            armor: client.armor,
            hasHelmet: client.hasHelmet,
            hasDefuseKit: client.hasDefuseKit,
            ownedWeapons: client.ownedWeapons,
            utilities: client.utilities,
          },
          client.team,
        );
        if (!res.ok) {
          sendJson(client.ws, { type: 'buy:error', message: res.reason || 'Cannot buy item' });
          return;
        }
        client.cash = res.next.cash;
        client.armor = res.next.armor;
        client.hasHelmet = res.next.hasHelmet;
        client.hasDefuseKit = res.next.hasDefuseKit;
        client.ownedWeapons = res.next.ownedWeapons;
        client.utilities = res.next.utilities;
        if (res.equippedWeapon) {
          client.weapon = res.equippedWeapon;
          client.ammoByWeapon[res.equippedWeapon] = {
            ammo: WEAPONS[res.equippedWeapon].magSize,
            reserve: WEAPONS[res.equippedWeapon].reserveAmmo,
          };
          client.reloading = false;
        }
        broadcastEconomyForClient(room, client, res.equippedWeapon);
        return;
      }

      if (type === 'weapon:drop') {
        if (room.status !== 'playing' || !client.alive) return;
        const w = client.weapon;
        if (w === 'knife' || w === 'pistol') return;
        if (w === 'c4' && room.bomb.carrierId === client.id && room.bomb.status === 'carried') {
          client.ownedWeapons = client.ownedWeapons.filter((ow) => ow !== 'c4');
          client.weapon = client.ownedWeapons.find((ow) => WEAPONS[ow].slot === 1) || 'pistol';
          room.bomb.carrierId = null;
          room.bomb.status = 'dropped';
          room.bomb.x = client.x + Math.sin(client.yaw) * -0.9;
          room.bomb.y = client.y;
          room.bomb.z = client.z + Math.cos(client.yaw) * -0.9;
          broadcastBombState(room);
          broadcastEconomyForClient(room, client, client.weapon);
          return;
        }
        const st = client.ammoByWeapon[w];
        client.ownedWeapons = client.ownedWeapons.filter((ow) => ow !== w);
        client.weapon = 'pistol';
        const dId = `dw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const fx = -Math.sin(client.yaw) * 1.4;
        const fz = -Math.cos(client.yaw) * 1.4;
        room.droppedWeapons.push({ id: dId, weapon: w, x: client.x + fx, y: client.y, z: client.z + fz, ammo: st.ammo, reserve: st.reserve });
        broadcastRoomJson(room, { type: 'weapon:drop', id: dId, weapon: w, x: client.x + fx, y: client.y, z: client.z + fz });
        broadcastEconomyForClient(room, client, client.weapon);
        return;
      }

      if (type === 'util:throw') {
        if (room.status !== 'playing' || !client.alive) return;
        if (room.mode === 'competitive' && room.roundPhase === 'freeze') return;
        const kind = msg.kind as UtilityId;
        if (!UTILITIES[kind] || client.utilities[kind] <= 0) return;
        client.utilities[kind]--;
        const dir = forwardFromYawPitch(Number(msg.yaw) || client.yaw, clampPitch(Number(msg.pitch) || client.pitch), { x: 0, y: 0, z: -1 });
        const id = `ut-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const origin: [number, number, number] = [client.x + dir.x * 0.6, client.y + PLAYER_EYE_HEIGHT - 0.1, client.z + dir.z * 0.6];
        const speed = kind === 'molotov' ? 18 : 21;
        const vel: [number, number, number] = [dir.x * speed, dir.y * speed + 4.2, dir.z * speed];
        const fuse = kind === 'flash' ? 1.15 : kind === 'he' ? 1.5 : 1.75;
        room.utilProjectiles.push({ id, kind, ownerId: client.id, x: origin[0], y: origin[1], z: origin[2], vx: vel[0], vy: vel[1], vz: vel[2], fuse });
        broadcastRoomJson(room, { type: 'util:spawn', id, kind, origin, vel, ownerId: client.id });
        broadcastEconomyForClient(room, client);
        return;
      }

      if (type === 'bomb:plant') {
        if (room.mode !== 'competitive' || room.roundPhase !== 'live' || !client.alive) return;
        const active = Boolean(msg.active);
        if (active && client.team === 'alpha' && room.bomb.carrierId === client.id && room.bomb.status === 'carried' && getBombSiteAt(room, client.x, client.z)) {
          client.planting = true;
          room.bomb.planterId = client.id;
        } else {
          client.planting = false;
          if (room.bomb.planterId === client.id) {
            room.bomb.planterId = null;
            room.bomb.plantProgress = 0;
          }
        }
        return;
      }

      if (type === 'bomb:defuse') {
        if (room.mode !== 'competitive' || room.roundPhase !== 'live' || !client.alive) return;
        const active = Boolean(msg.active);
        if (active && client.team === 'beta' && room.bomb.status === 'planted' && Math.hypot(client.x - room.bomb.x, client.z - room.bomb.z) < 2.8) {
          client.defusing = true;
          room.bomb.defuserId = client.id;
        } else {
          client.defusing = false;
          if (room.bomb.defuserId === client.id) {
            room.bomb.defuserId = null;
            room.bomb.defuseProgress = 0;
          }
        }
        return;
      }

      if (type === 'shot') {
        handleAuthoritativeShot(room, client, {
          seq: Number(msg.seq) || 0,
          renderTime: Number(msg.renderTime) || 0,
          yaw: Number(msg.yaw),
          pitch: Number(msg.pitch),
          weapon: msg.weapon as WeaponId,
        });
        return;
      }

      if (type === 'weapon:reload') {
        triggerReload(client);
        return;
      }

      if (type === 'weapon:select') {
        const w = msg.weapon as WeaponId;
        if (w && WEAPONS[w] && w !== client.weapon && client.ownedWeapons.includes(w)) {
          client.weapon = w;
          client.reloading = false;
          client.reloadTimer = 0;
        }
        return;
      }

      if (type === 'voice:signal') {
        const target = room.clients.get(String(msg.targetId || ''));
        if (target) {
          sendJson(target.ws, {
            type: 'voice:signal',
            fromId: client.id,
            signal: msg.signal,
          });
        }
        return;
      }

      if (type === 'voice:speaking') {
        client.speaking = Boolean(msg.speaking);
        broadcastRoomJson(
          room,
          { type: 'voice:speaking', peerId: client.id, speaking: client.speaking },
          client.id,
        );
        return;
      }
    });

    ws.on('close', () => {
      leaveRoom(client);
      clients.delete(id);
    });
  });

  // Drift-compensated fixed 60Hz authoritative tick loop
  let nextTickAt = process.hrtime.bigint();
  const stepNs = BigInt(Math.round(FIXED_DT * 1e9));
  const tickTimer = setInterval(() => {
    const now = process.hrtime.bigint();
    let ticks = 0;
    while (now >= nextTickAt && ticks < 4) {
      tickServer(FIXED_DT);
      nextTickAt += stepNs;
      ticks++;
    }
    if (now - nextTickAt > stepNs * 6n) {
      nextTickAt = now;
    }
  }, 4);
  tickTimer.unref();

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname);
    const publicDir = fs.existsSync(path.join(distPath, 'index.html'))
      ? distPath
      : path.resolve(__dirname, 'dist');
    app.use(express.static(publicDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BREACHLINE authoritative ${TICK_RATE}Hz PvP server on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BREACHLINE server:', err);
  process.exit(1);
});
