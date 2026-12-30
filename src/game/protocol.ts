import {
  PLAYER_FLAG_ALIVE,
  PLAYER_FLAG_CROUCH,
  PLAYER_FLAG_GROUNDED,
  PLAYER_FLAG_PROTECTED,
  PLAYER_FLAG_RELOAD,
  PLAYER_FLAG_SPRINT,
  type ClientInputFrame,
  type PlayerSnapshot,
  type ServerSnapshotPacket,
  type SkinId,
} from './types';
import { WEAPON_ID_TO_INDEX, WEAPON_INDEX_TO_ID } from './weapons';

// Binary packet opcodes (first byte of every binary WS frame)
export const OP_CLIENT_INPUT = 1;
export const OP_SERVER_SNAPSHOT = 10;

// Fixed binary sizes
const INPUT_PACKET_BYTES = 28; // 1 + 4 + 4 + 4 + 1 + 1 + 1 + 4 + 4 + 1 + 3 pad -> exact offsets below
const SNAP_HEADER_BYTES = 16;  // 1(op) + 1(count) + 2(aScore) + 2(bScore) + 2(timeRem) + 4(tick) + 4(serverTimeMod)
const SNAP_PLAYER_BYTES = 44;  // exact per-player stride

const SKIN_LIST: SkinId[] = ['carbon', 'khaki', 'cobalt', 'amber', 'damascus', 'glacier'];

// Reusable client-side output buffer to guarantee zero per-frame allocations
const _inputOutBuf = new ArrayBuffer(INPUT_PACKET_BYTES);
const _inputOutView = new DataView(_inputOutBuf);

/**
 * Pack a ClientInputFrame into a compact 28-byte binary buffer (zero GC).
 * Layout:
 * 0:  uint8  opcode (1)
 * 1:  uint8  flags (bit0:crouch, bit1:sprint, bit2:jump, bit3:fire)
 * 2:  uint8  weaponIndex
 * 3:  int8   moveX (-127..127)
 * 4:  int8   moveZ (-127..127)
 * 5:  uint8  dtMs (1..50)
 * 6:  uint16 inputTick (mod 65536)
 * 8:  uint32 seq
 * 12: float32 clientTime (relative ms or performance.now mod 2^23)
 * 16: float32 yaw
 * 20: float32 pitch
 * 24: uint32 reserved/checksum
 */
export function encodeClientInput(frame: ClientInputFrame, outView?: DataView): ArrayBuffer {
  const view = outView ?? _inputOutView;
  let flags = 0;
  if (frame.crouch) flags |= 1 << 0;
  if (frame.sprint) flags |= 1 << 1;
  if (frame.jump) flags |= 1 << 2;
  if (frame.fire) flags |= 1 << 3;

  view.setUint8(0, OP_CLIENT_INPUT);
  view.setUint8(1, flags);
  view.setUint8(2, WEAPON_ID_TO_INDEX[frame.weapon] ?? 0);
  view.setInt8(3, Math.max(-127, Math.min(127, Math.round(frame.moveX * 127))));
  view.setInt8(4, Math.max(-127, Math.min(127, Math.round(frame.moveZ * 127))));
  view.setUint8(5, Math.max(1, Math.min(50, Math.round(frame.dt * 1000))));
  view.setUint16(6, frame.inputTick & 0xffff, true);
  view.setUint32(8, frame.seq >>> 0, true);
  view.setFloat32(12, frame.clientTime, true);
  view.setFloat32(16, frame.yaw, true);
  view.setFloat32(20, frame.pitch, true);
  view.setUint32(24, 0, true);
  return view.buffer as ArrayBuffer;
}

export function decodeClientInput(data: ArrayBuffer | Uint8Array): ClientInputFrame | null {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (u8.byteLength < INPUT_PACKET_BYTES || u8[0] !== OP_CLIENT_INPUT) return null;
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const flags = view.getUint8(1);
  const weaponIdx = view.getUint8(2);
  return {
    crouch: (flags & (1 << 0)) !== 0,
    sprint: (flags & (1 << 1)) !== 0,
    jump: (flags & (1 << 2)) !== 0,
    fire: (flags & (1 << 3)) !== 0,
    weapon: WEAPON_INDEX_TO_ID[weaponIdx] ?? 'rifle',
    moveX: view.getInt8(3) / 127,
    moveZ: view.getInt8(4) / 127,
    dt: view.getUint8(5) / 1000,
    inputTick: view.getUint16(6, true),
    seq: view.getUint32(8, true),
    clientTime: view.getFloat32(12, true),
    yaw: view.getFloat32(16, true),
    pitch: view.getFloat32(20, true),
  };
}

