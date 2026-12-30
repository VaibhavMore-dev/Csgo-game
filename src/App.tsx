import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BreachlineEngine, type EngineMode } from './game/engine';
import { BUILTIN_MAPS, getMapById } from './game/maps';
import { GameNetworkClient } from './game/network';
import { VoiceChatManager } from './game/voice';
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  type GameSettings,
} from './game/settings';
import type {
  GameMode,
  HudState,
  LobbyPlayer,
  MapDefinition,
  MatchResultSnapshot,
  RoomSummary,
  SkinId,
  Team,
  WeaponId,
} from './game/types';
import { TitleScreen } from './components/TitleScreen';
import { HudOverlay } from './components/HudOverlay';
import { MultiplayerModal } from './components/MultiplayerModal';
import { ArmoryModal, type ArmoryTab } from './components/ArmoryModal';
import { SettingsModal } from './components/SettingsModal';
import { BuyMenuModal } from './components/BuyMenuModal';
import { ResultsModal } from './components/StatusModals';

const STORAGE_NAME_KEY = 'breachline_name';
const STORAGE_SKIN_KEY = 'breachline_skin';
const STORAGE_SETTINGS_KEY = 'breachline_settings_v2';

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BreachlineEngine | null>(null);
  const netRef = useRef<GameNetworkClient | null>(null);
  const voiceRef = useRef<VoiceChatManager | null>(null);

  const [mode, setMode] = useState<EngineMode>('title');
  const [hud, setHud] = useState<HudState | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResultSnapshot | null>(null);
  const [showScoreboard, setShowScoreboard] = useState(false);

  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_NAME_KEY) || 'Operator';
    } catch {
      return 'Operator';
    }
  });
  const [skinId, setSkinId] = useState<SkinId>(() => {
    try {
      return (localStorage.getItem(STORAGE_SKIN_KEY) as SkinId) || 'carbon';
    } catch {
      return 'carbon';
    }
  });
  const [settings, setSettings] = useState<GameSettings>(() => loadSavedSettings());
  const [titleSettingsOpen, setTitleSettingsOpen] = useState(false);

  const [customMaps, setCustomMaps] = useState<MapDefinition[]>([]);
  const [selectedMapId, setSelectedMapId] = useState<string>(BUILTIN_MAPS[0].id);
  const allMaps = useMemo(() => [...BUILTIN_MAPS, ...customMaps], [customMaps]);
  const selectedMap = useMemo(
    () => getMapById(selectedMapId, customMaps),
    [selectedMapId, customMaps],
  );

  // Modals
  const [mpOpen, setMpOpen] = useState(false);
  const [armoryOpen, setArmoryOpen] = useState(false);
  const [armoryTab, setArmoryTab] = useState<ArmoryTab>('skins');
  const [buyMenuOpen, setBuyMenuOpen] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);

  // Network & Lobby state
  const [connected, setConnected] = useState(false);
  const [onlinePlayers, setOnlinePlayers] = useState(1);
  const [ping, setPing] = useState(0);
  const [clientId, setClientId] = useState<string | null>(null);
  const [currentRoom, setCurrentRoom] = useState<RoomSummary | null>(null);
  const [hostId, setHostId] = useState<string | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<LobbyPlayer[]>([]);
  const [roomRoundTarget, setRoomRoundTarget] = useState(20);
  const [roomError, setRoomError] = useState<string | null>(null);

  // Voice state
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const playerNameRef = useRef(playerName);
  const skinRef = useRef(skinId);
  const selectedMapRef = useRef(selectedMap);
  const currentRoomRef = useRef(currentRoom);
  const customMapsRef = useRef(customMaps);

  playerNameRef.current = playerName;
  skinRef.current = skinId;
  selectedMapRef.current = selectedMap;
  currentRoomRef.current = currentRoom;
  customMapsRef.current = customMaps;

  useEffect(() => {
    fetch('/api/maps')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { custom?: MapDefinition[] } | null) => {
        if (data?.custom) setCustomMaps(data.custom);
      })
      .catch(() => {});
    const pollOnline = () => {
      fetch('/api/rooms')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { onlinePlayers?: number } | null) => {
          if (typeof data?.onlinePlayers === 'number') {
            setOnlinePlayers(data.onlinePlayers);
          }
        })
        .catch(() => {});
    };
    pollOnline();
    const id = window.setInterval(pollOnline, 8000);
    return () => window.clearInterval(id);
  }, []);

  // Custom scoreboard & global Escape modal close listener
  useEffect(() => {
    const sbCode = settings.keybinds.scoreboard;
    const onDown = (e: KeyboardEvent) => {
      if ((e.code === sbCode || e.code === 'Tab') && mode === 'playing') {
        e.preventDefault();
        setShowScoreboard(true);
      } else if (e.code === 'Escape') {
        if (titleSettingsOpen) {
          e.preventDefault();
          setTitleSettingsOpen(false);
        } else if (buyMenuOpen) {
          e.preventDefault();
          setBuyMenuOpen(false);
          engineRef.current?.requestRawPointerLock();
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === sbCode || e.code === 'Tab') setShowScoreboard(false);
    };
    const onBlur = () => setShowScoreboard(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [mode, settings.keybinds.scoreboard, titleSettingsOpen, buyMenuOpen]);

  // Initialize isolated WebGL2 engine + binary WebSocket + WebRTC Voice once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const net = new GameNetworkClient();
    netRef.current = net;

    const voice = new VoiceChatManager(net, () => {
      setVoiceActive(voice.active);
      setVoiceMuted(voice.muted);
      setVoiceError(voice.error);
      engineRef.current?.setVoiceHud(voice.active, voice.peerCount);
    });
    voiceRef.current = voice;

    const engine = new BreachlineEngine(container, settings, net, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onModeChange: (nextMode) => setMode(nextMode),
      onMatchEnd: (res) => setMatchResult(res),
      onToggleBuyMenu: () => {
        setBuyError(null);
        setBuyMenuOpen((prev) => {
          const next = !prev;
          if (next && document.pointerLockElement) document.exitPointerLock?.();
          else if (!next) engineRef.current?.requestRawPointerLock();
          return next;
        });
      },
    });
    engine.setProfile(playerNameRef.current, skinRef.current);
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get('room');
    const autostart = params.get('autostart') === '1';

    net.callbacks = {
      onWelcome: (id) => {
        setClientId(id);
        if (inviteRoom && inviteRoom.trim().length >= 4) {
          setMpOpen(true);
          net.joinRoom(inviteRoom.trim(), playerNameRef.current, skinRef.current);
        } else if (autostart) {
          // Immediately join/create a live authoritative PvP server room
          net.joinMatchmaking(playerNameRef.current, skinRef.current, selectedMapRef.current.id);
        }
      },
      onStatusChange: (ok, rtt) => {
        setConnected(ok);
        setPing(rtt);
      },
      onRoomUpdate: (update) => {
        setRoomError(null);
        setCurrentRoom(update.room);
        setHostId(update.hostId);
        setRoomPlayers(update.players);
        setRoomRoundTarget(update.roundTarget);
        engine.syncRoster(update.roster);
        if (update.customMap) {
          setCustomMaps((prev) =>
            prev.some((m) => m.id === update.customMap!.id) ? prev : [update.customMap!, ...prev],
          );
        }
      },
      onRoomError: (message) => setRoomError(message),
      onRoomLeft: () => {
        setCurrentRoom(null);
        setHostId(null);
        setRoomPlayers([]);
      },
      onMatchStart: (payload) => {
        setMpOpen(false);
        setArmoryOpen(false);
        setMatchResult(null);
        const map = payload.customMap ?? getMapById(payload.mapId, customMapsRef.current);
        setSelectedMapId(map.id);
        const me = payload.roster.find((r) => r.id === net.clientId);
        engine.enterMatch({
          map,
          mode: payload.mode,
          team: me?.team ?? 'alpha',
          roundTarget: payload.roundTarget,
          roomCode: payload.roomCode ?? currentRoomRef.current?.code ?? null,
          roster: payload.roster,
          playerName: playerNameRef.current,
          skin: skinRef.current,
        });
      },
      onMatchEnd: (payload) => {
        setBuyMenuOpen(false);
        const myStat = payload.stats.find((s) => s.id === net.clientId);
        const myTeam = myStat?.team ?? 'alpha';
        setMatchResult({
          won: myTeam === payload.winningTeam,
          alphaScore: payload.scores.alpha,
          betaScore: payload.scores.beta,
          roundsPlayed: payload.scores.alpha + payload.scores.beta,
          kills: myStat?.kills ?? 0,
          deaths: myStat?.deaths ?? 0,
          headshots: myStat?.headshots ?? 0,
          damageDealt: myStat?.damageDealt ?? 0,
          durationSec: payload.durationSec,
          mapName: payload.mapName,
        });
        engine.setMode('gameover');
      },
      onSnapshot: (snap) => engine.applyServerSnapshot(snap),
      onShotFx: (p) => engine.applyShotFx(p.shooterId, p.weapon, p.origin, p.hitPoint, p.normal, p.material),
      onShotImpact: (p) => engine.applyShotImpact(p.hitPoint, p.normal, p.material),
      onHitConfirm: (p) => engine.applyHitConfirm(p.headshot, p.kill, p.hitPoint),
      onPlayerHurt: (p) => engine.applyPlayerHurt(p.damage),
      onMatchKill: (p) => engine.applyMatchKill(p.entry, p.scores),
      onEconomyUpdate: (p) => {
        setBuyError(null);
        engine.applyEconomyUpdate(p);
      },
      onRoundUpdate: (p) => engine.applyRoundUpdate(p),
      onBombUpdate: (p) => engine.applyBombUpdate(p),
      onBombBeep: (p) => engine.applyBombBeep(p.urgent),
      onGlassShatter: (p) => engine.applyGlassShatter(p.id, p.x, p.y, p.z),
      onUtilSpawn: (p) => engine.applyUtilSpawn(p.id, p.kind, p.origin, p.vel),
      onUtilDetonate: (p) =>
        engine.applyUtilDetonate(p.id, p.kind, p.x, p.y, p.z, p.radius, p.durationSec, p.extinguished),
      onFlashApply: (p) => engine.applyFlash(p.intensity, p.durationSec),
      onWeaponDrop: (p) => engine.applyWeaponDrop(p.id, p.weapon, p.x, p.y, p.z),
      onWeaponPickup: (p) => engine.applyWeaponPickup(p.id),
      onBuyError: (msg) => setBuyError(msg),
      onPeerJoined: (peerId) => {
        if (voice.active) {
          voice.callPeer(peerId).catch(() => {});
        }
      },
      onPeerLeft: (peerId) => {
        engine.removeRemotePeer(peerId);
        voice.removePeer(peerId);
      },
      onVoiceSignal: (fromId, signal) => {
        voice.handleSignal(fromId, signal).catch(() => {});
      },
      onVoiceSpeaking: (peerId, speaking) => {
        engine.setPeerSpeaking(peerId, speaking);
      },
    };
    net.connect();

    return () => {
      voice.disable();
      net.dispose();
      engine.dispose();
      engineRef.current = null;
      netRef.current = null;
      voiceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartMode = useCallback((reqMode: GameMode) => {
    setMatchResult(null);
    setMpOpen(false);
    setArmoryOpen(false);
    setBuyMenuOpen(false);
    if (netRef.current?.connected) {
      netRef.current.joinMatchmaking(
        playerNameRef.current,
        skinRef.current,
        selectedMapRef.current.id,
        reqMode,
      );
    } else {
      setMpOpen(true);
      setRoomError('Connecting to authoritative PvP server...');
    }
  }, []);

  const handleStartQuick = useCallback(() => handleStartMode('competitive'), [handleStartMode]);

  // Enter / Space starts from Title when no modal open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (mode !== 'title' || mpOpen || armoryOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleStartQuick();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, mpOpen, armoryOpen, handleStartQuick]);

  const handleNameChange = useCallback((name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem(STORAGE_NAME_KEY, name);
    } catch {
      // ignore
    }
    engineRef.current?.setProfile(name, skinRef.current);
    netRef.current?.send({ type: 'profile:update', name, skin: skinRef.current });
  }, []);

  const handleSelectSkin = useCallback((skin: SkinId) => {
    setSkinId(skin);
    try {
      localStorage.setItem(STORAGE_SKIN_KEY, skin);
    } catch {
      // ignore
    }
    engineRef.current?.setProfile(playerNameRef.current, skin);
    netRef.current?.send({ type: 'profile:update', name: playerNameRef.current, skin });
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    engineRef.current?.updateSettings(next);
  }, []);

  const handleSelectMap = useCallback((map: MapDefinition) => {
    setSelectedMapId(map.id);
    engineRef.current?.loadMap(map);
  }, []);

  const handleSaveCustomMap = useCallback(async (mapPayload: Partial<MapDefinition>) => {
    try {
      const res = await fetch('/api/maps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mapPayload),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { map: MapDefinition; custom: MapDefinition[] };
      setCustomMaps(data.custom);
      setSelectedMapId(data.map.id);
      engineRef.current?.loadMap(data.map);
      return true;
    } catch {
      return false;
    }
  }, []);

  const handleDeleteCustomMap = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/maps/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (res.ok) {
          const data = (await res.json()) as { custom: MapDefinition[] };
          setCustomMaps(data.custom);
          if (selectedMapId === id) {
            setSelectedMapId(BUILTIN_MAPS[0].id);
            engineRef.current?.loadMap(BUILTIN_MAPS[0]);
          }
        }
      } catch {
        // ignore
      }
    },
    [selectedMapId],
  );

  const handleToggleVoice = useCallback(async () => {
    const v = voiceRef.current;
    if (!v) return;
    if (v.active) {
      v.disable();
    } else {
      const ok = await v.enable();
      if (ok && netRef.current) {
        for (const p of roomPlayers) {
          if (p.id !== netRef.current.clientId) {
            v.callPeer(p.id).catch(() => {});
          }
        }
      }
    }
  }, [roomPlayers]);

  const handleBindMinimap = useCallback((el: HTMLCanvasElement | null) => {
    engineRef.current?.setMinimapCanvas(el);
  }, []);

  const upscaleClass =
    settings.renderScale < 90 && settings.preset !== 'ultra_rt'
      ? 'upscale-sharpen'
      : '';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0e1116]">
      <div
        ref={mountRef}
        data-testid="game-viewport"
        className={`fixed inset-0 w-full h-full ${upscaleClass}`}
      />

      {mode === 'title' && (
        <TitleScreen
          selectedMap={selectedMap}
          playerName={playerName}
          settings={settings}
          onNameChange={handleNameChange}
          onUpdateSettings={handleUpdateSettings}
          onStartCompetitive={() => handleStartMode('competitive')}
          onStartDeathmatch={() => handleStartMode('deathmatch')}
          onOpenMultiplayer={() => {
            setRoomError(null);
            setMpOpen(true);
          }}
          onJoinByCode={(code) => {
            setRoomError(null);
            netRef.current?.joinRoom(code, playerNameRef.current, skinRef.current);
          }}
          onOpenArmory={(tab) => {
            setArmoryTab(tab);
            setArmoryOpen(true);
          }}
          onOpenSettings={() => setTitleSettingsOpen(true)}
          onlineConnected={connected}
          onlinePlayers={onlinePlayers}
          ping={ping}
          onUiHover={() => engineRef.current?.playUiHover()}
          onUiClick={() => engineRef.current?.playUiClick()}
        />
      )}

      {mode === 'playing' && hud && (
        <HudOverlay
          hud={hud}
          settings={settings}
          showScoreboard={showScoreboard}
          onToggleMute={() =>
            handleUpdateSettings({
              ...settings,
              audio: { ...settings.audio, muted: !settings.audio.muted },
            })
          }
          onToggleVoice={handleToggleVoice}
          onOpenPause={() => engineRef.current?.setMode('paused')}
          onSelectWeapon={(w: WeaponId) => engineRef.current?.selectWeapon(w)}
          onTouchMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
          onTouchFire={(f) => engineRef.current?.setTouchFire(f)}
          onTouchReload={() => engineRef.current?.triggerReload()}
          onTouchJump={() => engineRef.current?.triggerJump()}
          onBindMinimap={handleBindMinimap}
        />
      )}

      <BuyMenuModal
        open={mode === 'playing' && buyMenuOpen}
        hud={hud}
        buyError={buyError}
        onBuy={(item) => {
          engineRef.current?.playBuyConfirm();
          netRef.current?.buyItem(item);
        }}
        onHover={() => engineRef.current?.playUiHover()}
        onClose={() => {
          setBuyMenuOpen(false);
          engineRef.current?.requestRawPointerLock();
        }}
      />

      <SettingsModal
        open={mode === 'paused' || titleSettingsOpen}
        initialTab={titleSettingsOpen ? 'graphics' : 'controls'}
        settings={settings}
        hud={hud}
        inMatch={mode === 'paused'}
        onUpdateSettings={handleUpdateSettings}
        onClose={() => {
          if (titleSettingsOpen) {
            setTitleSettingsOpen(false);
          } else {
            engineRef.current?.setMode('playing');
            engineRef.current?.requestRawPointerLock();
          }
        }}
        onLeaveMatch={() => {
          setMatchResult(null);
          setBuyMenuOpen(false);
          netRef.current?.leaveRoom();
          engineRef.current?.setMode('title');
        }}
      />

      <ResultsModal
        result={mode === 'gameover' ? matchResult : null}
        onPlayAgain={handleStartQuick}
        onOpenLeaderboard={() => {
          setMatchResult(null);
          engineRef.current?.setMode('title');
          setArmoryTab('leaderboard');
          setArmoryOpen(true);
        }}
        onQuitToTitle={() => {
          setMatchResult(null);
          netRef.current?.leaveRoom();
          engineRef.current?.setMode('title');
        }}
      />

      <MultiplayerModal
        open={mpOpen}
        onClose={() => setMpOpen(false)}
        playerName={playerName}
        onNameChange={handleNameChange}
        maps={allMaps}
        currentRoom={currentRoom}
        hostId={hostId}
        clientId={clientId}
        players={roomPlayers}
        roundTarget={roomRoundTarget}
        roomError={roomError}
        connected={connected}
        voiceActive={voiceActive}
        voiceMuted={voiceMuted}
        voiceError={voiceError}
        onCreateRoom={(opts: {
          roomName: string;
          mapId: string;
          mode: GameMode;
          roundTarget: number;
        }) => {
          netRef.current?.createRoom({
            name: playerNameRef.current,
            skin: skinRef.current,
            ...opts,
          });
        }}
        onJoinRoom={(code) => netRef.current?.joinRoom(code, playerNameRef.current, skinRef.current)}
        onLeaveRoom={() => netRef.current?.leaveRoom()}
        onQuickMatch={(mapId) =>
          netRef.current?.joinMatchmaking(playerNameRef.current, skinRef.current, mapId)
        }
        onUpdateConfig={(cfg) => netRef.current?.updateRoomConfig(cfg)}
        onSetTeam={(team: Team) => netRef.current?.setTeam(team)}
        onStartRoomMatch={() => netRef.current?.startMatch()}
        onToggleVoice={handleToggleVoice}
        onToggleVoiceMute={() => voiceRef.current?.setMuted(!voiceMuted)}
      />

      <ArmoryModal
        open={armoryOpen}
        initialTab={armoryTab}
        onClose={() => setArmoryOpen(false)}
        skinId={skinId}
        onSelectSkin={handleSelectSkin}
        maps={allMaps}
        selectedMapId={selectedMapId}
        onSelectMap={handleSelectMap}
        onSaveCustomMap={handleSaveCustomMap}
        onDeleteCustomMap={handleDeleteCustomMap}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onOpenFullSettings={() => setTitleSettingsOpen(true)}
        playerName={playerName}
      />
    </div>
  );
}
