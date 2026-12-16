import { findPath } from './astar';
import { CONFIG as C } from './config';
import { CRATE, isSolid } from './map';
import type { Bait, GameState, Intent, Terrain, TigerDecision, Vec } from './types';

const { cols, rows } = C.grid;
const idx = (x: number, y: number) => y * cols + x;
const cellOf = (p: Vec): Vec => ({ x: Math.round(p.x), y: Math.round(p.y) });
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

export interface BrainContext {
  exits: Vec[];
  forestCover: Vec[];
  blocked: Uint8Array;
  crateReady: boolean;
  tigerCost: (i: number) => number;
}

export interface BrainChoice {
  intent: Intent;
  path: Vec[];
  decision: TigerDecision;
}

export function buildCellCost(
  s: GameState,
  blocked: Uint8Array,
  crateReady: boolean,
  extraLights: { x: number; y: number; radius: number }[] = [],
  extraBlocked?: Set<number>,
): (i: number) => number {
  const panic = s.tiger.stress >= C.tiger.panicStress;
  const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;
  return (i: number): number => {
    const t: Terrain = s.terrain[i];
    if (isSolid(t) || blocked[i] || extraBlocked?.has(i)) return Infinity;
    if (t === 'crate' && !crateReady) return Infinity;
    let c: number = C.cost[t as 'grass'] ?? 1.4;
    const x = i % cols;
    const y = (i / cols) | 0;

    // Short-term disturbance memory raises perceived danger of an area
    const mem = s.disturbance[i];
    if (mem > 0.02) c += mem * C.memory.costMultiplier * (panic ? 0.25 : 1);

    for (const l of s.lights) {
      const r = l.radius * powerScale;
      if ((l.x - x) ** 2 + (l.y - y) ** 2 <= r * r) {
        c += C.cost.light * (panic ? C.cost.lightPanicMul : 1);
      }
    }
    for (const l of extraLights) {
      const r = l.radius * powerScale;
      if ((l.x - x) ** 2 + (l.y - y) ** 2 <= r * r) {
        c += C.cost.light * (panic ? C.cost.lightPanicMul : 1);
      }
    }
    for (const p of s.civilians) {
      if (p.state !== 'safe' && Math.abs(p.x - x) <= C.cost.civilianRadius && Math.abs(p.y - y) <= C.cost.civilianRadius) {
        c += C.cost.civilian;
      }
    }
    return c;
  };
}

function nearestExitDist(from: Vec, exits: Vec[]): number {
  let best = Infinity;
  for (const e of exits) best = Math.min(best, dist(from, e));
  return best;
}

function localThreatLevel(s: GameState, p: Vec): { level: number; source: Vec | null } {
  let level = 0;
  let nearest: Vec | null = null;
  let nearestD = Infinity;
  const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;

  for (const l of s.lights) {
    const d = dist(p, l);
    if (d <= l.radius * powerScale + 2.5) {
      level += 28 * Math.max(0.2, 1 - d / (l.radius + 3));
      if (d < nearestD) { nearestD = d; nearest = l; }
    }
  }
  for (const sc of s.scans) {
    const d = dist(p, sc);
    if (d <= sc.radius) {
      level += 10;
      if (d < nearestD) { nearestD = d; nearest = sc; }
    }
  }
  for (const c of s.civilians) {
    if (c.state === 'safe') continue;
    const d = dist(p, c);
    if (d <= 4.2) {
      level += (c.press ? 14 : 9) * Math.max(0.2, 1 - d / 4.5);
      if (d < nearestD) { nearestD = d; nearest = c; }
    }
  }
  const cellMem = s.disturbance[idx(Math.max(0, Math.min(cols - 1, Math.round(p.x))), Math.max(0, Math.min(rows - 1, Math.round(p.y))))];
  level += cellMem * 16;
  return { level, source: nearest };
}

