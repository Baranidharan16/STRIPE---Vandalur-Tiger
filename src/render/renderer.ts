import { findPath } from '../game/astar';
import { CONFIG as C } from '../game/config';
import type { Game } from '../game/engine';
import { CRATE } from '../game/map';
import type { AbilityId, ForesightPreview, Intent, Terrain, Vec } from '../game/types';

const { cols, rows } = C.grid;
const T = 32;
const W = cols * T;
const H = rows * T;
const px = (v: number) => (v + 0.5) * T;
const hash = (x: number, y: number, k = 0) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

export const ABILITY_COLORS: Record<AbilityId | 'event', string> = {
  drone: '#22d3ee',
  light: '#fde047',
  barricade: '#fb923c',
  bait: '#f87171',
  megaphone: '#c084fc',
  calm: '#4ade80',
  event: '#f59e0b',
};

const INTENT_LABELS: Record<Intent, string> = {
  resting: 'RESTING',
  explore: 'PROWLING COVER',
  seek_shelter: 'SEEKING SHELTER',
  follow_food: 'TRACKING BAIT',
  avoid_threats: 'AVOIDING THREAT',
  escape_city: 'HEADING TO CITY',
  accept_rescue: 'ENTERING CRATE',
  eating: 'EATING BAIT',
  panic: 'PANIC BOLT!',
};

export interface Hover {
  x: number;
  y: number;
  ability: AbilityId;
  vertical: boolean;
}

