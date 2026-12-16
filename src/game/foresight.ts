import { findPath } from './astar';
import { buildCellCost, evaluateTigerBrain, type BrainContext } from './brain';
import { CONFIG as C } from './config';
import { CRATE, isSolid } from './map';
import type {
  AbilityId,
  ForesightAlternative,
  ForesightPreview,
  GameState,
  Intent,
  Vec,
} from './types';

const { cols, rows } = C.grid;
const idx = (x: number, y: number) => y * cols + x;
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

function cloneStateForForesight(
  s: GameState,
  useLiveTiger: boolean,
  fallbackPos: Vec,
): GameState {
  const baseTiger = useLiveTiger
    ? s.tiger
    : s.lastKnownTiger
      ? {
          ...s.tiger,
          x: s.lastKnownTiger.x,
          y: s.lastKnownTiger.y,
          stress: s.lastKnownTiger.stress,
          trust: s.lastKnownTiger.trust,
          intent: s.lastKnownTiger.intent,
          heading: s.lastKnownTiger.heading,
          path: s.lastKnownTiger.path.map((p) => ({ ...p })),
          decision: s.lastKnownTiger.decision,
        }
      : {
          ...s.tiger,
          x: fallbackPos.x,
          y: fallbackPos.y,
          stress: C.tiger.startStress,
          trust: C.tiger.startTrust,
          intent: 'explore' as Intent,
          path: [],
        };

  return {
    ...s,
    tiger: {
      ...baseTiger,
      intentHold: 0, // Allow foresight to show immediate tactical shift
      path: baseTiger.path.map((p) => ({ ...p })),
    },
    lights: s.lights.map((z) => ({ ...z })),
    scans: s.scans.map((z) => ({ ...z })),
    calms: s.calms.map((z) => ({ ...z })),
    baits: s.baits.map((b) => ({ ...b })),
    barricades: s.barricades.map((b) => ({ ...b, cells: b.cells.map((c) => ({ ...c })) })),
    civilians: s.civilians.map((c) => ({ ...c, path: c.path.map((p) => ({ ...p })) })),
    disturbance: new Float32Array(s.disturbance),
  };
}

