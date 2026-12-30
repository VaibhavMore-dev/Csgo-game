import React from 'react';
import type { GraphicsSettings, HudState, MatchResultSnapshot, UpscaleMode } from '../game/types';

interface PauseModalProps {
  open: boolean;
  hud: HudState | null;
  graphics: GraphicsSettings;
  onUpdateGraphics: (next: GraphicsSettings) => void;
  onResume: () => void;
  onLeaveToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  open,
  hud,
  graphics,
  onUpdateGraphics,
  onResume,
  onLeaveToTitle,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#080a0d]/80"
      data-ui="true"
      role="dialog"
      aria-modal="true"
      aria-label="Match Menu"
    >
      <div className="w-full max-w-lg bg-[#111419] border border-white/15 p-6 text-[#f4f1ea] space-y-5">
        <div className="flex items-baseline justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-3xl font-bold tracking-wide">Menu</h2>
          {hud && (
            <span className="font-mono text-xs tabular-nums text-[#9e9a92]">
              Alpha {hud.alphaScore} — {hud.betaScore} Beta
            </span>
          )}
        </div>

        {hud && hud.scoreboard.length > 0 && (
          <div className="max-h-44 overflow-y-auto text-xs divide-y divide-white/10 border-b border-white/10 pb-2">
            {hud.scoreboard.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-1.5">
                <span className={p.team === 'alpha' ? 'text-[#6ab6e8]' : 'text-[#e05b4f]'}>
                  {p.name}
                </span>
                <span className="font-mono tabular-nums text-[#d4cfc4]">
                  {p.kills} K · {p.deaths} D · {p.headshots} HS · {p.ping}ms
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-xs text-[#9e9a92]">Render Scale / Upscaling</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {([
              ['native', '100% Native'],
              ['fsr_quality', '78% FSR'],
              ['fsr_perf', '62% Perf'],
              ['dlss_crisp', '125% Crisp'],
            ] as Array<[UpscaleMode, string]>).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateGraphics({ ...graphics, upscaleMode: mode })}
                className={`px-2 py-1.5 text-[11px] border cursor-pointer ${
                  graphics.upscaleMode === mode
                    ? 'bg-[#1c2128] border-[#D92626] text-white'
                    : 'bg-[#0b0d10] border-white/10 text-[#b8b1a3]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onResume}
            className="flex-1 px-5 py-2.5 bg-[#D92626] hover:bg-[#e53535] text-white font-semibold text-sm cursor-pointer"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={onLeaveToTitle}
            className="px-4 py-2.5 bg-transparent hover:bg-white/5 border border-white/15 text-sm text-[#c4bdb0] cursor-pointer"
          >
            Leave Match
          </button>
        </div>
      </div>
    </div>
  );
};

interface ResultsModalProps {
  result: MatchResultSnapshot | null;
  onPlayAgain: () => void;
  onQuitToTitle: () => void;
  onOpenLeaderboard: () => void;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({
  result,
  onPlayAgain,
  onQuitToTitle,
  onOpenLeaderboard,
}) => {
  if (!result) return null;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#080a0d]/84"
      data-ui="true"
      role="dialog"
      aria-modal="true"
      aria-label="Match Results"
    >
      <div className="w-full max-w-md bg-[#111419] border border-white/15 p-6 text-[#f4f1ea] space-y-5">
        <div className="border-b border-white/10 pb-3">
          <div className="text-xs text-[#9e9a92]">{result.mapName}</div>
          <h2
            className={`font-display text-4xl font-bold tracking-wide ${
              result.won ? 'text-[#6ab6e8]' : 'text-[#D92626]'
            }`}
          >
            {result.won ? 'Victory' : 'Defeat'}
          </h2>
          <div className="font-mono text-sm tabular-nums text-[#d4cfc4] mt-0.5">
            Alpha {result.alphaScore} — {result.betaScore} Beta · {result.durationSec}s
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="bg-[#0b0d10] border border-white/10 py-3">
            <div className="font-display text-3xl font-bold tabular-nums">{result.kills}</div>
            <div className="text-[10px] uppercase tracking-wider text-[#8e96a3]">Kills</div>
          </div>
          <div className="bg-[#0b0d10] border border-white/10 py-3">
            <div className="font-display text-3xl font-bold tabular-nums">{result.deaths}</div>
            <div className="text-[10px] uppercase tracking-wider text-[#8e96a3]">Deaths</div>
          </div>
          <div className="bg-[#0b0d10] border border-white/10 py-3">
            <div className="font-display text-3xl font-bold tabular-nums">{result.headshots}</div>
            <div className="text-[10px] uppercase tracking-wider text-[#8e96a3]">Headshots</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="flex-1 px-5 py-2.5 bg-[#D92626] hover:bg-[#e53535] text-white font-semibold text-sm cursor-pointer"
          >
            Find Next Match
          </button>
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="px-4 py-2.5 bg-[#1b2028] hover:bg-[#252c37] border border-white/15 text-sm cursor-pointer"
          >
            Standings
          </button>
          <button
            type="button"
            onClick={onQuitToTitle}
            className="px-4 py-2.5 border border-white/15 text-sm text-[#c4bdb0] cursor-pointer"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
};
