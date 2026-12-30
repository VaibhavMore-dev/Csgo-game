import type {
  BombStatus,
  ClientInputFrame,
  GameMode,
  KillFeedEntry,
  LobbyPlayer,
  MapDefinition,
  RoomSummary,
  RoundPhase,
  SkinId,
  Team,
  UtilityId,
  WeaponId,
} from './types';
import type { BuyItemId } from './economy';
import {
  decodeServerSnapshot,
  encodeClientInput,
  type DecodedServerSnapshot,
} from './protocol';

export interface RosterEntry {
  id: string;
  slot: number;
  name: string;
  team: Team;
  skin: SkinId;
}

export interface RoomUpdateMessage {
  room: RoomSummary;
  hostId: string;
  roundTarget: number;
  players: LobbyPlayer[];
  roster: RosterEntry[];
  scores: { alpha: number; beta: number };
  customMap: MapDefinition | null;
}

export interface EconomyUpdateMessage {
  cash: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  ownedWeapons: WeaponId[];
  utilities: Record<UtilityId, number>;
  equippedWeapon?: WeaponId;
  inBuyZone?: boolean;
  cashByPlayer?: Record<string, number>;
}

export interface RoundUpdateMessage {
  roundNumber: number;
  roundPhase: RoundPhase;
  phaseTimeRemaining: number;
  scores: { alpha: number; beta: number };
  banner?: string;
  winner?: Team;
  reason?: string;
  swappedSides?: boolean;
}

export interface BombUpdateMessage {
  status: BombStatus;
  site: 'A' | 'B' | null;
  x: number;
  y: number;
  z: number;
  fuseRemaining: number;
  carrierId: string | null;
  plantProgress: number;
  defuseProgress: number;
  defuserId: string | null;
}

export interface NetworkCallbacks {
  onWelcome?: (id: string, tickRate: number, serverTime: number) => void;
  onRoomUpdate?: (update: RoomUpdateMessage) => void;
  onRoomError?: (message: string) => void;
  onRoomLeft?: () => void;
  onMatchStart?: (payload: {
    roomCode?: string;
    mapId: string;
    mode: GameMode;
    roundTarget: number;
    hostId: string;
    roster: RosterEntry[];
    customMap: MapDefinition | null;
  }) => void;
  onMatchEnd?: (payload: {
    scores: { alpha: number; beta: number };
    winningTeam: Team;
    durationSec: number;
    mapName: string;
    stats: Array<{
      id: string;
      name: string;
      team: Team;
      kills: number;
      deaths: number;
      headshots: number;
      damageDealt: number;
    }>;
  }) => void;
  onSnapshot?: (snapshot: DecodedServerSnapshot) => void;
  onShotFx?: (payload: {
    shooterId: string;
    weapon: WeaponId;
    origin: [number, number, number];
    hitPoint: [number, number, number];
    normal: [number, number, number];
    material: string;
    seq: number;
  }) => void;
  onShotImpact?: (payload: {
    hitPoint: [number, number, number];
    normal: [number, number, number];
    material: string;
  }) => void;
  onHitConfirm?: (payload: {
    targetId: string;
    damage: number;
    headshot: boolean;
    kill: boolean;
    wallbang?: boolean;
    throughSmoke?: boolean;
    hitPoint: [number, number, number];
  }) => void;
  onPlayerHurt?: (payload: {
    attackerId: string;
    damage: number;
    headshot: boolean;
    from: [number, number, number];
  }) => void;
  onMatchKill?: (payload: {
    entry: KillFeedEntry;
    scores: { alpha: number; beta: number };
    victimId: string;
  }) => void;
  onEconomyUpdate?: (payload: EconomyUpdateMessage) => void;
  onRoundUpdate?: (payload: RoundUpdateMessage) => void;
  onBombUpdate?: (payload: BombUpdateMessage) => void;
  onBombBeep?: (payload: { intervalSec: number; urgent: boolean }) => void;
  onGlassShatter?: (payload: { id: string; x: number; y: number; z: number }) => void;
  onUtilSpawn?: (payload: {
    id: string;
    kind: UtilityId;
    origin: [number, number, number];
    vel: [number, number, number];
    ownerId: string;
  }) => void;
  onUtilDetonate?: (payload: {
    id: string;
    kind: UtilityId;
    x: number;
    y: number;
    z: number;
    radius: number;
    durationSec: number;
    extinguished?: boolean;
  }) => void;
  onFlashApply?: (payload: { intensity: number; durationSec: number }) => void;
  onWeaponDrop?: (payload: { id: string; weapon: WeaponId; x: number; y: number; z: number }) => void;
  onWeaponPickup?: (payload: { id: string; playerId: string; weapon: WeaponId }) => void;
  onBuyError?: (message: string) => void;
  onPeerJoined?: (peerId: string, name: string, team: Team, slot: number) => void;
  onPeerLeft?: (peerId: string) => void;
  onVoiceSignal?: (fromId: string, signal: unknown) => void;
  onVoiceSpeaking?: (peerId: string, speaking: boolean) => void;
  onStatusChange?: (connected: boolean, ping: number) => void;
}

