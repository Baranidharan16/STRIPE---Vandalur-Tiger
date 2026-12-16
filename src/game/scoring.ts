import { CONFIG as C } from './config';
import { ABILITY_IDS } from './engine';
import type { ActionRecord, GameState, Outcome, Score } from './types';

export function computeScore(s: GameState): Score {
  const W = C.score;
  const won = s.outcome === 'rescued';
  const avgStress = s.time > 0 ? s.stressIntegral / s.time : s.tiger.stress;
  let lines: Score['lines'];
  if (won) {
    const left = ABILITY_IDS.reduce((n, id) => n + s.abilities[id].charges, 0);
    const all = ABILITY_IDS.reduce((n, id) => n + C.abilities[id].charges, 0);
    lines = [
      { label: 'Safe rescue', points: W.rescue, max: W.rescue },
      { label: 'Time remaining', points: Math.round(W.time * (1 - s.time / s.duration)), max: W.time },
      { label: 'Civilian safety', points: Math.round((W.safety * s.safety) / 100), max: W.safety },
      { label: 'Tiger kept calm', points: Math.round(W.calm * (1 - avgStress / 100)), max: W.calm },
      { label: 'Resources saved', points: Math.round((W.resources * left) / all), max: W.resources },
    ];
  } else {
    lines = [
      { label: 'Civilian safety', points: Math.round((W.failSafety * s.safety) / 100), max: W.failSafety },
      { label: 'Trust earned', points: Math.round((W.failTrust * s.tiger.trust) / 100), max: W.failTrust },
    ];
  }
  const total = lines.reduce((n, l) => n + l.points, 0);
  const rank = W.ranks.find(([min]) => total >= min)![1];
  return { total, rank, lines };
}

export interface DebriefAnalysis {
  avgStress: number;
  resourcesUsed: number;
  resourcesTotal: number;
  civsEvacuated: number;
  bestDecision: ActionRecord | null;
  worstDecision: ActionRecord | null;
  improvementTip: string;
}

export function analyzeMission(s: GameState): DebriefAnalysis {
  const avgStress = s.time > 0 ? s.stressIntegral / s.time : s.tiger.stress;
  const left = ABILITY_IDS.reduce((n, id) => n + s.abilities[id].charges, 0);
  const total = ABILITY_IDS.reduce((n, id) => n + C.abilities[id].charges, 0);
  const resourcesUsed = total - left;
  const civsEvacuated = s.civilians.filter((c) => c.state === 'safe').length;

  const actions = s.telemetry.actions;
  let bestDecision: ActionRecord | null = null;
  let worstDecision: ActionRecord | null = null;
  for (const a of actions) {
    if (!bestDecision || a.scoreImpact > bestDecision.scoreImpact) bestDecision = a;
    if (!worstDecision || a.scoreImpact < worstDecision.scoreImpact) worstDecision = a;
  }

  let improvementTip = OUTCOME_COPY[s.outcome ?? 'timeout'].tip;
  if (s.outcome === 'rescued') {
    if (avgStress > 45) {
      improvementTip = 'Place Floodlights 2–3 tiles ahead of the route rather than directly on the tiger to keep average Fear lower.';
    } else if (resourcesUsed > 16) {
      improvementTip = 'Track footprints and acoustic growls between Drone sweeps to conserve charges for an S-rank finish.';
    } else if (s.safety < 90) {
      improvementTip = 'Use Megaphone proactively when press crews or gatherings spawn near forest roads.';
    }
  }

  return {
    avgStress,
    resourcesUsed,
    resourcesTotal: total,
    civsEvacuated,
    bestDecision,
    worstDecision,
    improvementTip,
  };
}

export const OUTCOME_COPY: Record<Outcome, { title: string; why: string; tip: string }> = {
  rescued: {
    title: 'SAFE RETURN',
    why: 'STRIPE walked into the transport enclosure on its own. Zero lives harmed.',
    tip: 'Optimize for Rank S: finish faster, keep average Fear low, and conserve tactical charges.',
  },
  timeout: {
    title: 'TIME EXPIRED',
    why: 'The operational deadline elapsed with the tiger still loose in the division.',
    tip: 'Space out 3 well-timed Baits or combine Bait + Vet Calm to reach 70 Trust before the final night.',
  },
  escaped: {
    title: 'PERIMETER BREACHED',
    why: 'The tiger held a red CITY boundary for 3 seconds and slipped into urban Chennai.',
    tip: 'Check Tactical Foresight before placing Floodlights or Barricades ahead of its chosen exit corridor.',
  },
  meltdown: {
    title: 'PANIC BOLT',
    why: 'Fear remained at 100 for 4 seconds. The tiger bolted beyond safe containment.',
    tip: 'Lights, close barricades, and crowds spike Fear. Deploy Vet Calm before Fear crosses 75.',
  },
  civilians: {
    title: 'PUBLIC SAFETY FAILURE',
    why: 'Residents or press crews stayed too close to the tiger until Civilian Safety dropped to 0%.',
    tip: 'Respond quickly to Crowd and Press Crew alerts with Megaphone (5) to evacuate everyone to shelters.',
  },
};
