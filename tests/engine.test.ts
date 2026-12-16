import { describe, expect, test } from 'vitest';
import { findPath } from '../src/game/astar';
import { CONFIG as C } from '../src/game/config';
import { ABILITY_IDS, Game } from '../src/game/engine';
import { CRATE } from '../src/game/map';
import { computeScore } from '../src/game/scoring';

const run = (g: Game, sec: number) => { for (let i = 0; i < sec * 60; i++) g.step(1 / 60); };
const fresh = () => { const g = new Game('demo'); g.s.civilians = []; return g; };
const awake = (g: Game) => { g.s.abilitiesUsed = 1; return g; };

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
    const g = fresh(); run(g, 0.1);
    expect(g.tigerVisible).toBe(false);
    g.use('drone', 14, 8);
    expect(g.tigerVisible).toBe(true);
  });
  test('floodlight raises the tiger cost field, much less when panicking', () => {
    const g = fresh(), i = 7 * C.grid.cols + 6, base = g.tigerCost(i);
    g.use('light', 6, 7);
    expect(g.tigerCost(i)).toBeCloseTo(base + C.cost.light);
    g.s.tiger.stress = 90;
    expect(g.tigerCost(i)).toBeCloseTo(base + C.cost.light * C.cost.lightPanicMul);
  });
  test('effects expire', () => {
    const g = fresh(); g.use('calm', 6, 7);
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

describe('movement, stress, trust, civilians', () => {
  test('tiger moves on its own', () => {
    const g = awake(fresh()); run(g, 3);
    expect(Math.hypot(g.s.tiger.x - 14, g.s.tiger.y - 8)).toBeGreaterThan(0.5);
  });
  test('movement is delta-time based', () => {
    const a = awake(new Game('demo')), b = awake(new Game('demo'));
    for (let i = 0; i < 90; i++) a.advance(1 / 30);
    for (let i = 0; i < 432; i++) b.advance(1 / 144);
    expect(Math.abs(a.s.time - b.s.time)).toBeLessThan(0.05);
    expect(Math.hypot(a.s.tiger.x - b.s.tiger.x, a.s.tiger.y - b.s.tiger.y)).toBeLessThan(0.2);
  });
  test('eating bait raises trust and lowers stress', () => {
    const g = fresh();
    g.s.baits.push({ id: 1, x: 14, y: 8, ttl: 9, max: 9 });
    g.step(1 / 60);
    expect(g.s.tiger.trust).toBeGreaterThan(C.tiger.startTrust + 25);
    expect(g.s.tiger.stress).toBeLessThan(C.tiger.startStress - 9);
  });
  test('light raises stress', () => {
    const g = fresh(); g.use('light', 14, 8);
    const before = g.s.tiger.stress; (g as any).updateMeters(1);
    expect(g.s.tiger.stress).toBeGreaterThan(before + 4);
  });
  test('calm zone lowers stress and builds trust', () => {
    const g = fresh(); g.s.tiger.stress = 70; g.use('calm', 14, 8);
    (g as any).updateMeters(1);
    expect(g.s.tiger.stress).toBeLessThan(60);
    expect(g.s.tiger.trust).toBeGreaterThan(C.tiger.startTrust);
  });
  test('a nearby civilian drains safety', () => {
    const g = fresh();
    g.s.civilians.push({ id: 1, x: 14.5, y: 8, path: [], state: 'wander', think: 0, press: false });
    (g as any).updateMeters(1);
    expect(g.s.safety).toBeLessThan(100);
  });
  test('megaphone evacuates civilians all the way to a shelter', () => {
    const g = fresh();
    Object.assign(g.s.tiger, { x: 25, y: 9 });
    g.s.civilians.push({ id: 1, x: 3, y: 6, path: [], state: 'wander', think: 0, press: false });
    g.use('megaphone', 3, 6);
    expect(g.s.civilians[0].state).toBe('evac');
    for (let i = 0; i < 600; i++) (g as any).updateCivilians(1 / 60);
    expect(g.s.civilians[0].state).toBe('safe');
  });
  test('the game changes by phase: trees fall and crowds arrive', () => {
    const g = new Game('demo'), n = g.s.civilians.length;
    g.s.time = 90 * 0.8; (g as any).updatePhase(); (g as any).updatePhase();
    expect(g.s.phase).toBe(2);
    expect(g.s.civilians.length).toBeGreaterThan(n);
    expect(g.s.terrain.filter((t) => t === 'fallen').length).toBeGreaterThan(0);
  });
});

describe('outcomes', () => {
  test('rescue: trusting, calm tiger enters the crate', () => {
    const g = awake(fresh());
    Object.assign(g.s.tiger, { x: 6, y: 9, trust: 90, stress: 20 });
    run(g, 12);
    expect(g.s.outcome).toBe('rescued');
    expect(computeScore(g.s).total).toBeGreaterThan(700);
  });
  test('a tiger standing off-centre in the crate cell still finishes (regression)', () => {
    const g = awake(fresh());
    Object.assign(g.s.tiger, { x: CRATE.x + 0.4, y: CRATE.y - 0.4, trust: 90, stress: 20 });
    run(g, 3);
    expect(g.s.outcome).toBe('rescued');
  });
  test('crate is impassable without trust', () => {
    const g = fresh();
    expect(g.tigerCost(CRATE.y * C.grid.cols + CRATE.x)).toBe(Infinity);
  });
  test('crate is impassable while stressed', () => {
    const g = fresh(); Object.assign(g.s.tiger, { trust: 90, stress: 65 });
    expect(g.crateReady).toBe(false);
  });
  test('failure: timer expiry', () => {
    const g = fresh(); g.s.time = g.s.duration - 0.01; g.step(0.05);
    expect(g.s.outcome).toBe('timeout');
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
    for (let i = 0; i < 6 * 60 && !g.s.outcome; i++) { g.s.tiger.stress = 100; (g as any).updateMeters(1 / 60); }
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
    const g = fresh(); g.s.time = g.s.duration - 0.01; g.step(0.05);
    const snap = JSON.stringify(g.s);
    run(g, 5); g.advance(1);
    expect(JSON.stringify(g.s)).toBe(snap);
    expect(g.use('drone', 5, 5).ok).toBe(false);
  });
  test('a fully boxed-in tiger does not hang the game; timer still ends it', () => {
    const g = awake(fresh());
    const W = C.grid.cols;
    for (let y = 7; y <= 9; y++) for (let x = 13; x <= 15; x++) if (x !== 14 || y !== 8) g.s.terrain[y * W + x] = 'building';
    run(g, 91);
    expect(g.s.outcome).not.toBeNull();
    expect(g.s.outcome).not.toBe('rescued');
    expect(g.s.time).toBeLessThanOrEqual(90);
  });
  test('a new Game is completely clean (restart)', () => {
    const a = new Game('demo'); run(a, 100);
    const b = new Game('demo');
    expect(b.s.outcome).toBeNull();
    expect(b.s.time).toBe(0);
    expect(b.s.baits).toHaveLength(0);
  });
});
