import { findPath } from './astar';
import { buildCellCost, evaluateTigerBrain } from './brain';
import { CONFIG as C } from './config';
import { EventDirector } from './events';
import { computeForesight } from './foresight';
import { buildTerrain, CRATE, isSolid, SPAWNS } from './map';
import { makeRng } from './rng';
import type {
  AbilityId,
  ActionRecord,
  Civilian,
  FeedItem,
  ForesightPreview,
  GameState,
  Mode,
  Outcome,
  Vec,
  Zone,
} from './types';

const { cols, rows } = C.grid;
const idx = (x: number, y: number) => y * cols + x;
const cellOf = (p: Vec): Vec => ({ x: Math.round(p.x), y: Math.round(p.y) });
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

export const ABILITY_IDS: AbilityId[] = ['drone', 'light', 'barricade', 'bait', 'megaphone', 'calm'];
export type UseResult = { ok: true } | { ok: false; reason: string };

/** The whole simulation. No React, no DOM, no timers: the host calls advance(dt) or step(dt). */
export class Game {
  s: GameState;
  private rng: () => number;
  private acc = 0;
  private nextIdCounter = 1;
  private blocked = new Uint8Array(cols * rows);
  private exits: Vec[] = [];
  private shelters: Vec[] = [];
  private forestCover: Vec[] = [];
  private warned = false;
  private wasReady = false;
  private pingClock = 1.2;
  private eventDirector: EventDirector;
  private pendingActionFollowups: { action: ActionRecord; evalAt: number }[] = [];

  constructor(mode: Mode, seed?: number) {
    const chosenSeed =
      mode === 'demo'
        ? C.modes.demo.seed
        : (seed ?? (Math.random() * 2 ** 32) | 0);
    this.rng = makeRng(chosenSeed);
    const terrain = buildTerrain();
    terrain.forEach((t, i) => {
      const p = { x: i % cols, y: (i / cols) | 0 };
      if (t === 'exit') this.exits.push(p);
      if (t === 'shelter') this.shelters.push(p);
      if (t === 'forest') this.forestCover.push(p);
    });
    const spawn = mode === 'demo' ? SPAWNS[0] : SPAWNS[Math.floor(this.rng() * SPAWNS.length)];
    const ab = {} as GameState['abilities'];
    for (const id of ABILITY_IDS) {
      const baseCharges = C.abilities[id].charges;
      ab[id] = {
        charges: mode === 'crisis' && id === 'calm' ? Math.max(2, baseCharges - 1) : baseCharges,
        cooldown: 0,
      };
    }

    const startStress = mode === 'crisis' ? C.tiger.startStress + 8 : C.tiger.startStress;
    this.s = {
      mode,
      duration: C.modes[mode].duration,
      time: 0,
      phase: 0,
      outcome: null,
      terrain,
      tiger: {
        ...spawn,
        stress: startStress,
        trust: C.tiger.startTrust,
        satiation: 0,
        path: [],
        intent: 'resting',
        intentHold: 0,
        heading: Math.PI,
        moving: false,
        prowlClock: 0,
        repathClock: 0,
        eatClock: 0,
        escapeHold: 0,
        meltdownHold: 0,
        printClock: 0,
        recentBaitPenalty: 0,
        lastBaitTime: -999,
        decision: {
          chosen: 'resting',
          scores: { resting: 100 },
          summary: 'Resting in dense forest cover — assessing territory.',
          drivers: ['Opening calm'],
        },
      },
      civilians: [],
      safety: C.safety.start,
      lights: [],
      scans: [],
      calms: [],
      baits: [],
      barricades: [],
      footprints: [],
      effects: [],
      abilities: ab,
      feed: [],
      cues: [],
      visible: new Uint8Array(cols * rows),
      disturbance: new Float32Array(cols * rows),
      pendingEmergencies: [],
      activeEmergencies: [],
      pings: [],
      lastKnownTiger: null,
      droneInterferenceTtl: 0,
      powerFailureTtl: 0,
      recentInterventionClock: 0,
      stressIntegral: 0,
      baitsEaten: 0,
      abilitiesUsed: 0,
      telemetry: {
        samples: [],
        actions: [],
        emergencies: [],
        replay: [],
        lastSampleTime: -1,
        lastReplayTime: -1,
      },
    };

    this.eventDirector = new EventDirector({
      s: this.s,
      rng: this.rng,
      nextId: () => this.nextIdCounter++,
      blocked: this.blocked,
      exits: this.exits,
      say: (text, tone, radio) => this.say(text, tone, radio),
      crateReachable: (extra) => this.crateReachable(extra),
      spawnCiviliansNear: (x, y, count, press) => this.spawnCiviliansNear(x, y, count, press),
    });

    this.spawnCivilians(C.civilians.initial, false);
    this.say(
      'Tiger is loose. Deploy Drone (1) to locate, Bait (4) to earn trust, and guide it to the Crate.',
      'info',
      'Range Officer: Command online. Remember — control costs trust.',
    );
    this.updateFog();
    this.recordTelemetry(true);
  }

