import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type {
  LeaderboardEntry,
  MapBlock,
  MapDefinition,
  SkinId,
} from '../game/types';
import {
  applyGraphicsPreset,
  type GameSettings,
  type GraphicsPreset,
} from '../game/settings';
import { SKINS, WEAPONS } from '../game/weapons';

export type ArmoryTab = 'skins' | 'maps' | 'leaderboard' | 'graphics';

interface ArmoryModalProps {
  open: boolean;
  initialTab: ArmoryTab;
  onClose: () => void;
  skinId: SkinId;
  onSelectSkin: (skin: SkinId) => void;
  maps: MapDefinition[];
  selectedMapId: string;
  onSelectMap: (map: MapDefinition) => void;
  onSaveCustomMap: (map: Partial<MapDefinition>) => Promise<boolean>;
  onDeleteCustomMap: (id: string) => Promise<void>;
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onOpenFullSettings: () => void;
  playerName: string;
}

type PaintTool = 'erase' | 'concrete' | 'container' | 'jersey' | 'sandbag' | 'wood';

const GRID = 13;

export const ArmoryModal: React.FC<ArmoryModalProps> = ({
  open,
  initialTab,
  onClose,
  skinId,
  onSelectSkin,
  maps,
  selectedMapId,
  onSelectMap,
  onSaveCustomMap,
  onDeleteCustomMap,
  settings,
  onUpdateSettings,
  onOpenFullSettings,
  playerName,
}) => {
  const [tab, setTab] = useState<ArmoryTab>(initialTab);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);

  const [builderName, setBuilderName] = useState('Sector Remix');
  const [builderBiome, setBuilderBiome] = useState<'desert' | 'industrial' | 'alpine'>('desert');
  const [tool, setTool] = useState<PaintTool>('container');
  const [grid, setGrid] = useState<Record<string, PaintTool>>({
    '6,4': 'jersey',
    '6,8': 'jersey',
    '4,6': 'container',
    '8,6': 'container',
    '5,6': 'sandbag',
    '7,6': 'wood',
  });
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open || tab !== 'leaderboard') return;
    setLbLoading(true);
    fetch('/api/leaderboard')
      .then((r) => r.json())
      .then((d: { entries: LeaderboardEntry[] }) => setLeaderboard(d.entries || []))
      .catch(() => {})
      .finally(() => setLbLoading(false));
  }, [open, tab]);

  if (!open) return null;

  const toggleCell = (cx: number, cz: number) => {
    if (cz <= 1 || cz >= GRID - 2) return;
    const key = `${cx},${cz}`;
    setGrid((prev) => {
      const next = { ...prev };
      if (tool === 'erase' || prev[key] === tool) {
        delete next[key];
      } else {
        next[key] = tool;
      }
      return next;
    });
  };

  const handleSaveMap = async () => {
    const blocks: MapBlock[] = [];
    const cellSize = 9.6;
    const offset = ((GRID - 1) * cellSize) / 2;
    Object.entries(grid).forEach(([key, kind], idx) => {
      const [sx, sz] = key.split(',').map(Number);
      const x = sx * cellSize - offset;
      const z = sz * cellSize - offset;
      if (kind === 'concrete') {
        blocks.push({ id: `cm-${idx}`, x, y: 0, z, w: 6.4, h: 5.2, d: 6.4, material: 'concrete' });
      } else if (kind === 'container') {
        blocks.push({
          id: `cm-${idx}`,
          x,
          y: 0,
          z,
          w: 8.6,
          h: 2.85,
          d: 2.8,
          material: 'container',
          colorVariant: idx % 2 === 0 ? 'rust' : 'navy',
        });
      } else if (kind === 'jersey') {
        blocks.push({ id: `cm-${idx}`, x, y: 0, z, w: 5.0, h: 1.05, d: 0.9, material: 'jersey' });
      } else if (kind === 'sandbag') {
        blocks.push({ id: `cm-${idx}`, x, y: 0, z, w: 4.4, h: 0.92, d: 1.0, material: 'sandbag' });
      } else if (kind === 'wood') {
        blocks.push({ id: `cm-${idx}`, x, y: 0, z, w: 2.1, h: 2.1, d: 2.1, material: 'wood' });
      }
    });

    const ok = await onSaveCustomMap({
      name: builderName.trim() || 'Custom Arena',
      biome: builderBiome,
      blocks,
      createdBy: playerName || 'Operator',
    });
    setSaveMessage(ok ? 'Custom arena saved and selected.' : 'Could not save map (check name length).');
    window.setTimeout(() => setSaveMessage(''), 2600);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#080a0d]/84"
      data-ui="true"
      role="dialog"
      aria-modal="true"
      aria-label="Armory and Settings"
    >
      <div className="w-full max-w-4xl bg-[#111419] border border-white/15 text-[#f4f1ea] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-6 pt-4 border-b border-white/10">
          <div className="flex items-center gap-6 overflow-x-auto">
            {([
              ['skins', 'Weapon Finishes'],
              ['maps', 'Arenas & Builder'],
              ['leaderboard', 'Leaderboard'],
              ['graphics', 'Graphics & Input'],
            ] as Array<[ArmoryTab, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`pb-3.5 text-sm font-medium border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                  tab === id
                    ? 'border-[#D92626] text-[#f4f1ea]'
                    : 'border-transparent text-[#9e9a92] hover:text-[#f4f1ea]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Close armory"
            onClick={onClose}
            className="pb-3.5 pl-4 text-[#9e9a92] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'skins' && (
            <div className="space-y-4">
              <p className="text-xs text-[#9e9a92]">
                Procedural PBR metallic and ceramic finishes applied live to your first-person weapons.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {SKINS.map((s) => {
                  const active = skinId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSelectSkin(s.id)}
                      className={`text-left p-4 border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#1b2028] border-[#D92626]'
                          : 'bg-[#0b0d10] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div
                        className="h-12 w-full mb-3 border border-white/10"
                        style={{
                          background: `linear-gradient(125deg, ${s.secondary} 0%, ${s.primary} 55%, ${s.accent} 100%)`,
                        }}
                      />
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#f4f1ea]">{s.name}</span>
                        {active && <span className="text-[11px] text-[#D92626]">Equipped</span>}
                      </div>
                      <div className="text-xs text-[#9e9a92] mt-0.5">{s.finish}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'maps' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">Competitive Arenas</h3>
                <div className="space-y-2">
                  {maps.map((m) => {
                    const active = m.id === selectedMapId;
                    return (
                      <div
                        key={m.id}
                        className={`flex items-center justify-between p-3 border ${
                          active
                            ? 'bg-[#1b2028] border-[#D92626]'
                            : 'bg-[#0b0d10] border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectMap(m)}
                          className="text-left flex-1 cursor-pointer"
                        >
                          <div className="text-sm font-semibold text-[#f4f1ea]">
                            {m.name} {m.isCustom ? '· Custom' : ''}
                          </div>
                          <div className="text-xs text-[#9e9a92]">{m.subtitle}</div>
                        </button>
                        {m.isCustom && (
                          <button
                            type="button"
                            aria-label={`Delete ${m.name}`}
                            onClick={() => onDeleteCustomMap(m.id)}
                            className="p-1.5 text-[#9e9a92] hover:text-[#D92626] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-semibold">140m Custom Arena Builder</h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    maxLength={28}
                    value={builderName}
                    onChange={(e) => setBuilderName(e.target.value)}
                    placeholder="Arena name"
                    className="px-2.5 py-1.5 text-xs bg-[#0b0d10] border border-white/15"
                  />
                  <select
                    value={builderBiome}
                    onChange={(e) => setBuilderBiome(e.target.value as 'desert' | 'industrial' | 'alpine')}
                    className="px-2.5 py-1.5 text-xs bg-[#0b0d10] border border-white/15"
                  >
                    <option value="desert">Desert Plaza</option>
                    <option value="industrial">Foundry Yard</option>
                    <option value="alpine">Alpine Relay</option>
                  </select>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {([
                    ['container', 'Container', '#7a3428'],
                    ['concrete', 'Concrete Pillar', '#5b626b'],
                    ['jersey', 'Jersey Barrier', '#9aa0a6'],
                    ['sandbag', 'Sandbags', '#9c8968'],
                    ['wood', 'Crate', '#8b6642'],
                    ['erase', 'Erase', '#262b33'],
                  ] as Array<[PaintTool, string, string]>).map(([id, label, color]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTool(id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] border cursor-pointer ${
                        tool === id ? 'border-[#D92626] bg-[#1c2128] text-white' : 'border-white/10 bg-[#0b0d10] text-[#b8b1a3]'
                      }`}
                    >
                      <span className="w-2.5 h-2.5" style={{ backgroundColor: color }} />
                      {label}
                    </button>
                  ))}
                </div>

                <div
                  className="grid gap-px bg-white/10 p-1 max-w-[330px]"
                  style={{ gridTemplateColumns: `repeat(${GRID}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: GRID * GRID }).map((_, i) => {
                    const cx = i % GRID;
                    const cz = Math.floor(i / GRID);
                    const isSpawn = cz <= 1 || cz >= GRID - 2;
                    const kind = grid[`${cx},${cz}`];
                    const bg =
                      kind === 'container'
                        ? '#7a3428'
                        : kind === 'concrete'
                          ? '#5b626b'
                          : kind === 'jersey'
                            ? '#9aa0a6'
                            : kind === 'sandbag'
                              ? '#9c8968'
                              : kind === 'wood'
                                ? '#8b6642'
                                : isSpawn
                                  ? '#18222c'
                                  : '#0b0d10';
                    return (
                      <button
                        key={i}
                        type="button"
                        disabled={isSpawn}
                        aria-label={`Grid cell ${cx},${cz}`}
                        onClick={() => toggleCell(cx, cz)}
                        className="aspect-square cursor-pointer disabled:cursor-not-allowed hover:opacity-80"
                        style={{ backgroundColor: bg }}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleSaveMap}
                    className="px-4 py-2 bg-[#D92626] hover:bg-[#e53535] text-white font-semibold text-xs cursor-pointer"
                  >
                    Save & Select Arena
                  </button>
                  {saveMessage && <span className="text-xs text-[#9bd6b8]">{saveMessage}</span>}
                </div>
              </div>
            </div>
          )}

          {tab === 'leaderboard' && (
            <div>
              {lbLoading ? (
                <div className="text-xs text-[#9e9a92] py-6">Loading global standings...</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/15 text-[#9e9a92]">
                        <th className="py-2 pr-3 font-medium">Rank</th>
                        <th className="py-2 pr-3 font-medium">Operator</th>
                        <th className="py-2 pr-3 font-medium text-right">Rating</th>
                        <th className="py-2 pr-3 font-medium text-right">Wins</th>
                        <th className="py-2 pr-3 font-medium text-right">Kills</th>
                        <th className="py-2 pr-3 font-medium text-right">Deaths</th>
                        <th className="py-2 pr-3 font-medium text-right">HS%</th>
                        <th className="py-2 font-medium text-right">Primary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {leaderboard.map((e, idx) => (
                        <tr key={e.id} className={e.name.toLowerCase() === playerName.toLowerCase() ? 'text-[#f2be7e]' : ''}>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[#9e9a92]">#{idx + 1}</td>
                          <td className="py-2.5 pr-3 font-medium">{e.name}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{e.rating}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{e.wins}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{e.kills}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{e.deaths}</td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                            {e.kills > 0 ? `${Math.round((e.headshots / e.kills) * 100)}%` : '0%'}
                          </td>
                          <td className="py-2.5 text-right text-[#9e9a92]">
                            {WEAPONS[e.favoriteWeapon]?.shortName ?? 'M4-T'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'graphics' && (
            <div className="space-y-5 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(
                  [
                    ['low', 'LOW', 'Competitive 240+ FPS', 'Direct lighting, max silhouette clarity, lowest latency.'],
                    ['high', 'HIGH', 'Photorealistic PBR', 'Full PBR maps, IBL reflections, PCF soft shadows.'],
                    ['ultra_rt', 'ULTRA RAY TRACING', 'Hybrid RT + Denoise', 'SSR specular reflections, RTAO, 1-bounce GI bleed & temporal denoise.'],
                  ] as Array<[GraphicsPreset, string, string, string]>
                ).map(([id, title, tag, desc]) => {
                  const active = settings.preset === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateSettings(applyGraphicsPreset(settings, id))}
                      className={`p-4 text-left border cursor-pointer transition-colors ${
                        active ? 'bg-[#1b1416] border-[#D92626]' : 'bg-[#0b0d10] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="font-display text-lg font-bold text-white">{title}</div>
                      <div className={`text-[10px] font-mono uppercase tracking-wider mt-0.5 ${active ? 'text-[#e87979]' : 'text-[#8d94a0]'}`}>
                        {tag}
                      </div>
                      <p className="text-[11px] text-[#a9a49c] mt-2 leading-relaxed">{desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <span className="text-xs text-[#9e9a92]">
                  Customize sensitivity, keybinds, crosshair, FOV, FPS cap, and audio channels.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFullSettings();
                  }}
                  className="px-4 py-2 bg-[#D92626] hover:bg-[#e53535] text-white text-xs font-semibold uppercase tracking-wider cursor-pointer"
                >
                  Open Full Settings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
