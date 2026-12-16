import { CONFIG as C } from './config';
import { findPath } from './astar';
import { buildTerrain, CRATE, isSolid, SPAWNS } from './map';
import { makeRng } from './rng';
import type { AbilityId, Civilian, FeedItem, GameState, Mode, Outcome, Terrain, Vec, Zone } from './types';

const { cols, rows } = C.grid;
const idx = (x: number, y: number) => y * cols + x;
const cellOf = (p: Vec): Vec => ({ x: Math.round(p.x), y: Math.round(p.y) });
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

export const ABILITY_IDS: AbilityId[] = ['drone', 'light', 'barricade', 'bait', 'megaphone', 'calm'];
export type UseResult = { ok: true } | { ok: false; reason: string };

/** The whole simulation. No React, no DOM, no timers: the host calls advance(dt). */
export class Game {
  s: GameState;
  private rng: () => number;
  private acc = 0;
  private nextId = 1;
  private blocked = new Uint8Array(cols * rows);
  private exits: Vec[] = [];
  private shelters: Vec[] = [];
  private warned = false;
  private wasReady = false;

  constructor(mode: Mode, seed?: number) {
    this.rng = makeRng(mode === 'demo' ? C.modes.demo.seed : (seed ?? (Math.random() * 2 ** 32) | 0));
    const terrain = buildTerrain();
    terrain.forEach((t, i) => {
      const p = { x: i % cols, y: (i / cols) | 0 };
      if (t === 'exit') this.exits.push(p);
      if (t === 'shelter') this.shelters.push(p);
    });
    const spawn = mode === 'demo' ? SPAWNS[0] : SPAWNS[Math.floor(this.rng() * SPAWNS.length)];
    const ab = {} as GameState['abilities'];
    for (const id of ABILITY_IDS) ab[id] = { charges: C.abilities[id].charges, cooldown: 0 };
    this.s = {
      mode, duration: C.modes[mode].duration, time: 0, phase: 0, outcome: null, terrain,
      tiger: {
        ...spawn, stress: C.tiger.startStress, trust: C.tiger.startTrust, path: [], intent: 'resting',
        heading: Math.PI, moving: false, prowlClock: 0, repathClock: 0, eatClock: 0,
        escapeHold: 0, meltdownHold: 0, printClock: 0,
      },
      civilians: [], safety: C.safety.start,
      lights: [], scans: [], calms: [], baits: [], barricades: [], footprints: [], effects: [],
      abilities: ab, feed: [], cues: [], visible: new Uint8Array(cols * rows),
      stressIntegral: 0, baitsEaten: 0, abilitiesUsed: 0,
    };
    this.spawnCivilians(C.civilians.initial, false);
    this.say('Tiger is loose. Drop bait, earn its trust, lead it to the crate.', 'info');
    this.updateFog();
  }

  get crateReady() {
    return this.s.tiger.trust >= C.crate.trustNeeded && this.s.tiger.stress < C.crate.stressMax;
  }
  get timeLeft() { return Math.max(0, this.s.duration - this.s.time); }

  private say(text: string, tone: FeedItem['tone']) {
    this.s.feed.unshift({ id: this.nextId++, t: this.s.time, text, tone });
    this.s.feed.length = Math.min(this.s.feed.length, 30);
  }

  private spawnCivilians(n: number, press: boolean) {
    for (let k = 0; k < n; k++) {
      for (let tries = 0; tries < 300; tries++) {
        const x = Math.floor(this.rng() * cols), y = Math.floor(this.rng() * rows);
        const t = this.s.terrain[idx(x, y)];
        if ((t !== 'road' && t !== 'grass') || this.blocked[idx(x, y)]) continue;
        if (dist({ x, y }, this.s.tiger) < 7 || dist({ x, y }, CRATE) < 4) continue;
        this.s.civilians.push({ id: this.nextId++, x, y, path: [], state: 'wander', think: this.rng() * 2, press });
        break;
      }
    }
  }