export class GameNetworkClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private closedManually = false;
  public clientId: string | null = null;
  public connected = false;
  public ping = 0;
  /** Estimated clock offset: serverTime ≈ Date.now() + serverTimeOffsetMs */
  public serverTimeOffsetMs = 0;
  public callbacks: NetworkCallbacks = {};

  connect() {
    this.closedManually = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    try {
      const ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.callbacks.onStatusChange?.(true, this.ping);
        this.startPingLoop();
        // Immediate initial RTT sync
        this.send({ type: 'ping', ts: Date.now(), rtt: this.ping });
      };

      ws.onmessage = (ev) => {
        // Fast binary snapshot path (60Hz)
        if (ev.data instanceof ArrayBuffer) {
          const snap = decodeServerSnapshot(ev.data);
          if (snap) this.callbacks.onSnapshot?.(snap);
          return;
        }

        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(msg.type || '');
        if (type === 'welcome') {
          this.clientId = String(msg.id);
          const sTime = Number(msg.serverTime);
          if (Number.isFinite(sTime)) {
            this.serverTimeOffsetMs = sTime - Date.now();
          }
          this.callbacks.onWelcome?.(this.clientId, Number(msg.tickRate) || 60, sTime || Date.now());
        } else if (type === 'pong') {
          const now = Date.now();
          const sent = Number(msg.ts) || now;
          const rtt = Math.max(1, Math.round(now - sent));
          this.ping = this.ping > 0 ? Math.round(this.ping * 0.65 + rtt * 0.35) : rtt;
          const sTime = Number(msg.serverTime);
          if (Number.isFinite(sTime)) {
            const estOffset = sTime + rtt * 0.5 - now;
            this.serverTimeOffsetMs = this.serverTimeOffsetMs * 0.75 + estOffset * 0.25;
          }
          this.callbacks.onStatusChange?.(true, this.ping);
        } else if (type === 'room:update') {
          this.callbacks.onRoomUpdate?.(msg as unknown as RoomUpdateMessage);
        } else if (type === 'room:error') {
          this.callbacks.onRoomError?.(String(msg.message || 'Room error'));
        } else if (type === 'room:left') {
          this.callbacks.onRoomLeft?.();
        } else if (type === 'match:start') {
          this.callbacks.onMatchStart?.(msg as never);
        } else if (type === 'match:end') {
          this.callbacks.onMatchEnd?.(msg as never);
        } else if (type === 'shot:fx') {
          this.callbacks.onShotFx?.(msg as never);
        } else if (type === 'shot:impact') {
          this.callbacks.onShotImpact?.(msg as never);
        } else if (type === 'hit:confirm') {
          this.callbacks.onHitConfirm?.(msg as never);
        } else if (type === 'player:hurt') {
          this.callbacks.onPlayerHurt?.(msg as never);
        } else if (type === 'match:kill') {
          this.callbacks.onMatchKill?.(msg as never);
        } else if (type === 'economy:update') {
          this.callbacks.onEconomyUpdate?.(msg as never);
        } else if (type === 'round:update') {
          this.callbacks.onRoundUpdate?.(msg as never);
        } else if (type === 'bomb:update') {
          this.callbacks.onBombUpdate?.(msg as never);
        } else if (type === 'bomb:beep') {
          this.callbacks.onBombBeep?.(msg as never);
        } else if (type === 'glass:shatter') {
          this.callbacks.onGlassShatter?.(msg as never);
        } else if (type === 'util:spawn') {
          this.callbacks.onUtilSpawn?.(msg as never);
        } else if (type === 'util:detonate') {
          this.callbacks.onUtilDetonate?.(msg as never);
        } else if (type === 'flash:apply') {
          this.callbacks.onFlashApply?.(msg as never);
        } else if (type === 'weapon:drop') {
          this.callbacks.onWeaponDrop?.(msg as never);
        } else if (type === 'weapon:pickup') {
          this.callbacks.onWeaponPickup?.(msg as never);
        } else if (type === 'buy:error') {
          this.callbacks.onBuyError?.(String(msg.message || 'Purchase failed'));
        } else if (type === 'peer:joined') {
          this.callbacks.onPeerJoined?.(
            String(msg.peerId),
            String(msg.name || 'Operator'),
            msg.team === 'beta' ? 'beta' : 'alpha',
            Number(msg.slot) || 0,
          );
        } else if (type === 'peer:left') {
          this.callbacks.onPeerLeft?.(String(msg.peerId));
        } else if (type === 'voice:signal') {
          this.callbacks.onVoiceSignal?.(String(msg.fromId), msg.signal);
        } else if (type === 'voice:speaking') {
          this.callbacks.onVoiceSpeaking?.(String(msg.peerId), Boolean(msg.speaking));
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.ws = null;
        this.stopPingLoop();
        this.callbacks.onStatusChange?.(false, 0);
        if (!this.closedManually) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
        }
      };

      ws.onerror = () => {
        // Handled cleanly in onclose
      };
    } catch {
      this.connected = false;
    }
  }

  private startPingLoop() {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', ts: Date.now(), rtt: this.ping });
    }, 1500);
  }

  private stopPingLoop() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  /** Zero-GC binary input frame transmission. */
  sendBinaryInput(frame: ClientInputFrame) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(encodeClientInput(frame));
    }
  }

  sendShot(seq: number, renderTime: number, yaw: number, pitch: number, weapon: WeaponId) {
    this.send({ type: 'shot', seq, renderTime, yaw, pitch, weapon });
  }

  sendReload() {
    this.send({ type: 'weapon:reload' });
  }

  sendSelectWeapon(weapon: WeaponId) {
    this.send({ type: 'weapon:select', weapon });
  }

  buyItem(item: BuyItemId) {
    this.send({ type: 'buy:item', item });
  }

  dropWeapon() {
    this.send({ type: 'weapon:drop' });
  }

  throwUtility(kind: UtilityId, yaw: number, pitch: number) {
    this.send({ type: 'util:throw', kind, yaw, pitch });
  }

  bombPlant(active: boolean) {
    this.send({ type: 'bomb:plant', active });
  }

  bombDefuse(active: boolean) {
    this.send({ type: 'bomb:defuse', active });
  }

  createRoom(opts: {
    name: string;
    roomName?: string;
    mapId: string;
    skin: SkinId;
    mode: GameMode;
    roundTarget: number;
  }) {
    this.send({ type: 'room:create', ...opts });
  }

  joinRoom(code: string, name: string, skin: SkinId) {
    this.send({ type: 'room:join', code, name, skin });
  }

  leaveRoom() {
    this.send({ type: 'room:leave' });
  }

  joinMatchmaking(name: string, skin: SkinId, mapId: string, mode: GameMode = 'competitive') {
    this.send({ type: 'matchmaking:join', name, skin, mapId, mode });
  }

  updateRoomConfig(cfg: { mapId?: string; mode?: GameMode; roundTarget?: number }) {
    this.send({ type: 'room:config', ...cfg });
  }

  setTeam(team: Team) {
    this.send({ type: 'room:team', team });
  }

  startMatch() {
    this.send({ type: 'match:start' });
  }

  sendVoiceSignal(targetId: string, signal: unknown) {
    this.send({ type: 'voice:signal', targetId, signal });
  }

  sendVoiceSpeaking(speaking: boolean) {
    this.send({ type: 'voice:speaking', speaking });
  }

  get estimatedServerTime(): number {
    return Date.now() + this.serverTimeOffsetMs;
  }

  dispose() {
    this.closedManually = true;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