  get crateReady() {
    return this.s.tiger.trust >= C.crate.trustNeeded && this.s.tiger.stress < C.crate.stressMax;
  }

  get timeLeft() {
    return Math.max(0, this.s.duration - this.s.time);
  }

  private say(text: string, tone: FeedItem['tone'], radio?: string) {
    this.s.feed.unshift({ id: this.nextIdCounter++, t: this.s.time, text, tone, radio });
    this.s.feed.length = Math.min(this.s.feed.length, 36);
  }

  private spawnCivilians(n: number, press: boolean) {
    for (let k = 0; k < n; k++) {
      for (let tries = 0; tries < 300; tries++) {
        const x = Math.floor(this.rng() * cols);
        const y = Math.floor(this.rng() * rows);
        const t = this.s.terrain[idx(x, y)];
        if ((t !== 'road' && t !== 'grass') || this.blocked[idx(x, y)]) continue;
        if (dist({ x, y }, this.s.tiger) < 7 || dist({ x, y }, CRATE) < 4) continue;
        this.s.civilians.push({
          id: this.nextIdCounter++,
          x,
          y,
          path: [],
          state: 'wander',
          think: this.rng() * 2,
          press,
        });
        break;
      }
    }
  }

  private spawnCiviliansNear(cx: number, cy: number, count: number, press: boolean) {
    for (let k = 0; k < count; k++) {
      for (let tries = 0; tries < 60; tries++) {
        const x = clamp(Math.round(cx + (this.rng() * 4 - 2)), 1, cols - 2);
        const y = clamp(Math.round(cy + (this.rng() * 4 - 2)), 1, rows - 2);
        const t = this.s.terrain[idx(x, y)];
        if (isSolid(t) || this.blocked[idx(x, y)] || t === 'exit' || t === 'crate') continue;
        if (dist({ x, y }, this.s.tiger) < 3.5) continue;
        this.s.civilians.push({
          id: this.nextIdCounter++,
          x,
          y,
          path: [],
          state: 'wander',
          think: 0.4,
          press,
        });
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

  /** Hard monotonic wall-clock timeout enforcement; cannot be bypassed by pause/help/backgrounding. */
  forceTimeout() {
    if (this.s.outcome) return;
    this.s.time = this.s.duration;
    this.say('Match deadline expired — operation closed.', 'bad', 'Range Officer: 8-day operational window closed.');
    this.end('timeout');
  }

  step(dt: number) {
    const s = this.s;
    if (s.outcome) return;
    s.time = Math.min(s.duration, s.time + dt);
    this.updatePhase();
    this.updateTimers(dt);
    this.updateDisturbance(dt);
    this.eventDirector.update(dt);
    this.updateTiger(dt);
    if (s.outcome) return;
    this.updateCivilians(dt);
    this.updateMeters(dt);
    this.updateFog();
    this.updateObservations(dt);
    this.updateActionFollowups();
    this.recordTelemetry(false);
    if (s.outcome) return;
    if (s.time >= s.duration) this.end('timeout');
  }

  private end(o: Outcome) {
    this.s.outcome = o;
    this.s.tiger.moving = false;
    this.s.cues.push(o === 'rescued' ? 'win' : 'lose');
    this.finalizeActionFollowups();
    this.recordTelemetry(true);
  }

  private updatePhase() {
    const s = this.s;
    const next = C.phases[s.phase + 1];
    if (next && s.time / s.duration >= next.at) {
      s.phase++;
      this.say(
        s.phase === 1
          ? 'Monsoon hits! Rain drives the tiger toward shelter; fallen trees block paths.'
          : 'Last night! Dusk fades to storm dark — press crews are approaching for photos.',
        'warn',
        s.phase === 1
          ? 'Vet Team: Rain reduces visibility; tiger will favour dense canopy cover.'
          : 'Police Dispatch: Media vehicles near perimeter — keep Megaphone ready!',
      );
      s.cues.push('phase');
      if (s.phase === 1) s.cues.push('thunder');
      this.dropTrees(next.fallenTrees);
      this.spawnCivilians(next.crowd, s.phase === 2);
    }
  }

  private dropTrees(n: number) {
    const t = this.s.terrain;
    for (let k = 0, tries = 0; k < n && tries < 400; tries++) {
      const x = Math.floor(this.rng() * cols);
      const y = Math.floor(this.rng() * rows);
      const i = idx(x, y);
      const before = t[i];
      if ((before !== 'grass' && before !== 'forest') || this.blocked[i]) continue;
      if (dist({ x, y }, this.s.tiger) < 3 || dist({ x, y }, CRATE) < 3) continue;
      if (this.s.civilians.some((c) => dist(c, { x, y }) < 1.5)) continue;
      t[i] = 'fallen';
      if (!this.crateReachable()) {
        t[i] = before;
        continue;
      }
      k++;
    }
  }

  private crateReachable(extra: Vec[] = []) {
    const ex = new Set(extra.map((p) => idx(p.x, p.y)));
    return findPath(cellOf(this.s.tiger), [CRATE], (i) =>
      isSolid(this.s.terrain[i]) || this.blocked[i] || ex.has(i) ? Infinity : 1,
    ).reached;
  }

  private updateTimers(dt: number) {
    const s = this.s;
    for (const id of ABILITY_IDS) s.abilities[id].cooldown = Math.max(0, s.abilities[id].cooldown - dt);
    const age = <T extends { ttl: number }>(list: T[]) => list.filter((z) => (z.ttl -= dt) > 0);
    s.lights = age(s.lights);
    s.scans = age(s.scans);
    s.calms = age(s.calms);
    s.footprints = age(s.footprints);
    s.pings = age(s.pings);
    const nb = s.baits.length;
    s.baits = age(s.baits);
    if (s.baits.length < nb) this.say('A bait went cold before the tiger reached it.', 'warn');
    const nbar = s.barricades.length;
    s.barricades = age(s.barricades);
    if (s.barricades.length !== nbar) this.rebuildBlocked();
    s.effects = s.effects.filter((e) => (e.t += dt) < 1.1);
    s.recentInterventionClock = Math.max(0, s.recentInterventionClock - dt);
    s.tiger.satiation = Math.max(0, s.tiger.satiation - C.tiger.satiationDecayPerSec * dt);
    s.tiger.intentHold = Math.max(0, s.tiger.intentHold - dt);
  }

  private updateDisturbance(dt: number) {
    const s = this.s;
    const mem = s.disturbance;
    for (let i = 0; i < mem.length; i++) {
      if (mem[i] > 0) mem[i] = Math.max(0, mem[i] - C.memory.decayPerSec * dt);
    }
    const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;
    for (const l of s.lights) {
      const r = Math.min(C.memory.lightRadius, l.radius * powerScale + 0.5);
      this.addDisturbance(l.x, l.y, r, C.memory.lightPerSec * dt);
    }
  }

  private addDisturbance(cx: number, cy: number, radius: number, amount: number) {
    const mem = this.s.disturbance;
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(rows - 1, Math.ceil(cy + radius)); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(cols - 1, Math.ceil(cx + radius)); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= radius) {
          const falloff = 1 - d / (radius + 0.5);
          const k = idx(x, y);
          mem[k] = Math.min(C.memory.maxCellHeat, mem[k] + amount * falloff);
        }
      }
    }
  }