  /** Real-time entry point. Converts a variable frame time into fixed simulation steps. */
  advance(dt: number) {
    if (this.s.outcome) return;
    this.acc += Math.min(dt, C.sim.maxFrame);
    while (this.acc >= C.sim.step && !this.s.outcome) {
      this.acc -= C.sim.step;
      this.step(C.sim.step);
    }
  }

  step(dt: number) {
    const s = this.s;
    if (s.outcome) return;
    s.time = Math.min(s.duration, s.time + dt);
    this.updatePhase();
    this.updateTimers(dt);
    this.updateTiger(dt);
    if (s.outcome) return;
    this.updateCivilians(dt);
    this.updateMeters(dt);
    this.updateFog();
    if (s.outcome) return;
    if (s.time >= s.duration) this.end('timeout');
  }

  private end(o: Outcome) {
    this.s.outcome = o;
    this.s.tiger.moving = false;
    this.s.cues.push(o === 'rescued' ? 'win' : 'lose');
  }

  private updatePhase() {
    const s = this.s;
    const next = C.phases[s.phase + 1];
    if (next && s.time / s.duration >= next.at) {
      s.phase++;
      this.say(s.phase === 1 ? 'Monsoon hits. Trees are down and residents are stepping out.' : 'Last night. Press crews are walking TOWARD the tiger for photos. Megaphone them away.', 'warn');
      s.cues.push('phase');
      this.dropTrees(next.fallenTrees);
      this.spawnCivilians(next.crowd, s.phase === 2);
    }
  }

  private dropTrees(n: number) {
    const t = this.s.terrain;
    for (let k = 0, tries = 0; k < n && tries < 400; tries++) {
      const x = Math.floor(this.rng() * cols), y = Math.floor(this.rng() * rows);
      const i = idx(x, y), before = t[i];
      if ((before !== 'grass' && before !== 'forest') || this.blocked[i]) continue;
      if (dist({ x, y }, this.s.tiger) < 3 || dist({ x, y }, CRATE) < 3) continue;
      if (this.s.civilians.some((c) => dist(c, { x, y }) < 1.5)) continue;
      t[i] = 'fallen';
      if (!this.crateReachable()) { t[i] = before; continue; }
      k++;
    }
  }

  private crateReachable(extra: Vec[] = []) {
    const ex = new Set(extra.map((p) => idx(p.x, p.y)));
    return findPath(cellOf(this.s.tiger), [CRATE], (i) =>
      isSolid(this.s.terrain[i]) || this.blocked[i] || ex.has(i) ? Infinity : 1).reached;
  }

  private updateTimers(dt: number) {
    const s = this.s;
    for (const id of ABILITY_IDS) s.abilities[id].cooldown = Math.max(0, s.abilities[id].cooldown - dt);
    const age = <T extends { ttl: number }>(list: T[]) => list.filter((z) => (z.ttl -= dt) > 0);
    s.lights = age(s.lights);
    s.scans = age(s.scans);
    s.calms = age(s.calms);
    s.footprints = age(s.footprints);
    const nb = s.baits.length;
    s.baits = age(s.baits);
    if (s.baits.length < nb) this.say('A bait went cold before the tiger reached it.', 'warn');
    const nbar = s.barricades.length;
    s.barricades = age(s.barricades);
    if (s.barricades.length !== nbar) this.rebuildBlocked();
    s.effects = s.effects.filter((e) => (e.t += dt) < 1.1);
  }

  private rebuildBlocked() {
    this.blocked.fill(0);
    for (const b of this.s.barricades) for (const p of b.cells) this.blocked[idx(p.x, p.y)] = 1;
  }

  /** The Fear–Trust–Route cost field: what each cell "feels like" to the tiger right now. */
  tigerCost = (i: number): number => {
    const s = this.s, t: Terrain = s.terrain[i];
    if (isSolid(t) || this.blocked[i]) return Infinity;
    if (t === 'crate' && !this.crateReady) return Infinity;
    let c: number = C.cost[t as 'grass'];
    const x = i % cols, y = (i / cols) | 0;
    const panic = s.tiger.stress >= C.tiger.panicStress;
    for (const l of s.lights) {
      if ((l.x - x) ** 2 + (l.y - y) ** 2 <= l.radius ** 2) c += C.cost.light * (panic ? C.cost.lightPanicMul : 1);
    }
    for (const p of s.civilians) {
      if (p.state !== 'safe' && Math.abs(p.x - x) <= C.cost.civilianRadius && Math.abs(p.y - y) <= C.cost.civilianRadius) c += C.cost.civilian;
    }
    return c;
  };

