import { findPath } from '../src/game/astar';
import { CRATE, isSolid } from '../src/game/map';
import { Game } from '../src/game/engine';

/** Omniscient benchmark bot used to verify baseline reachability & pace. */
export function playBot(g: Game) {
  let think = 0;
  while (!g.s.outcome) {
    g.step(1 / 60);
    think -= 1 / 60;
    if (think > 0 || g.s.outcome) continue;
    think = 0.5;
    const t = g.s.tiger;
    const tx = Math.round(t.x);
    const ty = Math.round(t.y);
    if (t.stress > 62) g.use('calm', tx, ty);
    if (t.escapeHold > 0 || (t.intent === 'escape_city' && t.path.length < 8)) {
      const e = t.path[Math.min(2, t.path.length - 1)] ?? { x: tx, y: ty };
      g.use('light', e.x, e.y);
    }
    if (g.s.phase > 0 && g.s.civilians.some((c) => c.state !== 'safe' && Math.hypot(c.x - t.x, c.y - t.y) < 4)) {
      const c = g.s.civilians.find((cv) => cv.state !== 'safe' && cv.state !== 'evac' && Math.hypot(cv.x - t.x, cv.y - t.y) < 4);
      if (c && Math.hypot(c.x - t.x, c.y - t.y) < 3.5) g.use('megaphone', Math.round(c.x), Math.round(c.y));
    }
    if (!g.s.baits.length && t.intent !== 'eating' && t.satiation <= 3) {
      const r = findPath({ x: tx, y: ty }, [CRATE], (i) => (isSolid(g.s.terrain[i]) ? Infinity : 1));
      const cand = r.path.slice(0, g.crateReady ? 8 : 5).reverse();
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
