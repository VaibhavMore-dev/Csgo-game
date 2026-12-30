import React, { useEffect, useState } from 'react';
import {
  Crosshair,
  Keyboard,
  Monitor,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import {
  applyGraphicsPreset,
  DEFAULT_KEYBINDS,
  formatKeyCode,
  KEYBIND_LABELS,
  KEYBIND_ORDER,
  remapKeybind,
  type FpsCapOption,
  type GameSettings,
  type GraphicsPreset,
  type KeybindAction,
} from '../game/settings';
import type { HudState, ShadowQuality } from '../game/types';

export type SettingsTab = 'controls' | 'graphics' | 'hud' | 'audio';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: GameSettings;
  hud?: HudState | null;
  inMatch?: boolean;
  onUpdateSettings: (next: GameSettings) => void;
  onClose: () => void;
  onLeaveMatch?: () => void;
}

const CROSSHAIR_SWATCHES = ['#f8f6f0', '#2ee67a', '#35d6ff', '#ffe04d', '#ff3b2f', '#ff5ce1'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'controls',
  settings,
  hud = null,
  inMatch = false,
  onUpdateSettings,
  onClose,
  onLeaveMatch,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [listeningAction, setListeningAction] = useState<KeybindAction | null>(null);
  const [swapNotice, setSwapNotice] = useState<string | null>(null);
  const [sensInput, setSensInput] = useState<string>(settings.mouseSensitivity.toFixed(2));

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setListeningAction(null);
      setSwapNotice(null);
      setSensInput(settings.mouseSensitivity.toFixed(2));
    }
  }, [open, initialTab, settings.mouseSensitivity]);

  // Interactive keybind capture
  useEffect(() => {
    if (!open || !listeningAction) return;

    const finish = (code: string) => {
      if (code === 'Escape') {
        setListeningAction(null);
        return;
      }
      const { next, swappedWith } = remapKeybind(settings.keybinds, listeningAction, code);
      onUpdateSettings({ ...settings, keybinds: next });
      if (swappedWith) {
        setSwapNotice(
          `Swapped ${formatKeyCode(code)} from ${KEYBIND_LABELS[swappedWith]}`,
        );
      } else {
        setSwapNotice(null);
      }
      setListeningAction(null);
    };

    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      finish(e.code);
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 0 || e.button === 1 || e.button === 2) {
        e.preventDefault();
        e.stopPropagation();
        finish(`Mouse${e.button}`);
      }
    };

    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
    };
  }, [open, listeningAction, settings, onUpdateSettings]);

  if (!open) return null;

  const setSensExact = (rawVal: string) => {
    setSensInput(rawVal);
    const parsed = Number(rawVal);
    if (Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 10.0) {
      onUpdateSettings({ ...settings, mouseSensitivity: Number(parsed.toFixed(2)) });
    }
  };

  const commitSens = () => {
    const parsed = Number(sensInput);
    const clamped = Number.isFinite(parsed)
      ? Math.max(0.05, Math.min(10.0, Number(parsed.toFixed(2))))
      : settings.mouseSensitivity;
    setSensInput(clamped.toFixed(2));
    onUpdateSettings({ ...settings, mouseSensitivity: clamped });
  };

  const presets: Array<{
    id: GraphicsPreset;
    label: string;
    tag: string;
    desc: string;
  }> = [
    {
      id: 'low',
      label: 'LOW',
      tag: 'Competitive 240+ FPS',
      desc: 'Lowest latency, direct lighting, contact-only shadows, max enemy clarity.',
    },
    {
      id: 'high',
      label: 'HIGH',
      tag: 'Photorealistic PBR',
      desc: 'Full PBR materials, IBL reflections, PCF soft shadows, ACES filmic tone.',
    },
    {
      id: 'ultra_rt',
      label: 'ULTRA RAY TRACING',
      tag: 'Hybrid RT + Temporal Denoise',
      desc: 'Depth ray-marched SSR reflections, RTAO contact darkening, 1-bounce GI bleed & bilateral denoise.',
    },
  ];

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'controls', label: 'Controls', icon: <Keyboard className="w-3.5 h-3.5" /> },
    { id: 'graphics', label: 'Graphics', icon: <Monitor className="w-3.5 h-3.5" /> },
    { id: 'hud', label: 'HUD & Crosshair', icon: <Crosshair className="w-3.5 h-3.5" /> },
    { id: 'audio', label: 'Audio', icon: <Volume2 className="w-3.5 h-3.5" /> },
  ];

  const ch = settings.crosshair;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{
        backgroundColor: 'rgba(6, 7, 10, 0.72)',
        backdropFilter: 'blur(8px)',
      }}
      data-ui="true"
      role="dialog"
      aria-modal="true"
      aria-label="Settings Panel"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col text-[#f4f1ea]"
        style={{
          backgroundColor: 'rgba(10, 11, 14, 0.92)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-2xl font-bold tracking-wide uppercase">
              Settings
            </h2>
            {inMatch && hud && (
              <span className="text-xs font-mono tabular-nums text-[#9e9a92]">
                Alpha {hud.alphaScore} — {hud.betaScore} Beta · Live Match Connected
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-8 h-8 flex items-center justify-center text-[#b8b1a3] hover:text-white border border-white/10 hover:border-white/25 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-6 border-b border-white/10 bg-black/25">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setListeningAction(null);
                }}
                className={`flex items-center gap-2 px-4 py-3 text-xs uppercase tracking-wider font-medium border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#D92626] text-white'
                    : 'border-transparent text-[#8d94a0] hover:text-[#d4cfc4]'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-sm">
          {tab === 'controls' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Mouse & Input feel */}
              <div className="space-y-4">
                <div className="text-[11px] uppercase tracking-wider text-[#8d94a0]">
                  Mouse & Input
                </div>

                {/* Master Sensitivity slider + direct numeric input */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#d4cfc4]">Master Mouse Sensitivity</span>
                    <input
                      type="number"
                      min={0.05}
                      max={10}
                      step={0.01}
                      value={sensInput}
                      onChange={(e) => setSensExact(e.target.value)}
                      onBlur={commitSens}
                      onKeyDown={(e) => e.key === 'Enter' && commitSens()}
                      className="w-20 px-2 py-0.5 text-right font-mono tabular-nums text-xs bg-[#0b0d10] border border-white/15 focus:border-[#D92626] outline-none text-white"
                      aria-label="Master mouse sensitivity numeric value"
                    />
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={10.0}
                    step={0.01}
                    value={settings.mouseSensitivity}
                    onChange={(e) => {
                      const v = Number(Number(e.target.value).toFixed(2));
                      setSensInput(v.toFixed(2));
                      onUpdateSettings({ ...settings, mouseSensitivity: v });
                    }}
                    className="w-full accent-[#D92626] cursor-pointer"
                  />
                </div>

                {/* ADS Sensitivity */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#d4cfc4]">ADS / Scope Multiplier</span>
                    <span className="font-mono tabular-nums text-[#f4f1ea]">
                      {settings.adsSensitivity.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={2.0}
                    step={0.01}
                    value={settings.adsSensitivity}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        adsSensitivity: Number(Number(e.target.value).toFixed(2)),
                      })
                    }
                    className="w-full accent-[#D92626] cursor-pointer"
                  />
                </div>

                {/* Toggles */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                    <span>Raw Input</span>
                    <input
                      type="checkbox"
                      checked={settings.rawInput}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, rawInput: e.target.checked })
                      }
                      className="accent-[#D92626]"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                    <span>Invert Y-Axis</span>
                    <input
                      type="checkbox"
                      checked={settings.invertY}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, invertY: e.target.checked })
                      }
                      className="accent-[#D92626]"
                    />
                  </label>
                </div>

                {/* Crouch / Sprint modes */}
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#9e9a92]">Crouch Mode</div>
                    <div className="grid grid-cols-2 border border-white/10">
                      {(['hold', 'toggle'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onUpdateSettings({ ...settings, crouchMode: m })}
                          className={`py-1.5 text-xs capitalize cursor-pointer ${
                            settings.crouchMode === m
                              ? 'bg-[#D92626] text-white font-medium'
                              : 'bg-[#0b0d10] text-[#9e9a92] hover:text-white'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[#9e9a92]">Sprint Mode</div>
                    <div className="grid grid-cols-2 border border-white/10">
                      {(['hold', 'toggle'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onUpdateSettings({ ...settings, sprintMode: m })}
                          className={`py-1.5 text-xs capitalize cursor-pointer ${
                            settings.sprintMode === m
                              ? 'bg-[#D92626] text-white font-medium'
                              : 'bg-[#0b0d10] text-[#9e9a92] hover:text-white'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Keybind Remapper */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider text-[#8d94a0]">
                    Keybinds
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({ ...settings, keybinds: { ...DEFAULT_KEYBINDS } });
                      setSwapNotice('Keybinds reset to defaults.');
                      setListeningAction(null);
                    }}
                    className="flex items-center gap-1 text-[11px] text-[#b8b1a3] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Defaults
                  </button>
                </div>

                {swapNotice && (
                  <div className="px-2.5 py-1.5 text-[11px] font-mono bg-[#1a1516] border border-[#D92626]/40 text-[#e8b4ae]">
                    {swapNotice}
                  </div>
                )}

                <div className="divide-y divide-white/5 border border-white/10 bg-[#0b0d10]/80">
                  {KEYBIND_ORDER.map((action) => {
                    const isListening = listeningAction === action;
                    return (
                      <div
                        key={action}
                        className="flex items-center justify-between px-3 py-1.5 text-xs"
                      >
                        <span className="text-[#d4cfc4]">{KEYBIND_LABELS[action]}</span>
                        <button
                          type="button"
                          onClick={() => setListeningAction(isListening ? null : action)}
                          className={`min-w-[92px] px-2.5 py-1 text-[11px] font-mono border text-center cursor-pointer transition-colors ${
                            isListening
                              ? 'bg-[#D92626] border-[#ff5f56] text-white'
                              : 'bg-[#14171d] border-white/15 hover:border-white/35 text-[#f4f1ea]'
                          }`}
                        >
                          {isListening ? 'Press key...' : formatKeyCode(settings.keybinds[action])}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'graphics' && (
            <div className="space-y-5">
              {/* 3-Tier Preset Selector */}
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-[#8d94a0]">
                  Graphics Preset (Live Switch — Zero Disconnect)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {presets.map((p) => {
                    const active = settings.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onUpdateSettings(applyGraphicsPreset(settings, p.id))}
                        className={`p-3.5 text-left border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1b1416] border-[#D92626]'
                            : 'bg-[#0b0d10] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-lg font-bold tracking-wide text-white">
                            {p.label}
                          </span>
                          {active && (
                            <span className="w-2 h-2 bg-[#D92626]" aria-hidden="true" />
                          )}
                        </div>
                        <div
                          className={`text-[10px] font-mono uppercase tracking-wider mt-0.5 ${
                            active ? 'text-[#e87979]' : 'text-[#8d94a0]'
                          }`}
                        >
                          {p.tag}
                        </div>
                        <p className="text-[11px] text-[#a9a49c] mt-2 leading-relaxed">
                          {p.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Granular Controls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#d4cfc4]">Field of View (FOV)</span>
                      <span className="font-mono tabular-nums">{settings.fov}°</span>
                    </div>
                    <input
                      type="range"
                      min={70}
                      max={120}
                      step={1}
                      value={settings.fov}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, fov: Number(e.target.value) })
                      }
                      className="w-full accent-[#D92626] cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#d4cfc4]">Render Scale</span>
                      <span className="font-mono tabular-nums">{settings.renderScale}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={100}
                      step={5}
                      value={settings.renderScale}
                      onChange={(e) => {
                        const rs = Number(e.target.value);
                        onUpdateSettings({
                          ...settings,
                          renderScale: rs,
                          upscaleMode: rs < 70 ? 'fsr_perf' : rs < 90 ? 'fsr_quality' : 'native',
                        });
                      }}
                      className="w-full accent-[#D92626] cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs text-[#d4cfc4]">Shadow Quality</div>
                    <div className="grid grid-cols-3 gap-2">
                      {(['off', 'soft', 'ultra'] as ShadowQuality[]).map((sq) => (
                        <button
                          key={sq}
                          type="button"
                          onClick={() => onUpdateSettings({ ...settings, shadowQuality: sq })}
                          className={`py-1.5 text-xs uppercase border cursor-pointer ${
                            settings.shadowQuality === sq
                              ? 'bg-[#1b1416] border-[#D92626] text-white'
                              : 'bg-[#0b0d10] border-white/10 text-[#9e9a92] hover:text-white'
                          }`}
                        >
                          {sq}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="text-xs text-[#d4cfc4]">FPS Cap</div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {([60, 120, 144, 240, 0] as FpsCapOption[]).map((cap) => (
                        <button
                          key={cap}
                          type="button"
                          onClick={() => onUpdateSettings({ ...settings, fpsCap: cap })}
                          className={`py-1.5 text-[11px] font-mono border cursor-pointer ${
                            settings.fpsCap === cap
                              ? 'bg-[#1b1416] border-[#D92626] text-white'
                              : 'bg-[#0b0d10] border-white/10 text-[#9e9a92] hover:text-white'
                          }`}
                        >
                          {cap === 0 ? 'Max' : cap}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                      <span>Anti-Aliasing</span>
                      <input
                        type="checkbox"
                        checked={settings.antiAliasing}
                        onChange={(e) =>
                          onUpdateSettings({ ...settings, antiAliasing: e.target.checked })
                        }
                        className="accent-[#D92626]"
                      />
                    </label>
                    <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                      <span>V-Sync</span>
                      <input
                        type="checkbox"
                        checked={settings.vsync}
                        onChange={(e) =>
                          onUpdateSettings({ ...settings, vsync: e.target.checked })
                        }
                        className="accent-[#D92626]"
                      />
                    </label>
                  </div>

                  <p className="text-[11px] text-[#8d94a0] leading-relaxed">
                    Ultra Ray Tracing runs a real WebGL2 depth-buffer hybrid shader (ray-marched SSR reflections, RTAO contact darkening, 1-bounce GI bleed, bilateral denoising, and temporal accumulation) on desktop GPUs. Lower FPS Cap or use LOW for lowest input latency.
                  </p>
                </div>
              </div>
            </div>
          )}

          {tab === 'hud' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Live Preview Box */}
              <div className="space-y-3">
                <div className="text-[11px] uppercase tracking-wider text-[#8d94a0]">
                  Static Crosshair Preview
                </div>
                <div
                  className="relative h-44 border border-white/15 overflow-hidden flex items-center justify-center"
                  style={{
                    background:
                      'linear-gradient(135deg, #1b222c 0%, #2c3138 50%, #c9b99f 50%, #8f7e65 100%)',
                  }}
                >
                  <div className="relative" aria-hidden="true">
                    <div
                      className="absolute"
                      style={{
                        width: ch.length,
                        height: ch.thickness,
                        backgroundColor: ch.color,
                        left: -(ch.gap + ch.length),
                        top: -ch.thickness / 2,
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.7)',
                      }}
                    />
                    <div
                      className="absolute"
                      style={{
                        width: ch.length,
                        height: ch.thickness,
                        backgroundColor: ch.color,
                        left: ch.gap,
                        top: -ch.thickness / 2,
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.7)',
                      }}
                    />
                    <div
                      className="absolute"
                      style={{
                        width: ch.thickness,
                        height: ch.length,
                        backgroundColor: ch.color,
                        top: -(ch.gap + ch.length),
                        left: -ch.thickness / 2,
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.7)',
                      }}
                    />
                    <div
                      className="absolute"
                      style={{
                        width: ch.thickness,
                        height: ch.length,
                        backgroundColor: ch.color,
                        top: ch.gap,
                        left: -ch.thickness / 2,
                        boxShadow: '0 0 0 1px rgba(0,0,0,0.7)',
                      }}
                    />
                    {ch.centerDot && (
                      <div
                        className="absolute"
                        style={{
                          width: Math.max(2, ch.thickness),
                          height: Math.max(2, ch.thickness),
                          backgroundColor: ch.color,
                          left: -Math.max(2, ch.thickness) / 2,
                          top: -Math.max(2, ch.thickness) / 2,
                          boxShadow: '0 0 0 1px rgba(0,0,0,0.75)',
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* Color swatches */}
                <div className="flex items-center gap-2 pt-1">
                  {CROSSHAIR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          crosshair: { ...ch, color: hex },
                        })
                      }
                      aria-label={`Crosshair color ${hex}`}
                      className={`w-6 h-6 border cursor-pointer ${
                        ch.color.toLowerCase() === hex.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-white/25'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="color"
                    value={ch.color}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        crosshair: { ...ch, color: e.target.value },
                      })
                    }
                    className="w-7 h-6 bg-transparent border border-white/20 cursor-pointer ml-1"
                    aria-label="Custom crosshair color"
                  />
                </div>
              </div>

              {/* Crosshair sliders + HUD toggles */}
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#d4cfc4]">Thickness</span>
                    <span className="font-mono tabular-nums">{ch.thickness}px</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={1}
                    value={ch.thickness}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        crosshair: { ...ch, thickness: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#D92626] cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#d4cfc4]">Gap</span>
                    <span className="font-mono tabular-nums">{ch.gap}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={16}
                    step={1}
                    value={ch.gap}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        crosshair: { ...ch, gap: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#D92626] cursor-pointer"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#d4cfc4]">Length</span>
                    <span className="font-mono tabular-nums">{ch.length}px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={18}
                    step={1}
                    value={ch.length}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        crosshair: { ...ch, length: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#D92626] cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2">
                  <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                    <span>Center Dot</span>
                    <input
                      type="checkbox"
                      checked={ch.centerDot}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          crosshair: { ...ch, centerDot: e.target.checked },
                        })
                      }
                      className="accent-[#D92626]"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                    <span>Show FPS</span>
                    <input
                      type="checkbox"
                      checked={settings.showFps}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, showFps: e.target.checked })
                      }
                      className="accent-[#D92626]"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                    <span>Show Ping (ms)</span>
                    <input
                      type="checkbox"
                      checked={settings.showPing}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, showPing: e.target.checked })
                      }
                      className="accent-[#D92626]"
                    />
                  </label>
                  <label className="flex items-center justify-between px-3 py-2 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                    <span>Show Kill Feed</span>
                    <input
                      type="checkbox"
                      checked={settings.showKillFeed}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, showKillFeed: e.target.checked })
                      }
                      className="accent-[#D92626]"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="max-w-lg space-y-5">
              {(
                [
                  ['masterVolume', 'Master Volume'],
                  ['sfxVolume', 'Weapon / SFX Volume'],
                  ['footstepsVolume', 'Footsteps / Ambient Volume'],
                  ['hitmarkerVolume', 'Hitmarker Sound Volume'],
                  ['utilityVolume', 'Utility / Explosions Volume'],
                  ['uiVolume', 'UI / Menu SFX Volume'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#d4cfc4]">{label}</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(settings.audio[key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={settings.audio[key]}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        audio: { ...settings.audio, [key]: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#D92626] cursor-pointer"
                  />
                </div>
              ))}

              <label className="flex items-center justify-between px-3 py-2.5 bg-[#0b0d10] border border-white/10 cursor-pointer text-xs">
                <span>Mute All Game Audio</span>
                <input
                  type="checkbox"
                  checked={settings.audio.muted}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      audio: { ...settings.audio, muted: e.target.checked },
                    })
                  }
                  className="accent-[#D92626]"
                />
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-white/10 bg-black/30">
          <div className="text-[11px] font-mono text-[#8d94a0]">
            Auto-saved locally · Applied instantly
          </div>
          <div className="flex items-center gap-2.5">
            {inMatch && onLeaveMatch && (
              <button
                type="button"
                onClick={onLeaveMatch}
                className="px-4 py-2 bg-transparent hover:bg-white/5 border border-white/15 text-xs text-[#c4bdb0] cursor-pointer"
              >
                Leave Match
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2 bg-[#D92626] hover:bg-[#e53535] text-white font-semibold text-xs uppercase tracking-wider cursor-pointer"
            >
              {inMatch ? 'Resume Match' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