  private rebuildBlocked() {
    this.blocked.fill(0);
    for (const b of this.s.barricades) for (const p of b.cells) this.blocked[idx(p.x, p.y)] = 1;
  }

  /** The Fear–Trust–Route cost field: what each cell "feels like" to the tiger right now. */
  tigerCost = (i: number): number => {
    return buildCellCost(this.s, this.blocked, this.crateReady)(i);
  };

  private chooseRoute() {
    const s = this.s;
    const tg = s.tiger;
    const choice = evaluateTigerBrain(s, {
      exits: this.exits,
      forestCover: this.forestCover,
      blocked: this.blocked,
      crateReady: this.crateReady,
      tigerCost: this.tigerCost,
    });
    if (choice.intent !== tg.intent) {
      tg.intentHold = C.tiger.minIntentHold;
    }
    tg.intent = choice.intent;
    tg.path = choice.path;
    tg.decision = choice.decision;
  }

  private updateTiger(dt: number) {
    const s = this.s;
    const tg = s.tiger;
    const T = C.tiger;
    tg.moving = false;
    if (tg.eatClock > 0) {
      tg.eatClock -= dt;
      tg.intent = 'eating';
      tg.decision = {
        chosen: 'eating',
        scores: { eating: 100 },
        summary: 'Feeding on bait — calm and building trust.',
        drivers: ['Consuming bait'],
      };
      return;
    }

    const bi = s.baits.findIndex((b) => dist(b, tg) < 0.55);
    if (bi >= 0 && tg.stress < T.panicStress) {
      s.baits.splice(bi, 1);
      s.baitsEaten++;
      const rapidRepeat = s.time - tg.lastBaitTime < T.baitRepeatWindow || tg.satiation > 4;
      const trustGain = rapidRepeat ? C.abilities.bait.minRepeatTrust : C.abilities.bait.trust;
      const stressChange = rapidRepeat ? Math.round(C.abilities.bait.stress * 0.5) : C.abilities.bait.stress;

      tg.trust = clamp(tg.trust + trustGain);
      tg.stress = clamp(tg.stress + stressChange);
      tg.satiation = T.satiationGain;
      tg.lastBaitTime = s.time;
      tg.eatClock = T.eatTime;
      tg.intent = 'eating';
      tg.intentHold = 0;
      tg.path = [];
      tg.repathClock = 0;
      s.cues.push('eat');
      this.say(
        rapidRepeat
          ? `Bait eaten while still satiated (+${trustGain} Trust — space baits out for full trust).`
          : `Bait eaten! Trust is now ${Math.round(tg.trust)}.`,
        rapidRepeat ? 'info' : 'good',
      );
      return;
    }

    if (this.crateReady && dist(tg, CRATE) < 0.35) {
      this.say('The enclosure door closes softly. STRIPE is safe.', 'good', 'Vet Team: Tiger secured inside transport crate. Zero injuries!');
      this.end('rescued');
      return;
    }

    const here = cellOf(tg);
    if (s.terrain[idx(here.x, here.y)] === 'exit') {
      if (tg.escapeHold === 0) {
        this.say(`PERIMETER BREACH in ${T.escapeHold}s. Turn it around!`, 'bad', 'Police Dispatch: Tiger stepped onto city boundary road!');
        s.cues.push('alarm');
      }
      tg.escapeHold += dt;
      if (tg.escapeHold >= T.escapeHold) {
        this.end('escaped');
        return;
      }
    } else {
      tg.escapeHold = 0;
    }

    if (s.time < T.wakeDelay && s.abilitiesUsed === 0) {
      tg.intent = 'resting';
      return;
    }

    tg.repathClock -= dt;
    if (tg.repathClock <= 0) {
      tg.repathClock = T.repathEvery;
      this.chooseRoute();
    }

    // While exploring or heading to city without panic, tiger prowls in natural bursts
    if ((tg.intent === 'escape_city' || tg.intent === 'explore') && tg.escapeHold === 0) {
      tg.prowlClock = (tg.prowlClock + dt) % (T.prowlMove + T.prowlPause);
      if (tg.prowlClock > T.prowlMove) return;
    }

    let speed = C.phases[s.phase].tigerSpeed * (s.mode === 'crisis' ? 1.08 : 1);
    if (tg.intent === 'follow_food') speed *= T.lureSpeedMul;
    else if (tg.intent === 'accept_rescue') speed *= T.crateSpeedMul;
    else if (tg.intent === 'panic') speed *= T.panicSpeedMul;
    else if (tg.intent === 'avoid_threats') speed *= T.avoidSpeedMul;
    else if (tg.intent === 'seek_shelter') speed *= T.shelterSpeedMul;
    else if (tg.intent === 'explore') speed *= T.exploreSpeedMul;

    let budget = speed * dt;
    while (budget > 0 && tg.path.length) {
      const n = tg.path[0];
      if (this.blocked[idx(n.x, n.y)] || isSolid(s.terrain[idx(n.x, n.y)])) {
        tg.path = [];
        tg.repathClock = 0;
        break;
      }
      const d = dist(tg, n);
      if (d > 1e-6) {
        tg.heading = Math.atan2(n.y - tg.y, n.x - tg.x);
        tg.moving = true;
      }
      if (d <= budget) {
        tg.x = n.x;
        tg.y = n.y;
        tg.path.shift();
        budget -= d;
      } else {
        tg.x += ((n.x - tg.x) / d) * budget;
        tg.y += ((n.y - tg.y) / d) * budget;
        budget = 0;
      }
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
    const s = this.s;
    const V = C.civilians;
    for (const c of s.civilians) {
      if (c.state === 'safe') continue;
      c.think -= dt;
      const d = dist(c, s.tiger);
      if (c.press && c.state !== 'evac') {
        if (c.think <= 0) {
          c.think = 1;
          // Press moves toward last known / live tiger sector
          const target = s.lastKnownTiger ? cellOf(s.lastKnownTiger) : cellOf(s.tiger);
          c.path = d > 1.2 ? findPath(cellOf(c), [target], this.civCost).path : [];
        }
      } else if (c.state !== 'evac') {
        if (d < V.fleeRadius && (c.state !== 'flee' || c.think <= 0)) {
          c.state = 'flee';
          c.think = 0.6;
          c.path = this.fleePath(c);
        } else if (c.state === 'flee' && d > V.fleeRadius + 2) {
          c.state = 'wander';
          c.path = [];
        } else if (c.state === 'wander' && c.think <= 0 && !c.path.length) {
          c.think = 1 + this.rng() * 2.5;
          const goal = {
            x: clamp(Math.round(c.x + this.rng() * 8 - 4), 0, cols - 1),
            y: clamp(Math.round(c.y + this.rng() * 8 - 4), 0, rows - 1),
          };
          if (this.civCost(idx(goal.x, goal.y)) !== Infinity) {
            c.path = findPath(cellOf(c), [goal], this.civCost).path;
          }
        }
      } else if (!c.path.length && c.think <= 0) {
        c.think = 0.5;
        const r = findPath(cellOf(c), this.shelters, this.civCost);
        if (r.reached && !r.path.length) {
          this.makeSafe(c);
          continue;
        }
        c.path = r.path;
      }
      const speed =
        c.state === 'evac'
          ? V.evacSpeed
          : c.press
            ? V.pressSpeed
            : c.state === 'flee'
              ? V.fleeSpeed
              : V.wanderSpeed;
      let budget = speed * dt;
      while (budget > 0 && c.path.length) {
        const n = c.path[0];
        if (this.civCost(idx(n.x, n.y)) === Infinity) {
          c.path = [];
          break;
        }
        const k = dist(c, n);
        if (k <= budget) {
          c.x = n.x;
          c.y = n.y;
          c.path.shift();
          budget -= k;
        } else {
          c.x += ((n.x - c.x) / k) * budget;
          c.y += ((n.y - c.y) / k) * budget;
          budget = 0;
        }
      }
      const h = cellOf(c);
      if (s.terrain[idx(h.x, h.y)] === 'shelter') this.makeSafe(c);
    }
  }

  private makeSafe(c: Civilian) {
    c.state = 'safe';
    c.path = [];
  }

  private fleePath(c: Civilian): Vec[] {
    let best = cellOf(c);
    let bestD = -1;
    for (let k = 0; k < 8; k++) {
      const p = {
        x: Math.round(c.x + Math.cos((k * Math.PI) / 4) * 3),
        y: Math.round(c.y + Math.sin((k * Math.PI) / 4) * 3),
      };
      if (p.x < 0 || p.y < 0 || p.x >= cols || p.y >= rows || this.civCost(idx(p.x, p.y)) === Infinity) continue;
      const d = dist(p, this.s.tiger);
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    return findPath(cellOf(c), [best], this.civCost).path;
  }

  private updateMeters(dt: number) {
    const s = this.s;
    const tg = s.tiger;
    const S = C.stress;
    let near = 0;
    let danger = 0;
    for (const c of s.civilians) {
      if (c.state === 'safe') continue;
      const d = dist(c, tg);
      if (d < S.nearbyCivilianRadius) near++;
      if (d < C.safety.dangerRadius) danger++;
    }
    const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;
    const insideLight = (z: Zone) => dist(z, tg) <= z.radius * powerScale;
    const insideCalm = (z: Zone) => dist(z, tg) <= z.radius;

    let ds = C.phases[s.phase].stressDrift + Math.min(near, S.nearbyCivilianCap) * S.perNearbyCivilianPerSec;
    let dtr = 0;
    if (s.lights.some(insideLight)) {
      ds += S.inLightPerSec;
      dtr += C.trust.inLightPerSec;
    }
    if (tg.stress >= C.tiger.panicStress) {
      ds += S.panicPerSec;
      dtr += C.trust.panicPerSec;
    }
    if (s.calms.some(insideCalm)) {
      ds += C.abilities.calm.stressPerSec;
      dtr += C.abilities.calm.trustPerSec;
    }
    tg.stress = clamp(tg.stress + ds * dt);
    tg.trust = clamp(tg.trust + dtr * dt);
    s.stressIntegral += tg.stress * dt;

    if (danger) {
      const F = C.safety;
      const mul = tg.stress >= C.tiger.panicStress ? F.panicMul : tg.stress < F.calmStress ? F.calmMul : 1;
      s.safety = clamp(s.safety - Math.min(danger, F.maxCivsCounted) * F.drainPerCivPerSec * mul * dt);
      if (s.safety <= 0) {
        this.end('civilians');
        return;
      }
    }
    if (tg.stress >= C.tiger.meltdownStress - 0.5) {
      tg.meltdownHold += dt;
      if (tg.meltdownHold >= C.tiger.meltdownHold) {
        this.end('meltdown');
        return;
      }
    } else {
      tg.meltdownHold = 0;
    }

    if (tg.stress >= C.tiger.panicStress && !this.warned) {
      this.warned = true;
      this.say(
        'Tiger is PANICKING! It ignores bait and charges through lights. Deploy Vet Calm (6)!',
        'bad',
        'Vet Team: Adrenaline spike — Vet Calm required immediately!',
      );
      s.cues.push('alarm');
    } else if (tg.stress < C.tiger.panicExitStress - 5) {
      this.warned = false;
    }

    const ready = this.crateReady;
    if (ready && !this.wasReady) {
      this.say(
        'Rescue enclosure UNLOCKED! Lure STRIPE within 9 tiles of the green crate.',
        'good',
        'Vet Team: Trust threshold reached — enclosure gate is open.',
      );
    }
    this.wasReady = ready;
  }

  private updateFog() {
    const s = this.s;
    const v = s.visible;
    v.fill(0);
    const reveal = (p: Vec, r: number) => {
      for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(rows - 1, Math.ceil(p.y + r)); y++) {
        for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(cols - 1, Math.ceil(p.x + r)); x++) {
          if ((x - p.x) ** 2 + (y - p.y) ** 2 <= r * r) v[idx(x, y)] = 1;
        }
      }
    };
    reveal(CRATE, C.fog.crateRadius);
    for (const z of s.scans) reveal(z, z.radius);
    for (const z of s.calms) reveal(z, z.radius);
    const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;
    for (const z of s.lights) reveal(z, z.radius * powerScale + C.fog.lightBonus);
    for (const b of s.baits) reveal(b, 1.6);
    for (const c of s.civilians) if (c.state !== 'safe') reveal(c, C.fog.civilianRadius);
  }