/**
 * Encode an authoritative ServerSnapshotPacket to a compact binary frame.
 * Header (16B) + N * 44B per player (id mapped via numeric short index table or caller metadata).
 * Layout per player (44B):
 *  0: uint8  slotIndex (0..255 maps to room player id)
 *  1: uint8  flags (alive, crouch, sprint, reload, protected, grounded)
 *  2: uint8  weaponIdx (0..3) | (skinIdx << 4)
 *  3: uint8  hp (0..100)
 *  4: uint8  armor (0..100)
 *  5: uint8  ammo (0..255)
 *  6: uint16 reserve
 *  8: uint16 kills
 * 10: uint16 deaths
 * 12: uint16 headshots
 * 14: uint16 ping
 * 16: uint32 lastProcessedSeq
 * 20: float32 x
 * 24: float32 y
 * 28: float32 z
 * 32: int16 vx * 100
 * 34: int16 vy * 100
 * 36: int16 vz * 100
 * 38: int16 yaw * 1000
 * 40: int16 pitch * 1000
 * 42: uint8 respawnTenths (0..255 => 0.0..25.5s)
 * 43: uint8 hitFlashByte (0..255)
 */
export function encodeServerSnapshot(
  packet: ServerSnapshotPacket,
  slotById: Map<string, number>,
): Uint8Array {
  const count = Math.min(32, packet.players.length);
  const buf = new ArrayBuffer(SNAP_HEADER_BYTES + count * SNAP_PLAYER_BYTES);
  const view = new DataView(buf);

  view.setUint8(0, OP_SERVER_SNAPSHOT);
  view.setUint8(1, count);
  view.setUint16(2, Math.max(0, Math.min(65535, packet.alphaScore)), true);
  view.setUint16(4, Math.max(0, Math.min(65535, packet.betaScore)), true);
  view.setUint16(6, Math.max(0, Math.min(65535, Math.round(packet.timeRemaining * 10))), true);
  view.setUint32(8, packet.serverTick >>> 0, true);
  view.setFloat32(12, packet.serverTime, true);

  let off = SNAP_HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const p = packet.players[i];
    const slot = slotById.get(p.id) ?? i;
    let flags = 0;
    if (p.alive) flags |= PLAYER_FLAG_ALIVE;
    if (p.crouching) flags |= PLAYER_FLAG_CROUCH;
    if (p.sprinting) flags |= PLAYER_FLAG_SPRINT;
    if (p.reloading) flags |= PLAYER_FLAG_RELOAD;
    if (p.spawnProtected) flags |= PLAYER_FLAG_PROTECTED;
    if (p.grounded) flags |= PLAYER_FLAG_GROUNDED;

    const wIdx = WEAPON_ID_TO_INDEX[p.weapon] ?? 0;
    const sIdx = Math.max(0, SKIN_LIST.indexOf(p.skin));

    view.setUint8(off + 0, slot & 0xff);
    view.setUint8(off + 1, flags);
    view.setUint8(off + 2, (wIdx & 0x0f) | ((sIdx & 0x0f) << 4));
    view.setUint8(off + 3, Math.max(0, Math.min(100, Math.round(p.hp))));
    view.setUint8(off + 4, Math.max(0, Math.min(100, Math.round(p.armor))));
    view.setUint8(off + 5, Math.max(0, Math.min(255, Math.round(p.ammo))));
    view.setUint16(off + 6, Math.max(0, Math.min(65535, Math.round(p.reserve))), true);
    view.setUint16(off + 8, Math.max(0, Math.min(65535, p.kills)), true);
    view.setUint16(off + 10, Math.max(0, Math.min(65535, p.deaths)), true);
    view.setUint16(off + 12, Math.max(0, Math.min(65535, p.headshots)), true);
    view.setUint16(off + 14, Math.max(0, Math.min(999, Math.round(p.ping))), true);
    view.setUint32(off + 16, p.lastProcessedSeq >>> 0, true);
    view.setFloat32(off + 20, p.x, true);
    view.setFloat32(off + 24, p.y, true);
    view.setFloat32(off + 28, p.z, true);
    view.setInt16(off + 32, Math.max(-32000, Math.min(32000, Math.round(p.vx * 100))), true);
    view.setInt16(off + 34, Math.max(-32000, Math.min(32000, Math.round(p.vy * 100))), true);
    view.setInt16(off + 36, Math.max(-32000, Math.min(32000, Math.round(p.vz * 100))), true);
    view.setInt16(off + 38, Math.max(-32000, Math.min(32000, Math.round(p.yaw * 1000))), true);
    view.setInt16(off + 40, Math.max(-32000, Math.min(32000, Math.round(p.pitch * 1000))), true);
    view.setUint8(off + 42, Math.max(0, Math.min(255, Math.round(p.respawnIn * 10))));
    view.setUint8(off + 43, Math.max(0, Math.min(255, Math.round(p.hitFlash * 255))));
    off += SNAP_PLAYER_BYTES;
  }

  return new Uint8Array(buf);
}

