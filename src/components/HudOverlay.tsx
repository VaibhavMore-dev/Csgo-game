import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, Menu, Volume2, VolumeX } from 'lucide-react';
import type { HudState, WeaponId } from '../game/types';
import type { GameSettings } from '../game/settings';
import { WEAPONS, WEAPON_ORDER } from '../game/weapons';

interface HudOverlayProps {
  hud: HudState;
  settings: GameSettings;
  showScoreboard: boolean;
  onToggleMute: () => void;
  onToggleVoice: () => void;
  onOpenPause: () => void;
  onSelectWeapon: (id: WeaponId) => void;
  onTouchMove: (x: number, y: number) => void;
  onTouchFire: (firing: boolean) => void;
  onTouchReload: () => void;
  onTouchJump: () => void;
  onBindMinimap: (el: HTMLCanvasElement | null) => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  hud,
  settings,
  showScoreboard,
  onToggleMute,
  onToggleVoice,
  onOpenPause,
  onSelectWeapon,
  onTouchMove,
  onTouchFire,
  onTouchReload,
  onTouchJump,
  onBindMinimap,
}) => {
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const joyOrigin = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    onBindMinimap(minimapRef.current);
    return () => onBindMinimap(null);
  }, [onBindMinimap]);

  const hitColor =
    hud.hitMarker === 'kill'
      ? '#e6493d'
      : hud.hitMarker === 'headshot'
        ? '#f2be4c'
        : '#f4f1ea';

  const lowHp = hud.alive && hud.hp > 0 && hud.hp < 25;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none overflow-hidden">
      {/* Flashbang Whiteout Fade */}
      {hud.flashAlpha > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none bg-white"
          style={{ opacity: Math.min(0.95, hud.flashAlpha) }}
        />
      )}

      {/* Subtle damage flash & restrained critical (<25 HP) red edge pulse */}
      {(hud.damageFlash > 0.02 || lowHp) && (
        <div
          className={`fixed inset-0 pointer-events-none ${lowHp ? 'animate-pulse' : ''}`}
          style={{
            boxShadow: `inset 0 0 110px rgba(217, 38, 38, ${Math.min(
              0.72,
              hud.damageFlash * 0.62 + (lowHp ? 0.36 : 0),
            )})`,
          }}
        />
      )}

      {/* Sniper Scope Reticle */}
      {hud.scoped && hud.alive && (
        <div className="fixed inset-0 pointer-events-none">
          <div
            className="w-full h-full"
            style={{
              background:
                'radial-gradient(circle at center, transparent 26%, rgba(8,10,12,0.92) 46%, #060709 66%)',
            }}
          />
          <div className="absolute left-0 right-0 top-1/2 h-px bg-[#f4f1ea]/65" />
          <div className="absolute top-0 bottom-0 left-1/2 w-px bg-[#f4f1ea]/65" />
          <div className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e63b2e]" />
        </div>
      )}

      {/* Minimal Custom Static Zero-Recoil Crosshair + Hitmarker */}
      {!hud.scoped && hud.alive && (
        <div
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        >
          <div
            className="absolute"
            style={{
              width: settings.crosshair.length,
              height: settings.crosshair.thickness,
              backgroundColor: settings.crosshair.color,
              left: -(settings.crosshair.gap + settings.crosshair.length),
              top: -settings.crosshair.thickness / 2,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.68)',
            }}
          />
          <div
            className="absolute"
            style={{
              width: settings.crosshair.length,
              height: settings.crosshair.thickness,
              backgroundColor: settings.crosshair.color,
              left: settings.crosshair.gap,
              top: -settings.crosshair.thickness / 2,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.68)',
            }}
          />
          <div
            className="absolute"
            style={{
              width: settings.crosshair.thickness,
              height: settings.crosshair.length,
              backgroundColor: settings.crosshair.color,
              top: -(settings.crosshair.gap + settings.crosshair.length),
              left: -settings.crosshair.thickness / 2,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.68)',
            }}
          />
          <div
            className="absolute"
            style={{
              width: settings.crosshair.thickness,
              height: settings.crosshair.length,
              backgroundColor: settings.crosshair.color,
              top: settings.crosshair.gap,
              left: -settings.crosshair.thickness / 2,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.68)',
            }}
          />
          {settings.crosshair.centerDot && (
            <div
              className="absolute"
              style={{
                width: Math.max(2, settings.crosshair.thickness),
                height: Math.max(2, settings.crosshair.thickness),
                backgroundColor: settings.crosshair.color,
                left: -Math.max(2, settings.crosshair.thickness) / 2,
                top: -Math.max(2, settings.crosshair.thickness) / 2,
                boxShadow: '0 0 0 1px rgba(0,0,0,0.72)',
              }}
            />
          )}

          {hud.hitMarker !== 'none' && (
            <svg
              viewBox="0 0 28 28"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7"
            >
              <g stroke={hitColor} strokeWidth="2" strokeLinecap="round">
                <line x1="5" y1="5" x2="10" y2="10" />
                <line x1="23" y1="5" x2="18" y2="10" />
                <line x1="5" y1="23" x2="10" y2="18" />
                <line x1="23" y1="23" x2="18" y2="18" />
              </g>
            </svg>
          )}
        </div>
      )}

      {/* Top-Left: Minimap + Zone Callout + Live FPS/Ping + Cash/Buy Zone */}
      <div className="fixed top-4 left-4 hidden sm:flex flex-col gap-1.5 w-[156px]">
        <canvas
          ref={minimapRef}
          width={156}
          height={156}
          style={{
            border: '1px solid rgba(255,255,255,0.14)',
            backgroundColor: 'rgba(11, 14, 19, 0.84)',
          }}
        />
        <div className="flex flex-col gap-0.5 text-[10px] font-mono tabular-nums text-[#e6e0d5] hud-text-shadow">
          <span className="font-semibold tracking-wide">{hud.zoneCallout}</span>
          {(settings.showPing || settings.showFps) && (
            <span className="text-[#c9c3b8]">
              {settings.showPing ? (hud.ping > 0 ? `${hud.ping}ms` : '--') : ''}
              {settings.showPing && settings.showFps && hud.fps >= 15 ? ' · ' : ''}
              {settings.showFps && hud.fps >= 15 ? `${hud.fps} FPS` : ''}
            </span>
          )}
        </div>
        {hud.mode === 'competitive' && (
          <div className="flex items-center justify-between px-2 py-1 bg-[#0b0d11]/84 border border-white/12 font-mono text-xs tabular-nums">
            <span className="text-[#6bd98a] font-bold">${hud.cash}</span>
            {hud.inBuyZone && (
              <span className="text-[10px] text-[#f2be4c] font-bold">BUY [B]</span>
            )}
          </div>
        )}
        {hud.roomCode && (
          <div className="text-[10px] font-mono text-[#b8b1a3] hud-text-shadow">
            Room {hud.roomCode}
          </div>
        )}
      </div>

      {/* Top-Center: Competitive Round Strip + Alive Pips + Pulsing C4 */}
      <div
        className="fixed top-3.5 left-1/2 -translate-x-1/2 flex items-center gap-5 px-5 py-1.5 hud-text-shadow"
        style={{
          backgroundColor: 'rgba(12, 12, 14, 0.84)',
          border:
            hud.bomb.status === 'planted'
              ? '1px solid rgba(217, 38, 38, 0.85)'
              : '1px solid rgba(255, 255, 255, 0.14)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex flex-col items-end">
            <span className="text-[9px] tracking-widest text-[#6ab6e8] uppercase font-mono">
              {hud.mode === 'competitive' ? 'ATK' : 'Alpha'}
            </span>
            <div className="flex items-center gap-0.5 mt-0.5">
              {Array.from({ length: Math.min(5, Math.max(1, hud.playersAliveAlpha)) }).map((_, i) => (
                <span key={i} className="w-1.5 h-2 bg-[#6ab6e8]" />
              ))}
            </div>
          </div>
          <span className="text-3xl font-display-tight font-extrabold tabular-nums text-[#f4f1ea] leading-none">
            {hud.alphaScore}
          </span>
        </div>

        <div className="flex flex-col items-center leading-tight px-3 border-x border-white/12 min-w-[78px]">
          {hud.bomb.status === 'planted' ? (
            <>
              <span className="font-mono text-sm font-bold tabular-nums text-[#ff4040] animate-pulse">
                C4 {hud.bomb.site || ''}
              </span>
              <span className="text-[9px] font-mono text-[#f2a09a] tabular-nums">
                {Math.ceil(hud.bomb.fuseRemaining)}s
              </span>
            </>
          ) : (
            <>
              <span className="font-mono text-sm font-bold tabular-nums text-[#f4f1ea]">
                {formatClock(hud.timeRemaining)}
              </span>
              <span className="text-[9px] font-mono uppercase text-[#9e9a92] tabular-nums">
                {hud.mode === 'competitive'
                  ? hud.roundPhase === 'freeze'
                    ? `R${hud.roundNumber} BUY`
                    : `R${hud.roundNumber} · FT${hud.roundTarget}`
                  : `FT${hud.roundTarget}`}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-3xl font-display-tight font-extrabold tabular-nums text-[#f4f1ea] leading-none">
            {hud.betaScore}
          </span>
          <div className="flex flex-col items-start">
            <span className="text-[9px] tracking-widest text-[#e05b4f] uppercase font-mono">
              {hud.mode === 'competitive' ? 'DEF' : 'Beta'}
            </span>
            <div className="flex items-center gap-0.5 mt-0.5">
              {Array.from({ length: Math.min(5, Math.max(1, hud.playersAliveBeta)) }).map((_, i) => (
                <span key={i} className="w-1.5 h-2 bg-[#e05b4f]" />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Waiting for human players notice when solo in room */}
      {hud.waitingForPlayers && hud.roomCode && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 text-[11px] font-mono text-[#d4cfc4] hud-text-shadow">
          Waiting for players · Share code {hud.roomCode}
        </div>
      )}

      {/* Top-Right: Quiet Utility Icons + Kill Feed (HS / WB / SMK tags) */}
      <div className="fixed top-4 right-4 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5 pointer-events-auto" data-ui="true">
          <button
            type="button"
            tabIndex={-1}
            aria-label={hud.voiceActive ? 'Disable voice chat' : 'Enable voice chat'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleVoice();
            }}
            className="w-8 h-8 flex items-center justify-center text-[#d9d3c6] hover:text-white cursor-pointer transition-colors"
            style={{
              backgroundColor: hud.voiceActive ? 'rgba(34, 88, 62, 0.85)' : 'rgba(12, 12, 14, 0.80)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            {hud.voiceActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={settings.audio.muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-8 h-8 flex items-center justify-center text-[#d9d3c6] hover:text-white cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(12, 12, 14, 0.80)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            {settings.audio.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Open menu"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPause();
            }}
            className="w-8 h-8 flex items-center justify-center text-[#d9d3c6] hover:text-white cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(12, 12, 14, 0.80)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            <Menu className="w-3.5 h-3.5" />
          </button>
        </div>

        {settings.showKillFeed && (
          <div className="flex flex-col items-end gap-1 mt-1">
            {hud.killFeed.slice(0, 5).map((entry) => (
              <div
                key={entry.id}
                className="px-2.5 py-1 text-[11px] flex items-center gap-1.5 hud-text-shadow"
                style={{
                  backgroundColor: 'rgba(12, 12, 14, 0.78)',
                  border: '1px solid rgba(255, 255, 255, 0.10)',
                }}
              >
                <span className={entry.killerTeam === 'alpha' ? 'text-[#6ab6e8] font-medium' : 'text-[#e05b4f] font-medium'}>
                  {entry.killerName}
                </span>
                <span className="text-[#c9c3b8] font-mono text-[10px]">
                  {WEAPONS[entry.weapon]?.shortName || 'KILL'}
                  {entry.wallbang ? ' · WB' : ''}
                  {entry.throughSmoke ? ' · SMK' : ''}
                  {entry.headshot ? ' · HS' : ''}
                </span>
                <span className={entry.victimTeam === 'alpha' ? 'text-[#6ab6e8]/85' : 'text-[#e05b4f]/85'}>
                  {entry.victimName}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Round / Match Banner */}
      {hud.roundBanner && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 font-display-tight text-3xl font-extrabold tracking-widest uppercase text-[#f4f1ea] hud-text-shadow">
          {hud.roundBanner}
        </div>
      )}

      {/* C4 Plant / Defuse Contextual Prompt & Progress Bar */}
      {hud.alive && hud.mode === 'competitive' && (
        <>
          {hud.bomb.plantProgress > 0 && hud.bomb.plantProgress < 1 && (
            <div className="fixed left-1/2 bottom-24 -translate-x-1/2 w-56 tac-panel p-2 text-center">
              <div className="text-[10px] font-mono uppercase text-[#f2be4c] mb-1">
                Planting C4...
              </div>
              <div className="h-1.5 bg-[#1b1f26]">
                <div className="h-full bg-[#D92626]" style={{ width: `${hud.bomb.plantProgress * 100}%` }} />
              </div>
            </div>
          )}
          {hud.bomb.defuseProgress > 0 && hud.bomb.defuseProgress < 1 && (
            <div className="fixed left-1/2 bottom-24 -translate-x-1/2 w-56 tac-panel p-2 text-center">
              <div className="text-[10px] font-mono uppercase text-[#6ab6e8] mb-1">
                Defusing C4{hud.hasDefuseKit ? ' (KIT)' : ''}...
              </div>
              <div className="h-1.5 bg-[#1b1f26]">
                <div className="h-full bg-[#6ab6e8]" style={{ width: `${hud.bomb.defuseProgress * 100}%` }} />
              </div>
            </div>
          )}
          {hud.bomb.inSiteZone &&
            hud.playerTeam === 'alpha' &&
            hud.bomb.status === 'carried' &&
            hud.bomb.plantProgress === 0 && (
              <div className="fixed left-1/2 bottom-24 -translate-x-1/2 text-[11px] font-mono uppercase tracking-wider text-[#f2be4c] hud-text-shadow">
                Hold [E] to Plant C4 · Site {hud.bomb.inSiteZone}
              </div>
            )}
        </>
      )}

      {/* Respawn overlay */}
      {!hud.alive && (
        <div
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center px-7 py-3.5"
          style={{
            backgroundColor: 'rgba(12, 12, 14, 0.84)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
          }}
        >
          <div className="font-display-tight text-2xl font-bold tracking-wide text-[#f4f1ea]">Eliminated</div>
          <div className="text-xs font-mono text-[#c4bdb0] tabular-nums mt-0.5">
            {hud.mode === 'competitive'
              ? 'Next round begins shortly'
              : `Respawning in ${Math.max(1, hud.respawnIn)}s`}
          </div>
        </div>
      )}

      {/* === STRICT SPEC: BOTTOM-CENTER TACTICAL CRIMSON RED HEALTH BAR === */}
      <div
        className="fixed bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-3 px-3.5 py-2"
        style={{
          backgroundColor: 'rgba(12, 12, 14, 0.84)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          minWidth: '306px',
        }}
      >
        <span
          className={`font-display-tight text-3xl font-extrabold leading-none tabular-nums w-12 pr-2 text-right shrink-0 ${
            lowHp ? 'text-[#ff4a4a]' : 'text-[#f4f1ea]'
          }`}
          data-testid="hud-hp"
        >
          {hud.hp}
        </span>

        <div className="relative flex-1 h-3 bg-[#1d1d21] overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
          <div
            className="absolute inset-y-0 left-0 bg-[#f0ebe1]/85 transition-all duration-150"
            style={{ width: `${Math.max(0, Math.min(100, hud.hpGhost))}%` }}
          />
          <div
            className="absolute inset-y-0 left-0"
            style={{
              width: `${Math.max(0, Math.min(100, hud.hp))}%`,
              backgroundColor: '#D92626',
            }}
          />
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[#8ec2e6] w-14 justify-end" title="Armor">
          <span>{hud.hasHelmet ? 'K+H' : 'K'}</span>
          <span>{hud.armor}</span>
        </div>
      </div>

      {/* Bottom-Right: Weapon Slots, Utility Strip & Ammo Counter */}
      <div className="fixed bottom-5 right-5 flex flex-col items-end gap-1.5">
        {/* Utility Inventory Strip */}
        {(hud.utilities.smoke > 0 || hud.utilities.flash > 0 || hud.utilities.he > 0 || hud.utilities.molotov > 0) && (
          <div className="flex items-center gap-1 text-[10px] font-mono text-[#d4cfc4]">
            {hud.utilities.smoke > 0 && <span className="px-1.5 py-0.5 bg-[#12151b]/85 border border-white/12">SMK {hud.utilities.smoke}</span>}
            {hud.utilities.flash > 0 && <span className="px-1.5 py-0.5 bg-[#12151b]/85 border border-white/12">FLS {hud.utilities.flash}</span>}
            {hud.utilities.he > 0 && <span className="px-1.5 py-0.5 bg-[#12151b]/85 border border-white/12">HE {hud.utilities.he}</span>}
            {hud.utilities.molotov > 0 && <span className="px-1.5 py-0.5 bg-[#12151b]/85 border border-white/12">MOL {hud.utilities.molotov}</span>}
            <span className="text-[#9e9a92] ml-0.5">[4]</span>
          </div>
        )}

        <div
          className="flex items-center gap-3.5 px-3.5 py-1.5 hud-text-shadow"
          style={{
            backgroundColor: 'rgba(12, 12, 14, 0.84)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
          }}
        >
          <div className="text-right">
            <div className="text-xs font-semibold text-[#f4f1ea] leading-tight whitespace-nowrap">
              {WEAPONS[hud.weapon].name}
            </div>
            <div className="text-[10px] text-[#9e9a92] leading-tight mt-0.5 whitespace-nowrap">
              {hud.reloading
                ? 'Reloading...'
                : hud.weapon === 'knife'
                  ? 'Melee · Fast'
                  : hud.weapon === 'c4'
                    ? 'Hold [E] on Site'
                    : 'Zero Recoil'}
            </div>
          </div>
          {hud.weapon !== 'knife' && hud.weapon !== 'c4' && (
            <div className="flex items-baseline gap-1 border-l border-white/15 pl-3">
              <span
                className={`font-display-tight text-3xl font-extrabold leading-none tabular-nums ${
                  hud.ammo === 0 ? 'text-[#e63b2e]' : 'text-[#f4f1ea]'
                }`}
                data-testid="hud-ammo"
              >
                {hud.ammo}
              </span>
              <span className="font-mono text-xs tabular-nums text-[#9e9a92]">/{hud.reserve}</span>
            </div>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-1 pointer-events-auto" data-ui="true">
          {hud.ownedWeapons.map((wId) => {
            const w = WEAPONS[wId];
            if (!w) return null;
            const active = hud.weapon === wId;
            return (
              <button
                key={wId}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectWeapon(wId);
                }}
                className="px-2 py-0.5 text-[10px] font-mono cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? '#D92626' : 'rgba(12, 12, 14, 0.72)',
                  color: active ? '#ffffff' : '#b8b1a3',
                  border: active ? '1px solid #D92626' : '1px solid rgba(255,255,255,0.1)',
                }}
              >
                {w.slot} {w.shortName}
              </button>
            );
          })}
        </div>
      </div>

      {/* Reload Progress Line */}
      {hud.reloading && (
        <div className="fixed left-1/2 top-[56%] -translate-x-1/2 w-24 h-1 bg-black/60 overflow-hidden">
          <div
            className="h-full bg-[#D92626]"
            style={{ width: `${Math.round(hud.reloadProgress * 100)}%` }}
          />
        </div>
      )}

      {/* Tab-Held Multiplayer Scoreboard */}
      {showScoreboard && (
        <div
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-xl p-5 text-[#f4f1ea]"
          style={{
            backgroundColor: 'rgba(12, 12, 14, 0.92)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
          }}
        >
          <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-white/15">
            <span className="font-display-tight text-2xl font-bold tracking-wide uppercase">Scoreboard</span>
            <span className="font-mono text-xs tabular-nums text-[#a8a298]">
              Alpha {hud.alphaScore} — {hud.betaScore} Beta
            </span>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[#9e9a92] border-b border-white/10">
                <th className="py-1.5 text-left font-normal">Player</th>
                {hud.mode === 'competitive' && <th className="py-1.5 text-right font-normal">$</th>}
                <th className="py-1.5 text-right font-normal">K</th>
                <th className="py-1.5 text-right font-normal">D</th>
                <th className="py-1.5 text-right font-normal">HS</th>
                <th className="py-1.5 text-right font-normal">Ping</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {hud.scoreboard.map((p) => (
                <tr key={p.id} className={p.isSelf ? 'bg-white/6' : ''}>
                  <td className={`py-1.5 font-medium ${p.team === 'alpha' ? 'text-[#6ab6e8]' : 'text-[#e05b4f]'}`}>
                    {p.name} {!p.alive ? '·' : ''}
                  </td>
                  {hud.mode === 'competitive' && (
                    <td className="py-1.5 text-right font-mono tabular-nums text-[#6bd98a]">${p.cash}</td>
                  )}
                  <td className="py-1.5 text-right font-mono tabular-nums">{p.kills}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">{p.deaths}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">{p.headshots}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums text-[#a8a298]">{p.ping}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Mobile Touch Fallback */}
      <div className="sm:hidden fixed bottom-24 left-5 pointer-events-auto" data-ui="true">
        <div
          className="w-20 h-20 rounded-full bg-black/40 border border-white/20 flex items-center justify-center touch-none"
          aria-label="Movement joystick"
          onTouchStart={(e) => {
            const t = e.touches[0];
            joyOrigin.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchMove={(e) => {
            if (!joyOrigin.current) return;
            const t = e.touches[0];
            onTouchMove((t.clientX - joyOrigin.current.x) / 32, (joyOrigin.current.y - t.clientY) / 32);
          }}
          onTouchEnd={() => {
            joyOrigin.current = null;
            onTouchMove(0, 0);
          }}
        >
          <div className="w-7 h-7 rounded-full bg-white/30" />
        </div>
      </div>
      <div className="sm:hidden fixed bottom-24 right-5 flex items-center gap-2 pointer-events-auto" data-ui="true">
        <button
          type="button"
          onTouchStart={() => onTouchJump()}
          className="w-10 h-10 bg-black/55 border border-white/20 text-[10px] font-mono text-white"
        >
          JMP
        </button>
        <button
          type="button"
          onTouchStart={() => onTouchReload()}
          className="w-10 h-10 bg-black/55 border border-white/20 text-[10px] font-mono text-white"
        >
          RLD
        </button>
        <button
          type="button"
          onTouchStart={() => onTouchFire(true)}
          onTouchEnd={() => onTouchFire(false)}
          className="w-12 h-12 bg-[#D92626] text-white font-bold text-[11px]"
        >
          FIRE
        </button>
      </div>
    </div>
  );
};
