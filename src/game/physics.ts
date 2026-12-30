import type {
  AABB,
  MapBlock,
  MapDefinition,
  SpawnPoint,
  TransformSample,
  Vec3,
  WeaponId,
} from './types';
import { WEAPONS } from './weapons';

export const PLAYER_RADIUS = 0.44;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_CROUCH_HEIGHT = 1.24;
export const PLAYER_EYE_HEIGHT = 1.62;
export const PLAYER_CROUCH_EYE = 1.08;
export const STEP_HEIGHT = 0.56;
export const GRAVITY = 26.0;
export const JUMP_SPEED = 8.6;
export const MOVE_SPEED = 7.4;
export const SPRINT_SPEED = 9.4;
export const CROUCH_SPEED = 4.1;
export const MAX_PITCH_RAD = (89 * Math.PI) / 180;
export const LAG_COMP_HISTORY_MS = 520;
export const SPAWN_PROTECTION_SEC = 1.8;
export const RESPAWN_DELAY_SEC = 2.4;

export function clampPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0;
  return Math.max(-MAX_PITCH_RAD, Math.min(MAX_PITCH_RAD, pitch));
}

export function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}

export function buildAABBs(blocks: MapBlock[]): AABB[] {
  const result: AABB[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    result.push({
      id: b.id,
      minX: b.x - hw,
      maxX: b.x + hw,
      minY: b.y,
      maxY: b.y + b.h,
      minZ: b.z - hd,
      maxZ: b.z + hd,
      material: b.material,
      block: b,
    });
  }
  return result;
}

export function resolveCircleAABB(
  x: number,
  z: number,
  y: number,
  height: number,
  radius: number,
  box: AABB,
): { x: number; z: number; collided: boolean } {
  // Ignore overhead catwalks/headers above player's head, and ignore low curbs/steps within STEP_HEIGHT
  if (box.minY >= y + height - 0.08 || box.maxY <= y + STEP_HEIGHT) {
    return { x, z, collided: false };
  }
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - closestX;
  const dz = z - closestZ;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) {
    return { x, z, collided: false };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    return {
      x: x + (dx / dist) * push,
      z: z + (dz / dist) * push,
      collided: true,
    };
  }

  // Center inside box — push out nearest horizontal edge cleanly
  const left = x - box.minX;
  const right = box.maxX - x;
  const back = z - box.minZ;
  const front = box.maxZ - z;
  const minEdge = Math.min(left, right, back, front);
  if (minEdge === left) return { x: box.minX - radius, z, collided: true };
  if (minEdge === right) return { x: box.maxX + radius, z, collided: true };
  if (minEdge === back) return { x, z: box.minZ - radius, collided: true };
  return { x, z: box.maxZ + radius, collided: true };
}

export function findFloorHeight(
  x: number,
  z: number,
  currentY: number,
  radius: number,
  boxes: AABB[],
): number {
  let floorY = 0;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (
      x + radius * 0.85 > box.minX &&
      x - radius * 0.85 < box.maxX &&
      z + radius * 0.85 > box.minZ &&
      z - radius * 0.85 < box.maxZ
    ) {
      if (box.maxY <= currentY + STEP_HEIGHT && box.maxY > floorY) {
        floorY = box.maxY;
      }
    }
  }
  return floorY;
}

export function findCeilingHeight(
  x: number,
  z: number,
  currentY: number,
  height: number,
  radius: number,
  boxes: AABB[],
  minCheckHeight: number = height,
): number {
  let ceilY = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    if (
      x + radius * 0.75 > box.minX &&
      x - radius * 0.75 < box.maxX &&
      z + radius * 0.75 > box.minZ &&
      z - radius * 0.75 < box.maxZ
    ) {
      if (box.minY >= currentY + minCheckHeight - 0.12 && box.minY < ceilY) {
        ceilY = box.minY;
      }
    }
  }
  return ceilY;
}

export interface RayHit {
  t: number;
  point: Vec3;
  normal: Vec3;
  id: string;
  material: MapBlock['material'];
}

