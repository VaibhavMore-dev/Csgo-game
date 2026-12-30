import React, { useEffect, useState } from 'react';
import { Check, Copy, Mic, MicOff, Play, RefreshCw, Users, X } from 'lucide-react';
import type {
  GameMode,
  LobbyPlayer,
  MapDefinition,
  RoomSummary,
  Team,
} from '../game/types';

interface MultiplayerModalProps {
  open: boolean;
  onClose: () => void;
  playerName: string;
  onNameChange: (name: string) => void;
  maps: MapDefinition[];
  currentRoom: RoomSummary | null;
  hostId: string | null;
  clientId: string | null;
  players: LobbyPlayer[];
  roundTarget: number;
  roomError: string | null;
  connected: boolean;
  voiceActive: boolean;
  voiceMuted: boolean;
  voiceError: string | null;
  onCreateRoom: (opts: {
    roomName: string;
    mapId: string;
    mode: GameMode;
    roundTarget: number;
  }) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onQuickMatch: (mapId: string) => void;
  onUpdateConfig: (cfg: { mapId?: string; mode?: GameMode; roundTarget?: number }) => void;
  onSetTeam: (team: Team) => void;
  onStartRoomMatch: () => void;
  onToggleVoice: () => void;
  onToggleVoiceMute: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  onClose,
  playerName,
  onNameChange,
  maps,
  currentRoom,
  hostId,
  clientId,
  players,
  roundTarget,
  roomError,
  connected,
  voiceActive,
  voiceMuted,
  voiceError,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onQuickMatch,
  onUpdateConfig,
  onSetTeam,
  onStartRoomMatch,
  onToggleVoice,
  onToggleVoiceMute,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [mapId, setMapId] = useState(maps[0]?.id ?? 'crossfire-sector');
  const [target, setTarget] = useState(20);
  const [publicRooms, setPublicRooms] = useState<RoomSummary[]>([]);
  const [copied, setCopied] = useState(false);

