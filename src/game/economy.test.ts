import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTING_CASH,
  applyBuyItem,
  canBuyItem,
  computeLossBonus,
  computePenetratedDamage,
  freshUtilities,
  type PlayerEconState,
} from './economy';
import { buildVehicleCollisionBlocks } from './vehicleCollision';
import { buildAABBs, raycastWorld } from './physics';

function baseState(cash = STARTING_CASH): PlayerEconState {
  return {
    cash,
    armor: 0,
    hasHelmet: false,
    hasDefuseKit: false,
    ownedWeapons: ['pistol', 'knife'],
    utilities: freshUtilities(),
  };
}

test('CS:GO economy validates pistol-round buy, defuse kit team gate, and loss streak scaling', () => {
  const atk = baseState(800);
  const kitCheck = canBuyItem('defuse_kit', atk, 'alpha');
  assert.equal(kitCheck.ok, false, 'Attackers cannot purchase defuse kit');

  const rifleCheck = canBuyItem('rifle', atk, 'alpha');
  assert.equal(rifleCheck.ok, false, 'Cannot afford M4-T on $800 pistol round');

  const kevRes = applyBuyItem('kevlar', atk, 'alpha');
  assert.equal(kevRes.ok, true);
  assert.equal(kevRes.next.armor, 100);
  assert.equal(kevRes.next.cash, 150);

  const def = baseState(3400);
  const buyRifle = applyBuyItem('rifle', def, 'beta');
  assert.equal(buyRifle.ok, true);
  assert.equal(buyRifle.next.cash, 500);
  assert.ok(buyRifle.next.ownedWeapons.includes('rifle'));
  const buyKit = applyBuyItem('defuse_kit', buyRifle.next, 'beta');
  assert.equal(buyKit.ok, true);
  assert.equal(buyKit.next.hasDefuseKit, true);
  assert.equal(buyKit.next.cash, 100);

  assert.equal(computeLossBonus(0, false), 1400);
  assert.equal(computeLossBonus(4, false), 3400);
  assert.equal(computeLossBonus(0, true), 2200, 'Bomb plant adds $800 team bonus on loss');
});

test('material bullet penetration lets glass & car doors wallbang cleanly while blocking thick stone', () => {
  assert.ok(computePenetratedDamage(34, 1.0, 'glass', 0.08) >= 30);
  assert.ok(computePenetratedDamage(34, 1.0, 'wood', 0.6) > 10);
  assert.ok(computePenetratedDamage(34, 1.0, 'metal_car', 0.4) > 8);
  assert.equal(computePenetratedDamage(34, 1.0, 'stone', 2.0), 0);
  assert.ok(computePenetratedDamage(104, 1.85, 'concrete', 0.8) > 0, 'Sniper punches through thin concrete');
});

test('armored MRAP compound collision leaves real shoot-through window gap & undercarriage leg gap', () => {
  const blocks = buildVehicleCollisionBlocks({
    id: 'mrap-test',
    kind: 'mrap',
    x: 0,
    z: 0,
    yaw: 0,
    hasSmoke: true,
  });
  const aabbs = buildAABBs(blocks);

  // Shooting straight across the open blown-out side window band (y=1.72, z=-0.45) must pass cleanly!
  const windowShot = raycastWorld({ x: -5, y: 1.72, z: -0.45 }, { x: 1, y: 0, z: 0 }, aabbs, 12);
  assert.equal(windowShot, null, 'Bullet must pass cleanly through open MRAP side window gap');

  // Shooting at lower armored hull (y=0.95, z=-0.45) must hit solid steel!
  const hullShot = raycastWorld({ x: -5, y: 0.95, z: -0.45 }, { x: 1, y: 0, z: 0 }, aabbs, 12);
  assert.ok(hullShot !== null, 'Lower MRAP hull must block bullets');
  assert.equal(hullShot.material, 'steel');

  // Shooting underneath the raised chassis between axles (y=0.22, z=0.1) must pass cleanly!
  const underShot = raycastWorld({ x: -5, y: 0.22, z: 0.1 }, { x: 1, y: 0, z: 0 }, aabbs, 12);
  assert.equal(underShot, null, 'Leg-shot under raised MRAP undercarriage must pass cleanly');
});

test('wrecked sedan exposes shatterable glass panes matching its side silhouette', () => {
  const blocks = buildVehicleCollisionBlocks({
    id: 'sedan-test',
    kind: 'sedan',
    x: 10,
    z: 5,
    yaw: 0,
  });
  const glassCount = blocks.filter((b) => b.material === 'glass' && b.breakable).length;
  assert.ok(glassCount >= 2, 'Sedan must include breakable glass panes');
});
