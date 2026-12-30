import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGraphicsPreset,
  DEFAULT_KEYBINDS,
  DEFAULT_SETTINGS,
  formatKeyCode,
  remapKeybind,
  sanitizeSettings,
} from './settings';

test('sanitizeSettings clamps sensitivity, FOV, renderScale, crosshair, and audio safely', () => {
  const s = sanitizeSettings({
    mouseSensitivity: 99,
    adsSensitivity: 0.01,
    fov: 160,
    renderScale: 20,
    fpsCap: 999,
    crosshair: { color: 'bad', thickness: 9, gap: -5, length: 99, centerDot: false },
    audio: { masterVolume: 2, sfxVolume: -1, footstepsVolume: 0.5, hitmarkerVolume: 0.8, muted: true },
  });

  assert.equal(s.mouseSensitivity, 10.0);
  assert.equal(s.adsSensitivity, 0.1);
  assert.equal(s.fov, 120);
  assert.equal(s.renderScale, 50);
  assert.equal(s.fpsCap, 0);
  assert.equal(s.crosshair.color, DEFAULT_SETTINGS.crosshair.color);
  assert.equal(s.crosshair.thickness, 4);
  assert.equal(s.crosshair.gap, 0);
  assert.equal(s.crosshair.length, 18);
  assert.equal(s.crosshair.centerDot, false);
  assert.equal(s.audio.masterVolume, 1);
  assert.equal(s.audio.sfxVolume, 0);
  assert.equal(s.audio.muted, true);
});

test('applyGraphicsPreset configures LOW, HIGH, and ULTRA RAY TRACING tiers accurately', () => {
  const low = applyGraphicsPreset(DEFAULT_SETTINGS, 'low');
  assert.equal(low.preset, 'low');
  assert.equal(low.shadowQuality, 'off');
  assert.equal(low.reflectionsBoost, false);
  assert.equal(low.antiAliasing, false);

  const high = applyGraphicsPreset(low, 'high');
  assert.equal(high.preset, 'high');
  assert.equal(high.shadowQuality, 'soft');
  assert.equal(high.reflectionsBoost, true);
  assert.equal(high.antiAliasing, true);

  const rt = applyGraphicsPreset(low, 'ultra_rt');
  assert.equal(rt.preset, 'ultra_rt');
  assert.equal(rt.shadowQuality, 'ultra');
  assert.equal(rt.reflectionsBoost, true);
  assert.equal(rt.renderScale, 100);
});

test('remapKeybind swaps conflicting actions cleanly without leaving duplicates', () => {
  const { next, swappedWith } = remapKeybind(DEFAULT_KEYBINDS, 'reload', 'KeyW');
  assert.equal(next.reload, 'KeyW');
  assert.equal(swappedWith, 'forward');
  assert.equal(next.forward, DEFAULT_KEYBINDS.reload);
  assert.equal(formatKeyCode('Mouse0'), 'LMB');
  assert.equal(formatKeyCode('ControlLeft'), 'L-CTRL');
});