  private chooseRoute() {
    const s = this.s, tg = s.tiger, from = cellOf(tg), ph = C.phases[s.phase];
    if (this.crateReady && dist(tg, CRATE) <= C.crate.senseRadius) {
      const r = findPath(from, [CRATE], this.tigerCost);
      if (r.reached) { tg.intent = 'crate'; tg.path = r.path.length ? r.path : [CRATE]; return; }
    }
    if (tg.stress < C.tiger.panicStress) {
      let best: Vec[] | null = null, bestCost = Infinity;
      for (const b of s.baits) {
        if (dist(tg, b) > ph.smell) continue;
        const r = findPath(from, [b], this.tigerCost);
        if (r.reached && r.cost < bestCost) { bestCost = r.cost; best = r.path.length ? r.path : [{ x: b.x, y: b.y }]; }
      }
      if (best) { tg.intent = 'baited'; tg.path = best; return; }
    }
    const r = findPath(from, this.exits, this.tigerCost);
    tg.intent = tg.stress >= C.tiger.panicStress ? 'panic' : 'escaping';
    // already standing in the goal cell: finish walking to its centre
    tg.path = r.path.length || !r.reached ? r.path : [from];
  }

  private updateTiger(dt: number) {
    const s = this.s, tg = s.tiger, T = C.tiger;
    tg.moving = false;
    if (tg.eatClock > 0) { tg.eatClock -= dt; tg.intent = 'eating'; return; }

    const bi = s.baits.findIndex((b) => dist(b, tg) < 0.55);
    if (bi >= 0 && tg.stress < T.panicStress) {
      s.baits.splice(bi, 1);
      s.baitsEaten++;
      tg.trust = clamp(tg.trust + C.abilities.bait.trust);
      tg.stress = clamp(tg.stress + C.abilities.bait.stress);
      tg.eatClock = T.eatTime;
      tg.intent = 'eating';
      tg.path = [];
      tg.repathClock = 0;
      s.cues.push('eat');
      this.say(`Bait taken. Trust is now ${Math.round(tg.trust)}.`, 'good');
      return;
    }

    if (this.crateReady && dist(tg, CRATE) < 0.3) {
      this.say('The door drops softly. STRIPE is safe.', 'good');
      this.end('rescued');
      return;
    }

    const here = cellOf(tg);
    if (s.terrain[idx(here.x, here.y)] === 'exit') {
      if (tg.escapeHold === 0) { this.say(`PERIMETER BREACH in ${T.escapeHold}s. Turn it around!`, 'bad'); s.cues.push('alarm'); }
      tg.escapeHold += dt;
      if (tg.escapeHold >= T.escapeHold) { this.end('escaped'); return; }
    } else tg.escapeHold = 0;

    if (s.time < T.wakeDelay && s.abilitiesUsed === 0) { tg.intent = 'resting'; return; }

    tg.repathClock -= dt;
    if (tg.repathClock <= 0) { tg.repathClock = T.repathEvery; this.chooseRoute(); }

    // While merely escaping, a tiger prowls in bursts: move, stop, listen.
    if (tg.intent === 'escaping' && tg.escapeHold === 0) {
      tg.prowlClock = (tg.prowlClock + dt) % (T.prowlMove + T.prowlPause);
      if (tg.prowlClock > T.prowlMove) return;
    }
    let speed = C.phases[s.phase].tigerSpeed;
    if (tg.intent === 'baited') speed *= T.lureSpeedMul;
    else if (tg.intent === 'crate') speed *= T.crateSpeedMul;
    else if (tg.intent === 'panic') speed *= T.panicSpeedMul;

    let budget = speed * dt;
    while (budget > 0 && tg.path.length) {
      const n = tg.path[0];
      if (this.blocked[idx(n.x, n.y)] || isSolid(s.terrain[idx(n.x, n.y)])) { tg.path = []; tg.repathClock = 0; break; }
      const d = dist(tg, n);
      if (d > 1e-6) { tg.heading = Math.atan2(n.y - tg.y, n.x - tg.x); tg.moving = true; }
      if (d <= budget) { tg.x = n.x; tg.y = n.y; tg.path.shift(); budget -= d; }
      else { tg.x += ((n.x - tg.x) / d) * budget; tg.y += ((n.y - tg.y) / d) * budget; budget = 0; }
    }
    if (tg.moving) {
      tg.printClock -= dt;
      if (tg.printClock <= 0) {
        tg.printClock = C.footprints.every;
        s.footprints.push({ x: tg.x, y: tg.y, heading: tg.heading, ttl: C.footprints.life });
      }
    }
  }