function pickBestBait(s: GameState, from: Vec, cost: (i: number) => number): { bait: Bait; path: Vec[]; pathCost: number } | null {
  const smell = C.phases[s.phase].smell;
  let best: { bait: Bait; path: Vec[]; pathCost: number } | null = null;
  let bestEffective = Infinity;
  for (const b of s.baits) {
    const d = dist(from, b);
    if (d > smell) continue;
    const r = findPath(from, [b], cost);
    if (!r.reached) continue;
    // Civilians near the bait disrupt its appeal
    const civNear = s.civilians.filter((c) => c.state !== 'safe' && dist(c, b) < 3.5).length;
    const mem = s.disturbance[idx(b.x, b.y)];
    const effective = r.cost + civNear * 6 + mem * 8;
    if (effective < bestEffective) {
      bestEffective = effective;
      best = { bait: b, path: r.path.length ? r.path : [{ x: b.x, y: b.y }], pathCost: r.cost };
    }
  }
  return best;
}

function pickShelterTarget(s: GameState, from: Vec, ctx: BrainContext): Vec {
  let best = ctx.forestCover[0] ?? from;
  let bestScore = -Infinity;
  const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;

  for (const f of ctx.forestCover) {
    if (ctx.blocked[idx(f.x, f.y)] || isSolid(s.terrain[idx(f.x, f.y)])) continue;
    let score = 20 - dist(from, f) * 0.6;
    score -= s.disturbance[idx(f.x, f.y)] * 25;
    for (const l of s.lights) {
      const d = dist(f, l);
      if (d < l.radius * powerScale + 3) score -= 24;
    }
    for (const c of s.civilians) {
      if (c.state !== 'safe' && dist(f, c) < 4) score -= 10;
    }
    // Slight preference for staying away from red exits
    score += Math.min(8, nearestExitDist(f, ctx.exits)) * 0.8;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

function pickExploreTarget(s: GameState, from: Vec, ctx: BrainContext): Vec {
  // Deterministic exploratory drift across forest pockets based on 6-second time windows
  const bucket = Math.floor(s.time / 6);
  let best = from;
  let bestScore = -Infinity;
  for (let k = 0; k < ctx.forestCover.length; k++) {
    const f = ctx.forestCover[k];
    if (ctx.blocked[idx(f.x, f.y)] || isSolid(s.terrain[idx(f.x, f.y)])) continue;
    const d = dist(from, f);
    if (d < 3) continue;
    const phaseHash = ((f.x * 37 + f.y * 17 + bucket * 13 + s.phase * 7) % 19) / 19;
    const score = 15 + phaseHash * 14 - Math.abs(d - 7) * 1.1 - s.disturbance[idx(f.x, f.y)] * 20;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

function pickRetreatTarget(s: GameState, from: Vec, threat: Vec | null, ctx: BrainContext): Vec {
  let best = pickShelterTarget(s, from, ctx);
  if (!threat) return best;
  let bestScore = -Infinity;
  for (const f of ctx.forestCover) {
    if (ctx.blocked[idx(f.x, f.y)] || isSolid(s.terrain[idx(f.x, f.y)])) continue;
    const away = dist(f, threat);
    const travel = dist(from, f);
    const score = away * 2.2 - travel * 0.9 - s.disturbance[idx(f.x, f.y)] * 22;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/**
 * Explainable utility-based behavioural engine.
 * Evaluates competing intentions deterministically from game state, environmental memory,
 * satiation, weather noise, and player interventions.
 * Note: This is a fictional tactical model designed for clear gameplay, not real-world tiger ethology.
 */
export function evaluateTigerBrain(s: GameState, ctx: BrainContext): BrainChoice {
  const tg = s.tiger;
  const T = C.tiger;
  const from = cellOf(tg);
  const ph = C.phases[s.phase];
  const exitDist = nearestExitDist(from, ctx.exits);
  const threat = localThreatLevel(s, tg);
  const crateDist = dist(tg, CRATE);
  const civsNear = s.civilians.filter((c) => c.state !== 'safe' && dist(c, tg) <= 4.5).length;

  // Check panic with hysteresis
  const currentlyPanicking = tg.intent === 'panic';
  const panicThreshold = currentlyPanicking ? T.panicExitStress : T.panicStress;
  const inPanic = tg.stress >= panicThreshold;

  const baitCandidate = inPanic ? null : pickBestBait(s, from, ctx.tigerCost);
  const cratePath = ctx.crateReady ? findPath(from, [CRATE], ctx.tigerCost) : null;

  // Calculate utility score (0..100+ scale) for each competing intention
  const scores: Partial<Record<Intent, number>> = {};

  // 1. Panic
  scores.panic = inPanic ? 95 + (tg.stress - panicThreshold) * 0.5 : Math.max(0, (tg.stress - 50) * 0.8);

  // 2. Accept rescue
  if (ctx.crateReady && cratePath?.reached && crateDist <= C.crate.senseRadius) {
    scores.accept_rescue = 92 + Math.max(0, (C.crate.senseRadius - crateDist) * 2) + (tg.trust - C.crate.trustNeeded) * 0.4;
  } else if (ctx.crateReady && cratePath?.reached && crateDist <= C.crate.senseRadius + 4) {
    scores.accept_rescue = 46 + (tg.trust - C.crate.trustNeeded) * 0.6 - tg.stress * 0.3;
  } else {
    scores.accept_rescue = 0;
  }

  // 3. Follow food scent (affected by satiation, bait distance, stress, civilian interference)
  if (baitCandidate && !inPanic) {
    const hungerFactor = Math.max(0.18, 1 - tg.satiation / (T.satiationGain * 0.95));
    const smellScore = Math.max(0, (ph.smell - dist(from, baitCandidate.bait) + 3) * 4.5);
    const trustPull = 26 + (100 - tg.trust) * 0.15;
    const costPenalty = Math.max(0, baitCandidate.pathCost - dist(from, baitCandidate.bait)) * 1.4;
    const satiationPenalty = tg.satiation > 6 ? tg.satiation * 2.6 : tg.satiation * 0.9;
    scores.follow_food = Math.max(5, (smellScore + trustPull) * hungerFactor - costPenalty - satiationPenalty - tg.stress * 0.25);
  } else {
    scores.follow_food = 0;
  }

  // 4. Avoid threats (lights, noise, nearby crowds, recent intervention disturbance)
  const interventionHeat = s.recentInterventionClock > 0 ? 10 : 0;
  scores.avoid_threats = Math.min(84, threat.level * 1.15 + civsNear * 7 + interventionHeat + ph.noise * 8);

  // 5. Seek shelter (stronger during monsoon rain, after eating, or when mildly wary)
  const weatherShelterBonus = s.phase === 1 ? 22 : s.phase === 2 ? 14 : 6;
  const satiationComfort = Math.min(18, tg.satiation * 1.1);
  scores.seek_shelter = 24 + weatherShelterBonus + satiationComfort - Math.min(20, threat.level * 0.4);

  // 6. Explore forest territory
  scores.explore = 30 + (tg.stress < 40 ? 10 : -10) + (s.phase === 0 ? 8 : 0) - Math.min(20, threat.level * 0.5);

  // 7. Escape toward city (rises over time if neglected, with stress, low trust, or edge proximity)
  const timePressure = Math.min(34, s.time * 0.85);
  const edgePull = exitDist <= 5 ? (6 - exitDist) * 3.2 : 0;
  const calmAnchor = tg.trust >= 45 ? (tg.trust - 40) * 0.35 : 0;
  scores.escape_city = Math.max(12, 20 + timePressure + tg.stress * 0.42 + edgePull + civsNear * 4 - calmAnchor);
  if (tg.escapeHold > 0) scores.escape_city += 40;

  // Hysteresis bonus for current intent to prevent flickering
  if (tg.intent !== 'resting' && tg.intent !== 'eating' && scores[tg.intent] !== undefined) {
    scores[tg.intent] = (scores[tg.intent] ?? 0) + T.hysteresisBonus;
  }

  // Pick winning intention (respecting minimum commitment time unless high-priority override)
  const candidates: Intent[] = ['panic', 'accept_rescue', 'follow_food', 'avoid_threats', 'seek_shelter', 'explore', 'escape_city'];
  let chosen = candidates[0];
  let bestVal = -Infinity;
  for (const intent of candidates) {
    const val = scores[intent] ?? 0;
    if (val > bestVal) {
      bestVal = val;
      chosen = intent;
    }
  }

  const urgentOverride =
    chosen === 'panic' ||
    chosen === 'accept_rescue' ||
    tg.escapeHold > 0 ||
    tg.intent === 'resting' ||
    tg.intent === 'eating' ||
    (chosen === 'follow_food' && tg.satiation < 4);

  if (!urgentOverride && tg.intentHold > 0 && tg.intent !== 'resting' && tg.intent !== 'eating') {
    chosen = tg.intent;
  }

  // Build path & concise explanation
  let path: Vec[] = [];
  const drivers: string[] = [];
  let summary = '';

  if (chosen === 'accept_rescue') {
    path = cratePath?.path.length ? cratePath.path : [CRATE];
    summary = 'Walking toward rescue crate — calm and trusting.';
    drivers.push(`Trust ${Math.round(tg.trust)}/${C.crate.trustNeeded}`, `Fear ${Math.round(tg.stress)}<${C.crate.stressMax}`);
  } else if (chosen === 'follow_food' && baitCandidate) {
    path = baitCandidate.path;
    summary = tg.satiation > 4
      ? 'Approaching bait cautiously — still partially satiated.'
      : 'Tracking bait scent along low-stress route.';
    drivers.push(`Bait ${dist(from, baitCandidate.bait).toFixed(1)}t away`);
    if (tg.satiation > 2) drivers.push('Partially satiated');
  } else if (chosen === 'panic') {
    const r = findPath(from, ctx.exits, ctx.tigerCost);
    path = r.path.length || !r.reached ? r.path : [from];
    summary = 'Panicking — ignoring bait and bolting past floodlights.';
    drivers.push(`Fear ${Math.round(tg.stress)}>=${T.panicStress}`, 'Needs Vet Calm');
  } else if (chosen === 'avoid_threats') {
    const goal = pickRetreatTarget(s, from, threat.source, ctx);
    const r = findPath(from, [goal], ctx.tigerCost);
    path = r.path.length ? r.path : [goal];
    summary = 'Retreating from floodlights, noise, or nearby crowd.';
    if (threat.level > 10) drivers.push('Light/noise disturbance');
    if (civsNear > 0) drivers.push(`${civsNear} nearby resident${civsNear > 1 ? 's' : ''}`);
  } else if (chosen === 'seek_shelter') {
    const goal = pickShelterTarget(s, from, ctx);
    const r = findPath(from, [goal], ctx.tigerCost);
    path = r.path.length ? r.path : [goal];
    summary = s.phase >= 1 ? 'Seeking dense canopy shelter from monsoon squall.' : 'Resting in quiet forest cover.';
    if (s.phase >= 1) drivers.push('Monsoon rain');
    if (tg.satiation > 3) drivers.push('Resting after meal');
  } else if (chosen === 'explore') {
    const goal = pickExploreTarget(s, from, ctx);
    const r = findPath(from, [goal], ctx.tigerCost);
    path = r.path.length ? r.path : [goal];
    summary = 'Prowling forest cover while assessing surroundings.';
    drivers.push('Low threat', 'Cover available');
  } else {
    chosen = 'escape_city';
    const r = findPath(from, ctx.exits, ctx.tigerCost);
    path = r.path.length || !r.reached ? r.path : [from];
    summary = tg.escapeHold > 0
      ? 'At city boundary — perimeter breach imminent!'
      : 'Moving toward city perimeter seeking an exit route.';
    if (exitDist < 7) drivers.push('Near city exit');
    if (tg.stress >= 45) drivers.push('Elevated fear');
    if (s.time > 25 && !s.baits.length) drivers.push('No inland lure');
  }

  return {
    intent: chosen,
    path,
    decision: {
      chosen,
      scores,
      summary,
      drivers,
    },
  };
}
