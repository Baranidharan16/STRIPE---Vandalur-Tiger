import type { SoundCue } from '../game/types';

type Note = [freq: number, start: number, len: number, type?: OscillatorType, gain?: number];

const CUES: Record<SoundCue, Note[]> = {
  drone: [[540, 0, 0.1, 'sine', 0.07], [810, 0.08, 0.16, 'sine', 0.06], [1080, 0.18, 0.12, 'triangle', 0.04]],
  light: [[640, 0, 0.08, 'triangle', 0.07], [960, 0.06, 0.18, 'triangle', 0.06]],
  barricade: [[130, 0, 0.18, 'square', 0.04], [90, 0.09, 0.22, 'square', 0.04]],
  bait: [[330, 0, 0.1, 'triangle', 0.07], [440, 0.08, 0.15, 'triangle', 0.07]],
  megaphone: [[415, 0, 0.15, 'sawtooth', 0.035], [554, 0.13, 0.22, 'sawtooth', 0.035]],
  calm: [[294, 0, 0.45, 'sine', 0.06], [370, 0.12, 0.48, 'sine', 0.06], [440, 0.26, 0.55, 'sine', 0.06]],
  eat: [[210, 0, 0.09, 'square', 0.035], [190, 0.15, 0.09, 'square', 0.035], [260, 0.28, 0.12, 'triangle', 0.05]],
  alarm: [[740, 0, 0.16, 'square', 0.045], [560, 0.18, 0.16, 'square', 0.045], [740, 0.36, 0.18, 'square', 0.045]],
  phase: [[196, 0, 0.45, 'sawtooth', 0.035], [147, 0.24, 0.65, 'sawtooth', 0.035]],
  win: [[523, 0, 0.18, 'triangle', 0.08], [659, 0.14, 0.18, 'triangle', 0.08], [784, 0.28, 0.2, 'triangle', 0.08], [1047, 0.44, 0.55, 'sine', 0.09]],
  lose: [[330, 0, 0.28, 'triangle', 0.08], [262, 0.24, 0.28, 'triangle', 0.08], [196, 0.48, 0.65, 'triangle', 0.08]],
  deny: [[125, 0, 0.1, 'square', 0.035]],
  event: [[587, 0, 0.1, 'triangle', 0.06], [440, 0.11, 0.16, 'triangle', 0.06]],
  thunder: [[88, 0, 0.55, 'sawtooth', 0.045], [64, 0.22, 0.75, 'triangle', 0.05]],
  tick: [[880, 0, 0.045, 'sine', 0.045]],
};

export interface AmbienceState {
  active: boolean;
  phase: number;
  panic: boolean;
  droneActive: boolean;
  timeLeft: number;
}

/** Procedural offline Web Audio engine: SFX + forest/rain ambience + panic heartbeat + countdown tick. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private heartbeatClock = 0;
  private cricketClock = 0;
  private lastTickSec = -1;

  muted = false;
  volume = 0.75;

  private ensureContext(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
    try { localStorage.setItem('stripe-volume', String(this.volume)); } catch { /* optional */ }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
    try { localStorage.setItem('stripe-muted', m ? '1' : '0'); } catch { /* optional */ }
  }

  play(cue: SoundCue) {
    if (this.muted || this.volume <= 0.01) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain) return;
      const now = ctx.currentTime;
      for (const [f, start, len, type, peak] of CUES[cue]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type ?? 'sine';
        o.frequency.value = f;
        const maxGain = peak ?? (type === 'square' || type === 'sawtooth' ? 0.035 : 0.075);
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.exponentialRampToValueAtTime(maxGain, now + start + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + len);
        o.connect(g).connect(this.masterGain);
        o.onended = () => {
          o.disconnect();
          g.disconnect();
        };
        o.start(now + start);
        o.stop(now + start + len + 0.05);
      }
    } catch {
      /* audio is optional */
    }
  }

  private ensureAmbienceNodes(ctx: AudioContext) {
    if (!this.masterGain) return;
    if (!this.rainSource) {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 950;
      filter.Q.value = 0.7;

      const g = ctx.createGain();
      g.gain.value = 0;

      src.connect(filter).connect(g).connect(this.masterGain);
      src.start();
      this.rainSource = src;
      this.rainGain = g;
    }

    if (!this.droneOsc) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 112;
      const g = ctx.createGain();
      g.gain.value = 0;
      osc.connect(g).connect(this.masterGain);
      osc.start();
      this.droneOsc = osc;
      this.droneGain = g;
    }
  }

  updateAmbience(dt: number, state: AmbienceState) {
    if (this.muted || this.volume <= 0.01 || !state.active) {
      if (this.rainGain && this.ctx) this.rainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      if (this.droneGain && this.ctx) this.droneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      return;
    }
    try {
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running') return;
      this.ensureAmbienceNodes(ctx);
      const now = ctx.currentTime;

      const rainTarget = state.phase >= 1 ? (state.phase === 1 ? 0.028 : 0.02) : 0.005;
      this.rainGain?.gain.setTargetAtTime(rainTarget, now, 0.35);

      const droneTarget = state.droneActive ? 0.016 : 0;
      this.droneGain?.gain.setTargetAtTime(droneTarget, now, 0.12);

      // Forest cricket chirp in Phase 0
      if (state.phase === 0) {
        this.cricketClock -= dt;
        if (this.cricketClock <= 0) {
          this.cricketClock = 2.6 + Math.random() * 2.2;
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = 'sine';
          o.frequency.value = 3900;
          g.gain.setValueAtTime(0.0001, now);
          g.gain.exponentialRampToValueAtTime(0.012, now + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
          o.connect(g).connect(this.masterGain!);
          o.onended = () => { o.disconnect(); g.disconnect(); };
          o.start(now);
          o.stop(now + 0.08);
        }
      }

      // Panic heartbeat
      if (state.panic) {
        this.heartbeatClock -= dt;
        if (this.heartbeatClock <= 0) {
          this.heartbeatClock = 0.62;
          for (const offset of [0, 0.16]) {
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = 'sine';
            o.frequency.setValueAtTime(72, now + offset);
            o.frequency.exponentialRampToValueAtTime(42, now + offset + 0.12);
            g.gain.setValueAtTime(0.0001, now + offset);
            g.gain.exponentialRampToValueAtTime(0.05, now + offset + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.14);
            o.connect(g).connect(this.masterGain!);
            o.onended = () => { o.disconnect(); g.disconnect(); };
            o.start(now + offset);
            o.stop(now + offset + 0.16);
          }
        }
      }

      // Final 10s countdown tick
      const sec = Math.ceil(state.timeLeft);
      if (sec <= 10 && sec >= 1 && sec !== this.lastTickSec) {
        this.lastTickSec = sec;
        this.play('tick');
      } else if (sec > 10) {
        this.lastTickSec = -1;
      }
    } catch {
      /* ignore audio errors */
    }
  }

  stopAmbience() {
    if (this.rainGain && this.ctx) this.rainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    if (this.droneGain && this.ctx) this.droneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    this.lastTickSec = -1;
  }
}

export const sfx = new Sfx();
try {
  sfx.muted = localStorage.getItem('stripe-muted') === '1';
  const savedVol = Number(localStorage.getItem('stripe-volume'));
  if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) sfx.volume = savedVol;
} catch {
  /* storage unavailable */
}