  private updateObservations(dt: number) {
    const s = this.s;
    const tg = s.tiger;
    if (this.tigerVisible) {
      s.lastKnownTiger = {
        x: tg.x,
        y: tg.y,
        time: s.time,
        stress: tg.stress,
        trust: tg.trust,
        intent: tg.intent,
        heading: tg.heading,
        path: tg.path.map((p) => ({ ...p })),
        decision: { ...tg.decision, scores: { ...tg.decision.scores }, drivers: [...tg.decision.drivers] },
      };
      this.pingClock = 0.8;
    } else {
      this.pingClock -= dt;
      if (this.pingClock <= 0) {
        this.pingClock = 2.5;
        const px = clamp(tg.x + (this.rng() * 5 - 2.5), 1, cols - 2);
        const py = clamp(tg.y + (this.rng() * 5 - 2.5), 1, rows - 2);
        s.pings.unshift({
          x: px,
          y: py,
          ttl: 2.4,
          max: 2.4,
          unverified: false,
          label: 'growl heard',
        });
        s.pings.length = Math.min(s.pings.length, 4);
      }
    }
  }

  private updateActionFollowups() {
    const s = this.s;
    const keep: typeof this.pendingActionFollowups = [];
    for (const item of this.pendingActionFollowups) {
      if (s.time >= item.evalAt) {
        this.scoreActionRecord(item.action);
      } else {
        keep.push(item);
      }
    }
    this.pendingActionFollowups = keep;
  }