  private civCost = (i: number) => (isSolid(this.s.terrain[i]) || this.blocked[i] ? Infinity : 1);

  private updateCivilians(dt: number) {
    const s = this.s, V = C.civilians;
    for (const c of s.civilians) {
      if (c.state === 'safe') continue;
      c.think -= dt;
      const d = dist(c, s.tiger);
      if (c.press && c.state !== 'evac') {
        // Press crews walk toward the tiger for a photo until the Megaphone moves them.
        if (c.think <= 0) {
          c.think = 1;
          c.path = d > 1.2 ? findPath(cellOf(c), [cellOf(s.tiger)], this.civCost).path : [];
        }
      } else if (c.state !== 'evac') {
        if (d < V.fleeRadius && (c.state !== 'flee' || c.think <= 0)) {
          c.state = 'flee';
          c.think = 0.6;
          c.path = this.fleePath(c);
        } else if (c.state === 'flee' && d > V.fleeRadius + 2) { c.state = 'wander'; c.path = []; }
        else if (c.state === 'wander' && c.think <= 0 && !c.path.length) {
          c.think = 1 + this.rng() * 2.5;
          const goal = { x: clamp(Math.round(c.x + this.rng() * 8 - 4), 0, cols - 1), y: clamp(Math.round(c.y + this.rng() * 8 - 4), 0, rows - 1) };
          if (this.civCost(idx(goal.x, goal.y)) !== Infinity) c.path = findPath(cellOf(c), [goal], this.civCost).path;
        }
      } else if (!c.path.length && c.think <= 0) {
        c.think = 0.5;
        const r = findPath(cellOf(c), this.shelters, this.civCost);
        if (r.reached && !r.path.length) { this.makeSafe(c); continue; }
        c.path = r.path;
      }
      let budget = (c.state === 'evac' ? V.evacSpeed : c.press ? V.pressSpeed : c.state === 'flee' ? V.fleeSpeed : V.wanderSpeed) * dt;
      while (budget > 0 && c.path.length) {
        const n = c.path[0];
        if (this.civCost(idx(n.x, n.y)) === Infinity) { c.path = []; break; }
        const k = dist(c, n);
        if (k <= budget) { c.x = n.x; c.y = n.y; c.path.shift(); budget -= k; }
        else { c.x += ((n.x - c.x) / k) * budget; c.y += ((n.y - c.y) / k) * budget; budget = 0; }
      }
      const h = cellOf(c);
      if (s.terrain[idx(h.x, h.y)] === 'shelter') this.makeSafe(c);
    }
  }

  private makeSafe(c: Civilian) { c.state = 'safe'; c.path = []; }

  private fleePath(c: Civilian): Vec[] {
    let best = cellOf(c), bestD = -1;
    for (let k = 0; k < 8; k++) {
      const p = { x: Math.round(c.x + Math.cos((k * Math.PI) / 4) * 3), y: Math.round(c.y + Math.sin((k * Math.PI) / 4) * 3) };
      if (p.x < 0 || p.y < 0 || p.x >= cols || p.y >= rows || this.civCost(idx(p.x, p.y)) === Infinity) continue;
      const d = dist(p, this.s.tiger);
      if (d > bestD) { bestD = d; best = p; }
    }
    return findPath(cellOf(c), [best], this.civCost).path;
  }

