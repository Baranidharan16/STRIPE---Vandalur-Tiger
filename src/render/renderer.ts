import { findPath } from '../game/astar';
import { CONFIG as C } from '../game/config';
import type { Game } from '../game/engine';
import { CRATE } from '../game/map';
import type { AbilityId, Terrain, Vec } from '../game/types';

const { cols, rows } = C.grid;
const T = 32; // world pixels per cell; the canvas is scaled to fit
const W = cols * T, H = rows * T;
const px = (v: number) => (v + 0.5) * T;
const hash = (x: number, y: number, k = 0) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
export const ABILITY_COLORS: Record<AbilityId, string> = {
  drone: '#22d3ee', light: '#fde047', barricade: '#fb923c', bait: '#f87171', megaphone: '#c084fc', calm: '#4ade80',
};

export interface Hover { x: number; y: number; ability: AbilityId; vertical: boolean }

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private ground = document.createElement('canvas');
  private groundKey = '';
  private fog = new Float32Array(cols * rows).fill(0.6);
  private clock = 0;
  private corridor: Vec[] = [];
  private corridorClock = 0;
  private ping = { x: 0, y: 0, t: 99 };

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.ground.width = W;
    this.ground.height = H;
  }

  private paintGround(terrain: Terrain[]) {
    const g = this.ground.getContext('2d')!;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const t = terrain[y * cols + x], X = x * T, Y = y * T, n = hash(x, y);
      g.fillStyle = `hsl(145 34% ${11 + n * 4}%)`;
      g.fillRect(X, Y, T, T);
      if (t === 'grass' || t === 'forest' || t === 'fallen' || t === 'crate') {
        g.strokeStyle = 'rgba(110,200,140,.16)';
        for (let k = 0; k < 4; k++) {
          const a = X + hash(x, y, k) * T, b = Y + hash(x, y, k + 9) * T;
          g.beginPath(); g.moveTo(a, b); g.lineTo(a + 2, b - 6); g.stroke();
        }
      }
      if (t === 'forest') {
        for (let k = 0; k < 3; k++) {
          const a = X + 7 + hash(x, y, k + 2) * 18, b = Y + 7 + hash(x, y, k + 5) * 18, r = 8 + hash(x, y, k + 7) * 5;
          g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(a + 3, b + 4, r, 0, 7); g.fill();
          g.fillStyle = `hsl(${130 + k * 12} 45% ${16 + k * 4}%)`; g.beginPath(); g.arc(a, b, r, 0, 7); g.fill();
        }
      } else if (t === 'road') {
        g.fillStyle = '#20282a'; g.fillRect(X, Y, T, T);
        g.fillStyle = 'rgba(251,191,36,.28)';
        const horiz = terrain[y * cols + Math.min(cols - 1, x + 1)] === 'road' || terrain[y * cols + Math.max(0, x - 1)] === 'road';
        if (horiz) g.fillRect(X + 10, Y + 15, 12, 2); else g.fillRect(X + 15, Y + 10, 2, 12);
      } else if (t === 'building') {
        g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(X + 5, Y + 6, T - 4, T - 4);
        g.fillStyle = `hsl(200 14% ${20 + n * 9}%)`; g.fillRect(X + 2, Y + 2, T - 6, T - 6);
        for (let k = 0; k < 4; k++) {
          g.fillStyle = hash(x, y, k) > 0.55 ? 'rgba(251,191,36,.75)' : 'rgba(0,0,0,.4)';
          g.fillRect(X + 7 + (k % 2) * 10, Y + 7 + (k >> 1) * 10, 5, 5);
        }
      } else if (t === 'water') {
        g.fillStyle = `hsl(190 55% ${14 + n * 5}%)`; g.fillRect(X, Y, T, T);
        g.strokeStyle = 'rgba(34,211,238,.25)';
        g.beginPath(); g.moveTo(X + 4, Y + 10 + n * 12); g.quadraticCurveTo(X + 16, Y + 3 + n * 12, X + 28, Y + 10 + n * 12); g.stroke();
      } else if (t === 'shelter') {
        g.fillStyle = 'rgba(192,132,252,.2)'; g.fillRect(X + 1, Y + 1, T - 2, T - 2);
        g.strokeStyle = '#c084fc'; g.lineWidth = 2; g.strokeRect(X + 2, Y + 2, T - 4, T - 4);
        g.beginPath(); g.moveTo(X + 7, Y + 17); g.lineTo(X + 16, Y + 8); g.lineTo(X + 25, Y + 17);
        g.moveTo(X + 10, Y + 15); g.lineTo(X + 10, Y + 25); g.lineTo(X + 22, Y + 25); g.lineTo(X + 22, Y + 15); g.stroke();
        g.lineWidth = 1;
      } else if (t === 'fallen') {
        g.save(); g.translate(X + 16, Y + 16); g.rotate(n * Math.PI);
        g.fillStyle = '#6b4a2b'; g.fillRect(-16, -5, 32, 10);
        g.fillStyle = '#8a6239'; g.fillRect(-16, -5, 32, 3);
        g.fillStyle = '#2f6b3b'; g.beginPath(); g.arc(13, 0, 10, 0, 7); g.fill();
        g.restore();
      }
    }
    g.strokeStyle = 'rgba(34,211,238,.055)';
    for (let x = 0; x <= cols; x++) { g.beginPath(); g.moveTo(x * T, 0); g.lineTo(x * T, H); g.stroke(); }
    for (let y = 0; y <= rows; y++) { g.beginPath(); g.moveTo(0, y * T); g.lineTo(W, y * T); g.stroke(); }
  }

  draw(game: Game, dt: number, hover: Hover | null) {
    const s = game.s, c = this.ctx;
    if (!s.outcome) this.clock += dt;
    const t = this.clock;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(this.canvas.clientWidth * dpr), ch = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    c.setTransform(cw / W, 0, 0, ch / H, 0, 0);

    const key = s.terrain.join();
    if (key !== this.groundKey) { this.groundKey = key; this.paintGround(s.terrain); }
    c.drawImage(this.ground, 0, 0);

    // exits
    for (let i = 0; i < s.terrain.length; i++) if (s.terrain[i] === 'exit') {
      const X = (i % cols) * T, Y = ((i / cols) | 0) * T, a = 0.25 + 0.2 * Math.sin(t * 3);
      c.fillStyle = `rgba(239,68,68,${a})`; c.fillRect(X, Y, T, T);
      c.strokeStyle = '#ef4444'; c.lineWidth = 2; c.strokeRect(X + 1, Y + 1, T - 2, T - 2);
      c.fillStyle = '#fecaca'; c.font = 'bold 9px system-ui'; c.textAlign = 'center';
      c.fillText('CITY', X + 16, Y + 19);
    }

    // footprints
    for (const f of s.footprints) {
      c.save(); c.translate(px(f.x), px(f.y)); c.rotate(f.heading);
      c.globalAlpha = Math.min(1, f.ttl / 5) * 0.75; c.fillStyle = '#fbbf24';
      c.beginPath(); c.ellipse(0, 4, 4, 3, 0, 0, 7); c.fill();
      for (let k = -1; k <= 1; k++) { c.beginPath(); c.arc(5.5 - Math.abs(k), 4 + k * 3.5, 1.5, 0, 7); c.fill(); }
      c.restore();
    }

    // fog of war (eased)
    for (let i = 0; i < this.fog.length; i++) {
      const target = s.outcome || s.visible[i] ? 0 : s.phase === 2 ? 0.74 : 0.6;
      this.fog[i] += (target - this.fog[i]) * Math.min(1, dt * 6);
      if (this.fog[i] < 0.02) continue;
      const ter = s.terrain[i];
      const a = ter === 'exit' || ter === 'crate' || ter === 'shelter' ? this.fog[i] * 0.35 : this.fog[i];
      c.fillStyle = `rgba(2,8,7,${a})`; c.fillRect((i % cols) * T, ((i / cols) | 0) * T, T, T);
    }

    // zones
    for (const z of s.lights) {
      const r = z.radius * T, gr = c.createRadialGradient(px(z.x), px(z.y), 0, px(z.x), px(z.y), r);
      const fl = 0.9 + 0.1 * Math.sin(t * 9 + z.id);
      gr.addColorStop(0, `rgba(253,224,71,${0.42 * fl})`); gr.addColorStop(1, 'rgba(253,224,71,0.06)');
      c.fillStyle = gr; c.beginPath(); c.arc(px(z.x), px(z.y), r, 0, 7); c.fill();
      this.timerRing(z.x, z.y, z.ttl / z.max, '#fde047');
    }
    for (const z of s.calms) {
      const X = px(z.x), Y = px(z.y), r = z.radius * T;
      c.fillStyle = 'rgba(74,222,128,.17)'; c.beginPath(); c.arc(X, Y, r, 0, 7); c.fill();
      c.strokeStyle = '#4ade80'; c.lineWidth = 1.5;
      for (let k = 0; k < 3; k++) {
        const p = (t * 0.35 + k / 3) % 1;
        c.globalAlpha = 1 - p; c.beginPath(); c.arc(X, Y, r * p, 0, 7); c.stroke();
      }
      c.globalAlpha = 1;
      this.timerRing(z.x, z.y, z.ttl / z.max, '#4ade80');
    }
    for (const z of s.scans) {
      const X = px(z.x), Y = px(z.y), r = z.radius * T, a = t * 2.6;
      c.strokeStyle = 'rgba(34,211,238,.75)'; c.lineWidth = 1.5;
      c.setLineDash([6, 6]); c.beginPath(); c.arc(X, Y, r, 0, 7); c.stroke(); c.setLineDash([]);
      const gr = c.createConicGradient(a, X, Y);
      gr.addColorStop(0, 'rgba(34,211,238,0)'); gr.addColorStop(0.8, 'rgba(34,211,238,0)'); gr.addColorStop(1, 'rgba(34,211,238,.38)');
      c.fillStyle = gr; c.beginPath(); c.arc(X, Y, r, 0, 7); c.fill();
      // the drone itself
      const dx = X + Math.cos(a) * r * 0.55, dy = Y + Math.sin(a) * r * 0.55;
      c.fillStyle = '#e0f2fe'; c.fillRect(dx - 4, dy - 4, 8, 8);
      for (const [ox, oy] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
        c.beginPath(); c.moveTo(dx, dy); c.lineTo(dx + ox, dy + oy); c.stroke();
        c.beginPath(); c.ellipse(dx + ox, dy + oy, 6, 2.2, t * 25, 0, 7); c.stroke();
      }
    }

    // barricades
    for (const b of s.barricades) for (const p of b.cells) {
      const X = p.x * T, Y = p.y * T;
      c.globalAlpha = b.ttl < 4 ? 0.55 + 0.45 * Math.sin(t * 9) : 1;
      c.save(); c.beginPath(); c.rect(X + 3, Y + 6, T - 6, T - 12); c.clip();
      c.fillStyle = '#111'; c.fillRect(X, Y, T, T);
      c.fillStyle = '#fb923c';
      for (let k = -2; k < 4; k++) { c.beginPath(); c.moveTo(X + k * 14, Y + T); c.lineTo(X + k * 14 + 7, Y + T); c.lineTo(X + k * 14 + 27, Y); c.lineTo(X + k * 14 + 20, Y); c.fill(); }
      c.restore();
      c.strokeStyle = '#fdba74'; c.lineWidth = 1.5; c.strokeRect(X + 3, Y + 6, T - 6, T - 12);
      c.globalAlpha = 1;
    }

    // crate
    const ready = game.crateReady;
    {
      const X = px(CRATE.x), Y = px(CRATE.y), col = ready ? '#4ade80' : '#fbbf24';
      if (ready) {
        c.strokeStyle = 'rgba(74,222,128,.5)'; c.lineWidth = 1.5; c.setLineDash([4, 8]); c.lineDashOffset = -t * 18;
        c.beginPath(); c.arc(X, Y, C.crate.senseRadius * T, 0, 7); c.stroke(); c.setLineDash([]); c.lineDashOffset = 0;
      }
      c.fillStyle = ready ? 'rgba(74,222,128,.28)' : 'rgba(251,191,36,.2)';
      c.beginPath(); c.arc(X, Y, 26 + 3 * Math.sin(t * 3), 0, 7); c.fill();
      c.fillStyle = '#3b2f1c'; c.fillRect(X - 15, Y - 13, 30, 26);
      c.strokeStyle = col; c.lineWidth = 2.5; c.strokeRect(X - 15, Y - 13, 30, 26);
      c.lineWidth = 1.5;
      if (!ready) for (let k = -9; k <= 9; k += 6) { c.beginPath(); c.moveTo(X + k, Y - 13); c.lineTo(X + k, Y + 13); c.stroke(); }
      this.label(X, Y - 25, ready ? 'CRATE · OPEN' : 'CRATE · LOCKED', col);
    }

    const tg = s.tiger, seen = game.tigerVisible;

    // safe corridor
    if (ready && !s.outcome) {
      this.corridorClock -= dt;
      if (this.corridorClock <= 0) {
        this.corridorClock = 0.4;
        this.corridor = findPath({ x: Math.round(tg.x), y: Math.round(tg.y) }, [CRATE], game.tigerCost).path;
      }
      if (seen) for (let k = 0; k < this.corridor.length; k++) {
        const p = this.corridor[k], a = 0.2 + 0.25 * Math.max(0, Math.sin(t * 4 - k * 0.6));
        c.fillStyle = `rgba(74,222,128,${a})`; c.fillRect(p.x * T + 8, p.y * T + 8, T - 16, T - 16);
      }
    }

    // baits
    for (const b of s.baits) {
      const X = px(b.x), Y = px(b.y);
      c.strokeStyle = '#f87171'; c.lineWidth = 1.2;
      for (let k = 0; k < 3; k++) {
        const p = (t * 0.45 + k / 3) % 1;
        c.globalAlpha = (1 - p) * 0.7; c.beginPath(); c.arc(X, Y, 10 + p * 58, 0, 7); c.stroke();
      }
      c.globalAlpha = 1;
      c.fillStyle = '#dc2626'; c.beginPath(); c.ellipse(X, Y, 10, 7, -0.4, 0, 7); c.fill();
      c.fillStyle = '#f5f5f4'; c.beginPath(); c.arc(X + 8, Y - 6, 4, 0, 7); c.fill();
      this.timerRing(b.x, b.y, b.ttl / b.max, '#f87171');
    }

    // civilians
    for (const p of s.civilians) {
      if (p.state === 'safe') continue;
      const X = px(p.x), Y = px(p.y), moving = p.path.length > 0;
      const bob = moving ? Math.sin(t * (p.state === 'wander' ? 7 : 14) + p.id) : 0;
      if (Math.hypot(p.x - tg.x, p.y - tg.y) < C.safety.dangerRadius) {
        c.fillStyle = `rgba(239,68,68,${0.3 + 0.25 * Math.sin(t * 10)})`; c.beginPath(); c.arc(X, Y, 21, 0, 7); c.fill();
      }
      c.fillStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.ellipse(X, Y + 11, 8, 3, 0, 0, 7); c.fill();
      c.strokeStyle = '#cbd5e1'; c.lineWidth = 2.2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(X - 2, Y + 3); c.lineTo(X - 3 + bob * 3, Y + 11); c.moveTo(X + 2, Y + 3); c.lineTo(X + 3 - bob * 3, Y + 11); c.stroke();
      c.fillStyle = p.press ? '#f472b6' : p.state === 'evac' ? '#c084fc' : p.state === 'flee' ? '#fb7185' : '#7dd3fc';
      c.beginPath(); c.roundRect(X - 6, Y - 6 + bob, 12, 12, 4); c.fill();
      c.fillStyle = '#d6a77a'; c.beginPath(); c.arc(X, Y - 11 + bob, 5, 0, 7); c.fill();
      if (p.state === 'flee') this.label(X, Y - 25, '!', '#fb7185');
      if (p.press && Math.sin(t * 5 + p.id * 2) > 0.93) { c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(X + 9, Y - 4, 15, 0, 7); c.fill(); }
    }

    // tiger
    if (seen) {
      if (tg.path.length && !s.outcome) {
        c.strokeStyle = tg.intent === 'panic' ? '#f87171' : '#22d3ee'; c.lineWidth = 2.5;
        c.setLineDash([7, 7]); c.lineDashOffset = -t * 28; c.globalAlpha = 0.8;
        c.beginPath(); c.moveTo(px(tg.x), px(tg.y));
        for (const p of tg.path) c.lineTo(px(p.x), px(p.y));
        c.stroke(); c.setLineDash([]); c.lineDashOffset = 0; c.globalAlpha = 1;
      }
      this.tiger(game);
    } else {
      this.ping.t += dt;
      if (this.ping.t > 2.8) this.ping = { x: tg.x + (Math.random() * 6 - 3), y: tg.y + (Math.random() * 6 - 3), t: 0 };
      const p = this.ping.t / 2.8;
      c.strokeStyle = `rgba(251,191,36,${1 - p})`; c.lineWidth = 2.5;
      c.beginPath(); c.arc(px(this.ping.x), px(this.ping.y), 30 + p * 110, 0, 7); c.stroke();
      this.label(px(this.ping.x), px(this.ping.y), 'growl heard', `rgba(251,191,36,${1 - p})`);
    }

    // breach warning
    if (tg.escapeHold > 0 && !s.outcome) {
      c.strokeStyle = `rgba(239,68,68,${0.6 + 0.4 * Math.sin(t * 12)})`; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8);
      this.label(W / 2, 26, `PERIMETER BREACH ${Math.max(0, C.tiger.escapeHold - tg.escapeHold).toFixed(1)}s`, '#f87171', 20);
    }

    // activation effects
    for (const e of s.effects) {
      const p = e.t / 1.1, ease = 1 - (1 - p) ** 3;
      c.strokeStyle = ABILITY_COLORS[e.kind]; c.lineWidth = 4 * (1 - p); c.globalAlpha = 1 - p;
      c.beginPath(); c.arc(px(e.x), px(e.y), e.radius * T * ease, 0, 7); c.stroke(); c.globalAlpha = 1;
    }

    // weather
    if (s.phase >= 1) {
      c.strokeStyle = s.phase === 1 ? 'rgba(165,215,240,.22)' : 'rgba(165,215,240,.13)'; c.lineWidth = 1;
      c.beginPath();
      for (let k = 0; k < 130; k++) {
        const x = (hash(k, 1) * (W + 200) - t * 130 * (0.7 + hash(k, 3))) % (W + 200);
        const X = x < 0 ? x + W + 200 : x, Y = (hash(k, 2) * H + t * 520 * (0.7 + hash(k, 3))) % H;
        c.moveTo(X, Y); c.lineTo(X - 5, Y + 18);
      }
      c.stroke();
    }

    if (hover && !s.outcome) this.preview(game, hover);
  }

  private tiger(game: Game) {
    const c = this.ctx, tg = game.s.tiger, t = this.clock;
    const X = px(tg.x), Y = px(tg.y), panic = tg.stress >= C.tiger.panicStress;
    const step = tg.moving ? Math.sin(t * (panic ? 17 : 10)) : 0;
    c.save(); c.translate(X, Y);
    const glow = c.createRadialGradient(0, 0, 4, 0, 0, 44);
    glow.addColorStop(0, panic ? 'rgba(239,68,68,.55)' : game.crateReady ? 'rgba(74,222,128,.45)' : 'rgba(251,146,60,.45)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = glow; c.beginPath(); c.arc(0, 0, 44, 0, 7); c.fill();
    c.rotate(tg.heading);
    if (Math.cos(tg.heading) < 0) c.scale(1, -1);
    c.fillStyle = 'rgba(0,0,0,.4)'; c.beginPath(); c.ellipse(-2, 6, 25, 11, 0, 0, 7); c.fill();
    // tail
    const sw = Math.sin(t * 3) * 7;
    c.strokeStyle = '#ea7317'; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath(); c.moveTo(-18, 0); c.quadraticCurveTo(-30, sw, -38, -sw); c.stroke();
    c.fillStyle = '#1c1917'; c.beginPath(); c.arc(-38, -sw, 3.2, 0, 7); c.fill();
    // paws
    c.fillStyle = '#c2570c';
    for (const [x, y, ph] of [[10, -11, 1], [10, 11, -1], [-12, -11, -1], [-12, 11, 1]]) {
      c.beginPath(); c.ellipse(x + step * ph * 5, y, 6.5, 4, 0, 0, 7); c.fill();
    }
    // body + stripes
    c.fillStyle = '#f08a24'; c.beginPath(); c.ellipse(-2, 0, 22, 11, 0, 0, 7); c.fill();
    c.strokeStyle = '#1c1917'; c.lineWidth = 2.6;
    for (let k = -14; k <= 8; k += 7) {
      c.beginPath(); c.moveTo(k, -9.5); c.lineTo(k + 2.5, -2); c.moveTo(k, 9.5); c.lineTo(k + 2.5, 2); c.stroke();
    }
    // head
    const nod = tg.intent === 'eating' ? Math.sin(t * 12) * 2 : 0;
    c.translate(24 + nod, 0);
    c.fillStyle = '#f08a24';
    c.beginPath(); c.arc(-5, -10, 4.5, 0, 7); c.arc(-5, 10, 4.5, 0, 7); c.fill();
    c.beginPath(); c.arc(0, 0, 12, 0, 7); c.fill();
    c.fillStyle = '#fff7ed'; c.beginPath(); c.ellipse(6, 0, 6, 8, 0, 0, 7); c.fill();
    c.fillStyle = panic ? '#ef4444' : '#a3e635';
    c.beginPath(); c.arc(2, -5, 2.3, 0, 7); c.arc(2, 5, 2.3, 0, 7); c.fill();
    c.fillStyle = '#1c1917'; c.beginPath(); c.arc(10.5, 0, 2.6, 0, 7); c.fill();
    c.restore();
    const text = { resting: 'resting…', escaping: 'heading for the city', baited: 'smells bait', eating: 'eating', crate: 'going home', panic: 'PANIC' }[tg.intent];
    if (!game.s.outcome) this.label(X, Y - 38, text, panic ? '#f87171' : '#e2f5ea');
  }

  private timerRing(x: number, y: number, frac: number, color: string) {
    const c = this.ctx;
    c.strokeStyle = color; c.lineWidth = 3; c.globalAlpha = 0.9;
    c.beginPath(); c.arc(px(x), px(y), 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); c.stroke();
    c.globalAlpha = 1;
  }

  private label(x: number, y: number, text: string, color: string, size = 12) {
    const c = this.ctx;
    c.font = `600 ${size}px system-ui, sans-serif`; c.textAlign = 'center';
    const w = c.measureText(text).width / 2 + 6;
    const X = Math.max(w, Math.min(W - w, x)), Y = Math.max(size + 2, y);
    c.lineWidth = 3.5; c.strokeStyle = 'rgba(0,0,0,.75)'; c.lineJoin = 'round';
    c.strokeText(text, X, Y); c.fillStyle = color; c.fillText(text, X, Y);
  }

  private preview(game: Game, h: Hover) {
    const c = this.ctx, A = C.abilities;
    const why = game.check(h.ability, h.x, h.y, h.vertical);
    const col = why ? '#ef4444' : ABILITY_COLORS[h.ability];
    c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 2;
    if (h.ability === 'barricade') {
      for (const p of game.barricadeCells(h.x, h.y, h.vertical)) {
        c.globalAlpha = 0.35; c.fillRect(p.x * T, p.y * T, T, T);
        c.globalAlpha = 1; c.strokeRect(p.x * T, p.y * T, T, T);
      }
    } else {
      const r = h.ability === 'bait' ? C.phases[game.s.phase].smell : (A[h.ability] as { radius: number }).radius;
      c.globalAlpha = h.ability === 'bait' ? 0.07 : 0.15;
      c.beginPath(); c.arc(px(h.x), px(h.y), r * T, 0, 7); c.fill();
      c.globalAlpha = 0.9; c.setLineDash([6, 5]); c.stroke(); c.setLineDash([]);
      c.strokeRect(h.x * T, h.y * T, T, T);
    }
    c.globalAlpha = 1;
    const msg = why ?? (h.ability === 'bait' ? `click to place · smell range ${C.phases[game.s.phase].smell}` : h.ability === 'barricade' ? 'click to place · Q rotates' : 'click to place');
    this.label(px(h.x), h.y * T - 10, msg, why ? '#fca5a5' : '#e2f5ea');
  }
}