  private finalizeActionFollowups() {
    for (const item of this.pendingActionFollowups) {
      this.scoreActionRecord(item.action);
    }
    this.pendingActionFollowups = [];
  }

  private scoreActionRecord(a: ActionRecord) {
    const s = this.s;
    a.stressAfter = s.tiger.stress;
    a.trustAfter = s.tiger.trust;
    a.safetyAfter = s.safety;
    const dStress = a.stressAfter - a.stressBefore;
    const dTrust = a.trustAfter - a.trustBefore;
    let impact = dTrust * 1.8 - dStress * 1.4 + a.civsAffected * 14;
    if (a.ability === 'drone' && a.distToTiger <= C.abilities.drone.radius) impact += 12;
    if (a.ability === 'barricade' && a.distToTiger > C.stress.barricadeNearRadius && a.distToTiger < 8) impact += 10;
    if (a.ability === 'light' && a.distToTiger <= C.abilities.light.radius) impact -= 12;
    a.scoreImpact = Math.round(impact);
    if (a.scoreImpact >= 15) {
      a.note =
        a.ability === 'calm'
          ? 'Stabilized rising fear and restored trust.'
          : a.ability === 'megaphone'
            ? `Evacuated ${a.civsAffected} resident${a.civsAffected > 1 ? 's' : ''} out of danger.`
            : a.ability === 'bait'
              ? 'Well-paced lure earned trust and steered tiger inland.'
              : 'Strong tactical positioning.';
    } else if (a.scoreImpact <= -10) {
      a.note =
        a.ability === 'light' || a.ability === 'barricade' || a.ability === 'megaphone'
          ? 'Triggered sharp fear spike near the tiger.'
          : 'Low tactical return.';
    } else {
      a.note = a.ability === 'drone' && a.distToTiger > C.abilities.drone.radius ? 'Cleared empty fog sector.' : 'Standard tactical adjustment.';
    }
  }

