import type { ShadowQuality, UpscaleMode } from './types';

export type GraphicsPreset = 'low' | 'high' | 'ultra_rt';
export type InputHoldMode = 'hold' | 'toggle';
export type FpsCapOption = 0 | 60 | 120 | 144 | 240;

export type KeybindAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'sprint'
  | 'fire'
  | 'reload'
  | 'quickSwitch'
  | 'inspect'
  | 'buyMenu'
  | 'interact'
  | 'scoreboard';

export type KeybindMap = Record<KeybindAction, string>;

export interface CrosshairSettings {
  color: string;
  thickness: number; // 1..4 px
  gap: number;       // 0..16 px
  length: number;    // 2..18 px
  centerDot: boolean;
}

export interface AudioSettings {
  masterVolume: number;    // 0..1
  sfxVolume: number;       // 0..1
  footstepsVolume: number; // 0..1
  hitmarkerVolume: number; // 0..1
  utilityVolume: number;   // 0..1
  uiVolume: number;        // 0..1
  muted: boolean;
}

export interface GameSettings {
  mouseSensitivity: number;
  adsSensitivity: number;
  rawInput: boolean;
  invertY: boolean;
  crouchMode: InputHoldMode;
  sprintMode: InputHoldMode;
  keybinds: KeybindMap;

  preset: GraphicsPreset;
  fov: number;
  renderScale: number;
  antiAliasing: boolean;
  shadowQuality: ShadowQuality;
  fpsCap: FpsCapOption;
  vsync: boolean;
  reflectionsBoost: boolean;
  upscaleMode: UpscaleMode;

  crosshair: CrosshairSettings;
  showFps: boolean;
  showPing: boolean;
  showKillFeed: boolean;

  audio: AudioSettings;
}

export const KEYBIND_LABELS: Record<KeybindAction, string> = {
  forward: 'Move Forward',
  backward: 'Move Back',
  left: 'Move Left',
  right: 'Move Right',
  jump: 'Jump',
  crouch: 'Crouch',
  sprint: 'Sprint / Walk',
  fire: 'Fire',
  reload: 'Reload',
  quickSwitch: 'Quick Switch',
  inspect: 'Inspect Weapon',
  buyMenu: 'Buy Menu',
  interact: 'Plant / Defuse C4',
  scoreboard: 'Scoreboard',
};

export const KEYBIND_ORDER: KeybindAction[] = [
  'forward',
  'backward',
  'left',
  'right',
  'jump',
  'crouch',
  'sprint',
  'fire',
  'reload',
  'quickSwitch',
  'inspect',
  'buyMenu',
  'interact',
  'scoreboard',
];

export const DEFAULT_KEYBINDS: KeybindMap = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  crouch: 'ControlLeft',
  sprint: 'ShiftLeft',
  fire: 'Mouse0',
  reload: 'KeyR',
  quickSwitch: 'KeyQ',
  inspect: 'KeyF',
  buyMenu: 'KeyB',
  interact: 'KeyE',
  scoreboard: 'Tab',
};

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 1.0,
  adsSensitivity: 0.65,
  rawInput: true,
  invertY: false,
  crouchMode: 'hold',
  sprintMode: 'hold',
  keybinds: { ...DEFAULT_KEYBINDS },

  preset: 'high',
  fov: 95,
  renderScale: 100,
  antiAliasing: true,
  shadowQuality: 'soft',
  fpsCap: 0,
  vsync: false,
  reflectionsBoost: true,
  upscaleMode: 'native',

  crosshair: {
    color: '#f8f6f0',
    thickness: 2,
    gap: 4,
    length: 7,
    centerDot: true,
  },
  showFps: true,
  showPing: true,
  showKillFeed: true,

  audio: {
    masterVolume: 0.72,
    sfxVolume: 0.9,
    footstepsVolume: 0.85,
    hitmarkerVolume: 0.95,
    utilityVolume: 0.9,
    uiVolume: 0.65,
    muted: false,
  },
};

