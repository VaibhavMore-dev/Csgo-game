import React, { useEffect, useState } from 'react';
import { Crosshair, Play, RefreshCw, Shield, SlidersHorizontal, Users } from 'lucide-react';
import type { MapDefinition, RoomSummary } from '../game/types';
import { applyGraphicsPreset, type GameSettings, type GraphicsPreset } from '../game/settings';

interface TitleScreenProps {
  selectedMap: MapDefinition;
  playerName: string;
  settings: GameSettings;
  onNameChange: (name: string) => void;
  onUpdateSettings: (next: GameSettings) => void;
  onStartCompetitive: () => void;
  onStartDeathmatch: () => void;
  onOpenMultiplayer: () => void;
  onJoinByCode: (code: string) => void;
  onOpenArmory: (tab: 'skins' | 'maps' | 'leaderboard' | 'graphics') => void;
  onOpenSettings: () => void;
  onlineConnected: boolean;
  onlinePlayers: number;
  ping: number;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

type HomeTab = 'play' | 'browser';

export const TitleScreen: React.FC<TitleScreenProps> = ({
  selectedMap,
  playerName,
  settings,
  onNameChange,
  onUpdateSettings,
  onStartCompetitive,
  onStartDeathmatch,
  onOpenMultiplayer,
  onJoinByCode,
  onOpenArmory,
  onOpenSettings,
  onlineConnected,
  onlinePlayers,
  ping,
  onUiHover,
  onUiClick,
}) => {
  const [homeTab, setHomeTab] = useState<HomeTab>('play');
  const [joinCode, setJoinCode] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  const fetchRooms = () => {
    setLoadingRooms(true);
    fetch('/api/rooms')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { rooms?: RoomSummary[] } | null) => {
        if (data?.rooms) setRooms(data.rooms);
      })
      .catch(() => {})
      .finally(() => setLoadingRooms(false));
  };

  useEffect(() => {
    if (homeTab === 'browser') {
      fetchRooms();
    }
  }, [homeTab]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length >= 4) {
      onUiClick?.();
      onJoinByCode(cleaned);
    }
  };

  const presetItems: Array<{ id: GraphicsPreset; label: string }> = [
    { id: 'low', label: 'LOW' },
    { id: 'high', label: 'HIGH' },
    { id: 'ultra_rt', label: 'ULTRA RT' },
  ];

  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none select-none"
      style={{
        background:
          'linear-gradient(100deg, rgba(8,10,13,0.82) 0%, rgba(8,10,13,0.42) 38%, rgba(8,10,13,0.06) 68%, rgba(8,10,13,0.34) 100%)',
      }}
    >
      {/* Top Minimal Tactical Navigation Bar */}
      <header className="flex items-center justify-between px-8 pt-5 pb-3 border-b border-white/10 bg-[#0b0d11]/55 pointer-events-auto" data-ui="true">
        <div className="flex items-center gap-7">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-5 bg-[#D92626]" aria-hidden="true" />
            <span className="font-display-tight text-2xl font-extrabold tracking-[0.1em] uppercase text-[#f4f1ea]">
              BREACHLINE
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-1" aria-label="Main navigation">
            <button
              type="button"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick?.();
                setHomeTab('play');
              }}
              className={`px-3.5 py-1.5 text-xs font-display-tight font-bold tracking-[0.14em] uppercase border-b-2 transition-colors cursor-pointer ${
                homeTab === 'play'
                  ? 'border-[#D92626] text-white'
                  : 'border-transparent text-[#9ea3ab] hover:text-white'
              }`}
            >
              Play
            </button>
            <button
              type="button"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick?.();
                setHomeTab('browser');
              }}
              className={`px-3.5 py-1.5 text-xs font-display-tight font-bold tracking-[0.14em] uppercase border-b-2 transition-colors cursor-pointer ${
                homeTab === 'browser'
                  ? 'border-[#D92626] text-white'
                  : 'border-transparent text-[#9ea3ab] hover:text-white'
              }`}
            >
              Server Browser
            </button>
            <button
              type="button"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick?.();
                onOpenArmory('skins');
              }}
              className="px-3.5 py-1.5 text-xs font-display-tight font-bold tracking-[0.14em] uppercase border-b-2 border-transparent text-[#9ea3ab] hover:text-white transition-colors cursor-pointer"
            >
              Loadout Inspect
            </button>
            <button
              type="button"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick?.();
                onOpenSettings();
              }}
              className="px-3.5 py-1.5 text-xs font-display-tight font-bold tracking-[0.14em] uppercase border-b-2 border-transparent text-[#9ea3ab] hover:text-white transition-colors cursor-pointer"
            >
              Settings
            </button>
          </nav>
        </div>

        {/* Live Region / RTT / Online Count */}
        <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums text-[#cfd3d9]">
          <span className="hidden sm:inline text-[#9ea3ab]">{selectedMap.name}</span>
          <span className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 ${onlineConnected ? 'bg-[#3bd46b]' : 'bg-[#d9a126]'}`}
              aria-hidden="true"
            />
            {onlineConnected ? `${Math.max(1, onlinePlayers)} Online` : 'Connecting'}
          </span>
          <span className="text-[#9ea3ab]">{ping > 0 ? `${ping}ms` : '--'}</span>
          <button
            type="button"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick?.();
              onOpenArmory('leaderboard');
            }}
            className="hidden sm:inline text-[#e5e7eb] hover:text-[#D92626] transition-colors cursor-pointer uppercase tracking-wider"
          >
            Ranks
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      {homeTab === 'browser' ? (
        <div className="flex-1 flex items-center justify-center px-8 py-6 pointer-events-auto" data-ui="true">
          <div className="w-full max-w-4xl tac-panel p-5 text-[#f4f1ea]">
            <div className="flex items-center justify-between pb-3 border-b border-white/12">
              <div>
                <h2 className="font-display-tight text-2xl font-extrabold uppercase tracking-wider">
                  Live PvP Server Browser
                </h2>
                <p className="text-xs text-[#9ea3ab]">
                  Authoritative 60Hz human-only match instances — zero bots
                </p>
              </div>
              <button
                type="button"
                onClick={fetchRooms}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-white/15 hover:border-[#D92626] text-xs font-mono cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {rooms.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="text-sm text-[#c4c8cf]">No active custom lobbies right now.</div>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onOpenMultiplayer();
                  }}
                  className="tac-btn tac-btn-primary px-6 py-2.5 text-xs font-bold uppercase tracking-wider"
                >
                  <span className="tac-btn-label">Host New Room</span>
                </button>
              </div>
            ) : (
              <div className="mt-3 divide-y divide-white/8 max-h-[50vh] overflow-y-auto">
                {rooms.map((rm) => (
                  <div
                    key={rm.code}
                    className="flex items-center justify-between py-2.5 px-2 hover:bg-white/4 text-xs"
                  >
                    <div className="flex items-center gap-4">
                      <span className="font-mono font-bold text-[#D92626] w-16">{rm.code}</span>
                      <div>
                        <div className="font-semibold text-[#f4f1ea]">{rm.name}</div>
                        <div className="text-[11px] text-[#9ea3ab]">
                          {rm.mapName} · {rm.mode.toUpperCase()} · {rm.tickRate}Hz
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono tabular-nums text-[#cfd3d9]">
                        {rm.playerCount}/{rm.maxPlayers}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onUiClick?.();
                          onJoinByCode(rm.code);
                        }}
                        className="px-4 py-1.5 bg-[#D92626] hover:bg-[#e83434] text-white font-display-tight font-bold tracking-wider uppercase cursor-pointer"
                      >
                        Join
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-end px-8 md:px-12 pb-8">
          {/* Bottom Hero Grid: Left CTA Stack + Right Operator / Graphics Card */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            {/* Left-Bottom Heavyweight Chamfered CTA Stack */}
            <div className="max-w-md w-full pointer-events-auto" data-ui="true">
              <div className="mb-4">
                <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.22em] text-[#ff5a52] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] mb-1">
                  Tactical Competitive FPS · 60Hz Authoritative
                </div>
                <h1 className="font-display-tight text-6xl md:text-7xl font-extrabold uppercase text-[#f4f1ea] leading-[0.88] drop-shadow-lg">
                  BREACHLINE
                </h1>
                <p className="text-sm text-[#d4d7dd]/90 mt-2 max-w-[38ch] leading-snug">
                  5v5 Bomb Defusal & Deathmatch. Human PvP only. Zero recoil. Live ray-traced reflections.
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  data-start="true"
                  onMouseEnter={onUiHover}
                  onClick={() => {
                    onUiClick?.();
                    onStartCompetitive();
                  }}
                  className="tac-btn tac-btn-primary w-full px-6 py-3.5 text-left"
                >
                  <span className="tac-btn-label flex items-center justify-between w-full">
                    <span className="flex items-center gap-3 font-display-tight text-xl font-extrabold tracking-wider uppercase">
                      <Play className="w-4 h-4 fill-current" />
                      Quick Match (5v5 Comp)
                    </span>
                    <span className="text-[10px] font-mono tracking-widest opacity-85">MR8 · C4</span>
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onMouseEnter={onUiHover}
                    onClick={() => {
                      onUiClick?.();
                      onStartDeathmatch();
                    }}
                    className="tac-btn tac-btn-secondary px-4 py-2.5 text-left"
                  >
                    <span className="tac-btn-label flex items-center gap-2 font-display-tight text-base font-bold tracking-wider uppercase">
                      <Crosshair className="w-3.5 h-3.5 text-[#D92626]" />
                      Deathmatch
                    </span>
                  </button>
                  <button
                    type="button"
                    onMouseEnter={onUiHover}
                    onClick={() => {
                      onUiClick?.();
                      onOpenMultiplayer();
                    }}
                    className="tac-btn tac-btn-secondary px-4 py-2.5 text-left"
                  >
                    <span className="tac-btn-label flex items-center gap-2 font-display-tight text-base font-bold tracking-wider uppercase">
                      <Users className="w-3.5 h-3.5 text-[#6ab6e8]" />
                      Private Room
                    </span>
                  </button>
                </div>

                {/* Inline Join By Code */}
                <form onSubmit={handleJoinSubmit} className="flex items-center gap-2 pt-0.5">
                  <input
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ROOM CODE"
                    aria-label="Join room by code"
                    className="flex-1 px-3 py-2 bg-[#0d0f14]/90 border border-white/15 focus:border-[#D92626] outline-none font-mono text-xs tracking-widest uppercase text-white"
                  />
                  <button
                    type="submit"
                    onMouseEnter={onUiHover}
                    className="px-5 py-2 bg-[#1a1d24]/92 hover:bg-[#252933] border border-white/18 text-xs font-display-tight font-bold uppercase tracking-wider text-white cursor-pointer transition-colors"
                  >
                    Join
                  </button>
                </form>
              </div>
            </div>

            {/* Bottom-Right Compact Operator & Live Graphics Tier Card */}
            <div className="tac-panel p-4 w-full lg:w-[320px] space-y-3 pointer-events-auto" data-ui="true">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#D92626]" />
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#9ea3ab]">
                    Operator Profile
                  </span>
                </div>
                <button
                  type="button"
                  onMouseEnter={onUiHover}
                  onClick={() => {
                    onUiClick?.();
                    onOpenArmory('maps');
                  }}
                  className="flex items-center gap-1 text-[10px] font-mono uppercase text-[#c4c8cf] hover:text-white cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  Maps
                </button>
              </div>

              <input
                type="text"
                maxLength={20}
                value={playerName}
                onChange={(e) => onNameChange(e.target.value)}
                placeholder="Callsign"
                aria-label="Operator callsign"
                className="w-full px-3 py-1.5 bg-[#090b0f]/95 border border-white/15 focus:border-[#D92626] outline-none text-sm font-semibold text-white"
              />

              {/* Live Graphics Tier Quick-Switch (reflects immediately on live 3D MRAP scene!) */}
              <div className="space-y-1.5 pt-1 border-t border-white/10">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[#9ea3ab]">
                  <span>Graphics Preset</span>
                  <span className="text-[#f4f1ea]">
                    {settings.preset === 'ultra_rt' ? 'RAY TRACED' : settings.preset.toUpperCase()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {presetItems.map((p) => {
                    const active = settings.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onMouseEnter={onUiHover}
                        onClick={() => {
                          onUiClick?.();
                          onUpdateSettings(applyGraphicsPreset(settings, p.id));
                        }}
                        className={`py-1.5 text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D92626] border-[#ff4d4d] text-white'
                            : 'bg-[#0e1116] border-white/12 text-[#9ea3ab] hover:text-white'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