export function rayIntersectAABB(
  origin: Vec3,
  dir: Vec3,
  box: AABB,
  maxDist: number,
): RayHit | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  let nx = 0;
  let ny = 1;
  let nz = 0;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (box.minX - origin.x) * inv;
    let t2 = (box.maxX - origin.x) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = s;
      ny = 0;
      nz = 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (box.minY - origin.y) * inv;
    let t2 = (box.maxY - origin.y) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = s;
      nz = 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * inv;
    let t2 = (box.maxZ - origin.z) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = 0;
      nz = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  const t = tmin >= 0 ? tmin : tmax;
  if (t < 0 || t > maxDist) return null;
  return {
    t,
    point: {
      x: origin.x + dir.x * t,
      y: origin.y + dir.y * t,
      z: origin.z + dir.z * t,
    },
    normal: { x: nx, y: ny, z: nz },
    id: box.id,
    material: box.material,
  };
}

/** Exact anatomical multi-zone hitbox raycast (head / torso / legs) matching the operator rig. */
export function rayIntersectPlayer(
  origin: Vec3,
  dir: Vec3,
  px: number,
  py: number,
  pz: number,
  crouching: boolean,
  maxDist: number,
): { t: number; zone: 'head' | 'body' | 'legs'; point: Vec3 } | null {
  const height = crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;
  const headCenterY = py + height - 0.16;
  const torsoTopY = py + height - 0.31;
  const legTopY = py + height * 0.45;

  // 1) Head hitbox (precise helmet/head bounding box)
  const headBox: AABB = {
    id: 'head',
    minX: px - 0.18,
    maxX: px + 0.18,
    minY: headCenterY - 0.18,
    maxY: headCenterY + 0.2,
    minZ: pz - 0.18,
    maxZ: pz + 0.18,
    material: 'steel',
    block: null as unknown as MapBlock,
  };
  const headHit = rayIntersectAABB(origin, dir, headBox, maxDist);
  if (headHit) {
    return { t: headHit.t, zone: 'head', point: headHit.point };
  }

  // 2) Torso hitbox
  const torsoBox: AABB = {
    id: 'body',
    minX: px - 0.32,
    maxX: px + 0.32,
    minY: legTopY,
    maxY: torsoTopY,
    minZ: pz - 0.28,
    maxZ: pz + 0.28,
    material: 'steel',
    block: null as unknown as MapBlock,
  };
  const torsoHit = rayIntersectAABB(origin, dir, torsoBox, maxDist);

  // 3) Legs hitbox
  const legsBox: AABB = {
    id: 'legs',
    minX: px - 0.26,
    maxX: px + 0.26,
    minY: py,
    maxY: legTopY,
    minZ: pz - 0.26,
    maxZ: pz + 0.26,
    material: 'steel',
    block: null as unknown as MapBlock,
  };
  const legsHit = rayIntersectAABB(origin, dir, legsBox, maxDist);

  if (torsoHit && (!legsHit || torsoHit.t <= legsHit.t)) {
    return { t: torsoHit.t, zone: 'body', point: torsoHit.point };
  }
  if (legsHit) {
    return { t: legsHit.t, zone: 'legs', point: legsHit.point };
  }
  return null;
}

/** Exact forward direction vector from YXZ yaw/pitch matching Three.js camera forward (-Z). */
export function forwardFromYawPitch(yaw: number, pitch: number, out: Vec3): Vec3 {
  const cp = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cp;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cp;
  return out;
}

export function raycastWorld(
  origin: Vec3,
  dir: Vec3,
  boxes: AABB[],
  maxDist: number,
): RayHit | null {
  let closest: RayHit | null = null;
  let bestT = maxDist;
  for (let i = 0; i < boxes.length; i++) {
    const hit = rayIntersectAABB(origin, dir, boxes[i], bestT);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      closest = hit;
    }
  }
  return closest;
}

export function hasLineOfSight(a: Vec3, b: Vec3, boxes: AABB[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < 0.05) return true;
  const dir: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
  for (let i = 0; i < boxes.length; i++) {
    const hit = rayIntersectAABB(a, dir, boxes[i], dist - 0.12);
    if (hit) return false;
  }
  return true;
}

export function computeWeaponDamage(
  weaponId: WeaponId,
  distance: number,
  zone: 'head' | 'body' | 'legs',
): number {
  const spec = WEAPONS[weaponId];
  let dmg = spec.damage;
  if (distance > spec.damageFalloffStart) {
    const excess = Math.min(
      1,
      (distance - spec.damageFalloffStart) / (spec.range - spec.damageFalloffStart + 1),
    );
    dmg *= 1 - excess * 0.34;
  }
  if (zone === 'head') dmg *= spec.headshotMultiplier;
  else if (zone === 'legs') dmg *= spec.legMultiplier;
  return Math.max(1, Math.round(dmg));
}