export interface DecodedSnapshotPlayer {
  slot: number;
  alive: boolean;
  crouching: boolean;
  sprinting: boolean;
  reloading: boolean;
  spawnProtected: boolean;
  grounded: boolean;
  weapon: PlayerSnapshot['weapon'];
  skin: SkinId;
  hp: number;
  armor: number;
  ammo: number;
  reserve: number;
  kills: number;
  deaths: number;
  headshots: number;
  ping: number;
  lastProcessedSeq: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  respawnIn: number;
  hitFlash: number;
}

export interface DecodedServerSnapshot {
  serverTick: number;
  serverTime: number;
  alphaScore: number;
  betaScore: number;
  timeRemaining: number;
  players: DecodedSnapshotPlayer[];
}

export function decodeServerSnapshot(data: ArrayBuffer | Uint8Array): DecodedServerSnapshot | null {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (u8.byteLength < SNAP_HEADER_BYTES || u8[0] !== OP_SERVER_SNAPSHOT) return null;
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const count = view.getUint8(1);
  if (u8.byteLength < SNAP_HEADER_BYTES + count * SNAP_PLAYER_BYTES) return null;

  const players: DecodedSnapshotPlayer[] = [];
  let off = SNAP_HEADER_BYTES;
  for (let i = 0; i < count; i++) {
    const flags = view.getUint8(off + 1);
    const wsByte = view.getUint8(off + 2);
    const wIdx = wsByte & 0x0f;
    const sIdx = (wsByte >> 4) & 0x0f;

    players.push({
      slot: view.getUint8(off + 0),
      alive: (flags & PLAYER_FLAG_ALIVE) !== 0,
      crouching: (flags & PLAYER_FLAG_CROUCH) !== 0,
      sprinting: (flags & PLAYER_FLAG_SPRINT) !== 0,
      reloading: (flags & PLAYER_FLAG_RELOAD) !== 0,
      spawnProtected: (flags & PLAYER_FLAG_PROTECTED) !== 0,
      grounded: (flags & PLAYER_FLAG_GROUNDED) !== 0,
      weapon: WEAPON_INDEX_TO_ID[wIdx] ?? 'rifle',
      skin: SKIN_LIST[sIdx] ?? 'carbon',
      hp: view.getUint8(off + 3),
      armor: view.getUint8(off + 4),
      ammo: view.getUint8(off + 5),
      reserve: view.getUint16(off + 6, true),
      kills: view.getUint16(off + 8, true),
      deaths: view.getUint16(off + 10, true),
      headshots: view.getUint16(off + 12, true),
      ping: view.getUint16(off + 14, true),
      lastProcessedSeq: view.getUint32(off + 16, true),
      x: view.getFloat32(off + 20, true),
      y: view.getFloat32(off + 24, true),
      z: view.getFloat32(off + 28, true),
      vx: view.getInt16(off + 32, true) / 100,
      vy: view.getInt16(off + 34, true) / 100,
      vz: view.getInt16(off + 36, true) / 100,
      yaw: view.getInt16(off + 38, true) / 1000,
      pitch: view.getInt16(off + 40, true) / 1000,
      respawnIn: view.getUint8(off + 42) / 10,
      hitFlash: view.getUint8(off + 43) / 255,
    });
    off += SNAP_PLAYER_BYTES;
  }

  return {
    serverTick: view.getUint32(8, true),
    serverTime: view.getFloat32(12, true),
    alphaScore: view.getUint16(2, true),
    betaScore: view.getUint16(4, true),
    timeRemaining: view.getUint16(6, true) / 10,
    players,
  };
}
