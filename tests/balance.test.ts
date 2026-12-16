import { expect, test } from 'vitest';
import { Game } from '../src/game/engine';
import { computeScore } from '../src/game/scoring';
import { playBot } from './bot';
import { playHumanLikeBot } from './humanBot';

test('Judge Challenge (demo) is winnable by both omniscient and human-info bots', () => {
  const s1 = playBot(new Game('demo'));
  console.log('demo omniscient:', s1.outcome, s1.time.toFixed(1), computeScore(s1).total, computeScore(s1).rank);
  expect(s1.outcome).toBe('rescued');

  const s2 = playHumanLikeBot(new Game('demo'));
  console.log('demo human-info:', s2.outcome, s2.time.toFixed(1), computeScore(s2).total, computeScore(s2).rank);
  expect(s2.outcome).toBe('rescued');
});

test('100 seeded Standard matches (omniscient bot): balanced pacing and win rate', () => {
  const counts: Record<string, number> = {};
  let t = 0;
  let wins = 0;
  let baitsTotal = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = playBot(new Game('standard', seed));
    counts[s.outcome!] = (counts[s.outcome!] ?? 0) + 1;
    if (s.outcome === 'rescued') {
      wins++;
      t += s.time;
      baitsTotal += s.baitsEaten;
    }
    expect(s.time).toBeLessThanOrEqual(180);
  }
  console.log('100-seed omniscient:', counts, 'avg win time:', (t / Math.max(1, wins)).toFixed(1), 'avg baits:', (baitsTotal / Math.max(1, wins)).toFixed(2));
  expect(wins).toBeGreaterThanOrEqual(70);
}, 240_000);

test('50 seeded Standard matches (human-info-only bot): winnable without hidden state access', () => {
  const counts: Record<string, number> = {};
  let t = 0;
  let wins = 0;
  for (let seed = 101; seed <= 150; seed++) {
    const s = playHumanLikeBot(new Game('standard', seed));
    counts[s.outcome!] = (counts[s.outcome!] ?? 0) + 1;
    if (s.outcome === 'rescued') {
      wins++;
      t += s.time;
    }
    expect(s.time).toBeLessThanOrEqual(180);
  }
  console.log('50-seed human-info:', counts, 'avg win time:', (t / Math.max(1, wins)).toFixed(1));
  expect(wins).toBeGreaterThanOrEqual(25);
}, 180_000);

test('Doing nothing loses in all modes', () => {
  const counts: Record<string, number> = {};
  for (let seed = 1; seed <= 30; seed++) {
    const g = new Game('standard', seed);
    while (!g.s.outcome) g.step(1 / 60);
    counts[g.s.outcome] = (counts[g.s.outcome] ?? 0) + 1;
    expect(g.s.outcome).not.toBe('rescued');
  }
  const d = new Game('demo');
  while (!d.s.outcome) d.step(1 / 60);
  console.log('idle standard:', counts, 'demo idle:', d.s.outcome, d.s.time.toFixed(1));
  expect(d.s.outcome).not.toBe('rescued');
}, 120_000);