function toAlternatives(scores: Partial<Record<Intent, number>>, chosen: Intent): ForesightAlternative[] {
  const entries = (Object.entries(scores) as [Intent, number][])
    .filter(([, v]) => typeof v === 'number' && v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  if (!entries.length) return [{ intent: chosen, probability: 100 }];

  const maxScore = entries[0][1];
  const weights = entries.map(([intent, v]) => ({
    intent,
    w: Math.exp((v - maxScore) / 14),
  }));
  const sum = weights.reduce((acc, item) => acc + item.w, 0) || 1;
  return weights.map((item) => ({
    intent: item.intent,
    probability: Math.round((item.w / sum) * 100),
  }));
}

export interface ForesightParams {
  state: GameState;
  tigerVisible: boolean;
  exits: Vec[];
  forestCover: Vec[];
  blocked: Uint8Array;
  barricadeCells: Vec[];
  checkReason: string | null;
  ability: AbilityId;
  x: number;
  y: number;
  vertical: boolean;
}

/**
 * Pure, read-only Tactical Foresight calculation.
 * Never mutates live game state, never advances RNG, and respects fog of war.
 */
export function computeForesight(params: ForesightParams): ForesightPreview {
  const { state: s, tigerVisible, exits, forestCover, blocked, barricadeCells, checkReason, ability, x, y } = params;
  const A = C.abilities;

  if (checkReason) {
    return {
      valid: false,
      invalidReason: checkReason,
      ability,
      x,
      y,
      predictedPath: [],
      baselinePath: [],
      fearDelta: 0,
      trustDelta: 0,
      civilianRisk: 'Low',
      exposedCivilians: 0,
      primaryIntent: 'resting',
      alternatives: [],
      confidence: 0,
      confidenceLabel: 'Low',
      observedSource: tigerVisible ? 'live' : s.lastKnownTiger ? 'stale' : 'none',
      uncertaintyReason: checkReason,
      summary: checkReason,
    };
  }

  let observedSource: ForesightPreview['observedSource'] = 'none';
  let baseConfidence = 88;
  let uncertaintyReason = 'Live visual telemetry';
  let fallbackPos: Vec = { x: Math.round(cols / 2), y: Math.round(rows / 2) };

  if (tigerVisible) {
    observedSource = 'live';
    baseConfidence = 90;
  } else if (s.lastKnownTiger) {
    observedSource = 'stale';
    const age = Math.max(0, s.time - s.lastKnownTiger.time);
    baseConfidence = Math.max(24, Math.round(72 - age * 2.4));
    uncertaintyReason = `Last sighting ${age.toFixed(0)}s ago — scan with Drone for live corridor.`;
    fallbackPos = { x: s.lastKnownTiger.x, y: s.lastKnownTiger.y };
  } else if (s.pings.length > 0) {
    observedSource = 'acoustic';
    baseConfidence = 28;
    fallbackPos = { x: s.pings[0].x, y: s.pings[0].y };
    uncertaintyReason = 'Estimated from acoustic growl only — deploy Drone to confirm.';
  } else {
    observedSource = 'none';
    baseConfidence = 15;
    uncertaintyReason = 'No tiger sighting yet — scan the forest with Drone (1).';
  }

  const sim = cloneStateForForesight(s, tigerVisible, fallbackPos);
  const tg = sim.tiger;

  // Compute baseline path if we have an anchor
  const baseBlocked = new Uint8Array(blocked);
  const baseCrateReady = tg.trust >= C.crate.trustNeeded && tg.stress < C.crate.stressMax;
  const baseCost = buildCellCost(sim, baseBlocked, baseCrateReady);
  const baseChoice =
    observedSource !== 'none'
      ? evaluateTigerBrain(sim, { exits, forestCover, blocked: baseBlocked, crateReady: baseCrateReady, tigerCost: baseCost })
      : null;

  // Apply hypothetical ability to the isolated clone
  let fearDelta = 0;
  let trustDelta = 0;
  const simBlocked = new Uint8Array(blocked);
  const p = { x, y };
  const dToEst = dist(p, tg);
  const canAffectEst = observedSource !== 'none';

  switch (ability) {
    case 'drone': {
      const r = A.drone.radius * (s.droneInterferenceTtl > 0 ? C.events.droneInterferenceScale : 1);
      sim.scans.push({ id: -1, x, y, radius: r, ttl: A.drone.duration, max: A.drone.duration });
      if (canAffectEst && dToEst <= r) {
        fearDelta += A.drone.stress;
        tg.stress = Math.min(100, tg.stress + A.drone.stress);
        for (let cy = Math.max(0, y - 4); cy <= Math.min(rows - 1, y + 4); cy++) {
          for (let cx = Math.max(0, x - 4); cx <= Math.min(cols - 1, x + 4); cx++) {
            if (dist({ x: cx, y: cy }, p) <= C.memory.droneRadius) {
              sim.disturbance[idx(cx, cy)] = Math.min(C.memory.maxCellHeat, sim.disturbance[idx(cx, cy)] + C.memory.droneBurst);
            }
          }
        }
      }
      break;
    }
    case 'light': {
      sim.lights.push({ id: -1, x, y, radius: A.light.radius, ttl: A.light.duration, max: A.light.duration });
      if (canAffectEst && dToEst <= A.light.radius + 0.5) {
        fearDelta += Math.round(C.stress.inLightPerSec * 2.5);
        trustDelta += Math.round(C.trust.inLightPerSec * 2.5);
        tg.stress = Math.min(100, tg.stress + fearDelta);
        tg.trust = Math.max(0, tg.trust + trustDelta);
      }
      break;
    }
    case 'barricade': {
      for (const cell of barricadeCells) simBlocked[idx(cell.x, cell.y)] = 1;
      if (canAffectEst && dToEst <= C.stress.barricadeNearRadius) {
        fearDelta += C.stress.barricadeNear;
        tg.stress = Math.min(100, tg.stress + C.stress.barricadeNear);
      }
      break;
    }
    case 'bait': {
      sim.baits.push({ id: -1, x, y, ttl: A.bait.duration, max: A.bait.duration });
      const smell = C.phases[sim.phase].smell;
      if (canAffectEst && dToEst <= smell && tg.stress < C.tiger.panicStress) {
        const recent = sim.time - tg.lastBaitTime < C.tiger.baitRepeatWindow || tg.satiation > 4;
        const tGain = recent ? Math.max(A.bait.minRepeatTrust, Math.round(A.bait.trust * 0.5)) : A.bait.trust;
        trustDelta += tGain;
        fearDelta += recent ? Math.round(A.bait.stress * 0.5) : A.bait.stress;
        tg.trust = Math.min(100, tg.trust + trustDelta);
        tg.stress = Math.max(0, tg.stress + fearDelta);
      }
      break;
    }
    case 'megaphone': {
      for (const c of sim.civilians) {
        if (c.state !== 'safe' && dist(c, p) <= A.megaphone.radius) c.state = 'evac';
      }
      if (canAffectEst && dToEst <= A.megaphone.stressRadius) {
        fearDelta += A.megaphone.stress;
        tg.stress = Math.min(100, tg.stress + A.megaphone.stress);
      }
      break;
    }
    case 'calm': {
      sim.calms.push({ id: -1, x, y, radius: A.calm.radius, ttl: A.calm.duration, max: A.calm.duration });
      if (canAffectEst && dToEst <= A.calm.radius + 1.2) {
        fearDelta += Math.round(A.calm.stressPerSec * 3.5);
        trustDelta += Math.round(A.calm.trustPerSec * 3.5);
        tg.stress = Math.max(0, tg.stress + fearDelta);
        tg.trust = Math.min(100, tg.trust + trustDelta);
      }
      break;
    }
  }

  const simCrateReady = tg.trust >= C.crate.trustNeeded && tg.stress < C.crate.stressMax;
  const simCost = buildCellCost(sim, simBlocked, simCrateReady);

  let predictedPath: Vec[] = [];
  let primaryIntent: Intent = tg.intent;
  let alternatives: ForesightAlternative[] = [{ intent: tg.intent, probability: 100 }];

  if (canAffectEst) {
    const ctx: BrainContext = {
      exits,
      forestCover,
      blocked: simBlocked,
      crateReady: simCrateReady,
      tigerCost: simCost,
    };
    const after = evaluateTigerBrain(sim, ctx);
    predictedPath = after.path.slice(0, 14);
    primaryIntent = after.intent;
    alternatives = toAlternatives(after.decision.scores, after.intent);
  } else if (ability === 'bait') {
    const towardCrate = findPath({ x, y }, [CRATE], (i) => (isSolid(sim.terrain[i]) ? Infinity : 1));
    predictedPath = towardCrate.path.slice(0, 6);
  }

  // Confidence penalties for panic, interference, or stale information
  let confidence = baseConfidence;
  if (canAffectEst && tg.stress >= C.tiger.panicStress) {
    confidence = Math.min(confidence, 42);
    uncertaintyReason = 'Tiger is panicking — erratic pathing reduces forecast precision.';
  } else if (canAffectEst && tg.stress >= C.crate.stressMax) {
    confidence = Math.round(confidence * 0.8);
    if (observedSource === 'live') uncertaintyReason = 'High fear increases route unpredictability.';
  }
  if (s.droneInterferenceTtl > 0) {
    confidence = Math.max(15, confidence - 18);
    uncertaintyReason = 'Drone signal interference degrades tactical telemetry.';
  }

  // Evaluate civilian exposure risk along the predicted path or ability area
  let exposedCivilians = 0;
  for (const c of sim.civilians) {
    if (c.state === 'safe' || c.state === 'evac') continue;
    const nearPath = predictedPath.some((pt) => dist(c, pt) <= C.safety.dangerRadius + 0.5);
    const nearTarget = ability === 'bait' && dist(c, p) <= 2.5;
    if (nearPath || nearTarget) exposedCivilians++;
  }
  const civilianRisk: ForesightPreview['civilianRisk'] =
    exposedCivilians >= 2 ? 'High' : exposedCivilians === 1 ? 'Moderate' : 'Low';

  const confidenceLabel: ForesightPreview['confidenceLabel'] =
    confidence >= 72 ? 'High' : confidence >= 45 ? 'Moderate' : 'Low';

  let summary = '';
  if (ability === 'drone') {
    summary = canAffectEst && dToEst <= A.drone.radius
      ? 'Reveals terrain & refreshes live corridor; rotor noise adds slight fear.'
      : 'Clears fog in scan sector to verify tiger tracks.';
  } else if (ability === 'light') {
    summary = fearDelta > 0
      ? 'Close glare spikes fear; better placed 2–3 tiles ahead of its path.'
      : 'Creates high-cost barrier steering tiger away unless panicking.';
  } else if (ability === 'barricade') {
    summary = fearDelta > 0
      ? 'Immediate close deployment spooks tiger (+fear).'
      : 'Physically seals corridor for 24s without harming trust.';
  } else if (ability === 'bait') {
    summary = canAffectEst && dToEst <= C.phases[s.phase].smell
      ? tg.stress >= C.tiger.panicStress
        ? 'Ignored while panicking! Use Vet Calm first.'
        : tg.satiation > 4
          ? 'Tiger is still satiated — reduced trust gain if eaten now.'
          : 'Lures tiger inland and builds trust.'
      : `Out of current smell range (${C.phases[s.phase].smell}t) or tiger location unconfirmed.`;
  } else if (ability === 'megaphone') {
    const evacCount = s.civilians.filter((c) => c.state !== 'safe' && c.state !== 'evac' && dist(c, p) <= A.megaphone.radius).length;
    summary = evacCount > 0
      ? `Evacuates ${evacCount} resident${evacCount > 1 ? 's' : ''} toward shelters.`
      : 'No active residents inside megaphone radius.';
  } else {
    summary = fearDelta < 0
      ? 'Reduces fear rapidly and restores trust inside calming zone.'
      : 'Place over the tiger or along its path to steady fear.';
  }

  return {
    valid: true,
    invalidReason: null,
    ability,
    x,
    y,
    predictedPath,
    baselinePath: baseChoice ? baseChoice.path.slice(0, 12) : [],
    fearDelta,
    trustDelta,
    civilianRisk,
    exposedCivilians,
    primaryIntent,
    alternatives,
    confidence,
    confidenceLabel,
    observedSource,
    uncertaintyReason,
    summary,
  };
}
