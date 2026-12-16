import { CONFIG as C } from './config';
import { ABILITY_IDS } from './engine';
import type { GameState, Outcome, Score } from './types';

export function computeScore(s: GameState): Score {
  const W = C.score, won = s.outcome === 'rescued';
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

export const OUTCOME_COPY: Record<Outcome, { title: string; why: string; tip: string }> = {
  rescued: { title: 'SAFE RETURN', why: 'STRIPE walked into the crate on its own. No one was hurt.', tip: 'Go for rank S: finish faster, keep stress low and spend fewer charges.' },
  timeout: { title: 'TIME EXPIRED', why: 'The eight days ran out with the tiger still loose.', tip: 'Feed it about three baits to fill its trust, laying each one a little closer to the crate.' },
  escaped: { title: 'PERIMETER BREACHED', why: 'The tiger held an exit for 3 seconds and slipped into the city.', tip: 'Read its cyan route. Put floodlights or a barricade between it and the red exit.' },
  meltdown: { title: 'PANIC BOLT', why: 'Stress stayed at 100 for 4 seconds. The tiger bolted beyond control.', tip: 'Lights, crowds and noise all add fear. Drop a Calm zone on the tiger before stress hits 75.' },
  civilians: { title: 'PUBLIC SAFETY FAILURE', why: 'Residents were close to the tiger for too long and the operation was called off.', tip: 'Use the Megaphone early to move residents into shelters, especially when the press arrives.' },
};
