import { describe, expect, test } from 'vitest';
import { findPath } from '../src/game/astar';
import { CONFIG as C } from '../src/game/config';
import { ABILITY_IDS, Game } from '../src/game/engine';
import { CRATE } from '../src/game/map';
import { analyzeMission, computeScore } from '../src/game/scoring';

const run = (g: Game, sec: number) => {
  for (let i = 0; i < Math.round(sec * 60); i++) g.step(1 / 60);
};
const fresh = () => {
  const g = new Game('demo');
  g.s.civilians = [];
  return g;
};
const awake = (g: Game) => {
  g.s.abilitiesUsed = 1;
  return g;
};

describe('pathfinding', () => {
  const W = C.grid.cols;
  test('detours around a wall', () => {
    const r = findPath({ x: 2, y: 5 }, [{ x: 8, y: 5 }], (i) => (i % W === 5 && ((i / W) | 0) < 15 ? Infinity : 1));
    expect(r.reached).toBe(true);
    expect(r.path.some((p) => p.y >= 15)).toBe(true);
  });
  test('prefers a cheap long route over an expensive short one', () => {
    const r = findPath({ x: 2, y: 5 }, [{ x: 8, y: 5 }], (i) => (i % W === 5 && ((i / W) | 0) < 10 ? 100 : 1));
    expect(r.path.find((p) => p.x === 5)!.y).toBeGreaterThanOrEqual(10);
  });
  test('unreachable goal returns a partial path', () => {
    const r = findPath({ x: 2, y: 5 }, [{ x: 8, y: 5 }], (i) => (i % W === 5 ? Infinity : 1));
    expect(r.reached).toBe(false);
    expect(r.path.at(-1)!.x).toBe(4);
  });
  test('tiger re-routes when its route is barricaded', () => {
    const g = awake(fresh());
    Object.assign(g.s.tiger, { x: 11, y: 12 });
    g.s.baits.push({ id: 1, x: 5, y: 12, ttl: 60, max: 60 });
    run(g, 0.5);
    expect(g.use('barricade', 8, 12, true).ok).toBe(true);
    run(g, 0.5);
    expect(g.s.tiger.path.length).toBeGreaterThan(0);
    expect(g.s.tiger.path.some((p) => p.x === 8 && p.y >= 11 && p.y <= 13)).toBe(false);
  });
  test('a barricade that would seal off the crate is refused', () => {
    const g = fresh();
    for (let i = 0; i < g.s.terrain.length; i++) if (i % W === 6) g.s.terrain[i] = 'building';
    g.s.terrain[6 * W + 6] = 'road';
    expect(g.check('barricade', 6, 6, true)).toBe('That would seal off the crate');
  });
});

describe('abilities, cooldowns, resources', () => {
  for (const id of ABILITY_IDS) {
    test(`${id}: activates, spends a charge, cools down, runs out`, () => {
      const g = fresh();
      Object.assign(g.s.tiger, { x: 14, y: 8 });
      const at = id === 'barricade' ? { x: 5, y: 3 } : { x: 6, y: 7 };
      expect(g.use(id, at.x, at.y).ok).toBe(true);
      expect(g.s.abilities[id].charges).toBe(C.abilities[id].charges - 1);
      expect(g.check(id, 6, 11)).toMatch(/Recharging/);
      for (let i = 0; i < (C.abilities[id].cooldown + 0.2) * 60; i++) (g as any).updateTimers(1 / 60);
      expect(g.s.abilities[id].cooldown).toBe(0);
      g.s.abilities[id].charges = 0;
      expect(g.check(id, 6, 11)).toBe('No charges left');
    });
  }
  test('drone lifts fog, then fog returns', () => {
    const g = fresh();
    run(g, 0.1);
    expect(g.tigerVisible).toBe(false);
    g.use('drone', 14, 8);
    expect(g.tigerVisible).toBe(true);
    run(g, C.abilities.drone.duration + 0.5);
    expect(g.tigerVisible).toBe(false);
  });
  test('floodlight raises the tiger cost field, much less when panicking', () => {
    const g = fresh();
    const i = 7 * C.grid.cols + 6;
    const base = g.tigerCost(i);
    g.use('light', 6, 7);
    expect(g.tigerCost(i)).toBeCloseTo(base + C.cost.light);
    g.s.tiger.stress = 90;
    expect(g.tigerCost(i)).toBeCloseTo(base + C.cost.light * C.cost.lightPanicMul);
  });
  test('effects expire', () => {
    const g = fresh();
    g.use('calm', 6, 7);
    for (let i = 0; i < 8 * 60; i++) (g as any).updateTimers(1 / 60);
    expect(g.s.calms).toHaveLength(0);
  });
  test('invalid targets do not spend a charge', () => {
    const g = fresh();
    expect(g.use('bait', 0, 0).ok).toBe(false);
    expect(g.use('bait', -3, 99).ok).toBe(false);
    expect(g.s.abilities.bait.charges).toBe(C.abilities.bait.charges);
  });
});