export function applyDamageWithArmor(
  hp: number,
  armor: number,
  rawDamage: number,
): { hp: number; armor: number; dealt: number } {
  const armorAbsorb = armor > 0 ? Math.min(armor, Math.round(rawDamage * 0.3)) : 0;
  const hpDamage = Math.max(1, rawDamage - Math.round(armorAbsorb * 0.65));
  const nextArmor = Math.max(0, armor - armorAbsorb);
  const nextHp = Math.max(0, hp - hpDamage);
  return { hp: nextHp, armor: nextArmor, dealt: hp - nextHp };
}

/**
 * Sample a player's transform at a past timestamp for server-side lag compensation
 * (linear interpolation between bracketing samples, strictly clamped within history).
 */
export function sampleTransformAtTime(
  history: TransformSample[],
  targetTime: number,
): TransformSample | null {
  if (history.length === 0) return null;
  if (targetTime <= history[0].time) return history[0];
  const last = history[history.length - 1];
  if (targetTime >= last.time) return last;

  for (let i = history.length - 2; i >= 0; i--) {
    const a = history[i];
    const b = history[i + 1];
    if (targetTime >= a.time && targetTime <= b.time) {
      const span = b.time - a.time;
      const t = span > 1e-4 ? (targetTime - a.time) / span : 0;
      return {
        time: targetTime,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        yaw: lerpAngle(a.yaw, b.yaw, t),
        pitch: a.pitch + (b.pitch - a.pitch) * t,
        crouching: t >= 0.5 ? b.crouching : a.crouching,
        alive: a.alive && b.alive,
        spawnProtected: a.spawnProtected && b.spawnProtected,
      };
    }
  }
  return last;
}

