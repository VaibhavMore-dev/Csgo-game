import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDamageWithArmor,
  buildAABBs,
  clampPitch,
  computeWeaponDamage,
  forwardFromYawPitch,
  generateRoomCode,
  hasLineOfSight,
  MAX_PITCH_RAD,
  rayIntersectAABB,
  rayIntersectPlayer,
  resolveCircleAABB,
  sampleTransformAtTime,
  selectSafeSpawn,
  validateCustomMapInput,
} from './physics';
import { WEAPON_ORDER, WEAPONS } from './weapons';
import type { MapBlock, TransformSample } from './types';

test('all weapons enforce strict zero recoil and zero bloom/spread', () => {
  for (const id of WEAPON_ORDER) {
    const spec = WEAPONS[id];
    assert.equal(spec.recoilPitch, 0, `${id} recoilPitch must be 0`);
    assert.equal(spec.recoilYaw, 0, `${id} recoilYaw must be 0`);
    assert.equal(spec.baseSpread, 0, `${id} baseSpread must be 0`);
    assert.equal(spec.moveSpread, 0, `${id} moveSpread must be 0`);
  }
});

test('clampPitch clamps vertical look cleanly to [-89deg, +89deg]', () => {
  assert.equal(clampPitch(Math.PI), MAX_PITCH_RAD);
  assert.equal(clampPitch(-Math.PI), -MAX_PITCH_RAD);
  assert.equal(clampPitch(NaN), 0);
  assert.ok(Math.abs(clampPitch(0.42) - 0.42) < 1e-6);
});

test('forwardFromYawPitch matches Three.js YXZ camera -Z forward axis', () => {
  const dir = { x: 0, y: 0, z: 0 };
  forwardFromYawPitch(0, 0, dir);
  assert.ok(Math.abs(dir.x) < 1e-6);
  assert.ok(Math.abs(dir.y) < 1e-6);
  assert.ok(Math.abs(dir.z + 1) < 1e-6);

  forwardFromYawPitch(Math.PI / 2, 0, dir);
  assert.ok(Math.abs(dir.x + 1) < 1e-6);
  assert.ok(Math.abs(dir.z) < 1e-6);
});

test('rayIntersectAABB hits front face with accurate normal', () => {
  const block: MapBlock = { id: 'w1', x: 0, y: 0, z: -10, w: 4, h: 4, d: 2, material: 'concrete' };
  const [box] = buildAABBs([block]);
  const hit = rayIntersectAABB({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, box, 50);
  assert.ok(hit);
  assert.equal(Math.round(hit.t), 9);
  assert.equal(hit.normal.z, 1);
});

test('hasLineOfSight respects solid cover walls', () => {
  const wall: MapBlock = {
    id: 'wall-1',
    x: 0,
    y: 0,
    z: 0,
    w: 6,
    h: 3,
    d: 0.8,
    material: 'container',
  };
  const boxes = buildAABBs([wall]);
  assert.equal(hasLineOfSight({ x: 0, y: 1.4, z: 6 }, { x: 0, y: 1.4, z: -6 }, boxes), false);
  assert.equal(hasLineOfSight({ x: 0, y: 4.5, z: 6 }, { x: 0, y: 4.5, z: -6 }, boxes), true);
});

test('resolveCircleAABB slides player cleanly outside wall and ignores low steps', () => {
  const block: MapBlock = { id: 'w2', x: 0, y: 0, z: 0, w: 4, h: 4, d: 4, material: 'concrete' };
  const step: MapBlock = { id: 's1', x: 0, y: 0, z: 4, w: 4, h: 0.35, d: 2, material: 'stair' };
  const [wallBox, stepBox] = buildAABBs([block, step]);
  const res = resolveCircleAABB(2.2, 0.3, 0, 1.8, 0.44, wallBox);
  assert.equal(res.collided, true);
  assert.ok(res.x >= 2.43);

  const stepRes = resolveCircleAABB(0, 4, 0, 1.8, 0.44, stepBox);
  assert.equal(stepRes.collided, false);
});

test('anatomical hitbox raycast separates head, torso, and legs zones', () => {
  const headHit = rayIntersectPlayer({ x: 0, y: 1.64, z: 5 }, { x: 0, y: 0, z: -1 }, 0, 0, 0, false, 30);
  assert.ok(headHit);
  assert.equal(headHit.zone, 'head');

  const bodyHit = rayIntersectPlayer({ x: 0, y: 1.2, z: 5 }, { x: 0, y: 0, z: -1 }, 0, 0, 0, false, 30);
  assert.ok(bodyHit);
  assert.equal(bodyHit.zone, 'body');

  const legHit = rayIntersectPlayer({ x: 0, y: 0.4, z: 5 }, { x: 0, y: 0, z: -1 }, 0, 0, 0, false, 30);
  assert.ok(legHit);
  assert.equal(legHit.zone, 'legs');

  const hsDmg = computeWeaponDamage('rifle', 10, 'head');
  const bodyDmg = computeWeaponDamage('rifle', 10, 'body');
  const legDmg = computeWeaponDamage('rifle', 10, 'legs');
  assert.ok(hsDmg >= 100);
  assert.ok(hsDmg > bodyDmg * 2);
  assert.ok(legDmg < bodyDmg);
});

test('sampleTransformAtTime interpolates lag compensation history accurately', () => {
  const history: TransformSample[] = [
    { time: 1000, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouching: false, alive: true, spawnProtected: false },
    { time: 1100, x: 10, y: 0, z: -4, yaw: 1.0, pitch: 0.2, crouching: false, alive: true, spawnProtected: false },
  ];
  const mid = sampleTransformAtTime(history, 1050);
  assert.ok(mid);
  assert.ok(Math.abs(mid.x - 5) < 1e-4);
  assert.ok(Math.abs(mid.z + 2) < 1e-4);
  assert.ok(Math.abs(mid.yaw - 0.5) < 1e-4);
});

test('selectSafeSpawn picks spawn farthest from active enemies', () => {
  const spawns = [
    { x: -40, y: 0, z: -40, yaw: 0 },
    { x: 0, y: 0, z: 0, yaw: 0 },
    { x: 50, y: 0, z: 50, yaw: Math.PI },
  ];
  const chosen = selectSafeSpawn(spawns, [{ x: -35, z: -38 }]);
  assert.equal(chosen.x, 50);
  assert.equal(chosen.z, 50);
});

test('armor absorbs partial damage cleanly', () => {
  const res = applyDamageWithArmor(100, 100, 40);
  assert.ok(res.armor < 100);
  assert.ok(res.hp < 100 && res.hp > 60);
});

test('generateRoomCode returns 5 alphanumeric uppercase characters', () => {
  const code = generateRoomCode();
  assert.match(code, /^[A-Z0-9]{5}$/);
});

test('validateCustomMapInput enforces perimeter walls and expanded 140m bounds', () => {
  const invalid = validateCustomMapInput({ name: 'a', blocks: [] });
  assert.equal(invalid, null);

  const valid = validateCustomMapInput({
    name: 'Sector Test',
    biome: 'alpine',
    blocks: [{ id: 'c1', x: 999, y: 0, z: 0, w: 6, h: 2.6, d: 2.5, material: 'container', colorVariant: 'rust' }],
  });
  assert.ok(valid);
  assert.equal(valid.biome, 'alpine');
  assert.equal(valid.width, 140);
  assert.equal(valid.depth, 140);
  assert.ok(valid.blocks.length >= 5);
  assert.equal(valid.blocks[0].x, 68);
});
