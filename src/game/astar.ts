import { CONFIG } from './config';
import type { Vec } from './types';

const { cols, rows } = CONFIG.grid;
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

export interface PathResult { path: Vec[]; reached: boolean; cost: number }

/**
 * Weighted A* over the grid. `cost(i)` returns the cost of entering cell i (Infinity = blocked, finite >= 1).
 * If no goal can be reached, returns the path to the reachable cell closest to a goal,
 * so an agent always has something sensible to do.
 */
export function findPath(start: Vec, goals: Vec[], cost: (i: number) => number): PathResult {
  const n = cols * rows;
  const g = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const isGoal = new Uint8Array(n);
  for (const p of goals) isGoal[p.y * cols + p.x] = 1;
  const h = (i: number) => {
    const x = i % cols, y = (i / cols) | 0;
    let best = Infinity;
    for (const p of goals) {
      const dx = Math.abs(p.x - x), dy = Math.abs(p.y - y);
      best = Math.min(best, Math.max(dx, dy) + 0.414 * Math.min(dx, dy));
    }
    return best;
  };
  const heap: [number, number][] = [];
  const push = (f: number, i: number) => {
    heap.push([f, i]);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heap[p][0] <= heap[c][0]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let p = 0;
      for (;;) {
        const l = p * 2 + 1, r = l + 1;
        let m = p;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === p) break;
        [heap[p], heap[m]] = [heap[m], heap[p]];
        p = m;
      }
    }
    return top[1];
  };
  const s = start.y * cols + start.x;
  g[s] = 0;
  push(h(s), s);
  let closest = s, closestH = h(s);
  const unwind = (end: number): Vec[] => {
    const out: Vec[] = [];
    for (let i = end; i !== s && i !== -1; i = from[i]) out.push({ x: i % cols, y: (i / cols) | 0 });
    return out.reverse();
  };
  while (heap.length) {
    const i = pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (isGoal[i]) return { path: unwind(i), reached: true, cost: g[i] };
    const hi = h(i);
    if (hi < closestH) { closestH = hi; closest = i; }
    const x = i % cols, y = (i / cols) | 0;
    for (const [dx, dy, d] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (closed[j]) continue;
      const c = cost(j);
      if (c === Infinity) continue;
      // no squeezing diagonally past blocked corners
      if (dx && dy && (cost(y * cols + nx) === Infinity || cost(ny * cols + x) === Infinity)) continue;
      const t = g[i] + c * d;
      if (t < g[j]) { g[j] = t; from[j] = i; push(t + h(j), j); }
    }
  }
  return { path: unwind(closest), reached: false, cost: g[closest] };
}