  private recordTelemetry(force: boolean) {
    const s = this.s;
    const T = s.telemetry;
    if (force || s.time - T.lastSampleTime >= 1.0) {
      T.lastSampleTime = s.time;
      T.samples.push({
        t: Number(s.time.toFixed(2)),
        stress: Number(s.tiger.stress.toFixed(1)),
        trust: Number(s.tiger.trust.toFixed(1)),
        safety: Number(s.safety.toFixed(1)),
        tigerX: Number(s.tiger.x.toFixed(2)),
        tigerY: Number(s.tiger.y.toFixed(2)),
        intent: s.tiger.intent,
        visible: this.tigerVisible,
      });
    }
    if (force || s.time - T.lastReplayTime >= 0.5) {
      T.lastReplayTime = s.time;
      T.replay.push({
        t: Number(s.time.toFixed(2)),
        tigerX: Number(s.tiger.x.toFixed(2)),
        tigerY: Number(s.tiger.y.toFixed(2)),
        heading: s.tiger.heading,
        intent: s.tiger.intent,
        stress: Math.round(s.tiger.stress),
        trust: Math.round(s.tiger.trust),
        baits: s.baits.map((b) => ({ x: b.x, y: b.y })),
        lights: s.lights.map((l) => ({ x: l.x, y: l.y })),
        calms: s.calms.map((c) => ({ x: c.x, y: c.y })),
        scans: s.scans.map((sc) => ({ x: sc.x, y: sc.y })),
        barricades: s.barricades.map((b) => b.cells.map((c) => ({ x: c.x, y: c.y }))),
      });
    }
  }

