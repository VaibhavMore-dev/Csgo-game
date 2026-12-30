import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeClientInput,
  decodeServerSnapshot,
  encodeClientInput,
  encodeServerSnapshot,
} from './protocol';
import type { ClientInputFrame, ServerSnapshotPacket } from './types';

test('binary client input frame roundtrips accurately', () => {
  const input: ClientInputFrame = {
    seq: 4242,
    inputTick: 512,
    clientTime: 12345.5,
    dt: 0.017,
    moveX: -1,
    moveZ: 1,
    yaw: 1.25,
    pitch: -0.35,
    crouch: true,
    sprint: false,
    jump: true,
    fire: true,
    weapon: 'sniper',
  };

  const buf = encodeClientInput(input);
  assert.equal(buf.byteLength, 28);
  const decoded = decodeClientInput(buf);
  assert.ok(decoded);
  assert.equal(decoded.seq, 4242);
  assert.equal(decoded.inputTick, 512);
  assert.equal(decoded.crouch, true);
  assert.equal(decoded.sprint, false);
  assert.equal(decoded.jump, true);
  assert.equal(decoded.fire, true);
  assert.equal(decoded.weapon, 'sniper');
  assert.ok(Math.abs(decoded.moveX - -1) < 0.02);
  assert.ok(Math.abs(decoded.moveZ - 1) < 0.02);
  assert.ok(Math.abs(decoded.yaw - 1.25) < 1e-4);
  assert.ok(Math.abs(decoded.pitch - -0.35) < 1e-4);
});

test('binary server snapshot roundtrips multiple human players accurately', () => {
  const packet: ServerSnapshotPacket = {
    serverTick: 9876,
    serverTime: 54321.25,
    alphaScore: 7,
    betaScore: 5,
    timeRemaining: 214.5,
    players: [
      {
        id: 'p-1',
        name: 'AlphaOne',
        team: 'alpha',
        x: 12.5,
        y: 3.6,
        z: -24.25,
        vx: 5.4,
        vy: -0.1,
        vz: -3.2,
        yaw: 0.78,
        pitch: -0.12,
        hp: 84,
        armor: 60,
        alive: true,
        crouching: false,
        sprinting: true,
        grounded: true,
        reloading: false,
        spawnProtected: true,
        weapon: 'rifle',
        skin: 'cobalt',
        ammo: 24,
        reserve: 90,
        kills: 4,
        deaths: 1,
        headshots: 2,
        ping: 18,
        respawnIn: 0,
        hitFlash: 0.4,
        lastProcessedSeq: 333,
      },
      {
        id: 'p-2',
        name: 'BravoTwo',
        team: 'beta',
        x: -18.75,
        y: 0,
        z: 30.5,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: -2.1,
        pitch: 0.05,
        hp: 0,
        armor: 0,
        alive: false,
        crouching: true,
        sprinting: false,
        grounded: true,
        reloading: true,
        spawnProtected: false,
        weapon: 'pistol',
        skin: 'damascus',
        ammo: 7,
        reserve: 48,
        kills: 1,
        deaths: 4,
        headshots: 0,
        ping: 42,
        respawnIn: 1.8,
        hitFlash: 0,
        lastProcessedSeq: 201,
      },
    ],
  };

  const slotById = new Map<string, number>([
    ['p-1', 1],
    ['p-2', 2],
  ]);

  const bytes = encodeServerSnapshot(packet, slotById);
  assert.equal(bytes.byteLength, 16 + 2 * 44);

  const decoded = decodeServerSnapshot(bytes);
  assert.ok(decoded);
  assert.equal(decoded.serverTick, 9876);
  assert.equal(decoded.alphaScore, 7);
  assert.equal(decoded.betaScore, 5);
  assert.ok(Math.abs(decoded.timeRemaining - 214.5) < 0.2);
  assert.equal(decoded.players.length, 2);

  const a = decoded.players[0];
  assert.equal(a.slot, 1);
  assert.equal(a.alive, true);
  assert.equal(a.sprinting, true);
  assert.equal(a.spawnProtected, true);
  assert.equal(a.weapon, 'rifle');
  assert.equal(a.skin, 'cobalt');
  assert.equal(a.hp, 84);
  assert.equal(a.kills, 4);
  assert.equal(a.headshots, 2);
  assert.equal(a.ping, 18);
  assert.equal(a.lastProcessedSeq, 333);
  assert.ok(Math.abs(a.x - 12.5) < 1e-4);
  assert.ok(Math.abs(a.y - 3.6) < 1e-4);
  assert.ok(Math.abs(a.z + 24.25) < 1e-4);

  const b = decoded.players[1];
  assert.equal(b.slot, 2);
  assert.equal(b.alive, false);
  assert.equal(b.crouching, true);
  assert.equal(b.reloading, true);
  assert.equal(b.weapon, 'pistol');
  assert.equal(b.skin, 'damascus');
  assert.ok(Math.abs(b.respawnIn - 1.8) < 0.15);
});
