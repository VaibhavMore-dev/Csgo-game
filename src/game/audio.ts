import type { WeaponId } from './types';

export type FootstepSurface = 'concrete' | 'metal' | 'glass' | 'water';

export class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public volume = 0.72;
  public sfxVolume = 0.9;
  public footstepsVolume = 0.85;
  public hitmarkerVolume = 0.95;
  public utilityVolume = 0.9;
  public uiVolume = 0.65;
  public muted = false;

  unlock() {
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private gainOut(
    level: number,
    pan = 0,
    channel: 'master' | 'sfx' | 'footsteps' | 'hitmarker' | 'utility' | 'ui' = 'sfx',
  ): AudioNode | null {
    const chVol =
      channel === 'sfx'
        ? this.sfxVolume
        : channel === 'footsteps'
          ? this.footstepsVolume
          : channel === 'hitmarker'
            ? this.hitmarkerVolume
            : channel === 'utility'
              ? this.utilityVolume
              : channel === 'ui'
                ? this.uiVolume
                : 1.0;
    const total = level * this.volume * chVol;
    if (this.muted || total <= 0.004) return null;
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const g = this.ctx.createGain();
    g.gain.value = total;
    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.02) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(panner);
      panner.connect(this.ctx.destination);
    } else {
      g.connect(this.ctx.destination);
    }
    return g;
  }

  /** Faint metallic tick on button hover. */
  playUiHover() {
    this.unlock();
    const out = this.gainOut(0.08, 0, 'ui');
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.022);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  /** Crisp low-end mechanical thock on button press. */
  playUiClick() {
    this.unlock();
    const out = this.gainOut(0.18, 0, 'ui');
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.048);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.85, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playBuyConfirm() {
    this.unlock();
    const out = this.gainOut(0.2, 0, 'ui');
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    [520, 780].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.55, now + i * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.09);
      osc.connect(g);
      g.connect(out);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.1);
    });
  }

  playKnifeDraw() {
    const out = this.gainOut(0.18, 0, 'sfx');
    if (!out || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(2800, now);
    f.frequency.exponentialRampToValueAtTime(6200, now + 0.14);
    f.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.85, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    n.connect(f);
    f.connect(g);
    g.connect(out);
    n.start(now);
    n.stop(now + 0.2);
  }

  playShot(weapon: WeaponId, distanceAttenuation = 1, pan = 0) {
    if (weapon === 'knife') {
      this.playKnifeDraw();
      return;
    }
    if (weapon === 'c4') return;
    const out = this.gainOut(0.46 * distanceAttenuation, pan);
    if (!out || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(
      (weapon === 'sniper' ? 920 : weapon === 'smg' ? 1850 : weapon === 'pistol' ? 1480 : 1240) *
        pitchJitter,
      now,
    );
    filter.Q.value = weapon === 'sniper' ? 0.6 : 1.05;

    const env = this.ctx.createGain();
    const decay = weapon === 'sniper' ? 0.36 : weapon === 'smg' ? 0.08 : weapon === 'pistol' ? 0.11 : 0.14;
    env.gain.setValueAtTime(1.0, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + decay);

    noise.connect(filter);
    filter.connect(env);
    env.connect(out);
    noise.start(now);
    noise.stop(now + decay + 0.02);

    const osc = this.ctx.createOscillator();
    osc.type = weapon === 'sniper' ? 'sawtooth' : 'triangle';
    const startFreq = weapon === 'sniper' ? 195 : weapon === 'smg' ? 165 : 150;
    osc.frequency.setValueAtTime(startFreq * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (weapon === 'sniper' ? 0.22 : 0.09));
    const punchGain = this.ctx.createGain();
    punchGain.gain.setValueAtTime(weapon === 'sniper' ? 0.95 : 0.62, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + (weapon === 'sniper' ? 0.24 : 0.1));
    osc.connect(punchGain);
    punchGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playGlassShatter(distanceAttenuation = 0.85, pan = 0) {
    const out = this.gainOut(0.28 * distanceAttenuation, pan, 'sfx');
    if (!out || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.9, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    n.connect(hp);
    hp.connect(g);
    g.connect(out);
    n.start(now);
    n.stop(now + 0.3);

    // Metallic glass tinkle chimes
    [4200, 5650, 6900].forEach((freq, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq + Math.random() * 500, now + i * 0.03);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.24, now + i * 0.03);
      og.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + 0.18);
      o.connect(og);
      og.connect(out);
      o.start(now + i * 0.03);
      o.stop(now + i * 0.03 + 0.2);
    });
  }

  playRicochet(distanceAttenuation = 0.45, pan = 0) {
    const out = this.gainOut(0.14 * distanceAttenuation, pan);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const f = 2200 + Math.random() * 900;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.42, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playHitMarker(headshot: boolean, kill: boolean) {
    const out = this.gainOut(headshot ? 0.36 : 0.24, 0, 'hitmarker');
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = headshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(headshot ? 2150 : 1080, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 2950 : 540, now + (headshot ? 0.09 : 0.04));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.95, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.13 : 0.055));
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.15);

    if (kill) {
      const kOsc = this.ctx.createOscillator();
      kOsc.type = 'sine';
      kOsc.frequency.setValueAtTime(620, now + 0.03);
      kOsc.frequency.setValueAtTime(930, now + 0.08);
      const kg = this.ctx.createGain();
      kg.gain.setValueAtTime(0.55, now + 0.03);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      kOsc.connect(kg);
      kg.connect(out);
      kOsc.start(now + 0.03);
      kOsc.stop(now + 0.24);
    }
  }

  playReload() {
    const out = this.gainOut(0.18);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    [0, 0.26, 0.56].forEach((offset, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 2 ? 780 : 420 + i * 95, now + offset);
      osc.frequency.exponentialRampToValueAtTime(220, now + offset + 0.035);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.45, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.045);
      osc.connect(g);
      g.connect(out);
      osc.start(now + offset);
      osc.stop(now + offset + 0.05);
    });
  }

  playFootstep(
    crouching: boolean,
    distanceAttenuation = 1,
    pan = 0,
    surface: FootstepSurface = 'concrete',
  ) {
    const out = this.gainOut((crouching ? 0.045 : 0.105) * distanceAttenuation, pan, 'footsteps');
    if (!out || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    if (surface === 'metal') {
      f.type = 'bandpass';
      f.frequency.value = 1100 + Math.random() * 240;
      f.Q.value = 2.8;
    } else if (surface === 'glass') {
      f.type = 'highpass';
      f.frequency.value = 2800 + Math.random() * 600;
    } else if (surface === 'water') {
      f.type = 'bandpass';
      f.frequency.value = 820 + Math.random() * 180;
      f.Q.value = 1.2;
    } else {
      f.type = 'lowpass';
      f.frequency.value = 280 + Math.random() * 130;
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(surface === 'water' ? 0.9 : 0.78, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (surface === 'water' ? 0.12 : 0.068));
    noise.connect(f);
    f.connect(g);
    g.connect(out);
    noise.start(now);
    noise.stop(now + 0.14);
  }

  playBombBeep(distanceAttenuation = 1, urgent = false) {
    const out = this.gainOut(0.24 * distanceAttenuation, 0, 'utility');
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(urgent ? 2450 : 2100, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  playGrenadeDetonate(kind: 'smoke' | 'flash' | 'he' | 'molotov', distanceAttenuation = 1) {
    const out = this.gainOut((kind === 'he' ? 0.55 : 0.36) * distanceAttenuation, 0, 'utility');
    if (!out || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = kind === 'he' ? 'lowpass' : kind === 'flash' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'he' ? 520 : kind === 'flash' ? 1800 : 960;
    const decay = kind === 'smoke' ? 0.85 : kind === 'he' ? 0.72 : 0.42;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1.0, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + decay);
    n.connect(f);
    f.connect(g);
    g.connect(out);
    n.start(now);
    n.stop(now + decay + 0.04);

    if (kind === 'flash') {
      // Iconic faint ringing ear tint
      const r = this.ctx.createOscillator();
      r.type = 'sine';
      r.frequency.value = 3400;
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(0.28 * distanceAttenuation, now);
      rg.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      r.connect(rg);
      rg.connect(out);
      r.start(now);
      r.stop(now + 0.95);
    }
  }

  playHurt() {
    const out = this.gainOut(0.28);
    if (!out || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.7, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playMatchEnd(won: boolean) {
    const out = this.gainOut(0.26, 0, 'master');
    if (!out || !this.ctx) return;
    const notes = won ? [392, 493.88, 587.33, 783.99] : [329.63, 293.66, 246.94, 196];
    const now = this.ctx.currentTime;
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.5, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.35);
      osc.connect(g);
      g.connect(out);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.38);
    });
  }
}