  get tigerVisible() {
    const p = cellOf(this.s.tiger);
    return !!this.s.visible[idx(p.x, p.y)] || !!this.s.outcome;
  }

  /** Cells a barricade would occupy, centred on (x, y). */
  barricadeCells(x: number, y: number, vertical: boolean): Vec[] {
    const n = C.abilities.barricade.length;
    const h = (n - 1) >> 1;
    return Array.from({ length: n }, (_, k) => (vertical ? { x, y: y + k - h } : { x: x + k - h, y }))
      .filter((p) => p.x >= 0 && p.y >= 0 && p.x < cols && p.y < rows)
      .filter((p) => !isSolid(this.s.terrain[idx(p.x, p.y)]) && !this.blocked[idx(p.x, p.y)]);
  }

  /** Why an ability cannot be used here, or null if it can. Has no side effects. */
  check(id: AbilityId, x: number, y: number, vertical = false): string | null {
    const s = this.s;
    const a = s.abilities[id];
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

  /** Read-only Tactical Foresight preview. Never mutates state or advances RNG. */
  foresight(id: AbilityId, x: number, y: number, vertical = false): ForesightPreview {
    const reason = this.check(id, x, y, vertical);
    const cells = id === 'barricade' ? this.barricadeCells(x, y, vertical) : [];
    return computeForesight({
      state: this.s,
      tigerVisible: this.tigerVisible,
      exits: this.exits,
      forestCover: this.forestCover,
      blocked: this.blocked,
      barricadeCells: cells,
      checkReason: reason,
      ability: id,
      x,
      y,
      vertical,
    });
  }

  use(id: AbilityId, x: number, y: number, vertical = false): UseResult {
    const reason = this.check(id, x, y, vertical);
    if (reason) {
      this.s.cues.push('deny');
      return { ok: false, reason };
    }
    const s = this.s;
    const tg = s.tiger;
    const A = C.abilities;
    const p = { x, y };
    const visBefore = this.tigerVisible;
    const stressBefore = tg.stress;
    const trustBefore = tg.trust;
    const safetyBefore = s.safety;
    const dToTiger = dist(p, tg);

    s.abilities[id].charges--;
    s.abilities[id].cooldown = A[id].cooldown;
    s.abilitiesUsed++;
    s.recentInterventionClock = 4;

    const zone = (r: number, ttl: number): Zone => ({
      id: this.nextIdCounter++,
      x,
      y,
      radius: r,
      ttl,
      max: ttl,
    });
    let radius = 2;
    let civsAffected = 0;

    switch (id) {
      case 'drone': {
        const effRadius =
          s.droneInterferenceTtl > 0 ? A.drone.radius * C.events.droneInterferenceScale : A.drone.radius;
        s.scans.push(zone(effRadius, A.drone.duration));
        radius = effRadius;
        this.addDisturbance(x, y, C.memory.droneRadius, C.memory.droneBurst);
        if (dToTiger <= radius) {
          tg.stress = clamp(tg.stress + A.drone.stress);
          this.say('Drone locked visual on STRIPE. Rotor noise raised fear slightly.', 'info', 'Drone Operator: Target acquired — live corridor online.');
        } else {
          this.say('Drone sweep complete: no tiger in this sector.', 'info');
        }
        break;
      }
      case 'light':
        s.lights.push(zone(A.light.radius, A.light.duration));
        radius = A.light.radius;
        this.say('Floodlights deployed. Tiger will avoid illuminated glare unless panicking.', 'info');
        break;
      case 'barricade': {
        s.barricades.push({
          id: this.nextIdCounter++,
          cells: this.barricadeCells(x, y, vertical),
          ttl: A.barricade.duration,
          max: A.barricade.duration,
        });
        this.rebuildBlocked();
        this.addDisturbance(x, y, C.memory.barricadeRadius, C.memory.barricadeBurst);
        if (dToTiger <= C.stress.barricadeNearRadius) {
          tg.stress = clamp(tg.stress + C.stress.barricadeNear);
          this.say('Barricade deployed close by — noise startled STRIPE.', 'warn');
        } else {
          this.say('Barricade perimeter established for 24s.', 'info');
        }
        break;
      }
      case 'bait':
        s.baits.push({ id: this.nextIdCounter++, x, y, ttl: A.bait.duration, max: A.bait.duration });
        this.say('Bait placed. Tiger will track scent if within range and not panicking.', 'info');
        break;
      case 'megaphone': {
        radius = A.megaphone.radius;
        for (const c of s.civilians) {
          if (c.state !== 'safe' && c.state !== 'evac' && dist(c, p) <= radius) {
            c.state = 'evac';
            c.path = [];
            c.think = 0;
            civsAffected++;
          }
        }
        this.addDisturbance(x, y, C.memory.megaphoneRadius, C.memory.megaphoneBurst);
        if (dToTiger <= A.megaphone.stressRadius) tg.stress = clamp(tg.stress + A.megaphone.stress);
        this.say(
          civsAffected
            ? `Police: ${civsAffected} resident${civsAffected > 1 ? 's' : ''} evacuating to shelter.`
            : 'Police megaphone: nobody in range.',
          civsAffected ? 'good' : 'warn',
        );
        break;
      }
      case 'calm':
        s.calms.push(zone(A.calm.radius, A.calm.duration));
        radius = A.calm.radius;
        this.say('Vet calming zone active — fear dropping & trust recovering.', 'info', 'Vet Team: Soothing mist & quiet perimeter active.');
        break;
    }

    s.effects.push({ kind: id, x, y, t: 0, radius });
    s.cues.push(id);
    tg.repathClock = 0;
    this.updateFog();
    this.updateObservations(0);

    const record: ActionRecord = {
      id: this.nextIdCounter++,
      t: s.time,
      ability: id,
      x,
      y,
      vertical,
      tigerVisibleAtCast: visBefore,
      distToTiger: dToTiger,
      stressBefore,
      stressAfter: tg.stress,
      trustBefore,
      trustAfter: tg.trust,
      safetyBefore,
      safetyAfter: s.safety,
      civsAffected,
      scoreImpact: 0,
      note: 'Pending evaluation',
    };
    s.telemetry.actions.push(record);
    this.pendingActionFollowups.push({ action: record, evalAt: Math.min(s.duration, s.time + 3.5) });

    return { ok: true };
  }
}
