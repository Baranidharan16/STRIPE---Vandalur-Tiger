/** Every ending must be reachable through the public player API alone: no state editing. */
import { expect, test } from 'vitest';
import { Game } from '../src/game/engine';

function play(policy: (g: Game) => void) {
  const g = new Game('demo');
  for (let n = 0; !g.s.outcome; n++) {
    if (n % 15 === 0) policy(g);
    g.step(1 / 60);
  }
  return g;
}
const at = (g: Game) => [Math.round(g.s.tiger.x), Math.round(g.s.tiger.y)] as const;

test('escaped: player does nothing', () => {
  expect(play(() => {}).s.outcome).toBe('escaped');
});

test('meltdown: player harasses the tiger with lights and noise', () => {
  const g = play((g) => {
    for (const a of ['light', 'drone', 'megaphone', 'barricade'] as const) {
      const [x, y] = at(g);
      if (a === 'barricade') g.use(a, x + 3, y, true);
      else g.use(a, x, y);
    }
  });
  console.log('meltdown run ->', g.s.outcome, g.s.time.toFixed(1));
  expect(g.s.outcome).toBe('meltdown');
});

function stall(g: Game) {
  const t = g.s.tiger;
  const [x, y] = at(g);
  if (t.escapeHold > 0 || (t.intent === 'escape_city' && t.path.length < 8)) {
    const e = t.path[Math.min(2, t.path.length - 1)] ?? { x, y };
    g.use('light', e.x, e.y);
  }
  if (t.stress > 68) g.use('calm', x, y);
  // Keep trust below 70 by using only 1 bait inland, relying on lights/stalling instead of winning
  if (!g.s.baits.length && g.s.baitsEaten === 0 && (g.s.time > 10 || t.escapeHold > 0)) {
    g.use('bait', 14, 9);
  }
}

test('timeout: player stalls the tiger but never brings it home', () => {
  const g = play((g) => {
    stall(g);
    const press = g.s.civilians
      .filter((c) => c.press && (c.state === 'wander' || c.state === 'flee'))
      .sort((a, b) => Math.hypot(a.x - g.s.tiger.x, a.y - g.s.tiger.y) - Math.hypot(b.x - g.s.tiger.x, b.y - g.s.tiger.y));
    if (press[0]) g.use('megaphone', Math.round(press[0].x), Math.round(press[0].y));
  });
  console.log('timeout run ->', g.s.outcome, g.s.time.toFixed(1));
  expect(g.s.outcome).toBe('timeout');
});

test('civilians: player stalls but never megaphones the press away', () => {
  const g = play(stall);
  console.log('civilians run ->', g.s.outcome, g.s.time.toFixed(1), 'safety', g.s.safety.toFixed(0));
  expect(g.s.outcome).toBe('civilians');
});
