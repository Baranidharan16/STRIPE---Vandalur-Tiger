import { findPath } from '../src/game/astar';
import { CONFIG as C } from '../src/game/config';
import { Game } from '../src/game/engine';
import { CRATE, isSolid } from '../src/game/map';

/**
 * Second test player operating ONLY on human-visible information:
 * - Never reads g.s.tiger directly unless g.tigerVisible is true!
 * - Uses acoustic pings (g.s.pings) + g.s.lastKnownTiger + Drone scans to locate the tiger.
 * - Uses Tactical Foresight to validate floodlights/baits before deploying.
 */
export function playHumanLikeBot(g: Game) {
  let think = 0;
  while (!g.s.outcome) {
    g.step(1 / 60);
    think -= 1 / 60;
    if (think > 0 || g.s.outcome) continue;
    think = 0.65;

    const visible = g.tigerVisible;
    const obs = visible
      ? {
          x: g.s.tiger.x,
          y: g.s.tiger.y,
          stress: g.s.tiger.stress,
          trust: g.s.tiger.trust,
          intent: g.s.tiger.intent,
          path: g.s.tiger.path,
          satiation: g.s.tiger.satiation,
          escapeHold: g.s.tiger.escapeHold,
        }
      : g.s.lastKnownTiger
        ? {
            x: g.s.lastKnownTiger.x,
            y: g.s.lastKnownTiger.y,
            stress: g.s.lastKnownTiger.stress,
            trust: g.s.lastKnownTiger.trust,
            intent: g.s.lastKnownTiger.intent,
            path: g.s.lastKnownTiger.path,
            satiation: 0,
            escapeHold: 0,
          }
        : null;

    // 1. If tiger is hidden and last sighting is stale/missing, deploy Drone over verified growl ping
    if (!visible) {
      const stale = !g.s.lastKnownTiger || g.s.time - g.s.lastKnownTiger.time > 4;
      const verifiedPing = g.s.pings.find((p) => !p.unverified) ?? g.s.pings[0];
      if (stale && verifiedPing && g.check('drone', Math.round(verifiedPing.x), Math.round(verifiedPing.y)) === null) {
        g.use('drone', Math.round(verifiedPing.x), Math.round(verifiedPing.y));
        continue;
      }
    }

    if (!obs) continue;
    const ox = Math.round(obs.x);
    const oy = Math.round(obs.y);

    // 2. Evacuate active press or nearby civilians using visible positions
    const activeCiv = g.s.civilians.find(
      (c) => c.state !== 'safe' && c.state !== 'evac' && (c.press || Math.hypot(c.x - obs.x, c.y - obs.y) < 4.5),
    );
    if (activeCiv && g.check('megaphone', Math.round(activeCiv.x), Math.round(activeCiv.y)) === null) {
      g.use('megaphone', Math.round(activeCiv.x), Math.round(activeCiv.y));
    }

    // 3. Calm if observed stress >= 60
    if (obs.stress >= 60 && g.check('calm', ox, oy) === null) {
      g.use('calm', ox, oy);
    }

    // 4. Steer away from city perimeter using Tactical Foresight
    if (visible && (obs.escapeHold > 0 || (obs.intent === 'escape_city' && obs.path.length < 6))) {
      const target = obs.path[Math.min(2, obs.path.length - 1)] ?? { x: ox, y: oy };
      const preview = g.foresight('light', target.x, target.y);
      if (preview.valid && preview.fearDelta < 25) {
        g.use('light', target.x, target.y);
      }
    }

    // 5. Place bait along inland path toward crate
    const crateReady = obs.trust >= C.crate.trustNeeded && obs.stress < C.crate.stressMax;
    if (!g.s.baits.length && obs.intent !== 'eating' && (!visible || obs.satiation <= 3.5)) {
      const r = findPath({ x: ox, y: oy }, [CRATE], (i) => (isSolid(g.s.terrain[i]) ? Infinity : 1));
      const cand = r.path.slice(0, crateReady ? 8 : 5).reverse();
      for (const p of cand) {
        if (g.check('bait', p.x, p.y) === null) {
          g.use('bait', p.x, p.y);
          break;
        }
      }
    }
  }
  return g.s;
}