  private updateMeters(dt: number) {
    const s = this.s, tg = s.tiger, S = C.stress;
    let near = 0, danger = 0;
    for (const c of s.civilians) {
      if (c.state === 'safe') continue;
      const d = dist(c, tg);
      if (d < S.nearbyCivilianRadius) near++;
      if (d < C.safety.dangerRadius) danger++;
    }
    const inside = (z: Zone) => dist(z, tg) <= z.radius;
    let ds = C.phases[s.phase].stressDrift + Math.min(near, S.nearbyCivilianCap) * S.perNearbyCivilianPerSec;
    let dtr = 0;
    if (s.lights.some(inside)) { ds += S.inLightPerSec; dtr += C.trust.inLightPerSec; }
    if (tg.stress >= C.tiger.panicStress) ds += S.panicPerSec;
    if (s.calms.some(inside)) { ds += C.abilities.calm.stressPerSec; dtr += C.abilities.calm.trustPerSec; }
    if (tg.stress >= C.tiger.panicStress) dtr += C.trust.panicPerSec;
    tg.stress = clamp(tg.stress + ds * dt);
    tg.trust = clamp(tg.trust + dtr * dt);
    s.stressIntegral += tg.stress * dt;

    if (danger) {
      const F = C.safety;
      const mul = tg.stress >= C.tiger.panicStress ? F.panicMul : tg.stress < F.calmStress ? F.calmMul : 1;
      s.safety = clamp(s.safety - Math.min(danger, F.maxCivsCounted) * F.drainPerCivPerSec * mul * dt);
      if (s.safety <= 0) { this.end('civilians'); return; }
    }
    if (tg.stress >= C.tiger.meltdownStress - 0.5) {
      tg.meltdownHold += dt;
      if (tg.meltdownHold >= C.tiger.meltdownHold) { this.end('meltdown'); return; }
    } else tg.meltdownHold = 0;

    if (tg.stress >= C.tiger.panicStress && !this.warned) {
      this.warned = true;
      this.say('Tiger is PANICKING. It will ignore bait and charge through lights. Use Calm.', 'bad');
      s.cues.push('alarm');
    } else if (tg.stress < C.tiger.panicStress - 10) this.warned = false;
    const ready = this.crateReady;
    if (ready && !this.wasReady) this.say('Tiger will accept the crate now. Bring it within range.', 'good');
    this.wasReady = ready;
  }

