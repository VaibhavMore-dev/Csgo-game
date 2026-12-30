import type { AABB } from './types';
import {
  CROUCH_SPEED,
  GRAVITY,
  JUMP_SPEED,
  MOVE_SPEED,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  SPRINT_SPEED,
  findCeilingHeight,
  findFloorHeight,
  resolveCircleAABB,
} from './physics';

export interface KinematicState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
}

export interface MovementInput {
  moveX: number;
  moveZ: number;
  yaw: number;
  crouch: boolean;
  sprint: boolean;
  jump: boolean;
}

// High-response competitive accel/decel for instant counter-strafe stopping (zero ice-skating drift)
const GROUND_ACCEL = 68.0;
const GROUND_DECEL = 58.0;
const AIR_ACCEL = 18.0;
const AIR_DRAG = 1.6;

/**
 * Shared deterministic movement integrator used identically by:
 * 1) Client-side prediction & reconciliation
 * 2) Authoritative 60Hz multiplayer server
 */
export function stepPlayerMovement(
  state: KinematicState,
  input: MovementInput,
  dt: number,
  boxes: AABB[],
  halfBoundX: number,
  halfBoundZ: number,
): void {
  const clampedDt = Math.max(0.001, Math.min(0.05, dt));

  // Crouch / stand height guard (cannot un-crouch under a low catwalk ceiling)
  let wantsCrouch = input.crouch;
  if (!wantsCrouch && state.crouching) {
    const ceilY = findCeilingHeight(
      state.x,
      state.z,
      state.y,
      PLAYER_HEIGHT,
      PLAYER_RADIUS,
      boxes,
      PLAYER_CROUCH_HEIGHT,
    );
    if (ceilY < state.y + PLAYER_HEIGHT) {
      wantsCrouch = true;
    }
  }
  state.crouching = wantsCrouch;
  const height = state.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_HEIGHT;

  // Normalize directional intent
  let ix = input.moveX;
  let iz = input.moveZ;
  const ilen = Math.hypot(ix, iz);
  if (ilen > 1) {
    ix /= ilen;
    iz /= ilen;
  }

  // Only sprint when moving forward/diagonally and standing
  state.sprinting = Boolean(input.sprint && !state.crouching && iz > 0.1);
  const maxSpeed = state.crouching
    ? CROUCH_SPEED
    : state.sprinting
      ? SPRINT_SPEED
      : MOVE_SPEED;

  // Transform input axes into world XZ using camera yaw (forward = (-sin(yaw), -cos(yaw)))
  const sinY = Math.sin(input.yaw);
  const cosY = Math.cos(input.yaw);
  const forwardX = -sinY;
  const forwardZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;

  const wishX = forwardX * iz + rightX * ix;
  const wishZ = forwardZ * iz + rightZ * ix;
  const hasWish = ilen > 0.01;

  if (state.grounded) {
    const targetVx = wishX * maxSpeed;
    const targetVz = wishZ * maxSpeed;
    const dvx = targetVx - state.vx;
    const dvz = targetVz - state.vz;
    const dlen = Math.hypot(dvx, dvz);

    // Extra crisp counter-strafe snapping when reversing direction or stopping
    const dot = state.vx * targetVx + state.vz * targetVz;
    const rate = !hasWish || dot < 0 ? GROUND_DECEL : GROUND_ACCEL;
    const maxChange = rate * clampedDt;

    if (dlen <= maxChange) {
      state.vx = targetVx;
      state.vz = targetVz;
    } else {
      state.vx += (dvx / dlen) * maxChange;
      state.vz += (dvz / dlen) * maxChange;
    }
  } else {
    if (hasWish) {
      state.vx += wishX * AIR_ACCEL * clampedDt;
      state.vz += wishZ * AIR_ACCEL * clampedDt;
      const hSpeed = Math.hypot(state.vx, state.vz);
      const airCap = maxSpeed * 1.12;
      if (hSpeed > airCap) {
        const s = airCap / hSpeed;
        state.vx *= s;
        state.vz *= s;
      }
    } else {
      const drag = Math.max(0, 1 - AIR_DRAG * clampedDt);
      state.vx *= drag;
      state.vz *= drag;
    }
  }

  // Jump
  if (input.jump && state.grounded) {
    state.vy = JUMP_SPEED;
    state.grounded = false;
  }

  // Gravity
  state.vy -= GRAVITY * clampedDt;

  // Horizontal integration + frictionless iterative wall-sliding
  let nx = state.x + state.vx * clampedDt;
  let nz = state.z + state.vz * clampedDt;

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < boxes.length; i++) {
      const res = resolveCircleAABB(nx, nz, state.y, height, PLAYER_RADIUS, boxes[i]);
      if (res.collided) {
        // Project velocity along wall slide tangent when blocked
        const pushX = res.x - nx;
        const pushZ = res.z - nz;
        const pLen = Math.hypot(pushX, pushZ);
        if (pLen > 1e-6) {
          const normX = pushX / pLen;
          const normZ = pushZ / pLen;
          const vn = state.vx * normX + state.vz * normZ;
          if (vn < 0) {
            state.vx -= vn * normX;
            state.vz -= vn * normZ;
          }
        }
        nx = res.x;
        nz = res.z;
      }
    }
  }

  // Hard arena boundary clamp
  nx = Math.max(-halfBoundX + PLAYER_RADIUS, Math.min(halfBoundX - PLAYER_RADIUS, nx));
  nz = Math.max(-halfBoundZ + PLAYER_RADIUS, Math.min(halfBoundZ - PLAYER_RADIUS, nz));

  // Vertical integration + smooth step-up + ceiling bump
  let ny = state.y + state.vy * clampedDt;
  const ceilY = findCeilingHeight(nx, nz, state.y, height, PLAYER_RADIUS, boxes);
  if (ny + height > ceilY && state.vy > 0) {
    ny = ceilY - height;
    state.vy = 0;
  }

  const floorY = findFloorHeight(nx, nz, state.y, PLAYER_RADIUS, boxes);
  if (ny <= floorY) {
    ny = floorY;
    state.vy = 0;
    state.grounded = true;
  } else if (state.grounded && ny - floorY <= 0.14 && state.vy <= 0) {
    // Keep feet glued walking down shallow stairs
    ny = floorY;
    state.vy = 0;
    state.grounded = true;
  } else {
    state.grounded = false;
  }

  state.x = nx;
  state.y = ny;
  state.z = nz;
}