export function applyGraphicsPreset(current: GameSettings, preset: GraphicsPreset): GameSettings {
  if (preset === 'low') {
    return {
      ...current,
      preset: 'low',
      shadowQuality: 'off',
      reflectionsBoost: false,
      antiAliasing: false,
      renderScale: Math.min(current.renderScale, 100),
      upscaleMode: current.renderScale < 80 ? 'fsr_quality' : 'native',
    };
  }
  if (preset === 'ultra_rt') {
    return {
      ...current,
      preset: 'ultra_rt',
      shadowQuality: 'ultra',
      reflectionsBoost: true,
      antiAliasing: true,
      renderScale: 100,
      upscaleMode: 'native',
    };
  }
  return {
    ...current,
    preset: 'high',
    shadowQuality: 'soft',
    reflectionsBoost: true,
    antiAliasing: true,
    renderScale: 100,
    upscaleMode: 'native',
  };
}

export function remapKeybind(
  keybinds: KeybindMap,
  action: KeybindAction,
  newCode: string,
): { next: KeybindMap; swappedWith: KeybindAction | null } {
  const prevCode = keybinds[action];
  if (prevCode === newCode) {
    return { next: { ...keybinds }, swappedWith: null };
  }
  let swappedWith: KeybindAction | null = null;
  const next: KeybindMap = { ...keybinds };
  for (const other of KEYBIND_ORDER) {
    if (other !== action && next[other] === newCode) {
      next[other] = prevCode;
      swappedWith = other;
      break;
    }
  }
  next[action] = newCode;
  return { next, swappedWith };
}

export function formatKeyCode(code: string): string {
  if (code === 'Mouse0') return 'LMB';
  if (code === 'Mouse2') return 'RMB';
  if (code === 'Mouse1') return 'MMB';
  if (code === 'Space') return 'SPACE';
  if (code === 'Tab') return 'TAB';
  if (code === 'ControlLeft') return 'L-CTRL';
  if (code === 'ControlRight') return 'R-CTRL';
  if (code === 'ShiftLeft') return 'L-SHIFT';
  if (code === 'ShiftRight') return 'R-SHIFT';
  if (code === 'AltLeft') return 'L-ALT';
  if (code === 'AltRight') return 'R-ALT';
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit')) return code.slice(5);
  return code.toUpperCase();
}

