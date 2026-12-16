import { expect, test } from 'vitest';
import { Game } from '../src/game/engine';
import { computeScore } from '../src/game/scoring';
import { playBot } from './bot';

test('Live Demo is winnable by real play', () => {
  const s = playBot(new Game('demo'));
  console.log('demo', s.outcome, s.time.toFixed(1), computeScore(s));
  expect(s.outcome).toBe('rescued');
});

test('Standard outcomes across 60 seeds: always terminates, frequently winnable', () => {
  const counts: Record<string, number> = {};
  let t = 0, wins = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = playBot(new Game('standard', seed));
    counts[s.outcome!] = (counts[s.outcome!] ?? 0) + 1;
    if (s.outcome === 'rescued') { wins++; t += s.time; }
    expect(s.time).toBeLessThanOrEqual(180);
  }
  console.log('standard', counts, 'avg win time', (t / wins).toFixed(1));
  expect(wins).toBeGreaterThan(30);
}, 180_000);

test('Doing nothing loses in both modes', () => {
  const counts: Record<string, number> = {};
  for (let seed = 1; seed <= 30; seed++) {
    const g = new Game('standard', seed);
    while (!g.s.outcome) g.step(1 / 60);
    counts[g.s.outcome] = (counts[g.s.outcome] ?? 0) + 1;
    expect(g.s.outcome).not.toBe('rescued');
  }
  const d = new Game('demo');
  while (!d.s.outcome) d.step(1 / 60);
  console.log('idle', counts, 'demo idle:', d.s.outcome, d.s.time.toFixed(1));
  expect(d.s.outcome).not.toBe('rescued');
}, 120_000);