  private updateFog() {
    const s = this.s, v = s.visible;
    v.fill(0);
    const reveal = (p: Vec, r: number) => {
      for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(rows - 1, Math.ceil(p.y + r)); y++)
        for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(cols - 1, Math.ceil(p.x + r)); x++)
          if ((x - p.x) ** 2 + (y - p.y) ** 2 <= r * r) v[idx(x, y)] = 1;
    };
    reveal(CRATE, C.fog.crateRadius);
    for (const z of s.scans) reveal(z, z.radius);
    for (const z of s.calms) reveal(z, z.radius);
    for (const z of s.lights) reveal(z, z.radius + C.fog.lightBonus);
    for (const b of s.baits) reveal(b, 1.6);
    for (const c of s.civilians) if (c.state !== 'safe') reveal(c, C.fog.civilianRadius);
  }

  get tigerVisible() {
    const p = cellOf(this.s.tiger);
    return !!this.s.visible[idx(p.x, p.y)] || !!this.s.outcome;
  }

  /** Cells a barricade would occupy, centred on (x, y). */
  barricadeCells(x: number, y: number, vertical: boolean): Vec[] {
    const n = C.abilities.barricade.length, h = (n - 1) >> 1;
    return Array.from({ length: n }, (_, k) => (vertical ? { x, y: y + k - h } : { x: x + k - h, y }))
      .filter((p) => p.x >= 0 && p.y >= 0 && p.x < cols && p.y < rows)
      .filter((p) => !isSolid(this.s.terrain[idx(p.x, p.y)]) && !this.blocked[idx(p.x, p.y)]);
  }

  /** Why an ability cannot be used here, or null if it can. Has no side effects. */
  check(id: AbilityId, x: number, y: number, vertical = false): string | null {
    const s = this.s, a = s.abilities[id];
    if (s.outcome) return 'Mission is over';
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= cols || y >= rows) return 'Outside the map';
    if (a.charges <= 0) return 'No charges left';
    if (a.cooldown > 0) return `Recharging (${a.cooldown.toFixed(1)}s)`;
    const t = s.terrain[idx(x, y)];
    if (id === 'bait') {
      if (isSolid(t) || this.blocked[idx(x, y)] || t === 'exit') return 'Bait needs open ground';
    }
    if (id === 'barricade') {
      const cells = this.barricadeCells(x, y, vertical);
      if (!cells.length) return 'No room for a barricade';
      const tc = cellOf(s.tiger);
      if (cells.some((p) => dist(p, s.tiger) < 1.2 || (p.x === tc.x && p.y === tc.y))) return 'Too close to the tiger';
      if (cells.some((p) => s.terrain[idx(p.x, p.y)] === 'crate')) return 'That blocks the crate';
      if (cells.some((p) => s.civilians.some((c) => c.state !== 'safe' && dist(c, p) < 0.8))) return 'A resident is standing there';
      if (!this.crateReachable(cells)) return 'That would seal off the crate';
    }
    return null;
  }

  use(id: AbilityId, x: number, y: number, vertical = false): UseResult {
    const reason = this.check(id, x, y, vertical);
    if (reason) { this.s.cues.push('deny'); return { ok: false, reason }; }
    const s = this.s, tg = s.tiger, A = C.abilities, p = { x, y };
    s.abilities[id].charges--;
    s.abilities[id].cooldown = A[id].cooldown;
    s.abilitiesUsed++;
    const zone = (r: number, ttl: number): Zone => ({ id: this.nextId++, x, y, radius: r, ttl, max: ttl });
    let radius = 2;
    switch (id) {
      case 'drone':
        s.scans.push(zone(A.drone.radius, A.drone.duration));
        radius = A.drone.radius;
        if (dist(p, tg) <= radius) { tg.stress = clamp(tg.stress + A.drone.stress); this.say('Drone has eyes on the tiger. It heard the rotors.', 'info'); }
        else this.say('Drone sweep: no tiger here.', 'info');
        break;
      case 'light':
        s.lights.push(zone(A.light.radius, A.light.duration));
        radius = A.light.radius;
        this.say('Floodlights up. The tiger will route around them.', 'info');
        break;
      case 'barricade': {
        s.barricades.push({ id: this.nextId++, cells: this.barricadeCells(x, y, vertical), ttl: A.barricade.duration, max: A.barricade.duration });
        this.rebuildBlocked();
        if (dist(p, tg) <= C.stress.barricadeNearRadius) { tg.stress = clamp(tg.stress + C.stress.barricadeNear); this.say('Barricade slammed down close by. That spooked it.', 'warn'); }
        else this.say('Barricade deployed.', 'info');
        break;
      }
      case 'bait':
        s.baits.push({ id: this.nextId++, x, y, ttl: A.bait.duration, max: A.bait.duration });
        this.say('Bait placed. It only works if the tiger can smell it.', 'info');
        break;
      case 'megaphone': {
        radius = A.megaphone.radius;
        let n = 0;
        for (const c of s.civilians) if (c.state !== 'safe' && c.state !== 'evac' && dist(c, p) <= radius) { c.state = 'evac'; c.path = []; c.think = 0; n++; }
        if (dist(p, tg) <= A.megaphone.stressRadius) tg.stress = clamp(tg.stress + A.megaphone.stress);
        this.say(n ? `Police: ${n} resident${n > 1 ? 's' : ''} moving to shelter.` : 'Police: nobody heard that call.', n ? 'good' : 'warn');
        break;
      }
      case 'calm':
        s.calms.push(zone(A.calm.radius, A.calm.duration));
        radius = A.calm.radius;
        this.say('Vet team: calming zone active.', 'info');
        break;
    }
    s.effects.push({ kind: id, x, y, t: 0, radius });
    s.cues.push(id);
    tg.repathClock = 0;
    this.updateFog();
    return { ok: true };
  }
}