export function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeSettings(raw: unknown): GameSettings {
  if (!raw || typeof raw !== 'object') {
    return structuredCloneSettings(DEFAULT_SETTINGS);
  }
  const r = raw as Partial<GameSettings>;
  const preset: GraphicsPreset =
    r.preset === 'low' || r.preset === 'ultra_rt' ? r.preset : 'high';
  const shadowQuality: ShadowQuality =
    r.shadowQuality === 'off' || r.shadowQuality === 'ultra' ? r.shadowQuality : 'soft';
  const fpsCapRaw = Number(r.fpsCap);
  const fpsCap: FpsCapOption =
    fpsCapRaw === 60 || fpsCapRaw === 120 || fpsCapRaw === 144 || fpsCapRaw === 240
      ? fpsCapRaw
      : 0;
  const renderScale = Math.round(clampNum(r.renderScale, 50, 100, DEFAULT_SETTINGS.renderScale));
  const rawAudio = (r.audio ?? {}) as Partial<AudioSettings>;
  const rawCross = (r.crosshair ?? {}) as Partial<CrosshairSettings>;
  const rawKeys = (r.keybinds ?? {}) as Partial<KeybindMap>;

  const keybinds: KeybindMap = { ...DEFAULT_KEYBINDS };
  for (const act of KEYBIND_ORDER) {
    if (typeof rawKeys[act] === 'string' && rawKeys[act]!.length > 0 && rawKeys[act]!.length < 24) {
      keybinds[act] = rawKeys[act]!;
    }
  }

  const color =
    typeof rawCross.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawCross.color)
      ? rawCross.color
      : DEFAULT_SETTINGS.crosshair.color;

  return {
    mouseSensitivity: Number(clampNum(r.mouseSensitivity, 0.05, 10.0, DEFAULT_SETTINGS.mouseSensitivity).toFixed(2)),
    adsSensitivity: Number(clampNum(r.adsSensitivity, 0.1, 2.0, DEFAULT_SETTINGS.adsSensitivity).toFixed(2)),
    rawInput: typeof r.rawInput === 'boolean' ? r.rawInput : DEFAULT_SETTINGS.rawInput,
    invertY: typeof r.invertY === 'boolean' ? r.invertY : DEFAULT_SETTINGS.invertY,
    crouchMode: r.crouchMode === 'toggle' ? 'toggle' : 'hold',
    sprintMode: r.sprintMode === 'toggle' ? 'toggle' : 'hold',
    keybinds,

    preset,
    fov: Math.round(clampNum(r.fov, 70, 120, DEFAULT_SETTINGS.fov)),
    renderScale,
    antiAliasing: typeof r.antiAliasing === 'boolean' ? r.antiAliasing : DEFAULT_SETTINGS.antiAliasing,
    shadowQuality,
    fpsCap,
    vsync: typeof r.vsync === 'boolean' ? r.vsync : DEFAULT_SETTINGS.vsync,
    reflectionsBoost:
      typeof r.reflectionsBoost === 'boolean' ? r.reflectionsBoost : DEFAULT_SETTINGS.reflectionsBoost,
    upscaleMode: renderScale < 70 ? 'fsr_perf' : renderScale < 90 ? 'fsr_quality' : 'native',

    crosshair: {
      color,
      thickness: Math.round(clampNum(rawCross.thickness, 1, 4, DEFAULT_SETTINGS.crosshair.thickness)),
      gap: Math.round(clampNum(rawCross.gap, 0, 16, DEFAULT_SETTINGS.crosshair.gap)),
      length: Math.round(clampNum(rawCross.length, 2, 18, DEFAULT_SETTINGS.crosshair.length)),
      centerDot:
        typeof rawCross.centerDot === 'boolean'
          ? rawCross.centerDot
          : DEFAULT_SETTINGS.crosshair.centerDot,
    },
    showFps: typeof r.showFps === 'boolean' ? r.showFps : DEFAULT_SETTINGS.showFps,
    showPing: typeof r.showPing === 'boolean' ? r.showPing : DEFAULT_SETTINGS.showPing,
    showKillFeed: typeof r.showKillFeed === 'boolean' ? r.showKillFeed : DEFAULT_SETTINGS.showKillFeed,

    audio: {
      masterVolume: clampNum(rawAudio.masterVolume, 0, 1, DEFAULT_SETTINGS.audio.masterVolume),
      sfxVolume: clampNum(rawAudio.sfxVolume, 0, 1, DEFAULT_SETTINGS.audio.sfxVolume),
      footstepsVolume: clampNum(rawAudio.footstepsVolume, 0, 1, DEFAULT_SETTINGS.audio.footstepsVolume),
      hitmarkerVolume: clampNum(rawAudio.hitmarkerVolume, 0, 1, DEFAULT_SETTINGS.audio.hitmarkerVolume),
      utilityVolume: clampNum(rawAudio.utilityVolume, 0, 1, DEFAULT_SETTINGS.audio.utilityVolume),
      uiVolume: clampNum(rawAudio.uiVolume, 0, 1, DEFAULT_SETTINGS.audio.uiVolume),
      muted: typeof rawAudio.muted === 'boolean' ? rawAudio.muted : DEFAULT_SETTINGS.audio.muted,
    },
  };
}

export function structuredCloneSettings(s: GameSettings): GameSettings {
  return {
    ...s,
    keybinds: { ...s.keybinds },
    crosshair: { ...s.crosshair },
    audio: { ...s.audio },
  };
}