export interface RenderOptions {
  reducedMotion?: boolean;
  foresight?: ForesightPreview | null;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private ground = document.createElement('canvas');
  private groundKey = '';
  private fog = new Float32Array(cols * rows).fill(0.58);
  private clock = 0;
  private corridor: Vec[] = [];
  private corridorClock = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.ground.width = W;
    this.ground.height = H;
  }

  private paintGround(terrain: Terrain[]) {
    const g = this.ground.getContext('2d')!;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const t = terrain[y * cols + x];
        const X = x * T;
        const Y = y * T;
        const n = hash(x, y);

        // Rich tropical forest floor base
        g.fillStyle = `hsl(142 32% ${11 + n * 4.5}%)`;
        g.fillRect(X, Y, T, T);

        if (t === 'grass' || t === 'forest' || t === 'fallen' || t === 'crate') {
          for (let k = 0; k < 5; k++) {
            const gx = X + hash(x, y, k + 1) * T;
            const gy = Y + hash(x, y, k + 11) * T;
            g.strokeStyle = k % 2 === 0 ? 'rgba(116, 206, 138, 0.16)' : 'rgba(210, 180, 110, 0.08)';
            g.beginPath();
            g.moveTo(gx, gy);
            g.lineTo(gx + (n - 0.5) * 4, gy - 6);
            g.stroke();
          }
        }

        if (t === 'forest') {
          // Layered 2.5D tropical banyan/teak canopy with ground shadow
          for (let k = 0; k < 3; k++) {
            const cx = X + 6 + hash(x, y, k + 2) * 20;
            const cy = Y + 6 + hash(x, y, k + 5) * 20;
            const r = 8.5 + hash(x, y, k + 7) * 5;
            g.fillStyle = 'rgba(0, 0, 0, 0.36)';
            g.beginPath();
            g.arc(cx + 3, cy + 4, r, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = `hsl(${132 + k * 9} 44% ${15 + k * 4.5}%)`;
            g.beginPath();
            g.arc(cx, cy, r, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = `rgba(167, 243, 208, ${0.05 + k * 0.02})`;
            g.beginPath();
            g.arc(cx - 2, cy - 2, r * 0.5, 0, Math.PI * 2);
            g.fill();
          }
        } else if (t === 'road') {
          // Laterite shoulder + asphalt village road
          g.fillStyle = '#2d2621';
          g.fillRect(X, Y, T, T);
          g.fillStyle = '#1f262a';
          g.fillRect(X + 2, Y + 2, T - 4, T - 4);
          g.fillStyle = 'rgba(251, 191, 36, 0.3)';
          const horiz =
            terrain[y * cols + Math.min(cols - 1, x + 1)] === 'road' ||
            terrain[y * cols + Math.max(0, x - 1)] === 'road';
          if (horiz) g.fillRect(X + 9, Y + 15, 14, 2);
          else g.fillRect(X + 15, Y + 9, 2, 14);
        } else if (t === 'building') {
          // 2.5D Chennai village terracotta roofed house
          g.fillStyle = 'rgba(0, 0, 0, 0.48)';
          g.fillRect(X + 5, Y + 7, T - 4, T - 4);
          g.fillStyle = '#3c332d';
          g.fillRect(X + 2, Y + 4, T - 6, T - 6);
          // Terracotta pitched roof
          g.fillStyle = n > 0.5 ? '#8c3f2b' : '#733726';
          g.fillRect(X + 2, Y + 2, T - 6, T - 10);
          g.strokeStyle = 'rgba(255, 220, 180, 0.16)';
          g.beginPath();
          g.moveTo(X + 3, Y + 12);
          g.lineTo(X + T - 5, Y + 12);
          g.stroke();
          // Warm house windows
          for (let k = 0; k < 2; k++) {
            g.fillStyle = hash(x, y, k) > 0.35 ? 'rgba(251, 191, 36, 0.8)' : 'rgba(15, 23, 42, 0.6)';
            g.fillRect(X + 7 + k * 11, Y + 17, 5, 5);
          }
        } else if (t === 'water') {
          g.fillStyle = `hsl(193 58% ${14 + n * 4}%)`;
          g.fillRect(X, Y, T, T);
          g.strokeStyle = 'rgba(56, 189, 248, 0.25)';
          g.beginPath();
          g.moveTo(X + 4, Y + 10 + n * 10);
          g.quadraticCurveTo(X + 16, Y + 4 + n * 10, X + 28, Y + 10 + n * 10);
          g.stroke();
        } else if (t === 'shelter') {
          g.fillStyle = 'rgba(168, 85, 247, 0.2)';
          g.fillRect(X + 1, Y + 1, T - 2, T - 2);
          g.strokeStyle = '#c084fc';
          g.lineWidth = 2;
          g.strokeRect(X + 2, Y + 2, T - 4, T - 4);
          g.beginPath();
          g.moveTo(X + 7, Y + 17);
          g.lineTo(X + 16, Y + 8);
          g.lineTo(X + 25, Y + 17);
          g.moveTo(X + 10, Y + 15);
          g.lineTo(X + 10, Y + 25);
          g.lineTo(X + 22, Y + 25);
          g.lineTo(X + 22, Y + 15);
          g.stroke();
          g.lineWidth = 1;
        } else if (t === 'fallen') {
          g.save();
          g.translate(X + 16, Y + 16);
          g.rotate(n * Math.PI);
          g.fillStyle = 'rgba(0,0,0,0.4)';
          g.fillRect(-15, -3, 30, 10);
          g.fillStyle = '#6b4a2b';
          g.fillRect(-16, -5, 32, 9);
          g.fillStyle = '#8c633b';
          g.fillRect(-16, -5, 32, 3);
          g.fillStyle = '#2d6a38';
          g.beginPath();
          g.arc(12, 0, 9, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
    }
    // Crisp tactical gridlines
    g.strokeStyle = 'rgba(56, 189, 248, 0.05)';
    for (let x = 0; x <= cols; x++) {
      g.beginPath();
      g.moveTo(x * T, 0);
      g.lineTo(x * T, H);
      g.stroke();
    }
    for (let y = 0; y <= rows; y++) {
      g.beginPath();
      g.moveTo(0, y * T);
      g.lineTo(W, y * T);
      g.stroke();
    }
  }

  draw(game: Game, dt: number, hover: Hover | null, options: RenderOptions = {}) {
    const s = game.s;
    const c = this.ctx;
    const rm = !!options.reducedMotion;
    if (!s.outcome) this.clock += dt;
    const t = this.clock;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const ch = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    c.setTransform(cw / W, 0, 0, ch / H, 0, 0);

    const key = s.terrain.join();
    if (key !== this.groundKey) {
      this.groundKey = key;
      this.paintGround(s.terrain);
    }
    c.drawImage(this.ground, 0, 0);

    // Subtle disturbance memory heatmap (shows sectors tiger associates with recent noise/lights)
    for (let i = 0; i < s.disturbance.length; i++) {
      const m = s.disturbance[i];
      if (m < 0.2) continue;
      c.fillStyle = `rgba(251, 146, 60, ${Math.min(0.18, m * 0.12)})`;
      c.fillRect((i % cols) * T + 2, ((i / cols) | 0) * T + 2, T - 4, T - 4);
    }

    // City boundary exits
    for (let i = 0; i < s.terrain.length; i++) {
      if (s.terrain[i] === 'exit') {
        const X = (i % cols) * T;
        const Y = ((i / cols) | 0) * T;
        const pulse = rm ? 0.3 : 0.25 + 0.16 * Math.sin(t * 3);
        c.fillStyle = `rgba(239, 68, 68, ${pulse})`;
        c.fillRect(X, Y, T, T);
        c.strokeStyle = '#ef4444';
        c.lineWidth = 2;
        c.strokeRect(X + 1, Y + 1, T - 2, T - 2);
        c.fillStyle = '#fee2e2';
        c.font = 'bold 8.5px system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillText('CITY', X + 16, Y + 19);
      }
    }

    // Tiger footprints
    for (const f of s.footprints) {
      c.save();
      c.translate(px(f.x), px(f.y));
      c.rotate(f.heading);
      c.globalAlpha = Math.min(1, f.ttl / 5) * 0.78;
      c.fillStyle = '#fbbf24';
      c.beginPath();
      c.ellipse(0, 4, 4, 3, 0, 0, Math.PI * 2);
      c.fill();
      for (let k = -1; k <= 1; k++) {
        c.beginPath();
        c.arc(5.5 - Math.abs(k), 4 + k * 3.5, 1.4, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    // Atmospheric lighting & phase fog of war
    const phaseBaseFog = s.phase === 0 ? 0.42 : s.phase === 1 ? 0.56 : 0.72;
    for (let i = 0; i < this.fog.length; i++) {
      const target = s.outcome || s.visible[i] ? 0 : phaseBaseFog;
      this.fog[i] += (target - this.fog[i]) * Math.min(1, dt * 6);
      if (this.fog[i] < 0.02) continue;
      const ter = s.terrain[i];
      const a = ter === 'exit' || ter === 'crate' || ter === 'shelter' ? this.fog[i] * 0.34 : this.fog[i];
      c.fillStyle = s.phase === 2 ? `rgba(4, 10, 22, ${a})` : s.phase === 1 ? `rgba(5, 14, 20, ${a})` : `rgba(4, 12, 9, ${a})`;
      c.fillRect((i % cols) * T, ((i / cols) | 0) * T, T, T);
    }

    // Phase-specific warm daylight vs monsoon overcast vs night tint
    if (s.phase === 0) {
      const sun = c.createRadialGradient(W * 0.25, H * 0.18, 40, W * 0.4, H * 0.4, W * 0.85);
      sun.addColorStop(0, 'rgba(254, 240, 138, 0.08)');
      sun.addColorStop(1, 'rgba(0, 0, 0, 0)');
      c.fillStyle = sun;
      c.fillRect(0, 0, W, H);
    } else if (s.phase === 1) {
      c.fillStyle = 'rgba(14, 42, 62, 0.12)';
      c.fillRect(0, 0, W, H);
    } else {
      c.fillStyle = 'rgba(6, 12, 30, 0.2)';
      c.fillRect(0, 0, W, H);
    }

    // Floodlight zones (affected by power failure emergency)
    const powerScale = s.powerFailureTtl > 0 ? C.events.powerFailureScale : 1;
    for (const z of s.lights) {
      const r = z.radius * powerScale * T;
      const gr = c.createRadialGradient(px(z.x), px(z.y), 0, px(z.x), px(z.y), r);
      const fl = rm ? 1 : 0.92 + 0.08 * Math.sin(t * 9 + z.id);
      gr.addColorStop(0, `rgba(253, 224, 71, ${0.44 * fl})`);
      gr.addColorStop(1, 'rgba(253, 224, 71, 0.05)');
      c.fillStyle = gr;
      c.beginPath();
      c.arc(px(z.x), px(z.y), r, 0, Math.PI * 2);
      c.fill();
      this.timerRing(z.x, z.y, z.ttl / z.max, '#fde047');
    }

    // Vet Calm zones
    for (const z of s.calms) {
      const X = px(z.x);
      const Y = px(z.y);
      const r = z.radius * T;
      c.fillStyle = 'rgba(74, 222, 128, 0.16)';
      c.beginPath();
      c.arc(X, Y, r, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#4ade80';
      c.lineWidth = 1.5;
      if (!rm) {
        for (let k = 0; k < 3; k++) {
          const p = (t * 0.35 + k / 3) % 1;
          c.globalAlpha = 1 - p;
          c.beginPath();
          c.arc(X, Y, r * p, 0, Math.PI * 2);
          c.stroke();
        }
        c.globalAlpha = 1;
      } else {
        c.beginPath();
        c.arc(X, Y, r, 0, Math.PI * 2);
        c.stroke();
      }
      this.timerRing(z.x, z.y, z.ttl / z.max, '#4ade80');
    }

    // Thermal drone scans
    for (const z of s.scans) {
      const X = px(z.x);
      const Y = px(z.y);
      const r = z.radius * T;
      const a = rm ? 0 : t * 2.5;
      c.save();
      c.beginPath();
      c.arc(X, Y, r, 0, Math.PI * 2);
      c.clip();
      // Subtle thermal scanline overlay inside drone zone
      c.fillStyle = 'rgba(6, 182, 212, 0.06)';
      c.fillRect(X - r, Y - r, r * 2, r * 2);
      c.strokeStyle = 'rgba(34, 211, 238, 0.12)';
      c.lineWidth = 1;
      for (let sy = Y - r; sy <= Y + r; sy += 8) {
        c.beginPath();
        c.moveTo(X - r, sy);
        c.lineTo(X + r, sy);
        c.stroke();
      }
      c.restore();

      c.strokeStyle = s.droneInterferenceTtl > 0 ? 'rgba(251, 191, 36, 0.78)' : 'rgba(34, 211, 238, 0.78)';
      c.lineWidth = 1.5;
      c.setLineDash([6, 5]);
      c.beginPath();
      c.arc(X, Y, r, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);

      if (!rm) {
        const gr = c.createConicGradient(a, X, Y);
        gr.addColorStop(0, 'rgba(34, 211, 238, 0)');
        gr.addColorStop(0.8, 'rgba(34, 211, 238, 0)');
        gr.addColorStop(1, 'rgba(34, 211, 238, 0.34)');
        c.fillStyle = gr;
        c.beginPath();
        c.arc(X, Y, r, 0, Math.PI * 2);
        c.fill();
      }

      const dx = X + Math.cos(a) * r * 0.55;
      const dy = Y + Math.sin(a) * r * 0.55;
      c.fillStyle = '#e0f2fe';
      c.fillRect(dx - 4, dy - 4, 8, 8);
      c.strokeStyle = '#38bdf8';
      for (const [ox, oy] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
        c.beginPath();
        c.moveTo(dx, dy);
        c.lineTo(dx + ox, dy + oy);
        c.stroke();
        c.beginPath();
        c.ellipse(dx + ox, dy + oy, 6, 2.2, rm ? 0 : t * 22, 0, Math.PI * 2);
        c.stroke();
      }
    }

    // Barricades
    for (const b of s.barricades) {
      for (const p of b.cells) {
        const X = p.x * T;
        const Y = p.y * T;
        c.globalAlpha = b.ttl < 4 && !rm ? 0.58 + 0.42 * Math.sin(t * 9) : 1;
        c.save();
        c.beginPath();
        c.rect(X + 3, Y + 6, T - 6, T - 12);
        c.clip();
        c.fillStyle = '#141414';
        c.fillRect(X, Y, T, T);
        c.fillStyle = '#fb923c';
        for (let k = -2; k < 4; k++) {
          c.beginPath();
          c.moveTo(X + k * 14, Y + T);
          c.lineTo(X + k * 14 + 7, Y + T);
          c.lineTo(X + k * 14 + 27, Y);
          c.lineTo(X + k * 14 + 20, Y);
          c.fill();
        }
        c.restore();
        c.strokeStyle = '#fdba74';
        c.lineWidth = 1.5;
        c.strokeRect(X + 3, Y + 6, T - 6, T - 12);
        c.globalAlpha = 1;
      }
    }

    // Rescue enclosure crate
    const ready = game.crateReady;
    {
      const X = px(CRATE.x);
      const Y = px(CRATE.y);
      const col = ready ? '#4ade80' : '#fbbf24';
      if (ready) {
        c.strokeStyle = 'rgba(74, 222, 128, 0.52)';
        c.lineWidth = 1.6;
        c.setLineDash([5, 7]);
        c.lineDashOffset = rm ? 0 : -t * 16;
        c.beginPath();
        c.arc(X, Y, C.crate.senseRadius * T, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.lineDashOffset = 0;
      }
      c.fillStyle = ready ? 'rgba(74, 222, 128, 0.25)' : 'rgba(251, 191, 36, 0.18)';
      c.beginPath();
      c.arc(X, Y, 25 + (rm ? 0 : 2.5 * Math.sin(t * 3)), 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#3b2f1c';
      c.fillRect(X - 15, Y - 13, 30, 26);
      c.strokeStyle = col;
      c.lineWidth = 2.5;
      c.strokeRect(X - 15, Y - 13, 30, 26);
      c.lineWidth = 1.5;
      if (!ready) {
        for (let k = -9; k <= 9; k += 6) {
          c.beginPath();
          c.moveTo(X + k, Y - 13);
          c.lineTo(X + k, Y + 13);
          c.stroke();
        }
      }
      this.label(X, Y - 24, ready ? 'CRATE · OPEN' : 'CRATE · LOCKED', col, 11);
    }

    const tg = s.tiger;
    const seen = game.tigerVisible;

    // Safe corridor when crate ready
    if (ready && !s.outcome) {
      this.corridorClock -= dt;
      if (this.corridorClock <= 0) {
        this.corridorClock = 0.4;
        this.corridor = findPath({ x: Math.round(tg.x), y: Math.round(tg.y) }, [CRATE], game.tigerCost).path;
      }
      if (seen) {
        for (let k = 0; k < this.corridor.length; k++) {
          const p = this.corridor[k];
          const a = rm ? 0.28 : 0.18 + 0.22 * Math.max(0, Math.sin(t * 4 - k * 0.6));
          c.fillStyle = `rgba(74, 222, 128, ${a})`;
          c.fillRect(p.x * T + 9, p.y * T + 9, T - 18, T - 18);
        }
      }
    }

    // Pending emergency warning markers
    for (const pe of s.pendingEmergencies) {
      const X = px(pe.x);
      const Y = px(pe.y);
      const pulse = rm ? 1 : 0.75 + 0.25 * Math.sin(t * 10);
      c.strokeStyle = `rgba(251, 191, 36, ${pulse})`;
      c.lineWidth = 2;
      c.setLineDash([4, 4]);
      c.beginPath();
      c.arc(X, Y, 24, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      this.timerRing(pe.x, pe.y, Math.max(0, pe.countdown / pe.maxCountdown), '#fbbf24');
      this.label(X, Y - 22, `ALERT ${Math.ceil(pe.countdown)}s`, '#fde68a', 10);
    }

    // Baits
    for (const b of s.baits) {
      const X = px(b.x);
      const Y = px(b.y);
      c.strokeStyle = '#f87171';
      c.lineWidth = 1.2;
      if (!rm) {
        for (let k = 0; k < 3; k++) {
          const p = (t * 0.45 + k / 3) % 1;
          c.globalAlpha = (1 - p) * 0.65;
          c.beginPath();
          c.arc(X, Y, 10 + p * 54, 0, Math.PI * 2);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      c.fillStyle = '#dc2626';
      c.beginPath();
      c.ellipse(X, Y, 10, 7, -0.4, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#f5f5f4';
      c.beginPath();
      c.arc(X + 8, Y - 6, 3.8, 0, Math.PI * 2);
      c.fill();
      this.timerRing(b.x, b.y, b.ttl / b.max, '#f87171');
    }

    // Civilians & press
    for (const p of s.civilians) {
      if (p.state === 'safe') continue;
      const X = px(p.x);
      const Y = px(p.y);
      const moving = p.path.length > 0;
      const bob = moving && !rm ? Math.sin(t * (p.state === 'wander' ? 7 : 13) + p.id) : 0;
      if (Math.hypot(p.x - tg.x, p.y - tg.y) < C.safety.dangerRadius) {
        c.fillStyle = `rgba(239, 68, 68, ${rm ? 0.35 : 0.28 + 0.22 * Math.sin(t * 10)})`;
        c.beginPath();
        c.arc(X, Y, 21, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = 'rgba(0, 0, 0, 0.4)';
      c.beginPath();
      c.ellipse(X, Y + 11, 8, 3, 0, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#cbd5e1';
      c.lineWidth = 2.2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(X - 2, Y + 3);
      c.lineTo(X - 3 + bob * 3, Y + 11);
      c.moveTo(X + 2, Y + 3);
      c.lineTo(X + 3 - bob * 3, Y + 11);
      c.stroke();
      c.fillStyle = p.press ? '#f472b6' : p.state === 'evac' ? '#c084fc' : p.state === 'flee' ? '#fb7185' : '#7dd3fc';
      c.beginPath();
      c.roundRect(X - 6, Y - 6 + bob, 12, 12, 4);
      c.fill();
      c.fillStyle = '#d6a77a';
      c.beginPath();
      c.arc(X, Y - 11 + bob, 5, 0, Math.PI * 2);
      c.fill();
      if (p.press) this.label(X, Y - 24, 'PRESS', '#f9a8d4', 9);
      else if (p.state === 'flee') this.label(X, Y - 24, '!', '#fb7185', 11);
      if (p.press && !rm && Math.sin(t * 5 + p.id * 2) > 0.93) {
        c.fillStyle = 'rgba(255, 255, 255, 0.55)';
        c.beginPath();
        c.arc(X + 9, Y - 4, 14, 0, Math.PI * 2);
        c.fill();
      }
    }

    // Tiger (observed) or deterministic acoustic pings (hidden)
    if (seen) {
      if (tg.path.length && !s.outcome) {
        c.strokeStyle = tg.intent === 'panic' ? '#f87171' : '#22d3ee';
        c.lineWidth = 2.5;
        c.setLineDash([7, 7]);
        c.lineDashOffset = rm ? 0 : -t * 26;
        c.globalAlpha = 0.85;
        c.beginPath();
        c.moveTo(px(tg.x), px(tg.y));
        for (const p of tg.path) c.lineTo(px(p.x), px(p.y));
        c.stroke();
        c.setLineDash([]);
        c.lineDashOffset = 0;
        c.globalAlpha = 1;
      }
      this.tiger(game, rm);
    } else {
      // Stale last known marker if available
      if (s.lastKnownTiger) {
        const lx = px(s.lastKnownTiger.x);
        const ly = px(s.lastKnownTiger.y);
        c.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        c.lineWidth = 1.5;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.arc(lx, ly, 15, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        this.label(lx, ly - 18, 'LAST SEEN', '#94a3b8', 9.5);
      }

      for (const ping of s.pings) {
        const prog = 1 - ping.ttl / ping.max;
        const alpha = Math.max(0.15, 1 - prog);
        const radius = 24 + (rm ? 36 : prog * 88);
        c.strokeStyle = ping.unverified ? `rgba(244, 114, 182, ${alpha})` : `rgba(251, 191, 36, ${alpha})`;
        c.lineWidth = 2;
        if (ping.unverified) c.setLineDash([5, 5]);
        c.beginPath();
        c.arc(px(ping.x), px(ping.y), radius, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        this.label(px(ping.x), px(ping.y), ping.label, ping.unverified ? `rgba(249, 168, 212, ${alpha})` : `rgba(251, 191, 36, ${alpha})`, 11);
      }
    }

    // Perimeter breach warning
    if (tg.escapeHold > 0 && !s.outcome) {
      c.strokeStyle = `rgba(239, 68, 68, ${rm ? 0.8 : 0.6 + 0.4 * Math.sin(t * 12)})`;
      c.lineWidth = 8;
      c.strokeRect(4, 4, W - 8, H - 8);
      this.label(W / 2, 26, `PERIMETER BREACH ${Math.max(0, C.tiger.escapeHold - tg.escapeHold).toFixed(1)}s`, '#f87171', 19);
    }

    // Activation & emergency shockwave effects
    for (const e of s.effects) {
      const p = e.t / 1.1;
      const ease = 1 - (1 - p) ** 3;
      c.strokeStyle = ABILITY_COLORS[e.kind];
      c.lineWidth = 4 * (1 - p);
      c.globalAlpha = 1 - p;
      c.beginPath();
      c.arc(px(e.x), px(e.y), e.radius * T * ease, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }

    // Monsoon rain & atmospheric lightning
    if (s.phase >= 1) {
      c.strokeStyle = s.phase === 1 ? 'rgba(165, 215, 240, 0.24)' : 'rgba(165, 215, 240, 0.14)';
      c.lineWidth = 1;
      c.beginPath();
      const count = rm ? 50 : 120;
      for (let k = 0; k < count; k++) {
        const shift = rm ? 0 : t;
        const x = (hash(k, 1) * (W + 200) - shift * 130 * (0.7 + hash(k, 3))) % (W + 200);
        const X = x < 0 ? x + W + 200 : x;
        const Y = (hash(k, 2) * H + shift * 520 * (0.7 + hash(k, 3))) % H;
        c.moveTo(X, Y);
        c.lineTo(X - 5, Y + 17);
      }
      c.stroke();
    }

    // Hover deployment & Tactical Foresight preview (visually distinct from observed path!)
    if (hover && !s.outcome) {
      this.preview(game, hover, options.foresight ?? null, rm);
    }
  }

  private tiger(game: Game, rm: boolean) {
    const c = this.ctx;
    const tg = game.s.tiger;
    const t = this.clock;
    const X = px(tg.x);
    const Y = px(tg.y);
    const panic = tg.intent === 'panic' || tg.stress >= C.tiger.panicStress;
    const eating = tg.intent === 'eating';
    const resting = tg.intent === 'resting';
    const rescue = tg.intent === 'accept_rescue';
    const alert = tg.intent === 'avoid_threats';

    const strideRate = panic ? 18 : tg.intent === 'follow_food' ? 11 : 9;
    const step = tg.moving && !rm ? Math.sin(t * strideRate) : 0;
    const crouch = tg.intent === 'follow_food' || resting ? 0.92 : 1;

    c.save();
    c.translate(X, Y);
    const glow = c.createRadialGradient(0, 0, 4, 0, 0, 44);
    glow.addColorStop(0, panic ? 'rgba(239, 68, 68, 0.58)' : rescue ? 'rgba(74, 222, 128, 0.5)' : 'rgba(251, 146, 60, 0.44)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = glow;
    c.beginPath();
    c.arc(0, 0, 44, 0, Math.PI * 2);
    c.fill();

    // Thermal lock ring when inside drone scan
    const scanned = game.s.scans.some((sc) => Math.hypot(sc.x - tg.x, sc.y - tg.y) <= sc.radius);
    if (scanned) {
      c.strokeStyle = 'rgba(34, 211, 238, 0.85)';
      c.lineWidth = 1.5;
      c.setLineDash([4, 4]);
      c.beginPath();
      c.arc(0, 0, 29, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
    }

    c.rotate(tg.heading);
    if (Math.cos(tg.heading) < 0) c.scale(1, -1);
    c.scale(crouch, 1);

    // Ground shadow
    c.fillStyle = 'rgba(0, 0, 0, 0.42)';
    c.beginPath();
    c.ellipse(-2, 6, 25, 11, 0, 0, Math.PI * 2);
    c.fill();

    // Animated tail
    const sw = rm ? 2 : Math.sin(t * (panic ? 10 : alert ? 6 : 3)) * (panic ? 10 : 6);
    c.strokeStyle = '#ea7317';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-18, 0);
    c.quadraticCurveTo(-30, sw, -38, -sw);
    c.stroke();
    c.fillStyle = '#1c1917';
    c.beginPath();
    c.arc(-38, -sw, 3.2, 0, Math.PI * 2);
    c.fill();

    // Paws
    c.fillStyle = '#c2570c';
    for (const [x, y, ph] of [[10, -11, 1], [10, 11, -1], [-12, -11, -1], [-12, 11, 1]]) {
      c.beginPath();
      c.ellipse(x + step * ph * 5, y, 6.5, 4, 0, 0, Math.PI * 2);
      c.fill();
    }

    // Body + stripes
    const breathe = resting && !rm ? Math.sin(t * 2.5) * 0.7 : 0;
    c.fillStyle = '#f08a24';
    c.beginPath();
    c.ellipse(-2, 0, 22 + breathe, 11 + breathe * 0.5, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#1c1917';
    c.lineWidth = 2.6;
    for (let k = -14; k <= 8; k += 7) {
      c.beginPath();
      c.moveTo(k, -9.5);
      c.lineTo(k + 2.5, -2);
      c.moveTo(k, 9.5);
      c.lineTo(k + 2.5, 2);
      c.stroke();
    }

    // Head
    const nod = eating && !rm ? Math.sin(t * 12) * 2.5 : alert && !rm ? Math.sin(t * 5) * 1.2 : 0;
    c.translate(24 + nod, 0);
    c.fillStyle = '#f08a24';
    c.beginPath();
    c.arc(-5, -10, 4.5, 0, Math.PI * 2);
    c.arc(-5, 10, 4.5, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.arc(0, 0, 12, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#fff7ed';
    c.beginPath();
    c.ellipse(6, 0, 6, 8, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = panic ? '#ef4444' : rescue ? '#4ade80' : '#bef264';
    c.beginPath();
    c.arc(2, -5, 2.3, 0, Math.PI * 2);
    c.arc(2, 5, 2.3, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1c1917';
    c.beginPath();
    c.arc(10.5, 0, 2.6, 0, Math.PI * 2);
    c.fill();
    c.restore();

    if (!game.s.outcome) {
      const col = panic ? '#fca5a5' : rescue ? '#86efac' : '#e2f5ea';
      this.label(X, Y - 38, INTENT_LABELS[tg.intent], col, 11);
    }
  }

  private timerRing(x: number, y: number, frac: number, color: string) {
    const c = this.ctx;
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.globalAlpha = 0.9;
    c.beginPath();
    c.arc(px(x), px(y), 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, frac));
    c.stroke();
    c.globalAlpha = 1;
  }

  private label(x: number, y: number, text: string, color: string, size = 12) {
    const c = this.ctx;
    c.font = `600 ${size}px system-ui, sans-serif`;
    c.textAlign = 'center';
    const w = c.measureText(text).width / 2 + 6;
    const X = Math.max(w, Math.min(W - w, x));
    const Y = Math.max(size + 2, y);
    c.lineWidth = 3.5;
    c.strokeStyle = 'rgba(0, 0, 0, 0.8)';
    c.lineJoin = 'round';
    c.strokeText(text, X, Y);
    c.fillStyle = color;
    c.fillText(text, X, Y);
  }

  private preview(game: Game, h: Hover, foresight: ForesightPreview | null, rm: boolean) {
    const c = this.ctx;
    const A = C.abilities;
    const why = foresight?.invalidReason ?? game.check(h.ability, h.x, h.y, h.vertical);
    const col = why ? '#ef4444' : ABILITY_COLORS[h.ability];

    // Draw predicted tiger corridor BEFORE area ring so it reads as Tactical Foresight
    if (!why && foresight && foresight.predictedPath.length > 0) {
      const startPt =
        foresight.observedSource === 'live'
          ? { x: game.s.tiger.x, y: game.s.tiger.y }
          : game.s.lastKnownTiger
            ? { x: game.s.lastKnownTiger.x, y: game.s.lastKnownTiger.y }
            : game.s.pings[0]
              ? { x: game.s.pings[0].x, y: game.s.pings[0].y }
              : null;

      if (startPt) {
        const isLive = foresight.observedSource === 'live';
        const alpha = isLive ? 0.85 : 0.45;
        c.save();
        // Uncertainty ribbon halo
        c.strokeStyle = isLive ? 'rgba(251, 191, 36, 0.25)' : 'rgba(244, 114, 182, 0.22)';
        c.lineWidth = isLive ? 10 : 18;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(px(startPt.x), px(startPt.y));
        for (const pt of foresight.predictedPath) c.lineTo(px(pt.x), px(pt.y));
        c.stroke();

        // Forecast dotted line (distinct from observed cyan dashes)
        c.strokeStyle = isLive ? `rgba(251, 191, 36, ${alpha})` : `rgba(244, 114, 182, ${alpha})`;
        c.lineWidth = 2.4;
        c.setLineDash([3, 6]);
        c.lineDashOffset = rm ? 0 : -this.clock * 18;
        c.beginPath();
        c.moveTo(px(startPt.x), px(startPt.y));
        for (const pt of foresight.predictedPath) c.lineTo(px(pt.x), px(pt.y));
        c.stroke();
        c.setLineDash([]);

        const last = foresight.predictedPath[foresight.predictedPath.length - 1];
        c.fillStyle = isLive ? '#fbbf24' : '#f472b6';
        c.beginPath();
        c.arc(px(last.x), px(last.y), 5, 0, Math.PI * 2);
        c.fill();
        this.label(px(last.x), px(last.y) - 10, `FORECAST · ${foresight.confidence}%`, isLive ? '#fde68a' : '#f9a8d4', 10);
        c.restore();
      }
    }

    c.strokeStyle = col;
    c.fillStyle = col;
    c.lineWidth = 2;
    if (h.ability === 'barricade') {
      for (const p of game.barricadeCells(h.x, h.y, h.vertical)) {
        c.globalAlpha = 0.35;
        c.fillRect(p.x * T, p.y * T, T, T);
        c.globalAlpha = 1;
        c.strokeRect(p.x * T, p.y * T, T, T);
      }
    } else {
      const r =
        h.ability === 'bait'
          ? C.phases[game.s.phase].smell
          : h.ability === 'drone' && game.s.droneInterferenceTtl > 0
            ? A.drone.radius * C.events.droneInterferenceScale
            : (A[h.ability] as { radius: number }).radius;
      c.globalAlpha = h.ability === 'bait' ? 0.08 : 0.16;
      c.beginPath();
      c.arc(px(h.x), px(h.y), r * T, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 0.9;
      c.setLineDash([6, 5]);
      c.stroke();
      c.setLineDash([]);
      c.strokeRect(h.x * T, h.y * T, T, T);
    }
    c.globalAlpha = 1;

    const tag = why
      ? why
      : foresight
        ? `Fear ${foresight.fearDelta >= 0 ? '+' : ''}${foresight.fearDelta} · Trust ${foresight.trustDelta >= 0 ? '+' : ''}${foresight.trustDelta} · ${foresight.confidenceLabel} conf`
        : h.ability === 'barricade'
          ? 'click to place · Q rotates'
          : 'click to place';
    this.label(px(h.x), h.y * T - 10, tag, why ? '#fca5a5' : '#e2f5ea', 11);
  }
}