  const loadRooms = async () => {
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms: RoomSummary[] };
        setPublicRooms(data.rooms || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!open) return;
    loadRooms();
    const timer = window.setInterval(loadRooms, 3500);
    return () => window.clearInterval(timer);
  }, [open]);

  if (!open) return null;

  const isHost = Boolean(currentRoom && clientId && hostId === clientId);
  const inviteUrl = currentRoom
    ? `${window.location.origin}${window.location.pathname}?room=${currentRoom.code}`
    : '';

  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#080a0d]/84"
      data-ui="true"
      role="dialog"
      aria-modal="true"
      aria-label="Multiplayer Lobby"
    >
      <div className="w-full max-w-2xl bg-[#111419] border border-white/15 text-[#f4f1ea] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-[#D92626]" />
            <h2 className="font-display text-2xl font-bold tracking-wide">PvP Lobby</h2>
            <span className="text-xs text-[#9e9a92]">
              · {connected ? '60Hz Authoritative' : 'Reconnecting'}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close multiplayer lobby"
            onClick={onClose}
            className="p-1.5 text-[#9e9a92] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-6">
          {roomError && (
            <div className="px-3.5 py-2 bg-[#4a1818] border border-[#D92626]/60 text-xs text-[#f6d6d2]">
              {roomError}
            </div>
          )}

          {!currentRoom ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#f4f1ea]">Host Private PvP Room</h3>
                <div>
                  <label htmlFor="mp-name" className="block text-xs text-[#9e9a92] mb-1">
                    Callsign
                  </label>
                  <input
                    id="mp-name"
                    type="text"
                    maxLength={20}
                    value={playerName}
                    onChange={(e) => onNameChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#0b0d10] border border-white/15 focus:outline-none focus:border-[#D92626]"
                  />
                </div>
                <div>
                  <label htmlFor="mp-map" className="block text-xs text-[#9e9a92] mb-1">
                    Arena
                  </label>
                  <select
                    id="mp-map"
                    value={mapId}
                    onChange={(e) => setMapId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm bg-[#0b0d10] border border-white/15 focus:outline-none focus:border-[#D92626]"
                  >
                    {maps.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-between text-xs text-[#9e9a92]">
                  <span>Score Limit (First to)</span>
                  <input
                    type="number"
                    min={5}
                    max={50}
                    value={target}
                    onChange={(e) => setTarget(Math.max(5, Math.min(50, Number(e.target.value) || 20)))}
                    className="w-16 px-2 py-1 text-right font-mono bg-[#0b0d10] border border-white/15 text-[#f4f1ea]"
                  />
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() =>
                      onCreateRoom({
                        roomName: `${playerName || 'Operator'}'s Arena`,
                        mapId,
                        mode: 'tdm',
                        roundTarget: target,
                      })
                    }
                    className="flex-1 px-4 py-2.5 bg-[#D92626] hover:bg-[#e53535] disabled:opacity-45 text-white font-semibold text-sm cursor-pointer transition-colors"
                  >
                    Create Room
                  </button>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => onQuickMatch(mapId)}
                    className="px-4 py-2.5 bg-[#1b2028] hover:bg-[#252c37] disabled:opacity-45 border border-white/15 text-sm font-medium cursor-pointer transition-colors"
                  >
                    Quick Join
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#f4f1ea]">Join Friend by Code</h3>
                <p className="text-xs text-[#9e9a92] leading-relaxed">
                  Strictly human PvP matches (up to 10 players per room). Enter your friend&apos;s room code or open their invite link.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="AB42K"
                    aria-label="Room code"
                    className="flex-1 px-3 py-2 font-mono text-sm tracking-widest uppercase bg-[#0b0d10] border border-white/15 focus:outline-none focus:border-[#D92626]"
                  />
                  <button
                    type="button"
                    disabled={!connected || joinCode.trim().length < 4}
                    onClick={() => onJoinRoom(joinCode)}
                    className="px-4 py-2 bg-[#f4f1ea] hover:bg-white disabled:opacity-40 text-[#111317] font-semibold text-sm cursor-pointer"
                  >
                    Join
                  </button>
                </div>

                <div className="pt-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs text-[#9e9a92]">Active Server Rooms</span>
                    <button
                      type="button"
                      onClick={loadRooms}
                      className="inline-flex items-center gap-1 text-xs text-[#c4bdb0] hover:text-white cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> Refresh
                    </button>
                  </div>
                  {publicRooms.length === 0 ? (
                    <div className="text-xs text-[#7a808a] py-3 border-t border-white/10">
                      No active rooms yet. Create one to play with friends.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10 border-t border-white/10">
                      {publicRooms.map((r) => (
                        <div key={r.code} className="flex items-center justify-between py-2 text-xs">
                          <div>
                            <div className="font-medium text-[#f4f1ea]">{r.name}</div>
                            <div className="text-[#8e96a3]">
                              {r.mapName} · {r.playerCount}/{r.maxPlayers} · {r.code}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onJoinRoom(r.code)}
                            className="px-2.5 py-1 bg-[#1b2028] hover:bg-[#252c37] border border-white/15 cursor-pointer"
                          >
                            Join
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div>
                  <div className="text-xs text-[#9e9a92]">Room Code</div>
                  <div className="font-mono text-3xl font-semibold tracking-widest text-[#D92626]">
                    {currentRoom.code}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={copyInvite}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-[#1b2028] hover:bg-[#252c37] border border-white/15 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#6ec29a]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Invite Link Copied' : 'Copy Invite Link'}
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="px-3 py-2 text-xs text-[#d9a7a0] hover:text-white border border-white/15 cursor-pointer"
                  >
                    Leave
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(['alpha', 'beta'] as Team[]).map((team) => {
                  const list = players.filter((p) => p.team === team);
                  return (
                    <div key={team} className="bg-[#0b0d10] border border-white/10 p-3.5">
                      <div className="flex items-center justify-between mb-2">
                        <span
                          className={`text-xs font-semibold uppercase tracking-wide ${
                            team === 'alpha' ? 'text-[#6ab6e8]' : 'text-[#e05b4f]'
                          }`}
                        >
                          Team {team === 'alpha' ? 'Alpha' : 'Beta'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSetTeam(team)}
                          className="text-[11px] text-[#b8b1a3] hover:text-white underline cursor-pointer"
                        >
                          Switch
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {list.length === 0 ? (
                          <div className="text-xs text-[#6e747e]">Open slot (human player)</div>
                        ) : (
                          list.map((p) => (
                            <div key={p.id} className="flex items-center justify-between text-xs py-1">
                              <span>
                                {p.name}
                                {p.isHost ? ' (Host)' : ''}
                              </span>
                              <span className="font-mono text-[#8e96a3] tabular-nums">{p.ping} ms</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {isHost && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-[#9e9a92] mb-1">Arena</label>
                    <select
                      value={currentRoom.mapId}
                      onChange={(e) => onUpdateConfig({ mapId: e.target.value })}
                      className="w-full px-2 py-1.5 text-xs bg-[#0b0d10] border border-white/15"
                    >
                      {maps.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9e9a92] mb-1">Score Limit</label>
                    <input
                      type="number"
                      min={5}
                      max={50}
                      value={roundTarget}
                      onChange={(e) =>
                        onUpdateConfig({ roundTarget: Math.max(5, Math.min(50, Number(e.target.value) || 20)) })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono bg-[#0b0d10] border border-white/15"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleVoice}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border cursor-pointer ${
                      voiceActive
                        ? 'bg-[#214736] border-[#61ba91]/60 text-[#eefaf4]'
                        : 'bg-[#1b2028] border-white/15 text-[#d9d3c6]'
                    }`}
                  >
                    {voiceActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    {voiceActive ? 'Voice Active' : 'Enable Voice'}
                  </button>
                  {voiceActive && (
                    <button
                      type="button"
                      onClick={onToggleVoiceMute}
                      className="px-2.5 py-1.5 text-xs bg-[#1b2028] border border-white/15 cursor-pointer"
                    >
                      {voiceMuted ? 'Unmute Mic' : 'Mute Mic'}
                    </button>
                  )}
                  {voiceError && <span className="text-xs text-[#e88a7d]">{voiceError}</span>}
                </div>

                {isHost ? (
                  <button
                    type="button"
                    onClick={onStartRoomMatch}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#D92626] hover:bg-[#e53535] text-white font-semibold text-sm cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Launch Match
                  </button>
                ) : (
                  <span className="text-xs text-[#9e9a92]">Waiting for host to launch...</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