describe('behavioural intelligence, memory, satiation, and panic recovery', () => {
  test('tiger moves on its own', () => {
    const g = awake(fresh());
    run(g, 6);
    expect(Math.hypot(g.s.tiger.x - 14, g.s.tiger.y - 8)).toBeGreaterThan(0.5);
  });

  test('movement is delta-time based', () => {
    const a = awake(new Game('demo'));
    const b = awake(new Game('demo'));
    for (let i = 0; i < 90; i++) a.advance(1 / 30);
    for (let i = 0; i < 432; i++) b.advance(1 / 144);
    expect(Math.abs(a.s.time - b.s.time)).toBeLessThan(0.05);
    expect(Math.hypot(a.s.tiger.x - b.s.tiger.x, a.s.tiger.y - b.s.tiger.y)).toBeLessThan(0.35);
  });

  test('eating fresh bait raises trust and lowers stress, while rapid repeat bait gives diminished trust', () => {
    const g = fresh();
    g.s.baits.push({ id: 1, x: 14, y: 8, ttl: 9, max: 9 });
    g.step(1 / 60);
    expect(g.s.tiger.trust).toBeGreaterThan(C.tiger.startTrust + 25);
    expect(g.s.tiger.stress).toBeLessThan(C.tiger.startStress - 9);
    expect(g.s.tiger.satiation).toBeGreaterThan(10);

    // Rapid second bait while satiated should yield diminished trust
    const trustAfterFirst = g.s.tiger.trust;
    g.s.tiger.eatClock = 0;
    g.s.baits.push({ id: 2, x: 14, y: 8, ttl: 9, max: 9 });
    g.step(1 / 60);
    expect(g.s.tiger.trust - trustAfterFirst).toBe(C.abilities.bait.minRepeatTrust);
  });

  test('environmental disturbance memory increases local traversal cost and decays over time', () => {
    const g = fresh();
    const cellIdx = 8 * C.grid.cols + 14;
    const baseCost = g.tigerCost(cellIdx);
    g.use('drone', 14, 8);
    const heatedCost = g.tigerCost(cellIdx);
    expect(heatedCost).toBeGreaterThan(baseCost);
    expect(g.s.disturbance[cellIdx]).toBeGreaterThan(0);
    run(g, 15);
    expect(g.tigerCost(cellIdx)).toBeLessThan(heatedCost);
  });

  test('behavioural states are reachable and explained', () => {
    const g = awake(fresh());
    // Resting initially
    expect(g.s.tiger.intent).toBe('resting');

    // Follow food
    g.use('bait', 12, 8);
    run(g, 0.5);
    expect(g.s.tiger.intent).toBe('follow_food');
    expect(g.s.tiger.decision.summary.length).toBeGreaterThan(5);

    // Panic & recovery with hysteresis
    g.s.tiger.stress = 82;
    g.s.tiger.intentHold = 0;
    run(g, 0.5);
    expect(g.s.tiger.intent).toBe('panic');

    // Dropping to 68 stays in panic because exit hysteresis is 63
    g.s.tiger.stress = 68;
    run(g, 0.4);
    expect(g.s.tiger.intent).toBe('panic');

    // Dropping below 63 via Calm recovers out of panic
    g.use('calm', Math.round(g.s.tiger.x), Math.round(g.s.tiger.y));
    run(g, 2);
    expect(g.s.tiger.intent).not.toBe('panic');

    // Accept rescue
    g.s.baits = [];
    Object.assign(g.s.tiger, { x: 6, y: 9, trust: 85, stress: 20, intentHold: 0, eatClock: 0 });
    run(g, 0.5);
    expect(g.s.tiger.intent).toBe('accept_rescue');
  });

  test('light raises stress, calm zone lowers stress and builds trust', () => {
    const g = fresh();
    g.use('light', 14, 8);
    const before = g.s.tiger.stress;
    (g as any).updateMeters(1);
    expect(g.s.tiger.stress).toBeGreaterThan(before + 4);

    g.s.lights = [];
    g.s.tiger.stress = 70;
    g.use('calm', 14, 8);
    (g as any).updateMeters(1);
    expect(g.s.tiger.stress).toBeLessThan(60);
    expect(g.s.tiger.trust).toBeGreaterThan(C.tiger.startTrust);
  });

  test('nearby civilian drains safety and megaphone evacuates to shelter', () => {
    const g = fresh();
    g.s.civilians.push({ id: 1, x: 14.5, y: 8, path: [], state: 'wander', think: 0, press: false });
    (g as any).updateMeters(1);
    expect(g.s.safety).toBeLessThan(100);

    const g2 = fresh();
    Object.assign(g2.s.tiger, { x: 25, y: 9 });
    g2.s.civilians.push({ id: 1, x: 3, y: 6, path: [], state: 'wander', think: 0, press: false });
    g2.use('megaphone', 3, 6);
    expect(g2.s.civilians[0].state).toBe('evac');
    for (let i = 0; i < 600; i++) (g2 as any).updateCivilians(1 / 60);
    expect(g2.s.civilians[0].state).toBe('safe');
  });

  test('the game changes by phase: trees fall and crowds arrive', () => {
    const g = new Game('demo');
    const n = g.s.civilians.length;
    g.s.time = 90 * 0.8;
    (g as any).updatePhase();
    (g as any).updatePhase();
    expect(g.s.phase).toBe(2);
    expect(g.s.civilians.length).toBeGreaterThan(n);
    expect(g.s.terrain.filter((t) => t === 'fallen').length).toBeGreaterThan(0);
  });
});

