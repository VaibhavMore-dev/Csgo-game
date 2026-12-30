import test from 'node:test';
import assert from 'node:assert/strict';
import { stepPlayerMovement, type KinematicState } from './movement';
import { buildAABBs, SPRINT_SPEED } from './physics';
import type { MapBlock } from './types';

function makeState(x = 0, y = 0, z = 0): KinematicState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    crouching: false,
    sprinting: false,
  };
}

test('movement sprints forward and snaps to a stop on release (counter-strafe crispness)', () => {
  const s = makeState();
  const dt = 1 / 60;
  for (let i = 0; i < 30; i++) {
    stepPlayerMovement(s, { moveX: 0, moveZ: 1, yaw: 0, crouch: false, sprint: true, jump: false }, dt, [], 68, 68);
  }
  assert.equal(s.sprinting, true);
  assert.ok(Math.abs(Math.hypot(s.vx, s.vz) - SPRINT_SPEED) < 0.1);
  assert.ok(s.z < -2.0);

  // Release keys — should stop rapidly within ~0.2s
  for (let i = 0; i < 14; i++) {
    stepPlayerMovement(s, { moveX: 0, moveZ: 0, yaw: 0, crouch: false, sprint: false, jump: false }, dt, [], 68, 68);
  }
  assert.ok(Math.hypot(s.vx, s.vz) < 0.05);
});

test('crouch stays engaged under a low overhead beam', () => {
  const beam: MapBlock = { id: 'low-beam', x: 0, y: 1.5, z: 0, w: 6, h: 0.4, d: 6, material: 'catwalk' };
  const boxes = buildAABBs([beam]);
  const s = makeState(0, 0, 0);
  s.crouching = true;

  stepPlayerMovement(s, { moveX: 0, moveZ: 0, yaw: 0, crouch: false, sprint: false, jump: false }, 1 / 60, boxes, 68, 68);
  assert.equal(s.crouching, true, 'player must remain crouched under ceiling clearance < 1.8m');
});

test('stepPlayerMovement climbs walkable multi-step staircase smoothly', () => {
  const stairs: MapBlock[] = [
    { id: 'st-1', x: 0, y: 0, z: -2, w: 4, h: 0.36, d: 1.2, material: 'stair' },
    { id: 'st-2', x: 0, y: 0, z: -3.2, w: 4, h: 0.72, d: 1.2, material: 'stair' },
    { id: 'st-3', x: 0, y: 0, z: -4.4, w: 4, h: 1.08, d: 1.2, material: 'stair' },
    { id: 'deck', x: 0, y: 0.9, z: -7.5, w: 6, h: 0.18, d: 5.0, material: 'catwalk' },
  ];
  const boxes = buildAABBs(stairs);
  const s = makeState(0, 0, 0);

  let maxY = 0;
  for (let i = 0; i < 60; i++) {
    stepPlayerMovement(s, { moveX: 0, moveZ: 1, yaw: 0, crouch: false, sprint: false, jump: false }, 1 / 60, boxes, 68, 68);
    if (s.y > maxY) maxY = s.y;
  }
  assert.ok(maxY >= 1.07, `expected player to climb stairs cleanly, maxY=${maxY}`);
  assert.ok(Math.abs(s.y - 1.08) < 0.02, `expected player standing on deck y=1.08, got y=${s.y}`);
});

test('wall sliding preserves parallel strafe momentum without snagging', () => {
  const wall: MapBlock = { id: 'wall-x', x: 2, y: 0, z: -5, w: 1, h: 4, d: 20, material: 'concrete' };
  const boxes = buildAABBs([wall]);
  const s = makeState(1.0, 0, 0);

  for (let i = 0; i < 30; i++) {
    // Move diagonally into the wall (+X, -Z)
    stepPlayerMovement(s, { moveX: 0.7, moveZ: 0.7, yaw: 0, crouch: false, sprint: false, jump: false }, 1 / 60, boxes, 68, 68);
  }
  assert.ok(s.x <= 1.07, `player clipped into wall: x=${s.x}`);
  assert.ok(s.z < -1.5, `player should slide freely along -Z wall face, got z=${s.z}`);
});
