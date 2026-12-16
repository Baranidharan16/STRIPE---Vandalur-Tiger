import type { SoundCue } from '../game/types';

type Note = [freq: number, start: number, len: number, type?: OscillatorType];
const CUES: Record<SoundCue, Note[]> = {
  drone: [[520, 0, 0.12], [780, 0.1, 0.18]],
  light: [[660, 0, 0.1, 'triangle'], [990, 0.07, 0.2, 'triangle']],
  barricade: [[140, 0, 0.22, 'square'], [95, 0.1, 0.25, 'square']],
  bait: [[330, 0, 0.12, 'triangle'], [440, 0.1, 0.16, 'triangle']],
  megaphone: [[392, 0, 0.18, 'sawtooth'], [523, 0.16, 0.25, 'sawtooth']],
  calm: [[294, 0, 0.5], [370, 0.15, 0.5], [440, 0.3, 0.6]],
  eat: [[220, 0, 0.1, 'square'], [200, 0.16, 0.1, 'square']],
  alarm: [[740, 0, 0.18, 'square'], [560, 0.2, 0.18, 'square'], [740, 0.4, 0.18, 'square']],
  phase: [[196, 0, 0.5, 'sawtooth'], [147, 0.25, 0.7, 'sawtooth']],
  win: [[523, 0, 0.2], [659, 0.15, 0.2], [784, 0.3, 0.2], [1047, 0.45, 0.6]],
  lose: [[330, 0, 0.3, 'triangle'], [262, 0.25, 0.3, 'triangle'], [196, 0.5, 0.7, 'triangle']],
  deny: [[120, 0, 0.12, 'square']],
};

/** Synthesised sound effects: no audio files to load or fail. */
export class Sfx {
  private ctx: AudioContext | null = null;
  muted = false;
  play(cue: SoundCue) {
    if (this.muted) return;
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      const now = this.ctx.currentTime;
      for (const [f, start, len, type] of CUES[cue]) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = type ?? 'sine';
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.exponentialRampToValueAtTime(type === 'square' || type === 'sawtooth' ? 0.035 : 0.08, now + start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + len);
        o.connect(g).connect(this.ctx.destination);
        o.onended = () => { o.disconnect(); g.disconnect(); };
        o.start(now + start);
        o.stop(now + start + len + 0.05);
      }
    } catch { /* audio is optional */ }
  }
}
export const sfx = new Sfx();
try { sfx.muted = localStorage.getItem('stripe-muted') === '1'; } catch { /* storage unavailable */ }