describe('Tactical Foresight Engine', () => {
  test('never mutates live game state or advances RNG', () => {
    const a = new Game('demo');
    const b = new Game('demo');
    a.use('drone', 14, 8);
    b.use('drone', 14, 8);
    const snapBefore = JSON.stringify(a.s);

    const preview = a.foresight('bait', 11, 8, true);
    expect(preview.valid).toBe(true);
    expect(preview.trustDelta).toBeGreaterThan(0);
    expect(preview.predictedPath.length).toBeGreaterThan(0);
    expect(JSON.stringify(a.s)).toBe(snapBefore);

    // Run both for 10 seconds to prove foresight did not advance RNG
    run(a, 10);
    run(b, 10);
    expect(a.s.tiger.x).toBeCloseTo(b.s.tiger.x, 6);
    expect(a.s.tiger.y).toBeCloseTo(b.s.tiger.y, 6);
  });

  test('confidence drops when tiger is hidden, stale, or panicking, and does not leak hidden location', () => {
    const g = fresh();
    // Tiger hidden and never seen -> low confidence & no live source
    const hiddenPreview = g.foresight('bait', 11, 8);
    expect(hiddenPreview.observedSource).toBe('none');
    expect(hiddenPreview.confidenceLabel).toBe('Low');

    // Scan tiger -> live source, high confidence
    g.use('drone', 14, 8);
    const livePreview = g.foresight('bait', 11, 8);
    expect(livePreview.observedSource).toBe('live');
    expect(livePreview.confidence).toBeGreaterThan(75);

    // Panicking -> confidence degrades sharply
    g.s.tiger.stress = 85;
    const panicPreview = g.foresight('light', 13, 8);
    expect(panicPreview.confidence).toBeLessThanOrEqual(45);
  });
});

describe('Determinism and Dynamic Emergencies', () => {
  test('simulation is strictly deterministic for fixed seeds', () => {
    const a = new Game('standard', 424242);
    const b = new Game('standard', 424242);
    a.use('drone', 14, 8);
    b.use('drone', 14, 8);
    run(a, 50);
    run(b, 50);
    expect(a.s.tiger.x).toBe(b.s.tiger.x);
    expect(a.s.tiger.y).toBe(b.s.tiger.y);
    expect(a.s.tiger.stress).toBe(b.s.tiger.stress);
    expect(a.s.telemetry.emergencies).toEqual(b.s.telemetry.emergencies);
  });

  test('event director avoids opening grace period and respects end cutoff', () => {
    const g = new Game('standard', 12345);
    run(g, C.modes.standard.duration * C.events.graceFraction - 1);
    expect(g.s.telemetry.emergencies).toHaveLength(0);
    expect(g.s.pendingEmergencies).toHaveLength(0);
  });

  test('simultaneous emergencies can fire in mid/late phases without sealing crate', () => {
    const g = new Game('standard', 77);
    g.use('bait', 14, 10);
    run(g, 130);
    const r = findPath({ x: Math.round(g.s.tiger.x), y: Math.round(g.s.tiger.y) }, [CRATE], (i) =>
      g.s.terrain[i] === 'building' || g.s.terrain[i] === 'water' || g.s.terrain[i] === 'fallen' ? Infinity : 1,
    );
    expect(r.reached).toBe(true);
  });
});