/** Safe spawn selection maximizing minimum squared distance from active living enemies. */
export function selectSafeSpawn(
  candidates: SpawnPoint[],
  enemyPositions: Array<{ x: number; z: number }>,
): SpawnPoint {
  if (candidates.length === 0) return { x: 0, y: 0, z: 0, yaw: 0 };
  if (enemyPositions.length === 0) {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  let best = candidates[0];
  let bestMinDistSq = -1;
  for (let i = 0; i < candidates.length; i++) {
    const sp = candidates[i];
    let minSq = Infinity;
    for (let j = 0; j < enemyPositions.length; j++) {
      const dx = sp.x - enemyPositions[j].x;
      const dz = sp.z - enemyPositions[j].z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) minSq = dSq;
    }
    if (minSq > bestMinDistSq) {
      bestMinDistSq = minSq;
      best = sp;
    }
  }
  return best;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function validateCustomMapInput(raw: unknown): MapDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<MapDefinition>;
  if (typeof candidate.name !== 'string' || candidate.name.trim().length < 2 || candidate.name.trim().length > 32) {
    return null;
  }
  if (!Array.isArray(candidate.blocks) || candidate.blocks.length > 220) {
    return null;
  }
  const allowedMaterials = new Set<string>([
    'stone',
    'concrete',
    'jersey',
    'container',
    'sandbag',
    'catwalk',
    'stair',
    'wood',
    'steel',
    'snow_rock',
    'pillar',
    'floor_trim',
  ]);
  const cleanBlocks: MapBlock[] = [];
  for (const b of candidate.blocks) {
    if (!b || typeof b !== 'object') continue;
    if (!allowedMaterials.has(b.material)) continue;
    if (
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      !Number.isFinite(b.z) ||
      !Number.isFinite(b.w) ||
      !Number.isFinite(b.h) ||
      !Number.isFinite(b.d)
    ) {
      continue;
    }
    cleanBlocks.push({
      id: String(b.id || `b-${cleanBlocks.length}`).slice(0, 28),
      x: Math.max(-68, Math.min(68, b.x)),
      y: Math.max(0, Math.min(24, b.y)),
      z: Math.max(-68, Math.min(68, b.z)),
      w: Math.max(0.25, Math.min(150, b.w)),
      h: Math.max(0.2, Math.min(26, b.h)),
      d: Math.max(0.25, Math.min(150, b.d)),
      material: b.material,
      colorVariant: b.colorVariant,
      walkable: Boolean(b.walkable),
    });
  }

  const hasPerim = cleanBlocks.some((b) => b.id.startsWith('p-'));
  if (!hasPerim) {
    cleanBlocks.push(
      { id: 'p-n', x: 0, y: 0, z: -70, w: 144, h: 7.0, d: 3.0, material: 'concrete' },
      { id: 'p-s', x: 0, y: 0, z: 70, w: 144, h: 7.0, d: 3.0, material: 'concrete' },
      { id: 'p-w', x: -70, y: 0, z: 0, w: 3.0, h: 7.0, d: 138, material: 'concrete' },
      { id: 'p-e', x: 70, y: 0, z: 0, w: 3.0, h: 7.0, d: 138, material: 'concrete' },
    );
  }

  const safeName = candidate.name.trim();
  const id = `custom-${safeName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36).slice(-4)}`;
  const biome =
    candidate.biome === 'industrial' || candidate.biome === 'alpine'
      ? candidate.biome
      : 'desert';

  const baseTheme =
    biome === 'industrial'
      ? {
          skyTop: 0x36506b,
          skyHorizon: 0x9aaaba,
          fogColor: 0x9aaaba,
          fogDensity: 0.0022,
          groundColor: 0x4b5158,
          groundSecondary: 0x3a3f46,
          sunColor: 0xfff0d8,
          sunIntensity: 2.35,
          sunPosition: [52, 74, -44] as [number, number, number],
          hemiSky: 0xa6c6e4,
          hemiGround: 0x3c4147,
          hemiIntensity: 1.05,
          ambientRimColor: 0xd9904c,
          primaryWallColor: 0x626a73,
          secondaryWallColor: 0x40464e,
          trimColor: 0xc2702f,
          accentColor: 0xd97d29,
        }
      : biome === 'alpine'
        ? {
            skyTop: 0x346ca6,
            skyHorizon: 0xd4e2ee,
            fogColor: 0xd4e2ee,
            fogDensity: 0.0019,
            groundColor: 0xcfd7e0,
            groundSecondary: 0x8996a4,
            sunColor: 0xfff7ec,
            sunIntensity: 2.4,
            sunPosition: [-56, 76, 48] as [number, number, number],
            hemiSky: 0xb6d6f5,
            hemiGround: 0x5c6b7a,
            hemiIntensity: 1.1,
            ambientRimColor: 0x6ca6d9,
            primaryWallColor: 0x6d7782,
            secondaryWallColor: 0x4a535e,
            trimColor: 0x2f363f,
            accentColor: 0xd45b33,
          }
        : {
            skyTop: 0x3872ad,
            skyHorizon: 0xe3d6c0,
            fogColor: 0xe3d6c0,
            fogDensity: 0.0021,
            groundColor: 0xbaa88b,
            groundSecondary: 0x99876b,
            sunColor: 0xfff2d6,
            sunIntensity: 2.55,
            sunPosition: [58, 78, 36] as [number, number, number],
            hemiSky: 0xa2c6e8,
            hemiGround: 0x7d6b52,
            hemiIntensity: 0.95,
            ambientRimColor: 0xd9ae7c,
            primaryWallColor: 0xcab89b,
            secondaryWallColor: 0xab9678,
            trimColor: 0x665642,
            accentColor: 0xb85235,
          };

  return {
    id,
    name: safeName,
    subtitle: `Custom ${biome} tactical arena`,
    biome,
    width: 140,
    depth: 140,
    theme: baseTheme,
    blocks: cleanBlocks,
    alphaSpawns: [
      { x: 0, y: 0, z: 58, yaw: 0 },
      { x: -12, y: 0, z: 58, yaw: 0 },
      { x: 12, y: 0, z: 58, yaw: 0 },
      { x: -26, y: 0, z: 54, yaw: -0.15 },
      { x: 26, y: 0, z: 54, yaw: 0.15 },
    ],
    betaSpawns: [
      { x: 0, y: 0, z: -58, yaw: Math.PI },
      { x: 12, y: 0, z: -58, yaw: Math.PI },
      { x: -12, y: 0, z: -58, yaw: Math.PI },
      { x: 26, y: 0, z: -54, yaw: Math.PI - 0.15 },
      { x: -26, y: 0, z: -54, yaw: Math.PI + 0.15 },
    ],
    objectives: [
      { id: 'c-mid', label: 'Mid Courtyard', x: 0, z: 0, radius: 18 },
      { id: 'c-w', label: 'West Yard', x: -38, z: 0, radius: 16 },
      { id: 'c-e', label: 'East Lane', x: 38, z: 0, radius: 16 },
    ],
    isCustom: true,
    createdBy: typeof candidate.createdBy === 'string' ? candidate.createdBy.slice(0, 20) : 'Operator',
  };
}