describe('outcomes, deadline compliance, and debrief telemetry', () => {
  test('rescue: trusting, calm tiger enters the crate', () => {
    const g = awake(fresh());
    Object.assign(g.s.tiger, { x: 6, y: 9, trust: 90, stress: 20 });
    run(g, 12);
    expect(g.s.outcome).toBe('rescued');
    expect(computeScore(g.s).total).toBeGreaterThan(700);
    const debrief = analyzeMission(g.s);
    expect(g.s.telemetry.samples.length).toBeGreaterThan(2);
    expect(g.s.telemetry.replay.length).toBeGreaterThan(2);
    expect(debrief.avgStress).toBeGreaterThan(0);
  });

  test('a tiger standing off-centre in the crate cell still finishes', () => {
    const g = awake(fresh());
    Object.assign(g.s.tiger, { x: CRATE.x + 0.4, y: CRATE.y - 0.4, trust: 90, stress: 20 });
    run(g, 3);
    expect(g.s.outcome).toBe('rescued');
  });

  test('crate is impassable without trust or while stressed', () => {
    const g = fresh();
    expect(g.tigerCost(CRATE.y * C.grid.cols + CRATE.x)).toBe(Infinity);
    Object.assign(g.s.tiger, { trust: 90, stress: 65 });
    expect(g.crateReady).toBe(false);
  });

  test('failure: timer expiry and forceTimeout deadline compliance', () => {
    const g = fresh();
    g.s.time = g.s.duration - 0.01;
    g.step(0.05);
    expect(g.s.outcome).toBe('timeout');

    const g2 = fresh();
    g2.forceTimeout();
    expect(g2.s.outcome).toBe('timeout');
    expect(g2.s.time).toBe(g2.s.duration);
    expect(g2.use('bait', 10, 10).ok).toBe(false);
  });

  test('failure: escape needs the full hold', () => {
    const g = awake(fresh());
    Object.assign(g.s.tiger, { x: 27, y: 4 });
    run(g, 2);
    expect(g.s.outcome).toBeNull();
    run(g, 2);
    expect(g.s.outcome).toBe('escaped');
  });

  test('failure: meltdown', () => {
    const g = fresh();
    for (let i = 0; i < 6 * 60 && !g.s.outcome; i++) {
      g.s.tiger.stress = 100;
      (g as any).updateMeters(1 / 60);
    }
    expect(g.s.outcome).toBe('meltdown');
  });

  test('failure: civilian safety', () => {
    const g = fresh();
    g.s.safety = 1;
    g.s.civilians.push({ id: 1, x: 14, y: 8, path: [], state: 'wander', think: 0, press: false });
    (g as any).updateMeters(1);
    expect(g.s.outcome).toBe('civilians');
  });

  test('simulation and timer freeze after the match ends', () => {
    const g = fresh();
    g.s.time = g.s.duration - 0.01;
    g.step(0.05);
    const snap = JSON.stringify(g.s);
    run(g, 5);
    g.advance(1);
    expect(JSON.stringify(g.s)).toBe(snap);
    expect(g.use('drone', 5, 5).ok).toBe(false);
  });

  test('a fully boxed-in tiger does not hang the game; timer still ends it', () => {
    const g = awake(fresh());
    const W = C.grid.cols;
    for (let y = 7; y <= 9; y++) {
      for (let x = 13; x <= 15; x++) {
        if (x !== 14 || y !== 8) g.s.terrain[y * W + x] = 'building';
      }
    }
    run(g, 91);
    expect(g.s.outcome).not.toBeNull();
    expect(g.s.outcome).not.toBe('rescued');
    expect(g.s.time).toBeLessThanOrEqual(90);
  });

  test('a new Game is completely clean (restart)', () => {
    const a = new Game('demo');
    run(a, 100);
    const b = new Game('demo');
    expect(b.s.outcome).toBeNull();
    expect(b.s.time).toBe(0);
    expect(b.s.baits).toHaveLength(0);
    expect(b.s.telemetry.actions).toHaveLength(0);
  });
});
